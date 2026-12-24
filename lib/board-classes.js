'use strict';
// Vertraulichkeitsstufen für Boards. Die Administration legt sie fest; ohne Stufen ist die Funktion aus. Der Platz in der Liste (position) ist die
// Rangfolge: weiter hinten heißt vertraulicher, ein Board ohne Stufe zählt als niedrigste. Die Grenzen einer Stufe setzen Trigger durch
// (Migration 34), hier stehen die verständlichen Meldungen, das Einstufen und das Beenden bestehender Freigaben.
const db = require('./db');
const boards = require('./boards');
const syncedWatch = require('./synced-watch');
const settings = require('./settings');
const audit = require('./audit');
const activity = require('./activity');
const tidyUp = require('./tidy-up');
const { plainText } = require('./plain-text');
const { HttpError } = require('./http');

const MAX = 20; // steht auch in der Meldung dazu
const LIMITS = { noLinks: 'no_links', noGuests: 'no_guests', noCopy: 'no_copy', noAi: 'no_ai' };

const view = (k) => ({ id: String(k.id), name: k.name, color: k.color, position: k.position, isDefault: k.is_default, noLinks: k.no_links, noGuests: k.no_guests, noCopy: k.no_copy, noAi: k.no_ai });
const list = async (c = db) => (await c.query('SELECT * FROM board_classes ORDER BY position, id')).rows;
const publicList = async () => (await list()).map(view);

// Kurzform für Boardlisten und das geöffnete Board: Felder aus COLUMNS
const COLUMNS = `(SELECT jsonb_build_object('id', k.id::text, 'name', k.name, 'color', k.color, 'noLinks', k.no_links, 'noGuests', k.no_guests, 'noCopy', k.no_copy, 'noAi', k.no_ai) FROM board_classes k WHERE k.id = b.class_id) AS class`;

/* ---------------- Grenzen ---------------- */

const TEXT = {
  link: 'Die Vertraulichkeitsstufe dieses Boards erlaubt keine Link-Freigabe.',
  guest: 'Die Vertraulichkeitsstufe dieses Boards erlaubt keine Gäste.',
  embed: 'Die Vertraulichkeitsstufe dieses Boards erlaubt keine Einbettung.',
  display: 'Die Vertraulichkeitsstufe dieses Boards erlaubt keine Displays.',
  template: 'Die Vertraulichkeitsstufe dieses Boards erlaubt keine Vorlagenlinks.',
  copy: 'Die Vertraulichkeitsstufe dieses Boards erlaubt das Kopieren nur Besitzern.',
  ai: 'Die Vertraulichkeitsstufe dieses Boards erlaubt keine KI-Funktionen.',
};
const FORBIDS = {
  link: (k) => k.noLinks, guest: (k) => k.noGuests, embed: (k) => k.noLinks || k.noGuests, display: (k) => k.noLinks || k.noGuests, template: (k) => k.noLinks || k.noCopy, copy: (k) => k.noCopy, ai: (k) => k.noAi,
};
const refusal = (what) => new HttpError(403, TEXT[what], 'class_limit');

async function classOf(boardId) {
  return (await db.one(`SELECT ${COLUMNS} FROM boards b WHERE b.id = $1`, [boardId]))?.class || null;
}
// what: link | guest | embed | display | template | copy | ai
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
  for (const table of ['guest_links', 'board_embeds', 'board_displays', 'template_links']) {
    await c.query(`UPDATE ${table} SET revoked_at = now() WHERE board_id = ANY($1::text[]) AND revoked_at IS NULL AND board_class_forbids(board_id, '${table}')`, [ids]);
  }
}

// Nach der Transaktion und dem Protokoll: Wer dadurch keinen Zugang mehr hat, wird sofort getrennt, offene Seiten passen ihre Menüs an. Danach
// verschwinden die Gastkonten. Ein Fehler hält weder die übrigen Boards auf, noch lässt er die Einstufung als gescheitert erscheinen.
async function settle(k, ids) {
  for (const id of ids) {
    syncedWatch.touched(id, true); // Kopien auf anderen Boards (lib/synced.js)
    if (k?.no_links) boards.setLinkAccess(id, 'private');
    await tidyUp(async () => (k?.no_links || k?.no_guests) && boards.kickChanged(id), () => boards.broadcast(id, { type: 'rights' }));
  }
  if (k?.no_guests && ids.length) await tidyUp(() => require('./guests').dropRevoked(ids));
}

/* ---------------- Ein Board einstufen ---------------- */

const rank = (k) => (k ? k.position : -1);
// Hochstufen heißt: weiter hinten in der Rangfolge, und keine Grenze fällt weg. Alles andere ist Herabstufen, denn die Administration kann eine
// höhere Stufe anlegen, die weniger verbietet. Gegenstück im Browser: loosens in board-class.js.
const loosens = (was, next) => rank(next) < rank(was) || Object.values(LIMITS).some((col) => was?.[col] && !next?.[col]);

// Wer darf herabstufen? Der Besitzer selbst oder, wenn so eingestellt, nur die Administration. Mitbesitzer stufen nur hoch.
const mayLower = async (board, user) => user.role === 'admin' || (boards.isMainOwner(board, user) && (await settings.get()).collab.classLowering !== 'admins');

async function setClass(req, board, user, classId) {
  if (classId !== null && !/^\d{1,18}$/.test(String(classId))) throw new HttpError(404, 'Vertraulichkeitsstufe nicht gefunden.');
  const lower = await mayLower(board, user);
  const done = await db.again(() => db.tx(async (c) => {
    const row = (await c.query('SELECT owner_id, class_id FROM boards WHERE id = $1 AND deleted_at IS NULL FOR UPDATE', [board.id])).rows[0];
    if (!row) throw new HttpError(404, 'Board nicht gefunden.');
    const all = new Map((await c.query('SELECT * FROM board_classes ORDER BY id FOR SHARE')).rows.map((k) => [String(k.id), k]));
    const next = classId === null ? null : all.get(String(classId)), was = row.class_id === null ? null : all.get(String(row.class_id));
    if (next === undefined) throw new HttpError(404, 'Vertraulichkeitsstufe nicht gefunden.');
    if ((next?.id ?? null) === (was?.id ?? null)) return null;
    // Der Besitz kann seit der Prüfung gewechselt haben
    if (loosens(was, next) && !(lower && (user.role === 'admin' || String(row.owner_id) === String(user.id)))) {
      throw new HttpError(403, user.role !== 'admin' && (await settings.get()).collab.classLowering === 'admins' ? 'Herabstufen oder Grenzen aufheben kann bei diesem Board nur die Administration.' : 'Herabstufen oder Grenzen aufheben kann bei diesem Board nur der Besitzer selbst.', 'class_lowering');
    }
    await c.query('UPDATE boards SET class_id = $2 WHERE id = $1', [board.id, next?.id ?? null]);
    if (next) await close(c, next, [board.id]);
    return { was, next };
  }));
  if (!done) return;
  const { was, next } = done;
  audit.log(req, !loosens(was, next) ? 'board_class_raised' : 'board_class_lowered', { userId: user.id, details: { board: board.id, from: was?.name || null, to: next?.name || null } });
  activity.record(board.id, { userId: String(user.id), name: user.display_name || user.username, color: user.color }, 'classified', null, { label: next?.name || '' });
  await settle(next, [board.id]);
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

// Änderungen an Stufen laufen nacheinander (die Tabelle board_classes sperrt nur andere Schreibende). Boards und Links bleiben offen: Wer ein Board
// anlegt, einstuft oder einen Link erstellt, hält über die Trigger die Zeile der Stufe mit FOR SHARE bis zum Ende seiner Transaktion.
// - War der Link zuerst da, wartet FOR UPDATE hier auf ihn, und close() sieht und widerruft ihn: Jede Anweisung liest den neuesten Stand.
// - Waren wir zuerst da, wartet der Trigger und liest danach die neuen Grenzen.
// Darum muss die Stufe gesperrt sein, bevor fn Boards und Links liest. Reihenfolge wie überall: Boards vor Stufen, Stufen nach Kennung.
// Kommt es doch zur Verklemmung, versucht es db.again erneut; dauert das Warten zu lange, gibt es die Meldung zu db.isConflict (409).
const change = (fn, id = null) => db.again(() => db.tx(async (c) => {
  await c.query(`SET LOCAL lock_timeout = '5s'`);
  await c.query('LOCK TABLE board_classes IN SHARE ROW EXCLUSIVE MODE');
  if (id !== null) await c.query('SELECT 1 FROM boards WHERE class_id = $1 ORDER BY id FOR NO KEY UPDATE', [id]);
  await c.query('SELECT 1 FROM board_classes ORDER BY id FOR UPDATE');
  return fn(c);
}));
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
    return (await c.query('INSERT INTO board_classes (name, color, position, is_default, no_links, no_guests, no_copy, no_ai) VALUES ($1, $2, $3, $4, $5, $6, $7, $8) RETURNING *',
      [f.name, f.color, n.next, f.is_default, f.no_links, f.no_guests, f.no_copy, f.no_ai])).rows[0];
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
    await c.query('UPDATE board_classes SET name = $2, color = $3, is_default = $4, no_links = $5, no_guests = $6, no_copy = $7, no_ai = $8 WHERE id = $1', [id, k.name, k.color, k.is_default, k.no_links, k.no_guests, k.no_copy, k.no_ai]);
    const list = await boardsOf(c, id);
    await close(c, k, list);
    return { row: k, ids: list };
  }, id);
  audit.log(req, 'board_class_changed', { actorId: admin.id, details: { action: 'update', boards: ids.length, ...view(row) } });
  await settle(row, ids);
  return view(row);
}

async function reorder(req, admin, ids) {
  await change(async (c) => {
    const now = (await list(c)).map((k) => String(k.id));
    if (!Array.isArray(ids) || ids.length !== now.length || new Set(ids.map(String)).size !== now.length || !ids.every((x) => now.includes(String(x)))) throw new HttpError(409, 'Die Vertraulichkeitsstufen haben sich inzwischen geändert.');
    await c.query('UPDATE board_classes k SET position = o.n - 1 FROM unnest($1::bigint[]) WITH ORDINALITY o(id, n) WHERE k.id = o.id', [ids]);
  });
  syncedWatch.cutAll(); // Der Rang entscheidet, ob sich eine synchronisierte Kopie lösen lässt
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
    // Bereichsvorlagen merken sich die Stufe ihrer Boards. Ohne Nachfolge bekämen Boards daraus nur den Standard
    if (to) await c.query(`UPDATE area_templates SET boards = (SELECT jsonb_agg(CASE WHEN b->>'classId' = $1 THEN jsonb_set(b, '{classId}', to_jsonb($2::text)) ELSE b END ORDER BY n) FROM jsonb_array_elements(boards) WITH ORDINALITY x(b, n))
      WHERE boards @> jsonb_build_array(jsonb_build_object('classId', $1::text))`, [String(id), String(to.id)]);
    await c.query('DELETE FROM board_classes WHERE id = $1', [id]);
    return { row: k, next: to, ids: used };
  }, id);
  audit.log(req, 'board_class_changed', { actorId: admin.id, details: { action: 'delete', name: row.name, boards: ids.length, replacedBy: next?.name || null } });
  await settle(next, ids);
}

// Alle Boards ohne Stufe erhalten den Standard. In Portionen: Bei großem Bestand wären sonst alle zugleich gesperrt, bis das letzte fertig ist. Bricht es ab
// oder legt jemand inzwischen einen anderen Standard fest, sind die bisherigen richtig eingestuft, und ein neuer Aufruf macht weiter.
const PORTION = 500;
async function applyDefault(req, admin) {
  let first = null, count = 0;
  try {
    for (;;) {
      const { row, ids } = await change(async (c) => {
        const k = (await c.query('SELECT * FROM board_classes WHERE is_default')).rows[0];
        if (!k) throw new HttpError(409, 'Es ist keine Vertraulichkeitsstufe als Standard festgelegt.');
        if (first && String(k.id) !== String(first.id)) return { row: k, ids: [] };
        const list = (await c.query('UPDATE boards SET class_id = $1 WHERE id IN (SELECT id FROM boards WHERE class_id IS NULL ORDER BY id LIMIT $2) AND class_id IS NULL RETURNING id', [k.id, PORTION])).rows.map((b) => b.id);
        await close(c, k, list);
        return { row: k, ids: list };
      });
      first = first || row;
      count += ids.length;
      await settle(row, ids);
      if (ids.length < PORTION) return count;
    }
  } finally {
    if (first) audit.log(req, 'board_class_changed', { actorId: admin.id, details: { action: 'applyDefault', name: first.name, boards: count } });
  }
}

// Übersicht für die Administration: Zahl der Boards je Stufe, auch derer im Papierkorb nicht mitgezählt
async function overview() {
  const n = new Map((await db.query('SELECT class_id, count(*)::int AS n FROM boards WHERE deleted_at IS NULL GROUP BY class_id')).rows.map((r) => [String(r.class_id), r.n]));
  return { classes: (await publicList()).map((k) => ({ ...k, boards: n.get(k.id) || 0 })), unclassified: n.get('null') || 0 };
}

module.exports = { COLUMNS, publicList, assertAllows, refusal, mayLower, setClass, create, update, reorder, remove, applyDefault, overview };
