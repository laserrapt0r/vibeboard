'use strict';
const log = require('./log').child('files');
// Dateianhänge auf Boards (PDF, Office-Dokumente, Text, Bilder, Ton und Video), als eigene Kachel oder an einer Karte. Der Dateityp wird am Inhalt erkannt, nie an Angaben des
// Browsers; jede Datei läuft durch den Virenscanner. Ausgeliefert wird immer als Download, Vorschauen erzeugt der
// Browser (PDF über pdf.js) und lädt sie als geprüftes PNG hoch.
const crypto = require('crypto');
const db = require('./db');
const settings = require('./settings');
const uploads = require('./uploads');
const storage = require('./storage');
const { normal } = require('./plain-text');
const { layerLocked } = require('./board-config');
const { held } = require('./review-content');
const imageMeta = require('./image-meta');
const { imageType } = require('./virusscan');
const { cardFileKey, fileIdsOf, showsFile } = require('./sanitize');

const MAX_PER_BOARD = 200;
const MAX_PREVIEW = 2 * 1024 * 1024;
const FRESH_MS = 10 * 60000;

// Erlaubte Endungen mit Dateityp und Erkennung am Dateianfang
const ZIP = (b) => b.length > 4 && b[0] === 0x50 && b[1] === 0x4b && b[2] === 0x03 && b[3] === 0x04;
const OLE = (b) => b.length > 8 && b.readUInt32BE(0) === 0xd0cf11e0 && b.readUInt32BE(4) === 0xa1b11ae1;
// Text: UTF-8 oder ältere Kodierungen (Windows-1252 aus Excel) ohne Nullbytes, UTF-16 mit BOM
const TEXT = (b) => (b[0] === 0xff && b[1] === 0xfe) || (b[0] === 0xfe && b[1] === 0xff) || !b.includes(0);
// Office-Container: ZIP mit dem jeweiligen Inhaltsverzeichnis, nicht irgendein Archiv
const OOXML = (b) => ZIP(b) && b.includes('[Content_Types].xml');
const ODF = (b) => ZIP(b) && b.includes('mimetypeapplication/vnd.oasis.opendocument');
const TYPES = {
  pdf: ['application/pdf', (b) => b.length > 5 && b.toString('latin1', 0, 5) === '%PDF-'],
  docx: ['application/vnd.openxmlformats-officedocument.wordprocessingml.document', OOXML],
  xlsx: ['application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', OOXML],
  pptx: ['application/vnd.openxmlformats-officedocument.presentationml.presentation', OOXML],
  odt: ['application/vnd.oasis.opendocument.text', ODF],
  ods: ['application/vnd.oasis.opendocument.spreadsheet', ODF],
  odp: ['application/vnd.oasis.opendocument.presentation', ODF],
  doc: ['application/msword', OLE],
  xls: ['application/vnd.ms-excel', OLE],
  ppt: ['application/vnd.ms-powerpoint', OLE],
  txt: ['text/plain', TEXT],
  md: ['text/markdown', TEXT],
  csv: ['text/csv', TEXT],
  json: ['application/json', TEXT],
};

// Ton und Video, eine eigene Liste: Dafür gelten eine eigene Größe und eine eigene Auslieferung, und von Webadressen (url-import) kommen sie nicht.
// Umgewandelt wird nichts; ob der Browser eine Datei abspielen kann, zeigt sich erst dort. WebM und Matroska beginnen gleich, abspielbar ist nur WebM.
const FTYP = (b) => b.length > 16 && b.toString('latin1', 4, 8) === 'ftyp';
const HEIF = /^(avif|avis|hei[cfmsx]|hev[cx]|mif1|msf1)$/;
const MP3 = (b) => b.length > 4 && (b.toString('latin1', 0, 3) === 'ID3' || (b[0] === 0xff && (b[1] & 0xe6) === 0xe2 && b[2] >> 4 !== 15 && (b[2] >> 2 & 3) !== 3));
const MEDIA = {
  mp4: ['video/mp4', (b) => FTYP(b) && !HEIF.test(b.toString('latin1', 8, 12))],
  mov: ['video/quicktime', (b) => FTYP(b) && !HEIF.test(b.toString('latin1', 8, 12))],
  webm: ['video/webm', (b) => b.length > 32 && b.readUInt32BE(0) === 0x1a45dfa3 && b.toString('latin1', 0, 64).includes('webm')],
  mp3: ['audio/mpeg', MP3],
  m4a: ['audio/mp4', (b) => FTYP(b) && !HEIF.test(b.toString('latin1', 8, 12))],
  ogg: ['audio/ogg', (b) => b.length > 27 && b.toString('latin1', 0, 4) === 'OggS'],
  wav: ['audio/wav', (b) => b.length > 44 && b.toString('latin1', 0, 4) === 'RIFF' && b.toString('latin1', 8, 12) === 'WAVE'],
};
const MEDIA_MIMES = new Set(Object.values(MEDIA).map((t) => t[0]));

// Bilder als Anhang, eine eigene Liste: Von Webadressen und aus Nextcloud kommen sie als gewöhnliches Bild auf das Board. SVG fehlt bewusst.
// Gespeichert und geprüft wird die Fassung ohne Begleitdaten (Aufnahmeort, Gerät).
const picture = (type, clean) => [`image/${type}`, (b) => imageType(b) === type, clean];
const JPEG = picture('jpeg', (b) => imageMeta.still('jpeg', b));
const IMAGES = { png: picture('png', (b) => imageMeta.still('png', b)), jpg: JPEG, jpeg: JPEG, gif: picture('gif', imageMeta.gif), webp: picture('webp', imageMeta.webp) };
const IMAGE_MIMES = new Set(Object.values(IMAGES).map((t) => t[0]));

function fail(message, status = 400) {
  return Object.assign(new Error(message), { status });
}

const extOf = (name) => (/\.([a-z0-9]{1,5})$/i.exec(name) || [])[1]?.toLowerCase();
const mediaOf = (name) => {
  const ext = extOf(String(name));
  return ext && Object.hasOwn(MEDIA, ext) ? MEDIA[ext] : null;
};
/** Größe in MB, die für eine Datei dieses Namens gilt */
const maxMb = (name, s) => (mediaOf(name) ? s.mediaMaxMb : s.fileMaxMb);
const tooBig = (name, s) => (mediaOf(name) ? `Ton und Video dürfen höchstens ${s.mediaMaxMb} MB groß sein.` : `Dateien dürfen höchstens ${s.fileMaxMb} MB groß sein.`);

const validFileId = (id) => typeof id === 'string' && /^[A-Za-z0-9_-]{8,32}$/.test(id);

// Dateiname: ohne Pfadanteile und Steuerzeichen, höchstens 200 Zeichen. Gekürzt wird vor der Endung, an ihr hängt die Art der Datei.
function cleanName(name) {
  const n = normal(name || '').replace(/[\u0000-\u001f\u007f/\\]/g, '').trim(), end = extOf(n) ? n.slice(n.lastIndexOf('.')) : '';
  return (n.length > 200 ? n.slice(0, 200 - end.length).trim() + end : n) || 'Datei';
}

const UNKNOWN_TYPE = 'Dieser Dateityp wird nicht unterstützt. Erlaubt sind PDF, Word, Excel, PowerPoint, OpenDocument, Text, Markdown, CSV, JSON, Bilder (PNG, JPEG, GIF, WebP) sowie Ton und Video (MP4, WebM, MOV, MP3, M4A, OGG, WAV).';
const knownType = (name) => {
  const ext = extOf(String(name));
  return mediaOf(name) || (ext && [TYPES, IMAGES].find((list) => Object.hasOwn(list, ext))?.[ext]) || null;
};
/** Nur die Endung, ohne den Inhalt */
function assertType(name) {
  if (!knownType(name)) throw fail(UNKNOWN_TYPE, 415);
}

function typeOf(name, buf) {
  const t = knownType(name);
  if (!t) throw fail(UNKNOWN_TYPE, 415);
  if (!t[1](buf)) throw fail('Der Inhalt der Datei passt nicht zu ihrer Endung.', 415);
  return t;
}

// Vor dem Lesen und noch einmal vor dem Speichern
function assertAllowed(name, s) {
  if (!s.files) throw fail('Dateianhänge sind in dieser Installation abgeschaltet.', 403);
  if (mediaOf(name) && !s.media) throw fail('Ton und Video sind in dieser Installation abgeschaltet.', 403);
}

// Entstehen Beiträge gerade ohne Namen, gilt das auch für ihre Dateien, selbst wenn sie nie an einen Beitrag kommen (noteAnonFiles in boards.js)
async function nameless(boardId) {
  const boards = require('./boards');
  return boards.collectsAnonymously(await boards.load(boardId));
}

// unnamed: nameless beim Beginn der Übertragung. Sie dauert, und der Modus kann dabei enden.
async function store(boardId, user, rawName, buf, req, unnamed = false) {
  const s = (await settings.get()).collab;
  const name = cleanName(rawName);
  assertAllowed(name, s);
  if (!buf.length) throw fail('Die Datei ist leer.');
  if (buf.length > maxMb(name, s) * 1024 * 1024) throw fail(tooBig(name, s), 413);
  const [mime, , clean] = typeOf(name, buf);
  if (clean) buf = clean(buf);
  if (!buf) throw fail('Dieses Bild ließ sich nicht lesen. Animierte PNG-Bilder werden nicht unterstützt.', 415);
  const assertFree = async (c) => {
    const n = Number((await c.query('SELECT count(*) AS n FROM board_files WHERE board_id = $1', [boardId])).rows[0].n);
    if (n >= MAX_PER_BOARD) throw fail(`Ein Board kann höchstens ${MAX_PER_BOARD} Dateien enthalten.`);
  };
  await assertFree(db); // vor dem Scan, damit er nicht umsonst läuft
  const before = unnamed || await nameless(boardId);
  const reason = await uploads.checkBuffer(buf, { req, userId: user.id, kind: 'Dateianhang' });
  if (reason) throw fail(reason, 422);
  const id = crypto.randomBytes(9).toString('base64url'), at = new Date();
  const sha256 = crypto.createHash('sha256').update(buf).digest('hex'), anon = before || await nameless(boardId); // der Scan dauert
  await storage.run(await storage.payer(boardId, user), async (c, room) => {
    await db.inTurn(c, `files:${boardId}`);
    await assertFree(c);
    await room(buf.length);
    await c.query(`INSERT INTO board_files (board_id, id, name, mime, size, sha256, data, created_by, created_at, anon) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)`,
      [boardId, id, name, mime, buf.length, sha256, buf, user.id, at, anon]);
  });
  if (anon) require('./boards').cache.get(boardId)?.anonFiles.add(id);
  log.info('Dateianhang gespeichert', { boardId, fileId: id, mime, bytes: buf.length, userId: user.id });
  return { id, name, mime, size: buf.length, at: at.getTime() };
}

async function get(boardId, id) {
  if (!validFileId(id)) return null;
  return db.one('SELECT id, name, mime, size, data FROM board_files WHERE board_id = $1 AND id = $2', [boardId, id]);
}

/** Ein Stück des Inhalts, ohne den Rest zu laden */
async function piece(boardId, id, from, length) {
  const r = await db.one('SELECT substring(data FROM $3::int FOR $4::int) AS part FROM board_files WHERE board_id = $1 AND id = $2', [boardId, id, from + 1, length]);
  return r && r.part;
}

/**
 * Dateien von vor 4.47 liegen gepackt in der Datenbank, wenn das Platz sparte. Für jedes Stück packte sie sonst alles davor neu aus. Beim ersten Abruf
 * legt die Datenbank sie deshalb einmal ungepackt ab; der Inhalt bleibt derselbe, und er kommt dafür nicht in den Arbeitsspeicher des Servers.
 */
async function unpack(boardId, id) {
  await db.query('UPDATE board_files SET data = substring(data FROM 1) WHERE board_id = $1 AND id = $2 AND pg_column_size(data) < size', [boardId, id]);
}

async function info(boardId, id) {
  if (!validFileId(id)) return null;
  return db.one('SELECT id, name, mime, size, (preview IS NOT NULL) AS has_preview, (size > 65536 AND pg_column_size(data) < size) AS packed FROM board_files WHERE board_id = $1 AND id = $2', [boardId, id]);
}

// Vorschaubild (erste Seite eines PDFs), vom Browser erzeugt – wird wie jedes Bild geprüft
async function setPreview(boardId, id, dataUrl, req, userId) {
  if (!validFileId(id)) throw fail('Datei nicht gefunden.', 404);
  const m = /^data:image\/png;base64,([A-Za-z0-9+/=]+)$/.exec(String(dataUrl));
  if (!m) throw fail('PNG-Vorschau erwartet.');
  const png = Buffer.from(m[1], 'base64');
  if (png.length > MAX_PREVIEW) throw fail('Die Vorschau ist zu groß.', 413);
  const reason = await uploads.checkDataUrl(String(dataUrl), { req, userId, kind: 'Dateivorschau' });
  if (reason) throw fail(reason, 422);
  // Wird ein Element mit dieser Datei gerade geprüft und ist gesperrt, bleibt auch das Vorschaubild. Erst hier, nach allem Warten
  const b = await require('./boards').load(boardId);
  if (b && [...b.elements.values()].some((e) => showsFile(e, id) && held(b, e))) throw Object.assign(fail('Die Vorschau dieser Datei lässt sich gerade nicht ändern.', 409), { code: 'locked' });
  const r = await db.one(`UPDATE board_files SET preview = $3 WHERE board_id = $1 AND id = $2 AND mime = 'application/pdf' RETURNING id`, [boardId, id, png]);
  if (!r) throw fail('Datei nicht gefunden.', 404);
}

// Vorschau in Stücken. version: Sie lässt sich ersetzen, und ein Stück der neuen darf nicht an eines der alten geraten
async function previewInfo(boardId, id) {
  if (!validFileId(id)) return null;
  return db.one('SELECT octet_length(preview) AS size, md5(preview) AS version FROM board_files WHERE board_id = $1 AND id = $2 AND preview IS NOT NULL', [boardId, id]);
}
async function previewPiece(boardId, id, version, from, length) {
  const r = await db.one('SELECT substring(preview FROM $4::int FOR $5::int) AS part FROM board_files WHERE board_id = $1 AND id = $2 AND md5(preview) = $3', [boardId, id, version, from + 1, length]);
  return r && r.part;
}

// Beim Kopieren eines Boards die Dateien mitnehmen (gleiche Kennungen, damit die Elemente passen)
// Nur Dateien, auf die ein Element der Kopie verweist: Dateien aus verborgenen Bereichen und fremden privaten
// Elementen gehören nicht dazu, auch wenn sie auf dem Herkunfts-Board liegen
const REFERENCED = `board_id = $1 AND id IN (SELECT i FROM elements e, element_file_ids(e.data) i WHERE e.board_id = $2 AND e.data->>'type' IN ('file', 'card'))`;

const referencedSize = async (srcId, dstId, c) => Number((await c.query(`SELECT COALESCE(sum(size), 0) AS n FROM board_files WHERE ${REFERENCED}`, [srcId, dstId])).rows[0].n);

// ownerId: Konto, dem die Kopie gehört und auf dessen Kontingent sie zählt. Es steht dort an jeder Datei, wer sie ursprünglich hochgeladen hat, sagt die Kopie
// nicht. Das Kennzeichen anon bleibt darum zurück: Es verriete nur, dass die Datei auf dem Herkunfts-Board an einem anonymen Beitrag hing.
async function copyReferenced(srcId, dstId, ownerId, c) {
  await c.query(`INSERT INTO board_files (board_id, id, name, mime, size, sha256, data, preview, created_by, created_at)
                 SELECT $2, id, name, mime, size, sha256, data, preview, $3, created_at FROM board_files WHERE ${REFERENCED}
                 ON CONFLICT DO NOTHING`, [srcId, dstId, ownerId]);
}

/* ---------------- Anhangsliste ---------------- */

// Wo auf dem Board liegen die Dateien? Kennung → { seen: sichtbare Elemente, unseen: Zahl der für diese Person unsichtbaren }
function usage(b, uid, role) {
  const boards = require('./boards');
  const map = new Map();
  for (const el of b.elements.values()) {
    const ids = fileIdsOf(el);
    if (!ids.length) continue;
    const sees = boards.canSeeElement(b, el, uid, role);
    for (const id of ids) {
      if (!map.has(id)) map.set(id, { seen: [], unseen: 0 });
      const u = map.get(id);
      if (sees) u.seen.push(el);
      else u.unseen++;
    }
  }
  return map;
}

// Darf die Person von dieser Datei wissen? Liegt sie nur in verborgenen oder privaten Elementen, gibt es sie für andere nicht, auch nicht als Zahl.
// Unbenutzte Dateien (Element gelöscht, Hochladen gerade erst fertig) sieht, wer sie hochgeladen hat, und der Besitzer, der für den Platz sorgt.
const knows = (u, row, uid, role) => (u ? u.seen.length > 0 : role === 'owner' || String(row.created_by) === uid);
const mayDelete = (b, row, uid, role) => !b.archived && (role === 'owner' || (require('./boards').canEdit(role) && String(row.created_by) === uid));

const MAX_PLACES = 50;

/** Dateien des Boards, soweit diese Person sie kennen darf, die neuesten zuerst */
async function list(b, uid, role) {
  const rows = (await db.query(
    `SELECT f.id, f.name, f.size, f.created_at, f.created_by, u.display_name, u.username FROM board_files f LEFT JOIN users u ON u.id = f.created_by
      WHERE f.board_id = $1 ORDER BY f.created_at DESC, f.id`, [b.id])).rows;
  const used = usage(b, uid, role); // nach der Abfrage: gilt für den Stand, der jetzt ausgeliefert wird
  return rows.filter((r) => knows(used.get(r.id), r, uid, role)).map((r) => {
    const seen = used.get(r.id)?.seen || [];
    // Hing die Datei je an einem anonymen Beitrag, erfährt nur die eigene Person, von wem sie ist, auch wenn heute nur noch eine Kopie mit Namen sie zeigt
    // (noteAnonFiles in boards.js). Ohne Fundstelle ebenso: Dann bleibt offen, ob der Beitrag dazu anonym war.
    return {
      id: r.id, name: r.name, size: Number(r.size), createdAt: r.created_at,
      by: seen.some((e) => e.anon) || ((!seen.length || b.anonFiles?.has(r.id)) && String(r.created_by) !== uid) ? null : r.display_name || r.username || null,
      places: seen.slice(0, MAX_PLACES).map((e) => e.id), canDelete: mayDelete(b, r, uid, role),
    };
  });
}

// Welche Dateien eine Version zeigt, steht in ihrer Spalte file_ids (Trigger in Migration 46). NULL: noch nicht erfasst (siehe listVersionFiles), dann zählt der Inhalt; so alte
// Versionen haben noch keine Anhänge an Karten.
const inVersion = (id) => `(v.file_ids @> ARRAY[${id}] OR (v.file_ids IS NULL AND v.data @> jsonb_build_array(jsonb_build_object('fileId', ${id}))))`;

// Aufbewahrte gelöschte Elemente d mit der Datei id
const inDeleted = (id) => `d.type IN ('file', 'card') AND ${id} IN (SELECT element_file_ids(d.data))`;

// Gebraucht wird eine Datei auch in Versionen und in gelöschten Elementen, die sich noch zurückholen lassen
const isKept = async (boardId, id) => (await db.one(
  `SELECT EXISTS (SELECT 1 FROM deleted_elements d WHERE d.board_id = $1 AND ${inDeleted('$2::text')})
       OR EXISTS (SELECT 1 FROM board_versions v WHERE v.board_id = $1 AND ${inVersion('$2::text')}) AS kept`, [boardId, id])).kept;

/**
 * Löscht eine Datei samt der Kacheln, die sie zeigen. Karten verlieren nur den Anhang. sender wie bei boards.applyOps.
 * elements: Elemente mitlöschen · force: auch löschen, wenn Versionen oder gelöschte Elemente die Datei noch brauchen (nur Besitzer)
 */
async function remove(b, id, sender, { elements = false, force = false } = {}) {
  const boards = require('./boards');
  const { uid, role } = sender;
  const missing = () => fail('Datei nicht gefunden.', 404);
  if (!validFileId(id)) throw missing();
  const row = await db.one('SELECT id, created_by, created_at FROM board_files WHERE board_id = $1 AND id = $2', [b.id, id]);
  if (!row || !knows(usage(b, uid, role).get(id), row, uid, role)) throw missing();
  if (!mayDelete(b, row, uid, role)) throw fail('Diese Datei kann nur löschen, wer sie hochgeladen hat, oder der Besitzer des Boards.', 403);
  // Eben Gelöschtes steht erst nach dem Speichern in der Datenbank
  let stored;
  for (let i = 0; i < 3; i++) {
    if (b.trash.size || b.flushing) await boards.flushBoard(b.id);
    stored = await isKept(b.id, id);
    if (!b.flushing) break;
  }
  // Ab hier bis zum Löschen der Elemente kein await: Der Stand des Boards darf sich zwischen Prüfen und Übernehmen nicht ändern
  if (b.restoring || b.removed || b.archived || boards.cache.get(b.id) !== b) throw fail('Board wird gerade wiederhergestellt.', 409);
  const kept = stored || !!b.flushing || [...b.trash.values()].some((t) => t && showsFile(t.el, id));
  const { seen, unseen } = usage(b, uid, role).get(id) || { seen: [], unseen: 0 };
  const refuse = (message, code) => Object.assign(fail(message, 409), { code });
  // Der Besitzer sieht alles außer fremden privaten Beiträgen, und dass es solche gibt, zeigt ihm das Board schon
  if (unseen && role === 'owner') throw refuse('Die Datei steckt in einem privaten Beitrag einer anderen Person. Löschen lässt sie sich, sobald die Beiträge aufgedeckt sind.', 'file_private');
  // Eine Meldung für beide Gründe: Sonst verriete sie, dass die Datei auch in einem verborgenen Bereich liegt
  if (unseen || (kept && role !== 'owner')) throw refuse('Die Datei wird noch gebraucht, zum Beispiel in einer Version des Boards. Löschen kann sie nur der Besitzer.', 'file_needed');
  if (seen.length && !elements) throw refuse('Die Datei liegt noch auf dem Board.', 'file_used');
  // Zwischen Hochladen und Ablegen liegt ein Augenblick, in dem die Datei unbenutzt aussieht
  if (!seen.length && String(row.created_by) !== uid && Date.now() - new Date(row.created_at) < FRESH_MS) throw refuse('Diese Datei hat gerade jemand hochgeladen. Versuche es in ein paar Minuten noch einmal.', 'file_fresh');
  // Alle Gründe vorab: Entweder verschwindet alles oder nichts
  const fac = boards.isFacilitator(b, uid, role), mod = b.session.moderation;
  if (seen.length && mod && mod.active && mod.editLock && !fac) throw refuse('Die Moderation hat das Bearbeiten gesperrt.', 'locked');
  if (seen.some((e) => layerLocked(b.session, e))) throw refuse('Ein Element mit dieser Datei liegt auf einer gesperrten Ebene. Entsperre sie zuerst.', 'locked');
  if (seen.some((e) => held(b, e))) throw refuse('Ein Element mit dieser Datei wird gerade geprüft und ist dafür gesperrt. Hebe die Sperre im Panel „Prüfungen“ zuerst auf.', 'locked');
  if (seen.some((e) => e.locked || (e.modLock && !fac))) throw refuse('Ein Element mit dieser Datei ist gesperrt. Entsperre es zuerst.', 'locked');
  if (kept && !force) throw refuse('Die Datei wird noch in einer Version oder von einem gelöschten Element gebraucht.', 'file_kept');
  // Ab jetzt nimmt applyOps kein Element mit dieser Datei mehr an
  const goneFiles = (b.goneFiles = b.goneFiles || new Set()).add(id);
  try {
    if (seen.length) {
      const ids = new Set(seen.filter((e) => e.type === 'file').map((e) => e.id));
      // Wie im Browser verschwinden angeschlossene Verbinder mit, sonst blieben sie ohne Ziel zurück
      const lines = [...b.elements.values()].filter((e) => e.type === 'connector' && (ids.has(e.from?.id) || ids.has(e.to?.id)) && boards.canSeeElement(b, e, uid, role) && (!e.modLock || fac));
      const loosen = seen.filter((e) => e.type === 'card').map((e) => ({ op: 'patch', id: e.id, set: {}, unset: [cardFileKey(id)] }));
      boards.applyOps(b, boards.expandPatches(b, [...loosen, ...[...ids, ...lines.map((e) => e.id)].map((x) => ({ op: 'delete', id: x }))], uid), sender);
      if (seen.some((e) => showsFile(b.elements.get(e.id), id))) throw refuse('Ein Element mit dieser Datei ist gesperrt. Entsperre es zuerst.', 'locked');
    }
    await db.query('DELETE FROM board_files WHERE board_id = $1 AND id = $2', [b.id, id]);
  } catch (e) {
    goneFiles.delete(id);
    throw e;
  }
  log.info('Dateianhang gelöscht', { boardId: b.id, fileId: id, elements: seen.length, kept, userId: uid });
}

/**
 * Welche dieser Kennungen gehören zu Dateien des Boards? Kennung → { id, by: hochgeladen von, name, mime, size, at }. Ob eine Person die Datei
 * öffnen oder verwenden darf, entscheiden damit boards.mayOpenFile und mayUseFile.
 * used: Gleich hängt sie wieder an einem Element. Dazu gehört open: Kennungen aufbewahrter gelöschter Elemente, die sie zuletzt allen zeigten. Und die Frist zum Aufräumen beginnt dann von vorn, sonst löschte cleanup sie womöglich, bevor das Element gespeichert ist.
 */
async function existing(boardId, ids, { used = false } = {}) {
  const list = [...new Set(ids)].filter(validFileId);
  if (!list.length) return new Map();
  if (used) await db.query('UPDATE board_files SET loose_since = NULL WHERE board_id = $1 AND id = ANY($2::text[]) AND loose_since IS NOT NULL', [boardId, list]);
  // Die gelöschten Elemente einmal lesen, nicht je Datei
  const rows = (await db.query(
    `${used ? `WITH gone AS MATERIALIZED (SELECT i AS file, array_agg(d.id) AS ids FROM deleted_elements d, element_file_ids(d.data) i
         WHERE d.board_id = $1 AND NOT d.concealed AND d.type IN ('file', 'card') AND i = ANY($2::text[]) GROUP BY i)` : ''}
     SELECT f.id, f.created_by, f.name, f.mime, f.size, f.created_at${used ? ', g.ids AS open' : ''}
       FROM board_files f ${used ? 'LEFT JOIN gone g ON g.file = f.id' : ''} WHERE f.board_id = $1 AND f.id = ANY($2::text[])`, [boardId, list])).rows;
  return new Map(rows.map((r) => [r.id, { id: r.id, by: r.created_by === null ? null : String(r.created_by), open: r.open || [], name: r.name, mime: r.mime, size: Number(r.size), at: new Date(r.created_at).getTime() }]));
}

/** Elemente ohne Datei kennzeichnen: Eine Version oder ein gelöschtes Element kann auf eine gelöschte Datei verweisen */
async function dropMissing(boardId, elements) {
  const list = elements.filter((e) => fileIdsOf(e).length);
  if (!list.length) return;
  const there = await existing(boardId, list.flatMap(fileIdsOf));
  for (const e of list) for (const id of fileIdsOf(e)) {
    if (there.has(id)) continue;
    if (e.type === 'card') delete e[cardFileKey(id)];
    else {
      delete e.fileId;
      delete e.preview;
    }
  }
}

// Dateien, auf die ein Element oder ein aufbewahrtes gelöschtes verweist: (board_id, id) der Boards in boards (SQL)
const inUse = (boards) => `SELECT e.board_id, i AS id FROM elements e, element_file_ids(e.data) i WHERE e.data->>'type' IN ('file', 'card') AND e.board_id IN (${boards})
       UNION SELECT d.board_id, i FROM deleted_elements d, element_file_ids(d.data) i WHERE d.type IN ('file', 'card') AND d.board_id IN (${boards})`;

// Eine Datei wird gelöscht, wenn seit sieben Tagen kein Element darauf verweist, auch kein aufbewahrtes gelöschtes (so lange bleibt Rückgängig möglich), und auch keine
// Version. loose_since merkt sich, seit wann der Verweis fehlt; hochgeladen und nie abgelegt zählt genauso.
async function cleanup() {
  await db.patient(
    `WITH used AS (
       ${inUse('SELECT board_id FROM board_files')}
     ), state AS (
       SELECT f.board_id, f.id, u.id IS NULL AS loose FROM board_files f LEFT JOIN used u ON u.board_id = f.board_id AND u.id = f.id
     )
     UPDATE board_files f SET loose_since = CASE WHEN s.loose THEN now() END FROM state s
      WHERE s.board_id = f.board_id AND s.id = f.id AND s.loose <> (f.loose_since IS NOT NULL)`);
  const due = (await db.query(`SELECT board_id, array_agg(id) AS ids FROM board_files WHERE loose_since < now() - interval '7 days' GROUP BY board_id`)).rows;
  let count = 0;
  for (const x of due) {
    // Versionen sind groß: Was sie noch halten, erst in sieben Tagen wieder prüfen
    await db.patient(`UPDATE board_files f SET loose_since = now() WHERE f.board_id = $1 AND f.id = ANY($2::text[]) AND f.loose_since IS NOT NULL
        AND EXISTS (SELECT 1 FROM board_versions v WHERE v.board_id = f.board_id AND ${inVersion('f.id')})`, [x.board_id, x.ids]);
    // Ein Element kann seit der ersten Abfrage dazugekommen sein
    count += (await db.patient(`WITH used AS (${inUse('$1')}) DELETE FROM board_files f WHERE f.board_id = $1 AND f.id = ANY($2::text[]) AND f.loose_since < now() - interval '7 days'
        AND f.id NOT IN (SELECT id FROM used)`, [x.board_id, x.ids])).rowCount;
  }
  if (count) log.info('Nicht mehr verwendete Dateianhänge entfernt', { count });
}

/** Dateien der Versionen von vor Migration 46 erfassen, in kleinen Schritten neben dem Betrieb: Jede Version muss dafür einmal gelesen werden */
async function listVersionFiles(pause = 200) {
  let count = 0;
  for (;;) {
    const { rowCount } = await db.patient(`UPDATE board_versions SET file_ids = version_file_ids(data) WHERE id IN (SELECT id FROM board_versions WHERE file_ids IS NULL LIMIT 5 FOR UPDATE SKIP LOCKED)`);
    if (!rowCount) break;
    count += rowCount;
    if (pause) await new Promise((go) => setTimeout(go, pause));
  }
  if (count) log.info('Dateien vorhandener Versionen erfasst', { count });
  return count;
}

// Optionaler Dienst für Office-Dateien (Gotenberg): Die Datei verlässt dabei die Anwendung, bleibt aber in deiner Installation
const CONVERT_URL = String(process.env.OFFICE_CONVERTER_URL || '').replace(/\/+$/, '');
const CONVERT_TIMEOUT = 120000;
const MAX_PDF = 64 * 1024 * 1024;
const CONVERTIBLE = /\.(docx?|xlsx?|pptx?|odt|ods|odp)$/i;

function assertConvertible(f) {
  if (!CONVERT_URL) throw fail('Die Umwandlung von Office-Dateien ist in dieser Installation nicht eingerichtet.');
  if (!CONVERTIBLE.test(f.name)) throw fail('Dieser Dateityp lässt sich nicht umwandeln.');
}

async function toPdf(f) {
  assertConvertible(f);
  const form = new FormData();
  // Fester Name: Der Dateiname ist eine Eingabe und geht den Dienst nichts an, nur die Endung zählt
  form.append('files', new Blob([f.data]), 'datei' + /\.[a-z]+$/i.exec(f.name)[0].toLowerCase());
  let r;
  try {
    r = await fetch(`${CONVERT_URL}/forms/libreoffice/convert`, { method: 'POST', body: form, signal: AbortSignal.timeout(CONVERT_TIMEOUT) });
  } catch (e) {
    log.error('Umwandlungsdienst nicht erreichbar', { err: e });
    throw fail('Der Umwandlungsdienst ist gerade nicht erreichbar.', 424);
  }
  if (!r.ok) {
    log.warn('Umwandlung fehlgeschlagen', { status: r.status });
    throw fail('Die Datei konnte nicht umgewandelt werden.', 422);
  }
  // Aus einer kleinen Tabelle können sehr viele Seiten werden: Hier läge das Ergebnis ganz im Arbeitsspeicher
  const parts = [];
  let bytes = 0;
  try {
    for await (const chunk of r.body) {
      if ((bytes += chunk.length) > MAX_PDF) throw fail('Als PDF ist diese Datei zu groß.', 422); // bricht den Abruf ab
      parts.push(chunk);
    }
  } catch (e) {
    if (e.status) throw e;
    throw fail('Der Umwandlungsdienst ist gerade nicht erreichbar.', 424);
  }
  return Buffer.concat(parts);
}

module.exports = { store, nameless, cleanName, assertAllowed, assertType, maxMb, tooBig, mediaOf, MEDIA, MEDIA_MIMES, IMAGE_MIMES, get, piece, unpack, info, list, remove, existing, dropMissing, setPreview, previewInfo, previewPiece, copyReferenced, referencedSize, cleanup, listVersionFiles, validFileId, assertConvertible, toPdf, TYPES, converterEnabled: !!CONVERT_URL };
