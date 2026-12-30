// Einstiegspunkt der Board-Seite
import { T } from './i18n.js';
import { api, h, setPerson } from './util.js';
import { app, ensureThumb } from './core.js';
import { schemeFrom } from './account.js';
import { initUI } from './ui.js';
import { initCollab } from './collab.js';
import './hands.js';
import './chat.js';
import './conference.js';
import { accessRequestForm, linkPasswordForm } from './share.js';
import { copyLink } from './team-links.js';
import './teamwork.js';
import './planning.js';
import './diagram-text.js';
import './moderation.js';
import './activity.js';
import './news.js';
import './recording.js';
import './retro.js';
import './polls.js';
import './files.js';
import './attachments.js';
import './card-files.js';
import './images.js';
import './link-cards.js';
import './reviews.js';
import './avatars.js';
import './comment-marks.js';
import './palette.js';
import './guide.js';
import './board-tools.js';
import './element-tools.js';
import './connection-list.js';
import './tool-presets.js';
import './layout-blocks.js';
import './frame-style-dialog.js';
import './org-chart.js';
import './image-search.js';
import './cloud-files.js';
import './key-nav.js';
import './a11y-check.js';
import './card-views.js';
import './table-view.js';
import './start-view.js';
import './board-notes.js';
import './board-doc.js';
import './layers.js';
import './breakout.js';
import './incognito.js';
import './spotlight.js';
import './stickers.js';
import './widgets.js';
import './synced.js';
import './ai-tools.js';
import './edge-pins.js';
import './replay.js';
import './tracker-ui.js';
import './board-extras.js';
import './links.js';
import './board-tables.js';
import './archive.js';

// Ladeanzeige ausblenden, sobald der Stand des Boards da ist
export function hideLoader() {
  const l = document.getElementById('board-loader');
  document.getElementById('stage')?.removeAttribute('aria-busy');
  if (!l) return;
  l.classList.add('done');
  setTimeout(() => l.remove(), 300);
}

// Angefangenes, das vor dem Verlust des Zugriffs hier stand (noteForNextLoad in collab.js): Auf das Board kommt es nicht mehr, kopieren lässt es sich noch
function startedText(me) {
  let note = null;
  try {
    note = JSON.parse(sessionStorage.getItem('vibeboard.note'));
  } catch { /* unbrauchbar oder gesperrt */ }
  if (!me || !note?.typed || note.board !== app.boardId || note.by !== String(me.id)) return null;
  const field = h('textarea', { readonly: true, rows: 4, id: 'lost-text' }, note.typed);
  return h('div', { class: 'form' }, h('label', {}, T('Das hattest du angefangen. Du kannst es noch kopieren:'), field),
    h('button', { type: 'button', class: 'btn', onclick: () => copyLink(field, T('Kopiert')) }, T('Kopieren')));
}

function showError(title, text, extra = null, me = null) {
  document.body.innerHTML = '';
  document.body.className = 'dash-page';
  document.body.append(h('div', { class: 'auth-wrap' }, h('div', { class: 'auth-card' },
    h('h1', {}, title), h('p', { class: 'muted' }, text), extra, startedText(me),
    h('a', { class: extra ? 'btn' : 'btn primary', href: '/' }, T('Zur Übersicht')))));
}

// Kein Zugriff: Angemeldete Personen (keine Gäste) können den Besitzer um Zugriff bitten. Name und Inhalt des Boards bleiben verborgen.
async function noAccess(me) {
  const form = me && !me.guest ? await accessRequestForm(app.boardId) : null;
  // Nur mit Formular oder offener Anfrage; sind Anfragen abgeschaltet, bleibt es beim bisherigen Hinweis
  if (form && form.querySelector('form, button')) {
    return showError(T('Kein Zugriff'), T('Du hast keine Berechtigung für dieses Board. Du kannst den Besitzer um Zugriff bitten.'), form, me);
  }
  showError(T('Kein Zugriff'), T('Du hast keine Berechtigung für dieses Board. Bitte die Besitzerin oder den Besitzer, es mit dir zu teilen.'), null, me);
}

// Geschützter Link: erst das Kennwort. Personen mit Konto können stattdessen um Zugriff bitten, dann brauchen sie es nicht.
async function askPassword(me) {
  const request = me && !me.guest ? await accessRequestForm(app.boardId) : null;
  showError(T('Kennwort erforderlich'), T('Dieses Board ist mit einem Kennwort geschützt. Du bekommst es von der Person, die dir den Link geschickt hat.'), h('div', {},
    linkPasswordForm(app.boardId, () => location.reload()),
    request && request.querySelector('form, button') ? h('details', {}, h('summary', {}, T('Kein Kennwort? Zugriff anfragen')), request) : null), me);
}

async function boot() {
  let me, meta;
  try {
    me = (await api('/api/auth/me')).user;
    schemeFrom(me);
    meta = await api(`/api/boards/${app.boardId}`);
  } catch (e) {
    if (e.status === 404) return showError(T('Board nicht gefunden'), T('Dieses Board existiert nicht (mehr).'), null, me);
    if (e.status === 403) return e.code === 'link_password' ? askPassword(me) : noAccess(me);
    if (e.code === 'auth') return;
    // „Failed to fetch“ des Browsers hilft niemandem; Meldungen des Servers bleiben, wie sie sind
    if (e instanceof TypeError) showError(T('Keine Verbindung'), T('Der Server ist gerade nicht erreichbar. Lade die Seite gleich noch einmal.'));
    else showError(T('Fehler'), e.message);
    return;
  }
  app.me = me;
  setPerson({ id: me.id, guest: !!me.guest });
  app.user = { id: me.id, name: me.displayName, color: me.color };
  // Archiv: Die Oberfläche verhält sich wie beim Ansehen, app.realRole ist die eigentliche Rolle (Wiederherstellen, Löschen, Freigaben)
  app.archived = !!meta.archived;
  app.realRole = meta.role;
  app.role = app.archived ? 'viewer' : meta.role;
  app.viewOnly = !['editor', 'owner'].includes(app.role);
  app.baseViewOnly = app.viewOnly;
  app.canComment = app.role !== 'viewer';
  app.isFacilitator = meta.role === 'owner';
  app.guest = !!meta.guest;
  app.contributor = app.role === 'contributor';
  app.notesOpen = app.contributor;
  app.features = meta.features || {};
  app.boardMeta = meta;
  app.canCopy = meta.canCopy;
  app.canManage = meta.canManage;
  app.name = meta.name;
  document.title = meta.name + T(' – vibeboard');
  initUI();
  app.on('loaded', () => {
    hideLoader();
    ensureThumb();
  });
  initCollab();
}

boot();
