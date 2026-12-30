'use strict';
// Administration: Übersicht, Einstellungen, Mailserver, Benutzerverwaltung, Boards, Sicherheitsprotokoll
const crypto = require('crypto');
const db = require('../db');
const { byName } = require('../collate');
const metrics = require('../metrics');
const log = require('../log');
const auth = require('../auth');
const boards = require('../boards');
const settings = require('../settings');
const adminRights = require('../admin-rights');
const trackers = require('../trackers');
const mail = require('../mail');
const audit = require('../audit');
const auditSearch = require('../audit-search');
const tokens = require('../api-tokens');
const { checkPassword } = require('../password');
const { normalizeEmail, DISPOSABLE_COUNT } = require('../email');
const { baseUrl, sendVerification, passwordRules } = require('./auth');
const { HttpError, MAX_BODY, readJson, json, clientIp, trustInfo } = require('../http');
const { tr } = require('../i18n');
const scanner = require('../virusscan');
const versions = require('../version');
const teamJoin = require('../team-join');
const teams = require('../teams');
const workspaces = require('../workspaces');
const { ofTeams } = require('../workspace-access');
const boardClasses = require('../board-classes');
const legalHold = require('../legal-hold');
const tidyUp = require('../tidy-up');
const boardCleanup = require('../board-cleanup');
const credentials = require('../credentials');
const pkg = require('../../package.json');

const EMAIL_RE = /^[^\s@<>()[\]\\,;:"]+@[a-z0-9-]+(\.[a-z0-9-]+)+$/;

// Zählt andere aktive Admins; innerhalb einer Transaktion mit Tabellensperre aufrufen,
// damit zwei gleichzeitige Änderungen nicht beide den „letzten“ Admin entfernen
async function adminCount(c, exceptId) {
  return Number((await c.query(`SELECT count(*) AS n FROM users WHERE role = 'admin' AND status = 'active' AND id <> $1`, [exceptId || 0])).rows[0].n);
}

function checkUid(uid) {
  if (!/^\d{1,18}$/.test(String(uid))) throw new HttpError(404, 'Benutzer nicht gefunden.');
}

const nameOf = (u) => u.display_name || u.username;

function adminUser(u) {
  return {
    ...auth.publicUser(u),
    boardCount: u.board_count ?? 0,
    sessionCount: u.session_count ?? 0,
    recoveryCodesLeft: (u.recovery_codes || []).length,
    providers: u.providers || [],
    externalLinkOk: !!u.external_link_ok,
    disabledBy: u.disabled_by || null,
  };
}

// Sobald externe Methoden aktiv sind, bleibt immer ein lokales Admin-Konto als Notzugang
async function assertNotLastLocalAdmin(c, user) {
  if (user.role !== 'admin' || user.status !== 'active' || user.password_hash === auth.EXTERNAL_HASH || !(await settings.ssoConfigured())) return;
  const r = (await c.query(`SELECT count(*)::int AS n FROM users WHERE role = 'admin' AND status = 'active' AND password_hash <> $1 AND id <> $2`, [auth.EXTERNAL_HASH, user.id])).rows[0];
  if (!r.n) throw new HttpError(400, 'Es muss ein aktives Administrator-Konto mit lokalem Kennwort geben (Notzugang).');
}

// Lokale Anmeldung nur für Admins setzt voraus: Es gibt einen anderen Weg für alle und einen Notzugang
async function assertLocalAdminRemains(c, external) {
  if (!external) throw new Error('Schalte zuerst eine externe Anmeldemethode ein.');
  const r = (await c.query(`SELECT count(*)::int AS n FROM users WHERE role = 'admin' AND status = 'active' AND password_hash <> $1`, [auth.EXTERNAL_HASH])).rows[0];
  if (!r.n) throw new Error('Es muss ein aktives Administrator-Konto mit lokalem Kennwort geben (Notzugang).');
}

async function sendInvite(req, user) {
  const token = await auth.createToken(user.id, 'invite', 72);
  const s = await settings.get();
  await mail.send(user, `Dein Zugang zu ${s.general.siteName}`, 'Willkommen!',
    [`Hallo ${nameOf(user)},`, `für dich wurde ein Konto angelegt. Du meldest dich mit deiner E-Mail-Adresse ${user.email} an.`, 'Lege über den folgenden Link dein Kennwort fest. Der Link ist 72 Stunden gültig.'],
    { label: 'Kennwort festlegen', url: `${await baseUrl(req)}/reset?token=${token}` });
}

// Hinweis, wenn im Protokoll vermutlich nicht die echten Adressen der Nutzenden landen
function networkHint(req) {
  const ip = clientIp(req);
  const trust = trustInfo();
  const forwarded = !!req.headers['x-forwarded-for'];
  let hint = null;
  if (trust === '0' && forwarded) hint = 'proxy';
  // Docker-Gateway (z. B. 172.20.0.1): Verbindung kam über docker-proxy oder einen Proxy auf dem Host
  else if (trust === '0' && /^(172\.(1[6-9]|2\d|3[01])|10|192\.168)\.\d+\.\d+$/.test(ip) && ip.endsWith('.1')) hint = 'gateway';
  return { ip, trust, hint };
}

/* ---------------- Einstellungen speichern ---------------- */

// Geheimnisse: Ein leeres Feld behält das bisherige, geleert wird ausdrücklich. [Bereich]: [Feld, Angabe zum Leeren]
const SECRET_FIELDS = { oidc: ['clientSecret', 'clearSecret'], ldap: ['bindPassword', 'clearPassword'], images: ['pixabayKey', 'clearKey'], ai: ['aiKey', 'clearKey'], smtp: ['pass', 'clearPassword'] };
const SECTIONS = ['general', 'security', 'collab', 'legal', 'oidc', 'ldap', 'kerberos', 'saml', 'images', 'ai', 'design', 'branding', 'api', 'scim', 'auth', 'logging', 'smtp', 'cleanup'];

function settingsPatches(body) {
  const out = {};
  for (const k of SECTIONS) {
    if (!body[k] || typeof body[k] !== 'object') continue;
    const patch = { ...body[k] }, [field, clear] = SECRET_FIELDS[k] || [];
    if (field && !patch[field]) delete patch[field];
    if (field && patch[clear]) patch[field] = '';
    out[k] = k === 'api' || k === 'scim' ? { enabled: !!patch.enabled } : patch;
  }
  return out;
}

const idleLimits = (before, next) => [before, next].map((x) => auth.idleLimit({ role: 'user' }, x.security));
// Die Regel wird eingeschaltet oder auf Gäste ausgeweitet
const idleWider = (before, next) => (next.security.idleMinutes > 0 && !(before.security.idleMinutes > 0)) || (next.security.idleGuests && !before.security.idleGuests);

// In der Transaktion, gegen den Stand, der danach gilt: Scheitert etwas, bleibt alles beim Alten
async function checkSettings(admin, patches, next, before, c) {
  // Niemand darf ausgesperrt werden, auch nicht beim Abschalten einer Methode
  if (next.auth.localLogin === 'admins') await assertLocalAdminRemains(c, ['oidc', 'ldap', 'kerberos', 'saml'].some((k) => next[k].enabled));
  // Ohne Verzeichnis ist die E-Mail-Domain die Zusicherung, dass Kurzname@Domain wirklich das Postfach der Person ist
  if (next.kerberos.enabled && !next.ldap.enabled && !next.kerberos.emailDomain) throw new Error('Kerberos ohne LDAP braucht die E-Mail-Domain.');
  if (patches.auth?.autoSso && !next[next.auth.autoSso]?.enabled) throw new Error('Die automatische Weiterleitung braucht eine eingeschaltete Anmeldemethode.');
  if (patches.collab && next.collab.cloudFiles && !before.collab.cloudFiles && require('../cloud-files').keyState() !== 'ready') throw new Error('Für Dateien aus Nextcloud und WebDAV fehlt auf dem Server ein Schlüssel (CREDENTIALS_KEY, mindestens 32 Zeichen).');
  // Jede andere Regel beginnt von vorn: Angekündigt war nur, was nach der bisherigen geschehen wäre
  if (patches.cleanup && !boardCleanup.sameRule(before.cleanup, next.cleanup)) await c.query('DELETE FROM board_cleanup');
  if (patches.security) {
    // Sich nicht selbst aus der Administration aussperren
    if (patches.security.requireMfaAdmins && !before.security.requireMfaAdmins && !admin.totp_enabled) throw new Error('Richte zuerst für dein eigenes Konto die Zwei-Faktor-Anmeldung ein.');
    if (!before.security.requireMfaAll && adminRights.owesMfa(admin, next, admin.session_method)) throw new Error('Richte zuerst für dein eigenes Konto die Zwei-Faktor-Anmeldung ein.');
    const [was, will] = idleLimits(before, next);
    if (idleWider(before, next)) await auth.restartIdle(c);
    else if (will && will < was) await auth.shortenIdle(was, will, c);
  }
}

// Was aus geänderten Einstellungen folgt. Gespeichert ist schon: Scheitert ein Schritt, laufen die übrigen trotzdem, und die Antwort nennt es.
// Was abschaltet, richtet sich nach dem geltenden Stand, nicht nach der Änderung: Noch einmal speichern holt Gescheitertes nach, sonst trifft es nichts mehr.
async function afterSettings(req, admin, patches, { before, next }) {
  let failed = 0;
  const step = async (name, fn) => {
    try {
      await fn();
    } catch (err) {
      failed++;
      log.error('Folge geänderter Einstellungen nicht ausgeführt', { step: name, err });
    }
  };
  if (patches.security) {
    auth.forgetSessions();
    const [was, will] = idleLimits(before, next);
    // Wessen Vorrechte jetzt ruhen, der verbindet sich mit der geltenden Rolle neu
    if (next.security.requireMfaAdmins) await step('mfa', async () => {
      for (const id of await adminRights.resting()) await boards.kickOutdated(id);
    });
    // Wer den zweiten Faktor noch nicht hat, verliert offene Verbindungen und landet beim Einrichten
    if (next.security.requireMfaAll) await step('mfaAll', async () => {
      const ids = new Set(await adminRights.owing());
      boards.kickSessions((c) => ids.has(String(c.uid)), 'access');
    });
    // Offene Boards fragen sonst nichts ab und erführen von der Frist erst mit der Abmeldung
    if (idleWider(before, next) || was !== will) boards.tellAll({ type: 'idleRule' });
  }
  if (patches.collab) {
    const now = next.collab;
    if (!now.cloudFiles) await step('cloudFiles', () => require('../cloud-files').forgetAll());
    // Gastzugang abgeschaltet: alle Gastlinks sperren und laufende Gastsitzungen sofort beenden
    if (!now.guestLinks) await step('guestLinks', () => require('../guests').revokeAll());
    else if (!now.guestContributions) await step('guestContributions', () => require('../guests').revokeContributors());
    if (!now.boardEmbeds) await step('boardEmbeds', () => require('../embeds').revokeAll());
    await step('displays', () => require('../displays').enforce());
    if (!now.teamLinks) await step('teamLinks', () => require('../team-join').revokeAll());
    if (!now.templateLinks) await step('templateLinks', () => require('../template-links').revokeAll());
    // Strengere Vorgaben für Link-Freigaben gelten sofort auch für bestehende
    await step('linkPolicy', () => require('../link-policy').enforce(req, admin.id));
  }
  if (patches.auth && (before.auth.localLogin !== next.auth.localLogin || next.auth.localLogin !== 'all')) await step('localLogin', () => tokens.capLocal({ sessions: true }));
  if (patches.cleanup && !boardCleanup.sameRule(before.cleanup, next.cleanup)) audit.log(req, 'cleanup_rule', { actorId: admin.id, details: { before: boardCleanup.ruleText(before.cleanup), after: boardCleanup.ruleText(next.cleanup) } });
  if (patches.logging) {
    const prev = log.getLevel(), target = next.logging.level || log.envLevel;
    // Die Änderung selbst soll im Protokoll stehen – auch wenn die neue Stufe sparsamer ist
    const note = () => log.child('admin').info('Protokollstufe geändert', { from: prev, to: target, userId: admin.id });
    if (log.LEVELS.indexOf(target) > log.LEVELS.indexOf(prev)) note();
    log.setLevel(next.logging.level);
    if (log.LEVELS.indexOf(target) <= log.LEVELS.indexOf(prev)) note();
  }
  return failed === 0;
}

// Seite einer langen Liste: { q (für ILIKE entschärft), limit, offset }
function pageOf(admin, url) {
  auth.rateLimit('admin-list:' + admin.id, 300, 60000);
  const n = (key, max, fallback) => {
    const v = url.searchParams.get(key) || '';
    return /^\d{1,9}$/.test(v) ? Math.min(max, Number(v)) : fallback;
  };
  return { q: String(url.searchParams.get('q') || '').trim().slice(0, 100).replace(/[%_\\]/g, '\\$&'), limit: Math.max(1, n('limit', 200, 100)), offset: n('offset', 1e9, 0) };
}

const USER_FILTERS = {
  pending: `u.status = 'pending'`, disabled: `u.status = 'disabled'`, active: `u.status = 'active'`, unverified: 'u.email_verified_at IS NULL', admin: `u.role = 'admin'`, nomfa: 'NOT u.totp_enabled', owes: adminRights.owes('u'),
};

// Zahlen, für die die Datenbank ganze Tabellen durchgeht: höchstens einmal je Minute, und nie mehrfach zugleich
const COUNTS_MS = 60000;
let counts = null;
function bigCounts() {
  if (counts && Date.now() - counts.at < COUNTS_MS) return counts.found;
  const mine = (counts = { at: Date.now(), found: null });
  mine.found = db.one(`SELECT (SELECT count(*)::int FROM elements) AS elements,
      (SELECT count(*)::int FROM audit_log WHERE event IN ('login_failed', 'login_mfa_failed') AND at > now() - interval '24 hours') AS failed24h,
      (SELECT count(*)::int FROM audit_log WHERE event = 'upload_blocked' AND at > now() - interval '30 days') AS blocked30d,
      (SELECT count(*)::int FROM audit_log WHERE event = 'upload_unscanned' AND at > now() - interval '30 days') AS unscanned30d,
      pg_database_size(current_database())::bigint AS db_size`);
  mine.found.catch(() => counts === mine && (counts = null));
  return mine.found;
}

function register(r) {
  r.route('GET', '/api/admin/overview', async (req, res) => {
    await auth.requireAdmin(req);
    const users = (await db.query(`SELECT status, count(*)::int AS n FROM users WHERE role <> 'guest' GROUP BY status`)).rows;
    const stats = { ...(await bigCounts()), ...(await db.one(`SELECT
      (SELECT count(*)::int FROM boards) AS boards,
      (SELECT count(*)::int FROM sessions s WHERE ${auth.SESSION_LIVE}) AS sessions,
      (SELECT count(*)::int FROM users WHERE email_verified_at IS NULL) AS unverified,
      (SELECT count(*)::int FROM users WHERE role = 'guest') AS guests,
      (SELECT count(*)::int FROM users WHERE role <> 'guest' AND email IS NULL) AS without_email,
      (SELECT count(*)::int FROM teams) AS teams,
      (SELECT count(*)::int FROM users WHERE totp_enabled) AS mfa,
      version() AS pg_version`)) };
    const s = await settings.get();
    json(res, 200, {
      version: pkg.version,
      users: Object.fromEntries(users.map((u) => [u.status, u.n])),
      unverified: stats.unverified,
      mfaUsers: stats.mfa,
      guests: stats.guests,
      withoutEmail: stats.without_email,
      network: networkHint(req),
      teams: stats.teams,
      failedLogins24h: stats.failed24h,
      boards: stats.boards,
      elements: stats.elements,
      sessions: stats.sessions,
      dbSize: Number(stats.db_size),
      pgVersion: String(stats.pg_version).split(' ').slice(0, 2).join(' '),
      online: boards.totalOnline(),
      activeBoards: boards.rooms.size,
      mailConfigured: await settings.mailConfigured(),
      baseUrl: s.general.baseUrl || process.env.PUBLIC_URL || '',
      samlEmailsAssumed: s.saml.enabled && !!s.saml.assumed,
      openReleases: Number((await db.one(`SELECT count(*) AS n FROM users u WHERE role = 'user' AND external_link_ok AND EXISTS (SELECT 1 FROM user_identities i WHERE i.user_id = u.id)`)).n),
      silentProviders: require('./sso').silentProviders().filter((k) => s[k].enabled),
      disposableDomains: DISPOSABLE_COUNT,
      uptime: Math.round(process.uptime()),
      virusScanner: await scanner.status(),
      uploadsBlocked30d: stats.blocked30d,
      uploadsUnscanned30d: stats.unscanned30d,
      requireVirusScan: s.security.requireVirusScan,
      versionHistory: await versions.history(5),
      credentials: await credentials.status(),
      legalHolds: await legalHold.usage(),
    });
  });

  // Systemmetriken (für die laufende Aktualisierung der Übersicht)
  r.route('GET', '/api/admin/metrics', async (req, res) => {
    await auth.requireAdmin(req);
    const dbStats = await db.one(`SELECT
      (SELECT count(*)::int FROM pg_stat_activity WHERE datname = current_database()) AS connections,
      (SELECT round(100.0 * sum(blks_hit) / NULLIF(sum(blks_hit) + sum(blks_read), 0), 1) FROM pg_stat_database WHERE datname = current_database()) AS cache_hit`);
    json(res, 200, {
      ...metrics.snapshot(),
      db: { connections: dbStats.connections, poolSize: Number(process.env.DB_POOL_SIZE) || 10, cacheHit: dbStats.cache_hit == null ? null : Number(dbStats.cache_hit) },
      realtime: { online: boards.totalOnline(), activeBoards: boards.rooms.size, boardsInMemory: boards.cache.size },
    });
  });

  /* ---------------- Einstellungen & Mail ---------------- */

  r.route('GET', '/api/admin/settings', async (req, res) => {
    await auth.requireAdmin(req);
    json(res, 200, { ...(await settings.forAdmin()), virusScanner: await scanner.status(), logInfo: { current: log.getLevel(), envLevel: log.envLevel, format: log.format } });
  });

  r.route('PUT', '/api/admin/settings', async (req, res) => {
    const admin = await auth.requireAdmin(req);
    const body = await readJson(req, MAX_BODY); // Design mit Bildern, Rechtstexte
    const patches = settingsPatches(body);
    let saved;
    try {
      if (patches.branding) await require('../branding').checkLogo(req, admin, patches.branding);
      if (patches.collab) await require('../embeds').wake();
      saved = await settings.updateAll(patches, { known: body.stands && typeof body.stands === 'object' ? body.stands : {}, check: (next, before, c) => checkSettings(admin, patches, next, before, c) });
    } catch (e) {
      if (e.status || e.code) throw e; // eigene Meldung oder Fehler der Datenbank
      throw new HttpError(400, e.message);
    }
    audit.log(req, 'admin_settings', { actorId: admin.id, details: { sections: Object.keys(patches) } });
    const done = await afterSettings(req, admin, patches, saved), now = await settings.forAdmin();
    if (done) return json(res, 200, now);
    // Mit dem neuen Stand, sonst gälte das offene Formular beim nächsten Speichern als veraltet
    json(res, 424, { error: tr('Die Einstellungen sind gespeichert, aber nicht alles, was daraus folgt, ließ sich ausführen. Speichere noch einmal, um es zu wiederholen. Einzelheiten stehen im Protokoll des Servers.'), code: 'settings_partly', stands: now.stands });
  });

  // Verbindungstest der KI-Funktionen: eine kurze Anfrage mit den gespeicherten Angaben, ohne Boardinhalt. Geht auch vor dem Einschalten.
  r.route('POST', '/api/admin/ai/test', async (req, res) => {
    const admin = await auth.requireAdmin(req);
    auth.rateLimit('ai-test:' + admin.id, 20, 10 * 60000);
    json(res, 200, await require('../ai').test(res));
  });

  // Prüft die gespeicherten Einstellungen; Fehlertexte sind für die Administration bestimmt
  r.route('POST', '/api/admin/auth/test', async (req, res) => {
    await auth.requireAdmin(req);
    const body = await readJson(req);
    const s = await settings.get();
    let steps;
    try {
      if (body.provider === 'oidc') steps = await require('../oidc').test(s.oidc);
      else if (body.provider === 'ldap') steps = await require('../ldap').test(s.ldap, String(body.login || '').slice(0, 200));
      else if (body.provider === 'saml') steps = await require('../saml').test(s.saml, await baseUrl(req));
      else if (body.provider === 'kerberos') steps = await require('../kerberos').test(s.kerberos, await baseUrl(req));
      else throw new HttpError(400, 'Unbekannte Anmeldemethode.');
    } catch (e) {
      if (e.status && e.status !== 400) throw e;
      steps = [{ ok: false, text: 'Fehlgeschlagen', details: { error: String(e.message).slice(0, 300) } }];
    }
    json(res, 200, { steps });
  });

  /* ---------------- Teams per E-Mail-Domain ---------------- */

  r.route('GET', '/api/admin/team-domains', async (req, res) => {
    await auth.requireAdmin(req);
    json(res, 200, await teamJoin.listDomains());
  });

  r.route('POST', '/api/admin/team-domains', async (req, res) => {
    const admin = await auth.requireAdmin(req);
    const body = await readJson(req);
    const domain = await teamJoin.addDomain(admin, body);
    audit.log(req, 'team_domain_added', { actorId: admin.id, details: { team: String(body.teamId), domain } });
    json(res, 201, await teamJoin.listDomains());
  });

  r.route('DELETE', '/api/admin/team-domains/:tid/:domain', async (req, res, { params }) => {
    const admin = await auth.requireAdmin(req);
    const domain = await teamJoin.removeDomain(params.tid, params.domain);
    audit.log(req, 'team_domain_removed', { actorId: admin.id, details: { team: params.tid, domain } });
    json(res, 200, await teamJoin.listDomains());
  });

  // SCIM-Token: wird nur einmal angezeigt, gespeichert bleibt der Hash
  r.route('POST', '/api/admin/scim/token', async (req, res) => {
    const admin = await auth.requireAdmin(req);
    const token = crypto.randomBytes(32).toString('base64url');
    await settings.update('scim', { tokenHash: auth.sha256(token) });
    audit.log(req, 'scim_token_created', { actorId: admin.id });
    json(res, 200, { token, url: `${await baseUrl(req)}/scim/v2` });
  });

  /* ---------------- Jira und Azure DevOps ---------------- */

  r.route('GET', '/api/admin/trackers', async (req, res) => {
    await auth.requireAdmin(req);
    json(res, 200, { connections: await trackers.connections(), links: await trackers.links() });
  });

  // Verknüpfte Boards: freigeben, was vor 4.28.1 ohne Administration entstand, und lösen
  r.route('POST', '/api/admin/tracker-links/:id/approve', async (req, res, { params }) => {
    const admin = await auth.requireAdmin(req);
    await trackers.approve(params.id);
    audit.log(req, 'tracker_linked', { userId: admin.id, details: { board: params.id } });
    json(res, 200, { ok: true });
  });

  r.route('DELETE', '/api/admin/tracker-links/:id', async (req, res, { params }) => {
    const admin = await auth.requireAdmin(req);
    await trackers.unlink(params.id);
    audit.log(req, 'tracker_unlinked', { userId: admin.id, details: { board: params.id } });
    json(res, 200, { ok: true });
  });

  r.route('POST', '/api/admin/trackers', async (req, res) => {
    const admin = await auth.requireAdmin(req);
    const id = await trackers.createConnection(admin, await readJson(req));
    audit.log(req, 'tracker_connection_created', { actorId: admin.id });
    json(res, 201, { id });
  });

  // Neues Token für eine bestehende Verbindung. Die Adresse bleibt: Verbundene Boards sollen nicht unbemerkt bei einem anderen Dienst landen
  r.route('PUT', '/api/admin/trackers/:tid/token', async (req, res, { params }) => {
    const admin = await auth.requireAdmin(req);
    const { name } = await trackers.replaceToken(params.tid, await readJson(req, 16 * 1024));
    audit.log(req, 'tracker_token_replaced', { actorId: admin.id, details: { name } });
    json(res, 200, { ok: true });
  });

  r.route('DELETE', '/api/admin/trackers/:tid', async (req, res, { params }) => {
    const admin = await auth.requireAdmin(req);
    await trackers.removeConnection(params.tid);
    audit.log(req, 'tracker_connection_removed', { actorId: admin.id });
    json(res, 200, { ok: true });
  });

  r.route('POST', '/api/admin/trackers/:tid/test', async (req, res, { params }) => {
    await auth.requireAdmin(req);
    json(res, 200, await trackers.testConnection(params.tid));
  });

  r.route('POST', '/api/admin/test-mail', async (req, res) => {
    const admin = await auth.requireAdmin(req);
    auth.rateLimit('testmail:' + admin.id, 10, 10 * 60000);
    const body = await readJson(req);
    const stored = (await settings.get()).smtp;
    // Ungespeicherte Werte aus dem Formular testen, Passwort ggf. aus der Datenbank
    const smtp = { ...stored, ...(body.smtp || {}) };
    smtp.port = Number(smtp.port) || 587;
    if (!body.smtp?.pass) {
      // Das gespeicherte Kennwort nur an denselben Server mit demselben Benutzer und gleich gut geschützt schicken
      if (stored.pass && !settings.sameMailServer(smtp, stored)) throw new HttpError(400, 'Server, Benutzer oder Verschlüsselung wurden geändert – bitte das Kennwort für den Test erneut eingeben.');
      smtp.pass = stored.pass;
    }
    const to = normalizeEmail(body.to || admin.email);
    if (!EMAIL_RE.test(to)) throw new HttpError(400, 'Bitte eine gültige Empfängeradresse angeben.');
    try {
      const id = await mail.send(to, 'Testnachricht', 'Der Mailversand funktioniert 🎉',
        ['Diese Testnachricht wurde aus der Administration verschickt.', `Server: ${smtp.host}:${smtp.port} (${smtp.security})`], null, smtp);
      json(res, 200, { ok: true, messageId: id });
    } catch (e) {
      throw new HttpError(424, `Versand fehlgeschlagen: ${tr(e.message)}`); // Bei 502 ersetzen manche Proxys den Grund
    }
  });

  /* ---------------- Benutzerverwaltung ---------------- */

  // Seitenweise mit Suche: Bei Tausenden Konten wären Abfrage, Antwort und Tabelle sonst sehr groß
  r.route('GET', '/api/admin/users', async (req, res, { url }) => {
    const { q, limit, offset } = pageOf(await auth.requireAdmin(req), url), f = url.searchParams.get('filter') || '';
    const where = `u.role <> 'guest' AND ($1 = '' OR concat_ws(' ', u.display_name, u.username, u.email) ILIKE '%' || $1 || '%')${Object.hasOwn(USER_FILTERS, f) ? ` AND ${USER_FILTERS[f]}` : ''}`;
    const rows = (await db.query(
      `SELECT u.*,
              (SELECT count(*)::int FROM boards b WHERE b.owner_id = u.id) AS board_count,
              (SELECT count(*)::int FROM sessions s WHERE s.user_id = u.id AND ${auth.SESSION_LIVE}) AS session_count,
              ARRAY(SELECT DISTINCT i.provider FROM user_identities i WHERE i.user_id = u.id ORDER BY i.provider) AS providers
         FROM (SELECT u.*, row_number() OVER (ORDER BY (u.status = 'pending') DESC, ${byName('COALESCE(u.display_name, u.username)')}, u.id) AS place FROM users u
                WHERE ${where} ORDER BY place LIMIT $2 OFFSET $3) u
        ORDER BY u.place`, [q, limit, offset])).rows;
    const { total } = await db.one(`SELECT count(*)::int AS total FROM users u WHERE ${where}`, [q]);
    json(res, 200, { items: rows.map(adminUser), total });
  });

  // Neues Konto: entweder mit Kennwort oder per Einladungslink (Kennwort legt die Person selbst fest)
  r.route('POST', '/api/admin/users', async (req, res) => {
    const admin = await auth.requireAdmin(req);
    const body = await readJson(req);
    const name = auth.validateName(body.name ?? body.displayName ?? body.username);
    // Angemeldet wird mit der E-Mail-Adresse – sie ist daher Pflicht
    const email = body.email ? normalizeEmail(body.email) : null;
    if (!email || !EMAIL_RE.test(email)) throw new HttpError(400, 'Bitte gib eine gültige E-Mail-Adresse an – mit ihr meldet sich die Person an.');
    const invite = !body.password;
    if (invite && !(await settings.mailConfigured())) throw new HttpError(400, 'Für eine Einladung muss der Mailserver eingerichtet sein – oder lege ein Kennwort fest.');
    const pw = invite ? crypto.randomBytes(32).toString('base64url') : await checkPassword(body.password, await passwordRules({ username: name, email }));
    const role = body.role === 'admin' ? 'admin' : 'user';
    let row;
    try {
      row = await db.one(
        `INSERT INTO users (username, email, display_name, password_hash, role, status, color, email_verified_at, password_changed_at)
         VALUES ($1, $2, $1, $3, $4, 'active', $5, now(), now()) RETURNING *`,
        [name, email, await auth.hashPassword(pw), role, auth.randomColor()]);
    } catch (e) {
      if (e.code === '23505') throw new HttpError(409, 'Diese E-Mail-Adresse wird bereits verwendet.');
      throw e;
    }
    audit.log(req, 'admin_user_created', { userId: row.id, actorId: admin.id, details: { role, invite } });
    let inviteError = null;
    if (invite) await sendInvite(req, row).catch((e) => (inviteError = e.message));
    json(res, 201, { ...adminUser(row), invited: invite && !inviteError, inviteError });
  });

  r.route('PATCH', '/api/admin/users/:uid', async (req, res, { params }) => {
    const admin = await auth.requireAdmin(req);
    checkUid(params.uid);
    const body = await readJson(req);
    const existing = await db.one('SELECT * FROM users WHERE id = $1', [params.uid]);
    if (!existing) throw new HttpError(404, 'Benutzer nicht gefunden.');
    if (existing.role === 'guest') throw new HttpError(400, 'Gastzugänge werden über den Gastlink des Boards verwaltet.');
    const pwHash = body.password
      ? await auth.hashPassword(await checkPassword(body.password, await passwordRules({ username: existing.display_name || existing.username, email: existing.email || '' })))
      : null;
    const { user, row, role, status } = await db.again(() => db.tx(async (c) => {
      await db.lockUsers(c);
      const user = (await c.query('SELECT * FROM users WHERE id = $1', [params.uid])).rows[0];
      if (!user) throw new HttpError(404, 'Benutzer nicht gefunden.');
      const role = body.role !== undefined ? (body.role === 'admin' ? 'admin' : 'user') : user.role;
      const status = body.status !== undefined ? body.status : user.status;
      if (!['active', 'pending', 'disabled'].includes(status)) throw new HttpError(400, 'Ungültiger Status.');
      const losesAdmin = user.role === 'admin' && user.status === 'active' && (role !== 'admin' || status !== 'active');
      if (losesAdmin && (await adminCount(c, user.id)) === 0) throw new HttpError(400, 'Es muss mindestens ein aktiver Administrator bleiben.');
      if (losesAdmin) await assertNotLastLocalAdmin(c, user);
      // Eine Verknüpfung, die über die Adresse entstand, gälte sonst ohne die Freigabe, die Administrator-Konten brauchen
      if (role === 'admin' && user.role !== 'admin' && user.password_hash !== auth.EXTERNAL_HASH && !body.unlinkExternal && body.keepExternal !== true
        && (await c.query('SELECT 1 FROM user_identities WHERE user_id = $1 LIMIT 1', [user.id])).rows.length) {
        throw new HttpError(409, 'Dieses Konto ist mit einem Anmeldedienst verknüpft. Entscheide, ob die Verknüpfung auch für die Administration gelten soll.', 'external_linked');
      }
      let email = user.email;
      if (body.email !== undefined) email = String(body.email).trim() ? normalizeEmail(body.email) : user.email ? '' : null;
      // Ohne E-Mail-Adresse wäre keine Anmeldung mehr möglich
      if (email === '') throw new HttpError(400, 'Die E-Mail-Adresse kann nicht entfernt werden – mit ihr meldet sich die Person an.');
      if (email && user.email && email === normalizeEmail(user.email)) email = user.email; // nur anders geschrieben
      // Unverändert gilt auch, was ein Verzeichnis ohne Punkt in der Domain geliefert hat (isAddress)
      if (email && email !== user.email && !EMAIL_RE.test(email)) throw new HttpError(400, 'Die E-Mail-Adresse ist ungültig.');
      const displayName = auth.changedName(body, user.display_name);
      // Vom Admin gesetzte Adresse gilt als bestätigt; „emailVerified“ bestätigt manuell
      // Ausdrücklich „gesperrt“ übernimmt eine Sperre der Benutzerverwaltung (SCIM): Dann hebt auch nur die Administration sie auf
      const markVerified = body.emailVerified === true || (email && email !== user.email);
      let row;
      try {
        row = (await c.query(
          `UPDATE users SET role = $2, status = $3, external_link_ok = external_link_ok AND ($2 <> 'admin' OR role = 'admin'), disabled_by = CASE WHEN $3 <> 'disabled' THEN NULL WHEN status = 'disabled' AND NOT $7 THEN disabled_by ELSE 'admin' END, email = $4, display_name = $5, username = CASE WHEN $4::text IS NULL THEN username ELSE COALESCE($5, username) END,
                  email_verified_at = CASE WHEN $6 THEN COALESCE(email_verified_at, now()) ELSE email_verified_at END,
                  pending_email = CASE WHEN $4::text IS DISTINCT FROM email THEN NULL ELSE pending_email END
            WHERE id = $1 RETURNING *`,
          [user.id, role, status, email, displayName, !!markVerified, body.status === 'disabled'])).rows[0];
      } catch (e) {
        if (e.code === '23505') throw new HttpError(409, 'Diese E-Mail-Adresse wird bereits verwendet.');
        throw e;
      }
      if (pwHash) row = (await c.query('UPDATE users SET password_hash = $2, password_changed_at = now() WHERE id = $1 RETURNING *', [user.id, pwHash])).rows[0];
      if (body.allowExternalLink !== undefined) row = (await c.query('UPDATE users SET external_link_ok = $2 WHERE id = $1 RETURNING *', [user.id, !!body.allowExternalLink])).rows[0];
      if (body.unlinkExternal) {
        // Ohne Kennwort käme die Person danach nicht mehr ins Konto
        if (row.password_hash === auth.EXTERNAL_HASH) throw new HttpError(400, 'Dieses Konto hat kein lokales Kennwort. Lege zuerst eines fest.');
        await c.query('DELETE FROM user_identities WHERE user_id = $1', [user.id]);
        // Eine offene Freigabe verknüpfte das Konto gleich wieder
        if (!body.allowExternalLink) row = (await c.query('UPDATE users SET external_link_ok = false WHERE id = $1 RETURNING *', [user.id])).rows[0];
      }
      if (body.resetMfa) row = (await c.query(`UPDATE users SET totp_enabled = false, totp_secret = NULL, totp_pending = NULL, recovery_codes = '{}' WHERE id = $1 RETURNING *`, [user.id])).rows[0];
      if (role !== 'admin' || status !== 'active') await teams.revokeStaleLinks(c, user.id);
      return { user, row, role, status };
    }));
    // Erst trennen, dann aufräumen: Beim Verbinden zählt der neue Stand des Kontos
    auth.invalidateUser(user.id);
    if (status !== 'active') boards.kickUser(null, user.id, 'disabled');
    else if (role !== user.role || body.resetMfa) boards.kickUser(null, user.id);
    if (role !== user.role || status !== user.status) await tidyUp(() => require('../guests').dropStale());
    if (role !== user.role) await tokens.capLocal({ sessions: true });
    if (pwHash || body.unlinkExternal) await auth.destroyUserSessions(user.id, String(user.id) === String(admin.id) ? req : null);
    else if (row.email !== user.email) await auth.dropTokens(user.id);
    if (status !== 'active') {
      // Wartet ein Konto weiter auf Freigabe, gilt sein Bestätigungslink auch nach einer Umbenennung noch
      await auth.destroyUserSessions(user.id, null, { keepTokens: status === 'pending' && user.status === 'pending' });
      await require('../cloud-files').forgetUser(user.id);
    }
    const changes = Object.keys(body).filter((k) => k !== 'password').concat(pwHash ? ['password'] : []);
    audit.log(req, 'admin_user_updated', { userId: user.id, actorId: admin.id, details: { changes, role, status } });
    // Freigabe per E-Mail mitteilen
    const base = await baseUrl(req).catch(() => null);
    if (user.status === 'pending' && status === 'active' && row.email && row.email_verified_at && base && (await settings.mailConfigured())) {
      mail.sendQuietly(row, 'Dein Konto wurde freigeschaltet', 'Willkommen!',
        [`Hallo ${nameOf(row)},`, 'dein Konto wurde von einem Administrator freigeschaltet. Du kannst dich jetzt anmelden.'],
        { label: 'Jetzt anmelden', url: base + '/login' });
    }
    json(res, 200, adminUser(row));
  });

  // Der Anmeldedienst nennt nach einem Umzug für alle neue Kennungen: jedem verknüpften Konto eine zulassen oder das zurücknehmen. Administrator-Konten
  // nur einzeln.
  r.route('POST', '/api/admin/identities/:provider/release', async (req, res, { params }) => {
    const admin = await auth.requireAdmin(req), body = await readJson(req);
    if (!['oidc', 'ldap'].includes(params.provider)) throw new HttpError(404, 'Anmeldedienst nicht gefunden.');
    const allow = body.allow !== false;
    const { rowCount } = await db.query(
      `UPDATE users u SET external_link_ok = $2 WHERE u.role = 'user' AND u.external_link_ok <> $2 AND EXISTS (SELECT 1 FROM user_identities i WHERE i.user_id = u.id AND i.provider = $1)`, [params.provider, allow]);
    audit.log(req, 'external_release', { actorId: admin.id, details: { provider: params.provider, allow, count: rowCount } });
    json(res, 200, { ok: true, count: rowCount });
  });

  // Unpassendes Profil entfernen: Bild und Kurzbeschreibung
  r.route('DELETE', '/api/admin/users/:uid/profile', async (req, res, { params }) => {
    const admin = await auth.requireAdmin(req);
    checkUid(params.uid);
    const had = await require('../profiles').removeAvatar(params.uid);
    const text = await db.query(`UPDATE users SET bio = '' WHERE id = $1 AND bio <> ''`, [params.uid]);
    auth.invalidateUser(params.uid);
    if (had || text.rowCount) audit.log(req, 'avatar_removed', { userId: params.uid, actorId: admin.id });
    json(res, 200, { ok: true });
  });

  r.route('DELETE', '/api/admin/users/:uid', async (req, res, { params, url }) => {
    const admin = await auth.requireAdmin(req);
    checkUid(params.uid);
    if (String(admin.id) === String(params.uid)) throw new HttpError(400, 'Du kannst dich nicht selbst löschen.');
    const deleteBoards = url.searchParams.get('boards') === 'delete';
    const { user, owned, passed, reviewed, spaces, teamSpaces, takenTeams } = await db.again(() => db.tx(async (c) => {
      await db.lockUsers(c);
      const user = (await c.query('SELECT * FROM users WHERE id = $1', [params.uid])).rows[0];
      if (!user) throw new HttpError(404, 'Benutzer nicht gefunden.');
      if (user.role === 'admin' && (await adminCount(c, user.id)) === 0) throw new HttpError(400, 'Der letzte Administrator kann nicht gelöscht werden.');
      await assertNotLastLocalAdmin(c, user);
      if ((await c.query('SELECT 1 FROM legal_holds WHERE user_id = $1 AND ended_at IS NULL', [user.id])).rows.length) throw legalHold.explain({ code: 'VB002' });
      // Was die Person nach außen geöffnet hat, endet mit ihr. Beim Übertragen liefe es sonst auf die neuen Besitzer weiter.
      // Zuerst die Boards sperren, wie beim Übertragen des Besitzes.
      await c.query(`SELECT id FROM boards WHERE owner_id = $1 OR id IN (SELECT board_id FROM guest_links WHERE created_by = $1 UNION SELECT board_id FROM board_embeds WHERE created_by = $1) ORDER BY id FOR UPDATE`, [user.id]);
      for (const t of ['guest_links', 'board_embeds']) await c.query(`UPDATE ${t} SET revoked_at = now() WHERE created_by = $1 AND revoked_at IS NULL`, [user.id]);
      // Boards mit Mitbesitzern gehen an die am längsten ernannte aktive Person, auch beim Löschen: Sie gehören nicht nur dem Konto.
      // Was die Person selbst in den Papierkorb gelegt hat, wird mit gelöscht.
      const passed = (await c.query(
        `UPDATE boards b SET owner_id = n.user_id
           FROM (SELECT DISTINCT ON (m.board_id) m.board_id, m.user_id FROM board_members m JOIN users u ON u.id = m.user_id AND u.status = 'active'
                  WHERE m.role = 'owner' AND m.user_id <> $1 ORDER BY m.board_id, m.added_at, m.user_id) n
          WHERE b.id = n.board_id AND b.owner_id = $1 AND ($2 OR b.deleted_at IS NULL) RETURNING b.id, b.owner_id`, [user.id, !deleteBoards])).rows;
      await c.query('DELETE FROM board_members m USING boards b WHERE b.id = m.board_id AND b.owner_id = m.user_id AND b.id = ANY($1::text[])', [passed.map((b) => b.id)]);
      const owned = (await c.query('SELECT id FROM boards WHERE owner_id = $1', [user.id])).rows.map((x) => x.id);
      const held = deleteBoards ? (await legalHold.heldAmong(owned, c)).length : 0;
      if (held === 1) throw new HttpError(409, 'Für ein Board dieser Person gilt eine Aufbewahrung, es lässt sich nicht löschen. Übernimm die Boards beim Löschen des Kontos.', 'board_kept');
      if (held) throw new HttpError(409, `Für ${held} Boards dieser Person gilt eine Aufbewahrung, sie lassen sich nicht löschen. Übernimm die Boards beim Löschen des Kontos.`, 'board_kept');
      // Beim Löschen kommen sie zugleich in den Papierkorb: Entfernt werden sie erst nach der Transaktion. Endet der Server dazwischen oder scheitert es
      // bei einem, ist es trotzdem für niemanden mehr offen und verschwindet mit Ablauf der Frist.
      // Gilt für die übernehmende Person selbst eine Aufbewahrung, erfasst sie diese fremden Boards nicht (Migration 45). Was für sie schon gilt, bleibt.
      await c.query(`SELECT set_config('vibeboard.handover', 'on', true)`);
      await c.query(`UPDATE boards SET owner_id = $2${deleteBoards ? ', deleted_at = COALESCE(deleted_at, now()), deleted_by = $2' : ''} WHERE owner_id = $1`, [user.id, admin.id]);
      await c.query(`SELECT set_config('vibeboard.handover', '', true)`);
      await workspaces.lockAll(c, user.id); // Reihenfolge der Sperren: Boards, Arbeitsbereiche, Teams
      // Teams, die sonst niemand mit aktivem Konto verwaltet: das am längsten dabei befindliche aktive interne Mitglied übernimmt; leere Teams entfallen
      await c.query('LOCK TABLE team_members IN ROW EXCLUSIVE MODE'); // wartet auf laufende Rollenwechsel, damit die Auswahl deren Ergebnis kennt
      const alone = (await c.query(
        `SELECT m.team_id FROM team_members m WHERE m.user_id = $1 AND m.role = 'admin' AND NOT EXISTS (
           SELECT 1 FROM team_members x JOIN users u ON u.id = x.user_id AND u.status = 'active' WHERE x.team_id = m.team_id AND x.role = 'admin' AND x.user_id <> $1)`, [user.id])).rows.map((x) => x.team_id);
      const heirs = (await c.query(
        `UPDATE team_members tm SET role = 'admin'
           FROM (SELECT DISTINCT ON (x.team_id) x.team_id, x.user_id FROM team_members x JOIN users u ON u.id = x.user_id AND u.status = 'active'
                  WHERE x.user_id <> $1 AND x.role <> 'external' AND x.team_id = ANY($2::bigint[]) ORDER BY x.team_id, x.added_at, x.user_id) n
          WHERE tm.team_id = n.team_id AND tm.user_id = n.user_id RETURNING tm.team_id`, [user.id, alone])).rows.map((x) => x.team_id);
      const empty = (await c.query(`SELECT id FROM teams WHERE id IN (SELECT team_id FROM team_members WHERE user_id = $1)
                       AND NOT EXISTS (SELECT 1 FROM team_members WHERE team_id = teams.id AND user_id <> $1)`, [user.id])).rows.map((x) => x.id);
      const teamSpaces = await ofTeams(c, empty);
      await c.query('DELETE FROM teams WHERE id = ANY($1::bigint[])', [empty]);
      // Nur noch Externe oder Gesperrte: Die löschende Administration übernimmt, wie bei Arbeitsbereichen
      const takenTeams = (await c.query(`INSERT INTO team_members (team_id, user_id, role) SELECT id, $1::bigint, 'admin' FROM teams WHERE id = ANY($2::bigint[])
        ON CONFLICT (team_id, user_id) DO UPDATE SET role = 'admin' RETURNING team_id`, [admin.id, alone.filter((id) => !heirs.includes(id))])).rows.map((x) => String(x.team_id));
      const spaces = await workspaces.handOver(c, user.id, admin.id);
      const reviewed = (await c.query('SELECT DISTINCT r.board_id FROM review_people p JOIN reviews r ON r.id = p.review_id WHERE p.user_id = $1', [user.id])).rows.map((x) => x.board_id);
      await require('../cloud-files').takeAccounts('a.user_id = $1', [user.id], c);
      await c.query('DELETE FROM pending_invites WHERE invited_by = $1', [user.id]); // ohne die einladende Person gelten sie nicht mehr
      await c.query('DELETE FROM users WHERE id = $1', [user.id]);
      return { user, owned, passed, reviewed, spaces, teamSpaces, takenTeams };
    }));
    auth.invalidateUser(user.id); // zuerst, das Übrige dauert
    boards.kickUser(null, user.id, 'disabled');
    await tidyUp(() => require('../guests').dropStale());
    // War bisher vielleicht extern dabei. Das Konto ist schon weg: Ein Fehler hier hält den Rest nicht auf.
    for (const id of takenTeams) await require('../teams').refreshTeamBoards(id, admin.id).catch((err) => log.error('Verbindungen nach der Übernahme eines Teams nicht erneuert', { teamId: id, err }));
    for (const b of passed) {
      const live = boards.cache.get(b.id);
      if (live) live.ownerId = b.owner_id;
      boards.broadcast(b.id, { type: 'rights' });
    }
    // Ein Board, das sich nicht löschen lässt, hält die übrigen nicht auf und bleibt im Papierkorb
    let left = 0;
    if (deleteBoards) {
      for (const id of owned) {
        await boards.remove(id).then(() => audit.log(req, 'board_deleted', { actorId: admin.id, details: { board: id, reason: 'account' } }), (err) => {
          left++;
          boards.kickWhere(id, () => true, 'deleted');
          if (err.code !== 'board_kept') log.error('Board eines gelöschten Kontos ließ sich nicht löschen', { boardId: id, err }); // sonst: Aufbewahrung begann gerade erst
        });
      }
    }
    await require('../cloud-files').forgetUser(user.id); // begonnene Anmeldungen, und widerruft das eben Vorgemerkte
    // Das Konto ist gelöscht: Erst protokollieren, dann die Prüfungen auffrischen. Fehler einzelner Boards schreibt refreshAll ins Log.
    audit.log(req, 'admin_user_deleted', { actorId: admin.id, details: { name: user.display_name || user.username, boards: owned.length, passedBoards: passed.length, deletedBoards: deleteBoards, ...(left ? { boardsLeft: left } : {}) } });
    for (const w of spaces.removed) audit.log(req, 'workspace_removed', { userId: admin.id, actorId: admin.id, details: { ...w, reason: 'account' } });
    for (const w of spaces.taken) audit.log(req, 'workspace_member_changed', { userId: admin.id, actorId: admin.id, details: { workspace: w, to: 'manager', reason: 'account' } });
    for (const w of teamSpaces) audit.log(req, 'workspace_member_changed', { actorId: admin.id, details: { ...w, to: null, reason: 'team' } });
    for (const team of takenTeams) audit.log(req, 'team_role_changed', { userId: admin.id, actorId: admin.id, details: { team, to: 'admin', reason: 'account' } });
    await require('../reviews').refreshAll(reviewed);
    json(res, 200, { ok: true, boards: owned.length, passedBoards: passed.length, deletedBoards: deleteBoards, boardsLeft: left });
  });

  // Link zum Zurücksetzen des Kennworts erzeugen (per Mail oder zum Weitergeben)
  r.route('POST', '/api/admin/users/:uid/reset-link', async (req, res, { params }) => {
    const admin = await auth.requireAdmin(req);
    checkUid(params.uid);
    const user = await db.one('SELECT * FROM users WHERE id = $1', [params.uid]);
    if (!user) throw new HttpError(404, 'Benutzer nicht gefunden.');
    if (user.password_hash === auth.EXTERNAL_HASH) throw new HttpError(400, 'Das Kennwort dieses Kontos wird beim Anmeldedienst verwaltet.');
    const token = await auth.createToken(user.id, 'reset', 24);
    const link = `${await baseUrl(req)}/reset?token=${token}`;
    audit.log(req, 'admin_user_updated', { userId: user.id, actorId: admin.id, details: { changes: ['reset-link'] } });
    if (user.email && (await settings.mailConfigured())) {
      try {
        await mail.send(user, 'Kennwort festlegen', 'Kennwort festlegen',
          [`Hallo ${nameOf(user)},`, 'ein Administrator hat dir einen Link zum Festlegen eines neuen Kennworts geschickt. Er ist 24 Stunden gültig.'],
          { label: 'Kennwort festlegen', url: link });
        return json(res, 200, { sent: true, email: user.email });
      } catch (e) {
        return json(res, 200, { sent: false, link, error: e.message });
      }
    }
    json(res, 200, { sent: false, link });
  });

  r.route('POST', '/api/admin/users/:uid/resend-verification', async (req, res, { params }) => {
    const admin = await auth.requireAdmin(req);
    checkUid(params.uid);
    const user = await db.one('SELECT * FROM users WHERE id = $1', [params.uid]);
    if (!user) throw new HttpError(404, 'Benutzer nicht gefunden.');
    if (!user.email) throw new HttpError(400, 'Für diesen Benutzer ist keine E-Mail-Adresse hinterlegt.');
    if (user.email_verified_at) throw new HttpError(400, 'Die E-Mail-Adresse ist bereits bestätigt.');
    if (!(await settings.mailConfigured())) throw new HttpError(400, 'Der Mailserver ist nicht eingerichtet.');
    await sendVerification(req, user);
    audit.log(req, 'admin_user_updated', { userId: user.id, actorId: admin.id, details: { changes: ['resend-verification'] } });
    json(res, 200, { ok: true, email: user.email });
  });

  r.route('POST', '/api/admin/users/:uid/revoke-sessions', async (req, res, { params }) => {
    const admin = await auth.requireAdmin(req);
    checkUid(params.uid);
    await auth.destroyUserSessions(params.uid, String(params.uid) === String(admin.id) ? req : null);
    audit.log(req, 'sessions_revoked', { userId: params.uid, actorId: admin.id });
    json(res, 200, { ok: true });
  });

  /* ---------------- Sicherheitsprotokoll ---------------- */

  r.route('GET', '/api/admin/audit', async (req, res, { url }) => {
    auth.rateLimit('admin-list:' + (await auth.requireAdmin(req)).id, 300, 60000);
    const limit = Math.max(1, Math.min(500, Number(url.searchParams.get('limit')) || 200));
    const before = /^\d+$/.test(url.searchParams.get('before') || '') ? url.searchParams.get('before') : null;
    const rows = await auditSearch.find(auditSearch.parse(url), { before, limit });
    json(res, 200, { events: audit.LABELS, entries: rows.map((e) => ({ ...e, id: String(e.id), label: audit.LABELS[e.event] || e.event })) });
  });

  // Dieselbe Auswahl als CSV-Datei
  r.route('GET', '/api/admin/audit.csv', async (req, res, { url }) => {
    const admin = await auth.requireAdmin(req), filter = auditSearch.parse(url);
    auth.rateLimit('audit-csv:' + admin.id, 20, 10 * 60000);
    await auditSearch.sendCsv(req, res, admin, filter);
  });

  /* ---------------- Vertraulichkeitsstufen ---------------- */

  r.route('GET', '/api/admin/board-classes', async (req, res) => {
    await auth.requireAdmin(req);
    json(res, 200, await boardClasses.overview());
  });

  // Anlegen, Reihenfolge ({ order: [Kennungen] }) oder Standard auf alle Boards ohne Stufe anwenden ({ applyDefault: true })
  r.route('POST', '/api/admin/board-classes', async (req, res) => {
    const admin = await auth.requireAdmin(req);
    const body = await readJson(req, 16 * 1024);
    if (body.order !== undefined) await boardClasses.reorder(req, admin, body.order);
    else if (body.applyDefault === true) return json(res, 200, { changed: await boardClasses.applyDefault(req, admin) });
    else return json(res, 201, await boardClasses.create(req, admin, body));
    return json(res, 200, { ok: true });
  });

  r.route('PATCH', '/api/admin/board-classes/:cid', async (req, res, { params }) => {
    const admin = await auth.requireAdmin(req);
    json(res, 200, await boardClasses.update(req, admin, params.cid, await readJson(req, 16 * 1024)));
  });

  r.route('DELETE', '/api/admin/board-classes/:cid', async (req, res, { params, url }) => {
    const admin = await auth.requireAdmin(req);
    await boardClasses.remove(req, admin, params.cid, url.searchParams.get('replace'));
    json(res, 200, { ok: true });
  });

  /* ---------------- Boards ---------------- */

  r.route('GET', '/api/admin/boards', async (req, res, { url }) => {
    const { q, limit, offset } = pageOf(await auth.requireAdmin(req), url), k = url.searchParams.get('class') || '', gone = url.searchParams.get('trash') === '1';
    if (k && k !== 'none' && !/^\d{1,18}$/.test(k)) throw new HttpError(400, 'Ungültige Einstellung.');
    const from = `FROM boards b LEFT JOIN users o ON o.id = b.owner_id
      WHERE ($1 = '' OR concat_ws(' ', b.name, COALESCE(o.display_name, o.username)) ILIKE '%' || $1 || '%') AND ($2 = '' OR COALESCE(b.class_id::text, 'none') = $2)${gone ? ' AND b.deleted_at IS NOT NULL' : ''}`;
    const order = gone ? 'b.deleted_at DESC, b.id' : 'b.updated_at DESC, b.id', { trashDays } = (await settings.get()).collab;
    // Erst die Seite, dann zählen: Elemente und Mitglieder nur für das, was hinausgeht
    const rows = (await db.query(
      `SELECT b.id, b.name, b.link_access, (b.link_password IS NOT NULL) AS link_protected, ${boardClasses.COLUMNS}, b.created_at, b.updated_at, b.owner_id, b.owner,
              (SELECT count(*)::int FROM elements e WHERE e.board_id = b.id) AS elements,
              (SELECT count(*)::int FROM board_members m WHERE m.board_id = b.id) AS members, b.deleted_at, b.deleted_at IS NOT NULL AND board_kept(b.id) AS kept
         FROM (SELECT b.*, COALESCE(o.display_name, o.username) AS owner ${from} ORDER BY ${order} LIMIT $3 OFFSET $4) b ORDER BY ${order}`, [q, k, limit, offset])).rows;
    const { total } = await db.one(`SELECT count(*)::int AS total ${from}`, [q, k]);
    json(res, 200, { total, items: rows.map((b) => ({
      id: b.id, name: boards.cache.get(b.id)?.name || b.name, linkAccess: b.link_access, hasLinkPassword: b.link_protected, class: b.class, owner: b.owner, ownerId: b.owner_id && String(b.owner_id),
      elements: boards.cache.get(b.id)?.elements.size ?? b.elements, members: b.members, online: boards.onlineCount(b.id),
      createdAt: b.created_at, updatedAt: b.updated_at, deletedAt: b.deleted_at,
      // Unter Aufbewahrung endet die Frist nicht
      ...(b.deleted_at ? { purgeAt: b.kept ? null : new Date(new Date(b.deleted_at).getTime() + trashDays * 86400000), kept: b.kept } : {}),
    })) });
  });

  // Was eine Regel zum Aufräumen heute träfe, auch vor dem Speichern: Angaben wie in den Einstellungen, ids durch Komma getrennt
  r.route('GET', '/api/admin/cleanup/preview', async (req, res, { url }) => {
    const admin = await auth.requireAdmin(req), page = pageOf(admin, url), given = (k) => url.searchParams.get(k) || '';
    let rule;
    try {
      rule = boardCleanup.cleanRule({ days: Number(given('days')) || 0, noticeDays: Number(given('noticeDays')) || settings.DEFAULTS.cleanup.noticeDays, action: given('action') || 'archive', scope: given('scope'), ids: given('ids').split(',').filter(Boolean) });
    } catch (e) {
      throw new HttpError(400, e.message);
    }
    const found = await boardCleanup.preview(rule, page);
    if (!page.offset) audit.log(req, 'cleanup_previewed', { actorId: admin.id, details: { count: found.affected } });
    json(res, 200, found);
  });

  // Alle Arbeitsbereiche. Geöffnet und verwaltet werden sie auf ihrer Übersichtsseite.
  r.route('GET', '/api/admin/workspaces', async (req, res, { url }) => {
    json(res, 200, await workspaces.listAll(pageOf(await auth.requireAdmin(req), url)));
  });

  r.route('PATCH', '/api/admin/boards/:id', async (req, res, { params }) => {
    const admin = await auth.requireAdmin(req);
    const body = await readJson(req);
    if (body.ownerId) {
      checkUid(body.ownerId);
      const u = await db.one(`SELECT * FROM users WHERE id = $1 AND role <> 'guest'`, [body.ownerId]);
      if (!u) throw new HttpError(404, 'Benutzer nicht gefunden.');
      if (!boards.validId(params.id)) throw new HttpError(404, 'Board nicht gefunden.');
      // Wie beim Übertragen durch den Besitzer: Die bisherige Person bleibt mit „Bearbeiten“, die neue wird benachrichtigt
      const result = await boards.transferOwner(params.id, u.id);
      if (!result) throw new HttpError(404, 'Board nicht gefunden.');
      if (!result.same) {
        const row = await db.one('SELECT name FROM boards WHERE id = $1', [params.id]);
        await require('./boards').ownerChanged(req, { boardId: params.id, boardName: row ? row.name : '', target: u, actor: admin, from: result.from, event: 'admin_board_owner' });
      }
    }
    json(res, 200, { ok: true });
  });
}

module.exports = { register };
