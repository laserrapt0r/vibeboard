'use strict';
// Persönliche Kennzeichen an Kommentar-Threads: angeheftet (bleibt auf dem Board offen) und ungelesen (daran will die Person noch denken).
// Niemand sonst erfährt davon.
const db = require('./db');

const MAX_PINNED = 20; // je Person und Board: Mehr verdeckte das Board, und jeder angeheftete Thread wird laufend gezeichnet
const MAX_MARKS = 1000;

const fail = (message, status = 400) => Object.assign(new Error(message), { status });

async function list(boardId, userId) {
  const rows = (await db.query('SELECT element_id, pinned, unread FROM comment_marks WHERE board_id = $1 AND user_id = $2', [boardId, userId])).rows;
  return { pinned: rows.filter((r) => r.pinned).map((r) => r.element_id), unread: rows.filter((r) => r.unread).map((r) => r.element_id) };
}

// Nur die genannten Angaben ändern sich. Ohne Kennzeichen bleibt keine Zeile übrig.
async function set(boardId, userId, elementId, { pinned, unread }) {
  for (const v of [pinned, unread]) if (v !== undefined && typeof v !== 'boolean') throw fail('Ungültige Angabe.');
  if (pinned === undefined && unread === undefined) throw fail('Ungültige Angabe.');
  await db.tx(async (c) => {
    // Gleichzeitige Anfragen derselben Person nacheinander, sonst griffe die Grenze nicht
    await c.query('SELECT 1 FROM users WHERE id = $1 FOR NO KEY UPDATE', [userId]);
    if (pinned || unread) {
      const n = (await c.query('SELECT count(*) FILTER (WHERE pinned) AS pinned, count(*) AS marks FROM comment_marks WHERE board_id = $1 AND user_id = $2 AND element_id <> $3', [boardId, userId, elementId])).rows[0];
      if (pinned && Number(n.pinned) >= MAX_PINNED) throw fail(`Höchstens ${MAX_PINNED} Kommentare lassen sich anheften.`, 409);
      if (Number(n.marks) >= MAX_MARKS) throw fail('Zu viele gekennzeichnete Kommentare auf diesem Board.', 409);
    }
    await c.query(
      `INSERT INTO comment_marks (board_id, user_id, element_id, pinned, unread) VALUES ($1, $2, $3, COALESCE($4::boolean, false), COALESCE($5::boolean, false))
       ON CONFLICT (board_id, user_id, element_id) DO UPDATE SET pinned = COALESCE($4::boolean, comment_marks.pinned), unread = COALESCE($5::boolean, comment_marks.unread), created_at = now()`,
      [boardId, userId, elementId, pinned ?? null, unread ?? null]);
    await c.query('DELETE FROM comment_marks WHERE board_id = $1 AND user_id = $2 AND element_id = $3 AND NOT pinned AND NOT unread', [boardId, userId, elementId]);
  });
}

// Mitgliedschaft beendet: Eine spätere Einladung beginnt von vorn
const forget = (boardId, userId) => db.query('DELETE FROM comment_marks WHERE board_id = $1 AND user_id = $2', [boardId, userId]);

// Kennzeichen an gelöschten Threads (nach sieben Tagen, so lange bleibt Rückgängig möglich)
const cleanup = () => db.query(`DELETE FROM comment_marks f WHERE f.created_at < now() - interval '7 days'
  AND NOT EXISTS (SELECT 1 FROM elements e WHERE e.board_id = f.board_id AND e.id = f.element_id)
  AND NOT EXISTS (SELECT 1 FROM deleted_elements d WHERE d.board_id = f.board_id AND d.id = f.element_id)`);

module.exports = { list, set, forget, cleanup, MAX_PINNED };
