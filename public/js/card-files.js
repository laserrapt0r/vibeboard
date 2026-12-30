// Dateien an Karten: Abschnitt „Anhänge“ im Kartendialog und als eigenes Fenster, das auch Betrachter und Gäste öffnen (Büroklammer auf der Karte,
// Kontextmenü). Anhängen und Entfernen wirken sofort, unabhängig von „Speichern“. Was erlaubt ist, entscheidet der Server.
import { T, LOCALE } from './i18n.js';
import { h, modal, toast, ICONS, attachmentsOf, MAX_CARD_FILES } from './util.js';
import { app, getEl, act, updateEl, refuseEdit, isLocked } from './core.js';
import { fileKind, fileSize } from './render.js';
import { showFile, fileUrl, attachFiles, acceptForCards } from './files.js';
import { keepFocus } from './keep-focus.js';

const when = (at) => new Date(at).toLocaleString(LOCALE, { dateStyle: 'medium', timeStyle: 'short' });
const mayAttach = () => !app.viewOnly && app.features?.files !== false;

/** Abschnitt zu einer Karte, folgt dem Board: { box, stop } */
export function cardFiles(id) {
  const list = h('ul', { class: 'file-list' });
  const none = h('p', { class: 'muted small' });
  const picker = h('input', { type: 'file', multiple: true, class: 'hidden', 'aria-hidden': 'true', tabindex: '-1', onchange: () => {
    attachFiles([...picker.files], id);
    picker.value = '';
  } });
  const add = h('button', { type: 'button', class: 'btn small', 'data-focus': 'add', onclick: () => {
    picker.accept = acceptForCards();
    picker.click();
  } }, h('span', { html: ICONS.file }), T('Datei anhängen …'));
  const hint = h('span', { class: 'muted small' }, T('oder Dateien hierher ziehen'));
  const box = h('div', { class: 'card-attachments', tabindex: '-1', role: 'group', 'aria-label': T('Anhänge') }, h('div', { class: 'label' }, T('Anhänge')), none, list, h('div', { class: 'row' }, add, hint, picker));

  // Eine Zeile ist mit ihrem Knopf verschwunden: weiter beim gleichen Knopf der nächsten Datei, sonst beim Anhängen
  const focusRow = (i, kind) => {
    const buttons = [...list.querySelectorAll(`[data-focus^="${kind}:"]`)];
    (buttons[Math.min(i, buttons.length - 1)] || (add.classList.contains('hidden') || add.disabled ? box : add)).focus();
  };
  const remove = (f) => {
    const now = getEl(id);
    if (refuseEdit(now)) return;
    const next = attachmentsOf(now), i = next.findIndex((x) => x.fileId === f.fileId);
    act(() => updateEl(id, { [`af_${f.fileId}`]: undefined }));
    draw();
    toast(T`„${f.name}“ hängt nicht mehr an der Karte. Rückgängig holt den Anhang zurück.`, 4000);
    focusRow(i, 'off');
  };
  const row = (f, removable) => {
    const [label, color] = fileKind(f.name);
    return h('li', {},
      h('span', { class: 'file-kind', style: { background: color }, 'aria-hidden': 'true' }, label),
      h('div', { class: 'file-info' }, h('b', {}, f.name), h('span', { class: 'muted small' }, `${fileSize(f.size)} · ${when(f.at)}`)),
      h('button', { type: 'button', class: 'btn small', 'data-focus': `open:${f.fileId}`, 'aria-label': T`${f.name} öffnen`, onclick: () => showFile(f) }, T('Öffnen')),
      app.canCopy ? h('a', { class: 'btn small', 'data-focus': `load:${f.fileId}`, href: fileUrl(f), download: f.name, 'aria-label': T`${f.name} herunterladen` }, h('span', { html: ICONS.download }), T('Herunterladen')) : null,
      removable ? h('button', { type: 'button', class: 'btn small danger', 'data-focus': `off:${f.fileId}`, 'aria-label': T`${f.name} von der Karte entfernen`, onclick: () => remove(f) }, T('Entfernen')) : null);
  };

  let drawn = '';
  const draw = () => {
    const el = getEl(id), files = el?.hidden ? [] : attachmentsOf(el), free = mayAttach() && el?.type === 'card' && !el.hidden && !isLocked(el), removable = !app.viewOnly && el?.type === 'card' && !isLocked(el);
    const state = JSON.stringify([files, free, removable, app.canCopy, !el]);
    if (state === drawn) return;
    drawn = state;
    const at = document.activeElement, kind = box.contains(at) && at.closest('[data-focus]')?.dataset.focus.split(':')[0], line = [...list.children].findIndex((li) => li.contains(at));
    keepFocus(box, () => {
      list.replaceChildren(...files.map((f) => row(f, removable)));
      none.textContent = el ? T('Noch keine Dateien an dieser Karte.') : T('Diese Karte wurde gelöscht.');
      none.classList.toggle('hidden', files.length > 0);
      for (const x of [add, hint]) x.classList.toggle('hidden', !free);
      add.disabled = files.length >= MAX_CARD_FILES;
      hint.textContent = add.disabled ? T`Eine Karte fasst höchstens ${MAX_CARD_FILES} Dateien.` : T('oder Dateien hierher ziehen');
    });
    if (kind && document.activeElement === document.body) focusRow(Math.max(0, line), kind);
  };
  box.addEventListener('dragover', (e) => {
    e.preventDefault();
    box.classList.toggle('dropping', !add.classList.contains('hidden'));
  });
  box.addEventListener('dragleave', (e) => box.contains(e.relatedTarget) || box.classList.remove('dropping'));
  box.addEventListener('drop', (e) => {
    e.preventDefault();
    box.classList.remove('dropping');
    if (!add.classList.contains('hidden')) attachFiles([...(e.dataTransfer.files || [])], id);
  });
  draw();
  app.on('render', draw);
  return { box, stop: () => app.off('render', draw) };
}

app.on('openCardFiles', (id) => {
  const el = getEl(id);
  if (!el || el.hidden || el.type !== 'card') return;
  const { box, stop } = cardFiles(id);
  modal(T`Anhänge von „${el.title || T('Neue Karte')}“`, box, { wide: true, onClose: stop });
});

/** Menüeintrag zu einer Karte, auch für Betrachter; null, wenn es dort weder etwas zu sehen noch anzuhängen gibt */
export function cardFilesItem(el) {
  if (el?.type !== 'card' || el.hidden) return null;
  const n = attachmentsOf(el).length;
  return n || (mayAttach() && !isLocked(el)) ? { label: n ? T`Anhänge (${n}) …` : T('Datei anhängen …'), icon: 'file', onClick: () => app.emit('openCardFiles', el.id) } : null;
}

app.on('ctxItems', (items, sel, { one }) => {
  const item = cardFilesItem(one);
  if (item) items.push(item);
});
