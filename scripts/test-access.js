'use strict';
// Prüft die Zugriffsrechte der laufenden Anwendung: Alle Routen werden aus dem Router gelesen und mit jeder Rolle aufgerufen.
// Neue Routen sind dadurch automatisch erfasst. Aufruf: DATABASE_URL=postgres://… npm run test:access
const { spawn } = require('child_process');
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const { Client } = require('pg');
const credentialCases = require('./credentials-cases');
const rights = require('./rights-cases');
const { dataCases } = require('./data-live-cases');
const { cardFiles } = require('./card-file-cases');

const PORT = Number(process.env.ACCESS_PORT) || 3399;
const BASE = `http://127.0.0.1:${PORT}`;
const PASSWORD = 'Rechte-Pruefung-2026';
const ROOT = path.join(__dirname, '..');

// Testmarken: dürfen außerhalb der Berechtigten in keiner Antwort stehen
const SECRET = { concealed: 'MARKE-VERBORGEN-7f3a', priv: 'MARKE-PRIVAT-91c2', token: 'MARKE-TOKEN-55de', file: 'MARKE-DATEI-20ab', template: 'MARKE-EIGENES-c4e1', image: 'MARKE-BILD-a7d2' };
// Chat-Nachrichten sehen alle mit Zugriff auf das Board, Fremde und Abgemeldete nie
const CHAT_MARK = 'MARKE-CHAT-b83d';

// Öffentlich mit Begründung. Eine neue Route gehört nur nach bewusster Entscheidung hierher.
const PUBLIC = new Map(Object.entries({
  'GET /api/config': 'Anmeldeseite braucht Einstellungen, keine Geheimnisse',
  'GET /api/branding/logo': 'Logo der Installation, steht auch auf der Anmeldeseite',
  'GET /api/legal': 'Impressum und Datenschutz sind öffentlich',
  'GET /api/legal/:kind': 'Impressum und Datenschutz sind öffentlich',
  'GET /api/guest/:token': 'Gastlink, geschützt durch das Token',
  'POST /api/guest/join': 'Gastlink, geschützt durch das Token',
  'GET /api/embed': 'Einbettung, geschützt durch die Kennung im Kopf; liefert nur öffentliche Inhalte und liest keine Sitzung, siehe embedding()',
  'POST /api/display/code': 'Gerät ohne Anmeldung holt sich einen Code zum Koppeln; ohne Eingabe an einem Board öffnet er nichts, siehe displays()',
  'GET /api/display': 'gekoppeltes Display, geschützt durch das Geheimnis im Kopf; liefert dasselbe wie eine Einbettung und liest keine Sitzung, siehe displays()',
  'DELETE /api/display': 'das Gerät trennt sich selbst, nur mit seinem Geheimnis; ohne Wirkung ohne Kopplung',
  'POST /api/invites/info': 'Einladung, geschützt durch das Token im Körper',
  'POST /api/auth/login': 'Anmeldung', 'POST /api/auth/login/mfa': 'Anmeldung', 'POST /api/auth/logout': 'Abmeldung ohne Wirkung ohne Sitzung',
  'POST /api/auth/register': 'Registrierung', 'POST /api/auth/verify': 'Token', 'POST /api/auth/verify/info': 'Token', 'POST /api/auth/resend-verification': 'antwortet immer gleich',
  'POST /api/auth/forgot': 'antwortet immer gleich', 'POST /api/auth/reset': 'Token',
  'GET /api/auth/oidc/start': 'Anmeldung', 'GET /api/auth/oidc/callback': 'Anmeldung', 'GET /api/auth/kerberos': 'Anmeldung',
  'GET /api/auth/saml/start': 'Anmeldung', 'POST /api/auth/saml/acs': 'Anmeldung', 'GET /api/auth/saml/metadata': 'Anmeldung',
  'GET /api/auth/confirm': 'führt ohne Sitzung zur Anmeldeseite',
}));
// Für alle Angemeldeten lesbar, auch für Fremde: gilt für die ganze Instanz, nicht für ein Board
const INSTANCE_READ = new Map(Object.entries({
  'GET /api/shape-packs/:pid': 'Eigene Formenpakete sind wie die mitgelieferten Symbole für alle da, Boards zeigen sie jedem, der sie sehen darf',
}));
// Für angemeldete Fremde bewusst offen: Zugriff anfragen. Verrät nur, was „kein Zugriff“ statt „nicht gefunden“ ohnehin zeigt, siehe accessRequests()
const STRANGER_ALLOWED = new Map(Object.entries({
  'GET /api/boards/:id/access-request': 'eigene offene Anfrage, ohne Name und Inhalt des Boards',
  'POST /api/boards/:id/access-request': 'Zugriff anfragen ist gerade für Personen ohne Zugriff gedacht',
  'DELETE /api/boards/:id/access-request': 'eigene Anfrage zurückziehen',
  'POST /api/announcements/:aid/dismiss': 'blendet nur für einen selbst aus und antwortet auch bei unbekannten gleich, siehe admin-cases.js',
}));
// Änderungen, die auch mit Ansehen- oder Gast-Rolle erlaubt sind, weil sie das Board nicht ändern
const READ_ROLE_WRITES = new Map(Object.entries({
  'POST /api/boards/:id/duplicate': 'legt eine eigene Kopie an, siehe duplicates()',
  'POST /api/boards/:id/synced': 'Kennung für eine synchronisierte Kopie; ändert das Board nicht und gewährt niemandem etwas, Gäste prüft syncedCopies()',
  'DELETE /api/boards/:id/members/:uid': 'nur sich selbst entfernen; der Test nutzt eine fremde Kennung',
  'POST /api/boards/:id/access-request': 'mehr Rechte anfragen ändert das Board nicht; Gäste prüft accessRequests()',
  'DELETE /api/boards/:id/access-request': 'nur die eigene Anfrage; Gäste prüft accessRequests()',
  'POST /api/boards/:id/chat/read': 'nur der eigene Lesestand im Chat, siehe chat()',
  'PUT /api/boards/:id/favorite': 'nur für einen selbst; Gäste prüft organize()',
  'DELETE /api/boards/:id/favorite': 'nur für einen selbst; Gäste prüft organize()',
  'PUT /api/boards/:id/comment-follows': 'nur für einen selbst; Gäste prüft commentExtras()',
  'PUT /api/boards/:id/comment-marks': 'nur für einen selbst; Gäste prüft collaboration()',
  'PUT /api/boards/:id/follow': 'nur für einen selbst; Gäste prüft boardFollows()',
}));
// Chat: schreiben und reagieren ab Kommentieren. Ändern und Löschen stehen bewusst nicht hier: Der Durchlauf versucht es an einer fremden Nachricht.
const CHAT_WRITES = ['POST /api/boards/:id/chat', 'POST /api/boards/:id/chat/:mid/reactions'];
// Zusätzlich für die Rolle Kommentieren: bewusst erlaubt
const COMMENTER_WRITES = new Set([...CHAT_WRITES, 'POST /api/boards/:id/comment-images', 'POST /api/boards/:id/comment-voice', 'POST /api/boards/:id/recordings', 'POST /api/boards/:id/recordings/camera', 'POST /api/boards/:id/reviews/:rid/decision', 'POST /api/boards/:id/ops', 'POST /api/boards/:id/signal']);
// Gaststufe „Beiträge“: Nur diese Änderungen kommen überhaupt an, was sie bewirken dürfen, prüft contributions()
const CONTRIBUTOR_WRITES = new Set([...CHAT_WRITES, 'POST /api/boards/:id/comment-images', 'POST /api/boards/:id/ops', 'POST /api/boards/:id/signal']);
// Nur der Besitzer, auch nicht die Rolle Bearbeiten
const OWNER_ONLY = [
  ['GET', '/api/boards/:id/displays'], ['POST', '/api/boards/:id/displays', {}], ['DELETE', '/api/boards/:id/displays/:did'],
  ['GET', '/api/boards/:id/embeds'], ['POST', '/api/boards/:id/embeds', {}], ['DELETE', '/api/boards/:id/embeds/:eid'], ['PUT', '/api/boards/:id/conference', { url: null }],
  ['DELETE', '/api/boards/:id'], ['POST', '/api/boards/:id/members', { email: 'stranger@example.org', role: 'viewer' }], ['PATCH', '/api/boards/:id/members/:uid', { role: 'owner' }],
  ['GET', '/api/boards/:id/guest-links'], ['POST', '/api/boards/:id/guest-links', {}], ['PATCH', '/api/boards/:id', { linkAccess: 'edit' }],
  ['PATCH', '/api/boards/:id', { linkPassword: 'Laterne-im-Wind-4' }], ['PATCH', '/api/boards/:id', { linkPassword: null }], ['PATCH', '/api/boards/:id', { editorsManage: true }], ['PATCH', '/api/boards/:id', { copyPolicy: 'all' }], ['PATCH', '/api/boards/:id', { aiOff: true }],
  ['PATCH', '/api/boards/:id/guest-links/:lid', { password: null }], ['DELETE', '/api/boards/:id/pending/:pid'], ['GET', '/api/boards/:id/share-candidates'],
  ['POST', '/api/boards/:id/owner', { userId: '1' }], ['GET', '/api/boards/:id/access-requests'], ['POST', '/api/boards/:id/access-requests/:qid', { action: 'grant', role: 'editor' }],
  ['POST', '/api/boards/:id/archive'], ['DELETE', '/api/boards/:id/archive'],
  ['GET', '/api/boards/:id/template-links'], ['POST', '/api/boards/:id/template-links', {}], ['DELETE', '/api/boards/:id/template-links/:lid'],
  ['GET', '/api/boards/:id/class'], ['PUT', '/api/boards/:id/class', { classId: null }],
  ['POST', '/api/boards/:id/members/bulk', { userIds: ['1'], role: 'viewer' }],
];
// Auf archivierten Boards bewusst nicht gesperrt. Alles andere muss der Server auch dem Besitzer verweigern, siehe archive().
const ARCHIVE_ALLOWED = new Map(Object.entries({
  'DELETE /api/boards/:id': 'in den Papierkorb legen',
  'POST /api/boards/:id/archive': 'schon archiviert, ohne Wirkung', 'DELETE /api/boards/:id/archive': 'zurückholen',
  'PUT /api/boards/:id/favorite': 'persönlich', 'DELETE /api/boards/:id/favorite': 'persönlich', 'POST /api/boards/:id/chat/read': 'eigener Lesestand',
  'PUT /api/boards/:id/comment-follows': 'persönlich', 'PUT /api/boards/:id/comment-marks': 'persönlich',
  'PUT /api/boards/:id/follow': 'persönlich',
  'POST /api/boards/:id/unlock': 'eigener Zugang zum Lesen; der Besitzer braucht kein Kennwort',
  'DELETE /api/boards/:id/news/:nid': 'eigenen Text zurücknehmen',
  'PUT /api/boards/:id/class': 'archivierte Boards bleiben lesbar und damit schutzbedürftig',
  'POST /api/boards/:id/synced': 'Kennung für eine synchronisierte Kopie, ändert das Board nicht',
  'POST /api/boards/:id/duplicate': 'neues Board', 'POST /api/boards/:id/versions/:vid/copy': 'neues Board', 'POST /api/boards/:id/next-retro': 'neues Board',
  'DELETE /api/boards/:id/members/:uid': 'Freigabe entziehen', 'DELETE /api/boards/:id/pending/:pid': 'Einladung zurückziehen', 'DELETE /api/boards/:id/guest-links/:lid': 'Gastlink entziehen', 'DELETE /api/boards/:id/embeds/:eid': 'Einbettung widerrufen',
  'DELETE /api/boards/:id/template-links/:lid': 'Vorlagenlink widerrufen', 'DELETE /api/boards/:id/displays/:did': 'Display trennen',
  'DELETE /api/boards/:id/access-request': 'eigene Anfrage zurückziehen', 'POST /api/boards/:id/signal': 'flüchtig, ändert nichts; ohne Verbindung ohnehin 409',
}));
// Im Inkognito-Modus bleibt nur lesbar, was nichts Neues über Personen verrät. Alles andere muss gesperrt sein, siehe incognito().
const INCOGNITO_READABLE = new Map(Object.entries({
  '': 'Name, Rolle und Einstellungen', '/events': 'Verbindung; ohne Anwesende', '/poll': 'nur die eigene Verbindung', '/activity': 'im Modus ohne Namen',
  '/versions': 'Neues entsteht im Modus nur von selbst', '/previous-actions': 'andere Boards', '/polls': 'frühere Ergebnisse, neue sind gesperrt',
  '/members': 'Zugriff vergibt nur der Besitzer', '/share-candidates': 'Konten, kein Bezug zum Board', '/access-request': 'eigene Anfrage', '/access-requests': 'wer anfragt, zeigt sich bewusst; steht im Dialog',
  '/slide-notes': 'ohne Namen', '/thumb': 'Bild', '/reviews': 'von vorher, neue sind gesperrt', '/chat': 'von vorher, neue sind gesperrt', '/comment-follows': 'eigene Einstellung', '/comment-marks': 'eigene Einstellung', '/follow': 'eigene Einstellung',
  '/comment-images/:iid': 'von vorher', '/comment-voice/:iid': 'von vorher, neue sind gesperrt', '/tracker': 'Verbindung zum Aufgabensystem', '/guest-links': 'ohne Zahl der Gäste', '/embeds': 'Einbettungen des Besitzers', '/displays': 'nur für Besitzer; koppeln ist im Modus gesperrt', '/board-notes': 'nennt niemanden', '/docs/:eid': 'nennt niemanden', '/synced': 'nennt niemanden', '/synced/:ref': 'nennt niemanden', '/template-links': 'ohne Namen, zum Widerrufen', '/conference': 'steht im Dialog als nicht verborgen',
  '/recordings': 'von vorher', '/recordings/:rid': 'von vorher', '/recordings/:rid/audio': 'von vorher', '/files': 'von vorher', '/files/:fid': 'von vorher', '/files/:fid/view': 'von vorher', '/files/:fid/media': 'von vorher', '/files/:fid/pdf': 'von vorher', '/files/:fid/info': 'von vorher', '/files/:fid/preview': 'von vorher',
}));
// Geben ohne Objekt-Bezug bewusst 404 auch für Berechtigte (kein Testinhalt vorhanden)
const NO_FIXTURE = new Set(['GET /api/boards/:id/synced/:ref', 'GET /api/admin/hold-export/:ticket', 'GET /api/embed', 'GET /api/display', 'GET /api/folder-copies/:job', 'GET /api/boards/:id/recordings/:rid/audio', 'GET /api/boards/:id/poll', 'GET /api/boards/:id/files/:fid/preview', 'GET /api/boards/:id/files/:fid/pdf', 'GET /api/guest/:token', 'GET /api/invites/:token', 'GET /api/legal/:kind']);
const PNG = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAoAAAAKCAYAAACNMs+9AAAAFUlEQVR42mNk+M9Qz0AEYBxVSFIhAJbzBA3rQ8u4AAAAAElFTkSuQmCC';
// Routen, die ohne passenden Inhalt schon an der Eingabe scheitern würden, statt an den Rechten
const BODY = { 'POST /api/boards/:id/ops': { clientId: 'zugriffsprobe0001', ops: [] } };

let failures = 0, checks = 0;
const fail = (msg) => {
  failures++;
  console.error('✗ ' + msg);
};
// Steht genau dieser Wert (oder Feldname) irgendwo in der Antwort? Kurze Kennungen nie im Rohtext suchen: Sie stecken zufällig in Marken.
const mentions = (v, id) => (v && typeof v === 'object' ? Object.entries(v).some(([k, x]) => k === id || mentions(x, id)) : v === id);
const check = (ok, msg) => {
  checks++;
  if (!ok) fail(msg);
};

class Person {
  constructor(name) {
    this.name = name;
    this.cookie = '';
  }

  // Offene Streams liefern sofort Kopfzeilen und laufen weiter: Dann zählt, was bis zur Frist ankam
  async call(method, url, body) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 5000);
    try {
      const r = await fetch(BASE + url, {
        method, redirect: 'manual', signal: controller.signal,
        headers: { 'X-Vibeboard': '1', 'Content-Type': 'application/json', ...(this.cookie ? { Cookie: this.cookie } : {}) },
        body: body === undefined ? undefined : JSON.stringify(body),
      });
      for (const h of r.headers.getSetCookie()) if (/^(__Host-)?vb_sid=/.test(h)) this.cookie = h.split(';')[0];
      let text = '';
      const stream = /event-stream/.test(r.headers.get('content-type') || '');
      if (stream) {
        const reader = r.body.getReader();
        const deadline = Date.now() + 700;
        while (Date.now() < deadline) {
          const next = await Promise.race([reader.read(), new Promise((res) => setTimeout(() => res(null), Math.max(1, deadline - Date.now())))]);
          if (!next || next.done) break;
          text += Buffer.from(next.value).toString();
        }
        controller.abort();
      } else text = await r.text();
      return {
        status: r.status, text,
        get data() {
          try {
            return JSON.parse(text);
          } catch {
            return null; // keine JSON-Antwort
          }
        },
      };
    } catch (e) {
      return { status: 0, text: '', error: e.message };
    } finally {
      clearTimeout(timer);
    }
  }

  async json(method, url, body) {
    const r = await this.call(method, url, body);
    let data = null;
    try {
      data = JSON.parse(r.text);
    } catch {
      /* keine JSON-Antwort */
    }
    if (r.status >= 400) throw new Error(`${this.name}: ${method} ${url} → ${r.status} ${r.text.slice(0, 160)}`);
    return data;
  }
}

function routes() {
  const { Router } = require('../lib/router');
  const router = new Router();
  for (const f of fs.readdirSync(path.join(ROOT, 'lib/routes'))) {
    const mod = require(path.join(ROOT, 'lib/routes', f));
    if (mod.register) mod.register(router);
  }
  return router.routes.map((r) => ({ method: r.method, pattern: r.pattern, key: `${r.method} ${r.pattern}` }));
}

// Der Server legt keine Felder wie „hidden“ an: Wer sie prüft, prüft nichts
function staticChecks() {
  for (const dir of ['lib', 'lib/routes']) {
    for (const f of fs.readdirSync(path.join(ROOT, dir)).filter((n) => n.endsWith('.js'))) {
      const text = fs.readFileSync(path.join(ROOT, dir, f), 'utf8');
      text.split('\n').forEach((line, i) => {
        checks++;
        if (/(?<![.\w])(el|card|e|element)\.hidden\b/.test(line)) fail(`${dir}/${f}:${i + 1}: „hidden“ ist im Server nie gesetzt – boards.canSeeElement verwenden`);
      });
    }
  }
}

async function start(env = {}, fresh = true) {
  const url = new URL(process.env.DATABASE_URL);
  const db = url.pathname.slice(1);
  const admin = new Client({ connectionString: process.env.DATABASE_URL.replace(/\/[^/]*$/, '/postgres') });
  await admin.connect();
  if (fresh) {
    await admin.query(`DROP DATABASE IF EXISTS ${db}`);
    await admin.query(`CREATE DATABASE ${db}`);
  }
  await admin.end();
  const proc = spawn(process.execPath, ['-r', './scripts/local-cloud.js', 'server.js'], {
    cwd: ROOT, stdio: ['ignore', 'ignore', 'inherit'],
    env: { ...process.env, PORT: String(PORT), HOST: '127.0.0.1', CLAMAV_HOST: '', ADMIN_EMAIL: 'admin@example.org', ADMIN_PASSWORD: PASSWORD, ADMIN_NAME: 'Admin', LOG_LEVEL: 'error', PUBLIC_URL: BASE, CREDENTIALS_KEY: SECRET.token.repeat(4), ...env },
  });
  for (let i = 0; i < 80; i++) {
    const ok = await fetch(BASE + '/healthz').then((r) => r.ok).catch(() => false);
    if (ok) return proc;
    await new Promise((r) => setTimeout(r, 250));
  }
  proc.kill();
  throw new Error('Server startet nicht');
}

const stop = (proc) => new Promise((ok) => (proc.exitCode !== null || proc.signalCode ? ok() : (proc.once('exit', ok), proc.kill())));

async function login(person, email) {
  await person.json('POST', '/api/auth/login', { login: email, password: PASSWORD });
  return person;
}

// Board mit Inhalten, die nicht alle sehen dürfen
async function seed(people) {
  const { admin, owner } = people;
  await admin.json('PUT', '/api/admin/settings', {
    security: { requireVirusScan: false }, collab: { guestLinks: true, webhooks: true },
    oidc: { clientSecret: SECRET.token }, ldap: { bindPassword: SECRET.token }, smtp: { pass: SECRET.token },
  });
  const trk = await admin.json('POST', '/api/admin/trackers', { kind: 'jira', name: 'Probe', baseUrl: 'http://127.0.0.1:9/', username: 'x', secret: SECRET.token });
  const id = (await owner.json('POST', '/api/boards', { name: 'Rechte', elements: [
    { id: 'frame1', type: 'frame', x: 0, y: 0, w: 800, h: 500, title: 'Offen', z: 1 },
    { id: 'note1', type: 'sticky', x: 50, y: 50, w: 100, h: 100, text: 'öffentlich', z: 2 },
    { id: 'card1', type: 'card', x: 1000, y: 0, w: 300, h: 140, title: 'Karte', z: 3 },
    { id: 'table1', type: 'table', x: 1400, y: 0, w: 300, h: 100, rows: 1, cols: 1, cells: [['a']], z: 4 },
  ] })).id;
  for (const role of ['editor', 'commenter', 'viewer']) await owner.json('POST', `/api/boards/${id}/members`, { email: `${role}@example.org`, role });
  const { token } = await owner.json('POST', `/api/boards/${id}/guest-links`, { role: 'commenter', days: 7 });
  const guest = new Person('gast');
  await guest.json('POST', '/api/guest/join', { token, name: 'Gast', consent: true });
  people.guest = guest;
  // Die Gaststufe „Beiträge“ ist von Haus aus aus
  const off = await owner.call('POST', `/api/boards/${id}/guest-links`, { role: 'contributor', days: 7 });
  check(off.status === 403, `Stufe „Beiträge“ ohne Einschalten → ${off.status}`);
  await admin.json('PUT', '/api/admin/settings', { collab: { guestContributions: true, guestNoteLimit: 3 } });
  const { token: notes } = await owner.json('POST', `/api/boards/${id}/guest-links`, { role: 'contributor', days: 7 });
  const contributor = new Person('gast-beitraege');
  await contributor.json('POST', '/api/guest/join', { token: notes, name: 'Beitrag', consent: true });
  people.contributor = contributor;
  // Eine Datei in einem verborgenen Bereich
  const up = await fetch(`${BASE}/api/boards/${id}/files`, { method: 'POST', body: '%PDF-1.4 probe', headers: { 'X-Vibeboard': '1', 'Content-Type': 'application/octet-stream', 'X-File-Name': `${SECRET.file}.pdf`, Cookie: owner.cookie } });
  const file = await up.json();
  // Inhalte über die Echtzeit-Verbindung anlegen, wie im Browser
  const client = 'zugriffstest0001';
  await owner.json('GET', `/api/boards/${id}/events?client=${client}&transport=poll`);
  const send = (ops) => owner.json('POST', `/api/boards/${id}/ops`, { clientId: client, ops });
  await send([
    { op: 'upsert', el: { id: 'frameX', type: 'frame', x: 3000, y: 0, w: 800, h: 500, title: 'Verborgener Bereich', concealed: true, z: 5 } },
    { op: 'upsert', el: { id: 'noteX', type: 'sticky', x: 3050, y: 50, w: 100, h: 100, text: SECRET.concealed, z: 6 } },
    { op: 'upsert', el: { id: 'cardX', type: 'card', x: 3200, y: 50, w: 300, h: 140, title: SECRET.concealed, z: 7 } },
    { op: 'upsert', el: { id: 'fileX', type: 'file', x: 3050, y: 200, w: 220, h: 260, fileId: file.id, name: `${SECRET.file}.pdf`, mime: 'application/pdf', size: 14, z: 8 } },
    { op: 'upsert', el: { id: 'linkX', type: 'link', x: 3500, y: 50, w: 200, h: 130, url: `https://a.example/${SECRET.concealed}`, title: SECRET.concealed, description: SECRET.concealed, name: SECRET.concealed, embed: true, z: 9 } },
    { op: 'upsert', el: { id: 'docX', type: 'doc', x: 3300, y: 250, w: 200, h: 200, title: SECRET.concealed, body: { text: `# ${SECRET.concealed}`, runs: [] }, z: 9 } },
  ]);
  // Ein Kommentar mit Bild im verborgenen Bereich; die Marke steht hinter den Bilddaten
  const image = (await uploadImage(owner, id, SECRET.image)).id;
  await send([{ op: 'comment', action: 'add', id: 'bildX', x: 3100, y: 450, text: '', images: [image] }]);
  const sendThumb = (b) => fetch(`${BASE}/api/boards/${b}/thumb`, { method: 'PUT', body: PNG, headers: { 'X-Vibeboard': '1', 'Content-Type': 'text/plain', Cookie: owner.cookie } });
  await sendThumb(id); // im privaten Modus entsteht keines
  await send([{ op: 'privateMode', action: 'start', active: true }]);
  await send([{ op: 'upsert', el: { id: 'noteP', type: 'sticky', x: 1000, y: 300, w: 100, h: 100, text: SECRET.priv, z: 9 } },
    { op: 'upsert', el: { id: 'linkP', type: 'link', x: 1200, y: 300, w: 200, h: 130, url: `https://a.example/${SECRET.priv}`, title: SECRET.priv, description: SECRET.priv, name: SECRET.priv, z: 10 } },
    { op: 'upsert', el: { id: 'docP', type: 'doc', x: 1500, y: 300, w: 200, h: 200, title: SECRET.priv, body: { text: SECRET.priv, runs: [] }, z: 11 } }]);
  await new Promise((r) => setTimeout(r, 300));
  await owner.json('POST', `/api/boards/${id}/reviews`, { elementId: 'fileX', reviewers: [people.ids.owner] });
  await owner.json('POST', `/api/boards/${id}/reviews`, { elementId: 'frame1', reviewers: [people.ids.commenter] });
  const rid = (await owner.json('GET', `/api/boards/${id}/reviews`)).reviews.find((r) => r.elementId === 'frame1').id;
  // Weitere Objekte, damit jede Route einen echten Gegenstand hat
  const vid = (await owner.json('POST', `/api/boards/${id}/versions`, { label: 'Stand' })).id;
  const rec = await owner.json('POST', `/api/boards/${id}/recordings`, { durationMs: 2000, track: [] });
  const team = await owner.json('POST', '/api/teams', { name: 'Team' });
  const folder = await owner.json('POST', '/api/folders', { name: 'Ordner' });
  const template = await owner.json('POST', '/api/templates', { name: 'Vorlage', elements: [{ id: 'a1', type: 'sticky', x: 0, y: 0, w: 10, h: 10, text: SECRET.template }] });
  // Nicht gesendete Sprachnachricht: Die sieht nur, wer sie aufgenommen hat
  await admin.json('PUT', '/api/admin/settings', { collab: { voiceComments: true } });
  const voice = (await sendVoice(owner, id, OGG(SECRET.image))).body.id;
  const area = (await owner.json('POST', '/api/area-templates', { folderId: await folderWith(owner, 'Bereich', [await ownBoard(owner, 'Im Bereich', [{ id: 'a1', type: 'sticky', x: 0, y: 0, w: 10, h: 10, text: SECRET.template }])]), name: `Bereich ${SECRET.template}` })).id;
  const trashed = (await owner.json('POST', '/api/boards', { name: 'Papierkorb', elements: [{ id: 't1', type: 'sticky', x: 0, y: 0, w: 10, h: 10, text: SECRET.template }] })).id;
  await sendThumb(trashed);
  await owner.json('DELETE', `/api/boards/${trashed}`);
  const chat = String((await owner.json('POST', `/api/boards/${id}/chat`, { text: `Nur für das Board ${CHAT_MARK}` })).msg.id);
  return { id, chat, image, voice, area, fid: file.id, rid, tracker: trk.id, vid: String(vid), recording: rec.id, team: team.id || team.team?.id, folder: folder.id || folder.folder?.id, template: template.id, trashed, hold: (await admin.json('POST', '/api/admin/holds', { label: 'Probe', boardId: id })).id };
}

// Bild für einen Kommentar hochladen, wie im Browser: rohe Bilddaten, Maße in der Adresse
async function sendImage(p, board, bytes) {
  const r = await fetch(`${BASE}/api/boards/${board}/comment-images?w=10&h=10`, { method: 'POST', body: bytes, headers: { 'X-Vibeboard': '1', 'Content-Type': 'application/octet-stream', ...(p.cookie ? { Cookie: p.cookie } : {}) } });
  return { status: r.status, body: await r.json().catch(() => ({})) };
}
// Tonaufnahme und Mediendatei: Der Anfang entscheidet über den Typ, abgespielt wird hier nichts
const OGG = (mark = '', size = 64) => Buffer.concat([Buffer.from('OggS\0'), Buffer.alloc(size), Buffer.from(mark)]);
const MP4 = (size = 64, brand = 'isom') => Buffer.concat([Buffer.from([0, 0, 0, 32]), Buffer.from('ftyp' + brand), Buffer.alloc(size, 7)]);
const sendRaw = async (p, url, body, headers = {}) => {
  const r = await fetch(BASE + url, { method: 'POST', body, headers: { 'X-Vibeboard': '1', 'Content-Type': 'application/octet-stream', ...headers, ...(p.cookie ? { Cookie: p.cookie } : {}) } });
  return { status: r.status, body: await r.json().catch(() => ({})) };
};
const sendVoice = (p, board, bytes, ms = 4000) => sendRaw(p, `/api/boards/${board}/comment-voice?ms=${ms}`, bytes);
const sendFile = (p, board, name, bytes) => sendRaw(p, `/api/boards/${board}/files`, bytes, { 'X-File-Name': name });
const range = async (p, url, r) => {
  const a = await fetch(BASE + url, { headers: { ...(r ? { Range: r } : {}), ...(p.cookie ? { Cookie: p.cookie } : {}) } });
  return { status: a.status, head: a.headers, body: Buffer.from(await a.arrayBuffer()) };
};
const folderWith = async (p, name, list) => {
  const { id } = await p.json('POST', '/api/folders', { name });
  for (const b of list) await p.json('PUT', `/api/folders/${id}/boards/${b.id}`);
  return id;
};
const pngBytes = (mark = '') => Buffer.concat([Buffer.from(PNG.split(',')[1], 'base64'), Buffer.from(mark)]);
const uploadImage = async (p, board, mark) => {
  const r = await sendImage(p, board, pngBytes(mark));
  if (r.status !== 201) throw new Error(`Bild hochladen: ${p.name} → ${r.status} ${JSON.stringify(r.body)}`);
  return r.body;
};

// Jede Route bekommt einen echten Gegenstand: Mit erfundenen Kennungen käme ein 404 und bewiese nichts
function fill(r, ids) {
  const p = r.pattern;
  const value = (k) => {
    if (k === 'id') return p.startsWith('/api/trash') ? ids.trashed : ids.id;
    if (k === 'tid') return p.includes('trackers') ? ids.tracker : p.includes('templates') ? ids.template : ids.team;
    if (k === 'fid') return p.startsWith('/api/folders') ? ids.folder : ids.fid;
    if (k === 'rid') return p.includes('recordings') ? ids.recording : ids.rid;
    if (k === 'iid' && p.includes('comment-voice')) return ids.voice;
    if (k === 'eid' && p.includes('/docs/')) return 'docX';
    return { wid: ids.workspace, sec: ids.section, wm: ids.wsMember, hid: ids.hold, bid: ids.id, aid: ids.area, iid: ids.image, mid: ids.chat, vid: ids.vid, eid: 'noteX', kind: 'privacy', uid: ids.uid, pid: ids.pack, opid: ids.ownPack, n: '0', sid: '0123456789abcdef', token: 'x'.repeat(32) }[k] ?? '1';
  };
  const url = p.replace(/:(\w+)/g, (m, k) => encodeURIComponent(value(k)));
  return /\/(events|poll)$/.test(p) ? `${url}?client=sweep${Math.random().toString(36).slice(2, 14)}` : url;
}

// Abgelehnt heißt: Rechte fehlen oder die Verbindung fehlt. 400 oder 500 wären nur ein Zufallstreffer der Eingabeprüfung.
const allowed = (s) => [401, 403, 404, 405, 409, 410].includes(s);
const leaks = (text) => Object.values(SECRET).filter((v) => text.includes(v));
const hasParam = (r) => r.pattern.includes('/:') && !r.pattern.startsWith('/api/admin') && !r.pattern.startsWith('/api/auth');

async function sweep(list, people, ids) {
  const { anon, stranger, viewer, commenter, editor, owner, guest, contributor } = people;
  const rejected = (p, r, s, what) => {
    check(s.status !== 0, `${p.name}: ${r.key} → keine Antwort (${s.error})`);
    check(allowed(s.status), `${what}: ${p.name} ${r.key} → ${s.status}`);
    check(!leaks(s.text).length, `${p.name} sieht Geheimes: ${r.key}`);
    if (p === anon || p === stranger) check(!s.text.includes(CHAT_MARK), `${p.name} sieht den Chat: ${r.key}`);
  };
  for (const r of list) {
    const url = fill(r, ids);
    const write = r.method !== 'GET';
    const body = write ? BODY[r.key] || {} : undefined;
    // Gegenprobe: Mit Berechtigung gibt es diese Route samt Gegenstand wirklich
    if (!write && !NO_FIXTURE.has(r.key)) {
      const who = r.pattern.startsWith('/api/admin') ? people.admin : owner;
      const s = await who.call('GET', url);
      check(s.status !== 0 && s.status !== 404, `Gegenprobe: ${r.key} antwortet dem Berechtigten mit ${s.status}, der Test beweist hier nichts`);
    }
    if (!PUBLIC.has(r.key)) rejected(anon, r, await anon.call(r.method, url, body), 'ohne Anmeldung offen');
    // Fremde: nichts an Objekten anderer
    if (hasParam(r) && !PUBLIC.has(r.key) && !INSTANCE_READ.has(r.key) && !STRANGER_ALLOWED.has(r.key)) rejected(stranger, r, await stranger.call(r.method, url, body), 'fremde Person kommt durch');
    if (r.pattern.startsWith('/api/admin')) {
      for (const p of [stranger, editor]) {
        const s = await p.call(r.method, url, body);
        check(s.status === 403, `Administration offen für ${p.name}: ${r.key} → ${s.status}`);
      }
    }
    if (!write) {
      for (const p of [viewer, commenter, editor, guest, contributor, stranger]) {
        const s = await p.call('GET', fill(r, ids));
        const found = leaks(s.text);
        check(!found.length, `${p.name} sieht Geheimes über ${r.key}: ${found.join(', ')}`);
        if (p === stranger) check(!s.text.includes(CHAT_MARK), `Fremde sehen den Chat über ${r.key}`);
      }
      // Gegenprobe: Lesen darf die Stufe nicht mehr als ein Gast mit Kommentieren
      if (hasParam(r)) {
        const asGuest = await guest.call('GET', fill(r, ids));
        const asContributor = await contributor.call('GET', fill(r, ids));
        check(asGuest.status < 400 || asContributor.status >= 400, `Beiträge liest mehr als ein Gast: ${r.key} → ${asContributor.status}`);
      }
      continue;
    }
    // Lesende Rollen dürfen nichts ändern; jede Antwort wird auch auf Geheimes geprüft
    if (r.pattern.startsWith('/api/boards/:id') && !READ_ROLE_WRITES.has(r.key)) {
      rejected(viewer, r, await viewer.call(r.method, url, body), 'darf ändern');
      // Der Gastlink des Tests erlaubt Kommentieren
      if (!COMMENTER_WRITES.has(r.key)) for (const p of [commenter, guest]) rejected(p, r, await p.call(r.method, url, body), 'darf ändern');
      // Auch was Kommentieren darf (Aufzeichnungen), bleibt der Stufe „Beiträge“ verwehrt
      if (!CONTRIBUTOR_WRITES.has(r.key)) rejected(contributor, r, await contributor.call(r.method, url, body), 'darf ändern');
    }
  }
  for (const [method, pattern, body] of OWNER_ONLY) {
    const s = await editor.call(method, fill({ pattern }, ids), body);
    check(s.status === 403, `Bearbeiten darf, was dem Besitzer vorbehalten ist: ${method} ${pattern} → ${s.status}`);
  }
}

// Kopien dürfen nicht mitnehmen, was die kopierende Person nicht sehen darf
async function duplicates(people, ids) {
  const check2 = async (who, copy, how) => {
    const s = await who.call('GET', `/api/boards/${copy}/events?client=copy${Math.random().toString(36).slice(2, 14)}&transport=poll`);
    check(s.status === 200, `${how}: Kopie nicht lesbar → ${s.status}`);
    check(!leaks(s.text).length, `${how}: Kopie enthält Geheimes`);
    for (const suffix of ['', '/info', '/preview']) {
      const f = await who.call('GET', `/api/boards/${copy}/files/${ids.fid}${suffix}`);
      check(f.status === 404, `${how}: Datei aus verborgenem Bereich in der Kopie → ${f.status}`);
    }
    const img = await who.call('GET', `/api/boards/${copy}/comment-images/${ids.image}`);
    check(img.status === 404, `${how}: Kommentarbild aus verborgenem Bereich in der Kopie → ${img.status}`);
  };
  const a = await people.viewer.json('POST', `/api/boards/${ids.id}/duplicate`, {});
  await check2(people.viewer, a.id, 'Betrachter dupliziert');
  const b = await people.editor.json('POST', `/api/boards/${ids.id}/versions/${ids.vid}/copy`, {});
  await check2(people.editor, b.id, 'Bearbeiten kopiert Version');
  // Die Wiedergabe zeigt denselben Ausschnitt; die Besitzerin sieht ihn ganz
  const seen = await people.editor.call('GET', `/api/boards/${ids.id}/versions/${ids.vid}`), full = await people.owner.call('GET', `/api/boards/${ids.id}/versions/${ids.vid}`);
  check(seen.status === 200 && seen.text.includes('öffentlich') && !Object.values(SECRET).some((s) => seen.text.includes(s)), `Wiedergabe zeigt Bearbeitenden Verborgenes oder Privates (${seen.status})`);
  check(full.status === 200 && full.text.includes(SECRET.concealed), 'Wiedergabe: Gegenprobe der Besitzerin');
  check((await people.viewer.call('GET', `/api/boards/${ids.id}/versions/${ids.vid}`)).status === 403, 'Wiedergabe: Betrachter');
}

// Der Live-Stand der Board-Verbindung: das, was der Browser tatsächlich bekommt
async function liveState(people, ids) {
  for (const name of ['viewer', 'commenter', 'editor', 'guest', 'contributor']) {
    const p = people[name];
    const s = await p.call('GET', `/api/boards/${ids.id}/events?client=probe${name}0000000&transport=poll`);
    check(s.status === 200, `${name} kann das Board nicht öffnen → ${s.status}`);
    const found = leaks(s.text);
    check(!found.length, `${name} bekommt Geheimes im Board-Stand: ${found.join(', ')}`);
  }
  // Gegenprobe: Berechtigte sehen die Marken wirklich, sonst würde dieser Test nichts beweisen
  const own = await people.owner.call('GET', `/api/boards/${ids.id}/events?client=probeowner0000000&transport=poll`);
  check(own.text.includes(SECRET.concealed), 'Gegenprobe: Besitzer sieht den verborgenen Inhalt nicht');
  check(own.text.includes(SECRET.priv), 'Gegenprobe: Private Notiz fehlt beim Besitzer');
  const rev = await people.owner.call('GET', `/api/boards/${ids.id}/reviews`);
  check(rev.text.includes(SECRET.file), 'Gegenprobe: Besitzer sieht die Freigabe der Datei nicht');
  const info = await people.owner.call('GET', `/api/boards/${ids.id}/files/${ids.fid}/info`);
  check(info.text.includes(SECRET.file), 'Gegenprobe: Besitzer sieht die Datei nicht');
  const bad = await people.viewer.call('GET', `/api/boards/${ids.id}/files/${ids.fid}`);
  check(bad.status === 404, `Betrachter lädt Datei aus verborgenem Bereich → ${bad.status}`);
}

// Regeln innerhalb der Board-Operationen, die schon einmal fehlten
async function operations(people, ids) {
  const url = `/api/boards/${ids.id}`;
  const join = async (p) => {
    const client = `ops${p.name}${Math.random().toString(36).slice(2, 12)}`;
    await p.json('GET', `${url}/events?client=${client}&transport=poll`);
    return (ops) => p.json('POST', `${url}/ops`, { clientId: client, ops });
  };
  const state = async () => (await people.owner.call('GET', `${url}/events?client=stand${Math.random().toString(36).slice(2, 12)}&transport=poll`)).text;
  const client = `opsviewer${Math.random().toString(36).slice(2, 12)}`;
  await people.viewer.json('GET', `${url}/events?client=${client}&transport=poll`);
  const refused = await people.viewer.call('POST', `${url}/ops`, { clientId: client, ops: [{ op: 'upsert', el: { id: 'viewerNote', type: 'sticky', x: 0, y: 900, w: 100, h: 100, text: 'von Betrachter' } }] });
  check(refused.status === 403, `Betrachter sendet Operationen → ${refused.status}`);
  check(!(await state()).includes('viewerNote'), 'Betrachter legt über ops ein Element an');
  const editor = await join(people.editor);
  const r = await editor([{ op: 'privateMode', active: false }]);
  check(r.blocked === 'privateMode', 'Bearbeiten deckt fremden privaten Modus auf');
  check((await state()).includes(SECRET.priv) && !(await people.viewer.call('GET', `${url}/events?client=probe${Math.random().toString(36).slice(2, 12)}&transport=poll`)).text.includes(SECRET.priv), 'Private Inhalte nach dem Versuch nicht mehr privat');
  const owner = await join(people.owner);
  await owner([{ op: 'privateMode', active: true, anonymous: false }]);
  await editor([{ op: 'upsert', el: { id: 'fakeNote', type: 'sticky', x: 0, y: 1100, w: 100, h: 100, text: 'x', author: 'Jemand Anderes', anon: true } }]);
  // Feldänderungen unterliegen denselben Regeln wie vollständige Elemente
  await editor([{ op: 'patch', id: 'noteP', set: { x: 1 }, unset: ['text'] }]);
  check((await state()).includes(SECRET.priv), 'Feldänderung an fremdem privatem Element');
  const peek = await editor([{ op: 'patch', id: 'noteP', set: { x: 2 }, unset: [] }, { op: 'patch', id: 'noteX', set: { x: 3060 }, unset: [] }, { op: 'patch', id: 'noteP', set: { priv: null, hidden: false }, unset: ['priv'] }]);
  check(!JSON.stringify(peek).includes(SECRET.priv) && !JSON.stringify(peek).includes(SECRET.concealed), 'Antwort auf Feldänderungen enthält fremde Inhalte');
  check(!(await people.viewer.call('GET', `${url}/events?client=probe${Math.random().toString(36).slice(2, 12)}&transport=poll`)).text.includes(SECRET.priv), 'Feldänderung macht privates Element sichtbar');
  await editor([{ op: 'patch', id: 'fakeNote', set: { author: 'Jemand Anderes', anon: true }, unset: [] }]);
  const full = await state();
  check(!/"id":"fakeNote"[^}]*"author":"Jemand Anderes"/.test(full), 'Fremder Name an einem Element');
}

// Zugriff anfragen und Besitz übertragen: Fremde erfahren weder Name noch Besitzer des Boards, Gäste fragen nicht an
async function accessRequests(people, ids) {
  const url = `/api/boards/${ids.id}`;
  const { stranger, owner } = people;
  // Das Board heißt inzwischen „Umbenannt 2“ (contributions), in der Datenbank bis zum nächsten Speichern noch „Rechte“
  const quiet = (s, what) => check(!/Rechte|Umbenannt/.test(s.text) && !s.text.includes('"owner"') && !leaks(s.text).length, `${what} verrät Name, Besitzer oder Inhalt des Boards`);
  const state = await stranger.call('GET', `${url}/access-request`);
  check(state.status === 200 && JSON.parse(state.text).enabled === true && JSON.parse(state.text).role === null, `Fremde: Stand der Anfrage → ${state.status}`);
  quiet(state, 'Stand der Anfrage');
  const ask = () => stranger.call('POST', `${url}/access-request`, { role: 'editor', message: 'Bitte' });
  const first = await ask();
  check(first.status === 201, `Fremde fragen Zugriff an → ${first.status}`);
  quiet(first, 'Anfrage');
  check((await ask()).status === 409, 'Zweite offene Anfrage derselben Person angenommen');
  for (const p of [people.guest, people.contributor, people.anon]) {
    const s = await p.call('POST', `${url}/access-request`, { role: 'editor' });
    check([401, 403].includes(s.status), `${p.name} fragt Zugriff an → ${s.status}`);
  }
  check((await people.editor.call('POST', `${url}/access-request`, { role: 'editor' })).status === 409, 'Bearbeiten fragt Bearbeiten an');
  // Ablehnen: Die Benachrichtigung nennt weder Board noch Besitzer
  let list = (await owner.json('GET', `${url}/access-requests`)).requests;
  check(list.length === 1 && list[0].user.id === String(people.ids.stranger) && list[0].role === 'editor' && list[0].message === 'Bitte', 'Besitzer sieht die Anfrage nicht');
  await owner.json('POST', `${url}/access-requests/${list[0].id}`, { action: 'deny' });
  const told = await stranger.call('GET', '/api/notifications');
  check(told.text.includes('access_denied'), 'Abgelehnte Anfrage ohne Benachrichtigung');
  quiet(told, 'Benachrichtigung über die Ablehnung');
  check((await stranger.call('GET', url)).status === 403, 'Abgelehnte Anfrage gibt Zugriff');
  // Annehmen mit anderer Rolle als gewünscht
  check((await ask()).status === 201, 'Erneute Anfrage nach Ablehnung nicht möglich');
  list = (await owner.json('GET', `${url}/access-requests`)).requests;
  await owner.json('POST', `${url}/access-requests/${list[0].id}`, { action: 'grant', role: 'viewer' });
  const meta = await stranger.call('GET', url);
  check(meta.status === 200 && JSON.parse(meta.text).role === 'viewer', `Angenommene Anfrage: Rolle → ${meta.status} ${meta.text.slice(0, 80)}`);
  check(!(await owner.json('GET', `${url}/access-requests`)).requests.length, 'Entschiedene Anfrage bleibt offen');
  // Für den Durchlauf aller Routen wieder fremd machen
  await owner.json('DELETE', `${url}/members/${people.ids.stranger}`);
  check((await stranger.call('GET', url)).status === 403, 'Fremde Person nach dem Entfernen nicht mehr fremd');
  // Besitz übertragen: nur an Personen mit Bezug zum Board, bisheriger Besitzer bleibt mit Bearbeiten
  const own = (await owner.json('POST', '/api/boards', { name: 'Übergabe' })).id;
  await owner.json('POST', `/api/boards/${own}/members`, { email: 'editor@example.org', role: 'viewer' });
  check((await owner.call('POST', `/api/boards/${own}/owner`, { userId: people.ids.stranger })).status === 404, 'Besitz an eine Person ohne Bezug zum Board übertragen');
  check((await people.editor.call('POST', `/api/boards/${own}/owner`, { userId: people.ids.editor })).status === 403, 'Mitglied übernimmt Besitz selbst');
  await owner.json('POST', `/api/boards/${own}/owner`, { userId: people.ids.editor });
  check((await people.editor.json('GET', `/api/boards/${own}`)).role === 'owner', 'Neuer Besitzer hat keine Besitzerrechte');
  check((await owner.json('GET', `/api/boards/${own}`)).role === 'editor', 'Bisheriger Besitzer behält nicht „Bearbeiten“');
  check((await owner.call('POST', `/api/boards/${own}/owner`, { userId: people.ids.owner })).status === 403, 'Bisheriger Besitzer überträgt weiter');
  check((await people.editor.call('GET', '/api/notifications')).text.includes('board_owner'), 'Neuer Besitzer ohne Benachrichtigung');
}

// Gaststufe „Beiträge“: Die Gegenprobe führt alles aus, was Bearbeitende dürfen. Dieselben Operationen dürfen von diesem Gast nichts bewirken.
async function contributions(people, ids) {
  const url = `/api/boards/${ids.id}`;
  const join = async (p) => {
    const client = `bei${Math.random().toString(36).slice(2, 14)}`;
    const hello = (await p.json('GET', `${url}/events?client=${client}&transport=poll`)).messages[0];
    return { hello, send: (ops) => p.json('POST', `${url}/ops`, { clientId: client, ops }) };
  };
  const board = async () => (await join(people.owner)).hello.board;
  const guest = await join(people.contributor);
  const editorOps = (n) => [
    { op: 'upsert', el: { id: 'note1', type: 'sticky', x: 50, y: 50, w: 100, h: 100, text: `geändert ${n}`, z: 2 } },
    { op: 'patch', id: 'card1', set: { title: `geändert ${n}` } },
    { op: 'ttext', id: 'note1', field: 'text', ops: [{ p: 0, i: 'x' }], base: guest.hello.seq, opId: `bei${n}1` },
    { op: 'tpatch', id: 'table1', cells: [[0, 0, `geändert ${n}`]] },
    { op: 'tstruct', id: 'table1', action: 'insertRows', at: 0, count: 1 },
    { op: 'upsert', el: { id: `neuFrame${n}`, type: 'frame', x: 0, y: 2000, w: 100, h: 100, title: 'x', z: 20 } },
    { op: 'upsert', el: { id: `neuForm${n}`, type: 'shape', shape: 'rect', x: 0, y: 2000, w: 100, h: 100, z: 21 } },
    { op: 'upsert', el: { id: `neuKarte${n}`, type: 'card', x: 0, y: 2000, w: 100, h: 100, title: 'x', z: 22 } },
    { op: 'rename', name: `Umbenannt ${n}` },
    { op: 'timer', timer: { duration: 60000, running: true } },
    { op: 'voting', voting: { active: true, startedAt: n, votesPerUser: 3 } },
    { op: 'estimation', action: 'start', elId: 'card1' },
    { op: 'retro', action: 'start' },
    { op: 'startView', startView: { x: n, y: 0, w: 100, h: 100 } },
    { op: 'background', background: `#00000${n}` },
    { op: 'clearReactions', ids: ['note1'] },
    { op: 'presentation', action: 'start', slide: { id: null, i: 0, n: 1, x: 0, y: 0, w: 10, h: 10 } },
    { op: 'cardFields', action: 'add', item: { id: `cf_rollen${n}`, name: `Feld ${n}`, type: 'text' } },
    { op: 'layers', action: 'add', item: { id: `l_rollen${n}`, name: `Ebene ${n}` } },
    { op: 'breakout', action: 'start', frames: [`neuFrame${n}`, 'frame1'] },
    { op: 'delete', id: `opfer${n}` },
  ];
  // Vorbereitung und Gegenprobe: Bearbeiten darf das alles wirklich
  const editor = await join(people.editor);
  await editor.send([{ op: 'upsert', el: { id: 'opfer1', type: 'sticky', x: 0, y: 2100, w: 100, h: 100, text: 'bleibt', z: 30 } }, { op: 'upsert', el: { id: 'opfer2', type: 'sticky', x: 0, y: 2100, w: 100, h: 100, text: 'weg', z: 31 } }]);
  const start = await board();
  for (const op of editorOps(1)) {
    const reply = await guest.send([op]);
    check(reply.blocked, `Beiträge: ${op.op} ohne Ablehnung`);
  }
  const after = await board();
  check(JSON.stringify(after.elements) === JSON.stringify(start.elements), 'Beiträge ändert fremde Elemente oder legt andere Arten an');
  check(after.name === start.name && JSON.stringify(after.session) === JSON.stringify(start.session), 'Beiträge ändert Name oder Sitzung');
  await editor.send(editorOps(2));
  const edited = await board();
  check(!edited.elements.opfer2 && edited.elements.neuFrame2 && edited.elements.neuForm2 && edited.elements.neuKarte2 && edited.elements.note1.text !== start.elements.note1.text, 'Gegenprobe: Bearbeiten darf diese Operationen nicht, der Test beweist nichts');
  check(edited.session.cardFields?.length === 1 && edited.session.layers?.length === 1 && edited.session.breakout, 'Gegenprobe: Bearbeiten legt Kartenfelder, Ebenen oder Gruppenarbeit nicht an');
  // Hintergrundfarbe: gilt auch in der Kopie, nur gültige Farben
  check(edited.session.background === '#000002', 'Gegenprobe: Bearbeiten legt die Hintergrundfarbe nicht fest');
  const twin = (await people.editor.json('POST', `${url}/duplicate`, {})).id;
  const painted = (await people.editor.json('GET', `/api/boards/${twin}/events?client=kopie${Date.now()}&transport=poll`)).messages[0].board;
  check(painted.session.background === '#000002', 'Hintergrundfarbe fehlt in der Kopie');
  await people.editor.call('DELETE', `/api/boards/${twin}`);
  await editor.send([{ op: 'background', background: 'url(https://boese.example)' }]);
  check((await board()).session.background === '#000002', 'Ungültige Hintergrundfarbe übernommen');
  await editor.send([{ op: 'background', background: null }]);
  check(!(await board()).session.background, 'Hintergrundfarbe lässt sich nicht entfernen');
  // Startansicht: Zahlen und Frame prüft der Server, Ungültiges lässt sie stehen
  check(edited.session.startView?.x === 2, 'Gegenprobe: Bearbeiten legt die Startansicht nicht fest');
  for (const startView of [{ x: 0, y: 0, w: 0, h: 5 }, { x: 'a', y: 0, w: 5, h: 5 }, { frame: 'gibtEsNicht' }, { frame: 'note1' }, 'x', undefined]) {
    await editor.send([{ op: 'startView', startView }]);
    check((await board()).session.startView?.x === 2, `Startansicht: ungültige Angabe übernommen: ${JSON.stringify(startView)}`);
  }
  await editor.send([{ op: 'startView', startView: { frame: 'neuFrame2', x: 5, extra: 'x' } }]);
  check(JSON.stringify((await board()).session.startView) === '{"frame":"neuFrame2"}', 'Startansicht: Frame falsch gespeichert');
  await editor.send([{ op: 'startView', startView: null }]);
  check((await board()).session.startView === null, 'Startansicht lässt sich nicht entfernen');
  // Eigene Notizen: anlegen, ändern, löschen, höchstens drei, ohne Eigentum im Element
  // Kennung wie im Browser: Eine gelöschte Kennung lässt sich nicht übernehmen, eine selbst gewählte auch nicht
  const ownId = (key = guest.hello.idKey) => {
    const r = crypto.randomBytes(9).toString('base64url');
    return `g${r}${crypto.createHash('sha256').update(`${key}:${r}`).digest('hex').slice(0, 16)}`;
  };
  const own = (id) => ({ op: 'upsert', el: { id, type: 'sticky', x: 0, y: 2300, w: 100, h: 100, text: id, z: 40, ownerId: '1', author: 'Besitzer' } });
  check((await guest.send([own('opfer2')])).blocked === 'contributor', 'Beiträge: gelöschte fremde Kennung übernommen');
  check((await guest.send([own('selbstgewaehlt1')])).blocked === 'contributor', 'Beiträge: frei gewählte Kennung angenommen');
  check((await guest.send([own(ownId('0'.repeat(64)))])).blocked === 'contributor', 'Beiträge: Kennung mit fremdem Schlüssel angenommen');
  const [eig1, eig2, eig3] = [ownId(), ownId(), ownId()];
  for (const id of [eig1, eig2, eig3]) await guest.send([own(id)]);
  check((await guest.send([own(ownId())])).blocked === 'noteLimit', 'Beiträge: Grenze je Gast greift nicht');
  await guest.send([{ op: 'patch', id: eig1, set: { text: 'neu' } }, { op: 'delete', id: eig2 }]);
  // Der private Modus läuft noch: Den Text sieht nur der Gast selbst
  const again = (await join(people.contributor)).hello;
  check(again.board.elements[eig1]?.text === 'neu' && !again.board.elements[eig2] && again.board.elements[eig3], 'Beiträge: eigene Notizen gehen nicht');
  check(!JSON.stringify(await board()).includes('ownerId') && again.board.elements[eig1]?.author !== 'Besitzer', 'Beiträge: Eigentum oder fremder Name am Element');
  check(again.mine.length === 2, 'Beiträge: Der Server kennt die eigenen Notizen nicht');
  // Links setzt die Stufe nicht; der Absender bekommt den gültigen Stand zurück, sonst sähe nur er den Link
  const linked = own(eig1);
  Object.assign(linked.el, { text: 'neu', runs: [{ s: 0, e: 3, b: true, l: 'https://example.org/' }] });
  const sent = await guest.send([linked]);
  const back = (sent.revert || []).find((o) => o.el?.id === eig1)?.el;
  check(back?.runs?.[0]?.b === true && !back.runs[0].l, `Beiträge: Link gesetzt oder Absender nicht berichtigt: ${JSON.stringify(sent)}`);
  // Eine Kommentar-Gegenprobe: Das darf die Stufe
  const beikommentar = ownId();
  const comment = await guest.send([{ op: 'comment', action: 'add', id: beikommentar, x: 0, y: 2500, text: 'Hallo' }]);
  check(!comment.error && (await board()).elements[beikommentar], 'Beiträge: Kommentieren geht nicht');
  check((await guest.send([{ op: 'comment', action: 'add', id: 'opfer2', x: 0, y: 2500, text: 'Hallo' }])).error && !(await board()).elements.opfer2, 'Beiträge: Kommentar unter gelöschter Kennung');
  // Dieselbe Regel für Kommentieren: Sonst wäre ein gelöschter Frame samt Prüfung über einen Kommentar erreichbar
  const commenter = await join(people.commenter);
  const commenterComment = ownId(commenter.hello.idKey);
  check((await commenter.send([{ op: 'comment', action: 'add', id: 'opfer2', x: 0, y: 2500, text: 'Hallo' }])).error && !(await board()).elements.opfer2, 'Kommentieren: Kommentar unter gelöschter Kennung');
  check(!(await commenter.send([{ op: 'comment', action: 'add', id: commenterComment, x: 0, y: 2500, text: 'Hallo' }])).error && (await board()).elements[commenterComment], 'Kommentieren: Eigene Kommentare gehen nicht');
  await editor.send([{ op: 'comment', action: 'add', id: 'teamkommentar', x: 0, y: 2600, text: 'Vom Team' }]);
  for (const action of ['resolve', 'task', 'delete']) {
    const reply = await guest.send([{ op: 'comment', action, id: 'teamkommentar', resolved: true, assigneeId: people.ids.editor }]);
    check(reply.error, `Beiträge: Fremder Kommentar, ${action} ohne Ablehnung`);
  }
  // Abschalten sperrt die Stufe, nicht aber andere Gastlinks
  await people.admin.json('PUT', '/api/admin/settings', { collab: { guestContributions: false } });
  check((await people.contributor.call('GET', url)).status === 401, 'Beiträge: Gast bleibt nach dem Abschalten angemeldet');
  check((await people.guest.call('GET', url)).status === 200, 'Beiträge: Abschalten trifft auch andere Gastlinks');
  await people.admin.json('PUT', '/api/admin/settings', { collab: { guestContributions: true } });
  const { token } = await people.owner.json('POST', `${url}/guest-links`, { role: 'contributor', days: 7 });
  people.contributor = new Person('gast-beitraege');
  await people.contributor.json('POST', '/api/guest/join', { token, name: 'Beitrag', consent: true });
}

// Board-Chat: lesen ab Ansehen, schreiben ab Kommentieren, ändern nur Eigenes, löschen auch Besitzer und Moderierende
async function chat(people, ids) {
  const board = `/api/boards/${ids.id}`;
  const url = `${board}/chat`;
  const { owner, editor, commenter, viewer, guest, contributor, stranger, anon } = people;
  const post = async (p, body) => (await p.json('POST', url, body)).msg;
  const find = async (id, p = owner) => (await p.json('GET', `${url}?limit=200`)).messages.find((m) => m.id === Number(id));
  for (const p of [viewer, commenter, editor, guest, contributor]) check((await p.call('GET', url)).text.includes(CHAT_MARK), `Chat: ${p.name} kann nicht lesen`);
  for (const p of [stranger, anon]) {
    const s = await p.call('GET', url);
    check([401, 403].includes(s.status) && !s.text.includes(CHAT_MARK), `Chat: ${p.name} liest mit → ${s.status}`);
  }
  check((await viewer.call('POST', url, { text: 'x' })).status === 403, 'Chat: Betrachter schreibt');
  check((await viewer.call('POST', `${url}/${ids.chat}/reactions`, { emoji: '👍', on: true })).status === 403, 'Chat: Betrachter reagiert');
  // Name und Zuordnung bestimmt der Server
  const fromGuest = await post(guest, { text: 'Hallo', author: 'owner', uid: people.ids.owner });
  check(fromGuest.author === 'Gast (Gast)' && fromGuest.uid !== String(people.ids.owner), `Chat: Gast schreibt unter fremdem Namen (${fromGuest.author})`);
  check((await post(contributor, { text: 'Hallo' })).author === 'Beitrag (Gast)', 'Chat: Stufe „Beiträge“ kann nicht schreiben');
  check((await editor.call('POST', url, { text: '   ' })).status === 400, 'Chat: leere Nachricht angenommen');
  check((await editor.call('POST', url, { text: 'x'.repeat(4001) })).status === 400, 'Chat: überlange Nachricht angenommen');
  // Dieselbe Kennung noch einmal: keine zweite Nachricht
  const key = `chat${Math.random().toString(36).slice(2, 12)}`;
  check((await post(editor, { text: 'einmal', key })).id === (await post(editor, { text: 'einmal', key })).id, 'Chat: wiederholtes Senden verdoppelt die Nachricht');
  // Nachrichten eines anderen Boards sind über dieses Board nicht erreichbar
  const other = (await editor.json('POST', '/api/boards', { name: 'Anderes' })).id;
  check((await editor.call('POST', `/api/boards/${other}/chat`, { text: 'x', replyTo: Number(ids.chat) })).status === 409, 'Chat: Antwort zitiert eine Nachricht eines anderen Boards');
  for (const [method, path] of [['PATCH', ''], ['DELETE', ''], ['POST', '/reactions']]) {
    const s = await editor.call(method, `/api/boards/${other}/chat/${ids.chat}${path}`, { text: 'x', emoji: '👍' });
    check(s.status === 404, `Chat: ${method} über ein anderes Board → ${s.status}`);
  }
  // Ändern, erwähnen, antworten, löschen
  const secret = `Entwurf ${Math.random().toString(36).slice(2)}`;
  const mine = await post(commenter, { text: `@editor ${secret}` });
  check(mine.mentions.some((m) => m.id === String(people.ids.editor)), 'Chat: Erwähnung nicht erkannt');
  check((await editor.call('GET', '/api/notifications')).text.includes(secret), 'Chat: Erwähnung ohne Benachrichtigung');
  for (const p of [owner, editor, guest]) check((await p.call('PATCH', `${url}/${mine.id}`, { text: 'fremd' })).status === 403, `Chat: ${p.name} ändert eine fremde Nachricht`);
  for (const p of [editor, guest, contributor]) check((await p.call('DELETE', `${url}/${mine.id}`)).status === 403, `Chat: ${p.name} löscht eine fremde Nachricht`);
  const edited = (await commenter.json('PATCH', `${url}/${mine.id}`, { text: `@editor ${secret} neu` })).msg;
  check(edited.text.endsWith('neu') && edited.editedAt && edited.rev > mine.rev, 'Chat: Eigene Nachricht lässt sich nicht ändern');
  const answer = await post(guest, { text: 'Antwort', replyTo: mine.id });
  check(answer.reply.id === mine.id && answer.reply.text.includes(secret), 'Chat: Antwort ohne Bezug');
  check((await commenter.call('GET', '/api/notifications')).text.includes('chat_reply'), 'Chat: Antwort ohne Benachrichtigung');
  const liked = (await guest.json('POST', `${url}/${mine.id}/reactions`, { emoji: '👍', on: true })).msg;
  check(Object.values(liked.reactions['👍'] || {}).join() === 'Gast (Gast)', 'Chat: Reaktion fehlt oder trägt einen falschen Namen');
  check((await guest.call('POST', `${url}/${mine.id}/reactions`, { emoji: '<b>', on: true })).status === 400, 'Chat: beliebige Reaktion angenommen');
  // Ein verbundener Browser erfährt vom Löschen, der Inhalt ist überall weg
  const client = `chat${Math.random().toString(36).slice(2, 14)}`;
  await viewer.json('GET', `${board}/events?client=${client}&transport=poll`);
  await owner.json('DELETE', `${url}/${mine.id}`);
  const live = (await viewer.json('GET', `${board}/poll?client=${client}`)).messages.filter((m) => m.type === 'chatMsg');
  check(live.some((m) => m.msg.id === mine.id && m.msg.deleted), 'Chat: Löschen kommt nicht in Echtzeit an');
  const all = (await owner.call('GET', `${url}?limit=200`)).text;
  check(!all.includes(secret), 'Chat: gelöschter Text steht noch im Verlauf oder in einem Zitat');
  const gone = await find(mine.id);
  check(gone.deleted && !gone.author && !gone.uid && !Object.keys(gone.reactions).length, 'Chat: gelöschte Nachricht verrät noch Name oder Reaktionen');
  check(!(await editor.call('GET', '/api/notifications')).text.includes(secret), 'Chat: Benachrichtigung überlebt das Löschen');
  check((await commenter.call('PATCH', `${url}/${mine.id}`, { text: 'zurück' })).status === 404, 'Chat: gelöschte Nachricht lässt sich ändern');
  // Moderierende dürfen fremde Nachrichten löschen, solange die Moderation läuft
  const lead = `chat${Math.random().toString(36).slice(2, 14)}`;
  const target = await post(commenter, { text: 'für die Moderation' });
  const moderate = async (op) => {
    await owner.json('GET', `${board}/events?client=${lead}&transport=poll`);
    await owner.json('POST', `${board}/ops`, { clientId: lead, ops: [{ op: 'moderation', ...op }] });
  };
  await moderate({ active: true });
  await moderate({ addFacilitator: String(people.ids.editor) });
  check((await editor.call('DELETE', `${url}/${target.id}`)).status === 200, 'Chat: Moderierende können nicht löschen');
  await moderate({ active: false });
  // Wer verborgene Bereiche nun nicht mehr sieht, wird kurz darauf neu verbunden: abwarten, sonst träfe es den nächsten Abschnitt
  await new Promise((r) => setTimeout(r, 600));
  // Lesestand und Seiten
  const page = await viewer.json('GET', `${url}?limit=2`);
  check(page.messages.length === 2 && page.more && page.unread > 0, 'Chat: Seite oder Zähler falsch');
  const older = await viewer.json('GET', `${url}?limit=2&before=${page.messages[0].id}`);
  check(older.messages.length > 0 && older.messages.every((m) => m.id < page.messages[0].id), 'Chat: ältere Seite falsch');
  await viewer.json('POST', `${url}/read`, { lastId: page.messages[1].id });
  check((await viewer.json('GET', url)).unread === 0 && (await commenter.json('GET', url)).lastRead === 0, 'Chat: Lesestand falsch oder für andere gesetzt');
  // Kopien beginnen mit leerem Chat
  const copy = (await editor.json('POST', `${board}/duplicate`, {})).id;
  check(!(await editor.json('GET', `/api/boards/${copy}/chat`)).messages.length, 'Chat: Kopie enthält Nachrichten');
  // Abschalten
  await people.admin.json('PUT', '/api/admin/settings', { collab: { chat: false } });
  const off = await owner.call('GET', url);
  check(off.status === 403 && !off.text.includes(CHAT_MARK), `Chat: abgeschaltet noch lesbar → ${off.status}`);
  check((await owner.call('POST', url, { text: 'x' })).status === 403, 'Chat: abgeschaltet noch beschreibbar');
  await people.admin.json('PUT', '/api/admin/settings', { collab: { chat: true } });
  check((await find(ids.chat))?.text.includes(CHAT_MARK), 'Chat: Nachrichten nach dem Wiedereinschalten weg');
}

// Hand heben: jede Rolle für sich, die Hände anderer nur Besitzer und Moderierende
async function hands(people, ids) {
  const board = `/api/boards/${ids.id}`;
  const join = async (p) => {
    const client = `hand${Math.random().toString(36).slice(2, 14)}`;
    const hello = (await p.json('GET', `${board}/events?client=${client}&transport=poll`)).messages[0];
    return { hello, hand: (data) => p.call('POST', `${board}/signal`, { clientId: client, kind: 'hand', data }) };
  };
  const { owner, editor, viewer, guest } = people;
  const raised = async () => (await join(owner)).hello.peers.filter((p) => p.hand).sort((a, b) => a.hand - b.hand).map((p) => p.name).filter((n, i, all) => all.indexOf(n) === i);
  const v = await join(viewer), g = await join(guest), e = await join(editor), o = await join(owner);
  check((await v.hand({ up: true, name: 'Jemand Anderes' })).status === 200 && (await g.hand({ up: true })).status === 200, 'Hand: Betrachter oder Gast kann sich nicht melden');
  // Wer später kommt, sieht Hände und Reihenfolge, mit Namen vom Server
  check((await raised()).join() === 'viewer,Gast (Gast)', `Hand: Reihenfolge oder Name falsch (${(await raised()).join()})`);
  check((await e.hand({ userId: v.hello.me.userId })).status === 403 && (await e.hand({ all: true })).status === 403 && (await raised()).length === 2, 'Hand: Bearbeiten senkt fremde Hände');
  await o.hand({ userId: v.hello.me.userId });
  check((await raised()).join() === 'Gast (Gast)', 'Hand: Besitzer kann eine Hand nicht senken');
  await v.hand({ up: true });
  await o.hand({ all: true });
  check(!(await raised()).length, 'Hand: Besitzer kann nicht alle Hände senken');
}

// Öffentliche API: Token und Sitzung gelten nie füreinander, die Rechte sind die der Person im Browser
async function publicApi(people, ids, list) {
  const { admin, owner, editor, commenter, viewer, stranger, guest, anon } = people;
  const raw = async (method, path, token, body, headers = {}) => {
    const r = await fetch(BASE + path, {
      method, redirect: 'manual', signal: AbortSignal.timeout(10000), headers: { ...(token ? { Authorization: `Bearer ${token}` } : {}), ...(body === undefined ? {} : { 'Content-Type': 'application/json' }), ...headers },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    const text = await r.text();
    let data = null;
    try {
      data = JSON.parse(text);
    } catch {
      /* keine JSON-Antwort */
    }
    return { status: r.status, text, data, code: data?.error?.code, retry: r.headers.get('retry-after'), cors: r.headers.get('access-control-allow-origin') };
  };
  const board = `/api/v1/boards/${ids.id}`;
  const make = (p, extra = {}) => p.call('POST', '/api/auth/tokens', { name: `Token ${p.name}`, scope: 'write', days: 30, password: PASSWORD, ...extra });
  const token = async (p, extra) => {
    const r = await make(p, extra);
    check(r.status === 201, `API: ${p.name} kann kein Token anlegen → ${r.status} ${r.text.slice(0, 120)}`);
    return r.status === 201 ? JSON.parse(r.text) : { token: '', info: {} };
  };

  // Von Haus aus aus
  check((await make(owner)).status === 403, 'API: Token bei abgeschalteter API angelegt');
  check((await raw('GET', '/api/v1/boards')).code === 'api_disabled', 'API: ohne Einschalten offen');
  await admin.json('PUT', '/api/admin/settings', { api: { enabled: true } });

  // Anlegen: nur mit Kennwort, nicht für Gäste, nicht unbegrenzt gültig
  check((await make(owner, { password: 'falsch' })).status === 400, 'API: Token ohne richtiges Kennwort angelegt');
  check((await make(owner, { days: 5000 })).status === 400 && (await make(owner, { scope: 'admin' })).status === 400, 'API: ungültiger Ablauf oder Umfang angenommen');
  check((await make(guest)).status === 403 && (await guest.call('GET', '/api/auth/tokens')).status === 403, 'API: Gast legt Token an');
  const tokens = {};
  for (const p of [admin, owner, editor, commenter, viewer, stranger]) tokens[p.name] = await token(p);
  const reader = await token(editor, { scope: 'read' });
  const T = Object.fromEntries(Object.entries(tokens).map(([k, v]) => [k, v.token]));
  const clear = [...Object.values(T), reader.token];
  const hides = (text) => !clear.some((t) => text.includes(t));

  // Klartext nur einmal: weder in der Datenbank noch in Listen oder im Sicherheitsprotokoll
  const db = new Client({ connectionString: process.env.DATABASE_URL });
  await db.connect();
  try {
    check(hides(JSON.stringify((await db.query('SELECT * FROM api_tokens')).rows)), 'API: Klartext eines Tokens in der Datenbank');
    const mine = await editor.call('GET', '/api/auth/tokens');
    const all = await admin.call('GET', '/api/admin/api-tokens');
    // Das Sicherheitsprotokoll wird nach der Antwort geschrieben: kurz auf den letzten Eintrag warten
    let log = await admin.call('GET', '/api/admin/audit?event=api_token_created');
    for (let i = 0; i < 40 && !log.text.includes(reader.info.prefix); i++) {
      await new Promise((ok) => setTimeout(ok, 50));
      log = await admin.call('GET', '/api/admin/audit?event=api_token_created');
    }
    check(mine.text.includes(reader.info.prefix) && hides(mine.text) && !/hash/i.test(mine.text), 'API: eigene Liste zeigt Klartext oder Hash');
    check(all.text.includes(reader.info.prefix) && hides(all.text) && !/hash/i.test(all.text), 'API: Liste der Administration zeigt Klartext oder Hash');
    check(log.text.includes(reader.info.prefix), 'API: Anlegen fehlt im Sicherheitsprotokoll');
    check(hides(log.text), 'API: Token steht im Klartext im Sicherheitsprotokoll');

    // Ohne, falsches, abgelaufenes Token, Sitzung statt Token
    check((await raw('GET', '/api/v1/boards')).status === 401, 'API: ohne Token offen');
    for (const bad of ['x', `vbp_${'A'.repeat(43)}`, `${T.owner}x`, T.owner.slice(0, -1)]) check((await raw('GET', '/api/v1/boards', bad)).status === 401, 'API: falsches Token angenommen');
    check((await owner.call('GET', '/api/v1/boards')).status === 401 && (await owner.call('POST', '/api/v1/boards', { name: 'x' })).status === 401, 'API: Sitzungs-Cookie gilt für /api/v1');
    check((await raw('GET', '/api/v1/boards', T.owner)).status === 200, 'Gegenprobe: gültiges Token abgelehnt');
    const expire = (sql) => db.query(`UPDATE api_tokens SET expires_at = now() ${sql} WHERE id = $1`, [tokens.owner.info.id]);
    await expire(`- interval '1 second'`);
    check((await raw('GET', board, T.owner)).status === 401, 'API: abgelaufenes Token angenommen');
    await expire(`+ interval '1 day'`);
    check((await raw('GET', board, T.owner)).status === 200, 'Gegenprobe: verlängertes Token abgelehnt');
  } finally {
    await db.end();
  }

  // Ein Token öffnet keine interne Route, auch nicht das der Administration
  for (const r of list) {
    if (PUBLIC.has(r.key) || r.pattern.startsWith('/api/v1')) continue;
    const s = await raw(r.method, fill(r, ids), T.admin, r.method === 'GET' ? undefined : {}, { 'X-Vibeboard': '1' });
    check(allowed(s.status), `API: Token gilt für interne Route ${r.key} → ${s.status}`);
  }
  check((await raw('GET', '/admin', T.admin)).status === 302 && (await raw('GET', '/scim/v2/Users', T.admin)).status === 404, 'API: Token gilt für Administrationsseite oder SCIM');

  // Fremde: Das Board gibt es für sie nicht
  for (const p of ['', '/elements', '/elements/note1', '/comments']) check((await raw('GET', board + p, T.stranger)).status === 404, `API: fremdes Token liest ${p || 'Board'}`);
  check((await raw('PATCH', board, T.stranger, { name: 'x' })).status === 404 && (await raw('DELETE', `${board}/elements/note1`, T.stranger)).status === 404, 'API: fremdes Token ändert');
  check(!(await raw('GET', '/api/v1/boards?limit=200', T.stranger)).text.includes(ids.id), 'API: fremdes Board in der Liste');

  // Privates und Verborgenes: nichts in Listen, einzeln „nicht gefunden“
  for (const name of ['viewer', 'commenter', 'editor']) {
    for (const p of ['', '/elements?limit=200', '/comments?limit=200', ...['noteP', 'noteX', 'cardX', 'fileX', 'docP', 'docX'].map((id) => `/elements/${id}`)]) {
      const s = await raw('GET', board + p, T[name]);
      check(!leaks(s.text).length, `API: ${name} sieht Geheimes über ${p || 'Board'}`);
      check(s.status === (/\/(noteP|noteX|cardX|fileX|docP|docX)$/.test(p) ? 404 : 200), `API: ${name} ${p || 'Board'} → ${s.status}`);
    }
  }
  const own = await raw('GET', `${board}/elements?limit=200`, T.owner);
  check(own.text.includes(SECRET.concealed) && own.text.includes(SECRET.priv), 'Gegenprobe: Besitzer sieht private und verborgene Inhalte nicht über die API');
  check(!/"(priv|privName|modLock|fileId|assigneeId|uid|ownerId|hidden|ext)":/.test(own.text), 'API: interne Felder in der Ausgabe');

  // Blättern liefert alles genau einmal
  const seen = [];
  for (let cursor = ''; cursor !== null && seen.length < 500;) {
    const page = (await raw('GET', `${board}/elements?limit=3${cursor ? `&cursor=${cursor}` : ''}`, T.owner)).data;
    seen.push(...page.items.map((e) => e.id));
    cursor = page.nextCursor;
  }
  check(seen.length === own.data.items.length && new Set(seen).size === seen.length, 'API: Blättern lässt Elemente aus oder doppelt sie');
  const cards = (await raw('GET', `${board}/elements?type=card&limit=200`, T.owner)).data.items;
  check(cards.length && cards.every((e) => e.type === 'card'), 'API: Filter nach Typ');

  // Schreiben: nur mit Umfang „write“ und Rolle Bearbeiten
  const add = (t, body) => raw('POST', `${board}/elements`, t, body);
  const shape = { type: 'frame', x: 0, y: 5000, width: 200, height: 100, title: 'über die API' };
  check((await add(reader.token, shape)).code === 'insufficient_scope' && (await raw('PATCH', board, reader.token, { name: 'x' })).code === 'insufficient_scope', 'API: nur-lesendes Token schreibt');
  check((await raw('POST', '/api/v1/boards', reader.token, { name: 'x' })).status === 403, 'API: nur-lesendes Token legt Board an');
  for (const name of ['viewer', 'commenter']) {
    check((await add(T[name], shape)).status === 403 && (await raw('PATCH', `${board}/elements/note1`, T[name], { x: 1 })).status === 403
      && (await raw('DELETE', `${board}/elements/note1`, T[name])).status === 403 && (await raw('PATCH', board, T[name], { name: 'x' })).status === 403, `API: ${name} ändert`);
  }
  const made = await add(T.editor, shape);
  check(made.status === 201 && made.data.author === 'editor' && made.data.title === shape.title, `API: Bearbeiten legt nichts an → ${made.status} ${made.text.slice(0, 120)}`);
  const el = `${board}/elements/${made.data?.id}`;
  check((await raw('PATCH', el, T.editor, { title: 'umbenannt', x: 10 })).data?.title === 'umbenannt', 'API: Ändern geht nicht');
  const live = await owner.call('GET', `/api/boards/${ids.id}/events?client=api${Math.random().toString(36).slice(2, 14)}&transport=poll`);
  check(live.text.includes('umbenannt'), 'API: Änderung kommt nicht auf dem Board an');
  for (const body of [{ modLock: true }, { author: 'Jemand' }, { priv: null }, { id: 'x' }, { title: 5 }, { x: null }, {}]) check((await raw('PATCH', el, T.editor, body)).status === 400, `API: unzulässige Änderung angenommen: ${JSON.stringify(body)}`);
  for (const body of [{ type: 'comment', x: 0, y: 0 }, { type: 'file', x: 0, y: 0 }, { ...shape, concealed: true }, { ...shape, id: 'selbst' }, { type: 'constructor', x: 0, y: 0 }]) check((await add(T.editor, body)).status === 400, `API: unzulässiges Element angenommen: ${JSON.stringify(body)}`);
  check((await raw('PATCH', el, T.editor, { locked: true })).status === 200 && (await raw('PATCH', el, T.editor, { x: 5 })).code === 'locked' && (await raw('DELETE', el, T.editor)).code === 'locked', 'API: gesperrtes Element geändert');
  check((await raw('PATCH', el, T.editor, { locked: false })).status === 200, 'API: Entsperren geht nicht');
  // Weitere Zuständige sind außen Namen
  const team = await add(T.editor, { type: 'card', x: 0, y: 5500, title: 'Zu dritt', assignee: 'Eins', coAssignees: ['Zwei', 'Drei'] });
  check(team.status === 201 && JSON.stringify(team.data.coAssignees) === '["Zwei","Drei"]', `API: weitere Zuständige → ${team.status} ${team.text.slice(0, 200)}`);
  for (const coAssignees of [['a', 'b', 'c'], [''], [{ name: 'x' }], 'x']) check((await raw('PATCH', `${board}/elements/${team.data.id}`, T.editor, { coAssignees })).status === 400, `API: unzulässige Zuständige angenommen: ${JSON.stringify(coAssignees)}`);
  check((await raw('PATCH', `${board}/elements/${team.data.id}`, T.editor, { coAssignees: null })).data?.coAssignees === undefined, 'API: weitere Zuständige lassen sich nicht entfernen');
  await raw('DELETE', `${board}/elements/${team.data.id}`, T.editor);
  // Fremdes Privates und Verborgenes ist auch beim Schreiben unbekannt, in verborgene Bereiche kommt nichts hinein
  for (const id of ['noteP', 'noteX']) check((await raw('PATCH', `${board}/elements/${id}`, T.editor, { x: 1 })).status === 404 && (await raw('DELETE', `${board}/elements/${id}`, T.editor)).status === 404, `API: ${id} geändert`);
  check((await add(T.editor, { ...shape, x: 3300, y: 200 })).code === 'concealed' && (await raw('PATCH', el, T.editor, { x: 3300, y: 200 })).code === 'concealed', 'API: Element in verborgenen Bereich gelegt');
  check((await add(T.editor, { type: 'connector', from: { elementId: 'noteX' }, to: { x: 0, y: 0 } })).status === 400, 'API: Verbinder an verborgenes Element');
  // Privater Modus läuft: Eine neue Notiz sehen andere nicht
  const secret = await add(T.editor, { type: 'sticky', x: 0, y: 5200, text: 'nur für mich' });
  check(secret.status === 201 && secret.data.private === true && !(await raw('GET', `${board}/elements?limit=200`, T.owner)).text.includes('nur für mich'), 'API: Notiz im privaten Modus nicht privat');
  // Formatierung einzelner Wörter: geprüft hinein, ausgeschrieben heraus, wandert mit dem Text
  const styled = await add(T.editor, { type: 'text', x: 0, y: 5400, text: 'eins zwei', textRuns: [{ start: 5, end: 9, bold: true, link: 'https://example.org/' }] });
  const styledUrl = `${board}/elements/${styled.data?.id}`;
  check(styled.status === 201 && JSON.stringify(styled.data.textRuns) === '[{"start":5,"end":9,"bold":true,"link":"https://example.org/"}]', `API: textRuns → ${styled.text.slice(0, 200)}`);
  const based = await raw('PATCH', styledUrl, T.editor, { text: 'null eins', basedOn: { text: 'eins' } });
  check(based.data?.text === 'null eins zwei' && based.data.textRuns?.[0]?.start === 10, `API: basedOn → ${based.text.slice(0, 200)}`);
  await raw('PATCH', styledUrl, T.editor, { text: 'eins zwei' });
  const movedRuns = (await raw('PATCH', styledUrl, T.editor, { text: 'Und eins zwei' })).data?.textRuns?.[0];
  check(movedRuns?.start === 9 && movedRuns?.end === 13, `API: Formatierung wandert nicht mit dem Text → ${JSON.stringify(movedRuns)}`);
  for (const run of [{ start: 0, end: 3, link: 'javascript:alert(1)' }, { start: 0, end: 3 }, { start: 3, end: 3, bold: true }, { start: 0, end: 3, b: true }, { start: 0, end: 3, color: 'red' }, null]) {
    check((await raw('PATCH', styledUrl, T.editor, { textRuns: [run] })).status === 400, `API: ungültige Formatierung angenommen: ${JSON.stringify(run)}`);
  }
  check((await raw('PATCH', styledUrl, T.editor, { textRuns: null })).data?.textRuns === undefined, 'API: Formatierung lässt sich nicht entfernen');
  // Eckenradius: begrenzt, nur an Rechtecken; Hintergrundfarbe nur zum Lesen und nur, wer kopieren darf
  const corners = await add(T.editor, { type: 'shape', shape: 'rect', x: 0, y: 5600, width: 200, height: 100, cornerRadius: 24 });
  const cornersUrl = `${board}/elements/${corners.data?.id}`;
  check(corners.status === 201 && corners.data.cornerRadius === 24 && (await raw('GET', cornersUrl, T.editor)).data?.cornerRadius === 24, `API: cornerRadius → ${corners.text.slice(0, 200)}`);
  for (const cornerRadius of [-1, 501, '5', {}]) check((await raw('PATCH', cornersUrl, T.editor, { cornerRadius })).status === 400, `API: cornerRadius ${JSON.stringify(cornerRadius)} angenommen`);
  check((await raw('PATCH', cornersUrl, T.editor, { cornerRadius: null })).data?.cornerRadius === undefined, 'API: cornerRadius lässt sich nicht entfernen');
  await raw('DELETE', cornersUrl, T.editor);
  check((await raw('GET', board, T.owner)).data?.background === null, 'API: background ohne eigene Farbe');
  const painter = `apifarbe${Math.random().toString(36).slice(2, 12)}`;
  await owner.json('GET', `/api/boards/${ids.id}/events?client=${painter}&transport=poll`);
  const paint = (background) => owner.json('POST', `/api/boards/${ids.id}/ops`, { clientId: painter, ops: [{ op: 'background', background }] });
  await paint('#10203a');
  check((await raw('GET', board, T.owner)).data?.background === '#10203a', 'API: background fehlt');
  check((await raw('PATCH', board, T.owner, { background: '#ff0000' })).status === 400 && (await raw('GET', board, T.owner)).data?.background === '#10203a', 'API: background über die API geändert');
  await paint(null);
  // Bearbeitungssperre der Moderation
  const client = `apimod${Math.random().toString(36).slice(2, 12)}`;
  await owner.json('GET', `/api/boards/${ids.id}/events?client=${client}&transport=poll`);
  const moderate = (op) => owner.json('POST', `/api/boards/${ids.id}/ops`, { clientId: client, ops: [{ op: 'moderation', ...op }] });
  await moderate({ active: true, editLock: true });
  check((await raw('PATCH', el, T.editor, { x: 6 })).code === 'moderation_locked' && (await add(T.editor, shape)).code === 'moderation_locked' && (await raw('DELETE', el, T.editor)).code === 'moderation_locked'
    && (await raw('PATCH', board, T.editor, { name: 'x' })).code === 'moderation_locked', 'API: Bearbeitungssperre der Moderation greift nicht');
  check((await raw('PATCH', el, T.owner, { x: 6 })).status === 200, 'Gegenprobe: Besitzer während der Moderation gesperrt');
  await moderate({ active: false });
  await new Promise((r) => setTimeout(r, 500));
  check((await raw('DELETE', el, T.editor)).data?.deleted?.length === 1 && (await raw('GET', el, T.editor)).status === 404, 'API: Löschen geht nicht');
  // Diese Fassung löscht keine Boards und verwaltet keine Freigaben
  check((await raw('DELETE', board, T.owner)).status === 405 && (await raw('PATCH', board, T.owner, { linkAccess: 'edit' })).status === 400, 'API: Board gelöscht oder Freigabe geändert');
  const created = await raw('POST', '/api/v1/boards', T.owner, { name: 'Per API' });
  check(created.status === 201 && created.data.role === 'owner' && (await raw('PATCH', `/api/v1/boards/${created.data.id}`, T.owner, { name: 'Neu' })).data?.name === 'Neu', 'API: Board anlegen oder umbenennen geht nicht');
  check((await raw('GET', '/api/v1/boards', T.owner, undefined, { Origin: 'https://fremd.example' })).cors === null, 'API: CORS-Freigabe');

  // Widerruf: selbst, durch die Administration, nie fremde Tokens
  check((await stranger.call('DELETE', `/api/auth/tokens/${reader.info.id}`)).status === 404 && (await editor.call('DELETE', `/api/admin/api-tokens/${tokens.owner.info.id}`)).status === 403, 'API: fremdes Token widerrufen');
  check((await raw('GET', board, reader.token)).status === 200, 'Gegenprobe: Token nach fremdem Widerruf ungültig');
  await editor.json('DELETE', `/api/auth/tokens/${reader.info.id}`);
  await admin.json('DELETE', `/api/admin/api-tokens/${tokens.commenter.info.id}`);
  check((await raw('GET', board, reader.token)).status === 401 && (await raw('GET', board, T.commenter)).status === 401, 'API: widerrufenes Token gilt weiter');

  // Kennwort, Sitzungen, Sperre des Kontos
  const other = 'Andere-Laterne-4711';
  const { id: uid } = await admin.json('POST', '/api/admin/users', { name: 'apiperson', email: 'apiperson@example.org', password: PASSWORD, role: 'user' });
  const person = await login(new Person('apiperson'), 'apiperson@example.org');
  const works = async (t) => (await raw('GET', '/api/v1/boards', t)).status === 200;
  const first = (await token(person)).token;
  await person.json('POST', '/api/auth/sessions/revoke-others');
  check(await works(first), 'API: „Andere Geräte abmelden“ widerruft Tokens');
  await person.json('POST', '/api/auth/password', { current: PASSWORD, password: other });
  check(!(await works(first)), 'API: Token gilt nach Kennwortänderung weiter');
  const second = (await token(person, { password: other })).token;
  await admin.json('POST', `/api/admin/users/${uid}/revoke-sessions`);
  check(!(await works(second)), 'API: Token gilt weiter, nachdem die Administration alle Sitzungen beendet hat');
  await person.json('POST', '/api/auth/login', { login: 'apiperson@example.org', password: other });
  const third = (await token(person, { password: other })).token;
  check(await works(third), 'Gegenprobe: neues Token abgelehnt');
  await admin.json('PATCH', `/api/admin/users/${uid}`, { status: 'disabled' });
  check(!(await works(third)), 'API: Token eines gesperrten Kontos gilt');
  await admin.json('PATCH', `/api/admin/users/${uid}`, { status: 'active' });
  check(!(await works(third)), 'API: Token lebt mit dem Entsperren des Kontos wieder auf');
  await admin.json('DELETE', `/api/admin/users/${uid}`);

  // Drosselung je Token
  let last = null;
  for (let i = 0; i < 130 && last?.status !== 429; i++) last = await raw('GET', '/api/v1/boards?limit=1', T.viewer);
  check(last.status === 429 && Number(last.retry) >= 1 && last.code === 'rate_limited', `API: keine Drosselung → ${last.status}`);
  check((await raw('GET', board, T.owner)).status === 200, 'API: Drosselung trifft auch andere Tokens');
  // Auch abgelehnte Schreibversuche eines nur lesenden Tokens zählen
  const idle = (await token(viewer, { scope: 'read' })).token;
  let refused = null;
  for (let i = 0; i < 130 && refused?.status !== 429; i++) refused = await raw('POST', '/api/v1/boards', idle, { name: 'x' });
  check(refused.status === 429, `API: Schreibversuche mit nur lesendem Token sind nicht gedrosselt → ${refused.status}`);

  // Abschalten wirkt sofort. Danach wieder an, damit der Durchlauf aller Routen auf die echte Anmeldung trifft
  await admin.json('PUT', '/api/admin/settings', { api: { enabled: false } });
  check((await raw('GET', board, T.owner)).status === 403 && (await raw('PATCH', board, T.owner, { name: 'x' })).status === 403, 'API: Tokens gelten nach dem Abschalten');
  await admin.json('PUT', '/api/admin/settings', { api: { enabled: true } });
  check((await anon.call('GET', board)).status === 401, 'API: ohne Anmeldung offen');
}

// Favoriten sind persönlich, Schlagwörter setzt nur, wer bearbeiten darf
async function organize(people, ids) {
  const url = `/api/boards/${ids.id}`;
  const { owner, editor, commenter, viewer, stranger, guest, contributor, anon } = people;
  const listed = async (p, id = ids.id) => {
    const d = await p.json('GET', '/api/boards');
    return [...d.owned, ...d.shared].find((b) => b.id === id);
  };
  check((await viewer.call('PUT', `${url}/favorite`)).status === 200, 'Favorit: Betrachter kann nicht markieren');
  check((await viewer.call('PUT', `${url}/favorite`)).status === 200, 'Favorit: zweites Markieren scheitert');
  check((await listed(viewer)).favorite === true && (await viewer.json('GET', url)).favorite === true, 'Favorit fehlt in Übersicht oder Board');
  for (const p of [owner, editor]) check((await listed(p)).favorite === false && (await p.json('GET', url)).favorite === false, `Favorit einer anderen Person bei ${p.name}`);
  for (const p of [guest, contributor, anon, stranger]) for (const m of ['PUT', 'DELETE']) check([401, 403].includes((await p.call(m, `${url}/favorite`)).status), `Favorit: ${p.name} darf ${m}`);
  await viewer.json('DELETE', `${url}/favorite`);
  check((await listed(viewer)).favorite === false, 'Favorit lässt sich nicht entfernen');
  // Schlagwörter
  const put = (p, tags, u = url) => p.call('PUT', `${u}/tags`, { tags });
  const set = await put(editor, ['  In   Arbeit ', 'in arbeit', 'Vertraulich, intern', '']);
  check(set.status === 200 && JSON.parse(set.text).tags.join('|') === 'In Arbeit|Vertraulich intern', `Schlagwörter: nicht bereinigt → ${set.text.slice(0, 120)}`);
  for (const p of [viewer, commenter, guest, contributor, stranger, anon]) check([401, 403].includes((await put(p, ['fremd'])).status), `Schlagwörter: ${p.name} darf setzen`);
  for (const bad of [Array.from({ length: 9 }, (_, i) => `t${i}`), ['x'.repeat(31)], 'x', [1], undefined]) check((await put(owner, bad)).status === 400, `Schlagwörter: unzulässig angenommen: ${JSON.stringify(bad)}`);
  check((await listed(viewer)).tags.length === 2 && (await guest.json('GET', url)).tags.length === 2, 'Schlagwörter: nicht für alle mit Zugriff sichtbar');
  check(!(await stranger.call('GET', '/api/boards')).text.includes('Vertraulich intern'), 'Schlagwörter eines fremden Boards in der Übersicht');
  const copy = (await viewer.json('POST', `${url}/duplicate`, {})).id;
  check((await listed(viewer, copy)).tags.join('|') === 'In Arbeit|Vertraulich intern', 'Schlagwörter fehlen in der Kopie');
  // Ohne Zugriff verschwindet der Favorit und lebt mit einer neuen Einladung nicht wieder auf
  const own = (await owner.json('POST', '/api/boards', { name: 'Favorit' })).id;
  const invite = () => owner.json('POST', `/api/boards/${own}/members`, { email: 'stranger@example.org', role: 'viewer', notify: false });
  await invite();
  await stranger.json('PUT', `/api/boards/${own}/favorite`);
  check((await listed(stranger, own))?.favorite === true, 'Gegenprobe: Favorit nicht gesetzt');
  await owner.json('DELETE', `/api/boards/${own}/members/${people.ids.stranger}`);
  check(!(await listed(stranger, own)), 'Favorit nach dem Entzug des Zugriffs noch in der Übersicht');
  await invite();
  check((await listed(stranger, own)).favorite === false, 'Favorit überlebt das Entfernen der Mitgliedschaft');
  await owner.json('DELETE', `/api/boards/${own}/members/${people.ids.stranger}`);
}

// Aufräumen mit vorgezogenen Zeitpunkten: Es läuft im Prozess des Tests gegen dieselbe Datenbank
async function cleanupImages(board, used, unsent, owner, url) {
  const { cleanup } = require('../lib/comment-images');
  const db = require('../lib/db');
  const left = async () => (await db.query('SELECT id, loose_since IS NOT NULL AS loose FROM comment_images WHERE board_id = $1', [board])).rows;
  const has = async (id) => (await left()).find((r) => r.id === id);
  const put = (id, sent, loose) => db.query(`INSERT INTO comment_images (board_id, id, mime, size, w, h, data, created_at, sent, loose_since) VALUES ($1, $2, 'image/png', 1, 1, 1, 'x', now() - interval '30 days', $3, now() - $4::interval)`, [board, id, sent, loose]);
  await owner.json('POST', `${url}/versions`, { label: 'Bilder' }); // speichert zugleich den Stand
  await db.query(`UPDATE board_versions SET data = data || '[{"id":"alt","type":"comment","thread":[{"images":[{"id":"nurversion"}]}]}]'::jsonb WHERE board_id = $1`, [board]);
  await put('verwaist01', true, null);
  await put('verwaist08', true, '8 days');
  await put('nurversion', true, '8 days');
  await db.query(`UPDATE comment_images SET loose_since = now() - interval '8 days' WHERE board_id = $1 AND id = $2`, [board, used]);
  await db.query(`UPDATE comment_images SET created_at = now() - interval '2 days' WHERE board_id = $1 AND id = $2`, [board, unsent]);
  await cleanup();
  check((await has(used))?.loose === false, 'Aufräumen: verwendetes Bild gelöscht oder noch vorgemerkt');
  check(!(await has(unsent)), 'Aufräumen: nie gesendetes Bild nach zwei Tagen noch da');
  check((await has('verwaist01'))?.loose === true, 'Aufräumen: Frist beginnt nicht mit dem Wegfall des Verweises');
  check(!(await has('verwaist08')), 'Aufräumen: Bild ohne Verweis nach acht Tagen noch da');
  check(!!(await has('nurversion')), 'Aufräumen: Bild einer Version gelöscht');
}

// Bilder in Kommentaren und Threads folgen, auf einem eigenen Board
async function commentExtras(people) {
  const { admin, owner, editor, commenter, viewer, stranger, anon } = people;
  const { id, url } = await ownBoard(owner, 'Kommentare');
  for (const role of ['editor', 'commenter', 'viewer']) await owner.json('POST', `${url}/members`, { email: `${role}@example.org`, role, notify: false });
  const { token } = await owner.json('POST', `${url}/guest-links`, { role: 'commenter', days: 7 });
  const guest = new Person('gast-bilder');
  await guest.json('POST', '/api/guest/join', { token, name: 'Bildgast', consent: true });
  const join = async (p) => {
    const { client, hello } = await pollClient(p, url);
    return { hello, op: (o) => p.json('POST', `${url}/ops`, { clientId: client, ops: [{ op: 'comment', x: 0, y: 0, ...o }] }) };
  };
  const w = { owner: await join(owner), editor: await join(editor), commenter: await join(commenter), guest: await join(guest) };
  const thread = async (el) => (await join(owner)).hello.board.elements[el]?.thread || [];
  const add = (who, el, text, images) => w[who].op({ action: 'add', id: el, text, ...(images ? { images } : {}) });
  const image = (iid, p, u = url) => p.call('GET', `${u}/comment-images/${iid}`);

  // Hochladen: Rolle, Inhalt, Gäste nur nach dem Einschalten
  for (const p of [viewer, stranger, anon]) check([401, 403].includes((await sendImage(p, id, pngBytes())).status), `Kommentarbild: ${p.name} lädt hoch`);
  check((await sendImage(guest, id, pngBytes())).status === 403, 'Kommentarbild: Gast lädt ohne Einschalten hoch');
  for (const [what, bytes, status] of [['SVG', '<svg xmlns="http://www.w3.org/2000/svg"><script>1</script></svg>', 415], ['Text', 'x', 415], ['leer', '', 400]]) {
    const s = await sendImage(commenter, id, bytes);
    check(s.status === status, `Kommentarbild: ${what} → ${s.status}`);
  }
  check((await sendImage(commenter, id, Buffer.concat([pngBytes(), Buffer.alloc(5 * 1024 * 1024)]))).status === 413, 'Kommentarbild: über 5 MB angenommen');
  const mine = await uploadImage(commenter, id);
  check((await image(mine.id, commenter)).status === 200, 'Kommentarbild: eigenes vor dem Absenden nicht sichtbar');
  for (const p of [owner, editor, viewer, guest]) check((await image(mine.id, p)).status === 404, `Kommentarbild: ${p.name} sieht es vor dem Absenden`);
  // Anhängen: nur eigene Bilder von diesem Board, höchstens vier. Den Thread legt der Besitzer an: Mit frei gewählter Kennung darf das nur, wer bearbeitet.
  await add('owner', 'k1', 'Start');
  const only = async () => (await thread('k1')).length === 1;
  check(await only(), 'Gegenprobe: Thread nicht angelegt');
  check(!!(await add('editor', 'k1', 'fremd', [mine.id])).error && (await only()), 'Kommentarbild: fremdes Bild angehängt');
  check(!!(await add('commenter', 'k1', 'x', ['gibtesnicht1'])).error, 'Kommentarbild: erfundene Kennung angenommen');
  const five = [];
  for (let i = 0; i < 5; i++) five.push((await uploadImage(commenter, id)).id);
  check(!!(await add('commenter', 'k1', 'x', five)).error && (await only()), 'Kommentarbild: fünf Bilder angenommen');
  await add('commenter', 'k1', '', [mine.id]);
  const first = (await thread('k1')).at(-1);
  check(first?.text === '' && JSON.stringify(first.images) === JSON.stringify([{ id: mine.id, w: 10, h: 10 }]), `Kommentarbild: Beitrag nur mit Bild → ${JSON.stringify(first)}`);
  check(!!(await add('commenter', 'k1', '', [])).error, 'Leerer Kommentar angenommen');
  for (const p of [owner, editor, viewer, guest]) check((await image(mine.id, p)).status === 200, `Kommentarbild: ${p.name} sieht es nicht`);
  for (const p of [stranger, anon]) check([401, 403].includes((await image(mine.id, p)).status), `Kommentarbild: ${p.name} sieht es`);
  // Verwerfen: nur eigene, noch nicht gesendete
  check((await commenter.call('DELETE', `${url}/comment-images/${five[0]}`)).status === 200 && (await image(five[0], commenter)).status === 404, 'Kommentarbild: nicht gesendetes lässt sich nicht verwerfen');
  check((await owner.call('DELETE', `${url}/comment-images/${five[1]}`)).status === 404 && (await image(five[1], commenter)).status === 200, 'Kommentarbild: fremdes verworfen');
  check((await commenter.call('DELETE', `${url}/comment-images/${mine.id}`)).status === 404, 'Kommentarbild: gesendetes verworfen');
  let last = 0;
  for (let i = 0; i < 25 && last !== 400; i++) last = (await sendImage(editor, id, pngBytes())).status;
  check(last === 400, 'Kommentarbild: unbegrenzt viele nicht gesendete Bilder');
  await cleanupImages(id, mine.id, five[1], owner, url);
  // Über ein anderes Board nicht erreichbar, in der eigenen Kopie vorhanden; ein Import übernimmt keine Verweise
  const other = await ownBoard(commenter, 'Import', [{ id: 'k9', type: 'comment', x: 0, y: 0, thread: [{ author: 'x', text: 'x', ts: 1, images: [{ id: mine.id, w: 1, h: 1 }] }, { author: 'x', text: '', ts: 2, images: [{ id: mine.id, w: 1, h: 1 }] }] }]);
  check((await image(mine.id, commenter, other.url)).status === 404, 'Kommentarbild: über ein anderes Board erreichbar');
  const imported = (await pollClient(commenter, other.url)).hello.board.elements.k9.thread;
  check(imported.length === 1 && imported[0].text === 'x' && !imported[0].images, `Kommentarbild: Import → ${JSON.stringify(imported)}`);
  const copy = (await viewer.json('POST', `${url}/duplicate`, {})).id;
  check((await image(mine.id, viewer, `/api/boards/${copy}`)).status === 200, 'Kommentarbild fehlt in der Kopie');
  // Gäste nach dem Einschalten
  await admin.json('PUT', '/api/admin/settings', { collab: { guestCommentImages: true } });
  const fromGuest = await uploadImage(guest, id);
  await add('guest', 'k1', 'vom Gast', [fromGuest.id]);
  check((await thread('k1')).at(-1).images?.[0].id === fromGuest.id, 'Kommentarbild: Gast kann nach dem Einschalten nicht anhängen');
  await admin.json('PUT', '/api/admin/settings', { collab: { guestCommentImages: false } });

  // Folgen
  const follow = (p, body) => p.call('PUT', `${url}/comment-follows`, body);
  // Folgende erfahren es kurz nach der Antwort des Servers; null heißt: auch nach 600 ms nichts
  const told = async (p, text) => {
    for (let i = 0; i < 12; i++) {
      const hit = (await p.json('GET', '/api/notifications')).items.find((n) => n.boardId === id && n.excerpt === text);
      if (hit) return hit.kind;
      await new Promise((r) => setTimeout(r, 50));
    }
    return null;
  };
  for (const p of [guest, stranger, anon]) for (const m of ['GET', 'PUT']) check([401, 403].includes((await p.call(m, `${url}/comment-follows`, m === 'PUT' ? { follow: true } : undefined)).status), `Folgen: ${p.name} darf ${m}`);
  check((await follow(viewer, { elementId: 'gibtesnicht', follow: true })).status === 404, 'Folgen: unbekannter Thread');
  check((await follow(viewer, { elementId: 'k1' })).status === 400, 'Folgen: ohne Angabe angenommen');
  await add('owner', 'k1', 'eins');
  check((await told(commenter, 'eins')) === 'reply' && (await told(viewer, 'eins')) === null, 'Folgen: Beteiligte erfahren nichts oder Unbeteiligte doch');
  await follow(viewer, { elementId: 'k1', follow: true });
  await follow(commenter, { elementId: 'k1', follow: false });
  check(JSON.stringify(await commenter.json('GET', `${url}/comment-follows`)) === '{"all":false,"threads":{"k1":false}}', 'Folgen: Stand falsch');
  await add('owner', 'k1', 'zwei');
  check((await told(viewer, 'zwei')) === 'reply' && (await told(commenter, 'zwei')) === null, 'Folgen: einzelner Thread wirkt nicht');
  await add('owner', 'k1', '@commenter drei');
  check((await told(commenter, '@commenter drei')) === 'mention', 'Folgen: Erwähnung kommt nach dem Entfolgen nicht an');
  await follow(editor, { follow: true });
  await add('owner', 'k3', 'neu');
  check((await told(editor, 'neu')) === 'comment' && (await told(viewer, 'neu')) === null && (await told(owner, 'neu')) === null, 'Folgen: alle Threads wirkt nicht oder erreicht andere');
  await follow(editor, { elementId: 'k3', follow: false });
  await add('owner', 'k3', 'still');
  check((await told(editor, 'still')) === null, 'Folgen: einzelner Thread geht nicht vor');
  // Ohne Zugriff kommt nichts mehr, und eine neue Einladung beginnt von vorn
  await owner.json('DELETE', `${url}/members/${people.ids.editor}`);
  await add('owner', 'k4', 'ohne Zugriff');
  await owner.json('POST', `${url}/members`, { email: 'editor@example.org', role: 'editor', notify: false });
  check((await told(editor, 'ohne Zugriff')) === null && (await editor.json('GET', `${url}/comment-follows`)).all === false, 'Folgen überlebt das Ende der Mitgliedschaft');
  await owner.json('DELETE', url);
}

// Archiv: jede ändernde Route einzeln, als Besitzer. Neue Routen sind damit gesperrt oder stehen mit Begründung in ARCHIVE_ALLOWED.
async function archive(people, ids, list) {
  const url = `/api/boards/${ids.id}`;
  const { admin, owner, editor, commenter, viewer, guest } = people;
  const listed = async (p, id) => {
    const d = await p.json('GET', '/api/boards');
    return [...d.owned, ...d.shared].find((b) => b.id === id);
  };
  const blocked = (s, what) => check(s.status === 403 && s.text.includes('"code":"archived"'), `Archiv: ${what} → ${s.status} ${s.text.slice(0, 100)}`);
  const join = async (p) => {
    const client = `arch${Math.random().toString(36).slice(2, 14)}`;
    const hello = (await p.json('GET', `${url}/events?client=${client}&transport=poll`)).messages[0];
    return { hello, send: (ops) => p.call('POST', `${url}/ops`, { clientId: client, ops }) };
  };
  // Aufgaben auf einem eigenen Board: Hier läuft noch der private Modus
  const todo = (await owner.json('POST', '/api/boards', { name: 'Aufgaben', elements: [{ id: 'taskA', type: 'card', x: 0, y: 0, w: 300, h: 140, title: 'Aufgabe im Archiv', assignee: 'editor', z: 1 }] })).id;
  await owner.json('POST', `/api/boards/${todo}/members`, { email: 'editor@example.org', role: 'editor', notify: false });
  check((await editor.call('GET', '/api/tasks')).text.includes('Aufgabe im Archiv'), 'Gegenprobe: Aufgabe fehlt vor dem Archivieren');
  await owner.json('POST', `/api/boards/${todo}/archive`);

  // Eine offene Verbindung erfährt es sofort
  const aborter = new AbortController();
  const timer = setTimeout(() => aborter.abort(), 10000);
  const stream = await fetch(`${BASE}${url}/events?client=archlive${Math.random().toString(36).slice(2, 10)}`, { headers: { Cookie: editor.cookie, 'X-Vibeboard': '1' }, signal: aborter.signal });
  let joined;
  const inRoom = new Promise((resolve) => (joined = resolve));
  const told = (async () => {
    let text = '';
    try {
      for await (const part of stream.body) {
        text += Buffer.from(part).toString();
        if (text.includes('"type":"hello"')) joined();
        if (text.includes('"reason":"archived"')) break;
      }
    } catch {
      /* Frist abgelaufen */
    }
    joined();
    return text.includes('"reason":"archived"');
  })();
  await inRoom; // Die Antwort beginnt schon vor dem Eintritt. Wer erst nach dem Archivieren eintritt, erfährt es aus der Begrüßung.
  await owner.json('POST', `${url}/archive`);
  check(await told, 'Archiv: offene Verbindung erfährt nichts');
  clearTimeout(timer);
  aborter.abort();

  for (const r of list) {
    if (r.method === 'GET' || !r.pattern.startsWith('/api/boards/:id') || ARCHIVE_ALLOWED.has(r.key) || r.key === 'POST /api/boards/:id/ops') continue;
    blocked(await owner.call(r.method, fill(r, ids), r.key === 'PATCH /api/boards/:id' ? { name: 'x' } : {}), r.key);
  }
  // Freigaben: entziehen ja, erweitern nein, auch nicht im selben Aufruf
  for (const body of [{ linkAccess: 'edit' }, { linkAccess: 'private', name: 'x' }, { teamId: ids.team }, { linkAccess: 'private', teamId: ids.team }, { teamRole: 'editor' }]) blocked(await owner.call('PATCH', url, body), `PATCH ${JSON.stringify(body)}`);
  check((await owner.call('PATCH', url, { linkAccess: 'private' })).status === 200, 'Archiv: Link-Freigabe lässt sich nicht entziehen');
  blocked(await admin.call('PATCH', url, { name: 'x' }), 'Administration benennt um');
  blocked(await commenter.call('POST', `${url}/chat`, { text: 'x' }), 'Kommentieren schreibt im Chat');
  // Echtzeit: Inhalte, Stimmen, Reaktionen und Kommentare
  for (const p of [owner, editor, commenter, viewer, guest]) {
    const c = await join(p);
    check(c.hello.archived === true, `Archiv: ${p.name} erfährt den Zustand nicht`);
    for (const op of [{ op: 'upsert', el: { id: 'archNote', type: 'sticky', x: 0, y: 0, w: 10, h: 10, text: 'x' } }, { op: 'delete', id: 'note1' }, { op: 'vote', elId: 'note1' }, { op: 'react', elId: 'note1', emoji: '👍' }, { op: 'pollVote', elId: 'note1' }, { op: 'comment', action: 'create', x: 0, y: 0, text: 'x' }]) blocked(await c.send([op]), `${p.name} ${op.op}`);
  }
  check(!JSON.stringify((await join(owner)).hello.board).includes('archNote'), 'Archiv: Element trotz Sperre angelegt');
  // Öffentliche API: lesen ja, ändern nein
  const { token } = await owner.json('POST', '/api/auth/tokens', { name: 'Archiv', scope: 'write', days: 1, password: PASSWORD });
  const api = async (method, path, body) => {
    const r = await fetch(`${BASE}/api/v1/boards/${ids.id}${path}`, { method, headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' }, body: body && JSON.stringify(body) });
    return { status: r.status, text: await r.text() };
  };
  const seen = await api('GET', '');
  check(seen.status === 200 && JSON.parse(seen.text).archived === true, `Archiv: API liest nicht → ${seen.status}`);
  blocked(await api('PATCH', '', { name: 'x' }), 'API benennt um');
  blocked(await api('POST', '/elements', { type: 'frame', x: 0, y: 0, width: 10, height: 10 }), 'API legt an');
  blocked(await api('PATCH', '/elements/note1', { x: 1 }), 'API ändert');
  blocked(await api('DELETE', '/elements/note1'), 'API löscht');
  // Lesen und kopieren geht weiter, Aufgaben fehlen
  for (const p of [viewer, guest]) check((await p.call('GET', url)).status === 200, `Archiv: ${p.name} kann nicht lesen`);
  check((await listed(viewer, ids.id)).archived === true, 'Archiv: Zustand fehlt in der Übersicht');
  check(!(await editor.call('GET', '/api/tasks')).text.includes('Aufgabe im Archiv'), 'Archiv: Aufgabe weiter in „Meine Aufgaben“');
  const copy = (await viewer.json('POST', `${url}/duplicate`, {})).id;
  check((await listed(viewer, copy)).archived === false && (await viewer.call('PATCH', `/api/boards/${copy}`, { name: 'Kopie' })).status === 200, 'Archiv: Kopie ist archiviert');
  // Auch eine Vorlage ist eine Kopie. Die Route liegt nicht unter /api/boards und fehlt deshalb im Durchlauf weiter unten.
  const kept = await viewer.call('POST', '/api/templates', { name: 'Aus dem Archiv', boardId: ids.id, elements: [{ id: 'a1', type: 'sticky', x: 0, y: 0, w: 10, h: 10, text: 'x' }] });
  check(kept.status === 201, `Archiv: Vorlage aus dem archivierten Board lässt sich nicht speichern → ${kept.status}`);
  // Papierkorb: Der Zustand bleibt
  const other = (await owner.json('POST', '/api/boards', { name: 'Abgelegt' })).id;
  await owner.json('POST', `/api/boards/${other}/archive`);
  await owner.json('DELETE', `/api/boards/${other}`);
  await owner.json('POST', `/api/trash/${other}/restore`);
  blocked(await owner.call('PATCH', `/api/boards/${other}`, { name: 'x' }), 'nach dem Papierkorb umbenennen');
  // Das Sicherheitsprotokoll wird nach der Antwort geschrieben
  let log = { text: '' };
  for (let i = 0; i < 40 && !log.text.includes(ids.id); i++) {
    if (i) await new Promise((r) => setTimeout(r, 50));
    log = await admin.call('GET', '/api/admin/audit?event=board_archived');
  }
  check(log.text.includes(ids.id), 'Archivieren fehlt im Sicherheitsprotokoll');
  // Zurückholen durch die Administration: wieder beschreibbar
  await admin.json('DELETE', `${url}/archive`);
  const back = await join(editor);
  const reply = await back.send([{ op: 'upsert', el: { id: 'archBack', type: 'frame', x: 0, y: 7000, w: 100, h: 100, title: 'x', z: 91 } }]);
  check(back.hello.archived === false && reply.status === 200 && !reply.text.includes('blocked'), 'Archiv: nach dem Zurückholen nicht beschreibbar');
}

// Wartet auf Einträge im Sicherheitsprotokoll: audit.log schreibt nach der Antwort im Hintergrund
async function auditEntry(admin, event, fits) {
  for (let i = 0; i < 40; i++) {
    const hit = (await admin.json('GET', `/api/admin/audit?event=${event}`)).entries.find(fits);
    if (hit) return hit;
    await new Promise((r) => setTimeout(r, 50));
  }
  return null;
}

// Eigenes Board mit einer Marke, das nach dem Test wieder verschwindet: Fremde müssen für den Durchlauf fremd bleiben
const ownBoard = async (owner, name, elements = []) => {
  const id = (await owner.json('POST', '/api/boards', { name, elements })).id;
  return { id, url: `/api/boards/${id}` };
};
// old: ein Fenster, das seit vor dem Inkognito-Modus offen ist und ihn nicht kennt
const pollClient = async (p, url, old = false) => {
  const client = `rechte${Math.random().toString(36).slice(2, 14)}`;
  const hello = JSON.parse((await p.call('GET', `${url}/events?client=${client}&transport=poll${old ? '' : '&incognito=1'}`)).text).messages[0];
  return { client, hello, next: async () => (await p.call('GET', `${url}/poll?client=${client}`)).text };
};

// Kennwort für Link-Freigabe und Gastlinks: Vor der Eingabe gibt es das Board für niemanden, der es nur über den Link kennt
async function linkPasswords(people) {
  const { owner, editor, viewer, stranger, admin, anon } = people;
  const mark = `MARKE-KENNWORT-${Math.random().toString(36).slice(2, 8)}`;
  const PW = 'Laterne-im-Wind-4';
  const { id, url } = await ownBoard(owner, mark, [
    { id: 'k1', type: 'card', x: 0, y: 0, w: 300, h: 140, title: `${mark} Karte`, assignee: 'stranger', assigneeId: String(people.ids.stranger), z: 1 },
  ]);
  await owner.json('POST', `${url}/members`, { email: 'viewer@example.org', role: 'viewer' });
  await owner.json('PATCH', url, { linkAccess: 'edit' });
  // Besucht, erwähnt, zugewiesen: Danach steht das Board überall in den Listen der Person
  check((await pollClient(stranger, url)).hello.role === 'editor', 'Kennwort: Gegenprobe, Link-Freigabe ohne Kennwort öffnet nicht');
  await new Promise((r) => setTimeout(r, 200)); // Der Besuch wird nach der Antwort vermerkt
  await owner.json('POST', `${url}/chat`, { text: `@stranger ${mark}` });
  const { info, token } = await stranger.json('POST', '/api/auth/tokens', { name: 'Kennwort', scope: 'write', days: 30, password: PASSWORD });
  const viaApi = async (path) => {
    const r = await fetch(BASE + '/api/v1/boards' + path, { headers: { Authorization: `Bearer ${token}` } });
    return { status: r.status, text: await r.text() };
  };
  const lists = async () => ({
    Übersicht: (await stranger.call('GET', '/api/boards')).text, Aufgaben: (await stranger.call('GET', '/api/tasks')).text,
    Benachrichtigungen: (await stranger.call('GET', '/api/notifications')).text, API: (await viaApi('?limit=200')).text,
  });
  for (const [name, text] of Object.entries(await lists())) check(text.includes(mark), `Kennwort: Gegenprobe, Board fehlt ohne Kennwort in: ${name}`);
  const unread = async () => (await stranger.json('GET', '/api/notifications')).unread;
  const before = await unread();

  for (const bad of ['kurz', '', 5, {}, 'x'.repeat(201)]) check((await owner.call('PATCH', url, { linkPassword: bad })).status === 400, `Kennwort: unzulässiger Wert angenommen: ${JSON.stringify(bad).slice(0, 20)}`);
  // Setzen trennt, wer nur über den Link da ist, nicht aber Mitglieder
  const open = await pollClient(stranger, url);
  const member = await pollClient(viewer, url);
  const set = await owner.call('PATCH', url, { linkPassword: PW });
  check(set.status === 200 && !/scrypt|Laterne/.test(set.text), `Kennwort setzen → ${set.status}`);
  check((await open.next()).includes('"reload"'), 'Kennwort: offene Verbindung über den Link bleibt bestehen');
  check((await stranger.call('POST', `${url}/ops`, { clientId: open.client, ops: [] })).status >= 400, 'Kennwort: alte Verbindung darf noch ändern');
  // Der Link gäbe mehr als die Mitgliedschaft: Ohne Kennwort bleibt die eigene Rolle
  check((await member.next()).includes('"reload"') && (await viewer.json('GET', url)).role === 'viewer' && (await viewer.json('GET', url)).needsPassword === true, 'Kennwort: Mitglied verliert den Zugang oder behält die Rolle des Links');
  const locked = await stranger.call('GET', url);
  check(locked.status === 403 && JSON.parse(locked.text).code === 'link_password' && !locked.text.includes(mark) && !locked.text.includes('owner'), `Kennwort: gesperrtes Board antwortet falsch → ${locked.status} ${locked.text.slice(0, 120)}`);
  for (const [name, text] of Object.entries(await lists())) check(!text.includes(mark) && !text.includes(id), `Kennwort: gesperrtes Board steht in: ${name}`);
  check((await unread()) < before, 'Kennwort: Zähler der Benachrichtigungen verrät gesperrtes Board');
  for (const p of ['/events?client=gesperrt000001', '/events?client=gesperrt000001&transport=poll', '/people', '/members', '/thumb', '/chat', '/activity', '/versions', '/reviews', '/access-request']) {
    const s = await stranger.call('GET', url + p);
    check((p === '/access-request' ? s.status === 200 : s.status === 403) && !s.text.includes(mark), `Kennwort: ${p} am gesperrten Board → ${s.status}`);
  }
  check((await stranger.call('POST', `${url}/duplicate`, {})).status === 403, 'Kennwort: gesperrtes Board dupliziert');
  check((await viaApi(`/${id}`)).status === 404 && (await viaApi(`/${id}/elements`)).status === 404, 'Kennwort: API liest gesperrtes Board');
  check(!(await owner.json('GET', `${url}/people`)).people.some((p) => p.id === String(people.ids.stranger)), 'Kennwort: ausgesperrte Person lässt sich noch erwähnen');
  // Eingeben
  check((await anon.call('POST', `${url}/unlock`, { password: PW })).status === 401 && (await owner.call('POST', `${url}/unlock`, { password: PW })).status === 409, 'Kennwort: Eingabe ohne Anmeldung oder durch den Besitzer');
  const wrong = await stranger.call('POST', `${url}/unlock`, { password: 'falsch-falsch' });
  check(wrong.status === 403 && !wrong.text.includes(mark) && (await stranger.call('GET', url)).status === 403, `Kennwort: falsche Eingabe → ${wrong.status}`);
  for (const bad of [null, 7, { a: 1 }, undefined]) check((await stranger.call('POST', `${url}/unlock`, { password: bad })).status === 403, 'Kennwort: Eingabe anderer Art angenommen');
  await stranger.json('POST', `${url}/unlock`, { password: PW });
  check((await stranger.json('GET', url)).role === 'editor', 'Kennwort: richtige Eingabe öffnet nicht');
  for (const [name, text] of Object.entries(await lists())) check(text.includes(mark), `Kennwort: freigeschaltetes Board fehlt in: ${name}`);
  check((await unread()) === before, 'Kennwort: Zähler der Benachrichtigungen nach dem Freischalten falsch');
  // Nur der Besitzer erfährt, ob es eines gibt, den Hash niemand
  for (const p of [owner, stranger, viewer]) for (const path of ['', '/members']) check(!/scrypt|link_password"|Laterne/.test((await p.call('GET', url + path)).text), 'Kennwort: Hash oder Kennwort in einer Antwort');
  check((await owner.json('GET', `${url}/members`)).hasLinkPassword === true && !(await stranger.call('GET', `${url}/members`)).text.includes('hasLinkPassword'), 'Kennwort: Anzeige im Teilen-Dialog falsch');
  const boardRow = (await admin.json('GET', '/api/admin/boards')).items.find((b) => b.id === id);
  check(boardRow.hasLinkPassword === true, 'Kennwort: Administration sieht den Schutz nicht');
  const entry = await auditEntry(admin, 'link_password_set', (e) => e.details?.board === id);
  check(entry && !/scrypt|Laterne/.test(JSON.stringify(entry)), 'Kennwort: Eintrag im Sicherheitsprotokoll fehlt oder enthält es');
  // Ändern sperrt sofort wieder, auch die offene Verbindung; das alte Kennwort gilt nicht mehr
  const again = await pollClient(stranger, url);
  await owner.json('PATCH', url, { linkPassword: `${PW}-neu` });
  check((await again.next()).includes('"reload"') && (await stranger.call('GET', url)).status === 403, 'Kennwort: Änderung sperrt nicht sofort');
  check((await stranger.call('POST', `${url}/unlock`, { password: PW })).status === 403, 'Kennwort: altes Kennwort gilt weiter');
  await stranger.json('POST', `${url}/unlock`, { password: `${PW}-neu` });
  // Kopien nehmen Freigabe und Kennwort nicht mit
  const copy = (await stranger.json('POST', `${url}/duplicate`, {})).id;
  const copied = await stranger.json('GET', `/api/boards/${copy}/members`);
  check(copied.linkAccess === 'private' && copied.hasLinkPassword === false && copied.copyPolicy === 'all' && copied.editorsManage === false, 'Kennwort: Kopie übernimmt Freigabe');
  // Entfernte Personen müssen es neu eingeben
  await owner.json('DELETE', `${url}/members/${people.ids.stranger}`);
  check((await stranger.call('GET', url)).status === 403, 'Kennwort: entfernte Person bleibt freigeschaltet');
  // Zugriff anfragen führt an dem Kennwort vorbei, wenn der Besitzer zustimmt
  check((await stranger.call('POST', `${url}/access-request`, { role: 'viewer' })).status === 201, 'Kennwort: Anfrage am gesperrten Board nicht möglich');
  const [request] = (await owner.json('GET', `${url}/access-requests`)).requests;
  await owner.json('POST', `${url}/access-requests/${request.id}`, { action: 'grant', role: 'viewer' });
  check((await stranger.json('GET', url)).role === 'viewer', 'Kennwort: Mitglied muss es trotzdem eingeben');
  await owner.json('DELETE', `${url}/members/${people.ids.stranger}`);
  // Drosselung: nach zehn Fehlversuchen hilft auch das richtige nicht
  let last = null;
  for (let i = 0; i < 12 && last?.status !== 429; i++) last = await stranger.call('POST', `${url}/unlock`, { password: `falsch-${i}-falsch` });
  check(last.status === 429 && (await stranger.call('POST', `${url}/unlock`, { password: `${PW}-neu` })).status === 429, `Kennwort: keine Drosselung → ${last.status}`);
  // Entfernen öffnet wieder für alle mit dem Link
  await owner.json('PATCH', url, { linkPassword: null });
  check((await stranger.json('GET', url)).role === 'editor', 'Kennwort: Entfernen öffnet nicht wieder');

  // Gastlink mit Kennwort
  const made = await owner.json('POST', `${url}/guest-links`, { role: 'commenter', days: 1, password: PW });
  check(made.link.hasPassword === true && !/scrypt|Laterne/.test(JSON.stringify(made)), 'Gastlink: Kennwort nicht gesetzt oder in der Antwort');
  const page = await anon.call('GET', `/api/guest/${made.token}`);
  check(page.status === 200 && JSON.parse(page.text).passwordRequired === true && !page.text.includes(mark), 'Gastlink: Beitrittsseite nennt das Board vor der Eingabe');
  const guest = new Person('gast-kennwort');
  const join = (password) => guest.call('POST', '/api/guest/join', { token: made.token, name: 'Gast', consent: true, password });
  check((await join(undefined)).status === 403 && (await join('falsch-falsch')).status === 403 && !guest.cookie, 'Gastlink: Beitritt ohne richtiges Kennwort');
  check((await join(PW)).status === 200 && (await guest.json('GET', url)).role === 'commenter', 'Gastlink: Beitritt mit Kennwort geht nicht');
  const live = await pollClient(guest, url);
  await owner.json('PATCH', `${url}/guest-links/${made.link.id}`, { password: `${PW}-neu` });
  const out = await guest.call('GET', url);
  check((await live.next()).includes('"reload"') && out.status === 403 && JSON.parse(out.text).code === 'link_password' && !out.text.includes(mark), 'Gastlink: Änderung sperrt beigetretene Gäste nicht sofort');
  await guest.json('POST', `${url}/unlock`, { password: `${PW}-neu` });
  check((await guest.json('GET', url)).role === 'commenter', 'Gastlink: Gast kommt mit dem neuen Kennwort nicht weiter');
  check((await owner.call('PATCH', `${url}/guest-links/999999`, { password: PW })).status === 404, 'Gastlink: unbekannter Link geändert');
  // Das Kennwort der Link-Freigabe betrifft Gäste nicht
  await owner.json('PATCH', url, { linkPassword: PW });
  check((await guest.call('GET', url)).status === 200, 'Gastlink: Kennwort der Link-Freigabe sperrt Gäste');
  await owner.json('PATCH', url, { linkPassword: null });

  // Vorgabe der Administration
  const free = await ownBoard(owner, 'Vorgabe');
  await admin.json('PUT', '/api/admin/settings', { collab: { linkPasswordRequired: true } });
  const need = await owner.call('PATCH', free.url, { linkAccess: 'view' });
  check(need.status === 400 && JSON.parse(need.text).code === 'link_password_required', `Vorgabe: Link-Freigabe ohne Kennwort → ${need.status}`);
  check((await owner.call('POST', `${free.url}/guest-links`, { role: 'viewer' })).status === 400, 'Vorgabe: Gastlink ohne Kennwort');
  check((await owner.call('PATCH', url, { linkAccess: 'view' })).status === 200 && (await stranger.call('GET', url)).status === 200, 'Vorgabe: bestehende Freigabe betroffen');
  await owner.json('PATCH', free.url, { linkAccess: 'view', linkPassword: PW });
  check((await owner.call('PATCH', free.url, { linkPassword: null })).status === 400, 'Vorgabe: Kennwort lässt sich entfernen');
  await admin.json('PUT', '/api/admin/settings', { collab: { linkPasswordRequired: false } });
  await stranger.json('DELETE', `/api/auth/tokens/${info.id}`);
  for (const b of [url, free.url]) await owner.json('DELETE', b);
  check((await editor.call('GET', url)).status === 404, 'Kennwort: Testboard bleibt übrig');
}

// Bearbeitende verwalten Teilnehmende, solange der Besitzer es erlaubt. Alles andere bleibt ihm vorbehalten.
async function editorsManage(people) {
  const { owner, editor, commenter, stranger, admin } = people;
  const { id, url } = await ownBoard(owner, 'Verwaltung');
  for (const role of ['editor', 'commenter']) await owner.json('POST', `${url}/members`, { email: `${role}@example.org`, role });
  await owner.json('PATCH', url, { linkAccess: 'edit' });
  const uid = (n) => String(people.ids[n]);
  const invite = (p, body = {}) => p.call('POST', `${url}/members`, { email: 'viewer@example.org', role: 'viewer', ...body });
  check((await invite(editor)).status === 403 && (await editor.json('GET', url)).canManage === false, 'Verwaltung: Standard ist nicht aus');
  check((await owner.call('PATCH', url, { editorsManage: 'ja' })).status === 400, 'Verwaltung: ungültiger Wert angenommen');
  await owner.json('PATCH', url, { editorsManage: true });
  check((await editor.json('GET', url)).canManage === true, 'Verwaltung: Einschalten wirkt nicht');
  // Nur Bearbeitende aus Mitgliedschaft oder Team, nicht über den Link und nicht mit weniger Rechten
  check((await stranger.json('GET', url)).role === 'editor', 'Gegenprobe: Link-Freigabe gibt kein Bearbeiten');
  for (const p of [stranger, commenter]) {
    check((await p.json('GET', url)).canManage === false && (await invite(p)).status === 403, `Verwaltung: ${p.name} lädt ein`);
    check((await p.call('PATCH', `${url}/members/${uid('editor')}`, { role: 'viewer' })).status === 403 && (await p.call('DELETE', `${url}/members/${uid('editor')}`)).status === 403
      && (await p.call('GET', `${url}/access-requests`)).status === 403, `Verwaltung: ${p.name} verwaltet Mitglieder`);
  }
  check((await invite(editor, { role: 'owner' })).status === 400, 'Verwaltung: Einladung als Mitbesitzer angenommen');
  check((await invite(editor, { role: 'editor' })).status === 200, 'Verwaltung: Bearbeiten lädt nicht ein');
  const list = await editor.json('GET', `${url}/members`);
  check(list.members.find((m) => m.id === uid('viewer'))?.role === 'editor' && !JSON.stringify(list).includes('@example.org'), 'Verwaltung: Rolle über „Bearbeiten“ oder E-Mail-Adressen sichtbar');
  check((await editor.call('PATCH', `${url}/members/${uid('viewer')}`, { role: 'commenter' })).status === 200, 'Verwaltung: Rolle ändern geht nicht');
  check((await editor.call('DELETE', `${url}/members/${uid('viewer')}`)).status === 200, 'Verwaltung: Entfernen geht nicht');
  // Der Besitzer ist unantastbar, ebenso alles, was über Teilnehmende hinausgeht
  const live = await pollClient(owner, url);
  await editor.call('PATCH', `${url}/members/${uid('owner')}`, { role: 'viewer' });
  check((await editor.call('DELETE', `${url}/members/${uid('owner')}`)).status === 404 && (await invite(editor, { email: 'owner@example.org' })).status === 400 && (await owner.json('GET', url)).role === 'owner', 'Verwaltung: Besitzer geändert oder entfernt');
  await owner.json('PATCH', url, { name: 'Verwaltung 2' });
  check(!(await live.next()).includes('"reload"'), 'Verwaltung: Besitzer aus dem offenen Board geworfen');
  for (const [method, path, body] of [['PATCH', '', { linkAccess: 'private' }], ['PATCH', '', { linkPassword: 'Laterne-im-Wind-4' }], ['PATCH', '', { editorsManage: true }], ['PATCH', '', { copyPolicy: 'owner' }], ['PATCH', '', { teamId: null }],
    ['GET', '/guest-links'], ['POST', '/guest-links', {}], ['PATCH', '/guest-links/1', { password: null }], ['DELETE', '/guest-links/1'], ['POST', '/owner', { userId: uid('editor') }], ['DELETE', '']]) {
    check((await editor.call(method, url + path, body)).status === 403, `Verwaltung: Bearbeiten darf ${method} ${path || 'Board'} ${JSON.stringify(body || '')}`);
  }
  // Zugriffsanfragen: ohne E-Mail-Adresse, Protokoll nennt die handelnde Person
  await owner.json('PATCH', url, { linkAccess: 'private' });
  await stranger.json('POST', `${url}/access-request`, { role: 'viewer', message: 'Bitte' });
  const asked = await editor.json('GET', `${url}/access-requests`);
  check(asked.requests.length === 1 && !JSON.stringify(asked).includes('@example.org'), 'Verwaltung: Anfrage fehlt oder zeigt die E-Mail-Adresse');
  await editor.json('POST', `${url}/access-requests/${asked.requests[0].id}`, { action: 'grant', role: 'viewer' });
  check((await stranger.json('GET', url)).role === 'viewer', 'Verwaltung: Anfrage annehmen geht nicht');
  check(await auditEntry(admin, 'access_granted', (e) => e.details?.board === id && JSON.stringify(e).includes('"editor"')), 'Verwaltung: Sicherheitsprotokoll nennt die annehmende Person nicht');
  // Abschalten wirkt mit der nächsten Anfrage, die Eingeladenen bleiben
  await owner.json('PATCH', url, { editorsManage: false });
  check((await invite(editor)).status === 403 && (await editor.call('DELETE', `${url}/members/${uid('stranger')}`)).status === 403 && (await editor.call('GET', `${url}/access-requests`)).status === 403, 'Verwaltung: Abschalten wirkt nicht sofort');
  check((await stranger.call('GET', url)).status === 200, 'Verwaltung: Abschalten entfernt Eingeladene');
  await owner.json('DELETE', url);
}

// Mitbesitzer: alle Rechte des Besitzers, außer Löschen, Übertragen und dem Umgang mit Mitbesitzern. E-Mail-Adressen anderer sehen sie nicht.
async function coOwners(people) {
  const { owner, editor, commenter, viewer, stranger, admin } = people;
  const { id, url } = await ownBoard(owner, 'Mitbesitz', [{ id: 'f1', type: 'frame', x: 0, y: 0, w: 400, h: 300, title: 'Folie', z: 0 }]);
  const uid = (n) => String(people.ids[n]);
  const role = (p, n, r) => p.call('PATCH', `${url}/members/${uid(n)}`, { role: r });
  const roleOf = async (p) => JSON.parse((await p.call('GET', url)).text).role;
  for (const r of ['editor', 'commenter', 'viewer']) await owner.json('POST', `${url}/members`, { email: `${r}@example.org`, role: r });
  await owner.json('PATCH', url, { editorsManage: true });
  check((await owner.call('POST', `${url}/members`, { email: 'stranger@example.org', role: 'owner' })).status === 400 && (await stranger.call('GET', url)).status === 403, 'Mitbesitzer: direkt als Mitbesitzer eingeladen');
  for (const p of [editor, commenter, viewer, stranger]) check((await role(p, 'editor', 'owner')).status === 403, `Mitbesitzer: ${p.name} ernennt`);
  check((await role(owner, 'editor', 'owner')).status === 200 && (await roleOf(editor)) === 'owner', 'Mitbesitzer: Ernennen wirkt nicht');
  check(await auditEntry(admin, 'co_owner_added', (e) => e.details?.board === id), 'Mitbesitzer: Ernennung fehlt im Sicherheitsprotokoll');
  // Darf verwalten …
  for (const [method, path, body] of [['PATCH', '', { linkAccess: 'view' }], ['PATCH', '', { copyPolicy: 'editors' }], ['GET', '/guest-links'], ['POST', '/archive'], ['DELETE', '/archive'], ['PATCH', `/members/${uid('viewer')}`, { role: 'commenter' }]]) {
    check((await editor.call(method, url + path, body)).status === 200, `Mitbesitzer: darf nicht ${method} ${path || 'Board'} ${JSON.stringify(body || '')}`);
  }
  await owner.json('PATCH', url, { linkAccess: 'private' });
  // … aber nicht löschen, übertragen oder über Mitbesitzer entscheiden
  check((await role(owner, 'commenter', 'owner')).status === 200, 'Mitbesitzer: zweite Person nicht ernannt');
  for (const [method, path, body] of [['DELETE', ''], ['POST', '/owner', { userId: uid('editor') }], ['PATCH', `/members/${uid('viewer')}`, { role: 'owner' }], ['PATCH', `/members/${uid('commenter')}`, { role: 'viewer' }], ['DELETE', `/members/${uid('commenter')}`]]) {
    check((await editor.call(method, url + path, body)).status === 403, `Mitbesitzer: darf ${method} ${path || 'Board'} ${JSON.stringify(body || '')}`);
  }
  check((await editor.call('POST', `${url}/members`, { email: 'commenter@example.org', role: 'viewer' })).status === 400 && (await roleOf(commenter)) === 'owner', 'Mitbesitzer: durch erneutes Einladen herabgestuft');
  await editor.call('PATCH', `${url}/members/${uid('owner')}`, { role: 'viewer' });
  await editor.call('DELETE', `${url}/members/${uid('owner')}`);
  await owner.json('PUT', `${url}/favorite`);
  check((await editor.call('DELETE', `${url}/members/${uid('owner')}`)).status === 400 && (await owner.json('GET', url)).favorite === true && (await roleOf(owner)) === 'owner', 'Mitbesitzer: Besitzer verändert');
  // Adressen
  const seen = await editor.json('GET', `${url}/members`);
  check(seen.mainOwner === false && !JSON.stringify(seen).includes('@example.org'), 'Mitbesitzer: E-Mail-Adressen sichtbar');
  check(JSON.stringify(await owner.json('GET', `${url}/members`)).includes('editor@example.org'), 'Mitbesitzer: Besitzer sieht die Adressen nicht mehr');
  // Anfragen erreichen auch Mitbesitzer
  await stranger.json('POST', `${url}/access-request`, { role: 'viewer', message: 'Mitbesitz' });
  check((await editor.call('GET', '/api/notifications')).text.includes('access_request'), 'Mitbesitzer: keine Meldung über Zugriffsanfragen');
  const asked = await editor.json('GET', `${url}/access-requests`);
  check(asked.requests.length === 1 && !JSON.stringify(asked).includes('@example.org'), 'Mitbesitzer: Anfrage fehlt oder zeigt die Adresse');
  await editor.json('POST', `${url}/access-requests/${asked.requests[0].id}`, { action: 'deny' });
  // Die nächste Retro gehört wie die Serie dem Besitzer, der Mitbesitzer bleibt es
  const next = `/api/boards/${(await editor.json('POST', `${url}/next-retro`, {})).id}`;
  check((await owner.json('GET', next)).mainOwner === true && (await editor.json('GET', next)).mainOwner === false && (await editor.json('GET', next)).role === 'owner', 'Mitbesitzer: nächste Retro wechselt den Besitzer');
  await owner.json('DELETE', next);
  // Sie übernimmt die Struktur, keine Beiträge und Ergebnisse
  const part = (k, type, o) => ({ id: k, type, x: 0, y: 0, w: 100, h: 100, z: 1, ...o });
  const retro = await ownBoard(owner, 'Retro', [part('rahmen', 'frame', { title: 'Gut' }), part('form', 'shape', { shape: 'rect', author: 'x' }), part('ergebnis', 'frame', { title: 'Stimmung', outcome: true }), part('balken', 'shape', { shape: 'rect', outcome: true }),
    part('tab', 'table', { rows: 1, cols: 1, cells: [['a']], author: 'x' }), part('stimmen', 'table', { rows: 1, cols: 1, cells: [['a']], outcome: true }), part('sticker', 'emoji', { char: '🎉', author: 'x' }), part('vorlage', 'emoji', { char: '🎯' }), part('geheim', 'shape', { shape: 'rect', anon: true })]);
  const after = `/api/boards/${(await owner.json('POST', `${retro.url}/next-retro`, {})).id}`;
  const left = Object.values((await pollClient(owner, after)).hello.board.elements).map((e) => e.char || e.title || e.type).sort().join();
  check(left === 'Gut,shape,table,🎯', `Nächste Retro: übernommen → ${left}`);
  for (const x of [retro.url, after]) await owner.json('DELETE', x);
  // Übersicht: geteilt, nicht als eigenes Board
  const list = await editor.json('GET', '/api/boards');
  check(!list.owned.some((b) => b.id === id) && list.shared.find((b) => b.id === id)?.role === 'owner' && list.shared.find((b) => b.id === id).mainOwner === false, 'Mitbesitzer: Übersicht');
  // Entziehen wirkt sofort, auch in der offenen Verbindung; selbst gehen darf man immer
  const live = await pollClient(editor, url);
  await owner.json('PATCH', `${url}/members/${uid('editor')}`, { role: 'editor' });
  check((await live.next()).includes('"reload"') && (await roleOf(editor)) === 'editor' && (await editor.call('PATCH', url, { linkAccess: 'edit' })).status === 403, 'Mitbesitzer: Entziehen wirkt nicht sofort');
  check((await commenter.call('DELETE', `${url}/members/${uid('commenter')}`)).status === 200 && (await commenter.call('GET', url)).status === 403, 'Mitbesitzer: kann nicht selbst gehen');
  await owner.json('DELETE', url);

  // Konto gelöscht, Boards ebenfalls: Das Board mit Mitbesitzer bleibt bei diesem, das andere verschwindet
  const u = await admin.json('POST', '/api/admin/users', { name: 'geht', email: 'geht@example.org', password: PASSWORD, role: 'user' });
  const leaving = await login(new Person('geht'), 'geht@example.org');
  const shared = await ownBoard(leaving, 'Bleibt'), alone = await ownBoard(leaving, 'Geht');
  await leaving.json('POST', `${shared.url}/members`, { email: 'editor@example.org', role: 'editor' });
  await leaving.json('PATCH', `${shared.url}/members/${uid('editor')}`, { role: 'owner' });
  await admin.json('DELETE', `/api/admin/users/${u.id}?boards=delete`);
  const kept = await editor.json('GET', shared.url);
  check(kept.mainOwner === true && !(await editor.json('GET', `${shared.url}/members`)).members.length && (await admin.call('GET', alone.url)).status === 404, 'Mitbesitzer: Boards nach dem Löschen des Kontos');
  await editor.json('DELETE', shared.url);
}

// Vorgaben der Administration für Link-Freigaben
async function sharePolicy(people) {
  const { owner, viewer, stranger, admin } = people;
  const set = (collab) => admin.json('PUT', '/api/admin/settings', { collab });
  const { id, url } = await ownBoard(owner, 'Vorgaben');
  await owner.json('POST', `${url}/members`, { email: 'viewer@example.org', role: 'viewer' });
  await owner.json('PATCH', url, { linkAccess: 'edit' });
  check((await stranger.json('GET', url)).role === 'editor', 'Vorgaben: Gegenprobe');
  // Senken wirkt sofort, auch in der offenen Verbindung; darüber geht nichts mehr
  const live = await pollClient(stranger, url);
  await set({ linkMax: 'view' });
  check((await live.next()).includes('"reload"') && (await stranger.json('GET', url)).role === 'viewer', 'Vorgaben: bestehende Freigabe nicht gesenkt');
  for (const p of [owner, admin]) check((await p.call('PATCH', url, { linkAccess: 'comment' })).status === 403, `Vorgaben: ${p.name} gibt mehr frei als erlaubt`);
  check((await owner.call('PATCH', url, { linkAccess: 'view' })).status === 200, 'Vorgaben: erlaubte Stufe abgelehnt');
  await set({ linkMax: 'private' });
  check((await stranger.call('GET', url)).status === 403 && (await viewer.call('GET', url)).status === 200, 'Vorgaben: Link-Freigaben ganz abgeschaltet');
  await set({ linkMax: 'unsinn' });
  check((await admin.json('GET', '/api/admin/settings')).collab.linkMax === 'private', 'Vorgaben: ungültige Stufe übernommen');
  await set({ linkMax: 'edit' });
  // Rolle beim Einladen
  await set({ shareDefaultRole: 'viewer' });
  await owner.json('POST', `${url}/members`, { email: 'commenter@example.org' });
  check((await people.commenter.json('GET', url)).role === 'viewer' && (await owner.json('GET', `${url}/members`)).defaultRole === 'viewer', 'Vorgaben: Rolle beim Einladen');
  await set({ shareDefaultRole: 'editor' });
  // Ablauf ohne Nutzung: Ein Aufruf über den Link verlängert, der eines Mitglieds nicht
  const db = new Client({ connectionString: process.env.DATABASE_URL });
  await db.connect();
  try {
    const old = () => db.query(`UPDATE boards SET link_used_at = now() - interval '10 days' WHERE id = $1`, [id]);
    const fresh = async () => (await db.query(`SELECT link_used_at > now() - interval '1 day' AS x FROM boards WHERE id = $1`, [id])).rows[0].x;
    await owner.json('PATCH', url, { linkAccess: 'view' });
    await old();
    for (const p of [owner, viewer, admin]) await p.json('GET', url);
    await new Promise((r) => setTimeout(r, 200));
    check(!(await fresh()), 'Vorgaben: Aufruf eines Mitglieds zählt als Nutzung des Links');
    await stranger.json('GET', url);
    for (let i = 0; i < 40 && !(await fresh()); i++) await new Promise((r) => setTimeout(r, 50));
    check(await fresh(), 'Vorgaben: Nutzung über den Link nicht vermerkt');
    await set({ linkExpireDays: 8 });
    check((await stranger.call('GET', url)).status === 200, 'Vorgaben: genutzte Freigabe beendet');
    // Durchgehend verbunden ist auch Nutzung
    const open = await pollClient(stranger, url);
    await old();
    await set({ linkExpireDays: 7 });
    check((await stranger.call('GET', url)).status === 200, 'Vorgaben: Freigabe endet trotz offener Verbindung');
    await owner.json('PATCH', url, { linkAccess: 'private' });
    await open.next();
    await owner.json('PATCH', url, { linkAccess: 'view' });
    await old();
    await set({ linkExpireDays: 6 });
    check((await stranger.call('GET', url)).status === 403 && (await viewer.call('GET', url)).status === 200, 'Vorgaben: ungenutzte Freigabe nicht beendet');
    check(await auditEntry(admin, 'link_expired', (e) => (e.details?.boards || []).includes(id)), 'Vorgaben: Ablauf fehlt im Sicherheitsprotokoll');
  } finally {
    await db.end();
  }
  await set({ linkExpireDays: 0 });
  await owner.json('DELETE', url);
}

// Kartenfelder, Ebenen und Gruppenarbeit: Rollen, Grenzen und wer was erfährt
async function boardConfig(people) {
  const { owner, editor, commenter, viewer, stranger } = people;
  const mark = `MARKE-FELD-${Math.random().toString(36).slice(2, 8)}`;
  const card = (id, x, o = {}) => ({ id, type: 'card', x, y: 0, w: 250, h: 150, title: id, z: 1, ...o });
  const { id, url } = await ownBoard(owner, 'Felder', [
    { id: 'f1', type: 'frame', x: 0, y: 0, w: 400, h: 300, title: 'Eins', z: 0 }, { id: 'f2', type: 'frame', x: 1000, y: 0, w: 400, h: 300, title: 'Zwei', z: 0 },
    { id: 'geheim', type: 'frame', x: 2000, y: 0, w: 400, h: 300, title: 'Verborgen', concealed: true, z: 0 },
    card('c1', 20), card('c2', 1020), card('versteckt', 2020), { id: 's1', type: 'sticky', x: 20, y: 180, w: 60, h: 60, text: 'x', z: 2 },
    { id: 'v1', type: 'connector', from: { id: 'c1' }, to: { id: 'c2' }, z: 3 },
  ]);
  for (const r of ['editor', 'commenter', 'viewer']) await owner.json('POST', `${url}/members`, { email: `${r}@example.org`, role: r });
  const join = async (p) => {
    const c = await pollClient(p, url);
    // Wer nur ansieht oder kommentiert, bekommt für solche Operationen schon 403
    const send = async (...ops) => {
      const r = await p.call('POST', `${url}/ops`, { clientId: c.client, ops });
      check(r.status === (p === owner || p === editor ? 200 : 403), `Felder: ${p.name} ${ops[0].op} → ${r.status} ${r.text.slice(0, 120)}`);
      return r.text;
    };
    return { ...c, send };
  };
  const O = await join(owner), E = await join(editor);
  const board = async (p = owner) => (await pollClient(p, url)).hello.board;
  const field = (fid, type, o = {}) => ({ op: 'cardFields', action: 'add', item: { id: fid, name: fid, type, ...o } });
  const layer = (lid, o = {}) => ({ op: 'layers', action: 'add', item: { id: lid, name: lid, ...o } });
  const lock = (lid, locked) => ({ op: 'layers', action: 'set', item: { id: lid, locked } });

  // Rollen
  for (const p of [commenter, viewer]) {
    const c = await join(p);
    for (const op of [field('cf_fremd', 'text'), layer('l_fremd'), { op: 'breakout', action: 'start', frames: ['f1'] }]) await c.send(op);
    const s = (await board()).session;
    check(!s.cardFields?.length && !s.layers?.length && !s.breakout, `Felder: ${p.name} legt etwas an`);
  }
  // Ungültiges ändert nichts
  for (const op of [field('falsch', 'text'), field('__proto__', 'text'), field('cf_auswahl', 'select'), field('cf_auswahl', 'select', { options: 'x' }), field('cf_auswahl', 'html'), field('cf_auswahl', 'text', { name: '  ' }), layer('x'), layer('l_ebene', { name: {} }),
    { op: 'cardFields', action: 'set' }, { op: 'layers', action: 'move', id: 'l_nix', to: 0 }, { op: 'layers', action: 'remove' }]) await E.send(op);
  const empty = (await board()).session;
  check(!empty.cardFields?.length && !empty.layers?.length, `Felder: Ungültiges übernommen: ${JSON.stringify([empty.cardFields, empty.layers])}`);

  await E.send(field('cf_text', 'text'), field('cf_zahl', 'number'), field('cf_datum', 'date'), field('cf_wahl', 'select', { options: ['Hoch', 'Tief', 'hoch', ''] }));
  let s = (await board()).session;
  check(s.cardFields?.length === 4 && JSON.stringify(s.cardFields[3].options) === '["Hoch","Tief"]', 'Felder: Anlegen geht nicht');
  await E.send(field('cf_zahl', 'text'), { op: 'cardFields', action: 'set', item: { id: 'cf_zahl', type: 'text' } }, { op: 'cardFields', action: 'move', id: 'cf_wahl', to: 0 });
  s = (await board()).session;
  check(s.cardFields[0].id === 'cf_wahl' && s.cardFields.find((x) => x.id === 'cf_zahl').type === 'number', 'Felder: Art änderbar oder Ordnen geht nicht');
  await E.send(...Array.from({ length: 25 }, (_, i) => field(`cf_viele${i + 10}`, 'text')));
  check((await board()).session.cardFields.length === 20, 'Felder: Grenze greift nicht');
  await O.send(...Array.from({ length: 25 }, (_, i) => ({ op: 'cardFields', action: 'remove', id: `cf_viele${i + 10}` })));

  // Werte
  const set = (eid, values) => E.send({ op: 'patch', id: eid, set: values });
  await set('c1', { cf_text: mark, cf_zahl: '12.5', cf_datum: '2026-02-28', cf_wahl: 'Hoch' });
  let c1 = (await board()).elements.c1;
  check(c1.cf_text === mark && c1.cf_zahl === '12.5' && c1.cf_datum === '2026-02-28' && c1.cf_wahl === 'Hoch', 'Felder: Werte gehen nicht');
  for (const bad of [{ cf_zahl: 'zwölf' }, { cf_datum: '2026-02-31' }, { cf_wahl: 'Mittel' }, { cf_text: { a: 1 } }, { cf_unbekannt: 'x' }]) {
    await set('c1', bad);
    const now = (await board()).elements.c1;
    check(now.cf_unbekannt === undefined && now.cf_zahl === '12.5' && now.cf_datum === '2026-02-28' && now.cf_wahl === 'Hoch' && now.cf_text === mark, `Felder: ungültiger Wert übernommen: ${JSON.stringify(bad)}`);
  }
  // Verborgenes: weder in der Begrüßung noch im Strom
  const watcher = await join(viewer);
  await O.send({ op: 'patch', id: 'versteckt', set: { cf_text: `${mark}-VERBORGEN` } });
  check((await board()).elements.versteckt.cf_text === `${mark}-VERBORGEN`, 'Gegenprobe: Wert im verborgenen Bereich fehlt');
  await O.send({ op: 'patch', id: 's1', set: { text: 'danach' } });
  const seen = await watcher.next();
  check(seen.includes('danach') && !seen.includes('VERBORGEN') && !JSON.stringify(await board(viewer)).includes('VERBORGEN'), 'Felder: Wert aus verborgenem Bereich verraten');

  // API
  const tokens = {};
  for (const [name, p] of Object.entries({ editor, viewer, stranger })) tokens[name] = await p.json('POST', '/api/auth/tokens', { name: 'Felder', scope: 'write', days: 30, password: PASSWORD });
  const viaApi = async (name, method, path, body) => {
    const r = await fetch(`${BASE}/api/v1/boards/${id}${path}`, { method, headers: { Authorization: `Bearer ${tokens[name].token}`, 'Content-Type': 'application/json' }, body: body && JSON.stringify(body) });
    const text = await r.text();
    return { status: r.status, text, data: text ? JSON.parse(text) : null };
  };
  await E.send(layer('l_eins'), layer('l_zwei'));
  const info = await viaApi('viewer', 'GET', '');
  check(info.data?.cardFields?.length === 4 && info.data.layers?.length === 2, `Felder: API nennt sie nicht: ${info.text.slice(0, 200)}`);
  check((await viaApi('stranger', 'GET', '')).status === 404, 'Felder: API nennt sie Fremden');
  check((await viaApi('viewer', 'PATCH', '/elements/c1', { fields: { cf_wahl: 'Tief' } })).status === 403, 'Felder: Ansehen ändert über die API');
  const patched = await viaApi('editor', 'PATCH', '/elements/c1', { fields: { cf_wahl: 'Tief', cf_datum: null }, layerId: 'l_eins' });
  check(patched.status === 200 && patched.data.fields.cf_wahl === 'Tief' && !patched.data.fields.cf_datum && patched.data.fields.cf_text === mark && patched.data.layerId === 'l_eins', `Felder: API ändert falsch: ${patched.text.slice(0, 300)}`);
  for (const bad of [{ fields: { cf_wahl: 'Mittel' } }, { fields: { cf_fehlt: 'x' } }, { fields: 'x' }, { layerId: 'l_fehlt' }]) check((await viaApi('editor', 'PATCH', '/elements/c1', bad)).status === 400, `Felder: API nimmt an: ${JSON.stringify(bad)}`);
  await owner.json('PATCH', url, { copyPolicy: 'owner' });
  const closed = await viaApi('viewer', 'GET', '');
  check(closed.status === 200 && !closed.text.includes('cf_wahl') && !closed.text.includes('l_eins'), 'Felder: API nennt sie trotz „Kopieren nur für Besitzer“');
  await owner.json('PATCH', url, { copyPolicy: 'all' });

  // Gesperrte Ebene: ändern, löschen, hinein, heraus – auch für den Besitzer und die API
  await E.send(lock('l_eins', true));
  const before = JSON.stringify((await board()).elements);
  for (const op of [{ op: 'patch', id: 'c1', set: { title: 'anders' } }, { op: 'patch', id: 'c1', set: { layer: 'l_zwei' } }, { op: 'patch', id: 'c1', set: {}, unset: ['layer'] }, { op: 'upsert', el: card('c1', 500) }, { op: 'delete', id: 'c1' },
    { op: 'ttext', id: 'c1', field: 'title', ops: [{ p: 0, i: 'x' }], base: O.hello.seq, opId: 'ebene1' }, { op: 'patch', id: 's1', set: { layer: 'l_eins' } }, { op: 'upsert', el: card('neuDrauf', 500, { layer: 'l_eins' }) }]) {
    await O.send(op);
    check(JSON.stringify((await board()).elements) === before, `Ebene: Sperre greift nicht: ${JSON.stringify(op).slice(0, 120)}`);
  }
  const refused = await viaApi('editor', 'PATCH', '/elements/c1', { title: 'anders' }), kept = await viaApi('editor', 'DELETE', '/elements/c1');
  check(refused.status === 409 && refused.data.error.code === 'locked' && kept.status === 409, `Ebene: API umgeht die Sperre (${refused.status}, ${kept.status})`);
  // Kopien nehmen beides mit
  const copy = `/api/boards/${(await editor.json('POST', `${url}/duplicate`, {})).id}`;
  const copied = (await pollClient(editor, copy)).hello.board;
  check(copied.session.cardFields?.length === 4 && copied.session.layers?.length === 2 && Object.values(copied.elements).some((e) => e.cf_text === mark && e.layer === 'l_eins'), 'Felder: Kopie verliert Felder oder Ebenen');
  await editor.json('DELETE', copy);
  // Ebene löschen: Der Inhalt bleibt und ist wieder frei
  await E.send({ op: 'layers', action: 'remove', id: 'l_eins' });
  check((await board()).elements.c1, 'Ebene: Inhalt mit gelöscht');
  await set('c1', { title: 'frei' });
  c1 = (await board()).elements.c1;
  check(c1.title === 'frei' && !c1.layer, 'Ebene: Inhalt nach dem Löschen der Ebene nicht frei');
  await E.send({ op: 'cardFields', action: 'remove', id: 'cf_text' });
  check((await board()).session.cardFields.some((x) => x.id === 'cf_text') && (await board()).elements.versteckt.cf_text, 'Felder: Bearbeiten löscht Werte aus verborgenen Bereichen');
  const vid = (await owner.json('POST', `${url}/versions`, {})).id;
  await O.send({ op: 'cardFields', action: 'remove', id: 'cf_text' });
  check((await board()).elements.c1.cf_text === undefined, 'Felder: Werte bleiben nach dem Löschen des Feldes');

  // Version: bringt keine Werte gelöschter Felder zurück und umgeht keine gesperrte Ebene
  const restore = () => owner.call('POST', `${url}/versions/${vid}/restore`, {});
  await O.send({ op: 'patch', id: 'c2', set: { layer: 'l_zwei', title: 'nach der Version' } }, lock('l_zwei', true));
  const refusedVersion = await restore();
  check(refusedVersion.status === 409 && (await board()).elements.c2.title === 'nach der Version', `Ebene: Version umgeht die Sperre → ${refusedVersion.status}`);
  await O.send(lock('l_zwei', false));
  const restored = await restore();
  const back = await board();
  check(restored.status === 200 && back.elements.c2.title === 'c2' && back.elements.c1.cf_wahl === 'Tief', `Version: Wiederherstellen geht nicht → ${restored.status} ${restored.text.slice(0, 120)}`);
  check(!JSON.stringify(back.elements).includes(mark), 'Version: Werte eines gelöschten Feldes kommen zurück');
  await owner.json('POST', `${url}/versions`, {}); // speichert den Stand
  check(!JSON.stringify((await owner.json('GET', `/api/search?q=${mark}`))).includes(id), 'Version: Suche findet Werte eines gelöschten Feldes');
  // Das Wiederherstellen trennt alle Verbindungen
  Object.assign(O, await join(owner));
  Object.assign(E, await join(editor));

  // Gruppenarbeit: Teilnehmende erfahren nur den eigenen Frame
  const ids = people.ids, V = await join(viewer), C = await join(commenter);
  await E.send({ op: 'breakout', action: 'start', frames: ['geheim'] });
  check(!(await board()).session.breakout, 'Gruppenarbeit: nur mit verborgenem Frame gestartet');
  await O.send({ op: 'breakout', action: 'start', frames: ['f1', 'f2', 'geheim', 'c1'], hold: true, assign: { [ids.viewer]: 'f1', [ids.commenter]: 'f2', [ids.editor]: 'geheim', 999999: 'f1' } });
  const all = (await board()).session.breakout;
  check(JSON.stringify(all?.frames) === '["f1","f2"]' && all.assign[ids.viewer] === 'f1' && all.assign[ids.commenter] === 'f2' && all.assign[ids.editor] === '' && all.assign[999999] === undefined, `Gruppenarbeit: falsch verteilt: ${JSON.stringify(all)}`);
  const own = (await board(viewer)).session.breakout, streams = [await V.next(), await C.next()];
  check(own?.mine === 'f1' && !own.assign && !own.frames && !own.byId, `Gruppenarbeit: Begrüßung verrät mehr: ${JSON.stringify(own)}`);
  check(streams[0].includes('"mine":"f1"') && streams[1].includes('"mine":"f2"') && !streams.some((t) => t.includes('"assign"')), 'Gruppenarbeit: Strom verrät fremde Zuteilungen');
  for (const [who, p] of [['Ansehen', V], ['Kommentieren', C], ['Bearbeiten', E]]) {
    for (const op of [{ action: 'stop' }, { action: 'shuffle' }, { action: 'hold', hold: false }, { action: 'assign', uid: ids.viewer, frame: 'f2' }]) {
      const reply = await p.send({ op: 'breakout', ...op });
      check(!reply.includes('"assign":{'), `Gruppenarbeit: Antwort an ${who} verrät die Zuteilung`);
    }
    check(JSON.stringify((await board()).session.breakout) === JSON.stringify(all), `Gruppenarbeit: ${who} steuert sie`);
  }
  // Umsetzen, dann verliert ein Frame seine Eignung: Die Person wandert mit
  await O.send({ op: 'breakout', action: 'assign', uid: ids.viewer, frame: 'geheim' });
  check((await board(viewer)).session.breakout.mine === 'f1', 'Gruppenarbeit: verborgenem Frame zugeteilt');
  await O.send({ op: 'breakout', action: 'assign', uid: ids.viewer, frame: 'f2' });
  check((await board(viewer)).session.breakout.mine === 'f2', 'Gruppenarbeit: Umsetzen geht nicht');
  await O.send({ op: 'patch', id: 'f2', set: { concealed: true } });
  check((await board(viewer)).session.breakout.mine === 'f1' && (await board(commenter)).session.breakout.mine === 'f1', 'Gruppenarbeit: Personen bleiben im verborgenen Frame');
  await O.send({ op: 'breakout', action: 'stop' });
  check(!(await board(viewer)).session.breakout, 'Gruppenarbeit: Beenden geht nicht');
  // Nachzügler
  await O.send({ op: 'breakout', action: 'start', frames: ['f1'] });
  await owner.json('POST', `${url}/members`, { email: 'stranger@example.org', role: 'viewer' });
  check((await board(stranger)).session.breakout?.mine === 'f1', 'Gruppenarbeit: Nachzügler nicht zugeteilt');
  // Archivieren beendet sie
  await owner.json('POST', `${url}/archive`);
  check(!(await board(viewer)).session.breakout, 'Gruppenarbeit: läuft im Archiv weiter');
  for (const [name, p] of Object.entries({ editor, viewer, stranger })) await p.json('DELETE', `/api/auth/tokens/${tokens[name].info.id}`);
  await owner.json('DELETE', url);
}

// Notizfeld zum Board: lesen, wer das Board sieht, schreiben, wer es bearbeitet; nichts geht still verloren
async function boardNotes(people) {
  const { owner, editor, commenter, viewer, stranger, anon } = people;
  const mark = `MARKE-FELD-${Math.random().toString(36).slice(2, 8)}`;
  const { id, url } = await ownBoard(owner, 'Notizfeld', [{ id: 'n1', type: 'sticky', x: 0, y: 0, w: 100, h: 100, text: 'x', z: 1 }]);
  for (const r of ['editor', 'commenter', 'viewer']) await owner.json('POST', `${url}/members`, { email: `${r}@example.org`, role: r, notify: false });
  const { token } = await owner.json('POST', `${url}/guest-links`, { role: 'viewer', days: 7 });
  const guest = new Person('gast-notizfeld');
  await guest.json('POST', '/api/guest/join', { token, name: 'Gast', consent: true });
  const put = (p, text, rev, runs = [], tag) => p.call('PUT', `${url}/board-notes`, { text, runs, rev, tag });
  check(JSON.stringify(await viewer.json('GET', `${url}/board-notes`)) === '{"text":"","runs":[],"rev":0}', 'Notizfeld: anfangs nicht leer');
  const link = `${BASE}/board/${id}#el=n1`, live = await pollClient(viewer, url);
  const first = await put(editor, `${mark} Ziel\u0000`, 0, [{ s: 0, e: 5, b: true, x1: 'fremd', c: 'url(x)' }, { s: 6, e: 8, l: 'javascript:alert(1)' }, { s: 8, e: 10, l: link }, { s: 9000, e: 9999, i: true }, 'x']);
  check(first.status === 200 && JSON.stringify(JSON.parse(first.text).runs) === JSON.stringify([{ s: 0, e: 5, b: true }, { s: 8, e: 10, l: link }]) && JSON.parse(first.text).text === `${mark} Ziel`, `Notizfeld: Formatierung nicht bereinigt → ${first.status} ${first.text.slice(0, 300)}`);
  const heard = await live.next();
  check(heard.includes('{"type":"boardNotes","rev":1}') && !heard.includes(mark), `Notizfeld: Meldung an andere → ${heard.slice(0, 200)}`);
  for (const p of [owner, editor, commenter, viewer, guest]) check((await p.call('GET', `${url}/board-notes`)).text.includes(mark), `Notizfeld: ${p.name} liest nicht`);
  for (const p of [commenter, viewer, guest, stranger, anon]) check([401, 403].includes((await put(p, 'fremd', 1)).status), `Notizfeld: ${p.name} schreibt`);
  for (const p of [stranger, anon]) {
    const r = await p.call('GET', `${url}/board-notes`);
    check([401, 403].includes(r.status) && !r.text.includes(mark), `Notizfeld: ${p.name} liest`);
  }
  // Gleichzeitig geändert, ungültig
  check((await put(owner, 'alt', 0)).status === 409 && (await put(owner, `${mark} zwei`, 1, [{ s: 0, e: 5, l: link }])).status === 200 && (await put(editor, 'alt', 1)).text.includes('"notes_changed"'), 'Notizfeld: veralteter Stand überschreibt');
  const both = await Promise.all([put(owner, `${mark} a`, 2, [{ s: 0, e: 5, l: link }]), put(editor, `${mark} b`, 2, [{ s: 0, e: 5, l: link }])]);
  check(both.map((r) => r.status).sort().join() === '200,409', `Notizfeld: gleichzeitig → ${both.map((r) => r.status)}`);
  for (const [text, rev] of [['x'.repeat(20001), 3], [{ a: 1 }, 3], [undefined, 3], ['x', '3'], ['x', -1], ['x', 1.5]]) check((await put(editor, text, rev)).status === 400, `Notizfeld: angenommen ${typeof text} ${rev}`);
  // Sperre der Moderation
  const ops = async (...list) => owner.json('POST', `${url}/ops`, { clientId: (await pollClient(owner, url)).client, ops: list });
  await ops({ op: 'moderation', active: true, editLock: true });
  check((await put(editor, 'gesperrt', 3)).text.includes('"edit_lock"') && (await put(owner, `${mark} drei`, 3, [{ s: 0, e: 5, l: link }])).status === 200, 'Notizfeld: Sperre der Moderation');
  await ops({ op: 'moderation', active: false });
  // Inkognito: bleibt benutzbar und nennt niemanden
  await ops({ op: 'incognito', active: true });
  check((await put(editor, `${mark} vier`, 4, [{ s: 0, e: 5, l: link }])).status === 200 && !/editor|owner|"by"/.test((await viewer.call('GET', `${url}/board-notes`)).text), 'Notizfeld: im Inkognito-Modus');
  await ops({ op: 'incognito', active: false });
  // Steht sonst nirgends
  const texts = [JSON.stringify((await pollClient(viewer, url)).hello), (await viewer.call('GET', url)).text, (await viewer.call('GET', '/api/boards')).text, (await viewer.call('GET', `${url}/activity`)).text];
  check(!texts.join().includes(mark), 'Notizfeld: steht in anderen Antworten');
  // Antwort verloren: Wer die Kennung der eigenen Speicherung kennt, erfährt, ob sie angekommen ist, auch wenn andere schon darauf aufbauen
  const tag = 'speicherung-0001', other = 'speicherung-0002', keep = [{ s: 0, e: 5, l: link }];
  const asks = async (p, q) => JSON.parse((await p.call('GET', `${url}/board-notes?saved=${encodeURIComponent(q)}`)).text).saved;
  check((await put(editor, `${mark} fünf`, 5, keep, tag)).status === 200 && (await put(owner, `${mark} sechs`, 6, keep, other)).status === 200 && (await put(editor, 'alt', 5, [], 'speicherung-0003')).status === 409, 'Notizfeld: Speichern mit Kennung');
  check(await asks(editor, `speicherung-0003,${tag}`) === tag && await asks(editor, 'speicherung-0003') === undefined && await asks(editor, "x','%_") === undefined, 'Notizfeld: verlorene Antwort nicht erkannt');
  for (const bad of ['kurz', 5, ['speicherung-0009'], 'x'.repeat(41), 'speicher ung-01']) check((await put(editor, 'x', 7, [], bad)).status === 400, `Notizfeld: Kennung angenommen ${JSON.stringify(bad)}`);
  check(!/speicherung-/.test((await viewer.call('GET', `${url}/board-notes`)).text), 'Notizfeld: Kennungen anderer gehen hinaus');
  // Kopie: Verweise zeigen auf die Kopie, das Original bleibt
  const copy = (await viewer.json('POST', `${url}/duplicate`, {})).id, copied = (await viewer.call('GET', `/api/boards/${copy}/board-notes`)).text;
  check(copied.includes(mark) && copied.includes(`/board/${copy}#el=n1`) && !copied.includes(id) && (await owner.call('GET', `${url}/board-notes`)).text.includes(link), `Notizfeld: Kopie → ${copied.slice(0, 300)}`);
  await viewer.json('DELETE', `/api/boards/${copy}`);
  await owner.json('POST', `${url}/archive`);
  check((await put(owner, 'x', 7)).status === 403 && (await viewer.call('GET', `${url}/board-notes`)).status === 200, 'Notizfeld: im Archiv änderbar oder nicht lesbar');
  await owner.json('DELETE', url);
}

// Dokumente: Der Inhalt geht nur auf Abruf hinaus und nur an die, die das Element sehen
async function documents(people) {
  const { admin, owner, editor, commenter, viewer, stranger, anon } = people;
  const mark = `MARKE-DOK-${Math.random().toString(36).slice(2, 8)}`, body = { text: `# Leitfaden\n${'x '.repeat(400)}\n${mark}`, runs: [{ s: 2, e: 6, b: true }] };
  const doc = (id, x, more = {}) => ({ id, type: 'doc', x, y: 0, w: 300, h: 400, title: 'Leitfaden', body, z: 1, ...more });
  const { id, url } = await ownBoard(owner, 'Dokumente', [doc('d1', 0)]);
  for (const r of ['editor', 'commenter', 'viewer']) await owner.json('POST', `${url}/members`, { email: `${r}@example.org`, role: r, notify: false });
  const { token } = await owner.json('POST', `${url}/guest-links`, { role: 'viewer', days: 7 });
  const guest = new Person('gast-dokumente');
  await guest.json('POST', '/api/guest/join', { token, name: 'Gast', consent: true });
  const get = (p, eid = 'd1', base = url) => p.call('GET', `${base}/docs/${eid}`);
  const put = (p, text, rev, more = {}) => p.call('PUT', `${url}/docs/d1`, { text, runs: [], rev, ...more });
  const ops = async (p, ...list) => p.json('POST', `${url}/ops`, { clientId: (await pollClient(p, url)).client, ops: list });
  for (const p of [owner, editor, commenter, viewer, guest]) check((await get(p)).text.includes(mark), `Dokumente: ${p.name} liest nicht`);
  for (const p of [stranger, anon]) {
    const r = await get(p);
    check([401, 403].includes(r.status) && !r.text.includes(mark), `Dokumente: ${p.name} liest → ${r.status}`);
  }
  const { rev } = await editor.json('GET', `${url}/docs/d1`);
  for (const p of [commenter, viewer, guest, stranger, anon]) check([401, 403].includes((await put(p, 'fremd', rev)).status), `Dokumente: ${p.name} schreibt`);
  // Speichern: Meldung ohne Inhalt, veralteter Stand, gleichzeitig
  const live = await pollClient(viewer, url), first = await put(editor, `${body.text} zwei`, rev);
  const now = first.data?.rev;
  let heard = '';
  for (let i = 0; i < 5 && !heard.includes(`"docRev":${now}`); i++) heard += await live.next(); // davor können andere Meldungen kommen
  check(first.status === 200 && heard.includes(`"docRev":${now}`) && !heard.includes(mark), `Dokumente: Meldung an andere → ${first.status} ${heard.slice(0, 200)}`);
  check((await put(owner, 'alt', rev)).text.includes('"notes_changed"'), 'Dokumente: veralteter Stand überschreibt');
  const both = await Promise.all([put(owner, `${body.text} a`, now), put(editor, `${body.text} b`, now)]);
  check(both.map((r) => r.status).sort().join() === '200,409', `Dokumente: gleichzeitig → ${both.map((r) => r.status)}`);
  const cur = async () => (await editor.json('GET', `${url}/docs/d1`)).rev;
  for (const [text, r] of [['x'.repeat(80001), await cur()], [undefined, await cur()], ['x', 'x'], ['x', -1]]) check((await put(editor, text, r)).status === 400, `Dokumente: angenommen ${typeof text} ${r}`);
  // Nirgends sonst: Laden, Board, Listen, Aktivität, Vorschau, Einbettung
  const texts = [JSON.stringify((await pollClient(viewer, url)).hello), (await viewer.call('GET', url)).text, (await viewer.call('GET', '/api/boards')).text, (await viewer.call('GET', `${url}/activity`)).text, (await viewer.call('GET', `${url}/versions`)).text];
  check(!texts.join().includes(mark) && texts[0].includes('Leitfaden'), 'Dokumente: Inhalt steht in anderen Antworten');
  // Sperre der Moderation und Inkognito-Modus
  await ops(owner, { op: 'moderation', active: true, editLock: true });
  check((await put(editor, `${body.text} gesperrt`, await cur())).text.includes('"edit_lock"'), 'Dokumente: Sperre der Moderation');
  await ops(owner, { op: 'moderation', active: false }, { op: 'incognito', active: true });
  const quiet = await put(editor, `${body.text} im Modus`, await cur(), { incognito: true });
  check(quiet.status === 200 && !/editor/.test((await get(viewer)).text), `Dokumente: im Inkognito-Modus → ${quiet.status} ${quiet.text.slice(0, 200)}`);
  await ops(owner, { op: 'incognito', active: false });
  check((await put(editor, `${body.text} zu spät`, await cur(), { incognito: true })).text.includes('"incognito_over"') && !(await get(viewer)).text.includes('zu spät'), 'Dokumente: nach dem Inkognito-Modus ohne Namen geändert');
  const odd = await editor.call('PUT', `${url}/docs/d1`, { text: `${body.text} im Modus`, runs: [{ s: 0, e: 4, l: 'https://a.example/x\u0000y' }], rev: await cur() });
  check(odd.status === 200 && JSON.stringify((await editor.json('GET', `${url}/docs/d1`)).runs) === '[{"s":0,"e":4,"l":"https://a.example/xy"}]', `Dokumente: Link mit ungültigem Zeichen → ${odd.status} ${odd.text.slice(0, 200)}`);
  // Suche findet den Text, aber nur für die, die ihn sehen
  let found = '';
  for (let i = 0; i < 40 && !found.includes(id); i++) {
    if (i) await new Promise((r) => setTimeout(r, 250));
    found = (await viewer.call('GET', `/api/search?q=${mark}`)).text;
  }
  check(found.includes(id), `Dokumente: Suche findet den Text nicht → ${found.slice(0, 200)}`);
  check(!(await stranger.call('GET', `/api/search?q=${mark}`)).text.includes(id), 'Dokumente: Suche zeigt Fremden das Board');
  // Kopien: Element, Board, Version. Verborgenes und Privates kommt nicht mit
  await ops(owner, { op: 'upsert', el: { id: 'zu', type: 'frame', x: 5000, y: 0, w: 900, h: 900, title: 'zu', concealed: true, z: 0 } }, { op: 'upsert', el: doc('dv', 5100, { body: { text: `${mark}-VERBORGEN`, runs: [] } }) });
  check((await get(editor, 'dv')).status === 404 && (await get(owner, 'dv')).status === 200, 'Dokumente: Verborgenes lesbar');
  await ops(editor, { op: 'upsert', el: doc('k1', 900, { body: undefined, docRef: `${id}/d1` }) }, { op: 'upsert', el: doc('k2', 1800, { body: undefined, docRef: `${id}/dv` }) });
  check((await get(editor, 'k1')).text.includes('im Modus') && (await get(editor, 'k2')).status === 404, 'Dokumente: Kopie auf dem Board');
  const copy = (await viewer.json('POST', `${url}/duplicate`, {})).id, there = `/api/boards/${copy}`;
  check((await get(viewer, 'd1', there)).text.includes('im Modus') && (await get(viewer, 'dv', there)).status === 404, 'Dokumente: Kopie des Boards');
  // Ein Verweis auf ein fremdes Board holt nichts
  const theirs = await pollClient(viewer, there);
  await viewer.json('POST', `${there}/ops`, { clientId: theirs.client, ops: [{ op: 'upsert', el: doc('fremd', 900, { body: undefined, docRef: `${id}/dv` }) }] });
  check((await get(viewer, 'fremd', there)).status === 404, 'Dokumente: Verweis holt Inhalt eines anderen Boards');
  await viewer.json('DELETE', there);
  const file = await owner.call('GET', `${url}/export`);
  check(file.status !== 200 || (file.text.includes('im Modus') && !/"docRe[fv]"|"saves"/.test(file.text)), 'Dokumente: JSON-Export ohne Inhalt oder mit internen Angaben');
  // Aufbewahrung: Die frühere Fassung bleibt und steht im Export
  const hold = await admin.json('POST', '/api/admin/holds', { label: 'Dokumente', boardId: id });
  check((await put(editor, 'kurz', await cur())).status === 200, 'Dokumente: Kürzen unter Aufbewahrung');
  await new Promise((r) => setTimeout(r, 2500)); // gespeichert wird gesammelt
  const { url: once } = await admin.json('POST', `/api/admin/holds/${hold.id}/boards/${id}/export`, { confirm: true });
  const zip = unzip((await range(admin, once)).body), part = (re) => [...zip].filter(([n]) => re.test(n)).map(([, b]) => String(b)).join('\n');
  check(part(/^removed\/element/).includes('im Modus') && part(/^elements\.json$/).includes('kurz') && !part(/./).includes('"saves"'), 'Dokumente: frühere Fassung fehlt im Export der Aufbewahrung');
  await admin.json('POST', `/api/admin/holds/${hold.id}/end`);
  await owner.json('POST', `${url}/archive`);
  check((await put(owner, 'x', await cur())).status === 403 && (await get(viewer)).status === 200, 'Dokumente: im Archiv änderbar oder nicht lesbar');
}

// Synchronisierte Kopien: Den Inhalt bekommt nur, wer das Original in diesem Augenblick öffnen darf und schon kennt. Alles andere sieht gleich aus.
async function syncedCopies(people) {
  const { admin, owner, editor, commenter, viewer, stranger, anon } = people;
  const mark = `MARKE-SYNC-${Math.random().toString(36).slice(2, 8)}`, name = `${mark}-Name`;
  const note = (id, x, y, text, more = {}) => ({ id, type: 'sticky', x, y, w: 80, h: 80, text, z: 1, ...more });
  const src = await ownBoard(owner, name, [
    { id: 'f1', type: 'frame', x: 0, y: 0, w: 400, h: 300, title: 'Rahmen', z: 0 }, note('n1', 20, 20, mark), note('aussen', 2000, 0, `${mark}-AUSSEN`),
    { id: 'zu', type: 'frame', x: 230, y: 100, w: 150, h: 150, title: 'zu', concealed: true, z: 0 }, note('nx', 250, 130, `${mark}-VERBORGEN`),
    { id: 'k1', type: 'card', x: 20, y: 150, w: 100, h: 60, title: 'Karte', assignee: `${mark}-PERSON`, z: 1 }, note('solo', 3000, 0, `${mark}-SOLO`),
  ]);
  const dst = await ownBoard(editor, 'Ziel');
  // Über die Administration: Das Aufnehmen über die Adresse ist je Person und Stunde begrenzt, und die übrigen Fälle brauchen das schon oft
  const add = (p, board, role) => admin.json('POST', `${board.url}/members`, { email: `${p.name}@example.org`, role, notify: false });
  for (const [p, role] of [[owner, 'editor'], [commenter, 'editor'], [viewer, 'viewer'], [stranger, 'viewer']]) await add(p, dst, role);
  await add(editor, src, 'editor');
  await add(viewer, src, 'viewer');
  const ops = async (p, board, ...list) => p.json('POST', `${board.url}/ops`, { clientId: (await pollClient(p, board.url)).client, ops: list });
  const make = (p, ids, board = src) => p.call('POST', `${board.url}/synced`, { ids });

  // Kennung anlegen: ab Ansehen, dieselbe Auswahl ergibt dieselbe Kennung, Verborgenes und Fehlendes antworten gleich
  const made = await make(editor, ['f1']), ref = made.data?.ref;
  check(made.status === 200 && /^[\w-]{24}$/.test(ref) && !made.text.includes(src.id), `Synchronisiert: Kennung → ${made.status} ${made.text}`);
  check((await make(viewer, ['f1'])).data?.ref === ref, 'Synchronisiert: gleiche Auswahl ergibt eine andere Kennung');
  const no = [await make(editor, ['nx']), await make(editor, ['gibtsnicht']), await make(editor, ['f1', 'zu'])];
  check(no.every((r) => r.status === 400 && r.text === no[0].text), `Synchronisiert: Verborgenes verrät sich → ${no.map((r) => r.status + r.text)}`);
  check((await make(owner, ['nx'])).status === 400, 'Synchronisiert: Verborgenes lässt sich weitergeben');
  for (const bad of [[], 'f1', null, [5], Array.from({ length: 201 }, (_, i) => 'e' + i)]) check((await make(owner, bad)).status === 400, `Synchronisiert: Auswahl ${JSON.stringify(bad).slice(0, 30)} angenommen`);
  for (const p of [stranger, anon]) check([401, 403].includes((await make(p, ['f1'])).status), `Synchronisiert: ${p.name} legt eine Kennung an`);
  const solo = (await make(owner, ['solo'])).data.ref;

  // Am Element bleibt nur der Verweis, auch wenn jemand mehr mitschickt
  const copy = (id, r, more = {}) => ({ op: 'upsert', el: { id, type: 'synced', x: 0, y: 0, w: 400, h: 300, z: 1, syncRef: r, ...more } });
  await ops(editor, dst, copy('s1', ref, { title: name, text: mark, link: `https://example.org/board/${src.id}` }));
  const get = (p, refs = ref, board = dst) => p.call('GET', `${board.url}/synced?refs=${refs}`);
  const sees = async (p, r = ref, board = dst) => (await get(p, r, board)).text.includes(mark);
  const stored = JSON.stringify((await pollClient(stranger, dst.url)).hello);
  check(stored.includes(ref) && !stored.includes(mark) && !stored.includes(src.id), 'Synchronisiert: Element nennt Inhalt, Namen oder Board des Originals');

  // Wer beides darf, bekommt den Ausschnitt ohne Verborgenes, Fremdes und Personen
  const first = await get(editor), area = first.data?.areas?.[ref];
  check(first.status === 200 && area?.elements.some((e) => e.text === mark) && area.board.name === name && area.box?.w === 400, `Synchronisiert: Berechtigte sieht nichts → ${first.status} ${first.text.slice(0, 200)}`);
  check(!/-VERBORGEN|-AUSSEN|-PERSON|"concealed"|"author"/.test(first.text), 'Synchronisiert: Verborgenes, Fremdes oder Personen im Ausschnitt');
  check(!/-VERBORGEN|-PERSON/.test((await get(owner)).text), 'Synchronisiert: Besitzerin des Originals bekommt Verborgenes');
  const same = await get(editor, `${ref}:${area.stand}`);
  check(same.data?.areas[ref]?.same === true && !/"elements"/.test(same.text), 'Synchronisiert: unveränderter Stand kommt noch einmal ganz');
  // Alle anderen: dieselbe Antwort wie für eine Kennung, die es nicht gibt
  const nothing = '{"areas":{}}';
  check((await get(editor, 'x'.repeat(24))).text === nothing && (await get(editor, 'kaputt,,:::')).text === nothing, 'Synchronisiert: unbekannte Kennung');
  for (const p of [stranger, commenter]) check((await get(p)).text === nothing, `Synchronisiert: ${p.name} ohne Zugriff → ${(await get(p)).text.slice(0, 200)}`);
  // Die Administration kennt das Original nicht, auch wenn sie es öffnen dürfte
  check((await get(admin)).text === nothing, 'Synchronisiert: Administration erfährt von einem Board, das sie nicht kennt');
  for (const p of [anon]) check((await get(p)).status === 401, 'Synchronisiert: ohne Anmeldung');
  // Kennungen lösen nur ein, wo sie auf dem Board liegen
  check((await get(editor, solo)).text === nothing, 'Synchronisiert: Kennung ohne Element eingelöst');

  // Gäste und Link-Besuch
  const { token } = await editor.json('POST', `${dst.url}/guest-links`, { role: 'viewer', days: 7 });
  const guest = new Person('gast-synchron');
  await guest.json('POST', '/api/guest/join', { token, name: 'Gast', consent: true });
  check((await get(guest)).text === nothing && [401, 403].includes((await guest.call('POST', `${dst.url}/synced`, { ids: ['s1'] })).status), 'Synchronisiert: Gast sieht das Original oder legt an');
  check([401, 403].includes((await guest.call('GET', `${dst.url}/synced/${ref}`)).status), 'Synchronisiert: Gast löst');
  await owner.json('PATCH', src.url, { linkAccess: 'view' });
  check((await get(stranger)).text === nothing && (await get(guest)).text === nothing, 'Synchronisiert: offener Link verrät ein unbekanntes Board');
  await pollClient(stranger, src.url);
  const until = async (fn, what) => {
    for (let i = 0; i < 60; i++) {
      if (await fn()) return true;
      await new Promise((r) => setTimeout(r, 150));
    }
    check(false, what);
    return false;
  };
  await until(() => sees(stranger), 'Synchronisiert: nach dem Besuch über den Link nicht zu sehen');
  await owner.json('PATCH', src.url, { linkPassword: 'Laterne-im-Wind-4' });
  check((await get(stranger)).text === nothing, 'Synchronisiert: Kennwort des Links umgangen');
  await stranger.json('POST', `${src.url}/unlock`, { password: 'Laterne-im-Wind-4' });
  check(await sees(stranger), 'Synchronisiert: nach dem Kennwort nicht zu sehen');
  await owner.json('PATCH', src.url, { linkAccess: 'private' });
  check((await get(stranger)).text === nothing, 'Synchronisiert: nach dem Schließen des Links sichtbar');

  // Live: Die Meldung kommt nur bei denen an, die den Inhalt haben, und nennt nichts
  const live = await pollClient(viewer, dst.url), other = await pollClient(stranger, dst.url);
  check(await sees(viewer), 'Synchronisiert: Ansehen genügt nicht');
  await ops(owner, src, { op: 'upsert', el: note('n1', 20, 20, `${mark} geändert`) });
  let heard = '';
  for (let i = 0; i < 6 && !heard.includes('"synced"'); i++) heard += (await live.next()) || '';
  check(heard.includes('{"type":"synced"}') && !heard.includes(mark) && !heard.includes(src.id), `Synchronisiert: Meldung → ${heard.slice(0, 200)}`);
  // Wer nichts sieht, hört auch nichts: Eine eigene Nachricht danach beendet das Warten
  await ops(editor, dst, { op: 'upsert', el: note('ende', 900, 0, 'schluss') });
  let quiet = '';
  for (let i = 0; i < 6 && !quiet.includes('schluss'); i++) quiet += (await other.next()) || '';
  check(quiet.includes('schluss') && !quiet.includes('{"type":"synced"}'), 'Synchronisiert: Meldung an Personen ohne Zugriff');
  check((await get(viewer)).text.includes(`${mark} geändert`), 'Synchronisiert: Änderung kommt nicht an');
  // Entzug bei offenem Board: Meldung sofort, danach kein Inhalt
  await owner.json('DELETE', `${src.url}/members/${people.ids.viewer}`);
  heard = '';
  for (let i = 0; i < 6 && !heard.includes('"synced"'); i++) heard += (await live.next()) || '';
  check(heard.includes('"synced"') && (await get(viewer)).text === nothing, `Synchronisiert: nach dem Entzug → ${heard.slice(0, 200)}`);
  await add(viewer, src, 'viewer');
  check(await sees(viewer), 'Synchronisiert: nach neuer Freigabe nicht zu sehen');

  // Zugriff allein über ein Team oder einen Arbeitsbereich: gilt, und sein Ende kommt bei offenem Zielboard sofort an
  const ends = async (p, what, fn) => {
    const c = await pollClient(p, dst.url);
    check(await sees(p), `Synchronisiert: ${what} genügt nicht`);
    await fn();
    let got = '';
    for (let i = 0; i < 6 && !got.includes('"synced"'); i++) got += (await c.next()) || '';
    check(got.includes('"synced"') && !got.includes(mark) && (await get(p)).text === nothing, `Synchronisiert: Ende über ${what} → ${got.slice(0, 200)}`);
  };
  const team = (await owner.json('POST', '/api/teams', { name: 'Synchron' })).id;
  const join = async () => {
    await owner.json('POST', `/api/teams/${team}/invitations`, { email: 'commenter@example.org', role: 'member' });
    await commenter.json('POST', `/api/team-invitations/${team}/accept`);
  };
  await join();
  await owner.json('PATCH', src.url, { teamId: team, teamRole: 'viewer' });
  await ends(commenter, 'Team (Austritt)', () => owner.json('DELETE', `/api/teams/${team}/members/${people.ids.commenter}`));
  await join();
  await ends(commenter, 'Team (Freigabe beendet)', () => owner.json('PATCH', src.url, { teamId: null }));
  await owner.json('DELETE', `/api/teams/${team}`);
  const area1 = `/api/workspaces/${(await owner.json('POST', '/api/workspaces', { name: 'Synchron' })).id}`;
  const inside = (await owner.json('POST', `${area1}/members`, { email: 'commenter@example.org', role: 'viewer' })).id;
  await owner.json('POST', `${area1}/boards`, { boardId: src.id, stand: (await owner.json('GET', `${area1}/boards/${src.id}/preview`)).stand });
  await ends(commenter, 'Arbeitsbereich', () => owner.json('DELETE', `${area1}/members/${inside}`));
  await owner.json('DELETE', `${area1}/boards/${src.id}`);
  await owner.json('DELETE', area1);

  // Verbergen, Inkognito-Modus und privater Modus am Original
  await ops(owner, src, { op: 'upsert', el: { id: 'f1', type: 'frame', x: 0, y: 0, w: 400, h: 300, title: 'Rahmen', concealed: true, z: 0 } });
  for (const p of [viewer, owner]) check((await get(p)).text === nothing, `Synchronisiert: verborgenes Original bei ${p.name}`);
  await ops(owner, src, { op: 'upsert', el: { id: 'f1', type: 'frame', x: 0, y: 0, w: 400, h: 300, title: 'Rahmen', z: 0 } });
  await ops(owner, src, { op: 'privateMode', active: true });
  await ops(owner, src, { op: 'upsert', el: note('privat', 30, 30, `${mark}-PRIVAT`) });
  for (const p of [viewer, owner]) check(await sees(p) && !(await get(p)).text.includes('-PRIVAT'), `Synchronisiert: privater Beitrag bei ${p.name}`);
  check((await make(owner, ['privat'])).status === 400, 'Synchronisiert: privater Beitrag weitergegeben');

  // Verschachtelt und im Kreis: bleibt Platzhalter
  const ring = (await make(editor, ['s1', 'ende'], dst)).data?.ref;
  check((await make(editor, ['s1'], dst)).status === 400, 'Synchronisiert: Kopie nur aus einer Kopie');
  await ops(owner, src, copy('ring', ring, { x: 10, y: 240, w: 60, h: 40 }));
  const nested = await get(editor);
  check(nested.data.areas[ref].elements.some((e) => e.type === 'synced') && !nested.text.includes(ring), 'Synchronisiert: Verweis in der Kopie einer Kopie');
  check((await get(editor, ring, src)).text.includes('schluss') && !(await get(editor, ring, src)).text.includes(mark), 'Synchronisiert: Kopie im Kreis');

  // Nebenwege: Kopie des Boards, JSON, Versionen, Suche, API, Vorlagenlinks und Einbettung nennen weder Inhalt noch Namen
  const doubled = { id: (await commenter.json('POST', `${dst.url}/duplicate`, {})).id };
  doubled.url = `/api/boards/${doubled.id}`;
  check((await get(commenter, ref, doubled)).text === nothing, 'Synchronisiert: Kopie des Boards zeigt mehr');
  await editor.json('POST', `${dst.url}/versions`, { label: 'Stand' });
  const versions = await editor.json('GET', `${dst.url}/versions`), vid = (versions.versions || versions)[0].id;
  for (const path of [`${dst.url}/export`, `${dst.url}/activity`, `${dst.url}/versions/${vid}`, `/api/search?q=${mark}`, '/api/boards']) {
    const r = await commenter.call('GET', path);
    check(r.status === 200 && (path.includes('?q=') || !r.text.includes(mark)) && !r.text.includes(src.id), `Synchronisiert: ${path.replace(/^.*boards\/[^/]+/, '')} → ${r.status}, nennt das Original`);
  }
  check(!(await editor.call('GET', `${dst.url}/export`)).text.includes(mark), 'Synchronisiert: Inhalt in der JSON-Datei');
  const { token: key } = await editor.json('POST', '/api/auth/tokens', { name: 'Synchron', scope: 'read', days: 30, password: PASSWORD });
  const viaApi = await fetch(`${BASE}/api/v1/boards/${dst.id}/elements/s1`, { headers: { Authorization: `Bearer ${key}` } });
  const plain = await viaApi.text();
  check(viaApi.status === 200 && plain.includes('"synced"') && !plain.includes(ref) && !plain.includes(mark), `Synchronisiert: API → ${viaApi.status} ${plain.slice(0, 200)}`);

  // Vorlagenlink und Einbettung des Zielboards: nur der Platzhalter, ohne Verweis
  const set = (collab) => admin.json('PUT', '/api/admin/settings', { collab });
  await set({ templateLinks: true, boardEmbeds: true, boardEmbedSites: 'intranet.example.org' });
  const used = await commenter.json('POST', '/api/template-links/use', { token: (await editor.json('POST', `${dst.url}/template-links`, {})).path.split('#')[1] });
  const fromLink = await commenter.call('GET', `/api/boards/${used.id}/export`);
  const embedded = await fetch(`${BASE}/api/embed`, { headers: { 'X-Embed-Token': (await editor.json('POST', `${dst.url}/embeds`, {})).token } }), embedText = await embedded.text();
  for (const [what, status, text] of [['Vorlagenlink', fromLink.status, fromLink.text], ['Einbettung', embedded.status, embedText]]) {
    check(status === 200 && text.includes('"synced"') && ![mark, ref, src.id].some((x) => text.includes(x)), `Synchronisiert: ${what} → ${status} ${text.slice(0, 200)}`);
  }
  await set({ templateLinks: false, boardEmbeds: false, boardEmbedSites: '' });
  await commenter.json('DELETE', `/api/boards/${used.id}`);

  // Verbindung lösen: bearbeiten am Ziel, kopieren am Original, keine höhere Stufe
  const loose = (p) => p.call('GET', `${dst.url}/synced/${ref}`);
  const freed = await loose(owner);
  check(freed.status === 200 && freed.text.includes(`${mark} geändert`) && !/-VERBORGEN|-PRIVAT|-PERSON|syncRef/.test(freed.text), `Synchronisiert: Lösen → ${freed.status} ${freed.text.slice(0, 200)}`);
  check((await loose(viewer)).status === 403 && (await loose(commenter)).status === 404 && (await loose(stranger)).status === 403, 'Synchronisiert: Lösen ohne Recht');
  // Offene Zielboards erfahren es, damit auch Exportieren und Lösen dort sofort enden
  const hears = async (what, fn) => {
    const c = await pollClient(editor, dst.url);
    check(await sees(editor), `Synchronisiert: vor ${what} nicht zu sehen`);
    await fn();
    let got = '';
    for (let i = 0; i < 6 && !got.includes('"synced"'); i++) got += (await c.next()) || '';
    check(got.includes('"synced"'), `Synchronisiert: ${what} wird nicht gemeldet`);
  };
  await hears('Kopiersperre', () => owner.json('PATCH', src.url, { copyPolicy: 'owner' }));
  check((await loose(editor)).text.includes('"copy_restricted"') && (await get(editor)).data.areas[ref].copy === false && (await make(editor, ['n1'])).status === 403, 'Synchronisiert: Kopiersperre des Originals');
  await owner.json('PATCH', src.url, { copyPolicy: 'all' });
  const level = await admin.json('POST', '/api/admin/board-classes', { name: 'Synchron streng', color: '#e03131' });
  await hears('Stufe', () => owner.json('PUT', `${src.url}/class`, { classId: level.id }));
  check((await loose(editor)).text.includes('"synced_class"') && await sees(editor), 'Synchronisiert: Stufe des Originals');
  await admin.json('PUT', `${src.url}/class`, { classId: null });
  await admin.json('DELETE', `/api/admin/board-classes/${level.id}`);
  check((await loose(editor)).status === 200, 'Synchronisiert: Lösen ohne Stufe');
  // Eine Stufe ohne Links beendet den Zugriff aller, die nur über den Link kamen
  await owner.json('PATCH', src.url, { linkAccess: 'view', linkPassword: null });
  const strict = await admin.json('POST', '/api/admin/board-classes', { name: 'Synchron ohne Link', color: '#e03131', noLinks: true });
  await ends(stranger, 'Stufe ohne Links', () => owner.json('PUT', `${src.url}/class`, { classId: strict.id }));
  await admin.json('PUT', `${src.url}/class`, { classId: null });
  await admin.json('DELETE', `/api/admin/board-classes/${strict.id}`);

  // Archiv bleibt lesbar, Papierkorb nicht, danach wieder
  await ops(owner, src, { op: 'privateMode', active: false });
  await owner.json('POST', `${src.url}/archive`);
  check(await sees(editor) && (await make(editor, ['n1'])).status === 200, 'Synchronisiert: Original im Archiv');
  await owner.json('DELETE', `${src.url}/archive`);
  await owner.json('DELETE', src.url);
  for (const p of [owner, editor]) check((await get(p)).text === nothing, `Synchronisiert: Original im Papierkorb bei ${p.name}`);
  await owner.json('POST', `/api/trash/${src.id}/restore`);
  check(await sees(editor), 'Synchronisiert: nach dem Zurückholen nicht zu sehen');
  await ops(owner, src, { op: 'delete', id: 'f1' });
  check((await get(editor)).text === nothing, 'Synchronisiert: gelöschtes Original');
  await owner.json('DELETE', src.url);
  await editor.json('DELETE', dst.url);
  await commenter.json('DELETE', doubled.url);
}

// Standardansicht: Ansichten und Fokus legt nur fest, wer das Board verwaltet. Der Fokus ändert nichts daran, was der Server liefert.
async function defaultView(people) {
  const { owner, editor, viewer } = people;
  const { url } = await ownBoard(owner, 'Standardansicht', [{ id: 'f1', type: 'frame', x: 0, y: 0, w: 400, h: 300, title: 'Offen', z: 0 }, { id: 'n1', type: 'sticky', x: 2000, y: 0, w: 100, h: 100, text: 'ausserhalb', z: 1 }]);
  for (const role of ['editor', 'viewer']) await owner.json('POST', `${url}/members`, { email: `${role}@example.org`, role, notify: false });
  const set = async (p, startView) => p.call('POST', `${url}/ops`, { clientId: (await pollClient(p, url)).client, ops: [{ op: 'startView', startView }] });
  const now = async () => JSON.stringify((await pollClient(viewer, url)).hello.board.session.startView ?? null);
  for (const v of [{ view: 'kanban' }, { frame: 'f1', focus: true }]) {
    await set(editor, v);
    check(await now() === 'null', `Standardansicht: Bearbeiten setzt ${JSON.stringify(v)}`);
  }
  await set(owner, { frame: 'f1', focus: true });
  check(await now() === '{"frame":"f1","focus":true}', `Standardansicht: Besitzer setzt nicht → ${await now()}`);
  for (const v of [null, { frame: 'f1' }, { x: 0, y: 0, w: 10, h: 10 }]) {
    await set(editor, v);
    check(await now() === '{"frame":"f1","focus":true}', `Standardansicht: Bearbeiten hebt sie auf mit ${JSON.stringify(v)}`);
  }
  check((await pollClient(viewer, url)).hello.board.elements.n1?.text === 'ausserhalb', 'Standardansicht: Fokus ändert den Umfang');
  for (const v of [{ view: 'admin' }, { view: ['kanban'] }, { view: '__proto__' }, { view: 'outline', focus: true }, { view: 'kanban', focus: 'ja' }, { x: 0, y: 0, w: 10, h: 10, focus: true }]) {
    await set(owner, v);
    check(await now() === '{"frame":"f1","focus":true}', `Standardansicht: angenommen ${JSON.stringify(v)}`);
  }
  await set(owner, { view: 'timeline', focus: true, extra: 1 });
  check(await now() === '{"view":"timeline","focus":true}', 'Standardansicht: Ansicht');
  await set(owner, null);
  await set(editor, { frame: 'f1' });
  check(await now() === '{"frame":"f1"}', 'Standardansicht: einfache Startansicht für Bearbeitende');
  await owner.json('DELETE', url);
}

// Sprechernotizen: nur ab Bearbeiten, nur zu sichtbaren Frames, in keiner anderen Antwort
async function slideNotes(people) {
  const { owner, editor, commenter, viewer, stranger, anon } = people;
  const mark = `MARKE-NOTIZ-${Math.random().toString(36).slice(2, 8)}`, secret = `${mark}-VERBORGEN`;
  const { url } = await ownBoard(owner, 'Notizen', [
    { id: 'n1', type: 'frame', x: 0, y: 0, w: 400, h: 300, title: 'Eins', z: 0 }, { id: 'n2', type: 'frame', x: 1000, y: 0, w: 400, h: 300, title: 'Zwei', concealed: true, z: 0 },
    { id: 'n3', type: 'frame', x: 1050, y: 50, w: 100, h: 100, title: 'Drei', z: 1 }, { id: 'n4', type: 'sticky', x: 0, y: 0, w: 100, h: 100, text: 'x', z: 2 },
  ]);
  for (const r of ['editor', 'commenter', 'viewer']) await owner.json('POST', `${url}/members`, { email: `${r}@example.org`, role: r });
  const put = (p, eid, text, rev = 0) => p.call('PUT', `${url}/slide-notes/${eid}`, { text, rev });
  check((await put(editor, 'n1', mark)).status === 200, 'Notizen: Bearbeiten speichert nicht');
  check((await put(owner, 'n3', secret)).status === 200, 'Notizen: Besitzer speichert nicht im verborgenen Bereich');
  for (const p of [anon, stranger, viewer, commenter]) {
    const r = await p.call('GET', `${url}/slide-notes`), w = await put(p, 'n1', 'fremd', 1);
    check([401, 403].includes(r.status) && [401, 403].includes(w.status) && !r.text.includes(mark), `Notizen: ${p.name} liest oder schreibt (${r.status}, ${w.status})`);
  }
  const mine = await editor.call('GET', `${url}/slide-notes`);
  check(mine.text.includes(mark) && !mine.text.includes(secret) && !['n2', 'n3'].some((id) => mentions(JSON.parse(mine.text), id)) && mentions(JSON.parse(mine.text), 'n1'), 'Notizen: Bearbeiten sieht Notizen verborgener Bereiche');
  check((await put(editor, 'n3', 'x', 1)).status === 404 && (await put(editor, 'n4', 'x')).status === 404 && (await put(editor, 'fehlt', 'x')).status === 404, 'Notizen: zu verborgenem, falschem oder fehlendem Element gespeichert');
  // Gleichzeitig geändert: nichts still überschreiben
  check((await put(owner, 'n1', 'alt', 0)).status === 409 && (await put(owner, 'n1', mark, 1)).status === 200 && (await put(editor, 'n1', 'alt', 1)).status === 409, 'Notizen: veralteter Stand überschreibt');
  check((await put(editor, 'n1', 'x'.repeat(5001), 2)).status === 400 && (await put(editor, 'n1', { a: 1 }, 2)).status === 400 && (await put(editor, 'n1', 'x', '2')).status === 400, 'Notizen: ungültige Angaben angenommen');
  // Sonst nirgends: Begrüßung, Verlauf, Suche
  // Der verbergende Frame selbst, eine Sperre der Moderation und eine Version aus der Zeit vor dem Verbergen
  check((await put(owner, 'n2', secret)).status === 200 && !(await editor.call('GET', `${url}/slide-notes`)).text.includes(secret) && (await put(editor, 'n2', 'x', 1)).status === 404, 'Notizen: verbergender Frame offen');
  const { client } = await pollClient(owner, url);
  const ops = (p, id, ...list) => p.json('POST', `${url}/ops`, { clientId: id, ops: list });
  await ops(owner, client, { op: 'moderation', active: true, editLock: true });
  check((await put(editor, 'n1', 'gesperrt', 2)).status === 403, 'Notizen: Sperre der Moderation gilt nicht');
  await ops(owner, client, { op: 'moderation', active: false });
  const n1 = { id: 'n1', type: 'frame', x: 0, y: 0, w: 400, h: 300, title: 'Eins', z: 0 };
  const { id: vid } = await owner.json('POST', `${url}/versions`, {});
  await ops(owner, client, { op: 'upsert', el: { ...n1, concealed: true } });
  const old = `/api/boards/${(await editor.json('POST', `${url}/versions/${vid}/copy`, {})).id}`;
  check(!(await editor.call('GET', `${old}/slide-notes`)).text.includes(mark), 'Notizen: Kopie einer alten Version gibt verborgene Notizen heraus');
  await editor.json('DELETE', old);
  await ops(owner, client, { op: 'upsert', el: n1 });
  // Verborgen gelöscht: Unter dieser Kennung legen Teilnehmende nichts an, und die Notiz bleibt der Moderation
  await ops(owner, client, { op: 'delete', id: 'n3' });
  await owner.json('POST', `${url}/versions`, {}); // speichert den Stand
  const other = (await pollClient(editor, url)).client;
  await ops(editor, other, { op: 'upsert', el: { id: 'n3', type: 'frame', x: 5000, y: 0, w: 100, h: 100, title: 'Neu', z: 1 } });
  check((await editor.call('GET', url)).status === 200 && !(await editor.call('GET', `${url}/slide-notes`)).text.includes(secret) && (await put(editor, 'n3', 'x', 1)).status === 404, 'Notizen: wiederverwendete Kennung gibt alte Notiz heraus');
  check(!(await pollClient(owner, url)).hello.board.elements.n3 && !(await owner.call('GET', `${url}/slide-notes`)).text.includes('"n3"'), 'Notizen: Frame unter der Kennung eines verborgen gelöschten angelegt');
  for (const p of [viewer, editor]) {
    const texts = [JSON.stringify((await pollClient(p, url)).hello), (await p.call('GET', `${url}/activity`)).text, (await p.call('GET', url)).text, (await p.call('GET', '/api/boards')).text];
    check(!texts.join().includes(mark), `Notizen: stehen bei ${p.name} in anderen Antworten`);
  }
  // Kopie: Wer nur ansieht, bekommt sie auch so nicht; wer bearbeitet, nur die sichtbaren
  for (const [p, want] of [[viewer, 0], [editor, 1], [owner, 2]]) {
    const copy = `/api/boards/${(await p.json('POST', `${url}/duplicate`, {})).id}`;
    const n = (await p.json('GET', `${copy}/slide-notes`)).notes.length;
    check(n === want, `Notizen: Kopie von ${p.name} enthält ${n} statt ${want}`);
    await p.json('DELETE', copy);
  }
  await owner.json('POST', `${url}/archive`);
  check((await put(owner, 'n1', 'x', 2)).status === 403 && (await owner.call('GET', `${url}/slide-notes`)).status === 200, 'Notizen: im Archiv änderbar oder nicht lesbar');
  await owner.json('DELETE', url);
}

// Speicherkontingent: gilt je Konto über alle Boards, auch bei gleichzeitigen Uploads und für Kopien; niemand erfährt fremde Zahlen
async function storageQuota(people) {
  const { owner, editor, viewer, admin, guest } = people;
  const { id, url } = await ownBoard(editor, 'Speicher');
  const part = '%PDF-1.4 ' + 'x'.repeat(400 * 1024);
  const upload = async (p) => {
    const r = await fetch(`${BASE}${url}/files`, { method: 'POST', body: part, headers: { 'X-Vibeboard': '1', 'Content-Type': 'application/octet-stream', 'X-File-Name': 'Plan.pdf', Cookie: p.cookie } });
    return { status: r.status, retry: Number(r.headers.get('Retry-After')), body: await r.json() };
  };
  const own = async (p) => p.json('GET', '/api/auth/me/storage');
  const before = (await own(editor)).used;
  check(guest ? (await guest.call('GET', '/api/auth/me/storage')).status === 403 : true, 'Speicher: Gast fragt ab');
  const others = JSON.stringify([await own(owner), await own(viewer)]);
  const first = await upload(editor);
  check(first.status === 201 && (await own(editor)).used === before + part.length && (await own(editor)).max === 0, 'Speicher: Verbrauch falsch gezählt');
  check(JSON.stringify([await own(owner), await own(viewer)]) === others, 'Speicher: zählt für andere mit');
  // Ein MB über dem bisherigen Stand: Platz für höchstens zwei bis vier weitere Dateien, zwölf kommen gleichzeitig. Je Person nimmt der Server drei zugleich an,
  // drei warten, der Rest erfährt, wann er es noch einmal versuchen darf
  const limitMb = Math.ceil(before / 1048576) + 1;
  check((await editor.call('PUT', '/api/admin/settings', { collab: { storageMaxMb: 1 } })).status === 403, 'Speicher: ohne Administration geändert');
  await admin.json('PUT', '/api/admin/settings', { collab: { storageMaxMb: limitMb } });
  const many = await Promise.all(Array.from({ length: 12 }, () => upload(editor)));
  const used = (await own(editor)).used;
  check(many.some((r) => r.status === 413 && r.body.error.includes(String(limitMb))) && many.every((r) => [201, 413].includes(r.status) || (r.status === 429 && r.retry > 0)) && many.filter((r) => r.status !== 429).length >= 6 && used <= limitMb * 1048576, `Speicher: Grenze überschritten (${used}) ${many.map((r) => r.status)}`);
  // Kopien zählen für das Konto, dem die Kopie gehört, und nehmen nur mit, worauf ein Element verweist
  const live = await pollClient(editor, url);
  const files = [first, ...many.filter((r) => r.status === 201)].map((r) => r.body);
  await editor.json('POST', `${url}/ops`, { clientId: live.client, ops: files.map((x, i) => ({ op: 'upsert', el: { id: `datei${i}`, type: 'file', x: i * 300, y: 0, w: 200, h: 200, fileId: x.id, name: 'Plan.pdf', z: i } })) });
  await editor.json('POST', `${url}/members`, { email: 'viewer@example.org', role: 'viewer' });
  const mine = async () => (await editor.json('GET', '/api/boards')).owned.length;
  const count = await mine();
  const vid = String((await editor.json('POST', `${url}/versions`, { label: 'Stand' })).id);
  // Bis die Kopie nicht mehr passt: Eine abgelehnte hinterlässt weder Board noch Dateien
  await admin.json('PUT', '/api/admin/settings', { collab: { storageMaxMb: 1 } });
  check((await editor.call('POST', `${url}/duplicate`, {})).status === 413 && (await editor.call('POST', `${url}/versions/${vid}/copy`, {})).status === 413, 'Speicher: Kopie über der Grenze angelegt');
  check((await mine()) === count && (await own(editor)).used === used, 'Speicher: abgelehnte Kopie hinterlässt etwas');
  await admin.json('PUT', '/api/admin/settings', { collab: { storageMaxMb: 0 } });
  // Uploads von Gästen zählen für den Besitzer des Boards, auch über ihr Gastkonto hinaus
  const { token } = await editor.json('POST', `${url}/guest-links`, { role: 'commenter', days: 7 });
  const visitor = new Person('besuch');
  await visitor.json('POST', '/api/guest/join', { token, name: 'Besuch', consent: true });
  const track = Array.from({ length: 40 }, (_, i) => ({ t: i * 40, k: 'c', x: i, y: i }));
  await visitor.json('POST', `${url}/recordings`, { durationMs: 2000, track });
  check((await own(editor)).used > used, 'Speicher: Aufzeichnung eines Gasts zählt nicht für den Besitzer');
  for (let i = 0; i < 3; i++) await upload(editor); // sicher über 1 MB
  const withGuest = (await own(editor)).used;
  await admin.json('PUT', '/api/admin/settings', { collab: { storageMaxMb: 1 } });
  check((await own(editor)).max === 1048576 && (await visitor.call('POST', `${url}/recordings`, { durationMs: 2000, track })).status === 413, 'Speicher: Gast umgeht die Grenze');
  await admin.json('PUT', '/api/admin/settings', { collab: { storageMaxMb: 0 } });
  for (const l of (await editor.json('GET', `${url}/guest-links`)).links) await editor.json('DELETE', `${url}/guest-links/${l.id}`);
  check((await own(editor)).used === withGuest, 'Speicher: Aufzeichnung eines entfernten Gasts zählt für niemanden');
  const was = (await own(viewer)).used;
  const copy = await viewer.json('POST', `${url}/duplicate`, {});
  check((await own(viewer)).used === was + files.length * part.length && (await own(editor)).used === withGuest, 'Speicher: Kopie zählt für das falsche Konto');
  await viewer.json('DELETE', `/api/boards/${copy.id}`);
  await editor.json('DELETE', url);
}

// Kopieren und Exportieren: Was über den Server läuft, lehnt er ab. Ansehen und Arbeiten im Board gehen weiter.
async function copyPolicy(people) {
  const { owner, editor, viewer, admin } = people;
  const { id, url } = await ownBoard(owner, 'Kopieren', [{ id: 'c1', type: 'sticky', x: 0, y: 0, w: 100, h: 100, text: 'Inhalt', z: 1 }]);
  for (const role of ['editor', 'viewer']) await owner.json('POST', `${url}/members`, { email: `${role}@example.org`, role });
  const upload = async (name, body) => (await fetch(`${BASE}${url}/files`, { method: 'POST', body, headers: { 'X-Vibeboard': '1', 'Content-Type': 'application/octet-stream', 'X-File-Name': name, Cookie: owner.cookie } })).json();
  const pdf = (await upload('Plan.pdf', '%PDF-1.4 probe')).id;
  // Ohne Kachel gehörte sie nur der hochladenden Person und dem Besitzer
  const { client } = await pollClient(owner, url);
  await owner.json('POST', `${url}/ops`, { clientId: client, ops: [{ op: 'upsert', el: { id: 'plan', type: 'file', x: 300, y: 0, w: 200, h: 200, fileId: pdf, name: 'Plan.pdf', z: 2 } }] });
  const vid = String((await owner.json('POST', `${url}/versions`, { label: 'Stand' })).id);
  const tokens = {};
  for (const [name, p] of Object.entries({ owner, editor, viewer })) tokens[name] = await p.json('POST', '/api/auth/tokens', { name: 'Kopieren', scope: 'write', days: 30, password: PASSWORD });
  const viaApi = async (name, method, path, body) => {
    const r = await fetch(`${BASE}/api/v1/boards/${id}${path}`, { method, headers: { Authorization: `Bearer ${tokens[name].token}`, 'Content-Type': 'application/json' }, body: body && JSON.stringify(body) });
    return { status: r.status, text: await r.text() };
  };
  const template = { name: 'Aus dem Board', boardId: id, elements: [{ id: 'a1', type: 'sticky', x: 0, y: 0, w: 10, h: 10, text: 'x' }] };
  // Jeder Weg, der Inhalte mitnimmt: [Bezeichnung, Aufruf, ab welcher Rolle er ohne Einschränkung geht]
  const ways = (p, name) => [
    ['duplizieren', () => p.call('POST', `${url}/duplicate`, {})],
    ['Datei laden', () => p.call('GET', `${url}/files/${pdf}`)],
    ['Vorlage', () => p.call('POST', '/api/templates', template)],
    ['API: Elemente', () => viaApi(name, 'GET', '/elements')],
    ['API: Element', () => viaApi(name, 'GET', '/elements/c1')],
    ['API: Kommentare', () => viaApi(name, 'GET', '/comments')],
    ...(name === 'viewer' ? [] : [
      ['Versionskopie', () => p.call('POST', `${url}/versions/${vid}/copy`, {})],
      ['Version ansehen', () => p.call('GET', `${url}/versions/${vid}`)],
      ['nächste Retro', () => p.call('POST', `${url}/next-retro`, {})],
    ]),
  ];
  const expect = async (policy, may) => {
    for (const [name, p] of Object.entries({ owner, editor, viewer })) {
      check((await p.json('GET', url)).canCopy === may.includes(name), `Kopieren (${policy}): canCopy für ${name} falsch`);
      for (const [what, run] of ways(p, name)) {
        const s = await run();
        const ok = may.includes(name) ? s.status < 300 : s.status === 403 && s.text.includes('copy_restricted');
        check(ok, `Kopieren (${policy}): ${name} ${what} → ${s.status} ${s.text.slice(0, 80)}`);
      }
      // Ansehen bleibt für alle möglich
      check((await p.call('GET', `${url}/files/${pdf}/view`)).status === 200 && (await p.call('GET', `${url}/files/${pdf}/pdf`)).status === 200 && (await p.call('GET', `${url}/files/${pdf}/info`)).status === 200, `Kopieren (${policy}): ${name} kann die Datei nicht ansehen`);
      check((await pollClient(p, url)).hello.board.elements.c1?.text === 'Inhalt' && (await viaApi(name, 'GET', '')).status === 200, `Kopieren (${policy}): ${name} sieht das Board nicht`);
    }
  };
  await expect('all', ['owner', 'editor', 'viewer']);
  const live = await pollClient(viewer, url);
  await owner.json('PATCH', url, { copyPolicy: 'editors' });
  check((await live.next()).includes('"rights"'), 'Kopieren: offene Seiten erfahren nichts von der Änderung');
  await expect('editors', ['owner', 'editor']);
  await owner.json('PATCH', url, { copyPolicy: 'owner' });
  await expect('owner', ['owner']);
  check((await viaApi('editor', 'PATCH', '/elements/c1', { x: 5 })).status === 200, 'Kopieren: API ändert nichts mehr');
  // Verschicken der Zusammenfassung: moderierende Bearbeitende brauchen dafür dasselbe Recht
  const mod = await pollClient(owner, url);
  await owner.json('POST', `${url}/ops`, { clientId: mod.client, ops: [{ op: 'moderation', active: true, addFacilitator: String(people.ids.editor) }] });
  const summary = await editor.call('POST', `${url}/summary`, { lines: ['x'] });
  check(summary.status === 403 && summary.text.includes('copy_restricted'), `Kopieren: Zusammenfassung verschickt → ${summary.status}`);
  check((await owner.call('PATCH', url, { copyPolicy: 'niemand' })).status === 400, 'Kopieren: ungültiger Wert angenommen');
  check(await auditEntry(admin, 'board_rights_changed', (e) => e.details?.board === id && e.details.copyPolicy === 'owner'), 'Kopieren: Änderung fehlt im Sicherheitsprotokoll');
  for (const [name, p] of Object.entries({ owner, editor, viewer })) await p.json('DELETE', `/api/auth/tokens/${tokens[name].info.id}`);
  await owner.json('DELETE', url);
}

// Import in Formenpakete: Prüfen und Vorschau nur für die Administration, sie speichern nichts. Ersetzen behält die Nummer.
async function packImport(people) {
  const { admin, owner, anon } = people, API = '/api/admin/shape-packs';
  const svg = (fill, id = 'a') => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 10"><defs><linearGradient id="${id}"><stop offset="0" stop-color="${fill}"/></linearGradient></defs><rect width="10" height="10" fill="url(#${id})"/></svg>`;
  const pack = (await admin.json('POST', API, { name: 'Mit Vorschau' })).id, url = `${API}/${pack}/icons`;
  const icons = async () => (await admin.json('GET', `/api/shape-packs/${pack}`)).icons;
  const { added } = await admin.json('POST', url, { icons: [{ name: 'Rot', group: 'Eins', svg: svg('#ff0000') }, { name: 'Blau', svg: svg('#0000ff') }] });
  check(added.length === 2, 'Formenpaket: Gegenprobe, Symbole nicht angelegt');
  const look = await admin.json('POST', `${API}/preview`, { icons: [{ name: 'x', svg: svg('#ff0000', 'anders') }, { name: 'y', svg: svg('#00ff00') }, { name: 'z', svg: 'nichts' }] });
  check(look.items.length === 3 && look.items[0].same.some((s) => s.pack === pack && s.n === added[0].key.split('-')[2]), `Vorschau: gleiche Zeichnung nicht erkannt → ${JSON.stringify(look.items[0].same)}`);
  check(look.items[1].drawing && look.items[1].same.length === 0 && look.items[1].print !== look.items[0].print && look.items[2].reason, 'Vorschau: neue Zeichnung oder Ablehnung falsch');
  check((await icons()).length === 2, 'Vorschau speichert Symbole');
  const done = await admin.json('POST', url, { icons: [{ name: 'Grün', group: 'Zwei', tags: 'farbe', svg: svg('#00ff00'), replace: added[0].key.split('-')[2] }, { name: 'Weg', svg: svg('#111111'), replace: 'zzz' }, { name: 'Unsinn', svg: svg('#222222'), replace: { n: 1 } }, { name: 'Neu', svg: svg('#333333') }] });
  const now = await icons(), green = now.find((i) => i[2] === 'Grün');
  check(done.replaced.length === 1 && done.added.length === 1 && done.rejected.length === 2 && now.length === 3, `Ersetzen: ${JSON.stringify(done)}`);
  check(green && `cu-${pack}-${green[0]}` === added[0].key && JSON.stringify(green).includes('#00ff00') && green[3] === 'farbe' && !now.some((i) => i[2] === 'Rot'), `Ersetzen ändert die Nummer oder das Falsche: ${JSON.stringify(green)}`);
  const other = (await admin.json('POST', API, { name: 'Anderes' })).id;
  check((await admin.json('POST', `${API}/${other}/icons`, { icons: [{ name: 'Fremd', svg: svg('#444444'), replace: green[0] }] })).rejected.length === 1 && JSON.stringify(await icons()) === JSON.stringify(now), 'Ersetzen greift in ein anderes Paket');
  // Dieselbe Portion noch einmal, nacheinander und zugleich: gespeichert wird sie einmal
  const again = { once: 'ab'.repeat(12), icons: [{ name: 'Einmal', svg: svg('#555555') }] };
  const runs = [await admin.json('POST', `${API}/${other}/icons`, again), ...(await Promise.all([1, 2].map(() => admin.json('POST', `${API}/${other}/icons`, again))))];
  const fresh = await Promise.all([1, 2].map(() => admin.json('POST', `${API}/${other}/icons`, { once: 'cd'.repeat(12), icons: [{ name: 'Zugleich', svg: svg('#666666') }] })));
  check(fresh[0].added[0].key === fresh[1].added[0].key, 'Zwei gleichzeitige Aufrufe mit derselben Kennung speichern doppelt');
  check(runs.every((r) => r.added[0]?.key === runs[0].added[0].key) && (await admin.json('GET', `/api/shape-packs/${other}`)).icons.length === 2, 'Wiederholte Portion wird doppelt gespeichert');
  // Zeichen, die JSON in der Datenbank nicht kennt, dürfen eine Portion nicht aufhalten
  const odd = [['Null', 'a&#0;b'], ['Halb', 'a&#xD83D;b'], ['Lang', 'a'.repeat(199) + '😀']].map(([name, t]) => ({ name, group: 'g'.repeat(59) + '😀', svg: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 10"><text x="1" y="5">${t}</text></svg>` }));
  check((await admin.json('POST', `${API}/preview`, { icons: odd })).items.every((i) => i.drawing) && (await admin.json('POST', `${API}/${other}/icons`, { icons: odd })).added.length === 3, 'Zeichnung mit ungültigen Zeichen hält die Portion auf');
  const zip = Buffer.concat([Buffer.from([0x50, 0x4b, 3, 4]), Buffer.alloc(60)]);
  check((await sendRaw(admin, `${API}/scan`, zip)).status === 200 && (await sendRaw(admin, `${API}/scan`, Buffer.from('MZ' + 'x'.repeat(60)))).status === 422, 'Prüfen einer Schablone: Dateityp');
  for (const [p, code] of [[owner, 403], [anon, 401]]) {
    check((await sendRaw(p, `${API}/scan`, zip)).status === code, 'Prüfen einer Schablone ohne Administration');
    check((await p.call('POST', `${API}/preview`, { icons: [{ name: 'x', svg: svg('#ff0000') }] })).status === code, 'Vorschau ohne Administration');
    check((await p.call('POST', url, { icons: [{ name: 'x', svg: svg('#ff0000'), replace: green[0] }] })).status === code, 'Ersetzen ohne Administration');
  }
  for (const id of [pack, other]) await admin.json('DELETE', `${API}/${id}`);
}

// Suche in Board-Inhalten: nur Boards mit Zugriff, nichts Privates und nichts aus verborgenen Bereichen, auch nicht in der Trefferzahl
async function contentSearch(people, ids) {
  const { admin, owner, editor, viewer, stranger, anon } = people;
  const find = (p, q) => p.json('GET', `/api/search?q=${encodeURIComponent(q)}`);
  const { id, url } = await ownBoard(owner, 'Fundstellen', [
    { id: 's1', type: 'sticky', x: 0, y: 0, w: 100, h: 100, text: 'Zwergspitzmaus frisst 100% Käfer', z: 1 },
    { id: 's2', type: 'table', x: 0, y: 300, w: 300, h: 100, rows: 1, cols: 2, cells: [['ZWERGSPITZMAUS', 'zählt "doppelt"']], z: 2 },
    { id: 's3', type: 'frame', x: 2000, y: 0, w: 500, h: 500, title: 'Bereich', z: 3 },
    { id: 's4', type: 'sticky', x: 2100, y: 100, w: 100, h: 100, text: 'Zwergspitzmaus geheim', z: 4 },
  ]);
  await owner.json('POST', `${url}/members`, { email: 'viewer@example.org', role: 'viewer', notify: false });
  const seen = async (p, q) => (await find(p, q)).boards.find((b) => b.id === id);
  check((await seen(viewer, 'zwergspitzmaus'))?.total === 3, 'Suche: Gegenprobe, Mitglied findet nicht alles');
  const hit = (await seen(viewer, 'käfer zwerg'))?.items;
  check(hit?.length === 1 && hit[0].id === 's1' && hit[0].text.includes('Käfer'), `Suche: mehrere Wörter → ${JSON.stringify(hit)}`);
  check((await seen(viewer, '"doppelt"'))?.items[0]?.id === 's2', 'Suche: Anführungszeichen in Tabellenzellen');
  check((await seen(viewer, '100%'))?.total === 1 && !(await seen(viewer, 'zwerg%maus')) && !(await seen(viewer, 'zwerg_pitzmaus')), 'Suche: Platzhalter der Datenbank wirken');
  check(!(await find(viewer, 'z')).boards.length, 'Suche: ein Zeichen genügt');
  for (const p of [stranger, editor, admin]) check(!(await seen(p, 'zwergspitzmaus')), `Suche: ${p.name} findet Inhalte ohne Zugriff`);
  check((await anon.call('GET', '/api/search?q=zwerg')).status === 401, 'Suche ohne Anmeldung');
  check((await viewer.call('GET', '/api/search?q=%00zwerg')).status === 400, 'Suche: ein Zeichen, das die Datenbank ablehnt, ergibt keinen Serverfehler');
  const { token } = await owner.json('POST', `${url}/guest-links`, { role: 'viewer', days: 7 });
  const guest = new Person('gast-suche');
  await guest.json('POST', '/api/guest/join', { token, name: 'Suchgast', consent: true });
  check([401, 403].includes((await guest.call('GET', '/api/search?q=zwerg')).status), 'Suche: Gast darf suchen');
  // Boardnamen (Befehlspalette): dieselben Grenzen, und nur auf Nachfrage
  const names = async (p, q) => (await p.json('GET', `/api/search?names=1&q=${encodeURIComponent(q)}`)).names;
  check((await names(viewer, 'stellen FUND')).some((b) => b.id === id && b.name === 'Fundstellen'), 'Suche: Boardname fehlt');
  for (const p of [stranger, editor, admin]) check(!(await names(p, 'fundstellen')).some((b) => b.id === id), `Suche: ${p.name} findet den Namen ohne Zugriff`);
  check((await names(viewer, 'f')).length === 0 && !('names' in (await find(viewer, 'fundstellen'))), 'Suche: Namen ungefragt oder bei einem Zeichen');
  check([401, 403].includes((await guest.call('GET', '/api/search?names=1&q=fundstellen')).status), 'Suche: Gast sucht nach Boardnamen');
  // Verborgener Bereich und private Notiz: sofort, auch bevor gespeichert ist
  const o = await pollClient(owner, url);
  const send = (ops) => owner.json('POST', `${url}/ops`, { clientId: o.client, ops });
  await send([{ op: 'patch', id: 's3', set: { concealed: true }, unset: [] }]);
  let v = await seen(viewer, 'zwergspitzmaus');
  check(v?.total === 2 && !v.items.some((i) => i.id === 's4'), `Suche: verborgener Inhalt → ${JSON.stringify(v)}`);
  check((await seen(owner, 'zwergspitzmaus'))?.total === 3, 'Suche: Besitzer findet verborgenen Inhalt nicht');
  await send([{ op: 'privateMode', active: true }]);
  await send([{ op: 'upsert', el: { id: 's5', type: 'sticky', x: 500, y: 0, w: 100, h: 100, text: 'Zwergspitzmaus privat', z: 5 } }]);
  let mine;
  for (let i = 0; i < 40 && mine?.total !== 4; i++, await new Promise((r) => setTimeout(r, 100))) mine = await seen(owner, 'zwergspitzmaus');
  check(mine?.total === 4, 'Suche: eigene private Notiz fehlt');
  v = await seen(viewer, 'zwergspitzmaus');
  check(v?.total === 2 && !JSON.stringify(v).includes('privat'), 'Suche: fremde private Notiz');
  // Nie geöffnetes Board mit verborgenem Bereich: samt Verbindung hinein, Kommentar am verborgenen Element und Verbindung zu diesem Kommentar
  const closed = await ownBoard(owner, 'Ungeöffnet', [
    { id: 'u1', type: 'sticky', x: 0, y: 0, w: 100, h: 100, text: 'Haselmaus offen', z: 1 },
    { id: 'u2', type: 'frame', x: 2000, y: 0, w: 500, h: 500, title: 'Bereich', concealed: true, z: 2 },
    { id: 'u3', type: 'sticky', x: 2100, y: 100, w: 100, h: 100, text: 'Haselmaus verborgen', z: 3 },
    { id: 'u4', type: 'connector', from: { id: 'u1' }, to: { id: 'u3' }, label: 'Haselmaus Linie', z: 4 },
    { id: 'u5', type: 'comment', x: 0, y: 900, anchor: { id: 'u3', rx: 0.5, ry: 0.5 }, thread: [{ author: 'x', text: 'Haselmaus Kommentar', ts: 1 }], z: 5 },
    { id: 'u6', type: 'connector', from: { id: 'u1' }, to: { id: 'u5' }, label: 'Haselmaus Umweg', z: 6 },
    // Kette außerhalb des Bereichs: Klebepunkt an der verborgenen Notiz, daran ein Kommentar, an dem ein weiterer hängt
    { id: 'u7', type: 'emoji', x: 0, y: 1200, w: 40, h: 40, emoji: '👍', glue: true, anchor: { id: 'u3', rx: 0.5, ry: 0.5 }, z: 7 },
    { id: 'u8', type: 'comment', x: 0, y: 1300, anchor: { id: 'u7', rx: 0.5, ry: 0.5 }, thread: [{ author: 'x', text: 'Haselmaus Kette', ts: 1 }], z: 8 },
    { id: 'u9', type: 'comment', x: 0, y: 1400, anchor: { id: 'u8', rx: 0.5, ry: 0.5 }, thread: [{ author: 'x', text: 'Haselmaus Kettenende', ts: 1 }], z: 9 },
    { id: 'u10', type: 'comment', x: 0, y: 1500, anchor: { id: 'u1', rx: 0.5, ry: 0.5 }, thread: [{ author: 'x', text: 'Haselmaus sichtbar', ts: 1 }], z: 10 },
    { id: 'u11', type: 'comment', x: 0, y: 1600, anchor: { id: 'u3', rx: 0.5, ry: 0.5 }, thread: [{ author: 'x', text: 'Haselmaus direkt', ts: 1 }], z: 11 },
  ]);
  // Ein Import übernimmt keine Zuweisungen, darum stehen sie hier direkt in der Datenbank. Bis pollClient lädt nichts das Board in den Speicher.
  await require('../lib/db').query(`UPDATE elements SET data = data || jsonb_build_object('task', jsonb_build_object('assigneeId', $2::text, 'assignee', 'viewer')) WHERE board_id = $1 AND id IN ('u8', 'u9', 'u10', 'u11')`, [closed.id, String(people.ids.viewer)]);
  await owner.json('POST', `${closed.url}/members`, { email: 'viewer@example.org', role: 'viewer', notify: false });
  const inClosed = async (p) => (await find(p, 'haselmaus')).boards.find((b) => b.id === closed.id);
  const everything = await inClosed(owner), little = await inClosed(viewer);
  check(everything?.total === 9, `Suche: Gegenprobe im ungeöffneten Board → ${JSON.stringify(everything)}`);
  check(little?.total === 2 && little.items.map((i) => i.id).sort().join() === 'u1,u10', `Suche: Verborgenes aus ungeöffnetem Board → ${JSON.stringify(little)}`);
  // Dasselbe Urteil in der Aufgabenliste, vor und nach dem Öffnen des Boards
  const tasksIn = async () => (await viewer.json('GET', '/api/tasks')).tasks.filter((t) => t.boardId === closed.id).map((t) => t.title).join('|');
  check((await tasksIn()) === 'Haselmaus sichtbar', `Aufgabenliste: Verborgenes aus ungeöffnetem Board → ${await tasksIn()}`);
  await pollClient(viewer, closed.url);
  check((await tasksIn()) === 'Haselmaus sichtbar', `Aufgabenliste: Verborgenes aus geöffnetem Board → ${await tasksIn()}`);
  // Tote Verweise verbrauchen beim Nachlesen die Grenze: Dann gilt Angehängtes als verborgen, statt dass die Kette unbemerkt abreißt
  {
    const { areasOf, concealedAmong } = require('../lib/concealed-rows');
    const at = (id, to) => ({ id, type: 'comment', x: 0, y: 3000, anchor: { id: to } });
    const asked = new Map([[closed.id, [at('x1', 'gibtsnicht1'), at('x2', 'gibtsnicht2'), at('x3', 'u7'), at('x4', 'u1')]]]), areas = await areasOf([closed.id]);
    const cover = async (max) => [...(await concealedAmong(areas, asked, max ? { max } : {})).get(closed.id)].sort().join();
    check((await cover()) === 'x3', `Verborgenes: tote Verweise → ${await cover()}`);
    for (const max of [1, 2, 3, 4]) check((await cover(max)) === 'x1,x2,x3,x4', `Verborgenes: Grenze ${max} → ${await cover(max)}`);
  }
  await owner.json('DELETE', closed.url);
  // Gelöschtes ist sofort weg
  await send([{ op: 'privateMode', active: false }, { op: 'delete', id: 's1' }]);
  check(!(await seen(viewer, 'käfer')), 'Suche: Gelöschtes gefunden');
  // Die geheimen Marken der übrigen Prüfungen, auch das Board im Papierkorb
  for (const p of [viewer, editor, people.commenter, stranger, admin]) check(!leaks(JSON.stringify(await find(p, 'MARKE-'))).length, `Suche: ${p.name} sieht Geheimes`);
  const all = JSON.stringify(await find(owner, 'MARKE-'));
  check(all.includes(SECRET.concealed) && !(await find(owner, SECRET.template)).boards.some((b) => b.id === ids.trashed), 'Suche: Besitzer findet eigenes nicht oder etwas aus dem Papierkorb');
  await owner.json('DELETE', url);
  check(!(await seen(owner, 'zwergspitzmaus')), 'Suche: Board im Papierkorb gefunden');
}

// Änderungen an einem Board abonnieren. Der Zeitgeber des Servers läuft jede Minute; hier läuft dieselbe Prüfung sofort, mit zurückdatierten Zeiten.
async function boardFollows(people) {
  const { owner, editor, viewer, stranger, anon } = people;
  const follows = require('../lib/board-follows');
  const db = require('../lib/db');
  const { id, url } = await ownBoard(owner, 'Abonniert', [
    { id: 'a1', type: 'sticky', x: 0, y: 0, w: 100, h: 100, text: 'offen', z: 1 },
    { id: 'a2', type: 'frame', x: 2000, y: 0, w: 500, h: 500, title: 'Bereich', concealed: true, z: 2 },
  ]);
  for (const role of ['viewer', 'editor']) await owner.json('POST', `${url}/members`, { email: `${role}@example.org`, role, notify: false });
  const { token } = await owner.json('POST', `${url}/guest-links`, { role: 'viewer', days: 7 });
  const guest = new Person('gast-abo');
  await guest.json('POST', '/api/guest/join', { token, name: 'Abogast', consent: true });
  for (const p of [guest, stranger, anon]) for (const m of ['GET', 'PUT']) check([401, 403].includes((await p.call(m, `${url}/follow`, m === 'PUT' ? { follow: true } : undefined)).status), `Abo: ${p.name} darf ${m}`);
  check((await viewer.call('PUT', `${url}/follow`, {})).status === 400, 'Abo: ohne Angabe angenommen');
  check((await viewer.json('GET', `${url}/follow`)).follow === false, 'Abo: von Haus aus an');
  for (const p of [viewer, owner]) check((await p.json('PUT', `${url}/follow`, { follow: true })).follow === true, `Abo: ${p.name} kann nicht abonnieren`);

  const o = await pollClient(owner, url);
  const send = (ops) => owner.json('POST', `${url}/ops`, { clientId: o.client, ops });
  // Verlauf speichern lassen, zurückdatieren, dann prüfen. age: so alt sind die Änderungen in Minuten
  const round = async (age = 10) => {
    await owner.json('GET', `${url}/activity`);
    await db.query(`UPDATE board_follows SET created_at = now() - interval '2 hours' WHERE board_id = $1`, [id]);
    await db.query(`UPDATE board_activity SET at = now() - $2 * interval '1 minute' WHERE board_id = $1 AND at > now() - interval '150 minutes'`, [id, age]);
    await follows.run();
  };
  const backdate = () => db.query(`UPDATE board_follows SET checked_at = now() - interval '1 hour' WHERE board_id = $1`, [id]);
  const told = async (p) => (await p.json('GET', '/api/notifications')).items.filter((n) => n.boardId === id && n.kind === 'board_changes');
  await db.query('DELETE FROM board_visits WHERE board_id = $1', [id]);
  await backdate();
  await send([{ op: 'patch', id: 'a1', set: { text: 'geändert' }, unset: [] }, { op: 'upsert', el: { id: 'a3', type: 'sticky', x: 2100, y: 100, w: 100, h: 100, text: SECRET.concealed, z: 3 } }]);
  await round(1);
  check(!(await told(viewer)).length, 'Abo: gemeldet, obwohl gerade noch gearbeitet wird');
  await round(10);
  const first = await told(viewer);
  check(first.length === 1 && !first[0].read && first[0].actor && !leaks(JSON.stringify(first)).length && !first[0].excerpt, `Abo: Meldung → ${JSON.stringify(first)}`);
  check(!(await told(owner)).length, 'Abo: eigene Änderungen gemeldet');
  check(!(await told(editor)).length, 'Abo: ohne Abo gemeldet');
  await round(10);
  check((await told(viewer)).length === 1, 'Abo: zweimal gemeldet');
  // Neue Änderungen frischen die ungelesene Meldung auf
  await backdate();
  const at = (await told(viewer))[0].createdAt;
  await round(8);
  const again = await told(viewer);
  check(again.length === 1 && again[0].id === first[0].id && again[0].createdAt > at, `Abo: ungelesene Meldung nicht aufgefrischt → ${JSON.stringify(again)}`);
  // Das Öffnen liest sie; danach zählt nur, was später kommt
  await pollClient(viewer, url);
  check((await told(viewer)).every((n) => n.read), 'Abo: nach dem Öffnen noch ungelesen');
  await backdate();
  await round(8);
  check((await told(viewer)).length === 1, 'Abo: Änderungen vor dem Besuch gemeldet');
  // Kommentare haben ein eigenes Abo; das Bisherige rückt vor den Beginn des Abos
  await db.query('DELETE FROM board_visits WHERE board_id = $1', [id]);
  await db.query(`UPDATE board_activity SET at = now() - interval '3 hours' WHERE board_id = $1`, [id]);
  await send([{ op: 'comment', action: 'add', id: 'k1', x: 0, y: 500, text: 'nur ein Kommentar' }]);
  await backdate();
  await round(10);
  check((await told(viewer)).length === 1, 'Abo: Kommentar als Board-Änderung gemeldet');
  // Wird ununterbrochen gearbeitet, kommt die Meldung trotzdem: Gezählt wird ab der ersten neuen Änderung
  const waiting = async () => (await db.one('SELECT pending_since FROM board_follows WHERE board_id = $1 AND user_id = $2', [id, people.ids.viewer])).pending_since;
  await send([{ op: 'patch', id: 'a1', set: { text: 'laufend' }, unset: [] }]);
  await backdate();
  await round(1);
  check((await told(viewer)).length === 1 && !!(await waiting()), 'Abo: Beginn des Wartens nicht vermerkt');
  await db.query(`UPDATE board_follows SET pending_since = now() - interval '31 minutes' WHERE board_id = $1`, [id]);
  await round(1);
  check((await told(viewer)).length === 2 && !(await waiting()), 'Abo: bei fortlaufender Arbeit nach 30 Minuten nicht gemeldet');
  await follows.seen(id, people.ids.viewer); // nicht über einen Besuch: Dessen Vermerk entsteht erst nach der Antwort
  await db.query(`UPDATE board_activity SET at = now() - interval '3 hours' WHERE board_id = $1`, [id]);
  // Ohne Zugriff keine Meldung und kein Abo mehr, ebenso nach dem Ende der Mitgliedschaft
  await db.query(`INSERT INTO board_follows (board_id, user_id) VALUES ($1, $2)`, [id, people.ids.stranger]);
  await send([{ op: 'patch', id: 'a1', set: { text: 'noch einmal' }, unset: [] }]);
  await backdate();
  await round(10);
  check(!(await told(stranger)).length, 'Abo: Fremde erhalten Meldungen');
  check(!(await db.one('SELECT 1 AS x FROM board_follows WHERE board_id = $1 AND user_id = $2', [id, people.ids.stranger])), 'Abo: bleibt ohne Zugriff bestehen');
  check((await told(viewer)).length === 3, 'Abo: Gegenprobe, neue Änderung nicht gemeldet');
  await owner.json('DELETE', `${url}/members/${people.ids.viewer}`);
  await owner.json('POST', `${url}/members`, { email: 'viewer@example.org', role: 'viewer', notify: false });
  check((await viewer.json('GET', `${url}/follow`)).follow === false, 'Abo überlebt das Ende der Mitgliedschaft');
  // Häufigkeit der E-Mails im Profil
  const scheme = async (body) => (await viewer.json('PATCH', '/api/auth/me', body)).user.colorScheme;
  check((await scheme({})) === null && (await scheme({ colorScheme: 'dark' })) === 'dark' && (await scheme({ colorScheme: 'neon' })) === 'dark' && (await scheme({ bio: '' })) === 'dark' && (await viewer.json('GET', '/api/auth/me')).user.colorScheme === 'dark', 'Profil: Design nicht gespeichert');
  const me = async (body) => (await viewer.json('PATCH', '/api/auth/me', body)).user.changeMail;
  check((await me({})) === 'day' && (await me({ changeMail: 'hour' })) === 'hour' && (await me({ changeMail: 'ständig' })) === 'hour' && (await me({ changeMail: 'day' })) === 'day', 'Abo: E-Mail-Häufigkeit');
  await owner.json('DELETE', url);
}

// Weitere Zuständige einer Karte: „Meine Aufgaben“, Suche und Prüfung der Eingaben
async function severalAssignees(people) {
  const { owner, editor, viewer, stranger } = people;
  // Über die Fläche, nicht als Import: Dort zählen Nummern nur, wenn sie zum Namen passen
  const { id, url } = await ownBoard(owner, 'Zuständige', []);
  const { client } = await pollClient(owner, url);
  await owner.json('POST', `${url}/ops`, { clientId: client, ops: [
    { id: 'z1', type: 'card', x: 0, y: 0, w: 300, h: 140, title: 'Gemeinsam', assignee: 'Erste', assigneeId: String(people.ids.owner), z: 1,
      coAssignees: [{ name: 'Mitarbeit', id: String(people.ids.editor), geheim: 1 }, { name: ' ' }, { name: 'viewer' }, { name: 'zu viel' }] },
    { id: 'z2', type: 'sticky', x: 400, y: 0, w: 100, h: 100, text: 'x', coAssignees: [{ name: 'falsch' }], z: 2 },
  ].map((el) => ({ op: 'upsert', el })) });
  for (const role of ['editor', 'viewer']) await owner.json('POST', `${url}/members`, { email: `${role}@example.org`, role, notify: false });
  const { hello } = await pollClient(owner, url);
  const stored = hello.board.elements.z1.coAssignees;
  check(stored.length === 2 && stored[0].id === String(people.ids.editor) && !('geheim' in stored[0]) && stored[1].name === 'viewer' && !hello.board.elements.z2.coAssignees, `Zuständige: gespeichert → ${JSON.stringify(stored)}`);
  const mine = async (p) => (await p.json('GET', '/api/tasks')).tasks.some((t) => t.boardId === id);
  const viewerNamed = (await viewer.json('GET', '/api/auth/me')).user;
  for (let i = 0; i < 40 && !(await mine(editor)); i++) await new Promise((r) => setTimeout(r, 100));
  for (const p of [owner, editor]) check(await mine(p), `Zuständige: Aufgabe fehlt bei ${p.name}`);
  check((await mine(viewer)) === [viewerNamed.displayName, viewerNamed.username].some((n) => String(n).toLowerCase() === 'viewer'), 'Zuständige: eingetragener Name');
  check(!(await mine(stranger)), 'Zuständige: Fremde sehen die Aufgabe');
  check((await viewer.json('GET', '/api/search?q=mitarbeit')).boards.some((b) => b.id === id), 'Zuständige: Suche findet weitere Namen nicht');
  // Import: Die Nummer bleibt nur, wenn sie zu einer bekannten Person dieses Namens gehört
  const named = (await owner.json('GET', `${url}/members`)).members.find((m) => String(m.id) === String(people.ids.editor)).displayName;
  const file = (k, assignee, assigneeId, co) => ({ id: k, type: 'card', x: 0, y: 0, w: 300, h: 140, z: 1, title: k, assignee, assigneeId: String(assigneeId), ...(co ? { coAssignees: co } : {}) });
  const brought = await ownBoard(owner, 'Aus einer Datei', [file('passt', named, people.ids.editor), file('fremd', 'Kim', people.ids.editor, [{ name: 'Kim', id: String(people.ids.viewer) }, { name: named, id: String(people.ids.editor) }]), file('weg', named, 999999999)]);
  const { passt, fremd, weg } = (await pollClient(owner, brought.url)).hello.board.elements;
  check(passt.assigneeId === String(people.ids.editor) && fremd.assignee === 'Kim' && !fremd.assigneeId && !fremd.coAssignees[0].id && fremd.coAssignees[1].id === String(people.ids.editor) && weg.assignee === named && !weg.assigneeId, 'Import: Nummern fremder Konten an Karten');
  for (const x of [brought.url, url]) await owner.json('DELETE', x);
}

// Tabellenzellen verbinden, während jemand anderes darin schreibt: Der Server lehnt ab, statt Text zu verlieren
async function joinCells(people) {
  const { owner } = people;
  const { id, url } = await ownBoard(owner, 'Verbinden', [{ id: 'tz', type: 'table', x: 0, y: 0, w: 300, h: 120, rows: 2, cols: 2, cells: [['a', 'b'], ['c', 'd']], z: 1 }]);
  const { client } = await pollClient(owner, url);
  const send = (op) => owner.json('POST', `${url}/ops`, { clientId: client, ops: [{ op: 'tpatch', id: 'tz', ...op }] });
  const stored = async () => (await pollClient(owner, url)).hello.board.elements.tz;
  const join = { cells: [[0, 1, ''], [0, 0, 'a\nb']], styles: [[0, 0, { cs: 2 }]], was: [[0, 0, 'a'], [0, 1, 'b']] };
  await send({ cells: [[0, 1, 'neu']] });
  check((await send(join)).blocked === 'mergeCells' && (await stored()).cells[0].join() === 'a,neu' && !(await stored()).styles?.[0]?.[0], 'Verbinden: fremde Eingabe überschrieben');
  await send({ cells: [[0, 1, 'b']] });
  check(!(await send(join)).blocked && (await stored()).cells[0][0] === 'a\nb' && (await stored()).styles[0][0].cs === 2, 'Verbinden: Gegenprobe abgelehnt');
  await owner.json('DELETE', url);
}

// Gelöschte Elemente aus dem Aktivitätsverlauf zurückholen
async function restoreDeleted(people) {
  const { owner, editor, commenter, viewer, stranger, anon } = people;
  const note = (id, x, extra = {}) => ({ id, type: 'sticky', x, y: 0, w: 100, h: 100, text: `Notiz ${id}`, z: 1, ...extra });
  const { id, url } = await ownBoard(owner, 'Wiederherstellen', [
    note('d1', 0), note('d2', 300), { id: 'dv', type: 'connector', from: { id: 'd1' }, to: { id: 'd2' }, z: 2 },
    { id: 'df', type: 'frame', x: 2000, y: 0, w: 500, h: 500, title: 'Bereich', z: 3 }, note('dg', 2100, { y: 100, text: SECRET.concealed }),
  ]);
  for (const role of ['editor', 'commenter', 'viewer']) await owner.json('POST', `${url}/members`, { email: `${role}@example.org`, role, notify: false });
  const { client: oc } = await pollClient(owner, url);
  const ec = await pollClient(editor, url);
  const asOwner = (ops) => owner.json('POST', `${url}/ops`, { clientId: oc, ops });
  const asEditor = (ops) => editor.json('POST', `${url}/ops`, { clientId: ec.client, ops });
  const els = async (p = owner) => (await pollClient(p, url)).hello.board.elements;
  const offers = async (p) => (await p.json('GET', `${url}/activity`)).items.filter((i) => i.restorable).map((i) => i.elementId).sort().join();
  const restore = (p, eid) => p.call('POST', `${url}/deleted/${eid}/restore`);

  await asOwner([{ op: 'delete', id: 'd1' }, { op: 'delete', id: 'dv' }]);
  check((await offers(editor)) === 'd1,dv' && (await offers(owner)) === 'd1,dv', `Wiederherstellen: Angebot → ${await offers(editor)}`);
  for (const p of [commenter, viewer]) check((await offers(p)) === '', `Wiederherstellen: ${p.name} bekommt es angeboten`);
  for (const p of [commenter, viewer, stranger, anon]) check([401, 403].includes((await restore(p, 'd1')).status), `Wiederherstellen: ${p.name} darf es`);
  check((await restore(editor, 'dv')).status === 409, 'Wiederherstellen: Verbindung ohne Ende');
  check((await restore(editor, 'd2')).status === 409, 'Wiederherstellen: vorhandenes Element überschrieben');
  check((await restore(editor, 'gibtesnicht')).status === 404, 'Wiederherstellen: unbekanntes Element');
  const got = await restore(editor, 'd1');
  check(got.status === 200, `Wiederherstellen: → ${got.status} ${got.text}`);
  let now = await els();
  check(now.d1?.text === 'Notiz d1' && now.d1.x === 0 && now.dv?.to.id === 'd2', 'Wiederherstellen: Element oder Verbindung fehlt');
  check((await ec.next()).includes('Notiz d1'), 'Wiederherstellen: kommt nicht über den Echtzeit-Kanal');
  const kinds = (await owner.json('GET', `${url}/activity`)).items.filter((i) => ['recovered', 'created'].includes(i.kind));
  check(kinds.length === 1 && kinds[0].elementId === 'd1' && kinds[0].kind === 'recovered', `Wiederherstellen: Verlauf → ${JSON.stringify(kinds)}`);
  check((await offers(editor)) === '', 'Wiederherstellen: Vorhandenes weiter angeboten');

  // Kommentare: nur wer gelöscht hat, oder der Besitzer
  await asOwner([{ op: 'comment', action: 'add', id: 'dk', x: 5, y: 5, text: 'Heikel' }]);
  await asOwner([{ op: 'delete', id: 'dk' }]);
  check((await offers(editor)) === '' && (await restore(editor, 'dk')).status === 404, 'Wiederherstellen: fremd gelöschter Kommentar');
  check((await restore(owner, 'dk')).status === 200 && (await els()).dk?.thread?.[0]?.text === 'Heikel', 'Wiederherstellen: Kommentar unvollständig');
  await asEditor([{ op: 'delete', id: 'dk' }]);
  check((await offers(editor)) === 'dk' && (await restore(editor, 'dk')).status === 200, 'Wiederherstellen: selbst gelöschter Kommentar');

  // Verborgener Bereich: Inhalt nur für die Moderation, und nichts hinein
  await asOwner([{ op: 'upsert', el: note('dh', 2200, { y: 200 }) }, { op: 'delete', id: 'dh' }]);
  await asOwner([{ op: 'patch', id: 'df', set: { concealed: true }, unset: [] }]);
  await asOwner([{ op: 'delete', id: 'dg' }]);
  check((await offers(owner)) === 'dg,dh' && (await offers(editor)) === 'dh', `Wiederherstellen: verborgen → ${await offers(editor)}`);
  check((await restore(editor, 'dg')).status === 404 && (await restore(editor, 'dh')).status === 403, 'Wiederherstellen: in verborgenen Bereich');
  check((await restore(owner, 'dg')).status === 200 && !JSON.stringify(await els(editor)).includes(SECRET.concealed), 'Wiederherstellen: verborgener Inhalt sichtbar');

  // Privater Modus: Privates wird nicht aufbewahrt, vorher Sichtbares bleibt sichtbar, Anonymes anonym
  await asOwner([{ op: 'delete', id: 'd2' }, { op: 'privateMode', active: true, anonymous: true }]);
  await asEditor([{ op: 'upsert', el: note('dp', 700, { author: 'editor' }) }, { op: 'delete', id: 'dp' }, { op: 'upsert', el: note('da', 900, { author: 'editor' }) }]);
  check((await restore(owner, 'dp')).status === 404 && (await restore(editor, 'dp')).status === 404, 'Wiederherstellen: private Notiz aufbewahrt');
  check((await restore(editor, 'd2')).status === 200, 'Wiederherstellen im privaten Modus');
  now = await els();
  check(now.d2 && !now.d2.hidden && !now.d2.priv, 'Wiederherstellen: öffentliches Element wird privat');
  await asOwner([{ op: 'privateMode', active: false }]);
  await asOwner([{ op: 'delete', id: 'da' }]);
  check((await restore(owner, 'da')).status === 200, 'Wiederherstellen: anonyme Notiz');
  now = await els();
  check(now.da?.anon && now.da.author === undefined, 'Wiederherstellen: anonyme Notiz bekommt einen Namen');

  // Sperre der Moderation bleibt, auch wenn jemand ohne dieses Recht zurückholt
  await asOwner([{ op: 'upsert', el: note('dm', 1200, { modLock: true }) }]);
  await asOwner([{ op: 'delete', id: 'dm' }]);
  check((await restore(editor, 'dm')).status === 200 && (await els()).dm?.modLock === true, 'Wiederherstellen: Sperre der Moderation verloren');
  // Leer Verworfenes wird nicht aufbewahrt
  await asOwner([{ op: 'upsert', el: { id: 'dl', type: 'text', x: 0, y: 700, w: 100, h: 30, text: '', z: 9 } }]);
  await asOwner([{ op: 'delete', id: 'dl' }]);
  check((await restore(owner, 'dl')).status === 404, 'Wiederherstellen: leerer Text aufbewahrt');

  // Bearbeitungssperre der Moderation
  await asOwner([{ op: 'delete', id: 'd1' }, { op: 'moderation', active: true, editLock: true }]);
  check((await restore(editor, 'd1')).status === 403, 'Wiederherstellen trotz Bearbeitungssperre');
  check((await restore(owner, 'd1')).status === 200, 'Wiederherstellen: Moderation darf nicht');
  await owner.json('DELETE', url);
}

// Ticket-Anbindung, private Beiträge in Versionen, Tippverlauf, Post an Beteiligte, übergroße Anfragen
// Linkvorschau und eingebettete Inhalte: von Haus aus aus, nur für Bearbeitende, nie in interne Netze
async function linkCards(people) {
  const { admin, owner, editor, viewer, stranger } = people;
  const { id, url } = await ownBoard(owner, 'Links');
  await owner.json('POST', `${url}/members`, { email: 'editor@example.org', role: 'editor', notify: false });
  await owner.json('POST', `${url}/members`, { email: 'viewer@example.org', role: 'viewer', notify: false });
  const { token } = await owner.json('POST', `${url}/guest-links`, { role: 'commenter', days: 7 });
  const visitor = new Person('linkgast');
  await visitor.json('POST', '/api/guest/join', { token, name: 'Besuch', consent: true });
  const ask = (p, target) => p.call('POST', `${url}/link-preview`, { url: target });
  const frames = async (p, path) => /frame-src ([^;]*)/.exec((await fetch(BASE + path, { headers: { Cookie: p.cookie }, redirect: 'manual' })).headers.get('content-security-policy'))[1];
  const set = (collab) => admin.call('PUT', '/api/admin/settings', { collab });

  check((await ask(editor, 'http://127.0.0.1/')).status === 403 && (await frames(editor, `/board/${id}`)) === "'none'", 'Links: von Haus aus nicht aus');
  check((await editor.call('PUT', '/api/admin/settings', { collab: { linkPreviews: true, embedHosts: 'a.example' } })).status === 403, 'Links: ohne Administration eingeschaltet');
  // Dass Webhooks interne Ziele erreichen dürfen, gilt nicht für Vorschauen
  check((await set({ linkPreviews: true, webhookPrivate: true, embedHosts: 'video.example.org\n*.example.com' })).status === 200, 'Links: einschalten');
  await owner.json('POST', `${url}/members`, { email: 'commenter@example.org', role: 'commenter', notify: false });
  for (const p of [viewer, people.commenter, stranger, visitor]) check([403, 404].includes((await ask(p, 'http://127.0.0.1/')).status), `Links: ${p.name} fordert eine Vorschau an`);
  check((await ask(editor, '')).status === 400 && (await ask(editor, { a: 1 })).status === 400, 'Links: Unsinn angenommen');
  // Zwei je Person zugleich, jeder Fehlschlag dauert 1,5 Sekunden: alle auf einmal wären länger unterwegs, als call wartet
  const inside = [];
  for (const some of [[BASE, 'http://127.0.0.1/', 'http://169.254.169.254/latest/meta-data/', 'http://[::1]/'], ['http://10.0.0.1/', 'http://localhost/', 'file:///etc/passwd']]) inside.push(...await Promise.all(some.map((t) => ask(editor, t))));
  check(inside.every((r) => r.status === 422) && new Set(inside.map((r) => r.text)).size === 1, `Links: interne Adressen unterscheidbar ${inside.map((r) => r.status)}`);

  check((await frames(viewer, `/board/${id}`)) === 'https://video.example.org https://*.example.com', 'Links: frame-src auf dem Board');
  check((await frames(editor, '/')) === "'none'" && (await frames(admin, '/admin')) === "'none'", 'Links: frame-src außerhalb des Boards');
  for (const bad of ["a.example; script-src *", '*', '*.com', '127.0.0.1', "'self'", 'a.example:8443']) check((await set({ embedHosts: bad })).status === 400, `Links: Host angenommen: ${bad}`);
  check((await frames(editor, `/board/${id}`)) === 'https://video.example.org https://*.example.com', 'Links: abgelehnte Liste wirkt');

  // Karten: Der Server übernimmt nur Webadressen und Bilddaten
  const c = await pollClient(editor, url);
  const card = (id, more) => ({ op: 'upsert', el: { id, type: 'link', x: 0, y: 0, w: 300, h: 130, title: 'Karte', z: 1, ...more } });
  await editor.json('POST', `${url}/ops`, { clientId: c.client, ops: [card('lk1', { url: 'javascript:alert(1)' }), card('lk2', { url: 'https://a.example/' }), card('lk3', { url: 'https://a.example/', src: 'https://a.example/x.png' }),
    card('lk4', { url: 'https://a.example/', src: `data:image/png;base64,${Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"/>').toString('base64')}` })] });
  const stored = (await pollClient(viewer, url)).hello.board.elements;
  check(stored.lk1?.title === 'Karte' && !('url' in stored.lk1) && stored.lk2?.url === 'https://a.example/', 'Links: Karte nicht bereinigt');
  check(!stored.lk3 && !stored.lk4, 'Links: ungeprüftes Bild übernommen');
  await owner.json('POST', `${url}/archive`, {});
  check((await ask(owner, 'http://127.0.0.1/')).status === 403, 'Links: Vorschau auf archiviertem Board');
  await owner.json('DELETE', `${url}/archive`);
  const tries = [];
  for (let i = 0; i < 61; i++) tries.push((await ask(owner, '')).status);
  check(tries[0] === 400 && tries.at(-1) === 429, `Links: Anfragen nicht begrenzt ${tries.at(-1)}`);
  await set({ linkPreviews: false, webhookPrivate: false, embedHosts: '' });
  check((await frames(editor, `/board/${id}`)) === "'none'", 'Links: abschalten wirkt nicht');
}

// Anhangsliste, Löschen und Einfügen über eine Webadresse, gegen die echte Datenbank
async function attachments(people) {
  const { admin, owner, editor, viewer, commenter, stranger, anon } = people;
  const { id, url } = await ownBoard(owner, 'Anhänge');
  for (const role of ['editor', 'commenter', 'viewer']) await owner.json('POST', `${url}/members`, { email: `${role}@example.org`, role, notify: false });
  const { token } = await owner.json('POST', `${url}/guest-links`, { role: 'commenter', days: 7 });
  const visitor = new Person('anhanggast');
  await visitor.json('POST', '/api/guest/join', { token, name: 'Besuch', consent: true });
  const upload = async (p, name) => (await (await fetch(`${BASE}${url}/files`, { method: 'POST', body: '%PDF-1.4 ' + name, headers: { 'X-Vibeboard': '1', 'Content-Type': 'application/octet-stream', 'X-File-Name': name + '.pdf', Cookie: p.cookie } })).json()).id;
  const names = ['offen', 'MARKE-ANHANG-VERBORGEN', 'MARKE-ANHANG-LOSE', 'gespeichert'];
  const [open, hidden, loose, saved] = [await upload(editor, names[0]), await upload(owner, names[1]), await upload(owner, names[2]), await upload(editor, names[3])];
  const c = await pollClient(owner, url);
  const send = (ops) => owner.json('POST', `${url}/ops`, { clientId: c.client, ops });
  const tile = (el, fileId, x) => ({ op: 'upsert', el: { id: el, type: 'file', x, y: 50, w: 200, h: 200, fileId, name: 'Kachel.pdf', z: 3 } });
  await send([{ op: 'upsert', el: { id: 'zu', type: 'frame', x: 5000, y: 0, w: 900, h: 600, title: 'Zu', concealed: true, z: 1 } }]);
  await send([tile('t1', open, 0), tile('t2', hidden, 5050), tile('t3', saved, 300), tile('t4', open, 5300)]);
  const list = async (p) => (await p.json('GET', `${url}/files`)).files;
  check((await list(owner)).length === 4, 'Anhänge: Besitzer sieht nicht alle');
  check((await list(owner)).find((f) => f.id === open)?.places.length === 2, 'Anhänge: Gegenprobe, Besitzer sieht nicht beide Fundstellen');
  for (const p of [editor, viewer, commenter, visitor]) {
    const r = await p.call('GET', `${url}/files`);
    const seen = r.status === 200 ? JSON.parse(r.text).files : [];
    check(r.status === 200 && seen.length === 2 && !/MARKE-ANHANG/.test(r.text) && !r.text.includes(hidden) && !r.text.includes(loose) && !r.text.includes('"t4"'), `Anhänge: ${p.name} erfährt von verborgenen Dateien`);
    check(seen.every((f) => f.canDelete === (p === editor)), `Anhänge: ${p.name} Löschen falsch angeboten`);
  }
  check((await stranger.call('GET', `${url}/files`)).status === 403 && (await anon.call('GET', `${url}/files`)).status === 401, 'Anhänge: ohne Zugriff');

  const del = (p, fid, q = '?elements=1&force=1') => p.call('DELETE', `${url}/files/${fid}${q}`);
  const have = async (fid) => (await owner.call('GET', `${url}/files/${fid}/info`)).status === 200;
  for (const p of [viewer, commenter, visitor, stranger]) check([401, 403].includes((await del(p, open)).status), `Anhänge: ${p.name} löscht`);
  const secret = await del(editor, hidden), none = await del(editor, 'gibtesnicht1');
  check(secret.status === 404 && secret.text === none.text && (await del(editor, loose)).text === none.text, 'Anhänge: verborgene Datei von fehlender unterscheidbar');
  check((await del(editor, open)).status === 409, 'Anhänge: Datei in verborgenem Bereich trotzdem gelöscht');
  check((await have(open)) && (await have(hidden)) && (await have(loose)), 'Anhänge: abgelehntes Löschen wirkt');

  // Eine Version braucht die Datei: Bearbeitende nie, der Besitzer nur mit Bestätigung
  const vid = (await owner.json('POST', `${url}/versions`, { label: 'Mit Datei' })).id;
  check((await del(editor, saved)).status === 409, 'Anhänge: Datei einer Version von Bearbeitenden gelöscht');
  const ask = await del(owner, saved, '?elements=1');
  check(ask.status === 409 && JSON.parse(ask.text).code === 'file_kept' && (await have(saved)), `Anhänge: keine Rückfrage ${ask.status}`);
  await owner.json('POST', `${url}/archive`, {});
  check((await del(owner, saved)).status === 403 && (await list(owner)).every((f) => !f.canDelete), 'Anhänge: Löschen auf archiviertem Board');
  await owner.json('DELETE', `${url}/archive`);
  check((await del(owner, saved)).status === 200 && !(await have(saved)), 'Anhänge: Besitzer kann nicht löschen');
  const fromVersion = (await owner.json('POST', `${url}/versions/${vid}/copy`, {})).id;
  const copied = (await pollClient(owner, `/api/boards/${fromVersion}`)).hello.board.elements;
  check(copied.t3 && !copied.t3.fileId && copied.t1?.fileId === open, 'Anhänge: Kopie einer Version verweist auf gelöschte Datei');
  // Über den Änderungsweg an eine Datei zu kommen, die nur verborgen liegt, geht nicht
  const ec = await pollClient(editor, url);
  await editor.json('POST', `${url}/ops`, { clientId: ec.client, ops: [tile('fremd', hidden, 900), tile('eigen', open, 1200), { op: 'upsert', el: { id: 'zettel', type: 'sticky', x: 1500, y: 0, w: 100, h: 100, text: 'a', z: 4 } }] });
  await editor.json('POST', `${url}/ops`, { clientId: ec.client, ops: [{ op: 'patch', id: 'zettel', set: { type: 'file', fileId: open } }, { op: 'patch', id: 'eigen', set: { fileId: hidden } }] });
  const after = (await pollClient(owner, url)).hello.board.elements;
  check(after.fremd && !after.fremd.fileId && after.eigen?.fileId === open && after.zettel?.type === 'sticky' && !after.zettel.fileId, 'Anhänge: Datei an ein Element gehängt, das sie nicht haben darf');
  await owner.json('POST', `${url}/versions/${vid}/restore`, {});
  const back = (await pollClient(owner, url)).hello.board.elements;
  check(back.t3 && !back.t3.fileId && back.t1?.fileId === open, 'Anhänge: Version verweist auf gelöschte Datei');

  // Kopien haben eigene Dateien
  const copy = (await owner.json('POST', `${url}/duplicate`, {})).id;
  check((await del(owner, open)).status === 200, 'Anhänge: Löschen nach dem Kopieren');
  check((await owner.call('GET', `/api/boards/${copy}/files/${open}`)).status === 200, 'Anhänge: Kopie verliert ihre Datei');

  // Webadresse
  const fetchUrl = (p, target) => p.call('POST', `${url}/url-import`, { url: target });
  check((await fetchUrl(owner, 'http://127.0.0.1/')).status === 403, 'Webadresse: von Haus aus nicht aus');
  check((await editor.call('PUT', '/api/admin/settings', { collab: { urlImports: true } })).status === 403, 'Webadresse: ohne Administration eingeschaltet');
  await admin.json('PUT', '/api/admin/settings', { collab: { urlImports: true, webhookPrivate: true } });
  for (const p of [viewer, commenter, visitor, stranger]) check([401, 403].includes((await fetchUrl(p, 'http://127.0.0.1/')).status), `Webadresse: ${p.name} ruft ab`);
  const flags = async (p) => (await pollClient(p, url)).hello;
  check(!/"urlImports":true/.test(JSON.stringify([await viewer.json('GET', url), await visitor.json('GET', url), await flags(viewer)])) && /"urlImports":true/.test(JSON.stringify(await editor.json('GET', url))), 'Webadresse: falsch angeboten');
  check((await fetchUrl(editor, '')).status === 400 && (await fetchUrl(editor, { a: 1 })).status === 400, 'Webadresse: Unsinn angenommen');
  const inside = [];
  for (const t of [BASE, 'http://127.0.0.1:5432/', 'http://169.254.169.254/latest/meta-data/', 'http://[::1]/', 'http://localhost/', 'file:///etc/passwd']) inside.push(await fetchUrl(editor, t));
  check(inside.every((r) => r.status === 422) && new Set(inside.map((r) => r.text)).size === 1, `Webadresse: interne Adressen unterscheidbar ${inside.map((r) => r.status)}`);
  await owner.json('POST', `${url}/archive`, {});
  check((await fetchUrl(owner, 'http://127.0.0.1/')).status === 403, 'Webadresse: Abruf für archiviertes Board');
  await owner.json('DELETE', `${url}/archive`);
  const tries = [];
  for (let i = 0; i < 31; i++) tries.push((await fetchUrl(owner, '')).status);
  check(tries[0] === 400 && tries.at(-1) === 429, `Webadresse: Anfragen nicht begrenzt ${tries.at(-1)}`);
  await admin.json('PUT', '/api/admin/settings', { collab: { urlImports: false, webhookPrivate: false } });
  void id;
}

const SHAPE_SVG = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 10"><circle cx="5" cy="5" r="4"/></svg>';

// Eigene Formen: Persönliches sieht nur die Person, auch nicht die Administration. Im Team ändern nur Verwaltende, Fremde erfahren nichts.
async function ownShapes(people) {
  const { admin, owner, editor, viewer, stranger, guest } = people;
  const all = [admin, editor, viewer, stranger];
  const make = async (p, body) => (await p.json('POST', '/api/own-shapes', body)).id;
  const mine = await make(owner, { name: 'Nur für mich', source: 'Zeile 1\nZeile 2' });
  const up = (p, id, icons = [{ name: 'Kreis', svg: SHAPE_SVG }]) => p.call('POST', `/api/own-shapes/${id}/icons`, { icons });
  check((await up(owner, mine)).status === 200, 'Eigene Formen: eigenes Paket nimmt nichts an');
  const calls = (p, id) => [p.call('GET', `/api/own-shapes/${id}`), p.call('PATCH', `/api/own-shapes/${id}`, { name: 'x' }), up(p, id), p.call('DELETE', `/api/own-shapes/${id}/icons/0`), p.call('DELETE', `/api/own-shapes/${id}`)];
  const none = await stranger.call('GET', '/api/own-shapes/0123456789ab');
  for (const p of all) {
    const got = await Promise.all(calls(p, mine));
    check(got.every((r) => r.status === 404 && r.text === none.text), `Eigene Formen: ${p.name} erreicht ein fremdes Paket ${got.map((r) => r.status)}`);
    check(!(await p.call('GET', '/api/own-shapes')).text.includes('Nur für mich'), `Eigene Formen: ${p.name} sieht ein fremdes Paket in der Liste`);
  }
  check((await guest.call('GET', '/api/own-shapes')).status === 403 && (await guest.call('POST', '/api/own-shapes', { name: 'x' })).status === 403, 'Eigene Formen: Gast kommt durch');

  const team = await owner.json('POST', '/api/teams', { name: 'Formenteam' }), tid = team.id || team.team?.id;
  await owner.json('POST', `/api/teams/${tid}/invitations`, { email: 'viewer@example.org', role: 'member' });
  await viewer.json('POST', `/api/team-invitations/${tid}/accept`, {});
  const shared = await make(owner, { name: 'Für das Team', teamId: tid });
  await up(owner, shared);
  check((await stranger.call('POST', '/api/own-shapes', { name: 'x', teamId: tid })).status === 404 && (await admin.call('POST', '/api/own-shapes', { name: 'x', teamId: tid })).status === 404, 'Eigene Formen: Fremde legen im Team an');
  check((await stranger.call('GET', `/api/own-shapes/${shared}`)).status === 404, 'Eigene Formen: Fremde lesen im Team');
  const joined = (await viewer.call('GET', `/api/own-shapes/${shared}`)).status;
  check(joined === 200, `Eigene Formen: Mitglied liest nicht → ${joined}`);
  const asMember = await Promise.all(calls(viewer, shared).slice(1));
  check(asMember.every((r) => r.status === 403) && (await viewer.call('POST', '/api/own-shapes', { name: 'x', teamId: tid })).status === 403, `Eigene Formen: Mitglied ändert ${asMember.map((r) => r.status)}`);
  await owner.json('DELETE', `/api/teams/${tid}/members/${people.ids.viewer}`);
  check((await viewer.call('GET', `/api/own-shapes/${shared}`)).status === 404, 'Eigene Formen: nach dem Austritt noch lesbar');

  // Bereinigung wie bei der Administration, dazu Grenzen
  // Gesamtgrenze je Person: Ein weiteres Team bringt keinen weiteren Platz
  const { PERSON } = require('../lib/routes/own-shapes');
  const db = require('../lib/db');
  await db.query('UPDATE own_shapes SET bytes = $2 WHERE pack_id = $1 AND n = 0', [shared, PERSON.bytes]);
  const over = JSON.parse((await up(owner, mine)).text);
  check(over.added.length === 0 && over.rejected[0]?.reason === 'Deine Grenze für eigene Formen ist erreicht.', `Eigene Formen: Gesamtgrenze je Person fehlt ${JSON.stringify(over)}`);
  await db.query('UPDATE own_shapes SET bytes = 60 WHERE pack_id = $1 AND n = 0', [shared]);
  const bad = await up(owner, mine, [{ name: 'Böse', svg: '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 10"><script>alert(1)</script><image href="https://a.example/x.png"/><rect width="4" height="4" onclick="alert(1)" fill="url(https://a.example/)"/></svg>' }, { name: 'Leer', svg: '' }]);
  const text = (await owner.call('GET', `/api/own-shapes/${mine}`)).text;
  check(JSON.parse(bad.text).rejected.length === 1 && !/script|onclick|a\.example/.test(text), 'Eigene Formen: Unerlaubtes gespeichert');
  for (const icons of [[], 'x', Array(101).fill({ name: 'a', svg: SHAPE_SVG })]) check((await up(owner, mine, icons)).status === 400, 'Eigene Formen: ungültige Anzahl angenommen');
  const made = [];
  for (let i = 0; i < 11; i++) made.push((await editor.call('POST', '/api/own-shapes', { name: `Paket ${i}` })).status);
  check(made.slice(0, 10).every((s) => s === 201) && made[10] === 409, `Eigene Formen: Grenze für Pakete fehlt ${made}`);

  await admin.json('PUT', '/api/admin/settings', { collab: { ownShapes: false } });
  check((await owner.json('GET', '/api/own-shapes')).enabled === false && (await Promise.all(calls(owner, mine))).every((r) => r.status === 403), 'Eigene Formen: abgeschaltet und doch erreichbar');
  await admin.json('PUT', '/api/admin/settings', { collab: { ownShapes: true } });
}

async function toolPresets(people) {
  const { owner, editor, guest } = people, path = '/api/auth/me/tool-presets';
  const made = await owner.json('POST', path, { tool: 'pen', name: 'Rot\u202e', settings: { color: '#E03131', width: 8, fremd: 'x' } });
  const p = made.presets.at(-1);
  check(p.name === 'Rot' && JSON.stringify(p.settings) === '{"color":"#e03131","width":8}', `Voreinstellungen: ungeprüft gespeichert ${JSON.stringify(p)}`);
  for (const body of [{}, { tool: 'constructor', name: 'x', settings: { color: '#000000' } }, { tool: 'pen', name: 'x', settings: { color: 'url(x)' } }, { tool: 'pen', name: ' ', settings: { color: '#000000' } }]) check((await owner.call('POST', path, body)).status === 400, 'Voreinstellungen: Unsinn angenommen');
  await editor.call('DELETE', `${path}/${p.id}`);
  check((await owner.json('GET', path)).presets.some((x) => x.id === p.id) && !(await editor.json('GET', path)).presets.length, 'Voreinstellungen: fremde gelöscht oder sichtbar');
  check((await guest.call('GET', path)).status === 403, 'Voreinstellungen: Gast kommt durch');
  const many = await Promise.all(Array.from({ length: 45 }, () => owner.call('POST', path, { tool: 'pen', name: 'x', settings: { width: 3 } })));
  check(many.some((r) => r.status === 409) && (await owner.json('GET', path)).presets.length === 40, 'Voreinstellungen: Grenze fehlt');
}

// Bildsuche: von Haus aus aus, der Schlüssel geht nie hinaus. Der Abruf selbst ist in test:ops geprüft, hier gibt es kein Internet.
async function imageSearch(people) {
  const { admin, owner, viewer, commenter, stranger, guest } = people;
  const { url } = await ownBoard(owner, 'Bildsuche', []);
  await owner.json('POST', `${url}/members`, { email: 'viewer@example.org', role: 'viewer', notify: false });
  await owner.json('POST', `${url}/members`, { email: 'commenter@example.org', role: 'commenter', notify: false });
  const calls = (p) => Promise.all([p.call('POST', `${url}/image-search`, { q: 'x' }), p.call('GET', `${url}/image-search/1`), p.call('POST', `${url}/image-search/1`, {})]);
  check((await calls(owner)).every((r) => r.status === 403), 'Bildsuche: von Haus aus nicht aus');
  check((await admin.call('PUT', '/api/admin/settings', { images: { search: true } })).status === 400, 'Bildsuche: ohne Schlüssel eingeschaltet');
  const key = 'MARKE-SCHLUESSEL-51b7';
  const saved = await admin.call('PUT', '/api/admin/settings', { images: { search: true, pixabayKey: key } });
  check(saved.status === 200 && !saved.text.includes(key) && !(await admin.call('GET', '/api/admin/settings')).text.includes(key), 'Bildsuche: Schlüssel ausgeliefert');
  check((await owner.json('GET', url)).features.imageSearch === true && (await viewer.json('GET', url)).features.imageSearch === false, 'Bildsuche: falsch angeboten');
  for (const p of [viewer, commenter, stranger, guest]) check((await calls(p)).every((r) => [403, 404].includes(r.status)), `Bildsuche: ${p.name} sucht`);
  check((await owner.call('GET', `${url}/image-search/1`)).status === 410 && (await owner.call('POST', `${url}/image-search/1`, {})).status === 410, 'Bildsuche: Bild ohne vorherige Suche');
  check((await owner.call('POST', `${url}/image-search`, { q: ' ' })).status === 400, 'Bildsuche: leeres Suchwort angenommen');
  await admin.json('PUT', '/api/admin/settings', { images: { search: false, clearKey: true } });
}

// Dateien aus Nextcloud und WebDAV: Server nur von der Administration, Konten streng getrennt, Zugangsdaten nirgends sichtbar
async function cloudFiles(people) {
  const { admin, owner, editor, viewer, commenter, stranger, guest, anon } = people;
  const db = require('../lib/db');
  const { fakeCloud } = require('./fake-cloud');
  const pdf = (t) => Buffer.from('%PDF-1.7 ' + t);
  const host = 'nextcloud.test';
  const fake = await fakeCloud({ name: host, users: {
    besitz: { password: 'MARKE-CLOUD-1a', home: 'besitz', files: { 'Plan.pdf': pdf('a'), 'Ordner/Tief.pdf': pdf('b'), 'Logo.png': pngBytes() } },
    bearbeitet: { password: 'MARKE-CLOUD-2b', home: 'bearbeitet', files: { 'Fremd.pdf': pdf('c') } },
  } });
  const seen = [], ask = async (p, ...args) => {
    const r = await p.call(...args);
    seen.push(r.text);
    return r;
  };
  try {
    const { url } = await ownBoard(owner, 'Cloud', []);
    for (const role of ['editor', 'viewer', 'commenter']) await owner.json('POST', `${url}/members`, { email: `${role}@example.org`, role, notify: false });
    const entry = { kind: 'nextcloud', name: 'Unsere Nextcloud', baseUrl: fake.url, internal: true };
    for (const p of [owner, editor, stranger, guest, anon]) check([401, 403].includes((await ask(p, 'POST', '/api/admin/cloud-servers', entry)).status), `Cloud: ${p.name} trägt einen Server ein`);
    check((await ask(admin, 'POST', '/api/admin/cloud-servers', { ...entry, internal: false })).status === 400, 'Cloud: http ohne Freigabe für das interne Netz');
    const made = JSON.parse((await ask(admin, 'POST', '/api/admin/cloud-servers', entry)).text).id;
    check((await ask(admin, 'POST', '/api/admin/cloud-servers', entry)).status === 409, 'Cloud: derselbe Server zweimal');
    const local = JSON.parse((await ask(admin, 'POST', '/api/admin/cloud-servers', { kind: 'webdav', name: 'Dieser Rechner', baseUrl: BASE, internal: true })).text).id;
    const at = `/api/cloud/${made}`, off = [['GET', '/api/cloud'], ['POST', `${at}/connect`, { login: 'besitz', password: 'x' }], ['POST', `${at}/login`, {}], ['POST', `${at}/login/check`, {}], ['POST', `${at}/list`, { path: [] }], ['POST', `${url}/cloud-import`, { server: made, path: ['Plan.pdf'] }]];
    for (const c of off) check((await ask(owner, ...c)).status === 403, `Cloud: von Haus aus nicht aus: ${c[1]}`);
    check((await ask(editor, 'PUT', '/api/admin/settings', { collab: { cloudFiles: true } })).status === 403, 'Cloud: ohne Administration eingeschaltet');
    await admin.json('PUT', '/api/admin/settings', { collab: { cloudFiles: true } });
    for (const p of [guest, anon]) for (const c of off) check([401, 403].includes((await ask(p, ...c)).status), `Cloud: ${p.name} kommt durch: ${c[1]}`);
    check((await editor.json('GET', url)).features.cloudFiles === true && (await viewer.json('GET', url)).features.cloudFiles === false, 'Cloud: falsch angeboten');
    check(!(await ask(owner, 'GET', '/api/cloud')).text.includes(host), 'Cloud: Adresse des Servers an alle ausgeliefert');

    const connect = (p, login, password, server = made) => ask(p, 'POST', `/api/cloud/${server}/connect`, { login, password });
    check((await connect(owner, 'besitz', 'falsch')).status === 422, 'Cloud: falsches Kennwort angenommen');
    check((await connect(owner, 'besitz', 'x', local)).status === 424, 'Cloud: Abruf auf dem eigenen Rechner');
    check((await connect(owner, 'besitz', 'MARKE-CLOUD-1a')).status === 200 && (await connect(editor, 'bearbeitet', 'MARKE-CLOUD-2b')).status === 200, 'Cloud: Verbinden scheitert');
    const rows = (await db.query('SELECT secret FROM cloud_accounts')).rows.map((r) => r.secret);
    check(rows.length === 2 && !/MARKE|besitz|bearbeitet/.test(rows.join()), 'Cloud: Zugangsdaten nicht verschlüsselt');

    const list = async (p, path = []) => ask(p, 'POST', `${at}/list`, { path });
    const names = async (p, path) => JSON.parse((await list(p, path)).text).entries.map((e) => e.name).sort().join();
    check(await names(owner) === 'Logo.png,Ordner,Plan.pdf' && await names(owner, ['Ordner']) === 'Tief.pdf' && await names(editor) === 'Fremd.pdf', 'Cloud: Ordner falsch');
    for (const p of [stranger, viewer, admin]) {
      check((await list(p)).status === 409, `Cloud: ${p.name} sieht Ordner ohne eigenes Konto`);
      const mine = JSON.parse((await ask(p, 'GET', '/api/cloud')).text).servers.find((s) => s.id === made);
      check(mine.connected === false && mine.login === null, `Cloud: ${p.name} sieht fremde Verbindungen`);
    }
    check((await list(owner, ['..', 'bearbeitet', 'Fremd.pdf'])).status === 400, 'Cloud: Ausbruch aus dem eigenen Bereich');
    check((await ask(stranger, 'DELETE', at)).status === 404 && (await list(owner)).status === 200, 'Cloud: Fremde trennen ein Konto');

    const take = (p, path, server = made, board = url) => ask(p, 'POST', `${board}/cloud-import`, { server, path });
    const file = await take(owner, ['Plan.pdf']);
    const fetched = async (p) => (await p.call('GET', `${url}/files/${JSON.parse(file.text).id}`)).status;
    check(file.status === 201 && (await fetched(owner)) === 200, `Cloud: Einfügen scheitert ${file.status}`);
    check((await fetched(editor)) === 404, 'Cloud: Datei ohne Kachel gehört nur der einfügenden Person und dem Besitzer');
    check((await take(owner, ['Logo.png'])).status === 200, 'Cloud: Bild einfügen scheitert');
    for (const p of [viewer, commenter, stranger]) check([403, 404].includes((await take(p, ['Plan.pdf'])).status), `Cloud: ${p.name} fügt ein`);
    check((await take(editor, ['Plan.pdf'])).status === 404, 'Cloud: Datei aus dem Konto einer anderen Person');
    for (const [path, server] of [['Plan.pdf'], [['a', '..', 'b.pdf']], [[]], [['x.pdf'], 'http://' + host], [['x.pdf'], { a: 1 }]]) check([400, 404].includes((await take(owner, path, server)).status), `Cloud: Unsinn angenommen ${JSON.stringify([path, server])}`);
    await owner.json('POST', `${url}/archive`, {});
    check((await take(owner, ['Plan.pdf'])).status === 403, 'Cloud: Einfügen in ein archiviertes Board');
    await owner.json('DELETE', `${url}/archive`);

    // Trennen, Entfernen und Abschalten lassen nichts zurück
    const count = async () => Number((await db.query('SELECT count(*) AS n FROM cloud_accounts')).rows[0].n);
    check((await ask(owner, 'DELETE', at)).status === 200 && await count() === 1 && (await list(owner)).status === 409, 'Cloud: Trennen löscht nicht');
    await connect(owner, 'besitz', 'MARKE-CLOUD-1a');
    await admin.json('PUT', '/api/admin/settings', { collab: { cloudFiles: false } });
    check(await count() === 0, 'Cloud: Abschalten löscht die Zugangsdaten nicht');
    await admin.json('PUT', '/api/admin/settings', { collab: { cloudFiles: true } });
    await connect(owner, 'besitz', 'MARKE-CLOUD-1a');
    check((await ask(owner, 'DELETE', `/api/cloud/0${made}`)).status === 404 && await count() === 1, 'Cloud: Kennung in anderer Schreibweise trennt das Konto');
    // Gesperrt über die Administration: Zugangsdaten sind weg
    const { id: lockId } = await admin.json('POST', '/api/admin/users', { name: 'cloudperson', email: 'cloudperson@example.org', password: PASSWORD, role: 'user' });
    const lock = await login(new Person('cloudperson'), 'cloudperson@example.org');
    check((await connect(lock, 'bearbeitet', 'MARKE-CLOUD-2b')).status === 200 && await count() === 2, 'Cloud: Gegenprobe vor dem Sperren');
    await admin.json('PATCH', `/api/admin/users/${lockId}`, { status: 'disabled' });
    check(await count() === 1, 'Cloud: Sperren löscht die Zugangsdaten nicht');
    await admin.json('PATCH', `/api/admin/users/${lockId}`, { status: 'active' });
    // Fehlversuche zählen je Anmeldename, gleich in welcher Schreibweise und von wem
    const guess = [];
    for (let i = 0; i < 11; i++) guess.push((await connect([stranger, viewer][i % 2], i % 3 ? 'erraten' : 'ERRATEN', 'x' + i)).status);
    check(guess.slice(0, 10).every((s) => s === 422) && guess[10] === 429, `Cloud: Fehlversuche nicht je Name begrenzt ${guess}`);
    await admin.json('DELETE', `/api/admin/users/${lockId}`);
    const tried = [];
    for (let i = 0; i < 11; i++) tried.push((await connect(owner, '', '')).status);
    check(tried.at(-1) === 429, `Cloud: Versuche nicht begrenzt ${tried}`);
    const listed = await ask(admin, 'GET', '/api/admin/cloud-servers');
    check(JSON.parse(listed.text).servers.find((s) => s.id === made).accounts === 1, 'Cloud: Zahl der Konten falsch');
    check((await ask(editor, 'DELETE', `/api/admin/cloud-servers/${made}`)).status === 403 && await count() === 1, 'Cloud: Server ohne Administration entfernt');
    for (const id of [made, local]) await admin.json('DELETE', `/api/admin/cloud-servers/${id}`);
    check(await count() === 0, 'Cloud: Entfernen des Servers löscht die Zugangsdaten nicht');
    const audit = await admin.call('GET', '/api/admin/audit');
    check(audit.status === 200, `Cloud: Protokoll nicht lesbar ${audit.status}`);
    check(audit.text.includes('cloud_connect_failed') && !/erraten/i.test(audit.text), 'Cloud: Fehlversuche nicht oder mit Anmeldenamen im Protokoll');
    check(![...seen, audit.text].some((t) => /MARKE-CLOUD/.test(t)), 'Cloud: Kennwort in einer Antwort');
    await admin.json('PUT', '/api/admin/settings', { collab: { cloudFiles: false } });
  } finally {
    await fake.close();
  }
}

// KI-Funktionen: wer sie benutzen darf, was dabei hinausgeht und was nach einem Entzug noch ankommt. Antworten des Dienstes prüft scripts/ai-cases.js.
async function aiFunctions(people) {
  const { admin, owner, editor, viewer, commenter, stranger, guest, anon } = people;
  const db = require('../lib/db');
  const KEY = 'MARKE-KI-4f1b', fake = await require('./fake-ai').fakeAi({ name: 'ki.test', key: KEY });
  const seen = [], ask = async (p, ...args) => {
    const r = await p.call(...args);
    seen.push(r.text);
    return r;
  };
  const save = async (p, ai) => ask(p, 'PUT', '/api/admin/settings', { ai, stands: (await admin.json('GET', '/api/admin/settings')).stands });
  const setup = { enabled: true, kind: 'openai', baseUrl: `${fake.url}/v1`, internal: true, model: 'probe-1', aiKey: KEY, hourPerson: 1000, hourTotal: 1000 };
  const service = () => require('crypto').createHash('sha256').update(JSON.stringify([setup.kind, setup.baseUrl, setup.model])).digest('base64url');
  let level = null;
  try {
    const { id, url } = await ownBoard(owner, 'MARKE-KI-BOARD', [{ id: 'k1', type: 'sticky', x: 0, y: 0, w: 100, h: 100, text: 'Erste', z: 1 }, { id: 'k2', type: 'sticky', x: 200, y: 0, w: 100, h: 100, text: 'Zweite', z: 2 },
      { id: 'k3', type: 'card', x: 400, y: 0, w: 300, h: 140, title: 'Aufgabe', assignee: 'MARKE-KI-ZUSTAENDIG', z: 3 }]);
    await admin.json('PUT', `${url}/class`, { classId: null }); // ohne die Standardstufe aus boardClasses()
    for (const role of ['editor', 'viewer', 'commenter']) await owner.json('POST', `${url}/members`, { email: `${role}@example.org`, role, notify: false });
    const ops = async (...list) => owner.json('POST', `${url}/ops`, { clientId: (await pollClient(owner, url)).client, ops: list });
    await ops({ op: 'upsert', el: { id: 'kf', type: 'frame', x: 3000, y: 0, w: 800, h: 500, title: SECRET.concealed, concealed: true, z: 4 } }, { op: 'upsert', el: { id: 'kv', type: 'sticky', x: 3050, y: 50, w: 100, h: 100, text: SECRET.concealed, z: 5 } });
    await ops({ op: 'privateMode', action: 'start', active: true });
    await ops({ op: 'upsert', el: { id: 'kp', type: 'sticky', x: 0, y: 300, w: 100, h: 100, text: SECRET.priv, z: 6 } });
    const foreign = await ownBoard(stranger, 'Fremd', [{ id: 'fremd1', type: 'sticky', x: 0, y: 0, w: 100, h: 100, text: SECRET.template, z: 1 }]);

    const all = ['k1', 'k2', 'k3', 'kf', 'kv', 'kp', 'fremd1'];
    const preview = (p, ids = all, action = 'summary', at = url) => ask(p, 'POST', `${at}/ai/preview`, { action, ids });
    const run = async (p, ids = all) => {
      const s = JSON.parse((await preview(p, ids)).text);
      return ask(p, 'POST', `${url}/ai/run`, { action: 'summary', ids, stand: s.stand, service: s.service });
    };
    const draw = (p) => ask(p, 'POST', `${url}/ai/diagram`, { kind: 'flow', text: 'Ein Ablauf', service: service() });

    // Ab Werk aus, und nur die Administration schaltet ein
    for (const c of [preview, draw]) check((await c(owner)).text.includes('"ai_off"'), 'KI: ab Werk nicht aus');
    check((await owner.json('GET', url)).features.ai === false, 'KI: ab Werk angeboten');
    for (const p of [owner, editor, stranger, guest, anon]) {
      check([401, 403].includes((await save(p, setup)).status), `KI: ${p.name} ändert die Einstellungen`);
      check([401, 403].includes((await ask(p, 'POST', '/api/admin/ai/test')).status), `KI: ${p.name} testet die Verbindung`);
    }
    for (const over of [{ kind: 'andere' }, { baseUrl: 'ftp://ki.test' }, { internal: false }, { model: '' }, { model: 'a b' }, { baseUrl: '' }]) check((await save(admin, { ...setup, ...over })).status === 400, `KI: Einstellung angenommen ${JSON.stringify(over)}`);
    check((await save(admin, setup)).status === 200, 'KI: Einschalten scheitert');
    check((await save(admin, { baseUrl: 'https://boese.example.org/v1' })).status === 400, 'KI: Schlüssel gilt auch für eine andere Adresse');
    const stored = (await db.query(`SELECT value::text AS v FROM settings WHERE key = 'ai'`)).rows[0].v;
    check(!stored.includes(KEY), 'KI: Schlüssel im Klartext in der Datenbank');
    const shown = JSON.parse((await ask(admin, 'GET', '/api/admin/settings')).text).ai;
    check(shown.hasKey === true && shown.aiKey === '', 'KI: Schlüssel geht an die Oberfläche');
    check(JSON.parse((await ask(admin, 'POST', '/api/admin/ai/test')).text).ok === true, 'KI: Verbindungstest scheitert');

    // Wer darf: Bearbeiten mit Konto
    check((await editor.json('GET', url)).features.ai === true && (await viewer.json('GET', url)).features.ai === false, 'KI: falsch angeboten');
    const before = fake.seen.length;
    for (const p of [viewer, commenter, stranger, guest, anon]) {
      for (const c of [preview, draw]) check([401, 403, 404].includes((await c(p)).status), `KI: ${p.name} kommt durch`);
      check([401, 403, 404].includes((await ask(p, 'POST', `${url}/ai/run`, { action: 'summary', ids: ['k1'], stand: 'x', service: service() })).status), `KI: ${p.name} lässt zusammenfassen`);
    }
    check((await ask(editor, 'POST', `${url}/ai/run`, { action: 'summary', ids: ['k1'], stand: 'x', service: service() })).status === 409, 'KI: sendet, was niemand gesehen hat');
    check(fake.seen.length === before, 'KI: eine abgelehnte Anfrage hat den Dienst erreicht');

    // Fremdes, Verborgenes und Privates bleibt hier, auch bei der Person, die es sehen darf
    for (const p of [editor, owner]) {
      const s = JSON.parse((await preview(p)).text);
      check(JSON.stringify(s.texts) === '["Erste","Zweite","Aufgabe"]', `KI: ${p.name} sendet ${JSON.stringify(s.texts)}`);
      check((await run(p)).status === 200, `KI: ${p.name} bekommt kein Ergebnis`);
    }
    for (const x of ['kf', 'kv', 'kp', 'fremd1', 'gibtsnicht']) {
      const r = await preview(owner, [x]);
      check(r.status === 400 && r.text === (await preview(owner, ['gibtsnicht'])).text, `KI: Antwort verrät ${x}`);
    }
    check([403, 404].includes((await preview(owner, ['fremd1'], 'summary', foreign.url)).status), 'KI: fremdes Board');
    check((await draw(editor)).status === 200, 'KI: Diagramm scheitert');
    const out = fake.seen.map((x) => x.raw).join();
    check(!leaks(out).length && !/MARKE|"k1"|editor|owner|example\.org/.test(out) && !out.includes(id), 'KI: Privates, Namen oder Kennungen beim Dienst');

    // Schalter des Besitzers, Kopiersperre, Stufe, Archiv, Inkognito
    const closed = async (what, code) => {
      for (const c of [preview, draw]) {
        const r = await c(editor);
        check(r.status === 403 && (!code || r.text.includes(`"${code}"`)), `KI: ${what} → ${r.status} ${r.text.slice(0, 100)}`);
      }
      check((await editor.json('GET', url)).features.ai === false || code === 'archived', `KI: ${what}, trotzdem angeboten`);
    };
    check((await owner.call('PATCH', url, { aiOff: 'ja' })).status === 400, 'KI: Schalter nimmt Unsinn an');
    await owner.json('PATCH', url, { aiOff: true });
    await closed('Schalter des Besitzers', 'ai_off');
    const twin = await owner.json('POST', `${url}/duplicate`);
    check((await owner.json('GET', `/api/boards/${twin.id}`)).features.ai === false, 'KI: Kopie verliert den Schalter');
    await owner.json('PATCH', url, { aiOff: false });
    await owner.json('PATCH', url, { copyPolicy: 'owner' });
    await closed('Kopiersperre');
    check((await run(owner)).status === 200, 'KI: Besitzer trotz Kopierrecht gesperrt');
    await owner.json('PATCH', url, { copyPolicy: 'all' });
    level = (await admin.json('POST', '/api/admin/board-classes', { name: 'Ohne KI', color: '#e03131', noAi: true })).id;
    await admin.json('PUT', `${url}/class`, { classId: level });
    await closed('Stufe', 'class_limit');
    check((await preview(owner)).status === 403 && (await preview(admin)).status === 403, 'KI: Stufe gilt nicht für Besitzer und Administration');
    await admin.json('PUT', `${url}/class`, { classId: null });
    await owner.json('POST', `${url}/archive`, {});
    await closed('Archiv', 'archived');
    await owner.json('DELETE', `${url}/archive`);
    const quiet = await ownBoard(owner, 'KI inkognito', [{ id: 'q1', type: 'sticky', x: 0, y: 0, w: 100, h: 100, text: 'Still', z: 1 }]); // eigenes Board: Neben dem privaten Modus gibt es den Inkognito-Modus nicht
    check((await preview(owner, ['q1'], 'summary', quiet.url)).status === 200, 'KI: Gegenprobe vor dem Inkognito-Modus');
    await owner.json('POST', `${quiet.url}/ops`, { clientId: (await pollClient(owner, quiet.url)).client, ops: [{ op: 'incognito', active: true }] });
    for (const c of ['preview', 'run', 'diagram']) {
      const r = await ask(owner, 'POST', `${quiet.url}/ai/${c}`, { action: 'summary', ids: ['q1'], kind: 'flow', text: 'x', service: service() });
      check(r.status === 403 && r.text.includes('"incognito"'), `KI: ${c} im Inkognito-Modus → ${r.status}`);
    }
    check((await run(editor)).status === 200, 'KI: Gegenprobe nach den Sperren');

    // Entzug, während der Dienst arbeitet: Die Antwort kommt nicht mehr an
    const during = async (what, change, back) => {
      fake.answer = async () => {
        await change();
        return { themes: [{ title: 'MARKE-KI-ERGEBNIS', points: [] }], steps: [], code: 'flowchart TD\n  A[MARKE-KI-ERGEBNIS]' };
      };
      const r = await run(editor);
      check(r.status >= 400 && r.status < 500 && !r.text.includes('ERGEBNIS'), `KI: ${what} während der Anfrage → ${r.status}`);
      fake.answer = null;
      await back();
    };
    const member = `${url}/members/${people.ids.editor}`;
    await during('Rolle gesenkt', () => owner.json('PATCH', member, { role: 'viewer' }), () => owner.json('PATCH', member, { role: 'editor' }));
    await during('entfernt', () => owner.json('DELETE', member), () => owner.json('POST', `${url}/members`, { email: 'editor@example.org', role: 'editor', notify: false }));
    await during('abgeschaltet', () => owner.json('PATCH', url, { aiOff: true }), () => owner.json('PATCH', url, { aiOff: false }));
    await during('eingestuft', () => admin.json('PUT', `${url}/class`, { classId: level }), () => admin.json('PUT', `${url}/class`, { classId: null }));
    await during('Modell gewechselt', () => admin.json('PUT', '/api/admin/settings', { ai: { model: 'probe-2' } }), () => admin.json('PUT', '/api/admin/settings', { ai: { model: 'probe-1' } }));
    // Ein verborgener Bereich legt sich darüber: Es zählt die Lage, nicht die Notiz selbst
    await during('verborgen', () => ops({ op: 'upsert', el: { id: 'zu', type: 'frame', x: -50, y: -50, w: 700, h: 300, title: 'Zu', concealed: true, z: 9 } }), () => ops({ op: 'delete', id: 'zu' }));
    await during('Funktion abgeschaltet', () => admin.json('PUT', '/api/admin/settings', { ai: { enabled: false } }), () => admin.json('PUT', '/api/admin/settings', { ai: { enabled: true } }));
    check((await run(editor)).status === 200, 'KI: Gegenprobe nach dem Entzug');

    // Bricht die Person ab, endet auch der Abruf beim Dienst
    const s = JSON.parse((await preview(editor)).text), stop = new AbortController();
    const ended = new Promise((resolve) => {
      fake.answer = (_a, res) => {
        res.on('close', () => resolve(true));
        stop.abort();
        return true;
      };
    });
    await fetch(`${BASE}${url}/ai/run`, { method: 'POST', signal: stop.signal, headers: { 'X-Vibeboard': '1', 'Content-Type': 'application/json', Cookie: editor.cookie }, body: JSON.stringify({ action: 'summary', ids: all, stand: s.stand, service: s.service }) }).catch(() => {});
    check(await Promise.race([ended, new Promise((r) => setTimeout(r, 4000, false))]), 'KI: Abbruch der Person erreicht den Dienst nicht');
    fake.answer = null;

    // Falscher Schlüssel: Die Antwort des Dienstes wiederholt ihn und den Inhalt, vibeboard nicht
    fake.key = 'anderer';
    const refused = await run(owner);
    check(refused.status === 424 && refused.text.includes('"ai_refused"') && !/Erste|Falscher/.test(refused.text), `KI: Fehlertext des Dienstes weitergegeben → ${refused.status}`);
    const audit = await admin.call('GET', '/api/admin/audit');
    check(audit.status === 200 && !/MARKE-KI-4f1b|Erste|probe-1|ki\.test/.test(audit.text), 'KI: Inhalte oder Zugang im Protokoll');
    check(!seen.some((t) => t.includes(KEY)), 'KI: Schlüssel in einer Antwort');
  } finally {
    await admin.json('PUT', '/api/admin/settings', { ai: { enabled: false, clearKey: true } });
    if (level) await admin.call('DELETE', `/api/admin/board-classes/${level}`);
    await fake.close();
  }
}

async function boardSecurity(people, ids) {
  const { admin, owner, editor, viewer, stranger } = people;
  const { id, url } = await ownBoard(owner, 'Sicherheit', [{ id: 'z1', type: 'sticky', x: 0, y: 0, w: 100, h: 100, text: 'offen', z: 1 }]);
  await owner.json('POST', `${url}/members`, { email: 'editor@example.org', role: 'editor', notify: false });
  await owner.json('POST', `${url}/members`, { email: 'viewer@example.org', role: 'viewer', notify: false });

  // Welche Tickets auf ein Board kommen, bestimmt nur die Administration, auch auf eigenen Boards
  const link = { connectionId: ids.tracker, query: 'project = GEHEIM', project: 'GEHEIM' };
  for (const p of [owner, editor]) {
    check((await p.call('PUT', `${url}/tracker`, link)).status === 403, `Tickets: ${p.name} verbindet ein Board`);
    const t = await p.json('GET', `${url}/tracker`);
    check(t.canLink === false && !t.connections.length && !t.link, `Tickets: ${p.name} sieht Verbindungen`);
  }
  await admin.json('PUT', `${url}/tracker`, link);
  const shown = await editor.json('GET', `${url}/tracker`);
  check(shown.link?.approved && !JSON.stringify(shown).includes('GEHEIM'), 'Tickets: Bearbeiten sieht Abfrage oder Projekt');
  const linkOf = async () => (await admin.json('GET', '/api/admin/trackers')).links.find((l) => l.boardId === id);
  check((await linkOf())?.query === link.query, 'Tickets: Gegenprobe, Administration verbindet');
  check((await editor.call('PUT', `${url}/tracker`, { ...link, query: 'project = ALLES' })).status === 403 && (await linkOf()).query === link.query, 'Tickets: Abfrage geändert');
  // Verknüpfungen aus älteren Versionen ruhen bis zur Freigabe
  await require('../lib/db').query('UPDATE board_trackers SET approved = false WHERE board_id = $1', [id]);
  check((await editor.call('POST', `${url}/tracker/sync`)).status === 403, 'Tickets: ruhende Verknüpfung gleicht ab');
  check((await editor.call('POST', `/api/admin/tracker-links/${id}/approve`)).status === 403 && !(await linkOf()).approved, 'Tickets: Freigabe ohne Administration');
  await admin.json('POST', `/api/admin/tracker-links/${id}/approve`);
  check((await editor.call('POST', `${url}/tracker/sync`)).status === 424, 'Tickets: Gegenprobe, freigegeben erreicht der Abgleich den Dienst');
  check((await editor.call('DELETE', `${url}/tracker`)).status === 200, 'Tickets: Bearbeiten löst die Verbindung nicht');

  const oc = await pollClient(owner, url), ec = await pollClient(editor, url), vc = await pollClient(viewer, url);
  const ops = (p, c, list) => p.json('POST', `${url}/ops`, { clientId: c.client, ops: list });

  // Private Beiträge: Eine Version bringt sie nicht über den Umweg des Wiederherstellens ans Licht
  await ops(owner, oc, [{ op: 'privateMode', active: true, anonymous: false }]);
  await ops(owner, oc, [{ op: 'upsert', el: { id: 'zp', type: 'sticky', x: 300, y: 0, w: 100, h: 100, text: 'Entwurf', z: 2 } }]);
  const before = (await pollClient(owner, url)).hello.seq;
  await ops(owner, oc, [{ op: 'ttext', id: 'zp', field: 'text', ops: [{ p: 7, i: ' heikler Zwischentext' }], base: before, opId: 'sicher1' }]);
  await ops(owner, oc, [{ op: 'ttext', id: 'zp', field: 'text', ops: [{ p: 7, d: 21 }], base: before + 1, opId: 'sicher2' }]);
  const vid = (await editor.json('POST', `${url}/versions`, { label: 'mit Privatem' })).id;
  await ops(owner, oc, [{ op: 'privateMode', active: false }]);
  await ops(editor, ec, [{ op: 'tsync', id: 'zp', field: 'text', base: before }]);
  const seen = await ec.next();
  check(seen.includes('Entwurf') && !seen.includes('heikler'), 'Aufdecken: Zwischentext lesbar');
  // Ein Paket, das Verborgenes ändert, ersetzt und aufdeckt: Beide Transporte bringen nur den Endstand
  const zone = (concealed) => ({ op: 'upsert', el: { id: 'zv', type: 'frame', x: 5000, y: 0, w: 900, h: 600, title: 'Bereich', z: 0, concealed } });
  const note = (text) => ({ op: 'upsert', el: { id: 'zn', type: 'sticky', x: 5100, y: 100, w: 100, h: 100, text, z: 4 } }), table = (cell) => ({ op: 'tpatch', id: 'zt', cells: [[0, 0, cell]] });
  await ops(owner, oc, [zone(true), note('Anfang'), { op: 'upsert', el: { id: 'zt', type: 'table', x: 5300, y: 100, w: 200, h: 100, rows: 1, cols: 1, cells: [['Anfang']], z: 5 } }]);
  const stream = await fetch(`${BASE}${url}/events?client=zwischenstand1&fields=2`, { headers: { Cookie: editor.cookie } }), reader = stream.body.getReader(), polled = await pollClient(viewer, url);
  const base = (await pollClient(owner, url)).hello.seq;
  await ops(owner, oc, [{ op: 'ttext', id: 'zn', field: 'text', ops: [{ p: 0, i: 'heikel ' }], base, opId: 'zwischen1' }, table('heikel'), note('fertig'), table('fertig'), zone(false)]);
  let streamed = '';
  for (const end = setTimeout(() => reader.cancel(), 5000); ;) {
    const { done, value } = await reader.read();
    streamed += value ? Buffer.from(value).toString() : '';
    if (done || (streamed.includes('"zt"') && (streamed.match(/fertig/g) || []).length > 1)) {
      clearTimeout(end);
      break;
    }
  }
  reader.cancel().catch(() => {});
  let waited = '';
  for (let i = 0; i < 5 && (waited.match(/fertig/g) || []).length < 2; i++) waited += await polled.next();
  for (const [how, got] of [['live', streamed], ['Rückfall', waited]]) check((got.match(/fertig/g) || []).length > 1 && !got.includes('heikel'), `Zwischenstand, ${how}: ${got.slice(-600)}`);
  const restore = await editor.call('POST', `${url}/versions/${vid}/restore`, {});
  check(restore.status === 403, `Version mit fremden privaten Beiträgen wiederhergestellt → ${restore.status}`);

  // Abstimmen: Mehrere Stimmen einer Anfrage gehen als ein Stand an alle
  await ops(owner, oc, [{ op: 'voting', voting: { active: true, votesPerUser: 5, startedAt: Date.now() } }]);
  await vc.next();
  const many = Array.from({ length: 5000 }, (_, i) => ({ op: 'vote', elId: 'z1', delta: i % 2 ? -1 : 1 }));
  check((await viewer.call('POST', `${url}/ops`, { clientId: vc.client, ops: many })).status === 200, 'Abstimmen: Anfrage abgelehnt');
  check(((await vc.next()).match(/"op":"voting"/g) || []).length === 1, 'Abstimmen: jede Stimme einzeln verteilt');
  // Solange sie läuft, erfährt niemand fremde Stimmen
  await viewer.json('POST', `${url}/ops`, { clientId: vc.client, ops: [{ op: 'vote', elId: 'z1', delta: 1 }] });
  const running = (await pollClient(editor, url)).hello.board.session.voting;
  check(running.active && !Object.keys(running.votes).length && !JSON.stringify(running).includes('"done"'), 'Abstimmen: fremde Stimmen vor dem Ende lesbar');
  check((await pollClient(viewer, url)).hello.board.session.voting.votes.z1, 'Abstimmen: Gegenprobe, eigene Stimme fehlt');
  await ops(owner, oc, [{ op: 'voting', voting: { ...running, active: false } }]);
  const closed = (await pollClient(editor, url)).hello.board.session.voting;
  check(JSON.stringify(closed.votes) === '{"z1":{"x1":1}}', `Abstimmen: Ergebnis nennt Personen → ${JSON.stringify(closed.votes)}`);

  // Inkognito-Modus: Anwesenheit, Zeiger und Urheberschaft verlassen den Server nicht, Namentliches ist gesperrt
  await ops(owner, oc, [{ op: 'incognito', active: true }]);
  const quiet = await pollClient(editor, url);
  check(quiet.hello.board.session.incognito?.active && !quiet.hello.peers.length, 'Inkognito: Anwesende in der Begrüßung');
  const watch = await pollClient(viewer, url);
  await ops(editor, quiet, [{ op: 'upsert', el: { id: 'zi', type: 'sticky', x: 900, y: 0, w: 100, h: 100, text: 'geheim von wem', author: 'editor', z: 3 } }]);
  await editor.call('POST', `${url}/signal`, { clientId: quiet.client, kind: 'cursor', data: { x: 1, y: 1 } });
  await pollClient(editor, url); // kommt dazu
  const heard = await watch.next();
  check(quiet.hello.me.clientId !== quiet.client && heard.includes('geheim von wem') && !heard.includes(quiet.client) && !heard.includes(quiet.hello.me.clientId) && !/"userId"|"editor"/.test(heard) && !/"type":"(join|signal|leave)"/.test(heard), `Inkognito: Spur der Person in der Verteilung → ${heard.slice(0, 300)}`);
  const log = await owner.json('GET', `${url}/activity`);
  const entry = log.items.find((e) => e.elementId === 'zi');
  check(entry && !entry.userId && entry.user === 'Anonym', `Inkognito: Aktivität nennt die Person → ${JSON.stringify(entry || log).slice(0, 200)}`);
  for (const [method, path, body] of [['POST', '/chat', { text: 'hallo' }], ['POST', '/versions', { label: 'x' }], ['POST', '/summary', { lines: ['x'] }], ['POST', '/reviews', {}]]) {
    const r = await owner.call(method, url + path, body);
    check(r.status === 403 && r.text.includes('"incognito"'), `Inkognito: ${method} ${path} → ${r.status} ${r.text}`);
  }
  const noted = await editor.json('POST', `${url}/ops`, { clientId: quiet.client, ops: [{ op: 'comment', action: 'add', id: 'zk', x: 0, y: 0, text: 'mit Namen' }] });
  check(noted.error && noted.heldComments?.[0] === 'zk' && !(await pollClient(owner, url)).hello.board.elements.zk, 'Inkognito: Kommentar mit Namen angenommen');
  await ops(owner, oc, [{ op: 'incognito', active: false }]);
  check((await pollClient(editor, url)).hello.board.elements.zi.anon === true && !(await pollClient(editor, url)).hello.board.elements.zi.author, 'Inkognito: Danach steht der Name am Element');
  check((await owner.call('POST', `${url}/chat`, { text: 'hallo' })).status < 300, 'Inkognito: Gegenprobe, Chat geht danach nicht');

  // Zusammenfassung verschicken: nicht mit bloßem Bearbeiten-Link
  await owner.json('PATCH', url, { linkAccess: 'edit' });
  const sc = await pollClient(stranger, url);
  await ops(stranger, sc, [{ op: 'moderation', active: true }]);
  check((await stranger.call('POST', `${url}/summary`, { lines: ['x'] })).status === 403, 'Zusammenfassung: über Link verschickt');
  check((await owner.call('POST', `${url}/summary`, { lines: ['x'] })).status === 200, 'Zusammenfassung: Gegenprobe');

  // Größe: kleine Routen nehmen keine großen Anfragen an, auch keine angekündigten
  const big = 'x'.repeat(2 * 1024 * 1024);
  check([0, 413].includes((await owner.call('POST', '/api/teams', { name: big })).status), 'Große Anfrage an eine kleine Route');
  check([0, 413].includes((await editor.call('POST', `${url}/signal`, { clientId: ec.client, kind: 'chat', data: { text: big } })).status), 'Großes Signal');
  check((await stranger.call('POST', `/api/boards/${ids.id}/ops`, { clientId: 'niemand00000001', ops: [] })).status === 409, 'Operationen ohne Verbindung');
  check((await owner.json('GET', '/api/info')).addresses.length === 0, 'Interne Netzadressen für alle Konten');

  // Zwischenspeicher: Der Browser fragt jedes Mal nach
  const r = await fetch(`${BASE}/api/boards/${ids.id}/files/${ids.fid}`, { headers: { Cookie: owner.cookie } });
  const etag = r.headers.get('etag');
  const get = (who) => fetch(`${BASE}/api/boards/${ids.id}/files/${ids.fid}`, { headers: { Cookie: who.cookie, 'If-None-Match': etag } });
  check(r.headers.get('cache-control') === 'private, no-cache' && !!etag && (await get(owner)).status === 304, 'Datei: Zwischenspeicher ohne Nachfrage');
  check([403, 404].includes((await get(stranger)).status), 'Datei: Nachfrage ohne Rechte bestätigt');
}

// Inkognito-Modus: Kein Weg zeigt, wer dazukam, und namenlos nachreichen kann nur, wer dabei war
async function incognito(people, ids, list) {
  const { admin, owner, editor, viewer } = people;
  const { id, url } = await ownBoard(owner, 'Inkognito', [{ id: 'n1', type: 'sticky', x: 300, y: 0, w: 100, h: 100, text: 'von vorher', z: 1 }]);
  for (const role of ['editor', 'viewer']) await owner.json('POST', `${url}/members`, { email: `${role}@example.org`, role, notify: false });
  await owner.json('PATCH', url, { linkAccess: 'view' });
  const { token } = await owner.json('POST', `${url}/guest-links`, { role: 'viewer', days: 7 });
  const marks = [`MARKE-GAST-${Math.random().toString(36).slice(2, 8)}`, `MARKE-BESUCH-${Math.random().toString(36).slice(2, 8)}`];
  const arrive = async (n) => {
    const guest = new Person('inkognitogast');
    await guest.json('POST', '/api/guest/join', { token, name: marks[0] + n, consent: true });
    await admin.json('POST', '/api/admin/users', { name: marks[1] + n, email: `besuch${n}@example.org`, password: PASSWORD, role: 'user' });
    const visitor = await login(new Person('besuch'), `besuch${n}@example.org`);
    for (const p of [guest, visitor]) await pollClient(p, url);
    await new Promise((r) => setTimeout(r, 200)); // Der Besuch wird nach der Antwort vermerkt
  };
  const reads = list.filter((r) => r.method === 'GET' && /^\/api\/boards\/:id(\/|$)/.test(r.pattern));
  const sub = (r) => r.pattern.slice('/api/boards/:id'.length);
  const everything = async () => {
    const out = {};
    for (const r of reads.filter((x) => !['/poll', '/thumb'].includes(sub(x)))) out[r.key] = (await owner.call('GET', fill(r, { ...ids, id }))).text;
    for (const path of ['/api/boards', '/api/teams', '/api/tasks', '/api/notifications', '/api/search?q=MARKE', '/api/trash', '/api/folders']) out[path] = (await owner.call('GET', path)).text;
    return out;
  };
  const oc = await pollClient(owner, url), ec = await pollClient(editor, url), stale = await pollClient(editor, url, true);
  const ops = (p, c, list, more = {}) => p.call('POST', `${url}/ops`, { clientId: c.client, ops: list, ...more });
  const note = (nid) => ({ op: 'upsert', el: { id: nid, type: 'sticky', x: 0, y: 0, w: 100, h: 100, text: nid, z: 1 } });

  // Ein Fenster von vor dem Update erkennt die eigene Präsentation nur an seiner eigenen Kennung, alle anderen an der des Servers
  const shown = JSON.parse((await ops(editor, stale, [{ op: 'presentation', action: 'start', slide: { x: 0, y: 0, w: 100, h: 100, i: 0, n: 1 } }])).text);
  const seen = `${await stale.next()}${JSON.stringify(shown)}`;
  check(seen.includes(`"clientId":"${stale.client}"`), `Altes Fenster: erkennt die eigene Präsentation nicht → ${seen.slice(0, 300)}`);
  const theirs = (await pollClient(owner, url)).hello.board.session.presentation;
  check(theirs?.clientId === stale.hello.me.clientId, `Altes Fenster: eigene Kennung geht an andere → ${JSON.stringify(theirs)}`);
  await ops(editor, stale, [{ op: 'presentation', action: 'stop' }]);

  await arrive(1);
  const before = JSON.stringify(await everything());
  check(marks.every((m) => before.includes(m + 1)), 'Inkognito: Gegenprobe, Dazugekommene stehen nirgends');
  await ops(owner, oc, [{ op: 'incognito', active: true }]);
  for (const r of reads) {
    if (sub(r) === '/poll') continue;
    const s = await owner.call('GET', fill(r, { ...ids, id }));
    const blocked = s.status === 403 && s.text.includes('"code":"incognito"');
    check(blocked !== INCOGNITO_READABLE.has(sub(r)), `Inkognito: ${r.key} ist ${blocked ? 'gesperrt' : 'lesbar'} → ${s.status}. Im Test und in INCOGNITO_READS bewusst einordnen.`);
  }
  await oc.next();
  await arrive(2);
  await ops(editor, ec, [note('waehrend')]); // damit sicher etwas zu holen ist
  const during = { ...(await everything()), Live: await oc.next() };
  for (const [name, text] of Object.entries(during)) check(!marks.some((m) => text.includes(m + 2)), `Inkognito: Dazugekommene stehen in ${name}`);
  const listed = JSON.parse(during['/api/boards']);
  check([...listed.owned, ...listed.shared].find((b) => b.id === id)?.online === null, 'Inkognito: Übersicht zählt Anwesende');
  check(during.Live.includes('waehrend'), 'Inkognito: Gegenprobe, Live-Stream');

  // Verbindungskennungen gehören der Person: Eine fremde lässt sich weder abfragen noch benutzen noch besetzen
  const same = await viewer.call('GET', `${url}/events?client=${ec.client}&transport=poll`);
  check(same.status === 200 && JSON.parse(same.text).messages[0].me.clientId !== ec.hello.me.clientId, `Kennung: Benutzung verrät die andere Verbindung → ${same.status}`);
  const free = `frei${Math.random().toString(36).slice(2, 14)}`;
  const guessed = await viewer.call('GET', `${url}/events?client=${free}&transport=poll`), later = await editor.call('GET', `${url}/events?client=${free}&transport=poll`);
  check(guessed.status === 200 && later.status === 200, 'Kennung: lässt sich für andere besetzen');
  for (const taken of [ec.hello.me.clientId, 'gibtesnicht0001']) {
    const s = await viewer.call('POST', `${url}/ops`, { clientId: taken, ops: [] });
    check(s.status === 409 && s.text === (await viewer.call('POST', `${url}/ops`, { clientId: 'gibtesnicht0002', ops: [] })).text, 'Kennung: vergebene und freie unterscheiden sich');
  }

  const told = [await ops(editor, stale, [note('alt1')]), await ops(editor, stale, [note('alt2')])].map((s) => JSON.parse(s.text).error || '');
  check(/veraltet|out of date/.test(told[0]) && !told[1], `Altes Fenster: Hinweis im Modus → ${told}`);

  // Nachreichen ohne Namen
  await ec.next();
  await ops(owner, oc, [{ op: 'incognito', active: false }]);
  const me = ((await ec.next()).match(/"on":false[^[]*"me":"([^"]+)"/) || [])[1];
  check(me && me !== ec.hello.me.clientId, `Inkognito: Kennung danach unverändert → ${me}`);
  check((await ops(editor, stale, [note('alt3'), { op: 'comment', action: 'add', id: 'altk', x: 0, y: 0, text: 'mit Namen' }])).status === 200, 'Altes Fenster: kurz nach dem Ende abgelehnt');
  const flagged = { incognito: true };
  check((await ops(editor, ec, [note('nachzug')], flagged)).status === 200, 'Inkognito: Nachzügler abgelehnt');
  const wipe = await ops(editor, ec, [{ op: 'delete', id: 'n1' }, { op: 'rename', name: 'Namenlos' }], flagged);
  check(wipe.status === 409 && JSON.stringify(JSON.parse(wipe.text).ids) === '["n1"]', `Inkognito: Nachzügler löscht Fremdes ohne Namen → ${wipe.text.slice(0, 120)}`);
  const renamed = await ops(editor, ec, [{ op: 'rename', name: 'Namenlos' }], flagged);
  check(renamed.text.includes('"incognitoLate"'), `Inkognito: Nachzügler benennt das Board um → ${renamed.text.slice(0, 120)}`);
  check((await ops(editor, ec, [note('normal')])).status === 200, 'Inkognito: Gegenprobe, normale Änderung');
  const over = (s, what) => check(s.status === 409 && s.text.includes('"code":"incognito_over"'), `Inkognito: ${what} → ${s.status} ${s.text.slice(0, 120)}`);
  over(await ops(editor, ec, [note('spaet1')], flagged), 'nach der ersten Anfrage ohne Kennzeichen weiter namenlos');
  over(await ops(editor, await pollClient(editor, url), [note('spaet2')], flagged), 'neue Verbindung schreibt namenlos');
  const els = (await pollClient(owner, url)).hello.board.elements;
  check(els.nachzug?.anon && els.normal && !els.normal.anon && els.n1 && !els.spaet1 && !els.spaet2 && els.alt1?.anon && els.alt3?.anon && els.altk, `Inkognito: Stand danach → ${Object.keys(els)}`);
  check((await editor.call('GET', `${url}/people`)).status === 200, 'Inkognito: people bleibt danach gesperrt');
}

// Aktivitäten: Lösung und fremde Antworten bleiben bis zum Auflösen auf dem Server, für jede Rolle und auf jedem Weg
async function activities(people) {
  const { owner, editor, commenter, viewer, stranger, anon } = people;
  const { url } = await ownBoard(owner, 'Aktivitäten');
  for (const role of ['editor', 'commenter', 'viewer']) await owner.json('POST', `${url}/members`, { email: `${role}@example.org`, role, notify: false });
  const { token } = await owner.json('POST', `${url}/guest-links`, { role: 'viewer', days: 7 });
  const guest = new Person('gast-aktivitaet');
  await guest.json('POST', '/api/guest/join', { token, name: 'Gast', consent: true });
  const all = { owner, editor, commenter, viewer, guest }, c = {};
  for (const [n, p] of Object.entries(all)) c[n] = await pollClient(p, url);
  const op = (n, ...ops) => all[n].call('POST', `${url}/ops`, { clientId: c[n].client, ops });
  const live = async (n) => (await pollClient(all[n], url)).hello.board.session.poll;
  const QUIZ = { op: 'poll', action: 'start', kind: 'quiz', question: 'Wie viele?', options: ['Eins', 'Zwei', 'Drei'], correct: 1 };

  // Starten: nur wer steuern darf
  for (const n of ['commenter', 'viewer', 'guest']) check((await op(n, QUIZ)).status === 403 && !(await live('owner')), `Aktivität: ${n} startet`);
  const answers = [(await op('owner', QUIZ)).text];
  check((await live('viewer'))?.kind === 'quiz', 'Aktivität: Gegenprobe, Besitzer startet');
  // Abstimmen dürfen alle
  const values = { owner: '0', editor: '1', commenter: '1', viewer: '2', guest: '1' };
  for (const [n, value] of Object.entries(values)) answers.push((await op(n, { op: 'pollVote', value })).text);
  check((await stranger.call('POST', `${url}/ops`, { clientId: c.owner.client, ops: [{ op: 'pollVote', value: '0' }] })).status >= 400, 'Aktivität: Fremde stimmen ab');
  await owner.json('POST', `${url}/versions`, { label: 'während des Quiz' });
  for (const [n, p] of Object.entries(all)) {
    const poll = await live(n);
    check(poll.mine === values[n] && poll.participants === 5 && poll.results === null, `Aktivität: ${n} sieht nicht genau die eigene Antwort: ${JSON.stringify(poll)}`);
    answers.push(JSON.stringify(poll), await c[n].next());
    for (const path of ['', '/polls', '/versions', '/activity']) answers.push((await p.call('GET', url + path)).text);
  }
  check(answers.join().includes('Wie viele?') && !/"correct"|"votes":\{"/.test(answers.join()), 'Aktivität: Lösung oder Stimmen vor dem Auflösen lesbar');
  // Kopie des Boards: ohne laufendes Quiz
  const copy = await owner.json('POST', `${url}/duplicate`, {});
  check(!(await pollClient(owner, `/api/boards/${copy.id}`)).hello.board.session.poll, 'Aktivität: Kopie nimmt das Quiz mit');
  // Auflösen
  check((await op('viewer', { op: 'poll', action: 'close' })).status === 403 && !(await live('owner')).closed, 'Aktivität: Betrachter löst auf');
  await op('editor', { op: 'poll', action: 'close' });
  const done = await live('guest');
  check(done.correct === 1 && done.results.counts['1'] === 3 && done.mine === null && !('votes' in done), 'Aktivität: Ergebnis nach dem Auflösen');

  // Wortwolke: fremde Begriffe erst mit dem Ergebnis, ohne Bezug zur Person
  const word = `Wort${Math.random().toString(36).slice(2, 10)}`;
  await op('owner', { op: 'poll', action: 'start', kind: 'words', question: 'Begriffe', perPerson: 2 });
  await op('viewer', { op: 'pollVote', value: [word] });
  const early = [];
  for (const [n, p] of Object.entries(all)) if (n !== 'viewer') early.push(JSON.stringify((await pollClient(p, url)).hello), await c[n].next(), (await p.call('GET', `${url}/polls`)).text);
  check(!early.join().includes(word), 'Aktivität: fremder Begriff vor dem Auflösen lesbar');
  check((await live('viewer')).mine?.[0] === word, 'Aktivität: Gegenprobe, eigener Begriff');
  await op('owner', { op: 'poll', action: 'close' });
  check((await live('commenter')).results.words[0].w === word, 'Aktivität: Begriff fehlt im Ergebnis');
  let history = [];
  for (let i = 0; i < 20 && history.length < 2; i++) {
    history = (await guest.json('GET', `${url}/polls`)).polls;
    await new Promise((r) => setTimeout(r, 100));
  }
  check(history.length === 2 && history[0].results.correct === 1 && !JSON.stringify(history).includes(`"${people.ids.viewer}"`), `Aktivität: Verlauf ${JSON.stringify(history)}`);
  for (const p of [stranger, anon]) check([401, 403, 404].includes((await p.call('GET', `${url}/polls`)).status), `Aktivität: ${p.name} liest den Verlauf`);
}

// Übernahme fremder Konten: alte Links, unbestätigte Konten, offene Sitzungen, übergroße Anfragen
async function accountSecurity(admin, scimToken) {
  const auth = require('../lib/auth');
  const db = require('../lib/db');
  const add = async (n, verified) => (await db.one(`INSERT INTO users (username, email, display_name, password_hash, role, status, color, email_verified_at) VALUES ($1, $2, $1, $3, 'user', 'active', '#4262ff', $4) RETURNING *`,
    [n, `${n}@example.org`, await auth.hashPassword(PASSWORD), verified ? new Date() : null]));
  const user = (id) => db.one('SELECT * FROM users WHERE id = $1', [id]);
  const open = async (id) => (await db.query('SELECT purpose FROM tokens WHERE user_id = $1', [id])).rows.length;
  const tryLogin = (n, password = PASSWORD) => new Person(n).call('POST', '/api/auth/login', { login: `${n}@example.org`, password });
  const scim = (method, url, body) => fetch(`${BASE}/scim/v2${url}`, { method, headers: { Authorization: `Bearer ${scimToken}`, 'Content-Type': 'application/scim+json' }, body: JSON.stringify(body) });

  // Mit fremder Adresse vorab registriert: Der Abgleich bestätigt das Konto, das Kennwort darf nicht weiter gelten
  const squat = await add('vorab', false);
  await auth.createToken(squat.id, 'verify', 48, squat.email);
  check((await scim('PATCH', `/Users/${squat.id}`, { Operations: [{ op: 'replace', path: 'active', value: true }] })).status === 200, 'SCIM: Änderung abgelehnt');
  const after = await user(squat.id);
  check(!!after.email_verified_at && after.password_hash === auth.EXTERNAL_HASH && !(await open(squat.id)), 'SCIM: Kennwort eines unbestätigten Kontos gilt weiter');
  check((await tryLogin('vorab')).status === 401, 'SCIM: Anmeldung mit dem fremden Kennwort');
  const known = await add('bekannt', true);
  await scim('PATCH', `/Users/${known.id}`, { Operations: [{ op: 'replace', path: 'displayName', value: 'Bekannt' }] });
  check((await tryLogin('bekannt')).status === 200, 'SCIM: Gegenprobe, bestätigtes Konto verliert sein Kennwort');
  // Über SCIM gesperrt und entsperrt: Ein Einladungslink der Person lebt nicht wieder auf
  const crew = (await db.one(`INSERT INTO teams (name, created_by) VALUES ('SCIM', $1) RETURNING id`, [known.id])).id;
  await db.query(`INSERT INTO team_members (team_id, user_id, role) VALUES ($1, $2, 'admin')`, [crew, known.id]);
  await db.query(`INSERT INTO team_links (team_id, token_hash, created_by, expires_at, max_uses) VALUES ($1, 'probe-scim', $2, now() + interval '1 day', 5)`, [crew, known.id]);
  const gone = async () => !!(await db.one(`SELECT revoked_at FROM team_links WHERE token_hash = 'probe-scim'`)).revoked_at;
  await scim('PATCH', `/Users/${known.id}`, { Operations: [{ op: 'replace', path: 'active', value: true }] });
  check(!(await gone()), 'SCIM: Gegenprobe Einladungslink');
  const box = (await db.one(`INSERT INTO cloud_servers (kind, name, base_url) VALUES ('nextcloud', 'SCIM', 'https://scim.example') RETURNING id`)).id;
  await db.query(`INSERT INTO cloud_accounts (user_id, server_id, secret) VALUES ($1, $2, 'x')`, [known.id, box]);
  for (const value of [false, true]) await scim('PATCH', `/Users/${known.id}`, { Operations: [{ op: 'replace', path: 'active', value }] });
  check(!(await db.one('SELECT 1 AS x FROM cloud_accounts WHERE user_id = $1', [known.id])), 'SCIM: Sperren löscht die Zugangsdaten zu Nextcloud nicht');
  await db.query('DELETE FROM cloud_servers WHERE id = $1', [box]);
  check((await user(known.id)).status === 'active' && (await gone()), 'SCIM: Einladungslink lebt nach dem Entsperren auf');
  await db.query('DELETE FROM teams WHERE id = $1', [crew]);

  // Bestätigung nur mit dem Kennwort der Registrierung und nur für die Adresse, an die der Link ging
  const fresh = await add('neu', false), anon = new Person('ohne Anmeldung');
  const verify = (token, password) => anon.call('POST', '/api/auth/verify', { token, password });
  const link = await auth.createToken(fresh.id, 'verify', 48, fresh.email);
  check((await verify(link)).status === 403 && (await verify(link, 'falsch-falsch')).status === 400 && !(await user(fresh.id)).email_verified_at, 'Bestätigung ohne Kennwort');
  check((await verify(link, PASSWORD)).status === 200 && !!(await user(fresh.id)).email_verified_at, 'Bestätigung: Gegenprobe');
  const moved = await add('umzug', false);
  const stale = await auth.createToken(moved.id, 'verify', 48, 'frueher@example.org');
  check((await verify(stale, PASSWORD)).status === 400 && !(await user(moved.id)).email_verified_at, 'Bestätigung gilt für eine andere Adresse');
  // Geänderte Adresse: Der Link allein genügt nicht, er gehört der Person mit diesem Konto
  await db.query('UPDATE users SET pending_email = $2 WHERE id = $1', [fresh.id, 'neu2@example.org']);
  const change = await auth.createToken(fresh.id, 'email-change', 24, 'neu2@example.org');
  check((await verify(change)).status === 403 && (await admin.call('POST', '/api/auth/verify', { token: change })).status === 403 && (await verify(change, 'falsch-falsch')).status === 400 && (await user(fresh.id)).email === 'neu@example.org', 'Neue Adresse: Link allein genügt');
  check((await verify(change, PASSWORD)).status === 200 && (await user(fresh.id)).email === 'neu2@example.org', 'Neue Adresse: Gegenprobe');
  await db.query('UPDATE users SET email = $2 WHERE id = $1', [fresh.id, 'neu@example.org']);

  // Neues Kennwort und neue Adresse entwerten alle offenen Links
  const invite = await auth.createToken(known.id, 'invite', 72), reset = await auth.createToken(known.id, 'reset', 1);
  const OTHER = 'Ganz-Anderes-Wort-58';
  check((await anon.call('POST', '/api/auth/reset', { token: reset, password: OTHER })).status === 200, 'Zurücksetzen: Gegenprobe');
  check((await anon.call('POST', '/api/auth/reset', { token: invite, password: PASSWORD })).status === 400, 'Alter Einladungslink gilt nach neuem Kennwort weiter');
  await auth.createToken(known.id, 'invite', 72);
  await admin.json('PATCH', `/api/admin/users/${known.id}`, { email: 'berichtigt@example.org' });
  check(!(await open(known.id)), 'Alter Link gilt nach neuer Adresse weiter');

  // Offene Sitzung: Zweiter Faktor nur mit Kennwort
  const me = await login(new Person('neu'), 'neu@example.org');
  check((await me.call('POST', '/api/auth/2fa/setup', {})).status === 403 && (await me.call('POST', '/api/auth/2fa/setup', { password: 'falsch' })).status === 400, 'Zweiter Faktor ohne Kennwort');
  check((await me.call('POST', '/api/auth/2fa/setup', { password: PASSWORD })).status === 200, 'Zweiter Faktor: Gegenprobe');

  // Ohne Konto keine großen Anfragen
  const big = { login: `${'x'.repeat(200000)}@example.org`, password: 'x' };
  check([0, 413].includes((await anon.call('POST', '/api/auth/login', big)).status), 'Anmeldung nimmt große Anfragen an');
  for (const u of ['/api/auth/verify', '/api/auth/login/mfa']) check([0, 413].includes((await anon.call('POST', u, { password: 'x'.repeat(20000) })).status), `${u}: nimmt große Anfragen an`);
  // Ein zu langes Kennwort ist von einem falschen nicht zu unterscheiden, ob es das Konto gibt oder nicht
  const wrong = await Promise.all([['viewer', 'falsch'], ['viewer', PASSWORD + ' '.repeat(2000)], ['niemand', 'x'.repeat(2000)]].map(([n, password]) => tryLogin(n, password)));
  check(wrong.every((r) => r.status === 401 && r.text === wrong[0].text), `Anmeldung: zu langes Kennwort → ${wrong.map((r) => `${r.status} ${r.text}`)}`);
  check((await anon.call('POST', '/api/auth/login', { login: 'x'.repeat(300), password: 'x' })).status === 400, 'Anmeldung nimmt überlange Namen an');
}

// Gerät mit eigenem Geheimnis, wie es die Seite /display hält. add koppelt es an den Routen vorbei: Die lassen je Person nur zehn Versuche zu.
function displayDevice(db, boardId) {
  const device = crypto.randomBytes(24).toString('base64url'), hash = () => crypto.createHash('sha256').update(device).digest('hex');
  const call = async (method = 'GET', headers = {}) => {
    const r = await fetch(`${BASE}/api/display`, { method, headers: { 'X-Vibeboard': '1', 'X-Display-Token': device, ...headers } });
    return { status: r.status, text: await r.text(), etag: r.headers.get('etag'), cookie: r.headers.get('set-cookie') };
  };
  return {
    call, device, hash, status: async () => (await call()).status,
    add: async (uid) => {
      // Die vorige Zeile bleibt für das Protokoll stehen, nur unter einem anderen Geheimnis
      await db.query('UPDATE board_displays SET token_hash = token_hash || id WHERE token_hash = $1', [hash()]);
      await db.query(`INSERT INTO board_displays (board_id, token_hash, label, created_by, expires_at) VALUES ($1, $2, 'Raum', $3, now() + interval '1 hour')`, [boardId, hash(), uid]);
    },
  };
}

// Displays: Das Gerät ohne Anmeldung bekommt genau ein Board in der Sicht für Menschen ohne Zugriff, befristet, und verliert es bei jedem Anlass sofort
async function displays(people) {
  const { admin, owner, editor, viewer, stranger, anon } = people;
  const mark = `MARKE-DISPLAY-${Math.random().toString(36).slice(2, 8)}`;
  const { id, url } = await ownBoard(owner, `${mark}-Name`, [
    { id: 'n1', type: 'sticky', x: 20, y: 20, w: 80, h: 80, text: mark, z: 1 }, { id: 'fx', type: 'frame', x: 0, y: 1000, w: 400, h: 300, title: 'Zu', concealed: true, z: 0 },
    { id: 'nx', type: 'sticky', x: 20, y: 1020, w: 80, h: 80, text: SECRET.concealed, z: 1 },
  ]);
  await owner.json('POST', `${url}/members`, { email: 'editor@example.org', role: 'editor', notify: false });
  await owner.json('POST', `${url}/members`, { email: 'viewer@example.org', role: 'viewer', notify: false });
  const set = (collab) => admin.json('PUT', '/api/admin/settings', { collab });
  const start = () => anon.call('POST', '/api/display/code');
  const ask = async (device, headers = {}, method = 'GET') => {
    const r = await fetch(`${BASE}/api/display`, { method, headers: { 'X-Vibeboard': '1', ...(device ? { 'X-Display-Token': device } : {}), ...headers } });
    return { status: r.status, text: await r.text(), etag: r.headers.get('etag'), cookie: r.headers.get('set-cookie') };
  };
  const pair = (p, body, path = url) => p.call('POST', `${path}/displays`, body);
  const db = new Client({ connectionString: process.env.DATABASE_URL });
  await db.connect();
  try {
    // Standard: aus
    check((await start()).status === 403 && (await owner.json('GET', `${url}/displays`)).blocked === 'off' && (await pair(owner, { code: 'AAAA-AAAA' })).text.includes('"display_blocked"'), 'Displays: ohne Einschalten möglich');
    await set({ boardDisplays: true });
    // Die Seite fragt nach keiner Sitzung und steht nie in einem Rahmen
    for (const cookie of ['', owner.cookie]) {
      const r = await fetch(`${BASE}/display`, { redirect: 'manual', headers: cookie ? { Cookie: cookie } : {} });
      await r.arrayBuffer();
      const csp = r.headers.get('content-security-policy') || '';
      check(r.status === 200 && r.headers.get('x-frame-options') === 'DENY' && /default-src 'none'/.test(csp) && /frame-ancestors 'none'/.test(csp) && !r.headers.get('set-cookie'), `Displays: Köpfe der Seite → ${r.status} ${csp}`);
    }

    const first = JSON.parse((await start()).text);
    check(/^[2-9A-HJ-NP-Z]{4}-[2-9A-HJ-NP-Z]{4}$/.test(first.code) && !/[IL]/.test(first.code) && first.device.length === 32 && first.seconds === 300, `Displays: Code → ${JSON.stringify(first)}`);
    const stored = async () => JSON.stringify([(await db.query('SELECT * FROM display_codes')).rows, (await db.query('SELECT * FROM board_displays')).rows]);
    const kept = await stored();
    check(![first.code, first.code.replace('-', ''), first.device].some((x) => kept.includes(x)) && kept.includes('code_hash'), 'Displays: Code oder Geheimnis im Klartext gespeichert');
    check((await ask(first.device)).text === '{"waiting":true}', 'Displays: wartendes Gerät');
    // Der angezeigte Code öffnet nichts, auch nicht als Geheimnis
    for (const t of [null, first.code, 'x'.repeat(32), first.device.slice(0, -1), `${first.device}x`]) check((await ask(t, { Cookie: owner.cookie })).status === 404, `Displays: Geheimnis ${t && t.length} gilt`);

    // Koppeln: nur Besitzer, nur mit gültigem Code
    for (const p of [editor, viewer, stranger, anon]) check([401, 403].includes((await pair(p, { code: first.code })).status) && [401, 403].includes((await p.call('GET', `${url}/displays`)).status), `Displays: ${p.name} koppelt oder sieht die Liste`);
    check((await pair(owner, { code: first.code, hours: 100 })).status === 400 && (await pair(owner, { code: ['x'] })).status === 400, 'Displays: ungültige Angaben angenommen');
    check((await ask(first.device)).text === '{"waiting":true}', 'Displays: abgelehnte Eingabe verbraucht den Code');
    const other = await ownBoard(owner, 'Anderes Board');
    // Gleichzeitig an zwei Boards eingegeben: Er gilt genau einmal
    const both = await Promise.all([pair(owner, { code: ` ${first.code.toLowerCase()} `, hours: 1, label: 'Raum 1' }), pair(admin, { code: first.code, hours: 1 }, other.url)]);
    check(both.map((r) => r.status).sort().join() === '201,400', `Displays: Code mehrfach verwendet → ${both.map((r) => r.status)}`);
    check((await pair(owner, { code: first.code })).status === 400, 'Displays: Code nach der Kopplung noch gültig');
    const won = await ask(first.device);
    check(won.status === 200 && !won.cookie && (both[0].status === 201 ? won.text.includes(mark) : won.text.includes('Anderes Board')), `Displays: gekoppelt, aber → ${won.status}`);
    for (const b of [url, other.url]) for (const d of (await owner.json('GET', `${b}/displays`)).displays) await owner.json('DELETE', `${b}/displays/${d.id}`);
    check((await ask(first.device)).status === 404, 'Displays: einzeln getrennt, zeigt aber weiter an');
    // Abgelaufener Code
    const late = JSON.parse((await start()).text);
    await db.query(`UPDATE display_codes SET expires_at = now() - interval '1 second'`);
    check((await pair(owner, { code: late.code })).status === 400 && (await ask(late.device)).status === 404, 'Displays: abgelaufener Code gilt');

    // Inhalt: Sicht für Menschen ohne Zugriff, gleich wer koppelt
    const c = JSON.parse((await start()).text), made = JSON.parse((await pair(owner, { code: c.code, label: `Raum\u202e 2` })).text).display;
    check(made.label === 'Raum 2' && made.expiresAt > Date.now() + 7.9 * 3600000 && made.expiresAt < Date.now() + 8.1 * 3600000, `Displays: Angaben → ${JSON.stringify(made)}`);
    const send = async (...ops) => owner.json('POST', `${url}/ops`, { clientId: (await pollClient(owner, url)).client, ops });
    await send({ op: 'comment', action: 'add', id: 'kx', x: 30, y: 200, text: SECRET.concealed }, { op: 'privateMode', action: 'start', active: true });
    await send({ op: 'upsert', el: { id: 'np', type: 'sticky', x: 150, y: 20, w: 80, h: 80, text: SECRET.priv, z: 1 } });
    await owner.json('PUT', `${url}/board-notes`, { text: `${mark}-NOTIZFELD`, runs: [], rev: 0 });
    await new Promise((res) => setTimeout(res, 5200)); // Ein Stand darf fünf Sekunden alt sein
    const a = await ask(c.device);
    check(a.status === 200 && a.text.includes(mark) && !leaks(a.text).length && !a.text.includes('NOTIZFELD') && !/"(author|uid|assignee|thread|priv|session)"/.test(a.text) && !a.text.includes('owner'), `Displays: Nichtöffentliches → ${leaks(a.text)}`);
    check((await ask(c.device, { Cookie: owner.cookie })).text === a.text && (await ask(c.device, { 'If-None-Match': a.etag })).status === 304, 'Displays: Anmeldung ändert den Inhalt oder Unverändertes kommt noch einmal');
    // Das Geheimnis öffnet sonst nichts
    for (const [m, path, body] of [['GET', url], ['GET', `${url}/board-notes`], ['POST', `${url}/ops`, { clientId: 'zugriffsprobe0001', ops: [] }], ['GET', '/api/embed']]) {
      const r = await fetch(BASE + path, { method: m, headers: { 'X-Vibeboard': '1', 'Content-Type': 'application/json', 'X-Display-Token': c.device, 'X-Embed-Token': c.device }, body: body && JSON.stringify(body) });
      await r.arrayBuffer();
      check([401, 404].includes(r.status), `Displays: Geheimnis öffnet ${m} ${path} → ${r.status}`);
    }
    // Inkognito: Koppeln gesperrt, die laufende Anzeige nennt ohnehin niemanden
    // Der Modus beginnt nicht, solange der private Modus läuft
    await send({ op: 'privateMode', active: false }, { op: 'incognito', active: true });
    const quiet = await pair(owner, { code: 'AAAA-AAAA' });
    check(quiet.status === 403 && quiet.text.includes('"incognito"'), `Displays: im Inkognito-Modus gekoppelt → ${quiet.status} ${quiet.text}`);
    check((await ask(c.device)).status === 200, 'Displays: Anzeige endet mit dem Inkognito-Modus');
    await send({ op: 'incognito', active: false });
    // Über ein fremdes Board nicht zu trennen, am Gerät selbst schon
    const foreign = await ownBoard(editor, 'Fremd');
    check((await editor.call('DELETE', `${foreign.url}/displays/${made.id}`)).status === 404 && (await ask(c.device)).status === 200, 'Displays: über ein fremdes Board getrennt');
    await editor.json('DELETE', foreign.url);
    check((await ask(c.device, {}, 'DELETE')).status === 200 && (await ask(c.device)).status === 404, 'Displays: am Gerät getrennt, zeigt aber weiter an');
    const about = (e) => e.details?.board === id && e.details.display === made.id;
    check(await auditEntry(admin, 'display_paired', about) && await auditEntry(admin, 'display_ended', about), 'Displays: Sicherheitsprotokoll');
    check(!(await admin.call('GET', '/api/admin/audit?event=display_paired')).text.includes(c.device), 'Displays: Geheimnis im Protokoll');

    // Endet sofort und endgültig
    const screen = displayDevice(db, id), state = async () => (await db.query('SELECT revoked_at FROM board_displays WHERE token_hash = $1', [screen.hash()])).rows[0]?.revoked_at;
    const ends = async (what, uid, act, undo) => {
      await screen.add(uid);
      check(await screen.status() === 200, `Displays: Gegenprobe vor „${what}“`);
      await act();
      const during = await screen.status();
      if (undo) await undo();
      const after = await screen.status();
      check(during === 404 && after === 404, `Displays: „${what}“ → ${during}, danach ${after}`);
    };
    await ends('archiviert', people.ids.owner, () => owner.json('POST', `${url}/archive`), () => owner.json('DELETE', `${url}/archive`));
    await ends('Papierkorb', people.ids.owner, () => owner.json('DELETE', url), () => owner.json('POST', `/api/trash/${id}/restore`));
    await ends('Links abgeschaltet', people.ids.owner, () => set({ linkMax: 'private' }), () => set({ linkMax: 'edit' }));
    await ends('Kennwort verlangt', people.ids.owner, () => set({ linkPasswordRequired: true }), () => set({ linkPasswordRequired: false }));
    await ends('Displays abgeschaltet', people.ids.owner, () => set({ boardDisplays: false }), () => set({ boardDisplays: true }));
    const role = (r) => owner.json('PATCH', `${url}/members/${people.ids.editor}`, { role: r });
    await role('owner');
    await ends('Mitbesitz entzogen', people.ids.editor, () => role('editor'), () => role('owner'));
    await ends('Person entfernt', people.ids.editor, () => owner.json('DELETE', `${url}/members/${people.ids.editor}`), async () => {
      await owner.json('POST', `${url}/members`, { email: 'editor@example.org', role: 'editor', notify: false });
      await role('owner');
    });
    await ends('Konto gesperrt', people.ids.editor, () => db.query(`UPDATE users SET status = 'disabled' WHERE id = $1`, [people.ids.editor]), () => db.query(`UPDATE users SET status = 'active' WHERE id = $1`, [people.ids.editor]));
    // Ohne Abruf dazwischen: Der Server bemerkt den Verlust selbst, und mit dem Recht kehrt das Bild nicht zurück
    await screen.add(people.ids.editor);
    check(await screen.status() === 200, 'Displays: Gegenprobe ohne Abruf');
    await role('editor');
    for (let i = 0; i < 120 && !(await state()); i++) await new Promise((res) => setTimeout(res, 500));
    check(await state(), 'Displays: Rechteverlust ohne Abruf bleibt unbemerkt');
    await role('owner');
    check(await screen.status() === 404, 'Displays: lebt mit dem Recht wieder auf');
    // Auch was die Datenbank oder eine Vorgabe beendet, steht im Protokoll
    for (const reason of ['archived', 'deleted', 'settings', 'rights']) check(await auditEntry(admin, 'display_ended', (e) => e.details?.board === id && e.details.reason === reason), `Displays: Ende durch „${reason}“ fehlt im Protokoll`);
    await ends('Frist', people.ids.owner, () => db.query(`UPDATE board_displays SET expires_at = now() - interval '1 second' WHERE token_hash = $1`, [screen.hash()]));
    check(!(await state()), 'Displays: Gegenprobe, abgelaufen heißt nicht widerrufen');

    // Grenzen: zehn je Board, begrenzte Versuche je Person
    await db.query('DELETE FROM board_displays');
    await db.query(`INSERT INTO board_displays (board_id, token_hash, created_by, expires_at) SELECT $1, 'fuellung-' || n, $2, now() + interval '1 hour' FROM generate_series(1, 9) n`, [id, people.ids.owner]);
    const codes = await Promise.all([start(), start()].map(async (r) => JSON.parse((await r).text).code));
    const full = await Promise.all(codes.map((code) => pair(editor, { code })));
    check(full.map((r) => r.status).sort().join() === '201,409', `Displays: Grenze je Board → ${full.map((r) => r.status)}`);
    const tries = [];
    for (let i = 0; i < 12; i++) tries.push((await pair(admin, { code: 'AAAA-AAAA' })).status);
    check(tries.at(-1) === 429 && !tries.includes(201), `Displays: Codes lassen sich durchprobieren → ${tries}`);
    // Koppeln und Abschalten im selben Augenblick: Danach zeigt kein Display mehr an
    const last = JSON.parse((await start()).text);
    await db.query('DELETE FROM board_displays');
    const [, race] = await Promise.all([set({ boardDisplays: false }), pair(editor, { code: last.code })]);
    const left = Number((await db.query('SELECT count(*) AS n FROM board_displays WHERE revoked_at IS NULL')).rows[0].n);
    check(left === 0 && [201, 400, 403].includes(race.status), `Displays: ${left} überstehen das Abschalten → ${race.status}`);
    check(Number((await db.query('SELECT count(*) AS n FROM display_codes')).rows[0].n) === 0, 'Displays: wartende Codes überstehen das Abschalten');
    await owner.json('DELETE', other.url);
  } finally {
    await db.end();
  }
  await owner.json('DELETE', url);
}

// Einbetten: eigener Weg ohne Sitzung. Er liefert nur Öffentliches, und nur die eine Seite dafür darf in einen fremden Rahmen.
async function embedding(people) {
  const { admin, owner, editor, viewer, stranger, anon } = people;
  const mark = `MARKE-EINBETTEN-${Math.random().toString(36).slice(2, 8)}`;
  const { id, url } = await ownBoard(owner, `${mark}-Boardname`, [
    { id: 'f1', type: 'frame', x: 0, y: 0, w: 400, h: 300, title: 'Offener Rahmen', z: 0 }, { id: 'n1', type: 'sticky', x: 20, y: 20, w: 80, h: 80, text: 'im Rahmen', z: 1 },
    { id: 'n2', type: 'sticky', x: 900, y: 20, w: 80, h: 80, text: `${mark}-draussen`, z: 1 },
  ]);
  await owner.json('POST', `${url}/members`, { email: 'editor@example.org', role: 'editor' });
  await owner.json('POST', `${url}/members`, { email: 'viewer@example.org', role: 'viewer' });
  const set = (collab) => admin.json('PUT', '/api/admin/settings', { collab });
  const read = async (token, headers = {}) => {
    const r = await fetch(`${BASE}/api/embed`, { headers: { ...(token ? { 'X-Embed-Token': token } : {}), ...headers } });
    return { status: r.status, text: await r.text(), etag: r.headers.get('etag'), cookie: r.headers.get('set-cookie') };
  };
  const pageHead = async (path, cookie) => {
    const r = await fetch(BASE + path, { redirect: 'manual', headers: cookie ? { Cookie: cookie } : {} });
    await r.arrayBuffer();
    return { status: r.status, csp: r.headers.get('content-security-policy') || '', xfo: r.headers.get('x-frame-options'), cookie: r.headers.get('set-cookie') };
  };
  const closed = async (path, what, cookie) => {
    const h = await pageHead(path, cookie);
    check(h.xfo === 'DENY' && /frame-ancestors 'none'/.test(h.csp), `Einbetten: ${path} ${what} → ${h.xfo} ${h.csp}`);
    return h;
  };

  // Standard: aus
  check((await owner.json('GET', `${url}/embeds`)).blocked === 'off' && (await owner.call('POST', `${url}/embeds`, {})).status === 403, 'Einbetten: ohne Einschalten möglich');
  check((await closed('/embed', 'ausgeschaltet')).status !== 200, 'Einbetten: Seite trotz Abschaltung');
  await set({ boardEmbeds: true });
  check((await owner.json('GET', `${url}/embeds`)).blocked === 'sites', 'Einbetten: ohne erlaubte Seiten möglich');
  await closed('/embed', 'ohne Seiten');
  for (const bad of ["a.example; script-src *", "'self'", '*', 'https://a.example:99', 'data:']) check((await admin.call('PUT', '/api/admin/settings', { collab: { boardEmbedSites: bad } })).status === 400, `Einbetten: Seite „${bad}“ angenommen`);
  await set({ boardEmbedSites: 'https://intranet.example.org\n*.example.com' });

  // Nur diese eine Seite, auch für Angemeldete ohne Blick auf die Sitzung
  for (const cookie of ['', owner.cookie]) {
    const h = await pageHead('/embed', cookie);
    check(h.status === 200 && h.xfo === null && /frame-ancestors https:\/\/intranet\.example\.org https:\/\/\*\.example\.com$/.test(h.csp) && /default-src 'none'/.test(h.csp) && !h.cookie, `Einbetten: Köpfe der Seite → ${JSON.stringify(h)}`);
  }
  for (const p of ['/', '/login', `/board/${id}`, '/embed/', '/embed.html', '/embed/x', '/api/embed', '/api/config', '/js/embed.js', '/g/abc', '/admin']) await closed(p, 'eingeschaltet', owner.cookie);

  // Erzeugen: nur Besitzer
  for (const p of [editor, viewer, stranger, anon]) {
    check([401, 403].includes((await p.call('POST', `${url}/embeds`, {})).status) && [401, 403].includes((await p.call('GET', `${url}/embeds`)).status), `Einbetten: ${p.name} verwaltet`);
  }
  for (const body of [{ frameId: 'gibtsnicht' }, { frameId: 'n1' }, { frameId: {} }, { days: -1 }, { days: 'viele' }, { days: 1.5 }, { days: 99999 }]) check((await owner.call('POST', `${url}/embeds`, body)).status === 400, `Einbetten: angenommen ${JSON.stringify(body)}`);
  const whole = await owner.json('POST', `${url}/embeds`, { label: 'Ganz' });
  const part = await owner.json('POST', `${url}/embeds`, { frameId: 'f1', days: 7, label: 'Rahmen' });
  check(!JSON.stringify(await owner.json('GET', `${url}/embeds`)).includes(whole.token), 'Einbetten: Kennung ein zweites Mal ausgeliefert');
  const db = new Client({ connectionString: process.env.DATABASE_URL });
  await db.connect();
  try {
    check(!JSON.stringify((await db.query('SELECT * FROM board_embeds')).rows).includes(whole.token), 'Einbetten: Kennung im Klartext gespeichert');

    // Inhalt
    // Je Aufruf neu verbunden: Zwischen den Schritten endet die Verbindung sonst mangels Abfrage
    const send = async (...ops) => owner.json('POST', `${url}/ops`, { clientId: (await pollClient(owner, url)).client, ops });
    await send({ op: 'upsert', el: { id: 'fx', type: 'frame', x: 0, y: 1000, w: 400, h: 300, title: 'Zu', concealed: true, z: 0 } }, { op: 'upsert', el: { id: 'nx', type: 'sticky', x: 20, y: 1020, w: 80, h: 80, text: SECRET.concealed, z: 1 } },
      { op: 'comment', action: 'add', id: 'kx', x: 30, y: 200, text: SECRET.concealed }, { op: 'privateMode', action: 'start', active: true });
    await send({ op: 'upsert', el: { id: 'np', type: 'sticky', x: 150, y: 20, w: 80, h: 80, text: SECRET.priv, z: 1 } });
    await new Promise((res) => setTimeout(res, 5200)); // Ein Stand darf fünf Sekunden alt sein
    const a = await read(whole.token), f = await read(part.token);
    check(a.status === 200 && f.status === 200 && !a.cookie, `Einbetten: Abruf → ${a.status} ${f.status}`);
    check(a.text.includes(`${mark}-draussen`) && a.text.includes('im Rahmen') && f.text.includes('im Rahmen'), 'Einbetten: Inhalt fehlt');
    check(!f.text.includes(mark), 'Einbetten: Rahmen verrät den Rest oder den Namen des Boards');
    for (const t of [a.text, f.text]) check(!leaks(t).length && !/"(author|uid|assignee|thread|priv|session)"/.test(t) && !t.includes('owner'), `Einbetten: Nichtöffentliches → ${leaks(t)}`);
    // Moderation: Eintragen lassen sich nur Personen, und „niemand“ sieht auch dann nichts, wenn schon anderes in der Liste steht
    await send({ op: 'moderation', active: true });
    await send({ op: 'moderation', addFacilitator: '0' });
    await send({ op: 'moderation', addFacilitator: '999999999' });
    const entered = (await pollClient(owner, url)).hello.board.session.moderation.facilitators;
    check(entered.join() === String(people.ids.owner), `Moderation: eingetragen sind ${entered}`);
    await owner.call('POST', `${url}/members`, { email: 'editor@example.org', role: 'editor', notify: false });
    await send({ op: 'moderation', addFacilitator: String(people.ids.editor) });
    check((await pollClient(owner, url)).hello.board.session.moderation.facilitators.includes(String(people.ids.editor)), 'Moderation: Mitglied, das gerade nicht da ist, lässt sich nicht eintragen');
    await new Promise((res) => setTimeout(res, 5200));
    for (const t of [(await read(whole.token)).text, (await read(part.token)).text]) check(!leaks(t).length, 'Einbetten: Verborgenes während der Moderation');
    await send({ op: 'moderation', active: false });
    await owner.json('DELETE', `${url}/members/${people.ids.editor}`);
    // Eine Anmeldung ändert nichts, und ohne Kennung hilft sie nicht
    check((await read(whole.token, { Cookie: owner.cookie })).text === a.text, 'Einbetten: Anmeldung ändert den Inhalt');
    for (const t of [null, 'x'.repeat(32), whole.token.slice(0, -1), `${whole.token}x`, whole.embed.id]) check((await read(t, { Cookie: owner.cookie })).status === 404, `Einbetten: Kennung ${t && t.length} gilt`);
    check((await read(whole.token, { 'If-None-Match': a.etag })).status === 304, 'Einbetten: Unverändertes noch einmal geliefert');
    // Die Kennung öffnet sonst nichts
    const other = await fetch(BASE + url, { headers: { 'X-Embed-Token': whole.token } });
    check(other.status === 401, `Einbetten: Kennung öffnet das Board → ${other.status}`);

    // Ruhen und Enden
    for (const c of [{ linkMax: 'private' }, { linkPasswordRequired: true }, { boardEmbedSites: '' }]) {
      await set(c);
      check((await read(whole.token)).status === 404 && (await owner.call('POST', `${url}/embeds`, {})).status === 403, `Einbetten: gilt trotz ${JSON.stringify(c)}`);
      await set({ linkMax: 'edit', linkPasswordRequired: false, boardEmbedSites: 'intranet.example.org' });
    }
    check((await read(whole.token)).status === 200, 'Einbetten: ruht nach dem Aufheben weiter');
    await owner.json('POST', `${url}/archive`);
    check((await read(whole.token)).status === 200 && (await owner.call('POST', `${url}/embeds`, {})).status === 403, 'Einbetten: archiviertes Board');
    await owner.json('DELETE', `${url}/archive`);
    await db.query(`UPDATE board_embeds SET expires_at = now() - interval '1 minute' WHERE id = $1`, [part.embed.id]);
    check((await read(part.token)).status === 404, 'Einbetten: abgelaufene gilt');
    const alone = await owner.json('POST', `${url}/embeds`, { frameId: 'f1' });
    const foreign = await ownBoard(editor, 'Anderes');
    check((await editor.call('DELETE', `${foreign.url}/embeds/${whole.embed.id}`)).status === 404 && (await read(whole.token)).status === 200, 'Einbetten: über ein fremdes Board widerrufen');
    await editor.json('DELETE', foreign.url);
    await owner.json('DELETE', `${url}/embeds/${whole.embed.id}`);
    check((await read(whole.token)).status === 404 && (await read(alone.token)).status === 200, 'Einbetten: Widerruf');
    // Genau diese Einbettung ist vermerkt, und kein Eintrag des Boards nennt eine Kennung
    const about = (e) => e.details?.board === id && e.details.embed === whole.embed.id;
    check(await auditEntry(admin, 'embed_revoked', about) && await auditEntry(admin, 'embed_created', about) && await auditEntry(admin, 'embed_created', (e) => e.details?.embed === alone.embed.id), 'Einbetten: Sicherheitsprotokoll');
    for (const event of ['embed_created', 'embed_revoked']) {
      const entries = (await admin.json('GET', `/api/admin/audit?event=${event}`)).entries.filter((e) => e.details?.board === id);
      check(entries.length === (event === 'embed_created' ? 3 : 1) && [whole, part, alone].every((x) => !JSON.stringify(entries).includes(x.token)), `Einbetten: ${entries.length} Einträge zu ${event}, oder einer nennt eine Kennung`);
    }
    // Wird der Rahmen verborgen, ist auch die Einbettung zu
    await send({ op: 'patch', id: 'f1', set: { concealed: true }, unset: [] });
    await new Promise((res) => setTimeout(res, 5200));
    check((await read(alone.token)).status === 404, 'Einbetten: verborgener Rahmen bleibt sichtbar');
    const listed = (await owner.json('GET', `${url}/embeds`)).embeds.find((e) => e.id === alone.embed.id);
    check(listed.frame.available === false && listed.frame.title === '', `Einbetten: Titel eines verborgenen Rahmens → ${JSON.stringify(listed)}`);
    await send({ op: 'patch', id: 'f1', set: {}, unset: ['concealed'] });
    check((await read(alone.token)).status === 200, 'Einbetten: Rahmen wieder offen');
    // Grenze je Board, auch bei gleichzeitigen Anfragen
    await db.query(`INSERT INTO board_embeds (board_id, token_hash) SELECT $1, 'fuellung-' || n FROM generate_series(1, 16) n`, [id]);
    const many = await Promise.all(Array.from({ length: 8 }, () => owner.call('POST', `${url}/embeds`, {})));
    const active = Number((await db.query('SELECT count(*) AS n FROM board_embeds WHERE board_id = $1 AND revoked_at IS NULL AND (expires_at IS NULL OR expires_at > now())', [id])).rows[0].n);
    check(active === 20 && many.filter((x) => x.status === 201).length === 3 && many.filter((x) => x.status === 409).length === 5, `Einbetten: ${active} Einbettungen, ${many.map((x) => x.status)}`);
    // Viele abgelaufene, neuer als alle gültigen: Die gültigen stehen vollständig und zuerst in der Liste
    await db.query(`INSERT INTO board_embeds (board_id, token_hash, expires_at, created_at) SELECT $1, 'alt-' || n, now() - interval '1 hour', now() + interval '1 minute' FROM generate_series(1, 250) n`, [id]);
    const shownList = (await owner.json('GET', `${url}/embeds`)).embeds;
    check(shownList.length === 200 && shownList.slice(0, 20).every((e) => !e.expired) && shownList.slice(20).every((e) => e.expired), 'Einbetten: abgelaufene verdrängen gültige');
    // Ruhezeit ist kein Nichtgebrauch: weder währenddessen noch gleich danach
    const aged = () => db.query(`UPDATE board_embeds SET used_at = now() - interval '9 days' WHERE id = $1`, [alone.embed.id]);
    const alive = async () => (await db.query('SELECT revoked_at FROM board_embeds WHERE id = $1', [alone.embed.id])).rows[0].revoked_at === null;
    for (const [rest, end] of [[{ linkPasswordRequired: true }, { linkPasswordRequired: false }], [{ boardEmbedSites: '' }, { boardEmbedSites: 'intranet.example.org' }], [{ linkMax: 'private' }, { linkMax: 'edit' }]]) {
      await set(rest);
      await aged();
      await set({ linkExpireDays: 7 });
      check(await alive(), `Einbetten: endet während der Ruhe ${JSON.stringify(rest)}`);
      await set(end);
      await set({ linkExpireDays: 8 });
      check(await alive() && (await read(alone.token)).status === 200, `Einbetten: endet nach der Ruhe ${JSON.stringify(rest)}`);
      await set({ linkExpireDays: 0 });
    }
    await aged();
    await owner.json('DELETE', url);
    await set({ linkExpireDays: 7 });
    check(await alive(), 'Einbetten: endet im Papierkorb');
    await owner.json('POST', `/api/trash/${id}/restore`);
    await set({ linkExpireDays: 8 });
    check(await alive() && (await read(alone.token)).status === 200, 'Einbetten: endet nach dem Papierkorb');
    await set({ linkExpireDays: 0 });
    // Nichtgebrauch, Papierkorb, Abschalten
    await db.query(`UPDATE board_embeds SET used_at = now() - interval '9 days' WHERE id = $1`, [alone.embed.id]);
    await set({ linkExpireDays: 7 });
    check((await read(alone.token)).status === 404, 'Einbetten: ungenutzte endet nicht');
    await set({ linkExpireDays: 0 });
    const last = JSON.parse(many.find((x) => x.status === 201).text).token;
    check((await read(last)).status === 200, 'Einbetten: Gegenprobe');
    await owner.json('DELETE', url);
    check((await read(last)).status === 404, 'Einbetten: Board im Papierkorb');
    // Anlegen und Abschalten im selben Augenblick: Danach gilt keine Einbettung mehr
    const racer = await ownBoard(editor, 'Wettlauf');
    for (let i = 0; i < 5; i++) {
      await set({ boardEmbeds: true });
      const [, ...made] = await Promise.all([set({ boardEmbeds: false }), ...Array.from({ length: 4 }, () => editor.call('POST', `${racer.url}/embeds`, {}))]);
      const left = Number((await db.query('SELECT count(*) AS n FROM board_embeds WHERE revoked_at IS NULL')).rows[0].n);
      check(left === 0 && made.every((x) => [201, 403].includes(x.status)), `Einbetten: ${left} überstehen das Abschalten, ${made.map((x) => x.status)}`);
    }
    // Dasselbe mit festgehaltener Reihenfolge: Die Einstellung ist geändert, aber noch nicht bestätigt, wenn das Anlegen beginnt
    await set({ boardEmbeds: true });
    await db.query('BEGIN');
    await db.query(`UPDATE settings SET value = value || '{"boardEmbeds": false}' WHERE key = 'collab'`);
    const waiting = editor.call('POST', `${racer.url}/embeds`, {});
    const early = await Promise.race([waiting.then(() => true), new Promise((res) => setTimeout(() => res(false), 500))]);
    await db.query('COMMIT');
    check(!early && (await waiting).status === 403, 'Einbetten: Anlegen wartet nicht auf die Einstellung');
    await editor.json('DELETE', racer.url);
    await set({ boardEmbeds: false });
    check(Number((await db.query('SELECT count(*) AS n FROM board_embeds WHERE revoked_at IS NULL')).rows[0].n) === 0, 'Einbetten: Abschalten widerruft nicht');
    await closed('/embed', 'wieder aus');
  } finally {
    await db.end();
  }
  await set({ boardEmbedSites: '' });
}

// Konferenz: Adresse sehen alle mit Zugriff, ändern nur Besitzer; nach außen und in Kopien gelangt sie nicht
async function conferences(people) {
  const { admin, owner, editor, viewer, stranger, anon } = people;
  const { id, url } = await ownBoard(owner, 'Konferenz', [{ id: 'k1', type: 'sticky', x: 0, y: 0, w: 50, h: 50, text: 'x', z: 1 }]);
  for (const role of ['editor', 'viewer']) await owner.json('POST', `${url}/members`, { email: `${role}@example.org`, role });
  const set = (collab) => admin.json('PUT', '/api/admin/settings', { collab });
  const put = (p, body) => p.call('PUT', `${url}/conference`, body);
  check((await owner.json('GET', `${url}/conference`)).enabled === false && (await put(owner, { url: 'https://meet.example.org/x' })).status === 403, 'Konferenz: ohne Einschalten möglich');
  for (const bad of ['http://meet.example.org', 'https://u:p@meet.example.org', 'https://meet.example.org/?x', 'javascript:1']) check((await admin.call('PUT', '/api/admin/settings', { collab: { conferenceServer: bad } })).status === 400, `Konferenz: Server „${bad}“ angenommen`);
  await set({ conference: true });
  check((await put(owner, { generate: true })).status === 403, 'Konferenz: Raum ohne Server');
  for (const bad of ['http://a.example', 'javascript:alert(1)', 'https://u:p@a.example/', 'https://a.example/\u202e', '', 5, {}]) check((await put(owner, { url: bad })).status === 400, `Konferenz: ${JSON.stringify(bad)} angenommen`);
  const address = `https://meet.example.org/${SECRET.concealed}`;
  await owner.json('PUT', `${url}/conference`, { url: address });
  check((await viewer.json('GET', `${url}/conference`)).url === address, 'Konferenz: Ansehen sieht die Adresse nicht');
  for (const p of [editor, viewer, stranger, anon]) check([401, 403].includes((await put(p, { url: null })).status), `Konferenz: ${p.name} ändert sie`);
  for (const p of [stranger, anon]) check(!(await p.call('GET', `${url}/conference`)).text.includes(address), `Konferenz: ${p.name} sieht sie`);
  const copy = (await owner.json('POST', `${url}/duplicate`, {})).id;
  check((await owner.json('GET', `/api/boards/${copy}/conference`)).url === null, 'Konferenz: Kopie übernimmt die Adresse');
  await owner.json('DELETE', `/api/boards/${copy}`);
  await set({ conferenceServer: 'https://meet.example.org/' });
  const one = await owner.json('PUT', `${url}/conference`, { generate: true }), two = await owner.json('PUT', `${url}/conference`, { generate: true });
  check(/^https:\/\/meet\.example\.org\/board-[0-9a-f]{40}$/.test(one.url) && one.url !== two.url, `Konferenz: Raum → ${one.url}`);
  check(await auditEntry(admin, 'conference_changed', (e) => e.details?.board === id && e.details.set === true && e.details.generated === true), 'Konferenz: Sicherheitsprotokoll');
  // Das Protokoll wird nach der Antwort geschrieben: warten, bis alle drei Änderungen darin stehen
  let logged = [];
  for (let i = 0; i < 40 && logged.length < 3; i++) {
    if (i) await new Promise((r) => setTimeout(r, 50));
    logged = (await admin.json('GET', '/api/admin/audit?event=conference_changed')).entries.filter((e) => e.details?.board === id);
  }
  check(logged.length === 3 && !/meet\.example|board-[0-9a-f]{40}/.test(JSON.stringify(logged)) && !JSON.stringify(logged).includes(SECRET.concealed), `Konferenz: ${logged.length} Einträge, oder einer nennt die Adresse`);
  await owner.json('POST', `${url}/archive`);
  check((await put(owner, { url: null })).status === 403 && (await viewer.json('GET', `${url}/conference`)).url === two.url, 'Konferenz: archiviert');
  await owner.json('DELETE', `${url}/archive`);
  await set({ conference: false });
  check((await viewer.json('GET', `${url}/conference`)).url === null && (await put(owner, { url: null })).status === 200, 'Konferenz: nach dem Abschalten');
  await set({ conferenceServer: '' });
  await owner.json('DELETE', url);
}

// Arbeitsbereiche: Die Rolle gilt für alle Boards darin, auf jedem Weg, der Rechte prüft, und endet überall zugleich
async function workspaceRoles(people, ids) {
  const db = require('../lib/db');
  const { admin, editor, commenter, viewer, stranger, guest } = people;
  // Eigenes Konto: Aufnehmen über die E-Mail-Adresse ist je Person und Stunde begrenzt, und die übrigen Fälle brauchen das schon oft
  await admin.json('POST', '/api/admin/users', { name: 'raum', email: 'raum@example.org', password: PASSWORD, role: 'user' });
  const owner = await login(new Person('raum'), 'raum@example.org');
  const mark = `MARKE-BEREICH-${Math.random().toString(36).slice(2, 8)}`, word = `suchwort${Math.random().toString(36).slice(2, 8)}`;
  const uid = Object.fromEntries(['editor', 'commenter', 'viewer', 'stranger'].map((n) => [n, String(people.ids[n])]));
  await admin.json('PUT', '/api/admin/settings', { collab: { activityFeed: true } });
  const { id, url } = await ownBoard(owner, `Board ${mark}`, [{ id: 'w1', type: 'sticky', x: 0, y: 0, w: 100, h: 100, text: word },
    { id: 'c1', type: 'card', x: 200, y: 0, w: 100, h: 100, title: mark, assignee: 'stranger', assigneeId: uid.stranger }]);
  const wid = (await owner.json('POST', '/api/workspaces', { name: ` Raum\u202e ${mark} `, description: 'Zeile 1\nZeile 2' })).id, ws = `/api/workspaces/${wid}`;
  const info = (p = owner) => p.json('GET', ws);
  check((await info()).name === `Raum ${mark}` && (await info()).description === 'Zeile 1\nZeile 2' && (await info()).role === 'manager', 'Arbeitsbereich: Angaben nach dem Anlegen');
  for (const bad of [{ name: '' }, { name: 'x'.repeat(81) }, { name: 5 }, { name: 'x', description: 'y'.repeat(2001) }]) check((await owner.call('POST', '/api/workspaces', bad)).status === 400, `Arbeitsbereich: ${JSON.stringify(bad).slice(0, 40)} angenommen`);
  const section = (await owner.json('POST', `${ws}/sections`, { name: 'Eins' })).id, second = (await owner.json('POST', `${ws}/sections`, { name: 'Zwei' })).id;
  const add = async (target, role) => (await owner.json('POST', `${ws}/members`, { ...target, role })).id;
  const place = async (p, board, w = wid, more = {}) => {
    const seen = await p.call('GET', `/api/workspaces/${w}/boards/${board}/preview`);
    return p.call('POST', `/api/workspaces/${w}/boards`, { boardId: board, stand: seen.data?.stand, ...more });
  };
  const roleAt = async (p, board = url) => (await p.call('GET', board)).data?.role || null;

  // Einbringen: nur mit der Vorschau, die noch stimmt, nur wer das Board teilen darf
  const stale = (await owner.json('GET', `${ws}/boards/${id}/preview`)).stand;
  const mids = { viewer: await add({ email: 'viewer@example.org' }, 'viewer'), commenter: await add({ email: 'commenter@example.org' }, 'commenter'), editor: await add({ email: 'editor@example.org' }, 'editor') };
  const old = await owner.call('POST', `${ws}/boards`, { boardId: id, stand: stale });
  check(old.status === 409 && old.text.includes('people_changed') && (await owner.call('POST', `${ws}/boards`, { boardId: id })).status === 409, `Arbeitsbereich: veraltete Vorschau angenommen → ${old.status}`);
  const seen = await owner.json('GET', `${ws}/boards/${id}/preview`);
  check(seen.people.map((x) => `${x.name}:${x.role}`).join() === 'commenter:commenter,editor:editor,viewer:viewer' && seen.more === 0 && !seen.inside, `Arbeitsbereich: Vorschau ${JSON.stringify(seen).slice(0, 200)}`);
  for (const p of [viewer, commenter, editor]) check((await place(p, id)).status >= 403, `Arbeitsbereich: ${p.name} legt ein fremdes Board hinein`);
  check((await roleAt(viewer)) === null, 'Arbeitsbereich: Rolle vor dem Einbringen');
  const placed = await place(owner, id, wid, { sectionId: section });
  check(placed.status === 201 && (await place(owner, id)).status === 409, `Arbeitsbereich: hineinlegen → ${placed.status}`);

  // Höchste Rolle, für jede Stufe an vorhandenen Routen
  for (const [p, role] of [[viewer, 'viewer'], [commenter, 'commenter'], [editor, 'editor']]) {
    check((await roleAt(p)) === role, `Arbeitsbereich: Rolle am Board für ${p.name}`);
    check((await p.call('POST', `${url}/versions`, { label: 'x' })).status === (role === 'editor' ? 201 : 403), `Arbeitsbereich: Version anlegen als ${role}`);
    for (const [method, path, body] of [['DELETE', url], ['POST', `${url}/archive`], ['PATCH', url, { linkAccess: 'view' }], ['GET', `${url}/share-candidates`], ['POST', `${url}/members`, { email: 'stranger@example.org', role: 'viewer' }]]) {
      check((await p.call(method, path, body)).status === 403, `Arbeitsbereich: ${role} darf ${method} ${path}`);
    }
  }
  await owner.json('POST', `${url}/members`, { email: 'viewer@example.org', role: 'editor', notify: false });
  check((await roleAt(viewer)) === 'editor', 'Arbeitsbereich: eigene Mitgliedschaft mit mehr Rechten zählt nicht');
  await owner.json('DELETE', `${url}/members/${uid.viewer}`);
  check((await roleAt(viewer)) === 'viewer', 'Arbeitsbereich: Rolle nach dem Ende der Mitgliedschaft');
  // Dürfen Bearbeitende verwalten, dann auch die aus dem Arbeitsbereich, auch in der Sammeländerung
  await owner.json('PATCH', url, { editorsManage: true });
  await owner.json('POST', `${url}/members`, { email: 'commenter@example.org', role: 'viewer', notify: false });
  const bulk = (p) => p.call('POST', `${url}/members/bulk`, { userIds: [uid.commenter], role: 'commenter' });
  check((await bulk(viewer)).status === 403 && (await bulk(editor)).status === 200, 'Arbeitsbereich: Mitglieder gesammelt ändern');
  await owner.json('PATCH', url, { editorsManage: false });
  await owner.json('DELETE', `${url}/members/${uid.commenter}`);

  // Jeder Weg, der Boards oder Personen über Rechte findet: ohne Zugriff nichts, mit Zugriff überall, nach dem Entzug nirgends
  const token = (await stranger.json('POST', '/api/auth/tokens', { name: 'Bereich', scope: 'read', days: 30, password: PASSWORD })).token;
  const api = async (path) => {
    const r = await fetch(BASE + path, { headers: { Authorization: `Bearer ${token}` } });
    return { status: r.status, text: await r.text() };
  };
  const everywhere = async () => {
    const get = async (p, path) => (await p.call('GET', path)).text;
    let items = [], cursor = '';
    do {
      const page = JSON.parse((await api(`/api/v1/boards?limit=100${cursor && `&cursor=${encodeURIComponent(cursor)}`}`)).text);
      items = items.concat(page.items || []);
      cursor = page.nextCursor;
    } while (cursor);
    return {
      Board: (await stranger.call('GET', url)).status === 200,
      Übersicht: (await get(stranger, '/api/boards')).includes(id),
      Suche: (await get(stranger, `/api/search?q=${word}`)).includes(id),
      Aufgaben: (await get(stranger, '/api/tasks')).includes(id),
      Feed: (await get(stranger, '/api/feed')).includes(id),
      'API, Liste': items.some((b) => b.id === id),
      'API, Board': (await api(`/api/v1/boards/${id}`)).status === 200,
      Personen: JSON.parse(await get(owner, `${url}/people`)).people.some((x) => x.id === uid.stranger),
      Meldungen: (await get(stranger, '/api/notifications')).includes(mark),
      Arbeitsbereiche: (await get(stranger, '/api/workspaces')).includes(mark),
      Einzelheiten: (await stranger.call('GET', ws)).status === 200,
    };
  };
  const expect = async (want, when) => {
    for (const [where, has] of Object.entries(await everywhere())) check(has === want, `Arbeitsbereich: ${when}, ${where}: ${has ? 'mit' : 'ohne'} Zugriff`);
  };
  // Die Meldung entsteht, solange es Zugriff gibt; danach zeigt die Glocke sie nur mit Zugriff
  await db.query(`INSERT INTO notifications (user_id, board_id, kind, actor_name, excerpt) VALUES ($1, $2, 'mention', 'owner', $3)`, [uid.stranger, id, mark]);
  await expect(false, 'vorher');
  const mine = await add({ email: 'stranger@example.org' }, 'commenter');
  await expect(true, 'als Mitglied');
  const live = await pollClient(stranger, url);
  await owner.json('PATCH', `${ws}/members/${mine}`, { role: 'editor' });
  check((await live.next()).includes('"reload"') && (await roleAt(stranger)) === 'editor', 'Arbeitsbereich: Rollenwechsel wirkt nicht sofort');
  const open = await pollClient(stranger, url);
  await owner.json('DELETE', `${ws}/members/${mine}`);
  check((await open.next()).includes('"reload"'), 'Arbeitsbereich: offene Verbindung bleibt nach dem Entfernen');
  await expect(false, 'nach dem Entfernen');

  // Über ein Team: Interne ja, Externe nein; Wechsel der Rolle, Verlassen und Löschen des Teams wirken sofort
  const team = (await owner.json('POST', '/api/teams', { name: 'Raumteam' })).id, turl = `/api/teams/${team}`;
  const join = async (role) => {
    await owner.json('POST', `${turl}/invitations`, { email: 'stranger@example.org', role });
    await stranger.json('POST', `/api/team-invitations/${team}/accept`);
  };
  check((await editor.call('POST', `${ws}/members`, { teamId: team, role: 'viewer' })).status === 403, 'Arbeitsbereich: Bearbeiten nimmt Mitglieder auf');
  const crew = await add({ teamId: team }, 'manager');
  await join('external');
  await expect(false, 'als Externe im Team');
  await owner.json('PATCH', `${turl}/members/${uid.stranger}`, { role: 'member' });
  await expect(true, 'als Mitglied des Teams');
  check((await roleAt(stranger)) === 'editor' && (await info(stranger)).role === 'manager', 'Arbeitsbereich: „Verwalten“ ergibt am Board mehr als „Bearbeiten“');
  check((await stranger.call('DELETE', url)).status === 403 && (await stranger.call('PATCH', url, { linkAccess: 'edit' })).status === 403, 'Arbeitsbereich: Verwaltende handeln als Besitzer');
  const cut = async (what, fn, back) => {
    const c = await pollClient(stranger, url);
    await fn();
    check((await c.next()).includes('"reload"') && (await roleAt(stranger)) === null, `Arbeitsbereich: ${what} wirkt nicht sofort`);
    if (back) await back();
  };
  await cut('Rolle Extern', () => owner.json('PATCH', `${turl}/members/${uid.stranger}`, { role: 'external' }), () => owner.json('PATCH', `${turl}/members/${uid.stranger}`, { role: 'member' }));
  await cut('Entfernen aus dem Team', () => owner.json('DELETE', `${turl}/members/${uid.stranger}`), () => join('member'));
  await cut('Entfernen des Teams', () => owner.json('DELETE', `${ws}/members/${crew}`), () => add({ teamId: team }, 'viewer'));
  await cut('Herausnehmen des Boards', () => owner.json('DELETE', `${ws}/boards/${id}`), async () => check((await place(owner, id, wid, { sectionId: section })).status === 201, 'Arbeitsbereich: erneut hineinlegen'));
  await cut('Löschen des Teams', () => owner.json('DELETE', turl));
  await expect(false, 'nach dem Löschen des Teams');

  // Fremd und unbekannt antworten gleich, auch bei ungültigen Angaben
  const none = '/api/workspaces/999999999';
  for (const [m, path, body] of [['GET', ''], ['PATCH', '', { name: '' }], ['DELETE', ''], ['POST', '/sections', {}], ['PATCH', `/sections/${section}`, {}], ['DELETE', `/sections/${section}`], ['PUT', '/order', {}], ['GET', '/candidates'],
    ['POST', '/members', { email: 'viewer@example.org', role: 'x' }], ['PATCH', `/members/${mids.viewer}`, { role: 'manager' }], ['DELETE', `/members/${mids.viewer}`], ['GET', `/boards/${id}/preview`], ['POST', '/boards', { boardId: id }], ['DELETE', `/boards/${id}`]]) {
    const [real, unknown] = [await stranger.call(m, ws + path, body), await stranger.call(m, none + path, body)];
    check(real.status === 404 && real.text === unknown.text, `Arbeitsbereich: Fremde unterscheiden ${m} ${path} → ${real.status} ${unknown.status}`);
    check([401, 403].includes((await guest.call(m, ws + path, body)).status), `Arbeitsbereich: Gast kommt an ${m} ${path}`);
  }
  // Ansehen und Kommentieren ändern nichts, Bearbeiten ordnet, verwaltet aber niemanden
  for (const p of [viewer, commenter]) {
    for (const [m, path, body] of [['PATCH', '', { name: 'x' }], ['POST', '/sections', { name: 'x' }], ['PATCH', `/sections/${section}`, { name: 'x' }], ['DELETE', `/sections/${section}`], ['PUT', '/order', { sections: [] }], ['DELETE', `/boards/${id}`]]) {
      check((await p.call(m, ws + path, body)).status === 403, `Arbeitsbereich: ${p.name} darf ${m} ${path}`);
    }
  }
  for (const [m, path, body] of [['DELETE', ''], ['GET', '/candidates'], ['POST', '/members', { email: 'stranger@example.org', role: 'viewer' }], ['PATCH', `/members/${mids.editor}`, { role: 'manager' }], ['DELETE', `/members/${mids.commenter}`], ['DELETE', `/boards/${id}`]]) {
    for (const p of [viewer, editor]) check((await p.call(m, ws + path, body)).status === 403, `Arbeitsbereich: ${p.name} darf ${m} ${path}`);
  }
  // Ein fremdes Board verrät sich auch der Person nicht, die den Arbeitsbereich verwaltet
  const foreign = await ownBoard(stranger, 'Fremdes Board');
  check((await owner.call('GET', `${ws}/boards/${foreign.id}/preview`)).text === (await owner.call('GET', `${ws}/boards/gibtesnicht/preview`)).text, 'Arbeitsbereich: fremdes Board verrät sich');

  // Ordnen: genau das, was da ist, sonst nichts
  const other = await ownBoard(editor, 'Von Bearbeitenden');
  check((await place(editor, other.id)).status === 201, 'Arbeitsbereich: Bearbeiten legt ein eigenes Board hinein');
  const order = async (sections, stand) => editor.call('PUT', `${ws}/order`, { sections, stand: stand || (await info()).stand });
  for (const bad of [[{ id: section, boards: [id, other.id] }], [{ id: section, boards: [id] }, { id: second, boards: [] }], [{ id: section, boards: [id, id] }, { id: second, boards: [other.id] }],
    [{ id: section, boards: [id, foreign.id] }, { id: second, boards: [other.id] }]]) check((await order(bad)).status === 409, `Arbeitsbereich: Reihenfolge ${JSON.stringify(bad)} angenommen`);
  for (const bad of [null, [{ id: 'x', boards: [] }], [{ id: section }], [5]]) check((await order(bad)).status === 400, `Arbeitsbereich: Reihenfolge ${JSON.stringify(bad)} angenommen`);
  check((await order([{ id: second, boards: [other.id, id] }, { id: null, boards: [] }, { id: section, boards: [] }])).status === 200, 'Arbeitsbereich: Reihenfolge');
  let now = await info(viewer);
  // Wer von einem alten Stand ausgeht, überschreibt nichts, auch nicht mit derselben Menge an Boards
  const arranged = now.stand, flipped = [{ id: second, boards: [id, other.id] }, { id: null, boards: [] }, { id: section, boards: [] }];
  const moved = await order(flipped, arranged), again = await order([{ id: section, boards: [id, other.id] }, { id: null, boards: [] }, { id: second, boards: [] }], arranged);
  check(moved.status === 200 && moved.data.stand === (await info()).stand && moved.data.stand !== arranged, `Arbeitsbereich: Stand nach dem Ordnen → ${moved.status}`);
  check(again.status === 409 && again.text.includes('workspace_changed') && (await info()).boards.map((b) => b.id).join() === `${id},${other.id}`, `Arbeitsbereich: veraltete Anordnung überschreibt → ${again.status}`);
  check((await editor.call('PUT', `${ws}/order`, { sections: flipped })).status === 409, 'Arbeitsbereich: Reihenfolge ohne Stand angenommen');
  check((await order([{ id: second, boards: [other.id, id] }, { id: null, boards: [] }, { id: section, boards: [] }])).status === 200, 'Arbeitsbereich: zurückordnen');
  now = await info(viewer);
  check(now.sections.map((s) => s.name).join() === 'Zwei,Eins' && now.boards.map((b) => b.id).join() === `${other.id},${id}` && now.boards.every((b) => b.sectionId === second), `Arbeitsbereich: Reihenfolge ${JSON.stringify(now.boards)}`);
  // Papierkorb: weg aus Übersicht und Rechten, nach dem Wiederherstellen am alten Platz
  await editor.json('DELETE', other.url);
  check((await info()).boards.length === 1 && (await viewer.call('GET', other.url)).status === 404, 'Arbeitsbereich: Board im Papierkorb');
  check((await editor.json('POST', `/api/trash/${other.id}/restore`)).workspace === `Raum ${mark}`, 'Arbeitsbereich: Wiederherstellen verschweigt, dass andere wieder Zugriff haben');
  await editor.json('DELETE', `${ws}/sections/${second}`);
  now = await info();
  check(now.boards.length === 2 && now.boards.every((b) => b.sectionId === null) && (await roleAt(viewer, other.url)) === 'viewer', 'Arbeitsbereich: Abschnitt gelöscht, Boards bleiben');
  // Archiv: lesbar nach der Rolle, nicht neu einzubringen, aber herauszunehmen
  await editor.json('POST', `${other.url}/archive`);
  check((await roleAt(viewer, other.url)) === 'viewer' && (await owner.call('POST', `${other.url}/versions`, { label: 'x' })).status === 403, 'Arbeitsbereich: archiviertes Board');
  await editor.json('DELETE', `${ws}/boards/${other.id}`);
  check((await roleAt(viewer, other.url)) === null && (await place(editor, other.id)).status === 403, 'Arbeitsbereich: archiviertes Board herausnehmen und hineinlegen');

  // Mindestens eine verwaltende Person, auch bei gleichzeitigen Anfragen
  const self = (await info()).members.find((m) => m.me).id;
  check((await owner.call('DELETE', `${ws}/members/${self}`)).status === 400 && (await owner.call('PATCH', `${ws}/members/${self}`, { role: 'viewer' })).status === 400, 'Arbeitsbereich: letzte verwaltende Person geht');
  await owner.json('PATCH', `${ws}/members/${mids.editor}`, { role: 'manager' });
  const both = await Promise.all([owner.call('PATCH', `${ws}/members/${self}`, { role: 'editor' }), editor.call('PATCH', `${ws}/members/${mids.editor}`, { role: 'editor' })]);
  check(both.map((r) => r.status).sort().join() === '200,400', `Arbeitsbereich: beide Verwaltenden treten zugleich zurück → ${both.map((r) => r.status)}`);
  const chief = both[0].status === 200 ? editor : owner;
  await chief.json('PATCH', `${ws}/members/${self}`, { role: 'manager' });
  // Gleichzeitig aufnehmen und das Board herausnehmen: Danach stimmen Mitgliedschaft und Rechte überein
  for (let i = 0; i < 3; i++) {
    const [joined, out] = await Promise.all([owner.call('POST', `${ws}/members`, { email: 'stranger@example.org', role: 'viewer' }), owner.call('DELETE', `${ws}/boards/${id}`)]);
    check(joined.status === 201 && out.status === 200 && (await roleAt(stranger)) === null, `Arbeitsbereich: Wettlauf → ${joined.status} ${out.status}`);
    await owner.json('DELETE', `${ws}/members/${joined.data.id}`);
    await place(owner, id);
  }
  // Selbst verlassen
  const gone = await pollClient(commenter, url);
  await commenter.json('DELETE', `${ws}/members/${mids.commenter}`);
  check((await gone.next()).includes('"reload"') && (await roleAt(commenter)) === null && (await commenter.call('GET', ws)).status === 404, 'Arbeitsbereich: Verlassen');

  // Wechsel in einen anderen Arbeitsbereich beendet die Rechte aus dem bisherigen. Besitzer nehmen ihr Board heraus, auch ohne dort Mitglied zu sein
  const next = (await editor.json('POST', '/api/workspaces', { name: 'Anderer' })).id;
  const guestOwner = (await editor.json('POST', `/api/workspaces/${next}/members`, { email: 'raum@example.org', role: 'editor' })).id;
  check((await place(owner, id, next)).status === 201 && (await roleAt(viewer)) === null && !(await info()).boards.some((b) => b.id === id), 'Arbeitsbereich: Wechsel');
  await editor.json('DELETE', `/api/workspaces/${next}/members/${guestOwner}`);
  check((await owner.json('GET', url)).workspace?.id === String(next) && (await editor.json('GET', url)).workspace?.name === 'Anderer', 'Arbeitsbereich: Besitzer sieht, wo das Board liegt');
  await owner.json('DELETE', `/api/workspaces/${next}/boards/${id}`);
  check((await roleAt(editor)) === null, 'Arbeitsbereich: Besitzer nimmt heraus');
  await editor.json('DELETE', `/api/workspaces/${next}`);

  // Konto gelöscht: Verwaltet niemand mehr, übernimmt die löschende Administration; niemand rückt mit mehr Rechten nach. Ohne weitere Mitglieder entfällt er.
  const temp = String((await admin.json('POST', '/api/admin/users', { name: 'Kurz da', email: 'kurz@example.org', password: PASSWORD, role: 'user' })).id);
  check((await owner.call('POST', `${ws}/members`, { userId: temp, role: 'viewer' })).status === 404, 'Arbeitsbereich: Person ohne gemeinsames Team über die Kennung');
  const brief = await login(new Person('kurz'), 'kurz@example.org');
  const [shared, alone] = [(await brief.json('POST', '/api/workspaces', { name: 'Geteilt' })).id, (await brief.json('POST', '/api/workspaces', { name: 'Allein' })).id];
  await brief.json('POST', `/api/workspaces/${shared}/members`, { email: 'viewer@example.org', role: 'viewer' });
  await admin.json('DELETE', `/api/admin/users/${temp}`);
  const left = (await db.query('SELECT workspace_id, user_id, role FROM workspace_members WHERE workspace_id = ANY($1::bigint[]) ORDER BY role', [[shared, alone]])).rows;
  const adminId = String((await admin.json('GET', '/api/auth/me')).user.id);
  check(left.map((m) => `${m.user_id}:${m.role}`).join() === `${adminId}:manager,${uid.viewer}:viewer` && !(await db.one('SELECT 1 FROM workspaces WHERE id = $1', [alone])), `Arbeitsbereich: gelöschtes Konto → ${JSON.stringify(left)}`);
  // Beides steht im Sicherheitsprotokoll, und die Administration findet jeden Arbeitsbereich in einer Liste
  check(await auditEntry(admin, 'workspace_removed', (e) => String(e.details?.workspace) === String(alone) && e.details.reason === 'account'), 'Arbeitsbereich: Wegfall mit dem Konto fehlt im Protokoll');
  check(await auditEntry(admin, 'workspace_member_changed', (e) => String(e.details?.workspace) === String(shared) && e.details.to === 'manager' && e.details.reason === 'account'), 'Arbeitsbereich: Übernahme fehlt im Protokoll');
  const listed = (await admin.json('GET', '/api/admin/workspaces')).items.find((w) => w.id === String(shared));
  check(listed?.name === 'Geteilt' && listed.managers.join() === 'Admin' && listed.members === 2 && listed.boards === 0, `Arbeitsbereich: Liste der Administration → ${JSON.stringify(listed)}`);
  await admin.json('DELETE', `/api/workspaces/${shared}`);

  // Vorgabe der Administration, Protokoll, Löschen
  await admin.json('PUT', '/api/admin/settings', { collab: { teamCreation: 'admins' } });
  check((await owner.call('POST', '/api/workspaces', { name: 'x' })).status === 403, 'Arbeitsbereich: anlegen trotz Vorgabe');
  await admin.json('PUT', '/api/admin/settings', { collab: { teamCreation: 'all', activityFeed: false } });
  await place(owner, id);
  const last = await pollClient(viewer, url);
  await owner.json('DELETE', ws);
  check((await last.next()).includes('"reload"') && (await roleAt(viewer)) === null && (await owner.call('GET', url)).status === 200, 'Arbeitsbereich: Löschen');
  for (const e of ['workspace_member_changed', 'workspace_board_added', 'workspace_board_removed', 'workspace_removed']) {
    const entry = await auditEntry(admin, e, (x) => String(x.details?.workspace) === String(wid));
    check(entry && !JSON.stringify(entry.details).includes(mark), `Arbeitsbereich: Protokoll ${e}`);
  }
  // Gegenstand für den Durchlauf aller Routen. Die zweite Person hat am Board ohnehin „Ansehen“.
  ids.workspace = (await people.owner.json('POST', '/api/workspaces', { name: `Durchlauf ${SECRET.template}` })).id;
  const at = `/api/workspaces/${ids.workspace}`;
  ids.section = (await people.owner.json('POST', `${at}/sections`, { name: 'Abschnitt' })).id;
  ids.wsMember = (await people.owner.json('POST', `${at}/members`, { email: 'extern1@example.org', role: 'viewer' })).id;
}

// Arbeitsbereiche: Meldungen an Besitzer, Prüfwert der Vorschau, Sperren und Umfang der Abfragen
async function workspaceDetails(people) {
  const db = require('../lib/db'), notify = require('../lib/notify'), boards = require('../lib/boards');
  const { admin } = people, who = {}, ids = {}, mark = {};
  for (const n of ['leitung', 'besitz', 'mitbesitz', 'gast', 'neu']) {
    mark[n] = `MARKE-RAUM-${n}-${Math.random().toString(36).slice(2, 8)}`;
    ids[n] = String((await admin.json('POST', '/api/admin/users', { name: mark[n], email: `raum-${n}@example.org`, password: PASSWORD, role: 'user' })).id);
    who[n] = await login(new Person(n), `raum-${n}@example.org`);
  }
  const { leitung: lead, besitz: boss, mitbesitz: co, neu: fresh } = who;
  // „besitz“ und „gast“ sind Externe desselben Teams und sollen einander nicht sehen, „neu“ ist einfaches Mitglied
  const team = (await lead.json('POST', '/api/teams', { name: 'Raumleute' })).id;
  const join = async (n, role) => {
    await lead.json('POST', `/api/teams/${team}/invitations`, { email: `raum-${n}@example.org`, role });
    await who[n].json('POST', `/api/team-invitations/${team}/accept`);
  };
  await join('besitz', 'external');
  await join('gast', 'external');
  await join('neu', 'member');
  const ws = `/api/workspaces/${(await lead.json('POST', '/api/workspaces', { name: 'Meldungen' })).id}`;
  const add = async (target, role) => (await lead.json('POST', `${ws}/members`, { ...target, role })).id;
  const see = (p, b, w = ws) => p.json('GET', `${w}/boards/${b}/preview`);
  const place = async (p, b, w = ws) => p.call('POST', `${w}/boards`, { boardId: b, stand: (await see(p, b, w)).stand });
  await add({ userId: ids.besitz }, 'editor');
  const [one, two] = [await ownBoard(boss, 'Eins von Besitz'), await ownBoard(boss, 'Zwei von Besitz')], third = await ownBoard(lead, 'Von der Leitung');
  await boss.json('POST', `${one.url}/members`, { email: 'raum-mitbesitz@example.org', role: 'editor', notify: false });
  await boss.json('PATCH', `${one.url}/members/${ids.mitbesitz}`, { role: 'owner' });

  // Prüfwert: gilt für diese Person, dieses Board und den Ort, an dem es liegt
  const [a, b, c] = [await see(boss, one.id), await see(boss, one.id), await see(boss, two.id)];
  check(a.stand && a.stand === b.stand && a.stand !== c.stand, 'Vorschau: Prüfwert unabhängig vom Board');
  const other = `/api/workspaces/${(await boss.json('POST', '/api/workspaces', { name: 'Zweiter' })).id}`, early = (await see(boss, one.id, other)).stand;
  check((await place(boss, one.id)).status === 201 && (await place(boss, two.id)).status === 201 && (await place(lead, third.id)).status === 201, 'Meldungen: Boards hineinlegen');
  const old = await boss.call('POST', `${other}/boards`, { boardId: one.id, stand: early });
  check(old.status === 409 && old.text.includes('people_changed'), `Vorschau: anderer Ort des Boards nicht bemerkt → ${old.status}`);

  const told = async (p) => (await p.json('GET', '/api/notifications')).items.filter((n) => n.kind === 'workspace_access');
  check(!(await told(boss)).length && !(await told(co)).length, 'Meldungen: schon vor jeder Änderung');
  const direct = await add({ userId: ids.neu }, 'viewer');
  let [mine, theirs] = [await told(boss), await told(co)];
  check(mine.length === 1 && mine[0].actor === mark.leitung && mine[0].people.map((x) => `${x.name}:${x.role}`).join() === `${mark.neu}:viewer` && mine[0].workspace.name === 'Meldungen' && mine[0].workspace.member, `Meldungen: Besitzer mit zwei Boards → ${JSON.stringify(mine)}`);
  check(theirs.length === 1 && !theirs[0].workspace.member && theirs[0].workspace.boardId === one.id, `Meldungen: Mitbesitzer → ${JSON.stringify(theirs)}`);
  check(!(await told(lead)).length && !(await told(fresh)).length, 'Meldungen: an die handelnde oder eine unbeteiligte Person');
  await lead.json('PATCH', `${ws}/members/${direct}`, { role: 'editor' });
  mine = await told(boss);
  check(mine.length === 1 && mine[0].people.length === 1 && mine[0].people[0].role === 'editor', `Meldungen: Hochstufen → ${JSON.stringify(mine)}`);
  await boss.json('POST', '/api/notifications/read', { all: true });
  await lead.json('PATCH', `${ws}/members/${direct}`, { role: 'viewer' });
  check((await told(boss)).length === 1, 'Meldungen: Herabstufen gemeldet');
  // Andere Externe ohne Namen, für alle übrigen mit Namen. Ein Team steht mit seinem Namen da
  await add({ userId: ids.gast }, 'viewer');
  const crew = await add({ teamId: team }, 'commenter');
  mine = (await told(boss)).filter((n) => !n.read);
  theirs = await told(co);
  check(mine.length === 1 && mine[0].people.map((x) => `${x.name}:${x.team}:${x.role}`).join() === 'Raumleute:true:commenter,null:false:viewer', `Meldungen: Team und Externe → ${JSON.stringify(mine)}`);
  check(!(await boss.call('GET', '/api/notifications')).text.includes(mark.gast) && theirs.length === 1 && theirs[0].people.some((x) => x.name === mark.gast), 'Meldungen: Name einer externen Person');
  // Ohne eigenes Board im Arbeitsbereich verschwindet die Meldung
  await boss.json('DELETE', `${ws}/boards/${one.id}`);
  check(!(await told(co)).length && (await told(boss)).length === 2, 'Meldungen: nach dem Herausnehmen');

  // Ausscheiden aus dem Team, während ein Board hineinkommt: Danach öffnet die Person es nicht, und nichts verklemmt sich
  await lead.json('DELETE', `${ws}/members/${direct}`);
  for (let i = 0; i < 4; i++) {
    const { stand } = await see(boss, one.id);
    const [put, out] = await Promise.all([boss.call('POST', `${ws}/boards`, { boardId: one.id, stand }), lead.call('DELETE', `/api/teams/${team}/members/${ids.neu}`)]);
    check([201, 409].includes(put.status) && out.status === 200 && (await fresh.call('GET', one.url)).status === 403, `Team verlassen beim Hineinlegen → ${put.status} ${out.status}`);
    if (put.status === 201) await boss.json('DELETE', `${ws}/boards/${one.id}`);
    await join('neu', 'member');
  }
  // Wechsel zu „extern“ trennt offene Boards aus dem Arbeitsbereich
  const live = await pollClient(fresh, two.url);
  await lead.json('PATCH', `/api/teams/${team}/members/${ids.neu}`, { role: 'external' });
  check((await live.next()).includes('"reload"') && (await fresh.call('GET', two.url)).status === 403, 'Team: Rolle Extern beendet den Zugriff nicht sofort');

  // Konto löschen, während sich Mitglieder ändern: keine Verklemmung
  await add({ email: 'raum-mitbesitz@example.org' }, 'manager');
  await join('mitbesitz', 'member');
  const both = await Promise.all([admin.call('DELETE', `/api/admin/users/${ids.mitbesitz}`), lead.call('PATCH', `${ws}/members/${crew}`, { role: 'editor' }), lead.call('PATCH', `/api/teams/${team}/members/${ids.neu}`, { role: 'member' })]);
  check(both.every((x) => x.status === 200), `Konto löschen neben anderen Änderungen → ${both.map((x) => x.status)}`);

  // Mit dem Team endet seine Mitgliedschaft im Arbeitsbereich, das steht im Protokoll
  await lead.json('DELETE', `/api/teams/${team}`);
  const gone = await auditEntry(admin, 'workspace_member_changed', (e) => String(e.details?.team) === String(team) && e.details.reason === 'team');
  check(gone && ws.endsWith('/' + gone.details.workspace) && gone.details.from === 'editor' && !gone.details.to, `Team gelöscht: Protokoll → ${JSON.stringify(gone?.details)}`);
  check((await boss.call('GET', '/api/admin/workspaces')).status === 403, 'Liste der Arbeitsbereiche ohne Administration');

  // Umfang: Mit 2000 Arbeitsbereichen und je 20000 Mitgliedschaften liest keine Abfrage zu einem Board oder einer Person alle. Wird zurückgerollt.
  const undo = new Error('zurück'), real = { query: db.query, one: db.one };
  await db.tx(async (tx) => {
    const base = 900000000;
    await tx.query(`INSERT INTO users (id, username, email, password_hash, role, email_verified_at) SELECT ${base} + g, 'menge' || g, 'menge' || g || '@example.org', 'x', 'user', now() FROM generate_series(1, 2000) g`);
    for (const t of ['teams', 'workspaces']) await tx.query(`INSERT INTO ${t} (id, name) SELECT ${base} + g, 'Menge ' || g FROM generate_series(1, 2000) g`);
    await tx.query(`INSERT INTO team_members (team_id, user_id, role) SELECT ${base} + g, ${base} + 1 + (g * 7 + k * 13) % 2000, 'member' FROM generate_series(1, 2000) g, generate_series(1, 10) k`);
    await tx.query(`INSERT INTO workspace_members (workspace_id, user_id, role) SELECT ${base} + g, ${base} + 1 + (g * 11 + k * 17) % 2000, 'viewer' FROM generate_series(1, 2000) g, generate_series(1, 10) k`);
    await tx.query(`INSERT INTO workspace_members (workspace_id, team_id, role) SELECT ${base} + g, ${base} + g, 'editor' FROM generate_series(1, 2000) g`);
    await tx.query(`INSERT INTO workspace_boards (board_id, workspace_id) VALUES ($1, ${base} + 5)`, [one.id]);
    for (const t of ['users', 'teams', 'team_members', 'workspaces', 'workspace_members', 'workspace_boards']) await tx.query('ANALYZE ' + t);
    const read = { rows: 0 };
    const count = (n) => {
      if (['workspace_members', 'team_members'].includes(n['Relation Name'])) read.rows += (n['Actual Rows'] + (n['Rows Removed by Filter'] || 0)) * n['Actual Loops'];
      (n.Plans || []).forEach(count);
    };
    db.query = async (text, params) => {
      if (!/^\s*(SELECT|WITH)\b/.test(text)) return real.query(text, params); // Zeitgeber der geladenen Module schreiben an der Transaktion vorbei
      const plan = (await tx.query('EXPLAIN (ANALYZE, FORMAT JSON) ' + text, params)).rows[0]['QUERY PLAN'];
      count(plan[0].Plan);
      return tx.query(text, params);
    };
    db.one = async (text, params) => (await db.query(text, params)).rows[0] || null;
    try {
      const someone = { id: base + 60, role: 'user' };
      for (const [what, run, fits] of [
        ['Personen eines Boards', () => notify.boardPeople(one.id), (x) => x.length >= 15],
        ['Rolle am Board', () => boards.access(one.id, someone), (x) => !!x.board],
        ['Meldungen', () => notify.list(ids.besitz), (x) => x.items.length > 0],
        ['Suche', () => require('../lib/search').accessible(someone), (x) => Array.isArray(x)],
      ]) {
        read.rows = 0;
        const out = await run();
        check(fits(out), `Umfang, ${what}: Gegenprobe ohne Ergebnis`);
        console.log(`Mitgliedschaften gelesen, ${what}: ${read.rows} von 42000`);
        check(read.rows < 4000, `Umfang, ${what}: liest ${read.rows} Mitgliedschaften`);
      }
    } finally {
      Object.assign(db, real);
    }
    throw undo;
  }).catch((e) => {
    if (e !== undo) throw e;
  });
  await lead.json('DELETE', ws);
}

// Team nach E-Mail-Domain: nur bestätigte Adressen, nur die genannte Domain, nur als Mitglied, und wer ging oder gehen musste, kommt nicht zurück
async function teamDomains(people) {
  const { admin, owner, stranger } = people;
  const auth = require('../lib/auth'), db = require('../lib/db'), join = require('../lib/team-join');
  const team = (await owner.json('POST', '/api/teams', { name: 'Domainteam' })).id;
  const post = (p, body) => p.call('POST', '/api/admin/team-domains', { teamId: team, ...body });
  for (const bad of ['*.firma.example', '1.2.3.4', 'firma', '', 'a b.example', 'x@firma.example', null, 5, {}, 'a..example']) check((await post(admin, { domain: bad })).status === 400, `Teamdomain: ${JSON.stringify(bad)} angenommen`);
  check((await post(owner, { domain: 'firma.example' })).status === 403, 'Teamdomain: Team-Verwaltung legt sie selbst fest');
  const open = await post(admin, { domain: 'GMail.com' });
  check(open.status === 409 && open.text.includes('public_domain'), `Teamdomain: öffentlicher Anbieter ohne Rückfrage → ${open.status}`);
  check((await post(admin, { domain: 'mailinator.com', allowPublic: true })).status === 400, 'Teamdomain: Wegwerf-Anbieter');
  check((await post(admin, { domain: 'gmail.com', allowPublic: true })).status === 201, 'Teamdomain: öffentlicher Anbieter nach Rückfrage');
  await admin.json('DELETE', `/api/admin/team-domains/${team}/gmail.com`);
  for (const d of [' @Firma.example ', 'bücher.example']) check((await post(admin, { domain: d })).status === 201, `Teamdomain: ${d}`);
  check((await post(admin, { domain: 'FIRMA.example' })).status === 409, 'Teamdomain: doppelt');
  check((await post(admin, { teamId: '999999', domain: 'firma.example' })).status === 404, 'Teamdomain: Team gibt es nicht');
  const listed = (await admin.json('GET', '/api/admin/team-domains')).domains.filter((d) => d.teamId === String(team)).map((d) => d.domain);
  check(listed.join() === 'firma.example,xn--bcher-kva.example', `Teamdomain: Liste ${listed}`);

  const hash = await auth.hashPassword(PASSWORD);
  const add = async (email, { verified = true, status = 'active', role = 'user' } = {}) => String((await db.one(`INSERT INTO users (username, email, display_name, password_hash, role, status, color, email_verified_at)
    VALUES ('Domain', $1, 'Domain', $2, $3, $4, '#4262ff', $5) RETURNING id`, [email, hash, role, status, verified ? new Date() : null])).id);
  const roleOf = async (uid) => (await db.one('SELECT role FROM team_members WHERE team_id = $1 AND user_id = $2', [team, uid]))?.role || null;
  const outside = [['a@sub.firma.example'], ['a@firma.example.boese.example'], ['a@boesefirma.example'], ['a@firma.example@boese.example'], ['a@boese.example@firma.example'], ['a@xn--bcher-kva.example.org'],
    ['unbestaetigt@firma.example', { verified: false }], ['wartet@firma.example', { status: 'pending' }], ['gesperrt@firma.example', { status: 'disabled' }]];
  for (const [email, opts] of outside) {
    const uid = await add(email, opts);
    await join.autoJoin(uid);
    check((await roleOf(uid)) === null, `Teamdomain: ${email} ${JSON.stringify(opts || {})} aufgenommen`);
  }
  // Beim Bereinigen würde daraus die Domain der Firma; gespeichert ist aber etwas anderes
  for (const odd of ['fir\u00adma.example', 'firma\u200b.example', 'ｆｉｒｍａ.example', 'firma。example', 'firma．example', 'firma.example ', ' firma.example', 'firma.example\n', 'bu\u0308cher.example', 'ﬁrma.example']) {
    const uid = await add(`v@${odd}`);
    await join.autoJoin(uid);
    check(join.domainOf(`v@${odd}`) === null && (await roleOf(uid)) === null, `Teamdomain: ${JSON.stringify(odd)} zählt als Firmendomain`);
  }
  for (const email of ['a@bücher.example', 'b@BÜCHER.example', 'c@xn--bcher-kva.example', 'd@XN--BCHER-KVA.example', 'e@Firma.Example']) {
    const uid = await add(email);
    await join.autoJoin(uid);
    check((await roleOf(uid)) === 'member', `Teamdomain: ${email} nicht aufgenommen`);
  }

  // Über die echte Anmeldung, auch für Verwaltende der Installation nur als Mitglied
  const inside = await add('neu@firma.example'), chief = await add('chefin@firma.example', { role: 'admin' });
  check((await roleOf(inside)) === null, 'Teamdomain: vor der Anmeldung schon Mitglied');
  const neu = await login(new Person('neu'), 'neu@firma.example');
  await login(new Person('chefin'), 'chefin@firma.example');
  check((await roleOf(inside)) === 'member' && (await roleOf(chief)) === 'member', 'Teamdomain: Anmeldung nimmt nicht als Mitglied auf');
  check((await neu.json('GET', '/api/teams')).teams.some((t) => t.id === String(team)), 'Teamdomain: Team fehlt in der eigenen Liste');
  check(await auditEntry(admin, 'team_joined', (e) => e.details?.team === String(team) && e.details.via === 'domain'), 'Teamdomain: Sicherheitsprotokoll');
  const seen = await neu.json('GET', `/api/teams/${team}`);
  check(!seen.domains.length && (await owner.json('GET', `/api/teams/${team}`)).domains.length === 2, 'Teamdomain: Mitglied sieht die Zuordnung, oder die Verwaltung nicht');
  // Ob es ein Team gibt, erfährt niemand, der nicht dazugehört: überall dieselbe Antwort wie bei einem unbekannten
  const crewFolder = (await owner.json('POST', '/api/folders', { name: 'Teamordner', teamId: team })).id;
  for (const [m, path, body] of [['GET', ''], ['PATCH', '', { name: 'x' }], ['DELETE', ''], ['POST', '/invitations', { email: 'a@example.org' }], ['GET', '/links'], ['DELETE', `/members/${people.ids.stranger}`]]) {
    const [real, none] = await Promise.all([team, '999999999'].map((t) => stranger.call(m, `/api/teams/${t}${path}`, body)));
    check(real.status === 404 && real.status === none.status && real.text === none.text, `Team: Fremde unterscheiden ${m} ${path} → ${real.status} ${none.status}`);
  }
  const [real, none] = await Promise.all([crewFolder, '999999999'].map((f) => stranger.call('PATCH', `/api/folders/${f}`, { name: 'x' })));
  check(real.status === 404 && real.text === none.text, `Teamordner: Fremde unterscheiden → ${real.text} ${none.text}`);

  // Entfernt bzw. ausgetreten: Die nächste Anmeldung ändert nichts. Eine angenommene Einladung hebt das auf.
  await owner.json('DELETE', `/api/teams/${team}/members/${inside}`);
  await login(new Person('neu'), 'neu@firma.example');
  check((await roleOf(inside)) === null, 'Teamdomain: Entfernte kommen bei der nächsten Anmeldung zurück');
  await owner.json('POST', `/api/teams/${team}/invitations`, { email: 'neu@firma.example', role: 'member' });
  await neu.json('POST', `/api/team-invitations/${team}/accept`);
  check((await roleOf(inside)) === 'member', 'Teamdomain: Einladung nach dem Entfernen');
  await neu.json('DELETE', `/api/teams/${team}/members/${inside}`);
  await login(new Person('neu'), 'neu@firma.example');
  check((await roleOf(inside)) === null, 'Teamdomain: Ausgetretene kommen zurück');

  // Einladung offen, dann über die Domain beigetreten, dann entfernt: Die alte Einladung ist kein Weg zurück
  const late = await add('spaeter@firma.example');
  await owner.json('POST', `/api/teams/${team}/invitations`, { email: 'spaeter@firma.example', role: 'admin' });
  const spaeter = await login(new Person('spaeter'), 'spaeter@firma.example');
  check((await roleOf(late)) === 'member', 'Teamdomain: offene Einladung verleiht schon die Verwaltung');
  await owner.json('DELETE', `/api/teams/${team}/members/${late}`);
  check((await spaeter.call('POST', `/api/team-invitations/${team}/accept`)).status === 404 && (await roleOf(late)) === null, 'Teamdomain: zurück über eine alte Einladung');
  check(!(await db.query(`SELECT 1 FROM notifications WHERE user_id = $1 AND kind = 'team_invite'`, [late])).rows.length, 'Teamdomain: Benachrichtigung zur verfallenen Einladung bleibt');

  // Adresse bestätigt geändert: Die bestehende Mitgliedschaft bleibt, die neue Domain zählt sofort
  const moved = await add('umzug@anders.example');
  const umzug = await login(new Person('umzug'), 'umzug@anders.example');
  await db.query('UPDATE users SET pending_email = $2 WHERE id = $1', [moved, 'umzug@firma.example']);
  const token = await auth.createToken(moved, 'email-change', 24, 'umzug@firma.example');
  check((await roleOf(moved)) === null && (await umzug.call('POST', '/api/auth/verify', { token })).status === 200 && (await roleOf(moved)) === 'member', 'Teamdomain: nach bestätigter neuer Adresse');

  await admin.json('DELETE', `/api/admin/team-domains/${team}/firma.example`);
  const after = await add('danach@firma.example');
  await login(new Person('danach'), 'danach@firma.example');
  check((await roleOf(after)) === null && (await roleOf(moved)) === 'member', 'Teamdomain: nach dem Lösen');
  await db.query(`DELETE FROM users WHERE username = 'Domain'`);
  await owner.json('DELETE', `/api/teams/${team}`);
}

// Einladungslink eines Teams: nur Verwaltende erstellen ihn, Grenzen halten auch gleichzeitigen Anfragen stand, Abschalten widerruft alles
async function teamLinks(people) {
  const { admin, owner, editor, commenter, viewer, stranger, anon, guest } = people;
  const db = require('../lib/db');
  const set = (teamLinks) => admin.json('PUT', '/api/admin/settings', { collab: { teamLinks } });
  const team = (await owner.json('POST', '/api/teams', { name: `Linkteam ${SECRET.concealed}` })).id, url = `/api/teams/${team}/links`;
  const make = async (body = {}, p = owner) => (await p.json('POST', url, body)).path.split('#')[1];
  const join = (p, token) => p.call('POST', '/api/team-links/join', { token });
  const info = (p, token) => p.call('POST', '/api/team-links/info', { token });
  const roles = async () => Object.fromEntries((await db.query('SELECT user_id, role FROM team_members WHERE team_id = $1', [team])).rows.map((r) => [r.user_id, r.role]));
  const kick = (p) => owner.json('DELETE', `/api/teams/${team}/members/${people.ids[p.name]}`);
  const forget = () => db.query('DELETE FROM team_left WHERE team_id = $1', [team]);

  check((await owner.call('POST', url, {})).status === 403, 'Teamlink: ohne Einschalten möglich');
  await set(true);
  for (const bad of [{ days: 0 }, { days: 91 }, { days: 1.5 }, { days: '7' }, { maxUses: 0 }, { maxUses: 501 }, { maxUses: 'x' }]) check((await owner.call('POST', url, bad)).status === 400, `Teamlink: ${JSON.stringify(bad)} angenommen`);
  const token = await make({ days: 1, maxUses: 2 });
  const row = await db.one('SELECT * FROM team_links WHERE team_id = $1', [team]);
  check(/^[\w-]{32}$/.test(token) && !JSON.stringify(row).includes(token) && !(await owner.call('GET', url)).text.includes(token), 'Teamlink: Kennung steht im Klartext in der Datenbank oder der Liste');
  check(!JSON.stringify((await admin.json('GET', '/api/admin/audit?event=team_link_created')).entries).includes(token), 'Teamlink: Kennung steht im Sicherheitsprotokoll');

  // Vor dem Beitritt: ohne Konto nichts, mit Konto Name des Teams, erraten geht nicht
  for (const p of [anon, guest]) for (const call of [info, join]) {
    const r = await call(p, token);
    check([401, 403].includes(r.status) && !r.text.includes(SECRET.concealed), `Teamlink: ${p.name} → ${r.status}`);
  }
  const page = await anon.call('GET', '/join');
  check(page.status === 200 && !page.text.includes(SECRET.concealed), 'Teamlink: Seite ohne Anmeldung');
  for (const bad of ['x'.repeat(32), '', null, 5, {}, token.slice(1), row.token_hash]) check((await info(stranger, bad)).status === 404 && (await join(stranger, bad)).status === 404, `Teamlink: ${JSON.stringify(bad)} gilt`);
  const before = await info(editor, token);
  check(before.status === 200 && JSON.parse(before.text).member === false && !(await roles())[people.ids.editor], 'Teamlink: Ansehen allein tritt schon bei');

  check((await join(editor, token)).status === 200 && (await roles())[people.ids.editor] === 'member', 'Teamlink: Beitritt');
  check(JSON.parse((await join(editor, token)).text).already === true && (await owner.json('GET', url)).links[0].uses === 1, 'Teamlink: zweiter Beitritt derselben Person zählt');
  for (const p of [editor, stranger, anon]) for (const [m, u, b] of [['GET', url], ['POST', url, {}], ['DELETE', `${url}/${row.id}`]]) check([401, 403, 404].includes((await p.call(m, u, b)).status), `Teamlink: ${p.name} verwaltet (${m})`);
  check(await auditEntry(admin, 'team_joined', (e) => e.details?.team === String(team) && e.details.via === 'link'), 'Teamlink: Sicherheitsprotokoll');

  // Ein Platz ist noch frei, drei kommen gleichzeitig
  const rush = await Promise.all([commenter, viewer, stranger].map((p) => join(p, token)));
  check(rush.filter((r) => r.status === 200).length === 1 && Object.keys(await roles()).length === 3, `Teamlink: Höchstzahl bei gleichzeitigen Beitritten ${rush.map((r) => r.status)}`);
  for (const p of [editor, commenter, viewer, stranger]) await kick(p).catch(() => {});

  // Entfernt: über keinen Link zurück; selbst ausgetreten schon
  const second = await make();
  const back = await join(editor, second);
  check(back.status === 403 && back.text.includes('team_removed') && !(await info(editor, second)).text.includes(SECRET.concealed), `Teamlink: Entfernte kommen zurück → ${back.status}`);
  await forget();
  await join(editor, second);
  await editor.json('DELETE', `/api/teams/${team}/members/${people.ids.editor}`);
  check((await join(editor, second)).status === 200, 'Teamlink: Ausgetretene kommen nicht zurück');

  // Wer nicht mehr verwaltet, dessen Links gelten nicht mehr
  await owner.json('PATCH', `/api/teams/${team}/members/${people.ids.editor}`, { role: 'admin' });
  const theirs = await make({}, editor);
  check((await info(viewer, theirs)).status === 200, 'Teamlink: Gegenprobe zweite Verwaltung');
  await owner.json('PATCH', `/api/teams/${team}/members/${people.ids.editor}`, { role: 'member' });
  check((await info(viewer, theirs)).status === 404, 'Teamlink: gilt nach dem Herabstufen weiter');
  await owner.json('PATCH', `/api/teams/${team}/members/${people.ids.editor}`, { role: 'admin' });
  check((await info(viewer, theirs)).status === 404, 'Teamlink: lebt wieder auf');
  await kick(editor);

  // Gesperrt und entsperrt, oder die Administration verloren und zurückbekommen: Der Link bleibt widerrufen, auf jedem Weg dorthin.
  // Verwaltet die Person das Team auch danach noch, gilt er weiter.
  const maker = await admin.json('POST', '/api/admin/users', { name: 'Linkgeber', email: 'linkgeber@example.org', password: PASSWORD, role: 'user' });
  const patch = (body) => admin.json('PATCH', `/api/admin/users/${maker.id}`, body);
  const inTeam = (role) => db.query(`INSERT INTO team_members (team_id, user_id, role) VALUES ($1, $2, $3) ON CONFLICT (team_id, user_id) DO UPDATE SET role = EXCLUDED.role`, [team, maker.id, role]);
  const link = async (uid, name) => {
    await db.query(`INSERT INTO team_links (team_id, token_hash, created_by, expires_at, max_uses) VALUES ($1, $2, $3, now() + interval '1 day', 5)`, [team, name, uid]);
    return async () => !(await db.one('SELECT revoked_at FROM team_links WHERE token_hash = $1', [name])).revoked_at;
  };
  await inTeam('admin');
  let open = await link(maker.id, 'probe-sperre');
  await patch({ name: 'Linkgeber 2' });
  check(await open(), 'Teamlink: Gegenprobe, Umbenennen widerruft');
  // Aus einem Verzeichnis kommen auch Adressen ohne Punkt in der Domain: unverändert kein Hindernis, neu eingetragen schon
  await db.query('UPDATE users SET email = $2 WHERE id = $1', [maker.id, 'linkgeber@intranet']);
  check((await admin.call('PATCH', `/api/admin/users/${maker.id}`, { name: 'Linkgeber 3', email: 'linkgeber@intranet' })).status === 200 && (await admin.call('PATCH', `/api/admin/users/${maker.id}`, { email: 'andere@intranet' })).status === 400, 'Verwaltung: interne Adresse');
  await db.query('UPDATE users SET email = $2, email_verified_at = NULL WHERE id = $1', [maker.id, 'Linkgeber@intranet']);
  const same = await admin.call('PATCH', `/api/admin/users/${maker.id}`, { name: 'Linkgeber 3', email: 'Linkgeber@intranet' }), kept = await db.one('SELECT email, email_verified_at AS at FROM users WHERE id = $1', [maker.id]);
  check(same.status === 200 && kept.email === 'Linkgeber@intranet' && kept.at === null, `Verwaltung: Großschreibung zählt als neue Adresse → ${same.status} ${JSON.stringify(kept)}`);
  await patch({ status: 'disabled' });
  await patch({ status: 'active' });
  check(!(await open()), 'Teamlink: lebt nach Sperren und Entsperren auf');
  open = await link(maker.id, 'probe-beides');
  await patch({ role: 'admin' });
  await patch({ role: 'user' });
  check(await open(), 'Teamlink: widerrufen, obwohl die Person das Team weiter verwaltet');
  await patch({ role: 'admin' });
  await inTeam('member');
  await patch({ role: 'user' });
  await patch({ role: 'admin' });
  check(!(await open()), 'Teamlink: lebt mit der Admin-Rolle auf');
  await admin.json('DELETE', `/api/admin/users/${maker.id}`);
  // Rolle aus einer Gruppe des Anmeldedienstes
  const identity = require('../lib/identity');
  const group = (isAdmin) => identity.resolve(null, { provider: 'oidc', externalId: 'gruppe-1', email: 'gruppe@example.org', emailVerified: true, name: 'Gruppe', isAdmin });
  const boss = await group(true);
  open = await link(boss.id, 'probe-gruppe');
  check(boss.role === 'admin' && (await open()), 'Teamlink: Gegenprobe Gruppe');
  await group(false);
  await group(true);
  check(!(await open()), 'Teamlink: lebt mit der Gruppe auf');
  await db.query('DELETE FROM users WHERE id = $1', [boss.id]);

  // Abgelaufene und verbrauchte verdrängen keine gültigen
  await db.query(`INSERT INTO team_links (team_id, token_hash, created_by, expires_at, max_uses) SELECT $1, 'alt-' || g, $2, now() - interval '1 day', 5 FROM generate_series(1, 60) g`, [team, people.ids.owner]);
  const made = await Promise.all(Array.from({ length: 14 }, () => owner.call('POST', url, {})));
  const list = (await owner.json('GET', url)).links;
  check(made.filter((r) => r.status === 201).length === 9 && list.filter((l) => l.valid).length === 10 && list.slice(0, 10).every((l) => l.valid) && list.length <= 50, `Teamlink: Grenze ${made.map((r) => r.status)}`);

  // Abschalten, während jemand anlegt oder beitritt: Beide warten auf die Entscheidung und scheitern dann
  const c = await db.pool.connect();
  let early = 0;
  try {
    await c.query('BEGIN');
    await c.query(`UPDATE settings SET value = value || '{"teamLinks": false}' WHERE key = 'collab'`);
    await db.query('DELETE FROM team_links WHERE team_id = $1 AND token_hash LIKE $2', [team, 'alt-%']);
    const open = [owner.call('POST', url, { days: 2 }), join(viewer, second)].map((x) => x.then((r) => (early++, r)));
    await new Promise((r) => setTimeout(r, 500));
    const waited = early === 0;
    await c.query('COMMIT');
    const results = await Promise.all(open);
    check(waited && results.every((r) => r.status === 403) && !(await roles())[people.ids.viewer], `Teamlink: Wettlauf mit dem Abschalten ${results.map((r) => r.status)}`);
  } finally {
    c.release();
  }
  await set(false);
  await set(true);
  check((await info(viewer, second)).status === 404 && !(await owner.json('GET', url)).links.length, 'Teamlink: lebt nach dem Wiedereinschalten auf');
  const last = await make();
  const lid = (await owner.json('GET', url)).links[0].id;
  await owner.json('DELETE', `${url}/${lid}`);
  check((await join(viewer, last)).status === 404 && (await owner.call('DELETE', `${url}/${lid}`)).status === 404, 'Teamlink: gesperrt');
  await set(false);
  await owner.json('DELETE', `/api/teams/${team}`);
}

// Erscheinungsbild: Vor der Anmeldung nur Logo und Farben, unbrauchbare Eingaben lehnt der Server ab
async function branding(people, ids) {
  const { admin, owner, guest, anon, stranger } = people;
  // Ein ganzes Formular braucht den Stand, auf dem es beruht
  const put = async (branding, p = admin) => p.call('PUT', '/api/admin/settings', { branding, stands: (await admin.json('GET', '/api/admin/settings')).stands });
  check((await anon.call('GET', '/api/branding/logo')).status === 404, 'Erscheinungsbild: Logo ohne Logo');
  const huge = Buffer.from(PNG.split(',')[1], 'base64');
  huge.writeUInt32BE(30000, 16);
  const svg = `data:image/svg+xml;base64,${Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"><script>1</script></svg>').toString('base64')}`;
  for (const logo of [svg, 'https://a.example/x.png', PNG.replace('image/png', 'image/jpeg'), PNG + 'AAAA'.repeat(110000), `data:image/png;base64,${huge.toString('base64')}`, 'x', [PNG], 5]) check((await put({ logo })).status === 400, `Erscheinungsbild: Logo ${JSON.stringify(logo).slice(0, 60)} angenommen`);
  for (const helpUrl of ['javascript:alert(1)', 'data:text/html,x', '//a.example', 'https://u:p@a.example/', 'https://a.example/\u202e', `https://a.example/${'x'.repeat(600)}`]) check((await put({ helpUrl })).status === 400, `Erscheinungsbild: Hilfe ${helpUrl.slice(0, 40)} angenommen`);
  for (const bad of [{ headerColor: 'red' }, { headerColor: '#fff;x' }, { banner: 'x'.repeat(1001) }, { banner: 'x\n'.repeat(11) + 'x' }]) check((await put(bad)).status === 400, `Erscheinungsbild: ${JSON.stringify(bad).slice(0, 50)} angenommen`);
  check((await put({ banner: 'x' }, owner)).status === 403, 'Erscheinungsbild: ohne Administration änderbar');
  const banner = `Hallo\u202e\ud800 ${SECRET.concealed}\nzweite Zeile`;
  check((await put({ logo: PNG, headerColor: '#1F3A5F', banner, helpUrl: `https://hilfe.example.org/${SECRET.concealed}`, helpLabel: 'Hil\u200bfe' })).status === 200, 'Erscheinungsbild: Gegenprobe');
  const config = await anon.json('GET', '/api/config');
  check(config.branding.headerColor === '#1f3a5f' && /^\/api\/branding\/logo\?v=[0-9a-f]{16}$/.test(config.branding.logo) && !JSON.stringify(config).includes(SECRET.concealed), `Erscheinungsbild: vor der Anmeldung ${JSON.stringify(config.branding)}`);
  const logo = await fetch(BASE + config.branding.logo);
  check(logo.status === 200 && logo.headers.get('content-type') === 'image/png' && logo.headers.get('x-content-type-options') === 'nosniff' && /sandbox/.test(logo.headers.get('content-security-policy')), 'Erscheinungsbild: Auslieferung des Logos');
  check((await anon.call('GET', '/api/auth/branding')).status === 401 && (await guest.call('GET', '/api/auth/branding')).text === '{}', 'Erscheinungsbild: Willkommenstext ohne Konto');
  const mine = await stranger.json('GET', '/api/auth/branding');
  check(mine.banner === `Hallo ${SECRET.concealed}\nzweite Zeile` && mine.help.label === 'Hilfe', `Erscheinungsbild: ${JSON.stringify(mine)}`);
  // Das Logo bleibt für den Durchlauf stehen, der Text mit der Marke nicht
  await put({ banner: '', helpUrl: '', helpLabel: '', headerColor: '' });
  check(!!ids && (await anon.json('GET', '/api/config')).branding.logo !== null, 'Erscheinungsbild: Logo verschwindet mit dem Text');
}

// Abmeldung nach Untätigkeit: Der Server zählt nur gemeldete Eingaben, beendet Sitzungen selbst und ändert ohne die Regel nichts
async function idleSignOut(people) {
  const { admin, owner, viewer, guest } = people;
  const auth = require('../lib/auth'), db = require('../lib/db');
  const minute = 60000;
  const of = (p) => auth.sha256(p.cookie.split('=')[1]);
  const age = (p, minutes) => db.query(`UPDATE sessions SET active_at = now() - $2::float8 * interval '1 minute' WHERE token_hash = $1`, [of(p), minutes]);
  const idle = async (p) => (await db.one('SELECT EXTRACT(EPOCH FROM now() - active_at)::float8 / 60 AS m FROM sessions WHERE token_hash = $1', [of(p)]))?.m;
  const header = async (p) => (await fetch(`${BASE}/api/auth/me`, { headers: { Cookie: p.cookie } })).headers.get('x-vibeboard-idle');
  const set = (security) => admin.json('PUT', '/api/admin/settings', { security });
  const gone = async (p) => {
    for (let i = 0; i < 60; i++) {
      if ((await p.call('GET', '/api/auth/me')).status === 401) return true;
      await new Promise((r) => setTimeout(r, 250));
    }
    return false;
  };
  const user = { role: 'user' };
  const limits = [[0, 0], [-5, 0], ['x', 0], [null, 0], [1, 5], [30, 30], [1e9, 1440]].filter(([v, want]) => auth.idleLimit(user, { idleMinutes: v }) !== want * minute);
  check(!limits.length && auth.idleLimit({ role: 'guest' }, { idleMinutes: 5 }) === 0 && auth.idleLimit({ role: 'guest' }, { idleMinutes: 5, idleGuests: true }) === 5 * minute, `Untätigkeit: Grenzen ${JSON.stringify(limits)}`);

  // Ausgangslage: aus. Auch wer seit Tagen nichts gemeldet hat, bleibt angemeldet, und es gibt keine Kopfzeile.
  for (const p of [admin, owner, viewer]) await age(p, 3 * 1440);
  check((await header(owner)) === null && (await auth.sweepIdle()) === 0 && (await owner.json('GET', '/api/auth/idle')).limit === 0, 'Untätigkeit: wirkt ohne Einschalten');
  const session = await login(new Person('untätig'), 'viewer@example.org');
  await age(guest, 3 * 1440);
  check((await set({ idleMinutes: 5 })).security.idleMinutes === 5, 'Untätigkeit: Einstellung');
  check((await owner.call('GET', '/api/auth/me')).status === 200 && (await admin.call('GET', '/api/auth/me')).status === 200, 'Untätigkeit: Einschalten meldet alle ab');
  check(/^300000;(29\d{4}|300000)$/.test(await header(owner) || ''), `Untätigkeit: Kopfzeile ${await header(owner)}`);

  // Gewöhnliche Anfragen verlängern nichts, eine gemeldete Eingabe schon, eine ältere Meldung kürzt nichts
  const { id, url } = await ownBoard(owner, 'Untätig');
  await age(owner, 3);
  const client = 'untaetig00000001';
  await owner.json('GET', `${url}/events?client=${client}&transport=poll`);
  await owner.json('POST', `${url}/ops`, { clientId: client, ops: [] });
  await owner.call('POST', `${url}/signal`, { clientId: client, kind: 'cursor', data: { x: 1, y: 1 } });
  for (const p of ['/api/auth/me', '/api/boards', '/api/notifications', '/api/auth/idle']) await owner.call('GET', p);
  check((await idle(owner)) >= 3, `Untätigkeit: Anfragen verlängern die Sitzung (${await idle(owner)})`);
  await owner.json('POST', '/api/auth/activity', { ago: 4 * minute });
  check((await idle(owner)) >= 3 && (await idle(owner)) < 3.5, 'Untätigkeit: ältere Eingabe verändert die Frist');
  const state = await owner.json('POST', '/api/auth/activity', { ago: minute });
  check((await idle(owner)) < 1.5 && (await idle(owner)) >= 1 && state.left > 3.5 * minute && state.left <= 4 * minute, `Untätigkeit: Eingabe zählt nicht (${JSON.stringify(state)})`);
  await owner.json('POST', '/api/auth/activity', { ago: -1e12 });
  check((await idle(owner)) >= 0, 'Untätigkeit: Zeitpunkt in der Zukunft');

  // Ablauf: Die offene Echtzeit-Verbindung endet, die Sitzung ist gelöscht, eine späte Meldung holt sie nicht zurück
  await owner.json('POST', `${url}/members`, { email: 'viewer@example.org', role: 'viewer' });
  const stream = await fetch(`${BASE}${url}/events?client=untaetig00000002`, { headers: { Cookie: session.cookie } });
  const reader = stream.body.getReader();
  const closed = (async () => {
    while (!(await reader.read()).done);
    return true;
  })().catch(() => true);
  await age(guest, 60);
  await age(session, 6);
  check((await session.json('POST', '/api/auth/activity', { ago: 0 })).left === 0, 'Untätigkeit: späte Meldung belebt die Sitzung');
  check(await gone(session), 'Untätigkeit: Sitzung läuft nicht ab');
  check((await Promise.race([closed, new Promise((r) => setTimeout(() => r(false), 3000))])) === true, 'Untätigkeit: Echtzeit-Verbindung bleibt offen');
  // Der Grund steht nur bei der eigenen Kennung, auch nachdem die Sitzung gelöscht ist, und führt zur Anmeldeseite ohne Weiterleitung
  const raw = (cookie, url) => fetch(BASE + url, { redirect: 'manual', headers: cookie ? { Cookie: cookie } : {} });
  const note = async (cookie) => (await raw(cookie, '/api/auth/me')).headers.get('x-vibeboard-idle');
  check((await note(session.cookie)) === 'ended' && (await note('')) === null && (await note(session.cookie.slice(0, -1) + (session.cookie.endsWith('A') ? 'B' : 'A'))) === null, 'Untätigkeit: Kennzeichen am Ende der Sitzung');
  const parted = await login(new Person('abgemeldet'), 'viewer@example.org'), was = parted.cookie;
  await parted.call('POST', '/api/auth/logout');
  check((await raw(was, '/api/auth/me')).status === 401 && (await note(was)) === null, 'Untätigkeit: Abmelden gilt als Untätigkeit');
  const goes = async (url) => (await raw(session.cookie, url)).headers.get('location');
  check((await goes('/board/x')) === '/login?idle=1&next=%2Fboard%2Fx' && (await goes('/login?next=%2F')) === '/login?next=%2F&idle=1' && (await goes('/login?idle=1')) === null, 'Untätigkeit: Weg zur Anmeldeseite');

  // Eine gehaltene Abfrage nennt die Restzeit bei der Antwort, nicht die von ihrem Beginn
  // Meldet sich dabei eines der Fenster von oben ab, kommt die Antwort früher: dann mit einem neuen Fenster noch einmal
  let told = NaN, waited = 0;
  for (let i = 0; i < 5 && waited < 2500; i++) {
    const slow = `untaetig0000010${i}`;
    await owner.json('GET', `${url}/events?client=${slow}&transport=poll`);
    await owner.json('POST', '/api/auth/activity', { ago: 0 });
    const from = Date.now();
    const held = raw(owner.cookie, `${url}/poll?client=${slow}`).then((res) => {
      waited = Date.now() - from;
      return res;
    });
    await new Promise((r) => setTimeout(r, 2600));
    await owner.json('GET', `${url}/events?client=untaetig0000020${i}&transport=poll`); // meldet sich an und weckt die Abfrage
    told = Number((await held).headers.get('x-vibeboard-idle').split(';')[1]);
  }
  check(waited >= 2500 && told <= 5 * minute - 2000, `Untätigkeit: Restzeit einer gehaltenen Abfrage ${told} nach ${waited} ms`);

  // Verkürzen: Wer unter der alten Regel noch Zeit hatte, behält davon so viel, wie die neue zulässt
  const leftOf = async (p) => (await p.json('GET', '/api/auth/idle')).left / minute;
  for (const [idleFor, want] of [[50, 5], [58, 2], [1, 5]]) {
    await set({ idleMinutes: 60 });
    await age(owner, idleFor);
    await set({ idleMinutes: 5 });
    const left = await leftOf(owner);
    check(Math.abs(left - want) < 0.2, `Untätigkeit: nach dem Verkürzen bei ${idleFor} Minuten bleiben ${left}`);
  }
  await owner.json('POST', '/api/auth/activity', { ago: 0 });

  check((await idle(session)) === undefined && (await viewer.call('GET', '/api/auth/me')).status === 200, 'Untätigkeit: Sitzung nicht gelöscht, oder eine andere derselben Person beendet');
  check(await auditEntry(admin, 'session_idle', (e) => JSON.stringify(e).includes('viewer')), 'Untätigkeit: Sicherheitsprotokoll');

  // Gäste nur auf Wunsch; beim Einbeziehen beginnt ihre Frist neu
  check((await guest.call('GET', '/api/auth/me')).status === 200 && (await header(guest)) === null, 'Untätigkeit: gilt ungefragt für Gäste');
  await set({ idleGuests: true });
  check((await header(guest)) !== null && (await idle(guest)) < 1, 'Untätigkeit: Einbeziehen der Gäste');
  await set({ idleGuests: false, idleMinutes: 0 });
  check((await header(owner)) === null, 'Untätigkeit: Abschalten');
  await owner.json('DELETE', `/api/boards/${id}`);
}

// Ein offenes Board nennt, für wen es geladen ist. Meldet sich im selben Browser jemand anderes an, der hier sogar bearbeiten darf, gilt nichts davon.
async function otherPersonInTab(people) {
  const { owner, editor, guest } = people;
  const { id, url } = await ownBoard(owner, 'MARKE-WECHSEL-3d1b');
  await owner.json('POST', `${url}/members`, { email: 'editor@example.org', role: 'editor' });
  const client = 'wechsel000000001';
  const as = async (p, uid, method, path, body) => {
    const r = await fetch(BASE + path, { method, headers: { 'X-Vibeboard': '1', 'Content-Type': 'application/json', Cookie: p.cookie, 'X-Vibeboard-User': String(uid) }, body: body && JSON.stringify(body) });
    return { status: r.status, text: await r.text() };
  };
  await editor.json('GET', `${url}/events?client=${client}&transport=poll`);
  const op = (n) => ({ clientId: client, ops: [{ op: 'upsert', el: { id: n, type: 'sticky', x: 0, y: 0, w: 100, h: 100, text: n, z: 1 } }] });
  const first = people.ids.owner, own = people.ids.editor;
  for (const [method, path, body] of [['POST', `${url}/ops`, op('fremd')], ['GET', `${url}/poll?client=${client}`], ['POST', `${url}/signal`, { clientId: client, kind: 'cursor', data: {} }], ['GET', url], ['PATCH', '/api/auth/me', { name: 'Falsch' }], ['POST', '/api/auth/activity', { ago: 0 }]]) {
    const r = await as(editor, first, method, path, body);
    check(r.status === 409 && r.text.includes('other_user') && !r.text.includes('MARKE-WECHSEL'), `Personenwechsel: ${method} ${path} → ${r.status}`);
  }
  for (const t of ['', '&transport=poll']) {
    const r = await editor.call('GET', `${url}/events?client=wechsel000000002&as=${first}${t}`);
    check(r.status === 409 && !r.text.includes('MARKE-WECHSEL'), `Personenwechsel: Stand über die Echtzeit${t} → ${r.status}`);
  }
  check((await as(guest, first, 'GET', '/api/auth/me')).status === 409, 'Personenwechsel: Gast');
  check((await as(editor, own, 'POST', `${url}/ops`, op('eigen'))).status === 200, 'Personenwechsel: Gegenprobe');
  const els = JSON.stringify((await editor.json('GET', `${url}/events?client=wechsel000000003&transport=poll&as=${own}`)).messages);
  check(els.includes('eigen') && !els.includes('fremd'), 'Personenwechsel: Änderung unter fremdem Namen');
  await owner.json('DELETE', `/api/boards/${id}`);
}

/* ---------------- Übersicht: Angaben zum Board, Export, Sammelaktionen ---------------- */

const myBoards = async (p) => {
  const d = await p.json('GET', '/api/boards');
  return [...d.owned, ...d.shared];
};

async function boardDesk(people) {
  const { admin, owner, editor, commenter, viewer, stranger, anon } = people;
  const { id, url } = await ownBoard(owner, 'Angaben', [{ id: 'fr', type: 'frame', x: 0, y: 0, w: 400, h: 300, title: 'F', stage: 'approved' }]);
  for (const role of ['editor', 'commenter', 'viewer']) await owner.json('POST', `${url}/members`, { email: `${role}@example.org`, role, notify: false });
  const patch = (p, body, u = url) => p.call('PATCH', u, body);
  // Beschreibung, Symbol, Status
  const mark = 'MARKE-BESCHREIBUNG-3e9c';
  check((await patch(editor, { description: `  ${mark}\u202e\u200b \ud800 zwei\n\nZeilen `, icon: '🚀', status: 'review' })).status === 200, 'Angaben: Bearbeitende dürfen nicht ändern');
  const seen = await viewer.json('GET', url), row = (await myBoards(viewer)).find((b) => b.id === id);
  for (const [where, b] of [['Board', seen], ['Übersicht', row]]) check(b.description === `${mark} zwei Zeilen` && b.icon === '🚀' && b.status === 'review', `Angaben: ${where} → ${JSON.stringify([b.description, b.icon, b.status])}`);
  for (const p of [viewer, commenter, stranger, anon]) check([401, 403].includes((await patch(p, { status: 'done' })).status), `Angaben: ${p.name} darf ändern`);
  for (const bad of [{ icon: 'ab' }, { icon: '😀😀' }, { icon: 5 }, { status: 'x' }, { status: 1 }, { description: 7 }, { description: 'x'.repeat(5000) }]) check((await patch(owner, bad)).status === 400, `Angaben: ${JSON.stringify(bad).slice(0, 60)} angenommen`);
  check(!(await stranger.call('GET', '/api/boards')).text.includes(mark), 'Angaben: Fremde sehen die Beschreibung');
  const copyId = (await viewer.json('POST', `${url}/duplicate`, {})).id, copy = await viewer.json('GET', `/api/boards/${copyId}`);
  const { hello } = await pollClient(viewer, `/api/boards/${copyId}`);
  check(copy.description === `${mark} zwei Zeilen` && copy.status === null && !hello.board.elements.fr.stage, 'Angaben: Kopie übernimmt die Beschreibung, aber keinen Status');
  await patch(owner, { status: null, icon: '' });
  check((await viewer.json('GET', url)).status === null, 'Angaben: Status lässt sich nicht entfernen');

  // Export: nur mit Kopierrecht und nur Sichtbares
  await owner.json('PATCH', url, { copyPolicy: 'editors' });
  check((await viewer.call('GET', `${url}/export`)).status === 403 && (await editor.json('GET', `${url}/export`)).elements.length === 1, 'Export: Kopierrecht');

  // Ansicht der Übersicht: je Person
  await viewer.json('PUT', '/api/me/dashboard', { layout: 'list' });
  await viewer.json('PUT', '/api/me/dashboard', { sort: 'visited' });
  check(JSON.stringify((await viewer.json('GET', '/api/boards')).prefs) === '{"layout":"list","sort":"visited"}' && (await editor.json('GET', '/api/boards')).prefs.layout === 'cards', 'Übersicht: Einstellung gilt nicht nur für einen selbst');
  for (const bad of [{ layout: 'x' }, { sort: ['name'] }]) check((await viewer.call('PUT', '/api/me/dashboard', bad)).status === 400, 'Übersicht: unbekannte Einstellung angenommen');

  // Sammelaktionen
  const bulk = (p, ids, body) => p.json('POST', '/api/boards/bulk', { ids, ...body });
  const a = (await ownBoard(owner, 'Sammel A')).id, b = (await ownBoard(owner, 'Sammel B')).id, foreignMark = 'MARKE-FREMDES-BOARD-6b1e', foreign = (await ownBoard(stranger, foreignMark)).id, none = 'gibtesnicht0001';
  for (const [action, body] of [['favorite', { on: true }], ['tags', { add: ['neu'] }], ['folder', { folderId: null }], ['team', { teamId: null }], ['archive', { on: true }], ['trash', {}]]) {
    const r = await owner.call('POST', '/api/boards/bulk', { ids: [a, foreign, none], action, ...body }), d = JSON.parse(r.text);
    check(!r.text.includes(foreignMark) && d.done.length === 0 && d.refused.length === 2 && d.refused[0].error === d.refused[1].error, `Sammelaktion ${action}: fremd und unbekannt → ${r.text.slice(0, 200)}`);
  }
  let state = (await myBoards(owner)).find((x) => x.id === a);
  check(!state.favorite && !state.tags.length && !state.archived, 'Sammelaktion: trotz Ablehnung etwas geändert');
  // Rolle zählt je Board, auch mit partial
  for (const [p, action, body, n] of [[viewer, 'favorite', { on: true }, 1], [viewer, 'tags', { add: ['x'] }, 0], [editor, 'tags', { add: ['Editor'] }, 1], [editor, 'archive', { on: true }, 0], [editor, 'trash', {}, 0], [editor, 'team', { teamId: null }, 0], [stranger, 'favorite', { on: true }, 0]]) {
    const d = await bulk(p, [id, none], { action, ...body, partial: true });
    check(d.done.length === n && d.refused.length === 2 - n, `Sammelaktion ${action} als ${p.name} → ${JSON.stringify(d)}`);
  }
  const part = await bulk(owner, [a, b, foreign], { action: 'tags', add: ['Neu'], remove: ['alt'], partial: true });
  check(part.done.length === 2 && part.refused.length === 1, 'Sammelaktion: mit den übrigen fortfahren');
  const many = await bulk(owner, [a], { action: 'tags', add: Array.from({ length: 8 }, (_, i) => `t${i}`) });
  check(many.done.length === 0 && (await myBoards(owner)).find((x) => x.id === a).tags.join() === 'Neu', 'Sammelaktion: Obergrenze der Schlagwörter');
  for (const bad of [{ ids: [], action: 'trash' }, { ids: Array(101).fill(a), action: 'favorite' }, { ids: ['../x'], action: 'trash' }, { ids: 'x', action: 'trash' }, { ids: [a], action: 'constructor' }, { ids: [a], action: 'team', teamId: '1', teamRole: 'owner' }, { ids: [a], action: 'tags' }]) {
    check([400, 404].includes((await owner.call('POST', '/api/boards/bulk', bad)).status), `Sammelaktion: angenommen ${JSON.stringify(bad).slice(0, 80)}`);
  }
  // Fremde Ordner und Teams
  const folder = (await stranger.json('POST', '/api/folders', { name: 'Fremd' })).id, team = (await stranger.json('POST', '/api/teams', { name: 'Fremdteam' })).id;
  for (const body of [{ action: 'folder', folderId: folder }, { action: 'team', teamId: team, teamRole: 'viewer' }]) check([403, 404].includes((await owner.call('POST', '/api/boards/bulk', { ids: [a], ...body })).status), `Sammelaktion: fremdes Ziel ${body.action}`);
  const mine = (await owner.json('POST', '/api/folders', { name: 'Sammelordner' })).id, crew = (await owner.json('POST', '/api/teams', { name: 'Sammelteam' })).id;
  await bulk(owner, [a, b], { action: 'folder', folderId: mine });
  await bulk(owner, [a, b], { action: 'team', teamId: crew, teamRole: 'viewer' });
  state = (await myBoards(owner)).filter((x) => [a, b].includes(x.id));
  check(state.length === 2 && state.every((x) => x.folders.includes(String(mine)) && x.team?.id === String(crew)), 'Sammelaktion: Ordner und Team');
  // Ohne Rolle bleibt sie, wie sie ist; ein Board, das neu dazukäme, braucht eine
  const c1 = (await ownBoard(owner, 'Sammel C')).id;
  const keep = await bulk(owner, [a, c1], { action: 'team', teamId: crew, teamRole: null });
  check(!keep.done.length && keep.refused.length === 1 && keep.refused[0].id === c1, `Sammelaktion: Team ohne Rolle → ${JSON.stringify(keep)}`);
  await bulk(owner, [a], { action: 'team', teamId: crew });
  check((await myBoards(owner)).find((x) => x.id === a).team.role === 'viewer', 'Sammelaktion: Rolle des Teams geändert');
  await bulk(owner, [a, b], { action: 'archive', on: true });
  check((await myBoards(owner)).filter((x) => [a, b].includes(x.id)).every((x) => x.archived) && (await bulk(owner, [a], { action: 'tags', add: ['x'] })).refused.length === 1, 'Sammelaktion: Archiv');
  check(await auditEntry(admin, 'board_archived', (e) => e.details?.board === b), 'Sammelaktion: Sicherheitsprotokoll');
  // Mitbesitzer legen nichts in den Papierkorb
  await owner.json('PATCH', `${url}/members/${people.ids.editor}`, { role: 'owner' });
  check((await bulk(editor, [id], { action: 'trash' })).refused.length === 1 && (await bulk(editor, [id], { action: 'archive', on: true })).done.length === 1, 'Sammelaktion: Rechte von Mitbesitzern');

  // Der Besitz wechselt, während das Löschen läuft: Es gilt der neue Stand
  const db = require('../lib/db'), c = await db.pool.connect();
  try {
    await c.query('BEGIN');
    await c.query('UPDATE boards SET owner_id = $2 WHERE id = $1', [a, people.ids.stranger]);
    let early = false;
    const open = bulk(owner, [a], { action: 'trash' }).then((r) => ((early = true), r));
    await new Promise((r) => setTimeout(r, 500));
    const waited = !early;
    await c.query('COMMIT');
    const r = await open;
    check(waited && r.done.length === 0 && !(await db.one('SELECT deleted_at FROM boards WHERE id = $1', [a])).deleted_at, `Sammelaktion: Wettlauf mit dem Besitzwechsel → ${JSON.stringify(r)}`);
  } finally {
    c.release();
  }
  check((await bulk(owner, [b], { action: 'trash' })).done.length === 1 && !(await myBoards(owner)).some((x) => x.id === b), 'Sammelaktion: Papierkorb');
}

async function membersBulk(people) {
  const { owner, editor, commenter, viewer, admin, stranger } = people;
  const { id, url } = await ownBoard(owner, 'Mitglieder'), uid = people.ids;
  for (const name of ['editor', 'commenter', 'viewer', 'stranger']) await owner.json('POST', `${url}/members`, { email: `${name}@example.org`, role: name === 'stranger' ? 'viewer' : name, notify: false });
  const send = (p, names, body) => p.call('POST', `${url}/members/bulk`, { userIds: names.map((n) => uid[n]), ...body });
  const roles = async () => Object.fromEntries((await owner.json('GET', `${url}/members`)).members.map((m) => [Object.keys(uid).find((k) => String(uid[k]) === m.id), m.role]));
  const same = async (what) => check(JSON.stringify(await roles()) === before, `Mitglieder gesammelt: ${what} hat etwas geändert`);
  let before = JSON.stringify(await roles());
  for (const p of [editor, commenter, viewer]) check((await send(p, ['stranger'], { role: 'editor' })).status === 403, `Mitglieder gesammelt: ${p.name} darf ändern`);
  check((await send(owner, ['viewer', 'owner'], { role: 'editor' })).status === 400, 'Mitglieder gesammelt: eigene Rolle');
  for (const body of [{ role: 'owner' }, { role: 'x' }, {}]) check((await send(owner, ['viewer'], body)).status === 400, `Mitglieder gesammelt: ${JSON.stringify(body)}`);
  for (const userIds of [[], 'x', ['x'], Array.from({ length: 201 }, (_, i) => i + 1)]) check((await owner.call('POST', `${url}/members/bulk`, { userIds, role: 'viewer' })).status === 400, 'Mitglieder gesammelt: Liste ungeprüft');
  await same('eine ungültige Anfrage');
  // Mitbesitzer: nicht an andere Mitbesitzer und nicht an den Besitzer
  await owner.json('PATCH', `${url}/members/${uid.editor}`, { role: 'owner' });
  await owner.json('PATCH', `${url}/members/${uid.commenter}`, { role: 'owner' });
  before = JSON.stringify(await roles());
  check((await send(editor, ['viewer', 'commenter'], { remove: true })).status === 403, 'Mitglieder gesammelt: Mitbesitzer entfernen einander');
  check((await send(editor, ['viewer', 'owner'], { remove: true })).status === 409, 'Mitglieder gesammelt: Besitzer ist kein Mitglied');
  await same('ein Mitbesitzer');
  check((await send(editor, ['viewer', 'stranger'], { role: 'commenter' })).status === 200 && (await roles()).viewer === 'commenter' && (await roles()).stranger === 'commenter', 'Mitglieder gesammelt: Rolle ändern');
  // Verwaltungsrecht endet, während die Sammeländerung läuft
  await owner.json('PATCH', `${url}/members/${uid.editor}`, { role: 'editor' });
  await owner.json('PATCH', url, { editorsManage: true });
  const db = require('../lib/db'), c = await db.pool.connect();
  try {
    await c.query('BEGIN');
    await c.query('UPDATE boards SET editors_manage = false WHERE id = $1', [id]);
    let early = false;
    const open = send(editor, ['viewer'], { remove: true }).then((r) => ((early = true), r));
    await new Promise((r) => setTimeout(r, 500));
    const waited = !early;
    await c.query('COMMIT');
    check(waited && (await open).status === 403 && (await roles()).viewer === 'commenter', 'Mitglieder gesammelt: Wettlauf mit dem Entzug');
  } finally {
    c.release();
  }
  // Zwei Verwaltende entfernen zugleich einander und eine dritte Person, deren Zeile gerade gesperrt ist: niemals ein Serverfehler
  await owner.json('PATCH', `${url}/members/${uid.commenter}`, { role: 'editor' });
  await owner.json('PATCH', url, { editorsManage: true });
  const d = await db.pool.connect();
  try {
    await d.query('BEGIN');
    await d.query('SELECT 1 FROM board_members WHERE board_id = $1 AND user_id = $2 FOR UPDATE', [id, uid.viewer]);
    const both = [send(editor, ['commenter', 'viewer'], { remove: true }), send(commenter, ['editor', 'viewer'], { remove: true })];
    await new Promise((r) => setTimeout(r, 500));
    await d.query('COMMIT');
    const codes = (await Promise.all(both)).map((r) => r.status).sort();
    check(codes[0] === 200 && [403, 409].includes(codes[1]), `Mitglieder gesammelt: gegenseitig entfernt → ${codes}`);
  } finally {
    d.release();
  }
  for (const [name, role] of [['editor', 'editor'], ['commenter', 'commenter'], ['viewer', 'commenter']]) await owner.call('POST', `${url}/members`, { email: `${name}@example.org`, role, notify: false });
  // Das Aufräumen hängt: Die Verbindungen sind trotzdem schon getrennt, gesammelt und einzeln
  for (const [names, act] of [[['viewer', 'commenter'], () => send(owner, ['viewer', 'commenter'], { remove: true })], [['viewer'], () => owner.call('DELETE', `${url}/members/${uid.viewer}`)]]) {
    const live = await Promise.all(names.map((n) => pollClient(people[n], url)));
    const f = await db.pool.connect();
    try {
      await f.query('BEGIN');
      await f.query('LOCK TABLE board_follows IN ACCESS EXCLUSIVE MODE');
      let early = false;
      const open = act().then((r) => ((early = true), r));
      await new Promise((r) => setTimeout(r, 700));
      const kicked = await Promise.all(live.map((l) => Promise.race([l.next(), new Promise((r) => setTimeout(r, 3000, 'offen'))])));
      check(!early && kicked.every((t) => t.includes('"reload"') || t.includes('410')), `Mitglieder: verbunden, solange das Aufräumen läuft → ${kicked.map((t) => t.slice(0, 80))}`);
      await f.query('COMMIT');
      check((await open).status === 200, 'Mitglieder: Entfernen');
    } finally {
      f.release();
    }
    for (const n of names) await owner.json('POST', `${url}/members`, { email: `${n}@example.org`, role: 'commenter', notify: false });
  }
  // Im Archiv nur noch entziehen
  await viewer.json('PUT', `/api/boards/${id}/favorite`);
  await owner.json('POST', `${url}/archive`);
  check((await send(owner, ['viewer'], { role: 'viewer' })).status === 403, 'Mitglieder gesammelt: Rolle im Archiv');
  check((await send(owner, ['viewer', 'stranger', 'commenter'], { remove: true })).status === 200 && Object.keys(await roles()).join() === 'editor', 'Mitglieder gesammelt: Entfernen');
  for (const p of [viewer, stranger]) check((await p.call('GET', url)).status === 403, `Mitglieder gesammelt: ${p.name} hat noch Zugriff`);
  check(!(await db.one('SELECT 1 FROM board_favorites WHERE board_id = $1 AND user_id = $2', [id, uid.viewer])), 'Mitglieder gesammelt: Favorit bleibt zurück');
  check(await auditEntry(admin, 'co_owner_removed', (e) => e.details?.board === id), 'Mitglieder gesammelt: Sicherheitsprotokoll');
}

async function folderCopies(people) {
  const { owner, editor, stranger } = people;
  const db = require('../lib/db');
  const free = await ownBoard(owner, 'Frei', [{ id: 'n', type: 'sticky', x: 0, y: 0, w: 10, h: 10, text: 'frei' }]), shut = await ownBoard(owner, 'Gesperrt'), lost = await ownBoard(owner, `Entzogen ${SECRET.concealed}`), old = await ownBoard(owner, 'Alt');
  const folder = (await editor.json('POST', '/api/folders', { name: 'Sammlung' })).id;
  for (const b of [free, shut, lost, old]) {
    await owner.json('POST', `${b.url}/members`, { email: 'editor@example.org', role: 'viewer', notify: false });
    await editor.json('PUT', `/api/folders/${folder}/boards/${b.id}`);
  }
  await owner.json('PATCH', shut.url, { copyPolicy: 'owner' });
  await owner.json('DELETE', `${lost.url}/members/${people.ids.editor}`);
  await db.query('INSERT INTO folder_boards (folder_id, board_id) VALUES ($1, $2) ON CONFLICT DO NOTHING', [folder, lost.id]); // selbst wenn der Eintrag bliebe
  await owner.json('POST', `${old.url}/archive`);
  const count = async () => (await myBoards(editor)).filter((b) => b.mainOwner).length, before = await count();
  const copy = (p, body = {}) => p.call('POST', `/api/folders/${folder}/duplicate`, body);
  check((await copy(stranger)).status === 404, 'Ordner kopieren: fremder Ordner');
  const ask = await copy(editor), told = JSON.parse(ask.text);
  check(told.copied === 0 && told.refused.length === 1 && told.refused[0].name === 'Gesperrt' && !ask.text.includes(SECRET.concealed) && (await count()) === before, `Ordner kopieren: Meldung ohne Wirkung → ${ask.text.slice(0, 200)}`);
  const done = JSON.parse((await copy(editor, { skip: true })).text), mine = (await myBoards(editor)).filter((b) => b.folders.includes(done.folderId));
  check(done.copied === 1 && mine.length === 1 && mine[0].mainOwner && mine[0].name === 'Frei (copy)' && (await count()) === before + 1, `Ordner kopieren: Ergebnis ${JSON.stringify(done)}`);
  // Zwei zugleich oder ein neuer Versuch, während die Kopie läuft: derselbe Vorgang, kein zweiter Ordner
  const rush = await Promise.all([copy(editor, { skip: true }), copy(editor, { skip: true })]), ids = rush.map((r) => JSON.parse(r.text));
  check(rush.every((r) => r.status === 201) && ids[0].folderId === ids[1].folderId && (await count()) === before + 2, `Ordner kopieren: gleichzeitig ${rush.map((r) => r.status)}`);
  // Das Ergebnis lässt sich noch einmal abfragen, aber nur von der Person selbst
  const again = await editor.call('GET', `/api/folder-copies/${ids[0].job}`);
  check(JSON.parse(again.text).folderId === ids[0].folderId && (await stranger.call('GET', `/api/folder-copies/${ids[0].job}`)).status === 404 && (await editor.call('GET', '/api/folder-copies/x')).status === 404, 'Ordner kopieren: Ergebnis abfragen');
  check((await copy(editor, { skip: true })).status === 201 && (await count()) === before + 3, 'Ordner kopieren: Nach dem Ergebnis ist ein weiterer Aufruf ein neuer Wunsch');
}

// Ton und Video: Rechte und Sichtbarkeit bei jedem Teilbereich, Dateityp nach Inhalt, Kopfzeilen
async function mediaFiles(people) {
  const { admin, owner, editor, viewer, stranger, anon } = people;
  const set = (collab) => admin.json('PUT', '/api/admin/settings', { collab });
  const { id, url } = await ownBoard(owner, 'Aufnahmen');
  for (const role of ['editor', 'viewer']) await owner.json('POST', `${url}/members`, { email: `${role}@example.org`, role, notify: false });
  for (const p of [viewer, stranger, anon]) check([401, 403].includes((await sendFile(p, id, 'a.mp4', MP4())).status), `Medien: ${p.name} lädt hoch`);
  for (const [name, body] of [['a.mp4', '<!doctype html><script>1</script>'.repeat(9)], ['a.webm', '<svg xmlns="http://www.w3.org/2000/svg"/>'.repeat(9)], ['a.mp4', MP4(64, 'avif')], ['a.svg', MP4()], ['a.html', MP4()]]) check((await sendFile(editor, id, name, body)).status === 415, `Medien: ${name} mit falschem Inhalt angenommen`);
  await set({ media: false });
  check((await sendFile(editor, id, 'a.mp4', MP4())).status === 403 && (await sendFile(editor, id, 'a.pdf', '%PDF-1.4 x')).status === 201, 'Medien: abgeschaltet und doch angenommen, oder andere Dateien mit gesperrt');
  await set({ media: true, mediaMaxMb: 1 });
  check((await sendFile(editor, id, 'a.mp4', MP4(1024 * 1024 + 1))).status === 413, 'Medien: über der Grenze angenommen');
  await set({ mediaMaxMb: 25 });
  const bytes = MP4(3 * 1024 * 1024), up = await sendFile(editor, id, 'Film.mp4', bytes), hid = await sendFile(owner, id, 'Geheim.mp4', bytes);
  check(up.status === 201 && up.body.mime === 'video/mp4', `Medien: Hochladen → ${up.status} ${JSON.stringify(up.body)}`);
  const two = await Promise.all([sendFile(editor, id, 'b.mp4', bytes), sendFile(editor, id, 'c.mp4', bytes)]);
  check(two.some((r) => r.status === 201) && two.every((r) => [201, 429].includes(r.status)), `Medien: gleichzeitig ${two.map((r) => r.status)}`);
  const { client } = await pollClient(owner, url);
  const send = (ops) => owner.json('POST', `${url}/ops`, { clientId: client, ops });
  const file = (el, f, x) => ({ op: 'upsert', el: { id: el, type: 'file', x, y: 10, w: 100, h: 100, fileId: f.id, name: f.name, mime: 'text/html', size: 1 } });
  await send([file('offen', up.body, 0), { op: 'upsert', el: { id: 'zu', type: 'frame', x: 3000, y: 0, w: 500, h: 500, title: 'zu', concealed: true } }, file('verborgen', hid.body, 3050)]);
  const media = (f) => `${url}/files/${f.body.id}/media`;
  const whole = await range(viewer, media(up)), part = await range(viewer, media(up), 'bytes=100-199'), open = await range(viewer, media(up), 'bytes=0-');
  check(whole.status === 200 && whole.body.equals(bytes) && part.status === 206 && part.body.equals(bytes.subarray(100, 200)), `Medien: Abspielen → ${whole.status}, ${part.status}`);
  check(open.status === 206 && open.body.length === 2 * 1024 * 1024 && open.head.get('content-range') === `bytes 0-${2 * 1024 * 1024 - 1}/${bytes.length}`, `Medien: Teilbereich unbegrenzt → ${open.body.length}`);
  check((await range(viewer, media(up), `bytes=${bytes.length}-`)).status === 416, 'Medien: Bereich hinter dem Ende');
  const h = part.head;
  check(h.get('content-type') === 'video/mp4' && h.get('x-content-type-options') === 'nosniff' && /sandbox/.test(h.get('content-security-policy')) && /^attachment/.test(h.get('content-disposition')) && /private/.test(h.get('cache-control')), `Medien: Kopfzeilen ${JSON.stringify([...h])}`);
  for (const p of [stranger, anon]) check([401, 403].includes((await range(p, media(up), 'bytes=0-9')).status), `Medien: ${p.name} spielt ab`);
  for (const p of [viewer, editor]) check((await range(p, media(hid), 'bytes=0-9')).status === 404, `Medien: ${p.name} spielt Verborgenes ab`);
  check((await range(owner, media(hid), 'bytes=0-9')).status === 206, 'Gegenprobe: Medien im verborgenen Bereich');
  // Gepackt gespeicherte Datei aus einer älteren Version: kommt vollständig an und liegt danach ungepackt
  const db = require('../lib/db'), long = Buffer.from('Zeile,1\n'.repeat(40000)), old = await sendFile(editor, id, 'alt.csv', long);
  const packed = async () => (await db.one('SELECT pg_column_size(data) < size AS p FROM board_files WHERE id = $1', [old.body.id])).p;
  await db.query('ALTER TABLE board_files ALTER COLUMN data SET STORAGE EXTENDED');
  await db.query('UPDATE board_files SET data = substring(data FROM 1) WHERE id = $1', [old.body.id]);
  await db.query('ALTER TABLE board_files ALTER COLUMN data SET STORAGE EXTERNAL');
  const was = await packed(), oldFile = await range(editor, `${url}/files/${old.body.id}`);
  check(was && oldFile.status === 200 && oldFile.body.equals(long) && !(await packed()), `Dateien: gepackte aus älterer Version → ${was}, ${oldFile.status}, ${oldFile.body.length}`);
  const pdf = await sendFile(editor, id, 'x.pdf', '%PDF-1.4 <script>');
  check((await range(editor, media(pdf))).status === 400, 'Medien: andere Dateien über den Weg zum Abspielen');
  // Kein Herunterladen, aber abspielen wie ansehen
  await owner.json('PATCH', url, { copyPolicy: 'owner' });
  check((await viewer.call('GET', `${url}/files/${up.body.id}`)).status === 403 && (await range(viewer, media(up), 'bytes=0-9')).status === 206, 'Medien: eingeschränktes Kopieren');
  // Entzogener Zugriff gilt für den nächsten Teilbereich
  await owner.json('DELETE', `${url}/members/${people.ids.viewer}`);
  check((await range(viewer, media(up), 'bytes=10-19')).status === 403, 'Medien: nach dem Entziehen weiter abspielbar');
}

async function voiceComments(people) {
  const { admin, owner, editor, commenter, viewer, stranger, anon } = people;
  const set = (collab) => admin.json('PUT', '/api/admin/settings', { collab });
  const { id, url } = await ownBoard(owner, 'Stimmen'), other = await ownBoard(owner, 'Anderes');
  for (const role of ['editor', 'commenter', 'viewer']) await owner.json('POST', `${url}/members`, { email: `${role}@example.org`, role, notify: false });
  const { token } = await owner.json('POST', `${url}/guest-links`, { role: 'commenter', days: 7 });
  const guest = new Person('gast-stimme');
  await guest.json('POST', '/api/guest/join', { token, name: 'Stimmgast', consent: true });
  await set({ voiceComments: false });
  check((await sendVoice(commenter, id, OGG())).status === 403, 'Sprachnachricht: abgeschaltet und doch angenommen');
  await set({ voiceComments: true, voiceMaxSeconds: 10 });
  for (const p of [viewer, stranger, anon, guest]) check([401, 403].includes((await sendVoice(p, id, OGG())).status), `Sprachnachricht: ${p.name} nimmt auf`);
  for (const [what, body, status] of [['HTML', '<script>1</script>'.repeat(9), 415], ['Bild', pngBytes(), 415], ['leer', '', 400], ['zu groß', OGG('', 10 * 32 * 1024), 413]]) check((await sendVoice(commenter, id, body)).status === status, `Sprachnachricht: ${what} angenommen`);
  const long = await sendVoice(commenter, id, OGG(), 9e9), odd = await sendVoice(commenter, id, OGG(), 'x');
  check(long.body.ms === 10000 && odd.body.ms === 500, `Sprachnachricht: Dauer ${long.body.ms}, ${odd.body.ms}`);
  const mine = (await sendVoice(commenter, id, OGG('ton'))).body, voice = (iid, u = url) => `${u}/comment-voice/${iid}`;
  check((await range(commenter, voice(mine.id), 'bytes=0-3')).body.toString() === 'OggS', 'Sprachnachricht: eigene vor dem Absenden');
  for (const p of [owner, editor, viewer, guest]) check((await range(p, voice(mine.id))).status === 404, `Sprachnachricht: ${p.name} hört sie vor dem Absenden`);
  check((await commenter.call('GET', `${url}/comment-images/${mine.id}`)).status === 404, 'Sprachnachricht: als Bild abrufbar');
  const join = async (p, u = url) => {
    const { client, hello } = await pollClient(p, u);
    return { hello, op: (o) => p.json('POST', `${u}/ops`, { clientId: client, ops: [{ op: 'comment', x: 0, y: 0, ...o }] }) };
  };
  const own = await join(owner), com = await join(commenter), ed = await join(editor), away = await join(owner, other.url);
  await own.op({ action: 'add', id: 's1', text: 'Start' });
  const thread = async () => (await join(owner)).hello.board.elements.s1?.thread || [];
  check(!!(await ed.op({ action: 'add', id: 's1', text: 'x', voice: mine.id })).error && !!(await away.op({ action: 'add', id: 'f1', text: 'x', voice: mine.id })).error, 'Sprachnachricht: fremde angehängt');
  check(!!(await com.op({ action: 'add', id: 's1', text: 'x', images: [mine.id] })).error, 'Sprachnachricht: als Bild angehängt');
  const pic = await uploadImage(commenter, id);
  check(!!(await com.op({ action: 'add', id: 's1', text: 'x', voice: pic.id })).error, 'Sprachnachricht: Bild als Aufnahme angehängt');
  // Scheitert der Beitrag, ist die Aufnahme nicht verbraucht; von zwei gleichzeitigen bekommt sie nur einer
  check(!!(await com.op({ action: 'add', id: 's1', text: 'x', voice: mine.id, images: ['gibtsnicht00'] })).error && (await range(commenter, voice(mine.id))).status === 200, 'Sprachnachricht: nach gescheitertem Beitrag verbraucht');
  const twice = (await sendVoice(commenter, id, OGG('zwei'))).body;
  await Promise.all([com.op({ action: 'add', id: 's1', text: 'a', voice: twice.id }), com.op({ action: 'add', id: 's1', text: 'b', voice: twice.id })]);
  check((await thread()).filter((m) => m.voice?.id === twice.id).length === 1, 'Sprachnachricht: an zwei Beiträgen');
  await com.op({ action: 'add', id: 's1', text: '', voice: mine.id });
  const said = (await thread()).at(-1);
  check(JSON.stringify(said?.voice) === JSON.stringify({ id: mine.id, ms: 4000 }), `Sprachnachricht: Beitrag → ${JSON.stringify(said)}`);
  check(!!(await com.op({ action: 'add', id: 's1', text: 'noch einmal', voice: mine.id })).error, 'Sprachnachricht: zweimal verwendet');
  for (const p of [owner, editor, viewer, guest]) check((await range(p, voice(mine.id))).status === 200, `Sprachnachricht: ${p.name} hört sie nicht`);
  for (const p of [stranger, anon]) check([401, 403].includes((await range(p, voice(mine.id))).status), `Sprachnachricht: ${p.name} hört sie`);
  check((await range(owner, voice(mine.id, other.url))).status === 404, 'Sprachnachricht: über ein anderes Board abrufbar');
  check((await owner.call('DELETE', voice(long.body.id))).status === 404 && (await commenter.call('DELETE', voice(mine.id))).status === 404 && (await commenter.call('DELETE', voice(long.body.id))).status === 200, 'Sprachnachricht: Verwerfen');
  // Mit dem Kommentar ist auch der Ton nicht mehr abrufbar, auch nicht für die Person selbst
  await own.op({ action: 'delete', id: 's1' });
  for (const p of [owner, viewer, commenter]) check((await range(p, voice(mine.id))).status === 404, `Sprachnachricht: ${p.name} hört sie nach dem Löschen`);
  await set({ voiceMaxSeconds: 120 });
}

// Rundgänge mit Kamerabild und Kürzen
async function cameraRecordings(people) {
  const { admin, owner, editor, commenter, viewer, stranger, anon } = people;
  const { sample, times, laced, ogg: oggFile, mp4 } = require('./recording-cases'), db = require('../lib/db');
  const set = (collab) => admin.json('PUT', '/api/admin/settings', { collab });
  const { id, url } = await ownBoard(owner, 'Kamera'), other = await ownBoard(owner, 'Ohne Kamera');
  for (const role of ['editor', 'commenter', 'viewer']) await owner.json('POST', `${url}/members`, { email: `${role}@example.org`, role, notify: false });
  const { token } = await owner.json('POST', `${url}/guest-links`, { role: 'viewer', days: 7 });
  const guest = new Person('gast-kamera');
  await guest.json('POST', '/api/guest/join', { token, name: 'Kameragast', consent: true });
  const send = (p, film, info = {}, u = url) => {
    const j = Buffer.from(JSON.stringify({ title: 'Rundgang', durationMs: 6000, track: [{ t: 0, k: 'v', x: 1, y: 1, w: 9, h: 9 }, { t: 500, k: 'c', x: 111, y: 1 }, { t: 3500, k: 'c', x: 222, y: 1 }, { t: 5900, k: 'c', x: 333, y: 1 }], ...info })), n = Buffer.alloc(4);
    n.writeUInt32BE(j.length);
    return sendRaw(p, `${u}/recordings/camera`, Buffer.concat([n, j, film]));
  };
  const film = sample(6000);
  // Kamera nur auf Boards und nur, wenn eingeschaltet
  const policy = async (p, path) => (await range(p, path)).head.get('permissions-policy') || '';
  check((await admin.json('GET', '/api/admin/settings')).collab.recordingCamera === false, 'Kamerabild: von Haus aus eingeschaltet');
  check((await policy(viewer, `/board/${id}`)).includes('camera=()') && (await owner.json('GET', url)).features.recordingCameraMb === 0, 'Kamerabild: Kamera ohne Einschalten freigegeben');
  check((await send(owner, film)).status === 403, 'Kamerabild: abgeschaltet und doch angenommen');
  await set({ recordingCamera: true });
  check((await policy(viewer, `/board/${id}`)).startsWith('camera=(self),') && (await owner.json('GET', url)).features.recordingCameraMb > 0, 'Kamerabild: Kamera auf dem Board nicht freigegeben');
  for (const path of ['/', '/login', '/embed', '/display', '/admin', '/speaker.html', url]) check((await policy(admin, path)).includes('camera=()'), `Kamerabild: Kamera freigegeben auf ${path}`);

  for (const p of [viewer, guest, stranger, anon]) check([401, 403].includes((await send(p, film)).status), `Kamerabild: ${p.name} nimmt auf`);
  for (const [what, body] of [['HTML', Buffer.from('<script>1</script>'.repeat(9))], ['Bild', pngBytes()], ['nur Ton', sample(6000, { video: false })], ['anderer Codec', sample(6000, { codec: 'V_VP9' })], ['abgeschnitten', film.subarray(0, film.length - 7)]]) check((await send(commenter, body)).status === 400, `Kamerabild: ${what} angenommen`);
  check((await send(commenter, film, { durationMs: 0 })).status === 400 && (await send(commenter, film, { durationMs: 36e5 })).status === 400 && (await sendRaw(commenter, `${url}/recordings/camera`, 'x')).status === 400, 'Kamerabild: Dauer oder Aufbau');
  // Über den Weg für Ton kommt kein Bild herein
  const asSound = (b, type = 'audio/webm', more = {}, p = commenter) => p.call('POST', `${url}/recordings`, { durationMs: 6000, track: [], audio: `data:${type};base64,${b.toString('base64')}`, ...more }).then((r) => ({ status: r.status, body: JSON.parse(r.text || '{}') }));
  for (const [what, b, type] of [['VP8', film], ['VP9', sample(6000, { codec: 'V_VP9' })], ['gebündelt', laced(film, '\x10\0\0<BILD-0>')], ['MP4', mp4('soun', 'vide'), 'audio/mp4'], ['Ogg', Buffer.concat([oggFile('OpusHead'), oggFile('\x80theora')]), 'audio/ogg'], ['Ogg ohne Aufbau', OGG('ton'), 'audio/ogg']]) check((await asSound(b, type, {}, editor)).status === 400, `Kamerabild: als Ton eingeschleust (${what})`);
  await set({ recordingMaxMinutes: 1 });
  check((await send(commenter, Buffer.alloc(9 * 1024 * 1024))).status === 413, 'Kamerabild: zu groß');
  await set({ recordingMaxMinutes: 10 });

  const { id: rid } = (await send(commenter, film, { title: ' Rund\u0000gang\u202e ' })).body;
  const rec = `${url}/recordings/${rid}`, media = `${rec}/audio`, entry = async () => (await owner.json('GET', `${url}/recordings`)).recordings.find((x) => x.id === rid);
  const listed = await entry();
  check(listed && listed.title === 'Rundgang' && listed.hasCamera && listed.hasAudio && listed.canCut && !listed.shortened && listed.durationMs === 6000, `Kamerabild: Liste → ${JSON.stringify(listed)}`);
  for (const p of [owner, editor, commenter, viewer, guest]) {
    const got = await range(p, media, 'bytes=0-99');
    check(got.status === 206 && got.body.length === 100 && /^video\/webm/.test(got.head.get('content-type')) && got.head.get('content-disposition') === 'attachment' && /sandbox/.test(got.head.get('content-security-policy')), `Kamerabild: ${p.name} sieht es nicht → ${got.status}`);
  }
  for (const p of [stranger, anon]) check([401, 403].includes((await range(p, media)).status), `Kamerabild: ${p.name} sieht es`);
  check((await range(owner, `${other.url}/recordings/${rid}/audio`)).status === 404 && (await owner.call('GET', `${other.url}/recordings/${rid}`)).status === 404, 'Kamerabild: über ein anderes Board abrufbar');
  const before = await range(viewer, media);
  check(times(before.body, 'BILD').length === times(film, 'BILD').length, 'Kamerabild: unvollständig gespeichert');

  // Kürzen: wer aufgezeichnet hat oder der Besitzer
  const cut = (p, body, u = rec) => p.call('POST', `${u}/cut`, body), wish = { from: 1000, to: 4000, durationMs: 6000 };
  for (const p of [editor, viewer, guest, stranger, anon]) check([401, 403].includes((await cut(p, wish)).status), `Kürzen: ${p.name} darf es`);
  check((await cut(owner, wish, `${other.url}/recordings/${rid}`)).status === 404 && (await cut(owner, wish, `${url}/recordings/0x1`)).status === 404, 'Kürzen: über ein anderes Board');
  for (const o of [{}, { from: -1 }, { from: 4000 }, { to: 7000 }, { from: '1000' }, { from: 1000.5 }, { from: 0, to: 6000 }, { to: 1500 }, { to: null }]) check((await cut(commenter, Object.keys(o).length ? { ...wish, ...o } : {})).status === 400, `Kürzen: angenommen ${JSON.stringify(o)}`);
  check((await cut(commenter, { ...wish, durationMs: 5000 })).status === 409, 'Kürzen: mit veraltetem Stand');
  const used = async () => Number((await db.one('SELECT octet_length(audio) AS n FROM board_recordings WHERE id = $1', [rid])).n), size = await used();
  // Zweimal zugleich: Nur eines gilt
  const both = await Promise.all([cut(commenter, wish), cut(owner, { ...wish, from: 1500 })]);
  check(both.filter((x) => x.status === 200).length === 1 && both.every((x) => [200, 409, 429].includes(x.status)), `Kürzen: gleichzeitig → ${both.map((x) => x.status)}`);
  const from = both[0].status === 200 ? 1000 : 1500, after = await range(viewer, media), now = await entry();
  check(now.durationMs === 4000 - from && now.shortened && now.hasCamera && now.hasAudio, `Kürzen: Liste → ${JSON.stringify(now)}`);
  const left = [...times(after.body, 'TON'), ...times(after.body, 'BILD')];
  check(after.status === 200 && left.length > 50 && left.every((t) => t >= from && t < 4000) && Math.min(...times(after.body, 'BILD')) === 2000, `Kürzen: Weggeschnittenes noch in der Datei → ${Math.min(...left)} bis ${Math.max(...left)}`);
  const track = JSON.stringify((await viewer.json('GET', rec)).track);
  check(track.includes('111') && track.includes('222') && !track.includes('333'), `Kürzen: Zeitspur → ${track}`);
  check(after.head.get('etag') !== before.head.get('etag') && (await used()) < size, 'Kürzen: alte Fassung im Zwischenspeicher oder in der Datenbank');
  const resumed = await fetch(BASE + media, { headers: { Cookie: viewer.cookie, Range: 'bytes=5000-5099', 'If-Range': before.head.get('etag') } });
  check(resumed.status === 200 && Buffer.from(await resumed.arrayBuffer()).equals(after.body), `Kürzen: Fortsetzung der alten Fassung → ${resumed.status}`);

  // Ohne Ton und Bild, mit Ton allein, und ein Format, das sich nicht schneiden lässt
  const plain = await commenter.json('POST', `${url}/recordings`, { durationMs: 6000, track: [] });
  check((await cut(commenter, wish, `${url}/recordings/${plain.id}`)).status === 200, 'Kürzen: ohne Ton');
  const tone = await commenter.json('POST', `${url}/recordings`, { durationMs: 6000, track: [], audio: `data:audio/webm;codecs=opus;base64,${sample(6000, { video: false }).toString('base64')}` });
  check((await cut(owner, wish, `${url}/recordings/${tone.id}`)).status === 200 && times((await range(viewer, `${url}/recordings/${tone.id}/audio`)).body, 'TON').every((t) => t >= 1000 && t < 4000), 'Kürzen: nur Ton');
  const oggTone = oggFile('OpusHead', 'OpusTags', 'ton');
  const ogg = await commenter.json('POST', `${url}/recordings`, { durationMs: 6000, track: [], audio: `data:audio/ogg;base64,${oggTone.toString('base64')}` });
  check((await range(viewer, `${url}/recordings/${ogg.id}/audio`)).body.equals(oggTone) && (await cut(commenter, wish, `${url}/recordings/${ogg.id}`)).status === 422, 'Kürzen: Ogg');
  check((await range(viewer, `${url}/recordings/${ogg.id}/audio`)).body.equals(oggTone), 'Kürzen: abgelehnt und doch verändert');
  // Ungewohnt gepackter Ton: angenommen und abspielbar, aber ohne Kürzen
  const odd = laced(sample(6000, { video: false }), '<TON-0>'), oddId = (await asSound(odd)).body.id, oddInfo = (await owner.json('GET', `${url}/recordings`)).recordings.find((x) => x.id === oddId);
  check(oddInfo && oddInfo.hasAudio && !oddInfo.canCut && (await range(viewer, `${url}/recordings/${oddId}/audio`)).body.equals(odd) && (await cut(commenter, wish, `${url}/recordings/${oddId}`)).status === 422, `Kürzen: ungewohnter Ton → ${JSON.stringify(oddInfo)}`);

  // Kennung je Aufnahme: Noch einmal gesendet entsteht keine zweite, und niemand erfährt etwas über fremde
  const key = 'abcdef0123456789', count = async () => (await owner.json('GET', `${url}/recordings`)).recordings.length;
  const n0 = await count(), one = await send(commenter, film, { key }), same = await send(commenter, film, { key }), viaSound = await asSound(sample(6000, { video: false }), 'audio/webm', { key });
  check(one.status === 201 && [same, viaSound].every((x) => x.status === 200 && x.body.id === one.body.id) && await count() === n0 + 1, `Kennung: doppelt angelegt → ${one.status}, ${same.status}, ${viaSound.status}`);
  const foreign = await send(editor, film, { key }), elsewhere = await send(owner, film, { key }, other.url);
  check(foreign.status === 201 && foreign.body.id !== one.body.id && elsewhere.status === 201, `Kennung: gilt über Personen oder Boards hinweg → ${foreign.status}, ${elsewhere.status}`);
  const pair = await Promise.all([1, 2].map(() => asSound(sample(6000, { video: false }), 'audio/webm', { key: key + 'x' })));
  check(pair[0].body.id === pair[1].body.id && pair.map((x) => x.status).sort().join() === '200,201', `Kennung: gleichzeitig → ${pair.map((x) => x.status)}`);
  check(!JSON.stringify([await owner.json('GET', `${url}/recordings`), await owner.json('GET', `${url}/recordings/${one.body.id}`)]).includes(key), 'Kennung: geht an andere hinaus');
  // Gelöscht und noch einmal gesendet: Sie entsteht neu
  check((await commenter.call('DELETE', `${url}/recordings/${one.body.id}`)).status === 200, 'Kennung: Löschen');
  const anew = await send(commenter, film, { key });
  check(anew.status === 201 && anew.body.id !== one.body.id, `Kennung: nach dem Löschen → ${anew.status}`);
  check((await send(viewer, film, { key })).status === 403 && (await send(commenter, film, { key: 'kurz' })).status === 400, 'Kennung: Rechte oder Form');

  // Kontingent zählt das Bild mit
  const quota = async () => commenter.json('GET', '/api/auth/me/storage');
  await set({ storageMaxMb: 1 });
  const had = (await quota()).used, extra = await send(commenter, film);
  check(extra.status === 201 && (await quota()).used - had > film.length / 2, `Kamerabild: Speicherkontingent → ${extra.status}`);
  const big = await send(commenter, sample(600000, { pad: 100 }), { durationMs: 600000 });
  check(big.status === 413, `Kamerabild: über dem Kontingent → ${big.status}`);
  await set({ storageMaxMb: 0 });

  // Unter Aufbewahrung bleibt die Fassung davor zurück, und nur der Export zeigt sie
  const hold = await admin.json('POST', '/api/admin/holds', { label: 'Kürzen', boardId: id });
  const second = `${url}/recordings/${extra.body.id}`;
  check((await cut(commenter, wish, second)).status === 200, 'Aufbewahrung: Kürzen geht nicht mehr');
  const way = (await admin.json('POST', `/api/admin/holds/${hold.id}/boards/${id}/export`, { confirm: true })).url;
  const zip = [...unzip((await range(admin, way)).body)], films = zip.filter(([n]) => n.endsWith('.webm') && n.includes(extra.body.id));
  const kept = films.find(([n]) => n.startsWith('removed/')), live = films.find(([n]) => n.startsWith('recordings/'));
  check(kept && times(kept[1], 'BILD').includes(5000) && live && !times(live[1], 'BILD').includes(5000), `Aufbewahrung: Export der Fassungen → ${films.map(([n]) => n)}`);
  check((await range(owner, `${second}/audio`)).status === 200 && !times((await range(owner, `${second}/audio`)).body, 'BILD').includes(5000), 'Aufbewahrung: Weggeschnittenes auf dem Board abrufbar');
  await admin.json('POST', `/api/admin/holds/${hold.id}/end`);

  // Abgeschaltet: Vorhandenes bleibt abspielbar. Archiv: nichts ändern. Entzogen: sofort nichts mehr
  await set({ recordingCamera: false });
  check((await range(viewer, media, 'bytes=0-9')).status === 206 && (await send(owner, film)).status === 403, 'Kamerabild: nach dem Abschalten');
  await owner.json('POST', `${url}/archive`);
  check((await cut(owner, { from: 0, to: 1500, durationMs: now.durationMs })).status === 403 && (await range(viewer, media, 'bytes=0-9')).status === 206, 'Kürzen: auf einem archivierten Board');
  await owner.json('DELETE', `${url}/archive`);
  await owner.json('DELETE', `${url}/members/${people.ids.commenter}`);
  check((await range(commenter, media, 'bytes=0-9')).status === 403 && (await cut(commenter, { from: 0, to: 1500, durationMs: now.durationMs })).status === 403, 'Kürzen: nach dem Entziehen');
}

// Bereichsvorlagen und Vorlagenpakete
async function areaTemplates(people) {
  const { admin, owner, editor, viewer, stranger, anon, guest } = people;
  const db = require('../lib/db');
  const note = (id, text, o = {}) => ({ id, type: 'sticky', x: 0, y: 0, w: 100, h: 100, text, ...o });
  const second = await ownBoard(owner, 'Zwei', [note('z', 'zweites')]);
  const first = await ownBoard(owner, 'Eins', [note('offen', `weiter ${BASE}/board/${second.id} und ${BASE}/board/fremdesBoard1`, { link: `${BASE}/board/${second.id}` })]);
  const shut = await ownBoard(owner, 'Gesperrt', [note('g', SECRET.concealed)]);
  const { client } = await pollClient(owner, first.url);
  await owner.json('POST', `${first.url}/ops`, { clientId: client, ops: [{ op: 'upsert', el: { id: 'zu', type: 'frame', x: 3000, y: 0, w: 800, h: 500, title: SECRET.concealed, concealed: true } }, { op: 'upsert', el: note('drin', SECRET.concealed, { x: 3050, y: 50 }) },
    { op: 'comment', action: 'add', id: 'kommentar', x: 10, y: 10, text: SECRET.concealed }, { op: 'privateMode', action: 'start', active: true }] });
  await owner.json('POST', `${first.url}/ops`, { clientId: client, ops: [{ op: 'upsert', el: note('privat', SECRET.priv, { y: 900 }) }] });
  for (const b of [first, second, shut]) await owner.json('POST', `${b.url}/members`, { email: 'editor@example.org', role: 'viewer', notify: false });
  await owner.json('PATCH', shut.url, { copyPolicy: 'owner' });
  await owner.json('PATCH', second.url, { aiOff: true });
  const folder = await folderWith(editor, 'Quelle', [first, second, shut]);
  const team = (await editor.json('POST', '/api/teams', { name: 'Bereichsteam' })).id;
  await db.query(`INSERT INTO team_members (team_id, user_id, role) VALUES ($1, $2, 'member'), ($1, $3, 'external')`, [team, people.ids.owner, people.ids.viewer]);
  const save = (p, body = {}) => p.call('POST', '/api/area-templates', { folderId: folder, name: 'Projektstart', ...body });
  const list = async (p) => (await p.json('GET', '/api/area-templates')).areas, use = (p, aid) => p.call('POST', `/api/area-templates/${aid}/boards`, {});
  check((await save(stranger, { skip: true })).status === 404 && (await save(guest)).status !== 201 && (await save(anon)).status === 401, 'Bereichsvorlage: fremder Ordner');
  check((await save(editor, { name: ' ' })).status === 400, 'Bereichsvorlage: ohne Namen');
  const ask = JSON.parse((await save(editor)).text);
  check(ask.copied === 0 && ask.refused.length === 1 && ask.refused[0].name === 'Gesperrt' && !(await list(editor)).length, `Bereichsvorlage: Meldung ohne Wirkung → ${JSON.stringify(ask)}`);
  const own = JSON.parse((await save(editor, { skip: true })).text), row = await db.one('SELECT boards::text AS t FROM area_templates WHERE id = $1', [own.id]);
  check(own.copied === 2 && !leaks(row.t).length && !/kommentar|"author"|"uid"|owner/.test(row.t), `Bereichsvorlage: enthält zu viel → ${leaks(row.t)}`);
  check(row.t.includes('https://board.invalid/') && !row.t.includes(second.id), 'Bereichsvorlage: Verweise');
  for (const p of [owner, stranger]) check(!(await list(p)).some((t) => t.id === own.id) && (await use(p, own.id)).status === 404 && (await p.call('DELETE', `/api/area-templates/${own.id}`)).status === 404, `Bereichsvorlage: persönliche für ${p.name}`);
  const cols = await db.one('SELECT board_names AS names, board_count AS n, size FROM area_templates WHERE id = $1', [own.id]);
  check(cols.names.join() === (await list(editor)).find((t) => t.id === own.id).boards.join() && cols.n === 2 && Number(cols.size) > 100, `Bereichsvorlage: Spalten ${JSON.stringify(cols)}`);
  // Sie zählt zum Speicherkontingent
  await admin.json('PUT', '/api/admin/settings', { collab: { storageMaxMb: 1 } });
  await db.query('UPDATE area_templates SET size = 1048570 WHERE id = $1', [own.id]);
  check((await save(editor, { skip: true })).status === 413, 'Bereichsvorlage: über dem Kontingent gespeichert');
  await db.query('UPDATE area_templates SET size = $2 WHERE id = $1', [own.id, cols.size]);
  await admin.json('PUT', '/api/admin/settings', { collab: { storageMaxMb: 0 } });
  // Team: Mitglieder und Externe sehen und verwenden sie, löschen darf die Verwaltung; Externe legen keine an
  check((await save(stranger, { teamId: team })).status === 404 && (await save(viewer, { folderId: await folderWith(viewer, 'Leer', []), teamId: team })).status === 403, 'Bereichsvorlage: ohne Mitgliedschaft im Team abgelegt');
  const shared = JSON.parse((await save(editor, { skip: true, teamId: team })).text);
  for (const p of [owner, viewer]) check((await list(p)).some((t) => t.id === shared.id && !t.canDelete) && (await p.call('DELETE', `/api/area-templates/${shared.id}`)).status === 403, `Bereichsvorlage: Team für ${p.name}`);
  check((await use(stranger, shared.id)).status === 404 && !(await list(stranger)).length, 'Bereichsvorlage: Fremde verwenden die des Teams');
  const made = JSON.parse((await use(viewer, shared.id)).text), boards = (await myBoards(viewer)).filter((b) => b.folders.includes(made.folderId));
  check(made.copied === 2 && boards.length === 2 && boards.every((b) => b.mainOwner) && boards.map((b) => b.name).sort().join() === 'Eins,Zwei', `Bereichsvorlage: Boards ${JSON.stringify(made)}`);
  const eins = boards.find((b) => b.name === 'Eins'), zwei = boards.find((b) => b.name === 'Zwei');
  const off = (await db.query('SELECT name, ai_off FROM boards WHERE id = ANY($1)', [boards.map((b) => b.id)])).rows.filter((b) => b.ai_off).map((b) => b.name);
  check(off.join() === 'Zwei', `Bereichsvorlage: KI-Schalter ging verloren ${off}`);
  const els = eins && zwei ? (await pollClient(viewer, `/api/boards/${eins.id}`)).hello.board.elements : {};
  check(Object.keys(els).join() === 'offen' && els.offen.text.includes(`/board/${zwei.id} `) && els.offen.link.endsWith(`/board/${zwei.id}`) && els.offen.text.endsWith('/board/fremdesBoard1'), `Bereichsvorlage: Inhalt ${JSON.stringify(els)}`);
  check((await owner.call('GET', `/api/boards/${eins?.id}`)).status === 403, 'Bereichsvorlage: neue Boards für andere offen');
  check(await auditEntry(admin, 'area_template_used', (e) => e.details?.template === shared.id), 'Bereichsvorlage: Sicherheitsprotokoll');

  // Pakete: nur, was man selbst verwaltet
  const pack = (p, body) => p.call('POST', '/api/templates/package/export', body);
  const template = (await editor.json('POST', '/api/templates', { name: 'Zum Mitnehmen', elements: [note('a1', `Frag chefin@firma.example, ${BASE}/board/${second.id}`)] })).id;
  for (const p of [owner, stranger, viewer]) check((await pack(p, { templates: [template] })).status === 404 && (await pack(p, { areas: [shared.id] })).status === 404, `Paket: ${p.name} gibt Fremdes aus`);
  for (const bad of [{}, { templates: ['x'] }, { templates: 'a' }, { areas: Array.from({ length: 11 }, (_, i) => String(i + 1)) }]) check((await pack(editor, bad)).status === 400, `Paket: ${JSON.stringify(bad)} angenommen`);
  check((await pack(anon, { templates: [template] })).status === 401, 'Paket: ohne Anmeldung');
  const file = await pack(editor, { templates: [template], areas: [own.id] });
  check(file.status === 200 && !leaks(file.text).length && !/firma\.example|localhost|127\.0\.0\.1|"classId"|Editor/.test(file.text) && !file.text.includes(second.id), `Paket: enthält zu viel → ${file.status} ${file.text.slice(0, 600)}`);
  const strictClass = (await admin.json('POST', '/api/admin/board-classes', { name: 'Nur hier', color: '#e03131', noLinks: true })).id;
  await db.query(`UPDATE area_templates SET boards = jsonb_set(boards, '{0,classId}', to_jsonb($2::text)) WHERE id = $1`, [own.id, String(strictClass)]);
  check((await pack(editor, { areas: [own.id] })).status === 403, 'Paket: Stufe ohne Weitergabe ausgegeben');
  // Die Stufe kommt mit den neuen Boards wieder
  const again = JSON.parse((await use(editor, own.id)).text);
  check((await myBoards(editor)).filter((b) => b.folders.includes(again.folderId)).some((b) => b.class?.name === 'Nur hier'), 'Bereichsvorlage: Stufe ging verloren');

  const load = (p, body) => sendRaw(p, '/api/templates/package/import', body);
  check((await load(anon, file.text)).status === 401 && (await load(guest, file.text)).status >= 400, 'Paket: Einlesen ohne Konto');
  const names = async (p) => (await p.json('GET', '/api/templates')).templates.map((t) => t.name), before = (await names(stranger)).length;
  for (const bad of ['', '{', '['.repeat(1e5), '{"format":"vibeboard-templates","version":1,"templates":[]}', JSON.stringify({ format: 'vibeboard-templates', version: 1, templates: [{ name: 'gut', elements: [note('a', 'x')] }, { name: 'schlecht', elements: 5 }] })]) check((await load(stranger, bad)).status === 422, `Paket: ${bad.slice(0, 40)} angenommen`);
  check((await names(stranger)).length === before, 'Paket: abgelehnt und doch gespeichert');
  const got = await load(stranger, file.text);
  check(got.status === 201 && got.body.templates === 1 && got.body.areas === 1 && (await names(stranger)).includes('Zum Mitnehmen') && !(await names(owner)).includes('Zum Mitnehmen'), `Paket: Einlesen → ${got.status} ${JSON.stringify(got.body)}`);
  const taken = (await list(stranger))[0], built = JSON.parse((await use(stranger, taken.id)).text);
  check(built.copied === 2 && taken.canDelete && taken.teamName === null, `Paket: Bereich verwenden → ${JSON.stringify(built)}`);
  const odd = await load(stranger, JSON.stringify({ format: 'vibeboard-templates', version: 1, templates: [{ name: 'a\u0000b', description: 5, icon: {}, tags: [1, 'x\u0000'], elements: [note('a', 'c\u0000d')] }], areas: [{ name: '\u0000', boards: [{ name: '\ud800', description: '\u0000', config: { cardFields: [{ id: 'cf_abcd', name: 'x\u0000', type: 'text' }] }, elements: [] }] }] }));
  check(odd.status === 201, `Paket: Sonderzeichen → ${odd.status} ${JSON.stringify(odd.body)}`);
  check((await stranger.call('DELETE', `/api/area-templates/${taken.id}`)).status === 200, 'Bereichsvorlage: eigene löschen');
}

async function templateLinks(people) {
  const { admin, owner, editor, viewer, stranger, anon, guest } = people;
  const db = require('../lib/db');
  const set = (templateLinks) => admin.json('PUT', '/api/admin/settings', { collab: { templateLinks } });
  // Quelle mit allem, was nicht mitkommen darf: verborgener Bereich, Privates (auch der erstellenden Person), Kommentar, Zuständige, Status
  const { id: source, url } = await ownBoard(owner, 'Vorlagenquelle', [{ id: 'offen', type: 'sticky', x: 0, y: 0, w: 100, h: 100, text: 'öffentlich' }, { id: 'rahmen', type: 'frame', x: 500, y: 0, w: 300, h: 300, title: 'F', stage: 'review' },
    { id: 'karte', type: 'card', x: 0, y: 500, w: 300, h: 140, title: 'Karte', assignee: SECRET.concealed }]);
  const { client } = await pollClient(owner, url), send = (ops) => owner.json('POST', `${url}/ops`, { clientId: client, ops });
  await send([{ op: 'upsert', el: { id: 'zu', type: 'frame', x: 3000, y: 0, w: 800, h: 500, title: SECRET.concealed, concealed: true } }, { op: 'upsert', el: { id: 'drin', type: 'sticky', x: 3050, y: 50, w: 100, h: 100, text: SECRET.concealed } },
    { op: 'comment', action: 'add', id: 'kommentar', x: 10, y: 10, text: SECRET.concealed }, { op: 'privateMode', action: 'start', active: true }, { op: 'moderation', active: true, addFacilitator: '0' }, { op: 'commentLabels', action: 'add', item: { id: 'k_intern', name: SECRET.concealed, color: '#ff0000' } }]);
  await send([{ op: 'upsert', el: { id: 'privat', type: 'sticky', x: 0, y: 900, w: 100, h: 100, text: SECRET.priv } }]);
  const base = `${url}/template-links`;
  const make = async (body = {}, p = owner, u = base) => (await p.json('POST', u, body)).path.split('#')[1];
  const info = (p, token) => p.call('POST', '/api/template-links/info', { token }), use = (p, token) => p.call('POST', '/api/template-links/use', { token });
  check((await owner.call('POST', base, {})).status === 403, 'Vorlagenlink: ohne Einschalten möglich');
  await set(true);
  for (const bad of [{ days: 0 }, { days: 366 }, { days: '7' }, { maxUses: 0 }, { maxUses: 1001 }, { maxUses: 1.5 }]) check((await owner.call('POST', base, bad)).status === 400, `Vorlagenlink: ${JSON.stringify(bad)} angenommen`);
  check((await editor.call('POST', base, {})).status === 403, 'Vorlagenlink: Bearbeitende dürfen');
  const token = await make({ days: 1, maxUses: 2 });
  const row = await db.one('SELECT * FROM template_links WHERE board_id = $1', [source]);
  check(/^[\w-]{32}$/.test(token) && !JSON.stringify(row).includes(token) && !(await owner.call('GET', base)).text.includes(token), 'Vorlagenlink: Kennung im Klartext gespeichert oder gelistet');
  for (const p of [anon, guest]) for (const call of [info, use]) check([401, 403].includes((await call(p, token)).status), `Vorlagenlink: ${p.name} kommt durch`);
  for (const bad of ['x'.repeat(32), null, 5, row.token_hash]) check((await info(stranger, bad)).status === 404 && (await use(stranger, bad)).status === 404, `Vorlagenlink: ${JSON.stringify(bad)} gilt`);
  const mine = async (p) => (await myBoards(p)).filter((b) => b.mainOwner).length, before = await mine(stranger);
  check((await info(stranger, token)).status === 200 && (await mine(stranger)) === before, 'Vorlagenlink: Ansehen allein kopiert schon');
  const made = await use(stranger, token), copyId = JSON.parse(made.text).id;
  check(made.status === 201 && (await mine(stranger)) === before + 1, `Vorlagenlink: Kopie → ${made.status} ${made.text.slice(0, 120)}`);
  const opened = await stranger.call('GET', `/api/boards/${copyId}/events?client=vorlage${Date.now()}&transport=poll`), els = Object.values(JSON.parse(opened.text).messages[0].board.elements);
  check(els.some((e) => e.id === 'offen') && !leaks(opened.text).length && els.length === 3 && !els.some((e) => e.type === 'comment' || e.priv || e.concealed || e.author || e.task || e.stage), `Vorlagenlink: Kopie enthält zu viel → ${els.map((e) => e.id).join()}`);
  check(JSON.stringify((await pollClient(owner, url)).hello).includes('k_intern') && !opened.text.includes('k_intern'), 'Vorlagenlink: Labels für Kommentare gehen mit');
  check((await stranger.call('GET', url)).status === 403, 'Vorlagenlink: Zugriff auf das Original entstanden');
  check(await auditEntry(admin, 'template_link_used', (e) => e.details?.board === source && !JSON.stringify(e).includes(token)), 'Vorlagenlink: Sicherheitsprotokoll');
  // Eine Kopie ist noch frei, zwei Personen kommen gleichzeitig
  const rush = await Promise.all([use(stranger, token), use(viewer, token)]);
  check(rush.map((r) => r.status).sort().join() === '201,404', `Vorlagenlink: Höchstzahl ${rush.map((r) => r.status)}`);

  // Recht der erstellenden Person verloren und zurückbekommen: Der Link bleibt widerrufen
  const { url: other } = await ownBoard(owner, 'Mitbesitz');
  await owner.json('POST', `${other}/members`, { email: 'editor@example.org', role: 'editor', notify: false });
  const role = (r) => owner.json('PATCH', `${other}/members/${people.ids.editor}`, { role: r });
  await role('owner');
  const theirs = await make({}, editor, `${other}/template-links`);
  check((await info(viewer, theirs)).status === 200, 'Vorlagenlink: Gegenprobe Mitbesitzer');
  await role('editor');
  check((await use(viewer, theirs)).status === 404, 'Vorlagenlink: gilt nach dem Herabstufen weiter');
  await role('owner');
  check((await use(viewer, theirs)).status === 404, 'Vorlagenlink: lebt wieder auf');
  // Inkognito-Modus: widerrufen geht, erstellen nicht, und die Liste nennt niemanden
  const shut = await make({}, owner, `${other}/template-links`), oc = await pollClient(owner, other), hide = (active) => owner.json('POST', `${other}/ops`, { clientId: oc.client, ops: [{ op: 'incognito', active }] });
  await hide(true);
  const quiet = (await owner.json('GET', `${other}/template-links`)).links, live = quiet.find((l) => l.valid);
  check(live && quiet.every((l) => l.createdBy === null) && (await owner.call('POST', `${other}/template-links`, {})).status === 403, `Vorlagenlink: Inkognito-Modus ${JSON.stringify(quiet)}`);
  check((await editor.call('GET', `${other}/template-links`)).status === 200 && (await owner.call('DELETE', `${other}/template-links/${live.id}`)).status === 200, 'Vorlagenlink: im Inkognito-Modus nicht zu widerrufen');
  await hide(false);
  check((await info(viewer, shut)).status === 404, 'Vorlagenlink: gilt nach dem Widerruf im Inkognito-Modus');
  // Zu groß zum Kopieren: abgelehnt, bevor etwas geladen ist, und ohne eine Kopie zu verbrauchen
  const big = await make({}, owner, `${other}/template-links`), otherId = other.split('/').pop();
  await db.query(`INSERT INTO elements (board_id, id, data) SELECT $1, 'viel' || n, jsonb_build_object('id', 'viel' || n, 'type', 'sticky') FROM generate_series(1, 50001) n`, [otherId]);
  const tooBig = await use(viewer, big);
  check(tooBig.status === 409 && tooBig.text.includes('copy_too_big') && (await owner.json('GET', `${other}/template-links`)).links.every((l) => l.uses === 0), `Vorlagenlink: Größe → ${tooBig.status}`);
  await db.query(`DELETE FROM elements WHERE board_id = $1 AND id LIKE 'viel%'`, [otherId]);
  // Papierkorb und Vorgaben der Administration
  const last = await make({}, owner, `${other}/template-links`);
  await admin.json('PUT', '/api/admin/settings', { collab: { linkPasswordRequired: true } });
  check((await info(viewer, last)).status === 403, 'Vorlagenlink: gilt trotz Kennwortpflicht');
  await admin.json('PUT', '/api/admin/settings', { collab: { linkPasswordRequired: false } });
  check((await info(viewer, last)).status === 200, 'Vorlagenlink: ruht weiter');
  // Abschalten, während jemand kopiert
  const c = await db.pool.connect();
  try {
    const n = await mine(viewer);
    await c.query('BEGIN');
    await c.query(`UPDATE settings SET value = value || '{"templateLinks": false}' WHERE key = 'collab'`);
    let early = false;
    const open = use(viewer, last).then((r) => ((early = true), r));
    await new Promise((r) => setTimeout(r, 500));
    const waited = !early;
    await c.query('COMMIT');
    check(waited && (await open).status === 403 && (await mine(viewer)) === n, 'Vorlagenlink: Wettlauf mit dem Abschalten');
  } finally {
    c.release();
  }
  await set(false);
  await set(true);
  check((await info(viewer, last)).status === 404, 'Vorlagenlink: lebt nach dem Wiedereinschalten auf');
  const gone = await make({}, owner, `${other}/template-links`);
  await owner.json('DELETE', other);
  check((await info(viewer, gone)).status === 404, 'Vorlagenlink: gilt für ein Board im Papierkorb');
  await owner.json('POST', `/api/trash/${otherId}/restore`);
  check((await info(viewer, gone)).status === 200, 'Vorlagenlink: ruht nur, solange das Board im Papierkorb liegt');
  await set(false);
}

async function templateInfo(people) {
  const { admin, owner, stranger } = people;
  const els = [{ id: 'a', type: 'sticky', x: 0, y: 0, w: 10, h: 10, text: 'a' }], get = async (p, id) => (await p.json('GET', '/api/templates')).templates.find((t) => t.id === id);
  const own = (await owner.json('POST', '/api/templates', { name: 'Eigene', elements: els, lang: 'fr', tags: ['Planung'] })).id, org = (await admin.json('POST', '/api/templates', { name: 'Zentral', elements: els, org: true })).id;
  check((await get(owner, own)).lang === 'fr' && (await get(owner, own)).tags.join() === 'Planung', 'Vorlage: Sprache und Schlagwörter');
  const patch = (p, id, body) => p.call('PATCH', `/api/templates/${id}`, body);
  check([403, 404].includes((await patch(stranger, own, { name: 'x' })).status) && (await patch(owner, org, { featured: true })).status === 403 && (await patch(owner, own, { featured: true })).status === 400, 'Vorlage: fremde Änderung oder eigenes Hervorheben');
  check((await patch(owner, own, { lang: 'xx' })).status === 400 && (await patch(owner, own, { name: ' ' })).status === 400, 'Vorlage: Angaben ungeprüft');
  check((await patch(admin, org, { featured: true, lang: 'de' })).status === 200 && (await get(stranger, org)).featured === true && (await stranger.json('GET', '/api/templates')).templates[0].id === org, 'Vorlage: Hervorheben');
  await admin.json('DELETE', `/api/templates/${org}`);
  await owner.json('DELETE', `/api/templates/${own}`);
}

// Kommentare und Zusammenarbeit: Kennzeichen je Person, Profilbilder, Folgen über den Boardwechsel, Sperre einer Prüfung
async function collaboration(people) {
  const { admin, owner, editor, commenter, viewer, stranger, anon } = people;
  const db = require('../lib/db');
  const { id, url } = await ownBoard(owner, 'Zusammenarbeit', [
    { id: 'f1', type: 'frame', x: 0, y: 0, w: 400, h: 300, title: 'Entwurf', z: 1 }, { id: 'n1', type: 'sticky', x: 20, y: 20, w: 100, h: 100, text: 'drin', z: 2 },
    { id: 'geheimF', type: 'frame', x: 5000, y: 0, w: 400, h: 300, title: 'zu', concealed: true, z: 1 }]);
  for (const role of ['editor', 'commenter', 'viewer']) await owner.json('POST', `${url}/members`, { email: `${role}@example.org`, role, notify: false });
  const { token } = await owner.json('POST', `${url}/guest-links`, { role: 'commenter', days: 7 });
  const guest = new Person('gast-profil');
  await guest.json('POST', '/api/guest/join', { token, name: 'Profilgast', consent: true });
  const join = async (p, u = url) => {
    const { client, hello, next } = await pollClient(p, u);
    return { client, hello, next, send: (...ops) => p.call('POST', `${u}/ops`, { clientId: client, ops }).then((r) => r.data) };
  };
  const O = await join(owner), E = await join(editor);
  const comment = (who, o) => who.send({ op: 'comment', x: 500, y: 500, ...o });
  await comment(O, { action: 'add', id: 'k1', text: 'eins' });
  await comment(O, { action: 'add', id: 'versteckt', text: 'geheim', x: 5050, y: 50 });

  /* Kennzeichen: nur für einen selbst, nur an sichtbaren Threads */
  const mark = (p, body) => p.call('PUT', `${url}/comment-marks`, body);
  for (const p of [guest, stranger, anon]) for (const m of ['GET', 'PUT']) check([401, 403].includes((await p.call(m, `${url}/comment-marks`, m === 'PUT' ? { elementId: 'k1', pinned: true } : undefined)).status), `Kennzeichen: ${p.name} darf ${m}`);
  check(JSON.stringify((await mark(viewer, { elementId: 'k1', pinned: true })).data) === '{"pinned":["k1"],"unread":[]}', 'Kennzeichen: Anheften geht nicht');
  await mark(viewer, { elementId: 'k1', unread: true });
  check(JSON.stringify((await mark(viewer, { elementId: 'k1', pinned: false })).data) === '{"pinned":[],"unread":["k1"]}', 'Kennzeichen: beide Angaben hängen aneinander');
  check(JSON.stringify(await editor.json('GET', `${url}/comment-marks`)) === '{"pinned":[],"unread":[]}', 'Kennzeichen anderer sichtbar');
  const none = await mark(viewer, { elementId: 'gibtesnicht', unread: true }), hidden = await mark(viewer, { elementId: 'versteckt', unread: true }), frame = await mark(viewer, { elementId: 'f1', unread: true });
  check(none.status === 404 && hidden.status === 404 && none.text === hidden.text && frame.status === 404, 'Kennzeichen: Verborgenes verrät sich');
  check((await mark(viewer, { elementId: 'k1' })).status === 400 && (await mark(viewer, { elementId: 'k1', pinned: 'ja' })).status === 400, 'Kennzeichen: Ungültiges angenommen');
  await db.query(`INSERT INTO comment_marks (board_id, user_id, element_id, pinned) SELECT $1, $2, 'fest' || n, true FROM generate_series(1, 20) n`, [id, people.ids.viewer]);
  check((await mark(viewer, { elementId: 'k1', pinned: true })).status === 409, 'Kennzeichen: Grenze greift nicht');
  await owner.json('DELETE', `${url}/members/${people.ids.viewer}`);
  await owner.json('POST', `${url}/members`, { email: 'viewer@example.org', role: 'viewer', notify: false });
  check((await viewer.json('GET', `${url}/comment-marks`)).unread.length === 0, 'Kennzeichen überleben das Ende der Mitgliedschaft');

  /* Profilbild und Kurzbeschreibung */
  const put = async (p, bytes) => (await fetch(`${BASE}/api/auth/me/avatar`, { method: 'PUT', body: bytes, headers: { 'X-Vibeboard': '1', 'Content-Type': 'application/octet-stream', ...(p.cookie ? { Cookie: p.cookie } : {}) } })).status;
  const big = pngBytes();
  big.writeUInt32BE(20000, 16);
  for (const [what, bytes, status] of [['SVG', '<svg xmlns="http://www.w3.org/2000/svg"><script>1</script></svg>', 400], ['Text', 'x', 400], ['leer', '', 413], ['zu groß', Buffer.concat([pngBytes(), Buffer.alloc(101 * 1024)]), 413], ['zu viele Pixel', big, 400], ['GIF', Buffer.from('R0lGODlhAQABAAAAACwAAAAAAQABAAA=', 'base64'), 400]]) {
    const s = await put(owner, bytes);
    check(s === status, `Profilbild: ${what} → ${s}`);
  }
  // Aufnahmedaten speichert der Server auch dann nicht, wenn sie jemand am Browser vorbei mitschickt
  const withChunk = (type, text) => {
    const png = pngBytes(), extra = Buffer.alloc(12 + text.length);
    extra.writeUInt32BE(text.length, 0);
    extra.write(type + text, 4, 'latin1');
    return Buffer.concat([png.subarray(0, 33), extra, png.subarray(33)]);
  };
  check((await put(owner, withChunk('acTL', '12345678'))) === 400, 'Profilbild: animiertes PNG angenommen');
  check((await put(owner, withChunk('eXIf', 'GPS-GEHEIM'))) === 200, 'Profilbild: mit Aufnahmedaten abgelehnt statt bereinigt');
  const kept = (await db.one('SELECT data FROM user_avatars WHERE user_id = $1', [people.ids.owner])).data;
  check(kept.length > 0 && !kept.includes('GEHEIM') && !kept.includes('eXIf'), 'Profilbild: Aufnahmedaten gespeichert');
  check((await put(anon, pngBytes())) === 401 && [401, 403].includes(await put(guest, pngBytes())), 'Profilbild: ohne Konto angenommen');
  check((await put(owner, pngBytes())) === 200 && (await put(stranger, pngBytes('fremd'))) === 200, 'Profilbild: Hochladen geht nicht');
  await owner.json('PATCH', '/api/auth/me', { bio: '  Leitet\ndas \u202eProjekt ' + 'x'.repeat(300) });
  const me = await owner.json('GET', '/api/auth/me');
  check(me.user.bio.startsWith('Leitet das Projekt x') && [...me.user.bio].length === 160 && !!me.avatar, `Kurzbeschreibung: ${JSON.stringify(me.user.bio)}`);
  const avatar = (p, uid, u = url) => p.call('GET', `${u}/profiles/${uid}/avatar`);
  for (const p of [editor, commenter]) {
    const list = (await p.json('GET', `${url}/profiles`)).people;
    check(list.length === 1 && list[0].id === String(people.ids.owner) && Object.keys(list[0]).sort().join() === 'bio,id,rev', `Profile: ${p.name} sieht ${JSON.stringify(list)}`);
    check((await avatar(p, people.ids.owner)).status === 200, `Profilbild: ${p.name} sieht es nicht`);
    check((await avatar(p, people.ids.stranger)).status === 404 && (await avatar(p, 'x')).status === 404, `Profilbild: ${p.name} sieht das einer Person ohne Bezug zum Board`);
  }
  for (const p of [viewer, guest, stranger, anon]) for (const path of ['/profiles', `/profiles/${people.ids.owner}/avatar`]) check([401, 403].includes((await p.call('GET', url + path)).status), `Profile: ${p.name} liest ${path}`);
  check([403].includes((await editor.call('DELETE', `/api/admin/users/${people.ids.owner}/profile`)).status), 'Profil: ohne Administration entfernt');
  await admin.json('DELETE', `/api/admin/users/${people.ids.stranger}/profile`);
  check((await stranger.call('GET', '/api/auth/me/avatar')).status === 404 && !(await stranger.json('GET', '/api/auth/me')).avatar, 'Profil: Administration kann nicht entfernen');
  // Mit dem Konto verschwindet das Bild
  const gone = await admin.json('POST', '/api/admin/users', { name: 'geht', email: 'geht@example.org', password: PASSWORD, role: 'user' });
  check((await put(await login(new Person('geht'), 'geht@example.org'), pngBytes('geht'))) === 200, 'Profilbild: Gegenprobe');
  await admin.json('DELETE', `/api/admin/users/${gone.id}`);
  check((await db.query('SELECT 1 FROM user_avatars WHERE user_id = $1', [gone.id])).rows.length === 0, 'Profilbild überlebt das Konto');

  /* Folgen über den Boardwechsel: nur auf Boards, die man öffnen darf und schon kennt */
  const target = await ownBoard(owner, 'ZIELBOARD-GEHEIM');
  await owner.json('PATCH', target.url, { linkAccess: 'edit' }); // steht per Link offen, aber commenter kennt es nicht
  await owner.json('POST', `${target.url}/members`, { email: 'editor@example.org', role: 'viewer', notify: false });
  const ask = (p, uid = people.ids.commenter) => p.call('GET', `${url}/follow-next?user=${uid}`);
  const C = await join(commenter), V = await join(viewer);
  check((await ask(editor)).text === '{"board":null}', 'Folgen: Person ist noch da');
  // commenter geht auf das Zielboard; dafür darf und kennt es commenter jetzt
  await owner.json('POST', `${target.url}/members`, { email: 'commenter@example.org', role: 'commenter', notify: false });
  await join(commenter, target.url);
  // Wechsel der Rolle trennt die Verbindung zum alten Board: So verlässt commenter es sicher und sofort
  await owner.json('PATCH', `${url}/members/${people.ids.commenter}`, { role: 'editor' });
  check((await ask(editor)).data?.board === target.id, `Folgen: Mitglied erfährt das Ziel nicht: ${(await ask(editor)).text}`);
  const closed = await ask(viewer);
  check(closed.text === '{"board":null}', `Folgen: verrät ein Board, das nur per Link offen steht: ${closed.text}`);
  check((await ask(admin)).text === '{"board":null}', 'Folgen: ohne Verbindung zum Board beantwortet');
  check((await ask(viewer, people.ids.owner)).text === closed.text && (await ask(viewer, 'x')).text === closed.text, 'Folgen: Antworten unterscheiden sich');
  for (const p of [guest, stranger, anon]) check([401, 403].includes((await ask(p)).status), `Folgen: ${p.name} fragt`);
  void C;

  /* Einzelne zu sich holen: nur mit Bearbeitungsrecht */
  check((await viewer.call('POST', `${url}/signal`, { clientId: V.client, kind: 'summon', data: { to: 'x' } })).status === 403, 'Holen: Betrachter holt');

  /* Prüfung mit Sperre */
  const people3 = [people.ids.commenter];
  const lockIt = (reviewers) => editor.call('POST', `${url}/reviews`, { elementId: 'f1', reviewers, locked: true });
  check((await lockIt([people.ids.editor])).status === 400, 'Prüfung: Sperre nur mit sich selbst als prüfender Person');
  const M = await join(owner);
  for (const set of [{ reserveTools: true, editLock: false }, { reserveTools: false, editLock: true }]) {
    await M.send({ op: 'moderation', active: true, ...set });
    check((await lockIt(people3)).status === 403, `Prüfung: Sperre an der Moderation vorbei ${JSON.stringify(set)}`);
  }
  await M.send({ op: 'moderation', active: false }, { op: 'patch', id: 'f1', set: { modLock: true }, unset: [] });
  check((await lockIt(people3)).status === 409, 'Prüfung: Sperre auf einem gesperrten Element');
  await M.send({ op: 'patch', id: 'f1', set: {}, unset: ['modLock'] });
  await editor.json('POST', `${url}/reviews`, { elementId: 'f1', reviewers: people3, locked: true, due: '2020-01-01' });
  const review = async (p = editor) => (await p.json('GET', `${url}/reviews`)).reviews.find((r) => r.elementId === 'f1');
  const r1 = await review();
  check(r1.locked && r1.holds, 'Prüfung: Sperre wirkt nicht');
  const O2 = await join(owner), E2 = await join(editor);
  for (const w of [O2, E2]) check((await w.send({ op: 'patch', id: 'n1', set: { text: 'geändert' }, unset: [] })).blocked === 'reviewLock', 'Prüfung: Geprüftes lässt sich ändern');
  for (const p of [viewer, commenter]) check((await p.call('PATCH', `${url}/reviews/${r1.id}`, { locked: false })).status === 403, `Prüfung: ${p.name} hebt die Sperre auf`);
  check(await auditEntry(admin, 'review_locked', (e) => e.details?.board === id && e.details?.element === 'f1'), 'Prüfung: Sperre beim Anlegen fehlt im Protokoll');
  // Moderierende heben auf, setzen aber nicht; ohne Moderation gehört die Sperre wieder denen, die angefordert haben
  const setLock = async (p, on) => (await p.call('PATCH', `${url}/reviews/${r1.id}`, { locked: on })).status;
  await O2.send({ op: 'moderation', active: true, addFacilitator: String(people.ids.commenter) });
  // Seit dem Wechsel oben darf commenter bearbeiten. Ohne dieses Recht nützt auch der Eintrag in der Moderation nichts.
  const asRole = (role) => owner.json('PATCH', `${url}/members/${people.ids.commenter}`, { role });
  await asRole('commenter');
  check((await setLock(commenter, false)) === 403 && (await review()).holds, 'Prüfung: Moderation wirkt ohne das Recht zu bearbeiten');
  await asRole('editor');
  await O2.send({ op: 'moderation', addFacilitator: String(people.ids.commenter) });
  check((await setLock(commenter, false)) === 200 && !(await review()).holds, 'Prüfung: Moderierende heben die Sperre nicht auf');
  check((await setLock(commenter, true)) === 403 && (await setLock(editor, true)) === 403, 'Prüfung: Sperre während der Moderation gesetzt');
  await O2.send({ op: 'moderation', active: false });
  check((await setLock(editor, true)) === 200 && (await review()).holds, 'Prüfung: erneutes Sperren geht nicht');
  // Mahnung: einmal, nur an Ausstehende
  const due = async (p) => (await p.json('GET', '/api/notifications')).items.filter((n) => n.boardId === id && n.kind === 'review_due').length;
  const reviews = require('../lib/reviews');
  await reviews.remind();
  await reviews.remind();
  check((await due(commenter)) === 1 && (await due(editor)) === 0, `Prüfung: Mahnung ${await due(commenter)}/${await due(editor)}`);
  const decide = (p, body) => p.call('POST', `${url}/reviews/${r1.id}/decision`, body);
  check((await decide(commenter, { decision: 'changes' })).status === 400, 'Prüfung: Auflage ohne Beschreibung');
  check((await decide(owner, { decision: 'changes', comment: 'x' })).status === 403, 'Prüfung: Unbeteiligte entscheiden');
  check((await decide(commenter, { decision: 'changes', comment: 'Titel kürzen' })).status === 200, 'Prüfung: mit Änderungen annehmen geht nicht');
  const r2 = await review();
  check(r2.status === 'changes' && !r2.holds, `Prüfung: Stand ${r2.status}, Sperre ${r2.holds}`);
  check(!(await E2.send({ op: 'patch', id: 'n1', set: { text: 'geändert' }, unset: [] })).blocked && (await review()).status === 'changes', 'Prüfung: nach der Entscheidung noch gesperrt oder überholt');
  check((await editor.call('POST', `${url}/reviews/${r1.id}/restart`, { due: '2999-01-01' })).status === 200 && (await review()).holds && (await review()).due === '2999-01-01', 'Prüfung: neue Runde sperrt nicht wieder');
  check((await editor.call('PATCH', `${url}/reviews/${r1.id}`, { locked: false })).status === 200 && !(await review()).holds, 'Prüfung: Aufheben geht nicht');
  void E;
  // Mit dem Konto der letzten prüfenden Person endet die Sperre, auch auf einem gerade offenen Board
  const last = await admin.json('POST', '/api/admin/users', { name: 'prueft', email: 'prueft@example.org', password: PASSWORD, role: 'user' });
  await owner.json('POST', `${url}/members`, { email: 'prueft@example.org', role: 'commenter', notify: false });
  await O2.send({ op: 'upsert', el: { id: 'f9', type: 'frame', x: 9000, y: 0, w: 400, h: 300, title: 'Neun', z: 1 } });
  await owner.json('POST', `${url}/reviews`, { elementId: 'f9', reviewers: [last.id], locked: true });
  const rename = () => O2.send({ op: 'patch', id: 'f9', set: { title: 'anders' }, unset: [] });
  check((await rename()).blocked === 'reviewLock', 'Prüfung: Gegenprobe zur Kontolöschung');
  await admin.json('DELETE', `/api/admin/users/${last.id}`);
  check(!(await rename()).blocked, 'Prüfung: Sperre überlebt das Konto der prüfenden Person');
  await owner.json('DELETE', url);
  await owner.json('DELETE', target.url);
}

// Vertraulichkeitsstufen: Die Grenzen gelten für neue und schon bestehende Freigaben und auf jedem Weg, herabstufen darf nur, wer es soll
async function boardClasses(people) {
  const { admin, owner, editor, viewer, stranger } = people;
  const db = require('../lib/db');
  const set = (collab) => admin.json('PUT', '/api/admin/settings', { collab });
  const base = '/api/admin/board-classes';
  const { id, url } = await ownBoard(owner, 'Eingestuft', [{ id: 'n1', type: 'sticky', x: 0, y: 0, w: 100, h: 100, text: 'Inhalt', z: 1 }]);
  for (const role of ['editor', 'viewer']) await owner.json('POST', `${url}/members`, { email: `${role}@example.org`, role, notify: false });
  check((await owner.json('GET', `${url}/class`)).classes.length === 0 && (await owner.json('GET', '/api/boards')).classes.length === 0, 'Stufen: von Haus aus welche vorhanden');

  for (const bad of [{}, { name: ' ' }, { name: 'X', color: 'rot' }, { name: 'X', noLinks: 'ja' }]) check((await admin.call('POST', base, bad)).status === 400, `Stufen: ${JSON.stringify(bad)} angenommen`);
  const add = (body) => admin.json('POST', base, { color: '#e03131', ...body });
  const open = await add({ name: 'Offen' }), inside = await add({ name: 'Intern', isDefault: true }), strict = await add({ name: 'Streng', noLinks: true, noGuests: true, noCopy: true });
  for (const p of [owner, stranger]) for (const [m, u, b] of [['GET', base], ['POST', base, { name: 'X' }], ['PATCH', `${base}/${open.id}`, { name: 'X' }], ['DELETE', `${base}/${open.id}`]]) check((await p.call(m, u, b)).status === 403, `Stufen: ${p.name} verwaltet (${m})`);
  const classOf = async (p, bid) => (await myBoards(p)).find((b) => b.id === bid)?.class?.name || null;
  const put = (p, k, u = url) => p.call('PUT', `${u}/class`, { classId: k && k.id });
  check((await classOf(owner, id)) === null, 'Stufen: bestehendes Board wurde eingestuft');
  const fresh = await ownBoard(owner, 'Neu mit Standard');
  check((await classOf(owner, fresh.id)) === 'Intern', 'Stufen: Standard fehlt am neuen Board');

  // Wer einstuft
  for (const p of [editor, viewer, stranger]) check((await put(p, strict)).status === 403, `Stufen: ${p.name} stuft ein`);
  for (const bad of ['999999', 'x', {}]) check((await owner.call('PUT', `${url}/class`, { classId: bad })).status === 404, `Stufen: ${JSON.stringify(bad)} angenommen`);
  check((await owner.call('PUT', `${url}/class`, {})).status === 400, 'Stufen: ohne Angabe angenommen');

  // Freigaben aller Art, dann hochstufen
  await set({ boardEmbeds: true, boardEmbedSites: 'https://intranet.example.org', templateLinks: true, boardDisplays: true });
  await owner.json('PATCH', url, { linkAccess: 'edit', copyPolicy: 'all' });
  const screen = displayDevice(db, id);
  await screen.add(people.ids.owner);
  check(await screen.status() === 200, 'Stufen: Gegenprobe, Display');
  const gl = (await owner.json('POST', `${url}/guest-links`, { role: 'commenter', days: 7 })).token, embed = (await owner.json('POST', `${url}/embeds`, {})).token;
  const template = (await owner.json('POST', `${url}/template-links`, {})).path.split('#')[1];
  const guest = new Person('gast-stufe');
  await guest.json('POST', '/api/guest/join', { token: gl, name: 'Stufengast', consent: true });
  const shown = async () => {
    const r = await fetch(`${BASE}/api/embed`, { headers: { 'X-Embed-Token': embed } });
    await r.arrayBuffer();
    return r.status;
  };
  const reach = async () => [(await stranger.call('GET', url)).status, (await guest.call('GET', url)).status, await shown(), (await stranger.call('POST', '/api/template-links/info', { token: template })).status, (await editor.call('POST', `${url}/duplicate`)).status];
  const before = await reach();
  check(before.every((s) => s < 300), `Stufen: Gegenprobe vor dem Einstufen → ${before}`);
  const live = await pollClient(stranger, url);
  check((await put(owner, strict)).status === 200, 'Stufen: Besitzer kann nicht hochstufen');
  const after = await reach();
  check(after.every((s) => s >= 400 && s < 500), `Stufen: bestehende Freigaben gelten weiter → ${after}`);
  check((await stranger.call('POST', `${url}/ops`, { clientId: live.client, ops: [{ op: 'upsert', el: { id: 'spaet', type: 'sticky', x: 0, y: 0, w: 10, h: 10 } }] })).status >= 400, 'Stufen: offene Verbindung über den Link schreibt weiter');
  check((await viewer.call('GET', url)).status === 200 && (await owner.call('POST', `${url}/duplicate`)).status < 300, 'Stufen: Mitglied oder Besitzer verliert Rechte');
  const denied = async (method, path, body) => {
    const r = await owner.call(method, url + path, body);
    check(r.status === 403 && r.text.includes('"class_limit"'), `Stufen: ${method} ${path} ${JSON.stringify(body)} → ${r.status} ${r.text.slice(0, 120)}`);
  };
  await denied('PATCH', '', { linkAccess: 'view' });
  await denied('PATCH', '', { copyPolicy: 'editors' });
  await denied('POST', '/guest-links', { role: 'viewer', days: 7 });
  await denied('POST', '/embeds', {});
  await denied('POST', '/displays', { code: 'AAAA-AAAA' });
  check(await screen.status() === 404, 'Stufen: Display zeigt nach dem Hochstufen weiter an');
  await screen.add(people.ids.owner);
  check(await screen.status() === 404, 'Stufen: Datenbank lässt ein neues Display zu');
  await denied('POST', '/template-links', {});
  // Auch an den Routen vorbei: Die Datenbank hält die Grenzen ein
  await db.query(`UPDATE boards SET link_access = 'edit', copy_policy = 'all' WHERE id = $1`, [id]);
  const row = await db.one('SELECT link_access, copy_policy FROM boards WHERE id = $1', [id]);
  check(row.link_access === 'private' && row.copy_policy === 'owner', `Stufen: Datenbank lässt mehr zu → ${JSON.stringify(row)}`);

  // Kopien erben die Stufe
  const copy = (await owner.json('POST', `${url}/duplicate`)).id;
  check((await classOf(owner, copy)) === 'Streng', 'Stufen: Kopie verliert die Stufe');

  // Herabstufen: Mitbesitz genügt nicht, und Beendetes lebt nicht wieder auf
  await owner.json('PATCH', `${url}/members/${people.ids.editor}`, { role: 'owner' });
  const low = await put(editor, open);
  check(low.status === 403 && low.text.includes('class_lowering') && (await editor.json('GET', `${url}/class`)).lower === false, `Stufen: Mitbesitz stuft herab → ${low.status}`);
  await set({ classLowering: 'admins' });
  check((await put(owner, open)).status === 403 && (await put(owner, null)).status === 403, 'Stufen: Besitzer stuft trotz Vorgabe herab');
  check((await put(owner, open, `/api/boards/${copy}`)).status === 403, 'Stufen: Vorgabe über eine Kopie umgangen');
  await set({ classLowering: 'owner' });
  check((await put(owner, open)).status === 200, 'Stufen: Besitzer kann nicht herabstufen');
  const later = await reach();
  check(later.slice(0, 4).every((s) => s >= 400), `Stufen: Freigaben leben wieder auf → ${later}`);
  check((await put(editor, inside)).status === 200, 'Stufen: Mitbesitz stuft nicht hoch');
  check(await auditEntry(admin, 'board_class_lowered', (e) => e.details?.board === id && e.details.from === 'Streng' && e.details.to === 'Offen'), 'Stufen: Herabstufen fehlt im Protokoll');
  check(await auditEntry(admin, 'board_class_raised', (e) => e.details?.board === id && e.details.to === 'Streng'), 'Stufen: Hochstufen fehlt im Protokoll');

  // Eine Stufe nachträglich verschärfen, dann löschen
  await owner.json('PATCH', url, { linkAccess: 'view' });
  check((await stranger.call('GET', url)).status === 200, 'Stufen: Gegenprobe, Link wieder offen');
  await admin.json('PATCH', `${base}/${inside.id}`, { noLinks: true });
  check((await stranger.call('GET', url)).status === 403, 'Stufen: Verschärfen lässt bestehende Links offen');
  check((await admin.call('POST', base, { order: [open.id] })).status === 409, 'Stufen: unvollständige Reihenfolge angenommen');
  const used = await admin.call('DELETE', `${base}/${inside.id}`);
  check(used.status === 409 && used.text.includes('class_used'), `Stufen: benutzte Stufe ohne Rückfrage gelöscht → ${used.status}`);
  await owner.json('POST', `${fresh.url}/guest-links`, { role: 'viewer', days: 7 });
  await admin.json('DELETE', `${base}/${inside.id}?replace=${strict.id}`);
  check((await classOf(owner, fresh.id)) === 'Streng' && (await owner.json('GET', `${fresh.url}/guest-links`)).links.every((l) => l.revoked), 'Stufen: Ersatz beim Löschen gilt nicht für bestehende Freigaben');
  const listed = await admin.json('GET', base);
  check(listed.classes.length === 2 && listed.classes.find((k) => k.id === strict.id).boards >= 2, 'Stufen: Übersicht der Administration');

  // Eine höhere Stufe, die weniger verbietet: Der Wechsel hebt Grenzen auf und zählt darum als Herabstufen
  const odd = await add({ name: 'Gleichzeitig' }), race = await ownBoard(owner, 'Wettlauf');
  await owner.json('POST', `${race.url}/members`, { email: 'editor@example.org', role: 'editor', notify: false });
  await owner.json('PATCH', `${race.url}/members/${people.ids.editor}`, { role: 'owner' });
  await owner.json('PUT', `${race.url}/class`, { classId: strict.id });
  const lifted = await put(editor, odd, race.url);
  check(lifted.status === 403 && lifted.text.includes('class_lowering'), `Stufen: Mitbesitz hebt Grenzen über eine höhere Stufe auf → ${lifted.status}`);
  check((await put(owner, odd, race.url)).status === 200 && await auditEntry(admin, 'board_class_lowered', (e) => e.details?.board === race.id && e.details.to === 'Gleichzeitig'), 'Stufen: Grenzen aufheben steht nicht als Herabstufen im Protokoll');

  // Gleichzeitig verschärfen und freigeben: In keiner Reihenfolge bleibt ein verbotener Link gültig, und niemand sieht einen Serverfehler
  const c = await db.pool.connect();
  const blocked = async (what) => {
    for (let i = 0; i < 80; i++) {
      if ((await db.one('SELECT count(*)::int AS n FROM pg_locks WHERE NOT granted')).n) return;
      await new Promise((r) => setTimeout(r, 50));
    }
    check(false, `Stufen: ${what} wartet nicht`);
  };
  const valid = async () => (await db.one('SELECT count(*)::int AS n FROM guest_links WHERE board_id = $1 AND revoked_at IS NULL', [race.id])).n;
  try {
    await c.query('BEGIN');
    await c.query(`INSERT INTO guest_links (board_id, token_hash, role, expires_at, created_by) VALUES ($1, 'wettlauf', 'viewer', now() + interval '1 day', $2)`, [race.id, people.ids.owner]);
    const tighten = admin.call('PATCH', `${base}/${odd.id}`, { noGuests: true });
    await blocked('Verschärfen auf einen halbfertigen Link');
    // Andere Boards sind währenddessen nicht gesperrt
    const free = await Promise.race([owner.call('PATCH', fresh.url, { copyPolicy: 'owner' }), new Promise((r) => setTimeout(r, 3000, { status: 'wartet' }))]);
    check(free.status === 200, `Stufen: Verschärfen hält andere Boards auf → ${free.status}`);
    await c.query('COMMIT');
    check((await tighten).status === 200 && (await valid()) === 0, 'Stufen: Link aus dem Wettlauf bleibt gültig');
    await admin.json('PATCH', `${base}/${odd.id}`, { noGuests: false });

    await c.query('BEGIN');
    await c.query('UPDATE board_classes SET no_guests = true WHERE id = $1', [odd.id]);
    const link = owner.call('POST', `${race.url}/guest-links`, { role: 'viewer', days: 7 });
    await blocked('Link auf eine Stufe, die gerade verschärft wird');
    await c.query('COMMIT');
    const answer = await link;
    check(answer.status === 403 && answer.text.includes('class_limit') && (await valid()) === 0, `Stufen: Link während des Verschärfens → ${answer.status}`);

    // Der Standard wechselt gerade: Ein neues Board erhält den neuen, nie gar keinen
    await admin.json('PATCH', `${base}/${odd.id}`, { isDefault: true });
    await c.query('BEGIN');
    await c.query('UPDATE board_classes SET is_default = false WHERE is_default');
    await c.query('UPDATE board_classes SET is_default = true WHERE id = $1', [strict.id]);
    const born = ownBoard(owner, 'Während des Wechsels');
    await blocked('Neues Board auf den Wechsel des Standards');
    await c.query('COMMIT');
    check((await classOf(owner, (await born).id)) === 'Streng', 'Stufen: neues Board verpasst den Wechsel des Standards');

    // Dauert es zu lange, gibt es eine verständliche Meldung
    await c.query('BEGIN');
    await c.query('SELECT 1 FROM board_classes WHERE id = $1 FOR SHARE', [odd.id]);
    // Ohne admin.call: Das bricht nach 5 Sekunden ab, so lange wartet schon der Server
    const late = await fetch(`${BASE}${base}/${odd.id}`, { method: 'PATCH', signal: AbortSignal.timeout(20000), headers: { 'X-Vibeboard': '1', 'Content-Type': 'application/json', Cookie: admin.cookie }, body: '{"noGuests":false}' });
    const why = await late.text();
    check(late.status === 409 && why.includes('"conflict"'), `Stufen: lange Sperre → ${late.status} ${why.slice(0, 120)}`);
  } finally {
    await c.query('ROLLBACK');
    c.release();
  }
  for (const k of [open, strict, odd]) await admin.json('DELETE', `${base}/${k.id}?replace=none`);
  await set({ boardEmbeds: false, boardEmbedSites: '', templateLinks: false });
}

// Externe Teammitglieder sehen andere Externe in keiner Liste, ordnen nichts im Team und laden auf Teamboards niemanden ein
async function externalMembers(people) {
  const { admin, owner, editor } = people;
  const ext = [], marks = [];
  for (const n of [1, 2]) {
    marks[n] = `MARKE-EXTERN-${n}-${Math.random().toString(36).slice(2, 8)}`;
    const uid = (await admin.json('POST', '/api/admin/users', { name: marks[n], email: `extern${n}@example.org`, password: PASSWORD, role: 'user' })).id;
    ext[n] = Object.assign(await login(new Person(`extern${n}`), `extern${n}@example.org`), { uid: String(uid) });
  }
  const [, a, b] = ext;
  const team = (await owner.json('POST', '/api/teams', { name: 'Mit Externen' })).id, turl = `/api/teams/${team}`;
  const invite = async (p, email, role) => {
    await owner.json('POST', `${turl}/invitations`, { email, role });
    await p.json('POST', `/api/team-invitations/${team}/accept`);
  };
  await invite(editor, 'editor@example.org', 'member');
  for (const p of [a, b]) await invite(p, `${p.name}@example.org`, 'external');
  await b.json('PATCH', '/api/auth/me', { bio: `${marks[2]} Beschreibung` });
  await fetch(`${BASE}/api/auth/me/avatar`, { method: 'PUT', body: pngBytes(), headers: { 'X-Vibeboard': '1', 'Content-Type': 'application/octet-stream', Cookie: b.cookie } });
  const { id, url } = await ownBoard(owner, 'Teamboard');
  await owner.json('PATCH', url, { teamId: team, teamRole: 'editor', editorsManage: true });
  check((await a.call('GET', url)).status === 200, 'Extern: Gegenprobe, Teamboard öffnet sich');
  const steers = async (p) => (({ mine, steers }) => `${mine}/${steers}`)((await p.json('GET', url)).team);
  check((await steers(editor)) === 'true/true' && (await steers(a)) === 'true/false', `Teamrolle: wer sie ändern darf → ${await steers(editor)} ${await steers(a)}`);
  const texts = async (p) => Object.fromEntries(await Promise.all([turl, '/api/teams', '/api/boards', `${url}/people`, `${url}/people?assignable=1`, `${url}/people?roles=1`, `${url}/members`, `${url}/profiles`, `${url}/news`, '/api/feed', '/api/notifications']
    .map(async (path) => [path, (await p.call('GET', path)).text])));
  // Eigenes Board: Vorschläge und Einladen kommen hier aus den Teams der Person
  const own = await ownBoard(a, 'Eigenes Board');
  const inside = await texts(editor);
  check(inside[turl].includes(marks[1]) && inside[`${url}/people`].includes(marks[2]) && inside[`${url}/profiles`].includes(marks[2]), 'Extern: Gegenprobe, Interne sehen alle');
  for (const [path, text] of Object.entries(await texts(a))) check(!text.includes(marks[2]), `Extern: sieht andere Externe in ${path}`);
  check((await a.json('GET', turl)).members.some((m) => m.id === String(people.ids.editor)), 'Extern: Gegenprobe, sieht Interne nicht');
  const offered = (await a.json('GET', `${own.url}/share-candidates`)).candidates;
  check(offered.some((c) => c.id === String(people.ids.editor)) && !offered.some((c) => c.id === b.uid), `Extern: Vorschläge ${JSON.stringify(offered).slice(0, 200)}`);
  check((await a.call('POST', `${own.url}/members`, { userId: b.uid, role: 'viewer', notify: false })).status === 404, 'Extern: lädt andere Externe über die Kennung ein');
  const face = (p) => p.call('GET', `${url}/profiles/${b.uid}/avatar`).then((r) => r.status);
  check((await face(editor)) === 200 && (await face(a)) === 404, 'Extern: Profilbild anderer Externer');

  // Auf dem eigenen Board stehen alle Mitglieder in jeder Liste, auch zum Zuweisen und für Prüfungen. Für die andere externe Person gilt das nicht.
  await a.json('POST', `${own.url}/members`, { email: 'extern2@example.org', role: 'editor', notify: false });
  for (const path of ['people', 'people?assignable=1', 'people?roles=1', 'members', 'news', 'profiles']) check((await a.call('GET', `${own.url}/${path}`)).text.includes(marks[2]), `Extern: eigenes Board nennt Mitglieder nicht in ${path}`);
  // Verfasstes trägt den Namen, auch im Feed; „@Alle“ erreicht die andere Person, ohne sie der schreibenden zu nennen
  await admin.json('PUT', '/api/admin/settings', { collab: { activityFeed: true } });
  await b.json('POST', `${url}/news`, { text: 'Von der zweiten Person' });
  const wrote = (await a.json('GET', '/api/feed')).news.find((n) => n.boardId === id);
  check(wrote?.by === marks[2] && (await a.json('GET', `${url}/news`)).items.find((i) => i.kind === 'news')?.by === marks[2], `Extern: Verfasste Meldung ohne Namen → ${JSON.stringify(wrote)}`);
  await admin.json('PUT', '/api/admin/settings', { collab: { activityFeed: false } });
  const ac = await pollClient(a, url);
  const said = await a.call('POST', `${url}/ops`, { clientId: ac.client, ops: [{ op: 'comment', action: 'add', id: 'extern-alle', x: 0, y: 0, text: '@Alle bitte lesen', mentions: ['all'] }] });
  let heard = false;
  for (let i = 0; i < 60 && !heard; i++, await new Promise((r) => setTimeout(r, 50))) heard = (await b.json('GET', '/api/notifications')).items.some((n) => n.boardId === id && n.kind === 'mention_all');
  check(said.status === 200 && !said.text.includes(marks[2]) && !(await ac.next()).includes(marks[2]) && heard, `Extern: „@Alle“ → ${said.status}, gemeldet: ${heard}`);

  // Dasselbe im Arbeitsbereich: Mitgliederliste und Vorschau nennen andere Externe nicht, die Vorschau zählt sie aber mit
  const room = `/api/workspaces/${(await owner.json('POST', '/api/workspaces', { name: 'Mit Externen' })).id}`;
  for (const p of [a, b]) await owner.json('POST', `${room}/members`, { userId: p.uid, role: 'editor' });
  const before = await a.call('GET', `${room}/boards/${own.id}/preview`);
  check(before.data?.more === 1 && !before.text.includes(marks[2]) && !(await a.call('GET', room)).text.includes(marks[2]) && (await owner.call('GET', room)).text.includes(marks[2]), `Extern: Arbeitsbereich nennt andere Externe → ${before.text.slice(0, 200)}`);
  await owner.json('DELETE', room);

  // Einladen und Ordnen im Team
  const shut = async (method, path, body) => {
    const r = await a.call(method, path, body);
    check([403, 404].includes(r.status), `Extern: ${method} ${path} → ${r.status}`);
  };
  check((await a.json('GET', `${url}/members`)).canManage === false && (await editor.json('GET', `${url}/members`)).canManage === true, 'Extern: verwaltet Mitglieder des Teamboards');
  await shut('POST', `${url}/members`, { userId: String(people.ids.viewer), role: 'viewer', notify: false });
  await shut('POST', `${url}/members`, { email: 'viewer@example.org', role: 'viewer', notify: false });
  await shut('GET', `${url}/share-candidates`);
  await shut('POST', `${turl}/invitations`, { email: 'viewer@example.org', role: 'member' });
  await shut('PATCH', `${turl}/members/${a.uid}`, { role: 'admin' });
  await shut('POST', '/api/folders', { name: 'Ordner', teamId: team });
  await shut('PATCH', own.url, { teamId: team, teamRole: 'editor' });
  check((await owner.call('PATCH', `${turl}/members/${a.uid}`, { role: 'chef' })).status === 400, 'Extern: ungültige Rolle angenommen');

  // Wer in einem anderen Team mit einer der beiden Personen intern ist, kennt sie; nach dem Wechsel zur Mitgliedsrolle gilt die Einschränkung nicht mehr
  await owner.json('PATCH', `${turl}/members/${a.uid}`, { role: 'member' });
  check((await a.call('GET', turl)).text.includes(marks[2]) && (await a.call('GET', `${url}/people`)).text.includes(marks[2]), 'Extern: Rolle Mitglied sieht nicht alle');
  await owner.json('PATCH', `${turl}/members/${a.uid}`, { role: 'external' });
  check(!(await a.call('GET', `${url}/people`)).text.includes(marks[2]), 'Extern: Zurückstufen wirkt nicht sofort');
  check(await auditEntry(admin, 'team_role_changed', (e) => String(e.details?.team) === String(team)), 'Extern: Rollenwechsel fehlt im Protokoll');

  // Offene Einladung als extern gilt auch beim Beitritt über einen Link; ausgetreten kommt niemand als Mitglied zurück
  await admin.json('PUT', '/api/admin/settings', { collab: { teamLinks: true } });
  const token = (await owner.json('POST', `${turl}/links`, { days: 1, maxUses: 5 })).path.split('#')[1];
  await a.json('DELETE', `${turl}/members/${a.uid}`);
  check((await a.call('POST', '/api/team-links/join', { token })).status === 403, 'Extern: kommt über den Link als Mitglied zurück');
  await owner.json('POST', `${turl}/invitations`, { email: 'extern1@example.org', role: 'external' });
  await a.call('POST', '/api/team-links/join', { token });
  await a.call('POST', `/api/team-invitations/${team}/accept`);
  check((await owner.json('GET', turl)).members.find((m) => m.id === a.uid)?.role === 'external', 'Extern: Beitritt über den Link hebt die Rolle an');
  await admin.json('PUT', '/api/admin/settings', { collab: { teamLinks: false } });
}

// Neuigkeiten eines Boards und Aktivitätsfeed: nur mit Zugriff, ohne Uhrzeiten, ohne Inkognito und ohne Personen, die sich herausnehmen
async function newsAndFeed(people) {
  const { admin, owner, editor, commenter, viewer, stranger, anon } = people;
  const mark = `MARKE-NEUES-${Math.random().toString(36).slice(2, 8)}`;
  const { id, url } = await ownBoard(owner, `${mark}-Board`);
  for (const role of ['editor', 'commenter', 'viewer']) await owner.json('POST', `${url}/members`, { email: `${role}@example.org`, role, notify: false });
  const post = (p, text) => p.call('POST', `${url}/news`, { text });
  for (const p of [viewer, commenter, stranger, anon]) check([401, 403].includes((await post(p, 'x')).status), `Neuigkeiten: ${p.name} schreibt`);
  for (const bad of ['', '  ', null, 5, {}, 'x'.repeat(2001)]) check((await post(editor, bad)).status === 400, `Neuigkeiten: ${JSON.stringify(bad)?.slice(0, 20)} angenommen`);
  await viewer.json('PUT', `${url}/follow`, { follow: true });
  const nid = JSON.parse((await post(editor, `${mark}\nzweite Zeile`)).text).id;
  const read = await viewer.json('GET', `${url}/news`);
  const kinds = read.items.map((i) => i.kind);
  check(read.items.some((i) => i.id === nid && i.text === `${mark}\nzweite Zeile` && !i.mayDelete) && kinds.includes('created') && kinds.filter((k) => k === 'member').length === 3 && read.mayPost === false && read.follow === true, `Neuigkeiten: Zeitleiste ${JSON.stringify(read).slice(0, 300)}`);
  check(!(await stranger.call('GET', `${url}/news`)).text.includes(mark), 'Neuigkeiten: Fremde lesen mit');
  const bell = async (p) => (await p.json('GET', '/api/notifications')).items.filter((n) => n.boardId === id && n.kind === 'board_news').length;
  let told = 0;
  for (let i = 0; i < 40 && !told; i++) {
    told = await bell(viewer);
    if (!told) await new Promise((r) => setTimeout(r, 50));
  }
  check(told === 1 && (await bell(commenter)) === 0 && (await bell(editor)) === 0, `Neuigkeiten: Meldung an die Falschen → ${told}`);
  // Über einen Link mit Bearbeiten-Recht: lesen ja, allen schreiben nein
  await owner.json('PATCH', url, { linkAccess: 'edit' });
  check((await stranger.call('GET', `${url}/news`)).status === 200 && (await post(stranger, 'x')).status === 403, 'Neuigkeiten: Schreiben allein über den Link');

  // Feed: von Haus aus aus, dann nur eigene Boards
  const feed = (p) => p.json('GET', '/api/feed');
  check((await feed(viewer)).enabled === false, 'Feed: von Haus aus an');
  const set = (collab) => admin.json('PUT', '/api/admin/settings', { collab });
  await set({ activityFeed: true });
  const f = await feed(viewer);
  check(f.news.some((n) => n.boardId === id && n.text === `${mark} zweite Zeile` && /^\d{4}-\d\d-\d\d$/.test(n.day)) && f.boards.some((b) => b.boardId === id), `Feed: Neues fehlt → ${JSON.stringify(f).slice(0, 300)}`);
  check(!/\d\d:\d\d|\d{13}/.test(JSON.stringify([f.news, f.boards].map((l) => l.filter((x) => x.boardId === id)))), 'Feed: nennt Uhrzeiten');
  // Wer das Board nur über den Link kennt, und die Administration, haben es nicht im Feed
  for (const p of [stranger, admin]) check(!JSON.stringify(await feed(p)).includes(mark), `Feed: ${p.name} sieht ein fremdes Board`);
  check([401, 403].includes((await anon.call('GET', '/api/feed')).status), 'Feed: ohne Anmeldung');

  // Laufende Sitzung
  const here = async (p = viewer) => (await feed(p)).live.find((l) => l.boardId === id);
  check(!(await here()), 'Feed: Sitzung ohne Anwesende');
  const c = await pollClient(editor, url);
  check((await here())?.count === 1 && !(await here()).names && !(await here(editor)), `Feed: Sitzung ${JSON.stringify(await here())}`);
  await set({ feedNames: true });
  check((await here()).names.join() === 'editor', 'Feed: Namen trotz Einstellung nicht da');
  await editor.json('PATCH', '/api/auth/me', { feedPresence: false });
  check(!(await here()), 'Feed: zählt, wer sich herausgenommen hat');
  await editor.json('PATCH', '/api/auth/me', { feedPresence: true });
  check((await here())?.count === 1, 'Feed: Gegenprobe, wieder dabei');
  const oc = await pollClient(owner, url);
  await owner.json('POST', `${url}/ops`, { clientId: oc.client, ops: [{ op: 'incognito', active: true }] });
  check(!(await here()) && c.client && (await editor.call('GET', `${url}/news`)).status === 403 && (await post(editor, 'x')).status === 403, 'Feed: Inkognito-Modus taucht auf oder Neuigkeiten offen');
  await owner.json('POST', `${url}/ops`, { clientId: oc.client, ops: [{ op: 'incognito', active: false }] });

  // Löschen: eigene oder als Besitzer, samt Benachrichtigung
  const second = JSON.parse((await post(owner, 'vom Besitzer')).text).id;
  check((await editor.call('DELETE', `${url}/news/${second}`)).status === 404, 'Neuigkeiten: fremde Meldung gelöscht');
  await owner.json('DELETE', `${url}/news/${nid}`);
  check(!(await viewer.call('GET', '/api/notifications')).text.includes(mark + ' zweite') && !(await viewer.call('GET', `${url}/news`)).text.includes('zweite Zeile'), 'Neuigkeiten: Gelöschtes bleibt in der Glocke');
  // Zugriff entzogen: sofort weg, auch die Auszüge in der Glocke. Dasselbe im Papierkorb; mit dem Zugriff kommen sie wieder.
  await owner.json('PATCH', url, { linkAccess: 'private' });
  await commenter.json('PUT', `${url}/follow`, { follow: true });
  const third = JSON.parse((await post(editor, `${mark} dritte`)).text).id;
  for (const p of [viewer, commenter]) for (let i = 0; i < 60 && !(await p.call('GET', '/api/notifications')).text.includes(`${mark} dritte`); i++) await new Promise((r) => setTimeout(r, 50));
  const unread = async (p) => (await p.json('GET', '/api/notifications')).unread;
  const bells = [await unread(viewer), await unread(commenter)];
  check((await viewer.call('GET', '/api/notifications')).text.includes(`${mark} dritte`), 'Glocke: Gegenprobe, Meldung fehlt');
  await owner.json('DELETE', `${url}/members/${people.ids.viewer}`);
  check(!(await viewer.call('GET', '/api/notifications')).text.includes(mark) && (await unread(viewer)) < bells[0], 'Glocke: Auszüge nach dem Entzug');
  await owner.json('DELETE', url);
  check(!(await commenter.call('GET', '/api/notifications')).text.includes(mark) && (await unread(commenter)) < bells[1], 'Glocke: Auszüge aus dem Papierkorb');
  await owner.json('POST', `/api/trash/${id}/restore`);
  check((await commenter.call('GET', '/api/notifications')).text.includes(`${mark} dritte`) && (await unread(commenter)) === bells[1], 'Glocke: Meldung kommt mit dem Board nicht zurück');
  // Den eigenen Text nimmt man auch nach dem Herabstufen und auf dem archivierten Board zurück, fremden nicht
  await owner.json('PATCH', `${url}/members/${people.ids.editor}`, { role: 'viewer' });
  await owner.json('POST', `${url}/archive`);
  const mine = (await editor.json('GET', `${url}/news`)).items.filter((i) => i.kind === 'news');
  check(mine.find((i) => i.id === third)?.mayDelete === true && mine.filter((i) => i.id !== third).every((i) => !i.mayDelete), `Neuigkeiten: Löschrecht nach dem Herabstufen → ${JSON.stringify(mine)}`);
  check((await commenter.call('DELETE', `${url}/news/${third}`)).status === 404 && (await editor.call('DELETE', `${url}/news/${third}`)).status === 200, 'Neuigkeiten: eigene Meldung lässt sich nicht zurücknehmen');
  check(!(await commenter.call('GET', '/api/notifications')).text.includes(`${mark} dritte`), 'Neuigkeiten: Zurückgenommenes bleibt in der Glocke');
  check((await viewer.call('GET', `${url}/news`)).status === 403 && !JSON.stringify(await feed(viewer)).includes(mark), 'Feed: zeigt ein Board nach dem Entzug');
  await set({ activityFeed: false, feedNames: false });
}

// ZIP ohne Bibliothek lesen: Pfad → Inhalt
function unzip(buf) {
  const out = new Map(), end = buf.lastIndexOf(Buffer.from([0x50, 0x4b, 5, 6]));
  for (let at = buf.readUInt32LE(end + 16), n = buf.readUInt16LE(end + 10); n > 0; n--) {
    const packed = buf.readUInt32LE(at + 20), nl = buf.readUInt16LE(at + 28), xl = buf.readUInt16LE(at + 30), from = buf.readUInt32LE(at + 42);
    const start = from + 30 + buf.readUInt16LE(from + 26) + buf.readUInt16LE(from + 28), raw = buf.subarray(start, start + packed);
    out.set(buf.subarray(at + 46, at + 46 + nl).toString(), buf.readUInt16LE(at + 10) === 8 ? require('zlib').inflateRawSync(raw) : raw);
    at += 46 + nl + xl;
  }
  return out;
}

// Aufbewahrungspflicht: hält alles fest, ohne dass es auf dem Board auffällt; der Export ist der einzige Weg zu Privatem und nur für die Administration
async function legalHolds(people) {
  const { admin, owner, editor, viewer, stranger, anon } = people;
  const M = (n) => `MARKE-HALTEN-${n}-6b1f`, note = (id, x, more = {}) => ({ id, type: 'sticky', x, y: 0, w: 100, h: 100, text: M(id), z: 1, ...more });
  const { id, url } = await ownBoard(owner, 'Gehalten', [note('h1', 0), note('h2', 200), { id: 'hf', type: 'frame', x: 2000, y: 0, w: 500, h: 500, title: 'Verborgen', z: 2 }, note('h3', 2100, { y: 100 })]);
  await owner.json('POST', `${url}/members`, { email: 'editor@example.org', role: 'editor', notify: false });
  const oc = await pollClient(owner, url), ec = await pollClient(editor, url);
  const asOwner = (...ops) => owner.json('POST', `${url}/ops`, { clientId: oc.client, ops });
  const settle = () => new Promise((r) => setTimeout(r, 1500)); // Gelöschtes schreibt der Server gesammelt
  await asOwner({ op: 'patch', id: 'hf', set: { concealed: true }, unset: [] }, { op: 'comment', action: 'add', id: 'hk', x: 5, y: 5, text: M('kommentar') });
  // Anonym gesammelt und privat: im Export ohne Namen
  await owner.json('POST', `${url}/ops`, { clientId: oc.client, ops: [{ op: 'privateMode', action: 'start', active: true, anonymous: true }] });
  await editor.json('POST', `${url}/ops`, { clientId: ec.client, ops: [{ op: 'upsert', el: note('hp', 600) }] });
  const file = (await sendFile(owner, id, 'halten.pdf', `%PDF-1.4 ${M('datei')}`)).body.id;
  await settle();

  // Anlegen: nur die Administration, nur mit Anlass und genau einem Ziel
  for (const p of [owner, editor, stranger, anon]) check([401, 403].includes((await p.call('POST', '/api/admin/holds', { label: 'x', boardId: id })).status), `Aufbewahrung: ${p.name} legt sie an`);
  for (const [body, status] of [[{ boardId: id }, 400], [{ label: 'x' }, 400], [{ label: 'x', boardId: id, userId: '1' }, 400], [{ label: 'x', boardId: 'gibtesnicht' }, 404], [{ label: 'x', userId: '99999999' }, 404], [{ label: 'x', userId: "1' OR 1" }, 404]]) {
    check((await admin.call('POST', '/api/admin/holds', body)).status === status, `Aufbewahrung: ${JSON.stringify(body)} angenommen`);
  }
  const before = { board: (await owner.json('GET', url)), quota: JSON.stringify((await owner.json('GET', '/api/auth/me')).storage ?? null) };
  const held = await admin.json('POST', '/api/admin/holds', { label: M('anlass'), boardId: id });
  check(held.boards === 1, `Aufbewahrung: erfasst ${held.boards} Boards`);
  // Wer am Board arbeitet, erfährt nichts
  const after = await owner.json('GET', url);
  check(Object.keys(after).join() === Object.keys(before.board).join(), 'Aufbewahrung: Board sieht anders aus');
  for (const p of [owner, editor]) for (const path of [url, `${url}/activity`, `${url}/versions`, '/api/boards', '/api/notifications', '/api/auth/me']) check(!(await p.call('GET', path)).text.includes(M('anlass')), `Aufbewahrung: ${p.name} erfährt davon über ${path}`);

  // Löschen geht wie immer
  await owner.json('POST', `${url}/versions`, { label: M('version') });
  const recording = (await owner.json('POST', `${url}/recordings`, { durationMs: 2000, track: [] })).id;
  const chat = (await owner.json('POST', `${url}/chat`, { text: M('chat') })).msg.id;
  await asOwner({ op: 'delete', id: 'h1' }, { op: 'delete', id: 'h3' }, { op: 'delete', id: 'hk' });
  for (const path of [`recordings/${recording}`, `chat/${chat}`, `files/${file}`]) {
    const r = await owner.call('DELETE', `${url}/${path}`);
    check(r.status === 200, `Aufbewahrung: ${path} lässt sich nicht mehr löschen → ${r.status} ${r.text}`);
  }
  await settle();
  check((await owner.call('GET', `${url}/files/${file}`)).status === 404, 'Aufbewahrung: gelöschte Datei weiter abrufbar');

  // Papierkorb: keine Frist, kein endgültiges Löschen, kein Grund
  await owner.json('DELETE', url);
  const trash = (await owner.json('GET', '/api/trash')).boards.find((b) => b.id === id);
  check(trash && trash.purgeAt === null, `Aufbewahrung: Papierkorb nennt eine Frist → ${JSON.stringify(trash)}`);
  const gone = await owner.call('DELETE', `/api/trash/${id}`);
  check(gone.status === 409 && gone.data.code === 'board_kept' && !/aufbewahr|hold/i.test(gone.data.error), `Aufbewahrung: endgültig löschen → ${gone.status} ${gone.text}`);
  check((await owner.json('GET', '/api/trash')).boards.some((b) => b.id === id), 'Aufbewahrung: Board nach dem Versuch weg');

  // Export: nur bestätigt, einmal, für dieselbe Administration
  const list = await admin.json('GET', '/api/admin/holds'), detail = await admin.json('GET', `/api/admin/holds/${held.id}`);
  check(list.holds.some((h) => h.id === held.id && h.label === M('anlass') && !h.endedAt) && detail.boards[0].trashed && detail.boards[0].kept >= 6, `Aufbewahrung: Übersicht → ${JSON.stringify(detail)}`);
  check(list.usage.bytes > 0 && list.usage.large === false && list.holds.find((h) => h.id === held.id).bytes === detail.boards[0].keptBytes && detail.boards[0].capturedAt > 0, `Aufbewahrung: Größe oder Stand zu Beginn → ${JSON.stringify([list.usage, detail])}`);
  check(!/MARKE-HALTEN-(h|datei|chat|kom)/.test(JSON.stringify(detail)), 'Aufbewahrung: Übersicht zeigt Inhalte');
  const ask = (p, body, b = id) => p.call('POST', `/api/admin/holds/${held.id}/boards/${b}/export`, body);
  check((await ask(admin, {})).status === 400 && (await ask(admin, { confirm: 'true' })).status === 400, 'Export: ohne Bestätigung');
  for (const p of [owner, editor, stranger, anon]) check([401, 403].includes((await ask(p, { confirm: true })).status), `Export: ${p.name} darf ihn`);
  const free = await ownBoard(owner, 'Nicht gehalten');
  check((await ask(admin, { confirm: true }, free.id)).status === 404, 'Export: Board ohne Aufbewahrung');
  await admin.json('POST', '/api/admin/users', { name: 'zweite', email: 'zweite@example.org', password: PASSWORD, role: 'admin' });
  const second = await login(new Person('zweite'), 'zweite@example.org');
  const db = require('../lib/db'), space = (await db.one(`INSERT INTO workspaces (name) VALUES ('Raum der Prüfung') RETURNING id`)).id;
  await db.query('INSERT INTO workspace_boards (board_id, workspace_id) VALUES ($1, $2)', [id, space]);
  const { url: once } = (await ask(admin, { confirm: true })).data;
  for (const p of [second, owner, anon]) check([401, 403, 404].includes((await range(p, once)).status), `Export: ${p.name} löst einen fremden Abruf ein`);
  const got = await range(admin, once), zip = unzip(got.body), text = (n) => String(zip.get(n) ?? '');
  check(got.status === 200 && got.head.get('content-type') === 'application/zip' && got.head.get('cache-control') === 'no-store', `Export: → ${got.status}`);
  check((await range(admin, once)).status === 404, 'Export: Abruf gilt zweimal');
  const sums = text('SHA256SUMS').trim().split('\n').map((l) => l.split('  '));
  check(sums.length === zip.size - 1 && sums.every(([sum, n]) => crypto.createHash('sha256').update(zip.get(n) || '').digest('hex') === sum), 'Export: Prüfsummen stimmen nicht');
  const all = [...zip].map(([n, b]) => `${n}\n${b}`).join('\n');
  for (const n of ['h1', 'h2', 'h3', 'hp', 'kommentar', 'datei', 'chat', 'version', 'anlass']) check(all.includes(M(n)), `Export: ${n} fehlt`);
  const priv = JSON.parse(text('elements.json')).find((e) => e.id === 'hp');
  check(priv && !('author' in priv) && !('privName' in priv) && typeof priv.priv !== 'string' && !JSON.stringify(priv).includes(String(people.ids.editor) + '"'), `Export: anonymer Beitrag nennt die Person → ${JSON.stringify(priv)}`);
  check(JSON.parse(text('board.json')).workspace === 'Raum der Prüfung', 'Export: Arbeitsbereich fehlt');
  await db.query('DELETE FROM workspaces WHERE id = $1', [space]);
  check(JSON.parse(text('manifest.json')).hold.label === M('anlass'), 'Export: Angaben zum Anlass fehlen');
  let log = '';
  for (let i = 0; i < 40 && !log.includes('hold_export_done'); i++) {
    await new Promise((r) => setTimeout(r, 50));
    log = (await admin.call('GET', '/api/admin/audit?event=hold_export_done')).text;
  }
  check(log.includes(crypto.createHash('sha256').update(got.body).digest('hex')), 'Export: Prüfsumme des Archivs fehlt im Sicherheitsprotokoll');
  for (const e of ['hold_started', 'hold_export']) check((await admin.json('GET', `/api/admin/audit?event=${e}`)).entries.some((x) => x.details?.board === id && x.details.by === 'Admin'), `Aufbewahrung: ${e} fehlt im Sicherheitsprotokoll`);

  // Aufheben: danach geht endgültiges Löschen wieder, der Export nicht mehr
  check((await owner.call('POST', `/api/admin/holds/${held.id}/end`)).status === 403, 'Aufbewahrung: Besitzer hebt sie auf');
  const late = (await ask(admin, { confirm: true })).data.url;
  await admin.json('POST', `/api/admin/holds/${held.id}/end`);
  check((await admin.call('POST', `/api/admin/holds/${held.id}/end`)).status === 404, 'Aufbewahrung: zweimal aufgehoben');
  check((await range(admin, late)).status === 404 && (await ask(admin, { confirm: true })).status === 404, 'Export: nach dem Aufheben');
  check((await owner.json('GET', '/api/trash')).boards.find((b) => b.id === id)?.purgeAt === null, 'Aufbewahrung: Karenz nach dem Aufheben fehlt');
  check((await owner.call('DELETE', `/api/trash/${id}`)).status === 200, 'Aufbewahrung: nach dem Aufheben nicht löschbar');

  // Person: alle ihre Boards, auch künftige; das Konto lässt sich nicht löschen
  const uid = (await admin.json('POST', '/api/admin/users', { name: 'gehalten', email: 'gehalten@example.org', password: PASSWORD, role: 'user' })).id;
  const person = await login(new Person('gehalten'), 'gehalten@example.org');
  const own = await ownBoard(person, 'Vorher');
  await viewer.call('GET', '/api/auth/me');
  const h2 = await admin.json('POST', '/api/admin/holds', { label: 'Person', userId: uid });
  const next = await ownBoard(person, 'Nachher'), joined = await ownBoard(owner, 'Beigetreten');
  await owner.json('POST', `${joined.url}/members`, { email: 'gehalten@example.org', role: 'viewer', notify: false });
  const covers = (await admin.json('GET', `/api/admin/holds/${h2.id}`)).boards.map((b) => b.id);
  check([own, next, joined].every((b) => covers.includes(b.id)) && covers.length === 3, `Aufbewahrung: Boards der Person → ${covers.length}`);
  // Der Stand zu Beginn kommt im Hintergrund, auch bei später erfassten Boards
  let open = null;
  for (let i = 0; i < 300 && open !== 0; i++) {
    if (open !== null) await new Promise((r) => setTimeout(r, 200));
    open = (await admin.json('GET', '/api/admin/holds')).holds.find((h) => h.id === h2.id).pending;
  }
  check(open === 0, `Aufbewahrung: Stand zu Beginn fehlt bei ${open} Boards`);
  for (const way of ['transfer', 'delete']) {
    const r = await admin.call('DELETE', `/api/admin/users/${uid}?boards=${way}`);
    check(r.status === 409 && r.data.code === 'user_kept', `Aufbewahrung: Konto gelöscht (${way}) → ${r.status}`);
  }
  await admin.json('POST', `/api/admin/holds/${h2.id}/end`);
  // Eigene Aufbewahrung des Boards: Konto geht, das Board nur an die Administration
  const h3 = await admin.json('POST', '/api/admin/holds', { label: 'Board', boardId: own.id });
  const refused = await admin.call('DELETE', `/api/admin/users/${uid}?boards=delete`);
  check(refused.status === 409 && refused.data.code === 'board_kept', `Aufbewahrung: Konto samt Board gelöscht → ${refused.status}`);
  check((await admin.call('DELETE', `/api/admin/users/${uid}`)).status === 200 && (await admin.call('GET', own.url)).status === 200, 'Aufbewahrung: Konto löschen und Board übernehmen');
  await admin.json('POST', `/api/admin/holds/${h3.id}/end`);
}

// Überschreiben statt löschen, und nachträglich anonym Gewordenes: Der Export zeigt den Stand zu Beginn, aber in keiner Kopie einen Namen
async function legalHoldContent(people) {
  const { admin, owner, editor } = people;
  const M = (n) => `MARKE-STAND-${n}-6b1f`, note = (id, x, more = {}) => ({ id, type: 'sticky', x, y: 0, w: 100, h: 100, text: M(id), z: 1, ...more });
  const { id, url } = await ownBoard(owner, 'Stand', [note('s1', 0), { id: 'sf', type: 'frame', x: 2000, y: 0, w: 500, h: 500, title: 'Folie', z: 2 }]);
  await owner.json('POST', `${url}/members`, { email: 'editor@example.org', role: 'editor', notify: false });
  const oc = await pollClient(owner, url), ec = await pollClient(editor, url);
  const send = (p, c, ...ops) => p.json('POST', `${url}/ops`, { clientId: c.client, ops });
  const boardNote = await owner.json('PUT', `${url}/board-notes`, { text: M('notiz'), runs: [], rev: 0 }), slideNote = await owner.json('PUT', `${url}/slide-notes/sf`, { text: M('sprech'), rev: 0 });
  // Privat mit Namen, dann eine Version, dann die Aufbewahrung, dann löschen und erst danach anonym
  await send(owner, oc, { op: 'privateMode', action: 'start', active: true });
  await send(editor, ec, { op: 'upsert', el: note('p1', 600, { author: 'editor' }) }, { op: 'upsert', el: note('p2', 800, { author: 'editor' }) });
  await owner.json('POST', `${url}/versions`, { label: 'mit Namen' });
  const hold = await admin.json('POST', '/api/admin/holds', { label: 'Stand', boardId: id });
  const load = async () => {
    const { url: once } = await admin.json('POST', `/api/admin/holds/${hold.id}/boards/${id}/export`, { confirm: true });
    const got = await range(admin, once);
    check(got.status === 200, `Export: Stand → ${got.status}`);
    return unzip(got.body);
  };
  const some = (zip, re) => [...zip].filter(([n]) => re.test(n)).map(([, b]) => String(b)).join('\n');
  const before = await load();
  check(some(before, /^versions\//).includes('"privName": "editor"') && some(before, /^start\/.*elements/).includes('"privName": "editor"'), 'Export: Gegenprobe, vor dem Anonymisieren stehen keine Namen da');
  await send(editor, ec, { op: 'delete', id: 'p2' });
  await send(owner, oc, { op: 'privateMode', action: 'start', active: true, anonymous: true }, { op: 'patch', id: 's1', set: { text: 'überschrieben' }, unset: [] });
  await owner.json('PUT', `${url}/board-notes`, { text: '', runs: [], rev: boardNote.rev });
  await owner.json('PUT', `${url}/slide-notes/sf`, { text: '', rev: slideNote.rev });
  const zip = await load(), uid = String(people.ids.editor);
  for (const [what, re, marks] of [['Board', /^elements\.json$/, ['p1']], ['Versionen', /^versions\//, ['p1', 'p2']], ['Stand zu Beginn', /^start\/.*elements/, ['p1', 'p2', 's1']], ['Gelöschtes', /^removed\/element/, ['p2']]]) {
    const text = some(zip, re);
    check(marks.every((m) => text.includes(M(m))), `Export: ${what} unvollständig`);
    check(!text.includes('"privName"') && !text.includes('"author": "editor"') && !text.includes(`"priv": "${uid}"`), `Export: ${what} nennt die Person zu einem anonymen Beitrag`);
  }
  check(some(zip, /^elements\.json$/).includes('überschrieben') && !some(zip, /^elements\.json$/).includes(M('s1')), 'Export: heutiger Stand falsch');
  check(some(zip, /^start\/.*board-notes/).includes(M('notiz')) && some(zip, /^start\/.*slide-notes/).includes(M('sprech')), 'Export: Notizen zu Beginn fehlen');
  check(some(zip, /^removed\/boardNotes/).includes(M('notiz')) && some(zip, /^removed\/slideNote/).includes(M('sprech')), 'Export: geleerte Notizen fehlen');
  const db = new Client({ connectionString: process.env.DATABASE_URL });
  await db.connect();
  try {
    // Ohne Eintrag im Sicherheitsprotokoll verlässt kein Byte den Server
    await db.query(`ALTER TABLE audit_log ADD CONSTRAINT probe_export CHECK (event <> 'hold_export') NOT VALID`);
    const { url: once } = await admin.json('POST', `/api/admin/holds/${hold.id}/boards/${id}/export`, { confirm: true });
    const got = await range(admin, once);
    await db.query('ALTER TABLE audit_log DROP CONSTRAINT probe_export');
    check(got.status === 500 && got.body.indexOf('PK') !== 0, `Export ohne Protokoll → ${got.status}`);
    // Unterbrochen, bevor der Stand zu Beginn stand: Der Server holt es nach
    await db.query('UPDATE legal_hold_boards SET captured_at = NULL WHERE hold_id = $1', [hold.id]);
    let done = false;
    for (let i = 0; i < 300 && !done; i++) {
      await new Promise((r) => setTimeout(r, 200));
      done = (await db.query('SELECT captured_at IS NOT NULL AS x FROM legal_hold_boards WHERE hold_id = $1', [hold.id])).rows[0].x;
    }
    check(done, 'Aufbewahrung: Stand zu Beginn wird nicht nachgeholt');
    // Besetzte Tabelle: nach kurzem Warten eine Meldung, und nichts bleibt halb angelegt
    await db.query('BEGIN');
    await db.query('LOCK TABLE board_members IN ROW EXCLUSIVE MODE');
    const busy = await fetch(`${BASE}/api/admin/holds`, { method: 'POST', headers: { 'X-Vibeboard': '1', 'Content-Type': 'application/json', Cookie: admin.cookie }, body: JSON.stringify({ label: 'besetzt', userId: people.ids.viewer }) });
    await db.query('ROLLBACK');
    check(busy.status === 409 && (await busy.json()).error && !(await admin.json('GET', '/api/admin/holds')).holds.some((h) => h.label === 'besetzt'), `Aufbewahrung: besetzte Tabelle → ${busy.status}`);
  } finally {
    await db.end();
  }
  await admin.json('POST', `/api/admin/holds/${hold.id}/end`);
}

// Nach einem verlorenen Schlüssel startet der Server, die Anmeldung mit Kennwort geht, und die Administration erfährt, was fehlt
async function lostKey() {
  const db = require('../lib/db');
  const box = await db.one(`SELECT value->'pass' AS pass FROM settings WHERE key = 'smtp'`);
  const proc = await start({ CREDENTIALS_KEY: 'ein-anderer-schluessel-0123456789-0123' }, false);
  try {
    const admin = await login(new Person('admin'), 'admin@example.org');
    const { credentials } = await admin.json('GET', '/api/admin/overview');
    check(credentials.lost.smtp === 1 && credentials.lost.tracker === 1 && credentials.plain === 0, `Verlorener Schlüssel: Übersicht → ${JSON.stringify(credentials)}`);
    check((await admin.json('GET', '/api/admin/settings')).smtp.lost === true, 'Verlorener Schlüssel: Einstellungen melden nichts');
    const after = await db.one(`SELECT value->'pass' AS pass FROM settings WHERE key = 'smtp'`);
    check(JSON.stringify(after) === JSON.stringify(box), 'Verlorener Schlüssel: Gespeichertes verändert');
    // Token eintragen: Die Verbindung und ihre Boards bleiben, die Adresse ist nicht zu ändern
    const [conn] = (await admin.json('GET', '/api/admin/trackers')).connections, { id: board } = await db.one('SELECT id FROM boards WHERE deleted_at IS NULL LIMIT 1');
    await db.query(`INSERT INTO board_trackers (board_id, connection_id, query) VALUES ($1, $2, 'x') ON CONFLICT (board_id) DO UPDATE SET connection_id = EXCLUDED.connection_id`, [board, conn.id]);
    check(conn.lost === true && (await admin.call('PUT', `/api/admin/trackers/${conn.id}/token`, { secret: ' ' })).status === 400 && (await admin.call('PUT', '/api/admin/trackers/999999/token', { secret: 'x' })).status === 404, 'Token ersetzen: ungültige Angaben');
    const put = await admin.call('PUT', `/api/admin/trackers/${conn.id}/token`, { secret: SECRET.token, baseUrl: 'http://fremd.example.org' });
    const now = await admin.json('GET', '/api/admin/trackers'), row = await db.one('SELECT * FROM tracker_connections WHERE id = $1', [conn.id]);
    check(put.status === 200 && now.connections[0].lost === false && now.connections[0].baseUrl === conn.baseUrl && now.links.some((l) => l.boardId === board), `Token ersetzen → ${put.status} ${JSON.stringify(now)}`);
    check(row.sealed && !JSON.stringify(row).includes(SECRET.token) && !put.text.includes(SECRET.token), 'Token ersetzen: Klartext');
    let logged = '';
    for (let i = 0; i < 40 && !logged.includes('tracker_token_replaced'); i++) {
      await new Promise((r) => setTimeout(r, 50));
      logged = (await admin.call('GET', '/api/admin/audit?event=tracker_token_replaced')).text;
    }
    check(logged.includes(conn.name) && !logged.includes(SECRET.token), 'Token ersetzen: Sicherheitsprotokoll');
    // Viel Zurückgehaltenes: Hinweis ab der Schwelle
    const hold = require('../lib/legal-hold');
    hold.LIMITS.warnBytes = 1;
    check((await hold.usage()).large === true, 'Aufbewahrung: Schwelle für den Speicherbedarf wirkt nicht');
  } finally {
    await stop(proc);
  }
}

async function main() {
  staticChecks();
  const proc = await start();
  try {
    const list = routes();
    const admin = new Person('admin');
    await login(admin, 'admin@example.org');
    const names = ['owner', 'editor', 'commenter', 'viewer', 'stranger'];
    const people = { admin, anon: new Person('ohne Anmeldung'), ids: {} };
    for (const n of names) {
      const u = await admin.json('POST', '/api/admin/users', { name: n, email: `${n}@example.org`, password: PASSWORD, role: 'user' });
      people.ids[n] = u.id;
      people[n] = await login(new Person(n), `${n}@example.org`);
    }
    const ids = await seed(people);
    ids.uid = people.ids.owner;
    // Ein eigenes Formenpaket mit einem Symbol, damit die Routen einen echten Gegenstand haben
    ids.pack = (await people.admin.json('POST', '/api/admin/shape-packs', { name: 'Paket' })).id;
    await people.admin.json('POST', `/api/admin/shape-packs/${ids.pack}/icons`, { icons: [{ name: 'Kreis', svg: '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 10"><circle cx="5" cy="5" r="4"/></svg>' }] });
    ids.ownPack = (await people.owner.json('POST', '/api/own-shapes', { name: 'Eigenes Paket' })).id;
    await people.owner.json('POST', `/api/own-shapes/${ids.ownPack}/icons`, { icons: [{ name: SECRET.template, svg: SHAPE_SVG }] });
    await liveState(people, ids);
    await duplicates(people, ids);
    await operations(people, ids);
    await contributions(people, ids);
    await accessRequests(people, ids);
    await chat(people, ids);
    await hands(people, ids);
    await organize(people, ids);
    await commentExtras(people);
    await packImport(people);
    await contentSearch(people, ids);
    await restoreDeleted(people);
    await boardFollows(people);
    await severalAssignees(people);
    await joinCells(people);
    await publicApi(people, ids, list);
    await archive(people, ids, list);
    // Nach publicApi: Das prüft zuerst, dass die API von Haus aus aus ist
    await linkPasswords(people);
    await editorsManage(people);
    await copyPolicy(people);
    await coOwners(people);
    await sharePolicy(people);
    await slideNotes(people);
    await boardNotes(people);
    await documents(people);
    await syncedCopies(people);
    await defaultView(people);
    await boardConfig(people);
    await storageQuota(people);
    await linkCards(people);
    await attachments(people);
    await activities(people);
    await incognito(people, ids, list);
    await boardSecurity(people, ids);
    await embedding(people);
    await displays(people);
    await conferences(people);
    await teamDomains(people);
    await teamLinks(people);
    await boardDesk(people);
    await membersBulk(people);
    await folderCopies(people);
    await templateLinks(people);
    await templateInfo(people);
    await collaboration(people);
    await boardClasses(people);
    await externalMembers(people);
    await workspaceRoles(people, ids);
    await workspaceDetails(people);
    await mediaFiles(people);
    await voiceComments(people);
    await cameraRecordings(people);
    await areaTemplates(people);
    await newsAndFeed(people);
    await branding(people, ids);
    await otherPersonInTab(people);
    await ownShapes(people);
    await toolPresets(people);
    await imageSearch(people);
    await cloudFiles(people);
    await aiFunctions(people);
    await idleSignOut(people);
    await legalHolds(people);
    await legalHoldContent(people);
    await sweep(list, people, ids);
    const survived = await people.owner.call('GET', `/api/boards/${ids.id}/members`);
    check(survived.status === 200, 'Das Board hat den Test nicht überstanden');
    // Rechte, die während der Anfrage enden, Kennungen anderer Boards und Einzelfälle
    const tools = { BASE, PASSWORD, BODY, PUBLIC, STRANGER_ALLOWED, SECRET, PNG, Person, people, ids, list, admin, login, fill, leaks, allowed, check, ownBoard, pollClient, auditEntry };
    await rights.live(tools);
    await cardFiles(tools);
    await require('./admin-cases')(tools);
    // Administration: Geheimnisse werden auch ihr nicht ausgeliefert
    for (const r of list.filter((x) => x.method === 'GET' && x.pattern.startsWith('/api/admin'))) {
      const s = await admin.call('GET', fill(r, ids));
      check(!s.text.includes(SECRET.token), `Geheimnis in ${r.key}`);
    }
    // Außerhalb des Routers: Sie dürfen nichts Geheimes enthalten
    for (const p of ['/healthz', '/api/info', '/api/config']) check(!leaks((await people.anon.call('GET', p)).text).length, `Geheimes in ${p}`);
    // SCIM: aus, dann eingeschaltet ohne und mit falschem Token
    const scimPaths = ['/scim/v2/Users', '/scim/v2/ServiceProviderConfig', '/scim/v2/Schemas', '/scim/v2/ResourceTypes', `/scim/v2/Users/${ids.uid}`];
    for (const p of scimPaths) check((await people.anon.call('GET', p)).status === 404, `SCIM ohne Einschalten offen: ${p}`);
    await admin.json('PUT', '/api/admin/settings', { scim: { enabled: true } });
    const scim = await admin.json('POST', '/api/admin/scim/token');
    for (const p of scimPaths) check((await people.anon.call('GET', p)).status === 401, `SCIM ohne Token offen: ${p}`);
    await accountSecurity(admin, scim.token);
    await dataCases({ ...tools, scimToken: scim.token });
    await rights.accounts({ ...tools, scimToken: scim.token });
    await stop(proc);
    await credentialCases();
    await lostKey();
    console.log(`${list.length} Routen, ${checks} Prüfungen, ${failures} Fehler`);
  } finally {
    await stop(proc);
  }
  process.exit(failures ? 1 : 0);
}

main().catch((e) => {
  console.error('Abbruch:', e);
  process.exit(1);
});
