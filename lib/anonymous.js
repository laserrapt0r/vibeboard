'use strict';
// Anonyme Beiträge in älteren Ständen eines Boards. Wird ein privater Modus nachträglich anonym, tragen nur die Elemente auf dem Board keinen Namen mehr,
// ältere Kopien schon. Darum gilt: Was irgendwo einmal anonym ist, bleibt in jeder Kopie ohne Namen. Was vor dem Umstellen gelöscht wurde, trägt das
// Kennzeichen nirgends; auf Boards mit anonymen Beiträgen nennen deshalb auch private Kopien niemanden.
const db = require('./db');
const boards = require('./boards');

// Kennungen, die irgendwo anonym sind. Was gerade offen ist, zählt aus dem Speicher mit: Dort steht auch, was sich nicht speichern ließ.
const idsOf = async (id) => new Set((await db.query(
  `SELECT id FROM elements WHERE board_id = $1 AND data->>'anon' = 'true'
   UNION SELECT element_id FROM anon_deleted WHERE board_id = $1
   UNION SELECT meta->>'id' FROM legal_archive WHERE board_id = $1 AND kind IN ('element', 'startElement') AND meta->>'anon' = 'true'
   UNION SELECT e->>'id' FROM board_versions v, jsonb_array_elements(v.data) e WHERE v.board_id = $1 AND v.data @> '[{"anon": true}]' AND e->>'anon' = 'true'
   UNION SELECT e->>'id' FROM legal_archive a, jsonb_array_elements(a.meta->'elements') e WHERE a.board_id = $1 AND a.kind = 'version' AND a.meta->'elements' @> '[{"anon": true}]' AND e->>'anon' = 'true'`,
  [id])).rows.map((r) => r.id).concat([...boards.cache.get(id)?.elements.values() || []].filter((e) => e.anon).map((e) => e.id), [...boards.cache.get(id)?.anonDeleted || []]));

/** Für Stände, die auf ein Board zurückkommen: nameless nimmt einem Element den Namen, wenn es anonym ist. Wem Privates gehört, bleibt vermerkt. */
async function of(id) {
  const ids = await idsOf(id), all = ids.size > 0 || !!boards.cache.get(id)?.session.privateMode?.anonymous;
  return {
    ids,
    nameless: (el) => {
      if (!(el.anon || ids.has(el.id) || (el.priv && all))) return el;
      const { author, ...o } = el;
      return { ...o, anon: true, ...(el.priv ? { privName: '' } : {}) };
    },
  };
}

module.exports = { idsOf, of };
