'use strict';
// PNG und JPEG ohne Begleitdaten: Aufnahmeort, Gerät, Zeit, Texte, eingebettete Vorschaubilder und alles hinter dem Bild fallen weg, die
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

/** Bild ohne Begleitdaten; null, wenn es animiert oder nicht vollständig lesbar ist */
const still = (type, buf) => (type === 'png' ? png(buf) : type === 'jpeg' ? jpeg(buf) : null);

module.exports = { still };
