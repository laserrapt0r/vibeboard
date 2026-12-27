// Tabellen aus fertigen Zeilen auf das Board legen: aus einer Tabellendatei oder aus einem Abstimmungsergebnis
import { T } from './i18n.js';
import { h, modal, toast, measure, wrap } from './util.js';
import { app, act, setEl, setSelection, makeElement, freeCenter, reveal } from './core.js';
import { LH } from './render.js';

const SIZE = 14;
const PAD_X = 16, PAD_Y = 12; // Innenabstand einer Zelle in render.js
const MIN_W = 60, MAX_W = 320;

/** Spalten so breit wie ihr Inhalt (bis zu einer Grenze), Zeilen so hoch, dass alles hineinpasst */
export function tableSize(rows) {
  const cols = Math.max(1, ...rows.map((r) => r.length));
  const bold = (r) => r === 0;
  const colW = Array.from({ length: cols }, (_, c) => Math.min(MAX_W, Math.max(MIN_W, ...rows.map((row, r) => Math.max(...String(row[c] ?? '').split('\n').map((l) => measure(l, SIZE, bold(r)))) + PAD_X + 2))));
  const rowH = rows.map((row, r) => Math.max(...colW.map((w, c) => wrap(String(row[c] ?? ''), w - PAD_X, SIZE, bold(r)).length), 1) * SIZE * LH + PAD_Y + 6);
  const sum = (list) => list.reduce((a, b) => a + b, 0);
  return { cols, w: Math.round(sum(colW)), h: Math.round(sum(rowH)), colW: colW.map((v) => v / sum(colW)), rowH: rowH.map((v) => v / sum(rowH)) };
}

// Der Server nimmt Elemente bis 8 MB an. Weit darunter bleiben: Eine abgelehnte Tabelle verschwände sonst gleich wieder.
const MAX_CHARS = 2e6;
function fitTexts(rows) {
  const size = (max) => rows.reduce((n, r) => n + r.reduce((m, v) => m + Math.min(String(v ?? '').length, max), 0), 0);
  const max = [Infinity, 5000, 2000, 1000, 500, 200].find((m) => size(m) <= MAX_CHARS) ?? 100;
  return { rows: rows.map((r) => r.map((v) => (String(v ?? '').length > max ? String(v).slice(0, max - 1) + '…' : v))), short: max !== Infinity };
}

/** Legt die Zeilen als Tabelle ab. Liefert true, wenn dafür lange Texte gekürzt wurden. */
export function placeTable(all, extra = {}) {
  const { rows, short } = fitTexts(all);
  const { cols, ...size } = tableSize(rows);
  const cells = rows.map((r) => Array.from({ length: cols }, (_, c) => String(r[c] ?? '')));
  const at = freeCenter(size.w, size.h);
  const el = makeElement('table', at.x, at.y, { x: at.x - size.w / 2, y: at.y - size.h / 2, ...size, rows: rows.length, cols, cells, header: true, fontSize: SIZE, ...extra });
  act(() => setEl(el));
  setSelection([el.id]);
  reveal(el);
  return short;
}

/* ---------------- Tabellendatei ---------------- */

const input = h('input', { type: 'file', id: 'table-file', 'aria-label': T('Tabellendatei'), style: { display: 'none' } });
document.body.append(input);

const place = (sheet) => {
  if (app.viewOnly) return toast(T('Du darfst dieses Board nur ansehen.'));
  const short = placeTable(sheet.rows) || sheet.short;
  const text = sheet.cut ? T`Tabelle eingefügt, gekürzt auf ${sheet.rows.length} Zeilen und ${sheet.rows[0].length} Spalten` : T('Tabelle eingefügt');
  toast(text + (short ? T('. Lange Texte wurden gekürzt.') : ''), sheet.cut || short ? 6000 : undefined);
};

function chooseSheet(sheets) {
  const pick = h('select', {}, sheets.map((s, i) => h('option', { value: i }, `${s.name || T`Blatt ${i + 1}`} (${s.rows.length} × ${s.rows[0].length})`)));
  const m = modal(T('Tabelle aus Datei'), h('form', { class: 'form', onsubmit: (e) => {
    e.preventDefault();
    m.close();
    place(sheets[Number(pick.value)]);
  } },
  h('label', {}, T('Tabellenblatt'), pick),
  h('div', { class: 'form-actions' }, h('button', { type: 'button', class: 'btn', onclick: () => m.close() }, T('Abbrechen')), h('button', { type: 'submit', class: 'btn primary' }, T('Einfügen')))));
}

input.addEventListener('change', async () => {
  const file = input.files[0];
  input.value = '';
  if (!file) return;
  try {
    const { readTableFile } = await import('./table-file.js');
    const sheets = await readTableFile(file);
    if (!sheets.length) toast(T('Die Datei enthält keine Werte.'));
    else if (sheets.length === 1) place(sheets[0]);
    else chooseSheet(sheets);
  } catch (e) {
    // Eigene Meldungen sind übersetzt; alles andere heißt: Die Datei ist kein lesbares Archiv
    toast(e.shown ? e.message : T`„${file.name}“ konnte nicht gelesen werden. Ist die Datei beschädigt?`, 6000);
  }
});

app.on('importTable', () => {
  if (app.viewOnly) return;
  input.accept = '.xlsx,.ods,.csv,.tsv,.txt';
  input.click();
});
