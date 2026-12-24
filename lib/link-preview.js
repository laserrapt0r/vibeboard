'use strict';
// Linkvorschau: Titel, Beschreibung und Bild einer Webseite für eine Karte auf dem Board. Der Server ruft dafür eine Adresse auf, die eine
// Person eingibt. Schutz vor Missbrauch (SSRF), strenger als bei Webhooks (siehe net-guard.js):
//   – nur http und https auf den üblichen Ports, keine Zugangsdaten
//   – interne Adressen sind immer gesperrt, auch wenn die Administration sie für Webhooks freigibt
//   – jede Weiterleitung wird neu aufgelöst und geprüft, die Verbindung geht genau an die geprüfte IP-Adresse
//   – Grenzen für Größe und Gesamtzeit; keine Cookies, keine Angaben zu Person oder Board
//   – jeder Fehlschlag, auch beim Bild, sieht gleich aus und dauert mindestens gleich lange: Gesperrte Adressen sind nicht von anderen zu unterscheiden
const log = require('./log').child('link-preview');
const http = require('http');
const https = require('https');
const guard = require('./net-guard');
const uploads = require('./uploads');
const settings = require('./settings');
const { turns } = require('./gate');
const { imageType } = require('./virusscan');

const MAX_URL = 4096;
const MAX_HTML = 512 * 1024;
const MAX_IMAGE = 3 * 1024 * 1024;
const MAX_REDIRECTS = 3;
const TOTAL_MS = 8000;
const FAIL_MS = 1500; // Fehlschläge antworten frühestens danach
const turn = turns({ running: 10, mine: 2, waiting: 8, queued: 40, waitMs: 15000, message: 'Zu viele Versuche. Bitte warte eine Minute.' }); // Abrufe zugleich, im ganzen Server und je Person
const AGENT = 'Mozilla/5.0 (compatible; LinkPreview/1.0)';
const PORTS = new Set(['', '80', '443']);

const fail = (message, status) => Object.assign(new Error(message), { status });
const nope = () => fail('Für diese Adresse ist keine Vorschau möglich.', 422);

// Netzzugriff, austauschbar für Tests ohne Internet. secure: nur https, auch bei Weiterleitungen
const NET = { resolve: guard.resolvePublic, ports: PORTS };

function checkUrl(raw, net) {
  let u;
  try {
    u = new URL(raw);
  } catch {
    throw nope();
  }
  if (!(net.secure ? ['https:'] : ['http:', 'https:']).includes(u.protocol) || !net.ports.has(u.port) || u.username || u.password || u.href.length > MAX_URL) throw nope();
  return u;
}

// Ein Abruf ohne Weiterleitung. cut: Zu Großes wird abgeschnitten statt abgelehnt
function hop(u, target, { accept, max, cut, signal }) {
  return new Promise((resolve, reject) => {
    const req = (u.protocol === 'https:' ? https : http).request({
      protocol: u.protocol, hostname: u.hostname.replace(/^\[|\]$/g, ''), port: u.port || undefined, path: u.pathname + u.search, method: 'GET', agent: false, signal,
      headers: { Accept: accept, 'Accept-Encoding': 'identity', 'User-Agent': AGENT }, lookup: guard.pinned(target), timeout: 5000,
    }, (res) => {
      res.on('error', reject);
      const done = (v) => {
        resolve(v);
        req.destroy();
      };
      if ([301, 302, 303, 307, 308].includes(res.statusCode) && res.headers.location) return done({ location: res.headers.location });
      const coded = res.headers['content-encoding'];
      if (res.statusCode !== 200 || (coded && coded !== 'identity') || (!cut && Number(res.headers['content-length']) > max)) {
        reject(nope());
        return req.destroy();
      }
      const chunks = [];
      let n = 0;
      res.on('data', (d) => {
        chunks.push(d);
        n += d.length;
        if (n <= max) return;
        if (cut) return done({ type: res.headers['content-type'] || '', body: Buffer.concat(chunks).subarray(0, max) });
        reject(nope());
        req.destroy();
      });
      res.on('end', () => resolve({ type: res.headers['content-type'] || '', body: Buffer.concat(chunks) }));
      return undefined;
    });
    req.on('timeout', () => req.destroy(nope()));
    req.on('error', reject);
    req.end();
  });
}

// Die Namensauflösung lässt sich nicht abbrechen: Dann zählt das Ende der Frist
const until = (signal, promise) => new Promise((resolve, reject) => {
  const stop = () => reject(nope());
  promise.catch(() => {}); // Scheitert er nach Ablauf der Frist, hört niemand mehr zu
  if (signal.aborted) return stop();
  signal.addEventListener('abort', stop, { once: true });
  return promise.then(resolve, reject).finally(() => signal.removeEventListener('abort', stop));
});

async function load(raw, opts, net) {
  let u = checkUrl(raw, net);
  for (let i = 0; i <= MAX_REDIRECTS; i++) {
    const target = await until(opts.signal, net.resolve(u.hostname));
    const r = await until(opts.signal, hop(u, target, opts));
    if (r.location === undefined) return { ...r, url: u };
    let next;
    try {
      next = new URL(r.location, u).href;
    } catch {
      throw nope();
    }
    u = checkUrl(next, net);
  }
  throw nope();
}

/* ---------------- Angaben aus der Seite lesen ---------------- */

const NAMED = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', ndash: '–', mdash: '—', hellip: '…', laquo: '«', raquo: '»', auml: 'ä', ouml: 'ö', uuml: 'ü', Auml: 'Ä', Ouml: 'Ö', Uuml: 'Ü', szlig: 'ß', eacute: 'é', egrave: 'è', agrave: 'à', ccedil: 'ç', ntilde: 'ñ' };
const decode = (s) => s.replace(/&(?:#(\d{1,7})|#x([0-9a-f]{1,6})|([a-z]{2,8}));/gi, (all, dec, hex, name) => {
  if (name) return Object.hasOwn(NAMED, name) ? NAMED[name] : all;
  const n = dec ? Number(dec) : parseInt(hex, 16);
  return n > 0 && n <= 0x10ffff && !(n >= 0xd800 && n <= 0xdfff) ? String.fromCodePoint(n) : '';
});
const RESERVED = new Set(['constructor', 'prototype']);
const line = (s, max) => decode(s).replace(/[\u0000-\u001f\u007f\s]+/g, ' ').trim().slice(0, max).toWellFormed();

function htmlText(body, type) {
  const head = body.subarray(0, 2048).toString('latin1');
  const name = /charset\s*=\s*["']?([\w-]{2,30})/i.exec(type)?.[1] || /<meta[^>]{0,200}charset\s*=\s*["']?([\w-]{2,30})/i.exec(head)?.[1] || 'utf-8';
  try {
    return new TextDecoder(name).decode(body);
  } catch {
    return new TextDecoder('utf-8').decode(body);
  }
}

// Eigene, kleine Auswertung: gebraucht werden nur <title> und <meta>. Es bleibt bei reinem Text, Markup wird nirgends übernommen.
function readMeta(html) {
  const meta = new Map();
  let title = '';
  const tag = /<(meta|title)\b/gi;
  for (let m; (m = tag.exec(html));) {
    const from = tag.lastIndex;
    if (m[1].toLowerCase() === 'title') {
      if (title) continue;
      const part = html.slice(from, from + 4096);
      const a = part.indexOf('>'), b = part.search(/<\/title/i);
      if (a >= 0 && b > a) title = part.slice(a + 1, b);
      tag.lastIndex = from + (b >= 0 ? b : part.length);
      continue;
    }
    const attrs = {};
    // Bis zum Ende des Tags; Werte dürfen „>“ enthalten
    const attr = /\s*(?:(>)|([a-z:-]{1,40})\s*=\s*(?:"([^"]{0,4000})"|'([^']{0,4000})'|([^\s"'>]{1,2000}))|[^\s>])/giy;
    const part = html.slice(from, from + 8192);
    for (let x; (x = attr.exec(part)) && !x[1];) if (x[2] && !RESERVED.has(x[2].toLowerCase())) attrs[x[2].toLowerCase()] ??= x[3] ?? x[4] ?? x[5] ?? '';
    // Hinter dem Gelesenen weiter: So bleibt der Aufwand auch bei verstümmelten Seiten gering
    tag.lastIndex = from + (attr.lastIndex || part.length);
    const key = String(attrs.property || attrs.name || '').toLowerCase();
    if (key && attrs.content && !meta.has(key) && meta.size < 500) meta.set(key, attrs.content);
  }
  const first = (...keys) => keys.map((k) => meta.get(k)).find((v) => v && v.trim()) || '';
  return {
    title: line(first('og:title', 'twitter:title') || title, 300),
    description: line(first('og:description', 'twitter:description', 'description'), 600),
    name: line(first('og:site_name'), 100),
    image: decode(first('og:image:secure_url', 'og:image', 'og:image:url', 'twitter:image', 'twitter:image:src')).trim(),
  };
}

async function fetchImage(raw, base, signal, ctx, net) {
  if (raw.length > MAX_URL) return null;
  const r = await load(new URL(raw, base).href, { accept: 'image/png,image/jpeg,image/webp,image/gif', max: MAX_IMAGE, signal }, net);
  const type = imageType(r.body); // am Inhalt erkannt, SVG gehört nicht dazu
  if (!type) return null;
  const src = `data:image/${type};base64,${r.body.toString('base64')}`;
  return (await uploads.checkDataUrl(src, { ...ctx, kind: 'Linkvorschau' })) ? null : src;
}

const pause = (since) => new Promise((r) => setTimeout(r, Math.max(0, FAIL_MS - (Date.now() - since))));

/** Vorschau zu einer Adresse: { url, title, description, name, src? }. ctx: { req, userId } für die Bildprüfung */
async function preview(raw, ctx = {}, net = NET) {
  const url = String(raw || '').trim();
  const leave = await turn(ctx.userId ?? '-');
  const started = Date.now();
  const stop = new AbortController();
  const timer = setTimeout(() => stop.abort(), TOTAL_MS);
  try {
    const page = await load(url, { accept: 'text/html,application/xhtml+xml', max: MAX_HTML, cut: true, signal: stop.signal }, net);
    if (!/^\s*(text\/html|application\/xhtml\+xml)\b/i.test(page.type)) throw nope();
    const { image, ...info } = readMeta(htmlText(page.body, page.type));
    // Ohne brauchbares Bild bleibt es bei Titel und Beschreibung
    const asked = Date.now();
    const src = image ? await fetchImage(image, page.url, stop.signal, ctx, net).catch(() => null) : null;
    if (image && !src) await pause(asked);
    log.debug('Linkvorschau erstellt', { userId: ctx.userId, ms: Date.now() - started, image: !!src });
    return { url, ...info, name: info.name || page.url.hostname, ...(src ? { src } : {}) };
  } catch (e) {
    // Ohne Adresse und ohne Einzelheiten, auch im Protokoll
    log.debug('Linkvorschau nicht möglich', { userId: ctx.userId, code: e.code });
    await pause(started);
    throw nope();
  } finally {
    clearTimeout(timer);
    leave();
  }
}

const enabled = async () => !!(await settings.get()).collab.linkPreviews;

// load, pause und NET nutzt auch lib/url-import.js: Der Schutz vor Abrufen interner Adressen steht nur hier
module.exports = { preview, enabled, readMeta, load, pause, NET, MAX_URL };
