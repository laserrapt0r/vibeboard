'use strict';
// Bild oder Datei von einer Webadresse holen, die eine Person eingibt. Der Abruf läuft über dieselbe Technik wie die Linkvorschau
// (lib/link-preview.js): nur öffentliche Adressen, jede Weiterleitung neu geprüft, Verbindung genau zur geprüften IP-Adresse, keine Cookies,
// keine Angaben zu Person oder Board. Hier dazu:
//   – was die Adresse liefert, zählt nach dem Inhalt, nicht nach ihren Angaben; Webseiten und SVG gehören nicht dazu
//   – jeder Fehlschlag sieht gleich aus und dauert mindestens gleich lange: Gesperrte Adressen sind nicht von anderen zu unterscheiden
//   – ein Abruf je Konto zur selben Zeit, wenige für den ganzen Server, und je Konto nur begrenzte Zeit
const log = require('./log').child('url-import');
const i18n = require('./i18n');
const settings = require('./settings');
const preview = require('./link-preview');
const { TYPES } = require('./files');
const { imageType } = require('./virusscan');

const MAX_IMAGE = 10 * 1024 * 1024;
const TOTAL_MS = 20000;

const fail = (message, status) => Object.assign(new Error(message), { status });
const nope = () => fail('Von dieser Adresse lässt sich nichts einfügen. Möglich sind öffentlich erreichbare Bilder und Dokumente, keine Webseiten.', 422);

// Marken von HEIF-Containern (AVIF, HEIC). Diese Formate und BMP und TIFF rechnet der Browser um, gespeichert werden sie nie.
const HEIF = { avif: 'avif', avis: 'avif', heic: 'heic', heix: 'heic', hevc: 'heic', heim: 'heic', heis: 'heic', mif1: 'heic', msf1: 'heic' };
function pictureType(b) {
  const known = imageType(b);
  if (known) return known;
  if (b.length < 32) return null;
  if (b[0] === 0x42 && b[1] === 0x4d && b.readUInt32LE(6) === 0) return 'bmp';
  if (b.readUInt32BE(0) === 0x49492a00 || b.readUInt32BE(0) === 0x4d4d002a) return 'tiff';
  const brand = b.toString('latin1', 8, 12);
  return b.toString('latin1', 4, 8) === 'ftyp' && Object.hasOwn(HEIF, brand) ? HEIF[brand] : null;
}

// Der letzte Teil einer Adresse kann ein Geheimnis sein (Freigabelink, Einmalkennung). Als Name zählt er darum nur, wenn er wie ein Dateiname
// auf eine bekannte Endung endet, die zum Inhalt passt. Sonst gibt es einen neutralen Namen, auch nicht den der Seite.
const IMAGE_ENDS = { png: ['png'], jpeg: ['jpg', 'jpeg'], gif: ['gif'], webp: ['webp'], bmp: ['bmp'], tiff: ['tif', 'tiff'], avif: ['avif'], heic: ['heic', 'heif'] };
function lastPart(url) {
  let name = url.pathname.split('/').pop();
  try {
    name = decodeURIComponent(name);
  } catch { /* bleibt, wie sie ist */ }
  name = name.replace(/[\p{Cc}\u061c\u200e\u200f\u202a-\u202e\u2066-\u2069/\\]/gu, '').trim();
  const ext = name.length <= 150 ? /^.+\.([a-z0-9]{1,5})$/i.exec(name)?.[1].toLowerCase() : null;
  return { name, ext };
}
function imageName(url, type) {
  const { name, ext } = lastPart(url);
  return ext && IMAGE_ENDS[type].includes(ext) ? name : `${i18n.tr('Bild')}.${IMAGE_ENDS[type][0]}`;
}
// Ohne passende Endung hilft der angegebene Dateityp. Ob er stimmt, prüft hier wie in files.store der Inhalt. null: kein bekanntes Dokument
function fileName(url, type, body) {
  const fits = (ext) => Object.hasOwn(TYPES, ext) && TYPES[ext][1](body);
  const { name, ext } = lastPart(url);
  if (ext && fits(ext)) return { name, ext };
  const mime = String(type).split(';')[0].trim().toLowerCase();
  const found = Object.keys(TYPES).find((k) => TYPES[k][0] === mime);
  return found && fits(found) ? { name: `${i18n.tr('Datei')}.${found}`, ext: found } : null;
}

const PLAIN = new Set(['txt', 'md', 'csv', 'json']);
// Anmelde- und Fehlerseiten kommen oft unter der Adresse eines Dokuments. Gesucht wird am Anfang des Textes, egal, was davor steht.
const PAGE_HEAD = 8192;
const PAGE = /^\s*<\?xml|<!doctype\s+(?:html|svg)|<(?:\w+:)?(?:html|head|body|title|meta|script|iframe|svg)[\s/>]/i;
function isPage(b, type) {
  if (/^\s*(text\/html|application\/xhtml|image\/svg)/i.test(type)) return true;
  const wide = b[0] === 0xff && b[1] === 0xfe ? 'utf-16le' : b[0] === 0xfe && b[1] === 0xff ? 'utf-16be' : 'utf-8';
  return PAGE.test(new TextDecoder(wide).decode(b.subarray(0, PAGE_HEAD)));
}

// Plätze für Abrufe. Eine fremde Seite kann beliebig langsam antworten: Darum ist je Konto nicht nur die Zahl begrenzt, sondern auch die Zeit,
// die es Plätze belegt. Sonst hielten wenige Konten mit eigenen langsamen Servern alle Plätze dauerhaft besetzt.
const LIMITS = { active: 4, waiting: 20, waitMs: 8000, budgetMs: 60000, windowMs: 10 * 60000 };
let active = 0;
const busy = new Set();
const waiting = [];
const spent = new Map(); // Konto → [{ at, ms }]

function usedBy(who) {
  const since = Date.now() - LIMITS.windowMs;
  for (const [k, l] of spent) if (l.at(-1).at < since) spent.delete(k);
  return (spent.get(who) || []).filter((x) => x.at >= since).reduce((n, x) => n + x.ms, 0);
}

async function enter(who) {
  if (busy.has(who)) throw fail('Zu viele Versuche. Bitte warte einen Moment.', 429);
  if (usedBy(who) >= LIMITS.budgetMs) throw fail('Deine letzten Abrufe haben sehr lange gedauert. Bitte warte einige Minuten.', 429);
  if (active < LIMITS.active) active++;
  else {
    if (waiting.length >= LIMITS.waiting) throw fail('Zu viele Versuche. Bitte warte einen Moment.', 429);
    busy.add(who);
    const got = await new Promise((resolve) => {
      const go = () => {
        clearTimeout(timer);
        resolve(true);
      };
      const timer = setTimeout(() => {
        waiting.splice(waiting.indexOf(go), 1);
        resolve(false);
      }, LIMITS.waitMs);
      waiting.push(go);
    });
    busy.delete(who);
    if (!got) throw fail('Gerade laufen zu viele Abrufe. Versuche es gleich noch einmal.', 429);
  }
  busy.add(who);
  const at = Date.now();
  return () => {
    busy.delete(who);
    const now = Date.now();
    spent.set(who, [...(spent.get(who) || []).filter((x) => x.at >= now - LIMITS.windowMs), { at: now, ms: now - at }]);
    // Der Platz geht unmittelbar an die nächste wartende Person über
    const next = waiting.shift();
    if (next) next();
    else active--;
  };
}

/**
 * Holt den Inhalt: { kind: 'image', type, name, body } oder { kind: 'file', name, body }. Gespeichert und auf Viren geprüft wird erst danach.
 * maxFile: Grenze für Dokumente in Bytes, 0 = Dateianhänge sind abgeschaltet
 */
async function fetchFrom(raw, { userId, maxFile = 0 }, net = preview.NET) {
  const leave = await enter(String(userId));
  const started = Date.now();
  const stop = new AbortController();
  const timer = setTimeout(() => stop.abort(), TOTAL_MS);
  let r = null;
  try {
    r = await preview.load(String(raw || '').trim(), { accept: 'image/*,application/pdf,application/*;q=0.8,text/plain;q=0.7', max: Math.max(MAX_IMAGE, maxFile), signal: stop.signal }, net);
  } catch (e) {
    // Ohne Adresse und ohne Einzelheiten, auch im Protokoll
    log.debug('Abruf einer Webadresse nicht möglich', { userId, code: e.code });
  } finally {
    clearTimeout(timer);
    leave();
  }
  if (r) {
    const type = pictureType(r.body);
    if (type && r.body.length <= MAX_IMAGE) return { kind: 'image', type, name: imageName(r.url, type), body: r.body };
    const doc = !type && r.body.length && r.body.length <= maxFile ? fileName(r.url, r.type, r.body) : null;
    if (doc && !(PLAIN.has(doc.ext) && isPage(r.body, r.type))) return { kind: 'file', name: doc.name, body: r.body };
  }
  await preview.pause(started);
  throw nope();
}

const enabled = async () => !!(await settings.get()).collab.urlImports;

module.exports = { fetchFrom, enabled, pictureType, MAX_IMAGE, LIMITS };
