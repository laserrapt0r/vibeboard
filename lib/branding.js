'use strict';
// Eigenes Erscheinungsbild der Installation: Zeichen, Farbe der Kopfzeile, Willkommenstext und Hilfe-Adresse
const crypto = require('crypto');
const settings = require('./settings');
const uploads = require('./uploads');
const scanner = require('./virusscan');
const { HttpError } = require('./http');

const MAX_LOGO_BYTES = 300 * 1024; // steht auch in der Meldung dazu
const MAX_SIDE = 2000;
const LOGO_RE = /^data:image\/(png|jpeg|webp);base64,([A-Za-z0-9+/]+={0,2})$/;

// Breite und Höhe aus den Bilddaten: Ein winziges Bild kann entpackt den Speicher jedes Browsers füllen
function imageSize(type, b) {
  if (type === 'png') return b.length >= 24 && b.toString('latin1', 12, 16) === 'IHDR' ? [b.readUInt32BE(16), b.readUInt32BE(20)] : null;
  if (type === 'webp') {
    if (b.length < 30) return null;
    const kind = b.toString('latin1', 12, 16);
    if (kind === 'VP8X') return [b.readUIntLE(24, 3) + 1, b.readUIntLE(27, 3) + 1];
    if (kind === 'VP8 ') return [b.readUInt16LE(26) & 0x3fff, b.readUInt16LE(28) & 0x3fff];
    if (kind === 'VP8L') {
      const v = b.readUInt32LE(21);
      return [(v & 0x3fff) + 1, ((v >>> 14) & 0x3fff) + 1];
    }
    return null;
  }
  for (let i = 2; i + 9 < b.length;) {
    if (b[i] !== 0xff) return null;
    const m = b[i + 1];
    if (m === 0xff) { i++; continue; }
    if (m >= 0xc0 && m <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(m)) return [b.readUInt16BE(i + 7), b.readUInt16BE(i + 5)];
    if (m === 0xd9 || m === 0xda) return null;
    i += 2 + b.readUInt16BE(i + 2);
  }
  return null;
}

function parseLogo(src) {
  const m = src.length <= Math.ceil(MAX_LOGO_BYTES / 3) * 4 + 40 ? LOGO_RE.exec(src) : null;
  if (!m) return null;
  const buf = Buffer.from(m[2], 'base64');
  const size = buf.length && buf.length <= MAX_LOGO_BYTES && !scanner.decodeImageDataUrl(src).error ? imageSize(m[1], buf) : null;
  if (!size || !size.every((n) => n >= 1 && n <= MAX_SIDE)) return null;
  return { type: `image/${m[1]}`, buf, version: crypto.createHash('sha256').update(buf).digest('hex').slice(0, 16) };
}

// Text ohne Steuerzeichen, halbe Zeichen und solche, die unsichtbar sind oder die Schreibrichtung ändern (U+200C/D brauchen Schriften und Emojis)
const plain = (s) => s.replace(/\r\n?/g, '\n').replace(/(?![\n\u200c\u200d])[\p{Cc}\p{Cf}\u2028\u2029]|\p{Cs}/gu, '');
const cut = (s, n) => [...s].slice(0, n).join('');
const visible = (s) => (/[^\p{Cf}\s]/u.test(s) ? s : '');

function cleanHelpUrl(value) {
  const s = value.trim();
  if (!s) return '';
  if (s.length > 500 || !/^https?:\/\/[^\s\p{C}"'<>\\`]+$/iu.test(s) || !URL.canParse(s)) return null;
  const u = new URL(s);
  return ['http:', 'https:'].includes(u.protocol) && u.hostname && !u.username && !u.password && u.href.length <= 1000 ? u.href : null;
}

// Beim Speichern (settings.update): wirft bei Unbrauchbarem, kürzt nur, was beim Kürzen seinen Sinn behält
function clean(next) {
  if (next.logo && !parseLogo(next.logo)) throw new Error('Das Logo muss ein Bild (PNG, JPEG oder WebP) mit höchstens 300 KB und 2000 × 2000 Pixeln sein.');
  next.headerColor = next.headerColor.toLowerCase();
  if (next.headerColor && !/^#[0-9a-f]{6}$/.test(next.headerColor)) throw new Error('Farben bitte als Hexwert angeben, z. B. #4262ff.');
  const banner = visible(plain(next.banner).trim());
  if ([...banner].length > 1000 || banner.split('\n').length > 10) throw new Error('Der Willkommenstext darf höchstens 1000 Zeichen und 10 Zeilen haben.');
  next.banner = banner;
  const url = cleanHelpUrl(next.helpUrl);
  if (url === null) throw new Error('Die Hilfe-Adresse muss mit http:// oder https:// beginnen und darf keine Zugangsdaten enthalten.');
  next.helpUrl = url;
  next.helpLabel = visible(cut(plain(next.helpLabel).replace(/\s+/g, ' ').trim(), 40).trim());
}

// Vor dem Speichern: ein neues Logo auf Viren prüfen
async function checkLogo(req, admin, patch) {
  if (patch.logo !== undefined && typeof patch.logo !== 'string') throw new Error('Ungültiges Bildformat');
  if (patch.logo && patch.logo !== (await settings.get()).branding.logo) {
    // Erst Form und Größe, dann der Virenscan
    if (!parseLogo(patch.logo)) throw new Error('Das Logo muss ein Bild (PNG, JPEG oder WebP) mit höchstens 300 KB und 2000 × 2000 Pixeln sein.');
    const reason = await uploads.checkDataUrl(patch.logo, { req, userId: admin.id, kind: 'Logo' });
    if (reason) throw new Error(reason);
  }
}

let cached = { src: null, logo: null };
function logoOf(s) {
  if (cached.src !== s.branding.logo) cached = { src: s.branding.logo, logo: s.branding.logo ? parseLogo(s.branding.logo) : null };
  return cached.logo;
}

const publicPart = (s) => ({
  logo: logoOf(s) ? `/api/branding/logo?v=${logoOf(s).version}` : null,
  headerColor: /^#[0-9a-f]{6}$/.test(s.branding.headerColor) ? s.branding.headerColor : null,
});

// Nur für Personen mit Konto
const memberPart = (s) => ({
  banner: String(s.branding.banner || '').slice(0, 4000),
  help: s.branding.helpUrl && cleanHelpUrl(s.branding.helpUrl) ? { url: cleanHelpUrl(s.branding.helpUrl), label: s.branding.helpLabel || '' } : null,
});

function sendLogo(req, res, s) {
  const logo = logoOf(s);
  if (!logo) throw new HttpError(404, 'Nicht gefunden');
  const base = { ETag: `"${logo.version}"`, 'Cache-Control': 'public, max-age=300' };
  if (String(req.headers['if-none-match'] || '').includes(base.ETag)) {
    res.writeHead(304, base);
    return res.end();
  }
  // Als eigenständiges Dokument geöffnet, soll das Bild nichts ausführen und nichts nachladen
  res.writeHead(200, { ...base, 'Content-Type': logo.type, 'Content-Length': logo.buf.length, 'Content-Security-Policy': "default-src 'none'; sandbox" });
  return res.end(logo.buf);
}

module.exports = { clean, checkLogo, publicPart, memberPart, sendLogo, parseLogo, imageSize, cleanHelpUrl, plain, visible };
