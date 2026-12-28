// Schablonen im älteren Format von Visio (.vss, Visio 2000 bis 2010) für den Import von Formenpaketen. Hier steht nur das Lesen der Datei: Heraus kommen
// dieselben Blätter mit Zellen und Abschnitten wie aus einer .vssx (vsdx-import.js), gezeichnet wird in stencil-svg.js.
//
// Die Datei ist ein Verbund aus Sektoren (wie bei alten Office-Dateien). Darin liegt der Strom „VisioDocument“: ein Baum aus Teilströmen, auf die
// Zeigerlisten verweisen, teils gepackt. Ein Teilstrom ist entweder ein einzelner Datensatz, eine weitere Zeigerliste oder eine Folge von Datensätzen
// mit Ebenen. Die Datei gilt als feindlich: Jeder Zugriff prüft die Länge, Ketten und Tiefe sind begrenzt, und was ausgepackt oder gelesen wird, zählt
// gegen das Budget der Datei, auch wenn viele Zeiger auf dieselbe Stelle zeigen.
import { Drawing, Enough, LIMITS } from './vsdx-import.js';

const MAGIC = [0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1];
const END = 0xfffffffc, NONE = 0xffffffff;
const MAX_LEVEL = 8; // Tiefe der Zeigerlisten; echte Dateien brauchen fünf
const MAX_NAME = 1000;
const MAX_UNPACKED = 400 * 1024 * 1024; // Ausgepacktes einer Datei zusammen, jedes Mal gezählt. Im Speicher liegt davon immer nur ein Teil.

// Arten von Teilströmen und Datensätzen
const COLORS = 0x16, STYLES = 0x1a, STENCILS = 0x1d, STENCIL = 0x1e, NAMES = 0x32, NAME = 0x33, FONTS = 0x18, FACES = 0xd8, NAME_IDS = 0xc9, STRING = 0x0a;
const PAGE = 0x46, GROUP = 0x47, SHAPE = 0x48, STYLE = 0x4a, PICTURE = 0x4e, IMAGE = 0x0c, OBJECT = 0x0d, TEXT = 0x0e;
const NAME_LIST = 0x2c, CHILDREN = 0x65, FIELDS = 0x66, CHARS = 0x69, PARAGRAPHS = 0x6a, GEOMETRY = 0x6c, LAYERS = 0x6f;

export const isOld = (buffer) => {
  const b = new Uint8Array(buffer, 0, Math.min(8, buffer.byteLength));
  return MAGIC.every((v, i) => b[i] === v);
};

const damaged = () => new Error('Schablone beschädigt');
const viewOf = (b) => new DataView(b.buffer, b.byteOffset, b.byteLength);

/* ---------------- Verbunddatei ---------------- */

/** Inhalt eines Stroms der Verbunddatei. null: Es gibt ihn nicht. */
export function streamOf(buffer, name) {
  const all = new Uint8Array(buffer), v = new DataView(buffer), shift = v.getUint16(30, true);
  if (shift !== 9 && shift !== 12) throw damaged();
  const size = 1 << shift, count = Math.ceil(all.length / size), per = size / 4;
  const at = (s) => (s + 1) * size;
  const fat = [];
  const table = (s) => {
    if (s >= END) return;
    if (s >= count || fat.length >= count + per) throw damaged();
    for (let i = 0; i < per; i++) fat.push(v.getUint32(at(s) + i * 4, true));
  };
  for (let i = 0; i < 109; i++) table(v.getUint32(76 + i * 4, true));
  for (let s = v.getUint32(68, true), n = 0; s < END; n++) {
    if (n > count) throw damaged();
    for (let i = 0; i < per - 1; i++) table(v.getUint32(at(s) + i * 4, true));
    s = v.getUint32(at(s) + size - 4, true);
  }
  const chain = (s, length) => {
    const parts = [];
    for (let left = length; s < END && left > 0; left -= size) {
      if (parts.length > count || at(s) >= all.length) throw damaged();
      parts.push(all.subarray(at(s), at(s) + Math.min(size, left)));
      s = fat[s] ?? END;
    }
    const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
    let to = 0;
    for (const p of parts) {
      out.set(p, to);
      to += p.length;
    }
    return out;
  };
  const list = chain(v.getUint32(48, true), all.length), dir = viewOf(list);
  for (let i = 0; i + 128 <= list.length; i += 128) {
    const len = dir.getUint16(i + 64, true);
    if (list[i + 66] !== 2 || len > 64 || new TextDecoder('utf-16le').decode(list.subarray(i, i + Math.max(0, len - 2))) !== name) continue;
    const bytes = dir.getUint32(i + 120, true);
    if (bytes < v.getUint32(56, true)) return null; // Kleine Ströme liegen woanders. Eine Schablone ist nie so klein.
    return chain(dir.getUint32(i + 116, true), bytes);
  }
  return null;
}

// Geht einen gepackten Teilstrom durch. Jedes Bit eines Schalters steht für ein Byte oder für einen Verweis aus zwei Byte auf schon Entpacktes.
function steps(src, plain, copy) {
  for (let i = 0; i < src.length;) {
    const flags = src[i++];
    for (let bit = 1; bit < 256 && i < src.length; bit <<= 1) {
      if (flags & bit) plain(src[i++]);
      else {
        if (i + 1 >= src.length) return;
        copy(src[i], src[i + 1]);
        i += 2;
      }
    }
  }
}

/** Entpackt einen Teilstrom. room(n) erfährt vorher, wie groß er wird. */
export function unpack(src, room) {
  let size = 0, n = 0;
  steps(src, () => size++, (a, b) => (size += (b & 15) + 3));
  room(size);
  const out = new Uint8Array(size);
  steps(src, (v) => (out[n++] = v), (a, b) => {
    // Stelle in einem Ring von 4096 Byte, der um 18 versetzt beginnt. Vor dem Anfang stehen Nullen.
    const ring = (((b & 0xf0) << 4) + a + 18) & 4095;
    let from = n - ((n - ring) & 4095 || 4096);
    for (let j = (b & 15) + 3; j > 0; j--, from++) out[n++] = from < 0 ? 0 : out[from];
  });
  return out;
}

/* ---------------- Datei ---------------- */

const word = (b, at) => (at + 4 <= b.length ? viewOf(b).getUint32(at, true) : NONE);
const hex = (v) => v.toString(16).padStart(2, '0');
const sheet = (attrs) => ({ attrs: new Map(attrs), cells: new Map(), sections: new Map(), text: null, kids: null, foreign: null, rels: null });
const known = (list) => list.filter(([, v]) => v !== NONE).map(([k, v]) => [k, String(v)]);

// Kinder eines Datensatzes in der Reihenfolge, die seine Liste nennt; was dort fehlt, folgt
const ordered = (node) => {
  const place = new Map((node.order || []).map((id, i) => [id, i])), at = (k) => place.get(k.id) ?? place.size;
  return [...node.kids].sort((a, b) => at(a) - at(b));
};

// Zeilen des Umrisses: Zellen mit ihrer Stelle im Datensatz
const XY = [['X', 1], ['Y', 10]];
const ROWS = {
  0x8a: ['MoveTo', XY], 0x8b: ['LineTo', XY], 0x8c: ['ArcTo', [...XY, ['A', 19]]], 0x8d: ['InfiniteLine', XY], 0x8f: ['Ellipse', [...XY, ['A', 19], ['B', 28], ['C', 37], ['D', 46]]],
  0x90: ['EllipticalArcTo', [...XY, ['A', 19], ['B', 28], ['C', 37], ['D', 46]]], 0xa5: ['SplineStart', [...XY, ['A', 18], ['B', 26], ['C', 34]]], 0xa6: ['SplineKnot', [...XY, ['A', 18]]],
  0xc1: ['PolylineTo', XY], 0xc3: ['NURBSTo', [...XY, ['A', 18], ['B', 26], ['C', 34], ['D', 42]]],
};

/** Eine .vss-Datei mit denselben Zugriffen wie eine .vssx: Schablonen, Formatvorlagen und Farben */
export class OldDrawing extends Drawing {
  constructor(buffer) {
    super({ names: [], read: async () => null });
    this.data = streamOf(buffer, 'VisioDocument');
    if (!this.data || this.data.length < 0x40) throw damaged();
    this.version = this.data[0x1a];
    if (this.version !== 6 && this.version !== 11) throw Object.assign(new Error('andere Fassung'), { oldVersion: true });
    this.room = MAX_UNPACKED;
    this.letters = new TextDecoder(this.version === 6 ? 'windows-1252' : 'utf-16le');
  }

  sheet(node) {
    return node; // Hier gibt es kein XML, jeder Knoten ist schon ein Blatt
  }

  unpacked(n) {
    this.room -= n;
    if (this.room < 0 || n > LIMITS.part) throw new Enough();
  }

  // Jeder gelesene Datensatz und jede Zelle zählt wie ein Knoten im XML
  count(n) {
    this.left.n -= n;
    if (this.left.n < 0) throw new Enough();
  }

  string(b, from = 0, max = MAX_NAME) {
    const s = this.letters.decode(b.subarray(from, from + max * (this.version === 6 ? 1 : 2))), end = s.indexOf('\0');
    this.count(s.length >> 3);
    return end < 0 ? s : s.slice(0, end);
  }

  /* ---- Teilströme ---- */

  // Inhalt und Beginn der Angaben darin: Gepacktes hat vorn vier Byte mehr
  open(p) {
    if (p.at + p.length > this.data.length) throw damaged();
    const raw = this.data.subarray(p.at, p.at + p.length);
    this.count(1);
    this.unpacked(raw.length); // auch Ungepacktes: Viele Zeiger können auf dieselbe Stelle zeigen, gelesen wird sie jedes Mal
    return p.format & 2 ? { b: unpack(raw, (n) => this.unpacked(n)), shift: 4 } : { b: raw, shift: 0 };
  }

  pointer(b, at, id = 0) {
    const v = viewOf(b);
    return { id, type: v.getUint32(at, true), at: v.getUint32(at + 8, true), length: v.getUint32(at + 12, true), format: v.getUint16(at + 16, true) };
  }

  // Zeigerliste eines Teilstroms: { list, order }
  pointers({ b, shift }) {
    const v = viewOf(b), at = v.getUint32(shift, true) + shift - 4, listed = v.getUint32(at, true), n = v.getInt32(at + 4, true), list = [], order = [];
    if (n < 0 || at + 12 + n * 18 > b.length) throw damaged();
    this.count(n);
    for (let i = 0; i < n; i++) {
      const p = this.pointer(b, at + 12 + i * 18, i);
      if (p.type) list.push(p);
    }
    for (let i = 0, to = at + 12 + n * 18; listed > 1 && i < listed && to + i * 4 + 4 <= b.length && i < 100000; i++) order.push(v.getUint32(to + i * 4, true));
    this.count(order.length);
    return { list, order };
  }

  // Teilstrom als Baum: { type, id, data, order, kids }. Bilder bleiben ungelesen, bis jemand sie zeichnet.
  tree(p, level = 0) {
    this.count(1);
    const node = { type: p.type, id: p.id, data: null, order: null, kids: [] }, kind = p.format >> 4;
    if (p.type === IMAGE) return Object.assign(node, { pointer: p });
    const got = this.open(p);
    if (kind === 0xd || kind === 0xc || kind === 8) return this.chunks(got.b, node);
    node.data = got.b.subarray(got.shift);
    if (p.type !== COLORS && (kind === 5 || (kind === 0 && ((p.type >= 0x64 && p.type <= 0x76) || p.type === OBJECT)))) {
      if (level >= MAX_LEVEL) throw damaged();
      const { list, order } = this.pointers(got);
      node.order = order;
      node.kids = list.map((q) => this.tree(q, level + 1));
    }
    return node;
  }

  // Folge von Datensätzen: Kopf mit Art, Kennung, Zahl der Kinder, Länge und Ebene, dann die Angaben, dann ein Abstand, der von alledem abhängt
  chunks(b, root) {
    const v = viewOf(b), path = [root], newer = this.version >= 11;
    for (let at = 0; ;) {
      while (at < b.length && !b[at]) at++;
      if (at + 19 > b.length) return root;
      const type = v.getUint32(at, true), listed = v.getUint32(at + 8, true), length = v.getUint32(at + 12, true), level = v.getUint16(at + 16, true), mark = b[at + 18];
      if (at + 19 + length > b.length) throw damaged();
      this.count(1);
      const data = b.subarray(at + 19, at + 19 + length);
      let gap = listed || [0x71, 0x70, 0x6b, 0x6a, 0x69, 0x66, 0x65, 0x2c].includes(type) ? 8 : 0;
      if (newer) {
        if (listed || (level === 2 && (mark === 0x55 || (mark === 0x54 && type === 0xaa))) || (level === 3 && mark !== 0x50 && mark !== 0x54)) gap += 4;
        if ([0x64, 0x65, 0x66, 0x69, 0x6a, 0x6b, 0x6f, 0x71, 0x92, 0xa9, 0xb4, 0xb6, 0xb9, 0xc7].includes(type) && gap !== 12 && gap !== 4) gap += 4;
      }
      if ([0x1f, 0xc9, 0x2d, 0xd1].includes(type)) gap = 0;
      at += 19 + length + gap;
      if (level === 0 && type === root.type && !root.data) Object.assign(root, { data, order: this.orderOf(data) });
      else {
        const up = path[Math.min(level, path.length) - 1] || root, node = { type, id: v.getUint32(at - gap - length - 15, true), data, order: listed ? this.orderOf(data) : null, kids: [] };
        up.kids.push(node);
        path.length = path.lastIndexOf(up) + 1;
        path.push(node);
      }
    }
  }

  // Eine Liste beginnt mit der Länge ihres Kopfs und der Länge der Reihenfolge, die darauf folgt
  orderOf(b) {
    const skip = word(b, 0), n = Math.floor(word(b, 4) / 4), out = [];
    for (let i = 0; i < n && 8 + skip + i * 4 + 4 <= b.length; i++) out.push(word(b, 8 + skip + i * 4));
    this.count(out.length);
    return out;
  }

  /* ---- Gemeinsames der Datei ---- */

  async basics() {
    const root = this.pointer(this.data, 0x24), { list } = this.pointers(this.open(root)), all = (type) => list.filter((p) => p.type === type);
    // Ein beschädigter Teil kostet nur seine Angaben, die Schablonen bleiben lesbar
    const guard = (types, each) => {
      for (const p of types.flatMap(all)) {
        try {
          each(p);
        } catch (e) {
          if (e instanceof Enough) throw e;
          this.flawed = true;
        }
      }
    };
    guard([COLORS], (p) => {
      const b = this.tree(p).data;
      for (let i = 0; i < b[2] && 8 + i * 4 <= b.length; i++) this.colors[i] = this.rgb(b, 4 + i * 4);
    });
    this.names = new Map();
    guard([NAMES], (p) => {
      for (const q of this.pointers(this.open(p)).list) if (q.type === NAME) this.names.set(q.id, q);
    });
    // Schriftnamen beginnen je Fassung an anderer Stelle
    guard([FACES, FONTS], (p) => {
      for (const f of this.tree(p).kids) if (f.data) this.fonts.set(String(f.id), this.string(f.data, this.version === 6 ? 6 : 4, 32));
    });
    guard([STYLES], (p) => {
      for (const s of this.tree(p).kids) if (s.type === STYLE) this.styles.set(String(s.id), this.read(s, [['LineStyle', word(s.data, 34)], ['FillStyle', word(s.data, 42)], ['TextStyle', word(s.data, 50)]]));
    });
    const title = (name) => {
      try {
        return name ? this.string(this.open(name).b.subarray(name.format & 2 ? 4 : 0), 4) : '';
      } catch (e) {
        if (e instanceof Enough) throw e;
        this.flawed = true;
        return '';
      }
    };
    for (const p of all(STENCILS)) {
      const inside = this.pointers(this.open(p)), named = new Map();
      for (const q of inside.list.filter((x) => x.type === NAME_IDS)) {
        const b = this.tree(q).data || new Uint8Array(0);
        this.count(Math.min(word(b, 0), b.length / 13));
        for (let i = 0; i < word(b, 0) && 4 + i * 13 + 13 <= b.length; i++) named.set(word(b, 4 + i * 13 + 8), word(b, 4 + i * 13));
      }
      const rank = new Map(inside.order.map((id, i) => [id, i]));
      for (const q of inside.list.filter((x) => x.type === STENCIL).sort((a, c) => (rank.get(a.id) ?? rank.size) - (rank.get(c.id) ?? rank.size))) {
                this.masters.set(String(q.id), { name: '', node: { name: 'Master', attrs: new Map([['ID', String(q.id)], ['Name', title(this.names.get(named.get(q.id)))]]), kids: [] }, pointer: q, top: null, byId: null, page: null });
      }
    }
  }

  async useMasters(nodes, lenient = false) {
    const todo = nodes.map((n) => n.attrs.get('Master'));
    while (todo.length) {
      const m = this.masters.get(todo.pop());
      if (!m || m.top) continue;
      Object.assign(m, { top: [], byId: new Map() });
      try {
        this.load(m);
      } catch (e) {
        Object.assign(m, { broken: true, top: [], byId: new Map() });
        if (!lenient || e instanceof Enough) throw e;
      }
      for (const s of m.byId.values()) if (s.attrs.has('Master')) todo.push(s.attrs.get('Master'));
    }
  }

  // Eine Schablone: Seitenblatt mit Ebenen, Formen mit ihrer Gruppe, Hinweis und Stichwörter
  load(m) {
    const { list } = this.pointers(this.open(m.pointer)), texts = list.filter((p) => p.type === STRING), inside = new Map();
    let page = null;
    // Was sich nicht lesen lässt, fehlt mit Hinweis, der Rest der Schablone bleibt
    const guard = (each) => {
      try {
        each();
      } catch (e) {
        if (e instanceof Enough) throw e;
        m.partial = true;
      }
    };
    m.page = sheet([]);
    for (const p of list) {
      if (p.type === PAGE) {
        guard(() => {
          page = this.tree(p);
          m.page = this.read(page, []);
        });
      }
      if (![GROUP, SHAPE, PICTURE].includes(p.type)) continue;
      guard(() => {
        const node = this.tree(p), b = node.data || new Uint8Array(0);
        const s = this.read(node, [['ID', p.id], ['Master', word(b, 18)], ['MasterShape', word(b, 26)], ['FillStyle', word(b, 34)], ['LineStyle', word(b, 42)], ['TextStyle', word(b, 50)]]);
        inside.set(p.id, { s, up: word(b, 10), node });
        m.byId.set(String(p.id), s);
      });
    }
    if (texts[1]) guard(() => m.page.cells.set('ShapeKeywords', this.string(this.tree(texts[1]).data)));
    // Die Gruppe steht an der Form, die Reihenfolge in der Liste der Gruppe
    const ranks = (node) => new Map((node ? node.kids.filter((k) => k.type === CHILDREN).flatMap(ordered) : []).map((k, i) => [word(k.data, 0), i]));
    const under = new Map();
    for (const [id, x] of inside) {
      const up = x.up !== id && inside.has(x.up) ? x.up : NONE;
      if (!under.has(up)) under.set(up, []);
      under.get(up).push(id);
    }
    for (const [up, ids] of under) {
      const rank = ranks(up === NONE ? page : inside.get(up).node), sorted = ids.sort((a, b) => (rank.get(a) ?? rank.size) - (rank.get(b) ?? rank.size)).map((id) => inside.get(id).s);
      if (up === NONE) m.top = sorted;
      else inside.get(up).s.kids = sorted;
    }
    // Gruppen, die einander enthalten, hängen an nichts
    let seen = 0;
    for (const todo = [NONE]; todo.length;) {
      const ids = under.get(todo.pop()) || [];
      seen += ids.length;
      for (const id of ids) todo.push(id);
    }
    if (seen < inside.size) m.partial = true;
  }

  /* ---- Formen und Vorlagen ---- */

  // Vor jeder Farbe steht ihre Nummer in der Farbliste. Sie ist oft veraltet, es gilt der ausgerechnete Wert.
  rgb(b, at) {
    return `#${hex(b[at] || 0)}${hex(b[at + 1] || 0)}${hex(b[at + 2] || 0)}`;
  }

  // Blatt aus dem Baum einer Form oder Vorlage
  read(node, attrs) {
    const s = sheet(known(attrs)), shapes = new Map(), names = new Map(), chars = [], paras = [], fields = [], outlines = [];
    let text = null, image = null;
    const cells = (map, b, list) => {
      const v = viewOf(b);
      for (const [name, at] of list) if (at + 8 <= b.length) map.set(name, v.getFloat64(at, true));
      this.count(list.length);
    };
    const byte = (map, b, list) => {
      for (const [name, at] of list) if (at < b.length) map.set(name, b[at]);
      this.count(list.length);
    };
    const each = (n) => {
      const b = n.data || new Uint8Array(0), c = s.cells;
      if (n.type === GEOMETRY) return void outlines.push(n);
      if (n.type === IMAGE) return void (image = n.pointer);
      if (n.type === TEXT) text = b;
      else if (n.type === 0x9b) {
        cells(c, b, [['PinX', 1], ['PinY', 10], ['Width', 19], ['Height', 28], ['LocPinX', 37], ['LocPinY', 46], ['Angle', 55]]);
        byte(c, b, [['FlipX', 63], ['FlipY', 64]]);
      } else if (n.type === 0x9c) cells(c, b, [['TxtPinX', 1], ['TxtPinY', 10], ['TxtWidth', 19], ['TxtHeight', 28], ['TxtLocPinX', 37], ['TxtLocPinY', 46], ['TxtAngle', 55]]);
      else if (n.type === 0x98) cells(c, b, [['ImgOffsetX', 1], ['ImgOffsetY', 10], ['ImgWidth', 19], ['ImgHeight', 28]]);
      else if (n.type === 0x85 && b.length >= 27) {
        cells(c, b, [['LineWeight', 1], ['Rounding', 16]]);
        byte(c, b, [['LinePattern', 14], ['BeginArrow', 25], ['EndArrow', 26]]);
        c.set('LineColor', this.rgb(b, 10)).set('LineColorTrans', b[13] / 255);
      } else if (n.type === 0x86 && b.length >= 11) c.set('FillForegnd', this.rgb(b, 1)).set('FillForegndTrans', b[4] / 255).set('FillBkgnd', this.rgb(b, 6)).set('FillBkgndTrans', b[9] / 255).set('FillPattern', b[10]);
      else if (n.type === 0x87) byte(c, b, [['VerticalAlign', 36]]);
      else if (n.type === 0xa4) c.set('HideText', b[0] & 0x20 ? 1 : 0);
      else if (n.type === 0xa7) c.set('LayerMember', this.string(b, 14, b[13] || 0));
      else if (n.type === 0xd1) shapes.set(n.id, b);
      else if (n.type === 0x2d) names.set(n.id, this.string(b));
      else if (n.type === FIELDS) return void fields.push(...ordered(n));
      else if (n.type === CHARS) return void chars.push(...ordered(n).filter((k) => k.type === 0x94));
      else if (n.type === PARAGRAPHS) return void paras.push(...ordered(n).filter((k) => k.type === 0x95));
      else if (n.type === LAYERS) s.sections.set('Layer', { rows: new Map(n.kids.filter((k) => k.type === 0xa8).map((k) => [String(k.id), { cells: new Map([['Visible', k.data[14] ? '1' : '0']]) }])) });
      if (n.type !== OBJECT) n.kids.forEach(each);
      return undefined;
    };
    node.kids.forEach(each);
    const row = (list, make) => ({ rows: new Map(list.map((k, i) => [String(i), { cells: make(k.data || new Uint8Array(0)) }])) });
    if (chars.length) {
      s.sections.set('Character', row(chars, (b) => {
        const c = new Map();
        if (b.length >= 26) c.set('Font', String(b[4] + b[5] * 256)).set('Color', this.rgb(b, 7)).set('Style', b[11]).set('Size', viewOf(b).getFloat64(18, true));
        return c.set('Strikethru', b[26] & 4 ? '1' : '0');
      }));
    }
    if (paras.length) s.sections.set('Paragraph', row(paras, (b) => new Map([['HorzAlign', b[58]], ['Bullet', b[59]]])));
    this.count((chars.length + paras.length) * 6);
    const rank = new Map((node.order || []).map((id, i) => [id, i]));
    outlines.sort((a, b) => (rank.get(a.id) ?? rank.size) - (rank.get(b.id) ?? rank.size)).forEach((n, i) => s.sections.set('Geometry:' + i, this.outline(n, shapes, s)));
    if (text) s.text = this.words(text, chars, paras, fields, names, s);
    if (node.type === PICTURE) {
      s.foreign = { name: 'ForeignData', attrs: new Map(), kids: [] };
      if (image) {
        s.picture = () => {
          const { b, shift } = this.open(image);
          return b.subarray(shift);
        };
      }
    }
    return s;
  }

  // Abschnitt des Umrisses. shapes: Punktlisten der Form, auf die Splines und Linienzüge mit einer Nummer verweisen
  outline(n, shapes, s) {
    const sec = { cells: new Map(), rows: new Map() };
    for (const k of ordered(n)) {
      const b = k.data || new Uint8Array(0);
      if (k.type === 0x89) for (const [name, bit] of [['NoFill', 1], ['NoLine', 2], ['NoShow', 4]]) sec.cells.set(name, b[0] & bit ? '1' : '0');
      const kind = ROWS[k.type];
      if (!kind || b.length < 18) {
        if (k.type !== 0x89) s.bent = true; // eine Zeile, die sich nicht lesen lässt
        continue;
      }
      const v = viewOf(b), c = new Map();
      for (const [name, at] of kind[1]) if (at + 8 <= b.length) c.set(name, v.getFloat64(at, true));
      if (k.type === 0xa5) c.set('D', b[42]);
      if (k.type === 0xc1) c.set('A', this.points(b, 19, 0x8b, shapes));
      if (k.type === 0xc3) c.set('E', this.points(b, 51, 0x8a, shapes));
      this.count(1 + c.size);
      sec.rows.set(String(sec.rows.size + 1), { type: kind[0], cells: c });
    }
    return sec;
  }

  // Zahlen eines Splines oder Linienzugs, wie sie in .vssx in der Formel stehen: aus den Punktlisten der Form oder aus der gespeicherten Formel
  points(b, at, mark, shapes) {
    const out = [], spline = mark === 0x8a;
    const list = (d, from, per) => {
      const v = viewOf(d), n = Math.min(v.getUint32(from, true), Math.floor((d.length - from - 4) / (per * 8)));
      this.count(n * per);
      for (let i = 0; i < n * per; i++) out.push(v.getFloat64(from + 4 + i * 8, true));
    };
    const head = (d, from) => {
      if (!spline) out.push(d[from], d[from + 1]);
      else out.push(viewOf(d).getFloat64(from, true), viewOf(d).getUint16(from + 8, true), d[from + 10], d[from + 11]);
      list(d, from + (spline ? 12 : 2), spline ? 4 : 2);
    };
    if (b[at] === mark) {
      const d = shapes.get(word(b, at + 4));
      if (d?.[0] === (spline ? 0x82 : 0x80) && d.length >= (spline ? 32 : 22)) head(d, 16);
      return out;
    }
    // Formeln folgen als Blöcke: Länge, Art, Zelle, dann Werte mit ihrer Art davor
    const cell = spline ? 6 : 2;
    for (let p = at + 10; p + 6 < b.length;) {
      const length = word(b, p);
      if (length < 6 || p + length > b.length) break;
      this.count(1);
      if (b[p + 5] !== cell) {
        p += length;
        continue;
      }
      const v = viewOf(b), end = p + length;
      let q = p + 6;
      if (b[q] === 0x8a) {
        if (q + 17 <= end) head(b.subarray(0, end), q + 1);
        return out;
      }
      while (q < end) {
        const kind = b[q++];
        if (kind === 0x20 && q + 8 <= end) {
          out.push(v.getFloat64(q, true));
          q += 8;
        } else if (kind === 0x62 && q + 2 <= end) {
          out.push(v.getUint16(q, true));
          q += 2;
        } else break;
      }
      this.count(out.length);
      return out;
    }
    return out;
  }

  // Text mit den Marken, die ihn in Abschnitte teilen. Felder stehen darin als ein Zeichen, ihr Wert in einer eigenen Liste.
  words(b, chars, paras, fields, names, s) {
    const all = this.string(b, 8, LIMITS.text + 1), marks = [], kids = [];
    for (const [name, list] of [['pp', paras], ['cp', chars]]) {
      let at = 0;
      for (const [i, k] of list.entries()) {
        if (at > all.length || (i && !at)) break;
        marks.push({ at, name, i });
        const n = word(k.data || new Uint8Array(0), 0);
        at += n === NONE ? 0 : n;
      }
    }
    marks.sort((x, y) => x.at - y.at);
    let field = 0;
    const value = () => {
      const d = fields[field++]?.data, v = d && d.length >= 16 ? viewOf(d) : null;
      if (v && d[7] === 0xe8) return names.get(v.getInt32(8, true)) || '';
      if (v && d[7] === 0x20 && Number.isFinite(v.getFloat64(8, true))) return String(Math.round(v.getFloat64(8, true) * 100) / 100);
      s.lost = true; // Datum, Maße mit Einheit und anderes, das Visio erst beim Anzeigen formt
      return '';
    };
    for (let i = 0; i <= marks.length; i++) {
      const from = i ? marks[i - 1].at : 0, to = marks[i]?.at ?? all.length;
      if (i) kids.push({ name: marks[i - 1].name, attrs: new Map([['IX', String(marks[i - 1].i)]]), kids: [] });
      if (to > from) kids.push(all.slice(from, to).replace(/[\x1e\ufffc]/g, value));
    }
    this.count(kids.length);
    return { name: 'Text', attrs: new Map(), kids };
  }

  // Eine Form mit eigenem Umriss übernimmt nichts vom Umriss ihrer Schablone
  geometry(o) {
    return super.geometry([...o.s.sections.keys()].some((k) => k.startsWith('Geometry:')) ? { s: o.s, m: null } : o);
  }
}
