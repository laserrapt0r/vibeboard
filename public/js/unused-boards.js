// Übersicht: eigene Boards, die zum Aufräumen vorgemerkt sind (lib/board-cleanup.js), mit „Behalten“
import { T, LOCALE } from './i18n.js';
import { h, api, toast, relTime } from './util.js';

const MAX = 100; // wie MAX in lib/board-bulk.js
const day = (t) => new Date(t).toLocaleDateString(LOCALE, { dateStyle: 'medium' });

let found = { boards: [] }, known = false, busy = false, asked = 0, shown = 0;
export const unusedCount = () => found.boards.length;
export const unusedKnown = () => known;

/** opened: Die Person hat die Liste vor sich. Der Server vermerkt damit, dass die Ankündigung ankam. */
export async function loadUnused(opened, quiet) {
  const mine = ++asked;
  const got = await api('/api/cleanup/mine' + (opened ? '?opened=1' : ''), { quiet });
  if (mine < shown) return; // Eine neuere Antwort war schneller
  shown = mine;
  found = got;
  known = true;
}

const buttons = () => [...document.querySelectorAll('#dash-unused [data-focus^="keep:"]')];

async function keep(ids, redraw, reload) {
  if (busy) return;
  busy = true;
  const at = Math.max(0, buttons().findIndex((b) => b.dataset.focus === 'keep:' + ids[0]));
  redraw();
  let done = 0, why = '';
  try {
    for (let i = 0; i < ids.length; i += MAX) {
      const r = await api('/api/boards/bulk', { method: 'POST', body: { ids: ids.slice(i, i + MAX), action: 'keep', partial: true } });
      done += r.done.length;
      why = why || r.refused[0]?.error || '';
    }
  } catch (e) {
    why = e.message;
  }
  busy = false;
  if (why) toast(T(why), 6000);
  else toast(done === 1 ? T('Das Board bleibt, wo es ist.') : T`${done} Boards bleiben, wo sie sind.`);
  await reload();
  // Der Knopf ist mit seinem Board verschwunden: weiter beim nächsten, das an seine Stelle rückt
  const left = buttons();
  if (document.activeElement === document.body) (left[Math.min(at, left.length - 1)] || document.getElementById('dash-main')).focus({ preventScroll: true });
}

/** redraw: neu zeichnen, reload: neu laden und zeichnen */
export function drawUnused(box, { redraw, reload }) {
  const { boards, action, trashDays } = found, trash = action === 'trash';
  if (!boards.length) return box.replaceChildren(h('div', { class: 'dash-empty' }, T('Keines deiner Boards ist zum Aufräumen vorgemerkt.')));
  const card = (b) => {
    const url = '/board/' + b.id;
    const thumb = h('div', { class: 'board-thumb' }, b.hasThumb ? h('img', { src: `/api/boards/${b.id}/thumb?t=${b.usedAt}`, alt: '', loading: 'lazy' }) : h('div', { class: 'board-thumb-empty' }, '🗒️'));
    return h('div', { class: 'board-card trashed', 'data-board': b.id }, thumb,
      h('div', { class: 'board-info' },
        h('div', { class: 'board-name' }, h('a', { href: url, 'data-focus': 'unused:' + b.id }, b.name)),
        h('div', { class: 'board-meta' }, T`zuletzt benutzt ${relTime(b.usedAt)}`),
        h('div', { class: 'board-meta' }, trash ? T`kommt ab ${day(b.movesAt)} in den Papierkorb` : T`kommt ab ${day(b.movesAt)} ins Archiv`),
        trash && !b.own ? h('div', { class: 'board-meta' }, T('Zurückholen kann es dort nur der Besitzer.')) : null,
        h('div', { class: 'row', style: { marginTop: '8px' } },
          h('button', { class: 'btn small primary', disabled: busy, 'data-focus': 'keep:' + b.id, 'aria-label': T`„${b.name}“ behalten`, onclick: () => keep([b.id], redraw, reload) }, T('Behalten')))));
  };
  box.replaceChildren(
    h('p', { class: 'muted' }, T('Diese Boards hat lange niemand benutzt, darum werden sie bald aufgeräumt. Wähle „Behalten“ oder öffne ein Board, dann bleibt es und die Frist beginnt neu.'),
      trash ? ' ' + T`Im Papierkorb werden sie nach ${trashDays} Tagen endgültig gelöscht.` : ''),
    h('div', { class: 'trash-bar' }, h('span', { class: 'muted' }, boards.length === 1 ? T('1 Board') : T`${boards.length} Boards`), h('span', { class: 'spacer' }),
      h('button', { class: 'btn small', id: 'unused-keep-all', disabled: busy, 'data-focus': 'keep-all', onclick: () => keep(boards.map((b) => b.id), redraw, reload) }, T('Alle behalten'))),
    h('div', { class: 'dash-boards' }, boards.map(card)));
}
