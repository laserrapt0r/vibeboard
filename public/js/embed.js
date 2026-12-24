// Eingebettetes Board: nur ansehen, ohne Anmeldung. Die Seite kennt weder das Board noch ein Konto: Sie zeigt, was /api/embed zu ihrer
// Kennung liefert. Die Kennung steht hinter „#“ und erreicht so weder Protokolle noch die Seite, auf die ein Link führt.
import { T } from './i18n.js';
import { showBoard, clearBoard, say } from './board-viewer.js';

const REFRESH_MS = 60000;
const GONE_MS = 10 * 60000; // Nicht verfügbar kann vorübergehen: ein verborgener Frame, eine ruhende Freigabe

let data = null, etag = '', timer = null, gone = false, run = 0;

const token = () => location.hash.slice(1);

async function load() {
  // Ohne Cookies: Auch wer in diesem Browser angemeldet ist, sieht hier nur, was alle sehen
  const res = await fetch('/api/embed', { credentials: 'omit', cache: 'no-store', referrerPolicy: 'no-referrer', headers: { 'X-Embed-Token': token(), ...(etag ? { 'If-None-Match': etag } : {}) } });
  if (res.status === 304) return false;
  const body = await res.json().catch(() => ({}));
  if (!res.ok) throw Object.assign(new Error(body.error || T('Der Server ist gerade nicht erreichbar.')), { status: res.status });
  gone = false;
  data = body;
  etag = res.headers.get('etag') || '';
  return true;
}

async function refresh() {
  clearTimeout(timer);
  const mine = ++run;
  try {
    if (await load() && mine === run) {
      showBoard(data);
      document.title = data.name || T('Eingebettetes Board – vibeboard');
    }
  } catch (e) {
    if (mine !== run) return;
    // Widerrufen, abgelaufen oder verborgen: Das bisher Gezeigte verschwindet, und die Seite fragt nur noch selten nach
    if (e.status === 404) {
      gone = true;
      data = null;
      etag = '';
      clearBoard();
      say(T('Dieses eingebettete Board ist nicht verfügbar.'));
    } else if (!data) say(e.status ? e.message : T('Der Server ist gerade nicht erreichbar.'));
  }
  if (mine === run) schedule();
}
function schedule() {
  clearTimeout(timer);
  // Etwas gestreut, damit viele offene Seiten nicht im selben Augenblick fragen
  if (!document.hidden) timer = setTimeout(refresh, (gone ? GONE_MS : REFRESH_MS) * (0.9 + Math.random() * 0.2));
}

document.addEventListener('visibilitychange', () => (document.hidden ? clearTimeout(timer) : refresh()));
addEventListener('hashchange', () => {
  data = null;
  etag = '';
  gone = false;
  clearBoard();
  refresh();
});
refresh();
