'use strict';
// Board-Chat: dauerhafte Nachrichten neben dem Board, in eigenen Tabellen statt im Board-Stand. So gehören sie weder zu
// Versionen, Kopien und Vorlagen noch zum Rückgängig. Lesen darf, wer das Board sieht; schreiben, wer kommentieren darf.
// Jede Änderung zählt rev der Nachricht hoch: Browser erkennen damit, welcher von zwei Ständen neuer ist, egal in welcher
// Reihenfolge Live-Stream und Antworten eintreffen.
const db = require('./db');
const boards = require('./boards');
const notify = require('./notify');
const settings = require('./settings');
const { REACTIONS } = require('./retro');
const log = require('./log').child('chat');

const MAX_TEXT = 4000; // gleicher Wert in public/js/chat.js
const PAGE = 50;
const MAX_PAGE = 200;
const QUOTE = 160;
const UNREAD_CAP = 100; // Die Anzeige endet bei „99+“

const fail = (message, status = 400) => Object.assign(new Error(message), { status });
const isId = (v) => /^\d{1,15}$/.test(String(v ?? ''));
const nameOf = (u) => (u.display_name || u.username) + (u.role === 'guest' ? ' (Gast)' : '');

async function assertEnabled() {
  if (!(await settings.get()).collab.chat) throw fail('Der Board-Chat ist in dieser Installation abgeschaltet.', 403);
}

/* ---------------- Lesen ---------------- */

const SELECT = `SELECT m.*, r.rev AS r_rev, r.author AS r_author, left(r.text, ${QUOTE}) AS r_text, r.deleted_at AS r_deleted,
    (SELECT jsonb_agg(jsonb_build_array(x.emoji, x.user_id::text, x.name) ORDER BY x.created_at, x.user_id)
       FROM board_chat_reactions x WHERE x.message_id = m.id) AS reacts
  FROM board_chat m LEFT JOIN board_chat r ON r.id = m.reply_to`;

function view(m) {
  const reactions = {};
  for (const [emoji, uid, name] of m.reacts || []) (reactions[emoji] = reactions[emoji] || {})[uid] = name;
  return {
    id: Number(m.id), rev: m.rev, uid: m.user_id ? String(m.user_id) : null, author: m.author, color: m.color, text: m.text, mentions: m.mentions,
    ts: new Date(m.created_at).getTime(), editedAt: m.edited_at ? new Date(m.edited_at).getTime() : null, deleted: !!m.deleted_at, reactions,
    reply: m.reply_to ? { id: Number(m.reply_to), rev: m.r_rev, author: m.r_author, text: m.r_text, deleted: !!m.r_deleted } : null,
  };
}

const read = async (boardId, id) => {
  const row = await db.one(`${SELECT} WHERE m.board_id = $1 AND m.id = $2`, [boardId, id]);
  return row ? view(row) : null;
};

// Eine Seite, älteste zuerst. Ohne before die neueste Seite, dazu der Lesestand der Person
async function list(boardId, userId, { before, limit } = {}) {
  await assertEnabled();
  const n = Math.max(1, Math.min(MAX_PAGE, Math.round(Number(limit)) || PAGE));
  const older = isId(before) ? before : null;
  const rows = (await db.query(`${SELECT} WHERE m.board_id = $1 AND ($2::bigint IS NULL OR m.id < $2::bigint) ORDER BY m.id DESC LIMIT $3`, [boardId, older, n + 1])).rows;
  const page = { messages: rows.slice(0, n).reverse().map(view), more: rows.length > n };
  if (older) return page;
  const seen = await db.one('SELECT last_id FROM board_chat_reads WHERE board_id = $1 AND user_id = $2', [boardId, userId]);
  const lastRead = seen ? Number(seen.last_id) : 0;
  const { n: unread } = await db.one(
    `SELECT count(*)::int AS n FROM (SELECT 1 FROM board_chat
      WHERE board_id = $1 AND id > $2 AND user_id IS DISTINCT FROM $3::bigint AND deleted_at IS NULL LIMIT ${UNREAD_CAP}) x`, [boardId, lastRead, userId]);
  return { ...page, lastRead, unread };
}

// Bis zu dieser Nachricht gelesen. Andere offene Fenster derselben Person und ihre Hinweise in der Glocke ziehen nach
async function markRead(boardId, userId, lastId) {
  await assertEnabled();
  if (!isId(lastId)) throw fail('Ungültige Nachricht.');
  const row = await db.one(
    `INSERT INTO board_chat_reads (board_id, user_id, last_id)
     SELECT $1::text, $2::bigint, LEAST($3::bigint, max(id)) FROM board_chat WHERE board_id = $1::text HAVING max(id) IS NOT NULL
     ON CONFLICT (board_id, user_id) DO UPDATE SET last_id = GREATEST(board_chat_reads.last_id, EXCLUDED.last_id) RETURNING last_id`, [boardId, userId, lastId]);
  if (!row) return { lastRead: 0, notifications: 0 };
  const lastRead = Number(row.last_id);
  for (const c of boards.rooms.get(boardId)?.values() || []) if (c.uid === String(userId)) boards.send(c.res, { type: 'chatRead', lastRead });
  // CASE legt die Reihenfolge fest: Bei anderen Hinweisen ist element_id keine Zahl
  const { rowCount } = await db.query(
    `UPDATE notifications SET read_at = now() WHERE user_id = $1 AND board_id = $2 AND read_at IS NULL
        AND CASE WHEN kind IN ('chat_mention', 'chat_reply') THEN element_id::bigint <= $3 ELSE false END`, [userId, boardId, lastRead]);
  return { lastRead, notifications: rowCount };
}

/* ---------------- Schreiben ---------------- */

function cleanText(v) {
  // Ein Nullbyte nimmt die Datenbank nicht an
  const text = (typeof v === 'string' ? v : '').replace(/\0/g, '').replace(/\r\n?/g, '\n').trim();
  if (!text) throw fail('Die Nachricht ist leer.');
  if (text.length > MAX_TEXT) throw fail(`Die Nachricht ist zu lang (höchstens ${MAX_TEXT} Zeichen).`);
  return text;
}

async function mentionsIn(boardId, uid, text, explicit) {
  const people = await notify.boardPeopleFor(boardId, uid);
  const ids = notify.mentionedIds(text, people, Array.isArray(explicit) ? explicit.slice(0, 50) : []);
  if (ids.size > notify.MAX_MENTIONS) throw fail('In einer Nachricht lassen sich höchstens 50 Personen erwähnen.');
  return [...ids].map((id) => ({ id, name: people.find((p) => p.id === id).displayName }));
}

// Vor dem Speichern: Der Text bleibt im Eingabefeld, statt dass die Nachricht erscheint und niemand davon erfährt
function assertMentions(user, count) {
  if (notify.mentionsSpent(user.id, count)) throw fail('Du hast in der letzten Stunde sehr viele Personen erwähnt. Bitte warte etwas oder schreibe ohne Erwähnungen.', 429);
}

const publish = (boardId, msg) => boards.broadcast(boardId, { type: 'chatMsg', msg });

// Die Nachricht ist schon veröffentlicht: Ein Fehler beim Benachrichtigen darf sie nicht als gescheitert melden
async function tell(board, user, kind, msg, userIds, origin) {
  try {
    await notify.create({ boardId: board.id, boardName: boards.cache.get(board.id)?.name || board.name, kind, actor: user, elementId: String(msg.id), excerpt: msg.text, userIds, origin });
  } catch (err) {
    log.error('Benachrichtigung konnte nicht angelegt werden', { boardId: board.id, kind, err });
  }
}

// Board oder Konto während des Schreibens gelöscht
const stillThere = (e) => {
  throw e.code === '23503' ? fail('Board nicht gefunden.', 404) : e;
};

async function send(board, user, body, origin) {
  await assertEnabled();
  const text = cleanText(body.text);
  let target = null;
  if (body.replyTo != null) {
    target = isId(body.replyTo) ? await db.one('SELECT id, user_id FROM board_chat WHERE id = $1 AND board_id = $2 AND deleted_at IS NULL', [body.replyTo, board.id]) : null;
    if (!target) throw fail('Die Nachricht, auf die du antwortest, gibt es nicht mehr.', 409);
  }
  const mentions = await mentionsIn(board.id, user.id, text, body.mentions);
  assertMentions(user, mentions.length);
  // Ging die Antwort auf den ersten Versuch verloren, sendet der Browser mit derselben Kennung erneut: keine doppelte Nachricht
  const key = boards.validId(body.key) ? body.key : null;
  const row = await db.one(
    `INSERT INTO board_chat (board_id, user_id, author, color, text, mentions, reply_to, send_key)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8) ON CONFLICT DO NOTHING RETURNING id`,
    [board.id, user.id, nameOf(user), user.color, text, JSON.stringify(mentions), target ? target.id : null, key]).catch(stillThere);
  if (!row) {
    const sent = await db.one('SELECT id FROM board_chat WHERE board_id = $1 AND user_id = $2 AND send_key = $3', [board.id, user.id, key]);
    const msg = sent && await read(board.id, sent.id);
    if (!msg) throw fail('Nachricht nicht gefunden.', 404);
    return msg;
  }
  const msg = await read(board.id, row.id);
  if (!msg) throw fail('Board nicht gefunden.', 404);
  publish(board.id, msg);
  const mentioned = mentions.map((m) => m.id);
  await tell(board, user, 'chat_mention', msg, mentioned, origin);
  if (target && target.user_id && !mentioned.includes(String(target.user_id))) await tell(board, user, 'chat_reply', msg, [String(target.user_id)], origin);
  return msg;
}

async function find(boardId, id) {
  const m = isId(id) ? await db.one('SELECT id, user_id, text, mentions FROM board_chat WHERE id = $1 AND board_id = $2 AND deleted_at IS NULL', [id, boardId]) : null;
  if (!m) throw fail('Nachricht nicht gefunden.', 404);
  return m;
}

async function edit(board, user, id, body, origin) {
  await assertEnabled();
  const m = await find(board.id, id);
  if (String(m.user_id) !== String(user.id)) throw fail('Du kannst nur eigene Nachrichten bearbeiten.', 403);
  const text = cleanText(body.text);
  if (text === m.text) return read(board.id, m.id);
  const mentions = await mentionsIn(board.id, user.id, text, body.mentions);
  const before = new Set(m.mentions.map((x) => x.id));
  const fresh = mentions.map((x) => x.id).filter((x) => !before.has(x));
  assertMentions(user, fresh.length);
  const row = await db.one(
    `UPDATE board_chat SET text = $3, mentions = $4, edited_at = now(), rev = rev + 1
      WHERE id = $1 AND board_id = $2 AND deleted_at IS NULL RETURNING id`, [m.id, board.id, text, JSON.stringify(mentions)]);
  if (!row) throw fail('Nachricht nicht gefunden.', 404);
  // Was jemand aus der Nachricht entfernt, soll auch in der Glocke nicht stehen bleiben
  await db.query(`UPDATE notifications SET excerpt = $3 WHERE board_id = $1 AND element_id = $2 AND kind IN ('chat_mention', 'chat_reply')`, [board.id, String(m.id), text.slice(0, 300)]);
  const msg = await read(board.id, m.id);
  if (!msg || msg.deleted) throw fail('Nachricht nicht gefunden.', 404); // eben gelöscht: Niemand soll davon noch eine Meldung bekommen
  publish(board.id, msg);
  await tell(board, user, 'chat_mention', msg, fresh, origin);
  return msg;
}

// Eigene Nachrichten, sonst Besitzer und Moderierende. Text, Name und Zuordnung werden wirklich entfernt; übrig bleibt
// der Platz im Verlauf, damit Antworten darauf verständlich bleiben.
async function remove(board, user, role, id) {
  await assertEnabled();
  const m = await find(board.id, id);
  if (String(m.user_id) !== String(user.id)) {
    const b = await boards.load(board.id);
    if (!b || !boards.isFacilitator(b, String(user.id), role)) throw fail('Du kannst nur eigene Nachrichten löschen.', 403);
  }
  await db.tx(async (c) => {
    await c.query(
      `UPDATE board_chat SET text = '', author = '', color = NULL, mentions = '[]', user_id = NULL, send_key = NULL, deleted_at = now(), rev = rev + 1
        WHERE id = $1 AND deleted_at IS NULL`, [m.id]);
    await c.query('DELETE FROM board_chat_reactions WHERE message_id = $1', [m.id]);
    await c.query(`DELETE FROM notifications WHERE board_id = $1 AND element_id = $2 AND kind IN ('chat_mention', 'chat_reply')`, [board.id, String(m.id)]);
  });
  const msg = await read(board.id, m.id);
  if (!msg) throw fail('Nachricht nicht gefunden.', 404);
  publish(board.id, msg);
  return msg;
}

async function react(board, user, id, body) {
  await assertEnabled();
  if (!REACTIONS.includes(body.emoji)) throw fail('Unbekannte Reaktion.');
  const m = await find(board.id, id);
  await db.tx(async (c) => {
    // Zuerst die Nachricht sperren: So trägt der höhere Zähler immer den neueren Stand der Reaktionen
    const row = (await c.query('UPDATE board_chat SET rev = rev + 1 WHERE id = $1 AND deleted_at IS NULL RETURNING id', [m.id])).rows[0];
    if (!row) throw fail('Nachricht nicht gefunden.', 404);
    if (body.on === false) await c.query('DELETE FROM board_chat_reactions WHERE message_id = $1 AND emoji = $2 AND user_id = $3', [m.id, body.emoji, user.id]);
    else await c.query('INSERT INTO board_chat_reactions (message_id, emoji, user_id, name) VALUES ($1, $2, $3, $4) ON CONFLICT DO NOTHING', [m.id, body.emoji, user.id, nameOf(user)]);
  }).catch(stillThere);
  const msg = await read(board.id, m.id);
  if (!msg) throw fail('Nachricht nicht gefunden.', 404);
  publish(board.id, msg);
  return msg;
}

module.exports = { list, markRead, send, edit, remove, react };
