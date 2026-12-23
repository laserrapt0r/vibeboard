// Inkognito-Modus: Niemand sieht, wer da ist oder etwas ändert. Durchgesetzt wird das auf dem Server (lib/boards.js), er gibt Namen und
// Kennungen so lange gar nicht erst heraus. Hier stehen nur Anzeige und Bedienung.
import { T, LOCALE } from './i18n.js';
import { h, append, ICONS, modal, toast } from './util.js';
import { app, now, finishEdit, gestureActive, pauseKeys, keysPaused } from './core.js';
import { foldable } from './banners.js';
import { isFacilitator, toolsReserved } from './moderation.js';

const banner = h('div', { id: 'incognito-banner', class: 'panel chrome hidden', role: 'status' });
document.body.append(banner);

const byVoting = () => !!(app.session.voting?.active && app.session.voting.quiet);
export const incognito = () => !!app.session.incognito?.active || byVoting();

let cutOff = false; // das Ende hat gerade eine Eingabe geschlossen: Das ist die wichtigere Meldung

export function setIncognito(on, auto = false) {
  const was = app.sync.incognito;
  cutOff = was && !on && !!app.editing;
  app.sync.gesture = gestureActive;
  // Begonnenes Tippen gehört noch zum Modus: vorher abschließen, damit keine Silbe danach mit Namen folgt
  if (cutOff) {
    finishEdit();
    pauseKeys();
    toast(T('Der Inkognito-Modus ist beendet. Dein Text ist fertiggestellt; öffne ihn zum Weiterschreiben noch einmal.'), 6000);
  }
  app.sync.setIncognito(on);
  document.body.classList.toggle('incognito', on);
  if (on) showAgain?.();
  else if (was) keepQuiet(auto);
}

/* Danach Zeiger, Auswahl und Textcursor erst wieder zeigen, wenn die Person den Hinweis sehen konnte und dann selbst etwas tut. Sonst zeigte
   schon der erste Augenblick, wer wo gerade war. Mausbewegungen zählen nicht, sie geschehen von allein. */
const SEEN_MS = 3000;
const SEEN_AUTO_MS = 8000; // endete von selbst, also ohne dass jemand damit rechnet
let showAgain = null;

function keepQuiet(auto) {
  showAgain?.();
  let seen = null;
  const look = () => {
    if (!document.hidden && seen === null) seen = performance.now();
  };
  const active = () => !keysPaused() && seen !== null && performance.now() - seen >= (auto ? SEEN_AUTO_MS : SEEN_MS) && showAgain();
  showAgain = () => {
    showAgain = null;
    app.sync.quiet = false;
    document.removeEventListener('visibilitychange', look);
    ['pointerdown', 'keydown'].forEach((k) => window.removeEventListener(k, active, true));
    render();
  };
  app.sync.quiet = true;
  document.addEventListener('visibilitychange', look);
  ['pointerdown', 'keydown'].forEach((k) => window.addEventListener(k, active, true));
  look();
}
// Eine Geste, die beim Ende noch lief, ist abgeschlossen
for (const k of ['pointerup', 'pointercancel']) window.addEventListener(k, () => setTimeout(() => app.sync?.settleTail()));

const set = (active, more = {}) => app.sync.op({ op: 'incognito', active, ...more });
const extend = () => app.sync.op({ op: 'incognito', extend: true });
const LENGTHS = [30, 60, 120, 240, 480];
const clock = (t) => new Date(t - now() + Date.now()).toLocaleTimeString(LOCALE, { hour: '2-digit', minute: '2-digit' });

// Was verborgen ist und was nicht: Der Modus hilft nur, wenn alle seine Grenzen kennen
const facts = () => [
  h('p', {}, h('b', {}, T('Verborgen für alle, auch für Besitzer und Moderation:'))),
  h('ul', {},
    h('li', {}, T('wer gerade auf dem Board ist, Mauszeiger, Auswahl und Textcursor')),
    h('li', {}, T('von wem neue Elemente und Änderungen stammen, auch später noch, in Aktivität, Benachrichtigungen, Exporten und Schnittstelle'))),
  h('p', {}, h('b', {}, T('Nicht verborgen:'))),
  h('ul', {},
    h('li', {}, T('Namen an allem, was vor dem Modus entstand, auch wenn es jetzt jemand ändert')),
    h('li', {}, T('wer den Modus, eine Abstimmung oder die Moderation gestartet hat, das Board freigibt oder um Zugriff bittet')),
    h('li', {}, T('bei einer Abstimmung, wie viele Personen da sind, und wer in einer schon laufenden Videokonferenz ist')),
    h('li', {}, T('nach dem Ende, wer dann noch da ist oder das Board inzwischen zum ersten Mal geöffnet hat')),
    h('li', {}, T('Rückschlüsse aus Inhalt, Schreibweise und Zeitpunkt, vor allem bei wenigen Personen. Dazu gehören die Sprache voreingestellter Texte und Angaben in eingefügten Bildern.')),
    h('li', {}, T('manchmal, auf welchem Weg etwas entstand: Notizen von Gästen liegen auf keiner Ebene, und über die Schnittstelle oder aus einer Datei Eingefügtes kann an Größe, Farbe oder Lage zu erkennen sein')),
    h('li', {}, T('die Administration des Servers: Aus Protokollen, Datenbank und Netzwerkdaten kann sie Beiträge unter Umständen Personen zuordnen'))),
  h('p', { class: 'muted' }, T('Kommentare, Chat, Reaktionen, Schätzrunden, Umfragen, Dateien und Präsentationen sind so lange gesperrt, weil sie Namen zeigen.')),
  h('p', { class: 'muted' }, T('Was du im Modus angefangen hast, geht nach seinem Ende noch bis zu einer Minute ohne Namen hinaus. Danach fragt vibeboard dich, bevor es deinen Namen dazusetzt, ebenso, wenn du etwas mit Namen gelöscht oder stark verändert hast.')),
];

function explain(start) {
  const length = h('select', { 'data-key': 'minutes' }, LENGTHS.map((m) => h('option', { value: m, selected: m === 60 }, m < 60 ? T`${m} Minuten` : m === 60 ? T('1 Stunde') : T`${m / 60} Stunden`)));
  const m = modal(T('Inkognito-Modus'), h('div', { class: 'form incognito-info' }, facts(),
    start ? h('label', {}, T('Endet spätestens nach'), length) : null,
    start ? h('p', { class: 'muted small' }, T('Verlängern kann ihn jede Person, die das Board bearbeiten darf. Wer es war, steht nicht dabei.')) : null,
    h('div', { class: 'form-actions' },
      h('button', { type: 'button', class: 'btn', onclick: () => m.close() }, start ? T('Abbrechen') : T('Schließen')),
      start ? h('button', { type: 'button', class: 'btn primary', onclick: () => {
        m.close();
        set(true, { minutes: Number(length.value) });
      } }, T('Für alle einschalten')) : null)));
}

function render() {
  const on = incognito();
  const s = app.session.incognito;
  const held = !!app.sync?.asks, ended = !on && !!showAgain;
  banner.classList.toggle('hidden', !on && !held && !ended);
  banner.innerHTML = '';
  if (held) {
    // Zu spät angekommen: Weder still mit Namen übernehmen noch still verwerfen
    append(banner, h('span', { class: 'pm-icon', html: ICONS.eyeOff }),
      h('span', {}, T('Der Inkognito-Modus ist beendet. Ein Teil deiner Änderungen ist noch nicht gespeichert und lässt sich nicht mehr ohne Namen übernehmen.')),
      h('button', { class: 'btn small primary', 'data-key': 'keep', onclick: () => {
        app.sync.release(true);
        render();
      } }, T('Mit meinem Namen speichern')),
      h('button', { class: 'btn small', 'data-key': 'drop', onclick: () => {
        finishEdit(); // gehört zu dem, was verworfen wird
        app.sync.release(false);
        render();
      } }, T('Verwerfen')));
    return;
  }
  if (ended) {
    append(banner, h('span', { class: 'pm-icon', html: ICONS.eye }),
      h('span', {}, T('Der Inkognito-Modus ist beendet, Namen sind wieder zu sehen. Deinen Mauszeiger und deine Auswahl sehen andere erst, wenn du weiterarbeitest.')));
    return;
  }
  if (!on) return;
  const by = s?.active ? s.by : app.session.voting.by;
  const mayEnd = s?.active && !app.viewOnly && (String(s.byId) === String(app.user.id) || isFacilitator());
  append(banner,
    h('span', { class: 'pm-icon', html: ICONS.eyeOff }),
    h('span', {}, h('b', {}, T('Inkognito-Modus')), h('span', { class: 'banner-detail' }, byVoting() && !s?.active ? T` · bis zum Ende der Abstimmung, gestartet von ${by || T('jemandem')}` : T` · gestartet von ${by || T('jemandem')} – niemand sieht, wer da ist oder etwas ändert`),
      s?.active ? h('span', { class: 'banner-detail' }, T` · endet um ${clock(s.endsAt)}`) : null),
    h('button', { class: 'btn small', onclick: () => explain(false) }, T('Was ist verborgen?')),
    s?.active && !app.baseViewOnly ? h('button', { class: 'btn small', 'data-key': 'extend', onclick: extend }, T('30 Minuten länger')) : null,
    mayEnd ? h('button', { class: 'btn small primary', 'data-key': 'end', onclick: () => set(false) }, T('Beenden')) : null);
  foldable(banner, 'incognito', false);
}

// Kurz vor dem Ende Bescheid geben: Wer gerade schreibt, kann in Ruhe fertig werden oder verlängern
let warnTimer = 0;
function warnBeforeEnd() {
  clearTimeout(warnTimer);
  const s = app.session.incognito;
  const left = s?.active ? s.endsAt - now() - 60000 : -1;
  if (left > 0) warnTimer = setTimeout(() => app.session.incognito?.active && toast(T('Der Inkognito-Modus endet in einer Minute. Danach sind Namen wieder zu sehen.'), 8000), left);
}

app.on('session', (kind) => {
  if (kind !== 'all' && kind !== 'incognito') return;
  render();
  warnBeforeEnd();
});
app.on('incognitoOver', render);
app.on('voting', render);
app.on('incognito', (on) => {
  render();
  if (!on && cutOff) return;
  toast(on ? T('Inkognito-Modus: Niemand sieht jetzt, wer da ist oder etwas ändert') : T('Inkognito-Modus beendet – Anwesenheit und Namen sind wieder zu sehen'), 5000);
});

app.on('moderateItems', (list) => {
  if (app.guest || app.viewOnly) return;
  const on = app.session.incognito?.active;
  if (!on && toolsReserved()) return;
  list.push({ key: 'incognito', order: 45, label: on ? T('Inkognito-Modus beenden') : T('Inkognito-Modus …'), icon: 'eyeOff', active: !!on, onClick: () => (on ? set(false) : explain(true)) });
});
