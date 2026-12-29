'use strict';
// Kennwort-Hashes, Sessions, Einmal-Tokens, Zwei-Faktor-Tickets, Rate-Limits
const crypto = require('crypto');
const db = require('./db');
const settings = require('./settings');
const audit = require('./audit');
const adminRights = require('./admin-rights');
const { normal, clean } = require('./plain-text');
const { turns } = require('./gate');
const { HttpError, guarded, parseCookies, isHttps, clientIp } = require('./http');

const { EXTERNAL_HASH } = adminRights;
const COOKIE = 'vb_sid'; // unter HTTPS mit „__Host-“ (guardedName): nur Secure, Pfad /, ohne Domain
const SESSION_DAYS = 30;               // absolute Gültigkeit
const SESSION_IDLE_DAYS = 14;          // Abmeldung nach Inaktivität

// scrypt-Parameter nach OWASP Password Storage Cheat Sheet (N=2^17, r=8, p=1)
const SCRYPT = { N: 131072, r: 8, p: 1, keylen: 64 };
const MAX_PARALLEL_HASHES = 2; // jede Berechnung braucht ca. 128 MB – begrenzt gegen Überlastung

/* ---------------- Kennwörter ---------------- */

// Auf einen Rechenplatz warten höchstens so viele, dass die letzten noch rechtzeitig an der Reihe sind: gerechnet mit der Dauer, die dieser Server zuletzt
// für ein Kennwort brauchte, wenn beide Plätze belegt waren. Wer darüber liegt, erfährt es sofort statt nach langem Warten. Eine Herkunft allein füllt die
// Schlange nie ganz, und der nächste Platz geht an die mit den wenigsten. from: Herkunft (limitIp), res: Endet die Verbindung, entfällt auch das Rechnen.
// first: läuft mit dem Platz, unmittelbar vor dem Rechnen (Versuche zählen)
const HASH_WAIT_MS = 40000;
const pace = { ms: 250, busy: 0 };
const inTime = () => Math.floor(HASH_WAIT_MS * 0.8 / pace.ms * MAX_PARALLEL_HASHES);
const hashing = turns({ running: MAX_PARALLEL_HASHES, waiting: () => Math.max(4, Math.min(150, Math.floor(inTime() * 0.8))), queued: () => Math.max(5, Math.min(250, inTime())), waitMs: HASH_WAIT_MS, message: 'Gerade melden sich sehr viele an. Bitte versuche es gleich noch einmal.' });

async function scrypt(password, salt, { N, r, p, keylen }, { from = 'server', res = null, first = null } = {}) {
  const leave = await hashing(from, res);
  try {
    if (first) first();
    const full = ++pace.busy === MAX_PARALLEL_HASHES, since = performance.now();
    try {
      return await new Promise((resolve, reject) =>
        crypto.scrypt(password.normalize('NFKC'), salt, keylen, { N, r, p, maxmem: 256 * 1024 * 1024 }, (err, key) => (err ? reject(err) : resolve(key))));
    } finally {
      if (full && pace.busy === MAX_PARALLEL_HASHES) pace.ms = pace.ms * 0.7 + (performance.now() - since) * 0.3;
      pace.busy--;
    }
  } finally {
    leave();
  }
}

/** Beim Start einmal messen: Sonst gälte für den ersten Andrang eine geschätzte Dauer */
async function measurePace() {
  const since = performance.now();
  await Promise.all(Array.from({ length: MAX_PARALLEL_HASHES }, () => scrypt('messen', Buffer.alloc(16), SCRYPT)));
  pace.ms = performance.now() - since;
}

// Umgeformt wird ein Kennwort nie, auch nicht gekürzt: Der Hash gehört zu genau dieser Eingabe. Beim Setzen sind höchstens 256 Zeichen erlaubt (password.js).
const MAX_PASSWORD = 1024;

async function hashPassword(password, turn) {
  const salt = crypto.randomBytes(16);
  const key = await scrypt(password, salt, SCRYPT, turn);
  return ['scrypt', SCRYPT.N, SCRYPT.r, SCRYPT.p, salt.toString('base64'), key.toString('base64')].join('$');
}

async function verifyPassword(password, stored, turn) {
  const [alg, N, r, p, salt, hash] = String(stored || '').split('$');
  if (alg !== 'scrypt' || !hash) return false;
  const expected = Buffer.from(hash, 'base64');
  // Zu lange Eingaben sind falsch, brauchen aber genauso lange wie jede andere falsche
  const given = String(password), fits = given.length <= MAX_PASSWORD;
  const key = await scrypt(fits ? given : '', Buffer.from(salt, 'base64'), { N: +N, r: +r, p: +p, keylen: expected.length }, turn);
  return fits && key.length === expected.length && crypto.timingSafeEqual(key, expected);
}

// Ältere Hashes mit schwächeren Parametern beim nächsten Login erneuern
function needsRehash(stored) {
  const [alg, N, r, p] = String(stored || '').split('$');
  return alg !== 'scrypt' || +N < SCRYPT.N || +r < SCRYPT.r || +p < SCRYPT.p;
}

// Für unbekannte Benutzer trotzdem rechnen, damit die Antwortzeit nichts verrät
let dummyHash = null;
async function burnTime(password, turn) {
  dummyHash = dummyHash || (await hashPassword(crypto.randomBytes(16).toString('hex')));
  await verifyPassword(password, dummyHash, turn);
}

/* ---------------- Validierung ---------------- */

const MAX_NAME = 60;
// Name (Anzeigename): frei wählbar, muss nicht eindeutig sein – angemeldet wird mit der E-Mail-Adresse
function validateName(n) {
  if (String(n || '').length > 1000) throw new HttpError(400, 'Bitte gib einen Namen mit 1 bis 60 Zeichen an.');
  const s = clean(normal(n || '', 'NFKC'));
  if (!s || [...s].length > MAX_NAME) throw new HttpError(400, 'Bitte gib einen Namen mit 1 bis 60 Zeichen an.');
  return s;
}
// Name aus einem Formular, das ihn immer mitschickt: Unverändert bleibt er, wie er ist, auch wenn er heute nicht mehr zulässig wäre
const changedName = (body, now) => ([undefined, now].includes(body.name ?? body.displayName) ? now : validateName(body.name ?? body.displayName));
// Namen aus einem Verzeichnis: der erste, von dem nach dem Bereinigen etwas bleibt, wenn nötig gekürzt. Daran darf keine Anmeldung scheitern.
function nameFrom(...given) {
  for (const n of given) {
    const s = clean([...clean(normal(String(n || '').slice(0, 1000), 'NFKC'))].slice(0, MAX_NAME).join(''));
    if (s) return s;
  }
  return '';
}

const COLORS = ['#e64980', '#4262ff', '#12b886', '#f59f00', '#7048e8', '#f03e3e', '#1098ad', '#5c940d', '#d6336c', '#364fc7'];
const randomColor = () => COLORS[crypto.randomInt(COLORS.length)];

function publicUser(u) {
  if (!u) return null;
  return {
    id: String(u.id),
    // „username“ bleibt aus Kompatibilitätsgründen, enthält aber denselben Anzeigenamen
    username: u.display_name || u.username,
    displayName: u.display_name || u.username,
    bio: u.bio || '',
    email: u.email || '',
    emailVerified: !!u.email_verified_at,
    pendingEmail: u.pending_email || '',
    mfa: !!u.totp_enabled,
    external: u.password_hash === EXTERNAL_HASH, // Kennwort, Adresse und Zwei-Faktor liegen beim Anmeldedienst
    color: u.color,
    role: u.account_role || u.role, // auch solange die Vorrechte ruhen: Die Seite zeigt dann, was fehlt
    status: u.status,
    notifyEmail: u.notify_email !== false,
    changeMail: u.change_mail || 'day',
    notifyTasks: u.notify_tasks !== false,
    dueDays: u.due_days ?? null, // null: keine Erinnerung
    feedPresence: u.feed_presence !== false,
    colorScheme: u.color_scheme || null, // null: noch nie gewählt
    shapePacksOff: u.shape_packs_off || [],
    guest: u.role === 'guest',
    guestExpiresAt: u.guest_expires_at || null,
    createdAt: u.created_at,
    lastLoginAt: u.last_login_at,
  };
}

/* ---------------- Sessions ---------------- */

const sha256 = (s) => crypto.createHash('sha256').update(s).digest('hex');
const sessionCache = new Map(); // token_hash -> { user, until, activeAt }

/* Abmeldung nach Untätigkeit (security.idleMinutes). Maßgeblich ist sessions.active_at: Nur eine neue Sitzung und die ausdrückliche Meldung
   des Browsers nach einer Eingabe (markActive) schreiben es fort. Gewöhnliche Anfragen zählen nicht, denn Echtzeit, Zeiger und Abgleich
   laufen auch ohne Person weiter. last_seen_at bleibt davon unberührt und zeigt die letzte Anfrage, bei einem offenen Board höchstens einen Tag alt. */
const IDLE_MIN = 5, IDLE_MAX = 1440;

// Leerlaufgrenze in ms, 0 = keine. Auch gespeicherte Werte außerhalb der Grenzen dürfen niemanden sofort abmelden.
function idleLimit(user, security) {
  const m = Number(security.idleMinutes);
  if (!(m > 0) || !user || (user.role === 'guest' && security.idleGuests !== true)) return 0;
  return Math.max(IDLE_MIN, Math.min(IDLE_MAX, Math.round(m))) * 60000;
}

// Stand der aktuellen Sitzung, ohne sie zu verlängern. Immer aus der Datenbank: Der Zwischenspeicher kann einige Sekunden alt sein.
async function idleState(req, user) {
  const limit = idleLimit(user, (await settings.get()).security);
  if (!limit) return { limit: 0, left: 0 };
  const row = await db.one('SELECT EXTRACT(EPOCH FROM now() - active_at)::float8 * 1000 AS idle FROM sessions WHERE token_hash = $1', [req._sid]);
  if (!row || row.idle >= limit) return { limit, left: 0 };
  return { limit, left: Math.round(limit - row.idle) };
}

// ago: So lange liegt die letzte Eingabe zurück. Ein älterer Zeitpunkt als der gespeicherte ändert nichts.
async function markActive(req, user, ago) {
  const limit = idleLimit(user, (await settings.get()).security);
  if (!limit) return; // ohne Regel meldet niemand Eingaben, und beim Einschalten beginnt die Frist für alle neu
  const ms = Number.isFinite(ago) ? Math.max(0, Math.min(IDLE_MAX * 60000, Math.round(ago))) : 0;
  // Eine abgelaufene Sitzung lebt nicht wieder auf, auch wenn sie noch nicht aufgeräumt ist
  const row = await db.one(`UPDATE sessions SET active_at = GREATEST(active_at, now() - $2::float8 * interval '1 millisecond')
    WHERE token_hash = $1 AND active_at > now() - $3::float8 * interval '1 millisecond' RETURNING 1 AS ok`, [req._sid, ms, limit]);
  const hit = row && sessionCache.get(req._sid);
  if (hit) hit.activeAt = Math.max(hit.activeAt, Date.now() - ms);
}

// Wird die Regel eingeschaltet oder auf Gäste ausgeweitet, beginnt die Frist für alle neu: Bis dahin hat niemand Tätigkeit gemeldet
// c: in der Transaktion, die auch die Regel speichert. So sieht niemand die neue Regel mit einem alten Zeitpunkt. Danach forgetSessions aufrufen.
async function restartIdle(c) {
  await c.query('UPDATE sessions SET active_at = now()');
}

const forgetSessions = () => sessionCache.clear();

// Kürzere Leerlaufzeit: Die verbleibende Zeit einer Sitzung ändert sich nur, soweit sie über der neuen läge. Wer unter der alten Regel noch
// Zeit hatte, wird also nicht ohne Vorwarnung abgemeldet.
async function shortenIdle(oldLimit, newLimit, c) {
  await c.query(`UPDATE sessions SET active_at = LEAST(now(), active_at + $1::float8 * interval '1 millisecond')`, [oldLimit - newLimit]);
}

// Wegen Untätigkeit beendete Sitzungen: Wer danach noch mit dieser Kennung kommt, erfährt den Grund (Kopfzeile X-Vibeboard-Idle: ended).
// Nur Hashes, begrenzt nach Zahl und Zeit. Den Eintrag trifft nur, wer die geheime Kennung selbst vorlegt; über andere sagt er nichts.
const IDLE_NOTE_MS = 3600000, IDLE_NOTES = 5000;
const endedIdle = new Map(); // token_hash -> { at, guest }, älteste zuerst
function noteEnded(hash, guest) {
  endedIdle.delete(hash);
  endedIdle.set(hash, { at: Date.now(), guest });
  for (const [k, v] of endedIdle) {
    if (endedIdle.size <= IDLE_NOTES && Date.now() - v.at < IDLE_NOTE_MS) break;
    endedIdle.delete(k);
  }
}
function markEnded(req, guest) {
  req._idleEnded = true;
  if (req._res && !req._res.headersSent) req._res.setHeader('X-Vibeboard-Idle', guest ? 'ended;guest' : 'ended');
}

// Die Restzeit gilt für den Augenblick der Antwort: Long-Polling hält eine Anfrage bis zu 25 s
function stampIdle(res, hash, limit, activeAt) {
  const write = res.writeHead;
  res.writeHead = function (...args) {
    const at = Math.max(activeAt, sessionCache.get(hash)?.activeAt || 0);
    if (!res.headersSent) res.setHeader('X-Vibeboard-Idle', `${limit};${Math.max(0, Math.round(limit - (Date.now() - at)))}`);
    return write.apply(this, args);
  };
}

// Beendet untätige Sitzungen auch dann, wenn keine Anfrage mehr kommt, und trennt ihre Echtzeit-Verbindungen
async function sweepIdle() {
  const { security } = await settings.get();
  const limit = idleLimit({ role: 'user' }, security);
  if (!limit) return 0;
  const rows = (await db.query(
    `DELETE FROM sessions s USING users u WHERE u.id = s.user_id AND s.active_at <= now() - $1::float8 * interval '1 millisecond' AND (u.role <> 'guest' OR $2::boolean)
     RETURNING s.token_hash, s.user_id, u.role`, [limit, security.idleGuests === true])).rows;
  if (!rows.length) return 0;
  const gone = new Set(rows.map((r) => r.token_hash));
  for (const h of gone) sessionCache.delete(h);
  for (const r of rows) noteEnded(r.token_hash, r.role === 'guest');
  kickSessions((c) => gone.has(c.sid), 'idle');
  for (const r of rows) if (r.role !== 'guest') audit.log(null, 'session_idle', { userId: r.user_id });
  return rows.length;
}

// Sitzungen löschen und ihre offenen Verbindungen trennen. Einziger Weg, mehrere Sitzungen nach einer Bedingung zu beenden: Eine bloße Löschung in der
// Datenbank ließe Live-Verbindungen weiterlaufen. where: SQL über s (sessions) und u (users)
async function endSessions(where, args = []) {
  const gone = new Set((await db.query(`DELETE FROM sessions s USING users u WHERE u.id = s.user_id AND ${where} RETURNING s.token_hash`, args)).rows.map((r) => r.token_hash));
  for (const h of gone) sessionCache.delete(h);
  if (gone.size) kickSessions((c) => gone.has(c.sid));
  return gone.size;
}
// Gilt die Sitzung noch? Einzige Stelle für beide Fristen: Was hier nicht gilt, meldet niemanden an, wird gelöscht und nirgends mitgezählt.
const SESSION_LIVE = `(s.expires_at > now() AND s.last_seen_at > now() - interval '${SESSION_IDLE_DAYS} days')`;
async function sweepExpired() {
  // Ein offenes Board kann tagelang ohne weitere Anfrage verbunden sein. Das zählt als benutzt, sonst endete die Verbindung mitten in der Arbeit.
  const open = require('./boards').openSessions();
  if (open.length) await db.query(`UPDATE sessions SET last_seen_at = now() WHERE token_hash = ANY($1) AND last_seen_at < now() - interval '1 day'`, [open]);
  return endSessions(`NOT ${SESSION_LIVE}`);
}
// Nach „Anmeldung mit lokalem Kennwort nur für die Administration“
const endLocalSessions = () => endSessions(`s.login_method = 'local' AND u.role NOT IN ('admin', 'guest')`);

// Je Konto bleiben die neuesten Sitzungen. So viele Geräte hat niemand, aber ein Programm, das sich immer wieder anmeldet, füllte sonst die Tabelle.
const MAX_SESSIONS = 200;
async function limitSessions(userId) {
  const old = await db.query('SELECT 1 FROM sessions WHERE user_id = $1 ORDER BY created_at DESC, token_hash OFFSET $2 LIMIT 1', [userId, MAX_SESSIONS]);
  if (old.rowCount) await endSessions('s.user_id = $1 AND s.token_hash IN (SELECT token_hash FROM sessions WHERE user_id = $1 ORDER BY created_at DESC, token_hash OFFSET $2)', [userId, MAX_SESSIONS]);
}

// Name eines Cookies. Unter HTTPS mit „__Host-“: So kann es keine Nachbar-Domain setzen.
const guardedName = (req, name) => (isHttps(req) ? '__Host-' + name : name);
const cookieName = (req) => guardedName(req, COOKIE);

function readToken(req) {
  // Unter HTTPS zählt nur das geschützte Cookie: Eines ohne „__Host-“ könnte auch eine Nachbar-Domain gesetzt haben
  return parseCookies(req)[cookieName(req)] || null;
}

// Stand des Kennworts als Text (SQL über u): ändert sich mit jedem neuen Kennwort, nicht aber, wenn dasselbe nur neu gehasht wird. Als Text, weil ein
// Date die Mikrosekunden verlöre.
const PASSWORD_STAND = (u) => `COALESCE(extract(epoch FROM ${u}.password_changed_at)::text, '')`;
const SEEN = `SELECT u.*, ${PASSWORD_STAND('u')} AS password_stand FROM users u`;
// Woran eine Anmeldung mit Kennwort geprüft wurde. user: gelesen mit SEEN
const seenOf = (user) => ({ stand: user.password_stand, role: user.role });

const signInAgain = () => new HttpError(401, 'Dein Konto oder Kennwort hat sich gerade geändert. Bitte melde dich erneut an.', 'mfa_expired');

// expiresAt: kürzere Gültigkeit (Gastzugang endet mit seinem Link)
// seen: Stand des Kontos bei der Kennwortprüfung (seenOf). Zwischen Prüfung und Sitzung vergeht Zeit: Ist das Kennwort inzwischen ein anderes, das Konto
// gesperrt oder die Rolle eine andere, entsteht keine Sitzung. Die Sperre auf der Zeile reiht beides ein: Eine Änderung, die gerade läuft, wird abgewartet,
// und eine spätere findet die Sitzung vor und beendet sie.
async function createSession(res, req, userId, { expiresAt, method = 'local', seen = null } = {}) {
  const token = crypto.randomBytes(32).toString('base64url');
  const full = new Date(Date.now() + SESSION_DAYS * 86400000);
  const expires = expiresAt && expiresAt < full ? expiresAt : full;
  const made = await db.query(
    `INSERT INTO sessions (token_hash, user_id, expires_at, user_agent, ip, login_method)
     SELECT $1, u.id, $3::timestamptz, $4, $5, $6 FROM users u
      WHERE u.id = $2 AND u.status = 'active' AND ($7::text IS NULL OR ${PASSWORD_STAND('u')} = $7) AND ($8::text IS NULL OR u.role = $8) FOR SHARE`,
    [sha256(token), userId, expires, String(req.headers['user-agent'] || '').slice(0, 300), clientIp(req).slice(0, 64), method, seen?.stand ?? null, seen?.role ?? null]);
  if (!made.rowCount) throw signInAgain();
  await db.query('UPDATE users SET last_login_at = now() WHERE id = $1', [userId]);
  await limitSessions(userId);
  setCookie(res, req, token, Math.max(60, Math.round((expires - Date.now()) / 1000)));
  await require('./team-join').autoJoin(userId, req);
  return sha256(token);
}

function setCookie(res, req, value, maxAge, name = cookieName(req), sameSite = 'Lax') {
  const parts = [`${name}=${value}`, 'Path=/', 'HttpOnly', `SameSite=${sameSite}`, `Max-Age=${maxAge}`];
  if (isHttps(req)) parts.push('Secure');
  const prev = res.getHeader('Set-Cookie');
  res.setHeader('Set-Cookie', [...(prev ? [].concat(prev) : []), parts.join('; ')]);
}

const SESSION_USER = `SELECT u.*, EXTRACT(EPOCH FROM now() - s.active_at)::float8 * 1000 AS session_idle, s.login_method AS session_method FROM sessions s JOIN users u ON u.id = s.user_id
     WHERE s.token_hash = $1 AND ${SESSION_LIVE}
       AND u.status = 'active' AND u.email_verified_at IS NOT NULL
       AND (u.role <> 'guest' OR u.guest_expires_at > now())`;

// Die Person dieser Anfrage, am Zwischenspeicher vorbei: vor einer Verbindung, die lange bestehen bleibt. null, wenn die Sitzung endete.
async function freshUser(req) {
  const row = await db.one(SESSION_USER, [req._sid]);
  if (row && adminRights.owesMfa(row, await settings.get(), row.session_method)) return null;
  return row && adminRights.effective(row, { method: row.session_method });
}

async function currentUser(req) {
  if (req._user !== undefined) return req._user;
  const token = readToken(req);
  req._user = null;
  if (!token) return null;
  const h = sha256(token);
  req._sid = h;
  const hit = sessionCache.get(h);
  const { security } = await settings.get();
  // Im Browser zeigt diese Kopfzeile an, dass er Eingaben melden und rechtzeitig warnen soll
  const accept = (user, activeAt) => {
    const limit = idleLimit(user, security), left = limit - (Date.now() - activeAt);
    if (limit && left <= 0) return markEnded(req, user.role === 'guest') || null; // aufräumen und trennen: sweepIdle
    if (limit && req._res && !req._res.headersSent) stampIdle(req._res, h, limit, activeAt);
    return (req._user = adminRights.judge(user, user.session_method, security));
  };
  if (hit && hit.until > Date.now()) return accept(hit.user, hit.activeAt);
  const row = await db.one(SESSION_USER, [h]);
  if (row) {
    const activeAt = Date.now() - row.session_idle;
    delete row.session_idle;
    if (!accept(row, activeAt)) return null;
    sessionCache.set(h, { user: row, until: Date.now() + 30000, activeAt });
    if (sessionCache.size > 5000) sessionCache.clear();
    // Zuletzt-aktiv höchstens alle paar Minuten schreiben
    db.query(`UPDATE sessions SET last_seen_at = now(), ip = $2 WHERE token_hash = $1 AND last_seen_at < now() - interval '5 minutes'`,
      [h, clientIp(req).slice(0, 64)]).catch(() => {});
  } else {
    const was = endedIdle.get(h);
    if (was && Date.now() - was.at < IDLE_NOTE_MS) markEnded(req, was.guest);
  }
  return req._user;
}

// Live-Verbindungen (SSE/Polling) gehören zu einer Session und werden mit ihr beendet
function kickSessions(pred, reason) {
  require('./boards').kickSessions(pred, reason);
}

// Wie wurde die aktuelle Sitzung angemeldet? (Abmeldung beim Anmeldedienst)
async function sessionMethod(req) {
  const token = readToken(req);
  const row = token && await db.one('SELECT login_method FROM sessions WHERE token_hash = $1', [sha256(token)]);
  return row ? row.login_method : null;
}

/* Hat die Person an diesem Gerät gerade selbst etwas eingegeben? Ersetzt die Kennwortabfrage bei Konten ohne lokales Kennwort.
   Eine neue Sitzung allein sagt das nur, wo jede Anmeldung eine Eingabe verlangt. Keycloak, SAML und Kerberos melden auch ohne Eingabe an, solange die
   Person dort noch angemeldet ist: Bei ihnen zählt nur ein Nachweis (prove). Er steht nur im Speicher; nach einem Neustart bestätigt man noch einmal. */
const FRESH_MINUTES = 15;
const proofs = new Map(); // token_hash -> Zeitpunkt
function prove(hash, at) {
  const now = Date.now();
  for (const [k, t] of proofs) if (now - t > FRESH_MINUTES * 60000) proofs.delete(k);
  if (at > 0) proofs.set(hash, Math.min(now, at));
}
// null: frisch. Sonst, wie sich das nachholen lässt: sso (GET /api/auth/confirm) | password | login
async function staleSession(req) {
  const token = readToken(req), hash = sha256(token || ''), since = Date.now() - FRESH_MINUTES * 60000;
  if (proofs.get(hash) > since) return null;
  const row = await db.one('SELECT login_method, created_at > now() - make_interval(mins => $2) AS young FROM sessions WHERE token_hash = $1', [hash, FRESH_MINUTES]);
  if (['oidc', 'saml'].includes(row?.login_method)) return 'sso';
  // Kerberos kennt keine erneute Eingabe. Mit Verzeichnis geht sie über das Formular, ohne bleibt nur die neue Anmeldung.
  if (row?.login_method === 'kerberos' && (await settings.get()).ldap.enabled) return 'password';
  return row?.young ? null : 'login';
}
const STALE = {
  sso: ['Bitte bestätige zuerst beim Anmeldedienst, dass du es bist. Danach hast du 15 Minuten Zeit.', 'reauth_sso'],
  password: ['Bitte melde dich dafür ab und mit Anmeldename und Kennwort neu an. Danach hast du 15 Minuten Zeit.', 'reauth'],
  login: ['Bitte melde dich dafür ab und neu an. Danach hast du 15 Minuten Zeit.', 'reauth'],
};
async function requireFresh(req) {
  const how = await staleSession(req);
  if (how) throw new HttpError(403, ...STALE[how]);
}

async function destroySession(req, res) {
  const token = readToken(req);
  if (token) {
    const h = sha256(token);
    sessionCache.delete(h);
    await db.query('DELETE FROM sessions WHERE token_hash = $1', [h]);
    kickSessions((c) => c.sid === h);
  }
  setCookie(res, req, '', 0);
}

// Nach Änderungen an einem Benutzer (Rolle, Status, Profil) zwischengespeicherte Sessions verwerfen
function invalidateUser(userId) {
  for (const [k, v] of sessionCache) if (String(v.user.id) === String(userId)) sessionCache.delete(k);
}

// Beendet alle Sitzungen und widerruft alle Zugriffstokens: Kennwort geändert oder zurückgesetzt, Konto gesperrt, Eingriff der Administration.
// Wer sein Kennwort nach einem Verdacht ändert, will auch ein Token loswerden, das jemand anderes angelegt haben könnte.
// keepTokens: nur Geräte abmelden – Tokens stehen in der Kontoverwaltung daneben und werden dort einzeln widerrufen.
async function destroyUserSessions(userId, exceptReq, { keepTokens = false } = {}) {
  const revoked = keepTokens ? 0 : (await db.query('DELETE FROM api_tokens WHERE user_id = $1', [userId])).rowCount;
  if (!keepTokens) await dropTokens(userId);
  if (revoked) audit.log(exceptReq || null, 'api_token_revoked', { userId, details: { all: true, count: revoked } });
  const keep = exceptReq ? sha256(readToken(exceptReq) || '') : '';
  await db.query('DELETE FROM sessions WHERE user_id = $1 AND token_hash <> $2', [userId, keep]);
  invalidateUser(userId);
  kickSessions((c) => String(c.uid) === String(userId) && c.sid !== keep);
}

// Lokale Administration bleibt in eigener Hand: Folgte ihre Adresse einem Verzeichnis, ließe sich ihr Konto darüber per „Kennwort vergessen“ übernehmen
const ownsAddress = (user) => user.role === 'admin' && user.password_hash !== EXTERNAL_HASH;

async function listSessions(userId, req) {
  const current = sha256(readToken(req) || '');
  const rows = (await db.query(
    `SELECT token_hash, created_at, last_seen_at, user_agent, ip FROM sessions s
      WHERE user_id = $1 AND ${SESSION_LIVE} ORDER BY last_seen_at DESC`, [userId])).rows;
  return rows.map((r) => ({
    id: r.token_hash.slice(0, 16),
    current: r.token_hash === current,
    createdAt: r.created_at,
    lastSeenAt: r.last_seen_at,
    userAgent: r.user_agent,
    ip: r.ip,
  }));
}

async function revokeSession(userId, id) {
  if (!/^[0-9a-f]{16}$/.test(String(id))) throw new HttpError(404, 'Sitzung nicht gefunden.');
  const row = await db.one('DELETE FROM sessions WHERE user_id = $1 AND left(token_hash, 16) = $2 RETURNING token_hash', [userId, id]);
  if (!row) throw new HttpError(404, 'Sitzung nicht gefunden.');
  sessionCache.delete(row.token_hash);
  kickSessions((c) => c.sid === row.token_hash);
}

// Nach langer Arbeit an einer Anfrage: Das nächste requireUser liest Sitzung und Konto neu aus der Datenbank, nicht aus dem Zwischenspeicher
function forgetRead(req) {
  if (req._sid) sessionCache.delete(req._sid);
  req._user = undefined;
}

// Gäste (Zugang per Gastlink) dürfen nur, was eine Route ausdrücklich erlaubt: { guests: true }
// setup: gilt auch für Personen, die den vorgeschriebenen zweiten Faktor noch einrichten müssen. Nur, was sie dafür brauchen.
async function requireUser(req, { guests = false, setup = false } = {}) {
  req._forget = () => forgetRead(req);
  return guarded(req, `user:${guests}:${setup}`, () => signedIn(req, guests, setup), (u) => [String(u.id), u.role === 'admin' ? 1 : 0]);
}

// Fehlt der vorgeschriebene zweite Faktor?
const owesMfa = async (user) => adminRights.owesMfa(user, await settings.get(), user?.session_method);
const MFA_FIRST = ['Für dein Konto ist die Zwei-Faktor-Anmeldung vorgeschrieben. Bitte richte sie zuerst ein.', 'mfa_setup'];

async function signedIn(req, guests, setup = false) {
  const u = await currentUser(req);
  if (!u) throw new HttpError(401, 'Bitte melde dich an.');
  assertSamePerson(u, req.headers['x-vibeboard-user']);
  if (u.role === 'guest' && !guests) throw new HttpError(403, 'Als Gast hast du darauf keinen Zugriff.', 'guest');
  if (!setup && (await owesMfa(u))) throw new HttpError(403, ...MFA_FIRST);
  return u;
}

// Ein offenes Board nennt, für wen es geladen wurde. Hat sich im selben Browser inzwischen jemand anderes angemeldet, gilt die Anfrage nicht:
// Sonst gingen wartende Änderungen der ersten Person unter dem Konto der zweiten hinaus. Rechte entstehen daraus nie, nur eine Ablehnung.
function assertSamePerson(user, expected) {
  if (expected && String(expected) !== String(user.id)) throw new HttpError(409, 'Inzwischen ist eine andere Person angemeldet.', 'other_user');
}

async function requireAdmin(req) {
  await requireUser(req);
  return guarded(req, 'admin', () => administrator(req));
}

async function administrator(req) {
  const u = await signedIn(req, false);
  if (!adminRights.isAdminAccount(u)) throw new HttpError(403, 'Nur für Administratoren.');
  if (u.role !== 'admin') {
    throw new HttpError(403, 'Für die Administration ist die Zwei-Faktor-Anmeldung vorgeschrieben. Bitte richte sie in deinem Profil ein.', 'mfa_required');
  }
  return u;
}

/* ---------------- Einmal-Tokens (Bestätigung, Kennwort-Reset) ---------------- */

async function createToken(userId, purpose, hours, data = null) {
  const token = crypto.randomBytes(32).toString('base64url');
  await db.query('DELETE FROM tokens WHERE user_id = $1 AND purpose = $2', [userId, purpose]);
  await db.query(`INSERT INTO tokens (token_hash, user_id, purpose, expires_at, data) VALUES ($1, $2, $3, now() + $4 * interval '1 hour', $5)`,
    [sha256(token), userId, purpose, hours, data]);
  return token;
}

// Offene Links aus E-Mails (Einladung, Zurücksetzen, Bestätigung) entwerten, sobald sich Kennwort oder Adresse geändert haben.
// Eine beantragte neue Adresse verfällt mit ihrem Link.
async function dropTokens(userId) {
  await db.query('DELETE FROM tokens WHERE user_id = $1', [userId]);
  await db.query('UPDATE users SET pending_email = NULL WHERE id = $1 AND pending_email IS NOT NULL', [userId]);
}

// Löst einen Token einmalig ein; purposes = erlaubte Zwecke
// c: Verbindung einer Transaktion. Scheitert sie, gilt der Link weiter.
async function consumeToken(token, purposes, c = db) {
  const [row] = (await c.query(
    'DELETE FROM tokens WHERE token_hash = $1 AND purpose = ANY($2::text[]) RETURNING user_id, purpose, data, expires_at',
    [sha256(String(token || '')), [].concat(purposes)])).rows;
  if (!row || new Date(row.expires_at) < new Date()) return null;
  return { userId: row.user_id, purpose: row.purpose, data: row.data };
}

/* ---------------- Zwei-Faktor-Tickets ---------------- */

// Nach korrektem Kennwort, aber vor dem zweiten Faktor: kurzlebiges Ticket statt Session
const mfaTickets = new Map(); // ticket -> { userId, method, seen, exp, tries }

// seen: wie bei createSession. Ein Ticket gilt nicht über einen Kennwortwechsel hinaus.
function createMfaTicket(userId, method = 'local', seen = null) {
  const ticket = crypto.randomBytes(24).toString('base64url');
  mfaTickets.set(ticket, { userId, method, seen, exp: Date.now() + 5 * 60000, tries: 0 });
  for (const [k, v] of mfaTickets) if (v.exp < Date.now()) mfaTickets.delete(k);
  return ticket;
}

function readMfaTicket(ticket) {
  const t = mfaTickets.get(String(ticket || ''));
  if (!t || t.exp < Date.now()) {
    mfaTickets.delete(ticket);
    throw new HttpError(401, 'Die Anmeldung ist abgelaufen. Bitte melde dich erneut an.', 'mfa_expired');
  }
  return t;
}

function failMfaTicket(ticket) {
  const t = mfaTickets.get(ticket);
  if (t && ++t.tries >= 5) mfaTickets.delete(ticket);
}

const consumeMfaTicket = (ticket) => mfaTickets.delete(ticket);

const hashRecovery = (code) => sha256(String(code || '').toLowerCase().replace(/[^a-z0-9]/g, ''));

/* ---------------- Rate-Limit (im Speicher) ---------------- */

const hits = new Map();
let swept = 0;
// Geht alle Zähler durch, darum bei Andrang höchstens einmal je Sekunde und nicht bei jeder Anfrage
function sweepHits(now = Date.now()) {
  swept = now;
  for (const [k, v] of hits) if (v.reset < now) hits.delete(k);
}

// Verbrauch, der erst hinterher feststeht. Ob die Grenze erreicht ist, fragt vorher rateLimit mit Gewicht 0.
function addToLimit(key, windowMs, weight) {
  rateLimit(key, Infinity, windowMs, weight);
}

function rateLimit(key, max, windowMs, weight = 1) {
  const now = Date.now();
  let e = hits.get(key);
  if (!e || e.reset < now) {
    e = { n: 0, reset: now + windowMs };
    hits.set(key, e);
  }
  e.n += weight;
  if (hits.size > 10000 && now - swept >= 1000) sweepHits(now);
  if (e.n > max) {
    const minutes = Math.max(1, Math.ceil((e.reset - now) / 60000));
    const e429 = new HttpError(429, minutes === 1 ? 'Zu viele Versuche. Bitte warte eine Minute.' : `Zu viele Versuche. Bitte warte ${minutes} Minuten.`);
    e429.retryAfter = Math.max(1, Math.ceil((e.reset - now) / 1000)); // Sekunden, für Retry-After
    throw e429;
  }
}

// Abgelaufenes auch ohne Andrang entfernen
setInterval(sweepHits, 60000).unref();

// Erfolgreiche Versuche zählen nicht: Erst zählen, dann prüfen, dann zurückgeben. So rutschen gleichzeitige Rateversuche
// nicht an der Grenze vorbei, und wer sich richtig anmeldet, verbraucht nichts.
function rateRefund(key) {
  const e = hits.get(key);
  if (e && e.n > 0) e.n--;
}

module.exports = {
  measurePace, pace,
  MAX_PASSWORD, hashPassword, verifyPassword, needsRehash, burnTime, validateName, changedName, nameFrom, randomColor, publicUser,
  idleLimit, idleState, markActive, restartIdle, shortenIdle, forgetSessions, sweepIdle, noteEnded, assertSamePerson,
  SESSION_LIVE, sweepExpired, endLocalSessions, createSession, currentUser, freshUser, destroySession, destroyUserSessions, invalidateUser, listSessions, revokeSession,
  requireUser, requireAdmin, owesMfa, MFA_FIRST, createToken, consumeToken, dropTokens, createMfaTicket, readMfaTicket, failMfaTicket, consumeMfaTicket,
  PASSWORD_STAND, SEEN, seenOf, hashRecovery, rateLimit, addToLimit, forgetRead, rateRefund, sha256, setCookie, guardedName, sessionMethod, prove, staleSession, requireFresh, EXTERNAL_HASH, ownsAddress,
};
