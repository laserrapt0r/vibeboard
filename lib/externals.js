'use strict';
// Externe Teammitglieder (Rolle „external“ in team_members) arbeiten auf den Boards des Teams mit, sehen aber andere Externe desselben Teams
// nicht: weder in Listen und Vorschlägen noch bei Erwähnungen, Profilbildern oder laufenden Sitzungen im Feed. Sind zwei Personen in einem
// weiteren Team, in dem mindestens eine von beiden intern ist, kennen sie sich von dort. Zwei Regeln gehen vor, überall gleich:
// - Wer ein Board besitzt oder mitbesitzt, sieht dort alle (hiddenOn).
// - Beiträge tragen Namen: Wer gleichzeitig auf einem Board ist oder etwas verfasst (Kommentar, Statusmeldung, Vorlage …), ist wie für alle
//   anderen mit Namen zu sehen. Zusammenarbeit ohne Namen bietet der Inkognito-Modus.
const db = require('./db');
const adminRights = require('./admin-rights');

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

// SQL: Hat uid auf dem Board die Rechte eines Besitzers? b: Alias der Tabelle boards. Entspricht der Rolle „owner“ aus boards.access.
const owns = (b, uid) => `(${b}.owner_id = ${uid} OR EXISTS (SELECT 1 FROM board_members om WHERE om.board_id = ${b}.id AND om.user_id = ${uid} AND om.role = 'owner')
  OR EXISTS (SELECT 1 FROM users ou WHERE ou.id = ${uid} AND ${adminRights.admin('ou')}))`;

// Dasselbe wie hiddenFrom für Listen eines Boards. Wer es verwaltet, sieht alle: Sonst ließe sich ein Zugang nicht wieder entziehen.
async function hiddenOn(boardId, userId) {
  const hidden = await hiddenFrom(userId);
  if (!hidden.size) return hidden;
  return (await db.one(`SELECT 1 FROM boards b WHERE b.id = $1 AND ${owns('b', '$2::bigint')}`, [boardId, userId])) ? new Set() : hidden;
}

// Liste von Personen ({ id }) eines Boards ohne die, die viewer nicht sehen soll
async function visibleOn(boardId, viewer, people) {
  const hidden = await hiddenOn(boardId, viewer);
  return hidden.size ? people.filter((p) => !hidden.has(String(p.id))) : people;
}

module.exports = { knows, owns, hiddenFrom, hiddenOn, visibleOn };
