'use strict';
// Wer sieht gerade synchronisierte Kopien aus welchem Board? Damit erfahren offene Boards, dass sie ihre Kopien neu holen sollen (lib/synced.js).
// Gemerkt wird nur, wer den Inhalt zuletzt wirklich bekam, und die Meldung nennt weder das Original noch den Anlass: Wer keinen Zugriff hat, erfährt
// auch nicht, dass dort etwas geschieht. Eigenes Modul ohne Abhängigkeiten, weil lib/boards.js es bei jeder Änderung aufruft.
const KEEP_MS = 3 * 60000; // offene Boards fragen jede Minute nach (public/js/synced.js)
const WAIT_MS = 1500; // Änderungen am Original gebündelt melden
const MAX_WAIT_MS = 10000;
const MAX_CUTS = 5000;

const watchers = new Map(); // Board des Originals → Map(`Zielboard|Person` → gültig bis)
const timers = new Map(); // Board des Originals → { timer, at }
const cuts = new Map(); // Board des Originals → Nummer der letzten Änderung an Rechten
let count = 0, floor = 0;

let tell = () => {};
/** fn(boardId, uid): Verbindungen dieser Person auf diesem Board benachrichtigen */
const onTell = (fn) => (tell = fn);

function add(sourceId, targetId, uid) {
  if (!watchers.has(sourceId)) watchers.set(sourceId, new Map());
  watchers.get(sourceId).set(`${targetId}|${uid}`, Date.now() + KEEP_MS);
}

function fire(sourceId) {
  clearTimeout(timers.get(sourceId)?.timer);
  timers.delete(sourceId);
  const now = Date.now(), list = watchers.get(sourceId);
  // Jede Meldung gilt einmal: Wer danach nachfragt und noch darf, steht wieder hier. Wer nicht mehr darf, hört ab jetzt nichts.
  watchers.delete(sourceId);
  for (const [key, until] of list || []) {
    if (until < now) continue;
    const cut = key.lastIndexOf('|');
    tell(key.slice(0, cut), key.slice(cut + 1));
  }
}

/** Etwas an diesem Board hat sich geändert. rights: Es kann ein Recht entzogen worden sein, dann sofort */
function touched(sourceId, rights = false) {
  if (rights) {
    cuts.delete(sourceId);
    cuts.set(sourceId, ++count);
    if (cuts.size > MAX_CUTS) {
      const [first, n] = cuts.entries().next().value;
      cuts.delete(first);
      floor = n;
    }
  }
  const list = watchers.get(sourceId);
  if (!list) return;
  if (rights) return fire(sourceId);
  // Viele Zuschauende fragen alle zugleich nach: dann seltener
  if (!timers.has(sourceId)) timers.set(sourceId, { timer: setTimeout(() => fire(sourceId), Math.min(MAX_WAIT_MS, WAIT_MS + list.size * 20)).unref() });
}

// Für Abrufe, die gerade prüfen: Kam seit mark() ein Entzug dazwischen, gilt die Prüfung nicht mehr. Im Zweifel ja.
const mark = () => count;
const cutSince = (sourceId, since) => Math.max(cuts.get(sourceId) || 0, floor) > since;
/** Rechte können überall entzogen worden sein (Konto gesperrt, Sitzung beendet): Alles, was gerade geprüft wird, gilt nicht mehr */
const cutAll = () => (floor = ++count);

setInterval(() => {
  const now = Date.now();
  for (const [id, list] of watchers) {
    for (const [key, until] of list) if (until < now) list.delete(key);
    if (!list.size) watchers.delete(id);
  }
}, 60000).unref();

module.exports = { onTell, add, touched, mark, cutSince, cutAll, watchers, WAIT_MS };
