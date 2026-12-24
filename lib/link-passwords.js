'use strict';
// Kennwort für Zugänge über einen Link: die Link-Freigabe eines Boards und einzelne Gastlinks.
// Gespeichert wird nur der Hash. Wer das Kennwort richtig eingibt, steht in link_unlocks und kommt weiter hinein, bis es sich ändert.
const db = require('./db');
const auth = require('./auth');
const boards = require('./boards');
const settings = require('./settings');
const { HttpError } = require('./http');

const MIN_LENGTH = 8;
const MAX_LENGTH = 200;
const WINDOW_MS = 10 * 60000;

const required = async () => (await settings.get()).collab.linkPasswordRequired;
const missing = () => new HttpError(400, 'In dieser Installation brauchen Link-Freigaben und Gastlinks ein Kennwort.', 'link_password_required');

// Hash für ein neues Kennwort; null entfernt es
async function hashNew(password) {
  if (password === null) return null;
  if (typeof password !== 'string' || password.length < MIN_LENGTH || password.length > MAX_LENGTH) throw new HttpError(400, 'Das Kennwort für den Link braucht 8 bis 200 Zeichen.');
  return auth.hashPassword(password);
}

// Erst zählen, dann prüfen: Gleichzeitige Versuche umgehen die Grenze sonst. Richtige Eingaben zählen nicht.
async function verify(password, hash, { who = null, link, ip }) {
  // Beim Beitritt als Gast gibt es noch keine Person (who); ganze Gruppen kommen dort gleichzeitig von einer Adresse
  const keys = [...(who ? [[`link-password:${who}:${link}`, 10]] : []), [`link-password-ip:${ip}`, 100], [`link-password-link:${link}`, 300]];
  for (const [key, max] of keys) auth.rateLimit(key, max, WINDOW_MS);
  if (typeof password !== 'string' || password.length > MAX_LENGTH || !(await auth.verifyPassword(password, hash, { from: ip }))) throw new HttpError(403, 'Das Kennwort ist falsch.', 'link_password');
  for (const [key] of keys) auth.rateRefund(key);
}

// Freischalten nur, solange noch das geprüfte Kennwort gilt: Die Zeilensperre ordnet das gegen eine gleichzeitige Änderung
function remember(boardId, userId, guestLinkId, hash) {
  return db.tx(async (c) => {
    const now = (guestLinkId
      ? await c.query('SELECT password_hash AS hash FROM guest_links WHERE id = $1 AND board_id = $2 FOR SHARE', [guestLinkId, boardId])
      : await c.query('SELECT link_password AS hash FROM boards WHERE id = $1 FOR SHARE', [boardId])).rows[0];
    if (!now || now.hash !== hash) return false;
    await c.query('INSERT INTO link_unlocks (board_id, user_id) VALUES ($1, $2) ON CONFLICT DO NOTHING', [boardId, userId]);
    return true;
  });
}

async function unlock(board, user, password, ip) {
  const guestLink = user.role === 'guest' ? user.guest_link_id : null;
  const row = guestLink
    ? await db.one('SELECT password_hash AS hash FROM guest_links WHERE id = $1 AND board_id = $2', [guestLink, board.id])
    : await db.one('SELECT link_password AS hash FROM boards WHERE id = $1', [board.id]);
  if (!row || !row.hash) throw new HttpError(409, 'Für diesen Zugang ist kein Kennwort nötig.');
  await verify(password, row.hash, { who: user.id, link: guestLink ? 'g' + guestLink : board.id, ip });
  if (!(await remember(board.id, user.id, guestLink, row.hash))) throw new HttpError(403, 'Das Kennwort wurde gerade geändert.', 'link_password');
}

/*
 * Link-Freigabe eines Boards ändern. access und password: undefined lässt den Wert, wie er ist, password null entfernt das Kennwort.
 * Ein neues Kennwort hebt alle Freischaltungen auf. Verbindungen beendet der Aufrufer.
 */
async function setBoard(board, { access: wanted, password }) {
  const access = wanted ?? board.link_access;
  if (access !== board.link_access) await require('./link-policy').assertAllowed(access);
  if (access !== 'private') await require('./board-classes').assertAllows(board.id, 'link');
  const has = password === undefined ? board.link_protected : password !== null;
  // Bestehende Freigaben ohne Kennwort bleiben, neue brauchen eines, und ein vorhandenes lässt sich nicht entfernen
  if (!has && access !== 'private' && (board.link_access === 'private' || board.link_protected) && (await required())) throw missing();
  if (password === undefined) return db.again(() => db.query('UPDATE boards SET link_access = $2, link_used_at = now() WHERE id = $1', [board.id, access]));
  const hash = await hashNew(password);
  return db.again(() => db.tx(async (c) => {
    // Ohne Angabe bleibt die Stufe, die jetzt gilt: Die Administration kann sie inzwischen gesenkt haben
    await c.query('UPDATE boards SET link_access = COALESCE($2, link_access), link_password = $3, link_used_at = now() WHERE id = $1', [board.id, wanted ?? null, hash]);
    await c.query(`DELETE FROM link_unlocks lu USING users u WHERE lu.board_id = $1 AND u.id = lu.user_id AND u.role <> 'guest'`, [board.id]);
  }));
}

// Kennwort eines Gastlinks setzen, ändern (string) oder entfernen (null). false: Den Link gibt es nicht oder er gilt nicht mehr.
async function setGuestLink(boardId, linkId, password) {
  if (!/^\d{1,18}$/.test(String(linkId))) return false;
  const valid = 'id = $1 AND board_id = $2 AND revoked_at IS NULL AND expires_at > now()';
  const link = await db.one(`SELECT password_hash FROM guest_links WHERE ${valid}`, [linkId, boardId]);
  if (!link) return false;
  if (password === null && link.password_hash && (await required())) throw missing();
  const hash = await hashNew(password);
  const guests = await db.tx(async (c) => {
    if (!(await c.query(`UPDATE guest_links SET password_hash = $3 WHERE ${valid}`, [linkId, boardId, hash])).rowCount) return null;
    await c.query('DELETE FROM link_unlocks WHERE board_id = $1 AND user_id IN (SELECT id FROM users WHERE guest_link_id = $2)', [boardId, linkId]);
    return (await c.query('SELECT id FROM users WHERE guest_link_id = $1', [linkId])).rows.map((r) => String(r.id));
  });
  if (!guests) return false;
  // Gastkonto und eigene Notizen bleiben: Mit dem neuen Kennwort geht es an derselben Stelle weiter
  if (hash) for (const id of guests) boards.kickUser(boardId, id);
  return true;
}

module.exports = { MIN_LENGTH, MAX_LENGTH, required, missing, hashNew, verify, remember, unlock, setBoard, setGuestLink };
