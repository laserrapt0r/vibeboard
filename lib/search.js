'use strict';
// Suche in den Inhalten aller zugänglichen Boards. Die Datenbank liefert über die Spalte elements.search (siehe Migration 24) die
// Kandidaten. Was die suchende Person sehen darf, entscheidet bei geladenen Boards boards.canSeeElement. Andere werden dafür nicht geladen
// (sie können sehr groß sein), es gelten dieselben Regeln aus conceal-ops.js.
const log = require('./log').child('search');
const ConcealOps = require('../public/js/conceal-ops.js');
const { CARD_VALUE_RE } = require('./sanitize');
const db = require('./db');
const boards = require('./boards');

const MIN_CHARS = 2;
const MAX_CHARS = 100;
const MAX_WORDS = 8;
const MAX_BOARDS = 30;
const PER_BOARD = 5;
const MAX_IDS = 500; // je Board: So viele Treffer werden auf Sichtbarkeit geprüft und gezählt
const MAX_ROUNDS = 5;
const BEFORE = 40, SNIPPET = 160;

const words = (q) => [...new Set(String(q || '').slice(0, MAX_CHARS).toLowerCase().split(/\s+/).filter(Boolean))].slice(0, MAX_WORDS);

// Dieselben Felder wie die Suche im geöffneten Board und wie der Trigger in der Datenbank
function parts(el) {
  const list = [el.title, el.text, el.description, el.label, el.assignee, el.status, el.name, el.alt,
    ...(Array.isArray(el.coAssignees) ? el.coAssignees.map((p) => p && p.name) : []),
    ...(el.type === 'card' ? Object.keys(el).filter((k) => CARD_VALUE_RE.test(k)).map((k) => el[k]) : []),
    ...(Array.isArray(el.thread) ? el.thread.map((m) => m && m.text) : []),
    ...(Array.isArray(el.cells) ? el.cells.flat() : [])];
  return list.filter((t) => t !== null && t !== undefined && t !== '' && typeof t !== 'object').map(String);
}

// Ausschnitt um den ersten Treffer, in einer Zeile
function snippet(el, list) {
  const texts = parts(el).map((t) => t.replace(/\s+/g, ' ').trim()).filter(Boolean);
  const hit = texts.find((t) => list.some((w) => t.toLowerCase().includes(w))) || texts[0] || '';
  const at = Math.max(0, ...list.map((w) => hit.toLowerCase().indexOf(w)).filter((i) => i >= 0).slice(0, 1));
  const from = at > BEFORE ? at - BEFORE : 0;
  const cut = hit.slice(from, from + SNIPPET).toWellFormed(); // kein halbes Emoji am Rand
  return (from ? '…' : '') + cut.trim() + (from + SNIPPET < hit.length ? '…' : '');
}

const view = (el, list) => ({ id: el.id, type: el.type, mind: !!el.mind, text: snippet(el, list) });

// Boards wie in der Übersicht: eigene, geteilte, aus Teams und schon besuchte mit Link-Freigabe. Archivierte gehören dazu, der Papierkorb nicht.
// Die Administration sucht mit ihrer eigentlichen Rolle, nicht in fremden Boards.
async function accessible(user) {
  const rows = (await db.query(
    `SELECT b.id, b.name, b.owner_id, b.link_access, b.team_role, (b.archived_at IS NOT NULL) AS archived, m.role AS member_role,
            (tm.user_id IS NOT NULL) AS team_member, (v.user_id IS NOT NULL AND ${boards.linkOpen('b', '$1')}) AS link_open
       FROM boards b
       LEFT JOIN board_members m ON m.board_id = b.id AND m.user_id = $1
       LEFT JOIN team_members tm ON tm.team_id = b.team_id AND tm.user_id = $1
       LEFT JOIN board_visits v ON v.board_id = b.id AND v.user_id = $1
      WHERE b.deleted_at IS NULL AND (b.owner_id = $1 OR m.user_id IS NOT NULL OR tm.user_id IS NOT NULL OR v.user_id IS NOT NULL)
      ORDER BY b.updated_at DESC`, [user.id])).rows;
  const asUser = { ...user, role: 'user' };
  return rows.map((b) => ({ ...b, role: boards.roleFor(b, asUser) })).filter((b) => b.role);
}

const byBoard = (rows) => {
  const out = new Map();
  for (const r of rows) out.set(r.board_id, [...(out.get(r.board_id) || []), r.data]);
  return out;
};

// Elemente nicht geladener Boards. Bilddaten (src) bleiben in der Datenbank. want: Board → Kennungen
async function fetchElements(want) {
  const pairs = [...want].flatMap(([b, ids]) => [...ids].map((id) => [b, id]));
  if (!pairs.length) return new Map();
  return byBoard((await db.query(
    `SELECT e.board_id, e.data - 'src' AS data FROM elements e JOIN unnest($1::text[], $2::text[]) AS p(board_id, id) ON e.board_id = p.board_id AND e.id = p.id
      ORDER BY e.board_id, e.id`, [pairs.map((p) => p[0]), pairs.map((p) => p[1])])).rows);
}

// Verborgene Bereiche in nicht geladenen Boards, ohne diese zu laden: Für die Entscheidung genügen die verbergenden Frames, die Treffer und
// woran sie hängen (Verbindung → Ende → bei Kommentaren dessen Anker). Liefert je Board die Kennungen verborgener Elemente.
async function concealedHits(areas, found) {
  const known = new Map([...areas].map(([b, frames]) => [b, new Map([...frames, ...(found.get(b) || [])].map((el) => [el.id, el]))]));
  for (let step = 0; step < 2; step++) {
    const want = new Map();
    for (const [b, els] of known) {
      const refs = [...els.values()].flatMap((el) => [el.from?.id, el.to?.id, el.anchor?.id]).filter((id) => typeof id === 'string' && !els.has(id));
      if (refs.length) want.set(b, new Set(refs));
    }
    for (const [b, els] of await fetchElements(want)) for (const el of els) known.get(b).set(el.id, el);
  }
  return new Map([...known].map(([b, els]) => [b, ConcealOps.concealedIds(els)]));
}

async function search(user, q) {
  const list = words(q);
  if (list.join('').length < MIN_CHARS) return { boards: [], more: false };
  const uid = String(user.id);
  const found = await accessible(user);
  if (!found.length) return { boards: [], more: false };
  const like = list.map((w) => `%${w.replace(/[\\%_]/g, '\\$&')}%`);
  // lower() auch hier: So passt die Schreibung zur Spalte, gleich nach welchen Regeln die Datenbank umwandelt
  const hits = new Map((await db.query(
    `SELECT e.board_id, count(*)::int AS total, (array_agg(e.id ORDER BY e.id))[1:${MAX_IDS}] AS ids FROM elements e
      WHERE e.board_id = ANY($1::text[]) AND e.search LIKE ALL(ARRAY(SELECT lower(w) FROM unnest($2::text[]) w))
        AND (NOT e.data ? 'priv' OR e.data->>'priv' = $3) GROUP BY e.board_id`, [found.map((b) => b.id), like, uid])).rows.map((r) => [r.board_id, r]));
  const withHits = found.filter((b) => hits.has(b.id));
  const out = [];
  let at = 0;
  // Stückweise: Boards, in denen nichts Sichtbares übrig bleibt, zählen nicht
  for (let round = 0; round < MAX_ROUNDS && at < withHits.length && out.length < MAX_BOARDS; round++) {
    const part = withHits.slice(at, at + MAX_BOARDS);
    const ids = part.map((b) => b.id);
    const areas = byBoard((await db.query(
      `SELECT board_id, data FROM elements WHERE board_id = ANY($1::text[]) AND covers IS NOT FALSE AND data->>'type' = 'frame' AND data->>'concealed' = 'true'`, [ids])).rows);
    const sessions = new Map(areas.size ? (await db.query('SELECT id, session FROM boards WHERE id = ANY($1::text[])', [[...areas.keys()]])).rows.map((r) => [r.id, r.session || {}]) : []);
    for (const b of part) if (areas.has(b.id) && boards.isFacilitator({ session: sessions.get(b.id) || {} }, uid, b.role)) areas.delete(b.id);
    const stored = await fetchElements(new Map(part.filter((b) => !boards.cache.has(b.id)).map((b) => [b.id, areas.has(b.id) ? hits.get(b.id).ids : hits.get(b.id).ids.slice(0, PER_BOARD)])));
    const hidden = await concealedHits(new Map([...areas].filter(([b]) => stored.has(b))), stored);
    for (const b of part) {
      if (out.length === MAX_BOARDS) break;
      at++;
      const hit = hits.get(b.id);
      const live = boards.cache.get(b.id);
      let items, total;
      if (live) {
        // Geladenes Board: Der Speicher ist der Datenbank bis zu einer Sekunde voraus und entscheidet
        items = hit.ids.map((id) => live.elements.get(id)).filter((el) => boards.canSeeElement(live, el, uid, b.role));
        total = items.length + (boards.concealedOf(live).size ? 0 : hit.total - hit.ids.length);
      } else {
        const cover = hidden.get(b.id);
        items = (stored.get(b.id) || []).filter((el) => !cover || !cover.has(el.id));
        total = cover ? items.length : hit.total;
      }
      if (items.length) out.push({ id: b.id, name: live ? live.name : b.name, archived: b.archived, total, items: items.slice(0, PER_BOARD).map((el) => view(el, list)) });
    }
  }
  return { boards: out, more: at < withHits.length };
}

// Suchtext für Elemente aus der Zeit vor Migration 24 nachtragen, in kleinen Schritten neben dem Betrieb. Den Text bildet der Trigger.
// SKIP LOCKED: wartet nie auf gerade gespeicherte Zeilen, die füllen sich ohnehin selbst
async function backfill(c = db, pause = 50) {
  let count = 0;
  for (;;) {
    const r = await c.query(`UPDATE elements e SET search = '' FROM (SELECT board_id, id FROM elements WHERE covers IS NULL LIMIT 100 FOR UPDATE SKIP LOCKED) x
                              WHERE e.board_id = x.board_id AND e.id = x.id`);
    if (!r.rowCount) break;
    count += r.rowCount;
    if (pause) await new Promise((done) => setTimeout(done, pause));
  }
  if (count && pause) log.info('Suchtext für vorhandene Elemente nachgetragen', { count });
}

module.exports = { search, backfill };
