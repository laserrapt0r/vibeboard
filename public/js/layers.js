// Panel „Ebenen“ und das Verschieben der Auswahl. Namen, Reihenfolge und Sperre gelten für alle, das Ausblenden nur für die eigene Ansicht.
import { T } from './i18n.js';
import { h, toast, confirmDialog, promptDialog, throttle, ICONS } from './util.js';
import { app, BASE_LAYER, layerOf, layerShown, showLayer, getActiveLayer, setActiveLayer, moveToLayer, selectedEls, isLocked } from './core.js';
import { currentSidePanel, renderSidePanel, showSidePanel, menu } from './ui.js';
import { newKey } from './card-fields.js';

const MAX_LAYERS = 30, MAX_NAME = 60;
const layers = () => app.session.layers || [];
const send = (op) => app.sync.op({ op: 'layers', ...op });

async function addLayer() {
  if (layers().length >= MAX_LAYERS) return toast(T`Höchstens ${MAX_LAYERS} Ebenen`);
  const name = (await promptDialog(T('Neue Ebene'), T('Name'), T`Ebene ${layers().length + 1}`))?.trim().slice(0, MAX_NAME);
  if (name) send({ action: 'set', item: { id: newKey('l_'), name, locked: false } });
}

async function renameLayer(l) {
  const name = (await promptDialog(T('Ebene umbenennen'), T('Name'), l.name))?.trim().slice(0, MAX_NAME);
  const now = layers().find((x) => x.id === l.id);
  if (name && now) send({ action: 'set', item: { ...now, name } });
}

async function removeLayer(l) {
  if (await confirmDialog(T('Ebene löschen'), T`Die Ebene „${l.name}“ verschwindet für alle. Ihre Inhalte bleiben und liegen dann in der Grundebene.`, T('Löschen'), true)) send({ action: 'remove', id: l.id });
}

const moveItems = () => {
  const go = (id, name) => () => {
    const n = moveToLayer(id);
    if (n) toast(n === 1 ? T`1 Element liegt jetzt auf „${name}“` : T`${n} Elemente liegen jetzt auf „${name}“`, 2500);
  };
  return [...layers()].reverse().map((l) => ({ label: l.name, icon: l.locked ? 'lock' : 'layers', disabled: l.locked, onClick: go(l.id, l.name) }))
    .concat({ label: T('Grundebene'), icon: 'layers', onClick: go(null, T('Grundebene')) });
};

app.on('ctxItems', (items, sel, { locked }) => {
  if (app.viewOnly || locked || !layers().length || !sel.some((e) => e.type !== 'comment')) return;
  items.push({ label: T('Auf Ebene verschieben'), icon: 'layers', group: 'arrange', onClick: (anchor) => menu(anchor, [{ header: T('Auf Ebene verschieben') }, ...moveItems()]) });
});

app.on('renderPanel', (kind, side, close) => {
  if (kind !== 'layers') return;
  const list = layers();
  const count = new Map();
  for (const el of app.els.values()) {
    if (el.type === 'comment') continue;
    const k = layerOf(el)?.id || BASE_LAYER;
    count.set(k, (count.get(k) || 0) + 1);
  }
  const edit = !app.viewOnly;
  const active = getActiveLayer();
  const btn = (icon, label, onclick, o = {}) => h('button', { type: 'button', class: 'icon-btn small', title: label, 'aria-label': label, html: ICONS[icon], onclick, ...o });
  const row = (l, i) => {
    const key = l ? l.id : BASE_LAYER, name = l ? l.name : T('Grundebene');
    const shown = layerShown(key), current = edit && active === (l ? l.id : null);
    const label = h('span', { class: 'config-name' }, name, h('small', { class: 'muted' }, count.get(key) === 1 ? T('1 Element') : T`${count.get(key) || 0} Elemente`, current && list.length ? T(' · Neues landet hier') : ''));
    return h('li', { class: (current ? 'active' : '') + (shown ? '' : ' off') },
      btn(shown ? 'eye' : 'eyeOff', shown ? T`„${name}“ in meiner Ansicht ausblenden` : T`„${name}“ in meiner Ansicht einblenden`, () => showLayer(key, !shown), { 'data-key': key + ':eye', 'aria-pressed': String(!shown) }),
      edit ? h('button', { type: 'button', class: 'config-pick', disabled: !!l?.locked, title: T('Neues auf dieser Ebene anlegen'), 'data-key': key + ':pick', 'aria-pressed': String(current), onclick: () => setActiveLayer(l ? l.id : null) }, label) : label,
      l && (edit || l.locked) ? btn(l.locked ? 'lock' : 'unlock', l.locked ? T`„${name}“ für alle entsperren` : T`„${name}“ für alle sperren`, () => send({ action: 'set', item: { ...l, locked: !l.locked } }), { 'data-key': key + ':lock', disabled: !edit, 'aria-pressed': String(l.locked), class: 'icon-btn small' + (l.locked ? ' active' : '') }) : null,
      l && edit ? [
        btn('chevUp', T`„${name}“ nach oben`, () => send({ action: 'move', id: l.id, to: i + 1 }), { 'data-key': key + ':up', disabled: i === list.length - 1 }),
        btn('chevDown', T`„${name}“ nach unten`, () => send({ action: 'move', id: l.id, to: i - 1 }), { 'data-key': key + ':down', disabled: i === 0 }),
        btn('more', T`Mehr zu „${name}“`, (e) => menu(e.currentTarget, [
          { label: T('Umbenennen …'), icon: 'edit', onClick: () => renameLayer(l) },
          { label: T('Auswahl hierher verschieben'), icon: 'layers', disabled: l.locked || !selectedEls().some((x) => x.type !== 'comment' && !isLocked(x)), onClick: () => moveToLayer(l.id) },
          { label: T('Ebene löschen …'), icon: 'trash', danger: true, onClick: () => removeLayer(l) },
        ]), { 'data-key': key + ':more', 'aria-haspopup': 'menu' }),
      ] : null);
  };
  side.append(h('div', { class: 'side-head' }, h('h3', {}, T('Ebenen')), h('span', { class: 'spacer' }), close));
  if (edit) side.append(h('div', { class: 'side-actions' }, h('button', { class: 'btn small', onclick: addLayer }, h('span', { html: ICONS.plus }), T('Ebene'))));
  side.append(h('ul', { class: 'config-list layer-list' }, list.map((l, i) => row(l, i)).reverse(), row(null, -1)),
    h('p', { class: 'muted small pad' }, T('Oben in der Liste liegt vorn. Frames liegen immer hinter den Inhalten, Kommentare immer davor. Sperren gilt für alle. Ausblenden gilt nur für deine Ansicht und schützt nichts: Andere sehen den Inhalt weiter. Um etwas vor anderen zu verbergen, gibt es verborgene Bereiche an Frames.')));
});

const refresh = () => {
  if (currentSidePanel() !== 'layers') return;
  const key = document.activeElement?.dataset?.key;
  renderSidePanel();
  if (key) document.querySelector(`#sidepanel [data-key="${key}"]`)?.focus();
};
app.on('layers', refresh);
app.on('render', throttle(() => currentSidePanel() === 'layers' && !document.querySelector('.menu') && signature() !== drawn && refresh(), 700));

// Nur neu aufbauen, wenn sich an den Zahlen etwas geändert hat: Sonst verlöre ein Knopf den Klick, der gerade läuft
let drawn = '';
function signature() {
  const n = {};
  for (const el of app.els.values()) if (el.type !== 'comment') n[layerOf(el)?.id || BASE_LAYER] = (n[layerOf(el)?.id || BASE_LAYER] || 0) + 1;
  return JSON.stringify([n, app.viewOnly]);
}
app.on('renderPanel', (kind) => {
  if (kind === 'layers') drawn = signature();
});

export const openLayers = () => showSidePanel('layers');
