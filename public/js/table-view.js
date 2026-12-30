// Tabellenansicht: eine Tabelle vom Board filtern, gruppieren und ordnen, nur für diese Person. Sie rechnet mit dem, was dieser Browser ohnehin
// zeigt, und ändert nichts. Dauerhaft für alle ordnet tableOrder in core.js.
import { T, LOCALE } from './i18n.js';
import { h, loadPref, savePref, modal, toast, throttle, debounce } from './util.js';
import { app, getEl, fitTo, setSelection, scheduleRender } from './core.js';
import { cellViews, shownCells, tableLayout, tableSize, rectOf } from './render.js';
import { columnTitle } from './table-columns.js';

const F = globalThis.TableFields, Formula = globalThis.TableFormula, TableOps = globalThis.TableOps;
const MAX_VALUES = 500, MAX_KEPT = 30;
const PREF = `tableView.${app.boardId}`;
const collator = new Intl.Collator(LOCALE, { numeric: true });
const keyOf = (text) => text.trim().toLowerCase();
const rowOf = (node) => Number(/^row:(\d+)$/.exec(node?.dataset.focus)?.[1] ?? NaN); // NaN: gibt es nicht (mehr)
const visible = (id) => {
  const el = getEl(id);
  return el?.type === 'table' && !el.hidden ? el : null;
};

/** Was die Ansicht zeigt. rows: [{ r, cells: [{ text, view, at }] }], foot: Ergebniszeilen am Ende. */
function read(t) {
  const { rows, cols } = tableSize(t), views = cellViews(t), shown = shownCells(t);
  const top = t.header !== false ? 1 : 0, block = TableOps.sortBlock(t);
  const cell = (r, c) => {
    // In einer hohen Verbindung gilt ihr Inhalt für jede Zeile, breite stehen in der ersten Spalte
    const at = rectOf(t, r, c), from = at[1] === c ? at[0] : null;
    if (from === null) return { text: '', view: null, at: null };
    const view = views?.[from]?.[c] || null;
    return { text: String((view ? view.text : shown[from]?.[c]) ?? ''), view, at: from };
  };
  const all = Array.from({ length: Math.max(0, rows - top) }, (_, i) => ({ r: top + i, cells: Array.from({ length: cols }, (_, c) => cell(top + i, c)) })).filter((x) => x.cells.some((v) => v.text.trim()));
  const sums = (x) => Array.from({ length: cols }, (_, c) => Formula.aggregates(String(t.cells?.[x.r]?.[c] ?? ''))).some(Boolean);
  const inside = (x) => (block ? x.r < block.at + block.count : !sums(x));
  return { cols, rows: all.filter(inside), foot: all.filter((x) => !inside(x)) };
}

// Geordnet und gruppiert wird nur für mich. Filter werden nicht gespeichert: Sie können Namen enthalten.
function keep(id, state, cols) {
  const { [id]: old, ...rest } = loadPref(PREF, {}), { group, sort, desc } = state;
  const kept = group === null && sort === null ? [] : [[id, { group, sort, desc, cols }]];
  savePref(PREF, Object.fromEntries([...Object.entries(rest).slice(-MAX_KEPT), ...kept]));
}
function kept(id, cols) {
  const p = loadPref(PREF, {})?.[id], col = (v) => (Number.isInteger(v) && v >= 0 && v < cols ? v : null);
  return p?.cols === cols ? { group: col(p.group), sort: col(p.sort), desc: !!p.desc } : { group: null, sort: null, desc: false };
}

function open(id) {
  const start = visible(id);
  if (!start) return toast(T('Diese Tabelle ist für dich gerade nicht zu sehen.'));
  const state = { ...kept(id, tableSize(start).cols), text: '', by: new Map(), folded: new Set(), col: 0, value: null, row: null };
  let seen = null, fields = false, shifted = false; // shifted: Spalten haben sich verschoben, auch die Auswahllisten zählen neu
  const body = h('div', { class: 'card-views table-view' }), tools = h('div', { class: 'row wrap card-tools' }), bar = h('div', { class: 'row wrap card-filter', role: 'group', 'aria-label': T('Filter') }), box = h('div', { class: 'table-view-scroll' });
  const count = h('span', { class: 'muted small', role: 'status' }), live = h('div', { class: 'sr-only', role: 'status', 'aria-live': 'polite' });
  const focus = (key) => {
    const el = body.querySelector(`[data-focus="${CSS.escape(key)}"]`);
    el?.focus({ preventScroll: true }); // Auch nach jeder fremden Eingabe: Die Rollposition gehört dem, der liest
    return !!el;
  };
  const filtering = () => !!state.text.trim() || state.by.size > 0;

  const sortBy = (c) => {
    // Aufsteigend, absteigend, wie auf dem Board
    if (state.sort !== c) Object.assign(state, { sort: c, desc: false });
    else if (!state.desc) state.desc = true;
    else Object.assign(state, { sort: null, desc: false });
    render();
    const name = columnTitle(visible(id) || start, c);
    live.textContent = state.sort === null ? T('Reihenfolge wie auf dem Board') : state.desc ? T`Absteigend geordnet nach „${name}“` : T`Aufsteigend geordnet nach „${name}“`;
  };

  // Zur Zelle auf dem Board
  const jump = (r, c = 0) => {
    const t = visible(id);
    if (!t || !(r < tableSize(t).rows)) return; // NaN: Die Zeile wurde eben gelöscht
    m.close();
    const { xs, ys } = tableLayout(t), [r0, c0, r1, c1] = rectOf(t, r, c);
    setSelection([id]);
    app.cellSel = { id, r0, c0, r1: r0, c1: c0 };
    app.emit('selection');
    scheduleRender(true);
    // Beim Präsentieren bleibt die Folie stehen
    if (!document.body.classList.contains('presenting')) fitTo({ x: xs[c0], y: ys[r0], w: xs[c1 + 1] - xs[c0], h: ys[r1 + 1] - ys[r0] }, { maxZ: 1.5, pad: 200 });
    document.getElementById('stage').focus({ preventScroll: true });
  };

  const cellNode = ({ text, view }, r, c) => {
    const chip = view?.chip && F.COLORS[view.chip], tone = view?.tone && F.COLORS[view.tone];
    return h('td', { class: (view?.right ? 'right' : '') + (view?.bad ? ' bad' : ''), title: view?.bad ? T('Passt nicht zum Typ der Spalte') : null, 'data-cell': `${r},${c}`, style: tone ? { background: tone[0], color: tone[1] } : null },
      chip ? h('span', { class: 'table-chip', style: { background: chip[0], color: chip[1] } }, text) : text);
  };
  const rowNode = (x, first) => h('tr', {}, h('th', { scope: 'row' }, h('button', { type: 'button', class: 'table-row', 'data-focus': `row:${x.r}`, tabindex: x === first ? '0' : '-1', title: T('Auf dem Board zeigen'), 'aria-label': T`Zeile ${x.r + 1} auf dem Board zeigen`, onclick: (e) => jump(rowOf(e.currentTarget)) }, x.r + 1)),
    x.cells.map((v, c) => cellNode(v, x.r, c)));

  const panel = () => {
    const t = visible(id);
    if (!t) return;
    seen = t;
    const { cols, rows, foot } = read(t), calc = Formula.compute(t);
    const words = keyOf(state.text);
    const list = rows.filter((x) => (!words || x.cells.some((v) => v.text.toLowerCase().includes(words))) && [...state.by].every(([c, keys]) => keys.has(keyOf(x.cells[c]?.text ?? ''))));
    const sortKey = (x, c) => (x.cells[c].at === null ? { rank: 2, v: '' } : F.sortKey(t, calc, x.cells[c].at, c));
    const ordered = (all, c, desc) => all.map((x) => [x, sortKey(x, c)]).sort((a, b) => F.compareKeys(a[1], b[1], collator, desc) || a[0].r - b[0].r).map(([x]) => x);
    const sorted = state.sort === null ? list : ordered(list, state.sort, state.desc);
    count.textContent = filtering() ? T`${list.length} von ${rows.length} Zeilen` : rows.length === 1 ? T('1 Zeile') : T`${rows.length} Zeilen`;
    const active = [...state.by.values()].reduce((n, x) => n + x.size, 0) + (words ? 1 : 0);
    tools.querySelector('[data-focus="filter"]').textContent = active ? T`Filter (${active})` : T('Filter');

    // Gruppen in der Reihenfolge ihrer Werte, darin wie geordnet
    let groups = [{ key: null, rows: sorted }];
    if (state.group !== null) {
      const by = new Map();
      for (const x of ordered(sorted, state.group, false)) {
        const text = x.cells[state.group].text.trim(), key = keyOf(text);
        if (!by.has(key)) by.set(key, { key, label: text || T`Ohne „${columnTitle(t, state.group)}“`, rows: [] });
      }
      for (const x of sorted) by.get(keyOf(x.cells[state.group].text)).rows.push(x);
      groups = [...by.values()];
    }
    const open = groups.filter((g) => g.key === null || !state.folded.has(g.key)), first = open.flatMap((g) => g.rows).find((x) => x.r === state.row) || open.find((g) => g.rows.length)?.rows[0];
    const head = Array.from({ length: cols }, (_, c) => {
      const on = state.sort === c;
      return h('th', { scope: 'col', 'aria-sort': on ? (state.desc ? 'descending' : 'ascending') : 'none' },
        h('button', { type: 'button', class: 'table-sort', 'data-focus': `col:${c}`, onclick: () => sortBy(c) }, columnTitle(t, c), h('span', { 'aria-hidden': 'true' }, on ? (state.desc ? ' ▼' : ' ▲') : '')));
    });
    const group = (g, i) => {
      const closed = state.folded.has(g.key);
      return h('tbody', {}, g.key === null ? null : h('tr', { class: 'table-group' }, h('th', { scope: 'rowgroup', colspan: cols + 1 }, h('button', { type: 'button', class: 'card-fold', 'aria-expanded': String(!closed), 'data-focus': `fold:${i}`, onclick: () => {
        closed ? state.folded.delete(g.key) : state.folded.add(g.key);
        render();
      } }, h('span', { 'aria-hidden': 'true' }, closed ? '▸ ' : '▾ '), g.label, ' ', h('span', { class: 'muted small' }, g.rows.length)))), closed ? null : g.rows.map((x) => rowNode(x, first)));
    };
    const pos = [box.scrollLeft, box.scrollTop];
    box.replaceChildren(list.length ? h('table', { class: 'table-view-grid' }, h('caption', { class: 'sr-only' }, T('Tabellenansicht')),
      h('thead', {}, h('tr', {}, h('th', { scope: 'col' }, h('span', { class: 'sr-only' }, T('Zeile'))), head)), groups.map(group),
      // Ergebnisse gelten für alle Zeilen, neben einem Teil davon führten sie irre
      foot.length && !filtering() ? h('tfoot', {}, foot.map((x) => h('tr', {}, h('th', { scope: 'row' }, x.r + 1), x.cells.map((v, c) => cellNode(v, x.r, c))))) : null)
      : h('p', { class: 'muted pad' }, rows.length ? T('Keine Zeile passt zum Filter.') : T('In dieser Tabelle steht noch nichts.')));
    [box.scrollLeft, box.scrollTop] = pos;
  };
  const search = debounce(() => body.isConnected && panel(), 200);
  const input = h('input', { type: 'search', 'data-focus': 'text', placeholder: T('Zeilen durchsuchen'), 'aria-label': T('Zeilen durchsuchen'), oninput: (e) => {
    state.text = e.target.value;
    search();
  } });

  const filterBar = (t) => {
    const { cols, rows } = read(t), values = new Map();
    state.col = Math.min(state.col, cols - 1);
    for (const x of rows) {
      const text = x.cells[state.col].text.trim();
      if (!values.has(keyOf(text)) && values.size < MAX_VALUES) values.set(keyOf(text), text);
    }
    const label = (text) => text || T('Leer');
    // Das Gewählte bleibt stehen, auch wenn inzwischen ein anderer Wert vorn steht oder keine Zeile es mehr enthält
    if (state.value && !values.has(state.value[0])) values.set(...state.value);
    const value = h('select', { 'data-focus': 'value', 'aria-label': T('Wert'), onchange: (e) => (state.value = [e.target.value, values.get(e.target.value)]) }, [...values].sort((a, b) => !a[0] - !b[0] || collator.compare(a[1], b[1])).map(([k, v]) => h('option', { value: k, selected: k === state.value?.[0] }, label(v).slice(0, 80))));
    if (!state.value && values.size) state.value = [value.value, values.get(value.value)];
    const chips = [...state.by].flatMap(([c, keys]) => [...keys].map(([key, text]) => ({ c, key, name: `${columnTitle(t, c)}: ${label(text).slice(0, 80)}` })));
    bar.replaceChildren(input, h('form', { class: 'row', onsubmit: (e) => {
      e.preventDefault();
      if (!state.value) return;
      if (!state.by.has(state.col)) state.by.set(state.col, new Map());
      state.by.get(state.col).set(...state.value);
      render();
    } }, h('select', { 'data-focus': 'where', 'aria-label': T('Spalte'), onchange: (e) => {
      Object.assign(state, { col: Number(e.target.value), value: null });
      render();
    } }, Array.from({ length: cols }, (_, c) => h('option', { value: c, selected: c === state.col }, columnTitle(t, c)))), value, h('button', { class: 'btn small', type: 'submit', 'data-focus': 'add' }, T('Filtern'))),
    ...chips.map((f, i) => h('button', { type: 'button', class: 'btn small card-chip', 'data-focus': `chip:${i}`, title: T('Filter entfernen'), 'aria-label': T`Filter entfernen: ${f.name}`, onclick: () => {
      state.by.get(f.c).delete(f.key);
      if (!state.by.get(f.c).size) state.by.delete(f.c);
      render();
    } }, `${f.name} ✕`)), h('button', { type: 'button', class: 'btn small', 'data-focus': 'reset', onclick: () => {
      state.text = input.value = '';
      state.by.clear();
      render();
      input.focus();
    } }, T('Zurücksetzen')));
  };

  const render = () => {
    const t = visible(id);
    if (!t) return;
    const { cols } = tableSize(t);
    for (const k of ['group', 'sort']) if (state[k] >= cols) state[k] = null;
    for (const c of state.by.keys()) if (c >= cols) state.by.delete(c);
    keep(id, state, cols);
    // Nach dem Neuaufbau bleibt der Fokus auf demselben Feld
    const ae = document.activeElement, key = ae && body.contains(ae) ? ae.dataset.focus || 'other' : null;
    const place = key?.startsWith('row:') ? [...box.querySelectorAll('.table-row')].indexOf(ae) : -1;
    tools.replaceChildren(h('button', { type: 'button', class: 'btn small', 'data-focus': 'filter', 'aria-expanded': String(fields), onclick: () => {
      fields = !fields;
      state.value = null;
      render();
      if (fields) input.focus();
    } }, T('Filter')), count, h('span', { class: 'spacer' }), h('label', { class: 'card-by small' }, T('Gruppieren nach'), h('select', { 'data-focus': 'group', onchange: (e) => {
      state.group = e.target.value === '' ? null : Number(e.target.value);
      state.folded.clear();
      render();
    } }, h('option', { value: '' }, T('Keine')), Array.from({ length: cols }, (_, c) => h('option', { value: c, selected: c === state.group }, columnTitle(t, c))))));
    bar.classList.toggle('hidden', !fields);
    if (fields) filterBar(t);
    panel();
    if (!key || focus(key)) return;
    // Die Zeile ist fort: weiter an derselben Stelle
    const left = place >= 0 ? [...box.querySelectorAll('.table-row')] : [];
    if (left.length) left[Math.min(place, left.length - 1)].focus({ preventScroll: true });
    else focus('filter');
  };

  // Pfeiltasten wandern durch die Zeilen, nur eine davon ist mit Tab erreichbar
  box.addEventListener('keydown', (e) => {
    const now = e.target.closest('.table-row'), all = now && [...box.querySelectorAll('.table-row')], i = all?.indexOf(now);
    const to = now && { ArrowDown: all[i + 1], ArrowUp: all[i - 1], Home: all[0], End: all.at(-1), PageDown: all[Math.min(all.length - 1, i + 10)], PageUp: all[Math.max(0, i - 10)] }[e.key];
    if (!to) return;
    e.preventDefault();
    to.focus();
  });
  box.addEventListener('focusin', (e) => {
    if (!e.target.classList.contains('table-row')) return;
    box.querySelectorAll('.table-row[tabindex="0"]').forEach((x) => (x.tabIndex = -1));
    e.target.tabIndex = 0;
    const r = rowOf(e.target);
    state.row = Number.isNaN(r) ? null : r;
  });
  box.addEventListener('click', (e) => {
    const cell = e.target.closest('[data-cell]');
    if (cell && !String(getSelection())) jump(...cell.dataset.cell.split(',').map(Number)); // Markierter Text ist zum Kopieren da
  });

  // Spalten und Zeilen wandern sofort mit, wenn jemand umbaut: Gezeichnet wird erst etwas später, und ein Klick davor muss trotzdem treffen
  const follow = (op) => {
    if (op.id !== id) return;
    const whole = op.action === 'deleteRows' && op.count >= TableOps.MAX_ROWS;
    const col = (c) => (c === null || whole ? null : (TableOps.mapCell(op, op.action.endsWith('Rows') ? -1 : 0, c)?.[1] ?? null));
    state.group = col(state.group);
    state.sort = col(state.sort);
    const at = col(state.col);
    if (at === null) state.value = null;
    state.col = at ?? 0;
    state.by = new Map([...state.by].map(([c, keys]) => [col(c), keys]).filter(([c]) => c !== null));
    const row = state.row !== null && TableOps.mapCell(op, state.row, 0);
    state.row = row ? row[0] : null;
    for (const node of box.querySelectorAll('.table-row')) node.dataset.focus = `row:${TableOps.mapCell(op, rowOf(node), -1)?.[0] ?? 'gone'}`;
    for (const node of box.querySelectorAll('[data-cell]')) {
      const to = TableOps.mapCell(op, ...node.dataset.cell.split(',').map(Number));
      if (to) node.dataset.cell = to.join();
      else node.removeAttribute('data-cell');
    }
    seen = null;
    shifted ||= !op.action.endsWith('Rows');
    setTimeout(watch); // Der neue Stand der Tabelle folgt erst
  };
  const watch = throttle(() => {
    if (!body.isConnected) return;
    const t = visible(id);
    if (!t) {
      m.close();
      return toast(T('Die Tabelle ist nicht mehr zu sehen. Die Ansicht wurde geschlossen.'), 5000);
    }
    if (t === seen) return;
    // Ein Neuaufbau der Felder schlösse eine offene Auswahlliste, die Zeilen folgen trotzdem
    const ae = document.activeElement;
    if (!shifted && ae && body.contains(ae) && !box.contains(ae) && ['INPUT', 'SELECT'].includes(ae.tagName)) return panel();
    shifted = false;
    render();
  }, 300);
  const m = modal(T('Tabellenansicht'), body, { wide: true, onClose: () => {
    app.off('render', watch);
    app.off('tablemoved', follow);
  } });
  m.box.classList.add('views');
  body.append(tools, bar, h('p', { class: 'muted small table-view-note' }, T('Nur für dich: Auf dem Board, für andere und in Exporten bleibt alles, wie es ist.')), box, live);
  render();
  (box.querySelector('.table-sort') || tools.querySelector('button')).focus({ preventScroll: true });
  app.on('render', watch);
  app.on('tablemoved', follow);
}

app.on('openTableView', open);
