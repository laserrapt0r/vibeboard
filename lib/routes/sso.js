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
const { baseUrl, MFA_COOKIE } = require('./auth');
const crypto = require('crypto');
const { parseCookies, limitIp, redirect, readBody, isHttps } = require('../http');

// Bindet eine begonnene Anmeldung an den Browser. Jede hat ihr eigenes Cookie, sonst gelänge von mehreren zugleich nur die letzte.
const STATE_COOKIE = 'vb_sso_';
const MAX_STATES = 5;
const stateCookie = (req, state) => auth.guardedName(req, STATE_COOKIE + auth.sha256(state).slice(0, 16));
const readState = (req, state) => parseCookies(req)[stateCookie(req, state)];
function setState(req, res, state, browser, seconds, sameSite) {
  // Browser nennen die ältesten zuerst: Abgebrochene Anmeldungen weichen, damit die Kopfzeile nicht wächst
  const old = Object.keys(parseCookies(req)).filter((k) => k.startsWith(auth.guardedName(req, STATE_COOKIE)));
  for (const k of old.slice(0, Math.max(0, old.length - MAX_STATES + 1))) auth.setCookie(res, req, '', 0, k);
  auth.setCookie(res, req, browser, seconds, stateCookie(req, state), sameSite);
}
const dropState = (req, res, state, sameSite) => auth.setCookie(res, req, '', 0, stateCookie(req, state), sameSite);
const samlSite = (req) => (isHttps(req) ? 'None' : 'Lax');
const CROWDED = 'Gerade melden sich sehr viele an. Bitte lade diese Seite gleich neu.';
const CODES = new Set(['kerberos', 'no_email', 'unverified_email', 'admin_link', 'admin_nameid', 'no_account', 'disabled', 'pending', 'denied']);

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

/* Bestätigen, dass die angemeldete Person selbst am Gerät sitzt (auth.requireFresh): Sie weist sich beim Anbieter noch einmal aus. Eine neue Sitzung
   entsteht nicht, der Nachweis gilt der bestehenden. Sie steht in der begonnenen Anmeldung, denn zum POST von SAML schickt der Browser ihr Cookie nicht mit.
   Das Ergebnis zeigt die Startseite. */
const MARGIN = 60000;
const silent = new Set(); // Anbieter, die beim letzten Bestätigen nicht nannten, wann sich die Person ausgewiesen hat; für den Hinweis in der Administration
const toHome = (res, result) => redirect(res, '/?confirm=' + result);
async function confirmed(req, res, id, { sid, userId, since }) {
  if (!(await identity.belongsTo(id, userId))) return toHome(res, 'other');
  silent[id.authTime > 0 ? 'delete' : 'add'](id.provider);
  if (!(id.authTime >= since - MARGIN)) {
    log.warn('Der Anmeldedienst nennt keine erneute Anmeldung', { provider: id.provider, given: id.authTime > 0 });
    return toHome(res, 'stale');
  }
  auth.prove(sid, id.authTime);
  return toHome(res, 'ok');
}

async function complete(req, res, id, next) {
  const user = await identity.resolve(req, id);
  const method = id.provider === 'ldap' ? 'kerberos' : id.provider;
  // Ein eingerichteter zweiter Faktor gilt auch hier: Die Anmeldeseite fragt ihn ab und führt dann weiter
  const ticket = identity.needsMfa(user, method);
  if (ticket) {
    auth.setCookie(res, req, ticket, 5 * 60, auth.guardedName(req, MFA_COOKIE));
    return redirect(res, '/login?' + new URLSearchParams({ mfa: 1, next }));
  }
  // Nennt Keycloak den Zeitpunkt der Eingabe, zählt er gleich als Nachweis. Bei SAML nicht: Manche Anbieter tragen dort immer die aktuelle Zeit ein.
  await identity.startSession(req, res, user, method, id.provider === 'oidc' ? id.authTime : 0);
  redirect(res, next);
}

const failed = (req, res, provider, e, next, confirm = null) => {
  if (e.status === 429) log.info('Externe Anmeldung wegen Überlast nicht angenommen', { provider }); // niemand wurde geprüft, also auch kein Fehlversuch
  else if (e.status && e.status < 500) {
    audit.log(req, 'login_failed', { details: { provider, reason: e.code || 'denied' } });
    log.info('Externe Anmeldung abgelehnt', { provider, reason: e.code || e.status });
  } else {
    log.warn('Externe Anmeldung fehlgeschlagen', { provider, err: e });
  }
  if (confirm) return toHome(res, 'failed');
  return toLogin(res, e.status === 429 ? 'failed' : e.code, next);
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

  // confirm: bestätigen statt anmelden, siehe confirmed
  const beginSaml = async (req, res, next, confirm = null) => {
    try {
      auth.rateLimit('sso:' + limitIp(req), SSO_LIMIT, 10 * 60000);
      const s = await settings.get();
      if (!s.saml.enabled) return confirm ? toHome(res, 'failed') : toLogin(res, 'failed', next);
      const browser = crypto.randomBytes(32).toString('base64url');
      const relay = crypto.randomBytes(24).toString('base64url');
      const { url: target, request } = await saml.start(s.saml, await baseUrl(req), relay, { confirm: !!confirm });
      samlPending.add(relay, { next, browser: auth.sha256(browser), request, confirm }, limitIp(req, 3));
      setState(req, res, relay, browser, SAML_MS / 1000, samlSite(req));
      redirect(res, target);
    } catch (e) {
      failed(req, res, 'saml', e, next, confirm);
    }
    return undefined;
  };
  r.route('GET', '/api/auth/saml/start', async (req, res, { url }) => {
    noStore(res);
    await beginSaml(req, res, safeNext(url.searchParams.get('next')));
  });

  r.route('POST', '/api/auth/saml/acs', async (req, res) => {
    noStore(res);
    let next = '/', redeemed = false, confirm = null;
    try {
      auth.rateLimit('sso:' + limitIp(req), SSO_LIMIT, 10 * 60000);
      const s = await settings.get();
      const form = new URLSearchParams(await readBody(req, 1024 * 1024));
      const relay = String(form.get('RelayState') || '');
      const p = samlPending.peek(relay);
      const cookie = readState(req, relay);
      const spent = () => dropState(req, res, relay, samlSite(req));
      // Nur Antworten auf eine Anmeldung, die dieser Browser selbst begonnen hat (Schutz vor Login-CSRF)
      if (!s.saml.enabled || !p || !cookie || auth.sha256(cookie) !== p.browser) {
        samlPending.take(relay);
        spent();
        return toLogin(res, 'failed');
      }
      ({ next, confirm } = p);
      const id = await saml.finish(s.saml, await baseUrl(req), { SAMLResponse: form.get('SAMLResponse'), RelayState: relay, redeem: () => {
        redeemed = true;
        spent();
        return samlPending.take(relay)?.request; // einmalig, damit ist es auch die Antwort des Anbieters
      }, from: limitIp(req, 3), res });
      if (confirm) return await confirmed(req, res, id, confirm);
      if (!id.allowed) return toLogin(res, 'denied', next);
      await complete(req, res, id, next);
    } catch (e) {
      if (e.status === 429 && !redeemed) return crowdedPage(res, e);
      failed(req, res, 'saml', e, next, confirm);
    }
    return undefined;
  });

  const beginOidc = async (req, res, next, confirm = null) => {
    try {
      auth.rateLimit('sso:' + limitIp(req), SSO_LIMIT, 10 * 60000);
      const s = await settings.get();
      if (!s.oidc.enabled) return confirm ? toHome(res, 'failed') : toLogin(res, 'failed', next);
      const started = await oidc.start(s.oidc, `${await baseUrl(req)}/api/auth/oidc/callback`, next, limitIp(req, 3), confirm);
      setState(req, res, started.state, started.browser, started.ttl);
      redirect(res, started.url);
    } catch (e) {
      failed(req, res, 'oidc', e, next, confirm);
    }
    return undefined;
  };
  r.route('GET', '/api/auth/oidc/start', async (req, res, { url }) => {
    noStore(res);
    await beginOidc(req, res, safeNext(url.searchParams.get('next')));
  });

  // Bestätigen beim Anmeldedienst der laufenden Sitzung. Aufgerufen als Seite, darum führen auch Fehler auf eine Seite.
  r.route('GET', '/api/auth/confirm', async (req, res) => {
    noStore(res);
    const u = await auth.currentUser(req);
    if (!u || u.role === 'guest') return redirect(res, '/login');
    const confirm = { sid: req._sid, userId: String(u.id), since: Date.now() }, method = await auth.sessionMethod(req);
    if (method === 'oidc') return beginOidc(req, res, '/', confirm);
    if (method === 'saml') return beginSaml(req, res, '/', confirm);
    return toHome(res, 'failed');
  });

  r.route('GET', '/api/auth/oidc/callback', async (req, res, { url }) => {
    noStore(res);
    let next = '/', confirm = null;
    try {
      auth.rateLimit('sso:' + limitIp(req), SSO_LIMIT, 10 * 60000);
      const s = await settings.get();
      const state = url.searchParams.get('state') || '';
      const p = oidc.takeState(state, readState(req, state));
      dropState(req, res, state);
      if (!s.oidc.enabled || !p) return toLogin(res, 'failed');
      ({ next, confirm } = p);
      const code = url.searchParams.get('code');
      if (!code) return confirm ? toHome(res, 'failed') : toLogin(res, 'failed', next); // z. B. in Keycloak abgebrochen
      const id = await oidc.finish(s.oidc, code, p);
      if (confirm) return await confirmed(req, res, id, confirm);
      if (!id.allowed) return toLogin(res, 'denied', next);
      await complete(req, res, id, next);
    } catch (e) {
      failed(req, res, 'oidc', e, next, confirm);
    }
    return undefined;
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
        const id = await ldap.lookup(s.ldap, principal, short);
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

module.exports = { register, logoutRedirect, silentProviders: () => [...silent] };
