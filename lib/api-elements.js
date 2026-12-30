'use strict';
// Übersetzung zwischen Board-Elementen und dem Format der öffentlichen API (/api/v1). Beide Richtungen sind Positivlisten:
// Was hier nicht steht, geht weder hinaus (interne Felder, fremde Kennungen) noch hinein (Sperren der Moderation, Autorschaft).
// Das Format ist zugesagt und in docs/openapi.yaml beschrieben. Neue Felder sind erlaubt, umbenennen und entfernen erst in /api/v2.
const { HttpError } = require('./http');
const { validId, elementId, COLOR_RE, IMAGE_LIMITS, WEB_RE, MAX_ALT, MAX_ASSIGNEES, CARD_VALUE_RE, cardFileKeys, LAYER_RE, FONTS, STATUS } = require('./sanitize');
const boardConfig = require('./board-config');
const TableOps = require('../public/js/table-ops.js');
const TextOps = require('../public/js/text-ops.js');
const TextRuns = require('../public/js/text-runs.js');
const DocFormat = require('../public/js/doc-format.js');
const docBody = require('./doc-body');

const invalid = (name) => new HttpError(400, `Das Feld „${name}“ fehlt oder hat einen ungültigen Wert.`, 'invalid_field');

/* ---------------- Prüfungen ---------------- */

const text = (max) => (v) => typeof v === 'string' && v.length <= max;
const number = (min, max) => (v) => typeof v === 'number' && Number.isFinite(v) && v >= min && v <= max;
const bool = (v) => typeof v === 'boolean';
const oneOf = (...list) => (v) => list.includes(v);
const color = (v) => typeof v === 'string' && v.length <= 60 && COLOR_RE.test(v.trim());
const link = (v) => text(2000)(v) && /^(https?:\/\/|mailto:)\S+$/i.test(v);
const tags = (v) => Array.isArray(v) && v.length <= 8 && v.every((t) => text(60)(t) && t.trim());
const date = boardConfig.cardDate;
const ids = (v) => Array.isArray(v) && v.length <= 50 && v.every(validId);
const plain = (v) => !!v && typeof v === 'object' && !Array.isArray(v);
const cells = (v) => Array.isArray(v) && v.length >= 1 && v.length <= 200 && v.every((r) => Array.isArray(r) && r.length <= 50 && r.every(text(10000))) && v.some((r) => r.length);
const webUrl = (v) => text(4096)(v) && WEB_RE.test(v) && URL.canParse(v);
const previewData = (v) => typeof v === 'string' && /^data:image\/(png|jpe?g|gif|webp);base64,/i.test(v);
const imageData = (v) => typeof v === 'string' && /^data:image\/(png|jpe?g|gif|webp|svg\+xml);base64,/i.test(v);

const SIDES = ['top', 'right', 'bottom', 'left'];
const HEADS = ['none', 'arrow', 'open', 'triangle', 'diamond', 'diamondFilled', 'circle', 'bar', 'crow'];
const pos = number(-1e7, 1e7);
const size = number(1, 1e5);

function endIn(v) {
  if (!plain(v)) return null;
  const keys = Object.keys(v);
  if ('elementId' in v) {
    if (!validId(v.elementId) || !keys.every((k) => ['elementId', 'side'].includes(k)) || ('side' in v && !SIDES.includes(v.side))) return null;
    return { id: v.elementId, ...(v.side ? { side: v.side } : {}) };
  }
  return keys.every((k) => ['x', 'y'].includes(k)) && pos(v.x) && pos(v.y) ? { x: v.x, y: v.y } : null;
}
function docIn(v) {
  const doc = DocFormat.fromMarkdown(v);
  if (docBody.problem(doc)) throw invalid('markdown');
  return doc;
}
const endOut = (e) => (e && e.id ? { elementId: e.id, ...(e.side ? { side: e.side } : {}) } : { x: e?.x ?? 0, y: e?.y ?? 0 });

/* ---------------- Felder ---------------- */

// key: Name im Element · ok: Prüfung · keep: lässt sich nicht mit null entfernen · once: nur beim Anlegen · into/from: Umrechnung · big: nur beim Einzelabruf · with: entfällt mit
const f = (key, ok, o = {}) => ({ key, ok, ...o });
const PLACE = { x: f('x', pos, { keep: true }), y: f('y', pos, { keep: true }) };
const LAYER = { z: f('z', number(-1e9, 1e9), { keep: true }), locked: f('locked', oneOf(true, false, 'text'), { keep: true }), layerId: f('layer', (v) => typeof v === 'string' && LAYER_RE.test(v)) };
const BOX = { ...PLACE, width: f('w', size, { keep: true }), height: f('h', size, { keep: true }), ...LAYER };
const ROTATION = { rotation: f('rotation', number(-360, 360)) };
const LINK = { link: f('link', link) };
// Gleiche Grenzen wie FADING und MIN_OPACITY in lib/sanitize.js
const OPACITY = { opacity: f('opacity', number(0.1, 1)) };
const FONT = { font: f('font', oneOf(...FONTS)) };
const FORMAT = {
  ...FONT,
  fontSize: f('fontSize', (v) => v === 'auto' || number(1, 128)(v)), bold: f('bold', bool), italic: f('italic', bool), underline: f('underline', bool), strike: f('strike', bool),
  align: f('align', oneOf('left', 'center', 'right')), valign: f('valign', oneOf('top', 'middle', 'bottom')),
};
// Formatierung einzelner Wörter. Außen mit ausgeschriebenen Namen, innen kurz (public/js/text-runs.js).
const RUN_NAMES = { start: 's', end: 'e', bold: 'b', italic: 'i', underline: 'u', strike: 'x', color: 'c', highlight: 'h', link: 'l' };
const runOk = (r) => plain(r) && Number.isInteger(r.start) && Number.isInteger(r.end) && r.start >= 0 && r.end > r.start
  && Object.keys(r).length > 2 && Object.entries(r).every(([k, v]) => k === 'start' || k === 'end' || (Object.hasOwn(RUN_NAMES, k) && TextRuns.validValue(RUN_NAMES[k], v)));
const rename = (names) => (list) => list.map((r) => Object.fromEntries(Object.entries(r).filter(([k]) => names[k]).map(([k, v]) => [names[k], v])));
const RUNS = {
  textRuns: f('runs', (v) => Array.isArray(v) && v.length <= TextRuns.MAX_RUNS && v.every(runOk), {
    into: rename(RUN_NAMES), from: rename(Object.fromEntries(Object.entries(RUN_NAMES).map(([k, v]) => [v, k]))),
  }),
};
const TEXT = { text: f('text', text(50000), { keep: true }) };
const TITLE = { title: f('title', text(1000), { keep: true }) };
const LINE = { stroke: f('stroke', color), strokeWidth: f('strokeWidth', number(0, 100)), dash: f('dash', oneOf(true, false, 'dotted')) };

const TYPES = {
  sticky: {
    fields: { ...BOX, ...ROTATION, ...LINK, ...OPACITY, ...TEXT, ...RUNS, ...FORMAT, fill: f('fill', color), textColor: f('textColor', color), tags: f('tags', tags), stack: f('stack', oneOf(true)),
      backText: f('back', text(10000), { with: ['flipped', 'tapAll'] }), flipped: f('flipped', oneOf(true)) },
    defaults: { w: 200, h: 200, fill: '#fff9b1', text: '', fontSize: 'auto' },
  },
  text: {
    fields: { ...BOX, ...ROTATION, ...LINK, ...OPACITY, ...TEXT, ...RUNS, ...FORMAT, color: f('color', color), headingLevel: f('level', oneOf(1, 2, 3, 4, 5)) },
    defaults: { w: 260, h: 38, text: '', fontSize: 24, color: '#1a1a1a', align: 'left' },
  },
  shape: {
    fields: { ...BOX, ...ROTATION, ...LINK, ...OPACITY, ...TEXT, ...RUNS, ...FORMAT, ...LINE, cornerRadius: f('radius', number(...IMAGE_LIMITS.radius)), shape: f('shape', (v) => typeof v === 'string' && /^[a-zA-Z0-9_-]{1,40}$/.test(v), { keep: true }), fill: f('fill', color), textColor: f('textColor', color), tags: f('tags', tags) },
    defaults: { w: 200, h: 140, shape: 'rect', fill: '#ffffff', stroke: '#1a1a1a', strokeWidth: 2, text: '', fontSize: 18 },
  },
  frame: {
    fields: { ...BOX, ...LINK, ...TITLE, fill: f('fill', color), order: f('order', number(-1e6, 1e6), { keep: true }), status: f('stage', oneOf(...STATUS)) },
    defaults: { w: 1280, h: 720, title: '', fill: '#ffffff' },
    out: { concealed: 'concealed' },
  },
  card: {
    fields: {
      ...BOX, ...LINK, ...TITLE, ...FONT, description: f('description', text(50000)), color: f('color', color), status: f('status', text(100)), priority: f('priority', oneOf('critical', 'high', 'medium', 'low')),
      assignee: f('assignee', text(200)),
      coAssignees: f('coAssignees', (v) => Array.isArray(v) && v.length < MAX_ASSIGNEES && v.every((n) => text(200)(n) && n.trim()), { into: (v) => v.map((name) => ({ name })), from: (v) => v.map((p) => p.name) }),
      start: f('start', date), due: f('due', date), points: f('points', text(20)), tags: f('tags', tags), blockedBy: f('blockedBy', ids),
    },
    defaults: { w: 300, h: 140, title: '', description: '', color: '#4262ff' },
    out: { key: 'key' },
  },
  code: {
    fields: {
      ...BOX, ...LINK, ...TEXT, language: f('lang', oneOf('plain', 'js', 'python', 'java', 'csharp', 'go', 'php', 'sql', 'bash', 'json', 'yaml', 'html', 'css', 'dockerfile'), { keep: true }),
      theme: f('theme', oneOf('dark', 'light')), fontSize: f('fontSize', number(1, 128)),
    },
    defaults: { w: 520, h: 160, text: '', lang: 'plain', theme: 'dark', fontSize: 14 },
  },
  table: {
    fields: {
      ...BOX, cells: f('cells', cells, { once: true, need: true }), header: f('header', bool, { keep: true }), headerFill: f('headerFill', color), fill: f('fill', color), stroke: f('stroke', color),
      textColor: f('textColor', color), fontSize: f('fontSize', number(1, 128)),
    },
    defaults: { header: true, fontSize: 14 },
    out: { rows: 'rows', columns: 'cols' },
  },
  emoji: {
    fields: { ...BOX, ...ROTATION, ...LINK, ...OPACITY, char: f('char', (v) => text(16)(v) && !!v.trim(), { keep: true, need: true }),
      states: f('states', (v) => Array.isArray(v) && v.length >= 2 && v.length <= 6 && new Set(v).size === v.length && v.every((s) => text(16)(s) && !!s.trim())), tapByCommenters: f('tapAll', oneOf(true)) },
    defaults: { w: 64, h: 64 },
  },
  image: {
    fields: { ...BOX, ...ROTATION, ...LINK, ...OPACITY, src: f('src', imageData, { once: true, need: true, big: true }), name: f('name', text(200)), alt: f('alt', text(MAX_ALT)),
      borderColor: f('borderColor', color), borderWidth: f('borderWidth', number(...IMAGE_LIMITS.borderWidth)), borderOpacity: f('borderOpacity', number(...IMAGE_LIMITS.borderOpacity)),
      cornerRadius: f('radius', number(...IMAGE_LIMITS.radius)), mask: f('mask', oneOf('circle')) },
    defaults: { w: 320, h: 240 },
  },
  // Karte zu einer Webadresse. Die Felder von BOX gelten, „link“ (Link an einem Element) nicht: Die Adresse steht in url.
  link: {
    fields: {
      ...BOX, url: f('url', webUrl, { keep: true, need: true }), title: f('title', text(300)), description: f('description', text(600)), siteName: f('name', text(100)), embed: f('embed', oneOf(true)),
      src: f('src', previewData, { once: true, big: true }),
    },
    defaults: { w: 320, h: 130 },
  },
  connector: {
    fields: {
      ...LAYER, ...LINE, from: f('from', endIn, { keep: true, need: true, into: endIn, from: endOut }), to: f('to', endIn, { keep: true, need: true, into: endIn, from: endOut }),
      label: f('label', text(1000)), routing: f('routing', oneOf('straight', 'elbow', 'curve')),
      arrowStart: f('arrowStart', (v) => bool(v) || HEADS.includes(v)), arrowEnd: f('arrowEnd', (v) => bool(v) || HEADS.includes(v)),
    },
    defaults: { stroke: '#1a1a1a', strokeWidth: 2, routing: 'curve', arrowEnd: true, arrowStart: false, label: '' },
  },
  // Zustimmungsskala: Stimmen und Ergebnis gibt die Schnittstelle nicht aus
  scale: {
    fields: { ...BOX, title: f('title', text(300), { keep: true }), lowLabel: f('low', text(40)), highLabel: f('high', text(40)), min: f('min', oneOf(0, 1), { keep: true }), max: f('max', (v) => Number.isInteger(v) && v >= 3 && v <= 10, { keep: true }), color: f('color', color) },
    defaults: { w: 440, h: 170, title: '', low: '', high: '', min: 1, max: 5, color: '#4262ff' },
  },
  // Dokument: Der Inhalt geht als Markdown hinein (nur beim Anlegen) und hinaus (nur beim Einzelabruf)
  doc: {
    fields: { ...BOX, title: f('title', text(300), { keep: true }), markdown: f('body', text(DocFormat.MAX_TEXT), { once: true, into: docIn }) },
    defaults: { w: 320, h: 400, title: '' },
    out: { excerpt: 'excerpt', length: 'docLen' },
  },
  // Nur lesen, verschieben und löschen: Ihre Inhalte entstehen auf anderem Weg (Stift, Upload, Tabelle)
  pen: { fixed: true, fields: { ...PLACE, ...LAYER, ...ROTATION }, out: { width: 'w', height: 'h', stroke: 'stroke', strokeWidth: 'strokeWidth', opacity: 'opacity' }, big: { points: 'points' } },
  file: { fixed: true, fields: { ...BOX, alt: f('alt', text(MAX_ALT)) }, out: { name: 'name', mime: 'mime', size: 'size' } },
  synced: { fixed: true, fields: { ...BOX } }, // Synchronisierte Kopie: nur der Platzhalter, weder Verweis noch Inhalt
  chart: { fixed: true, fields: { ...BOX, ...TITLE }, out: { chartKind: 'chartKind', sourceId: 'sourceId' } },
};

const typeOf = (t) => (typeof t === 'string' && Object.hasOwn(TYPES, t) ? TYPES[t] : null);

/* ---------------- Ausgabe ---------------- */

// Der Aufrufer hat mit boards.canSeeElement geprüft, dass die Person dieses Element sehen darf. full: auch große Inhalte (Bilddaten, Linienpunkte)
// session: Kartenfelder und Ebenen des Boards. Was es dort nicht mehr gibt, geht nicht hinaus.
function toApi(el, { full = false, session = {} } = {}) {
  const t = typeOf(el.type) || { fields: BOX };
  const o = { id: el.id, type: el.type };
  for (const [name, d] of Object.entries(t.fields)) if (el[d.key] != null && (full || !d.big)) o[name] = d.from ? d.from(el[d.key]) : el[d.key];
  for (const [name, key] of Object.entries({ ...t.out, ...(full ? t.big : null) })) if (el[key] != null) o[name] = el[key];
  if (o.layerId && !(session.layers || []).some((l) => l.id === o.layerId)) delete o.layerId;
  const values = el.type === 'card' ? (session.cardFields || []).filter((x) => el[x.id] !== undefined).map((x) => [x.id, el[x.id]]) : [];
  if (values.length) o.fields = Object.fromEntries(values);
  // Dateien an der Karte, nur zum Lesen und ohne ihre Kennung
  const attached = cardFileKeys(el).map((k) => el[k]).sort((a, b) => a.at - b.at);
  if (attached.length) o.attachments = attached.map(({ name, mime, size: bytes }) => ({ name, mime, size: bytes }));
  if (el.type === 'doc' && full) {
    const { text: own, runs } = docBody.plain(el);
    o.markdown = DocFormat.toMarkdown(own, runs);
  }
  // Verbundene Zellen: Text in den verdeckten Zellen eines Bereichs ist auf dem Board nicht zu sehen
  const merged = el.type === 'table' ? TableOps.merges(el) : [];
  if (merged.length) o.mergedCells = merged.map(([r0, c0, r1, c1]) => ({ row: r0, column: c0, rows: r1 - r0 + 1, columns: c1 - c0 + 1 }));
  // Feldtyp je Spalte (public/js/table-fields.js), nur zum Lesen: In den Zellen steht immer der eingegebene Text
  if (el.type === 'table') ({ rows: o.rows, cols: o.columns } = TableOps.size(el));
  if (el.type === 'table' && Array.isArray(el.colDefs)) o.columnTypes = Array.from({ length: TableOps.size(el).cols }, (_, c) => el.colDefs[c]?.t || 'text');
  if (!el.anon && typeof el.author === 'string' && el.author) o.author = el.author;
  if (el.priv) o.private = true; // eigener, noch nicht aufgedeckter Beitrag
  if (el.modLock) o.moderationLocked = true;
  return o;
}

const iso = (ts) => {
  const d = new Date(Number(ts));
  return Number(ts) > 0 && !Number.isNaN(d.getTime()) ? d.toISOString() : null;
};

// anchorVisible: Das Element, an dem der Kommentar hängt, darf die Person sehen
function commentToApi(el, anchorVisible) {
  return {
    id: el.id, x: el.x ?? 0, y: el.y ?? 0, elementId: anchorVisible ? el.anchor.id : null, resolved: !!el.resolved,
    task: el.task ? { assignee: el.task.assignee || '', due: el.task.due || null } : null,
    messages: (el.thread || []).map((m) => ({ id: m.id || null, author: m.author || '', text: m.text || '', createdAt: iso(m.ts), imageCount: (m.images || []).length, voiceMessage: !!m.voice })),
  };
}

/* ---------------- Eingabe ---------------- */

const unknown = (name) => new HttpError(400, `Das Feld „${String(name).slice(0, 60)}“ ist unbekannt oder lässt sich nicht ändern.`, 'unknown_field');

// Werte eigener Kartenfelder: { Kennung des Feldes: Text oder Zahl, null entfernt }. Ob es das Feld gibt und der Wert passt, prüft assertConfig.
function cardValues(v) {
  if (!plain(v) || !Object.entries(v).every(([k, x]) => CARD_VALUE_RE.test(k) && (x === null || text(500)(x) || (typeof x === 'number' && Number.isFinite(x))))) throw invalid('fields');
  return Object.entries(v).map(([k, x]) => [k, x === null || x === '' ? null : String(x).trim()]);
}

// Ebene und Feldwerte gegen das Board prüfen. el: neues Element oder die gesetzten Felder einer Änderung
function assertConfig(session, el) {
  if (el.layer && !(session.layers || []).some((l) => l.id === el.layer)) throw invalid('layerId');
  for (const k of Object.keys(el)) {
    if (!CARD_VALUE_RE.test(k)) continue;
    const field = (session.cardFields || []).find((x) => x.id === k);
    if (!field || !boardConfig.validValue(field, el[k])) throw invalid('fields');
  }
}

function assertObject(body) {
  if (!plain(body)) throw new HttpError(400, 'Ungültiges JSON');
}

// Neues Element im internen Format, noch ohne Lage in der Ebenenfolge
function forCreate(body) {
  assertObject(body);
  const t = typeOf(body.type);
  if (!t || t.fixed) throw invalid('type');
  // Der Autorenname kommt vom Server: Ein vorhandenes Feld füllt applyOps mit dem Namen der Person
  const el = { id: elementId(), type: body.type, author: '', ...t.defaults };
  for (const [name, v] of Object.entries(body)) {
    if (name === 'type') continue;
    if (name === 'fields' && body.type === 'card') {
      for (const [k, x] of cardValues(v)) if (x !== null) el[k] = x;
      continue;
    }
    const d = Object.hasOwn(t.fields, name) ? t.fields[name] : null;
    if (!d) throw unknown(name);
    if (!d.ok(v)) throw invalid(name);
    el[d.key] = d.into ? d.into(v) : v;
  }
  for (const [name, d] of Object.entries(t.fields)) if ((d.need || d.key === 'x' || d.key === 'y') && !(name in body)) throw invalid(name);
  if (el.type === 'table') {
    el.rows = el.cells.length;
    el.cols = Math.max(...el.cells.map((r) => r.length));
    el.cells = el.cells.map((r) => Array.from({ length: el.cols }, (_, i) => r[i] ?? ''));
    el.w = el.w ?? Math.min(4000, el.cols * 160);
    el.h = el.h ?? Math.min(8000, el.rows * 50);
  }
  return el;
}

// Änderung als Feldänderungen (patch) und bei Tabellen einzelnen Zellen (tpatch): Was andere gleichzeitig ändern, bleibt erhalten
// basedOn: { text: '…' } nennt den Text, aus dem der neue entstand. Hat ihn inzwischen jemand geändert, bleibt auch das erhalten.
const MERGED = new Set(['text', 'title', 'description', 'label']);
function forPatch(el, given) {
  assertObject(given);
  const { basedOn = {}, ...body } = given;
  if (!plain(basedOn) || !Object.entries(basedOn).every(([k, v]) => MERGED.has(k) && typeof v === 'string' && typeof body[k] === 'string')) throw invalid('basedOn');
  const t = typeOf(el.type) || { fields: {} };
  const set = {}, unset = [], ops = [];
  if (!Object.keys(body).length) throw new HttpError(400, 'Die Anfrage enthält keine Änderung.', 'invalid_request');
  for (const [name, v] of Object.entries(body)) {
    if (name === 'cellUpdates' && el.type === 'table') {
      const { rows, cols } = TableOps.size(el);
      const fits = (c) => plain(c) && Object.keys(c).length === 3 && Number.isInteger(c.row) && c.row >= 0 && c.row < rows && Number.isInteger(c.column) && c.column >= 0 && c.column < cols && text(10000)(c.text);
      if (!Array.isArray(v) || !v.length || v.length > 1000 || !v.every(fits)) throw invalid(name);
      ops.push({ op: 'tpatch', id: el.id, cells: v.map((c) => [c.row, c.column, c.text]) });
      continue;
    }
    if (name === 'fields' && el.type === 'card') {
      for (const [k, x] of cardValues(v)) {
        if (x === null) unset.push(k);
        else set[k] = x;
      }
      continue;
    }
    const d = Object.hasOwn(t.fields, name) ? t.fields[name] : null;
    if (!d || d.once) throw unknown(name);
    if (Object.hasOwn(basedOn, name) && d.ok(v)) {
      const both = TextOps.merge3(basedOn[name], v, el[d.key] ?? '');
      if (!d.ok(both)) throw invalid(name);
      set[d.key] = d.into ? d.into(both) : both;
      continue;
    }
    if (v === null && !d.keep) unset.push(d.key, ...(d.with || []));
    else if (v === null || !d.ok(v)) throw invalid(name);
    else set[d.key] = d.into ? d.into(v) : v;
    // Die Zuständigkeit ist hier ein Name. Eine Kennung aus der Auswahl im Browser zeigte sonst weiter auf die bisherige Person.
    if (d.key === 'assignee') unset.push('assigneeId');
    // Ein Element trägt eine Adresse oder einen Verweis auf ein anderes Element. Neben dem Verweis bliebe die neue Adresse im Browser unsichtbar.
    if (d.key === 'link' && v !== null) unset.push('linkTo');
  }
  // Mitgeschickte Bereiche zählen im gesendeten Text, gespeichert wird der zusammengeführte
  if ('text' in basedOn && set.runs) set.runs = TextRuns.map(set.runs, TextOps.diff(body.text, set.text), body.text);
  // Neuer Text ohne Bereiche: Die bisherigen wandern mit, an jeder geänderten Stelle einzeln. Das ist aufwendig und steht darum nur hier, wo zu jeder
  // Anfrage ein Element gehört, nicht im Weg für ganze Pakete.
  if (typeof set.text === 'string' && !('textRuns' in body) && el.runs?.length && set.text !== el.text) {
    const old = String(el.text ?? ''), steps = TextOps.changes(old, set.text);
    const runs = TextRuns.map(TextRuns.clean(el.runs, old.length), steps.length > 60 ? TextOps.diff(old, set.text) : steps, old);
    if (runs.length) set.runs = runs;
    else unset.push('runs');
  }
  // Ein Klebepunkt, der verschoben wird, haftet nicht mehr am bisherigen Element
  if (el.glue && el.anchor && ('x' in set || 'y' in set)) unset.push('anchor');
  if (Object.keys(set).length || unset.length) ops.unshift({ op: 'patch', id: el.id, set, unset });
  return ops;
}

// Eigene Sperre am Element: wie im Browser erst entsperren, dann ändern. „text“ lässt Texte frei, außer bei Karten.
const TEXT_NAMES = new Set(['text', 'title', 'label', 'cellUpdates', 'basedOn']);
function lockedAgainst(el, body) {
  if (!el.locked) return false;
  const names = Object.keys(body);
  if (body.locked === false || names.every((n) => n === 'locked')) return false;
  return !(el.locked === 'text' && el.type !== 'card' && names.every((n) => TEXT_NAMES.has(n)));
}

module.exports = { TYPES: Object.keys(TYPES), toApi, commentToApi, forCreate, forPatch, lockedAgainst, assertConfig, assertObject, invalid, unknown };
