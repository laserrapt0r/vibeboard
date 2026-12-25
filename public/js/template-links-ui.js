// Vorlagenlinks eines Boards im Teilen-Dialog, für Besitzer und Mitbesitzer
import { T, LOCALE } from './i18n.js';
import { h, append, api, toast, confirmDialog } from './util.js';
import { linkField } from './qr-dialog.js';

const when = (ts) => new Date(ts).toLocaleDateString(LOCALE);
const BLOCKED = {
  links: T('Die Administration hat Link-Freigaben abgeschaltet. Damit ruhen auch Vorlagenlinks.'),
  password: T('Die Administration verlangt ein Kennwort für Links. Vorlagenlinks haben keines und ruhen deshalb.'),
};

export async function templateLinksSection(body, boardId) {
  const base = `/api/boards/${encodeURIComponent(boardId)}/template-links`;
  let info;
  try {
    info = await api(base);
  } catch (e) {
    const failed = h('div', { class: 'share-block' }, h('div', { class: 'label' }, T('Vorlagenlink')), h('p', { class: 'muted small' }, e.message),
      h('button', { type: 'button', class: 'btn small', onclick: async () => {
        const place = h('div');
        failed.replaceWith(place);
        await templateLinksSection(place, boardId);
      } }, T('Erneut versuchen')));
    body.append(failed);
    return;
  }
  // Abgeschaltet ist der Regelfall: Dann fehlt der Abschnitt einfach
  if (info.blocked === 'off') return;
  const box = h('div', { class: 'share-block', id: 'template-links' }), list = h('div', { class: 'members' }), result = h('div');
  body.append(box);
  const reload = async () => paint((await api(base)).links);
  const paint = (links) => list.replaceChildren(...links.map((l) => h('div', { class: 'member', 'data-link': l.id },
    h('div', { class: 'member-name' }, h('b', {}, l.valid ? T`gültig bis ${when(l.expiresAt)}` : T('nicht mehr gültig')),
      h('span', { class: 'muted small' }, T`${l.uses} von ${l.maxUses} Kopien` + (l.createdBy ? ' · ' + T`erstellt von ${l.createdBy}` : ''))),
    h('button', { type: 'button', class: 'btn small', onclick: async () => {
      if (l.valid && !(await confirmDialog(T('Vorlagenlink widerrufen'), T('Über diesen Link entstehen danach keine Kopien mehr. Schon angelegte Kopien bleiben bei ihren Besitzern.'), T('Widerrufen'), true))) return;
      try {
        await api(`${base}/${l.id}`, { method: 'DELETE' });
        result.replaceChildren();
        await reload();
      } catch (e) {
        toast(e.message);
      }
    } }, l.valid ? T('Widerrufen') : T('Entfernen')))));
  paint(info.links);
  append(box, h('div', { class: 'label' }, T('Vorlagenlink')));
  if (info.blocked) return append(box, h('p', { class: 'muted small' }, BLOCKED[info.blocked]), list);
  const days = h('select', { 'aria-label': T('Gültigkeit') }, [7, 30, 90, 365].map((d) => h('option', { value: d, selected: d === 30 }, T`${d} Tage`)));
  const uses = h('input', { type: 'number', min: 1, max: 1000, value: 100, required: true, 'aria-label': T('Höchstzahl der Kopien') });
  append(box,
    h('p', { class: 'muted small' }, T('Wer ein Konto hat und den Link kennt, legt sich nach einer Rückfrage eine eigene Kopie des Boards an, so wie es dann aussieht. Zugriff auf dieses Board bekommt dadurch niemand. Kommentare, Namen, Zuständige sowie private und verborgene Inhalte kommen nicht mit, Dateianhänge schon.')),
    h('form', { class: 'invite-row', onsubmit: async (e) => {
      e.preventDefault();
      try {
        const r = await api(base, { method: 'POST', body: { days: Number(days.value), maxUses: Number(uses.value) } });
        result.replaceChildren(h('div', { class: 'hint' }, h('b', {}, T('Neuer Vorlagenlink – jetzt kopieren, er wird nur einmal angezeigt:')), linkField(location.origin + r.path, T('Vorlagenlink'))));
        await reload();
      } catch (ex) {
        toast(ex.message, 5000);
      }
    } }, h('label', {}, T('Gültigkeit'), days), h('label', {}, T('Kopien höchstens'), uses), h('button', { type: 'submit', class: 'btn' }, T('Vorlagenlink erstellen'))),
    result, list);
}
