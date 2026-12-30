// Kern des Board-Editors: Zustand, Ansicht, Rendering, Historie, Interaktion
import { T, LOCALE, guestName } from './i18n.js';
import { isIconKey, iconDefaults, onIconsLoaded, setOf } from './icons.js';
import {
  SVGNS, uid, clamp, clone, wrap, rectsIntersect, rectContains, unionRect, loadPref, savePref,
  debounce, throttle, toast, confirmDialog, contrastText, contrastRatio, luminance, inkOn, titleInkOn, gridOn, boardBackground, blend, STICKY_COLORS, api, columnName, fontPx, MAX_FONT_SIZE, listItem, BULLETS, LIST_INDENT, MAX_LIST_LEVEL, colorName, fontOf, fontStack, MAX_ALT, hasRoom, composing, attachmentsOf, withoutAttachments, attachable, limitField, tellMax, modal, h, textBeforeImage, onceDialog, copyText,
} from './util.js';
import { readImage, isImageFile } from './image-read.js';
import { JumpBook } from './line-jumps.js';
import { eraseStroke } from './ink.js';
import { votable } from './vote-rules.js';
import { mindTree, MIND_GAP, MIND_LEVEL, MIND_LEVEL_DOWN } from './layout.js';
import { STAY, atLeast, boxFrom, leastScale, leastSide, lineShift, linesWithin } from './spatial.js';
import { jumpLine, shownCells, renderElement, elBounds, isOrphan, connectorGeom, defsMarkup, sortForRender, renderOrder, isBackdrop, shapeTextColor, LH, textLayout, shapeTextBox, penPath, sidePoint, codeMetrics, MONO,
  outlinePoint, sideAnchor, waypointsOf, projectOnPath, pointAlong, tableLayout, cellAt, cellStyle, mergesOf, rectOf, fractions, SHAPE_DEFAULTS, labelBelow, labelOutside, textRotated, safeEl, setElementLookup, sectionedText,
  ROTATABLE, rotOf, normAngle, alphaOf, shownFill, rotatePoint, centerOfBox, toLocal, containsPoint, mindFold, cardTags, setBoardConfig, setScales, isOpenScale, rides, isFlipCard, ROUNDABLE } from './render.js';
import { splitLine, inLasso, straightEnd, frameTitle, cardParts, wholeText } from './convert.js';
import { THEMES } from './highlight.js';
import { openLink } from './open-link.js';
import { bringDocs, foreignDocs } from './doc-copy.js';
import { Sync } from './sync.js';
import { withRuns, fitsText, worthKeeping, KEEP_MIN } from './text-sync.js';
import { runsFromClipboard } from './paste-format.js';
import { setupRichField, holdsClipboard, runSpans, EditHistory, RUN_TYPES, lineSteps } from './rich-field.js';

const boardId = location.pathname.split('/').filter(Boolean).pop();

export const app = {
  boardId,
  viewOnly: false,   // wird nach dem Laden aus der Rolle gesetzt (auch während einer Bearbeitungssperre der Moderation)
  archived: false,   // im Archiv: für alle schreibgeschützt, role ist dann „viewer“, realRole die eigentliche Rolle
  canComment: false, // Rolle „Kommentieren“ oder höher
  contributor: false, // Gaststufe „Beiträge“: bleibt viewOnly, darf aber eigene Notizen
  notesOpen: false,  // contributor und gerade keine Bearbeitungssperre
  mine: new Set(),   // eigene Notizen, die Liste kommt vom Server
  isFacilitator: false, // moderiert gerade (Besitzer immer)
  role: null,
  user: { id: '', name: '', color: '#4262ff' },
  sync: null,
  name: '',
  els: new Map(),
  sel: new Set(),
  tool: 'select',
  toolOpts: loadPref('toolOpts', {
    stickyColor: '#fff9b1', shape: 'rect', penColor: '#1a1a1a', penWidth: 3,
    hlColor: '#f5d128', routing: 'curve', emoji: '👍',
  }),
  view: { x: 0, y: 0, z: 1 },
  session: { timer: null, voting: null },
  peers: new Map(),
  settings: loadPref('settings', { grid: true, snap: false, showAuthor: false, hideResolved: false, smartGuides: true, wheelZoom: true }),
  serverOffset: 0,
  editing: null,
  voteMode: true,
  searchHits: [],
  searchIndex: -1,
  following: null,
  loaded: false,
  _l: {},
  on(ev, fn) {
    (this._l[ev] = this._l[ev] || []).push(fn);
  },
  off(ev, fn) {
    this._l[ev] = (this._l[ev] || []).filter((f) => f !== fn);
  },
  emit(ev, ...a) {
    (this._l[ev] || []).forEach((f) => f(...a));
  },
};

export const $ = (s) => document.querySelector(s);
export const stage = $('#stage');
const svg = $('#svg');
const world = $('#world');
const layerFrames = $('#layer-frames');
const layerEls = $('#layer-els');
const layerOverlay = $('#layer-overlay');
const layerDraft = $('#layer-draft');
// Zwei Eingabefelder: Das gewöhnliche für alle Texte, das formatierbare nur, wenn einzelne Wörter anders aussehen (useRich).
// Es gilt immer nur eines; editor ist das gerade benutzte.
const plainEditor = $('#editor');
const richEditor = $('#rich-editor');
// Vor dem formatierbaren Feld angemeldet: Zu Langes soll es gar nicht erst sehen
const Limits = globalThis.ElementLimits;
const maxOf = (t) => Limits.MAX[t.cell ? 'cell' : t.field];
// room: Länge beim Öffnen. Ein längerer Text aus einem älteren Board darf wieder so lang werden, das nimmt auch der Server an.
const editorMax = () => (app.editing ? Math.max(maxOf(app.editing), app.editing.room || 0, app.editing.session.server.length) : Limits.MAX.text);
[plainEditor, richEditor].forEach((f) => limitField(f, editorMax));
setupRichField(richEditor);
let editor = plainEditor;
export const currentEditor = () => editor;
const onEditor = (type, fn) => [plainEditor, richEditor].forEach((f) => f.addEventListener(type, (e) => f === editor && fn(e)));
const mirror = $('#text-mirror');
$('#defs').innerHTML = defsMarkup();

export const getEl = (id) => app.els.get(id);
setElementLookup(getEl);
export const bounds = (el) => elBounds(el, getEl);
export const now = () => Date.now() + app.serverOffset;

/* ================================================================== */
/* Ansicht                                                             */
/* ================================================================== */

// Lage der Zeichenfläche zwischengespeichert: Jede Abfrage beim Browser erzwingt ein neues Layout. Auf großen Boards
// kostete das beim Verschieben mehr als alles andere zusammen.
let stageBox = null;
export function stageRect() {
  if (!stageBox) stageBox = stage.getBoundingClientRect();
  return stageBox;
}
const forgetStageRect = () => (stageBox = null);
window.addEventListener('resize', forgetStageRect);
window.addEventListener('scroll', forgetStageRect, true);
new ResizeObserver(forgetStageRect).observe(stage);

export function toWorld(cx, cy) {
  const r = stageRect();
  return { x: (cx - r.left - app.view.x) / app.view.z, y: (cy - r.top - app.view.y) / app.view.z };
}

export function toScreen(wx, wy) {
  return { x: wx * app.view.z + app.view.x, y: wy * app.view.z + app.view.y };
}

// Womit die Seite geöffnet wurde. Mehrere Module entfernen ihren Teil der Adresse, sobald sie ihn gelesen haben.
export const openedAt = location.hash;

export function visibleRect() {
  const r = stageRect();
  return { x: -app.view.x / app.view.z, y: -app.view.y / app.view.z, w: r.width / app.view.z, h: r.height / app.view.z };
}

const saveView = debounce(() => savePref('view.' + boardId, app.view), 500);
const sendView = throttle(() => app.sync && app.sync.signal('view', visibleRect()), 150);

// Gruppenarbeit mit festgehaltener Ansicht: Die Bildmitte bleibt im Frame, und er bleibt groß genug. Nur eine Hilfe zum Dranbleiben,
// kein Zugriffsschutz.
let heldTo = null; // () => Rechteck oder null
export const holdView = (rect) => {
  heldTo = rect;
};

function keepHeld() {
  const f = heldTo?.();
  if (!f) return;
  const r = stageRect();
  const min = Math.min(8, Math.min(r.width / Math.max(f.w, 1), r.height / Math.max(f.h, 1)) * 0.5);
  const cx = clamp((r.width / 2 - app.view.x) / app.view.z, f.x, f.x + f.w), cy = clamp((r.height / 2 - app.view.y) / app.view.z, f.y, f.y + f.h);
  const z = Math.max(app.view.z, min);
  app.view = { z, x: r.width / 2 - cx * z, y: r.height / 2 - cy * z };
}

export function applyView(fromRemote = false) {
  if (![app.view.x, app.view.y, app.view.z].every(Number.isFinite) || app.view.z <= 0) app.view = { x: 0, y: 0, z: 1 };
  keepHeld();
  const { x, y, z } = app.view;
  world.setAttribute('transform', `translate(${x},${y}) scale(${z})`);
  let gs = Math.max(5, Number(app.settings.gridSize) || 20);
  while (gs * z < 12) gs *= 5;
  stage.style.backgroundSize = `${gs * z}px ${gs * z}px`;
  stage.style.backgroundPosition = `${x}px ${y}px`;
  for (const el of app.els.values()) if (el.type === 'comment') markDirty(el.id);
  scheduleRender(true);
  saveView();
  sendView();
  if (!fromRemote && app.following && !app._applyingFollow) {
    app.following = null;
    app.emit('peers');
  }
  app.emit('view');
}

export function zoomAt(cx, cy, z) {
  const r = stageRect();
  z = clamp(z, 0.01, 8);
  const px = cx - r.left, py = cy - r.top;
  const wx = (px - app.view.x) / app.view.z, wy = (py - app.view.y) / app.view.z;
  app.view.z = z;
  app.view.x = px - wx * z;
  app.view.y = py - wy * z;
  applyView();
}

export function zoomBy(f) {
  const r = stageRect();
  zoomAt(r.left + r.width / 2, r.top + r.height / 2, app.view.z * f);
}

let anim = 0;
export function animateView(target, ms = 280) {
  cancelAnimationFrame(anim);
  const from = { ...app.view };
  const t0 = performance.now();
  const step = (t) => {
    const k = Math.min(1, (t - t0) / ms);
    const e = k < 0.5 ? 2 * k * k : 1 - (-2 * k + 2) ** 2 / 2;
    // Zoom logarithmisch interpolieren, damit es gleichmäßig wirkt
    const z = from.z * (target.z / from.z) ** e;
    const r = stageRect();
    const cxFrom = (r.width / 2 - from.x) / from.z, cyFrom = (r.height / 2 - from.y) / from.z;
    const cxTo = (r.width / 2 - target.x) / target.z, cyTo = (r.height / 2 - target.y) / target.z;
    const cx = cxFrom + (cxTo - cxFrom) * e, cy = cyFrom + (cyTo - cyFrom) * e;
    app.view = { z, x: r.width / 2 - cx * z, y: r.height / 2 - cy * z };
    applyView(true);
    if (k < 1) anim = requestAnimationFrame(step);
  };
  anim = requestAnimationFrame(step);
}

// Teil der Fläche, den die festen Leisten frei lassen. Ausgeblendete Leisten (Präsentation) zählen nicht.
function freeArea(r) {
  const box = (s) => $(s)?.getClientRects()[0];
  let left = r.left, top = r.top, right = r.right, bottom = r.bottom;
  for (const s of ['#topbar', '#topright']) if (box(s)) top = Math.max(top, box(s).bottom);
  if (box('#bottom-left')) bottom = Math.min(bottom, box('#bottom-left').top);
  const tools = box('#tools');
  // Links als Spalte, auf dem Handy unten als Zeile
  if (tools && tools.height > tools.width) left = Math.max(left, tools.right);
  else if (tools) bottom = Math.min(bottom, tools.top);
  const w = right - left, h = bottom - top;
  if (w < 200 || h < 200) return { x: 0, y: 0, w: r.width, h: r.height };
  return { x: left - r.left, y: top - r.top, w, h };
}

// pad 0 steht für „genau diesen Ausschnitt“ (Ansicht einer anderen Person, gemerkte Ansicht): Der richtet sich nicht nach den Leisten
export function viewFor(rect, pad = 80, maxZ = 2) {
  const r = stageRect();
  const a = pad ? freeArea(r) : { x: 0, y: 0, w: r.width, h: r.height };
  // Auf kleinen Bildschirmen darf der Rand nicht den ganzen Platz einnehmen
  pad = Math.min(pad, a.w * 0.12, a.h * 0.12);
  const z = clamp(Math.min((a.w - pad * 2) / Math.max(rect.w, 1), (a.h - pad * 2) / Math.max(rect.h, 1)), 0.01, maxZ);
  return { z, x: a.x + a.w / 2 - (rect.x + rect.w / 2) * z, y: a.y + a.h / 2 - (rect.y + rect.h / 2) * z };
}

export function fitTo(rect, { pad = 80, animate = true, maxZ = 2 } = {}) {
  if (!rect) return;
  const v = viewFor(rect, pad, maxZ);
  if (animate) animateView(v);
  else {
    app.view = v;
    applyView(true);
  }
}

export function fitAll(animate = true) {
  // Eingeklappte Mindmap-Äste sind nicht zu sehen und zählen nicht mit (beim ersten Aufruf ist noch nichts gezeichnet)
  const folded = hiddenNow().hidden;
  const b = unionRect([...app.els.values()].filter((e) => !folded.has(e.id) && !isOrphan(e, getEl)).map(bounds));
  if (b) fitTo(b, { animate, maxZ: 1 });
  else {
    const r = stageRect();
    app.view = { x: r.width / 2, y: r.height / 2, z: 1 };
    applyView();
  }
}

export function viewCenter() {
  const v = visibleRect();
  return { x: v.x + v.w / 2, y: v.y + v.h / 2 };
}

/* ================================================================== */
/* Rendering                                                           */
/* ================================================================== */

const nodes = new Map();
const dirty = new Set();
// Eingeklappte Mindmap-Äste (siehe mindFold in render.js), bei jedem Zeichnen mit Änderungen neu berechnet
let fold = { hidden: new Set(), kids: new Map(), count: new Map() };
export const isFolded = (id) => fold.hidden.has(id);

/* ---------------- Ebenen ---------------- */

// Das Board führt die Liste (app.session.layers, von unten nach oben), Elemente nennen ihre Ebene im Feld layer. Unbekanntes zählt zur
// Grundebene, darum geht mit einer gelöschten Ebene kein Inhalt verloren. Ausblenden gilt nur für die eigene Ansicht und bleibt im
// Browser: Es ist kein Zugriffsschutz, der Inhalt ist weiterhin da. Sperren gilt für alle, das prüft auch der Server.
export const BASE_LAYER = 'base';
let layerById = new Map();
let layersOff = new Set(loadPref('layersOff.' + boardId, []));
let activeLayer = null;

/** Benannte Ebene eines Elements, null für die Grundebene. Kommentare gehören zu keiner Ebene. */
export const layerOf = (el) => (el && el.layer && el.type !== 'comment' && layerById.get(el.layer)) || null;
export const layerLocked = (el) => !!layerOf(el)?.locked;
export const layerShown = (key) => !layersOff.has(key);
const offLayer = (el) => (layerById.size && layersOff.size && el && el.type !== 'comment' && layersOff.has(layerOf(el)?.id || BASE_LAYER) ? layerOf(el)?.id || BASE_LAYER : null);

export function showLayer(key, on = true) {
  if (on) layersOff.delete(key);
  else layersOff.add(key);
  if (!on && activeLayer === key) activeLayer = null;
  savePref('layersOff.' + boardId, [...layersOff]);
  refreshFold();
  rerenderAll();
  app.emit('layers');
}

/** Ebene, auf der Neues landet: null ist die Grundebene. Gesperrtes und Ausgeblendetes kommt dafür nicht in Frage. */
export function getActiveLayer() {
  const l = layerById.get(activeLayer);
  return l && !l.locked && !layersOff.has(l.id) ? l.id : null;
}

export function setActiveLayer(id) {
  activeLayer = id;
  if (!layerShown(id || BASE_LAYER)) showLayer(id || BASE_LAYER);
  app.emit('layers');
}

const onActiveLayer = () => {
  const layer = app.notesOpen ? null : getActiveLayer();
  return layer ? { layer } : {};
};

// Neues darf weder auf einer gesperrten Ebene noch unsichtbar entstehen
function placeOnLayer(el) {
  if (!layerById.size || el.type === 'comment') return el;
  if (el.layer && (!layerOf(el) || layerLocked(el))) {
    el = { ...el };
    delete el.layer;
  }
  const off = offLayer(el);
  if (off) {
    showLayer(off);
    toast(T('Die Ebene war ausgeblendet und ist jetzt wieder zu sehen'), 3000);
  }
  return el;
}

/** Auswahl auf eine Ebene legen (null: Grundebene). Liefert die Zahl der verschobenen Elemente. */
export function moveToLayer(id) {
  if (app.viewOnly || layerById.get(id)?.locked) return 0;
  const sel = selectedEls().filter((e) => e.type !== 'comment' && !e.hidden);
  const free = sel.filter((e) => !isLocked(e));
  if (free.length < sel.length) toast(T('Gesperrte Elemente bleiben unverändert'));
  act(() => free.forEach((e) => updateEl(e.id, { layer: id || undefined })));
  orderDirty = true;
  scheduleRender(true);
  return free.length;
}

// Kartenfelder und Ebenen haben sich geändert
function applyConfig() {
  const layers = Array.isArray(app.session.layers) ? app.session.layers : [];
  layerById = new Map(layers.map((l) => [l.id, l]));
  setBoardConfig(app.session);
  refreshFold();
  rerenderAll();
  app.emit('layers');
}

// Hintergrundfarbe des Boards. Raster und automatische Farben richten sich nach ihr, auch im dunklen Design.
function applyBackground() {
  const own = boardBackground(app.session), root = document.documentElement.style;
  for (const [k, v] of [['--board', own], ['--board-grid', own && gridOn(own)]]) {
    if (v) root.setProperty(k, v);
    else root.removeProperty(k);
  }
}
app.on('session', (what) => {
  if (what !== 'all' && what !== 'background') return;
  applyBackground();
  if (what === 'background') rerenderAll();
});

let backgroundTimer = null, backgroundFrame = 0;
/** Hintergrundfarbe für alle festlegen; null: wieder die des Designs */
export function setBackground(background) {
  if (app.viewOnly || (app.session.background || null) === background) return;
  app.session.background = background;
  // Der Farbwähler meldet jede Bewegung: Gesendet wird der Stand, auf dem er zur Ruhe kommt
  clearTimeout(backgroundTimer);
  backgroundTimer = setTimeout(() => app.sync.op({ op: 'background', background }), 200);
  // Angezeigt wird sie höchstens einmal je Bild: Jede Änderung zeichnet das ganze Board neu
  if (!backgroundFrame) backgroundFrame = requestAnimationFrame(() => {
    backgroundFrame = 0;
    app.emit('session', 'background');
  });
  scheduleSaveThumb();
}

// Gelöschte Labels verschwinden ebenso von allen Kommentaren
function dropUnknownLabels() {
  const known = new Set((app.session.commentLabels || []).map((l) => l.id));
  for (const el of [...app.els.values()]) {
    if (el.type !== 'comment' || !el.labelId || known.has(el.labelId)) continue;
    const { labelId, ...rest } = el;
    applyRemoteOp({ op: 'upsert', el: rest });
  }
}
app.on('session', (what) => what === 'commentLabels' && dropUnknownLabels());

// Gelöschte Felder nehmen ihre Werte mit. Der Server hat sie schon entfernt und schickt dafür nicht jede Karte noch einmal.
function dropUnknownValues() {
  const known = new Set((app.session.cardFields || []).map((x) => x.id));
  for (const el of app.els.values()) {
    const old = el.type === 'card' ? Object.keys(el).filter((k) => k.startsWith('cf_') && !known.has(k)) : [];
    if (!old.length) continue;
    const next = { ...el };
    for (const k of old) delete next[k];
    applyRemoteOp({ op: 'upsert', el: next });
  }
}
app.on('session', (what) => what === 'cardFields' && dropUnknownValues());

// Neuer Stand der Zustimmungsskalen: nur sie neu zeichnen
app.on('session', (what) => {
  if (what !== 'scales') return;
  setScales(app.session.scales);
  for (const el of app.els.values()) if (el.type === 'scale') markDirty(el.id);
});
app.on('session', (what) => (what === 'all' ? applyConfig() : ['layers', 'cardFields', 'commentLabels'].includes(what) && applyConfig()));

/** Felder und Ebenen aus einer importierten Datei übernehmen, die es hier noch nicht gibt. Der Server prüft sie wie jede Eingabe. Liefert, wie viele nicht passen. */
export function importConfig(data) {
  let left = 0;
  // Die Farbe der Datei gilt nur, wenn das Board keine eigene hat und noch leer ist: Sonst änderte ein Import das Aussehen für alle
  if (boardBackground(data) && !app.session.background && !app.els.size) setBackground(boardBackground(data).toLowerCase());
  for (const [kind, re] of [['cardFields', /^cf_[a-z0-9]{4,12}$/], ['layers', /^l_[a-z0-9]{4,12}$/]]) {
    const known = app.session[kind] || [];
    const given = (Array.isArray(data?.[kind]) ? data[kind] : []).filter((x) => !known.some((k) => k.id === x?.id));
    const fresh = given.filter((x) => x && re.test(x.id) && typeof x.name === 'string' && x.name.trim()
      && (x.type !== 'select' || (Array.isArray(x.options) && x.options.every((o) => typeof o === 'string')))).slice(0, Math.max(0, (kind === 'layers' ? 30 : 20) - known.length));
    left += given.length - fresh.length;
    if (!fresh.length) continue;
    fresh.forEach((item) => app.sync.op({ op: kind, action: 'add', item: { ...item, locked: false } }));
    app.session[kind] = [...known, ...fresh.map((x) => ({ ...x, locked: false }))];
    app.emit('session', kind);
  }
  // Labels für Kommentare legt nur der Besitzer fest; ohne ihn kommen die Kommentare ohne Label an
  const labels = app.session.commentLabels || [];
  const fresh = app.role !== 'owner' ? [] : (Array.isArray(data?.commentLabels) ? data.commentLabels : [])
    .filter((x) => x && /^k_[a-z0-9]{4,12}$/.test(x.id) && typeof x.name === 'string' && x.name.trim() && /^#[0-9a-f]{6}$/i.test(x.color) && !labels.some((k) => k.id === x.id)).slice(0, Math.max(0, 12 - labels.length))
    .map(({ id, name, color }) => ({ id, name, color: color.toLowerCase() }));
  if (fresh.length) {
    fresh.forEach((item) => app.sync.op({ op: 'commentLabels', action: 'add', item }));
    app.session.commentLabels = [...labels, ...fresh];
    app.emit('session', 'commentLabels');
  }
  // Eingefügtes nennt diese Kennungen schon: Der Server muss sie vorher kennen
  app.sync.flush();
  return left;
}

// Eingeklappte Äste und ausgeblendete Ebenen samt allem, was daran hängt
function hiddenNow() {
  const next = mindFold(app.els.values());
  if (!layerById.size || !layersOff.size) return next;
  const off = new Set();
  for (const el of app.els.values()) if (offLayer(el)) off.add(el.id);
  if (!off.size) return next;
  for (const el of app.els.values()) {
    if (off.has(el.id) || (el.type === 'connector' ? off.has(el.from?.id) || off.has(el.to?.id) : rides(el) && off.has(el.anchor.id))) next.hidden.add(el.id);
  }
  return next;
}
let orderDirty = false;
let overlayDirty = false;
let raf = 0;

export function markDirty(id) {
  dirty.add(id);
  scheduleRender();
}

export function scheduleRender(overlay = false) {
  if (overlay) overlayDirty = true;
  if (!raf) raf = requestAnimationFrame(flushRender);
}

export function rerenderAll() {
  for (const id of app.els.keys()) dirty.add(id);
  orderDirty = true;
  scheduleRender(true);
}

// Inhaltsfarben folgen dem Untergrund: Schwarz auf Weiß, auf dem dunklen Board hell, auf weißen Frames, Notizen und Formen wieder dunkel.
// So bleibt Text für alle lesbar, egal in welchem Design er entstand. Bewusst gewählte Farben bleiben unberührt.
const AUTO_INK = new Set(['#1a1a1a', '#f1f1f1', '#e6e6e6']);

// Raster nach Lage: Die Farbe wird bei jedem Zeichnen gebraucht, das Suchen darf nicht mit der Größe des Boards wachsen
const GRID_CELL = 1024;

class Grid {
  cells = new Map();
  rects = new Map();

  keys(r) {
    const out = [];
    // Unsinnig große Elemente lohnen kein Raster, ihnen fehlt dann nur die Farbanpassung
    if (Math.abs(r.x) > 1e12 || Math.abs(r.y) > 1e12) return out; // so weit draußen zählt x++ nicht mehr weiter
    if ((r.w / GRID_CELL + 2) * (r.h / GRID_CELL + 2) > 10000) return out;
    for (let x = Math.floor(r.x / GRID_CELL); x <= Math.floor((r.x + r.w) / GRID_CELL); x++) {
      for (let y = Math.floor(r.y / GRID_CELL); y <= Math.floor((r.y + r.h) / GRID_CELL); y++) out.push(x + ':' + y);
    }
    return out;
  }

  set(id, r) {
    const old = this.rects.get(id);
    if (old) for (const k of this.keys(old)) this.cells.get(k)?.delete(id);
    this.rects.delete(id);
    if (!r) return;
    this.rects.set(id, r);
    for (const k of this.keys(r)) {
      if (!this.cells.has(k)) this.cells.set(k, new Set());
      this.cells.get(k).add(id);
    }
  }

  // Alle Einträge, die r treffen
  find(r) {
    const out = new Set();
    for (const k of this.keys(r)) {
      for (const id of this.cells.get(k) || []) if (rectsIntersect(this.rects.get(id), r)) out.add(id);
    }
    return out;
  }
}

// Flächen, auf denen Inhalte liegen können, und Elemente mit automatischer Farbe. Beides entsteht beim ersten Bedarf.
let surfaces = null, inked = null;

const solid = (fill) => (fill && fill !== 'transparent' && fill !== 'none' ? fill : null);

function surfaceFill(el) {
  if (el.hidden) return null;
  if (el.type === 'frame') return solid(el.fill) || (el.fill ? null : '#ffffff');
  if (el.type === 'sticky' || el.type === 'shape') return isIconKey(el.shape) ? null : solid(el.fill);
  if (el.type === 'table') return el.fill || '#ffffff';
  return el.type === 'card' ? '#ffffff' : null;
}

function surfaceEntry(el) {
  // Flächen in eingeklappten Mindmap-Ästen sind nicht zu sehen: Text an ihrer Stelle steht auf dem Board
  const fill = el && !fold.hidden.has(el.id) && surfaceFill(el);
  return fill ? { ...bounds(el), fill, a: alphaOf(el), z: el.z, backdrop: isBackdrop(el) } : null;
}

const INKED_TYPES = new Set(['text', 'shape', 'connector', 'pen']);

function inkedEntry(el) {
  // Auf durchscheinenden Notizen richtet sich die Schrift auch nach dem, was darunter liegt (Formen stehen ohnehin in der Liste)
  if (!el || !(INKED_TYPES.has(el.type) || (el.type === 'sticky' && alphaOf(el) < 1))) return null;
  const b = bounds(el);
  return { x: b.x + b.w / 2, y: b.y + b.h / 2, w: 0, h: 0 };
}

function indexSurfaces() {
  surfaces = new Grid();
  inked = new Grid();
  for (const el of app.els.values()) {
    surfaces.set(el.id, surfaceEntry(el));
    inked.set(el.id, inkedEntry(el));
  }
}

// Geänderte Flächen färben auch fremde Inhalte um: Darunter- oder Wegschieben einer Notiz ändert die Farbe des Texts darüber
function trackSurfaces() {
  const changed = [];
  for (const id of dirty) {
    const el = app.els.get(id);
    inked.set(id, inkedEntry(el));
    const old = surfaces.rects.get(id), now = surfaceEntry(el);
    if (JSON.stringify(old) === JSON.stringify(now)) continue;
    surfaces.set(id, now);
    if (old) changed.push(old);
    if (now) changed.push(now);
  }
  for (const r of changed) for (const id of inked.find(r)) dirty.add(id);
}

// Entspricht --canvas in app.css
const boardColor = () => boardBackground(app.session) || (globalThis.ColorScheme.dark ? '#1e1f24' : '#f5f6f8');

// Farbe der Flächen, die bei (x, y) unter el liegen; durch durchscheinende wirkt mit, was unter ihnen liegt. null auf dem leeren Board.
export function fillBelow(el, x, y, base = boardColor()) {
  if (!surfaces) indexSurfaces();
  const below = [];
  for (const id of surfaces.find({ x, y, w: 0, h: 0 })) {
    const s = app.els.get(id);
    if (s && id !== el.id && renderOrder(s, el) <= 0) below.push(s);
  }
  if (!below.length) return null;
  below.sort(renderOrder);
  let color = base;
  for (const s of below) {
    const { fill, a } = surfaces.rects.get(s.id);
    color = a < 1 ? blend(fill, color, a) : fill;
  }
  return color;
}

function groundBelow(el) {
  const b = bounds(el);
  return fillBelow(el, b.x + b.w / 2, b.y + b.h / 2) || boardColor();
}

function inkFor(el, color) {
  if (!AUTO_INK.has(String(color).toLowerCase())) return color;
  const b = bounds(el);
  const fill = fillBelow(el, b.x + b.w / 2, b.y + b.h / 2);
  if (fill) return contrastText(fill);
  const own = boardBackground(app.session);
  return own ? inkOn(own) : globalThis.ColorScheme.dark ? '#f1f1f1' : '#1a1a1a';
}

// Frame-Titel stehen über dem Frame, also meist auf dem Board
const FRAME_TITLE = '#6b6b6b', FRAME_TITLE_DARK = '#a9adb5';

function frameTitleInk(el, x, y) {
  const fill = fillBelow(el, x, y);
  const own = boardBackground(app.session);
  if (!fill) return own ? titleInkOn(own) : globalThis.ColorScheme.dark ? FRAME_TITLE_DARK : FRAME_TITLE;
  return contrastText(fill) === '#ffffff' ? FRAME_TITLE_DARK : FRAME_TITLE;
}

// Adresse, die auf diesem Board in einem Rahmen erscheinen darf, sonst ''. Dieselbe Liste steht in der Content-Security-Policy der Seite.
export const embedUrl = (url) => globalThis.EmbedHosts.allowed(url, app.features?.embedHosts, location.hostname);

function renderEnv() {
  return {
    ink: inkFor,
    under: groundBelow,
    frameTitle: frameTitleInk,
    get: getEl,
    zoom: app.view.z,
    showAuthor: app.settings.showAuthor,
    reviews: app.reviews,
    unread: app.unreadComments,
    placeholders: true,
    flip: true,
    me: app.user && app.user.id,
    boardId,
    seesConcealed: !!app.isFacilitator,
    slideMarks: app.baseViewOnly === false,
    canEmbed: (url) => !!embedUrl(url),
    synced: app.syncedView,
    editingCell: app.editing && app.editing.cell,
    labelBg: boardBackground(app.session) ? groundBelow : globalThis.ColorScheme.dark ? '#2a2b31' : '#ffffff',
    colorSigns: !!app.settings.colorSigns,
    jumps: jumpBook ? (id) => jumpBook.jumps.get(id) : null,
  };
}

// Linienbrücken: Neu gezeichnet werden auch die Nachbarn einer geänderten Linie, sofern ihre Brücken anders liegen
let jumpBook = null;
function trackJumps() {
  if (!app.settings.lineJumps) {
    jumpBook = null;
    return;
  }
  jumpBook ||= new JumpBook();
  const changed = [];
  for (const id of dirty) {
    const el = app.els.get(id);
    if (el?.type === 'connector' && !el.hidden && !fold.hidden.has(id)) changed.push([id, jumpLine(el, getEl)]);
    else if (jumpBook.lines.has(id)) changed.push([id, null]);
  }
  if (!changed.length) return;
  const order = [...app.els.values()].filter((e) => e.type === 'connector').sort(renderOrder).map((e) => e.id);
  for (const id of jumpBook.update(changed, order)) dirty.add(id);
}

function flushRender() {
  raf = 0;
  checkCells();
  if (dirty.size) {
    // abhängige Verbindungen mitzeichnen
    for (const el of app.els.values()) {
      if (el.type === 'connector' && ((el.from && el.from.id && dirty.has(el.from.id)) || (el.to && el.to.id && dirty.has(el.to.id)))) dirty.add(el.id);
    }
    // Das Link-Symbol nennt sein Ziel und zeigt, ob es noch da ist
    for (const el of app.els.values()) if (el.linkTo && dirty.has(el.linkTo)) dirty.add(el.id);
    // Vor den Flächen: Was ein- oder ausgeklappt wurde, ändert auch, worauf Text steht
    refreshFold();
    if (surfaces) trackSurfaces();
    trackJumps();
    const env = renderEnv();
    // Diagramme zeigen die Werte ihrer Tabelle
    for (const el of app.els.values()) if (el.type === 'chart' && dirty.has(el.sourceId)) dirty.add(el.id);
    for (const id of dirty) renderNode(id, env);
    dirty.clear();
    overlayDirty = true;
  }
  updateCulling();
  if (orderDirty) reorder();
  if (overlayDirty) {
    overlayDirty = false;
    renderOverlay();
  }
  app.emit('render');
}

// Große Boards: Was weit außerhalb der Ansicht liegt, zeichnet der Browser nicht mit. Die Knoten bleiben erhalten; Exporte und
// Minimap arbeiten ohnehin mit den Daten. Der Puffer von einer Bildschirmbreite hält das Verschieben ruhig, neu berechnet wird
// erst, wenn die Ansicht seinem Rand nahekommt oder sich der Zoom deutlich ändert.
const CULL_FROM = 300;
let cullBox = null, cullZoom = 1;

const inCullBox = (el) => {
  const b = bounds(el);
  return rectsIntersect(b, cullBox);
};

function updateCulling() {
  if (app.els.size < CULL_FROM) {
    if (cullBox) {
      cullBox = null;
      for (const g of nodes.values()) g.style.display = '';
    }
    return;
  }
  const v = visibleRect();
  // Etwas Abstand zum Rand: Elemente ragen über ihre Maße hinaus (Reaktionen, Kommentar-Pins)
  const near = { x: v.x - v.w / 4, y: v.y - v.h / 4, w: v.w * 1.5, h: v.h * 1.5 };
  const keep = cullBox && app.view.z > cullZoom * 0.7 && app.view.z < cullZoom * 1.4 && rectContains(cullBox, near);
  if (keep) return;
  cullBox = { x: v.x - v.w, y: v.y - v.h, w: v.w * 3, h: v.h * 3 };
  cullZoom = app.view.z;
  for (const [id, g] of nodes) {
    const el = app.els.get(id);
    if (el) g.style.display = inCullBox(el) ? '' : 'none';
  }
}

// Ein- und ausgeklappte Elemente neu zeichnen (die Knöpfe liegen in der Auswahlebene und folgen ohnehin)
function refreshFold() {
  const next = hiddenNow();
  for (const id of next.hidden) if (!fold.hidden.has(id)) dirty.add(id);
  for (const id of fold.hidden) if (!next.hidden.has(id)) dirty.add(id);
  fold = next;
  // Eingeklappt von anderen, durch Rückgängig oder mit eingefügt: Verborgenes bleibt nicht ausgewählt
  const gone = [...app.sel].filter((id) => next.hidden.has(id));
  if (gone.length) {
    gone.forEach((id) => app.sel.delete(id));
    selectionChanged();
  }
}

// Seite des Knopfs: dort, wo die Kinder liegen (in der Lage des ungedrehten Knotens)
function foldSide(el, kids) {
  const c = centerOfBox(el);
  let dx = 0, dy = 0;
  for (const id of kids) {
    const k = app.els.get(id);
    if (!k) continue;
    const kc = toLocal(el, centerOfBox(k));
    dx += kc.x - c.x;
    dy += kc.y - c.y;
  }
  if (Math.abs(dx) >= Math.abs(dy) * 0.5) return dx >= 0 ? 'right' : 'left';
  return dy >= 0 ? 'bottom' : 'top';
}

// Knopf zum Ein- und Ausklappen am Mindmap-Knoten. Er liegt in der Auswahlebene über den Linien, die an dieser Seite
// austreten, und erscheint nur auf dem Board (nicht im Export): eingeklappt immer mit Zahl, offen am gewählten Knoten.
// Auf dem Bildschirm gleich groß, beim Herauszoomen höchstens so hoch wie der Knoten.
function foldButton(el, z) {
  const kids = fold.kids.get(el.id);
  if (!kids || !kids.length || el.hidden || el.type === 'connector' || el.type === 'comment' || fold.hidden.has(el.id)) return '';
  const collapsed = el.collapsed === true;
  const n = fold.count.get(el.id) || 0;
  const side = foldSide(el, kids);
  const R = Math.max(2, Math.min(11 / z, el.h / 2, el.w / 2));
  const u = R / 11; // eine Bildschirmeinheit bei voller Größe
  const c = centerOfBox(el);
  const gap = R + 4 * u;
  const off = { right: [el.w / 2 + gap, 0], left: [-el.w / 2 - gap, 0], bottom: [0, el.h / 2 + gap], top: [0, -el.h / 2 - gap] }[side];
  const p = rotatePoint({ x: c.x + off[0], y: c.y + off[1] }, c, rotOf(el));
  const label = collapsed ? String(n) : '−';
  const w = Math.max(R * 2, (10 + label.length * 7) * u);
  const tip = collapsed ? (n === 1 ? T('1 verborgener Knoten – klicken zum Ausklappen') : T`${n} verborgene Knoten – klicken zum Ausklappen`) : T('Ast einklappen');
  return `<g class="mind-fold${collapsed ? ' folded' : ''}" data-fold="${escXml(el.id)}"><title>${escXml(tip)}</title>` +
    `<rect x="${p.x - w / 2}" y="${p.y - R}" width="${w}" height="${R * 2}" rx="${R}" fill="${collapsed ? '#4262ff' : '#ffffff'}" stroke="#4262ff" stroke-width="${1.5 * u}"/>` +
    `<text x="${p.x}" y="${p.y + 4 * u}" font-size="${(collapsed ? 11 : 14) * u}" font-weight="bold" font-family="Helvetica, Arial, sans-serif" text-anchor="middle" fill="${collapsed ? '#ffffff' : '#4262ff'}">${escXml(label)}</text></g>`;
}

function renderNode(id, env) {
  const el = app.els.get(id);
  let g = nodes.get(id);
  if (!el || fold.hidden.has(id)) {
    if (g) g.remove();
    nodes.delete(id);
    return;
  }
  if (el.type === 'comment' && el.resolved && app.settings.hideResolved) {
    if (g) g.remove();
    nodes.delete(id);
    return;
  }
  if (!g) {
    g = document.createElementNS(SVGNS, 'g');
    g.dataset.id = id;
    nodes.set(id, g);
    orderDirty = true;
  }
  let cls = 'el el-' + el.type;
  if (isLocked(el)) cls += ' locked';
  // Filter (Schlagwörter, Farbe, Person …): nicht passende Elemente werden abgeblendet
  if (app.filter && el.type !== 'frame' && el.type !== 'connector' && !app.filter(el)) cls += ' dimmed';
  if (app.discussFocus && app.discussFocus === id) cls += ' discuss-current';
  if (app.editing && app.editing.id === id && !app.editing.cell) cls += ' editing';
  g.setAttribute('class', cls);
  if (cullBox) g.style.display = inCullBox(el) ? '' : 'none';
  try {
    g.innerHTML = renderElement(el, env);
  } catch (e) {
    // Ein fehlerhaftes Element darf die Darstellung des übrigen Boards nicht blockieren
    console.error('Element konnte nicht dargestellt werden:', id, e);
    g.innerHTML = placeholder(el);
  }
}

function placeholder(el) {
  const { x, y, w, h } = ownBox(el);
  return `<rect x="${x}" y="${y}" width="${Math.max(0, w)}" height="${Math.max(0, h)}" fill="#f1f3f5" stroke="#868e96" stroke-dasharray="6 4"><title>${escXml(T('Dieses Element lässt sich nicht darstellen.'))}</title></rect>`;
}

function reorder() {
  orderDirty = false;
  const sorted = sortForRender([...app.els.values()]);
  for (const el of sorted) {
    const g = nodes.get(el.id);
    if (!g) continue;
    // Themengruppen liegen über Vorlagen-Flächen, aber unter den Beiträgen (siehe sortForRender)
    (el.type === 'frame' && el.kind !== 'topic' ? layerFrames : layerEls).appendChild(g);
  }
}

/* ================================================================== */
/* Änderungen, Historie, Synchronisation                               */
/* ================================================================== */

const undoStack = [];
const redoStack = [];
let tx = null;
let maxZ = 0;

export const nextZ = () => ++maxZ;

export function begin() {
  if (!tx) tx = { before: new Map(), deleted: new Set(), depth: 0 };
  tx.depth++;
}

export function commit() {
  if (!tx) return;
  if (--tx.depth > 0) return;
  // Ein Fehler beim Ordnen darf den Schritt nicht offen lassen, sonst ginge kein Rückgängig mehr
  try {
    autoMind(tx.before);
  } catch (e) {
    console.error('Mindmap konnte nicht geordnet werden:', e);
  }
  followAnchors(tx);
  const t = tx;
  tx = null;
  const after = new Map();
  let changed = false;
  for (const [id, b] of t.before) {
    const a = app.els.has(id) ? clone(app.els.get(id)) : null;
    // Während dieses Schritts von anderen gelöscht: Das war nicht der eigene Schritt
    if (!a && b && !t.deleted.has(id)) {
      t.before.delete(id);
      continue;
    }
    after.set(id, a);
    if (JSON.stringify(a) !== JSON.stringify(b)) changed = true;
  }
  if (changed) {
    if (!joinStep(t.before, after)) undoStack.push({ before: t.before, after, ...(t.structs ? { structs: t.structs } : {}), ...(t.orders ? { orders: t.orders } : {}) });
    if (undoStack.length > 300) undoStack.shift();
    redoStack.length = 0;
    app.emit('history');
  }
  scheduleSaveThumb();
}

// Gehaltene Pfeiltaste: Alle Wiederholungen sind zusammen ein Schritt, sonst verdrängten sie den ganzen Verlauf. Hat inzwischen jemand
// anderes etwas an den Elementen geändert, beginnt ein neuer Schritt: Rückgängig nähme sonst auch das zurück.
let joinTo = null;
function joinStep(before, after) {
  const last = undoStack.at(-1);
  if (!joinTo || last !== joinTo) return false;
  for (const [id, b] of before) if (last.after.has(id) && JSON.stringify(last.after.get(id)) !== JSON.stringify(b)) return false;
  for (const [id, b] of before) if (!last.before.has(id)) last.before.set(id, b);
  for (const [id, a] of after) last.after.set(id, a);
  return true;
}

export function act(fn) {
  begin();
  try {
    return fn();
  } finally {
    commit();
  }
}

function record(id) {
  if (tx && !tx.before.has(id)) tx.before.set(id, app.els.has(id) ? clone(app.els.get(id)) : null);
}

// Beiträge: Das ist nur die Bedienung, entscheiden tut der Server
export const ownNote = (el) => app.notesOpen && !!el && el.type === 'sticky' && app.mine.has(el.id) && !isLocked(el) && !el.hidden;
const mayWrite = (el) => !app.viewOnly || (app.notesOpen && el.type === 'sticky' && (!app.els.has(el.id) || app.mine.has(el.id)));

export function setEl(el, send = true) {
  // Verdeckte private Elemente anderer sind unveränderlich
  if (!mayWrite(el) || el.hidden || app.els.get(el.id)?.hidden) return;
  record(el.id);
  const prev = app.els.get(el.id);
  if (!prev) el = placeOnLayer(el);
  if (!prev && app.notesOpen) app.mine.add(el.id);
  app.els.set(el.id, el);
  // Selbst umgewandelt: Was noch unterwegs war, steckt schon in el
  const was = prev && prev.type !== el.type ? app.sync.texts.sent(prev) : undefined;
  if (was !== undefined) app.sync.texts.leave(el);
  if (!prev || renderOrder(prev, el)) orderDirty = true;
  if (el.z > maxZ) maxZ = el.z;
  markDirty(el.id);
  if (!prev && el.type === 'frame' && el.order != null) fillFrameOrder(el.id);
  if (send) app.sync.upsert(el, prev, was);
}

export function updateEl(id, patch) {
  const el = app.els.get(id);
  if (!el) return;
  setEl(autoHeight({ ...el, ...patch }));
}

/** Wie updateEl, aber geänderte Texte gehen als Eingabeschritte hinaus (setWithText). */
export function writeEl(id, patch) {
  const el = app.els.get(id);
  if (el) setWithText(autoHeight({ ...el, ...patch }));
}

/** Nach dem Abgleich eines Textes, den hier kein Editor mehr zeigt: Mit fremden Zeilen darin passt die eben gesetzte Höhe nicht mehr. */
export function refitText(id) {
  const el = app.els.get(id);
  // Nicht mitten in einem anderen Schritt: Die Höhe geriete in dessen Verlauf
  if (tx) return void setTimeout(() => refitText(id), 500);
  if (el?.type !== 'text' || app.editing?.id === id || app.viewOnly || isLocked(el)) return;
  const next = autoHeight(el);
  if (next !== el) setEl(next);
}

export function deleteEl(id) {
  if ((app.viewOnly && !ownNote(app.els.get(id))) || !app.els.has(id) || app.els.get(id).hidden) return;
  record(id);
  tx?.deleted.add(id);
  const prev = app.els.get(id);
  app.els.delete(id);
  app.sel.delete(id);
  markDirty(id);
  app.sync.remove(id, prev);
}

// Karte ohne Titel: Sie bleibt nur, wenn andere inzwischen etwas an ihr geändert oder an sie gehängt haben
const CARD_DETAILS = ['description', 'assignee', 'coAssignees', 'status', 'start', 'due', 'priority', 'points', 'key', 'tags', 'blockedBy'];

function newCardInUse(el, created) {
  const same = (k) => JSON.stringify(el[k] ?? '') === JSON.stringify(created[k] ?? '');
  const id = el.id;
  return ![...CARD_DETAILS, ...(app.session.cardFields || []).map((x) => x.id)].every(same) || [...app.els.values()].some((e) => (e.type === 'connector' && (e.from.id === id || e.to.id === id)) || (e.type === 'comment' && e.anchor?.id === id) || e.blockedBy?.includes(id));
}

// Löschen aus der Oberfläche: Gesperrtes bleibt stehen, wie bei Entf
export function deleteSelection() {
  const ids = [...app.sel].filter((id) => !isLocked(getEl(id)));
  if (ids.length < app.sel.size) toast(T('Gesperrte Elemente bleiben unverändert'));
  // Ein eingeklappter Ast verschwindet mit seinem Knoten, statt verwaist wieder aufzutauchen (Rückgängig holt alles zurück)
  const below = ids.flatMap((id) => foldedBelow(id)).filter((id) => !isLocked(getEl(id)));
  if (ids.length) deleteEls([...new Set([...ids, ...below])]);
}

export function deleteEls(ids) {
  act(() => {
    const set = new Set(ids);
    for (const el of app.els.values()) {
      if (el.type === 'connector' && ((el.from.id && set.has(el.from.id)) || (el.to.id && set.has(el.to.id)))) set.add(el.id);
      // Klebepunkte gehen mit dem, woran sie haften
      if (el.glue && el.anchor && set.has(el.anchor.id) && !isLocked(el)) set.add(el.id);
    }
    for (const id of set) deleteEl(id);
  });
  selectionChanged();
}

// Rückgängig bei Tabellen: nur die selbst geänderten Zellen, Formate und Eigenschaften zurücksetzen, und nur dort, wo noch der
// eigene Stand steht. Hat man selbst Zeilen oder Spalten geändert und andere haben inzwischen geschrieben, lässt sich das nicht
// sauber zurückrechnen: Dann lieber nichts tun, als fremde Inhalte zu löschen.
const BLOCKED = Symbol('blocked');

// stuck: Seit diesem Schritt haben sich Zeilen oder Spalten verschoben, ohne dass sich seine Zellen mitführen ließen (followSteps)
const cellLook = (st) => (st && Object.keys(st).length ? JSON.stringify(Object.entries(st).sort(([a], [b]) => (a < b ? -1 : 1))) : '');
function sameLooks(a, b) {
  const { rows, cols } = TableOps.size(a);
  for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) if (cellLook(a.styles?.[r]?.[c]) !== cellLook(b.styles?.[r]?.[c])) return false;
  return true;
}

function tableUndoPatch(target, other, cur, stuck = false) {
  if (!other || !cur || cur.type !== 'table' || target.type !== 'table' || other.type !== 'table') return null;
  if (target.rows !== other.rows || target.cols !== other.cols) {
    const untouched = JSON.stringify(cur.cells) === JSON.stringify(other.cells) && JSON.stringify(cur.colDefs) === JSON.stringify(other.colDefs) && cur.rows === other.rows && cur.cols === other.cols && sameLooks(cur, other);
    return untouched ? null : BLOCKED;
  }
  const p = { cells: [], styles: [], props: {} };
  const { rows, cols } = TableOps.size(target), now = TableOps.size(cur);
  const here = (r, c) => r < now.rows && c < now.cols;
  // Ohne gemeinsame Zählung träfe der Schritt fremde Zellen
  const moved = stuck || now.rows !== rows || now.cols !== cols;
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const tv = target.cells?.[r]?.[c] ?? '', ov = other.cells?.[r]?.[c] ?? '';
      if (moved && (tv !== ov || cellLook(target.styles?.[r]?.[c]) !== cellLook(other.styles?.[r]?.[c]))) return BLOCKED;
      if (tv !== ov && here(r, c)) {
        const cv = cur.cells?.[r]?.[c] ?? '';
        // Hat jemand weitergeschrieben, nimmt Rückgängig nur die eigene Eingabe heraus. Formeln bleiben: Halbe sind nichts wert.
        if (cv === ov) p.cells.push([r, c, tv]);
        else if (cv !== tv && ![tv, ov, cv].some((v) => v.startsWith('='))) p.cells.push([r, c, TextOps.merge3(ov, tv, cv)]);
      }
      const ts = target.styles?.[r]?.[c] || null, os = other.styles?.[r]?.[c] || null;
      if (JSON.stringify(ts) === JSON.stringify(os) || !here(r, c)) continue;
      // Nur das Format geändert: Hat jemand die Zelle inzwischen verbunden oder getrennt, bleibt es dabei
      const cs = cur.styles?.[r]?.[c] || {};
      p.styles.push([r, c, ts?.rs === os?.rs && ts?.cs === os?.cs ? TableOps.withSpan(ts, cs.rs, cs.cs) : ts]);
    }
  }
  // Käme eine Verbindung zurück, verdeckte sie, was andere inzwischen in die frei gewordenen Zellen geschrieben haben
  if (p.styles.some(([, , st]) => st?.rs > 1 || st?.cs > 1)) {
    const next = TableOps.applyPatch(cur, p), before = new Set(TableOps.merges(cur).map(String));
    for (const m of TableOps.merges(next)) {
      if (before.has(String(m))) continue;
      for (let r = m[0]; r <= m[2]; r++) for (let c = m[1]; c <= m[3]; c++) {
        const text = next.cells?.[r]?.[c] ?? '';
        if ((r !== m[0] || c !== m[1]) && text !== '' && text !== (target.cells?.[r]?.[c] ?? '')) return BLOCKED;
      }
    }
  }
  // Feldtypen: nur die Spalten, die dieser Schritt geändert hat und die niemand inzwischen anders eingerichtet hat
  const defOf = (e, c) => JSON.stringify(e.colDefs?.[c] || null);
  // Hat jemand Spalten eingefügt oder gelöscht, zählt die Spalte mit derselben Überschrift und demselben Typ, sofern es genau eine gibt.
  const headOf = (e, c) => String(e.cells?.[0]?.[c] ?? '');
  const columnNow = (c) => {
    if (now.cols === cols) return defOf(cur, c) === defOf(other, c) ? c : -1;
    const same = (e) => Array.from({ length: TableOps.size(e).cols }, (_, i) => i).filter((i) => headOf(e, i) === headOf(other, c) && defOf(e, i) === defOf(other, c));
    const hits = same(cur);
    return hits.length === 1 && same(other).length === 1 ? hits[0] : -1;
  };
  p.defs = [];
  for (let c = 0; c < cols; c++) {
    const at = defOf(target, c) !== defOf(other, c) ? columnNow(c) : -1;
    if (at >= 0) p.defs.push([at, target.colDefs?.[c] || null]);
  }
  for (const k of TableOps.PROPS) {
    if (['rowH', 'colW', 'h', 'w'].includes(k) && (cur.rows !== target.rows || cur.cols !== target.cols)) continue;
    if (JSON.stringify(target[k]) !== JSON.stringify(other[k])) p.props[k] = target[k] === undefined ? null : target[k];
  }
  return p;
}

/* Zeilen und Spalten, die andere einfügen oder löschen, verschieben auch die Zellen in den eigenen Schritten: Beide Stände jedes Schrittes gehen mit,
   vom heutigen Stand aus rückwärts. op ist der Umbau, wie er hier lautet (structBeside): Eigene, die noch unterwegs sind, zählen darin schon mit.
   Hinter einem eigenen Umbau gilt eine andere Zählung, dort ist Schluss: Solche Schritte lassen die Zellen in Ruhe. */
// So viele Zellen rechnet der Browser je Umbau höchstens um, sonst stünde er spürbar
const FOLLOW_CELLS = 2e6;
const otherSize = (a, b) => a.rows !== b.rows || a.cols !== b.cols;
const holdTable = (step, id) => (step.stuck = step.stuck || new Set()).add(id);

// until: nur, was nach diesem eigenen Schritt kam. Liefert den Umbau, wie er gleich nach ihm lautet; null: Das ist offen
function followSteps(op, until = null) {
  let work = 0, there = op;
  for (const stack of [undoStack, redoStack]) {
    let held = false, x = op;
    // Dem heutigen Stand näher ist beim Zurücknehmen der spätere, beim Wiederholen der frühere
    const sides = stack === undoStack ? ['after', 'before'] : ['before', 'after'];
    for (let i = stack.length - 1; i >= 0 && stack[i] !== until; i--) {
      const step = stack[i], [near, far] = sides.map((k) => step[k].get(op.id));
      if (near?.type !== 'table' || far?.type !== 'table') continue;
      held ||= step.stuck?.has(op.id) || otherSize(near, far) || (work += 2 * near.rows * near.cols) > FOLLOW_CELLS;
      // Hinter einer eigenen Umordnung lautet der Umbau anders, und sie selbst nach ihm auch
      const order = held ? null : step.orders?.get(op.id), turned = order && passOrder(order, x, stack === undoStack);
      const y = turned ? turned.op : x;
      const next = held ? [] : [TableOps.applyStruct(near, x), TableOps.applyStruct(far, y)];
      held ||= !next[0] || !next[1];
      if (held) holdTable(step, op.id);
      else {
        sides.forEach((k, n) => step[k].set(op.id, next[n]));
        if (turned) step.orders.set(op.id, { ...turned.order, opId: order.opId });
        x = y;
      }
    }
    if (stack === undoStack) there = held ? null : x;
  }
  return there;
}

// Eigene Umordnung und fremder Umbau op aneinander vorbei. back: op gilt für den Stand nach ihr, sonst für den davor
function passOrder(order, op, back) {
  const turn = (l) => TableOps.inverse(l)[0] || { axis: 0, at: 0, order: [] };
  const [own, other] = TableOps.cross(back ? turn(order) : order, TableOps.lines(op));
  return { order: back ? turn(own) : own, op: { op: 'tstruct', id: op.id, size: op.size, ...TableOps.asOne(other) } };
}

function dropFrom(step, id) {
  for (const m of [step.before, step.after, step.orders]) m?.delete(id);
  if (!step.before.size) undoStack.splice(undoStack.indexOf(step), 1);
  app.emit('history');
}

// Der Server hat eine eigene Umordnung abgelehnt: Ihr Schritt entfällt, was danach kam, zählt ohne sie
function dropOrder(id, structs, opIds) {
  const mine = undoStack.filter((s) => opIds.includes(s.orders?.get(id)?.opId));
  // Zeilen und Spalten: Fehlt nur der letzte Umbau, erkennt ihn dropUndone am Stand. Mehrere können sich in der Größe aufheben.
  if (!mine.length && opIds.length === 1 && !structs.some((st) => st.action === 'orderRows')) return;
  if (mine.length === 1 && opIds.length === 1 && structs.length === 1) {
    const there = followSteps({ op: 'tstruct', id, ...structs[0] }, mine[0]), same = (l) => JSON.stringify([l?.at, l?.order]);
    // Hebt das Zurücknehmen sie nicht genau auf, war in ihr eine fremde Umordnung aufgegangen: Die Schritte davor wissen nichts von ihr
    if (!there || same(there) !== same(TableOps.inverse(mine[0].orders.get(id))[0])) holdSteps(id, [undoStack.slice(0, undoStack.indexOf(mine[0]))]);
  } else holdSteps(id);
  mine.forEach((s) => dropFrom(s, id));
}

function holdSteps(id, stacks = [undoStack, redoStack]) {
  for (const stack of stacks) for (const step of stack) if (step.before.get(id)?.type === 'table' && step.after.get(id)?.type === 'table') holdTable(step, id);
}

// Der letzte eigene Umbau ist wieder fort, weil der Server ihn abgelehnt oder jemand ihn zurückgenommen hat: Er entfällt, die Schritte davor zählen richtig
function dropUndone(el) {
  const i = undoStack.findLastIndex((s) => s.before.get(el.id)?.type === 'table' && s.after.get(el.id)?.type === 'table');
  const step = undoStack[i], a = step?.before.get(el.id);
  if (!a || !otherSize(a, step.after.get(el.id)) || otherSize(a, el) || JSON.stringify(a.cells) !== JSON.stringify(el.cells)) return false;
  dropFrom(step, el.id);
  return true;
}

/** Nach dem Wiederverbinden: Wie sich eine Tabelle inzwischen verschoben hat, weiß hier niemand. before: Elemente vorher */
export function checkSteps(before) {
  for (const [id, t] of before) {
    const cur = t.type === 'table' && app.els.get(id);
    if (cur && (otherSize(t, cur) || JSON.stringify(t.cells) !== JSON.stringify(cur.cells))) holdSteps(id);
  }
}

// Nur die Felder zurücksetzen, die dieser Schritt geändert hat. Was andere inzwischen an anderen Feldern gemacht haben, bleibt.
const TextOps = globalThis.TextOps;
const TEXT_KEYS = ['text', 'title', 'label', 'description'];
const LIST_KEYS = ['tags', 'blockedBy', 'coAssignees'];

// Listen: nur die eigenen Einträge zurücknehmen. undefined: Es bleibt keiner
function withOwnEntries(target, other, cur) {
  const key = (v) => JSON.stringify(v), has = (list, v) => list.some((x) => key(x) === key(v));
  const [t, o, c] = [target, other, cur].map((l) => l || []);
  if (key(o) === key(c)) return target && clone(target);
  const out = c.filter((v) => has(t, v) || !has(o, v));
  for (const v of t) if (!has(o, v) && !has(out, v)) out.push(clone(v));
  return out.length ? out : undefined;
}

function withOwnChanges(target, other, cur) {
  const out = { ...cur };
  // Formatierte Wörter: Text und Bereiche gehören zusammen
  const rich = [target, other, cur].some((e) => e.runs) && [target.text ?? '', other.text ?? '', cur.text ?? ''].every((v) => typeof v === 'string');
  if (rich) {
    const state = (e) => ({ text: e.text ?? '', runs: e.runs || [] });
    const next = TextRuns.advance(state(cur), TextRuns.revert(state(other), state(target), state(cur)));
    withRuns(Object.assign(out, { text: next.text }), 'text', next.runs);
  }
  for (const k of new Set([...Object.keys(target), ...Object.keys(other)])) {
    if (rich && (k === 'text' || k === 'runs')) continue;
    if (k === 'priv' || k === 'privName' || JSON.stringify(target[k]) === JSON.stringify(other[k])) continue;
    // Ein interaktiver Sticker, den während dieses Schrittes jemand weiterschaltete: Das war nicht der eigene Schritt
    if (k === 'flipped' && target.back === other.back) continue;
    if (k === 'char' && target.states && JSON.stringify(target.states) === JSON.stringify(other.states)) continue;
    // Texte: Nur die eigene Änderung zurücknehmen, was andere dazugeschrieben haben, bleibt
    if (TEXT_KEYS.includes(k) && [target[k] ?? '', other[k], cur[k]].every((v) => typeof v === 'string')) out[k] = TextOps.merge3(other[k], target[k] ?? '', cur[k]);
    else if (LIST_KEYS.includes(k) && [target[k], other[k], cur[k]].every((v) => v === undefined || Array.isArray(v))) {
      out[k] = withOwnEntries(target[k], other[k], cur[k]);
      if (out[k] === undefined) delete out[k];
    } else if (k in target) out[k] = clone(target[k]);
    else delete out[k];
  }
  if (target.type === other.type) return out;
  // Andere Elementart: Felder, die sie nicht kennt, entfallen ganz, statt leer stehen zu bleiben
  for (const k of Object.keys(other)) if (!(k in target) && k !== 'priv' && k !== 'privName') delete out[k];
  if (!fitsText(target, { field: 'text' })) delete out.runs;
  // Text, Frame-Name sowie Titel und Beschreibung einer Karte sind derselbe Inhalt: Was andere inzwischen im einen geschrieben haben, kommt
  // in den anderen mit
  const [mine, was, now] = [target, other, cur].map(wholeText);
  if ([mine, was, now].every((v) => typeof v === 'string') && now !== was) {
    // Ein Frame ohne Text bekam einen freien Namen: Der gehört nicht in den Text
    const next = (target.type === 'frame' ? was : mine).trim() ? TextOps.merge3(was, mine, now) : now;
    if (target.type === 'frame') out.title = frameTitle(next) || target.title;
    else if (target.type === 'card') Object.assign(out, cardParts(next, globalThis.ElementLimits.MAX.title));
    else if (typeof target.text === 'string') withRuns(Object.assign(out, { text: next }), 'text', TextRuns.map(target.runs || [], TextOps.diff(target.text, next), target.text));
  }
  return out;
}

// Linien, die ein Schritt zurückbringen sollte, denen dabei aber ein Ende fehlte. Fehlen sie, dann nicht, weil jemand sie gelöscht hat.
const skippedLines = new Set();

// Inzwischen von anderen gesperrt: Wie beim Löschen und Bearbeiten bleibt es, wie es ist. Eigenes Sperren lässt sich zurücknehmen.
const lockedSince = (cur, own) => !!cur?.locked && !!own && !own.locked;

// Nur Text in wenigen Zellen: Er geht wie Getipptes hinaus. Formeln und Verbundenes nur im Ganzen, bei sehr vielen Zellen dauerte es einzeln zu lang.
const MAX_TYPED_CELLS = 100;
const onlyTyped = (t, p) => p.cells.length <= MAX_TYPED_CELLS && !p.styles.length && !p.defs.length && !Object.keys(p.props).length
  && p.cells.every(([r, c, text]) => cellValid(t, [r, c]) && text.length <= maxOf({ cell: [r, c] }) && ![text, t.cells[r][c] ?? ''].some((v) => v.startsWith('='))
    && app.sync.textSettled({ id: t.id, field: 'text', cell: [r, c] }));

// Eigene Umordnung zurücknehmen oder wiederholen, wieder als Umbau: Was andere inzwischen geschrieben haben, bleibt. false: Das geht nicht mehr
function stepOrder(cur, other, order, back) {
  const line = back ? TableOps.inverse(order)[0] : order, st = line?.order.length ? TableOps.asOne(line) : null;
  if (!st || otherSize(cur, other) || TableOps.orderBlocked(cur, st)) return false;
  const opId = uid(), next = tableStruct(cur, st, opId);
  if (!next || getEl(cur.id) !== next) return false;
  order.opId = opId;
  return true;
}

// step: der Schritt dazu, rest: der Stapel, aus dem er kommt
function applySnapshot(map, opposite, step = null, rest = []) {
  const removed = new Set();
  const kept = new Set();
  let blocked = false, gone = 0, locked = false;
  const attached = (e) => !e?.id || app.els.has(e.id);
  // Verbinder zuletzt: Dann steht fest, welche ihrer Enden es wieder gibt
  const line = ([, el]) => el?.type === 'connector';
  for (const [id, el] of [...map].sort((a, b) => line(a) - line(b))) {
    const cur = app.els.get(id), other = opposite.get(id);
    // Zwischendurch fort und nicht vorgemerkt (noteCurrent): Der Schritt hat damit nichts mehr zu tun, auch wenn es wieder da ist
    if (!el && !other) continue;
    // In diesem Schritt nur geändert und inzwischen von anderen gelöscht: Es bleibt gelöscht. Selbst Gelöschtes hat kein other und kommt zurück,
    // ein Verbinder aber nur, wenn es seine Enden noch gibt.
    if (el && !cur && (other || (line([id, el]) && !(attached(el.from) && attached(el.to))))) {
      if (el.type !== 'comment') gone++;
      if (!other) skippedLines.add(id);
      continue;
    }
    if (el) skippedLines.delete(id);
    // Schon wieder da: Jemand hat es zurückgeholt und womöglich weitergeschrieben
    if (el && cur && !other) continue;
    if (lockedSince(cur, other)) {
      locked = true;
      kept.add(id);
      continue;
    }
    const order = cur?.type === 'table' && step?.orders?.get(id);
    if (order && !step.stuck?.has(id) && !step.stands?.has(id) && stepOrder(cur, other, order, map === step.before)) continue;
    const tp = order ? BLOCKED : el && tableUndoPatch(el, other, cur, step?.stuck?.has(id));
    // In der Gegenrichtung steht der Umbau, der vorhin stehen blieb, schon da: nichts zu tun, die Schritte dahinter zählen richtig
    const stood = step?.stands?.delete(id);
    if (tp === BLOCKED && stood) {
      kept.add(id);
      continue;
    }
    if (tp === BLOCKED) {
      blocked = true;
      kept.add(id);
      // Der eigene Umbau bleibt stehen: Frühere Schritte zählen Zeilen und Spalten noch ohne ihn
      if (otherSize(el, other) || order) {
        // Hat jemand danach dieselben Zeilen geordnet, blieb von der eigenen Umordnung nichts übrig (passOrder)
        if (!order || step.stuck?.has(id) || order.order.length) holdSteps(id, [rest]);
        if (step) (step.stands = step.stands || new Set()).add(id);
      }
      continue;
    }
    if (tp) {
      if (onlyTyped(cur, tp)) for (const [r, c, text] of tp.cells) stepText(id, { cell: [r, c] }, (now) => TextOps.diff(now, text));
      else {
        tablePatch(cur, tp);
        // Nur Zellen, deren Text hier im Ganzen hinausgeht: In anderen kann ein eben zurückgenommener Schritt noch unterwegs sein
        app.sync.texts.forgetClosed(id, (t) => t.cell && tp.cells.some(([r, c]) => r === t.cell[0] && c === t.cell[1]));
      }
      continue;
    }
    if (el) {
      if (cur && other) {
        let next = withOwnChanges(el, other, cur);
        // Mit fremden Zeilen darin passt die alte Höhe nicht
        if (next.text !== el.text) next = autoHeight(next);
        // Hing die Linie vorher an etwas, das es nicht mehr gibt, bleibt sie, wo sie ist: Sonst wäre sie unsichtbar
        if (line([id, next])) for (const end of ['from', 'to']) if (!attached(next[end])) next[end] = cur[end];
        if (tableWhole(cur, next, step?.structs)) continue;
        setWithText(next);
        if (next.type === 'table') app.sync.texts.forgetClosed(id); // Die ganze Tabelle geht hinaus
        continue;
      }
      // Das Privat-Kennzeichen bestimmt der Server
      const n = clone(el);
      delete n.priv;
      delete n.privName;
      app.sync.texts.forgetClosed(id);
      setEl(n);
    } else {
      app.sync.texts.forgetClosed(id);
      deleteEl(id);
      removed.add(id);
    }
  }
  const notes = [
    blocked && T('Die Tabelle wurde inzwischen von anderen geändert: Sie bleibt, wie sie ist, damit nichts verloren geht.'),
    locked && T('Gesperrte Elemente bleiben unverändert'),
    gone && (gone === 1 ? T('1 Element gibt es nicht mehr: Jemand hat es inzwischen gelöscht oder verborgen.') : T`${gone} Elemente gibt es nicht mehr: Jemand hat sie inzwischen gelöscht oder verborgen.`),
  ].filter(Boolean);
  if (notes.length) toast(notes.join(' '), 5000);
  // Verbindungen und Klebepunkte, die inzwischen an gelöschte Elemente kamen, ebenfalls entfernen. Die Gegenrichtung bringt sie wieder.
  if (removed.size) {
    for (const el of [...app.els.values()]) {
      if ((el.type === 'connector' && ((el.from?.id && removed.has(el.from.id)) || (el.to?.id && removed.has(el.to.id)))) || (el.glue && el.anchor && removed.has(el.anchor.id) && !isLocked(el))) {
        opposite.set(el.id, clone(el));
        map.set(el.id, null);
        deleteEl(el.id);
      }
    }
  }
  // Auch Kommentare, die erst nach diesem Schritt angehängt wurden, gehen mit
  followAnchors({ before: opposite }, kept);
  for (const id of [...app.sel]) if (!app.els.has(id)) app.sel.delete(id);
  selectionChanged();
  scheduleSaveThumb();
}

// Rückgängig und Wiederholen: nicht unter einer Sperre und nicht mitten in einer Geste
function maySteps() {
  if (app.viewOnly && !app.notesOpen) {
    if (!app.baseViewOnly || app.contributor) toast(T('Das Bearbeiten ist gerade gesperrt'));
    return false;
  }
  if (app.editing) finishEdit();
  return !drag && !tx;
}

// Was from entfernt, merkt sich die Gegenrichtung im heutigen Stand, mit den Änderungen anderer. Haben andere es inzwischen gelöscht, bringt sie
// es nicht zurück. Übersprungene Linien fehlen nur, weil ihnen ein Ende fehlte: Ihr Stand bleibt.
function noteCurrent(from, back) {
  for (const [id, v] of from) {
    if (v || !back.get(id) || lockedSince(app.els.get(id), back.get(id))) continue;
    if (app.els.has(id)) back.set(id, clone(app.els.get(id)));
    else if (!skippedLines.has(id)) back.set(id, null);
  }
}

export function undo() {
  if (maySteps()) takeBack(undoStack.at(-1));
}

// step: Eintrag aus undoStack, nicht unbedingt der letzte (Knopf in einer Meldung). Schon Zurückgenommenes bleibt, wie es ist.
function takeBack(step) {
  const at = undoStack.indexOf(step);
  if (at < 0) return;
  undoStack.splice(at, 1);
  noteCurrent(step.before, step.after);
  applySnapshot(step.before, step.after, step, undoStack);
  autoMind(step.after);
  redoStack.push(step);
  clampCells();
  app.emit('history');
}

export function redo() {
  if (!maySteps()) return;
  const e = redoStack.pop();
  if (!e) return;
  noteCurrent(e.after, e.before);
  applySnapshot(e.after, e.before, e, redoStack);
  autoMind(e.before);
  undoStack.push(e);
  clampCells();
  app.emit('history');
}

export const canUndo = () => undoStack.length > 0;
export const canRedo = () => redoStack.length > 0;

// Was andere während einer eigenen, noch offenen Geste ändern, gehört nicht zu ihr: Sonst nähme Rückgängig es mit zurück.
// Eigene offene Änderungen stecken in beiden Ständen, hier unterscheidet sich also nur Fremdes.
function absorbForeign(prev, next) {
  const before = tx?.before.get(next.id);
  if (!before || !prev) return;
  for (const k of new Set([...Object.keys(prev), ...Object.keys(next)])) {
    if (JSON.stringify(prev[k]) === JSON.stringify(next[k])) continue;
    const same = k === 'cells' && prev.rows === next.rows && prev.cols === next.cols && before.rows === next.rows && before.cols === next.cols;
    if (same) next.cells.forEach((row, r) => row.forEach((v, c) => {
      if (v !== prev.cells?.[r]?.[c] && before.cells?.[r]) before.cells[r][c] = v;
    }));
    else if (k in next) before[k] = clone(next[k]);
    else delete before[k];
  }
}

// bare: Zwischenstand beim Wiederverbinden. Eigene Eingaben zählen ihre Zellen schon nach dem letzten offenen Umbau, hier träfen sie falsche Zeilen
export function applyRemoteOp(op) {
  if (op.op === 'upsert') {
    const texts = op.bare ? null : app.sync?.texts, typed = texts?.leave(op.el);
    // Eigene Eingaben, die noch unterwegs sind, gehören zum angezeigten Text
    op = { ...op, el: texts ? texts.overlay(op.el) : op.el };
    if (op.el.type === 'code') op = { ...op, el: autoHeight(op.el) };
    const prev = app.els.get(op.el.id);
    absorbForeign(prev, op.el);
    // Als ganzer Stand gekommen, etwa weil jemand etwas rückgängig machte: Welche Zeilen oder Spalten es waren, steht nicht dabei
    if (!op.followed && prev?.type === 'table' && op.el.type === 'table' && otherSize(prev, op.el)) holdSteps(op.el.id, dropUndone(op.el) ? [redoStack] : undefined);
    app.els.set(op.el.id, op.el);
    if (typed && prev && prev.type !== op.el.type) setTimeout(() => moveTyped(op.el.id, typed));
    if (!prev || renderOrder(prev, op.el)) orderDirty = true;
    if (op.el.z > maxZ) maxZ = op.el.z;
    markDirty(op.el.id);
    const ed = app.editing;
    if (ed && ed.id === op.el.id) {
      // Eine bisher leere Notiz hat jemand im privaten Modus zuerst beschrieben: Sie gehört jetzt dieser Person
      if (op.el.hidden) closeLostEdit(T('Diese Notiz hat gerade jemand anderes privat beschrieben'));
      else if (!fitsText(op.el, ed)) abortEdit();
      else if (ed.cell && isCovered(op.el, ...ed.cell)) {
        // Jemand hat die Zelle in einen Bereich aufgenommen: Weiter Getipptes wäre nicht zu sehen
        finishEdit();
        pauseKeys();
        toast(T('Diese Zelle hat gerade jemand mit anderen verbunden'), 5000);
      } else requestAnimationFrame(layoutEditor);
    }
  } else if (op.op === 'delete') {
    if (app.els.delete(op.id)) skippedLines.delete(op.id);
    if (app.sel.delete(op.id)) selectionChanged();
    markDirty(op.id);
    if (app.editing && app.editing.id === op.id) closeLostEdit();
  }
}

/** Jemand hat das Element umgewandelt, während hier darin geschrieben wurde: Die Eingabe zieht in das neue Textfeld um. */
export function moveTyped(id, { field, value, server }) {
  const el = getEl(id);
  if (!el) return;
  pauseKeys();
  const card = el.type === 'card' && field === 'text';
  const to = el.type === 'frame' || card ? 'title' : ['title', 'description'].includes(field) && fitsText(el, { field: 'text' }) ? 'text' : null;
  if (!to || !mayWrite(el) || isLocked(el)) {
    if (typedInto(server, value).length > KEEP_MIN) offerLost(value, 'refused');
    return toast(T('Jemand hat dieses Element gerade umgewandelt. Deine letzte Eingabe fehlt darin möglicherweise.'), 5000);
  }
  if (card) {
    // Was der Server schon kannte, hat er beim Umwandeln selbst in die Karte übernommen. Den Rest führt er mit dem zusammen, was jetzt darin steht.
    if (value !== server) app.sync.op({ op: 'cardText', id, from: server, to: value, opId: uid() });
    return toast(T('Jemand hat dieses Element gerade in eine Karte umgewandelt. Deine Eingabe steht jetzt darin.'), 5000);
  }
  // Nur die offene Eingabe kommt dazu: Was der Server schon kannte, hat er beim Umwandeln selbst übernommen, und den Namen eines Frames kann inzwischen
  // jemand geändert haben.
  // In eine leere Beschreibung geschrieben: Sie beginnt im Text eine neue Zeile
  const below = field === 'description' && !server && value && el.text ? `${el.text}\n${value}` : null;
  const full = to === 'title' ? TextOps.typedTitle(server, value, el.title, Infinity) : below ?? TextOps.merge3(server, value, el.text ?? ''), next = to === 'title' ? frameTitle(full) : full;
  // Steht alles schon da, bleibt auch ein Name, der länger ist als aus Text entstandene
  const changed = full !== (el[to] ?? '');
  if (next && changed && next !== el[to]) act(() => writeEl(id, { [to]: next }));
  if (next.length < full.length && changed) return typedInto(server, value).length > KEEP_MIN ? offerLost(value) : tellMax(TextOps.FRAME_TITLE);
  toast(to === 'title' ? T('Jemand hat dieses Element gerade in einen Frame umgewandelt. Dein Text ist jetzt sein Name.') : T('Jemand hat dieses Element gerade umgewandelt. Deine Eingabe steht jetzt im Text.'), 5000);
}

export function closeLostEdit(why = T('Dieses Element ist nicht mehr verfügbar: Jemand hat es gelöscht oder verborgen')) {
  const { dirty, plain } = app.editing, text = editor.value;
  abortEdit();
  if (!dirty) return;
  // Weiter Getipptes darf nicht als Kürzel Werkzeuge umschalten
  pauseKeys();
  toast(why, 5000);
  // Mit dem Element ist auch der übrige Text fort: den ganzen anbieten. Gespeichert ist er womöglich, etwa in einem verborgenen Bereich.
  if (typedInto(plain, text).length > KEEP_MIN) offerLost(text, 'gone');
}

const typedInto = (from, to) => TextOps.diff(from, to).map((o) => o.i || '').join('');

// Neuer Kommentar: zunächst nur ein lokaler Platzhalter; angelegt wird er erst mit dem ersten Beitrag (Server)
/* ---------------- Kommentare hängen am Element ---------------- */

// Lage als Anteil der Größe: So bleibt der Kommentar auch nach dem Skalieren an derselben Stelle
const anchorable = (el) => !!el && !el.hidden && !el.priv && !el.anon && Number.isFinite(el.w) && Number.isFinite(el.h) && el.w > 0 && el.h > 0 && !el.glue && !['comment', 'connector', 'frame', 'pen'].includes(el.type);
// Kommentare zeigen mit der Spitze auf die Stelle, Klebepunkte liegen mit der Mitte darauf
const spotOf = (c) => (c.type === 'comment' ? { x: c.x, y: c.y } : centerOfBox(c));
const putAt = (c, p) => (c.type === 'comment' ? p : { x: p.x - c.w / 2, y: p.y - c.h / 2 });
// Gedrehte Elemente: Die Lage gilt in der ungedrehten Form, der Kommentar dreht sich mit
const makeAnchor = (p, t) => {
  const q = toLocal(t, p);
  return { id: t.id, rx: Math.round(((q.x - t.x) / t.w) * 1e4) / 1e4, ry: Math.round(((q.y - t.y) / t.h) * 1e4) / 1e4 };
};
const anchoredAt = (c, t) => {
  const p = rotatePoint({ x: t.x + c.anchor.rx * t.w, y: t.y + c.anchor.ry * t.h }, centerOfBox(t), rotOf(t));
  return { x: Math.round(p.x), y: Math.round(p.y) };
};

function anchorAt(p) {
  let best = null;
  for (const el of app.els.values()) {
    if (anchorable(el) && !fold.hidden.has(el.id) && containsPoint(el, p) && (!best || (el.z || 0) >= (best.z || 0))) best = el;
  }
  return best;
}

// Beim Abschluss jeder Änderung, damit es für alle Wege gilt: Ziehen, Pfeiltasten, Ausrichten, Größe, Layouts
function followAnchors(t, extra = []) {
  const moved = new Set(extra);
  for (const [id, b] of t.before) {
    const a = app.els.get(id);
    if (a && b && (a.x !== b.x || a.y !== b.y || a.w !== b.w || a.h !== b.h || rotOf(a) !== rotOf(b))) moved.add(id);
  }
  if (!moved.size) return;
  for (const c of [...app.els.values()]) {
    if (!rides(c) || c.draft || !moved.has(c.anchor.id) || isLocked(c)) continue;
    const target = app.els.get(c.anchor.id);
    if (!target) continue;
    const p = putAt(c, anchoredAt(c, target));
    const step = c.glue ? 1 : 0.001; // die Mitte eines Punkts liegt selten auf ganzen Pixeln
    if (Math.abs(p.x - c.x) >= step || Math.abs(p.y - c.y) >= step) setEl({ ...c, ...p });
  }
}

// Was beim Ziehen mitwandert: Unterknoten einer Mindmap und Kommentare an bewegten Elementen
function followersOf(ids) {
  const moving = new Set(ids);
  const kids = new Map();
  for (const c of app.els.values()) {
    if (c.type === 'connector' && c.mind && c.from.id && c.to.id) kids.set(c.from.id, [...(kids.get(c.from.id) || []), c.to.id]);
  }
  const out = new Set();
  const stack = [...ids];
  while (stack.length) {
    for (const k of kids.get(stack.pop()) || []) {
      const el = getEl(k);
      if (moving.has(k) || !el || isLocked(el)) continue;
      moving.add(k);
      out.add(k);
      stack.push(k);
    }
  }
  for (const c of app.els.values()) {
    if (rides(c) && !c.draft && moving.has(c.anchor.id) && !moving.has(c.id) && !isLocked(c)) out.add(c.id);
  }
  return out;
}

// Ein selbst verschobener Kommentar hängt danach am Element unter ihm, oder an keinem mehr
function reanchorMoved(origs) {
  const moved = new Set(origs.map((o) => o.id));
  for (const o of origs) {
    const c = getEl(o.id);
    // Nur selbst gewählte Kommentare: Was ein Frame mitnimmt, wurde nicht umgehängt
    if (!c || (c.type !== 'comment' && !c.glue) || c.draft || !app.sel.has(c.id) || (c.anchor && moved.has(c.anchor.id))) continue;
    const t = anchorAt(spotOf(c));
    if (t) setEl({ ...c, anchor: makeAnchor(spotOf(c), t) });
    else if (c.anchor) {
      const { anchor, ...rest } = c;
      setEl(rest);
    }
  }
}

/** Klebepunkt an der Stelle w. Liegt dort ein Element, haftet er daran. */
export function newDot(w) {
  const t = anchorAt(w);
  return makeElement('emoji', w.x, w.y, { char: app.toolOpts.dot, x: w.x - DOT / 2, y: w.y - DOT / 2, w: DOT, h: DOT, glue: true, ...(t ? { anchor: makeAnchor(w, t) } : {}) });
}
const DOT = 30;

export function newComment(w, targetId = null) {
  const target = targetId ? getEl(targetId) : anchorAt(w);
  const el = { ...makeElement('comment', w.x, w.y, anchorable(target) ? { anchor: makeAnchor(w, target) } : {}), draft: true };
  applyRemoteOp({ op: 'upsert', el });
  setTool('select');
  app.emit('openComment', el.id, true);
}

/* ---------------- Tabellen: zellgenaue Änderungen (siehe table-ops.js) ---------------- */

const TableOps = globalThis.TableOps;

// Lokal anwenden (mit Rückgängig) und als Zellen-Patch senden
export function tablePatch(t, p) {
  const n = TableOps.applyPatch(t, p);
  setEl(n, false);
  // sb: bis hierher kennt dieser Browser die Tabellenstruktur; Neueres rechnet der Server um
  if (!app.viewOnly) app.sync.op({ op: 'tpatch', id: t.id, ...p, opId: uid(), prev: t, sb: app.sync.tableSeq(t.id) });
  return n;
}

// Zeilen oder Spalten zurücknehmen oder wiederholen: als Umbau, nicht als ganze Tabelle. So bleibt, was andere im selben Moment daran ändern.
// was: der Umbau des Schritts, Tabelle -> { at, opId }. Kommt Gelöschtes zurück, erfährt der Server, welches Löschen das zurücknimmt (lib/table-lines.js).
function tableWhole(cur, next, was) {
  if (next.type !== 'table' || cur.type !== 'table' || !otherSize(cur, next)) return false;
  const { at = null, opId: back } = was?.get(cur.id) || {}, opId = uid();
  const steps = TableOps.asSteps(cur, next, at), again = back && steps?.struct.action.startsWith('insert');
  const mid = steps && tableStruct(cur, { ...steps.struct, ...(again ? { back } : {}) }, opId);
  if (mid) was?.set(cur.id, { at: steps.struct.at, opId });
  if (mid && steps.patch) {
    tablePatch(mid, steps.patch);
    // Nur diese Zellen gehen im Ganzen hinaus. Was sonst eben getippt wurde, wartet noch auf den Versand und zieht mit um.
    app.sync.texts.forgetClosed(cur.id, (t) => t.cell && steps.patch.cells.some(([r, c]) => r === t.cell[0] && c === t.cell[1]));
  }
  return !!mid;
}

export function tableStruct(t, st, opId = uid()) {
  const n = TableOps.applyStruct(t, st);
  if (!n) return null;
  if (app.sync.refuses(t.id)) return n; // gleich hier: Sonst zögen Eingaben mit einem Umbau um, den es nicht gibt
  if (tx && st.action === 'orderRows') (tx.orders = tx.orders || new Map()).set(t.id, { ...TableOps.lines(st), opId });
  else if (tx) (tx.structs = tx.structs || new Map()).set(t.id, { at: st.at, opId });
  setEl(n, false);
  app.sync.texts.moveCell(t.id, (r, c) => TableOps.mapCell({ op: 'tstruct', ...st }, r, c));
  app.emit('tablemoved', { op: 'tstruct', id: t.id, ...st });
  if (!app.viewOnly) app.sync.op({ op: 'tstruct', id: t.id, ...st, opId, prev: t, sb: app.sync.tableSeq(t.id) });
  if (st.action === 'orderRows' && app.cellSel?.id === t.id) {
    app.cellSel = selOrdered(st, app.cellSel);
    app.emit('selection');
  }
  return n;
}

/** Zeilen einmalig nach Spalten ordnen, für alle. by: [{ c, desc }], die wichtigste zuerst */
export function tableOrder(id, by) {
  if (app.editing) finishEdit();
  const t = getEl(id);
  if (t?.type !== 'table' || app.viewOnly || isLocked(t)) return false;
  if (!TableOps.sortBlock(t)) return toast(T('Zum Ordnen braucht die Tabelle mindestens zwei ausgefüllte Zeilen.'), 4500), false;
  const st = TableOps.sortRows(t, by, LOCALE), why = st && TableOps.orderBlocked(t, st);
  if (!st) return toast(T('Die Zeilen stehen schon in dieser Reihenfolge.')), false;
  if (why === 'merge') return toast(T('Diese Zeilen lassen sich nicht ordnen, weil Zellen über mehrere Zeilen verbunden sind. Trenne sie zuerst.'), 6000), false;
  if (why) return toast(T('Eine Formel rechnet nur mit einem Teil dieser Zeilen. Nach dem Ordnen ergäbe sie etwas anderes, deshalb bleibt die Reihenfolge.'), 6000), false;
  let n = null;
  act(() => (n = tableStruct(t, st)));
  if (!n || getEl(id) !== n) return false;
  scheduleRender(true);
  toast(T('Zeilen geordnet. Später Eingetragenes rückt nicht von selbst nach.'), 3500);
  return true;
}

// Änderung einer anderen Person (bzw. Bestätigung der eigenen) anwenden
export function applyRemoteTableOp(op, bare = false) {
  const t = getEl(op.id);
  if (!t || t.type !== 'table') return;
  if (op.op === 'tstruct') {
    const n = TableOps.applyStruct(t, op);
    if (!n) return;
    applyRemoteOp({ op: 'upsert', el: n, followed: true, bare });
  } else applyRemoteOp({ op: 'upsert', el: TableOps.applyPatch(t, op), bare });
}

/** Ganzer Stand einer Tabelle, zu dem der Server die Umbauten nennt (Zeile eingefügt und gleich beschrieben). next: was anzuzeigen ist */
export function applyRemoteStructs(op, next) {
  let n = getEl(op.el.id);
  if (n?.type === 'table') for (const st of op.structs) n = n && TableOps.applyStruct(n, st);
  const known = n?.type === 'table' && next.op === 'upsert' && !otherSize(n, next.el);
  applyRemoteOp(known ? { ...next, followed: true } : next);
}

/** Bearbeitete Zelle, Zellauswahl, Cursor und die Schritte im Verlauf wandern mit einer Strukturänderung mit. Eigens, weil der Stand selbst schon da
 *  sein kann: Die Antwort auf eine eigene Änderung überholt den Live-Stream manchmal. */
export function followStruct(op, seq) {
  for (const st of app.sync.structBeside(op, seq)) {
    const here = { op: 'tstruct', id: op.id, ...st };
    followSteps(here); // als Ganzes ersetzt: Es passt zu keinem Schritt, und alle bleiben stehen
    followOne(here);
  }
}

/** Der Server hat einen eigenen Umbau nicht übernommen: Was mit ihm umgezogen ist, zieht zurück */
export function followBack(id, structs, opIds = []) {
  dropOrder(id, structs, opIds);
  for (const st of structs) followOne({ op: 'tstruct', id, ...st });
}

function followOne(op) {
  app.sync.texts.moveCell(op.id, (r, c) => TableOps.mapCell(op, r, c), true);
  app.emit('tablemoved', op);
  const ed = app.editing;
  if (ed && ed.id === op.id && ed.cell) {
    const m = TableOps.mapCell(op, ed.cell[0], ed.cell[1]);
    if (m) ed.cell = m;
    else closeLostEdit(T('Diese Zelle gibt es nicht mehr: Jemand hat ihre Zeile oder Spalte gelöscht'));
  }
  const cs = app.cellSel;
  if (cs && cs.id === op.id) {
    const a = TableOps.mapCell(op, cs.r0, cs.c0), b = TableOps.mapCell(op, cs.r1, cs.c1);
    app.cellSel = op.action === 'orderRows' ? selOrdered(op, cs) : a && b ? { id: cs.id, r0: a[0], c0: a[1], r1: b[0], c1: b[1] } : shrunk(op, cs);
    // Nichts davon übrig: Bliebe die Tabelle gewählt, träfe die nächste Taste oder ein offenes Menü sie als Ganzes
    if (!app.cellSel) cellsGone(op.id);
    app.emit('selection');
  }
}

function cellsGone(id) {
  app.cellSel = null;
  if (!app.sel.has(id)) return;
  setSelection([...app.sel].filter((x) => x !== id));
  toast(T('Die gewählten Zellen gibt es nicht mehr, ihre Zeile oder Spalte ist weg.'), 5000);
}

// Liegt die Zellauswahl ganz (2) oder teilweise (1) außerhalb der Tabelle?
function cellsOut() {
  const cs = app.cellSel, t = cs && getEl(cs.id);
  if (t?.type !== 'table') return 0;
  if (Math.min(cs.r0, cs.r1) >= t.rows || Math.min(cs.c0, cs.c1) >= t.cols) return 2;
  return Math.max(cs.r0, cs.r1) >= t.rows || Math.max(cs.c0, cs.c1) >= t.cols ? 1 : 0;
}

// Auf die letzte Zeile und Spalte zurücknehmen, etwa nach dem eigenen Rückgängigmachen
function clampCells() {
  if (!cellsOut()) return;
  const cs = app.cellSel, t = getEl(cs.id), r = (v) => Math.min(v, t.rows - 1), c = (v) => Math.min(v, t.cols - 1);
  app.cellSel = { id: cs.id, r0: r(cs.r0), c0: c(cs.c0), r1: r(cs.r1), c1: c(cs.c1) };
  app.emit('selection');
}

// Macht jemand anderes etwas rückgängig, kommt die kleinere Tabelle als Ganzes, ohne Strukturänderung. Überholt der Stand die Strukturänderung nur,
// zieht followStruct die Auswahl gleich um: darum erst nach kurzer Frist
let cellCheck = null;
function checkCells() {
  if (cellCheck || !cellsOut()) return;
  cellCheck = setTimeout(() => {
    cellCheck = null;
    if (cellsOut() === 2) cellsGone(app.cellSel.id);
    else clampCells();
  }, 400);
}

// Zellauswahl nach einer Umordnung: Liegen ihre Zeilen noch beisammen, mit der aktiven Zelle (r1, c1) am Rand, bleibt sie, sonst nur die aktive Zelle.
// Bliebe sonst ein Bereich, träfe Entf Zeilen, die niemand gewählt hat.
function selOrdered(op, cs) {
  const lo = Math.min(cs.r0, cs.r1), hi = Math.max(cs.r0, cs.r1), to = (r) => TableOps.mapCell(op, r, 0)[0];
  const rows = Array.from({ length: hi - lo + 1 }, (_, i) => to(lo + i)), min = Math.min(...rows), max = Math.max(...rows), at = to(cs.r1);
  if (max - min === hi - lo && (at === min || at === max)) return { ...cs, r0: at === min ? max : min, r1: at };
  return { id: cs.id, r0: at, c0: cs.c1, r1: at, c1: cs.c1 };
}

// Was von einer Zellauswahl bleibt, wenn an ihrem Rand Zeilen oder Spalten wegfallen; null: nichts
function shrunk(op, cs) {
  const line = (a, b) => Array.from({ length: Math.abs(b - a) + 1 }, (_, i) => a + (b < a ? -i : i));
  const left = (list, map) => list.map(map).filter((x) => x !== undefined);
  const rows = op.action === 'deleteRows' ? left(line(cs.r0, cs.r1), (r) => TableOps.mapCell(op, r, 0)?.[0]) : [cs.r0, cs.r1];
  const cols = op.action === 'deleteCols' ? left(line(cs.c0, cs.c1), (c) => TableOps.mapCell(op, 0, c)?.[1]) : [cs.c0, cs.c1];
  return rows.length && cols.length ? { id: cs.id, r0: rows[0], c0: cols[0], r1: rows.at(-1), c1: cols.at(-1) } : null;
}

export function loadElements(obj) {
  for (const id of nodes.keys()) markDirty(id);
  app.els.clear();
  maxZ = 0;
  for (let el of Object.values(obj || {})) {
    if (el.type === 'code') el = autoHeight(el);
    app.els.set(el.id, el);
    if (el.z > maxZ) maxZ = el.z;
    markDirty(el.id);
  }
  for (const id of [...app.sel]) if (!app.els.has(id)) app.sel.delete(id);
  orderDirty = true;
  surfaces = null;
}

// Sobald die Symboldatei da ist, ersetzen die Symbole ihre Platzhalter
onIconsLoaded((set) => {
  for (const el of app.els.values()) if (el.type === 'shape' && isIconKey(el.shape) && setOf(el.shape) === set) markDirty(el.id);
  scheduleRender();
});

/* Vorschaubild für die Board-Übersicht */
async function saveThumb() {
  if (app.viewOnly || app.session.privateMode?.active) return;
  try {
    const { thumbnail } = await import('./exporter.js');
    const url = await thumbnail([...app.els.values()], { board: boardBackground(app.session) });
    if (url) await api(`/api/boards/${boardId}/thumb`, { method: 'PUT', body: url, quiet: true });
    if (url && app.boardMeta) app.boardMeta.hasThumb = true;
  } catch {}
}
const scheduleSaveThumb = debounce(saveThumb, 4000);

// Boards mit Inhalt, aber ohne Vorschaubild (z. B. Importe): sofort nach dem Laden erzeugen – nicht erst nach
// der Wartezeit für Änderungen, sonst fehlt es, wenn man gleich wieder zur Übersicht geht
export function ensureThumb() {
  if (app.boardMeta && !app.boardMeta.hasThumb && app.els.size) setTimeout(saveThumb, 300);
}

/* ================================================================== */
/* Elemente erzeugen & Hilfen                                          */
/* ================================================================== */

export function autoHeight(el) {
  if (el.type === 'code') {
    const m = codeMetrics(el);
    const h = m.head + m.pad * 2 + Math.max(1, m.lines) * m.lh;
    return Math.abs(h - el.h) > 0.5 ? { ...el, h } : el;
  }
  // Eingepasste Schrift: Hier gibt der Rahmen die Größe vor, nicht der Text
  if (el.type !== 'text' || el.fontSize === 'auto') return el;
  const size = fontPx(el.fontSize);
  const lines = wrap(el.text || '', el.w - 8, size, el.bold, el.italic, true, el.runs, fontOf(el)).length;
  const h = Math.max(1, lines) * size * LH + 8;
  if (Math.abs(h - el.h) <= 0.5) return el;
  // Gedrehter Text wächst in seiner eigenen Richtung nach unten: Die obere Kante bleibt, wo sie ist
  const r = rotOf(el);
  if (!r) return { ...el, h };
  const d = rotatePoint({ x: 0, y: (h - el.h) / 2 }, { x: 0, y: 0 }, r);
  return { ...el, h, x: el.x + d.x, y: el.y + d.y - (h - el.h) / 2 };
}

/** Eigene Vorgaben des Form- und des Textwerkzeugs. Nur für Elemente, die jemand mit dem Werkzeug anlegt: Mindmaps und Importe haben ihr eigenes Aussehen. */
export function toolLook(type, kind = app.toolOpts.shape) {
  const o = app.toolOpts;
  const set = (v) => Object.fromEntries(Object.entries(v || {}).filter(([, x]) => x !== undefined && x !== null));
  if (type === 'text') return set(o.textStyle);
  if (type !== 'shape' || !o.shapeStyle) return {};
  const { fontSize, ...look } = set(o.shapeStyle);
  // Symbole haben eigene Farben und Größen, manche Formen eine eigene Schriftgröße
  const own = isIconKey(kind) ? {} : SHAPE_DEFAULTS[kind] || {};
  return { ...(isIconKey(kind) || own.fill ? {} : look), ...(fontSize && !isIconKey(kind) && !own.fontSize ? { fontSize } : {}) };
}

export function makeElement(type, x, y, o = {}) {
  const base = { id: uid(), type, z: nextZ(), author: app.user.name || '', ...(type === 'comment' ? {} : onActiveLayer()) };
  switch (type) {
    case 'sticky': {
      const w = app.toolOpts.stickyShape === 'wide' ? 320 : 200;
      return { ...base, x: x - w / 2, y: y - 100, w, h: 200, fill: app.toolOpts.stickyColor, text: '', fontSize: app.toolOpts.stickySize || 'auto', ...o };
    }
    case 'shape': {
      const kind = o.shape || app.toolOpts.shape;
      const d = isIconKey(kind) ? iconDefaults(kind) : SHAPE_DEFAULTS[kind] || {};
      const w = d.w || 200, h = d.h || 140;
      // Beschriftung auf dem Board-Hintergrund: im dunklen Design hell, wie beim Textwerkzeug
      const label = {};
      return { ...base, shape: kind, fill: '#ffffff', stroke: '#1a1a1a', strokeWidth: 2, text: '', fontSize: 18, ...d, ...label, x: x - w / 2, y: y - h / 2, w, h, ...o };
    }
    case 'text':
      return autoHeight({ ...base, x: x - 4, y: y - 18, w: 260, h: 38, text: '', fontSize: 24, color: '#1a1a1a', align: 'left', ...o });
    case 'frame':
      return { ...base, x: x - 640, y: y - 360, w: 1280, h: 720, title: freeFrameTitle(), fill: '#ffffff', order: nextFrameOrder(), ...o };
    case 'card':
      return { ...base, x: x - 150, y: y - 70, w: 300, h: 140, title: T('Neue Karte'), description: '', color: '#4262ff', ...o };
    case 'doc':
      return { ...base, x: x - 160, y: y - 200, w: 320, h: 400, title: '', ...o };
    case 'code':
      return autoHeight({ ...base, x: x - 260, y: y - 80, w: 520, h: 160, text: '', lang: app.toolOpts.codeLang || 'js', theme: 'dark', fontSize: 14, ...o });
    case 'table': {
      const cells = [[T('Spalte 1'), T('Spalte 2'), T('Spalte 3')], ['', '', ''], ['', '', ''], ['', '', '']];
      return { ...base, x: x - 240, y: y - 100, w: 480, h: 200, rows: 4, cols: 3, cells, header: true, fontSize: 14, ...o };
    }
    case 'emoji':
      return { ...base, x: x - 32, y: y - 32, w: 64, h: 64, char: app.toolOpts.emoji, ...o };
    case 'comment':
      return { ...base, x, y, thread: [], resolved: false, color: app.user.color, ...o };
    case 'connector':
      return { ...base, from: { x, y }, to: { x, y }, stroke: '#1a1a1a', strokeWidth: 2, routing: app.toolOpts.routing, arrowEnd: true, arrowStart: false, label: '', ...o };
  }
  return { ...base, x, y, ...o };
}

// Der Server nähme zu Großes nicht an: gleich sagen, statt es erst zu zeigen und dann wieder verschwinden zu lassen. left am Ergebnis: wie viele fehlen
export function withinLimits(list) {
  const byId = new Map(list.map((e) => [e.id, e]));
  const { kept: out, left: n } = Limits.fit(list, (c, end) => {
    const poly = connectorGeom(c, (id) => byId.get(id) || getEl(id))?.poly;
    return end === 'from' ? poly?.[0] : poly?.at(-1);
  });
  out.left = n;
  // Nach der Meldung des Aufrufers („… eingefügt“): Es gibt nur ein Feld, und diese hier ist die wichtigere
  if (n) setTimeout(() => toast(n === 1 ? T('1 Element wurde nicht eingefügt: Sein Text ist zu lang, oder es ist zu groß oder liegt zu weit außen.') : T`${n} Elemente wurden nicht eingefügt: Ihr Text ist zu lang, oder sie sind zu groß oder liegen zu weit außen.`, 7000));
  return out;
}

export function addElements(list, { select = true } = {}) {
  list = withinLimits(list);
  // Vorlagen und Importe kennen die Ebenen dieses Boards nicht
  const settle = (e) => {
    if (layerOf(e) || app.els.has(e.id) || (!e.layer && !getActiveLayer())) return e;
    const { layer, ...rest } = e;
    return { ...rest, ...onActiveLayer() };
  };
  act(() => list.forEach((e) => setEl(settle(e))));
  list = Object.assign(list.filter((e) => app.els.has(e.id)), { left: list.left }); // ohne Schreibrecht entsteht nichts
  if (select) setSelection(list.filter((e) => e.type !== 'connector' || list.length === 1).map((e) => e.id));
  return list;
}

// Lage eines gedrehten Elements ohne Drehung, als geprüfte Zahlen (geht direkt ins Markup der Auswahl)
const ownBox = (el) => ({ x: Number(el.x) || 0, y: Number(el.y) || 0, w: Number(el.w) || 0, h: Number(el.h) || 0 });

export function translated(o, dx, dy) {
  const n = { ...o };
  if (o.type === 'connector') {
    if (!o.from.id) n.from = { ...o.from, x: o.from.x + dx, y: o.from.y + dy };
    if (!o.to.id) n.to = { ...o.to, x: o.to.x + dx, y: o.to.y + dy };
    if (o.waypoints && o.waypoints.length) n.waypoints = waypointsOf(o).map((p) => ({ x: p.x + dx, y: p.y + dy }));
  } else {
    n.x = o.x + dx;
    n.y = o.y + dy;
  }
  return n;
}

// withFont: Die Schrift wächst und schrumpft mit (Umschalt beim Ziehen). Eingepasste Schrift tut das ohnehin.
function scaleEl(o, ob, nb, singleCorner, withFont = false) {
  const fx = nb.w / (ob.w || 1), fy = nb.h / (ob.h || 1);
  const mx = (v) => nb.x + (v - ob.x) * fx, my = (v) => nb.y + (v - ob.y) * fy;
  if (o.type === 'connector') {
    const n = { ...o };
    if (!o.from.id) n.from = { ...o.from, x: mx(o.from.x), y: my(o.from.y) };
    if (!o.to.id) n.to = { ...o.to, x: mx(o.to.x), y: my(o.to.y) };
    if (o.waypoints && o.waypoints.length) n.waypoints = waypointsOf(o).map((p) => ({ x: mx(p.x), y: my(p.y) }));
    return n;
  }
  if (o.type === 'comment') return { ...o, x: mx(o.x), y: my(o.y) };
  const n = { ...o, x: mx(o.x), y: my(o.y), w: Math.max(Math.min(4, o.w), o.w * fx), h: Math.max(Math.min(4, o.h), o.h * fy) };
  // Die Punkte folgen dem Kasten, auch wenn der an seinem kleinsten Maß stehen bleibt
  if (o.type === 'pen') n.points = o.points.map(([px, py, ...p]) => [px * (n.w / (o.w || 1)), py * (n.h / (o.h || 1)), ...p]);
  if (o.type === 'code') return autoHeight(n);
  const font = (f) => Math.min(MAX_FONT_SIZE, Math.max(6, Math.round(o.fontSize * f * 10) / 10));
  if (o.type === 'text') {
    if (typeof o.fontSize === 'number' && (singleCorner || withFont)) n.fontSize = font(withFont ? Math.min(fx, fy) : fy);
    return autoHeight(n);
  }
  if (withFont && (o.type === 'shape' || o.type === 'sticky')) {
    // Ältere Formen ohne Angabe zeigen eingepasste Schrift
    if (typeof o.fontSize === 'number') n.fontSize = font(Math.min(fx, fy));
  }
  return n;
}

/* ---------------- Drehen ---------------- */

// Lässt sich die Auswahl drehen? Alle freien Elemente (außer Linien und Kommentaren, die folgen) müssen drehbar sein.
export function rotatableSel(sel = selectedEls()) {
  const free = sel.filter((e) => !isLocked(e) && !e.hidden && e.type !== 'connector' && e.type !== 'comment');
  return free.length > 0 && free.every((e) => ROTATABLE.has(e.type));
}

// Element um den Punkt c drehen: drehbare um ihre Mitte samt Winkel, freie Linienenden und Knickpunkte als Punkte
function turnedEl(o, c, deg) {
  if (o.type === 'connector') {
    const n = { ...o };
    if (!o.from.id) n.from = { ...o.from, ...rotatePoint(o.from, c, deg) };
    if (!o.to.id) n.to = { ...o.to, ...rotatePoint(o.to, c, deg) };
    if (o.waypoints && o.waypoints.length) n.waypoints = waypointsOf(o).map((p) => rotatePoint(p, c, deg));
    return n;
  }
  if (!ROTATABLE.has(o.type)) return o;
  const m = rotatePoint(centerOfBox(o), c, deg);
  const n = { ...o, x: m.x - o.w / 2, y: m.y - o.h / 2, rotation: normAngle(rotOf(o) + deg) };
  return n;
}

/** Auswahl um ihre Mitte drehen (Kontextmenü, Tastatur). reset: Drehung jedes Elements aufheben, die Lage bleibt. */
export function rotateSel(deg, { reset = false } = {}) {
  const sel = selectedEls().filter((e) => !isLocked(e) && !e.hidden);
  if (!rotatableSel(sel)) return;
  if (reset) {
    act(() => sel.forEach((el) => ROTATABLE.has(el.type) && rotOf(el) && setEl({ ...el, rotation: 0 })));
    return;
  }
  const b = unionRect(sel.filter((e) => e.type !== 'comment').map(bounds));
  if (!b) return;
  const c = centerOfBox(b);
  act(() => sel.forEach((el) => el.type !== 'comment' && setEl(turnedEl(el, c, deg))));
}

/** Drehung aller drehbaren Elemente der Auswahl auf einen Winkel setzen (Eingabe im Eigenschaften-Fenster) */
export function setRotation(deg) {
  const r = normAngle(deg);
  if (r === null) return;
  const sel = selectedEls().filter((e) => !isLocked(e) && !e.hidden && ROTATABLE.has(e.type));
  act(() => sel.forEach((el) => rotOf(el) !== r && setEl({ ...el, rotation: r })));
}

export function selectedEls() {
  return [...app.sel].map(getEl).filter(Boolean);
}

export function selectionBounds() {
  return unionRect(selectedEls().map(bounds));
}

function withGroups(ids) {
  const out = new Set(ids);
  const groups = new Set();
  for (const id of ids) {
    const g = getEl(id)?.groupId;
    if (g) groups.add(g);
  }
  if (groups.size) for (const el of app.els.values()) if (el.groupId && groups.has(el.groupId)) out.add(el.id);
  return out;
}

// Inhalt eines Frames samt der Linien, die ganz darin liegen (linesWithin)
export function frameChildren(frame) {
  const fb = { x: frame.x, y: frame.y, w: frame.w, h: frame.h };
  const out = [], lines = [];
  for (const el of app.els.values()) {
    if (el.id === frame.id || el.hidden) continue;
    if (el.type === 'connector') {
      lines.push(el);
      continue;
    }
    const b = bounds(el);
    if (el.type === 'frame' ? rectContains(fb, b) : (b.x + b.w / 2 >= fb.x && b.x + b.w / 2 <= fb.x + fb.w && b.y + b.h / 2 >= fb.y && b.y + b.h / 2 <= fb.y + fb.h)) out.push(el);
  }
  return [...out, ...linesWithin(lines, new Set(out.map((e) => e.id)), [fb])];
}

// Reihenfolge der Folien in Liste, Präsentation und Export. Ohne „order“ (Vorlagen) zählt die Lage.
export function frames() {
  // Themengruppen (Retro) sind keine Folien
  return [...app.els.values()].filter((e) => e.type === 'frame' && e.kind !== 'topic').sort(bySlide);
}
export const bySlide = (a, b) => (a.order ?? 1e9) - (b.order ?? 1e9) || a.y - b.y || a.x - b.x || (a.id < b.id ? -1 : 1);

// Folien aus- und einblenden. Eine einfache Sperre hält Lage und Inhalt fest, nicht den Ablauf der Präsentation (wie das Umordnen).
export const canHideSlide = (f) => !app.viewOnly && f.type === 'frame' && f.kind !== 'topic' && !f.hidden && !(f.modLock && !app.isFacilitator);

export function setSlideOff(list, off) {
  act(() => {
    for (const f of list) {
      const cur = getEl(f.id);
      if (cur && canHideSlide(cur) && !!cur.slideOff !== off) setEl({ ...cur, slideOff: off || undefined });
    }
  });
}

// Frames ohne Nummer rutschen vor einen neuen, der eine hat: Dann lieber erst alle durchnummerieren, die Nummer des neuen liegt dahinter
export function nextFrameOrder() {
  const list = frames();
  return Math.max(0, ...list.map((f) => f.order ?? 0)) + list.filter((f) => f.order == null).length + 1;
}

function fillFrameOrder(exceptId) {
  const list = frames().filter((f) => f.id !== exceptId);
  let n = Math.max(0, ...list.map((f) => f.order ?? 0));
  for (const f of list) if (f.order == null) setEl({ ...f, order: ++n });
}

// Frame-Titel mit Nummer, die noch niemand trägt. start: Wunschnummer
export function freeFrameTitle(start = frames().length + 1, used = new Set(frames().map((f) => f.title))) {
  let n = start;
  while (used.has(T`Frame ${n}`)) n++;
  used.add(T`Frame ${n}`);
  return T`Frame ${n}`;
}

const FRAME_PAD = 40;

/** Neuer Frame um die Auswahl, mit Rand. Sein Name lässt sich gleich eintippen. */
export function frameAround() {
  if (app.viewOnly) return;
  finishEdit();
  const sel = selectedEls().filter((e) => e.type !== 'comment'), b = unionRect(sel.map(bounds));
  if (!b) return;
  const x = Math.floor(b.x - FRAME_PAD), y = Math.floor(b.y - FRAME_PAD);
  const f = makeElement('frame', 0, 0, { x, y, w: Math.ceil(b.x + b.w + FRAME_PAD) - x, h: Math.ceil(b.y + b.h + FRAME_PAD) - y });
  if (!withinLimits([f]).length) return;
  // Unter die Frames, die er umschließt: Sonst verdeckte seine Fläche sie. Über alle, die darunter lagen.
  // Zuerst zählt die Ebene: Liegt der unterste auf einer tieferen als der aktiven, kommt der neue auf dieselbe, unter eine gesperrte auf die Grundebene.
  const order = frames().filter((o) => o.kind !== 'topic' && !offLayer(o)).sort(renderOrder), low = order.find((o) => rectContains(f, bounds(o)));
  if (low && renderOrder(f, low) > 0) {
    if (layerLocked(low)) delete f.layer; // dort zuoberst, also über größeren Frames
    else {
      if (layerOf(low)) f.layer = low.layer;
      else delete f.layer;
      const under = order.filter((o) => layerOf(o) === layerOf(low) && (o.z || 0) < (low.z || 0)).at(-1);
      f.z = under ? ((under.z || 0) + (low.z || 0)) / 2 : (low.z || 0) - 1;
    }
  }
  createAndEdit(f.id, () => {
    setEl(f);
    setSelection([f.id]);
  }, false);
}

// Frame-Kopien stehen direkt hinter ihrem Original und tragen eine eigene Nummer, frei benannte Titel bleiben
function placeFrameCopies(copies) {
  const list = frames();
  const used = new Set(list.map((f) => f.title));
  // Von einem anderen Board oder aus einer Datei: hinten, untereinander in ihrer bisherigen Folge
  for (const c of [...copies].sort(bySlide)) {
    const src = list.findIndex((f) => f.id === c._src);
    list.splice(src < 0 ? list.length : src + 1, 0, c);
    const m = /\d+/.exec(String(c.title));
    if (m && c.title === T`Frame ${m[0]}`) c.title = freeFrameTitle(Number(m[0]), used);
  }
  list.forEach((f, i) => {
    if (copies.includes(f)) f.order = i + 1;
    else if (f.order !== i + 1) setEl({ ...f, order: i + 1 });
  });
}

// Rechts neben dem letzten Frame, ohne einen anderen zu überdecken
export function spotForNewFrame() {
  const list = frames(), last = list.at(-1);
  if (!last) return viewCenter();
  const GAP = 80, w = 1280, h = 720;
  const spot = { x: last.x + last.w + GAP, y: last.y, w, h };
  for (let hit; (hit = list.find((f) => rectsIntersect(f, spot)));) spot.x = hit.x + hit.w + GAP;
  return { x: spot.x + w / 2, y: spot.y + h / 2 };
}

function elementAt(wx, wy, exclude, pad = 0) {
  const list = sortForRender([...app.els.values()]).reverse();
  for (const el of list) {
    if (exclude && exclude.has(el.id)) continue;
    if (el.type === 'connector' || el.type === 'pen' || el.type === 'comment' || el.type === 'frame' || fold.hidden.has(el.id)) continue;
    if (containsPoint(el, { x: wx, y: wy }, pad)) return el;
  }
  return null;
}

/* ================================================================== */
/* Auswahl & Overlay                                                   */
/* ================================================================== */

export function setSelection(ids) {
  // In eingeklappten Mindmap-Ästen ist nichts auswählbar
  app.sel = new Set([...withGroups(ids)].filter((id) => !fold.hidden.has(id)));
  selectionChanged();
}

/** Auswahl auf einige ihrer Elemente eingrenzen, auch wenn sie zu einer Gruppe gehören */
export function narrowSelection(ids) {
  app.sel = new Set(ids.filter((id) => app.sel.has(id)));
  selectionChanged();
}

export function selectionChanged() {
  // Verdeckte private Elemente anderer lassen sich nicht auswählen
  for (const id of [...app.sel]) if (getEl(id)?.hidden) app.sel.delete(id);
  if (app.cellSel && !(app.sel.size === 1 && app.sel.has(app.cellSel.id))) app.cellSel = null;
  scheduleRender(true);
  app.emit('selection');
  if (app.sync) sendSel();
}

// Anonyme Beiträge: Auswahl und „… schreibt“ verrieten sonst, wer welche Notiz bearbeitet. Während des anonymen Sammelns
// gilt das für alles Neue – das Kennzeichen des Servers kommt erst kurz nach dem Anlegen an
export function isAnonymous(el) {
  const pm = app.session && app.session.privateMode;
  return !!el && (!!el.anon || !!app.sync?.incognito || !!(pm && pm.active && pm.anonymous));
}

// Weicher Hinweis an andere, woran man gerade arbeitet (Ziehen, Kartendialog). Er sperrt nichts. Das Signal wiederholt sich, damit
// Hinzukommende es sehen und der Hinweis bei einem Abbruch von selbst verschwindet (siehe BUSY_TTL bei den anderen).
const BUSY_BEAT = 5000;
export const BUSY_TTL = 12000;
let busy = null, busyTimer = null;
const sendBusy = () => app.sync && app.sync.signal('busy', busy);

export function setBusy(what, ids) {
  clearInterval(busyTimer);
  const list = ids.filter((id) => !isAnonymous(app.els.get(id))).slice(0, 200);
  busy = (!app.viewOnly || app.notesOpen) && list.length ? { what, ids: list } : null;
  if (!busy) return;
  sendBusy();
  busyTimer = setInterval(sendBusy, BUSY_BEAT);
}

export function clearBusy(what) {
  if (!busy || (what && busy.what !== what)) return;
  clearInterval(busyTimer);
  busy = null;
  sendBusy();
}

export const resendBusy = () => busy && sendBusy();

const sendSel = throttle(() => app.sync.signal('sel', shareableSel()), 200);

const escXml = (t) => String(t).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);

let marquee = null;
let lasso = null; // Punkte der Schlinge, solange sie gezogen wird
let guides = [];
let hoverTarget = null;
let hoverAnchor = null; // Andockpunkt beim Ziehen eines Verbinders: { end, pt }

const SIDES = ['top', 'right', 'bottom', 'left'];
const r3 = (v) => Math.round(v * 1000) / 1000;

// Wo dockt ein Verbinder an, wenn er an Punkt w über Element t losgelassen wird?
//  – nahe einer Seitenmitte: diese Seite
//  – nahe dem Umriss: fester Punkt auf dem Umriss
//  – im Inneren: automatisch (wählt jeweils die günstigste Seite)
function anchorEnd(t, w0) {
  // Gedrehte Elemente: in der ungedrehten Lage rechnen, der angezeigte Punkt dreht sich zurück
  const b = t.type === 'comment' ? bounds(t) : { x: t.x, y: t.y, w: t.w, h: t.h };
  const r = rotOf(t), c = centerOfBox(b);
  const w = toLocal(t, w0);
  const world = (p) => rotatePoint(p, c, r);
  // Bei kleinen Elementen darf die Schwelle nicht das ganze Innere abdecken
  const thr = Math.min(14 / app.view.z, b.w / 4, b.h / 4);
  const shapeKind = { ...b, shape: t.type === 'shape' ? t.shape : 'rect' };
  for (const side of SIDES) {
    const p = sideAnchor(shapeKind, side);
    if (Math.hypot(p.x - w.x, p.y - w.y) < thr) return { end: { id: t.id, side }, pt: world(p) };
  }
  const ax = (w.x - (b.x + b.w / 2)) / (b.w / 2 || 1), ay = (w.y - (b.y + b.h / 2)) / (b.h / 2 || 1);
  if (ax || ay) {
    const op = outlinePoint(shapeKind, ax, ay);
    if (Math.hypot(op.x - w.x, op.y - w.y) < thr) {
      const nx = (op.x - (b.x + b.w / 2)) / (b.w / 2 || 1), ny = (op.y - (b.y + b.h / 2)) / (b.h / 2 || 1);
      return { end: { id: t.id, ax: r3(nx), ay: r3(ny) }, pt: world(op) };
    }
  }
  return { end: { id: t.id }, pt: null };
}

// Element unter dem Zeiger für Verbinder – auch knapp außerhalb des Umrisses
function connectTargetAt(e, w, excludeId) {
  const hit = hitInfo(e.target);
  let t = hit && !['connector', 'pen', 'comment', 'frame'].includes(hit.el.type) ? hit.el : elementAt(w.x, w.y, null, 14 / app.view.z);
  if (t && (t.id === excludeId || t.hidden)) t = null;
  return t;
}
let draftRect = null;

// Formel in Arbeit: Spalten- und Zeilennamen an der Tabelle, Bezüge farbig markiert
function formulaOverlay(z) {
  const el = getEl(app.editing.id);
  if (!el) return '';
  const { xs, ys, rows, cols } = tableLayout(el);
  const joined = mergesOf(el);
  const fs = 11 / z, tag = 16 / z;
  const label = (x, y, w, h, text) => `<rect x="${x}" y="${y}" width="${w}" height="${h}" fill="#4262ff"/><text x="${x + w / 2}" y="${y + h / 2 + fs * 0.36}" font-size="${fs}" font-weight="bold" fill="#fff" text-anchor="middle" font-family="Helvetica, Arial, sans-serif">${text}</text>`;
  let out = '';
  for (let c = 0; c < cols; c++) out += label(xs[c], ys[0] - tag, xs[c + 1] - xs[c], tag, Formula.refName(0, c).replace(/\d+$/, ''));
  for (let r = 0; r < rows; r++) out += label(xs[0] - tag * 1.6, ys[r], tag * 1.6, ys[r + 1] - ys[r], r + 1);
  const colors = ['#e03131', '#2f9e44', '#f08c00', '#7048e8', '#1098ad'];
  let i = 0;
  const text = editor.value.replace(/"(?:[^"]|"")*"/g, '');
  for (const m of text.matchAll(/(?<![A-Za-z0-9_$.])(\$?[A-Za-z]{1,2}\$?\d{1,3})(?::(\$?[A-Za-z]{1,2}\$?\d{1,3}))?(?![A-Za-z0-9_.(])/g)) {
    const a = Formula.parseRef(m[1]), b = Formula.parseRef(m[2] || m[1]);
    if (!a || !b) continue;
    if (Math.min(a.r, b.r) >= rows || Math.min(a.c, b.c) >= cols) continue;
    const [r0, c0, r1, c1] = TableOps.cover(joined, [Math.min(a.r, b.r), Math.min(a.c, b.c), Math.min(rows - 1, Math.max(a.r, b.r)), Math.min(cols - 1, Math.max(a.c, b.c))]);
    const col = colors[i++ % colors.length];
    out += `<rect x="${xs[c0]}" y="${ys[r0]}" width="${xs[c1 + 1] - xs[c0]}" height="${ys[r1 + 1] - ys[r0]}" fill="${col}" fill-opacity="0.12" stroke="${col}" stroke-width="${2 / z}"/>`;
  }
  return out;
}

function renderOverlay() {
  const z = app.view.z;
  const sw = 1.5 / z;
  let out = '';
  // Auswahl anderer Teilnehmer
  for (const p of app.peers.values()) {
    if (p.away) continue;
    let labelAt = null;
    for (const id of new Set([...(p.sel || []), ...(p.busy?.ids || [])])) {
      const el = getEl(id);
      if (!el || fold.hidden.has(id)) continue;
      const b = bounds(el);
      out += `<rect x="${b.x - 3 / z}" y="${b.y - 3 / z}" width="${b.w + 6 / z}" height="${b.h + 6 / z}" fill="none" stroke="${p.color}" stroke-width="${2 / z}" rx="${3 / z}"/>`;
      if (!labelAt || b.y < labelAt.y) labelAt = b;
    }
    // Namensschild an der Auswahl bzw. am gerade bearbeiteten Element
    // Anonyme Beiträge: Das Schild verriete, wer schreibt, auch wenn der Modus erst während des Tippens wechselt
    const edited = p.editing && getEl(p.editing);
    const secret = !!edited && (edited.anon || edited.priv === 'anon');
    const ed = edited && !secret ? edited : null;
    const active = !ed && !secret && p.busy && p.busy.ids.map(getEl).find(Boolean);
    if (ed || active) labelAt = bounds(ed || active);
    if (labelAt) {
      const doing = ed ? T(' schreibt …') : active ? { move: T(' verschiebt …'), resize: T(' ändert die Größe …'), rotate: T(' dreht …'), card: T(' bearbeitet die Karte …') }[p.busy.what] : '';
      const label = (ed || active ? '✎ ' : '') + p.name + doing;
      const fs = 11 / z, lw = (label.length * 6.4 + 14) / z, lh = 18 / z;
      out += `<g class="peer-tag"><rect x="${labelAt.x - 3 / z}" y="${labelAt.y - 3 / z - lh}" width="${lw}" height="${lh}" rx="${4 / z}" fill="${p.color}"/>` +
        `<text x="${labelAt.x + 4 / z}" y="${labelAt.y - 3 / z - lh * 0.3}" font-size="${fs}" font-weight="bold" fill="#fff" font-family="Helvetica, Arial, sans-serif">${escXml(label)}</text></g>`;
    }
  }
  if (formulaEditing()) out += formulaOverlay(z);
  // Suchtreffer
  app.searchHits.forEach((id, i) => {
    const el = getEl(id);
    if (!el || fold.hidden.has(id)) return;
    const b = bounds(el);
    out += `<rect x="${b.x - 6 / z}" y="${b.y - 6 / z}" width="${b.w + 12 / z}" height="${b.h + 12 / z}" fill="#ffd43b" fill-opacity="${i === app.searchIndex ? 0.35 : 0.15}" stroke="#f59f00" stroke-width="${(i === app.searchIndex ? 3 : 1.5) / z}" rx="${4 / z}"/>`;
  });
  const sel = selectedEls();
  // Auf einer Fläche, die dem Blau des Rahmens zu ähnlich ist, trägt er einen hellen oder dunklen Saum
  const own = boardBackground(app.session), hem = own && contrastRatio(luminance(own), luminance('#4262ff')) < 2 ? inkOn(own) : null;
  for (const el of sel) {
    if (el.type === 'connector') {
      const g = connectorGeom(el, getEl);
      if (!g) continue;
      out += `<path d="${g.d}" fill="none" stroke="#4262ff" stroke-width="${(el.strokeWidth || 2) + 4 / z}" stroke-opacity="0.35"/>`;
      continue;
    }
    const r = rotOf(el);
    const b = r ? ownBox(el) : bounds(el);
    const c = centerOfBox(b);
    if (hem) out += `<rect class="sel-hem" x="${b.x}" y="${b.y}" width="${b.w}" height="${b.h}" fill="none" stroke="${hem}" stroke-width="${sw * 3}"${r ? ` transform="rotate(${r} ${c.x} ${c.y})"` : ''}/>`;
    out += `<rect x="${b.x}" y="${b.y}" width="${b.w}" height="${b.h}" fill="none" stroke="${isLocked(el) ? '#868e96' : '#4262ff'}" stroke-width="${sw}"${isLocked(el) ? ` stroke-dasharray="${4 / z} ${3 / z}"` : ''}${r ? ` transform="rotate(${r} ${c.x} ${c.y})"` : ''}/>`;
  }
  const dragging = drag && (drag.mode === 'move' || drag.mode === 'marquee');
  if ((!app.viewOnly || (app.notesOpen && sel.every(ownNote))) && sel.length && !app.editing && !dragging) {
    const hs = 9 / z;
    if (sel.length === 1 && sel[0].type === 'connector') {
      const c = sel[0];
      const g = connectorGeom(c, getEl);
      if (g) {
        // „+“-Griffe in der Mitte jedes Abschnitts: Ziehen erzeugt einen Knickpunkt
        const tk = g.keys.map((k) => projectOnPath(g.poly, k).t);
        for (let i = 0; i < g.keys.length - 1; i++) {
          const a = g.keys[i], b = g.keys[i + 1];
          if (Math.hypot(b.x - a.x, b.y - a.y) * z < 48) continue;
          let tm = (tk[i] + tk[i + 1]) / 2;
          // Nicht genau auf die Beschriftung legen (die soll greifbar bleiben)
          const lp = Number.isFinite(Number(c.labelPos)) ? Number(c.labelPos) : 0.5;
          if (c.label && Math.abs(tm - lp) < 0.1) tm = tk[i] + (tk[i + 1] - tk[i]) * (tm < lp ? 0.25 : 0.75);
          const m = pointAlong(g.poly, tm);
          out += `<g data-handle="add-${i}" class="wp-add"><title>${T('Ziehen: Knickpunkt einfügen')}</title><circle cx="${m.x}" cy="${m.y}" r="${9 / z}" fill="#4262ff" fill-opacity="0.12"/><circle cx="${m.x}" cy="${m.y}" r="${4.5 / z}" fill="#fff" stroke="#4262ff" stroke-width="${1.5 / z}"/></g>`;
        }
        waypointsOf(c).forEach((p, i) => {
          out += `<rect data-handle="wp-${i}" class="wp" x="${p.x - 5 / z}" y="${p.y - 5 / z}" width="${10 / z}" height="${10 / z}" rx="${2 / z}" fill="#4262ff" stroke="#fff" stroke-width="${1.5 / z}"><title>${T('Knickpunkt – ziehen zum Verschieben, Doppelklick zum Entfernen')}</title></rect>`;
        });
        for (const [k, p] of [['from', g.p1], ['to', g.p2]]) {
          out += `<circle data-handle="${k}" cx="${p.x}" cy="${p.y}" r="${6 / z}" fill="#fff" stroke="#4262ff" stroke-width="${2 / z}"/>`;
        }
      }
    } else if (!sel.every((e) => isLocked(e)) && !(sel.length === 1 && sel[0].type === 'comment')) {
      const box = selectionBounds();
      if (sel.length > 1) out += `<rect x="${box.x - 4 / z}" y="${box.y - 4 / z}" width="${box.w + 8 / z}" height="${box.h + 8 / z}" fill="none" stroke="#4262ff" stroke-width="${sw}" stroke-dasharray="${5 / z} ${4 / z}"/>`;
      // Ein einzelnes gedrehtes Element bekommt seine Griffe in der eigenen, gedrehten Lage
      const rot = sel.length === 1 ? rotOf(sel[0]) : 0;
      const b = rot ? ownBox(sel[0]) : box;
      let hm = '';
      const pts = {
        nw: [b.x, b.y], n: [b.x + b.w / 2, b.y], ne: [b.x + b.w, b.y], e: [b.x + b.w, b.y + b.h / 2],
        se: [b.x + b.w, b.y + b.h], s: [b.x + b.w / 2, b.y + b.h], sw: [b.x, b.y + b.h], w: [b.x, b.y + b.h / 2],
      };
      // Seitengriffe ändern nur Breite bzw. Höhe. Bei flachen oder schmalen Elementen bleiben sie sichtbar,
      // dafür entfallen die sich überlagernden Eckgriffe auf dieser Achse.
      // Flach oder schmal: nur Seitengriffe (Ecken lägen darauf); winzig: nur Eckgriffe
      const flat = b.h * z < 30, narrow = b.w * z < 30, tiny = flat && narrow;
      // Text und Code-Blöcke: Höhe ergibt sich aus dem Inhalt (keine Griffe oben/unten); Ecken skalieren die Schrift
      const autoH = sel.every((x) => (x.type === 'text' && x.fontSize !== 'auto') || x.type === 'code');
      const showHandle = (k) => {
        if (autoH) return k.length === 2 || k === 'e' || k === 'w' ? !(k.length === 1 && narrow) : false;
        return k.length === 2 ? tiny || !(flat || narrow) : !tiny;
      };
      // Größere Greiffläche – aber nie über die Mitte kleiner Elemente (dort soll Ziehen verschieben)
      const hit = Math.max(hs, Math.min(18 / z, Math.min(b.w, b.h) * 0.45));
      for (const [k, [px, py]] of Object.entries(pts)) {
        if (!showHandle(k)) continue;
        hm += `<rect data-handle="${k}" class="h-${k} h-hit" x="${px - hit / 2}" y="${py - hit / 2}" width="${hit}" height="${hit}" fill="transparent"/>`;
        hm += `<rect data-handle="${k}" class="h-${k}" x="${px - hs / 2}" y="${py - hs / 2}" width="${hs}" height="${hs}" rx="${2 / z}" fill="#fff" stroke="#4262ff" stroke-width="${sw}"/>`;
      }
      // Dreh-Griff schräg über der oberen rechten Ecke (Seitenmitten tragen die Griffe für schnelle Verbindungen)
      if (rotatableSel(sel)) {
        const rx = b.x + b.w + 20 / z, ry = b.y - 20 / z;
        hm += `<g data-handle="rotate" class="h-rotate"><title>${T('Drehen (Umschalt: in 15°-Schritten)')}</title><circle cx="${rx}" cy="${ry}" r="${10 / z}" fill="transparent"/>` +
          `<circle cx="${rx}" cy="${ry}" r="${6 / z}" fill="#fff" stroke="#4262ff" stroke-width="${sw}"/><path d="M${rx - 3 / z},${ry - 1 / z} A${3 / z},${3 / z} 0 1 1 ${rx},${ry + 3 / z}" fill="none" stroke="#4262ff" stroke-width="${1.2 / z}"/></g>`;
      }
      if (rot) {
        const c = centerOfBox(b);
        out += `<g transform="rotate(${rot} ${c.x} ${c.y})">${hm}</g>`;
      } else out += hm;
      if (sel.length === 1 && sel[0].type === 'table') {
        const t = safeEl(sel[0]);
        const { xs, ys, rows, cols } = tableLayout(t);
        const cs = app.cellSel && app.cellSel.id === t.id ? app.cellSel : null;
        if (cs) {
          const [r0, c0, r1, c1] = selRect(t, cs);
          if (r0 <= r1 && c0 <= c1) out += `<rect x="${xs[c0]}" y="${ys[r0]}" width="${xs[c1 + 1] - xs[c0]}" height="${ys[r1 + 1] - ys[r0]}" fill="#4262ff" fill-opacity="0.1" stroke="#4262ff" stroke-width="${2 / z}"/>`;
        }
        // Spaltenbreiten und Zeilenhöhen an den Linien ziehen
        const hw = 8 / z;
        for (let c = 1; c < cols; c++) out += `<rect data-handle="col-${c - 1}" class="tab-col" x="${xs[c] - hw / 2}" y="${t.y}" width="${hw}" height="${t.h}" fill="transparent"><title>${T('Ziehen: Spaltenbreite ändern')}</title></rect>`;
        for (let r = 1; r < rows; r++) out += `<rect data-handle="row-${r - 1}" class="tab-row" x="${t.x}" y="${ys[r] - hw / 2}" width="${t.w}" height="${hw}" fill="transparent"><title>${T('Ziehen: Zeilenhöhe ändern')}</title></rect>`;
      }
      if (!app.viewOnly && sel.length === 1 && ['sticky', 'shape', 'card', 'text', 'image'].includes(sel[0].type)) {
        // Gedreht: an der achsparallelen Hülle, die neue Form entsteht in dieser Richtung
        const b = box;
        const off = 24 / z;
        const qc = { top: [b.x + b.w / 2, b.y - off], right: [b.x + b.w + off, b.y + b.h / 2], bottom: [b.x + b.w / 2, b.y + b.h + off], left: [b.x - off, b.y + b.h / 2] };
        // Mindmap-Knoten: Auf der Seite der Unterknoten sitzt der Knopf zum Einklappen
        const kids = fold.kids.get(sel[0].id);
        const foldAt = kids?.length && !rotOf(sel[0]) ? foldSide(sel[0], kids) : null;
        for (const [k, [px, py]] of Object.entries(qc)) {
          if (k === foldAt) continue;
          out += `<g data-qc="${k}" class="qc"><circle cx="${px}" cy="${py}" r="${9 / z}" fill="#4262ff" fill-opacity="0.12"/><circle cx="${px}" cy="${py}" r="${5 / z}" fill="#fff" stroke="#4262ff" stroke-width="${1.5 / z}"/></g>`;
        }
      }
    }
  }
  // Mindmap: Knöpfe zum Ein- und Ausklappen (nicht während der Bearbeitung des Knotens)
  for (const id of fold.kids.keys()) {
    const el = getEl(id);
    if (el && (el.collapsed === true || app.sel.has(id)) && !(app.editing && app.editing.id === id)) out += foldButton(el, z);
  }
  if (hoverTarget) {
    const r = rotOf(hoverTarget);
    const b = r ? ownBox(hoverTarget) : bounds(hoverTarget);
    const floating = !hoverAnchor || !hoverAnchor.pt;
    // Im Inneren: automatisch andocken (ganze Form hervorgehoben); am Rand: fester Punkt
    let hv = `<rect x="${b.x - 4 / z}" y="${b.y - 4 / z}" width="${b.w + 8 / z}" height="${b.h + 8 / z}" fill="#4262ff" fill-opacity="${floating ? 0.12 : 0.04}" stroke="#4262ff" stroke-width="${(floating ? 2.5 : 1.5) / z}" rx="${4 / z}"/>`;
    for (const side of SIDES) {
      const p = sideAnchor({ ...b, shape: hoverTarget.type === 'shape' ? hoverTarget.shape : 'rect' }, side);
      hv += `<circle cx="${p.x}" cy="${p.y}" r="${4 / z}" fill="#4262ff"/>`;
    }
    const hc = centerOfBox(b);
    out += r ? `<g transform="rotate(${r} ${hc.x} ${hc.y})">${hv}</g>` : hv;
    if (!floating) out += `<circle cx="${hoverAnchor.pt.x}" cy="${hoverAnchor.pt.y}" r="${8 / z}" fill="#4262ff" fill-opacity="0.25" stroke="#4262ff" stroke-width="${2 / z}"/><circle cx="${hoverAnchor.pt.x}" cy="${hoverAnchor.pt.y}" r="${3 / z}" fill="#fff"/>`;
  }
  const dropEl = mindDrop && getEl(mindDrop);
  const dropNode = dropEl && ownBox(dropEl);
  if (dropNode) {
    const p = 5 / z, r = rotOf(dropEl), c = centerOfBox(dropNode);
    out += `<rect class="mind-drop" x="${dropNode.x - p}" y="${dropNode.y - p}" width="${dropNode.w + p * 2}" height="${dropNode.h + p * 2}" rx="${10 / z}" fill="#4262ff" fill-opacity="0.12" stroke="#4262ff" stroke-width="${3 / z}"${r ? ` transform="rotate(${r} ${c.x} ${c.y})"` : ''}/>`;
  }
  if (marquee) out += `<rect x="${marquee.x}" y="${marquee.y}" width="${marquee.w}" height="${marquee.h}" fill="#4262ff" fill-opacity="0.08" stroke="#4262ff" stroke-width="${1 / z}"/>`;
  if (lasso) out += `<path class="lasso" d="M${lasso.map((p) => `${p.x},${p.y}`).join(' L')} Z" fill="#4262ff" fill-opacity="0.08" stroke="#4262ff" stroke-width="${1.5 / z}" stroke-dasharray="${6 / z} ${4 / z}" stroke-linejoin="round"/>`;
  if (draftRect) out += `<rect x="${draftRect.x}" y="${draftRect.y}" width="${draftRect.w}" height="${draftRect.h}" fill="#4262ff" fill-opacity="0.06" stroke="#4262ff" stroke-width="${1.5 / z}" stroke-dasharray="${6 / z} ${4 / z}"/>`;
  const tag = (x, y, text, color = '#f03e3e') => {
    const fs = 11 / z, w = (text.length * 6.5 + 10) / z, hh = 17 / z;
    return `<rect x="${x - w / 2}" y="${y - hh / 2}" width="${w}" height="${hh}" rx="${3 / z}" fill="${color}"/><text x="${x}" y="${y + fs * 0.35}" font-size="${fs}" font-family="Helvetica, Arial, sans-serif" text-anchor="middle" fill="#fff">${escXml(text)}</text>`;
  };
  for (const g of guides) {
    if (g.axis === 'x') out += `<line x1="${g.v}" y1="${g.a}" x2="${g.v}" y2="${g.b}" stroke="#f03e3e" stroke-width="${1 / z}"/>`;
    else if (g.axis === 'y') out += `<line x1="${g.a}" y1="${g.v}" x2="${g.b}" y2="${g.v}" stroke="#f03e3e" stroke-width="${1 / z}"/>`;
    else if (g.axis === 'gapx' || g.axis === 'gapy') {
      // Abstandsmarkierung (gleiche Abstände)
      const [x1, y1, x2, y2] = g.axis === 'gapx' ? [g.a, g.v, g.b, g.v] : [g.v, g.a, g.v, g.b];
      const t = 4 / z;
      out += `<line x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}" stroke="#e64980" stroke-width="${1.5 / z}"/>`;
      out += g.axis === 'gapx'
        ? `<line x1="${x1}" y1="${y1 - t}" x2="${x1}" y2="${y1 + t}" stroke="#e64980" stroke-width="${1.5 / z}"/><line x1="${x2}" y1="${y2 - t}" x2="${x2}" y2="${y2 + t}" stroke="#e64980" stroke-width="${1.5 / z}"/>`
        : `<line x1="${x1 - t}" y1="${y1}" x2="${x1 + t}" y2="${y1}" stroke="#e64980" stroke-width="${1.5 / z}"/><line x1="${x2 - t}" y1="${y2}" x2="${x2 + t}" y2="${y2}" stroke="#e64980" stroke-width="${1.5 / z}"/>`;
      if (g.label) out += tag((x1 + x2) / 2, (y1 + y2) / 2, g.label, '#e64980');
    } else if (g.axis === 'label') out += tag(g.x, g.y, g.text, g.color || '#4262ff');
  }
  layerOverlay.innerHTML = out;
  app.emit('overlay');
}

/* ================================================================== */
/* Textbearbeitung                                                     */
/* ================================================================== */

// Kleine Hinweise erscheinen beim ersten Benutzen und danach nie wieder
function hintOnce(key, text) {
  // Tasten-Tipps helfen auf Touch-Geräten nicht
  if (matchMedia('(pointer: coarse)').matches || loadPref(key, false)) return;
  savePref(key, true);
  toast(text, 6000);
}

const navigationHint = () => hintOnce('navHint', T('Tipp: Das Mausrad zoomt, die rechte Maustaste verschiebt die Ansicht, und mit Leertaste + Ziehen greifst du die Fläche. Mehr steht in der Hilfe (?).'));

export function canEdit(el) {
  return el && (!isLocked(el) || textOpen(el)) && !el.hidden && ['sticky', 'shape', 'text', 'frame', 'connector', 'table', 'code', 'doc'].includes(el.type);
}

/** Wer kann den Titel dieser Karte direkt auf der Karte tippen? Details stehen im Dialog „Karte bearbeiten“. */
const cardTitleOpen = (el) => el.type === 'card' && !isLocked(el) && !el.hidden;

export function startEdit(id, opts = {}) {
  const el = getEl(id);
  if (el?.type === 'doc') return app.emit('openDoc', id); // lesen dürfen es alle, die es sehen
  if (el?.type === 'synced') return app.emit('openSynced', id); // geändert wird am Original
  if (!el || (app.viewOnly && !ownNote(el))) return;
  if (el.type === 'card' && !opts.isNew) return app.emit('editCard', id);
  if (el.type === 'scale') return app.emit('editScale', id);
  if (isFlipCard(el) && el.flipped) return app.emit('editBack', id);
  // Beschriftung als eigenes Textelement in derselben Gruppe (z. B. Nachrichten im Sequenzdiagramm)
  if (el.type === 'connector' && !el.label && el.groupId) {
    const txt = [...app.els.values()].find((t) => t.type === 'text' && t.groupId === el.groupId);
    if (txt) return startEdit(txt.id, opts);
  }
  if (!canEdit(el) && !cardTitleOpen(el)) return;
  if (app.editing) finishEdit();
  const field = el.type === 'frame' || el.type === 'card' ? 'title' : el.type === 'connector' ? 'label' : 'text';
  let cell = null;
  if (el.type === 'table') {
    cell = rectOf(el, ...(opts.cell || [0, 0])).slice(0, 2); // verdeckte Zellen führen zur ersten ihres Bereichs
    // Spalten mit Auswahl, Datum oder Person: passende Eingabe statt des Textfelds (table-columns.js)
    if (!opts.typed && app.cellPicker?.(el, cell)) return;
    app.cellSel = { id, r0: cell[0], c0: cell[1], r1: cell[0], c1: cell[1] };
  }
  begin();
  const first = cell ? el.cells?.[cell[0]]?.[cell[1]] ?? '' : el[field] ?? '';
  const session = app.sync.texts.open({ id, field, cell }, first, runsOf(el, field));
  app.editing = { id, field, cell, room: session.value.length, isNew: !!opts.isNew, drop: !!opts.drop, session, plain: session.value, sawRemote: false };
  session.listener = onRemoteText;
  if (cell) scheduleRender(true);
  if (el.mind) hintOnce('mindHint', T('Mindmap: Enter legt den nächsten Knoten an, Tab einen Unterknoten, Esc beendet.'));
  else if (el.type === 'sticky') hintOnce('stickyHint', T('Tipp: Tab legt die nächste Notiz daneben an, Esc beendet die Eingabe.'));
  else if (el.type === 'card') hintOnce('cardHint', T('Tipp: Enter übernimmt den Titel, Tab legt die nächste Karte an. Details stehen unter „Karte bearbeiten“.'));
  else if (cell) hintOnce('tableHint', T('Tipp: Eine Zelle mit = rechnet, zum Beispiel =SUMME(B2:B5).'));
  setSelection([id]);
  app.editing.plainRuns = session.runs;
  editor = plainEditor;
  editor.value = session.value;
  if (session.runs.length) useRich();
  editor.style.display = 'block';
  layoutEditor();
  markDirty(id);
  editor.focus();
  if (opts.selectAll !== false) editor.select();
  else editor.setSelectionRange(editor.value.length, editor.value.length);
  app.emit('editing', true);
}

// Lage eines Texts im Editor. ed: Zelle oder Feld; text: Inhalt, nach dem sich mehrzeilige Felder richten.
// Gilt auch ohne offenen Editor, damit fremde Cursor an derselben Stelle stehen wie der Text.
function editorGeometry(el, ed = app.editing, text = editor.value) {
  const z = app.view.z;
  let box, lay, align = 'center', valign = 'middle', color = '#1a1a1a';
  switch (el.type) {
    case 'sticky': {
      const pad = Math.max(8, Math.min(el.w, el.h) * 0.08);
      box = { x: el.x + pad, y: el.y + pad, w: el.w - pad * 2, h: el.h - pad * 2 };
      lay = textLayout(el, box);
      align = el.align || 'center';
      color = el.textColor || contrastText(alphaOf(el) < 1 ? shownFill(el, groundBelow(el)) : el.fill);
      break;
    }
    case 'shape':
      box = shapeTextBox(el.shape, el.x, el.y, el.w, el.h);
      lay = textLayout(el, box);
      align = el.align || 'center';
      valign = labelBelow(el.shape) ? 'top' : el.valign || 'middle';
      color = shapeTextColor(el, renderEnv());
      break;
    case 'text':
      box = { x: el.x + 4, y: el.y + 4, w: el.w - 8, h: Math.max(el.h - 8, 20) };
      lay = textLayout(el, box);
      align = el.align || 'left';
      valign = 'top';
      color = inkFor(el, el.color || '#1a1a1a');
      break;
    case 'frame': {
      const ts = Math.max(14, Math.min(48, Math.min(el.w, el.h) / 45));
      box = { x: el.x, y: el.y - ts * 1.6, w: Math.max(240, el.w / 2), h: ts * 1.5 };
      lay = { size: ts, lines: [el.title || ''], bold: true };
      align = 'left';
      color = frameTitleInk(el, el.x + 2, el.y - ts * 0.5);
      break;
    }
    case 'card': {
      // Dieselbe Stelle wie der Titel in render.js
      const pad = 14;
      box = { x: el.x + pad, y: el.y + 16 + (el.key ? 16 : 0), w: el.w - pad * 2, h: 60 };
      lay = { size: 15, bold: true, lines: wrap(text, box.w, 15, true, false, false, null, fontOf(el)) };
      align = 'left';
      valign = 'top';
      break;
    }
    case 'connector': {
      const g = connectorGeom(el, getEl) || { mid: { x: 0, y: 0 } };
      const fs = fontPx(el.fontSize, 14);
      box = { x: g.mid.x - 100, y: g.mid.y - fs, w: 200, h: fs * 2 };
      lay = { size: fs, lines: (el.label || ' ').split('\n') };
      color = el.stroke;
      break;
    }
    case 'code': {
      const m = codeMetrics(el);
      box = { x: el.x + m.gutter + m.pad, y: el.y + m.head + m.pad, w: el.w - m.gutter - m.pad * 2, h: el.h - m.head - m.pad * 2 };
      lay = { size: m.fs, lines: String(text).split('\n') };
      align = 'left';
      valign = 'top';
      color = THEMES[el.theme === 'light' ? 'light' : 'dark'].text;
      break;
    }
    case 'table': {
      const [r, c] = ed.cell;
      const { xs, ys } = tableLayout(el);
      const st = cellStyle(el, r, c);
      const [, , r1, c1] = rectOf(el, r, c);
      box = { x: xs[c] + 8, y: ys[r] + 6, w: Math.max(40, xs[c1 + 1] - xs[c] - 16), h: Math.max(st.size, ys[r1 + 1] - ys[r] - 12) };
      lay = { size: st.size, lines: wrap(text, box.w, st.size, st.bold, st.italic), bold: st.bold, italic: st.italic, underline: st.underline, strike: st.strike };
      align = st.align;
      valign = st.valign;
      color = st.color;
      break;
    }
  }
  return { box, lay, align, valign, color, z };
}

// Im formatierbaren Feld tragen die Abschnitte ihre Linien selbst: Eine Linie am Behälter ließe sich im Wort nicht aufheben
const fieldStyle = (el) => ({ ...editorStyle(el), ...(editor === richEditor ? { textDecoration: 'none' } : {}) });

export function layoutEditor() {
  const ed = app.editing;
  if (!ed) return;
  const el = getEl(ed.id);
  if (!el || !cellValid(el, ed.cell) || !fitsText(el, ed)) return abortEdit();
  Object.assign(editor.style, fieldStyle(el));
  if (editor === richEditor && !ed.composing) showRich(ed, el);
}

/** Wo ein Cursor oder eine Markierung in einem Text steht, in Bildschirmpunkten der Bühne. Null, wenn der Text nicht da ist. */
export function textCaretRects(el, target, pos, end = pos) {
  // Das Ziel kommt von anderen: Es muss zum Element passen, sonst gäbe es keine Lage zum Rechnen
  if (!el || !fitsText(el, target) || !cellValid(el, target.cell)) return null;
  const text = String((target.cell ? el.cells?.[target.cell[0]]?.[target.cell[1]] : el[target.field]) ?? '');
  const from = Math.min(pos, end, text.length), to = Math.min(Math.max(pos, end), text.length);
  const sel = document.createElement('span'), mark = document.createElement('span');
  sel.textContent = text.slice(from, to);
  Object.assign(mirror.style, editorStyle(el, target, text), { display: 'block' });
  // Ein leeres Element bricht keine Zeile um; das Zeichen ohne Breite hält die letzte, leere Zeile offen
  const runs = !target.cell && target.field === 'text' ? el.runs : null;
  if (runs?.length) {
    sel.replaceChildren(...runSpans(text, runs, el, from, to));
    mirror.replaceChildren(...runSpans(text, runs, el, 0, from), sel, mark, ...runSpans(text, runs, el, to), '\u200b');
  } else mirror.replaceChildren(text.slice(0, from), sel, mark, `${text.slice(to)}\u200b`);
  const base = stage.getBoundingClientRect();
  const rel = (r) => ({ x: r.left - base.left, y: r.top - base.top, w: r.width, h: r.height });
  // Gedrehter Text: Der Spiegel ist mitgedreht, also ist die Marke kein senkrechter Strich, sondern ein waagerechter
  const turn = (rotOf(el) - (el.type === 'shape' && textRotated(el.shape) ? 90 : 0)) * (Math.PI / 180);
  const out = { caret: rel(mark.getBoundingClientRect()), rotated: Math.abs(Math.sin(turn)) > Math.SQRT1_2, lines: from === to ? [] : [...sel.getClientRects()].map(rel) };
  mirror.style.display = 'none';
  return out;
}

// Drehung des Eingabefelds: mit dem Element um dessen Mitte, senkrechte Beschriftungen zusätzlich um die eigene Mitte
function editorTransform(el, box, height, z) {
  const vertical = el.type === 'shape' && textRotated(el.shape);
  const r = rotOf(el);
  if (!r) return { transform: vertical ? 'rotate(-90deg)' : '', transformOrigin: '' };
  const c = centerOfBox(el);
  const ox = (c.x - box.x) * z, oy = (c.y - box.y) * z;
  const own = vertical ? ` translate(${box.w * z / 2 - ox}px, ${height / 2 - oy}px) rotate(-90deg) translate(${ox - box.w * z / 2}px, ${oy - height / 2}px)` : '';
  return { transform: `rotate(${r}deg)${own}`, transformOrigin: `${ox}px ${oy}px` };
}

function editorStyle(el, ed = app.editing, text = editor.value) {
  const { box, lay, align, valign, color, z } = editorGeometry(el, ed, text);
  const p = toScreen(box.x, box.y);
  const textH = Math.max(1, lay.lines.length) * lay.size * LH;
  let padTop = 0;
  if (valign === 'middle') padTop = Math.max(0, (box.h - textH) / 2);
  else if (valign === 'bottom') padTop = Math.max(0, box.h - textH);
  return {
    left: p.x + 'px',
    top: p.y + 'px',
    width: box.w * z + 'px',
    height: Math.max(box.h, textH) * z + 'px',
    fontSize: lay.size * z + 'px',
    lineHeight: LH,
    paddingTop: padTop * z + 'px',
    textAlign: align,
    color,
    fontWeight: lay.bold ? 'bold' : 'normal',
    fontStyle: (lay.italic ?? el.italic) ? 'italic' : 'normal',
    textDecoration: [(lay.underline ?? el.underline) && 'underline', (lay.strike ?? el.strike) && 'line-through'].filter(Boolean).join(' ') || 'none',
    fontFamily: el.type === 'code' ? MONO : fontOf(el) ? fontStack(fontOf(el)) : '',
    whiteSpace: el.type === 'code' ? 'pre' : '',
    tabSize: '2',
    background: el.type === 'connector' || el.type === 'frame' ? (globalThis.ColorScheme.dark ? '#2a2b31' : '#ffffff') : 'transparent',
    ...editorTransform(el, box, Math.max(box.h, textH) * z, z),
  };
}

function cellValid(el, cell) {
  if (!cell) return true;
  return el.type === 'table' && cell[0] < el.rows && cell[1] < el.cols && Array.isArray(el.cells?.[cell[0]]);
}

// Text im Element auf den Stand der Eingabe bringen. Der Text selbst geht als Schritte (ttext) zum Server; sync.upsert
// nimmt ihn heraus, sodass nur übrig bleibt, was er nach sich zieht, etwa die Höhe.
const runsOf = (el, field) => (field === 'text' ? el.runs || [] : []);

function showEditedText(ed, el, value) {
  if (ed.cell) {
    setEl(TableOps.applyPatch(el, { cells: [[ed.cell[0], ed.cell[1], value]] }), false);
    scheduleRender(true);
    return;
  }
  setEl(autoHeight(withRuns({ ...el, [ed.field]: value }, ed.field, ed.session.runs)));
}

onEditor('input', (e) => {
  const ed = app.editing;
  if (!ed) return;
  // Rückgängig markiert, was replaceLines ersetzt hat, also die ganze Liste. Der nächste Buchstabe würde sie überschreiben.
  if (ed.replaced && /^history/.test(e.inputType) && editor === plainEditor) editor.setSelectionRange(editor.selectionEnd, editor.selectionEnd);
  const el = getEl(ed.id);
  if (!el || !cellValid(el, ed.cell)) return abortEdit();
  ed.dirty = true;
  // Während einer Silbenkomposition (z. B. Japanisch) bleibt das Feld unangetastet; übertragen wird das Ergebnis
  if (!ed.composing) {
    if (tooLong(ed.session.value, editor.value)) {
      const { value } = ed.session, caret = clamp(editor.selectionStart - (editor.value.length - value.length), 0, value.length);
      writeEditor(value, caret, caret);
      return;
    }
    const ops = ed.session.type(editor.value, editor.selectionStart);
    showEditedText(ed, el, ed.session.value);
    noteStep(ed, 'type');
    if (ops.length) app.emit('textmoved', { id: ed.id, field: ed.field, cell: ed.cell, ops });
  }
  layoutEditor();
});

onEditor('compositionstart', () => {
  const ed = app.editing;
  if (!ed) return;
  ed.composing = { shown: editor.value, held: [] };
});

onEditor('compositionend', () => endComposition(app.editing));

// Nicht jeder Weg ins Feld lässt sich vorher aufhalten (Silbenkomposition, Diktat, Tab). Was zu lang würde, kommt nicht in den Text, und die Person erfährt es.
function tooLong(now, next) {
  const max = editorMax();
  if (next.length <= max || next.length <= now.length) return false;
  const lost = typedInto(now, next);
  if (lost.length > KEEP_MIN) offerLost(lost);
  else tellMax(max);
  return true;
}

// Mehr als ein paar Zeichen tippt niemand gern noch einmal: zum Kopieren zeigen
// why: 'long', 'odd', 'refused', 'gone' oder ein eigener Satz, warum der Text hier steht
const offers = new Map(); // offene Dialoge → Text
export function offerLost(lost, why = 'long', onClose) {
  const title = !['long', 'odd', 'refused'].includes(why) ? T('Dein Text zum Kopieren') : T('Nicht übernommener Text');
  const area = h('textarea', { rows: 8, readonly: true, class: 'lost-text', 'aria-label': title, onfocus: () => area.select() }, lost);
  const m = onceDialog(title, h('div', { class: 'form' },
    h('p', {}, why === 'odd' ? T('Der Text enthielt Zeichen, die sich nicht speichern lassen. Kopiere hier, was du behalten möchtest.')
      : why === 'refused' ? T('Dein Text ließ sich nicht vollständig übernehmen, etwa weil jemand das Element gelöscht, verborgen oder gesperrt hat. Kopiere hier, was du behalten möchtest.')
        : why === 'gone' ? T('Die Stelle, an der du geschrieben hast, ist nicht mehr zu sehen. Kopiere hier, was du behalten möchtest.')
          : why === 'long' ? T('Damit wäre der Text zu lang geworden. Kopiere hier, was du behalten möchtest.') : why), area,
    h('div', { class: 'form-actions' }, h('button', { type: 'button', class: 'btn', onclick: () => m.leave() }, T('Schließen')),
      h('button', { type: 'button', class: 'btn primary', onclick: async () => (await copyText(lost)) && m.keep() }, T('Kopieren')))), T('Den Text gibt es danach nicht mehr.'), () => {
    offers.delete(m);
    onClose?.();
  });
  offers.set(m, lost);
}
// Lädt die Seite von selbst neu, steht nicht Kopiertes danach wieder da
app.on('drafts', (list) => {
  for (const [m, text] of offers) if (!m.kept()) list.push(text);
});

// Der Server lehnt ab, wenn andere gleichzeitig geschrieben haben und es zusammen zu viel wird, wenn sich ein Zeichen nicht speichern lässt und wenn das Element
// inzwischen gesperrt ist
app.on('textLost', (target, lost, value, server) => {
  const keep = worthKeeping(lost, value, server, maxOf(target));
  if (keep) offerLost(keep.text, keep.why);
});

function endComposition(ed) {
  if (!ed?.composing) return;
  const { shown, held } = ed.composing;
  ed.composing = null;
  const own = TextOps.diff(shown, editor.value, editor.selectionStart);
  const [mine] = TextOps.transform(own, held);
  const steps = tooLong(ed.session.value, TextOps.apply(ed.session.value, mine)) ? [] : mine;
  const caret = TextOps.mapPos(editor.selectionStart, held);
  if (steps.length) ed.session.push(steps);
  noteStep(ed, 'type');
  writeEditor(ed.session.value, caret, caret);
  const el = getEl(ed.id);
  if (el && cellValid(el, ed.cell)) showEditedText(ed, el, ed.session.value);
}

/** Dialog ändert den Text, der gerade im Editor offen ist: Das läuft wie Getipptes, ein anderer Weg nähme ihn nicht zum Server (TextSessions.mask). */
export function typeIntoEdit(id, field, text) {
  const ed = app.editing;
  if (ed?.id !== id || ed.field !== field || ed.cell) return false;
  endComposition(ed);
  editor.value = text;
  editor.dispatchEvent(new Event('input'));
  return true;
}

/**
 * Text eines Elements ohne Editor ändern (Suchen und Ersetzen). Das läuft wie Getipptes als Eingabeschritte über den Text-Abgleich:
 * Was andere gleichzeitig in denselben Text schreiben, bleibt erhalten, auch wenn es den Server vor diesen Schritten erreicht.
 * target: { field } oder { cell: [r, c] }. steps(text) liefert die Schritte (TextOps) für den aktuellen eigenen Stand.
 * Gehört in eine Transaktion (act): Dann nimmt Rückgängig die Änderung zurück, und nur sie (siehe withOwnChanges, tableUndoPatch).
 * Liefert, ob sich etwas geändert hat. Ein offener Editor auf demselben Text muss vorher beendet sein.
 */
export function stepText(id, target, steps) {
  const el = getEl(id);
  const cell = target.cell || null;
  const field = cell ? 'text' : target.field;
  if (!el || el.hidden || !cellValid(el, cell)) return false;
  const ed = app.editing;
  if (ed && ed.id === id && (cell ? ed.cell?.[0] === cell[0] && ed.cell?.[1] === cell[1] : !ed.cell && ed.field === field)) return false;
  const now = cell ? el.cells[cell[0]][cell[1]] ?? '' : el[field] ?? '';
  const session = app.sync.texts.open({ id, field, cell }, String(now), runsOf(el, field));
  let ops = steps(session.value) || [];
  // Der Aufrufer zählt mit, was nicht ging, und sagt es
  const next = TextOps.apply(session.value, ops);
  if (next.length > Math.max(maxOf({ field, cell }), session.value.length)) ops = [];
  if (ops.length) {
    session.push(ops);
    showEditedText({ field, cell, session }, el, session.value);
  }
  app.sync.texts.close(session);
  return ops.length > 0;
}

/**
 * Neuen Stand eines Elements schreiben, seine Texte dabei als Eingabeschritte: Als ganzes Feld überschrieben sie, was andere kurz vorher dazuschrieben
 * und hier noch nicht angekommen ist. Eine andere Elementart, Text über der Grenze und Änderungen, die auf einer noch unbestätigten ganzen Änderung
 * beruhen, gehen im Ganzen. Kein Editor darf darauf offen sein.
 */
function setWithText(next) {
  const cur = getEl(next.id), rest = { ...next }, steps = [], whole = [];
  if (cur && !mayWrite(cur)) return;
  for (const field of TEXT_KEYS) {
    const [now, text] = [cur?.[field] ?? '', next[field] ?? ''];
    if (now === text && (field !== 'text' || TextRuns.equal(cur?.runs, next.runs))) continue;
    if (!cur || cur.hidden || cur.type !== next.type || !fitsText(cur, { field }) || !app.sync.textSettled({ id: next.id, field }) || typeof now !== 'string' || typeof text !== 'string' || text.length > Math.max(maxOf({ field }), now.length)) {
      whole.push(field);
      continue;
    }
    if (field in cur) rest[field] = cur[field];
    else delete rest[field];
    withRuns(rest, field, cur.runs || []);
    steps.push([field, text]);
  }
  setEl(rest);
  // Erst danach: Beim Umwandeln fragt setEl die Sitzung noch, welchen Text der Server kennt
  if (whole.length) app.sync.texts.forgetClosed(next.id, (t) => cur?.type !== next.type || whole.includes(t.field));
  for (const [field, text] of steps) {
    const session = app.sync.texts.open({ id: next.id, field, cell: null }, String(getEl(next.id)[field] ?? ''), runsOf(getEl(next.id), field));
    const ops = TextOps.diff(session.value, text);
    if (ops.length) session.push(ops);
    const fmt = field === 'text' ? TextRuns.diff(session.runs, next.runs || [], text.length) : [];
    if (fmt.length) session.format(fmt);
    showEditedText({ field, cell: null, session }, getEl(next.id), session.value);
    app.sync.texts.close(session);
  }
}

/* ---------------- Einzelne Wörter formatieren ---------------- */

const TextRuns = globalThis.TextRuns;
const stateOf = (ed) => ({ text: ed.session.value, runs: ed.session.runs });
const noteStep = (ed, kind) => ed.history?.note(stateOf(ed), kind);

// Bildschirmtastaturen arbeiten in formatierbaren Feldern je nach Browser unterschiedlich. Reine Fingerbedienung behält darum das
// gewöhnliche Feld: Formatierung bleibt erhalten und wandert mit, einzelne Wörter formatiert man dort nicht.
const touchOnly = matchMedia('(pointer: coarse)').matches && !matchMedia('(any-pointer: fine)').matches;

function wordsOpen() {
  const ed = app.editing;
  const el = ed && getEl(ed.id);
  return el && !touchOnly && !ed.cell && !ed.composing && ed.field === 'text' && RUN_TYPES.has(el.type) && !(el.type === 'shape' && sectionedText(el.shape)) ? { ed, el } : null;
}

function showRich(ed, el) {
  richEditor.show(ed.session.value, ed.session.runs, { bold: !!el.bold, italic: !!el.italic, underline: !!el.underline, strike: !!el.strike });
}

// Nur ein Teil des Textes ist markiert. Ist es der ganze (auch gleich nach dem Öffnen), gilt Formatieren dem Element: So zeigt die Leiste
// es auch ohne Editor richtig an, und „Format übertragen“ nimmt es mit.
const partMarked = (ed) => editor.selectionStart !== editor.selectionEnd && editor.selectionEnd - editor.selectionStart < ed.session.value.length;

// Auf das formatierbare Feld wechseln, Markierung und Fokus gehen mit
function useRich() {
  const open = editor === plainEditor && wordsOpen();
  if (!open) return;
  const { ed, el } = open;
  const { selectionStart, selectionEnd } = plainEditor;
  const focused = document.activeElement === plainEditor;
  const now = stateOf(ed);
  ed.history = new EditHistory({ text: ed.plain, runs: ed.plainRuns });
  ed.history.note(now, 'type');
  ed.history.kind = '';
  editor = richEditor;
  showRich(ed, el);
  richEditor.setAttribute('aria-label', T('Text'));
  Object.assign(richEditor.style, fieldStyle(el), { display: 'block' });
  richEditor.setSelectionRange(selectionStart, selectionEnd);
  if (focused) richEditor.focus({ preventScroll: true });
  plainEditor.style.display = 'none';
}

function stepHistory(dir) {
  const ed = app.editing;
  const step = ed?.history?.take(dir, stateOf(ed));
  if (!step) return;
  const { selectionEnd } = editor;
  ed.dirty = true;
  if (step.ops.length) ed.session.push(step.ops);
  if (step.fmt.length) ed.session.format(step.fmt);
  const last = step.ops[step.ops.length - 1];
  const caret = last ? last.p + (last.i?.length || 0) : selectionEnd;
  const el = getEl(ed.id);
  if (!el) return;
  showEditedText(ed, el, ed.session.value);
  layoutEditor();
  writeEditor(ed.session.value, caret, caret);
  if (step.ops.length) app.emit('textmoved', { id: ed.id, field: ed.field, cell: ed.cell, ops: step.ops });
  app.emit('selection');
}
richEditor.addEventListener('history', (e) => stepHistory(e.detail));

const RUN_KEYS = { bold: 'b', italic: 'i', underline: 'u', strike: 'x', textColor: 'c', color: 'c' };

/** Aussehen der markierten Wörter ({ bold, italic, underline, strike, color, mark }) oder null, wenn keine einzelnen markiert sind. */
export function wordStyle() {
  const open = wordsOpen();
  if (!open || !partMarked(open.ed)) return null;
  const { ed, el } = open;
  const list = TextRuns.slices(ed.session.runs, editor.selectionStart, editor.selectionEnd);
  const all = (k, own) => list.every((r) => r[k] ?? !!own);
  const one = (k) => (list.every((r) => r[k] === list[0][k]) ? list[0][k] : undefined);
  return {
    bold: all('b', el.bold), italic: all('i', el.italic), underline: list.every((r) => r.u ?? (!!el.underline || !!r.l)), strike: all('x', el.strike),
    color: one('c'), mark: one('h'), link: one('l'),
  };
}

/** Markierte Wörter formatieren; set mit den Angaben aus text-runs.js. Liefert false, wenn keine einzelnen markiert sind. */
export function formatWords(set) {
  const open = wordsOpen();
  if (!open || !partMarked(open.ed) || open.el.locked) return false;
  const { ed, el } = open;
  const own = { b: !!el.bold, i: !!el.italic, u: !!el.underline, x: !!el.strike };
  // Wie das ganze Element: keine eigene Angabe nötig. Bei Links ist „nicht unterstrichen“ dagegen eine Angabe.
  const fmt = Object.fromEntries(Object.entries(set).map(([k, v]) => [k, k !== 'u' && own[k] === v ? null : v]));
  useRich();
  const { selectionStart: a, selectionEnd: b } = editor;
  ed.dirty = true;
  ed.session.format([{ p: a, n: b - a, set: fmt }]);
  noteStep(ed, 'format');
  showEditedText(ed, getEl(ed.id), ed.session.value);
  layoutEditor();
  app.emit('selection');
  return true;
}

// Einfügen beim Schreiben: Bringt die Zwischenablage formatierte Wörter mit, kommen sie mit in den Text. Alles andere macht das Feld selbst.
onEditor('paste', (e) => {
  const open = wordsOpen();
  if (!open || open.el.locked || !e.clipboardData) return;
  const text = e.clipboardData.getData('text/plain').replace(/\r\n?/g, '\n').replace(/\u00a0/g, ' ');
  const runs = text ? runsFromClipboard(e.clipboardData, text) : [];
  if (!runs.length) return;
  e.preventDefault();
  if (!hasRoom(editor, text.length, editorMax())) return;
  const { ed, el } = open;
  useRich();
  const { selectionStart: a, selectionEnd: b } = editor;
  const ops = [...(b > a ? [{ p: a, d: b - a }] : []), { p: a, i: text }];
  ed.dirty = true;
  ed.session.push(ops);
  ed.session.format(runs.map(({ s, e: end, ...set }) => ({ p: a + s, n: end - s, set })));
  noteStep(ed, 'paste');
  showEditedText(ed, el, ed.session.value);
  layoutEditor();
  writeEditor(ed.session.value, a + text.length, a + text.length);
  app.emit('textmoved', { id: ed.id, field: ed.field, cell: ed.cell, ops });
});

/** Textmarker für den ganzen Text der ausgewählten Elemente; color null entfernt ihn */
export function markWhole(color) {
  act(() => {
    for (const el of selectedEls()) if (RUN_TYPES.has(el.type) && !isLocked(el)) setRunsOf(el, { h: color });
  });
  if (app.editing) layoutEditor();
  app.emit('selection');
}

function setRunsOf(el, set) {
  const text = String(el.text || '');
  if (!text) return;
  const fmt = [{ p: 0, n: text.length, set }];
  const ed = app.editing;
  if (ed?.id === el.id && ed.field === 'text' && !ed.cell) {
    ed.session.format(fmt);
    noteStep(ed, 'format');
    if (ed.session.runs.length) useRich();
    showEditedText(ed, el, ed.session.value);
  } else formatClosed(el, () => fmt);
}

/**
 * Formatierung ohne Editor ändern. Sie geht wie beim Schreiben als Schritte zum Server: Als ganzes Feld träfe sie falsche Wörter,
 * sobald andere gleichzeitig tippen. make(runs, länge) liefert die Formatschritte für den eigenen Stand.
 */
function formatClosed(el, make) {
  const target = { id: el.id, field: 'text', cell: null };
  const session = app.sync.texts.open(target, String(el.text || ''), el.runs || []);
  const fmt = make(session.runs, session.value.length);
  if (fmt.length) session.format(fmt);
  showEditedText({ ...target, session }, el, session.value);
  app.sync.texts.close(session);
}

/** Das ganze Element formatieren: Dieselbe Angabe an einzelnen Wörtern entfällt, sonst bliebe es dort scheinbar wirkungslos. */
export function restyle(el, patch) {
  const next = autoHeight({ ...el, ...patch });
  const set = {};
  if (el.runs?.length) for (const [k, short] of Object.entries(RUN_KEYS)) if (k in patch) set[short] = null;
  setEl(next);
  if (Object.keys(set).length) setRunsOf(next, set);
}

// Die Leiste zeigt den Stand der markierten Wörter
let shownStyle = 'null';
document.addEventListener('selectionchange', () => {
  if (!app.editing || document.activeElement !== editor) return;
  const now = JSON.stringify(wordStyle());
  if (now === shownStyle) return;
  shownStyle = now;
  app.emit('wordstyle');
});

function writeEditor(value, from, to) {
  if (editor.value !== value) editor.value = value;
  editor.setSelectionRange(from, to);
}

// Jemand anders hat in denselben Text geschrieben; ops gelten für die bisher angezeigte Fassung
function onRemoteText(ops, before, runsBefore = []) {
  const ed = app.editing;
  if (!ed) return;
  ed.sawRemote = true;
  ed.room = Math.max(ed.room, ed.session.server.length);
  // Stand ohne die eigene Eingabe mitführen: Rückgängig nimmt später nur sie heraus
  const [mine] = TextOps.transform(ops, TextOps.diff(before, ed.plain));
  const at = TextOps.apply(before, ops);
  const theirFmt = TextRuns.diff(TextRuns.map(runsBefore, ops, before), ed.session.runs, at.length);
  ed.plainRuns = TextRuns.map(ed.plainRuns, mine, ed.plain);
  ed.plain = TextOps.apply(ed.plain, mine);
  if (theirFmt.length) ed.plainRuns = TextRuns.format(ed.plainRuns, TextRuns.mapFmt(theirFmt, TextOps.diff(at, ed.plain)), ed.plain.length);
  ed.history?.others(ops, stateOf(ed));
  if (ed.composing) {
    ed.composing.held.push(...ops);
    return;
  }
  // Ein Bezug, der gerade per Klick oder Ziehen in die Formel kommt, bleibt an seiner Stelle
  if (drag?.mode === 'formula') {
    drag.pick.start = TextOps.mapPos(drag.pick.start, ops, true);
    drag.pick.end = TextOps.mapPos(drag.pick.end, ops, true);
  }
  const { selectionStart, selectionEnd } = editor;
  writeEditor(ed.session.value, TextOps.mapPos(selectionStart, ops), TextOps.mapPos(selectionEnd, ops));
  const el = getEl(ed.id);
  if (el?.type === 'text' || (el && !ed.cell && !TextRuns.equal(el.runs, ed.session.runs))) showEditedText(ed, el, ed.session.value); // Die Höhe richtet sich nach dem Text
  if (ed.session.runs.length) useRich();
  app.emit('textmoved', { id: ed.id, field: ed.field, cell: ed.cell, ops });
  requestAnimationFrame(layoutEditor);
}

/* ---------------- Listen beim Tippen ---------------- */

// Notizen, Texte und Formen: „- “ und „* “ am Zeilenanfang werden zum Aufzählungszeichen, „1. “ beginnt eine nummerierte Liste. Enter setzt
// die Liste fort, Enter im leeren Punkt beendet sie, Tab und Umschalt+Tab ändern die Ebene. Alles bleibt Klartext (listItem in util.js) und
// geht als Eingabe in das Textfeld: So läuft es über das gemeinsame Tippen, und Strg+Z im Textfeld nimmt es zurück.
// Nicht in Mindmaps (Enter und Tab legen dort Knoten an) und nicht in Formen mit Abschnitten (UML: „- name“ heißt dort privat).
const listsIn = (el) => !!el && ['sticky', 'shape', 'text'].includes(el.type) && !el.mind && !(el.type === 'shape' && sectionedText(el.shape));

const lineStartAt = (v, pos) => v.lastIndexOf('\n', pos - 1) + 1;
const lineEndAt = (v, pos) => {
  const e = v.indexOf('\n', pos);
  return e < 0 ? v.length : e;
};

// Zusammenhängende Listenzeilen um den Bereich [from, to]: [Anfang, Ende] als Zeichenstellen
function listBlock(v, from, to) {
  let a = lineStartAt(v, from), b = lineEndAt(v, to);
  while (a > 0) {
    const s = lineStartAt(v, a - 1);
    if (!listItem(v.slice(s, a - 1))) break;
    a = s;
  }
  while (b < v.length) {
    const e = lineEndAt(v, b + 1);
    if (!listItem(v.slice(b + 1, e))) break;
    b = e;
  }
  return [a, b];
}

const itemLine = (level, item, num = item.num) => `${LIST_INDENT.repeat(level)}${num === null ? BULLETS[level] : `${num}${item.sep}`} ${item.text}`;

// Nummern einer Liste fortlaufend: je Ebene weiterzählen, eine höhere Ebene beginnt die tieferen neu. Die erste Nummer einer Ebene bleibt.
function renumber(lines) {
  const counters = [];
  return lines.map((l) => {
    const it = listItem(l);
    if (!it) {
      counters.length = 0;
      return l;
    }
    counters.length = it.level + 1;
    if (it.num === null) {
      counters[it.level] = undefined;
      return l;
    }
    const n = counters[it.level] === undefined ? it.num : counters[it.level] + 1;
    counters[it.level] = n;
    return n === it.num ? l : itemLine(it.level, it, n);
  });
}

// Stelle in einer umgeschriebenen Zeile: hinter dem Listenzeichen bleibt sie beim selben Zeichen des Texts
function mapInLine(oldLine, newLine, col) {
  const a = listItem(oldLine)?.prefix.length ?? 0, b = listItem(newLine)?.prefix.length ?? 0;
  return col >= a ? b + col - a : Math.min(col, b);
}

// Bereich [a, b] des Editors durch Zeilen ersetzen, als Eingabe. caret: [Zeile, Spalte] je Ende der Auswahl im neuen Text.
function replaceLines(a, b, lines, sel) {
  const text = lines.join('\n');
  if (tooLong(editor.value, editor.value.slice(0, a) + text + editor.value.slice(b))) return;
  const at = ([row, col]) => a + lines.slice(0, row).reduce((n, l) => n + l.length + 1, 0) + Math.min(col, lines[row].length);
  editor.setSelectionRange(a, b);
  const before = editor.value;
  const ed = app.editing;
  if (before.slice(a, b) !== text && ed.session.runs.length && ed.session.value === before) {
    const ops = lineSteps(before.slice(a, b).split('\n'), lines).map((o) => ({ ...o, p: o.p + a }));
    ed.dirty = true;
    ed.session.push(ops);
    showEditedText(ed, getEl(ed.id), ed.session.value);
    noteStep(ed, 'list');
    app.emit('textmoved', { id: ed.id, field: ed.field, cell: ed.cell, ops });
    layoutEditor();
    writeEditor(ed.session.value, at(sel[0]), at(sel[1]));
    return;
  }
  if (before.slice(a, b) !== text) {
    if (editor === plainEditor) {
      ed.replaced = true;
      document.execCommand('insertText', false, text);
    }
    // Fällt execCommand aus (ältere Browser; manche tun bei leerem Text nichts), geht es ohne Rückgängig im Textfeld.
    // Maßgeblich ist der Inhalt, nicht der Rückgabewert: Sonst würde im Zweifel zweimal ersetzt.
    if (editor.value === before) {
      editor.setRangeText(text, a, b, 'end');
      editor.dispatchEvent(new Event('input'));
    }
  }
  editor.setSelectionRange(at(sel[0]), at(sel[1]));
}

function listKey(e, ed) {
  if (e.ctrlKey || e.metaKey || e.altKey || ed.cell || ed.field !== 'text' || !listsIn(getEl(ed.id))) return false;
  const v = editor.value;
  const { selectionStart: s0, selectionEnd: s1 } = editor;
  const ls = lineStartAt(v, s0);
  const line = v.slice(ls, lineEndAt(v, s0));
  const item = listItem(line);
  const col = s0 - ls;
  if (e.key === ' ' && s0 === s1) {
    // „- “ bzw. „* “ am Zeilenanfang (auch eingerückt): Aufzählungszeichen der Ebene
    const m = /^((?: {2}){0,2})[-*]$/.exec(v.slice(ls, s0));
    if (!m) return false;
    const level = m[1].length / 2;
    const rest = v.slice(s0, lineEndAt(v, s0));
    replaceLines(ls, ls + line.length, [`${m[1]}${BULLETS[level]} ${rest}`], [[0, m[1].length + 2], [0, m[1].length + 2]]);
    return true;
  }
  if (e.key === 'Enter' && !e.shiftKey && s0 === s1 && item && col >= item.prefix.length) {
    if (!item.text.trim()) {
      // Leerer Punkt: eine Ebene zurück, auf der obersten Ebene endet die Liste
      const out = item.level ? itemLine(item.level - 1, item, item.num === null ? null : 1) : '';
      const [a, b] = listBlock(v, s0, s0);
      const lines = v.slice(a, b).split('\n');
      const row = v.slice(a, ls).split('\n').length - 1;
      lines[row] = out;
      const done = item.level ? renumber(lines) : lines;
      const c = listItem(done[row])?.prefix.length ?? 0;
      replaceLines(a, b, done, [[row, c], [row, c]]);
      return true;
    }
    const [a, b] = listBlock(v, s0, s0);
    const next = `${LIST_INDENT.repeat(item.level)}${item.num === null ? item.marker : `${item.num + 1}${item.sep}`} `;
    const lines = renumber(`${v.slice(a, s0)}\n${next}${v.slice(s0, b)}`.split('\n'));
    const row = v.slice(a, s0).split('\n').length;
    const c = listItem(lines[row])?.prefix.length ?? 0;
    replaceLines(a, b, lines, [[row, c], [row, c]]);
    return true;
  }
  if (e.key === 'Backspace' && s0 === s1 && item && col === item.prefix.length) {
    // Rücktaste direkt hinter dem Zeichen: eine Ebene zurück bzw. Listenzeichen entfernen
    const [a, b] = listBlock(v, s0, s0);
    const lines = v.slice(a, b).split('\n');
    const row = v.slice(a, ls).split('\n').length - 1;
    lines[row] = item.level ? itemLine(item.level - 1, item, item.num === null ? null : 1) : item.text;
    const done = renumber(lines);
    const c = listItem(done[row])?.prefix.length ?? 0;
    replaceLines(a, b, done, [[row, c], [row, c]]);
    return true;
  }
  if (e.key === 'Tab') {
    const [a, b] = listBlock(v, s0, s1);
    const old = v.slice(a, b).split('\n');
    const r0 = v.slice(a, s0).split('\n').length - 1, r1 = v.slice(a, s1).split('\n').length - 1;
    if (!old.slice(r0, r1 + 1).some(listItem)) return false;
    const lines = old.slice();
    for (let r = r0; r <= r1; r++) {
      const it = listItem(lines[r]);
      if (!it) continue;
      const level = clamp(it.level + (e.shiftKey ? -1 : 1), 0, MAX_LIST_LEVEL - 1);
      // Neue Ebene: Aufzählungszeichen der Ebene, Nummern zählen dort von vorn (renumber schließt an Vorgänger an)
      if (level !== it.level) lines[r] = itemLine(level, it, it.num === null ? null : 1);
    }
    const done = renumber(lines);
    const pos = (row, p) => [row, mapInLine(old[row], done[row], p - (a + old.slice(0, row).reduce((n, l) => n + l.length + 1, 0)))];
    replaceLines(a, b, done, [pos(r0, s0), pos(r1, s1)]);
    return true;
  }
  return false;
}

onEditor('keydown', (e) => {
  e.stopPropagation();
  // Enter und Esc bestätigen hier nur die Silbenkomposition, nicht die Eingabe
  if (composing(e)) return;
  const ed = app.editing;
  if (!ed) return;
  // Neue Mindmap-Knoten und Tab-Notizen: Leer weiterzugehen ergäbe nur eine Kette leerer Objekte
  const blank = () => ed.drop && !String(getEl(ed.id)?.[ed.field] ?? '').trim();
  if ((e.ctrlKey || e.metaKey) && !e.altKey && e.key.toLowerCase() === 'k') {
    e.preventDefault();
    finishEdit();
    app.emit('openPalette');
    return;
  }
  if (styleKey(e)) {
    e.preventDefault();
    toggleTextStyle(styleKey(e));
    return;
  }
  if (editor === richEditor && (e.ctrlKey || e.metaKey) && !e.altKey && ['z', 'y'].includes(e.key.toLowerCase())) {
    e.preventDefault();
    stepHistory(e.key.toLowerCase() === 'y' || e.shiftKey ? 1 : -1);
    return;
  }
  if (listKey(e, ed)) {
    e.preventDefault();
    return;
  }
  if (e.key === 'Escape' || (e.key === 'Enter' && (e.ctrlKey || e.metaKey))) {
    e.preventDefault();
    finishEdit();
  } else if (e.key === 'Enter' && (ed.field === 'title')) {
    e.preventDefault();
    finishEdit();
  } else if (e.key === 'Enter' && ed.cell && !e.shiftKey) {
    // Wie in einer Tabellenkalkulation: Enter übernimmt und geht eine Zeile tiefer, Umschalt+Enter macht einen Zeilenumbruch
    e.preventDefault();
    const [r, c] = ed.cell, t = getEl(ed.id);
    finishEdit();
    const below = rectOf(t, r, c)[2] + 1;
    const next = below < t.rows ? below : r;
    app.cellSel = { id: t.id, r0: next, c0: c, r1: next, c1: c };
    app.emit('selection');
    scheduleRender(true);
  } else if (e.key === 'Tab') {
    e.preventDefault();
    const el = getEl(ed.id);
    if (el && el.type === 'code') {
      // Einrückung statt Fokuswechsel; Umschalt nimmt in der Zeile der Einfügemarke eine Stufe zurück
      if (!e.shiftKey) return void document.execCommand('insertText', false, '  ');
      const { selectionStart: s0, selectionEnd: s1 } = editor, ls = lineStartAt(editor.value, s0);
      const n = /^ {0,2}/.exec(editor.value.slice(ls))[0].length;
      if (!n) return;
      editor.setSelectionRange(ls, ls + n);
      document.execCommand('delete');
      editor.setSelectionRange(Math.max(ls, s0 - n), Math.max(ls, s1 - n));
    } else if (el && el.type === 'table') {
      finishEdit();
      let [r, c] = ed.cell;
      // Verdeckte Zellen überspringen: Jeder verbundene Bereich kommt einmal an die Reihe
      do {
        c += e.shiftKey ? -1 : 1;
        if (c >= el.cols) { c = 0; r = (r + 1) % el.rows; }
        if (c < 0) { c = el.cols - 1; r = (r - 1 + el.rows) % el.rows; }
      } while (isCovered(el, r, c));
      startEdit(el.id, { cell: [r, c] });
    } else if (el && el.mind) {
      if (blank()) return;
      finishEdit();
      mindAddChild(el);
    } else if (el && (el.type === 'sticky' || el.type === 'shape' || el.type === 'card') && !el.locked) {
      if (!String(el[ed.field] ?? '').trim()) return;
      finishEdit();
      addNextTo(el);
    }
  } else if (e.key === 'Enter' && !e.shiftKey && getEl(ed.id)?.mind) {
    e.preventDefault();
    if (blank()) return;
    const el = getEl(ed.id);
    finishEdit();
    mindAddSibling(el);
  }
});

// Wer in der Kontextleiste formatiert, schreibt danach weiter: Menüs, Farbwahl und Dialoge dieser Leiste beenden die Eingabe nicht
const KEEPS_EDIT = '#ctxbar, .popover, .modal-back';
onEditor('blur', () => setTimeout(() => {
  if (app.editing && document.activeElement !== editor && !document.activeElement?.closest?.(KEEPS_EDIT)) finishEdit();
}, 0));
// Ein Menü gibt den Fokus an seinen Knopf zurück, die Eingabe geht aber im Editor weiter. Die Einfügestelle hält das Textfeld selbst.
$('#ctxbar').addEventListener('focusin', () => app.editing && editor.focus({ preventScroll: true }));

export function finishEdit() {
  const ed = app.editing;
  if (!ed) return;
  // Offene Silbenkomposition gehört zum Text: Sonst wäre das Wort weg, bei einer neuen Notiz sogar die ganze Notiz
  endComposition(ed);
  const el = getEl(ed.id);
  const keep = el?.type === 'card' && ed.created && newCardInUse(el, ed.created);
  if (el && !keep && ((el.type === 'text' && !el.locked) || ed.drop) && !String(el[ed.field] || '').trim()) {
    deleteEls([el.id]);
    // Für den verworfenen Knoten beiseitegeschobene Äste kehren zurück
    for (const [id, at] of ed.pushed || []) {
      const cur = getEl(id);
      if (cur) setEl(cur.type === 'connector' ? { ...at, ...cur, waypoints: at.waypoints } : { ...cur, ...at });
    }
  }
  cancelEditUI();
  commit();
  if (ed.created) commit();
}

// Bearbeitung von außen beendet (Element gelöscht o. Ä.): Oberfläche schließen und die in startEdit
// geöffnete Transaktion abschließen, damit die Undo-Historie nicht hängen bleibt
export function abortEdit() {
  const ed = app.editing;
  if (!ed) return;
  cancelEditUI();
  commit();
  if (ed.created) commit();
}

// Anlegen und erste Eingabe sind ein Schritt: Rückgängig nimmt beides zusammen zurück, und ein leer verworfenes Objekt
// hinterlässt keinen Eintrag im Verlauf
function createAndEdit(id, make, drop = true) {
  begin();
  const pushed = make();
  startEdit(id, { isNew: true, drop });
  if (app.editing?.id === id) Object.assign(app.editing, { created: clone(getEl(id)), pushed });
  else commit();
}

/** Neues Element, dessen Eingabe gleich beginnt. Bleibt sie leer, behält es seinen Platz. */
export function addAndType(el) {
  createAndEdit(el.id, () => {
    setEl(el);
    setSelection([el.id]);
  }, false);
}

function cancelEditUI() {
  const ed = app.editing;
  app.editing = null;
  const now = ed && getEl(ed.id);
  if (ed) {
    // Rückgängig setzt auf den Stand ohne die eigene Eingabe zurück, nicht auf den vor dem Tippen
    const b = ed.sawRemote && (!now || fitsText(now, ed)) && tx?.before.get(ed.id);
    if (b && ed.cell) {
      if (b.cells?.[ed.cell[0]]) b.cells[ed.cell[0]][ed.cell[1]] = ed.plain;
    } else if (b) withRuns(Object.assign(b, { [ed.field]: ed.plain }), ed.field, ed.plainRuns);
    app.sync.texts.close(ed.session);
  }
  editor.style.display = 'none';
  editor.blur();
  editor = plainEditor;
  if (ed) markDirty(ed.id);
  scheduleRender(true);
  app.emit('editing', false);
}

/* ================================================================== */
/* Mindmap                                                             */
/* ================================================================== */

const BRANCH_COLORS = ['#4262ff', '#12b886', '#f59f00', '#e64980', '#7048e8', '#1098ad', '#f03e3e'];

function mindParent(node) {
  for (const el of app.els.values()) if (el.type === 'connector' && el.mind && el.to.id === node.id) return getEl(el.from.id);
  return null;
}

function mindChildren(node) {
  const out = [];
  for (const el of app.els.values()) if (el.type === 'connector' && el.mind && el.from.id === node.id && getEl(el.to.id)) out.push(getEl(el.to.id));
  return out;
}

// Ein Ast mit allen Unterknoten
function mindBranch(node) {
  const out = new Map([[node.id, node]]);
  for (const n of out.values()) for (const k of mindChildren(n)) out.set(k.id, k);
  return [...out.values()];
}

// Hauptthema der Mindmap, zu der der Knoten gehört
function mindRoot(node, parentOf = mindParent) {
  const seen = new Set();
  let cur = node;
  for (let up = cur; up && !seen.has(up.id); up = parentOf(up)) {
    seen.add(up.id);
    cur = up;
  }
  return cur;
}

// Ein gesperrtes Hauptthema hält auch die Automatik an: Sie ließe sich sonst von denen, die es betrifft, nicht abstellen
const mindAutoOn = (root) => root?.mindAuto === true && !isLocked(root) && !root.hidden;
const mindDirOf = (root) => (root?.mindDir === 'right' || root?.mindDir === 'down' ? root.mindDir : 'both');

// Lage eines Asts oder einer ganzen Mindmap berechnen. Was unter einem eingeklappten Knoten liegt, wandert mit ihm. Gesperrte und
// verborgene Knoten bleiben samt ihrem Ast liegen. at: abweichende Ausgangslagen. Liefert Map Kennung → Verschiebung.
function mindShifts(rootId, opts, at = getEl) {
  const kids = new Map();
  for (const c of app.els.values()) {
    if (c.type === 'connector' && c.mind && c.from?.id && c.to?.id) kids.set(c.from.id, [...(kids.get(c.from.id) || []), c.to.id]);
  }
  const boxes = new Map([[rootId, bounds(at(rootId))]]), open = new Map();
  const below = new Map(); // eingeklappter Knoten → was mit ihm wandert
  const walk = (start, visit) => {
    const queue = [start];
    for (const id of queue) {
      if (!visit(id)) continue;
      for (const k of kids.get(id) || []) {
        const el = getEl(k);
        if (el && !boxes.has(k) && !isLocked(el) && !el.hidden) {
          boxes.set(k, bounds(at(k)));
          queue.push(k);
        }
      }
    }
    return queue;
  };
  const folded = [];
  walk(rootId, (id) => {
    if (getEl(id).collapsed !== true) return true;
    folded.push(id);
    return false;
  });
  const shown = new Set(boxes.keys());
  for (const id of folded) below.set(id, walk(id, () => true).slice(1));
  for (const id of shown) if (!below.has(id)) open.set(id, (kids.get(id) || []).filter((k) => shown.has(k)));
  const out = new Map();
  for (const [id, p] of mindTree(new Map([...shown].map((id) => [id, boxes.get(id)])), open, rootId, opts)) {
    const b = boxes.get(id), d = { x: Math.round(p.x - b.x), y: Math.round(p.y - b.y) };
    out.set(id, d);
    for (const k of below.get(id) || []) out.set(k, d);
  }
  return out;
}

// Verschiebungen anwenden, liefert die alten Lagen (Knoten: x und y, Verbinder: der ganze Stand)
function mindApply(shifts) {
  const old = new Map();
  for (const [id, d] of shifts) {
    const el = getEl(id);
    if (!el || (!d.x && !d.y)) continue;
    old.set(id, { x: el.x, y: el.y });
    setEl({ ...el, x: el.x + d.x, y: el.y + d.y });
  }
  // Von Hand gesetzte Knickpunkte passen nach dem Ordnen nicht mehr
  for (const c of old.size ? [...app.els.values()] : []) {
    if (c.type !== 'connector' || !c.mind || !waypointsOf(c).length || !(old.has(c.from?.id) || old.has(c.to?.id)) || isLocked(c)) continue;
    const { waypoints, ...rest } = c;
    old.set(c.id, c);
    setEl(rest);
  }
  return old;
}

// Mindmaps mit „Immer automatisch anordnen“ ordnen sich am Ende jeder eigenen Änderung, als Teil desselben Schritts. Nach Rückgängig
// und Wiederholen ebenso: Andere können inzwischen Knoten angelegt haben, denen die alten Lagen im Weg sind.
// changed: Map Kennung → Stand vor der Änderung
function autoMind(changed) {
  if (app.viewOnly || ![...app.els.values()].some((el) => el.mindAuto === true)) return;
  const parents = new Map();
  for (const c of app.els.values()) if (c.type === 'connector' && c.mind && c.to?.id && !parents.has(c.to.id)) parents.set(c.to.id, c.from?.id);
  const parentOf = (node) => getEl(parents.get(node.id));
  const roots = new Map();
  const touch = (id) => {
    const el = id && getEl(id);
    const root = el && mindRoot(el, parentOf);
    if (mindAutoOn(root)) roots.set(root.id, root);
  };
  const same = (a, b) => ['x', 'y', 'w', 'h', 'rotation', 'collapsed', 'mindDir', 'mindAuto', 'locked', 'modLock'].every((k) => a[k] === b[k]);
  for (const [id, b] of changed) {
    const a = app.els.get(id);
    if ((a || b)?.type === 'connector') {
      if (!(a || b).mind) continue;
      for (const c of [a, b]) for (const end of [c?.from?.id, c?.to?.id]) touch(end);
    } else if (a && !(b && same(a, b))) touch(id);
  }
  for (const root of roots.values()) mindApply(mindShifts(root.id, { dir: mindDirOf(root) }));
}

/** Zustand der Mindmap, zu der ein Knoten gehört (für Menüs), oder null */
export function mindState(node) {
  const root = isMindNode(node) ? mindRoot(node) : null;
  return root && mindChildren(root).length ? { id: root.id, dir: mindDirOf(root), auto: root.mindAuto === true, locked: isLocked(root) || !!root.hidden } : null;
}

/** Mindmap ordnen. dir: neue Richtung (both, right, down), auto: künftig von selbst ordnen. */
export function mindArrange(rootId, { dir, auto } = {}) {
  const root = getEl(rootId);
  if (!root) return;
  if (app.viewOnly) return explainReadOnly();
  if (isLocked(root)) return toast(T('Gesperrte Elemente bleiben unverändert'));
  const was = mindDirOf(root), to = dir || was;
  act(() => {
    const { mindDir, mindAuto, ...next } = root;
    if (to !== 'both') next.mindDir = to;
    if (auto ?? mindAuto === true) next.mindAuto = true;
    setEl(next);
    mindApply(mindShifts(rootId, { dir: to, was, spread: to === 'both' && was !== 'both' }));
  });
  refreshFold();
  app.emit('selection');
}

// Wie weit b nach unten (down: nach rechts) muss, damit kein Knoten mehr auf einem aus a liegt
function mindClash(a, b, down) {
  let need = 0;
  for (const p of a) for (const q of b) if (rectsIntersect(p, q)) need = Math.max(need, down ? p.x + p.w + MIND_GAP - q.x : p.y + p.h + MIND_GAP - q.y);
  return need;
}

// Der neue Knoten macht seinen Ast größer: Stößt der an Nachbaräste, rücken die tieferen nach unten (in einer Mindmap, die nach
// unten wächst: die rechten nach rechts), Ebene für Ebene bis zur
// Wurzel. Nur was im Weg liegt, bewegt sich; alles andere bleibt, wo es hingezogen wurde. Liefert die alten Lagen.
function mindMakeRoom(node) {
  const down = mindDirOf(mindRoot(node)) === 'down', axis = down ? 'x' : 'y';
  const pushed = new Map();
  const seen = new Set([node.id]);
  for (let cur = node, up = mindParent(cur); up && !seen.has(up.id); cur = up, up = mindParent(cur)) {
    seen.add(up.id);
    const sibs = mindChildren(up).sort((a, b) => a[axis] - b[axis]);
    const changed = new Set([cur.id]);
    sibs.forEach((sib, j) => {
      let need = 0;
      for (let i = 0; i < j; i++) {
        if (!changed.has(sibs[i].id) && !changed.has(sib.id)) continue;
        need = Math.max(need, mindClash(mindBranch(getEl(sibs[i].id)), mindBranch(getEl(sib.id)), down));
      }
      if (need <= 0 || isLocked(sib)) return;
      for (const n of mindBranch(getEl(sib.id))) {
        if (isLocked(n)) continue;
        if (!pushed.has(n.id)) pushed.set(n.id, { x: n.x, y: n.y });
        setEl({ ...n, [axis]: n[axis] + need });
      }
      changed.add(sib.id);
    });
  }
  return pushed;
}

export function mindAddChild(node) {
  const parent = mindParent(node);
  const kids = mindChildren(node);
  let dir = 1;
  if (parent) dir = node.x + node.w / 2 >= parent.x + parent.w / 2 ? 1 : -1;
  else if (kids.length) {
    const r = kids.filter((k) => k.x > node.x).length, l = kids.length - r;
    dir = r > l ? -1 : 1;
  }
  const isRoot = !parent;
  const root = mindRoot(node), mode = mindDirOf(root), down = mode === 'down';
  // Ein von Hand auf die andere Seite gezogener Knoten wächst dort weiter, sonst läge das Neue auf seinem Elternknoten
  if (mode === 'right' && !parent) dir = 1;
  const above = down && parent && node.y + node.h <= parent.y;
  const sameSide = down ? kids : kids.filter((k) => (dir > 0 ? k.x > node.x : k.x < node.x));
  const color = isRoot ? BRANCH_COLORS[kids.length % BRANCH_COLORS.length] : (node.stroke && node.stroke !== 'none' ? node.stroke : node.fill);
  const w = isRoot ? 220 : 180, h = isRoot ? 64 : 50;
  let x = dir > 0 ? node.x + node.w + MIND_LEVEL : node.x - MIND_LEVEL - w;
  let y = node.y + node.h / 2 - h / 2;
  if (down) {
    x = sameSide.length ? Math.max(...sameSide.map((k) => k.x + k.w)) + MIND_GAP : node.x + node.w / 2 - w / 2;
    y = above ? node.y - MIND_LEVEL_DOWN - h : node.y + node.h + MIND_LEVEL_DOWN;
  } else if (sameSide.length) y = Math.max(...sameSide.map((k) => k.y + k.h)) + MIND_GAP;
  const child = makeElement('shape', 0, 0, {
    x, y, w, h, mind: true, shape: isRoot ? 'roundrect' : 'pill',
    fill: isRoot ? color : '#ffffff', stroke: isRoot ? 'none' : color, strokeWidth: 2,
    bold: isRoot, fontSize: isRoot ? 20 : 16, text: '',
  });
  const conn = makeElement('connector', 0, 0, { from: { id: node.id }, to: { id: child.id }, stroke: color, strokeWidth: isRoot ? 4 : 2, routing: 'curve', arrowEnd: false, mind: true });
  createAndEdit(child.id, () => {
    // Ein neuer Unterknoten an einem eingeklappten Knoten klappt den Ast auf
    const cur = getEl(node.id);
    if (cur?.collapsed) {
      const { collapsed, ...open } = cur;
      setEl(open);
    }
    setEl(child);
    setEl(conn);
    const pushed = mindAutoOn(root) ? mindApply(mindShifts(root.id, { dir: mode })) : mindMakeRoom(child);
    reveal(getEl(child.id));
    return pushed;
  });
}

export function mindAddSibling(node) {
  const parent = mindParent(node);
  if (parent) mindAddChild(parent);
  else mindAddChild(node);
}

/* ---------------- Mindmap: Knoten umhängen ---------------- */

let mindDrop = null; // Kennung des Knotens, an den das Loslassen den gezogenen Ast hängt

const mindLink = (id) => [...app.els.values()].find((el) => el.type === 'connector' && el.mind && el.to?.id === id && getEl(el.from?.id)) || null;
export const isMindNode = (el) => !!el && el.type !== 'connector' && (el.mind === true || hasMindKids(el) || !!mindLink(el.id));

// Zu Beginn des Ziehens: Lässt sich das Gezogene umhängen? Nur ein einzelner Knoten, der eigene Ast scheidet als Ziel aus.
function mindDragOf() {
  if (app.viewOnly || app.sel.size !== 1) return null;
  const node = getEl([...app.sel][0]);
  if (!isMindNode(node) || isLocked(node) || node.hidden) return null;
  return { id: node.id, own: new Set(mindBranch(node).map((n) => n.id)), parent: mindParent(node)?.id };
}

function mindTargetAt(w, d) {
  let best = null;
  for (const el of app.els.values()) {
    if (d.own.has(el.id) || el.id === d.parent || el.hidden || fold.hidden.has(el.id) || (el.modLock && !app.isFacilitator) || !containsPoint(el, w)) continue;
    if (isMindNode(el) && (!best || (el.z || 0) >= (best.z || 0))) best = el;
  }
  return best;
}

/** Knoten samt Ast unter einen anderen hängen. origs: Lage vor dem Ziehen, sie bestimmt die Anordnung innerhalb des Asts. */
export function mindAttach(id, targetId, origs = []) {
  const target = getEl(targetId);
  const before = new Map(origs.map((o) => [o.id, o]));
  const at = (nodeId) => before.get(nodeId) || getEl(nodeId);
  const node = at(id);
  if (!target || !getEl(id) || mindBranch(getEl(id)).some((n) => n.id === targetId)) return false;
  // Wie beim Ziehen: Gesperrte Knoten bleiben samt ihren Unterknoten liegen
  const moving = followersOf([id]);
  const branch = [getEl(id), ...mindBranch(getEl(id)).filter((n) => moving.has(n.id))];
  const oldParent = mindParent(getEl(id)), up = mindParent(target);
  const oldLink = mindLink(id);
  const mid = (el) => el.x + el.w / 2;
  // Seite wie bei einem neuen Unterknoten: am Hauptthema die mit weniger Ästen, sonst weg vom Elternknoten
  const kids = mindChildren(target).filter((k) => k.id !== id);
  const right = kids.filter((k) => k.x > target.x).length;
  const mode = mindDirOf(mindRoot(target)), was = mindDirOf(mindRoot(getEl(id)));
  const down = mode === 'down';
  const dir = mode === 'right' && !up ? 1 : up ? (mid(target) >= mid(up) ? 1 : -1) : kids.length && right > kids.length - right ? -1 : 1;
  const same = down ? kids : kids.filter((k) => (dir > 0 ? k.x > target.x : k.x < target.x));
  const nx = down ? (same.length ? Math.max(...same.map((k) => k.x + k.w)) + MIND_GAP : mid(target) - node.w / 2) : dir > 0 ? target.x + target.w + MIND_LEVEL : target.x - MIND_LEVEL - node.w;
  const ny = down ? target.y + target.h + MIND_LEVEL_DOWN : same.length ? Math.max(...same.map((k) => k.y + k.h)) + MIND_GAP : target.y + target.h / 2 - node.h / 2;
  // Unteräste, die auf der falschen Seite lägen, werden gespiegelt und kommen unter die übrigen
  const place = new Map([[id, { x: nx, y: ny }]]);
  const flipped = new Set();
  const groups = { keep: [], flip: [] };
  const taken = new Set([id]);
  for (const k of mindChildren(getEl(id))) {
    const part = mindBranch(k).filter((n) => moving.has(n.id) && !taken.has(n.id));
    part.forEach((n) => taken.add(n.id));
    groups[(mid(at(k.id)) - mid(node)) * dir < 0 ? 'flip' : 'keep'].push(...part.map((n) => at(n.id)));
  }
  let drop = 0;
  if (groups.keep.length && groups.flip.length) drop = Math.max(...groups.keep.map((n) => n.y + n.h)) + MIND_GAP - Math.min(...groups.flip.map((n) => n.y));
  for (const n of groups.keep) place.set(n.id, { x: n.x + nx - node.x, y: n.y + ny - node.y });
  for (const n of groups.flip) {
    flipped.add(n.id);
    place.set(n.id, { x: nx + node.w / 2 - (mid(n) - mid(node)) - n.w / 2, y: n.y + ny - node.y + drop });
  }
  // Wechselt die Richtung (senkrecht statt waagerecht oder umgekehrt), ordnet sich der ganze Ast neu
  if (down || was === 'down') {
    for (const [k, d] of mindShifts(id, { dir: down ? 'down' : dir > 0 ? 'right' : 'left', was }, at)) {
      if (k === id || !moving.has(k)) continue;
      const from = at(k);
      place.set(k, { x: from.x + d.x + nx - node.x, y: from.y + d.y + ny - node.y });
      flipped.add(k);
    }
  }
  // Farbe des neuen Asts: überall, wo bisher die alte Astfarbe stand. Am Hauptthema bleibt der Ast in seiner Farbe.
  const own = (el) => (el.stroke && el.stroke !== 'none' ? el.stroke : el.fill);
  const from = oldLink?.stroke;
  const color = up ? own(target) : from || BRANCH_COLORS[kids.length % BRANCH_COLORS.length];
  const paint = (el) => {
    const out = { ...el };
    if (from) for (const k of ['stroke', 'fill']) if (out[k] === from) out[k] = color;
    return out;
  };
  act(() => {
    if (target.collapsed) {
      const { collapsed, ...open } = target;
      setEl(open);
    }
    for (const n of branch) {
      const el = paint({ ...getEl(n.id), ...place.get(n.id) });
      // Ein bisheriges Hauptthema folgt jetzt der Mindmap, an der es hängt
      if (n.id === id) for (const k of ['mindDir', 'mindAuto']) delete el[k];
      setEl(el);
    }
    const ids = new Set(branch.map((n) => n.id));
    for (const c of [...app.els.values()]) {
      if (c.type !== 'connector' || !ids.has(c.from?.id) || !ids.has(c.to?.id) || isLocked(c)) continue;
      let next = c.mind ? paint(c) : { ...c };
      const o = before.get(c.id);
      if (waypointsOf(c).length) {
        if (flipped.has(c.from.id) || flipped.has(c.to.id)) delete next.waypoints;
        else if (o) next.waypoints = translated(o, nx - node.x, ny - node.y).waypoints;
      }
      setEl(next);
    }
    const width = up ? 2 : 4;
    if (oldLink && oldParent) {
      const { waypoints, ...link } = getEl(oldLink.id);
      setEl({ ...link, from: { id: targetId }, to: { id }, stroke: color, strokeWidth: width });
    } else setEl(makeElement('connector', 0, 0, { from: { id: targetId }, to: { id }, stroke: color, strokeWidth: width, routing: 'curve', arrowEnd: false, mind: true }));
    mindMakeRoom(getEl(id));
  });
  refreshFold();
  reveal(getEl(id));
  return true;
}

/* ---------------- Mindmap: Äste einklappen ---------------- */

/** Hat der Knoten Unterknoten (und damit einen Ast zum Einklappen)? */
export const hasMindKids = (el) => !!el && !!fold.kids.get(el.id)?.length;

/** Unter einem eingeklappten Knoten verborgene Knoten (leer, wenn er nicht eingeklappt ist) */
export function foldedBelow(id) {
  const el = getEl(id);
  if (!el || el.collapsed !== true) return [];
  const out = [], seen = new Set([id]), stack = [...(fold.kids.get(id) || [])];
  while (stack.length) {
    const k = stack.pop();
    if (seen.has(k)) continue;
    seen.add(k);
    if (getEl(k)) out.push(k);
    stack.push(...(fold.kids.get(k) || []));
  }
  return out;
}

/** Äste der gewählten Knoten ein- oder ausklappen. collapse: true/false erzwingt die Richtung. Gilt für alle. */
export function toggleFold(ids = [...app.sel], collapse) {
  if (app.viewOnly) {
    explainReadOnly();
    return false;
  }
  const list = ids.map(getEl).filter((el) => hasMindKids(el) && !el.hidden && !(el.modLock && !app.isFacilitator));
  if (!list.length) return false;
  const to = collapse ?? !list.every((el) => el.collapsed === true);
  act(() => list.forEach((el) => {
    if (to === (el.collapsed === true)) return;
    const n = { ...el };
    if (to) n.collapsed = true;
    else delete n.collapsed;
    setEl(n);
  }));
  // Sofort nachführen, nicht erst beim Zeichnen: Was jetzt verborgen ist, kann nicht ausgewählt bleiben,
  // was aufgeklappt wurde, lässt sich gleich auswählen (Sprung zu einem Treffer)
  refreshFold();
  app.emit('selection');
  return true;
}

/** Ein Element in einem eingeklappten Ast sichtbar machen (Suche): Äste darüber aufklappen, wer nicht ändern darf, erhält einen Hinweis */
export function revealFolded(id) {
  if (!fold.hidden.has(id)) return;
  // Auf einer ausgeblendeten Ebene: Einblenden ändert nur die eigene Ansicht
  const hit = getEl(id);
  const off = new Set([id, hit?.from?.id, hit?.to?.id, hit?.anchor?.id].map((k) => offLayer(getEl(k))).filter(Boolean));
  if (off.size) {
    off.forEach((k) => showLayer(k));
    toast(T('Die Ebene war ausgeblendet und ist jetzt wieder zu sehen'), 3000);
    if (!fold.hidden.has(id)) return;
  }
  if (app.viewOnly) {
    toast(T('Dieser Treffer liegt in einem eingeklappten Mindmap-Ast.'), 3500);
    return;
  }
  // Knoten, Verbinder oder Kommentar: die Knoten, an denen es hängt
  const el = getEl(id);
  const start = !el ? [] : el.type === 'connector' ? [el.from?.id, el.to?.id] : rides(el) ? [el.anchor.id] : [id];
  const parents = new Map();
  for (const c of app.els.values()) {
    if (c.type === 'connector' && c.mind && c.from?.id && c.to?.id) parents.set(c.to.id, [...(parents.get(c.to.id) || []), c.from.id]);
  }
  const open = new Set(), seen = new Set(), stack = start.filter(Boolean);
  while (stack.length) {
    const k = stack.pop();
    if (seen.has(k)) continue;
    seen.add(k);
    for (const p of parents.get(k) || []) {
      if (getEl(p)?.collapsed === true) open.add(p);
      stack.push(p);
    }
  }
  if (open.size && toggleFold([...open], false)) toast(T('Eingeklappten Ast für den Treffer aufgeklappt'), 2500);
}

// Nächstes Objekt gleicher Art daneben (Tab beim Tippen). Bleibt im selben Bereich: Liegt das Objekt in einer Spalte oder einem
// Frame, geht es erst daneben und dann darunter weiter. Ist die Spalte voll, läuft es unten über: In die Nachbarspalte zu
// rutschen ergäbe eine falsche Kategorie.
const NEXT_GAP = 20, NEXT_COLS = 5, NEXT_ROWS = 40;
const NEXT_CARD_DROP = ['text', 'description', 'key', 'points', 'start', 'due', 'assignee', 'assigneeId', 'coAssignees', 'blockedBy', 'action', 'priority'];
const ONLY_ORIGINAL = ['reactions', 'back', 'flipped']; // galt dem Original, auch bei einer Kopie mit Verbindung
const NEXT_DROP = [...ONLY_ORIGINAL, 'id', 'text', 'runs', 'locked', 'modLock', 'groupId', 'priv', 'privName', 'anon', 'votes', 'mind', 'link', 'linkTo', 'order', 'kind', 'backdrop', 'statusCol', 'tags', 'ext', 'fileRef', 'approval', 'rotation', 'collapsed', 'mindDir', 'mindAuto', 'stack', 'states', 'tapAll', 'glue', 'anchor'];

function freeSpotNextTo(el) {
  const c = { x: el.x + el.w / 2, y: el.y + el.h / 2 };
  const holds = (b) => c.x >= b.x && c.x <= b.x + b.w && c.y >= b.y && c.y <= b.y + b.h;
  // Unten übergelaufene Objekte gehören weiter zu ihrer Spalte
  const below = (b) => c.x >= b.x && c.x <= b.x + b.w && c.y >= b.y && c.y <= b.y + b.h + 40 * (el.h + NEXT_GAP);
  const areas = [...app.els.values()].filter((e) => e.id !== el.id && !e.hidden && (e.type === 'frame' ? holds(e) : e.locked && e.type === 'shape' && below(e)));
  const area = areas.sort((a, b) => a.w * a.h - b.w * b.h)[0];
  const inWidth = (r) => !area || (r.x >= area.x && r.x + r.w <= area.x + area.w);
  const inArea = (r) => !area || (inWidth(r) && r.y >= area.y && r.y + r.h <= area.y + area.h);
  const others = [...app.els.values()].filter((e) => e.id !== el.id && e.type !== 'connector' && !e.hidden && !areas.includes(e)).map(bounds);
  const open = (r) => !others.some((b) => rectsIntersect(b, r));
  const step = { x: el.w + NEXT_GAP, y: el.h + NEXT_GAP };
  // Spalten eines gedachten Rasters durch das Objekt. Ohne Bereich beginnt die Reihe bei ihrem ersten Objekt und bricht um.
  let left = el.x, cols = NEXT_COLS;
  if (area) {
    left -= Math.floor((el.x - area.x) / step.x) * step.x;
    cols = Math.max(1, Math.floor((area.x + area.w - left + NEXT_GAP) / step.x));
  } else {
    for (let i = 0; i < 500 && left - step.x < left && others.some((b) => Math.abs(b.y - el.y) < 1 && Math.abs(b.x - (left - step.x)) < 1); i++) left -= step.x;
  }
  const col = Math.round((el.x - left) / step.x);
  const spot = (c, row) => ({ x: left + c * step.x, y: el.y + row * step.y, w: el.w, h: el.h });
  // In einem riesigen, verdeckten Bereich endet die Suche nach so vielen Plätzen, dann gilt der Platz unter allem anderen
  let tries = 5000;
  const scan = (fits, firstRow, lastRow, from, to) => {
    for (let row = firstRow; row <= lastRow && tries > 0; row++) {
      for (let c = from(row); c < to(row) && tries-- > 0; c++) {
        const r = spot(c, row);
        if (fits(r) && open(r)) return r;
      }
    }
    return null;
  };
  const rowsDown = area ? Math.max(0, Math.floor((area.y + area.h - el.y - el.h) / step.y)) : NEXT_ROWS;
  const rowsUp = area ? Math.floor((el.y - area.y) / step.y) : 0;
  // Erst der Rest der eigenen Zeile, dann darunter von links. Übersprungene Lücken weiter oben kommen vor dem Überlauf dran.
  return scan(inArea, 0, rowsDown, (row) => (row ? 0 : col + 1), () => cols)
    || scan(inArea, -rowsUp, 0, () => 0, (row) => (row ? cols : Math.min(col, cols)))
    || scan(inWidth, 0, NEXT_ROWS, (row) => (row ? 0 : col + 1), () => cols)
    || { x: el.x, y: Math.max(...others.filter((b) => b.x < el.x + el.w && el.x < b.x + b.w).map((b) => b.y + b.h), el.y + el.h) + NEXT_GAP, w: el.w, h: el.h };
}

// Neues soll ganz im Blick liegen: Die Ansicht rückt mit, ohne den Zoom zu ändern
export function reveal(r) {
  const a = freeArea(stageRect()), z = app.view.z;
  const v = { x: (a.x - app.view.x) / z, y: (a.y - app.view.y) / z, w: a.w / z, h: a.h / z };
  if (rectContains(v, r)) return;
  app.view.x -= (r.x + r.w / 2 - (v.x + v.w / 2)) * z;
  app.view.y -= (r.y + r.h / 2 - (v.y + v.h / 2)) * z;
  applyView();
}

export function addNextTo(el) {
  const spot = freeSpotNextTo(el);
  const n = { ...clone(el), id: uid(), z: nextZ(), author: app.user.name || '', x: spot.x, y: spot.y, text: '' };
  for (const k of NEXT_DROP) if (k !== 'id' && k !== 'text') delete n[k];
  if (n.type === 'card') {
    for (const k of Object.keys(n)) if (NEXT_CARD_DROP.includes(k) || k.startsWith('cf_') || k.startsWith('af_')) delete n[k];
    n.title = '';
  }
  createAndEdit(n.id, () => {
    setEl(n);
    setSelection([n.id]);
    reveal(spot);
  });
}

/* ================================================================== */
/* Werkzeuge                                                           */
/* ================================================================== */

// Diese Werkzeuge kehren nach einem Objekt zur Auswahl zurück. Wer viele anlegt, hält sie aktiv (Doppelklick, Umschalt+Taste).
export const HOLDABLE = new Set(['sticky', 'shape', 'frame', 'text', 'card', 'table', 'code', 'doc', 'mindmap']);

export function holdTool(t) {
  if (!HOLDABLE.has(t)) return;
  setTool(t);
  if (app.tool !== t) return;
  app.toolHeld = true;
  app.emit('tool', t);
  toast(matchMedia('(pointer: coarse)').matches ? T('Werkzeug bleibt aktiv') : T('Werkzeug bleibt aktiv – Esc beendet'), 2500);
}

// Neue Elemente beginnen mit der Eingabe. Ein Symbol ist sofort fertig, die Beschriftung kommt bei Bedarf mit Enter oder Doppelklick.
const typesFirst = (el) => ['sticky', 'shape', 'text', 'code'].includes(el.type) && !isIconKey(el.shape);

const CREATE_AT_CENTER = new Set(['sticky', 'shape', 'frame', 'text', 'card', 'table', 'code', 'doc', 'mindmap', 'emoji', 'comment']);
/** Legt Enter mit diesem Werkzeug etwas in der Mitte der Ansicht an? */
export const createsAtCenter = (tool) => CREATE_AT_CENTER.has(tool);

// Mittelpunkt einer neuen Mindmap
const newMindmap = (w) => makeElement('shape', w.x, w.y, { x: w.x - 130, y: w.y - 45, w: 260, h: 90, shape: 'pill', fill: '#1a1a1a', stroke: 'none', strokeWidth: 0, bold: true, fontSize: 22, text: '', mind: true });

export function createAtCenter() {
  const c = viewCenter();
  if (app.tool === 'comment') {
    newComment(c);
    return;
  }
  if (app.tool === 'mindmap' || app.tool === 'emoji') {
    let el = app.tool === 'mindmap' ? newMindmap(c) : app.toolOpts.dot ? newDot(c) : makeElement('emoji', c.x, c.y);
    const off = twinShift([el]);
    // Ein Punkt haftet an der Stelle, an der er liegt, sonst fielen mehrere beim nächsten Verschieben aufeinander
    el = el.glue ? newDot({ x: c.x + off, y: c.y + off }) : translated(el, off, off);
    if (app.tool === 'emoji') return act(() => setEl(el));
    afterCreate();
    return createAndEdit(el.id, () => setEl(el));
  }
  let el = makeElement(app.tool, snapV(c.x), snapV(c.y), toolLook(app.tool));
  const off = twinShift([el]);
  el = inColumn(translated(el, off, off));
  if (el.type === 'card') {
    afterCreate();
    return createCard(el);
  }
  if (app.tool === 'shape') rememberShape(el.shape);
  afterCreate();
  if (typesFirst(el)) return addAndType(el);
  act(() => setEl(el));
  setSelection([el.id]);
  if (el.type === 'frame' || el.type === 'doc') startEdit(el.id);
}

// Form aus dem Panel: ohne Punkt in die Mitte der Ansicht (Tastatur), sonst an die Stelle, an der sie abgelegt wurde
export function placeShape(kind, at) {
  if (app.viewOnly) return;
  app.toolOpts.shape = kind;
  saveToolOpts();
  if (!at) {
    setTool('shape');
    createAtCenter();
    return;
  }
  const el = inColumn(makeElement('shape', snapV(at.x), snapV(at.y), { ...toolLook('shape', kind), shape: kind }));
  rememberShape(kind);
  afterCreate();
  if (!typesFirst(el)) {
    act(() => setEl(el));
    setSelection([el.id]);
    return;
  }
  addAndType(el);
}

// Der Titel entsteht direkt auf der Karte wie der Text einer Notiz. Bleibt er leer, verschwindet die Karte wieder.
function createCard(el) {
  el = { ...el, title: '' };
  createAndEdit(el.id, () => {
    setEl(el);
    setSelection([el.id]);
  });
}

/** Vor dem Übernehmen aus einem Dialog: true und eine Meldung, wenn das Element fehlt oder gesperrt ist. Der Dialog bleibt dann mit der Eingabe offen. */
export function refuseEdit(el) {
  if (!el || el.hidden) toast(T('Dieses Element gibt es nicht mehr. Kopiere aus dem Dialog, was du behalten möchtest.'), 6000);
  else if (app.viewOnly || isLocked(el)) toast(T('Dieses Element ist gerade gesperrt. Deine Eingabe bleibt im Dialog stehen.'), 6000);
  else return false;
  return true;
}

// Liegt Neues genau auf etwas Gleichgroßem, sähe man es nicht: Versatz in Rastermaßen, der das vermeidet
function twinShift(list) {
  const get = (id) => list.find((x) => x.id === id) || getEl(id);
  const key = (b, d = 0) => [b.x + d, b.y + d, b.w, b.h].map(Math.round).join();
  const taken = new Set([...app.els.values()].map((e) => key(bounds(e))));
  const rects = list.map((e) => elBounds(e, get)).filter(Boolean);
  const g = gridSize();
  let d = 0;
  while (d < 200 * g && rects.some((r) => taken.has(key(r, d)))) d += g;
  return d;
}

// Freier Platz für etwas Neues ohne Zielpunkt: die Mitte der Ansicht, sonst neben oder unter dem Inhalt. Liefert dessen Mittelpunkt.
export function freeCenter(w, h) {
  const c = viewCenter();
  const existing = [...app.els.values()].map(bounds);
  if (!existing.some((r) => rectsIntersect(r, { x: c.x - w / 2, y: c.y - h / 2, w, h }))) return c;
  const all = unionRect(existing);
  // rechts daneben oder darunter – je nachdem, was das Board kompakter hält
  return all.w > all.h * 1.6 ? { x: all.x + w / 2, y: all.y + all.h + 200 + h / 2 } : { x: all.x + all.w + 200 + w / 2, y: all.y + h / 2 };
}

const afterCreate = () => {
  if (!app.toolHeld) setTool('select');
};

// Wer nicht bearbeiten darf, bekäme beim Versuch sonst keine Antwort. Einmal je Seite genügt.
let roleHinted = false;
function explainReadOnly() {
  if (!app.baseViewOnly) return toast(T('Das Bearbeiten ist gerade gesperrt'));
  if (roleHinted) return;
  roleHinted = true;
  const text = app.contributor
    ? T('Als Gast kannst du eigene Notizen anlegen und ändern, kommentieren und abstimmen. Andere Inhalte bleiben unverändert. Neue Notiz: Taste N.')
    : app.guest
    ? (app.canComment ? T('Als Gast kannst du dieses Board ansehen und kommentieren, aber nicht bearbeiten. Kommentar: Taste C.') : T('Als Gast kannst du dieses Board nur ansehen. Abstimmen und Reagieren gehen trotzdem.'))
    : (app.canComment ? T('Du kannst dieses Board ansehen und kommentieren, aber nicht bearbeiten. Kommentar: Taste C.') : T('Du kannst dieses Board nur ansehen. Abstimmen und Reagieren gehen trotzdem.'));
  toast(text, 6000);
}

/** Auswahlmodus für Touch: Tippen nimmt Elemente in die Auswahl auf oder heraus, Ziehen auf leerer Fläche erweitert sie. */
export function setTouchPick(on) {
  app.touchPick = !!on;
  if (on && app.tool !== 'select') setTool('select');
  app.emit('touchPick', app.touchPick);
}

export function setTool(t) {
  if (app.viewOnly && !['select', 'hand', 'laser', 'zoom'].includes(t) && !(t === 'comment' && app.canComment) && !(t === 'sticky' && app.notesOpen)) return;
  if (t !== app.tool) app.toolHeld = false;
  if (t !== 'select' && app.touchPick) setTouchPick(false);
  if (t !== 'select') stopBrush();
  app.tool = t;
  stage.dataset.tool = t;
  if (t !== 'select') {
    if (app.editing) finishEdit();
  }
  app.emit('tool', t);
}

export function saveToolOpts() {
  savePref('toolOpts', app.toolOpts);
}

function rememberShape(k) {
  if (!k) return;
  app.toolOpts.recentShapes = [k, ...(app.toolOpts.recentShapes || []).filter((x) => x !== k)].slice(0, 6);
  saveToolOpts();
  app.emit('shapeUsed', k);
}

/* ================================================================== */
/* Zeiger-Interaktion                                                  */
/* ================================================================== */

let drag = null;

// Läuft gerade eine Geste auf der Fläche (Ziehen, Zeichnen, Aufziehen)?
export const gestureActive = () => !!drag;
// „Nur mit Stift zeichnen“: Solange der Stift aufliegt, zählt keine Berührung. So stört der Handballen nicht.
let penDown = null;
const INK_TOOLS = new Set(['pen', 'highlighter', 'eraser']);
const palm = (e) => penDown !== null && e.pointerType === 'touch';
// Fenster gewechselt, während der Stift auflag: Das Loslassen kommt nie an, und Berührungen blieben ausgesperrt
const penGone = () => (penDown = null);
window.addEventListener('blur', penGone);
document.addEventListener('visibilitychange', () => document.hidden && penGone());
let spaceDown = false;
const pointers = new Map();
// Als Stelle im Fenster gemerkt: Bewegt sich die Ansicht ohne die Maus (Suche, Zoomen, Rollen), zeigt sie danach auf etwas anderes
let lastCursorAt = null;
export const lastPointer = () => (lastCursorAt ? toWorld(lastCursorAt.x, lastCursorAt.y) : viewCenter());
// Wohin Eingefügtes kommt: unter den Zeiger, solange die Stelle zu sehen ist
const pastePoint = () => (rectContainsPoint(visibleRect(), lastPointer()) ? lastPointer() : viewCenter());

// Über einer offenen Skala und kurz danach geht kein Zeiger hinaus: Andere sähen sonst, auf welche Stufe jemand tippt oder von wo er wegfährt.
// Er verschwindet bei ihnen (null), statt am Rand stehen zu bleiben.
const HUSH_PX = 60, HUSH_MS = 2500;
let hushUntil = 0, cursorShown = false;
const nearScale = (p) => {
  const m = HUSH_PX / Math.min(1, app.view.z);
  for (const el of app.els.values()) {
    if (!isOpenScale(el)) continue;
    const b = bounds(el);
    if (p.x >= b.x - m && p.x <= b.x + b.w + m && p.y >= b.y - m && p.y <= b.y + b.h + m) return true;
  }
  return false;
};
const sendCursor = throttle((p) => {
  if (!app.sync) return;
  if (nearScale(p)) hushUntil = Date.now() + HUSH_MS;
  if (Date.now() >= hushUntil) app.sync.signal('cursor', p);
  else if (cursorShown) app.sync.signal('cursor', null);
  cursorShown = Date.now() >= hushUntil;
}, 60);
// Was andere von der eigenen Auswahl erfahren
export const shareableSel = () => [...app.sel].filter((id) => !isAnonymous(app.els.get(id)) && !isOpenScale(app.els.get(id))).slice(0, 200);

function hitInfo(target) {
  if (!target || !target.closest) return null;
  const g = target.closest('g[data-id]');
  if (!g || !world.contains(g) || layerOverlay.contains(g)) return null;
  const el = getEl(g.dataset.id);
  if (!el) return null;
  return {
    el,
    frameTitle: target.classList.contains('frame-title') || target.classList.contains('frame-title-text'),
    frameBody: target.classList.contains('frame-body'),
  };
}

export const gridSize = () => Math.max(5, Number(app.settings.gridSize) || 20);

function snapV(v) {
  return app.settings.snap ? Math.round(v / gridSize()) * gridSize() : v;
}

// Mit dem Finger zählt die Stimme erst beim Loslassen: Langes Drücken öffnet das Menü, Wischen ist keine Stimme
const TAP_MS = 500;
let tapVote = null;

function castVote(e, id) {
  const delta = e.altKey || e.shiftKey ? -1 : 1;
  if (e.pointerType === 'touch') tapVote = { id, delta, x: e.clientX, y: e.clientY, at: Date.now(), pointer: e.pointerId };
  else app.emit('vote', id, delta);
}

window.addEventListener('pointerup', (e) => {
  const t = tapVote;
  if (!t || t.pointer !== e.pointerId) return;
  tapVote = null;
  if (Date.now() - t.at < TAP_MS && Math.hypot(e.clientX - t.x, e.clientY - t.y) < 10) app.emit('vote', t.id, t.delta);
});
['pointercancel', 'contextmenu'].forEach((k) => window.addEventListener(k, () => (tapVote = null)));

// Verlinkte Wörter öffnen erst beim Loslassen an derselben Stelle: Wer von dort aus zieht, verschiebt die Ansicht
let tapLink = null;
window.addEventListener('pointerup', (e) => {
  const t = tapLink;
  if (!t || t.pointer !== e.pointerId) return;
  tapLink = null;
  if (e.pointerType === 'touch' && Date.now() - t.at >= TAP_MS) return;
  if (Math.hypot(e.clientX - t.x, e.clientY - t.y) >= 10) return;
  if (t.widget) app.emit('tapWidget', t.widget);
  else app.emit('openWordLink', t.href, t.id);
});
['pointercancel', 'contextmenu'].forEach((k) => window.addEventListener(k, () => (tapLink = null)));

// Büroklammer einer Karte: öffnet erst mit dem click, dem letzten Ereignis eines Tipps. Früher geöffnet, träfe dieser click schon einen Knopf des Dialogs.
// Ziehen und langes Drücken zählen nicht, sie verschieben die Karte oder öffnen das Menü.
let tapClip = null;
window.addEventListener('pointerup', (e) => {
  const t = tapClip;
  if (t && (t.pointer !== e.pointerId || drag?.moved || (e.pointerType === 'touch' && Date.now() - t.at >= TAP_MS) || Math.hypot(e.clientX - t.x, e.clientY - t.y) >= 10)) tapClip = null;
});
['pointercancel', 'contextmenu'].forEach((k) => window.addEventListener(k, () => (tapClip = null)));
stage.addEventListener('click', () => {
  const t = tapClip;
  tapClip = null;
  if (t) app.emit('openCardFiles', t.id);
});
// Auf dem Mac ist Strg+Klick der Rechtsklick
const IS_MAC = /Mac|iPhone|iPad/.test(navigator.platform || '');

stage.addEventListener('pointerdown', onDown);
// Formel: Der Klick auf eine Zelle fügt einen Bezug ein und darf der Eingabe den Fokus nicht nehmen
stage.addEventListener('mousedown', (e) => {
  if (drag && drag.mode === 'formula') e.preventDefault();
});
window.addEventListener('pointermove', onMove);
window.addEventListener('pointerup', onUp);
window.addEventListener('pointercancel', onUp);

// Der zweite Klick eines Doppelklicks gehört noch zum ersten, der gerade etwas angelegt hat: Er beendete sonst die Eingabe und verwürfe es
let madeAt = null;
const justMade = (e) => !!madeAt && Date.now() - madeAt.at < 500 && Math.hypot(e.clientX - madeAt.x, e.clientY - madeAt.y) < 8;
window.addEventListener('keydown', () => (madeAt = null), true);

const CANCELS = new Set(['move', 'resize', 'rotate', 'marquee', 'create', 'connect', 'qc', 'conn-end', 'bend', 'wp', 'label', 'tabsize', 'draw', 'erase', 'lasso', 'zoom']);
/** Esc während einer Geste: Alles ist wieder wie vor dem Drücken. false, wenn gerade nichts abzubrechen ist. */
function cancelGesture() {
  const d = drag;
  if (!d || !CANCELS.has(d.mode)) return false;
  drag = null;
  draftRect = marquee = lasso = mindDrop = hoverTarget = hoverAnchor = null;
  guides = [];
  layerDraft.innerHTML = '';
  if (d.tx) {
    const last = undoStack.at(-1), later = [...redoStack];
    commit();
    if (undoStack.at(-1) !== last) {
      takeBack(undoStack.at(-1));
      redoStack.splice(0, Infinity, ...later); // Abgebrochenes ist nie geschehen, auch nicht zum Wiederholen
      app.emit('history');
    }
    app.emit('dragging', false);
  }
  if (d.was) setSelection([...d.was]);
  for (const kind of ['move', 'resize', 'rotate']) clearBusy(kind);
  scheduleRender(true);
  return true;
}

function onDown(e) {
  if (palm(e)) return e.preventDefault();
  if (app.settings.penOnly && e.pointerType === 'pen' && INK_TOOLS.has(app.tool)) {
    penDown = e.pointerId;
    // Lag die Hand schon auf, war das keine Geste
    if (pointers.size) {
      pointers.clear();
      drag = null;
      stage.classList.remove('panning');
    }
  }
  if (app.brushing && pointers.size === 0 && e.button === 0 && brushClick(e)) return;
  if (e.button === 0 && formulaClick(e)) return;
  if (e.target === editor || editor.contains(e.target)) return;
  if (e.button === 0 && justMade(e)) {
    madeAt.at = Date.now(); // das dblclick kommt erst nach dem Loslassen
    return e.preventDefault();
  }
  // Verhindert, dass das folgende mousedown einem gerade geöffneten Editor den Fokus nimmt
  e.preventDefault();
  const active = document.activeElement;
  if (active && active !== document.body && active !== editor) active.blur();
  pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
  tapLink = tapClip = null;
  if (pointers.size === 2) {
    // Pinch-Zoom
    const [a, b] = [...pointers.values()];
    if (drag && drag.tx) {
      commit();
      app.emit('dragging', false);
    }
    drag = { mode: 'pinch', dist: Math.hypot(a.x - b.x, a.y - b.y), z: app.view.z, cx: (a.x + b.x) / 2, cy: (a.y + b.y) / 2, vx: app.view.x, vy: app.view.y };
    draftRect = null;
    marquee = null;
    lasso = null;
    mindDrop = null;
    guides = [];
    layerDraft.innerHTML = '';
    scheduleRender(true);
    return;
  }
  if (app.editing) finishEdit();
  app.emit('pointerdown', e);
  const w = toWorld(e.clientX, e.clientY);
  const start = { cx: e.clientX, cy: e.clientY, w, z: app.view.z };
  // Rechte Taste: Ziehen verschiebt die Ansicht, Klicken öffnet das Kontextmenü. Was es war, zeigt erst das Loslassen.
  if (e.button === 2) {
    if (e.pointerType !== 'mouse' || drag) return;
    drag = { mode: 'pan', start, vx: app.view.x, vy: app.view.y, right: true };
    heldMenu = null;
    return;
  }

  if (e.button === 1 || spaceDown || app.tool === 'hand') {
    e.preventDefault();
    drag = { mode: 'pan', start, vx: app.view.x, vy: app.view.y };
    stage.classList.add('panning');
    return;
  }

  // Nur mit Stift zeichnen: Der Finger verschiebt die Ansicht, ein Tippen wählt aus
  if (app.settings.penOnly && e.pointerType === 'touch' && INK_TOOLS.has(app.tool)) {
    const el = hitInfo(e.target)?.el;
    drag = { mode: 'pan', start, vx: app.view.x, vy: app.view.y, tapSelect: app.viewOnly || el?.hidden ? null : el?.id || null, tap: true };
    return;
  }

  const badge = e.target.closest && e.target.closest('.link-badge');
  if (badge && e.button === 0 && app.tool === 'select') {
    if (badge.dataset.target) app.emit('followLink', badge.dataset.target, badge.closest('g[data-id]')?.dataset.id);
    else openLink(badge.dataset.link);
    return;
  }
  const play = e.target.closest && e.target.closest('.embed-btn');
  if (play && e.button === 0 && app.tool === 'select' && !app.session.voting?.active) {
    app.emit('openEmbed', play.dataset.embed);
    return;
  }
  // Verlinkte Wörter: beim Betrachten und Präsentieren per Klick, beim Bearbeiten mit Strg, damit ein Klick weiter auswählt
  const word = e.target.closest && e.target.closest('[data-href]');
  if (word && e.button === 0 && app.tool === 'select' && !app.session.voting?.active) {
    const id = word.closest('g[data-id]')?.dataset.id;
    const withKey = e.metaKey || (e.ctrlKey && !IS_MAC);
    // Eigene Notizen von Gästen verhalten sich wie beim Bearbeiten: Ein Klick greift sie
    if (withKey || document.body.classList.contains('presenting') || (app.viewOnly && !ownNote(getEl(id)))) {
      tapLink = { href: word.dataset.href, id, x: e.clientX, y: e.clientY, at: Date.now(), pointer: e.pointerId };
      if (withKey) return;
    }
  }
  // Stufe einer Zustimmungsskala: zählt erst beim Loslassen an derselben Stelle, ziehen verschiebt weiter
  const step = e.target.closest && e.target.closest('[data-scale]');
  if (step && e.button === 0 && app.tool === 'select' && !e.shiftKey && !e.ctrlKey && !e.metaKey && !app.touchPick && !app.session.voting?.active) {
    tapLink = { widget: { id: step.dataset.scale, value: Number(step.dataset.value) }, x: e.clientX, y: e.clientY, at: Date.now(), pointer: e.pointerId };
  }
  const clip = e.target.closest && e.target.closest('.card-files');
  if (clip && e.button === 0 && (app.tool === 'select' || app.viewOnly) && !e.shiftKey && !e.ctrlKey && !e.metaKey && !app.touchPick && !app.session.voting?.active) {
    tapClip = { id: clip.dataset.files, x: e.clientX, y: e.clientY, at: Date.now(), pointer: e.pointerId };
  }
  const flip = e.target.closest && e.target.closest('.flip-btn');
  if (flip && e.button === 0 && (app.tool === 'select' || app.viewOnly) && !app.session.voting?.active) {
    app.emit('flipCard', flip.dataset.flip);
    return;
  }
  // Knopf am Mindmap-Knoten: Ast ein- oder ausklappen
  const foldBtn = e.target.closest && e.target.closest('[data-fold]');
  if (foldBtn && e.button === 0 && (app.tool === 'select' || app.viewOnly)) {
    toggleFold([foldBtn.dataset.fold]);
    return;
  }

  const hit = hitInfo(e.target);
  const handle = e.target.closest && e.target.closest('[data-handle]');
  const qc = e.target.closest && e.target.closest('[data-qc]');
  // Touch hat keine Umschalttaste: Der Auswahlmodus wirkt wie gehaltenes Strg
  const picking = !!app.touchPick && e.pointerType === 'touch';
  const adding = e.shiftKey || e.ctrlKey || e.metaKey || picking;

  // Abstimmungsmodus
  const v = app.session.voting;
  const minus = e.target.closest && e.target.closest('[data-unvote]');
  if (minus) {
    app.emit('vote', minus.dataset.unvote, -1, true);
    return;
  }
  // Abstimmung über Themengruppen (Retro): ein Klick irgendwo in die Gruppe zählt für das Thema
  if (v && v.active && app.voteMode && app.tool === 'select' && v.target === 'topics') {
    const topic = [...app.els.values()].filter((f) => f.type === 'frame' && f.kind === 'topic' && w.x >= f.x && w.x <= f.x + f.w && w.y >= f.y && w.y <= f.y + f.h)
      .sort((a, b) => a.w * a.h - b.w * b.h)[0];
    if (topic) {
      castVote(e, topic.id);
      return;
    }
  } else if (v && v.active && app.voteMode && app.tool === 'select' && hit && votable(v, hit.el, getEl)) {
    castVote(e, hit.el.id);
    return;
  }

  if (app.tool === 'zoom') {
    drag = { mode: 'zoom', start };
    return;
  }
  if (app.tool === 'laser') {
    drag = { mode: 'laser', start };
    return;
  }

  // Kommentieren dürfen auch Personen mit der Rolle „Kommentieren“ (und Gäste mit dieser Rolle)
  if (app.tool === 'comment' && app.canComment) {
    if (hit && hit.el.type === 'comment') app.emit('openComment', hit.el.id);
    else newComment(w);
    return;
  }
  // Beiträge: eigene Notizen greifen und neue anlegen, sonst wie Ansehen
  const noteGesture = app.notesOpen && (app.tool === 'sticky' || (app.tool === 'select' && (handle || ownNote(hit?.el) || hit?.el.stack)));
  if (app.viewOnly && !noteGesture) {
    if (app.notesOpen && app.sel.size) setSelection([]);
    if (hit && hit.el.type === 'comment') app.emit('openComment', hit.el.id);
    drag = { mode: 'pan', start, vx: app.view.x, vy: app.view.y, sticker: app.tool === 'select' && hit?.el.states ? hit.el.id : null };
    stage.classList.add('panning');
    return;
  }

  switch (app.tool) {
    case 'select': {
      if (handle) {
        const k = handle.dataset.handle;
        begin();
        if (k === 'from' || k === 'to') {
          drag = { mode: 'conn-end', start, end: k, id: [...app.sel][0], tx: true };
        } else if (k.startsWith('col-') || k.startsWith('row-')) {
          drag = { mode: 'tabsize', start, id: [...app.sel][0], axis: k.slice(0, 3), index: Number(k.slice(4)), tx: true };
        } else if (k.startsWith('wp-') || k.startsWith('add-')) {
          const id = [...app.sel][0];
          // „+“: Der Knickpunkt entsteht erst beim Ziehen, ein Klick knickt nichts
          drag = { mode: 'wp', start, id, index: Number(k.split('-')[1]), add: k.startsWith('add-'), tx: true };
        } else if (k === 'rotate') {
          const sel = selectedEls().filter((x) => !isLocked(x) && !x.hidden && x.type !== 'comment');
          const b = unionRect(sel.map(bounds));
          const c = sel.length === 1 ? centerOfBox(sel[0]) : centerOfBox(b);
          drag = { mode: 'rotate', start, c, a0: Math.atan2(w.y - c.y, w.x - c.x), origs: sel.map(clone), tx: true };
        } else {
          const sel = selectedEls().filter((x) => !isLocked(x));
          // Ein gedrehtes Element: Größe in seiner eigenen Lage ändern (ohne Einrasten an achsparallelen Kanten)
          const local = sel.length === 1 && !!rotOf(sel[0]);
          drag = { mode: 'resize', start, handle: k, ob: selectionBounds(), origs: sel.map(clone), tx: true, local, cand: snapCandidates(new Set(sel.map((x) => x.id))) };
        }
        return;
      }
      if (qc) {
        const src = selectedEls()[0];
        drag = { mode: 'qc', start, side: qc.dataset.qc, src, moved: false };
        return;
      }
      if (hit) {
        const el = hit.el;
        const preSelected = new Set(app.sel);
        // Notizstapel: Ziehen nimmt eine Notiz ab. Erst ausgewählt lässt er sich selbst verschieben.
        if (el.stack && !el.hidden && !adding && !e.altKey && !app.sel.has(el.id)) {
          drag = { mode: 'peel', start, id: el.id };
          return;
        }
        // Flächen und Gesperrtes tragen Beiträge: Im Auswahlmodus zählen sie als leere Fläche, sonst wählte ein Tipp daneben die ganze Spalte
        if (el.type === 'frame' && !hit.frameTitle && (picking || !(app.sel.has(el.id) && app.sel.size === 1))) {
          // Mit Zusatztaste knapp verfehlt: Die Auswahl bleibt, wie sie ist
          startMarquee(e, start, picking || (adding && app.sel.size) ? null : el.id, picking);
          return;
        }
        if (isLocked(el)) {
          startMarquee(e, start, picking ? null : el.id, picking);
          // Festgestellte Sticker lassen sich weiter schalten
          if (el.states && !picking) drag.sticker = el.id;
          return;
        }
        if (el.hidden) {
          startMarquee(e, start, null, picking);
          return;
        }
        if (el.type === 'comment') {
          if (picking) return;
          setSelection([el.id]);
          drag = { mode: 'move', start, origs: [clone(el)], tx: true, clickComment: el.id };
          begin();
          return;
        }
        // In einer Mehrfachauswahl verschiebt Ziehen an einer Linie die ganze Auswahl
        const inMulti = app.sel.size > 1 && app.sel.has(el.id);
        // Verbinder in einer Gruppe: Ziehen verschiebt die Gruppe (zum Biegen erst in die Gruppe klicken)
        const groupWhole = el.groupId && !(app.sel.size === 1 && app.sel.has(el.id));
        if (el.type === 'connector' && !inMulti && !groupWhole && !adding && !e.altKey) {
          // Beschriftung entlang der Linie verschieben
          if (e.target.closest && e.target.closest('.conn-label')) {
            setSelection([el.id]);
            begin();
            drag = { mode: 'label', start, id: el.id, tx: true };
            return;
          }
          // Liegen mehrere Linien übereinander: Ziehen biegt die ausgewählte, ein Klick wählt die nächste
          const { current, next } = overlappingConnector(el, w);
          if (current.from.id || current.to.id) {
            setSelection([current.id]);
            begin();
            drag = { mode: 'bend', start, id: current.id, tx: true, cycleTo: next && next.id };
            return;
          }
          if (next) {
            setSelection([next.id]);
            return;
          }
        }
        let toggleOff = null;
        let sticker = null;
        if (adding) {
          const ids = withGroups([el.id]);
          // Bereits ausgewählt: erst beim Loslassen ohne Ziehen abwählen – Umschalt-/Strg-Ziehen verschiebt
          if (app.sel.has(el.id)) toggleOff = el.type === 'table' && app.sel.size === 1 ? null : ids;
          else {
            app.sel = new Set([...app.sel, ...ids]);
            selectionChanged();
          }
        } else if (!app.sel.has(el.id)) {
          setSelection([el.id]);
        }
        if (el.states && isLocked(el) === false && !adding && !e.altKey) sticker = el.id;
        const grp = withGroups([el.id]);
        const groupSelected = el.groupId && grp.size > 1 && app.sel.size === grp.size && [...grp].every((id) => app.sel.has(id));
        startMove(e, start);
        if (sticker) drag.sticker = sticker;
        if (toggleOff) drag.toggleOff = [...toggleOff];
        // Klick in eine bereits ausgewählte Tabelle wählt eine Zelle (Umschalt: Bereich)
        if (el.type === 'table' && preSelected.size === 1 && preSelected.has(el.id) && !isLocked(el) && !picking) drag.cellClick = { id: el.id, cell: cellAt(el, w.x, w.y), extend: e.shiftKey };
        if (!adding) {
          // Klick ohne Ziehen auf ein Element einer Mehrfachauswahl wählt nur dieses aus
          if (app.sel.size > grp.size) drag.clickSelect = el.id;
          // Erneuter Klick in eine bereits ausgewählte Gruppe wählt nur das angeklickte Element (Bearbeiten in der Gruppe)
          else if (groupSelected && preSelected.has(el.id)) drag.clickSelectSingle = el.id;
        }
        return;
      }
      startMarquee(e, start, null, picking);
      return;
    }
    case 'sticky': case 'shape': case 'frame': case 'text': case 'card': case 'table': case 'code': case 'doc':
      // Eine Form mitten auf einer Linie teilt sie
      drag = { mode: 'create', start, type: app.tool, line: app.tool === 'shape' && hit?.el.type === 'connector' && !isLocked(hit.el) && !hit.el.hidden ? hit.el.id : null };
      return;
    case 'mindmap': {
      const el = newMindmap(w);
      afterCreate();
      createAndEdit(el.id, () => setEl(el));
      return;
    }
    case 'connector': {
      const target = connectTargetAt(e, w, null);
      drag = { mode: 'connect', start, from: target ? anchorEnd(target, w).end : { x: snapV(w.x), y: snapV(w.y) }, fromEl: target };
      return;
    }
    case 'lasso':
      drag = { mode: 'lasso', start, was: new Set(app.sel), base: e.shiftKey || picking ? [...app.sel] : [] };
      lasso = [w];
      if (!drag.base.length) setSelection([]);
      return;
    case 'pen': case 'highlighter':
      drag = { mode: 'draw', start, points: [[w.x, w.y, ...stylusPressure(e)]] };
      drawDraft();
      return;
    case 'eraser':
      begin();
      drag = { mode: 'erase', start, last: w, tx: true };
      eraseAt(e, w);
      return;
    case 'emoji': {
      const el = app.toolOpts.dot ? newDot(w) : makeElement('emoji', w.x, w.y);
      act(() => setEl(el));
      return;
    }
  }
}

// Alle Verbinder, die am Punkt w (fast) deckungsgleich verlaufen; ist einer davon ausgewählt, kommt der nächste dran
function overlappingConnector(hitEl, w) {
  const tol = 6 / app.view.z;
  const list = sortForRender([...app.els.values()].filter((c) => c.type === 'connector' && !c.hidden)).reverse().filter((c) => {
    const g = connectorGeom(c, getEl);
    return g && projectOnPath(g.poly, w).dist <= tol;
  });
  if (list.length < 2) return { current: hitEl, next: null };
  const cur = list.findIndex((c) => app.sel.size === 1 && app.sel.has(c.id));
  if (cur < 0) return { current: hitEl, next: null };
  return { current: list[cur], next: list[(cur + 1) % list.length], count: list.length };
}

function startMarquee(e, start, pendingSelect, picking = false) {
  const additive = e.shiftKey || e.ctrlKey || e.metaKey || picking;
  drag = { mode: 'marquee', start, additive, picking, was: new Set(app.sel), base: new Set(additive ? app.sel : []), pendingSelect };
  if (!additive && !pendingSelect) {
    app.sel = new Set();
    selectionChanged();
  }
}

// Dokumentseiten sind gegen Verrutschen gesperrt, gehören aber fest zu ihrem Frame
// Sperre und Fixierung schützen vor versehentlichem Verschieben einzelner Teile. Wer den Frame bewegt, meint alles darin:
// Sonst fiele eine Vorlage beim Verschieben auseinander. Was die Moderation sperrt, bleibt stehen.
// inside: Kennungen aus insideMovedFrames, einmal je Bewegung bestimmt
const pageOfMovedFrame = (el, inside) => inside.has(el.id) && !el.modLock && !layerLocked(el) && !reviewLocked(el);
const insideMovedFrames = () => new Set(selectedEls().filter((f) => f.type === 'frame' && !isLocked(f)).flatMap((f) => frameChildren(f).map((c) => c.id)));

// Linien zu einer Bewegung: Freie Enden und Knickpunkte wandern mit, wenn beide Enden denselben Weg gehen. shifts (Kennung -> Versatz) wird
// ergänzt, frames sind die bewegten Frames in alter Lage. Die eigene Sperre einer Linie hält sie nicht auf, ihre Enden wandern ja auch.
// Hängt ein Ende an etwas, das liegen bleibt, bleibt auch die Linie. Selbst gewählte Linien gehen immer mit.
function carryLines(shifts, frames) {
  for (const c of app.els.values()) {
    if (c.type !== 'connector' || c.hidden) continue;
    if (shifts.has(c.id)) {
      if (!app.sel.has(c.id) && [c.from, c.to].some((e) => e.id && !shifts.has(e.id))) shifts.delete(c.id);
      continue;
    }
    const by = hasOwnPlace(c) && lineShift(c, (id) => shifts.get(id), frames);
    if (by && !(c.modLock && !app.isFacilitator) && !layerLocked(c) && !reviewLocked(c)) shifts.set(c.id, by);
  }
}
const hasOwnPlace = (c) => !c.from.id || !c.to.id || waypointsOf(c).length > 0;

// Was sich mit der Auswahl bewegt (Ziehen und Pfeiltasten). copy: Eine Alt-Kopie nimmt nur die Auswahl mit, dafür auch Linien ohne eigene Lage.
function movingWithSel(copy = false) {
  // Frames nehmen ihren Inhalt mit – Gruppen darin bleiben vollständig zusammen
  const inside = insideMovedFrames();
  const ids = [...new Set([...app.sel, ...withGroups([...inside])])].filter((id) => getEl(id) && (!isLocked(getEl(id)) || pageOfMovedFrame(getEl(id), inside)));
  // Klebepunkte gehen mit in die Kopie, wie beim Kopieren über die Zwischenablage
  if (copy) for (const id of dotsOn(new Set(ids))) if (!isLocked(getEl(id))) ids.push(id);
  const followers = copy ? new Set() : followersOf(ids);
  const shifts = new Map([...ids, ...followers].map((id) => [id, STAY]));
  carryLines(shifts, ids.map(getEl).filter((e) => e.type === 'frame').map(({ x, y, w, h }) => ({ x, y, w, h, ...STAY })));
  const moves = (el) => copy || el.type !== 'connector' || app.sel.has(el.id) || hasOwnPlace(el);
  return { ids: [...shifts.keys()].filter((id) => moves(getEl(id))), followers };
}

function startMove(e, start) {
  begin();
  // Alt-Ziehen kopiert, aber erst, wenn wirklich gezogen wird: Ein Klick hinterließe sonst eine unsichtbare Kopie genau über dem Original
  drag = { ...moveState(start, e.altKey, false), copy: e.altKey };
}

function moveState(start, alt, copy) {
  let { ids, followers } = movingWithSel(alt);
  if (copy) {
    // Alt-Ziehen = Kopie
    const copies = duplicateEls(ids.map(getEl), 0, 0, false);
    ids = copies.map((c) => c.id);
    app.sel = new Set(copies.filter((c) => app.sel.has(c._src)).map((c) => c.id));
    copies.forEach((c) => delete c._src);
    selectionChanged();
  }
  const origs = ids.map((id) => clone(getEl(id)));
  const moving = new Set(ids);
  // Einrasten und Hilfslinien richten sich nach dem Gezogenen, nicht nach dem, was mitwandert. In einer Kopie sind das die Punkte auf den Elementen.
  const led = origs.filter((o) => !followers.has(o.id) && !(o.glue && moving.has(o.anchor?.id)));
  const ob = unionRect((led.length ? led : origs).map((o) => elBounds(o, getEl)));
  // Kandidaten für Hilfslinien
  const cand = app.settings.smartGuides ? snapCandidates(moving) : { x: [], y: [], w: [], h: [], boxes: [] };
  return { mode: 'move', start, origs, ob, cand, moved: false, tx: true, mind: alt ? null : mindDragOf() };
}

function onMove(e) {
  if (palm(e)) return;
  if (pointers.has(e.pointerId)) pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
  const w = toWorld(e.clientX, e.clientY);
  if (e.target === svg || stage.contains(e.target)) {
    lastCursorAt = { x: e.clientX, y: e.clientY };
    sendCursor({ x: Math.round(w.x), y: Math.round(w.y) });
  }
  if (!drag) {
    if (app.tool === 'connector' && !app.viewOnly) {
      const t = connectTargetAt(e, w, null);
      const a = t ? anchorEnd(t, w) : null;
      if (t !== hoverTarget || JSON.stringify(a) !== JSON.stringify(hoverAnchor)) {
        hoverTarget = t;
        hoverAnchor = a;
        scheduleRender(true);
      }
    } else if (hoverTarget) {
      hoverTarget = null;
      hoverAnchor = null;
      scheduleRender(true);
    }
    return;
  }
  const s = drag.start || {}; // Zwei Finger (pinch) haben keinen Startpunkt
  const dxs = e.clientX - s.cx, dys = e.clientY - s.cy;
  const far = Math.hypot(dxs, dys) > 4;
  switch (drag.mode) {
    case 'pinch': {
      if (pointers.size < 2) return;
      const [a, b] = [...pointers.values()];
      const dist = Math.hypot(a.x - b.x, a.y - b.y);
      const cx = (a.x + b.x) / 2, cy = (a.y + b.y) / 2;
      app.view.x = drag.vx + (cx - drag.cx);
      app.view.y = drag.vy + (cy - drag.cy);
      applyView();
      zoomAt(cx, cy, drag.z * (dist / drag.dist));
      drag.z = app.view.z;
      drag.dist = dist;
      drag.cx = cx;
      drag.cy = cy;
      drag.vx = app.view.x;
      drag.vy = app.view.y;
      return;
    }
    case 'pan':
      if (drag.right && !drag.moved) {
        if (!far) return;
        drag.moved = true;
        stage.classList.add('right-panning');
      }
      app.view.x = drag.vx + dxs;
      app.view.y = drag.vy + dys;
      applyView();
      return;
    case 'peel': {
      const stack = getEl(drag.id);
      if (!far || !stack) return;
      const start = drag.start;
      const note = peeled(stack, w.x, w.y);
      // Anlegen und Verschieben sind ein Schritt für Rückgängig
      begin();
      setEl(note);
      if (!getEl(note.id)) {
        commit();
        drag = null;
        return;
      }
      app.sel = new Set([note.id]);
      selectionChanged();
      startMove(e, { ...start, cx: e.clientX, cy: e.clientY, w });
      commit(); // schließt nur das eigene begin, das von startMove endet beim Loslassen
      drag.moved = true;
      return;
    }
    case 'laser':
      app.emit('laser', w, true);
      return;
    case 'formula': {
      const el = getEl(drag.id);
      if (el) formulaSetRef(drag.pick, cellAt(el, w.x, w.y));
      return;
    }
    case 'move': {
      if (!drag.moved && !far) return;
      if (!drag.moved) {
        if (drag.copy) drag = { ...drag, was: new Set(app.sel), ...moveState(s, true, true) };
        setBusy('move', [...app.sel]);
        drag.fromColumns = columnsOfSelection();
      }
      drag.moved = true;
      // Aus der Mausbewegung, nicht aus Weltpunkten: Führt die Moderation die Ansicht, wechselt sie mitten in der Geste
      let dx = dxs / s.z, dy = dys / s.z;
      // Umschalt: nur waagerecht oder senkrecht verschieben
      if (e.shiftKey) {
        if (Math.abs(dx) > Math.abs(dy)) dy = 0;
        else dx = 0;
      }
      guides = [];
      if (drag.ob) {
        if (app.settings.snap) {
          if (!e.shiftKey || dx) dx = snapV(drag.ob.x + dx) - drag.ob.x;
          if (!e.shiftKey || dy) dy = snapV(drag.ob.y + dy) - drag.ob.y;
        } else if (app.settings.smartGuides && !e.ctrlKey && !e.metaKey) {
          const thr = 6 / app.view.z;
          const nb = { x: drag.ob.x + dx, y: drag.ob.y + dy, w: drag.ob.w, h: drag.ob.h };
          const sx = !(e.shiftKey && !dx) && bestSnap([nb.x, nb.x + nb.w / 2, nb.x + nb.w], drag.cand.x, thr);
          const sy = !(e.shiftKey && !dy) && bestSnap([nb.y, nb.y + nb.h / 2, nb.y + nb.h], drag.cand.y, thr);
          // Gleiche Abstände haben Vorrang, wenn sie mindestens so nah liegen wie eine Kante
          const gx = !(e.shiftKey && !dx) && spacingSnap(nb, drag.cand.boxes, 'x', thr);
          const gy = !(e.shiftKey && !dy) && spacingSnap(nb, drag.cand.boxes, 'y', thr);
          const useGx = gx && (!sx || Math.abs(gx.d) <= Math.abs(sx.d));
          const useGy = gy && (!sy || Math.abs(gy.d) <= Math.abs(sy.d));
          if (useGx) dx += gx.d;
          else if (sx) dx += sx.d;
          if (useGy) dy += gy.d;
          else if (sy) dy += sy.d;
          // Hilfslinien an der endgültigen Position
          const fx = drag.ob.x + dx, fy = drag.ob.y + dy;
          if (useGx) guides.push(...gx.guides.map((g) => ({ ...g, v: fy + nb.h / 2 })));
          else if (sx) guides.push({ axis: 'x', v: sx.v, a: fy - 2000, b: fy + nb.h + 2000 });
          if (useGy) guides.push(...gy.guides.map((g) => ({ ...g, v: fx + nb.w / 2 })));
          else if (sy) guides.push({ axis: 'y', v: sy.v, a: fx - 2000, b: fx + nb.w + 2000 });
        }
        const p = { x: drag.ob.x + dx, y: drag.ob.y + dy };
        guides.push({ axis: 'label', x: p.x + drag.ob.w / 2, y: p.y + drag.ob.h + 18 / app.view.z, text: `X ${Math.round(p.x)}  Y ${Math.round(p.y)}`, color: '#495057' });
      }
      // Mindmap-Knoten über einem anderen: Loslassen hängt den Ast um. Mit Strg bleibt es beim Verschieben.
      const drop = drag.mind && !e.ctrlKey && !e.metaKey ? mindTargetAt(w, drag.mind) : null;
      mindDrop = drop && drop.id;
      if (drop) guides = [{ axis: 'label', x: drop.x + drop.w / 2, y: drop.y - 20 / app.view.z, text: T('Hier anhängen') }];
      for (const o of drag.origs) applyGeom(o, translated(o, dx, dy));
      app.emit('dragging', true);
      return;
    }
    case 'rotate': {
      // Ein Klick oder Tippen auf den Griff wackelt immer etwas: Das dreht noch nichts
      if (!far && !drag.moved) return;
      drag.moved = true;
      if (!drag.announced) setBusy('rotate', [...app.sel]);
      drag.announced = true;
      const c = drag.c;
      let deg = ((Math.atan2(w.y - c.y, w.x - c.x) - drag.a0) * 180) / Math.PI;
      const one = drag.origs.length === 1 ? drag.origs[0] : null;
      // Umschalt: in 15°-Schritten einrasten (ein Element auf ganze Winkel, mehrere um ganze Schritte)
      if (e.shiftKey) {
        const base = one ? rotOf(one) : 0;
        deg = Math.round((base + deg) / 15) * 15 - base;
      }
      for (const o of drag.origs) applyGeom(o, turnedEl(o, c, deg));
      const shown = one ? normAngle(rotOf(one) + deg) : normAngle(deg);
      guides = [{ axis: 'label', x: c.x, y: c.y, text: `${Math.round(shown)}°`, color: '#4262ff' }];
      app.emit('dragging', true);
      return;
    }
    case 'resize': {
      const ob = drag.ob;
      if (!ob || (!far && !drag.moved)) return;
      drag.moved = true;
      if (!drag.announced) setBusy('resize', [...app.sel]);
      drag.announced = true;
      if (drag.local) {
        localResize(e, w, s);
        app.emit('dragging', true);
        return;
      }
      const dx = w.x - s.w.x, dy = w.y - s.w.y;
      const k = drag.handle;
      const z = app.view.z, thr = 6 / z;
      const fromCenter = e.altKey;
      let x = ob.x, y = ob.y, x2 = ob.x + ob.w, y2 = ob.y + ob.h;
      if (k.includes('e')) x2 += dx;
      if (k.includes('w')) x += dx;
      if (k.includes('s')) y2 += dy;
      if (k.includes('n')) y += dy;
      guides = [];
      const smart = app.settings.smartGuides && !app.settings.snap && !e.ctrlKey && !e.metaKey;
      const eqTags = [];
      // Je Achse: Kante an Raster bzw. Kanten/Mitten/Tabellenlinien anderer Elemente einrasten – oder an die gleiche
      // Breite/Höhe eines anderen Elements; der nähere Treffer gewinnt
      const snapAxis = (axis) => {
        const [lo, hi] = axis === 'x' ? ['w', 'e'] : ['n', 's'];
        const moveLo = k.includes(lo), moveHi = k.includes(hi);
        if (!moveLo && !moveHi) return;
        let a0 = axis === 'x' ? x : y, a1 = axis === 'x' ? x2 : y2;
        const orig0 = axis === 'x' ? ob.x : ob.y, origLen = axis === 'x' ? ob.w : ob.h;
        if (fromCenter) {
          const d = axis === 'x' ? dx : dy;
          let len = Math.max(leastSide(origLen), origLen + (moveHi ? d : -d) * 2);
          if (app.settings.snap) len = Math.max(gridSize(), Math.round(len / gridSize()) * gridSize());
          a0 = orig0 + (origLen - len) / 2;
          a1 = a0 + len;
        }
        if (app.settings.snap && !fromCenter) {
          if (moveLo) a0 = snapV(a0);
          if (moveHi) a1 = snapV(a1);
        } else if (smart) {
          const edge = !fromCenter && bestSnap([moveHi ? a1 : a0], axis === 'x' ? drag.cand.x : drag.cand.y, thr);
          const size = drag.origs.length === 1 ? nearestSize(a1 - a0, axis === 'x' ? drag.cand.w : drag.cand.h, thr) : null;
          const ds = size === null ? Infinity : Math.abs(size - (a1 - a0));
          if (edge && Math.abs(edge.d) <= ds) {
            if (moveHi) a1 = edge.v;
            else a0 = edge.v;
            guides.push(axis === 'x' ? { axis: 'x', v: edge.v, a: y - 2000, b: y2 + 2000 } : { axis: 'y', v: edge.v, a: x - 2000, b: x2 + 2000 });
          } else if (size !== null) {
            if (fromCenter) {
              a0 = orig0 + (origLen - size) / 2;
              a1 = a0 + size;
            } else if (moveHi) a1 = a0 + size;
            else a0 = a1 - size;
            eqTags.push(axis === 'x' ? T('= Breite') : T('= Höhe'));
          }
        }
        if (axis === 'x') {
          x = a0;
          x2 = a1;
        } else {
          y = a0;
          y2 = a1;
        }
      };
      snapAxis('x');
      snapAxis('y');
      let bw = x2 - x, bh = y2 - y;
      // Seitenverhältnis: Umschalt (bei Bildern und Mehrfachauswahl umgekehrt: Umschalt löst es)
      const ratioDefault = drag.origs.some((o) => ['image', 'emoji', 'synced'].includes(o.type)) || drag.origs.length > 1;
      const keep = ratioDefault ? k.length === 2 && !e.shiftKey : e.shiftKey;
      if (keep && ob.w && ob.h) {
        // Mindestgröße einhalten, ohne das Seitenverhältnis zu verlieren
        const f = Math.max(leastScale(ob.w, ob.h), k.length === 2 ? Math.max(bw / ob.w, bh / ob.h) : k === 'e' || k === 'w' ? bw / ob.w : bh / ob.h);
        eqTags.length = 0;
        guides = guides.filter((g) => g.axis === 'label');
        const nw = ob.w * f, nh = ob.h * f;
        if (k.length === 1) {
          // Seitengriff mit Umschalt: andere Achse mittig mitskalieren
          if (k === 'e' || k === 'w') y = ob.y + (ob.h - nh) / 2;
          else x = ob.x + (ob.w - nw) / 2;
        } else {
          if (k.includes('w')) x = fromCenter ? ob.x + (ob.w - nw) / 2 : ob.x + ob.w - nw;
          if (k.includes('n')) y = fromCenter ? ob.y + (ob.h - nh) / 2 : ob.y + ob.h - nh;
          if (fromCenter) {
            x = ob.x + (ob.w - nw) / 2;
            y = ob.y + (ob.h - nh) / 2;
          }
        }
        bw = nw;
        bh = nh;
      } else ({ x, y, w: bw, h: bh } = atLeast({ x, y, w: bw, h: bh }, ob, k));
      const nb = { x, y, w: bw, h: bh };
      const single = drag.origs.length === 1 && k.length === 2;
      for (const o of drag.origs) applyGeom(o, scaleEl(o, ob, nb, single, e.shiftKey));
      // Größenanzeige
      const cur = drag.origs.length === 1 ? bounds(getEl(drag.origs[0].id) || nb) : nb;
      guides.push({ axis: 'label', x: cur.x + cur.w / 2, y: cur.y + cur.h + 18 / z, text: `${Math.round(cur.w)} × ${Math.round(cur.h)}${eqTags.length ? '  ' + eqTags.join(' ') : ''}`, color: eqTags.length ? '#e64980' : '#4262ff' });
      app.emit('dragging', true);
      return;
    }
    case 'marquee': {
      if (!far && !marquee) return;
      const r = rectFrom(s.w, w);
      marquee = r;
      const s2 = new Set(drag.base);
      for (const el of app.els.values()) {
        if (fold.hidden.has(el.id) || (drag.picking && (el.hidden || isLocked(el) || isBackdrop(el)))) continue;
        const b = bounds(el);
        if (el.type === 'frame' ? rectContains(r, b) : rectsIntersect(r, b)) s2.add(el.id);
      }
      app.sel = withGroups(s2);
      selectionChanged();
      return;
    }
    case 'zoom':
      if (!far) return;
      draftRect = rectFrom(s.w, w);
      scheduleRender(true);
      return;
    case 'lasso': {
      const last = lasso?.at(-1);
      if (!last || Math.hypot(w.x - last.x, w.y - last.y) * app.view.z < 4) return;
      lasso.push(w);
      scheduleRender(true);
      return;
    }
    case 'create': {
      if (!far) return;
      if (['shape', 'frame', 'text', 'table', 'sticky'].includes(drag.type)) {
        const square = e.shiftKey || (drag.type === 'sticky' && app.toolOpts.stickyShape !== 'wide');
        draftRect = boxFrom({ x: snapV(s.w.x), y: snapV(s.w.y) }, { x: snapV(w.x), y: snapV(w.y) }, square);
        scheduleRender(true);
      }
      return;
    }
    case 'connect':
    case 'qc': {
      if (drag.mode === 'qc' && !far) return;
      if (drag.mode === 'qc' && !drag.moved) {
        drag.moved = true;
        drag.from = { id: drag.src.id, side: drag.side };
        drag.fromEl = drag.src;
      }
      const t = connectTargetAt(e, w, drag.fromEl && drag.fromEl.id);
      hoverTarget = t;
      hoverAnchor = t ? anchorEnd(t, w) : null;
      scheduleRender(true);
      drag.to = hoverAnchor ? hoverAnchor.end : { x: snapV(w.x), y: snapV(w.y) };
      drawConnectorDraft();
      return;
    }
    case 'conn-end': {
      if (!far && !drag.moved) return;
      drag.moved = true;
      const c = getEl(drag.id);
      if (!c) return;
      const other = drag.end === 'from' ? c.to : c.from;
      const t = connectTargetAt(e, w, other.id);
      hoverTarget = t;
      hoverAnchor = t ? anchorEnd(t, w) : null;
      scheduleRender(true);
      setEl({ ...c, [drag.end]: hoverAnchor ? hoverAnchor.end : { x: snapV(w.x), y: snapV(w.y) } });
      return;
    }
    case 'bend': {
      if (!far) return;
      const c = getEl(drag.id);
      const g = c && connectorGeom(c, getEl);
      if (!g) return;
      // Knickpunkt an der passenden Stelle der Reihenfolge einfügen
      const tp = projectOnPath(g.poly, s.w).t;
      const tk = g.keys.map((k) => projectOnPath(g.poly, k).t);
      let index = 0;
      while (index < tk.length - 2 && tp > tk[index + 1]) index++;
      const wps = waypointsOf(c);
      wps.splice(index, 0, { x: w.x, y: w.y });
      setEl({ ...c, waypoints: wps });
      drag = { ...drag, mode: 'wp', index, moved: true };
      app.emit('dragging', true);
      return;
    }
    case 'wp': {
      if (!far && !drag.moved) return;
      drag.moved = true;
      const c = getEl(drag.id);
      if (!c) return;
      const wps = waypointsOf(c);
      if (drag.add) {
        wps.splice(drag.index, 0, { x: w.x, y: w.y });
        setEl({ ...c, waypoints: wps });
        drag.add = false;
        return;
      }
      if (!wps[drag.index]) return;
      const g = connectorGeom(c, getEl);
      // An Nachbarpunkten waagerecht/senkrecht einrasten (gerade Linien)
      let { x, y } = w;
      guides = [];
      if (g && !e.ctrlKey && !e.metaKey) {
        const thr = 8 / app.view.z;
        const nb = [g.keys[drag.index], g.keys[drag.index + 2]].filter(Boolean);
        for (const q of nb) {
          if (Math.abs(q.x - x) < thr) {
            x = q.x;
            guides.push({ axis: 'x', v: x, a: Math.min(y, q.y) - 40, b: Math.max(y, q.y) + 40 });
          }
          if (Math.abs(q.y - y) < thr) {
            y = q.y;
            guides.push({ axis: 'y', v: y, a: Math.min(x, q.x) - 40, b: Math.max(x, q.x) + 40 });
          }
        }
      }
      wps[drag.index] = { x: snapV(x), y: snapV(y) };
      setEl({ ...c, waypoints: wps });
      app.emit('dragging', true);
      return;
    }
    case 'tabsize': {
      // Grenze zwischen zwei Spalten/Zeilen verschieben; die übrigen bleiben gleich
      if (!far && !drag.moved) return;
      drag.moved = true;
      const t = getEl(drag.id);
      if (!t) return;
      const { xs, ys } = tableLayout(t);
      const lines = drag.axis === 'col' ? xs : ys, i = drag.index;
      // Mindestbreite – bei sehr kleinen Tabellen höchstens die Hälfte des verfügbaren Platzes
      const min = Math.min(16, (lines[i + 2] - lines[i]) * 0.45);
      let v = drag.axis === 'col' ? w.x : w.y;
      if (app.settings.snap) v = snapV(v);
      v = clamp(v, lines[i] + min, lines[i + 2] - min);
      const sizes = lines.slice(1).map((l, k) => l - lines[k]);
      sizes[i] = v - lines[i];
      sizes[i + 1] = lines[i + 2] - v;
      const total = drag.axis === 'col' ? t.w : t.h;
      tablePatch(t, { props: { [drag.axis === 'col' ? 'colW' : 'rowH']: sizes.map((sz) => sz / total) } });
      guides = [{ axis: 'label', x: drag.axis === 'col' ? v : t.x + t.w / 2, y: drag.axis === 'col' ? t.y - 14 / app.view.z : v, text: `${Math.round(sizes[i])} | ${Math.round(sizes[i + 1])}`, color: '#4262ff' }];
      app.emit('dragging', true);
      return;
    }
    case 'label': {
      if (!far && !drag.moved) return;
      drag.moved = true;
      const c = getEl(drag.id);
      const g = c && connectorGeom(c, getEl);
      if (!g) return;
      setEl({ ...c, labelPos: Math.round(projectOnPath(g.poly, w).t * 1000) / 1000 });
      return;
    }
    case 'draw': {
      if (e.shiftKey) {
        // Ab der Stelle, an der die Umschalttaste gedrückt wurde, eine Gerade; losgelassen geht es frei weiter
        drag.straight = drag.straight || drag.points.length;
        const from = drag.points[drag.straight - 1], end = straightEnd({ x: from[0], y: from[1] }, w);
        drag.points.length = drag.straight;
        drag.points.push([end.x, end.y, ...stylusPressure(e)]);
        drawDraft();
        return;
      }
      drag.straight = 0;
      const last = drag.points[drag.points.length - 1];
      if (Math.hypot(w.x - last[0], w.y - last[1]) * app.view.z < 2) return;
      drag.points.push([w.x, w.y, ...stylusPressure(e)]);
      drawDraft();
      return;
    }
    case 'erase':
      eraseAt(e, w);
      return;
  }
}

// Größe eines gedrehten Elements ändern: Zeiger in die ungedrehte Lage umrechnen, die gegenüberliegende Seite bleibt stehen
function localResize(e, w, s) {
  const o = drag.origs[0];
  const r = rotOf(o), c0 = centerOfBox(o);
  const p = rotatePoint(w, c0, -r), p0 = rotatePoint(s.w, c0, -r);
  const dx = p.x - p0.x, dy = p.y - p0.y;
  const k = drag.handle;
  const fromCenter = e.altKey;
  let x = o.x, y = o.y, x2 = o.x + o.w, y2 = o.y + o.h;
  // Alt: von der Mitte aus, die Gegenseite wandert spiegelbildlich mit
  const mx = k.includes('e') ? dx : k.includes('w') ? -dx : 0, my = k.includes('s') ? dy : k.includes('n') ? -dy : 0;
  if (k.includes('e') || (fromCenter && k.includes('w'))) x2 += mx;
  if (k.includes('w') || (fromCenter && k.includes('e'))) x -= mx;
  if (k.includes('s') || (fromCenter && k.includes('n'))) y2 += my;
  if (k.includes('n') || (fromCenter && k.includes('s'))) y -= my;
  let bw = x2 - x, bh = y2 - y;
  const keep = ['image', 'emoji', 'synced'].includes(o.type) ? k.length === 2 && !e.shiftKey : e.shiftKey;
  if (keep && o.w && o.h) {
    const f = Math.max(leastScale(o.w, o.h), k.length === 2 ? Math.max(bw / o.w, bh / o.h) : k === 'e' || k === 'w' ? bw / o.w : bh / o.h);
    const nw = o.w * f, nh = o.h * f;
    if (fromCenter || k === 'e' || k === 'w') y = o.y + (o.h - nh) / 2;
    else if (k.includes('n')) y = o.y + o.h - nh;
    if (fromCenter || k === 'n' || k === 's') x = o.x + (o.w - nw) / 2;
    else if (k.includes('w')) x = o.x + o.w - nw;
    bw = nw;
    bh = nh;
  } else ({ x, y, w: bw, h: bh } = atLeast({ x, y, w: bw, h: bh }, o, k));
  // Neue Mitte in der ungedrehten Lage, zurück in die Welt gedreht
  const m = rotatePoint({ x: x + bw / 2, y: y + bh / 2 }, c0, r);
  const nb = { x: m.x - bw / 2, y: m.y - bh / 2, w: bw, h: bh };
  applyGeom(o, scaleEl(o, { x: o.x, y: o.y, w: o.w, h: o.h }, nb, k.length === 2, e.shiftKey));
  const cur = getEl(o.id) || nb;
  const lb = bounds(cur);
  guides = [{ axis: 'label', x: lb.x + lb.w / 2, y: lb.y + lb.h + 18 / app.view.z, text: `${Math.round(cur.w)} × ${Math.round(cur.h)}`, color: '#4262ff' }];
}

// Nur Position/Größe auf den aktuellen Stand übertragen – Änderungen anderer (Text, Farbe) bleiben erhalten,
// und während des Ziehens gelöschte Elemente werden nicht wiederbelebt
const GEOM_KEYS = ['x', 'y', 'w', 'h', 'rotation', 'points', 'from', 'to', 'fontSize', 'waypoints'];
function applyGeom(orig, moved) {
  const cur = getEl(orig.id);
  if (!cur) return;
  // Tabellen: nur Lage und Größe senden, damit gleichzeitige Zelleingaben anderer erhalten bleiben
  if (cur.type === 'table' && !cur.hidden) {
    const props = {};
    for (const k of ['x', 'y', 'w', 'h']) if (k in moved && moved[k] !== cur[k]) props[k] = moved[k];
    if (Object.keys(props).length) tablePatch(cur, { props });
    return;
  }
  const n = { ...cur };
  for (const k of GEOM_KEYS) if (k in moved) n[k] = moved[k];
  setEl(n);
}

/* ---------------- Einrasten: Kandidaten, gleiche Abstände, gleiche Größen ---------------- */

// Kanten, Mitten und Tabellenlinien sichtbarer Elemente sowie deren Größen
function snapCandidates(exclude) {
  const vr = visibleRect();
  const area = { x: vr.x - vr.w, y: vr.y - vr.h, w: vr.w * 3, h: vr.h * 3 };
  const cand = { x: [], y: [], w: [], h: [], boxes: [] };
  for (const el of app.els.values()) {
    if (exclude.has(el.id) || el.hidden || fold.hidden.has(el.id) || el.type === 'connector' || el.type === 'pen' || el.type === 'comment') continue;
    const b = bounds(el);
    if (!rectsIntersect(b, area)) continue;
    cand.x.push(b.x, b.x + b.w / 2, b.x + b.w);
    cand.y.push(b.y, b.y + b.h / 2, b.y + b.h);
    // Zeilen- und Spaltenlinien von Tabellen (z. B. Wochen im Gantt-Diagramm)
    if (el.type === 'table') {
      const { xs, ys } = tableLayout(el);
      cand.x.push(...xs.slice(1, -1));
      cand.y.push(...ys.slice(1, -1));
    }
    if (el.type !== 'frame') {
      cand.w.push(b.w);
      cand.h.push(b.h);
      cand.boxes.push(b);
    }
    if (cand.boxes.length > 1500) break;
  }
  return cand;
}

// Gleiche Abstände: Position entlang einer Achse, an der der Abstand zum Nachbarn einem vorhandenen Abstand
// in derselben Reihe entspricht oder das Element mittig zwischen zwei Nachbarn liegt
function spacingSnap(nb, boxes, axis, thr) {
  const [p, s, q, t] = axis === 'x' ? ['x', 'w', 'y', 'h'] : ['y', 'h', 'x', 'w'];
  const row = boxes.filter((b) => b[q] < nb[q] + nb[t] && b[q] + b[t] > nb[q]).sort((a, b) => a[p] - b[p]);
  if (!row.length) return null;
  const mid = nb[p] + nb[s] / 2;
  const before = row.filter((b) => b[p] + b[s] <= mid).sort((a, b) => b[p] + b[s] - (a[p] + a[s]))[0];
  const after = row.filter((b) => b[p] >= mid).sort((a, b) => a[p] - b[p])[0];
  const gaps = [];
  for (let i = 1; i < row.length; i++) {
    const g = row[i][p] - (row[i - 1][p] + row[i - 1][s]);
    if (g > 0.5) gaps.push({ g, a: row[i - 1], b: row[i] });
  }
  const opts = [];
  if (before && after) {
    const v = (before[p] + before[s] + after[p] - nb[s]) / 2;
    if (v > before[p] + before[s]) opts.push({ v, g: v - (before[p] + before[s]), marks: [[before[p] + before[s], v], [v + nb[s], after[p]]] });
  }
  for (const { g, a, b } of gaps) {
    if (before) opts.push({ v: before[p] + before[s] + g, g, marks: [[before[p] + before[s], before[p] + before[s] + g], [a[p] + a[s], b[p]]] });
    if (after) opts.push({ v: after[p] - g - nb[s], g, marks: [[after[p] - g, after[p]], [a[p] + a[s], b[p]]] });
  }
  let best = null;
  for (const o of opts) {
    const d = o.v - nb[p];
    if (Math.abs(d) <= thr && (!best || Math.abs(d) < Math.abs(best.d))) best = { ...o, d };
  }
  if (!best) return null;
  const level = nb[q] + nb[t] / 2;
  best.guides = best.marks.map(([a, b]) => ({ axis: axis === 'x' ? 'gapx' : 'gapy', v: level, a, b, label: String(Math.round(best.g)) }));
  return best;
}

function nearestSize(v, list, thr) {
  let best = null;
  for (const c of list) if (Math.abs(c - v) <= thr && (best === null || Math.abs(c - v) < Math.abs(best - v))) best = c;
  return best;
}

function bestSnap(vals, cands, thr) {
  let best = null;
  for (const v of vals) {
    for (const c of cands) {
      const d = c - v;
      if (Math.abs(d) <= thr && (!best || Math.abs(d) < Math.abs(best.d))) best = { d, v: c };
    }
  }
  return best;
}

// Formel: Klick oder Ziehen über Zellen derselben Tabelle fügt Bezug oder Bereich ein, statt die Eingabe zu beenden
function formulaClick(e) {
  if (drag && drag.mode === 'formula') return true; // zweiter Finger
  if (!formulaEditing()) return false;
  const hit = hitInfo(e.target);
  if (!hit || hit.el.id !== app.editing.id || !formulaWantsRef()) return false;
  e.preventDefault();
  const w = toWorld(e.clientX, e.clientY);
  const cell = cellAt(hit.el, w.x, w.y);
  const pick = { anchor: cell, start: editor.selectionStart, end: editor.selectionEnd };
  formulaSetRef(pick, cell);
  // Den Fokus behält die Eingabe, auch wenn der Browser ihn beim Klick wegnimmt
  setTimeout(() => editor.focus(), 0);
  drag = { mode: 'formula', start: { cx: e.clientX, cy: e.clientY, w }, pick, id: hit.el.id };
  return true;
}

// Kanban auf dem Board: Wer eine Karte in eine Spalte zieht, setzt ihren Status. Name der Spalte ist ihre Überschrift.
const statusZones = () => [...app.els.values()].filter((z) => z.statusCol && !z.hidden);
function columnAt(el, zones = statusZones()) {
  const c = { x: el.x + el.w / 2, y: el.y + el.h / 2 };
  const zone = zones
    .filter((z) => c.x >= z.x && c.x <= z.x + z.w && c.y >= z.y && c.y <= z.y + z.h)
    .sort((a, b) => a.w * a.h - b.w * b.h)[0];
  return zone ? columnNameOf(zone) : '';
}

// Neue Karten übernehmen den Status der Spalte, in der sie entstehen
export function inColumn(el) {
  const status = el.type === 'card' ? columnAt(el) : '';
  return status ? { ...el, status } : el;
}

const columnHead = (zone) => [...app.els.values()]
  .filter((e) => e.id !== zone.id && e.type === 'shape' && String(e.text ?? '').trim() && e.x >= zone.x - 1 && e.x + e.w <= zone.x + zone.w + 1 && e.y >= zone.y - 1 && e.y < zone.y + 100)
  .sort((a, b) => a.y - b.y)[0];

function columnNameOf(zone) {
  const head = columnHead(zone);
  return head ? columnName(head.text) : '';
}

// Spaltennamen des Boards in der Reihenfolge von links nach rechts (für die Kanban-Ansicht)
export const boardColumns = () => [...app.els.values()].filter((z) => z.statusCol && !z.hidden).sort((a, b) => a.x - b.x).map(columnNameOf).filter(Boolean);

// Spalten beim Start des Ziehens: Nur ein Wechsel setzt den Status, sonst machte ein kleiner Zug eine Änderung aus der
// Kanban-Ansicht rückgängig. Karten aus Jira oder Azure bleiben außen vor: Ziehen auf dem Board darf kein Ticket umstellen.
function columnsOfSelection() {
  const zones = statusZones();
  return new Map(selectedEls().filter((e) => e.type === 'card').map((e) => [e.id, columnAt(e, zones)]));
}

/** Sichtbare Karten, die diese Karte blockieren. Gelöschte und fremde private Karten entfallen. */
export const cardBlockers = (card) => (card.blockedBy || []).map(getEl).filter((c) => c?.type === 'card' && !c.hidden);

/** Würde „card wird von other blockiert“ einen Kreis schließen? */
export function closesCycle(card, other) {
  const seen = new Set();
  const todo = [other.id];
  while (todo.length) {
    const id = todo.pop();
    if (id === card.id) return true;
    if (seen.has(id)) continue;
    seen.add(id);
    todo.push(...(getEl(id)?.blockedBy || []));
  }
  return false;
}

/** Neue Karte mit Titel in einer Spalte der Kanban-Ansicht. Liegt die Spalte auf dem Board, landet die Karte dort. */
export function addCardToColumn(title, status, values = {}) {
  const c = freeCenter(300, 140);
  const el = makeElement('card', snapV(c.x), snapV(c.y), { title, ...(status ? { status } : {}), ...values });
  act(() => {
    setEl(el);
    if (status) cardToColumn(el.id, status);
  });
  return el.id;
}

// Status aus der Kanban-Ansicht: Die Karte zieht auf dem Board in die passende Spalte, sonst widersprächen sich beide
export function cardToColumn(id, status) {
  const card = getEl(id);
  if (!card || isLocked(card)) return;
  const zone = [...app.els.values()].find((z) => z.statusCol && !z.hidden && columnNameOf(z) === status);
  if (!zone || columnAt(card) === status) return;
  // Auch was unter einer Spalte liegt, die nicht wachsen durfte, gehört dazu
  const below = (e) => e.x + e.w / 2 >= zone.x && e.x + e.w / 2 <= zone.x + zone.w && e.y >= zone.y;
  const inside = [...app.els.values()].filter((e) => e.type === 'card' && e.id !== id && below(e) && (columnAt(e) === status || e.status === status));
  const y = Math.max(zone.y + 90, ...inside.map((e) => e.y + e.h + 16));
  setEl({ ...card, x: zone.x + (zone.w - card.w) / 2, y });
  growColumn(zone, y + card.h + 16);
}

const framesAround = (el) => [...app.els.values()].filter((f) => f.type === 'frame' && !f.hidden && !f.modLock && rectContains(bounds(f), bounds(el)));

// Die volle Spalte wird länger, ihr Frame mit: Sonst rutschte sie aus ihm heraus und bliebe beim Verschieben zurück
function growColumn(zone, bottom) {
  if (bottom <= zone.y + zone.h || zone.modLock) return;
  const around = framesAround(zone);
  setEl({ ...zone, h: bottom - zone.y });
  for (const f of around) if (bottom + COLUMN_MARGIN > f.y + f.h) setEl({ ...f, h: bottom + COLUMN_MARGIN - f.y });
}

const COLUMN_MARGIN = 40;
const COLUMN_DROP = ['modLock', 'groupId', 'priv', 'privName', 'anon', 'reactions', 'votes', 'link', 'linkTo', 'tags', 'ext', 'approval', 'stack'];

// Neue Spalte rechts neben der letzten, nach deren Vorbild. Ohne Spalten auf dem Board: false.
export function addBoardColumn(name) {
  const zones = [...app.els.values()].filter((z) => z.statusCol && !z.hidden && columnNameOf(z)).sort((a, b) => a.x - b.x);
  const last = zones.at(-1);
  if (!last || app.viewOnly) return false;
  const before = zones.at(-2);
  const gap = before ? Math.max(0, last.x - before.x - before.w) : NEXT_GAP;
  const dx = last.w + gap;
  const copy = (o, extra = {}) => {
    // Spaltenflächen älterer Boards haben noch kein backdrop: Die Kopie soll dieselbe Ebene behalten
    const n = { ...clone(o), id: uid(), z: nextZ(), x: o.x + dx, author: app.user.name || '', backdrop: isBackdrop(o), ...extra };
    for (const k of COLUMN_DROP) delete n[k];
    return n;
  };
  const around = framesAround(last);
  act(() => {
    setEl(copy(last));
    setEl(copy(columnHead(last), { text: name, runs: undefined }));
    const right = last.x + dx + last.w + COLUMN_MARGIN;
    for (const f of around) if (right > f.x + f.w) setEl({ ...f, w: right - f.x });
  });
  return true;
}

function applyColumnStatus(from) {
  let last = '';
  for (const el of selectedEls()) {
    if (el.type !== 'card' || el.ext || isLocked(el)) continue;
    const status = columnAt(getEl(el.id));
    if (!status || status === from?.get(el.id) || status === el.status) continue;
    updateEl(el.id, { status });
    last = status;
  }
  if (last) toast(T`Status: ${last}`, 1800);
}

// Das Kontextmenü meldet der Browser je nach System beim Drücken (Linux, macOS) oder nach dem Loslassen (Windows). Beim
// Drücken steht noch nicht fest, ob gezogen wird: Dann wartet es hier. Nach dem Ziehen entfällt es in beiden Fällen.
let heldMenu = null;
let noMenuUntil = 0;
export function holdContextMenu(e) {
  if (e.released) return false;
  if (drag?.right) {
    heldMenu = { x: e.clientX, y: e.clientY, target: e.target };
    return true;
  }
  return Date.now() < noMenuUntil;
}

function endRightDrag(d) {
  stage.classList.remove('right-panning');
  if (d.moved) noMenuUntil = Date.now() + 400;
  else if (heldMenu) {
    const ev = new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: heldMenu.x, clientY: heldMenu.y });
    ev.released = true;
    (heldMenu.target.isConnected ? heldMenu.target : stage).dispatchEvent(ev);
  }
  heldMenu = null;
}

// Neue Notiz nach dem Vorbild eines Stapels: Farbe, Größe und Schrift sind vorgegeben, der Text ist leer
function peeled(stack, x, y) {
  const look = Object.fromEntries(['fill', 'textColor', 'font', 'fontSize', 'align', 'valign'].filter((k) => stack[k] !== undefined).map((k) => [k, stack[k]]));
  return makeElement('sticky', x, y, { ...look, x: x - stack.w / 2, y: y - stack.h / 2, w: stack.w, h: stack.h });
}

/** Ohne Ziehen: Die neue Notiz liegt neben dem Stapel, bei weiteren etwas versetzt, und lässt sich gleich beschreiben */
export function takeNote(id) {
  const stack = getEl(id);
  if (!stack?.stack || (app.viewOnly && !app.notesOpen)) return;
  let x = stack.x + stack.w * 1.5 + 40, y = stack.y + stack.h / 2;
  const taken = () => [...app.els.values()].some((e) => e.type === 'sticky' && Math.abs(e.x + e.w / 2 - x) < 4 && Math.abs(e.y + e.h / 2 - y) < 4);
  for (let i = 0; i < 200 && taken(); i++) [x, y] = [x + 24, y + 24];
  const note = peeled(stack, x, y);
  createAndEdit(note.id, () => {
    setEl(note);
    if (!getEl(note.id)) return;
    setSelection([note.id]);
    reveal(bounds(getEl(note.id)));
  }, false);
}

function onUp(e) {
  if (palm(e)) return void pointers.delete(e.pointerId);
  if (e.pointerId === penDown) penDown = null;
  pointers.delete(e.pointerId);
  if (!pointers.size) {
    clearBusy('move');
    clearBusy('resize');
    clearBusy('rotate');
  }
  if (!drag) return;
  const d = drag;
  if (d.right) {
    drag = null;
    endRightDrag(d);
    return;
  }
  if (d.mode === 'pinch') {
    if (pointers.size < 2) drag = null;
    return;
  }
  drag = null;
  const w = toWorld(e.clientX, e.clientY);
  const far = Math.hypot(e.clientX - d.start.cx, e.clientY - d.start.cy) > 4;
  if (far && (d.mode === 'marquee' || d.mode === 'pan')) navigationHint();
  if (d.sticker && !far && !d.moved && e.type === 'pointerup') app.emit('tapSticker', d.sticker);
  if (d.tap && !far && e.type === 'pointerup') setSelection(d.tapSelect ? [d.tapSelect] : []);
  if (d.mode === 'peel') {
    if (e.type === 'pointerup') {
      if (app.viewOnly) takeNote(d.id);
      else setSelection([d.id]);
    }
    return;
  }
  stage.classList.remove('panning');
  guides = [];
  const hadHover = hoverTarget;
  hoverTarget = null;
  hoverAnchor = null;
  const attachTo = mindDrop;
  mindDrop = null;
  switch (d.mode) {
    case 'move':
      if (d.moved && attachTo && e.type === 'pointerup' && !e.ctrlKey && !e.metaKey && mindAttach(d.mind.id, attachTo, d.origs)) scheduleRender(true);
      else if (d.moved) {
        applyColumnStatus(d.fromColumns);
        reanchorMoved(d.origs);
      }
      commit();
      if (d.clickComment && !d.moved) app.emit('openComment', d.clickComment);
      if (d.clickSelect && !d.moved) setSelection([d.clickSelect]);
      if (d.cellClick && !d.moved) {
        const [r, c] = d.cellClick.cell;
        const cs = app.cellSel;
        app.cellSel = d.cellClick.extend && cs && cs.id === d.cellClick.id ? { ...cs, r1: r, c1: c } : { id: d.cellClick.id, r0: r, c0: c, r1: r, c1: c };
        scheduleRender(true);
        app.emit('selection');
      }
      if (d.toggleOff && !d.moved) {
        const s2 = new Set(app.sel);
        d.toggleOff.forEach((i) => s2.delete(i));
        app.sel = s2;
        selectionChanged();
      }
      if (d.clickSelectSingle && !d.moved) {
        // ohne Gruppenerweiterung: nur dieses Element
        app.sel = new Set([d.clickSelectSingle]);
        selectionChanged();
        toast(T('Einzelnes Element der Gruppe ausgewählt – Klick daneben wählt wieder die ganze Gruppe'), 2500);
      }
      app.emit('dragging', false);
      break;
    case 'resize':
    case 'rotate':
      commit();
      app.emit('dragging', false);
      break;
    case 'marquee':
      marquee = null;
      if (!far && d.pendingSelect) {
        const unit = withGroups([d.pendingSelect]);
        setSelection(!d.additive ? [d.pendingSelect] : d.base.has(d.pendingSelect) ? [...d.base].filter((id) => !unit.has(id)) : [...d.base, d.pendingSelect]);
      }
      break;
    case 'zoom': {
      const r = draftRect;
      draftRect = null;
      if (e.type === 'pointercancel') break;
      if (far && r && r.w * app.view.z > 4 && r.h * app.view.z > 4) fitTo(r, { pad: 0, maxZ: 8 });
      else if (!far) zoomAt(e.clientX, e.clientY, app.view.z * (e.altKey || e.shiftKey ? 1 / 1.5 : 1.5));
      break;
    }
    case 'lasso': {
      const path = lasso;
      lasso = null;
      if (e.type === 'pointercancel' || !path || path.length < 3) break;
      const ids = inLasso([...app.els.values()].filter((el) => !fold.hidden.has(el.id)), path, getEl).map((el) => el.id);
      if (!ids.length) {
        toast(T('Nichts ausgewählt. Ein Element zählt, wenn mindestens 90 % davon im umfahrenen Bereich liegen.'), 4000);
        break;
      }
      // Zurück zur Auswahl: Erst dort erscheint die Leiste, und die nächste Geste soll verschieben
      setTool('select');
      setSelection([...d.base, ...ids]);
      break;
    }
    case 'create': {
      const r = draftRect;
      draftRect = null;
      if (e.type === 'pointercancel') break;
      // Ein verwackelter Klick ist kein Aufziehen
      const sized = r && far && Math.max(r.w, r.h) * app.view.z >= 12;
      if (!far || !sized) madeAt = { x: e.clientX, y: e.clientY, at: Date.now() };
      let el;
      if (d.line && !sized && getEl(d.line)) {
        afterCreate();
        insertIntoLine(d.line, app.toolOpts.shape, d.start.w);
        break;
      }
      if (sized) {
        el = makeElement(d.type, 0, 0, toolLook(d.type));
        Object.assign(el, { x: r.x, y: r.y, w: Math.max(r.w, 20), h: Math.max(r.h, 20) });
        if (d.type === 'text' || d.type === 'code') el = autoHeight(el);
      } else {
        el = makeElement(d.type, snapV(d.start.w.x), snapV(d.start.w.y), toolLook(d.type));
      }
      el = inColumn(el);
      if (d.type === 'shape') rememberShape(el.shape);
      afterCreate();
      if (el.type === 'card') {
        createCard(el);
        break;
      }
      if (typesFirst(el)) {
        addAndType(el);
        break;
      }
      act(() => setEl(el));
      setSelection([el.id]);
      if (el.type === 'frame' || el.type === 'doc') startEdit(el.id);
      break;
    }
    case 'connect': {
      layerDraft.innerHTML = '';
      if (e.type === 'pointercancel' || !d.to || (!far && !hadHover)) break;
      if (!d.from.id && !d.to.id && Math.hypot(d.to.x - d.from.x, d.to.y - d.from.y) < 10) break;
      const c = makeElement('connector', 0, 0, { from: d.from, to: d.to });
      act(() => setEl(c));
      setSelection([c.id]);
      break;
    }
    case 'qc': {
      layerDraft.innerHTML = '';
      if (e.type === 'pointercancel') break;
      if (!d.moved) madeAt = { x: e.clientX, y: e.clientY, at: Date.now() };
      quickConnect(d, w, hadHover);
      break;
    }
    case 'bend':
      commit();
      if (d.cycleTo) {
        setSelection([d.cycleTo]);
        toast(T('Mehrere Linien liegen hier übereinander – jeder weitere Klick wählt die nächste'), 2500);
      }
      break;
    case 'conn-end':
    case 'wp':
    case 'label':
    case 'tabsize':
      commit();
      app.emit('dragging', false);
      break;
    case 'draw': {
      layerDraft.innerHTML = '';
      const hl = app.tool === 'highlighter';
      const els = strokesOf(d.points).map((points) => ({
        id: uid(), type: 'pen', z: nextZ(), ...penBox(points),
        stroke: hl ? app.toolOpts.hlColor : app.toolOpts.penColor,
        strokeWidth: hl ? Math.max(12, app.toolOpts.penWidth * 4) : app.toolOpts.penWidth,
        opacity: hl ? 0.45 : 1,
        ...onActiveLayer(),
      }));
      act(() => els.forEach((el) => setEl(el)));
      break;
    }
    case 'erase':
      commit();
      break;
    case 'laser':
      app.emit('laser', w, false);
      break;
  }
  scheduleRender(true);
}

/** Form in eine Verbindung einfügen: Sie wird an der Stelle at (sonst in der Mitte) geteilt. Ein Schritt für Rückgängig. */
export function insertIntoLine(id, kind, at = null) {
  const line = getEl(id);
  if (app.viewOnly || line?.type !== 'connector' || line.hidden || isLocked(line)) return;
  const parts = splitLine(line, makeElement('shape', 0, 0, { shape: kind }), at, getEl, uid());
  if (!parts) return;
  const make = () => {
    setEl(parts.shape);
    setEl(parts.first);
    setEl(parts.second);
    setSelection([parts.shape.id]);
  };
  rememberShape(kind);
  if (typesFirst(parts.shape)) createAndEdit(parts.shape.id, make, false);
  else act(make);
}

function rectFrom(a, b) {
  return { x: Math.min(a.x, b.x), y: Math.min(a.y, b.y), w: Math.abs(a.x - b.x), h: Math.abs(a.y - b.y) };
}

function drawDraft() {
  const d = drag;
  const hl = app.tool === 'highlighter';
  const color = hl ? app.toolOpts.hlColor : app.toolOpts.penColor;
  const width = hl ? Math.max(12, app.toolOpts.penWidth * 4) : app.toolOpts.penWidth;
  layerDraft.innerHTML = `<path d="${penPath(d.points)}" fill="none" stroke="${color}" stroke-width="${width}" stroke-linecap="round" stroke-linejoin="round" stroke-opacity="${hl ? 0.45 : 1}"/>`;
}

function drawConnectorDraft() {
  const d = drag;
  const tmp = { id: '_draft', type: 'connector', from: d.from, to: d.to, stroke: '#4262ff', strokeWidth: 2, routing: app.toolOpts.routing, arrowEnd: true };
  layerDraft.innerHTML = renderElement(tmp, { get: getEl });
}

// Nur Stifte liefern echten Druck; die Maus meldet immer denselben Wert
const stylusPressure = (e) => (e.pointerType === 'pen' && e.pressure > 0 ? [Math.round(e.pressure * 100) / 100] : []);

export const ERASER_SIZES = [10, 20, 40, 80]; // Durchmesser in Bildschirmpunkten
const eraserSize = () => (ERASER_SIZES.includes(app.toolOpts.eraserSize) ? app.toolOpts.eraserSize : 20);

// Der Mauszeiger zeigt beim teilweisen Radieren, wie viel verschwindet
export function syncEraserCursor() {
  const s = eraserSize(), c = s / 2 + 1;
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${s + 2}" height="${s + 2}"><circle cx="${c}" cy="${c}" r="${s / 2}" fill="#fff" fill-opacity=".35" stroke="#fff" stroke-width="2"/><circle cx="${c}" cy="${c}" r="${s / 2}" fill="none" stroke="#1a1a1a"/></svg>`;
  if (app.toolOpts.eraser === 'part') stage.style.setProperty('--eraser-cursor', `url("data:image/svg+xml,${encodeURIComponent(svg)}") ${c} ${c}, cell`);
  else stage.style.removeProperty('--eraser-cursor');
}

// Deckt dieses Element Striche unter ihm zu? Was man nicht sieht, wird nicht wegradiert.
const COVERING = new Set(['scale', 'sticky', 'card', 'table', 'code', 'file', 'chart', 'image', 'link', 'doc', 'synced']);
const covers = (el) => alphaOf(el) >= 1 && (COVERING.has(el.type) || (el.type === 'shape' && !!el.fill && el.fill !== 'none' && el.fill !== 'transparent'));

// Zugedeckte Fläche. Runde und eckige Formen füllen ihren Rahmen nicht aus: Bei ihnen zählt nur die Mitte.
const lidBox = (el) => {
  const k = el.type === 'shape' && !['rect', 'roundrect'].includes(el.shape) ? 0.15 : 0;
  return { x: el.x + el.w * k, y: el.y + el.h * k, w: el.w * (1 - 2 * k), h: el.h * (1 - 2 * k), deg: rotOf(el) };
};

// Nur entfernen, was der Radierer zwischen letzter und jetziger Lage überstreicht. Der Strich zerfällt dabei in eigene Elemente;
// das längste Stück behält die Kennung, damit Verbinder und Kommentare daran hängen bleiben.
function erasePart(w) {
  const from = drag.last;
  drag.last = w;
  const size = eraserSize() / 2 / app.view.z;
  const pad = size + 60; // reicht auch für breite Striche
  const area = { x: Math.min(from.x, w.x) - pad, y: Math.min(from.y, w.y) - pad, w: Math.abs(from.x - w.x) + pad * 2, h: Math.abs(from.y - w.y) + pad * 2 };
  const lids = [...app.els.values()].filter((el) => covers(el) && !el.hidden && !isFolded(el.id) && rectsIntersect(area, bounds(el)));
  for (const el of [...app.els.values()]) {
    if (el.type !== 'pen' || isLocked(el) || el.hidden || isFolded(el.id)) continue;
    const r = size + (el.strokeWidth || 3) / 2;
    const b = bounds(el);
    if (b.x > Math.max(from.x, w.x) + r || b.x + b.w < Math.min(from.x, w.x) - r || b.y > Math.max(from.y, w.y) + r || b.y + b.h < Math.min(from.y, w.y) - r) continue;
    const c = centerOfBox(el), deg = rotOf(el);
    const points = (el.points || []).map(([x, y, ...p]) => {
      const q = rotatePoint({ x: el.x + x, y: el.y + y }, c, deg);
      return [q.x, q.y, ...p];
    });
    const left = eraseStroke(points, from, w, r, Math.max(1, (el.strokeWidth || 3) / 4), lids.filter((l) => renderOrder(el, l) < 0).map(lidBox));
    if (!left) continue;
    const rest = left.flatMap(strokesOf);
    if (!rest.length) {
      deleteEl(el.id);
      continue;
    }
    const length = (pts) => pts.reduce((s, p, i) => (i ? s + Math.hypot(p[0] - pts[i - 1][0], p[1] - pts[i - 1][1]) : 0), 0);
    rest.sort((p, q) => length(q) - length(p));
    const { rotation, ...base } = el;
    rest.forEach((pts, i) => {
      const next = { ...base, ...penBox(pts) };
      if (i) {
        next.id = uid();
        for (const k of ['reactions', 'votes', 'approval', 'ext']) delete next[k];
      }
      setEl(next);
    });
  }
}

// Sehr lange Züge werden mehrere Striche, die am selben Punkt aneinanderstoßen
function strokesOf(points) {
  const most = Limits.MAX.penPoints, out = [];
  for (let at = 0; !at || at < points.length - 1; at += most - 1) out.push(points.slice(at, at + most));
  return out;
}

// Lage, Größe und Punkte eines Strichs aus Weltpunkten
function penBox(pts) {
  // Kein Math.min(...): Mit sehr vielen Punkten reichte der Aufrufstapel nicht
  let x = Infinity, y = Infinity, right = -Infinity, bottom = -Infinity;
  for (const [px, py] of pts) {
    x = Math.min(x, px);
    y = Math.min(y, py);
    right = Math.max(right, px);
    bottom = Math.max(bottom, py);
  }
  return {
    x, y, w: Math.max(1, right - x), h: Math.max(1, bottom - y),
    points: pts.map(([px, py, ...p]) => [Math.round((px - x) * 10) / 10, Math.round((py - y) * 10) / 10, ...p.map((v) => Math.round(v * 100) / 100)]),
  };
}

function eraseAt(e, w) {
  if (app.toolOpts.eraser === 'part') return erasePart(w);
  const t = document.elementFromPoint(e.clientX, e.clientY);
  const hit = hitInfo(t);
  if (hit && hit.el.type === 'pen' && !isLocked(hit.el)) deleteEl(hit.el.id);
}

const OPPOSITE = { top: 'bottom', bottom: 'top', left: 'right', right: 'left' };

function quickConnect(d, w, target) {
  const src = d.src;
  if (!src) return;
  if (d.moved && target) {
    const c = makeElement('connector', 0, 0, { from: { id: src.id, side: rotOf(src) ? undefined : d.side }, to: { id: target.id } });
    act(() => setEl(c));
    setSelection([c.id]);
    return;
  }
  // neues Element in Pfeilrichtung (Klick) oder am Ablagepunkt (Ziehen)
  let copy = { ...clone(withoutAttachments(src)), id: uid(), z: nextZ(), text: '', title: src.type === 'card' ? T('Neue Karte') : src.title, description: '', groupId: undefined, author: app.user.name || '' };
  for (const k of ['src', 'collapsed', ...ONLY_ORIGINAL]) delete copy[k];
  // Gedrehte Quelle: Die neue Form steht gerade neben ihrer Hülle, die Linie sucht sich die Seiten selbst
  const turned = !!rotOf(src);
  delete copy.rotation;
  if (src.type === 'image') {
    for (const k of ['crop', 'mask', 'radius', 'borderColor', 'borderWidth', 'borderOpacity', 'origW', 'fileRef', 'alt', 'name']) delete copy[k];
    Object.assign(copy, { type: 'shape', shape: 'roundrect', fill: '#ffffff', stroke: '#1a1a1a', strokeWidth: 2, fontSize: 18 });
    copy.w = 200;
    copy.h = 120;
  }
  if (d.moved) {
    copy.x = w.x - copy.w / 2;
    copy.y = w.y - copy.h / 2;
  } else {
    const gap = 100;
    const sb = bounds(src);
    if (d.side === 'right') copy.x = sb.x + sb.w + gap, copy.y = sb.y + (sb.h - copy.h) / 2;
    if (d.side === 'left') copy.x = sb.x - gap - copy.w, copy.y = sb.y + (sb.h - copy.h) / 2;
    if (d.side === 'bottom') copy.y = sb.y + sb.h + gap, copy.x = sb.x + (sb.w - copy.w) / 2;
    if (d.side === 'top') copy.y = sb.y - gap - copy.h, copy.x = sb.x + (sb.w - copy.w) / 2;
  }
  const toSide = d.moved || turned ? undefined : OPPOSITE[d.side];
  copy = inColumn(copy);
  const c = makeElement('connector', 0, 0, { from: { id: src.id, side: turned ? undefined : d.side }, to: { id: copy.id, side: toSide } });
  const make = () => {
    setEl(copy);
    setEl(c);
    reveal(bounds(copy));
  };
  if (copy.type === 'card') {
    act(make);
    setSelection([copy.id]);
    return;
  }
  // Wie bei Tab: Eine leer verlassene Notiz verschwindet samt Linie
  createAndEdit(copy.id, make, ['sticky', 'shape', 'text'].includes(copy.type));
}

/* Doppelklick: bearbeiten bzw. neue Notiz */
// Griffe liegen über dem Gewählten. Ein Doppelklick darauf meint, was darunter liegt; Drehgriff und Verbindungspunkte haben nichts darunter.
function gripTarget(e, grip) {
  if (grip.dataset.qc || grip.dataset.handle === 'rotate') return null;
  const sel = selectedEls();
  if (sel.length === 1) return { el: sel[0], frameTitle: true };
  const under = document.elementsFromPoint(e.clientX, e.clientY).map(hitInfo).find(Boolean);
  return under && !(under.el.type === 'frame' && !under.frameTitle) ? under : null; // eine Frame-Fläche zählt wie leere Fläche
}

stage.addEventListener('dblclick', (e) => {
  if (justMade(e)) return;
  // Zwei schnelle Tipps im Auswahlmodus heißen an und wieder ab, nicht bearbeiten
  if (app.touchPick) return;
  // Diese Werkzeuge haben jeden der beiden Klicks schon verarbeitet
  if (['zoom', 'laser', 'lasso'].includes(app.tool)) return;
  // Dateianhänge öffnen auch Betrachter (Vorschau bzw. Download)
  const grip = e.target.closest?.('[data-handle]:not([data-handle^="wp-"]), [data-qc]');
  const fh = grip ? gripTarget(e, grip) : hitInfo(e.target);
  if (grip && !fh) return;
  if (fh && fh.el.type === 'file') return app.emit('openFile', fh.el.id);
  if (fh && fh.el.type === 'doc' && !stage.classList.contains('voting')) return app.emit('openDoc', fh.el.id);
  if (fh && fh.el.type === 'synced' && !stage.classList.contains('voting')) return app.emit('openSynced', fh.el.id);
  if (fh && fh.el.type === 'link' && !fh.el.hidden) return e.target.closest?.('.embed-btn') ? undefined : app.emit('openLinkCard', fh.el.id);
  if (e.target === editor || editor.contains(e.target) || stage.classList.contains('voting') || e.target.closest?.('[data-fold], .flip-btn, .card-files, [data-scale]')) return;
  // Beim Ansehen entsteht keine Auswahl: Der Doppelklick führt zur Tabellenansicht. Links und Reaktionen gelten schon je Klick.
  if (app.viewOnly && fh?.el.type === 'table' && !fh.el.hidden && ['select', 'hand'].includes(app.tool)) {
    return e.target.closest?.('[data-href], .link-badge, .reaction-chip') ? undefined : app.emit('openTableView', fh.el.id);
  }
  if (app.notesOpen && fh && !ownNote(fh.el) && !(fh.el.type === 'frame' && !fh.frameTitle)) {
    if (fh.el.type !== 'comment') explainReadOnly();
    return;
  }
  if (app.viewOnly && !app.notesOpen) {
    if (fh?.el.type !== 'comment') explainReadOnly();
    return;
  }
  // Doppelklick auf einen Knickpunkt entfernt ihn
  const wh = e.target.closest && e.target.closest('[data-handle^="wp-"]');
  if (wh) {
    const c = selectedEls()[0];
    if (c && c.type === 'connector') {
      const wps = waypointsOf(c);
      wps.splice(Number(wh.dataset.handle.slice(3)), 1);
      act(() => setEl({ ...c, waypoints: wps }));
    }
    return;
  }
  const hit = fh;
  if (hit && isLocked(hit.el) && !textOpen(hit.el)) {
    setSelection([hit.el.id]);
    toast(reviewLocked(hit.el) ? T('Dieser Inhalt wird gerade geprüft und ist bis zur Entscheidung gesperrt. Kommentieren geht weiter.') : layerLocked(hit.el) ? T`Die Ebene „${layerOf(hit.el).name}“ ist gesperrt. Entsperren lässt sie sich im Panel „Ebenen“.` : hit.el.locked && !(hit.el.modLock && !app.isFacilitator) ? T('Dieses Element ist gesperrt – zum Bearbeiten entsperren (Strg+L oder Schloss-Symbol)') : T('Dieses Element hat die Moderation für Teilnehmende gesperrt'), 3500);
    return;
  }
  const w = toWorld(e.clientX, e.clientY);
  if (hit) {
    const el = hit.el;
    if (el.type === 'frame' && !hit.frameTitle) {
      // Doppelklick in einen leeren Frame-Bereich legt eine Notiz an
    } else if (el.type === 'table') {
      const [r, c] = cellAt(el, w.x, w.y);
      return startEdit(el.id, { cell: [r, c], selectAll: false });
    } else if (el.type === 'comment') {
      return;
    } else {
      return startEdit(el.id, { selectAll: false });
    }
  }
  if (app.tool !== 'select') return;
  addAndType(makeElement('sticky', snapV(w.x), snapV(w.y)));
});

/* Mausrad: Zoom (Strg/Pinch) bzw. Verschieben */
// Mausrad oder Trackpad? Das Rad rastet in Vielfachen von 120, Trackpads liefern feine Werte und auch waagerechte.
// Eine Trackpad-Geste bleibt eine: Die letzten, kleinen Ausläufer einer Wischbewegung dürfen nicht plötzlich zoomen.
let trackpadUntil = 0;
function fromTrackpad(e) {
  if (e.deltaMode !== 0) return false;
  const now = Date.now();
  if (e.deltaX !== 0 || (e.wheelDeltaY || 0) % 120 !== 0) trackpadUntil = now + 300;
  return now < trackpadUntil;
}

// Safari am Mac meldet das Aufziehen auf dem Trackpad mit eigenen Ereignissen und vergrößert sonst die ganze Seite. Auf Touchgeräten
// kommen sie zusätzlich zu den Fingern, dort gilt die Geste mit zwei Fingern.
let gestureZoom = 1;
for (const type of ['gesturestart', 'gesturechange']) {
  stage.addEventListener(type, (e) => {
    e.preventDefault();
    if (type === 'gesturestart') gestureZoom = app.view.z;
    else if (!pointers.size) zoomAt(e.clientX, e.clientY, gestureZoom * e.scale);
    if (app.editing) layoutEditor();
  }, { passive: false });
}

function onWheel(e) {
  e.preventDefault();
  if (app.editing) layoutEditor();
  // Das Rad meldet Pixel, Zeilen oder, je nach Einstellung des Systems, ganze Seiten
  const unit = [1, 20, stage.clientHeight][e.deltaMode] || 1;
  if (e.ctrlKey || e.metaKey || (!e.shiftKey && !fromTrackpad(e) && !app.settings.wheelPan)) {
    navigationHint();
    const f = Math.exp(-(e.deltaMode === 2 ? Math.sign(e.deltaY) * 0.3 : e.deltaY * (e.deltaMode === 1 ? 0.05 : 0.0022)));
    zoomAt(e.clientX, e.clientY, app.view.z * f);
  } else {
    app.view.x -= e.deltaX * unit;
    app.view.y -= e.deltaY * unit;
    if (e.shiftKey && !e.deltaX) {
      // Umschalt + Mausrad = horizontal verschieben
      app.view.y += e.deltaY * unit;
      app.view.x -= e.deltaY * unit;
    }
    applyView();
  }
  if (app.editing) layoutEditor();
}
stage.addEventListener('wheel', onWheel, { passive: false });
// Beim Vergrößern gerät die Leiste am Element unter den Zeiger, die Minikarte liegt ohnehin auf der Fläche: Auch dort zoomt Strg + Mausrad
// das Board. Sonst vergrößerte der Browser mittendrin die ganze Seite.
for (const id of ['#ctxbar', '#minimap']) $(id).addEventListener('wheel', (e) => (e.ctrlKey || e.metaKey) && onWheel(e), { passive: false });

app.on('view', () => app.editing && layoutEditor());

/* ================================================================== */
/* Kopieren, Einfügen, Duplizieren                                     */
/* ================================================================== */

// Klebepunkte an diesen Elementen, die noch nicht dabei sind
const dotsOn = (set) => [...app.els.values()].filter((e) => e.glue && e.anchor && set.has(e.anchor.id) && !set.has(e.id) && !e.hidden).map((e) => e.id);

export function collectForCopy(ids) {
  const set = new Set(ids);
  for (const id of ids) {
    const el = getEl(id);
    if (el && el.type === 'frame') withGroups(frameChildren(el).map((c) => c.id)).forEach((c) => set.add(c));
  }
  // Eingeklappte Äste gehören zu ihrem Knoten und kommen ganz mit
  for (const id of [...set]) for (const k of foldedBelow(id)) set.add(k);
  for (const id of dotsOn(set)) set.add(id);
  const lines = [...app.els.values()].filter((e) => e.type === 'connector');
  for (const c of linesWithin(lines, set, [...set].map(getEl).filter((e) => e?.type === 'frame' && !e.hidden))) set.add(c.id);
  return [...set].map(getEl).filter((e) => e && !e.hidden).map(clone).map((e) => freeLooseEnds(e, set));
}

// Ein Verbinder, dessen Ziel nicht mitkommt, behält die Stelle als freies Ende. Das geht nur hier: Im anderen Board fehlt die Lage.
export function freeLooseEnds(el, kept) {
  if (el.type !== 'connector') return el;
  const poly = connectorGeom(el, getEl)?.poly;
  const end = (e, p) => (e.id && !kept.has(e.id) && p ? { x: p.x, y: p.y } : e);
  return { ...el, from: end(el.from, poly?.[0]), to: end(el.to, poly?.at(-1)) };
}

const tellComments = (n) => n && toast(T`Nicht mitkopierte Kommentare: ${n}`, 3500);

// from: Board, von dem die Elemente stammen
export function duplicateEls(list, dx = 20, dy = 20, select = true, from = boardId) {
  // Kommentare gehören zu ihrem Ort und ihren Personen – sie werden nicht kopiert (wie beim Export)
  const comments = list.filter((e) => e.type === 'comment').length;
  list = withinLimits(list.filter((e) => !e.hidden && e.type !== 'comment'));
  const { left } = list;
  tellComments(comments);
  if (!list.length) return Object.assign([], { left });
  const idMap = new Map(list.map((e) => [e.id, uid()]));
  const groupMap = new Map();
  const sorted = [...list].sort((a, b) => (a.z || 0) - (b.z || 0));
  const out = sorted
    .map((o) => {
      const n = translated(clone(o), dx, dy);
      delete n.priv;
      delete n.privName;
      delete n.ext; // Die Kopie ist nicht mit demselben Ticket verbunden
      delete n.reactions; // Reaktionen galten dem Original
      if (!app.isFacilitator) delete n.modLock; // Der Server übernimmt die Sperre der Moderation dann nicht
      if (n.author !== undefined && app.user.name) n.author = app.user.name;
      // Links im Text auf Mitkopiertes führen zur Kopie
      if (n.runs) n.runs = TextRuns.relink(n.runs, { from, to: boardId, ids: idMap, origin: location.origin });
      if (n.body?.runs) n.body = { ...n.body, runs: TextRuns.relink(n.body.runs, { from, to: boardId, ids: idMap, origin: location.origin }) };
      if (n.type === 'chart' && idMap.has(n.sourceId)) n.sourceId = idMap.get(n.sourceId);
      // Verweise zeigen innerhalb der Kopie auf die Kopie, sonst auf dasselbe Ziel. Auf fremden Boards gibt es das nicht.
      if (n.anchor) n.anchor = idMap.has(n.anchor.id) ? { ...n.anchor, id: idMap.get(n.anchor.id) } : undefined;
      if (n.linkTo) n.linkTo = idMap.get(n.linkTo) || (getEl(n.linkTo) ? n.linkTo : undefined);
      // Mitkopierte Blockierer: Die Kopie hängt an der Kopie. Andere gelten weiter, der Server streicht sie auf fremden Boards.
      if (n.blockedBy) n.blockedBy = n.blockedBy.map((id) => idMap.get(id) || id);
      // nur lokal benötigt (Auswahl beim Alt-Ziehen) – nicht aufzählbar, wird also nie gespeichert oder gesendet
      Object.defineProperty(n, '_src', { value: o.id, enumerable: false, configurable: true });
      n.id = idMap.get(o.id);
      n.z = nextZ();
      if (n.groupId) {
        if (!groupMap.has(n.groupId)) groupMap.set(n.groupId, uid());
        n.groupId = groupMap.get(n.groupId);
      }
      if (n.type === 'connector') {
        // Liegt das Ziel nicht mit in der Kopie, wird das Ende frei, an derselben Stelle
        const poly = connectorGeom(o, getEl)?.poly;
        const end = (e, p) => (!e.id ? e : idMap.has(e.id) ? { ...e, id: idMap.get(e.id) } : p ? { x: p.x + dx, y: p.y + dy } : null);
        n.from = end(n.from, poly?.[0]);
        n.to = end(n.to, poly?.at(-1));
        if (!n.from || !n.to) return null;
      }
      return n;
    })
    .filter(Boolean);
  act(() => {
    placeFrameCopies(out.filter((n) => n.type === 'frame' && n.kind !== 'topic'));
    out.forEach((n) => setEl(n));
  });
  if (select) {
    out.forEach((c) => delete c._src);
    setSelection(out.map((n) => n.id));
  }
  return Object.assign(out, { left });
}

// Dateien gehören zu ihrem Board, Diagramme zu ihrer Tabelle: In einem anderen Board wären sie kaputt, deshalb klar sagen, was fehlt
function clipped(data) {
  let list = Array.isArray(data) ? data : data.els || [];
  if (Array.isArray(data) || data.from === boardId) return list;
  // Aus einer anderen Installation: Die Nummer einer Person gehört hier jemand anderem, der Name bleibt
  if (data.origin && data.origin !== location.origin) {
    list = list.map((e) => (e.type !== 'card' ? e : { ...e, assigneeId: undefined, ...(Array.isArray(e.coAssignees) ? { coAssignees: e.coAssignees.map((p) => ({ ...p, id: undefined })) } : {}) }));
  }
  const kept = list.filter((e) => e.type !== 'file').map(withoutAttachments);
  if (kept.length < list.length || list.some((e) => attachmentsOf(e).length)) toast(T('Dateien lassen sich nicht in andere Boards kopieren: bitte dort neu hochladen'), 5000);
  const ids = new Set(kept.map((e) => e.id));
  // Linien an einer solchen Datei bleiben mit freiem Ende erhalten
  const byId = new Map(list.map((e) => [e.id, e]));
  for (const c of kept) {
    if (c.type !== 'connector' || [c.from, c.to].every((e) => !e.id || ids.has(e.id))) continue;
    const poly = connectorGeom(c, (id) => byId.get(id))?.poly;
    if (c.from.id && !ids.has(c.from.id) && poly) c.from = { x: poly[0].x, y: poly[0].y };
    if (c.to.id && !ids.has(c.to.id) && poly) c.to = { x: poly.at(-1).x, y: poly.at(-1).y };
  }
  if (kept.some((e) => e.type === 'chart' && !ids.has(e.sourceId))) toast(T('Diagramm ohne Tabelle kopiert: Tabelle bitte mitkopieren'), 5000);
  return kept;
}

// from: Board, von dem die Elemente stammen (null: unbekannt), settle: Ebenen von dort gibt es hier nicht, Eingefügtes kommt auf die gewählte
export function pasteElements(list, at, { from = boardId, settle = false } = {}) {
  // Kommentare kommen nicht mit (duplicateEls), also bestimmen sie auch die Lage nicht mit
  const all = list.length;
  list = list.filter((e) => e.type !== 'comment');
  tellComments(all - list.length);
  if (!list.length) return Object.assign([], { left: 0 });
  // Dateien und Zwischenablage können von anderen stammen: Hier entstehen die Elemente ungeprüft im Browser
  // Was nicht mitkommt, bestimmt auch die Lage nicht mit
  list = withinLimits(list.map(safeEl));
  const { left } = list;
  if (!list.length) return list;
  const b = unionRect(list.map((e) => elBounds(e, (id) => list.find((x) => x.id === id))));
  let dx = 30, dy = 30;
  if (at && b) {
    dx = at.x - (b.x + b.w / 2);
    dy = at.y - (b.y + b.h / 2);
  }
  const off = twinShift(list.map((e) => translated(e, dx, dy)));
  if (settle) list = list.map(({ layer, ...e }) => ({ ...e, ...onActiveLayer() }));
  return act(() => {
    const out = duplicateEls(list, dx + off, dy + off, true, from);
    out.left += left;
    takeColumnStatus(out);
    return out;
  });
}

// Eine Karte, die einzeln in eine Kanban-Spalte eingefügt wurde, bekommt deren Status. Kam ihre Spalte mit, behält sie ihren.
function takeColumnStatus(made) {
  const ids = new Set(made.map((e) => e.id)), zones = statusZones(), own = zones.filter((z) => ids.has(z.id));
  for (const { id } of made) {
    const el = getEl(id);
    if (el?.type !== 'card' || isLocked(el) || columnAt(el, own)) continue;
    const status = columnAt(el, zones);
    if (status && status !== el.status) updateEl(id, { status });
  }
}

/* ================================================================== */
/* Ausrichten, Anordnen, Ebenen, Gruppen                               */
/* ================================================================== */

// Einheiten zum Ausrichten: Gruppen bleiben zusammen, Frames nehmen ihren Inhalt mit, Kommentare folgen nicht.
// lines: ausgewählte Linien einer Gruppe, die eine eigene Lage haben. Andere Linien richten sich nach ihren Enden (carryLines).
// each: Was in einem ausgewählten Frame liegt und selbst ausgewählt ist, zählt trotzdem einzeln
function arrangeUnits(list = selectedEls(), each = false) {
  const free = list.filter((e) => e.type !== 'connector' && e.type !== 'comment' && !isLocked(e));
  const held = new Set((each ? [] : free).filter((e) => e.type === 'frame').flatMap((f) => frameChildren(f).map((c) => c.id)));
  const groups = new Map();
  for (const el of free) {
    if (held.has(el.id)) continue;
    const key = el.groupId || el.id;
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(el);
  }
  const lines = new Map();
  for (const c of list) {
    if (c.type !== 'connector' || !groups.has(c.groupId) || held.has(c.id) || isLocked(c) || !hasOwnPlace(c)) continue;
    lines.set(c.groupId, [...(lines.get(c.groupId) || []), c]);
  }
  return [...groups].map(([key, els]) => ({ els, lines: lines.get(key) || [] })).map((u) => ({ ...u, box: unitBox(u) }));
}

// Hülle einer Einheit. Eine Linie, die aus ihr hinausführt, zählt nicht: Sie reicht bis zum fremden Element.
function unitBox({ els, lines }) {
  const ids = new Set(els.map((e) => e.id));
  return unionRect([...els, ...lines.filter((c) => [c.from, c.to].every((e) => !e.id || ids.has(e.id)))].map(bounds));
}

// Einheiten samt Frame-Inhalt (Gruppen vollständig) und den Linien dazwischen verschieben
function moveUnits(moves) {
  const shifts = new Map(), frames = [];
  for (const { unit, dx, dy } of moves) {
    if (!dx && !dy) continue;
    for (const el of [...unit.els, ...unit.lines]) {
      if (shifts.has(el.id)) continue;
      shifts.set(el.id, { dx, dy });
      if (el.type !== 'frame') continue;
      frames.push({ x: el.x, y: el.y, w: el.w, h: el.h, dx, dy });
      const inside = new Set(frameChildren(el).map((c) => c.id));
      for (const id of withGroups([...inside])) if (!shifts.has(id) && (!isLocked(getEl(id)) || pageOfMovedFrame(getEl(id), inside))) shifts.set(id, { dx, dy });
    }
  }
  carryLines(shifts, frames);
  act(() => shifts.forEach(({ dx, dy }, id) => {
    const el = getEl(id);
    if (el.type !== 'connector' || hasOwnPlace(el)) setEl(translated(el, dx, dy));
  }));
}

// Einheiten der Reihe nach mit diesem Abstand aneinandersetzen; die erste bleibt stehen
const along = (axis) => (axis === 'h' ? ['x', 'w'] : ['y', 'h']);
function lineUp(units, axis, gap) {
  const [k, s] = along(axis);
  let pos = units[0].box[k];
  moveUnits(units.map((unit) => {
    const d = pos - unit.box[k];
    pos += unit.box[s] + gap;
    return { unit, dx: axis === 'h' ? d : 0, dy: axis === 'h' ? 0 : d };
  }));
}

export function alignSel(kind) {
  const units = arrangeUnits();
  if (units.length < 2) return;
  const b = unionRect(units.map((u) => u.box));
  moveUnits(units.map((unit) => {
    const { box } = unit;
    const x = { left: b.x, right: b.x + b.w - box.w, centerH: b.x + (b.w - box.w) / 2 }[kind] ?? box.x;
    const y = { top: b.y, bottom: b.y + b.h - box.h, middle: b.y + (b.h - box.h) / 2 }[kind] ?? box.y;
    return { unit, dx: x - box.x, dy: y - box.y };
  }));
}

export function distributeSel(axis) {
  const units = arrangeUnits();
  if (units.length < 3) return;
  const [k, s] = along(axis);
  units.sort((a, b) => a.box[k] - b.box[k]);
  const last = units[units.length - 1].box;
  const total = units.reduce((t, u) => t + u.box[s], 0);
  const gap = (last[k] + last[s] - units[0].box[k] - total) / (units.length - 1);
  lineUp(units, axis, gap);
}

export function arrangeGrid(list = selectedEls(), gap = 20) {
  const units = arrangeUnits(list);
  if (units.length < 2) return;
  const b = unionRect(units.map((u) => u.box));
  const cols = Math.ceil(Math.sqrt(units.length));
  const cw = Math.max(...units.map((u) => u.box.w)), ch = Math.max(...units.map((u) => u.box.h));
  units.sort((p, q) => p.box.y - q.box.y || p.box.x - q.box.x);
  moveUnits(units.map((unit, i) => ({ unit, dx: b.x + (i % cols) * (cw + gap) - unit.box.x, dy: b.y + Math.floor(i / cols) * (ch + gap) - unit.box.y })));
}

/* ---------------- Tabellen: Zellauswahl, Formatierung, Zeilen und Spalten ---------------- */

// Auswahlbereich in der Tabelle; ohne Zellauswahl die ganze Tabelle
export function tableRange() {
  const t = selectedEls().length === 1 && selectedEls()[0].type === 'table' ? selectedEls()[0] : null;
  if (!t) return null;
  const cs = app.cellSel && app.cellSel.id === t.id ? app.cellSel : null;
  // Jemand hat die gewählten Zeilen oder Spalten gelöscht, checkCells räumt gleich auf: Bis dahin ist die letzte Zelle zu sehen, ändern lässt sich nichts
  if (cs && cellsOut() === 2) return { t, r0: t.rows - 1, c0: t.cols - 1, r1: t.rows - 1, c1: t.cols - 1, whole: false, one: true, gone: true };
  if (!cs) return { t, r0: 0, c0: 0, r1: t.rows - 1, c1: t.cols - 1, whole: true, one: false };
  const [r0, c0, r1, c1] = selRect(t, cs);
  // one: eine einzelne sichtbare Zelle, auch eine verbundene
  return { t, r0, c0, r1, c1, whole: false, one: rectOf(t, r0, c0).join() === [r0, c0, r1, c1].join() };
}

// Bereich, den eine Änderung treffen darf
function targetRange() {
  const rg = tableRange();
  return rg?.gone ? null : rg;
}

// Zellauswahl als Bereich; verbundene Zellen sind immer ganz dabei
function selRect(t, cs) {
  return TableOps.cover(mergesOf(t), [Math.min(cs.r0, cs.r1), Math.min(cs.c0, cs.c1), Math.min(t.rows - 1, Math.max(cs.r0, cs.r1)), Math.min(t.cols - 1, Math.max(cs.c0, cs.c1))]);
}

/* Zellen verbinden: Der Inhalt aller Zellen steht danach untereinander in der ersten, damit nichts verschwindet. */
export async function mergeCells() {
  if (app.editing) finishEdit();
  // Eben Getipptes muss erst beim Server sein, sonst träfe es hinterher eine verdeckte Zelle
  const cs = app.cellSel;
  const typing = () => cs && app.sync?.texts.of(cs.id).some((s) => s.busy);
  for (let i = 0; i < 40 && typing(); i++) await new Promise((r) => setTimeout(r, 50));
  if (app.cellSel !== cs || app.editing) return;
  const rg = targetRange();
  if (!rg || rg.whole || rg.one) return toast(T('Zuerst mehrere Zellen auswählen'));
  const { t, r0, c0, r1, c1 } = rg;
  const was = [];
  for (let r = r0; r <= r1; r++) for (let c = c0; c <= c1; c++) was.push([r, c, String(t.cells?.[r]?.[c] ?? '')]);
  const filled = was.filter((w) => w[2].trim());
  if (filled.length > 1 && filled.some((f) => Formula.isFormula(f[2]))) return toast(T('Zellen mit Formeln lassen sich nur verbinden, wenn die übrigen Zellen leer sind'), 4500);
  const text = filled.map((f) => f[2]).join('\n');
  if (text.length > 10000) return toast(T('Zusammen ist der Text für eine Zelle zu lang'), 4500);
  const cells = filled.filter(([r, c]) => r !== r0 || c !== c0).map(([r, c]) => [r, c, '']);
  if (cells.length) cells.push([r0, c0, text]);
  const styles = mergesOf(t).filter((m) => m[0] >= r0 && m[2] <= r1 && m[1] >= c0 && m[3] <= c1 && (m[0] !== r0 || m[1] !== c0)).map(([r, c]) => [r, c, TableOps.withSpan(t.styles[r][c], 1, 1)]);
  styles.push([r0, c0, TableOps.withSpan(t.styles?.[r0]?.[c0], r1 - r0 + 1, c1 - c0 + 1)]);
  act(() => tablePatch(t, { cells, styles, was })); // was: Der Server verbindet nur, wenn der Bereich noch so aussieht
  app.cellSel = { id: t.id, r0, c0, r1: r0, c1: c0 };
  scheduleRender(true);
  app.emit('selection');
}

// Verbundene Bereiche in der Auswahl; ohne Zellauswahl alle der Tabelle
export function mergedInRange() {
  const rg = targetRange();
  return rg ? mergesOf(rg.t).filter((m) => m[0] <= rg.r1 && m[2] >= rg.r0 && m[1] <= rg.c1 && m[3] >= rg.c0) : [];
}

export function splitCells() {
  if (app.editing) finishEdit();
  const list = mergedInRange(), rg = targetRange();
  if (!list.length) return;
  act(() => tablePatch(rg.t, { styles: list.map(([r, c]) => [r, c, TableOps.withSpan(rg.t.styles[r][c], 1, 1)]) }));
  scheduleRender(true);
  app.emit('selection');
}

// Formatierung auf den Bereich anwenden: patch ist ein Objekt oder eine Funktion (bisheriges Format → neues)
export function formatCells(patch) {
  const rg = targetRange();
  if (!rg) return;
  const styles = [];
  for (let r = rg.r0; r <= rg.r1; r++) {
    for (let c = rg.c0; c <= rg.c1; c++) {
      const cur = rg.t.styles?.[r]?.[c] || {};
      const next = { ...cur, ...(typeof patch === 'function' ? patch(cur, r, c) : patch) };
      for (const k of Object.keys(next)) if (next[k] === undefined || next[k] === null) delete next[k];
      styles.push([r, c, Object.keys(next).length ? next : null]);
    }
  }
  act(() => tablePatch(rg.t, { styles }));
  // Während der Bearbeitung einer Zelle zeigt der Editor das neue Format sofort
  if (app.editing && app.editing.cell) layoutEditor();
}

/* ---------------- Fett, kursiv, unterstrichen per Taste ---------------- */

const STYLE_KEYS = { b: 'bold', i: 'italic', u: 'underline' };
const CELL_STYLE = { bold: 'b', italic: 'i', underline: 'u' };
const STYLED_TYPES = new Set(['sticky', 'shape', 'text']);

function styleKey(e) {
  return (e.ctrlKey || e.metaKey) && !e.altKey && !e.shiftKey ? STYLE_KEYS[e.key.toLowerCase()] : undefined;
}

// Wie die Knöpfe der Kontextleiste: während der Eingabe für das ganze Element oder die Zelle, sonst für die Auswahl
export function toggleTextStyle(prop) {
  if (app.viewOnly && !app.notesOpen) return;
  const ed = app.editing;
  const rg = targetRange();
  if (rg && (!ed || ed.cell)) {
    if (isLocked(rg.t)) return;
    formatCells({ [CELL_STYLE[prop]]: !cellStyle(rg.t, rg.r0, rg.c0)[prop] });
    app.emit('selection');
    return;
  }
  const words = wordStyle();
  if (words && formatWords({ [RUN_KEYS[prop]]: !words[prop] })) return;
  const list = (ed ? [getEl(ed.id)] : selectedEls()).filter((el) => el && STYLED_TYPES.has(el.type) && !isLocked(el));
  if (!list.length) return;
  const on = !list[0][prop];
  act(() => list.forEach((el) => restyle(el, { [prop]: on })));
  if (ed) layoutEditor();
  app.emit('selection');
}

/* ---------------- Format übertragen ---------------- */

const TEXT_FORMAT = ['font', 'fontSize', 'bold', 'italic', 'underline', 'strike', 'align', 'valign'];
// Was sich je Elementart übertragen lässt. Über Arten hinweg gilt die Bedeutung: Fläche, Linie, Textfarbe, Schrift.
const FORMAT_KEYS = {
  sticky: ['fill', 'textColor', 'opacity', ...TEXT_FORMAT],
  shape: ['shape', 'radius', 'fill', 'stroke', 'strokeWidth', 'dash', 'textColor', 'opacity', ...TEXT_FORMAT],
  text: ['fill', 'textColor', 'opacity', ...TEXT_FORMAT],
  connector: ['stroke', 'strokeWidth', 'dash', 'routing', 'arrowStart', 'arrowEnd'],
  frame: ['fill'],
  card: ['fill', 'font'],
  table: ['fill', 'stroke', 'headerFill', 'textColor', 'fontSize', 'cellStyles'],
  image: ['borderColor', 'borderWidth', 'borderOpacity', 'radius', 'opacity'],
};
const formatField = (type, key) => {
  if (type === 'card' && key === 'fill') return 'color';
  if (type === 'text' && key === 'textColor') return 'color';
  return key;
};
let copiedFormat = null;

export const canCopyFormat = (el) => !!el && !!FORMAT_KEYS[el.type];
export const hasCopiedFormat = () => !!copiedFormat;

export function copyFormat() {
  const el = selectedEls().find(canCopyFormat);
  if (!el) return false;
  copiedFormat = { type: el.type, style: {} };
  for (const k of FORMAT_KEYS[el.type]) copiedFormat.style[k] = el[formatField(el.type, k)];
  // Tabellen: Das Format von Kopf und erster Inhaltszeile gilt für die ganze Kopfzeile bzw. den ganzen Inhalt
  if (el.type === 'table') copiedFormat.style.cellStyles = { head: TableOps.withSpan(el.styles?.[0]?.[0], 1, 1), body: TableOps.withSpan(el.styles?.[1]?.[0], 1, 1) };
  return true;
}

function formatted(el) {
  // Ein Symbol bleibt das Symbol: Es überträgt nur Linie und Schrift, und nur die nimmt es an
  const icon = isIconKey(el.shape) || isIconKey(copiedFormat.style.shape);
  const keys = (FORMAT_KEYS[el.type] || []).filter((k) => FORMAT_KEYS[copiedFormat.type].includes(k) && !(icon && ['shape', 'radius', 'fill', 'dash', 'valign'].includes(k))
    && !(k === 'radius' && (el.type !== copiedFormat.type || (el.type === 'shape' && !ROUNDABLE.has(copiedFormat.style.shape || 'rect')))));
  const patch = {};
  for (const k of keys) {
    const v = copiedFormat.style[k];
    // Ohne eigene Farbe gibt es nichts zu übertragen: Sonst verlöre eine Notiz ihre Farbe an einen Text ohne Hintergrund.
    // Anders die Schriftfarbe von Notizen und Formen: Fehlt sie, gilt die automatische, und die übernimmt auch das Ziel.
    // Texte brauchen dagegen eine feste Farbe.
    if (v === undefined && (k === 'fill' || k === 'stroke' || (k === 'textColor' && el.type === 'text'))) continue;
    // Karten brauchen eine Farbe, Tabellen und Texte eine feste Schriftgröße, Linien ein sichtbares Aussehen
    if (el.type === 'card' && k === 'fill' && (!v || v === 'transparent')) continue;
    if (k === 'fontSize' && v === 'auto' && el.type !== 'sticky' && el.type !== 'shape') continue;
    if (k === 'stroke' && v === 'none' && el.type === 'connector') continue;
    patch[formatField(el.type, k)] = v;
  }
  return Object.keys(patch).length ? patch : null;
}

function applyFormatTo(list) {
  let done = 0, locked = 0;
  act(() => {
    for (const el of list) {
      if (isLocked(el)) {
        locked++;
        continue;
      }
      const { cellStyles, ...patch } = formatted(el) || {};
      if (!Object.keys(patch).length && !cellStyles) continue;
      if (el.type === 'table' && cellStyles) {
        const styles = [];
        for (let r = 0; r < el.rows; r++) for (let c = 0; c < el.cols; c++) styles.push([r, c, TableOps.withSpan(r === 0 ? cellStyles.head : cellStyles.body, el.styles?.[r]?.[c]?.rs, el.styles?.[r]?.[c]?.cs)]);
        tablePatch(el, { styles, props: patch });
      } else setEl(autoHeight({ ...el, ...patch }));
      done++;
    }
  });
  if (!done) toast(locked ? T('Gesperrte Elemente bleiben unverändert') : T('Für dieses Element gibt es nichts zu übertragen'));
  // Sonst wirkt es wie ein Fehler, wenn etwa eine Notiz keinen Rahmen übernimmt
  else if (list.some((el) => el.type !== copiedFormat.type && !isLocked(el))) toast(T('Übertragen wurde, was beide Elementarten gemeinsam haben'), 3500);
  return done;
}

export function pasteFormat() {
  if (!copiedFormat) return toast(T('Zuerst ein Format kopieren'));
  applyFormatTo(selectedEls());
  app.emit('selection');
}

// Pinsel: Der nächste Klick überträgt das Format; dauerhaft (Doppelklick) bis Esc
export function startBrush(hold = false) {
  if (app.viewOnly || !copyFormat()) return;
  setTool('select');
  app.brushing = true;
  app.brushHold = hold;
  stage.dataset.brush = '1';
  app.emit('selection');
  toast(hold ? T('Format aufgenommen – Elemente anklicken, Esc beendet') : T('Format aufgenommen – Element anklicken'), 3000);
}

export function stopBrush() {
  if (!app.brushing) return;
  app.brushing = false;
  app.brushHold = false;
  delete stage.dataset.brush;
  app.emit('selection');
}

function brushClick(e) {
  const hit = hitInfo(e.target);
  // Klick ins Leere oder in die Fläche eines Frames trifft kein Ziel: Der gehaltene Pinsel bleibt, der einfache endet
  if (!hit || (hit.el.type === 'frame' && !hit.frameTitle)) {
    if (app.brushHold) return true;
    stopBrush();
    return false;
  }
  applyFormatTo([hit.el]);
  if (!app.brushHold) stopBrush();
  return true;
}

/* ---------------- Formeln in Tabellen ---------------- */

const Formula = globalThis.TableFormula;

// Solange in einer Zelle eine Formel entsteht, zeigt die Tabelle Spalten- und Zeilennamen, und ein Klick fügt den Bezug ein
export function formulaEditing() {
  const ed = app.editing;
  return !!(ed && ed.cell && editor.value[0] === '=');
}

// Bezug nur dort einfügen, wo einer stehen kann: nach „=“, „(“, Rechenzeichen oder Trennzeichen. Sonst beendet der Klick die Eingabe.
function formulaWantsRef() {
  return formulaEditing() && /[=(+\-*/^;,:<>]\s*$/.test(editor.value.slice(0, editor.selectionStart));
}

function formulaSetRef(pick, cell) {
  const [r0, c0] = pick.anchor, [r1, c1] = cell;
  const a = Formula.refName(Math.min(r0, r1), Math.min(c0, c1)), b = Formula.refName(Math.max(r0, r1), Math.max(c0, c1));
  const text = a === b ? a : `${a}:${b}`;
  if (tooLong(editor.value, editor.value.slice(0, pick.start) + text + editor.value.slice(pick.end))) return;
  editor.setRangeText(text, pick.start, pick.end, 'end');
  pick.end = pick.start + text.length;
  editor.dispatchEvent(new Event('input', { bubbles: true }));
  scheduleRender(true);
}

// Summe, Mittelwert … aus der Zellauswahl: unter jede Spalte oder, bei einer einzelnen Zeile, rechts daneben.
// Ist dort nichts frei, kommt eine neue Zeile oder Spalte dazu. Eine einzelne leere Zelle nimmt die Zahlen darüber bzw. links daneben.
export function tableAggregate(name) {
  const rg = targetRange();
  if (!rg || rg.whole) return toast(T('Zuerst Zellen auswählen'));
  const t = rg.t;
  const px = (list, n, total) => TableOps.fractions(list, n).map((f) => f * total);
  const avg = (list) => list.reduce((x, y) => x + y, 0) / list.length;
  const isNum = (r, c) => Formula.cellNumber(t.cells?.[r]?.[c]) !== null || Formula.isFormula(t.cells?.[r]?.[c]);
  const visible = (r, c) => !isCovered(t, r, c);
  const empty = (r, c) => !String(t.cells?.[r]?.[c] ?? '').trim() && visible(r, c);
  const fx = (a, b) => `=${name}(${Formula.refName(...a)}:${Formula.refName(...b)})`;
  if (rg.one) {
    const { r0: r, c0: c } = rg;
    if (!empty(r, c)) return toast(T('Zuerst Zellen auswählen'));
    let top = r, left = c;
    const first = t.header !== false ? 1 : 0; // Eine Jahreszahl in der Kopfzeile ist keine Zahl zum Rechnen
    while (top > first && isNum(top - 1, c)) top--;
    while (left > 0 && isNum(r, left - 1)) left--;
    if (top === r && left === c) return toast(T('Keine Zahlen in der Nähe dieser Zelle'));
    const formula = top < r ? fx([top, c], [r - 1, c]) : fx([r, left], [r, c - 1]);
    return act(() => tablePatch(t, { cells: [[r, c, formula]] }));
  }
  const byRow = rg.r0 === rg.r1;
  act(() => {
    let table = t;
    const at = byRow ? rg.c1 + 1 : rg.r1 + 1;
    const free = byRow
      ? at < t.cols && Array.from({ length: rg.r1 - rg.r0 + 1 }, (_, i) => empty(rg.r0 + i, at)).every(Boolean)
      : at < t.rows && Array.from({ length: rg.c1 - rg.c0 + 1 }, (_, i) => empty(at, rg.c0 + i)).every(Boolean);
    if (!free) {
      table = byRow
        ? tableStruct(t, { action: 'insertCols', at, count: 1, size: avg(px(t.colW, t.cols, t.w)) })
        : tableStruct(t, { action: 'insertRows', at, count: 1, size: avg(px(t.rowH, t.rows, t.h)) });
      if (!table) return tableFull(byRow);
    }
    const cells = [];
    if (byRow) cells.push([rg.r0, at, fx([rg.r0, rg.c0], [rg.r0, rg.c1])]);
    // Spalten, die oben ganz von einer verbundenen Zelle verdeckt sind, haben nichts zu rechnen
    else for (let c = rg.c0; c <= rg.c1; c++) if (Array.from({ length: rg.r1 - rg.r0 + 1 }, (_, i) => visible(rg.r0 + i, c)).some(Boolean)) cells.push([at, c, fx([rg.r0, c], [rg.r1, c])]);
    tablePatch(table, { cells });
  });
}

// tableStruct lehnt über den Grenzen ab
export const tableFull = (cols) => toast(cols ? T('Die Tabelle hat schon die größte Zahl an Spalten.') : T('Die Tabelle hat schon die größte Zahl an Zeilen.'));

export function tableAction(action) {
  const rg = targetRange();
  if (!rg) return;
  const t = rg.t;
  const px = (list, n, total) => TableOps.fractions(list, n).map((f) => f * total);
  const avg = (list) => list.reduce((x, y) => x + y, 0) / list.length;
  let sel = null;
  act(() => {
    switch (action) {
      case 'rowAbove': case 'rowBelow': {
        const at = action === 'rowAbove' ? rg.r0 : rg.r1 + 1;
        if (tableStruct(t, { action: 'insertRows', at, count: 1, size: avg(px(t.rowH, t.rows, t.h)) })) sel = [at, rg.c0];
        else tableFull();
        break;
      }
      case 'colLeft': case 'colRight': {
        const at = action === 'colLeft' ? rg.c0 : rg.c1 + 1;
        if (tableStruct(t, { action: 'insertCols', at, count: 1, size: avg(px(t.colW, t.cols, t.w)) })) sel = [rg.r0, at];
        else tableFull(true);
        break;
      }
      case 'deleteRows': {
        const n = rg.r1 - rg.r0 + 1;
        if (n >= t.rows) return toast(T('Die letzte Zeile kann nicht gelöscht werden'));
        if (tableStruct(t, { action: 'deleteRows', at: rg.r0, count: n })) sel = [Math.min(rg.r0, t.rows - n - 1), rg.c0];
        break;
      }
      case 'deleteCols': {
        const n = rg.c1 - rg.c0 + 1;
        if (n >= t.cols) return toast(T('Die letzte Spalte kann nicht gelöscht werden'));
        if (tableStruct(t, { action: 'deleteCols', at: rg.c0, count: n })) sel = [rg.r0, Math.min(rg.c0, t.cols - n - 1)];
        break;
      }
      case 'clear': {
        const cells = [];
        for (let r = rg.r0; r <= rg.r1; r++) for (let c = rg.c0; c <= rg.c1; c++) cells.push([r, c, '']);
        tablePatch(t, { cells });
        break;
      }
      case 'clearFormat': {
        const styles = [];
        for (let r = rg.r0; r <= rg.r1; r++) for (let c = rg.c0; c <= rg.c1; c++) styles.push([r, c, TableOps.withSpan(null, t.styles?.[r]?.[c]?.rs, t.styles?.[r]?.[c]?.cs)]);
        tablePatch(t, { styles });
        break;
      }
      case 'equalCols':
        tablePatch(t, { props: { colW: Array(t.cols).fill(1 / t.cols) } });
        break;
      case 'equalRows':
        tablePatch(t, { props: { rowH: Array(t.rows).fill(1 / t.rows) } });
        break;
    }
  });
  if (sel && !rg.whole) app.cellSel = { id: t.id, r0: sel[0], c0: sel[1], r1: sel[0], c1: sel[1] };
  scheduleRender(true);
  app.emit('selection');
}

// Neue Größe für ein Element (Freihandlinien skalieren ihre Punkte mit)
function resized(el, w, h) {
  // Ein flacher Strich behält sein Maß, sonst streckten sich seine Punkte beim bloßen Verbreitern
  const n = { ...el, w: Math.max(Math.min(4, el.w), w), h: Math.max(Math.min(4, el.h), h) };
  // Gedreht: um die Mitte wachsen, sonst wanderte das Element zur Seite
  if (rotOf(el)) {
    n.x = el.x + (el.w - n.w) / 2;
    n.y = el.y + (el.h - n.h) / 2;
  }
  if (el.type === 'pen') n.points = (el.points || []).map(([px, py, ...p]) => [px * (n.w / (el.w || 1)), py * (n.h / (el.h || 1)), ...p]);
  return autoHeight(n);
}

// Größe anpassen: Breite und/oder Höhe aller ausgewählten Elemente an die des Referenzelements
// (das zuerst ausgewählte) angleichen
const sizable = () => selectedEls().filter((e) => e.type !== 'connector' && e.type !== 'comment' && !isLocked(e) && !e.hidden);

export function matchSize(kind) {
  // Auch ein gesperrtes Element darf Referenz sein; angepasst werden nur nicht gesperrte
  const all = selectedEls().filter((e) => e.type !== 'connector' && e.type !== 'comment' && !e.hidden);
  if (all.length < 2) return toast(T('Bitte mindestens zwei Elemente auswählen'));
  const ref = all[0];
  const sel = [ref, ...all.slice(1).filter((e) => !isLocked(e))];
  act(() => {
    for (const el of sel.slice(1)) setEl(resized(el, kind !== 'h' ? ref.w : el.w, kind !== 'w' ? ref.h : el.h));
  });
  toast(T`${kind === 'w' ? T('Breite') : kind === 'h' ? T('Höhe') : T('Größe')} von „${String(ref.text || ref.title || T('erstem Element')).slice(0, 30)}“ übernommen`);
}

// Lückenlos bzw. mit festem Abstand aneinanderreihen (Reihenfolge nach Lage)
export function packSel(axis, gap = 0) {
  let units = arrangeUnits(selectedEls().filter((e) => !e.hidden));
  // Nur eine Gruppe ausgewählt: Gemeint sind ihre Teile
  if (units.length === 1) units = units[0].els.map((el) => ({ els: [el], lines: [], box: bounds(el) }));
  if (units.length < 2) return toast(T('Bitte mindestens zwei Elemente auswählen'));
  const [k] = along(axis);
  lineUp(units.sort((a, b) => a.box[k] - b.box[k]), axis, gap);
}

// Position und Größe auf das Raster runden. Eine Gruppe rückt als Ganzes, ihre Teile behalten Größe und Lage zueinander.
export function snapSelToGrid() {
  const g = gridSize();
  const r = (v) => Math.round(v / g) * g;
  const single = (u) => u.els.length === 1 && !u.lines.length;
  const fresh = (list) => list.map((e) => getEl(e.id));
  const snap = (units) => moveUnits(units.map((u) => {
    const unit = { els: fresh(u.els), lines: fresh(u.lines) };
    const at = single(unit) ? unit.els[0] : unitBox(unit);
    return { unit, dx: r(at.x) - at.x, dy: r(at.y) - at.y };
  }));
  const units = arrangeUnits(selectedEls().filter((e) => !e.hidden), true), framed = (u) => u.els.some((e) => e.type === 'frame');
  act(() => {
    // Frames zuerst, die größten vorweg: Sie nehmen ihren Inhalt mit, danach rückt daraus, was selbst ausgewählt ist
    units.filter(framed).sort((a, b) => b.box.w * b.box.h - a.box.w * a.box.h).forEach((u) => snap([u]));
    snap(units.filter((u) => !framed(u)));
    for (const u of units.filter(single)) {
      const el = getEl(u.els[0].id);
      setEl(autoHeight(['text', 'code', 'pen'].includes(el.type) ? { ...el } : { ...el, w: Math.max(g, r(el.w)), h: Math.max(g, r(el.h)) }));
    }
  });
}

// Größe kopieren / übernehmen (wie „Copy Size“ / „Paste Size“)
let copiedSize = null;
export function copySize() {
  const el = sizable()[0];
  if (!el) return;
  copiedSize = { w: el.w, h: el.h };
  toast(T`Größe ${Math.round(el.w)} × ${Math.round(el.h)} kopiert`);
}
export function pasteSize(kind = 'both') {
  if (!copiedSize) return toast(T('Zuerst eine Größe kopieren'));
  act(() => sizable().forEach((el) => setEl(resized(el, kind !== 'h' ? copiedSize.w : el.w, kind !== 'w' ? copiedSize.h : el.h))));
}
export const hasCopiedSize = () => !!copiedSize;

// Exakte Werte setzen. Bei mehreren Elementen verschieben X/Y die ganze Auswahl, B/H gelten für jedes Element.
export function setGeometry({ x, y, w, h, keepRatio }) {
  const sel = sizable();
  if (!sel.length) return;
  const size = (el) => {
    let nw = Number.isFinite(w) ? w : el.w, nh = Number.isFinite(h) ? h : el.h;
    if (keepRatio && el.w && el.h) {
      if (Number.isFinite(w) && !Number.isFinite(h)) nh = el.h * (nw / el.w);
      if (Number.isFinite(h) && !Number.isFinite(w)) nw = el.w * (nh / el.h);
    }
    return resized(el, nw, nh);
  };
  const grows = Number.isFinite(w) || Number.isFinite(h);
  // X und Y gelten für die Hülle in der neuen Größe: Gedrehtes wächst um seine Mitte
  const sized = new Map(grows ? sel.map((el) => [el.id, size(el)]) : []);
  const now = (id) => sized.get(id) || getEl(id);
  const b = unionRect(selectedEls().map((e) => elBounds(now(e.id), now)));
  const dx = Number.isFinite(x) ? x - b.x : 0, dy = Number.isFinite(y) ? y - b.y : 0;
  const lines = selectedEls().filter((c) => c.type === 'connector' && hasOwnPlace(c) && !c.hidden && !isLocked(c));
  act(() => {
    // Zuerst verschieben, solange feststeht, was in den Frames liegt (ausgewählte Linien mit eigener Lage gehen mit wie beim Ziehen), dann die Größe setzen
    moveUnits([{ unit: { els: sel, lines }, dx, dy }]);
    if (grows) for (const el of sel) setEl(size(getEl(el.id)));
  });
}

// Strg+D: Wurde die letzte Kopie verschoben, wird dieser Versatz wiederholt (Reihen gleicher Elemente)
let lastDup = null;
function smartDuplicate() {
  const ids = [...app.sel];
  let dx = 20, dy = 20;
  if (lastDup && lastDup.copies.length === ids.length && lastDup.copies.every((id, i) => id === ids[i])) {
    const src = getEl(lastDup.src[0]), cur = getEl(lastDup.copies[0]);
    if (src && cur && Number.isFinite(src.x) && Number.isFinite(cur.x)) {
      dx = cur.x - src.x;
      dy = cur.y - src.y;
    }
  }
  const list = collectForCopy(ids);
  const copies = duplicateEls(list, dx, dy, false);
  // Reihenfolge der Auswahl beibehalten: Quelle → Kopie
  const map = new Map(copies.map((c) => [c._src, c.id]));
  const srcIds = ids.filter((id) => map.has(id));
  lastDup = { src: srcIds, copies: srcIds.map((id) => map.get(id)) };
  copies.forEach((c) => delete c._src);
  setSelection(lastDup.copies.length ? lastDup.copies : copies.map((c) => c.id));
}

// Wonach sich Notizen sortieren lassen: Schlüssel der Gruppe, ihr Name und die Reihenfolge. Ohne Schlüssel kommt eine Notiz ans Ende.
const CLUSTER_BY = {
  color: { key: (s) => String(s.fill || '').toLowerCase(), name: (s) => colorName(s.fill), sort: (a, b) => STICKY_COLORS.indexOf(a) - STICKY_COLORS.indexOf(b) },
  // Bei mehreren Schlagwörtern zählt das erste: Eine Notiz kann nur an einer Stelle liegen
  tag: { key: (s) => (cardTags(s)[0] || '').toLowerCase(), name: (s) => cardTags(s)[0], none: T('ohne Schlagwort'), sort: (a, b) => a.localeCompare(b, LOCALE) },
  // Anonyme Beiträge bleiben anonym
  author: { key: (s) => (s.anon ? '' : String(s.author || '').trim()), name: (s) => guestName(s.author), none: T('ohne Autor'), sort: (a, b) => a.localeCompare(b, LOCALE) },
};

export function clusterNotes(kind) {
  const by = CLUSTER_BY[kind];
  const stickies = selectedEls().filter((e) => e.type === 'sticky' && !isLocked(e));
  if (stickies.length < 2) return toast(T('Bitte mehrere Notizen auswählen'));
  const groups = new Map();
  for (const s of stickies) {
    const k = by.key(s);
    if (!groups.has(k)) groups.set(k, []);
    groups.get(k).push(s);
  }
  const b = unionRect(stickies.map(bounds));
  const sw = Math.max(...stickies.map((s) => s.w)), sh = Math.max(...stickies.map((s) => s.h));
  let x = b.x;
  const order = [...groups.keys()].sort((a, c) => (by.none && (!a || !c) ? !a - !c : by.sort(a, c)));
  if (by.none && order.length === 1 && !order[0]) return toast(kind === 'tag' ? T('Die ausgewählten Notizen haben keine Schlagwörter') : T('Zu den ausgewählten Notizen ist kein Autor bekannt'));
  act(() => {
    for (const key of order) {
      const g = groups.get(key);
      const cols = Math.ceil(Math.sqrt(g.length));
      g.forEach((s, i) => setEl({ ...s, x: x + (i % cols) * (sw + 15), y: b.y + Math.floor(i / cols) * (sh + 15) }));
      x += cols * (sw + 15) + 80;
    }
  });
  // Von links nach rechts, damit klar ist, welche Gruppe welche ist
  const names = order.map((k) => (k || !by.none ? by.name(groups.get(k)[0]) : by.none));
  const list = names.slice(0, 5).join(', ') + (names.length > 5 ? ' …' : '');
  toast(names.length === 1 ? T`1 Gruppe gebildet: ${list}` : T`${names.length} Gruppen gebildet: ${list}`, 5000);
}

// Gesperrtes behält seine Ebene. Eine bewusst verschobene Vorlagenfläche ist ab dann ein normales Element.
function restack(pick) {
  const sel = selectedEls();
  const free = sel.filter((e) => !isLocked(e));
  if (sel.length && !free.length) return toast(T('Gesperrte Elemente bleiben unverändert'));
  act(() => pick(free).forEach(([el, z]) => setEl({ ...el, z, backdrop: false })));
}

export function bringToFront() {
  restack((free) => free.sort((a, b) => a.z - b.z).map((el) => [el, nextZ()]));
}

export function sendToBack() {
  let minZ = Math.min(0, ...[...app.els.values()].map((e) => e.z || 0));
  restack((free) => free.sort((a, b) => b.z - a.z).map((el) => [el, --minZ]));
}

// Berühren sich zwei Elemente? Linien zählen mit ihrem Verlauf: Ihre Hülle deckt oft eine große leere Fläche ab.
function touching(a, b) {
  if (!rectsIntersect(bounds(a), bounds(b))) return false;
  if (a.type !== 'connector' && b.type !== 'connector') return true;
  const [line, other] = a.type === 'connector' ? [a, b] : [b, a];
  const poly = other.type === 'connector' ? null : connectorGeom(line, getEl)?.poly;
  if (!poly) return true;
  const r = bounds(other);
  return poly.some((q, i) => {
    const p = poly[i - 1];
    if (!p) return false;
    // Strecke am Rechteck abschneiden: Bleibt nichts übrig, geht die Linie vorbei
    let t0 = 0, t1 = 1;
    for (const [from, d, lo, hi] of [[p.x, q.x - p.x, r.x, r.x + r.w], [p.y, q.y - p.y, r.y, r.y + r.h]]) {
      if (!d) {
        if (from < lo || from > hi) return false;
        continue;
      }
      const u = (lo - from) / d, v = (hi - from) / d;
      t0 = Math.max(t0, Math.min(u, v));
      t1 = Math.min(t1, Math.max(u, v));
    }
    return t0 <= t1;
  });
}

// Eine Ebene nach vorn (dir 1) oder hinten (−1): hinter bzw. vor das nächste Element, das die Auswahl berührt. Was nirgends berührt,
// ändert am Bild nichts und wird übersprungen. Es bekommen nur die gewählten Elemente ein neues z, damit gesperrte und
// gleichzeitig bearbeitete Nachbarn unberührt bleiben.
export function stepLayer(dir) {
  if (app.viewOnly) return;
  const sel = selectedEls().filter((e) => e.type !== 'comment');
  const free = sel.filter((e) => !isLocked(e) && !e.hidden);
  if (!free.length) return sel.length ? toast(T('Gesperrte Elemente bleiben unverändert')) : undefined;
  const chosen = new Set(free.map((e) => e.id));
  // Frames, Themengruppen und Inhalte haben eigene Schichten (siehe sortForRender), geordnet wird darin
  const layer = (e) => (e.type === 'frame' ? (e.kind === 'topic' ? 'topic' : 'frame') : 'content') + (layerOf(e)?.id || '');
  // In Zeichenrichtung sortiert: Vorn in der Liste liegt, was dem Ziel am fernsten ist
  const order = sortForRender([...app.els.values()].filter((e) => e.type !== 'comment' && !fold.hidden.has(e.id)));
  if (dir < 0) order.reverse();
  const moves = new Map();
  const now = (e) => moves.get(e.id) || e;
  // Das vorderste zuerst: So behalten die gewählten Elemente untereinander ihre Reihenfolge
  for (const el of order.filter((e) => chosen.has(e.id)).reverse()) {
    const at = order.indexOf(el);
    const peer = (e) => layer(e) === layer(el);
    // Vorlagenflächen liegen immer unter den Inhalten: Nach hinten geht es nicht zwischen sie
    const to = order.findIndex((e, i) => i > at && !chosen.has(e.id) && peer(e) && touching(el, e) && (dir > 0 || isBackdrop(now(e)) === isBackdrop(el)));
    if (to < 0) continue;
    // Nicht an einem gewählten Element vorbei, das eben noch davor lag
    const stop = order.findIndex((e, i) => i > at && i <= to && chosen.has(e.id) && peer(e) && touching(el, e));
    if (stop >= 0) continue;
    const backdrop = isBackdrop(now(order[to]));
    const same = (e) => peer(e) && e.id !== el.id && isBackdrop(now(e)) === backdrop;
    const near = now(order[to]).z || 0;
    // Gleiches z (gleichzeitig angelegt) lässt keinen Platz dazwischen: Dann geht es hinter alle mit diesem Wert
    let i = to, next = null;
    for (let k = to + 1; k < order.length && !next; k++) {
      if (!same(order[k])) continue;
      const z = now(order[k]).z || 0;
      const mid = (near + z) / 2;
      if (mid !== near && mid !== z) next = mid;
      else i = k;
    }
    moves.set(el.id, { ...el, z: next ?? near + dir, ...(backdrop ? {} : { backdrop: false }) });
    order.splice(at, 1);
    order.splice(i, 0, el);
  }
  if (!moves.size) return toast(dir > 0 ? T('Davor liegt nichts, was die Auswahl berührt') : T('Dahinter liegt nichts, was die Auswahl berührt'));
  act(() => moves.forEach((el) => setEl(el)));
}

export function groupSel() {
  if (app.viewOnly) return;
  const sel = selectedEls();
  if (sel.length < 2) return;
  const gid = uid();
  act(() => sel.forEach((el) => setEl({ ...el, groupId: gid })));
  toast(T('Gruppiert'));
}

export function ungroupSel() {
  if (app.viewOnly) return;
  const grouped = selectedEls().filter((el) => el.groupId);
  if (!grouped.length) return;
  act(() => grouped.forEach((el) => setEl({ ...el, groupId: undefined })));
  toast(T('Gruppierung aufgehoben'));
}

// Fixiert: Lage und Aussehen stehen fest, der Text bleibt bearbeitbar (z. B. Spaltenüberschriften in Vorlagen)
export function togglePin() {
  const free = selectedEls().filter((e) => !(e.modLock && !app.isFacilitator));
  // Gemischte Auswahl: Volle Sperren bleiben, sonst würden Hintergründe nebenbei bearbeitbar
  const open = free.filter((e) => e.locked !== true);
  const sel = open.length ? open : free;
  const pin = !sel.every((e) => e.locked === 'text');
  act(() => sel.forEach((el) => setEl({ ...el, locked: pin ? 'text' : false })));
  scheduleRender(true);
  app.emit('selection');
}

// Löscht Frames samt Inhalt, auch fixierte und gesperrte Teile – was die Moderation oder eine Ebene sperrt, und Kommentare bleiben
export async function deleteFramesWithContent() {
  const fixed = (e) => (e.modLock && !app.isFacilitator) || layerLocked(e) || reviewLocked(e);
  const list = selectedEls().filter((e) => e.type === 'frame' && !fixed(e));
  const ids = new Set(list.map((f) => f.id));
  // Angedockte Linien gehen mit ihren Elementen; bleiben die stehen, bleibt auch die Linie
  for (const f of list) frameChildren(f).forEach((c) => (c.type !== 'connector' || (!c.from.id && !c.to.id)) && ids.add(c.id));
  const gone = [...ids].filter((id) => {
    const el = getEl(id);
    return el && el.type !== 'comment' && !fixed(el);
  });
  if (!gone.length) return toast(T('Gesperrte Elemente bleiben unverändert'));
  // Was gerade nicht zu sehen ist, nicht ungefragt mitnehmen
  const unseen = gone.filter((id) => offLayer(getEl(id))).length;
  if (unseen && !(await confirmDialog(T('Frame samt Inhalt löschen'), unseen === 1 ? T('Dabei wird auch 1 Element auf einer Ebene gelöscht, die du ausgeblendet hast.') : T`Dabei werden auch ${unseen} Elemente auf Ebenen gelöscht, die du ausgeblendet hast.`, T('Löschen'), true))) return;
  const before = undoStack.at(-1);
  deleteEls(gone.filter((id) => getEl(id) && !fixed(getEl(id))));
  const step = undoStack.at(-1);
  if (step === before) return; // inzwischen gesperrt oder schon weg
  // Der Knopf nimmt genau dieses Löschen zurück, auch wenn inzwischen etwas anderes geschah
  toast(gone.length === 1 ? T('1 Element gelöscht') : T`${gone.length} Elemente gelöscht`, 8000, { label: T('Rückgängig'), onClick: () => maySteps() && takeBack(step) });
}

export function toggleLock() {
  if (app.viewOnly) return;
  const sel = selectedEls().filter((e) => !reviewLocked(e));
  const lock = !sel.every((e) => e.locked);
  act(() => sel.forEach((el) => setEl({ ...el, locked: lock })));
  scheduleRender(true);
  app.emit('selection');
}

// Gehört zu etwas, das gerade geprüft wird und dafür gesperrt ist. Das gilt für alle, auch für den Besitzer (lib/review-content.js).
export const reviewLocked = (el) => !!app.reviewHolds?.length && globalThis.ReviewArea.held(app.reviewHolds, el, getEl);

// Gesperrt für mich: selbst gesperrt, von der Moderation für Teilnehmende gesperrt oder gerade in Prüfung
export function isLocked(el) {
  return !!el && (!!el.locked || (!!el.modLock && !app.isFacilitator) || layerLocked(el) || reviewLocked(el));
}

// Fixiert, aber Text frei: Die Sperre der Moderation geht immer vor
export function textOpen(el) {
  return !!el && el.locked === 'text' && el.type !== 'card' && !(el.modLock && !app.isFacilitator) && !layerLocked(el) && !reviewLocked(el);
}

// Moderation: Elemente für Teilnehmende sperren bzw. freigeben (der Server prüft die Berechtigung)
export function toggleModLock() {
  const sel = selectedEls().filter((e) => e.type !== 'comment');
  if (!sel.length || !app.isFacilitator) return;
  const lock = !sel.every((e) => e.modLock);
  act(() => sel.forEach((el) => {
    const n = { ...el, modLock: lock };
    if (!lock) delete n.modLock;
    setEl(n);
  }));
  toast(lock ? T('Für Teilnehmende gesperrt – nur Moderierende können diese Elemente ändern') : T('Für Teilnehmende freigegeben'));
  scheduleRender(true);
  app.emit('selection');
}

// Langes Drücken öffnet ein Menü: Die Geste darunter endet hier, sonst wirkte das Loslassen wie ein Klick.
// false, wenn schon gezogen wurde: Dann war es keine lange Berührung.
export function dropGesture() {
  if (!drag) return true;
  if (drag.moved) return false;
  const d = drag;
  drag = null;
  if (d.tx) commit();
  scheduleRender(true);
  return true;
}

let nudged = null;
export function nudge(dx, dy, repeat = false) {
  const list = movingWithSel().ids.map(getEl), last = undoStack.at(-1);
  joinTo = repeat ? nudged : null;
  act(() => {
    list.forEach((el) => setEl(translated(el, dx, dy)));
    reanchorMoved(list);
  });
  const step = undoStack.at(-1);
  nudged = step !== last || step === joinTo ? step : null;
  joinTo = null;
}

/* ================================================================== */
/* Tastatur                                                            */
/* ================================================================== */

function isTyping(e) {
  const t = e.target;
  return t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.tagName === 'SELECT' || t.isContentEditable) && t !== editor;
}
// Bei Kopieren, Ausschneiden und Einfügen zählt der Fokus, nicht das Ziel: Firefox meldet sie an das Feld, in dem zuletzt die
// Schreibmarke stand, auch wenn es längst verlassen oder ausgeblendet ist.
// Kästchen, Regler und Farbfelder nehmen keinen Text. In einem Dialog gehört die Zwischenablage immer ihm, nie dem Board dahinter.
const NO_TEXT = new Set(['checkbox', 'radio', 'range', 'color', 'button', 'submit', 'file']);
function typingNow() {
  const t = document.activeElement;
  if (document.querySelector('.modal-back')) return true;
  // Ein Knopf neben dem Feld hat den Fokus, etwa in der Leiste der Board-Notizen: Gemeint ist weiter die Markierung im Text
  const at = getSelection()?.anchorNode, field = (at instanceof Element ? at : at?.parentElement)?.closest('[contenteditable="true"]');
  if (field && field !== editor && holdsClipboard(field)) return true;
  return isTyping({ target: t }) && t.tagName !== 'SELECT' && !(t.tagName === 'INPUT' && NO_TEXT.has(t.type));
}

// Steht der Fokus in einem Bereich mit eigenem Bildlauf (Chatverlauf, Listen in Panels und Menüs)? Dort blättern Bild↑ und Bild↓.
function inScroller(t) {
  for (let n = t; n instanceof Element && n !== document.body; n = n.parentElement) {
    // Ein Pixel Spiel: Gerundete Höhen weichen auch ohne Bildlauf voneinander ab (Leiste an der Auswahl)
    if (n.scrollHeight > n.clientHeight + 1 && /auto|scroll/.test(getComputedStyle(n).overflowY)) return true;
  }
  return false;
}

const TOOL_KEYS = { v: 'select', q: 'lasso', z: 'zoom', h: 'hand', n: 'sticky', t: 'text', s: 'shape', l: 'connector', p: 'pen', e: 'eraser', f: 'frame', c: 'comment', k: 'card', m: 'mindmap', x: 'laser', b: 'table', d: 'code' };

let keysPausedUntil = 0;

/** Eine Eingabe endete ohne Zutun: Weiter Getipptes darf weder Kürzel auslösen noch das Gewählte löschen. */
export function pauseKeys(ms = 1500) {
  keysPausedUntil = Date.now() + ms;
}
export const keysPaused = () => Date.now() < keysPausedUntil;
const TYPED_KEYS = new Set(['Backspace', 'Delete', 'Enter']);

// Barrierefreiheit (WCAG 2.1.4): Kürzel aus einer einzelnen Zeichentaste (Buchstabe, Ziffer, Satz- oder Sonderzeichen, auch mit
// Umschalt) lassen sich abschalten. Sprachsteuerung und versehentliche Tastendrücke lösen sonst Werkzeuge aus. Leertaste, Enter, Entf,
// Pfeile, Esc und Tab sind keine Zeichentasten und bleiben, ebenso alles mit Strg, Alt oder Cmd.
export const singleKeysOff = () => !!app.settings.noSingleKeys;
const charKey = (e) => [...e.key].length === 1 && e.key !== ' ' && !e.ctrlKey && !e.metaKey && !e.altKey;
// Tippen in eine gewählte Tabellenzelle ist Eingabe in das Element mit dem Fokus, kein Kürzel: Das bleibt
const typingIntoCell = () => {
  const cs = app.cellSel && app.sel.size === 1 && app.sel.has(app.cellSel.id) ? app.cellSel : null;
  const t = cs && getEl(cs.id);
  return !app.viewOnly && t?.type === 'table' && !isLocked(t);
};

// Beiträge: die Tasten, die eigene Notizen betreffen. Alles andere bleibt wie beim Ansehen.
function noteKey(e, key) {
  const one = app.sel.size === 1 ? selectedEls()[0] : null;
  if (key === 'n' && !e.altKey) setTool('sticky');
  else if ((e.key === 'Delete' || e.key === 'Backspace') && app.sel.size) deleteSelection();
  else if (e.key === 'Escape') {
    if (app.tool !== 'select') setTool('select');
    else setSelection([]);
  } else if (e.key.startsWith('Arrow') && app.sel.size) {
    const s = app.settings.snap ? gridSize() : e.shiftKey ? 10 : 1;
    nudge(e.key === 'ArrowLeft' ? -s : e.key === 'ArrowRight' ? s : 0, e.key === 'ArrowUp' ? -s : e.key === 'ArrowDown' ? s : 0, e.repeat);
  } else if (e.key === 'Enter' && app.tool === 'sticky') createAtCenter();
  else if (e.key === 'Enter' && one) startEdit(one.id, { selectAll: false });
  else return false;
  e.preventDefault();
  return true;
}

// Zuletzt mit der Maus geklickt und seitdem keine Taste gedrückt: Dann liegt der Fokus nur auf einem Knopf, weil er selbst, sein Menü oder
// sein Dialog angeklickt wurde
let byMouse = false;
document.addEventListener('click', (e) => (byMouse = e.detail > 0), true);
window.addEventListener('keydown', (e) => (byMouse &&= e.key === ' '), true);

// Esc bricht eine laufende Geste ab, bevor irgendetwas anderes darauf hört
window.addEventListener('keydown', (e) => {
  if (e.key !== 'Escape' || app.editing || document.querySelector('.modal-back') || !cancelGesture()) return;
  e.preventDefault();
  e.stopImmediatePropagation();
}, true);

// Steht der Fokus mit der Tastatur auf etwas außerhalb der Fläche?
const keyFocus = (t) => t instanceof Element && t !== document.body && t !== editor && !stage.contains(t) && t.matches(':focus-visible');

window.addEventListener('keydown', (e) => {
  if (isTyping(e) || app.editing) return;
  if (document.querySelector('.modal-back')) return;
  if (keysPaused() && ([...e.key].length === 1 || TYPED_KEYS.has(e.key))) {
    e.preventDefault();
    // Solange weitergetippt wird, hat die Person es noch nicht bemerkt
    if (!e.ctrlKey && !e.metaKey) keysPausedUntil = Math.max(keysPausedUntil, Date.now() + 1000);
    return;
  }
  // Ausgeschaltete Einzeltasten: Das Zeichen geht höchstens als Eingabe in die gewählte Tabellenzelle, nie an ein Kürzel (?, /, Umschalt+1)
  // Ist eine Zelle gewählt, gehört das Zeichen immer ihr, auch / und ?
  const ballot = !singleKeysOff() && app.session.voting?.active && app.voteMode && ['+', '-'].includes(e.key); // stimmen auch an Tabellen ab
  const intoCell = charKey(e) && !ballot && typingIntoCell();
  if (singleKeysOff() && charKey(e) && !intoCell) return;
  const cellOnly = intoCell;
  // Schaltflächen und Links reagieren selbst auf die Tastatur
  // Nur wer zuletzt mit der Maus geklickt hat und wieder über der Fläche steht, meint mit der Leertaste das Verschieben
  const button = e.target.closest?.('button, a, summary');
  if ((e.key === 'Enter' || e.key === ' ') && button && !(e.key === ' ' && byMouse && stage.matches(':hover'))) return;
  const mod = e.ctrlKey || e.metaKey;
  const key = e.key.toLowerCase();
  // In einem offenen Menü oder Auswahlfenster gehören die Tasten diesem, nur Kürzel mit Strg wirken auch dort. Wer dort mit der Maus klickt, meint weiter das Board.
  if (e.target.closest?.('.popover') && !mod && (e.target.closest('[role=menu]') || keyFocus(e.target))) return;
  if (e.key === 'Escape' && app.brushing) {
    stopBrush();
    return;
  }
  // Zuerst Module (z. B. Präsentation) reagieren lassen, damit dort auch die Leertaste ankommt
  if (!cellOnly) app.emit('key', e);
  if (e.defaultPrevented) return;
  // Während der Präsentation legen Buchstaben nichts an
  if (document.body.classList.contains('presenting')) return;
  if (e.key === ' ' && !spaceDown) {
    spaceDown = true;
    stage.classList.add('space');
    e.preventDefault();
    return;
  }
  if (mod && key === 'z') {
    e.preventDefault();
    if (e.shiftKey) redo();
    else undo();
    return;
  }
  if (mod && key === 'y') {
    e.preventDefault();
    redo();
    return;
  }
  if (mod && key === 'a') {
    e.preventDefault();
    setSelection((app.notesOpen ? [...app.els.values()].filter(ownNote).map((el) => el.id) : [...app.els.keys()]).filter((id) => !fold.hidden.has(id)));
    return;
  }
  if (styleKey(e)) {
    e.preventDefault();
    toggleTextStyle(styleKey(e));
    return;
  }
  if (mod && key === 'd') {
    e.preventDefault();
    if (app.sel.size) smartDuplicate();
    return;
  }
  if (mod && key === 'g') {
    e.preventDefault();
    if (e.shiftKey) ungroupSel();
    else groupSel();
    return;
  }
  if (mod && e.altKey && (e.code === 'KeyC' || e.code === 'KeyV')) {
    e.preventDefault();
    if (e.code === 'KeyV') pasteFormat();
    else if (copyFormat()) toast(T('Format kopiert'));
    return;
  }
  if (mod && key === 'l') {
    e.preventDefault();
    toggleLock();
    return;
  }
  // Strg+.: Mindmap-Ast ein- bzw. ausklappen. Hat das gewählte Element keinen, öffnete schon connection-list.js die Liste seiner Verbindungen.
  if (mod && e.code === 'Period' && !e.altKey) {
    e.preventDefault();
    if (app.sel.size) toggleFold();
    return;
  }
  if (mod && (key === '+' || key === '=')) {
    e.preventDefault();
    zoomBy(1.25);
    return;
  }
  if (mod && key === '-') {
    e.preventDefault();
    zoomBy(0.8);
    return;
  }
  if (mod && key === '0') {
    e.preventDefault();
    const c = viewCenter();
    const r = stageRect();
    animateView({ z: 1, x: r.width / 2 - c.x, y: r.height / 2 - c.y });
    return;
  }
  if (mod && (e.key === ']' || e.key === 'PageUp' || (e.shiftKey && e.key === 'ArrowUp'))) {
    e.preventDefault();
    bringToFront();
    return;
  }
  if (mod && (e.key === '[' || e.key === 'PageDown' || (e.shiftKey && e.key === 'ArrowDown'))) {
    e.preventDefault();
    sendToBack();
    return;
  }
  // Bild↑ / Bild↓ allein: eine Ebene, mit Strg (oben) ganz nach vorn bzw. hinten. Im Chatverlauf und in Listen blättern die Tasten.
  if ((e.key === 'PageUp' || e.key === 'PageDown') && !mod && !e.altKey && !e.shiftKey && !app.viewOnly && app.sel.size && !inScroller(e.target)) {
    e.preventDefault();
    stepLayer(e.key === 'PageUp' ? 1 : -1);
    return;
  }
  if (!cellOnly && e.shiftKey && (e.code === 'Digit1')) {
    e.preventDefault();
    fitAll();
    return;
  }
  if (!cellOnly && e.shiftKey && (e.code === 'Digit2')) {
    e.preventDefault();
    if (app.sel.size) fitTo(selectionBounds(), { maxZ: 2 });
    return;
  }
  if (mod) return;
  // Vor allem Übrigen: Das Werkzeug gibt es auch beim Ansehen, und Enter gehört ihm, selbst wenn etwas gewählt ist
  if (e.key === 'Enter' && app.tool === 'zoom') {
    e.preventDefault();
    zoomBy(e.shiftKey ? 1 / 1.5 : 1.5);
    return;
  }
  // Auch wer nur kommentiert, legt ohne Maus an
  if (e.key === 'Enter' && app.tool === 'comment' && app.canComment) {
    e.preventDefault();
    if (!e.repeat) createAtCenter();
    return;
  }
  if (app.notesOpen && noteKey(e, key)) return;
  if (app.viewOnly) {
    if (e.key === 'Escape') {
      if (app.tool !== 'select') setTool('select');
      else setSelection([]);
    } else if (e.key === 'Enter' && app.sel.size === 1 && ['doc', 'synced'].includes(selectedEls()[0]?.type)) {
      e.preventDefault();
      startEdit(selectedEls()[0].id);
    } else if (key === 'v' || key === 'h' || key === 'x' || key === 'z' || (key === 'c' && app.canComment)) {
      e.preventDefault();
      setTool(TOOL_KEYS[key]);
    }
    else if (TOOL_KEYS[key] || key === 'r' || key === 'o') explainReadOnly();
    return;
  }
  // Zellauswahl in einer Tabelle: Pfeiltasten wandern, Enter bearbeitet, Entf leert, Tippen überschreibt
  const cs = app.cellSel && app.sel.size === 1 && app.sel.has(app.cellSel.id) ? app.cellSel : null;
  const tbl = cs && getEl(cs.id);
  if (tbl && tbl.type === 'table' && !isLocked(tbl)) {
    if (cellsOut() && e.key !== 'Escape') return e.preventDefault();
    if (e.key.startsWith('Arrow')) {
      e.preventDefault();
      const dr = e.key === 'ArrowDown' ? 1 : e.key === 'ArrowUp' ? -1 : 0, dc = e.key === 'ArrowRight' ? 1 : e.key === 'ArrowLeft' ? -1 : 0;
      // Vom Rand der verbundenen Zelle aus weiter; am Rand der Tabelle bleibt die Auswahl stehen
      const at = rectOf(tbl, cs.r1, cs.c1);
      let r = dr ? (dr > 0 ? at[2] : at[0]) + dr : cs.r1, c = dc ? (dc > 0 ? at[3] : at[1]) + dc : cs.c1;
      if (r < 0 || r >= tbl.rows || c < 0 || c >= tbl.cols) [r, c] = [cs.r1, cs.c1];
      if (!e.shiftKey) [r, c] = rectOf(tbl, r, c);
      app.cellSel = e.shiftKey ? { ...cs, r1: r, c1: c } : { id: cs.id, r0: r, c0: c, r1: r, c1: c };
      scheduleRender(true);
      app.emit('selection');
      return;
    }
    if (e.key === 'Enter' || e.key === 'F2') {
      e.preventDefault();
      startEdit(tbl.id, { cell: [cs.r1, cs.c1], selectAll: false });
      return;
    }
    if (e.key === 'Delete' || e.key === 'Backspace') {
      e.preventDefault();
      tableAction('clear');
      return;
    }
    if (e.key === 'Escape') {
      app.cellSel = null;
      scheduleRender(true);
      app.emit('selection');
      return;
    }
    if (e.key.length === 1 && !e.altKey) {
      // Tippen überschreibt die Zelle (wie in einer Tabellenkalkulation)
      e.preventDefault();
      startEdit(tbl.id, { cell: [cs.r1, cs.c1], typed: true });
      editor.value = e.key;
      editor.dispatchEvent(new Event('input'));
      editor.setSelectionRange(1, 1);
      return;
    }
  }
  if (e.key === 'Delete' || e.key === 'Backspace') {
    if (app.sel.size) {
      e.preventDefault();
      deleteSelection();
    }
    return;
  }
  if (e.key === 'Escape') {
    if (app.tool !== 'select') setTool('select');
    else setSelection([]);
    return;
  }
  if (e.key.startsWith('Arrow') && app.sel.size) {
    e.preventDefault();
    // Mit eingeschaltetem Raster um eine Rasterweite, sonst 1 px bzw. 10 px (Umschalt)
    const s = app.settings.snap ? gridSize() : e.shiftKey ? 10 : 1;
    nudge(e.key === 'ArrowLeft' ? -s : e.key === 'ArrowRight' ? s : 0, e.key === 'ArrowUp' ? -s : e.key === 'ArrowDown' ? s : 0, e.repeat);
    return;
  }
  const one = app.sel.size === 1 ? selectedEls()[0] : null;
  // Auf einem Knopf bewegt Tab den Fokus, Umschalt+Tab immer
  if (e.key === 'Tab' && one && one.mind && !e.shiftKey && !keyFocus(e.target)) {
    e.preventDefault();
    mindAddChild(one);
    return;
  }
  // Ohne Maus anlegen: Enter setzt das gewählte Werkzeug in die Mitte der Ansicht
  if (e.key === 'Enter' && !mod && createsAtCenter(app.tool)) {
    e.preventDefault();
    if (!e.repeat) createAtCenter();
    return;
  }
  if (e.key === 'Enter' && one) {
    e.preventDefault();
    if (one.mind && e.shiftKey) mindAddSibling(one);
    else startEdit(one.id, { selectAll: false });
    return;
  }
  // Sonst öffnet Firefox zusätzlich seine Suche, wenn sie auf „beim Tippen suchen“ steht
  if (key === 'r' || key === 'o' || (TOOL_KEYS[key] && !e.altKey)) e.preventDefault();
  if (key === 'r' || key === 'o') {
    app.toolOpts.shape = key === 'r' ? 'rect' : 'ellipse';
    if (e.shiftKey) holdTool('shape');
    else setTool('shape');
    return;
  }
  if (TOOL_KEYS[key] && e.shiftKey && !e.altKey && HOLDABLE.has(TOOL_KEYS[key])) holdTool(TOOL_KEYS[key]);
  else if (TOOL_KEYS[key] && !e.altKey) setTool(TOOL_KEYS[key]);
  if (TOOL_KEYS[key] === 'shape' && !e.altKey) app.emit('shapeMenu');
});

// Alt erst während des Ziehens gedrückt (Größe von der Mitte aus): Firefox schaltet beim Loslassen sonst seine Menüleiste ein
let altWhileDragging = false;
for (const type of ['keydown', 'keyup']) {
  window.addEventListener(type, (e) => {
    if (e.key !== 'Alt') return;
    if (type === 'keydown' && drag) altWhileDragging = true;
    if (altWhileDragging) e.preventDefault();
    if (type === 'keyup') altWhileDragging = false;
  }, true);
}
window.addEventListener('blur', () => (altWhileDragging = false)); // Alt+Tab: Das Loslassen kommt hier nicht an

// Leertaste losgelassen, während ein anderes Fenster aktiv war
window.addEventListener('blur', () => {
  spaceDown = false;
  stage.classList.remove('space');
});

window.addEventListener('keyup', (e) => {
  if (e.key === ' ') {
    if (spaceDown) e.preventDefault(); // Firefox löste sonst beim Loslassen den Knopf mit dem Fokus aus
    spaceDown = false;
    stage.classList.remove('space');
  }
});

/* Zwischenablage über System-Events (funktioniert auch boardübergreifend) */
const CLIP_PREFIX = 'vibeboard-clipboard:';
export const clipText = (els) => CLIP_PREFIX + JSON.stringify({ from: boardId, origin: location.origin, els });

// Ausgewählte Zellen einer Tabelle (nur dann gelten Kopieren und Einfügen für Zellen statt für die Tabelle)
function cellClip() {
  const cs = app.cellSel && app.sel.size === 1 && app.sel.has(app.cellSel.id) ? app.cellSel : null;
  const t = cs && getEl(cs.id);
  if (!t || t.type !== 'table') return null;
  const [r0, c0, r1, c1] = selRect(t, cs);
  return { t, r0, c0, r1, c1 };
}

// Verdeckt von einer verbundenen Zelle: Text darin wäre nicht zu sehen
const isCovered = (t, r, c) => rectOf(t, r, c).slice(0, 2).join() !== `${r},${c}`;

const CELL_MIME = 'text/x-vibeboard-cells';
let lastCells = null;

// Hat der Besitzer das Kopieren eingeschränkt, kommt nur ein Verweis in die Zwischenablage. Der Inhalt bleibt in diesem Tab:
// Innerhalb des Boards lässt er sich weiter einfügen, in anderen Boards und Programmen nicht.
let heldClip = null;
function writeClip(e, text, cells = '') {
  if (app.canCopy !== false) {
    e.clipboardData.setData('text/plain', text);
    if (cells) e.clipboardData.setData(CELL_MIME, cells);
    return;
  }
  heldClip = { key: uid(), text, cells };
  e.clipboardData.setData('text/plain', CLIP_PREFIX + JSON.stringify({ from: boardId, held: heldClip.key }));
}
const tsvCell = (v) => (/[\t\n\r"]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v);

// Für andere Programme die sichtbaren Werte, für die eigene Tabelle zusätzlich die Formeln
function writeCells(e, cl) {
  const shown = shownCells(cl.t);
  // null: verdeckt von einer verbundenen Zelle. Beim Einfügen bleibt dort stehen, was steht.
  const pick = (m) => m.slice(cl.r0, cl.r1 + 1).map((row, r) => row.slice(cl.c0, cl.c1 + 1).map((v, c) => (isCovered(cl.t, cl.r0 + r, cl.c0 + c) ? null : String(v ?? ''))));
  e.preventDefault();
  const plain = pick(shown).map((row) => row.map((v) => tsvCell(v ?? '')).join('\t')).join('\n');
  const raw = JSON.stringify({ r0: cl.r0, c0: cl.c0, cells: pick(cl.t.cells || []) });
  writeClip(e, plain, raw);
  // Das Einfügen übers Kontextmenü liest nur Text: So bleiben Formeln auch dort erhalten
  lastCells = { plain, raw };
}

// Nur ein Anführungszeichen, das die ganze Zelle umschließt, ist Quoting; „"Zitat" Rest“ ist schlicht Text
function quotedCell(s, start) {
  for (let i = start + 1; i < s.length; i++) {
    if (s[i] !== '"') continue;
    if (s[i + 1] === '"') {
      i++;
      continue;
    }
    return i + 1 === s.length || s[i + 1] === '\t' || s[i + 1] === '\n';
  }
  return false;
}

// Text aus Tabellenprogrammen: Tabulatoren trennen Spalten, Zellen mit Umbruch stehen in Anführungszeichen
function parseTsv(text) {
  const rows = [[]];
  let cell = '', quoted = false;
  const s = text.replace(/\r\n?/g, '\n').replace(/\n$/, '');
  for (let i = 0; i < s.length; i++) {
    const ch = s[i];
    if (quoted) {
      if (ch === '"' && s[i + 1] === '"') { cell += '"'; i++; }
      else if (ch === '"') quoted = false;
      else cell += ch;
    } else if (ch === '"' && !cell && quotedCell(s, i)) quoted = true;
    else if (ch === '\t') { rows[rows.length - 1].push(cell); cell = ''; }
    else if (ch === '\n') { rows[rows.length - 1].push(cell); cell = ''; rows.push([]); }
    else cell += ch;
  }
  rows[rows.length - 1].push(cell);
  return rows;
}

function pasteCells(cl, raw, text) {
  let data = null;
  try {
    data = raw ? JSON.parse(raw) : null;
  } catch {}
  const src = data && Array.isArray(data.cells) ? data.cells.map((r) => r.map((v) => (v === null ? null : String(v)))) : parseTsv(text);
  const value = (r, c, tr, tc) => {
    const v = src[r][c] ?? '';
    return data ? globalThis.TableFormula.move(v, tr - data.r0 - r, tc - data.c0 - c) : v;
  };
  const cells = [];
  // Auch eine verbundene Zelle ist ein einzelner Wert
  const single = src.flat().filter((v) => v !== null).length === 1 && src[0][0] !== null;
  // Ein einzelner Wert füllt eine größere Auswahl
  if (single) {
    for (let r = cl.r0; r <= cl.r1; r++) for (let c = cl.c0; c <= cl.c1; c++) if (!isCovered(cl.t, r, c)) cells.push([r, c, value(0, 0, r, c)]);
  } else {
    let lost = false;
    src.forEach((row, r) => row.forEach((text, c) => {
      if (text === null) return;
      if (cl.r0 + r >= cl.t.rows || cl.c0 + c >= cl.t.cols) lost = true;
      else if (isCovered(cl.t, cl.r0 + r, cl.c0 + c)) lost ||= !!String(text ?? '').trim();
      else cells.push([cl.r0 + r, cl.c0 + c, value(r, c, cl.r0 + r, cl.c0 + c)]);
    }));
    if (lost) toast(T('Nicht alles passte in die Tabelle'), 3500);
  }
  if (cells.length) act(() => tablePatch(cl.t, { cells }));
  scheduleRender(true);
}

document.addEventListener('copy', (e) => {
  if (typingNow() || app.editing || !app.sel.size) return;
  const cl = cellClip();
  if (cl) return writeCells(e, cl);
  e.preventDefault();
  writeClip(e, clipText(collectForCopy([...app.sel])));
});

document.addEventListener('cut', (e) => {
  if (typingNow() || app.editing || !app.sel.size || app.viewOnly) return;
  const cl = cellClip();
  if (cl) {
    writeCells(e, cl);
    if (isLocked(cl.t)) toast(T('Gesperrte Elemente bleiben unverändert'));
    else tableAction('clear');
    return;
  }
  e.preventDefault();
  const copied = collectForCopy([...app.sel]);
  writeClip(e, clipText(copied));
  // Mitkopierter Inhalt von Frames zieht mit um, sonst läge er nach dem Einfügen doppelt da. Gesperrtes bleibt.
  // Kommentare auch: Einfügen lässt sie weg (duplicateEls), sie wären verloren.
  const comments = copied.filter((c) => c.type === 'comment').length;
  // Was nur über einen gesperrten Frame dazukam, bleibt mit ihm stehen
  const free = new Set(collectForCopy([...app.sel].filter((id) => !isLocked(getEl(id)))).map((c) => c.id));
  const gone = copied.filter((c) => c.type !== 'comment' && free.has(c.id) && getEl(c.id) && !isLocked(getEl(c.id))).map((c) => c.id);
  const notes = [
    gone.length + comments < copied.length && T('Gesperrte Elemente bleiben unverändert'),
    comments && (comments === 1 ? T('1 Kommentar bleibt an seiner Stelle') : T`${comments} Kommentare bleiben an ihrer Stelle`),
  ].filter(Boolean);
  if (notes.length) toast(notes.join(' · '), 4000);
  if (gone.length) deleteEls(gone);
});

// Mittlere Maustaste = Verschieben. Unter Linux fügt sie sonst zusätzlich die markierte Auswahl ein
// („Primary Selection“), was eine ungewollte Notiz erzeugen würde.
// Firefox meldet das Einfügen auch nach einem Klick auf Leisten, Panels oder die Minikarte. In Textfeldern bleibt es, wie man es dort kennt.
let lastMiddleClick = 0, middleOnStage = false;
for (const type of ['mousedown', 'mouseup', 'auxclick']) {
  document.addEventListener(type, (e) => {
    if (e.button !== 1) return;
    lastMiddleClick = Date.now();
    middleOnStage = e.target instanceof Node && stage.contains(e.target);
    if (middleOnStage) e.preventDefault();
  }, true);
}

document.addEventListener('paste', (e) => {
  if (Date.now() - lastMiddleClick < 1000 && (middleOnStage || !isTyping(e) || !typingNow())) {
    e.preventDefault();
    return;
  }
  if (typingNow() || app.editing || app.viewOnly) return;
  const files = textBeforeImage(e.clipboardData, !!cellClip()) ? [] : [...(e.clipboardData.files || [])].filter(isImageFile);
  if (files.length) {
    e.preventDefault();
    const at = pastePoint();
    files.forEach((f, i) => insertImageFile(f, { x: at.x + i * 30, y: at.y + i * 30 }));
    return;
  }
  const text = e.clipboardData.getData('text/plain');
  if (!text) return;
  e.preventDefault();
  pasteClipboardText(text, pastePoint(), e.clipboardData.getData(CELL_MIME));
});

// Aus dem Kontextmenü: Der Browser fragt beim ersten Mal nach der Erlaubnis
export async function pasteFromClipboard(at) {
  try {
    const text = await navigator.clipboard.readText();
    if (text) pasteClipboardText(text, at, lastCells && lastCells.plain === text ? lastCells.raw : '');
    else toast(T('In der Zwischenablage ist kein Text. Bilder bitte mit Strg+V einfügen.'), 4000);
  } catch {
    toast(T('Der Browser erlaubt das Einfügen hier nicht: Bitte Strg+V drücken'), 4000);
  }
}

function pasteClipboardText(text, at, cellData = '') {
  const cl = text.startsWith(CLIP_PREFIX) ? null : cellClip();
  if (cl) return isLocked(cl.t) ? toast(T('Gesperrte Elemente bleiben unverändert')) : pasteCells(cl, cellData, text);
  if (text.startsWith(CLIP_PREFIX)) {
    try {
      const data = JSON.parse(text.slice(CLIP_PREFIX.length));
      if (data.held) {
        if (heldClip?.key === data.held) return pasteClipboardText(heldClip.text, at, heldClip.cells);
        return toast(T('Der Besitzer hat das Kopieren eingeschränkt: Einfügen geht nur im selben Board und im selben Tab.'), 6000);
      }
      const list = clipped(data), from = Array.isArray(data) ? boardId : data.from, how = { from, settle: from !== boardId };
      // Dokumente aus einem anderen Board: Der Browser kennt nur die Vorschau, der Inhalt kommt vom Server
      if (foreignDocs(list, boardId)) bringDocs(list, boardId).then((els) => pasteElements(els, at, how));
      else pasteElements(list, at, how);
    } catch {
      toast(T('Einfügen fehlgeschlagen'));
    }
    return;
  }
  pasteText(text, at);
}

function rectContainsPoint(r, p) {
  return p.x >= r.x && p.x <= r.x + r.w && p.y >= r.y && p.y <= r.y + r.h;
}

export function placePasted(el) {
  const off = twinShift([el]);
  addElements([translated(el, off, off)]);
}

export const pasteUrlText = (text, at) => placePasted(autoHeight(makeElement('text', at.x, at.y, { text, color: '#4262ff', fontSize: 18, w: 420 })));

const MAX_PASTE_LINES = 400;

export function pasteText(text, at) {
  if (/^https?:\/\/\S+$/.test(text.trim())) {
    const url = text.trim();
    // Mit eingeschalteter Vorschau oder erlaubter Einbettung entsteht eine Karte (link-cards.js)
    return app.features?.linkPreviews || embedUrl(url) ? app.emit('pasteLink', url, at) : pasteUrlText(url, at);
  }
  const lines = text.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
  if (lines.length > MAX_PASTE_LINES) return toast(T`Nicht eingefügt: Der Text hat ${lines.length} Zeilen, möglich sind höchstens ${MAX_PASTE_LINES} Notizen auf einmal.`, 7000);
  if (lines.length <= 1) {
    const el = makeElement('sticky', at.x, at.y, { text: text.trim() });
    const off = twinShift([el]);
    addElements([translated(el, off, off)]);
    return;
  }
  // Mehrere Zeilen -> eine Notiz pro Zeile
  const cols = Math.ceil(Math.sqrt(lines.length));
  const size = 200, gap = 20;
  const ox = at.x - (cols * (size + gap)) / 2, oy = at.y - (Math.ceil(lines.length / cols) * (size + gap)) / 2;
  const list = lines.map((l, i) => makeElement('sticky', 0, 0, { x: ox + (i % cols) * (size + gap), y: oy + Math.floor(i / cols) * (size + gap), text: l }));
  const off = twinShift(list);
  // Fehlt etwas, sagt das schon addElements
  if (addElements(list.map((e) => translated(e, off, off))).length === list.length) toast(T`${list.length} Notizen erstellt`);
}

/* ================================================================== */
/* Bilder                                                              */
/* ================================================================== */

export async function insertImageFile(file, at, { alt } = {}) {
  if (!file || !isImageFile(file) || app.viewOnly) return;
  let pic;
  try {
    pic = await readImage(file);
  } catch (e) {
    toast(e.message, 6000);
    return;
  }
  if (app.viewOnly) return; // Die Rechte können sich während des Lesens geändert haben
  const dispW = Math.min(600, pic.w), dispH = (dispW / pic.w) * pic.h;
  const p = at || freeCenter(dispW, dispH);
  const el = { id: uid(), type: 'image', z: nextZ(), x: p.x - dispW / 2, y: p.y - dispH / 2, w: dispW, h: dispH, src: pic.src, name: file.name, author: app.user.name || '', ...(alt ? { alt: alt.slice(0, MAX_ALT) } : {}), ...(pic.origW ? { origW: pic.origW } : {}), ...onActiveLayer() };
  addElements([el]);
  if (!at) reveal(el);
}

stage.addEventListener('dragover', (e) => {
  e.preventDefault();
  stage.classList.add('dropping');
});
stage.addEventListener('dragleave', () => stage.classList.remove('dropping'));
stage.addEventListener('drop', (e) => {
  e.preventDefault();
  stage.classList.remove('dropping');
  const w = toWorld(e.clientX, e.clientY);
  const files = [...(e.dataTransfer.files || [])];
  // Beitragende legen Notizen an, aber keine Dateien
  if (app.viewOnly && (files.length || !app.notesOpen)) return toast(T('Hier kannst du gerade nichts einfügen'));
  // Auf eine Karte: Was sich anhängen lässt, hängt danach dort, alles andere kommt wie sonst auf das Board
  const card = hitInfo(e.target)?.el, onto = card?.type === 'card' && !card.hidden && !app.viewOnly && !isLocked(card) && app.features?.files !== false;
  const attached = onto ? files.filter((f) => attachable(f.name, app.features?.media)) : [];
  if (attached.length) app.emit('attachFiles', attached, card.id);
  files.filter((f) => !attached.includes(f)).forEach((f, i) => {
    if (isImageFile(f)) insertImageFile(f, { x: w.x + i * 40, y: w.y + i * 40 });
    else if (/\.(json|vsdx|drawio)$/i.test(f.name)) app.emit('importFile', f);
    else app.emit('dropFile', f, { x: w.x + i * 240, y: w.y });
  });
  if (!files.length) {
    const t = e.dataTransfer.getData('text/plain');
    if (t) pasteText(t, w);
  }
});

/* ================================================================== */
/* Initialisierung                                                     */
/* ================================================================== */

export function initCore() {
  app.sync = new Sync(boardId, app.user, { viewOnly: app.viewOnly, canComment: app.canComment, notes: app.notesOpen, archived: app.archived });
  const saved = loadPref('view.' + boardId, null);
  if (saved) app.view = saved;
  stage.dataset.tool = app.tool;
  globalThis.ColorScheme.onChange(() => rerenderAll()); // Automatische Farben hängen vom Design ab
  stage.classList.toggle('nogrid', !app.settings.grid);
  $('#cursors').classList.toggle('off', !!app.settings.hideCursors);
  applyView(true);
  window.addEventListener('resize', () => applyView(true));
  window.addEventListener('pagehide', () => app.sync.flushNow());
  window.addEventListener('beforeunload', (e) => {
    // Noch nicht beim Server angekommene Änderungen: Browser fragt nach, bevor die Seite verlassen wird
    const unsent = app.sync.pending || app.sync.sending.length > 0;
    // Große Pakete überleben das Verlassen der Seite nicht (Browser begrenzen keepalive): Hier muss der Browser nachfragen
    const heavy = app.sync.hasLargePacket();
    const overdue = app.sync.overdue || app.sync.redo.length > 0; // Der Server antwortet nicht: Auch ein letzter Versuch kommt vielleicht nicht an
    app.sync.flushNow();
    // Speicherfehler des Servers betreffen nur, wer selbst noch ungespeicherte Änderungen hat
    // Wartet auf eine Entscheidung oder, als Kommentar, auf das Ende des Inkognito-Modus: ginge sonst still verloren
    if (heavy || app.sync.held || app.sync.asking.size || app.sync.later.length || app.sync.texts.unsent || (unsent && (!app.sync.connected || app.sync.retrying || overdue)) || (app.sync.save.failed && app.sync.unsaved)) {
      e.preventDefault();
      e.returnValue = '';
    }
  });
  return !!saved;
}

export function saveSettings() {
  savePref('settings', app.settings);
  stage.classList.toggle('nogrid', !app.settings.grid);
  $('#cursors').classList.toggle('off', !!app.settings.hideCursors);
  rerenderAll();
}
