'use strict';
const log = require('./log').child('access-requests');
// Zugriffsanfragen: Wer angemeldet ein Board ohne (ausreichendes) Recht öffnet, bittet den Besitzer um Zugriff.
// Gespeichert werden nur offene Anfragen – höchstens eine je Person und Board. Entschiedene Anfragen werden gelöscht,
// die Entscheidung steht in der Benachrichtigung und im Sicherheitsprotokoll. Offene Anfragen verfallen nach KEEP_DAYS.
const db = require('./db');

const KEEP_DAYS = 30;
const ROLES = ['viewer', 'commenter', 'editor'];
const MAX_MESSAGE = 500;

// Nachricht ohne Steuerzeichen, gekürzt
const cleanMessage = (m) => String(m ?? '').replace(/[\u0000-\u0008\u000b-\u001f\u007f]/g, '').trim().slice(0, MAX_MESSAGE);

async function pendingOf(boardId, userId) {
  const r = await db.one(`SELECT id, role, created_at FROM access_requests WHERE board_id = $1 AND user_id = $2 AND created_at > now() - $3 * interval '1 day'`, [boardId, userId, KEEP_DAYS]);
  return r ? { id: String(r.id), role: r.role, createdAt: new Date(r.created_at).getTime() } : null;
}

// Legt eine Anfrage an; false, wenn schon eine offen ist. Eine abgelaufene wird dabei ersetzt.
async function create(boardId, userId, role, message) {
  await db.query(`DELETE FROM access_requests WHERE board_id = $1 AND user_id = $2 AND created_at <= now() - $3 * interval '1 day'`, [boardId, userId, KEEP_DAYS]);
  const r = await db.one(
    `INSERT INTO access_requests (board_id, user_id, role, message) VALUES ($1, $2, $3, $4)
     ON CONFLICT (board_id, user_id) DO NOTHING RETURNING id`, [boardId, userId, role, cleanMessage(message)]);
  return !!r;
}

// Offene Anfragen eines Boards für den Besitzer, älteste zuerst
async function listFor(boardId) {
  const rows = (await db.query(
    `SELECT r.id, r.role, r.message, r.created_at, u.id AS user_id, u.display_name, u.username, u.email, u.color
       FROM access_requests r JOIN users u ON u.id = r.user_id AND u.status = 'active'
      WHERE r.board_id = $1 AND r.created_at > now() - $2 * interval '1 day'
      ORDER BY r.created_at LIMIT 200`, [boardId, KEEP_DAYS])).rows;
  return rows.map((r) => ({
    id: String(r.id), role: r.role, message: r.message, createdAt: new Date(r.created_at).getTime(),
    user: { id: String(r.user_id), displayName: r.display_name || r.username, color: r.color, email: r.email || '' },
  }));
}

// Entfernt eine Anfrage und gibt sie zurück (null, wenn es sie nicht oder nicht mehr gibt – z. B. gleichzeitig entschieden)
async function take(boardId, id) {
  if (!/^\d{1,18}$/.test(String(id))) return null;
  return db.one('DELETE FROM access_requests WHERE board_id = $1 AND id = $2 RETURNING user_id, role', [boardId, id]);
}

// Eigene Anfrage zurückziehen bzw. nach anderweitig erteiltem Zugriff aufräumen
async function remove(boardId, userId) {
  await db.query('DELETE FROM access_requests WHERE board_id = $1 AND user_id = $2', [boardId, userId]);
}

// Die Person hat diese Rolle auf anderem Weg bekommen: Eine Anfrage nach höchstens diesen Rechten entfällt, eine nach mehr bleibt offen
async function settle(boardId, userId, role) {
  const wanted = role === 'owner' ? ROLES : ROLES.slice(0, ROLES.indexOf(role) + 1);
  if (wanted.length) await db.query('DELETE FROM access_requests WHERE board_id = $1 AND user_id = $2 AND role = ANY($3::text[])', [boardId, userId, wanted]);
}

setInterval(() => {
  db.query(`DELETE FROM access_requests WHERE created_at < now() - $1 * interval '1 day'`, [KEEP_DAYS])
    .catch((err) => log.warn('Abgelaufene Zugriffsanfragen konnten nicht gelöscht werden', { err }));
}, 24 * 3600000).unref();

module.exports = { ROLES, KEEP_DAYS, MAX_MESSAGE, cleanMessage, pendingOf, create, listFor, take, remove, settle };
