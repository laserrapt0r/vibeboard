'use strict';
// Aufbewahrungspflicht: Die Administration stellt Boards oder Personen unter Aufbewahrung. Durchgesetzt wird sie in der Datenbank (Migration 38):
// Trigger verhindern das endgültige Löschen von Boards und Konten und legen von allem, was auf einem erfassten Board gelöscht wird, vorher eine
// Kopie in legal_archive. Neue Tabellen mit Inhalten eines Boards brauchen dort einen Trigger.
// Dazu kommt je Aufbewahrung und Board der Stand zu Beginn (capture): Wer überschreibt statt zu löschen, lässt damit nichts verschwinden.
//
// Auf dem Board ändert sich nichts. Wer ein erfasstes Board endgültig löschen will, erfährt nur, dass es zurzeit nicht geht, nicht warum.
const db = require('./db');
const { byName } = require('./collate');
const audit = require('./audit');
const log = require('./log').child('legal-hold');
const { HttpError } = require('./http');
const { plainText } = require('./plain-text');

const GRACE_DAYS = 7; // wie in board_kept
const MAX_LABEL = 200;
const CAPTURE_MS = 15000;
const LIMITS = { warnBytes: 5 * 1024 ** 3 }; // ab hier Hinweis in Administration und Protokoll; verworfen wird nie etwas
const WARN_EVERY_MS = 24 * 3600000;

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

// Größe je Board, ohne Inhalte zu lesen. Der Stand zu Beginn zählt zur Größe, aber nicht als Gelöschtes.
const SIZES = `SELECT board_id, count(*) FILTER (WHERE kind NOT LIKE 'start%')::int AS n, sum(pg_column_size(meta) + COALESCE(octet_length(content), 0))::bigint AS bytes FROM legal_archive`;
/** Zurückgehaltenes insgesamt; ein Board mit mehreren Aufbewahrungen zählt einmal */
async function usage() {
  const bytes = Number((await db.one(`SELECT COALESCE(sum(bytes), 0) AS bytes FROM (${SIZES} GROUP BY board_id) s`)).bytes);
  return { bytes, large: bytes >= LIMITS.warnBytes };
}

/* ---------------- Stand zu Beginn ---------------- */

// Unmittelbar in der Datenbank kopiert, je Element eine Zeile: So kommt es weder auf den Arbeitsspeicher noch auf die Größe des Boards an.
async function captureOne(holdId, boardId) {
  const boards = require('./boards'), live = boards.cache.get(boardId), seq = live?.seq;
  await boards.flushBoard(boardId);
  if (live && !live.removed && live.savedSeq < seq) throw new Error('Offene Änderungen ließen sich nicht speichern');
  await db.tx(async (c) => {
    const due = (await c.query(
      `SELECT 1 FROM legal_hold_boards hb JOIN legal_holds h ON h.id = hb.hold_id
        WHERE hb.hold_id = $1 AND hb.board_id = $2 AND hb.captured_at IS NULL AND h.ended_at IS NULL FOR UPDATE OF hb`, [holdId, boardId])).rows.length;
    if (!due) return;
    for (const [kind, ref, meta, table] of [
      ['startElement', 'x.id', 'x.data', 'elements'],
      ['startSlideNote', 'x.element_id', `jsonb_build_object('elementId', x.element_id, 'text', x.text)`, 'slide_notes'],
      ['startBoardNotes', `'notes'`, `jsonb_build_object('text', x.text, 'runs', x.runs)`, 'board_notes'],
    ]) {
      await c.query(
        `INSERT INTO legal_archive (board_id, kind, ref, digest, meta)
         SELECT s.board_id, '${kind}', $2::text || s.ref, encode(sha256(convert_to(s.meta::text, 'UTF8')), 'hex'), s.meta
           FROM (SELECT x.board_id, ${ref} AS ref, ${meta} AS meta FROM ${table} x WHERE x.board_id = $1) s
         ON CONFLICT DO NOTHING`, [boardId, `${holdId}:`]);
    }
    await c.query('UPDATE legal_hold_boards SET captured_at = now() WHERE hold_id = $1 AND board_id = $2', [holdId, boardId]);
  });
}

// Alles Offene nacheinander. Was scheitert oder ein Neustart unterbricht, bleibt offen und kommt beim nächsten Mal dran.
let running = null;
const capture = () => running || (running = captureAll().finally(() => (running = null)));
async function captureAll() {
  const failed = [];
  for (;;) {
    const x = await db.one(
      `SELECT hb.hold_id, hb.board_id FROM legal_hold_boards hb JOIN legal_holds h ON h.id = hb.hold_id
        WHERE hb.captured_at IS NULL AND h.ended_at IS NULL AND NOT (hb.hold_id || ':' || hb.board_id = ANY($1::text[])) ORDER BY hb.added_at LIMIT 1`, [failed]);
    if (!x) return;
    await captureOne(x.hold_id, x.board_id).catch((err) => {
      failed.push(`${x.hold_id}:${x.board_id}`);
      log.error('Stand zu Beginn der Aufbewahrung ließ sich nicht festhalten, der nächste Versuch folgt', { holdId: String(x.hold_id), boardId: x.board_id, err });
    });
  }
}

function schedule() {
  const run = () => capture().catch((err) => log.error('Offene Aufbewahrungen ließen sich nicht lesen', { err }));
  run();
  setInterval(run, CAPTURE_MS).unref();
}

const time = (t) => (t ? new Date(t).getTime() : null);

async function list() {
  const rows = (await db.query(
    `WITH sizes AS (${SIZES} GROUP BY board_id)
     SELECT h.id, h.label, h.target, h.user_id, h.target_name, h.started_at, h.ended_at,
            COALESCE(c.display_name, c.username) AS by, COALESCE(e.display_name, e.username) AS ended_by,
            b.boards, b.pending, b.bytes
       FROM legal_holds h
       LEFT JOIN LATERAL (SELECT count(*)::int AS boards, count(*) FILTER (WHERE hb.captured_at IS NULL)::int AS pending, COALESCE(sum(s.bytes), 0) AS bytes
                            FROM legal_hold_boards hb LEFT JOIN sizes s ON s.board_id = hb.board_id WHERE hb.hold_id = h.id) b ON true
       LEFT JOIN users c ON c.id = h.created_by LEFT JOIN users e ON e.id = h.ended_by
      ORDER BY h.ended_at IS NOT NULL, h.started_at DESC, h.id DESC LIMIT 1000`)).rows;
  return rows.map((h) => ({ id: String(h.id), label: h.label, target: h.target, name: h.target_name, startedAt: time(h.started_at), by: h.by || '', endedAt: time(h.ended_at), endedBy: h.ended_by || '', boards: h.boards, bytes: Number(h.bytes), pending: h.ended_at ? 0 : h.pending }));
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
    `SELECT b.id, b.name, b.deleted_at, hb.captured_at, COALESCE(o.display_name, o.username) AS owner, a.n, a.bytes
       FROM legal_hold_boards hb JOIN boards b ON b.id = hb.board_id LEFT JOIN users o ON o.id = b.owner_id
       LEFT JOIN LATERAL (${SIZES} WHERE board_id = b.id GROUP BY board_id) a ON true
      WHERE hb.hold_id = $1 ORDER BY ${byName('b.name')}, b.id`, [id])).rows;
  return { id: String(h.id), label: h.label, active: !h.ended_at, boards: rows.map((b) => ({ id: b.id, name: b.name, owner: b.owner || '', trashed: !!b.deleted_at, kept: b.n || 0, keptBytes: Number(b.bytes || 0), capturedAt: time(b.captured_at) })) };
}

async function create(req, admin, body) {
  const label = plainText(body.label, MAX_LABEL);
  if (!label) throw new HttpError(400, 'Bitte gib den Anlass an.');
  const person = body.userId !== undefined;
  if (person === (body.boardId !== undefined)) throw new HttpError(400, 'Bitte wähle ein Board oder eine Person.');
  const target = String(person ? body.userId : body.boardId);
  if (person ? !/^\d{1,18}$/.test(target) : !/^[\w-]{1,64}$/.test(target)) throw new HttpError(404, person ? 'Benutzer nicht gefunden.' : 'Board nicht gefunden.');
  const by = admin.display_name || admin.username;
  const made = await db.again(() => db.tx(async (c) => {
    await c.query(`SET LOCAL lock_timeout = '5s'`);
    // Kurz keine Änderungen an Besitz und Mitgliedschaft: Ein Board, das im selben Augenblick entsteht, fehlte sonst
    if (person) await c.query('LOCK TABLE boards, board_members IN SHARE MODE');
    const row = (await c.query(person ? `SELECT COALESCE(display_name, username) AS name FROM users WHERE id = $1 AND role <> 'guest' FOR KEY SHARE` : 'SELECT name FROM boards WHERE id = $1 FOR KEY SHARE', [target])).rows[0];
    if (!row) throw new HttpError(404, person ? 'Benutzer nicht gefunden.' : 'Board nicht gefunden.');
    const id = (await c.query('INSERT INTO legal_holds (label, target, user_id, target_name, created_by) VALUES ($1, $2, $3, $4, $5) RETURNING id',
      [label, person ? 'user' : 'board', person ? target : null, row.name, admin.id])).rows[0].id;
    const boards = (await c.query(person
      ? 'INSERT INTO legal_hold_boards (hold_id, board_id) SELECT $1::bigint, id FROM boards WHERE owner_id = $2 UNION SELECT $1::bigint, board_id FROM board_members WHERE user_id = $2'
      : 'INSERT INTO legal_hold_boards (hold_id, board_id) VALUES ($1, $2)', [id, target])).rowCount;
    await audit.write(req, 'hold_started', { actorId: admin.id, userId: person ? target : null, details: { hold: String(id), by, label, ...(person ? {} : { board: target }), boards } }, c);
    return { id: String(id), boards };
  })).catch((e) => {
    // Lange Sperren halten nur Löschläufe und Sammelaktionen; warten hieße, dass so lange niemand ein Board anlegen kann
    if (e.code === '55P03') throw new HttpError(409, 'Gerade laufen größere Änderungen an Boards. Bitte versuche es in einer Minute noch einmal.', 'conflict');
    throw e;
  });
  log.info('Aufbewahrung begonnen', { holdId: made.id, boards: made.boards, userId: admin.id });
  // Ein Board sofort. Bei einer Person können es viele und große sein: im Hintergrund, die Oberfläche zeigt, was noch fehlt
  if (person) capture().catch((err) => log.error('Offene Aufbewahrungen ließen sich nicht lesen', { err }));
  else await captureOne(made.id, target).catch((err) => log.error('Stand zu Beginn der Aufbewahrung ließ sich nicht festhalten, der nächste Versuch folgt', { holdId: made.id, boardId: target, err }));
  return made;
}

// Zurückgehaltenes bleibt noch GRACE_DAYS Tage liegen: So lange räumt nichts von selbst auf. Besitzer können ihr Board aber sofort selbst löschen.
async function end(req, admin, id) {
  checkId(id);
  const h = await db.tx(async (c) => {
    const row = (await c.query('UPDATE legal_holds SET ended_at = now(), ended_by = $2 WHERE id = $1 AND ended_at IS NULL RETURNING id, label, user_id', [id, admin.id])).rows[0];
    if (!row) throw new HttpError(404, 'Aufbewahrung nicht gefunden oder schon aufgehoben.');
    await audit.write(req, 'hold_ended', { actorId: admin.id, userId: row.user_id, details: { hold: String(row.id), by: admin.display_name || admin.username, label: row.label } }, c);
    return row;
  });
  log.info('Aufbewahrung aufgehoben', { holdId: String(h.id), userId: admin.id });
}

/** Zurückgehaltenes löschen, das keine Aufbewahrung mehr braucht. Aufgehobene bleiben ein Jahr als Nachweis, wie das Sicherheitsprotokoll. */
let warnedAt = 0;
async function cleanup() {
  const due = (await db.patient('SELECT board_id FROM (SELECT DISTINCT board_id FROM legal_archive) a WHERE NOT board_kept(board_id)')).rows;
  for (const { board_id: id } of due) {
    const r = await db.patient('DELETE FROM legal_archive WHERE board_id = $1 AND NOT board_kept($1)', [id]);
    if (r.rowCount) log.info('Zurückgehaltene Inhalte nach Ende der Aufbewahrung gelöscht', { boardId: id, count: r.rowCount });
  }
  await db.patient(`DELETE FROM legal_holds WHERE ended_at < now() - interval '365 days'`);
  const now = await usage();
  if (now.large && Date.now() - warnedAt > WARN_EVERY_MS) {
    warnedAt = Date.now();
    log.warn('Zurückgehaltene Inhalte unter Aufbewahrung brauchen viel Speicherplatz', { bytes: now.bytes });
  }
}

module.exports = { explain, heldAmong, list, get, boardsOf, create, end, cleanup, capture, schedule, usage, checkId, LIMITS, GRACE_DAYS };
