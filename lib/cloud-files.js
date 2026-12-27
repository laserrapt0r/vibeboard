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
const { byName } = require('./collate');
const guard = require('./net-guard');
const box = require('./secret-box');
const settings = require('./settings');
const { turns } = require('./gate');
const { normal, plainText } = require('./plain-text');
const XmlTree = require('../public/js/xml-tree.js');

const MAX_SERVERS = 20;
const MAX_LIST = 4 * 1024 * 1024; // Bytes einer Ordnerliste
const SLICE_MS = 8; // so lange rechnet eine Ordnerliste am Stück, dann sind andere an der Reihe
const MAX_KIDS = 200; // Teile je Eintrag einer Liste, üblich sind unter zehn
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
// transient: Beim nächsten Versuch kann es gelingen
const passing = (message, status = 424) => Object.assign(fail(message, status), { transient: true });
const again = () => fail('Bitte verbinde dein Konto neu.', 409, 'cloud_reconnect');

// Wenige Abrufe zugleich: Ein träger Server soll weder Verbindungen noch Speicher binden
const turn = turns({ running: 12, mine: 2, few: 1, waiting: 4, waitMs: 10000, message: 'Gerade laufen zu viele Abrufe. Versuche es gleich noch einmal.' });
// Dateien liegen bis zum Ablegen im Arbeitsspeicher, der Platz gilt so lange mit: zusammen höchstens etwa 150 MB kleinere und 200 MB große
const LARGE = 25 * 1024 * 1024;
const pull = { small: turns({ running: 6, mine: 2, few: 1, waiting: 3, waitMs: 30000, message: 'Gerade laufen zu viele Abrufe. Versuche es gleich noch einmal.' }), large: turns({ running: 2, mine: 1, waiting: 3, waitMs: 30000, message: 'Gerade laufen zu viele Abrufe. Versuche es gleich noch einmal.' }) };

/* ---------------- Server (Administration) ---------------- */

const publicServer = (s) => ({ id: String(s.id), kind: s.kind, name: s.name });
const checkId = (id) => {
  if (!/^[1-9]\d{0,17}$/.test(String(id))) throw gone(); // ohne führende Nullen: Eine Kennung hat genau eine Schreibweise
};

async function enabled() {
  return box.ready() && !!(await settings.get()).collab.cloudFiles;
}
async function assertEnabled() {
  if (!(await enabled())) throw fail('Dateien aus Nextcloud und WebDAV sind in dieser Installation abgeschaltet.', 403);
}

async function servers() {
  return (await db.query(`SELECT s.*, (SELECT count(*) FROM cloud_accounts a WHERE a.server_id = s.id) AS accounts FROM cloud_servers s ORDER BY ${byName('s.name')}, s.id`)).rows
    .map((s) => ({ ...publicServer(s), baseUrl: s.base_url, internal: s.internal, accounts: Number(s.accounts) }));
}

// Adresse eines Servers: ohne Zugangsdaten, Abfrage und Anker, bei Nextcloud bis vor /index.php bzw. /remote.php
function cleanBase(raw, kind, internal) {
  let u;
  try {
    u = new URL(String(raw || '').slice(0, 2000).trim());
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

// Löscht Zugangsdaten und merkt vor, was davon bei der Nextcloud zu widerrufen ist: beides oder nichts. Liefert die Kennungen der Vormerkungen; danach
// (in einer Transaktion nach ihrem Ende) revokeLater aufrufen. where nennt nur Spalten, Werte stehen in args.
async function takeAccounts(where, args = [], c = null) {
  if (!c) return db.tx((own) => takeAccounts(where, args, own));
  const rows = (await c.query(`DELETE FROM cloud_accounts a USING cloud_servers s WHERE s.id = a.server_id AND ${where} RETURNING a.user_id, a.secret, s.id, s.kind, s.base_url, s.internal`, args)).rows;
  const ids = [];
  for (const { user_id: userId, secret, ...server } of rows) {
    const auth = box.open(secret, bind(userId, server));
    if (auth?.issued) ids.push(await park(c, server, auth));
  }
  return ids;
}

const dropFlows = (mark) => {
  for (const k of flows.keys()) if (mark(k)) dropFlow(k);
};

// Die Verbindungen aller Personen gehen mit
async function removeServer(id) {
  checkId(id);
  await db.tx(async (c) => {
    if (!(await c.query('SELECT 1 FROM cloud_servers WHERE id = $1 FOR UPDATE', [id])).rows.length) throw gone();
    await takeAccounts('a.server_id = $1', [id], c);
    await c.query('DELETE FROM cloud_servers WHERE id = $1', [id]);
  });
  dropFlows((k) => k.endsWith(':' + id));
  revokeLater();
}

/** Abgeschaltet: Zugangsdaten bleiben nicht auf Vorrat liegen */
async function forgetAll() {
  dropFlows(() => true);
  await takeAccounts('true');
  revokeLater();
}

/** Konto gesperrt */
async function forgetUser(userId) {
  dropFlows((k) => k.startsWith(userId + ':'));
  await takeAccounts('a.user_id = $1', [userId]);
  revokeLater();
}

/** Beim Start: Ist die Funktion aus, blieb vielleicht etwas liegen. Es zählt nur die Einstellung. Ein fehlender Schlüssel ist eher ein Versehen. */
async function settle() {
  const on = !!(await settings.get()).collab.cloudFiles;
  if (!on) return forgetAll();
  if (!box.ready()) log.warn('Dateien aus Nextcloud und WebDAV sind eingeschaltet, aber CREDENTIALS_KEY fehlt oder ist zu kurz');
  return undefined;
}

/* ---------------- Abrufe ---------------- */

// Netzzugriff, austauschbar für Tests
const NET = { resolve: (host, internal) => (internal ? guard.resolveListed(host) : guard.resolvePublic(host)) };

const until = (signal, promise) => new Promise((resolve, reject) => {
  const stop = () => reject(passing('Der Server antwortet nicht.'));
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
      throw e.status ? e : passing('Der Server ist nicht erreichbar.');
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
        // Mit bekannter Länge gleich an die richtige Stelle: Sonst läge eine große Datei am Ende zweimal im Speicher
        const length = Number(res.headers['content-length']), whole = length > SMALL && length <= max ? Buffer.allocUnsafeSlow(length) : null, chunks = [];
        let n = 0;
        res.on('data', (d) => {
          if (n + d.length > (whole ? length : max)) return quit(fail('Die Antwort ist zu groß.', 413, 'cloud_big'));
          if (whole) d.copy(whole, n);
          else chunks.push(d);
          n += d.length;
          return undefined;
        });
        res.on('end', () => (res.complete ? resolve({ status, type: res.headers['content-type'] || '', body: whole ? whole.subarray(0, n) : Buffer.concat(chunks) }) : reject(passing('Die Verbindung zum Server ist abgebrochen.'))));
        return undefined;
      });
      req.on('timeout', () => req.destroy(passing('Der Server antwortet nicht.')));
      req.on('error', reject);
      req.end(body || undefined);
    }));
  } catch (e) {
    log.debug('Abruf gescheitert', { server: String(server.id), code: e.code, status: e.status });
    throw e.status ? e : passing('Der Server ist nicht erreichbar.');
  } finally {
    clearTimeout(timer);
  }
}

function assertAnswer(r) {
  if (r.status === 401) throw fail('Der Server hat die Zugangsdaten abgelehnt. Bitte verbinde dein Konto neu.', 409, 'cloud_reconnect');
  if (r.status === 403) throw fail('Der Server erlaubt dir das nicht.', 424);
  if (r.status === 404) throw fail('Der Ordner oder die Datei ist dort nicht mehr vorhanden.', 404);
  if (r.status === 429) throw passing('Der Server ist überlastet. Bitte warte einen Moment.', 429);
  if (r.status >= 500) throw passing(`Der Server antwortet mit Fehler ${r.status}.`);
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

// Wozu Zugangsdaten gehören: Mit einer anderen Adresse in der Zeile des Servers lassen sie sich nicht mehr öffnen
const bind = require('./credentials').bindCloud;

async function serverOf(id) {
  checkId(id);
  const s = await db.one('SELECT * FROM cloud_servers WHERE id = $1', [id]);
  if (!s) throw gone();
  return s;
}

async function accountOf(userId, server) {
  const row = await db.one('SELECT secret FROM cloud_accounts WHERE user_id = $1 AND server_id = $2', [userId, server.id]);
  const a = row && box.open(row.secret, bind(userId, server));
  if (!a) throw again();
  return a;
}

/** Server zur Auswahl mit dem eigenen Stand: verbunden oder nicht, als wer */
async function overview(userId) {
  await assertEnabled();
  const rows = (await db.query(`SELECT s.*, a.secret FROM cloud_servers s LEFT JOIN cloud_accounts a ON a.server_id = s.id AND a.user_id = $1 ORDER BY ${byName('s.name')}, s.id`, [userId])).rows;
  return rows.map((s) => {
    const a = s.secret ? box.open(s.secret, bind(userId, s)) : null;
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

// parked: Vormerkung zum Widerrufen, die mit dem Speichern entfällt
async function save(user, server, auth, issued, parked = null) {
  let home;
  try {
    home = await verify(server, auth);
  } catch (e) {
    if (e.code === 'cloud_reconnect') throw fail('Der Server hat die Zugangsdaten abgelehnt.', 422, 'cloud_refused');
    throw e;
  }
  await assertEnabled(); // Die Prüfung dauert: inzwischen kann alles abgeschaltet sein
  const secret = box.seal({ login: auth.login, password: auth.password, home, issued }, bind(user.id, server));
  try {
    await db.tx(async (c) => {
      // Sperrt die Zeile des Kontos: Wird es gerade gesperrt, zählt das, und zwei Verbindungen zugleich sehen einander
      if ((await c.query('SELECT status FROM users WHERE id = $1 FOR NO KEY UPDATE', [user.id])).rows[0]?.status !== 'active') throw fail('Dein Konto wurde deaktiviert.', 403);
      const before = (await c.query('SELECT secret FROM cloud_accounts WHERE user_id = $1 AND server_id = $2', [user.id, server.id])).rows[0];
      await c.query('INSERT INTO cloud_accounts (user_id, server_id, secret) VALUES ($1, $2, $3) ON CONFLICT (user_id, server_id) DO UPDATE SET secret = EXCLUDED.secret, created_at = now()', [user.id, server.id, secret]);
      if (parked) await c.query('DELETE FROM cloud_revokes WHERE id = $1', [parked]);
      // Das bisherige App-Kennwort braucht niemand mehr
      const old = before && box.open(before.secret, bind(user.id, server));
      if (old?.issued && old.password !== auth.password) await park(c, server, old);
    });
  } catch (e) {
    if (e.code === '23503') throw gone(); // Server inzwischen entfernt
    throw e;
  }
  revokeLater();
  // Genau dazwischen abgeschaltet: Das Aufräumen kann vor dem Eintragen gelaufen sein
  if (!(await enabled())) {
    await takeAccounts('a.user_id = $1 AND a.server_id = $2', [user.id, server.id]);
    revokeLater();
    await assertEnabled();
  }
}

/* ---- App-Kennwörter widerrufen, die vibeboard selbst bekommen hat. Gelingt es nicht, stehen sie weiter in den Einstellungen der Nextcloud. ---- */

// Vorgemerkt in cloud_revokes, damit ein Neustart nichts vergisst: verschlüsselt, ohne Person, und weg, sobald der Widerruf gelungen ist. Antwortet ein
// Server nicht, folgen weitere Versuche, längstens REVOKE.days lang.
const REVOKE = { running: 3, misses: 3, ms: 5000, pause: 50, days: 7 };
const PARK_MS = 10 * 60000;
const { bindRevoke } = require('./credentials');

async function park(c, server, auth, wait = 0) {
  const secret = box.seal({ login: auth.login, password: auth.password }, bindRevoke(server));
  return String((await c.query(`INSERT INTO cloud_revokes (base_url, internal, secret, due_at) VALUES ($1, $2, $3, now() + make_interval(secs => $4)) RETURNING id`,
    [server.base_url, server.internal === true, secret, Math.max(0, wait) / 1000])).rows[0].id);
}

// Eine Anmeldung, die nichts mehr wird: Was sie eingebracht hat, ist sofort zu widerrufen
async function giveUp(flow) {
  if (flow.parked) await db.query('UPDATE cloud_revokes SET due_at = now() WHERE id = $1', [flow.parked]);
  else if (flow.got) await park(db, flow.server, flow.got);
  revokeLater();
}

async function revoke(server, auth) {
  const r = await request(server, { method: 'DELETE', path: '/ocs/v2.php/core/apppassword', auth, headers: { 'OCS-APIRequest': 'true' }, ms: REVOKE.ms });
  if (r.status !== 401) assertAnswer(r); // 401: gilt schon nicht mehr
}

// Nimmt Fälliges an sich: Es wird sofort auf später gelegt, so greift kein zweiter Durchgang danach
const claimDue = async (n, id = null) => (await db.query(`UPDATE cloud_revokes SET due_at = now() + make_interval(mins => $2)
  WHERE id IN (SELECT id FROM cloud_revokes WHERE due_at <= now() AND ($3::bigint IS NULL OR id = $3) ORDER BY due_at, id LIMIT $1 FOR UPDATE SKIP LOCKED) RETURNING id, base_url, internal, secret`, [n, REVOKE.pause, id])).rows;

// Liefert die Adressen, bei denen es nicht ging
async function attempt(rows) {
  const missed = [];
  await Promise.all(rows.map(async (row) => {
    const auth = box.open(row.secret, bindRevoke(row));
    try {
      if (!auth) return; // anderer Schlüssel: bleibt liegen, vielleicht kommt der richtige wieder
      await revoke({ kind: 'nextcloud', base_url: row.base_url, internal: row.internal }, auth);
    } catch {
      missed.push(row.base_url);
      return;
    }
    await db.query('DELETE FROM cloud_revokes WHERE id = $1', [row.id]);
  }));
  return missed;
}

let sweeping = false, waiting = false;
async function sweep() {
  waiting = false;
  const misses = new Map();
  const lost = (await db.query('DELETE FROM cloud_revokes WHERE created_at < now() - make_interval(days => $1)', [REVOKE.days])).rowCount;
  if (lost) log.warn('App-Kennwörter nicht widerrufen', { count: lost });
  for (;;) {
    waiting = false;
    const rows = await claimDue(REVOKE.running);
    if (!rows.length) {
      if (waiting) continue; // währenddessen kam etwas dazu
      return;
    }
    for (const base of await attempt(rows)) {
      misses.set(base, (misses.get(base) || 0) + 1);
      // Der Server antwortet gerade nicht: Der Rest für ihn wartet auf den nächsten Durchgang
      if (misses.get(base) >= REVOKE.misses) await db.query('UPDATE cloud_revokes SET due_at = now() + make_interval(mins => $2) WHERE base_url = $1 AND due_at <= now()', [base, REVOKE.pause]);
    }
  }
}

/** Fällige Widerrufe im Hintergrund abarbeiten: Wer löscht oder abschaltet, wartet nicht darauf. Läuft auch stündlich (lib/setup.js). */
function revokeLater() {
  waiting = true;
  if (sweeping) return;
  sweeping = true;
  sweep().catch((err) => log.warn('App-Kennwörter konnten nicht widerrufen werden', { err })).finally(() => {
    sweeping = false;
    if (waiting) revokeLater();
  });
}

const loginOk = (v, max) => typeof v === 'string' && v.length > 0 && v.length <= max && !/\p{Cc}/u.test(v);
// Der Doppelpunkt trennt bei dieser Anmeldung Name und Kennwort
const pairOk = (login, password) => loginOk(login, 255) && !login.includes(':') && loginOk(password, 500);

async function connect(user, serverId, { login: typed, password }) {
  await assertEnabled();
  const login = typeof typed === 'string' ? typed.trim() : null, server = await serverOf(serverId);
  if (!pairOk(login, password)) throw fail('Bitte gib Benutzername und App-Kennwort an.');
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

// „Person:Server“ → { server, token, path, until, got }. got: schon erhaltene, noch nicht gespeicherte Zugangsdaten. Nur im Speicher, der Browser
// erfährt nichts davon.
const flows = new Map();
// Beendet eine Anmeldung. Was sie schon eingebracht hat, wird widerrufen.
function dropFlow(key) {
  const flow = flows.get(key);
  flows.delete(key);
  if (flow?.got) giveUp(flow).catch((err) => log.warn('App-Kennwort nicht zum Widerrufen vorgemerkt', { err }));
}
const oldFlows = () => {
  for (const [k, f] of flows) if (f.until < Date.now()) dropFlow(k);
};
setInterval(oldFlows, 60000).unref();

// Beide Adressen kommen vom Server. Sie müssen zu ihm selbst gehören, sonst ginge das Einmal-Token oder die Person woandershin.
function ownUrl(server, raw) {
  if (String(raw).length > 2000) return null;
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
  // Nextcloud zeigt den User-Agent beim Bestätigen an: Wer einen fremden Anmeldelink öffnet, sieht so, für wessen Konto er gilt
  const name = plainText(normal(String(user.display_name || user.username || '').slice(0, 200), 'NFKD').replace(/[^\x20-\x7e]/g, ''), 60);
  const r = await withTurn(user, null, () => request(server, { method: 'POST', path: '/index.php/login/v2', headers: name ? { 'User-Agent': `${AGENT} (${name})` } : {} }));
  let data = null;
  try {
    data = r.status === 200 ? JSON.parse(r.body.toString('utf8')) : null;
  } catch { /* keine Nextcloud */ }
  const login = ownUrl(server, data?.login), poll = ownUrl(server, data?.poll?.endpoint), token = data?.poll?.token;
  if (!login || !poll || typeof token !== 'string' || !/^[\x21-\x7e]{16,500}$/.test(token)) throw other();
  oldFlows();
  dropFlow(`${user.id}:${server.id}`);
  flows.set(`${user.id}:${server.id}`, { server, token, path: poll.rest, until: Date.now() + FLOW_MS, got: null });
  return { url: login.url.href };
}

/** true, sobald die Person die Anmeldung bei Nextcloud bestätigt hat */
async function checkFlow(user, serverId) {
  await assertEnabled();
  const server = await serverOf(serverId), key = `${user.id}:${server.id}`, flow = flows.get(key);
  if (!flow || flow.until < Date.now()) {
    dropFlow(key);
    throw fail('Die Anmeldung ist abgelaufen. Bitte beginne noch einmal.', 410);
  }
  if (flow.busy) return false; // zwei Fenster fragen zugleich
  flow.busy = true;
  return withTurn(user, null, async () => {
    // Antwortet der Server gerade nicht, gilt die Anmeldung weiter: Beendet wird sie nur durch eine endgültige Antwort
    const later = (err) => {
      if (err.transient) return false;
      if (flows.get(key) === flow) dropFlow(key);
      throw err;
    };
    if (!flow.got) {
      let r;
      try {
        r = await request(server, { method: 'POST', path: flow.path, headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: 'token=' + encodeURIComponent(flow.token) });
        if (r.status === 404) return false; // noch nicht bestätigt
        assertAnswer(r);
      } catch (e) {
        return later(e);
      }
      let data = null;
      try {
        data = JSON.parse(r.body.toString('utf8'));
      } catch { /* unten */ }
      if (!pairOk(data?.loginName, data?.appPassword)) return later(fail('Der Server antwortet unerwartet.', 424));
      flow.got = { login: data.loginName, password: data.appPassword }; // Die Antwort gibt es nur einmal
      // Gleich vormerken: Endet der Server, bevor es gespeichert ist, wüsste sonst niemand mehr davon. Fällig erst, wenn die Anmeldung sicher vorbei ist.
      flow.parked = await park(db, server, { ...flow.got, issued: true }, flow.until - Date.now() + PARK_MS).catch((err) => {
        log.warn('App-Kennwort nicht zum Widerrufen vorgemerkt', { err });
        return null;
      });
      // Inzwischen getrennt, neu begonnen oder abgeschaltet
      if (flows.get(key) !== flow) {
        await giveUp(flow);
        return false;
      }
    }
    try {
      await save(user, server, flow.got, true, flow.parked);
      flow.got = null; // gespeichert: ab jetzt gilt der Eintrag in der Datenbank
    } catch (e) {
      return later(e);
    }
    if (flows.get(key) !== flow) {
      await takeAccounts('a.user_id = $1 AND a.server_id = $2', [user.id, server.id]);
      revokeLater();
      return false;
    }
    flows.delete(key);
    return true;
  }).catch((e) => {
    if (e.retryAfter) return false; // hier ist gerade kein Platz frei
    throw e;
  }).finally(() => (flow.busy = false));
}

async function disconnect(user, serverId) {
  checkId(serverId);
  dropFlow(`${user.id}:${serverId}`);
  const there = await db.one('SELECT 1 AS x FROM cloud_accounts WHERE user_id = $1 AND server_id = $2', [user.id, serverId]);
  if (!there) return false;
  const [parked] = await takeAccounts('a.user_id = $1 AND a.server_id = $2', [user.id, serverId]);
  // Gleich versuchen, damit die Anzeige danach meist schon stimmt. Gelingt es nicht, bleibt es vorgemerkt.
  if (parked) await attempt(await claimDue(1, parked));
  return true;
}

/* ---------------- Ordner und Dateien ---------------- */

const PROPFIND = '<?xml version="1.0" encoding="utf-8"?><d:propfind xmlns:d="DAV:"><d:prop><d:resourcetype/><d:getcontentlength/><d:getlastmodified/></d:prop></d:propfind>';

// Pfad aus einer Antwort in einzelne Namen zerlegt; null, wenn er unbrauchbar ist. Ohne führenden Schrägstrich gilt er ab dem angefragten Ordner.
function hrefParts(href, at = []) {
  if (href.length > 16384) return null;
  const path = href.trim().replace(/^https?:\/\/[^/?#]*/i, '').replace(/[?#].*$/s, '');
  if (!path) return null;
  try {
    const parts = path.split('/').filter((p) => p && p !== '.').map(decodeURIComponent);
    return path.startsWith('/') ? parts : [...at, ...parts];
  } catch {
    return null;
  }
}

/**
 * Einträge eines Ordners aus der Antwort eines WebDAV-Servers. at: Namen des angefragten Ordners ab der Wurzel des Hosts.
 * Gerechnet wird in Scheiben von wenigen Millisekunden und nur bis zur Höchstzahl: Auch eine feindliche Antwort hält den Server nicht auf.
 * skipped: Einträge, die nicht im Ordner liegen oder deren Name nicht zu gebrauchen ist
 */
async function readListing(text, at) {
  const { child, children, textOf } = XmlTree, same = (a, b) => a === b || normal(a) === normal(b);
  const small = (n) => !!n && n.kids.length <= MAX_KIDS;
  const entries = new Map();
  let more = false, skipped = 0;
  // false: kein brauchbarer Eintrag. null: der Ordner selbst oder etwas anderes als ein Eintrag
  const entryOf = (r) => {
    if (r.name !== 'response') return null;
    const parts = small(r) && hrefParts(textOf(child(r, 'href')), at);
    if (!parts || parts.length < at.length || !at.every((p, i) => same(p, parts[i]))) return false;
    if (parts.length === at.length) return null;
    const name = parts.at(-1), stat = children(r, 'propstat').find((p) => small(p) && / 200( |$)/.test(textOf(child(p, 'status')).slice(0, 100))), prop = child(stat, 'prop');
    // Nur was unmittelbar im angefragten Ordner liegt: Alles andere hat niemand verlangt
    if (parts.length !== at.length + 1 || !nameOk(name) || entries.has(name) || !small(prop)) return false;
    const folder = !!child(child(prop, 'resourcetype'), 'collection'), size = Number(textOf(child(prop, 'getcontentlength')).slice(0, 30) || NaN), time = Date.parse(textOf(child(prop, 'getlastmodified')).slice(0, 60));
    return { name, folder, size: !folder && Number.isSafeInteger(size) && size >= 0 ? size : null, modified: Number.isFinite(time) ? time : null };
  };
  const work = XmlTree.steps(text, { depth: 20, nodes: 60000, attrs: 20, text: 65536 }, (r) => {
    const e = entryOf(r);
    if (e === false) skipped++;
    if (!e) return true;
    if (entries.size >= MAX_ENTRIES) {
      more = true;
      return false;
    }
    entries.set(e.name, e);
    return true;
  });
  let root;
  try {
    for (let end = performance.now() + SLICE_MS; ;) {
      const step = work.next();
      if (step.done) {
        root = step.value;
        break;
      }
      if (performance.now() < end) continue;
      await new Promise((go) => setImmediate(go));
      end = performance.now() + SLICE_MS;
    }
  } catch {
    throw fail('Der Server antwortet unerwartet.', 424);
  }
  if (root.name !== 'multistatus') throw fail('Der Server antwortet unerwartet.', 424);
  return { entries: [...entries.values()], more, skipped };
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

/** Holt eine Datei und gibt sie an use({ name, body }), das sie prüft und ablegt (lib/files.js). max in Bytes. Bis dahin gilt der Platz. */
async function read(user, serverId, path, max, use = (got) => got, res = null) {
  await assertEnabled();
  cleanPath(path, { file: true });
  const server = await serverOf(serverId), account = await accountOf(user.id, server);
  const leave = await (max > LARGE ? pull.large : pull.small)(user.id, res);
  try {
    const r = await request(server, { path: encodePath([...rootOf(server, account), ...path]), auth: account, max, ms: FILE_MS });
    assertAnswer(r);
    // Inzwischen getrennt oder Server entfernt: Dann kommt auch nichts mehr an
    await accountOf(user.id, await serverOf(serverId));
    return await use({ name: path.at(-1), body: r.body });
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
    return { ok: false, error: require('./i18n').tr(e.status ? e.message : 'Unter dieser Adresse antwortet keine Nextcloud.') };
  }
}

module.exports = { enabled, assertEnabled, keyState: box.state, servers, addServer, removeServer, forgetAll, forgetUser, test, overview, connect, startFlow, checkFlow, disconnect, list, read, readListing, cleanPath, cleanBase, checkId, takeAccounts, revokeLater, settle, NET, flows };
