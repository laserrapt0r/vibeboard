// Darstellung der Board-Elemente als SVG-Markup (für Board, Vorschau & Export)
import './card-status.js';
import { T, LOCALE, DEC } from './i18n.js';
import { STATUS, statusOf } from './board-status.js';
import { esc, FONT, fontOf, fontStack, wrap, fitText, neverFits, measure, shorten, shortenStart, drawn, contrastRatio, contrastText, inkOn, luminance, titleInkOn, blend, initials, unionRect, fontPx, MAX_ALT, colorSign, attachmentsOf } from './util.js';
import { tokenize, THEMES, MAX_LINES } from './highlight.js';
import { CATALOG_SHAPES, CATALOG_DRAW, CATALOG_DEFAULTS, CATALOG_BELOW, CATALOG_ROUND, CATALOG_HIT, CATALOG_BESIDE, CATALOG_COLUMNS, CATALOG_VERTICAL, CATALOG_OUTLINES, CATALOG_OUTLINE_OF, catalogTextBox,
  circleD, ellipseD, rectD, rrectD, lineD, diamondD } from './shape-catalog.js';
import { jumpPath, JumpBook } from './line-jumps.js';
import { isIconKey, iconReady, iconBody, iconMissing, iconBox as iconViewBox, iconMode, loadFor } from './icons.js';

const { DONE: DONE_RE } = globalThis.CardStatus;

const own = (map, key) => (Object.hasOwn(map, key) ? map[key] : undefined);

export const LH = 1.25;

export const SHAPES = [
  ['rect', T('Rechteck')], ['roundrect', T('Abgerundet')], ['ellipse', T('Ellipse')], ['diamond', T('Raute')],
  ['triangle', T('Dreieck')], ['hexagon', T('Sechseck')], ['parallelogram', T('Parallelogramm')], ['trapezoid', T('Trapez')],
  ['star', T('Stern')], ['pill', T('Pille')], ['cylinder', T('Zylinder / Datenbank')], ['arrow', T('Blockpfeil')],
  ['callout', T('Sprechblase')], ['cross', T('Kreuz')], ['document', T('Dokument')], ['cloud', T('Wolke')],
  ['subprocess', T('Unterprozess')], ['delay', T('Verzögerung')], ['note', T('Notiz')], ['package', T('Paket')],
  ['actor', T('Akteur')], ['server', T('Server')], ['queue', T('Warteschlange')], ['container', T('Container')],
  ['component', T('Komponente')], ['browser', T('Browser / UI')], ['laptop', T('Laptop')], ['firewall', T('Firewall')],
  // seit 3.6.0
  ['multidoc', T('Mehrere Dokumente')], ['manualinput', T('Manuelle Eingabe')], ['manualop', T('Manuelle Tätigkeit')],
  ['display', T('Anzeige')], ['offpage', T('Verweis auf andere Seite')], ['internalstorage', T('Interner Speicher')],
  ['umlclass', T('Klasse')], ['umlnode', T('Knoten (Verteilung)')], ['initial', T('Startzustand')], ['final', T('Endzustand')],
  ['forkbar', T('Gabelung / Vereinigung')], ['send', T('Signal senden')], ['receive', T('Signal empfangen')],
  ['event', T('Startereignis')], ['eventinter', T('Zwischenereignis')], ['eventend', T('Endereignis')],
  ['gatewayx', T('Exklusives Gateway (XOR)')], ['gatewayplus', T('Paralleles Gateway (AND)')], ['gatewayo', T('Inklusives Gateway (OR)')],
  ['router', T('Router')], ['switch', T('Switch')], ['loadbalancer', T('Load Balancer')], ['accesspoint', T('WLAN-Access-Point')],
  ['internet', T('Internet')], ['rack', T('Serverschrank (Rack)')], ['storage', T('Speichersystem (NAS/SAN)')],
  ['desktop', T('Arbeitsplatz-PC')], ['mobile', T('Smartphone / Tablet')], ['users', T('Benutzergruppe')],
  ['gear', T('Dienst / Konfiguration')], ['lock', T('Sicherheit / Zugriffsschutz')],
  ['pod', T('Pod')], ['deployment', T('Deployment / ReplicaSet')], ['k8sservice', T('Service')], ['ingress', T('Ingress')],
  ['k8snode', T('Knoten (Node)')], ['configmap', T('ConfigMap')], ['secret', T('Secret')], ['volume', T('Volume')],
  ...CATALOG_SHAPES,
];

// Standardgröße und -werte neuer Formen (sonst 200 × 140)
const ICON_DEFAULT = { w: 120, h: 150, fontSize: 14, valign: 'top' };
export const SHAPE_DEFAULTS = {
  router: ICON_DEFAULT, loadbalancer: ICON_DEFAULT, accesspoint: ICON_DEFAULT, internet: ICON_DEFAULT, gear: ICON_DEFAULT,
  lock: ICON_DEFAULT, users: ICON_DEFAULT, pod: ICON_DEFAULT, deployment: ICON_DEFAULT, k8sservice: ICON_DEFAULT,
  ingress: ICON_DEFAULT, k8snode: ICON_DEFAULT, configmap: ICON_DEFAULT, secret: ICON_DEFAULT, volume: ICON_DEFAULT,
  switch: { w: 260, h: 80, fontSize: 15 }, storage: { w: 240, h: 110, fontSize: 15 }, rack: { w: 200, h: 360, fontSize: 15, bold: true },
  desktop: { w: 180, h: 150, fontSize: 15 }, mobile: { w: 100, h: 180, fontSize: 14 },
  umlclass: { w: 240, h: 170, fontSize: 14, align: 'left', valign: 'top', text: T('Klasse\n--\n- attribut: Typ\n--\n+ methode(): Typ') },
  initial: { w: 36, h: 36, fill: '#1a1a1a' }, final: { w: 40, h: 40 }, forkbar: { w: 220, h: 10, fill: '#1a1a1a' },
  send: { w: 200, h: 90 }, receive: { w: 200, h: 90 },
  event: { w: 56, h: 56, fontSize: 12 }, eventinter: { w: 56, h: 56, fontSize: 12 }, eventend: { w: 56, h: 56, fontSize: 12 },
  gatewayx: { w: 72, h: 72, fontSize: 12 }, gatewayplus: { w: 72, h: 72, fontSize: 12 }, gatewayo: { w: 72, h: 72, fontSize: 12 },
  ...CATALOG_DEFAULTS,
};

export const MONO = "ui-monospace, SFMono-Regular, Menlo, Consolas, 'Liberation Mono', monospace";

export function defsMarkup() {
  return `<filter id="shadow" x="-10%" y="-10%" width="130%" height="140%"><feDropShadow dx="0" dy="2" stdDeviation="3" flood-color="#000" flood-opacity="0.16"/></filter>
<filter id="shadow-sm" x="-10%" y="-10%" width="130%" height="140%"><feDropShadow dx="0" dy="1" stdDeviation="1.5" flood-color="#000" flood-opacity="0.18"/></filter>
<pattern id="conceal-pattern" width="24" height="24" patternUnits="userSpaceOnUse" patternTransform="rotate(45)"><rect width="24" height="24" fill="#e9ecef"/><rect width="12" height="24" fill="#dee2e6"/></pattern>`;
}

/* ---------------- Text ---------------- */

// Notizen, Texte und Formen: Listenpunkte erhalten einen hängenden Einzug (siehe wrap in util.js)
export function textLayout(el, box) {
  const bold = !!el.bold;
  const italic = !!el.italic;
  const text = el.text || '';
  const runs = el.runs?.length ? el.runs : null;
  const font = fontOf(el);
  const rich = { ...(runs ? { runs, text } : {}), ...(font ? { font } : {}) };
  if (el.fontSize === 'auto' || el.fontSize == null) {
    const r = fitText(text, box.w, box.h, bold, LH, true, runs, font);
    return { size: r.size, lines: r.lines, bold, italic, ...rich };
  }
  const size = fontPx(el.fontSize);
  const lines = wrap(text, box.w, size, bold, italic, true, runs, font);
  // Notizen und Formen wachsen nicht mit: Mehrzeiliger Text wird so wenig wie nötig kleiner, statt aus der Form zu laufen.
  // Eine einzelne Zeile bleibt: Flache Formen sind oft knapp so hoch wie ihre Schrift.
  if ((el.type === 'sticky' || el.type === 'shape') && lines.length > 1 && lines.length * size * LH > box.h) {
    const never = neverFits(text, bold, italic, font);
    for (let s = size - 1; s >= 6; s -= Math.max(1, Math.round(s * 0.06))) {
      if (s > 6 && never(box.w, box.h, s, LH)) continue;
      const next = wrap(text, box.w, s, bold, italic, true, runs, font);
      if (next.length * s * LH <= box.h || s <= 6) return { size: s, lines: next, bold, italic, ...rich };
    }
    return { size: 6, lines: wrap(text, box.w, 6, bold, italic, true, runs, font), bold, italic, ...rich };
  }
  return { size, lines, bold, italic, ...rich };
}

export function textSvg(box, layout, { color = '#1a1a1a', align = 'center', valign = 'middle', cls = 't', underline = false, strike = false } = {}) {
  const { size, lines, bold, italic, runs, font } = layout;
  if (!lines.length || (lines.length === 1 && !lines[0])) return '';
  const total = lines.length * size * LH;
  let ty = valign === 'top' ? box.y : valign === 'bottom' ? box.y + box.h - total : box.y + (box.h - total) / 2;
  const anchor = align === 'left' ? 'start' : align === 'right' ? 'end' : 'middle';
  const tx = align === 'left' ? box.x : align === 'right' ? box.x + box.w : box.x + box.w / 2;
  const base = size * ((LH - 1) / 2 + 0.8);
  // Hängender Einzug von Listen nur bei linksbündigem Text: Mittig gesetzte Zeilen stehen ohnehin jede für sich
  const indents = align === 'left' && Array.isArray(lines.indents) ? lines.indents : null;
  const rich = runs && lines.parts;
  let spans = '';
  let marks = '';
  lines.forEach((l, i) => {
    if (!l) return;
    const x = tx + (indents?.[i] || 0), top = ty + i * size * LH;
    if (!rich) spans += `<tspan x="${r1(x)}" y="${r1(top + base)}">${esc(l)}</tspan>`;
    else {
      const line = richLine(layout, i, { x, top, base, align, underline, strike });
      spans += line.spans;
      marks += line.marks;
    }
  });
  const deco = rich ? '' : decoration(underline, strike);
  return `${marks}<text class="${cls}" font-family="${esc(fontStack(font))}" font-size="${size}" fill="${color}" text-anchor="${anchor}"${bold ? ' font-weight="bold"' : ''}${italic ? ' font-style="italic"' : ''}${deco} xml:space="preserve">${spans}</text>`;
}

const decoration = (underline, strike) => {
  const v = [underline && 'underline', strike && 'line-through'].filter(Boolean).join(' ');
  return v ? ` text-decoration="${v}"` : '';
};

// Eine Zeile mit Formatierung einzelner Wörter: je Abschnitt ein tspan, dahinter die Flächen des Textmarkers. SVG kennt keinen
// Texthintergrund, darum werden sie aus den gemessenen Breiten gelegt. Unterstreichungen stehen am Abschnitt statt am ganzen Text:
// Was das äußere Element unterstreicht, könnte ein inneres nicht wieder aufheben.
function richLine({ text, runs, lines, size, bold, italic, font }, i, { x, top, base, align, underline, strike }) {
  const list = lines.parts[i].flatMap(([a, b]) => globalThis.TextRuns.slices(runs, a, b)).map((r) => {
    const str = text.slice(r.s, r.e);
    return { ...r, str, w: measure(str, size, r.b ?? bold, r.i ?? italic, font) };
  });
  const width = list.reduce((sum, r) => sum + r.w, 0);
  let left = align === 'left' ? x : align === 'right' ? x - width : x - width / 2;
  let spans = '', marks = '';
  list.forEach((r, n) => {
    const at = n ? '' : ` x="${r1(x)}" y="${r1(top + base)}"`;
    const fill = r.c || (r.h ? contrastText(r.h) : '');
    const weight = r.b === undefined ? '' : ` font-weight="${r.b ? 'bold' : 'normal'}"`;
    const slant = r.i === undefined ? '' : ` font-style="${r.i ? 'italic' : 'normal'}"`;
    spans += `<tspan${at}${weight}${slant}${fill ? ` fill="${fill}"` : ''}${decoration(r.u ?? (underline || !!r.l), r.x ?? strike)}${r.l ? ` data-href="${esc(r.l)}"><title>${esc(r.l)}</title>` : '>'}${esc(r.str)}</tspan>`;
    if (r.h) marks += `<rect x="${r1(left)}" y="${r1(top)}" width="${r1(r.w)}" height="${r1(size * LH)}" fill="${r.h}"/>`;
    left += r.w;
  });
  return { spans, marks };
}

/* ---------------- Tabellen ---------------- */

// Spaltenbreiten bzw. Zeilenhöhen als Anteile (Summe 1); fehlend oder ungültig = gleichmäßig
export function fractions(list, n) {
  const ok = Array.isArray(list) && list.length === n && list.every((v) => Number.isFinite(v) && v > 0);
  if (!ok) return Array(n).fill(1 / n);
  const sum = list.reduce((a, b) => a + b, 0);
  return list.map((v) => v / sum);
}

// Gleiche Grenzen wie size in public/js/table-ops.js
const whole = (v, max) => Math.max(1, Math.min(max, Math.round(Number(v)) || 1));
export const tableSize = (el) => ({ rows: whole(el.rows, 200), cols: whole(el.cols, 50) });

// Linienpositionen einer Tabelle: xs (cols + 1 Werte) und ys (rows + 1 Werte)
export function tableLayout(el) {
  const { rows, cols } = tableSize(el);
  const fw = fractions(el.colW, cols), fh = fractions(el.rowH, rows);
  const xs = [el.x], ys = [el.y];
  fw.forEach((f) => xs.push(xs[xs.length - 1] + f * el.w));
  fh.forEach((f) => ys.push(ys[ys.length - 1] + f * el.h));
  return { xs, ys, rows, cols };
}

export function cellAt(el, wx, wy) {
  const { xs, ys, rows, cols } = tableLayout(el);
  let c = 0, r = 0;
  while (c < cols - 1 && wx > xs[c + 1]) c++;
  while (r < rows - 1 && wy > ys[r + 1]) r++;
  return rectOf(el, r, c).slice(0, 2);
}

// Verbundene Zellen (public/js/table-ops.js). Die Startseite zeichnet Vorschauen ohne die Tabellenlogik.
export const mergesOf = (el) => globalThis.TableOps?.merges(el) || [];
export const rectOf = (el, r, c) => globalThis.TableOps?.rectOf(mergesOf(el), r, c) || [r, c, r, c];

// Formatierung einer Zelle (Kopfzeile ist standardmäßig fett)
export function cellStyle(el, r, c) {
  const st = (el.styles && el.styles[r] && el.styles[r][c]) || {};
  const header = el.header !== false && r === 0;
  return {
    bold: st.b ?? header, italic: !!st.i, underline: !!st.u, strike: !!st.s,
    align: ['left', 'center', 'right'].includes(st.al) ? st.al : 'left',
    valign: ['top', 'middle', 'bottom'].includes(st.va) ? st.va : 'middle',
    size: Number(st.fs) || fontPx(el.fontSize, 14),
    color: st.c || el.textColor || '#1a1a1a',
    bg: st.bg || (header ? el.headerFill || '#eef1ff' : null),
  };
}

const r1 = (v) => Math.round(v * 10) / 10;

/** Linien einer Tabelle mit eigenen Zellrahmen: [{ x1, y1, x2, y2, color, dash (false | true | 'dotted'), own }]. Gleiche Nachbarn sind
 *  zusammengefasst, damit Striche nicht an jeder Zelle neu beginnen. Eigene Rahmen kommen zuletzt und liegen oben. */
export function tableLines(el) {
  const { xs, ys, rows, cols } = tableLayout(el), merged = globalThis.TableOps.merges(el), out = [];
  for (const across of [true, false]) {
    const [n, m] = across ? [rows, cols] : [cols, rows], along = across ? xs : ys, at = across ? ys : xs;
    for (let i = 0; i <= n; i++) {
      let open = null;
      for (let j = 0; j < m; j++) {
        const e = globalThis.TableOps.edge(el, across, i, j, merged);
        const line = e && e.style !== 'none' ? { color: e.color || el.stroke || (e.outer ? '#b9b9b9' : '#d0d0d0'), dash: e.style === 'dotted' ? 'dotted' : e.style === 'dashed', own: e.own } : null;
        if (line && open && open.color === line.color && open.dash === line.dash && open.own === line.own) open.to = along[j + 1];
        else {
          open = line && { ...line, from: along[j], to: along[j + 1], at: at[i], across };
          if (open) out.push(open);
        }
      }
    }
  }
  return out.sort((a, b) => a.own - b.own).map((l) => ({ ...(l.across ? { x1: l.from, y1: l.at, x2: l.to, y2: l.at } : { x1: l.at, y1: l.from, x2: l.at, y2: l.to }), color: l.color, dash: l.dash, own: l.own }));
}

// Zelle mit Feldtyp: Balken, Farbfläche der Auswahl, Kürzel der Person, Zeichen für einen unpassenden Inhalt. Liefert dazu, wo und wie der Text steht.
function typedCell(el, r, c, v, st, box) {
  const COLORS = globalThis.TableFields.COLORS;
  const own = el.styles?.[r]?.[c] || {};
  const next = { align: v.right && !own.al ? 'right' : st.align, color: v.tone ? COLORS[v.tone][1] : st.color };
  let svg = '', at = box;
  const mid = (h) => (st.valign === 'top' ? box.y : st.valign === 'bottom' ? box.y + box.h - h : box.y + (box.h - h) / 2);
  const lineH = st.size * LH;
  if (v.bar !== undefined && box.w > 30) {
    const label = Math.min(box.w * 0.6, measure(v.text, st.size, st.bold) + 6), bw = box.w - label, bh = Math.max(4, Math.min(10, st.size * 0.6)), by = mid(lineH) + (lineH - bh) / 2;
    svg += `<rect x="${r1(box.x)}" y="${r1(by)}" width="${r1(bw)}" height="${r1(bh)}" rx="${r1(bh / 2)}" fill="#868e96" fill-opacity="0.3"/>`;
    if (v.bar > 0) svg += `<rect x="${r1(box.x)}" y="${r1(by)}" width="${r1(Math.max(bh, bw * v.bar))}" height="${r1(bh)}" rx="${r1(bh / 2)}" fill="#2f9e44"/>`;
    at = { ...box, x: box.x + bw, w: label };
    next.align = 'right';
  } else if (v.chip) {
    const [bg, ink] = COLORS[v.chip];
    const w = Math.min(box.w, measure(v.text, st.size, st.bold) + 16), h = Math.min(box.h, lineH + 4), y = mid(h);
    const x = next.align === 'right' ? box.x + box.w - w : next.align === 'center' ? box.x + (box.w - w) / 2 : box.x;
    svg += `<rect x="${r1(x)}" y="${r1(y)}" width="${r1(w)}" height="${r1(h)}" rx="${r1(Math.min(h / 2, 10))}" fill="${bg}"/>`;
    at = { x: x + 7, y, w: Math.max(1, w - 14), h };
    Object.assign(next, { color: ink, align: 'left', valign: 'middle' });
  } else if (v.person && box.w > 40) {
    const d = Math.min(box.h, st.size * 1.5), y = mid(d);
    svg += `<circle cx="${r1(box.x + d / 2)}" cy="${r1(y + d / 2)}" r="${r1(d / 2)}" fill="#4262ff"/><text x="${r1(box.x + d / 2)}" y="${r1(y + d / 2 + d * 0.15)}" font-family="${esc(FONT)}" font-size="${r1(d * 0.42)}" font-weight="bold" text-anchor="middle" fill="#ffffff">${esc(initials(v.text))}</text>`;
    at = { ...box, x: box.x + d + 5, w: box.w - d - 5 };
  }
  if (v.bad) {
    const x = box.x + box.w + 8, y = box.y - 6;
    svg += `<path d="M${r1(x - 9)},${r1(y)} H${r1(x)} V${r1(y + 9)} Z" fill="#e03131"><title>${esc(T('Der Inhalt passt nicht zum Typ dieser Spalte.'))}</title></path>`;
  }
  return { svg, box: at, st: next };
}

/* ---------------- Formen ---------------- */

/* ---------------- Symbole (Netzwerk, Container-Plattform, UML, BPMN) ---------------- */

// Symbole mit Beschriftung darunter: oben ein quadratisches Symbol, darunter der Text
const ICON_SHAPES = new Set(['router', 'loadbalancer', 'accesspoint', 'internet', 'gear', 'lock', 'users',
  'pod', 'deployment', 'k8sservice', 'ingress', 'k8snode', 'configmap', 'secret', 'volume']);
const ICON_F = 0.7;
const LABEL_BELOW = new Set(['event', 'eventinter', 'eventend', 'gatewayx', 'gatewayplus', 'gatewayo', 'initial', 'final', 'forkbar', ...CATALOG_BELOW]);
export const labelBelow = (k) => LABEL_BELOW.has(k) || isIconKey(k);
// Beschriftung liegt auf dem Board-Hintergrund statt auf der Füllung der Form
export const labelOutside = (k) => labelBelow(k) || ICON_SHAPES.has(k) || CATALOG_BESIDE.has(k) || k === 'actor';
const iconSize = (w, h) => Math.min(w, h * ICON_F);
// Text steht um 90° gedreht (Kopfstreifen von Pool und Lane)
export const textRotated = (k) => CATALOG_VERTICAL.has(k);
// Formen mit Abschnitten (UML-Klasse u. a.): Jede Zeile hat dort eine eigene Bedeutung, Listen gibt es nicht
export const sectionedText = (k) => k === 'umlclass' || CATALOG_COLUMNS.has(k);

// full = Symbol füllt die ganze Fläche (Vorschau in der Formenauswahl)
function iconBox(x, y, w, h, full) {
  const s = full ? Math.min(w, h) : iconSize(w, h);
  const ix = x + (w - s) / 2, iy = full ? y + (h - s) / 2 : y;
  const X = (u) => ix + u * s, Y = (v) => iy + v * s;
  return { s, X, Y, P: (u, v) => `${r1(X(u))},${r1(Y(v))}` };
}
// Pfeil: Linie bis kurz vor die Spitze und gefüllte Spitze
function arrowD(x1, y1, x2, y2, size) {
  const a = Math.atan2(y2 - y1, x2 - x1);
  const p = (d) => `${r1(x2 - size * Math.cos(a - d))},${r1(y2 - size * Math.sin(a - d))}`;
  return { line: lineD(x1, y1, x2 - Math.cos(a) * size * 0.7, y2 - Math.sin(a) * size * 0.7), head: `M${r1(x2)},${r1(y2)} L${p(0.45)} L${p(-0.45)} Z` };
}
function arrowsU(u, list, size) {
  const out = { line: '', head: '' };
  for (const [a, b, c, d] of list) {
    const r = arrowD(u.X(a), u.Y(b), u.X(c), u.Y(d), size * u.s);
    out.line += r.line + ' ';
    out.head += r.head + ' ';
  }
  return out;
}
// Würfel in Schrägansicht (Umriss und Kanten in einem Pfad; zweipunktige Linien füllen nichts)
function cubeD(u, cx, cy, k) {
  const q = k * 0.87;
  return `M${u.P(cx, cy - k)} L${u.P(cx + q, cy - k / 2)} L${u.P(cx + q, cy + k / 2)} L${u.P(cx, cy + k)} L${u.P(cx - q, cy + k / 2)} L${u.P(cx - q, cy - k / 2)} Z ` +
    `M${u.P(cx, cy)} L${u.P(cx - q, cy - k / 2)} M${u.P(cx, cy)} L${u.P(cx + q, cy - k / 2)} M${u.P(cx, cy)} L${u.P(cx, cy + k)}`;
}
const docD = (x, y, w, h) => {
  const wv = h * 0.1;
  return `M${r1(x)},${r1(y)} H${r1(x + w)} V${r1(y + h - wv)} C${r1(x + w * 0.75)},${r1(y + h - wv * 2.5)} ${r1(x + w * 0.5)},${r1(y + h + wv * 0.5)} ${r1(x)},${r1(y + h - wv)} Z`;
};
const multidocOffset = (w, h) => Math.min(w, h) * 0.06;
// Rack: Höhe des Kopfbereichs (Beschriftung) und des Sockels
const rackHead = (h) => Math.max(18, Math.min(h * 0.1, 40));
const rackBase = (h) => Math.max(5, Math.min(h * 0.035, 12));
const monitorH = (h) => h * 0.78;

// Jede Funktion liefert { main: Umriss (gefüllt), under: [Pfade dahinter], lines: nur Linien, solid: in Linienfarbe gefüllt }
const DRAW = {
  router(x, y, w, h, full) {
    const u = iconBox(x, y, w, h, full);
    const a = arrowsU(u, [[0.5, 0.13, 0.5, 0.42], [0.5, 0.87, 0.5, 0.58], [0.4, 0.5, 0.13, 0.5], [0.6, 0.5, 0.87, 0.5]], 0.11);
    return { main: circleD(u.X(0.5), u.Y(0.5), u.s * 0.46), lines: a.line, solid: a.head };
  },
  loadbalancer(x, y, w, h, full) {
    const u = iconBox(x, y, w, h, full);
    const a = arrowsU(u, [[0.38, 0.5, 0.86, 0.33], [0.38, 0.5, 0.86, 0.5], [0.38, 0.5, 0.86, 0.67]], 0.1);
    return { main: rrectD(u.X(0.04), u.Y(0.2), u.s * 0.92, u.s * 0.6, u.s * 0.08), lines: lineD(u.X(0.13), u.Y(0.5), u.X(0.38), u.Y(0.5)) + ' ' + a.line, solid: a.head + circleD(u.X(0.38), u.Y(0.5), u.s * 0.035) };
  },
  accesspoint(x, y, w, h, full) {
    const u = iconBox(x, y, w, h, full);
    const cx = 0.5, cy = 0.56;
    const arc = (r) => {
      const a0 = (-140 * Math.PI) / 180, a1 = (-40 * Math.PI) / 180;
      return `M${u.P(cx + r * Math.cos(a0), cy + r * Math.sin(a0))} A${r1(r * u.s)},${r1(r * u.s)} 0 0 1 ${u.P(cx + r * Math.cos(a1), cy + r * Math.sin(a1))}`;
    };
    return {
      main: rrectD(u.X(0.14), u.Y(0.66), u.s * 0.72, u.s * 0.2, u.s * 0.06),
      lines: [0.14, 0.27, 0.4].map(arc).join(' '),
      solid: circleD(u.X(cx), u.Y(cy), u.s * 0.045) + ' ' + circleD(u.X(0.26), u.Y(0.76), u.s * 0.025) + ' ' + circleD(u.X(0.34), u.Y(0.76), u.s * 0.025),
    };
  },
  internet(x, y, w, h, full) {
    const u = iconBox(x, y, w, h, full);
    const r = 0.46, dy = 0.23, hw = Math.sqrt(r * r - dy * dy);
    return {
      main: circleD(u.X(0.5), u.Y(0.5), u.s * r),
      lines: [lineD(u.X(0.04), u.Y(0.5), u.X(0.96), u.Y(0.5)), lineD(u.X(0.5), u.Y(0.04), u.X(0.5), u.Y(0.96)),
        ellipseD(u.X(0.5), u.Y(0.5), u.s * 0.2, u.s * r), lineD(u.X(0.5 - hw), u.Y(0.5 - dy), u.X(0.5 + hw), u.Y(0.5 - dy)),
        lineD(u.X(0.5 - hw), u.Y(0.5 + dy), u.X(0.5 + hw), u.Y(0.5 + dy))].join(' '),
    };
  },
  gear(x, y, w, h, full) {
    const u = iconBox(x, y, w, h, full);
    const pts = [];
    const at = (deg, r) => u.P(0.5 + r * Math.cos((deg * Math.PI) / 180), 0.5 + r * Math.sin((deg * Math.PI) / 180));
    for (let i = 0; i < 8; i++) {
      const a = i * 45;
      pts.push(at(a - 12, 0.35), at(a - 8, 0.46), at(a + 8, 0.46), at(a + 12, 0.35), at(a + 22.5, 0.35));
    }
    return { main: `M${pts.join(' L')} Z`, lines: circleD(u.X(0.5), u.Y(0.5), u.s * 0.14) };
  },
  lock(x, y, w, h, full) {
    const u = iconBox(x, y, w, h, full);
    return {
      main: rrectD(u.X(0.18), u.Y(0.44), u.s * 0.64, u.s * 0.48, u.s * 0.07),
      lines: `M${u.P(0.31, 0.44)} V${r1(u.Y(0.29))} A${r1(u.s * 0.19)},${r1(u.s * 0.19)} 0 0 1 ${u.P(0.69, 0.29)} V${r1(u.Y(0.44))}`,
      solid: circleD(u.X(0.5), u.Y(0.62), u.s * 0.06) + ' ' + rectD(u.X(0.475), u.Y(0.63), u.s * 0.05, u.s * 0.14),
    };
  },
  users(x, y, w, h, full) {
    const u = iconBox(x, y, w, h, full);
    const body = (x0, x1, yb, ry) => `M${u.P(x0, yb)} A${r1(((x1 - x0) / 2) * u.s)},${r1(ry * u.s)} 0 0 1 ${u.P(x1, yb)} Z`;
    return {
      under: [circleD(u.X(0.66), u.Y(0.3), u.s * 0.12) + ' ' + body(0.44, 0.9, 0.78, 0.3)],
      main: circleD(u.X(0.38), u.Y(0.4), u.s * 0.14) + ' ' + body(0.08, 0.68, 0.94, 0.36),
    };
  },
  pod(x, y, w, h, full) {
    const u = iconBox(x, y, w, h, full);
    return { main: cubeD(u, 0.5, 0.5, 0.42) };
  },
  deployment(x, y, w, h, full) {
    const u = iconBox(x, y, w, h, full);
    return { under: [cubeD(u, 0.64, 0.36, 0.3)], main: cubeD(u, 0.38, 0.62, 0.3) };
  },
  k8sservice(x, y, w, h, full) {
    const u = iconBox(x, y, w, h, full);
    const xs = [0.18, 0.5, 0.82];
    return {
      under: [xs.map((cx) => lineD(u.X(0.5), u.Y(0.3), u.X(cx), u.Y(0.72))).join(' ')],
      main: circleD(u.X(0.5), u.Y(0.22), u.s * 0.15) + ' ' + xs.map((cx) => cubeD(u, cx, 0.78, 0.13)).join(' '),
    };
  },
  ingress(x, y, w, h, full) {
    const u = iconBox(x, y, w, h, full);
    const a = arrowsU(u, [[0.04, 0.5, 0.6, 0.5]], 0.12);
    return { main: rrectD(u.X(0.32), u.Y(0.14), u.s * 0.62, u.s * 0.72, u.s * 0.07) + ' ' + cubeD(u, 0.76, 0.5, 0.11), lines: a.line, solid: a.head };
  },
  k8snode(x, y, w, h, full) {
    const u = iconBox(x, y, w, h, full);
    return {
      main: rrectD(u.X(0.06), u.Y(0.1), u.s * 0.88, u.s * 0.8, u.s * 0.07) + ' ' + cubeD(u, 0.32, 0.6, 0.15) + ' ' + cubeD(u, 0.68, 0.6, 0.15),
      lines: lineD(u.X(0.06), u.Y(0.28), u.X(0.94), u.Y(0.28)),
      solid: [0.15, 0.22, 0.29].map((cx) => circleD(u.X(cx), u.Y(0.19), u.s * 0.025)).join(' '),
    };
  },
  configmap(x, y, w, h, full) {
    const u = iconBox(x, y, w, h, full);
    const rows = [0.42, 0.58, 0.74];
    return {
      main: `M${u.P(0.18, 0.06)} H${r1(u.X(0.64))} L${u.P(0.82, 0.24)} V${r1(u.Y(0.94))} H${r1(u.X(0.18))} Z`,
      lines: `M${u.P(0.64, 0.06)} V${r1(u.Y(0.24))} H${r1(u.X(0.82))} ` + rows.map((v) => lineD(u.X(0.4), u.Y(v), u.X(0.7), u.Y(v))).join(' '),
      solid: rows.map((v) => rectD(u.X(0.27), u.Y(v) - u.s * 0.03, u.s * 0.06, u.s * 0.06)).join(' '),
    };
  },
  secret(x, y, w, h, full) {
    const u = iconBox(x, y, w, h, full);
    return {
      main: circleD(u.X(0.3), u.Y(0.5), u.s * 0.2) + ` M${u.P(0.49, 0.45)} H${r1(u.X(0.92))} V${r1(u.Y(0.55))} H${r1(u.X(0.86))} V${r1(u.Y(0.68))} H${r1(u.X(0.78))} V${r1(u.Y(0.55))} H${r1(u.X(0.72))} V${r1(u.Y(0.64))} H${r1(u.X(0.64))} V${r1(u.Y(0.55))} H${r1(u.X(0.49))} Z`,
      lines: circleD(u.X(0.25), u.Y(0.5), u.s * 0.06),
    };
  },
  volume(x, y, w, h, full) {
    const u = iconBox(x, y, w, h, full);
    const x0 = u.X(0.18), x1 = u.X(0.82), y0 = u.Y(0.1), y1 = u.Y(0.9), rx = (x1 - x0) / 2, ry = u.s * 0.1;
    return {
      main: `M${r1(x0)},${r1(y0 + ry)} A${r1(rx)},${r1(ry)} 0 0 1 ${r1(x1)},${r1(y0 + ry)} V${r1(y1 - ry)} A${r1(rx)},${r1(ry)} 0 0 1 ${r1(x0)},${r1(y1 - ry)} Z`,
      lines: `M${r1(x0)},${r1(y0 + ry)} A${r1(rx)},${r1(ry)} 0 0 0 ${r1(x1)},${r1(y0 + ry)} M${r1(x0)},${r1(u.Y(0.5))} A${r1(rx)},${r1(ry)} 0 0 0 ${r1(x1)},${r1(u.Y(0.5))}`,
    };
  },
  // Geräte mit Beschriftung im Gehäuse
  switch(x, y, w, h) {
    const p = Math.max(3, Math.min(h * 0.18, w * 0.06));
    const n = Math.max(3, Math.min(24, Math.floor((w * 0.86 + p * 0.5) / (p * 1.5))));
    const total = n * p + (n - 1) * p * 0.5, x0 = x + (w - total) / 2, y0 = y + h * 0.72 - p / 2;
    let ports = '';
    for (let i = 0; i < n; i++) ports += rectD(x0 + i * p * 1.5, y0, p, p) + ' ';
    return { main: rrectD(x, y, w, h, Math.min(w, h) * 0.08), lines: ports };
  },
  storage(x, y, w, h) {
    const y0 = y + h * 0.52, bh = h * 0.34;
    const n = Math.max(2, Math.min(10, Math.round((w * 0.88) / Math.max(bh * 0.9, 1))));
    const g = w * 0.02, bw = (w * 0.88 - g * (n - 1)) / n, x0 = x + w * 0.06;
    let bays = '', leds = '';
    for (let i = 0; i < n; i++) {
      const bx = x0 + i * (bw + g);
      bays += rectD(bx, y0, bw, bh) + ' ';
      leds += circleD(bx + bw * 0.78, y0 + bh * 0.78, Math.max(1.2, Math.min(bw, bh) * 0.08)) + ' ';
    }
    return { main: rrectD(x, y, w, h, Math.min(w, h) * 0.06), lines: bays, solid: leds };
  },
  rack(x, y, w, h) {
    const hb = rackHead(h), bb = rackBase(h), rw = Math.max(6, Math.min(w * 0.07, 16));
    const top = y + hb, bot = y + h - bb;
    let holes = '';
    // Ab etwa 6000 Punkten Höhe rücken die Löcher auseinander, statt mehr zu werden
    const n = Math.max(0, Math.min(MAX_HOLES, Math.floor((bot - top - 6) / 12))), step = n < MAX_HOLES ? 12 : (bot - top - 6) / n, hs = Math.max(1.5, Math.min(rw * 0.25, 3));
    for (let i = 0; i < n; i++) {
      const cy = top + 6 + i * step + step / 2;
      holes += rectD(x + rw / 2 - hs / 2, cy - hs / 2, hs, hs) + ' ' + rectD(x + w - rw / 2 - hs / 2, cy - hs / 2, hs, hs) + ' ';
    }
    return {
      main: rrectD(x, y, w, h, Math.min(w, h) * 0.03),
      lines: `${lineD(x, top, x + w, top)} ${lineD(x, bot, x + w, bot)} ${lineD(x + rw, top, x + rw, bot)} ${lineD(x + w - rw, top, x + w - rw, bot)}`,
      solid: holes,
    };
  },
  desktop(x, y, w, h) {
    const mh = monitorH(h), m = Math.min(w, mh) * 0.05;
    return {
      main: rrectD(x, y, w, mh, Math.min(w, mh) * 0.04) + ' ' + rectD(x + w * 0.44, y + mh, w * 0.12, h * 0.13) + ' ' + rrectD(x + w * 0.28, y + h * 0.91, w * 0.44, h * 0.09, h * 0.03),
      lines: rectD(x + m, y + m, w - m * 2, mh - m * 2),
    };
  },
  mobile(x, y, w, h) {
    return {
      main: rrectD(x, y, w, h, Math.min(w, h) * 0.14),
      lines: rectD(x + w * 0.07, y + h * 0.1, w * 0.86, h * 0.8) + ' ' + lineD(x + w * 0.4, y + h * 0.05, x + w * 0.6, y + h * 0.05),
      solid: circleD(x + w / 2, y + h * 0.95, Math.max(1.5, Math.min(w, h) * 0.035)),
    };
  },
  // Flussdiagramm
  multidoc(x, y, w, h) {
    const d = multidocOffset(w, h);
    return { under: [docD(x + 2 * d, y, w - 2 * d, h - 2 * d), docD(x + d, y + d, w - 2 * d, h - 2 * d)], main: docD(x, y + 2 * d, w - 2 * d, h - 2 * d) };
  },
  display(x, y, w, h) {
    return { main: `M${r1(x)},${r1(y + h / 2)} L${r1(x + w * 0.15)},${r1(y)} H${r1(x + w * 0.85)} A${r1(w * 0.15)},${r1(h / 2)} 0 0 1 ${r1(x + w * 0.85)},${r1(y + h)} H${r1(x + w * 0.15)} Z` };
  },
  internalstorage(x, y, w, h) {
    return { main: rectD(x, y, w, h), lines: lineD(x + w * 0.12, y, x + w * 0.12, y + h) + ' ' + lineD(x, y + h * 0.16, x + w, y + h * 0.16) };
  },
  // UML
  initial(x, y, w, h) {
    const d = ellipseD(x + w / 2, y + h / 2, w / 2, h / 2);
    return { main: d, solid: d };
  },
  final(x, y, w, h) {
    return { main: ellipseD(x + w / 2, y + h / 2, w / 2, h / 2), solid: ellipseD(x + w / 2, y + h / 2, w * 0.3, h * 0.3) };
  },
  forkbar(x, y, w, h) {
    const d = rectD(x, y, w, h);
    return { main: d, solid: d };
  },
  umlclass(x, y, w, h) {
    return { main: rectD(x, y, w, h), lines: lineD(x, y + h * 0.3, x + w, y + h * 0.3) + ' ' + lineD(x, y + h * 0.65, x + w, y + h * 0.65) };
  },
  // BPMN
  event(x, y, w, h) {
    return { main: ellipseD(x + w / 2, y + h / 2, w / 2, h / 2) };
  },
  eventend(x, y, w, h) {
    const t = Math.max(2.5, Math.min(w, h) * 0.08);
    return { main: ellipseD(x + w / 2, y + h / 2, w / 2, h / 2), ring: ellipseD(x + w / 2, y + h / 2, w / 2, h / 2) + ' ' + ellipseD(x + w / 2, y + h / 2, w / 2 - t, h / 2 - t) };
  },
  eventinter(x, y, w, h) {
    const t = Math.max(3, Math.min(w, h) * 0.08);
    return { main: ellipseD(x + w / 2, y + h / 2, w / 2, h / 2), lines: ellipseD(x + w / 2, y + h / 2, w / 2 - t, h / 2 - t) };
  },
  gatewayx(x, y, w, h) {
    const a = 0.34, b = 0.66;
    return { main: diamondD(x, y, w, h), lines: lineD(x + w * a, y + h * a, x + w * b, y + h * b) + ' ' + lineD(x + w * b, y + h * a, x + w * a, y + h * b) };
  },
  gatewayplus(x, y, w, h) {
    return { main: diamondD(x, y, w, h), lines: lineD(x + w / 2, y + h * 0.27, x + w / 2, y + h * 0.73) + ' ' + lineD(x + w * 0.27, y + h / 2, x + w * 0.73, y + h / 2) };
  },
  gatewayo(x, y, w, h) {
    return { main: diamondD(x, y, w, h), lines: ellipseD(x + w / 2, y + h / 2, w * 0.2, h * 0.2) };
  },
};
// Tiefe des Quaders bei UML-Knoten begrenzt, damit große Knoten nicht klobig wirken
const nodeDepth = (w, h) => Math.min(Math.min(w, h) * 0.15, 22);
DRAW.umlnode = (x, y, w, h) => {
  const d = nodeDepth(w, h);
  return { main: `M${r1(x)},${r1(y + d)} H${r1(x + w - d)} V${r1(y + h)} H${r1(x)} Z M${r1(x)},${r1(y + d)} L${r1(x + d)},${r1(y)} H${r1(x + w)} V${r1(y + h - d)} L${r1(x + w - d)},${r1(y + h)} M${r1(x + w - d)},${r1(y + d)} L${r1(x + w)},${r1(y)}` };
};
Object.assign(DRAW, CATALOG_DRAW);

// Zusätzliche Teile einer Form: davor (under) und danach (Linien, gefüllte Details).
// cls: Klasse für gefüllte Flächen (Vorschau in der Formenauswahl)
export function shapeDecor(kind, x, y, w, h, { fill, stroke, sw, dash, full = false, cls = '', ink }) {
  const f = Object.hasOwn(DRAW, kind) ? DRAW[kind](x, y, w, h, full) : null;
  if (!f) return { before: '', after: '' };
  const c = cls ? ` class="${cls}"` : '';
  const da = dash ? ` stroke-dasharray="${dash}"` : '';
  let before = '', after = '';
  for (const d of f.under || []) before += `<path${c} d="${d}" fill="${fill}" stroke="${stroke}" stroke-width="${sw}"${da} stroke-linejoin="round"/>`;
  if (f.lines) after += `<path d="${f.lines}" fill="none" stroke="${stroke}" stroke-width="${sw}" stroke-linejoin="round" stroke-linecap="round"/>`;
  // Teile außerhalb der Füllung liegen auf dem Board und folgen dessen Farbe
  if (f.outer) after += `<path d="${f.outer}" fill="none" stroke="${ink || stroke}" stroke-width="${sw}"${f.outerDash ? ` stroke-dasharray="${sw * 4} ${sw * 3}"` : ''} stroke-linecap="round"/>`;
  if (f.solid && stroke !== 'none') after += `<path d="${f.solid}" fill="${stroke}"/>`;
  if (f.ring && stroke !== 'none') after += `<path d="${f.ring}" fill="${stroke}" fill-rule="evenodd"/>`;
  return { before, after };
}

// Formen mit stufenlosem Eckenradius. Gleiche Werte in lib/sanitize.js.
export const ROUNDABLE = new Set(['rect', 'roundrect']);
/** Eckenradius eines Rechtecks in Bildpunkten: eigener Wert, sonst die Rundung der Form; höchstens die halbe kürzere Seite */
export const cornerRadius = (el) => Math.max(0, Math.min(Math.min(el.w, el.h) / 2, typeof el.radius === 'number' ? el.radius : el.shape === 'roundrect' ? Math.min(el.w, el.h) * 0.15 : 0));

// Bögen der Wolke, Anteile an Breite und Höhe: gezeichnet in shapeGeom, als Umriss für Linienenden in POLYGONS
const CLOUD_CURVES = [
  [[0.25, 0.85], [0.02, 0.85], [0.0, 0.5], [0.18, 0.45]], [[0.18, 0.45], [0.15, 0.15], [0.45, 0.05], [0.55, 0.25]],
  [[0.55, 0.25], [0.65, 0.05], [0.92, 0.15], [0.85, 0.42]], [[0.85, 0.42], [1.02, 0.48], [1.0, 0.85], [0.78, 0.85]],
];

export function shapeGeom(kind, x, y, w, h, full = false, radius = undefined) {
  if (typeof radius === 'number' && ROUNDABLE.has(kind)) return `<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="${cornerRadius({ w, h, radius })}"`;
  const p = (pts) => `<polygon points="${pts.map(([a, b]) => `${r1(a)},${r1(b)}`).join(' ')}"`;
  switch (kind) {
    case 'roundrect': return `<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="${Math.min(w, h) * 0.15}"`;
    case 'pill': return `<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="${Math.min(w, h) / 2}"`;
    case 'ellipse': return `<ellipse cx="${x + w / 2}" cy="${y + h / 2}" rx="${w / 2}" ry="${h / 2}"`;
    case 'diamond': return p([[x + w / 2, y], [x + w, y + h / 2], [x + w / 2, y + h], [x, y + h / 2]]);
    case 'triangle': return p([[x + w / 2, y], [x + w, y + h], [x, y + h]]);
    case 'hexagon': return p([[x + w * 0.25, y], [x + w * 0.75, y], [x + w, y + h / 2], [x + w * 0.75, y + h], [x + w * 0.25, y + h], [x, y + h / 2]]);
    case 'parallelogram': return p([[x + w * 0.2, y], [x + w, y], [x + w * 0.8, y + h], [x, y + h]]);
    case 'trapezoid': return p([[x + w * 0.2, y], [x + w * 0.8, y], [x + w, y + h], [x, y + h]]);
    case 'star': {
      const pts = [];
      for (let i = 0; i < 10; i++) {
        const a = -Math.PI / 2 + (i * Math.PI) / 5;
        const r = i % 2 ? 0.4 : 1;
        pts.push([x + w / 2 + (Math.cos(a) * w * r) / 2, y + h / 2 + (Math.sin(a) * h * r) / 2 + h * 0.05]);
      }
      return p(pts);
    }
    case 'arrow': return p([[x, y + h * 0.25], [x + w * 0.6, y + h * 0.25], [x + w * 0.6, y], [x + w, y + h / 2], [x + w * 0.6, y + h], [x + w * 0.6, y + h * 0.75], [x, y + h * 0.75]]);
    case 'cross': {
      const a = 0.3, b = 0.7;
      return p([[x + w * a, y], [x + w * b, y], [x + w * b, y + h * a], [x + w, y + h * a], [x + w, y + h * b], [x + w * b, y + h * b], [x + w * b, y + h], [x + w * a, y + h], [x + w * a, y + h * b], [x, y + h * b], [x, y + h * a], [x + w * a, y + h * a]]);
    }
    case 'callout': {
      const bh = h * 0.8, r = Math.min(w, bh) * 0.12;
      return `<path d="M${x + r},${y} H${x + w - r} Q${x + w},${y} ${x + w},${y + r} V${y + bh - r} Q${x + w},${y + bh} ${x + w - r},${y + bh} H${x + w * 0.4} L${x + w * 0.2},${y + h} L${x + w * 0.25},${y + bh} H${x + r} Q${x},${y + bh} ${x},${y + bh - r} V${y + r} Q${x},${y} ${x + r},${y} Z"`;
    }
    case 'cylinder': {
      const ry = Math.min(h * 0.12, 30);
      return `<path d="M${x},${y + ry} A${w / 2},${ry} 0 0 1 ${x + w},${y + ry} V${y + h - ry} A${w / 2},${ry} 0 0 1 ${x},${y + h - ry} Z M${x},${y + ry} A${w / 2},${ry} 0 0 0 ${x + w},${y + ry}"`;
    }
    case 'document': {
      const wv = h * 0.1;
      return `<path d="M${x},${y} H${x + w} V${y + h - wv} C${x + w * 0.75},${y + h - wv * 2.5} ${x + w * 0.5},${y + h + wv * 0.5} ${x},${y + h - wv} Z"`;
    }
    case 'cloud': {
      const at = (list) => list.map(([fx, fy]) => `${x + w * fx},${y + h * fy}`).join(' ');
      return `<path d="M${at([CLOUD_CURVES[0][0]])} ${CLOUD_CURVES.map((c) => 'C' + at(c.slice(1))).join(' ')} Z"`;
    }
    case 'subprocess': return `<path d="M${x},${y} H${x + w} V${y + h} H${x} Z M${x + w * 0.08},${y} V${y + h} M${x + w * 0.92},${y} V${y + h}"`;
    case 'delay': return `<path d="M${x},${y} H${x + w * 0.6} A${w * 0.4},${h / 2} 0 0 1 ${x + w * 0.6},${y + h} H${x} Z"`;
    case 'note': {
      const f = Math.min(w, h) * 0.18;
      return `<path d="M${x},${y} H${x + w - f} L${x + w},${y + f} V${y + h} H${x} Z M${x + w - f},${y} V${y + f} H${x + w}"`;
    }
    case 'package': return `<path d="M${x},${y} H${x + w * 0.4} V${y + h * 0.18} H${x + w} V${y + h} H${x} Z M${x},${y + h * 0.18} H${x + w * 0.4}"`;
    case 'actor': {
      const cx = x + w / 2, r = Math.min(w * 0.16, h * 0.1), hy = y + r + 1;
      return `<path d="M${cx - r},${hy} A${r},${r} 0 1 0 ${cx + r},${hy} A${r},${r} 0 1 0 ${cx - r},${hy} Z M${cx},${hy + r} V${y + h * 0.5} M${x + w * 0.22},${y + h * 0.3} H${x + w * 0.78} M${cx},${y + h * 0.5} L${x + w * 0.26},${y + h * 0.72} M${cx},${y + h * 0.5} L${x + w * 0.74},${y + h * 0.72}"`;
    }
    case 'server': {
      const r = Math.max(1.5, Math.min(w, h) * 0.035);
      const led = (cy) => `M${x + w * 0.88 - r},${cy} A${r},${r} 0 1 0 ${x + w * 0.88 + r},${cy} A${r},${r} 0 1 0 ${x + w * 0.88 - r},${cy} Z`;
      return `<path d="M${x},${y} H${x + w} V${y + h} H${x} Z M${x},${y + h / 3} H${x + w} M${x},${y + (h * 2) / 3} H${x + w} ${led(y + h / 6)} ${led(y + h / 2)} ${led(y + (h * 5) / 6)}"`;
    }
    case 'queue': {
      const rx = Math.min(w * 0.12, 30);
      return `<path d="M${x + rx},${y} H${x + w - rx} A${rx},${h / 2} 0 0 1 ${x + w - rx},${y + h} H${x + rx} A${rx},${h / 2} 0 0 1 ${x + rx},${y} Z M${x + w - rx},${y} A${rx},${h / 2} 0 0 0 ${x + w - rx},${y + h}"`;
    }
    case 'container': {
      const d = Math.min(w, h) * 0.15;
      return `<path d="M${x},${y + d} H${x + w - d} V${y + h} H${x} Z M${x},${y + d} L${x + d},${y} H${x + w} V${y + h - d} L${x + w - d},${y + h} M${x + w - d},${y + d} L${x + w},${y}"`;
    }
    case 'component': return `<path d="M${x + w * 0.1},${y} H${x + w} V${y + h} H${x + w * 0.1} Z M${x},${y + h * 0.22} H${x + w * 0.2} V${y + h * 0.38} H${x} Z M${x},${y + h * 0.62} H${x + w * 0.2} V${y + h * 0.78} H${x} Z"`;
    case 'browser': {
      const r = Math.max(1.5, Math.min(w, h) * 0.03), by = y + h * 0.075;
      const dot = (cx) => `M${cx - r},${by} A${r},${r} 0 1 0 ${cx + r},${by} A${r},${r} 0 1 0 ${cx - r},${by} Z`;
      return `<path d="M${x},${y} H${x + w} V${y + h} H${x} Z M${x},${y + h * 0.15} H${x + w} ${dot(x + w * 0.05)} ${dot(x + w * 0.1)} ${dot(x + w * 0.15)}"`;
    }
    case 'laptop': return `<path d="M${x + w * 0.1},${y} H${x + w * 0.9} V${y + h * 0.82} H${x + w * 0.1} Z M${x},${y + h * 0.86} H${x + w} L${x + w * 0.95},${y + h} H${x + w * 0.05} Z"`;
    case 'firewall': return `<path d="M${x},${y} H${x + w} V${y + h} H${x} Z M${x},${y + h / 3} H${x + w} M${x},${y + (h * 2) / 3} H${x + w} M${x + w / 2},${y} V${y + h / 3} M${x + w / 4},${y + h / 3} V${y + (h * 2) / 3} M${x + (w * 3) / 4},${y + h / 3} V${y + (h * 2) / 3} M${x + w / 2},${y + (h * 2) / 3} V${y + h}"`;
    case 'manualinput': return p([[x, y + h * 0.25], [x + w, y], [x + w, y + h], [x, y + h]]);
    case 'manualop': return p([[x, y], [x + w, y], [x + w * 0.8, y + h], [x + w * 0.2, y + h]]);
    case 'offpage': return p([[x, y], [x + w, y], [x + w, y + h * 0.7], [x + w / 2, y + h], [x, y + h * 0.7]]);
    case 'send': return p([[x, y], [x + w * 0.85, y], [x + w, y + h / 2], [x + w * 0.85, y + h], [x, y + h]]);
    case 'receive': return p([[x, y], [x + w, y], [x + w, y + h], [x, y + h], [x + w * 0.15, y + h / 2]]);
    default:
      if (Object.hasOwn(DRAW, kind)) return `<path d="${DRAW[kind](x, y, w, h, full).main}"`;
      return `<rect x="${x}" y="${y}" width="${w}" height="${h}"`;
  }
}

// UML-Klasse: Abschnitte (Name, Attribute, Operationen) werden durch Zeilen aus „--“ getrennt.
// Der Name steht fett und mittig, Stereotypen wie «interface» normal darüber; der letzte Abschnitt füllt den Rest.
export const splitClassText = (text) => String(text || '').split('\n').reduce((acc, l) => {
  if (/^\s*-{2,}\s*$/.test(l)) acc.push([]);
  else acc[acc.length - 1].push(l);
  return acc;
}, [[]]);

function umlClassSvg(el, x, y, w, h, outline, stroke, sw, color) {
  const size = fontPx(el.fontSize, 14), lh = size * LH, pad = 8, padY = 6;
  const secs = splitClassText(el.text);
  while (secs.length < (el.shape === 'umlclass' ? 3 : 2)) secs.push([]);
  let out = '';
  let cy = y, seps = '';
  secs.forEach((sec, i) => {
    const name = i === 0;
    const lines = [];
    for (const l of sec) {
      const stereo = name && /^\s*(«|<<)/.test(l);
      for (const t of wrap(l, w - pad * 2, size, name && !stereo, el.italic, false, null, fontOf(el))) lines.push({ t, bold: name && !stereo });
    }
    const last = i === secs.length - 1;
    const sh = Math.max(1, lines.length) * lh + padY * 2;
    lines.forEach((ln, k) => {
      const ty = cy + padY + k * lh;
      if (ty + lh > y + h + 0.5) return;
      out += textSvg({ x: x + pad, y: ty, w: w - pad * 2, h: lh },
        { size, lines: [ln.t], bold: ln.bold || (!name && !!el.bold), italic: !!el.italic, font: fontOf(el) }, { color, align: name ? 'center' : 'left', valign: 'top', underline: el.underline || (name && el.shape === 'umlobject'), strike: el.strike });
    });
    cy += sh;
    if (!last && cy < y + h - 1) seps += lineD(x, cy, x + w, cy) + ' ';
  });
  if (seps) seps = `<path d="${seps}" fill="none" stroke="${stroke}" stroke-width="${sw}"/>`;
  return fade(el, `<rect x="${x}" y="${y}" width="${w}" height="${h}" ${outline}${seps}`) + out;
}

export function shapeTextBox(kind, x, y, w, h, pad = 10) {
  let ix = 0, iy = 0, iw = 1, ih = 1;
  // Kleine Formen (BPMN-Ereignisse, Gateways, Start/Ende): Beschriftung wie üblich unter der Form
  if (labelBelow(kind)) {
    const bw = Math.max(w, 160);
    return { x: x + w / 2 - bw / 2, y: y + h + 4, w: bw, h: 60 };
  }
  const own = catalogTextBox(kind, x, y, w, h, pad);
  if (own) return own;
  // Symbole: Text im Streifen unter dem Symbol
  if (ICON_SHAPES.has(kind)) {
    const s = iconSize(w, h);
    return { x: x + 2, y: y + s + 2, w: Math.max(4, w - 4), h: Math.max(4, h - s - 4) };
  }
  switch (kind) {
    case 'ellipse': case 'cloud': ix = 0.15; iy = 0.15; iw = 0.7; ih = 0.7; break;
    case 'diamond': ix = 0.22; iy = 0.22; iw = 0.56; ih = 0.56; break;
    case 'triangle': ix = 0.25; iy = 0.45; iw = 0.5; ih = 0.5; break;
    case 'hexagon': ix = 0.15; iw = 0.7; break;
    case 'parallelogram': case 'trapezoid': ix = 0.18; iw = 0.64; break;
    case 'star': ix = 0.3; iy = 0.35; iw = 0.4; ih = 0.4; break;
    case 'arrow': iy = 0.25; ih = 0.5; iw = 0.8; break;
    case 'callout': ih = 0.8; break;
    case 'cross': ix = 0.3; iy = 0.3; iw = 0.4; ih = 0.4; break;
    case 'cylinder': iy = 0.18; ih = 0.78; break;
    case 'document': ih = 0.85; break;
    case 'subprocess': ix = 0.08; iw = 0.84; break;
    case 'delay': iw = 0.85; break;
    case 'note': iw = 0.85; break;
    case 'package': iy = 0.18; ih = 0.82; break;
    case 'actor': iy = 0.74; ih = 0.26; ix = -0.1; iw = 1.2; pad = 2; break;
    case 'server': ix = 0.04; iw = 0.76; iy = 1 / 3; ih = 1 / 3; pad = 4; break;
    case 'queue': ix = 0.1; iw = 0.66; break;
    case 'container': iy = 0.15; ih = 0.85; iw = 0.85; break;
    case 'component': ix = 0.2; iw = 0.8; break;
    case 'browser': iy = 0.15; ih = 0.85; break;
    case 'laptop': ix = 0.1; iw = 0.8; ih = 0.82; break;
    case 'firewall': iy = 1 / 3; ih = 1 / 3; pad = 4; break;
    case 'switch': ih = 0.58; pad = 6; break;
    case 'storage': ih = 0.52; pad = 6; break;
    case 'rack': ih = rackHead(h) / h; pad = 3; break;
    case 'desktop': ih = monitorH(h) / h; pad = Math.min(w, monitorH(h)) * 0.05 + 4; break;
    case 'mobile': ix = 0.07; iw = 0.86; iy = 0.1; ih = 0.8; pad = 4; break;
    case 'multidoc': {
      const d = multidocOffset(w, h);
      return shapeTextBox('document', x, y + 2 * d, w - 2 * d, h - 2 * d, pad);
    }
    case 'manualinput': iy = 0.25; ih = 0.75; break;
    case 'manualop': ix = 0.15; iw = 0.7; break;
    case 'offpage': ih = 0.7; break;
    case 'display': ix = 0.12; iw = 0.76; break;
    case 'internalstorage': ix = 0.12; iw = 0.88; iy = 0.16; ih = 0.84; break;
    case 'send': iw = 0.85; break;
    case 'receive': ix = 0.15; iw = 0.85; break;
    case 'umlnode': iy = nodeDepth(w, h) / h; ih = 1 - iy; iw = 1 - nodeDepth(w, h) / w; break;
  }
  return { x: x + w * ix + pad, y: y + h * iy + pad, w: Math.max(4, w * iw - pad * 2), h: Math.max(4, h * ih - pad * 2) };
}

/* ---------------- Verbindungen ---------------- */

/* ---------------- Absicherung ---------------- */

// Elemente stammen von anderen Teilnehmenden oder aus Importen. Alles, was in SVG-Attribute geschrieben wird,
// muss eine echte Zahl bzw. eine gültige Farbe sein – sonst könnte Markup eingeschleust werden.
const COLOR_RE = /^(#[0-9a-f]{3,8}|transparent|none|rgba?\(\s*[\d.]+%?\s*,\s*[\d.]+%?\s*,\s*[\d.]+%?\s*(,\s*[\d.]+%?\s*)?\))$/i;
const fin = (v) => {
  const n = Number(v);
  return Number.isFinite(n) ? n : 0;
};
const SHAPE_KEYS = new Set(SHAPES.map(([k]) => k));

/* ---------------- Drehung ---------------- */

// Frei drehbar sind Elemente ohne eigene Bedienung im Inneren. Frames tragen Inhalt und sind Folien, Verbinder folgen ihren
// Enden, Tabellen, Code, Karten, Dateien und Diagramme haben Zellen, Felder oder Bedienelemente, die achsparallel bleiben.
export const ROTATABLE = new Set(['sticky', 'shape', 'text', 'image', 'emoji', 'pen']);

/** Winkel in Grad auf −180 … 180 bringen (0,01° genau); null bei ungültigen Werten. Gleiche Regel in lib/sanitize.js. */
export function normAngle(v) {
  const n = Number(v);
  if (!Number.isFinite(n)) return null;
  const r = Math.round((((n % 360) + 540) % 360 - 180) * 100) / 100;
  return r === -180 ? 180 : r || 0;
}

/** Drehung eines Elements in Grad (0, wenn es nicht drehbar ist) */
export const rotOf = (el) => (el && ROTATABLE.has(el.type) && Number(el.rotation) ? normAngle(el.rotation) || 0 : 0);

/** Punkt p um die Mitte c um deg Grad drehen (im Uhrzeigersinn, wie SVG) */
export function rotatePoint(p, c, deg) {
  if (!deg) return { x: p.x, y: p.y };
  const a = (deg * Math.PI) / 180, cos = Math.cos(a), sin = Math.sin(a);
  const dx = p.x - c.x, dy = p.y - c.y;
  return { x: c.x + dx * cos - dy * sin, y: c.y + dx * sin + dy * cos };
}

export const centerOfBox = (b) => ({ x: fin(b.x) + fin(b.w) / 2, y: fin(b.y) + fin(b.h) / 2 });

/** Weltpunkt in die ungedrehte Lage des Elements umrechnen (für Treffer, Griffe, Andockpunkte) */
export function toLocal(el, p) {
  const r = rotOf(el);
  return r ? rotatePoint(p, centerOfBox(el), -r) : { x: p.x, y: p.y };
}

/** Liegt der Weltpunkt im (gedrehten) Element? pad: Rand in Weltpunkten */
export function containsPoint(el, p, pad = 0) {
  const q = toLocal(el, p);
  return q.x >= fin(el.x) - pad && q.x <= fin(el.x) + fin(el.w) + pad && q.y >= fin(el.y) - pad && q.y <= fin(el.y) + fin(el.h) + pad;
}

// Achsparallele Hülle eines um seine Mitte gedrehten Rechtecks
function rotatedBox(b, deg) {
  const a = (deg * Math.PI) / 180, cos = Math.abs(Math.cos(a)), sin = Math.abs(Math.sin(a));
  const w = b.w * cos + b.h * sin, h = b.w * sin + b.h * cos;
  const c = centerOfBox(b);
  return { x: c.x - w / 2, y: c.y - h / 2, w, h };
}

/* ---------------- Mindmap: eingeklappte Äste ---------------- */

/**
 * Was eingeklappte Mindmap-Knoten verbergen. Knoten hängen über Verbinder mit „mind“ aneinander (von Eltern zu Kind).
 * hidden: verborgene Knoten, alle Verbinder an ihnen und an ihnen verankerte Kommentare.
 * kids: Kinder je Knoten, count: Zahl aller Unterknoten eines eingeklappten Knotens.
 */
export function mindFold(elements) {
  const byId = new Map();
  for (const el of elements) byId.set(el.id, el);
  const kids = new Map();
  let anyCollapsed = false;
  for (const el of byId.values()) {
    if (el.collapsed === true) anyCollapsed = true;
    if (el.type !== 'connector' || !el.mind || !el.from?.id || !el.to?.id || el.from.id === el.to.id) continue;
    if (!byId.has(el.from.id) || !byId.has(el.to.id)) continue;
    if (!kids.has(el.from.id)) kids.set(el.from.id, []);
    kids.get(el.from.id).push(el.to.id);
  }
  const hidden = new Set(), count = new Map();
  if (!anyCollapsed) return { hidden, kids, count };
  const roots = [...byId.values()].filter((el) => el.collapsed === true && kids.has(el.id)).map((el) => el.id);
  const sizes = branchSizes(kids, roots);
  const done = new Set(); // hier ist alles darunter schon verborgen
  let steps = FOLD_STEPS;
  for (const root of roots) {
    // Ein gewöhnlicher Ast: jeder Knoten hat einen Elternknoten. Was ein anderer Ast schon verborgen hat, muss er nicht noch einmal durchgehen.
    const plain = sizes.get(root) !== null || steps <= 0;
    const seen = new Set([root]);
    const stack = [...kids.get(root)];
    while (stack.length) {
      const id = stack.pop();
      if (seen.has(id) || (plain && done.has(id))) continue;
      seen.add(id);
      hidden.add(id);
      if (plain) done.add(id);
      else steps--;
      for (const k of kids.get(id) || []) stack.push(k);
    }
    count.set(root, sizes.get(root) ?? seen.size - 1);
  }
  if (!hidden.size) return { hidden, kids, count };
  for (const el of byId.values()) {
    if (el.type === 'connector' && ((el.from?.id && hidden.has(el.from.id)) || (el.to?.id && hidden.has(el.to.id)))) hidden.add(el.id);
    else if (rides(el) && hidden.has(el.anchor.id)) hidden.add(el.id);
  }
  return { hidden, kids, count };
}

// Zahl der Unterknoten je Knoten unterhalb von roots, jeder Knoten einmal gerechnet. null, wo Knoten mehrere Eltern haben oder im Kreis
// hängen: Dort zählte die Summe doppelt.
const FOLD_STEPS = 300000;
function branchSizes(kids, roots) {
  const parents = new Map(), sizes = new Map();
  for (const list of kids.values()) for (const id of new Set(list)) parents.set(id, (parents.get(id) || 0) + 1);
  for (const root of roots) {
    const stack = [root];
    while (stack.length) {
      const id = stack.at(-1), list = new Set(kids.get(id) || []);
      if (!sizes.has(id)) {
        sizes.set(id, undefined); // gerade in Arbeit
        for (const k of list) if (!sizes.has(k)) stack.push(k);
        continue;
      }
      stack.pop();
      if (sizes.get(id) !== undefined) continue;
      let n = 0;
      for (const k of list) n = n === null || parents.get(k) > 1 || sizes.get(k) == null ? null : n + 1 + sizes.get(k);
      sizes.set(id, n);
    }
  }
  return sizes;
}

/** Haftet dieses Element an einem anderen und wandert mit ihm? Kommentare und Klebepunkte. */
export const rides = (el) => !!el.anchor?.id && (el.type === 'comment' || el.glue === true);

/** Wendekarte: das Element, wie es gerade zu lesen ist. text ist immer die Vorderseite. */
export const isFlipCard = (el) => el?.type === 'sticky' && typeof el.back === 'string';
export const faceOf = (el) => (isFlipCard(el) && el.flipped ? { ...el, text: el.back, runs: undefined } : el);

/* ---------------- Deckkraft ---------------- */

// Gleiche Werte in lib/sanitize.js
export const FADING = new Set(['sticky', 'shape', 'text', 'image', 'emoji', 'pen']);
export const MIN_OPACITY = 0.1;

export function alphaOf(el) {
  const v = el && FADING.has(el.type) && el.opacity != null ? Number(el.opacity) : 1;
  return Number.isFinite(v) ? Math.max(MIN_OPACITY, Math.min(1, v)) : 1;
}

const fade = (el, markup) => (alphaOf(el) < 1 && markup ? `<g opacity="${alphaOf(el)}">${markup}</g>` : markup);

// Gestaltung von Bildern. Gleiche Grenzen in lib/sanitize.js.
export const IMAGE_LIMITS = { borderWidth: [0, 40], borderOpacity: [0.1, 1], radius: [0, 500], origW: [1, 20000] };
export const BORDER_COLOR = '#1a1a1a'; // Rahmen ohne eigene Farbe

/** Rahmen und Umriss eines Bildes: { circle, radius, border, color, alpha } oder null, wenn es schlicht rechteckig ist */
export function imageFrame(el) {
  const half = Math.max(0, Math.min(el.w, el.h) / 2);
  const color = el.borderColor || BORDER_COLOR;
  const border = color === 'transparent' || color === 'none' ? 0 : Math.min(el.borderWidth || 0, half);
  const circle = el.mask === 'circle', radius = circle ? 0 : Math.min(el.radius || 0, half);
  return circle || radius || border ? { circle, radius, border, color, alpha: el.borderOpacity ?? 1 } : null;
}

// Bildinhalt auf den Umriss beschneiden und den Rahmen innen daraufsetzen: Die Außenmaße bleiben, Verbinder enden also am Rand
function framed(el, f, inner) {
  const { x, y, w, h } = el;
  const outline = (d) => (f.circle
    ? `<ellipse cx="${x + w / 2}" cy="${y + h / 2}" rx="${Math.max(0, w / 2 - d)}" ry="${Math.max(0, h / 2 - d)}"`
    : `<rect x="${x + d}" y="${y + d}" width="${Math.max(0, w - 2 * d)}" height="${Math.max(0, h - 2 * d)}" rx="${Math.max(0, f.radius - d)}"`);
  let out = inner;
  if (f.circle || f.radius) {
    // Die Maße stehen in der Kennung: Zeichnet eine zweite Ansicht dasselbe Element anders groß, gilt dort nicht dieser Umriss
    const id = esc(`img-${el.id}-${[x, y, w, h, f.circle ? 'c' : f.radius].join('_')}`);
    out = `<clipPath id="${id}">${outline(0)}/></clipPath><g clip-path="url(#${id})">${inner}</g>`;
  }
  if (f.border) out += `${outline(f.border / 2)} fill="none" stroke="${esc(f.color)}" stroke-width="${f.border}"${f.alpha < 1 ? ` stroke-opacity="${f.alpha}"` : ''}/>`;
  return out;
}

// Sichtbare Füllung: Durch eine durchscheinende Fläche wirkt der Untergrund mit, danach richtet sich die automatische Schriftfarbe
export const shownFill = (el, under) => (alphaOf(el) < 1 && el.fill ? blend(el.fill, under || '#ffffff', alphaOf(el)) : el.fill);

const ownFill = (el, env) => shownFill(el, alphaOf(el) < 1 && env.under ? env.under(el) : null);

// Adresse einer Linkkarte, sonst ''. Gleiche Regel in lib/sanitize.js.
// Keine Zugangsdaten vor dem Host, keine Steuer- und Richtungszeichen: Sie täuschten ein anderes Ziel vor.
const WEB_RE = /^https?:\/\/(?![^/?#]*@)[^\s"<>\\\p{Cc}\u061c\u200e\u200f\u202a-\u202e\u2066-\u2069]+$/iu;
export const webUrl = (v) => (typeof v === 'string' && v.length <= 4096 && WEB_RE.test(v.trim()) && URL.canParse(v.trim()) ? v.trim() : '');

// Überschrift eines Textfelds: Ebene 1 bis 5 oder 0. Gleiche Regel in lib/sanitize.js.
export const headingLevel = (el) => (el.type === 'text' && Number.isInteger(el.level) && el.level >= 1 && el.level <= 5 ? el.level : 0);

// Ältere Boards enthalten Werte weit über den heutigen Grenzen des Servers (element-limits.js). Gezeichnet wird dann nur ein Teil, damit ein
// einzelnes Element das Board nicht anhält. Am Element selbst ändert sich nichts: Es bleibt vollständig gespeichert, auswählbar und löschbar.
const MAX_HOLES = 500, MAX_LINE_TEXT = 5000, MAX_PEN_POINTS = 50000;
const ONE_LINERS = ['title', 'label', 'status', 'key', 'assignee', 'author', 'name', 'char'];
export function drawable(el) {
  const cut = {};
  for (const k of ONE_LINERS) if (typeof el[k] === 'string' && el[k].length > MAX_LINE_TEXT + 1) cut[k] = drawn(el[k], MAX_LINE_TEXT);
  if (typeof el.text === 'string' && el.type !== 'code') {
    const text = drawn(el.text);
    if (text !== el.text) cut.text = text;
  }
  if (Array.isArray(el.tags) && el.tags.some((t) => String(t).length > MAX_LINE_TEXT + 1)) cut.tags = el.tags.map((t) => drawn(String(t), MAX_LINE_TEXT));
  if (el.type === 'pen' && el.points.length > MAX_PEN_POINTS) {
    const every = Math.ceil(el.points.length / MAX_PEN_POINTS);
    cut.points = el.points.filter((_, i) => i % every === 0 || i === el.points.length - 1);
  }
  return Object.keys(cut).length ? { ...el, ...cut } : el;
}

export function safeEl(el) {
  const o = { ...el };
  for (const k of ['x', 'y', 'w', 'h', 'strokeWidth', 'rows', 'cols']) if (k in o) o[k] = fin(o[k]);
  if ('opacity' in o) o.opacity = alphaOf(o);
  if (o.fontSize != null && o.fontSize !== 'auto') o.fontSize = fontPx(o.fontSize);
  for (const k of ['fill', 'stroke', 'textColor', 'color', 'headerFill', 'borderColor']) {
    if (!(k in o)) continue;
    if (typeof o[k] === 'string' && COLOR_RE.test(o[k].trim())) o[k] = o[k].trim();
    else delete o[k];
  }
  if (o.type === 'shape' && !SHAPE_KEYS.has(o.shape) && !isIconKey(o.shape)) o.shape = 'rect';
  if ('rotation' in o) {
    const r = normAngle(o.rotation);
    if (r === null) delete o.rotation;
    else o.rotation = r;
  }
  if ('back' in o && !(o.type === 'sticky' && typeof o.back === 'string')) delete o.back;
  if (o.type === 'scale') {
    o.min = o.min === 0 ? 0 : 1;
    o.max = Number.isInteger(o.max) ? Math.max(3, Math.min(10, o.max)) : 5;
  }
  if ('linkTo' in o && !(LINKABLE.has(o.type) && /^[\w-]{1,64}$/.test(o.linkTo) && o.linkTo !== o.id)) delete o.linkTo;
  // Formatierung einzelner Wörter: landet in SVG-Attributen, auch aus importierten Dateien
  if ('runs' in o) {
    const runs = ['sticky', 'shape', 'text'].includes(o.type) && typeof o.text === 'string' ? globalThis.TextRuns.clean(o.runs, o.text.length) : [];
    if (runs.length) o.runs = runs;
    else delete o.runs;
  }
  if ('font' in o && !fontOf(o)) delete o.font;
  if ('level' in o && !headingLevel(o)) delete o.level;
  if ('collapsed' in o && o.collapsed !== true) delete o.collapsed;
  if ('mindDir' in o && o.mindDir !== 'right' && o.mindDir !== 'down') delete o.mindDir;
  if ('mindAuto' in o && o.mindAuto !== true) delete o.mindAuto;
  if ('stage' in o && (!statusOf(o.stage) || o.type !== 'frame' || o.kind === 'topic')) delete o.stage;
  if ('slideOff' in o && (o.slideOff !== true || o.type !== 'frame' || o.kind === 'topic')) delete o.slideOff;
  if (o.type === 'pen') o.points = Array.isArray(o.points) ? o.points.map((p) => (p && p.length > 2 ? [fin(p[0]), fin(p[1]), fin(p[2])] : [fin(p && p[0]), fin(p && p[1])])) : [];
  if ('lanes' in o) o.lanes = o.type === 'frame' && Array.isArray(o.lanes) ? o.lanes.slice(0, 12).map((l) => ({ title: String((l && l.title) ?? '') })) : undefined;
  // Bildbeschreibung: nur Text, landet in <title> und aria-label
  if ('alt' in o) o.alt = (o.type === 'image' || o.type === 'file') && typeof o.alt === 'string' ? o.alt.slice(0, MAX_ALT) : '';
  if ('syncRef' in o && !(o.type === 'synced' && typeof o.syncRef === 'string' && /^[\w-]{24}$/.test(o.syncRef))) delete o.syncRef;
  if (o.type === 'doc') {
    for (const [k, max] of [['title', 300], ['excerpt', 600]]) o[k] = String(o[k] ?? '').slice(0, max);
    o.docLen = fin(o.docLen);
  }
  if (o.type === 'link') {
    o.url = webUrl(o.url);
    for (const k of ['title', 'description', 'name']) if (k in o) o[k] = String(o[k] ?? '').slice(0, 600);
    if ('src' in o && !(typeof o.src === 'string' && /^data:image\/(png|jpe?g|gif|webp);base64,/i.test(o.src))) delete o.src;
    o.embed = o.embed === true;
  }
  for (const [k, [min, max]] of Object.entries(IMAGE_LIMITS)) {
    if (!(k in o)) continue;
    if (o.type === 'image' && typeof o[k] === 'number' && Number.isFinite(o[k])) o[k] = Math.max(min, Math.min(max, o[k]));
    else delete o[k];
  }
  if (o.type === 'shape' && ROUNDABLE.has(o.shape || 'rect') && typeof el.radius === 'number' && Number.isFinite(el.radius)) o.radius = Math.max(0, Math.min(IMAGE_LIMITS.radius[1], el.radius));
  if ('mask' in o && !(o.type === 'image' && o.mask === 'circle')) delete o.mask;
  if (o.type !== 'image') delete o.borderColor;
  if (o.type === 'image' && o.crop) o.crop = { x: fin(o.crop.x), y: fin(o.crop.y), w: fin(o.crop.w) || 1, h: fin(o.crop.h) || 1 };
  if (o.type === 'connector') {
    const anchor = (e) => (Number.isFinite(Number(e.ax)) && Number.isFinite(Number(e.ay)) ? { ax: Math.max(-1, Math.min(1, Number(e.ax))), ay: Math.max(-1, Math.min(1, Number(e.ay))) } : {});
    const end = (e) => (e && e.id ? { id: String(e.id), side: e.side, ...anchor(e) } : { x: fin(e && e.x), y: fin(e && e.y), side: e && e.side });
    o.from = end(o.from);
    o.to = end(o.to);
    o.waypoints = Array.isArray(o.waypoints) ? o.waypoints.slice(0, 100).map((p) => ({ x: fin(p && p.x), y: fin(p && p.y) })) : [];
  }
  if ('colDefs' in o) {
    o.colDefs = o.type === 'table' && globalThis.TableFields ? globalThis.TableFields.cleanDefs(o.colDefs, o.cols) : undefined;
    if (!o.colDefs) delete o.colDefs;
  }
  if (o.type === 'table') {
    Object.assign(o, tableSize(o));
    // Zellformate: nur bekannte Felder, Farben geprüft (werden in SVG-Attribute geschrieben)
    if (Array.isArray(o.styles)) {
      o.styles = o.styles.map((row) => (Array.isArray(row) ? row.map((st) => {
        if (!st || typeof st !== 'object') return null;
        const c = {};
        for (const k of ['b', 'i', 'u', 's']) if (st[k] !== undefined) c[k] = !!st[k];
        if (['left', 'center', 'right'].includes(st.al)) c.al = st.al;
        if (['top', 'middle', 'bottom'].includes(st.va)) c.va = st.va;
        if (Number(st.fs) > 0) c.fs = Math.min(200, Number(st.fs));
        for (const k of ['c', 'bg', 'bc']) if (typeof st[k] === 'string' && COLOR_RE.test(st[k].trim())) c[k] = st[k].trim();
        if (globalThis.TableOps?.BORDERS.includes(st.bd)) c.bd = st.bd;
        for (const k of ['rs', 'cs']) if (Number.isInteger(st[k]) && st[k] > 1) c[k] = st[k];
        return c;
      }) : []));
    } else delete o.styles;
  }
  return o;
}

export function elBounds(el, get) {
  if (el.type === 'connector') {
    const g = connectorGeom(el, get);
    return g ? g.bbox : { x: 0, y: 0, w: 0, h: 0 };
  }
  if (el.type === 'comment') return { x: fin(el.x), y: fin(el.y) - 30, w: 30, h: 30 };
  const b = { x: fin(el.x), y: fin(el.y), w: fin(el.w), h: fin(el.h) };
  const r = rotOf(el);
  return r ? rotatedBox(b, r) : b;
}

// Verbindungen, deren Ziel nicht (mehr) existiert, haben keine Geometrie
export function isOrphan(el, get) {
  return el.type === 'connector' && !connectorGeom(el, get);
}

const SIDE_VEC = { top: [0, -1], bottom: [0, 1], left: [-1, 0], right: [1, 0] };

export function sidePoint(b, side) {
  switch (side) {
    case 'top': return { x: b.x + b.w / 2, y: b.y };
    case 'bottom': return { x: b.x + b.w / 2, y: b.y + b.h };
    case 'left': return { x: b.x, y: b.y + b.h / 2 };
    default: return { x: b.x + b.w, y: b.y + b.h / 2 };
  }
}

function autoSide(b, toward) {
  const cx = b.x + b.w / 2, cy = b.y + b.h / 2;
  const dx = (toward.x - cx) / Math.max(b.w, 1), dy = (toward.y - cy) / Math.max(b.h, 1);
  if (Math.abs(dx) > Math.abs(dy)) return dx > 0 ? 'right' : 'left';
  return dy > 0 ? 'bottom' : 'top';
}

// Schnittpunkt eines Strahls von der Mitte in Richtung (ax, ay) – normiert auf die halbe Breite/Höhe – mit dem Umriss
const ROUND_SHAPES = new Set(['ellipse', 'initial', 'final', 'event', 'eventend', 'eventinter', ...CATALOG_ROUND]);

// Umrisse vieleckiger Formen in normierten Koordinaten (−1 … 1), passend zu shapeGeom()
const STAR = Array.from({ length: 10 }, (_, i) => {
  const a = -Math.PI / 2 + (i * Math.PI) / 5, r = i % 2 ? 0.4 : 1;
  return [Math.cos(a) * r, Math.sin(a) * r + 0.1];
});
// Punkte auf einer Bézierkurve (Anteile an Breite und Höhe) in normierten Koordinaten, ohne den letzten
const curvePoints = ([a, b, c, d], n = 8) => Array.from({ length: n }, (_, i) => {
  const t = i / n, u = 1 - t;
  return [0, 1].map((k) => 2 * (u * u * u * a[k] + 3 * u * u * t * b[k] + 3 * u * t * t * c[k] + t * t * t * d[k]) - 1);
});
const POLYGONS = {
  callout: [[-1, -1], [1, -1], [1, 0.6], [-0.2, 0.6], [-0.6, 1], [-0.5, 0.6], [-1, 0.6]],
  package: [[-1, -1], [-0.2, -1], [-0.2, -0.64], [1, -0.64], [1, 1], [-1, 1]],
  document: [[-1, -1], [1, -1], ...curvePoints([[1, 0.9], [0.75, 0.75], [0.5, 1.05], [0, 0.9]]), [-1, 0.8]],
  cloud: CLOUD_CURVES.flatMap((c) => curvePoints(c)),
  diamond: [[0, -1], [1, 0], [0, 1], [-1, 0]],
  triangle: [[0, -1], [1, 1], [-1, 1]],
  hexagon: [[-0.5, -1], [0.5, -1], [1, 0], [0.5, 1], [-0.5, 1], [-1, 0]],
  parallelogram: [[-0.6, -1], [1, -1], [0.6, 1], [-1, 1]],
  trapezoid: [[-0.6, -1], [0.6, -1], [1, 1], [-1, 1]],
  arrow: [[-1, -0.5], [0.2, -0.5], [0.2, -1], [1, 0], [0.2, 1], [0.2, 0.5], [-1, 0.5]],
  cross: [[-0.4, -1], [0.4, -1], [0.4, -0.4], [1, -0.4], [1, 0.4], [0.4, 0.4], [0.4, 1], [-0.4, 1], [-0.4, 0.4], [-1, 0.4], [-1, -0.4], [-0.4, -0.4]],
  star: STAR,
  manualinput: [[-1, -0.5], [1, -1], [1, 1], [-1, 1]],
  manualop: [[-1, -1], [1, -1], [0.6, 1], [-0.6, 1]],
  offpage: [[-1, -1], [1, -1], [1, 0.4], [0, 1], [-1, 0.4]],
  send: [[-1, -1], [0.7, -1], [1, 0], [0.7, 1], [-1, 1]],
  receive: [[-1, -1], [1, -1], [1, 1], [-1, 1], [-0.7, 0]],
};
POLYGONS.gatewayx = POLYGONS.gatewayplus = POLYGONS.gatewayo = POLYGONS.diamond;
Object.assign(POLYGONS, CATALOG_OUTLINES);
for (const [k, base] of Object.entries(CATALOG_OUTLINE_OF)) POLYGONS[k] = POLYGONS[base];

// Abstand k entlang des Strahls (0,0) + k·(dx,dy) bis zum ersten Schnitt mit dem Vieleck
function rayPolygon(poly, dx, dy) {
  let best = Infinity;
  for (let i = 0; i < poly.length; i++) {
    const [x1, y1] = poly[i], [x2, y2] = poly[(i + 1) % poly.length];
    const ex = x2 - x1, ey = y2 - y1;
    const den = dx * ey - dy * ex;
    if (Math.abs(den) < 1e-12) continue;
    const k = (x1 * ey - y1 * ex) / den;
    const u = (x1 * dy - y1 * dx) / den;
    if (k > 1e-9 && u >= -1e-9 && u <= 1 + 1e-9 && k < best) best = k;
  }
  return Number.isFinite(best) ? best : 1;
}

// Punkt auf dem tatsächlichen Umriss in Richtung (ax, ay) von der Mitte aus
export function outlinePoint(t, ax, ay) {
  if (!ax && !ay) return { x: t.x + t.w / 2, y: t.y + t.h / 2 };
  let k;
  if (Object.hasOwn(POLYGONS, t.shape)) k = rayPolygon(POLYGONS[t.shape], ax, ay);
  else if (ROUND_SHAPES.has(t.shape)) k = 1 / (Math.hypot(ax, ay) || 1);
  else k = 1 / (Math.max(Math.abs(ax), Math.abs(ay)) || 1);
  return { x: t.x + t.w / 2 + (ax * k * t.w) / 2, y: t.y + t.h / 2 + (ay * k * t.h) / 2 };
}

// Mitte einer Seite – auf dem tatsächlichen Umriss (bei Dreiecken z. B. auf der Schräge)
export function sideAnchor(t, side) {
  const v = SIDE_VEC[side];
  return outlinePoint(t, v[0], v[1]);
}

// Seite, in deren Richtung ein Andockpunkt zeigt (bestimmt die Austrittsrichtung bei Kurven und Winkeln)
export function anchorSide(ax, ay) {
  if (Math.abs(ax) >= Math.abs(ay)) return ax >= 0 ? 'right' : 'left';
  return ay >= 0 ? 'bottom' : 'top';
}

function endTarget(end, get) {
  if (end && end.id) {
    const t = get(end.id);
    if (t && t.type !== 'connector') return { x: fin(t.x), y: fin(t.y), w: fin(t.w), h: fin(t.h), shape: t.type === 'shape' ? t.shape : t.type === 'sticky' ? 'rect' : t.type, rot: rotOf(t) };
  }
  return null;
}

const hasAnchor = (end) => end && Number.isFinite(end.ax) && Number.isFinite(end.ay);

// Lage eines angedockten Endes: fester Punkt auf dem Umriss, feste Seitenmitte oder automatisch (zur Gegenseite)
// Seite, in deren Richtung ein Vektor zeigt
const vecSide = (dx, dy) => (Math.abs(dx) >= Math.abs(dy) ? (dx >= 0 ? 'right' : 'left') : dy >= 0 ? 'bottom' : 'top');

// Gedrehte Elemente: in der ungedrehten Lage rechnen, dann Punkt und Austrittsrichtung mitdrehen
function attach(end, t, toward) {
  if (t.rot) {
    const c = centerOfBox(t);
    const a = attachFlat(end, t, rotatePoint(toward, c, -t.rot));
    const v = rotatePoint({ x: SIDE_VEC[a.s][0], y: SIDE_VEC[a.s][1] }, { x: 0, y: 0 }, t.rot);
    return { p: rotatePoint(a.p, c, t.rot), s: vecSide(v.x, v.y), fixed: a.fixed };
  }
  return attachFlat(end, t, toward);
}

function attachFlat(end, t, toward) {
  if (hasAnchor(end)) return { p: outlinePoint(t, end.ax, end.ay), s: anchorSide(end.ax, end.ay), fixed: true };
  if (SIDE_VEC[end.side]) return { p: sideAnchor(t, end.side), s: end.side, fixed: true };
  const s = autoSide(t, toward);
  return { p: sideAnchor(t, s), s, fixed: false };
}

function centerOf(end, get) {
  const t = endTarget(end, get);
  if (t) return { x: t.x + t.w / 2, y: t.y + t.h / 2 };
  return { x: fin(end?.x), y: fin(end?.y) };
}

function freeSide(from, to) {
  const dx = to.x - from.x, dy = to.y - from.y;
  if (Math.abs(dx) > Math.abs(dy)) return dx > 0 ? 'right' : 'left';
  return dy > 0 ? 'bottom' : 'top';
}

export function waypointsOf(el) {
  return Array.isArray(el.waypoints) ? el.waypoints.filter((p) => p && Number.isFinite(p.x) && Number.isFinite(p.y)) : [];
}

export function connectorGeom(el, get) {
  const t1 = endTarget(el.from, get), t2 = endTarget(el.to, get);
  // Verbindung zu einem gelöschten Element
  if ((el.from && el.from.id && !t1) || (el.to && el.to.id && !t2)) return null;
  const wps = waypointsOf(el);
  const c1 = centerOf(el.from, get), c2 = centerOf(el.to, get);
  // Automatische Seiten richten sich nach dem nächsten Knickpunkt bzw. dem anderen Ende
  const toward1 = wps[0] || c2, toward2 = wps[wps.length - 1] || c1;
  let a1 = t1 ? attach(el.from, t1, toward1) : null;
  let a2 = t2 ? attach(el.to, t2, a1 && !wps.length ? a1.p : toward2) : null;
  if (a1 && !a1.fixed && a2 && !wps.length) a1 = attach(el.from, t1, a2.p);
  const p1 = a1 ? a1.p : c1, p2 = a2 ? a2.p : c2;
  const s1 = a1 ? a1.s : freeSide(p1, wps[0] || p2);
  const s2 = a2 ? a2.s : freeSide(p2, wps[wps.length - 1] || p1);

  let d, pts, poly, startDir, endDir;
  const routing = el.routing || 'curve';
  if (routing === 'straight') {
    pts = [p1, ...wps, p2];
    poly = pts;
    d = 'M' + pts.map((p) => `${r1(p.x)},${r1(p.y)}`).join(' L');
  } else if (routing === 'elbow') {
    pts = elbowRoute(p1, s1, wps, p2, s2);
    poly = pts;
    d = 'M' + pts.map((p) => `${r1(p.x)},${r1(p.y)}`).join(' L');
  } else {
    // Kurve durch alle Knickpunkte (Catmull-Rom), Enden treten senkrecht aus der Andockseite aus
    const keys = [p1, ...wps, p2];
    const dist = Math.hypot(p2.x - p1.x, p2.y - p1.y);
    const k = Math.max(30, (wps.length ? Math.hypot(keys[1].x - p1.x, keys[1].y - p1.y) : dist) * 0.4);
    const k2 = Math.max(30, (wps.length ? Math.hypot(p2.x - keys[keys.length - 2].x, p2.y - keys[keys.length - 2].y) : dist) * 0.4);
    const v1 = SIDE_VEC[s1], v2 = SIDE_VEC[s2];
    const segs = [];
    for (let i = 0; i < keys.length - 1; i++) {
      const a = keys[i], b = keys[i + 1];
      let cpa, cpb;
      if (i === 0) cpa = { x: a.x + v1[0] * k, y: a.y + v1[1] * k };
      else {
        const prev = keys[i - 1];
        cpa = { x: a.x + (b.x - prev.x) / 6, y: a.y + (b.y - prev.y) / 6 };
      }
      if (i === keys.length - 2) cpb = { x: b.x + v2[0] * k2, y: b.y + v2[1] * k2 };
      else {
        const next = keys[i + 2];
        cpb = { x: b.x - (next.x - a.x) / 6, y: b.y - (next.y - a.y) / 6 };
      }
      segs.push([a, cpa, cpb, b]);
    }
    d = `M${r1(p1.x)},${r1(p1.y)}` + segs.map(([, ca, cb, b]) => ` C${r1(ca.x)},${r1(ca.y)} ${r1(cb.x)},${r1(cb.y)} ${r1(b.x)},${r1(b.y)}`).join('');
    pts = [p1, ...segs.flatMap(([, ca, cb, b]) => [ca, cb, b])];
    poly = [p1];
    for (const [a, ca, cb, b] of segs) {
      for (let i = 1; i <= 16; i++) {
        const t = i / 16, mt = 1 - t;
        poly.push({
          x: mt ** 3 * a.x + 3 * mt * mt * t * ca.x + 3 * mt * t * t * cb.x + t ** 3 * b.x,
          y: mt ** 3 * a.y + 3 * mt * mt * t * ca.y + 3 * mt * t * t * cb.y + t ** 3 * b.y,
        });
      }
    }
    const first = segs[0], last = segs[segs.length - 1];
    startDir = [p1.x - first[1].x, p1.y - first[1].y];
    endDir = [p2.x - last[2].x, p2.y - last[2].y];
  }
  const n = pts.length;
  if (!startDir) startDir = [pts[0].x - pts[1].x, pts[0].y - pts[1].y];
  if (!endDir) endDir = [pts[n - 1].x - pts[n - 2].x, pts[n - 1].y - pts[n - 2].y];
  const lp = Number.isFinite(Number(el.labelPos)) ? Math.min(0.98, Math.max(0.02, Number(el.labelPos))) : 0.5;
  const mid = pointAlong(poly, lp);
  const bbox = unionRect([...pts, ...poly].map((p) => ({ x: p.x, y: p.y, w: 0, h: 0 })));
  return { p1, p2, s1, s2, d, startDir, endDir, mid, bbox, poly, keys: [p1, ...wps, p2] };
}

// Rechtwinklige Führung: verläuft durch alle Knickpunkte und tritt senkrecht aus den Andockseiten aus
function elbowRoute(p1, s1, wps, p2, s2) {
  if (!wps.length) return elbowPoints(p1, s1, p2, s2);
  const off = 24;
  const a = { x: p1.x + SIDE_VEC[s1][0] * off, y: p1.y + SIDE_VEC[s1][1] * off };
  const b = { x: p2.x + SIDE_VEC[s2][0] * off, y: p2.y + SIDE_VEC[s2][1] * off };
  const pts = [p1, a];
  let horiz = s1 === 'left' || s1 === 'right';
  const chain = [...wps, b];
  for (let i = 0; i < chain.length; i++) {
    const prev = pts[pts.length - 1], q = chain[i];
    const last = i === chain.length - 1;
    // letzter Abschnitt: so abbiegen, dass das Ende in Richtung der Zielseite verläuft
    if (last) horiz = !(s2 === 'left' || s2 === 'right');
    pts.push(horiz ? { x: q.x, y: prev.y } : { x: prev.x, y: q.y });
    pts.push(q);
    horiz = !horiz;
  }
  pts.push(p2);
  return pts.filter((p, i) => i === 0 || Math.abs(p.x - pts[i - 1].x) > 0.1 || Math.abs(p.y - pts[i - 1].y) > 0.1);
}

function elbowPoints(p1, s1, p2, s2) {
  const off = 24;
  const a = { x: p1.x + SIDE_VEC[s1][0] * off, y: p1.y + SIDE_VEC[s1][1] * off };
  const b = { x: p2.x + SIDE_VEC[s2][0] * off, y: p2.y + SIDE_VEC[s2][1] * off };
  const h1 = s1 === 'left' || s1 === 'right';
  const h2 = s2 === 'left' || s2 === 'right';
  let middle;
  if (h1 && h2) {
    const mx = (a.x + b.x) / 2;
    middle = [{ x: mx, y: a.y }, { x: mx, y: b.y }];
  } else if (!h1 && !h2) {
    const my = (a.y + b.y) / 2;
    middle = [{ x: a.x, y: my }, { x: b.x, y: my }];
  } else if (h1) middle = [{ x: b.x, y: a.y }];
  else middle = [{ x: a.x, y: b.y }];
  const pts = [p1, a, ...middle, b, p2];
  return pts.filter((p, i) => i === 0 || Math.abs(p.x - pts[i - 1].x) > 0.1 || Math.abs(p.y - pts[i - 1].y) > 0.1);
}

// Punkt bei Anteil t (0…1) der Länge eines Linienzugs
export function pointAlong(pts, t) {
  let total = 0;
  for (let i = 1; i < pts.length; i++) total += Math.hypot(pts[i].x - pts[i - 1].x, pts[i].y - pts[i - 1].y);
  let rest = total * t;
  for (let i = 1; i < pts.length; i++) {
    const seg = Math.hypot(pts[i].x - pts[i - 1].x, pts[i].y - pts[i - 1].y);
    if (rest <= seg && seg > 0) {
      const k = rest / seg;
      return { x: pts[i - 1].x + (pts[i].x - pts[i - 1].x) * k, y: pts[i - 1].y + (pts[i].y - pts[i - 1].y) * k };
    }
    rest -= seg;
  }
  return pts[pts.length - 1] || { x: 0, y: 0 };
}

// Anteil (0…1) der Länge, an dem ein Punkt am nächsten am Linienzug liegt
export function projectOnPath(pts, p) {
  let total = 0, best = Infinity, bestAt = 0;
  for (let i = 1; i < pts.length; i++) {
    const a = pts[i - 1], b = pts[i];
    const dx = b.x - a.x, dy = b.y - a.y, len2 = dx * dx + dy * dy, len = Math.sqrt(len2);
    const k = len2 ? Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / len2)) : 0;
    const dd = Math.hypot(a.x + dx * k - p.x, a.y + dy * k - p.y);
    if (dd < best) {
      best = dd;
      bestAt = total + len * k;
    }
    total += len;
  }
  return { t: total ? bestAt / total : 0.5, dist: best };
}

/* ---------------- Linienenden ---------------- */

export const ARROW_HEADS = [
  ['none', T('Ohne')], ['arrow', T('Pfeil')], ['open', T('Pfeil offen')], ['triangle', T('Dreieck hohl')], ['diamond', T('Raute')],
  ['diamondFilled', T('Raute gefüllt')], ['circle', T('Kreis')], ['bar', T('Querstrich')], ['crow', T('Krähenfuß (n)')],
];
const HEAD_KEYS = new Set(ARROW_HEADS.map(([k]) => k));

// Ältere Boards speichern true/false
export function headType(v, def) {
  if (v === true) return 'arrow';
  if (v === false) return 'none';
  if (v == null) return def;
  return HEAD_KEYS.has(v) ? v : def;
}

function arrowHead(kind, tip, dir, size, color, bg, sw) {
  const len = Math.hypot(dir[0], dir[1]) || 1;
  const ux = dir[0] / len, uy = dir[1] / len;
  const px = -uy, py = ux;
  const P = (along, side) => `${r1(tip.x - ux * along + px * side)},${r1(tip.y - uy * along + py * side)}`;
  const w = size * 0.55;
  switch (kind) {
    case 'arrow': return `<polygon points="${P(0, 0)} ${P(size, w)} ${P(size, -w)}" fill="${color}"/>`;
    case 'open': return `<polyline points="${P(size, w)} ${P(0, 0)} ${P(size, -w)}" fill="none" stroke="${color}" stroke-width="${sw}" stroke-linecap="round" stroke-linejoin="round"/>`;
    case 'triangle': return `<polygon points="${P(0, 0)} ${P(size, w)} ${P(size, -w)}" fill="${bg}" stroke="${color}" stroke-width="${sw}" stroke-linejoin="round"/>`;
    case 'diamond': case 'diamondFilled':
      return `<polygon points="${P(0, 0)} ${P(size * 0.8, w * 0.8)} ${P(size * 1.6, 0)} ${P(size * 0.8, -w * 0.8)}" fill="${kind === 'diamond' ? bg : color}" stroke="${color}" stroke-width="${sw}" stroke-linejoin="round"/>`;
    case 'circle': {
      const r = size * 0.4;
      return `<circle cx="${r1(tip.x - ux * r)}" cy="${r1(tip.y - uy * r)}" r="${r1(r)}" fill="${bg}" stroke="${color}" stroke-width="${sw}"/>`;
    }
    case 'bar': return `<polyline points="${P(size * 0.6, w)} ${P(size * 0.6, -w)}" fill="none" stroke="${color}" stroke-width="${sw}" stroke-linecap="round"/>`;
    case 'crow': return `<polyline points="${P(0, w)} ${P(size, 0)} ${P(0, -w)}" fill="none" stroke="${color}" stroke-width="${sw}" stroke-linecap="round" stroke-linejoin="round"/><polyline points="${P(size * 1.25, w)} ${P(size * 1.25, -w)}" fill="none" stroke="${color}" stroke-width="${sw}" stroke-linecap="round"/>`;
  }
  return '';
}

/* ---------------- Elemente ---------------- */

export function penPath(points) {
  if (!points || !points.length) return '';
  if (points.length === 1) return `M${points[0][0]},${points[0][1]} l0.01,0`;
  let d = `M${r1(points[0][0])},${r1(points[0][1])}`;
  for (let i = 1; i < points.length - 1; i++) {
    const mx = (points[i][0] + points[i + 1][0]) / 2, my = (points[i][1] + points[i + 1][1]) / 2;
    d += ` Q${r1(points[i][0])},${r1(points[i][1])} ${r1(mx)},${r1(my)}`;
  }
  const l = points[points.length - 1];
  return d + ` L${r1(l[0])},${r1(l[1])}`;
}

// Linie mit Stiftdruck: gefüllter Umriss, dessen Breite dem Druck folgt
export function pressurePath(points, sw) {
  if (points.length < 2) return penPath(points);
  const left = [], right = [];
  points.forEach((p, i) => {
    const a = points[Math.max(0, i - 1)], b = points[Math.min(points.length - 1, i + 1)];
    const dx = b[0] - a[0], dy = b[1] - a[1], len = Math.hypot(dx, dy) || 1;
    const r = sw * (0.2 + (p[2] ?? 0.5) * 1.1) / 2;
    left.push([p[0] - (dy / len) * r, p[1] + (dx / len) * r]);
    right.push([p[0] + (dy / len) * r, p[1] - (dx / len) * r]);
  });
  return `${penPath(left)} ${penPath(right.reverse()).replace(/^M/, 'L')} Z`;
}

/* ---------------- Diagramme aus Tabellen ---------------- */

// „1.234,5“, „1,234.5“, „12 %“, „3 €“ – Zahlen, wie sie in Tabellen stehen
export const REACT_TYPES = new Set(['sticky', 'card', 'shape', 'text', 'image', 'file', 'code', 'table', 'link', 'doc']);

// Standardfarben von Text, Linien und Stift folgen dem Untergrund (siehe inkFor in core.js); Exporte bleiben bei Schwarz auf Weiß
const inked = (env, el, color) => (env.ink ? env.ink(el, color) : color === '#f1f1f1' || color === '#e6e6e6' ? '#1a1a1a' : color);

// Liegt die Beschriftung nicht auf der eigenen Füllung, entscheidet der Untergrund
export function shapeTextColor(el, env) {
  const open = !el.fill || el.fill === 'transparent' || el.fill === 'none';
  if (labelOutside(el.shape) || open) return inked(env, el, el.textColor || '#1a1a1a');
  return el.textColor || contrastText(ownFill(el, env));
}

/* ---------------- Symbole aus Symbolsätzen ---------------- */

const ICON_GRID = 24;
const AUTO_LINE = new Set(['#1a1a1a', '#f1f1f1', '#e6e6e6']);

// Solange die Daten fehlen, zeigt der Rahmen an, wo das Symbol hinkommt. Kennt der Satz den Namen nicht, steht er im Rahmen.
function iconPlaceholder(el, x, y, w, h, color) {
  const frame = `<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="${Math.min(w, h) * 0.1}" fill="none" stroke="#868e96" stroke-width="1.5" stroke-dasharray="5 4"/>`;
  if (!iconMissing(el.shape)) return frame;
  const size = Math.max(8, Math.min(13, w / 8));
  // Eigene Pakete haben nur Nummern als Namen: Dort steht ein Hinweis
  const name = String(el.shape).startsWith('cu-') ? T('Symbol fehlt') : String(el.shape).replace(/^[a-z]{2}-/, '');
  return frame + `<text x="${r1(x + w / 2)}" y="${r1(y + h / 2 + size / 3)}" font-family="${esc(FONT)}" font-size="${size}" text-anchor="middle" fill="${color}">${esc(name.length * size * 0.55 > w ? name.slice(0, Math.floor(w / (size * 0.55))) + '…' : name)}</text><title>${esc(name)}</title>`;
}

// Die Strichstärke zählt im Raster des Symbols und wächst mit der Größe mit. Das Symbol verzerrt nicht, es sitzt mittig im Rahmen.
function iconSvg(el, env, x, y, w, h) {
  const stroke = inked(env, el, el.stroke && el.stroke !== 'none' ? el.stroke : '#1a1a1a');
  const sw = Math.max(0.5, Math.min(4, el.strokeWidth || 2));
  const hit = `<rect x="${x}" y="${y}" width="${w}" height="${h}" fill="transparent" class="hit"/>`;
  const box = shapeTextBox(el.shape, x, y, w, h);
  const color = shapeTextColor(el, env);
  const label = textSvg(box, textLayout(el, box), { color, align: el.align || 'center', valign: 'top', underline: el.underline, strike: el.strike });
  if (!iconReady(el.shape)) {
    loadFor(el.shape).catch(() => {});
    return hit + iconPlaceholder(el, x, y, w, h, color) + label;
  }
  const mode = iconMode(el.shape);
  const [vx, vy, vw, vh] = mode === 'tabler' ? [0, 0, ICON_GRID, ICON_GRID] : iconViewBox(el.shape);
  const s = Math.min(w / vw, h / vh);
  const tx = r1(x + (w - vw * s) / 2 - vx * s), ty = r1(y + (h - vh * s) / 2 - vy * s);
  const at = `transform="translate(${tx} ${ty}) scale(${Math.round(s * 10000) / 10000})" color="${stroke}"`;
  // Linien (Tabler, Elektro, Verfahrenstechnik) und Flächen (Carbon) nehmen die Linienfarbe, farbige Symbole behalten ihre Farben
  const paint = mode === 'fill' ? ` fill="${stroke}" stroke="none"` : mode === 'color' ? '' : ` fill="none" stroke="${stroke}" stroke-width="${sw}" stroke-linecap="round" stroke-linejoin="round"`;
  return `${hit}${fade(el, `<g ${at}${paint}>${iconBody(el.shape)}</g>`)}${label}`;
}

// Schrift einer Linienbeschriftung: Sie steht auf einem eigenen Feld, nicht auf dem Untergrund der Linie. Unlesbares weicht Schwarz oder Weiß.
export function labelInk(color, bg) {
  const hex = /^#(?:[0-9a-f]{3}|[0-9a-f]{6})(?:[0-9a-f]{2})?$/i, c = String(color), b = String(bg);
  if (!hex.test(c) || !hex.test(b)) return color;
  return contrastRatio(luminance(c.slice(0, 7)), luminance(b.slice(0, 7))) >= 3 ? color : inkOn(b.slice(0, 7));
}

// Exporte kennen die Farbe des Untergrunds nicht. Hier wird sie bestimmt: list steht in der Zeichenreihenfolge.
// base: Farbe des Boards, wenn es eine eigene hat
export function groundFor(el, list, base = null) {
  const cx = fin(el.x) + fin(el.w) / 2, cy = fin(el.y) + fin(el.h) / 2;
  let under = base;
  for (const s of list) {
    if (s.id === el.id) break;
    const open = !s.fill || s.fill === 'transparent' || s.fill === 'none';
    if (['sticky', 'shape', 'frame'].includes(s.type) && !open && !isIconKey(s.shape) && cx >= s.x && cx <= s.x + s.w && cy >= s.y && cy <= s.y + s.h) under = shownFill(s, under);
  }
  return under;
}

export function iconForExport(el, list, base = null) {
  if (!isIconKey(el.shape) || !AUTO_LINE.has(String(el.stroke || '#1a1a1a').toLowerCase())) return el;
  const under = groundFor(el, list, base);
  if (!under) return el;
  const c = under === base ? inkOn(under) : contrastText(under);
  return { ...el, stroke: c, textColor: el.textColor || c };
}

/** Automatische Farben in Exporten eines Boards mit eigener Hintergrundfarbe, passend zu dem, was unter dem Element liegt. Eigene Farben bleiben. */
export function exportInk(el, color, list, get, base) {
  if (!base || !AUTO_LINE.has(String(color).toLowerCase())) return color;
  const under = groundFor({ id: el.id, ...elBounds(el, get) }, list, base);
  return under === base ? inkOn(base) : contrastText(under);
}

export function cellNumber(v) {
  if (typeof v === 'number') return Number.isFinite(v) ? v : null;
  // Nur Zahlen mit Währung oder Prozent: „1e3“ oder „1,5k“ sind Text, Klammern stehen für negativ
  let raw = String(v ?? '').trim().replace(/[%€$£¥\s\u00a0]|\b(EUR|USD|CHF|GBP)\b/gi, '');
  const negative = /^\(.*\)$/.test(raw);
  if (negative) raw = raw.slice(1, -1);
  if (!/^-?[\d.,]+$/.test(raw) || !/\d/.test(raw)) return null;
  let s = raw;
  const dots = (s.match(/\./g) || []).length, commas = (s.match(/,/g) || []).length;
  if (dots && commas) s = s.lastIndexOf(',') > s.lastIndexOf('.') ? s.replace(/\./g, '').replace(',', '.') : s.replace(/,/g, '');
  else if (dots + commas > 1) s = s.replace(/[.,]/g, ''); // nur Tausendertrenner: 1.234.567
  else if (dots + commas === 1) {
    // Genau drei Stellen dahinter sind in Tabellen ein Tausendertrenner: 2.000, 1,234 – aber 0.125 nicht
    s = /^-?[1-9]\d{0,2}[.,]\d{3}$/.test(s) ? s.replace(/[.,]/, '') : s.replace(',', '.');
  }
  const n = Number(s);
  return Number.isFinite(n) ? (negative ? -n : n) : null;
}

// Angezeigte Inhalte einer Tabelle: Formeln als Ergebnis. Diagramme bekommen Zahlen, damit nichts an Tausendertrennern hängt.
const Formula = () => globalThis.TableFormula;

// Anzeige der Zellen in Spalten mit Feldtyp (public/js/table-fields.js); null, wenn die Tabelle keine solchen Spalten hat
export function cellViews(table) {
  const Fields = globalThis.TableFields, F = Formula();
  if (!Fields || !F || !Array.isArray(table.colDefs) || !table.colDefs.some(Boolean)) return null;
  const calc = F.compute(table);
  return (table.cells || []).map((row, r) => (Array.isArray(row) ? row : []).map((v, c) => Fields.view(table, calc, r, c, LOCALE)));
}

// formatted: Zellen mit Feldtyp so, wie sie auf dem Board stehen (für Exporte, die das Aussehen übernehmen), sonst der gespeicherte Text
export function shownCells(table, { numbers = false, formatted = false } = {}) {
  const F = Formula();
  const cells = table.cells || [];
  const views = formatted ? cellViews(table) : null;
  if (views) return shownCells(table).map((row, r) => (Array.isArray(row) ? row : []).map((v, c) => views[r]?.[c]?.text ?? v));
  if (!F || !cells.some((r) => Array.isArray(r) && r.some(F.isFormula))) return cells;
  const calc = F.compute(table);
  const share = (r, c) => ['percent', 'progress'].includes(globalThis.TableFields?.defAt(table, r, c)?.t);
  return cells.map((row, r) => (Array.isArray(row) ? row : []).map((v, c) => {
    if (!F.isFormula(v)) return v;
    const n = calc.value(r, c);
    // Neben „45 %“ steht ein Ergebnis von 0,9 als 90 %
    if (typeof n === 'number' && share(r, c) && !F.counts(v)) return numbers ? Number((n * 100).toPrecision(15)) : `${Number((n * 100).toPrecision(15)).toLocaleString(LOCALE, { maximumFractionDigits: 10, useGrouping: false })} %`;
    return numbers && typeof n === 'number' ? n : calc.text(r, c, LOCALE);
  }));
}

// Dasselbe, aber nur, was das Board zeigt: ohne Zellen jenseits der Tabellengröße
export function visibleCells(table, options) {
  const { rows, cols } = tableSize(table);
  return shownCells(table, options).slice(0, rows).map((r) => (Array.isArray(r) ? r.slice(0, cols) : []));
}

// Zahl für ein Diagramm: gedeutet wie in Formeln (ein Datum ist keine), „45 %“ bleibt aber 45
function chartNumber(v) {
  const F = Formula();
  return typeof v !== 'number' && F && F.numberOf(v) === null ? null : cellNumber(v);
}

/** { labels, series: [{ name, values }] } oder null. Ein fehlender Wert ist null, nicht 0. */
export function chartData(table) {
  const rows = visibleCells(table, { numbers: true }).filter((r) => r.some((c) => String(c).trim()));
  if (rows.length < 2) return null;
  const head = rows[0], body = rows.slice(1);
  const series = [];
  for (let c = 1; c < head.length; c++) {
    if (table.colDefs?.[c]?.t === 'date') continue;
    const values = body.map((r) => chartNumber(r[c]));
    if (values.some((v) => v !== null)) series.push({ name: String(head[c] || ''), values });
  }
  return series.length ? { labels: body.map((r) => String(r[0] ?? '')), series } : null;
}

// Teilexporte (Auswahl, Folien) enthalten die Tabelle eines Diagramms nicht unbedingt: Das Board kennt sie trotzdem
let lookup = () => null;
export function setElementLookup(fn) {
  lookup = fn;
}

const CHART_COLORS = ['#4262ff', '#12b886', '#f59f00', '#e64980', '#7048e8', '#1098ad', '#f03e3e', '#5c940d', '#7f5539', '#2b2d6e', '#e599f7', '#ffa8a8', '#343a40', '#862e9c'];
const MAX_SLICES = CHART_COLORS.length;
const chartColor = (i) => CHART_COLORS[i % CHART_COLORS.length];
const chartText = (x, y, text, { size = 12, anchor = 'start', color = '#495057', bold = false } = {}) => `<text x="${r1(x)}" y="${r1(y)}" font-family="${esc(FONT)}" font-size="${size}"${bold ? ' font-weight="bold"' : ''} text-anchor="${anchor}" fill="${color}">${esc(String(text))}</text>`;
// Marke einer Achse: so viele Nachkommastellen, wie der Abstand der Marken braucht
export function axisNumber(n, step) {
  const most = Math.min(20, Math.max(0, 2 - Math.floor(Math.log10(step)))); // drei Stellen genügen für krumme Abstände
  let d = 0;
  while (d < most && Math.abs(step * 10 ** d - Math.round(step * 10 ** d)) > 1e-6 * step * 10 ** d) d++;
  return (Number(n.toFixed(d)) + 0).toLocaleString(LOCALE, { maximumFractionDigits: d });
}

function niceMax(v) {
  if (v <= 0) return 1;
  const p = 10 ** Math.floor(Math.log10(v)), f = v / p;
  return (f <= 1 ? 1 : f <= 2 ? 2 : f <= 5 ? 5 : 10) * p;
}

function chartLegend(names, x, y, w) {
  let out = '', cx = x, cy = y;
  names.forEach((n, i) => {
    const tw = measure(n, 12) + 26;
    if (cx + tw > x + w && cx > x) {
      cx = x;
      cy += 18;
    }
    out += `<rect x="${r1(cx)}" y="${r1(cy - 9)}" width="11" height="11" rx="2" fill="${chartColor(i)}"/>` + chartText(cx + 15, cy, n);
    cx += tw;
  });
  return out;
}

// Stücke einer Torte: höchstens so viele wie Farben, die kleinsten fasst eines zusammen. Negatives lässt sich nicht zeigen und wird gezählt.
export function pieSlices(data) {
  const all = data.series[0].values.map((v, i) => ({ v, i, label: data.labels[i], color: chartColor(i) }));
  const list = all.filter((p) => p.v !== null && p.v >= 0), negative = all.filter((p) => p.v < 0).length;
  if (list.length <= MAX_SLICES) return { slices: list.length === all.length ? list : list.map((p, n) => ({ ...p, color: chartColor(n) })), negative };
  const big = [...list].sort((p, q) => q.v - p.v || p.i - q.i).slice(0, MAX_SLICES - 1), rest = list.filter((p) => !big.includes(p));
  return { slices: [...big.sort((p, q) => p.i - q.i).map((p, n) => ({ ...p, color: chartColor(n) })), { v: rest.reduce((t, p) => t + p.v, 0), more: rest.length, label: T`Weitere (${rest.length})`, color: '#adb5bd' }], negative };
}

function pieSvg(data, x, y, w, h) {
  const { slices, negative } = pieSlices(data);
  const sum = slices.reduce((t, p) => t + p.v, 0);
  if (!sum) return chartText(x + w / 2, y + h / 2, T('Torten brauchen positive Werte'), { size: 14, anchor: 'middle', color: '#868e96' });
  const r = Math.max(10, Math.min(w * 0.55, h) / 2 - 6);
  const cx = x + r + 6, cy = y + h / 2;
  let out = '', a = -Math.PI / 2;
  for (const { v, color } of slices) {
    const b = a + (v / sum) * Math.PI * 2;
    if (v >= sum) out += `<circle cx="${r1(cx)}" cy="${r1(cy)}" r="${r1(r)}" fill="${color}"/>`;
    else if (v > 0) out += `<path d="M${r1(cx)},${r1(cy)} L${r1(cx + r * Math.cos(a))},${r1(cy + r * Math.sin(a))} A${r1(r)},${r1(r)} 0 ${b - a > Math.PI ? 1 : 0} 1 ${r1(cx + r * Math.cos(b))},${r1(cy + r * Math.sin(b))} Z" fill="${color}" stroke="#ffffff" stroke-width="1.5"/>`;
    a = b;
  }
  const lx = cx + r + 16, room = Math.max(1, Math.floor((h + 2) / 20) - (negative ? 1 : 0));
  const named = slices.length > room ? slices.slice(0, room - 1) : slices;
  const row = (n) => y + 14 + n * 20;
  named.forEach((p, n) => {
    out += `<rect x="${r1(lx)}" y="${r1(row(n) - 10)}" width="11" height="11" rx="2" fill="${p.color}"/>` + chartText(lx + 16, row(n), `${p.label} (${Math.round((p.v / sum) * 100)} %)`);
  });
  let n = named.length;
  if (named.length < slices.length) out += chartText(lx + 16, row(n++), T`… und ${slices.slice(named.length).reduce((t, p) => t + (p.more || 1), 0)} weitere`, { color: '#868e96' });
  if (negative) out += chartText(lx + 16, row(n), T`ohne negative Werte (${negative})`, { color: '#868e96' });
  return out;
}

function axisChart(el, data, x, y, w, h) {
  const legend = data.series.length > 1 ? 24 : 0;
  const left = 46, bottom = 24, top = 8;
  const px = x + left, pw = Math.max(10, w - left - 8), py = y + top, ph = Math.max(10, h - top - bottom - legend);
  const all = data.series.flatMap((s) => s.values).filter((v) => v !== null);
  const low = Math.min(0, ...all);
  const max = niceMax(Math.max(...all, 0));
  const range = max - low || 1;
  const yOf = (v) => py + ph - ((v - low) / range) * ph;
  let out = '';
  for (let i = 0; i <= 4; i++) {
    const v = low + (range * i) / 4, ly = yOf(v);
    out += `<line x1="${r1(px)}" y1="${r1(ly)}" x2="${r1(px + pw)}" y2="${r1(ly)}" stroke="#e9ecef"/>` + chartText(px - 6, ly + 4, axisNumber(v, range / 4), { size: 11, anchor: 'end' });
  }
  const n = data.labels.length, band = pw / n;
  const step = Math.max(1, Math.ceil(n / Math.max(1, Math.floor(pw / 70))));
  data.labels.forEach((l, i) => {
    if (i % step === 0) out += chartText(px + band * (i + 0.5), py + ph + 16, String(l).slice(0, 14), { size: 11, anchor: 'middle' });
  });
  if (el.chartKind === 'line') {
    data.series.forEach((s, si) => {
      const pts = s.values.map((v, i) => (v === null ? null : [px + band * (i + 0.5), yOf(v)]));
      // Wo ein Wert fehlt, bricht die Linie ab
      const runs = [[]];
      for (const p of pts) p ? runs.at(-1).push(p) : runs.push([]);
      for (const run of runs) if (run.length > 1) out += `<polyline points="${run.map((p) => `${r1(p[0])},${r1(p[1])}`).join(' ')}" fill="none" stroke="${chartColor(si)}" stroke-width="2.5" stroke-linejoin="round"/>`;
      out += pts.filter(Boolean).map((p) => `<circle cx="${r1(p[0])}" cy="${r1(p[1])}" r="3.5" fill="${chartColor(si)}"/>`).join('');
    });
  } else {
    const barW = Math.max(1, (band * 0.72) / data.series.length);
    const zero = yOf(0);
    data.series.forEach((s, si) => {
      s.values.forEach((v, i) => {
        if (v === null) return;
        const bx = px + band * 0.14 + band * i + barW * si, by = yOf(Math.max(v, 0)), bh = Math.abs(yOf(v) - zero);
        out += `<rect x="${r1(bx)}" y="${r1(by)}" width="${r1(Math.max(1, barW - 1))}" height="${r1(Math.max(0.5, bh))}" rx="2" fill="${chartColor(si)}"/>`;
      });
    });
  }
  if (legend) out += chartLegend(data.series.map((s) => s.name), x + left, y + h - 6, pw);
  return out;
}

function chartSvg(el, get) {
  const { x = 0, y = 0, w = 0, h = 0 } = el;
  let out = `<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="8" fill="#ffffff" stroke="#e3e3e3" filter="url(#shadow-sm)"/>`;
  const table = el.sourceId ? get(el.sourceId) || lookup(el.sourceId) : null;
  const data = table && table.type === 'table' && !table.hidden ? chartData(table) : null;
  if (!data) return out + chartText(x + w / 2, y + h / 2, table && !table.hidden ? T('Keine Zahlen in der Tabelle') : T('Die Tabelle zu diesem Diagramm fehlt'), { size: 14, anchor: 'middle', color: '#868e96' });
  let top = y + 12;
  if (el.title) {
    out += chartText(x + 14, y + 26, el.title, { size: 16, bold: true, color: '#1a1a1a' });
    top = y + 38;
  }
  const area = [x + 10, top, w - 20, y + h - top - 8];
  return out + (el.chartKind === 'pie' ? pieSvg(data, ...area) : axisChart(el, data, ...area));
}

/* ---------------- Swimlanes und Status der Prüfung ---------------- */

export const LANE_LOOK = { line: '#adb5bd', ink: '#495057' };

/** Bahnen eines Frames für Darstellung und Exporte: Linien { x1, y1, x2, y2 } und Titel { text, size, x, y, w, h }, die um −90° um ihre Mitte gedreht sind */
export function laneLayout(el) {
  const list = el.type === 'frame' && el.kind !== 'topic' && Array.isArray(el.lanes) ? el.lanes : [];
  if (!list.length) return { lines: [], titles: [] };
  const { x, y, w, h } = el, lh = h / list.length, head = 44;
  return {
    lines: [{ x1: x + head, y1: y, x2: x + head, y2: y + h }, ...list.slice(1).map((_, i) => ({ x1: x, y1: y + lh * (i + 1), x2: x + w, y2: y + lh * (i + 1) }))],
    titles: list.map((l, i) => {
      const text = String(l?.title ?? '');
      return { text, size: Math.min(15, Math.max(11, lh / Math.max(8, text.length))), x: x + (head - lh) / 2, y: y + lh * i + (lh - head) / 2, w: lh, h: head };
    }).filter((t) => t.text.trim()),
  };
}

function lanesSvg(el) {
  const { lines, titles } = laneLayout(el);
  return lines.map((l) => `<line x1="${r1(l.x1)}" y1="${r1(l.y1)}" x2="${r1(l.x2)}" y2="${r1(l.y2)}" stroke="${LANE_LOOK.line}"/>`).join('') + titles.map((t) => {
    const cx = t.x + t.w / 2, cy = t.y + t.h / 2;
    return `<text transform="rotate(-90 ${r1(cx)} ${r1(cy)})" x="${r1(cx)}" y="${r1(cy + t.size / 3)}" text-anchor="middle" font-family="${esc(FONT)}" font-size="${r1(t.size)}" font-weight="bold" fill="${LANE_LOOK.ink}">${esc(t.text)}</text>`;
  }).join('');
}

const REVIEW_LOOK = {
  open: ['#fff4e6', '#a35200', () => T('In Prüfung')], approved: ['#d3f9d8', '#1f6b30', () => T('Genehmigt')], rejected: ['#ffe3e3', '#c92a2a', () => T('Abgelehnt')],
  changes: ['#d3f9d8', '#1f6b30', () => T('Mit Änderungen angenommen')],
  outdated: ['#fff4e6', '#a35200', () => T('Geändert nach Prüfung')],
};

function reviewBadgeSvg(el, env) {
  const r = env.reviews && env.reviews.get(el.id);
  const look = r && REVIEW_LOOK[r.status];
  if (!look) return '';
  const fs = el.type === 'frame' ? Math.max(14, Math.min(40, Math.min(el.w, el.h) / 50)) : 12;
  const label = look[2]();
  const tw = measure(label, fs, true) + fs * 1.4, bh = fs * 1.7;
  const bx = el.x + el.w - tw, by = el.y - bh - 4;
  return `<rect x="${r1(bx)}" y="${r1(by)}" width="${r1(tw)}" height="${r1(bh)}" rx="${r1(bh / 2)}" fill="${look[0]}"/><text x="${r1(bx + tw / 2)}" y="${r1(by + bh * 0.7)}" text-anchor="middle" font-family="${esc(FONT)}" font-size="${r1(fs)}" font-weight="bold" fill="${look[1]}">${esc(label)}</text>`;
}

const dashFor = (el) => (el.dash === 'dotted' ? `${el.strokeWidth || 2} ${(el.strokeWidth || 2) * 2}` : el.dash ? `${(el.strokeWidth || 2) * 4} ${(el.strokeWidth || 2) * 3}` : '');

export const LINKABLE = new Set(['sticky', 'shape', 'text', 'card', 'image', 'emoji', 'frame', 'code']);
export const MAX_LINK = 4096; // Grenze für neue Adressen im Link-Dialog. Der Server lässt mehr zu (lib/sanitize.js), damit ältere erhalten bleiben.

export function safeLink(url) {
  const u = String(url || '').trim();
  if (!u) return '';
  if (/^(https?:|mailto:)/i.test(u)) return u;
  if (/^[\w.-]+\.[a-z]{2,}(\/.*)?$/i.test(u)) return 'https://' + u;
  return '';
}

export const hostName = (url) => (webUrl(url) ? new URL(webUrl(url)).hostname : '');

// Name eines Verweisziels, wie er am Link-Symbol steht
export const linkName = (el) => String(el.title || el.text || el.name || el.alt || el.char || '').replace(/\s+/g, ' ').trim().slice(0, 60);

function linkBadge(el, env) {
  if (!LINKABLE.has(el.type)) return '';
  // Verweis auf ein Element dieses Boards. In Exporten gibt es nichts, wohin er springen könnte.
  const inner = el.linkTo && env.noExternal ? '' : el.linkTo;
  const href = inner ? '' : safeLink(el.link);
  if (!href && !inner) return '';
  const s = el.type === 'frame' ? 24 : Math.max(16, Math.min(28, Math.min(el.w, el.h) * 0.14));
  const cx = el.type === 'frame' ? el.x + el.w - s : el.x + el.w - s * 0.75, cy = el.type === 'frame' ? el.y - s : el.y + s * 0.75;
  const k = s / 24;
  if (inner) {
    // Gelöscht, privat oder verborgen: überall dieselbe Auskunft
    const to = env.get ? env.get(inner) : null;
    const known = to && !to.hidden;
    return `<g class="link-badge" data-target="${esc(inner)}"><title>${esc(known ? T`Springen zu: ${linkName(to) || T('Element')}` : T('Ziel nicht verfügbar'))}</title><circle cx="${cx}" cy="${cy}" r="${s / 2}" fill="${known ? '#0b7285' : '#868e96'}"/>` +
      `<g transform="translate(${cx - 12 * k * 0.6},${cy - 12 * k * 0.6}) scale(${k * 0.6})" fill="none" stroke="#fff" stroke-width="2.8" stroke-linecap="round" stroke-linejoin="round"><path d="M4 12h15M13 5l7 7-7 7"/></g></g>`;
  }
  return `<g class="link-badge" data-link="${esc(href)}"><title>${esc(href)}</title><circle cx="${cx}" cy="${cy}" r="${s / 2}" fill="#4262ff"/>` +
    `<g transform="translate(${cx - 12 * k * 0.6},${cy - 12 * k * 0.6}) scale(${k * 0.6})" fill="none" stroke="#fff" stroke-width="2.4" stroke-linecap="round"><path d="M10 13a5 5 0 0 0 7.5.5l3-3a5 5 0 0 0-7-7l-1.7 1.7"/><path d="M14 11a5 5 0 0 0-7.5-.5l-3 3a5 5 0 0 0 7 7l1.7-1.7"/></g></g>`;
}

// Knopf zum Umdrehen, nur auf dem Board. Er liegt neben dem Link-Symbol.
function flipBadge(el) {
  const s = Math.max(18, Math.min(30, Math.min(el.w, el.h) * 0.15)), k = (s / 24) * 0.62;
  const cx = el.x + el.w - s * 0.75 - (el.link || el.linkTo ? s * 1.15 : 0), cy = el.y + s * 0.75;
  return `<g class="flip-btn" data-flip="${esc(el.id)}"><title>${esc(el.flipped ? T('Rückseite – umdrehen') : T('Vorderseite – umdrehen'))}</title><circle cx="${r1(cx)}" cy="${r1(cy)}" r="${r1(s / 2)}" fill="${el.flipped ? '#5f3dc4' : '#495057'}"/>` +
    `<g transform="translate(${r1(cx - 12 * k)},${r1(cy - 12 * k)}) scale(${r1(k * 100) / 100})" fill="none" stroke="#fff" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"><path d="M4 9h13l-4-4M20 15H7l4 4"/></g></g>`;
}

/* ---------------- Zustimmungsskala ---------------- */

// Stimmen liegen nicht am Element, sondern in der Sitzung des Boards: { Kennung: { n, mine } } oder nach dem Schließen { closed, counts, n }
let scaleStates = {};
export const setScales = (v) => void (scaleStates = v && typeof v === 'object' ? v : {});
export const scaleState = (id) => own(scaleStates, id) || null;

/** Offene Skala: Hier zeigt der Browser anderen weder Zeiger noch Auswahl, sonst ließe sich die Stimme ablesen */
export const isOpenScale = (el) => el?.type === 'scale' && !el.hidden && !scaleState(el.id)?.closed;

export const scaleSteps = (el) => Array.from({ length: el.max - el.min + 1 }, (_, i) => el.min + i);

export function scaleAverage(s) {
  if (!s?.closed || !s.n) return null;
  return s.counts.reduce((sum, c, i) => sum + c * (s.min + i), 0) / s.n;
}

/** Satz zum Stand einer Skala, auch für Bildschirmleser */
export function scaleNote(s) {
  if (!s?.n) return T('Noch keine Stimmen');
  if (!s.closed) return T`Abgestimmt: ${s.n}`;
  return T`Ergebnis: Ø ${scaleAverage(s).toLocaleString(LOCALE, { maximumFractionDigits: 1 })} · Stimmen: ${s.n}`;
}

// env.votes: Stand mitzeichnen. env.me: Auf dem eigenen Board ist auch die eigene Stimme zu sehen, in Dateien und Vorschaubildern nie.
function scaleSvg(el, env) {
  const { x = 0, y = 0, w = 0, h = 0 } = el, s = env.noVotes ? null : scaleState(el.id), color = el.color || '#4262ff';
  const steps = scaleSteps(el), pad = Math.min(16, w * 0.05), fs = Math.max(8, Math.min(15, h * 0.085));
  const gap = Math.min(6, w * 0.012), cw = Math.max(1, (w - pad * 2 - gap * (steps.length - 1)) / steps.length), ch = Math.max(8, h * 0.3);
  const cy = y + h - pad - fs * 2.9 - ch;
  const box = { x: x + pad, y: y + pad * 0.7, w: Math.max(1, w - pad * 2), h: Math.max(1, cy - y - pad * 1.1) };
  const line = (tx, ty, text, anchor, fill = '#495057') => (text ? `<text x="${r1(tx)}" y="${r1(ty)}" font-family="${esc(FONT)}" font-size="${r1(fs)}" text-anchor="${anchor}" fill="${fill}">${esc(text)}</text>` : '');
  const half = (t) => shorten(String(t || ''), (v) => measure(v, fs) <= w / 2 - pad * 1.5);
  const top = s?.closed ? Math.max(1, ...s.counts) : 1;
  const cells = steps.map((v, i) => {
    const cx = x + pad + i * (cw + gap), mine = !!env.me && !s?.closed && s?.mine === v, n = s?.closed ? s.counts[i] || 0 : 0, bar = (ch * n) / top;
    const size = Math.min(ch * (s?.closed ? 0.36 : 0.5), cw * 0.6);
    return `<g class="scale-cell"${s?.closed ? '' : ` data-scale="${esc(el.id)}" data-value="${v}"`}><rect x="${r1(cx)}" y="${r1(cy)}" width="${r1(cw)}" height="${r1(ch)}" rx="6" fill="${mine ? color : '#f1f3f5'}" stroke="${mine ? color : '#ced4da'}"/>` +
      (bar ? `<rect x="${r1(cx)}" y="${r1(cy + ch - bar)}" width="${r1(cw)}" height="${r1(bar)}" rx="6" fill="${color}" fill-opacity="0.3"/>` : '') +
      `<text x="${r1(cx + cw / 2)}" y="${r1(cy + ch * (s?.closed ? 0.42 : 0.5) + size * (s?.closed ? 0 : 0.36))}" font-family="${esc(FONT)}" font-size="${r1(size)}" font-weight="bold" text-anchor="middle" fill="${mine ? contrastText(color) : '#1a1a1a'}">${v}</text>` +
      (s?.closed ? `<text x="${r1(cx + cw / 2)}" y="${r1(cy + ch * 0.85)}" font-family="${esc(FONT)}" font-size="${r1(size * 0.8)}" text-anchor="middle" fill="#343a40">${n}×</text>` : '') + '</g>';
  }).join('');
  return `<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="10" fill="#ffffff" stroke="#e3e3e3" filter="url(#shadow-sm)"/><rect x="${x}" y="${y}" width="${w}" height="${Math.min(5, h)}" rx="2.5" fill="${color}"/>` +
    textSvg(box, textLayout({ type: 'sticky', text: el.title || T('Zustimmungsskala'), fontSize: 'auto', bold: true }, box), { color: '#1a1a1a' }) + cells +
    line(x + pad, cy + ch + fs * 1.3, half(el.low), 'start') + line(x + w - pad, cy + ch + fs * 1.3, half(el.high), 'end') +
    (env.noVotes ? '' : line(x + w / 2, y + h - pad * 0.7, scaleNote(s), 'middle', '#5b6270'));
}

export function renderElement(el, env = {}) {
  el = drawable(safeEl(el));
  return rotated(el, renderPlain(el, env));
}

/** Markup um die Mitte des Elements drehen (Board, Vorschau und Export gleichermaßen) */
export function rotated(el, markup) {
  const r = rotOf(el);
  if (!r || !markup) return markup;
  const c = centerOfBox(el);
  return `<g transform="rotate(${r} ${r1(c.x)} ${r1(c.y)})">${markup}</g>`;
}

function renderPlain(el, env) {
  // Privater Modus: fremde private Elemente kommen ohne Inhalt vom Server (hidden); eigene werden in
  // Vorschaubildern und Exporten ebenfalls verdeckt
  if (el.hidden || (el.priv && env.redactPrivate)) return hiddenMarkup(el);
  const own = el.priv ? privateBadge(el) : '';
  const body = renderBody(el, env);
  // Notizen, Formen und Stift blenden in renderBody nur ihre Zeichnung aus: Die Schrift bleibt lesbar, Marken und Reaktionen auch
  return (['text', 'image', 'emoji'].includes(el.type) ? fade(el, body) : body) + reviewBadgeSvg(el, env) + (el.link || el.linkTo ? linkBadge(el, env) : '') + (env.flip && isFlipCard(el) ? flipBadge(el) : '') + own + (el.type === 'sticky' || el.type === 'shape' ? stickyTags(el) : '') + reactionsMarkup(el, env);
}

// Schlagwörter auf Notizen und Formen: kleine Etiketten oben links (zu lange werden gekürzt)
function stickyTags(el) {
  const tags = cardTags(el);
  if (!tags.length) return '';
  const fs = Math.max(9, Math.min(13, el.w * 0.06));
  let tx = el.x + 6, out = '';
  for (let t of tags) {
    const room = el.x + el.w - 4 - tx - fs;
    t = shorten(t, (v) => measure(v, fs) <= room, 2);
    const tw = measure(t, fs) + fs;
    if (tx + tw > el.x + el.w - 4) break;
    out += `<rect x="${tx}" y="${el.y + 5}" width="${tw}" height="${fs * 1.5}" rx="${fs * 0.4}" fill="#ffffff" fill-opacity="0.75"/><text x="${tx + fs / 2}" y="${el.y + 5 + fs * 1.1}" font-family="${esc(FONT)}" font-size="${fs}" fill="#495057">${esc(t)}</text>`;
    tx += tw + 4;
  }
  return `<g class="tags">${out}</g>`;
}

// Reaktionen: Emoji mit Anzahl unter dem Element (eigene hervorgehoben)
export const REACTIONS = ['👍', '❤️', '😂', '🎉', '👏', '🤔', '🔥', '😮', '➕', '✅'];
function reactionsMarkup(el, env) {
  const r = el.reactions;
  if (!r || typeof r !== 'object') return '';
  const me = env.me ? String(env.me) : null;
  let tx = el.x, out = '';
  const y = el.y + el.h + 6;
  for (const emoji of REACTIONS) {
    const who = r[emoji];
    if (!who || typeof who !== 'object') continue;
    const names = Object.values(who).map(String);
    if (!names.length) continue;
    const mine = me && Object.hasOwn(who, me);
    const label = `${emoji} ${names.length}`;
    const w = measure(String(names.length), 12, true) + 34;
    out += `<g class="reaction-chip" data-emoji="${esc(emoji)}"><title>${esc(names.slice(0, 20).join(', ') + (names.length > 20 ? ' …' : ''))}</title>` +
      `<rect x="${tx}" y="${y}" width="${w}" height="22" rx="11" fill="${mine ? '#e7ecff' : '#ffffff'}" stroke="${mine ? '#4262ff' : '#dee2e6'}"/>` +
      `<text x="${tx + 8}" y="${y + 15.5}" font-family="${esc(FONT)}" font-size="12" font-weight="bold" fill="#343a40">${esc(label)}</text></g>`;
    tx += w + 4;
  }
  return out ? `<g class="reactions">${out}</g>` : '';
}

// Dateianhänge: Symbol nach Dateityp
const FILE_KINDS = { pdf: [T('PDF'), '#e03131'], doc: [T('DOC'), '#1c7ed6'], docx: [T('DOC'), '#1c7ed6'], odt: [T('ODT'), '#1c7ed6'], xls: [T('XLS'), '#2f9e44'], xlsx: [T('XLS'), '#2f9e44'], ods: [T('ODS'), '#2f9e44'], csv: [T('CSV'), '#2f9e44'], ppt: [T('PPT'), '#e8590c'], pptx: [T('PPT'), '#e8590c'], odp: [T('ODP'), '#e8590c'], txt: [T('TXT'), '#495057'], md: [T('MD'), '#495057'], json: [T('JSON'), '#7048e8'],
  png: [T('BILD'), '#9c36b5'], jpg: [T('BILD'), '#9c36b5'], jpeg: [T('BILD'), '#9c36b5'], gif: [T('BILD'), '#9c36b5'], webp: [T('BILD'), '#9c36b5'],
  mp4: [T('VIDEO'), '#c2255c'], webm: [T('VIDEO'), '#c2255c'], mov: [T('VIDEO'), '#c2255c'], mp3: [T('TON'), '#0c8599'], m4a: [T('TON'), '#0c8599'], ogg: [T('TON'), '#0c8599'], wav: [T('TON'), '#0c8599'] };
// Zum Abspielen: 'video', 'audio' oder null
export const mediaKind = (name) => (/\.(mp4|webm|mov)$/i.test(name || '') ? 'video' : /\.(mp3|m4a|ogg|wav)$/i.test(name || '') ? 'audio' : null);
export function fileKind(name) {
  const ext = (/\.([a-z0-9]{1,5})$/i.exec(String(name || '')) || [])[1];
  return own(FILE_KINDS, ext && ext.toLowerCase()) || [T('DATEI'), '#868e96'];
}
export function fileSize(n) {
  n = Number(n) || 0;
  return n < 1024 ? `${n} B` : n < 1048576 ? T`${(n / 1024).toFixed(0)} KB` : T`${(n / 1048576).toFixed(1).replace('.', DEC)} MB`;
}

function hiddenMarkup(el) {
  const { x = 0, y = 0, w = 0, h = 0 } = el;
  const fill = el.fill && el.fill !== 'transparent' ? el.fill : el.color || '#dee2e6';
  const fs = Math.max(10, Math.min(28, Math.min(w, h) * 0.1));
  return `<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="6" fill="${fill}" fill-opacity="0.55" stroke="#868e96" stroke-width="1.5" stroke-dasharray="6 4"/>` +
    `<text x="${x + w / 2}" y="${y + h / 2}" font-family="${esc(FONT)}" font-size="${fs * 1.4}" text-anchor="middle">🔒</text>` +
    `<text x="${x + w / 2}" y="${y + h / 2 + fs * 1.4}" font-family="${esc(FONT)}" font-size="${fs * 0.75}" text-anchor="middle" fill="#495057">${esc(el.privName ? T('Privat · ') + el.privName : T('Privat'))}</text>`;
}

function privateBadge(el) {
  const s = Math.max(14, Math.min(24, Math.min(el.w, el.h) * 0.12));
  return `<g><title>${esc(T('Privat – nur für dich sichtbar, bis der private Modus beendet wird'))}</title><circle cx="${el.x + s * 0.2}" cy="${el.y + s * 0.2}" r="${s / 2 + 2}" fill="#212529"/><text x="${el.x + s * 0.2}" y="${el.y + s * 0.2 + s * 0.3}" font-size="${s * 0.75}" text-anchor="middle">🔒</text></g>`;
}

// Verborgener Bereich: Teilnehmende sehen eine Abdeckung, Moderierende einen Hinweis am Rand
function concealMarkup(el, env) {
  if (!el.concealed) return '';
  const { x, y, w, h } = el;
  if (env.seesConcealed && !env.redactPrivate) {
    return `<g class="conceal-badge"><title>${esc(T('Verborgen – nur Moderierende sehen den Inhalt'))}</title><rect x="${x + w - 132}" y="${y + 8}" width="124" height="24" rx="12" fill="#212529" fill-opacity="0.8"/>` +
      `<text x="${x + w - 70}" y="${y + 24}" font-family="${esc(FONT)}" font-size="12" text-anchor="middle" fill="#fff">🙈 ${esc(T('Verborgen'))}</text></g>`;
  }
  const fs = Math.max(14, Math.min(40, Math.min(w, h) / 12));
  return `<rect x="${x}" y="${y}" width="${w}" height="${h}" fill="url(#conceal-pattern)" stroke="#adb5bd" stroke-dasharray="10 6"/>` +
    `<text x="${x + w / 2}" y="${y + h / 2}" font-family="${esc(FONT)}" font-size="${fs * 1.6}" text-anchor="middle">🙈</text>` +
    `<text x="${x + w / 2}" y="${y + h / 2 + fs * 1.4}" font-family="${esc(FONT)}" font-size="${fs * 0.6}" text-anchor="middle" fill="#495057">${esc(T('Verborgen – die Moderation deckt diesen Bereich auf'))}</text>`;
}

// Status eines Frames: Etikett neben dem Titel, auch in Exporten
function stageMark(stage, x, y, ts) {
  const [label, color] = STATUS[stage], fs = ts * 0.7, w = measure(label, fs, true) + fs * 1.2;
  return [w, `<g class="frame-stage" data-stage="${stage}"><rect x="${r1(x)}" y="${r1(y)}" width="${r1(w)}" height="${r1(ts * 1.2)}" rx="${r1(ts * 0.6)}" fill="${color}"/>` +
    `<text x="${r1(x + fs * 0.6)}" y="${r1(y + ts * 0.85)}" font-family="${esc(FONT)}" font-size="${r1(fs)}" font-weight="bold" fill="#ffffff">${esc(label)}</text></g>`];
}

// Ausgeblendete Folie: durchgestrichenes Auge neben dem Titel, nur für Bearbeitende und nie in Exporten
function slideOffMark(x, y, s) {
  return `<g class="slide-off"><title>${esc(T('Folie ausgeblendet: Die Präsentation überspringt sie'))}</title><rect x="${x}" y="${y}" width="${s}" height="${s}" fill="transparent"/>` +
    `<g transform="translate(${r1(x)},${r1(y)}) scale(${r1((s / 24) * 100) / 100})" fill="none" stroke="#e8590c" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M3 3l18 18"/><path d="M10.6 5.1A10 10 0 0 1 12 5c5 0 9 4.5 10 7-0.4 1-1.2 2.3-2.4 3.5M6.2 6.3C3.9 7.7 2.5 9.9 2 12c1 2.5 5 7 10 7 1.6 0 3.1-.4 4.4-1.1"/><path d="M9.9 9.9a3 3 0 0 0 4.2 4.2"/></g></g>`;
}

// Höhe eines Code-Blocks aus der Zeilenzahl
export function codeMetrics(el) {
  const fs = fontPx(el.fontSize, 14);
  const all = String(el.text || '').split('\n').length, more = Math.max(0, all - MAX_LINES);
  const lines = Math.min(MAX_LINES, all) + (more ? 1 : 0); // Die letzte Zeile nennt, wie viele fehlen
  const gutter = el.lineNumbers === false ? 0 : String(lines).length * fs * 0.62 + 18;
  return { fs, lh: fs * LH, head: 30, pad: 12, gutter, lines, more };
}

// Zustände eines interaktiven Stickers oder null. Gleiche Grenzen in lib/sanitize.js (MAX_STATES).
export function stickerStates(el) {
  const list = Array.isArray(el?.states) ? [...new Set(el.states.filter((s) => typeof s === 'string' && s && s.length <= 16))].slice(0, 6) : [];
  return el?.type === 'emoji' && list.length > 1 ? list : null;
}

// Kleine Punkte unter dem Sticker: Er lässt sich weiterschalten, und der wievielte Zustand gilt
function stateDots(el) {
  const list = stickerStates(el), at = list.indexOf(el.char), r = Math.max(1.5, el.w * 0.035), gap = r * 3.2;
  const x0 = el.x + el.w / 2 - (gap * (list.length - 1)) / 2;
  return `<g class="state-dots">${list.map((_, i) => `<circle cx="${x0 + i * gap}" cy="${el.y + el.h + r * 2}" r="${r}" fill="${i === at ? '#4262ff' : '#adb5bd'}"/>`).join('')}</g>`;
}

// Blätter unter einem Notizstapel
const stackSheets = (el) => (el.stack === true ? [10, 5].map((d) => `<rect x="${el.x + d}" y="${el.y + d}" width="${el.w}" height="${el.h}" fill="${el.fill || '#fff9b1'}" stroke="#00000033" stroke-width="1"/>`).join('') : '');

function renderBody(el, env) {
  const get = env.get || (() => null);
  const { x = 0, y = 0, w = 0, h = 0 } = el;
  switch (el.type) {
    case 'sticky': {
      const pad = Math.max(8, Math.min(w, h) * 0.08);
      const box = { x: x + pad, y: y + pad, w: w - pad * 2, h: h - pad * 2 };
      const lay = textLayout(faceOf(el), box);
      const ink = contrastText(ownFill(el, env));
      const author = env.showAuthor && el.author ? `<text x="${x + w - 8}" y="${y + h - 7}" font-family="${esc(FONT)}" font-size="${Math.max(8, Math.min(w, h) * 0.055)}" fill="${ink}" fill-opacity="0.55" text-anchor="end">${esc(el.author)}</text>` : '';
      const sign = Math.max(8, Math.min(20, pad * 0.8));
      return fade(el, `${stackSheets(el)}<rect x="${x}" y="${y}" width="${w}" height="${h}" fill="${el.fill || '#fff9b1'}" filter="url(#shadow)"/>`) +
        (env.colorSigns ? `<g class="color-sign" transform="translate(${r1(x + sign * 0.35)},${r1(y + h - sign * 1.35)}) scale(${r1(sign) / 20})">${colorSign(el.fill || '#fff9b1', ink)}</g>` : '') +
        textSvg(box, lay, { color: el.textColor || ink, align: el.align || 'center', valign: el.valign || 'middle', underline: el.underline, strike: el.strike }) + author;
    }
    case 'shape': {
      const fill = el.fill || 'transparent';
      // Ohne Füllung liegt die Linie direkt auf dem Board und muss zu dessen Farbe passen
      const stroke = fill === 'transparent' || fill === 'none' ? inked(env, el, el.stroke || 'none') : el.stroke || 'none';
      const sw = el.strokeWidth ?? 2;
      const dash = dashFor(el);
      const kind = el.shape || 'rect';
      if (isIconKey(kind)) return iconSvg(el, env, x, y, w, h);
      // 'none' = ohne Füllung und innen durchklickbar (z. B. Rahmen von Blöcken im Sequenzdiagramm)
      const fillAttr = fill === 'transparent' ? 'rgba(255,255,255,0.001)' : fill;
      const color = shapeTextColor(el, env);
      const outline = `fill="${fillAttr}" stroke="${stroke}" stroke-width="${sw}"${dash ? ` stroke-dasharray="${dash}"` : ''} stroke-linejoin="round"/>`;
      if (sectionedText(kind)) return umlClassSvg(el, x, y, w, h, outline, stroke, sw, color);
      const geo = shapeGeom(kind, x, y, w, h, false, el.radius);
      const deco = shapeDecor(kind, x, y, w, h, { fill: fillAttr, stroke, sw, dash, ink: inked(env, el, el.stroke || '#1a1a1a') });
      // Symbole mit Beschriftung darunter: auch neben dem Symbol und auf dem Text anklickbar
      const hit = ICON_SHAPES.has(kind) || CATALOG_HIT.has(kind) ? `<rect x="${x}" y="${y}" width="${w}" height="${h}" fill="transparent" class="hit"/>` : '';
      const box = shapeTextBox(kind, x, y, w, h);
      const lay = textLayout(el, box);
      const label = textSvg(box, lay, { color, align: el.align || 'center', valign: LABEL_BELOW.has(kind) ? 'top' : el.valign || 'middle', underline: el.underline, strike: el.strike });
      return hit + fade(el, deco.before + `${geo} ${outline}` + deco.after) +
        (label && CATALOG_VERTICAL.has(kind) ? `<g transform="rotate(-90 ${r1(box.x + box.w / 2)} ${r1(box.y + box.h / 2)})">${label}</g>` : label);
    }
    case 'text': {
      const pad = 4;
      const box = { x: x + pad, y: y + pad, w: w - pad * 2, h: h - pad * 2 };
      const lay = textLayout(el, box);
      const bg = el.fill && el.fill !== 'transparent' ? `<rect x="${x}" y="${y}" width="${w}" height="${h}" fill="${el.fill}" rx="4"/>` : `<rect x="${x}" y="${y}" width="${w}" height="${h}" fill="transparent" class="hit"/>`;
      const ph = !el.text && env.placeholders ? `<text x="${x + pad}" y="${y + pad + lay.size}" font-family="${esc(FONT)}" font-size="${lay.size}" fill="#999">Text</text>` : '';
      return bg + textSvg(box, lay, { color: inked(env, el, el.color || '#1a1a1a'), align: el.align || 'left', valign: 'top', underline: el.underline, strike: el.strike }) + ph;
    }
    case 'frame': {
      // Themengruppe (Retro): abgerundete, getönte Fläche mit Titel innen
      if (el.kind === 'topic') {
        const ts = Math.max(14, Math.min(30, w / 18));
        const fill = el.fill && el.fill !== '#ffffff' ? el.fill : '#eef2ff';
        return `<rect class="frame-body" x="${x}" y="${y}" width="${w}" height="${h}" rx="16" fill="${fill}" fill-opacity="0.7" stroke="#748ffc" stroke-width="2" stroke-dasharray="8 5"/>` +
          `<rect class="frame-title" x="${x}" y="${y}" width="${w}" height="${ts * 2}" fill="transparent"/>` +
          `<text class="frame-title-text" x="${x + 14}" y="${y + ts * 1.4}" font-family="${esc(FONT)}" font-size="${ts}" font-weight="bold" fill="#364fc7">🗂 ${esc(el.title || T('Thema'))}</text>` + concealMarkup(el, env);
      }
      const ts = Math.max(14, Math.min(48, Math.min(w, h) / 45));
      const title = el.title || T('Frame');
      const tw = measure(title, ts, true) + 8;
      const [sw, stage] = statusOf(el.stage) ? stageMark(el.stage, x + tw + ts * 0.3, y - ts * 1.45, ts) : [0, ''];
      return `<rect class="frame-body" x="${x}" y="${y}" width="${w}" height="${h}" fill="${el.fill || '#ffffff'}" stroke="${el.stroke || '#d6d6d6'}" stroke-width="1"/>` +
        `<rect class="frame-title" x="${x}" y="${y - ts * 1.6}" width="${tw}" height="${ts * 1.5}" fill="transparent"/>` +
        `<text class="frame-title-text" x="${x + 2}" y="${y - ts * 0.5}" font-family="${esc(FONT)}" font-size="${ts}" font-weight="bold" fill="${env.frameTitle ? env.frameTitle(el, x + 2, y - ts * 0.5) : '#6b6b6b'}">${esc(title)}</text>` + stage + (el.slideOff && env.slideMarks ? slideOffMark(x + tw + ts * 0.3 + (sw && sw + ts * 0.3), y - ts * 1.45, ts * 1.2) : '') + (Array.isArray(el.lanes) && el.lanes.length ? lanesSvg(el) : '') + concealMarkup(el, env);
    }
    case 'connector': {
      const g = connectorGeom(el, get);
      if (!g) return '';
      const color = inked(env, el, el.stroke || '#1a1a1a');
      const sw = el.strokeWidth || 2;
      const dash = dashFor(el);
      const ah = 7 + sw * 2.2;
      const bg = (typeof env.labelBg === 'function' ? env.labelBg(el) : env.labelBg) || '#ffffff';
      let out = `<path class="hit" d="${g.d}" fill="none" stroke="transparent" stroke-width="${Math.max(14, sw + 10)}"/>`;
      const jumps = env.jumps?.(el.id);
      out += `<path d="${jumps?.length ? jumpPath(g.poly, jumps) : g.d}" fill="none" stroke="${color}" stroke-width="${sw}"${dash ? ` stroke-dasharray="${dash}"` : ''} stroke-linecap="round" stroke-linejoin="round"/>`;
      out += arrowHead(headType(el.arrowEnd, 'arrow'), g.p2, g.endDir, ah, color, bg, sw);
      out += arrowHead(headType(el.arrowStart, 'none'), g.p1, g.startDir, ah, color, bg, sw);
      if (el.label) {
        const fs = fontPx(el.fontSize, 14);
        const lines = String(el.label).split('\n');
        const lw = Math.max(...lines.map((l) => measure(l, fs))) + 12;
        const lh = lines.length * fs * LH + 6;
        out += `<g class="conn-label"><rect x="${r1(g.mid.x - lw / 2)}" y="${r1(g.mid.y - lh / 2)}" width="${r1(lw)}" height="${r1(lh)}" rx="4" fill="${bg}"/>`;
        out += textSvg({ x: g.mid.x - lw / 2, y: g.mid.y - lh / 2, w: lw, h: lh }, { size: fs, lines, bold: false, italic: false }, { color: labelInk(color, bg) }) + '</g>';
      }
      return out;
    }
    case 'chart':
      return chartSvg(el, get);
    case 'scale':
      return scaleSvg(el, env);
    case 'pen': {
      const d = penPath(el.points);
      if (el.points.some((p) => p.length > 2)) {
        return `<g transform="translate(${r1(x)},${r1(y)})"><path class="hit" d="${d}" fill="none" stroke="transparent" stroke-width="${Math.max(12, (el.strokeWidth || 3) + 8)}" stroke-linecap="round"/><path d="${pressurePath(el.points, el.strokeWidth || 3)}" fill="${el.stroke || '#1a1a1a'}"${el.opacity && el.opacity < 1 ? ` opacity="${el.opacity}"` : ''}/></g>`;
      }
      return `<g transform="translate(${r1(x)},${r1(y)})"><path class="hit" d="${d}" fill="none" stroke="transparent" stroke-width="${Math.max(12, (el.strokeWidth || 3) + 8)}" stroke-linecap="round"/>` +
        `<path d="${d}" fill="none" stroke="${inked(env, el, el.stroke || '#1a1a1a')}" stroke-width="${el.strokeWidth || 3}" stroke-linecap="round" stroke-linejoin="round"${el.opacity && el.opacity < 1 ? ` stroke-opacity="${el.opacity}"` : ''}/></g>`;
    }
    case 'file': {
      const [label, color] = fileKind(el.name);
      const head = 44;
      let out = `${el.alt ? `<title>${esc(el.alt)}</title>` : ''}<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="8" fill="#ffffff" stroke="#dee2e6" filter="url(#shadow-sm)"/>`;
      // Vorschau (erste Seite) – nur im Board, nicht in Exporten (dort lädt der Browser keine Adressen nach)
      const pv = el.preview && el.fileId && env.boardId && !env.noExternal;
      if (pv) {
        out += `<image href="/api/boards/${encodeURIComponent(env.boardId)}/files/${encodeURIComponent(el.fileId)}/preview" x="${x + 6}" y="${y + 6}" width="${Math.max(0, w - 12)}" height="${Math.max(0, h - head - 12)}" preserveAspectRatio="xMidYMin meet"/>`;
      } else if (mediaKind(el.name)) {
        // Abgespielt wird erst im Betrachter, das Board lädt von der Aufnahme nichts
        const r = Math.max(4, Math.min(w, h - head) * 0.24), cx = x + w / 2, cy = y + (h - head) / 2;
        out += `<circle cx="${cx}" cy="${cy}" r="${r}" fill="${color}"/><path d="M${cx - r * 0.3},${cy - r * 0.45} L${cx + r * 0.5},${cy} L${cx - r * 0.3},${cy + r * 0.45} Z" fill="#fff"/>`;
      } else {
        const s = Math.min(w, h - head) * 0.45;
        const cx = x + w / 2, cy = y + (h - head) / 2;
        out += `<path d="M${cx - s * 0.38},${cy - s / 2} h${s * 0.52} l${s * 0.24},${s * 0.24} v${s * 0.76} h${-s * 0.76} Z" fill="#f8f9fa" stroke="${color}" stroke-width="2"/>`;
        out += `<rect x="${cx - s * 0.46}" y="${cy + s * 0.05}" width="${s * 0.92}" height="${s * 0.3}" rx="3" fill="${color}"/><text x="${cx}" y="${cy + s * 0.27}" font-family="${esc(FONT)}" font-size="${s * 0.2}" font-weight="bold" text-anchor="middle" fill="#fff">${label}</text>`;
      }
      const nl = wrap(el.name || T('Datei'), w - 20, 13, true, false, false, null, '', 1);
      out += `<line x1="${x}" y1="${y + h - head}" x2="${x + w}" y2="${y + h - head}" stroke="#f1f3f5"/>`;
      out += `<text x="${x + 10}" y="${y + h - head + 18}" font-family="${esc(FONT)}" font-size="13" font-weight="bold" fill="#1a1a1a">${esc(nl[0] || '')}</text>`;
      out += `<text x="${x + 10}" y="${y + h - head + 35}" font-family="${esc(FONT)}" font-size="11" fill="#868e96">${esc(label + ' · ' + fileSize(el.size) + (el.fileId ? '' : T(' · nicht verfügbar')))}</text>`;
      return out;
    }
    case 'image': {
      // Bildbeschreibung: <title> als erstes Kind benennt die Gruppe (Tooltip, Bildschirmleser, SVG-Export), aria-label das Bild selbst
      const title = el.alt ? `<title>${esc(el.alt)}</title>` : '';
      const named = el.alt ? ` role="img" aria-label="${esc(el.alt)}"` : '';
      if (!el.src) return `${title}<rect x="${x}" y="${y}" width="${w}" height="${h}" fill="#eee" stroke="#ccc"/>`;
      const f = imageFrame(el);
      const shown = (inner) => title + (f ? framed(el, f, inner) : inner);
      if (el.crop) {
        const c = el.crop;
        return shown(`<rect x="${x}" y="${y}" width="${w}" height="${h}" fill="#fff"/><svg x="${x}" y="${y}" width="${w}" height="${h}" viewBox="${c.x} ${c.y} ${c.w} ${c.h}" preserveAspectRatio="none"><image href="${esc(el.src)}" x="0" y="0" width="1" height="1" preserveAspectRatio="none"${named}/></svg>`);
      }
      return shown(`<rect x="${x}" y="${y}" width="${w}" height="${h}" fill="#fff"/><image href="${esc(el.src)}" x="${x}" y="${y}" width="${w}" height="${h}" preserveAspectRatio="xMidYMid slice"${named}/>`);
    }
    case 'synced': {
      // Inhalt nur, wenn ihn jemand ausdrücklich mitgibt (synced.js). Vorschaubilder, Einbettungen, Displays und Wiedergabe zeigen den Platzhalter.
      const s = el.syncRef && env.synced?.(el.syncRef);
      if (s?.vb) {
        const at = `x="${x}" y="${y}" width="${w}" height="${h}"`;
        if (s.url) return `<rect ${at} fill="#ffffff"/><image href="${esc(s.url)}" ${at} preserveAspectRatio="xMidYMid meet"/><rect class="synced-edge" ${at} fill="none" stroke="#4262ff" stroke-width="1.5" stroke-dasharray="6 4"/>`;
        return `<rect ${at} fill="#ffffff"/><svg ${at} viewBox="${fin(s.vb.x)} ${fin(s.vb.y)} ${fin(s.vb.w)} ${fin(s.vb.h)}" preserveAspectRatio="xMidYMid meet">${s.inner}</svg>`;
      }
      const lines = [[T('Synchronisierte Kopie'), true], [s?.big ? T('Das Original ist dafür zu groß') : T('Hier nicht verfügbar'), false]];
      const size = Math.max(8, Math.min(28, w / 16, h / 4)), cy = y + h / 2;
      return `<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="6" fill="#f1f3f5" stroke="#868e96" stroke-width="1.5" stroke-dasharray="6 4"/>` + lines.map(([t, bold], i) =>
        `<text x="${x + w / 2}" y="${r1(cy + (i ? size * 1.25 : -size * 0.25))}" text-anchor="middle" font-family="${esc(FONT)}" font-size="${r1(size)}"${bold ? ' font-weight="bold"' : ''} fill="#495057">${esc(t)}</text>`).join('');
    }
    case 'doc': {
      // Wie ein Blatt: Titel, Anfang des Textes, Fußzeile. Der ganze Text öffnet sich in einer eigenen Ansicht (board-doc.js).
      const pad = 16, inner = Math.max(10, w - pad * 2), bottom = y + h - 30, cid = `doc-${el.id}`;
      let ty = y + 30, out = `<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="6" fill="#ffffff" stroke="#dee2e6" filter="url(#shadow-sm)"/><clipPath id="${esc(cid)}"><rect x="${x}" y="${y}" width="${w}" height="${h}" rx="6"/></clipPath><g clip-path="url(#${esc(cid)})">`;
      const put = (lines, size, lead, attrs) => {
        for (const l of lines) {
          if (ty > bottom) return;
          if (l) out += `<text x="${x + pad}" y="${r1(ty)}" font-family="${esc(FONT)}" font-size="${size}" xml:space="preserve" ${attrs}>${esc(l)}</text>`;
          ty += lead;
        }
      };
      put(wrap(el.title || T('Dokument ohne Titel'), inner, 18, true).slice(0, 3), 18, 23, 'font-weight="bold" fill="#1a1a1a"');
      ty += 4;
      put(el.excerpt ? wrap(el.excerpt, inner, 13, false) : [], 13, 19, 'fill="#343a40"');
      const foot = wrap(!el.docLen ? T('Dokument · leer') : el.docLen === 1 ? T('Dokument · 1 Zeichen') : T`Dokument · ${fin(el.docLen).toLocaleString(LOCALE)} Zeichen`, inner, 11, false)[0] || '';
      return `${out}<rect x="${x}" y="${y + h - 26}" width="${w}" height="26" fill="#f8f9fa"/><line x1="${x}" y1="${y + h - 26}" x2="${x + w}" y2="${y + h - 26}" stroke="#dee2e6"/><text x="${x + pad}" y="${y + h - 9}" font-family="${esc(FONT)}" font-size="11" fill="#666c72">${esc(foot)}</text></g>`;
    }
    case 'link': {
      const pad = 12, inner = Math.max(10, w - pad * 2), foot = 24;
      const button = el.embed && env.canEmbed?.(el.url);
      const room = h - foot - 34; // Titel und Fußzeile bleiben immer sichtbar
      const pic = el.src || button ? Math.max(0, Math.min(h * 0.62, room)) : 0;
      const cid = `link-${el.id}`;
      const cut = (text, size, bold, max) => {
        const all = wrap(text, inner, size, bold, false, false, null, '', Math.max(0, max) + 1), lines = all.slice(0, Math.max(0, max));
        if (lines.length && all.length > lines.length) lines[lines.length - 1] = lines.at(-1).slice(0, -1) + '…';
        return lines;
      };
      let out = `<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="8" fill="#ffffff" stroke="#dee2e6" filter="url(#shadow-sm)"/><clipPath id="${esc(cid)}"><rect x="${x}" y="${y}" width="${w}" height="${h}" rx="8"/></clipPath><g clip-path="url(#${esc(cid)})">`;
      if (pic > 0) out += el.src ? `<image href="${esc(el.src)}" x="${x}" y="${y}" width="${w}" height="${pic}" preserveAspectRatio="xMidYMid slice"/>` : `<rect x="${x}" y="${y}" width="${w}" height="${pic}" fill="#eef1ff"/>`;
      let ty = y + pic + 22;
      const bottom = y + h - foot;
      const text = (lines, size, lead, attrs) => {
        for (const l of lines) {
          if (ty > bottom) return;
          out += `<text x="${x + pad}" y="${r1(ty)}" font-family="${esc(FONT)}" font-size="${size}" ${attrs}>${esc(l)}</text>`;
          ty += lead;
        }
      };
      text(cut(el.title || el.name || el.url || T('Link'), 15, true, pic ? 2 : 3), 15, 19, 'font-weight="bold" fill="#1a1a1a"');
      text(cut(el.description || '', 12, false, Math.floor((bottom - ty) / 16) + 1), 12, 16, 'fill="#495057"');
      // Zuerst immer der echte Host: Titel und Seitenname bestimmt die fremde Seite. Ist er zu lang, bleibt sein Ende stehen, dort steht die Domain.
      const host = hostName(el.url);
      const shown = shortenStart(host, (v) => measure(`🔗 …${v}`, 11, false) <= inner, 4);
      const site = !host ? T('Adresse fehlt') : shown !== host ? `…${shown}` : el.name && el.name !== host ? `${host} · ${el.name}` : host;
      out += `<text x="${x + pad}" y="${y + h - 9}" font-family="${esc(FONT)}" font-size="11" fill="#666c72">${esc(cut(`🔗 ${site}`, 11, false, 1)[0] || '')}</text></g>`;
      if (button) {
        const r = Math.max(14, Math.min(30, pic * 0.3)), cx = x + w / 2, cy = y + (pic || h) / 2;
        out += `<g class="embed-btn" data-embed="${esc(el.id)}"><title>${esc(T`Inhalt von ${hostName(el.url)} laden`)}</title><circle cx="${cx}" cy="${cy}" r="${r}" fill="#4262ff" stroke="#ffffff" stroke-width="2"/><path d="M${cx - r * 0.3},${cy - r * 0.45} L${cx + r * 0.5},${cy} L${cx - r * 0.3},${cy + r * 0.45} Z" fill="#ffffff"/></g>`;
      }
      return out;
    }
    case 'emoji': {
      return `<rect x="${x}" y="${y}" width="${w}" height="${h}" fill="transparent" class="hit"/><text x="${x + w / 2}" y="${y + h * 0.86}" font-size="${h * 0.9}" text-anchor="middle">${esc(el.char || '⭐')}</text>${stickerStates(el) ? stateDots(el) : ''}`;
    }
    case 'code': {
      const th = THEMES[el.theme === 'light' ? 'light' : 'dark'];
      const m = codeMetrics(el);
      const cid = 'cc-' + String(el.id).replace(/[^\w-]/g, '');
      let out = `<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="8" fill="${th.bg}" filter="url(#shadow-sm)"/>`;
      out += `<path d="M${x + 8},${y} H${x + w - 8} Q${x + w},${y} ${x + w},${y + 8} V${y + m.head} H${x} V${y + 8} Q${x},${y} ${x + 8},${y} Z" fill="${th.head}"/>`;
      ['#ff5f57', '#febc2e', '#28c840'].forEach((c, i) => (out += `<circle cx="${x + 16 + i * 16}" cy="${y + m.head / 2}" r="5" fill="${c}"/>`));
      const label = String(el.title || own(LANG_LABEL, el.lang) || '');
      if (label) out += `<text x="${x + w - 12}" y="${y + m.head / 2 + 4}" font-family="${esc(FONT)}" font-size="12" text-anchor="end" fill="${th.gutter}">${esc(label)}</text>`;
      out += `<clipPath id="${cid}"><rect x="${x}" y="${y + m.head}" width="${Math.max(0, w - 10)}" height="${Math.max(0, h - m.head)}"/></clipPath><g clip-path="url(#${cid})">`;
      const by = y + m.head + m.pad;
      const base = m.fs * ((LH - 1) / 2 + 0.8);
      const rows = tokenize(el.text, el.lang || 'plain');
      let txt = '', nums = '';
      rows.forEach((toks, i) => {
        const ly = r1(by + i * m.lh + base);
        if (m.gutter) nums += `<tspan x="${r1(x + m.gutter - 8)}" y="${ly}">${i + 1}</tspan>`;
        if (!toks.length) return;
        txt += `<tspan x="${r1(x + m.gutter + m.pad)}" y="${ly}">` + toks.map((t) => `<tspan fill="${th[t.k] || th.text}">${esc(t.t)}</tspan>`).join('') + '</tspan>';
      });
      if (m.gutter) out += `<text font-family="${esc(MONO)}" font-size="${m.fs}" fill="${th.gutter}" text-anchor="end">${nums}</text>`;
      if (m.more) txt += `<tspan x="${r1(x + m.gutter + m.pad)}" y="${r1(by + rows.length * m.lh + base)}" fill="${th.gutter}">${esc(T`… ${m.more} weitere Zeilen`)}</tspan>`;
      if (!el.text && env.placeholders) txt = `<tspan x="${x + m.gutter + m.pad}" y="${r1(by + base)}" fill="${th.gutter}">${esc(T('Code hier einfügen …'))}</tspan>`;
      out += `<text class="code-text" font-family="${esc(MONO)}" font-size="${m.fs}" fill="${th.text}" xml:space="preserve">${txt}</text></g>`;
      return out;
    }
    case 'card': {
      const color = el.color || '#4262ff';
      // Helle Farben, etwa die einer umgewandelten Notiz, sind auf der weißen Karte nicht zu lesen
      const pale = contrastRatio(luminance(color), 1) < 2, ink = pale ? '#495057' : color;
      const pad = 14;
      // Titel, Felder und Beschreibung in der Schrift der Karte; Kennzeichen und Fußzeile bleiben in der Grundschrift
      const font = fontOf(el);
      let out = `<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="8" fill="#ffffff" stroke="#e3e3e3" filter="url(#shadow-sm)"/>`;
      out += `<path d="M${x + 8},${y} H${x + w - 8} Q${x + w},${y} ${x + w},${y + 8} V${y + 6} H${x} V${y + 8} Q${x},${y} ${x + 8},${y} Z" fill="${color}"/>`;
      let top = y + 16;
      if (el.key) {
        out += `<text x="${x + pad}" y="${top + 10}" font-family="${esc(FONT)}" font-size="11" font-weight="bold" fill="#868e96">${esc(String(el.key).slice(0, 40))}</text>`;
        top += 16;
      }
      const tags = cardTags(el);
      let footer = 28 + (tags.length ? 24 : 0);
      const tlay = { size: 15, bold: true, italic: false, font, lines: wrap(el.title || T('Neue Karte'), w - pad * 2, 15, true, false, false, null, font, 3) };
      out += textSvg({ x: x + pad, y: top, w: w - pad * 2, h: 60 }, tlay, { align: 'left', valign: 'top', color: '#1a1a1a' });
      const ty = top + tlay.lines.length * 15 * LH + 6;
      // Eigene Felder über den Schlagwörtern, so viele wie hineinpassen. Sie gehen der Beschreibung vor.
      const shown = cardValues(el).filter((v) => v.field.show).slice(0, Math.max(0, Math.floor((y + h - footer - 8 - ty) / 16)));
      shown.forEach(({ field, text }, i) => {
        const line = wrap(`${field.name}: ${text}`, w - pad * 2, 12, false, false, false, null, font, 1)[0] || '';
        const cut = line.length < field.name.length + 2 + text.length ? line.trimEnd() + ' …' : line;
        out += `<text x="${x + pad}" y="${y + h - footer - 8 - (shown.length - 1 - i) * 16}" font-family="${esc(fontStack(font))}" font-size="12" fill="#495057">${esc(cut)}<title>${esc(`${field.name}: ${text}`)}</title></text>`;
      });
      footer += shown.length * 16;
      if (el.description) {
        const maxL = Math.max(0, Math.floor((y + h - footer - 12 - ty) / (13 * LH)));
        const dl = wrap(el.description, w - pad * 2, 13, false, false, false, null, font, maxL).slice(0, maxL);
        out += textSvg({ x: x + pad, y: ty, w: w - pad * 2, h: 200 }, { size: 13, lines: dl, font }, { align: 'left', valign: 'top', color: '#666666' });
      }
      const fy = y + h - 28;
      if (tags.length) {
        let tx = x + pad;
        for (const t of tags) {
          const tw = measure(t, 10) + 12;
          if (tx + tw > x + w - pad) break;
          out += `<rect x="${tx}" y="${fy - 23}" width="${tw}" height="16" rx="4" fill="#f1f3f5" stroke="#dee2e6"/><text x="${tx + 6}" y="${fy - 11.5}" font-family="${esc(FONT)}" font-size="10" fill="#495057">${esc(t)}</text>`;
          tx += tw + 5;
        }
      }
      // Fußzeile: links Status, Priorität, Punkte – nur so viel, wie neben Datum und Avatar (rechts) passt
      let fx = x + pad;
      const files = attachmentsOf(el).length, clip = files ? `📎 ${files}` : '', clipW = files ? measure(clip, 12) + 10 : 0;
      // Die Büroklammer ist ein Knopf und bleibt auf der Karte: Auf schmalen weicht ihr zuerst das Datum, dann die Personen von hinten
      const widthOf = (n) => (n ? 28 + (n - 1) * 16 : 0), fits = (n, more) => !files || widthOf(n) + more + clipW <= w - pad * 2;
      let people = assigneesOf(el);
      const dateW = el.due ? measure('📅 00.00.', 12) + 6 : 0, dueW = fits(people.length, dateW) ? dateW : 0;
      while (people.length && !fits(people.length, dueW)) people = people.slice(0, -1);
      const peopleW = widthOf(people.length);
      const right = x + w - pad - peopleW - dueW - clipW;
      const chip = (label, bold, minW = 0) => Math.max(minW, measure(label, 11, bold) + 14);
      const pt = el.points !== undefined && el.points !== null && el.points !== '' ? String(el.points).slice(0, 5) : '';
      const prio = own(PRIORITIES, el.priority);
      const ptW = pt ? chip(pt, true, 20) + 6 : 0;
      const prW = prio ? chip(prio.icon + ' ' + prio.label, true) + 6 : 0;
      if (el.status) {
        const maxW = Math.max(0, right - fx - ptW - prW - 6);
        const label = shorten(String(el.status), (v) => chip(v, true) <= maxW);
        if (chip(label, true) <= maxW) {
          const sw = chip(label, true);
          out += `<rect x="${fx}" y="${fy}" width="${sw}" height="18" rx="9" fill="${color}" fill-opacity="0.15"/><text x="${fx + 7}" y="${fy + 13}" font-family="${esc(FONT)}" font-size="11" font-weight="bold" fill="${ink}">${esc(label)}</text><title>${esc(el.status)}</title>`;
          fx += sw + 6;
        }
      }
      if (prio && fx + prW <= right) {
        const pw = prW - 6;
        out += `<rect x="${fx}" y="${fy}" width="${pw}" height="18" rx="9" fill="${prio.color}" fill-opacity="0.14"/><text x="${fx + 7}" y="${fy + 13}" font-family="${esc(FONT)}" font-size="11" font-weight="bold" fill="${prio.color}">${prio.icon} ${esc(prio.label)}</text>`;
        fx += prW;
      }
      if (pt && fx + ptW <= right + 6) {
        const pw = ptW - 6;
        out += `<rect x="${fx}" y="${fy}" width="${pw}" height="18" rx="9" fill="#495057"/><text x="${fx + pw / 2}" y="${fy + 13}" font-family="${esc(FONT)}" font-size="11" font-weight="bold" text-anchor="middle" fill="#ffffff">${esc(pt)}</text><title>${esc(T('Story Points / Schätzung'))}</title>`;
      }
      if (dueW) {
        const ds = new Date(el.due + 'T00:00').toLocaleDateString(LOCALE, { day: '2-digit', month: '2-digit' });
        const overdue = new Date(el.due + 'T23:59') < new Date() && !DONE_RE.test(String(el.status || '').trim());
        out += `<text x="${x + w - pad - (peopleW ? peopleW + 2 : 0)}" y="${fy + 13}" font-family="${esc(FONT)}" font-size="12" text-anchor="end" fill="${overdue ? '#e03131' : '#888888'}">📅 ${ds}</text>`;
      }
      // Büroklammer mit Anzahl: Ein Klick zeigt die Dateien, auch beim bloßen Ansehen
      if (files) {
        const cx = x + w - pad - peopleW - dueW - clipW;
        out += `<g class="card-files" data-files="${esc(el.id)}"><title>${esc(files === 1 ? T('1 Anhang ansehen') : T`${files} Anhänge ansehen`)}</title><rect x="${r1(cx)}" y="${fy - 3}" width="${r1(clipW)}" height="24" rx="6" fill="transparent"/>` +
          `<text x="${r1(cx + 4)}" y="${fy + 13}" font-family="${esc(FONT)}" font-size="12" fill="#495057">${clip}</text></g>`;
      }
      // Mehrere Zuständige überlappen sich, die erste Person steht links vorn
      for (let i = people.length - 1; i >= 0; i--) {
        const cx = x + w - pad - 10 - (people.length - 1 - i) * 16;
        out += `<circle cx="${cx}" cy="${fy + 9}" r="11" fill="${color}"${people.length > 1 ? ' stroke="#ffffff" stroke-width="1.5"' : ''}/><text x="${cx}" y="${fy + 13}" font-family="${esc(FONT)}" font-size="10" font-weight="bold" text-anchor="middle" fill="${pale ? '#1a1a1a' : '#fff'}">${esc(initials(people[i].name))}</text>`;
      }
      return out;
    }
    case 'table': {
      const { xs, ys, rows, cols } = tableLayout(el);
      const line = el.stroke || '#d0d0d0';
      let out = `<rect x="${x}" y="${y}" width="${w}" height="${h}" fill="${el.fill || '#ffffff'}"/>`;
      const joined = mergesOf(el);
      const areaOf = (r, c) => (joined.length ? globalThis.TableOps.rectOf(joined, r, c) : [r, c, r, c]);
      const views = cellViews(el);
      const toneOf = (r, c) => globalThis.TableFields?.COLORS[views?.[r]?.[c]?.tone];
      // Zellhintergründe
      for (let r = 0; r < rows; r++) {
        for (let c = 0; c < cols; c++) {
          const [r0, c0, rEnd, cEnd] = areaOf(r, c);
          if (r0 !== r || c0 !== c) continue; // verdeckt
          const bg = toneOf(r, c)?.[0] || cellStyle(el, r, c).bg;
          if (bg) out += `<rect x="${r1(xs[c])}" y="${r1(ys[r])}" width="${r1(xs[cEnd + 1] - xs[c])}" height="${r1(ys[rEnd + 1] - ys[r])}" fill="${bg}"/>`;
        }
      }
      if (globalThis.TableOps?.hasBorders(el)) out += tableLines(el).map((l) => `<line x1="${r1(l.x1)}" y1="${r1(l.y1)}" x2="${r1(l.x2)}" y2="${r1(l.y2)}" stroke="${l.color}"${l.dash ? ` stroke-dasharray="${dashFor({ dash: l.dash, strokeWidth: 1.5 })}"` : ''}${l.own ? ' stroke-width="1.5"' : ''}/>`).join('');
      else {
        // Linien, unterbrochen, wo sie durch einen verbundenen Bereich liefen
        const lines = (n, across, cut, draw) => {
          for (let i = 1; i < n; i++) {
            const cuts = joined.filter((m) => cut(m)[0] < i && i <= cut(m)[1]).map((m) => cut(m).slice(2)).sort((a, b) => a[0] - b[0]);
            let from = 0;
            for (const [a, b] of [...cuts, [across, across]]) {
              if (a > from) out += draw(i, from, a);
              from = Math.max(from, b + 1);
            }
          }
        };
        lines(rows, cols, (m) => [m[0], m[2], m[1], m[3]], (r, a, b) => `<line x1="${r1(xs[a])}" y1="${r1(ys[r])}" x2="${r1(xs[b])}" y2="${r1(ys[r])}" stroke="${line}"/>`);
        lines(cols, rows, (m) => [m[1], m[3], m[0], m[2]], (c, a, b) => `<line x1="${r1(xs[c])}" y1="${r1(ys[a])}" x2="${r1(xs[c])}" y2="${r1(ys[b])}" stroke="${line}"/>`);
        out += `<rect x="${x}" y="${y}" width="${w}" height="${h}" fill="none" stroke="${el.stroke || '#b9b9b9'}"/>`;
      }
      const shown = shownCells(el);
      for (let r = 0; r < rows; r++) {
        for (let c = 0; c < cols; c++) {
          const v = views?.[r]?.[c];
          const t = v ? v.text : shown[r]?.[c];
          if (!t || (env.editingCell && env.editingCell[0] === r && env.editingCell[1] === c)) continue;
          const [r0, c0, rEnd, cEnd] = areaOf(r, c);
          if (r0 !== r || c0 !== c) continue;
          const st = cellStyle(el, r, c);
          let box = { x: xs[c] + 8, y: ys[r] + 6, w: xs[cEnd + 1] - xs[c] - 16, h: ys[rEnd + 1] - ys[r] - 12 };
          if (v) {
            const typed = typedCell(el, r, c, v, st, box);
            out += typed.svg;
            box = typed.box;
            Object.assign(st, typed.st);
          }
          // Was nicht in die Zeile passt, läuft nicht über die Nachbarn: Der volle Text steht beim Bearbeiten
          const fits = Math.max(1, Math.floor(box.h / (st.size * LH)));
          const all = wrap(t, box.w, st.size, st.bold, st.italic, false, null, '', fits + 1);
          const lines = all.length > fits ? [...all.slice(0, fits - 1), String(all[fits - 1]).replace(/.{0,2}$/u, '…')] : all;
          out += textSvg(box, { size: st.size, bold: st.bold, italic: st.italic, lines },
            { align: st.align, valign: st.valign, color: st.color, underline: st.underline, strike: st.strike });
        }
      }
      return out;
    }
    case 'comment': {
      const n = (el.thread || []).length;
      const s = 1 / (env.zoom || 1);
      // Ein Label gibt dem Kommentar seine Farbe; der Name dazu steht im geöffneten Kommentar und im Panel
      const label = el.labelId && commentLabels.get(el.labelId);
      const color = el.resolved ? '#9e9e9e' : label?.color || el.color || '#4262ff';
      // Zugewiesene Kommentare (Aufgaben) tragen einen orangefarbenen Punkt
      const task = el.task && !el.resolved ? `<circle cx="36" cy="-36" r="6" fill="#f08c00" stroke="#fff" stroke-width="2"/>` : '';
      // Von mir als ungelesen gemerkt
      const unread = env.unread?.has(el.id) ? `<circle class="comment-unread" cx="0" cy="-36" r="6" fill="#e03131" stroke="#fff" stroke-width="2"/>` : '';
      return `<g transform="translate(${x},${y}) scale(${s})"${el.resolved ? ' opacity="0.6"' : ''}>` +
        `<path d="M0,0 L0,-26 Q0,-36 10,-36 L26,-36 Q36,-36 36,-26 L36,-14 Q36,-4 26,-4 L8,-4 Z" fill="${color}" stroke="#fff" stroke-width="2" filter="url(#shadow-sm)"/>` +
        `<text x="18" y="-15" font-family="${esc(FONT)}" font-size="13" font-weight="bold" fill="${label && !el.resolved ? contrastText(color) : '#fff'}" text-anchor="middle">${n || '+'}</text>${task}${unread}</g>`;
    }
  }
  return '';
}

// Alle Zuständigen einer Karte als [{ name, id? }], höchstens drei. Gegenstück in lib/sanitize.js.
export const MAX_ASSIGNEES = 3;
export function assigneesOf(el) {
  const more = (Array.isArray(el.coAssignees) ? el.coAssignees : []).filter((p) => p && p.name).map((p) => ({ name: String(p.name), ...(p.id ? { id: String(p.id) } : {}) }));
  const list = [...(el.assignee ? [{ name: String(el.assignee), ...(el.assigneeId ? { id: String(el.assigneeId) } : {}) }] : []), ...more];
  return list.filter((p, i) => list.findIndex((q) => (p.id || q.id ? p.id === q.id : p.name.toLowerCase() === q.name.toLowerCase())) === i).slice(0, MAX_ASSIGNEES);
}
export const assigneeNames = (el, sep = ', ') => assigneesOf(el).map((p) => p.name).join(sep);
// Zuständige als Felder der Karte
export const assigneeFields = ([first, ...more]) => ({ assignee: first?.name || '', assigneeId: first?.id || undefined, coAssignees: more.length ? more : undefined });

export const PRIORITIES = {
  critical: { label: T('Kritisch'), color: '#e03131', icon: '⏫' },
  high: { label: T('Hoch'), color: '#f08c00', icon: '▲' },
  medium: { label: T('Mittel'), color: '#1971c2', icon: '■' },
  low: { label: T('Niedrig'), color: '#868e96', icon: '▼' },
};

export const LANG_LABEL = {
  plain: '', js: T('JavaScript'), python: T('Python'), java: T('Java'), csharp: 'C#', go: T('Go'), php: T('PHP'), sql: T('SQL'), bash: T('Shell'),
  json: T('JSON'), yaml: T('YAML'), html: 'HTML', css: T('CSS'), dockerfile: T('Dockerfile'),
};

export function cardTags(el) {
  const t = Array.isArray(el.tags) ? el.tags : String(el.tags || '').split(',');
  return t.map((x) => String(x).trim()).filter(Boolean).slice(0, 8);
}

/** Was die Linienbrücken von einer Verbindung wissen müssen; null ohne Geometrie */
export function jumpLine(el, get) {
  const g = connectorGeom(el, get);
  return g && { id: el.id, routing: el.routing, poly: g.poly, bbox: g.bbox };
}

/* Vollständiges SVG für eine Menge von Elementen (Vorschau, Export). look: Linienbrücken und Farbzeichen wie in der eigenen Ansicht.
   board: Hintergrundfarbe des Boards. Sie füllt die Fläche, und automatische Farben richten sich nach ihr. */
export function renderSvgDocument(elements, { padding = 40, board = null, background = board || '#ffffff', width, height, bounds, redactPrivate = false, seesConcealed = true, look = {}, ids = false } = {}) {
  const map = new Map(elements.map((e) => [e.id, e]));
  const get = (id) => map.get(id);
  // Eingeklappte Mindmap-Äste fehlen wie auf dem Board
  const folded = mindFold(elements).hidden;
  // Was sich nicht zeichnen lässt, fehlt wie auf dem Board, statt die ganze Ausgabe zu verhindern. missing nennt die Kennungen.
  const missing = [];
  const attempt = (e, fn) => {
    try {
      return fn();
    } catch (err) {
      console.error('Element konnte nicht dargestellt werden:', e.id, err);
      missing.push(e.id);
      return null;
    }
  };
  const list = sortForRender(elements.filter((e) => e.type !== 'comment' && !folded.has(e.id) && attempt(e, () => !isOrphan(e, get) && !!elBounds(e, get))));
  let jumps = null;
  if (look.lineJumps) {
    const book = new JumpBook();
    const lines = list.filter((e) => e.type === 'connector' && !e.hidden && !(e.priv && redactPrivate));
    book.update(lines.map((e) => [e.id, jumpLine(e, get)]), lines.map((e) => e.id));
    jumps = (id) => book.jumps.get(id);
  }
  const b = (bounds && { x: fin(bounds.x), y: fin(bounds.y), w: fin(bounds.w), h: fin(bounds.h) }) ||
    unionRect(list.map((e) => elBounds(e, get))) || { x: 0, y: 0, w: 100, h: 100 };
  padding = fin(padding);
  const vb = { x: b.x - padding, y: b.y - padding, w: b.w + padding * 2, h: b.h + padding * 2 };
  // Rahmentitel ragen über den Frame hinaus
  if (!bounds && list.some((e) => e.type === 'frame')) {
    vb.y -= 40;
    vb.h += 40;
  }
  const onBoard = board && {
    ink: (e, color) => exportInk(e, color, list, get, board),
    labelBg: (e) => groundFor({ id: e.id, ...elBounds(e, get) }, list, board),
    frameTitle: (e, x, y) => titleInkOn(groundFor({ id: e.id, x, y, w: 0, h: 0 }, list, board)),
  };
  // Überschriften bleiben in der Datei für Bildschirmleser erkennbar
  const role = (e) => (headingLevel(e) && !e.hidden && String(e.text || '').trim() ? ` role="heading" aria-level="${headingLevel(e)}"` : '');
  const body = list.map((e) => attempt(e, () => `<g${ids ? ` data-id="${esc(e.id)}"` : ''}${role(e)}>${renderElement(iconForExport(e, list, board), { ...onBoard, get, redactPrivate, seesConcealed, jumps, colorSigns: look.colorSigns, noVotes: look.noVotes, synced: look.synced, noExternal: true, under: (x) => groundFor(x, list, board) })}</g>`) || '').join('');
  return {
    svg: `<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" viewBox="${vb.x} ${vb.y} ${vb.w} ${vb.h}" width="${width || vb.w}" height="${height || vb.h}"><defs>${defsMarkup()}</defs>` +
      (background ? `<rect x="${vb.x}" y="${vb.y}" width="${vb.w}" height="${vb.h}" fill="${esc(background)}"/>` : '') + body + '</svg>',
    viewBox: vb,
    missing,
  };
}

// Hintergrund sind nur Flächen aus Vorlagen. Boards von vor 4.15.0 kennen das Feld nicht: Dort gilt, was gesperrt ist und keinen Autor hat.
export const isBackdrop = (e) => e.backdrop ?? (!!e.locked && e.author === undefined && !e.anon);

// Frames ganz unten, dann Vorlagen-Flächen, Themengruppen, Inhalte, Kommentare. Die Kennung entscheidet bei gleichem z: Zwei Personen
// können gleichzeitig dasselbe z vergeben, und alle sollen dieselbe Reihenfolge sehen.
// Klebepunkte liegen immer auf dem, woran sie haften.
const layerRank = (e) => (e.type === 'frame' ? (e.kind === 'topic' ? 2 : 0) : e.type === 'comment' ? 5 : e.glue ? 4 : isBackdrop(e) ? 1 : 3);

// Kartenfelder und Ebenen des offenen Boards. Hier gemerkt, damit Zeichnen, Exporte und Sortieren denselben Stand haben.
let cardFields = [];
let layerPlace = new Map();
let commentLabels = new Map();
export function setBoardConfig(session) {
  setScales(session?.scales);
  cardFields = Array.isArray(session?.cardFields) ? session.cardFields : [];
  commentLabels = new Map((Array.isArray(session?.commentLabels) ? session.commentLabels : []).map((l) => [l.id, l]));
  layerPlace = new Map((Array.isArray(session?.layers) ? session.layers : []).map((l, i) => [l.id, i + 1]));
}
const placeOf = (e) => (layerPlace.size && e.layer && layerPlace.get(e.layer)) || 0;

/** Wert eines Kartenfeldes, wie er zu lesen ist */
export function fieldText(field, value) {
  if (typeof value !== 'string' || !value) return '';
  if (field.type === 'date') return /^\d{4}-\d{2}-\d{2}$/.test(value) ? new Date(value + 'T00:00').toLocaleDateString(LOCALE, { day: '2-digit', month: '2-digit', year: 'numeric' }) : value;
  if (field.type === 'number') return Number.isFinite(Number(value)) ? Number(value).toLocaleString(LOCALE, { maximumFractionDigits: 10 }) : value;
  return value;
}

/** Ausgefüllte Felder einer Karte als [{ field, text }], in der Reihenfolge des Boards */
export const cardValues = (el) => (el.type === 'card' && cardFields.length ? cardFields.map((field) => ({ field, text: fieldText(field, el[field.id]) })).filter((v) => v.text) : []);

export const renderOrder = (a, b) => layerRank(a) - layerRank(b) || placeOf(a) - placeOf(b) || (a.z || 0) - (b.z || 0) || (a.id === b.id ? 0 : a.id < b.id ? -1 : 1);

export function sortForRender(list) {
  return [...list].sort(renderOrder);
}
