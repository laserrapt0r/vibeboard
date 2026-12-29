// Elementart umwandeln, Frames aus Formen, Formen in Linien einfügen, Inhalte leeren, Auswahl per Lasso: reine Berechnung ohne Board.
// Die Bedienung dazu steht in element-tools.js. Die Kennung bleibt überall erhalten: Daran hängen Verbinder, Kommentare und Stimmen.
import { T } from './i18n.js';
import { contrastText } from './util.js';
import { isIconKey } from './icons.js';
import { SHAPES, textLayout, shapeTextBox, connectorGeom, projectOnPath, pointAlong, waypointsOf, elBounds, rotOf, rotatePoint, centerOfBox, cornerRadius, isFlipCard, faceOf } from './render.js';

export const CONVERTIBLE = new Set(['sticky', 'shape', 'text', 'card']);
export const FRAMEABLE = new Set(['sticky', 'shape', 'text']);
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

// Eine Wendekarte gibt die Seite her, die oben liegt. Die andere geht verloren und wird genannt.
function oneSide(el, lost) {
  if (el.back === undefined) return el;
  const other = el.flipped ? el.text : el.back;
  if (isFlipCard(el) && String(other || '').trim()) lost.push(el.flipped ? T('Vorderseite') : T('Rückseite'));
  return without(faceOf(el), 'back', 'flipped', 'tapAll');
}

const styled = (el) => !!(el.runs?.length || el.bold || el.italic || el.underline || el.strike);

/* ---------------- Karten ---------------- */

const CARD_COLOR = '#4262ff';
const CARD_TITLE = 100; // So viel zeigt eine Karte vom Titel in ihren drei Zeilen
const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));

/** Der ganze Text eines Elements, gleich in welchen Feldern er steht */
export const wholeText = (el) => (el.type === 'card' ? [el.title, el.description].filter(Boolean).join('\n') : (el.type === 'frame' ? el.title : el.text) ?? '');

/** Text als Titel und Beschreibung einer Karte: die erste Zeile und der Rest. Von einer langen ersten Zeile steht das Ende in der Beschreibung. */
export function cardParts(text, max = CARD_TITLE) {
  const all = String(text || '').trim(), end = all.indexOf('\n');
  let cut = end < 0 ? all.length : end;
  if (cut > max) {
    const space = all.lastIndexOf(' ', max);
    cut = space > max / 2 ? space : max;
    if (/[\ud800-\udbff]/.test(all[cut - 1])) cut--;
  }
  return { title: all.slice(0, cut).trim(), description: all.slice(cut).trim() };
}

function toCard(el, lost) {
  const ink = el.type === 'text' ? el.color : el.textColor;
  if (styled(el) || (ink && !AUTO_TEXT.has(ink.toLowerCase()))) lost.push(T('Schriftformat'));
  if (el.type === 'text' && el.level) lost.push(T('Überschrift'));
  if (el.statusCol) lost.push(T('Statusspalte'));
  if (el.runs?.some((r) => r.l)) lost.push(T('Links im Text'));
  if (rotOf(el)) lost.push(T('Drehung'));
  if (el.opacity != null && el.opacity < 1) lost.push(T('Deckkraft'));
  const fill = el.type === 'shape' && isIconKey(el.shape) || open(el.fill) || el.fill.toLowerCase() === '#ffffff' ? null : el.fill;
  const kept = without(el, 'text', 'runs', 'bold', 'italic', 'underline', 'strike', 'fontSize', 'align', 'valign', 'textColor', 'shape', 'stroke', 'strokeWidth', 'dash', 'radius', 'level',
    'fill', 'rotation', 'opacity', 'backdrop', 'statusCol');
  return { ...resize(kept, clamp(el.w, 200, 360), clamp(el.h, 140, 240)), type: 'card', ...cardParts(el.text), color: fill || CARD_COLOR };
}

// Was nur Karten haben. key und ext: Kennung und Verbindung zu einem Ticket
const CARD_FIELDS = () => [[['status'], T('Status')], [['assignee', 'assigneeId', 'coAssignees'], T('Zuständige')], [['start', 'due'], T('Termine')], [['priority'], T('Priorität')], [['points'], T('Story Points')],
  [['key', 'ext'], T('Ticket')], [['blockedBy'], T('Blockiert durch')], [['action'], T('Maßnahme')]];

function fromCard(el, lost) {
  const own = Object.keys(el).filter((k) => k.startsWith('cf_'));
  for (const [keys, label] of CARD_FIELDS()) if (keys.some((k) => filled(el[k]) || el[k] === 0)) lost.push(label);
  if (own.some((k) => filled(el[k]))) lost.push(T('Eigene Felder'));
  const color = el.color && el.color.toLowerCase() !== CARD_COLOR ? el.color : null;
  return { ...without(el, 'title', 'description', 'color', ...CARD_FIELDS().flatMap(([keys]) => keys), ...own), text: wholeText(el), ...(color ? { fill: color } : {}) };
}

// Um die bisherige Mitte: So bleibt auch Gedrehtes, wo es war
const resize = (el, w, h) => ({ ...el, x: el.x + (el.w - w) / 2, y: el.y + (el.h - h) / 2, w, h });

// el: schon ohne die Felder der Karte. Text steht links oben, wie auf der Karte.
function plainFromCard(el, to, stickyColor, lost) {
  if (to === 'text') {
    if (el.tags?.length) lost.push(T('Schlagwörter'));
    return { ...without(el, 'tags'), type: 'text', fontSize: 16, align: 'left', color: el.fill ? contrastText(el.fill) : '#1a1a1a' };
  }
  if (to === 'sticky') return { ...resize(el, Math.max(160, el.w), Math.max(160, el.h)), type: 'sticky', fontSize: 'auto', fill: el.fill || stickyColor };
  return { ...el, type: 'shape', shape: 'rect', fontSize: 'auto', fill: el.fill || '#ffffff', stroke: el.fill ? 'none' : '#1a1a1a', strokeWidth: el.fill ? 0 : 2 };
}

/** Element in eine andere Art umwandeln: { el, lost }. lost nennt, was dabei verloren geht. Texte brauchen danach noch autoHeight. */
export function convertEl(el, to, stickyColor = '#fff9b1') {
  if (!CONVERTIBLE.has(el.type) || !CONVERTIBLE.has(to) || el.type === to) return { el, lost: [] };
  const lost = el.type === 'shape' ? shapeLoss(el) : [];
  el = oneSide(el, lost);
  if (to === 'card') return { el: toCard(el, lost), lost };
  if (el.type === 'card') return { el: plainFromCard(fromCard(el, lost), to, stickyColor, lost), lost };
  const icon = el.type === 'shape' && isIconKey(el.shape);
  const fill = icon || open(el.fill) ? null : el.fill;
  const ink = el.type === 'text' ? el.color : el.textColor;
  const own = ink && !AUTO_TEXT.has(ink.toLowerCase()) ? ink : null;
  const base = without(el, 'shape', 'stroke', 'strokeWidth', 'dash', 'radius', 'fill', 'color', 'textColor', 'level');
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

/** Text als Name eines Frames. Kein halbes Zeichenpaar am Ende: Die Datenbank nähme es nicht an. */
export const frameTitle = (text) => String(text || '').replace(/\s+/g, ' ').trim().slice(0, MAX_TITLE).replace(/[\ud800-\udbff]$/, '');

/** Form, Notiz oder Text wird zum Frame, der Text zu seinem Namen: { el, lost } */
export function frameFrom(el, { title, order }) {
  const lost = el.type === 'shape' ? shapeLoss(el) : [];
  el = oneSide(el, lost);
  const name = String(el.text || '').replace(/\s+/g, ' ').trim();
  if (name && (styled(el) || el.font)) lost.push(T('Schriftformat'));
  if (name.length > MAX_TITLE) lost.push(T`Text nach dem ${MAX_TITLE}. Zeichen`);
  if (el.tags?.length) lost.push(T('Schlagwörter'));
  if (hasContent(el, 'reactions')) lost.push(T('Reaktionen'));
  if (rotOf(el)) lost.push(T('Drehung'));
  if (el.opacity != null && el.opacity < 1) lost.push(T('Deckkraft'));
  const b = elBounds(el), next = resize({ ...el, ...b }, Math.max(FRAME_MIN, b.w), Math.max(FRAME_MIN, b.h));
  const kept = without(next, 'text', 'runs', 'bold', 'italic', 'underline', 'strike', 'font', 'fontSize', 'align', 'valign', 'textColor', 'color', 'shape', 'stroke', 'strokeWidth', 'dash', 'radius', 'level',
    'tags', 'reactions', 'rotation', 'opacity', 'fill', 'backdrop');
  return { el: { ...kept, type: 'frame', title: frameTitle(name) || title, order, fill: el.type === 'shape' && isIconKey(el.shape) || open(el.fill) ? '#ffffff' : el.fill }, lost };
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

const LASSO_SHARE = 0.9;
const BANDS = 256; // waagerechte Streifen der Schlinge: Ein Punkt prüft nur die Kanten seines Streifens
const ROWS = 100; // Zeilen je Fläche
const SAMPLES = 200; // Punkte je Linie oder Skizze
const MAX_PATH = 1000; // Ab hier entfallen Punkte der Schlinge, die kaum auseinanderliegen
const BOXLESS = new Set(['connector', 'pen', 'comment']);

const around = (points) => {
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const p of points) {
    if (p.x < x0) x0 = p.x;
    if (p.x > x1) x1 = p.x;
    if (p.y < y0) y0 = p.y;
    if (p.y > y1) y1 = p.y;
  }
  return { x0, y0, x1, y1 };
};

// Die Schlinge, einmal vorbereitet für alle Elemente
function loopOf(path) {
  const box = around(path), gap = Math.max(box.x1 - box.x0, box.y1 - box.y0) / MAX_PATH;
  let way = path;
  if (path.length > MAX_PATH) {
    way = [path[0]];
    for (const p of path) if (Math.hypot(p.x - way.at(-1).x, p.y - way.at(-1).y) >= gap) way.push(p);
  }
  const edges = way.map((a, i) => [a, way[(i + 1) % way.length]]);
  const bands = Array.from({ length: BANDS }, () => []);
  const band = (y) => Math.max(0, Math.min(BANDS - 1, Math.floor(((y - box.y0) / (box.y1 - box.y0 || 1)) * BANDS)));
  for (const e of edges) for (let k = band(Math.min(e[0].y, e[1].y)); k <= band(Math.max(e[0].y, e[1].y)); k++) bands[k].push(e);
  return { box, edges, at: (y) => (y < box.y0 || y > box.y1 ? [] : bands[band(y)]) };
}

// Umlaufzahl statt Gerade/Ungerade: Kreuzt sich die Schlinge, zählt auch das doppelt Umfahrene
function inside(p, loop, work) {
  let turns = 0;
  const near = loop.at(p.y);
  work.steps += near.length;
  for (const [a, b] of near) {
    const side = (b.x - a.x) * (p.y - a.y) - (p.x - a.x) * (b.y - a.y);
    if (a.y <= p.y && b.y > p.y && side > 0) turns++;
    else if (a.y > p.y && b.y <= p.y && side < 0) turns--;
  }
  return turns !== 0;
}

// Anteil der Fläche in der Schlinge: auf jeder Zeile genau gerechnet. Gedrehtes: Die Schlinge dreht sich dafür zurück.
function areaShare(el, loop, work) {
  const c = centerOfBox(el);
  if (!(el.w > 0 && el.h > 0)) return inside(c, loop, work) ? 1 : 0;
  const a = (-rotOf(el) * Math.PI) / 180, cos = Math.cos(a), sin = Math.sin(a);
  const turn = (p) => (a ? { x: c.x + (p.x - c.x) * cos - (p.y - c.y) * sin, y: c.y + (p.x - c.x) * sin + (p.y - c.y) * cos } : p);
  // Jede Kante trägt sich nur in die Zeilen ein, die sie kreuzt
  const rows = Array.from({ length: ROWS }, () => []), right = el.x + el.w, rowAt = (i) => el.y + (el.h * (i + 0.5)) / ROWS;
  let p = turn(loop.edges[0][0]);
  for (const e of loop.edges) {
    const q = turn(e[1]), top = Math.min(p.y, q.y), low = Math.max(p.y, q.y);
    const from = Math.max(0, Math.floor(((top - el.y) / el.h) * ROWS - 0.5)), to = Math.min(ROWS - 1, Math.ceil(((low - el.y) / el.h) * ROWS - 0.5));
    work.steps += 1 + Math.max(0, to - from + 1);
    for (let i = from; i <= to; i++) {
      const y = rowAt(i);
      if (p.y <= y !== q.y <= y) rows[i].push([p.x + ((y - p.y) * (q.x - p.x)) / (q.y - p.y), p.y <= y ? 1 : -1]);
    }
    p = q;
  }
  let sum = 0;
  for (const cuts of rows) {
    cuts.sort((m, n) => m[0] - n[0]);
    for (let k = 0, turns = 0; k < cuts.length - 1; k++) {
      turns += cuts[k][1];
      if (turns) sum += Math.max(0, Math.min(right, cuts[k + 1][0]) - Math.max(el.x, cuts[k][0]));
    }
  }
  return sum / (el.w * ROWS);
}

// Punkte einer Linie oder Skizze, wie sie auf dem Board liegt
function lineOf(el, get) {
  if (el.type === 'comment') return [{ x: el.x, y: el.y }];
  if (el.type === 'connector') return connectorGeom(el, get)?.poly || [];
  const c = centerOfBox(el), r = rotOf(el);
  return el.points.map(([x, y]) => (r ? rotatePoint({ x: el.x + x, y: el.y + y }, c, r) : { x: el.x + x, y: el.y + y }));
}

// Anteil der Länge: gleichmäßig verteilte Punkte, egal wie dicht die Skizze aufgezeichnet ist
function lengthShare(line, loop, work) {
  let all = 0;
  for (let i = 1; i < line.length; i++) all += Math.hypot(line[i].x - line[i - 1].x, line[i].y - line[i - 1].y);
  if (!all) return inside(line[0], loop, work) ? 1 : 0;
  let hit = 0, n = 0, done = 0;
  for (let i = 1; i < line.length; i++) {
    const a = line[i - 1], b = line[i], len = Math.hypot(b.x - a.x, b.y - a.y);
    for (; n < SAMPLES && ((n + 0.5) / SAMPLES) * all <= done + len; n++) {
      const t = len ? (((n + 0.5) / SAMPLES) * all - done) / len : 0;
      if (inside({ x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t }, loop, work)) hit++;
    }
    done += len;
  }
  return n ? hit / n : 0;
}

/**
 * Elemente, die zu mindestens 90 % in der Schlinge liegen. path: Punkte { x, y }, die Schlinge schließt sich von selbst.
 * work.steps zählt die geprüften Kanten; scripts/test-convert.js begrenzt damit den Aufwand.
 */
export function inLasso(els, path, get, work = { steps: 0 }) {
  if (path.length < 3) return [];
  const loop = loopOf(path), L = loop.box;
  return els.filter((el) => {
    const line = BOXLESS.has(el.type) ? lineOf(el, get) : null;
    if (line && !line.length) return false;
    const b = line ? null : elBounds(el, get), B = line ? around(line) : { x0: b.x, y0: b.y, x1: b.x + b.w, y1: b.y + b.h };
    if (B.x1 < L.x0 || B.x0 > L.x1 || B.y1 < L.y0 || B.y0 > L.y1) return false;
    // Ragt schon das Rechteck um die Schlinge zu wenig über eine Fläche, erübrigt sich das Rechnen
    const lost = (a0, a1, b0, b1) => Math.max(0, b0 - a0) + Math.max(0, a1 - b1) > (a1 - a0) * 0.15;
    if (b && !rotOf(el) && (lost(B.x0, B.x1, L.x0, L.x1) || lost(B.y0, B.y1, L.y0, L.y1))) return false;
    // Berührt keine Kante das Element, liegt es ganz drin oder ganz draußen: Ein Punkt entscheidet
    let touched = false;
    for (const [p, q] of loop.edges) {
      work.steps++;
      if ((touched = Math.min(p.x, q.x) <= B.x1 && Math.max(p.x, q.x) >= B.x0 && Math.min(p.y, q.y) <= B.y1 && Math.max(p.y, q.y) >= B.y0)) break;
    }
    if (!touched) return inside({ x: (B.x0 + B.x1) / 2, y: (B.y0 + B.y1) / 2 }, loop, work);
    return (line ? lengthShare(line, loop, work) : areaShare(el, loop, work)) >= LASSO_SHARE - 1e-9;
  });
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
