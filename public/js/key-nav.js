// Mit der Tastatur von Element zu Element: zum Nachbarn, in Leserichtung, in Frames hinein und hinaus, dazu ein Überblick.
// Ausgewählt wird wie mit der Maus, die Ansage übernimmt selectionAnnouncer in ui.js.
import { T } from './i18n.js';
import { toast } from './util.js';
import { app, stage, getEl, bounds, setSelection, reveal, viewCenter, isFolded, selectionBounds } from './core.js';
import { inOrder } from './text-export.js';
import { neighbour } from './spatial.js';
import { elementLabel } from './ui.js';

let last = null; // zuletzt angesprungen: In einer Gruppe geht es von diesem Element aus weiter

const usable = (el) => !el.hidden && !el.draft && !isFolded(el.id) && !(el.type === 'comment' && el.resolved && app.settings.hideResolved);
const reading = () => inOrder([...app.els.values()].filter(usable));

function current(order) {
  const id = app.sel.has(last) ? last : [...app.sel][0];
  return order.find((o) => o.el.id === id) || null;
}

function go(el) {
  last = el.id;
  setSelection([el.id]);
  reveal(bounds(el));
  stage.focus({ preventScroll: true });
}

const none = (msg) => toast(msg, 1500);

// Zum Nachbarn in dieser Richtung: erst unter den Elementen desselben Frames, sonst über seinen Rand hinaus
function step(dir) {
  const order = reading();
  const items = order.filter(({ el }) => el.type !== 'connector' && el.type !== 'comment');
  if (!items.length) return none(T('Dieses Board ist noch leer.'));
  const from = current(order);
  if (!from) return nearest(items);
  let at = from.el, area = app.sel.size > 1 ? selectionBounds() : bounds(at), frame = from.frame;
  for (let depth = 0; depth < 50; depth++) {
    const list = items.filter((o) => (o.frame?.id ?? null) === (frame?.id ?? null) && o.el.id !== at.id && !app.sel.has(o.el.id));
    const hit = neighbour(area, list.map((o) => ({ ...bounds(o.el), id: o.el.id })), dir);
    if (hit) return go(getEl(hit.id));
    const up = frame && items.find((o) => o.el.id === frame.id);
    if (!up) break;
    [at, area, frame] = [up.el, bounds(up.el), up.frame];
  }
  none(T('In dieser Richtung liegt nichts mehr.'));
}

// Ohne Auswahl beginnt es bei dem, was der Mitte der Ansicht am nächsten liegt
function nearest(items) {
  const c = viewCenter();
  const far = ({ el }) => {
    const b = bounds(el);
    return Math.hypot(b.x + b.w / 2 - c.x, b.y + b.h / 2 - c.y);
  };
  go(items.reduce((a, b) => (far(b) < far(a) ? b : a)).el);
}

function read(by) {
  const order = reading();
  if (!order.length) return none(T('Dieses Board ist noch leer.'));
  const from = current(order);
  let i = from ? order.indexOf(from) + by : by > 0 ? 0 : order.length - 1;
  while (order[i] && app.sel.has(order[i].el.id)) i += by; // Gruppen sind als Ganzes gewählt
  if (!order[i]) return none(by > 0 ? T('Das war das letzte Element.') : T('Das war das erste Element.'));
  go(order[i].el);
}

function enter() {
  const order = reading();
  const from = current(order);
  if (from?.el.type !== 'frame') return none(T('Wähle zuerst einen Frame aus.'));
  const inside = order.find((o) => o.frame?.id === from.el.id);
  if (inside) go(inside.el);
  else none(T('Dieser Frame ist leer.'));
}

function leave() {
  const from = current(reading());
  if (from?.frame) go(getEl(from.frame.id));
  else none(T('Dieses Element liegt in keinem Frame.'));
}

/** Was auf dem Board liegt und wo die Auswahl steht, in einem Satz je Angabe */
export function boardSummary() {
  const order = reading();
  if (!order.length) return T('Dieses Board ist noch leer.');
  const counts = new Map();
  for (const { el } of order) counts.set(elementLabel(el), (counts.get(elementLabel(el)) || 0) + 1);
  const kinds = [...counts].sort((a, b) => b[1] - a[1]).map(([k, n]) => `${k}: ${n}`).join(', ');
  const from = current(order);
  return `${T`Auf diesem Board: ${kinds}.`}${from ? ` ${T`Ausgewählt ist Element ${order.indexOf(from) + 1} von ${order.length}.`}` : ''}`;
}

app.on('key', (e) => {
  if (document.body.classList.contains('presenting')) return;
  const mod = e.ctrlKey || e.metaKey;
  const dir = { ArrowLeft: 'left', ArrowRight: 'right', ArrowUp: 'up', ArrowDown: 'down' }[e.key];
  let run = null;
  if (mod && !e.altKey && !e.shiftKey && dir) run = () => step(dir);
  else if (e.altKey && !mod && !e.shiftKey && (e.key === 'PageDown' || e.key === 'PageUp')) run = () => read(e.key === 'PageDown' ? 1 : -1);
  else if (e.altKey && !mod && e.key === 'Enter') run = e.shiftKey ? leave : enter;
  else if (e.altKey && !mod && !e.shiftKey && e.code === 'KeyI') run = () => toast(boardSummary(), 9000);
  if (!run) return;
  e.preventDefault();
  run();
});
