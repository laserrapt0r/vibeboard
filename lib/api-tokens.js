'use strict';
// Persönliche Zugriffstokens für die öffentliche API (/api/v1). In der Datenbank steht nur der Hash, der Klartext wird genau einmal
// beim Anlegen ausgegeben. Geprüft wird bei jeder Anfrage in der Datenbank, ohne Zwischenspeicher: Ein Widerruf, ein gesperrtes oder
// gelöschtes Konto wirkt sofort.
const log = require('./log').child('tokens');
const crypto = require('crypto');
const db = require('./db');
const auth = require('./auth');
const settings = require('./settings');
const { effective, isAdminAccount, owesMfa } = require('./admin-rights');
const { HttpError } = require('./http');

const PREFIX = 'vbp_';
const TOKEN_RE = /^vbp_[\w-]{43}$/;
const SHOWN = PREFIX.length + 6; // erkennbarer Anfang für Listen; der geheime Rest hat noch über 200 Bit
const SCOPES = ['read', 'write'];
const MAX_PER_USER = 10;
const DEFAULT_DAYS = 30;
const MAX_DAYS = 365;
// Extern verwaltete Konten: Wer im Verzeichnis gesperrt wird, fällt nur über den Ablauf heraus. Das ist die längste Sitzungsdauer,
// die sich für sie einstellen lässt (sessionHours in lib/settings.js).
const MAX_DAYS_EXTERNAL = 30;
const KEEP_EXPIRED_DAYS = 30;

// Meldet sich dieses Konto nur extern an? Dann gibt es kein Kennwort zum Bestätigen, stattdessen zählt eine frische Anmeldung.
async function isExternal(user) {
  return user.password_hash === auth.EXTERNAL_HASH || (!isAdminAccount(user) && (await settings.get()).auth.localLogin !== 'all');
}

// Vorhandenes an die Regeln für extern verwaltete Konten angleichen: Tokens gelten höchstens noch MAX_DAYS_EXTERNAL. Aufrufen, wenn ein Konto dazu wird
// (Rolle, Einstellung „lokale Anmeldung“); der stündliche Aufruf in lib/setup.js holt nach, was vor 4.55.1 entstand.
// sessions: auch Anmeldungen mit lokalem Kennwort beenden, die es so nicht mehr gäbe
async function capLocal({ sessions = false } = {}) {
  const admins = (await settings.get()).auth.localLogin !== 'all';
  const r = await db.query(
    `UPDATE api_tokens t SET expires_at = now() + make_interval(days => $1) FROM users u
      WHERE u.id = t.user_id AND t.expires_at > now() + make_interval(days => $1) AND (u.password_hash = $2 OR ($3 AND u.role <> 'admin'))`, [MAX_DAYS_EXTERNAL, auth.EXTERNAL_HASH, admins]);
  if (r.rowCount) log.info('Zugriffstokens extern verwalteter Konten gekürzt', { count: r.rowCount });
  if (sessions && admins) await auth.endLocalSessions();
}

const view = (t) => ({
  id: String(t.id), name: t.name, prefix: t.prefix, scope: t.scope, createdAt: t.created_at, expiresAt: t.expires_at, lastUsedAt: t.last_used_at,
  expired: new Date(t.expires_at) <= new Date(),
});

async function listFor(userId) {
  return (await db.query('SELECT * FROM api_tokens WHERE user_id = $1 ORDER BY created_at DESC, id DESC', [userId])).rows.map(view);
}

async function listAll() {
  const rows = (await db.query(
    `SELECT t.*, u.email, COALESCE(u.display_name, u.username) AS user_name FROM api_tokens t JOIN users u ON u.id = t.user_id
      ORDER BY t.created_at DESC, t.id DESC LIMIT 1000`)).rows;
  return rows.map((t) => ({ ...view(t), user: { id: String(t.user_id), name: t.user_name, email: t.email || '' } }));
}

// user: frisch aus der Datenbank gelesene Zeile, deren Kennwort bzw. Anmeldung gerade bestätigt wurde
async function create(user, { name, scope, days }) {
  name = auth.validateName(name);
  if (!SCOPES.includes(scope)) throw new HttpError(400, 'Bitte wähle den Umfang des Zugriffstokens.');
  const max = (await isExternal(user)) ? MAX_DAYS_EXTERNAL : MAX_DAYS;
  days = days === undefined ? DEFAULT_DAYS : Number(days);
  if (!Number.isInteger(days) || days < 1 || days > max) throw new HttpError(400, `Die Gültigkeit muss zwischen 1 und ${max} Tagen liegen.`);
  const token = PREFIX + crypto.randomBytes(32).toString('base64url');
  const row = await db.tx(async (c) => {
    // Sperrt die Zeile: Gleichzeitiges Anlegen umgeht die Höchstzahl nicht, und ein inzwischen geändertes Kennwort zählt nicht mehr
    const now = (await c.query('SELECT status, role, password_hash FROM users WHERE id = $1 FOR UPDATE', [user.id])).rows[0];
    if (!now || now.status !== 'active' || now.role === 'guest' || now.password_hash !== user.password_hash) throw new HttpError(403, 'Dein Konto hat sich gerade geändert. Bitte versuche es erneut.');
    const n = (await c.query('SELECT count(*)::int AS n FROM api_tokens WHERE user_id = $1 AND expires_at > now()', [user.id])).rows[0].n;
    if (n >= MAX_PER_USER) throw new HttpError(409, `Du hast schon ${MAX_PER_USER} gültige Zugriffstokens. Widerrufe zuerst eines davon.`);
    return (await c.query(
      `INSERT INTO api_tokens (user_id, name, token_hash, prefix, scope, expires_at) VALUES ($1, $2, $3, $4, $5, now() + make_interval(days => $6)) RETURNING *`,
      [user.id, name, auth.sha256(token), token.slice(0, SHOWN), scope, days])).rows[0];
  });
  return { token, info: view(row) };
}

// userId null = beliebige Person (Administration)
async function revoke(id, userId = null) {
  const row = /^\d{1,18}$/.test(String(id))
    ? await db.one('DELETE FROM api_tokens WHERE id = $1 AND ($2::bigint IS NULL OR user_id = $2) RETURNING *', [id, userId]) : null;
  if (!row) throw new HttpError(404, 'Zugriffstoken nicht gefunden.');
  return { userId: row.user_id, info: view(row) };
}

// Wem gehört dieses Token? null, wenn es nicht (mehr) gilt. Gäste sind doppelt ausgeschlossen: Sie können auch keines anlegen.
async function authenticate(token) {
  if (!TOKEN_RE.test(String(token || ''))) return null;
  const row = await db.one(
    `SELECT u.*, t.id AS api_token_id, t.scope AS api_scope FROM api_tokens t JOIN users u ON u.id = t.user_id
      WHERE t.token_hash = $1 AND t.expires_at > now() AND u.status = 'active' AND u.email_verified_at IS NOT NULL AND u.role <> 'guest'`, [auth.sha256(token)]);
  if (!row) return null;
  const { api_token_id: id, api_scope: scope, ...user } = row;
  if (owesMfa(user, (await settings.get()).security)) throw new HttpError(403, ...auth.MFA_FIRST);
  // Zuletzt benutzt höchstens alle fünf Minuten schreiben
  db.query(`UPDATE api_tokens SET last_used_at = now() WHERE id = $1 AND (last_used_at IS NULL OR last_used_at < now() - interval '5 minutes')`, [id]).catch(() => {});
  return { user: await effective(user), scope, tokenId: String(id) };
}

const cleanup = () => db.query('DELETE FROM api_tokens WHERE expires_at < now() - make_interval(days => $1)', [KEEP_EXPIRED_DAYS]);

module.exports = { capLocal, isExternal, listFor, listAll, create, revoke, authenticate, cleanup, MAX_PER_USER, DEFAULT_DAYS, MAX_DAYS, MAX_DAYS_EXTERNAL };
