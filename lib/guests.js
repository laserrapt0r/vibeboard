'use strict';
const log = require('./log').child('guests');
// Gastzugang per Link: Personen ohne Konto sehen oder kommentieren genau ein Board oder tragen eigene Notizen bei – befristet.
// Ein Gast ist eine Benutzerzeile mit der Rolle „guest“, die an ihrem Link hängt: Wird der Link gesperrt,
// gelöscht oder läuft er ab, verschwinden Gastkonto und Sitzung mit ihm.
const crypto = require('crypto');
const db = require('./db');
const auth = require('./auth');
const boards = require('./boards');
const settings = require('./settings');
const passwords = require('./link-passwords');
const { normal, plainText } = require('./plain-text');

const MAX_GUESTS_PER_LINK = 100;
const ROLES = new Set(['viewer', 'commenter', 'contributor']);

const refusedByClass = () => require('./board-classes').refusal('guest');

const publicLink = (l) => ({
  id: String(l.id), role: l.role, label: l.label || '', createdAt: new Date(l.created_at).getTime(), expiresAt: new Date(l.expires_at).getTime(),
  revoked: !!l.revoked_at, expired: new Date(l.expires_at) <= new Date(), resting: !!l.resting, guests: Number(l.guests || 0), createdBy: l.creator || null, hasPassword: !!l.password_hash,
});

async function enabled() {
  return (await settings.get()).collab.guestLinks;
}

async function list(boardId) {
  const rows = (await db.query(
    `SELECT gl.*, NOT template_link_owner(gl.board_id, gl.created_by) AS resting, u.display_name AS creator, (SELECT count(*) FROM users g WHERE g.guest_link_id = gl.id) AS guests
       FROM guest_links gl LEFT JOIN users u ON u.id = gl.created_by
      WHERE gl.board_id = $1 AND (gl.revoked_at IS NULL OR gl.revoked_at > now() - interval '7 days')
      ORDER BY gl.created_at DESC`, [boardId])).rows;
  return rows.map(publicLink);
}

// Liefert den Link im Klartext genau einmal (gespeichert wird nur der Hash)
async function create(boardId, user, { role, days, label, password }) {
  const s = (await settings.get()).collab;
  if (!s.guestLinks) throw Object.assign(new Error('Der Gastzugang ist in dieser Installation abgeschaltet.'), { status: 403 });
  const r = ROLES.has(role) ? role : 'viewer';
  if (r === 'contributor' && !s.guestContributions) throw Object.assign(new Error('Die Stufe „Beiträge“ ist in dieser Installation abgeschaltet.'), { status: 403 });
  await require('./board-classes').assertAllows(boardId, 'guest');
  const d = Math.max(1, Math.min(s.guestMaxDays, Math.round(Number(days) || 7)));
  const secret = password || null;
  if (!secret && s.linkPasswordRequired) throw passwords.missing();
  const hash = await passwords.hashNew(secret);
  const token = crypto.randomBytes(24).toString('base64url');
  const row = await db.again(() => db.one(
    `INSERT INTO guest_links (board_id, token_hash, role, label, created_by, expires_at, password_hash)
     VALUES ($1, $2, $3, $4, $5, now() + $6 * interval '1 day', $7) RETURNING *`,
    [boardId, auth.sha256(token), r, plainText(String(label || ''), 80) || null, user.id, d, hash]));
  if (row.revoked_at) throw refusedByClass(); // gerade erst eingestuft
  return { token, link: publicLink(row) };
}

// Gastkonten eines Links (bzw. aller Links) entfernen und laufende Verbindungen beenden
// revoke: Anweisung, die in derselben Transaktion die Gastlinks sperrt. So bleibt niemand verbunden, dessen Link schon gesperrt ist.
// Ergebnis: Zahl der Gäste; null, wenn revoke nichts zu sperren fand
async function dropGuests(where, params, revoke = null) {
  const gone = await db.tx(async (c) => {
    if (revoke && !(await c.query(revoke, params)).rowCount) return null;
    return (await c.query(`DELETE FROM users WHERE role = 'guest' AND ${where} RETURNING id`, params)).rows.map((r) => String(r.id));
  });
  if (!gone) return null;
  if (!gone.length) return 0;
  const ids = new Set(gone);
  for (const id of gone) auth.invalidateUser(id);
  boards.forgetOwners(ids);
  boards.kickSessions((c) => ids.has(String(c.uid)));
  return gone.length;
}

async function revoke(boardId, linkId) {
  if (!/^\d{1,18}$/.test(String(linkId))) return false;
  return (await dropGuests('guest_link_id = $1::bigint AND $2::text IS NOT NULL', [linkId, boardId],
    'UPDATE guest_links SET revoked_at = now() WHERE id = $1::bigint AND board_id = $2::text AND revoked_at IS NULL')) !== null;
}

// Admin schaltet den Gastzugang ab: alle Links sperren, alle Gäste abmelden
async function revokeAll() {
  const links = (await db.query('UPDATE guest_links SET revoked_at = now() WHERE revoked_at IS NULL')).rowCount, n = await dropGuests('true', []);
  if (links || n) log.info('Gastzugang abgeschaltet – alle Gastlinks gesperrt', { guests: n });
}

// Admin schaltet die Stufe „Beiträge“ ab: Diese Links sperren, ihre Gäste abmelden. Andere Gastlinks bleiben.
async function revokeContributors() {
  const links = (await db.query(`UPDATE guest_links SET revoked_at = now() WHERE role = 'contributor' AND revoked_at IS NULL`)).rowCount;
  // Auch ohne neu gesperrte Links: Beim vorigen Mal kann das Abmelden gescheitert sein
  const n = await dropGuests(`guest_link_id IN (SELECT id FROM guest_links WHERE role = 'contributor' AND revoked_at IS NOT NULL)`, []);
  if (links || n) log.info('Gaststufe Beiträge abgeschaltet – Gastlinks gesperrt', { links, guests: n });
}

// Eine Vertraulichkeitsstufe hat die Gastlinks dieser Boards schon gesperrt: Konten entfernen, Verbindungen beenden
const dropRevoked = (boardIds) => dropGuests('guest_link_id IN (SELECT id FROM guest_links WHERE board_id = ANY($1::text[]) AND revoked_at IS NOT NULL)', [boardIds]);

// Wer ein Board nicht mehr verwaltet, dessen Gastlinks sind gesperrt oder ruhen (Migration 50): Auch die Gäste darüber gehen sofort
const STALE = 'guest_link_id IN (SELECT id FROM guest_links WHERE revoked_at IS NOT NULL OR NOT template_link_owner(board_id, created_by))';
const dropStale = () => dropGuests(STALE, []);

// Gültig nur, solange die erstellende Person das Board besitzt oder mitbesitzt, wie bei Vorlagenlinks
async function findLink(token) {
  if (typeof token !== 'string' || !/^[\w-]{20,100}$/.test(token)) return null;
  return db.one(
    `SELECT gl.*, b.name AS board_name FROM guest_links gl JOIN boards b ON b.id = gl.board_id AND b.deleted_at IS NULL
      WHERE gl.token_hash = $1 AND template_link_owner(gl.board_id, gl.created_by)`, [auth.sha256(token)]);
}

// Infos für die Beitrittsseite (ohne Anmeldung)
async function info(token, me = null) {
  const l = await findLink(token);
  const on = await enabled();
  if (!l || !on || l.revoked_at || new Date(l.expires_at) <= new Date()) return { valid: false };
  // Wer über genau diesen Link schon beigetreten ist, braucht kein zweites Gastkonto
  const joined = me && me.role === 'guest' && String(me.guest_link_id) === String(l.id);
  const noteLimit = l.role === 'contributor' ? (await settings.get()).collab.guestNoteLimit : undefined;
  // Mit Kennwort verrät die Seite vor der Eingabe nicht, um welches Board es geht
  const board = l.password_hash ? { passwordRequired: true } : { boardName: boards.cache.get(l.board_id)?.name || l.board_name };
  return { valid: true, ...board, role: l.role, noteLimit, expiresAt: new Date(l.expires_at).getTime(), ...(joined ? { joinedBoardId: l.board_id } : {}) };
}

// Kennwort des Gastlinks prüfen, bevor am bisherigen Zugang etwas geändert wird; liefert den geprüften Hash (null ohne Kennwort)
async function checkPassword(token, password, ip) {
  const l = await findLink(token);
  if (!l || !l.password_hash) return null;
  await passwords.verify(password, l.password_hash, { link: 'g' + l.id, ip });
  return l.password_hash;
}

// Gast anlegen und anmelden; liefert die Board-ID. hash: das eben geprüfte Kennwort. Hat es sich inzwischen geändert, fragt das Board danach.
// replaces: bisheriges Gastkonto derselben Person, das danach entfällt. Es zählt nicht gegen die Höchstzahl.
async function join(token, name, hash, req, res, replaces = null) {
  if (!(await enabled())) throw Object.assign(new Error('Der Gastzugang ist abgeschaltet.'), { status: 403 });
  const l = await findLink(token);
  const gone = () => Object.assign(new Error('Dieser Gastlink ist ungültig oder abgelaufen.'), { status: 410 });
  if (!l || l.revoked_at || new Date(l.expires_at) <= new Date()) throw gone();
  const display = plainText(normal(name || '', 'NFKC'), 40);
  if ([...display].length < 2) throw Object.assign(new Error('Bitte gib deinen Namen an (mindestens 2 Zeichen).'), { status: 400 });
  const username = 'gast-' + crypto.randomBytes(5).toString('hex');
  // Kein Kennwort: „!“ ist kein gültiger Hash, eine Anmeldung per Kennwort ist damit ausgeschlossen
  const user = await db.again(() => db.tx(async (c) => {
    // Die Sperre auf dem Link reiht Beitritte ein, damit die Höchstzahl gilt, und wartet auf einen Widerruf, der gerade läuft
    const valid = (await c.query('SELECT 1 FROM guest_links WHERE id = $1 AND revoked_at IS NULL AND expires_at > now() AND template_link_owner(board_id, created_by) FOR NO KEY UPDATE', [l.id])).rows[0];
    if (!valid) throw gone();
    const count = Number((await c.query('SELECT count(*) AS n FROM users WHERE guest_link_id = $1 AND id IS DISTINCT FROM $2::bigint', [l.id, replaces])).rows[0].n);
    if (count >= MAX_GUESTS_PER_LINK) throw Object.assign(new Error('Über diesen Link sind bereits zu viele Gäste angemeldet.'), { status: 429 });
    const guest = (await c.query(
      `INSERT INTO users (username, display_name, password_hash, role, status, color, email_verified_at, guest_link_id, guest_expires_at)
       VALUES ($1, $2, '!', 'guest', 'active', $3, now(), $4, $5) RETURNING *`,
      [username, display, auth.randomColor(), l.id, l.expires_at])).rows[0];
    // Das Anlegen wartet, während jemand Konten ändert: Vielleicht wurde gerade die Person gesperrt, von der der Link stammt
    if (!(await c.query('SELECT template_link_owner(board_id, created_by) AS ok FROM guest_links WHERE id = $1', [l.id])).rows[0]?.ok) throw gone();
    return guest;
  }));
  try {
    if (hash) await passwords.remember(l.board_id, user.id, l.id, hash);
    await auth.createSession(res, req, user.id, { expiresAt: new Date(l.expires_at) });
  } catch (e) {
    // Ohne Sitzung käme niemand an dieses Konto, es zählte aber gegen die Höchstzahl
    await drop(user.id).catch((err) => log.warn('Gastkonto ohne Sitzung nicht entfernt', { userId: user.id, err }));
    throw e;
  }
  return { boardId: l.board_id, user };
}

// Abgelaufene Gastkonten regelmäßig entfernen, ebenso die gesperrter Links, falls das Abmelden beim Sperren scheiterte
// In kleinen Portionen, damit ein großer Kurs die Tabelle der Konten nicht lange sperrt, und nie zweimal zugleich.
const PORTION = 20;
const DUE = `(guest_expires_at < now() OR ${STALE})`;
let cleaning = false;
async function cleanup() {
  if (cleaning) return;
  cleaning = true;
  try {
    for (;;) {
      const due = (await db.query(`SELECT id FROM users WHERE role = 'guest' AND ${DUE} ORDER BY id LIMIT ${PORTION}`)).rows.map((r) => r.id);
      if (!due.length || !(await dropGuests(`id = ANY($1::bigint[]) AND ${DUE}`, [due])) || due.length < PORTION) break;
    }
    await db.query(`DELETE FROM guest_links WHERE expires_at < now() - interval '30 days' OR revoked_at < now() - interval '30 days'`);
  } catch (err) {
    log.warn('Abgelaufene Gastzugänge konnten nicht entfernt werden', { err });
  } finally {
    cleaning = false;
  }
}
setInterval(cleanup, 60000).unref();
setTimeout(cleanup, 30000).unref();

// Ein einzelnes Gastkonto entfernen (z. B. beim Wechsel auf einen anderen Gastlink)
const drop = (userId) => dropGuests('id = $1', [userId]);

module.exports = { cleanup, list, create, dropRevoked, dropStale, revoke, revokeAll, revokeContributors, info, checkPassword, join, enabled, drop };
