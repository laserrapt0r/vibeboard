'use strict';
// Selbst gebaute Proben für das ältere Format von Visio (.vss) und für eingebettete Metadateien (EMF, EMF+). Aufbau wie in echten Dateien.

/* ---------------- Bytes ---------------- */

const u8 = (...v) => Buffer.from(v.map((x) => x & 255));
const num = (method, size) => (...v) => {
  const b = Buffer.alloc(v.length * size);
  v.forEach((x, i) => b[method](x, i * size));
  return b;
};
const [u16, i16, u32, i32, f32, f64] = [['writeUInt16LE', 2], ['writeInt16LE', 2], ['writeUInt32LE', 4], ['writeInt32LE', 4], ['writeFloatLE', 4], ['writeDoubleLE', 8]].map((a) => num(...a));
const cat = (...list) => Buffer.concat(list.flat(Infinity));
const wide = (s) => Buffer.from(s, 'utf16le');
const val = (...v) => v.map((x) => cat(u8(0x20), f64(x))); // Zahl mit ihrer Einheit davor
const NONE = 0xffffffff;

/* ---------------- Verbunddatei ---------------- */

/** Verbunddatei mit einem Strom. scatter: Sektoren in umgekehrter Reihenfolge */
function compound(data, { name = 'VisioDocument', scatter = false, fat: change } = {}) {
  const S = 512, n = Math.ceil(data.length / S);
  let tables = 1;
  while (tables * 128 < tables + 1 + n) tables++;
  const all = tables + 1 + n, fat = Array(tables * 128).fill(NONE), place = (i) => tables + 1 + (scatter ? n - 1 - i : i), out = Buffer.alloc((all + 1) * S);
  if (tables > 109) throw new Error('Probe zu groß');
  for (let i = 0; i < tables; i++) fat[i] = 0xfffffffd;
  fat[tables] = 0xfffffffe;
  for (let i = 0; i < n; i++) {
    fat[place(i)] = i + 1 < n ? place(i + 1) : 0xfffffffe;
    data.copy(out, (place(i) + 1) * S, i * S, Math.min(data.length, (i + 1) * S));
  }
  change?.(fat, place);
  cat(u8(0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1), Buffer.alloc(16), u16(0x3e, 3, 0xfffe, 9, 6), Buffer.alloc(10), u32(tables, tables, 0, 4096, 0xfffffffe, 0, 0xfffffffe, 0), u32(...Array.from({ length: 109 }, (_, i) => (i < tables ? i : NONE)))).copy(out, 0);
  u32(...fat).copy(out, S);
  const entry = (at, title, kind, start, size) => {
    wide(title).copy(out, at);
    out.writeUInt16LE(title.length * 2 + 2, at + 64);
    out[at + 66] = kind;
    out.writeUInt32LE(start, at + 116);
    out.writeUInt32LE(size, at + 120);
  };
  entry((tables + 1) * S, 'Root Entry', 5, 0xfffffffe, 0);
  entry((tables + 1) * S + 128, name, 2, place(0), data.length);
  return out;
}

/** Packt wie Visio: Verweise auf bis zu 18 schon geschriebene Byte in einem Ring von 4096 */
function pack(b) {
  const out = [];
  for (let i = 0; i < b.length;) {
    const at = out.push(0) - 1;
    for (let bit = 1; bit < 256 && i < b.length; bit <<= 1) {
      let best = 0, from = 0;
      for (let p = Math.max(0, i - 200); p < i; p++) {
        let n = 0;
        while (n < 18 && i + n < b.length && b[p + n] === b[i + n]) n++;
        if (n > best) [best, from] = [n, p];
      }
      if (best < 3) {
        out[at] |= bit;
        out.push(b[i++]);
      } else {
        const ring = (from - 18) & 4095;
        out.push(ring & 255, ((ring >> 4) & 0xf0) | (best - 3));
        i += best;
      }
    }
  }
  return Buffer.from(out);
}

/* ---------------- Datensätze ---------------- */

const EIGHT = [0x71, 0x70, 0x6b, 0x6a, 0x69, 0x66, 0x65, 0x2c], FOUR = [0x64, 0x65, 0x66, 0x69, 0x6a, 0x6b, 0x6f, 0x71, 0x92, 0xa9, 0xb4, 0xb6, 0xb9, 0xc7];
const LIST = [0x65, 0x66, 0x69, 0x6a, 0x6c, 0x6f];

// Ein Datensatz: Art, Angaben, Kinder. Die Kennung ist beliebig, order nennt die Reihenfolge der Kinder.
const rec = (type, data, kids = [], more = {}) => ({ type, data, kids, ...more });

/** Baut die Datei. masters: [{ name, tags, page, shapes: [{ kind, data, kids }] }], version 6 oder 11, packed: gepackt, lists: Unterlisten als eigene Teilströme */
function vss({ masters, version = 11, packed = false, lists = false, faces = [], styles = [], texts = [], colors = [], stream = (b) => b, ...file }) {
  const text = (s) => (version === 6 ? Buffer.from(s + '\0', 'latin1') : wide(s + '\0'));
  const parts = [Buffer.alloc(0x40)];
  let end = 0x40;
  const store = (b) => {
    const raw = packed ? pack(cat(u32(0), b)) : b, at = end; // Gepacktes hat vorn vier Byte mehr
    parts.push(raw);
    end += raw.length;
    return { at, length: raw.length };
  };
  const pointer = (type, b, format) => {
    const p = store(b);
    return cat(u32(type, 0, p.at, p.length), u16(format | (packed ? 2 : 0)));
  };
  // Zeigerliste hinter den eigenen Angaben eines Teilstroms, dessen erste vier Byte auf sie zeigen
  const list = (entries, order = [], head = Buffer.alloc(8)) => {
    const h = Buffer.from(head);
    h.writeUInt32LE(h.length + 4, 0);
    return cat(h, u32(order.length, entries.length, 0), entries, order.length > 1 ? u32(...order) : []);
  };
  const EMPTY = Buffer.alloc(18);
  const bytes = (d) => (typeof d === 'function' ? d({ text, version }) : d);
  const headed = (d, order, type) => {
    const b = Buffer.from(bytes(d).length < 8 ? cat(bytes(d), Buffer.alloc(8 - bytes(d).length)) : bytes(d));
    if (!order.length && !LIST.includes(type)) return b;
    b.writeUInt32LE(b.length - 8, 0);
    b.writeUInt32LE(order.length * 4, 4);
    return cat(b, u32(...order));
  };
  // Folge von Datensätzen mit Ebenen und den Abständen der jeweiligen Fassung
  const chunks = (root) => {
    const out = [];
    const walk = (r, level, id) => {
      const order = r.order || [], listed = order.length, data = level === 0 || listed ? headed(r.data, order, r.type) : bytes(r.data), t = r.type;
      let gap = listed || EIGHT.includes(t) ? 8 : 0;
      if (version >= 11) {
        if (listed || level === 3) gap += 4;
        if (FOUR.includes(t) && gap !== 12 && gap !== 4) gap += 4;
      }
      if ([0xc9, 0x2d, 0xd1].includes(t)) gap = 0;
      out.push(u32(t, r.id ?? id, listed, data.length), u16(level), u8(0), data, Buffer.alloc(gap));
      r.kids.forEach((k, i) => walk(k, level + 1, i + 1));
    };
    walk(root, 0, 0);
    return cat(out);
  };
  // Dasselbe als Zeigerlisten: Die Kennung eines Kinds ist sein Platz in der Liste
  const tree = (r) => {
    const slots = [];
    r.kids.forEach((k, i) => (slots[k.id ?? i + 1] = k));
    const entries = Array.from(slots, (k) => (!k ? EMPTY : k.raw ? pointer(k.type, k.raw, 0x40) : LIST.includes(k.type) || k.kids.length ? pointer(k.type, tree(k), LIST.includes(k.type) ? 0 : 0x50) : pointer(k.type, bytes(k.data), 0x40)));
    return list(entries, r.order, bytes(r.data).length < 8 ? Buffer.alloc(8) : bytes(r.data));
  };
  const stencil = (m) => {
    const slots = [pointer(0x0a, text(m.prompt || ''), 0x40), pointer(0x0a, text(m.tags || ''), 0x40)];
    const page = rec(0x46, Buffer.alloc(60), m.page || []);
    slots.push(pointer(0x46, lists ? tree(page) : chunks(page), lists ? 0x50 : 0xd0));
    for (const s of m.shapes) {
      const asList = lists || s.type === 0x4e;
      slots[s.id] = pointer(s.type, asList ? tree(s) : chunks(s), asList ? 0x50 : 0xd0);
    }
    return list(Array.from(slots, (x) => x || EMPTY), m.order);
  };
  const all = masters.map((m) => m.name).concat(texts);
  const names = pointer(0x32, list(all.map((n) => pointer(0x33, cat(u32(0), text(n)), 0x40))), 0x50);
  // Platz 0 ist frei: Schablone i hat die Kennung i + 1 (oder id)
  const slots = [], ids = [];
  masters.forEach((m, i) => {
    const id = m.id ?? i + 1;
    slots[id] = pointer(0x1e, m.raw ? m.raw({ list, pointer, store }) : stencil(m), 0x50);
    ids.push(cat(u32(i, 0, id), u8(0)));
  });
  slots.push(pointer(0xc9, cat(u32(ids.length), ids), 0x40));
  const stencils = pointer(0x1d, list(Array.from(slots, (x) => x || EMPTY), file.order), 0x50);
  const font = rec(0xd8, Buffer.alloc(8), faces.map(([id, n]) => rec(0xd7, cat(Buffer.alloc(version === 6 ? 6 : 4), text(n), Buffer.alloc(80)), [], { id })));
  const look = rec(0x1a, Buffer.alloc(8), styles.map(([id, kids, up = [NONE, NONE, NONE]]) => rec(0x4a, cat(Buffer.alloc(34), u32(up[0]), Buffer.alloc(4), u32(up[1]), Buffer.alloc(4), u32(up[2]), Buffer.alloc(8)), kids, { id })));
  const root = [names, stencils, pointer(0x16, cat(u8(0, 0, colors.length, 0), colors.map((c) => u8(...c, 0))), 0x40), pointer(0xd8, chunks(font), 0xd0), pointer(0x1a, chunks(look), 0xd0)];
  const top = pointer(0x14, list(root), 0x50), out = cat(parts, Buffer.alloc(Math.max(0, 4200 - end)));
  out[0x1a] = version;
  top.copy(out, 0x24);
  return compound(stream(out), file);
}

/* ---------------- Bausteine einer Form ---------------- */

const head = ({ up = NONE, master = NONE, part = NONE, line = NONE, fill = NONE, text = NONE }) => cat(Buffer.alloc(10), u32(up), Buffer.alloc(4), u32(master), Buffer.alloc(4), u32(part), Buffer.alloc(4), u32(fill), Buffer.alloc(4), u32(line), Buffer.alloc(4), u32(text));
const place = (x, y, w, h, { angle = 0, flipX = 0, flipY = 0 } = {}) => rec(0x9b, cat(val(x, y, w, h, w / 2, h / 2, angle), u8(flipX, flipY)));
const rgb = (c) => [1, 3, 5].map((i) => parseInt(c.slice(i, i + 2), 16));
const fill = (front, back = '#ffffff', pattern = 1, clear = 0) => rec(0x86, u8(1, ...rgb(front), clear, 1, ...rgb(back), 0, pattern));
const line = (color, weight = 0.01, pattern = 1, round = 0) => rec(0x85, cat(val(weight), u8(1, ...rgb(color), 0, pattern), val(round), u8(0, 0, 0)));
const ROW = { move: 0x8a, line: 0x8b, arc: 0x8c, ellipse: 0x8f, oval: 0x90 };
const row = (kind, ...v) => rec(ROW[kind], cat(val(...v)));
const outline = (rows, flags = 0, more) => rec(0x6c, Buffer.alloc(8), [rec(0x89, u8(flags)), ...rows], more);
const box = (w, h, flags) => outline([row('move', 0, 0), row('line', w, 0), row('line', w, h), row('line', 0, h), row('line', 0, 0)], flags);
const shape = (id, kids, more = {}) => ({ type: more.type || 0x48, id, data: head(more), kids, order: more.order || [] });
const children = (...ids) => rec(0x65, Buffer.alloc(8), ids.map((id) => rec(0x9d, u32(id))));
// Text mit Abschnitten: chars [[Länge, Schrift, Farbe, Stil, Größe]], paras [[Länge, Ausrichtung]]
const words = (s, chars = [], paras = []) => [
  rec(0x0e, ({ text }) => cat(Buffer.alloc(8), text(s))),
  ...(chars.length ? [rec(0x69, Buffer.alloc(8), chars.map(([n, font, color, style, size]) => rec(0x94, cat(u32(n), u16(font), u8(0, ...rgb(color), 0, style, 0, 0, 0, 0, 0, 0x20), f64(size), u8(0, 0, 0)))))] : []),
  ...(paras.length ? [rec(0x6a, Buffer.alloc(8), paras.map(([n, align]) => rec(0x95, cat(u32(n), Buffer.alloc(54), u8(align, 0, 0)))))] : []),
];

/* ---------------- Metadateien ---------------- */

const emr = (type, ...data) => {
  const b = cat(data), pad = Buffer.alloc((4 - (b.length % 4)) % 4);
  return cat(u32(type, 8 + b.length + pad.length), b, pad);
};
/** EMF aus Datensätzen, 1000 mal 500 Punkte groß */
function emf(records, w = 1000, h = 500) {
  const body = cat(records, emr(14, u32(0, 16, 20)));
  // 100 Punkte je Zentimeter: Rahmen in Hundertstel Millimetern ist zehnmal so groß
  return cat(u32(1, 108), i32(0, 0, w - 1, h - 1, 0, 0, w * 10, h * 10), u32(0x464d4520, 0x10000, 108 + body.length, records.length + 2), u16(9, 0), u32(0, 0, 0), i32(4000, 4000, 400, 400), Buffer.alloc(20), body);
}
/** Datensatz mit EMF+-Anweisungen */
const plus = (...list) => {
  const b = cat(list);
  return emr(70, u32(b.length + 4, 0x2b464d45), b);
};
const cmd = (type, flags, ...data) => {
  const b = cat(data), pad = Buffer.alloc((4 - (b.length % 4)) % 4);
  return cat(u16(type, flags), u32(12 + b.length + pad.length, b.length + pad.length), b, pad);
};

module.exports = { u8, u16, i16, u32, i32, f32, f64, cat, wide, val, NONE, compound, pack, rec, vss, head, place, fill, line, row, outline, box, shape, children, words, emr, emf, plus, cmd };
