'use strict';
// ZIP-Archiv, das beim Senden entsteht: Es liegt nie mehr als ein Teil im Arbeitsspeicher. Größe und Prüfsumme jeder Datei stehen vor ihrem Inhalt,
// damit jedes Programm das Archiv öffnen kann. Über 4 GB oder 65 535 Dateien schreibt es die ZIP64-Angaben dazu.
const crypto = require('crypto');
const zlib = require('zlib');
const { promisify } = require('util');

const deflate = promisify(zlib.deflateRaw);
const BIG = 0xffffffff;
const DATE = 0x21; // 1.1.1980: Zeitpunkte stehen in den Dateien selbst

// Namen stammen von Personen: nichts, was beim Entpacken den Ordner verlässt oder ein Dateisystem stört
// max in Byte: Dateisysteme erlauben 255 je Name, davor steht noch eine Kennung. Die Endung bleibt erhalten.
function safeName(name, max = 150) {
  const s = String(name).toWellFormed().replace(/[\u0000-\u001f\u007f-\u009f\u200e\u200f\u202a-\u202e\u2066-\u2069/\\:*?"<>|]+/g, '_').replace(/^[.\s]+/, '_').replace(/[.\s]+$/, '_');
  if (Buffer.byteLength(s) <= max) return s || '_';
  const ext = /\.[^.\s]{1,12}$/.exec(s)?.[0] ?? '', room = max - Buffer.byteLength(ext);
  let out = '', size = 0;
  for (const c of s) {
    size += Buffer.byteLength(c);
    if (size > room) break;
    out += c;
  }
  return out.replace(/[.\s]+$/, '') + ext;
}

/** write(buffer): Promise, die erfüllt ist, sobald Platz für mehr ist; wirft, wenn die Verbindung endet. big nur für Tests */
function zipStream(write, { big = BIG, many = 0xffff } = {}) {
  const central = [], files = [], whole = crypto.createHash('sha256');
  let offset = 0;
  const put = async (buf) => {
    whole.update(buf);
    offset += buf.length;
    await write(buf);
  };

  async function entry(path, { method, crc, packed, size, sha256 }, body) {
    const name = Buffer.from(path), at = offset, head = Buffer.alloc(30);
    head.writeUInt32LE(0x04034b50, 0);
    head.writeUInt16LE(20, 4);
    head.writeUInt16LE(0x0800, 6);
    head.writeUInt16LE(method, 8);
    head.writeUInt16LE(DATE, 12);
    head.writeUInt32LE(crc, 14);
    head.writeUInt32LE(packed, 18);
    head.writeUInt32LE(size, 22);
    head.writeUInt16LE(name.length, 26);
    await put(Buffer.concat([head, name]));
    await body();
    const far = at >= big, extra = Buffer.alloc(far ? 12 : 0), c = Buffer.alloc(46);
    if (far) {
      extra.writeUInt16LE(1, 0);
      extra.writeUInt16LE(8, 2);
      extra.writeBigUInt64LE(BigInt(at), 4);
    }
    c.writeUInt32LE(0x02014b50, 0);
    c.writeUInt16LE(far ? 45 : 20, 4);
    c.writeUInt16LE(far ? 45 : 20, 6);
    c.writeUInt16LE(0x0800, 8);
    c.writeUInt16LE(method, 10);
    c.writeUInt16LE(DATE, 14);
    c.writeUInt32LE(crc, 16);
    c.writeUInt32LE(packed, 20);
    c.writeUInt32LE(size, 24);
    c.writeUInt16LE(name.length, 28);
    c.writeUInt16LE(extra.length, 30);
    c.writeUInt32LE(far ? BIG : at, 42);
    central.push(Buffer.concat([c, name, extra]));
    files.push({ path, size, sha256 });
  }

  return {
    files,
    async add(path, content) {
      const data = Buffer.isBuffer(content) ? content : Buffer.from(content), packed = await deflate(data);
      await entry(path, { method: 8, crc: zlib.crc32(data), packed: packed.length, size: data.length, sha256: crypto.createHash('sha256').update(data).digest('hex') }, () => put(packed));
    },
    /** read(from): nächstes Stück oder null. Wird zweimal gelesen: erst für Größe und Prüfsumme, dann zum Senden */
    async addPieces(path, read) {
      const sha = crypto.createHash('sha256');
      let crc = 0, size = 0;
      for (let p = await read(0); p?.length; p = await read(size)) {
        crc = zlib.crc32(p, crc);
        sha.update(p);
        size += p.length;
      }
      await entry(path, { method: 0, crc, packed: size, size, sha256: sha.digest('hex') }, async () => {
        for (let at = 0; at < size;) {
          const p = await read(at);
          if (!p?.length || at + p.length > size) throw new Error('Inhalt hat sich während des Exports geändert');
          at += p.length;
          await put(p);
        }
      });
    },
    async end() {
      const start = offset;
      for (const c of central) await put(c);
      const size = offset - start, n = central.length, far = start >= big || size >= big || n >= many;
      if (far) {
        const at = offset, e = Buffer.alloc(56), l = Buffer.alloc(20);
        e.writeUInt32LE(0x06064b50, 0);
        e.writeBigUInt64LE(44n, 4);
        e.writeUInt16LE(45, 12);
        e.writeUInt16LE(45, 14);
        e.writeBigUInt64LE(BigInt(n), 24);
        e.writeBigUInt64LE(BigInt(n), 32);
        e.writeBigUInt64LE(BigInt(size), 40);
        e.writeBigUInt64LE(BigInt(start), 48);
        l.writeUInt32LE(0x07064b50, 0);
        l.writeBigUInt64LE(BigInt(at), 8);
        l.writeUInt32LE(1, 16);
        await put(Buffer.concat([e, l]));
      }
      const e = Buffer.alloc(22);
      e.writeUInt32LE(0x06054b50, 0);
      e.writeUInt16LE(far ? 0xffff : n, 8);
      e.writeUInt16LE(far ? 0xffff : n, 10);
      e.writeUInt32LE(far ? BIG : size, 12);
      e.writeUInt32LE(far ? BIG : start, 16);
      await put(e);
      return { bytes: offset, sha256: whole.digest('hex') };
    },
  };
}

module.exports = { zipStream, safeName };
