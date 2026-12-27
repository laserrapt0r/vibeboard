// Konferenz zum Board: eine hinterlegte Adresse oder ein Raum auf dem Server der Administration. Sie öffnet sich immer in einem neuen
// Tab, erst auf Klick und ohne Angaben zur Person. Auf dem Board selbst wird nichts von dort geladen.
import { T } from './i18n.js';
import { h, api, ICONS, modal, toast, confirmDialog } from './util.js';
import { app } from './core.js';

const enabled = () => app.features?.conference === true;
const url = () => `/api/boards/${app.boardId}/conference`;
const mayChange = () => app.realRole === 'owner' && !app.archived;

let state = { url: null, generated: false, canGenerate: false }, button = null, strip = null, repaint = null, asked = 0;
let saved = false; // selbst geändert: Das Feld zeigt danach den neuen Stand, sonst bleibt Getipptes stehen

const host = () => {
  try {
    return new URL(state.url).host;
  } catch {
    return '';
  }
};
// Der Server prüft die Adresse. Hier zählt noch einmal, dass nur https in einen Link gelangt.
const safe = () => (/^https:\/\//i.test(state.url || '') ? state.url : '');

function show(next) {
  state = next;
  if (button) {
    // Ohne Adresse sieht ihn nur, wer eine eintragen darf
    if (!safe() && !mayChange()) button.remove();
    else if (!button.isConnected) strip.append(button);
    button.classList.toggle('active', !!safe());
    button.dataset.tip = safe() ? T`Konferenz auf ${host()}` : T('Konferenz');
    button.setAttribute('aria-label', button.dataset.tip);
    dispatchEvent(new Event('resize')); // Die Kopfleiste verteilt ihren Platz neu
  }
  repaint?.();
}

async function load() {
  if (!enabled()) return;
  const mine = ++asked;
  try {
    const next = await api(url(), { quiet: true });
    if (mine === asked) show(next);
  } catch {
    // Beim nächsten Verbinden oder Hinweis noch einmal
  }
}

async function change(body, done) {
  try {
    const next = await api(url(), { method: 'PUT', body });
    asked++;
    saved = true;
    show(next);
    toast(done);
  } catch (e) {
    toast(e.message, 5000);
  }
}

function openDialog() {
  const box = h('div', { class: 'form conference' });
  let old = null;
  const paint = () => {
    const typed = !saved && old && old.value !== old.defaultValue ? old.value : null;
    const at = document.activeElement === old && old ? [old.selectionStart, old.selectionEnd] : null;
    saved = false;
    const input = h('input', { type: 'url', maxlength: 2000, placeholder: 'https://', autocomplete: 'off', spellcheck: 'false', value: state.generated ? '' : safe() });
    const parts = [safe()
      ? h('div', { class: 'share-block' },
        h('p', {}, T`Die Konferenz öffnet sich in einem neuen Tab auf ${host()}. Dein Name wird nicht übergeben; für Kamera und Mikrofon fragt dich dort dein Browser.`),
        h('a', { class: 'btn primary', id: 'conference-open', href: safe(), target: '_blank', rel: 'noopener noreferrer' }, T('Konferenz öffnen')))
      : h('p', { class: 'muted' }, T('Für dieses Board ist noch keine Konferenz hinterlegt.'))];
    if (mayChange()) {
      const replace = async () => !safe() || confirmDialog(T('Konferenz ersetzen'), T('Wer schon in der bisherigen Konferenz ist, bleibt dort. Alle anderen öffnen ab jetzt die neue.'), T('Ersetzen'));
      parts.push(h('form', { class: 'share-block', onsubmit: (e) => {
        e.preventDefault();
        change({ url: input.value }, T('Konferenzadresse gespeichert'));
      } },
      h('label', {}, T('Adresse der Konferenz'), input),
      h('div', { class: 'row wrap' },
        h('button', { type: 'submit', class: 'btn' }, T('Speichern')),
        state.canGenerate ? h('button', { type: 'button', class: 'btn', id: 'conference-room', onclick: async () => (await replace()) && change({ generate: true }, T('Neuer Raum erzeugt')) }, T('Neuen Raum erzeugen')) : null,
        safe() || state.generated ? h('button', { type: 'button', class: 'btn danger', id: 'conference-remove', onclick: () => change({ url: null }, T('Konferenz entfernt')) }, T('Entfernen')) : null),
      h('p', { class: 'muted small' }, T('Alle, die dieses Board öffnen dürfen, sehen die Adresse, auch Gäste. Wer sie kennt, kann der Konferenz beitreten, sofern der Anbieter nichts anderes verlangt.'))));
    }
    box.replaceChildren(...parts);
    old = input;
    if (typed !== null) input.value = typed;
    if (at && input.isConnected) {
      input.focus({ preventScroll: true });
      input.setSelectionRange(...at);
    }
  };
  paint();
  repaint = paint;
  modal(T('Konferenz'), box, { onClose: () => (repaint = null) });
}

app.on('buildCollabTools', (box) => {
  if (!enabled()) return;
  button = h('button', { class: 'icon-btn', id: 'btn-conference', 'aria-label': T('Konferenz'), 'data-tip': T('Konferenz'), onclick: openDialog, html: ICONS.video });
  strip = box;
});
app.on('loaded', load);
app.on('conference', load);
