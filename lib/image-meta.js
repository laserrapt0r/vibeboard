'use strict';
// PNG, JPEG, WebP und GIF ohne Begleitdaten: Aufnahmeort, Gerät, Zeit, Texte, eingebettete Vorschaubilder und alles hinter dem Bild fallen weg, die
// Bildpunkte bleiben Byte für Byte gleich. Erlaubt ist, was zum Zeichnen nötig ist; Unbekanntes geht nicht mit.

const PNG_KEEP = new Set(['IHDR', 'PLTE', 'tRNS', 'gAMA', 'cHRM', 'sRGB', 'iCCP', 'sBIT', 'IDAT', 'IEND']);

function png(b) {
  const out = [b.subarray(0, 8)];
  let pixels = false;
  for (let i = 8; i + 12 <= b.length;) {
    const end = i + 12 + b.readUInt32BE(i), type = b.toString('latin1', i + 4, i + 8);
    if (end > b.length || type === 'acTL') return null; // abgeschnitten oder animiert
    if (type === 'IDAT') pixels = true;
    if (PNG_KEEP.has(type)) out.push(b.subarray(i, end));
    if (type === 'IEND') return pixels ? Buffer.concat(out) : null;
    i = end;
  }
  return null;
}

// Von den Anwendungsdaten bleiben nur Farbprofil und Farbumrechnung
const jpegKeeps = (b, i, m) => (m < 0xe0 || m > 0xef) && m !== 0xfe
  || (m === 0xe2 && b.toString('latin1', i + 4, i + 16) === 'ICC_PROFILE\0') || (m === 0xee && b.toString('latin1', i + 4, i + 9) === 'Adobe');

function jpeg(b) {
  const out = [b.subarray(0, 2)];
  let pixels = false;
  for (let i = 2; i + 1 < b.length;) {
    const m = b[i + 1];
    if (b[i] !== 0xff) return null;
    if (m === 0xff) { i++; continue; } // Füllbyte
    if (m === 0xd9) return pixels ? Buffer.concat([...out, b.subarray(i, i + 2)]) : null;
    if (m < 0xc0 || (m >= 0xd0 && m <= 0xd8) || i + 4 > b.length) return null;
    let end = i + 2 + b.readUInt16BE(i + 2);
    if (end < i + 4 || end > b.length) return null;
    if (m === 0xda) {
      // Bilddaten bis zum nächsten Abschnitt; FF 00 und die Wiederanlaufmarken gehören dazu
      while (end + 1 < b.length && !(b[end] === 0xff && b[end + 1] !== 0 && !(b[end + 1] >= 0xd0 && b[end + 1] <= 0xd7))) end++;
      pixels = true;
    }
    if (jpegKeeps(b, i, m)) out.push(b.subarray(i, end));
    i = end;
  }
  return null;
}

// WebP: Aufnahmedaten (EXIF, XMP) und unbekannte Teile fallen weg, auch bei Animationen. Die Merker dafür im Kopf (VP8X) werden mit gelöscht.
const WEBP_KEEP = new Set(['VP8 ', 'VP8L', 'VP8X', 'ALPH', 'ANIM', 'ANMF', 'ICCP']);

function webp(b) {
  if (b.length < 20 || b.toString('latin1', 8, 12) !== 'WEBP') return null;
  const parts = [];
  for (let i = 12; i + 8 <= b.length;) {
    const type = b.toString('latin1', i, i + 4), size = b.readUInt32LE(i + 4), end = i + 8 + size + (size & 1);
    if (i + 8 + size > b.length) return null;
    if (WEBP_KEEP.has(type)) {
      const part = Buffer.from(b.subarray(i, Math.min(end, b.length)));
      if (type === 'VP8X' && size) part[8] &= ~0x0c;
      parts.push(part, ...(end > b.length ? [Buffer.alloc(1)] : []));
    }
    i = end;
  }
  const body = Buffer.concat(parts), head = Buffer.from(b.subarray(0, 12));
  if (!body.length) return null;
  head.writeUInt32LE(body.length + 4, 4);
  return Buffer.concat([head, body]);
}

// GIF: Kommentare, Text und Anwendungsdaten fallen weg, von diesen bleibt nur die Zahl der Wiederholungen. Hinter dem Ende kommt nichts mehr mit.
const GIF_LOOPS = new Set(['NETSCAPE2.0', 'ANIMEXTS1.0']);
function gif(b) {
  if (b.length < 14 || !/^GIF8[79]a$/.test(b.toString('latin1', 0, 6))) return null;
  const table = (flags) => (flags & 0x80 ? 3 * 2 ** ((flags & 7) + 1) : 0);
  // Stelle hinter einer Folge von Teilblöcken; NaN, wenn das Ende fehlt
  const past = (i) => {
    while (i < b.length && b[i]) i += b[i] + 1;
    return i < b.length ? i + 1 : NaN;
  };
  let i = 13 + table(b[10]), pixels = false;
  if (i > b.length) return null;
  const out = [b.subarray(0, i)];
  while (i < b.length && b[i] !== 0x3b) {
    const picture = b[i] === 0x2c;
    if (!picture && b[i] !== 0x21) return null;
    const end = past(picture ? i + 11 + table(b[i + 9]) : i + 2);
    if (!end) return null;
    if (picture || b[i + 1] === 0xf9 || (b[i + 1] === 0xff && b[i + 2] === 11 && GIF_LOOPS.has(b.toString('latin1', i + 3, i + 14)))) out.push(b.subarray(i, end));
    pixels ||= picture;
    i = end;
  }
  return pixels ? Buffer.concat([...out, Buffer.from([0x3b])]) : null;
}

/** Bild ohne Begleitdaten; null, wenn es animiert oder nicht vollständig lesbar ist */
const still = (type, buf) => (type === 'png' ? png(buf) : type === 'jpeg' ? jpeg(buf) : null);

module.exports = { still, webp, gif };
