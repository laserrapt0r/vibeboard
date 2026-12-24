'use strict';
const log = require('../log').child('sso');
// Ganze Workshops melden sich hinter einer Adresse an; geprüft wird beim Identitätsanbieter, hier geht es nur um Überlast
const SSO_LIMIT = 600;
// Browser-Abläufe der externen Anmeldung. Fehler führen immer zurück zur Anmeldeseite (nur ein fester Code in der Adresse).
const auth = require('../auth');
const settings = require('../settings');
const audit = require('../audit');
const identity = require('../identity');
const oidc = require('../oidc');
const ldap = require('../ldap');
const kerberos = require('../kerberos');
const saml = require('../saml');
const i18n = require('../i18n');
const { pendingLogins } = require('../pending-logins');
const { baseUrl } = require('./auth');
const crypto = require('crypto');
const { parseCookies, limitIp, redirect, readBody, isHttps } = require('../http');

const STATE_COOKIE = 'vb_sso';
const CROWDED = 'Gerade melden sich sehr viele an. Bitte lade diese Seite gleich neu.';
const CODES = new Set(['kerberos', 'no_email', 'unverified_email', 'admin_link', 'no_account', 'disabled', 'pending', 'denied']);

// Nur Pfade innerhalb der Anwendung als Ziel – sonst ließe sich die Anmeldung als Weiterleitung missbrauchen
function safeNext(v) {
  const s = String(v || '/');
  return /^\/(?![/\\])[^\s]*$/.test(s) ? s : '/';
}

const noStore = (res) => res.setHeader('Cache-Control', 'no-store');

function toLogin(res, code, next) {
  const q = new URLSearchParams({ sso_error: CODES.has(code) ? code : 'failed' });
  if (next && next !== '/') q.set('next', next);
  redirect(res, '/login?' + q);
}

async function complete(req, res, id, next) {
  const user = await identity.resolve(req, id);
  const method = id.provider === 'ldap' ? 'kerberos' : id.provider;
  // Ein eingerichteter zweiter Faktor gilt auch hier: Die Anmeldeseite fragt ihn ab und führt dann weiter
  const ticket = identity.needsMfa(user, method);
  if (ticket) return redirect(res, '/login?' + new URLSearchParams({ mfa: ticket, next }));
  await identity.startSession(req, res, user, method);
  redirect(res, next);
}

const failed = (req, res, provider, e, next) => {
  if (e.status === 429) log.info('Externe Anmeldung wegen Überlast nicht angenommen', { provider }); // niemand wurde geprüft, also auch kein Fehlversuch
  else if (e.status && e.status < 500) {
    audit.log(req, 'login_failed', { details: { provider, reason: e.code || 'denied' } });
    log.info('Externe Anmeldung abgelehnt', { provider, reason: e.code || e.status });
  } else {
    log.warn('Externe Anmeldung fehlgeschlagen', { provider, err: e });
  }
  toLogin(res, e.status === 429 ? 'failed' : e.code, next);
};

async function logoutRedirect(req) {
  const s = await settings.get();
  if (!s.oidc.enabled) return null;
  try {
    return await oidc.logoutUrl(s.oidc, `${await baseUrl(req)}/login?loggedout=1`);
  } catch (e) {
    log.warn('Abmeldung beim Anmeldedienst nicht möglich', { err: e });
    return null;
  }
}

// Browsern ohne Kerberos zeigt die 401-Antwort diese Seite: Sie führt zurück zur normalen Anmeldung
const fallbackPage = (url) => `<!doctype html><html><head><meta charset="utf-8"><title>vibeboard</title><meta http-equiv="refresh" content="0;url=${url}"></head><body><a href="${url}">Login</a></body></html>`;

// Gerade zu viele Anmeldungen: Die begonnene gilt weiter, und Neuladen schickt die Antwort des Anbieters noch einmal
function crowdedPage(res, e) {
  res.writeHead(429, { 'Content-Type': 'text/html; charset=utf-8', 'Retry-After': String(e.retryAfter || 5) });
  res.end(`<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>vibeboard</title></head><body><p>${i18n.tr(e.retryAfter > 60 ? e.message : CROWDED)}</p><p><a href="/login">${i18n.tr('Anmelden')}</a></p></body></html>`);
}

/* SAML antwortet per POST von einer fremden Seite: Dafür braucht das Cookie SameSite=None (nur unter HTTPS möglich) */
const SAML_MS = 10 * 60000;
const samlPending = pendingLogins(SAML_MS);

function register(r) {
  r.route('GET', '/api/auth/saml/metadata', async (req, res) => {
    const s = await settings.get();
    if (!s.saml.enabled) return toLogin(res, 'failed');
    res.writeHead(200, { 'Content-Type': 'application/samlmetadata+xml; charset=utf-8', 'Cache-Control': 'no-store' });
    res.end(saml.metadata(s.saml, await baseUrl(req)));
  });

  r.route('GET', '/api/auth/saml/start', async (req, res, { url }) => {
    noStore(res);
    const next = safeNext(url.searchParams.get('next'));
    try {
      auth.rateLimit('sso:' + limitIp(req), SSO_LIMIT, 10 * 60000);
      const s = await settings.get();
      if (!s.saml.enabled) return toLogin(res, 'failed', next);
      const browser = crypto.randomBytes(32).toString('base64url');
      const relay = crypto.randomBytes(24).toString('base64url');
      const { url: target, request } = await saml.start(s.saml, await baseUrl(req), relay);
      samlPending.add(relay, { next, browser: auth.sha256(browser), request }, limitIp(req, 3));
      auth.setCookie(res, req, browser, SAML_MS / 1000, STATE_COOKIE, isHttps(req) ? 'None' : 'Lax');
      redirect(res, target);
    } catch (e) {
      failed(req, res, 'saml', e, next);
    }
  });

  r.route('POST', '/api/auth/saml/acs', async (req, res) => {
    noStore(res);
    let next = '/', redeemed = false;
    try {
      auth.rateLimit('sso:' + limitIp(req), SSO_LIMIT, 10 * 60000);
      const s = await settings.get();
      const form = new URLSearchParams(await readBody(req, 1024 * 1024));
      const relay = String(form.get('RelayState') || '');
      const p = samlPending.peek(relay);
      const cookie = parseCookies(req)[STATE_COOKIE];
      const spent = () => auth.setCookie(res, req, '', 0, STATE_COOKIE, isHttps(req) ? 'None' : 'Lax');
      // Nur Antworten auf eine Anmeldung, die dieser Browser selbst begonnen hat (Schutz vor Login-CSRF)
      if (!s.saml.enabled || !p || !cookie || auth.sha256(cookie) !== p.browser) {
        samlPending.take(relay);
        spent();
        return toLogin(res, 'failed');
      }
      next = p.next;
      const id = await saml.finish(s.saml, await baseUrl(req), { SAMLResponse: form.get('SAMLResponse'), RelayState: relay, redeem: () => {
        redeemed = true;
        spent();
        return samlPending.take(relay)?.request; // einmalig, damit ist es auch die Antwort des Anbieters
      }, from: limitIp(req, 3), res });
      if (!id.allowed) return toLogin(res, 'denied', next);
      await complete(req, res, id, next);
    } catch (e) {
      if (e.status === 429 && !redeemed) return crowdedPage(res, e);
      failed(req, res, 'saml', e, next);
    }
    return undefined;
  });

  r.route('GET', '/api/auth/oidc/start', async (req, res, { url }) => {
    noStore(res);
    const next = safeNext(url.searchParams.get('next'));
    try {
      auth.rateLimit('sso:' + limitIp(req), SSO_LIMIT, 10 * 60000);
      const s = await settings.get();
      if (!s.oidc.enabled) return toLogin(res, 'failed', next);
      const started = await oidc.start(s.oidc, `${await baseUrl(req)}/api/auth/oidc/callback`, next, limitIp(req, 3));
      auth.setCookie(res, req, started.browser, started.ttl, STATE_COOKIE);
      redirect(res, started.url);
    } catch (e) {
      failed(req, res, 'oidc', e, next);
    }
  });

  r.route('GET', '/api/auth/oidc/callback', async (req, res, { url }) => {
    noStore(res);
    let next = '/';
    try {
      auth.rateLimit('sso:' + limitIp(req), SSO_LIMIT, 10 * 60000);
      const s = await settings.get();
      const p = oidc.takeState(url.searchParams.get('state'), parseCookies(req)[STATE_COOKIE]);
      auth.setCookie(res, req, '', 0, STATE_COOKIE);
      if (!s.oidc.enabled || !p) return toLogin(res, 'failed');
      next = p.next;
      const code = url.searchParams.get('code');
      if (!code) return toLogin(res, 'failed', next); // z. B. in Keycloak abgebrochen
      const id = await oidc.finish(s.oidc, code, p);
      if (!id.allowed) return toLogin(res, 'denied', next);
      await complete(req, res, id, next);
    } catch (e) {
      failed(req, res, 'oidc', e, next);
    }
  });

  r.route('GET', '/api/auth/kerberos', async (req, res, { url }) => {
    noStore(res);
    const next = safeNext(url.searchParams.get('next'));
    const header = String(req.headers.authorization || '');
    const token = /^Negotiate\s+([A-Za-z0-9+/=]+)$/.exec(header);
    try {
      auth.rateLimit('sso:' + limitIp(req), SSO_LIMIT, 10 * 60000);
      const s = await settings.get();
      if (!s.kerberos.enabled) return toLogin(res, 'failed', next);
      if (!token) {
        const back = '/login?' + new URLSearchParams({ sso_error: 'kerberos', next }).toString().replace(/&/g, '&amp;');
        res.writeHead(401, { 'WWW-Authenticate': 'Negotiate', 'Content-Type': 'text/html; charset=utf-8' });
        return res.end(fallbackPage(back));
      }
      // Ein NTLM-Token kommt, wenn der Browser kein Kerberos-Ticket erhalten hat
      if (token[1].startsWith('TlRMTVNT')) return toLogin(res, 'kerberos', next);
      const { principal, response } = await kerberos.accept(s.kerberos, await baseUrl(req), token[1]);
      const short = kerberos.shortName(s.kerberos, principal);
      if (!short) return toLogin(res, 'denied', next);
      if (response) res.setHeader('WWW-Authenticate', 'Negotiate ' + response);
      if (s.ldap.enabled) {
        // Mit Verzeichnis: dieselbe Identität wie bei der LDAP-Anmeldung, samt Adresse, Name und Gruppen
        const id = await ldap.lookup(s.ldap, principal) || await ldap.lookup(s.ldap, short);
        if (!id || !id.allowed) return toLogin(res, 'denied', next);
        return await complete(req, res, id, next);
      }
      if (!s.kerberos.emailDomain) return toLogin(res, 'denied', next);
      await complete(req, res, { provider: 'kerberos', externalId: principal, name: short, emailVerified: true, email: `${short}@${s.kerberos.emailDomain}` }, next);
    } catch (e) {
      failed(req, res, 'kerberos', e, next);
    }
  });
}

module.exports = { register, logoutRedirect };
