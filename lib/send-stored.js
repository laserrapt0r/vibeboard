'use strict';
// Gespeicherte Binärdaten stückweise ausliefern: Es liegt nie mehr als ein Stück im Arbeitsspeicher, und das nächste holt der Server erst, wenn
// die Gegenseite das vorige abgenommen hat. Aufrufen erst nach der Rechteprüfung; die gilt für jede Anfrage, auch für jeden Teilbereich. Dauert eine
// Auslieferung länger, prüft again sie zwischendurch erneut.
const { turns } = require('./gate');

const PIECE = 128 * 1024;
const MAX_RANGE = 2 * 1024 * 1024; // Größter Teilbereich je Antwort. Der Browser fragt nach dem Rest, und dabei gelten wieder die Rechte.
const AGAIN_MS = 2000; // So lange gilt eine Rechteprüfung, während die Datei hinausgeht
const STALLED_MS = 30000; // So lange darf die Gegenseite nichts abnehmen
// Gleichzeitige Auslieferungen: Browser öffnen je Aufnahme ein oder zwei Verbindungen, zwölf reichen also auch für mehrere zugleich. Was darüber
// liegt, wartet länger, als eine stehen gebliebene Verbindung einen Platz behält. Gelesen wird dabei höchstens sechsmal zugleich: Sonst belegten viele
// Auslieferungen alle Verbindungen zur Datenbank. few und together sorgen dafür, dass wenige Personen mit stehen gebliebenen Abrufen nicht alle Plätze halten.
const BUSY = 'Gerade werden viele Dateien geladen. Bitte versuche es gleich noch einmal.';
const deliver = turns({ running: 200, mine: 12, few: 3, together: 50, waiting: 30, waitMs: STALLED_MS + 5000, message: BUSY });
// Vorschauen und Bilder in Kommentaren: Ein Board fordert auf einmal Hunderte an, und ein <img> fragt nach einer Absage nicht noch einmal. Darum eigene Plätze mit langer Warteschlange.
const pictures = turns({ running: 200, mine: 12, few: 3, together: 50, waiting: 1000, waitingTogether: 3000, queued: 20000, waitMs: 120000, message: BUSY });
const reading = turns({ running: 6, mine: 3, waiting: 200, waitMs: STALLED_MS, message: BUSY });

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

/**
 * user, boardId: für die Grenzen je Person und für die Gäste eines Boards. size, version: Kennung, unter der sich der Inhalt nie ändert. read(from, length): Puffer aus der Datenbank.
 * picture: Bild, das der Browser mit vielen anderen zugleich lädt. ranges: Teilbereiche zulassen. prepare(): vor dem ersten Lesen. Liefert null, wenn es den Inhalt nicht mehr gibt; dann ist noch nichts gesendet.
 * again(): prüft die Rechte erneut und wirft, wenn sie nicht mehr gelten. Dann bricht die Verbindung ab. Pflicht: Ohne die Angabe gibt es keine
 * Auslieferung, statt dass eine längere still abreißt.
 */
async function sendStored(req, res, { user, boardId, size, version, headers, read, again, againMs = AGAIN_MS, ranges = false, prepare = null, picture = false }) {
  if (typeof again !== 'function') throw new TypeError('sendStored braucht again');
  const checked = Date.now(); // die Route hat eben geprüft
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
  const userId = user.id, leave = await (picture ? pictures : deliver)(userId, res, user.role === 'guest' ? `guests:${boardId}` : null);
  try {
    return await send(res, { userId, from, end, read, again, againMs, checked, prepare, head: [range ? 206 : 200, { ...headers, ...base, 'Content-Length': end - from, ...(range ? { 'Content-Range': `bytes ${from}-${end - 1}/${size}` } : {}) }] });
  } finally {
    leave();
  }
}

async function send(res, { userId, from, end, read, again, againMs, checked, prepare, head }) {
  const inTurn = async (work) => {
    const leave = await reading(userId, res);
    try {
      return await work();
    } finally {
      leave();
    }
  };
  // Geprüft wird, wenn das Stück an der Reihe ist: Das Warten auf einen Platz zählt mit
  const next = (at) => inTurn(async () => {
    if (Date.now() - checked >= againMs) {
      await again();
      checked = Date.now();
    }
    return read(at, Math.min(PIECE, end - at));
  });
  // Das erste Stück vor den Kopfzeilen: Ist der Inhalt inzwischen gelöscht, kann die Route das noch melden
  if (prepare) await inTurn(prepare);
  let at = from, part = await next(at);
  if (!part || !part.length) return null;
  if (res.destroyed) return res;
  res.writeHead(...head);
  for (;;) {
    if (res.destroyed) return res;
    at += part.length;
    const room = res.write(part);
    if (at >= end) return res.end();
    if (!room && !(await drained(res))) return res.destroy();
    try {
      part = await next(at);
    } catch {
      part = null;
    }
    if (!part || !part.length) return res.destroy(); // Mittendrin gelöscht oder Recht entzogen: Die Länge ist schon zugesagt
  }
}

module.exports = { AGAIN_MS, drained, sendStored, parseRange, PIECE, MAX_RANGE };
