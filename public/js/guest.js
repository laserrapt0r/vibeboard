// Beitritt per Gastlink: Name angeben, Datenschutzhinweis bestätigen, Board öffnen
import { T, LOCALE } from './i18n.js';
import { existing, h, api, loadPref, applyBrand } from './util.js';
import { legalFooter, legalLinks } from './footer.js';

const card = document.getElementById('guest');
const token = location.pathname.split('/').pop();
const ROLE = { viewer: T('anzusehen'), commenter: T('anzusehen und zu kommentieren'), contributor: T('anzusehen und eigene Beiträge zu ergänzen') };
if (loadPref('settings', {}).dark) document.body.classList.add('dark');

function brand() {
  return h('div', { class: 'auth-brand', html: '<svg viewBox="0 0 32 32" width="34" height="34"><rect x="2" y="2" width="28" height="28" rx="7" fill="#4262ff"/><rect x="8" y="8" width="9" height="9" rx="1.5" fill="#fff9b1"/><rect x="15" y="15" width="9" height="9" rx="1.5" fill="#ffcee0"/></svg><span>vibeboard</span>' });
}

async function main() {
  let info;
  try {
    info = await api('/api/guest/' + encodeURIComponent(token));
  } catch (e) {
    info = { valid: false, error: e.message, retry: true };
  }
  card.innerHTML = '';
  card.append(brand());
  applyBrand(card);
  if (new URLSearchParams(location.search).has('idle')) {
    card.append(h('h1', {}, T('Gastzugang beendet')), h('p', { class: 'muted' }, T('Du wurdest abgemeldet, weil länger nichts geschehen ist. Deine Beiträge bleiben auf dem Board. Zum Weitermachen öffne den Gastlink erneut.')));
    return;
  }
  // Der Server hat den Link nicht geprüft: Er kann noch gültig sein
  if (info.retry) {
    card.append(h('h1', {}, T('Der Link ließ sich nicht prüfen')), h('p', { class: 'muted' }, info.error), h('button', { type: 'button', class: 'btn primary', onclick: () => location.reload() }, T('Erneut versuchen')));
    return;
  }
  if (!info.valid) {
    card.append(h('h1', {}, T('Link nicht gültig')), h('p', { class: 'muted' }, T('Dieser Gastlink ist abgelaufen, wurde gesperrt oder der Gastzugang ist abgeschaltet. Bitte frage die Person, die dir den Link geschickt hat, nach einem neuen.')));
    return;
  }
  // Schon über diesen Link beigetreten: direkt zum Board
  if (info.joinedBoardId) {
    location.replace('/board/' + info.joinedBoardId);
    return;
  }
  // Bei einem Link mit Kennwort nennt der Server das Board erst nach dem Beitritt
  const title = info.boardName || T('Einladung zu einem Board');
  if (info.signedIn) {
    card.append(h('h1', {}, title), h('p', { class: 'muted' }, T('Du bist bereits mit einem Konto angemeldet. Gastlinks sind für Personen ohne Konto gedacht – bitte die Besitzerin oder den Besitzer, dich direkt einzuladen.')),
      h('a', { class: 'btn primary', href: '/' }, T('Zur Übersicht')));
    return;
  }
  const legal = await legalLinks();
  const name = h('input', { type: 'text', required: true, minlength: 2, maxlength: 40, autocomplete: 'name', placeholder: T('z. B. Alex Beispiel') });
  const password = info.passwordRequired ? h('input', { type: 'password', required: true, maxlength: 200, autocomplete: 'off' }) : null;
  const consent = h('input', { type: 'checkbox', required: true });
  const err = h('div', { class: 'form-error hidden', role: 'alert' });
  const until = new Date(info.expiresAt).toLocaleString(LOCALE, { dateStyle: 'short', timeStyle: 'short' });
  card.append(
    ...existing(h('h1', {}, title),
    h('p', { class: 'muted' }, T`Du wurdest eingeladen, dieses Board als Gast ${ROLE[info.role] || 'anzusehen'}. Der Zugang gilt bis ${until}.`),
    info.role === 'contributor' ? h('p', {}, T`Du kannst bis zu ${info.noteLimit} eigene Notizen anlegen, bearbeiten, verschieben und löschen, kommentieren und abstimmen. Andere Inhalte bleiben unverändert. Deine Beiträge bleiben auf dem Board, auch wenn dein Zugang endet.`) : null,
    h('form', { class: 'form', onsubmit: async (e) => {
      e.preventDefault();
      err.classList.add('hidden');
      try {
        const r = await api('/api/guest/join', { method: 'POST', body: { token, name: name.value, consent: consent.checked, password: password?.value } });
        location.href = '/board/' + r.boardId;
      } catch (ex) {
        err.textContent = ex.message;
        err.classList.remove('hidden');
      }
    } },
    h('label', {}, T('Dein Name (für die anderen sichtbar)'), name),
    password ? h('label', {}, T('Kennwort (du bekommst es von der Person, die dir den Link geschickt hat)'), password) : null,
    h('label', { class: 'check' }, consent, h('span', {}, T('Ich habe zur Kenntnis genommen, dass mein Name, meine Beiträge und technisch nötige Daten (Sitzung, Zugriffszeit) gespeichert werden.'),
      legal.privacy ? [' ', h('a', { href: '/datenschutz', target: '_blank', rel: 'noopener' }, T('Datenschutzerklärung'))] : null)),
    err,
    h('button', { type: 'submit', class: 'btn primary' }, T('Als Gast beitreten')))));
  card.append(await legalFooter({ newTab: true }));
  name.focus();
}

main();
