'use strict';
// PNG, JPEG, WebP und GIF ohne Begleitdaten: Aufnahmeort, Gerät, Zeit, Texte, eingebettete Vorschaubilder und alles hinter dem Bild fallen weg, die
// Bildpunkte bleiben Byte für Byte gleich. Erlaubt ist, was zum Zeichnen nötig ist; Unbekanntes geht nicht mit.

const PNG_KEEP = new Set(['IHDR', 'PLTE', 'tRNS', 'gAMA', 'cHRM', 'sRGB', 'iCCP', 'sBIT', 'IDAT', 'IEND']);

// Abschnitte je Bild. Mehr hat kein echtes; ohne Grenze kostete eine Datei aus lauter winzigen Abschnitten Zeit und Speicher.
const MAX_PARTS = 100000;

// Zielpuffer für das, was bleibt. Größer als das Original wird das Ergebnis höchstens um ein Füllbyte je Ebene (WebP). part zählt jeden Abschnitt, auch weggelassene.
class Output {
  constructor(b) {
    this.b = b;
    this.to = Buffer.allocUnsafe(b.length + 2);
    this.n = 0;
    this.parts = 0;
  }

  part() {
    return ++this.parts <= MAX_PARTS;
  }

  keep(from, end) {
    this.n += this.b.copy(this.to, this.n, from, end);
  }

  done() {
    return this.to.subarray(0, this.n);
  }
}

function png(b) {
  const out = new Output(b);
  out.keep(0, 8);
  let pixels = false;
  for (let i = 8; i + 12 <= b.length;) {
    const end = i + 12 + b.readUInt32BE(i), type = b.toString('latin1', i + 4, i + 8);
    if (end > b.length || type === 'acTL' || !out.part()) return null; // abgeschnitten oder animiert
    if (type === 'IDAT') pixels = true;
    if (PNG_KEEP.has(type)) out.keep(i, end);
    if (type === 'IEND') return pixels ? out.done() : null;
    i = end;
  }
  return null;
}

// Von den Anwendungsdaten bleiben nur Farbprofil und Farbumrechnung
const jpegKeeps = (b, i, m) => (m < 0xe0 || m > 0xef) && m !== 0xfe
  || (m === 0xe2 && b.toString('latin1', i + 4, i + 16) === 'ICC_PROFILE\0') || (m === 0xee && b.toString('latin1', i + 4, i + 9) === 'Adobe');

function jpeg(b) {
  const out = new Output(b);
  out.keep(0, 2);
  let pixels = false;
  for (let i = 2; i + 1 < b.length;) {
    const m = b[i + 1];
    if (b[i] !== 0xff) return null;
    if (m === 0xff) { i++; continue; } // Füllbyte
    if (m === 0xd9) {
      out.keep(i, i + 2);
      return pixels ? out.done() : null;
    }
    if (m < 0xc0 || (m >= 0xd0 && m <= 0xd8) || i + 4 > b.length || !out.part()) return null;
    let end = i + 2 + b.readUInt16BE(i + 2);
    if (end < i + 4 || end > b.length) return null;
    if (m === 0xda) {
      // Bilddaten bis zum nächsten Abschnitt; FF 00 und die Wiederanlaufmarken gehören dazu
      while (end + 1 < b.length && !(b[end] === 0xff && b[end + 1] !== 0 && !(b[end + 1] >= 0xd0 && b[end + 1] <= 0xd7))) end++;
      pixels = true;
    }
    if (jpegKeeps(b, i, m)) out.keep(i, end);
    i = end;
  }
  return null;
}

// WebP: Aufnahmedaten (EXIF, XMP) und unbekannte Teile fallen weg, auch in den Einzelbildern einer Animation. Die Merker dafür im Kopf (VP8X) werden mit gelöscht.
const WEBP_KEEP = new Set(['VP8 ', 'VP8L', 'VP8X', 'ALPH', 'ANIM', 'ANMF', 'ICCP']);
const WEBP_FRAME = new Set(['VP8 ', 'VP8L', 'ALPH']);
const FRAME_HEAD = 16; // Lage, Dauer und Mischung eines Einzelbilds, dahinter wieder Abschnitte

// Übernimmt die erlaubten Abschnitte von i bis end; false, wenn etwas nicht aufgeht
function webpParts(out, i, end, allowed) {
  const { b, to } = out;
  while (i + 8 <= end) {
    const type = b.toString('latin1', i, i + 4), size = b.readUInt32LE(i + 4), stop = i + 8 + size;
    if (stop > end || !out.part()) return false;
    if (allowed.has(type)) {
      const at = out.n;
      if (type === 'ANMF') {
        if (size < FRAME_HEAD) return false;
        out.keep(i, i + 8 + FRAME_HEAD);
        if (!webpParts(out, i + 8 + FRAME_HEAD, stop, WEBP_FRAME)) return false;
        to.writeUInt32LE(out.n - at - 8, at + 4);
      } else {
        out.keep(i, stop);
        if (type === 'VP8X' && size) to[at + 8] &= ~0x0c;
      }
      if ((out.n - at) & 1) to[out.n++] = 0;
    }
    i = stop + (size & 1);
  }
  return true;
}

function webp(b) {
  if (b.length < 20 || b.toString('latin1', 8, 12) !== 'WEBP') return null;
  const out = new Output(b);
  out.keep(0, 12);
  if (!webpParts(out, 12, b.length, WEBP_KEEP) || out.n === 12) return null;
  out.to.writeUInt32LE(out.n - 8, 4);
  return out.done();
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
  const out = new Output(b);
  out.keep(0, i);
  while (i < b.length && b[i] !== 0x3b) {
    const picture = b[i] === 0x2c;
    if ((!picture && b[i] !== 0x21) || !out.part()) return null;
    const end = past(picture ? i + 11 + table(b[i + 9]) : i + 2);
    if (!end) return null;
    if (picture || b[i + 1] === 0xf9 || (b[i + 1] === 0xff && b[i + 2] === 11 && GIF_LOOPS.has(b.toString('latin1', i + 3, i + 14)))) out.keep(i, end);
    pixels ||= picture;
    i = end;
  }
  if (!pixels) return null;
  out.to[out.n++] = 0x3b;
  return out.done();
}

/** Bild ohne Begleitdaten; null, wenn es animiert oder nicht vollständig lesbar ist oder aus zu vielen Abschnitten besteht */
const still = (type, buf) => (type === 'png' ? png(buf) : type === 'jpeg' ? jpeg(buf) : null);

module.exports = { MAX_PARTS, still, webp, gif };
