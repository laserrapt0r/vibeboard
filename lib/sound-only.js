'use strict';
// Steht in einer Aufnahme sicher nur Ton? Für die Formate, die der Server nicht neu verpackt (lib/webm.js kann nur WebM): Die Spurliste wird streng gelesen,
// alles Unklare gilt als nein. Gerechnet wird nur im eigenen Prozess (lib/recording-worker.js).
const MAX_BOXES = 200000;

/* ---------------- MP4 ---------------- */

const INSIDE = new Set(['moov', 'trak', 'mdia']);
const TOP = new Set(['ftyp', 'styp', 'moov', 'moof', 'mdat', 'mfra', 'sidx', 'free', 'skip', 'wide', 'uuid', 'prft', 'emsg']);

// Jede Spur (trak) muss genau eine Art nennen, und die muss Ton sein. Bilder ohne Spur stünden in einem meta auf oberster Ebene
function mp4(b) {
  let boxes = 0, tracks = 0;
  // Liefert, wie viele Angaben zur Art darin stehen, oder null
  const walk = (from, to, inside) => {
    let kinds = 0;
    for (let at = from; at < to;) {
      if (++boxes > MAX_BOXES || at + 8 > to) return null;
      const name = b.toString('latin1', at + 4, at + 8);
      let size = b.readUInt32BE(at), head = 8;
      if (size === 1) {
        if (at + 16 > to) return null;
        size = b.readUInt32BE(at + 8) * 2 ** 32 + b.readUInt32BE(at + 12);
        head = 16;
      } else if (size === 0 && !inside) size = to - at;
      if (size < head || at + size > to) return null;
      if (!inside && !TOP.has(name)) return null;
      if (name === 'trak') {
        if (inside !== 'moov' || walk(at + head, at + size, 'trak') !== 1) return null;
        tracks++;
      } else if (name === 'hdlr' && inside === 'mdia') {
        if (size < head + 12 || b.toString('latin1', at + head + 8, at + head + 12) !== 'soun') return null;
        kinds++;
      } else if (INSIDE.has(name)) {
        if (name !== (inside ? 'mdia' : 'moov') || (name === 'mdia' && inside !== 'trak')) return null;
        const n = walk(at + head, at + size, name);
        if (n === null) return null;
        kinds += n;
      }
      at += size;
    }
    return kinds;
  };
  return b.length > 8 && b.toString('latin1', 4, 8) === 'ftyp' && walk(0, b.length, '') !== null && tracks > 0;
}

/* ---------------- Ogg ---------------- */

const CRC = new Uint32Array(256).map((_, i) => {
  let r = i << 24;
  for (let k = 0; k < 8; k++) r = r & 0x80000000 ? (r << 1) ^ 0x04c11db7 : r << 1;
  return r >>> 0;
});
const CODECS = ['OpusHead', '\x01vorbis', '\x7fFLAC', 'Speex   '];

// Seite an Seite ohne Lücke, jede mit richtiger Prüfsumme: Sonst sucht ein Abspieler in ihr nach der nächsten und fände dort anderes
function ogg(b) {
  const known = new Set();
  let at = 0;
  while (at < b.length) {
    if (at + 27 > b.length || b.toString('latin1', at, at + 4) !== 'OggS' || b[at + 4] !== 0) return false;
    const count = b[at + 26], body = at + 27 + count;
    if (body > b.length) return false;
    let end = body;
    for (let i = 0; i < count; i++) end += b[at + 27 + i];
    if (end > b.length) return false;
    let crc = 0;
    for (let i = at; i < end; i++) crc = ((crc << 8) ^ CRC[(crc >>> 24) ^ (i >= at + 22 && i < at + 26 ? 0 : b[i])]) >>> 0;
    if (crc !== b.readUInt32LE(at + 22)) return false;
    const serial = b.readUInt32LE(at + 14);
    if (b[at + 5] & 2) {
      const start = b.toString('latin1', body, Math.min(end, body + 8));
      if (known.size >= 8 || !CODECS.some((c) => start.startsWith(c))) return false;
      known.add(serial);
    } else if (!known.has(serial)) return false;
    at = end;
  }
  return known.size > 0;
}

module.exports = { 'audio/mp4': mp4, 'audio/ogg': ogg };
