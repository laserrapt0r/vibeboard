// Lange Listen der Administration: Der Server sucht und liefert seitenweise, damit auch große Installationen bedienbar bleiben
import { T } from './i18n.js';
import { h, api, toast } from './util.js';
import { keepFocus } from './keep-focus.js';

const PAGE = 100, MOST = 200; // MOST: mehr liefert der Server je Abruf nicht
const WAIT_MS = 250;

const later = (fn) => {
  let t;
  return () => {
    clearTimeout(t);
    t = setTimeout(fn, WAIT_MS);
  };
};
const query = (params) => new URLSearchParams(Object.entries(params).filter(([, v]) => v !== '' && v != null));

/**
 * url: Liste, die { items, total } liefert. params(): Suche und Filter. draw(items): Tabelle für alles bisher Geladene.
 * el: Tabelle mit „Weitere anzeigen“, count: „x von y“, load(): von vorn, reload(): dieselben Zeilen auf heutigem Stand, search(): dasselbe nach einer kurzen Pause beim Tippen
 */
export function pagedList(url, params, draw) {
  const table = h('div', { class: 'table-wrap' }), count = h('span', { class: 'muted small', role: 'status' });
  const more = h('button', { type: 'button', class: 'btn small hidden', onclick: () => fetchRows(items.length, PAGE).catch((e) => toast(e.message)) });
  let items = [], run = 0;
  async function fetchRows(from, want) {
    const mine = ++run;
    let rows = items.slice(0, from), at = from, page;
    do {
      page = await api(`${url}?${query({ ...params(), limit: Math.min(MOST, want), offset: at })}`);
      if (mine !== run) return; // Inzwischen läuft eine neuere Suche
      // Während des Blätterns kann sich die Reihenfolge verschieben: nichts doppelt zeigen
      const known = new Set(rows.map((x) => x.id));
      rows = rows.concat(page.items.filter((x) => !known.has(x.id)));
      at += page.items.length;
      want -= page.items.length;
    } while (want > 0 && page.items.length && at < page.total);
    items = rows;
    const line = table.contains(document.activeElement) ? document.activeElement.closest('tr')?.rowIndex : 0;
    keepFocus(table, () => table.replaceChildren(draw(items)));
    // Die Zeile ist weg (gelöscht, passt nicht mehr zum Filter): weiter bei der, die an ihre Stelle rückt
    if (line && document.activeElement === document.body) {
      const lines = table.querySelectorAll('tr');
      lines[Math.min(line, lines.length - 1)]?.querySelector('[data-focus]')?.focus({ preventScroll: true });
    }
    count.textContent = T`${items.length} von ${page.total}`;
    const left = page.items.length ? Math.max(0, page.total - items.length) : 0;
    more.textContent = T`Weitere anzeigen (${left})`;
    more.classList.toggle('hidden', !left);
  }
  const load = () => fetchRows(0, PAGE), reload = () => fetchRows(0, Math.max(PAGE, items.length));
  return { el: h('div', {}, table, more), count, load, reload, search: later(() => load().catch((e) => toast(e.message))) };
}

/** Auswahl aus vielen: Suchfeld über einer Liste, gesucht wird auf dem Server. text(item): Beschriftung */
export function remotePicker(label, url, params, text) {
  const list = h('select', { size: 6, 'aria-label': label });
  let run = 0;
  const load = async () => {
    const mine = ++run, was = list.value;
    const { items } = await api(`${url}?${query({ ...params, q: search.value.trim(), limit: PAGE })}`);
    if (mine !== run) return;
    list.replaceChildren(...items.map((x) => h('option', { value: x.id }, text(x))));
    list.value = items.some((x) => x.id === was) ? was : '';
  };
  const search = h('input', { type: 'search', placeholder: T('Suchen …'), 'aria-label': T`${label} suchen`, oninput: later(() => load().catch((e) => toast(e.message))) });
  return { el: h('div', { class: 'form' }, search, list), load, value: () => list.value };
}
