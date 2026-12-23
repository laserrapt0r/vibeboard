'use strict';
// Externe Teammitglieder (Rolle „external“ in team_members) arbeiten auf den Boards des Teams mit, sehen aber andere Externe desselben Teams
// nicht: weder in Listen und Vorschlägen noch bei Erwähnungen, Profilbildern oder im Aktivitätsfeed. Sind zwei Personen in einem weiteren
// Team, in dem mindestens eine von beiden intern ist, kennen sie sich von dort. Wer gleichzeitig auf einem Board ist oder dort etwas
// beiträgt, ist wie für alle anderen mit Namen zu sehen: Zusammenarbeit ohne Namen bietet der Inkognito-Modus.
const db = require('./db');

// SQL: Sehen sich zwei Zeilen von team_members desselben Teams? a, b: Aliase
const knows = (a, b) => `NOT (${a}.role = 'external' AND ${b}.role = 'external' AND ${a}.user_id <> ${b}.user_id)`;

// Kennungen der Personen, die userId in Listen nicht sehen soll. Für alle, die nirgends extern sind, leer.
async function hiddenFrom(userId, c = db) {
  if (!/^\d{1,18}$/.test(String(userId))) return new Set();
  const rows = (await c.query(
    `SELECT x.user_id FROM team_members me JOIN team_members x ON x.team_id = me.team_id AND x.user_id <> me.user_id
      WHERE me.user_id = $1 AND EXISTS (SELECT 1 FROM team_members e WHERE e.user_id = $1 AND e.role = 'external')
      GROUP BY x.user_id HAVING bool_and(me.role = 'external' AND x.role = 'external')`, [userId])).rows;
  return new Set(rows.map((r) => String(r.user_id)));
}

// Liste von Personen ({ id }) ohne die, die viewer nicht sehen soll
async function visible(viewer, people) {
  const hidden = await hiddenFrom(viewer);
  return hidden.size ? people.filter((p) => !hidden.has(String(p.id))) : people;
}

module.exports = { knows, hiddenFrom, visible };
