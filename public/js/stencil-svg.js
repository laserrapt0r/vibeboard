// Visio-Schablonen (.vssx) als SVG: je Schablone (Master) eine Zeichnung, für den Import von Formenpaketen in der Administration (stencil-import.js).
// Gelesen wird mit demselben Leser und denselben Grenzen wie Visio-Zeichnungen (vsdx-import.js): Die Datei gilt als feindlich. Ins SVG kommen nur
// Zahlen, geprüfte Farben und maskierter Text; der Server bereinigt es danach wie jede andere Datei (lib/svg-clean.js).
//
// Anders als beim Import auf ein Board zählt hier der genaue Umriss: Bögen und Splines werden zu Bézierkurven. Eingebettete Bilder (Bitmap, EMF)
// lassen sich nicht übernehmen, denn Formenpakete enthalten nur Vektorgrafik. Was fehlt oder vereinfacht ist, steht je Zeichnung in lacks.
import { T } from './i18n.js';
import { readZip, TOO_BIG } from './zip.js';
import { Drawing, Enough, LIMITS, finite, mul, tooLarge } from './vsdx-import.js';
import './text-runs.js'; // für Texte in vsdx-import.js; die Administration lädt es sonst nicht

const { children, child } = globalThis.XmlTree;

export const MAX_MASTERS = 3000; // so viele Symbole fasst ein Paket
const WORK = 12000000; // Rechenschritte je Datei: Jede Schablone wird einmal gezeichnet
const SIDE = 100; // längere Seite der fertigen Zeichnung
const MAX_SVG = 512 * 1024; // Gleiche Grenze in lib/svg-clean.js
const MAX_PARTS = 50000; // Linien- und Kurvenstücke je Zeichnung; mehr passt nicht in MAX_SVG
const MAX_ALL = 64 * 1024 * 1024; // alle Zeichnungen einer Datei zusammen
const MAX_CURVE = 1000; // Stützpunkte eines Splines
const MAX_LIST = 400000; // Zeichen einer Punktliste
const MAX_LINES = 50, MAX_LINE = 200; // Beschriftung; Zeichen je Zeile wie in lib/svg-clean.js
const KAPPA = 0.5522847498307936;

const at = (m, [x, y]) => [m[0] * x + m[2] * y + m[4], m[1] * x + m[3] * y + m[5]];
const near = (a, b, d) => Math.abs(a[0] - b[0]) <= d && Math.abs(a[1] - b[1]) <= d;
const esc = (s) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);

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
  } else if (fill && pattern > 1) {
    fill = { color: mix(base, color('FillBkgnd', '#ffffff')), clear: fill.clear }; // Muster und Verläufe älterer Fassungen: der mittlere Ton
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

// Sammelt die Teile einer Form und alles darin. up: Matrix der umgebenden Gruppe (Zoll, Ursprung unten links)
function draw(d, node, pic, up, master = null, trail = [], depth = 0) {
  d.spend(50);
  if (depth > LIMITS.nested || pic.items.length > 20000) return void pic.lacks.add('deep');
  const s = node.cells ? node : d.sheet(node, pic.rels);
  if (s.attrs.get('Del') === '1') return undefined;
  const own = d.masters.get(s.attrs.get('Master')), from = own || master, m = own ? own.top?.[0] : master?.byId?.get(s.attrs.get('MasterShape'));
  const o = { s, m: m === s ? null : m || null };
  if (own?.broken) pic.lacks.add('broken'); // eine andere Schablone, die nicht zu lesen war
  const on = String(d.get(o, 'LayerMember') || '').slice(0, 4000), layers = on.split(';').filter(Boolean);
  d.spend(on.length / 4);
  if (layers.length && layers.every((l) => pic.hidden.has(l))) return undefined;
  const w = Math.abs(d.num(o, 'Width')), h = Math.abs(d.num(o, 'Height')), turn = d.num(o, 'Angle'), cos = Math.cos(turn), sin = Math.sin(turn);
  const fx = d.num(o, 'FlipX') ? -1 : 1, fy = d.num(o, 'FlipY') ? -1 : 1, lx = d.num(o, 'LocPinX', w / 2), ly = d.num(o, 'LocPinY', h / 2);
  const here = mul(up, mul([cos, sin, -sin, cos, d.num(o, 'PinX'), d.num(o, 'PinY')], [fx, 0, 0, fy, -fx * lx, -fy * ly]));
  const place = (p) => at(here, p);

  if (s.foreign || o.m?.foreign) pic.lacks.add('picture');
  else {
    const look = paintOf(d, o, w, h, new Set()), round = d.num(o, 'Rounding'), lacks = new Set();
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
  if (!loop) for (const k of lent ? d.borrowed(lent, lent.rels) : s.loan && s.kids ? d.borrowed(s, s.loan) : s.kids || []) draw(d, k, pic, here, from, lent ? [...trail, lent] : trail, depth + 1);

  const t = d.text(o);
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

const num = (v) => String(Math.round(v * 1000) / 1000 + 0);

function svgOf(items, d) {
  if (!items.length) return null;
  const [x1, y1, x2, y2] = boundsOf(items), w = x2 - x1, h = y2 - y1, side = Math.max(w, h);
  if (!(side > 1e-6 && side < 1e6)) return null;
  const k = SIDE / side, W = Math.max(2, w * k), H = Math.max(2, h * k), left = (W - w * k) / 2, top = (H - h * k) / 2;
  const p = ([x, y]) => `${num((x - x1) * k + left)} ${num((y2 - y) * k + top)}`, pair = (q, x, y) => p(q).split(' ').map((v, i) => `${[x, y][i]}="${v}"`).join(' ');
  const defs = [], body = [], op = (name, clear) => (clear > 0 ? ` ${name}="${num(1 - clear)}"` : '');
  let size = 0;
  const say = (s, to = body) => {
    size += s.length;
    if (size > MAX_SVG || (d.written += s.length) > MAX_ALL) throw new Enough();
    to.push(s);
  };
  for (const it of items) {
    if (it.text) {
      const { look } = it, px = it.size * k, font = look.font === 'serif' ? 'serif' : look.font === 'mono' ? 'monospace' : 'sans-serif';
      say(`<text transform="translate(${p(it.mid)}) rotate(${num(it.deg)})" font-family="${font}" font-size="${num(px)}" fill="${it.color}" text-anchor="${{ left: 'start', right: 'end' }[look.align] || 'middle'}"${look.bold ? ' font-weight="bold"' : ''}${look.italic ? ' font-style="italic"' : ''}>${it.text.map((l, i) => (l.trim() ? `<tspan x="${num(it.x * k)}" y="${num(it.y * k + (i * 1.2 + 0.95) * px)}">${esc(l)}</tspan>` : '')).join('')}</text>`);
      continue;
    }
    let fill = 'none', more = '';
    if (it.fill?.stops) {
      const id = 'g' + defs.length, stops = it.fill.stops.map((s) => `<stop offset="${num(s.at)}" stop-color="${s.color}"${op('stop-opacity', s.clear)}/>`).join('');
      if (it.fill.line) say(`<linearGradient id="${id}" gradientUnits="userSpaceOnUse" ${pair(it.fill.line[0], 'x1', 'y1')} ${pair(it.fill.line[1], 'x2', 'y2')}>${stops}</linearGradient>`, defs);
      else say(`<radialGradient id="${id}" gradientUnits="userSpaceOnUse" ${pair(it.fill.ring[0], 'cx', 'cy')} r="${num(Math.hypot(it.fill.ring[1][0] - it.fill.ring[0][0], it.fill.ring[1][1] - it.fill.ring[0][1]) * k)}">${stops}</radialGradient>`, defs);
      fill = `url(#${id})`;
    } else if (it.fill) {
      fill = it.fill.color;
      more += op('fill-opacity', it.fill.clear);
    }
    if (it.stroke) {
      const wide = Math.max(0.15, it.stroke.width * k); // Haarlinien bleiben sichtbar
      more += ` stroke="${it.stroke.color}" stroke-width="${num(wide)}" stroke-linejoin="round" stroke-linecap="round"${op('stroke-opacity', it.stroke.clear)}${it.stroke.dash ? ` stroke-dasharray="${it.stroke.dash.map((v) => num(v * wide)).join(' ')}"` : ''}`;
    }
    const path = it.paths.map((q) => `M${p(q.from)}${q.segs.map((g) => (g.length === 3 ? 'C' : 'L') + g.map(p).join(' ')).join('')}${q.closed ? 'Z' : ''}`).join('');
    say(`<path d="${path}" fill="${fill}"${fill === 'none' ? '' : ' fill-rule="evenodd"'}${more}/>`);
  }
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${num(W)} ${num(H)}">${defs.length ? `<defs>${defs.join('')}</defs>` : ''}${body.join('')}</svg>`;
}

const LACKS = {
  picture: () => T('Enthält ein eingebettetes Bild, das sich nicht übernehmen lässt.'),
  pattern: () => T('Muster oder Verlauf vereinfacht.'),
  arrow: () => T('Pfeilspitzen fehlen.'),
  curve: () => T('Einzelne Kurven vereinfacht.'),
  deep: () => T('Zu umfangreich, Teile fehlen.'),
  font: () => T('Schrift vereinfacht.'),
  broken: () => T('Der Inhalt ist beschädigt.'),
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
    d = new Drawing(await readZip(buffer, LIMITS.zip));
    Object.assign(d, { work: WORK, written: 0 });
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
    const sheet = child(m.node, 'PageSheet'), o = { s: sheet ? d.sheet(sheet) : { attrs: new Map(), cells: new Map(), sections: new Map() }, m: null };
    const layers = o.s.sections.get('Layer')?.rows || new Map();
    const pic = { items: [], parts: 0, lacks: new Set(), rels: null, hidden: new Set([...layers].filter(([, r]) => r.cells.get('Visible') === '0').map(([k]) => k)) };
    const item = { name: nameOf(m.node.attrs) || 'Symbol', tags: String(o.s.cells.get('ShapeKeywords') || '').replace(/[,;]+/g, ' ').slice(0, 300).trim(), svg: null, lacks: [] };
    items.push(item);
    try {
      await d.useMasters([{ name: 'Shape', attrs: new Map([['Master', m.node.attrs.get('ID')]]), kids: [] }], true);
      if (m.broken) pic.lacks.add('broken');
      for (const s of m.top || []) draw(d, s, pic, [1, 0, 0, 1, 0, 0]);
      const kept = withoutCaptions(pic.items);
      for (const it of kept) for (const l of it.lacks || []) pic.lacks.add(l);
      item.svg = svgOf(kept, d);
    } catch (e) {
      // Eine Schablone ohne lesbaren Inhalt hält die übrigen nicht auf; ist das Budget der Datei verbraucht, bleiben die restlichen leer
      if (!(e instanceof Enough)) throw e;
      pic.lacks.add('deep');
    }
    item.lacks = [...pic.lacks];
  }
  return { items, skipped: Math.max(0, all.length - MAX_MASTERS) };
}
