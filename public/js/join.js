// Beitritt zu einem Team über einen Einladungslink. Die Kennung steht hinter #: Diesen Teil sendet der Browser
// nicht mit, er gelangt also in kein Zugriffsprotokoll. Aus der Adresszeile verschwindet er gleich; ob der Browser die geöffnete Adresse schon im
// Verlauf vermerkt hat, liegt nicht in unserer Hand. Den Umweg über die Anmeldung übersteht die Kennung im Speicher dieses Tabs.
import { T } from './i18n.js';
import { h, append, api, loadPref, savePref, applyBrand } from './util.js';
import { legalFooter } from './footer.js';

const KEY = 'vibeboard.join';
const card = document.getElementById('join');
if (loadPref('settings', {}).dark) document.body.classList.add('dark');

function takeToken() {
  const fresh = location.hash.slice(1);
  try {
    if (fresh) sessionStorage.setItem(KEY, fresh);
    return fresh || sessionStorage.getItem(KEY) || '';
  } catch {
    return fresh;
  }
}
const token = takeToken();
if (location.hash) history.replaceState(null, '', '/join');
// Derselbe Tab, ein anderer Link: Das ändert nur den Teil hinter # und lädt die Seite nicht neu
window.addEventListener('hashchange', () => location.hash && location.reload());

const forget = () => {
  try {
    sessionStorage.removeItem(KEY);
  } catch { /* Speicher gesperrt */ }
};

function show(title, ...content) {
  card.innerHTML = '';
  const brand = h('div', { class: 'auth-brand', html: '<svg viewBox="0 0 32 32" width="34" height="34"><rect x="2" y="2" width="28" height="28" rx="7" fill="#4262ff"/><rect x="8" y="8" width="9" height="9" rx="1.5" fill="#fff9b1"/><rect x="15" y="15" width="9" height="9" rx="1.5" fill="#ffcee0"/></svg><span>vibeboard</span>' });
  append(card, brand, h('h1', {}, title), ...content);
  applyBrand(card);
}

const home = () => h('a', { class: 'btn block', href: '/' }, T('Zur Übersicht'));
const openTeam = (id) => {
  forget();
  savePref('dashView', { kind: 'team', id });
  location.href = '/';
};

const again = () => h('button', { type: 'button', class: 'btn primary block', onclick: () => location.reload() }, T('Erneut versuchen'));

async function main() {
  let me;
  try {
    me = (await api('/api/auth/me')).user;
  } catch (e) {
    if (e.status !== 401) return show(T('Team beitreten'), h('p', { class: 'form-error', role: 'alert' }, e.message), again());
    show(T('Einladung in ein Team'), h('p', { class: 'muted' }, T('Melde dich mit deinem Konto an. Danach siehst du, um welches Team es geht, und entscheidest, ob du beitrittst.')),
      h('a', { class: 'btn primary block', href: '/login?next=%2Fjoin' }, T('Anmelden')));
    return card.append(await legalFooter({ newTab: true }));
  }
  if (me.guest) return show(T('Einladung in ein Team'), h('p', { class: 'muted' }, T('Du bist gerade als Gast angemeldet. Teams stehen nur Personen mit Konto offen: Beende den Gastzugang, melde dich an und öffne den Link erneut.')));
  let info;
  try {
    info = await api('/api/team-links/info', { method: 'POST', body: { token } });
  } catch (e) {
    // Nur ein ungültiger Link wird vergessen. Nach einer Störung hilft Neuladen.
    if (e.status === 404) forget();
    return show(T('Beitritt nicht möglich'), h('p', { class: 'muted' }, e.message),
      e.status === 404 ? null : again(), home());
  }
  if (info.member) {
    forget();
    return show(info.team, h('p', { class: 'muted' }, T('Du bist bereits Mitglied dieses Teams.')), home());
  }
  const err = h('div', { class: 'form-error hidden', role: 'alert' });
  show(T`Team „${info.team}“ beitreten?`,
    info.by ? h('p', { class: 'muted' }, T`Eingeladen von ${info.by}`) : null,
    h('p', {}, T('Als Mitglied siehst du die Boards des Teams. Die anderen Mitglieder sehen deinen Namen, die Verwaltung des Teams auch deine E-Mail-Adresse. Du kannst das Team jederzeit verlassen.')),
    err,
    h('button', { type: 'button', class: 'btn primary block', id: 'join-ok', onclick: async () => {
      err.classList.add('hidden');
      try {
        openTeam((await api('/api/team-links/join', { method: 'POST', body: { token } })).teamId);
      } catch (e) {
        err.textContent = e.message;
        err.classList.remove('hidden');
      }
    } }, T('Team beitreten')),
    h('a', { class: 'btn block', href: '/', onclick: forget }, T('Nicht beitreten')));
}

main();
