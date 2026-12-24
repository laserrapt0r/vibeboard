'use strict';
// Antworten eines SAML-Anmeldedienstes: echte mit vielen Gruppen, falsche, wiederholte und übergroße. Unterschrieben wird hier mit einem eigenen Schlüssel.
const assert = require('assert');
const crypto = require('crypto');
const { SignedXml } = require('xml-crypto');
const saml = require('../lib/saml');

const BASE = 'https://board.example', ISSUER = 'https://idp.example';
const pair = () => crypto.generateKeyPairSync('rsa', { modulusLength: 2048 });
const NS = 'xmlns:samlp="urn:oasis:names:tc:SAML:2.0:protocol" xmlns:saml="urn:oasis:names:tc:SAML:2.0:assertion"';
const at = (ms) => new Date(Date.now() + ms).toISOString();

module.exports = async function samlCases() {
  const key = pair(), other = pair();
  const cfg = {
    entryPoint: `${ISSUER}/sso`, issuer: 'vibeboard', idpCert: key.publicKey.export({ type: 'spki', format: 'pem' }),
    attrEmail: 'mail', attrName: 'name', attrGroups: 'groups', requiredGroup: 'gruppe-199', adminGroup: '/leitung',
  };
  const sign = (xml, what, { privateKey }) => {
    const s = new SignedXml({ privateKey: privateKey.export({ type: 'pkcs8', format: 'pem' }), signatureAlgorithm: 'http://www.w3.org/2001/04/xmldsig-more#rsa-sha256', canonicalizationAlgorithm: 'http://www.w3.org/2001/10/xml-exc-c14n#' });
    const xpath = `//*[local-name(.)='${what}']`;
    s.addReference({ xpath, digestAlgorithm: 'http://www.w3.org/2001/04/xmlenc#sha256', transforms: ['http://www.w3.org/2000/09/xmldsig#enveloped-signature', 'http://www.w3.org/2001/10/xml-exc-c14n#'] });
    s.computeSignature(xml, { location: { reference: `${xpath}/*[local-name(.)='Issuer']`, action: 'after' } });
    return s.getSignedXml();
  };
  // separate: jede Gruppe als eigenes Attribut (Keycloak), sonst ein Attribut mit vielen Werten
  const reply = (id, { groups = 200, separate = false, by = key, audience = 'vibeboard', until = 300000, extra = '', whole = false } = {}) => {
    const names = Array.from({ length: groups }, (_, i) => `gruppe-${i}`), value = (g) => `<saml:AttributeValue>${g}</saml:AttributeValue>`;
    const attr = (name, inner) => `<saml:Attribute Name="${name}" NameFormat="urn:oasis:names:tc:SAML:2.0:attrname-format:basic">${inner}</saml:Attribute>`;
    let xml = `<samlp:Response ${NS} ID="_r" Version="2.0" IssueInstant="${at(0)}" Destination="${BASE}/api/auth/saml/acs" InResponseTo="${id}"><saml:Issuer>${ISSUER}</saml:Issuer>`
      + `<samlp:Status><samlp:StatusCode Value="urn:oasis:names:tc:SAML:2.0:status:Success"/></samlp:Status>${extra}<saml:Assertion ID="_a" Version="2.0" IssueInstant="${at(0)}"><saml:Issuer>${ISSUER}</saml:Issuer>`
      + `<saml:Subject><saml:NameID>person-7</saml:NameID><saml:SubjectConfirmation Method="urn:oasis:names:tc:SAML:2.0:cm:bearer"><saml:SubjectConfirmationData InResponseTo="${id}" NotOnOrAfter="${at(until)}" Recipient="${BASE}/api/auth/saml/acs"/></saml:SubjectConfirmation></saml:Subject>`
      + `<saml:Conditions NotBefore="${at(-600000)}" NotOnOrAfter="${at(until)}"><saml:AudienceRestriction><saml:Audience>${audience}</saml:Audience></saml:AudienceRestriction></saml:Conditions>`
      + `<saml:AuthnStatement AuthnInstant="${at(0)}"><saml:AuthnContext><saml:AuthnContextClassRef>urn:oasis:names:tc:SAML:2.0:ac:classes:Password</saml:AuthnContextClassRef></saml:AuthnContext></saml:AuthnStatement>`
      + `<saml:AttributeStatement>${attr('mail', value('erika@example.org'))}${attr('name', value('Erika Müller &amp; Söhne'))}${separate ? names.map((g) => attr('groups', value(g))).join('') : attr('groups', names.map(value).join(''))}</saml:AttributeStatement></saml:Assertion></samlp:Response>`;
    xml = sign(xml, 'Assertion', by);
    return whole ? sign(xml, 'Response', by) : xml;
  };
  const finish = async (xml, { request, wrong = {} } = {}) => saml.finish({ ...cfg, ...wrong }, BASE, { SAMLResponse: Buffer.from(xml).toString('base64'), RelayState: 'r', request, from: 'test' });
  const begin = async () => {
    const { url, request } = await saml.start(cfg, BASE, 'r');
    assert.ok(url.startsWith(cfg.entryPoint) && request.id && !Number.isNaN(Date.parse(request.at)), 'Adresse und Anfrage');
    return request;
  };
  const request = await begin();
  for (const o of [{}, { separate: true }, { whole: true }, { groups: 1000, separate: true }, { groups: 4000 }]) {
    if (o.groups === 4000) { // mehr als ein echter Anbieter schickt: klare Ablehnung statt Rechnen
      await assert.rejects(finish(reply(request.id, o), { request }), /zu vielen Elementen/);
      continue;
    }
    const t = Date.now(), r = await finish(reply(request.id, o), { request });
    assert.deepStrictEqual(r, { provider: 'saml', externalId: 'person-7', email: 'erika@example.org', emailVerified: true, name: 'Erika Müller & Söhne', allowed: true, isAdmin: false }, JSON.stringify(o));
    assert.ok(Date.now() - t < 8000, `Prüfung mit ${JSON.stringify(o)} dauert zu lange: ${Date.now() - t} ms`);
  }
  assert.strictEqual((await finish(reply(request.id, { groups: 3 }), { request })).allowed, false, 'ohne die verlangte Gruppe');

  // Alles, was die Bibliothek prüft, gilt weiter
  const foreign = await begin();
  await assert.rejects(finish(reply(request.id, { by: other }), { request }), /signature/i, 'fremder Schlüssel');
  await assert.rejects(finish(reply(request.id).replace('person-7', 'person-8'), { request }), /signature|digest/i, 'nachträglich geändert');
  await assert.rejects(finish(reply(foreign.id), { request }), /InResponseTo/, 'Antwort auf eine andere Anfrage');
  await assert.rejects(finish(reply(request.id), { request: {} }), /InResponseTo/, 'ohne Anfrage');
  await assert.rejects(finish(reply(request.id, { audience: 'anderer-dienst' }), { request }), /audience/i, 'für einen anderen Dienst');
  await assert.rejects(finish(reply(request.id, { until: -120000 }), { request }), /expired|subject confirmation/i, 'abgelaufen');

  // Übergroßes: gleich abgelehnt, und der Server rechnet nie selbst daran
  const wide = `<samlp:Response ${NS} InResponseTo="${request.id}">${'<a/>'.repeat(50000)}</samlp:Response>`;
  let t = Date.now();
  await assert.rejects(finish(wide, { request }), /zu vielen Elementen/);
  assert.ok(Date.now() - t < 200, `Ablehnen dauert ${Date.now() - t} ms`);
  await assert.rejects(finish('x'.repeat(1024 * 1024), { request }), /zu groß/);
  let longest = 0, last = Date.now();
  const beat = setInterval(() => {
    longest = Math.max(longest, Date.now() - last);
    last = Date.now();
  }, 5);
  await assert.rejects(finish(`<samlp:Response ${NS} InResponseTo="${request.id}">${'<a/>'.repeat(5000)}</samlp:Response>`, { request }));
  clearInterval(beat);
  assert.ok(longest < 400, `der Server steht ${longest} ms still`);

  // Begonnene Anmeldungen: das Älteste weicht, zuerst das desselben Netzes, eingelöst wird einmal
  const { pendingLogins } = require('../lib/pending-logins');
  const p = pendingLogins(60000, { max: 6, perNet: 3 });
  p.add('fremd', 1, 'b');
  for (let i = 0; i < 10; i++) p.add(`a${i}`, i, 'a');
  assert.deepStrictEqual([p.size, p.take('fremd'), p.take('fremd'), p.take('a0'), p.take('a9')], [4, 1, null, null, 9]);
  for (let i = 0; i < 20; i++) p.add(`n${i}`, i, `netz${i}`);
  assert.ok(p.size === 6 && p.take('n19') === 19 && p.take('a8') === null);
  const short = pendingLogins(-1);
  short.add('x', 1);
  assert.strictEqual(short.take('x'), null, 'nach der Frist');
};
if (require.main === module) module.exports().then(() => (console.log('SAML: bestanden'), process.exit(0)), (e) => (console.error(e), process.exit(1)));
