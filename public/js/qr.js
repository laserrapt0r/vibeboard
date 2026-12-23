// QR-Code (ISO/IEC 18004) für Links: Bytes, Fehlerkorrektur M, Versionen 1 bis 15, also bis zu 412 Zeichen ohne Umlaute.
// Alles entsteht im Browser, der Link geht an niemanden. Geprüft in scripts/test-qr.js gegen feste Werte.

const EC = [10, 16, 26, 18, 24, 16, 18, 22, 22, 26, 30, 22, 22, 24, 24]; // Korrekturbytes je Block
const BLOCKS = [1, 1, 1, 2, 2, 4, 4, 4, 5, 5, 5, 8, 9, 9, 10];
const DATA = [16, 28, 44, 64, 86, 108, 124, 154, 182, 216, 254, 290, 334, 365, 415]; // Datenbytes insgesamt
const ALIGN = [[], [6, 18], [6, 22], [6, 26], [6, 30], [6, 34], [6, 22, 38], [6, 24, 42], [6, 26, 46], [6, 28, 50], [6, 30, 54], [6, 32, 58], [6, 34, 62], [6, 26, 46, 66], [6, 26, 48, 70]];
export const MASKS = [
  (r, c) => (r + c) % 2 === 0, (r) => r % 2 === 0, (r, c) => c % 3 === 0, (r, c) => (r + c) % 3 === 0,
  (r, c) => (Math.floor(r / 2) + Math.floor(c / 3)) % 2 === 0, (r, c) => ((r * c) % 2) + ((r * c) % 3) === 0,
  (r, c) => (((r * c) % 2) + ((r * c) % 3)) % 2 === 0, (r, c) => (((r + c) % 2) + ((r * c) % 3)) % 2 === 0,
];

// Rechnen im Körper GF(256) mit dem Polynom 0x11d
const EXP = new Uint8Array(512), LOG = new Uint8Array(256);
for (let i = 0, x = 1; i < 255; i++) {
  EXP[i] = EXP[i + 255] = x;
  LOG[x] = i;
  x = x & 128 ? (x << 1) ^ 0x11d : x << 1;
}

export function errorBytes(data, n) {
  let gen = [1];
  for (let i = 0; i < n; i++) {
    const next = new Array(gen.length + 1).fill(0);
    gen.forEach((g, j) => {
      next[j] ^= g;
      if (g) next[j + 1] ^= EXP[LOG[g] + i];
    });
    gen = next;
  }
  const rest = [...data, ...new Array(n).fill(0)];
  for (let i = 0; i < data.length; i++) {
    const f = rest[i];
    if (f) gen.forEach((g, j) => (rest[i + j] ^= EXP[LOG[g] + LOG[f]]));
  }
  return rest.slice(data.length);
}

// Rest der Teilung durch das Polynom, für Format- und Versionsangabe
function bch(value, poly, bits) {
  let v = value << bits;
  const top = 32 - Math.clz32(poly);
  while (32 - Math.clz32(v) >= top) v ^= poly << (32 - Math.clz32(v) - top);
  return (value << bits) | v;
}
export const formatBits = (mask) => bch(mask, 0x537, 10) ^ 0x5412; // Stufe M hat die Kennung 00
export const versionBits = (version) => bch(version, 0x1f25, 12);

function codewords(bytes, version) {
  const bits = [], put = (v, n) => {
    for (let i = n - 1; i >= 0; i--) bits.push((v >> i) & 1);
  };
  put(4, 4);
  put(bytes.length, version < 10 ? 8 : 16);
  bytes.forEach((b) => put(b, 8));
  const total = DATA[version - 1];
  put(0, Math.min(4, total * 8 - bits.length));
  while (bits.length % 8) bits.push(0);
  const data = [];
  for (let i = 0; i < bits.length; i += 8) data.push(parseInt(bits.slice(i, i + 8).join(''), 2));
  for (let i = 0; data.length < total; i++) data.push(i % 2 ? 17 : 236);
  // Blöcke bilden (die hinteren haben ein Byte mehr) und verschränken
  const n = BLOCKS[version - 1], short = Math.floor(total / n), long = total % n, blocks = [];
  for (let i = 0, at = 0; i < n; i++) {
    const len = short + (i >= n - long ? 1 : 0);
    blocks.push(data.slice(at, at + len));
    at += len;
  }
  const checks = blocks.map((b) => errorBytes(b, EC[version - 1])), out = [];
  for (let i = 0; i <= short; i++) for (const b of blocks) if (i < b.length) out.push(b[i]);
  for (let i = 0; i < EC[version - 1]; i++) for (const c of checks) out.push(c[i]);
  return out;
}

function build(words, version, mask) {
  const size = version * 4 + 17, m = Array.from({ length: size }, () => new Array(size).fill(null));
  const square = (r0, c0, n, dark) => {
    for (let r = -1; r <= n; r++) for (let c = -1; c <= n; c++) if (m[r0 + r]?.[c0 + c] !== undefined) m[r0 + r][c0 + c] = r >= 0 && c >= 0 && r < n && c < n && dark(r, c);
  };
  const ring = (n) => (r, c) => Math.max(Math.abs(r - (n - 1) / 2), Math.abs(c - (n - 1) / 2)) !== (n - 3) / 2;
  for (const [r, c] of [[0, 0], [0, size - 7], [size - 7, 0]]) square(r, c, 7, ring(7));
  const at = ALIGN[version - 1], last = at.at(-1);
  for (const r of at) for (const c of at) {
    if ((r === 6 && (c === 6 || c === last)) || (c === 6 && r === last)) continue;
    for (let y = -2; y <= 2; y++) for (let x = -2; x <= 2; x++) m[r + y][c + x] = Math.max(Math.abs(x), Math.abs(y)) !== 1;
  }
  for (let i = 8; i < size - 8; i++) m[6][i] = m[i][6] = i % 2 === 0;
  const f = formatBits(mask), bit = (i) => ((f >> i) & 1) === 1;
  for (let i = 0; i < 15; i++) {
    const down = i < 6 ? i : i < 8 ? i + 1 : size - 15 + i; // Spalte 8 von oben nach unten
    const left = i < 8 ? size - 1 - i : i === 8 ? 7 : 14 - i; // Zeile 8 von rechts nach links
    m[down][8] = m[8][left] = bit(i);
  }
  m[size - 8][8] = true;
  if (version > 6) {
    const v = versionBits(version);
    for (let i = 0; i < 18; i++) m[Math.floor(i / 3)][size - 11 + (i % 3)] = m[size - 11 + (i % 3)][Math.floor(i / 3)] = ((v >> i) & 1) === 1;
  }
  // Daten im Zickzack von rechts unten, die senkrechte Taktlinie wird übersprungen
  let i = 0, up = true;
  for (let c = size - 1; c > 0; c -= 2, up = !up) {
    if (c === 6) c--;
    for (let k = 0; k < size; k++) {
      const r = up ? size - 1 - k : k;
      for (const x of [c, c - 1]) {
        if (m[r][x] !== null) continue;
        const dark = i < words.length * 8 && ((words[i >> 3] >> (7 - (i & 7))) & 1) === 1;
        m[r][x] = dark !== MASKS[mask](r, x);
        i++;
      }
    }
  }
  return m;
}

// Bewertung nach Norm: lange Reihen, Blöcke, suchmusterähnliche Folgen, ungleiche Anteile
function penalty(m) {
  const n = m.length;
  let p = 0, dark = 0;
  const lines = [...m, ...m.map((_, c) => m.map((row) => row[c]))];
  for (const line of lines) {
    for (let i = 0, run = 0; i < n; i++) {
      run = i && line[i] === line[i - 1] ? run + 1 : 1;
      if (run === 5) p += 3;
      else if (run > 5) p++;
    }
    const s = line.map((x) => (x ? '1' : '0')).join('');
    for (let i = 0; i + 11 <= n; i++) if (s.startsWith('10111010000', i) || s.startsWith('00001011101', i)) p += 40;
  }
  for (let r = 0; r < n; r++) for (let c = 0; c < n; c++) {
    if (m[r][c]) dark++;
    if (r && c && m[r][c] === m[r - 1][c] && m[r][c] === m[r][c - 1] && m[r][c] === m[r - 1][c - 1]) p += 3;
  }
  return p + Math.floor(Math.abs((dark * 100) / (n * n) - 50) / 5) * 10;
}

/** Felder des QR-Codes, zeilenweise, true ist dunkel; null, wenn der Text zu lang ist. mask nur für Prüfungen. */
export function qrMatrix(text, mask = null) {
  const bytes = [...new TextEncoder().encode(text)];
  const version = DATA.findIndex((n, i) => bytes.length <= n - (i < 9 ? 2 : 3)) + 1;
  if (!version) return null;
  const words = codewords(bytes, version);
  if (mask !== null) return build(words, version, mask);
  return MASKS.map((_, i) => build(words, version, i)).map((m) => [penalty(m), m]).reduce((a, b) => (b[0] < a[0] ? b : a))[1];
}

/** SVG mit weißem Rand (vier Felder, so verlangt es die Norm) */
export function qrSvg(text, label = '') {
  const m = qrMatrix(text);
  if (!m) return null;
  const n = m.length + 8, d = [];
  m.forEach((row, r) => row.forEach((dark, c) => dark && d.push(`M${c + 4} ${r + 4}h1v1h-1z`)));
  const name = label.replace(/[&<>"]/g, (x) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[x]);
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${n} ${n}" width="${n * 8}" height="${n * 8}" shape-rendering="crispEdges" role="img" aria-label="${name}"><rect width="${n}" height="${n}" fill="#fff"/><path d="${d.join('')}" fill="#000"/></svg>`;
}
