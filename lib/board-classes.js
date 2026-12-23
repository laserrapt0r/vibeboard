'use strict';
// Vertraulichkeitsstufen für Boards. Die Administration legt sie fest; ohne Stufen ist die Funktion aus. Der Platz in der Liste (position) ist die
// Rangfolge: weiter hinten heißt vertraulicher, ein Board ohne Stufe zählt als niedrigste. Die Grenzen einer Stufe setzen Trigger durch
// (Migration 34), hier stehen die verständlichen Meldungen, das Einstufen und das Beenden bestehender Freigaben.
const db = require('./db');
const boards = require('./boards');
const settings = require('./settings');
const audit = require('./audit');
const activity = require('./activity');
const { plainText } = require('./plain-text');
const { HttpError } = require('./http');

const MAX = 20; // steht auch in der Meldung dazu
const LIMITS = { noLinks: 'no_links', noGuests: 'no_guests', noCopy: 'no_copy' };

const view = (k) => ({ id: String(k.id), name: k.name, color: k.color, position: k.position, isDefault: k.is_default, noLinks: k.no_links, noGuests: k.no_guests, noCopy: k.no_copy });
const list = async (c = db) => (await c.query('SELECT * FROM board_classes ORDER BY position, id')).rows;
const publicList = async () => (await list()).map(view);

// Kurzform für Boardlisten und das geöffnete Board: Felder aus COLUMNS
const COLUMNS = `(SELECT jsonb_build_object('id', k.id::text, 'name', k.name, 'color', k.color, 'noLinks', k.no_links, 'noGuests', k.no_guests, 'noCopy', k.no_copy) FROM board_classes k WHERE k.id = b.class_id) AS class`;

/* ---------------- Grenzen ---------------- */

const TEXT = {
  link: 'Die Vertraulichkeitsstufe dieses Boards erlaubt keine Link-Freigabe.',
  guest: 'Die Vertraulichkeitsstufe dieses Boards erlaubt keine Gäste.',
  embed: 'Die Vertraulichkeitsstufe dieses Boards erlaubt keine Einbettung.',
  template: 'Die Vertraulichkeitsstufe dieses Boards erlaubt keine Vorlagenlinks.',
  copy: 'Die Vertraulichkeitsstufe dieses Boards erlaubt das Kopieren nur Besitzern.',
};
const FORBIDS = {
  link: (k) => k.noLinks, guest: (k) => k.noGuests, embed: (k) => k.noLinks || k.noGuests, template: (k) => k.noLinks || k.noCopy, copy: (k) => k.noCopy,
};
const refusal = (what) => new HttpError(403, TEXT[what], 'class_limit');

async function classOf(boardId) {
  return (await db.one(`SELECT ${COLUMNS} FROM boards b WHERE b.id = $1`, [boardId]))?.class || null;
}
// what: link | guest | embed | template | copy
async function assertAllows(boardId, what) {
  const k = await classOf(boardId);
  if (k && FORBIDS[what](k)) throw refusal(what);
}

/* ---------------- Bestehende Freigaben beenden ---------------- */

// In derselben Transaktion wie die Einstufung. ids: Boards der Stufe k. Freigaben enden endgültig und leben mit einer niedrigeren Stufe nicht wieder auf.
async function close(c, k, ids) {
  if (!ids.length) return;
  // Die Trigger setzen link_access und copy_policy, sobald eine der Spalten geschrieben wird
  await c.query(`UPDATE boards SET link_access = link_access, copy_policy = copy_policy WHERE id = ANY($1::text[])
    AND (($2 AND link_access <> 'private') OR ($3 AND copy_policy <> 'owner'))`, [ids, k.no_links, k.no_copy]);
  for (const table of ['guest_links', 'board_embeds', 'template_links']) {
    await c.query(`UPDATE ${table} SET revoked_at = now() WHERE board_id = ANY($1::text[]) AND revoked_at IS NULL AND board_class_forbids(board_id, '${table}')`, [ids]);
  }
}

// Nach der Transaktion: Wer dadurch keinen Zugang mehr hat, wird sofort getrennt, offene Seiten passen ihre Menüs an
async function settle(k, ids) {
  if (k?.no_guests && ids.length) await require('./guests').dropRevoked(ids);
  for (const id of ids) {
    if (k?.no_links) {
      boards.setLinkAccess(id, 'private');
      await boards.kickChanged(id);
    }
    boards.broadcast(id, { type: 'rights' });
  }
}

/* ---------------- Ein Board einstufen ---------------- */

const rank = (k) => (k ? k.position : -1);

// Wer darf herabstufen? Der Besitzer selbst oder, wenn so eingestellt, nur die Administration. Mitbesitzer stufen nur hoch.
const mayLower = async (board, user) => user.role === 'admin' || (boards.isMainOwner(board, user) && (await settings.get()).collab.classLowering !== 'admins');

async function setClass(req, board, user, classId) {
  if (classId !== null && !/^\d{1,18}$/.test(String(classId))) throw new HttpError(404, 'Vertraulichkeitsstufe nicht gefunden.');
  const lower = await mayLower(board, user);
  const done = await db.tx(async (c) => {
    const row = (await c.query('SELECT owner_id, class_id FROM boards WHERE id = $1 AND deleted_at IS NULL FOR UPDATE', [board.id])).rows[0];
    if (!row) throw new HttpError(404, 'Board nicht gefunden.');
    const all = new Map((await c.query('SELECT * FROM board_classes ORDER BY id FOR SHARE')).rows.map((k) => [String(k.id), k]));
    const next = classId === null ? null : all.get(String(classId)), was = row.class_id === null ? null : all.get(String(row.class_id));
    if (next === undefined) throw new HttpError(404, 'Vertraulichkeitsstufe nicht gefunden.');
    if ((next?.id ?? null) === (was?.id ?? null)) return null;
    // Der Besitz kann seit der Prüfung gewechselt haben
    if (rank(next) < rank(was) && !(lower && (user.role === 'admin' || String(row.owner_id) === String(user.id)))) {
      throw new HttpError(403, user.role !== 'admin' && (await settings.get()).collab.classLowering === 'admins' ? 'Herabstufen kann dieses Board nur die Administration.' : 'Herabstufen kann dieses Board nur der Besitzer selbst.', 'class_lowering');
    }
    await c.query('UPDATE boards SET class_id = $2 WHERE id = $1', [board.id, next?.id ?? null]);
    if (next) await close(c, next, [board.id]);
    return { was, next };
  });
  if (!done) return;
  const { was, next } = done, up = rank(next) > rank(was);
  await settle(next, [board.id]);
  audit.log(req, up ? 'board_class_raised' : 'board_class_lowered', { userId: user.id, details: { board: board.id, from: was?.name || null, to: next?.name || null } });
  activity.record(board.id, { userId: String(user.id), name: user.display_name || user.username, color: user.color }, 'classified', null, { label: next?.name || '' });
}

/* ---------------- Verwalten (Administration) ---------------- */

function fields(body, whole) {
  const out = {};
  if (whole || body.name !== undefined) {
    out.name = plainText(body.name, 40);
    if (!out.name) throw new HttpError(400, 'Bitte gib der Vertraulichkeitsstufe einen Namen.');
  }
  if (whole || body.color !== undefined) {
    out.color = String(body.color || '#868e96').toLowerCase();
    if (!/^#[0-9a-f]{6}$/.test(out.color)) throw new HttpError(400, 'Farben bitte als Hexwert angeben, z. B. #4262ff.');
  }
  for (const [k, col] of [...Object.entries(LIMITS), ['isDefault', 'is_default']]) {
    if (body[k] === undefined && !whole) continue;
    if (body[k] !== undefined && typeof body[k] !== 'boolean') throw new HttpError(400, 'Ungültige Einstellung.');
    out[col] = body[k] === true;
  }
  return out;
}

// Reihenfolge der Sperren für alle Änderungen an Stufen: erst die Tabellen, deren Trigger eine Stufe lesen, dann die Stufen selbst
const change = async (fn) => {
  for (let round = 0; ; round++) {
    try {
      return await db.tx(async (c) => {
        await c.query('LOCK TABLE boards, guest_links, board_embeds, template_links, board_classes IN SHARE ROW EXCLUSIVE MODE');
        return fn(c);
      });
    } catch (e) {
      if (!db.isConflict(e) || round >= 3) throw e;
    }
  }
};
const boardsOf = async (c, id) => (await c.query('SELECT id FROM boards WHERE class_id = $1', [id])).rows.map((b) => b.id);
const missing = () => new HttpError(404, 'Vertraulichkeitsstufe nicht gefunden.');
const checkId = (id) => {
  if (!/^\d{1,18}$/.test(String(id))) throw missing();
  return String(id);
};

async function create(req, admin, body) {
  const f = fields(body, true);
  const row = await change(async (c) => {
    const n = (await c.query('SELECT count(*)::int AS n, COALESCE(max(position), -1) + 1 AS next FROM board_classes')).rows[0];
    if (n.n >= MAX) throw new HttpError(409, 'Es sind höchstens 20 Vertraulichkeitsstufen möglich.');
    if (f.is_default) await c.query('UPDATE board_classes SET is_default = false WHERE is_default');
    return (await c.query('INSERT INTO board_classes (name, color, position, is_default, no_links, no_guests, no_copy) VALUES ($1, $2, $3, $4, $5, $6, $7) RETURNING *',
      [f.name, f.color, n.next, f.is_default, f.no_links, f.no_guests, f.no_copy])).rows[0];
  });
  audit.log(req, 'board_class_changed', { actorId: admin.id, details: { action: 'create', ...view(row) } });
  return view(row);
}

async function update(req, admin, id, body) {
  checkId(id);
  const f = fields(body, false);
  const { row, ids } = await change(async (c) => {
    const was = (await c.query('SELECT * FROM board_classes WHERE id = $1', [id])).rows[0];
    if (!was) throw missing();
    const k = { ...was, ...f };
    if (k.is_default && !was.is_default) await c.query('UPDATE board_classes SET is_default = false WHERE is_default');
    await c.query('UPDATE board_classes SET name = $2, color = $3, is_default = $4, no_links = $5, no_guests = $6, no_copy = $7 WHERE id = $1', [id, k.name, k.color, k.is_default, k.no_links, k.no_guests, k.no_copy]);
    const list = await boardsOf(c, id);
    await close(c, k, list);
    return { row: k, ids: list };
  });
  await settle(row, ids);
  audit.log(req, 'board_class_changed', { actorId: admin.id, details: { action: 'update', boards: ids.length, ...view(row) } });
  return view(row);
}

async function reorder(req, admin, ids) {
  await change(async (c) => {
    const now = (await list(c)).map((k) => String(k.id));
    if (!Array.isArray(ids) || ids.length !== now.length || new Set(ids.map(String)).size !== now.length || !ids.every((x) => now.includes(String(x)))) throw new HttpError(409, 'Die Vertraulichkeitsstufen haben sich inzwischen geändert.');
    await c.query('UPDATE board_classes k SET position = o.n - 1 FROM unnest($1::bigint[]) WITH ORDINALITY o(id, n) WHERE k.id = o.id', [ids]);
  });
  audit.log(req, 'board_class_changed', { actorId: admin.id, details: { action: 'order', order: ids.map(String) } });
}

// Boards mit dieser Stufe brauchen eine ausdrückliche Entscheidung: replace nennt die neue Stufe oder „none“
async function remove(req, admin, id, replace) {
  checkId(id);
  const { row, next, ids } = await change(async (c) => {
    const k = (await c.query('SELECT * FROM board_classes WHERE id = $1', [id])).rows[0];
    if (!k) throw missing();
    const used = await boardsOf(c, id);
    if (used.length && !replace) throw new HttpError(409, 'Es gibt noch Boards mit dieser Vertraulichkeitsstufe. Wähle aus, welche sie stattdessen erhalten.', 'class_used');
    const to = replace && replace !== 'none' ? (await c.query('SELECT * FROM board_classes WHERE id = $1 AND id <> $2', [checkId(replace), id])).rows[0] : null;
    if (replace && replace !== 'none' && !to) throw missing();
    await c.query('UPDATE boards SET class_id = $2 WHERE class_id = $1', [id, to?.id ?? null]);
    if (to) await close(c, to, used);
    await c.query('DELETE FROM board_classes WHERE id = $1', [id]);
    return { row: k, next: to, ids: used };
  });
  await settle(next, ids);
  audit.log(req, 'board_class_changed', { actorId: admin.id, details: { action: 'delete', name: row.name, boards: ids.length, replacedBy: next?.name || null } });
}

// Alle Boards ohne Stufe erhalten den Standard
async function applyDefault(req, admin) {
  const { row, ids } = await change(async (c) => {
    const k = (await c.query('SELECT * FROM board_classes WHERE is_default')).rows[0];
    if (!k) throw new HttpError(409, 'Es ist keine Vertraulichkeitsstufe als Standard festgelegt.');
    const list = (await c.query('UPDATE boards SET class_id = $1 WHERE class_id IS NULL RETURNING id', [k.id])).rows.map((b) => b.id);
    await close(c, k, list);
    return { row: k, ids: list };
  });
  await settle(row, ids);
  audit.log(req, 'board_class_changed', { actorId: admin.id, details: { action: 'applyDefault', name: row.name, boards: ids.length } });
  return ids.length;
}

// Übersicht für die Administration: Zahl der Boards je Stufe, auch derer im Papierkorb nicht mitgezählt
async function overview() {
  const n = new Map((await db.query('SELECT class_id, count(*)::int AS n FROM boards WHERE deleted_at IS NULL GROUP BY class_id')).rows.map((r) => [String(r.class_id), r.n]));
  return { classes: (await publicList()).map((k) => ({ ...k, boards: n.get(k.id) || 0 })), unclassified: n.get('null') || 0 };
}

module.exports = { COLUMNS, publicList, assertAllows, refusal, mayLower, setClass, create, update, reorder, remove, applyDefault, overview };
