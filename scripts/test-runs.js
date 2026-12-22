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
    const w = 30 + r(220), h = 20 + r(200), size = 8 + r(30), bold = !r(2), lists = !r(2);
    const runs = [{ s: 0, e: text.length, c: '#e03131' }];
    const one = wrap(text, w, size, bold, false, lists), two = wrap(text, w, size, bold, false, lists, runs);
    assert.deepStrictEqual([...two], [...one], `Umbruch weicht ab: ${JSON.stringify({ text, w, size, lists })}`);
    assert.deepStrictEqual(two.indents, one.indents, `Einzug weicht ab: ${JSON.stringify({ text, w, size })}`);
    const a = fitText(text, w, h, bold, 1.25, lists), b = fitText(text, w, h, bold, 1.25, lists, runs);
    assert.deepStrictEqual([b.size, [...b.lines]], [a.size, [...a.lines]], `Automatische Größe weicht ab: ${JSON.stringify({ text, w, h })}`);
    // Mit fetten Wörtern bleibt jede Zeile in der Breite, und es geht kein sichtbares Zeichen verloren
    const cut = r(text.length + 1);
    const mixed = wrap(text, w, size, false, false, lists, [{ s: cut, e: text.length, b: true }]);
    assert.strictEqual(mixed.join('').replace(/\s/g, ''), text.replace(/\s/g, ''), `Zeichen verloren: ${JSON.stringify({ text, cut })}`);
    n++;
  }
  console.log(`Umbruch: ${n} Texte, mit und ohne Bereiche gleich`);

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
  process.exit(0);
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
