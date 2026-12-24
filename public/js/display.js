// Display ohne Anmeldung: zeigt einen kurzlebigen Code und nach der Kopplung genau das Board, an dem ihn jemand eingegeben hat, nur zum Ansehen.
// Den Server fragt die Seite mit einem eigenen Geheimnis, das nirgends zu sehen ist. Der Code allein öffnet nichts.
import { T } from './i18n.js';
import { showBoard, clearBoard, onDisplay, say } from './board-viewer.js';

const WAIT_MS = 3000; // so oft fragt ein wartendes Gerät, ob jemand den Code eingegeben hat
const SHOW_MS = 5000; // so schnell verschwindet ein getrenntes Board und erscheint eine Änderung
const OFFLINE_MS = 60000; // ohne Antwort des Servers bleibt nichts stehen: Die Kopplung könnte längst getrennt sein
const RETRY_MS = 10000, RETRY_MAX = 5 * 60000; // Abstand nach „zu viele Anfragen“ oder ohne Verbindung, verdoppelt sich bis zur Grenze
const IDLE_MS = 60 * 60000; // danach erneuert ein vergessenes Gerät seinen Code nicht mehr von selbst
const KEY = 'vibeboard.display';
const $ = (id) => document.getElementById(id);
const wait = (ms) => new Promise((done) => setTimeout(done, ms));

let device = null, etag = '', shown = false, seen = 0, codeEnds = 0, asked = Date.now(), timer = null, run = 0, failures = 0;
// Etwas Zufall, damit viele Geräte nach einem Ausfall nicht alle zugleich fragen
const pause = () => Math.min(RETRY_MAX, RETRY_MS * 2 ** Math.min(10, failures++)) * (0.8 + Math.random() * 0.4);

// Das Geheimnis gilt für diesen Tab: Neu laden behält die Kopplung, ein neuer Tab beginnt von vorn
const remember = (v) => {
  device = v;
  try {
    if (v) sessionStorage.setItem(KEY, v);
    else sessionStorage.removeItem(KEY);
  } catch {
    // Speicher gesperrt: Dann gilt die Kopplung bis zum Neuladen
  }
};
try {
  device = sessionStorage.getItem(KEY);
} catch {
  device = null;
}

const call = async (method, path, headers = {}) => {
  const controller = new AbortController(), limit = setTimeout(() => controller.abort(), 20000);
  try {
    // Ohne Cookies: Wer in diesem Browser angemeldet ist, ändert nichts daran, was das Display zeigt
    const res = await fetch(path, { method, credentials: 'omit', cache: 'no-store', referrerPolicy: 'no-referrer', signal: controller.signal, headers: { 'X-Vibeboard': '1', ...headers } });
    return { status: res.status, etag: res.headers.get('etag') || '', body: res.status === 304 ? null : await res.json().catch(() => ({})) };
  } finally {
    clearTimeout(limit);
  }
};

/* ---------------- Anzeigen ---------------- */

function panel({ text = '', code = '', hint = '', button = '' }) {
  $('display-pair').classList.remove('hidden');
  document.body.classList.remove('showing');
  $('display-text').textContent = text;
  $('display-code').textContent = code;
  $('display-hint').textContent = hint;
  $('display-new').hidden = !button;
  $('display-new').textContent = button;
}
function hideBoard() {
  shown = false;
  etag = '';
  clearBoard();
  say('');
  document.title = T('Display – vibeboard');
  document.documentElement.style.removeProperty('--board');
}

// Der Bildschirm soll während der Anzeige nicht ausgehen. Kann oder will der Browser das nicht, geht es ohne.
let lock = null;
async function stayAwake(on) {
  try {
    if (on && !lock && !document.hidden) {
      lock = await navigator.wakeLock?.request('screen');
      lock?.addEventListener('release', () => (lock = null));
    } else if (!on && lock) await lock.release();
  } catch {
    lock = null;
  }
}

/* ---------------- Ablauf ---------------- */

const NEW = T('Neuen Code anzeigen');
const lost = T('Die Verbindung zum Server ist unterbrochen. Das Display versucht es weiter.');
const server = T('Der Server ist gerade nicht erreichbar.');

async function newCode(note = '') {
  clearTimeout(timer);
  const mine = ++run;
  remember(null);
  try {
    const r = await call('POST', '/api/display/code');
    if (mine !== run) return;
    if (r.status !== 201) {
      // Abgeschaltet: Das ändert sich nicht von selbst. Alles andere versucht das Gerät allein weiter.
      if (r.status !== 403) again(r.body.error);
      else panel({ text: r.body.error || server, button: T('Noch einmal versuchen') });
      return;
    }
    failures = 0;
    remember(r.body.device);
    codeEnds = Date.now() + r.body.seconds * 1000;
    panel({ text: note || T('Öffne das Board auf deinem eigenen Gerät und gib dort unter „Teilen“ → „Auf einem Display zeigen“ diesen Code ein:'), code: r.body.code,
      hint: T('Der Code gilt nur wenige Minuten und nur einmal. Dieses Gerät kann das Board danach ansehen, aber nicht ändern.') });
    schedule(WAIT_MS);
  } catch {
    if (mine === run) again();
  }
}

function again(text = server) {
  panel({ text, button: T('Noch einmal versuchen') });
  if (Date.now() - asked > IDLE_MS) return;
  clearTimeout(timer);
  timer = setTimeout(() => newCode(), pause());
}

function schedule(ms) {
  clearTimeout(timer);
  timer = setTimeout(poll, ms);
}

async function poll() {
  clearTimeout(timer);
  const mine = ++run;
  let r = null;
  try {
    r = await call('GET', '/api/display', { 'X-Display-Token': device, ...(shown && etag ? { 'If-None-Match': etag } : {}) });
  } catch {
    r = null;
  }
  if (mine !== run) return;
  // Nur die eigene Meldung beendet die Anzeige; ein 404 eines Proxys während eines Neustarts nicht
  if (r && r.status === 404 && r.body?.code === 'display_gone') return ended();
  if (r && (r.status === 200 || r.status === 304)) {
    if (r.body?.waiting) {
      if (Date.now() < codeEnds && $('display-code').textContent) return schedule(WAIT_MS);
      // Nach dem Neuladen oder einer Unterbrechung steht der Code nirgends mehr: Er war nur im Fenster, nie im Speicher
      return newCode();
    }
    if (r.status === 200) {
      try {
        $('display-pair').classList.add('hidden');
        document.body.classList.add('showing');
        showBoard(r.body);
      } catch (e) {
        console.error(e);
        hideBoard();
        panel({ text: T('Das Board lässt sich gerade nicht anzeigen. Das Display versucht es weiter.') });
        return schedule(pause());
      }
      shown = true;
      etag = r.etag;
      document.title = r.body.name || T('Display – vibeboard');
    }
    seen = Date.now();
    failures = 0;
    stayAwake(true);
    return schedule(SHOW_MS);
  }
  // Keine Antwort, zu viele Anfragen oder ein Fehler: weiter versuchen, aber nichts unbegrenzt stehen lassen
  if (shown && Date.now() - seen > OFFLINE_MS) hideBoard();
  if (!shown) panel({ text: r?.body?.error || lost });
  return schedule(r?.status === 429 ? pause() : SHOW_MS * 2);
}

// Unabhängig vom Abfragen: Bleibt es aus irgendeinem Grund stehen, verschwindet das Bild trotzdem, und das Abfragen beginnt neu
setInterval(() => {
  if (!shown || Date.now() - seen <= OFFLINE_MS) return;
  hideBoard();
  panel({ text: lost });
  schedule(SHOW_MS);
}, 5000);

// Getrennt, abgelaufen oder der Code ist verfallen
async function ended() {
  const was = shown;
  hideBoard();
  stayAwake(false);
  if (was) {
    asked = Date.now();
    remember(null);
    return panel({ text: T('Die Anzeige ist beendet.'), button: NEW });
  }
  if (Date.now() - asked > IDLE_MS) {
    remember(null);
    return panel({ text: T('Dieses Display wartet auf ein Board.'), button: NEW });
  }
  return newCode();
}

$('display-new').onclick = () => {
  failures = 0;
  asked = Date.now();
  newCode();
};
$('display-leave').onclick = async () => {
  const token = device;
  clearTimeout(timer);
  run++;
  // Zuerst verschwindet das Board, dann erfährt es der Server; scheitert das, noch einige Male versuchen
  ended();
  for (let i = 0; i < 5; i++) {
    try {
      if ((await call('DELETE', '/api/display', { 'X-Display-Token': token })).status < 500) return;
    } catch {
      // ohne Verbindung
    }
    await wait(3000);
  }
};
document.addEventListener('visibilitychange', () => {
  if (!document.hidden && device) poll();
});

onDisplay();
if (device) poll();
else newCode();
