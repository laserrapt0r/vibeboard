'use strict';
// Gespeicherte Binärdaten stückweise ausliefern: Es liegt nie mehr als ein Stück im Arbeitsspeicher, und das nächste holt der Server erst, wenn
// die Gegenseite das vorige abgenommen hat. Aufrufen erst nach der Rechteprüfung; die gilt für jede Anfrage, auch für jeden Teilbereich.
const PIECE = 512 * 1024;
const MAX_RANGE = 2 * 1024 * 1024; // Größter Teilbereich je Antwort. Der Browser fragt nach dem Rest, und dabei gelten wieder die Rechte.
const STALLED_MS = 60000; // So lange darf die Gegenseite nichts abnehmen

/**
 * Teilbereich aus der Kopfzeile Range: { from, to } (beide eingeschlossen), 'bad' (nicht erfüllbar) oder null (keiner oder einer, den der
 * Server nicht unterstützt, etwa mehrere: dann gilt die ganze Datei, RFC 9110 14.2).
 */
function parseRange(header, size) {
  const m = /^bytes=(\d{0,15})-(\d{0,15})$/.exec(String(header || '').trim());
  if (!m || (!m[1] && !m[2])) return null;
  if (!m[1]) {
    const n = Number(m[2]);
    return n && size ? { from: Math.max(0, size - n), to: size - 1 } : 'bad';
  }
  const from = Number(m[1]), to = m[2] ? Number(m[2]) : size - 1;
  if (m[2] && to < from) return null; // ungültig, nicht unerfüllbar
  return from < size ? { from, to: Math.min(to, size - 1) } : 'bad';
}

// Wartet, bis der Puffer der Verbindung leer ist. false: Verbindung beendet oder zu lange still
const drained = (res) => new Promise((resolve) => {
  const done = (ok) => {
    clearTimeout(timer);
    res.off('drain', yes);
    res.off('close', no);
    resolve(ok);
  };
  const yes = () => done(true), no = () => done(false);
  const timer = setTimeout(no, STALLED_MS);
  res.on('drain', yes);
  res.on('close', no);
});

/** size, version: Kennung, unter der sich der Inhalt nie ändert. read(from, length): Puffer aus der Datenbank. ranges: Teilbereiche zulassen */
async function sendStored(req, res, { size, version, headers, read, ranges = false }) {
  const etag = `"${version}"`;
  const base = { ETag: etag, 'Cache-Control': 'private, no-cache', ...(ranges ? { 'Accept-Ranges': 'bytes' } : {}) };
  if (String(req.headers['if-none-match'] || '').includes(etag)) {
    res.writeHead(304, base);
    return res.end();
  }
  const stale = req.headers['if-range'] && req.headers['if-range'] !== etag;
  const range = ranges && !stale ? parseRange(req.headers.range, size) : null;
  if (range === 'bad') {
    res.writeHead(416, { ...base, 'Content-Range': `bytes */${size}` });
    return res.end();
  }
  const from = range ? range.from : 0, end = range ? Math.min(range.to + 1, from + MAX_RANGE) : size;
  // Das erste Stück vor den Kopfzeilen: Ist der Inhalt inzwischen gelöscht, kann die Route das noch melden
  let at = from, part = await read(at, Math.min(PIECE, end - at));
  if (!part || !part.length) return null;
  res.writeHead(range ? 206 : 200, { ...headers, ...base, 'Content-Length': end - from, ...(range ? { 'Content-Range': `bytes ${from}-${end - 1}/${size}` } : {}) });
  for (;;) {
    if (res.destroyed) return res;
    at += part.length;
    const room = res.write(part);
    if (at >= end) return res.end();
    if (!room && !(await drained(res))) return res.destroy();
    try {
      part = await read(at, Math.min(PIECE, end - at));
    } catch {
      part = null;
    }
    if (!part || !part.length) return res.destroy(); // Mittendrin gelöscht: Die Länge ist schon zugesagt
  }
}

module.exports = { sendStored, parseRange, PIECE, MAX_RANGE };
