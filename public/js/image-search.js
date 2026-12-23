// Bildsuche: Dialog mit Treffern. Gesucht wird über den eigenen Server (lib/image-search.js), der Browser spricht nie mit dem Anbieter.
// Auf das Board kommt eine Kopie, wie bei einem hochgeladenen Bild.
import { T, LANG } from './i18n.js';
import { api, h, modal, toast } from './util.js';
import { app, insertImageFile } from './core.js';
import { openLink } from './open-link.js';

const NAMES = { jpeg: 'jpg' };

app.on('openImageSearch', (at = null) => {
  if (app.viewOnly || !app.features?.imageSearch) return;
  const base = `/api/boards/${encodeURIComponent(app.boardId)}/image-search`;
  const status = h('p', { class: 'muted', role: 'status' });
  const grid = h('div', { class: 'image-hits' });
  const q = h('input', { type: 'search', maxlength: 100, required: true, 'aria-label': T('Suchwort'), placeholder: T('Zum Beispiel Gebirge oder Werkstatt') });
  let run = 0, busy = false;
  const take = async (hit) => {
    if (busy) return;
    busy = true;
    status.textContent = T('Das Bild wird geladen und geprüft …');
    try {
      const r = await api(`${base}/${encodeURIComponent(hit.id)}`, { method: 'POST' });
      const bytes = Uint8Array.from(atob(r.data), (c) => c.charCodeAt(0));
      m.close();
      await insertImageFile(new File([bytes], `${r.name}.${NAMES[r.type] || r.type}`, { type: 'image/' + r.type }), at, { alt: r.tags });
    } catch (e) {
      status.textContent = e.message;
      if (!m.isOpen()) toast(e.message, 6000);
    } finally {
      busy = false;
    }
  };
  const form = h('form', { class: 'row image-search-form', onsubmit: async (e) => {
    e.preventDefault();
    const mine = ++run;
    status.textContent = T('Suche läuft …');
    try {
      const { hits } = await api(base, { method: 'POST', body: { q: q.value, lang: LANG } });
      if (mine !== run) return;
      status.textContent = !hits.length ? T('Keine Bilder gefunden.') : hits.length === 1 ? T('1 Bild gefunden.') : T`${hits.length} Bilder gefunden.`;
      grid.replaceChildren(...hits.map((hit) => {
        const what = hit.tags || T('Bild ohne Beschreibung');
        return h('button', { type: 'button', class: 'image-hit', title: hit.user ? T`${what} – von ${hit.user}` : what, onclick: () => take(hit) },
          h('img', { src: `${base}/${encodeURIComponent(hit.id)}`, alt: what, loading: 'lazy' }), h('span', { class: 'small muted' }, hit.user));
      }));
    } catch (ex) {
      if (mine !== run) return;
      status.textContent = ex.message;
      grid.replaceChildren();
    }
  } }, q, h('button', { type: 'submit', class: 'btn primary' }, T('Suchen')));
  const box = h('div', { class: 'form image-search' }, form, status, grid,
    h('p', { class: 'muted small' }, h('a', { href: 'https://pixabay.com/', onclick: (e) => {
      e.preventDefault();
      openLink('https://pixabay.com/');
    } }, T('Bilder von Pixabay')), ' · ',
      T('Dein Suchwort geht über diesen Server an den Anbieter, ohne Angaben zu dir oder zum Board. Auf dem Board liegt danach eine Kopie. Für die Bilder gelten die Nutzungsbedingungen des Anbieters.')));
  const m = { ...modal(T('Bilder im Web suchen'), box, { wide: true }), isOpen: () => box.isConnected };
  q.focus();
});
