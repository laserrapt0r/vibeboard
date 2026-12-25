// Import von PowerPoint (.pptx): Jede Folie wird ein Frame, Texte, Formen, Bilder, Linien und Tabellen bleiben bearbeitbar
import { T } from './i18n.js';
import { uid } from './util.js';
import { readZip, TOO_BIG } from './zip.js';
import { normAngle } from './render.js';

const EMU = 9525; // Einheiten je Pixel bei 96 dpi
const SLIDE_GAP = 120;
const MAX_IMAGE = 6 * 1024 * 1024;
const MAX_PICTURES = 100 * 1024 * 1024; // Zeichen aller Bilder im Ergebnis, je Verwendung gezählt
const MAX_ROWS = 200, MAX_COLS = 50; // wie size in table-ops.js
const NS = { a: 'http://schemas.openxmlformats.org/drawingml/2006/main', p: 'http://schemas.openxmlformats.org/presentationml/2006/main', r: 'http://schemas.openxmlformats.org/officeDocument/2006/relationships' };
const GEOM = {
  rect: 'rect', roundRect: 'roundrect', ellipse: 'ellipse', triangle: 'triangle', diamond: 'diamond', hexagon: 'hexagon', parallelogram: 'parallelogram',
  trapezoid: 'trapezoid', star5: 'star', cloud: 'cloud', can: 'cylinder', flowChartProcess: 'rect', flowChartDecision: 'diamond', flowChartTerminator: 'pill', flowChartDocument: 'document',
};
const MIME = { png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', gif: 'image/gif', webp: 'image/webp' };

const xml = (s) => new DOMParser().parseFromString(s, 'application/xml');
const q = (el, ns, name) => (el ? el.getElementsByTagNameNS(NS[ns], name)[0] || null : null);
const all = (el, ns, name) => (el ? [...el.getElementsByTagNameNS(NS[ns], name)] : []);
const kids = (el) => [...el.children];
const child = (el, name) => (el ? kids(el).find((c) => c.localName === name) || null : null);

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
    flipH: x.getAttribute('flipH') === '1', flipV: x.getAttribute('flipV') === '1',
    // Drehung im Uhrzeigersinn in 60000stel Grad
    rot: Number(x.getAttribute('rot')) / 60000 || 0,
  };
}

// Farben des Designs (dk1, lt1, accent1 …), gilt für die gerade gelesene Datei
let scheme = new Map();
const SCHEME_ALIAS = { tx1: 'dk1', tx2: 'dk2', bg1: 'lt1', bg2: 'lt2' };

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
  const sc = child(node, 'schemeClr');
  const hex = sc && scheme.get(SCHEME_ALIAS[sc.getAttribute('val')] || sc.getAttribute('val'));
  return hex ? shade(hex, sc) : undefined;
}

const solid = (node) => {
  const fill = node && child(node, 'solidFill');
  return fill ? colorOf(fill) : undefined;
};

// Standardformen aus PowerPoint erhalten Füllung und Linie über ihren Stil
const styled = (sp, name) => {
  const ref = child(child(sp, 'style'), name);
  return ref && +ref.getAttribute('idx') > 0 ? colorOf(ref) : undefined;
};

// links: Beziehungen der Folie, für Adressen an Wörtern. Schnitt und Farbe des Elements kommen wie bisher vom ersten Textlauf mit einer
// Angabe; was davon abweicht, wird zur Formatierung einzelner Wörter (runs).
function textOf(txBody, links = null) {
  if (!txBody) return { text: '' };
  const { clean, validValue } = globalThis.TextRuns;
  const paras = kids(txBody).filter((c) => c.localName === 'p');
  const parts = [];
  let text = '';
  let size, align;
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
        const on = (name) => ['1', 'true'].includes(rPr.getAttribute(name));
        if (!size && rPr.getAttribute('sz')) size = (+rPr.getAttribute('sz') / 100) * (96 / 72);
        const mark = child(rPr, 'highlight');
        const url = links?.get(child(rPr, 'hlinkClick')?.getAttributeNS(NS.r, 'id'))?.url;
        Object.assign(part, {
          b: on('b'), i: on('i'), u: !['none', '', null].includes(rPr.getAttribute('u')), x: !['noStrike', '', null].includes(rPr.getAttribute('strike')),
          c: solid(rPr), h: mark ? colorOf(mark) : undefined, l: validValue('l', url) ? url : undefined,
        });
      }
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
  return { text: trimmed, size, bold, color, align, extra: { ...flags, ...(runs.length ? { runs } : {}) } };
}

function placeholders(doc) {
  const map = new Map();
  for (const sp of all(doc, 'p', 'sp')) {
    const ph = q(sp, 'p', 'ph');
    const box = xfrmOf(child(sp, 'spPr'));
    if (!ph || !box) continue;
    map.set('idx:' + ph.getAttribute('idx'), box);
    if (ph.getAttribute('type')) map.set('type:' + ph.getAttribute('type'), box);
  }
  return map;
}

function inherited(sp, layout, master) {
  const ph = q(sp, 'p', 'ph');
  if (!ph) return null;
  const type = ph.getAttribute('type');
  const keys = ['idx:' + ph.getAttribute('idx'), 'type:' + type, type === 'ctrTitle' ? 'type:title' : '', type === 'subTitle' ? 'type:body' : ''];
  for (const m of [layout, master]) for (const k of keys) if (m.has(k)) return m.get(k);
  return null;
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

// Drehung einer Form übernehmen. In Gruppen mit ungleicher Streckung stimmte der Winkel nicht mehr: dort gerade lassen.
function turned(box, tx) {
  const r = normAngle(box.rot);
  return r && Math.abs(tx.sx - tx.sy) < 1e-6 ? { rotation: r } : {};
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

async function readShapes(zip, tree, map, ctx, tx) {
  const out = [];
  if (!tree) return out;
  const place = (b) => ({ x: ctx.x + tx.ox + b.x * tx.sx, y: ctx.y + tx.oy + b.y * tx.sy, w: Math.max(2, b.w * tx.sx), h: Math.max(2, b.h * tx.sy) });
  for (const node of kids(tree)) {
    const kind = node.localName;
    if (kind === 'sp') {
      const spPr = child(node, 'spPr');
      const box = xfrmOf(spPr) || inherited(node, ctx.layout, ctx.master);
      const t = textOf(child(node, 'txBody'), map);
      // Platzhalter, die niemand ausgefüllt hat, zeigt auch PowerPoint nicht
      const blank = !t.text && !!q(node, 'p', 'ph');
      if (!box) {
        if (!blank) ctx.skipped.other++;
        continue;
      }
      const geom = child(spPr, 'prstGeom')?.getAttribute('prst');
      const noFill = !!child(spPr, 'noFill');
      const fill = solid(spPr) || (noFill ? undefined : styled(node, 'fillRef'));
      const ln = child(spPr, 'ln');
      const line = (ln && solid(ln)) || (ln && child(ln, 'noFill') ? undefined : styled(node, 'lnRef'));
      const isText = node.getElementsByTagNameNS(NS.p, 'cNvSpPr')[0]?.getAttribute('txBox') === '1' || (!geom && !fill) || (geom === 'rect' && !fill && !solid(ln || spPr) && t.text);
      if (!t.text && !fill && !line) {
        if (!blank) ctx.skipped.other++;
        continue;
      }
      const fontSize = Math.round(t.size || 18);
      const turn = turned(box, tx);
      if (isText) out.push({ id: uid(), type: 'text', ...place(box), text: t.text, fontSize, bold: t.bold || undefined, color: t.color, align: t.align || 'left', autoHeight: false, ...t.extra, ...turn });
      else out.push({ id: uid(), type: 'shape', shape: GEOM[geom] || 'rect', ...place(box), text: t.text, fontSize, bold: t.bold || undefined, textColor: t.color, fill: fill || 'transparent', stroke: line || (fill ? 'transparent' : '#1a1a1a'), strokeWidth: 2, ...t.extra, ...turn });
    } else if (kind === 'pic') {
      const box = xfrmOf(child(node, 'spPr')) || inherited(node, ctx.layout, ctx.master);
      if (!box) {
        ctx.skipped.images++;
        continue;
      }
      const id = q(node, 'a', 'blip')?.getAttributeNS(NS.r, 'embed');
      const src = id && map.has(id) ? await picture(zip, map.get(id).path, ctx) : null;
      if (src) out.push({ id: uid(), type: 'image', ...place(box), src, ...turned(box, tx) });
      else ctx.skipped.images++;
    } else if (kind === 'cxnSp') {
      const box = xfrmOf(child(node, 'spPr'));
      if (!box) {
        ctx.skipped.other++;
        continue;
      }
      const b = place(box);
      const ln = child(child(node, 'spPr'), 'ln');
      const [x1, x2] = box.flipH ? [b.x + b.w, b.x] : [b.x, b.x + b.w];
      const [y1, y2] = box.flipV ? [b.y + b.h, b.y] : [b.y, b.y + b.h];
      out.push({ id: uid(), type: 'connector', from: { x: x1, y: y1 }, to: { x: x2, y: y2 }, routing: 'straight', stroke: (ln && solid(ln)) || '#1a1a1a', strokeWidth: 2, arrowEnd: headOf(ln, 'tailEnd') || false, ...(headOf(ln, 'headEnd') ? { arrowStart: headOf(ln, 'headEnd') } : {}), ...dashOf(ln) });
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
      out.push({ id: uid(), type: 'table', ...place(box), rows: Math.min(MAX_ROWS, rows.length), cols, cells: rows.slice(0, MAX_ROWS).map((r) => Array.from({ length: cols }, (_, c) => r[c] ?? '')), header: true, fontSize: 14, ...(styles.some((r) => r.some(Boolean)) ? { styles } : {}), ...(widths.length === cols ? { colW: widths.map((w) => w / sum) } : {}) });
    } else if (kind === 'grpSp') {
      const pr = child(child(node, 'grpSpPr'), 'xfrm');
      if (!pr) {
        ctx.skipped.other++;
        continue;
      }
      const n = (el, k) => +el.getAttribute(k) / EMU;
      const off = child(pr, 'off'), ext = child(pr, 'ext'), chOff = child(pr, 'chOff'), chExt = child(pr, 'chExt');
      const sx = n(ext, 'cx') / (n(chExt, 'cx') || 1), sy = n(ext, 'cy') / (n(chExt, 'cy') || 1);
      out.push(...await readShapes(zip, node, map, ctx, {
        sx: tx.sx * sx, sy: tx.sy * sy, ox: tx.ox + (n(off, 'x') - n(chOff, 'x') * sx) * tx.sx, oy: tx.oy + (n(off, 'y') - n(chOff, 'y') * sy) * tx.sy,
      }));
    } else if (!['nvGrpSpPr', 'grpSpPr', 'extLst'].includes(kind)) ctx.skipped.other++;
  }
  return out;
}

// Platzhalter eines Layouts und seines Masters. seen: Master nach Pfad, viele Layouts teilen sich einen
async function readLayout(zip, path, seen) {
  const layout = placeholders(xml(await zip.text(path)));
  const masterRel = [...(await rels(zip, path)).values()].find((r) => r.type.endsWith('/slideMaster'));
  const key = masterRel && 'master:' + masterRel.path;
  if (key && !seen.has(key)) seen.set(key, placeholders(xml(await zip.text(masterRel.path))));
  return { layout, master: (key && seen.get(key)) || new Map() };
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
  const skipped = { slides: 0, images: 0, speakerNotes: 0, other: 0 };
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
    const { layout, master } = layouts.get(layoutRel?.path) || { layout: new Map(), master: new Map() };
    const x = index * (w + SLIDE_GAP);
    const title = all(doc, 'p', 'sp').map((sp) => (q(sp, 'p', 'ph')?.getAttribute('type') || '').toLowerCase().includes('title') ? textOf(child(sp, 'txBody')).text : '').find(Boolean);
    index++;
    out.push({ id: uid(), type: 'frame', x, y: 0, w, h, title: title || T`Folie ${index}`, order: index, fill: '#ffffff', ...(['0', 'false'].includes(doc.documentElement.getAttribute('show')) ? { slideOff: true } : {}) });
    out.push(...await readShapes(zip, shapeTree(doc), map, { x, y: 0, layout, master, skipped, pictures, room }, { sx: 1, sy: 1, ox: 0, oy: 0 }));
  }
  return { elements: out.map((e, i) => ({ ...e, z: i + 1 })), skipped };
}
