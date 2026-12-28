// Windows-Metadateien (EMF und EMF+) als Umrisse: Viele Hersteller legen die Geräte in Visio-Schablonen als solche ab. Aufgerufen von stencil-svg.js.
// Die Datei gilt als feindlich: Jeder Zugriff geht über Leser, die am Ende des Datensatzes werfen, jede Zahl wird geprüft, und jeder Schritt zählt
// über spend und part gegen das Budget der Schablone. Hinaus gehen nur Zahlen, selbst gebaute Farben und Text, der später maskiert wird.
//
// EMF+ steht in Kommentaren einer gewöhnlichen EMF-Datei. Gibt es sie („Dual“), zählen nur sie; einfache Datensätze gelten dann allein zwischen
// GetDC und dem nächsten EMF+-Kommentar. Formenpakete enthalten nur Vektorgrafik: Pixelbilder entfallen mit Hinweis. Ausnahme sind Verläufe, die
// Programme als kleine Pixelfläche ablegen: Lässt sie sich gut als gerader Verlauf beschreiben, entsteht einer.

const MAX_RECORD = 32 * 1024 * 1024, MAX_POINTS = 200000, MAX_NESTED = 3, MAX_STATES = 200, MAX_OBJECTS = 20000, MAX_CLIPS = 12, MAX_FAR = 1e9;
const KAPPA = 0.5522847498307936, SIGNATURE = 0x464d4520, PLUS = 0x2b464d45;
const ID = [1, 0, 0, 1, 0, 0];

class Broken extends Error {}
const mul = (a, b) => [a[0] * b[0] + a[2] * b[1], a[1] * b[0] + a[3] * b[1], a[0] * b[2] + a[2] * b[3], a[1] * b[2] + a[3] * b[3], a[0] * b[4] + a[2] * b[5] + a[4], a[1] * b[4] + a[3] * b[5] + a[5]];
const at = (m, x, y) => [m[0] * x + m[2] * y + m[4], m[1] * x + m[3] * y + m[5]];
const det = (m) => m[0] * m[3] - m[1] * m[2];
const scaleOf = (m) => Math.sqrt(Math.abs(det(m)));
const share = (v) => Math.max(0, Math.min(1, v));
const hex = (r, g, b) => '#' + [r, g, b].map((v) => Math.max(0, Math.min(255, Math.round(v))).toString(16).padStart(2, '0')).join('');
const argb = (v) => ({ color: hex((v >>> 16) & 255, (v >>> 8) & 255, v & 255), clear: 1 - (v >>> 24) / 255 });
const bgr = (v) => hex(v & 255, (v >>> 8) & 255, (v >>> 16) & 255);
const rgbOf = (c) => [1, 3, 5].map((i) => parseInt(c.slice(i, i + 2), 16));
function blend(a, b, t) {
  const x = rgbOf(a.color), y = rgbOf(b.color);
  return { color: hex(...x.map((v, i) => v + (y[i] - v) * t)), clear: a.clear + (b.clear - a.clear) * t };
}

/** Beginnt der Inhalt wie eine EMF-Datei? */
export function isEmf(b) {
  if (!(b?.length >= 88)) return false;
  const v = new DataView(b.buffer, b.byteOffset, b.length);
  return v.getUint32(0, true) === 1 && v.getUint32(40, true) === SIGNATURE;
}

// Liest einen Ausschnitt der Reihe nach. Über das Ende hinaus wirft er, unsinnige Zahlen ebenso.
class Reader {
  constructor(view, pos, end) {
    Object.assign(this, { v: view, p: pos, end });
  }

  need(n) {
    if (!(n >= 0) || this.p + n > this.end) throw new Broken();
    const p = this.p;
    this.p += n;
    return p;
  }

  u8() { return this.v.getUint8(this.need(1)); }
  u16() { return this.v.getUint16(this.need(2), true); }
  i16() { return this.v.getInt16(this.need(2), true); }
  u32() { return this.v.getUint32(this.need(4), true); }
  i32() { return this.v.getInt32(this.need(4), true); }
  f32() {
    const n = this.v.getFloat32(this.need(4), true);
    if (!(Math.abs(n) < MAX_FAR)) throw new Broken();
    return n;
  }

  floats(n) {
    if (n * 4 > this.end - this.p) throw new Broken();
    return Array.from({ length: n }, () => this.f32());
  }

  count(size, max = MAX_POINTS) {
    const n = this.u32();
    if (n > max || n * size > this.end - this.p) throw new Broken();
    return n;
  }

  part(n) { return new Reader(this.v, this.need(n), this.p); }
  get rest() { return this.end - this.p; }
}

/* ---------------- Umrisse ---------------- */

// Baut Teilpfade in fertigen Koordinaten. Ein Stück ist [Ende] (gerade) oder [Griff, Griff, Ende].
class Outline {
  constructor(part) {
    Object.assign(this, { list: [], now: null, part });
  }

  move(p) {
    if (!(Math.abs(p[0]) < MAX_FAR && Math.abs(p[1]) < MAX_FAR)) throw new Broken();
    this.now = null;
    this.from = p;
    return this;
  }

  seg(s) {
    this.part(1);
    for (const p of s) if (!(Math.abs(p[0]) < MAX_FAR && Math.abs(p[1]) < MAX_FAR)) throw new Broken();
    if (!this.now) {
      if (!this.from) throw new Broken();
      this.now = { from: this.from, segs: [], closed: false, fill: true, line: true };
      this.list.push(this.now);
    }
    this.now.segs.push(s);
    this.from = s.at(-1);
  }

  line(p) { this.seg([p]); }
  curve(a, b, c) { this.seg([a, b, c]); }
  close() {
    if (!this.now) return;
    this.now.closed = true;
    this.from = this.now.from;
    this.now = null;
  }

  poly(pts, closed) {
    if (pts.length < 2) return this;
    this.move(pts[0]);
    for (const p of pts.slice(1)) this.line(p);
    if (closed) this.close();
    return this;
  }

  beziers(pts) {
    for (let i = 0; i + 2 < pts.length; i += 3) this.curve(pts[i], pts[i + 1], pts[i + 2]);
    return this;
  }
}

// Bogen einer Ellipse im Rechteck, Winkel im Bogenmaß von der x-Achse zur y-Achse
function arcOf(x, y, w, h, start, sweep) {
  const cx = x + w / 2, cy = y + h / 2, rx = w / 2, ry = h / 2, n = Math.max(1, Math.ceil(Math.abs(sweep) / (Math.PI / 2) - 1e-9)), step = sweep / n, k = (4 / 3) * Math.tan(step / 4);
  const p = (a) => [cx + rx * Math.cos(a), cy + ry * Math.sin(a)], out = [];
  for (let i = 0; i < n; i++) {
    const a = start + i * step, b = a + step;
    out.push([cx + rx * (Math.cos(a) - k * Math.sin(a)), cy + ry * (Math.sin(a) + k * Math.cos(a))], [cx + rx * (Math.cos(b) + k * Math.sin(b)), cy + ry * (Math.sin(b) - k * Math.cos(b))], p(b));
  }
  return { from: p(start), pts: out };
}

const boxOf = (paths) => {
  const b = [Infinity, Infinity, -Infinity, -Infinity];
  for (const p of paths) {
    for (const q of [p.from, ...p.segs.flat()]) {
      if (q[0] < b[0]) b[0] = q[0];
      if (q[1] < b[1]) b[1] = q[1];
      if (q[0] > b[2]) b[2] = q[0];
      if (q[1] > b[3]) b[3] = q[1];
    }
  }
  return b;
};

/* ---------------- Verläufe aus kleinen Pixelflächen ---------------- */

const FLAT = 9; // mittlere Abweichung in Farbstufen, bis zu der eine Pixelfläche als gerader Verlauf gilt

/** Beschreibt eine Pixelfläche als geraden Verlauf: { stops, line } in Anteilen der Fläche (0 bis 1, y nach unten) oder null */
export function gradientOf(w, h, pixel) {
  const nx = Math.min(w, 24), ny = Math.min(h, 24), list = [];
  for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) list.push([(i + 0.5) / nx, (j + 0.5) / ny, pixel(Math.floor(((i + 0.5) * w) / nx), Math.floor(((j + 0.5) * h) / ny))]);
  const mean = [0, 1, 2].map((c) => list.reduce((s, p) => s + p[2][c], 0) / list.length);
  // Steigung je Farbe in x und y (kleinste Quadrate auf einem regelmäßigen Raster), daraus die Richtung mit der größten Änderung
  const sxx = list.reduce((s, p) => s + (p[0] - 0.5) ** 2, 0), syy = list.reduce((s, p) => s + (p[1] - 0.5) ** 2, 0);
  const gx = mean.map((m, c) => (sxx ? list.reduce((s, p) => s + (p[0] - 0.5) * (p[2][c] - m), 0) / sxx : 0)), gy = mean.map((m, c) => (syy ? list.reduce((s, p) => s + (p[1] - 0.5) * (p[2][c] - m), 0) / syy : 0));
  const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2], angle = 0.5 * Math.atan2(2 * dot(gx, gy), dot(gx, gx) - dot(gy, gy)), dir = [Math.cos(angle), Math.sin(angle)];
  const reach = (Math.abs(dir[0]) + Math.abs(dir[1])) / 2, bins = Math.max(1, Math.min(8, Math.max(nx, ny))), sums = Array.from({ length: bins }, () => [0, 0, 0, 0]);
  const where = (p) => ((p[0] - 0.5) * dir[0] + (p[1] - 0.5) * dir[1]) / (2 * reach) + 0.5, binOf = (p) => Math.max(0, Math.min(bins - 1, Math.floor(where(p) * bins)));
  for (const p of list) {
    const s = sums[binOf(p)];
    for (let c = 0; c < 3; c++) s[c] += p[2][c];
    s[3]++;
  }
  let off = 0;
  for (const p of list) {
    const s = sums[binOf(p)];
    for (let c = 0; c < 3; c++) off += (p[2][c] - s[c] / s[3]) ** 2;
  }
  if (Math.sqrt(off / (list.length * 3)) > FLAT) return null;
  const stops = sums.map((s, i) => s[3] && { at: bins === 1 ? 0 : i / (bins - 1), color: hex(s[0] / s[3], s[1] / s[3], s[2] / s[3]), clear: 0 }).filter(Boolean);
  if (stops.every((s) => rgbOf(s.color).every((v, c) => Math.abs(v - mean[c]) < 3))) return { color: hex(...mean), clear: 0 };
  // Die Farbe eines Abschnitts gilt für seine Mitte
  const r = reach * (1 - 1 / bins);
  return { stops, line: [[0.5 - dir[0] * r, 0.5 - dir[1] * r], [0.5 + dir[0] * r, 0.5 + dir[1] * r]] };
}

// Unkomprimierte Pixelfläche mit 24 oder 32 Bit je Punkt; andere null
function pixelsOf(r, header, bits) {
  if (header.need(40) === undefined) return null;
  const p = header.p - 40, v = r.v, w = v.getInt32(p + 4, true), hh = v.getInt32(p + 8, true), h = Math.abs(hh), bpp = v.getUint16(p + 14, true);
  if (v.getUint32(p, true) < 40 || !(w > 0 && h > 0 && w <= 8192 && h <= 8192) || (bpp !== 24 && bpp !== 32) || v.getUint32(p + 16, true) !== 0) return null;
  const row = Math.floor((w * bpp + 31) / 32) * 4, start = bits.need(row * h), step = bpp / 8;
  return { w, h, pixel: (x, y) => {
    const q = start + (hh > 0 ? h - 1 - y : y) * row + x * step;
    return [v.getUint8(q + 2), v.getUint8(q + 1), v.getUint8(q)];
  } };
}

/* ---------------- Abspielen ---------------- */

const JOIN = ['miter', 'bevel', 'round', 'miter'], CAP = { 0: 'butt', 1: 'square', 2: 'round' };
const DASHES = { 1: [3, 1], 2: [1, 1], 3: [3, 1, 1, 1], 4: [3, 1, 1, 1, 1, 1] };
const UNIT = { 2: () => 1, 3: (d) => d / 72, 4: (d) => d, 5: (d) => d / 300, 6: (d) => d / 25.4 };

class Player {
  // frame: Rahmen der Datei in Gerätepunkten. place: Matrix von Gerätepunkten ins Ziel.
  constructor(view, start, end, place, hooks, depth) {
    Object.assign(this, { v: view, start, end, place, ...hooks, depth, plus: false, dc: true, cut: 0, dots: 96 });
    this.sheet = [[0, 1], [2, 1], [2, 3], [0, 3]].map(([x, y]) => at(place, hooks.frame[x], hooks.frame[y]));
    this.classic();
    this.p = { world: ID, page: 1, clip: this.base, objects: new Map(), saved: new Map(), open: null };
  }

  classic() {
    this.g = { world: ID, mode: 1, wo: [0, 0], we: [1, 1], vo: [0, 0], ve: [1, 1], pos: [0, 0], pen: { color: '#000000', width: 0 }, brush: { color: '#ffffff', clear: 0 }, font: null, rule: 'evenodd', rop: 13, ink: '#000000', back: '#ffffff', align: 0, ccw: true, clip: this.base };
    this.stack = [];
    this.objects = new Map();
    this.path = null;
    this.done = null;
  }

  add(item) {
    if (item.paths && !item.paths.length) return;
    const { fill, stroke } = item, far = (v) => !(Math.abs(v) < MAX_FAR);
    if ((stroke && (far(stroke.width) || stroke.dash?.some(far))) || fill?.line?.flat().some(far) || fill?.disc?.some(far) || item.at?.some(far) || item.dir?.some(far)) throw new Broken();
    this.out({ ...item, clip: item.clip });
  }

  clipTo(old, paths, rule, m = 'and') {
    if (m === 'set') old = this.outer;
    let n = old, depth = 0;
    for (; n; n = n.up) depth++;
    if (depth >= MAX_CLIPS) {
      this.lacks.add('clip');
      return old;
    }
    if (m === 'not') {
      const far = 1e6;
      paths = [{ from: [-far, -far], segs: [[[far, -far]], [[far, far]], [[-far, far]]], closed: true }, ...paths];
      rule = 'evenodd';
    }
    return { paths, rule, box: m === 'not' ? null : boxOf(paths), up: old || null };
  }

  run() {
    let at = this.start, n = 0;
    while (at + 8 <= this.end) {
      const type = this.v.getUint32(at, true), size = this.v.getUint32(at + 4, true);
      if (size < 8 || size > MAX_RECORD || at + size > this.end) throw new Broken();
      this.spend(1 + size / 32);
      if (type === 14) return;
      const r = new Reader(this.v, at + 8, at + size);
      r.start = at;
      try {
        if (type === 70 && size >= 16 && this.v.getUint32(at + 12, true) === PLUS) this.comment(new Reader(this.v, at + 16, Math.min(at + size, at + 12 + this.v.getUint32(at + 8, true))));
        else if (type !== 1 && (!this.plus || this.dc)) this.record(type, r);
      } catch (e) {
        // Ein beschädigter Datensatz fehlt, der Rest gilt
        if (!(e instanceof Broken || e instanceof RangeError)) throw e;
        this.lacks.add('broken');
      }
      at += size;
      n++;
    }
    if (!n) throw new Broken();
  }

  /* ---- Gewöhnliche Datensätze ---- */

  get view() {
    const g = this.g;
    if (g.fresh) return g.fresh;
    let sx = 1, sy = 1;
    if (g.mode >= 7) {
      sx = g.ve[0] / g.we[0];
      sy = g.ve[1] / g.we[1];
      if (g.mode === 7) {
        const s = Math.min(Math.abs(sx), Math.abs(sy));
        sx = Math.sign(sx) * s;
        sy = Math.sign(sy) * s;
      }
    } else if (g.mode > 1) {
      const u = { 2: 0.1 / 25.4, 3: 0.01 / 25.4, 4: 0.01, 5: 0.001, 6: 1 / 1440 }[g.mode] || 0;
      sx = u * this.dpi[0];
      sy = -u * this.dpi[1];
    }
    if (!Number.isFinite(sx) || !Number.isFinite(sy)) throw new Broken();
    g.fresh = mul(mul(this.place, [sx, 0, 0, sy, g.vo[0] - g.wo[0] * sx, g.vo[1] - g.wo[1] * sy]), g.world);
    return g.fresh;
  }

  outline() { return new Outline(this.part); }

  // In einer Pfadklammer wächst der Pfad, sonst wird gleich gezeichnet
  shape(build, fill = true) {
    const o = this.path || this.outline();
    build(o);
    if (!this.path) this.paint(o.list, fill, true);
  }

  paint(paths, fill, line) {
    const g = this.g, pen = line ? g.pen : null, brush = fill ? g.brush : null;
    if (g.rop === 11 || (!pen && !brush)) return;
    const m = this.view, width = pen && Math.max(pen.width * (pen.cosmetic ? scaleOf(this.place) : scaleOf(m)), scaleOf(this.place) * 0.5);
    this.add({ paths, rule: g.rule, clip: g.clip, fill: brush, stroke: pen && { ...pen, clear: 0, width, dash: pen.dash || null } });
  }

  record(type, r) {
    const g = this.g, pt = () => at(this.view, r.i32(), r.i32()), small = () => at(this.view, r.i16(), r.i16());
    const points = (p, n) => {
      this.spend(n);
      return Array.from({ length: n }, p);
    };
    const set = (more) => Object.assign(g, more, { fresh: null });
    switch (type) {
      case 9: return void set({ we: [r.i32(), r.i32()] });
      case 10: return void set({ wo: [r.i32(), r.i32()] });
      case 11: return void set({ ve: [r.i32(), r.i32()] });
      case 12: return void set({ vo: [r.i32(), r.i32()] });
      case 17: return void set({ mode: r.u32() });
      case 31: case 32: {
        const k = type === 31 ? 've' : 'we', [a, b, c, d] = [r.i32(), r.i32(), r.i32(), r.i32()];
        if (!a || !b || !c || !d) return undefined;
        return void set({ [k]: [(g[k][0] * a) / b, (g[k][1] * c) / d] });
      }
      case 35: return void set({ world: r.floats(6) });
      case 36: {
        const m = r.floats(6), how = r.u32();
        return void set({ world: how === 1 ? ID : how === 2 ? mul(g.world, m) : how === 3 ? mul(m, g.world) : how === 4 ? m : g.world });
      }
      case 33:
        if (this.stack.length < MAX_STATES) this.stack.push({ ...g });
        else this.lost = (this.lost || 0) + 1;
        return undefined;
      case 34: {
        const n = r.i32();
        if (this.lost > 0 && n === -1) return void this.lost--;
        const i = n < 0 ? this.stack.length + n : n - 1;
        if (i < 0 || i >= this.stack.length) return undefined;
        this.g = this.stack[i];
        this.stack.length = i;
        return undefined;
      }
      case 19: return void (g.rule = r.u32() === 2 ? 'nonzero' : 'evenodd');
      case 20: return void (g.rop = r.u32());
      case 22: return void (g.align = r.u32());
      case 24: return void (g.ink = bgr(r.u32()));
      case 25: return void (g.back = bgr(r.u32()));
      case 57: return void (g.ccw = r.u32() !== 2);

      /* Stifte, Pinsel, Schriften */
      case 38: {
        const id = r.u32(), style = r.u32(), width = Math.abs(r.i32());
        r.i32();
        return this.keep(id, { pen: this.penOf(width > 1 && (style & 15) < 5 ? 0 : style, width, bgr(r.u32()), !width) }); // Striche nur an dünnen Stiften
      }
      case 95: {
        const id = r.u32();
        r.need(16);
        const style = r.u32(), width = r.u32(), how = r.u32(), color = bgr(r.u32());
        r.u32();
        const n = r.count(4, 64), own = Array.from({ length: n }, () => r.u32()), solid = !(style & 0x10000);
        const pen = this.penOf(style, width, color, solid);
        if (pen && (style & 15) === 7 && n && own.some(Boolean)) pen.dash = own.map((v) => (width > 0 ? v / width : v));
        if (pen) pen.cap = { 0: 'round', 0x100: 'square', 0x200: 'butt' }[style & 0xf00] || 'round';
        if (pen) pen.join = { 0: 'round', 0x1000: 'bevel', 0x2000: 'miter' }[style & 0xf000] || 'round';
        return this.keep(id, { pen: how === 1 ? null : pen });
      }
      case 39: {
        const id = r.u32(), how = r.u32(), color = bgr(r.u32());
        return this.keep(id, { brush: how === 1 ? null : { color, clear: 0 }, rough: how > 1 });
      }
      case 93: case 94: return this.keep(r.u32(), { brush: null, image: true });
      case 82: {
        const id = r.u32(), [size, , turn] = [r.i32(), r.i32(), r.i32()];
        r.i32();
        const weight = r.i32(), italic = r.u8() !== 0;
        r.need(7);
        let face = '';
        for (let i = 0; i < 32; i++) {
          const c = r.u16();
          if (!c) break;
          face += String.fromCharCode(c);
        }
        return this.keep(id, { font: { size: size < 0 ? -size : size / 1.15 || 12, turn: (turn / 1800) * Math.PI, bold: weight >= 600, italic, face } });
      }
      case 40: return void this.objects.delete(r.u32());
      case 37: {
        const id = r.u32(), o = id >= 0x80000000 ? this.stock(id - 0x80000000) : this.objects.get(id);
        if (!o) return undefined;
        if ('pen' in o) g.pen = o.pen;
        if ('brush' in o) {
          g.brush = o.brush;
          if (o.image) this.lacks.add('pattern');
          if (o.rough) this.lacks.add('pattern');
        }
        if ('font' in o) g.font = o.font;
        return undefined;
      }

      /* Umrisse */
      case 27: {
        const p = [r.i32(), r.i32()];
        g.pos = p;
        if (this.path) this.path.move(at(this.view, ...p));
        return undefined;
      }
      case 54: {
        const from = g.pos, to = [r.i32(), r.i32()];
        g.pos = to;
        return this.shape((o) => {
          if (!this.path || !o.from) o.move(at(this.view, ...from));
          o.line(at(this.view, ...to));
        }, false);
      }
      case 2: case 3: case 4: case 5: case 6: case 85: case 86: case 87: case 88: case 89: {
        r.need(16);
        const wide = type < 80, kind = wide ? type : type - 83, n = r.count(wide ? 8 : 4), raw = points(() => (wide ? [r.i32(), r.i32()] : [r.i16(), r.i16()]), n), pts = raw.map((p) => at(this.view, ...p));
        if (!n) return undefined;
        const from = g.pos;
        if (kind === 5 || kind === 6) g.pos = raw.at(-1);
        return this.shape((o) => {
          if (kind === 5 || kind === 6) {
            if (!this.path || !o.from) o.move(at(this.view, ...from));
            if (kind === 5) o.beziers(pts);
            else for (const p of pts) o.line(p);
          } else if (kind === 2) o.move(pts[0]).beziers(pts.slice(1));
          else o.poly(pts, kind === 3);
        }, kind === 3);
      }
      case 7: case 8: case 90: case 91: {
        r.need(16);
        const wide = type < 80, closed = type === 8 || type === 91, parts = r.count(4), total = r.count(wide ? 8 : 4), sizes = points(() => r.u32(), parts);
        if (sizes.reduce((a, b) => a + b, 0) > total) throw new Broken();
        return this.shape((o) => {
          for (const n of sizes) o.poly(points(wide ? pt : small, n), closed);
        }, closed);
      }
      case 56: case 92: {
        r.need(16);
        const n = r.count(type === 56 ? 9 : 5), raw = points(() => (type === 56 ? [r.i32(), r.i32()] : [r.i16(), r.i16()]), n), pts = raw.map((p) => at(this.view, ...p)), was = g.pos, kinds = Array.from({ length: n }, () => r.u8());
        if (n) g.pos = raw.at(-1);
        return this.shape((o) => {
          for (let i = 0; i < n; i++) {
            const k = kinds[i] & 6;
            if (k === 6) o.move(pts[i]);
            else {
              if (!o.from) o.move(at(this.view, ...was));
              if (k === 4) {
                if (i + 2 >= n) throw new Broken();
                o.curve(pts[i], pts[i + 1], pts[(i += 2)]);
              } else o.line(pts[i]);
              if (kinds[i] & 1) o.close();
            }
          }
        }, false);
      }
      case 42: case 43: case 44: {
        const [a, b, c, d] = [r.i32(), r.i32(), r.i32(), r.i32()], m = this.view;
        if (type === 43) return this.shape((o) => o.poly([[a, b], [c, b], [c, d], [a, d]].map((p) => at(m, ...p)), true));
        if (type === 42) {
          return this.shape((o) => {
            const e = arcOf(a, b, c - a, d - b, 0, 2 * Math.PI);
            o.move(at(m, ...e.from)).beziers(e.pts.map((p) => at(m, ...p))).close();
          });
        }
        const rx = Math.min(Math.abs(r.i32()), Math.abs(c - a)) / 2, ry = Math.min(Math.abs(r.i32()), Math.abs(d - b)) / 2;
        return this.shape((o) => this.roundRect(o, m, Math.min(a, c), Math.min(b, d), Math.abs(c - a), Math.abs(d - b), rx, ry));
      }
      case 45: case 46: case 47: case 55: {
        const [a, b, c, d, sx, sy, ex, ey] = Array.from({ length: 8 }, () => r.i32()), m = this.view, w = c - a, h = d - b, cx = a + w / 2, cy = b + h / 2;
        if (!w || !h) return undefined;
        const from = Math.atan2((sy - cy) / h, (sx - cx) / w), to = Math.atan2((ey - cy) / h, (ex - cx) / w), turn = 2 * Math.PI;
        let sweep = g.ccw ? -((((from - to) % turn) + turn) % turn) : (((to - from) % turn) + turn) % turn;
        if (!sweep) sweep = g.ccw ? -turn : turn;
        const e = arcOf(a, b, w, h, from, sweep), start = at(m, ...e.from), was = g.pos;
        if (type === 55) g.pos = e.pts.at(-1);
        return this.shape((o) => {
          if (type === 47) {
            o.move(at(m, cx, cy));
            o.line(start);
          } else if (type === 55) {
            if (!this.path || !o.from) o.move(at(m, ...was));
            o.line(start);
          }
          else o.move(start);
          o.beziers(e.pts.map((p) => at(m, ...p)));
          if (type === 46 || type === 47) o.close();
        }, type === 46 || type === 47);
      }

      case 41: {
        // Von der Stiftstelle zum Anfang des Bogens, dann der Bogen gegen den Uhrzeigersinn
        const [cx, cy, radius] = [r.i32(), r.i32(), r.u32()], a = (-r.f32() / 180) * Math.PI, turn = Math.max(-2 * Math.PI, Math.min(2 * Math.PI, (-r.f32() / 180) * Math.PI)), m = this.view, was = g.pos;
        const e = arcOf(cx - radius, cy - radius, 2 * radius, 2 * radius, a, turn);
        g.pos = e.pts.at(-1);
        return this.shape((o) => {
          if (!this.path || !o.from) o.move(at(m, ...was));
          o.line(at(m, ...e.from));
          o.beziers(e.pts.map((p) => at(m, ...p)));
        }, false);
      }

      /* Pfadklammer */
      case 59:
        this.path = this.outline();
        this.done = null;
        return undefined;
      case 60:
        this.done = this.path?.list || null;
        this.path = null;
        return undefined;
      case 61: return void this.path?.close();
      case 68:
        this.path = this.done = null;
        return undefined;
      case 62: case 63: case 64: {
        const paths = this.done;
        this.done = null;
        return paths ? this.paint(paths, type !== 64, type !== 62) : undefined;
      }

      /* Ausschnitt */
      case 67: {
        const how = r.u32(), paths = this.done;
        this.done = null;
        if (!paths) return undefined;
        const m = { 1: 'and', 4: 'not', 5: 'set' }[how];
        if (!m) return void this.lacks.add('clip');
        return void (g.clip = this.clipTo(g.clip, paths, g.rule, m));
      }
      case 29: case 30: {
        const [a, b, c, d] = [r.i32(), r.i32(), r.i32(), r.i32()], o = this.outline().poly([[a, b], [c, b], [c, d], [a, d]].map((p) => at(this.view, ...p)), true);
        return void (g.clip = this.clipTo(g.clip, o.list, 'nonzero', type === 29 ? 'not' : 'and'));
      }
      case 75: {
        const size = r.u32(), how = r.u32();
        if (!size) return void (g.clip = how === 5 ? this.outer : g.clip);
        r.need(8);
        const n = r.count(16, 4000), o = this.outline();
        r.need(20);
        for (let i = 0; i < n; i++) {
          const [a, b, c, d] = [r.i32(), r.i32(), r.i32(), r.i32()];
          o.poly([[a, b], [c, b], [c, d], [a, d]].map((p) => at(this.place, ...p)), true);
        }
        const m = { 1: 'and', 4: 'not', 5: 'set' }[how];
        if (!m) return void this.lacks.add('clip');
        return void (g.clip = this.clipTo(g.clip, o.list, 'nonzero', m));
      }

      /* Text */
      case 83: case 84: {
        r.need(28);
        const [x, y] = [r.i32(), r.i32()], n = r.u32(), off = r.u32(), flags = r.u32();
        if (flags & 2) { // Fläche hinter dem Text, oft auch ganz ohne Text
          const [a, b, c, d] = [r.i32(), r.i32(), r.i32(), r.i32()];
          if (c > a && d > b) this.add({ paths: this.outline().poly([[a, b], [c, b], [c, d], [a, d]].map((p) => at(this.view, ...p)), true).list, rule: 'nonzero', clip: g.clip, fill: { color: g.back, clear: 0 }, stroke: null });
        }
        if (!n) return undefined;
        if (n > 2000) return void this.lacks.add('text');
        const s = new Reader(this.v, r.start + off, r.end);
        let text = '';
        for (let i = 0; i < n; i++) text += String.fromCharCode(type === 84 ? s.u16() : s.u8());
        if (flags & 0x10) return void (text.trim() && this.lacks.add('text')); // nur Nummern in einer Schrift, keine Zeichen
        const from = g.align & 1 ? g.pos : [x, y];
        return this.write(text, from, g.font, this.view, g.ink, 0, g.clip, g.align);
      }

      /* Pixel */
      case 76: case 77: case 78: case 79: case 114: case 116: {
        r.need(16);
        const [x, y, w, h] = [r.i32(), r.i32(), r.i32(), r.i32()], rop = r.u32(), o = this.outline();
        if (type === 76 && (rop === 0xf00021 || rop === 0x42 || rop === 0xff0062)) {
          o.poly([[x, y], [x + w, y], [x + w, y + h], [x, y + h]].map((p) => at(this.view, ...p)), true);
          const fill = rop === 0x42 ? { color: '#000000', clear: 0 } : rop === 0xff0062 ? { color: '#ffffff', clear: 0 } : g.brush;
          return void (fill && w && h && this.add({ paths: o.list, rule: 'nonzero', clip: g.clip, fill, stroke: null }));
        }
        return rop === 0xaa0029 ? undefined : void this.lacks.add('picture');
      }
      case 80: return void this.lacks.add('picture');
      case 26: return void ((r.i32() || r.i32()) && g.clip && this.lacks.add('clip'));
      case 71: case 74: { // Bereich aus Rechtecken
        r.need(20);
        const f = type === 71 ? this.objects.get(r.u32())?.brush : g.brush;
        r.need(8);
        const n = r.count(1, 20000), o = this.outline();
        r.need(20);
        for (let i = 0; i < n; i++) {
          const [a, b, c, d] = [r.i32(), r.i32(), r.i32(), r.i32()];
          o.poly([[a, b], [c, b], [c, d], [a, d]].map((p) => at(this.view, ...p)), true);
        }
        return f ? this.add({ paths: o.list, rule: 'nonzero', clip: g.clip, fill: f, stroke: null }) : void this.lacks.add('part');
      }
      case 53: case 72: case 73: return void this.lacks.add('part');
      case 15: { // ein einzelner Punkt
        const [x, y] = [r.i32(), r.i32()], o = this.outline().poly([[x, y], [x + 1, y], [x + 1, y + 1], [x, y + 1]].map((p) => at(this.view, ...p)), true);
        return this.add({ paths: o.list, rule: 'nonzero', clip: g.clip, fill: { color: bgr(r.u32()), clear: 0 }, stroke: null });
      }
      case 96: case 97: return void this.lacks.add('text');
      case 108: {
        const [x, y] = [r.i32(), r.i32()], n = r.u32(), flags = r.u32();
        r.need(flags & 0x100 ? 12 : 28);
        if (!n) return undefined;
        if (n > 2000 || flags & 0x10) return void this.lacks.add('text');
        let text = '';
        for (let i = 0; i < n; i++) text += String.fromCharCode(flags & 0x200 ? r.u8() : r.u16());
        return this.write(text, g.align & 1 ? g.pos : [x, y], g.font, this.view, g.ink, 0, g.clip, g.align);
      }
      case 81: return this.stretched(r);
      case 118: return this.ramps(r);
      default: return undefined;
    }
  }

  keep(id, o) {
    if (this.objects.size >= MAX_OBJECTS && !this.objects.has(id)) throw new Broken();
    this.objects.set(id, o);
  }

  penOf(style, width, color, cosmetic) {
    const kind = style & 15;
    return kind === 5 ? null : { color, width: cosmetic ? 1 : width, cosmetic, dash: DASHES[kind] || null, cap: 'round', join: 'round' };
  }

  stock(n) {
    const solid = { 0: '#ffffff', 1: '#c0c0c0', 2: '#808080', 3: '#404040', 4: '#000000', 18: '#ffffff' }[n];
    if (solid) return { brush: { color: solid, clear: 0 } };
    if (n === 5) return { brush: null };
    if (n === 6 || n === 7 || n === 19) return { pen: this.penOf(0, 0, n === 6 ? '#ffffff' : '#000000', true) };
    if (n === 8) return { pen: null };
    return null;
  }

  roundRect(o, m, x, y, w, h, rx, ry) {
    const k = 1 - KAPPA, p = (a, b) => at(m, x + a, y + b);
    o.move(p(rx, 0));
    o.line(p(w - rx, 0));
    o.curve(p(w - rx * k, 0), p(w, ry * k), p(w, ry));
    o.line(p(w, h - ry));
    o.curve(p(w, h - ry * k), p(w - rx * k, h), p(w - rx, h));
    o.line(p(rx, h));
    o.curve(p(rx * k, h), p(0, h - ry * k), p(0, h - ry));
    o.line(p(0, ry));
    o.curve(p(0, ry * k), p(rx * k, 0), p(rx, 0));
    o.close();
  }

  stretched(r) {
    r.need(16);
    const [x, y, sx, sy, sw, sh] = Array.from({ length: 6 }, () => r.i32()), [oh, nh, ob, nb, , rop] = Array.from({ length: 6 }, () => r.u32()), w = r.i32(), h = r.i32(), g = this.g;
    if (rop === 0xaa0029 || !w || !h) return undefined;
    const slice = (o, n) => {
      if (o + n > r.end - r.start) throw new Broken();
      return new Reader(this.v, r.start + o, r.start + o + n);
    };
    const pic = rop === 0xcc0020 ? pixelsOf(r, slice(oh, nh), slice(ob, nb)) : null;
    // Der Ausschnitt muss im Bild liegen; die Zeilen zählen von unten
    if (!pic || sx < 0 || sy < 0 || sw <= 0 || sh <= 0 || sx + sw > pic.w || sy + sh > pic.h) return void this.lacks.add('picture');
    this.spend(600);
    const top = pic.h - sy - sh, fill = gradientOf(sw, sh, (i, j) => pic.pixel(sx + i, top + j));
    if (!fill) return void this.lacks.add('picture');
    const m = mul(this.view, [w, 0, 0, h, x, y]), o = this.outline().poly([[0, 0], [1, 0], [1, 1], [0, 1]].map((p) => at(m, ...p)), true);
    if (fill.stops) {
      fill.line = this.lineOf(m, fill.line);
      this.lacks.add('pattern');
    }
    return this.add({ paths: o.list, rule: 'nonzero', clip: g.clip, fill, stroke: null });
  }

  // Ein Verlauf zwischen zwei Punkten bleibt unter einer schiefen Matrix senkrecht zu seinen Farblinien, das Ziel wird deshalb neu berechnet
  lineOf(m, [a, b]) {
    const d = [b[0] - a[0], b[1] - a[1]], len = d[0] ** 2 + d[1] ** 2, D = det(m);
    if (!(len > 0) || !(Math.abs(D) > 1e-18)) throw new Broken();
    // f(x, y) = Anteil am Verlauf im eigenen Raum; hier ihre Steigung im Ziel
    const f = [d[0] / len, d[1] / len], grad = [(m[3] * f[0] - m[1] * f[1]) / D, (-m[2] * f[0] + m[0] * f[1]) / D], q = grad[0] ** 2 + grad[1] ** 2, from = at(m, ...a);
    if (!(q > 0)) throw new Broken();
    return [from, [from[0] + grad[0] / q, from[1] + grad[1] / q]];
  }

  ramps(r) {
    r.need(16);
    const nv = r.count(16, 20000), nt = r.u32(), mode = r.u32(), g = this.g;
    if (nt > 20000) throw new Broken();
    const v = Array.from({ length: nv }, () => ({ p: [r.i32(), r.i32()], c: { color: hex(r.u16() >> 8, r.u16() >> 8, r.u16() >> 8), clear: (r.u16(), 0) } })), take = () => {
      const x = v[r.u32()];
      if (!x) throw new Broken();
      return x;
    };
    this.spend(nv + nt * 4);
    for (let i = 0; i < nt; i++) {
      const o = this.outline(), m = this.view;
      if (mode === 2) {
        const t = [take(), take(), take()];
        o.poly(t.map((x) => at(m, ...x.p)), true);
        this.lacks.add('pattern');
        this.add({ paths: o.list, rule: 'nonzero', clip: g.clip, fill: blend(blend(t[0].c, t[1].c, 0.5), t[2].c, 1 / 3), stroke: null });
        continue;
      }
      const a = take(), b = take(), [x1, y1] = a.p, [x2, y2] = b.p;
      if (x1 === x2 || y1 === y2) continue;
      o.poly([[x1, y1], [x2, y1], [x2, y2], [x1, y2]].map((p) => at(m, ...p)), true);
      this.add({ paths: o.list, rule: 'nonzero', clip: g.clip, fill: { stops: [{ at: 0, ...a.c }, { at: 1, ...b.c }], line: this.lineOf(m, [a.p, mode === 1 ? [x1, y2] : [x2, y1]]) }, stroke: null });
    }
    return undefined;
  }

  // Text an seiner Grundlinie. align wie in GDI: 6 Mitte, 2 rechts; 0 oben, 8 unten, 24 Grundlinie
  write(text, [x, y], font, m, color, clear, clip, align = 24) {
    if (text.length > 200) {
      if (text.slice(200).trim()) this.lacks.add('text');
      text = text.slice(0, 200);
    }
    text = text.replace(/[\p{Cc}\p{Cf}\p{Cs}]/gu, ' ');
    if (!text.trim()) return;
    this.part(text.length);
    const f = font || { size: 12, turn: 0 }, down = [Math.sin(f.turn || 0), Math.cos(f.turn || 0)], drop = (align & 24) === 24 ? 0 : align & 8 ? -0.2 : 0.9;
    const o = at(m, x + down[0] * drop * f.size, y + down[1] * drop * f.size), along = [Math.cos(f.turn || 0), -Math.sin(f.turn || 0)];
    const dir = [m[0] * along[0] + m[2] * along[1], m[1] * along[0] + m[3] * along[1]], up = [m[0] * down[0] + m[2] * down[1], m[1] * down[0] + m[3] * down[1]], size = f.size * Math.hypot(...up);
    if (!(size > 0 && size < MAX_FAR)) throw new Broken();
    this.add({ glyphs: text, at: o, dir, flipped: dir[0] * up[1] - dir[1] * up[0] > 0, size, color, clear, clip, bold: !!f.bold, italic: !!f.italic, face: f.face || '', align: (align & 6) === 6 ? 'center' : align & 2 ? 'right' : 'left' });
  }

  /* ---- EMF+ ---- */

  comment(r) {
    this.dc = false;
    while (r.rest >= 12) {
      const from = r.p, type = r.u16(), flags = r.u16(), size = r.u32(), len = r.u32();
      if (size < 12 || len > size - 12 || from + size > r.end) throw new Broken();
      this.spend(1);
      const body = new Reader(this.v, r.p, r.p + len);
      try {
        this.command(type, flags, body);
      } catch (e) {
        if (!(e instanceof Broken || e instanceof RangeError)) throw e;
        this.lacks.add('broken');
      }
      r.p = from + size;
    }
  }

  get now() { return mul(this.place, mul([this.p.page, 0, 0, this.p.page, 0, 0], this.p.world)); }

  command(type, flags, r) {
    const s = this.p, slot = flags & 0xff, small = (flags & 0x4000) !== 0, m = () => this.now;
    const rect = () => (small ? [r.i16(), r.i16(), r.i16(), r.i16()] : r.floats(4)), box = (o, [x, y, w, h]) => o.poly([[x, y], [x + w, y], [x + w, y + h], [x, y + h]].map((p) => at(m(), ...p)), true);
    const brush = () => (flags & 0x8000 ? argb(r.u32()) : this.fillOf(s.objects.get(r.u32() & 0xff)?.brush));
    const list = () => this.pointsOf(r, r.count(small || flags & 0x800 ? 2 : 8), small, (flags & 0x800) !== 0).map((p) => at(m(), ...p));
    const fill = (paths, f, rule = 'nonzero') => f && this.add({ paths, rule, clip: s.clip, fill: f, stroke: null });
    const draw = (paths, o) => {
      const pen = this.penAt(o);
      if (pen) this.add({ paths, rule: 'nonzero', clip: s.clip, fill: null, stroke: pen });
    };
    const oval = (o, [x, y, w, h], start = 0, sweep = 2 * Math.PI, pie = false) => {
      // Winkel meinen den Strahl vom Mittelpunkt. Auf einer Ellipse ist das nicht ihr eigener Winkel.
      const own = (a) => {
        const t = Math.atan2(Math.sin(a) * Math.abs(w), Math.cos(a) * Math.abs(h));
        return w && h ? t + 2 * Math.PI * Math.round((a - t) / (2 * Math.PI)) : a;
      };
      const e = arcOf(x, y, w, h, own(start), Math.abs(sweep) >= 2 * Math.PI - 1e-6 ? sweep : own(start + sweep) - own(start)), full = Math.abs(sweep) >= 2 * Math.PI - 1e-6;
      if (pie) {
        o.move(at(m(), x + w / 2, y + h / 2));
        o.line(at(m(), ...e.from));
      } else o.move(at(m(), ...e.from));
      o.beziers(e.pts.map((p) => at(m(), ...p)));
      if (pie || full) o.close();
      return o;
    };
    const rad = (v) => (v / 180) * Math.PI, turn = (v) => Math.max(-2 * Math.PI, Math.min(2 * Math.PI, rad(v)));
    const change = (t) => (s.world = flags & 0x2000 ? mul(t, s.world) : mul(s.world, t));
    switch (type) {
      case 0x4001:
        this.plus = true;
        if (r.rest >= 16) {
          r.need(8);
          const n = r.u32();
          if (n >= 20 && n <= 10000) this.dots = n; // Einheiten wie Zoll und Punkt zählen in dieser Auflösung, nicht in der des Geräts
        }
        return undefined;
      case 0x4004:
        this.dc = true;
        this.classic();
        this.g.clip = s.clip;
        this.outer = s.clip;
        return undefined;
      case 0x4008: return this.object(flags, r);
      case 0x4009: { // die ganze Fläche in einer Farbe
        const f = argb(r.u32());
        return f.clear < 1 ? fill(this.outline().poly(this.sheet, true).list, f) : undefined;
      }

      case 0x400a: case 0x400b: {
        const f = type === 0x400a ? brush() : null, n = r.count(small ? 8 : 16), o = this.outline();
        for (let i = 0; i < n; i++) box(o, rect());
        return type === 0x400a ? fill(o.list, f) : draw(o.list, slot);
      }
      case 0x400c: {
        const f = brush();
        return fill(this.outline().poly(list(), true).list, f, flags & 0x2000 ? 'nonzero' : 'evenodd');
      }
      case 0x400d: return draw(this.outline().poly(list(), (flags & 0x2000) !== 0).list, slot);
      case 0x400e: {
        const f = brush();
        return fill(oval(this.outline(), rect()).list, f);
      }
      case 0x400f: return draw(oval(this.outline(), rect()).list, slot);
      case 0x4010: {
        const f = brush(), a = rad(r.f32()), b = turn(r.f32());
        return fill(oval(this.outline(), rect(), a, b, true).list, f);
      }
      case 0x4011: case 0x4012: {
        const a = rad(r.f32()), b = turn(r.f32());
        return draw(oval(this.outline(), rect(), a, b, type === 0x4011).list, slot);
      }
      case 0x4013: {
        const f = brush(), reg = s.objects.get(slot)?.region, got = reg && this.regionPaths(reg.r.part(reg.r.rest), m());
        reg && (reg.r.p = reg.p);
        return got ? fill(got.paths, f, got.rule) : void this.lacks.add('clip');
      }
      case 0x4014: {
        const p = s.objects.get(slot)?.path;
        return p ? fill(this.trace(p, m()), brush(), p.rule) : undefined;
      }
      case 0x4015: {
        const p = s.objects.get(slot)?.path;
        return p ? draw(this.trace(p, m()), r.u32() & 0xff) : undefined;
      }
      case 0x4016: case 0x4017: case 0x4018: case 0x4037: return void this.lacks.add('part');
      case 0x4019: {
        const pts = list();
        return pts.length > 3 ? draw(this.outline().move(pts[0]).beziers(pts.slice(1)).list, slot) : undefined;
      }

      case 0x401a: case 0x401b: {
        r.need(8);
        const src = r.floats(4), image = s.objects.get(slot)?.image;
        if (!image) return undefined;
        let p;
        if (type === 0x401a) {
          const [x, y, w, h] = rect();
          p = [[x, y], [x + w, y], [x, y + h]];
        } else p = this.pointsOf(r, r.count(small || flags & 0x800 ? 2 : 8, 3), small, (flags & 0x800) !== 0);
        if (p.length < 3 || !src[2] || !src[3]) return undefined;
        const [a, b, c] = p, to = [(b[0] - a[0]) / src[2], (b[1] - a[1]) / src[2], (c[0] - a[0]) / src[3], (c[1] - a[1]) / src[3], 0, 0];
        to[4] = a[0] - to[0] * src[0] - to[2] * src[1];
        to[5] = a[1] - to[1] * src[0] - to[3] * src[1];
        const frame = this.outline().poly([a, b, [b[0] + c[0] - a[0], b[1] + c[1] - a[1]], c].map((q) => at(m(), ...q)), true).list;
        return this.nested(image, mul(m(), to), this.clipTo(s.clip, frame, 'nonzero'));
      }

      case 0x401c: {
        const c = brush(), font = s.objects.get(slot)?.font;
        const how = s.objects.get(r.u32() & 0xff)?.layout || [0, 0], n = r.count(2, 2000), [x, y, w, h] = r.floats(4);
        let text = '';
        for (let i = 0; i < n; i++) text += String.fromCharCode(r.u16());
        if (!c || !font) return undefined;
        const lines = text.split(/\r?\n/), step = font.size * 1.15, left = how[0] === 1 && w ? x + w / 2 : how[0] === 2 && w ? x + w - font.size / 6 : x + font.size / 6, top = h ? y + ([0, 0.5, 1][how[1]] || 0) * (h - lines.length * step) : y;
        return lines.forEach((l, i) => this.write(l, [left, top + i * step], font, m(), c.color || c.stops[0].color, c.clear || 0, s.clip, w ? [0, 6, 2][how[0]] || 0 : 0));
      }
      case 0x4036: {
        const c = brush(), how = r.u32(), own = r.u32(), n = r.count(10, 2000), font = s.objects.get(slot)?.font, codes = Array.from({ length: n }, () => r.u16()), pts = Array.from({ length: how & 4 ? 1 : n }, () => r.floats(2));
        if (!n || !c || !font) return undefined;
        const text = String.fromCharCode(...codes), move = own ? r.floats(6) : ID;
        if (!(how & 1)) return void this.lacks.add('text');
        return this.write(text, pts[0], font, mul(m(), move), c.color || c.stops[0].color, c.clear || 0, s.clip);
      }

      case 0x4025: case 0x4027: case 0x4028: {
        const id = type === 0x4027 ? null : r.u32(), was = { world: s.world, page: s.page, clip: s.clip };
        if (type === 0x4027) {
          const [dx, dy, dw, dh, sx, sy, sw, sh] = r.floats(8);
          if (!sw || !sh) throw new Broken();
          s.saved.set(r.u32(), was);
          s.world = mul(s.world, [dw / sw, 0, 0, dh / sh, dx - (sx * dw) / sw, dy - (sy * dh) / sh]);
        } else if (s.saved.size < MAX_STATES || s.saved.has(id)) s.saved.set(id, was);
        else throw new Broken();
        if (type !== 0x4025) {
          // In einem Behälter beginnt die Weltmatrix von vorn, was außen galt, steckt in place
          this.boxes = [...(this.boxes || []), [this.place, this.base]].slice(-MAX_STATES);
          this.base = s.clip;
          this.place = this.now;
          Object.assign(s, { world: ID, page: 1 });
        }
        return undefined;
      }
      case 0x4026: case 0x4029: {
        const was = s.saved.get(r.u32());
        if (type === 0x4029 && this.boxes?.length) [this.place, this.base] = this.boxes.pop();
        if (was) Object.assign(s, was);
        return undefined;
      }

      case 0x402a: return void (s.world = r.floats(6));
      case 0x402b: return void (s.world = ID);
      case 0x402c: return void change(r.floats(6));
      case 0x402d: return void change([1, 0, 0, 1, ...r.floats(2)]);
      case 0x402e: {
        const [x, y] = r.floats(2);
        return void change([x, 0, 0, y, 0, 0]);
      }
      case 0x402f: {
        const a = rad(r.f32());
        return void change([Math.cos(a), Math.sin(a), -Math.sin(a), Math.cos(a), 0, 0]);
      }
      case 0x4030: {
        const k = r.f32() * (UNIT[slot] || UNIT[2])(this.dots);
        if (!(k > 0)) throw new Broken();
        return void (s.page = k);
      }

      case 0x4031: return void (s.clip = this.base);
      case 0x4032: case 0x4033: case 0x4034: {
        const how = (flags >> 8) & 15, mode = { 0: 'set', 1: 'and', 4: 'not' }[how], o = s.objects.get(slot);
        this.outer = this.base;
        let got = null;
        if (type === 0x4032) got = { paths: box(this.outline(), r.floats(4)).list, rule: 'nonzero' };
        else if (type === 0x4033) got = o?.path && { paths: this.trace(o.path, m()), rule: o.path.rule };
        else if (o?.region) {
          o.region.r.p = o.region.p;
          got = this.regionPaths(o.region.r, m());
          if (got?.all) return void (s.clip = how === 0 ? this.base : s.clip);
        }
        if (!got || !mode) return void this.lacks.add('clip');
        return void (s.clip = this.clipTo(s.clip, got.paths, got.rule, mode));
      }
      case 0x4035: return void this.lacks.add('clip');
      default: return undefined;
    }
  }

  pointsOf(r, n, small, relative) {
    this.spend(n);
    if (relative) {
      const one = () => {
        const a = r.u8();
        if (!(a & 0x80)) return a & 0x40 ? a - 0x80 : a;
        const v = ((a & 0x7f) << 8) | r.u8();
        return v & 0x4000 ? v - 0x8000 : v;
      };
      let x = 0, y = 0;
      return Array.from({ length: n }, () => [(x += one()), (y += one())]);
    }
    return Array.from({ length: n }, () => (small ? [r.i16(), r.i16()] : r.floats(2)));
  }

  // Objekte liegen in 64 Fächern. Große sind auf mehrere Datensätze verteilt.
  object(flags, r) {
    const slot = flags & 0xff, kind = (flags >> 8) & 0x7f, s = this.p;
    if (slot > 63) throw new Broken();
    // Manche Programme kennzeichnen das letzte Stück nicht mehr als Fortsetzung; dann fehlt auch die Gesamtgröße davor
    const wait = s.open, last = !(flags & 0x8000) && wait?.slot === slot && wait.kind === kind && r.rest >= wait.total - wait.at && r.rest < wait.total - wait.at + 4;
    if (flags & 0x8000 || last) {
      const total = last ? wait.total : r.u32();
      if (total > MAX_RECORD) throw new Broken();
      if (!s.open || s.open.slot !== slot || s.open.kind !== kind || s.open.total !== total) s.open = { slot, kind, total, at: 0, bytes: null };
      const o = s.open, n = Math.min(r.rest, total - o.at);
      this.spend(n / 64);
      // Erst wachsen, wenn Daten kommen: Die angekündigte Größe ist nur eine Behauptung
      if ((o.bytes?.length || 0) < o.at + n) {
        const grown = new Uint8Array(Math.min(total, 2 * (o.at + n)));
        if (o.bytes) grown.set(o.bytes.subarray(0, o.at));
        o.bytes = grown;
      }
      if (!n) return;
      o.bytes.set(new Uint8Array(this.v.buffer, this.v.byteOffset + r.p, n), o.at);
      o.at += n;
      if (o.at < total) return;
      s.open = null;
      r = new Reader(new DataView(o.bytes.buffer, 0, total), 0, total);
    } else s.open = null;
    s.objects.delete(slot);
    const o = this.parse(kind, r);
    if (o) s.objects.set(slot, o);
  }

  parse(kind, r) {
    if (kind === 1) return { brush: this.brushOf(r) };
    if (kind === 2) return { pen: this.pen(r) };
    if (kind === 3) return { path: this.pathOf(r) };
    if (kind === 4) return { region: { r, p: r.p } };
    if (kind === 5) return { image: { r, p: r.p } };
    if (kind === 6) {
      r.u32();
      const size = r.f32(), unit = r.u32(), style = r.u32();
      r.u32();
      const n = r.count(2, 100);
      let face = '';
      for (let i = 0; i < n; i++) face += String.fromCharCode(r.u16());
      const k = unit === 0 || unit === 2 ? 1 : (UNIT[unit] || UNIT[2])(this.dots) / this.p.page;
      return { font: { size: Math.abs(size) * k, turn: 0, bold: (style & 1) !== 0, italic: (style & 2) !== 0, face } };
    }
    if (kind === 7) {
      r.need(12);
      return { layout: [r.u32(), r.u32()] }; // waagrecht, senkrecht: Anfang, Mitte, Ende
    }
    return null;
  }

  pathOf(r) {
    r.u32();
    const n = r.count(1), flags = r.u32(), pts = this.pointsOf(r, n, (flags & 0x4000) !== 0, (flags & 0x800) !== 0), kinds = [];
    if (flags & 0x1000) {
      while (kinds.length < n) {
        const a = r.u8(), t = r.u8(), run = a & 0x3f;
        if (!run) throw new Broken();
        for (let i = 0; i < run && kinds.length < n; i++) kinds.push(t);
      }
    } else for (let i = 0; i < n; i++) kinds.push(r.u8());
    return { pts, kinds, rule: flags & 0x2000 ? 'nonzero' : 'evenodd' };
  }

  trace({ pts, kinds }, m) {
    const o = this.outline();
    this.spend(pts.length);
    for (let i = 0; i < pts.length; i++) {
      const k = kinds[i] & 7;
      if (k === 0) o.move(at(m, ...pts[i]));
      else if (k === 3) {
        if (i + 2 >= pts.length) throw new Broken();
        o.curve(at(m, ...pts[i]), at(m, ...pts[i + 1]), at(m, ...pts[(i += 2)]));
      } else o.line(at(m, ...pts[i]));
      if (kinds[i] & 0x80) o.close();
    }
    return o.list;
  }

  brushOf(r) {
    r.u32();
    const kind = r.u32();
    if (kind === 0) return argb(r.u32());
    if (kind === 1) {
      r.u32();
      return { ...blend(argb(r.u32()), argb(r.u32()), 0.5), rough: true };
    }
    if (kind === 2) return { image: true };
    if (kind !== 3 && kind !== 4) throw new Broken();
    const flags = r.u32(), wrap = r.u32(), spread = { 0: 'repeat', 1: 'reflect', 2: 'reflect', 3: 'reflect' }[wrap];
    let from, to, rect, mid, rough = false, edge = null;
    if (kind === 4) {
      rect = r.floats(4);
      from = argb(r.u32());
      to = argb(r.u32());
      r.need(8);
    } else {
      to = argb(r.u32());
      mid = r.floats(2);
      const n = r.count(4, 20000);
      this.spend(n);
      const around = Array.from({ length: n }, () => argb(r.u32()));
      if (!n) throw new Broken();
      from = around[0];
      if (around.some((c) => c.color !== from.color || Math.abs(c.clear - from.clear) > 0.01)) {
        rough = true;
        const sum = around.map((c) => [...rgbOf(c.color), c.clear]).reduce((a, b) => a.map((v, i) => v + b[i]));
        from = { color: hex(sum[0] / n, sum[1] / n, sum[2] / n), clear: sum[3] / n };
      }
      if (flags & 1) edge = this.pathOf(r.part(r.u32()));
      else {
        const pts = this.pointsOf(r, r.count(8), false, false);
        edge = { pts, kinds: pts.map((_, i) => (i ? 1 : 0)) };
      }
    }
    const own = flags & 2 ? r.floats(6) : ID;
    let stops = [{ at: 0, ...from }, { at: 1, ...to }];
    if (flags & 4) {
      const n = r.count(8, 1000), pos = r.floats(n);
      stops = pos.map((p) => ({ at: share(p), ...argb(r.u32()) }));
    } else if (flags & (8 | 16)) {
      const n = r.count(8, 1000), pos = r.floats(n);
      stops = pos.map((p) => ({ at: share(p), ...blend(from, to, share(r.f32())) }));
    }
    if (stops.length < 2) throw new Broken();
    stops.sort((a, b) => a.at - b.at);
    this.spend(stops.length ** 2 / 50); // so viel kostet das Vereinfachen
    if (kind === 4) {
      const [x, y, w, h] = rect, down = (flags & 24) === 16;
      if (!w || !h) throw new Broken();
      return { stops, own, axis: down ? [[x, y], [x, y + h]] : [[x, y], [x + w, y]], spread, rough: (flags & 24) === 24 };
    }
    let focus = 0;
    if (flags & 0x40) {
      const n = r.count(4, 2), f = r.floats(n);
      focus = share(Math.min(...f));
    }
    const b = [Infinity, Infinity, -Infinity, -Infinity];
    for (const p of edge.pts) {
      b[0] = Math.min(b[0], p[0]);
      b[1] = Math.min(b[1], p[1]);
      b[2] = Math.max(b[2], p[0]);
      b[3] = Math.max(b[3], p[1]);
    }
    if (!(b[2] > b[0] && b[3] > b[1])) throw new Broken();
    // Ein Kreis aus Kurven ist genau zu treffen, eckige Ränder nur ungefähr
    if (!edge.kinds.some((k) => (k & 7) === 3)) rough = true;
    // Außen liegt die Randfarbe (0), im Mittelpunkt die innere (1)
    return { stops: stops.map((s) => ({ ...s, at: focus + (1 - focus) * (1 - s.at) })).reverse(), own, round: { mid, r: [(b[2] - b[0]) / 2, (b[3] - b[1]) / 2] }, rough };
  }

  // Aus dem Pinsel wird eine Füllung in fertigen Koordinaten
  fillOf(b) {
    if (!b) return null;
    if (b.image) return void this.lacks.add('picture');
    if (b.rough) this.lacks.add('pattern');
    if (!b.stops) return { color: b.color, clear: b.clear };
    const m = mul(this.now, b.own);
    if (b.axis) return { stops: b.stops, line: this.lineOf(m, b.axis), spread: b.spread, clear: 0 };
    return { stops: b.stops, disc: mul(m, [b.round.r[0], 0, 0, b.round.r[1], ...b.round.mid]), clear: 0 };
  }

  pen(r) {
    r.u32();
    r.u32();
    const flags = r.u32(), unit = r.u32(), pen = { unit, width: Math.abs(r.f32()), cap: 'butt', join: 'miter', dash: null };
    if (flags & 1) r.floats(6);
    let anchor = false;
    const tip = () => {
      const v = r.u32();
      anchor ||= v > 0x10 && v < 0xff;
      return CAP[v] || 'butt';
    };
    if (flags & 2) pen.cap = tip();
    if (flags & 4) tip();
    if (flags & 8) pen.join = JOIN[r.u32()] || 'miter';
    if (flags & 0x10) r.f32();
    if (flags & 0x20) pen.dash = DASHES[r.u32()] || null;
    if (flags & 0x40) r.u32();
    if (flags & 0x80) r.f32();
    if (flags & 0x100) pen.dash = r.floats(r.count(4, 64)).map((v) => Math.max(0, v));
    if (flags & 0x200) r.u32();
    if (flags & 0x400) r.floats(r.count(4, 64));
    if (flags & 0x800) r.need(r.u32());
    if (flags & 0x1000) r.need(r.u32());
    pen.arrow = anchor || (flags & 0x1800) !== 0;
    pen.brush = this.brushOf(r);
    if (pen.dash && !pen.dash.some((v) => v > 0)) pen.dash = null;
    return pen;
  }

  penAt(id) {
    const pen = this.p.objects.get(id)?.pen;
    if (!pen) return null;
    const { brush } = pen, m = this.now, ink = brush.stops ? blend(brush.stops[0], brush.stops.at(-1), 0.5) : brush.image ? null : brush;
    if (!ink) return void this.lacks.add('picture');
    if (brush.stops || brush.rough) this.lacks.add('pattern');
    if (pen.arrow) this.lacks.add('arrow');
    const k = pen.unit === 0 ? scaleOf(m) : scaleOf(this.place) * (UNIT[pen.unit] || UNIT[2])(this.dots);
    return { color: ink.color, clear: ink.clear, width: Math.max(pen.width * k, scaleOf(this.place) * 0.5), dash: pen.dash, cap: pen.cap, join: pen.join };
  }

  // Bereiche: ein Pfad, ein Rechteck oder eine Verknüpfung davon. Gelesen wird, was sich als ein Umriss sagen lässt. null: geht nicht.
  regionPaths(r, m) {
    r.u32();
    r.u32();
    const node = (depth) => {
      if (depth > 16) throw new Broken();
      this.spend(1);
      const kind = r.u32();
      if (kind === 0x10000003) return { all: true, paths: [], rule: 'nonzero' };
      if (kind === 0x10000002) return { paths: [], rule: 'nonzero' };
      if (kind === 0x10000000) {
        const [x, y, w, h] = r.floats(4);
        // „Alles“ steht auch als riesiges Rechteck da
        if (w > 4e6 && h > 4e6) return { all: true, paths: [], rule: 'nonzero' };
        return { rect: Math.abs(m[1]) + Math.abs(m[2]) < 1e-9 * (Math.abs(m[0]) + Math.abs(m[3])), paths: this.outline().poly([[x, y], [x + w, y], [x + w, y + h], [x, y + h]].map((p) => at(m, ...p)), true).list, rule: 'nonzero' };
      }
      if (kind === 0x10000001) {
        const p = this.pathOf(r.part(r.u32()));
        return { paths: this.trace(p, m), rule: p.rule };
      }
      if (kind < 1 || kind > 5) throw new Broken();
      const a = node(depth + 1), b = node(depth + 1);
      if (kind === 1 && (a.all || b.all)) return a.all ? b : a;
      if (kind === 2 && (a.all || b.all)) return a.all ? a : b;
      if (kind === 2 && a.rule === b.rule && a.rule === 'nonzero') return { paths: [...a.paths, ...b.paths], rule: 'nonzero' };
      if (kind === 1 && a.rect && b.rect) {
        const p = boxOf(a.paths), q = boxOf(b.paths), x = [Math.max(p[0], q[0]), Math.max(p[1], q[1]), Math.min(p[2], q[2]), Math.min(p[3], q[3])];
        if (x[2] <= x[0] || x[3] <= x[1]) return { paths: [], rule: 'nonzero' };
        return { rect: true, paths: this.outline().poly([[x[0], x[1]], [x[2], x[1]], [x[2], x[3]], [x[0], x[3]]], true).list, rule: 'nonzero' };
      }
      return null;
    };
    try {
      return node(0);
    } catch (e) {
      if (e instanceof TypeError) return null; // ein Teil der Verknüpfung ging nicht
      throw e;
    }
  }

  // Bild im Bild: Eine Metadatei wird mitgezeichnet, Pixel entfallen
  nested(image, place, clip) {
    const r = new Reader(image.r.v, image.p, image.r.end);
    r.u32();
    if (r.u32() !== 2 || this.depth >= MAX_NESTED) return void this.lacks.add('picture');
    const kind = r.u32(), size = r.u32();
    if (kind < 3 || kind > 5) return void this.lacks.add('picture');
    const from = r.need(Math.min(size, r.rest));
    return play(new DataView(r.v.buffer, r.v.byteOffset + from, r.p - from), (f) => mul(place, f.unit), { ...this.hooks(), base: clip }, this.depth + 1);
  }

  hooks() { return { out: this.out, lacks: this.lacks, spend: this.spend, part: this.part }; }
}

// Rahmen der Datei: frame in Gerätepunkten, dpi des Bezugsgeräts. unit: Matrix von Gerätepunkten in die Maße, in denen GDI+ eine Metadatei als Bild anspricht
function headerOf(v) {
  if (v.byteLength < 88 || v.getUint32(0, true) !== 1 || v.getUint32(40, true) !== SIGNATURE) throw new Broken();
  const i = (o) => v.getInt32(o, true), px = [i(72), i(76)], mm = [i(80), i(84)];
  if (!(px[0] > 0 && px[1] > 0 && mm[0] > 0 && mm[1] > 0)) throw new Broken();
  const k = [px[0] / mm[0] / 100, px[1] / mm[1] / 100];
  let frame = [i(24) * k[0], i(28) * k[1], i(32) * k[0], i(36) * k[1]];
  if (!(frame[2] - frame[0] > 1e-3 && frame[3] - frame[1] > 1e-3)) frame = [i(8), i(12), i(16) + 1, i(20) + 1];
  if (!(frame[2] > frame[0] && frame[3] > frame[1]) || frame.some((n) => !(Math.abs(n) < MAX_FAR))) throw new Broken();
  return { frame, dpi: [k[0] * 2540, k[1] * 2540], unit: ID };
}

function play(view, placeFor, hooks, depth) {
  const h = headerOf(view), size = view.getUint32(4, true);
  if (size < 88 || size > view.byteLength) throw new Broken();
  const p = new Player(view, size, view.byteLength, placeFor(h), { ...hooks, base: hooks.base || null, outer: hooks.base || null, dpi: h.dpi, frame: h.frame }, depth);
  p.run();
}

/**
 * Zeichnet eine EMF-Datei. box: Matrix vom Einheitsquadrat (Ursprung oben links, y nach unten) ins Ziel. clip: Ausschnitt darum oder null.
 * out bekommt Teile { paths, rule, clip, fill, stroke } und { glyphs, at, dir, size, … }, lacks sammelt, was fehlt.
 * spend und part zählen den Aufwand und werfen, wenn das Budget verbraucht ist. false: Die Datei ist nicht zu lesen.
 */
export function drawEmf(bytes, { box, clip = null, out, lacks, spend, part }) {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.length);
  try {
    play(view, ({ frame: [a, b, c, d] }) => mul(box, [1 / (c - a), 0, 0, 1 / (d - b), -a / (c - a), -b / (d - b)]), { base: clip, out, lacks, spend, part }, 0);
    return true;
  } catch (e) {
    if (!(e instanceof Broken || e instanceof RangeError)) throw e;
    lacks.add('broken');
    return false;
  }
}
