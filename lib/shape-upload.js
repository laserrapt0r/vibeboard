'use strict';
// Portion hochgeladener SVG-Dateien prüfen, gemeinsam für die Formenpakete der Administration und die eigenen von Personen und Teams.
// Gespeichert wird nur die bereinigte Baumstruktur aus lib/svg-clean.js, nie die Datei selbst.
// Zwei Schritte: clean() lässt die Dateien auf Schadsoftware prüfen und bereinigt sie in einem eigenen Thread, store() legt das Ergebnis in der Transaktion der Route ab. So hält
// eine aufwendige Datei weder den Server noch eine Sperre auf.
const path = require('path');
const { Worker } = require('worker_threads');
const log = require('./log').child('shape-upload');
const i18n = require('./i18n');
const uploads = require('./uploads');
const { MAX_INPUT } = require('./svg-clean');
const { plainText } = require('./plain-text');

const MAX_BATCH = 100; // Dateien je Aufruf
const LIMITS = {
  running: 2, waiting: 20, // gleichzeitige und wartende Aufrufe des ganzen Servers
  fileMs: 2000, totalMs: 20000, startMs: 15000, // Rechenzeit je Datei und je Aufruf, Start des Threads
  memory: { maxOldGenerationSizeMb: 128, maxYoungGenerationSizeMb: 32 },
};
const TOO_MUCH = 'Zeichnung zu umfangreich';
const IS_SVG = /<(?:[\w.-]{1,40}:)?svg[\s/>]/i;

const busy = (message) => Object.assign(new Error(message), { status: 429, retryAfter: 10 });

let running = 0;
const waiting = [], people = new Set();
async function slot() {
  if (running < LIMITS.running) running++;
  else {
    if (waiting.length >= LIMITS.waiting) throw busy('Gerade werden schon viele Dateien geprüft. Bitte versuche es gleich noch einmal.');
    await new Promise((go) => waiting.push(go)); // Der Platz geht beim Freigeben direkt über
  }
}
function release() {
  const next = waiting.shift();
  if (next) next();
  else running--;
}

// Ein Thread, der Dateien nacheinander annimmt. ask() antwortet immer, auch wenn er zu lange braucht oder abbricht: dann mit null.
function startWorker() {
  const w = new Worker(path.join(__dirname, 'svg-worker.js'), { resourceLimits: LIMITS.memory });
  let settle = null, dead = false;
  const end = (v) => {
    const s = settle;
    settle = null;
    s?.(v);
  };
  const stop = () => {
    dead = true;
    end(null);
    return w.terminate();
  };
  w.on('message', end);
  w.on('error', (err) => {
    log.warn('Prüfung einer SVG-Datei abgebrochen', { code: err.code });
    stop();
  });
  w.on('exit', stop);
  const wait = (ms) => new Promise((resolve) => {
    if (dead) return resolve(null);
    const timer = setTimeout(stop, ms);
    settle = (v) => {
      clearTimeout(timer);
      resolve(v);
    };
    return undefined;
  });
  const ready = wait(LIMITS.startMs);
  return {
    stop, ready, dead: () => dead,
    ask: (msg, ms) => {
      const answer = wait(ms);
      if (!dead) w.postMessage(msg);
      return answer;
    },
  };
}

// Virenscan der Originale, eine Datei nach der anderen: Mehr als LIMITS.running Prüfungen laufen so nie zugleich. Setzt bei Abgelehntem reason.
// Ist der Scanner nicht erreichbar und die Annahme ohne Prüfung nicht erlaubt, endet der ganze Aufruf.
async function scanAll(files, ctx) {
  let down = null;
  for (const f of files) {
    if (f.reason) continue;
    const r = await uploads.scan(Buffer.from(f.svg, 'utf8'), { ...ctx, down });
    down = r.down || null;
    if (r.reason && down) throw Object.assign(new Error(r.reason), { status: 422 });
    if (r.reason) f.reason = i18n.tr(r.reason);
  }
}

/**
 * list: [{ name, svg }]; prefix(i): Vorsilbe der Kennungen je Datei. userId: Je Person läuft nur ein Aufruf zugleich. req, kind: für die Protokolle.
 * Liefert je Datei { name, item, drawing, size } oder { name, reason }.
 */
async function clean(list, { req = null, userId, prefix, kind = 'SVG-Datei' }) {
  const who = String(userId);
  if (people.has(who)) throw busy('Es läuft schon ein Hochladen. Bitte warte, bis es fertig ist.');
  people.add(who);
  try {
    await slot();
  } catch (e) {
    people.delete(who);
    throw e;
  }
  let worker = null, left = LIMITS.totalMs;
  const out = [];
  try {
    const files = list.map((item) => {
      const name = plainText(String(item?.name ?? ''), 80) || 'Symbol', svg = typeof item?.svg === 'string' ? item.svg : '';
      const reason = !svg.trim() ? 'leer' : svg.length > MAX_INPUT ? 'zu groß' : IS_SVG.test(svg) ? null : uploads.typeRejected('keine gültige SVG-Datei', { req, userId, kind });
      return { item, name, svg, reason };
    });
    await scanAll(files, { req, userId, kind });
    for (const [i, { item, name, svg, reason }] of files.entries()) {
      if (reason) {
        out.push({ name, reason });
        continue;
      }
      if (left <= 0) {
        out.push({ name, reason: TOO_MUCH });
        continue;
      }
      if (!worker || worker.dead()) {
        worker = startWorker();
        if (!(await worker.ready)) throw new Error('Der Thread zum Prüfen von SVG-Dateien startet nicht');
      }
      const from = Date.now();
      const r = await worker.ask({ svg, prefix: prefix(i) }, Math.min(LIMITS.fileMs, left));
      left -= Date.now() - from;
      if (r?.failed) throw new Error(r.failed);
      if (r?.drawing) out.push({ name, item, drawing: r.drawing, size: r.size });
      else out.push({ name, reason: r?.reason || TOO_MUCH });
    }
  } finally {
    worker?.stop();
    people.delete(who);
    release();
  }
  return out;
}

/**
 * Geprüfte Dateien ablegen. stat: { last, count, bytes } des Pakets. each(drawing, name, n, size, item) schreibt eine Zeichnung.
 * room: was die Person insgesamt noch ablegen darf ({ icons, bytes }), ohne Angabe unbegrenzt.
 * Liefert { added, rejected }: Was die Prüfung nicht besteht, kommt mit Grund zurück, der Rest gilt.
 */
async function store(cleaned, stat, { maxIcons, maxBytes, room = { icons: Infinity, bytes: Infinity } }, each) {
  const added = [], rejected = [];
  let next = stat.last + 1, { count, bytes } = stat, { icons: icon, bytes: free } = room;
  for (const { name, reason, item, drawing, size } of cleaned) {
    const no = reason || (count >= maxIcons || bytes + size > maxBytes ? 'Das Paket ist voll.' : icon < 1 || size > free ? 'Deine Grenze für eigene Formen ist erreicht.' : null);
    if (no) {
      rejected.push({ name, reason: no });
      continue;
    }
    await each(drawing, name, next, size, item);
    added.push({ n: next, name });
    next += 1;
    count += 1;
    bytes += size;
    icon -= 1;
    free -= size;
  }
  return { added, rejected };
}

module.exports = { MAX_BATCH, LIMITS, clean, store };
