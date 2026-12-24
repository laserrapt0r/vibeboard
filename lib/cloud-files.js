'use strict';
// Dateien aus Nextcloud und anderen WebDAV-Servern auswählen und als Kopie auf ein Board legen. Nur lesen.
//   – Welche Server es gibt, legt allein die Administration fest. Personen wählen aus der Liste und können keine Adresse angeben.
//   – Jede Person verbindet ihr eigenes Konto. Die Zugangsdaten liegen verschlüsselt (lib/secret-box.js), gehen nie an einen Browser, auch nicht an
//     den eigenen, und nur an den Server, für den sie gelten: Weiterleitungen folgt der Abruf nie.
//   – Verbindungen gehen genau an die geprüfte IP-Adresse (lib/net-guard.js). Interne Netze nur, wenn die Administration den Server so eingetragen
//     hat; dieser Rechner selbst (Loopback) und die Adressen für Metadaten von Cloud-Anbietern bleiben auch dann gesperrt.
//   – Pfade kommen als Liste einzelner Namen. Was der Server über einen Ordner meldet, zählt nur, wenn es unmittelbar darin liegt.
//   – Antworten sind in Größe, Zeit und Anzahl begrenzt, XML liest public/js/xml-tree.js (ohne DTD, jedes Zeichen einmal).
//   – Im Protokoll stehen weder Pfade noch Dateinamen, Kontonamen oder Adressen.
const http = require('http');
const https = require('https');
const log = require('./log').child('cloud-files');
const db = require('./db');
const guard = require('./net-guard');
const box = require('./secret-box');
const settings = require('./settings');
const { turns } = require('./gate');
const { plainText } = require('./plain-text');
const XmlTree = require('../public/js/xml-tree.js');

const MAX_SERVERS = 20;
const MAX_LIST = 4 * 1024 * 1024; // Bytes einer Ordnerliste
const MAX_ENTRIES = 2000;
const MAX_DEPTH = 64;
const MAX_NAME = 255;
const SMALL = 64 * 1024;
const LIST_MS = 15000;
const FILE_MS = 60000;
const FLOW_MS = 20 * 60000; // so lange gilt eine begonnene Anmeldung bei Nextcloud
const AGENT = 'vibeboard';

const fail = (message, status = 400, code = undefined) => Object.assign(new Error(message), { status, code });
const gone = () => fail('Diesen Server gibt es nicht mehr.', 404);
const again = () => fail('Bitte verbinde dein Konto neu.', 409, 'cloud_reconnect');

// Wenige Abrufe zugleich: Ein träger Server soll weder Verbindungen noch Speicher binden
const turn = turns({ running: 12, mine: 2, waiting: 4, waitMs: 10000, message: 'Gerade laufen zu viele Abrufe. Versuche es gleich noch einmal.' });
const pull = turns({ running: 4, mine: 1, waiting: 3, waitMs: 20000, message: 'Gerade laufen zu viele Abrufe. Versuche es gleich noch einmal.' });

/* ---------------- Server (Administration) ---------------- */

const publicServer = (s) => ({ id: String(s.id), kind: s.kind, name: s.name });
const checkId = (id) => {
  if (!/^\d{1,18}$/.test(String(id))) throw gone();
};

async function enabled() {
  return box.ready() && !!(await settings.get()).collab.cloudFiles;
}
async function assertEnabled() {
  if (!(await enabled())) throw fail('Dateien aus Nextcloud und WebDAV sind in dieser Installation abgeschaltet.', 403);
}

async function servers() {
  return (await db.query('SELECT s.*, (SELECT count(*) FROM cloud_accounts a WHERE a.server_id = s.id) AS accounts FROM cloud_servers s ORDER BY s.name, s.id')).rows
    .map((s) => ({ ...publicServer(s), baseUrl: s.base_url, internal: s.internal, accounts: Number(s.accounts) }));
}

// Adresse eines Servers: ohne Zugangsdaten, Abfrage und Anker, bei Nextcloud bis vor /index.php bzw. /remote.php
function cleanBase(raw, kind, internal) {
  let u;
  try {
    u = new URL(String(raw || '').trim());
  } catch {
    throw fail('Bitte gib eine gültige Adresse an.');
  }
  if (!['https:', 'http:'].includes(u.protocol) || !u.hostname || u.username || u.password || u.search || u.hash || u.href.length > 1000) throw fail('Bitte gib eine gültige Adresse an.');
  if (u.protocol === 'http:' && !internal) throw fail('Ohne Verschlüsselung (http) sind nur Server im internen Netz erlaubt.');
  let path = u.pathname;
  if (kind === 'nextcloud') path = path.replace(/\/(?:index|remote)\.php(?:\/.*)?$/, '');
  while (path.endsWith('/')) path = path.slice(0, -1);
  return u.origin + path;
}

async function addServer(admin, body) {
  const kind = body.kind === 'webdav' ? 'webdav' : 'nextcloud', internal = body.internal === true;
  const name = plainText(body.name, 80);
  if (!name) throw fail('Bitte gib einen Namen an.');
  const base = cleanBase(body.baseUrl, kind, internal);
  if (Number((await db.one('SELECT count(*) AS n FROM cloud_servers')).n) >= MAX_SERVERS) throw fail(`Es sind höchstens ${MAX_SERVERS} Server möglich.`);
  const r = await db.one('INSERT INTO cloud_servers (kind, name, base_url, internal, created_by) VALUES ($1, $2, $3, $4, $5) ON CONFLICT (base_url) DO NOTHING RETURNING id', [kind, name, base, internal, admin.id]);
  if (!r) throw fail('Dieser Server ist schon eingetragen.', 409);
  return String(r.id);
}

// Die Verbindungen aller Personen gehen mit (ON DELETE CASCADE)
async function removeServer(id) {
  checkId(id);
  const r = await db.one('DELETE FROM cloud_servers WHERE id = $1 RETURNING name', [id]);
  if (!r) throw gone();
  for (const k of flows.keys()) if (k.endsWith(':' + id)) flows.delete(k);
}

/** Abgeschaltet: Zugangsdaten bleiben nicht auf Vorrat liegen */
async function forgetAll() {
  flows.clear();
  await db.query('DELETE FROM cloud_accounts');
}

/* ---------------- Abrufe ---------------- */

// Netzzugriff, austauschbar für Tests
const NET = { resolve: (host, internal) => (internal ? guard.resolveListed(host) : guard.resolvePublic(host)) };

const until = (signal, promise) => new Promise((resolve, reject) => {
  const stop = () => reject(fail('Der Server antwortet nicht.', 424));
  promise.catch(() => {});
  if (signal.aborted) return stop();
  signal.addEventListener('abort', stop, { once: true });
  return promise.then(resolve, reject).finally(() => signal.removeEventListener('abort', stop));
});

/**
 * Ein Abruf an den eingetragenen Server. path beginnt hinter dessen Adresse und ist fertig kodiert; er geht Zeichen für Zeichen hinaus, ohne dass
 * „..“ noch einmal aufgelöst würde. Liefert { status, type, body }.
 */
async function request(server, { method = 'GET', path, auth = null, headers = {}, body = null, max = SMALL, ms = LIST_MS }) {
  if (/[^\x21-\x7e]/.test(path)) throw fail('Dieser Pfad ist ungültig.');
  const base = new URL(server.base_url), stop = new AbortController(), timer = setTimeout(() => stop.abort(), ms);
  const prefix = base.pathname === '/' ? '' : base.pathname;
  try {
    const target = await until(stop.signal, NET.resolve(base.hostname, server.internal)).catch((e) => {
      throw e.status ? e : fail('Der Server ist nicht erreichbar.', 424);
    });
    return await until(stop.signal, new Promise((resolve, reject) => {
      const req = (base.protocol === 'https:' ? https : http).request({
        protocol: base.protocol, hostname: base.hostname.replace(/^\[|\]$/g, ''), port: base.port || undefined, path: prefix + path, method, agent: false, signal: stop.signal,
        headers: { 'User-Agent': AGENT, 'Accept-Encoding': 'identity', ...(auth ? { Authorization: 'Basic ' + Buffer.from(`${auth.login}:${auth.password}`).toString('base64') } : {}), ...(body ? { 'Content-Length': Buffer.byteLength(body) } : {}), ...headers },
        lookup: guard.pinned(target), timeout: 10000,
      }, (res) => {
        const quit = (e) => {
          reject(e);
          req.destroy();
        };
        res.on('error', reject);
        const status = res.statusCode, coded = res.headers['content-encoding'];
        // Einer Weiterleitung zu folgen, hieße die Zugangsdaten woandershin zu schicken
        if (status >= 300 && status < 400) return quit(fail('Der Server leitet auf eine andere Adresse weiter. Die Administration muss seine endgültige Adresse eintragen.', 424));
        if (coded && coded !== 'identity') return quit(fail('Der Server antwortet unerwartet.', 424));
        if (Number(res.headers['content-length']) > max && status < 300 && method !== 'HEAD') return quit(fail('Die Antwort ist zu groß.', 413, 'cloud_big'));
        const chunks = [];
        let n = 0;
        res.on('data', (d) => {
          n += d.length;
          if (n > max) return quit(fail('Die Antwort ist zu groß.', 413, 'cloud_big'));
          return chunks.push(d);
        });
        res.on('end', () => (res.complete ? resolve({ status, type: res.headers['content-type'] || '', body: Buffer.concat(chunks) }) : reject(fail('Die Verbindung zum Server ist abgebrochen.', 424))));
        return undefined;
      });
      req.on('timeout', () => req.destroy(fail('Der Server antwortet nicht.', 424)));
      req.on('error', reject);
      req.end(body || undefined);
    }));
  } catch (e) {
    log.debug('Abruf gescheitert', { server: String(server.id), code: e.code, status: e.status });
    throw e.status ? e : fail('Der Server ist nicht erreichbar.', 424);
  } finally {
    clearTimeout(timer);
  }
}

function assertAnswer(r) {
  if (r.status === 401) throw fail('Der Server hat die Zugangsdaten abgelehnt. Bitte verbinde dein Konto neu.', 409, 'cloud_reconnect');
  if (r.status === 403) throw fail('Der Server erlaubt dir das nicht.', 424);
  if (r.status === 404) throw fail('Der Ordner oder die Datei ist dort nicht mehr vorhanden.', 404);
  if (r.status === 429) throw fail('Der Server ist überlastet. Bitte warte einen Moment.', 429);
  if (r.status < 200 || r.status >= 300) throw fail(`Der Server antwortet mit Fehler ${r.status}.`, 424);
}

/* ---------------- Pfade ---------------- */

// Ein Name im Pfad. Verschlüsselte Punkte und Schrägstriche lehnen wir ab, falls ein Server zweimal entschlüsselt.
const nameOk = (s) => typeof s === 'string' && s.length > 0 && s.length <= MAX_NAME && s !== '.' && s !== '..' && !/[/\\\p{Cc}]/u.test(s) && !/%(?:2e|2f|5c|00)/i.test(s) && s.isWellFormed();
function cleanPath(path, { file = false } = {}) {
  if (!Array.isArray(path) || path.length > MAX_DEPTH || (file && !path.length) || !path.every(nameOk)) throw fail('Dieser Pfad ist ungültig.');
  return path;
}
const encodePath = (parts) => parts.map((p) => '/' + encodeURIComponent(p)).join('');
const rootOf = (server, account) => (server.kind === 'nextcloud' ? ['remote.php', 'dav', 'files', account.home] : []);

/* ---------------- Konten ---------------- */

const bind = (userId, serverId) => `cloud:${userId}:${serverId}`;

async function serverOf(id) {
  checkId(id);
  const s = await db.one('SELECT * FROM cloud_servers WHERE id = $1', [id]);
  if (!s) throw gone();
  return s;
}

async function accountOf(userId, server) {
  const row = await db.one('SELECT secret FROM cloud_accounts WHERE user_id = $1 AND server_id = $2', [userId, server.id]);
  const a = row && box.open(row.secret, bind(userId, server.id));
  if (!a) throw again();
  return a;
}

/** Server zur Auswahl mit dem eigenen Stand: verbunden oder nicht, als wer */
async function overview(userId) {
  await assertEnabled();
  const rows = (await db.query('SELECT s.*, a.secret FROM cloud_servers s LEFT JOIN cloud_accounts a ON a.server_id = s.id AND a.user_id = $1 ORDER BY s.name, s.id', [userId])).rows;
  return rows.map((s) => {
    const a = s.secret ? box.open(s.secret, bind(userId, s.id)) : null;
    return { ...publicServer(s), connected: !!a, login: a?.login || null };
  });
}

// Prüft die Zugangsdaten am Server und liefert den Ort der eigenen Dateien. Bei Nextcloud ist das die Kennung des Kontos, nicht der Anmeldename.
async function verify(server, auth) {
  if (server.kind !== 'nextcloud') {
    await readFolder(server, { ...auth, home: null }, []);
    return null;
  }
  const r = await request(server, { path: '/ocs/v2.php/cloud/user?format=json', auth, headers: { 'OCS-APIRequest': 'true', Accept: 'application/json' } });
  assertAnswer(r);
  let id;
  try {
    id = JSON.parse(r.body.toString('utf8'))?.ocs?.data?.id;
  } catch { /* keine Nextcloud */ }
  if (!nameOk(id)) throw fail('Der Server antwortet nicht wie eine Nextcloud. Bitte wende dich an die Administration.', 424);
  return id;
}

async function save(user, server, auth, issued) {
  let home;
  try {
    home = await verify(server, auth);
  } catch (e) {
    if (e.code === 'cloud_reconnect') throw fail('Der Server hat die Zugangsdaten abgelehnt.', 422);
    throw e;
  }
  await assertEnabled(); // Die Prüfung dauert: inzwischen kann alles abgeschaltet sein
  const secret = box.seal({ login: auth.login, password: auth.password, home, issued }, bind(user.id, server.id));
  try {
    await db.query('INSERT INTO cloud_accounts (user_id, server_id, secret) VALUES ($1, $2, $3) ON CONFLICT (user_id, server_id) DO UPDATE SET secret = EXCLUDED.secret, created_at = now()', [user.id, server.id, secret]);
  } catch (e) {
    if (e.code === '23503') throw gone(); // Server inzwischen entfernt
    throw e;
  }
  // Genau dazwischen abgeschaltet: Das Aufräumen kann vor dem Eintragen gelaufen sein
  if (!(await enabled())) {
    await db.query('DELETE FROM cloud_accounts WHERE user_id = $1 AND server_id = $2', [user.id, server.id]);
    await assertEnabled();
  }
}

async function connect(user, serverId, { login: typed, password }) {
  await assertEnabled();
  const login = typeof typed === 'string' ? typed.trim() : null;
  const server = await serverOf(serverId);
  const ok = (v, max) => typeof v === 'string' && v.length > 0 && v.length <= max && !/\p{Cc}/u.test(v);
  // Der Doppelpunkt trennt bei dieser Anmeldung Name und Kennwort
  if (!ok(login, 255) || login.includes(':') || !ok(password, 500)) throw fail('Bitte gib Benutzername und App-Kennwort an.');
  await withTurn(user, null, () => save(user, server, { login, password }, false));
}

async function withTurn(user, res, work) {
  const leave = await turn(user.id, res);
  try {
    return await work();
  } finally {
    leave();
  }
}

/* ---- Anmeldung im Browser bei Nextcloud („Login Flow v2“): vibeboard sieht nie das eigentliche Kennwort ---- */

const flows = new Map(); // „Person:Server“ → { token, path, until }. Nur im Speicher, der Browser erfährt nichts davon

// Beide Adressen kommen vom Server. Sie müssen zu ihm selbst gehören, sonst ginge das Einmal-Token oder die Person woandershin.
function ownUrl(server, raw) {
  try {
    const u = new URL(raw), base = new URL(server.base_url), prefix = base.pathname === '/' ? '' : base.pathname;
    return u.origin === base.origin && !u.username && !u.password && u.pathname.startsWith(prefix + '/') && u.href.length <= 2000 ? { url: u, rest: u.pathname.slice(prefix.length) + u.search } : null;
  } catch {
    return null;
  }
}

async function startFlow(user, serverId) {
  await assertEnabled();
  const server = await serverOf(serverId);
  const other = () => fail('Die Anmeldung im Browser bietet dieser Server nicht an. Bitte gib Benutzername und App-Kennwort ein.', 424, 'cloud_manual');
  if (server.kind !== 'nextcloud') throw other();
  const r = await withTurn(user, null, () => request(server, { method: 'POST', path: '/index.php/login/v2' }));
  let data = null;
  try {
    data = r.status === 200 ? JSON.parse(r.body.toString('utf8')) : null;
  } catch { /* keine Nextcloud */ }
  const login = ownUrl(server, data?.login), poll = ownUrl(server, data?.poll?.endpoint), token = data?.poll?.token;
  if (!login || !poll || typeof token !== 'string' || !/^[\x21-\x7e]{16,500}$/.test(token)) throw other();
  for (const [k, f] of flows) if (f.until < Date.now()) flows.delete(k);
  flows.set(`${user.id}:${server.id}`, { token, path: poll.rest, until: Date.now() + FLOW_MS });
  return { url: login.url.href };
}

/** true, sobald die Person die Anmeldung bei Nextcloud bestätigt hat */
async function checkFlow(user, serverId) {
  await assertEnabled();
  const server = await serverOf(serverId), key = `${user.id}:${server.id}`, flow = flows.get(key);
  if (!flow || flow.until < Date.now()) {
    flows.delete(key);
    throw fail('Die Anmeldung ist abgelaufen. Bitte beginne noch einmal.', 410);
  }
  return withTurn(user, null, async () => {
    const r = await request(server, { method: 'POST', path: flow.path, headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: 'token=' + encodeURIComponent(flow.token) });
    if (r.status === 404) return false; // noch nicht bestätigt
    if (flows.get(key) !== flow) return false;
    flows.delete(key); // Die Antwort gibt es nur einmal
    assertAnswer(r);
    let data = null;
    try {
      data = JSON.parse(r.body.toString('utf8'));
    } catch { /* unten */ }
    if (typeof data?.loginName !== 'string' || typeof data?.appPassword !== 'string' || !data.appPassword) throw fail('Der Server antwortet unerwartet.', 424);
    await save(user, server, { login: data.loginName, password: data.appPassword }, true);
    return true;
  });
}

async function disconnect(user, serverId) {
  checkId(serverId);
  flows.delete(`${user.id}:${serverId}`);
  const row = await db.one('DELETE FROM cloud_accounts WHERE user_id = $1 AND server_id = $2 RETURNING secret', [user.id, serverId]);
  if (!row) return false;
  const a = box.open(row.secret, bind(user.id, serverId)), server = await db.one('SELECT * FROM cloud_servers WHERE id = $1', [serverId]);
  // Ein selbst ausgestelltes App-Kennwort widerrufen. Gelingt es nicht, steht es weiter in den Einstellungen der Nextcloud.
  if (a?.issued && server) await request(server, { method: 'DELETE', path: '/ocs/v2.php/core/apppassword', auth: a, headers: { 'OCS-APIRequest': 'true' }, ms: 5000 }).catch(() => {});
  return true;
}

/* ---------------- Ordner und Dateien ---------------- */

const PROPFIND = '<?xml version="1.0" encoding="utf-8"?><d:propfind xmlns:d="DAV:"><d:prop><d:resourcetype/><d:getcontentlength/><d:getlastmodified/></d:prop></d:propfind>';

// Pfad aus einer Antwort in einzelne Namen zerlegt; null, wenn er unbrauchbar ist
function hrefParts(href) {
  const path = href.trim().replace(/^https?:\/\/[^/?#]*/i, '');
  if (!path.startsWith('/')) return null;
  try {
    return path.split('/').filter(Boolean).map(decodeURIComponent);
  } catch {
    return null;
  }
}

/** Einträge eines Ordners aus der Antwort eines WebDAV-Servers. at: Namen des angefragten Ordners ab der Wurzel des Hosts */
function readListing(text, at) {
  const { child, children, textOf } = XmlTree;
  let root;
  try {
    root = XmlTree.parse(text, { depth: 20, nodes: 100000, attrs: 20 });
  } catch {
    throw fail('Der Server antwortet unerwartet.', 424);
  }
  if (root.name !== 'multistatus') throw fail('Der Server antwortet unerwartet.', 424);
  const same = (a, b) => a === b || a.normalize('NFC') === b.normalize('NFC');
  const entries = new Map();
  let more = false;
  for (const r of children(root, 'response')) {
    const parts = hrefParts(textOf(child(r, 'href')));
    // Nur was unmittelbar im angefragten Ordner liegt: Alles andere hat niemand verlangt
    if (!parts || parts.length !== at.length + 1 || !at.every((p, i) => same(p, parts[i]))) continue;
    const name = parts.at(-1);
    if (!nameOk(name) || entries.has(name)) continue;
    const prop = child(children(r, 'propstat').find((p) => / 200( |$)/.test(textOf(child(p, 'status')))), 'prop');
    if (!prop) continue;
    if (entries.size >= MAX_ENTRIES) {
      more = true;
      break;
    }
    const folder = !!child(child(prop, 'resourcetype'), 'collection'), size = Number(textOf(child(prop, 'getcontentlength'))), time = Date.parse(textOf(child(prop, 'getlastmodified')).slice(0, 60));
    entries.set(name, { name, folder, size: !folder && Number.isSafeInteger(size) && size >= 0 ? size : null, modified: Number.isFinite(time) ? time : null });
  }
  return { entries: [...entries.values()], more };
}

async function readFolder(server, account, path) {
  const inner = [...rootOf(server, account), ...path];
  let r;
  try {
    r = await request(server, { method: 'PROPFIND', path: encodePath(inner) + '/', auth: account, headers: { Depth: '1', 'Content-Type': 'application/xml; charset=utf-8', Accept: 'application/xml, text/xml' }, body: PROPFIND, max: MAX_LIST });
  } catch (e) {
    throw e.code === 'cloud_big' ? fail('Dieser Ordner enthält zu viele Dateien.', 413) : e;
  }
  assertAnswer(r);
  if (r.status !== 207) throw fail('Der Server antwortet unerwartet.', 424);
  return readListing(r.body.toString('utf8'), [...hrefParts(new URL(server.base_url).pathname) || [], ...inner]);
}

async function list(user, serverId, path, res = null) {
  await assertEnabled();
  cleanPath(path);
  const server = await serverOf(serverId), account = await accountOf(user.id, server);
  return withTurn(user, res, () => readFolder(server, account, path));
}

/** Inhalt einer Datei: { name, body }. max in Bytes. Geprüft und gespeichert wird erst danach (lib/files.js). */
async function read(user, serverId, path, max, res = null) {
  await assertEnabled();
  cleanPath(path, { file: true });
  const server = await serverOf(serverId), account = await accountOf(user.id, server);
  const leave = await pull(user.id, res);
  try {
    const r = await request(server, { path: encodePath([...rootOf(server, account), ...path]), auth: account, max, ms: FILE_MS });
    assertAnswer(r);
    // Inzwischen getrennt oder Server entfernt: Dann kommt auch nichts mehr an
    await accountOf(user.id, await serverOf(serverId));
    return { name: path.at(-1), body: r.body };
  } finally {
    leave();
  }
}

/** Für die Administration: Antwortet unter der Adresse das Erwartete? Zugangsdaten braucht es dafür nicht. */
async function test(serverId) {
  const server = await serverOf(serverId);
  try {
    if (server.kind === 'nextcloud') {
      const r = await request(server, { path: '/status.php' });
      if (r.status !== 200 || typeof JSON.parse(r.body.toString('utf8')).versionstring !== 'string') throw fail('Unter dieser Adresse antwortet keine Nextcloud.');
    } else {
      const r = await request(server, { method: 'PROPFIND', path: '/', headers: { Depth: '0' }, max: MAX_LIST });
      if (![207, 401].includes(r.status)) throw fail('Unter dieser Adresse antwortet kein WebDAV-Server.');
    }
    return { ok: true };
  } catch (e) {
    return { ok: false, error: e.status ? e.message : 'Unter dieser Adresse antwortet keine Nextcloud.' };
  }
}

module.exports = { enabled, assertEnabled, keyState: box.state, servers, addServer, removeServer, forgetAll, test, overview, connect, startFlow, checkFlow, disconnect, list, read, readListing, cleanPath, cleanBase, NET, flows };
