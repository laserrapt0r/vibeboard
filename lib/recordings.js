'use strict';
// Geführte Aufzeichnungen: Ansicht, Mauszeiger und Laserpointer als Zeitspur, optional mit Tonspur (Mikrofon) und Kamerabild.
// Zum asynchronen Ansehen eines Rundgangs durch das Board. Ton und Kamerabild liegen zusammen in einer Datei (Spalte audio), damit sie nicht auseinanderlaufen;
// audio_type nennt den Inhalt. Kürzen verringert immer die Dauer, darum kennzeichnet sie zugleich den Stand der Datei.
const db = require('./db');
const settings = require('./settings');
const uploads = require('./uploads');
const storage = require('./storage');
const webm = require('./webm');
const { gate } = require('./gate');
const { plainText } = require('./plain-text');

const MAX_EVENTS = 60000;
const MAX_AUDIO = 15 * 1024 * 1024;
const MAX_PER_BOARD = 100;
// Kamerabild mit Ton: Der Browser nimmt mit etwa 2,5 MB je Minute auf
const CAMERA_MB = { perMinute: 4, spare: 4, max: 100 };
const MAX_HEAD = 8 * 1024 * 1024; // Angaben und Zeitspur vor dem Kamerabild
const CAMERA_TYPE = { true: 'video/webm; codecs="vp8,opus"', false: 'video/webm; codecs="vp8"' }; // mit und ohne Ton
const MIN_MS = 1000;
// Erlaubte Tonformate mit Kennung am Dateianfang
const AUDIO = {
  'audio/webm': (b) => b.length > 4 && b[0] === 0x1a && b[1] === 0x45 && b[2] === 0xdf && b[3] === 0xa3,
  'audio/ogg': (b) => b.length > 4 && b.toString('latin1', 0, 4) === 'OggS',
  'audio/mp4': (b) => b.length > 8 && b.toString('latin1', 4, 8) === 'ftyp',
};

// Tonformat allein nach dem Inhalt, sonst null
const audioType = (buf) => Object.keys(AUDIO).find((t) => AUDIO[t](buf)) || null;

function fail(message, status = 400) {
  return Object.assign(new Error(message), { status });
}

const fin = (v) => (Number.isFinite(Number(v)) ? Math.round(Number(v) * 10) / 10 : null);

// Zeitspur prüfen: nur bekannte Ereignisarten mit Zahlenwerten
function cleanTrack(track, durationMs) {
  if (!Array.isArray(track)) throw fail('Die Aufzeichnung ist unvollständig.');
  if (track.length > MAX_EVENTS) throw fail('Die Aufzeichnung enthält zu viele Ereignisse.');
  const out = [];
  for (const e of track) {
    if (!e || typeof e !== 'object') continue;
    const t = fin(e.t);
    if (t === null || t < 0 || t > durationMs + 5000) continue;
    if (e.k === 'v') {
      const [x, y, w, h] = [fin(e.x), fin(e.y), fin(e.w), fin(e.h)];
      if ([x, y, w, h].some((v) => v === null) || w <= 0 || h <= 0) continue;
      out.push({ t, k: 'v', x, y, w, h });
    } else if (e.k === 'c' || e.k === 'l') {
      const [x, y] = [fin(e.x), fin(e.y)];
      if (x === null || y === null) continue;
      out.push({ t, k: e.k, x, y });
    } else if (e.k === 'h') out.push({ t, k: 'h' }); // Zeiger verlässt das Board
  }
  return out.sort((a, b) => a.t - b.t);
}

// Neu verpackt lässt sich springen und später kürzen. Ist das Kamerabild kein brauchbares WebM, wird es abgelehnt.
function cameraFile(buf, durationMs) {
  let out = null;
  try {
    out = webm.cut(webm.read(buf), { to: durationMs, whole: true });
  } catch (e) {
    if (!(e instanceof webm.WebmError)) throw e;
  }
  if (!out?.video) throw fail('Das Kamerabild ist beschädigt oder hat ein unbekanntes Format.');
  return { data: out.data, type: CAMERA_TYPE[out.audio] };
}

function audioFile(audio, type, durationMs) {
  if (type !== 'audio/webm') return audio;
  let out = null;
  try {
    const file = webm.read(audio);
    if (file.video) throw fail('Die Tonspur hat ein unbekanntes Format.');
    out = webm.cut(file, { to: durationMs, whole: true });
  } catch (e) {
    if (!(e instanceof webm.WebmError)) throw e;
  }
  return out ? out.data : audio; // Ungewohnter Aufbau: abspielbar vielleicht, kürzen lässt sich die Aufnahme dann nicht
}

const cameraOn = (s) => !!(s.recordings && s.recordingCamera);
async function assertCamera() {
  const s = (await settings.get()).collab;
  if (!cameraOn(s)) throw fail('Kamerabilder in Aufzeichnungen sind in dieser Installation abgeschaltet.', 403);
  return s;
}
/** Größtes Kamerabild in MB und größte Anfrage damit in Bytes. Der Browser beendet die Aufnahme vorher. */
const cameraMb = (s) => Math.min(CAMERA_MB.max, s.recordingMaxMinutes * CAMERA_MB.perMinute + CAMERA_MB.spare);
const cameraLimit = (s) => cameraMb(s) * 1024 * 1024 + MAX_HEAD;

/** Anfrage mit Kamerabild: vier Bytes Länge, so viele Bytes JSON, danach das Bild. So kommt beides zusammen an oder gar nicht. */
function unpack(raw) {
  const n = raw.length > 4 ? raw.readUInt32BE(0) : 0;
  if (!n || n > MAX_HEAD || 4 + n >= raw.length) throw fail('Die Aufzeichnung ist unvollständig.');
  let body;
  try {
    body = JSON.parse(raw.toString('utf8', 4, 4 + n));
  } catch {
    body = null;
  }
  if (!body || typeof body !== 'object') throw fail('Die Aufzeichnung ist unvollständig.');
  return { body, camera: raw.subarray(4 + n) };
}

/** camera: Kamerabild mit oder ohne Ton (Puffer). again(): Rechte noch einmal prüfen, denn die Prüfung auf Schadsoftware dauert. Liefert { id, title } */
async function create(boardId, user, body, req, { camera = null, again = async () => {} } = {}) {
  const s = camera ? await assertCamera() : (await settings.get()).collab;
  if (!s.recordings) throw fail('Aufzeichnungen sind in dieser Installation abgeschaltet.', 403);
  const durationMs = Math.round(Number(body.durationMs) || 0);
  if (durationMs < MIN_MS) throw fail('Die Aufzeichnung ist zu kurz.');
  if (durationMs > s.recordingMaxMinutes * 60000 + 5000) throw fail(`Aufzeichnungen dürfen höchstens ${s.recordingMaxMinutes} Minuten lang sein.`);
  const track = cleanTrack(body.track, durationMs);
  const n = Number((await db.one('SELECT count(*) AS n FROM board_recordings WHERE board_id = $1', [boardId])).n);
  if (n >= MAX_PER_BOARD) throw fail(`Ein Board kann höchstens ${MAX_PER_BOARD} Aufzeichnungen haben. Bitte lösche ältere.`);
  let audio = null, audioType = null;
  if (camera) {
    if (camera.length > cameraMb(s) * 1024 * 1024) throw fail('Das Kamerabild ist zu groß.', 413);
    const file = cameraFile(camera, durationMs);
    const reason = await uploads.checkBuffer(camera, { req, userId: user.id, kind: 'Kamerabild' });
    if (reason) throw fail(reason, 422);
    audio = file.data;
    audioType = file.type;
  } else if (body.audio) {
    const m = /^data:(audio\/(?:webm|ogg|mp4))(?:;[^,]*)?;base64,([A-Za-z0-9+/=]+)$/.exec(String(body.audio));
    if (!m) throw fail('Die Tonspur hat ein unbekanntes Format.');
    audio = Buffer.from(m[2], 'base64');
    audioType = m[1];
    if (audio.length > MAX_AUDIO) throw fail('Die Tonspur ist zu groß.');
    if (!AUDIO[audioType](audio)) throw fail('Die Tonspur ist beschädigt oder hat ein falsches Format.');
    const file = audioFile(audio, audioType, durationMs);
    const reason = await uploads.checkBuffer(audio, { req, userId: user.id, kind: 'Tonspur' });
    if (reason) throw fail(reason, 422);
    audio = file;
  }
  const title = plainText(body.title, 120) || 'Rundgang';
  const trackJson = JSON.stringify(track);
  const payer = await storage.payer(boardId, user);
  if (camera) await assertCamera();
  await again();
  const row = await storage.run(payer, async (c, room) => {
    await room((audio ? audio.length : 0) + trackJson.length);
    return (await c.query(
    `INSERT INTO board_recordings (board_id, created_by, author_name, title, duration_ms, track, audio, audio_type)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8) RETURNING id`,
    [boardId, user.id, user.display_name || user.username, title, durationMs, trackJson, audio, audioType])).rows[0];
  });
  return { id: String(row.id), title };
}

// Was die Datei enthält, allein nach der gespeicherten Art. canCut: Der Server kann sie wirklich kürzen
const contents = (type) => ({ hasAudio: !!type && (type.startsWith('audio/') || type.includes('opus')), hasCamera: !!type && type.startsWith('video/'), canCut: !type || /^(audio|video)\/webm/.test(type) });

async function list(boardId) {
  const rows = (await db.query(
    `SELECT id, created_by, author_name, title, duration_ms, audio_type, cut_at IS NOT NULL AS shortened, created_at
       FROM board_recordings WHERE board_id = $1 ORDER BY created_at DESC LIMIT 100`, [boardId])).rows;
  return rows.map((r) => ({
    id: String(r.id), by: r.author_name || '', byId: r.created_by ? String(r.created_by) : null, title: r.title,
    durationMs: r.duration_ms, ...contents(r.audio_type), shortened: r.shortened, createdAt: new Date(r.created_at).getTime(),
  }));
}

const checkId = (id) => /^\d{1,18}$/.test(String(id));

async function get(boardId, id) {
  if (!checkId(id)) return null;
  const r = await db.one('SELECT id, author_name, title, duration_ms, track, audio_type FROM board_recordings WHERE id = $1 AND board_id = $2', [id, boardId]);
  return r && { id: String(r.id), by: r.author_name, title: r.title, durationMs: r.duration_ms, track: r.track, ...contents(r.audio_type) };
}

/** Ton oder Kamerabild mit Ton: Angaben für lib/send-stored.js. revision wechselt mit jedem Kürzen */
async function media(boardId, id) {
  if (!checkId(id)) return null;
  const r = await db.one('SELECT octet_length(audio) AS size, audio_type, duration_ms FROM board_recordings WHERE id = $1 AND board_id = $2 AND audio IS NOT NULL', [id, boardId]);
  return r && { size: r.size, type: r.audio_type, revision: r.duration_ms };
}
// Nur aus genau dieser Fassung: Ist sie inzwischen gekürzt, gibt es das Stück nicht mehr
async function piece(boardId, id, revision, from, length) {
  const r = await db.one('SELECT substring(audio FROM $4::int FOR $5::int) AS part FROM board_recordings WHERE id = $1 AND board_id = $2 AND duration_ms = $3', [id, boardId, revision, from + 1, length]);
  return r && r.part;
}

// Kürzen und Löschen: wer aufgezeichnet hat, oder der Besitzer des Boards
async function managed(boardId, id, user, role, message) {
  if (!checkId(id)) throw fail('Aufzeichnung nicht gefunden.', 404);
  const r = await db.one('SELECT created_by, duration_ms, audio_type FROM board_recordings WHERE id = $1 AND board_id = $2', [id, boardId]);
  if (!r) throw fail('Aufzeichnung nicht gefunden.', 404);
  if (role !== 'owner' && String(r.created_by) !== String(user.id)) throw fail(message, 403);
  return r;
}

async function remove(boardId, id, user, role) {
  await managed(boardId, id, user, role, 'Nur wer aufgezeichnet hat oder der Besitzer kann die Aufzeichnung löschen.');
  await db.query('DELETE FROM board_recordings WHERE id = $1 AND board_id = $2', [id, boardId]);
}

/** Zeitspur des Ausschnitts, beginnend bei 0, mit der Ansicht und dem Zeiger, die am Anfang des Schnitts galten */
function cutTrack(track, from, to) {
  const inside = [];
  let view = null, pointer = null;
  for (const e of track) {
    if (e.t > to) break;
    if (e.t > from) inside.push({ ...e, t: Math.round((e.t - from) * 10) / 10 });
    else if (e.k === 'v') view = e;
    else pointer = e;
  }
  const start = [view, pointer && pointer.k !== 'h' ? { ...pointer, k: 'c' } : null].filter(Boolean).map((e) => ({ ...e, t: 0 }));
  return [...start, ...inside];
}

// Die ganze Datei liegt dabei im Arbeitsspeicher
const cutting = gate(1, { mine: 'Du kürzt gerade schon eine Aufzeichnung. Bitte warte, bis sie fertig ist.', busy: 'Gerade wird eine andere Aufzeichnung gekürzt. Bitte versuche es gleich noch einmal.' });

/**
 * Anfang und Ende kürzen. Der Server schneidet selbst und ersetzt die alte Fassung: Niemand kann dabei eine andere Aufnahme unterschieben, und was
 * weggeschnitten ist, steht weder in der Datei noch in der Zeitspur. Unter Aufbewahrungspflicht bleibt die vorige Fassung zurück (Migration 43).
 * body.durationMs: Dauer, die der Browser kennt. again(): Rechte unmittelbar vor dem Schreiben, liefert { user, role }.
 */
function cut(boardId, id, user, role, body, again) {
  const text = 'Nur wer aufgezeichnet hat oder der Besitzer kann die Aufzeichnung kürzen.', changed = 'Die Aufzeichnung wurde inzwischen gekürzt. Bitte öffne sie noch einmal.';
  return managed(boardId, id, user, role, text).then((r) => cutting(user.id, async () => {
    const [from, to, known] = [body.from, body.to, body.durationMs];
    if (![from, to, known].every(Number.isSafeInteger) || from < 0 || to <= from) throw fail('Bitte wähle einen gültigen Ausschnitt.');
    if (known !== r.duration_ms) throw fail(changed, 409);
    if (to > known || to - from > known - 100) throw fail('Bitte wähle einen gültigen Ausschnitt.');
    if (to - from < MIN_MS) throw fail('Die Aufzeichnung ist zu kurz.');
    if (!contents(r.audio_type).canCut) throw fail('Diese Aufzeichnung lässt sich nicht kürzen: Ihr Tonformat kann der Server nicht schneiden.', 422);
    const row = await db.one('SELECT track, audio FROM board_recordings WHERE id = $1 AND board_id = $2 AND duration_ms = $3', [id, boardId, known]);
    if (!row) throw fail(changed, 409);
    let file = null;
    if (row.audio) {
      try {
        file = webm.cut(webm.read(row.audio), { from, to, whole: to === known });
      } catch (e) {
        if (!(e instanceof webm.WebmError)) throw e;
        throw fail('Diese Aufzeichnung lässt sich nicht kürzen: Ihr Tonformat kann der Server nicht schneiden.', 422);
      }
      // Lieber gar nicht schneiden als ohne Rückfrage Bild oder Ton verlieren
      const had = contents(r.audio_type);
      if (had.hasCamera && !file?.video) throw fail('An dieser Stelle lässt sich das Kamerabild nicht schneiden. Bitte wähle einen früheren Anfang oder ein späteres Ende.', 422);
      if (had.hasAudio && !file?.audio) throw fail('In diesem Ausschnitt gibt es keinen Ton. Bitte wähle einen anderen.', 422);
    }
    const track = JSON.stringify(cutTrack(row.track, from, to));
    const now = await again();
    await managed(boardId, id, now.user, now.role, text);
    const done = await db.query('UPDATE board_recordings SET track = $4, audio = $5, duration_ms = $6, cut_at = now() WHERE id = $1 AND board_id = $2 AND duration_ms = $3',
      [id, boardId, known, track, file ? file.data : null, to - from]);
    if (!done.rowCount) throw fail(changed, 409);
    return { durationMs: to - from };
  }));
}

module.exports = { audioType, create, unpack, assertCamera, cameraOn, cameraMb, cameraLimit, list, get, media, piece, remove, cut, cleanTrack, cutTrack, contents };
