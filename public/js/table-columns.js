// Spalten einer Tabelle einrichten (Typ, Auswahlwerte, Hervorhebung), Werte passend zum Typ wählen und unter der Spalte auswerten.
// Was die Angaben bedeuten und welche gelten, steht in table-fields.js; der Server prüft sie mit demselben Code.
import { T } from './i18n.js';
import { h, modal, toast, ICONS } from './util.js';
import { app, act, getEl, isLocked, tablePatch, tableStruct, toScreen, setSelection, startEdit, refuseEdit, tableFull, tableOrder } from './core.js';
import { tableLayout, rectOf, tableSize as sizeOf } from './render.js';
import { menuAt, popover, closePop } from './menu.js';
import { assignablePeople } from './ui.js';

const F = globalThis.TableFields, Formula = globalThis.TableFormula;
const TYPES = [['text', T('Text')], ['number', T('Zahl')], ['currency', T('Währung')], ['percent', T('Prozent')], ['progress', T('Fortschrittsbalken')], ['date', T('Datum')], ['select', T('Auswahl')], ['person', T('Person')]];
const COLORS = { gray: T('Grau'), red: T('Rot'), orange: T('Orange'), yellow: T('Gelb'), green: T('Grün'), blue: T('Blau'), purple: T('Violett') };
const OPS = { gt: T('größer als'), ge: T('größer oder gleich'), lt: T('kleiner als'), le: T('kleiner oder gleich'), eq: T('gleich'), ne: T('nicht gleich'), has: T('enthält'), empty: T('ist leer'), filled: T('ist ausgefüllt') };
const DATE_OPS = { ...OPS, gt: T('nach dem'), ge: T('am oder nach dem'), lt: T('vor dem'), le: T('am oder vor dem') };
const ORDERED = (t) => F.NUMERIC.has(t) || t === 'date';

const letter = (c) => Formula.refName(0, c).slice(0, -1);
const cellText = (t, r, c) => String(t.cells?.[r]?.[c] ?? '');
export const columnTitle = (t, c) => (t.header !== false && cellText(t, 0, c).trim().slice(0, 40)) || T`Spalte ${letter(c)}`;
export const columnType = (t, c) => TYPES.find(([k]) => k === (t.colDefs?.[c]?.t || 'text'))[1];

const colorSelect = (value) => h('select', { 'aria-label': T('Farbe') }, Object.entries(COLORS).map(([k, l]) => h('option', { value: k, selected: k === value }, l)));
const removeBtn = (label, onclick) => h('button', { type: 'button', class: 'icon-btn small', title: label, 'aria-label': label, html: ICONS.trash, onclick });

/** Dialog für eine Spalte. Ändern andere inzwischen die Tabelle, wandert er mit seiner Spalte mit. */
export function openColumn(id, c) {
  const start = getEl(id);
  if (!start || app.viewOnly || isLocked(start)) return;
  let col = c;
  const def = start.colDefs?.[c] || { t: 'text' };
  const type = h('select', { id: 'col-type', onchange: () => show() }, TYPES.map(([k, l]) => h('option', { value: k, selected: k === def.t }, l)));
  const digits = h('select', {}, [['', T('Wie eingegeben')], ...Array.from({ length: F.MAX_DECIMALS + 1 }, (_, i) => [i, String(i)])].map(([v, l]) => h('option', { value: v, selected: String(def.d ?? '') === String(v) }, l)));
  const currency = h('select', {}, F.CURRENCIES.map((k) => h('option', { value: k, selected: k === (def.cur || 'EUR') }, k)));
  const tell = h('input', { type: 'checkbox', checked: !def.mute }), due = h('input', { type: 'checkbox', checked: !!def.due });
  const tellBox = h('label', { class: 'check' }, tell, T('Personen benachrichtigen, die hier eingetragen werden')), dueBox = h('label', { class: 'check' }, due, T('Personen der Zeile vor diesem Datum erinnern'));
  const digitsBox = h('label', {}, T('Nachkommastellen'), digits), currencyBox = h('label', {}, T('Währung'), currency);

  // Auswahlwerte. was: bisheriger Name, damit Umbenennen die Zellen mitnimmt
  const options = h('div', { class: 'col-rows' });
  const addOption = (o = {}) => {
    const name = h('input', { type: 'text', maxlength: F.MAX_NAME, value: o.n || '', 'aria-label': T('Auswahlwert') });
    const row = h('div', { class: 'col-row' }, name, colorSelect(o.c || 'gray'), removeBtn(T('Auswahlwert entfernen'), () => row.remove()));
    row.was = o.n || null;
    options.append(row);
    return name;
  };
  const optionBox = h('fieldset', { class: 'col-set' }, h('legend', {}, T('Auswahlwerte')), options,
    h('button', { type: 'button', class: 'btn small', onclick: () => (options.children.length < F.MAX_OPTIONS ? addOption().focus() : toast(T`Höchstens ${F.MAX_OPTIONS} Auswahlwerte`)) }, T('Auswahlwert hinzufügen')));
  const readOptions = () => [...options.children].map((row) => ({ was: row.was, n: F.line(row.querySelector('input').value, F.MAX_NAME), c: row.querySelector('select').value })).filter((o) => o.n);

  const rules = h('div', { class: 'col-rows' });
  const addRule = (r = {}) => {
    const names = type.value === 'date' ? DATE_OPS : OPS;
    const op = h('select', { 'aria-label': T('Bedingung'), onchange: () => value.classList.toggle('hidden', F.NO_VALUE.has(op.value)) },
      F.OPS.filter((k) => ORDERED(type.value) || !F.ORDER.has(k) || k === r.op).map((k) => h('option', { value: k, selected: k === r.op }, names[k])));
    const value = h('input', { type: 'text', maxlength: F.MAX_NAME, value: r.v || '', 'aria-label': T('Vergleichswert') });
    const row = h('div', { class: 'col-row' }, op, value, colorSelect(r.c || 'yellow'), removeBtn(T('Bedingung entfernen'), () => row.remove()));
    rules.append(row);
    value.classList.toggle('hidden', F.NO_VALUE.has(op.value));
    return op;
  };
  const readRules = () => [...rules.children].map((row) => {
    const [op, color] = row.querySelectorAll('select');
    return { op: op.value, v: row.querySelector('input').value, c: color.value };
  });
  const ruleBox = h('fieldset', { class: 'col-set' }, h('legend', {}, T('Zellen hervorheben')), rules,
    h('button', { type: 'button', class: 'btn small', onclick: () => (rules.children.length < F.MAX_RULES ? addRule().focus() : toast(T`Höchstens ${F.MAX_RULES} Bedingungen`)) }, T('Bedingung hinzufügen')),
    h('p', { class: 'muted small' }, T('Die erste zutreffende Bedingung zählt.')));

  const read = () => F.cleanDef({ t: type.value, ...(digits.value !== '' ? { d: Number(digits.value) } : {}), cur: currency.value, opts: readOptions(), rules: readRules(), mute: !tell.checked, due: due.checked });
  const note = h('p', { class: 'muted small', 'aria-live': 'polite' });
  const check = () => {
    const t = getEl(id);
    const next = read();
    if (!t || !next) return note.replaceChildren(T('Der Inhalt der Zellen bleibt immer erhalten, der Typ ändert nur die Anzeige.'));
    const trial = { ...t, colDefs: Array.from({ length: sizeOf(t).cols }, (_, i) => (i === col ? next : null)) };
    const calc = Formula.compute(trial);
    let bad = 0;
    for (let r = 0; r < sizeOf(t).rows; r++) if (F.view(trial, calc, r, col, 'de')?.bad) bad++;
    note.replaceChildren(T('Der Inhalt der Zellen bleibt immer erhalten, der Typ ändert nur die Anzeige.') + (bad ? ' ' + (bad === 1 ? T('Eine Zelle passt nicht zu diesem Typ und wird gekennzeichnet.') : T`${bad} Zellen passen nicht zu diesem Typ und werden gekennzeichnet.`) : ''));
  };
  const show = () => {
    const t = getEl(id);
    digitsBox.classList.toggle('hidden', !['number', 'currency', 'percent'].includes(type.value));
    currencyBox.classList.toggle('hidden', type.value !== 'currency');
    tellBox.classList.toggle('hidden', type.value !== 'person');
    dueBox.classList.toggle('hidden', type.value !== 'date');
    optionBox.classList.toggle('hidden', type.value !== 'select');
    // Vorschlag aus dem, was schon in der Spalte steht
    if (type.value === 'select' && !options.children.length && t) {
      const names = new Map();
      for (let r = t.header !== false ? 1 : 0; r < sizeOf(t).rows; r++) {
        const s = Formula.isFormula(cellText(t, r, col)) ? '' : F.line(cellText(t, r, col), F.MAX_NAME);
        if (s && !names.has(s.toLowerCase())) names.set(s.toLowerCase(), s);
      }
      const colors = ['blue', 'green', 'yellow', 'orange', 'purple', 'red'];
      if (names.size) [...names.values()].slice(0, F.MAX_OPTIONS).forEach((n, i) => addOption({ n, c: colors[i % colors.length] }));
      else addOption();
    }
    const kept = readRules();
    rules.replaceChildren();
    kept.forEach(addRule);
    check();
  };

  const form = h('form', { class: 'form table-column', oninput: check, onsubmit: (e) => {
    e.preventDefault();
    const t = getEl(id);
    if (refuseEdit(t?.type === 'table' ? t : null)) return;
    if (type.value === 'select' && !readOptions().length) return toast(T('Trage mindestens einen Auswahlwert ein.'));
    if (readRules().some((r) => !F.NO_VALUE.has(r.op) && !r.v.trim())) return toast(T('Jede Bedingung braucht einen Vergleichswert.'));
    const next = read();
    const cells = [];
    const renamed = new Map(type.value === 'select' ? readOptions().filter((o) => o.was && o.was !== o.n).map((o) => [o.was.toLowerCase(), o.n]) : []);
    if (renamed.size) {
      for (let r = 0; r < sizeOf(t).rows; r++) {
        const to = F.defAt({ ...t, colDefs: Array(sizeOf(t).cols).fill(def) }, r, col) && renamed.get(cellText(t, r, col).trim().toLowerCase());
        if (to) cells.push([r, col, to]);
      }
    }
    m.close();
    if (cells.length || JSON.stringify(next) !== JSON.stringify(t.colDefs?.[col] || null)) act(() => tablePatch(t, { defs: [[col, next]], ...(cells.length ? { cells } : {}) }));
  } },
  h('label', {}, T('Typ'), type), h('div', { class: 'form-row' }, digitsBox, currencyBox), tellBox, dueBox, optionBox, ruleBox, note,
  h('div', { class: 'form-actions' }, h('button', { type: 'button', class: 'btn', onclick: () => m.close() }, T('Abbrechen')), h('button', { type: 'submit', class: 'btn primary' }, T('Speichern'))));

  const follow = (op) => {
    if (op.id !== id || !op.action.endsWith('Cols')) return;
    const at = globalThis.TableOps.mapCell(op, 0, col);
    if (at) col = at[1];
    else {
      m.close();
      toast(T('Die Spalte wurde inzwischen gelöscht.'));
    }
  };
  (def.opts || []).forEach(addOption);
  (def.rules || []).forEach(addRule);
  const m = modal(T`Spalte „${columnTitle(start, c)}“`, form, { onClose: () => app.off('tablemoved', follow) });
  app.on('tablemoved', follow);
  show();
}

/* ---------------- Werte wählen ---------------- */

const setCell = (id, r, c, text) => {
  const t = getEl(id);
  if (t?.type === 'table' && r < t.rows && c < t.cols && !isLocked(t) && !app.viewOnly && cellText(t, r, c) !== text) act(() => tablePatch(t, { cells: [[r, c, text]] }));
};

// Zelle, solange ihre Auswahl offen ist: Fügt jemand eine Zeile ein, trifft die Wahl trotzdem die richtige
function track(id, cell) {
  const at = { cell };
  const follow = (op) => {
    if (op.id === id && at.cell) at.cell = globalThis.TableOps.mapCell(op, ...at.cell);
  };
  app.on('tablemoved', follow);
  at.stop = () => app.off('tablemoved', follow);
  at.set = (text) => at.cell && setCell(id, ...at.cell, text);
  return at;
}

function cellBox(t, [r, c]) {
  const { xs, ys } = tableLayout(t);
  const [, , r1, c1] = rectOf(t, r, c);
  const s = document.getElementById('stage').getBoundingClientRect();
  const a = toScreen(xs[c], ys[r]), b = toScreen(xs[c1 + 1], ys[r1 + 1]);
  return { left: s.left + a.x, right: s.left + b.x, top: s.top + a.y, bottom: s.top + b.y, width: b.x - a.x, height: b.y - a.y };
}

// Beim Bearbeiten einer Zelle mit Auswahl, Datum oder Person erscheint die passende Eingabe. „Als Text eingeben“ führt zum gewohnten Feld.
app.cellPicker = (t, cell) => {
  const def = F.defAt(t, ...cell);
  if (!def || !['select', 'date', 'person'].includes(def.t) || Formula.isFormula(cellText(t, ...cell))) return false;
  const cur = cellText(t, ...cell).trim();
  const box = cellBox(t, cell);
  const at = track(t.id, cell);
  const typed = { label: T('Als Text eingeben …'), icon: 'edit', onClick: () => at.cell && startEdit(t.id, { cell: at.cell, selectAll: false, typed: true }) };
  const clear = cur ? { label: T('Leeren'), icon: 'close', onClick: () => at.set('') } : null;
  setSelection([t.id]);
  app.cellSel = { id: t.id, r0: cell[0], c0: cell[1], r1: cell[0], c1: cell[1] };
  app.emit('selection');
  if (def.t === 'select') {
    menuAt(box.left, box.bottom, [...(def.opts || []).map((o) => ({ label: o.n, checked: F.optionOf(def, cur) === o, onClick: () => at.set(o.n) })), '-', clear, typed]);
  } else if (def.t === 'person') {
    assignablePeople().then((people) => {
      if (!at.cell || app.editing || !app.sel.has(t.id)) return;
      const names = [...new Set(people.filter((p) => !p.guest).map((p) => p.displayName).filter(Boolean))].slice(0, 100);
      menuAt(box.left, box.bottom, [...names.map((n) => ({ label: n, checked: n === cur, onClick: () => at.set(n) })), '-', clear, typed]);
    });
  } else {
    const parsed = F.parseDate(cur);
    const input = h('input', { type: 'date', value: parsed === null ? '' : F.isoDate(parsed), 'aria-label': T('Datum') });
    const anchor = { getBoundingClientRect: () => box, contains: () => false };
    const done = () => {
      const v = input.value;
      closePop();
      // Steht in der Zelle etwas anderes als ein Datum, beginnt das Feld leer: Das heißt nicht „löschen“
      if (v || parsed !== null) at.set(v);
    };
    popover(anchor, h('form', { class: 'form cell-date', onsubmit: (e) => {
      e.preventDefault();
      done();
    } }, input, h('div', { class: 'form-actions', style: { flexWrap: 'wrap' } }, cur && parsed === null ? h('button', { type: 'button', class: 'btn small', onclick: () => {
      closePop();
      clear.onClick();
    } }, clear.label) : null, h('button', { type: 'button', class: 'btn small', onclick: () => {
      closePop();
      typed.onClick();
    } }, T('Als Text eingeben …')), h('button', { type: 'submit', class: 'btn primary small' }, T('Übernehmen')))));
    input.focus();
  }
  return true;
};

/* ---------------- Auswerten ---------------- */

/** Summe, Mittelwert oder Anzahl unter die Spalte schreiben. Steht dort schon ein Ergebnis, ersetzt es das. */
export function columnTotal(id, c, name) {
  const t = getEl(id);
  if (!t || app.viewOnly || isLocked(t)) return;
  const top = t.header !== false ? 1 : 0;
  const total = (r, col = c) => Formula.aggregates(cellText(t, r, col));
  let last = sizeOf(t).rows - 1;
  while (last >= top && (total(last) || !cellText(t, last, c).trim())) last--;
  if (last < top) return toast(T('In dieser Spalte steht noch nichts'));
  // Vorhandenes Ergebnis dieser Spalte, sonst die Zeile, in der andere Spalten ihres haben, sonst die erste freie
  const below = Array.from({ length: sizeOf(t).rows - 1 - last }, (_, i) => last + 1 + i).filter((r) => rectOf(t, r, c).join() === [r, c, r, c].join());
  let at = below.find((r) => total(r)) ?? below.find((r) => Array.from({ length: sizeOf(t).cols }, (_, col) => total(r, col)).some(Boolean)) ?? below[0];
  act(() => {
    let table = t;
    if (at === undefined) {
      at = t.rows;
      table = tableStruct(t, { action: 'insertRows', at, count: 1, size: t.h / t.rows });
      if (!table) return tableFull();
    }
    tablePatch(table, { cells: [[at, c, `=${name}(${Formula.refName(top, c)}:${Formula.refName(at - 1, c)})`]] });
  });
}

/** Menü zu einer Spalte */
export function columnItems(t, c) {
  const numeric = F.NUMERIC.has(t.colDefs?.[c]?.t || 'number');
  return [
    { label: T`Typ: ${columnType(t, c)} …`, icon: 'settings', onClick: () => openColumn(t.id, c) },
    { header: T('Zeilen ordnen') },
    { label: T('Aufsteigend ordnen'), icon: 'chevUp', onClick: () => tableOrder(t.id, [{ c, desc: false }]) },
    { label: T('Absteigend ordnen'), icon: 'chevDown', onClick: () => tableOrder(t.id, [{ c, desc: true }]) },
    { header: T('Unter der Spalte') },
    numeric ? { label: T('Summe'), icon: 'sigma', onClick: () => columnTotal(t.id, c, T('SUMME')) } : null,
    numeric ? { label: T('Mittelwert'), icon: 'sigma', onClick: () => columnTotal(t.id, c, T('MITTELWERT')) } : null,
    { label: T('Anzahl ausgefüllter Zellen'), icon: 'sigma', onClick: () => columnTotal(t.id, c, T('ANZAHL2')) },
  ];
}

/* ---------------- Zeilen ordnen ---------------- */

const MAX_KEYS = 3;

/** Dialog: Zeilen einmalig nach bis zu drei Spalten ordnen, für alle. Seine Angaben wandern mit ihren Spalten mit. */
export function openRowOrder(id, c = 0) {
  if (refuseEdit(getEl(id)?.type === 'table' ? getEl(id) : null)) return;
  let keys = Array.from({ length: MAX_KEYS }, (_, i) => ({ c: i ? null : c, desc: false }));
  const box = h('div', { class: 'col-rows' });
  const fill = () => {
    const t = getEl(id), at = box.contains(document.activeElement) ? document.activeElement.dataset.focus : null;
    if (t?.type !== 'table') return;
    const cols = Array.from({ length: sizeOf(t).cols }, (_, i) => i);
    box.replaceChildren(...keys.map((key, i) => h('div', { class: 'col-row' },
      h('select', { 'data-focus': `col${i}`, 'aria-label': [T('Zuerst nach'), T('Dann nach'), T('Zuletzt nach')][i], onchange: (e) => (key.c = e.target.value === '' ? null : Number(e.target.value)) },
        i ? h('option', { value: '', selected: key.c === null }, T('Keine weitere Spalte')) : null,
        cols.map((k) => h('option', { value: k, selected: k === key.c }, columnTitle(t, k)))),
      h('select', { 'data-focus': `dir${i}`, 'aria-label': T('Reihenfolge'), onchange: (e) => (key.desc = e.target.value === 'desc') },
        h('option', { value: 'asc', selected: !key.desc }, T('Aufsteigend')), h('option', { value: 'desc', selected: key.desc }, T('Absteigend'))))));
    if (at) box.querySelector(`[data-focus="${at}"]`)?.focus();
  };
  const form = h('form', { class: 'form row-order', onsubmit: (e) => {
    e.preventDefault();
    if (refuseEdit(getEl(id)?.type === 'table' ? getEl(id) : null)) return;
    const by = keys.filter((k, i) => k.c !== null && keys.findIndex((x) => x.c === k.c) === i);
    m.close();
    tableOrder(id, by);
  } }, box, h('p', { class: 'muted small' }, T('Ordnet die Zeilen einmal, für alle auf dem Board. Kopfzeile, Ergebniszeilen und leere Zeilen am Ende bleiben stehen, leere Zellen kommen zuletzt.')),
  h('p', { class: 'muted small' }, T('Daten ordnen sich nur in Spalten vom Typ „Datum“ nach ihrem Wert, sonst wie Text.')),
  h('div', { class: 'form-actions' }, h('button', { type: 'button', class: 'btn', onclick: () => m.close() }, T('Abbrechen')), h('button', { type: 'submit', class: 'btn primary' }, T('Ordnen'))));
  const follow = (op) => {
    if (op.id !== id || !op.action.endsWith('Cols')) return;
    keys = keys.map((k) => (k.c === null ? k : { ...k, c: globalThis.TableOps.mapCell(op, 0, k.c)?.[1] ?? null }));
    if (keys[0].c === null) keys[0].c = 0;
    setTimeout(fill); // Der neue Stand der Tabelle folgt erst
  };
  const m = modal(T('Zeilen ordnen'), form, { onClose: () => app.off('tablemoved', follow) });
  app.on('tablemoved', follow);
  fill();
  box.querySelector('select').focus();
}
