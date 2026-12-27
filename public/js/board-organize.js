// Boards ordnen: Favoriten, Schlagwörter des Boards und Archiv. Genutzt von der Startseite und vom Boardmenü.
import { T, LOCALE } from './i18n.js';
import { h, api, modal, toast, confirmDialog } from './util.js';

const MAX_TAGS = 8;
const MAX_TAG_LENGTH = 30;
const base = (id) => `/api/boards/${encodeURIComponent(id)}`;

// Liefert, ob es geklappt hat
export async function setFavorite(id, on) {
  try {
    await api(`${base(id)}/favorite`, { method: on ? 'PUT' : 'DELETE' });
    toast(on ? T('Zu den Favoriten hinzugefügt') : T('Aus den Favoriten entfernt'));
    return true;
  } catch (e) {
    toast(e.message);
    return false;
  }
}

// note: was die Person vorher wissen sollte
export async function archiveBoard(id, name, note = '') {
  if (!(await confirmDialog(T('Board archivieren'), T`„${name}“ wird für alle schreibgeschützt, auch für dich, und verschwindet aus den normalen Ansichten. Unter „Archiv“ bleibt es für alle mit Zugriff lesbar. Du kannst es jederzeit zurückholen.` + (note && ` ${note}`), T('Archivieren')))) return false;
  try {
    await api(`${base(id)}/archive`, { method: 'POST' });
    toast(T('Board archiviert'));
    return true;
  } catch (e) {
    toast(e.message);
    return false;
  }
}

export async function unarchiveBoard(id) {
  try {
    await api(`${base(id)}/archive`, { method: 'DELETE' });
    toast(T('Board aus dem Archiv zurückgeholt'));
    return true;
  } catch (e) {
    toast(e.message);
    return false;
  }
}

// Schlagwörter aller Boards einer Liste, je Schreibweise einmal, mit Anzahl
export function countTags(boards) {
  const out = new Map();
  for (const b of boards) {
    for (const t of b.tags || []) {
      const key = t.toLowerCase();
      out.set(key, { key, label: out.get(key)?.label || t, n: (out.get(key)?.n || 0) + 1 });
    }
  }
  return [...out.values()].sort((a, b) => a.label.localeCompare(b.label, LOCALE));
}

// Dialog für die Schlagwörter eines Boards. Vorschläge stammen aus der eigenen Board-Übersicht, also nur von Boards, die man selbst sieht.
export function openBoardTags(b, { readOnly = false, onSaved } = {}) {
  if (readOnly) {
    modal(T('Schlagwörter des Boards'), h('div', { class: 'form' }, b.tags.length
      ? h('ul', { class: 'board-tag-list' }, b.tags.map((t) => h('li', { class: 'tag' }, t)))
      : h('p', { class: 'muted' }, T('Dieses Board hat keine Schlagwörter.'))));
    return;
  }
  const input = h('input', { type: 'text', id: 'board-tags-input', value: b.tags.join(', '), placeholder: T('z. B. In Arbeit, Vertraulich'), autocomplete: 'off', 'aria-describedby': 'board-tags-hint' });
  const err = h('div', { class: 'form-error hidden', role: 'alert' });
  const suggestions = h('div', { class: 'tag-chips', role: 'group', 'aria-label': T('Vorschläge aus deinen Boards') });
  const current = () => [...new Map(input.value.split(',').map((t) => t.trim()).filter(Boolean).map((t) => [t.toLowerCase(), t])).values()];
  const fail = (text) => {
    err.textContent = text;
    err.classList.toggle('hidden', !text);
  };
  let known = [];
  const paint = () => {
    const used = new Set(current().map((t) => t.toLowerCase()));
    suggestions.replaceChildren(...known.filter((t) => !used.has(t.key)).slice(0, 20).map((t) => h('button', { type: 'button', class: 'tag-chip', 'aria-label': T`„${t.label}“ hinzufügen`, onclick: () => {
      input.value = [...current(), t.label].join(', ');
      paint();
      input.focus();
    } }, '+ ' + t.label)));
  };
  input.addEventListener('input', () => {
    fail('');
    paint();
  });
  const m = modal(T('Schlagwörter des Boards'), h('form', { class: 'form', onsubmit: async (e) => {
    e.preventDefault();
    const tags = current();
    if (tags.length > MAX_TAGS) return fail(T('Ein Board kann höchstens 8 Schlagwörter haben.'));
    if (tags.some((t) => t.length > MAX_TAG_LENGTH)) return fail(T('Ein Schlagwort darf höchstens 30 Zeichen lang sein.'));
    try {
      const r = await api(`${base(b.id)}/tags`, { method: 'PUT', body: { tags } });
      m.close();
      toast(T('Schlagwörter gespeichert'));
      onSaved && onSaved(r.tags);
    } catch (ex) {
      fail(ex.message);
    }
  } },
  h('label', {}, T`Schlagwörter für „${b.name}“`, input),
  h('p', { class: 'muted small', id: 'board-tags-hint' }, T('Bis zu 8, durch Komma getrennt, je höchstens 30 Zeichen. Sichtbar für alle mit Zugriff auf das Board.')),
  suggestions, err,
  h('div', { class: 'form-actions' }, h('button', { type: 'button', class: 'btn', onclick: () => m.close() }, T('Abbrechen')), h('button', { type: 'submit', class: 'btn primary' }, T('Speichern')))));
  setTimeout(() => input.focus(), 0);
  api('/api/boards', { quiet: true }).then((d) => {
    known = countTags([...d.owned, ...d.shared]);
    paint();
  }).catch(() => {});
}
