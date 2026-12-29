// Umwandeln, Frame aus Elementen, Form in eine Linie einfügen, Inhalte leeren und Hintergrundfarbe des Boards: Menüs und Rückfragen.
// Gerechnet wird in convert.js. Sammelaktionen gelten für die ganze Auswahl oder gar nicht: Ist etwas gesperrt, ändert sich nichts.
import { T } from './i18n.js';
import { h, toast, modal, confirmDialog, PALETTE, boardBackground } from './util.js';
import { app, $, getEl, act, setEl, finishEdit, autoHeight, isLocked, isMindNode, isFolded, insertIntoLine, freeFrameTitle, nextFrameOrder, setBackground, setSelection, narrowSelection, frameAround, inColumn } from './core.js';
import { popover } from './menu.js';
import { colorPanel, buildCtx, typeName } from './ui.js';
import { CONVERTIBLE, FRAMEABLE, convertEl, frameFrom, hasContent, cleared } from './convert.js';
import { SHAPE_PACKS } from './shape-catalog.js';
import { shapeName } from './shapes-panel.js';

const MAX_CLEAR = 1000; // je Auftrag, wie MAX_CLEAR in lib/boards.js
const current = (ids) => ids.map(getEl).filter(Boolean);

// Ganz oder gar nicht: Fehlt inzwischen etwas oder ist es gesperrt, bleibt alles, wie es war
function blocked(ids) {
  const els = current(ids);
  if (els.length === ids.length && !els.some((e) => isLocked(e) || e.hidden)) return false;
  toast(T('Nichts geändert: Mindestens ein ausgewähltes Element ist gesperrt oder nicht mehr da.'), 4000);
  return true;
}

// Was verloren geht, steht in der Rückfrage. Geht nichts verloren, entfällt sie.
const agreed = (lost, title, ok) => (lost.length ? confirmDialog(title, T`Dabei geht verloren: ${[...new Set(lost)].join(', ')}.`, ok) : Promise.resolve(true));

/* ---------------- Umwandeln ---------------- */

const KINDS = () => [['sticky', T('In Notiz umwandeln')], ['shape', T('In Form umwandeln')], ['text', T('In Text umwandeln')], ['card', T('In Karte umwandeln')]];

// Texte bestimmen ihre Höhe selbst. Ausgerichtet wird wie bisher: oben, unten oder um die Mitte.
// Eine neue Karte in einer Statusspalte bekommt deren Status.
function settled(from, el) {
  if (el.type === 'card') return inColumn(el);
  if (el.type !== 'text') return el;
  const next = autoHeight(el), rest = el.h - next.h;
  return { ...next, y: el.y + (from.rotation ? rest / 2 : from.valign === 'top' ? 0 : from.valign === 'bottom' ? rest : rest / 2) };
}

async function convert(ids, to, title) {
  finishEdit();
  if (blocked(ids)) return;
  const change = () => current(ids).filter((e) => e.type !== to).map((e) => ({ e, ...convertEl(e, to, app.toolOpts.stickyColor) }));
  if (!(await agreed(change().flatMap((c) => c.lost), title, T('Umwandeln')))) return;
  // Während der Rückfrage können andere etwas geändert haben: neu lesen, neu prüfen
  if (blocked(ids) || !current(ids).every((e) => CONVERTIBLE.has(e.type))) return;
  const list = change();
  act(() => list.forEach(({ e, el }) => setEl(settled(e, el))));
  setSelection(ids);
  toast(list.length === 1 ? T('1 Element umgewandelt') : T`${list.length} Elemente umgewandelt`);
}

async function toFrames(ids) {
  finishEdit();
  if (blocked(ids)) return;
  const change = () => {
    let order = nextFrameOrder();
    const used = new Set([...app.els.values()].filter((e) => e.type === 'frame').map((f) => f.title));
    return current(ids).map((e) => frameFrom(e, { title: String(e.text || '').trim() ? '' : freeFrameTitle(used.size + 1, used), order: order++ }));
  };
  if (!(await agreed(change().flatMap((c) => c.lost), T('Zu Frame machen'), T('Zu Frame machen')))) return;
  if (blocked(ids) || !current(ids).every((e) => FRAMEABLE.has(e.type))) return;
  const list = change();
  act(() => list.forEach(({ el }) => setEl(el)));
  setSelection(ids);
}

/* ---------------- Auswahl eingrenzen ---------------- */

function kindsOf(sel) {
  const kinds = new Map();
  for (const { id, type } of sel) kinds.set(type, [...(kinds.get(type) || []), id]);
  return [...kinds].sort((a, b) => b[1].length - a[1].length);
}

/* ---------------- Inhalt leeren ---------------- */

const CONTENTS = () => [['text', T('Text')], ['tags', T('Schlagwörter')], ['people', T('Zuständige')], ['dates', T('Termine')], ['reactions', T('Reaktionen')]];

function clearDialog(ids) {
  finishEdit();
  if (blocked(ids)) return;
  const els = current(ids);
  const boxes = CONTENTS().map(([key, label]) => ({ key, label, n: els.filter((e) => hasContent(e, key)).length })).filter((c) => c.n)
    .map((c) => ({ ...c, input: h('input', { type: 'checkbox', name: c.key }) }));
  const ok = h('button', { type: 'submit', class: 'btn primary', disabled: true }, T('Leeren'));
  const form = h('form', { class: 'form clear-content', onchange: () => (ok.disabled = !boxes.some((c) => c.input.checked)), onsubmit: (e) => {
    e.preventDefault();
    const what = boxes.filter((c) => c.input.checked).map((c) => c.key);
    if (!what.length || blocked(ids)) return;
    m.close();
    act(() => {
      for (const el of current(ids)) {
        const next = cleared(el, what);
        if (next !== el) setEl(next);
      }
    });
    // Reaktionen gehören anderen: Der Server entfernt sie, alle oder keine
    const reacted = what.includes('reactions') ? current(ids).filter((el) => hasContent(el, 'reactions')).map((el) => el.id) : [];
    for (let i = 0; i < reacted.length; i += MAX_CLEAR) app.sync.op({ op: 'clearReactions', ids: reacted.slice(i, i + MAX_CLEAR) });
    toast(T('Inhalte geleert'));
    buildCtx();
  } },
  h('p', { class: 'muted' }, els.length === 1 ? T('Was soll aus dem ausgewählten Element entfernt werden?') : T`Was soll aus den ${els.length} ausgewählten Elementen entfernt werden?`),
  boxes.map((c) => h('label', { class: 'check' }, c.input, `${c.label} (${c.n})`)),
  boxes.some((c) => c.key === 'reactions') ? h('p', { class: 'muted small' }, T('Reaktionen lassen sich nicht wiederherstellen, alles andere über „Rückgängig“.')) : null,
  h('div', { class: 'form-actions' }, h('button', { type: 'button', class: 'btn', onclick: () => m.close() }, T('Abbrechen')), ok));
  const m = modal(T('Inhalt leeren'), form);
}

/* ---------------- Menüs ---------------- */

app.on('ctxItems', (items, sel, { locked, one, only }) => {
  const kinds = kindsOf(sel);
  if (kinds.length > 1) items.push({ label: T('Auswahl eingrenzen'), icon: 'select', group: 'arrange', items: () => kinds.map(([type, list]) => ({ label: `${typeName(type)} (${list.length})`, icon: 'select', onClick: () => narrowSelection(list) })) });
  if (!app.viewOnly && sel.some((e) => e.type !== 'comment')) items.push({ label: T('Frame um die Auswahl legen'), icon: 'frame', group: 'arrange', onClick: frameAround });
  if (app.viewOnly || locked || !sel.length) return;
  const ids = sel.map((e) => e.id);
  if (sel.every((e) => CONVERTIBLE.has(e.type) && !e.hidden && !isMindNode(e))) {
    for (const [to, label] of KINDS()) if (only !== to) items.push({ label, icon: to, group: 'format', onClick: () => convert(ids, to, label) });
    if (sel.every((e) => FRAMEABLE.has(e.type) && !e.priv)) items.push({ label: one ? T('Zu Frame machen') : T('Zu Frames machen'), icon: 'frame', group: 'format', onClick: () => toFrames(ids) });
  }
  if (CONTENTS().some(([key]) => sel.some((e) => !e.hidden && hasContent(e, key)))) items.push({ label: T('Inhalt leeren …'), icon: 'close', group: 'actions', onClick: () => clearDialog(ids) });
  if (one?.type === 'connector' && !one.hidden && !isFolded(one.id)) {
    items.push({ label: T('Form einfügen'), icon: 'shape', group: 'actions', onClick: () => {}, items: () => SHAPE_PACKS[0].keys.map((k) => ({ label: shapeName(k), onClick: () => insertIntoLine(one.id, k) })) });
  }
});

/* ---------------- Hintergrundfarbe des Boards ---------------- */

app.on('openBackground', () => {
  const before = boardBackground(app.session);
  let told = false;
  const pick = (c) => {
    setBackground(c === 'transparent' ? null : c);
    // Der Verlauf kennt nur Elemente. Der Weg zurück steht darum in der Meldung.
    if (told) return;
    told = true;
    toast(T('Hintergrundfarbe geändert. Sie gilt für alle auf diesem Board.'), 8000, { label: T('Rückgängig'), onClick: () => setBackground(before) });
  };
  const extra = () => h('button', { type: 'button', class: 'btn small', id: 'board-color-reset', onclick: () => pick('transparent') }, T('Zurück zum Standard'));
  setTimeout(() => popover($('#btn-board-menu'), colorPanel(before || '#ffffff', T('Hintergrundfarbe des Boards'), PALETTE.filter((c) => c !== 'transparent'), pick, extra), { placement: 'bottom' }), 0);
});
