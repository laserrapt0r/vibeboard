'use strict';
// Was ist auf Boards verborgen, die gerade nicht im Speicher liegen? Sie dafür zu laden wäre zu teuer (Suche, Aufgabenliste über viele Boards).
// Für das Urteil genügen die verbergenden Frames, die gefragten Elemente und alles, woran sie hängen: Klebepunkte und Kommentare an ihrem
// Anker, Linien an ihren Enden, über beliebig viele Glieder. Das Urteil selbst fällt wie überall ConcealOps.concealedIds.
const db = require('./db');
const ConcealOps = require('../public/js/conceal-ops.js');

const MAX_LINKED = 20000; // Elemente, die höchstens nachgelesen werden. Reicht das nicht, gilt alles, was irgendwo hängt, als verborgen.
const FIELDS = `jsonb_strip_nulls(jsonb_build_object('type', e.data->'type', 'x', e.data->'x', 'y', e.data->'y', 'w', e.data->'w', 'h', e.data->'h',
  'anchor', e.data->'anchor', 'from', e.data->'from', 'to', e.data->'to', 'concealed', e.data->'concealed')) AS data`;

const refsOf = (el) => [el.anchor?.id, ...(el.type === 'connector' ? [el.from?.id, el.to?.id] : [])].filter((id) => typeof id === 'string' && id);

// Verbergende Frames je Board. Boards ohne solche fehlen im Ergebnis.
async function areasOf(boardIds, c = db) {
  const out = new Map();
  if (!boardIds.length) return out;
  const rows = (await c.query(`SELECT e.board_id, e.id, ${FIELDS} FROM elements e
    WHERE e.board_id = ANY($1::text[]) AND e.covers IS NOT FALSE AND e.data->>'type' = 'frame' AND e.data->>'concealed' = 'true'`, [boardIds])).rows;
  for (const r of rows) {
    if (!out.has(r.board_id)) out.set(r.board_id, []);
    out.get(r.board_id).push({ ...r.data, id: r.id });
  }
  return out;
}

/**
 * Kennungen der verborgenen unter den gefragten Elementen. areas: aus areasOf, nur die Boards, auf denen es für die Person zählt.
 * found: Board → Elemente mit id, Lage, anchor, from und to. Liefert Board → Menge.
 */
async function concealedAmong(areas, found, { c = db, max = MAX_LINKED } = {}) {
  const pairs = [];
  for (const [b] of areas) for (const el of found.get(b) || []) for (const id of refsOf(el)) pairs.push([b, id]);
  const linked = new Map();
  let cut = false;
  if (pairs.length) {
    // UNION lässt jede Kennung nur einmal zu, Kreise enden also von selbst
    const rows = (await c.query(
      `WITH RECURSIVE need(board_id, id) AS (
         SELECT * FROM unnest($1::text[], $2::text[])
         UNION
         SELECT e.board_id, r.id FROM need n JOIN elements e ON e.board_id = n.board_id AND e.id = n.id
           CROSS JOIN LATERAL (VALUES (e.data#>>'{anchor,id}'), (CASE WHEN e.data->>'type' = 'connector' THEN e.data#>>'{from,id}' END), (CASE WHEN e.data->>'type' = 'connector' THEN e.data#>>'{to,id}' END)) r(id)
          WHERE r.id IS NOT NULL)
       SELECT n.board_id, e.id, ${FIELDS} FROM (SELECT * FROM need LIMIT ${Number(max) + 1}) n LEFT JOIN elements e ON e.board_id = n.board_id AND e.id = n.id`,
      [pairs.map((p) => p[0]), pairs.map((p) => p[1])])).rows;
    // Verweise auf Fehlendes zählen mit (LEFT JOIN): Auch sie haben LIMIT verbraucht, dahinter kann etwas abgeschnitten sein
    cut = rows.length > max;
    for (const r of rows) {
      if (r.id === null) continue;
      if (!linked.has(r.board_id)) linked.set(r.board_id, []);
      linked.get(r.board_id).push({ ...r.data, id: r.id });
    }
  }
  const out = new Map();
  for (const [b, frames] of areas) {
    const asked = found.get(b) || [];
    const hidden = ConcealOps.concealedIds(new Map([...(linked.get(b) || []), ...frames, ...asked].map((el) => [el.id, el])));
    out.set(b, new Set(asked.filter((el) => hidden.has(el.id) || (cut && refsOf(el).length)).map((el) => el.id)));
  }
  return out;
}

module.exports = { areasOf, concealedAmong, MAX_LINKED };
