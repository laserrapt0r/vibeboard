'use strict';
const log = require('./log').child('uploads');
// Prüfung hochgeladener Dateien (Bilder in Boards, Importe, Vorschaubilder): Dateityp + Virenscan
const crypto = require('crypto');
const settings = require('./settings');
const scanner = require('./virusscan');
const audit = require('./audit');
const { recheckLate } = require('./http');

const verified = new Map(); // Hash der Data-URL -> geprüft und sauber
const MAX = 5000;

function remember(key) {
  verified.set(key, true);
  if (verified.size > MAX) verified.delete(verified.keys().next().value);
}

// Ein Virenscan dauert: Die Rechte der Anfrage gelten danach von neuem (recheckLate in lib/http.js).

// Jedes Prüfergebnis wird protokolliert (ohne Dateiinhalt): Ergebnis, Art, Größe, Kurz-Hash, Dauer, Benutzer.
// Stufen: sauber = info, aus Zwischenspeicher = debug, ungeprüft angenommen bzw. abgelehnt = warn, Ausfall = error.
// Funde, abgelehnte Dateitypen und ungeprüft angenommene Dateien stehen zusätzlich im Sicherheitsprotokoll.
const sha = (buf) => crypto.createHash('sha256').update(buf).digest('hex');

// count: Dateien desselben Aufrufs, für die ein Eintrag genügt
function typeRejected(reason, { req = null, userId = null, kind = 'Datei', count } = {}) {
  const many = count > 1 ? { count } : {};
  log.warn('Upload abgelehnt: Dateityp', { result: 'type_rejected', kind, userId, reason, ...many });
  audit.log(req, 'upload_blocked', { userId, details: { kind, reason, ...many } });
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
  await recheckLate(req);
  if (r.verified) remember(key);
  return r.reason;
}

// Virenscan für beliebige Dateiinhalte (z. B. Tonspuren von Aufzeichnungen); null = darf angenommen werden
async function checkBuffer(buf, ctx = {}) {
  const { reason } = await scan(buf, { kind: 'Datei', ...ctx });
  await recheckLate(ctx.req);
  return reason;
}

// verified: geprüft und sauber (bzw. Prüfung bewusst abgeschaltet) – darf gemerkt werden
// down: Der Scanner fehlt oder ist nicht erreichbar, es gilt nur die Einstellung dafür
async function scan(buf, { req = null, userId = null, kind = 'Datei', lenient = false } = {}) {
  const sec = (await settings.get()).security;
  const base = { kind, bytes: buf.length, hash: sha(buf).slice(0, 16), userId };
  if (!scanner.configured()) {
    if (sec.requireVirusScan && !lenient) {
      log.warn('Upload abgelehnt: kein Virenscanner eingerichtet', { ...base, result: 'no_scanner' });
      return { reason: 'Uploads sind gesperrt, weil kein Virenscanner eingerichtet ist. Bitte wende dich an einen Administrator.', down: true };
    }
    log.warn('Upload ungeprüft angenommen: kein Virenscanner eingerichtet', { ...base, result: 'unscanned' });
    return { reason: null, verified: true, down: true };
  }
  let result;
  const started = Date.now();
  try {
    result = await scanner.scanBuffer(buf);
  } catch (e) {
    const ms = Date.now() - started;
    if (sec.virusScanFailOpen || lenient) {
      log.error('Virenscan fehlgeschlagen – Upload ungeprüft angenommen', { ...base, ms, result: 'error_accepted', err: e });
      audit.log(req, 'upload_unscanned', { userId, details: { kind, bytes: buf.length, hash: base.hash, error: e.message } });
      return { reason: null, verified: false, down: true }; // bewusst vom Admin erlaubt; nicht merken, damit später erneut geprüft wird
    }
    log.error('Virenscan fehlgeschlagen – Upload abgelehnt', { ...base, ms, result: 'error', err: e });
    return { reason: 'Der Virenscanner ist gerade nicht erreichbar. Bitte versuche es in einigen Minuten erneut.', down: true };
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

// Viele Dateien eines Aufrufs, eine nach der anderen. Fehlt der Scanner, gilt die Antwort zur ersten Datei für alle übrigen: ohne noch einmal auf das
// Zeitlimit zu warten und mit einem Eintrag für den Rest. Liefert je Datei den Grund der Ablehnung oder null. failed: Es wurde gar nichts geprüft.
async function scanMany(bufs, ctx, signal = null) {
  const reasons = [];
  for (const [i, buf] of bufs.entries()) {
    if (signal?.aborted) return { reasons, failed: 'Die Verbindung wurde getrennt.' };
    const r = await scan(buf, ctx);
    await recheckLate(ctx?.req);
    if (r.down && r.reason) return { reasons, failed: r.reason };
    reasons.push(r.reason);
    const rest = bufs.slice(i + 1);
    if (!r.down || !rest.length) continue;
    const { req = null, userId = null, kind = 'Datei' } = ctx, sum = { count: rest.length, bytes: rest.reduce((n, b) => n + b.length, 0) };
    log.warn('Weitere Dateien desselben Aufrufs ungeprüft angenommen', { kind, userId, ...sum, result: scanner.configured() ? 'error_accepted' : 'unscanned' });
    if (scanner.configured()) audit.log(req, 'upload_unscanned', { userId, details: { kind, ...sum } });
    return { reasons: [...reasons, ...rest.map(() => null)], failed: null };
  }
  return { reasons, failed: null };
}

// Prüft alle Bilder in einer Liste von Elementen; liefert die abgelehnten mit Begründung. Ein Aufruf kann sehr viele Bilder enthalten: Falsche Dateitypen
// ergeben zusammen einen Eintrag, Funde stehen bis MAX_FOUND einzeln da, der Rest gezählt. Antwortet der Scanner nicht, gilt das für alle übrigen.
const MAX_FOUND = 20, PAUSE_MS = 20;
const hasPicture = (el) => !!el && ['image', 'link'].includes(el.type) && typeof el.src === 'string' && !!el.src;
async function checkElements(elements, ctx) {
  const reasons = await badPictures(elements, ctx);
  return elements.filter((el) => hasPicture(el) && reasons.has(el.src)).map((el) => ({ id: el.id, reason: reasons.get(el.src) }));
}

// Elemente mit angenommenem Bild oder ohne eines (kept) und die abgelehnten mit Begründung. Die Kennung entscheidet hier nicht: Sie kann in einem Import
// fehlen oder doppelt vorkommen.
async function sortOut(elements, ctx) {
  const reasons = await badPictures(elements, ctx), bad = (el) => hasPicture(el) && reasons.has(el.src);
  return { kept: elements.filter((el) => !bad(el)), rejected: elements.filter(bad).map((el) => ({ id: el.id, reason: reasons.get(el.src) })) };
}

// Bildinhalt -> Grund der Ablehnung. Was nicht darin steht, ist angenommen.
async function badPictures(elements, ctx) {
  const { req = null, userId = null, kind = 'Bild', lenient = false } = ctx || {};
  const bad = new Map(), seen = new Set();
  let types = 0, firstType = null, found = 0, more = 0, moreBytes = 0, down = null, since = Date.now();
  const one = async (src) => {
    const key = sha(src);
    if (verified.has(key)) return null;
    const { error, buf } = scanner.decodeImageDataUrl(src);
    if (error) {
      types++;
      firstType ||= error;
      return error;
    }
    if (down || found >= MAX_FOUND) {
      more++;
      moreBytes += buf.length;
      return down ? down.reason : 'Es wurden zu viele Dateien mit Schadsoftware gefunden. Der Rest wurde nicht mehr geprüft.';
    }
    const r = await scan(buf, { req, userId, kind, lenient });
    await recheckLate(req);
    if (r.down) down = r;
    else if (r.reason) found++;
    if (r.verified) remember(key);
    return r.reason;
  };
  try {
    for (const el of elements) {
      if (!hasPicture(el) || seen.has(el.src)) continue;
      if (Date.now() - since > PAUSE_MS) {
        await new Promise(setImmediate); // andere Anfragen kommen dazwischen
        since = Date.now();
      }
      seen.add(el.src);
      const reason = await one(el.src);
      if (reason) bad.set(el.src, reason);
    }
  } finally {
    if (types) typeRejected(firstType, { req, userId, kind, count: types });
    if (more) {
      const accepted = !!down && !down.reason, sum = { kind, count: more, bytes: moreBytes };
      log.warn(accepted ? 'Weitere Bilder desselben Aufrufs ungeprüft angenommen' : 'Weitere Bilder desselben Aufrufs ungeprüft abgelehnt', { userId, ...sum, result: !scanner.configured() ? (accepted ? 'unscanned' : 'no_scanner') : accepted ? 'error_accepted' : down ? 'error' : 'infected' });
      if (scanner.configured() && (accepted || !down)) audit.log(req, accepted ? 'upload_unscanned' : 'upload_blocked', { userId, details: sum });
    }
  }
  return bad;
}

// Prüft die von boards.uncheckedImages gefundenen Bilder und merkt Sauberes in verified. Liefert die abgelehnten Elemente mit Begründung.
// Zugeordnet wird nach dem Inhalt: Ein Paket kann zu derselben Kennung mehrere Bilder tragen. verified enthält danach nur, was angenommen ist.
// Nach vier Durchläufen ist Schluss: So lange ändert sonst jemand das Bild schneller, als es geprüft wird.
async function checkPending(todo, verified, ctx, round) {
  const reasons = round < 4
    ? await badPictures(todo, ctx)
    : new Map(todo.map((el) => [el.src, 'Der Virenscanner ist gerade nicht erreichbar. Bitte versuche es in einigen Minuten erneut.']));
  for (const el of todo) if (!reasons.has(el.src)) verified.add(el.src);
  return todo.filter((el) => reasons.has(el.src)).map((el) => ({ id: el.id, reason: reasons.get(el.src) }));
}

module.exports = { MAX_FOUND, scanMany, typeRejected, checkDataUrl, checkBuffer, checkElements, sortOut, checkPending };
