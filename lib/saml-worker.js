'use strict';
// Prüft Antworten eines SAML-Anmeldedienstes in einem eigenen Prozess neben dem Server (lib/saml.js hält ihn über lib/side-process.js bereit), eine nach der
// anderen: Die Bibliothek
// liest das ganze Dokument, bevor sie die Unterschrift prüfen kann. Signatur, Fristen, Empfänger und InResponseTo prüft unverändert node-saml.
const { answerMany } = require('./side-process');
const { SAML } = require('@node-saml/node-saml');
const { DOMParser } = require('@xmldom/xmldom');

const ASSERTION_NS = 'urn:oasis:names:tc:SAML:2.0:assertion';
const first = (v) => (Array.isArray(v) ? v[0] : v);

// Anbieter wie Keycloak schicken jede Rolle als eigenes Attribut gleichen Namens; das Profil enthält davon nur eines.
// Daher direkt aus der bereits geprüften Assertion lesen.
function attributeValues(assertionXml, name) {
  const doc = new DOMParser().parseFromString(assertionXml, 'text/xml');
  const out = [];
  for (const a of Array.from(doc.getElementsByTagNameNS(ASSERTION_NS, 'Attribute'))) {
    if (a.getAttribute('Name') !== name) continue;
    for (const v of Array.from(a.getElementsByTagNameNS(ASSERTION_NS, 'AttributeValue'))) out.push(String(v.textContent).trim());
  }
  return out;
}

// Wann sich die Person beim Anbieter ausgewiesen hat, nach unserer Uhr: Verglichen wird mit dem Ausstellen derselben, geprüften Assertion, beides misst die
// Uhr des Anbieters. 0: nicht genannt
function authTime(assertionXml) {
  const doc = new DOMParser().parseFromString(assertionXml, 'text/xml');
  const time = (tag, name) => Date.parse(doc.getElementsByTagNameNS(ASSERTION_NS, tag)[0]?.getAttribute(name) || '');
  return Date.now() - Math.max(0, time('Assertion', 'IssueInstant') - time('AuthnStatement', 'AuthnInstant')) || 0;
}

/** Offen ist hier genau die eine Anfrage, die zu dieser Anmeldung gehört. Einmalig ist sie, weil der Server die Anmeldung vor der Prüfung verbraucht. */
function onlyRequest({ id, at }) {
  let open = id ? at : null;
  const has = (key) => (open && key === id ? open : null);
  const take = async (key) => {
    const v = has(key);
    if (v) open = null;
    return v;
  };
  return { saveAsync: async () => null, getAsync: async (key) => has(key), removeAsync: async (key) => ((await take(key)) ? key : null), consumeAsync: take };
}

async function check({ options, attrs, request, response, relay }) {
  const saml = new SAML({ ...options, cacheProvider: onlyRequest(request) });
  const { profile } = await saml.validatePostResponseAsync({ SAMLResponse: response, RelayState: relay });
  if (!profile || !profile.nameID) throw new Error('Antwort ohne Kennung');
  const nameId = String(profile.nameID);
  return {
    nameId,
    transient: /:transient$/.test(String(profile.nameIDFormat || '')), // Laut Anbieter gilt die Kennung nur für diese eine Anmeldung
    email: String(first(profile[attrs.email]) || profile.email || profile.mail || (nameId.includes('@') ? nameId : '')).trim(),
    name: String(first(profile[attrs.name]) || '').trim(),
    authTime: authTime(profile.getAssertionXml()),
    groups: attributeValues(profile.getAssertionXml(), attrs.groups),
  };
}

answerMany((input) => check(input).catch((e) => ({ refused: String(e?.message || e).slice(0, 500) })));
