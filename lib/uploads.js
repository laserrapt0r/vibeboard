'use strict';
const log = require('./log').child('uploads');
// Prüfung hochgeladener Dateien (Bilder in Boards, Importe, Vorschaubilder): Dateityp + Virenscan
const crypto = require('crypto');
const settings = require('./settings');
const scanner = require('./virusscan');
const audit = require('./audit');

const verified = new Map(); // Hash der Data-URL -> geprüft und sauber
const MAX = 5000;

function remember(key) {
  verified.set(key, true);
  if (verified.size > MAX) verified.delete(verified.keys().next().value);
}

// Jedes Prüfergebnis wird protokolliert (ohne Dateiinhalt): Ergebnis, Art, Größe, Kurz-Hash, Dauer, Benutzer.
// Stufen: sauber = info, aus Zwischenspeicher = debug, ungeprüft angenommen bzw. abgelehnt = warn, Ausfall = error.
// Funde, abgelehnte Dateitypen und ungeprüft angenommene Dateien stehen zusätzlich im Sicherheitsprotokoll.
const sha = (buf) => crypto.createHash('sha256').update(buf).digest('hex');

function typeRejected(reason, { req = null, userId = null, kind = 'Datei' } = {}) {
  log.warn('Upload abgelehnt: Dateityp', { result: 'type_rejected', kind, userId, reason });
  audit.log(req, 'upload_blocked', { userId, details: { kind, reason } });
  return reason;
}

// Liefert null, wenn die Datei angenommen werden darf, sonst eine verständliche Begründung
// lenient: nur bei nachgewiesener Schadsoftware ablehnen (z. B. Import beim Start, wenn der Scanner noch hochfährt)
async function checkDataUrl(src, { req = null, userId = null, kind = 'Bild', lenient = false } = {}) {
  const key = crypto.createHash('sha256').update(String(src)).digest('hex');
  if (verified.has(key)) {
    log.debug('Virenscan: bereits geprüft', { result: 'cached', kind, userId, hash: key.slice(0, 16) });
    return null;
  }
  const decoded = scanner.decodeImageDataUrl(src);
  if (decoded.error) {
    return typeRejected(decoded.error, { req, userId, kind });
  }
  const r = await scan(decoded.buf, { req, userId, kind, lenient });
  if (r.verified) remember(key);
  return r.reason;
}

// Virenscan für beliebige Dateiinhalte (z. B. Tonspuren von Aufzeichnungen); null = darf angenommen werden
async function checkBuffer(buf, ctx = {}) {
  return (await scan(buf, { kind: 'Datei', ...ctx })).reason;
}

// verified: geprüft und sauber (bzw. Prüfung bewusst abgeschaltet) – darf gemerkt werden
// down: Fehler, an dem die Prüfung überhaupt scheiterte (nicht eingerichtet oder nicht erreichbar). Wer mehrere Dateien prüft, gibt ihn bei der nächsten
// wieder mit: Dann gilt dieselbe Einstellung, ohne noch einmal auf das Zeitlimit zu warten.
async function scan(buf, { req = null, userId = null, kind = 'Datei', lenient = false, down = null } = {}) {
  const sec = (await settings.get()).security;
  const base = { kind, bytes: buf.length, hash: sha(buf).slice(0, 16), userId };
  if (!scanner.configured()) {
    if (sec.requireVirusScan && !lenient) {
      log.warn('Upload abgelehnt: kein Virenscanner eingerichtet', { ...base, result: 'no_scanner' });
      return { reason: 'Uploads sind gesperrt, weil kein Virenscanner eingerichtet ist. Bitte wende dich an einen Administrator.', down: new Error('kein Virenscanner eingerichtet') };
    }
    log.warn('Upload ungeprüft angenommen: kein Virenscanner eingerichtet', { ...base, result: 'unscanned' });
    return { reason: null, verified: true };
  }
  let result;
  const started = Date.now();
  try {
    if (down) throw down;
    result = await scanner.scanBuffer(buf);
  } catch (e) {
    const ms = Date.now() - started;
    if (sec.virusScanFailOpen || lenient) {
      log.error('Virenscan fehlgeschlagen – Upload ungeprüft angenommen', { ...base, ms, result: 'error_accepted', err: e });
      audit.log(req, 'upload_unscanned', { userId, details: { kind, bytes: buf.length, hash: base.hash, error: e.message } });
      return { reason: null, verified: false, down: e }; // bewusst vom Admin erlaubt; nicht merken, damit später erneut geprüft wird
    }
    log.error('Virenscan fehlgeschlagen – Upload abgelehnt', { ...base, ms, result: 'error', err: e });
    return { reason: 'Der Virenscanner ist gerade nicht erreichbar. Bitte versuche es in einigen Minuten erneut.', down: e };
  }
  const ms = Date.now() - started;
  if (!result.clean) {
    log.warn('Upload abgelehnt: Schadsoftware gefunden', { ...base, ms, result: 'infected', virus: result.virus });
    audit.log(req, 'upload_blocked', { userId, details: { virus: result.virus, kind, bytes: buf.length, hash: base.hash } });
    return { reason: `Die Datei enthält Schadsoftware (${result.virus}) und wurde abgelehnt.` };
  }
  log[result.cached ? 'debug' : 'info']('Virenscan: sauber', { ...base, ms, result: result.cached ? 'cached' : 'clean' });
  return { reason: null, verified: true };
}

// Prüft alle Bilder in einer Liste von Elementen; liefert die abgelehnten mit Begründung
async function checkElements(elements, ctx) {
  const rejected = [];
  for (const el of elements) {
    if (!el || !['image', 'link'].includes(el.type) || typeof el.src !== 'string' || !el.src) continue;
    const reason = await checkDataUrl(el.src, ctx);
    if (reason) rejected.push({ id: el.id, reason });
  }
  return rejected;
}

// Prüft die von boards.uncheckedImages gefundenen Bilder und merkt Sauberes in verified. Liefert die abgelehnten Elemente mit Begründung.
// Nach vier Durchläufen ist Schluss: So lange ändert sonst jemand das Bild schneller, als es geprüft wird.
async function checkPending(todo, verified, ctx, round) {
  // Gleicher Inhalt wird nur einmal geprüft, das Ergebnis gilt für alle Elemente damit
  const unique = [...new Map(todo.map((el) => [el.src, el])).values()];
  const results = round < 4
    ? await checkElements(unique, ctx)
    : unique.map((el) => ({ id: el.id, reason: 'Der Virenscanner ist gerade nicht erreichbar. Bitte versuche es in einigen Minuten erneut.' }));
  const reasons = new Map(results.map((x) => [unique.find((el) => el.id === x.id).src, x.reason]));
  for (const el of unique) if (!reasons.has(el.src)) verified.add(el.src);
  return todo.filter((el) => reasons.has(el.src)).map((el) => ({ id: el.id, reason: reasons.get(el.src) }));
}

module.exports = { scan, typeRejected, checkDataUrl, checkBuffer, checkElements, checkPending };
