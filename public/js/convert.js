// Elementart umwandeln, Frames aus Formen, Formen in Linien einfügen, Inhalte leeren, Auswahl per Lasso: reine Berechnung ohne Board.
// Die Bedienung dazu steht in element-tools.js. Die Kennung bleibt überall erhalten: Daran hängen Verbinder, Kommentare und Stimmen.
import { T } from './i18n.js';
import { contrastText } from './util.js';
import { isIconKey } from './icons.js';
import { SHAPES, textLayout, shapeTextBox, connectorGeom, projectOnPath, pointAlong, waypointsOf, elBounds, rotOf, rotatePoint, centerOfBox, cornerRadius } from './render.js';

export const CONVERTIBLE = new Set(['sticky', 'shape', 'text']);
const AUTO_TEXT = new Set(['#1a1a1a', '#f1f1f1', '#e6e6e6']);
const open = (c) => !c || c === 'none' || c === 'transparent';
const without = (el, ...keys) => Object.fromEntries(Object.entries(el).filter(([k, v]) => v !== undefined && !keys.includes(k)));

// Was die Zielart nicht zeigt, als Wörter für die Rückfrage
function shapeLoss(el) {
  const kind = el.shape || 'rect', out = [];
  if (isIconKey(kind)) out.push(T('Symbol'));
  else {
    if (kind !== 'rect') out.push(T`Form „${SHAPES.find(([k]) => k === kind)?.[1] || kind}“`);
    else if (cornerRadius(el)) out.push(T('runde Ecken'));
    if (!open(el.stroke) && (el.strokeWidth ?? 2) > 0) out.push(T('Rahmen'));
  }
  return out;
}

// Um die bisherige Mitte: So bleibt auch Gedrehtes, wo es war
const resize = (el, w, h) => ({ ...el, x: el.x + (el.w - w) / 2, y: el.y + (el.h - h) / 2, w, h });

/** Element in eine andere Art umwandeln: { el, lost }. lost nennt, was dabei verloren geht. Texte brauchen danach noch autoHeight. */
export function convertEl(el, to, stickyColor = '#fff9b1') {
  if (!CONVERTIBLE.has(el.type) || !CONVERTIBLE.has(to) || el.type === to) return { el, lost: [] };
  const lost = el.type === 'shape' ? shapeLoss(el) : [];
  const icon = el.type === 'shape' && isIconKey(el.shape);
  const fill = icon || open(el.fill) ? null : el.fill;
  const ink = el.type === 'text' ? el.color : el.textColor;
  const own = ink && !AUTO_TEXT.has(ink.toLowerCase()) ? ink : null;
  const base = without(el, 'shape', 'stroke', 'strokeWidth', 'dash', 'radius', 'fill', 'color', 'textColor');
  // Die Ausrichtung ist je Art anders voreingestellt: ausgeschrieben bleibt der Text, wo er war
  base.align = el.align || (el.type === 'text' ? 'left' : 'center');
  if (to === 'text') {
    if (el.tags?.length) lost.push(T('Schlagwörter'));
    const box = el.type === 'shape' ? shapeTextBox(el.shape || 'rect', el.x, el.y, el.w, el.h) : { x: el.x, y: el.y, w: el.w * 0.84, h: el.h * 0.84 };
    const size = typeof el.fontSize === 'number' ? el.fontSize : Math.max(6, Math.round(textLayout(el, box).size || 16));
    // Weiß ist die Füllung jeder neuen Form und als Schriftzug auf dem Board nur ein Kasten: Sie entfällt
    const keep = fill && fill.toLowerCase() !== '#ffffff' ? fill : null;
    return { el: { ...without(base, 'valign', 'tags'), type: 'text', fontSize: size, color: own || (keep ? contrastText(keep) : '#1a1a1a'), ...(keep ? { fill: keep } : {}) }, lost };
  }
  let next = { ...base, type: to, ...(own ? { textColor: own } : {}) };
  if (el.type === 'text') next = resize(next, Math.max(to === 'sticky' ? 160 : 40, el.w + 24), Math.max(to === 'sticky' ? 160 : 40, el.h + 24));
  if (to === 'sticky') return { el: { ...next, fill: fill || stickyColor }, lost };
  // Eine Notiz hat keinen Rahmen, ein Text ohne Fläche wäre als Form nicht zu erkennen
  const plain = !fill;
  return { el: { ...next, shape: 'rect', fill: fill || 'transparent', stroke: plain ? '#1a1a1a' : 'none', strokeWidth: plain ? 2 : 0 }, lost };
}

const FRAME_MIN = 100, MAX_TITLE = 200;

/** Form, Notiz oder Text wird zum Frame, der Text zu seinem Namen: { el, lost } */
export function frameFrom(el, { title, order }) {
  const lost = el.type === 'shape' ? shapeLoss(el) : [];
  const name = String(el.text || '').replace(/\s+/g, ' ').trim();
  if (name && (el.runs?.length || el.bold || el.italic || el.underline || el.strike || el.font)) lost.push(T('Schriftformat'));
  if (name.length > MAX_TITLE) lost.push(T`Text nach dem ${MAX_TITLE}. Zeichen`);
  if (el.tags?.length) lost.push(T('Schlagwörter'));
  if (el.reactions && Object.keys(el.reactions).length) lost.push(T('Reaktionen'));
  if (rotOf(el)) lost.push(T('Drehung'));
  if (el.opacity != null && el.opacity < 1) lost.push(T('Deckkraft'));
  const b = elBounds(el), next = resize({ ...el, ...b }, Math.max(FRAME_MIN, b.w), Math.max(FRAME_MIN, b.h));
  const kept = without(next, 'text', 'runs', 'bold', 'italic', 'underline', 'strike', 'font', 'fontSize', 'align', 'valign', 'textColor', 'color', 'shape', 'stroke', 'strokeWidth', 'dash', 'radius',
    'tags', 'rotation', 'opacity', 'fill', 'backdrop');
  // Kein halbes Zeichenpaar am Ende: Die Datenbank nähme es nicht an
  return { el: { ...kept, type: 'frame', title: name.slice(0, MAX_TITLE).replace(/[\ud800-\udbff]$/, '') || title, order, fill: el.type === 'shape' && isIconKey(el.shape) || open(el.fill) ? '#ffffff' : el.fill }, lost };
}

/**
 * Verbindung an der Stelle at teilen und shape dazwischensetzen: { shape, first, second } oder null. Beide Teile behalten Stil und
 * Linienenden, Knickpunkte bleiben bei ihrem Teil, die Beschriftung steht nur an dem, auf dem sie lag.
 */
export function splitLine(line, shape, at, get, secondId) {
  const g = connectorGeom(line, get);
  if (!g) return null;
  const t = at ? projectOnPath(g.poly, at).t : 0.5, mid = pointAlong(g.poly, t);
  // Auf einer kurzen Linie wird die Form kleiner, damit von beiden Teilen etwas zu sehen bleibt
  const span = Math.max(Math.abs(g.p2.x - g.p1.x) / shape.w, Math.abs(g.p2.y - g.p1.y) / shape.h);
  const k = Math.min(1, Math.max(0.35, span * 0.6));
  const w = Math.round(shape.w * k), h = Math.round(shape.h * k);
  const box = { x: Math.round(mid.x - w / 2), y: Math.round(mid.y - h / 2), w, h };
  const inBox = (p) => p.x >= box.x && p.x <= box.x + w && p.y >= box.y && p.y <= box.y + h;
  const points = waypointsOf(line);
  const cut = points.findIndex((p) => projectOnPath(g.poly, p).t >= t);
  const parts = cut < 0 ? [points, []] : [points.slice(0, cut), points.slice(cut)];
  const half = (list) => (list.some((p) => !inBox(p)) ? { waypoints: list.filter((p) => !inBox(p)) } : {});
  // Lag die Beschriftung unter der neuen Form, rückt sie in die Mitte ihres Teils
  const lp = Number.isFinite(line.labelPos) ? line.labelPos : 0.5, before = lp <= t;
  const pos = before ? lp / (t || 1) : (lp - t) / (1 - t || 1);
  const label = line.label ? { label: line.label, ...(Number.isFinite(line.labelPos) && pos > 0.15 && pos < 0.85 ? { labelPos: Math.round(pos * 1000) / 1000 } : {}) } : { label: '' };
  const style = without(line, 'waypoints', 'label', 'labelPos');
  const node = { ...shape, ...box, ...(line.layer ? { layer: line.layer } : {}), ...(line.mind ? { mind: true } : {}), ...(line.groupId ? { groupId: line.groupId } : {}) };
  if (!line.layer) delete node.layer;
  return {
    shape: node,
    first: { ...style, to: { id: shape.id }, ...half(parts[0]), ...(before ? label : { label: '' }) },
    second: { ...style, id: secondId, from: { id: shape.id }, ...half(parts[1]), ...(before ? { label: '' } : label) },
  };
}

/* ---------------- Inhalt leeren ---------------- */

// Reaktionen ändert nur der Server, siehe clearReactions in lib/boards.js. Leere Texte wären auf dem Board nicht mehr zu finden und bleiben.
const CLEARING = {
  text: { sticky: ['text', 'runs'], shape: ['text', 'runs'], card: ['description'] },
  tags: { sticky: ['tags'], shape: ['tags'], card: ['tags'] },
  people: { card: ['assignee', 'assigneeId', 'coAssignees'] },
  dates: { card: ['start', 'due'] },
};
const filled = (v) => (Array.isArray(v) ? v.length > 0 : typeof v === 'string' ? v.trim() !== '' : !!v);

export const hasContent = (el, what) => (what === 'reactions' ? !!el.reactions && Object.keys(el.reactions).length > 0 : (CLEARING[what]?.[el.type] || []).some((k) => filled(el[k])));

/** Element ohne die genannten Inhalte; dasselbe Objekt, wenn nichts zu tun ist */
export function cleared(el, what) {
  const keys = what.flatMap((w) => CLEARING[w]?.[el.type] || []).filter((k) => el[k] !== undefined);
  if (!what.some((w) => w !== 'reactions' && hasContent(el, w))) return el;
  const next = without(el, ...keys);
  if (keys.includes('text')) next.text = '';
  return next;
}

/* ---------------- Notizformat ---------------- */

export const NOTE_RATIO = { square: 1, wide: 1.6 };

/** Notiz im gewünschten Seitenverhältnis, gleich große Fläche, gleiche Mitte */
export function noteFormat(el, kind) {
  const h = Math.round(Math.sqrt((el.w * el.h) / NOTE_RATIO[kind])), w = Math.round(h * NOTE_RATIO[kind]);
  return Math.abs(w - el.w) < 2 && Math.abs(h - el.h) < 2 ? el : resize(el, w, h);
}

/* ---------------- Lasso ---------------- */

export const LASSO_SHARE = 0.9;

// Umlaufzahl statt Gerade/Ungerade: Kreuzt sich die Schlinge, zählt auch das doppelt Umfahrene
function inside(p, path) {
  let turns = 0;
  for (let i = 0; i < path.length; i++) {
    const a = path[i], b = path[(i + 1) % path.length];
    const side = (b.x - a.x) * (p.y - a.y) - (p.x - a.x) * (b.y - a.y);
    if (a.y <= p.y && b.y > p.y && side > 0) turns++;
    else if (a.y > p.y && b.y <= p.y && side < 0) turns--;
  }
  return turns !== 0;
}

// Anteil der Fläche in der Schlinge: auf jeder Zeile genau gerechnet. Gedrehtes: Die Schlinge dreht sich dafür zurück.
const ROWS = 100;
function areaShare(el, path) {
  const r = rotOf(el), c = centerOfBox(el), way = r ? path.map((p) => rotatePoint(p, c, -r)) : path, right = el.x + el.w;
  if (!(el.w > 0 && el.h > 0)) return inside(c, path) ? 1 : 0;
  let sum = 0;
  for (let i = 0; i < ROWS; i++) {
    const y = el.y + (el.h * (i + 0.5)) / ROWS, cuts = [];
    for (let k = 0; k < way.length; k++) {
      const a = way[k], b = way[(k + 1) % way.length];
      if (a.y <= y !== b.y <= y) cuts.push([a.x + ((y - a.y) * (b.x - a.x)) / (b.y - a.y), a.y <= y ? 1 : -1]);
    }
    cuts.sort((a, b) => a[0] - b[0]);
    for (let k = 0, turns = 0; k < cuts.length - 1; k++) {
      turns += cuts[k][1];
      if (turns) sum += Math.max(0, Math.min(right, cuts[k + 1][0]) - Math.max(el.x, cuts[k][0]));
    }
  }
  return sum / (el.w * ROWS);
}

// Linien und Skizzen: Punkte auf dem Strich vertreten seine Länge
function samples(el, get) {
  const c = centerOfBox(el), r = rotOf(el), turn = (p) => (r ? rotatePoint(p, c, r) : p);
  if (el.type === 'comment') return [{ x: el.x, y: el.y }];
  if (el.type === 'connector') {
    const line = connectorGeom(el, get)?.poly || [], out = [];
    for (let i = 1; i < line.length; i++) for (let k = 0; k < 10; k++) out.push({ x: line[i - 1].x + ((line[i].x - line[i - 1].x) * (k + 0.5)) / 10, y: line[i - 1].y + ((line[i].y - line[i - 1].y) * (k + 0.5)) / 10, n: Math.hypot(line[i].x - line[i - 1].x, line[i].y - line[i - 1].y) });
    return out;
  }
  const step = Math.max(1, Math.ceil(el.points.length / 400));
  return el.points.filter((_, i) => i % step === 0).map(([x, y]) => turn({ x: el.x + x, y: el.y + y }));
}

/** Liegen mindestens 90 % des Elements in der Schlinge? path: Punkte { x, y }, die Schlinge schließt sich von selbst */
export function inLasso(el, path, get) {
  if (path.length < 3) return false;
  const b = elBounds(el, get), xs = path.map((p) => p.x), ys = path.map((p) => p.y);
  const lost = (from, size, list) => Math.max(0, Math.min(...list) - from) + Math.max(0, from + size - Math.max(...list));
  if (!['connector', 'pen', 'comment'].includes(el.type)) {
    // Ragt schon das Rechteck um die Schlinge zu wenig darüber, erübrigt sich das Rechnen
    if (!rotOf(el) && (lost(b.x, b.w, xs) > b.w * 0.15 || lost(b.y, b.h, ys) > b.h * 0.15)) return false;
    return areaShare(el, path) >= LASSO_SHARE - 1e-9;
  }
  let all = 0, hit = 0;
  for (const p of samples(el, get)) {
    const n = p.n ?? 1;
    all += n;
    if (inside(p, path)) hit += n;
  }
  return all > 0 && hit / all >= LASSO_SHARE - 1e-9;
}

/* ---------------- Gerade Striche ---------------- */

/** Ende einer geraden Linie von a nach b; nahe an einem Vielfachen von 45° rastet sie ein */
export function straightEnd(a, b) {
  const len = Math.hypot(b.x - a.x, b.y - a.y), step = Math.PI / 4;
  const angle = Math.atan2(b.y - a.y, b.x - a.x), near = Math.round(angle / step) * step;
  if (!len || Math.abs(angle - near) > Math.PI / 36) return b;
  const along = len * Math.cos(angle - near);
  return { x: a.x + Math.cos(near) * along, y: a.y + Math.sin(near) * along };
}
