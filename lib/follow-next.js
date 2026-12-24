'use strict';
// Folgen über den Boardwechsel hinweg: Wer jemandem folgt, fragt nach dessen Weggang, wohin es ging.
// Die Antwort nennt ein Board nur, wenn die fragende Person es öffnen darf und schon kennt. In jedem anderen Fall ist sie dieselbe leere
// Antwort: Dass es ein weiteres Board gibt, dass die Person dort ist oder dass ein Link dorthin offen steht, erfährt so niemand.
const db = require('./db');
const auth = require('./auth');

const GONE_MS = 60000; // so lange nach dem Verlassen gilt ein anderes Board als das nächste
const BEFORE_MS = 30000; // Manche öffnen das nächste Board, bevor sie das alte schließen

// Wie lange die Suche dauert, hängt davon ab, wo die Person ist. Damit die Antwortzeit das nicht verrät, kommt jede Antwort erst zu einem
// festen Takt, der weit über der üblichen Dauer liegt.
const STEP_MS = 300;

async function next(boardId, user, targetId) {
  const start = Date.now();
  try {
    return await find(boardId, user, targetId);
  } finally {
    const spent = Date.now() - start;
    await new Promise((done) => setTimeout(done, (Math.floor(spent / STEP_MS) + 1) * STEP_MS - spent));
  }
}

async function find(boardId, user, targetId) {
  const boards = require('./boards');
  const target = String(targetId || '');
  if (user.role === 'guest' || !/^[1-9]\d{0,17}$/.test(target) || target === String(user.id)) return null;
  // Nur wer selbst auf dem Board ist, und nur für Personen, die es gerade verlassen haben
  const left = boards.leftAt(boardId, target);
  if (!left || Date.now() - left > GONE_MS || !boards.isConnected(boardId, user.id) || boards.isConnected(boardId, target)) return null;
  const places = [];
  for (const [id, room] of boards.rooms) {
    const at = id === boardId ? 0 : Math.max(0, ...[...room.values()].filter((c) => c.uid === target).map((c) => c.at || 0));
    if (at >= left - BEFORE_MS) places.push({ id, at });
  }
  for (const { id } of places.sort((a, b) => b.at - a.at).slice(0, 5)) {
    const { board, role } = await boards.access(id, user);
    if (!board || !role || boards.isQuiet(board)) continue;
    if (!(await knows(board, user))) continue;
    // Während des Wartens gegangen, oder das Board wurde inkognito
    if (boards.isConnected(id, target) && !boards.isIncognito(boards.cache.get(id))) return id;
  }
  return null;
}

// Kennt diese Person das Board? Eine offene Link-Freigabe allein genügt nicht, auch nicht das Recht der Administration, jedes Board zu öffnen.
async function knows(board, user) {
  if (String(board.owner_id) === String(user.id) || board.member_role || board.team_member || board.workspace_role) return true;
  return !!(await db.one('SELECT 1 AS x FROM board_visits WHERE board_id = $1 AND user_id = $2', [board.id, user.id]));
}

module.exports = { next, STEP_MS, limit: (user) => auth.rateLimit('follow-next:' + user.id, 60, 60000) };
