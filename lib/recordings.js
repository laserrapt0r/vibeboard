'use strict';
// Geführte Aufzeichnungen: Ansicht, Mauszeiger und Laserpointer als Zeitspur, optional mit Tonspur (Mikrofon) und Kamerabild.
// Zum asynchronen Ansehen eines Rundgangs durch das Board. Ton und Kamerabild liegen zusammen in einer Datei (Spalte audio), damit sie nicht auseinanderlaufen;
// audio_type nennt den Inhalt. Kürzen verringert immer die Dauer, darum kennzeichnet sie zugleich den Stand der Datei.
const db = require('./db');
const settings = require('./settings');
const uploads = require('./uploads');
const storage = require('./storage');
const path = require('path');
const sideProcess = require('./side-process');
const { gate, turns } = require('./gate');
const { parseJson } = require('./http');
const { plainText } = require('./plain-text');
const log = require('./log').child('recordings');

const MAX_EVENTS = 60000;
const MAX_AUDIO = 15 * 1024 * 1024;
const MAX_PER_BOARD = 100;
// Kamerabild mit Ton: Der Browser nimmt mit etwa 2,5 MB je Minute auf
const CAMERA_MB = { perMinute: 4, spare: 4, max: 80 };
const MAX_HEAD = 6 * 1024 * 1024; // Angaben und Zeitspur vor dem Kamerabild: MAX_EVENTS Ereignisse brauchen etwa 4 MB
const MAX_WEIGHT = 16 * 1024 * 1024; // dieselben Ereignisse nach dem Umwandeln, siehe weigh in lib/http.js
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

// Fremde Dateien liest nur ein eigener Prozess mit Grenzen für Zeit und Speicher, und immer nur einer: Aufnehmen und Kürzen stellen sich gemeinsam an.
// Die Speichergrenze gilt für Objekte; was als Bytes daneben liegt, ist durch size, maxBytes und die Zahl der Pakete (lib/webm.js) begrenzt.
const PROCESS = { memoryMb: 96, ms: 30000 };
let last = Promise.resolve();
/** Liefert { data, audio, video, same } oder { refused: 'format' | 'large' | 'empty' }. about.ms: Dauer der Datei, daran hängt, wie viele Pakete sie haben darf */
function pack(about, size, chunks) {
  const run = last.then(() => sideProcess.runBytes(path.join(__dirname, 'recording-worker.js'), { about, size, chunks }, { ...PROCESS, maxOutput: about.maxBytes }));
  last = run.then(() => {}, () => {}); // ohne das Ergebnis: Sonst bliebe die Datei bis zum nächsten Mal im Speicher
  return run.then(({ value, data, stopped, code, signal, stderr }) => {
    if (value) return { ...value, data };
    log.warn('Verarbeiten einer Aufnahme abgebrochen', { reason: stopped, code, signal, detail: stderr.split('\n').find((l) => /FATAL|Error/.test(l))?.slice(0, 200) });
    throw fail('Die Aufnahme ließ sich nicht verarbeiten. Es wurde nichts gespeichert.', 422);
  });
}

// Neu verpackt lässt sich springen und später kürzen. Ist das Kamerabild kein brauchbares WebM, wird es abgelehnt.
async function cameraFile(buf, ms, maxBytes) {
  const out = await pack({ kind: 'camera', ms, to: ms, whole: true, maxBytes }, buf.length, [buf]);
  if (out.refused === 'large') throw fail('Das Kamerabild ist zu groß.', 413);
  if (!out.video) throw fail('Das Kamerabild ist beschädigt oder hat ein unbekanntes Format.');
  return { data: out.data, type: CAMERA_TYPE[out.audio], canCut: true };
}

// Auf dem Weg für Ton kommt nur an, was sicher keine Bildspur hat. Ungewohnt gepackter Ton bleibt, wie er ist, und lässt sich dann nicht kürzen
async function audioFile(audio, type, ms) {
  const out = await pack({ kind: 'sound', type, ms, to: ms, whole: true, maxBytes: MAX_AUDIO }, audio.length, [audio]);
  if (out.refused === 'large') throw fail('Die Tonspur ist zu groß.', 413);
  if (!out.audio) throw fail('Die Tonspur ist beschädigt oder hat ein unbekanntes Format.');
  return out.same ? { data: audio, type, canCut: false } : { data: out.data, type, canCut: true };
}
// Wenige zugleich, denn jede wartende Tonspur liegt im Arbeitsspeicher. Kamerabilder begrenzt schon das Hochladen
const listening = turns({ running: 3, mine: 1, together: 1, waiting: 1, queued: 6, waitMs: 30000, message: 'Gerade werden viele Aufnahmen verarbeitet. Bitte versuche es gleich noch einmal.' });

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
    body = parseJson(raw.subarray(4, 4 + n), MAX_WEIGHT);
  } catch (e) {
    if (e.status === 413) throw fail('Die Aufzeichnung enthält zu viele Ereignisse.', 413);
    body = null;
  }
  if (!body || typeof body !== 'object') throw fail('Die Aufzeichnung ist unvollständig.');
  return { body, camera: raw.subarray(4 + n) };
}

// Zufällige Kennung aus dem Browser: Kommt nur die Antwort nicht an und er sendet noch einmal, entsteht keine zweite Aufnahme. Sie gilt allein für dieselbe
// Person auf demselben Board; ob es eine fremde Aufnahme mit dieser Kennung gibt, erfährt niemand.
const existing = (boardId, user, key) => key && db.one('SELECT id, title FROM board_recordings WHERE board_id = $1 AND created_by = $2 AND client_key = $3', [boardId, user.id, key]);
const already = (r) => ({ id: String(r.id), title: r.title, again: true });

/** sent: { camera }, Kamerabild mit oder ohne Ton (Puffer), wird nach dem Prüfen geleert, damit es beim Speichern nicht mehr im Speicher liegt. again(): Rechte noch einmal prüfen, denn die Prüfung auf Schadsoftware dauert. Liefert { id, title, again }; again: Es gab sie schon */
async function create(boardId, user, body, req, { sent = null, again = async () => {} } = {}) {
  const s = sent ? await assertCamera() : (await settings.get()).collab;
  if (!s.recordings) throw fail('Aufzeichnungen sind in dieser Installation abgeschaltet.', 403);
  const durationMs = Math.round(Number(body.durationMs) || 0);
  if (durationMs < MIN_MS) throw fail('Die Aufzeichnung ist zu kurz.');
  if (durationMs > s.recordingMaxMinutes * 60000 + 5000) throw fail(`Aufzeichnungen dürfen höchstens ${s.recordingMaxMinutes} Minuten lang sein.`);
  const key = body.key ?? null;
  if (key !== null && (typeof key !== 'string' || !/^[\w-]{16,64}$/.test(key))) throw fail('Die Aufzeichnung ist unvollständig.');
  const track = cleanTrack(body.track, durationMs);
  const made = await existing(boardId, user, key);
  if (made) return already(made);
  const assertFree = async (c) => {
    const n = Number((await c.query('SELECT count(*) AS n FROM board_recordings WHERE board_id = $1', [boardId])).rows[0].n);
    if (n >= MAX_PER_BOARD) throw fail(`Ein Board kann höchstens ${MAX_PER_BOARD} Aufzeichnungen haben. Bitte lösche ältere.`);
  };
  await assertFree(db);
  let file = null;
  if (sent) {
    const maxBytes = cameraMb(s) * 1024 * 1024;
    if (sent.camera.length > maxBytes) throw fail('Das Kamerabild ist zu groß.', 413);
    file = await cameraFile(sent.camera, durationMs, maxBytes);
    const reason = await uploads.checkBuffer(sent.camera, { req, userId: user.id, kind: 'Kamerabild' });
    if (reason) throw fail(reason, 422);
    sent.camera = null;
  } else if (body.audio) {
    const leave = await listening(user.id, null, user.role === 'guest' ? `guests:${boardId}` : null);
    try {
      file = await sound(String(body.audio), durationMs, { req, userId: user.id, kind: 'Tonspur' });
    } finally {
      leave();
    }
  }
  const title = plainText(body.title, 120) || 'Rundgang';
  const trackJson = JSON.stringify(track);
  const payer = await storage.payer(boardId, user);
  if (sent) await assertCamera();
  await again();
  const row = await storage.run(payer, async (c, room) => {
    await db.inTurn(c, `recordings:${boardId}`);
    // Dieselbe Aufnahme noch einmal gesendet: Sie zählt schon, die Antwort nennt sie
    if (key && (await c.query('SELECT 1 FROM board_recordings WHERE board_id = $1 AND created_by = $2 AND client_key = $3', [boardId, user.id, key])).rows[0]) return null;
    await assertFree(c);
    await room((file ? file.data.length : 0) + trackJson.length);
    return (await c.query(
    `INSERT INTO board_recordings (board_id, created_by, author_name, title, duration_ms, track, audio, audio_type, can_cut, client_key)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10) ON CONFLICT (board_id, created_by, client_key) WHERE client_key IS NOT NULL DO NOTHING RETURNING id`,
    [boardId, user.id, user.display_name || user.username, title, durationMs, trackJson, file && file.data, file && file.type, !file || file.canCut, key])).rows[0];
  });
  if (row) return { id: String(row.id), title };
  const other = await existing(boardId, user, key); // Beide Anfragen liefen zugleich
  if (!other) throw fail('Die Aufzeichnung gibt es nicht mehr.', 409);
  return already(other);
}

async function sound(url, durationMs, ctx) {
  const m = /^data:(audio\/(?:webm|ogg|mp4))(?:;[^,]*)?;base64,([A-Za-z0-9+/=]+)$/.exec(url);
  if (!m) throw fail('Die Tonspur hat ein unbekanntes Format.');
  const audio = Buffer.from(m[2], 'base64');
  if (audio.length > MAX_AUDIO) throw fail('Die Tonspur ist zu groß.', 413);
  if (!AUDIO[m[1]](audio)) throw fail('Die Tonspur ist beschädigt oder hat ein falsches Format.');
  const file = await audioFile(audio, m[1], durationMs);
  const reason = await uploads.checkBuffer(audio, ctx);
  if (reason) throw fail(reason, 422);
  return file;
}

// Was die Datei enthält, allein nach der gespeicherten Art. canCut: Der Server kann sie wirklich kürzen (packed: Spalte can_cut)
const contents = (type, packed = true) => ({ hasAudio: !!type && (type.startsWith('audio/') || type.includes('opus')), hasCamera: !!type && type.startsWith('video/'), canCut: !type || (packed && /^(audio|video)\/webm/.test(type)) });

async function list(boardId) {
  const rows = (await db.query(
    `SELECT id, created_by, author_name, title, duration_ms, audio_type, can_cut, cut_at IS NOT NULL AS shortened, created_at
       FROM board_recordings WHERE board_id = $1 ORDER BY created_at DESC LIMIT 100`, [boardId])).rows;
  return rows.map((r) => ({
    id: String(r.id), by: r.author_name || '', byId: r.created_by ? String(r.created_by) : null, title: r.title,
    durationMs: r.duration_ms, ...contents(r.audio_type, r.can_cut), shortened: r.shortened, createdAt: new Date(r.created_at).getTime(),
  }));
}

const checkId = (id) => /^\d{1,18}$/.test(String(id));

/** Mit track als fertigem JSON-Text */
async function get(boardId, id) {
  if (!checkId(id)) return null;
  const r = await db.one('SELECT id, author_name, title, duration_ms, track::text AS track, audio_type, can_cut FROM board_recordings WHERE id = $1 AND board_id = $2', [id, boardId]);
  return r && { id: String(r.id), by: r.author_name, title: r.title, durationMs: r.duration_ms, track: r.track, ...contents(r.audio_type, r.can_cut) };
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
  const r = await db.one('SELECT created_by, duration_ms, audio_type, can_cut FROM board_recordings WHERE id = $1 AND board_id = $2', [id, boardId]);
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

// Die Datei geht stückweise aus der Datenbank in den eigenen Prozess; im Server liegt nur die neue Fassung
const PIECE = 1024 * 1024;
async function* pieces(boardId, id, revision, size, gone) {
  for (let at = 0; at < size; at += PIECE) {
    const part = await piece(boardId, id, revision, at, Math.min(PIECE, size - at));
    if (!part) throw gone();
    yield part;
  }
}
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
    if (!contents(r.audio_type, r.can_cut).canCut) throw fail('Diese Aufzeichnung lässt sich nicht kürzen: Ihr Tonformat kann der Server nicht schneiden.', 422);
    const row = await db.one('SELECT track, octet_length(audio) AS size FROM board_recordings WHERE id = $1 AND board_id = $2 AND duration_ms = $3', [id, boardId, known]);
    if (!row) throw fail(changed, 409);
    let file = null;
    if (row.size) {
      // Etwas mehr als vorher ist möglich: Aufnahmen von früher haben noch keine Sprungmarken
      file = await pack({ kind: 'camera', ms: known, from, to, whole: to === known, maxBytes: row.size + 2 * PIECE }, row.size, pieces(boardId, id, known, row.size, () => fail(changed, 409)));
      if (file.refused && file.refused !== 'empty') throw fail('Diese Aufzeichnung lässt sich nicht kürzen: Ihr Tonformat kann der Server nicht schneiden.', 422);
      // Lieber gar nicht schneiden als ohne Rückfrage Bild oder Ton verlieren
      const had = contents(r.audio_type);
      if (had.hasCamera && !file.video) throw fail('An dieser Stelle lässt sich das Kamerabild nicht schneiden. Bitte wähle einen früheren Anfang oder ein späteres Ende.', 422);
      if (had.hasAudio && !file.audio) throw fail('In diesem Ausschnitt gibt es keinen Ton. Bitte wähle einen anderen.', 422);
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

module.exports = { MAX_WEIGHT, audioType, create, unpack, assertCamera, cameraOn, cameraMb, cameraLimit, list, get, media, piece, remove, cut, cleanTrack, cutTrack, contents };
