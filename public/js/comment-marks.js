// Persönliche Kennzeichen an Kommentaren: angeheftete Threads stehen offen neben ihrem Kommentar, ungelesene tragen einen Punkt.
// Beides sieht nur die Person selbst; gespeichert wird es je Board im Konto (lib/comment-marks.js).
import { T, guestName } from './i18n.js';
import { h, api, toast, messageLabel, ICONS } from './util.js';
import { app, getEl, toScreen, stageRect, isFolded, markDirty, scheduleRender } from './core.js';

let marks = null; // null: noch nicht geladen
let request = 0;

export const marksReady = () => !!marks;
export const isPinned = (id) => !!marks?.pinned.has(id);
export const isUnread = (id) => !!marks?.unread.has(id);

function show(next) {
  const before = marks ? [...marks.unread] : [];
  marks = { pinned: new Set(next.pinned), unread: new Set(next.unread) };
  // Der Punkt am Kommentar gehört zur Zeichnung des Boards
  app.unreadComments = marks.unread;
  [...before, ...marks.unread].forEach(markDirty);
  scheduleRender(true);
  app.emit('commentMarks');
  drawPinned();
}

export async function loadMarks() {
  if (app.guest) return;
  const mine = ++request;
  try {
    const next = await api(`/api/boards/${app.boardId}/comment-marks`, { quiet: true });
    if (mine === request) show(next);
  } catch {
    /* Die Knöpfe erscheinen erst, wenn der Stand bekannt ist */
  }
}

/** change: { pinned } oder { unread } */
export async function setMark(elementId, change) {
  const mine = ++request;
  try {
    const next = await api(`/api/boards/${app.boardId}/comment-marks`, { method: 'PUT', quiet: true, body: { elementId, ...change } });
    if (mine === request) show(next);
    return true;
  } catch (e) {
    toast(e.message, 4000);
    return false;
  }
}

/* ---------------- Angeheftete Threads auf dem Board ---------------- */

const layer = h('div', { id: 'pinned-comments' });
document.body.append(layer);
const cards = new Map(); // Kommentar -> { node, sig }
let openId = null; // Dieser Thread ist gerade ganz geöffnet, seine Karte wäre doppelt

app.on('commentOpen', (id) => {
  openId = id;
  drawPinned();
});

function card(el) {
  const first = el.thread[0], last = el.thread.at(-1);
  const line = (m) => h('div', { class: 'pinned-msg' }, h('b', {}, guestName(m.author)), ' ', messageLabel(m));
  return h('div', { class: 'pinned-comment panel', role: 'group', 'aria-label': T('Angehefteter Kommentar') },
    h('button', { class: 'pinned-open', title: T('Kommentar öffnen'), onclick: () => app.emit('openComment', el.id) },
      line(first), el.thread.length > 2 ? h('div', { class: 'muted small' }, T`${el.thread.length} Beiträge`) : null, last !== first ? line(last) : null),
    h('button', { class: 'icon-btn small', title: T('Nicht mehr anheften'), 'aria-label': T('Nicht mehr anheften'), html: ICONS.close, onclick: () => setMark(el.id, { pinned: false }) }));
}

function drawPinned() {
  const shown = new Set();
  for (const id of marks?.pinned || []) {
    const el = getEl(id);
    if (id === openId || !el || el.type !== 'comment' || !(el.thread || []).length || isFolded(id)) continue;
    shown.add(id);
    const sig = JSON.stringify([el.thread.length, messageLabel(el.thread[0]), messageLabel(el.thread.at(-1))]);
    const old = cards.get(id);
    if (old?.sig === sig) continue;
    old?.node.remove();
    const node = card(el);
    layer.append(node);
    cards.set(id, { node, sig });
  }
  for (const [id, c] of cards) if (!shown.has(id)) {
    c.node.remove();
    cards.delete(id);
  }
  place();
}

function place() {
  if (!cards.size) return;
  const sr = stageRect();
  for (const [id, { node }] of cards) {
    const el = getEl(id);
    if (!el) continue;
    const p = toScreen(el.x, el.y);
    // Außerhalb der Ansicht nicht am Rand stauen
    node.classList.toggle('hidden', p.x < 0 || p.y < 0 || p.x > sr.width || p.y > sr.height);
    node.style.transform = `translate(${Math.round(sr.left + p.x + 42)}px, ${Math.round(sr.top + p.y - 38)}px)`;
  }
}

app.on('render', () => marks?.pinned.size && drawPinned());
app.on('view', place);
app.on('overlay', place);
app.on('loaded', loadMarks);
