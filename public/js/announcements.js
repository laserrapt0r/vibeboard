// Ankündigungen der Administration auf der Übersicht und auf offenen Boards
import { T, LOCALE } from './i18n.js';
import { h, api, ICONS, toast } from './util.js';

const EVERY_MS = 5 * 60000; // Beginn und Ende fallen so auch ohne Hinweis vom Server auf
const LABEL = { info: T('Hinweis'), warn: T('Wichtig'), urgent: T('Dringend') };

const keyOf = (a) => `${a.id} ${a.mark}`;

/** box: Behälter für die Liste. openLink(url): öffnet den Knopf wie jeden fremden Link. Liefert { refresh }. */
export function showAnnouncements(box, openLink) {
  const hidden = new Set(); // eben ausgeblendet: Eine noch laufende Abfrage bringt sie nicht zurück
  let round = 0, last = '';
  function draw(items) {
    const shown = items.filter((a) => !hidden.has(keyOf(a))), key = JSON.stringify(shown);
    if (key === last) return;
    last = key;
    box.replaceChildren(...shown.map((a) => h('div', { class: `announcement ${a.level}`, role: a.level === 'urgent' ? 'alert' : 'status', translate: 'no' },
      h('div', { class: 'announcement-body' }, h('b', {}, LABEL[a.level] || LABEL.info), h('p', {}, a.text),
        h('span', { class: 'muted small' }, T`bis ${new Date(a.endsAt).toLocaleString(LOCALE, { dateStyle: 'medium', timeStyle: 'short' })}`)),
      a.link ? h('button', { type: 'button', class: 'btn small', onclick: () => openLink(a.link.url) }, a.link.label) : null,
      h('button', { type: 'button', class: 'icon-btn small', title: T('Ausblenden'), 'aria-label': T('Ausblenden'), html: ICONS.close, onclick: async () => {
        hidden.add(keyOf(a));
        draw(items);
        try {
          await api(`/api/announcements/${a.id}/dismiss`, { method: 'POST', quiet: true, body: { mark: a.mark } });
        } catch (e) {
          toast(e.message);
        }
        refresh(); // Hat sich der Text inzwischen geändert, steht jetzt der neue da
      } }))));
  }
  async function refresh() {
    const mine = ++round;
    const r = await api('/api/announcements', { quiet: true }).catch(() => null);
    if (r && mine === round) draw(r.items);
  }
  refresh();
  setInterval(() => document.visibilityState === 'visible' && refresh(), EVERY_MS);
  document.addEventListener('visibilitychange', () => document.visibilityState === 'visible' && refresh());
  return { refresh };
}
