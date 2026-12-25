'use strict';
// Anmeldung über SAML 2.0. Prüfung von Signatur, Gültigkeit und Empfänger übernimmt node-saml, gerechnet wird in lib/saml-worker.js.
const crypto = require('crypto');
const path = require('path');
const { SAML, generateServiceProviderMetadata } = require('@node-saml/node-saml');
const sideProcess = require('./side-process');
const { turns } = require('./gate');

/* Antworten kommen über den Browser, also von beliebiger Seite. Gelesen wird nur, was eine echte Antwort sein kann, und das in einem eigenen Prozess:
   Der Aufwand der Bibliothek wächst mit der Zahl der Elemente schneller als diese. Reichlich bemessen: Tausend Gruppen, jede als eigenes Attribut,
   brauchen rund 300 KB und 4.000 Zeichen „<“. Der Prozess bleibt und prüft eine Antwort nach der anderen, denn sein Start dauert länger als das Prüfen
   und bei Schichtbeginn melden sich viele zugleich an. Eine Herkunft allein belegt höchstens einen der beiden Plätze, solange andere warten. */
const MAX_RESPONSE = 768 * 1024; // Zeichen in Base64
const MAX_MARKUP = 6000;
const MAX_ATTRIBUTES = 12000;
const checker = sideProcess.lasting(path.join(__dirname, 'saml-worker.js'), { memoryMb: 192, ms: 10000, maxOutput: 1024 * 1024 });
const place = turns({ running: 2, few: 1, waiting: 500, queued: 1000, waitMs: 30000, message: 'Gerade melden sich sehr viele an. Bitte versuche es gleich noch einmal.' });

function assertReadable(response) {
  if (typeof response !== 'string' || !response) throw new Error('Antwort fehlt');
  if (response.length > MAX_RESPONSE) throw new Error('Antwort zu groß');
  const xml = Buffer.from(response, 'base64');
  let markup = 0, values = 0;
  for (const c of xml) {
    if (c === 60) markup++; // <
    else if (c === 61) values++; // =
  }
  if (markup > MAX_MARKUP || values > MAX_ATTRIBUTES) throw new Error('Antwort mit zu vielen Elementen');
}

function options(cfg, baseUrl) {
  return {
    entryPoint: cfg.entryPoint,
    issuer: cfg.issuer || baseUrl,
    callbackUrl: `${baseUrl}/api/auth/saml/acs`,
    idpCert: cfg.idpCert,
    audience: cfg.issuer || baseUrl,
    wantAssertionsSigned: true,
    wantAuthnResponseSigned: false,
    validateInResponseTo: 'always',
    requestIdExpirationPeriodMs: 10 * 60000,
    acceptedClockSkewMs: 60000,
    signatureAlgorithm: 'sha256',
    digestAlgorithm: 'sha256',
    identifierFormat: null,
    disableRequestedAuthnContext: true,
  };
}

/** confirm: Die Person soll sich beim Anbieter noch einmal ausweisen, auch wenn sie dort angemeldet ist (ForceAuthn).
 * Beginnt eine Anmeldung: Adresse beim Anbieter und die Anfrage, auf die er antworten muss. Wer sie aufbewahrt, darf sie nur einmal einlösen (redeem in finish). */
async function start(cfg, baseUrl, relayState, { confirm = false } = {}) {
  let request = null;
  const nothing = async () => null;
  const cacheProvider = { saveAsync: async (id, at) => ((request = { id, at }), null), getAsync: nothing, removeAsync: nothing, consumeAsync: nothing };
  const url = await new SAML({ ...options(cfg, baseUrl), forceAuthn: confirm, cacheProvider }).getAuthorizeUrlAsync(relayState, undefined, {});
  if (!request) throw new Error('Anfrage ohne Kennung');
  return { url, request };
}

/**
 * redeem(): löst die begonnene Anmeldung ein und liefert ihre Anfrage, aufgerufen erst mit dem Platz und unmittelbar vor dem Prüfen. Bei Überlast (429)
 * ist sie damit noch nicht verbraucht. from, res: für die Warteschlange (Adresse, Verbindung)
 */
async function finish(cfg, baseUrl, { SAMLResponse, RelayState, redeem, from = '', res = null }) {
  assertReadable(SAMLResponse);
  const leave = await place(from, res);
  let r;
  try {
    const request = redeem();
    if (!request) throw new Error('Anmeldung schon eingelöst oder abgelaufen');
    r = await checker.run({
      options: options(cfg, baseUrl), attrs: { email: cfg.attrEmail, name: cfg.attrName, groups: cfg.attrGroups }, request, response: SAMLResponse, relay: RelayState,
    });
  } finally {
    leave();
  }
  if (r.stopped) throw new Error(r.stopped === 'time' ? 'Prüfung der Antwort dauerte zu lange' : `Prüfung der Antwort abgebrochen (${r.stopped})`);
  if (r.value.refused) throw new Error(r.value.refused);
  const { nameId, email, name } = r.value;
  const groups = r.value.groups.map((g) => g.replace(/^\//, ''));
  const has = (g) => groups.includes(g.replace(/^\//, ''));
  return {
    provider: 'saml', externalId: nameId, ...(r.value.transient ? { byAddress: true } : {}), email, emailVerified: !!cfg.trustEmail, name, authTime: r.value.authTime,
    allowed: !cfg.requiredGroup || has(cfg.requiredGroup),
    isAdmin: cfg.adminGroup ? has(cfg.adminGroup) : undefined,
  };
}

function metadata(cfg, baseUrl) {
  const o = options(cfg, baseUrl);
  return generateServiceProviderMetadata({ issuer: o.issuer, callbackUrl: o.callbackUrl, wantAssertionsSigned: true, identifierFormat: null });
}

async function test(cfg, baseUrl) {
  new crypto.X509Certificate(cfg.idpCert); // wirft bei unlesbarem Zertifikat
  const { url } = await start(cfg, baseUrl, 'test');
  const res = await fetch(url, { redirect: 'manual', signal: AbortSignal.timeout(8000) });
  return [
    { ok: true, text: 'Zertifikat lesbar' },
    { ok: res.status < 500, text: 'Dienst erreichbar', details: { status: res.status } },
    { ok: true, text: 'Dienstkennung', details: { entityId: cfg.issuer || baseUrl, trustEmail: !!cfg.trustEmail, acs: `${baseUrl}/api/auth/saml/acs`, metadata: `${baseUrl}/api/auth/saml/metadata` } },
  ];
}

module.exports = { start, finish, metadata, test, stop: checker.stop };
