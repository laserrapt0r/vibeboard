'use strict';
// Rechte aus Arbeitsbereichen in SQL. Die Regel selbst steht in den Sichten workspace_people und workspace_access (Migration 40), in die
// Rolle am Board fließt sie nur über boards.ownRole ein. Jede Abfrage, die Boards einer Person sucht, nimmt eines der beiden Stücke hier.

// Ergibt wa.role. b: Alias der Tabelle boards, uid: Ausdruck für die Person
const join = (b, uid) => `LEFT JOIN workspace_access wa ON wa.board_id = ${b}.id AND wa.user_id = ${uid}`;
const reaches = (b, uid) => `EXISTS (SELECT 1 FROM workspace_access wx WHERE wx.board_id = ${b}.id AND wx.user_id = ${uid})`;

// Rolle der Person am Board in diesem Augenblick. Sperrt, wovon sie abhängt: Ein gleichzeitiger Entzug ist schon zu sehen oder wartet.
// Reihenfolge der Sperren überall: erst das Board, dann der Arbeitsbereich, dann Teammitglieder.
async function lockedRole(c, boardId, uid) {
  const w = (await c.query('SELECT w.id FROM workspaces w JOIN workspace_boards wb ON wb.workspace_id = w.id WHERE wb.board_id = $1 FOR SHARE OF w', [boardId])).rows[0];
  if (!w) return null;
  await lockTeams(c, w.id, uid);
  return (await c.query('SELECT role FROM workspace_access WHERE board_id = $1 AND user_id = $2', [boardId, uid])).rows[0]?.role || null;
}

const lockTeams = (c, wid, uid) => c.query('SELECT 1 FROM team_members t JOIN workspace_members m ON m.team_id = t.team_id WHERE m.workspace_id = $1 AND t.user_id = $2 FOR SHARE OF t', [wid, uid]);

module.exports = { join, reaches, lockedRole, lockTeams };
