'use strict';
// Kartenfelder und Ebenen eines Boards. Beide stehen in boards.session (geteilter Zustand, nicht am einzelnen Element) und ändern sich
// Eintrag für Eintrag: Legen zwei Personen gleichzeitig etwas an, geht nichts verloren.
//   cardFields: [{ id: 'cf_…', name, type, options?, show }]   Werte liegen an der Karte unter der Kennung des Feldes
//   background: '#rrggbb'                                  Farbe der Fläche für alle; fehlt sie, gilt die des Designs
//   commentLabels: [{ id: 'k_…', name, color }]            Labels für Kommentare; nur der Besitzer ändert sie, ohne Eintrag gibt es keine
//   layers:     [{ id: 'l_…', name, locked }]                  von unten nach oben; Elemente nennen ihre Ebene im Feld layer
// Was eine unbekannte Kennung trägt, zählt zur Grundebene bzw. zeigt kein Feld. So verliert das Löschen einer Ebene nie Inhalte.
const { cleanJson, CARD_VALUE_RE, MAX_CARD_VALUE, LAYER_RE, LABEL_RE } = require('./sanitize');
const { plainText } = require('./plain-text');

const MAX_FIELDS = 20;
const MAX_OPTIONS = 50;
const MAX_LAYERS = 30;
const MAX_LABELS = 12;
const MAX_NAME = 60;
const TYPES = new Set(['text', 'number', 'date', 'select']);

const plain = (v) => !!v && typeof v === 'object' && !Array.isArray(v);
const nameOf = (v) => (typeof v === 'string' ? cleanJson(v.replace(/[\u0000-\u001f\u007f]+/g, ' ').trim().slice(0, MAX_NAME)) : '');

// prev: Die Art eines Feldes steht fest, sobald es angelegt ist. Sonst passten die Werte der Karten nicht mehr.
function cleanField(v, prev) {
  if (!plain(v) || typeof v.id !== 'string' || !CARD_VALUE_RE.test(v.id)) return null;
  const name = nameOf(v.name), type = prev ? prev.type : v.type;
  if (!name || !TYPES.has(type)) return null;
  const o = { id: v.id, name, type, show: v.show !== false };
  if (type !== 'select') return o;
  if (!Array.isArray(v.options)) return null;
  const seen = new Set();
  o.options = v.options.slice(0, MAX_OPTIONS).map(nameOf).filter((x) => x && !seen.has(x.toLowerCase()) && seen.add(x.toLowerCase()));
  return o.options.length ? o : null;
}

function cleanLayer(v) {
  const name = plain(v) && typeof v.id === 'string' && LAYER_RE.test(v.id) ? nameOf(v.name) : '';
  return name ? { id: v.id, name, locked: v.locked === true } : null;
}

function cleanLabel(v) {
  const name = plain(v) && typeof v.id === 'string' && LABEL_RE.test(v.id) ? plainText(v.name, MAX_LABEL_NAME) : '';
  const color = cleanBackground(plain(v) ? v.color : null);
  return name && color ? { id: v.id, name, color } : null;
}
const MAX_LABEL_NAME = 30;

const KINDS = { cardFields: { clean: cleanField, max: MAX_FIELDS }, layers: { clean: cleanLayer, max: MAX_LAYERS }, commentLabels: { clean: cleanLabel, max: MAX_LABELS } };

// Ein Eintrag wird angelegt (add), geändert (set, nur die genannten Eigenschaften: Zwei Personen ändern so verschiedene, ohne sich zu
// überschreiben), entfernt (remove) oder an eine Stelle gesetzt (move). null: ungültig, nichts ändert sich
function change(kind, list, op) {
  const { clean, max } = KINDS[kind];
  const id = plain(op.item) ? op.item.id : op.id;
  const at = list.findIndex((x) => x.id === id);
  if (op.action === 'add') {
    const item = at < 0 && list.length < max ? clean(op.item) : null;
    return item && [...list, item];
  }
  // Inzwischen gelöscht: nicht als neuen Eintrag zurückholen
  if (at < 0) return null;
  if (op.action === 'set') {
    const item = clean({ ...list[at], ...op.item }, list[at]);
    return item && list.map((x, i) => (i === at ? item : x));
  }
  const rest = list.filter((x, i) => i !== at);
  if (op.action === 'remove') return rest;
  if (op.action !== 'move' || !Number.isInteger(op.to) || op.to < 0 || op.to > rest.length) return null;
  return [...rest.slice(0, op.to), list[at], ...rest.slice(op.to)];
}

// Ganze Liste aus einer Datei oder einem anderen Board
function cleanList(kind, list) {
  const { clean, max } = KINDS[kind];
  const seen = new Set();
  return (Array.isArray(list) ? list : []).slice(0, max).map((x) => clean(x)).filter((x) => x && !seen.has(x.id) && seen.add(x.id));
}

// Hintergrundfarbe: nur volle Farben in einer Schreibweise. Sie landet in Stilangaben, SVG und Exporten. null: ungültig oder keine
const cleanBackground = (v) => (typeof v === 'string' && /^#[0-9a-f]{6}$/i.test(v) ? v.toLowerCase() : null);

// Was eine Kopie des Boards übernimmt. Leere Listen bleiben weg: Das Board sieht dann aus wie eines ohne diese Funktionen.
function forCopy(source) {
  const out = {};
  for (const kind of Object.keys(KINDS)) {
    const list = cleanList(kind, source?.[kind]);
    if (list.length) out[kind] = list;
  }
  const background = cleanBackground(source?.background);
  if (background) out.background = background;
  return out;
}

// Wie viele Einträge einer Datei forCopy nicht oder nicht vollständig übernimmt
function skipped(source) {
  let n = 0;
  for (const kind of Object.keys(KINDS)) {
    const given = Array.isArray(source?.[kind]) ? source[kind] : [], kept = new Map(cleanList(kind, given).map((x) => [x.id, x]));
    n += given.length - kept.size;
    for (const x of given) if (plain(x) && x.type === 'select' && Array.isArray(x.options) && kept.get(x.id)?.options?.length < x.options.length) n++;
  }
  return n;
}

function validDate(v) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(v)) return false;
  const d = new Date(v + 'T00:00:00Z');
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === v;
}

// Beginn und Fälligkeit einer Karte: ein echter Tag in einem Zeitraum, den Ansichten und Exporte darstellen können
const cardDate = (v) => typeof v === 'string' && validDate(v) && v >= '1900-01-01' && v <= '2199-12-31';
const MAX_PERSON = 200;

/**
 * Grenzen für Beginn, Fälligkeit und Zuständige einer Karte (ändert el). Sie gelten nur für neue Werte: Was schon auf dem Board steht (prev),
 * bleibt, auch wenn es ihnen nicht genügt. Sonst ginge es beim Ändern eines anderen Feldes verloren, und eine Genehmigung verfiele.
 * Liefert, was nicht galt: 'cardDate', 'name' oder null.
 */
function limits(el, prev) {
  if (el.type !== 'card') return null;
  let refused = null;
  if (typeof el.assignee === 'string' && el.assignee.length > MAX_PERSON && el.assignee !== prev?.assignee) {
    el.assignee = el.assignee.slice(0, MAX_PERSON).replace(/[\ud800-\udbff]$/, '').trim();
    refused = 'name';
  }
  for (const k of ['start', 'due']) {
    if (!el[k] || el[k] === prev?.[k] || cardDate(el[k])) continue;
    if (prev && prev[k] !== undefined) el[k] = prev[k];
    else delete el[k];
    refused = 'cardDate';
  }
  return refused;
}

// Werte einer Karte, die den Grenzen nicht genügen. Beim Löschen gemerkt, damit Rückgängig sie zurückbringen darf; sonst null.
function oddValues(el) {
  const { type, assignee, start, due } = el;
  return limits({ type, assignee, start, due }) ? { assignee, start, due } : null;
}

function validValue(field, v) {
  if (typeof v !== 'string' || !v || v.length > MAX_CARD_VALUE) return false;
  if (field.type === 'number') return /^-?\d{1,15}(\.\d{1,10})?$/.test(v);
  if (field.type === 'date') return validDate(v);
  return field.type !== 'select' || field.options.includes(v);
}

// Kopie von el, in der statt Feldwerten von falschem Typ die bisherigen stehen; null, wenn alles passt. null oder fehlend heißt: entfernen.
function keepValues(el, prev) {
  const bad = Object.keys(el).filter((k) => CARD_VALUE_RE.test(k) && el[k] !== undefined && el[k] !== null && typeof el[k] !== 'string');
  if (!bad.length) return null;
  const out = { ...el };
  for (const k of bad) {
    if (prev?.type === 'card' && prev[k] !== undefined) out[k] = prev[k];
    else delete out[k];
  }
  return out;
}

/**
 * Kartenwerte und Ebene eines Elements an den Stand des Boards anpassen (ändert el). Unbekanntes entfällt still, denn im Browser ist es
 * ohnehin nicht zu sehen. restored: Das Element kommt zurück, dann gelten auch Auswahlwerte, die es inzwischen nicht mehr gibt.
 * Liefert true, wenn ein Wert ungültig war und der vorige Stand gilt.
 */
function fit(session, el, prev, restored) {
  if (el.layer && !(session.layers || []).some((l) => l.id === el.layer)) delete el.layer;
  if (el.labelId && !(session.commentLabels || []).some((l) => l.id === el.labelId)) delete el.labelId;
  if (el.type !== 'card') return false;
  let refused = false;
  for (const k of Object.keys(el)) {
    if (!CARD_VALUE_RE.test(k)) continue;
    const field = (session.cardFields || []).find((x) => x.id === k);
    if (!field) delete el[k];
    else if (el[k] !== prev?.[k] && !validValue(field, el[k]) && !(restored && field.type === 'select')) {
      if (prev && prev[k] !== undefined) el[k] = prev[k];
      else delete el[k];
      refused = true;
    }
  }
  return refused;
}

// Liegt das Element auf einer gesperrten Ebene? Kommentare gehören zu keiner.
const layerLocked = (session, el) => !!el && !!el.layer && el.type !== 'comment' && !!session.layers && session.layers.some((l) => l.locked && l.id === el.layer);

module.exports = { cleanBackground, change, cleanList, forCopy, skipped, fit, limits, oddValues, validDate, cardDate, keepValues, validValue, layerLocked };
