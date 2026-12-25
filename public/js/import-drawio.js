// Import von draw.io-Dateien (.drawio, .xml): Formen, Text, Verbindungen und Seiten werden zu normalen Board-Elementen
import { T } from './i18n.js';
import { uid } from './util.js';
import { inflateRaw } from './zip.js';
import { normAngle } from './render.js';
import { orient } from './shape-catalog.js';

const SHAPES = {
  rhombus: 'diamond', ellipse: 'ellipse', triangle: 'triangle', hexagon: 'hexagon', parallelogram: 'parallelogram', trapezoid: 'trapezoid',
  cylinder: 'cylinder', cylinder3: 'cylinder', cloud: 'cloud', document: 'document', process: 'subprocess', note: 'note', step: 'chevron', actor: 'actor',
  umlActor: 'actor', umlLifeline: 'lifeline', umlFrame: 'fragment', umlState: 'roundrect', card: 'punchcard', tape: 'punchtape', folder: 'package', module: 'component', component: 'component', cube: 'umlnode',
  callout: 'callout', singleArrow: 'arrow', doubleArrow: 'doublearrow', curlyBracket: 'braceleft', offPageConnector: 'offpage', internalStorage: 'internalstorage', dataStorage: 'storeddata',
  delay: 'delay', display: 'display', manualInput: 'manualinput', or: 'fcor', sumEllipse: 'fcsum', sortShape: 'fcsort', collate: 'collate', loopLimit: 'fcloop', datastore: 'datastore', flexArrow: 'arrow',
  'mxgraph.flowchart.decision': 'diamond', 'mxgraph.flowchart.terminator': 'pill', 'mxgraph.flowchart.process': 'rect', 'mxgraph.flowchart.predefined_process': 'subprocess',
  'mxgraph.flowchart.document': 'document', 'mxgraph.flowchart.multi-document': 'multidoc', 'mxgraph.flowchart.manual_input': 'manualinput', 'mxgraph.flowchart.manual_operation': 'manualop',
  'mxgraph.flowchart.data': 'parallelogram', 'mxgraph.flowchart.database': 'cylinder', 'mxgraph.flowchart.direct_data': 'directstorage', 'mxgraph.flowchart.internal_storage': 'internalstorage',
  'mxgraph.flowchart.delay': 'delay', 'mxgraph.flowchart.display': 'display', 'mxgraph.flowchart.preparation': 'preparation', 'mxgraph.flowchart.on-page_reference': 'fcconnector',
  'mxgraph.flowchart.off-page_reference': 'offpage', 'mxgraph.flowchart.or': 'fcor', 'mxgraph.flowchart.summing_function': 'fcsum', 'mxgraph.flowchart.sort': 'fcsort',
  'mxgraph.flowchart.merge_or_storage': 'fcmerge', 'mxgraph.flowchart.extract_or_measurement': 'fcextract', 'mxgraph.flowchart.collate': 'collate', 'mxgraph.flowchart.loop_limit': 'fcloop',
  'mxgraph.flowchart.stored_data': 'storeddata', 'mxgraph.flowchart.annotation_1': 'annotleft', 'mxgraph.flowchart.annotation_2': 'annotright', 'mxgraph.flowchart.sequential_data': 'seqaccess',
  'mxgraph.flowchart.paper_tape': 'punchtape', 'mxgraph.flowchart.start_1': 'ellipse', 'mxgraph.flowchart.start_2': 'pill',
};
const PAGE_GAP = 200;
const TURNED = T('Gespiegelte oder gedrehte Inhalte (Ausrichtung vereinfacht)');
const DIRECTION = { south: 90, west: 180, north: -90 };
const ODD_COLORS = T('Farben in einer anderen Schreibweise (durch die übliche ersetzt)');

function parseStyle(s) {
  const out = {};
  // Eingebettete Bilder enthalten selbst ein „;“, das sonst den Stil zerteilt
  s = String(s || '').replace(/image=data:image\/(png|jpe?g|gif|webp)(?:;base64)?,([A-Za-z0-9+/=]+)/, (m, type, data) => {
    out.imageData = `data:image/${type};base64,${data}`;
    return '';
  });
  for (const part of String(s || '').split(';')) {
    if (!part) continue;
    const i = part.indexOf('=');
    if (i < 0) out[part] = '1';
    else out[part.slice(0, i)] = part.slice(i + 1);
  }
  return out;
}

// Neuere Dateien nennen je eine Farbe für helles und dunkles Design: Es gilt die helle
const color = (v) => /^(?:light-dark\(\s*)?(#[0-9a-f]{3,8})(?![\w])/i.exec(v || '')?.[1];
const oddColor = (v) => !!v && !color(v) && !['none', 'default', 'inherit'].includes(v);

// Beschriftungen sind oft HTML: nur der Text interessiert, niemals das Markup. Jeder Block beginnt und endet mit einer neuen Zeile, auch wenn davor
// loser Text steht; ein <br> am Ende eines Blocks zählt nicht extra.
// Ein „>“ in einem Attributwert beendet das Tag nicht.
const BLOCK = /<\/?(?:div|p|ul|ol|li|h[1-6]|blockquote|pre|table|tr|td|th|hr)\b(?:"[^"<]*"|'[^'<]*'|[^<>"'])*>/gi;
const EDGE = '\u0001';
function plain(value) {
  const s = String(value || '');
  if (!/[<&]/.test(s)) return s;
  const doc = new DOMParser().parseFromString(s.replaceAll(EDGE, '').replace(BLOCK, EDGE).replace(/\u0001(?:\s*\u0001)+/g, EDGE).replace(/<br\s*\/?>/gi, '\n').replace(/\n?\u0001/g, '\n'), 'text/html');
  return (doc.body.textContent || '').replace(/\n{3,}/g, '\n\n').trim();
}

async function decodeDiagram(node) {
  const direct = node.querySelector('mxGraphModel');
  if (direct) return direct;
  const text = node.textContent.trim();
  if (!text) return null;
  const bytes = Uint8Array.from(atob(text), (c) => c.charCodeAt(0));
  const xml = decodeURIComponent(new TextDecoder().decode(await inflateRaw(bytes)));
  return new DOMParser().parseFromString(xml, 'application/xml').documentElement;
}

function geometry(cell) {
  const g = cell.querySelector(':scope > mxGeometry');
  if (!g) return { x: 0, y: 0, w: 0, h: 0, points: [] };
  const n = (k) => Number(g.getAttribute(k)) || 0;
  const pt = (as) => {
    const p = g.querySelector(`:scope > mxPoint[as="${as}"]`);
    return p ? { x: Number(p.getAttribute('x')) || 0, y: Number(p.getAttribute('y')) || 0 } : null;
  };
  const arr = g.querySelector(':scope > Array[as="points"]');
  const points = arr ? [...arr.querySelectorAll('mxPoint')].map((p) => ({ x: Number(p.getAttribute('x')) || 0, y: Number(p.getAttribute('y')) || 0 })) : [];
  return { x: n('x'), y: n('y'), w: n('width'), h: n('height'), points, source: pt('sourcePoint'), target: pt('targetPoint'), relative: g.getAttribute('relative') === '1', offset: pt('offset') };
}

// Lage im Elternteil. Relative Angaben sind Anteile seiner Größe, dazu kommt ein Versatz in Punkten.
function placeIn(cell, parent) {
  const g = geometry(cell);
  if (!g.relative || parent?.getAttribute('vertex') !== '1') return g;
  const p = geometry(parent);
  return { x: g.x * p.w + (g.offset?.x || 0), y: g.y * p.h + (g.offset?.y || 0) };
}

function vertex(st, value, g, note) {
  // draw.io dreht wie vibeboard im Uhrzeigersinn um die Mitte (Stil „rotation“); Rahmen (swimlane) bleiben gerade
  const turn = !st.swimlane && normAngle(st.rotation);
  const base = { x: g.x, y: g.y, w: Math.max(10, g.w), h: Math.max(10, g.h), ...(turn ? { rotation: turn } : {}) };
  const text = plain(value);
  const fs = Number(st.fontSize) || 14;
  if (st.text) return { ...base, type: 'text', text, fontSize: fs, color: color(st.fontColor), align: st.align || 'left' };
  if (st.swimlane) return { ...base, type: 'frame', title: text };
  const [flipH, flipV] = [st.flipH === '1', st.flipV === '1'];
  if (st.imageData) {
    if (flipH || flipV) note(TURNED);
    return { ...base, type: 'image', src: st.imageData };
  }
  if (st.image) note(T('Bilder, die nur als Adresse oder als SVG in der Datei stehen (als leere Fläche übernommen)'));
  const key = st.shape || Object.keys(st).find((k) => SHAPES[k]);
  // direction dreht nur den Umriss, der Text bleibt stehen. Dreiecke zeigen in draw.io von sich aus nach rechts.
  const inner = (DIRECTION[st.direction] || 0) + (key === 'triangle' ? 90 : 0), upright = DIRECTION[st.direction] % 180;
  const { shape, rotation, ok } = orient(SHAPES[key] || (st.rounded === '1' ? 'roundrect' : 'rect'), turn || 0, { inner, flipH: upright ? flipV : flipH, flipV: upright ? flipH : flipV, text: text.trim() ? turn || 0 : null });
  if (!ok) note(TURNED);
  // Um eine Vierteldrehung gedreht füllt die Form denselben Kasten mit vertauschten Seiten
  const across = Math.abs(normAngle(rotation - (turn || 0))) === 90;
  const box = across ? { x: base.x + (base.w - base.h) / 2, y: base.y + (base.h - base.w) / 2, w: base.h, h: base.w } : base;
  return {
    x: box.x, y: box.y, w: box.w, h: box.h, ...(normAngle(rotation) ? { rotation: normAngle(rotation) } : {}), type: 'shape', shape, text, fontSize: fs, strokeWidth: Number(st.strokeWidth) || 2,
    fill: st.fillColor === 'none' ? 'transparent' : color(st.fillColor) || '#ffffff', stroke: st.strokeColor === 'none' ? 'transparent' : color(st.strokeColor) || '#1a1a1a',
    textColor: color(st.fontColor), bold: (Number(st.fontStyle) & 1) === 1 || undefined,
  };
}

// Mit Zusatzdaten steckt die Zelle in <object> oder <UserObject>: Kennung und Beschriftung stehen dann dort
const wrapper = (c) => (['object', 'UserObject'].includes(c.parentNode.nodeName) ? c.parentNode : null);
const cellId = (c) => c.getAttribute('id') || wrapper(c)?.getAttribute('id');
const cellValue = (c) => c.getAttribute('value') ?? wrapper(c)?.getAttribute('label') ?? '';

/** Lage auf der Seite: cells ist eine Map Kennung → Zelle, die Antwort eine Funktion Kennung → { x, y } */
export function originsOf(cells, place = placeIn) {
  const known = new Map();
  return (id) => {
    const chain = new Set();
    let at = id;
    // Verweisen beschädigte Dateien im Kreis aufeinander, endet die Kette beim ersten Element, das schon dabei ist
    while (!known.has(at) && !chain.has(at) && cells.get(at)?.getAttribute('vertex') === '1') {
      chain.add(at);
      at = cells.get(at).getAttribute('parent');
    }
    let p = known.get(at) || { x: 0, y: 0 };
    for (const k of [...chain].reverse()) {
      const g = place(cells.get(k), cells.get(cells.get(k).getAttribute('parent')));
      p = { x: p.x + g.x, y: p.y + g.y };
      known.set(k, p);
    }
    return p;
  };
}

// Ausgeblendet ist, was selbst oder in einer ausgeblendeten Ebene oder Gruppe liegt
function hiddenIn(cells) {
  const known = new Map();
  return (cell) => {
    const chain = new Set();
    let at = cell;
    while (at && !known.has(at) && !chain.has(at) && at.getAttribute('visible') !== '0') {
      chain.add(at);
      at = cells.get(at.getAttribute('parent'));
    }
    const off = !!at && !chain.has(at) && (known.get(at) ?? true);
    for (const c of chain) known.set(c, off);
    return off;
  };
}

async function readPage(model, note) {
  const every = [...model.querySelectorAll('mxCell')];
  const info = new Map(every.map((c) => [cellId(c), c]));
  // Linien an einer ausgeblendeten Form zeigt auch draw.io nicht
  const hidden = hiddenIn(info), gone = (c) => hidden(c) || ['source', 'target'].some((k) => info.has(c.getAttribute(k)) && hidden(info.get(c.getAttribute(k))));
  const cells = every.filter((c) => !gone(c));
  const missing = every.filter((c) => (c.getAttribute('vertex') === '1' && !['group', 'edgeLabel'].some((k) => parseStyle(c.getAttribute('style'))[k])) || c.getAttribute('edge') === '1').filter(gone).length;
  if (missing) note(T('Formen auf ausgeblendeten Ebenen'), missing);
  const out = [];
  const ids = new Map();
  // Kinder geben ihre Position relativ zum Eltern-Element an
  const origin = originsOf(info);
  const vertices = cells.filter((c) => c.getAttribute('vertex') === '1');
  const labels = new Map();
  for (const c of vertices) {
    const st = parseStyle(c.getAttribute('style'));
    if (st.edgeLabel) {
      const text = plain(cellValue(c)), line = c.getAttribute('parent');
      if (text) labels.set(line, [...(labels.get(line) || []), text]);
      continue;
    }
    if (st.group) { // Gruppen sind nur Klammern um ihre Kinder
      if (plain(cellValue(c)).trim()) note(T('Beschriftungen von Gruppen'));
      continue;
    }
    if (['fillColor', 'strokeColor', 'fontColor'].some((k) => oddColor(st[k]))) note(ODD_COLORS);
    const pos = origin(cellId(c));
    const el = vertex(st, cellValue(c), { ...geometry(c), x: pos.x, y: pos.y }, note);
    el.id = uid();
    ids.set(cellId(c), el.id);
    out.push(el);
  }
  for (const c of cells.filter((x) => x.getAttribute('edge') === '1')) {
    const st = parseStyle(c.getAttribute('style'));
    // Knicke und lose Enden stehen in der Datei wie Formen relativ zum Elternteil
    const g = geometry(c), base = origin(c.getAttribute('parent'));
    const at = (p) => ({ x: p.x + base.x, y: p.y + base.y });
    const texts = [plain(cellValue(c)), ...(labels.get(cellId(c)) || [])].filter(Boolean);
    if (texts.length > 1) note(T('Weitere Beschriftungen derselben Linie'), texts.length - 1);
    if (oddColor(st.strokeColor)) note(ODD_COLORS);
    const end = (attr, p) => {
      const id = ids.get(c.getAttribute(attr));
      if (id) return { id };
      return p ? at(p) : { x: 0, y: 0 };
    };
    out.push({
      id: uid(), type: 'connector', from: end('source', g.source), to: end('target', g.target),
      routing: st.edgeStyle ? (st.curved === '1' ? 'curve' : 'elbow') : 'straight',
      waypoints: g.points.map(at),
      stroke: color(st.strokeColor) || '#1a1a1a', strokeWidth: Number(st.strokeWidth) || 2,
      arrowEnd: st.endArrow === 'none' ? false : true, arrowStart: st.startArrow && st.startArrow !== 'none' ? true : undefined,
      dash: st.dashed === '1' ? 'dashed' : undefined,
      label: texts[0],
    });
  }
  return out;
}

/** note(text, Anzahl): wird für alles aufgerufen, was fehlt oder vereinfacht ist */
export async function parseDrawio(text, note = () => {}) {
  const doc = new DOMParser().parseFromString(text, 'application/xml');
  if (doc.querySelector('parsererror')) throw new Error('xml');
  const root = doc.documentElement;
  const models = root.nodeName === 'mxGraphModel' ? [root] : await Promise.all([...doc.querySelectorAll('diagram')].map(decodeDiagram));
  if (!models.length) throw new Error('xml');
  const out = [];
  let x = 0;
  for (const m of models.filter(Boolean)) {
    const page = await readPage(m, note);
    let left = 0, right = -Infinity;
    for (const e of page) {
      if (e.type === 'connector') continue;
      left = Math.min(left, e.x);
      right = Math.max(right, e.x + e.w);
    }
    // Die erste Seite behält ihre Lage. Reicht eine weitere links über ihren Nullpunkt, rückt sie um so viel weiter.
    const dx = out.length ? x - left : 0;
    const moved = (p) => (Number.isFinite(p.x) ? { ...p, x: p.x + dx } : p);
    out.push(...page.map((e) => (e.type === 'connector' ? { ...e, from: moved(e.from), to: moved(e.to), waypoints: e.waypoints.map(moved) } : moved(e))));
    if (right > -Infinity) x = right + dx + PAGE_GAP;
  }
  return out.map((e, i) => ({ ...e, z: i + 1 }));
}
