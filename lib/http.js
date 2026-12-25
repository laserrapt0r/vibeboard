'use strict';
// HTTP-Hilfsfunktionen
const fs = require('fs');
const zlib = require('zlib');
const path = require('path');
const { pipeline } = require('stream');
const crypto = require('crypto');
const { Budget, share, heapShare, MB } = require('./budget');
const i18n = require('./i18n');

const MAX_BODY = 40 * 1024 * 1024;
// Grenze für JSON, wenn eine Route nichts anderes verlangt. Nur Board-Inhalte, Vorlagen und Bilder brauchen mehr (MAX_BODY).
const MAX_JSON = 1024 * 1024;

/* ---------------- Arbeitsspeicher ---------------- */

// Was Anfragen im Speicher belegen, vom ersten Byte bis zum Ende ihrer Bearbeitung (releaseBody in server.js), und was Antworten belegen, bis die
// Gegenseite sie abgenommen hat. Kleines ist frei. Wer abgewiesen wird, bekommt 429 mit dem Grund „busy“: Der Browser versucht es von selbst noch einmal.
const bodies = new Budget({ max: share(1 / 3), mine: share(1 / 6), small: 256 * 1024 });
const outgoing = new Budget({ max: share(1 / 6), mine: share(1 / 6) / 4, small: 256 * 1024 });
const BUSY_SECONDS = 5;
const busy = () => Object.assign(new HttpError(429, 'Der Server ist gerade stark ausgelastet. Bitte versuche es gleich noch einmal.', 'busy'), { retryAfter: BUSY_SECONDS });

// Auf wen es zählt: das Konto, bei Gästen der Gastlink (jeder Beitritt ist ein neues Konto), ohne Anmeldung die Herkunft
function payer(req) {
  const u = req._user;
  if (u) return u.role === 'guest' ? `guests:${u.guest_link_id}` : `user:${u.id}`;
  return req._payer || `ip:${req.socket ? limitIp(req) : ''}`;
}

function releaseBody(req) {
  for (const l of req._bodies?.splice(0) || []) l.close();
}

// Aus wenigen Zeichen JSON können sehr viele Objekte werden. Darum schätzt weigh vor dem Umwandeln, was der Inhalt danach im Speicher belegt: in einem
// Durchgang über die Bytes, der Inhalt von Zeichenketten zählt nicht. WEIGHT.large ist für ganze Boards (40 MB aus gewöhnlichen Elementen kommen auf etwa
// 170 MB) und richtet sich nach dem Speicher für Objekte, WEIGHT.ops für ein Paket von Änderungen; der Browser teilt vorher auf (packets in sync.js).
const WEIGHT = { json: 32 * MB, ops: Math.min(96 * MB, heapShare(1 / 5)), large: heapShare(1 / 3) };
// Tiefer als MAX_DEPTH verschachtelt ist kein gültiger Inhalt, und Durchgänge darüber sollen nicht am Stapel scheitern.
const MAX_DEPTH = 200;
function weigh(buf) {
  let depth = 0, objects = 0, lists = 0, parts = 0, names = 0, strings = 0;
  for (let i = 0; i < buf.length; i++) {
    const c = buf[i];
    if (c === 0x22) {
      strings++;
      for (i++; i < buf.length && buf[i] !== 0x22; i++) if (buf[i] === 0x5c) i++;
    } else if (c === 0x2c) parts++;
    else if (c === 0x3a) names++;
    else if (c === 0x7b || c === 0x5b) {
      if (c === 0x7b) objects++;
      else lists++;
      if (++depth > MAX_DEPTH) return Infinity;
    } else if (c === 0x7d || c === 0x5d) depth--;
  }
  return objects * 56 + lists * 32 + parts * 16 + names * 8 + Math.max(0, strings - names) * 24;
}

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.webmanifest': 'application/manifest+json; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.ico': 'image/x-icon',
};

class HttpError extends Error {
  constructor(status, message, code) {
    super(message);
    this.status = status;
    if (code) this.code = code; // maschinenlesbarer Grund, z. B. 'unverified'
  }
}

function readBody(req, limit = MAX_BODY, options = undefined) {
  return readRaw(req, limit, options).then((b) => b.toString('utf8'));
}

/* ---------------- Rechte, die während der Anfrage enden ---------------- */

// Zwischen der Rechteprüfung und dem Schreiben kann viel Zeit liegen: Der Körper kommt langsam an, ein Virenscan oder ein fremder Dienst braucht
// lange. Darum merkt sich die Anfrage ihre Prüfungen (guarded) und wiederholt sie, sobald sie älter als SETTLED_MS sind: nach jedem Körper von
// selbst (readRaw), nach dem Prüfen von Dateien ebenso (lib/uploads.js), sonst über recheck. Eine Prüfung, die nicht mehr besteht, wirft selbst.
// Besteht sie noch, aber mit weniger Rechten als vorher, gilt die Anfrage auch nicht: Die Route hat sich die bisherigen gemerkt. Neue Rechte schaden nicht.
const SETTLED_MS = 100;
const rightsChanged = () => new HttpError(409, 'Deine Rechte haben sich gerade geändert. Bitte versuche es noch einmal.', 'rights_changed');

// check() liefert, womit die Route weiterarbeitet, oder wirft. Alles, was die Route verlangt, gehört in diese Prüfung, sonst wird es nicht wiederholt.
// mark(ergebnis): Liste dessen, was sich die Route darüber hinaus merkt. Zahlen dürfen steigen, aber nicht sinken, alles andere muss gleich bleiben.
async function guarded(req, key, check, mark = () => []) {
  const found = await check();
  req._guards ||= new Map();
  if (!req._guards.has(key)) req._guards.set(key, { check, mark, was: mark(found), at: Date.now() });
  return found;
}

// Alle bisherigen Prüfungen noch einmal, mit Sitzung und Konto frisch aus der Datenbank (req._forget setzt lib/auth.js)
async function recheck(req) {
  if (!req?._guards) return;
  req._forget?.();
  for (const g of [...req._guards.values()]) {
    const now = g.mark(await g.check());
    if (g.was.some((v, i) => (typeof v === 'number' ? !(now[i] >= v) : now[i] !== v))) throw rightsChanged();
    g.at = Date.now();
  }
}

async function recheckLate(req) {
  if (req?._guards && [...req._guards.values()].some((g) => Date.now() - g.at > SETTLED_MS)) await recheck(req);
}

/* ---------------- Fristen für den Anfragekörper ---------------- */

// Schutz gegen tröpfelnde Anfragen: Der Körper muss nach BODY_MS vollständig sein. Nur wer eine Datei annimmt, liest ohne diese Frist, dafür mit
// einem Mindesttempo (readRaw mit steady). Gesetzt wird die Frist in server.js für jede Anfrage, bevor irgendeine Route sie sieht.
// requestMs: äußerste Grenze für eine ganze Anfrage (server.js), Node kennt sie nicht je Route. Auch die größte erlaubte muss beim Mindesttempo hineinpassen:
// 100 MB brauchen mit bytesPerSecond 27 Minuten, MAX_BODY mit opsBytesPerSecond (Pakete von Änderungen) 43.
const LIMITS = { bodyMs: 60000, tickMs: 5000, ticks: 4, bytesPerSecond: 64 * 1024, opsBytesPerSecond: 16 * 1024, requestMs: 50 * 60000 };
const TOO_SLOW = 'Das Hochladen war zu langsam oder ist stehen geblieben. Bitte versuche es mit einer besseren Verbindung noch einmal.';

function bodyDeadline(req, res) {
  if (!req.headers['transfer-encoding'] && !(Number(req.headers['content-length']) > 0)) return;
  let timer = null;
  const late = () => {
    const s = req.socket;
    if (req.complete || !s || s.destroyed) return;
    if (!res.headersSent) s.write('HTTP/1.1 408 Request Timeout\r\nConnection: close\r\n\r\n');
    s.destroy();
  };
  const off = () => clearTimeout(timer);
  const arm = () => {
    off();
    if (req.complete) return;
    timer = setTimeout(late, LIMITS.bodyMs);
    timer.unref();
  };
  req._deadline = { off, arm };
  req.on('end', off);
  arm();
}

// Rohdaten (z. B. hochgeladene Dateien)
// steady: statt der festen Frist ein Mindesttempo über die letzten ticks × tickMs. So darf eine große Datei länger brauchen, ohne dass jemand mit
// einzelnen Bytes einen Platz belegen kann. patient: Das Mindesttempo gilt erst nach bodyMs, damit kleine Dateien auch über langsame Leitungen ankommen;
// nur dort, wo niemand anderem ein Platz fehlt. pace: eigenes Mindesttempo in Bytes je Sekunde, wo Plätze besonders knapp sind.
// large: { over, take }: Wird der Körper größer als over, nach Ankündigung oder tatsächlich, braucht er einen Platz. take() liefert, ob einer frei war.
// copies: So oft liegt der Körper nach dem Lesen im Speicher, etwa beim Prüfen und beim Schreiben in die Datenbank.
async function readRaw(req, limit, options) {
  const body = await collect(req, limit, options);
  await recheckLate(req);
  return body;
}

function collect(req, limit = MAX_BODY, { steady = false, patient = false, pace = LIMITS.bytesPerSecond, large = null, copies = 1 } = {}) {
  // Angekündigte Übergröße gleich ablehnen, ohne etwas davon in den Speicher zu lesen
  const announced = Number(req.headers['content-length']) || 0;
  if (announced > limit) return Promise.reject(new HttpError(413, 'Anfrage zu groß'));
  let placed = !large;
  const place = (n) => placed || n <= large.over || (placed = large.take());
  const crowded = () => new HttpError(429, 'Zu viele Anfragen. Bitte warte kurz.');
  // Endete die Verbindung schon, etwa während der Prüfung der Rechte, meldet Node nichts mehr: Ohne diese Abfrage wartete die Route für immer
  const aborted = () => Object.assign(new Error('Verbindung beendet'), { code: 'ECONNRESET' });
  if (req.destroyed) return Promise.reject(aborted());
  if (!place(announced)) return Promise.reject(crowded());
  return new Promise((resolve, reject) => {
    let chunks = [], size = 0, over = false, tick = null, whole = null;
    const lease = bodies.open(payer(req), () => end(reject, busy()));
    (req._bodies ||= []).push(lease);
    const end = (fn, v) => {
      if (over) return;
      over = true;
      clearInterval(tick);
      chunks = [];
      whole = null;
      if (fn === reject) lease.close();
      else lease.charge(size * (copies - 1));
      lease.evict = null;
      if (steady) req._deadline?.arm(); // Was jetzt noch kommt, wird verworfen, und auch das nicht beliebig lange
      fn(v);
    };
    if (steady) {
      const since = Date.now(), seen = [0], least = LIMITS.ticks * LIMITS.tickMs / 1000 * pace;
      req._deadline?.off();
      tick = setInterval(() => {
        const got = seen.length === LIMITS.ticks ? size - seen.shift() : least;
        if (got < least && (!patient || Date.now() - since >= LIMITS.bodyMs)) return end(reject, new HttpError(408, TOO_SLOW));
        return seen.push(size);
      }, LIMITS.tickMs);
    }
    req.on('data', (c) => {
      if (over) return;
      size += c.length;
      if (size > limit) {
        end(reject, new HttpError(413, 'Anfrage zu groß'));
        req.destroy();
        return;
      }
      if (!place(size)) return end(reject, crowded());
      if (!lease.add(c.length)) return end(reject, busy());
      // Großes gleich an seinen Platz: Aus Stücken zusammengesetzt läge es am Ende doppelt im Speicher
      if (!whole && size > MB && size <= announced) {
        whole = Buffer.allocUnsafeSlow(announced);
        Buffer.concat(chunks).copy(whole);
        chunks = [];
      }
      if (whole) c.copy(whole, size - c.length);
      else chunks.push(c);
    });
    req.on('end', () => end(resolve, over ? null : whole ? whole.subarray(0, size) : Buffer.concat(chunks)));
    req.on('error', (e) => end(reject, e));
    req.on('close', () => end(reject, aborted())); // nach end ohne Wirkung
  });
}

// weight: größtes Gewicht des Inhalts, siehe weigh
async function readJson(req, limit = MAX_JSON, options = undefined) {
  const buf = await readRaw(req, limit, options);
  return buf.length ? parseJson(buf, options?.weight, req) : {};
}

// \u0000 und einzelne Surrogate lehnt PostgreSQL ab. Sie entfallen hier, bei allem, was als JSON hereinkommt, in einem Feldnamen
// führen sie zur Ablehnung: So gelten Prüfungen, Sperren und
// Speicher demselben Wert. Aus Bytes selbst kann beides nicht entstehen, nur aus Escapes; wo keine stehen, kostet es nichts.
const wellFormed = (s) => !s.includes('\0') && s.isWellFormed();
const cleanText = (s) => (wellFormed(s) ? s : s.replace(/\0|\p{Cs}/gu, ''));
// Kennwörter und Schlüssel gehen genau so weiter, wie sie eingegeben wurden
const SECRET = /pass|secret|token|^current$|^(?:pixabay|ai)Key$/i;
function cleanValues(v, inList = false) {
  if (typeof v === 'string') return cleanText(v);
  if (!v || typeof v !== 'object') return v;
  if (Array.isArray(v)) {
    for (let i = 0; i < v.length; i++) v[i] = cleanValues(v[i], true);
    return v;
  }
  for (const k of Object.keys(v)) { // ohne Paare: Bei Millionen Feldern kosteten sie mehr Speicher als der Inhalt
    if (!wellFormed(k)) throw new HttpError(400, 'Ungültiges JSON');
    const x = v[k];
    // Eingabeschritte: Ohne ein Zeichen darin träfen alle folgenden die falsche Stelle. Über sie entscheidet expandPatches in lib/boards.js.
    if (k === 'ops' && v.op === 'ttext') continue;
    if (!inList && typeof x === 'string' && SECRET.test(k)) continue;
    const value = cleanValues(x, inList);
    if (value !== x) v[k] = value;
  }
  return v;
}
const mayBeOdd = (buf) => ['\\u0000', '\\ud', '\\uD'].some((x) => buf.includes(x));

function parseJson(buf, weight = WEIGHT.json, req = null) {
  const need = weigh(buf);
  if (need === Infinity) throw new HttpError(413, 'Der Inhalt ist zu tief verschachtelt.', 'too_many_parts');
  if (need > weight) throw new HttpError(413, 'Der Inhalt besteht aus zu vielen einzelnen Teilen. Bitte teile ihn auf.', 'too_many_parts');
  const lease = req?._bodies?.at(-1);
  if (lease && !lease.add(need)) throw busy();
  let v;
  try {
    v = JSON.parse(buf.toString('utf8'));
  } catch {
    throw new HttpError(400, 'Ungültiges JSON');
  }
  // Routen greifen direkt auf Felder zu – null, Zahlen und Texte sind kein gültiger Inhalt
  if (!v || typeof v !== 'object') throw new HttpError(400, 'Ungültiges JSON');
  return mayBeOdd(buf) ? cleanValues(v) : v;
}

function json(res, status, data, headers = {}) {
  const text = JSON.stringify(data);
  occupy(res, text.length);
  res.writeHead(status, { 'Content-Type': MIME['.json'], 'Cache-Control': 'no-store', ...headers });
  res.end(text);
  return text.length;
}

/** Inhalt der Antwort auf einen Fehler. Ab Status 500 geht der Text nur hinaus, wenn ihn jemand ausdrücklich für Menschen geschrieben hat (HttpError):
 * Alles andere kann Einzelheiten des Servers oder der Datenbank nennen. Die Kennung der Anfrage hilft, den Fehler im Protokoll zu finden. */
function failure(e, requestId) {
  const failed = !(e.status < 500);
  if (failed && !(e instanceof HttpError)) return { error: i18n.tr('Interner Serverfehler'), requestId };
  return { error: i18n.tr(e.message), ...(e.code ? { code: e.code } : {}), ...(failed ? { requestId } : {}) };
}

// Eine Antwort liegt im Speicher, bis die Gegenseite sie abgenommen hat. Wer schon viel offen hat, bekommt beim Lesen erst einmal nichts Neues;
// Antworten auf Änderungen gehen immer hinaus, sonst bliebe ihr Ausgang unklar.
// res._owed: Die Antwort trägt, was es kein zweites Mal gibt (abgeholte Nachrichten), sie geht darum ebenfalls immer hinaus.
// shared: Diesen Buffer bekommen mehrere, er zählt nur einmal. PATIENCE: So lange behält jede Antwort ihren Platz, auch wenn andere warten. Erst wer
// danach noch nicht fertig ist, weicht, und nur, wenn der Platz gebraucht wird.
const PATIENCE = { ms: 30000, bytesPerSecond: 64 * 1024 };
const sharedOut = new Map(); // Buffer -> { lease, to }
let sharedCount = 0;
function occupy(res, size, shared = null) {
  if (res._sending || size <= outgoing.small || !res.req || !res.once || res.destroyed) return; // schon weg: „close“ käme nicht noch einmal
  const known = shared && sharedOut.get(shared), lease = known ? known.lease : outgoing.open(shared ? `shared:${++sharedCount}` : payer(res.req)), to = known ? known.to : new Set();
  if (!known) {
    if (['GET', 'HEAD'].includes(res.req.method) && !res._owed && !lease.add(size)) {
      lease.close();
      throw busy();
    }
    if (!lease.size) lease.charge(size);
    if (shared) sharedOut.set(shared, { lease, to });
  }
  to.add(res);
  lease.late = { at: Date.now() + PATIENCE.ms + size / PATIENCE.bytesPerSecond * 1000, end: () => {
    if (shared) sharedOut.delete(shared);
    for (const r of [...to]) r.destroy();
  } };
  res._sending = lease;
  res.once('close', () => {
    to.delete(res);
    if (to.size) return;
    lease.close();
    if (shared && sharedOut.get(shared)?.lease === lease) sharedOut.delete(shared);
  });
}

// Nimmt die Gegenseite einer fertigen oder laufenden Antwort STALLED_MS lang nichts ab, endet die Verbindung. Node meldet timeout nur, wenn in der Zeit
// auch vom Wartenden nichts abgeflossen ist; steht nichts zum Senden an, bleibt es ohne Folgen (eine Route rechnet noch, ein Körper kommt gerade an).
const STALLED_MS = 30000;
function watchReceiver(res, ms = STALLED_MS) {
  const sock = res.req?.socket;
  if (!sock) return;
  sock.setTimeout(ms);
  res.on('timeout', () => {
    if (!res.writableFinished && res.writableLength > 0) res.destroy();
  });
  if (res.socket) return;
  // Mehrere Anfragen auf einmal über eine Verbindung: Diese Antwort ist noch nicht an der Reihe. Endet die Verbindung vorher, meldet Node ihr das nicht,
  // und alles, was an „close“ hängt, bliebe belegt.
  const gone = () => {
    if (res.socket || res.destroyed) return;
    res.destroy();
    res.emit('close');
  };
  sock.setMaxListeners(0); // je wartender Antwort einer, mit ihr verschwindet er
  sock.once('close', gone);
  res.once('close', () => sock.off('close', gone));
}

// Persönliche Binärdaten: Der Browser darf sie behalten, fragt aber jedes Mal nach. Nach Abmelden oder Entzug der Rechte
// liefert der Zwischenspeicher damit nichts mehr aus. Aufrufen erst nach der Rechteprüfung.
// version: Kennung, wenn sich der Inhalt darunter nie ändert; das erspart das Rechnen über große Dateien.
function sendPrivate(req, res, data, headers, version = null) {
  const etag = version ? `"${version}"` : `"${crypto.createHash('sha256').update(data).digest('base64url').slice(0, 27)}"`;
  const base = { ETag: etag, 'Cache-Control': 'private, no-cache' };
  if (String(req.headers['if-none-match'] || '').includes(etag)) {
    res.writeHead(304, base);
    return res.end();
  }
  occupy(res, data.length);
  res.writeHead(200, { ...headers, ...base, 'Content-Length': data.length });
  return res.end(data);
}

function redirect(res, location) {
  res.writeHead(302, { Location: location, 'Cache-Control': 'no-store' });
  res.end();
}

// Live-Verbindungen können jederzeit weg sein. Ein Schreiben darauf darf nie mehr als diese eine Verbindung treffen:
// Ohne Abfangen wird daraus eine unbehandelte Ausnahme, und die beendet den Prozess für alle.
// Holt die Gegenseite nichts ab, sammelte sich sonst alles im Speicher. Erlaubt ist der größte einzelne Brocken (der Board-Stand
// beim Verbinden) und ein fester Vorrat; danach endet die Verbindung, und der Browser verbindet sich mit frischem Stand neu.
// Großes geht in Stücken hinaus, das nächste erst, wenn die Gegenseite abgenommen hat. So lassen sich dieselben Bytes für viele Verbindungen verwenden
// (Buffer statt Text), und eine Verbindung, die nichts mehr abnimmt, fällt nach STALLED_MS auf.
const MAX_BACKLOG = 16 * 1024 * 1024, PIECE = 64 * 1024;
const outboxes = new WeakMap(); // Antwort -> { most, parts, size, sent, moved, then }
const boxOf = (res) => outboxes.get(res) || outboxes.set(res, { most: 0, parts: [], size: 0, sent: 0, moved: Date.now(), then: [] }).get(res);

function pump(res, box) {
  while (box.parts.length) {
    if (res.destroyed || res.writableEnded) {
      box.parts = [];
      box.size = 0;
      break;
    }
    if (typeof box.parts[0] === 'function') {
      // Entsteht erst jetzt: So liegt von einer großen Nachricht nur im Speicher, was gerade hinausgeht
      const made = box.parts[0]();
      if (!made) box.parts.shift();
      else {
        box.parts.unshift(made);
        box.size += made.length;
        box.most = Math.max(box.most, made.length);
      }
      continue;
    }
    const part = box.parts[0], piece = part.length > PIECE ? part.subarray(0, PIECE) : part;
    if (piece === part) box.parts.shift();
    else box.parts[0] = part.subarray(PIECE);
    box.size -= piece.length;
    box.sent += piece.length;
    if (res.write(piece) === false && res.once) {
      res.once('drain', () => {
        box.moved = Date.now();
        box.waiting = false;
        try {
          pump(res, box);
        } catch {
          res.destroy();
        }
      });
      box.waiting = true;
      return;
    }
  }
  for (const f of box.then.splice(0)) f();
}

// data: Text, Buffer oder eine Liste, die zusammen eine Nachricht ergibt: Buffer und Funktionen, die bei jedem Aufruf den nächsten liefern, zuletzt null.
// done(): Alles bis hierher ist abgenommen oder die Verbindung zu Ende
function safeWrite(res, data, done = null) {
  if (res.writableEnded || res.destroyed) {
    done?.();
    return false;
  }
  try {
    const list = Array.isArray(data) ? data : null, box = boxOf(res);
    const size = list ? list.reduce((n, b) => n + (Buffer.isBuffer(b) ? b.length : 0), 0) : Buffer.byteLength(data);
    box.most = Math.max(box.most, size);
    const waiting = box.size + (res.writableLength || 0);
    if (waiting + size > box.most + MAX_BACKLOG || (box.waiting && Date.now() - box.moved > STALLED_MS)) {
      res.destroy();
      done?.();
      return false;
    }
    if (!box.waiting && !list && size <= PIECE && !done) return res.write(data);
    if (!box.waiting) box.moved = Date.now();
    if (list) box.parts.push(...list.filter((b) => typeof b === 'function' || b.length));
    else for (const b of [Buffer.isBuffer(data) ? data : Buffer.from(data)]) if (b.length) box.parts.push(b);
    box.size += size;
    if (done) {
      let once = false;
      const f = () => !once && (once = true) && done();
      box.then.push(f);
      res.once?.('close', f);
    }
    if (!box.waiting) pump(res, box);
    return true;
  } catch {
    if (Array.isArray(data)) res.destroy(); // mitten in einer Nachricht
    return false;
  }
}

/** JSON aus Stücken (siehe safeWrite) als ganze Antwort. done(bytes): abgenommen oder abgerissen, so viel ging hinaus */
function sendParts(res, parts, done = null) {
  res.writeHead(200, { 'Content-Type': MIME['.json'], 'Cache-Control': 'no-store' });
  safeWrite(res, parts, () => {
    if (!res.destroyed) res.end();
    done?.(boxOf(res).sent);
  });
}

/** Live-Verbindung beenden: Was noch aussteht, geht hinaus, aber nur, solange die Gegenseite abnimmt, und höchstens ms lang. gone(): Sie ist weg. */
function endLive(res, ms = STALLED_MS, gone = null) {
  if (res.poll || !res.once) {
    res.end();
    gone?.();
    return;
  }
  if (gone) {
    if (res.destroyed || res.writableFinished) gone();
    else res.once('close', gone);
  }
  if (res.destroyed) return;
  const box = boxOf(res);
  if (box.waiting) box.then.push(() => res.end());
  else res.end();
  const timer = setTimeout(() => res.destroy(), ms);
  timer.unref();
  res.once('close', () => clearTimeout(timer));
}

// Fehler, die nur eine einzelne Verbindung betreffen
const CONNECTION_ERRORS = new Set(['EPIPE', 'ECONNRESET', 'ECONNABORTED', 'ETIMEDOUT', 'ERR_STREAM_WRITE_AFTER_END', 'ERR_STREAM_DESTROYED', 'ERR_STREAM_ALREADY_FINISHED', 'ERR_HTTP_HEADERS_SENT']);
const isConnectionError = (e) => !!e && CONNECTION_ERRORS.has(e.code);

function serveFile(res, file, extraHeaders = {}, missing = null) {
  fs.stat(file, (err, st) => {
    if (err || !st.isFile()) {
      if (missing) return missing();
      res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
      return res.end('Nicht gefunden');
    }
    res.writeHead(200, {
      'Content-Type': MIME[path.extname(file)] || 'application/octet-stream',
      'Content-Length': st.size,
      'Cache-Control': 'no-cache',
      ...extraHeaders,
    });
    pipeFile(file, res);
  });
}

// Lesefehler (Datei inzwischen weg, keine Leserechte) treffen nur diese Antwort: Ohne Abfangen beendeten sie den Prozess
function pipeFile(file, res) {
  if (res.destroyed) return;
  // pipeline statt pipe: Bricht der Abruf ab, schließt es auch die Datei
  pipeline(fs.createReadStream(file), res, () => {});
}

// Die Symboldatei ist groß und ändert sich nie unter demselben Namen (die Version steht darin): einmal packen, dann aus dem Speicher
const packed = new Map();
function serveVersioned(req, res, file) {
  const send = (body, encoding) => {
    res.writeHead(200, { 'Content-Type': MIME['.json'], 'Content-Length': body.length, 'Cache-Control': 'public, max-age=31536000, immutable', Vary: 'Accept-Encoding', ...(encoding ? { 'Content-Encoding': encoding } : {}) });
    res.end(body);
  };
  if (!/\bgzip\b/.test(req.headers['accept-encoding'] || '')) return serveFile(res, file, { 'Cache-Control': 'public, max-age=31536000, immutable' });
  if (packed.has(file)) return send(packed.get(file), 'gzip');
  fs.readFile(file, (err, raw) => {
    if (err) {
      res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
      return res.end('Nicht gefunden');
    }
    zlib.gzip(raw, { level: 9 }, (e, gz) => {
      if (e) return send(raw);
      packed.set(file, gz);
      return send(gz, 'gzip');
    });
  });
  return undefined;
}

function serveStatic(res, root, urlPath, missing = null) {
  let rel;
  try {
    rel = path.normalize(decodeURIComponent(urlPath)).replace(/^([/\\])+/, '');
  } catch {
    throw new HttpError(400, 'Ungültiger Pfad');
  }
  // Ein Nullbyte ließe fs.stat werfen und erschiene als interner Fehler
  if (rel.includes('\0')) throw new HttpError(400, 'Ungültiger Pfad');
  const file = path.join(root, rel);
  if (!file.startsWith(root + path.sep)) throw new HttpError(403, 'Verboten');
  serveFile(res, file, {}, missing);
}

function parseCookies(req) {
  const out = {};
  for (const part of String(req.headers.cookie || '').split(';')) {
    const i = part.indexOf('=');
    if (i < 0) continue;
    const k = part.slice(0, i).trim();
    const v = part.slice(i + 1).trim();
    if (!k) continue;
    try {
      out[k] = decodeURIComponent(v);
    } catch {
      out[k] = v; // fremde Cookies mit ungültiger Kodierung nicht zum Fehler werden lassen
    }
  }
  return out;
}

/*
 * Reverse-Proxy (TRUST_PROXY):
 *   leer/0      – Kopfzeilen X-Forwarded-* werden ignoriert (Standard)
 *   1 / true    – genau ein Proxy direkt davor (z. B. Caddy, nginx, Traefik)
 *   2, 3 …      – so viele Proxys hintereinander
 *   Liste       – Adressen bzw. Netze der vertrauenswürdigen Proxys, z. B. „127.0.0.1, 172.16.0.0/12, ::1“
 * X-Forwarded-For wird von rechts gelesen: Jeder Proxy hängt die Adresse an, von der er die Anfrage bekam. Den linken
 * Teil kann der Aufrufer selbst setzen – er ist daher nie vertrauenswürdig.
 */
const net = require('net');

const normIp = (ip) => String(ip || '').trim().replace(/^::ffff:(\d+\.\d+\.\d+\.\d+)$/, '$1');

function parseTrust(v) {
  v = String(v || '').trim().toLowerCase();
  if (!v || v === '0' || v === 'false') return { hops: 0 };
  if (v === 'true') return { hops: 1 };
  if (/^\d+$/.test(v)) return { hops: Number(v) };
  const list = new net.BlockList();
  for (const part of v.split(/[\s,;]+/).filter(Boolean)) {
    const [addr, bits] = part.split('/');
    const type = net.isIPv6(addr) ? 'ipv6' : net.isIPv4(addr) ? 'ipv4' : null;
    const max = type === 'ipv6' ? 128 : 32;
    // Ungültige Einträge überspringen statt beim Start abzustürzen
    if (!type || (bits !== undefined && !(/^\d+$/.test(bits) && Number(bits) <= max))) {
      require('./log').child('http').warn('Ungültiger Eintrag in TRUST_PROXY wird ignoriert', { entry: part });
      continue;
    }
    if (bits !== undefined) list.addSubnet(addr, Number(bits), type);
    else list.addAddress(addr, type);
  }
  return { list };
}

let trust = parseTrust(process.env.TRUST_PROXY);
const trusted = (ip) => {
  if (!trust.list) return false;
  const a = normIp(ip);
  return net.isIP(a) ? trust.list.check(a, net.isIPv6(a) ? 'ipv6' : 'ipv4') : false;
};
// Kommt die Anfrage direkt von einem vertrauenswürdigen Proxy?
const fromProxy = (req) => (trust.list ? trusted(req.socket.remoteAddress) : trust.hops > 0);

function isHttps(req) {
  if (req.socket.encrypted) return true;
  return fromProxy(req) && String(req.headers['x-forwarded-proto'] || '').split(',').pop().trim() === 'https';
}

function clientIp(req) {
  const peer = normIp(req.socket.remoteAddress);
  if (!fromProxy(req)) return peer;
  const chain = String(req.headers['x-forwarded-for'] || '').split(',').map(normIp).filter(Boolean);
  if (!chain.length) return peer;
  if (trust.list) {
    // Von rechts alle vertrauenswürdigen Proxys überspringen; die erste fremde Adresse ist der Client
    for (let i = chain.length - 1; i >= 0; i--) if (!trusted(chain[i])) return chain[i];
    return chain[0];
  }
  // Feste Anzahl Proxys: der n-te Eintrag von rechts
  return chain[Math.max(0, chain.length - trust.hops)];
}

// Herkunft zum Zählen von Versuchen: Ein IPv6-Anschluss verfügt über ein ganzes /64-Netz und wechselte sonst einfach die Adresse
function limitIp(req, blocks = 4) {
  const ip = clientIp(req).split('%')[0].toLowerCase();
  if (!net.isIPv6(ip)) return ip;
  const [head, tail] = ip.split('::');
  const a = head ? head.split(':') : [], b = tail ? tail.split(':') : [];
  const width = (l) => l.reduce((n, x) => n + (x.includes('.') ? 2 : 1), 0); // eingebettete IPv4-Adresse: zwei Blöcke
  const all = tail === undefined ? a : [...a, ...Array(Math.max(0, 8 - width(a) - width(b))).fill('0'), ...b];
  return `${all.slice(0, blocks).map((x) => parseInt(x, 16).toString(16)).join(':')}::/${blocks * 16}`;
}

// Für Tests und die Administration
const trustInfo = () => (trust.list ? 'Liste' : String(trust.hops));
const setTrust = (v) => (trust = parseTrust(v));

// Host-Kopf der Anfrage, als Ganzes geprüft: ein Name oder [IPv6], dahinter höchstens ein Port. Der Absender wählt ihn frei, darum gilt nur, was hier
// herauskommt, nie der Kopf selbst. name behält die Klammern; null: unzulässig.
const HOST_RE = /^(?:\[([0-9a-f:.]+)\]|[a-z0-9_.-]+)(?::(\d{1,5}))?$/;
function requestHost(req) {
  const m = HOST_RE.exec(String(req.headers.host || '').toLowerCase());
  if (!m || (m[1] !== undefined && !net.isIPv6(m[1])) || Number(m[2] || 0) > 65535) return null;
  return { name: m[1] === undefined ? m[0].replace(/:\d+$/, '') : `[${m[1]}]`, port: m[2] || '' };
}

function requestOrigin(req) {
  const host = requestHost(req);
  if (!host) throw new HttpError(400, 'Ungültige Adresse');
  return `${isHttps(req) ? 'https' : 'http'}://${host.name}${host.port && ':' + host.port}`;
}

module.exports = { guarded, recheck, recheckLate, rightsChanged, safeWrite, isConnectionError, HttpError, MAX_BODY, readBody, readRaw, parseJson, weigh, WEIGHT, bodies, outgoing, busy, payer, releaseBody, occupy, PATIENCE, sendParts, watchReceiver, endLive, STALLED_MS, bodyDeadline, BODY_LIMITS: LIMITS, readJson, sendPrivate, json, failure, redirect, serveFile, pipeFile, serveStatic, serveVersioned, parseCookies, isHttps, clientIp, limitIp, requestHost, requestOrigin, trustInfo, setTrust, MIME };
