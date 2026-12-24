'use strict';
// Bildsuche beim Anbieter Pixabay, nur mit eigenem Schlüssel der Installation und ab Werk aus. Alle Anfragen stellt der Server, der Browser
// spricht nie mit dem Anbieter: Hinaus gehen nur Suchwort und Sprache, keine Angaben zu Person oder Board. Dafür gilt dieselbe Technik wie bei der
// Linkvorschau (lib/link-preview.js), hier zusätzlich auf die Hosts des Anbieters beschränkt.
// Bedingungen der Schnittstelle (https://pixabay.com/api/docs/): Herkunft bei den Treffern nennen, Anfragen 24 Stunden zwischenspeichern, kein
// dauerhaftes Einbinden von dort. Auf dem Board liegt darum immer eine Kopie.
const log = require('./log').child('image-search');
const settings = require('./settings');
const preview = require('./link-preview');
const { imageType } = require('./virusscan');

const DAY = 24 * 60 * 60000;
const MAX = { searches: 200, thumbs: 600, json: 512 * 1024, thumb: 150 * 1024, image: 10 * 1024 * 1024, perMinute: 60, active: 8, thumbsActive: 6, thumbsWaiting: 200, seen: 1000 };
const PER_PAGE = 24, TOTAL_MS = 15000;
const LANGS = new Set(['de', 'en', 'es', 'fr']);
const HOST = /^(?:[a-z0-9-]+\.)*pixabay\.com$/;

const fail = (message, status) => Object.assign(new Error(message), { status });
const nope = () => fail('Die Bildsuche ist gerade nicht erreichbar. Bitte versuche es später noch einmal.', 502);

// Suche → { at, ids }, Kennung → { at, …Angaben }, Kennung → { at, type, body }. Älteste zuerst, darum genügt das Kürzen von vorn.
const searches = new Map(), pictures = new Map(), thumbs = new Map();
// Person → Kennungen der Bilder, die sie selbst gefunden hat. Nur die darf sie abrufen: Sonst ließe sich an fremden Kennungen ablesen, was andere suchen.
const seen = new Map();
const fresh = (map, key) => {
  const v = map.get(key);
  if (v && Date.now() - v.at < DAY) return v;
  map.delete(key);
  return null;
};
const keep = (map, key, v, max) => {
  map.delete(key);
  map.set(key, { at: Date.now(), ...v });
  while (map.size > max) map.delete(map.keys().next().value);
};
// Suchwörter sollen auch dann nicht länger liegen bleiben, wenn niemand mehr sucht
function sweep() {
  for (const map of [searches, pictures, thumbs, ...seen.values()]) for (const k of [...map.keys()]) fresh(map, k);
  for (const [who, map] of seen) if (!map.size) seen.delete(who);
}
setInterval(sweep, 10 * 60000).unref();

// Gleichzeitige Abrufe. Suche und Bildabruf lehnen bei Andrang ab. Vorschaubilder kommen immer im Dutzend und warten deshalb auf einen Platz, in einer
// eigenen Schlange, damit sie niemandem die Suche verstellen.
let active = 0, thumbsActive = 0;
const thumbsWaiting = [];
async function direct(run) {
  if (active >= MAX.active) throw fail('Zu viele Versuche. Bitte warte einen Moment.', 429);
  active++;
  try {
    return await run();
  } finally {
    active--;
  }
}
async function queued(run) {
  if (thumbsActive < MAX.thumbsActive) thumbsActive++;
  else {
    if (thumbsWaiting.length >= MAX.thumbsWaiting) throw fail('Zu viele Versuche. Bitte warte einen Moment.', 429);
    await new Promise((go) => thumbsWaiting.push(go)); // Der Platz geht direkt über
  }
  try {
    return await run();
  } finally {
    const next = thumbsWaiting.shift();
    if (next) next();
    else thumbsActive--;
  }
}

async function get(url, accept, max, net) {
  const stop = new AbortController();
  const timer = setTimeout(() => stop.abort(), TOTAL_MS);
  // Gilt auch für jede Weiterleitung
  const own = { ports: new Set(['', '443']), secure: true, resolve: (host) => (HOST.test(host) ? net.resolve(host) : Promise.reject(nope())) };
  try {
    if (!String(url).startsWith('https://')) throw nope();
    return await preview.load(url, { accept, max, signal: stop.signal }, own);
  } catch (e) {
    // Ohne Adresse: In ihr stehen Schlüssel und Suchwort
    log.debug('Abruf bei der Bildsuche nicht möglich', { code: e.code });
    throw nope();
  } finally {
    clearTimeout(timer);
  }
}

// Der Anbieter begrenzt die Anfragen je Schlüssel: Darum zählt der ganze Server gemeinsam
let recent = [];
function slot() {
  const now = Date.now();
  recent = recent.filter((t) => now - t < 60000);
  if (recent.length >= MAX.perMinute) throw fail('Zu viele Versuche. Bitte warte eine Minute.', 429);
  recent.push(now);
}

async function key() {
  const { images } = await settings.get();
  if (images.search && images.lost) throw fail('Die Bildsuche ist zurzeit nicht nutzbar: Ihr Schlüssel muss neu eingetragen werden. Bitte wende dich an die Administration.', 503);
  if (!images.search || !images.pixabayKey) throw fail('Die Bildsuche ist in dieser Installation abgeschaltet.', 403);
  return images.pixabayKey;
}
const enabled = async () => {
  const { images } = await settings.get();
  return !!(images.search && (images.pixabayKey || images.lost));
};

const str = (v, max) => String(v ?? '').replace(/[\u0000-\u001f\u007f]+/g, ' ').trim().slice(0, max).toWellFormed();
const whole = (v) => (Number.isFinite(v) && v > 0 ? Math.round(v) : 0);
function readHit(h) {
  if (!h || !/^\d{1,15}$/.test(String(h.id))) return null;
  const urls = { thumb: String(h.previewURL || ''), image: String(h.largeImageURL || h.webformatURL || '') };
  if (!Object.values(urls).every((u) => URL.canParse(u) && u.startsWith('https://') && HOST.test(new URL(u).hostname))) return null;
  return { id: String(h.id), w: whole(h.imageWidth), h: whole(h.imageHeight), tags: str(h.tags, 200), user: str(h.user, 80), urls };
}
const shown = (id) => {
  const { w, h, tags, user } = pictures.get(id);
  return { id, w, h, tags, user };
};

/** Treffer zu einem Suchwort: [{ id, w, h, tags, user }] */
async function search(raw, lang, userId, net = preview.NET) {
  const secret = await key();
  const q = str(raw, 100).replace(/\s+/g, ' ').toLowerCase();
  if (!q) throw fail('Bitte gib ein Suchwort ein.', 400);
  const code = LANGS.has(lang) ? lang : 'en', name = `${code}|${q}`;
  const had = fresh(searches, name);
  if (had && had.ids.every((id) => fresh(pictures, id))) return found(userId, had.ids);
  slot();
  const url = `https://pixabay.com/api/?${new URLSearchParams({ key: secret, q, lang: code, per_page: String(PER_PAGE), safesearch: 'true' })}`;
  const r = await direct(() => get(url, 'application/json', MAX.json, net));
  let hits;
  try {
    hits = JSON.parse(r.body.toString('utf8')).hits.map(readHit).filter(Boolean).slice(0, PER_PAGE);
  } catch {
    throw nope();
  }
  for (const { id, ...hit } of hits) keep(pictures, id, hit, MAX.searches * PER_PAGE);
  const ids = [...new Set(hits.map((h) => h.id))];
  keep(searches, name, { ids }, MAX.searches);
  return found(userId, ids);
}

function found(userId, ids) {
  const who = String(userId);
  if (!seen.has(who)) seen.set(who, new Map());
  for (const id of ids) keep(seen.get(who), id, {}, MAX.seen);
  return ids.map(shown);
}

// Nur Bilder aus einer eigenen Suche der letzten 24 Stunden. Unbekannt, abgelaufen und von jemand anderem gefunden sieht gleich aus.
function known(id, userId) {
  const own = seen.get(String(userId));
  const p = own && fresh(own, String(id)) && fresh(pictures, String(id));
  if (!p) throw fail('Dieses Suchergebnis ist abgelaufen. Bitte suche noch einmal.', 410);
  return p;
}

async function load(url, max, net) {
  const { body } = await get(url, 'image/jpeg,image/png,image/webp', max, net);
  const type = imageType(body); // am Inhalt erkannt, SVG gehört nicht dazu
  if (!type) throw nope();
  return { type, body };
}

/** Kleines Vorschaubild: { type, body } */
const loading = new Map(); // Adresse → laufender Abruf, damit jedes Bild nur einmal geholt wird
async function thumb(id, userId, net = preview.NET) {
  await key();
  const p = known(id, userId), had = fresh(thumbs, String(id));
  if (had) return had;
  if (!loading.has(p.urls.thumb)) {
    loading.set(p.urls.thumb, queued(() => load(p.urls.thumb, MAX.thumb, net)).then((t) => {
      keep(thumbs, String(id), t, MAX.thumbs);
      return t;
    }).finally(() => loading.delete(p.urls.thumb)));
  }
  return loading.get(p.urls.thumb);
}

/** Bild zum Ablegen: { type, name, tags, body }. Auf Viren geprüft wird erst danach. */
async function picture(id, userId, net = preview.NET) {
  await key();
  const p = known(id, userId);
  slot();
  return { ...(await direct(() => load(p.urls.image, MAX.image, net))), name: `Pixabay ${id}${p.user ? ` (${p.user})` : ''}`, tags: p.tags };
}

module.exports = { enabled, search, thumb, picture };
