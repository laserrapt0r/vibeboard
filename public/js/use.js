// Vorlagenlink öffnen: erst zeigen, worum es geht, dann nach ausdrücklicher Bestätigung eine eigene Kopie anlegen. Die Kennung steht hinter #
// und verlässt den Browser nur in den beiden Anfragen; den Umweg über die Anmeldung übersteht sie im Speicher dieses Tabs (wie join.js).
import { T } from './i18n.js';
import { h, append, api, loadPref, applyBrand } from './util.js';
import { legalFooter } from './footer.js';

const KEY = 'vibeboard.use';
const card = document.getElementById('use');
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
if (location.hash) history.replaceState(null, '', '/use');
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
const home = () => h('a', { class: 'btn block', href: '/', onclick: forget }, T('Zur Übersicht'));

const again = () => h('button', { type: 'button', class: 'btn primary block', onclick: () => location.reload() }, T('Erneut versuchen'));

async function main() {
  let me;
  try {
    me = (await api('/api/auth/me')).user;
  } catch (e) {
    if (e.status !== 401) return show(T('Vorlage übernehmen'), h('p', { class: 'form-error', role: 'alert' }, e.message), again());
    show(T('Vorlage übernehmen'), h('p', { class: 'muted' }, T('Melde dich mit deinem Konto an. Danach siehst du, um welches Board es geht, und entscheidest, ob du eine Kopie anlegst.')),
      h('a', { class: 'btn primary block', href: '/login?next=%2Fuse' }, T('Anmelden')));
    return card.append(await legalFooter({ newTab: true }));
  }
  if (me.guest) return show(T('Vorlage übernehmen'), h('p', { class: 'muted' }, T('Du bist gerade als Gast angemeldet. Kopien anlegen können nur Personen mit Konto: Beende den Gastzugang, melde dich an und öffne den Link erneut.')));
  let info;
  try {
    info = await api('/api/template-links/info', { method: 'POST', body: { token } });
  } catch (e) {
    // Nur ein ungültiger Link wird vergessen. Nach einer Störung hilft Neuladen.
    if (e.status === 404) forget();
    return show(T('Vorlage nicht verfügbar'), h('p', { class: 'muted' }, e.message),
      e.status === 404 ? null : again(), home());
  }
  const err = h('div', { class: 'form-error hidden', role: 'alert' });
  show(T('Eigene Kopie anlegen?'),
    h('p', { id: 'use-name' }, info.icon ? info.icon + ' ' : '', h('b', {}, info.name)),
    info.description ? h('p', {}, info.description) : null,
    info.by ? h('p', { class: 'muted' }, T`Geteilt von ${info.by}`) : null,
    h('p', { class: 'muted' }, T('Es entsteht ein neues Board, das nur dir gehört. Die Person, die den Link geteilt hat, sieht nicht, wer eine Kopie anlegt und was du damit machst.')),
    err,
    h('button', { type: 'button', class: 'btn primary block', id: 'use-ok', onclick: async () => {
      err.classList.add('hidden');
      try {
        const { id } = await api('/api/template-links/use', { method: 'POST', body: { token } });
        forget();
        location.href = '/board/' + id;
      } catch (e) {
        err.textContent = e.message;
        err.classList.remove('hidden');
      }
    } }, T('Kopie anlegen')),
    h('a', { class: 'btn block', href: '/', onclick: forget }, T('Abbrechen')));
}

main();
