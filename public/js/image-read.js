// Bilddateien einlesen: verkleinern, und was auf Boards nicht gespeichert wird (BMP, AVIF, HEIC, TIFF), in PNG oder JPEG umrechnen.
// Das Umrechnen übernimmt der Browser. Kennt er ein Format nicht, gibt es eine Meldung statt eines leeren Bildes.
import { T, LOCALE } from './i18n.js';

const MAX_SIDE = 1800; // größte Kante gespeicherter Bilder in Pixeln
const MAX_KEEP = 1.5e6; // Kleinere Dateien bleiben, wie sie sind
const MAX_FILE = 60 * 1024 * 1024;
const MAX_PLAIN = 5.5 * 1024 * 1024; // GIF und SVG bleiben unverändert. Als Text eingebettet passen sie so noch in ein Element (MAX_ELEMENT_BYTES in lib/sanitize.js)
const MAX_PIXELS = 100e6; // Entpackt braucht jeder Bildpunkt vier Bytes
const EXTRA = '.bmp,.avif,.heic,.heif,.tif,.tiff';
export const IMAGE_ACCEPT = 'image/*,' + EXTRA;

const NAMES = /\.(png|jpe?g|gif|webp|svg|bmp|avif|hei[cf]|tiff?)$/i;
// Manche Systeme nennen für HEIC und TIFF keinen Typ, dann zählt die Endung. Photoshop-Dateien kann kein Browser lesen.
export const isImageFile = (f) => (/^image\//.test(f.type) ? !/photoshop|psd/i.test(f.type) : (!f.type || f.type === 'application/octet-stream') && NAMES.test(f.name || ''));

// Formate, die unverändert gespeichert werden dürfen, am Inhalt erkannt: Der Server vergleicht Typ und Inhalt
function storedType(b, file) {
  const text = String.fromCharCode(...b.subarray(0, 12));
  if (text.startsWith('\x89PNG')) return 'image/png';
  if (text.startsWith('\xff\xd8\xff')) return 'image/jpeg';
  if (/^GIF8[79]a/.test(text)) return 'image/gif';
  if (text.startsWith('RIFF') && text.endsWith('WEBP')) return 'image/webp';
  return file.type === 'image/svg+xml' || /\.svg$/i.test(file.name || '') ? 'image/svg+xml' : null;
}

export function loadImage(src) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error(T('Bild konnte nicht gelesen werden')));
    img.src = src;
  });
}

function dataUrl(blob) {
  return new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(r.result);
    r.onerror = () => reject(new Error(T('Bild konnte nicht gelesen werden')));
    r.readAsDataURL(blob);
  });
}

function seeThrough(ctx, w, h) {
  const { data } = ctx.getImageData(0, 0, w, h);
  for (let i = 3; i < data.length; i += 4) if (data[i] < 250) return true;
  return false;
}

/**
 * Zeichnet einen Bereich des Bildes neu: { src, width }. box: Anteile 0 … 1, ohne Angabe das ganze Bild.
 * type: Format der Quelle; Fotos werden JPEG, PNG bleibt PNG, sonst entscheidet, ob etwas durchscheint.
 */
export function redraw(img, type, box = { x: 0, y: 0, w: 1, h: 1 }) {
  const sw = Math.max(1, img.naturalWidth * box.w), sh = Math.max(1, img.naturalHeight * box.h);
  if (img.naturalWidth * img.naturalHeight > MAX_PIXELS) throw new Error(T('Das Bild hat zu viele Bildpunkte. Verkleinere es zuerst.'));
  const f = Math.min(1, MAX_SIDE / Math.max(sw, sh));
  const c = document.createElement('canvas');
  c.width = Math.max(1, Math.round(sw * f));
  c.height = Math.max(1, Math.round(sh * f));
  const ctx = c.getContext('2d');
  ctx.drawImage(img, img.naturalWidth * box.x, img.naturalHeight * box.y, sw, sh, 0, 0, c.width, c.height);
  const photo = (q) => {
    ctx.globalCompositeOperation = 'destination-over'; // JPEG kennt keine Transparenz und zeigte sie schwarz
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, c.width, c.height);
    return c.toDataURL('image/jpeg', q);
  };
  const exact = type === 'image/png' || (type !== 'image/jpeg' && seeThrough(ctx, c.width, c.height));
  // Bildschirmfotos kommen oft als BMP oder TIFF: ohne Verlust, solange sie dabei klein bleiben
  const sharp = !exact && /bmp|tiff/.test(type);
  let src = exact || sharp ? c.toDataURL('image/png') : photo(0.85);
  if (sharp && src.length > 2e6) src = photo(0.85);
  if (src.length > 6e6) src = photo(0.75);
  const width = c.width;
  c.width = c.height = 0;
  if (!src.startsWith('data:image/')) throw new Error(T('Bild konnte nicht gelesen werden'));
  return { src, width };
}

async function read(file) {
  if (file.size > MAX_FILE) throw new Error(T`„${file.name}“ ist zu groß. Bilder dürfen höchstens ${MAX_FILE / 1024 / 1024} MB haben.`);
  const type = storedType(new Uint8Array(await file.slice(0, 12).arrayBuffer()), file);
  const fixed = type === 'image/gif' || type === 'image/svg+xml';
  if (fixed && file.size > MAX_PLAIN) throw new Error(T`„${file.name}“ ist zu groß. GIF- und SVG-Dateien dürfen höchstens ${(MAX_PLAIN / 1024 / 1024).toLocaleString(LOCALE)} MB haben.`);
  const url = URL.createObjectURL(type ? new Blob([file], { type }) : file);
  try {
    let img;
    try {
      img = await loadImage(url);
    } catch (e) {
      throw type ? e : new Error(T`„${file.name}“: Dieser Browser kann das Bildformat nicht lesen. Speichere das Bild als PNG oder JPEG.`);
    }
    // SVG ohne eigene Größe
    const nw = img.naturalWidth || 300, nh = img.naturalHeight || 150;
    let src, stored = nw;
    if (!type || (!fixed && (nw > MAX_SIDE || nh > MAX_SIDE || file.size > MAX_KEEP))) {
      const kind = type || (/\.(bmp|tiff?)$/i.test(file.name || '') ? 'image/bmp' : file.type || 'image/heic');
      ({ src, width: stored } = redraw(img, kind));
    } else src = await dataUrl(new Blob([file], { type }));
    // „bild@2x.png“ ist für doppelte Auflösung gedacht und erscheint halb so groß
    const density = Number(/@([23])x(?:\.[a-z0-9]+)?$/i.exec(file.name || '')?.[1] || 1);
    const full = nw / density;
    return { src, w: full, h: nh / density, origW: Math.abs(full - stored) > 0.5 ? Math.min(20000, full) : undefined };
  } finally {
    URL.revokeObjectURL(url);
  }
}

// Eins nach dem anderen: Mehrere große Bilder zugleich entpackt sprengten den Speicher
let queue = Promise.resolve();

/** Liest eine Bilddatei: { src, w, h, origW }. w und h sind die Maße bei 100 %. Wirft mit verständlicher Meldung. */
export function readImage(file) {
  const job = queue.then(() => read(file));
  queue = job.catch(() => {});
  return job;
}
