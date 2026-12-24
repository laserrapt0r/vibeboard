'use strict';
// Verwaltung der persönlichen Zugriffstokens: im eigenen Konto und in der Administration. Diese Routen gelten nur für Sitzungen im
// Browser, ein Zugriffstoken öffnet sie nicht (siehe lib/routes/api-v1.js).
const db = require('../db');
const auth = require('../auth');
const tokens = require('../api-tokens');
const settings = require('../settings');
const audit = require('../audit');
const mail = require('../mail');
const { HttpError, readJson, json } = require('../http');

const details = (t) => ({ name: t.name, prefix: t.prefix, scope: t.scope });

function register(r) {
  r.route('GET', '/api/auth/tokens', async (req, res) => {
    const u = await auth.requireUser(req);
    const external = await tokens.isExternal(u);
    json(res, 200, {
      enabled: (await settings.get()).api.enabled,
      confirm: external ? 'login' : 'password',
      freshLogin: external ? await auth.sessionFresh(req, tokens.FRESH_LOGIN_MINUTES) : true,
      defaultDays: tokens.DEFAULT_DAYS, maxDays: external ? tokens.MAX_DAYS_EXTERNAL : tokens.MAX_DAYS, max: tokens.MAX_PER_USER,
      tokens: await tokens.listFor(u.id),
    });
  });

  r.route('POST', '/api/auth/tokens', async (req, res) => {
    const u = await auth.requireUser(req);
    if (!(await settings.get()).api.enabled) throw new HttpError(403, 'Die API ist in dieser Installation abgeschaltet.', 'api_disabled');
    auth.rateLimit('api-token:' + u.id, 10, 10 * 60000);
    const body = await readJson(req, 16 * 1024);
    // Frisch lesen: Die Sitzung hält das Konto bis zu 30 Sekunden im Speicher
    const user = await db.one('SELECT * FROM users WHERE id = $1', [u.id]);
    if (!user) throw new HttpError(401, 'Bitte melde dich an.');
    if (await tokens.isExternal(user)) {
      if (!(await auth.sessionFresh(req, tokens.FRESH_LOGIN_MINUTES))) throw new HttpError(403, 'Bitte melde dich ab und neu an. Danach kannst du 15 Minuten lang ein Zugriffstoken anlegen.', 'reauth');
    } else if (!(await auth.verifyPassword(String(body.password || ''), user.password_hash))) throw new HttpError(400, 'Das Kennwort ist falsch.');
    const { token, info } = await tokens.create(user, body);
    audit.log(req, 'api_token_created', { userId: user.id, details: { ...details(info), expires: new Date(info.expiresAt).toISOString().slice(0, 10) } });
    if (user.email) mail.sendQuietly(user, 'Neues Zugriffstoken angelegt', 'Neues Zugriffstoken angelegt',
      [`Hallo ${user.display_name || user.username},`, `für dein Konto wurde das Zugriffstoken „${info.name}“ angelegt. Damit können Programme in deinem Namen auf deine Boards zugreifen.`,
        'Warst du das nicht, widerrufe das Token sofort unter „Sicherheit & Geräte“, ändere dein Kennwort und informiere einen Administrator.']);
    json(res, 201, { token, info });
  });

  // Widerrufen geht auch bei abgeschalteter API und ohne Kennwort: Es soll im Ernstfall schnell gehen
  r.route('DELETE', '/api/auth/tokens/:kid', async (req, res, { params }) => {
    const u = await auth.requireUser(req);
    const { info } = await tokens.revoke(params.kid, u.id);
    audit.log(req, 'api_token_revoked', { userId: u.id, details: details(info) });
    json(res, 200, { ok: true });
  });

  r.route('GET', '/api/admin/api-tokens', async (req, res) => {
    await auth.requireAdmin(req);
    json(res, 200, { enabled: (await settings.get()).api.enabled, tokens: await tokens.listAll() });
  });

  r.route('DELETE', '/api/admin/api-tokens/:kid', async (req, res, { params }) => {
    const admin = await auth.requireAdmin(req);
    const { userId, info } = await tokens.revoke(params.kid);
    audit.log(req, 'api_token_revoked', { userId, actorId: admin.id, details: details(info) });
    json(res, 200, { ok: true });
  });
}

module.exports = { register };
