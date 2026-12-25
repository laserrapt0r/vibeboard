// Import von PowerPoint (.pptx): Jede Folie wird ein Frame, Texte, Formen, Bilder, Linien und Tabellen bleiben bearbeitbar
import { T } from './i18n.js';
import { uid } from './util.js';
import { readZip, TOO_BIG } from './zip.js';
import { normAngle, rotatePoint } from './render.js';
import { orient } from './shape-catalog.js';
import { PRST } from './pptx-export.js';

const EMU = 9525; // Einheiten je Pixel bei 96 dpi
const SLIDE_GAP = 120;
const MAX_IMAGE = 6 * 1024 * 1024;
const MAX_PICTURES = 100 * 1024 * 1024; // Zeichen aller Bilder im Ergebnis, je Verwendung gezählt
const MAX_ROWS = 200, MAX_COLS = 50; // wie size in table-ops.js
const NS = { a: 'http://schemas.openxmlformats.org/drawingml/2006/main', p: 'http://schemas.openxmlformats.org/presentationml/2006/main', r: 'http://schemas.openxmlformats.org/officeDocument/2006/relationships' };
// Vorlagen von PowerPoint und ihre Formen auf dem Board: was der Export schreibt, rückwärts, dazu Verwandtes. Steht eine Vorlage mehrfach in PRST, gilt die erste Form.
const GEOM = new Map([
  ...Object.entries(PRST).map(([shape, prst]) => [prst, shape]).reverse(),
  ['rightArrow', 'arrow'], ['plus', 'cross'], ['wedgeRectCallout', 'callout'], ['wedgeRoundRectCallout', 'callout'], ['foldedCorner', 'note'],
  ['flowChartProcess', 'rect'], ['flowChartAlternateProcess', 'roundrect'], ['flowChartDecision', 'diamond'], ['flowChartInputOutput', 'parallelogram'], ['flowChartPredefinedProcess', 'subprocess'],
  ['flowChartMagneticDisk', 'cylinder'], ['flowChartManualInput', 'manualinput'], ['flowChartManualOperation', 'manualop'], ['flowChartMultidocument', 'multidoc'], ['flowChartInternalStorage', 'internalstorage'],
  ['flowChartDelay', 'delay'], ['flowChartDisplay', 'display'], ['flowChartOffpageConnector', 'offpage'], ['flowChartOr', 'fcor'], ['flowChartSummingJunction', 'fcsum'],
]);
// Knicke gewinkelter Verbinder als Anteile ihres Kastens. Zahlen sind Nummern der Anpassungswerte (adj1 …, ohne Angabe die Hälfte).
const BENDS = { bentConnector2: [['e', 's']], bentConnector3: [[1, 's'], [1, 'e']], bentConnector4: [[1, 's'], [1, 2], ['e', 2]], bentConnector5: [[1, 's'], [1, 2], [3, 2], [3, 'e']] };
const MIME = { png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', gif: 'image/gif', webp: 'image/webp' };

const xml = (s) => new DOMParser().parseFromString(s, 'application/xml');
const q = (el, ns, name) => (el ? el.getElementsByTagNameNS(NS[ns], name)[0] || null : null);
const all = (el, ns, name) => (el ? [...el.getElementsByTagNameNS(NS[ns], name)] : []);
const kids = (el) => [...el.children];
const child = (el, name) => (el ? kids(el).find((c) => c.localName === name) || null : null);

const yes = (el, name) => ['1', 'true'].includes(el.getAttribute(name));

async function rels(zip, path) {
  const dir = path.slice(0, path.lastIndexOf('/'));
  const file = path.slice(path.lastIndexOf('/') + 1);
  const text = await zip.text(`${dir}/_rels/${file}.rels`);
  const map = new Map();
  if (!text) return map;
  for (const r of xml(text).documentElement.children) {
    const target = r.getAttribute('Target');
    if (r.getAttribute('TargetMode') === 'External') {
      map.set(r.getAttribute('Id'), { type: r.getAttribute('Type'), path: '', url: target });
      continue;
    }
    const parts = (target.startsWith('/') ? target.slice(1) : `${dir}/${target}`).split('/');
    const norm = [];
    for (const p of parts) {
      if (p === '..') norm.pop();
      else if (p !== '.') norm.push(p);
    }
    map.set(r.getAttribute('Id'), { type: r.getAttribute('Type'), path: norm.join('/') });
  }
  return map;
}

function xfrmOf(spPr) {
  const x = child(spPr, 'xfrm');
  if (!x) return null;
  const off = child(x, 'off'), ext = child(x, 'ext');
  if (!off || !ext) return null;
  return {
    x: +off.getAttribute('x') / EMU, y: +off.getAttribute('y') / EMU, w: +ext.getAttribute('cx') / EMU, h: +ext.getAttribute('cy') / EMU,
    flipH: yes(x, 'flipH'), flipV: yes(x, 'flipV'),
    // Drehung im Uhrzeigersinn in 60000stel Grad
    rot: Number(x.getAttribute('rot')) / 60000 || 0,
  };
}

// Farben des Designs (dk1, lt1, accent1 …), gilt für die gerade gelesene Datei
let scheme = new Map();
const SCHEME_ALIAS = { tx1: 'dk1', tx2: 'dk2', bg1: 'lt1', bg2: 'lt2' };
let clrMap = null; // Zuordnung der gerade gelesenen Folie: Dunkle Vorlagen vertauschen darin Hell und Dunkel
const BASIC = { black: '000000', white: 'ffffff' };

function readScheme(text) {
  scheme = new Map();
  const clr = text && q(xml(text), 'a', 'clrScheme');
  for (const c of clr ? kids(clr) : []) {
    const v = kids(c)[0];
    if (v) scheme.set(c.localName, v.getAttribute('val') === 'windowText' ? '000000' : v.getAttribute('lastClr') || v.getAttribute('val'));
  }
}

// Aufhellen und Abdunkeln wie im Design („Akzent 2, heller 60 %“): lumMod und lumOff in Tausendstel-Prozent
function shade(hex, node) {
  const mod = child(node, 'lumMod'), off = child(node, 'lumOff');
  if (!mod && !off) return '#' + hex;
  const m = mod ? +mod.getAttribute('val') / 1e5 : 1, o = off ? +off.getAttribute('val') / 1e5 : 0;
  const [r, g, b] = [0, 2, 4].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255);
  const max = Math.max(r, g, b), min = Math.min(r, g, b);
  let l = (max + min) / 2;
  const d = max - min;
  const s = d === 0 ? 0 : d / (1 - Math.abs(2 * l - 1));
  const h = d === 0 ? 0 : max === r ? ((g - b) / d + 6) % 6 : max === g ? (b - r) / d + 2 : (r - g) / d + 4;
  l = Math.min(1, l * m + o);
  const c = (1 - Math.abs(2 * l - 1)) * s, x = c * (1 - Math.abs((h % 2) - 1)), low = l - c / 2;
  const rgb = [[c, x, 0], [x, c, 0], [0, c, x], [0, x, c], [x, 0, c], [c, 0, x]][Math.floor(h) % 6];
  return '#' + rgb.map((v) => Math.round((v + low) * 255).toString(16).padStart(2, '0')).join('');
}

function colorOf(node) {
  const rgb = child(node, 'srgbClr');
  if (rgb) return shade(rgb.getAttribute('val'), rgb);
  const plain = child(node, 'sysClr')?.getAttribute('lastClr') || BASIC[child(node, 'prstClr')?.getAttribute('val')];
  if (plain) return '#' + plain;
  const sc = child(node, 'schemeClr'), name = sc?.getAttribute('val');
  const hex = sc && scheme.get(clrMap?.getAttribute(name) || SCHEME_ALIAS[name] || name);
  return hex ? shade(hex, sc) : undefined;
}

const solid = (node) => {
  const fill = node && child(node, 'solidFill');
  return fill ? colorOf(fill) : undefined;
};
// Deckkraft einer einfarbigen Füllung
const alphaIn = (node) => {
  const fill = child(node, 'solidFill'), v = fill && child(kids(fill)[0], 'alpha')?.getAttribute('val'), n = v ? +v / 1e5 : 1;
  return n >= 0 && n < 1 ? n : 1;
};
// Farbe für Verläufe und Muster, die das Board nicht kennt
const mixed = (node) => {
  const stop = q(child(node, 'gradFill'), 'a', 'gs'), pattern = child(node, 'pattFill');
  return stop ? colorOf(stop) : pattern ? colorOf(child(pattern, 'bgClr') || pattern) : undefined;
};

// Standardformen aus PowerPoint erhalten Füllung und Linie über ihren Stil
const styled = (sp, name) => {
  const ref = child(child(sp, 'style'), name);
  return ref && +ref.getAttribute('idx') > 0 ? colorOf(ref) : undefined;
};

// links: Beziehungen der Folie, für Adressen an Wörtern. Schnitt und Farbe des Elements kommen wie bisher vom ersten Textlauf mit einer
// Angabe; was davon abweicht, wird zur Formatierung einzelner Wörter (runs).
// sizeAt(Ebene): geerbte Schriftgröße in Punkten für Text ohne eigene Angabe
function textOf(txBody, links = null, sizeAt = () => 18) {
  if (!txBody) return { text: '' };
  const { clean, validValue } = globalThis.TextRuns;
  const paras = kids(txBody).filter((c) => c.localName === 'p');
  const parts = [];
  let text = '';
  let size, align;
  const shrunk = +child(child(txBody, 'bodyPr'), 'normAutofit')?.getAttribute('fontScale') / 1e5 || 1;
  for (const [n, p] of paras.entries()) {
    if (n) text += '\n';
    const pPr = child(p, 'pPr');
    if (pPr && pPr.getAttribute('algn') && !align) align = { ctr: 'center', r: 'right', l: 'left' }[pPr.getAttribute('algn')];
    for (const r of kids(p)) {
      if (r.localName === 'br') text += '\n';
      if (r.localName !== 'r' && r.localName !== 'fld') continue;
      const s = text.length;
      text += child(r, 't')?.textContent || '';
      const rPr = child(r, 'rPr');
      const part = { s, e: text.length };
      if (rPr) {
        const on = (name) => yes(rPr, name);
        const mark = child(rPr, 'highlight');
        const url = links?.get(child(rPr, 'hlinkClick')?.getAttributeNS(NS.r, 'id'))?.url;
        Object.assign(part, {
          b: on('b'), i: on('i'), u: !['none', '', null].includes(rPr.getAttribute('u')), x: !['noStrike', '', null].includes(rPr.getAttribute('strike')),
          c: solid(rPr), a: alphaIn(rPr), h: mark ? colorOf(mark) : undefined, l: validValue('l', url) ? url : undefined,
        });
      }
      if (!size && text.slice(part.s, part.e).trim()) size = (+rPr?.getAttribute('sz') / 100 || sizeAt(+pPr?.getAttribute('lvl') || 0)) * (96 / 72) * shrunk;
      if (part.e > part.s) parts.push(part);
    }
  }
  // Gilt etwas für den ganzen Text, gehört es an das Element. Abschnitte nur aus Leerraum entscheiden dabei nicht mit.
  const seen = parts.filter((r) => text.slice(r.s, r.e).trim());
  const whole = (k) => seen.length > 0 && seen.every((r) => r[k]);
  // Fett und Farbe des Elements gibt der erste Abschnitt vor; was danach anders aussieht, steht in den Bereichen.
  // Fehlt irgendwo die Farbe, gilt dort die übliche: Dann ist auch die des ersten Abschnitts nur dessen eigene.
  const bold = !!seen[0]?.b;
  const color = seen.every((r) => r.c || r.l) ? seen[0]?.c : undefined;
  const own = { b: bold, i: whole('i'), u: whole('u') && !seen.some((r) => r.l), x: whole('x') };
  const lead = text.length - text.trimStart().length;
  const trimmed = text.trim();
  const runs = clean(parts.map((r) => {
    const o = { s: r.s - lead, e: r.e - lead };
    for (const k of ['b', 'i', 'u', 'x']) if (!!r[k] !== own[k] && !(k === 'u' && r.l)) o[k] = !!r[k];
    if (r.c && r.c !== color) o.c = r.c;
    if (r.h) o.h = r.h;
    if (r.l) o.l = r.l;
    return o;
  }).filter((r) => r.e > 0 && Object.keys(r).length > 2), trimmed.length);
  const flags = Object.fromEntries([['italic', own.i], ['underline', own.u], ['strike', own.x]].filter(([, v]) => v));
  return { text: trimmed, size, bold, color, align, alpha: seen[0]?.a ?? 1, extra: { ...flags, ...(runs.length ? { runs } : {}) } };
}

// Platzhalter: Lage, Textart und Formatvorlage (lstStyle)
function placeholders(doc) {
  const map = new Map();
  for (const sp of all(doc, 'p', 'sp')) {
    const ph = q(sp, 'p', 'ph');
    if (!ph) continue;
    const type = ph.getAttribute('type'), entry = { box: xfrmOf(child(sp, 'spPr')), type, style: child(child(sp, 'txBody'), 'lstStyle') };
    map.set('idx:' + ph.getAttribute('idx'), entry);
    if (type) map.set('type:' + type, entry);
  }
  return map;
}

// Was Layout und Master zum Platzhalter einer Folie sagen: { from (das Nähere zuerst), type (Art) }. Die Nummer (idx) verbindet nur Folie und Layout, im
// Master zählt die Art: Dort trägt etwa das Datum die Nummer, die im Layout der zweite Inhalt hat.
const PARENT = { ctrTitle: 'title', title: 'title', dt: 'dt', ftr: 'ftr', sldNum: 'sldNum' };
function inherited(sp, { layout, master }) {
  const ph = q(sp, 'p', 'ph');
  if (!ph) return { from: [], type: null };
  const own = ph.getAttribute('type'), idx = ph.getAttribute('idx');
  const near = (own && idx === null ? null : layout.get('idx:' + idx)) || layout.get('type:' + own) || layout.get('type:' + { ctrTitle: 'title', subTitle: 'body' }[own]);
  const type = PARENT[own || near?.type] || 'body';
  return { from: [near, master.get('type:' + type)].filter(Boolean), type };
}

// Schriftgröße in Punkten für Text ohne eigene Angabe, wie PowerPoint sie sucht: Form, Layout, Master, Vorgabe der Datei
function sizesOf(node, { from, type }, ctx) {
  const styles = type === 'title' ? 'titleStyle' : type === 'body' ? 'bodyStyle' : 'otherStyle';
  const chain = [child(child(node, 'txBody'), 'lstStyle'), ...from.map((e) => e.style), type ? child(ctx.txStyles, styles) : ctx.defaults];
  return (level) => {
    for (const list of chain) {
      const sz = +child(child(list, `lvl${level + 1}pPr`), 'defRPr')?.getAttribute('sz');
      if (sz) return sz / 100;
    }
    return 18;
  };
}

// Ein Logo steht oft auf jeder Folie: gelesen wird es einmal
export async function picture(zip, path, ctx) {
  if (!ctx.pictures.has(path)) ctx.pictures.set(path, await dataUrl(zip, path));
  const src = ctx.pictures.get(path);
  if (!src || src.length > ctx.room.left) return null;
  ctx.room.left -= src.length;
  return src;
}

async function dataUrl(zip, path) {
  const ext = (/\.([a-z0-9]+)$/i.exec(path) || [])[1]?.toLowerCase();
  const mime = MIME[ext];
  const bytes = mime && await zip.read(path);
  if (!bytes || bytes.length > MAX_IMAGE) return null;
  let bin = '';
  for (let i = 0; i < bytes.length; i += 32768) bin += String.fromCharCode(...bytes.subarray(i, i + 32768));
  return `data:${mime};base64,${btoa(bin)}`;
}

// Lage in der Datei auf das Board übertragen. at: Punkt, sx und sy: Streckung, rot und flip: Drehung und Spiegelung links/rechts aller Gruppen darum
const even = (tx) => Math.abs(tx.sx / tx.sy - 1) < 0.01;
const centerOf = (b) => ({ x: b.x + b.w / 2, y: b.y + b.h / 2 });

function place(b, tx) {
  const c = tx.at(centerOf(b)), w = Math.max(2, b.w * tx.sx), h = Math.max(2, b.h * tx.sy), r = (v) => Math.round(v * 1000) / 1000;
  return { x: r(c.x - w / 2), y: r(c.y - h / 2), w: r(w), h: r(h) };
}

// Drehung eines Teils samt seiner Gruppen. In Gruppen mit ungleicher Streckung stimmte der eigene Winkel nicht mehr: dort bleibt das Teil gerade.
function turnOf(box, tx, ctx) {
  const own = box.rot % 180 && !even(tx) ? 0 : box.rot;
  if (own !== box.rot) ctx.skipped.turns++;
  return tx.rot + (tx.flip ? -own : own);
}
const rotation = (deg) => (normAngle(deg) ? { rotation: normAngle(deg) } : {});

function grouped(pr, tx, ctx) {
  const n = (el, k) => +el.getAttribute(k) / EMU, box = xfrmOf(pr), g = child(pr, 'xfrm');
  const chOff = child(g, 'chOff') || child(g, 'off'), chExt = child(g, 'chExt') || child(g, 'ext');
  const sx = box.w / (n(chExt, 'cx') || 1), sy = box.h / (n(chExt, 'cy') || 1), c = centerOf(box);
  const rot = turnOf(box, tx, ctx) + (box.flipV ? 180 : 0), own = (rot - tx.rot) * (tx.flip ? -1 : 1), flip = box.flipH !== box.flipV;
  return {
    sx: tx.sx * sx, sy: tx.sy * sy, rot, flip: tx.flip !== flip,
    at(p) {
      const x = box.x + (p.x - n(chOff, 'x')) * sx, y = box.y + (p.y - n(chOff, 'y')) * sy;
      return tx.at(rotatePoint({ x: flip ? 2 * c.x - x : x, y }, c, own));
    },
  };
}

// Linienende und Strichart, wie der Export sie schreibt (HEADS und dashXml in pptx-export.js)
const HEADS = { none: null, arrow: 'open', diamond: 'diamondFilled', oval: 'circle' };
const headOf = (ln, tag) => {
  const type = child(ln, tag)?.getAttribute('type') || 'none';
  return type in HEADS ? HEADS[type] : true;
};
const dashOf = (ln) => {
  const v = child(ln, 'prstDash')?.getAttribute('val') || 'solid';
  return v === 'solid' ? {} : { dash: /dot$/i.test(v) && !/dash/i.test(v) ? 'dotted' : 'dashed' };
};

// Strichstärke in Bildpunkten; ohne Angabe wie die Vorgabe des Boards
const widthOf = (ln) => (ln?.getAttribute('w') ? Math.max(0.5, Math.round(+ln.getAttribute('w') / EMU * 10) / 10) || 2 : 2);
const opacity = (alpha) => (alpha < 1 ? { opacity: Math.round(alpha * 100) / 100 } : {});

// Farbe und Deckkraft aus einer Fläche oder Linie, sonst aus dem Stil der Form. Was das Board nicht kennt, wird einfarbig und gezählt.
function paint(from, node, ref, ctx) {
  if (from && child(from, 'noFill')) return { alpha: 1, none: true };
  const flat = solid(from), alpha = from ? alphaIn(from) : 1;
  if (flat) return alpha < 0.01 ? { alpha: 1, none: true } : { color: flat, alpha };
  const odd = from && ['gradFill', 'pattFill', 'blipFill', 'grpFill'].some((k) => child(from, k));
  if (odd) ctx.skipped.fills++;
  return { color: (from && mixed(from)) || styled(node, ref), alpha: 1 };
}

function lineOf(node, spPr, ctx) {
  const ln = child(spPr, 'ln'), line = paint(ln, node, 'lnRef', ctx);
  // Eine Linie in unlesbarer Farbe bleibt eine Linie
  if (!line.color && !line.none && ln && kids(ln).some((c) => c.localName.endsWith('Fill'))) line.color = '#1a1a1a';
  return { ...line, ln };
}

function lookOf(node, spPr, ctx) {
  const fill = paint(spPr, node, 'fillRef', ctx), line = lineOf(node, spPr, ctx);
  return { ln: line.ln, fill: fill.color, line: line.color, alpha: fill.color ? fill.alpha : line.alpha };
}

// Eckenradius der Vorlage „roundRect“ in einem Kasten; fallback: Anteil ohne eigene Angabe
function radiusOf(prst, b, fallback = null) {
  if (prst?.getAttribute('prst') !== 'roundRect') return {};
  const own = +/^val (\d+)$/.exec(q(prst, 'a', 'gd')?.getAttribute('fmla'))?.[1] / 1e5, share = own >= 0 ? own : fallback;
  return share === null ? {} : { radius: Math.round(Math.min(0.5, share) * Math.min(b.w, b.h) * 10) / 10 };
}

// Zuschnitt eines Bildes. Negative Werte heißen: Das Bild ist kleiner als sein Rahmen, dann schrumpft der Kasten.
function cropped(node, box) {
  const src = child(child(node, 'blipFill'), 'srcRect');
  const [l, t, r, b] = ['l', 't', 'r', 'b'].map((k) => +src?.getAttribute(k) / 1e5 || 0), w = 1 - l - r, h = 1 - t - b;
  if ((!l && !t && !r && !b) || w <= 0 || h <= 0) return { box };
  const cut = Math.max, x0 = cut(0, l), y0 = cut(0, t), x1 = 1 - cut(0, r), y1 = 1 - cut(0, b);
  const inner = { ...box, x: box.x + ((x0 - l) / w) * box.w, y: box.y + ((y0 - t) / h) * box.h, w: ((x1 - x0) / w) * box.w, h: ((y1 - y0) / h) * box.h };
  const c = rotatePoint(centerOf(inner), centerOf(box), box.rot);
  const crop = { x: x0, y: y0, w: x1 - x0, h: y1 - y0 };
  return { box: { ...inner, x: c.x - inner.w / 2, y: c.y - inner.h / 2 }, crop: crop.w < 1 || crop.h < 1 ? crop : undefined };
}

// Weg eines Verbinders: [Anfang, Knicke …, Ende] auf dem Board
function pathOf(geom, box, tx) {
  const kind = geom?.getAttribute('prst') || 'line', adj = new Map(all(geom, 'a', 'gd').map((g) => [g.getAttribute('name'), +/^val (-?\d+)$/.exec(g.getAttribute('fmla'))?.[1] / 1e5]));
  const share = (v) => {
    const own = v === 's' ? 0 : v === 'e' ? 1 : adj.get('adj' + v);
    return Number.isFinite(own) ? own : 0.5;
  };
  const at = ([u, v]) => {
    const x = box.flipH ? 1 - share(u) : share(u), y = box.flipV ? 1 - share(v) : share(v);
    const p = tx.at(rotatePoint({ x: box.x + x * box.w, y: box.y + y * box.h }, centerOf(box), box.rot));
    return { x: Math.round(p.x * 1000) / 1000, y: Math.round(p.y * 1000) / 1000 };
  };
  return { points: [['s', 's'], ...(BENDS[kind] || []), ['e', 'e']].map(at), curved: /^curved/.test(kind) };
}

async function readShapes(zip, tree, map, ctx, tx) {
  const out = [];
  if (!tree) return out;
  for (const node of kids(tree)) {
    const bare = node.localName === 'sp' && /^(line|straightConnector1)$/.test(child(child(node, 'spPr'), 'prstGeom')?.getAttribute('prst')) && !textOf(child(node, 'txBody')).text;
    const kind = bare ? 'cxnSp' : node.localName; // Linien gibt es auch als Form
    if (kind === 'sp') {
      const spPr = child(node, 'spPr'), from = inherited(node, ctx);
      const box = xfrmOf(spPr) || from.from.find((e) => e.box)?.box;
      const t = textOf(child(node, 'txBody'), map, sizesOf(node, from, ctx));
      // Platzhalter, die niemand ausgefüllt hat, zeigt auch PowerPoint nicht
      const blank = !t.text && !!q(node, 'p', 'ph');
      if (!box) {
        if (!blank) ctx.skipped.other++;
        continue;
      }
      const prst = child(spPr, 'prstGeom'), geom = prst?.getAttribute('prst') || (child(spPr, 'custGeom') ? 'custom' : '');
      const { ln, fill, line, alpha } = lookOf(node, spPr, ctx);
      if (!t.text && !fill && !line) {
        if (!blank) ctx.skipped.other++;
        continue;
      }
      const field = !geom || node.getElementsByTagNameNS(NS.p, 'cNvSpPr')[0]?.getAttribute('txBox') === '1';
      // Texte auf dem Board haben weder Rahmen noch Umriss, und ihre Deckkraft gilt für Schrift und Fläche zusammen. Alles andere wird eine Form.
      const isText = t.text && !line && (!fill || (field && ['', 'rect'].includes(geom) && alpha === t.alpha));
      const fontSize = Math.round(t.size || 24), turn = turnOf(box, tx, ctx), flipH = box.flipH !== tx.flip, own = turn + (box.flipV ? 180 : 0);
      if (isText) {
        out.push({ id: uid(), type: 'text', ...place(box, tx), text: t.text, fontSize, bold: t.bold || undefined, color: t.color, fill, align: t.align || 'left', autoHeight: false, ...opacity(t.alpha), ...t.extra, ...rotation(own) });
        continue;
      }
      if (geom && !GEOM.has(geom)) ctx.skipped.shapes++;
      // Auf den Kopf gestellte Formen stellen in PowerPoint auch ihren Text auf den Kopf
      const { shape, rotation: deg, ok } = orient(GEOM.get(geom) || 'rect', turn, { flipH, flipV: box.flipV, text: t.text ? own : null });
      if (!ok) ctx.skipped.turns++;
      const at = place(box, tx);
      const valign = { t: 'top', b: 'bottom', ctr: undefined }[child(child(node, 'txBody'), 'bodyPr')?.getAttribute('anchor') || (field ? 't' : 'ctr')];
      out.push({
        id: uid(), type: 'shape', shape, ...at, text: t.text, fontSize, bold: t.bold || undefined, textColor: t.color, align: t.align || (field ? 'left' : undefined), valign,
        fill: fill || 'transparent', stroke: line || 'transparent', strokeWidth: widthOf(line && ln), ...radiusOf(prst, at), ...dashOf(ln), ...opacity(alpha), ...t.extra, ...rotation(deg),
      });
    } else if (kind === 'pic') {
      const spPr = child(node, 'spPr'), whole = xfrmOf(spPr) || inherited(node, ctx).from.find((e) => e.box)?.box;
      if (!whole) {
        ctx.skipped.images++;
        continue;
      }
      const blip = q(node, 'a', 'blip'), id = blip?.getAttributeNS(NS.r, 'embed');
      const src = id && map.has(id) ? await picture(zip, map.get(id).path, ctx) : null;
      if (!src) {
        ctx.skipped.images++;
        continue;
      }
      const { box, crop } = cropped(node, whole), prst = child(spPr, 'prstGeom'), geom = prst?.getAttribute('prst') || (child(spPr, 'custGeom') ? 'custom' : 'rect'), at = place(box, tx);
      if (box.flipH !== (tx.flip !== box.flipV)) ctx.skipped.turns++; // Bilder spiegelt das Board nicht
      if (!['rect', 'roundRect', 'ellipse'].includes(geom)) ctx.skipped.outlines++;
      out.push({ id: uid(), type: 'image', ...at, src, crop, ...radiusOf(prst, at, 0.16667), ...(geom === 'ellipse' ? { mask: 'circle' } : {}), ...opacity(+child(blip, 'alphaModFix')?.getAttribute('amt') / 1e5 || 1), ...rotation(turnOf(box, tx, ctx) + (box.flipV ? 180 : 0)) });
    } else if (kind === 'cxnSp') {
      const spPr = child(node, 'spPr'), box = xfrmOf(spPr);
      if (!box) {
        ctx.skipped.other++;
        continue;
      }
      const { ln, color, none } = lineOf(node, spPr, ctx);
      if (none) {
        ctx.skipped.other++;
        continue;
      }
      const { points, curved } = pathOf(child(spPr, 'prstGeom'), box, tx);
      out.push({ id: uid(), type: 'connector', from: points[0], to: points.at(-1), ...(points.length > 2 ? { waypoints: points.slice(1, -1) } : {}), routing: curved ? 'curve' : 'straight', stroke: color || '#1a1a1a', strokeWidth: widthOf(ln), arrowEnd: headOf(ln, 'tailEnd') || false, ...(headOf(ln, 'headEnd') ? { arrowStart: headOf(ln, 'headEnd') } : {}), ...dashOf(ln) });
    } else if (kind === 'graphicFrame') {
      const tbl = q(node, 'a', 'tbl');
      const x = child(node, 'xfrm');
      if (!tbl || !x) {
        ctx.skipped.other++;
        continue;
      }
      const off = child(x, 'off'), ext = child(x, 'ext');
      const box = { x: +off.getAttribute('x') / EMU, y: +off.getAttribute('y') / EMU, w: +ext.getAttribute('cx') / EMU, h: +ext.getAttribute('cy') / EMU };
      const rows = kids(tbl).filter((c) => c.localName === 'tr').map((tr) => kids(tr).filter((c) => c.localName === 'tc').map((tc) => textOf(child(tc, 'txBody')).text));
      const widest = rows.reduce((n, r) => Math.max(n, r.length), 1), cols = Math.min(MAX_COLS, widest);
      // Größer wird eine Tabelle auf dem Board nicht: Das zählt als nicht übernommen
      if (rows.length > MAX_ROWS || widest > MAX_COLS) ctx.skipped.other++;
      // Verbundene Zellen; die verdeckten stehen in der Datei als eigene Zellen (hMerge, vMerge)
      const styles = kids(tbl).filter((c) => c.localName === 'tr').map((tr) => kids(tr).filter((c) => c.localName === 'tc').map((tc) => {
        const covered = ['hMerge', 'vMerge'].some((k) => ['1', 'true'].includes(tc.getAttribute(k)));
        return covered ? null : globalThis.TableOps?.withSpan(null, Number(tc.getAttribute('rowSpan')) || 1, Number(tc.getAttribute('gridSpan')) || 1) ?? null;
      }));
      const widths = all(tbl, 'a', 'gridCol').map((g) => +g.getAttribute('w'));
      const sum = widths.reduce((s, v) => s + v, 0) || 1;
      out.push({ id: uid(), type: 'table', ...place(box, tx), rows: Math.min(MAX_ROWS, rows.length), cols, cells: rows.slice(0, MAX_ROWS).map((r) => Array.from({ length: cols }, (_, c) => r[c] ?? '')), header: true, fontSize: 14, ...(styles.some((r) => r.some(Boolean)) ? { styles } : {}), ...(widths.length === cols ? { colW: widths.map((w) => w / sum) } : {}) });
    } else if (kind === 'grpSp') {
      const pr = child(node, 'grpSpPr');
      if (!xfrmOf(pr)) {
        ctx.skipped.other++;
        continue;
      }
      out.push(...await readShapes(zip, node, map, ctx, grouped(pr, tx, ctx)));
    } else if (!['nvGrpSpPr', 'grpSpPr', 'extLst'].includes(kind)) ctx.skipped.other++;
  }
  return out;
}

const NO_LAYOUT = { layout: new Map(), master: new Map(), txStyles: null, docs: [] };

// Platzhalter eines Layouts und seines Masters samt Textvorlagen. docs: beide Dateien, die nähere zuerst. seen: Master nach Pfad, viele Layouts teilen sich einen
async function readLayout(zip, path, seen) {
  const doc = xml(await zip.text(path));
  const masterRel = [...(await rels(zip, path)).values()].find((r) => r.type.endsWith('/slideMaster'));
  const key = masterRel && 'master:' + masterRel.path;
  if (key && !seen.has(key)) {
    const m = xml(await zip.text(masterRel.path));
    seen.set(key, { doc: m, places: placeholders(m), txStyles: child(m.documentElement, 'txStyles') });
  }
  const up = key && seen.get(key);
  return { layout: placeholders(doc), master: up?.places || new Map(), txStyles: up?.txStyles || null, docs: [doc, ...(up ? [up.doc] : [])] };
}

// Hintergrund einer Folie: ihr eigener, sonst der von Layout oder Master. Verläufe, Muster und Bilder zählen als vereinfacht.
function groundOf(docs, ctx) {
  const bg = docs.map((d) => child(q(d, 'p', 'cSld'), 'bg')).find(Boolean), own = child(bg, 'bgPr'), ref = child(bg, 'bgRef');
  if (!bg) return '#ffffff';
  // bgRef: Farbe zu einer Füllung des Designs, ab 1002 meist mit Verlauf oder Bild
  const flat = own ? solid(own) : +ref?.getAttribute('idx') % 1000 ? colorOf(ref) : undefined;
  if (own ? !flat && !child(own, 'noFill') : +ref?.getAttribute('idx') > 1001) ctx.skipped.backgrounds++;
  return (flat || (own && mixed(own)) || '#ffffff').toLowerCase();
}

const shapeTree = (doc) => q(q(doc, 'p', 'cSld'), 'p', 'spTree');

export async function parsePptx(buffer) {
  try {
    return await readSlides(await readZip(buffer, { everyRead: true }));
  } catch (e) {
    throw e.message === TOO_BIG ? Object.assign(e, { tooLarge: true }) : e;
  }
}

async function readSlides(zip) {
  const presPath = 'ppt/presentation.xml';
  const presText = await zip.text(presPath);
  if (!presText) throw new Error('pptx');
  const pres = xml(presText);
  readScheme(await zip.text('ppt/theme/theme1.xml'));
  // sldSz ist optional; PowerPoint nimmt dann 4:3 an
  const size = q(pres, 'p', 'sldSz');
  const w = (+size?.getAttribute('cx') || 9144000) / EMU, h = (+size?.getAttribute('cy') || 6858000) / EMU;
  const presRels = await rels(zip, presPath);
  const skipped = { slides: 0, images: 0, speakerNotes: 0, backgrounds: 0, shapes: 0, outlines: 0, turns: 0, fills: 0, other: 0 };
  const defaults = child(pres.documentElement, 'defaultTextStyle');
  const out = [];
  const pictures = new Map(), room = { left: MAX_PICTURES }, layouts = new Map();
  let index = 0;
  for (const s of all(pres, 'p', 'sldId')) {
    const rel = presRels.get(s.getAttributeNS(NS.r, 'id'));
    // Fehlt eine Folie im Archiv, geht der Rest trotzdem
    const slideText = rel && await zip.text(rel.path);
    if (!slideText) {
      skipped.slides++;
      continue;
    }
    const doc = xml(slideText);
    const map = await rels(zip, rel.path);
    const notesRel = [...map.values()].find((r) => r.type.endsWith('/notesSlide'));
    const notes = notesRel && await zip.text(notesRel.path);
    if (notes && all(xml(notes), 'p', 'sp').some((sp) => q(sp, 'p', 'ph')?.getAttribute('type') === 'body' && textOf(child(sp, 'txBody')).text)) skipped.speakerNotes++;
    const layoutRel = [...map.values()].find((r) => r.type.endsWith('/slideLayout'));
    if (layoutRel && !layouts.has(layoutRel.path)) layouts.set(layoutRel.path, await readLayout(zip, layoutRel.path, layouts));
    const base = layouts.get(layoutRel?.path) || NO_LAYOUT, docs = [doc, ...base.docs];
    clrMap = docs.map((d) => child(child(d.documentElement, 'clrMapOvr'), 'overrideClrMapping') || child(d.documentElement, 'clrMap')).find(Boolean) || null;
    const ctx = { ...base, defaults, skipped, pictures, room };
    const x = index * (w + SLIDE_GAP);
    const title = all(doc, 'p', 'sp').map((sp) => (q(sp, 'p', 'ph')?.getAttribute('type') || '').toLowerCase().includes('title') ? textOf(child(sp, 'txBody')).text : '').find(Boolean);
    index++;
    out.push({ id: uid(), type: 'frame', x, y: 0, w, h, title: title || T`Folie ${index}`, order: index, fill: groundOf(docs, ctx), ...(['0', 'false'].includes(doc.documentElement.getAttribute('show')) ? { slideOff: true } : {}) });
    out.push(...await readShapes(zip, shapeTree(doc), map, ctx, { sx: 1, sy: 1, rot: 0, flip: false, at: (p) => ({ x: x + p.x, y: p.y }) }));
  }
  return { elements: out.map((e, i) => ({ ...e, z: i + 1 })), skipped };
}
