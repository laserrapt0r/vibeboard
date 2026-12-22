'use strict';
// Kommentar-Threads folgen: je Person einzelne Threads (folgen oder ausdrücklich nicht) und alle Threads eines Boards (leere Element-Kennung).
// Ohne eigene Angabe folgt, wer im Thread geschrieben hat oder zuständig ist.
const db = require('./db');

const fail = (message, status = 400) => Object.assign(new Error(message), { status });

async function list(boardId, userId) {
  const rows = (await db.query('SELECT element_id, follow FROM comment_follows WHERE board_id = $1 AND user_id = $2', [boardId, userId])).rows;
  return {
    all: rows.some((r) => r.element_id === '' && r.follow),
    threads: Object.fromEntries(rows.filter((r) => r.element_id !== '').map((r) => [r.element_id, r.follow])),
  };
}

// elementId null: alle Threads des Boards
async function set(boardId, userId, elementId, follow) {
  if (typeof follow !== 'boolean') throw fail('Ungültige Angabe.');
  if (elementId === null && !follow) return db.query(`DELETE FROM comment_follows WHERE board_id = $1 AND user_id = $2 AND element_id = ''`, [boardId, userId]);
  return db.query(
    `INSERT INTO comment_follows (board_id, user_id, element_id, follow) VALUES ($1, $2, $3, $4)
     ON CONFLICT (board_id, user_id, element_id) DO UPDATE SET follow = EXCLUDED.follow, created_at = now()`, [boardId, userId, elementId || '', follow]);
}

// Wer von einem neuen Beitrag erfährt. involved: Personen, die geschrieben haben oder zuständig sind
async function recipients(boardId, elementId, involved) {
  const rows = (await db.query(`SELECT user_id, element_id, follow FROM comment_follows WHERE board_id = $1 AND element_id IN ('', $2)`, [boardId, elementId])).rows;
  const ids = new Set([...involved].map(String));
  // Die Angabe zum einzelnen Thread geht vor
  for (const r of rows) if (r.element_id === '' && r.follow) ids.add(String(r.user_id));
  for (const r of rows) if (r.element_id !== '') ids[r.follow ? 'add' : 'delete'](String(r.user_id));
  return ids;
}

// Mitgliedschaft beendet: Eine spätere Einladung beginnt von vorn
const forget = (boardId, userId) => db.query('DELETE FROM comment_follows WHERE board_id = $1 AND user_id = $2', [boardId, userId]);

// Angaben zu gelöschten Threads (nach sieben Tagen, so lange bleibt Rückgängig möglich)
const cleanup = () => db.query(`DELETE FROM comment_follows f WHERE f.element_id <> '' AND f.created_at < now() - interval '7 days'
  AND NOT EXISTS (SELECT 1 FROM elements e WHERE e.board_id = f.board_id AND e.id = f.element_id)
  AND NOT EXISTS (SELECT 1 FROM deleted_elements d WHERE d.board_id = f.board_id AND d.id = f.element_id)`);

module.exports = { list, set, recipients, forget, cleanup };
