// Aktivitätsfeed der Startseite. Was hineingehört, entscheidet der Server (lib/feed.js); hier stehen nur Tage, nie Uhrzeiten.
import { T, LOCALE } from './i18n.js';
import { h, api } from './util.js';

const day = (d) => new Date(d + 'T12:00:00Z').toLocaleDateString(LOCALE, { day: 'numeric', month: 'short', timeZone: 'UTC' });
const item = (b, text, right, hash = '') => h('a', { class: 'feed-item', href: `/board/${encodeURIComponent(b.boardId)}${hash}` },
  h('span', { class: 'feed-main' }, h('b', {}, b.boardName), b.team ? h('span', { class: 'muted small' }, ` · ${b.team}`) : null, text ? h('div', {}, text) : null), right ? h('span', { class: 'muted small' }, right) : null);

const there = (l) => (l.names?.length ? (l.count > l.names.length ? T`Gerade dabei: ${l.names.join(', ')} und ${l.count - l.names.length} weitere` : T`Gerade dabei: ${l.names.join(', ')}`)
  : l.count === 1 ? T('1 Person ist gerade dabei') : T`${l.count} Personen sind gerade dabei`);

let shown = '';
export async function loadFeed() {
  const box = document.getElementById('dash-feed');
  let f;
  try {
    f = await api(`/api/feed?tz=${encodeURIComponent(Intl.DateTimeFormat().resolvedOptions().timeZone || '')}`, { quiet: true });
  } catch {
    return;
  }
  // Unverändert: nicht neu zeichnen, sonst verliert die Tastatur ihren Platz
  const state = JSON.stringify(f);
  if (state === shown) return;
  shown = state;
  box.classList.toggle('hidden', !f.enabled);
  if (!f.enabled) return;
  const group = (title, rows) => (rows.length ? [h('h3', {}, title), ...rows] : []);
  const rows = [
    ...group(T('Läuft gerade'), f.live.map((l) => item(l, there(l)))),
    ...group(T('Statusmeldungen'), f.news.map((n) => item(n, n.by ? `${n.by}: ${n.text}` : n.text, day(n.day), '#news'))),
    ...group(T('Neue Boards'), f.boards.map((b) => item(b, null, day(b.day)))),
  ];
  box.replaceChildren(h('div', { class: 'dash-section-head' }, h('h2', {}, T('Was sich tut'))),
    h('div', { class: 'feed-list' }, rows.length ? rows : h('p', { class: 'muted' }, T('In den letzten 30 Tagen gab es auf deinen gemeinsamen Boards nichts Neues.'))));
}
