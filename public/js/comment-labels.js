// Labels für Kommentare. Welche es gibt, legt der Besitzer fest (app.session.commentLabels); ohne Liste sind Labels aus.
import { T } from './i18n.js';
import { h, modal, confirmDialog, readableOn, ICONS } from './util.js';
import { app } from './core.js';
import { newKey } from './card-fields.js';

const MAX_LABELS = 12, MAX_NAME = 30;
const COLORS = ['#e03131', '#f08c00', '#2f9e44', '#1971c2', '#7048e8', '#e64980'];

export const commentLabels = () => app.session.commentLabels || [];
export const labelOf = (el) => commentLabels().find((l) => l.id === el?.labelId) || null;
export const mayManageLabels = () => app.role === 'owner' && !app.archived;

export const labelTag = (l) => h('span', { class: 'comment-label', style: { background: l.color, color: readableOn(l.color) } }, l.name);

const send = (op) => app.sync.op({ op: 'commentLabels', ...op });

function edit(label) {
  const name = h('input', { type: 'text', required: true, maxlength: MAX_NAME, value: label?.name || '' });
  const color = h('input', { type: 'color', value: label?.color || COLORS[commentLabels().length % COLORS.length] });
  const form = h('form', { class: 'form', onsubmit: (e) => {
    e.preventDefault();
    if (!name.value.trim()) return;
    const item = { name: name.value.trim(), color: color.value };
    if (!label) send({ action: 'add', item: { id: newKey('k_'), ...item } });
    else {
      const changed = Object.entries(item).filter(([k, v]) => v !== label[k]);
      if (changed.length) send({ action: 'set', item: { id: label.id, ...Object.fromEntries(changed) } });
    }
    m.close();
  } },
  h('div', { class: 'form-row' }, h('label', {}, T('Name'), name), h('label', {}, T('Farbe'), color)),
  h('div', { class: 'form-actions' }, h('button', { type: 'button', class: 'btn', onclick: () => m.close() }, T('Abbrechen')), h('button', { type: 'submit', class: 'btn primary' }, T('Speichern'))));
  const m = modal(label ? T('Label ändern') : T('Neues Label'), form);
  setTimeout(() => name.focus(), 0);
}

export function openLabels() {
  if (!mayManageLabels()) return;
  const box = h('div', { class: 'form' });
  const tool = (icon, label, onclick, o = {}) => h('button', { type: 'button', class: 'icon-btn small', title: label, 'aria-label': label, html: ICONS[icon], onclick, ...o });
  const render = () => {
    const list = commentLabels();
    const key = document.activeElement?.closest?.('[data-key]')?.dataset.key;
    box.replaceChildren(
      h('p', { class: 'muted small' }, T('Sobald es ein Label gibt, können alle, die Kommentare erledigen dürfen, eines je Kommentar setzen und danach filtern. Ohne Label ist die Funktion aus.')),
      list.length ? h('ul', { class: 'config-list label-list' }, list.map((x, i) => h('li', {},
        h('span', { class: 'config-name' }, labelTag(x)),
        tool('chevUp', T`„${x.name}“ nach oben`, () => send({ action: 'move', id: x.id, to: i - 1 }), { disabled: i === 0, 'data-key': x.id + ':up' }),
        tool('chevDown', T`„${x.name}“ nach unten`, () => send({ action: 'move', id: x.id, to: i + 1 }), { disabled: i === list.length - 1, 'data-key': x.id + ':down' }),
        tool('edit', T`„${x.name}“ ändern`, () => edit(x)),
        tool('trash', T`„${x.name}“ löschen`, async () => {
          if (await confirmDialog(T('Label löschen'), T`„${x.name}“ verschwindet von allen Kommentaren. Die Kommentare bleiben.`, T('Löschen'), true)) send({ action: 'remove', id: x.id });
        })))) : h('p', { class: 'muted' }, T('Noch keine Labels.')),
      h('div', { class: 'form-actions' }, h('button', { type: 'button', class: 'btn primary', disabled: list.length >= MAX_LABELS, onclick: () => edit(null) }, T('Neues Label …'))));
    if (key) box.querySelector(`[data-key="${key}"]`)?.focus();
  };
  const watch = (what) => box.isConnected && (what === 'all' || what === 'commentLabels') && render();
  modal(T('Labels für Kommentare'), box, { onClose: () => app.off('session', watch) });
  app.on('session', watch);
  render();
}
