// Hinweis auf archivierten Boards. Den Schreibschutz setzt der Server durch, die Oberfläche läuft wie beim Ansehen (siehe main.js).
import { T, LOCALE } from './i18n.js';
import { h, append, ICONS } from './util.js';
import { app } from './core.js';
import { unarchiveBoard } from './board-organize.js';

const banner = h('div', { id: 'archive-banner', class: 'panel chrome hidden', role: 'status' });
document.body.append(banner);

let shown = false;
app.on('loaded', () => {
  if (!app.archived || shown) return;
  shown = true;
  document.body.classList.add('board-archived');
  const at = app.boardMeta?.archivedAt;
  append(banner,
    h('span', { class: 'pm-icon', html: ICONS.archive }),
    h('span', {}, h('b', {}, T('Archiviert')), ' · ', T('Dieses Board ist schreibgeschützt.'),
      at ? h('span', { class: 'muted small' }, ' ', T`Seit ${new Date(at).toLocaleDateString(LOCALE)}`) : null),
    app.realRole === 'owner' ? h('button', { class: 'btn small primary', id: 'btn-unarchive', onclick: () => unarchiveBoard(app.boardId) }, T('Wiederherstellen')) : null);
  banner.classList.remove('hidden');
});
