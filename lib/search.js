'use strict';
// Suche in den Inhalten aller zugänglichen Boards. Die Datenbank liefert über die Spalte elements.search (siehe Migration 24) die
// Kandidaten; was davon die suchende Person sehen darf, entscheidet immer boards.canSeeElement am aktuellen Stand.
const db = require('./db');
const boards = require('./boards');

const MIN_CHARS = 2;
const MAX_CHARS = 100;
const MAX_WORDS = 8;
const MAX_BOARDS = 30;
const PER_BOARD = 5;
const CANDIDATES = 20; // je Board: Einige können inzwischen gelöscht oder nicht sichtbar sein
const BEFORE = 40, SNIPPET = 160;

const words = (q) => [...new Set(String(q || '').slice(0, MAX_CHARS).toLowerCase().split(/\s+/).filter(Boolean))].slice(0, MAX_WORDS);

// Dieselben Felder wie die Suche im geöffneten Board und wie element_search() in der Datenbank
function parts(el) {
  const list = [el.title, el.text, el.description, el.label, el.assignee, el.status, el.name, el.alt,
    ...(Array.isArray(el.thread) ? el.thread.map((m) => m && m.text) : []),
    ...(Array.isArray(el.cells) ? el.cells.flat() : [])];
  return list.filter((t) => t !== null && t !== undefined && t !== '' && typeof t !== 'object').map(String);
}

function matches(el, list) {
  const text = parts(el).join(' ').toLowerCase();
  return list.every((w) => text.includes(w));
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

async function search(user, q) {
  const list = words(q);
  if (list.join('').length < MIN_CHARS) return { boards: [], more: false };
  const uid = String(user.id);
  const found = await accessible(user);
  if (!found.length) return { boards: [], more: false };
  const like = list.map((w) => `%${w.replace(/[\\%_]/g, '\\$&')}%`);
  // Bilddaten (src) bleiben in der Datenbank
  const rows = (await db.query(
    `WITH hits AS (
       SELECT e.board_id, e.id, row_number() OVER (PARTITION BY e.board_id ORDER BY e.id) AS n, count(*) OVER (PARTITION BY e.board_id)::int AS total
         FROM elements e
        WHERE e.board_id = ANY($1::text[]) AND e.search LIKE ALL($2::text[]) AND (NOT e.data ? 'priv' OR e.data->>'priv' = $3)
     )
     SELECT h.board_id, h.total, e.data - 'src' AS data FROM hits h JOIN elements e ON e.board_id = h.board_id AND e.id = h.id
      WHERE h.n <= $4 ORDER BY h.board_id, h.n`, [found.map((b) => b.id), like, uid, CANDIDATES])).rows;
  const hits = new Map();
  for (const r of rows) hits.set(r.board_id, [...(hits.get(r.board_id) || []), r]);
  const withHits = found.filter((b) => hits.has(b.id));
  // Boards mit verborgenen Bereichen: Ob ein Element darin liegt, ergibt sich erst aus dem ganzen Board
  const covered = new Set(withHits.length ? (await db.query(
    `SELECT DISTINCT board_id FROM elements WHERE board_id = ANY($1::text[]) AND data ? 'concealed'`, [withHits.map((b) => b.id)])).rows.map((r) => r.board_id) : []);
  const out = [];
  let more = false;
  for (const b of withHits) {
    if (out.length === MAX_BOARDS) {
      more = true;
      break;
    }
    const live = covered.has(b.id) ? await boards.load(b.id) : boards.cache.get(b.id);
    if (covered.has(b.id) && !live) continue; // inzwischen gelöscht
    let items, total;
    if (covered.has(b.id)) {
      const all = [...live.elements.values()].filter((el) => matches(el, list) && boards.canSeeElement(live, el, uid, b.role));
      items = all.slice(0, PER_BOARD);
      total = all.length;
    } else {
      const cand = hits.get(b.id);
      // Der Speicher ist der Datenbank bis zu einer Sekunde voraus
      const seen = cand.map((r) => (live ? live.elements.get(r.data.id) : r.data)).filter((el) => el && (!live || boards.canSeeElement(live, el, uid, b.role)));
      items = seen.slice(0, PER_BOARD);
      total = cand[0].total - (cand.length - seen.length);
    }
    if (items.length) out.push({ id: b.id, name: live ? live.name : b.name, archived: b.archived, total, items: items.map((el) => view(el, list)) });
  }
  return { boards: out, more };
}

module.exports = { search, words, matches, snippet, MIN_CHARS };
