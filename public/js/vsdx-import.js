// Import von Visio-Zeichnungen (.vsdx): Formen, Texte, Linien und Bilder werden bearbeitbare Board-Elemente, mehrere Seiten je ein Frame.
// Gerechnet wird im Browser der Person, die die Datei wählt; der Server prüft die Elemente danach wie alle anderen (lib/sanitize.js).
// Die Datei gilt als feindlich: feste Grenzen für Archiv, Knoten, Formen und Punkte, eigener XML-Leser ohne DTD (xml-tree.js). Makros, eingebettete
// Objekte und Verweise nach außen werden nie gelesen. Was fehlt oder vereinfacht ist, steht in notes.
//
// Visio speichert zu jeder Zelle den fertigen Wert (V) in Zoll bzw. Bogenmaß; Formel (F) und Anzeigeeinheit (U) braucht der Import nicht.
// Fehlt eine Zelle, gilt die der Form in der Schablone (Master), sonst die der Formatvorlage (StyleSheet). Ursprung ist unten links.
import { T } from './i18n.js';
import { uid } from './util.js';
import { readZip } from './zip.js';
import { SHAPES, normAngle, labelBelow } from './render.js';
import './xml-tree.js';

const { parse, children, child } = globalThis.XmlTree;

const DPI = 96;
export const LIMITS = {
  file: 50 * 1024 * 1024, zip: { maxFiles: 5000, maxTotal: 200 * 1024 * 1024, maxRatio: 300 }, part: 60 * 1024 * 1024,
  nodes: 1500000, depth: 120, shapes: 10000, rows: 500000, pages: 100, points: 2000, text: 20000, image: 6 * 1024 * 1024,
};
const MAX_WAYPOINTS = 100;
const MAX_STYLE_DEPTH = 20;
const PAGE_GAP = 120;
const MAX_AT = 1e6; // Pixel. Weiter draußen liegt nur Unsinn.

// Namen der Formen aus den mitgelieferten Schablonen (NameU ist in jeder Sprache englisch)
export const BY_NAME = new Map(Object.entries({
  rectangle: 'rect', square: 'rect', box: 'rect', process: 'rect', 'rounded rectangle': 'roundrect', 'rounded square': 'roundrect', ellipse: 'ellipse', circle: 'ellipse',
  triangle: 'triangle', 'right triangle': 'triangle', diamond: 'diamond', decision: 'diamond', hexagon: 'hexagon', parallelogram: 'parallelogram', data: 'parallelogram', trapezoid: 'trapezoid',
  can: 'cylinder', cylinder: 'cylinder', database: 'cylinder', cloud: 'cloud', star: 'star', '5-point star': 'star', cross: 'cross', 'start/end': 'pill', terminator: 'pill',
  subprocess: 'subprocess', 'predefined process': 'subprocess', document: 'document', 'multi-document': 'multidoc', 'manual input': 'manualinput', 'manual operation': 'manualop',
  display: 'display', delay: 'delay', preparation: 'preparation', 'internal storage': 'internalstorage', 'stored data': 'storeddata', 'external data': 'storeddata', 'direct data': 'directstorage',
  'off-page reference': 'offpage', 'on-page reference': 'fcconnector', card: 'punchcard', 'paper tape': 'punchtape', 'sequential data': 'seqaccess', 'loop limit': 'fcloop',
  '1-d single': 'arrow', 'simple arrow': 'arrow', 'simple double arrow': 'doublearrow', '1-d double': 'doublearrow', callout: 'callout', 'rectangular callout': 'callout', actor: 'actor', note: 'note', package: 'package', component: 'component',
  server: 'server', firewall: 'firewall', router: 'router', switch: 'switch', laptop: 'laptop', 'laptop computer': 'laptop', pc: 'desktop', 'smart phone': 'mobile', user: 'actor', users: 'users',
}));
const KNOWN = new Set(SHAPES.map(([k]) => k));
const UPRIGHT_ONLY = new Set(['triangle', 'trapezoid', 'document', 'offpage', 'manualop', 'cylinder', 'manualinput', 'fcloop']);
const PALETTE = ['#000000', '#ffffff', '#ff0000', '#00ff00', '#0000ff', '#ffff00', '#ff00ff', '#00ffff', '#800000', '#008000', '#000080', '#808000', '#800080', '#008080', '#c0c0c0', '#e6e6e6', '#cdcdcd', '#b3b3b3', '#9a9a9a', '#808080', '#666666', '#4d4d4d', '#333333', '#1a1a1a'];
// Pfeilspitzen aus der Liste von Visio; was hier fehlt, wird ein gewöhnlicher Pfeil
const HEADS = { 0: 'none', 1: 'open', 2: 'open', 3: 'open', 7: 'open', 14: 'triangle', 15: 'triangle', 16: 'triangle', 9: 'bar', 23: 'bar', 24: 'bar', 25: 'bar', 26: 'bar', 27: 'crow', 28: 'crow', 29: 'crow', 10: 'circle', 20: 'circle', 41: 'circle', 42: 'circle', 11: 'diamondFilled', 21: 'diamondFilled', 22: 'diamondFilled' };
const MIME = [['image/png', [0x89, 0x50, 0x4e, 0x47]], ['image/jpeg', [0xff, 0xd8, 0xff]], ['image/gif', [0x47, 0x49, 0x46, 0x38]]];
const STYLE_OF = (name) => (/^(Fill|Shdw)/.test(name) ? 'FillStyle' : /^(Line|Begin|End|Rounding)/.test(name) ? 'LineStyle' : 'TextStyle');

const finite = (v, or) => {
  const n = v === undefined || v === '' ? NaN : Number(v);
  return Number.isFinite(n) ? n : or;
};
const plainName = (s) => String(s || '').replace(/\.\d+$/, '').trim();

/* ---------------- Lage ---------------- */

// Matrix [a, b, c, d, e, f]: x' = a·x + c·y + e, y' = b·x + d·y + f
const mul = (m, n) => [m[0] * n[0] + m[2] * n[1], m[1] * n[0] + m[3] * n[1], m[0] * n[2] + m[2] * n[3], m[1] * n[2] + m[3] * n[3], m[0] * n[4] + m[2] * n[5] + m[4], m[1] * n[4] + m[3] * n[5] + m[5]];
const clip = (v) => Math.max(-MAX_AT, Math.min(MAX_AT, Math.round(v * 100) / 100));
const put = (m, [x, y]) => ({ x: clip(m[0] * x + m[2] * y + m[4]), y: clip(m[1] * x + m[3] * y + m[5]) });

/* ---------------- Blätter: Form, Schablonenform, Formatvorlage ---------------- */

function sheetOf(node, rels = null) {
  const s = { attrs: node.attrs, cells: new Map(), sections: new Map(), text: null, kids: null, foreign: null, rels };
  for (const k of children(node)) {
    if (k.name === 'Cell') s.cells.set(k.attrs.get('N'), k.attrs.get('V'));
    else if (k.name === 'Section') {
      const name = k.attrs.get('N'), sec = { del: k.attrs.get('Del') === '1', cells: new Map(), rows: new Map() };
      for (const r of children(k)) {
        if (r.name === 'Cell') sec.cells.set(r.attrs.get('N'), r.attrs.get('V'));
        if (r.name !== 'Row') continue;
        const row = { type: r.attrs.get('T'), del: r.attrs.get('Del') === '1', cells: new Map() };
        for (const c of children(r, 'Cell')) row.cells.set(c.attrs.get('N'), c.attrs.get('V'));
        sec.rows.set(r.attrs.get('IX') ?? r.attrs.get('N') ?? String(sec.rows.size), row);
      }
      s.sections.set(name === 'Geometry' ? 'Geometry:' + (k.attrs.get('IX') ?? 0) : name, sec);
    } else if (k.name === 'Text') s.text = k;
    else if (k.name === 'Shapes') s.kids = children(k, 'Shape');
    else if (k.name === 'ForeignData') s.foreign = k;
  }
  return s;
}

// Nur in der Schablone vorhandene Teile einer Gruppe: Ihre Kennungen gelten nicht auf der Seite
function borrowed(node, rels) {
  const s = sheetOf(node, rels);
  s.attrs = new Map([...s.attrs].filter(([k]) => k !== 'ID'));
  s.loan = rels || new Map();
  return s;
}

/* ---------------- Umrisse ---------------- */

const REL = /^Rel/;
// Punkte einer Zeile in Zoll. null: Die Zeile ist unbekannt.
function rowPoints(type, c, [px, py], w, h) {
  const rel = REL.test(type), n = (k, by = 1) => finite(c.get(k), 0) * by;
  const sx = rel ? w : 1, sy = rel ? h : 1, end = [n('X', sx), n('Y', sy)];
  const bez = (p1, p2) => [0.25, 0.5, 0.75, 1].map((t) => {
    const u = 1 - t;
    return [0, 1].map((i) => u ** 3 * [px, py][i] + 3 * u * u * t * p1[i] + 3 * u * t * t * p2[i] + t ** 3 * end[i]);
  });
  switch (type) {
    case 'LineTo': case 'RelLineTo': return { pts: [end] };
    case 'ArcTo': {
      const dx = end[0] - px, dy = end[1] - py, len = Math.hypot(dx, dy) || 1, bow = n('A') * (4 / 3);
      const off = [(dy / len) * bow, (-dx / len) * bow];
      return { curved: Math.abs(n('A')) > 1e-6, pts: Math.abs(n('A')) > 1e-6 ? bez([px + off[0], py + off[1]], [end[0] + off[0], end[1] + off[1]]) : [end] };
    }
    case 'EllipticalArcTo': case 'RelEllipticalArcTo': return { curved: true, pts: [[n('A', sx), n('B', sy)], end] };
    case 'RelCubBezTo': return { curved: true, pts: bez([n('A', sx), n('B', sy)], [n('C', sx), n('D', sy)]) };
    case 'RelQuadBezTo': {
      const q = [n('A', sx), n('B', sy)];
      return { curved: true, pts: bez([px + (2 / 3) * (q[0] - px), py + (2 / 3) * (q[1] - py)], [end[0] + (2 / 3) * (q[0] - end[0]), end[1] + (2 / 3) * (q[1] - end[1])]) };
    }
    case 'NURBSTo': case 'SplineStart': case 'SplineKnot': return { curved: true, pts: [end] };
    case 'PolylineTo': {
      const v = (String(c.get('A') || '').slice(0, 60000).match(/-?\d+(?:\.\d+)?(?:e[-+]?\d+)?/gi) || []).map(Number), pts = [];
      for (let i = 2; i + 1 < v.length; i += 2) pts.push([v[i] * (v[0] ? 1 : w), v[i + 1] * (v[1] ? 1 : h)]);
      return { pts: [...pts, end] };
    }
    default: return null;
  }
}

const same = (a, b, d) => Math.abs(a[0] - b[0]) <= d && Math.abs(a[1] - b[1]) <= d;

// Welche Form des Boards passt zum Umriss? null: keine
function kindOfOutline(parts, w, h) {
  const shown = parts.filter((p) => p.fill || p.line);
  if (shown.length !== 1 || !shown[0].closed) return null;
  const [p] = shown, d = Math.max(w, h) * 0.015, on = (v, to) => Math.abs(v - to) <= d;
  if (p.ellipse) return 'ellipse';
  let pts = p.pts.slice(0, -1);
  if (p.curved) {
    if (pts.every(([x, y]) => Math.abs(((x - w / 2) / (w / 2)) ** 2 + ((y - h / 2) / (h / 2)) ** 2 - 1) < 0.08)) return 'ellipse';
    const straight = pts.filter(([x, y]) => on(x, 0) || on(x, w) || on(y, 0) || on(y, h)).length;
    const corner = pts.some((q) => [[0, 0], [w, 0], [0, h], [w, h]].some((c) => same(q, c, d)));
    // Runde Enden so hoch wie die Form: Pille. Sonst nur, wenn der Umriss überall nah am Rand bleibt.
    const near = pts.every(([x, y]) => Math.min(x, w - x) * Math.min(y, h - y) < w * h * 0.03);
    if (!corner && near && straight >= pts.length / 2) return pts.some(([x, y]) => (on(x, 0) || on(x, w)) && on(y, h / 2)) && !pts.some(([x, y]) => on(x, 0) && y < h * 0.4 && y > d) ? 'pill' : 'roundrect';
    return null;
  }
  // Zwischenpunkte auf geraden Strecken zählen nicht
  pts = pts.filter((q, i) => {
    const a = pts[(i || pts.length) - 1], b = pts[(i + 1) % pts.length];
    return Math.abs((q[0] - a[0]) * (b[1] - a[1]) - (q[1] - a[1]) * (b[0] - a[0])) > 1e-4 * w * h && !same(q, a, 1e-6);
  });
  const has = (x, y) => pts.some((q) => same(q, [x, y], d));
  if (pts.length === 4) {
    if (has(0, 0) && has(w, 0) && has(w, h) && has(0, h)) return 'rect';
    if (has(w / 2, 0) && has(w, h / 2) && has(w / 2, h) && has(0, h / 2)) return 'diamond';
    if (has(0, 0) && has(w, h) && !has(w, 0) && !has(0, h)) return 'parallelogram';
    if (has(0, 0) && has(w, 0) && pts.filter((q) => on(q[1], h)).length === 2) return 'trapezoid';
  }
  if (pts.length === 3 && has(0, 0) && has(w, 0) && pts.some(([x, y]) => on(y, h) && x > w * 0.3 && x < w * 0.7)) return 'triangle';
  if (pts.length === 6 && has(0, h / 2) && has(w, h / 2) && pts.filter((q) => on(q[1], h)).length === 2 && pts.filter((q) => on(q[1], 0)).length === 2) return 'hexagon';
  return null;
}

/* ---------------- Datei ---------------- */

class Drawing {
  constructor(zip) {
    Object.assign(this, { zip, left: { n: LIMITS.nodes }, shapes: LIMITS.shapes, rows: LIMITS.rows, notes: new Map(), styles: new Map(), colors: [...PALETTE], fonts: new Map(), theme: null, masters: new Map(), images: new Map(), rough: new WeakSet() });
  }

  note(text, n = 1) {
    if (n) this.notes.set(text, (this.notes.get(text) || 0) + n);
  }

  async xml(path) {
    if (!path || !this.zip.names.includes(path)) return null;
    const bytes = await this.zip.read(path);
    if (bytes.length > LIMITS.part) throw new Error('Teil zu groß');
    return parse(new TextDecoder().decode(bytes), { depth: LIMITS.depth, left: this.left });
  }

  // Beziehungen eines Teils: Kennung → Pfad im Archiv. Was nach außen zeigt, fehlt darin.
  async rels(path) {
    const cut = path.lastIndexOf('/') + 1, dir = path.slice(0, cut);
    const out = new Map();
    for (const r of children(await this.xml(`${dir}_rels/${path.slice(cut)}.rels`), 'Relationship')) {
      const target = r.attrs.get('Target') || '';
      if (r.attrs.get('TargetMode') === 'External' || /^[a-z][a-z0-9+.-]*:/i.test(target)) continue;
      const parts = [];
      for (const p of (target.startsWith('/') ? target : dir + target).split('/')) {
        if (p === '..') parts.pop();
        else if (p && p !== '.') parts.push(p);
      }
      out.set(r.attrs.get('Id'), { path: parts.join('/'), type: String(r.attrs.get('Type') || '').split('/').pop() });
    }
    return out;
  }

  async open() {
    const find = (rels, type) => [...rels.values()].find((r) => r.type === type)?.path;
    const main = find(await this.rels(''), 'document') || 'visio/document.xml';
    const doc = await this.xml(main);
    if (doc?.name !== 'VisioDocument') throw new Error('keine Visio-Zeichnung');
    for (const c of children(child(doc, 'Colors'), 'ColorEntry')) {
      const i = Number(c.attrs.get('IX')), rgb = c.attrs.get('RGB');
      if (Number.isInteger(i) && i >= 0 && i < 1000 && /^#[0-9a-f]{6}$/i.test(rgb || '')) this.colors[i] = rgb.toLowerCase();
    }
    children(child(doc, 'FaceNames'), 'FaceName').forEach((f, i) => this.fonts.set(f.attrs.get('ID') ?? String(i), f.attrs.get('NameU') || f.attrs.get('Name') || ''));
    for (const s of children(child(doc, 'StyleSheets'), 'StyleSheet')) this.styles.set(s.attrs.get('ID'), sheetOf(s));
    const rels = await this.rels(main);
    const scheme = child(child(await this.xml(find(rels, 'theme')), 'themeElements'), 'clrScheme');
    if (scheme) {
      this.theme = new Map(children(scheme).map((c) => {
        const v = children(c)[0]?.attrs, hex = v?.get('lastClr') || v?.get('val');
        return [c.name, /^[0-9a-f]{6}$/i.test(hex || '') ? '#' + hex.toLowerCase() : null];
      }));
    }
    const at = find(rels, 'masters');
    if (at) {
      const list = await this.rels(at);
      for (const m of children(await this.xml(at), 'Master')) this.masters.set(m.attrs.get('ID'), { name: plainName(m.attrs.get('NameU') || m.attrs.get('Name')), path: list.get(child(m, 'Rel')?.attrs.get('id'))?.path, top: null, byId: new Map() });
    }
    const pages = find(rels, 'pages');
    if (!pages) throw new Error('keine Seiten');
    if (find(rels, 'comments')) this.note(T('Kommentare'));
    const list = await this.rels(pages);
    return children(await this.xml(pages), 'Page').map((p) => ({ node: p, path: list.get(child(p, 'Rel')?.attrs.get('id'))?.path }));
  }

  // Schablonen erst laden, wenn eine Form sie braucht
  async useMasters(nodes) {
    const todo = [...nodes];
    while (todo.length) {
      const n = todo.pop();
      for (const k of children(child(n, 'Shapes'), 'Shape')) todo.push(k);
      const m = this.masters.get(n.attrs.get('Master'));
      if (!m || m.top) continue;
      m.top = [];
      const root = await this.xml(m.path);
      if (!root) continue;
      const rels = await this.rels(m.path);
      m.top = children(child(root, 'Shapes'), 'Shape').map((s) => sheetOf(s, rels));
      const stack = [...m.top];
      while (stack.length) {
        const s = stack.pop();
        m.byId.set(s.attrs.get('ID'), s);
        for (const k of s.kids || []) stack.push(sheetOf(k, rels));
      }
    }
  }

  /* ---- Werte mit Vererbung. o: { s: Form, m: Form der Schablone } ---- */

  // Formatvorlagen bauen aufeinander auf; Kreise enden an der Grenze
  styled(o, attr, pick) {
    let id = o.s.attrs.get(attr) ?? o.m?.attrs.get(attr);
    for (let i = 0; i < MAX_STYLE_DEPTH && id !== undefined; i++) {
      const s = this.styles.get(id);
      if (!s) return undefined;
      const v = pick(s);
      if (v !== undefined) return v;
      const next = s.attrs.get(attr);
      if (next === id) return undefined;
      id = next;
    }
    return undefined;
  }

  get(o, name) {
    return o.s.cells.get(name) ?? o.m?.cells.get(name) ?? this.styled(o, STYLE_OF(name), (s) => s.cells.get(name));
  }

  num(o, name, or = 0) {
    return finite(this.get(o, name), or);
  }

  // Zelle einer Zeile, z. B. aus dem Abschnitt „Character“. Formatvorlagen haben nur die erste Zeile.
  row(o, section, ix, name) {
    const from = (s, i) => s?.sections.get(section)?.rows.get(i)?.cells.get(name);
    return from(o.s, ix) ?? from(o.m, ix) ?? this.styled(o, 'TextStyle', (s) => from(s, '0'));
  }

  color(v, o, themed) {
    if (/^#[0-9a-f]{6}$/i.test(v || '')) return v.toLowerCase();
    if (/^\d{1,3}$/.test(v || '')) return this.colors[Number(v)] || null;
    return v === 'Themed' ? themed?.(o) ?? null : null;
  }

  // Farben aus dem Design hängen von Varianten ab, die nur Visio kennt: Die Grundfarbe stimmt, die Abstufung nicht
  accent(o, name) {
    if (!this.theme) return null;
    const n = this.num(o, name, 100), k = n % 100;
    this.themed = true;
    return this.theme.get(n >= 100 && n < 200 ? 'accent1' : k === 0 ? 'dk1' : k === 1 ? 'lt1' : `accent${Math.min(6, k - 1)}`) || null;
  }

  /* ---- Text ---- */

  // { text, … } mit Schnitt, Farbe und Größe des ersten Abschnitts; was davon abweicht, steht in runs
  text(o) {
    const node = o.s.text || o.m?.text;
    if (!node || this.num(o, 'HideText') === 1) return null;
    const parts = [];
    let text = '', cp = '0', pp = '0', fresh = true;
    const say = (s) => {
      for (const [i, line] of s.replace(/\r\n?|\u2028|\u2029/g, '\n').split('\n').entries()) {
        if (i) {
          text += '\n';
          fresh = true;
        }
        if (!line) continue;
        const from = text.length;
        if (fresh && finite(this.row(o, 'Paragraph', pp, 'Bullet'), 0) > 0) text += '• ';
        fresh = false;
        text += line;
        parts.push({ s: from, e: text.length, cp });
      }
    };
    const walk = (n) => {
      for (const k of n.kids) {
        if (text.length > LIMITS.text) return;
        if (typeof k === 'string') say(k);
        else if (k.name === 'cp') cp = k.attrs.get('IX') ?? '0';
        else if (k.name === 'pp') pp = k.attrs.get('IX') ?? '0';
        else if (k.name === 'fld') walk(k); // Felder (Seitenzahl, Datum) mit ihrem letzten Wert
      }
    };
    walk(node);
    if (text.length > LIMITS.text) this.note(T('Sehr lange Texte (gekürzt)'));
    text = text.slice(0, LIMITS.text);
    const lead = text.length - text.trimStart().length, trimmed = text.trim();
    if (!trimmed) return null;
    const looks = new Map();
    const look = (ix) => {
      if (looks.has(ix)) return looks.get(ix);
      const c = (name) => this.row(o, 'Character', ix, name), style = finite(c('Style'), 0);
      const l = { b: !!(style & 1), i: !!(style & 2), u: !!(style & 4), x: c('Strikethru') === '1', c: this.color(c('Color'), o), size: finite(c('Size'), 1 / 6), font: c('Font') };
      looks.set(ix, l);
      return l;
    };
    const shown = parts.filter((p) => p.e > lead && text.slice(p.s, p.e).trim());
    const first = look(shown[0].cp), runs = [];
    for (const p of shown) {
      const l = look(p.cp), r = { s: Math.max(0, p.s - lead), e: p.e - lead };
      for (const k of ['b', 'i', 'u', 'x']) if (l[k] !== first[k]) r[k] = l[k];
      if (l.c && l.c !== first.c) r.c = l.c;
      if (Object.keys(r).length > 2) runs.push(r);
    }
    const face = /^\d+$/.test(first.font || '') ? this.fonts.get(first.font) : first.font;
    const font = /georgia|times|garamond|cambria|serif|book|palatino/i.test(face || '') && !/sans/i.test(face) ? 'serif' : /courier|consolas|mono|menlo/i.test(face || '') ? 'mono' : null;
    const clean = globalThis.TextRuns.clean(runs, trimmed.length);
    return {
      text: trimmed, color: first.c,
      look: {
        fontSize: Math.max(1, Math.min(128, Math.round(first.size * DPI * 10) / 10)), align: ['left', 'center', 'right', 'left', 'left'][finite(this.row(o, 'Paragraph', '0', 'HorzAlign'), 1)] || 'center', valign: ['top', 'middle', 'bottom'][this.num(o, 'VerticalAlign', 1)] || 'middle',
        ...(first.b ? { bold: true } : {}), ...(first.i ? { italic: true } : {}), ...(first.u ? { underline: true } : {}), ...(first.x ? { strike: true } : {}), ...(font ? { font } : {}), ...(clean.length ? { runs: clean } : {}),
      },
    };
  }

  link(o) {
    const rows = [o.m, o.s].flatMap((s) => [...(s?.sections.get('Hyperlink')?.rows.values() || [])]);
    const all = [...new Set(rows.filter((r) => !r.del).map((r) => String(r.cells.get('Address') || '').trim()))].filter(Boolean);
    const web = all.filter((u) => u.length <= 2000 && /^(https?:\/\/|mailto:)[^\s"<>\\]+$/i.test(u));
    this.note(T('Weitere Links oder Links auf Dateien'), all.length - Math.min(1, web.length));
    return web[0] ? { link: web[0] } : {};
  }

  /* ---- Umriss ---- */

  outline(o, w, h) {
    const keys = new Set([...(o.m?.sections.keys() || []), ...o.s.sections.keys()].filter((k) => String(k).startsWith('Geometry:')));
    const parts = [];
    for (const key of keys) {
      const own = o.s.sections.get(key), base = o.m?.sections.get(key);
      if (own?.del || (!own && base?.del)) continue;
      const flag = (n) => (own?.cells.get(n) ?? base?.cells.get(n)) === '1';
      if (flag('NoShow')) continue;
      const fill = !flag('NoFill'), line = !flag('NoLine');
      let cur = null;
      const begin = (at) => parts.push(cur = { fill, line, pts: [at], curved: false, ellipse: false, closed: false });
      for (const ix of [...new Set([...(base?.rows.keys() || []), ...(own?.rows.keys() || [])])].sort((a, b) => a - b)) {
        if (--this.rows < 0) throw new Error('zu viele Punkte');
        const r = own?.rows.get(ix), b = base?.rows.get(ix), type = r?.type ?? b?.type;
        if (r?.del || !type) continue;
        const c = b && r ? new Map([...b.cells, ...r.cells]) : (r || b).cells;
        if (type === 'MoveTo' || type === 'RelMoveTo') {
          const by = REL.test(type) ? [w, h] : [1, 1];
          begin([finite(c.get('X'), 0) * by[0], finite(c.get('Y'), 0) * by[1]]);
        } else if (type === 'Ellipse') {
          const p = (x, y) => [finite(c.get(x), 0), finite(c.get(y), 0)], [mx, my] = p('X', 'Y'), a = p('A', 'B'), d = p('C', 'D');
          begin(a);
          Object.assign(cur, { ellipse: true, closed: true, curved: true });
          cur.pts.push(d, [2 * mx - a[0], 2 * my - a[1]], [2 * mx - d[0], 2 * my - d[1]], a);
          cur = null;
        } else {
          if (!cur) begin([0, 0]);
          const got = rowPoints(type, c, cur.pts.at(-1), w, h);
          if (!got) continue;
          cur.curved ||= !!got.curved;
          if (cur.pts.length < LIMITS.points) cur.pts.push(...got.pts);
        }
      }
    }
    for (const p of parts) p.closed ||= p.pts.length > 3 && same(p.pts[0], p.pts.at(-1), Math.max(w, h, 0.01) * 0.002);
    return parts.filter((p) => p.pts.length > 1 && p.pts.every((q) => q.every(Number.isFinite)));
  }

  look(o, parts) {
    const pattern = this.num(o, 'FillPattern', 1), line = this.num(o, 'LinePattern', 1);
    const filled = pattern !== 0 && (!parts || parts.some((p) => p.fill && p.closed)), drawn = line !== 0 && (!parts || parts.some((p) => p.line));
    if (filled && (pattern > 1 || this.num(o, 'FillGradientEnabled') === 1)) this.note(T('Farbverläufe und Muster (einfarbig übernommen)'));
    const clear = (n) => Math.max(0, Math.min(1, this.num(o, n)));
    const ft = clear('FillForegndTrans'), lt = clear('LineColorTrans');
    // Gleich durchscheinend heißt Deckkraft der ganzen Form, sonst steckt sie in der einzelnen Farbe
    const whole = ft > 0 && ft <= 0.9 && (ft === lt || !drawn);
    const soft = (c, t) => (t > 0 && !whole ? c + Math.round((1 - t) * 255).toString(16).padStart(2, '0') : c);
    const fill = this.color(this.get(o, 'FillForegnd'), o, () => this.accent(o, 'QuickStyleFillColor')) || '#ffffff';
    const stroke = this.color(this.get(o, 'LineColor'), o, () => this.accent(o, 'QuickStyleLineColor')) || '#1a1a1a';
    return {
      filled, drawn, fill: filled ? soft(fill, ft) : 'transparent', stroke: drawn ? soft(stroke, lt) : 'transparent', lineColor: stroke,
      strokeWidth: Math.max(0.5, Math.min(40, Math.round(this.num(o, 'LineWeight', 0.01) * DPI * 10) / 10)),
      ...(line > 1 ? { dash: line === 3 || line === 10 ? 'dotted' : 'dashed' } : {}), ...(whole ? { opacity: Math.round((1 - ft) * 100) / 100 } : {}),
    };
  }

  /* ---- Formen ---- */

  async image(o) {
    const src = o.s.foreign ? o.s : o.m, f = src?.foreign;
    if (!f) return null;
    if (f.attrs.get('ForeignType') !== 'Bitmap') return { fail: f.attrs.get('ForeignType') === 'Object' ? T('Eingebettete Objekte') : T('Bilder in einem anderen Format als PNG, JPEG oder GIF') };
    const path = src.rels?.get(child(f, 'Rel')?.attrs.get('id'))?.path;
    if (!this.images.has(path)) {
      const bytes = path && this.zip.names.includes(path) ? await this.zip.read(path) : null;
      const mime = bytes && MIME.find(([, sig]) => sig.every((v, i) => bytes[i] === v))?.[0];
      let url = null;
      if (mime && bytes.length <= LIMITS.image) {
        let bin = '';
        for (let i = 0; i < bytes.length; i += 32768) bin += String.fromCharCode(...bytes.subarray(i, i + 32768));
        url = `data:${mime};base64,${btoa(bin)}`;
      }
      this.images.set(path, { url, big: !!mime && !url });
    }
    const { url, big } = this.images.get(path);
    return url ? { url } : { fail: big ? T('Zu große Bilder') : T('Bilder in einem anderen Format als PNG, JPEG oder GIF') };
  }

  // Eine Form mit allem darin. page: { out, ids, lines, hidden }, up: Matrix der umgebenden Gruppe, master: Schablone der umgebenden Gruppe
  async shape(node, page, up, master = null, group = null) {
    if (--this.shapes < 0) {
      this.note(T('Formen über der Höchstzahl'));
      return;
    }
    const s = node.cells ? node : sheetOf(node, page.rels);
    if (s.attrs.get('Del') === '1') return;
    const own = this.masters.get(s.attrs.get('Master'));
    const from = own || master, m = own ? own.top?.[0] : master?.byId.get(s.attrs.get('MasterShape'));
    const o = { s, m: m === s ? null : m || null };
    const layers = String(this.get(o, 'LayerMember') || '').split(';').filter(Boolean);
    if (layers.length && layers.every((l) => page.hidden.has(l))) return this.note(T('Formen auf ausgeblendeten Ebenen'));
    if ([...(o.s.sections.get('Property')?.rows.values() || o.m?.sections.get('Property')?.rows.values() || [])].some((r) => r.cells.get('Value'))) this.note(T('Formen mit Shape-Daten (nur die Form übernommen)'));

    const w = Math.abs(this.num(o, 'Width')), h = Math.abs(this.num(o, 'Height')), turn = this.num(o, 'Angle'), cos = Math.cos(turn), sin = Math.sin(turn);
    const fx = this.num(o, 'FlipX') ? -1 : 1, fy = this.num(o, 'FlipY') ? -1 : 1, lx = this.num(o, 'LocPinX', w / 2), ly = this.num(o, 'LocPinY', h / 2);
    const here = mul(up, mul([cos, sin, -sin, cos, this.num(o, 'PinX'), this.num(o, 'PinY')], [fx, 0, 0, fy, -fx * lx, -fy * ly]));
    const id = s.attrs.get('ID'), name = plainName(s.attrs.get('NameU') || s.attrs.get('Name')).toLowerCase();
    const mark = name.startsWith('vb-') ? name.slice(3) : null; // aus dem eigenen Export
    const parts = this.outline(o, w, h), look = this.look(o, parts), t = this.text(o);
    const kids = s.loan || !s.kids ? ((s.kids || o.m?.kids) ?? []).map((k) => borrowed(k, s.loan || o.m?.rels)) : s.kids, grouped = kids.length ? group || uid() : group;
    const base = () => ({ id: uid(), ...(grouped ? { groupId: grouped } : {}) });
    const add = (el, keep = true) => {
      page.out.push(el);
      if (keep && id !== undefined && !page.ids.has(id)) page.ids.set(id, el);
      return el;
    };
    const box = (cx, cy, bw, bh, upright = false) => {
      const c = put(here, [cx, cy]), k = Math.hypot(up[0], up[1]), mirrored = here[0] * here[3] - here[1] * here[2] > 0;
      const deg = (x, y) => normAngle((Math.atan2(y, x) * 180) / Math.PI) || 0;
      let r = deg(here[0], here[1]);
      // Gespiegelt: Beide Lesarten zeigen dieselben Kanten, die mit der kleineren Drehung hält die Schrift gerade
      if (mirrored) {
        const other = deg(-here[0], -here[1]);
        if (upright || Math.abs(other) < Math.abs(r)) r = other;
      }
      const ew = Math.max(2, Math.min(MAX_AT, bw * k)), eh = Math.max(2, Math.min(MAX_AT, bh * k));
      return { x: clip(c.x - ew / 2), y: clip(c.y - eh / 2), w: clip(ew), h: clip(eh), ...(r ? { rotation: r } : {}) };
    };
    const whole = (upright) => box(w / 2, h / 2, w, h, upright);
    const words = (el, more = {}) => (t ? { ...el, text: t.text, ...t.look, ...(t.color ? { textColor: t.color } : {}), ...more } : { ...el, text: '', fontSize: 14 });
    // Beschriftung neben der Form oder ohne sichtbare Form
    const loose = (at) => add({ ...base(), type: 'text', ...at, text: t.text, ...t.look, valign: undefined, color: t.color || '#1a1a1a', autoHeight: false }, false);
    const textAt = () => {
      const tw = this.num(o, 'TxtWidth', w), th = this.num(o, 'TxtHeight', h), a = this.num(o, 'TxtAngle');
      const dx = tw / 2 - this.num(o, 'TxtLocPinX', tw / 2), dy = th / 2 - this.num(o, 'TxtLocPinY', th / 2);
      const cx = this.num(o, 'TxtPinX', w / 2) + dx * Math.cos(a) - dy * Math.sin(a), cy = this.num(o, 'TxtPinY', h / 2) + dx * Math.sin(a) + dy * Math.cos(a);
      return { cx, cy, tw, th, out: cx < -0.01 || cy < -0.01 || cx > w + 0.01 || cy > h + 0.01 };
    };

    const isImage = !!(s.foreign || o.m?.foreign);
    const line = this.get(o, 'BeginX') !== undefined && this.get(o, 'EndX') !== undefined && !(parts.some((p) => p.fill && p.closed) && look.filled && h > 0.01);
    const open = !kids.length && !isImage && parts.length > 0 && look.drawn && !parts.some((p) => p.closed) && !(mark && mark.startsWith('shape-'));

    if (mark === 'title' || mark === 'label') {
      const last = page.out.at(-1), key = mark === 'title' ? 'title' : 'label';
      if (t && last?.type === (mark === 'title' ? 'frame' : 'connector') && !last[key]) {
        last[key] = t.text;
        return undefined;
      }
    }
    if (isImage) {
      const pic = await this.image(o);
      if (pic.url) add({ ...base(), type: 'image', ...whole(), src: pic.url, ...this.link(o), ...(this.num(o, 'Transparency') > 0 ? { opacity: Math.max(0.1, 1 - this.num(o, 'Transparency')) } : {}) });
      else this.note(pic.fail);
      if (t) loose(textAt().out ? box(textAt().cx, textAt().cy, textAt().tw, textAt().th) : whole());
      return undefined;
    }
    if (line || (open && parts.length <= 20)) {
      const paths = line ? [parts.find((p) => !p.closed) || { pts: [], curved: false }] : parts;
      for (const [i, p] of paths.entries()) {
        let pts = p.pts.map((q) => put(here, q));
        if (line) {
          const a = put(up, [this.num(o, 'BeginX'), this.num(o, 'BeginY')]), b = put(up, [this.num(o, 'EndX'), this.num(o, 'EndY')]);
          pts = [a, ...pts.slice(1, -1), b];
        }
        const a = pts[0], b = pts.at(-1);
        let mid = pts.slice(1, -1).filter((q, k, l) => k === 0 || q.x !== l[k - 1].x || q.y !== l[k - 1].y);
        const kept = [];
        for (const [k, q] of mid.entries()) {
          const v = kept.at(-1) || a, n = mid[k + 1] || b;
          // Kurven laufen auf dem Board durch ihre Stützpunkte: zu dicht gesetzt bekämen sie Beulen. Sonst ist, was gerade liegt, kein Knick.
          const use = p.curved ? [v, b].every((r) => Math.hypot(r.x - q.x, r.y - q.y) > 60) : Math.abs((q.x - v.x) * (n.y - v.y) - (q.y - v.y) * (n.x - v.x)) > 0.2 * Math.hypot(n.x - v.x, n.y - v.y);
          if (use) kept.push(q);
        }
        mid = kept;
        if (mid.length > MAX_WAYPOINTS) mid = mid.filter((_, k) => k % Math.ceil(mid.length / MAX_WAYPOINTS) === 0);
        const el = add({
          ...base(), type: 'connector', from: a, to: b, routing: p.curved ? 'curve' : 'straight', ...(mid.length ? { waypoints: mid } : {}),
          stroke: look.stroke === 'transparent' ? look.lineColor : look.stroke, strokeWidth: look.strokeWidth, ...(look.dash ? { dash: look.dash } : {}),
          arrowStart: HEADS[this.num(o, 'BeginArrow')] || 'arrow', arrowEnd: HEADS[this.num(o, 'EndArrow')] || 'arrow', ...(t && !i ? { label: t.text.slice(0, 500), fontSize: t.look.fontSize } : {}),
        }, false);
        if (line) page.lines.set(id, el);
      }
      this.note(T('Links an Linien'), this.link(o).link ? 1 : 0);
      return undefined;
    }

    const known = mark ? null : BY_NAME.get((own ? own.name : name).toLowerCase());
    if (kids.length && !known) {
      const start = page.out.length, visible = parts.length && (look.filled || look.drawn);
      const place = textAt();
      if (visible) add(words({ ...base(), type: 'shape', shape: kindOfOutline(parts, w, h) || 'rect', ...whole(), ...this.link(o), ...pickLook(look) }));
      const first = page.out.length;
      for (const k of kids) await this.shape(k, page, here, from, grouped);
      const inner = page.out.slice(first), rough = inner.filter((e) => this.rough.has(e)).length;
      // Kunstvoll gezeichnete Symbole zerfielen in lauter Rechtecke: dann lieber eine Form mit dem Text
      if (own && inner.length > 3 && rough > inner.length / 2) {
        const texts = [t?.text, ...inner.map((e) => e.text || e.label)].filter(Boolean).join('\n');
        page.out.length = start;
        const el = { ...base(), type: 'shape', shape: 'rect', ...whole(), fontSize: 14, ...(t?.look || {}), runs: undefined, text: texts.slice(0, LIMITS.text), fill: '#ffffff', stroke: '#1a1a1a', strokeWidth: 1, ...this.link(o) };
        this.rough.add(el);
        for (const [k, e] of page.ids) if (inner.includes(e) || k === id) page.ids.set(k, el);
        add(el);
      } else {
        // Verbinder an einer Gruppe ohne eigene Fläche halten sich an ihren größten Teil
        const big = inner.filter((e) => !isLine(e)).sort((a, b) => b.w * b.h - a.w * a.h)[0];
        if (big && id !== undefined && !page.ids.has(id)) page.ids.set(id, big);
        if (!visible && t) loose(place.out || place.th < h * 0.9 ? box(place.cx, place.cy, place.tw, place.th) : whole());
      }
      return undefined;
    }

    if (mark === 'frame') return void add({ id: uid(), type: 'frame', ...whole(), title: '', fill: look.fill });
    if (mark === 'sticky') return void add(words({ ...base(), type: 'sticky', ...whole(), fill: look.fill, ...(look.opacity ? { opacity: look.opacity } : {}), ...this.link(o) }));
    if (mark === 'text' && t) {
      const el = loose(whole());
      Object.assign(el, this.link(o), look.filled ? { fill: look.fill } : {});
      if (id !== undefined) page.ids.set(id, el);
      return undefined;
    }
    const drawn = parts.length && (look.filled || look.drawn), wanted = known || (mark?.startsWith('shape-') && KNOWN.has(mark.slice(6)) ? mark.slice(6) : null);
    if (!drawn && !wanted) {
      if (t) {
        const p = textAt();
        const el = loose(p.out && mark !== 'text' ? box(p.cx, p.cy, p.tw, p.th) : whole());
        Object.assign(el, this.link(o));
        if (id !== undefined) page.ids.set(id, el);
      } else if (!kids.length && parts.length) this.note(T('Unsichtbare Formen'));
      return undefined;
    }
    let kind = wanted || kindOfOutline(parts, w, h);
    const simple = !!kind, round = this.num(o, 'Rounding');
    if (!kind) kind = 'rect';
    if (known && kids.length && !t) {
      const texts = await this.innerText(kids, from);
      if (texts) return void add({ ...base(), type: 'shape', shape: kind, ...whole(), text: texts, fontSize: 14, ...pickLook(look), ...this.link(o) });
    }
    const place = textAt(), aside = t && place.out && !labelBelow(kind);
    const el = { ...base(), type: 'shape', shape: kind, ...whole((!t || aside) && UPRIGHT_ONLY.has(kind)), ...pickLook(look), ...(round > 0 && kind === 'rect' ? { radius: Math.min(500, Math.round(round * DPI)) } : {}), ...this.link(o) };
    add(aside ? { ...el, text: '', fontSize: 14 } : words(el));
    if (!simple) this.rough.add(page.out.at(-1));
    if (aside) loose(box(place.cx, place.cy, place.tw, place.th));
    return undefined;
  }

  // Texte aus dem Inneren einer Gruppe, die als eine einzige Form übernommen wird
  async innerText(kids, master, depth = 0) {
    const out = [];
    for (const k of kids) {
      if (--this.shapes < 0 || depth > 20) break;
      const s = k.cells ? k : sheetOf(k), o = { s, m: master?.byId.get(s.attrs.get('MasterShape')) || null };
      const t = this.text(o);
      if (t) out.push(t.text);
      const more = await this.innerText(s.kids || [], master, depth + 1);
      if (more) out.push(more);
    }
    return out.join('\n').slice(0, LIMITS.text);
  }

  async page({ node, path }, ox) {
    const sheet = child(node, 'PageSheet'), o = { s: sheet ? sheetOf(sheet) : { attrs: new Map(), cells: new Map(), sections: new Map() }, m: null };
    const w = Math.max(0.1, this.num(o, 'PageWidth', 8.5)), h = Math.max(0.1, this.num(o, 'PageHeight', 11));
    const ratio = this.num(o, 'PageScale', 1) / this.num(o, 'DrawingScale', 1), scale = DPI * (ratio > 0 && Number.isFinite(ratio) ? ratio : 1);
    const layers = o.s.sections.get('Layer')?.rows || new Map();
    const page = { out: [], ids: new Map(), lines: new Map(), rels: path ? await this.rels(path) : null, hidden: new Set([...layers].filter(([, r]) => r.cells.get('Visible') === '0').map(([k]) => k)) };
    const root = await this.xml(path), nodes = children(child(root, 'Shapes'), 'Shape');
    await this.useMasters(nodes);
    const base = [scale, 0, 0, -scale, ox, h * scale];
    for (const n of nodes) await this.shape(n, page, base);
    this.glue(page, children(child(root, 'Connects'), 'Connect'));
    return { elements: page.out, title: node.attrs.get('Name') || node.attrs.get('NameU') || '', box: { x: ox, y: 0, w: clip(w * scale), h: clip(h * scale) } };
  }

  // Verbinder an Formen hängen
  glue(page, connects) {
    const there = new Set(page.out);
    for (const c of connects) {
      const el = page.lines.get(c.attrs.get('FromSheet')), to = page.ids.get(c.attrs.get('ToSheet')), end = { BeginX: 'from', EndX: 'to' }[c.attrs.get('FromCell')];
      if (!el || !to || !end || !there.has(to) || to.type === 'connector' || !Number.isFinite(el[end].x)) continue;
      const p = el[end], ax = ((p.x - to.x) / to.w) * 2 - 1, ay = ((p.y - to.y) / to.h) * 2 - 1;
      // Fester Punkt der Form: dieselbe Stelle, sonst die passende Seite
      const fixed = String(c.attrs.get('ToCell') || '').startsWith('Connections') && !to.rotation && Math.abs(ax) <= 1.02 && Math.abs(ay) <= 1.02;
      const cut = (v) => Math.max(-1, Math.min(1, Math.round(v * 1000) / 1000));
      el[end] = { id: to.id, ...(fixed ? { ax: cut(ax), ay: cut(ay) } : {}) };
    }
    for (const el of page.lines.values()) {
      const w = el.waypoints || [], square = w.length > 0 && w.length <= 2 && el.routing === 'straight';
      // Beidseitig befestigt und rechtwinklig: Das Board führt die Linie selbst und zieht sie beim Verschieben nach
      if (square && el.from.id && el.to.id && (w.length === 1 || w[0].x === w[1].x || w[0].y === w[1].y)) {
        el.routing = 'elbow';
        delete el.waypoints;
      }
    }
  }
}

const pickLook = (l) => ({ fill: l.fill, stroke: l.stroke, strokeWidth: l.strokeWidth, ...(l.dash ? { dash: l.dash } : {}), ...(l.opacity ? { opacity: l.opacity } : {}) });

const isLine = (e) => e.type === 'connector';
const ends = (e) => [e.from, e.to, ...(e.waypoints || [])].filter((p) => Number.isFinite(p.x));

/** Liefert { elements, notes: [{ text, n }] }. Mehrere Seiten werden nebeneinanderliegende Frames. */
export async function parseVsdx(buffer) {
  if (buffer.byteLength > LIMITS.file) throw new Error('zu groß');
  const d = new Drawing(await readZip(buffer, LIMITS.zip));
  const all = await d.open(), pages = all.filter((p) => p.node.attrs.get('Background') !== '1');
  d.note(T('Hintergrundseiten'), all.length - pages.length);
  d.note(T('Seiten über der Höchstzahl'), Math.max(0, pages.length - LIMITS.pages));
  const out = [];
  let x = 0, rough = 0;
  for (const p of pages.slice(0, LIMITS.pages)) {
    const { elements, title, box } = await d.page(p, x);
    rough += elements.filter((e) => d.rough.has(e)).length;
    if (pages.length > 1) {
      // Was über das Blatt hinausragt, gehört trotzdem zur Seite
      let [x1, y1, x2, y2] = [box.x, box.y, box.x + box.w, box.y + box.h];
      for (const e of elements) for (const q of isLine(e) ? ends(e) : [e, { x: e.x + e.w, y: e.y + e.h }]) [x1, y1, x2, y2] = [Math.min(x1, q.x), Math.min(y1, q.y), Math.max(x2, q.x), Math.max(y2, q.y)];
      const shift = x - x1;
      const move = (q) => (Number.isFinite(q.x) ? { ...q, x: q.x + shift } : q);
      out.push({ id: uid(), type: 'frame', x, y: y1, w: x2 - x1, h: y2 - y1, title: title.slice(0, 200), fill: '#ffffff' });
      for (const e of elements) out.push(isLine(e) ? { ...e, from: move(e.from), to: move(e.to), ...(e.waypoints ? { waypoints: e.waypoints.map(move) } : {}) } : { ...e, x: e.x + shift });
      x += x2 - x1 + PAGE_GAP;
    } else out.push(...elements);
  }
  if (d.themed) d.note(T('Farben aus dem Design (angenähert)'));
  d.note(T('Unbekannte Formen (als Rechteck mit Text)'), rough);
  return { elements: out.map((e, i) => JSON.parse(JSON.stringify({ ...e, z: i + 1 }))), notes: [...d.notes].map(([text, n]) => ({ text, n })) };
}
