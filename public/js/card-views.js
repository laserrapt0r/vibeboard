// Kanban, Zeitleiste und Matrix: andere Ansichten derselben Karten. Jede Änderung landet direkt am Element auf dem Board und geht denselben
// Weg wie jede andere, die Rechte prüft der Server. Gezählt und gefiltert wird nur, was dieser Browser ohnehin sieht. Gerechnet wird in card-groups.js.
import { T, LOCALE } from './i18n.js';
import { h, loadPref, savePref, modal, toast, readableOn, throttle, debounce, columnName, SVGNS, attachmentsOf } from './util.js';
import { app, getEl, act, updateEl, bounds, fitTo, setSelection, isLocked, boardColumns, cardToColumn, addBoardColumn, addCardToColumn, cardBlockers } from './core.js';
import { cardFields } from './card-fields.js';
import { cardValues } from './render.js';
import { assigneeAvatars, localDate } from './planning.js';
import './card-status.js';
import { NONE, REST, dimensions, peopleOf, groupsOf, place, shares, matcher, followPeople, toDay, fromDay, daySpan, canTake, changesFor } from './card-groups.js';

const { DONE: DONE_RE, pointsSum } = globalThis.CardStatus;

const DAY = 86400000;
// Rund zehn Jahre: Die Breite der Zeitleiste und ihre Monatsmarken bleiben damit begrenzt, was immer auf den Karten steht
const MAX_SPAN = 3660;
// So viele Karten zeichnet eine Ansicht zunächst, der Rest folgt auf Knopfdruck. Einordnen und zählen betrifft immer alle.
const MAX_CARDS = 500, MAX_CELL = 100, MAX_ROWS = 300, MAX_GRID = 40, MAX_OPTIONS = 5000;
let view = 'kanban';

// Wonach geordnet wird, gilt nur für mich. Filter werden nirgends gespeichert: Sie können Namen enthalten.
const DEFAULTS = { kanbanBy: '', kanbanRows: 'none', timelineBy: 'none', matrixCols: '', matrixRows: 'person', cardsHideEmpty: false };
const prefs = Object.fromEntries(Object.entries(DEFAULTS).map(([k, v]) => [k, loadPref(`${k}.${app.boardId}`, v)]));
const setPref = (key, value) => {
  prefs[key] = value;
  savePref(`${key}.${app.boardId}`, value);
};
// In den Einstellungen steht '' für den Status, so heißt es dort seit 4.33.0
const dimOf = (dims, value) => dims.find((d) => d.id === (value || 'status')) || null;

const cards = () => [...app.els.values()].filter((e) => e.type === 'card' && !e.hidden);
const statusOf = (c) => String(c.status || '').trim();
const titleOf = (c) => c.title || T('Neue Karte');
const signature = (withText) => JSON.stringify([boardColumns(), app.session.cardFields, app.viewOnly, cards().map((c) => [c.id, c.title, c.status, c.assignee, c.assigneeId, c.coAssignees, c.priority, c.start, c.due, c.color, c.key, c.points, c.blockedBy, isLocked(c), withText && [c.description, c.tags], ...cardFields().map((x) => c[x.id])])]);

function jump(id, close) {
  const el = getEl(id);
  if (!el) return;
  close();
  setSelection([id]);
  fitTo(bounds(el), { maxZ: 1.5, pad: 200 });
}

// Karte in Gruppen bringen, targets: [[Merkmal, Schlüssel], …]. Alles zusammen ist ein Schritt für Rückgängig.
function move(id, targets, who) {
  const card = getEl(id);
  if (!card || card.hidden || readOnly(card)) return;
  const patch = Object.assign({}, ...targets.map(([dim, key]) => changesFor(card, dim, key, who)));
  if (!Object.keys(patch).length) return;
  act(() => {
    updateEl(id, patch);
    if (patch.status) cardToColumn(id, patch.status);
  });
}

const pointsBadge = (list) => {
  const sum = pointsSum(list);
  return sum === null ? null : h('span', { class: 'kanban-points', title: T`Summe der Story Points: ${sum.toLocaleString(LOCALE)}` }, `Σ ${sum.toLocaleString(LOCALE)}`);
};

const blockedText = (list) => T`Blockiert durch: ${list.map(titleOf).join(', ')}`;
const stillBlocked = (list) => list.some((c) => !DONE_RE.test(statusOf(c)));
const readOnly = (c) => app.viewOnly || isLocked(c);

// spots: die Gruppen, in denen die Karte steht, [{ dim, groups, key }]. Jede hat ein Auswahlfeld, so geht alles auch ohne Ziehen.
function cardNode(c, spots, ctx) {
  const by = cardBlockers(c);
  const pick = ({ dim, groups, key }, i) => {
    const options = () => groups.list.filter((g) => g.key === key || canTake(dim, g.key)).map((g) => h('option', { value: g.key, selected: g.key === key }, g.label));
    // Bei sehr vielen Karten steht zunächst nur der eigene Wert in der Liste. Das Übrige kommt, sobald sie jemand erreicht, mit Tab, Maus,
    // Finger oder Bildschirmleser: Der Fokus geht dem Öffnen und jeder Taste voraus.
    const fill = ctx.lazy ? () => {
      select.removeEventListener('focus', fill);
      select.removeEventListener('pointerdown', fill);
      select.replaceChildren(...options());
    } : null;
    const select = h('select', { 'data-focus': c.id + (i ? ':row' : ':status'), 'aria-label': dim.id === 'status' ? T`Status von „${titleOf(c)}“` : T`„${dim.name}“ von „${titleOf(c)}“`, disabled: readOnly(c), onchange: (e) => {
      move(c.id, [[dim, e.target.value]], ctx.who);
      ctx.render();
    } }, fill ? h('option', { value: key, selected: true }, groups.list.find((g) => g.key === key)?.label) : options());
    if (fill) for (const type of ['focus', 'pointerdown']) select.addEventListener(type, fill);
    return select;
  };
  const card = h('article', { class: 'kanban-card', draggable: readOnly(c) ? null : 'true', style: { borderTopColor: c.color || '#4262ff' } },
    c.key ? h('div', { class: 'muted small' }, c.key) : null,
    h('button', { 'data-focus': c.id + ':title', class: 'kanban-title', title: T('Auf dem Board zeigen'), onclick: () => jump(c.id, ctx.close) }, titleOf(c)),
    by.length ? h('div', { class: 'kanban-blocked' + (stillBlocked(by) ? ' open' : '') }, blockedText(by)) : null,
    h('div', { class: 'kanban-meta' },
      assigneeAvatars(c),
      cardValues(c).filter((v) => v.field.show && !spots.some((s) => s.dim.id === v.field.id)).map((v) => h('span', { class: 'muted small' }, `${v.field.name}: ${v.text}`)),
      c.due ? h('span', { class: 'muted small' }, new Date(c.due + 'T00:00').toLocaleDateString(LOCALE)) : null,
      h('span', { class: 'spacer' }),
      attachmentsOf(c).length ? h('button', { class: 'btn small', 'data-focus': c.id + ':files', 'aria-label': attachmentsOf(c).length === 1 ? T('1 Anhang ansehen') : T`${attachmentsOf(c).length} Anhänge ansehen`, onclick: () => app.emit('openCardFiles', c.id) }, `📎 ${attachmentsOf(c).length}`) : null,
      readOnly(c) ? null : h('button', { class: 'btn small', onclick: () => app.emit('editCard', c.id) }, T('Bearbeiten'))),
    spots.map(pick));
  card.addEventListener('dragstart', (e) => {
    e.dataTransfer.setData('text/x-card', c.id);
    e.dataTransfer.effectAllowed = 'move';
    ctx.hold(true);
  });
  card.addEventListener('dragend', () => ctx.hold(false));
  return card;
}

// Karten einer Spalte oder Zelle, bei sehr vielen erst einmal ein Teil davon
function cardList(list, id, limit, spots, ctx) {
  const n = limit + (ctx.shown.get(id) || 0);
  const nodes = list.slice(0, n).map((c) => cardNode(c, spots, ctx));
  if (list.length > n) {
    nodes.push(h('button', { class: 'btn small', 'data-more': '', onclick: () => {
      ctx.shown.set(id, (ctx.shown.get(id) || 0) + MAX_CELL);
      ctx.render();
      ctx.focus(list[n].id + ':title');
    } }, T`Weitere anzeigen (${list.length - n})`));
  }
  return nodes;
}
// Grenzen für alle Zellen zusammen. cells: [[Kennung, Karten], …], options: Einträge der Auswahlfelder je Karte
function limitsFor(cells, options, ctx) {
  const list = shares(cells.map(([, x]) => x.length), MAX_CARDS, MAX_CELL);
  ctx.lazy = list.reduce((a, b) => a + b, 0) * options > MAX_OPTIONS;
  return new Map(cells.map(([id], i) => [id, list[i]]));
}

// „+“ und Titelfeld zum Anlegen. id: Kennung der Spalte oder Zelle, targets wie bei move.
function quickAdd(id, focus, name, targets, ctx) {
  if (app.viewOnly || !targets.every(([dim, key]) => canTake(dim, key))) return { plus: null, form: null };
  const plus = h('button', { class: 'icon-btn small kanban-plus', 'data-focus': 'plus:' + focus, title: T`Karte in „${name}“ anlegen`, onclick: () => {
    ctx.adding.add(id);
    ctx.render();
    ctx.focus('new:' + focus);
  } }, '+');
  if (!ctx.adding.has(id)) return { plus, form: null };
  const input = h('input', { type: 'text', 'data-focus': 'new:' + focus, 'data-own-esc': '1', value: ctx.drafts.get(id)?.[0], maxlength: 200, placeholder: T('Titel der Karte'), 'aria-label': T`Titel der neuen Karte in „${name}“`, onkeydown: (e) => {
    if (e.key !== 'Escape') return;
    ctx.adding.delete(id);
    ctx.drafts.delete(id);
    ctx.render();
    ctx.focus('plus:' + focus);
  } });
  return { plus, form: h('form', { class: 'kanban-new', onsubmit: (e) => {
    e.preventDefault();
    const title = input.value.trim();
    // Zurückgekommene Titel stehen nacheinander im Feld
    const taken = () => (ctx.drafts.get(id)?.length > 1 ? ctx.drafts.get(id).shift() : ctx.drafts.delete(id));
    if (title) {
      const { status, ...values } = Object.assign({}, ...targets.map(([dim, key]) => changesFor({}, dim, key, ctx.who)));
      const made = getEl(addCardToColumn(title, status || '', values));
      if (!made) return toast(T('Das Bearbeiten ist gerade gesperrt'));
      taken();
      ctx.sent(made.id, id, title);
      if (!ctx.fits(made)) toast(T('Karte angelegt. Der Filter blendet sie gerade aus.'));
    } else {
      taken();
      ctx.adding.delete(id);
    }
    // Der Fokus bleibt im Feld, so entstehen mehrere Karten hintereinander
    ctx.render();
  } }, input, h('button', { class: 'btn small', type: 'submit' }, T('Anlegen'))) };
}

// Ziele tragen data-drop, onDrop bekommt das Ziel und die Kennung der Karte
function dropZone(root, onDrop) {
  if (app.viewOnly) return;
  let over = null;
  const mark = (el) => {
    if (el === over) return;
    over?.classList.remove('over');
    over = el;
    over?.classList.add('over');
  };
  // Über Text meldet Firefox den Textknoten als Ziel, der kein closest kennt
  const target = (e) => (e.dataTransfer.types.includes('text/x-card') ? (e.target.nodeType === Node.TEXT_NODE ? e.target.parentElement : e.target)?.closest?.('[data-drop]') || null : null);
  for (const type of ['dragenter', 'dragover']) {
    root.addEventListener(type, (e) => {
      const el = target(e);
      if (el) e.preventDefault();
      mark(el);
    });
  }
  root.addEventListener('dragleave', (e) => !root.contains(e.relatedTarget) && mark(null));
  root.addEventListener('drop', (e) => {
    const el = target(e);
    mark(null);
    if (!el) return;
    e.preventDefault();
    onDrop(el, e.dataTransfer.getData('text/x-card'));
  });
}

const groupsFor = (dim, ctx, opts = {}) => {
  const g = groupsOf(ctx.all, dim, ctx.who, { onBoard: boardColumns(), extra: ctx.added, done: DONE_RE, none: dim.id !== 'status', hits: ctx.list.length < ctx.all.length ? ctx.list : [], ...opts });
  if (!g.list.length) g.list.push({ key: NONE, label: T('Ohne Status') });
  return g;
};

function kanban(dim, ctx) {
  // Spalten des Boards bleiben auch leer erhalten, sonst ließe sich eine Karte nicht zurückschieben
  const groups = groupsFor(dim, ctx);
  const placed = place(ctx.list, () => 0, groups.of).get(0) || new Map();
  const limits = limitsFor([...placed], groups.list.length, ctx);
  const board = h('div', { class: 'kanban' });
  groups.list.forEach(({ key, label }, index) => {
    const inCol = placed.get(key) || [], id = `kanban|${dim.id}|${key}`;
    const { plus, form } = quickAdd(id, index, label, [[dim, key]], ctx);
    board.append(h('section', { class: 'kanban-col', 'aria-label': label, 'data-drop': canTake(dim, key) ? index : null },
      h('div', { class: 'kanban-head' }, h('h3', {}, label, ' ', h('span', { class: 'muted small' }, inCol.length)), pointsBadge(inCol), h('span', { class: 'spacer' }), plus),
      dim.id === 'status' && !inCol.length && ctx.added.includes(key) ? h('p', { class: 'muted small' }, T('Vorläufig: Die Spalte bleibt nur, wenn eine Karte in ihr liegt.')) : null,
      h('div', { class: 'kanban-body' }, cardList(inCol, id, limits.get(key), [{ dim, groups, key }], ctx)), form));
  });
  dropZone(board, (el, id) => {
    move(id, [[dim, groups.list[el.dataset.drop].key]], ctx.who);
    ctx.hold(false);
  });
  // Spalten eines Feldes sind seine Auswahlwerte, die legt der Dialog „Kartenfelder“ fest
  if (!app.viewOnly && dim.id === 'status') {
    const input = h('input', { type: 'text', placeholder: T('Neue Spalte'), 'aria-label': T('Neue Spalte'), maxlength: 40 });
    board.append(h('form', { class: 'kanban-add', onsubmit: (e) => {
      e.preventDefault();
      // Der Name steht so auch in der Überschrift: Zusätze nach „·“ zählen dort nicht
      const v = columnName(input.value);
      const same = groups.list.find((g) => g.key !== REST && g.key.toLowerCase() === v.toLowerCase());
      if (v && !boardColumns().some((s) => s.toLowerCase() === v.toLowerCase()) && !addBoardColumn(same?.key || v) && !same) ctx.added.push(v);
      ctx.render();
      document.querySelector('.kanban-add input')?.focus();
    } }, input, h('button', { class: 'btn small', type: 'submit' }, T('Hinzufügen'))));
  }
  return board;
}

// Zeilen × Spalten: Kanban mit Zeilen und Matrix
function grid(colDim, rowDim, ctx) {
  const cols = groupsFor(colDim, ctx, { max: MAX_GRID }), rows = groupsFor(rowDim, ctx, { max: MAX_GRID });
  const placed = place(ctx.list, rows.of, cols.of);
  const inRow = (key) => [...(placed.get(key)?.values() || [])].flat();
  const byCol = place(ctx.list, () => 0, cols.of).get(0) || new Map();
  const hide = prefs.cardsHideEmpty;
  const shownCols = cols.list.filter((g) => !hide || byCol.has(g.key)), shownRows = rows.list.filter((g) => !hide || placed.has(g.key));
  if (!shownCols.length || !shownRows.length) return h('div', { class: 'card-grid-scroll' }, h('p', { class: 'muted pad' }, ctx.all.length ? T('Keine Karte passt zum Filter.') : T('Auf diesem Board gibt es noch keine Karten.')));
  const foldOf = (r) => `${view}|${rowDim.id}|${r.key}`, cellOf = (r, g) => `${view}|${rowDim.id}|${r.key}|${colDim.id}|${g.key}`;
  const drawn = shownRows.filter((r) => !ctx.folded.has(foldOf(r))).flatMap((r) => shownCols.filter((g) => placed.get(r.key)?.has(g.key)).map((g) => [cellOf(r, g), placed.get(r.key).get(g.key)]));
  const limits = limitsFor(drawn, cols.list.length + rows.list.length, ctx);
  const table = h('table', { class: 'card-grid' },
    h('thead', {}, h('tr', {}, h('td', { class: 'muted small' }, `${rowDim.name} × ${colDim.name}`), shownCols.map((g) => {
      const list = byCol.get(g.key) || [];
      return h('th', { scope: 'col' }, h('div', { class: 'kanban-head' }, h('span', {}, g.label, ' ', h('span', { class: 'muted small' }, list.length)), pointsBadge(list)));
    }))),
    h('tbody', {}, shownRows.map((r) => {
      const list = inRow(r.key), fold = foldOf(r), closed = ctx.folded.has(fold), ri = rows.list.indexOf(r);
      return h('tr', {},
        h('th', { scope: 'row' }, h('button', { class: 'card-fold', 'aria-expanded': String(!closed), 'data-focus': 'fold:' + ri, onclick: () => ctx.toggle(fold) }, h('span', { 'aria-hidden': 'true' }, closed ? '▸ ' : '▾ '), r.label, ' ', h('span', { class: 'muted small' }, list.length)), pointsBadge(list)),
        closed ? h('td', { colspan: shownCols.length }) : shownCols.map((g) => {
          const ci = cols.list.indexOf(g), id = cellOf(r, g);
          const targets = [[colDim, g.key], [rowDim, r.key]];
          const { plus, form } = quickAdd(id, `${ri}.${ci}`, `${r.label} · ${g.label}`, targets, ctx);
          return h('td', { 'data-drop': targets.every(([d, k]) => canTake(d, k)) ? `${ri}.${ci}` : null }, h('div', { class: 'card-cell' },
            cardList(placed.get(r.key)?.get(g.key) || [], id, limits.get(id), [{ dim: colDim, groups: cols, key: g.key }, { dim: rowDim, groups: rows, key: r.key }], ctx), form, plus));
        }));
    })));
  dropZone(table, (el, id) => {
    const [ri, ci] = el.dataset.drop.split('.');
    move(id, [[colDim, cols.list[ci].key], [rowDim, rows.list[ri].key]], ctx.who);
    ctx.hold(false);
  });
  return h('div', { class: 'card-grid-scroll' }, table);
}

function timeline(dim, ctx) {
  const list = [...ctx.list].sort((a, b) => String(a.start || a.due || '9999').localeCompare(String(b.start || b.due || '9999')));
  // Balken einer Karte in Tagen, null ohne Datum. Mit einem Tag, den es nicht gibt, ist die Lage unbekannt (NaN).
  const rangeOf = (c) => {
    if (!c.start && !c.due) return null;
    const from = toDay(c.start || c.due), to = toDay(c.due || c.start);
    return [from, Number.isNaN(from) ? NaN : to < from ? from : to];
  };
  // Der Tag am Ort der Person, nicht der in UTC
  const today = toDay(localDate());
  const span = daySpan(list.map(rangeOf).filter(Boolean), today, MAX_SPAN);
  const first = span.first - 3, last = span.last + 7;
  const fits = ([a, b]) => a >= first && b <= last;
  const beyond = list.filter((c) => rangeOf(c) && !fits(rangeOf(c))).length;
  const days = last - first + 1;
  const dayW = Math.max(8, Math.min(36, 900 / days));
  const width = days * dayW;
  const head = h('div', { class: 'tl-months', style: { width: width + 'px' } });
  for (let d = first; d <= last; d++) {
    const date = new Date(d * DAY);
    if (date.getUTCDate() === 1 || d === first) {
      head.append(h('span', { style: { left: (d - first) * dayW + 'px' } }, date.toLocaleDateString(LOCALE, { month: 'short', year: 'numeric', timeZone: 'UTC' })));
    }
  }
  const rows = h('div', { class: 'tl-rows' });
  const bars = new Map();
  let drawn = 0;
  const row = (c) => {
    drawn++;
    const dates = (patch, input) => {
      if (!input.validity.valid) {
        toast(T('Das Datum wurde nicht übernommen. Möglich sind Tage von 1900 bis 2199.'), 5000);
        input.value = input === start ? c.start || '' : c.due || '';
        return;
      }
      const s = 'start' in patch ? patch.start : c.start, d = 'due' in patch ? patch.due : c.due;
      if (s && d && s > d) {
        toast(T('Der Beginn muss vor der Fälligkeit liegen.'));
        input.value = input === start ? c.start || '' : c.due || '';
        return;
      }
      act(() => updateEl(c.id, patch));
    };
    const start = h('input', { 'data-focus': c.id + ':start', type: 'date', min: '1900-01-01', max: '2199-12-31', value: c.start || '', disabled: readOnly(c), 'aria-label': T`Beginn von „${titleOf(c)}“`, onblur: (e) => e.target.value !== (c.start || '') && dates({ start: e.target.value || undefined }, start) });
    const due = h('input', { 'data-focus': c.id + ':due', type: 'date', min: '1900-01-01', max: '2199-12-31', value: c.due || '', disabled: readOnly(c), 'aria-label': T`Fälligkeit von „${titleOf(c)}“`, onblur: (e) => e.target.value !== (c.due || '') && dates({ due: e.target.value }, due) });
    const track = h('div', { class: 'tl-track', style: { width: width + 'px' } }, today >= first && today <= last ? h('span', { class: 'tl-today', style: { left: (today - first) * dayW + 'px' } }) : null);
    const a = c.start || c.due, b = c.due || c.start, range = rangeOf(c);
    if (range && !fits(range)) track.append(h('span', { class: 'muted small tl-beyond' }, Number.isNaN(range[0] + range[1]) ? T('Ungültiges Datum') : T('Außerhalb des gezeigten Zeitraums')));
    if (range && fits(range)) {
      const [from, to] = range;
      const color = c.color || '#4262ff';
      const bar = h('div', { class: 'tl-bar', title: `${a} – ${b}`, style: { left: (from - first) * dayW + 'px', width: Math.max(dayW, (to - from + 1) * dayW) + 'px', background: color, color: readableOn(color) } }, c.title || '');
      if (!readOnly(c)) {
        const grip = h('span', { class: 'tl-grip' });
        bar.append(grip);
        // Ziehen verschiebt die Karte, der rechte Griff ändert nur die Fälligkeit
        bar.addEventListener('pointerdown', (e) => {
          e.preventDefault();
          const end = e.target === grip;
          const x0 = e.clientX;
          bar.setPointerCapture(e.pointerId);
          ctx.hold(true);
          let shift = 0;
          const move = (ev) => {
            shift = Math.round((ev.clientX - x0) / dayW);
            if (end) bar.style.width = Math.max(dayW, (Math.max(from, to + shift) - from + 1) * dayW) + 'px';
            else bar.style.left = (from + shift - first) * dayW + 'px';
          };
          const up = (ev) => {
            bar.removeEventListener('pointermove', move);
            bar.removeEventListener('pointerup', up);
            bar.removeEventListener('pointercancel', up);
            const now = getEl(c.id);
            if (shift && (ev.type === 'pointercancel' || !now || readOnly(now))) {
              shift = 0;
              ctx.render();
            }
            ctx.hold(false);
            if (!shift) return;
            if (end) act(() => updateEl(c.id, { due: fromDay(Math.max(from, to + shift)) }));
            else act(() => updateEl(c.id, { ...(c.start ? { start: fromDay(from + shift) } : {}), ...(c.due ? { due: fromDay(toDay(c.due) + shift) } : {}) }));
          };
          bar.addEventListener('pointermove', move);
          bar.addEventListener('pointerup', up);
          bar.addEventListener('pointercancel', up);
        });
      }
      track.append(bar);
      bars.set(c.id, bar);
    }
    const by = cardBlockers(c);
    rows.append(h('div', { class: 'tl-row' },
      h('button', { class: 'tl-name', 'data-focus': c.id + ':name', title: T('Auf dem Board zeigen'), onclick: () => jump(c.id, ctx.close) },
        by.length ? h('span', { class: 'tl-blocked', role: 'img', title: blockedText(by), 'aria-label': blockedText(by) }, stillBlocked(by) ? '⛔ ' : '☑ ') : null, titleOf(c)), start, due, track));
  };
  let left = MAX_ROWS + (ctx.shown.get('timeline') || 0), next = null;
  const add = (some) => {
    some.slice(0, left).forEach(row);
    if (!next && some.length > left) next = some[left];
    left = Math.max(0, left - some.length);
  };
  let hidden = 0;
  if (dim) {
    const groups = groupsFor(dim, ctx, { none: false }), placed = place(list, () => 0, groups.of).get(0) || new Map();
    groups.list.forEach((g, i) => {
      const some = placed.get(g.key);
      if (!some) return;
      const fold = `timeline|${dim.id}|${g.key}`, closed = ctx.folded.has(fold);
      rows.append(h('div', { class: 'tl-group' }, h('button', { class: 'card-fold', 'aria-expanded': String(!closed), 'data-focus': 'fold:' + i, onclick: () => ctx.toggle(fold) },
        h('span', { 'aria-hidden': 'true' }, closed ? '▸ ' : '▾ '), g.label, ' ', h('span', { class: 'muted small' }, some.length)), pointsBadge(some)));
      if (closed) hidden += some.length;
      else add(some);
    });
  } else add(list);
  const rest = list.length - hidden - drawn;
  // Die Lage der Balken steht erst fest, wenn die Zeilen im Dialog liegen
  requestAnimationFrame(() => drawLinks(rows, list, bars));
  return h('div', { class: 'timeline' }, list.length ? null : h('p', { class: 'muted pad' }, ctx.all.length ? T('Keine Karte passt zum Filter.') : T('Auf diesem Board gibt es noch keine Karten.')),
    beyond ? h('p', { class: 'muted small', role: 'status' }, beyond === 1 ? T('Eine Karte hat kein gültiges Datum oder liegt weit außerhalb des gezeigten Zeitraums. Sie steht ohne Balken in der Liste.') : T`${beyond} Karten haben kein gültiges Datum oder liegen weit außerhalb des gezeigten Zeitraums. Sie stehen ohne Balken in der Liste.`) : null,
    h('div', { class: 'tl-scroll' }, h('div', { class: 'tl-head' }, h('span', {}, T('Karte')), h('span', {}, T('Beginn')), h('span', {}, T('Fällig am')), head), rows,
      rest > 0 ? h('button', { class: 'btn small', 'data-more': '', onclick: () => {
        ctx.shown.set('timeline', (ctx.shown.get('timeline') || 0) + MAX_ROWS);
        ctx.render();
        if (next) ctx.focus(next.id + ':name');
      } }, T`Weitere anzeigen (${rest})`) : null));
}

// Pfeile vom Ende der blockierenden Karte zum Beginn der blockierten. Startet sie zu früh, wird der Pfeil rot.
function drawLinks(rows, list, bars) {
  if (!rows.isConnected) return;
  const box = rows.getBoundingClientRect();
  const svg = document.createElementNS(SVGNS, 'svg');
  svg.setAttribute('class', 'tl-links');
  svg.setAttribute('aria-hidden', 'true');
  svg.setAttribute('width', rows.scrollWidth);
  svg.setAttribute('height', rows.scrollHeight);
  const tip = (id) => {
    const m = document.createElementNS(SVGNS, 'marker');
    for (const [k, v] of Object.entries({ id, viewBox: '0 0 8 8', refX: 7, refY: 4, markerWidth: 7, markerHeight: 7, orient: 'auto' })) m.setAttribute(k, v);
    const p = document.createElementNS(SVGNS, 'path');
    p.setAttribute('d', 'M0,0 L8,4 L0,8 Z');
    m.append(p);
    return m;
  };
  svg.append(tip('tl-tip'), tip('tl-tip-late'));
  for (const c of list) {
    const to = bars.get(c.id);
    for (const b of cardBlockers(c)) {
      const from = bars.get(b.id);
      if (!from || !to) continue;
      const r1 = from.getBoundingClientRect(), r2 = to.getBoundingClientRect();
      const x1 = r1.right - box.left, y1 = r1.top + r1.height / 2 - box.top;
      const x2 = r2.left - box.left, y2 = r2.top + r2.height / 2 - box.top;
      const late = x2 < x1 + 16;
      const d = late ? `M${x1},${y1} h8 V${(y1 + y2) / 2} H${x2 - 8} V${y2} H${x2}` : `M${x1},${y1} H${x2 - 8} V${y2} H${x2}`;
      const path = document.createElementNS(SVGNS, 'path');
      path.setAttribute('d', d);
      path.setAttribute('class', 'tl-link' + (late ? ' late' : ''));
      path.setAttribute('marker-end', `url(#${late ? 'tl-tip-late' : 'tl-tip'})`);
      path.dataset.from = b.id;
      path.dataset.to = c.id;
      svg.append(path);
    }
  }
  rows.append(svg);
}

const SCROLLERS = '.kanban, .tl-scroll, .card-grid-scroll';

// start: als Standardansicht geöffnet ({ view, focus }, siehe start-view.js). Im Fokus fehlt die Wahl der Ansicht, Schließen zeigt das Board.
app.on('openCardViews', (start = {}) => {
  if (start.view) view = start.view;
  const body = h('div', { class: 'card-views' });
  const added = [], adding = new Set(), shown = new Map(), folded = new Set();
  const drafts = new Map(); // Zelle → Titel, die der Server nicht annahm
  let pending = []; // angelegt, aber noch nicht bestätigt: { id, cell, title }
  const filter = { text: '', open: false, by: new Map() };
  let sig = '', held = false, filterOpen = false, filterDim = 'status';
  const count = h('span', { class: 'muted small', role: 'status' });
  const setHead = (key) => (e) => {
    setPref(key, e.target.value);
    render();
  };
  // status steht als '' in der Auswahl
  const pick = (label, key, dims, now, none) => h('label', { class: (key === 'kanbanBy' ? 'kanban-by' : 'card-by') + ' small' }, label, h('select', { 'data-focus': 'by:' + key, onchange: setHead(key) },
    none ? h('option', { value: 'none' }, T('Keine')) : null, dims.map((d) => h('option', { value: d.id === 'status' ? '' : d.id, selected: d === now }, d.name))));
  const focus = (key) => body.querySelector(`[data-focus="${CSS.escape(key)}"]`)?.focus();
  const show = (id) => {
    view = id;
    render();
    body.querySelector('[aria-selected=true]')?.focus();
  };
  const TABS = [['kanban', T('Kanban')], ['timeline', T('Zeitleiste')], ['matrix', T('Matrix')]];
  const tab = ([id, label], i) => h('button', { role: 'tab', id: 'view-tab-' + id, 'aria-selected': String(view === id), 'aria-controls': 'view-panel', tabindex: view === id ? '0' : '-1', class: 'tpl-cat' + (view === id ? ' active' : ''), onclick: () => show(id),
    onkeydown: (e) => {
      if (start.focus || (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight')) return;
      e.preventDefault();
      show(TABS[(i + (e.key === 'ArrowRight' ? 1 : TABS.length - 1)) % TABS.length][0]);
    } }, label);

  // Merkmale der Ansicht. Ein gelöschtes Feld fällt auf die Vorgabe zurück, Zeilen und Spalten sind nie dasselbe Merkmal.
  const axes = (dims) => {
    if (view === 'timeline') return { rows: prefs.timelineBy === 'none' ? null : dimOf(dims, prefs.timelineBy) };
    const [colKey, rowKey] = view === 'matrix' ? ['matrixCols', 'matrixRows'] : ['kanbanBy', 'kanbanRows'];
    const cols = dimOf(dims, prefs[colKey]) || dims[0];
    let rows = prefs[rowKey] === 'none' ? null : dimOf(dims, prefs[rowKey]);
    if (rows === cols) rows = null;
    if (view === 'matrix' && !rows) rows = dims.find((d) => d !== cols && d.id !== 'status') || dims[0];
    return { colKey, rowKey, cols, rows };
  };

  const panel = () => {
    sig = signature(!!filter.text);
    const dims = dimensions(cardFields()), all = cards(), who = peopleOf(all);
    if (filter.by.has('person')) filter.by.set('person', followPeople(filter.by.get('person'), who));
    const fits = matcher(filter, dims, who, DONE_RE);
    const list = all.filter(fits);
    count.textContent = list.length === all.length ? '' : T`${list.length} von ${all.length} Karten`;
    // Auch beim Tippen in die Suche, das nur diesen Teil neu aufbaut
    const active = [...filter.by.values()].reduce((n, x) => n + x.size, 0) + (filter.text ? 1 : 0) + (filter.open ? 1 : 0);
    body.querySelector('[data-focus="filter"]').textContent = active ? T`Filter (${active})` : T('Filter');
    const { cols, rows } = axes(dims);
    const ctx = { all, list, who, fits, added, adding, drafts, shown, folded, lazy: false, sent: (id, cell, title) => {
      pending = [...pending.filter((x) => !settled(x.id)), { id, cell, title }];
    }, render, focus, close: () => m.close(), hold, toggle: (key) => {
      folded.has(key) ? folded.delete(key) : folded.add(key);
      render();
    } };
    const next = view === 'timeline' ? timeline(rows, ctx) : rows ? grid(cols, rows, ctx) : kanban(cols, ctx);
    const old = body.querySelector('#view-panel'), scroller = old?.querySelector(SCROLLERS);
    const pos = scroller ? [scroller.scrollLeft, scroller.scrollTop] : null;
    const box = h('div', { id: 'view-panel', role: 'tabpanel', 'aria-labelledby': 'view-tab-' + view, class: 'view-panel' }, next);
    if (old) old.replaceWith(box);
    else body.append(box);
    const now = box.querySelector(SCROLLERS);
    if (now && pos) [now.scrollLeft, now.scrollTop] = pos;
  };

  const filterBar = (dims) => {
    const active = [...filter.by].flatMap(([id, keys]) => [...keys].map(([key, label]) => ({ dim: dims.find((d) => d.id === id), id, key, label })));
    const dim = dims.find((d) => d.id === filterDim) || dims[0], all = cards();
    const values = groupsOf(all, dim, peopleOf(all), { onBoard: boardColumns(), done: DONE_RE, none: true, max: 500 }).list.filter((g) => g.key !== REST);
    const value = h('select', { 'data-focus': 'filter:value', 'aria-label': T('Wert') }, values.map((g) => h('option', { value: g.key }, g.label)));
    const search = debounce(panel, 200);
    return h('div', { class: 'row wrap card-filter', role: 'group', 'aria-label': T('Filter') },
      h('input', { type: 'search', 'data-focus': 'filter:text', value: filter.text, placeholder: T('Karten durchsuchen'), 'aria-label': T('Karten durchsuchen'), oninput: (e) => {
        filter.text = e.target.value;
        search();
      } }),
      h('label', { class: 'check small' }, h('input', { type: 'checkbox', 'data-focus': 'filter:open', checked: filter.open, onchange: (e) => {
        filter.open = e.target.checked;
        render();
      } }), T('Nur offene')),
      h('form', { class: 'row', onsubmit: (e) => {
        e.preventDefault();
        const g = values.find((x) => x.key === value.value);
        if (!g) return;
        if (!filter.by.has(dim.id)) filter.by.set(dim.id, new Map());
        filter.by.get(dim.id).set(g.key, g.label);
        render();
      } }, h('select', { 'data-focus': 'filter:dim', 'aria-label': T('Merkmal'), onchange: (e) => {
        filterDim = e.target.value;
        render();
      } }, dims.map((d) => h('option', { value: d.id, selected: d === dim }, d.name))), value, h('button', { class: 'btn small', type: 'submit', 'data-focus': 'filter:add' }, T('Filtern'))),
      active.map((f, i) => h('button', { class: 'btn small card-chip', 'data-focus': 'chip:' + i, title: T('Filter entfernen'), 'aria-label': T`Filter entfernen: ${`${f.dim.name}: ${f.label}`}`, onclick: () => {
        filter.by.get(f.id).delete(f.key);
        if (!filter.by.get(f.id).size) filter.by.delete(f.id);
        render();
      } }, `${f.dim.name}: ${f.label} ✕`)),
      h('button', { class: 'btn small', 'data-focus': 'filter:reset', onclick: () => {
        Object.assign(filter, { text: '', open: false });
        filter.by.clear();
        render();
        focus('filter:text');
      } }, T('Zurücksetzen')));
  };

  const render = () => {
    const dims = dimensions(cardFields());
    for (const id of filter.by.keys()) if (!dims.some((d) => d.id === id)) filter.by.delete(id);
    // Nach dem Neuaufbau bleibt der Fokus auf demselben Feld
    const ae = document.activeElement;
    const key = ae && body.contains(ae) ? ae.dataset.focus || (ae.getAttribute('role') === 'tab' ? 'tab' : 'other') : null;
    const { colKey, rowKey, cols, rows } = axes(dims);
    const bars = [h('div', { class: 'row wrap card-tools' }, h('div', { class: 'row', role: 'tablist', 'aria-label': T('Ansicht') }, TABS.filter(([id]) => !start.focus || id === view).map(tab)),
      h('button', { class: 'btn small', 'data-focus': 'filter', 'aria-expanded': String(filterOpen), onclick: () => {
        filterOpen = !filterOpen;
        render();
        if (filterOpen) focus('filter:text');
      } }, T('Filter')), count, h('span', { class: 'spacer' }),
      view === 'timeline' ? pick(T('Gruppieren nach'), 'timelineBy', dims, rows, true) : [
        pick(T('Spalten nach'), colKey, dims.filter((d) => view === 'kanban' || d !== rows), cols),
        pick(T('Zeilen nach'), rowKey, dims.filter((d) => d !== cols), rows, view === 'kanban')],
      view !== 'timeline' && rows ? h('label', { class: 'check small' }, h('input', { type: 'checkbox', 'data-focus': 'empty', checked: !!prefs.cardsHideEmpty, onchange: (e) => {
        setPref('cardsHideEmpty', e.target.checked);
        render();
      } }), T('Leere ausblenden')) : null)];
    if (filterOpen) bars.push(filterBar(dims));
    body.querySelectorAll('.card-tools, .card-filter').forEach((x) => x.remove());
    body.prepend(...bars);
    panel();
    if (key) (body.querySelector(`[data-focus="${CSS.escape(key)}"]`) || body.querySelector('[aria-selected=true]'))?.focus();
  };
  const m = modal(start.focus ? app.name : T('Kanban, Zeitleiste und Matrix'), body, { wide: true, onClose: () => {
    app.off('render', watch);
    app.off('blocked', giveBack);
  } });
  m.box.classList.add('views');
  if (start.focus) {
    m.box.parentElement.classList.add('focus');
    m.box.querySelector('.modal-head').append(h('button', { type: 'button', class: 'btn small', id: 'btn-whole-board', onclick: () => m.close() }, T('Ganzes Board öffnen')));
  }
  // Änderungen anderer erscheinen sofort, außer es wird gerade ein Feld bearbeitet oder etwas gezogen: Ein Neuaufbau nähme das Gezogene weg
  const watch = throttle(() => {
    if (!body.isConnected || held || signature(!!filter.text) === sig) return;
    // Ein Neuaufbau schlösse eine offene Auswahlliste. Für ihr Schließen gibt es kein Ereignis.
    if (listOpen()) return void setTimeout(watch, 500);
    // Beim Tippen in ein Feld nicht dazwischenfunken; der Stand folgt, sobald es verlassen wird
    const ae = document.activeElement;
    if (ae?.dataset.focus === 'filter:text' && body.contains(ae)) return panel();
    if (ae && body.contains(ae) && ae.tagName === 'INPUT' && ae.type !== 'checkbox') return;
    render();
  }, 500);
  // Wo es :open noch nicht gibt, gilt die Liste ab Klick oder Taste als offen, bis gewählt, abgebrochen oder das Feld verlassen wird
  let opened = null;
  const listOpen = () => {
    const ae = document.activeElement;
    if (ae?.tagName !== 'SELECT' || !body.contains(ae)) return false;
    return CSS.supports('selector(select:open)') ? ae.matches(':open') : opened === ae;
  };
  body.addEventListener('pointerdown', (e) => {
    const select = e.target.closest?.('select');
    opened = select && select !== opened ? select : null;
  });
  body.addEventListener('keydown', (e) => {
    if (e.target.tagName !== 'SELECT') return;
    if (e.key === ' ' || e.key === 'Enter' || (e.altKey && /^Arrow(Up|Down)$/.test(e.key))) opened = opened === e.target ? null : e.target;
    else if (e.key === 'Escape') opened = null;
  });
  for (const type of ['change', 'focusout']) body.addEventListener(type, () => { opened = null; }, true);

  const settled = (id) => app.els.has(id) && !app.sync.openOps(id).length;
  // Abgelehnt: Die Karte ist wieder weg, ihr Titel kommt ins Feld zurück
  const giveBack = () => {
    const lost = pending.filter((x) => !app.els.has(x.id));
    pending = pending.filter((x) => app.els.has(x.id) && !settled(x.id));
    if (!lost.length) return;
    for (const { cell, title } of lost) {
      drafts.set(cell, [...(drafts.get(cell) || []), title]);
      adding.add(cell);
    }
    // Was inzwischen getippt wurde, hat Vorrang und bleibt zuerst im Feld
    const ae = document.activeElement, key = ae && body.contains(ae) ? ae.dataset.focus : '';
    const typed = key?.startsWith('new:') ? ae.value : '';
    render();
    const input = typed && body.querySelector(`[data-focus="${CSS.escape(key)}"]`);
    if (input && input.value !== typed) {
      const cell = lost.find((x) => drafts.get(x.cell)?.[0] === input.value)?.cell;
      if (cell) drafts.get(cell).unshift(typed);
      input.value = typed;
    }
  };
  const hold = (on) => {
    held = on;
    if (!on) setTimeout(watch, 0);
  };
  render();
  app.on('render', watch);
  app.on('blocked', giveBack);
  body.addEventListener('focusout', () => setTimeout(watch, 0));
});
