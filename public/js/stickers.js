// Interaktive Sticker (wechseln beim Anklicken zwischen festen Zuständen) und Notizstapel
import { T } from './i18n.js';
import { h, modal, toast, confirmDialog } from './util.js';
import { app, getEl, act, updateEl, takeNote, isLocked, refuseEdit } from './core.js';
import { closePop } from './ui.js';
import { stickerStates } from './render.js';
import { isFacilitator } from './moderation.js';

/* ---------------- Interaktive Sticker ---------------- */

export const mayTap = (el) => !el.hidden && !app.archived && (el.tapAll ? app.canComment : !app.viewOnly)
  && (app.isFacilitator || !(el.modLock || (app.session.moderation?.active && app.session.moderation.editLock))); // Sperren der Moderation gelten auch für freigegebene

function tap(id) {
  const el = getEl(id);
  const states = el && stickerStates(el);
  if (!states || !mayTap(el)) return false;
  const to = states[(states.indexOf(el.char) + 1) % states.length];
  // Der Server verteilt den neuen Stand an alle, auch hierher
  app.sync.op({ op: 'sticker', id, to });
  return to;
}
app.on('tapSticker', tap);

// Mit der Tastatur: Enter am ausgewählten Sticker. Der neue Zustand wird angesagt.
app.on('key', (e) => {
  if (e.key !== 'Enter' || e.ctrlKey || e.metaKey || e.altKey || e.shiftKey || app.sel.size !== 1 || app.tool !== 'select') return;
  const el = getEl([...app.sel][0]);
  if (el?.stack && !app.notesOpen && !app.viewOnly) return; // Enter beschriftet den Stapel
  if (el?.type !== 'emoji' || !stickerStates(el)) return;
  const to = tap(el.id);
  if (!to) return;
  e.preventDefault();
  toast(T`Sticker: ${to}`, 1500);
});

const SETS = () => [
  [['⬜', '👍', '👎'], T('Offen, Zustimmung, Ablehnung')],
  [['⬜', '✅', '❌'], T('Offen, erledigt, verworfen')],
  [['🔴', '🟡', '🟢'], T('Ampel')],
  [['⬜', '✅'], T('Kontrollkästchen')],
];

function openStates(el) {
  let states = stickerStates(el) || SETS()[0][0];
  const same = (a) => a.join(' ') === states.join(' ');
  const own = h('input', { type: 'text', maxlength: 120, value: states.join(' '), 'data-key': 'states', oninput: () => {
    states = own.value.split(/\s+/).filter(Boolean);
    mark();
  } });
  const sets = SETS().map(([list, label]) => h('button', { type: 'button', class: 'btn small', onclick: () => {
    states = list;
    own.value = list.join(' ');
    mark();
  } }, `${list.join(' ')} ${label}`));
  const mark = () => sets.forEach((b, i) => b.setAttribute('aria-pressed', String(same(SETS()[i][0]))));
  mark();
  // Während einer Moderation entscheidet nur sie, was Kommentierende dürfen (prüft auch der Server)
  const fixed = !!app.session.moderation?.active && !isFacilitator();
  const all = h('input', { type: 'checkbox', checked: !!el.tapAll, disabled: fixed, 'data-key': 'tapAll' });
  const m = modal(T('Zustände des Stickers'), h('form', { class: 'form', onsubmit: (e) => {
    e.preventDefault();
    const list = [...new Set(states)];
    if (list.length < 2 || list.length > 6 || list.some((s) => s.length > 16)) return toast(T('Gib zwei bis sechs verschiedene Zeichen an, getrennt durch Leerzeichen'));
    const cur = getEl(el.id);
    if (refuseEdit(cur)) return;
    act(() => updateEl(el.id, { states: list, char: list.includes(cur.char) ? cur.char : list[0], tapAll: all.checked || undefined }));
    m.close();
    toast(T('Ein Klick auf den Sticker schaltet jetzt weiter'), 3000);
  } },
  h('p', { class: 'muted' }, T('Der Sticker wechselt bei jedem Klick zum nächsten Zustand, für alle sichtbar.')),
  h('div', { class: 'row wrap' }, sets),
  h('label', {}, T('Zustände (zwei bis sechs, getrennt durch Leerzeichen)'), own),
  h('label', { class: 'check' }, all, T('Auch Personen, die nur kommentieren dürfen, können ihn weiterschalten')),
  h('div', { class: 'form-actions' },
    h('button', { type: 'button', class: 'btn', onclick: () => m.close() }, T('Abbrechen')),
    h('button', { type: 'submit', class: 'btn primary' }, T('Übernehmen')))));
}

/* ---------------- Notizstapel ---------------- */

app.on('ctxItems', (items, sel, { one, locked }) => {
  if (app.viewOnly || !one) return;
  if (one.type === 'emoji' && !locked) {
    items.push({ label: T('Zustände zum Anklicken …'), icon: 'emoji', group: 'format', onClick: () => {
      closePop();
      openStates(getEl(one.id) || one);
    } });
    if (one.states) items.push({ label: T('Zustände entfernen'), icon: 'close', group: 'format', onClick: () => act(() => updateEl(one.id, { states: undefined, tapAll: undefined })) });
  }
  if (one.type !== 'sticky') return;
  if (one.stack) items.push({ label: T('Notiz abziehen'), icon: 'plus', primary: true, onClick: () => takeNote(one.id) });
  if (!isLocked(one) && !one.priv) {
    items.push({ label: one.stack ? T('Stapel in eine Notiz umwandeln') : T('Zu Notizstapel machen'), icon: 'sticky', group: 'format', onClick: async () => {
      if (!one.stack && one.back) {
        if (!(await confirmDialog(T('Zu Notizstapel machen?'), T('Ein Stapel hat keine Rückseite. Der Text auf der Rückseite geht verloren.'), T('Umwandeln'), true))) return;
        const now = getEl(one.id);
        if (!now || app.viewOnly || isLocked(now)) return;
      }
      act(() => updateEl(one.id, { stack: one.stack ? undefined : true }));
      if (!one.stack) toast(T('Andere ziehen jetzt vom Stapel einzelne Notizen in dieser Farbe und Größe ab'), 4000);
    } });
  }
});
