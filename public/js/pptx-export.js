// Export nach PowerPoint: Jeder Frame wird eine Folie. Text, Formen, Linien, Bilder und Tabellen bleiben in PowerPoint
// bearbeitbar, alles andere (Karten, Diagramme, Code, Zeichnungen) kommt als Bild.
import { headingLevel, connectorGeom, textLayout, elBounds, visibleCells, tableLayout, cellStyle, laneLayout, LANE_LOOK, labelBelow, labelInk, faceOf, shapeTextBox, iconForExport, exportInk, ROUNDABLE, cornerRadius, groundFor, alphaOf, shownFill, rotOf, rotatePoint, rectOf, imageFrame, headType } from './render.js';
import { T, LANG } from './i18n.js';
import { isIconKey, iconsFor } from './icons.js';
import { pngDataUrl, noteMissing } from './exporter.js';
import { contrastText, inkOn, blend, titleInkOn, unionRect, listItem, measure, fontOf, fontPx, officeFont } from './util.js';
import { writeZip } from './zip.js';

const EMU = 9525;
const SLIDE_W = 1280, SLIDE_H = 720; // 16:9 in Pixeln
const TITLE_BOX = { x: 40, y: 16, w: 1200, h: 56 }; // Folientitel: Die Inhalte rücken darunter
const TITLE_BAND = TITLE_BOX.y + TITLE_BOX.h + 8;
// Formen des Boards und ihre Vorlage in PowerPoint; der Import liest die Liste rückwärts
export const PRST = {
  rect: 'rect', roundrect: 'roundRect', ellipse: 'ellipse', triangle: 'triangle', diamond: 'diamond', hexagon: 'hexagon', parallelogram: 'parallelogram',
  trapezoid: 'trapezoid', star: 'star5', pill: 'flowChartTerminator', cloud: 'cloud', cylinder: 'can', document: 'flowChartDocument',
  pentagon: 'pentagon', octagon: 'octagon', leftarrow: 'leftArrow', doublearrow: 'leftRightArrow', chevron: 'chevron', arrowflag: 'homePlate', snipcorner: 'snip1Rect',
  braceleft: 'leftBrace', braceright: 'rightBrace', preparation: 'flowChartPreparation', directstorage: 'flowChartMagneticDrum', punchcard: 'flowChartPunchedCard', punchtape: 'flowChartPunchedTape',
  fcsort: 'flowChartSort', fcmerge: 'flowChartMerge', fcextract: 'flowChartExtract', collate: 'flowChartCollate', storeddata: 'flowChartOnlineStorage', fcconnector: 'flowChartConnector',
  seqaccess: 'flowChartMagneticTape', erkey: 'ellipse', dfdprocess: 'ellipse', cloudround: 'cloud', cloudwide: 'cloud',
};
const XMLNS = 'xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main"';
const REL = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
const HEAD = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n';

/** Text für XML: ohne Zeichen, die dort nicht vorkommen dürfen */
export const x = (s) => String(s ?? '').replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\ufffe\uffff]/g, '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const emu = (v) => Math.round(v * EMU);
export const hex = (c) => (/^#[0-9a-f]{6}$/i.test(c || '') ? c.slice(1).toUpperCase() : /^#[0-9a-f]{3}$/i.test(c || '') ? [...c.slice(1)].map((d) => d + d).join('').toUpperCase() : null);
const clr = (c, alpha = 1) => `<a:solidFill><a:srgbClr val="${hex(c)}"${alpha < 1 ? `><a:alpha val="${Math.round(alpha * 1e5)}"/></a:srgbClr>` : '/>'}</a:solidFill>`;
// Farbe mit eigener Deckkraft (#rgba, #rrggbbaa, rgb(), rgba()): [Farbe als #rrggbb, Deckkraft]
export function tint(c) {
  const s = String(c || '').trim();
  const m = /^#(?:([0-9a-f]{3})([0-9a-f])|([0-9a-f]{6})([0-9a-f]{2}))$/i.exec(s);
  if (m) return ['#' + (m[1] || m[3]), parseInt(m[2] ? m[2] + m[2] : m[4], 16) / 255];
  const p = /^rgba?\(([^)]*)\)$/i.exec(s)?.[1].split(',').map((v) => v.trim());
  if (!p || p.length < 3) return [s, 1];
  const part = (v, full) => Math.max(0, Math.min(full, v.endsWith('%') ? (parseFloat(v) / 100) * full : parseFloat(v))) || 0;
  return ['#' + p.slice(0, 3).map((v) => Math.round(part(v, 255)).toString(16).padStart(2, '0')).join(''), p.length > 3 ? part(p[3], 1) : 1];
}
// Sprache der Oberfläche: Danach richten sich Rechtschreibprüfung und Vorlesestimme
const OFFICE_LANG = { de: 'de-DE', en: 'en-US', es: 'es-ES', fr: 'fr-FR' }[LANG] || 'en-US';
// Linienenden, die PowerPoint kennt; Querstrich und Krähenfuß gibt es dort nicht, sie werden zum Pfeil
const HEADS = { none: '', open: 'arrow', diamond: 'diamond', diamondFilled: 'diamond', circle: 'oval' };
const endXml = (tag, kind) => (HEADS[kind] === '' ? '' : `<a:${tag} type="${HEADS[kind] || 'triangle'}"/>`);
const dashXml = (dash) => (dash ? `<a:prstDash val="${dash === 'dotted' ? 'sysDot' : 'dash'}"/>` : '');
const ANCHOR = { top: 't', middle: 'ctr', bottom: 'b' };
const anchorOf = (v) => (Object.hasOwn(ANCHOR, v ?? '') ? ANCHOR[v] : 'ctr');
const fillXml = (c, alpha) => (hex(c) ? clr(c, alpha) : '<a:noFill/>');

// So nachsichtig wie der Server: Überzähliges hinter dem Ende der Daten darf nicht den ganzen Export abbrechen
export function dataBytes(url) {
  const raw = url.slice(url.indexOf(',') + 1).replace(/\s+/g, ''), end = raw.indexOf('='), data = end < 0 ? raw : raw.slice(0, end);
  const bin = atob(data.length % 4 === 1 ? data.slice(0, -1) : data);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

// lists: Listenpunkte (siehe listItem in util.js) mit hängendem Einzug wie auf dem Board. Zeichen und Einzug bleiben Text.
// runs: einzeln formatierte Wörter, je Abschnitt ein eigener Textlauf. link(url) legt die Beziehung an und liefert ihre Kennung.
function paragraphs(text, size, { color, textAlpha, bold, align, italic, underline, strike, lists = false, runs = null, link = null, font = '' }) {
  const pts = Math.round(Math.max(6, Math.min(200, size * 0.75)) * 100);
  const props = (r = {}) => {
    const ink = r.c || (r.h ? contrastText(r.h) : color);
    return `<a:rPr lang="${OFFICE_LANG}" sz="${pts}"${(r.b ?? bold) ? ' b="1"' : ''}${(r.i ?? italic) ? ' i="1"' : ''}${(r.u ?? (underline || !!r.l)) ? ' u="sng"' : ''}${(r.x ?? strike) ? ' strike="sngStrike"' : ''}>`
      + `${hex(ink) ? clr(ink, textAlpha) : ''}${hex(r.h) ? `<a:highlight><a:srgbClr val="${hex(r.h)}"/></a:highlight>` : ''}${font ? `<a:latin typeface="${officeFont(font)}"/><a:cs typeface="${officeFont(font)}"/>` : ''}${r.l && link ? `<a:hlinkClick r:id="${link(r.l)}"/>` : ''}</a:rPr>`;
  };
  const source = String(text || '');
  let at = 0;
  const line = (l) => {
    const from = at;
    at += l.length + 1;
    const parts = runs?.length ? globalThis.TextRuns.slices(runs, from, from + l.length) : [{ s: from, e: from + l.length }];
    return parts.map((r) => `<a:r>${props(r)}<a:t>${x(source.slice(r.s, r.e))}</a:t></a:r>`).join('');
  };
  const algn = { center: 'ctr', right: 'r', left: 'l' }[align] || 'l';
  const pPr = (l) => {
    const item = lists && algn === 'l' ? listItem(l) : null;
    if (!item) return `<a:pPr algn="${algn}"/>`;
    const hang = emu(measure(item.prefix, size, bold, italic, font));
    return `<a:pPr marL="${hang}" indent="${-hang}" algn="${algn}"><a:buNone/></a:pPr>`;
  };
  return source.split('\n').map((l) => `<a:p>${pPr(l)}${line(l) || `<a:endParaRPr lang="${OFFICE_LANG}" sz="${pts}"/>`}</a:p>`).join('') || '<a:p/>';
}

class Slide {
  constructor(index, media) {
    this.index = index;
    this.media = media;
    this.xml = [];
    this.rels = [`<Relationship Id="rId1" Type="${REL}/slideLayout" Target="../slideLayouts/slideLayout1.xml"/>`];
    this.nextId = 2;
    this.off = false;
    this.background = null;
  }
  // rot: Drehung in Grad im Uhrzeigersinn (PowerPoint: 60000stel Grad, 0 … 360)
  box(b) {
    const rot = b.rot ? Math.round((((b.rot % 360) + 360) % 360) * 60000) : 0;
    return `<a:xfrm${rot ? ` rot="${rot}"` : ''}><a:off x="${emu(b.x)}" y="${emu(b.y)}"/><a:ext cx="${emu(Math.max(1, b.w))}" cy="${emu(Math.max(1, b.h))}"/></a:xfrm>`;
  }
  shape(b, { prst = 'rect', fill, stroke, width = 1, text, size = 18, color, bold, italic, underline, strike, align = 'center', anchor = 'ctr', txBox = false, name = T('Form'), lists = true, dash = '', alpha = 1, textAlpha = 1, runs = null, font = '', radius = null }) {
    const id = this.nextId++;
    this.xml.push(`<p:sp><p:nvSpPr><p:cNvPr id="${id}" name="${x(name)} ${id}"/><p:cNvSpPr${txBox ? ' txBox="1"' : ''}/><p:nvPr/></p:nvSpPr><p:spPr>${this.box(b)}${radius === null ? `<a:prstGeom prst="${prst}"><a:avLst/></a:prstGeom>` : `<a:prstGeom prst="roundRect"><a:avLst><a:gd name="adj" fmla="val ${Math.round(Math.min(0.5, radius / Math.max(1, Math.min(b.w, b.h))) * 1e5)}"/></a:avLst></a:prstGeom>`}${fillXml(fill, alpha)}<a:ln w="${emu(width)}">${fillXml(width > 0 ? stroke : null, alpha)}${dashXml(dash)}</a:ln></p:spPr><p:txBody><a:bodyPr wrap="square" anchor="${anchor}" lIns="45720" rIns="45720" tIns="45720" bIns="45720"><a:normAutofit/></a:bodyPr><a:lstStyle/>${paragraphs(text, size, { color, textAlpha, bold, align, italic, underline, strike, lists, runs, font, link: (url) => this.link(url) })}</p:txBody></p:sp>`);
  }
  link(url) {
    const rid = `rIdL${this.rels.length}`;
    this.rels.push(`<Relationship Id="${rid}" Type="${REL}/hyperlink" Target="${x(url)}" TargetMode="External"/>`);
    return rid;
  }
  // Echtes Titelfeld: PowerPoint zeigt es in der Gliederung und liest es als Folientitel vor
  title(text) {
    // Auf dunklem Grund wäre die Schriftfarbe des Designs nicht zu lesen
    const ink = this.background && contrastText(this.background) === '#ffffff' ? clr(inkOn(this.background)) : '';
    const id = this.nextId++;
    this.xml.push(`<p:sp><p:nvSpPr><p:cNvPr id="${id}" name="${x(T('Titel'))} ${id}"/><p:cNvSpPr><a:spLocks noGrp="1"/></p:cNvSpPr><p:nvPr><p:ph type="title"/></p:nvPr></p:nvSpPr><p:spPr>${this.box(TITLE_BOX)}</p:spPr><p:txBody><a:bodyPr/><a:lstStyle/><a:p><a:r><a:rPr lang="${OFFICE_LANG}">${ink}</a:rPr><a:t>${x(text)}</a:t></a:r></a:p></p:txBody></p:sp>`);
  }
  // alt: Bildbeschreibung, PowerPoint liest sie als Alternativtext vor
  image(b, dataUrl, crop, alt = '', alpha = 1, frame = null) {
    const ext = (/^data:image\/(png|jpe?g|gif)/.exec(dataUrl) || [])[1];
    if (!ext) return false;
    const name = `image${this.media.length + 1}.${ext === 'jpeg' ? 'jpg' : ext}`;
    this.media.push({ name: 'ppt/media/' + name, data: dataBytes(dataUrl) });
    const rid = `rId${this.nextId}`;
    const id = this.nextId++;
    this.rels.push(`<Relationship Id="${rid}" Type="${REL}/image" Target="../media/${name}"/>`);
    // Der Rahmen liegt auf dem Board innen, in PowerPoint mittig auf der Kante: Das Bild rückt um die halbe Stärke ein
    const inset = frame ? frame.border / 2 : 0;
    const at = { ...b, x: b.x + inset, y: b.y + inset, w: b.w - inset * 2, h: b.h - inset * 2 };
    const adj = frame?.radius ? Math.round(Math.min(0.5, Math.max(0, frame.radius - inset) / Math.max(1, Math.min(at.w, at.h))) * 1e5) : 0;
    const geom = frame?.circle ? '<a:prstGeom prst="ellipse"><a:avLst/></a:prstGeom>' : adj ? `<a:prstGeom prst="roundRect"><a:avLst><a:gd name="adj" fmla="val ${adj}"/></a:avLst></a:prstGeom>` : '<a:prstGeom prst="rect"><a:avLst/></a:prstGeom>';
    const [color, clear] = tint(frame?.color);
    const line = frame?.border ? `<a:ln w="${emu(frame.border)}">${fillXml(color, frame.alpha * alpha * clear)}<a:miter lim="800000"/></a:ln>` : '';
    const src = crop ? `<a:srcRect l="${Math.round(crop.x * 1e5)}" t="${Math.round(crop.y * 1e5)}" r="${Math.round((1 - crop.x - crop.w) * 1e5)}" b="${Math.round((1 - crop.y - crop.h) * 1e5)}"/>` : '';
    this.xml.push(`<p:pic><p:nvPicPr><p:cNvPr id="${id}" name="${x(T('Bild'))} ${id}"${alt ? ` descr="${x(alt)}"` : ''}/><p:cNvPicPr><a:picLocks noChangeAspect="1"/></p:cNvPicPr><p:nvPr/></p:nvPicPr><p:blipFill><a:blip r:embed="${rid}"${alpha < 1 ? `><a:alphaModFix amt="${Math.round(alpha * 1e5)}"/></a:blip>` : '/>'}${src}<a:stretch><a:fillRect/></a:stretch></p:blipFill><p:spPr>${this.box(at)}${geom}${line}</p:spPr></p:pic>`);
    return true;
  }
  // start, end: Art des Linienendes wie auf dem Board (headType)
  line(a, b, stroke, width, { start = 'none', end = 'none', dash } = {}) {
    const id = this.nextId++;
    const flip = `${a.x > b.x ? ' flipH="1"' : ''}${a.y > b.y ? ' flipV="1"' : ''}`;
    const off = { x: Math.min(a.x, b.x), y: Math.min(a.y, b.y), w: Math.abs(a.x - b.x), h: Math.abs(a.y - b.y) };
    this.xml.push(`<p:cxnSp><p:nvCxnSpPr><p:cNvPr id="${id}" name="${x(T('Linie'))} ${id}"/><p:cNvCxnSpPr/><p:nvPr/></p:nvCxnSpPr><p:spPr><a:xfrm${flip}><a:off x="${emu(off.x)}" y="${emu(off.y)}"/><a:ext cx="${emu(off.w)}" cy="${emu(off.h)}"/></a:xfrm><a:prstGeom prst="line"><a:avLst/></a:prstGeom><a:ln w="${emu(width)}">${fillXml(stroke || '#1a1a1a')}${dashXml(dash)}${endXml('headEnd', start)}${endXml('tailEnd', end)}</a:ln></p:spPr></p:cxnSp>`);
  }
  // Lanes eines Frames: Linien und Titel wie auf dem Board
  lanes(el, map, s) {
    const { lines, titles } = laneLayout(el);
    for (const l of lines) this.line(map({ x: l.x1, y: l.y1 }), map({ x: l.x2, y: l.y2 }), LANE_LOOK.line, s);
    for (const t of titles) this.shape({ ...map(t), rot: -90 }, { text: t.text, size: t.size * s, color: LANE_LOOK.ink, bold: true, txBox: true, name: T('Titel') });
  }
  table(b, el, s) {
    const id = this.nextId++;
    const shown = visibleCells(el, { formatted: true }), { xs, ys, rows, cols } = tableLayout(el);
    const grid = Array.from({ length: cols }, (_, c) => `<a:gridCol w="${emu((xs[c + 1] - xs[c]) * s)}"/>`).join('');
    // Verbundene Zellen: Die erste nennt ihre Größe, die verdeckten sind leer und als Fortsetzung gekennzeichnet
    const spanOf = (r, c) => {
      const [r0, c0, r1, c1] = rectOf(el, r, c);
      if (r0 === r1 && c0 === c1) return '';
      if (r === r0 && c === c0) return (r1 > r0 ? ` rowSpan="${r1 - r0 + 1}"` : '') + (c1 > c0 ? ` gridSpan="${c1 - c0 + 1}"` : '');
      return (r > r0 ? (c === c0 && c1 > c0 ? ` gridSpan="${c1 - c0 + 1}"` : '') : r1 > r0 ? ` rowSpan="${r1 - r0 + 1}"` : '') + (c > c0 ? ' hMerge="1"' : '') + (r > r0 ? ' vMerge="1"' : '');
    };
    // Rahmen wie auf dem Board. Ohne eigene Zellrahmen bleibt es bei der Farbe der Tabelle.
    const ops = globalThis.TableOps, custom = ops.hasBorders(el), merged = ops.merges(el);
    const side = (tag, e) => {
      if (custom && e?.style === 'none') return `<a:${tag} w="0"><a:noFill/></a:${tag}>`;
      const dash = { dashed: 'dash', dotted: 'sysDot' }[custom && e?.style];
      return `<a:${tag} w="${emu((custom && e?.own ? 1.5 : 1) * s)}">${fillXml((custom && e?.color) || el.stroke || '#adb5bd')}${dash ? `<a:prstDash val="${dash}"/>` : ''}</a:${tag}>`;
    };
    const lines = (r, c) => {
      const [r0, c0, r1, c1] = rectOf(el, r, c);
      return side('lnL', ops.edge(el, false, c0, r, merged)) + side('lnR', ops.edge(el, false, c1 + 1, r, merged)) + side('lnT', ops.edge(el, true, r0, c, merged)) + side('lnB', ops.edge(el, true, r1 + 1, c, merged));
    };
    const text = (r, c) => (/Merge/.test(spanOf(r, c)) ? '' : shown[r]?.[c] || '');
    const cellXml = (r, c) => {
      const st = cellStyle(el, r, c), [mx, my] = [emu(8 * s), emu(6 * s)];
      return `<a:tc${spanOf(r, c)}><a:txBody><a:bodyPr/><a:lstStyle/>${paragraphs(text(r, c), st.size * s, st)}</a:txBody><a:tcPr marL="${mx}" marR="${mx}" marT="${my}" marB="${my}" anchor="${ANCHOR[st.valign]}">${lines(r, c)}${fillXml(st.bg || el.fill || '#ffffff')}</a:tcPr></a:tc>`;
    };
    const tr = Array.from({ length: rows }, (_, r) => `<a:tr h="${emu((ys[r + 1] - ys[r]) * s)}">${Array.from({ length: cols }, (__, c) => cellXml(r, c)).join('')}</a:tr>`).join('');
    this.xml.push(`<p:graphicFrame><p:nvGraphicFramePr><p:cNvPr id="${id}" name="${x(T('Tabelle'))} ${id}"/><p:cNvGraphicFramePr><a:graphicFrameLocks noGrp="1"/></p:cNvGraphicFramePr><p:nvPr/></p:nvGraphicFramePr><p:xfrm><a:off x="${emu(b.x)}" y="${emu(b.y)}"/><a:ext cx="${emu(b.w)}" cy="${emu(b.h)}"/></p:xfrm><a:graphic><a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/table"><a:tbl><a:tblGrid>${grid}</a:tblGrid>${tr}</a:tbl></a:graphicData></a:graphic></p:graphicFrame>`);
  }
  render() {
    return `${HEAD}<p:sld ${XMLNS}${this.off ? ' show="0"' : ''}><p:cSld>${this.background ? `<p:bg><p:bgPr>${clr(this.background)}<a:effectLst/></p:bgPr></p:bg>` : ''}<p:spTree><p:nvGrpSpPr><p:cNvPr id="1" name=""/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr><p:grpSpPr/>${this.xml.join('')}</p:spTree></p:cSld><p:clrMapOvr><a:masterClrMapping/></p:clrMapOvr></p:sld>`;
  }
}

const alongLine = (a, b, t) => ({ x: a.x + (b.x - a.x) * (t ?? 0.5), y: a.y + (b.y - a.y) * (t ?? 0.5) });

// Auch Schriftgröße „auto“: Sonst wäre die Fläche ungültig und die Form fehlte ohne Meldung auf der Folie
function labelHeight(el, box) {
  const lay = textLayout(el, box);
  return lay.lines.length * lay.size * 1.3;
}

async function addElement(slide, el, map, s, get, all, board) {
  el = faceOf(el);
  const auto = (color) => exportInk(el, color, all, get, board);
  const b0 = elBounds(el, get);
  const b = map(b0);
  // Bearbeitbare Formen, Texte und Bilder behalten ihre Drehung; was als Bild kommt, ist schon gedreht gezeichnet
  const r = rotOf(el);
  const nb = r ? { ...map({ x: el.x, y: el.y, w: el.w, h: el.h }), rot: r } : b;
  // Gewählte Größen messen wie auf dem Board im Innenrahmen, sonst stünde die verkleinerte Schrift hier wieder groß
  const inset = typeof el.fontSize === 'number' ? Math.max(8, Math.min(el.w, el.h) * 0.08) : 0;
  const size = (textLayout(el, { x: 0, y: 0, w: el.w - inset * 2, h: el.h - inset * 2 }).size || (typeof el.fontSize === 'number' ? el.fontSize : 18)) * s;
  // Wie auf dem Board: Bei Notizen und Formen scheint die Fläche durch, die Schrift bleibt deckend und passt zur Mischfarbe
  const alpha = alphaOf(el);
  const open = (fill) => !fill || fill === 'transparent' || fill === 'none';
  const ink = (fill) => el.textColor || (board && open(fill) ? auto('#1a1a1a') : contrastText(alpha < 1 ? shownFill({ ...el, fill }, groundFor(el, all, board)) : fill));
  switch (el.type) {
    case 'sticky':
      return slide.shape(nb, { alpha, fill: el.fill || '#fff9b1', text: el.text, size, color: ink(el.fill || '#fff9b1'), italic: el.italic, underline: el.underline, strike: el.strike, bold: el.bold, align: el.align || 'center', anchor: anchorOf(el.valign), runs: el.runs, font: fontOf(el), name: T('Notiz') });
    case 'text':
      return slide.shape(nb, { textAlpha: alpha, alpha, fill: el.fill, text: el.text, size, color: hex(el.fill) ? el.color || '#1a1a1a' : auto(el.color || '#1a1a1a'), italic: el.italic, underline: el.underline, strike: el.strike, bold: el.bold, align: el.align || 'left', anchor: 't', txBox: true, runs: el.runs, font: fontOf(el), name: headingLevel(el) ? T`Überschrift ${headingLevel(el)}` : T('Text') });
    case 'shape':
      if (Object.hasOwn(PRST, el.shape || 'rect')) {
        return slide.shape(nb, { alpha, prst: PRST[el.shape || 'rect'], radius: typeof el.radius === 'number' && ROUNDABLE.has(el.shape || 'rect') ? cornerRadius(el) * s : null, fill: el.fill, stroke: auto(el.stroke), width: (el.strokeWidth ?? 2) * s, dash: el.dash, text: el.text, size, anchor: anchorOf(el.valign), color: ink(el.fill), bold: el.bold, italic: el.italic, underline: el.underline, strike: el.strike, align: el.align || 'center', runs: el.runs, font: fontOf(el) });
      }
      break;
    case 'frame':
      slide.shape(b, { fill: el.fill || '#ffffff', stroke: '#c8ccd2', width: s });
      slide.lanes(el, map, s);
      if (el.title) slide.shape({ x: b.x, y: b.y - size * 1.4, w: b.w, h: size * 1.4 }, { text: el.title, size: Math.min(size, 14), color: board ? titleInkOn(board) : '#5b6270', bold: true, align: 'left', anchor: 'b', txBox: true });
      return undefined;
    case 'image': {
      const f = imageFrame(el);
      // Ein Kreis ohne eigenen Zuschnitt zeigt nur die Mitte des Bildes. PowerPoint würde es verzerren, darum kommt es fertig beschnitten.
      if (f?.circle && !el.crop) break;
      if (el.src && slide.image(nb, el.src, el.crop, el.alt, alpha, f && { ...f, radius: f.radius * s, border: f.border * s })) return undefined;
      break;
    }
    case 'table':
      return slide.table(b, el, s);
    case 'connector': {
      const g = connectorGeom(el, get);
      if (g && g.poly && g.poly.length > 1) {
        // Kurven werden in PowerPoint zur geraden Linie, Ecken bleiben erhalten
        const pts = (el.routing || 'curve') === 'curve' ? [g.p1, g.p2] : g.poly;
        for (let i = 1; i < pts.length; i++) {
          const last = i === pts.length - 1;
          slide.line(map({ ...pts[i - 1], w: 0, h: 0 }), map({ ...pts[i], w: 0, h: 0 }), auto(el.stroke || '#1a1a1a'), (el.strokeWidth || 2) * s, { start: i === 1 ? headType(el.arrowStart, 'none') : 'none', end: last ? headType(el.arrowEnd, 'arrow') : 'none', dash: el.dash });
        }
        // Beschriftung auf eigenem Feld wie auf dem Board. Eine Kurve ist hier gerade, darum steht sie in deren Mitte.
        if (el.label) {
          const fs = fontPx(el.fontSize, 14), lines = String(el.label).split('\n');
          const at = (el.routing || 'curve') === 'curve' ? alongLine(g.p1, g.p2, el.labelPos) : g.mid;
          // Die Innenränder von PowerPoint (rund 10 Pixel) wachsen nicht mit der Folie
          const w = Math.max(...lines.map((l) => measure(l, fs))) * s * 1.04 + 12, h = lines.length * fs * 1.25 * s + 12, c = map({ ...at, w: 0, h: 0 });
          const stroke = auto(hex(el.stroke) ? el.stroke : '#1a1a1a'), fill = groundFor({ id: el.id, x: at.x, y: at.y, w: 0, h: 0 }, all, board) || '#ffffff';
          slide.shape({ x: c.x - w / 2, y: c.y - h / 2, w, h }, { fill, text: el.label, size: fs * s, color: labelInk(stroke, fill), lists: false, name: T('Beschriftung') });
        }
      }
      return undefined;
    }
    default:
  }
  if (el.type === 'comment' || el.hidden) return undefined;
  const pic = await elementPicture(el, get, all, board);
  if (pic) slide.image(map(pic.area), pic.url, null, el.alt);
  else noteMissing(el.id);
  return undefined;
}

/** Element als Bild, damit nichts verloren geht, was das Zielformat nicht kennt: { url, area } oder null */
export async function elementPicture(el, get, all, board = null) {
  const b0 = elBounds(el, get), r = rotOf(el);
  // Eine Beschriftung unter der Form gehört mit ins Bild
  const below = el.type === 'shape' && el.text && labelBelow(el.shape) ? shapeTextBox(el.shape, el.x, el.y, el.w, el.h) : null;
  let area = below ? unionRect([b0, { ...below, h: labelHeight(el, below) }]) : b0;
  if (below && r) {
    // Gedreht: Die Beschriftung dreht sich mit um die Mitte der Form
    const u = unionRect([{ x: el.x, y: el.y, w: el.w, h: el.h }, { ...below, h: labelHeight(el, below) }]);
    const c = { x: el.x + el.w / 2, y: el.y + el.h / 2 };
    const pts = [[u.x, u.y], [u.x + u.w, u.y], [u.x, u.y + u.h], [u.x + u.w, u.y + u.h]].map(([px, py]) => rotatePoint({ x: px, y: py }, c, r));
    area = unionRect([b0, ...pts.map((p) => ({ ...p, w: 0, h: 0 }))]);
  }
  // Symbole sind Linien und klein: Mit mehr Bildpunkten bleiben sie auch auf großen Folien scharf
  const icon = isIconKey(el.shape);
  // Automatische Farben (Beschriftungen unter Formen) richten sich nach dem, was unter dem Element liegt
  const url = await pngDataUrl([icon ? iconForExport(el, all, board) : board && el.type === 'pen' ? { ...el, stroke: exportInk(el, el.stroke, all, get, board) } : el], { board: board && groundFor({ id: el.id, ...b0 }, all, board), whole: true, scale: icon ? 6 : 2, maxSize: 2000, padding: 0, background: 'transparent', bounds: area, redactPrivate: true }).catch(() => null);
  return url && { url, area };
}

const THEME = `${HEAD}<a:theme xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" name="vibeboard"><a:themeElements><a:clrScheme name="vibeboard"><a:dk1><a:srgbClr val="1A1A1A"/></a:dk1><a:lt1><a:srgbClr val="FFFFFF"/></a:lt1><a:dk2><a:srgbClr val="44546A"/></a:dk2><a:lt2><a:srgbClr val="E7E6E6"/></a:lt2><a:accent1><a:srgbClr val="4262FF"/></a:accent1><a:accent2><a:srgbClr val="12B886"/></a:accent2><a:accent3><a:srgbClr val="F59F00"/></a:accent3><a:accent4><a:srgbClr val="E64980"/></a:accent4><a:accent5><a:srgbClr val="7048E8"/></a:accent5><a:accent6><a:srgbClr val="1098AD"/></a:accent6><a:hlink><a:srgbClr val="4262FF"/></a:hlink><a:folHlink><a:srgbClr val="7048E8"/></a:folHlink></a:clrScheme><a:fontScheme name="vibeboard"><a:majorFont><a:latin typeface="Arial"/><a:ea typeface=""/><a:cs typeface=""/></a:majorFont><a:minorFont><a:latin typeface="Arial"/><a:ea typeface=""/><a:cs typeface=""/></a:minorFont></a:fontScheme><a:fmtScheme name="vibeboard"><a:fillStyleLst><a:solidFill><a:schemeClr val="phClr"/></a:solidFill><a:solidFill><a:schemeClr val="phClr"/></a:solidFill><a:solidFill><a:schemeClr val="phClr"/></a:solidFill></a:fillStyleLst><a:lnStyleLst><a:ln w="6350"><a:solidFill><a:schemeClr val="phClr"/></a:solidFill></a:ln><a:ln w="12700"><a:solidFill><a:schemeClr val="phClr"/></a:solidFill></a:ln><a:ln w="19050"><a:solidFill><a:schemeClr val="phClr"/></a:solidFill></a:ln></a:lnStyleLst><a:effectStyleLst><a:effectStyle><a:effectLst/></a:effectStyle><a:effectStyle><a:effectLst/></a:effectStyle><a:effectStyle><a:effectLst/></a:effectStyle></a:effectStyleLst><a:bgFillStyleLst><a:solidFill><a:schemeClr val="phClr"/></a:solidFill><a:solidFill><a:schemeClr val="phClr"/></a:solidFill><a:solidFill><a:schemeClr val="phClr"/></a:solidFill></a:bgFillStyleLst></a:fmtScheme></a:themeElements></a:theme>`;
const TITLE_XFRM = `<a:xfrm><a:off x="${emu(TITLE_BOX.x)}" y="${emu(TITLE_BOX.y)}"/><a:ext cx="${emu(TITLE_BOX.w)}" cy="${emu(TITLE_BOX.h)}"/></a:xfrm>`;
const TITLE_SHAPE = `<p:sp><p:nvSpPr><p:cNvPr id="2" name="${x(T('Titel'))}"/><p:cNvSpPr><a:spLocks noGrp="1"/></p:cNvSpPr><p:nvPr><p:ph type="title"/></p:nvPr></p:nvSpPr><p:spPr>${TITLE_XFRM}</p:spPr><p:txBody><a:bodyPr anchor="ctr"/><a:lstStyle/><a:p><a:endParaRPr lang="${OFFICE_LANG}"/></a:p></p:txBody></p:sp>`;
const TREE = `<p:spTree><p:nvGrpSpPr><p:cNvPr id="1" name=""/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr><p:grpSpPr/>${TITLE_SHAPE}</p:spTree>`;
const TITLE_STYLE = '<p:txStyles><p:titleStyle><a:lvl1pPr algn="l"><a:defRPr sz="2800" b="1"><a:solidFill><a:schemeClr val="tx1"/></a:solidFill><a:latin typeface="+mj-lt"/></a:defRPr></a:lvl1pPr></p:titleStyle></p:txStyles>';

// Farbe, vor der der Inhalt eines Frames steht: seine Füllung, ist sie durchscheinend, gemischt mit dem Board
function frameGround(frame, board) {
  const [c, a] = tint(frame.fill || '#ffffff');
  return hex(c) ? '#' + hex(blend(c, board || '#ffffff', a)).toLowerCase() : board;
}

/**
 * slides: [{ bounds, elements, title, off, board, frame }]; board: Hintergrundfarbe des Boards; frame: Frame, den die Folie zeigt; get: Nachschlagen von Elementen (Verbindungen).
 * Liefert die Datei als Blob.
 */
export async function buildPptx(slides, get) {
  const media = [];
  const parts = [];
  for (let i = 0; i < slides.length; i++) {
    const { bounds, elements, title, frame = null } = slides[i];
    const board = frame ? frameGround(frame, slides[i].board || null) : slides[i].board || null;
    const top = title ? TITLE_BAND : 0;
    const s = Math.min(SLIDE_W / (bounds.w || 1), (SLIDE_H - top) / (bounds.h || 1));
    const ox = (SLIDE_W - bounds.w * s) / 2, oy = top + (SLIDE_H - top - bounds.h * s) / 2;
    const map = (b) => ({ x: ox + (b.x - bounds.x) * s, y: oy + (b.y - bounds.y) * s, w: (b.w || 0) * s, h: (b.h || 0) * s });
    const slide = new Slide(i + 1, media);
    slide.off = !!slides[i].off; // in PowerPoint „Folie ausblenden“
    slide.background = frame && board === '#ffffff' ? null : board; // Weiß bringt das Design mit
    if (title) slide.title(title);
    if (frame) slide.lanes(frame, map, s);
    await iconsFor(elements);
    for (const el of elements) await addElement(slide, el, map, s, get, elements, board);
    parts.push({ name: `ppt/slides/slide${i + 1}.xml`, data: slide.render() });
    parts.push({ name: `ppt/slides/_rels/slide${i + 1}.xml.rels`, data: `${HEAD}<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${slide.rels.join('')}</Relationships>` });
  }
  const types = ['jpg', 'jpeg', 'png', 'gif'].map((e) => `<Default Extension="${e}" ContentType="image/${e === 'jpg' ? 'jpeg' : e}"/>`).join('');
  const overrides = slides.map((_, i) => `<Override PartName="/ppt/slides/slide${i + 1}.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.slide+xml"/>`).join('');
  const contentTypes = `${HEAD}<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/>${types}<Override PartName="/ppt/presentation.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.presentation.main+xml"/><Override PartName="/ppt/slideMasters/slideMaster1.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.slideMaster+xml"/><Override PartName="/ppt/slideLayouts/slideLayout1.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.slideLayout+xml"/><Override PartName="/ppt/theme/theme1.xml" ContentType="application/vnd.openxmlformats-officedocument.theme+xml"/>${overrides}</Types>`;
  const ids = slides.map((_, i) => `<p:sldId id="${256 + i}" r:id="rId${i + 2}"/>`).join('');
  const presentation = `${HEAD}<p:presentation ${XMLNS}><p:sldMasterIdLst><p:sldMasterId id="2147483648" r:id="rId1"/></p:sldMasterIdLst><p:sldIdLst>${ids}</p:sldIdLst><p:sldSz cx="${SLIDE_W * EMU}" cy="${SLIDE_H * EMU}"/><p:notesSz cx="6858000" cy="9144000"/></p:presentation>`;
  const presRels = `${HEAD}<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="${REL}/slideMaster" Target="slideMasters/slideMaster1.xml"/>${slides.map((_, i) => `<Relationship Id="rId${i + 2}" Type="${REL}/slide" Target="slides/slide${i + 1}.xml"/>`).join('')}<Relationship Id="rId${slides.length + 2}" Type="${REL}/theme" Target="theme/theme1.xml"/></Relationships>`;
  const master = `${HEAD}<p:sldMaster ${XMLNS}><p:cSld><p:bg><p:bgRef idx="1001"><a:schemeClr val="bg1"/></p:bgRef></p:bg>${TREE}</p:cSld><p:clrMap bg1="lt1" tx1="dk1" bg2="lt2" tx2="dk2" accent1="accent1" accent2="accent2" accent3="accent3" accent4="accent4" accent5="accent5" accent6="accent6" hlink="hlink" folHlink="folHlink"/><p:sldLayoutIdLst><p:sldLayoutId id="2147483649" r:id="rId1"/></p:sldLayoutIdLst>${TITLE_STYLE}</p:sldMaster>`;
  const layout = `${HEAD}<p:sldLayout ${XMLNS} type="titleOnly" preserve="1"><p:cSld name="${x(T('Nur Titel'))}">${TREE}</p:cSld><p:clrMapOvr><a:masterClrMapping/></p:clrMapOvr></p:sldLayout>`;
  const rel = (items) => `${HEAD}<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${items}</Relationships>`;
  return writeZip([
    { name: '[Content_Types].xml', data: contentTypes },
    { name: '_rels/.rels', data: rel(`<Relationship Id="rId1" Type="${REL}/officeDocument" Target="ppt/presentation.xml"/>`) },
    { name: 'ppt/presentation.xml', data: presentation },
    { name: 'ppt/_rels/presentation.xml.rels', data: presRels },
    { name: 'ppt/theme/theme1.xml', data: THEME },
    { name: 'ppt/slideMasters/slideMaster1.xml', data: master },
    { name: 'ppt/slideMasters/_rels/slideMaster1.xml.rels', data: rel(`<Relationship Id="rId1" Type="${REL}/slideLayout" Target="../slideLayouts/slideLayout1.xml"/><Relationship Id="rId2" Type="${REL}/theme" Target="../theme/theme1.xml"/>`) },
    { name: 'ppt/slideLayouts/slideLayout1.xml', data: layout },
    { name: 'ppt/slideLayouts/_rels/slideLayout1.xml.rels', data: rel(`<Relationship Id="rId1" Type="${REL}/slideMaster" Target="../slideMasters/slideMaster1.xml"/>`) },
    ...parts, ...media,
  ]);
}
