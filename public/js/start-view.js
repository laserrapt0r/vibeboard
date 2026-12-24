// Standardansicht des Boards: Wer es verwaltet, legt fest, womit es sich bei jedem Öffnen zeigt, auch als Fokus nur mit diesem Inhalt.
// Der Fokus ist eine Anzeige und kein Zugriffsschutz: Jede Person beendet ihn mit einem Klick und sieht dann alles, was ihre Rechte erlauben.
import { T } from './i18n.js';
import { h, modal, toast } from './util.js';
import { app, frames, getEl, openedAt, visibleRect } from './core.js';
import { focusFrame } from './collab.js';
import { goToStart, showSidePanel } from './ui.js';

const CARD_VIEWS = [['kanban', T('Kanban')], ['timeline', T('Zeitleiste')], ['matrix', T('Matrix')]];
const isCards = (v) => CARD_VIEWS.some(([id]) => id === v);
const usable = (f) => f?.type === 'frame' && f.kind !== 'topic' && !f.hidden;

// Zeigen, was festgelegt ist. Gibt es das Ziel für diese Person nicht (mehr), öffnet sich das Board wie sonst, und zwar ohne Hinweis:
// Ob etwas gelöscht, privat oder verborgen ist, geht aus nichts hervor.
function show(v) {
  if (v.view === 'outline') return frames().length ? showSidePanel('frames') : undefined;
  if (isCards(v.view)) return [...app.els.values()].some((e) => e.type === 'card' && !e.hidden) ? app.emit('openCardViews', { view: v.view, focus: !!v.focus }) : undefined;
  if (!v.frame || !usable(getEl(v.frame))) return undefined;
  return v.focus ? focusFrame(getEl(v.frame)) : goToStart();
}

let opened = false;
app.on('loaded', () => {
  if (opened) return;
  opened = true;
  const v = app.session.startView;
  // Ein Link auf etwas Bestimmtes, eine laufende Präsentation oder die eigene Gruppe gehen vor
  if (!v || (!v.view && !v.focus) || openedAt || app.session.presentation?.active || app.session.breakout?.mine) return;
  requestAnimationFrame(() => show(v));
});
app.on('showStartView', () => app.session.startView && show(app.session.startView));

app.on('openStartView', () => {
  if (app.realRole !== 'owner' || app.viewOnly) return;
  const cur = app.session.startView, area = visibleRect();
  const list = frames().filter((f) => usable(f) && !f.priv);
  const kept = !!cur && !cur.view && !cur.frame;
  const now = !cur ? 'board' : cur.view || (cur.frame ? 'frame' : 'kept');
  const options = [['board', T('Ganzes Board')], ...(kept ? [['kept', T('Bisheriger Ausschnitt')]] : []), ['area', T('Aktueller Ausschnitt')], ...(list.length ? [['frame', T('Ein Frame')]] : []), ...CARD_VIEWS, ['outline', T('Gliederung (Panel „Frames“)')]];
  const what = h('select', { id: 'start-what', onchange: update }, options.map(([id, label]) => h('option', { value: id, selected: id === now }, label)));
  const frame = h('select', { id: 'start-frame' }, list.map((f) => h('option', { value: f.id, selected: f.id === cur?.frame }, f.title || T('Frame ohne Titel'))));
  const focus = h('input', { type: 'checkbox', id: 'start-focus', checked: !!cur?.focus });
  const frameRow = h('label', {}, T('Frame'), frame), focusRow = h('label', { class: 'check' }, focus, T('Als Fokus öffnen: nur dieser Inhalt, bis jemand das ganze Board öffnet'));
  const hint = h('p', { class: 'muted small' }, T('Der Fokus ist nur eine Anzeige und kein Zugriffsschutz. Alle können ihn beenden und sehen dann das ganze Board. Was nicht alle sehen sollen, gehört in einen verborgenen Bereich oder auf ein eigenes Board.'));
  const canFocus = () => what.value === 'frame' || isCards(what.value);
  function update() {
    frameRow.classList.toggle('hidden', what.value !== 'frame');
    for (const row of [focusRow, hint]) row.classList.toggle('hidden', !canFocus());
  }
  function chosen() {
    const extra = canFocus() && focus.checked ? { focus: true } : {};
    if (what.value === 'board') return null;
    if (what.value === 'kept') return cur;
    if (what.value === 'area') return { x: area.x, y: area.y, w: area.w, h: area.h };
    return what.value === 'frame' ? { frame: frame.value, ...extra } : { view: what.value, ...extra };
  }
  const m = modal(T('Standardansicht'), h('form', { class: 'form', onsubmit: (e) => {
    e.preventDefault();
    const next = chosen();
    app.sync.op({ op: 'startView', startView: next });
    m.close();
    toast(next ? T('Standardansicht festgelegt') : T('Das Board öffnet sich wieder ganz normal'));
  } },
  h('label', {}, T('Das Board öffnet sich mit'), what), frameRow, focusRow, hint,
  h('p', { class: 'muted small' }, T('Ansichten und Fokus gelten bei jedem Öffnen, ein Frame oder Ausschnitt nur beim ersten Mal. Links auf ein bestimmtes Element gehen immer vor.')),
  h('div', { class: 'form-actions' }, h('button', { type: 'button', class: 'btn', onclick: () => m.close() }, T('Abbrechen')), h('button', { type: 'submit', class: 'btn primary' }, T('Speichern')))));
  update();
});
