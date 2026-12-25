'use strict';
// Export eines Boards unter Aufbewahrung für Prüfungen: ZIP mit allem, was auf dem Board liegt, seinen Versionen und dem Zurückgehaltenen, dazu
// Prüfsummen (SHA-256). Das ist der einzige Weg, auf dem die Administration private und verborgene Inhalte zu sehen bekommt. Darum:
//   – nur für ein Board mit laufender Aufbewahrung, nur nach ausdrücklicher Bestätigung, einmaliger Abruf, Anfang und Ende im Sicherheitsprotokoll
//   – was ohne Namen entstand (anonymes Sammeln, Inkognito-Modus), bleibt auch hier ohne Namen; für einzelne Stimmen, Eigentum an Beiträgen von
//     Gästen und die löschende Person nennt der Export nichts. Neue Felder, die eine Person verraten, in strip streichen.
const crypto = require('crypto');
const db = require('./db');
const boards = require('./boards');
const hold = require('./legal-hold');
const audit = require('./audit');
const log = require('./log').child('legal-export');
const pkg = require('../package.json');
const { tr } = require('./i18n');
const { gate } = require('./gate');
const { drained, AGAIN_MS } = require('./send-stored');
const { zipStream, safeName } = require('./zip-stream');
const { HttpError, recheck } = require('./http');

const TICKET_MS = 2 * 60000;
const PIECE = 1024 * 1024;
const GROUP = { rows: 500, bytes: 8 * 1024 * 1024 };
const alone = gate(1, { mine: 'Es läuft schon ein Export. Bitte warte, bis er fertig ist.', busy: 'Es läuft schon ein Export. Bitte warte, bis er fertig ist.' });
const tickets = new Map(); // einmalige Abrufe: Kennung → { adminId, holdId, boardId, until }

const CONFIRM = 'Der Export enthält auch private und verborgene Inhalte. Bitte bestätige das.';

async function assertHeld(holdId, boardId) {
  hold.checkId(holdId);
  const row = await db.one(
    `SELECT h.id, h.label, h.started_at, b.name FROM legal_holds h JOIN legal_hold_boards hb ON hb.hold_id = h.id JOIN boards b ON b.id = hb.board_id
      WHERE h.id = $1 AND hb.board_id = $2 AND h.ended_at IS NULL`, [holdId, String(boardId)]);
  if (!row) throw new HttpError(404, 'Für dieses Board läuft diese Aufbewahrung nicht (mehr).');
  return row;
}

// Dem Export fehlte sonst das Neueste. Was die Datenbank endgültig ablehnt (stuck), hält ihn nicht auf, das Manifest nennt es.
async function saved(id) {
  await boards.flushBoard(id);
  const b = boards.cache.get(id);
  if (b?.saveFailed && !b.stuck) throw new HttpError(503, boards.NOT_SAVED);
  return b?.stuck ? [...new Set([...b.dirty, ...b.deleted])].sort() : [];
}

async function ticket(admin, holdId, boardId, body) {
  if (body.confirm !== true) throw new HttpError(400, CONFIRM);
  await assertHeld(holdId, boardId);
  await saved(String(boardId)); // schon hier: Danach meldet nur noch der Browser einen gescheiterten Download
  for (const [k, t] of tickets) if (t.until < Date.now() || t.adminId === String(admin.id)) tickets.delete(k);
  const id = crypto.randomBytes(24).toString('base64url');
  tickets.set(id, { adminId: String(admin.id), holdId: String(holdId), boardId: String(boardId), until: Date.now() + TICKET_MS });
  return id;
}

/* ---------------- Inhalte ---------------- */

const iso = (t) => (t ? new Date(t).toISOString() : null);
const json = (v) => JSON.stringify(v, null, 1);

// Privates nennt sonst die Kennung der Person, auch bei anonymem Sammeln
function strip(el) {
  const { priv, privName, author, ...o } = el;
  return priv ? { ...o, priv: true } : o;
}

// Wird ein privater Modus nachträglich anonym, tragen nur die Elemente auf dem Board keinen Namen mehr, ältere Kopien schon. Darum gilt: Was irgendwo
// einmal anonym ist, bleibt in jeder Kopie ohne Namen. Was vor dem Umstellen gelöscht wurde, trägt das Kennzeichen nirgends; auf Boards mit anonymen
// Beiträgen nennen deshalb auch private Kopien niemanden.
// Was gerade offen ist, zählt aus dem Speicher mit: Dort steht auch, was sich nicht speichern ließ.
const anonIds = async (id) => new Set((await db.query(
  `SELECT id FROM elements WHERE board_id = $1 AND data->>'anon' = 'true'
   UNION SELECT meta->>'id' FROM legal_archive WHERE board_id = $1 AND kind IN ('element', 'startElement') AND meta->>'anon' = 'true'
   UNION SELECT e->>'id' FROM board_versions v, jsonb_array_elements(v.data) e WHERE v.board_id = $1 AND v.data @> '[{"anon": true}]' AND e->>'anon' = 'true'
   UNION SELECT e->>'id' FROM legal_archive a, jsonb_array_elements(a.meta->'elements') e WHERE a.board_id = $1 AND a.kind = 'version' AND a.meta->'elements' @> '[{"anon": true}]' AND e->>'anon' = 'true'`,
  [id])).rows.map((r) => r.id).concat([...boards.cache.get(id)?.elements.values() || []].filter((e) => e.anon).map((e) => e.id)));

/** ids: Kennungen, die irgendwo anonym sind. clean merkt sich, was mit Namen hinausging; exposed sagt, ob davon inzwischen etwas anonym ist */
function names(ids) {
  const named = new Set();
  let priv = false;
  const clean = (el) => {
    if (!el || typeof el !== 'object') return el;
    if (el.body?.saves) el = { ...el, body: { text: el.body.text, runs: el.body.runs } }; // Dokument: ohne Kennungen einzelner Speicherungen
    if (el.anon || ids.has(el.id) || (el.priv && ids.size)) return strip(el);
    if (el.priv) priv = true;
    if (el.priv || el.privName || el.author) named.add(el.id);
    return el;
  };
  return { clean, all: (list) => (Array.isArray(list) ? list.map(clean) : []), exposed: (now) => (priv && now.size > 0) || [...now].some((id) => named.has(id)) };
}

const EXT = { 'image/png': 'png', 'image/jpeg': 'jpg', 'image/webp': 'webp', 'image/gif': 'gif', 'audio/webm': 'webm', 'audio/ogg': 'ogg', 'audio/mp4': 'm4a', 'video/webm': 'webm' };
const extOf = (mime) => EXT[String(mime).split(';')[0]] || 'bin';

// Inhalt stückweise. Verschwindet er während des Exports vom Board, liegt er im Zurückgehaltenen
const TABLES = { file: ['board_files', 'data'], attachment: ['comment_images', 'data'] };
const reader = (kind, boardId, id) => async (from) => {
  const [table, column] = TABLES[kind];
  const live = await db.one(`SELECT substring(${column} FROM $3::int FOR $4::int) AS part FROM ${table} WHERE board_id = $1 AND id::text = $2`, [boardId, id, from + 1, PIECE]);
  return live ? live.part : (await db.one('SELECT substring(content FROM $4::int FOR $5::int) AS part FROM legal_archive WHERE board_id = $1 AND kind = $2 AND ref = $3 ORDER BY id DESC LIMIT 1', [boardId, kind, id, from + 1, PIECE]))?.part;
};
// Aufzeichnung in genau der Fassung, zu der die Angaben gehören: Wird sie während des Exports gekürzt, liegt diese im Zurückgehaltenen. Jede Fassung hat eine andere Dauer
const recordingReader = (boardId, id, ms) => async (from) => {
  const live = await db.one('SELECT substring(audio FROM $4::int FOR $5::int) AS part FROM board_recordings WHERE board_id = $1 AND id = $2 AND duration_ms = $3', [boardId, id, ms, from + 1, PIECE]);
  return live ? live.part : (await db.one(`SELECT substring(content FROM $4::int FOR $5::int) AS part FROM legal_archive WHERE board_id = $1 AND kind = 'recording' AND ref = $2 AND meta->>'durationMs' = $3 ORDER BY id DESC LIMIT 1`, [boardId, String(id), String(ms), from + 1, PIECE]))?.part;
};
const keptReader = (row) => async (from) => (await db.one('SELECT substring(content FROM $2::int FOR $3::int) AS part FROM legal_archive WHERE id = $1', [row, from + 1, PIECE]))?.part;

const NAME = `COALESCE(u.display_name, u.username)`;
const rows = async (sql, args) => (await db.query(sql, args)).rows;

async function live(zip, id, who) {
  const b = await db.one(
    `SELECT b.name, b.description, b.tags, b.created_at, b.updated_at, b.archived_at, b.deleted_at, b.link_access, b.session, ${NAME} AS owner, t.name AS team, k.name AS class,
            (SELECT w.name FROM workspace_boards wb JOIN workspaces w ON w.id = wb.workspace_id WHERE wb.board_id = b.id) AS workspace
       FROM boards b LEFT JOIN users u ON u.id = b.owner_id LEFT JOIN teams t ON t.id = b.team_id LEFT JOIN board_classes k ON k.id = b.class_id WHERE b.id = $1`, [id]);
  if (!b) throw new HttpError(404, 'Board nicht gefunden.');
  const s = b.session || {};
  await zip.add('board.json', json({
    id, name: b.name, description: b.description, tags: b.tags, owner: b.owner, team: b.team, workspace: b.workspace, class: b.class, linkAccess: b.link_access,
    createdAt: iso(b.created_at), updatedAt: iso(b.updated_at), archivedAt: iso(b.archived_at), trashedAt: iso(b.deleted_at),
    members: (await rows(`SELECT ${NAME} AS name, m.role FROM board_members m JOIN users u ON u.id = m.user_id WHERE m.board_id = $1 ORDER BY 1`, [id])),
    cardFields: s.cardFields || [], layers: s.layers || [], commentLabels: s.commentLabels || [],
  }));
  await zip.add('elements.json', json((await rows('SELECT data FROM elements WHERE board_id = $1 ORDER BY id', [id])).map((r) => who.clean(r.data))));
  const parts = {
    'board-notes.json': ['SELECT text, runs, updated_at AS "updatedAt" FROM board_notes WHERE board_id = $1'],
    'slide-notes.json': ['SELECT element_id AS "elementId", text FROM slide_notes WHERE board_id = $1 ORDER BY element_id'],
    'chat.json': ['SELECT id, author, text, reply_to AS "replyTo", created_at AS "createdAt", edited_at AS "editedAt", deleted_at AS "deletedAt" FROM board_chat WHERE board_id = $1 ORDER BY id'],
    'news.json': [`SELECT n.text, ${NAME} AS author, n.created_at AS "createdAt" FROM board_news n LEFT JOIN users u ON u.id = n.user_id WHERE n.board_id = $1 ORDER BY n.id`],
    'polls.json': ['SELECT kind, question, results, participants, created_at AS "createdAt" FROM board_polls WHERE board_id = $1 ORDER BY id'],
  };
  for (const [name, [sql]] of Object.entries(parts)) await zip.add(name, json(await rows(sql, [id])));
  await zip.add('reviews.json', json((await rows('SELECT legal_review(id) AS r FROM reviews WHERE board_id = $1 ORDER BY id', [id])).map((r) => r.r)));

  const files = await rows('SELECT id, name, mime, size, sha256, created_at FROM board_files WHERE board_id = $1 ORDER BY id', [id]);
  await zip.add('files.json', json(files.map((f) => ({ id: f.id, name: f.name, mime: f.mime, size: f.size, sha256: f.sha256, createdAt: iso(f.created_at), path: `files/${f.id}-${safeName(f.name)}` }))));
  for (const f of files) await zip.addPieces(`files/${f.id}-${safeName(f.name)}`, reader('file', id, f.id));
  for (const a of await rows('SELECT id, mime FROM comment_images WHERE board_id = $1 AND sent ORDER BY id', [id])) await zip.addPieces(`attachments/${a.id}.${extOf(a.mime)}`, reader('attachment', id, a.id));
  for (const { id: rid } of await rows('SELECT id FROM board_recordings WHERE board_id = $1 ORDER BY id', [id])) {
    const r = await db.one('SELECT title, author_name, duration_ms, track, audio_type, created_at, cut_at FROM board_recordings WHERE id = $1', [rid]);
    if (!r) continue; // eben gelöscht: kommt mit dem Zurückgehaltenen
    await zip.add(`recordings/${rid}.json`, json({ title: r.title, author: r.author_name, durationMs: r.duration_ms, createdAt: iso(r.created_at), shortenedAt: iso(r.cut_at), track: r.track }));
    if (r.audio_type) await zip.addPieces(`recordings/${rid}.${extOf(r.audio_type)}`, recordingReader(id, rid, r.duration_ms));
  }
  for (const { id: vid } of await rows('SELECT id FROM board_versions WHERE board_id = $1 ORDER BY id', [id])) {
    const v = await db.one('SELECT kind, label, name, created_at, data FROM board_versions WHERE id = $1', [vid]);
    if (v) await zip.add(`versions/${vid}.json`, json({ kind: v.kind, label: v.label, name: v.name, createdAt: iso(v.created_at), elements: who.all(v.data) }));
  }
  return b.name;
}

const START = { startElement: 'elements', startSlideNote: 'slide-notes', startBoardNotes: 'board-notes' };
// Was auf dem Board schon gelöscht ist, und der Stand zu Beginn. Nach dem Lebenden gelesen: Was währenddessen gelöscht wird, fehlt so nirgends
async function removed(zip, id, who) {
  const list = await rows('SELECT id, kind, ref, removed_at, pg_column_size(meta) AS size, content IS NOT NULL AS has FROM legal_archive WHERE board_id = $1 ORDER BY kind, id', [id]);
  const groups = new Map();
  for (const x of list) {
    if (!['version', 'file', 'attachment', 'recording'].includes(x.kind)) {
      const key = START[x.kind] ? `start/hold-${x.ref.split(':')[0]}-${START[x.kind]}` : `removed/${x.kind}`;
      const all = groups.get(key)?.all || groups.set(key, { kind: x.kind, all: [] }).get(key).all;
      let g = all.at(-1);
      if (!g || g.ids.length >= GROUP.rows || g.bytes + x.size > GROUP.bytes) all.push(g = { ids: [], bytes: 0 });
      g.ids.push(x.id);
      g.bytes += x.size;
      continue;
    }
    const m = (await db.one('SELECT meta FROM legal_archive WHERE id = $1', [x.id]))?.meta;
    if (!m) throw new Error('Zurückgehaltenes fehlt');
    const base = `removed/${x.kind}s/${x.id}-${safeName(x.ref, 60)}`;
    const more = x.kind === 'version' ? { elements: who.all(m.elements) } : {};
    await zip.add(`${base}.json`, json({ id: x.ref, removedAt: iso(x.removed_at), ...m, ...more }));
    if (x.has) await zip.addPieces(x.kind === 'file' ? `${base}-${safeName(m.name)}` : `${base}.${extOf(m.mime || m.audioType)}`, keptReader(x.id));
  }
  for (const [path, { kind, all }] of groups) {
    for (const [i, g] of all.entries()) {
      const part = await rows('SELECT ref, removed_at, meta FROM legal_archive WHERE id = ANY($1::bigint[]) ORDER BY id', [g.ids]);
      await zip.add(`${path}-${String(i + 1).padStart(4, '0')}.json`, json(part.map((r) => ({ ...(START[kind] ? { recordedAt: iso(r.removed_at) } : { id: r.ref, removedAt: iso(r.removed_at) }), content: /element$/i.test(kind) ? who.clean(r.meta) : r.meta }))));
    }
  }
  return list.filter((x) => !START[x.kind]).length;
}

/** Zeilenweise Text für Menschen, in der Sprache der Anfrage */
const readme = () => [
  'Export eines Boards unter Aufbewahrung',
  '',
  'Enthalten: alle Inhalte des Boards mit Kommentaren, Chat, Notizen, Dateien, Aufzeichnungen, Prüfungen und Versionen, auch private und verborgene. Der Ordner „removed“ enthält, was seit Beginn der Aufbewahrung gelöscht wurde, der Ordner „start“ den Stand zu Beginn.',
  'Ohne Namen: Beiträge aus anonymem Sammeln und aus dem Inkognito-Modus, auch in älteren Fassungen. Gibt es solche Beiträge, bleiben auch private ohne Namen. Einzelne Stimmen und die löschende Person nennt der Export nicht.',
  'Nicht enthalten: was vor Beginn der Aufbewahrung gelöscht war, was weniger als etwa eine Sekunde bestand, und Zwischenstände geänderter Inhalte, soweit sie weder im Stand zu Beginn noch in einer Version stehen. Von Notizen und Dokumenten bleibt eine frühere Fassung, wenn sie geleert oder auf weniger als die Hälfte gekürzt wurden, sonst höchstens alle zehn Minuten eine.',
  'Prüfsummen: SHA256SUMS nennt zu jeder Datei den SHA-256-Wert (Prüfung mit „sha256sum -c SHA256SUMS“). Der Wert des ganzen Archivs steht im Sicherheitsprotokoll.',
].map((l) => (l ? tr(l) : l)).join('\n') + '\n';

async function send(req, res, admin, key) {
  const t = tickets.get(String(key));
  if (!t || t.until < Date.now() || t.adminId !== String(admin.id)) throw new HttpError(404, 'Dieser Abruf ist abgelaufen. Bitte starte den Export noch einmal.');
  await alone(admin.id, async () => {
    if (!tickets.delete(String(key))) throw new HttpError(404, 'Dieser Abruf ist abgelaufen. Bitte starte den Export noch einmal.');
    const h = await assertHeld(t.holdId, t.boardId), by = admin.display_name || admin.username, details = { hold: t.holdId, by, board: t.boardId };
    await saved(t.boardId);
    const who = names(await anonIds(t.boardId));
    await audit.write(req, 'hold_export', { actorId: admin.id, details }); // Ohne Eintrag kein Export
    let done = null, checked = Date.now();
    const write = async (buf) => {
      if (res.destroyed) throw new Error('Verbindung beendet');
      if (Date.now() - checked >= AGAIN_MS) { // Ein Export dauert: Endet das Recht der Administration, endet auch er
        await recheck(req);
        checked = Date.now();
      }
      if (!res.headersSent) {
        res.writeHead(200, { 'Content-Type': 'application/zip', 'Content-Disposition': `attachment; filename="board-${t.boardId.replace(/[^\w-]/g, '_')}-${new Date().toISOString().slice(0, 10)}.zip"`, 'Cache-Control': 'no-store', 'Content-Security-Policy': "sandbox; default-src 'none'" });
      }
      if (!res.write(buf) && !(await drained(res))) throw new Error('Verbindung beendet');
    };
    try {
      const zip = zipStream(write);
      await zip.add('README.txt', readme());
      const name = await live(zip, t.boardId, who), kept = await removed(zip, t.boardId, who);
      // Während des Exports anonym geworden, was schon mit Namen im Archiv steht: abbrechen, der nächste Export lässt die Namen weg
      const notSaved = await saved(t.boardId);
      if (who.exposed(await anonIds(t.boardId))) throw new Error('Beiträge wurden während des Exports anonym');
      const starts = await rows('SELECT hold_id, captured_at FROM legal_hold_boards WHERE board_id = $1 ORDER BY hold_id', [t.boardId]);
      await zip.add('manifest.json', json({
        format: 'vibeboard-legal-export', version: 1, vibeboard: pkg.version, exportedAt: new Date().toISOString(), exportedBy: by,
        board: { id: t.boardId, name }, hold: { id: t.holdId, label: h.label, startedAt: iso(h.started_at) }, startStates: starts.map((s) => ({ hold: String(s.hold_id), recordedAt: iso(s.captured_at) })), removedItems: kept, notSaved, files: [...zip.files],
      }));
      await zip.add('SHA256SUMS', zip.files.map((f) => `${f.sha256}  ${f.path}\n`).join(''));
      done = await zip.end();
      res.end();
      log.info('Board unter Aufbewahrung exportiert', { boardId: t.boardId, bytes: done.bytes, userId: admin.id });
    } catch (err) {
      if (!res.headersSent) throw err;
      log.warn('Export abgebrochen', { boardId: t.boardId, err });
      res.destroy(); // Unvollständig: Der Browser soll den Abruf als gescheitert melden
    } finally {
      audit.log(req, 'hold_export_done', { actorId: admin.id, details: { ...details, complete: !!done, ...(done || {}) } });
    }
  });
}

module.exports = { ticket, send, names, saved };
