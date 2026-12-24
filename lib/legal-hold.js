'use strict';
// Aufbewahrungspflicht: Die Administration stellt Boards oder Personen unter Aufbewahrung. Durchgesetzt wird sie in der Datenbank (Migration 38):
// Trigger verhindern das endgültige Löschen von Boards und Konten und legen von allem, was auf einem erfassten Board gelöscht wird, vorher eine
// Kopie in legal_archive. Neue Tabellen mit Inhalten eines Boards brauchen dort einen Trigger.
//
// Auf dem Board ändert sich nichts. Wer ein erfasstes Board endgültig löschen will, erfährt nur, dass es zurzeit nicht geht, nicht warum.
const db = require('./db');
const audit = require('./audit');
const log = require('./log').child('legal-hold');
const { HttpError } = require('./http');
const { plainText } = require('./plain-text');

const GRACE_DAYS = 7; // wie in board_kept
const MAX_LABEL = 200;

const REFUSED = {
  VB001: () => new HttpError(409, 'Dieses Board lässt sich zurzeit nicht endgültig löschen. Bitte wende dich an die Administration.', 'board_kept'),
  VB002: () => new HttpError(409, 'Dieses Konto lässt sich zurzeit nicht löschen: Für die Person gilt eine Aufbewahrung. Sperre es stattdessen oder hebe die Aufbewahrung auf.', 'user_kept'),
  VB003: () => new HttpError(409, 'Solange die Aufbewahrung gilt, lässt sich das nicht löschen.', 'kept'),
};
/** Fehler der Trigger als verständliche Antwort, alles andere unverändert */
const explain = (e) => (e && REFUSED[e.code] ? REFUSED[e.code]() : e);

const heldAmong = async (ids, q = db) => (ids.length ? (await q.query('SELECT id FROM unnest($1::text[]) AS t(id) WHERE board_held(id)', [ids])).rows.map((r) => r.id) : []);

const checkId = (id) => {
  if (!/^\d{1,18}$/.test(String(id))) throw new HttpError(404, 'Aufbewahrung nicht gefunden.');
};

const time = (t) => (t ? new Date(t).getTime() : null);

async function list() {
  const rows = (await db.query(
    `SELECT h.id, h.label, h.target, h.user_id, h.target_name, h.started_at, h.ended_at,
            COALESCE(c.display_name, c.username) AS by, COALESCE(e.display_name, e.username) AS ended_by,
            (SELECT count(*)::int FROM legal_hold_boards hb WHERE hb.hold_id = h.id) AS boards
       FROM legal_holds h LEFT JOIN users c ON c.id = h.created_by LEFT JOIN users e ON e.id = h.ended_by
      ORDER BY h.ended_at IS NOT NULL, h.started_at DESC, h.id DESC LIMIT 1000`)).rows;
  return rows.map((h) => ({ id: String(h.id), label: h.label, target: h.target, name: h.target_name, startedAt: time(h.started_at), by: h.by || '', endedAt: time(h.ended_at), endedBy: h.ended_by || '', boards: h.boards }));
}

async function get(id) {
  checkId(id);
  const h = (await db.query('SELECT id, label, target, target_name, started_at, ended_at FROM legal_holds WHERE id = $1', [id])).rows[0];
  if (!h) throw new HttpError(404, 'Aufbewahrung nicht gefunden.');
  return h;
}

/** Erfasste Boards mit dem, was davon schon gelöscht wäre */
async function boardsOf(id) {
  const h = await get(id);
  const rows = (await db.query(
    `SELECT b.id, b.name, b.deleted_at, COALESCE(o.display_name, o.username) AS owner, a.n, a.bytes
       FROM legal_hold_boards hb JOIN boards b ON b.id = hb.board_id LEFT JOIN users o ON o.id = b.owner_id
       LEFT JOIN LATERAL (SELECT count(*)::int AS n, COALESCE(sum(pg_column_size(meta) + COALESCE(octet_length(content), 0)), 0) AS bytes FROM legal_archive x WHERE x.board_id = b.id) a ON true
      WHERE hb.hold_id = $1 ORDER BY b.name, b.id`, [id])).rows;
  return { id: String(h.id), label: h.label, active: !h.ended_at, boards: rows.map((b) => ({ id: b.id, name: b.name, owner: b.owner || '', trashed: !!b.deleted_at, kept: b.n, keptBytes: Number(b.bytes) })) };
}

async function create(req, admin, body) {
  const label = plainText(body.label, MAX_LABEL);
  if (!label) throw new HttpError(400, 'Bitte gib den Anlass an.');
  const person = body.userId !== undefined;
  if (person === (body.boardId !== undefined)) throw new HttpError(400, 'Bitte wähle ein Board oder eine Person.');
  const target = String(person ? body.userId : body.boardId);
  if (person ? !/^\d{1,18}$/.test(target) : !/^[\w-]{1,64}$/.test(target)) throw new HttpError(404, person ? 'Benutzer nicht gefunden.' : 'Board nicht gefunden.');
  const made = await db.again(() => db.tx(async (c) => {
    // Kurz keine Änderungen an Besitz und Mitgliedschaft: Ein Board, das im selben Augenblick entsteht, fehlte sonst
    if (person) await c.query('LOCK TABLE boards, board_members IN SHARE MODE');
    const row = (await c.query(person ? `SELECT COALESCE(display_name, username) AS name FROM users WHERE id = $1 AND role <> 'guest' FOR KEY SHARE` : 'SELECT name FROM boards WHERE id = $1 FOR KEY SHARE', [target])).rows[0];
    if (!row) throw new HttpError(404, person ? 'Benutzer nicht gefunden.' : 'Board nicht gefunden.');
    const id = (await c.query('INSERT INTO legal_holds (label, target, user_id, target_name, created_by) VALUES ($1, $2, $3, $4, $5) RETURNING id',
      [label, person ? 'user' : 'board', person ? target : null, row.name, admin.id])).rows[0].id;
    const boards = (await c.query(person
      ? 'INSERT INTO legal_hold_boards (hold_id, board_id) SELECT $1::bigint, id FROM boards WHERE owner_id = $2 UNION SELECT $1::bigint, board_id FROM board_members WHERE user_id = $2'
      : 'INSERT INTO legal_hold_boards (hold_id, board_id) VALUES ($1, $2)', [id, target])).rowCount;
    return { id: String(id), boards };
  }));
  audit.log(req, 'hold_started', { actorId: admin.id, userId: person ? target : null, details: { hold: made.id, label, ...(person ? {} : { board: target }), boards: made.boards } });
  log.info('Aufbewahrung begonnen', { holdId: made.id, boards: made.boards, userId: admin.id });
  return made;
}

// Zurückgehaltenes bleibt noch GRACE_DAYS Tage liegen: So lange lässt sich ein versehentliches Aufheben durch eine neue Aufbewahrung ausgleichen
async function end(req, admin, id) {
  checkId(id);
  const h = await db.one('UPDATE legal_holds SET ended_at = now(), ended_by = $2 WHERE id = $1 AND ended_at IS NULL RETURNING id, label, user_id', [id, admin.id]);
  if (!h) throw new HttpError(404, 'Aufbewahrung nicht gefunden oder schon aufgehoben.');
  audit.log(req, 'hold_ended', { actorId: admin.id, userId: h.user_id, details: { hold: String(h.id), label: h.label } });
  log.info('Aufbewahrung aufgehoben', { holdId: String(h.id), userId: admin.id });
}

/** Zurückgehaltenes löschen, das keine Aufbewahrung mehr braucht. Aufgehobene bleiben ein Jahr als Nachweis, wie das Sicherheitsprotokoll. */
async function cleanup() {
  const due = (await db.query('SELECT board_id FROM (SELECT DISTINCT board_id FROM legal_archive) a WHERE NOT board_kept(board_id)')).rows;
  for (const { board_id: id } of due) {
    const r = await db.query('DELETE FROM legal_archive WHERE board_id = $1 AND NOT board_kept($1)', [id]);
    if (r.rowCount) log.info('Zurückgehaltene Inhalte nach Ende der Aufbewahrung gelöscht', { boardId: id, count: r.rowCount });
  }
  await db.query(`DELETE FROM legal_holds WHERE ended_at < now() - interval '365 days'`);
}

module.exports = { explain, heldAmong, list, get, boardsOf, create, end, cleanup, checkId, GRACE_DAYS };
