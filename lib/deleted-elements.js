'use strict';
// Gelöschte Elemente aufbewahren und aus dem Aktivitätsverlauf an ihre alte Stelle zurückholen. Aufbewahrt wird beim Speichern der
// Löschung (boards.js), private Elemente nie. Zurückgeholt wird über boards.applyOps, damit alle Regeln für Änderungen gelten.
const log = require('./log').child('deleted-elements');
const db = require('./db');
const settings = require('./settings');
const { pack } = require('./doc-body');

const MAX_PER_BOARD = 500;
const MAX_BOARD_BYTES = 50 * 1024 * 1024;

// Meldungen zu Beiträgen in Kommentaren
const COMMENT_KINDS = ['mention', 'reply', 'comment', 'task', 'mention_all', 'due_soon'];

const fail = (message, status, code) => Object.assign(new Error(message), { status, code });

// Striche entfallen zuerst: Einmal Radieren löscht leicht Hunderte und verdrängte sonst alles andere
const STROKES = ['pen', 'highlighter'];
// Leer verworfene neue Texte und Mindmap-Knoten sind nichts zum Wiederherstellen
const empty = (el) => (el.type === 'text' || (el.type === 'shape' && el.mind)) && !String(el.text || '').trim();

// Verschwindet Verborgenes oder Privates vom Board, gibt es kein Element mehr, an dem sich ablesen ließe, wer davon wissen darf. Was mit seiner Kennung
// verknüpft ist, sehen danach nur Moderierende (Sprechernotizen, Prüfungen), und Meldungen mit Titel oder Auszug entfallen.
async function seal(c, boardId, ids) {
  if (!ids.length) return;
  await require('./slide-notes').restrict(c, boardId, ids);
  await require('./reviews').restrict(c, boardId, ids);
  await c.query('DELETE FROM notifications WHERE board_id = $1 AND element_id = ANY($2::text[])', [boardId, ids]);
}
// Ein gelöschter Kommentar: Seine Meldungen trügen den Text weiter
const dropCommentNews = async (c, boardId, ids) => {
  if (ids.length) await c.query(`DELETE FROM notifications WHERE board_id = $1 AND element_id = ANY($2::text[]) AND kind = ANY($3::text[])`, [boardId, ids, COMMENT_KINDS]);
};

// Was davon beim Speichern gesperrt wird: Verborgenes und Privates
const sealedOf = (entries) => [...entries].filter(([, e]) => !e || e.concealed || e.el.concealed).map(([id]) => id);

// entries: Kennung → { el, owner, concealed, attached, by, at } oder null (nicht aufbewahren, frühere Fassung verwerfen)
async function save(c, boardId, entries) {
  const keep = new Map();
  let bytes = 0;
  // Schon hier begrenzen, sonst ginge beim Löschen vieler Bilder alles auf einmal an die Datenbank; limit() entscheidet wie hier
  const rank = ([, e]) => (STROKES.includes(e.el.type) ? 1 : 0);
  for (const [id, e] of [...entries].filter(([, x]) => x && !empty(x.el)).sort((a, b) => rank(a) - rank(b))) {
    const size = JSON.stringify(pack(e.el)).length;
    if (keep.size >= MAX_PER_BOARD || bytes + size > MAX_BOARD_BYTES) continue;
    bytes += size;
    keep.set(id, e);
  }
  await seal(c, boardId, sealedOf(entries));
  await dropCommentNews(c, boardId, [...entries].filter(([, e]) => e?.el.type === 'comment').map(([id]) => id));
  const drop = [...entries.keys()].filter((id) => !keep.has(id));
  if (drop.length) await c.query('DELETE FROM deleted_elements WHERE board_id = $1 AND id = ANY($2::text[])', [boardId, drop]);
  const num = (v) => (/^\d+$/.test(String(v ?? '')) ? String(v) : null);
  const list = [...keep].map(([id, e]) => ({ id, type: e.el.type, data: pack(e.el), owner: num(e.owner), concealed: e.concealed, attached: e.attached, by: num(e.by), at: e.at }));
  if (!list.length) return;
  await c.query(
    `INSERT INTO deleted_elements (board_id, id, type, data, owner_id, concealed, attached, deleted_by, deleted_at)
     SELECT $1, e->>'id', e->>'type', e->'data', o.id, (e->>'concealed')::boolean, (e->>'attached')::boolean, u.id, to_timestamp((e->>'at')::float8 / 1000)
       FROM jsonb_array_elements($2::jsonb) e LEFT JOIN users o ON o.id = (e->>'owner')::bigint LEFT JOIN users u ON u.id = (e->>'by')::bigint
     ON CONFLICT (board_id, id) DO UPDATE SET type = EXCLUDED.type, data = EXCLUDED.data, owner_id = EXCLUDED.owner_id, concealed = EXCLUDED.concealed,
       attached = EXCLUDED.attached, deleted_by = EXCLUDED.deleted_by, deleted_at = EXCLUDED.deleted_at`, [boardId, JSON.stringify(list)]);
}

// Obergrenze je Board: die ältesten zuerst weg. pg_column_size misst, ohne große Inhalte auszupacken.
async function limit(boardId) {
  await db.query(
    `DELETE FROM deleted_elements d USING (
       SELECT id, row_number() OVER w AS n, sum(pg_column_size(data)) OVER w AS bytes FROM deleted_elements WHERE board_id = $1
       WINDOW w AS (ORDER BY type = ANY($4::text[]), deleted_at DESC, id)
     ) x WHERE d.board_id = $1 AND d.id = x.id AND (x.n > $2 OR x.bytes > $3)`, [boardId, MAX_PER_BOARD, MAX_BOARD_BYTES, STROKES]);
}

// Was diese Person zurückholen darf: Inhalte verborgener Bereiche nur die Moderation, Kommentare nur, wer sie gelöscht hat, oder der Besitzer
// Ob das Element wieder da ist, sagt der Speicher (b.elements), die Datenbank hinkt bis zu einer Sekunde nach.
const ALLOWED = `d.deleted_at > now() - make_interval(days => $2)
  AND ($3 OR NOT d.concealed) AND (d.type <> 'comment' OR $4 OR d.deleted_by = $5)`;

async function allowedArgs(b, uid, role) {
  const boards = require('./boards');
  return [b.id, (await settings.get()).collab.trashDays, boards.isFacilitator(b, uid, role), role === 'owner', uid];
}

// Welche dieser Elemente bietet der Verlauf zum Wiederherstellen an?
async function restorable(boardId, ids, uid, role) {
  const boards = require('./boards');
  if (!ids.length || !boards.canEdit(role)) return new Set();
  const b = await boards.load(boardId);
  if (!b || b.archived) return new Set();
  if (b.trash.size || b.flushing) await boards.flushBoard(boardId);
  const rows = (await db.query(`SELECT d.id FROM deleted_elements d WHERE d.board_id = $1 AND ${ALLOWED} AND d.id = ANY($6::text[])`, [...await allowedArgs(b, uid, role), ids])).rows;
  return new Set(rows.map((r) => r.id).filter((x) => !b.elements.has(x)));
}

// Einträge des Verlaufs zu Verborgenem gehen an Teilnehmende ohne Auszug, auch wenn er entstand, als es noch zu sehen war (activity.conceal räumt
// Neues auf, hier geht es auch um Älteres). Ebenso, was verborgen gelöscht wurde.
async function blankConcealed(boardId, items, uid, role) {
  const boards = require('./boards');
  const b = await boards.load(boardId);
  if (!b || boards.isFacilitator(b, uid, role)) return;
  const ids = [...new Set(items.filter((i) => i.label && i.elementId).map((i) => i.elementId))];
  const gone = ids.filter((id) => !b.elements.has(id));
  const kept = gone.length ? (await db.query('SELECT id FROM deleted_elements WHERE board_id = $1 AND id = ANY($2::text[]) AND concealed', [boardId, gone])).rows.map((r) => r.id) : [];
  // Ab hier kein await: Es zählt, was jetzt verborgen ist
  const covered = new Set([...boards.concealedOf(b), ...kept.filter((id) => !b.elements.has(id)), ...[...b.trash].filter(([id, e]) => e?.concealed && !b.elements.has(id)).map(([id]) => id)]);
  const priv = (id) => b.elements.get(id)?.priv && String(b.elements.get(id).priv) !== uid;
  for (const i of items) if (i.elementId && (covered.has(i.elementId) || priv(i.elementId))) i.label = '';
}

const REFUSED = {
  editLock: 'Die Moderation hat das Bearbeiten gesperrt.',
  concealed: 'Dieser Bereich ist verborgen. Nur der Besitzer oder die Moderation kann hier etwas ändern.',
  reviewLock: 'Dieser Bereich wird gerade geprüft und ist dafür gesperrt.',
  archived: 'Dieses Board ist archiviert und schreibgeschützt.',
};

// sender: { uid, role, user: { name, color } } – ohne clientId, damit auch die anfragende Person das Element über den Echtzeit-Kanal erhält
async function restore(boardId, id, sender) {
  const boards = require('./boards');
  const b = await boards.load(boardId);
  if (!b) throw fail('Board nicht gefunden.', 404);
  if (b.trash.size || b.flushing) await boards.flushBoard(boardId);
  // Verbinder, die nur mit einem ihrer Enden gelöscht wurden, kommen mit ihm zurück
  const rows = (await db.query(
    `SELECT d.id, d.data, d.owner_id, d.concealed FROM deleted_elements d WHERE d.board_id = $1 AND ${ALLOWED}
        AND (d.id = $6 OR (d.attached AND d.type = 'connector' AND $6 IN (d.data#>>'{from,id}', d.data#>>'{to,id}')))`, [...await allowedArgs(b, sender.uid, sender.role), id])).rows;
  const main = rows.find((r) => r.id === id);
  const files = require('./files');
  if (main) await files.dropMissing(boardId, [main.data]);
  // Ab hier kein await: Der Stand des Boards darf sich zwischen Prüfen und Übernehmen nicht ändern
  if (b.restoring || b.removed || boards.cache.get(boardId) !== b) throw fail('Board wird gerade wiederhergestellt.', 409);
  if (b.elements.has(id)) throw fail('Das Element ist schon wieder auf dem Board.', 409);
  if (!main) throw fail('Dieses Element lässt sich nicht mehr wiederherstellen.', 404);
  const there = (end) => !end || !end.id || end.id === id || b.elements.has(end.id);
  if (main.data.type === 'connector' && !(there(main.data.from) && there(main.data.to))) {
    throw fail('Diese Verbindung lässt sich erst wiederherstellen, wenn beide verbundenen Elemente wieder da sind.', 409);
  }
  const list = [main, ...rows.filter((r) => r !== main && !b.elements.has(r.id) && there(r.data.from) && there(r.data.to))];
  for (const r of list) boards.rememberDeleted(b, r.data, r.owner_id && String(r.owner_id), r.concealed);
  const reply = boards.applyOps(b, list.map((r) => ({ op: 'upsert', el: r.data })), { ...sender, recovers: id });
  if (!b.elements.has(id)) throw fail(REFUSED[reply.blocked] || 'Dieses Element lässt sich nicht mehr wiederherstellen.', 403);
  // Nur die Moderation gibt die Notiz wieder frei: Die Aufbewahrung kennt evtl. schon eine neuere, unverfängliche Fassung des Frames
  if (main.data.type === 'frame' && boards.isFacilitator(b, sender.uid, sender.role)) await require('./slide-notes').release(boardId, [id]);
  log.info('Gelöschtes Element wiederhergestellt', { boardId, elementId: id, connectors: list.length - 1, userId: sender.uid });
  return { id };
}

/**
 * Rückgängig nach einem Neustart: Der Browser schickt ein gelöschtes Element neu, und der Speicher weiß nicht mehr, was daran hing (Ticket, Autorschaft,
 * Reaktionen). Holt es aus der Aufbewahrung. Wer nur Beiträge schreiben darf, holt nur eigene Notizen zurück, Verborgenes nur die Moderation; Kommentare kommen nur über den Verlauf zurück. Liefert eine Funktion,
 * die es vermerkt: Sie gehört unmittelbar vor applyOps, ohne await dazwischen.
 */
async function recall(b, ops, uid, role) {
  const boards = require('./boards');
  const open = (id) => boards.validId(id) && b.keptGone?.has(id) && !b.elements.has(id) && !b.deletedMeta?.has(id);
  const ids = b.keptGone?.size ? [...new Set(ops.filter((o) => o?.op === 'upsert' && open(o.el?.id)).map((o) => o.el.id))].slice(0, MAX_PER_BOARD) : [];
  if (!ids.length) return () => {};
  const rows = (await db.query(`SELECT id, type, data, owner_id, concealed FROM deleted_elements WHERE board_id = $1 AND id = ANY($2::text[]) AND type <> 'comment'`, [b.id, ids])).rows;
  return () => {
    const fac = boards.isFacilitator(b, String(uid), role), may = (r) => boards.canEdit(role) || (r.type === 'sticky' && String(r.owner_id) === String(uid));
    for (const r of rows) if (open(r.id) && may(r) && (fac || !r.concealed)) boards.rememberDeleted(b, r.data, r.owner_id && String(r.owner_id), r.concealed);
  };
}

// Abgelaufene und längst wieder vorhandene Elemente entfernen
async function cleanup(days) {
  const r = await db.patient(
    `DELETE FROM deleted_elements d WHERE d.deleted_at < now() - make_interval(days => $1)
        OR EXISTS (SELECT 1 FROM elements e WHERE e.board_id = d.board_id AND e.id = d.id)`, [days]);
  if (r.rowCount) log.info('Aufbewahrte gelöschte Elemente entfernt', { count: r.rowCount });
}

module.exports = { COMMENT_KINDS, seal, sealedOf, dropCommentNews, save, limit, restorable, recall, blankConcealed, restore, cleanup };
