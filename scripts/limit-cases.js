'use strict';
// Aufwand bei ungewöhnlich großen Inhalten: Die Rechenzeit wächst höchstens gerade mit der Länge, Schleifen über Maße enden, und die Grenzen für
// Elemente gelten im Browser wie auf dem Server. Zeitschranken liegen weit über dem Üblichen, damit langsame Rechner nicht stören.
// browser() läuft in test:surface, server(…) in test:ops.
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const Limits = require('../public/js/element-limits.js');

const ms = (fn) => {
  const t = performance.now();
  fn();
  return performance.now() - t;
};
function within(name, limit, fn) {
  const t = ms(fn);
  assert.ok(t < limit, `${name}: ${Math.round(t)} ms, höchstens ${limit} ms`);
}

// Einzelne Funktionen aus core.js: Das Modul selbst braucht die ganze Seite
function fromCore(names, env) {
  const src = fs.readFileSync(path.join(__dirname, '../public/js/core.js'), 'utf8');
  const cut = (name) => {
    let at = src.search(new RegExp(`^(export )?(async )?function ${name}\\(`, 'm'));
    const end = at >= 0 ? '\n}\n' : ';\n';
    if (at < 0) at = src.search(new RegExp(`^(export )?(const|let) ${name} =`, 'm'));
    assert.ok(at >= 0, `${name} fehlt in core.js`);
    return src.slice(at, src.indexOf(end, at) + 2).replace(/^export /, '');
  };
  return new Function(...Object.keys(env), `${names.map(cut).join('\n')}\nreturn { ${names.join(', ')} };`)(...Object.values(env));
}

async function browser() {
  require('./dom-stub');
  const F = require('../public/js/table-formula.js');
  globalThis.TextOps ||= require('../public/js/text-ops.js');
  const { sanitizeElement } = require('../lib/sanitize');
  const [U, R, H, J, L, D, T, S] = await Promise.all(['util', 'render', 'highlight', 'line-jumps', 'layout', 'diagram-parse', 'table-file', 'spatial'].map((f) => import(`../public/js/${f}.js`)));
  const draw = (el) => R.renderElement({ id: 'e', x: 0, y: 0, w: 200, h: 200, z: 1, ...el });
  const table = (cells) => ({ type: 'table', rows: cells.length, cols: cells[0].length, cells, w: 300, h: 100 });

  /* ---- Tabellen ---- */
  {
    // Viele Formeln über denselben großen Bereich: Die Berechnung endet, und gewöhnliche Zellen zeigen weiter ihren Inhalt
    const cells = Array.from({ length: 200 }, (_, r) => Array.from({ length: 50 }, (_, c) => (c < 10 ? `=COUNTA(${Array(32).fill('A1:AX200').join(';')})` : r ? 'x' : 'Kopf')));
    const all = (t) => {
      const got = F.compute(t);
      t.cells.forEach((row, r) => row.forEach((_, c) => got.text(r, c, 'de')));
      return got;
    };
    let got;
    within('Formeln über große Bereiche', 4000, () => (got = all(table(cells))));
    assert.strictEqual(got.text(0, 10, 'de'), 'Kopf', 'Zellen ohne Formel bleiben');
    within('Zahl aus langem Text', 1000, () => R.chartData(table([['a', 'b'], ['c', '1'.repeat(60000) + 'x']])));
    within('Summe über lange Zellen', 4000, () => all(table(Array.from({ length: 200 }, () => [...Array(9).fill('1'.repeat(200) + 'x'), '=SUMME(A1:I200)']))));
  }

  /* ---- Zeichnen ---- */
  for (const h of [2e6, 1e9]) {
    let svg;
    within(`Serverschrank mit Höhe ${h}`, 1500, () => (svg = draw({ type: 'shape', shape: 'rack', h })));
    assert.ok(svg.length < 500000, 'Zahl der Löcher ist begrenzt');
  }
  const long = 'Wort '.repeat(200000);
  within('Schlagwort', 1500, () => draw({ type: 'sticky', text: 'a', tags: [long] }));
  within('Status', 1500, () => draw({ type: 'card', title: 'a', status: long }));
  within('Text in sehr breitem Feld', 3000, () => draw({ type: 'text', w: 1e9, text: 'ab '.repeat(30000), fontSize: 16 }));
  within('Eingepasste Schrift', 6000, () => draw({ type: 'sticky', text: long }));
  {
    // Gezeichnet wird ein Teil, am Element ändert sich nichts
    const el = { id: 'p', type: 'pen', x: 0, y: 0, w: 100, h: 100, strokeWidth: 2, pressure: true, points: Array.from({ length: 200000 }, (_, i) => [i % 100, i % 77, 0.5]) };
    within('Stiftstrich mit Druck', 4000, () => R.renderElement(el));
    assert.strictEqual(el.points.length, 200000);
    const cut = R.drawable(el);
    assert.ok(cut.points.length <= 50001 && cut.points.at(-1) === el.points.at(-1), 'Anfang und Ende des Strichs bleiben');
    const plain = { type: 'card', title: 'kurz', tags: ['a'] };
    assert.strictEqual(R.drawable(plain), plain, 'Gewöhnliches geht unverändert durch');
  }
  {
    // Gekürzt wird zwischen Zeichen, nie mitten in einem Zeichenpaar
    const s = U.shorten('😀'.repeat(1000), (t) => t.length <= 101);
    assert.ok(s.length <= 101 && s.isWellFormed(), 'kein halbes Zeichen: ' + s.slice(-3));
    let asked = 0;
    U.shorten('x'.repeat(1e6), (t) => (asked++, t.length <= 50));
    assert.ok(asked < 60, `Kürzen misst selten: ${asked}`);
  }

  /* ---- Ausdrücke auf langem Text ---- */
  within('Spaltenname', 1000, () => U.columnName('a' + ' '.repeat(200000) + 'b'));
  within('Anfangsbuchstaben', 1000, () => U.initials('a' + ' '.repeat(200000) + 'b'));
  for (const [lang, text] of [['js', ('1'.repeat(1999) + 'a\n').repeat(500)], ['js', ('a-'.repeat(1000) + '\n').repeat(1000)]]) {
    within(`Hervorhebung ${lang}`, 500, () => H.tokenize(text, lang));
  }
  globalThis.TableFormula = require('../public/js/table-formula.js'); // auf dem Board ein eigenes Skript
  within('Zahlenformat', 1000, () => {
    for (let i = 0; i < 50; i++) T.showNumber('1', '['.repeat(32000 + i));
  });

  /* ---- Linien und Anordnung ---- */
  for (const far of [1e19, 1e300]) {
    within(`Linienbrücken bei ${far}`, 1000, () => {
      const at = (i, x) => ({ id: 'l' + i, routing: 'elbow', poly: [{ x, y: i }, { x: x + 10, y: i }], bbox: { x, y: i, w: 10, h: 1 } });
      const lines = Array.from({ length: 40 }, (_, i) => at(i, i ? i * 5 : far));
      new J.JumpBook().update(lines.map((l) => [l.id, l]), lines.map((l) => l.id));
    });
  }
  {
    // Eingeklappte Kette: Jeder Knoten ist selbst eingeklappt
    const n = 8000, els = Array.from({ length: n }, (_, i) => ({ id: 'n' + i, type: 'mindnode', collapsed: true }));
    for (let i = 1; i < n; i++) els.push({ id: 'c' + i, type: 'connector', mind: true, from: { id: 'n' + (i - 1) }, to: { id: 'n' + i } });
    let fold;
    within('Eingeklappte Mindmap', 1500, () => (fold = R.mindFold(els)));
    assert.ok(fold.hidden.has('n1') && fold.hidden.has('n' + (n - 1)) && !fold.hidden.has('n0'), 'alles unter der Wurzel ist verborgen');
    assert.strictEqual(fold.count.get('n0'), n - 1);
  }
  {
    // Nicht je Element alle Verbindungen durchsehen
    const nodes = Array.from({ length: 2000 }, (_, i) => ({ id: 'n' + i, x: i, y: i, w: 100, h: 50 }));
    const edges = Array.from({ length: 30000 }, (_, i) => ({ from: 'n' + (i % 1000), to: 'n' + (1000 + ((i * 7 + (i >> 10)) % 1000)) }));
    within('Geschichtete Anordnung', 1500, () => L.layered(nodes, edges));
  }

  /* ---- Bewegen und Platz suchen (core.js) ---- */
  {
    const els = new Map(), sel = new Set();
    for (let f = 0; f < 50; f++) {
      els.set('f' + f, { id: 'f' + f, type: 'frame', x: f * 500, y: 0, w: 400, h: 400 });
      sel.add('f' + f);
      for (let k = 0; k < 20; k++) els.set(`k${f}_${k}`, { id: `k${f}_${k}`, type: 'sticky', locked: true, x: f * 500 + k, y: k, w: 10, h: 10 });
    }
    let calls = 0;
    const getEl = (id) => els.get(id);
    const frameChildren = (f) => (calls++, [...els.values()].filter((e) => e.id.startsWith(`k${f.id.slice(1)}_`)));
    const setEl = (e) => els.set(e.id, e);
    const { nudge } = fromCore(['pageOfMovedFrame', 'insideMovedFrames', 'hasOwnPlace', 'carryLines', 'movingWithSel', 'nudge', 'nudged', 'joinTo'], {
      undoStack: [], STAY: S.STAY, lineShift: S.lineShift,
      app: { els, sel }, getEl, setEl, frameChildren, selectedEls: () => [...sel].map(getEl), isLocked: (e) => !!(e.locked || e.modLock), layerLocked: () => false, reviewLocked: () => false,
      withGroups: (ids) => new Set(ids), followersOf: () => new Set(), waypointsOf: () => [], act: (fn) => fn(), translated: (e, dx, dy) => ({ ...e, x: e.x + dx, y: e.y + dy }), reanchorMoved() {},
    });
    els.get('k0_1').modLock = true;
    nudge(5, 0);
    assert.strictEqual(calls, 50, 'je Frame einmal nach dem Inhalt gesehen');
    assert.strictEqual(els.get('k3_2').x, 1507, 'Gesperrtes im Frame wandert mit');
    assert.strictEqual(els.get('k0_1').x, 1, 'von der Moderation Gesperrtes bleibt');
  }
  for (const [name, w, h] of [['winzig', 1e-9, 1e-9], ['gewöhnlich', 200, 200]]) {
    const el = { id: 'a', type: 'sticky', x: 0, y: 0, w, h };
    const els = new Map([['a', el], ['f', { id: 'f', type: 'frame', x: -1e8, y: -1e8, w: 2e8, h: 2e8 }], ['b', { id: 'b', type: 'sticky', x: -1e8, y: -1e8, w: 2e8, h: 2e8 }]]);
    const { freeSpotNextTo } = fromCore(['freeSpotNextTo'], { app: { els }, bounds: (e) => e, rectsIntersect: U.rectsIntersect, NEXT_GAP: 24, NEXT_COLS: 4, NEXT_ROWS: 200 });
    let r;
    within(`Freier Platz, ${name}`, 1500, () => (r = freeSpotNextTo(el)));
    assert.ok(Number.isFinite(r.x) && r.y >= 1e8, 'unter allem anderen');
  }
  {
    // Lange Stiftzüge: Das Rechteck darf nicht am Aufrufstapel scheitern
    const { penBox } = fromCore(['penBox'], {});
    const box = penBox(Array.from({ length: 300000 }, (_, i) => [i % 500, i % 300, 0.5]));
    assert.deepStrictEqual([box.x, box.y, box.w, box.h], [0, 0, 499, 299]);
  }

  /* ---- Importe ---- */
  {
    const group = (p) => Array.from({ length: 200 }, (_, i) => p + i).join(' & ');
    const text = 'graph LR\n' + Array.from({ length: 60 }, () => `${group('a')} --> ${group('b')}`).join('\n');
    within('Diagramm mit großen Gruppen', 1500, () => assert.throws(() => D.parseFlowchart(text), /1\D?000/));
    assert.strictEqual(D.parseFlowchart('graph LR\na & b --> c & d').edges.length, 4);
    // Verbindungen zwischen verschachtelten Gruppen stehen für alle ihre Knoten
    const nest = (p) => Array.from({ length: 20 }, (_, i) => `subgraph ${p}${i}`).join('\n') + '\n' + Array.from({ length: 150 }, (_, i) => p + 'n' + i).join('\n') + '\nend'.repeat(20);
    const pairs = Array.from({ length: 400 }, (_, i) => `A${i % 20} --> B${Math.floor(i / 20)}`).join('\n');
    within('Verbindungen zwischen großen Gruppen', 4000, () => D.textToElements(`graph TD\n${nest('A')}\n${nest('B')}\n${pairs}`));
  }
  {
    const { picture } = await import('../public/js/pptx-import.js');
    let reads = 0;
    const zip = { has: () => true, names: ['logo.png'], read: async () => (reads++, new Uint8Array(3000).fill(1)) };
    const ctx = { pictures: new Map(), room: { left: 100000 } };
    let got = 0;
    for (let i = 0; i < 200; i++) if (await picture(zip, 'logo.png', ctx)) got++;
    assert.strictEqual(reads, 1, 'ein Bild wird einmal gelesen');
    assert.ok(got > 5 && got < 40, `Obergrenze gilt je Verwendung: ${got}`);
  }

  {
    // draw.io: Teile liegen relativ zu ihrem Elternteil. Ein Kreis endet, statt den Aufrufstapel zu füllen.
    const { originsOf } = await import('../public/js/import-drawio.js');
    const cell = (parent, vertex = '1') => ({ getAttribute: (k) => ({ parent, vertex })[k] });
    const origin = originsOf(new Map([['1', cell(null, null)], ['a', cell('1')], ['b', cell('a')], ['c', cell('d')], ['d', cell('c')]]), () => ({ x: 10, y: 5 }));
    assert.deepStrictEqual([origin('1'), origin('b'), origin('a')], [{ x: 0, y: 0 }, { x: 20, y: 10 }, { x: 10, y: 5 }]);
    assert.ok(Number.isFinite(origin('c').x));
  }

  /* ---- Eingabefelder ---- */
  {
    let on, notes = 0;
    const { getElementById } = document;
    document.getElementById = (id) => (id === 'toast' ? (notes++, document.body) : null); // Platz für den Hinweis
    const field = { value: 'x'.repeat(90), selectionStart: 90, selectionEnd: 90, addEventListener: (k, fn) => (on = k === 'beforeinput' ? fn : on) };
    U.limitField(field, 100);
    const type = (data, inputType = 'insertText') => {
      let stopped = false;
      on({ inputType, data, preventDefault: () => (stopped = true), stopImmediatePropagation() {} });
      return !stopped;
    };
    assert.ok(type('x'.repeat(10)) && !type('x'.repeat(11)), 'genau bis zur Grenze');
    field.selectionStart = 50;
    assert.ok(type('x'.repeat(50)), 'Markiertes zählt nicht mit');
    field.value = 'x'.repeat(100);
    Object.assign(field, { selectionStart: 100, selectionEnd: 100 });
    assert.ok(!type(null, 'insertLineBreak') && !type(null, 'insertParagraph'), 'ein Zeilenumbruch zählt als Zeichen');
    field.value = 'x'.repeat(500);
    Object.assign(field, { selectionStart: 100, selectionEnd: 200 });
    assert.ok(type('x'.repeat(100)) && !type('x'.repeat(101)) && type(null, 'deleteContentBackward'), 'ältere, längere Texte lassen sich kürzen und ersetzen');
    assert.strictEqual(notes, 4, 'je Ablehnung ein Hinweis');
    // Alter, längerer Text: Ein Absatz darf ausgeschnitten und wieder eingefügt werden. Kompositionen, die zu lang werden, gelten nicht.
    const on2 = {}, old = { value: 'x'.repeat(500), selectionStart: 400, selectionEnd: 400, addEventListener: (k, fn) => (on2[k] = fn) };
    U.limitField(old, 100);
    U.limitField({ addEventListener() {} }, () => 100); // der formatierte Editor hat beim Laden der Seite noch kein value
    old.value = 'x'.repeat(400);
    let stopped = false;
    const paste = (n) => on2.beforeinput({ inputType: 'insertFromPaste', data: 'x'.repeat(n), preventDefault: () => (stopped = true), stopImmediatePropagation() {} });
    paste(100);
    assert.ok(!stopped, 'bis zur Länge beim Öffnen');
    paste(101);
    assert.ok(stopped);
    on2.compositionstart();
    old.value = 'x'.repeat(501);
    on2.compositionend();
    assert.strictEqual(old.value.length, 400, 'der Text vor der Komposition');
    document.getElementById = getElementById;
  }

  {
    // Lehnt der Server Getipptes ab, erfährt der Aufrufer, was verworfen wird
    const { TextSessions } = await import('../public/js/text-sync.js');
    const sent = [], told = [], texts = new TextSessions((o) => sent.push(o), () => 1, () => false);
    texts.onLost = (...given) => told.push(given);
    const s = texts.open({ id: 'a', field: 'text', cell: null }, 'Anfang', []);
    s.sync({ seq: 1, text: 'Anfang' });
    s.type('Anfang und');
    s.type('Anfang und mehr');
    s.sync({ seq: 2, refused: true, text: 'Anfang' });
    assert.deepStrictEqual([s.value, told], ['Anfang', [[{ id: 'a', field: 'text', cell: null }, ' und mehr', 'Anfang und mehr', 'Anfang']]]);
    s.sync({ seq: 3, refused: true, text: 'Anfang' });
    assert.strictEqual(told.length, 1, 'ohne offene Eingabe keine Meldung');
    // Jemand löscht die Zeile, in der eine beendete Eingabe noch offen ist. Wer sie selbst löscht oder den Editor noch offen hat, wird hier nicht gefragt.
    for (const [offer, attached, n] of [[true, false, 1], [false, false, 0], [true, true, 0]]) {
      told.length = 0;
      const cell = texts.open({ id: 't', field: 'text', cell: [1, 0] }, '', []);
      cell.sync({ seq: 1, text: '' });
      cell.type('getippt');
      if (!attached) texts.close(cell);
      texts.moveCell('t', () => null, offer);
      assert.deepStrictEqual([told.map((x) => x[1]), texts.of('t').length], [n ? ['getippt'] : [], 0]);
    }
    // Das ganze Element ist gelöscht: Eine beendete Eingabe, die noch unterwegs ist, wird angeboten, eine bestätigte nicht. Einen offenen Editor schließt closeLostEdit.
    for (const [cell, state, want] of [[[1, 0], 'offen', ['getippt']], [null, 'offen', ['getippt']], [[1, 0], 'Editor', []], [[1, 0], 'bestätigt', []]]) {
      told.length = 0;
      const one = texts.open({ id: 't', field: 'text', cell }, '', []);
      one.sync({ seq: 1, text: '' });
      one.type('getippt');
      if (state !== 'Editor') texts.close(one);
      if (state === 'bestätigt') one.sync({ seq: 2, acked: one.flying.opId, text: 'getippt' });
      texts.incoming({ op: 'delete', id: 't' }, 3);
      assert.deepStrictEqual([told.map((x) => x[1]), texts.of('t').length], [want, 0], `gelöscht, ${state}`);
    }
    clearInterval(texts.timer);
  }
  {
    // Einfügen: Zu Großes fehlt mit richtiger Zahl, Linien daran bleiben mit freiem Ende, die Meldung kommt nach der des Aufrufers
    const said = [], late = [];
    const { withinLimits } = fromCore(['withinLimits'], { Limits, getEl: () => null, connectorGeom: () => ({ poly: [{ x: 1, y: 2 }, { x: 3, y: 4 }] }), toast: (m) => said.push(m), setTimeout: (fn) => late.push(fn), T: (t, ...v) => (typeof t === 'string' ? t : t.reduce((a, x, i) => a + v[i - 1] + x)) });
    const line = (id, from, to) => ({ id, type: 'connector', from, to });
    const out = withinLimits([{ id: 'a', type: 'text', x: 0, y: 0, text: 'x'.repeat(100001) }, { id: 'b', type: 'text', x: 0, y: 0, text: 'x' }, { id: 'c', type: 'sticky', x: 9e9, y: 0 }, line('l', { id: 'a' }, { id: 'b' }), line('m', { id: 'b' }, { id: 'b2' })]);
    assert.deepStrictEqual([out.map((e) => e.id), out.left, out[1].from, out[1].to, out[2].to], [['b', 'l', 'm'], 2, { x: 1, y: 2 }, { id: 'b' }, { id: 'b2' }]);
    assert.strictEqual(said.length, 0);
    late.forEach((fn) => fn());
    assert.ok(said.length === 1 && said[0].startsWith('2 Elemente'), said[0]);
    // Ohne Zeichnung (Server) gilt die Mitte des fehlenden Elements. Läge das Ende zu weit außen, fehlt auch die Linie.
    const far = Limits.fit([{ id: 'c', type: 'sticky', x: 9e9, y: 0, w: 10, h: 10 }, { id: 'b', type: 'sticky', x: 0, y: 0 }, line('l', { id: 'b' }, { id: 'c' })]);
    assert.deepStrictEqual([far.kept.map((e) => e.id), far.left], [['b'], 2]);
    const { strokesOf } = fromCore(['strokesOf'], { Limits });
    const points = Array.from({ length: 120000 }, (_, i) => [i, 0]), parts = strokesOf(points);
    assert.ok(parts.length === 3 && parts.every((p) => p.length <= 50000) && parts[1][0] === parts[0].at(-1) && parts.at(-1).at(-1) === points.at(-1));
    assert.strictEqual(strokesOf([[0, 0]]).length, 1);
  }

  /* ---- Grenzen ---- */
  for (const [k, el] of [
    ['pos', { type: 'sticky', x: 2e9, y: 0 }], ['pos', { type: 'connector', from: { x: 0, y: 0 }, to: { x: 0, y: -2e9 } }], ['pos', { type: 'pen', points: [[0, 2e9]] }],
    ['size', { type: 'frame', w: 2e7, h: 1 }], ['text', { type: 'text', text: 'x'.repeat(100001) }], ['cell', { type: 'table', cells: [['x'.repeat(10001)]] }],
    ['tag', { type: 'card', tags: ['x'.repeat(501)] }], ['penPoints', { type: 'pen', points: Array(50001).fill([0, 0]) }], ['storyPoints', { type: 'card', points: '1'.repeat(201) }],
  ]) {
    assert.deepStrictEqual(Object.keys(Limits.over(el) || {}), [k]);
  }
  assert.strictEqual(Limits.over(sanitizeElement({ id: 'n', type: 'sticky', x: 5, y: 5, w: 200, h: 200, text: 'x'.repeat(100000) })), null);
  // Weit außen und trotzdem zu zeichnen
  for (const v of [1e9, 1e300]) within('Lage weit außen', 1000, () => draw({ type: 'shape', shape: 'rect', x: v, y: v, w: 1e7, h: 1e7, text: 'a' }));
  console.log('Aufwand bei großen Inhalten, Grenzen und Importe: alles in Ordnung');
}

/** boards: lib/boards, dazu die Helfer aus test-board-ops.js */
function server({ boards, board, person, send }) {
  const note = (id, o = {}) => ({ id, type: 'sticky', x: 0, y: 0, w: 200, h: 200, z: 1, text: 'a', author: '', ...o });
  const long = 'x'.repeat(150000);
  const b = board([note('alt', { text: long }), note('weit', { x: 5e9 }), note('neu'), { id: 't', type: 'table', x: 0, y: 0, w: 300, h: 100, z: 1, rows: 1, cols: 2, cells: [['y'.repeat(12000), 'b']], author: '' }]);
  const ed = person(b, 2, 'editor'), at = (id) => b.elements.get(id);
  const put = (el) => send(b, ed, { op: 'upsert', el });

  // Neues über der Grenze: abgelehnt und gemeldet, nichts gekürzt
  for (const o of [{ text: long }, { x: 2e9 }, { h: 2e7 }]) {
    assert.strictEqual(put(note('zuviel', o)).blocked, 'tooLarge');
    assert.strictEqual(at('zuviel'), undefined);
  }
  // Zu groß für ein Element überhaupt: Auch das wird gemeldet, statt dass ein Bild wortlos fehlt
  assert.strictEqual(put(note('bild', { type: 'image', src: 'data:image/gif;base64,' + 'A'.repeat(8.5e6) })).blocked, 'tooLarge');
  assert.ok(!at('bild') && !put(note('unbekannt', { type: 'gibtsnicht' })).blocked, 'nur die Größe nennt diesen Grund');
  assert.ok(!put(note('passt', { text: 'x'.repeat(100000) })).blocked && at('passt').text.length === 100000, 'bis zur Grenze');
  const grown = put({ ...at('neu'), text: long });
  assert.ok(grown.blocked === 'tooLarge' && grown.revert[0].el.text === 'a' && at('neu').text === 'a', 'Vergrößern: der bisherige Stand bleibt');

  // Älteres über der Grenze bleibt ganz und lässt sich verschieben, gestalten, kürzen und wiederherstellen, nur nicht verlängern
  assert.ok(!put({ ...at('alt'), x: 500, fill: '#ffffff' }).blocked && at('alt').x === 500 && at('alt').text === long);
  assert.ok(!put({ ...at('weit'), x: 5e9 + 20 }).blocked && at('weit').x === 5e9 + 20);
  assert.strictEqual(put({ ...at('alt'), text: long + 'y' }).blocked, 'tooLarge');
  const before = at('alt');
  assert.ok(!put({ ...before, text: 'kurz' }).blocked && at('alt').text === 'kurz');
  assert.ok(!put(before).blocked && at('alt').text === long, 'Rückgängig nach dem Kürzen');
  send(b, ed, { op: 'delete', id: 'alt' });
  assert.ok(!at('alt') && !put(before).blocked && at('alt')?.text === long, 'Rückgängig nach dem Löschen');

  // Tabellen: zu lange Zellen ablehnen, eine alte lange Zelle bleibt beim Ändern der Nachbarzelle ganz
  const cells = (list) => send(b, ed, { op: 'tpatch', id: 't', cells: list });
  assert.ok(!cells([[0, 1, 'neu']]).blocked && at('t').cells[0][0].length === 12000 && at('t').cells[0][1] === 'neu');
  assert.strictEqual(cells([[0, 1, 'z'.repeat(12001)]]).blocked, 'tooLarge');
  assert.strictEqual(at('t').cells[0][1], 'neu');
  assert.ok(!cells([[0, 0, 'y'.repeat(11000)]]).blocked && at('t').cells[0][0].length === 11000, 'Kürzen behält den Rest');
  // Rückgängig in einem Schritt mit der Nachbarzelle: Beides kommt zurück
  cells([[0, 0, 'kurz'], [0, 1, 'anders']]);
  assert.ok(!cells([[0, 0, 'y'.repeat(12000)], [0, 1, 'neu']]).blocked && at('t').cells[0][0].length === 12000 && at('t').cells[0][1] === 'neu', 'Rückgängig nach dem Kürzen einer Zelle');

  // Weit Entferntes darf sich bewegen, aber nicht Schritt für Schritt immer weiter hinaus
  for (const x of [8e9, 1e10, 2e10, 4e10]) put({ ...at('weit'), x });
  assert.strictEqual(at('weit').x, 1e10);

  // Privates anderer: gleiche Antwort, wie lang es auch ist, und dieselben Gründe wie bei einer unbekannten Kennung. Auch nach dem Löschen.
  {
    const p = board([note('p1', { priv: '9', text: 'a' }), note('p2', { priv: '9', text: long }), note('p3', { priv: '9', text: long, modLock: true })]);
    const other = person(p, 2, 'editor'), own = person(p, 9, 'editor');
    const says = (id, ...op) => op.map((o) => send(p, other, o(id))).map((x) => [x.blocked, x.refused, (x.revert || []).map((v) => [v.op, v.el?.hidden, Object.keys(v.el || {}).sort().join()])]);
    const tries = [
      (id) => ({ op: 'upsert', el: note(id, { text: 'x'.repeat(120000) }) }), (id) => ({ op: 'upsert', el: note(id, { text: 'kurz' }) }),
      (id) => ({ op: 'patch', id, set: { x: 5 } }), (id) => ({ op: 'patch', id, set: { text: 'x'.repeat(120000) } }),
    ];
    assert.deepStrictEqual(says('p2', ...tries), says('p1', ...tries));
    assert.deepStrictEqual(says('p3', ...tries), says('p1', ...tries));
    assert.strictEqual(says('p2', tries[0])[0][0], says('gibtesnicht', tries[0])[0][0]);
    assert.strictEqual(p.elements.get('p2').text, long);
    // Auch jenseits der Grenze für das ganze Element derselbe Grund
    const vast = (id) => ({ op: 'upsert', el: { id, type: 'image', x: 0, y: 0, w: 10, h: 10, src: 'data:image/svg+xml;base64,' + 'A'.repeat(8.5 * 1024 * 1024) } });
    assert.deepStrictEqual([says('p2', vast)[0][0], says('p1', vast)[0][0]], [says('gibtesnicht', vast)[0][0], says('gibtesnicht', vast)[0][0]]);
    send(p, own, { op: 'delete', id: 'p2' });
    assert.strictEqual(send(p, other, tries[0]('p2')).blocked, 'tooLarge', 'Gelöschtes verrät seine Länge nicht');
    assert.ok(!send(p, own, tries[0]('p2')).blocked, 'die Person selbst holt es zurück');
  }

  // Nach einem Neustart kennt der Speicher Gelöschtes nicht mehr, die Aufbewahrung schon (recall)
  const fresh = board([]), again = person(fresh, 2, 'editor');
  Object.assign(fresh, { recentlyDeleted: new Set() });
  boards.rememberDeleted(fresh, note('alt', { text: long }), null);
  assert.ok(!send(fresh, again, { op: 'upsert', el: note('alt', { text: long }) }).blocked && fresh.elements.get('alt').text === long);
  console.log('Grenzen für Elemente auf dem Server: alles in Ordnung');
}

module.exports = { browser, server, fromCore };
