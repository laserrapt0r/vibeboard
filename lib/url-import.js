'use strict';
// Bild oder Datei von einer Webadresse holen, die eine Person eingibt. Der Abruf läuft über dieselbe Technik wie die Linkvorschau
// (lib/link-preview.js): nur öffentliche Adressen, jede Weiterleitung neu geprüft, Verbindung genau zur geprüften IP-Adresse, keine Cookies,
// keine Angaben zu Person oder Board. Hier dazu:
//   – was die Adresse liefert, zählt nach dem Inhalt, nicht nach ihren Angaben; Webseiten und SVG gehören nicht dazu
//   – jeder Fehlschlag sieht gleich aus und dauert mindestens gleich lange: Gesperrte Adressen sind nicht von anderen zu unterscheiden
//   – ein Abruf je Konto zur selben Zeit, wenige für den ganzen Server
const log = require('./log').child('url-import');
const settings = require('./settings');
const preview = require('./link-preview');
const { TYPES } = require('./files');
const { imageType } = require('./virusscan');

const MAX_IMAGE = 10 * 1024 * 1024;
const TOTAL_MS = 20000;
const MAX_ACTIVE = 3;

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

// Name aus dem letzten Teil der Adresse. Fehlt eine bekannte Endung, hilft der angegebene Dateityp; ob er stimmt, prüft files.store am Inhalt.
function nameOf(url, type) {
  let name = url.pathname.split('/').pop();
  try {
    name = decodeURIComponent(name);
  } catch { /* bleibt, wie sie ist */ }
  name = name.replace(/[\p{Cc}\u061c\u200e\u200f\u202a-\u202e\u2066-\u2069/\\]/gu, '').trim().slice(0, 150);
  const ext = /\.([a-z0-9]{1,5})$/i.exec(name)?.[1].toLowerCase();
  if (ext && Object.hasOwn(TYPES, ext)) return { name, ext };
  const mime = String(type).split(';')[0].trim().toLowerCase();
  const found = Object.keys(TYPES).find((k) => TYPES[k][0] === mime);
  return { name: `${name || url.hostname}${found ? '.' + found : ''}`, ext: found || null };
}

const PLAIN = new Set(['txt', 'md', 'csv', 'json']);
// Anmelde- und Fehlerseiten kommen oft unter der Adresse eines Dokuments
const isPage = (b, type) => /^\s*(text\/html|application\/xhtml)/i.test(type) || /^\s*<(!doctype|html|\?xml|svg)/i.test(b.toString('utf8', 0, 512).replace(/^\ufeff/, ''));

let active = 0;
const busy = new Set();

/**
 * Holt den Inhalt: { kind: 'image', type, name, body } oder { kind: 'file', name, body }. Gespeichert und auf Viren geprüft wird erst danach.
 * maxFile: Grenze für Dokumente in Bytes, 0 = Dateianhänge sind abgeschaltet
 */
async function fetchFrom(raw, { userId, maxFile = 0 }, net = preview.NET) {
  const who = String(userId);
  if (busy.has(who) || active >= MAX_ACTIVE) throw fail('Zu viele Versuche. Bitte warte eine Minute.', 429);
  busy.add(who);
  active++;
  const started = Date.now();
  const stop = new AbortController();
  const timer = setTimeout(() => stop.abort(), TOTAL_MS);
  try {
    const r = await preview.load(String(raw || '').trim(), { accept: 'image/*,application/pdf,application/*;q=0.8,text/plain;q=0.7', max: Math.max(MAX_IMAGE, maxFile), signal: stop.signal }, net);
    const type = pictureType(r.body);
    const { name, ext } = nameOf(r.url, r.type);
    if (type && r.body.length <= MAX_IMAGE) return { kind: 'image', type, name, body: r.body };
    if (type || !ext || !r.body.length || r.body.length > maxFile || !TYPES[ext][1](r.body) || (PLAIN.has(ext) && isPage(r.body, r.type))) throw nope();
    return { kind: 'file', name, body: r.body };
  } catch (e) {
    // Ohne Adresse und ohne Einzelheiten, auch im Protokoll
    log.debug('Abruf einer Webadresse nicht möglich', { userId, code: e.code });
    await preview.pause(started);
    throw nope();
  } finally {
    clearTimeout(timer);
    active--;
    busy.delete(who);
  }
}

const enabled = async () => !!(await settings.get()).collab.urlImports;

module.exports = { fetchFrom, enabled, pictureType, MAX_IMAGE };
