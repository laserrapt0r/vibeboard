'use strict';
// Prüft Umbruch und Darstellung von Texten, in denen einzelne Wörter anders formatiert sind (public/js/util.js, render.js).
// Schriftbreiten sind nachgebaut, die Logik ist die echte. Aufruf: npm run test:runs
const assert = require('assert');

globalThis.TextOps = require('../public/js/text-ops.js');
globalThis.TextRuns = require('../public/js/text-runs.js');
Object.defineProperty(globalThis, 'navigator', { value: { languages: ['de'], language: 'de' }, configurable: true });
const ctx = { font: '', measureText(t) {
  const size = Number(/([\d.]+)px/.exec(this.font)[1]);
  let w = 0;
  for (const ch of t) w += 'il .,-1'.includes(ch) ? 0.28 : 'mwMW'.includes(ch) ? 0.85 : 0.55;
  // Andere Schriftarten laufen anders weit: So fällt eine Stelle auf, die mit der falschen misst
  if (/Courier/.test(this.font)) w = [...t].length * 0.62;
  if (/Georgia/.test(this.font)) w *= 1.17;
  return { width: w * size * (/bold/.test(this.font) ? 1.1 : 1) };
} };
const node = () => new Proxy(function stub() {}, { get: (t, k) => (k === 'getContext' ? () => ctx : k === Symbol.toPrimitive ? () => '' : k === Symbol.iterator ? function* none() {} : node()), apply: () => node(), set: () => true });
globalThis.document = { createElement: node, createTreeWalker: () => ({ nextNode: () => null }), querySelector: () => null, querySelectorAll: () => [], addEventListener() {}, documentElement: node(), body: node(), head: node(), readyState: 'complete' };
globalThis.NodeFilter = { SHOW_TEXT: 4 };
globalThis.window = globalThis;
globalThis.addEventListener = () => {};
globalThis.matchMedia = () => ({ matches: false, addEventListener() {} });
globalThis.location = { search: '', pathname: '/', href: 'http://localhost/', hash: '', origin: 'http://localhost' };
globalThis.localStorage = { getItem: () => null, setItem() {}, removeItem() {} };

function random(seed) {
  let s = seed >>> 0 || 1;
  return (n) => {
    s ^= s << 13; s >>>= 0;
    s ^= s >>> 17;
    s ^= s << 5; s >>>= 0;
    return s % n;
  };
}

(async () => {
  const { wrap, fitText, measure } = await import('../public/js/util.js');
  const { textLayout, textSvg, safeEl } = await import('../public/js/render.js');
  const BITS = ['Wort', 'ein', ' ', ' ', ' ', '  ', '\n', '- ', '• ', '1. ', 'KI-Zusammenfassung', 'Donaudampfschifffahrt', '😀', 'mm', '-', 'x'];

  // Bereiche, die nichts am Schnitt ändern, dürfen keine Zeile und keine Größe verschieben
  let n = 0;
  for (let seed = 1; seed <= 20000; seed++) {
    const r = random(seed * 7919);
    const text = Array.from({ length: 1 + r(14) }, () => BITS[r(BITS.length)]).join('');
    const w = 30 + r(220), h = 20 + r(200), size = 8 + r(30), bold = !r(2), lists = !r(2), font = ['', 'serif', 'mono'][seed % 3];
    const runs = [{ s: 0, e: text.length, c: '#e03131' }];
    const one = wrap(text, w, size, bold, false, lists, null, font), two = wrap(text, w, size, bold, false, lists, runs, font);
    assert.deepStrictEqual([...two], [...one], `Umbruch weicht ab: ${JSON.stringify({ text, w, size, lists })}`);
    assert.deepStrictEqual(two.indents, one.indents, `Einzug weicht ab: ${JSON.stringify({ text, w, size })}`);
    const a = fitText(text, w, h, bold, 1.25, lists, null, font), b = fitText(text, w, h, bold, 1.25, lists, runs, font);
    assert.deepStrictEqual([b.size, [...b.lines]], [a.size, [...a.lines]], `Automatische Größe weicht ab: ${JSON.stringify({ text, w, h })}`);
    // Mit fetten Wörtern bleibt jede Zeile in der Breite, und es geht kein sichtbares Zeichen verloren
    const cut = r(text.length + 1);
    const mixed = wrap(text, w, size, false, false, lists, [{ s: cut, e: text.length, b: true }]);
    assert.strictEqual(mixed.join('').replace(/\s/g, ''), text.replace(/\s/g, ''), `Zeichen verloren: ${JSON.stringify({ text, cut })}`);
    n++;
  }
  console.log(`Umbruch: ${n} Texte, mit und ohne Bereiche gleich`);

  // Links auf Elemente ziehen mit um, wenn ihr Ziel mitkam
  {
    const l = (board, id) => ({ s: 0, e: 1, l: `https://vb.example/board/${board}#el=${id}` }), T = globalThis.TextRuns;
    const go = (how) => T.relink([l('ALT', 'a'), l('ANDERS', 'a'), l('ALT', 'fehlt'), { s: 0, e: 1, b: true }, { s: 0, e: 1, l: 'https://vb.example/board/ALT' }], { to: 'NEU', ...how }).map((x) => x.l?.slice(8) || 'x');
    const rest = ['vb.example/board/ALT#el=fehlt', 'x', 'vb.example/board/ALT'];
    assert.deepStrictEqual(go({ from: 'ALT', ids: new Set(['a']) }), ['vb.example/board/NEU#el=a', 'vb.example/board/ANDERS#el=a', ...rest]);
    assert.deepStrictEqual(go({ ids: new Map([['a', 'b']]), origin: 'https://neu.example' }), ['neu.example/board/NEU#el=b', 'neu.example/board/NEU#el=b', ...rest], 'Herkunft unbekannt');
    assert.strictEqual(go({ from: '', ids: new Set(['a']) })[0], 'vb.example/board/ALT#el=a', 'keine eigenen Links');
  }

  // Listen umnummerieren: Schritte führen genau zum neuen Text, und Formatierung bleibt an ihren Wörtern
  const { lineSteps, EditHistory } = await import('../public/js/rich-field.js');
  const O = globalThis.TextOps, R = globalThis.TextRuns;
  for (let seed = 1; seed <= 20000; seed++) {
    const r = random(seed * 104729);
    const list = (k) => Array.from({ length: k }, () => ['1. eins', '2. zwei', '3. ', '  ◦ drei', '• eins', 'frei', '', '10. zwei'][r(8)]);
    const a = list(1 + r(6)), b = list(1 + r(6));
    assert.strictEqual(O.apply(a.join('\n'), lineSteps(a, b)), b.join('\n'), JSON.stringify({ a, b }));
  }
  const old = '1. eins\n2. zwei fett\n3. drei', bold = [{ s: 16, e: 20, b: true }];
  const steps = lineSteps(old.split('\n'), ['1. eins', '2. ', '3. zwei fett', '4. drei']);
  assert.deepStrictEqual(R.map(bold, steps, old), [{ s: 20, e: 24, b: true }]);

  // Rückgängig: Nach allen Schritten bleibt genau das Fremde, auch wenn es davor und dahinter steht
  for (let seed = 1; seed <= 20000; seed++) {
    const r = random(seed * 15485863);
    let cur = { text: 'aaa bbb ccc', runs: [] };
    const hist = new EditHistory(cur);
    let theirs = '';
    const n = 3 + r(6);
    for (let i = 0; i < n; i++) {
      if (r(3) === 0) {
        const ops = [{ p: r(cur.text.length + 1), i: '#' }];
        theirs += '#';
        cur = R.advance(cur, { ops, fmt: [] });
        hist.others(ops, cur);
      } else {
        const p = r(cur.text.length), set = [{ b: true }, { i: true }, { c: '#ff0000' }][r(3)];
        const step = r(2) ? { ops: [{ p, i: 'X' }], fmt: [] } : { ops: [], fmt: [{ p, n: 1 + r(4), set }] };
        cur = R.advance(cur, step);
        hist.note(cur, r(2) ? 'type' : 'format', i * 500);
      }
    }
    const full = cur;
    let count = 0;
    for (let s = hist.take(-1, cur); s; s = hist.take(-1, cur), count++) cur = R.advance(cur, s);
    assert.strictEqual(cur.text.replace(/#/g, ''), 'aaa bbb ccc', `Rückgängig unvollständig (${seed})`);
    assert.strictEqual(cur.text.replace(/[^#]/g, ''), theirs, `Fremdes verloren (${seed})`);
    // Fremdes direkt hinter einem formatierten Wort hat dessen Aussehen übernommen und behält es; Eigenes ist überall zurückgenommen
    for (const x of cur.runs) assert(/^#+$/.test(cur.text.slice(x.s, x.e)), `Formatierung bleibt übrig (${seed}): ${JSON.stringify(cur)}`);
    for (; count > 0; count--) cur = R.advance(cur, hist.take(1, cur) || { ops: [], fmt: [] });
    assert.strictEqual(cur.text, full.text, `Wiederholen weicht ab (${seed})`);
  }
  console.log('Listen und Rückgängig: bestanden');

  // Schriftart: Jede Zeile passt in der Schrift, in der sie erscheint; Unbekanntes gibt es nicht
  for (const type of ['sticky', 'shape', 'text']) {
    for (const fontSize of [18, 'auto']) {
      for (const runs of [undefined, [{ s: 0, e: 6, b: true }]]) {
        const seen = ['serif', 'mono', undefined, 'x" onload="y'].map((font) => {
          const e = safeEl({ type, text: 'Donaudampfschiff fährt wmwm bis Wien und iiii wieder zurück', fontSize, font, runs }), at = { x: 0, y: 0, w: 150, h: 400 }, lay = textLayout(e, at);
          for (const l of lay.lines) assert(measure(l.trim(), lay.size, false, false, e.font) <= 151, `${type} ${font}: ${l}`);
          return textSvg(at, lay);
        });
        assert(seen[0].includes('Georgia') && seen[1].includes('Courier New') && !/Georgia|Courier|onload/.test(seen[2]) && seen[3] === seen[2]);
      }
    }
  }

  const box = { x: 0, y: 0, w: 300, h: 100 };
  const el = { type: 'sticky', text: 'Bitte <bald> prüfen', fontSize: 20, underline: true, runs: [{ s: 6, e: 12, b: true, u: false, h: '#ffec99' }, { s: 13, e: 19, l: 'https://example.org/?a=1&b="2"', c: '#1971c2' }] };
  const svg = textSvg(box, textLayout(safeEl(el), box), { align: 'left', underline: el.underline });
  assert(!svg.includes('data-href'), 'Adresse mit Anführungszeichen muss entfallen');
  el.runs[1].l = 'https://example.org/?a=1&b=2';
  const ok = textSvg(box, textLayout(safeEl(el), box), { align: 'left', underline: el.underline });
  assert(ok.includes('data-href="https://example.org/?a=1&amp;b=2"'), ok);
  assert(ok.includes('&lt;bald&gt;') && !ok.includes('<bald>'), ok);
  const mark = /<rect x="([\d.]+)" y="([\d.]+)" width="([\d.]+)"/.exec(ok);
  assert(Math.abs(mark[1] - measure('Bitte ', 20, false, false)) < 0.2 && Math.abs(mark[3] - measure('<bald>', 20, true, false)) < 0.2, `Textmarker sitzt falsch: ${mark[0]}`);
  assert(!/<text[^>]*text-decoration/.test(ok) && /<tspan(?![^>]*text-decoration)[^>]*>&lt;bald/.test(ok), `Unterstreichung nicht aufgehoben: ${ok}`);
  assert.strictEqual(safeEl({ type: 'sticky', text: 'abc', runs: [{ s: 0, e: 3, c: '"><script>' }] }).runs, undefined);
  assert.strictEqual(safeEl({ type: 'card', text: 'abc', runs: [{ s: 0, e: 3, b: true }] }).runs, undefined);
  // Ohne Bereiche bleibt die Ausgabe, wie sie war
  assert(!textSvg(box, textLayout({ type: 'sticky', text: 'Hallo Welt', fontSize: 20 }, box)).includes('<rect'));
  console.log('Darstellung: bestanden');

  // Einfügen: DOMParser ist hier nachgebaut, den echten prüft der Browsertest
  const { runsFromHtml, runsFromClipboard, RUNS_MIME } = await import('../public/js/paste-format.js');
  const node = (x) => (typeof x === 'string' ? { nodeType: 3, data: x } : { nodeType: 1, tagName: x[0], getAttribute: () => x[2] || null, childNodes: x[1].map(node) });
  let dom;
  globalThis.DOMParser = class {
    parseFromString() {
      return { body: node(['BODY', dom]) };
    }
  };
  const paste = (nodes, plain) => {
    dom = nodes;
    return runsFromHtml('<p>', plain);
  };
  assert.deepStrictEqual(paste([['U', ['foo ', ['B', ['bar']], ' baz']]], 'foo bar baz'), [{ s: 0, e: 4, u: true }, { s: 4, e: 7, b: true, u: true }, { s: 7, e: 11, u: true }]);
  assert.deepStrictEqual(paste([['A', [['SPAN', ['foo']], ['SPAN', [' ']], ['SPAN', ['bar']]], 'https://example.org/'], ' Ende'], 'foo bar Ende'), [{ s: 0, e: 7, l: 'https://example.org/' }]);
  const many = Array.from({ length: 1200 }, () => 'x').join('\n');
  assert.deepStrictEqual(paste([...many.split('\n').map((t) => ['P', [t]]), ['B', ['fett']]], `${many}\nfett`), [{ s: many.length + 1, e: many.length + 5, b: true }]);
  const own = JSON.stringify({ text: 'Prix\u00a0: rot', runs: [{ s: 7, e: 10, c: '#e03131', h: '#ffec99' }] });
  assert.deepStrictEqual(runsFromClipboard({ getData: (t) => (t === RUNS_MIME ? own : '') }, 'Prix : rot'), [{ s: 7, e: 10, c: '#e03131', h: '#ffec99' }]);
  console.log('Einfügen: bestanden');

  // Linienbrücken
  const { crossings, jumpsOf, jumpPath, JumpBook } = await import('../public/js/line-jumps.js');
  const P = (...xy) => Array.from({ length: xy.length / 2 }, (_, i) => ({ x: xy[i * 2], y: xy[i * 2 + 1] }));
  const line = (id, routing, ...xy) => {
    const poly = P(...xy), xs = poly.map((p) => p.x), ys = poly.map((p) => p.y);
    return { id, routing, poly, bbox: { x: Math.min(...xs), y: Math.min(...ys), w: Math.max(...xs) - Math.min(...xs), h: Math.max(...ys) - Math.min(...ys) } };
  };
  assert.deepStrictEqual(crossings(P(0, 50, 100, 50), P(40, 0, 40, 100)), [40]);
  assert.deepStrictEqual(crossings(P(0, 50, 100, 50), P(40, 0, 40, 50, 80, 100)), [40], 'Ecke genau auf der Linie zählt einmal');
  assert.deepStrictEqual(crossings(P(0, 50, 100, 50), P(3, 0, 3, 100)), [], 'am Ende ist kein Platz');
  assert.deepStrictEqual(crossings(P(0, 50, 100, 50), P(20, 50, 80, 50)), [], 'gleiche Richtung');
  assert.deepStrictEqual(crossings(P(0, 0, 0, 50, 100, 50), P(40, 0, 40, 100)), [90], 'Abstand zählt über die Ecke');
  const flat = line('a', 'straight', 0, 50, 100, 50), tall = line('b', 'elbow', 40, 0, 40, 100), bow = line('c', undefined, 60, 0, 60, 100);
  assert.deepStrictEqual([jumpsOf(flat, [flat, tall]), jumpsOf(tall, [flat, tall])], [[], [50]], 'die obere springt');
  assert.deepStrictEqual([jumpsOf(flat, [flat, bow]), jumpsOf(bow, [flat, bow])], [[60], []], 'Kurven bleiben glatt');
  assert.strictEqual(jumpPath(P(0, 50, 100, 50), [40]), 'M0,50 L33,50 A7,7 0 0 1 47,50 L100,50');
  assert.strictEqual(jumpPath(P(100, 50, 0, 50), [60]), 'M100,50 L47,50 A7,7 180 0 0 33,50 L0,50', 'auch rückwärts nach oben');
  assert.strictEqual(jumpPath(P(0, 50, 100, 50), [40, 50]), 'M0,50 L33,50 A12,7 0 0 1 57,50 L100,50', 'dichte Linien teilen sich einen Bogen');
  // Schrittweise nachgeführt gleich wie ganz neu gerechnet
  const kinds = ['straight', 'elbow', undefined];
  const book = new JumpBook();
  const all = new Map();
  const roll = random(4711);
  let seen = 0;
  for (let step = 0; step < 1500; step++) {
    const id = 'l' + roll(25);
    const next = roll(5) ? line(id, kinds[roll(3)], roll(400), roll(400), roll(400), roll(400), roll(400), roll(400)) : null;
    if (next) all.set(id, next);
    else all.delete(id);
    const order = [...all.keys()].sort();
    book.update([[id, next]], order);
    const lines = order.map((x) => all.get(x));
    for (const l of lines) assert.deepStrictEqual(book.jumps.get(l.id) || [], jumpsOf(l, lines), `Brücken veraltet (${step})`);
    assert(book.jumps.size <= lines.length);
    seen += book.jumps.size;
  }
  // Viele auf einmal gehen über das Raster und müssen dasselbe liefern
  const many2 = Array.from({ length: 400 }, (_, i) => {
    const x = roll(6000) - 3000, y = roll(6000) - 3000, far = roll(20) ? 400 : 6000;
    return line('m' + i, kinds[roll(3)], x, y, x + roll(far), y + roll(far), x + roll(far), y - roll(far));
  });
  const full = new JumpBook();
  full.update(many2.map((l) => [l.id, l]), many2.map((l) => l.id));
  for (const l of many2) assert.deepStrictEqual(full.jumps.get(l.id) || [], jumpsOf(l, many2), 'Raster findet andere Nachbarn');
  assert(full.jumps.size > 100, `Raster: kaum Brücken (${full.jumps.size})`);
  assert(seen > 1000, `Der Zufallstest traf kaum Brücken: ${seen}`);
  console.log('Linienbrücken: bestanden');

  // Zahlenformate aus Tabellendateien
  globalThis.TableFormula = require('../public/js/table-formula.js');
  const { formatKind, showNumber, csvRows, odsCell } = await import('../public/js/table-file.js');
  const de = { dec: ',', locale: 'de-DE' };
  for (const [raw, code, want, more] of [
    ['0.30000000000000004', '', '0,3'], ['1234.5', '#,##0.00', '1234,50'], ['1.25', '0.0#', '1,25'], ['1.2', '0.0#', '1,2'], ['0.155', '0%', '16 %'], ['0.155', '0.0%', '15,5 %'],
    ['0.5', '# ?/?', '0,5'], ['12345', '0.00E+00', '12345'], ['-0.001', '0.00', '0,00'], ['3', '0" Tage"', '3'], ['5', '[Red]0;[Blue]-0', '5'], ['7.5', '#,##0.00 "€"', '7,50'], ['7.5', '[$€-407] 0.00', '7,50'],
    ['46378', 'yyyy-mm-dd', '22.12.2026'], ['46378.75', 'dd.mm.yyyy hh:mm', '22.12.2026 18:00'], ['0.75', 'h:mm', '18:00'], ['1.5', '[h]:mm:ss', '36:00:00'], ['1', 'd.m.yy', '01.01.1900'], ['61', 'd.m.yy', '01.03.1900'],
    ['0', 'd.m.yy', '01.01.1904', { base1904: true }], ['46378', 'mmmm', '22.12.2026'], ['abc', '0', 'abc'], ['1067', '00000', '01067'], ['7', '000.0', '007,0'], ['0.5', '[mm]:ss', '720:00'], ['0.001', '[s]', '86'], ['-5', 'd.m.yy', '-5'],
  ]) assert.strictEqual(showNumber(raw, code, { ...de, ...more }), want, `${raw} mit ${code}`);
  for (const [raw, code, want, locale] of [['1.005', '0.00', '1,01'], ['2.675', '0.00', '2,68'], ['-8.325', '0.00', '-8,33'], ['1.085', '', '1,0850'], ['-12.345', '', '-12,3450'], ['0.12345', '0.000%', '12,3450 %'], ['1.0854', '', '1,0854'],
    ['0.125', '', '0,125'], ['1234.567', '', '1234,567'], ['46117', 'dd/mm/yyyy', '2026-04-05', 'fr-FR'], ['46117', 'dd/mm/yyyy', '2026-04-05', 'es-ES'], ['1e-7', '0.00', '0,00'], ['1e22', '0', '1e+22']]) {
    assert.strictEqual(showNumber(raw, code, { ...de, ...(locale ? { locale } : {}) }), want, `${raw} mit ${code}`);
  }
  // Jede Zahl aus einer Datei liest die Tabelle wieder als dieselbe
  for (let i = 0; i < 5000; i++) {
    const v = Number(((roll(2) ? 1 : -1) * (roll(1e7) / 10 ** roll(7))).toPrecision(12)), text = showNumber(String(v), '', roll(2) ? de : { dec: '.', locale: 'en-US' });
    assert.strictEqual(globalThis.TableFormula.numberOf(text), v, `${v} als ${text}`);
  }
  // OpenDocument: Der angezeigte Text gilt, außer er läse sich als anderer Wert
  const ods = (text, at) => odsCell({ children: text ? [{ localName: 'p', childNodes: [{ nodeType: 3, data: text }] }] : [], getAttribute: (n) => at[n.slice(7)] ?? null });
  for (const [text, at, want] of [['1,234', { value: '1.234' }, '1,2340'], ['1.234', { value: '1234' }, '1.234'], ['12,345 %', { value: '0.12345' }, '12,3450 %'], ['1,23', { value: '1.234' }, '1,23'], ['1,234', {}, '1,234'],
    ['05/04/2026', { 'date-value': '2026-04-05' }, '2026-04-05'], ['05.04.2026', { 'date-value': '2026-04-05' }, '05.04.2026'], ['05/04/2026 10:30', { 'date-value': '2026-04-05T10:30:00' }, '2026-04-05 10:30:00']]) {
    assert.strictEqual(ods(text, at), want, `ODS ${text}`);
  }
  assert.deepStrictEqual(formatKind('General'), {});
  assert.deepStrictEqual(csvRows('\ufeffa;"b;c"\r\n;\r\n"x\ny";=1+1\r\n').rows, [['a', 'b;c'], ['', ''], ['x\ny', "'=1+1"]]);
  assert.deepStrictEqual(csvRows("sep=,\n'-abc,'=x\n-5,'n").rows, [['-abc', "'=x"], ['-5', "'n"]]);
  assert.deepStrictEqual(csvRows('Regal 5" breit,Preis\nx,1').rows[0], ['Regal 5" breit', 'Preis']);
  assert.deepStrictEqual(csvRows('"a,b,c";d\n1;2').rows, [['a,b,c', 'd'], ['1', '2']]);
  assert.deepStrictEqual(csvRows('x;\u0000=1+1').rows, [['x', "'=1+1"]]);
  // Trennzeichen: nicht das häufigste, sondern das regelmäßige
  for (const [text, want] of [['1,5;2,5;3,5\n4,5;5,5;6,5', ['1,5', '2,5', '3,5']], ['1,5;2,5;3,5', ['1,5', '2,5', '3,5']], ['Ort, PLZ;Menge, kg;Preis, EUR\nHof;3;4,50', ['Ort, PLZ', 'Menge, kg', 'Preis, EUR']],
    ['Artikel;Menge;Preis\nA;1,5\nB;2,5;3\nC;1,5\nD;1,5;2', ['Artikel', 'Menge', 'Preis']], ['Name,Note\nA,x; y; z\nB,ohne', ['Name', 'Note']], ['Bericht 2026\na;b\n1,5;2', ['Bericht 2026']], ['a\tb,c;d\n1\t2', ['a', 'b,c;d']], ['nur Text', ['nur Text']]]) {
    assert.deepStrictEqual(csvRows(text).rows[0].filter(Boolean), want, text);
  }
  const big = csvRows(Array.from({ length: 300 }, (_, r) => Array.from({ length: 60 }, (_, c) => `${r}.${c}`).join('\t')).join('\n'));
  assert(big.cut && big.rows.length === 200 && big.rows[0].length === 50 && big.rows[199][49] === '199.49');
  const long = (n, start = '') => csvRows(`${start}${'x'.repeat(n - start.length)};b`);
  assert(long(10000).rows[0][0].length === 10000 && !long(10000).short, 'was eine Zelle fasst, bleibt ganz');
  assert(long(10001).short && long(10001).rows[0][0].length === 10000, 'Gekürztes wird gemeldet');
  assert(long(10001, '=').rows[0][0].length === 10000, 'auch mit vorangestelltem Hochkomma nicht zu lang für das Board');
  assert(long(10000, '=').short && !long(9999, '=').short, 'auch das eine Zeichen wird gemeldet');
  console.log('Tabellendateien: bestanden');
  process.exit(0);
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
