'use strict';
// HTTP-Hilfsfunktionen
const fs = require('fs');
const zlib = require('zlib');
const path = require('path');
const crypto = require('crypto');

const MAX_BODY = 40 * 1024 * 1024;
// Grenze für JSON, wenn eine Route nichts anderes verlangt. Nur Board-Inhalte, Vorlagen und Bilder brauchen mehr (MAX_BODY).
const MAX_JSON = 1024 * 1024;

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.webmanifest': 'application/manifest+json; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.ico': 'image/x-icon',
};

class HttpError extends Error {
  constructor(status, message, code) {
    super(message);
    this.status = status;
    if (code) this.code = code; // maschinenlesbarer Grund, z. B. 'unverified'
  }
}

function readBody(req, limit = MAX_BODY, options = undefined) {
  return readRaw(req, limit, options).then((b) => b.toString('utf8'));
}

/* ---------------- Rechte, die während der Anfrage enden ---------------- */

// Zwischen der Rechteprüfung und dem Schreiben kann viel Zeit liegen: Der Körper kommt langsam an, ein Virenscan oder ein fremder Dienst braucht
// lange. Darum merkt sich die Anfrage ihre Prüfungen (guarded) und wiederholt sie, sobald sie älter als SETTLED_MS sind: nach jedem Körper von
// selbst (readRaw), nach dem Prüfen von Dateien ebenso (lib/uploads.js), sonst über recheck. Eine Prüfung, die nicht mehr besteht, wirft selbst.
// Besteht sie noch, aber mit weniger Rechten als vorher, gilt die Anfrage auch nicht: Die Route hat sich die bisherigen gemerkt. Neue Rechte schaden nicht.
const SETTLED_MS = 100;
const rightsChanged = () => new HttpError(409, 'Deine Rechte haben sich gerade geändert. Bitte versuche es noch einmal.', 'rights_changed');

// check() liefert, womit die Route weiterarbeitet, oder wirft. Alles, was die Route verlangt, gehört in diese Prüfung, sonst wird es nicht wiederholt.
// mark(ergebnis): Liste dessen, was sich die Route darüber hinaus merkt. Zahlen dürfen steigen, aber nicht sinken, alles andere muss gleich bleiben.
async function guarded(req, key, check, mark = () => []) {
  const found = await check();
  req._guards ||= new Map();
  if (!req._guards.has(key)) req._guards.set(key, { check, mark, was: mark(found), at: Date.now() });
  return found;
}

// Alle bisherigen Prüfungen noch einmal, mit Sitzung und Konto frisch aus der Datenbank (req._forget setzt lib/auth.js)
async function recheck(req) {
  if (!req?._guards) return;
  req._forget?.();
  for (const g of [...req._guards.values()]) {
    const now = g.mark(await g.check());
    if (g.was.some((v, i) => (typeof v === 'number' ? !(now[i] >= v) : now[i] !== v))) throw rightsChanged();
    g.at = Date.now();
  }
}

async function recheckLate(req) {
  if (req?._guards && [...req._guards.values()].some((g) => Date.now() - g.at > SETTLED_MS)) await recheck(req);
}

/* ---------------- Fristen für den Anfragekörper ---------------- */

// Schutz gegen tröpfelnde Anfragen: Der Körper muss nach BODY_MS vollständig sein. Nur wer eine Datei annimmt, liest ohne diese Frist, dafür mit
// einem Mindesttempo (readRaw mit steady). Gesetzt wird die Frist in server.js für jede Anfrage, bevor irgendeine Route sie sieht.
// requestMs: äußerste Grenze für eine ganze Anfrage (server.js), Node kennt sie nicht je Route. Auch die größte erlaubte muss beim Mindesttempo hineinpassen:
// 100 MB brauchen mit bytesPerSecond 27 Minuten, MAX_BODY mit opsBytesPerSecond (Pakete von Änderungen) 43.
const LIMITS = { bodyMs: 60000, tickMs: 5000, ticks: 4, bytesPerSecond: 64 * 1024, opsBytesPerSecond: 16 * 1024, requestMs: 50 * 60000 };
const TOO_SLOW = 'Das Hochladen war zu langsam oder ist stehen geblieben. Bitte versuche es mit einer besseren Verbindung noch einmal.';

function bodyDeadline(req, res) {
  if (!req.headers['transfer-encoding'] && !(Number(req.headers['content-length']) > 0)) return;
  let timer = null;
  const late = () => {
    const s = req.socket;
    if (req.complete || !s || s.destroyed) return;
    if (!res.headersSent) s.write('HTTP/1.1 408 Request Timeout\r\nConnection: close\r\n\r\n');
    s.destroy();
  };
  const off = () => clearTimeout(timer);
  const arm = () => {
    off();
    if (req.complete) return;
    timer = setTimeout(late, LIMITS.bodyMs);
    timer.unref();
  };
  req._deadline = { off, arm };
  req.on('end', off);
  arm();
}

// Rohdaten (z. B. hochgeladene Dateien)
// steady: statt der festen Frist ein Mindesttempo über die letzten ticks × tickMs. So darf eine große Datei länger brauchen, ohne dass jemand mit
// einzelnen Bytes einen Platz belegen kann. patient: Das Mindesttempo gilt erst nach bodyMs, damit kleine Dateien auch über langsame Leitungen ankommen;
// nur dort, wo niemand anderem ein Platz fehlt. pace: eigenes Mindesttempo in Bytes je Sekunde, wo Plätze besonders knapp sind.
// large: { over, take }: Wird der Körper größer als over, nach Ankündigung oder tatsächlich, braucht er einen Platz. take() liefert, ob einer frei war.
async function readRaw(req, limit, options) {
  const body = await collect(req, limit, options);
  await recheckLate(req);
  return body;
}

function collect(req, limit = MAX_BODY, { steady = false, patient = false, pace = LIMITS.bytesPerSecond, large = null } = {}) {
  // Angekündigte Übergröße gleich ablehnen, ohne etwas davon in den Speicher zu lesen
  if (Number(req.headers['content-length']) > limit) return Promise.reject(new HttpError(413, 'Anfrage zu groß'));
  let placed = !large;
  const place = (n) => placed || n <= large.over || (placed = large.take());
  const crowded = () => new HttpError(429, 'Zu viele Anfragen. Bitte warte kurz.');
  if (!place(Number(req.headers['content-length']) || 0)) return Promise.reject(crowded());
  return new Promise((resolve, reject) => {
    let chunks = [], size = 0, over = false, tick = null;
    const end = (fn, v) => {
      if (over) return;
      over = true;
      clearInterval(tick);
      chunks = [];
      if (steady) req._deadline?.arm(); // Was jetzt noch kommt, wird verworfen, und auch das nicht beliebig lange
      fn(v);
    };
    if (steady) {
      const since = Date.now(), seen = [0], least = LIMITS.ticks * LIMITS.tickMs / 1000 * pace;
      req._deadline?.off();
      tick = setInterval(() => {
        const got = seen.length === LIMITS.ticks ? size - seen.shift() : least;
        if (got < least && (!patient || Date.now() - since >= LIMITS.bodyMs)) return end(reject, new HttpError(408, TOO_SLOW));
        return seen.push(size);
      }, LIMITS.tickMs);
    }
    req.on('data', (c) => {
      if (over) return;
      size += c.length;
      if (size > limit) {
        end(reject, new HttpError(413, 'Anfrage zu groß'));
        req.destroy();
        return;
      }
      if (!place(size)) return end(reject, crowded());
      chunks.push(c);
    });
    req.on('end', () => end(resolve, over ? null : Buffer.concat(chunks)));
    req.on('error', (e) => end(reject, e));
  });
}

async function readJson(req, limit = MAX_JSON, options = undefined) {
  const txt = await readBody(req, limit, options);
  if (!txt) return {};
  let v;
  try {
    v = JSON.parse(txt);
  } catch {
    throw new HttpError(400, 'Ungültiges JSON');
  }
  // Routen greifen direkt auf Felder zu – null, Zahlen und Texte sind kein gültiger Inhalt
  if (!v || typeof v !== 'object') throw new HttpError(400, 'Ungültiges JSON');
  return v;
}

function json(res, status, data, headers = {}) {
  const text = JSON.stringify(data);
  res.writeHead(status, { 'Content-Type': MIME['.json'], 'Cache-Control': 'no-store', ...headers });
  res.end(text);
  return text.length;
}

// Persönliche Binärdaten: Der Browser darf sie behalten, fragt aber jedes Mal nach. Nach Abmelden oder Entzug der Rechte
// liefert der Zwischenspeicher damit nichts mehr aus. Aufrufen erst nach der Rechteprüfung.
// version: Kennung, wenn sich der Inhalt darunter nie ändert; das erspart das Rechnen über große Dateien.
function sendPrivate(req, res, data, headers, version = null) {
  const etag = version ? `"${version}"` : `"${crypto.createHash('sha256').update(data).digest('base64url').slice(0, 27)}"`;
  const base = { ETag: etag, 'Cache-Control': 'private, no-cache' };
  if (String(req.headers['if-none-match'] || '').includes(etag)) {
    res.writeHead(304, base);
    return res.end();
  }
  res.writeHead(200, { ...headers, ...base, 'Content-Length': data.length });
  return res.end(data);
}

function redirect(res, location) {
  res.writeHead(302, { Location: location, 'Cache-Control': 'no-store' });
  res.end();
}

// Live-Verbindungen können jederzeit weg sein. Ein Schreiben darauf darf nie mehr als diese eine Verbindung treffen:
// Ohne Abfangen wird daraus eine unbehandelte Ausnahme, und die beendet den Prozess für alle.
// Holt die Gegenseite nichts ab, sammelte sich sonst alles im Speicher. Erlaubt ist der größte einzelne Brocken (der Board-Stand
// beim Verbinden) und ein fester Vorrat; danach endet die Verbindung, und der Browser verbindet sich mit frischem Stand neu.
const MAX_BACKLOG = 16 * 1024 * 1024;
const largest = new WeakMap();
function safeWrite(res, data) {
  if (res.writableEnded || res.destroyed) return false;
  try {
    const size = Buffer.byteLength(data);
    const most = Math.max(largest.get(res) || 0, size);
    largest.set(res, most);
    if (res.writableLength + size > most + MAX_BACKLOG) {
      res.destroy();
      return false;
    }
    return res.write(data);
  } catch {
    return false;
  }
}

// Fehler, die nur eine einzelne Verbindung betreffen
const CONNECTION_ERRORS = new Set(['EPIPE', 'ECONNRESET', 'ECONNABORTED', 'ETIMEDOUT', 'ERR_STREAM_WRITE_AFTER_END', 'ERR_STREAM_DESTROYED', 'ERR_STREAM_ALREADY_FINISHED', 'ERR_HTTP_HEADERS_SENT']);
const isConnectionError = (e) => !!e && CONNECTION_ERRORS.has(e.code);

function serveFile(res, file, extraHeaders = {}, missing = null) {
  fs.stat(file, (err, st) => {
    if (err || !st.isFile()) {
      if (missing) return missing();
      res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
      return res.end('Nicht gefunden');
    }
    res.writeHead(200, {
      'Content-Type': MIME[path.extname(file)] || 'application/octet-stream',
      'Content-Length': st.size,
      'Cache-Control': 'no-cache',
      ...extraHeaders,
    });
    pipeFile(file, res);
  });
}

// Lesefehler (Datei inzwischen weg, keine Leserechte) treffen nur diese Antwort: Ohne Abfangen beendeten sie den Prozess
function pipeFile(file, res) {
  const stream = fs.createReadStream(file);
  stream.on('error', () => res.destroy());
  stream.pipe(res);
}

// Die Symboldatei ist groß und ändert sich nie unter demselben Namen (die Version steht darin): einmal packen, dann aus dem Speicher
const packed = new Map();
function serveVersioned(req, res, file) {
  const send = (body, encoding) => {
    res.writeHead(200, { 'Content-Type': MIME['.json'], 'Content-Length': body.length, 'Cache-Control': 'public, max-age=31536000, immutable', Vary: 'Accept-Encoding', ...(encoding ? { 'Content-Encoding': encoding } : {}) });
    res.end(body);
  };
  if (!/\bgzip\b/.test(req.headers['accept-encoding'] || '')) return serveFile(res, file, { 'Cache-Control': 'public, max-age=31536000, immutable' });
  if (packed.has(file)) return send(packed.get(file), 'gzip');
  fs.readFile(file, (err, raw) => {
    if (err) {
      res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
      return res.end('Nicht gefunden');
    }
    zlib.gzip(raw, { level: 9 }, (e, gz) => {
      if (e) return send(raw);
      packed.set(file, gz);
      return send(gz, 'gzip');
    });
  });
  return undefined;
}

function serveStatic(res, root, urlPath, missing = null) {
  let rel;
  try {
    rel = path.normalize(decodeURIComponent(urlPath)).replace(/^([/\\])+/, '');
  } catch {
    throw new HttpError(400, 'Ungültiger Pfad');
  }
  // Ein Nullbyte ließe fs.stat werfen und erschiene als interner Fehler
  if (rel.includes('\0')) throw new HttpError(400, 'Ungültiger Pfad');
  const file = path.join(root, rel);
  if (!file.startsWith(root + path.sep)) throw new HttpError(403, 'Verboten');
  serveFile(res, file, {}, missing);
}

function parseCookies(req) {
  const out = {};
  for (const part of String(req.headers.cookie || '').split(';')) {
    const i = part.indexOf('=');
    if (i < 0) continue;
    const k = part.slice(0, i).trim();
    const v = part.slice(i + 1).trim();
    if (!k) continue;
    try {
      out[k] = decodeURIComponent(v);
    } catch {
      out[k] = v; // fremde Cookies mit ungültiger Kodierung nicht zum Fehler werden lassen
    }
  }
  return out;
}

/*
 * Reverse-Proxy (TRUST_PROXY):
 *   leer/0      – Kopfzeilen X-Forwarded-* werden ignoriert (Standard)
 *   1 / true    – genau ein Proxy direkt davor (z. B. Caddy, nginx, Traefik)
 *   2, 3 …      – so viele Proxys hintereinander
 *   Liste       – Adressen bzw. Netze der vertrauenswürdigen Proxys, z. B. „127.0.0.1, 172.16.0.0/12, ::1“
 * X-Forwarded-For wird von rechts gelesen: Jeder Proxy hängt die Adresse an, von der er die Anfrage bekam. Den linken
 * Teil kann der Aufrufer selbst setzen – er ist daher nie vertrauenswürdig.
 */
const net = require('net');

const normIp = (ip) => String(ip || '').trim().replace(/^::ffff:(\d+\.\d+\.\d+\.\d+)$/, '$1');

function parseTrust(v) {
  v = String(v || '').trim().toLowerCase();
  if (!v || v === '0' || v === 'false') return { hops: 0 };
  if (v === 'true') return { hops: 1 };
  if (/^\d+$/.test(v)) return { hops: Number(v) };
  const list = new net.BlockList();
  for (const part of v.split(/[\s,;]+/).filter(Boolean)) {
    const [addr, bits] = part.split('/');
    const type = net.isIPv6(addr) ? 'ipv6' : net.isIPv4(addr) ? 'ipv4' : null;
    const max = type === 'ipv6' ? 128 : 32;
    // Ungültige Einträge überspringen statt beim Start abzustürzen
    if (!type || (bits !== undefined && !(/^\d+$/.test(bits) && Number(bits) <= max))) {
      require('./log').child('http').warn('Ungültiger Eintrag in TRUST_PROXY wird ignoriert', { entry: part });
      continue;
    }
    if (bits !== undefined) list.addSubnet(addr, Number(bits), type);
    else list.addAddress(addr, type);
  }
  return { list };
}

let trust = parseTrust(process.env.TRUST_PROXY);
const trusted = (ip) => {
  if (!trust.list) return false;
  const a = normIp(ip);
  return net.isIP(a) ? trust.list.check(a, net.isIPv6(a) ? 'ipv6' : 'ipv4') : false;
};
// Kommt die Anfrage direkt von einem vertrauenswürdigen Proxy?
const fromProxy = (req) => (trust.list ? trusted(req.socket.remoteAddress) : trust.hops > 0);

function isHttps(req) {
  if (req.socket.encrypted) return true;
  return fromProxy(req) && String(req.headers['x-forwarded-proto'] || '').split(',').pop().trim() === 'https';
}

function clientIp(req) {
  const peer = normIp(req.socket.remoteAddress);
  if (!fromProxy(req)) return peer;
  const chain = String(req.headers['x-forwarded-for'] || '').split(',').map(normIp).filter(Boolean);
  if (!chain.length) return peer;
  if (trust.list) {
    // Von rechts alle vertrauenswürdigen Proxys überspringen; die erste fremde Adresse ist der Client
    for (let i = chain.length - 1; i >= 0; i--) if (!trusted(chain[i])) return chain[i];
    return chain[0];
  }
  // Feste Anzahl Proxys: der n-te Eintrag von rechts
  return chain[Math.max(0, chain.length - trust.hops)];
}

// Herkunft zum Zählen von Versuchen: Ein IPv6-Anschluss verfügt über ein ganzes /64-Netz und wechselte sonst einfach die Adresse
function limitIp(req, blocks = 4) {
  const ip = clientIp(req).split('%')[0].toLowerCase();
  if (!net.isIPv6(ip)) return ip;
  const [head, tail] = ip.split('::');
  const a = head ? head.split(':') : [], b = tail ? tail.split(':') : [];
  const width = (l) => l.reduce((n, x) => n + (x.includes('.') ? 2 : 1), 0); // eingebettete IPv4-Adresse: zwei Blöcke
  const all = tail === undefined ? a : [...a, ...Array(Math.max(0, 8 - width(a) - width(b))).fill('0'), ...b];
  return `${all.slice(0, blocks).map((x) => parseInt(x, 16).toString(16)).join(':')}::/${blocks * 16}`;
}

// Für Tests und die Administration
const trustInfo = () => (trust.list ? 'Liste' : String(trust.hops));
const setTrust = (v) => (trust = parseTrust(v));

function requestOrigin(req) {
  const proto = isHttps(req) ? 'https' : 'http';
  return `${proto}://${req.headers.host}`;
}

module.exports = { guarded, recheck, recheckLate, rightsChanged, safeWrite, isConnectionError, HttpError, MAX_BODY, readBody, readRaw, bodyDeadline, BODY_LIMITS: LIMITS, readJson, sendPrivate, json, redirect, serveFile, pipeFile, serveStatic, serveVersioned, parseCookies, isHttps, clientIp, limitIp, requestOrigin, trustInfo, setTrust, MIME };
