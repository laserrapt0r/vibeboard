// Hand heben: flüchtiges Handzeichen aller Teilnehmenden, auch von Betrachtern und Gästen. Der Server führt Stand und Reihenfolge
// (setHand in lib/boards.js). Eine Hand gehört der Person, nicht dem Fenster.
import { T } from './i18n.js';
import { h, api, toast, initials, ICONS } from './util.js';
import { app } from './core.js';

const panel = h('section', { id: 'hands-panel', class: 'panel hidden', 'aria-label': T('Gehobene Hände') });
document.body.append(panel);
const myId = () => String(app.user.id);

/** Gehobene Hände in der Reihenfolge des Meldens, je Person einmal */
export function handQueue() {
  const people = new Map();
  if (app.hand) people.set(myId(), { userId: myId(), name: app.user.name, color: app.user.color, hand: app.hand, me: true });
  for (const p of app.peers.values()) if (p.hand && !people.has(String(p.userId))) people.set(String(p.userId), { userId: String(p.userId), name: p.name, color: p.color, hand: p.hand });
  return [...people.values()].sort((a, b) => a.hand - b.hand);
}

async function sendHand(data) {
  try {
    await api(`/api/boards/${app.boardId}/signal`, { method: 'POST', quiet: true, body: { clientId: app.sync.clientId, kind: 'hand', data } });
  } catch (e) {
    toast(e instanceof TypeError ? T('Keine Verbindung zum Server') : e.message, 4000);
  }
}

export const toggleHand = () => sendHand({ up: !app.hand });
export const lowerHand = (userId) => sendHand({ userId: String(userId) });
export const handLabel = () => (app.hand ? T('Hand senken') : T('Hand heben'));

// Wer leitet oder gerade präsentiert, sieht die Reihenfolge als Liste. Allen anderen genügt das Zeichen am Avatar.
const presentingSelf = () => document.body.classList.contains('presenting') && !document.body.classList.contains('audience');
const showsList = () => !!app.isFacilitator || presentingSelf();

function paintButton() {
  const b = document.getElementById('btn-hand');
  if (!b) return;
  b.classList.toggle('active', !!app.hand);
  b.setAttribute('aria-pressed', String(!!app.hand));
  b.dataset.tip = handLabel();
}

let drawn = '';
function paint() {
  paintButton();
  const list = showsList() ? handQueue() : [];
  const sig = JSON.stringify([list, !!app.isFacilitator]);
  if (sig === drawn) return;
  drawn = sig;
  const focused = panel.contains(document.activeElement);
  panel.classList.toggle('hidden', !list.length);
  panel.replaceChildren();
  if (!list.length) return;
  panel.append(h('div', { class: 'hands-head' }, h('b', {}, T('Gehobene Hände')), h('span', { class: 'spacer' }),
    app.isFacilitator && list.length > 1 ? h('button', { class: 'btn small', onclick: () => sendHand({ all: true }) }, T('Alle senken')) : null));
  panel.append(h('ol', { class: 'hands-list' }, list.map((p, i) => h('li', {},
    h('span', { class: 'hands-no', 'aria-hidden': 'true' }, i + 1),
    h('span', { class: 'avatar xs', style: { background: p.color }, 'aria-hidden': 'true' }, initials(p.name)),
    h('span', { class: 'hands-name' }, p.me ? p.name + T(' (du)') : p.name),
    app.isFacilitator || p.me ? h('button', { class: 'icon-btn small', title: p.me ? T('Hand senken') : T`Hand von ${p.name} senken`, html: ICONS.close, onclick: () => (p.me ? sendHand({ up: false }) : lowerHand(p.userId)) }) : null))));
  if (focused) panel.querySelector('button')?.focus();
}

for (const ev of ['peers', 'moderation', 'session', 'presenting']) app.on(ev, paint);

// Meldung des Servers: collab.js hat den Stand schon übernommen
app.on('hand', (msg) => {
  const mine = msg.userId === myId();
  if (mine && msg.lowered) return toast(T('Deine Hand wurde gesenkt.'), 4000);
  if (!msg.hand || mine || !showsList()) return;
  const p = [...app.peers.values()].find((x) => String(x.userId) === msg.userId);
  if (p) toast(T`${p.name} hebt die Hand`, 4000);
});

app.on('buildCollabTools', (box) => {
  box.append(h('button', { class: 'icon-btn', id: 'btn-hand', 'aria-label': T('Hand heben'), 'data-tip': T('Hand heben'), 'aria-pressed': 'false', html: ICONS.handUp, onclick: toggleHand }));
});
