'use strict';
// WebM-Aufnahmen aus dem Browser neu verpacken und dabei kürzen. Bild und Ton werden nie umgerechnet, nur ganze Pakete übernommen oder weggelassen:
//   – Was außerhalb des Schnitts liegt, steht nicht mehr in der Datei. Ein Bild baut auf den vorigen auf, darum beginnt das Bild erst mit dem
//     nächsten vollständigen nach dem Anfang des Schnitts, nie mit einem davor. Dieses Bild steht bis dahin still.
//   – Es entsteht eine neue Datei mit Dauer und Sprungmarken. Aufnahmen aus dem Browser haben beides nicht, Springen ginge sonst nicht verlässlich.
//   – Übernommen werden nur bekannte Angaben, genau eine Tonspur (Opus) und eine Bildspur (VP8). Beschreibungen, Anhänge und Unbekanntes entfallen.
// Gelesen wird jede Datei einmal von vorn nach hinten; Zahl der Elemente und Pakete ist begrenzt.

const MAX_PARTS = 1000000;
const MAX_SIDE = 1920;
const CLUSTER_MS = 5000;
const PACKET_MS = 120; // längstes Opus-Paket

class WebmError extends Error {}
const bad = (why) => new WebmError(why);

/* ---------------- Lesen ---------------- */

const ID = { ebml: 0x1a45dfa3, segment: 0x18538067, info: 0x1549a966, scale: 0x2ad7b1, tracks: 0x1654ae6b, entry: 0xae, cluster: 0x1f43b675, time: 0xe7, simple: 0xa3, group: 0xa0, block: 0xa1 };
const TOP = new Set([ID.info, ID.tracks, ID.cluster, 0x114d9b74, 0x1c53bb6b, 0x1254c367, 0x1941a469, 0x1043a770]);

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

// Kinder eines Elements der Reihe nach. budget begrenzt die Elemente der ganzen Datei
function* children(b, from, to, budget) {
  for (let at = from; at < to;) {
    if (++budget.n > MAX_PARTS) throw bad('zu viele Elemente');
    const id = vint(b, at, to, 4, true), size = vint(b, at + id.len, to, 8, false), start = at + id.len + size.len;
    let end = start + size.v;
    if (size.unknown) {
      // Ohne Länge schreiben Browser nur das Ganze und die Abschnitte: Ein Abschnitt endet vor dem nächsten Element der oberen Ebene
      if (id.v === ID.segment) end = to;
      else if (id.v === ID.cluster) {
        for (end = start; end < to;) {
          const next = vint(b, end, to, 4, true);
          if (TOP.has(next.v)) break;
          if (++budget.n > MAX_PARTS) throw bad('zu viele Elemente');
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
  const t = { number: 0, type: 0, codec: '', parts: [] };
  for (const c of children(b, entry.start, entry.end, budget)) {
    if (c.id === 0xd7) t.number = uint(b, c);
    else if (c.id === 0x83) t.type = uint(b, c);
    else if (c.id === 0x86) t.codec = b.toString('latin1', c.start, Math.min(c.end, c.start + 32)).replace(/\0+$/, '');
    else if (c.id === 0x6d80) throw bad('verschlüsselt');
    if (KEEP_TRACK.has(c.id)) {
      if (c.end - c.start > 4096) throw bad('Angabe zur Spur');
      t.parts.push(element(c.id, b.subarray(c.start, c.end)));
    } else if (KEEP_INNER[c.id]) {
      const inner = [];
      for (const x of children(b, c.start, c.end, budget)) {
        if ((x.id === 0xb0 || x.id === 0xba) && uint(b, x) > MAX_SIDE) throw bad('Bildgröße');
        if (KEEP_INNER[c.id].has(x.id) && x.end - x.start <= 8) inner.push(element(x.id, b.subarray(x.start, x.end)));
      }
      t.parts.push(element(c.id, ...inner));
    }
  }
  return t;
}

/** Spuren und Pakete einer Aufnahme: { audio, video, packets: [{ t, video, key, data }] } nach der Zeit geordnet. Wirft WebmError */
function read(b) {
  const budget = { n: 0 }, tracks = new Map(), packets = [];
  let audio = null, video = null, head = false, body = false;
  const add = (from, to, at) => {
    const no = vint(b, from, to, 8, false), p = from + no.len;
    if (p + 3 > to) throw bad('Paket');
    const t = tracks.get(no.v);
    if (!t) throw bad('unbekannte Spur');
    if (b[p + 2] & 0x06) throw bad('gebündelte Pakete');
    const data = b.subarray(p + 3, to), time = at + b.readInt16BE(p);
    if (!data.length) return;
    packets.push({ t: Math.max(0, time), video: t === video, key: t === audio || (data[0] & 1) === 0, data });
  };
  const cluster = (c) => {
    let at = null;
    for (const x of children(b, c.start, c.end, budget)) {
      if (x.id === ID.time) at = uint(b, x);
      else if (x.id === ID.simple || x.id === ID.group) {
        if (at === null) throw bad('Zeit');
        if (x.id === ID.simple) add(x.start, x.end, at);
        else for (const y of children(b, x.start, x.end, budget)) if (y.id === ID.block) add(y.start, y.end, at);
      }
    }
  };
  for (const top of children(b, 0, b.length, budget)) {
    if (top.id === ID.ebml) {
      if (head) throw bad('Aufbau');
      head = true;
    }
    if (top.id !== ID.segment) continue;
    if (!head || body) throw bad('Aufbau');
    body = true;
    for (const c of children(b, top.start, top.end, budget)) {
      if (c.id === ID.info) {
        for (const x of children(b, c.start, c.end, budget)) if (x.id === ID.scale && uint(b, x) !== 1000000) throw bad('Zeitmaß');
      } else if (c.id === ID.tracks) {
        for (const e of children(b, c.start, c.end, budget)) {
          if (e.id !== ID.entry) continue;
          const t = track(b, e, budget);
          if (!t.number || tracks.has(t.number)) throw bad('Spur');
          if (t.type === 2 && t.codec === 'A_OPUS' && !audio) audio = t;
          else if (t.type === 1 && t.codec === 'V_VP8' && !video) video = t;
          else throw bad('Codec');
          tracks.set(t.number, t);
        }
      } else if (c.id === ID.cluster) cluster(c);
    }
  }
  if (!tracks.size || !packets.length) throw bad('leer');
  packets.sort((x, y) => x.t - y.t); // stabil: Die Reihenfolge innerhalb einer Spur bleibt
  return { audio, video, packets };
}

/* ---------------- Schreiben ---------------- */

function idBytes(id) {
  const n = id > 0xffffff ? 4 : id > 0xffff ? 3 : id > 0xff ? 2 : 1, b = Buffer.alloc(n);
  b.writeUIntBE(id, 0, n);
  return b;
}
// Länge immer mit acht Bytes: So steht die Lage jedes Teils fest, bevor er geschrieben ist
function sized(id, length) {
  const size = Buffer.alloc(8);
  size.writeUIntBE(length, 2, 6);
  size[0] = 1;
  return Buffer.concat([idBytes(id), size]);
}
function element(id, ...parts) {
  const body = Buffer.concat(parts);
  return Buffer.concat([sized(id, body.length), body]);
}
function number(id, v, bytes = 6) {
  const b = Buffer.alloc(bytes);
  b.writeUIntBE(v, 0, bytes);
  return element(id, b);
}
const text = (id, s) => element(id, Buffer.from(s, 'latin1'));
const HEADER = element(ID.ebml, number(0x4286, 1, 1), number(0x42f7, 1, 1), number(0x42f2, 4, 1), number(0x42f3, 8, 1), text(0x4282, 'webm'), number(0x4287, 4, 1), number(0x4285, 2, 1));

/**
 * Neue Datei mit dem Ausschnitt [from, to) in Millisekunden, beginnend bei 0. whole: bis zum Ende, das letzte Tonpaket bleibt dabei.
 * Liefert { data, audio, video, cameraAt }: ob es die Spuren noch gibt und wie lange nach dem Anfang das erste neue Bild kommt. null: nichts übrig.
 */
function cut(file, { from = 0, to, whole = false }) {
  const kept = [], next = new Map();
  // Ton: nur Pakete, die ganz im Ausschnitt liegen. Von hinten, weil ein Paket bis zum nächsten reicht
  for (let i = file.packets.length - 1; i >= 0; i--) {
    const p = file.packets[i], end = next.get(p.video) ?? p.t + PACKET_MS;
    next.set(p.video, p.t);
    if (p.t < from || p.t >= to || (!p.video && !whole && Math.min(end, p.t + PACKET_MS) > to)) continue;
    kept.push(p);
  }
  kept.reverse();
  let cameraAt = null;
  const packets = [];
  for (const p of kept) {
    if (!p.video) packets.push({ ...p, t: p.t - from });
    else if (cameraAt !== null) packets.push({ ...p, t: p.t - from });
    else if (p.key) {
      cameraAt = p.t - from;
      packets.unshift({ ...p, t: 0 });
    }
  }
  if (!packets.length) return null;
  const has = { audio: packets.some((p) => !p.video), video: cameraAt !== null };
  const tracks = [file.audio, file.video].filter((t) => t && has[t === file.video ? 'video' : 'audio']);

  const clusters = [];
  for (const p of packets) {
    let c = clusters.at(-1);
    if (!c || p.t - c.t >= CLUSTER_MS || (p.video && p.key && p.t > c.t)) clusters.push(c = { t: p.t, size: 0, mark: null, blocks: [] });
    const t = p.video ? file.video : file.audio, no = idNumber(t.number), head = Buffer.alloc(3);
    head.writeInt16BE(p.t - c.t, 0);
    head[2] = p.key ? 0x80 : 0;
    // Sprungmarke: im Bild nur auf ein vollständiges, ohne Bild auf jeden Abschnitt
    if (!c.mark && p.key && (p.video || !has.video)) c.mark = { t: p.t, number: t.number };
    const start = sized(ID.simple, no.length + 3 + p.data.length);
    c.blocks.push(start, no, head, p.data);
    c.size += start.length + no.length + 3 + p.data.length;
  }
  const length = Buffer.alloc(8);
  length.writeDoubleBE(to - from);
  const info = element(ID.info, number(ID.scale, 1000000), element(0x4489, length), text(0x4d80, 'vibeboard'), text(0x5741, 'vibeboard'));
  const list = element(ID.tracks, ...tracks.map((t) => element(ID.entry, ...t.parts, number(0x9c, 0, 1))));
  const marks = clusters.filter((c) => c.mark);
  const cues = (at) => element(0x1c53bb6b, ...marks.map((c) => element(0xbb, number(0xb3, c.mark.t), element(0xb7, number(0xf7, c.mark.number), number(0xf1, at.get(c))))));
  const empty = new Map(marks.map((c) => [c, 0])), at = new Map();
  let pos = info.length + list.length + cues(empty).length;
  for (const c of clusters) {
    at.set(c, pos);
    c.time = number(ID.time, c.t);
    pos += 12 + c.time.length + c.size;
  }
  const out = [HEADER, sized(ID.segment, pos), info, list, cues(at)];
  for (const c of clusters) {
    out.push(sized(ID.cluster, c.time.length + c.size), c.time);
    for (const x of c.blocks) out.push(x);
  }
  return { data: Buffer.concat(out), ...has, cameraAt };
}
// Spurnummer als Zahl variabler Länge
function idNumber(n) {
  if (n < 127) return Buffer.from([0x80 | n]);
  if (n < 16383) return Buffer.from([0x40 | (n >> 8), n & 255]);
  throw bad('Spurnummer');
}

module.exports = { read, cut, WebmError };
