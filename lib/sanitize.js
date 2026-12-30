'use strict';
// Prüfung von Board-Elementen und Sitzungsdaten, bevor sie gespeichert und verteilt werden.
// Verhindert eingeschleustes Markup in SVG-Attributen und Werte, die PostgreSQL (jsonb) ablehnt.

const crypto = require('crypto');
const docBody = require('./doc-body');
const TextRuns = require('../public/js/text-runs.js');
const TableFields = require('../public/js/table-fields.js');
const TableOps = require('../public/js/table-ops.js');
const { plainText } = require('./plain-text');

const STATUS = ['draft', 'review', 'approved', 'done', 'outdated']; // Status von Boards und Frames, gleiche Liste in public/js/board-status.js
const RESERVED = new Set(['__proto__', 'constructor', 'prototype']);
// Kennung für Elemente, die der Server anlegt: dieselbe Form wie im Browser (uid in public/js/util.js). Sonst wäre zu erkennen, wer die Schnittstelle nutzt.
const elementId = () => `g${crypto.randomBytes(9).toString('base64url')}${crypto.randomBytes(8).toString('hex')}`;
const validId = (id) => typeof id === 'string' && /^[a-zA-Z0-9_-]{1,64}$/.test(id) && !RESERVED.has(id);

const COLOR_RE = /^(#[0-9a-f]{3,8}|transparent|none|rgba?\(\s*[\d.]+%?\s*,\s*[\d.]+%?\s*,\s*[\d.]+%?\s*(,\s*[\d.]+%?\s*)?\))$/i;
const COLOR_KEYS = ['fill', 'stroke', 'textColor', 'color', 'headerFill', 'borderColor'];
const NUMBER_KEYS = ['x', 'y', 'w', 'h', 'z', 'strokeWidth', 'rows', 'cols', 'order'];
const SIDES = new Set(['top', 'right', 'bottom', 'left']);
// Symbole aus Symbolsätzen und eigenen Formenpaketen. Gleiche Prüfung in public/js/icons.js.
const ICON_NAME = /^(?:(ti|cb|kc|el|pi|af|rh|cs)-[a-z0-9]+(?:-[a-z0-9]+)*|cu-[a-z0-9]{6,12}-[a-z0-9]{1,6})$/;
const ICON_PREFIX = /^(ti|cb|kc|el|pi|af|rh|cs|cu)-/;
const ICON_NO_CONTENT = ['paths', 'path', 'd', 'svg', 'markup', 'html', 'src', 'nodes', 'body', 'vb'];
const MAX_ELEMENT_BYTES = 8 * 1024 * 1024;
const MAX_BLOCKERS = 50;
const MAX_ASSIGNEES = 3; // Zuständige je Karte. Gleicher Wert in public/js/render.js.
const MAX_ALT = 1000; // Bildbeschreibung (Alternativtext). Gleicher Wert in public/js/util.js.
// Links: gleiche Regeln wie safeLink und LINKABLE in public/js/render.js
const LINKABLE = new Set(['sticky', 'shape', 'text', 'card', 'image', 'emoji', 'frame', 'code']);
const LINK_RE = /^(https?:|mailto:|[\w.-]+\.[a-z]{2,}(\/|$))/i;
const MAX_LINK = 65536; // Höher als die Grenze im Link-Dialog (public/js/render.js), damit lange Adressen aus älteren Boards erhalten bleiben
// Karte zu einer Webadresse. Gleiche Regeln in public/js/render.js. Keine Zugangsdaten vor dem Host, keine Steuer- und Richtungszeichen: Sie täuschten ein anderes Ziel vor.
const WEB_RE = /^https?:\/\/(?![^/?#]*@)[^\s"<>\\\p{Cc}\u061c\u200e\u200f\u202a-\u202e\u2066-\u2069]+$/iu;
const MAX_WEB = 4096;
const FONTS = new Set(['serif', 'mono']); // Schriftarten zur Wahl, ohne Angabe gilt die Grundschrift. Gleiche Werte in public/js/util.js (FONTS, FONT_TYPES).
const FONT_TYPES = new Set(['sticky', 'shape', 'text', 'card']);
const RUN_TYPES = new Set(['sticky', 'shape', 'text']); // Formatierung einzelner Wörter
const FADING = new Set(['sticky', 'shape', 'text', 'image', 'emoji', 'pen']);
const MIN_OPACITY = 0.1; // Darunter fände niemand das Element wieder. Gleiche Werte in public/js/render.js.
const MAX_FONT_SIZE = 128; // Größter Wert der Auswahl in der Oberfläche. Gleicher Wert in public/js/util.js.
// Gestaltung von Bildern: Rahmen, runde Ecken, Kreis. origW ist die Breite bei 100 %, wenn das gespeicherte Bild kleiner oder für hohe Auflösung gedacht ist.
// Gleiche Grenzen in public/js/render.js (IMAGE_LIMITS).
const IMAGE_LIMITS = { borderWidth: [0, 40], borderOpacity: [0.1, 1], radius: [0, 500], origW: [1, 20000] };
const ROUNDABLE = new Set(['rect', 'roundrect']); // Formen mit wählbarem Eckenradius. Gleiche Werte in public/js/render.js.
const HEADS = new Set(['none', 'arrow', 'open', 'triangle', 'diamond', 'diamondFilled', 'circle', 'bar', 'crow']);
const REACTION_KEYS = new Set(['👍', '❤️', '😂', '🎉', '👏', '🤔', '🔥', '😮', '➕', '✅']);
const MAX_BACK = 10000; // Zeichen auf der Rückseite einer Wendekarte
const MAX_STATES = 6; // Zustände eines interaktiven Stickers. Gleiche Grenzen in public/js/render.js (stickerStates).
const ENUMS = {
  kind: new Set(['topic']),
  lang: new Set(['plain', 'js', 'python', 'java', 'csharp', 'go', 'php', 'sql', 'bash', 'json', 'yaml', 'html', 'css', 'dockerfile']),
  theme: new Set(['dark', 'light']),
  priority: new Set(['critical', 'high', 'medium', 'low']),
};

// Werte eigener Kartenfelder liegen einzeln an der Karte: So überschreiben sich gleichzeitige Änderungen verschiedener Felder nicht.
// Welche Felder es gibt und was darin stehen darf, weiß erst das Board (lib/board-config.js).
const CARD_VALUE_RE = /^cf_[a-z0-9]{4,12}$/;
const MAX_CARD_VALUE = 500;
const MAX_CARD_VALUES = 40;
// Anhänge einer Karte: je Datei ein eigenes Feld af_<Kennung der Datei>, so überschreiben sich gleichzeitige Änderungen nicht. Name, Art, Größe und Datum
// setzt der Server aus board_files (attach in lib/boards.js). In SQL liest element_file_ids dieselben Verweise (Migration 55).
const CARD_FILE_RE = /^af_[A-Za-z0-9_-]{8,32}$/;
const MAX_CARD_FILES = 20; // Gleicher Wert in public/js/util.js.
const cardFileKey = (id) => `af_${id}`;
const isCardFile = (v) => !!v && typeof v === 'object' && !Array.isArray(v); // nur ein Objekt ist ein Anhang, in altem Bestand kann unter dem Schlüssel anderes stehen
const cardFileKeys = (el) => (el?.type === 'card' ? Object.keys(el).filter((k) => CARD_FILE_RE.test(k) && isCardFile(el[k])) : []);
/** Kennungen aller Dateien, die dieses Element zeigt: die der Kachel oder die Anhänge der Karte */
const fileIdsOf = (el) => (el?.type === 'file' ? (el.fileId ? [el.fileId] : []) : cardFileKeys(el).map((k) => k.slice(3)));
const showsFile = (el, id) => (el?.type === 'file' ? el.fileId === id : el?.type === 'card' && isCardFile(el[cardFileKey(id)]));
/** Karte ohne Anhänge, für alles, was sein Board verlässt */
const withoutCardFiles = (el) => (Object.keys(el).some((k) => CARD_FILE_RE.test(k)) ? Object.fromEntries(Object.entries(el).filter(([k]) => !CARD_FILE_RE.test(k))) : el);
const LAYER_RE = /^l_[a-z0-9]{4,12}$/;
const LABEL_RE = /^k_[a-z0-9]{4,12}$/; // Labels von Kommentaren (lib/board-config.js)

// \u0000 und einzelne Surrogate lehnt jsonb ab – vor dem Speichern entfernen
function cleanJson(value) {
  const s = JSON.stringify(value);
  if (s === undefined) return undefined;
  const cleaned = s.replace(/(?<!\\)((?:\\\\)*)\\u(?:0000|d[89a-f][0-9a-f]{2})/gi, '$1');
  return cleaned === s ? value : JSON.parse(cleaned);
}

// Umwandlungen, die nie werfen: Ein Objekt ist kein Text und keine Zahl, und String() oder Number() scheitern an manchen
const str = TableOps.cellText;
const toNumber = (v) => (v !== null && typeof v === 'object' ? NaN : Number(v));

// Nur in diesen Feldern stehen Listen und Objekte; was darin sein darf, prüft sanitizeElement. Alle anderen tragen einen einfachen Wert.
const NESTED = new Set(['from', 'to', 'waypoints', 'points', 'runs', 'blockedBy', 'tags', 'states', 'crop', 'lanes', 'cells', 'styles', 'colDefs', 'colW', 'rowH', 'thread', 'anchor', 'task',
  'reactions', 'ext', 'coAssignees', 'body']);

// Anhänge einer Karte in der zugesagten Form, alles andere unter diesen Schlüsseln entfällt
function plainCardFiles(o) {
  for (const k of Object.keys(o)) {
    if (!k.startsWith('af_')) continue;
    const a = o[k];
    if (o.type === 'card' && CARD_FILE_RE.test(k) && isCardFile(a)) o[k] = { at: num(a.at), mime: str(a.mime).slice(0, 120), name: str(a.name).slice(0, 200), size: num(a.size) };
    else delete o[k];
  }
}

/** Entfernt Objekte aus Feldern mit einfachen Werten, auch an Elementen aus älteren Beständen: An ihnen scheiterten Anzeige, Export und Verlauf. */
function plainFields(o) {
  for (const k of Object.keys(o)) if (o[k] !== null && typeof o[k] === 'object' && ((!NESTED.has(k) && !CARD_FILE_RE.test(k)) || (k === 'points' && o.type !== 'pen'))) delete o[k];
  plainCardFiles(o);
  return o;
}

// Kommentar am Element: Bezug und Lage als Anteil der Elementgröße
function cleanAnchor(a) {
  if (!a || typeof a !== 'object' || !validId(a.id) || !Number.isFinite(a.rx) || !Number.isFinite(a.ry)) return null;
  const part = (v) => Math.max(-10, Math.min(10, v));
  return { id: a.id, rx: part(a.rx), ry: part(a.ry) };
}

// Reaktionen an Elementen und an Kommentarbeiträgen: { reactions: { Emoji: { Benutzer: Name } } }, leer ohne gültige
function cleanReactions(v) {
  const r = {};
  if (v && typeof v === 'object' && !Array.isArray(v)) {
    for (const [emoji, who] of Object.entries(v)) {
      if (!REACTION_KEYS.has(emoji) || !who || typeof who !== 'object') continue;
      const m = {};
      for (const [uid, name] of Object.entries(who).slice(0, MAX_REACTORS)) if (/^\d{1,18}$/.test(uid)) m[uid] = str(name).slice(0, 60);
      if (Object.keys(m).length) r[emoji] = m;
    }
  }
  return Object.keys(r).length ? { reactions: r } : {};
}
const SYNCED_KEYS = new Set(['id', 'type', 'x', 'y', 'w', 'h', 'z', 'rotation', 'locked', 'groupId', 'layer', 'author', 'anon', 'modLock', 'backdrop', 'syncRef']);
const MAX_REACTORS = 200; // je Emoji

const num = (v) => {
  const n = toNumber(v);
  return Number.isFinite(n) ? n : 0;
};

// Drehung in Grad auf −180 … 180 (0,01° genau); null bei ungültigen Werten. Gleiche Regel in public/js/render.js (normAngle).
function angle(v) {
  const n = toNumber(v);
  if (typeof v === 'boolean' || v === null || v === '' || !Number.isFinite(n)) return null;
  const r = Math.round((((n % 360) + 540) % 360 - 180) * 100) / 100;
  return r === -180 ? 180 : r || 0;
}

function endpoint(e) {
  if (!e || typeof e !== 'object') return { x: 0, y: 0 };
  const out = {};
  if (validId(e.id)) {
    out.id = e.id;
    // fester Andockpunkt auf dem Umriss (relativ zur Mitte, −1 … 1)
    const ax = toNumber(e.ax), ay = toNumber(e.ay);
    if (Number.isFinite(ax) && Number.isFinite(ay)) {
      out.ax = Math.max(-1, Math.min(1, ax));
      out.ay = Math.max(-1, Math.min(1, ay));
    }
  } else {
    out.x = num(e.x);
    out.y = num(e.y);
  }
  if (SIDES.has(e.side)) out.side = e.side;
  return out;
}

const checked = new WeakMap(); // Teile von Tabellen, die schon geprüft sind: Zeile oder Formatliste -> Länge als JSON, einzelnes Format -> true

// Liefert ein bereinigtes Element oder null, wenn es unbrauchbar ist
function sanitizeElement(el) {
  if (!el || typeof el !== 'object' || Array.isArray(el) || !validId(el.id) || typeof el.type !== 'string') return null;
  const own = cleanJson(el);
  if (!own) return null;
  const o = { ...own }; // cleanJson gibt oft das Übergebene selbst zurück, und das kann ein Element des Boards sein
  for (const k of Object.keys(o)) if (RESERVED.has(k)) delete o[k];
  // Kennzeichen des privaten Modus vergibt ausschließlich der Server
  delete o.priv;
  delete o.privName;
  delete o.hidden;
  delete o.ownerId; // Eigentum steht nie am Element, siehe element_owners
  // Synchronisierte Kopie: Lage und Verweis, sonst nichts. So kann auch kein Inhalt des Originals am Element landen (lib/synced.js).
  if (o.type === 'synced') {
    for (const k of Object.keys(o)) if (!SYNCED_KEYS.has(k)) delete o[k];
    if (!(typeof o.syncRef === 'string' && /^[\w-]{24}$/.test(o.syncRef))) delete o.syncRef;
  } else delete o.syncRef;
  for (const k of NUMBER_KEYS) if (k in o) o[k] = num(o[k]);
  plainFields(o);
  if ('rotation' in o) {
    const r = angle(o.rotation);
    if (r === null) delete o.rotation;
    else o.rotation = r;
  }
  // Deckkraft: nur an Elementen, die sie zeigen, und nie bis zur Unsichtbarkeit
  if ('opacity' in o) {
    const v = Number(o.opacity);
    if (!FADING.has(o.type) || typeof o.opacity === 'boolean' || o.opacity === null || o.opacity === '' || !Number.isFinite(v)) delete o.opacity;
    else o.opacity = Math.max(MIN_OPACITY, Math.min(1, Math.round(v * 100) / 100));
  }
  if ('link' in o) {
    const link = typeof o.link === 'string' ? o.link.trim() : '';
    if (link && link.length <= MAX_LINK && LINK_RE.test(link)) o.link = link;
    else delete o.link;
  }
  // Verweis auf ein Element desselben Boards: nur eine Kennung. Ob es das Ziel gibt, prüft erst der Klick im Browser: Eine Ablehnung
  // hier verriete, ob es ein privates oder verborgenes Element mit dieser Kennung gibt.
  if ('linkTo' in o && !(LINKABLE.has(o.type) && validId(o.linkTo) && o.linkTo !== o.id)) delete o.linkTo;
  // Eingeklappter Mindmap-Ast: nur true zählt
  if ('collapsed' in o && o.collapsed !== true) delete o.collapsed;
  // Richtung und automatische Anordnung einer Mindmap, am Hauptthema gespeichert
  if ('mindDir' in o && o.mindDir !== 'right' && o.mindDir !== 'down') delete o.mindDir;
  if ('mindAuto' in o && o.mindAuto !== true) delete o.mindAuto;
  if ('font' in o && !(FONT_TYPES.has(o.type) && FONTS.has(o.font))) delete o.font;
  // Überschrift der Ebene 1 bis 5, nur an Textfeldern. Ohne Angabe gilt die Erkennung nach der Schriftgröße (public/js/guide.js).
  if ('level' in o && !(o.type === 'text' && Number.isInteger(o.level) && o.level >= 1 && o.level <= 5)) delete o.level;
  if ('fontSize' in o && o.fontSize !== 'auto') o.fontSize = Math.max(1, Math.min(MAX_FONT_SIZE, num(o.fontSize) || 16));
  for (const k of COLOR_KEYS) {
    if (k in o && !(typeof o[k] === 'string' && COLOR_RE.test(o[k].trim()))) delete o[k];
  }
  // Auswahlfelder nur mit bekannten Werten (werden im Browser als Schlüssel nachgeschlagen)
  for (const [k, allowed] of Object.entries(ENUMS)) if (k in o && !allowed.has(o[k])) delete o[k];
  for (const k of ['assignee', 'status', 'key']) if (typeof o[k] === 'string') o[k] = o[k].trim();
  if ('groupId' in o && typeof o.groupId !== 'string') delete o.groupId;
  for (const k of ['title', 'text', 'description', 'label', 'assignee', 'status', 'key', 'char', 'name']) if (k in o && o[k] != null && typeof o[k] !== 'string') o[k] = String(o[k]);
  // Formatierung einzelner Wörter: nur bekannte Angaben, passend zur Länge des Textes
  if ('runs' in o) {
    const runs = RUN_TYPES.has(o.type) && typeof o.text === 'string' ? TextRuns.clean(o.runs, o.text.length) : [];
    if (runs.length) o.runs = runs;
    else delete o.runs;
  }
  // „points“ sind bei Karten Story Points (Text), bei Freihandlinien aber die Koordinaten – nur Karten umwandeln
  if (o.type === 'card' && 'points' in o && o.points != null && typeof o.points !== 'string') o.points = String(o.points);
  // Abhängigkeiten: nur Kennungen. Ob es die Karten gibt und ob ein Kreis entsteht, prüft applyOps in lib/boards.js.
  if ('blockedBy' in o) {
    const ids = o.type === 'card' && Array.isArray(o.blockedBy) ? [...new Set(o.blockedBy)].filter((id) => validId(id) && id !== o.id).slice(0, MAX_BLOCKERS) : [];
    if (ids.length) o.blockedBy = ids;
    else delete o.blockedBy;
  }
  if ('tags' in o) o.tags = (Array.isArray(o.tags) ? o.tags : []).map((t) => str(t).trim()).filter(Boolean).slice(0, 8);
  // Unbekannte Formen bleiben erhalten (sie stammen vielleicht von einer neueren Version) und erscheinen als Rechteck.
  // Der Name selbst bleibt aber ein harmloser Bezeichner.
  if (o.type === 'shape' && 'shape' in o && !(typeof o.shape === 'string' && /^[a-zA-Z0-9_-]{1,40}$/.test(o.shape))) o.shape = 'rect';
  // Symbole sind nur ein Name aus dem Symbolsatz. Was wie ein mitgeschickter Inhalt aussieht, entfällt. Gleiche Prüfung in public/js/icons.js.
  if (o.type === 'shape' && typeof o.shape === 'string' && ICON_PREFIX.test(o.shape)) {
    if (!ICON_NAME.test(o.shape)) o.shape = 'rect';
    for (const k of ICON_NO_CONTENT) delete o[k];
  }
  if (o.type === 'connector') {
    o.from = endpoint(o.from);
    o.to = endpoint(o.to);
    if ('waypoints' in o) o.waypoints = Array.isArray(o.waypoints) ? o.waypoints.slice(0, 100).filter((p) => p && typeof p === 'object').map((p) => ({ x: num(p.x), y: num(p.y) })) : [];
    if ('labelPos' in o) o.labelPos = Number.isFinite(Number(o.labelPos)) ? Math.max(0, Math.min(1, Number(o.labelPos))) : 0.5;
    for (const k of ['arrowStart', 'arrowEnd']) if (k in o && typeof o[k] !== 'boolean' && !HEADS.has(o[k])) delete o[k];
  }
  // Dritter Wert: Stiftdruck (0 … 1), nur bei druckempfindlichen Eingabegeräten
  if (o.type === 'pen') o.points = Array.isArray(o.points) ? o.points.filter(Array.isArray).map((p) => (p.length > 2 ? [num(p[0]), num(p[1]), Math.max(0, Math.min(1, num(p[2])))] : [num(p[0]), num(p[1])])) : [];
  for (const [k, [min, max]] of Object.entries(IMAGE_LIMITS)) {
    if (!(k in o)) continue;
    // Den Eckenradius haben auch Rechtecke. Ohne Angabe gilt dort die Rundung der Form.
    const fits = o.type === 'image' || (k === 'radius' && o.type === 'shape' && ROUNDABLE.has(o.shape || 'rect'));
    if (fits && typeof o[k] === 'number' && Number.isFinite(o[k])) o[k] = Math.max(min, Math.min(max, Math.round(o[k] * 100) / 100));
    else delete o[k];
  }
  // Interaktiver Sticker: kurze Zeichen, zwischen denen er wechselt. char ist immer der gezeigte Zustand, so passen Exporte von selbst.
  if ('states' in o) {
    const list = o.type === 'emoji' && Array.isArray(o.states)
      ? [...new Set(o.states.slice(0, 50).filter((s) => typeof s === 'string').map((s) => s.trim()).filter((s) => s && s.length <= 16))].slice(0, MAX_STATES) : [];
    if (list.length > 1) {
      o.states = list;
      if (!list.includes(o.char)) o.char = list[0];
    } else delete o.states;
  }
  // Wendekarte: eine Notiz mit zweiter Seite. text bleibt immer die Vorderseite, flipped sagt nur, welche oben liegt. Die Rückseite ist kein Geheimnis.
  if ('back' in o) {
    if (o.type === 'sticky' && typeof o.back === 'string' && !o.stack) o.back = o.back.slice(0, MAX_BACK);
    else delete o.back;
  }
  if ('flipped' in o && !(o.flipped === true && o.back !== undefined)) delete o.flipped;
  if ('tapAll' in o && !(o.tapAll === true && (o.states || o.back !== undefined))) delete o.tapAll;
  // Klebepunkt: ein Sticker, der am Element unter ihm haftet. Der Bezug (anchor) ist wie bei Kommentaren nur eine Angabe für den Browser.
  if ('glue' in o && !(o.type === 'emoji' && o.glue === true && !o.states)) delete o.glue;
  if ('anchor' in o && o.type !== 'comment') {
    const at = o.glue ? cleanAnchor(o.anchor) : null;
    if (at && at.id !== o.id) o.anchor = at;
    else delete o.anchor;
  }
  // Notizstapel: Von ihm ziehen Teilnehmende einzelne Notizen ab
  if ('stack' in o && !(o.type === 'sticky' && o.stack === true)) delete o.stack;
  if ('mask' in o && !(o.type === 'image' && o.mask === 'circle')) delete o.mask;
  if (o.type !== 'image') delete o.borderColor;
  if (o.type === 'image' && 'crop' in o) {
    const c = o.crop;
    const f = (v) => Math.max(0, Math.min(1, num(v)));
    if (c && typeof c === 'object' && num(c.w) > 0 && num(c.h) > 0) o.crop = { x: f(c.x), y: f(c.y), w: f(c.w), h: f(c.h) };
    else delete o.crop;
  }
  if (o.type === 'frame' && 'lanes' in o) {
    o.lanes = (Array.isArray(o.lanes) ? o.lanes : []).slice(0, 12).map((l) => ({ title: str(l?.title).slice(0, 80) }));
    if (!o.lanes.length) delete o.lanes;
  }
  // Ausrichtung geht in Exporte als Kennzahl ein: nur bekannte Werte
  if ('align' in o && !['left', 'center', 'right'].includes(o.align)) delete o.align;
  if ('valign' in o && !['top', 'middle', 'bottom'].includes(o.valign)) delete o.valign;
  if (o.type === 'chart') {
    if (!validId(o.sourceId)) delete o.sourceId;
    if (!['bar', 'line', 'pie'].includes(o.chartKind)) o.chartKind = 'bar';
  }
  // Zustimmungsskala: nur Frage und Stufen. Stimmen liegen nie am Element (lib/scales.js).
  if (o.type === 'scale') {
    o.min = o.min === 0 ? 0 : 1;
    o.max = Number.isInteger(o.max) ? Math.max(3, Math.min(10, o.max)) : 5;
    for (const [k, len] of [['title', 300], ['low', 40], ['high', 40]]) o[k] = plainText(o[k], len);
  } else for (const k of ['min', 'max', 'low', 'high']) delete o[k];
  for (const k of ['start', 'due']) if (o.type === 'card' && k in o && o[k] && !/^\d{4}-\d{2}-\d{2}$/.test(o[k])) delete o[k];
  if (o.type === 'table' && 'cells' in o) o.cells = Array.isArray(o.cells) ? o.cells.map((r) => (Array.isArray(r) ? r.map(TableOps.cellText) : [])) : [];
  if (o.type === 'table') {
    // Größe begrenzen. Zellen darüber hinaus bleiben gespeichert, siehe grid in public/js/table-ops.js
    Object.assign(o, TableOps.size(o));
    // Zellformate und Spaltenbreiten/Zeilenhöhen (Anteile) prüfen
    if ('styles' in o) {
      o.styles = Array.isArray(o.styles) ? o.styles.slice(0, 200).map((row) => (Array.isArray(row) ? row.slice(0, 50).map((st) => {
        if (!st || typeof st !== 'object' || Array.isArray(st)) return null;
        if (checked.has(st)) return st;
        const c = {};
        for (const k of ['b', 'i', 'u', 's']) if (st[k] !== undefined) c[k] = !!st[k];
        if (['left', 'center', 'right'].includes(st.al)) c.al = st.al;
        if (['top', 'middle', 'bottom'].includes(st.va)) c.va = st.va;
        if (num(st.fs) > 0) c.fs = Math.min(128, num(st.fs));
        // Verbundene Zellen: so viele Zeilen und Spalten nimmt diese ein (public/js/table-ops.js)
        for (const [k, max] of [['rs', 200], ['cs', 50]]) if (Number.isInteger(st[k]) && st[k] > 1) c[k] = Math.min(max, st[k]);
        for (const k of ['c', 'bg', 'bc']) if (typeof st[k] === 'string' && COLOR_RE.test(st[k].trim())) c[k] = st[k].trim();
        if (TableOps.BORDERS.includes(st.bd)) c.bd = st.bd; // Strichart des Rahmens, bc ist seine Farbe
        if (!Object.keys(c).length) return null;
        checked.set(c, true);
        return c;
      }) : [])) : [];
    }
    if ('colDefs' in o) {
      o.colDefs = TableFields.cleanDefs(o.colDefs, o.cols);
      if (!o.colDefs) delete o.colDefs;
    }
    for (const k of ['colW', 'rowH']) {
      if (k in o) o[k] = Array.isArray(o[k]) ? o[k].slice(0, 200).map(num).map((v) => (v > 0 ? v : 0.0001)) : undefined;
      if (o[k] === undefined) delete o[k];
    }
  }
  if (o.type === 'comment') {
    const anchor = cleanAnchor(o.anchor);
    if (anchor) o.anchor = anchor;
    else delete o.anchor;
    const part = (v, n) => str(v).slice(0, n);
    o.thread = (Array.isArray(o.thread) ? o.thread : []).slice(0, 500).filter((m) => m && typeof m === 'object').map((m) => ({
      ...(validId(m.id) ? { id: m.id } : {}),
      ...(/^\d{1,18}$/.test(str(m.uid)) ? { uid: String(m.uid) } : {}),
      author: part(m.author, 80), text: part(m.text, 5000), ts: num(m.ts),
      ...(typeof m.color === 'string' && COLOR_RE.test(m.color) ? { color: m.color } : {}),
      ...(Array.isArray(m.mentions) ? { mentions: m.mentions.slice(0, 50).filter((x) => x && /^\d{1,18}$/.test(str(x.id))).map((x) => ({ id: str(x.id), name: part(x.name, 80) })) } : {}),
      ...(Array.isArray(m.images) && m.images.length ? { images: m.images.slice(0, 4).filter((x) => x && /^[A-Za-z0-9_-]{8,32}$/.test(str(x.id))).map((x) => ({ id: str(x.id), w: num(x.w), h: num(x.h) })) } : {}),
      ...(typeof m.voice?.id === 'string' && /^[A-Za-z0-9_-]{8,32}$/.test(m.voice.id) ? { voice: { id: m.voice.id, ms: Math.max(0, num(m.voice.ms)) } } : {}),
      ...(m.all === true ? { all: true } : {}),
      ...cleanReactions(m.reactions),
      ...(m.decision && typeof m.decision === 'object' ? { decision: { by: part(m.decision.by, 80), ts: num(m.decision.ts) } } : {}),
    }));
    if ('labelId' in o && (typeof o.labelId !== 'string' || !LABEL_RE.test(o.labelId))) delete o.labelId;
    o.resolved = !!o.resolved;
    if ('task' in o) {
      const t = o.task;
      o.task = t && typeof t === 'object' && /^\d{1,18}$/.test(str(t.assigneeId))
        ? { assigneeId: String(t.assigneeId), assignee: part(t.assignee, 80), due: /^\d{4}-\d{2}-\d{2}$/.test(str(t.due)) ? str(t.due) : '', by: part(t.by, 80) }
        : undefined;
      if (!o.task) delete o.task;
    }
  }
  if (o.type !== 'comment') delete o.labelId;
  if ('modLock' in o) {
    if (o.modLock === true) o.modLock = true;
    else delete o.modLock;
  }
  // Kennzeichen: verborgener Bereich (Frames), anonymer Beitrag, Maßnahme (Karten), Ergebnis einer Umfrage oder Abstimmung
  // Ausgeblendete Folie: nur eine Angabe zum Ablauf, kein Schutz des Inhalts (den gibt „concealed“)
  if ('stage' in o && (!STATUS.includes(o.stage) || o.type !== 'frame' || o.kind === 'topic')) delete o.stage;
  if ('slideOff' in o && (o.slideOff !== true || o.type !== 'frame' || o.kind === 'topic')) delete o.slideOff;
  for (const k of ['concealed', 'anon', 'action', 'statusCol', 'outcome']) if (k in o && o[k] !== true) delete o[k];
  if ('layer' in o && (o.type === 'comment' || typeof o.layer !== 'string' || !LAYER_RE.test(o.layer))) delete o.layer;
  let values = 0;
  for (const k of Object.keys(o)) {
    if (!k.startsWith('cf_')) continue;
    if (o.type === 'card' && CARD_VALUE_RE.test(k) && typeof o[k] === 'string' && o[k].trim() && ++values <= MAX_CARD_VALUES) o[k] = o[k].trim().slice(0, MAX_CARD_VALUE);
    else delete o[k];
  }
  // Sperre: true sperrt alles, 'text' nur Lage und Aussehen (siehe isLocked und textOpen im Browser)
  if ('locked' in o && o.locked !== 'text') o.locked = !!o.locked;
  if ('reactions' in o) {
    const { reactions } = cleanReactions(o.reactions);
    if (reactions) o.reactions = reactions;
    else delete o.reactions;
  }
  // Verknüpfung mit einem Ticket
  if ('ext' in o) {
    const e = o.ext;
    if (o.type === 'card' && e && typeof e === 'object') o.ext = { c: str(e.c).slice(0, 20), id: str(e.id).slice(0, 80), updated: str(e.updated).slice(0, 40), hash: str(e.hash).slice(0, 160) };
    else delete o.ext;
  }
  if ('assigneeId' in o && !/^\d{1,18}$/.test(String(o.assigneeId ?? ''))) delete o.assigneeId;
  else if ('assigneeId' in o) o.assigneeId = String(o.assigneeId);
  // Weitere Zuständige einer Karte neben assignee
  if ('coAssignees' in o) {
    const list = (o.type === 'card' && Array.isArray(o.coAssignees) ? o.coAssignees : []).filter((p) => p && typeof p === 'object')
      .map((p) => ({ name: str(p.name).trim().slice(0, 200), ...(/^\d{1,18}$/.test(str(p.id)) ? { id: String(p.id) } : {}) })).filter((p) => p.name).slice(0, MAX_ASSIGNEES - 1);
    if (list.length) o.coAssignees = list;
    else delete o.coAssignees;
  }
  docBody.sanitize(o);
  if (o.type !== 'file') delete o.fileId;
  else {
    if (!(typeof o.fileId === 'string' && /^[A-Za-z0-9_-]{8,32}$/.test(o.fileId))) delete o.fileId;
    o.name = String(o.name ?? 'Datei').slice(0, 200);
    o.mime = String(o.mime ?? '').slice(0, 120);
    o.size = num(o.size);
  }
  // Bildbeschreibung für Bildschirmleser und Exporte: nur an Bildern und Dateien, eine Zeile, begrenzt
  if ('alt' in o) {
    // Nach dem Kürzen kein halbes Zeichenpaar zurücklassen: jsonb lehnt einzelne Surrogate ab
    const alt = (o.type === 'image' || o.type === 'file') && typeof o.alt === 'string' ? o.alt.replace(/[\u0000-\u001f\u007f]+/g, ' ').trim().slice(0, MAX_ALT).replace(/[\ud800-\udbff]$/, '') : '';
    if (alt) o.alt = alt;
    else delete o.alt;
  }
  // Bilder nur eingebettet (data:) – externe Adressen würden Dritten Zugriffe verraten und sind per CSP gesperrt
  if (o.type === 'image' && !(typeof o.src === 'string' && /^data:image\/(png|jpe?g|gif|webp|svg\+xml);base64,/i.test(o.src))) delete o.src;
  // Karte zu einer Webadresse: nur http(s), Texte begrenzt, Vorschaubild ohne SVG. Ob sie eingebettet werden darf, entscheidet erst die
  // Erlaubnisliste beim Anzeigen (public/js/embed-hosts.js) samt Content-Security-Policy.
  if (o.type === 'link') {
    const url = typeof o.url === 'string' ? o.url.trim() : '';
    if (url.length <= MAX_WEB && WEB_RE.test(url) && URL.canParse(url)) o.url = url;
    else delete o.url;
    for (const [k, max] of [['title', 300], ['description', 600], ['name', 100]]) if (k in o) o[k] = String(o[k] ?? '').slice(0, max);
    if ('src' in o && !(typeof o.src === 'string' && /^data:image\/(png|jpe?g|gif|webp);base64,/i.test(o.src))) delete o.src;
    if ('embed' in o && o.embed !== true) delete o.embed;
  }
  // Kürzungen oben können ein halbes Zeichenpaar hinterlassen (Dateinamen, Titel …): jsonb lehnt einzelne Surrogate ab
  const out = cleanJson(o);
  if (JSON.stringify(out).length > MAX_ELEMENT_BYTES) return null;
  return out;
}
// Lag es an der Größe, dass ein Element nicht angenommen wurde? Nur für Abgelehntes fragen: Es wird dafür noch einmal ausgeschrieben.
const isBulky = (el) => !!el && typeof el === 'object' && JSON.stringify(el).length > MAX_ELEMENT_BYTES;

// Alle Zuständigen einer Karte als [{ name, id? }]. Die erste Person steht in assignee/assigneeId. Gegenstück in public/js/render.js.
function assigneesOf(el) {
  const list = [...(el.assignee ? [{ name: String(el.assignee), ...(el.assigneeId ? { id: String(el.assigneeId) } : {}) }] : []), ...(Array.isArray(el.coAssignees) ? el.coAssignees : [])];
  return list.filter((p, i) => list.findIndex((q) => (p.id || q.id ? p.id === q.id : p.name.toLowerCase() === q.name.toLowerCase())) === i);
}

// Tabelle nach einer Änderung prüfen: dasselbe Ergebnis wie sanitizeElement, sanitizeTable, aber nur geänderte Zellen und Formate werden wirklich gelesen. Eine Tabelle kann
// Millionen Zeichen enthalten, und ein Paket ändert sie womöglich hunderte Male. prev: Stand davor. spent.chars zählt mit, wie viele Zeichen gelesen wurden, spent.bulky sagt, ob die Tabelle zu groß ist.
function cleanRow(row, base, spent) {
  if (!Array.isArray(row)) row = [];
  const known = base !== undefined && checked.has(base) && base.length === row.length;
  let size = known ? checked.get(base) : 2 + Math.max(0, row.length - 1), out = known ? base : [];
  for (let c = 0; c < row.length; c++) {
    if (known && row[c] === base[c]) continue;
    const text = TableOps.cellText(cleanJson(row[c])), length = JSON.stringify(text).length;
    spent.chars += length;
    if (known) {
      if (out === base) out = [...base];
      size -= JSON.stringify(base[c]).length;
    }
    out[c] = text;
    size += length;
  }
  checked.set(out, size);
  return out;
}
function sanitizeTable(raw, prev, spent = { chars: 0 }) {
  if (raw?.type !== 'table' || !Array.isArray(raw.cells)) return sanitizeElement(raw);
  const { cells, ...rest } = raw, sameStyles = checked.has(rest.styles) ? rest.styles : null;
  if (sameStyles) delete rest.styles;
  const el = sanitizeElement(rest);
  if (!el) return null;
  const { styles, ...plain } = el, own = JSON.stringify(plain).length;
  const looks = sameStyles || styles;
  if (looks && !checked.has(looks)) {
    checked.set(looks, JSON.stringify(looks).length);
    spent.chars += checked.get(looks);
  }
  spent.chars += own;
  const rows = [];
  let size = own + ',"cells":[]'.length + Math.max(0, cells.length - 1) + (looks ? ',"styles":'.length + checked.get(looks) : 0);
  for (let r = 0; r < cells.length; r++) {
    rows.push(cleanRow(cells[r], Array.isArray(prev?.cells?.[r]) ? prev.cells[r] : undefined, spent));
    size += checked.get(rows[r]);
  }
  spent.bulky = size > MAX_ELEMENT_BYTES;
  return spent.bulky ? null : { ...plain, cells: rows, ...(looks ? { styles: looks } : {}) };
}

module.exports = { STATUS, CARD_FILE_RE, MAX_CARD_FILES, cardFileKey, cardFileKeys, fileIdsOf, showsFile, withoutCardFiles, CARD_VALUE_RE, MAX_CARD_VALUE, LAYER_RE, LABEL_RE, MAX_REACTORS, validId, elementId, str, toNumber, sanitizeElement, sanitizeTable, isBulky, plainFields, cleanJson, cleanAnchor, assigneesOf, COLOR_RE, IMAGE_LIMITS, WEB_RE, MAX_ALT, MAX_ASSIGNEES, RUN_TYPES, FONTS };
