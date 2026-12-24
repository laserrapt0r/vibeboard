'use strict';
// Liest und schreibt Vorlagenpakete in einem eigenen Prozess neben dem Server (lib/side-process.js startet und begrenzt ihn).
// Eine eingelesene Datei gilt als feindlich: Tiefe und Mengen zuerst, dann jedes Element durch dieselbe Prüfung wie auf einem Board und durch die
// Positivliste für Fremde (public-content.js). Was nicht ins Schema passt, wird abgelehnt und nicht zurechtgebogen.
const { answer } = require('./side-process');
const { sanitizeElement, cleanJson } = require('./sanitize');
const docBody = require('./doc-body');
const publicContent = require('./public-content');
const boardConfig = require('./board-config');
const { withoutInner, scrubAll } = require('./board-links');
const { decodeImageDataUrl } = require('./virusscan');
const imageMeta = require('./image-meta');

class PackageError extends Error {}
const refuse = (message) => {
  throw new PackageError(message);
};
const WRONG = 'Diese Datei ist kein gültiges Vorlagenpaket.';
const LARGE = 'Dieses Paket ist zu groß.';

const plain = (v) => !!v && typeof v === 'object' && !Array.isArray(v);

// Verschachtelung und Zahl der Werte, bevor irgendetwas die Datei zerlegt: Aus 30 MB „[],[],…“ würden sonst Millionen Objekte
function assertOutline(text, { depth: maxDepth, values: maxValues }) {
  let depth = 0, values = 0, inText = false;
  for (let i = 0; i < text.length; i++) {
    const c = text.charCodeAt(i);
    if (inText) {
      if (c === 92) i++;
      else if (c === 34) inText = false;
    } else if (c === 34) inText = true;
    else if (c === 91 || c === 123) {
      if (++depth > maxDepth) refuse(WRONG);
      values++;
    } else if (c === 93 || c === 125) depth--;
    else if (c === 44) values++;
    if (values > maxValues) refuse(LARGE);
  }
}
const parse = (text, limits) => {
  assertOutline(text, limits);
  return JSON.parse(text);
};

// Elemente einer Vorlage: jede Kennung einmal, kein Verweis ins Leere, weder Dateien noch Gespräche. each: letzte Änderung, null lässt das Element weg
function tidy(list, each = (el) => el) {
  const kept = new Map();
  for (const raw of list) {
    const clean = plain(raw) && sanitizeElement(raw);
    const known = clean && clean.type !== 'file' && publicContent.copied(clean), el = known && each(known);
    if (el && !kept.has(el.id)) kept.set(el.id, el);
  }
  for (const el of kept.values()) if (el.linkTo && !kept.has(el.linkTo)) delete el.linkTo;
  return [...kept.values()].filter((el) => el.type !== 'connector' || [el.from, el.to].every((e) => !e?.id || kept.has(e.id)));
}

const text = (v, max) => (typeof v === 'string' ? v.slice(0, max) : '');
const about = (t) => ({ name: text(t.name, 400), description: text(t.description, 4000), icon: text(t.icon, 40) });
const configOf = (v) => (plain(v) ? cleanJson(boardConfig.forCopy({ cardFields: v.cardFields, layers: v.layers, background: v.background })) : {});

function unpack({ file, limits }) {
  let d;
  try {
    d = parse(Buffer.from(file).toString('utf8'), limits);
  } catch (e) {
    if (e instanceof PackageError) throw e;
    refuse(WRONG);
  }
  if (!plain(d) || d.format !== limits.format) refuse(WRONG);
  if (d.version !== limits.version) refuse('Dieses Paket stammt aus einer neueren Version und lässt sich hier nicht einlesen.');
  const templates = d.templates ?? [], areas = d.areas ?? [];
  if (!Array.isArray(templates) || !Array.isArray(areas) || !(templates.length + areas.length)) refuse(WRONG);
  if (templates.length > limits.templates || areas.length > limits.areas) refuse(LARGE);
  const images = new Set();
  let total = 0;
  // Verweise in Bereichsvorlagen stehen als Platzhalter da und dürfen Texte verlängert haben
  const elementsOf = (list, max, grown = false) => {
    if (!Array.isArray(list)) refuse(WRONG);
    total += list.length;
    if (list.length > max || total > limits.elements) refuse(LARGE);
    const out = tidy(list), tooBig = docBody.refusal(out, grown);
    if (tooBig) refuse(tooBig);
    for (const el of out) if (typeof el.src === 'string') images.add(el.src);
    if (images.size > limits.images) refuse(LARGE);
    return out;
  };
  const out = { templates: [], areas: [] };
  for (const t of templates) {
    if (!plain(t)) refuse(WRONG);
    const elements = elementsOf(t.elements, limits.perTemplate);
    if (!elements.length) refuse(WRONG);
    const data = JSON.stringify(elements);
    if (data.length > limits.templateBytes) refuse(LARGE);
    out.templates.push({ ...about(t), lang: text(t.lang, 2), tags: (Array.isArray(t.tags) ? t.tags : []).slice(0, 50).filter((x) => typeof x === 'string').map((x) => x.slice(0, 200)), data });
  }
  for (const a of areas) {
    if (!plain(a) || !Array.isArray(a.boards) || !a.boards.length) refuse(WRONG);
    if (a.boards.length > limits.boards) refuse(LARGE);
    let n = 0, bytes = 0;
    const list = a.boards.map((b) => {
      if (!plain(b)) refuse(WRONG);
      const elements = elementsOf(b.elements, limits.perArea, true);
      const data = JSON.stringify(elements);
      n += elements.length;
      bytes += Buffer.byteLength(data);
      if (n > limits.perArea || bytes > limits.areaBytes) refuse(LARGE);
      return { ...about(b), config: configOf(b.config), data };
    });
    out.areas.push({ ...about(a), boards: list });
  }
  return { ...out, images: [...images] };
}

/* ---------------- Ausgeben ---------------- */

// Bild ohne Begleitdaten (Aufnahmeort, Gerät, Zeit). null: nicht lesbar, dann kommt das Bild nicht mit
function bare(src, cache) {
  if (cache.has(src)) return cache.get(src);
  const { type, buf } = decodeImageDataUrl(src);
  let out = null;
  if (type === 'gif' || type === 'svg+xml') out = src;
  else if (type) {
    const kind = type === 'jpg' ? 'jpeg' : type, clean = kind === 'webp' ? imageMeta.webp(buf) : imageMeta.still(kind, buf);
    out = clean && `data:image/${kind};base64,${clean.toString('base64')}`;
  }
  cache.set(src, out);
  return out;
}

function pack({ templates, areas, own, limits }) {
  const cache = new Map();
  let skipped = 0;
  const cleaned = (list) => tidy(list, (known) => {
    const el = withoutInner(known, own), src = el?.src ? bare(el.src, cache) : null;
    if (!el || (el.type === 'image' && el.src && !src)) {
      skipped++;
      return null;
    }
    const { src: old, ...rest } = el;
    return src ? { ...rest, src } : rest;
  });
  // Namen, Beschreibungen, Schlagwörter, Kartenfelder und Ebenen sind genauso freier Text wie der Inhalt der Elemente
  const open = (v) => scrubAll(v, own);
  const doc = {
    format: limits.format, version: limits.version,
    templates: templates.map(({ data, ...t }) => ({ ...open(t), elements: cleaned(parse(data, limits)) })).filter((t) => t.elements.length),
    areas: areas.map(({ data, ...a }) => ({ ...open(a), boards: parse(data, limits).map((b) => ({ ...open(about(b)), config: open(configOf(b.config)), elements: cleaned(b.elements) })) })),
  };
  if (!doc.templates.length && !doc.areas.length) refuse('Darin bleibt nichts übrig, was sich ausgeben lässt.');
  const file = JSON.stringify(doc);
  if (Buffer.byteLength(file) > limits.fileBytes) refuse('Das Paket würde zu groß. Bitte wähle weniger Vorlagen aus.');
  return { file, skipped };
}

answer((msg) => {
  try {
    return { value: msg.op === 'pack' ? pack(msg) : unpack(msg) };
  } catch (e) {
    return e instanceof PackageError ? { refused: e.message } : { failed: String(e?.stack || e).slice(0, 2000) };
  }
});
