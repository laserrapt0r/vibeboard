'use strict';
// Neuigkeiten eines Boards: eigene Statusmeldungen und, was ohnehin festgehalten ist (Anlage, Mitglieder, Prüfungen, einzelne Ereignisse aus dem
// Verlauf), in einer Zeitleiste. Gespeichert werden hier nur die Statusmeldungen. Wer das Board abonniert hat (board-follows.js), bekommt sie gleich.
const db = require('./db');
const boards = require('./boards');
const notify = require('./notify');
const reviews = require('./reviews');
const activity = require('./activity');
const externals = require('./externals');
const log = require('./log').child('board-news');
const { HttpError } = require('./http');

const MAX_TEXT = 2000; // steht auch in der Meldung dazu
const KEEP = 500; // Statusmeldungen je Board
const SHOW = 200, MAX_ITEMS = 400;

const mayPost = (board, user, role) => user.role !== 'guest' && !board.archived && (role === 'owner' || boards.canEdit(boards.ownRole(board)));
const at = (d) => new Date(d).getTime();

// Neueste zuerst. Jede Art hat eine eigene Grenze, damit keine die anderen verdrängt.
async function timeline(board, user, role) {
  const hidden = await externals.hiddenOn(board.id, user.id);
  const [created, news, members, events, checks] = await Promise.all([
    db.one('SELECT created_at FROM boards WHERE id = $1', [board.id]),
    db.query(`SELECT n.id, n.user_id, n.text, n.created_at, COALESCE(u.display_name, u.username) AS name FROM board_news n LEFT JOIN users u ON u.id = n.user_id
      WHERE n.board_id = $1 ORDER BY n.created_at DESC, n.id DESC LIMIT ${SHOW}`, [board.id]),
    db.query(`SELECT m.user_id, m.role, m.added_at, COALESCE(u.display_name, u.username) AS name FROM board_members m JOIN users u ON u.id = m.user_id
      WHERE m.board_id = $1 ORDER BY m.added_at DESC LIMIT ${SHOW}`, [board.id]),
    activity.milestones(board.id),
    reviews.list(board.id, user, role, { brief: true }),
  ]);
  const items = [
    ...(created ? [{ kind: 'created', at: at(created.created_at) }] : []),
    ...news.rows.map((n) => ({ kind: 'news', id: String(n.id), at: at(n.created_at), by: n.name || '', text: n.text, mayDelete: role === 'owner' || String(n.user_id) === String(user.id) })),
    ...members.rows.filter((m) => !hidden.has(String(m.user_id))).map((m) => ({ kind: 'member', at: at(m.added_at), by: m.name, role: m.role })),
    ...events,
    ...checks.slice(0, SHOW).flatMap((r) => [{ kind: 'review', at: r.createdAt, by: r.by, title: r.title },
      ...r.people.filter((p) => p.decision && p.decidedAt).map((p) => ({ kind: 'decision', at: p.decidedAt, by: p.name, title: r.title, decision: p.decision }))]),
  ];
  return { name: boards.cache.get(board.id)?.name || board.name, items: items.sort((a, b) => b.at - a.at).slice(0, MAX_ITEMS) };
}

function clean(v) {
  const text = (typeof v === 'string' ? v : '').replace(/\0/g, '').replace(/\r\n?/g, '\n').trim();
  if (!text) throw new HttpError(400, 'Die Statusmeldung ist leer.');
  if (text.length > MAX_TEXT) throw new HttpError(400, 'Die Statusmeldung ist zu lang (höchstens 2000 Zeichen).');
  return text;
}

async function post(board, user, value, origin) {
  const text = clean(value);
  if (boards.isQuiet(board)) throw new HttpError(403, boards.INCOGNITO_TEXT, 'incognito'); // Der Modus kann begonnen haben, während die Anfrage ankam
  const row = await db.one('INSERT INTO board_news (board_id, user_id, text) SELECT id, $2, $3 FROM boards WHERE id = $1 AND deleted_at IS NULL AND archived_at IS NULL RETURNING id', [board.id, user.id, text]);
  if (!row) throw new HttpError(409, 'Dieses Board nimmt gerade keine Statusmeldungen an.');
  const id = String(row.id);
  await db.query('DELETE FROM board_news WHERE board_id = $1 AND id NOT IN (SELECT id FROM board_news WHERE board_id = $1 ORDER BY created_at DESC, id DESC LIMIT $2)', [board.id, KEEP]);
  boards.broadcast(board.id, { type: 'news' });
  // Ohne Warten: Die Meldung steht schon, und je mehr Personen folgen, desto länger dauerte sonst die Antwort
  tell(board, user, id, text, origin).catch((err) => log.error('Statusmeldung ließ sich nicht melden', { boardId: board.id, err }));
  return id;
}

async function tell(board, user, id, text, origin) {
  const rows = (await db.query(`SELECT f.user_id, u.change_mail FROM board_follows f JOIN users u ON u.id = f.user_id WHERE f.board_id = $1 AND f.user_id <> $2 LIMIT 1000`, [board.id, user.id])).rows;
  const base = { boardId: board.id, boardName: boards.cache.get(board.id)?.name || board.name, kind: 'board_news', actor: user, elementId: id, excerpt: text.replace(/\s+/g, ' '), origin };
  // Wer keine E-Mails zu abonnierten Boards möchte, bekommt auch hier nur die Glocke
  for (const quiet of [false, true]) await notify.create({ ...base, quiet, userIds: rows.filter((r) => (r.change_mail === 'off') === quiet).map((r) => r.user_id) });
}

// Verfassende auch dann, wenn sie inzwischen nur noch ansehen dürfen: Es ist ihr Text. Passt zu mayDelete in timeline.
async function remove(board, user, role, id) {
  const row = /^\d{1,18}$/.test(String(id)) && await db.one('DELETE FROM board_news WHERE id = $1 AND board_id = $2 AND ($3 OR user_id = $4) RETURNING id', [id, board.id, role === 'owner', user.id]);
  if (!row) throw new HttpError(404, 'Statusmeldung nicht gefunden.');
  // Auch die Meldungen dazu, sie enthalten den Text
  await db.query(`DELETE FROM notifications WHERE board_id = $1 AND kind = 'board_news' AND element_id = $2`, [board.id, String(id)]);
  boards.broadcast(board.id, { type: 'news' });
}

module.exports = { mayPost, timeline, post, remove };
