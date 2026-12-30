'use strict';
// Verbundene Tabellenzellen (public/js/table-ops.js): zufällige Folgen von Einfügen, Löschen und Verbinden gegen ein einfaches Modell.
// Aufruf: npm run test:table
const Ops = require('../public/js/table-ops.js');
const Formula = require('../public/js/table-formula.js');
const { sanitizeElement } = require('../lib/sanitize');

let failed = 0;
const check = (ok, msg) => {
  if (ok) return;
  failed++;
  if (failed <= 10) console.error('✗ ' + msg);
};
const eq = (a, b, msg) => check(JSON.stringify(a) === JSON.stringify(b), `${msg}: ${JSON.stringify(a)} statt ${JSON.stringify(b)}`);

function random(seed) {
  let s = seed * 7919;
  return (n) => {
    s = (s * 1103515245 + 12345) & 0x7fffffff;
    return Math.floor((s / 0x7fffffff) * n) % n;
  };
}
const table = (rows, cols, text = (r, c) => `${r}/${c}`) => ({
  id: 't', type: 'table', x: 0, y: 0, w: cols * 100, h: rows * 40, rows, cols, cells: Array.from({ length: rows }, (_, r) => Array.from({ length: cols }, (_, c) => text(r, c))),
});
const merge = (t, [r0, c0, r1, c1]) => Ops.applyPatch(t, { styles: [[r0, c0, Ops.withSpan(t.styles?.[r0]?.[c0], r1 - r0 + 1, c1 - c0 + 1)]] });

/* ---------------- Einzelfälle ---------------- */

const base = merge(table(5, 5), [1, 1, 3, 2]);
eq(Ops.merges(base), [[1, 1, 3, 2]], 'Bereich');
eq(Ops.rectOf(Ops.merges(base), 2, 2), [1, 1, 3, 2], 'verdeckte Zelle');
eq(Ops.rectOf(Ops.merges(base), 0, 0), [0, 0, 0, 0], 'einzelne Zelle');
eq(Ops.cover([[1, 1, 3, 2], [3, 3, 4, 4]], [0, 2, 3, 3]), [0, 1, 4, 4], 'Auswahl wächst über mehrere Bereiche');
const after = (s) => Ops.applyStruct(base, s);
eq(Ops.merges(after({ action: 'insertRows', at: 2, count: 2 })), [[1, 1, 5, 2]], 'Einfügen mitten im Bereich');
eq(Ops.merges(after({ action: 'insertRows', at: 1, count: 1 })), [[2, 1, 4, 2]], 'Einfügen davor');
eq(Ops.merges(after({ action: 'insertRows', at: 4, count: 1 })), [[1, 1, 3, 2]], 'Einfügen dahinter');
eq(Ops.merges(after({ action: 'insertCols', at: 2, count: 1 })), [[1, 1, 3, 3]], 'Spalte mitten im Bereich');
eq(Ops.merges(after({ action: 'deleteRows', at: 2, count: 1 })), [[1, 1, 2, 2]], 'Löschen mitten im Bereich');
eq(Ops.merges(after({ action: 'deleteRows', at: 1, count: 3 })), [], 'ganzer Bereich gelöscht');
const cut = after({ action: 'deleteRows', at: 0, count: 2 });
eq(Ops.merges(cut), [[0, 1, 1, 2]], 'Anfang gelöscht');
eq(cut.cells[0][1], '1/1', 'Inhalt überlebt das Löschen des Anfangs');
eq(Ops.merges(after({ action: 'deleteCols', at: 1, count: 1 })), [[1, 1, 3, 1]], 'erste Spalte gelöscht');
eq(after({ action: 'deleteCols', at: 1, count: 1 }).cells[1][1], '1/1', 'Inhalt überlebt das Löschen der ersten Spalte');
// Überlappung: der obere gilt, über den Rand hinaus wird gekürzt
eq(Ops.merges(merge(base, [2, 2, 4, 4])), [[1, 1, 3, 2]], 'überlappende Bereiche');
eq(Ops.merges({ ...table(2, 2), styles: [[{ rs: 9, cs: 9 }]] }), [[0, 0, 1, 1]], 'über den Rand');
eq(Ops.merges({ ...table(2, 2), styles: 'x' }), [], 'kaputte Angabe');
eq(Ops.withSpan({ b: true, rs: 2 }, 1, 1), { b: true }, 'trennen behält das Format');
eq(Ops.withSpan({ rs: 2 }, 1, 1), null, 'trennen ohne Format');
// Der Server lässt nur ganze Zahlen über 1 durch
const clean = sanitizeElement({ ...table(3, 3), styles: [[{ rs: 2, cs: 999, b: true }, { rs: '2' }, { cs: 1.5 }], [{ rs: -1 }, { cs: 1 }]] });
eq(clean.styles[0][0], { b: true, rs: 2, cs: 50 }, 'Prüfung auf dem Server');
check(!clean.styles[0][1] && !clean.styles[0][2] && !clean.styles[1][0] && !clean.styles[1][1], 'Prüfung auf dem Server: ungültige Spannweiten');

// Verbinden auf veraltetem Stand: nur, wenn der Bereich noch so aussieht wie beim Absender
const plain = table(4, 4);
const seen = (t, [r0, c0, r1, c1]) => {
  const out = [];
  for (let r = r0; r <= r1; r++) for (let c = c0; c <= c1; c++) out.push([r, c, t.cells[r][c]]);
  return out;
};
const fits = (now, rect, was = seen(plain, rect)) => Ops.mergeFits(now, merge(now, rect), was);
check(fits(plain, [0, 0, 1, 1]), 'Verbinden: unverändert abgelehnt');
check(fits(merge(plain, [0, 0, 1, 1]), [0, 0, 2, 2]), 'Verbinden: umschlossener Bereich abgelehnt');
check(!fits(Ops.applyPatch(plain, { cells: [[1, 1, 'neu']] }), [0, 0, 1, 1]), 'Verbinden: fremde Eingabe übergangen');
check(fits(Ops.applyPatch(plain, { cells: [[2, 2, 'neu']] }), [0, 0, 1, 1]), 'Verbinden: Eingabe außerhalb stört');
for (const other of [[1, 1, 2, 2], [0, 1, 0, 2]]) check(!fits(merge(plain, other), [0, 0, 1, 1]), `Verbinden: überlappt ${other}`);
const moved = (s) => {
  const now = Ops.applyStruct(plain, s), styles = Ops.relocate([[0, 0, { rs: 2, cs: 2 }]], [s], false);
  return Ops.mergeFits(now, Ops.applyPatch(now, { styles }), Ops.relocate(seen(plain, [0, 0, 1, 1]), [s], true));
};
check(moved({ action: 'insertRows', at: 0, count: 1 }), 'Verbinden: Zeile davor eingefügt');
check(!moved({ action: 'insertRows', at: 1, count: 1 }), 'Verbinden: Zeile mitten im Bereich eingefügt');
check(!moved({ action: 'deleteRows', at: 1, count: 1 }), 'Verbinden: Zeile des Bereichs gelöscht');
for (const bad of [null, [], [1], 'x']) check(!Ops.mergeFits(plain, plain, bad), 'Verbinden: ungültige Angabe');

// Formeln: Ein Bezug auf eine verdeckte Zelle meint den sichtbaren Inhalt, ein Bereich zählt ihn einmal
const sums = merge(table(3, 3, (r, c) => [['5', '7', '=B1+1'], ['1', '2', '=SUMME(A1:B2)'], ['=SUMME(B1)', '=A1', '']][r][c]), [0, 0, 0, 1]);
const shown = Formula.compute(sums);
eq([[0, 2], [1, 2], [2, 0], [2, 1]].map(([r, c]) => shown.text(r, c, 'de')), ['6', '8', '5', '5'], 'Formeln und verbundene Zellen');
eq(Formula.compute(merge(table(2, 2, (r, c) => (r || c ? '' : '=B1')), [0, 0, 0, 1])).text(0, 0, 'de'), Formula.ERR.cycle, 'Formel auf den eigenen Bereich');

/* ---------------- Zufällige Folgen ---------------- */

/* ---- Feldtypen der Spalten ---- */
{
  const F = require('../public/js/table-fields.js');
  const NUM = { t: 'number', d: 2 }, SEL = { t: 'select', opts: [{ n: 'Offen', c: 'red' }, { n: 'Fertig', c: 'green' }] };
  const typed = { ...table(3, 3), colDefs: [null, NUM, SEL] };
  // Spalten wandern mit, Zeilen lassen die Typen in Ruhe
  eq(Ops.applyStruct(typed, { action: 'insertCols', at: 1, count: 2, size: 50 }).colDefs, [null, null, null, NUM, SEL], 'Spalten einfügen');
  eq(Ops.applyStruct(typed, { action: 'deleteCols', at: 0, count: 2 }).colDefs, [SEL], 'Spalten löschen');
  eq(Ops.applyStruct(typed, { action: 'deleteCols', at: 1, count: 2 }).colDefs, undefined, 'Letzter Typ gelöscht');
  eq(Ops.applyStruct(typed, { action: 'deleteRows', at: 0, count: 1 }).colDefs, typed.colDefs, 'Zeilen löschen');
  check(!('colDefs' in Ops.applyStruct(table(3, 3), { action: 'insertCols', at: 0, count: 1 })), 'Tabellen ohne Typen bekommen kein neues Feld');
  // Teiländerung: nur die genannte Spalte, Inhalte bleiben
  const patched = Ops.applyPatch(typed, { defs: [[0, { t: 'date' }], [9, NUM], [-1, NUM], ['0', NUM], null] });
  eq([patched.colDefs, patched.cells], [[{ t: 'date' }, NUM, SEL], typed.cells], 'Teiländerung');
  check(!('colDefs' in Ops.applyPatch(typed, { defs: [[1, null], [2, null]] })), 'alle Typen entfernt');
  eq(Ops.relocateCols([[1, NUM], [2, null]], [{ action: 'insertRows', at: 0, count: 5 }, { action: 'insertCols', at: 0, count: 1 }, { action: 'deleteCols', at: 3, count: 1 }]), [[2, NUM]], 'Umrechnen auf spätere Struktur');
  eq(Ops.relocateCols([[1, NUM]], [{ action: 'deleteRows', at: 0, count: 1 }]), [[1, NUM]], 'Zeile 0 gelöscht');
  // Prüfung auf dem Server
  const cleaned = sanitizeElement({ ...table(2, 2), colDefs: [{ t: 'constructor' }, { t: 'select', x: 1, opts: [{ n: 'A\u202eB', c: 'red"' }, { n: 'a b' }, { n: '\u200b' }, { n: 'x'.repeat(59) + '😀' }], rules: [{ op: 'gt', v: '1', c: '__proto__' }, { op: 'toString', v: '1', c: 'red' }, { op: 'empty', v: 'x', c: 'red' }] }, NUM] });
  eq(cleaned.colDefs, [null, { t: 'select', opts: [{ n: 'A B', c: 'gray' }, { n: 'x'.repeat(59), c: 'gray' }], rules: [{ op: 'empty', c: 'red' }] }], 'Prüfung');
  for (const bad of ['x', {}, [], [null, null], 5, [{ t: 'text' }]]) check(!('colDefs' in sanitizeElement({ ...table(2, 2), colDefs: bad })), 'unbrauchbare Angaben entfallen');
  eq(F.cleanDef({ t: 'select', opts: Array.from({ length: 99 }, (_, i) => ({ n: 'o' + i })) }).opts.length, 30, 'Zahl der Auswahlwerte');
  eq(F.cleanDef({ t: 'currency', cur: 'constructor', d: 99 }), { t: 'currency', cur: 'EUR' }, 'Währung');
  // Darstellung
  const show = (def, text, more) => F.view({ rows: 2, cols: 1, cells: [['Kopf'], [text]], colDefs: [def], ...more }, Formula.compute({ rows: 2, cols: 1, cells: [['Kopf'], [text]], colDefs: [def] }), 1, 0, 'de-DE');
  const norm = (s) => s.replace(/\s/g, ' ');
  eq(norm(show({ t: 'currency', cur: 'EUR' }, '1234,5').text), '1.234,50 €', 'Währung');
  eq([norm(show({ t: 'percent' }, '45').text), norm(show({ t: 'percent' }, '45 %').text)], ['45 %', '45 %'], 'Prozent');
  eq([show({ t: 'progress' }, '250').bar, show({ t: 'progress' }, '-5').bar, show({ t: 'progress' }, '40 %').bar], [1, 0, 0.4], 'Balken bleibt im Rahmen');
  eq([show({ t: 'date' }, '2026-02-28').text, show({ t: 'date' }, '30.02.2026').bad, show({ t: 'date' }, '03/04/2026').bad, show({ t: 'date' }, '28/02/2026').text], ['28.02.2026', true, true, '28.02.2026'], 'Datum');
  eq([show(NUM, 'abc').text, show(NUM, 'abc').bad], ['abc', true], 'Unpassendes bleibt lesbar');
  eq([show(SEL, ' offen ').chip, show(SEL, 'neu').bad], ['red', true], 'Auswahl');
  const rules = [{ op: 'ge', v: '100', c: 'red' }, { op: 'empty', c: 'gray' }, { op: 'lt', v: '10', c: 'blue' }];
  eq(['150', '50', '', '5', 'abc'].map((x) => show({ t: 'number', rules }, x).tone), ['red', null, 'gray', 'blue', null], 'Regeln');
  eq(F.view({ rows: 1, cols: 1, cells: [['Kopf']], colDefs: [NUM] }, null, 0, 0, 'de'), null, 'Kopfzeile bleibt Text');
}

const RUNS = Number(process.env.TABLE_RUNS) || 20000;
for (let seed = 1; seed <= RUNS; seed++) {
  const rnd = random(seed);
  let t = table(3 + rnd(5), 3 + rnd(5));
  // Modell: Jede Zeile und Spalte hat eine Kennung, ein Bereich ist die Menge seiner Kennungen
  let next = 100;
  const rows = Array.from({ length: t.rows }, (_, i) => i), cols = Array.from({ length: t.cols }, (_, i) => i);
  let areas = [];
  for (let step = 0; step < 8; step++) {
    const kind = rnd(3);
    if (kind === 0) {
      const r0 = rnd(t.rows), c0 = rnd(t.cols), rect = [r0, c0, Math.min(t.rows - 1, r0 + rnd(3)), Math.min(t.cols - 1, c0 + rnd(3))];
      if ((rect[0] === rect[2] && rect[1] === rect[3]) || Ops.merges(t).some((m) => m[0] <= rect[2] && rect[0] <= m[2] && m[1] <= rect[3] && rect[1] <= m[3])) continue;
      // Auf eine Zelle geschrumpfte Bereiche sind keine mehr: Ein neuer darf sie überdecken
      const idsR = new Set(rows.slice(rect[0], rect[2] + 1)), idsC = new Set(cols.slice(rect[1], rect[3] + 1));
      areas = areas.filter((a) => !(a.rows.size === 1 && a.cols.size === 1 && idsR.has([...a.rows][0]) && idsC.has([...a.cols][0])));
      t = merge(t, rect);
      areas.push({ rows: new Set(rows.slice(rect[0], rect[2] + 1)), cols: new Set(cols.slice(rect[1], rect[3] + 1)), text: t.cells[rect[0]][rect[1]] });
      continue;
    }
    const byRow = rnd(2) === 0, list = byRow ? rows : cols, axis = byRow ? 'rows' : 'cols', count = 1 + rnd(2);
    const at = rnd(list.length);
    const s = { action: (kind === 1 ? 'insert' : 'delete') + (byRow ? 'Rows' : 'Cols'), at, count };
    const n = Ops.applyStruct(t, s);
    if (!n) continue;
    if (kind === 1) {
      const fresh = Array.from({ length: count }, () => next++);
      for (const a of areas) if (at > 0 && a[axis].has(list[at - 1]) && a[axis].has(list[at])) fresh.forEach((id) => a[axis].add(id));
      list.splice(at, 0, ...fresh);
    } else {
      for (const id of list.splice(at, count)) for (const a of areas) a[axis].delete(id);
      areas = areas.filter((a) => a[axis].size);
    }
    t = n;
  }
  const want = areas.map((a) => ({ rect: [rows.findIndex((x) => a.rows.has(x)), cols.findIndex((x) => a.cols.has(x)), rows.findLastIndex((x) => a.rows.has(x)), cols.findLastIndex((x) => a.cols.has(x))], text: a.text }));
  const real = want.filter(({ rect }) => rect[0] !== rect[2] || rect[1] !== rect[3]);
  const sort = (l) => l.map((x) => x.join()).sort();
  eq(sort(Ops.merges(t)), sort(real.map((w) => w.rect)), `Lauf ${seed}: Bereiche`);
  for (const w of want) eq(t.cells[w.rect[0]][w.rect[1]], w.text, `Lauf ${seed}: Inhalt`);
  check(t.cells.length === t.rows && t.styles.length === t.rows && t.cells.every((r) => r.length === t.cols), `Lauf ${seed}: Form der Tabelle`);
}
/* ---------------- Rahmen ---------------- */

{
  let t = table(3, 3);
  check(!Ops.hasBorders(t), 'ohne eigene Rahmen');
  t = Ops.applyPatch(t, { styles: [[1, 1, { bc: '#e03131', bd: 'dashed' }]] });
  check(Ops.hasBorders(t), 'eigener Rahmen');
  // Alle vier Kanten der Zelle, sonst keine
  for (const [across, i, j, own] of [[true, 1, 1, true], [true, 2, 1, true], [false, 1, 1, true], [false, 2, 1, true], [true, 1, 0, false], [true, 0, 1, false], [false, 3, 1, false]]) {
    const e = Ops.edge(t, across, i, j);
    eq([e.own, e.color, e.style, e.outer], [own, own ? '#e03131' : null, own ? 'dashed' : 'solid', i === 0 || i === 3], `Kante ${across}/${i}/${j}`);
  }
  // Zwei eigene Rahmen an einer Kante: Es gilt der rechte bzw. untere
  t = Ops.applyPatch(t, { styles: [[1, 2, { bd: 'none' }]] });
  eq(Ops.edge(t, false, 2, 1).style, 'none', 'rechte Zelle gewinnt');
  // Durch verbundene Zellen läuft keine Linie, ihr Rahmen gilt ringsum
  t = merge(Ops.applyPatch(table(3, 3), { styles: [[0, 0, { bc: '#1971c2' }]] }), [0, 0, 1, 1]);
  eq([Ops.edge(t, true, 1, 0), Ops.edge(t, false, 1, 1)], [null, null], 'keine Linie im Bereich');
  eq([Ops.edge(t, true, 2, 1).color, Ops.edge(t, false, 2, 1).color, Ops.edge(t, true, 2, 2).color], ['#1971c2', '#1971c2', null], 'Rahmen um den Bereich');

  // Größte Tabelle voller verbundener Zellen: Jede Zelle findet ihren Bereich, und alle Kanten zusammen bleiben schnell (früher über 1 s)
  const rows = 200, cols = 50;
  const big = { ...table(rows, cols), styles: Array.from({ length: rows }, () => Array.from({ length: cols }, (_, c) => (c % 2 ? null : { cs: 2, bc: '#e03131' }))) };
  const list = Ops.merges(big);
  eq([list.length, Ops.rectOf(list, 7, 11), Ops.rectOf(list, 199, 0), Ops.rectOf(list, 500, 0)], [5000, [7, 10, 7, 11], [199, 0, 199, 1], [500, 0, 500, 0]], 'Bereich je Zelle');
  const t0 = Date.now();
  let lines = 0;
  for (let i = 0; i <= rows; i++) for (let j = 0; j < cols; j++) if (Ops.edge(big, true, i, j, list)) lines++;
  for (let i = 0; i <= cols; i++) for (let j = 0; j < rows; j++) if (Ops.edge(big, false, i, j, list)) lines++;
  eq(lines, 201 * 50 + 26 * 200, 'Kanten der großen Tabelle');
  check(Date.now() - t0 < 500, `Kanten der großen Tabelle: ${Date.now() - t0} ms`);
}

/* ---------------- Ganzer Stand als Umbau (Rückgängig) ---------------- */

{
  const again = (prev, steps) => {
    const mid = Ops.applyStruct(prev, steps.struct);
    return steps.patch ? Ops.applyPatch(mid, steps.patch) : mid;
  };
  const same = (a, b) => [a.cells, a.rows, a.cols, a.colDefs || null].every((v, i) => JSON.stringify(v) === JSON.stringify([b.cells, b.rows, b.cols, b.colDefs || null][i])) && Math.abs(a.h - b.h) < 0.01 && a.rowH.every((v, i) => Math.abs(v - b.rowH[i]) < 1e-4);
  // Lauter gleiche leere Zeilen: Nur die Angabe des Schritts sagt, welche es war
  const empty = { ...table(6, 2), cells: Array.from({ length: 6 }, () => ['', '']) };
  const more = Ops.applyStruct(empty, { action: 'insertRows', at: 2, count: 1 });
  eq(Ops.asSteps(more, empty, 2)?.struct.at, 2, 'die eingefügte Zeile, nicht irgendeine leere');
  eq(Ops.asSteps(empty, more, 2)?.struct.at, 2, 'ebenso beim Wiederholen');
  // Gelöschte Zeile mit Inhalt, Format und Höhe kommt vollständig zurück
  let t = Ops.applyPatch(table(5, 3), { cells: [[2, 1, 'Wert']], styles: [[2, 1, { b: true }]], props: { rowH: [0.1, 0.1, 0.5, 0.2, 0.1] } });
  const less = Ops.applyStruct(t, { action: 'deleteRows', at: 2, count: 1 }), back = Ops.asSteps(less, t, 2);
  check(back && same(again(less, back), t) && JSON.stringify(again(less, back).styles[2][1]) === '{"b":true}', 'gelöschte Zeile kommt mit Inhalt, Format und Höhe zurück');
  t = Ops.applyPatch(table(3, 4), { cells: [[0, 3, '=A1+B1']] });
  const narrow = Ops.applyStruct(t, { action: 'deleteCols', at: 1, count: 1 }), wide = Ops.asSteps(narrow, t, 1);
  check(wide && JSON.stringify(again(narrow, wide).cells) === JSON.stringify(t.cells), 'Formeln stimmen wieder');
  eq(Ops.asSteps(t, { ...table(2, 3) }), null, 'Zeile und Spalte zugleich: nur im Ganzen');
  eq(Ops.asSteps(more, { ...empty, unbekannt: 1 }, 2), null, 'unbekannte Felder: nur im Ganzen');
}

console.log(failed ? `${failed} Abweichungen` : `Verbundene Zellen: Einzelfälle und ${RUNS} zufällige Folgen bestanden`);
process.exit(failed ? 1 : 0);
