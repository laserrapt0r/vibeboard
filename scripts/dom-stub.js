'use strict';
// Ersatz für das, was die Browsermodule beim Laden erwarten, damit Prüfungen ihre reinen Berechnungen in Node ausführen können.
// Text misst sich mit einer festen Breite je Zeichen. Gezeichnet wird nichts.
globalThis.TextOps = require('../public/js/text-ops.js');
globalThis.TextRuns = require('../public/js/text-runs.js');
globalThis.TableFields = require('../public/js/table-fields.js');
globalThis.XmlTree = require('../public/js/xml-tree.js');
globalThis.TableOps = require('../public/js/table-ops.js');
globalThis.CardStatus = require('../public/js/card-status.js');
globalThis.ElementLimits = require('../public/js/element-limits.js');
Object.defineProperty(globalThis, 'navigator', { value: { languages: ['de'], language: 'de' }, configurable: true });
const ctx = { font: '', measureText(t) {
  return { width: [...t].length * Number(/([\d.]+)px/.exec(this.font)[1]) * 0.55 };
} };
const node = () => new Proxy(function stub() {}, { get: (t, k) => (k === 'getContext' ? () => ctx : k === Symbol.toPrimitive ? () => '' : k === Symbol.iterator ? function* none() {} : node()), apply: () => node(), set: () => true });
globalThis.document = { createElement: node, createTreeWalker: () => ({ nextNode: () => null }), querySelector: () => null, querySelectorAll: () => [], addEventListener() {}, documentElement: node(), body: node(), head: node(), readyState: 'complete' };
globalThis.window = globalThis;
globalThis.addEventListener = () => {};
globalThis.matchMedia = () => ({ matches: false, addEventListener() {} });
globalThis.location = { search: '', pathname: '/', href: 'http://localhost/', hash: '', origin: 'http://localhost' };
globalThis.localStorage = { getItem: () => null, setItem() {}, removeItem() {} };
