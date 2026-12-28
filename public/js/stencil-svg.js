// Visio-Schablonen (.vssx, .vss) als SVG: je Schablone (Master) eine Zeichnung, für den Import von Formenpaketen in der Administration (stencil-import.js).
// Gelesen wird mit demselben Leser und denselben Grenzen wie Visio-Zeichnungen (vsdx-import.js): Die Datei gilt als feindlich. Ins SVG kommen nur
// Zahlen, geprüfte Farben und maskierter Text; der Server bereinigt es danach wie jede andere Datei (lib/svg-clean.js).
//
// Anders als beim Import auf ein Board zählt hier der genaue Umriss: Bögen und Splines werden zu Bézierkurven. Eingebettete Metadateien (EMF) zeichnet
// emf-svg.js nach. Pixelbilder lassen sich nicht übernehmen, denn Formenpakete enthalten nur Vektorgrafik. Was fehlt oder vereinfacht ist, steht je
// Zeichnung in lacks.
import { T } from './i18n.js';
import { readZip, TOO_BIG } from './zip.js';
import { Drawing, Enough, LIMITS, finite, mul, tooLarge } from './vsdx-import.js';
import { drawEmf, isEmf } from './emf-svg.js';
import { OldDrawing, isOld } from './vss-read.js';
import './text-runs.js'; // für Texte in vsdx-import.js; die Administration lädt es sonst nicht

const { children, child } = globalThis.XmlTree;

export const MAX_MASTERS = 3000; // so viele Symbole fasst ein Paket
const WORK = 12000000; // Rechenschritte je Datei: Jede Schablone wird einmal gezeichnet
const SIDE = 100; // längere Seite der fertigen Zeichnung
const MAX_SVG = 512 * 1024; // Gleiche Grenze in lib/svg-clean.js
const MAX_PARTS = 50000; // Linien- und Kurvenstücke je Zeichnung; mehr passt nicht in MAX_SVG
const PICTURE = 6000000, PICTURES = 150000000; // Rechenschritte je eingebetteter Metadatei und für alle einer Datei: Sie sind weit größer als gezeichnete Formen
const MAX_PICTURE_PARTS = 250000; // Linien- und Kurvenstücke einer Metadatei vor dem Vereinfachen
const MAX_ALL = 64 * 1024 * 1024; // alle Zeichnungen einer Datei zusammen
const MAX_CURVE = 1000; // Stützpunkte eines Splines
const MAX_LIST = 400000; // Zeichen einer Punktliste
const MAX_KEEP = 240 * 1024, MAX_NODES = 3800; // Zeichen und Elemente, die der Server noch annimmt (MAX_OUTPUT und MAX_NODES in lib/svg-clean.js), mit etwas Luft
const MAX_LINES = 50, MAX_LINE = 200; // Beschriftung; Zeichen je Zeile wie in lib/svg-clean.js
const KAPPA = 0.5522847498307936;

const at = (m, [x, y]) => [m[0] * x + m[2] * y + m[4], m[1] * x + m[3] * y + m[5]];
const near = (a, b, d) => Math.abs(a[0] - b[0]) <= d && Math.abs(a[1] - b[1]) <= d;
const esc = (s) => s.replace(/[\p{Cs}\ufffd]/gu, '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);

/* ---------------- Kurven. Ein Stück ist [Ende] (gerade) oder [Griff, Griff, Ende] ---------------- */

/** Bogen von p über m nach q auf einer Ellipse, deren große Achse um angle gedreht und ratio-mal so lang ist wie die kleine */
export function arc(p, m, q, angle = 0, ratio = 1) {
  if (!(Math.abs(ratio) > 1e-6 && Math.abs(ratio) < 1e6)) return [[q]];
  const cos = Math.cos(angle), sin = Math.sin(angle);
  // In einem Raum rechnen, in dem die Ellipse ein Kreis ist
  const to = ([x, y]) => [(x * cos + y * sin) / ratio, -x * sin + y * cos], back = ([x, y]) => [x * ratio * cos - y * sin, x * ratio * sin + y * cos];
  const [a, b, c] = [p, m, q].map(to), d = 2 * (a[0] * (b[1] - c[1]) + b[0] * (c[1] - a[1]) + c[0] * (a[1] - b[1]));
  const span = Math.max(Math.hypot(b[0] - a[0], b[1] - a[1]), Math.hypot(c[0] - b[0], c[1] - b[1]));
  if (!(Math.abs(d) > 1e-9 * span * span)) return [[q]]; // auf einer Geraden
  const sq = (v) => v[0] ** 2 + v[1] ** 2;
  const o = [(sq(a) * (b[1] - c[1]) + sq(b) * (c[1] - a[1]) + sq(c) * (a[1] - b[1])) / d, (sq(a) * (c[0] - b[0]) + sq(b) * (a[0] - c[0]) + sq(c) * (b[0] - a[0])) / d];
  const r = Math.hypot(a[0] - o[0], a[1] - o[1]), turn = 2 * Math.PI, dir = d > 0 ? 1 : -1; // gegen oder mit dem Uhrzeiger
  const from = Math.atan2(a[1] - o[1], a[0] - o[0]), sweep = ((((Math.atan2(c[1] - o[1], c[0] - o[0]) - from) * dir) % turn) + turn) % turn;
  const n = Math.max(1, Math.ceil(sweep / (Math.PI / 2) - 1e-9)), step = (sweep / n) * dir, k = (4 / 3) * Math.tan(step / 4) * r, out = [];
  for (let i = 0; i < n; i++) {
    const s = from + i * step, e = s + step;
    out.push([
      [o[0] + r * Math.cos(s) - k * Math.sin(s), o[1] + r * Math.sin(s) + k * Math.cos(s)],
      [o[0] + r * Math.cos(e) + k * Math.sin(e), o[1] + r * Math.sin(e) - k * Math.cos(e)],
      [o[0] + r * Math.cos(e), o[1] + r * Math.sin(e)],
    ].map(back));
  }
  out.at(-1)[2] = q;
  return out;
}

/** Spline mit Stützpunkten [x, y, Gewicht]. null: Die Angaben passen nicht zusammen. Zwischen zwei Knoten ist er bis Grad 3 ohne Gewichte genau. */
export function spline(points, knots, degree) {
  const n = points.length;
  if (!(degree >= 1 && degree <= 9) || n <= degree || knots.length !== n + degree + 1 || knots.some((k, i) => i && k < knots[i - 1])) return null;
  const point = (u, k) => {
    const d = [];
    for (let j = 0; j <= degree; j++) {
      const [x, y, w] = points[j + k - degree];
      d.push([x * w, y * w, w]);
    }
    for (let r = 1; r <= degree; r++) {
      for (let j = degree; j >= r; j--) {
        const i = j + k - degree, len = knots[i + degree - r + 1] - knots[i], a = len > 0 ? (u - knots[i]) / len : 0;
        for (let c = 0; c < 3; c++) d[j][c] = (1 - a) * d[j - 1][c] + a * d[j][c];
      }
    }
    const [x, y, w] = d[degree];
    return Math.abs(w) > 1e-12 ? [x / w, y / w] : null;
  };
  const out = [], parts = degree > 3 || points.some((p) => p[2] !== points[0][2]) ? 4 : 1;
  for (let k = degree; k < n; k++) {
    if (!(knots[k + 1] > knots[k])) continue;
    for (let i = 0; i < parts; i++) {
      const u = (t) => knots[k] + ((knots[k + 1] - knots[k]) * (i + t)) / parts, p = [0, 1 / 3, 2 / 3, 1].map((t) => point(u(t), k));
      if (p.includes(null)) return null;
      // Die Bézierkurve durch vier Punkte bei 0, 1/3, 2/3 und 1
      const c = (f, g) => [0, 1].map((x) => (f(0, x) * p[0][x] + f(1, x) * p[1][x] + f(2, x) * p[2][x] + f(3, x) * p[3][x]) / g);
      out.push([c((j) => [-5, 18, -9, 2][j], 6), c((j) => [2, -9, 18, -5][j], 6), p[3]]);
    }
  }
  return out;
}

// Spline auf Rechnung der Datei: Der Aufwand wächst mit dem Quadrat des Grades und zählt je Verwendung
const curve = (d, points, knots, last, degree) => {
  if (!(degree >= 1 && degree <= 9) || points.length <= degree) return null;
  d.spend(points.length * degree * degree * 2);
  return spline(points, [...knots, ...Array(Math.max(0, points.length + degree + 1 - knots.length)).fill(last)], degree);
};

// Zahlen aus „NURBS(…)“ und „POLYLINE(…)“
const numbers = (v, d, lacks) => {
  if (Array.isArray(v)) { // aus .vss schon als Zahlen
    d.spend(v.length);
    return v.map((x) => finite(x, 0));
  }
  const all = String(v || ''), s = all.slice(0, MAX_LIST);
  if (s.length < all.length) lacks.add('curve');
  d.spend(s.length / 8);
  return (s.match(/[-+]?(?:\d+(?:\.\d*)?|\.\d+)(?:e[-+]?\d+)?/gi) || []).map((x) => finite(x, 0));
};

const bow = (p, q, a) => {
  const dx = q[0] - p[0], dy = q[1] - p[1], len = Math.hypot(dx, dy);
  if (Math.abs(a) < 1e-9 || !len) return [[q]];
  return arc(p, [(p[0] + q[0]) / 2 + (dy / len) * a, (p[1] + q[1]) / 2 - (dx / len) * a], q);
};

// Jedes Stück wird umgerechnet, vermessen und geschrieben
const tally = (d, pic, n) => {
  d.spend(n * 10);
  if ((pic.parts += n) > MAX_PARTS) throw new Enough();
};

/** Teilpfade einer Form in ihren eigenen Koordinaten: { fill, line, from, segs, closed } */
function subpaths(d, o, w, h, lacks, pic) {
  const count = (n) => tally(d, pic, n);
  const out = [], close = Math.max(w, h, 0.001) * 0.002;
  for (const { fill, line, rows } of d.geometry(o)) {
    let cur = null, flex = null; // flex: laufender Spline aus einzelnen Zeilen
    const end = () => (cur.segs.length ? cur.segs.at(-1).at(-1) : cur.from);
    const begin = (p) => {
      count(1);
      out.push(cur = { fill, line, from: p, segs: [], closed: false });
    };
    const add = (segs) => {
      count(segs.length);
      for (const s of segs) cur.segs.push(s);
    };
    const bend = () => {
      if (!flex) return;
      const { points, knots, last, degree } = flex;
      flex = null;
      const got = curve(d, points, knots, last, degree);
      if (!got) lacks.add('curve');
      add(got || points.slice(1).map((p) => [[p[0], p[1]]]));
    };
    for (const [type, c] of rows) {
      const rel = type.startsWith('Rel'), sx = rel ? w : 1, sy = rel ? h : 1, n = (k, by = 1) => finite(c.get(k), 0) * by, to = [n('X', sx), n('Y', sy)];
      if (type === 'SplineKnot' && flex && flex.points.length < MAX_CURVE) {
        d.spend(4);
        flex.points.push([...to, 1]);
        flex.knots.push(n('A'));
        continue;
      }
      bend();
      if (type === 'MoveTo' || type === 'RelMoveTo') {
        begin(to);
        continue;
      }
      if (type === 'Ellipse') {
        const u = [n('A') - to[0], n('B') - to[1]], v = [n('C') - to[0], n('D') - to[1]], p = (a, b) => [to[0] + u[0] * a + v[0] * b, to[1] + u[1] * a + v[1] * b], k = KAPPA;
        begin(p(1, 0));
        add([[p(1, k), p(k, 1), p(0, 1)], [p(-k, 1), p(-1, k), p(-1, 0)], [p(-1, -k), p(-k, -1), p(0, -1)], [p(k, -1), p(1, -k), p(1, 0)]]);
        cur = null;
        continue;
      }
      if (type === 'InfiniteLine') {
        lacks.add('curve');
        continue;
      }
      if (!cur) begin([0, 0]);
      const from = end();
      if (type === 'LineTo' || type === 'RelLineTo') add([[to]]);
      else if (type === 'ArcTo') add(bow(from, to, n('A')));
      else if (type === 'EllipticalArcTo' || type === 'RelEllipticalArcTo') add(arc(from, [n('A', sx), n('B', sy)], to, n('C'), finite(c.get('D'), 1)));
      else if (type === 'RelCubBezTo') add([[[n('A', sx), n('B', sy)], [n('C', sx), n('D', sy)], to]]);
      else if (type === 'RelQuadBezTo') {
        const q = [n('A', sx), n('B', sy)], third = (p) => [0, 1].map((i) => p[i] + (2 / 3) * (q[i] - p[i]));
        add([[third(from), third(to), to]]);
      } else if (type === 'PolylineTo') {
        const v = numbers(c.get('A'), d, lacks), list = [];
        if (v.length < 4) lacks.add('curve');
        for (let i = 2; i + 1 < v.length; i += 2) list.push([[v[i] * (v[0] ? 1 : w), v[i + 1] * (v[1] ? 1 : h)]]);
        add([...list, [to]]);
      } else if (type === 'NURBSTo') {
        // E: letzter Knoten, Grad, Art von x und y (0: Anteil der Größe), dann je Stützpunkt x, y, Knoten, Gewicht
        const v = numbers(c.get('E'), d, lacks), [last = 0, degree = 0, tx, ty] = v, points = [[...from, finite(c.get('D'), 1)]], knots = [n('C')];
        d.spend(v.length * 10);
        for (let i = 4; i + 3 < v.length && points.length < MAX_CURVE; i += 4) {
          points.push([v[i] * (tx ? 1 : w), v[i + 1] * (ty ? 1 : h), v[i + 3]]);
          knots.push(v[i + 2]);
        }
        const cut = points.length * 4 + 3 < v.length;
        points.push([...to, finite(c.get('B'), 1)]);
        knots.push(n('A'));
        const got = curve(d, points, knots, last, Math.round(degree));
        if (!got || cut) lacks.add('curve');
        add(got || [[to]]);
      } else if (type === 'SplineStart') flex = { points: [[...from, 1], [...to, 1]], knots: [n('B'), n('A')], last: n('C'), degree: Math.round(n('D')) };
      else {
        lacks.add('curve');
        add([[to]]);
      }
    }
    bend();
  }
  const good = out.filter((p) => p.segs.length && [p.from, ...p.segs.flat()].every((q) => q.every(Number.isFinite)));
  for (const p of good) p.closed = p.segs.flat().length > 1 && near(p.from, p.segs.at(-1).at(-1), close);
  return good;
}

// Hat ein Umriss mit Bögen Ecken, oder gehen alle Stücke glatt ineinander über?
function cornered(p) {
  const ways = [];
  let a = p.from;
  for (const s of p.segs) {
    const e = s.at(-1), first = s.length > 1 ? s[0] : e, last = s.length > 1 ? s[1] : a;
    ways.push([[first[0] - a[0], first[1] - a[1]], [e[0] - last[0], e[1] - last[1]]]);
    a = e;
  }
  const bent = ([, u], [v]) => {
    const len = Math.hypot(...u) * Math.hypot(...v);
    return len > 0 && (u[0] * v[0] + u[1] * v[1]) / len < 0.99;
  };
  return ways.some((w, i) => (i || p.closed) && bent(ways[(i || ways.length) - 1], w));
}

// Ecken gerader Umrisse abrunden (Zelle „Rounding“)
function rounded(p, r, lacks, count) {
  if (p.segs.some((s) => s.length > 1)) {
    if (cornered(p)) lacks.add('curve'); // Ecken an Bögen bleiben spitz
    return p;
  }
  count(p.segs.length * 2);
  const pts = [p.from, ...p.segs.map((s) => s[0])], ring = p.closed, list = ring ? pts.slice(0, -1) : pts;
  if (list.length < 3) return p;
  const cut = (a, b) => {
    const len = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1, k = Math.min(r, len / 2) / len;
    return [a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k];
  };
  const segs = [];
  let from = ring ? null : list[0];
  for (let i = ring ? 0 : 1; i < list.length - (ring ? 0 : 1); i++) {
    const v = list[i], a = cut(v, list[(i || list.length) - 1]), b = cut(v, list[(i + 1) % list.length]), third = (q) => [0, 1].map((x) => q[x] + (2 / 3) * (v[x] - q[x]));
    if (from) segs.push([a]);
    else from = a;
    segs.push([third(a), third(b), b]);
  }
  segs.push([ring ? from : list.at(-1)]);
  return { ...p, from, segs };
}

/* ---------------- Aussehen ---------------- */

const share = (v) => Math.max(0, Math.min(1, v));
const DASHES = { 2: [6, 3], 3: [1, 2], 4: [6, 3, 1, 3], 5: [6, 3, 1, 3, 1, 3], 6: [6, 3, 6, 3, 1, 3], 9: [12, 3], 10: [1, 1], 16: [3, 3], 23: [2, 2] };

function mix(a, b) {
  const c = (s, i) => parseInt(s.slice(i, i + 2), 16);
  return '#' + [1, 3, 5].map((i) => Math.round((c(a, i) + c(b, i)) / 2).toString(16).padStart(2, '0')).join('');
}

// Verläufe älterer Fassungen sind Füllmuster: Wo liegt die Vordergrundfarbe, als Anteil von Breite und Höhe ab unten links? Die Hintergrundfarbe liegt
// gegenüber. Bei 26 und 29 liegt sie auf beiden Seiten, ab 35 ringsum.
const SHADED = { 25: [0, 0.5], 26: [0.5, 0], 27: [1, 0.5], 28: [0.5, 1], 29: [0, 0.5], 30: [0.5, 0], 31: [0, 1], 32: [1, 1], 33: [0, 0], 34: [1, 0], 35: [0.5, 0.5], 36: [0, 1], 37: [1, 1], 38: [0, 0], 39: [1, 0], 40: [0.5, 0.5] };

function shaded(pattern, front, back, w, h) {
  const [x, y] = SHADED[pattern], from = [x * w, y * h], stops = [{ at: 0, ...front }, { at: 1, ...back }];
  if (pattern >= 35) return { stops, clear: 0, ring: [from, [from[0] + Math.hypot(w, h) / (x === 0.5 ? 2 : 1), from[1]]] };
  if (pattern === 26 || pattern === 29) return { stops: [{ at: 0, ...back }, { at: 0.5, ...front }, { at: 1, ...back }], clear: 0, line: pattern === 26 ? [[0, h / 2], [w, h / 2]] : [[w / 2, 0], [w / 2, h]] };
  return { stops, clear: 0, line: [from, [w - from[0], h - from[1]]] };
}

// lacks: „fill“ und „line“ stehen für Vereinfachtes an Fläche und Linie, „arrow“ für Pfeilspitzen
function paintOf(d, o, w, h, lacks) {
  const color = (name, or) => d.color(d.get(o, name), o, () => d.accent(o, name === 'LineColor' ? 'QuickStyleLineColor' : 'QuickStyleFillColor')) || or;
  const pattern = d.num(o, 'FillPattern', 1), line = d.num(o, 'LinePattern', 1), base = color('FillForegnd', '#ffffff');
  let fill = pattern === 0 ? null : { color: base, clear: share(d.num(o, 'FillForegndTrans')) };
  if (fill && d.num(o, 'FillGradientEnabled') === 1) {
    const stops = [];
    const part = (s) => s?.sections.get('FillGradient'), own = part(o.s), base = part(o.m);
    for (let i = 0; i < 20 && !own?.del; i++) {
      const ix = String(i), mine = own?.rows.get(ix), lent = base?.rows.get(ix);
      if (mine?.del || (!mine && (base?.del || lent?.del))) continue;
      const cell = (name) => mine?.cells.get(name) ?? lent?.cells.get(name) ?? d.styled(o, 'FillStyle', (s) => part(s)?.rows.get(ix)?.cells.get(name));
      const c = d.color(cell('GradientStopColor'), o, () => d.accent(o, 'QuickStyleFillColor'));
      if (c) stops.push({ at: share(finite(cell('GradientStopPosition'), 0)), color: c, clear: share(finite(cell('GradientStopColorTrans'), 0)) });
    }
    stops.sort((a, b) => a.at - b.at);
    const dir = d.num(o, 'FillGradientDir'), a = d.num(o, 'FillGradientAngle');
    if (stops.length > 1) {
      // Der Winkel läuft im Uhrzeigersinn, 90° ist von oben nach unten. Andere Arten als gerade laufen vom Mittelpunkt nach außen.
      const half = (Math.abs(w * Math.cos(a)) + Math.abs(h * Math.sin(a))) / 2, mid = [w / 2, h / 2], v = [Math.cos(a) * half, -Math.sin(a) * half];
      fill = { stops, clear: 0, ...(dir === 0 ? { line: [[mid[0] - v[0], mid[1] - v[1]], [mid[0] + v[0], mid[1] + v[1]]] } : { ring: [mid, [mid[0] + Math.hypot(w, h) / 2, mid[1]]] }) };
      if (dir !== 0) lacks.add('fill');
    } else lacks.add('fill');
  } else if (fill && SHADED[pattern]) {
    fill = shaded(pattern, fill, { color: color('FillBkgnd', '#ffffff'), clear: share(d.num(o, 'FillBkgndTrans')) }, w, h);
    if (pattern === 35) lacks.add('fill');
  } else if (fill && pattern > 1) {
    fill = { color: mix(base, color('FillBkgnd', '#ffffff')), clear: fill.clear }; // Muster: der mittlere Ton
    lacks.add('fill');
  }
  if (line !== 0 && d.num(o, 'LineGradientEnabled') === 1) lacks.add('line');
  if (d.num(o, 'BeginArrow') > 0 || d.num(o, 'EndArrow') > 0) lacks.add('arrow');
  return { fill, stroke: line === 0 ? null : { color: color('LineColor', '#1a1a1a'), clear: share(d.num(o, 'LineColorTrans')), width: Math.max(0, d.num(o, 'LineWeight', 0.01)), dash: line > 1 ? DASHES[line] || [4, 3] : null } };
}

/* ---------------- Eine Schablone ---------------- */

// Breite in halben Geviert: chinesische, japanische und koreanische Zeichen und Emojis sind doppelt so breit wie Buchstaben
const WIDE = '[\\u1100-\\u11ff\\u2e80-\\ua4cf\\uac00-\\ud7af\\uf900-\\ufaff\\uff00-\\uff60]|\\p{Extended_Pictographic}';
const IS_WIDE = new RegExp(WIDE, 'u'), ALL_WIDE = new RegExp(WIDE, 'gu'), TOKENS = new RegExp(`[ \\t]+|${WIDE}|(?:(?!${WIDE})[^ \\t])+`, 'gu');
const unitsOf = (s) => s.length + (IS_WIDE.test(s) ? s.replace(ALL_WIDE, '..').length - s.length : 0);

// Beschriftung wie in Visio auf die Breite ihres Textfelds umbrechen. Die Breite der Buchstaben ist geschätzt, eher schmal: Lieber eine Zeile etwas zu lang
// als ein Umbruch zu viel. Ein einzelnes Wort wird darum erst geteilt, wenn es weit übersteht.
function wrapped(text, width, size, lacks) {
  const room = width > 0 ? Math.min(MAX_LINE, Math.max(1, Math.floor(width / (size * 0.45)))) : MAX_LINE, out = [];
  for (const line of text.split('\n')) {
    let now = '', used = 0;
    const flush = () => {
      out.push(now.trimEnd());
      now = '';
      used = 0;
    };
    for (const token of line.match(TOKENS) || []) {
      const wide = unitsOf(token), blank = !token.trim();
      if (now.trim() && used + (blank ? 0 : wide) > room) flush();
      if (blank && !now && out.length) continue;
      const max = room >= 8 && wide > 2 * room ? room : MAX_LINE;
      if (wide > max) {
        const all = [...token]; // ganze Zeichen, auch seltene
        while (all.length > max) {
          now = all.splice(0, max).join('');
          flush();
          if (out.length > MAX_LINES) break;
        }
        now = all.slice(0, max).join('');
        used = now.length;
        continue;
      }
      now += token;
      used += wide;
    }
    flush();
    if (out.length > MAX_LINES) {
      lacks.push('deep');
      return out.slice(0, MAX_LINES);
    }
  }
  return out;
}

// Eingebettetes Bild einer Form: Eine Metadatei wird nachgezeichnet, alles andere entfällt. Lage im Rahmen der Form wie in Visio (ImgOffset, ImgWidth).
async function embedded(d, src, o, w, h, pic, here) {
  const path = src.rels?.get(child(src.foreign, 'Rel')?.attrs.get('id'))?.path, before = pic.items.length;
  let bytes = null;
  // Was am Bild scheitert, betrifft nur das Bild. Pixelbilder bleiben ungelesen, jedes andere wird höchstens einmal vergeblich geöffnet.
  try {
    if (src.picture) bytes = src.picture();
    else if (path && d.names.has(path) && !/\.(png|jpe?g|gif|bmp|dib|tiff?)$/i.test(path) && !d.pixels.has(path)) {
      d.pixels.add(path);
      bytes = await d.bytes(path);
      if (isEmf(bytes)) d.pixels.delete(path);
    }
  } catch (e) {
    return void pic.lacks.add(e instanceof Enough ? 'deep' : 'broken');
  }
  if (!isEmf(bytes) || !(w > 0 && h > 0)) return void pic.lacks.add('picture');
  const iw = d.num(o, 'ImgWidth', w) || w, ih = d.num(o, 'ImgHeight', h) || h, x = d.num(o, 'ImgOffsetX'), y = d.num(o, 'ImgOffsetY');
  const frame = [[0, 0], [w, 0], [w, h], [0, h]].map((p) => at(here, p)), whole = x > -w * 0.002 && y > -h * 0.002 && x + iw < w * 1.002 && y + ih < h * 1.002;
  let left = Math.min(PICTURE, d.pictureWork), parts = MAX_PICTURE_PARTS;
  const spend = (n) => {
    d.pictureWork -= n;
    if ((left -= n) < 0) throw new Enough();
  };
  try {
    drawEmf(bytes, {
      box: mul(here, [iw, 0, 0, -ih, x, y + ih]),
      clip: whole ? null : { paths: [{ from: frame[0], segs: frame.slice(1).map((p) => [p]), closed: true }], rule: 'nonzero', box: spanOf(frame), up: null },
      out: (it) => {
        if (pic.items.length > 40000) throw new Enough();
        pic.items.push(it.glyphs ? lettering(it) : { ...it, fine: true });
      },
      lacks: pic.lacks, spend, part: (n) => {
        spend(n * 4);
        if ((parts -= n) < 0) throw new Enough();
      },
    });
  } catch (e) {
    if (!(e instanceof Enough)) throw e;
    pic.items.length = before;
    pic.lacks.add('deep');
  }
  return undefined;
}

// Beschriftung aus einer Metadatei: eine Zeile an ihrer Grundlinie
function lettering({ glyphs, at: mid, dir, flipped, size, color, clear, clip, bold, italic, face, align }) {
  const font = /courier|consolas|mono/i.test(face) ? 'mono' : /times|georgia|garamond|serif(?<!sans.?serif)/i.test(face) ? 'serif' : 'sans';
  // Gespiegeltes bleibt lesbar wie bei Formen und nimmt denselben Platz ein
  let deg = (-Math.atan2(dir[1], dir[0]) * 180) / Math.PI;
  const turned = flipped && Math.abs(deg) > 90;
  if (turned) deg -= Math.sign(deg) * 180;
  return { text: [glyphs], mid, deg, size, x: 0, y: (flipped && !turned ? -0.25 : -0.95) * size, color, clear, clip, look: { align: turned ? { left: 'right', right: 'left' }[align] || align : align, bold, italic, font } };
}

const spanOf = (pts) => {
  const b = [Infinity, Infinity, -Infinity, -Infinity];
  for (const [x, y] of pts) {
    if (x < b[0]) b[0] = x;
    if (y < b[1]) b[1] = y;
    if (x > b[2]) b[2] = x;
    if (y > b[3]) b[3] = y;
  }
  return b;
};

// Sammelt die Teile einer Form und alles darin. up: Matrix der umgebenden Gruppe (Zoll, Ursprung unten links)
async function draw(d, node, pic, up, master = null, trail = [], depth = 0) {
  d.spend(50);
  if (depth > LIMITS.nested || pic.items.length > 20000) return void pic.lacks.add('deep');
  const s = node.cells ? node : d.sheet(node, pic.rels);
  if (s.attrs.get('Del') === '1') return undefined;
  const own = d.masters.get(s.attrs.get('Master')), from = own || master, m = own ? own.byId?.get(s.attrs.get('MasterShape')) || own.top?.[0] : master?.byId?.get(s.attrs.get('MasterShape'));
  const o = { s, m: m === s ? null : m || null };
  if (own?.broken) pic.lacks.add('broken'); // eine andere Schablone, die nicht zu lesen war
  const on = String(d.get(o, 'LayerMember') || '').slice(0, 4000), layers = on.split(';').filter(Boolean);
  d.spend(on.length / 4);
  if (layers.length && layers.every((l) => pic.hidden.has(l))) return undefined;
  const w = Math.abs(d.num(o, 'Width')), h = Math.abs(d.num(o, 'Height')), turn = d.num(o, 'Angle'), cos = Math.cos(turn), sin = Math.sin(turn);
  const fx = d.num(o, 'FlipX') ? -1 : 1, fy = d.num(o, 'FlipY') ? -1 : 1, lx = d.num(o, 'LocPinX', w / 2), ly = d.num(o, 'LocPinY', h / 2);
  const here = mul(up, mul([cos, sin, -sin, cos, d.num(o, 'PinX'), d.num(o, 'PinY')], [fx, 0, 0, fy, -fx * lx, -fy * ly]));
  const place = (p) => at(here, p);

  if (s.foreign || o.m?.foreign) await embedded(d, s.foreign ? s : o.m, o, w, h, pic, here);
  else {
    const look = paintOf(d, o, w, h, new Set()), round = d.num(o, 'Rounding'), lacks = new Set();
    if (s.bent || o.m?.bent) lacks.add('curve');
    const paths = subpaths(d, o, w, h, lacks, pic).map((p) => (round > 0 ? rounded(p, round, lacks, (n) => tally(d, pic, n)) : p)).map((p) => ({ ...p, from: place(p.from), segs: p.segs.map((g) => g.map(place)) }));
    const filled = look.fill ? paths.filter((p) => p.fill && p.closed) : [], drawn = look.stroke ? paths.filter((p) => p.line) : [];
    if (filled.length || drawn.length) {
      paintOf(d, o, w, h, lacks); // Hinweise zum Aussehen nur, wenn etwas zu sehen ist
      const seen = { arrow: drawn.some((p) => !p.closed) && 'arrow', fill: filled.length > 0 && 'pattern', line: drawn.length > 0 && 'pattern' };
      for (const l of lacks) if (seen[l] ?? l) pic.lacks.add(seen[l] ?? l);
      const fill = filled.length ? { ...look.fill, ...(look.fill.line ? { line: look.fill.line.map(place) } : {}), ...(look.fill.ring ? { ring: look.fill.ring.map(place) } : {}) } : null;
      // Überlappende Teile einer Form sind Löcher. Flächen und Linien nur zusammen, wenn sie dieselben Teile haben.
      if (filled.length === drawn.length && filled.every((p, i) => p === drawn[i])) pic.items.push({ paths: filled, fill, stroke: look.stroke });
      else {
        if (filled.length) pic.items.push({ paths: filled, fill, stroke: null });
        if (drawn.length) pic.items.push({ paths: drawn, fill: null, stroke: look.stroke });
      }
    } else if (lacks.has('curve') && (look.fill || look.stroke)) pic.lacks.add('curve'); // Der ganze Umriss ist entfallen
  }

  const lent = !s.kids && o.m?.kids ? o.m : null, loop = !!lent && trail.includes(lent);
  if (!loop) for (const k of lent ? d.borrowed(lent, lent.rels) : s.loan && s.kids ? d.borrowed(s, s.loan) : s.kids || []) await draw(d, k, pic, here, from, lent ? [...trail, lent] : trail, depth + 1);

  const t = d.text(o);
  if ((s.text ? s : o.m)?.lost && d.num(o, 'HideText') !== 1) pic.lacks.add('text');
  if (!t) return undefined;
  const tw = d.num(o, 'TxtWidth', w), th = d.num(o, 'TxtHeight', h), a = d.num(o, 'TxtAngle'), dx = tw / 2 - d.num(o, 'TxtLocPinX', tw / 2), dy = th / 2 - d.num(o, 'TxtLocPinY', th / 2);
  const mid = place([d.num(o, 'TxtPinX', w / 2) + dx * Math.cos(a) - dy * Math.sin(a), d.num(o, 'TxtPinY', h / 2) + dx * Math.sin(a) + dy * Math.cos(a)]);
  const size = t.look.fontSize / 96, lacks = t.look.runs || t.mixed ? ['font'] : [], lines = wrapped(t.text, tw, size, lacks), { align, valign } = t.look;
  let deg = (-Math.atan2(here[1] * Math.cos(a) + here[3] * Math.sin(a), here[0] * Math.cos(a) + here[2] * Math.sin(a)) * 180) / Math.PI;
  if (here[0] * here[3] - here[1] * here[2] < 0 && Math.abs(deg) > 90) deg -= Math.sign(deg) * 180; // Gespiegelte Formen behalten lesbare Schrift
  pic.items.push({ text: lines, lacks, mid, deg, size, x: align === 'left' ? -tw / 2 : align === 'right' ? tw / 2 : 0, y: valign === 'top' ? -th / 2 : valign === 'bottom' ? th / 2 - lines.length * size * 1.2 : (-lines.length * size * 1.2) / 2, color: t.color || '#1a1a1a', look: t.look });
  return undefined;
}

// Rahmen um alles Sichtbare, Kurven an ihren Stützstellen gemessen
function boundsOf(items) {
  let [x1, y1, x2, y2] = [Infinity, Infinity, -Infinity, -Infinity];
  const take = ([x, y], by = 0) => {
    if (x - by < x1) x1 = x - by;
    if (x + by > x2) x2 = x + by;
    if (y - by < y1) y1 = y - by;
    if (y + by > y2) y2 = y + by;
  };
  for (const it of items) {
    if (it.box) {
      take([it.box[0], it.box[1]]);
      take([it.box[2], it.box[3]]);
      continue;
    }
    if (it.text) {
      const wide = Math.max(...it.text.map(unitsOf)) * it.size * 0.55, x = it.x - (it.look.align === 'left' ? 0 : it.look.align === 'right' ? wide : wide / 2), r = (-it.deg * Math.PI) / 180;
      for (const [px, py] of [[x, it.y], [x + wide, it.y], [x, it.y + it.text.length * it.size * 1.2], [x + wide, it.y + it.text.length * it.size * 1.2]]) take([it.mid[0] + px * Math.cos(r) + py * Math.sin(r), it.mid[1] + px * Math.sin(r) - py * Math.cos(r)]);
      continue;
    }
    const by = it.stroke ? it.stroke.width / 2 : 0;
    for (const p of it.paths) {
      let a = p.from;
      take(a, by);
      for (const g of p.segs) {
        if (g.length === 3) for (let t = 0.1; t < 0.95; t += 0.1) take([0, 1].map((i) => (1 - t) ** 3 * a[i] + 3 * (1 - t) ** 2 * t * g[0][i] + 3 * (1 - t) * t * t * g[1][i] + t ** 3 * g[2][i]), by);
        a = g.at(-1);
        take(a, by);
      }
    }
  }
  return [x1, y1, x2, y2];
}

// Beschriftungen neben der Zeichnung gehören nicht ins Symbol: Auf dem Board steht der Text an der Form. Nur Text allein ist keine Zeichnung.
function withoutCaptions(items) {
  const shapes = items.filter((it) => it.paths);
  if (!shapes.length) return [];
  const [x1, y1, x2, y2] = boundsOf(shapes);
  return items.filter((it) => {
    if (it.paths) return true;
    const [a, b, c, d] = boundsOf([it]), x = (a + c) / 2, y = (b + d) / 2;
    return x > x1 && x < x2 && y > y1 && y < y2;
  });
}

// Teile mit Ausschnitt: was ganz außerhalb liegt, entfällt, und Ausschnitte, die nichts abschneiden, auch
function trimmed(items) {
  const cut = (a, b) => [Math.max(a[0], b[0]), Math.max(a[1], b[1]), Math.min(a[2], b[2]), Math.min(a[3], b[3])], known = new Map();
  // Ein Rechteck längs der Achsen schneidet nichts ab, was in ihm liegt
  const upright = (c) => {
    if (!known.has(c)) known.set(c, c.paths.length === 1 && c.paths[0].segs.length >= 3 && c.paths[0].segs.length <= 4 && [c.paths[0].from, ...c.paths[0].segs.map((g) => g.at(-1))].every((p, i, all) => c.paths[0].segs.every((g) => g.length === 1) && (!i || Math.min(Math.abs(p[0] - all[i - 1][0]), Math.abs(p[1] - all[i - 1][1])) < 1e-6)));
    return known.get(c);
  };
  const out = [];
  for (const it of items) {
    if (!it.clip && !it.fine) {
      out.push(it);
      continue;
    }
    const all = boundsOf([it]), eps = 0.002 * Math.max(all[2] - all[0], all[3] - all[1]);
    let box = all;
    const keep = [];
    for (let c = it.clip; c; c = c.up) {
      if (!c.paths.length) box = [1, 1, 0, 0];
      if (c.box) box = cut(box, c.box);
      if (!(c.box && upright(c) && c.box[0] <= all[0] + eps && c.box[1] <= all[1] + eps && c.box[2] >= all[2] - eps && c.box[3] >= all[3] - eps)) keep.push(c);
    }
    if (box[2] < box[0] || box[3] < box[1]) continue;
    out.push({ ...it, box, clips: keep });
  }
  return out;
}

const same = (a, b) => a === b || (a.length === b.length && a.every((v, i) => v === b[i]));
const samePaths = (a, b) => a.length === b.length && a.every((p, i) => p.closed === b[i].closed && same(p.from, b[i].from) && p.segs.length === b[i].segs.length && p.segs.every((g, j) => g.length === b[i].segs[j].length && g.every((q, k) => same(q, b[i].segs[j][k]))));

// Metadateien zeichnen Fläche und Linie nacheinander und Gleiches in vielen kleinen Stücken. Zusammengefasst passt die Zeichnung in weniger Elemente.
function joined(items) {
  const out = [];
  for (const it of items) {
    const old = out.at(-1);
    if (it.fine && old?.fine && it.paths && old.paths && same(it.clips, old.clips)) {
      if (old.fill && !old.stroke && it.stroke && !it.fill && !old.many && samePaths(old.paths, it.paths)) {
        out[out.length - 1] = { ...old, stroke: it.stroke, box: spanOf([it.box.slice(0, 2), it.box.slice(2), old.box.slice(0, 2), old.box.slice(2)]) };
        continue;
      }
      const alike = it.rule === old.rule && it.fill?.color === old.fill?.color && it.fill?.clear === old.fill?.clear && !it.fill?.stops && !old.fill?.stops && JSON.stringify(it.stroke) === JSON.stringify(old.stroke);
      const parts = old.many || [old.box];
      if (alike && parts.length < 300 && parts.every((b) => b[2] <= it.box[0] || b[0] >= it.box[2] || b[3] <= it.box[1] || b[1] >= it.box[3])) {
        out[out.length - 1] = { ...old, paths: old.paths.length > 1 && old.many ? old.paths : [...old.paths], many: [...parts, it.box], box: spanOf([it.box.slice(0, 2), it.box.slice(2), old.box.slice(0, 2), old.box.slice(2)]) };
        for (const p of it.paths) out.at(-1).paths.push(p);
        continue;
      }
    }
    out.push(it);
  }
  return out;
}

const num = (v) => String(Math.round(v * 1000) / 1000 + 0);
const TIGHT = Symbol('zu groß für diese Stufe');

// Genauigkeit in Stufen: Passt die Zeichnung so nicht, wird gröber gerundet, und Teile unter small (Anteil der Seite in Prozent) entfallen
const LEVELS = [{ digits: 3, small: 0, shades: 3 }, { digits: 2, small: 0.08, shades: 5 }, { digits: 2, small: 0.3, shades: 8, loss: true }, { digits: 1, small: 0.8, shades: 16, loss: true }];

function svgOf(items, d, lacks) {
  if (!items.length) return null;
  const fine = items.some((it) => it.fine);
  if (fine) {
    items = joined(trimmed(items));
  }
  for (const level of fine ? LEVELS : LEVELS.slice(0, 1)) {
    const got = written(items, d, fine ? level : null);
    if (got === TIGHT) continue;
    if (level.loss) lacks.add('detail');
    return got;
  }
  throw new Enough();
}

// Verläufe in Metadateien haben oft Dutzende Zwischenfarben auf einer Geraden. Es bleiben die, ohne die sich eine Farbe um mehr als off Stufen änderte.
const spared = new WeakMap(); // Viele Flächen teilen sich einen Verlauf
function sparse(stops, off) {
  if (stops.length < 3) return stops;
  if (!spared.has(stops)) spared.set(stops, new Map());
  const known = spared.get(stops);
  if (known.has(off)) return known.get(off);
  const list = stops.map((s) => [s.at, ...[1, 3, 5].map((i) => parseInt(s.color.slice(i, i + 2), 16)), s.clear * 255]), keep = new Set([0, list.length - 1]), todo = [[0, list.length - 1]];
  while (todo.length) {
    const [a, b] = todo.pop(), span = list[b][0] - list[a][0];
    let worst = off, at = 0;
    for (let i = a + 1; i < b; i++) {
      const t = span > 0 ? (list[i][0] - list[a][0]) / span : 0;
      for (let c = 1; c < 5; c++) {
        const by = Math.abs(list[i][c] - list[a][c] - (list[b][c] - list[a][c]) * t);
        if (by > worst) [worst, at] = [by, i];
      }
    }
    if (at) {
      keep.add(at);
      todo.push([a, at], [at, b]);
    }
  }
  known.set(off, stops.filter((_, i) => keep.has(i)));
  return known.get(off);
}

// Kürzt einen Umriss an Ort und Stelle: Fast gerade Kurven werden Strecken, Stützpunkte, die um weniger als off abweichen, entfallen
function thinned(from, segs, off) {
  const away = (p, a, b) => {
    const x = b[0] - a[0], y = b[1] - a[1], len = Math.hypot(x, y);
    return len < 1e-9 ? Math.hypot(p[0] - a[0], p[1] - a[1]) : Math.abs((p[0] - a[0]) * y - (p[1] - a[1]) * x) / len;
  };
  let a = from, kept = 0, skipped = [];
  for (let i = 0; i < segs.length; i++) {
    let g = segs[i];
    if (g.length === 3 && away(g[0], a, g[2]) < off && away(g[1], a, g[2]) < off && Math.hypot(g[2][0] - a[0], g[2][1] - a[1]) > off) g = [g[2]];
    const next = segs[i + 1];
    // Ein Punkt zwischen zwei Strecken entfällt, wenn er und die vor ihm entfallenen nahe an der neuen Strecke liegen
    if (g.length === 1 && next?.length === 1 && skipped.length < 20 && [...skipped, g[0]].every((p) => away(p, a, next[0]) < off && (p[0] - a[0]) * (next[0][0] - a[0]) + (p[1] - a[1]) * (next[0][1] - a[1]) >= 0 && Math.hypot(p[0] - a[0], p[1] - a[1]) <= Math.hypot(next[0][0] - a[0], next[0][1] - a[1]) + off)) {
      skipped.push(g[0]);
      continue;
    }
    segs[kept++] = g;
    a = g.at(-1);
    skipped = [];
  }
  segs.length = kept;
}

// Umriss mit Abständen statt Koordinaten: kürzer, und Rundungsfehler summieren sich nicht, weil jeder Abstand vom gerundeten Punkt zählt
function traced(paths, map, { digits, small }) {
  const f = 10 ** digits, r = (v) => Math.round(v * f), out = [];
  const say = (list) => {
    let s = '';
    for (const v of list) {
      const t = String(v / f + 0);
      s += s && !t.startsWith('-') ? ' ' + t : t;
    }
    return s;
  };
  for (const p of paths) {
    const from = map(p.from), segs = p.segs.map((g) => g.map(map));
    if (small) {
      thinned(from, segs, small / 4);
      const b = spanOf([from, ...segs.map((g) => g.at(-1))]);
      if (b[2] - b[0] < small && b[3] - b[1] < small) continue;
    }
    let now = [r(from[0]), r(from[1])], last = '';
    out.push(`M${say(now)}`);
    for (const g of segs) {
      const q = g.map((x) => [r(x[0]) - now[0], r(x[1]) - now[1]]), end = q.at(-1);
      if (q.every((x) => !x[0] && !x[1])) continue;
      const c = g.length === 3 ? 'c' : 'l', t = say(q.flat());
      out.push(c === last ? (t.startsWith('-') ? t : ' ' + t) : c + t);
      last = c;
      now = [now[0] + end[0], now[1] + end[1]];
    }
    if (p.closed) out.push('Z');
  }
  return out.join('');
}

function written(items, d, level) {
  const [x1, y1, x2, y2] = boundsOf(items), w = x2 - x1, h = y2 - y1, side = Math.max(w, h);
  if (!(side > 1e-6 && side < 1e6)) return null;
  const k = SIDE / side, W = Math.max(2, w * k), H = Math.max(2, h * k), left = (W - w * k) / 2, top = (H - h * k) / 2;
  const map = ([x, y]) => [(x - x1) * k + left, (y2 - y) * k + top], p = (q) => map(q).map(num).join(' '), pair = (q, x, y) => map(q).map((v, i) => `${[x, y][i]}="${num(v)}"`).join(' ');
  const defs = [], body = [], ids = new Map(), op = (name, clear) => (clear > 0 ? ` ${name}="${num(1 - clear)}"` : '');
  let size = 0, nodes = 3, group = [];
  const say = (s, to = body, n = 1) => {
    size += s.length;
    nodes += n;
    if (level && (size > MAX_KEEP || nodes > MAX_NODES)) throw TIGHT;
    if (size > MAX_SVG || (d.written += s.length) > MAX_ALL) throw new Enough();
    to.push(s);
  };
  // Gleiche Verläufe und Ausschnitte nur einmal
  const define = (tag, attrs, inner, n) => {
    const key = tag + attrs + inner;
    if (!ids.has(key)) {
      const id = 'g' + ids.size;
      ids.set(key, id);
      say(`<${tag} id="${id}"${attrs}>${inner}</${tag}>`, defs, n);
    }
    return ids.get(key);
  };
  const outline = (paths) => (level ? traced(paths, map, level) : paths.map((q) => `M${p(q.from)}${q.segs.map((g) => (g.length === 3 ? 'C' : 'L') + g.map(p).join(' ')).join('')}${q.closed ? 'Z' : ''}`).join(''));
  // Ausschnitte gelten für alle folgenden Teile mit denselben. Jeder wird je Stufe nur einmal umgerechnet, auch wenn sie sich abwechseln.
  const refs = new Map(), cuts = new Map(), cut = (c) => {
    if (!cuts.has(c)) cuts.set(c, traced(c.paths, map, { digits: Math.max(2, level.digits), small: 0 }) || 'M0 0Z');
    return cuts.get(c);
  };
  const enter = (clips) => {
    if (same(clips, group)) return;
    if (group.length) say('</g>', body, 0);
    group = clips;
    if (!clips.length) return;
    let ref = '';
    for (const c of [...clips].reverse()) {
      const known = refs.get(c) || refs.set(c, new Map()).get(c);
      if (!known.has(ref)) known.set(ref, ` clip-path="url(#${define('clipPath', ref, `<path d="${cut(c)}"${c.rule === 'evenodd' ? ' clip-rule="evenodd"' : ''}/>`, 2)})"`);
      ref = known.get(ref);
    }
    say(`<g${ref}>`);
  };
  const before = d.written;
  try {
    for (const it of items) {
      if (level) enter(it.clips || []);
      if (it.text) {
        const { look } = it, px = it.size * k, font = look.font === 'serif' ? 'serif' : look.font === 'mono' ? 'monospace' : 'sans-serif';
        if (it.clear !== undefined && px < (level?.small || 0) * 2) continue;
        say(`<text transform="translate(${p(it.mid)}) rotate(${num(it.deg)})" font-family="${font}" font-size="${num(px)}" fill="${it.color}"${op('fill-opacity', it.clear)} text-anchor="${{ left: 'start', right: 'end' }[look.align] || 'middle'}"${look.bold ? ' font-weight="bold"' : ''}${look.italic ? ' font-style="italic"' : ''}>${it.text.map((l, i) => (l.trim() ? `<tspan x="${num(it.x * k)}" y="${num(it.y * k + (i * 1.2 + 0.95) * px)}">${esc(l)}</tspan>` : '')).join('')}</text>`, body, 1 + it.text.length);
        continue;
      }
      const path = outline(it.paths);
      if (!path) continue;
      let fill = 'none', more = '';
      if (it.fill?.stops) {
        const list = level ? sparse(it.fill.stops, level.shades) : it.fill.stops, stops = list.map((s) => `<stop offset="${num(s.at)}" stop-color="${s.color}"${op('stop-opacity', s.clear)}/>`).join(''), n = 1 + list.length, unit = ' gradientUnits="userSpaceOnUse"';
        if (it.fill.disc) fill = define('radialGradient', `${unit} cx="0" cy="0" r="1" gradientTransform="matrix(${mul([k, 0, 0, -k, left - x1 * k, top + y2 * k], it.fill.disc).map((v) => String(Math.round(v * 1e5) / 1e5 + 0)).join(' ')})"`, stops, n);
        else if (it.fill.line) fill = define('linearGradient', `${unit} ${pair(it.fill.line[0], 'x1', 'y1')} ${pair(it.fill.line[1], 'x2', 'y2')}${beyond(it) ? ` spreadMethod="${it.fill.spread}"` : ''}`, stops, n);
        else fill = define('radialGradient', `${unit} ${pair(it.fill.ring[0], 'cx', 'cy')} r="${num(Math.hypot(it.fill.ring[1][0] - it.fill.ring[0][0], it.fill.ring[1][1] - it.fill.ring[0][1]) * k)}"`, stops, n);
        fill = `url(#${fill})`;
      } else if (it.fill) {
        fill = it.fill.color;
        more += op('fill-opacity', it.fill.clear);
      }
      if (it.stroke) {
        const wide = Math.max(it.fine ? 0.04 : 0.15, it.stroke.width * k); // Haarlinien bleiben sichtbar
        more += ` stroke="${it.stroke.color}" stroke-width="${num(wide)}" stroke-linejoin="${it.stroke.join || 'round'}" stroke-linecap="${it.stroke.cap || 'round'}"${op('stroke-opacity', it.stroke.clear)}${it.stroke.dash ? ` stroke-dasharray="${it.stroke.dash.map((v) => num(v * wide)).join(' ')}"` : ''}`;
      }
      say(`<path d="${path}" fill="${fill}"${fill === 'none' || it.rule === 'nonzero' ? '' : ' fill-rule="evenodd"'}${more}/>`);
    }
    if (level) enter([]);
  } catch (e) {
    if (e !== TIGHT) throw e;
    d.written = before;
    return TIGHT;
  }
  return body.length ? `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${num(W)} ${num(H)}">${defs.length ? `<defs>${defs.join('')}</defs>` : ''}${body.join('')}</svg>` : null;
}

// Reicht die Fläche merklich über ihren Verlauf hinaus? Nur dann wiederholt er sich, sonst zeigte der Rand durch Rundung die falsche Farbe.
function beyond({ paths, fill: { line: [a, b], spread } }) {
  if (!spread) return false;
  const v = [b[0] - a[0], b[1] - a[1]], q = v[0] ** 2 + v[1] ** 2, off = (p) => {
    const t = ((p[0] - a[0]) * v[0] + (p[1] - a[1]) * v[1]) / q;
    return t < -0.03 || t > 1.03;
  };
  return paths.some((p) => off(p.from) || p.segs.some((g) => off(g.at(-1))));
}

const LACKS = {
  picture: () => T('Enthält ein eingebettetes Bild, das sich nicht übernehmen lässt.'),
  pattern: () => T('Muster oder Verlauf vereinfacht.'),
  arrow: () => T('Pfeilspitzen fehlen.'),
  curve: () => T('Einzelne Kurven vereinfacht.'),
  deep: () => T('Zu umfangreich, Teile fehlen.'),
  font: () => T('Schrift vereinfacht.'),
  broken: () => T('Der Inhalt ist beschädigt.'),
  detail: () => T('Sehr feine Einzelheiten fehlen.'),
  clip: () => T('Ausschnitte vereinfacht.'),
  text: () => T('Einzelne Beschriftungen fehlen.'),
  part: () => T('Einzelne Teile fehlen.'),
};
export const lackText = (l) => LACKS[l]?.() || l;

// Visio hängt an Kopien einen Zähler („Router.12“), Fassungen wie „OpenShift 4.12“ gehören zum Namen
const nameOf = (a) => (String(a.get('Name') || '').trim() || String(a.get('NameU') || '').trim()).slice(0, 200).replace(/([^\d\s.])\.\d+$/, '$1').slice(0, 80).trim();

/**
 * Liest eine Schablonendatei. Liefert { items: [{ name, tags, svg, lacks }], skipped }: svg ist null, wenn nichts Zeichenbares darin ist (lacks sagt,
 * ob es am eingebetteten Bild liegt). skipped: Schablonen über der Höchstzahl. tick() bekommt der Aufrufer zwischendurch, damit die Seite bedienbar bleibt.
 */
export async function readStencil(buffer, tick = async () => {}) {
  if (buffer.byteLength > LIMITS.file) throw tooLarge();
  let d;
  try {
    d = isOld(buffer) ? new OldDrawing(buffer) : new Drawing(await readZip(buffer, LIMITS.zip));
    Object.assign(d, { work: WORK, written: 0, pictureWork: PICTURES, pixels: new Set() });
    await d.basics();
  } catch (e) {
    throw e instanceof Enough || e.message === TOO_BIG ? tooLarge() : e;
  }
  const all = [...d.masters.values()].filter((m) => m.node.attrs.get('Hidden') !== '1'), items = [];
  let rest = Date.now();
  for (const [i, m] of all.slice(0, MAX_MASTERS).entries()) {
    if (Date.now() - rest > 40) {
      await tick(i, all.length);
      rest = Date.now();
    }
    const pic = { items: [], parts: 0, lacks: new Set(), rels: null, hidden: new Set() }, item = { name: nameOf(m.node.attrs) || 'Symbol', tags: '', svg: null, lacks: [] };
    items.push(item);
    try {
      await d.useMasters([{ name: 'Shape', attrs: new Map([['Master', m.node.attrs.get('ID')]]), kids: [] }], true);
      const node = child(m.node, 'PageSheet'), page = m.page || (node && d.sheet(node));
      item.tags = String(page?.cells.get('ShapeKeywords') || '').replace(/[,;\s]+/g, ' ').slice(0, 300).trim();
      pic.hidden = new Set([...(page?.sections.get('Layer')?.rows || [])].filter(([, r]) => r.cells.get('Visible') === '0').map(([k]) => k));
      if (m.broken || m.partial) pic.lacks.add('broken');
      if (d.flawed) pic.lacks.add('part');
      for (const s of m.top || []) await draw(d, s, pic, [1, 0, 0, 1, 0, 0]);
      const kept = withoutCaptions(pic.items);
      for (const it of kept) for (const l of it.lacks || []) pic.lacks.add(l);
      item.svg = svgOf(kept, d, pic.lacks);
    } catch (e) {
      // Eine Schablone ohne lesbaren Inhalt hält die übrigen nicht auf; ist das Budget der Datei verbraucht, bleiben die restlichen leer
      pic.lacks.add(e instanceof Enough ? 'deep' : 'broken');
    }
    item.lacks = [...pic.lacks];
  }
  return { items, skipped: Math.max(0, all.length - MAX_MASTERS) };
}
