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

// So viel vom DOM, wie die Importe von PowerPoint und draw.io brauchen (statt DOMParser). Namensräume stehen nur als Kürzel davor.
const plain = (s) => s.replace(/&(amp|lt|gt|quot|#10|#9);/g, (_, k) => ({ amp: '&', lt: '<', gt: '>', quot: '"', '#10': '\n', '#9': '\t' })[k]);
class Dom {
  constructor(n, parentNode) {
    Object.assign(this, { n, parentNode, nodeName: n.name, localName: n.name.split(':').at(-1) });
    this.children = n.kids.map((k) => new Dom(k, this));
  }
  get textContent() {
    return plain(this.n.text) + this.children.map((k) => k.textContent).join('');
  }
  getAttribute(k) {
    return Object.hasOwn(this.n.attrs || {}, k) ? plain(this.n.attrs[k]) : null;
  }
  getAttributeNS(ns, k) {
    return this.getAttribute('r:' + k);
  }
  below(test) {
    return this.children.flatMap((k) => [...(test(k) ? [k] : []), ...k.below(test)]);
  }
  getElementsByTagNameNS(ns, name) {
    const short = ns.includes('presentationml') ? 'p:' : 'a:';
    return this.below((k) => k.nodeName === short + name);
  }
  // Nur „name“ und „:scope > name[as="wert"]“
  querySelectorAll(sel) {
    const [, own, name, as] = /^(:scope > )?(\w+)(?:\[as="(\w+)"\])?$/.exec(sel);
    const test = (k) => k.nodeName === name && (!as || k.getAttribute('as') === as);
    return own ? this.children.filter(test) : this.below(test);
  }
  querySelector(sel) {
    return this.querySelectorAll(sel)[0] || null;
  }
}
class DOMParser {
  parseFromString(xml, type) {
    // HTML: nur der Text ohne Markup
    if (type === 'text/html') return { body: { textContent: plain(xml.replace(/<[^<>]*>/g, '')) } };
    const doc = new Dom({ name: '#document', kids: [parse(xml)], text: '' }, null);
    doc.documentElement = doc.children[0];
    return doc;
  }
}

module.exports = { parse, all, DOMParser };
