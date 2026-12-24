'use strict';
// Rechte aus Arbeitsbereichen in SQL. Die Regel selbst steht in den Sichten aus Migration 40, in die Rolle am Board fließt sie nur über
// boards.ownRole ein. Jede Abfrage, die Boards oder Personen über Rechte sucht, nimmt eines der Stücke hier.
// Die Sichten workspace_people und workspace_access fassen je Person zusammen. Das bleibt nur dann klein, wenn die Person oder der Arbeitsbereich
// als fester Wert feststeht; sonst läse die Datenbank die Mitglieder aller Arbeitsbereiche. Darum gehen reaches und people über
// workspace_grants, wo nichts zusammengefasst wird. Geprüft mit EXPLAIN in scripts/test-access.js.

// Ergibt wa.role. b: Alias der Tabelle boards, uid: Parameter mit der Person (keine Spalte, siehe oben)
const join = (b, uid) => `LEFT JOIN workspace_access wa ON wa.board_id = ${b}.id AND wa.user_id = ${uid}`;
// Hat uid (auch eine Spalte) über einen Arbeitsbereich Zugriff?
const reaches = (b, uid) => `EXISTS (SELECT 1 FROM workspace_boards wx JOIN workspace_grants wg ON wg.workspace_id = wx.workspace_id WHERE wx.board_id = ${b}.id AND wg.user_id = ${uid})`;
// Kennungen aller Personen, die das Board über einen Arbeitsbereich erreichen. boardId: Parameter
const people = (boardId) => `(SELECT wg.user_id FROM workspace_grants wg WHERE wg.workspace_id = (SELECT wx.workspace_id FROM workspace_boards wx WHERE wx.board_id = ${boardId}))`;

// Rolle der Person am Board in diesem Augenblick. Sperrt, wovon sie abhängt: Ein gleichzeitiger Entzug ist schon zu sehen oder wartet.
// Reihenfolge der Sperren überall: erst das Board, dann der Arbeitsbereich, dann Teams und Teammitglieder.
async function lockedRole(c, boardId, uid) {
  const w = (await c.query('SELECT w.id FROM workspaces w JOIN workspace_boards wb ON wb.workspace_id = w.id WHERE wb.board_id = $1 FOR SHARE OF w', [boardId])).rows[0];
  if (!w) return null;
  await lockTeams(c, w.id, uid);
  return (await c.query('SELECT role FROM workspace_access WHERE board_id = $1 AND user_id = $2', [boardId, uid])).rows[0]?.role || null;
}

const lockTeams = (c, wid, uid) => c.query('SELECT 1 FROM team_members t JOIN workspace_members m ON m.team_id = t.team_id WHERE m.workspace_id = $1 AND t.user_id = $2 FOR SHARE OF t', [wid, uid]);

// Vor einer Änderung an einem Team oder seinen Mitgliedern: hält die Arbeitsbereiche fest, denen es angehört. So kommt währenddessen kein Board
// dazu, das der Entzug danach nicht kennt.
const lockByTeam = (c, teamId) => c.query('SELECT 1 FROM workspaces WHERE id IN (SELECT workspace_id FROM workspace_members WHERE team_id = $1) ORDER BY id FOR SHARE', [teamId]);

// Welche Arbeitsbereiche verlieren mit diesen Teams ein Mitglied? Vor dem Löschen aufrufen, für das Sicherheitsprotokoll
const ofTeams = async (c, teamIds) => (await c.query('SELECT workspace_id, team_id, role FROM workspace_members WHERE team_id = ANY($1::bigint[]) ORDER BY workspace_id, team_id', [teamIds])).rows
  .map((r) => ({ workspace: String(r.workspace_id), team: String(r.team_id), from: r.role }));

module.exports = { join, reaches, people, lockedRole, lockTeams, lockByTeam, ofTeams };
