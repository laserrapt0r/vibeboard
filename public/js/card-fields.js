// Eigene Kartenfelder: Felder des Boards festlegen und ihre Werte im Kartendialog eingeben. Welche Felder es gibt, führt das Board
// (app.session.cardFields), der Wert liegt an der Karte unter der Kennung des Feldes. Beides prüft der Server.
import { T } from './i18n.js';
import { h, modal, toast, confirmDialog, ICONS } from './util.js';
import { app } from './core.js';

const TYPES = { text: T('Text'), number: T('Zahl'), date: T('Datum'), select: T('Auswahl') };
const MAX_FIELDS = 20, MAX_OPTIONS = 50, MAX_NAME = 60, MAX_VALUE = 500;

export const cardFields = () => app.session.cardFields || [];
export const selectFields = () => cardFields().filter((x) => x.type === 'select');

export const newKey = (prefix) => prefix + [...crypto.getRandomValues(new Uint8Array(10))].map((n) => (n % 36).toString(36)).join('');

/** Eingabe oder CSV-Zelle in die gespeicherte Form bringen, '' wenn sie nicht passt. toDate wandelt Datumsangaben anderer Schreibweisen um. */
export function fieldInput(field, raw, toDate = (s) => s) {
  const s = String(raw ?? '').trim();
  if (!s) return '';
  if (field.type === 'number') {
    const n = s.replace(/\s/g, '').replace(',', '.');
    return /^-?\d{1,15}(\.\d{1,10})?$/.test(n) ? n : '';
  }
  if (field.type === 'date') return /^\d{4}-\d{2}-\d{2}$/.test(toDate(s) || '') ? toDate(s) : '';
  if (field.type === 'select') return field.options.find((o) => o.toLowerCase() === s.toLowerCase()) || '';
  return s.slice(0, MAX_VALUE).trim();
}

/** Eingaben für die Felder einer Karte: { box, valid(), values() }. Ohne Felder ist box null. */
export function fieldForm(el) {
  const rows = cardFields().map((field) => {
    const cur = typeof el[field.id] === 'string' ? el[field.id] : '';
    let input;
    if (field.type === 'select') {
      // Ein Wert, den es in der Auswahl nicht mehr gibt, bleibt stehen, bis jemand einen anderen wählt
      const list = cur && !field.options.includes(cur) ? [cur, ...field.options] : field.options;
      input = h('select', {}, h('option', { value: '' }, T('Ohne')), list.map((o) => h('option', { value: o, selected: o === cur }, o)));
    } else input = h('input', { type: field.type === 'date' ? 'date' : 'text', value: cur, maxlength: MAX_VALUE, ...(field.type === 'number' ? { inputmode: 'decimal' } : {}) });
    input.dataset.field = field.id;
    const value = () => (input.value === cur ? cur : field.type === 'select' ? input.value : fieldInput(field, input.value));
    return { field, input, value };
  });
  const pairs = [];
  for (let i = 0; i < rows.length; i += 2) pairs.push(rows.slice(i, i + 2));
  return {
    box: rows.length ? h('div', { class: 'form card-fields' }, pairs.map((p) => h('div', { class: 'form-row' }, p.map((r) => h('label', {}, r.field.name, r.input))))) : null,
    valid() {
      const bad = rows.find((r) => r.input.value.trim() && !r.value());
      if (!bad) return true;
      toast(T`„${bad.field.name}“ braucht eine Zahl.`);
      bad.input.focus();
      return false;
    },
    values: () => Object.fromEntries(rows.map((r) => [r.field.id, r.value() || undefined])),
  };
}

const send = (op) => app.sync.op({ op: 'cardFields', ...op });

// Ein Feld anlegen oder ändern. Die Art steht nach dem Anlegen fest, sonst passten vorhandene Werte nicht mehr.
function editField(field) {
  const name = h('input', { type: 'text', required: true, maxlength: MAX_NAME, value: field?.name || '' });
  const type = h('select', { disabled: !!field, onchange: () => show() }, Object.entries(TYPES).map(([k, l]) => h('option', { value: k, selected: field?.type === k }, l)));
  const options = h('textarea', { rows: 5, value: '' }, (field?.options || []).join('\n'));
  const optionBox = h('label', {}, T`Auswahlwerte, je Zeile einer (höchstens ${MAX_OPTIONS})`, options);
  const shown = h('input', { type: 'checkbox', checked: field ? field.show : true });
  const show = () => optionBox.classList.toggle('hidden', type.value !== 'select');
  const list = () => [...new Set(options.value.split('\n').map((s) => s.trim().slice(0, MAX_NAME).trim()).filter(Boolean))];
  const form = h('form', { class: 'form', onsubmit: (e) => {
    e.preventDefault();
    if (!name.value.trim()) return;
    if (type.value === 'select' && !list().length) return toast(T('Trage mindestens einen Auswahlwert ein.'));
    if (type.value === 'select' && list().length > MAX_OPTIONS) return toast(T`Höchstens ${MAX_OPTIONS} Auswahlwerte`);
    const item = { name: name.value.trim(), show: shown.checked, ...(type.value === 'select' ? { options: list() } : {}) };
    if (!field) send({ action: 'add', item: { id: newKey('cf_'), type: type.value, ...item } });
    else {
      // Nur was sich geändert hat: Was andere währenddessen am selben Feld geändert haben, bleibt so
      const changed = Object.entries(item).filter(([k, v]) => JSON.stringify(v) !== JSON.stringify(field[k]));
      if (changed.length) send({ action: 'set', item: { id: field.id, ...Object.fromEntries(changed) } });
    }
    m.close();
  } },
  h('div', { class: 'form-row' }, h('label', {}, T('Name'), name), h('label', {}, T('Art'), type)),
  optionBox,
  field?.type === 'select' ? h('p', { class: 'muted small' }, T('Karten behalten einen Wert, den du hier umbenennst oder entfernst, bis jemand sie ändert.')) : null,
  h('label', { class: 'check' }, shown, T('Auf der Karte anzeigen')),
  h('div', { class: 'form-actions' }, h('button', { type: 'button', class: 'btn', onclick: () => m.close() }, T('Abbrechen')), h('button', { type: 'submit', class: 'btn primary' }, T('Speichern'))));
  const m = modal(field ? T('Kartenfeld ändern') : T('Neues Kartenfeld'), form);
  show();
  setTimeout(() => name.focus(), 0);
}

app.on('openCardFields', () => {
  if (app.viewOnly) return;
  const box = h('div', { class: 'form' });
  const tool = (icon, label, onclick, o = {}) => h('button', { type: 'button', class: 'icon-btn small', title: label, 'aria-label': label, html: ICONS[icon], onclick, ...o });
  const render = () => {
    const list = cardFields();
    const key = document.activeElement?.closest?.('[data-key]')?.dataset.key;
    box.replaceChildren(
      h('p', { class: 'muted small' }, T('Eigene Felder gelten für alle Karten dieses Boards. Die Namen der Felder sieht, wer das Board öffnen darf.')),
      list.length ? h('ul', { class: 'config-list' }, list.map((x, i) => h('li', {},
        h('span', { class: 'config-name' }, x.name, h('small', { class: 'muted' }, TYPES[x.type] + (x.options ? ` · ${x.options.join(', ')}` : ''))),
        h('label', { class: 'check small' }, h('input', { type: 'checkbox', checked: x.show, 'data-key': x.id + ':show', onchange: (e) => send({ action: 'set', item: { id: x.id, show: e.target.checked } }) }), T('Auf der Karte')),
        tool('chevUp', T`„${x.name}“ nach oben`, () => send({ action: 'move', id: x.id, to: i - 1 }), { disabled: i === 0, 'data-key': x.id + ':up' }),
        tool('chevDown', T`„${x.name}“ nach unten`, () => send({ action: 'move', id: x.id, to: i + 1 }), { disabled: i === list.length - 1, 'data-key': x.id + ':down' }),
        tool('edit', T`„${x.name}“ ändern`, () => editField(x)),
        tool('trash', T`„${x.name}“ löschen`, async () => {
          if (await confirmDialog(T('Kartenfeld löschen'), T`„${x.name}“ und seine Werte verschwinden von allen Karten. Das lässt sich nicht rückgängig machen. Zum Ausblenden reicht es, das Häkchen „Auf der Karte“ zu entfernen.`, T('Löschen'), true)) send({ action: 'remove', id: x.id });
        })))) : h('p', { class: 'muted' }, T('Noch keine eigenen Felder.')),
      h('div', { class: 'form-actions' }, h('button', { type: 'button', class: 'btn primary', disabled: list.length >= MAX_FIELDS, onclick: () => editField(null) }, T('Neues Feld …'))));
    if (key) box.querySelector(`[data-key="${key}"]`)?.focus();
  };
  const watch = (what) => box.isConnected && (what === 'all' || what === 'cardFields') && render();
  modal(T('Kartenfelder'), box, { onClose: () => app.off('session', watch) });
  app.on('session', watch);
  render();
});
