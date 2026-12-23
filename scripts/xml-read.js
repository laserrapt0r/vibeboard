'use strict';
// Für Prüfungen der erzeugten Dateien (Visio, BPMN)
const assert = require('assert');

// Kleiner strenger XML-Leser: Verschachtelung, Attribute, Verweise und verbotene Zeichen
function parse(xml) {
  assert.ok(!/[\u0000-\u0008\u000b\u000c\u000e-\u001f\ufffe\uffff]/.test(xml), 'verbotenes Zeichen');
  assert.ok(!/&(?!(amp|lt|gt|quot|#10|#9);)/.test(xml), 'unmaskiertes &');
  const root = { name: '', kids: [], text: '' }, stack = [root];
  const re = /<\?xml[^>]*\?>|<(\/?)([\w:]+)((?:\s+[\w:]+="[^"<]*")*)\s*(\/?)>|([^<]+)/gy;
  while (re.lastIndex < xml.length) {
    const at = re.lastIndex, m = re.exec(xml);
    assert.ok(m, 'kein XML bei: ' + xml.slice(at, at + 80));
    if (m[5] !== undefined) stack.at(-1).text += m[5];
    else if (m[1]) assert.strictEqual(stack.pop().name, m[2], 'falsch geschlossen');
    else if (m[2]) {
      const attrs = {};
      for (const [, k, v] of m[3].matchAll(/([\w:]+)="([^"]*)"/g)) {
        assert.ok(!(k in attrs), 'doppeltes Attribut');
        attrs[k] = v;
      }
      const n = { name: m[2], attrs, kids: [], text: '' };
      stack.at(-1).kids.push(n);
      if (!m[4]) stack.push(n);
    }
  }
  assert.strictEqual(stack.length, 1, 'nicht geschlossen');
  return root.kids[0];
}
const all = (n, name) => n.kids.flatMap((k) => [...(k.name === name ? [k] : []), ...all(k, name)]);

module.exports = { parse, all };
