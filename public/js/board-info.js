// Dialog für Symbol, Beschreibung und Status eines Boards. Genutzt von der Startseite und vom Boardmenü.
import { T } from './i18n.js';
import { h, api, modal, toast } from './util.js';
import { STATUS, statusOf } from './board-status.js';

const MAX_DESCRIPTION = 300; // gleicher Wert in lib/board-info.js
const ICON_CHOICES = ['📌', '🚀', '💡', '🎯', '📅', '📊', '🧩', '🛠️', '🎨', '📚', '🔬', '🏁'];

export const statusTag = (v, attrs = {}) => (statusOf(v) ? h('span', { class: 'tag status-tag', 'data-status': v, title: T('Status'), ...attrs }, h('span', { class: 'status-dot', style: { background: STATUS[v][1] }, 'aria-hidden': 'true' }), STATUS[v][0]) : null);

export function openBoardInfo(b, { readOnly = false, onSaved } = {}) {
  if (readOnly) {
    modal(T('Beschreibung und Status'), h('div', { class: 'form' }, h('p', {}, b.icon ? `${b.icon} ` : '', h('b', {}, b.name)), statusTag(b.status),
      h('p', { class: b.description ? '' : 'muted' }, b.description || T('Dieses Board hat keine Beschreibung.'))));
    return;
  }
  const icon = h('input', { type: 'text', id: 'board-info-icon', value: b.icon || '', maxlength: 40, autocomplete: 'off', class: 'icon-field', placeholder: T('Emoji') });
  const text = h('textarea', { id: 'board-info-text', rows: 3, maxlength: MAX_DESCRIPTION, placeholder: T('Worum geht es auf diesem Board?') }, b.description || '');
  const status = h('select', { id: 'board-info-status' }, h('option', { value: '' }, T('Kein Status')), Object.entries(STATUS).map(([v, [label]]) => h('option', { value: v, selected: v === b.status }, label)));
  const err = h('div', { class: 'form-error hidden', role: 'alert' });
  const m = modal(T('Beschreibung und Status'), h('form', { class: 'form', onsubmit: async (e) => {
    e.preventDefault();
    err.classList.add('hidden');
    // Nur Geändertes: Was jemand anderes in der Zwischenzeit gesetzt hat, bleibt stehen
    const body = {};
    if (icon.value.trim() !== (b.icon || '')) body.icon = icon.value.trim();
    if (text.value.trim() !== (b.description || '')) body.description = text.value;
    if ((status.value || null) !== (b.status || null)) body.status = status.value || null;
    try {
      if (Object.keys(body).length) {
        await api('/api/boards/' + encodeURIComponent(b.id), { method: 'PATCH', body });
        toast(T('Gespeichert'));
      }
      m.close();
      onSaved?.();
    } catch (ex) {
      err.textContent = ex.message;
      err.classList.remove('hidden');
    }
  } },
  h('label', {}, T('Symbol'), icon),
  h('div', { class: 'tag-chips', role: 'group', 'aria-label': T('Vorschläge') }, ICON_CHOICES.map((c) => h('button', { type: 'button', class: 'tag-chip', onclick: () => (icon.value = c) }, c))),
  h('label', {}, T('Beschreibung'), text),
  h('label', {}, T('Status'), status),
  h('p', { class: 'muted small' }, T('Alle mit Zugriff auf das Board sehen diese Angaben. Der Status ist nur ein Etikett, an den Rechten ändert er nichts.')), err,
  h('div', { class: 'form-actions' }, h('button', { type: 'button', class: 'btn', onclick: () => m.close() }, T('Abbrechen')), h('button', { type: 'submit', class: 'btn primary' }, T('Speichern')))));
}
