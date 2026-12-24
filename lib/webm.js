'use strict';
// WebM-Aufnahmen aus dem Browser neu verpacken und dabei kürzen. Bild und Ton werden nie umgerechnet, nur ganze Pakete übernommen oder weggelassen:
//   – Was außerhalb des Schnitts liegt, steht nicht mehr in der Datei. Ein Bild baut auf den vorigen auf, darum beginnt das Bild erst mit dem
//     nächsten vollständigen nach dem Anfang des Schnitts, nie mit einem davor. Dieses Bild steht bis dahin still.
//   – Es entsteht eine neue Datei mit Dauer und Sprungmarken. Aufnahmen aus dem Browser haben beides nicht, Springen ginge sonst nicht verlässlich.
//   – Übernommen werden nur bekannte Angaben, genau eine Tonspur (Opus) und eine Bildspur (VP8). Beschreibungen, Anhänge und Unbekanntes entfallen.
// Gerechnet wird nur im eigenen Prozess (lib/recording-worker.js). Wie viele Pakete, Abschnitte und Angaben eine Datei haben darf, richtet sich nach der Dauer
// der Aufnahme. Pakete stehen in Zahlenfeldern statt in Objekten, und die neue Datei entsteht in einem einzigen, vorher ausgemessenen Puffer.

const MAX_SIDE = 1920;
const CLUSTER_MS = 5000;
const MARK_MS = 500; // Abstand der Abschnitte, mindestens; so bleiben auch die Sprungmarken wenige
const PACKET_MS = 120; // längstes Opus-Paket
const MAX_TRACK_PARTS = 100;
/** Obergrenzen für ms Millisekunden: Opus-Pakete dauern mindestens 2,5 ms, Bilder kommen höchstens 120 je Sekunde. Dazu ein Sockel für Ungenauigkeiten */
const limits = (ms) => {
  const audio = Math.ceil(ms / 2.5) + 1000, video = Math.ceil(ms * 0.12) + 1000;
  return { audio, video, clusters: Math.ceil(ms / 10) + 1000, parts: 4 * (audio + video) };
};

class WebmError extends Error {}
class TooLarge extends WebmError {}
const bad = (why) => new WebmError(why);

/* ---------------- Lesen ---------------- */

const ID = { ebml: 0x1a45dfa3, segment: 0x18538067, info: 0x1549a966, scale: 0x2ad7b1, tracks: 0x1654ae6b, entry: 0xae, cluster: 0x1f43b675, time: 0xe7, simple: 0xa3, group: 0xa0, block: 0xa1 };
const TOP = new Set([ID.info, ID.tracks, ID.cluster, 0x114d9b74, 0x1c53bb6b, 0x1254c367, 0x1941a469, 0x1043a770]);
const FILLER = new Set([0xec, 0xbf]); // Leerraum und Prüfsumme
const ATTACHMENTS = 0x1941a469;

// Zahl variabler Länge. keep: mit Längenkennung (für Kennungen)
function vint(b, at, end, max, keep) {
  const first = at < end ? b[at] : 0, len = Math.clz32(first) - 23;
  if (len > max || at + len > end) throw bad('Zahl');
  let v = keep ? first : first & (0xff >> len), ones = (first & (0xff >> len)) === 0xff >> len;
  for (let i = 1; i < len; i++) {
    v = v * 256 + b[at + i];
    if (b[at + i] !== 255) ones = false;
  }
  return { v, len, unknown: ones };
}

// Kinder eines Elements der Reihe nach. budget: { n, max } begrenzt die Elemente der ganzen Datei
function* children(b, from, to, budget) {
  for (let at = from; at < to;) {
    if (++budget.n > budget.max) throw bad('zu viele Elemente');
    const id = vint(b, at, to, 4, true), size = vint(b, at + id.len, to, 8, false), start = at + id.len + size.len;
    let end = start + size.v;
    if (size.unknown) {
      // Ohne Länge schreiben Browser nur das Ganze und die Abschnitte: Ein Abschnitt endet vor dem nächsten Element der oberen Ebene
      if (id.v === ID.segment) end = to;
      else if (id.v === ID.cluster) {
        for (end = start; end < to;) {
          const next = vint(b, end, to, 4, true);
          if (TOP.has(next.v)) break;
          if (++budget.n > budget.max) throw bad('zu viele Elemente');
          const n = vint(b, end + next.len, to, 8, false);
          if (n.unknown) throw bad('Länge');
          end += next.len + n.len + n.v;
        }
      } else throw bad('Länge');
    }
    if (end > to) throw bad('abgeschnitten');
    yield { id: id.v, start, end };
    at = end;
  }
}

function uint(b, { start, end }) {
  if (end - start > 6) throw bad('Zahl');
  return end > start ? b.readUIntBE(start, end - start) : 0;
}

// Angaben zu einer Spur, die übernommen werden: Nummer, Kennung, Art, Codec, dessen Vorspann und Vorlauf
const KEEP_TRACK = new Set([0xd7, 0x73c5, 0x83, 0x86, 0x63a2, 0x56aa, 0x56bb]);
const KEEP_INNER = { 0xe0: new Set([0xb0, 0xba, 0x54b0, 0x54ba]), 0xe1: new Set([0xb5, 0x9f, 0x6264]) };

function track(b, entry, budget) {
  const t = { number: 0, type: 0, codec: '', parts: [], locked: false }, seen = { n: 0, max: MAX_TRACK_PARTS };
  const count = () => {
    if (++seen.n > seen.max) throw bad('zu viele Angaben zur Spur');
  };
  for (const c of children(b, entry.start, entry.end, budget)) {
    count();
    if (c.id === 0xd7) t.number = uint(b, c);
    else if (c.id === 0x83) {
      if (t.type) throw bad('Spur'); // Zwei Arten: Leser könnten sich verschieden entscheiden
      t.type = uint(b, c);
    }
    else if (c.id === 0x86) t.codec = b.toString('latin1', c.start, Math.min(c.end, c.start + 32)).replace(/\0+$/, '');
    else if (c.id === 0x6d80) t.locked = true;
    if (KEEP_TRACK.has(c.id)) {
      if (c.end - c.start > 4096) throw bad('Angabe zur Spur');
      t.parts.push(element(c.id, b.subarray(c.start, c.end)));
    } else if (KEEP_INNER[c.id]) {
      const inner = [];
      for (const x of children(b, c.start, c.end, budget)) {
        count();
        if ((x.id === 0xb0 || x.id === 0xba) && uint(b, x) > MAX_SIDE) throw bad('Bildgröße');
        if (KEEP_INNER[c.id].has(x.id) && x.end - x.start <= 8) inner.push(element(x.id, b.subarray(x.start, x.end)));
      }
      t.parts.push(sized(c.id, Buffer.concat(inner)));
    }
  }
  return t;
}

// Pakete der Reihe nach: Zeit, Lage und Länge in der Datei, Art. Die Felder wachsen mit, höchstens bis zur Obergrenze für die Dauer
const VIDEO = 1, KEY = 2;
class Packets {
  constructor(most) {
    this.n = 0;
    this.left = { audio: most.audio, video: most.video };
    this.room(1024);
  }

  room(size) {
    for (const [name, Kind] of [['t', Float64Array], ['at', Uint32Array], ['len', Uint32Array], ['kind', Uint8Array]]) {
      const next = new Kind(size);
      if (this[name]) next.set(this[name]);
      this[name] = next;
    }
  }

  add(t, at, len, kind) {
    if (--this.left[kind & VIDEO ? 'video' : 'audio'] < 0) throw bad('zu viele Pakete');
    if (this.n === this.t.length) this.room(this.n * 2);
    this.t[this.n] = t;
    this.at[this.n] = at;
    this.len[this.n] = len;
    this.kind[this.n++] = kind;
  }

  // Nach der Zeit; bei gleicher Zeit bleibt die Reihenfolge der Datei
  sort() {
    let sorted = true;
    for (let i = 1; i < this.n && sorted; i++) sorted = this.t[i - 1] <= this.t[i];
    if (sorted) return;
    const order = new Uint32Array(this.n).map((_, i) => i).sort((x, y) => this.t[x] - this.t[y] || x - y);
    for (const name of ['t', 'at', 'len', 'kind']) this[name] = this[name].constructor.from(order, (i) => this[name][i]);
  }
}

/**
 * Spuren und Pakete einer Aufnahme von ms Millisekunden: { b, audio, video, packets, odd }. Wirft WebmError.
 * soundOnly: Jede Spur muss Ton sein, und nichts Unbekanntes darf in der Datei stehen. Ist dabei nur der Aufbau der Pakete oder das Tonformat ungewohnt,
 * nennt odd den Grund: Die Datei enthält dann sicher kein Bild, neu verpacken lässt sie sich nicht.
 */
function read(b, { ms, soundOnly = false }) {
  const most = limits(ms), budget = { n: 0, max: most.parts }, tracks = new Map(), packets = new Packets(most);
  let audio = null, video = null, head = false, body = false, clusters = 0, odd = null;
  const strange = (why) => {
    if (!soundOnly) throw bad(why);
    odd = odd || why;
  };
  const add = (from, to, at) => {
    const no = vint(b, from, to, 8, false), p = from + no.len;
    if (p + 3 > to) return strange('Paket');
    const t = tracks.get(no.v);
    if (!t) return strange('unbekannte Spur');
    if (b[p + 2] & 0x06) return strange('gebündelte Pakete');
    if (p + 3 === to) return;
    const picture = t === video;
    packets.add(Math.max(0, at + b.readInt16BE(p)), p + 3, to - p - 3, (picture ? VIDEO : 0) | (!picture || (b[p + 3] & 1) === 0 ? KEY : 0));
  };
  const cluster = (c) => {
    if (++clusters > most.clusters) throw bad('zu viele Abschnitte');
    let at = null;
    for (const x of children(b, c.start, c.end, budget)) {
      if (x.id === ID.time) at = uint(b, x);
      else if (x.id === ID.simple || x.id === ID.group) {
        if (at === null) strange('Zeit');
        else if (x.id === ID.simple) add(x.start, x.end, at);
        else for (const y of children(b, x.start, x.end, budget)) if (y.id === ID.block) add(y.start, y.end, at);
      }
    }
  };
  const entry = (e) => {
    const t = track(b, e, budget);
    if (!t.number || tracks.has(t.number)) throw bad('Spur');
    if (soundOnly && (t.type !== 2 || !t.codec.startsWith('A_'))) throw bad('kein Ton');
    if (t.locked) strange('verschlüsselt');
    if (t.type === 2 && t.codec === 'A_OPUS' && !audio) audio = t;
    else if (t.type === 1 && t.codec === 'V_VP8' && !video) video = t;
    else strange('Codec');
    tracks.set(t.number, t);
    if (tracks.size > 8) throw bad('zu viele Spuren');
  };
  for (const top of children(b, 0, b.length, budget)) {
    if (top.id === ID.ebml) {
      if (head) throw bad('Aufbau');
      head = true;
    }
    if (top.id !== ID.segment) {
      if (soundOnly && top.id !== ID.ebml && !FILLER.has(top.id)) throw bad('Unbekanntes');
      continue;
    }
    if (!head || body) throw bad('Aufbau');
    body = true;
    for (const c of children(b, top.start, top.end, budget)) {
      if (soundOnly && (c.id === ATTACHMENTS || !(TOP.has(c.id) || FILLER.has(c.id)))) throw bad('Unbekanntes');
      if (c.id === ID.info) {
        for (const x of children(b, c.start, c.end, budget)) if (x.id === ID.scale && uint(b, x) !== 1000000) strange('Zeitmaß');
      } else if (c.id === ID.tracks) {
        for (const e of children(b, c.start, c.end, budget)) if (e.id === ID.entry) entry(e);
      } else if (c.id === ID.cluster) cluster(c);
    }
  }
  if (!tracks.size || (!packets.n && !odd)) throw bad('leer');
  packets.sort();
  return { b, audio, video, packets, odd };
}

/* ---------------- Schreiben ---------------- */

function idBytes(id) {
  const n = id > 0xffffff ? 4 : id > 0xffff ? 3 : id > 0xff ? 2 : 1, b = Buffer.alloc(n);
  b.writeUIntBE(id, 0, n);
  return b;
}
// Kennung und Länge, immer mit acht Bytes: So steht die Lage jedes Teils fest, bevor er geschrieben ist
function header(id, length) {
  const size = Buffer.alloc(8);
  size.writeUIntBE(length, 2, 6);
  size[0] = 1;
  return Buffer.concat([idBytes(id), size]);
}
const sized = (id, body) => Buffer.concat([header(id, body.length), body]);
const element = (id, ...parts) => sized(id, Buffer.concat(parts)); // nur für wenige Teile
function number(id, v, bytes = 6) {
  const b = Buffer.alloc(bytes);
  b.writeUIntBE(v, 0, bytes);
  return element(id, b);
}
const text = (id, s) => element(id, Buffer.from(s, 'latin1'));
const HEADER = element(ID.ebml, number(0x4286, 1, 1), number(0x42f7, 1, 1), number(0x42f2, 4, 1), number(0x42f3, 8, 1), text(0x4282, 'webm'), number(0x4287, 4, 1), number(0x4285, 2, 1));

const vintLength = (n) => (n < 0x7f ? 1 : n < 0x3fff ? 2 : n < 0x1fffff ? 3 : 4);
// Länge so knapp wie möglich: Bei sehr kleinen Paketen würde die Datei sonst ein Vielfaches ihrer Größe
function writeVint(out, at, n) {
  const len = vintLength(n);
  if (n >= 0xfffffff) throw bad('Paket');
  out.writeUIntBE(n + 2 ** (7 * len), at, len);
  return at + len;
}

/**
 * Neue Datei mit dem Ausschnitt [from, to) in Millisekunden, beginnend bei 0. whole: bis zum Ende, das letzte Tonpaket bleibt dabei.
 * Liefert { data, audio, video, cameraAt }: ob es die Spuren noch gibt und wie lange nach dem Anfang das erste neue Bild kommt. null: nichts übrig.
 * maxBytes: Wird die Datei größer, entsteht sie gar nicht erst (TooLarge).
 */
function cut(file, { from = 0, to, whole = false, maxBytes = Infinity }) {
  if (file.odd) throw bad(file.odd);
  const { t, at, len, kind, n } = file.packets, kept = new Uint8Array(n);
  // Ton: nur Pakete, die ganz im Ausschnitt liegen. Von hinten, weil ein Paket bis zum nächsten reicht
  for (let i = n - 1, next = Infinity; i >= 0; i--) {
    const sound = !(kind[i] & VIDEO), end = Math.min(next, t[i] + PACKET_MS);
    if (sound) next = t[i];
    if (t[i] >= from && t[i] < to && (!sound || whole || end <= to)) kept[i] = 1;
  }
  // Das erste vollständige Bild kommt an den Anfang, Bilder davor entfallen
  let first = -1, sounds = 0;
  for (let i = 0; i < n; i++) {
    if (!kept[i]) continue;
    if (!(kind[i] & VIDEO)) sounds++;
    else if (first < 0 && kind[i] & KEY) {
      first = i;
      kept[i] = 0;
    } else if (first < 0) kept[i] = 0;
  }
  const has = { audio: sounds > 0, video: first >= 0 };
  if (!has.audio && !has.video) return null;
  const tracks = [has.audio && file.audio, has.video && file.video].filter(Boolean), no = { [VIDEO]: file.video && idNumber(file.video.number), 0: file.audio && idNumber(file.audio.number) };
  const each = (fn) => {
    if (first >= 0) fn(first, 0);
    for (let i = 0; i < n; i++) if (kept[i]) fn(i, t[i] - from);
  };

  // Ausmessen: Abschnitte und ihre Länge. Höchstens alle MARK_MS beginnt einer
  const clusters = [], blockSize = (i) => no[kind[i] & VIDEO].length + 3 + len[i];
  let c = null;
  each((i, time) => {
    const picture = kind[i] & VIDEO, key = kind[i] & KEY;
    if (!c || time - c.t >= CLUSTER_MS || (picture && key && time - c.t >= MARK_MS)) clusters.push(c = { t: time, size: 0, count: 0, mark: null, at: 0 });
    // Sprungmarke: im Bild nur auf ein vollständiges, ohne Bild auf jeden Abschnitt
    if (!c.mark && key && (picture || !has.video)) c.mark = { t: time, number: (picture ? file.video : file.audio).number };
    const size = blockSize(i);
    c.size += 1 + vintLength(size) + size;
    c.count++;
  });
  const length = Buffer.alloc(8);
  length.writeDoubleBE(to - from);
  const info = element(ID.info, number(ID.scale, 1000000), element(0x4489, length), text(0x4d80, 'vibeboard'), text(0x5741, 'vibeboard'));
  const list = element(ID.tracks, ...tracks.map((x) => sized(ID.entry, Buffer.concat([...x.parts, number(0x9c, 0, 1)]))));
  const marks = clusters.filter((x) => x.mark);
  const cues = () => sized(0x1c53bb6b, Buffer.concat(marks.map((x) => element(0xbb, number(0xb3, x.mark.t), element(0xb7, number(0xf7, x.mark.number), number(0xf1, x.at))))));
  let pos = info.length + list.length + cues().length;
  for (const x of clusters) {
    x.at = pos;
    x.time = number(ID.time, x.t);
    pos += 12 + x.time.length + x.size;
  }
  const start = Buffer.concat([HEADER, header(ID.segment, pos), info, list, cues()]), total = HEADER.length + 12 + pos;
  if (total > maxBytes) throw new TooLarge('Größe');

  const data = Buffer.alloc(total);
  let w = start.copy(data), nr = 0, left = 0;
  each((i, time) => {
    if (!left) {
      c = clusters[nr++];
      left = c.count;
      w += header(ID.cluster, c.time.length + c.size).copy(data, w);
      w += c.time.copy(data, w);
    }
    left--;
    data[w++] = ID.simple;
    w = writeVint(data, w, blockSize(i));
    w += no[kind[i] & VIDEO].copy(data, w);
    w = data.writeInt16BE(time - c.t, w);
    data[w++] = kind[i] & KEY ? 0x80 : 0;
    w += file.b.copy(data, w, at[i], at[i] + len[i]);
  });
  if (w !== total) throw new Error('Länge der Aufnahme falsch berechnet');
  return { data, ...has, cameraAt: first < 0 ? null : t[first] - from };
}
// Spurnummer als Zahl variabler Länge
function idNumber(n) {
  if (n < 127) return Buffer.from([0x80 | n]);
  if (n < 16383) return Buffer.from([0x40 | (n >> 8), n & 255]);
  throw bad('Spurnummer');
}

module.exports = { read, cut, limits, WebmError, TooLarge, VIDEO, KEY };
