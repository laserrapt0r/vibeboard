// Sprechernotizen: Text je Frame, den nur Bearbeitende sehen, und das Vortragsfenster für einen zweiten Bildschirm.
// Die Notizen stehen nicht im Board-Stand, sondern werden erst bei Bedarf geladen; wer sie lesen darf, entscheidet der Server.
import { T } from './i18n.js';
import { h, api, modal, toast, ICONS, watchActivity } from './util.js';
import { app, getEl } from './core.js';

const MAX_LENGTH = 5000;
const base = () => `/api/boards/${app.boardId}/slide-notes`;
export const mayReadNotes = () => ['editor', 'owner'].includes(app.realRole);

let notes = new Map(); // Frame -> { text, rev }
async function load() {
  notes = new Map((await api(base(), { quiet: true })).notes.map((n) => [n.id, n]));
}

/* ---------------- Bearbeiten ---------------- */

export async function editNotes(frameId) {
  try {
    await load();
  } catch (e) {
    return toast(e.message);
  }
  let rev = notes.get(frameId)?.rev || 0;
  const text = h('textarea', { rows: 10, maxlength: MAX_LENGTH, class: 'speaker-notes-input' });
  text.value = notes.get(frameId)?.text || '';
  const conflict = h('div', { role: 'status' });
  const save = h('button', { type: 'submit', class: 'btn primary' }, T('Speichern'));
  const m = modal(T('Sprechernotizen'), h('form', { class: 'form', onsubmit: async (e) => {
    e.preventDefault();
    save.disabled = true;
    try {
      const r = await api(`${base()}/${encodeURIComponent(frameId)}`, { method: 'PUT', body: { text: text.value, rev } });
      notes.set(frameId, { id: frameId, text: text.value, rev: r.rev });
      m.close();
      render();
      toast(T('Notizen gespeichert'));
    } catch (ex) {
      if (ex.code === 'notes_changed') {
        // Nichts überschreiben, ohne es gezeigt zu haben: Der andere Stand steht darunter, erst das nächste Speichern ersetzt ihn
        await load().catch(() => {});
        rev = notes.get(frameId)?.rev || 0;
        conflict.replaceChildren(h('div', { class: 'hint' }, h('b', {}, T('Jemand anderes hat diese Notizen inzwischen geändert. Dein Text ersetzt beim nächsten Speichern diesen Stand:')),
          h('div', { class: 'speaker-notes-text' }, notes.get(frameId)?.text || T('(leer)'))));
      } else toast(ex.message, 5000);
    }
    save.disabled = false;
  } },
  h('label', {}, getEl(frameId)?.title || T('Frame'), text),
  h('p', { class: 'muted small' }, T('Notizen sehen alle, die dieses Board bearbeiten dürfen, sonst niemand. Beim Präsentieren erscheinen sie im Vortragsfenster.')),
  conflict,
  h('div', { class: 'form-actions' }, h('button', { type: 'button', class: 'btn', onclick: () => m.close() }, T('Abbrechen')), save)));
  setTimeout(() => text.focus(), 0);
}

/* ---------------- Vortragsfenster ---------------- */

const PAGE = '/speaker.html';
let win = null, slides = null, startedAt = 0, ticker = 0, shown = '';
export const presenterOpen = () => !!win && !win.closed;

const two = (n) => String(n).padStart(2, '0');
function onKey(e) {
  // Auf einer Schaltfläche lösen Leertaste und Enter diese aus
  if (e.target.closest?.('button') && [' ', 'Enter'].includes(e.key)) return;
  // Bild auf und Bild ab senden auch Fernbedienungen; durch lange Notizen führen die Pfeile nach oben und unten
  const d = ['ArrowRight', 'PageDown', ' ', 'Enter'].includes(e.key) ? 1 : ['ArrowLeft', 'PageUp', 'Backspace'].includes(e.key) ? -1 : 0;
  if (!d && e.key !== 'Escape') return;
  e.preventDefault();
  if (d) slides?.go(d);
  else slides?.stop();
}

// Das Fenster lädt eine eigene leere Seite. Erst danach lässt es sich füllen, und nach einem Neuladen dort von vorn.
function ready() {
  try {
    const doc = win.document;
    if (win.location.pathname !== PAGE || doc.readyState === 'loading') return null;
    if (!doc.documentElement.dataset.ready) {
      doc.documentElement.dataset.ready = '1';
      doc.documentElement.lang = document.documentElement.lang;
      doc.documentElement.className = document.documentElement.className;
      doc.addEventListener('keydown', onKey);
      shown = '';
    }
    return doc;
  } catch {
    return null; // Fehlerseite des Browsers, etwa ohne Verbindung
  }
}

function tick() {
  if (!presenterOpen()) {
    // Von Hand geschlossen: Die Leiste der Präsentation richtet sich danach
    const closed = slides?.closed;
    closePresenter();
    return closed?.();
  }
  render();
  const s = Math.floor((Date.now() - startedAt) / 1000);
  const time = ready()?.getElementById('sp-time');
  if (time) time.textContent = `${s >= 3600 ? Math.floor(s / 3600) + ':' : ''}${two(Math.floor(s / 60) % 60)}:${two(s % 60)}`;
}

function render() {
  const doc = presenterOpen() && slides && ready();
  if (!doc) return;
  const { list, i, go, stop } = slides;
  const title = (f) => (f ? getEl(f.id)?.title || f.title || T('Frame') : '');
  const text = notes.get(list[i].id)?.text;
  const next = list[i + 1];
  // Nur bei Änderungen neu aufbauen: Sonst sprängen lange Notizen immer wieder an den Anfang
  const now = JSON.stringify([i, list.length, list[i].id, title(list[i]), text, title(next)]);
  watchActivity(doc);
  if (now === shown) return;
  shown = now;
  const focused = doc.activeElement?.id;
  doc.title = T('Vortragsfenster') + ' – ' + app.name;
  doc.body.replaceChildren(h('main', { class: 'speaker-view' },
    h('div', { class: 'speaker-head' }, h('span', {}, `${i + 1} / ${list.length}`), h('span', { id: 'sp-time', title: T('Zeit seit dem Öffnen dieses Fensters') })),
    h('h1', {}, title(list[i])),
    h('div', { class: 'speaker-notes-text', tabindex: '0' }, text || h('span', { class: 'muted' }, T('Zu dieser Folie gibt es keine Notizen.'))),
    h('p', { class: 'muted' }, next ? T`Als Nächstes: ${title(next)}` : T('Das ist die letzte Folie.')),
    h('div', { class: 'speaker-actions' },
      h('button', { type: 'button', class: 'btn', id: 'sp-back', disabled: i === 0, onclick: () => go(-1) }, h('span', { html: ICONS.chevLeft }), T('Zurück')),
      h('button', { type: 'button', class: 'btn primary', id: 'sp-next', disabled: !next, onclick: () => go(1) }, T('Weiter'), h('span', { html: ICONS.chevRight })),
      h('button', { type: 'button', class: 'btn', onclick: stop }, T('Präsentation beenden')))));
  if (focused) doc.getElementById(focused)?.focus();
}

// Bei jeder neuen Folie; ohne offenes Fenster geschieht nichts
export function showNotes(state) {
  slides = state;
  render();
}

export function openPresenter(state) {
  if (presenterOpen()) return win.focus();
  win = window.open(PAGE, '_blank', 'popup,width=760,height=620');
  if (!win) return toast(T('Der Browser hat das Fenster blockiert. Erlaube Pop-ups für diese Seite.'), 6000);
  startedAt = Date.now();
  shown = '';
  clearInterval(ticker);
  ticker = setInterval(tick, 250);
  showNotes(state);
  load().then(render, (e) => toast(e.message));
}

export function closePresenter() {
  clearInterval(ticker);
  if (presenterOpen()) win.close();
  win = slides = null;
}
window.addEventListener('pagehide', closePresenter);
