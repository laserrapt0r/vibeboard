'use strict';
/*
 * vibeboard – kollaboratives Online-Whiteboard
 * HTTP-Server: statische Dateien, REST-API, Echtzeit über Server-Sent Events (mit Long-Polling als Rückfall),
 * Datenhaltung in PostgreSQL, Benutzerkonten mit Sessions.
 */
const http = require('http');
const crypto = require('crypto');
const log = require('./lib/log');
const os = require('os');
const path = require('path');
const db = require('./lib/db');
const auth = require('./lib/auth');
const boards = require('./lib/boards');
const setup = require('./lib/setup');
const versions = require('./lib/version');
const createShutdown = require('./lib/shutdown');
const { Router } = require('./lib/router');
const { isConnectionError, HttpError, bodyDeadline, releaseBody, watchReceiver, BODY_LIMITS, json, failure, redirect, serveFile, pipeFile, serveStatic, serveVersioned, isHttps, requestHost } = require('./lib/http');
const pkg = require('./package.json');
const settings = require('./lib/settings');
const legalHold = require('./lib/legal-hold');
const embeds = require('./lib/embeds');
const recordings = require('./lib/recordings');
const EmbedHosts = require('./public/js/embed-hosts.js');
const i18n = require('./lib/i18n');
const smallPage = require('./lib/small-page');

const httpLog = log.child('http');
const SLOW_MS = 2000;
// Echtzeit-Verbindungen sind absichtlich langlebig und zählen nicht als langsam
const LONG_LIVED = /^\/api\/boards\/[^/]+\/(events|poll|ai\/(run|diagram))$/;

const PORT = Number(process.env.PORT) || 3000;
const HOST = process.env.HOST || '0.0.0.0';
const DATA_DIR = process.env.DATA_DIR || path.join(__dirname, 'data');
const PUBLIC_DIR = path.join(__dirname, 'public');

// Pflicht-Header für ändernde API-Aufrufe (CSRF-Schutz): Fremdseiten können ihn ohne CORS-Freigabe nicht setzen
const CSRF_HEADER = 'x-vibeboard';

const router = new Router();
require('./lib/routes/auth').register(router);
require('./lib/routes/sso').register(router);
const scim = require('./lib/routes/scim');
const apiV1 = require('./lib/routes/api-v1');
require('./lib/routes/boards').register(router);
require('./lib/routes/api-tokens').register(router);
require('./lib/routes/collab').register(router);
require('./lib/routes/workspaces').register(router);
require('./lib/routes/files').register(router);
require('./lib/routes/cloud').register(router);
require('./lib/routes/ai').register(router);
require('./lib/routes/admin').register(router);
require('./lib/routes/legal-holds').register(router);
require('./lib/routes/announcements').register(router);
require('./lib/routes/shape-packs').register(router);
require('./lib/routes/own-shapes').register(router);
require('./lib/routes/legal').register(router);

// Netzwerkadressen für den Teilen-Dialog – nur für die Administration: Sie beschreiben das interne Netz des Servers
router.route('GET', '/api/info', async (req, res) => {
  const u = await auth.requireUser(req);
  const addresses = u.role !== 'admin' ? [] : Object.values(os.networkInterfaces()).flat()
    .filter((a) => a && a.family === 'IPv4' && !a.internal).map((a) => a.address);
  json(res, 200, { name: 'vibeboard', version: pkg.version, addresses });
});

router.route('GET', '/healthz', async (req, res) => json(res, 200, { ok: true }));

const csp = (frames = "'none'") => [
  "default-src 'self'",
  "script-src 'self'",
  "style-src 'self' 'unsafe-inline'", // Inline-Stile für dynamische Positionen/Farben
  "img-src 'self' data: blob:",
  "font-src 'self'",
  "connect-src 'self'",
  "media-src 'self' blob:", // Wiedergabe von Aufzeichnungen
  "object-src 'none'",
  `frame-src ${frames}`,
  "frame-ancestors 'none'",
  "base-uri 'none'",
  "form-action 'self'",
].join('; ');
const CSP = csp();

// Kamera: nur auf der Seite eines Boards, und nur, wenn die Administration Kamerabilder in Rundgängen erlaubt. Für fremde Rahmen darin gilt sie nie
const policy = (camera = '()') => `camera=${camera}, microphone=(self), geolocation=(), payment=(), usb=(), interest-cohort=()`;

function securityHeaders(req, res) {
  res.setHeader('Content-Security-Policy', CSP);
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'DENY');
  res.setHeader('Referrer-Policy', 'same-origin');
  res.setHeader('Cross-Origin-Opener-Policy', 'same-origin');
  res.setHeader('Cross-Origin-Resource-Policy', 'same-origin');
  res.setHeader('Permissions-Policy', policy());
  if (isHttps(req)) res.setHeader('Strict-Transport-Security', 'max-age=31536000; includeSubDomains');
}

// Hostname der Anfrage ohne Port
const hostOf = (req) => requestHost(req)?.name || '';

// Eingebettetes Board: die einzige Seite, die andere in einen Rahmen setzen dürfen, und nur die Seiten auf der Liste der Administration.
// Sie lädt nur eigene Skripte und liest ihren Inhalt über /api/embed. Hier wird bewusst nie nach einer Sitzung gefragt.
const embedCsp = (sites) => [
  "default-src 'none'", "script-src 'self'", "style-src 'self' 'unsafe-inline'", "img-src 'self' data: blob:", "font-src 'self'", "connect-src 'self'",
  "base-uri 'none'", "form-action 'none'", `frame-ancestors ${sites.join(' ')}`,
].join('; ');
async function serveEmbed(res) {
  const sites = await embeds.ancestors();
  if (!sites.length) return false;
  res.removeHeader('X-Frame-Options'); // kennt keine Liste und widerspräche frame-ancestors
  res.setHeader('Content-Security-Policy', embedCsp(sites));
  res.setHeader('Referrer-Policy', 'no-referrer');
  res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=(), payment=(), usb=(), interest-cohort=()');
  serveFile(res, page('embed.html'), { 'Cache-Control': 'no-store', 'X-Robots-Tag': 'noindex' });
  return true;
}

// Display ohne Anmeldung: ebenfalls nur eigene Skripte, nie in einem Rahmen, und auch hier fragt niemand nach einer Sitzung
function serveDisplay(res) {
  res.setHeader('Content-Security-Policy', embedCsp(["'none'"]));
  res.setHeader('Referrer-Policy', 'no-referrer');
  res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=(), payment=(), usb=(), interest-cohort=()');
  return serveFile(res, page('display.html'), { 'Cache-Control': 'no-store', 'X-Robots-Tag': 'noindex' });
}

const page = (name) => path.join(PUBLIC_DIR, name);
const AUTH_PAGES = ['/login', '/register', '/forgot', '/reset', '/verify'];

async function handlePage(req, res, url) {
  const p = url.pathname;
  if (req.method !== 'GET' && req.method !== 'HEAD') throw new HttpError(405, 'Methode nicht erlaubt');
  if (p === '/embed' && (await serveEmbed(res))) return undefined;
  if (p === '/display') return serveDisplay(res);
  const user = await auth.currentUser(req);
  // idle: Nach dem Ende wegen Untätigkeit leitet die Anmeldeseite nicht von selbst zum Anmeldedienst weiter
  const toLogin = () => redirect(res, `/login?${req._idleEnded ? 'idle=1&' : ''}next=` + encodeURIComponent(p + url.search));
  const noStore = { 'Cache-Control': 'no-store' };
  // Vorgeschriebener zweiter Faktor fehlt: Bis er eingerichtet ist, führt jede Seite dorthin
  const setup = !!user && (await auth.owesMfa(user));
  if (setup && (p === '/' || p === '/index.html' || p === '/admin' || /^\/board\/[^/]+$/.test(p))) return redirect(res, '/login?setup=1&next=' + encodeURIComponent(p + url.search));

  // Impressum und Datenschutzerklärung müssen ohne Anmeldung erreichbar sein
  if (p === '/impressum' || p === '/datenschutz') return serveFile(res, page('legal.html'));
  if (AUTH_PAGES.includes(p)) {
    // „/#“: Sonst übernähme der Browser die Kennung einer Einladung hinter # auf die Startseite
    if (user && !(setup && p === '/login') && ['/login', '/register'].includes(p)) {
      const next = url.searchParams.get('next') || '';
      if (p === '/login' && url.searchParams.has('setup') && /^\/board\/[\w-]+$/.test(next)) return redirect(res, next); // eben in einem anderen Tab eingerichtet
      return redirect(res, p === '/register' ? '/#' : '/');
    }
    if (p === '/login' && req._idleEnded && !['idle', 'sso_error', 'loggedout'].some((k) => url.searchParams.has(k))) {
      url.searchParams.set('idle', '1');
      return redirect(res, p + url.search);
    }
    return serveFile(res, page('auth.html'), noStore);
  }
  // Gastlink: Seite zum Beitreten (ohne Anmeldung)
  // Auch für verstümmelte Links: Die Seite erklärt dann, dass der Link nicht gilt
  if (/^\/g\/[^/]+$/.test(p)) return serveFile(res, page('guest.html'), noStore);
  // Einladungslink eines Teams: Die Kennung steht hinter # und erreicht den Server erst mit der Anfrage der angemeldeten Person
  if (p === '/join') return serveFile(res, page('join.html'), noStore);
  // Vorlagenlink: ebenso
  if (p === '/use') return serveFile(res, page('use.html'), noStore);
  // Gäste sehen nur ihr Board
  if (user && user.role === 'guest' && !/^\/board\/[^/]+$/.test(p) && !p.includes('.')) {
    const link = await db.one('SELECT board_id FROM guest_links WHERE id = $1', [user.guest_link_id]);
    return redirect(res, link ? '/board/' + link.board_id : '/login');
  }
  if (p === '/' || p === '/index.html') return user ? serveFile(res, page('index.html'), noStore) : toLogin();
  if (/^\/board\/[^/]+$/.test(p)) {
    if (!user) return toLogin();
    // Eingebettete Inhalte: Nur die Board-Seite darf Rahmen laden, und nur von den Hosts der Erlaubnisliste
    const { collab } = await settings.get();
    const frames = EmbedHosts.sources(EmbedHosts.parseList(collab.embedHosts).hosts, hostOf(req));
    if (recordings.cameraOn(collab)) res.setHeader('Permissions-Policy', policy('(self)'));
    if (frames.length) res.setHeader('Content-Security-Policy', csp(frames.join(' ')));
    return serveFile(res, page('board.html'), noStore);
  }
  if (p === '/admin') {
    if (!user) return toLogin();
    if (!require('./lib/admin-rights').isAdminAccount(user)) return redirect(res, '/');
    return serveFile(res, page('admin.html'), noStore);
  }
  if (p === '/speaker.html') return serveFile(res, page('speaker.html')); // leeres Vortragsfenster, gefüllt vom Board
  if (p === '/offline.html') return serveFile(res, page('offline.html'));
  if (p.endsWith('.html')) return redirect(res, '/');
  // pdf.js (Vorschau von PDF-Anhängen) direkt aus dem npm-Paket
  if (p === '/vendor/pdfjs/pdf.min.mjs' || p === '/vendor/pdfjs/pdf.worker.min.mjs') {
    return serveFile(res, path.join(__dirname, 'node_modules', 'pdfjs-dist', 'build', path.basename(p)));
  }
  if (/^\/vendor\/symbols\/[a-z]+-[0-9a-f]{8}\.json$/.test(p)) return serveVersioned(req, res, path.join(PUBLIC_DIR, p));
  if (/^\/vendor\/icons\/tabler-outline-\d+\.\d+\.\d+\.json$/.test(p)) return serveVersioned(req, res, path.join(PUBLIC_DIR, p));
  // Service Worker der installierbaren App: muss vom Wurzelpfad kommen und immer frisch geprüft werden
  if (p === '/sw.js') return serveFile(res, page('sw.js'), { 'Cache-Control': 'no-cache', 'Service-Worker-Allowed': '/' });
  // Unbekannte Seiten bekommen eine erklärende Seite, fehlende Dateien weiter nur den Status
  return serveStatic(res, PUBLIC_DIR, p, p.includes('.') ? null : () => {
    res.writeHead(404, { 'Content-Type': 'text/html; charset=utf-8', ...noStore });
    pipeFile(page('notfound.html'), res);
  });
}

// Request-ID: von einem vorgeschalteten Proxy übernehmen (wenn gültig) oder neu erzeugen
function requestId(req) {
  const given = req.headers['x-request-id'];
  return typeof given === 'string' && /^[\w.-]{8,64}$/.test(given) ? given : crypto.randomBytes(8).toString('hex');
}

// Kerberos-Tickets aus Active Directory können mit vielen Gruppen deutlich größer als die üblichen 16 KB werden
const server = http.createServer({ maxHeaderSize: 64 * 1024 }, (req, res) => {
  const reqId = requestId(req);
  res.setHeader('X-Request-Id', reqId);
  // Sprache der Antwort folgt dem Browser (ohne unterstützte Sprache: Englisch)
  i18n.run(i18n.negotiate(req.headers['accept-language']), () => log.withContext({ reqId }, () => shutdown.guard(req, res, () => handle(req, res, reqId), () => {
    const error = i18n.tr('Der Server startet gerade neu. Bitte versuche es gleich noch einmal.');
    // Programme erwarten auch jetzt das zugesagte Format ihrer Schnittstelle
    if (/^\/api\/v1(?:[/?]|$)/.test(req.url)) apiV1.sendError(req, res, new HttpError(503, error, 'restarting'));
    else if (/^\/scim\/v2(?:[/?]|$)/.test(req.url)) scim.sendBusy(res);
    else if (smallPage.wanted(req)) smallPage.sendError(res, 503, error, { 'Retry-After': '5' });
    else json(res, 503, { error, code: 'restarting' });
  })));
});

async function handle(req, res, reqId) {
  const started = process.hrtime.bigint();
  let pathname = '';
  // Zugriffsprotokoll: nur Methode, Pfad (ohne Query – dort können Tokens stehen), Status und Dauer; keine IP-Adressen
  res.on('close', () => {
    const ms = Math.round(Number(process.hrtime.bigint() - started) / 1e6);
    const fields = { method: req.method, path: pathname, status: res.statusCode, ms };
    if (!res.writableFinished && !LONG_LIVED.test(pathname)) httpLog.debug('Verbindung vorzeitig geschlossen', fields);
    else if (ms > SLOW_MS && !LONG_LIVED.test(pathname)) httpLog.warn('Langsame Anfrage', fields);
    else httpLog.debug('Anfrage', fields);
  });
  securityHeaders(req, res);
  bodyDeadline(req, res);
  watchReceiver(res);
  req._res = res; // für die Kopfzeile zur Leerlaufgrenze (lib/auth.js)
  try {
    const url = new URL(req.url, 'http://localhost');
    // Kennungen im Pfad, die allein schon Zugang geben (Gastlink, Einladung, Export einer Aufbewahrung) – im Protokoll maskieren
    pathname = url.pathname.replace(/^(\/g\/|\/api\/guest\/|\/api\/invites\/|\/api\/admin\/hold-export\/)(?!(join|info)$)[^/]+/, '$1***');
    // SCIM kommt vom Identitätsanbieter und hat ein eigenes Token
    if (url.pathname.startsWith('/scim/v2')) return await scim.handle(req, res, url);
    // Öffentliche API: eigener Router, Anmeldung nur mit Zugriffstoken. Cookies liest sie nicht, darum braucht sie keinen CSRF-Header:
    // Eine fremde Seite kann den Browser zwar anfragen lassen, aber kein Token mitschicken.
    if (url.pathname === '/api/v1' || url.pathname.startsWith('/api/v1/')) return await apiV1.handle(req, res, url);
    if (url.pathname.startsWith('/api/') || url.pathname === '/healthz') {
      // Die Antwort des SAML-Dienstes ist ein Formular einer fremden Seite und durch ihre Signatur geschützt
      if (req.method !== 'GET' && req.method !== 'HEAD' && req.headers[CSRF_HEADER] !== '1' && url.pathname !== '/api/auth/saml/acs') {
        throw new HttpError(403, 'Anfrage abgelehnt (CSRF-Schutz).');
      }
      const m = router.match(req.method, url.pathname);
      if (!m) throw new HttpError(404, 'Nicht gefunden');
      if (m.methodNotAllowed) throw new HttpError(405, 'Methode nicht erlaubt');
      if (m.badRequest) throw new HttpError(400, 'Ungültige Adresse');
      return await m.handler(req, res, { params: m.params, url });
    }
    return await handlePage(req, res, url);
  } catch (err) {
    // Zwei Änderungen haben sich gegenseitig blockiert, die Datenbank hat eine zurückgerollt: Ein neuer Versuch gelingt
    const e = db.isConflict(err) ? new HttpError(409, 'Jemand hat gerade dasselbe geändert. Bitte versuche es noch einmal.', 'conflict') : db.isBadValue(err) ? new HttpError(400, 'Ungültige Angabe.') : legalHold.explain(err);
    // Kein Fehler der Installation, aber eine Stelle, die Werte früher prüfen sollte. Ohne Meldung der Datenbank: Sie nennt den Wert.
    if (db.isBadValue(err)) httpLog.warn('Die Datenbank nahm einen Wert nicht an', { method: req.method, path: pathname, code: err.code });
    // Erwartete Fehler (4xx) nur auf Stufe debug; unerwartete mit Stacktrace als error
    if (e.status && e.status < 500) httpLog.debug('Anfrage abgelehnt', { method: req.method, path: pathname, status: e.status, reason: e.message });
    else httpLog.error('Unerwarteter Fehler bei der Anfrage', { method: req.method, path: pathname, err: e });
    if (!res.headersSent && smallPage.wanted(req)) return smallPage.sendError(res, e.status || 500, failure(e, reqId).error);
    // Die Request-ID hilft, eine Fehlermeldung im Protokoll wiederzufinden
    if (!res.headersSent) json(res, e.status || 500, failure(e, reqId), { ...([408, 413].includes(e.status) ? { Connection: 'close' } : {}), ...(e.status === 429 && e.retryAfter ? { 'Retry-After': String(e.retryAfter) } : {}) });
    else res.end();
  } finally {
    releaseBody(req); // Erst jetzt arbeitet niemand mehr mit dem Inhalt
  }
}

// Schutz gegen langsame Verbindungen (Slowloris): Kopfzeilen und Anfragekörper müssen zügig ankommen.
// Lange Antworten (Echtzeit-Stream, Long-Polling) sind davon nicht betroffen. Für den Körper gilt je Anfrage bodyDeadline in lib/http.js (60 Sekunden, bei
// Dateien ein Mindesttempo); requestTimeout ist nur die äußerste Grenze.
server.headersTimeout = 20000;
server.requestTimeout = BODY_LIMITS.requestMs;
server.keepAliveTimeout = 65000;
server.maxHeadersCount = 100;

async function start() {
  log.info('Starte vibeboard', { version: pkg.version, node: process.version, logLevel: log.getLevel(), logFormat: log.format });
  await db.waitForDb();
  await versions.upgrade(); // Downgrade-Schutz, Sicherung, Migrationen, Versionshistorie
  // In der Administration gewählte Protokollstufe übernehmen
  const saved = (await settings.get()).logging.level;
  if (saved) {
    log.setLevel(saved);
    log.info('Protokollstufe aus der Administration übernommen', { level: log.getLevel() });
  }
  await setup.seedAdmin();
  await setup.importLegacy(DATA_DIR);
  // Vor den ersten Anfragen, aber nie ein Grund, nicht zu starten
  await require('./lib/credentials').protect().catch((err) => log.error('Zugangsdaten konnten nicht verschlüsselt werden, der nächste Start versucht es wieder', { err }));
  await require('./lib/folder-copy').tidy().catch((err) => log.error('Abgebrochene Kopien von Ordnern konnten nicht aufgeräumt werden', { err }));
  await require('./lib/auth').measurePace().catch((err) => log.warn('Rechenzeit für Kennwörter nicht gemessen', { err }));
  setup.scheduleCleanup();
  server.listen(PORT, HOST, () => {
    log.info(`vibeboard ${pkg.version} läuft auf http://localhost:${PORT}`, { host: HOST, port: PORT });
  });
}

const shutdown = createShutdown({
  server, log,
  closeRooms: () => [...boards.rooms.keys()].forEach(boards.closeRoom),
  save: boards.flushAll,
  pending: require('./lib/copy-jobs').running,
  open: boards.unsavedBoards,
  finish: async () => {
    await require('./lib/activity').stop();
    require('./lib/saml').stop();
    await require('./lib/outbox').settle(4000);
    await db.pool.end();
  },
  exit: (code) => process.exit(code),
});
process.on('unhandledRejection', (e) => log.error('Unbehandelte Promise-Ablehnung', { err: e instanceof Error ? e : new Error(String(e)) }));
// Abgerissene Verbindungen sind Alltag und treffen nur diese eine Verbindung: Der Server läuft für alle anderen weiter.
// Alles andere lässt einen unklaren Zustand zurück: Dann erst speichern, was im Speicher liegt, und danach beenden.
process.on('uncaughtException', (e) => {
  if (isConnectionError(e)) return log.warn('Verbindungsfehler abgefangen', { code: e.code });
  log.fatal('Unbehandelte Ausnahme – es wird gespeichert, dann beendet', e);
  shutdown.stop(1);
});
process.on('SIGINT', () => shutdown.stop());
process.on('SIGTERM', () => shutdown.stop());

start().catch((e) => {
  log.fatal('Start fehlgeschlagen', e);
  process.exit(1);
});
