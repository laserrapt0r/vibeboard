// Inkognito-Modus: Niemand sieht, wer da ist oder etwas ändert. Durchgesetzt wird das auf dem Server (lib/boards.js), er gibt Namen und
// Kennungen so lange gar nicht erst heraus. Hier stehen nur Anzeige und Bedienung.
import { T } from './i18n.js';
import { h, append, ICONS, modal, toast } from './util.js';
import { app } from './core.js';
import { foldable } from './banners.js';
import { isFacilitator, toolsReserved } from './moderation.js';

const banner = h('div', { id: 'incognito-banner', class: 'panel chrome hidden', role: 'status' });
document.body.append(banner);

const byVoting = () => !!(app.session.voting?.active && app.session.voting.quiet);
export const incognito = () => !!app.session.incognito?.active || byVoting();

export function setIncognito(on) {
  app.sync.setIncognito(on);
  document.body.classList.toggle('incognito', on);
}

const set = (active) => app.sync.op({ op: 'incognito', active });

// Was verborgen ist und was nicht: Der Modus hilft nur, wenn alle seine Grenzen kennen
const facts = () => [
  h('p', {}, h('b', {}, T('Verborgen für alle, auch für Besitzer und Moderation:'))),
  h('ul', {},
    h('li', {}, T('wer gerade auf dem Board ist, Mauszeiger, Auswahl und Textcursor')),
    h('li', {}, T('von wem neue Elemente und Änderungen stammen, auch später noch, in Aktivität, Benachrichtigungen, Exporten und Schnittstelle'))),
  h('p', {}, h('b', {}, T('Nicht verborgen:'))),
  h('ul', {},
    h('li', {}, T('Namen an allem, was vor dem Modus entstand, auch wenn es jetzt jemand ändert')),
    h('li', {}, T('wer den Modus, eine Abstimmung oder die Moderation gestartet hat')),
    h('li', {}, T('wie viele Personen da sind, und wer in einer schon laufenden Videokonferenz ist')),
    h('li', {}, T('Rückschlüsse aus Inhalt, Schreibweise und Zeitpunkt, vor allem bei wenigen Personen')),
    h('li', {}, T('die Administration des Servers: Aus Protokollen, Datenbank und Netzwerkdaten kann sie Beiträge unter Umständen Personen zuordnen'))),
  h('p', { class: 'muted' }, T('Kommentare, Chat, Reaktionen, Schätzrunden, Umfragen, Dateien und Präsentationen sind so lange gesperrt, weil sie Namen zeigen.')),
];

function explain(start) {
  const m = modal(T('Inkognito-Modus'), h('div', { class: 'form incognito-info' }, facts(),
    h('div', { class: 'form-actions' },
      h('button', { type: 'button', class: 'btn', onclick: () => m.close() }, start ? T('Abbrechen') : T('Schließen')),
      start ? h('button', { type: 'button', class: 'btn primary', onclick: () => {
        m.close();
        set(true);
      } }, T('Für alle einschalten')) : null)));
}

function render() {
  const on = incognito();
  const s = app.session.incognito;
  banner.classList.toggle('hidden', !on);
  banner.innerHTML = '';
  if (!on) return;
  const by = s?.active ? s.by : app.session.voting.by;
  const mayEnd = s?.active && !app.viewOnly && (String(s.byId) === String(app.user.id) || isFacilitator());
  append(banner,
    h('span', { class: 'pm-icon', html: ICONS.eyeOff }),
    h('span', {}, h('b', {}, T('Inkognito-Modus')), h('span', { class: 'banner-detail' }, byVoting() && !s?.active ? T` · bis zum Ende der Abstimmung, gestartet von ${by || T('jemandem')}` : T` · gestartet von ${by || T('jemandem')} – niemand sieht, wer da ist oder etwas ändert`)),
    h('button', { class: 'btn small', onclick: () => explain(false) }, T('Was ist verborgen?')),
    mayEnd ? h('button', { class: 'btn small primary', onclick: () => set(false) }, T('Beenden')) : null);
  foldable(banner, 'incognito', false);
}

app.on('session', (kind) => (kind === 'all' || kind === 'incognito') && render());
app.on('voting', render);
app.on('incognito', (on) => {
  render();
  toast(on ? T('Inkognito-Modus: Niemand sieht jetzt, wer da ist oder etwas ändert') : T('Inkognito-Modus beendet – Anwesenheit und Namen sind wieder zu sehen'), 5000);
});

app.on('moderateItems', (list) => {
  if (app.guest || app.viewOnly) return;
  const on = app.session.incognito?.active;
  if (!on && toolsReserved()) return;
  list.push({ key: 'incognito', order: 45, label: on ? T('Inkognito-Modus beenden') : T('Inkognito-Modus …'), icon: 'eyeOff', active: !!on, onClick: () => (on ? set(false) : explain(true)) });
});
