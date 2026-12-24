'use strict';
// Darf jemand ein bestimmtes Element sehen, obwohl sein Board gerade nicht im Speicher liegt? Meldungen, wartende Prüfungen und Mahnungen fragen das über
// viele Boards hinweg. Sie dafür zu laden, füllte den Speicher mit Boards, die niemand geöffnet hat. look liefert stattdessen einen Auszug: nur die
// gefragten Elemente mit den Feldern, auf die es ankommt, dazu die laufende Moderation und was davon verborgen ist. canSeeElement, canReview und
// isFacilitator aus boards.js urteilen darüber wie über ein geladenes Board, es gibt also keine zweite Regel.
const db = require('./db');
const boards = require('./boards');
const { areasOf, concealedAmong } = require('./concealed-rows');

const FIELDS = ['type', 'x', 'y', 'w', 'h', 'anchor', 'from', 'to', 'concealed', 'priv', 'title', 'name'];
const PICK = `jsonb_strip_nulls(jsonb_build_object(${FIELDS.map((f) => `'${f}', e.data->'${f}'`).join(', ')}))`;

/**
 * wanted: Board → Kennungen der gefragten Elemente. Liefert Board → geladenes Board oder Auszug; gelöschte Boards fehlen. Nur zum Lesen.
 * Vor dem Urteil nicht noch einmal warten: Was inzwischen geladen wurde, steht schon im Ergebnis.
 */
async function look(wanted, retry = true) {
  const cold = [...wanted.keys()].filter((id) => !boards.cache.has(id));
  const thin = new Map();
  if (cold.length) {
    const pairs = cold.flatMap((id) => [...new Set(wanted.get(id))].filter((x) => typeof x === 'string' && x).map((x) => [id, x]));
    const rows = (await db.query(`SELECT id, name, session->'moderation' AS moderation, (archived_at IS NOT NULL) AS archived FROM boards WHERE id = ANY($1::text[]) AND deleted_at IS NULL`, [cold])).rows;
    const els = pairs.length ? (await db.query(
      `SELECT e.board_id, e.id, ${PICK} AS data FROM unnest($1::text[], $2::text[]) p(board_id, id) JOIN elements e ON e.board_id = p.board_id AND e.id = p.id`,
      [pairs.map((p) => p[0]), pairs.map((p) => p[1])])).rows : [];
    const found = new Map();
    for (const r of els) {
      if (!found.has(r.board_id)) found.set(r.board_id, []);
      found.get(r.board_id).push({ ...r.data, id: r.id });
    }
    const hidden = await concealedAmong(await areasOf([...found.keys()]), found);
    for (const r of rows) {
      const elements = new Map((found.get(r.id) || []).map((e) => [e.id, e]));
      // Was verborgen ist, steht schon fest: Aus dem Auszug ließe es sich nicht errechnen, ihm fehlen die Bereiche (siehe concealedOf in boards.js)
      thin.set(r.id, { id: r.id, name: r.name, archived: r.archived, session: { moderation: r.moderation || null }, elements, trash: new Map(), seq: 0,
        concealCache: { v: 0, n: elements.size, set: hidden.get(r.id) || new Set() } });
    }
  }
  // Eben erst aus dem Speicher genommen, während hier gewartet wurde: noch einmal, sonst fehlte es grundlos
  if (retry && [...wanted.keys()].some((id) => !boards.cache.has(id) && !cold.includes(id))) return look(wanted, false);
  const out = new Map();
  for (const id of wanted.keys()) {
    const b = boards.cache.get(id) || thin.get(id);
    if (b) out.set(id, b);
  }
  return out;
}

module.exports = { look };
