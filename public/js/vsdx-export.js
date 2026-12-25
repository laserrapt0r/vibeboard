// Export als Visio-Zeichnung (.vsdx): das ganze Board auf einem Blatt. Notizen, Formen, Texte, Frames, Tabellen und Linien bleiben
// bearbeitbar, alles andere (Karten, Symbole, Diagramme, Code, Zeichnungen) kommt wie beim PowerPoint-Export als Bild.
// Maße in Zoll, der Ursprung liegt unten links. Verbindungen werden Linien mit fester Lage, sie kleben nicht an den Formen.
import { connectorGeom, textLayout, elBounds, shownCells, shapeGeom, shapeDecor, shapeTextBox, labelBelow, sectionedText, tableLayout, tableLines, cellStyle, rectOf, exportInk, groundFor, alphaOf, shownFill, labelInk, faceOf, rotOf, safeLink, headType, imageFrame, laneLayout, LANE_LOOK } from './render.js';
import { T } from './i18n.js';
import { isIconKey, iconsFor } from './icons.js';
import { CATALOG_VERTICAL } from './shape-catalog.js';
import { contrastText, titleInkOn, unionRect, fontOf, officeFont, fontPx, measure } from './util.js';
import { x, hex, dataBytes, elementPicture } from './pptx-export.js';
import { writeZip } from './zip.js';

const DPI = 96;
const MAX_PAGE = 200; // Zoll. Größere Boards werden verkleinert, sonst wäre das Blatt nicht mehr zu bearbeiten.
const MARGIN = 24;
const MAX_CELLS = 2000; // größere Tabellen kommen als Bild
const NS = 'xmlns="http://schemas.microsoft.com/office/visio/2012/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" xml:space="preserve"';
const REL = 'http://schemas.microsoft.com/visio/2010/relationships';
const IMAGE_REL = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships/image';
const HEAD = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n';

const n6 = (v) => String(Math.round((Number.isFinite(v) ? v : 0) * 1e6) / 1e6);
const cell = (n, v) => `<Cell N="${n}" V="${typeof v === 'number' ? n6(v) : x(v)}"/>`;
const cells = (o) => Object.entries(o).map(([n, v]) => cell(n, v)).join('');
const color = (c) => (hex(c) ? '#' + hex(c).toLowerCase() : null);

/* ---------------- Umrisse ---------------- */

const ARGS = { M: 2, L: 2, H: 1, V: 1, C: 6, S: 4, Q: 4, T: 2, A: 7, Z: 0 };

// Kreisbogen aus SVG als kubische Kurven (Umrechnung nach der SVG-Spezifikation, Anhang B.2.4)
function arcCurves(x1, y1, rx, ry, deg, large, sweep, x2, y2) {
  rx = Math.abs(rx);
  ry = Math.abs(ry);
  if (!rx || !ry || (x1 === x2 && y1 === y2)) return [['L', x2, y2]];
  const phi = (deg * Math.PI) / 180, cos = Math.cos(phi), sin = Math.sin(phi);
  const dx = (x1 - x2) / 2, dy = (y1 - y2) / 2;
  const px = cos * dx + sin * dy, py = cos * dy - sin * dx;
  const grow = Math.sqrt(Math.max(1, (px / rx) ** 2 + (py / ry) ** 2));
  rx *= grow;
  ry *= grow;
  const den = (rx * py) ** 2 + (ry * px) ** 2;
  const k = (large === sweep ? -1 : 1) * Math.sqrt(Math.max(0, ((rx * ry) ** 2 - den) / den));
  const cxp = (k * rx * py) / ry, cyp = (-k * ry * px) / rx;
  const cx = cos * cxp - sin * cyp + (x1 + x2) / 2, cy = sin * cxp + cos * cyp + (y1 + y2) / 2;
  const a1 = Math.atan2((py - cyp) / ry, (px - cxp) / rx);
  let da = Math.atan2((-py - cyp) / ry, (-px - cxp) / rx) - a1;
  if (sweep && da < 0) da += 2 * Math.PI;
  if (!sweep && da > 0) da -= 2 * Math.PI;
  const steps = Math.max(1, Math.ceil(Math.abs(da) / (Math.PI / 2) - 1e-9)), d = da / steps, t = (4 / 3) * Math.tan(d / 4);
  const at = (u, v) => [cx + rx * u * cos - ry * v * sin, cy + rx * u * sin + ry * v * cos];
  return Array.from({ length: steps }, (_, i) => {
    const a = a1 + i * d, b = a + d;
    return ['C', ...at(Math.cos(a) - t * Math.sin(a), Math.sin(a) + t * Math.cos(a)), ...at(Math.cos(b) + t * Math.sin(b), Math.sin(b) - t * Math.cos(b)), ...(i === steps - 1 ? [x2, y2] : at(Math.cos(b), Math.sin(b)))];
  });
}

/** SVG-Pfad in Teilstücke: [{ closed, segs: [['M', x, y], ['L', x, y], ['C', x1, y1, x2, y2, x, y]] }] */
export function subpaths(d) {
  const tokens = String(d).match(/[a-zA-Z]|[-+]?(?:\d+\.?\d*|\.\d+)(?:e[-+]?\d+)?/gi) || [];
  const out = [];
  let cur = null, px = 0, py = 0, sx = 0, sy = 0, ctrl = null, cmd = '';
  const push = (seg) => {
    if (!cur) out.push(cur = { closed: false, segs: [['M', px, py]] });
    cur.segs.push(seg);
    [px, py] = seg.slice(-2);
  };
  for (let i = 0; i < tokens.length;) {
    if (/[a-z]/i.test(tokens[i])) cmd = tokens[i++];
    const up = cmd.toUpperCase(), count = ARGS[up];
    if (count === undefined) return out;
    if (up === 'Z') {
      if (cur) cur.closed = true;
      cur = null;
      [px, py] = [sx, sy];
      ctrl = null;
      // Zahlen nach „Z“ gehören zu keinem Befehl
      if (i < tokens.length && !/[a-z]/i.test(tokens[i])) return out;
      continue;
    }
    const a = tokens.slice(i, i + count).map(Number);
    if (a.length < count || a.some((v) => !Number.isFinite(v))) return out;
    i += count;
    if (cmd !== up) {
      if (up === 'H') a[0] += px;
      else if (up === 'V') a[0] += py;
      else if (up === 'A') [a[5], a[6]] = [a[5] + px, a[6] + py];
      else a.forEach((v, k) => (a[k] = v + (k % 2 ? py : px)));
    }
    let next = null;
    if (up === 'M') {
      [px, py] = [sx, sy] = a;
      out.push(cur = { closed: false, segs: [['M', px, py]] });
      cmd = cmd === 'm' ? 'l' : 'L';
    } else if (up === 'L') push(['L', ...a]);
    else if (up === 'H') push(['L', a[0], py]);
    else if (up === 'V') push(['L', px, a[0]]);
    else if (up === 'C' || up === 'S') {
      const [x1, y1, x2, y2, ex, ey] = up === 'C' ? a : [...(ctrl?.[0] === 'C' ? [2 * px - ctrl[1], 2 * py - ctrl[2]] : [px, py]), ...a];
      push(['C', x1, y1, x2, y2, ex, ey]);
      next = ['C', x2, y2];
    } else if (up === 'Q' || up === 'T') {
      const [qx, qy, ex, ey] = up === 'Q' ? a : [...(ctrl?.[0] === 'Q' ? [2 * px - ctrl[1], 2 * py - ctrl[2]] : [px, py]), ...a];
      push(['C', px + (2 / 3) * (qx - px), py + (2 / 3) * (qy - py), ex + (2 / 3) * (qx - ex), ey + (2 / 3) * (qy - ey), ex, ey]);
      next = ['Q', qx, qy];
    } else if (up === 'A') for (const seg of arcCurves(px, py, a[0], a[1], a[2], !!a[3], !!a[4], a[5], a[6])) push(seg);
    ctrl = next;
  }
  return out;
}

const ellipsePath = (cx, cy, rx, ry) => `M${cx - rx},${cy} A${rx},${ry} 0 1 1 ${cx + rx},${cy} A${rx},${ry} 0 1 1 ${cx - rx},${cy} Z`;
const rectPath = (w, h) => `M0,0 H${w} V${h} H0 Z`;

const flat = ({ segs }) => segs.flatMap((s, i) => (s[0] !== 'C' ? [s.slice(-2)] : [0.25, 0.5, 0.75, 1].map((t) => {
  const [ax, ay] = segs[i - 1].slice(-2), u = 1 - t;
  return [u ** 3 * ax + 3 * u * u * t * s[1] + 3 * u * t * t * s[3] + t ** 3 * s[5], u ** 3 * ay + 3 * u * u * t * s[2] + 3 * u * t * t * s[4] + t ** 3 * s[6]];
})));
const within = (pts, px, py) => pts.reduce((yes, [ax, ay], i) => {
  const [bx, by] = pts[(i || pts.length) - 1];
  return (ay > py) !== (by > py) && px < ((bx - ax) * (py - ay)) / (by - ay) + ax ? !yes : yes;
}, false);

// Visio füllt sich überdeckende Teile einer Form abwechselnd: Wo zwei Flächen übereinanderliegen, bliebe ein Loch. Teile innerhalb einer
// schon gefüllten Fläche bekommen darum nur eine Linie. Überlappen sich Teile nur teilweise, gelingt es nicht (null).
// SVG füllt auch offene Linienzüge, Visio nicht: Für sie kommt die Fläche als eigenes geschlossenes Teil ohne Linie dazu.
function fillParts(paths, w, h) {
  const N = 24, spots = Array.from({ length: N * N }, (_, i) => [((i % N) + 0.47) * (w / N), (Math.floor(i / N) + 0.53) * (h / N)]);
  const covered = new Set(), out = [];
  for (const p of paths) {
    if (p.open) {
      out.push(p);
      continue;
    }
    const pts = flat(p), mine = spots.map((s, i) => (within(pts, ...s) ? i : -1)).filter((i) => i >= 0);
    const shared = mine.filter((i) => covered.has(i)).length;
    if (shared > mine.length * 0.1 && shared < mine.length * 0.9) return null;
    // Kleine Teile ohne Messpunkt: gefüllt nur, wenn ihr erster Punkt frei liegt
    const inner = mine.length ? shared > 0 && shared >= mine.length * 0.9 : [...out].some((o) => !o.open && within(flat(o), ...pts[0]));
    for (const i of mine) covered.add(i);
    if (p.closed) out.push({ ...p, open: inner });
    else {
      if (mine.length && !inner) out.push({ ...p, closed: true, bare: true });
      out.push({ ...p, open: true });
    }
  }
  return out;
}

// Umriss einer Form aus derselben Quelle wie die Darstellung. null: lässt sich nicht als Form ausdrücken, kommt als Bild.
export function outlineOf(kind, w, h, radius = undefined) {
  if (isIconKey(kind) || sectionedText(kind) || CATALOG_VERTICAL.has(kind)) return null;
  const mark = shapeGeom(kind, 0, 0, w, h, false, radius);
  const attr = (name) => Number(new RegExp(` ${name}="([^"]*)"`).exec(mark)?.[1]);
  let d;
  if (mark.startsWith('<path')) d = / d="([^"]*)"/.exec(mark)?.[1];
  else if (mark.startsWith('<polygon')) d = `M${/ points="([^"]*)"/.exec(mark)?.[1].split(' ').join(' L')} Z`;
  else if (mark.startsWith('<ellipse')) d = ellipsePath(attr('cx'), attr('cy'), attr('rx'), attr('ry'));
  else if (mark.startsWith('<rect')) {
    const r = Math.min(attr('rx') || 0, w / 2, h / 2);
    d = r ? `M${r},0 H${w - r} A${r},${r} 0 0 1 ${w},${r} V${h - r} A${r},${r} 0 0 1 ${w - r},${h} H${r} A${r},${r} 0 0 1 0,${h - r} V${r} A${r},${r} 0 0 1 ${r},0 Z` : rectPath(w, h);
  }
  if (!d) return null;
  const extra = { before: [], after: [] };
  const deco = shapeDecor(kind, 0, 0, w, h, { fill: '#010101', stroke: '#020202', sw: 1, dash: '', ink: '#020202' });
  for (const side of ['before', 'after']) {
    for (const [, tag] of deco[side].matchAll(/<(path[^>]*)>/g)) {
      const own = / d="([^"]*)"/.exec(tag)?.[1], fill = / fill="([^"]*)"/.exec(tag)?.[1];
      // Mit der Linienfarbe gefüllte Teile kennt eine einzelne Visio-Form nicht
      if (!own || fill === '#020202') return null;
      extra[side].push(...subpaths(own).map((s) => ({ ...s, open: fill === 'none' })));
    }
  }
  const main = subpaths(d);
  return main.length ? fillParts([...extra.before, ...main, ...extra.after], w, h) : null;
}

/* ---------------- Visio-Formen ---------------- */

const pick = (map, key) => (Object.hasOwn(map, key ?? '') ? map[key] : 1); // ohne gültige Angabe mittig
const POSITION = { left: 0, center: 1, right: 2 }, UPRIGHT = { top: 0, middle: 1, bottom: 2 };
// Pfeilspitzen aus der Liste von Visio
const ARROWS = { none: 0, arrow: 4, open: 1, triangle: 14, diamond: 22, diamondFilled: 22, circle: 20, bar: 24, crow: 27 };
const arrowOf = (v, fallback) => ARROWS[headType(v, fallback)] ?? 0;

class Page {
  constructor(area, scale) {
    Object.assign(this, { area, scale, xml: [], media: [], next: 1, w: area.w * scale, h: area.h * scale });
  }
  // Lage auf dem Blatt; ohne Höhe oder Breite wäre ein Umriss nicht zu beschreiben
  place(b, rot = 0) {
    const w = Math.max(0.01, b.w * this.scale), h = Math.max(0.01, b.h * this.scale);
    return { w, h, xml: cells({ PinX: (b.x + b.w / 2 - this.area.x) * this.scale, PinY: this.h - (b.y + b.h / 2 - this.area.y) * this.scale, Width: w, Height: h, LocPinX: w / 2, LocPinY: h / 2, Angle: rot ? (-rot * Math.PI) / 180 : 0 }) };
  }
  geometry(paths, b) {
    const X = (v) => n6(v / (b.w || 1)), Y = (v) => n6(1 - v / (b.h || 1));
    return paths.map((p, i) => {
      const rows = p.segs.map((s, k) => {
        const [ex, ey] = s.slice(-2), end = `<Cell N="X" V="${X(ex)}"/><Cell N="Y" V="${Y(ey)}"/>`;
        if (s[0] === 'C') return `<Row T="RelCubBezTo" IX="${k + 1}">${end}<Cell N="A" V="${X(s[1])}"/><Cell N="B" V="${Y(s[2])}"/><Cell N="C" V="${X(s[3])}"/><Cell N="D" V="${Y(s[4])}"/></Row>`;
        return `<Row T="${s[0] === 'M' ? 'RelMoveTo' : 'RelLineTo'}" IX="${k + 1}">${end}</Row>`;
      });
      const [, mx, my] = p.segs[0], [lx, ly] = p.segs.at(-1).slice(-2);
      if (p.closed && (Math.abs(mx - lx) > 1e-6 || Math.abs(my - ly) > 1e-6)) rows.push(`<Row T="RelLineTo" IX="${rows.length + 1}"><Cell N="X" V="${X(mx)}"/><Cell N="Y" V="${Y(my)}"/></Row>`);
      return `<Section N="Geometry" IX="${i}">${cells({ NoFill: p.closed && !p.open ? 0 : 1, NoLine: p.bare ? 1 : 0, NoShow: 0 })}${rows.join('')}</Section>`;
    }).join('');
  }
  // t: { text, size, ink, font, bold, italic, underline, strike, runs, align, valign, box, alpha }; box relativ zur Form in Punkten des Boards
  text(t, b) {
    if (!String(t.text ?? '')) return { cells: '', sections: '', body: '' };
    const box = t.box || { x: 0, y: 0, w: b.w, h: b.h }, s = this.scale;
    const source = String(t.text), looks = [], rows = [];
    const lookOf = (r) => {
      const style = ((r.b ?? t.bold) ? 1 : 0) + ((r.i ?? t.italic) ? 2 : 0) + ((r.u ?? (t.underline || !!r.l)) ? 4 : 0);
      const row = cells({ Font: officeFont(t.font || ''), Color: color(r.c) || color(r.h && contrastText(r.h)) || color(t.ink) || '#1a1a1a', Style: style, Size: Math.max(0.01, t.size * s), Strikethru: (r.x ?? t.strike) ? 1 : 0, ...(t.alpha < 1 ? { ColorTrans: 1 - t.alpha } : {}) });
      const at = looks.indexOf(row);
      return at < 0 ? looks.push(row) - 1 : at;
    };
    const parts = t.runs?.length ? globalThis.TextRuns.slices(t.runs, 0, source.length) : [{ s: 0, e: source.length }];
    for (const r of parts) rows.push(`<cp IX="${lookOf(r)}"/>${x(source.slice(r.s, r.e))}`);
    return {
      cells: cells({
        TxtPinX: (box.x + box.w / 2) * s, TxtPinY: (b.h - box.y - box.h / 2) * s, TxtWidth: Math.max(0.01, box.w * s), TxtHeight: Math.max(0.01, box.h * s), TxtLocPinX: Math.max(0.01, box.w * s) / 2, TxtLocPinY: Math.max(0.01, box.h * s) / 2, TxtAngle: 0,
        LeftMargin: 0, RightMargin: 0, TopMargin: 0, BottomMargin: 0, VerticalAlign: pick(UPRIGHT, t.valign),
      }),
      sections: `<Section N="Character">${looks.map((l, i) => `<Row IX="${i}">${l}</Row>`).join('')}</Section><Section N="Paragraph"><Row IX="0">${cells({ HorzAlign: pick(POSITION, t.align), SpLine: -1.2 })}</Row></Section>`,
      body: `<Text><pp IX="0"/>${rows.join('')}</Text>`,
    };
  }
  look({ fill, stroke, width = 1, dash, alpha = 1 }) {
    const f = color(fill), l = width > 0 && color(stroke);
    return cells({
      ...(f ? { FillForegnd: f, FillPattern: 1, FillForegndTrans: 1 - alpha } : { FillPattern: 0 }),
      ...(l ? { LineColor: l, LineWeight: width * this.scale, LinePattern: dash === 'dotted' ? 3 : dash ? 2 : 1, LineColorTrans: 1 - alpha } : { LinePattern: 0 }),
    });
  }
  links(list) {
    const urls = [...new Set(list.filter(Boolean))].slice(0, 20);
    return urls.length ? `<Section N="Hyperlink">${urls.map((u, i) => `<Row N="Row_${i + 1}">${cells({ Description: '', Address: u })}</Row>`).join('')}</Section>` : '';
  }
  // kind: Kennung für den Wiederimport (vsdx-import.js), Visio zeigt nur Name. NameU bleibt in jeder Sprache gleich.
  open(name, kind = '') {
    const id = this.next++;
    return `<Shape ID="${id}" NameU="${x(kind ? 'vb-' + kind : 'vb')}.${id}" Name="${x(name)}.${id}" Type="Shape" LineStyle="0" FillStyle="0" TextStyle="0">`;
  }
  shape(name, b, { rot, paths, links = [], text = {}, kind, ...look }) {
    const t = this.text(text, b);
    this.xml.push(`${this.open(name, kind)}${this.place(b, rot).xml}${this.look(look)}${t.cells}${t.sections}${this.links(links)}${this.geometry(paths || subpaths(rectPath(b.w || 1, b.h || 1)), b)}${t.body}</Shape>`);
  }
  // Gerade: eindimensionale Form mit Anfang und Ende. Alles andere ein offener Umriss.
  line(name, g, el, stroke) {
    const s = this.scale, width = el.strokeWidth || 2;
    const look = this.look({ stroke, width, dash: el.dash }) + cells({ BeginArrow: arrowOf(el.arrowStart, 'none'), EndArrow: arrowOf(el.arrowEnd, 'arrow'), BeginArrowSize: 2, EndArrowSize: 2 });
    const [path] = subpaths(g.d);
    if (path.segs.length === 2 && path.segs[1][0] === 'L') {
      const at = (p) => ({ x: (p.x - this.area.x) * s, y: this.h - (p.y - this.area.y) * s });
      const a = at(g.p1), b = at(g.p2), len = Math.max(0.001, Math.hypot(b.x - a.x, b.y - a.y));
      this.xml.push(`${this.open(name)}${cells({ PinX: (a.x + b.x) / 2, PinY: (a.y + b.y) / 2, Width: len, Height: 0, LocPinX: len / 2, LocPinY: 0, Angle: Math.atan2(b.y - a.y, b.x - a.x), BeginX: a.x, BeginY: a.y, EndX: b.x, EndY: b.y })}${look}<Section N="Geometry" IX="0">${cells({ NoFill: 1, NoLine: 0, NoShow: 0 })}<Row T="MoveTo" IX="1">${cells({ X: 0, Y: 0 })}</Row><Row T="LineTo" IX="2">${cells({ X: len, Y: 0 })}</Row></Section></Shape>`);
      return;
    }
    const pts = path.segs.flatMap((q) => Array.from({ length: (q.length - 1) / 2 }, (_, i) => ({ x: q[1 + i * 2], y: q[2 + i * 2], w: 0, h: 0 })));
    const u = unionRect(pts), b = { x: u.x, y: u.y, w: Math.max(1, u.w), h: Math.max(1, u.h) };
    const local = { closed: false, segs: path.segs.map((q) => q.map((v, i) => (i === 0 ? v : v - (i % 2 ? b.x : b.y)))) };
    this.xml.push(`${this.open(name)}${this.place(b).xml}${look}${this.geometry([local], b)}</Shape>`);
  }
  image(b, url, rot = 0, alpha = 1, alt = '') {
    const ext = (/^data:image\/(png|jpe?g|gif)[;,]/.exec(url || '') || [])[1];
    if (!ext) return false;
    const name = `image${this.media.length + 1}.${ext === 'jpeg' ? 'jpg' : ext}`;
    this.media.push({ name, data: dataBytes(url) });
    const p = this.place(b, rot);
    const kind = { png: 'PNG', gif: 'GIF' }[ext] || 'JPEG';
    this.xml.push(`${this.open('Bild').replace('Type="Shape"', 'Type="Foreign"')}${p.xml}${cells({ LinePattern: 0, FillPattern: 0, ImgOffsetX: 0, ImgOffsetY: 0, ImgWidth: p.w, ImgHeight: p.h, ...(alpha < 1 ? { Transparency: 1 - alpha } : {}), ...(alt ? { Comment: alt } : {}) })}${this.geometry(subpaths(rectPath(b.w || 1, b.h || 1)), b)}<ForeignData ForeignType="Bitmap" CompressionType="${kind}"><Rel r:id="rId${this.media.length}"/></ForeignData></Shape>`);
    return true;
  }
}

function addTable(page, el) {
  const { xs, ys, rows, cols } = tableLayout(el);
  const shown = shownCells(el, { formatted: true });
  // Eigene Zellrahmen: Benachbarte Formen lägen mit ihren Kanten übereinander, darum kommen die Linien als eigene Formen
  const custom = globalThis.TableOps.hasBorders(el);
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const [r0, c0, r1, c1] = rectOf(el, r, c);
      if (r0 !== r || c0 !== c) continue;
      const st = cellStyle(el, r, c), b = { x: xs[c], y: ys[r], w: xs[c1 + 1] - xs[c], h: ys[r1 + 1] - ys[r] };
      page.shape(T('Zelle'), b, {
        fill: st.bg || el.fill || '#ffffff', stroke: el.stroke || '#d0d0d0', width: custom ? 0 : 1,
        text: { text: shown[r]?.[c] || '', size: st.size, ink: st.color, bold: st.bold, italic: st.italic, underline: st.underline, strike: st.strike, align: st.align, valign: st.valign, box: { x: 8, y: 6, w: Math.max(1, b.w - 16), h: Math.max(1, b.h - 12) } },
      });
    }
  }
  if (!custom) return;
  for (const l of tableLines(el)) {
    const p1 = { x: l.x1, y: l.y1 }, p2 = { x: l.x2, y: l.y2 };
    page.line(T('Rahmen'), { d: `M${l.x1},${l.y1} L${l.x2},${l.y2}`, p1, p2 }, { strokeWidth: l.own ? 1.5 : 1, dash: l.dash, arrowStart: 'none', arrowEnd: 'none' }, l.color);
  }
}

// true, wenn das Element auf dem Blatt liegt
async function addElement(page, el, get, all, board) {
  el = faceOf(el);
  const auto = (c) => exportInk(el, c, all, get, board), open = (fill) => !fill || fill === 'transparent' || fill === 'none';
  const alpha = alphaOf(el), rot = rotOf(el);
  const b = { x: el.x, y: el.y, w: el.w, h: el.h };
  const ink = (fill) => el.textColor || (board && open(fill) ? auto('#1a1a1a') : contrastText(alpha < 1 ? shownFill({ ...el, fill }, groundFor(el, all, board)) : fill));
  const links = [safeLink(el.link), ...(el.runs || []).map((r) => safeLink(r.l))];
  const text = (abs, o) => ({
    text: el.text, size: textLayout(el, abs).size, font: fontOf(el), bold: el.bold, italic: el.italic, underline: el.underline, strike: el.strike, runs: el.runs, align: el.align || 'center', valign: el.valign || 'middle',
    box: { x: abs.x - el.x, y: abs.y - el.y, w: abs.w, h: abs.h }, ...o,
  });
  switch (el.type) {
    case 'sticky': {
      const pad = Math.max(8, Math.min(el.w, el.h) * 0.08), fill = el.fill || '#fff9b1';
      page.shape(T('Notiz'), b, { kind: 'sticky', rot, alpha, fill, links, text: text({ x: el.x + pad, y: el.y + pad, w: el.w - pad * 2, h: el.h - pad * 2 }, { ink: ink(fill) }) });
      return true;
    }
    case 'text':
      page.shape(T('Text'), b, { kind: 'text', rot, alpha, fill: el.fill, links, text: text({ x: el.x + 4, y: el.y + 4, w: el.w - 8, h: el.h - 8 }, { ink: open(el.fill) ? auto(el.color || '#1a1a1a') : el.color || '#1a1a1a', align: el.align || 'left', valign: 'top', alpha }) });
      return true;
    case 'shape': {
      const kind = el.shape || 'rect', paths = el.w > 0 && el.h > 0 ? outlineOf(kind, el.w, el.h, el.radius) : null;
      if (!paths) break;
      page.shape(T('Form'), b, { kind: 'shape-' + kind, rot, alpha, paths, links, fill: el.fill, stroke: auto(el.stroke), width: el.strokeWidth ?? 2, dash: el.dash, text: text(shapeTextBox(kind, el.x, el.y, el.w, el.h), { ink: labelBelow(kind) ? el.textColor || auto('#1a1a1a') : ink(el.fill), ...(labelBelow(kind) ? { valign: 'top' } : {}) }) });
      return true;
    }
    case 'frame': {
      page.shape('Frame', b, { kind: 'frame', fill: el.fill || '#ffffff', stroke: '#c8ccd2', width: 1 });
      const { lines, titles } = laneLayout(el);
      for (const l of lines) page.line(T('Linie'), { d: `M${l.x1},${l.y1} L${l.x2},${l.y2}`, p1: { x: l.x1, y: l.y1 }, p2: { x: l.x2, y: l.y2 } }, { strokeWidth: 1, arrowStart: 'none', arrowEnd: 'none' }, LANE_LOOK.line);
      for (const t of titles) page.shape(T('Titel'), t, { rot: -90, text: { text: t.text, size: t.size, bold: true, ink: LANE_LOOK.ink } });
      const ts = Math.max(14, Math.min(48, Math.min(el.w, el.h) / 45));
      if (el.title) page.shape(T('Titel'), { x: el.x, y: el.y - ts * 1.6, w: el.w, h: ts * 1.5 }, { kind: 'title', text: { text: el.title, size: ts, bold: true, ink: board ? titleInkOn(board) : '#5b6270', align: 'left' } });
      return true;
    }
    case 'image':
      if (!el.crop && !imageFrame(el) && el.src && page.image(b, el.src, rot, alpha, el.alt)) return true;
      break;
    case 'table':
      if ((el.rows || 1) * (el.cols || 1) > MAX_CELLS) break;
      addTable(page, el);
      return true;
    case 'connector': {
      const g = connectorGeom(el, get);
      if (!g) return true; // hängt an nichts mehr, auf dem Board ist es auch nicht zu sehen
      const stroke = auto(hex(el.stroke) ? el.stroke : '#1a1a1a');
      page.line(T('Linie'), g, el, stroke);
      if (el.label) {
        const size = fontPx(el.fontSize, 14), lines = String(el.label).split('\n');
        const w = Math.max(...lines.map((l) => measure(l, size))) + 12, h = lines.length * size * 1.25 + 6;
        const fill = board ? groundFor({ id: el.id, x: g.mid.x, y: g.mid.y, w: 0, h: 0 }, all, board) : contrastText(stroke) === '#ffffff' ? '#ffffff' : '#1a1a1a';
        page.shape(T('Beschriftung'), { x: g.mid.x - w / 2, y: g.mid.y - h / 2, w, h }, { kind: 'label', fill, text: { text: el.label, size, ink: labelInk(stroke, fill) } });
      }
      return true;
    }
    default:
  }
  if (el.type === 'comment' || el.hidden) return true;
  const pic = await elementPicture(el, get, all, board);
  return !!pic && page.image(pic.area, pic.url, 0, 1, el.alt);
}

const DEFAULTS = cells({
  LineWeight: 0.01, LineColor: '#000000', LinePattern: 1, Rounding: 0, EndArrowSize: 2, BeginArrow: 0, EndArrow: 0, LineCap: 0, BeginArrowSize: 2, LineColorTrans: 0,
  FillForegnd: '#ffffff', FillBkgnd: '#ffffff', FillPattern: 1, ShdwPattern: 0, FillForegndTrans: 0, FillBkgndTrans: 0,
  LeftMargin: 0, RightMargin: 0, TopMargin: 0, BottomMargin: 0, VerticalAlign: 1, TextBkgnd: 0, DefaultTabStop: 0.5, TextDirection: 0,
}) + `<Section N="Character"><Row IX="0">${cells({ Font: 'Arial', Color: '#000000', Style: 0, Case: 0, Pos: 0, FontScale: 1, Size: 0.1666667, Strikethru: 0, ColorTrans: 0 })}</Row></Section><Section N="Paragraph"><Row IX="0">${cells({ IndFirst: 0, IndLeft: 0, IndRight: 0, SpLine: -1.2, SpBefore: 0, SpAfter: 0, HorzAlign: 1, Bullet: 0 })}</Row></Section>`;

// Umgriff mit dem, was über die Elemente hinausragt: Frametitel und Beschriftungen unter Formen
function extent(elements, get) {
  const out = elements.map((e) => elBounds(e, get)).filter((b) => [b.x, b.y, b.w, b.h].every(Number.isFinite));
  for (const e of elements) {
    if (e.type === 'frame') out.push({ x: e.x, y: e.y - 80, w: e.w, h: 80 });
    if (e.type === 'shape' && labelBelow(e.shape)) out.push(shapeTextBox(e.shape, e.x, e.y, e.w, e.h));
  }
  const u = unionRect(out);
  return { x: u.x - MARGIN, y: u.y - MARGIN, w: u.w + MARGIN * 2, h: u.h + MARGIN * 2 };
}

/**
 * elements: was hinausdarf, in Zeichenreihenfolge (die Auswahl trifft der Aufrufer); get: Nachschlagen für Verbindungen.
 * board: Hintergrundfarbe des Boards, sie kommt als unterste Fläche aufs Blatt.
 * Liefert { blob, missing }; missing zählt Elemente, die sich nicht übernehmen ließen.
 */
export async function buildVsdx(elements, get, title, board = null) {
  const area = extent(elements, get);
  const page = new Page(area, Math.min(1 / DPI, MAX_PAGE / Math.max(area.w, area.h)));
  let missing = 0;
  await iconsFor(elements);
  if (board) page.shape(T('Hintergrund'), area, { fill: board });
  for (const el of elements) if (!(await addElement(page, el, get, elements, board))) missing++;
  const rels = (items) => `${HEAD}<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${items}</Relationships>`;
  const rel = (id, type, target) => `<Relationship Id="${id}" Type="${type}" Target="${target}"/>`;
  const name = x(String(title || '').replace(/\s+/g, ' ').trim().slice(0, 31) || 'Board');
  const types = [['png', 'png'], ['jpg', 'jpeg'], ['gif', 'gif']].map(([e, t]) => `<Default Extension="${e}" ContentType="image/${t}"/>`).join('');
  const part = (path, type) => `<Override PartName="/visio/${path}" ContentType="application/vnd.ms-visio.${type}+xml"/>`;
  const blob = await writeZip([
    { name: '[Content_Types].xml', data: `${HEAD}<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/>${types}${part('document.xml', 'drawing.main')}${part('pages/pages.xml', 'pages')}${part('pages/page1.xml', 'page')}</Types>` },
    { name: '_rels/.rels', data: rels(rel('rId1', `${REL}/document`, 'visio/document.xml')) },
    { name: 'visio/document.xml', data: `${HEAD}<VisioDocument ${NS}><DocumentSettings TopPage="0" DefaultTextStyle="0" DefaultLineStyle="0" DefaultFillStyle="0" DefaultGuideStyle="0"/><Colors/><FaceNames><FaceName NameU="Arial"/><FaceName NameU="Georgia"/><FaceName NameU="Courier New"/></FaceNames><StyleSheets><StyleSheet ID="0" NameU="No Style" Name="No Style">${DEFAULTS}</StyleSheet></StyleSheets></VisioDocument>` },
    { name: 'visio/_rels/document.xml.rels', data: rels(rel('rId1', `${REL}/pages`, 'pages/pages.xml')) },
    { name: 'visio/pages/pages.xml', data: `${HEAD}<Pages ${NS}><Page ID="0" NameU="${name}" Name="${name}"><PageSheet LineStyle="0" FillStyle="0" TextStyle="0">${cells({ PageWidth: page.w, PageHeight: page.h, PageScale: 1, DrawingScale: 1, DrawingSizeType: 3, DrawingScaleType: 0 })}</PageSheet><Rel r:id="rId1"/></Page></Pages>` },
    { name: 'visio/pages/_rels/pages.xml.rels', data: rels(rel('rId1', `${REL}/page`, 'page1.xml')) },
    { name: 'visio/pages/page1.xml', data: `${HEAD}<PageContents ${NS}><Shapes>${page.xml.join('')}</Shapes></PageContents>` },
    ...(page.media.length ? [{ name: 'visio/pages/_rels/page1.xml.rels', data: rels(page.media.map((m, i) => rel(`rId${i + 1}`, IMAGE_REL, `../media/${m.name}`)).join('')) }] : []),
    ...page.media.map((m) => ({ name: 'visio/media/' + m.name, data: m.data })),
  ]);
  return { blob, missing };
}
