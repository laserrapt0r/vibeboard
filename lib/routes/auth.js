'use strict';
const log = require('../log').child('auth');
// Registrierung mit E-Mail-Bestätigung, Anmeldung (inkl. Zwei-Faktor), Profil, Kennwort, Sitzungen
const os = require('os');
const uqr = require('uqr');
const db = require('../db');
const auth = require('../auth');
const settings = require('../settings');
const boards = require('../boards');
const adminRights = require('../admin-rights');
const storage = require('../storage');
const mail = require('../mail');
const audit = require('../audit');
const totp = require('../totp');
const toolPresets = require('../tool-presets');
const invites = require('../invites');
const i18n = require('../i18n');
const { checkPassword } = require('../password');
const ldap = require('../ldap');
const identity = require('../identity');
const { checkEmail, normalizeEmail } = require('../email');
const { MAIL_EVERY } = require('../board-follows');
const tokens = require('../api-tokens');
const branding = require('../branding');
const profiles = require('../profiles');
const { normal, plainText } = require('../plain-text');
const http = require('../http');
const { HttpError, json, limitIp, requestHost, requestOrigin } = http;

// Anmelden und Registrieren geht ohne Konto: Nur kleine Anfragen annehmen, bevor irgendetwas geprüft ist
const readJson = (req) => http.readJson(req, 64 * 1024);
const readSmall = (req) => http.readJson(req, 16 * 1024); // Routen ohne Anmeldung: Namen, Kennwörter und Tokens brauchen nicht mehr
const MAX_LOGIN = 254;

const VERIFY_HOURS = 48;
const MFA_COOKIE = 'vb_mfa';

// Adresse für Links in E-Mails. Der Host-Header der Anfrage ist vom Absender frei wählbar und wird daher
// nur übernommen, wenn er auf diesen Rechner zeigt (localhost, eigener Hostname, eigene Netzwerkadressen).
function trustedOrigin(req) {
  const name = requestHost(req)?.name.replace(/^\[|\]$/g, '');
  const own = new Set(['localhost', '127.0.0.1', '::1', os.hostname().toLowerCase()]);
  for (const a of Object.values(os.networkInterfaces()).flat()) if (a) own.add(a.address.toLowerCase());
  return own.has(name) ? requestOrigin(req) : null;
}

async function baseUrl(req) {
  const configured = (await settings.get()).general.baseUrl || String(process.env.PUBLIC_URL || '').replace(/\/+$/, '');
  if (configured) return configured;
  const origin = trustedOrigin(req);
  if (origin) return origin;
  throw new HttpError(400, 'Für E-Mail-Links fehlt die öffentliche Adresse. Bitte in der Administration unter „Allgemein“ eintragen.');
}

const nameOf = (u) => u.display_name || u.username;

async function passwordRules(extra = {}) {
  const s = (await settings.get()).security;
  return { minLength: s.passwordMinLength, hibp: s.hibpCheck, ...extra };
}

// Ohne Namen: Ihn wählt, wer sich registriert, und die Adresse kann jemand anderem gehören. Sonst ließe sich ein eigener Text an Fremde verschicken.
async function sendVerification(req, user, email = user.email) {
  const token = await auth.createToken(user.id, 'verify', VERIFY_HOURS, email); // gilt nur, solange das Konto diese Adresse hat
  const url = `${await baseUrl(req)}/verify?token=${token}`;
  await mail.send(email, 'Bitte bestätige deine E-Mail-Adresse', 'E-Mail-Adresse bestätigen',
    ['Hallo,', 'bitte bestätige deine E-Mail-Adresse, um dein Konto zu aktivieren. Der Link ist 48 Stunden gültig.', 'Falls du dich nicht registriert hast, kannst du diese E-Mail ignorieren.'],
    { label: 'E-Mail-Adresse bestätigen', url });
}

// Vor Änderungen, mit denen sich ein Konto übernehmen ließe: Eine offen gelassene Sitzung reicht dafür nicht.
// Ohne lokales Kennwort tritt eine frische Anmeldung an dessen Stelle (wie bei den Zugriffstokens).
async function confirmIdentity(req, u, password) {
  if (await tokens.isExternal(u)) return auth.requireFresh(req);
  if (!password) throw new HttpError(403, 'Bitte bestätige die Änderung mit deinem Kennwort.', 'password_required');
  auth.rateLimit('pw:' + u.id, 10, 10 * 60000);
  if (!(await auth.verifyPassword(password, u.password_hash))) throw new HttpError(400, 'Das Kennwort ist falsch.');
  auth.rateRefund('pw:' + u.id);
  return undefined;
}

async function notifyAdminsAboutPending(req, user) {
  const s = await settings.get();
  if (!s.general.notifyAdmins || !(await settings.mailConfigured())) return;
  const admins = (await db.query(`SELECT email, locale FROM users WHERE role = 'admin' AND status = 'active' AND email IS NOT NULL`)).rows;
  const url = (await baseUrl(req)) + '/admin#users';
  for (const a of admins) {
    mail.sendQuietly(a, 'Neue Registrierung wartet auf Freigabe', 'Neue Registrierung',
      [`${nameOf(user)} (${user.email}) hat sich registriert, die E-Mail-Adresse bestätigt und wartet auf Freigabe.`], { label: 'Benutzer verwalten', url });
  }
}

// c: Verbindung der Transaktion, wenn die Tabelle schon gesperrt ist. Über eine zweite Verbindung wartete die Anfrage sonst auf andere, die auf sie warten.
async function registrationState(c = db) {
  const s = await settings.get();
  const { some } = (await c.query('SELECT EXISTS (SELECT 1 FROM users) AS some')).rows[0]; // Jede Seite fragt danach: nicht zählen
  if (!some) return { open: true, mode: 'open', setup: true };
  if (s.auth.localLogin !== 'all') return { open: false, mode: 'closed', reason: 'Konten entstehen hier bei der ersten Anmeldung über den Anmeldedienst deiner Organisation.' };
  if (s.general.registration === 'closed') return { open: false, mode: 'closed', reason: 'Die Registrierung ist derzeit geschlossen.' };
  if (!(await settings.mailConfigured())) return { open: false, mode: s.general.registration, reason: 'Die Registrierung ist erst möglich, wenn ein Administrator den E-Mail-Versand eingerichtet hat.' };
  return { open: true, mode: s.general.registration };
}

function register(r) {
  // Öffentliche Konfiguration für Anmelde- und Registrierungsseite
  r.route('GET', '/api/config', async (req, res) => {
    const s = await settings.get();
    const reg = await registrationState();
    json(res, 200, {
      siteName: s.general.siteName,
      registration: reg.open ? reg.mode : 'closed',
      registrationReason: i18n.tr(reg.reason || ''),
      passwordMinLength: s.security.passwordMinLength,
      mailEnabled: await settings.mailConfigured(),
      webhooks: s.collab.webhooks,
      linkWarning: s.security.linkWarning,
      design: {
        accent: s.design.accent, hideBuiltin: s.design.hideBuiltin, shapePacksOff: settings.cleanShapePacks(s.design.shapePacksOff),
        palette: s.design.palette ? s.design.palette.split(' ') : null, stickyColors: s.design.stickyColors ? s.design.stickyColors.split(' ') : null,
      },
      // Vor der Anmeldung sichtbar: Name, Zeichen und Farben. Banner und Hilfe-Adresse können Internes nennen, sie liefert erst /api/auth/branding.
      branding: branding.publicPart(s),
      officeConverter: require('../files').converterEnabled,
      needsSetup: !!reg.setup,
      legal: await require('./legal').available(),
      version: require('../version').VERSION,
      auth: {
        local: s.auth.localLogin,
        ldap: s.ldap.enabled,
        auto: s.auth.autoSso,
        sso: [
          s.oidc.enabled ? { id: 'oidc', label: s.oidc.label, url: '/api/auth/oidc/start' } : null,
          s.saml.enabled ? { id: 'saml', label: s.saml.label, url: '/api/auth/saml/start' } : null,
          s.kerberos.enabled ? { id: 'kerberos', label: s.kerberos.label, url: '/api/auth/kerberos' } : null,
        ].filter(Boolean),
      },
    });
  });

  r.route('GET', '/api/branding/logo', async (req, res) => branding.sendLogo(req, res, await settings.get()));

  r.route('GET', '/api/auth/branding', async (req, res) => {
    const u = await auth.requireUser(req, { guests: true });
    json(res, 200, u.role === 'guest' ? {} : branding.memberPart(await settings.get()));
  });

  /* ---------------- Untätigkeit ---------------- */

  // Verlängert nichts: Der Browser fragt nach, bevor er warnt, weil die Person in einem anderen Tab tätig gewesen sein kann
  r.route('GET', '/api/auth/idle', async (req, res) => {
    const u = await auth.requireUser(req, { guests: true, setup: true });
    json(res, 200, { ...(await auth.idleState(req, u)), userId: String(u.id), guest: u.role === 'guest' });
  });

  // Die einzige Stelle, die eine Sitzung als benutzt vermerkt. ago: Millisekunden seit der letzten Eingabe
  r.route('POST', '/api/auth/activity', async (req, res) => {
    const u = await auth.requireUser(req, { guests: true, setup: true });
    auth.rateLimit('activity:' + req._sid, 300, 5 * 60000);
    await auth.markActive(req, u, (await readJson(req)).ago);
    json(res, 200, { ...(await auth.idleState(req, u)), userId: String(u.id), guest: u.role === 'guest' });
  });

  /* ---------------- Registrierung & Bestätigung ---------------- */

  r.route('POST', '/api/auth/register', async (req, res) => {
    auth.rateLimit('register:' + limitIp(req), 10, 30 * 60000);
    auth.rateLimit('register-net:' + limitIp(req, 3), 40, 30 * 60000);
    const body = await readSmall(req);
    const s = await settings.get();
    // Ein Name (muss nicht eindeutig sein); angemeldet wird mit der E-Mail-Adresse
    const name = auth.validateName(body.name ?? body.displayName ?? body.username);
    const email = checkEmail(body.email, s.security);
    const password = await checkPassword(body.password, await passwordRules({ username: name, email }));
    const hash = await auth.hashPassword(password, { from: limitIp(req, 3), res });
    // Link aus einer Einladungsmail: Er beweist den Zugriff auf genau diese Adresse – keine zweite Bestätigung nötig
    const inviteToken = typeof body.inviteToken === 'string' ? body.inviteToken : '';
    const invite = inviteToken ? await invites.info(inviteToken) : null;
    const invited = !!invite && invite.email === email;
    // Vor der Prüfung der Adresse: Fehlt die öffentliche Adresse, bekommen alle dieselbe Meldung
    if (!invited && !(await registrationState()).setup) await baseUrl(req);

    const result = await db.tx(async (c) => {
      // Sperre, damit bei gleichzeitigen Registrierungen nur einer der erste Admin wird
      await db.lockUsers(c);
      const first = !(await c.query('SELECT EXISTS (SELECT 1 FROM users) AS some')).rows[0].some;
      if (!first) {
        const reg = await registrationState(c);
        if (!reg.open) throw new HttpError(403, reg.reason);
      }
      // Bereits verwendete E-Mail-Adresse nicht verraten (Schutz vor Ausforschung)
      const existing = (await c.query('SELECT * FROM users WHERE lower(email) = $1', [email])).rows[0];
      if (existing) return { existing };
      const status = first || s.general.registration === 'open' ? 'active' : 'pending';
      const user = (await c.query(
        `INSERT INTO users (username, email, display_name, password_hash, role, status, color, email_verified_at, password_changed_at)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, now()) RETURNING *`,
        [name, email, name, hash, first ? 'admin' : 'user', status, auth.randomColor(), first || invited ? new Date() : null])).rows[0];
      // Boards ohne Besitzer (z. B. aus dem Import) gehören dem ersten Admin
      if (first) await c.query('UPDATE boards SET owner_id = $1 WHERE owner_id IS NULL', [user.id]);
      await c.query('UPDATE users SET locale = $2 WHERE id = $1', [user.id, i18n.current()]);
      return { user, first };
    });

    if (result.existing) {
      const u = result.existing;
      mail.sendQuietly(u, 'Registrierungsversuch mit deiner Adresse', 'Registrierungsversuch',
        [`Hallo ${nameOf(u)},`, 'gerade wurde versucht, ein neues Konto mit deiner E-Mail-Adresse zu registrieren. Du hast bereits ein Konto.', 'Falls du dein Kennwort vergessen hast, kannst du es auf der Anmeldeseite zurücksetzen. Warst du das nicht, kannst du diese E-Mail ignorieren.'],
        { label: 'Zur Anmeldung', url: (await baseUrl(req).catch(() => '')) + '/login' });
      return json(res, 201, { status: 'verify' });
    }
    const user = result.user;
    audit.log(req, 'register', { userId: user.id, details: { first: result.first } });
    if (result.first) {
      await auth.createSession(res, req, user.id);
      return json(res, 201, { status: 'active', user: auth.publicUser(user) });
    }
    if (invited) {
      await invites.accept(inviteToken, email);
      await invites.claim(user);
      if (user.status === 'pending') {
        notifyAdminsAboutPending(req, user).catch((e) => log.error('Admin-Benachrichtigung fehlgeschlagen', { userId: user.id, err: e }));
        return json(res, 201, { status: 'pending' });
      }
      await auth.createSession(res, req, user.id);
      return json(res, 201, { status: 'active', user: auth.publicUser(user) });
    }
    // Nicht darauf warten: An der Antwortzeit wäre sonst zu erkennen, ob es das Konto schon gab
    sendVerification(req, user).catch((e) => log.error('Bestätigungsmail fehlgeschlagen', { userId: user.id, err: e }));
    json(res, 201, { status: 'verify' });
  });

  // Wem gehört dieser Link? Bei Adressänderungen auch: Ist diese Person hier angemeldet, und wenn nicht, reicht ihr Kennwort?
  const WAITING = `SELECT u.*, t.purpose, t.data AS token_email FROM tokens t JOIN users u ON u.id = t.user_id WHERE t.token_hash = $1 AND t.purpose IN ('verify', 'email-change') AND t.expires_at > now()`;
  const waitingFor = (token) => db.one(WAITING, [auth.sha256(String(token || ''))]);
  const confirmsHow = async (req, u) => (String((await auth.currentUser(req))?.id) === String(u.id) ? 'session' : (await tokens.isExternal(u)) ? 'login' : 'password');

  // Für die Seite vor dem Bestätigen einer geänderten Adresse: Sie zeigt, um welches Konto es geht
  r.route('POST', '/api/auth/verify/info', async (req, res) => {
    auth.rateLimit('verify-info:' + limitIp(req), 60, 15 * 60000);
    const u = await waitingFor((await readSmall(req)).token);
    if (!u) throw new HttpError(404, 'Der Link ist ungültig oder abgelaufen. Fordere auf der Anmeldeseite einen neuen an.');
    json(res, 200, u.purpose === 'email-change' ? { change: true, account: nameOf(u), email: u.token_email, confirm: await confirmsHow(req, u) } : { change: false });
  });

  // Bestätigungslink aus der E-Mail (Registrierung oder geänderte Adresse)
  r.route('POST', '/api/auth/verify', async (req, res) => {
    auth.rateLimit('verify:' + limitIp(req), 20, 15 * 60000);
    const body = await readSmall(req);
    // Neues Konto: erst mit dem Kennwort der Registrierung. Sonst bestätigte ein Klick auch ein Konto, das jemand anderes mit dieser
    // Adresse angelegt hat, und dessen Kennwort gälte weiter.
    // Geänderte Adresse: nur die Person selbst, mit ihrer Sitzung oder ihrem Kennwort. Sonst bände, wer den Link bekommt und nur öffnet, die eigene
    // Adresse samt Einladungen an ein fremdes Konto.
    const waiting = await waitingFor(body.token), change = waiting?.purpose === 'email-change', how = change && await confirmsHow(req, waiting);
    if (how === 'login') throw new HttpError(403, 'Melde dich zuerst in diesem Browser mit dem Konto an, dessen Adresse du ändern möchtest. Öffne danach den Link aus der E-Mail noch einmal.', 'login_required');
    if (how === 'password' || (waiting && !change && waiting.password_hash !== auth.EXTERNAL_HASH)) {
      if (!body.password) throw new HttpError(403, change ? 'Bitte bestätige die Änderung mit deinem Kennwort.' : 'Bitte gib das Kennwort ein, das du bei der Registrierung gewählt hast.', 'password_required');
      auth.rateLimit('verify-user:' + waiting.id, 10, 15 * 60000);
      if (!(await auth.verifyPassword(body.password, waiting.password_hash, { from: limitIp(req, 3), res }))) throw new HttpError(400, 'Das Kennwort ist falsch.');
    }
    const t = await auth.consumeToken(body.token, ['verify', 'email-change']);
    if (!t) throw new HttpError(400, 'Der Link ist ungültig oder abgelaufen. Fordere auf der Anmeldeseite einen neuen an.');
    let user;
    if (t.purpose === 'email-change') {
      const old = await db.one('SELECT * FROM users WHERE id = $1', [t.userId]);
      try {
        user = await db.one('UPDATE users SET email = $2, pending_email = NULL, email_verified_at = now() WHERE id = $1 AND pending_email = $2 RETURNING *', [t.userId, t.data]);
      } catch (e) {
        if (e.code === '23505') throw new HttpError(409, 'Diese E-Mail-Adresse wird inzwischen von einem anderen Konto verwendet.');
        throw e;
      }
      if (!user) throw new HttpError(400, 'Diese Änderung wurde inzwischen zurückgezogen.');
      audit.log(req, 'email_changed', { userId: user.id, details: { from: old.email, to: user.email } });
      mail.addressChanged(old, user.email);
      await auth.dropTokens(user.id);
      // Andere Geräte abmelden: Wer die Adresse mit einer offenen Sitzung geändert bekam, soll niemanden dort behalten
      await auth.destroyUserSessions(user.id, req, { keepTokens: true });
      await invites.claim(user).catch((e) => log.error('Einladungen konnten nicht eingelöst werden', { userId: user.id, err: e }));
      await require('../team-join').autoJoin(user.id, req); // Eine bestehende Sitzung bleibt: Hier zählt die neue Domain sofort
      return json(res, 200, { status: user.status, changed: true });
    }
    user = await db.one('UPDATE users SET email_verified_at = COALESCE(email_verified_at, now()) WHERE id = $1 AND ($2::text IS NULL OR lower(email) = lower($2)) RETURNING *', [t.userId, t.data]);
    if (!user) throw new HttpError(400, 'Der Link ist ungültig oder abgelaufen. Fordere auf der Anmeldeseite einen neuen an.');
    audit.log(req, 'email_verified', { userId: user.id });
    await invites.claim(user).catch((e) => log.error('Einladungen konnten nicht eingelöst werden', { userId: user.id, err: e }));
    if (user.status === 'pending') notifyAdminsAboutPending(req, user).catch((e) => log.error('Admin-Benachrichtigung fehlgeschlagen', { userId: user.id, err: e }));
    json(res, 200, { status: user.status });
  });

  r.route('POST', '/api/auth/resend-verification', async (req, res) => {
    auth.rateLimit('resend:' + limitIp(req), 5, 15 * 60000);
    const body = await readSmall(req);
    const login = String(body.login || '').trim();
    if (await settings.mailConfigured()) {
      const user = login && await db.one(
        `SELECT * FROM users WHERE lower(email) = lower($1)
            AND email_verified_at IS NULL AND status <> 'disabled'`, [login]);
      if (user) sendVerification(req, user).catch((e) => log.error('Bestätigungsmail fehlgeschlagen', { userId: user.id, err: e }));
    }
    json(res, 200, { ok: true }); // immer gleiche Antwort
  });

  /* ---------------- Anmeldung ---------------- */

  // Fehlermeldung hängt nur von der Eingabe ab (mit oder ohne „@“), nie davon, ob es das Konto gibt
  const loginFailed = (login, directory) => (directory
    ? new HttpError(401, 'Anmeldename oder Kennwort ist falsch.')
    : login.includes('@')
    ? new HttpError(401, 'E-Mail-Adresse oder Kennwort ist falsch.')
    : new HttpError(401, 'Anmeldung fehlgeschlagen. Bitte melde dich mit deiner E-Mail-Adresse an – der frühere Benutzername gilt nur noch für ältere Konten ohne hinterlegte Adresse.', 'email_required'));

  // null = Anmeldename oder Kennwort falsch. Ein Ausfall des Verzeichnisses verrät nichts über Konten, wird aber gemeldet.
  async function ldapLogin(req, s, login, password) {
    let id;
    try {
      id = await ldap.authenticate(s.ldap, login, password);
    } catch (e) {
      if (e.status) throw e; // Begrenzung der Fehlversuche
      log.error('LDAP-Anmeldung nicht möglich', { err: e });
      throw new HttpError(424, 'Der Anmeldedienst ist gerade nicht erreichbar. Bitte versuche es später noch einmal.');
    }
    if (!id) return null;
    if (!id.allowed) {
      audit.log(req, 'login_failed', { details: { provider: 'ldap', reason: 'group' } });
      throw new HttpError(403, 'Du hast keinen Zugang zu dieser Anwendung. Bitte wende dich an deine IT.');
    }
    return identity.resolve(req, id);
  }

  r.route('POST', '/api/auth/login', async (req, res) => {
    const body = await readSmall(req);
    const typed = String(body.email || body.login || body.username || ''), login = normal(typed.slice(0, 4 * MAX_LOGIN), 'NFKC').trim();
    const password = String(body.password || '');
    // Vor dem Zählen: Der Anmeldename wird zum Schlüssel der Zählung. Ein zu langes Kennwort gilt einfach als falsch.
    if (typed.length > 4 * MAX_LOGIN || login.length > MAX_LOGIN) throw new HttpError(400, 'Der Anmeldename ist zu lang.');
    // Gezählt werden nur Fehlversuche: Viele Anmeldungen hinter einer Adresse (Workshop) sperren sich so nicht gegenseitig aus. Dazu zählt auch,
    // wenn das Verzeichnis (LDAP) ausfällt: Ob das Kennwort stimmte, ist dann offen, und ungezählt ließe sich in der Zeit beliebig raten.
    // Je Konto eng nur zusammen mit der Herkunft: Sonst sperrte jeder mit zehn falschen Versuchen fremde Personen aus. Über alle Adressen
    // zusammen gilt eine höhere Grenze gegen verteiltes Raten.
    const who = login.toLowerCase();
    const net = limitIp(req, 3);
    const limits = [['login-ip:' + limitIp(req), 30, 10], ['login-net:' + net, 150, 10], ['login-user:' + who + '|' + limitIp(req), 10, 15], ['login-user:' + who, 60, 15]];
    const count = (weight) => {
      for (const [key, max, minutes] of limits) auth.rateLimit(key, max, minutes * 60000, weight);
    };
    count(0); // Ist eine Grenze schon überschritten, braucht niemand zu warten
    // Gezählt wird erst mit dem Platz zum Rechnen: Wer nur in der Schlange steht, hat noch nichts falsch gemacht. Sonst sperrten sich große Gruppen
    // hinter einer Adresse aus, die sich im selben Augenblick anmelden. Gleichzeitiges Raten kommt trotzdem nicht an der Grenze vorbei.
    const turn = { from: net, res, first: () => count(1) };
    // Anmeldung mit der E-Mail-Adresse. Übergang: Ältere Konten ganz ohne E-Mail-Adresse melden sich mit ihrem Namen an,
    // sofern er unter diesen Konten eindeutig ist – sie werden danach gebeten, eine Adresse zu hinterlegen.
    let user = null;
    if (login.includes('@')) user = await db.one(`${auth.SEEN} WHERE lower(u.email) = lower($1) AND u.role <> 'guest'`, [login]);
    else if (login) {
      const legacy = (await db.query(`${auth.SEEN} WHERE u.email IS NULL AND u.role <> 'guest' AND lower(u.username) = lower($1) LIMIT 2`, [login])).rows;
      if (legacy.length === 1) user = legacy[0];
    }
    // Kennwort-Anmeldung lokaler Konten; sonst das Verzeichnis. Beides antwortet gleich, wenn etwas nicht passt.
    const s = await settings.get();
    const localAllowed = !!user && user.password_hash !== auth.EXTERNAL_HASH && (s.auth.localLogin === 'all' || user.role === 'admin');
    let method = 'local';
    let passed = false;
    if (localAllowed) passed = await auth.verifyPassword(password, user.password_hash, turn);
    else await auth.burnTime(password, turn);
    if (!passed && s.ldap.enabled && password.length <= auth.MAX_PASSWORD) {
      const found = await ldapLogin(req, s, login, password);
      if (found) {
        user = found;
        passed = true;
        method = 'ldap';
      }
    }
    if (!passed) {
      audit.log(req, 'login_failed', user ? { userId: user.id } : { details: { login: login.slice(0, 100) } });
      // Hinweis für alle Eingaben ohne „@“ gleich – verrät also nicht, ob es ein Konto mit diesem Namen gibt
      throw loginFailed(login, s.ldap.enabled);
    }
    // Gastzugänge haben kein Kennwort und melden sich nur über ihren Link an
    if (user.role === 'guest') throw new HttpError(401, 'E-Mail-Adresse oder Kennwort ist falsch.');
    for (const [key] of limits) auth.rateRefund(key);
    auth.rateLimit('login-ok:' + user.id, 300, 60 * 60000); // auch gelungene Anmeldungen hinterlassen Sitzungen und Protokoll
    if (user.status === 'disabled') throw new HttpError(403, 'Dein Konto wurde deaktiviert.');
    if (!user.email_verified_at) throw new HttpError(403, 'Bitte bestätige zuerst deine E-Mail-Adresse über den Link in der Bestätigungsmail.', 'unverified');
    if (user.status === 'pending') throw new HttpError(403, 'Dein Konto wartet noch auf die Freigabe durch einen Administrator.', 'pending');
    if (method === 'local' && auth.needsRehash(user.password_hash)) {
      // Nur, solange noch der geprüfte Hash gilt: Sonst käme nach einem Kennwortwechsel das alte zurück
      auth.hashPassword(password).then((h) => db.query('UPDATE users SET password_hash = $2 WHERE id = $1 AND password_hash = $3', [user.id, h, user.password_hash])).catch(() => {});
    }
    // Sprache der Person merken (für E-Mails, die andere auslösen)
    if (user.locale !== i18n.current()) db.query('UPDATE users SET locale = $2 WHERE id = $1', [user.id, i18n.current()]).catch(() => {});
    // Einladungen an diese Adresse einlösen (z. B. Konto durch Admin angelegt oder Adresse nachgetragen)
    await invites.claim(user).catch((e) => log.error('Einladungen konnten nicht eingelöst werden', { userId: user.id, err: e }));
    const seen = method === 'local' ? auth.seenOf(user) : null;
    if (user.totp_enabled) return json(res, 200, { mfa: true, ticket: auth.createMfaTicket(user.id, method, seen) });
    if (method === 'ldap') await identity.startSession(req, res, user, 'ldap');
    else {
      await auth.createSession(res, req, user.id, { seen });
      audit.log(req, 'login', { userId: user.id });
    }
    json(res, 200, { user: auth.publicUser(user), mfaSetup: adminRights.owesMfa(user, s, method) });
  });

  // Zweiter Schritt: Code aus der Authenticator-App oder Wiederherstellungscode
  r.route('POST', '/api/auth/login/mfa', async (req, res) => {
    const limit = 'mfa-ip:' + limitIp(req);
    auth.rateLimit(limit, 30, 10 * 60000);
    const body = await readSmall(req);
    // Nach einer externen Anmeldung liegt das Ticket in einem Cookie (sso.js), damit es in keiner Adresse und keinem Protokoll steht
    const ticketCookie = auth.guardedName(req, MFA_COOKIE), ticket = String(body.ticket || http.parseCookies(req)[ticketCookie] || '');
    const t = auth.readMfaTicket(ticket);
    const user = await db.one(`${auth.SEEN} WHERE u.id = $1`, [t.userId]);
    if (!user || !user.totp_enabled || user.status !== 'active' || (t.seen && t.seen.stand !== user.password_stand)) throw new HttpError(401, 'Die Anmeldung ist abgelaufen. Bitte melde dich erneut an.', 'mfa_expired');
    // Je Konto: Wer das Kennwort kennt, holt sich beliebig viele Tickets, und Adressen lassen sich wechseln
    const perUser = 'mfa-user:' + user.id;
    auth.rateLimit(perUser, 10, 15 * 60000);
    const code = String(body.code || '').trim();
    let ok = false;
    const counter = totp.verify(user.totp_secret, code, Number(user.totp_last_counter));
    if (counter !== null) {
      // Gleichzeitige Anfragen: nur wer den Zähler wirklich erhöht, gewinnt (kein doppelter Code)
      ok = !!(await db.one('UPDATE users SET totp_last_counter = $2 WHERE id = $1 AND totp_last_counter < $2 RETURNING id', [user.id, counter]));
    } else if (code.replace(/[^a-z0-9]/gi, '').length === 12) {
      const h = auth.hashRecovery(code);
      ok = !!(await db.one('UPDATE users SET recovery_codes = array_remove(recovery_codes, $2) WHERE id = $1 AND $2 = ANY(recovery_codes) RETURNING id', [user.id, h]));
      if (ok) audit.log(req, 'recovery_code_used', { userId: user.id });
    }
    if (!ok) {
      auth.failMfaTicket(ticket);
      audit.log(req, 'login_mfa_failed', { userId: user.id });
      throw new HttpError(401, 'Der Code ist falsch oder abgelaufen.');
    }
    auth.consumeMfaTicket(ticket);
    auth.rateRefund(limit);
    auth.rateRefund(perUser);
    if (t.method === 'local') {
      await auth.createSession(res, req, user.id, { seen: t.seen });
      audit.log(req, 'login', { userId: user.id, details: { mfa: true } });
    } else {
      if (!body.ticket) auth.setCookie(res, req, '', 0, ticketCookie);
      await identity.startSession(req, res, user, t.method, Date.now()); // der Code ist eine eigene Eingabe
    }
    json(res, 200, { user: auth.publicUser(user) });
  });

  r.route('POST', '/api/auth/logout', async (req, res) => {
    const u = await auth.currentUser(req);
    const method = await auth.sessionMethod(req);
    await auth.destroySession(req, res);
    if (u) audit.log(req, 'logout', { userId: u.id });
    json(res, 200, { ok: true, redirect: method === 'oidc' ? await require('./sso').logoutRedirect(req) : null });
  });

  /* ---------------- Profil ---------------- */

  r.route('GET', '/api/auth/me', async (req, res) => {
    const u = await auth.requireUser(req, { guests: true, setup: true });
    const s = await settings.get();
    json(res, 200, { user: auth.publicUser(u), avatar: await profiles.hasAvatar(u.id), recoveryCodesLeft: u.recovery_codes.length, mfaRequired: adminRights.isAdminAccount(u) && s.security.requireMfaAdmins, mfaSetup: await auth.owesMfa(u), mfaForAll: adminRights.owesMfa({ ...u, totp_enabled: false }, s, u.session_method), adminResting: adminRights.isAdminAccount(u) && u.role !== 'admin', canCreateTeam: s.collab.teamCreation !== 'admins' || u.role === 'admin' });
  });

  // Belegter Speicher des eigenen Kontos (für das Profil)
  r.route('GET', '/api/auth/me/storage', async (req, res) => {
    const u = await auth.requireUser(req);
    auth.rateLimit('storage:' + u.id, 60, 10 * 60000);
    json(res, 200, { used: await storage.used(u.id), max: await storage.limit() });
  });

  // Eigenes Profilbild. Andere sehen es nur über ein gemeinsames Board (GET /api/boards/:id/profiles).
  const avatarError = (e) => {
    throw e.status && !(e instanceof HttpError) ? new HttpError(e.status, e.message) : e;
  };
  r.route('GET', '/api/auth/me/avatar', async (req, res) => {
    const u = await auth.requireUser(req);
    const a = await profiles.getAvatar(u.id);
    if (!a) throw new HttpError(404, 'Bild nicht gefunden.');
    http.sendPrivate(req, res, a.data, { 'Content-Type': a.mime, 'Content-Security-Policy': "sandbox; default-src 'none'" }, a.rev);
  });

  r.route('PUT', '/api/auth/me/avatar', async (req, res) => {
    const u = await auth.requireUser(req);
    auth.rateLimit('avatar-set:' + u.id, 20, 10 * 60000);
    const buf = await http.readRaw(req, profiles.MAX_BYTES + 1024);
    json(res, 200, { avatar: await profiles.setAvatar(u.id, buf, req).catch(avatarError) });
  });

  r.route('DELETE', '/api/auth/me/avatar', async (req, res) => {
    const u = await auth.requireUser(req);
    await profiles.removeAvatar(u.id);
    json(res, 200, { ok: true });
  });

  // Eigene Paketauswahl im Formen-Panel. Eigene Route: Beim An- und Abhaken fallen viele kurze Aufrufe an.
  r.route('PUT', '/api/auth/me/shape-packs', async (req, res) => {
    const u = await auth.requireUser(req);
    auth.rateLimit('shape-packs:' + u.id, 200, 10 * 60000);
    const body = await readJson(req);
    const off = settings.cleanShapePacks(body.off);
    await db.query('UPDATE users SET shape_packs_off = $2 WHERE id = $1', [u.id, JSON.stringify(off)]);
    auth.invalidateUser(u.id);
    json(res, 200, { off });
  });

  // Persönliche Voreinstellungen der Werkzeuge. Jede Änderung liefert die ganze Liste.
  r.route('GET', '/api/auth/me/tool-presets', async (req, res) => {
    const u = await auth.requireUser(req);
    json(res, 200, { presets: await toolPresets.list(u.id) });
  });

  r.route('POST', '/api/auth/me/tool-presets', async (req, res) => {
    const u = await auth.requireUser(req);
    auth.rateLimit('tool-presets:' + u.id, 100, 10 * 60000);
    json(res, 201, { presets: await toolPresets.add(u.id, await readJson(req)) });
  });

  r.route('DELETE', '/api/auth/me/tool-presets/:pid', async (req, res, { params }) => {
    const u = await auth.requireUser(req);
    auth.rateLimit('tool-presets:' + u.id, 100, 10 * 60000);
    json(res, 200, { presets: await toolPresets.remove(u.id, params.pid) });
  });

  r.route('PATCH', '/api/auth/me', async (req, res) => {
    const u = await auth.requireUser(req);
    auth.rateLimit('profile:' + u.id, 30, 10 * 60000);
    const body = await readJson(req);
    const displayName = auth.changedName(body, u.display_name);
    const color = /^#[0-9a-f]{6}$/i.test(body.color || '') ? body.color : u.color;
    const notifyEmail = body.notifyEmail !== undefined ? !!body.notifyEmail : u.notify_email !== false;
    const changeMail = Object.hasOwn(MAIL_EVERY, String(body.changeMail)) ? String(body.changeMail) : u.change_mail;
    const notifyTasks = typeof body.notifyTasks === 'boolean' ? body.notifyTasks : u.notify_tasks;
    const dueDays = body.dueDays === null || [0, 1, 3, 7].includes(body.dueDays) ? body.dueDays : u.due_days;
    const feedPresence = typeof body.feedPresence === 'boolean' ? body.feedPresence : u.feed_presence;
    const scheme = ['auto', 'light', 'dark'].includes(body.colorScheme) ? body.colorScheme : null; // null: bleibt, wie es ist
    const bio = body.bio !== undefined ? plainText(body.bio, profiles.MAX_BIO) : u.bio;
    // E-Mail zuerst prüfen, damit bei einem Fehler nichts halb gespeichert ist.
    // Leeres Feld bei Konten ohne Adresse = unverändert. Eine unveränderte Adresse muss die heutigen Regeln für Domains nicht erfüllen.
    const unchanged = String(body.email).length <= 1000 && normalizeEmail(body.email) === (u.email || '').toLowerCase();
    let newEmail = null;
    // Extern verwaltete Konten: Die Adresse kommt aus dem Verzeichnis
    if (body.email !== undefined && u.password_hash !== auth.EXTERNAL_HASH && !unchanged) {
      const s = await settings.get();
      const email = checkEmail(body.email, s.security);
      if (!(await settings.mailConfigured())) throw new HttpError(400, 'Ohne Mailserver kann nur ein Administrator die E-Mail-Adresse ändern.');
      await confirmIdentity(req, u, body.password);
      newEmail = email;
    }
    let row;
    let mailed = false;
    try {
      // Eine offene Änderung endet nur ausdrücklich oder mit ihrem Link: Formulare schicken die bisherige Adresse auch dann mit, wenn niemand sie angefasst hat
      row = await db.one(
        // Konten ohne E-Mail melden sich übergangsweise mit „username“ an – der bleibt dann unverändert
        `UPDATE users SET display_name = $2, username = CASE WHEN email IS NULL THEN username ELSE $2 END, color = $3, notify_email = $4, change_mail = $6, bio = $7, feed_presence = $8, color_scheme = COALESCE($9, color_scheme), notify_tasks = $10, due_days = $11,
                pending_email = CASE WHEN $5::boolean OR NOT EXISTS (SELECT 1 FROM tokens t WHERE t.user_id = users.id AND t.purpose = 'email-change' AND t.expires_at > now()) THEN NULL ELSE pending_email END
          WHERE id = $1 RETURNING *`, [u.id, displayName, color, notifyEmail, body.cancelEmailChange === true && !newEmail, changeMail, bio, feedPresence, scheme, notifyTasks, dueDays]);
      // Geänderte E-Mail-Adresse wird erst nach Bestätigung übernommen
      if (newEmail) {
        const token = await auth.createToken(u.id, 'email-change', 24, newEmail);
        // Gehört die Adresse schon zu einem Konto, sieht die Antwort gleich aus, und die Nachricht dorthin nennt den Grund
        const taken = await db.one('SELECT * FROM users WHERE lower(email) = $1 AND id <> $2', [newEmail, u.id]);
        try {
          if (taken) {
            await mail.send(taken, 'Adresse gehört bereits zu einem Konto', 'Adresse gehört bereits zu einem Konto',
              [`Hallo ${nameOf(taken)},`, 'gerade sollte diese E-Mail-Adresse für ein anderes Konto eingetragen werden. Das geht nicht, weil sie schon zu deinem Konto gehört.', 'Warst du das nicht, kannst du diese E-Mail ignorieren. An deinem Konto ändert sich nichts.']);
          } else await mail.send(newEmail, 'Neue E-Mail-Adresse bestätigen', 'Neue E-Mail-Adresse bestätigen',
            ['Hallo,', 'bitte bestätige, dass diese Adresse künftig für dein Konto verwendet werden soll. Der Link ist 24 Stunden gültig. Öffne ihn dort, wo du angemeldet bist, oder halte dein Kennwort bereit.', 'Falls du das nicht warst, kannst du diese E-Mail ignorieren.'],
            { label: 'Adresse bestätigen', url: `${await baseUrl(req)}/verify?token=${token}` });
        } catch (e) {
          await db.query(`DELETE FROM tokens WHERE user_id = $1 AND purpose = 'email-change'`, [u.id]);
          await db.query('UPDATE users SET pending_email = NULL WHERE id = $1', [u.id]); // auch eine frühere: Ihr Link gilt nicht mehr
          log.error('Bestätigungsmail für neue E-Mail-Adresse fehlgeschlagen', { userId: u.id, err: e });
          throw new HttpError(502, 'Die Bestätigungsmail konnte nicht gesendet werden. Name und Einstellungen sind gespeichert, die E-Mail-Adresse bleibt unverändert.');
        }
        row = await db.one('UPDATE users SET pending_email = $2 WHERE id = $1 RETURNING *', [u.id, newEmail]);
        mailed = true;
        // Die bisherige Adresse erfährt es schon jetzt, nicht erst, wenn es zu spät ist
        if (u.email) mail.sendQuietly(u, 'Änderung deiner E-Mail-Adresse beantragt', 'Änderung der E-Mail-Adresse beantragt',
          [`Hallo ${nameOf(u)},`, 'für dein Konto wurde eine neue E-Mail-Adresse eingetragen. Sie gilt, sobald sie dort bestätigt ist.', 'Warst du das nicht, ändere sofort dein Kennwort: Damit verfällt der Antrag, und andere Geräte werden abgemeldet.']);
      }
    } finally {
      auth.invalidateUser(u.id);
    }
    json(res, 200, { user: auth.publicUser(row), mailed });
  });

  r.route('POST', '/api/auth/password', async (req, res) => {
    const u = await auth.requireUser(req);
    auth.rateLimit('pw:' + u.id, 10, 10 * 60000);
    if (u.password_hash === auth.EXTERNAL_HASH) throw new HttpError(400, 'Dein Kennwort wird beim Anmeldedienst deiner Organisation verwaltet.');
    const body = await readJson(req);
    // Neu lesen: Zwischen zwei Änderungen zugleich gilt die erste, und die zweite prüft gegen das, was dann in der Datenbank steht
    const now = await db.one(`SELECT u.password_hash, ${auth.PASSWORD_STAND('u')} AS stand FROM users u WHERE u.id = $1`, [u.id]), hash = now?.password_hash || '';
    if (!(await auth.verifyPassword(String(body.current || ''), hash))) throw new HttpError(400, 'Das aktuelle Kennwort ist falsch.');
    const pw = await checkPassword(body.password, await passwordRules({ username: u.display_name || u.username, email: u.email }));
    if (await auth.verifyPassword(pw, hash)) throw new HttpError(400, 'Das neue Kennwort muss sich vom bisherigen unterscheiden.');
    const done = await db.query(`UPDATE users u SET password_hash = $2, password_changed_at = now() WHERE u.id = $1 AND ${auth.PASSWORD_STAND('u')} = $3`, [u.id, await auth.hashPassword(pw), now.stand]);
    if (!done.rowCount) throw new HttpError(409, 'Dein Kennwort wurde gerade an anderer Stelle geändert. Bitte versuche es noch einmal.');
    await auth.destroyUserSessions(u.id, req); // andere Geräte abmelden
    audit.log(req, 'password_changed', { userId: u.id });
    if (u.email) mail.sendQuietly(u, 'Dein Kennwort wurde geändert', 'Kennwort geändert',
      [`Hallo ${nameOf(u)},`, 'das Kennwort deines Kontos wurde soeben geändert. Andere Geräte wurden abgemeldet.', 'Warst du das nicht, setze dein Kennwort sofort über „Kennwort vergessen“ zurück und informiere einen Administrator.']);
    json(res, 200, { ok: true });
  });

  r.route('POST', '/api/auth/forgot', async (req, res) => {
    auth.rateLimit('forgot:' + limitIp(req), 5, 15 * 60000);
    const body = await readSmall(req);
    if (!(await settings.mailConfigured())) return json(res, 200, { ok: true, mail: false });
    const base = await baseUrl(req);
    const login = String(body.login || '').trim();
    const user = login && await db.one(`SELECT * FROM users WHERE lower(email) = lower($1) AND status <> 'disabled' AND role <> 'guest'`, [login]);
    // Lokale Kennwörter gibt es nur, wo sie auch gelten
    const local = user && user.password_hash !== auth.EXTERNAL_HASH && ((await settings.get()).auth.localLogin === 'all' || user.role === 'admin');
    if (local) {
      // Ohne zu warten: Die Dauer der Antwort verriete sonst, ob es das Konto gibt
      auth.createToken(user.id, 'reset', 1).then((token) => mail.sendQuietly(user, 'Kennwort zurücksetzen', 'Kennwort zurücksetzen',
        [`Hallo ${nameOf(user)},`, 'für dein Konto wurde ein neues Kennwort angefordert. Der Link ist eine Stunde gültig.', 'Falls du das nicht warst, kannst du diese E-Mail ignorieren.'],
        { label: 'Neues Kennwort festlegen', url: `${base}/reset?token=${token}` })).catch((err) => log.error('Link zum Zurücksetzen nicht erstellt', { userId: user.id, err }));
    }
    // Immer gleiche Antwort, damit nicht erkennbar ist, ob es das Konto gibt
    json(res, 200, { ok: true, mail: true });
  });

  r.route('POST', '/api/auth/reset', async (req, res) => {
    auth.rateLimit('reset:' + limitIp(req), 10, 15 * 60000);
    const body = await readSmall(req);
    const invalid = () => new HttpError(400, 'Der Link ist ungültig oder abgelaufen.');
    const user = await db.one(`SELECT u.* FROM tokens t JOIN users u ON u.id = t.user_id WHERE t.token_hash = $1 AND t.purpose IN ('reset', 'invite') AND t.expires_at > now()`, [auth.sha256(String(body.token || ''))]);
    if (!user) throw invalid();
    if (user.password_hash === auth.EXTERNAL_HASH) throw new HttpError(400, 'Dein Kennwort wird beim Anmeldedienst deiner Organisation verwaltet.');
    // Erst prüfen, dann einlösen: Nach einem Tippfehler gilt der Link weiter, aber nicht länger als vorher
    const pw = await checkPassword(body.password, await passwordRules({ username: user.display_name || user.username, email: user.email }));
    // Auch das Rechnen kann bei Andrang abgelehnt werden
    const hash = await auth.hashPassword(pw, { from: limitIp(req, 3), res });
    const fresh = await db.tx(async (c) => {
      if (!(await auth.consumeToken(body.token, ['reset', 'invite'], c))) throw invalid();
      // Der Link kam per E-Mail – damit ist die Adresse zugleich bestätigt
      return (await c.query('UPDATE users SET password_hash = $2, password_changed_at = now(), email_verified_at = COALESCE(email_verified_at, now()) WHERE id = $1 RETURNING *', [user.id, hash])).rows[0];
    });
    await auth.destroyUserSessions(user.id);
    audit.log(req, 'password_reset', { userId: user.id });
    if (user.email) mail.sendQuietly(user, 'Dein Kennwort wurde geändert', 'Kennwort geändert',
      [`Hallo ${nameOf(user)},`, 'das Kennwort deines Kontos wurde soeben über einen Link neu festgelegt. Alle Geräte wurden abgemeldet.', 'Warst du das nicht, setze dein Kennwort sofort über „Kennwort vergessen“ zurück und informiere einen Administrator.']);
    // Erst jetzt bestätigt: dasselbe wie nach dem Bestätigungslink
    if (fresh && !user.email_verified_at) {
      await invites.claim(fresh).catch((e) => log.error('Einladungen konnten nicht eingelöst werden', { userId: user.id, err: e }));
      if (fresh.status === 'pending') notifyAdminsAboutPending(req, fresh).catch((e) => log.error('Admin-Benachrichtigung fehlgeschlagen', { userId: user.id, err: e }));
    }
    json(res, 200, { ok: true, status: (fresh || user).status });
  });

  /* ---------------- Zwei-Faktor-Anmeldung ---------------- */

  r.route('POST', '/api/auth/2fa/setup', async (req, res) => {
    const u = await auth.requireUser(req, { setup: true });
    if (u.totp_enabled) throw new HttpError(400, 'Die Zwei-Faktor-Anmeldung ist bereits aktiv.');
    // Sonst könnte jemand an einem offenen Gerät einen eigenen zweiten Faktor einrichten und die Person aussperren
    await confirmIdentity(req, u, (await readJson(req)).password);
    const secret = totp.newSecret();
    if (!(await db.query('UPDATE users SET totp_pending = $2 WHERE id = $1 AND NOT totp_enabled', [u.id, secret])).rowCount) throw new HttpError(400, 'Die Zwei-Faktor-Anmeldung ist bereits aktiv.');
    auth.invalidateUser(u.id);
    const s = await settings.get();
    const url = totp.otpauthUrl(secret, u.email || u.display_name || u.username, s.general.siteName || 'vibeboard');
    json(res, 200, { secret, otpauth: url, qr: uqr.renderSVG(url, { border: 2 }) });
  });

  r.route('POST', '/api/auth/2fa/enable', async (req, res) => {
    const u = await auth.requireUser(req, { setup: true });
    auth.rateLimit('mfa-setup:' + u.id, 10, 10 * 60000);
    const body = await readJson(req);
    const fresh = await db.one('SELECT totp_pending FROM users WHERE id = $1', [u.id]);
    if (!fresh || !fresh.totp_pending) throw new HttpError(400, 'Bitte starte die Einrichtung erneut.');
    const counter = totp.verify(fresh.totp_pending, body.code);
    if (counter === null) throw new HttpError(400, 'Der Code ist falsch. Prüfe, ob die Uhrzeit auf deinem Gerät stimmt.');
    const codes = totp.recoveryCodes();
    // Gebunden an das geprüfte Geheimnis: Eine zweite, gleichzeitige Anfrage fände keines mehr vor und ließe das Konto ohne zurück
    const on = await db.query(
      `UPDATE users SET totp_secret = totp_pending, totp_pending = NULL, totp_enabled = true, totp_last_counter = $2, recovery_codes = $3 WHERE id = $1 AND totp_pending = $4 AND NOT totp_enabled`,
      [u.id, counter, codes.map(auth.hashRecovery), fresh.totp_pending]);
    if (!on.rowCount) throw new HttpError(409, 'Die Einrichtung wurde gerade schon abgeschlossen oder neu begonnen. Bitte lade die Seite neu.');
    auth.invalidateUser(u.id);
    audit.log(req, 'mfa_enabled', { userId: u.id });
    if (u.email) mail.sendQuietly(u, 'Zwei-Faktor-Anmeldung aktiviert', 'Zwei-Faktor-Anmeldung aktiviert',
      [`Hallo ${nameOf(u)},`, 'für dein Konto ist jetzt die Zwei-Faktor-Anmeldung aktiv.', 'Warst du das nicht, wende dich bitte sofort an einen Administrator.']);
    json(res, 200, { recoveryCodes: codes });
  });

  r.route('POST', '/api/auth/2fa/disable', async (req, res) => {
    const u = await auth.requireUser(req);
    auth.rateLimit('mfa-setup:' + u.id, 10, 10 * 60000);
    const body = await readJson(req);
    if (!(await auth.verifyPassword(String(body.password || ''), u.password_hash))) throw new HttpError(400, 'Das Kennwort ist falsch.');
    await db.query(`UPDATE users SET totp_enabled = false, totp_secret = NULL, totp_pending = NULL, recovery_codes = '{}' WHERE id = $1`, [u.id]);
    auth.invalidateUser(u.id);
    const { security } = await settings.get();
    // Vorrechte ruhen, oder ohne zweiten Faktor geht gar nichts mehr: neu verbinden
    if ((security.requireMfaAdmins && adminRights.isAdminAccount(u)) || security.requireMfaAll) boards.kickUser(null, u.id);
    audit.log(req, 'mfa_disabled', { userId: u.id });
    if (u.email) mail.sendQuietly(u, 'Zwei-Faktor-Anmeldung deaktiviert', 'Zwei-Faktor-Anmeldung deaktiviert',
      [`Hallo ${nameOf(u)},`, 'die Zwei-Faktor-Anmeldung deines Kontos wurde ausgeschaltet.', 'Warst du das nicht, ändere sofort dein Kennwort und informiere einen Administrator.']);
    json(res, 200, { ok: true });
  });

  r.route('POST', '/api/auth/2fa/recovery-codes', async (req, res) => {
    const u = await auth.requireUser(req);
    auth.rateLimit('mfa-setup:' + u.id, 10, 10 * 60000);
    const body = await readJson(req);
    if (!u.totp_enabled) throw new HttpError(400, 'Die Zwei-Faktor-Anmeldung ist nicht aktiv.');
    if (!(await auth.verifyPassword(String(body.password || ''), u.password_hash))) throw new HttpError(400, 'Das Kennwort ist falsch.');
    const codes = totp.recoveryCodes();
    await db.query('UPDATE users SET recovery_codes = $2 WHERE id = $1', [u.id, codes.map(auth.hashRecovery)]);
    auth.invalidateUser(u.id);
    audit.log(req, 'recovery_codes_renewed', { userId: u.id });
    if (u.email) mail.sendQuietly(u, 'Neue Wiederherstellungscodes erzeugt', 'Neue Wiederherstellungscodes erzeugt',
      [`Hallo ${nameOf(u)},`, 'für dein Konto wurden neue Wiederherstellungscodes erzeugt. Die bisherigen gelten nicht mehr.', 'Warst du das nicht, ändere sofort dein Kennwort und informiere einen Administrator.']);
    json(res, 200, { recoveryCodes: codes });
  });

  /* ---------------- Sitzungen ---------------- */

  r.route('GET', '/api/auth/sessions', async (req, res) => {
    const u = await auth.requireUser(req);
    json(res, 200, await auth.listSessions(u.id, req));
  });

  r.route('DELETE', '/api/auth/sessions/:sid', async (req, res, { params }) => {
    const u = await auth.requireUser(req);
    await auth.revokeSession(u.id, params.sid);
    audit.log(req, 'sessions_revoked', { userId: u.id, details: { session: params.sid } });
    json(res, 200, { ok: true });
  });

  r.route('POST', '/api/auth/sessions/revoke-others', async (req, res) => {
    const u = await auth.requireUser(req);
    await auth.destroyUserSessions(u.id, req, { keepTokens: true });
    audit.log(req, 'sessions_revoked', { userId: u.id, details: { others: true } });
    json(res, 200, { ok: true });
  });
}

module.exports = { register, MFA_COOKIE, baseUrl, sendVerification, passwordRules, notifyAdminsAboutPending };
