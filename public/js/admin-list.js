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
 * Zeilen bis goal laden, an have anschließend. Verschiebt sich dazwischen die Reihenfolge (ein Board wird gespeichert und springt nach vorn), fiele sonst
 * eine Zeile zwischen zwei Seiten hindurch: Jede Seite beginnt darum mit der letzten bekannten Zeile. Steht dort eine andere, geht es von vorn los.
 * Heben sich zwei Änderungen auf (eine geladene Zeile fällt weg, eine ungeladene springt nach vorn), fällt das erst beim nächsten Laden auf.
 * page(limit, offset): { items, total }, current(): gilt die Suche noch? Ergebnis { rows, total } oder null
 */
export async function collectRows(page, have, goal, current = () => true) {
  for (let tries = 0; ; tries++) {
    const last = tries === 2; // so oft neu begonnen: bei viel Betrieb lieber eine Lücke als kein Ende
    let rows = tries ? [] : have, at = rows.length, steady = true, r;
    do {
      const lap = at ? 1 : 0;
      r = await page(Math.min(MOST, goal - at + lap), at - lap);
      if (!current()) return null;
      const known = new Set(rows.map((x) => x.id)), fresh = r.items.filter((x) => !known.has(x.id));
      steady = !lap || (r.items[0]?.id === rows.at(-1).id && fresh.length === r.items.length - 1);
      if (!steady && !last) break;
      rows = rows.concat(fresh);
      at += Math.max(0, r.items.length - lap);
      if (r.items.length <= lap) break;
    } while (at < goal && at < r.total);
    if (steady || last) return { rows, total: r.total };
  }
}

/**
 * url: Liste, die { items, total } liefert. params(): Suche und Filter. draw(items): Tabelle für alles bisher Geladene.
 * got(antwort): was der Server neben den Zeilen mitschickt.
 * el: Tabelle mit „Weitere anzeigen“, count: „x von y“, load(): von vorn, reload(): dieselben Zeilen auf heutigem Stand, search(): dasselbe nach einer kurzen Pause beim Tippen
 */
export function pagedList(url, params, draw, got = () => {}) {
  const table = h('div', { class: 'table-wrap' }), count = h('span', { class: 'muted small', role: 'status' });
  const more = h('button', { type: 'button', class: 'btn small hidden', onclick: () => fetchRows(items.length, PAGE).catch((e) => toast(e.message)) });
  let items = [], run = 0;
  async function fetchRows(from, want) {
    const mine = ++run;
    let answer;
    const all = await collectRows(async (limit, offset) => (answer = await api(`${url}?${query({ ...params(), limit, offset })}`)), items.slice(0, from), from + want, () => mine === run);
    if (!all) return; // Inzwischen läuft eine neuere Suche
    const { rows, total } = all;
    got(answer);
    items = rows;
    const line = table.contains(document.activeElement) ? document.activeElement.closest('tr')?.rowIndex : 0;
    keepFocus(table, () => table.replaceChildren(draw(items)));
    // Die Zeile ist weg (gelöscht, passt nicht mehr zum Filter): weiter bei der, die an ihre Stelle rückt
    if (line && document.activeElement === document.body) {
      const lines = table.querySelectorAll('tr');
      lines[Math.min(line, lines.length - 1)]?.querySelector('[data-focus]')?.focus({ preventScroll: true });
    }
    count.textContent = T`${items.length} von ${total}`;
    const left = Math.max(0, total - items.length);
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
