// Neuigkeiten eines Boards: Zeitleiste mit eigenen Statusmeldungen und Ereignissen. Wer das Board abonniert, erfährt von Statusmeldungen sofort.
import { T, LOCALE, guestName } from './i18n.js';
import { h, api, esc, toast, confirmDialog, ICONS, limitField } from './util.js';
import { app } from './core.js';
import { currentSidePanel, renderSidePanel, showSidePanel } from './ui.js';

const ROLE = { owner: T('Mitbesitzer'), editor: T('Bearbeiten'), commenter: T('Kommentieren'), viewer: T('Ansehen'), contributor: T('Notizen beitragen') };
const DECISION = { approved: T('genehmigt'), rejected: T('abgelehnt'), changes: T('mit Änderungen angenommen') };
const url = () => `/api/boards/${encodeURIComponent(app.boardId)}/news`;
const who = (name) => (name === 'Anonym' ? T('Anonym') : guestName(name) || T('Jemand'));

let data = null, loading = false, loadedAt = 0, draft = '';

const TEXT = {
  created: () => T('Board angelegt'),
  news: (i) => T`Statusmeldung von ${who(i.by)}`,
  member: (i) => T`${who(i.by)} ist jetzt Mitglied (${ROLE[i.role] || i.role})`,
  owner: (i) => T`${who(i.by)} hat den Besitz des Boards übertragen an „${i.label}“`,
  archived: (i) => T`${who(i.by)} hat das Board archiviert`,
  unarchived: (i) => T`${who(i.by)} hat das Board aus dem Archiv zurückgeholt`,
  restored: (i) => T`${who(i.by)} hat eine frühere Version wiederhergestellt`,
  recorded: (i) => T`${who(i.by)} hat einen Rundgang aufgezeichnet: „${i.label}“`,
  classified: (i) => (i.label ? T`${who(i.by)} hat die Vertraulichkeitsstufe auf „${i.label}“ gesetzt` : T`${who(i.by)} hat die Vertraulichkeitsstufe entfernt`),
  review: (i) => T`${who(i.by)} bittet um eine Prüfung: „${i.title}“`,
  decision: (i) => T`${who(i.by)} hat die Prüfung „${i.title}“ entschieden: ${DECISION[i.decision] || i.decision}`,
};
const line = (i) => (TEXT[i.kind] ? TEXT[i.kind](i) : '');
const when = (ts) => new Date(ts).toLocaleString(LOCALE, { dateStyle: 'medium', timeStyle: 'short' });

async function load() {
  if (loading) return;
  loading = true;
  loadedAt = Date.now();
  try {
    data = { ...(await api(url(), { quiet: true })), failed: null };
  } catch (e) {
    data = { items: [], failed: e.message };
  }
  loading = false;
  if (currentSidePanel() === 'news') renderSidePanel();
}

async function setFollow(box) {
  try {
    data.follow = (await api(`/api/boards/${encodeURIComponent(app.boardId)}/follow`, { method: 'PUT', body: { follow: box.checked } })).follow;
    toast(data.follow ? T('Du erfährst jetzt von neuen Statusmeldungen und gesammelt von Änderungen an diesem Board.') : T('Du erfährst nicht mehr von Änderungen an diesem Board.'), 4000);
  } catch (e) {
    box.checked = !!data.follow;
    toast(e.message, 4000);
  }
}

function form() {
  const text = h('textarea', { id: 'news-text', rows: 3, placeholder: T('Was gibt es Neues auf diesem Board?'), 'aria-label': T('Neue Statusmeldung'), oninput: (e) => (draft = e.target.value) });
  text.value = draft;
  limitField(text, 2000);
  text.addEventListener('keydown', (e) => e.stopPropagation());
  const send = h('button', { type: 'submit', class: 'btn primary small' }, T('Veröffentlichen'));
  return h('form', { class: 'news-form', onsubmit: async (e) => {
    e.preventDefault();
    if (!text.value.trim()) return;
    send.disabled = true;
    try {
      await api(url(), { method: 'POST', body: { text: text.value } });
      draft = '';
      text.value = '';
      text.blur();
      toast(T('Statusmeldung veröffentlicht'));
      await load();
    } catch (ex) {
      toast(ex.message, 5000);
    }
    send.disabled = false;
  } }, text, h('div', { class: 'row' }, h('span', { class: 'muted small' }, T('Alle Konten mit Zugriff auf das Board können sie lesen, Gäste nicht.')), h('span', { class: 'spacer' }), send));
}

// Druckfenster wie bei der Zusammenfassung einer Retro: Der Browser speichert es als PDF
function print() {
  const win = window.open('', '_blank');
  if (!win) return toast(T('Pop-up wurde blockiert'));
  const title = T`Neuigkeiten: ${data.name || app.name}`;
  const rows = data.items.map((i) => `<div style="break-inside:avoid;margin:0 0 14px;padding-left:12px;border-left:3px solid ${i.kind === 'news' ? '#4262ff' : '#ced4da'}"><div style="color:#555;font-size:12px">${esc(when(i.at))}</div>` +
    `<div>${esc(line(i))}</div>${i.kind === 'news' ? `<div style="white-space:pre-wrap;margin-top:4px">${esc(i.text)}</div>` : ''}</div>`).join('');
  win.document.write(`<!doctype html><meta charset="utf-8"><title>${esc(title)}</title><body style="font-family:sans-serif;max-width:800px;margin:24px auto;overflow-wrap:anywhere"><h1 style="font-size:22px">${esc(title)}</h1><p style="color:#555">${esc(T`Stand: ${when(Date.now())}`)}</p>${rows}</body>`);
  win.document.close();
  setTimeout(() => win.print(), 300);
}

async function drop(i) {
  if (!(await confirmDialog(T('Statusmeldung löschen'), T('Die Meldung verschwindet für alle, auch aus den Benachrichtigungen. Schon verschickte E-Mails bleiben.'), T('Löschen'), true))) return;
  try {
    await api(`${url()}/${i.id}`, { method: 'DELETE' });
  } catch (e) {
    toast(e.message);
  }
  load();
}

function renderPanel(side, close) {
  side.append(h('div', { class: 'side-head' }, h('h3', {}, T('Neuigkeiten')), h('span', { class: 'spacer' }), close));
  if (Date.now() - loadedAt > 15000) load();
  if (!data) return void side.append(h('p', { class: 'muted pad', role: 'status' }, T('Wird geladen …')));
  if (data.failed) return void side.append(h('p', { class: 'muted pad', role: 'alert' }, data.failed));
  side.append(h('div', { class: 'side-actions' },
    h('label', { class: 'check news-follow' }, h('input', { type: 'checkbox', checked: !!data.follow, onchange: (e) => setFollow(e.target) }), T('Dieses Board abonnieren')),
    app.canCopy && data.items.length ? h('button', { class: 'btn small news-print', onclick: print }, h('span', { html: ICONS.download }), T('Als PDF drucken')) : null));
  if (data.mayPost) side.append(form());
  side.append(h('div', { class: 'news-list' }, data.items.map((i) => h('div', { class: 'news-item' + (i.kind === 'news' ? ' own' : ''), 'data-news': i.id || null },
    h('span', { class: 'muted small' }, when(i.at)), h('span', {}, line(i)),
    i.kind === 'news' ? h('p', { class: 'news-text' }, i.text) : null,
    i.mayDelete ? h('button', { class: 'btn small', onclick: () => drop(i) }, T('Löschen')) : null))));
}

app.on('renderPanel', (kind, side, close) => {
  if (kind === 'news') renderPanel(side, close);
});
app.on('newsChanged', () => {
  loadedAt = 0;
  // Wer gerade schreibt, behält das Feld; die Liste folgt beim nächsten Aufbau
  if (currentSidePanel() === 'news' && document.activeElement?.id !== 'news-text') load();
});
app.on('openNews', () => {
  loadedAt = 0;
  showSidePanel('news');
});

// Direktlink aus Benachrichtigung, E-Mail und Startseite: /board/<id>#news
function fromHash() {
  if (location.hash !== '#news') return;
  history.replaceState(null, '', location.pathname + location.search);
  if (!app.guest) app.emit('openNews');
}
let checked = false;
app.on('loaded', () => {
  if (!checked) fromHash();
  checked = true;
});
window.addEventListener('hashchange', fromHash);
