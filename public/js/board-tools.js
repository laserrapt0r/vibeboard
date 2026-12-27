// Werkzeuge am ausgewählten Element: automatisch anordnen, Swimlanes, Diagramme aus Tabellen, Bilder zuschneiden, Skizzen zu Formen
import { T } from './i18n.js';
import { h, toast, modal, listFits, rectContains, unionRect } from './util.js';
import { app, getEl, act, updateEl, setEl, deleteEls, addElements, makeElement, bounds, selectedEls, frameChildren, setSelection, isFolded, isLocked, foldedBelow, translated, mindState, mindArrange } from './core.js';
import { menu } from './menu.js';
import { buildCtx } from './ui.js';
import { nested, lanes } from './layout.js';
import { cutOut, cropped, trimImage, canRedraw } from './images.js';

/* ---------------- Automatisch anordnen ---------------- */

// Knoten in eingeklappten Ästen ordnen sich nicht mit ein: Sie wandern mit ihrem eingeklappten Knoten
// und Klebepunkte mit dem Element, auf dem sie sitzen
const isNode = (e) => !(e.glue && getEl(e.anchor?.id)) && !['connector', 'frame', 'comment', 'pen'].includes(e.type) && !e.hidden && !isFolded(e.id);
const connectors = () => [...app.els.values()].filter((e) => e.type === 'connector' && e.from.id && e.to.id);

const mayHold = (e) => e.type === 'shape' && !e.groupId && !e.rotation && !isLocked(e);

// Alles, was über Verbindungen und Gruppen mit den Startelementen zusammenhängt, samt der Rahmen, die nur davon etwas enthalten.
// Der Inhalt eines Rahmens gehört immer dazu, sonst wanderte der Rahmen ohne ihn. only: allein diesen Inhalt ergänzen
function component(seed, only = false) {
  const seen = new Set(seed);
  const queue = [...seed];
  const links = new Map(), groups = new Map(), nodes = [...app.els.values()].filter(isNode);
  const hulls = new Map(nodes.map((e) => [e.id, bounds(e)]));
  const heldBy = (f) => nodes.filter((e) => e !== f && rectContains(hulls.get(f.id), hulls.get(e.id)));
  const link = (map, k, v) => (map.has(k) ? map.get(k).push(v) : map.set(k, [v]));
  for (const c of connectors()) {
    link(links, c.from.id, c.to.id);
    link(links, c.to.id, c.from.id);
  }
  for (const e of nodes) if (e.groupId) link(groups, e.groupId, e.id);
  while (queue.length) {
    const id = queue.pop(), at = getEl(id);
    const near = only ? [] : [...(links.get(id) || []), ...(groups.get(at?.groupId) || [])];
    for (const other of [...near, ...(at && hulls.has(id) && mayHold(at) ? heldBy(at).map((e) => e.id) : [])]) {
      const el = getEl(other);
      if (!el || !isNode(el) || seen.has(other)) continue;
      seen.add(other);
      queue.push(other);
    }
  }
  if (!only) for (const f of nodes.filter((e) => mayHold(e) && !seen.has(e.id)).sort((p, q) => p.w * p.h - q.w * q.h)) {
    const held = heldBy(f);
    if (held.length && held.every((e) => seen.has(e.id))) seen.add(f.id);
  }
  return [...seen].map(getEl).filter((e) => e && isNode(e));
}

// Was sich nur gemeinsam bewegt: eine Gruppe mit allem, was dazugehört, sonst das einzelne Element. apart: Diese Gruppe zählt nicht als Einheit.
// Jedes Element gehört zu genau einer Einheit: Liegt es im Frame einer Gruppe, zieht es mit ihr um und nicht noch einmal für sich.
function unitsOf(list, apart = null) {
  const units = new Map(), taken = new Set();
  const groupOf = (e) => (e.groupId && e.groupId !== apart ? e.groupId : null);
  const framed = new Set([...app.els.values()].filter((e) => e.type === 'frame' && groupOf(e)).map((e) => e.groupId));
  const rank = (e) => (framed.has(groupOf(e)) ? 0 : groupOf(e) ? 1 : 2);
  for (const e of [...list].sort((a, b) => rank(a) - rank(b))) {
    const id = groupOf(e) || e.id;
    if (units.has(id) || taken.has(e.id)) continue;
    const own = groupOf(e) ? [...app.els.values()].filter((x) => x.groupId === id && !['connector', 'comment'].includes(x.type) && !x.hidden) : [e];
    const els = [...new Set(own.flatMap((x) => (x.type === 'frame' ? [x, ...frameChildren(x).filter((c) => c.type !== 'connector')] : [x])).map((x) => x.id))].filter((x) => !taken.has(x));
    els.forEach((x) => taken.add(x));
    units.set(id, { id, els, ...unionRect(own.map(bounds)), frame: mayHold(e) });
  }
  // In der Reihenfolge der Liste, sie entscheidet bei Gleichstand
  return [...new Set(list.map((e) => units.get(groupOf(e) || e.id)).filter(Boolean))];
}

// Verbindungen zwischen den Einheiten, id: die Linie selbst
function edgesOf(units) {
  const unit = new Map(units.flatMap((u) => u.els.map((id) => [id, u.id])));
  return connectors().map((c) => ({ from: unit.get(c.from.id), to: unit.get(c.to.id), id: c.id })).filter((e) => e.from && e.to && e.from !== e.to);
}

function place(positions, units, edges) {
  for (const u of units) {
    const p = positions.get(u.id);
    if (!p || u.els.some((id) => isLocked(getEl(id)))) continue;
    // Die Lage gilt für die Hülle (gedrehte Elemente sind dort breiter als ihr eigenes Maß)
    const dx = Math.round(p.x - u.x), dy = Math.round(p.y - u.y);
    if (p.w && (Math.round(p.w) !== Math.round(u.w) || Math.round(p.h) !== Math.round(u.h))) updateEl(u.id, { w: Math.round(p.w), h: Math.round(p.h) });
    if (!dx && !dy) continue;
    const own = new Set(u.els);
    for (const id of u.els) {
      setEl(translated(getEl(id), dx, dy));
      for (const k of foldedBelow(id)) {
        const kid = getEl(k);
        if (kid && !own.has(k) && !isLocked(kid)) setEl(translated(kid, dx, dy));
      }
    }
    // Linien innerhalb der Einheit behalten ihren Verlauf
    for (const c of app.els.values()) {
      if (c.type !== 'connector' || isLocked(c) || ![c.from, c.to].every((e) => (e.id ? own.has(e.id) : c.groupId === u.id))) continue;
      if (!c.from.id || !c.to.id || c.waypoints?.length) setEl(translated(c, dx, dy));
    }
  }
  // Von Hand gesetzte Zwischenpunkte passen nach dem Umordnen nicht mehr
  for (const e of edges) if (getEl(e.id)?.waypoints?.length) updateEl(e.id, { waypoints: undefined });
}

function arrange(list, mode) {
  const units = unitsOf(list);
  const edges = edgesOf(units);
  if (units.length < 2) return toast(T('Für das Anordnen braucht es mindestens zwei Elemente.'));
  const chosen = new Set(selectedEls().map((e) => e.groupId || e.id));
  const result = nested(units, edges, mode, (id) => chosen.has(id));
  if (!result) return toast(T('Für eine Mindmap müssen die Elemente verbunden sein.'));
  act(() => place(result, units, edges));
  setSelection([...new Set([...list.map((e) => e.id), ...units.flatMap((u) => u.els)])]);
}

function arrangeMenu(anchor, sel) {
  const start = sel.filter(isNode);
  const list = component(start.map((e) => e.id), start.length > 1);
  menu(anchor, [
    { header: T('Automatisch anordnen') },
    { label: T('Von links nach rechts'), onClick: () => arrange(list, 'LR') },
    { label: T('Von oben nach unten'), onClick: () => arrange(list, 'TB') },
    { label: T('Als Mindmap'), onClick: () => arrange(list, 'tree') },
  ]);
}

// Richtung und Automatik gelten für die ganze Mindmap, egal welcher Knoten gewählt ist
function mindMenu(anchor, node) {
  const s = mindState(getEl(node.id));
  if (!s) return;
  const dirs = [['both', T('Nach beiden Seiten')], ['right', T('Nach rechts')], ['down', T('Nach unten')]];
  menu(anchor, [
    { header: T('Mindmap anordnen') },
    ...dirs.map(([dir, label]) => ({ label, checked: s.dir === dir, onClick: () => mindArrange(s.id, { dir }) })),
    '-',
    { label: T('Immer automatisch anordnen'), checked: s.auto, onClick: () => mindArrange(s.id, { auto: !s.auto }) },
  ]);
}

/* ---------------- Swimlanes ---------------- */

function editLanes(frame) {
  const text = h('textarea', { rows: 5 }, (frame.lanes || []).map((l) => l.title).join('\n'));
  const form = h('form', { class: 'form', onsubmit: (e) => {
    e.preventDefault();
    const titles = text.value.split('\n').map((s) => s.trim()).filter(Boolean);
    if (!listFits(titles, 12, 80)) return;
    act(() => updateEl(frame.id, { lanes: titles.length ? titles.map((title) => ({ title })) : undefined }));
    m.close();
    buildCtx();
  } },
  h('label', {}, T('Bahnen (eine je Zeile, z. B. Rolle oder Abteilung)'), text),
  h('p', { class: 'muted small' }, T('Leer lassen entfernt die Bahnen.')),
  h('div', { class: 'form-actions' }, h('button', { type: 'button', class: 'btn', onclick: () => m.close() }, T('Abbrechen')), h('button', { type: 'submit', class: 'btn primary' }, T('Übernehmen'))));
  const m = modal(T('Swimlanes'), form);
}

const LANE_HEAD = 44;
const LANE_PAD = 30;

// Spalten nach Abfolge der Verbindungen, die Bahn jedes Elements bleibt. Der Frame wächst bei Bedarf mit.
function arrangeLanes(frame) {
  const nodes = unitsOf(frameChildren(frame).filter(isNode), frame.groupId);
  if (nodes.length < 2) return toast(T('Für das Anordnen braucht es mindestens zwei Elemente.'));
  const n = frame.lanes.length;
  const laneOf = (el) => Math.max(0, Math.min(n - 1, Math.floor(((el.y + el.h / 2 - frame.y) / frame.h) * n)));
  const edges = edgesOf(nodes);
  const g = lanes(nodes, edges, laneOf, n);
  const laneH = Math.max((frame.h / n), ...g.laneH.map((v) => v + LANE_PAD * 2));
  const width = LANE_HEAD + LANE_PAD * 2 + g.colW.reduce((s, v) => s + v, 0) + g.GAP_LAYER * (g.colCount - 1);
  const positions = new Map();
  let cx = frame.x + LANE_HEAD + LANE_PAD;
  for (let c = 0; c < g.colCount; c++) {
    for (let l = 0; l < n; l++) {
      const list = g.cells.get(`${c}:${l}`) || [];
      const total = list.reduce((s, e) => s + e.h, 0) + g.GAP_NODE * Math.max(0, list.length - 1);
      let y = frame.y + laneH * l + (laneH - total) / 2;
      for (const e of list) {
        positions.set(e.id, { x: cx + (g.colW[c] - e.w) / 2, y });
        y += e.h + g.GAP_NODE;
      }
    }
    cx += g.colW[c] + g.GAP_LAYER;
  }
  act(() => {
    updateEl(frame.id, { w: Math.max(frame.w, width), h: laneH * n });
    place(positions, nodes, edges);
  });
}

/* ---------------- Diagramme aus Tabellen ---------------- */

function addChart(table, chartKind) {
  const b = bounds(latest(table));
  const el = { ...makeElement('chart', 0, 0, { sourceId: table.id, chartKind, title: '' }), x: b.x + b.w + 40, y: b.y, w: 520, h: 340 };
  addElements([el]);
}

const KINDS = () => [['bar', T('Balkendiagramm')], ['line', T('Liniendiagramm')], ['pie', T('Tortendiagramm')]];

const latest = (el) => getEl(el.id) || el;

function chartMenu(anchor, pick, current) {
  menu(anchor, [{ header: T('Diagramm') }, ...KINDS().map(([k, label]) => ({ label, checked: current ? current === k : undefined, onClick: () => pick(k) }))]);
}

function chartTitle(el) {
  const input = h('input', { type: 'text', value: el.title || '', maxlength: 120 });
  const form = h('form', { class: 'form', onsubmit: (e) => {
    e.preventDefault();
    act(() => updateEl(el.id, { title: input.value.trim() }));
    m.close();
  } }, h('label', {}, T('Titel'), input), h('div', { class: 'form-actions' }, h('button', { type: 'submit', class: 'btn primary' }, T('Übernehmen'))));
  const m = modal(T('Diagramm'), form);
}

/* ---------------- Bilder zuschneiden ---------------- */

function cropImage(el) {
  const c = el.crop || { x: 0, y: 0, w: 1, h: 1 };
  let box = { l: c.x, t: c.y, r: c.x + c.w, b: c.y + c.h };
  const fields = {};
  const area = h('div', { class: 'crop-box' });
  const img = h('img', { src: el.src, alt: '', draggable: 'false' });
  const stage = h('div', { class: 'crop-stage' }, img, area);
  const paint = () => {
    Object.assign(area.style, { left: box.l * 100 + '%', top: box.t * 100 + '%', width: (box.r - box.l) * 100 + '%', height: (box.b - box.t) * 100 + '%' });
    for (const k of Object.keys(fields)) fields[k].value = Math.round((k === 'l' || k === 't' ? box[k] : 1 - box[k]) * 100);
  };
  const MIN = 0.02;
  const set = (k, v) => {
    if (k === 'l') box.l = Math.max(0, Math.min(box.r - MIN, v));
    if (k === 't') box.t = Math.max(0, Math.min(box.b - MIN, v));
    if (k === 'r') box.r = Math.min(1, Math.max(box.l + MIN, v));
    if (k === 'b') box.b = Math.min(1, Math.max(box.t + MIN, v));
    paint();
  };
  for (const [cls, keys] of [['tl', 'lt'], ['tr', 'rt'], ['bl', 'lb'], ['br', 'rb']]) {
    const grip = h('span', { class: 'crop-grip ' + cls });
    grip.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      grip.setPointerCapture(e.pointerId);
      const move = (ev) => {
        const r = stage.getBoundingClientRect();
        set(keys[0], (ev.clientX - r.left) / r.width);
        set(keys[1], (ev.clientY - r.top) / r.height);
      };
      grip.addEventListener('pointermove', move);
      grip.addEventListener('pointerup', () => grip.removeEventListener('pointermove', move), { once: true });
    });
    area.append(grip);
  }
  // Zahlenfelder: dieselbe Funktion ohne Maus
  const percent = (k, label) => {
    const input = h('input', { type: 'number', min: 0, max: 98, step: 1 });
    input.addEventListener('input', () => set(k, k === 'l' || k === 't' ? input.value / 100 : 1 - input.value / 100));
    fields[k] = input;
    return h('label', {}, label, input);
  };
  const redrawable = canRedraw(el);
  const forGood = h('input', { type: 'checkbox', disabled: !redrawable });
  const form = h('form', { class: 'form', onsubmit: (e) => {
    e.preventDefault();
    const next = { x: box.l, y: box.t, w: box.r - box.l, h: box.b - box.t };
    // Der aktuelle Stand zählt: Während der Dialog offen war, kann das Bild verschoben worden sein
    const cur = getEl(el.id);
    if (!cur) return m.close();
    m.close();
    if (forGood.checked) return void trimImage(cur.id, next);
    act(() => updateEl(cur.id, cropped(cur, next, img.naturalWidth || cur.w, img.naturalHeight || cur.h)));
    buildCtx();
  } }, stage,
  h('div', { class: 'form-row' }, percent('l', T('Links (%)')), percent('r', T('Rechts (%)')), percent('t', T('Oben (%)')), percent('b', T('Unten (%)'))),
  h('label', { class: 'check' }, forGood, T('Rest des Bildes entfernen')),
  h('p', { class: 'muted small' }, redrawable
    ? T('Ohne diesen Haken wird der Rest nur ausgeblendet und steckt weiter im Bild: für alle auf dem Board, in Einbettungen und in der API. Rückgängig und frühere Versionen enthalten das ganze Bild auch nach dem Entfernen.')
    : T('Bei GIF und SVG wird der Rest nur ausgeblendet, auch in der Kopie. Das ganze Bild steckt weiter darin: für alle auf dem Board, in Einbettungen und in der API.')),
  h('div', { class: 'form-actions' },
    h('button', { type: 'button', class: 'btn', onclick: () => {
      box = { l: 0, t: 0, r: 1, b: 1 };
      paint();
    } }, T('Zurücksetzen')),
    h('span', { class: 'spacer' }),
    h('button', { type: 'button', class: 'btn', onclick: () => m.close() }, T('Abbrechen')),
    h('button', { type: 'button', class: 'btn', title: T('Das Original bleibt unverändert'), onclick: () => {
      m.close();
      cutOut(el.id, { x: box.l, y: box.t, w: box.r - box.l, h: box.b - box.t });
    } }, T('Als Kopie herausziehen')),
    h('button', { type: 'submit', class: 'btn primary' }, T('Zuschneiden'))));
  const m = modal(T('Bild zuschneiden'), form, { wide: true });
  paint();
}

/* ---------------- Skizzen zu Formen ---------------- */

const SHARP_TURN = 0.9; // etwa 50 Grad
const dist = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);

// Punkte auf die wesentlichen Ecken verringern (Douglas-Peucker)
function simplify(pts, eps) {
  if (pts.length < 3) return pts;
  const [a, b] = [pts[0], pts[pts.length - 1]];
  const len = dist(a, b);
  let far = 0, at = 0;
  for (let i = 1; i < pts.length - 1; i++) {
    // Geschlossener Linienzug: Anfang und Ende fallen zusammen, dann zählt der Abstand zum Punkt
    const d = len < 1e-6 ? dist(a, pts[i]) : Math.abs((b[0] - a[0]) * (a[1] - pts[i][1]) - (a[0] - pts[i][0]) * (b[1] - a[1])) / len;
    if (d > far) {
      far = d;
      at = i;
    }
  }
  if (far <= eps) return [a, b];
  return [...simplify(pts.slice(0, at + 1), eps).slice(0, -1), ...simplify(pts.slice(at), eps)];
}

// Ecken eines geschlossenen Umrisses: Punkte auf einer geraden Strecke zählen nicht
function cornersOf(line, size, minTurn = 0.45) {
  const list = simplify(line, size * 0.09).slice(0, -1);
  return list.filter((p, i) => {
    const a = list[(i - 1 + list.length) % list.length], b = list[(i + 1) % list.length];
    const turn = Math.abs(Math.atan2(b[1] - p[1], b[0] - p[0]) - Math.atan2(p[1] - a[1], p[0] - a[0]));
    return Math.min(turn, Math.PI * 2 - turn) > minTurn;
  });
}

export function recognize(points) {
  const pts = points.map((p) => [p[0], p[1]]);
  if (pts.length < 2) return null;
  let length = 0;
  for (let i = 1; i < pts.length; i++) length += dist(pts[i - 1], pts[i]);
  const xs = pts.map((p) => p[0]), ys = pts.map((p) => p[1]);
  const w = Math.max(...xs) - Math.min(...xs), h2 = Math.max(...ys) - Math.min(...ys);
  const size = Math.max(w, h2);
  if (size < 8) return null;
  const ends = dist(pts[0], pts[pts.length - 1]);
  if (ends / length > 0.9) return { kind: 'line' };
  if (ends > length * 0.22) return null; // offene Kurve: lieber nicht raten
  // Geschlossene Form: Ecken zählen
  const closed = [...pts, pts[0]];
  // Startpunkt in die Mitte einer Seite legen, damit keine Ecke verloren geht
  const rotated = closed.slice(Math.floor(closed.length / 8)).concat(closed.slice(1, Math.floor(closed.length / 8) + 1));
  const s = cornersOf(rotated, size);
  const corners = s.length;
  if (corners === 3) return { kind: 'triangle' };
  if (corners === 4) {
    const dx = Math.min(...xs), dy = Math.min(...ys);
    // Ecken in der Mitte der Seiten: Raute, sonst Rechteck
    const mid = s.filter((p) => Math.abs(p[0] - dx - w / 2) < w * 0.22 || Math.abs(p[1] - dy - h2 / 2) < h2 * 0.22).length;
    return { kind: mid >= 3 ? 'diamond' : 'rect' };
  }
  return roundShape(pts, ring(xs, ys, w, h2)) ? { kind: 'ellipse' } : null;
}

const ring = (xs, ys, w, h) => ({ cx: Math.min(...xs) + w / 2, cy: Math.min(...ys) + h / 2, w: w || 1, h: h || 1 });

// Rund heißt: gleichmäßiger Abstand zur Mitte und keine klaren Ecken. Stern, Acht oder Kritzel bleiben Linien.
function roundShape(pts, c) {
  const unit = pts.map((p) => [(p[0] - c.cx) / c.w, (p[1] - c.cy) / c.h]);
  const r = unit.map((p) => Math.hypot(p[0], p[1]));
  const mean = r.reduce((a, v) => a + v, 0) / r.length;
  const spread = Math.sqrt(r.reduce((a, v) => a + (v - mean) ** 2, 0) / r.length) / mean;
  if (spread > 0.12) return false;
  return cornersOf([...unit, unit[0]], 0.45, SHARP_TURN).length < 3;
}

function shapeFrom(pens) {
  const made = [];
  const remove = [];
  for (const p of pens) {
    const r = recognize(p.points || []);
    if (!r) continue;
    remove.push(p.id);
    if (r.kind === 'line') {
      const first = p.points[0], last = p.points[p.points.length - 1];
      made.push({ ...makeElement('connector', 0, 0), from: { x: p.x + first[0], y: p.y + first[1] }, to: { x: p.x + last[0], y: p.y + last[1] }, stroke: p.stroke, strokeWidth: p.strokeWidth, routing: 'straight', arrowEnd: 'none' });
    } else {
      made.push({ ...makeElement('shape', 0, 0, { shape: r.kind }), x: p.x, y: p.y, w: Math.max(20, p.w), h: Math.max(20, p.h), stroke: p.stroke, strokeWidth: p.strokeWidth, fill: 'transparent' });
    }
  }
  if (!made.length) return toast(T('Keine Form erkannt. Zeichne Linie, Kreis, Rechteck, Dreieck oder Raute möglichst geschlossen.'), 5000);
  act(() => {
    deleteEls(remove);
    made.forEach((e) => setEl(e));
  });
  setSelection(made.map((e) => e.id));
}

/* ---------------- Kontextleiste ---------------- */

app.on('ctxItems', (items, sel, { locked, one }) => {
  if (locked) return;
  if (sel.filter(isNode).length >= 1 && (sel.length > 1 || connectors().some((c) => c.from.id === one?.id || c.to.id === one?.id))) {
    items.push({ label: T('Automatisch anordnen'), icon: 'sitemap', group: 'arrange', onClick: (anchor) => arrangeMenu(anchor, sel) });
  }
  if (one && mindState(one) && !mindState(one).locked) items.push({ label: T('Mindmap anordnen'), icon: 'mindmap', group: 'arrange', onClick: (anchor) => mindMenu(anchor, one) });
  if (one?.type === 'frame' && one.kind !== 'topic') {
    items.push({ label: T('Swimlanes'), icon: 'lanes', onClick: () => editLanes(latest(one)) });
    if (one.lanes?.length) items.push({ label: T('In den Bahnen anordnen'), icon: 'sitemap', group: 'arrange', onClick: () => arrangeLanes(latest(one)) });
  }
  if (one?.type === 'table') items.push({ label: T('Diagramm aus Tabelle'), icon: 'chart', onClick: (anchor) => chartMenu(anchor, (k) => addChart(one, k)) });
  if (one?.type === 'chart') {
    items.push({ label: T('Diagrammart'), icon: 'chart', onClick: (anchor) => chartMenu(anchor, (k) => act(() => updateEl(one.id, { chartKind: k })), latest(one).chartKind) });
    items.push({ label: T('Titel des Diagramms'), icon: 'edit', onClick: () => chartTitle(latest(one)) });
  }
  if (one?.type === 'image' && one.src) items.push({ label: T('Zuschneiden'), icon: 'crop', onClick: () => cropImage(latest(one)) });
  if (sel.length && sel.every((e) => e.type === 'pen')) items.push({ label: T('In Form umwandeln'), icon: 'magic', onClick: () => shapeFrom(selectedEls()) });
});

