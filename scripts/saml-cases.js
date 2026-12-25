'use strict';
// Antworten eines SAML-Anmeldedienstes: echte mit vielen Gruppen, falsche, wiederholte und übergroße. Unterschrieben wird hier mit einem eigenen Schlüssel.
const assert = require('assert');
const crypto = require('crypto');
const path = require('path');
const { EventEmitter } = require('events');
const { Readable } = require('stream');
const { SignedXml } = require('xml-crypto');
const saml = require('../lib/saml');

const BASE = 'https://board.example', ISSUER = 'https://idp.example';
const pair = () => crypto.generateKeyPairSync('rsa', { modulusLength: 2048 });
const NS = 'xmlns:samlp="urn:oasis:names:tc:SAML:2.0:protocol" xmlns:saml="urn:oasis:names:tc:SAML:2.0:assertion"';
const at = (ms) => new Date(Date.now() + ms).toISOString();

// Bleibende Prozesse: Es scheitert nur, was selbst hängt oder abstürzt, und nichts wirkt in den nächsten Auftrag
async function lasting() {
  const side = require('../lib/side-process').lasting(path.join(__dirname, 'side-process-probe.js'), { memoryMb: 32, ms: 3000, maxOutput: 100000, uses: 5 });
  const run = (what, n) => side.run({ what, n }), value = async (what, n) => (await run(what, n)).value;
  const a = await value('ok', 1), b = await value('ok', 2);
  assert.ok(a.pid === b.pid && b.count === 2 && b.n === 2 && side.size === 1, 'derselbe Prozess');
  const [hang, fine] = await Promise.all([run('hang'), run('ok', 3)]);
  assert.ok(hang.stopped === 'time' && fine.value.n === 3, 'nur der hängende scheitert');
  for (const [what, why, n] of [['exit', 'died'], ['fill', 'died'], ['large', 'size', 200000]]) {
    assert.strictEqual((await run(what, n)).stopped, why, what);
    assert.strictEqual((await value('ok', 4)).n, 4, `nach ${what}`);
  }
  assert.strictEqual((await value('large', 90000)).length, 90000);
  const dirty = await value('taint'), clean = await value('ok');
  assert.ok(dirty.admin === true && clean.admin === undefined && clean.pid !== dirty.pid, 'Hinterlassenes erreicht den nächsten nicht');
  const pids = [];
  for (let i = 0; i < 12; i++) pids.push((await value('ok')).pid);
  assert.ok(new Set(pids).size >= 3, 'nach einigen Aufträgen ersetzt');
  // Im Warten beendet, etwa aus Speichernot: der nächste Auftrag gelingt trotzdem
  process.kill(pids.at(-1), 'SIGKILL');
  assert.strictEqual((await value('ok', 9)).n, 9);
  const busy = run('hang');
  side.stop();
  assert.ok((await busy).stopped === 'died' && side.size === 0 && (await run('ok')).stopped, 'beim Beenden bleibt keiner');
}

// Überlast in der Route: kein Fehlversuch im Sicherheitsprotokoll, und dieselbe Antwort gilt danach noch, aber nur einmal
async function route(cfg, reply) {
  const settings = require('../lib/settings'), audit = require('../lib/audit'), identity = require('../lib/identity');
  const real = [[settings, 'get', settings.get], [audit, 'log', audit.log], [identity, 'resolve', identity.resolve], [saml, 'finish', saml.finish]];
  const routes = new Map(), entries = [], ids = [];
  require('../lib/routes/sso').register({ route: (method, at, fn) => routes.set(`${method} ${at}`, fn) });
  settings.get = async () => ({ saml: { ...cfg, enabled: true }, general: { baseUrl: BASE }, security: {} });
  audit.log = (_req, event) => void entries.push(event);
  identity.resolve = async (_req, id) => {
    ids.push(id.externalId);
    throw Object.assign(new Error('gesperrt'), { status: 403, code: 'disabled' });
  };
  const answer = () => Object.assign(new EventEmitter(), {
    head: {}, setHeader(k, v) { this.head[k] = v; }, getHeader(k) { return this.head[k]; }, writeHead(status, head) { Object.assign(this, { status }); Object.assign(this.head, head); return this; }, end(text) { this.text = text; },
  });
  const ask = (o) => ({ headers: { host: 'board.example' }, socket: { remoteAddress: '192.0.2.7' }, ...o });
  try {
    const began = answer();
    await routes.get('GET /api/auth/saml/start')(ask({ method: 'GET' }), began, { url: new URL(`${BASE}/api/auth/saml/start`) });
    const relay = new URL(began.head.Location).searchParams.get('RelayState'), cookie = String(began.head['Set-Cookie']).split(';')[0];
    const { inflateRawSync } = require('zlib');
    const id = inflateRawSync(Buffer.from(new URL(began.head.Location).searchParams.get('SAMLRequest'), 'base64')).toString().match(/ID="([^"]+)"/)[1];
    const form = new URLSearchParams({ RelayState: relay, SAMLResponse: Buffer.from(reply(id)).toString('base64') }).toString();
    const post = async () => {
      const res = answer(), req = Object.assign(Readable.from([Buffer.from(form)]), { method: 'POST', headers: { host: 'board.example', cookie }, socket: { remoteAddress: '192.0.2.7' } });
      await routes.get('POST /api/auth/saml/acs')(req, Object.assign(res, { req }));
      return res;
    };
    saml.finish = async () => { throw Object.assign(new Error('voll'), { status: 429, retryAfter: 5 }); };
    const full = await post();
    assert.ok(full.status === 429 && full.head['Retry-After'] === '5' && !full.head['Set-Cookie'] && !entries.length, `Überlast → ${full.status} ${entries}`);
    saml.finish = real[3][2];
    const second = await post(), third = await post();
    assert.ok(second.status === 302 && /disabled/.test(second.head.Location) && ids.join() === 'person-7' && entries.length === 1, `${second.head.Location} ${ids} ${entries}`);
    assert.ok(/failed/.test(third.head.Location) && ids.length === 1, 'dieselbe Antwort gilt nur einmal');
  } finally {
    for (const [o, k, fn] of real) o[k] = fn;
  }
}

// Bestätigen als ganzer Ablauf: von der Sitzung über die Antwort des Anbieters bis zum Nachweis. slow: um so viel geht dessen Uhr nach
async function confirming(cfg, reply) {
  const settings = require('../lib/settings'), auth = require('../lib/auth'), db = require('../lib/db'), sso = require('../lib/routes/sso');
  const real = [[settings, 'get', settings.get], [auth, 'currentUser', auth.currentUser], [db, 'one', db.one]], routes = new Map(), now = { trustEmail: true, admin: false };
  sso.register({ route: (method, at, fn) => routes.set(`${method} ${at}`, fn) });
  const owners = { 'person-7': 7, fremd: 8 }, mail = { 7: 'Erika@example.org', 8: 'andere@example.org' };
  settings.get = async () => ({ saml: { ...cfg, enabled: true, trustEmail: now.trustEmail }, ldap: {}, general: { baseUrl: BASE }, security: {} });
  db.one = async (text, p) => {
    if (/^SELECT (user_id|u\.\*) FROM user_identities/.test(text)) return owners[p[1]] ? { user_id: owners[p[1]] } : null;
    if (/FROM sessions/.test(text)) return { login_method: 'saml', young: true };
    assert.match(text, /^SELECT 1 AS own FROM users .*external_link_ok/);
    return mail[p[0]].toLowerCase() === p[1].toLowerCase() && (!now.admin || (now.admin === 'freigegeben' && !p[2])) ? { own: 1 } : null;
  };
  const answer = () => Object.assign(new EventEmitter(), {
    head: {}, setHeader(k, v) { this.head[k] = v; }, getHeader(k) { return this.head[k]; }, writeHead(status, head) { Object.assign(this.head, head); return this; }, end() {},
  });
  let n = 0;
  const confirm = async (o, uid = 7) => {
    const token = `sitzung-${++n}`, headers = { host: 'board.example', cookie: `vb_sid=${token}` }, socket = { remoteAddress: `192.0.2.${n}` }, began = answer(), done = answer();
    auth.currentUser = async (req) => ((req._sid = auth.sha256(token)), { id: uid, role: 'user' });
    await routes.get('GET /api/auth/confirm')({ method: 'GET', headers, socket }, began, {});
    const to = new URL(began.head.Location).searchParams, id = require('zlib').inflateRawSync(Buffer.from(to.get('SAMLRequest'), 'base64')).toString().match(/ID="([^"]+)"/)[1];
    const form = new URLSearchParams({ RelayState: to.get('RelayState'), SAMLResponse: Buffer.from(reply(id, o)).toString('base64') }).toString();
    // Zum POST des Anbieters schickt der Browser das Cookie der Sitzung nicht mit
    const req = Object.assign(Readable.from([Buffer.from(form)]), { method: 'POST', headers: { host: 'board.example', cookie: String(began.head['Set-Cookie']).split(';')[0] }, socket });
    await routes.get('POST /api/auth/saml/acs')(req, Object.assign(done, { req }));
    const stale = await auth.staleSession({ headers, socket });
    assert.strictEqual(stale, done.head.Location === '/?confirm=ok' ? null : 'sso');
    return done.head.Location.split('=')[1];
  };
  try {
    assert.strictEqual(await confirm({}), 'ok');
    assert.strictEqual(await confirm({ slow: 200000 }), 'ok', 'die Uhr des Anbieters geht nach');
    assert.strictEqual(await confirm({ age: 600000 }), 'stale');
    assert.strictEqual(await confirm({ person: 'fremd' }), 'other', 'gehört schon jemand anderem, trotz gleicher Adresse');
    // Bei jeder Anmeldung eine neue Kennung: Dann zählt die Adresse, soweit sie auch zum Anmelden reichte
    assert.strictEqual(await confirm({ person: 'einmalig-1' }), 'ok');
    assert.strictEqual(await confirm({ person: 'einmalig-2' }, 8), 'other', 'Adresse eines anderen Kontos');
    assert.strictEqual(await confirm({ person: 'einmalig-3', groups: 3 }), 'other', 'ohne die verlangte Gruppe');
    now.admin = true;
    assert.strictEqual(await confirm({ person: 'einmalig-4' }), 'other', 'Administration ohne Freigabe');
    assert.strictEqual(await confirm({ person: 'einmalig-6', format: 'transient' }), 'other', 'ebenso mit ausgewiesen wechselnder Kennung');
    now.admin = 'freigegeben';
    assert.strictEqual(await confirm({ person: 'einmalig-7' }), 'ok', 'mit Freigabe');
    assert.strictEqual(await confirm({ person: 'einmalig-8', format: 'transient' }), 'other', 'ausgewiesen wechselnd: auch mit Freigabe nicht, wie beim Anmelden');
    assert.strictEqual(await confirm({ format: 'transient' }), 'ok', 'schon verknüpft: gilt weiter');
    assert.strictEqual(await confirm({ groups: 3 }), 'other', 'verknüpft, aber ohne die verlangte Gruppe');
    Object.assign(now, { admin: false, trustEmail: false });
    assert.strictEqual(await confirm({ person: 'einmalig-5' }), 'other', 'Adressen nicht bestätigt');
    assert.strictEqual(await confirm({}), 'ok', 'verknüpft');
    assert.deepStrictEqual(sso.silentProviders(), []);
    assert.strictEqual(await confirm({ mute: true }), 'stale');
    assert.deepStrictEqual(sso.silentProviders(), ['saml']);
  } finally {
    for (const [o, k, fn] of real) o[k] = fn;
  }
}

module.exports = async function samlCases() {
  const key = pair(), other = pair();
  const cfg = {
    entryPoint: `${ISSUER}/sso`, issuer: 'vibeboard', idpCert: key.publicKey.export({ type: 'spki', format: 'pem' }),
    attrEmail: 'mail', attrName: 'name', attrGroups: 'groups', requiredGroup: 'gruppe-199', adminGroup: '/leitung', trustEmail: true,
  };
  const sign = (xml, what, { privateKey }) => {
    const s = new SignedXml({ privateKey: privateKey.export({ type: 'pkcs8', format: 'pem' }), signatureAlgorithm: 'http://www.w3.org/2001/04/xmldsig-more#rsa-sha256', canonicalizationAlgorithm: 'http://www.w3.org/2001/10/xml-exc-c14n#' });
    const xpath = `//*[local-name(.)='${what}']`;
    s.addReference({ xpath, digestAlgorithm: 'http://www.w3.org/2001/04/xmlenc#sha256', transforms: ['http://www.w3.org/2000/09/xmldsig#enveloped-signature', 'http://www.w3.org/2001/10/xml-exc-c14n#'] });
    s.computeSignature(xml, { location: { reference: `${xpath}/*[local-name(.)='Issuer']`, action: 'after' } });
    return s.getSignedXml();
  };
  // separate: jede Gruppe als eigenes Attribut (Keycloak), sonst ein Attribut mit vielen Werten
  const reply = (id, { groups = 200, separate = false, by = key, audience = 'vibeboard', until = 300000, extra = '', whole = false, person = 'person-7', slow = 0, age = 0, mute = false, format = '' } = {}) => {
    const names = Array.from({ length: groups }, (_, i) => `gruppe-${i}`), value = (g) => `<saml:AttributeValue>${g}</saml:AttributeValue>`;
    const attr = (name, inner) => `<saml:Attribute Name="${name}" NameFormat="urn:oasis:names:tc:SAML:2.0:attrname-format:basic">${inner}</saml:Attribute>`;
    let xml = `<samlp:Response ${NS} ID="_r" Version="2.0" IssueInstant="${at(0)}" Destination="${BASE}/api/auth/saml/acs" InResponseTo="${id}"><saml:Issuer>${ISSUER}</saml:Issuer>`
      + `<samlp:Status><samlp:StatusCode Value="urn:oasis:names:tc:SAML:2.0:status:Success"/></samlp:Status>${extra}<saml:Assertion ID="_a" Version="2.0" IssueInstant="${at(-slow)}"><saml:Issuer>${ISSUER}</saml:Issuer>`
      + `<saml:Subject><saml:NameID${format && ` Format="urn:oasis:names:tc:SAML:2.0:nameid-format:${format}"`}>${person}</saml:NameID><saml:SubjectConfirmation Method="urn:oasis:names:tc:SAML:2.0:cm:bearer"><saml:SubjectConfirmationData InResponseTo="${id}" NotOnOrAfter="${at(until)}" Recipient="${BASE}/api/auth/saml/acs"/></saml:SubjectConfirmation></saml:Subject>`
      + `<saml:Conditions NotBefore="${at(-600000)}" NotOnOrAfter="${at(until)}"><saml:AudienceRestriction><saml:Audience>${audience}</saml:Audience></saml:AudienceRestriction></saml:Conditions>`
      + `<saml:AuthnStatement${mute ? '' : ` AuthnInstant="${at(-slow - age)}"`}><saml:AuthnContext><saml:AuthnContextClassRef>urn:oasis:names:tc:SAML:2.0:ac:classes:Password</saml:AuthnContextClassRef></saml:AuthnContext></saml:AuthnStatement>`
      + `<saml:AttributeStatement>${attr('mail', value('erika@example.org'))}${attr('name', value('Erika Müller &amp; Söhne'))}${separate ? names.map((g) => attr('groups', value(g))).join('') : attr('groups', names.map(value).join(''))}</saml:AttributeStatement></saml:Assertion></samlp:Response>`;
    xml = sign(xml, 'Assertion', by);
    return whole ? sign(xml, 'Response', by) : xml;
  };
  const finish = async (xml, { request, wrong = {} } = {}) => saml.finish({ ...cfg, ...wrong }, BASE, { SAMLResponse: Buffer.from(xml).toString('base64'), RelayState: 'r', redeem: () => request, from: 'test' });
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
    const t = Date.now(), { authTime, ...r } = await finish(reply(request.id, o), { request });
    assert.ok(Math.abs(authTime - t) < 60000, `Zeitpunkt der Eingabe: ${authTime}`);
    assert.deepStrictEqual(r, { provider: 'saml', externalId: 'person-7', email: 'erika@example.org', emailVerified: true, name: 'Erika Müller & Söhne', allowed: true, isAdmin: false }, JSON.stringify(o));
    assert.ok(Date.now() - t < 8000, `Prüfung mit ${JSON.stringify(o)} dauert zu lange: ${Date.now() - t} ms`);
  }
  // Kennungen, die laut Anbieter nur für diese Anmeldung gelten, stehen nicht für das Konto
  assert.strictEqual((await finish(reply(request.id, { format: 'transient' }), { request })).transient, true);
  assert.strictEqual((await finish(reply(request.id, { format: 'persistent' }), { request })).transient, undefined);
  assert.strictEqual((await finish(reply(request.id, { groups: 3 }), { request })).allowed, false, 'ohne die verlangte Gruppe');
  // Adressen gelten nur als bestätigt, wenn die Administration das so eingestellt hat
  assert.strictEqual((await finish(reply(request.id), { request, wrong: { trustEmail: false } })).emailVerified, false);
  const asked = async (o) => require('zlib').inflateRawSync(Buffer.from(new URL((await saml.start(cfg, BASE, 'r', o)).url).searchParams.get('SAMLRequest'), 'base64')).toString();
  assert.ok(/ForceAuthn="true"/.test(await asked({ confirm: true })) && !/ForceAuthn/.test(await asked()), 'Bestätigen verlangt eine neue Eingabe');

  // Alles, was die Bibliothek prüft, gilt weiter
  const foreign = await begin();
  await assert.rejects(finish(reply(request.id, { by: other }), { request }), /signature/i, 'fremder Schlüssel');
  await assert.rejects(finish(reply(request.id).replace('person-7', 'person-8'), { request }), /signature|digest/i, 'nachträglich geändert');
  await assert.rejects(finish(reply(foreign.id), { request }), /InResponseTo/, 'Antwort auf eine andere Anfrage');
  await assert.rejects(finish(reply(request.id), { request: {} }), /InResponseTo/, 'ohne Anfrage');
  await assert.rejects(finish(reply(request.id, { audience: 'anderer-dienst' }), { request }), /audience/i, 'für einen anderen Dienst');
  await assert.rejects(finish(reply(request.id, { until: -120000 }), { request }), /expired|subject confirmation/i, 'abgelaufen');

  // Schichtbeginn: viele zugleich hinter einer Adresse, alle kommen durch
  const crowd = await Promise.all(Array.from({ length: 100 }, begin)), since = Date.now();
  const all = await Promise.allSettled(crowd.map((r, i) => finish(reply(r.id, { groups: i % 2 ? 5 : 200 }), { request: r })));
  assert.deepStrictEqual(all.filter((r) => r.status === 'rejected').map((r) => r.reason.message), [], `nach ${Date.now() - since} ms`);
  // Wer nicht mehr an die Reihe kommt, hat seine Anmeldung nicht verbraucht
  let redeemed = 0;
  await assert.rejects(saml.finish(cfg, BASE, { SAMLResponse: 'eA==', RelayState: 'r', redeem: () => redeemed++, from: 'test', res: Object.assign(new EventEmitter(), { destroyed: true }) }), { status: 429 });
  assert.strictEqual(redeemed, 0);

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

  await lasting();
  await route(cfg, reply);
  await confirming(cfg, reply);
  saml.stop();

  // Begonnene Anmeldungen: das Älteste weicht, zuerst das desselben Netzes, eingelöst wird einmal
  const { pendingLogins } = require('../lib/pending-logins');
  const p = pendingLogins(60000, { max: 6, perNet: 3 });
  p.add('fremd', 1, 'b');
  for (let i = 0; i < 10; i++) p.add(`a${i}`, i, 'a');
  assert.deepStrictEqual([p.size, p.peek('fremd'), p.take('fremd'), p.take('fremd'), p.take('a0'), p.take('a9')], [4, 1, 1, null, null, 9]);
  for (let i = 0; i < 20; i++) p.add(`n${i}`, i, `netz${i}`);
  assert.ok(p.size === 6 && p.take('n19') === 19 && p.take('a8') === null);
  const short = pendingLogins(-1);
  short.add('x', 1);
  assert.ok(short.peek('x') === null && short.take('x') === null, 'nach der Frist');
};
if (require.main === module) module.exports().then(() => (console.log('SAML: bestanden'), process.exit(0)), (e) => (console.error(e), process.exit(1)));
