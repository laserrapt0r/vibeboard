/*
 * Kleiner XML-Leser für fremde Dateien und Antworten – gemeinsam für Browser (Visio-Import) und Server (WebDAV).
 * Im Browser als Modul geladen (globalThis.XmlTree), auf dem Server per require().
 *
 * Der Inhalt gilt als feindlich: keine DTD und keine eigenen Entitäten, Grenzen für Tiefe und Anzahl, jedes Zeichen wird einmal von links nach
 * rechts gelesen. Nachgeladen wird nichts. Was kein wohlgeformtes XML ist, führt zu einem Fehler.
 *
 * Knoten: { name, attrs: Map, kids: [Knoten | Text] }. Namen stehen ohne Präfix („D:href“ → „href“).
 */
(function (root) {
  'use strict';

  const LIMITS = { depth: 100, nodes: 200000, attrs: 200, text: Infinity };
  const STEP = { tags: 64, chars: 65536 };
  const NAMED = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" };
  const NAME = /[^\s<>/="'&]+/y, SPACE = /\s*/y;

  const fail = (what) => new Error('XML: ' + what);
  const local = (name) => name.slice(name.indexOf(':') + 1);

  function single(key) {
    if (Object.hasOwn(NAMED, key)) return NAMED[key];
    const m = /^#(?:x([0-9a-f]{1,6})|(\d{1,7}))$/i.exec(key);
    if (!m) throw fail('unbekannter Verweis');
    const n = m[1] ? parseInt(m[1], 16) : Number(m[2]);
    // Nicht erlaubte Zeichen entfallen, statt später die Datenbank oder die Anzeige zu stören
    const ok = n === 9 || n === 10 || n === 13 || (n >= 32 && n <= 0x10ffff && !(n >= 0xd800 && n <= 0xdfff) && n !== 0xfffe && n !== 0xffff);
    return ok ? String.fromCodePoint(n) : '';
  }
  // Ohne replace: Das sammelt erst alle Treffer und braucht bei Millionen von „&“ das Hundertfache an Speicher. Hier endet es beim ersten falschen.
  function decode(s) {
    let i = s.indexOf('&');
    if (i < 0) return s;
    let done = '', part = [], from = 0;
    for (; i >= 0; i = s.indexOf('&', from)) {
      const end = s.slice(i + 1, i + 14).indexOf(';');
      if (end < 0) throw fail('unbekannter Verweis');
      part.push(s.slice(from, i), single(s.slice(i + 1, i + 1 + end)));
      from = i + end + 2;
      if (part.length > 4000) {
        done += part.join('');
        part = [];
      }
    }
    return done + part.join('') + s.slice(from);
  }

  /**
   * Liest in kleinen Schritten: Der Aufrufer bestimmt, wann es weitergeht, und kann dazwischen anderes erledigen.
   * limits.left: gemeinsamer Vorrat an Knoten für mehrere Teile einer Datei ({ n }). limits.text: längster einzelner Text oder Wert.
   * each(Knoten): erhält jedes fertige Kind der Wurzel, das danach nicht im Speicher bleibt. Liefert es false, ist Schluss.
   */
  function* steps(text, limits = {}, each = null) {
    const max = { ...LIMITS, ...limits }, left = limits.left || { n: max.nodes };
    const top = { name: '', attrs: new Map(), kids: [] }, stack = [top];
    let at = text.charCodeAt(0) === 0xfeff ? 1 : 0;
    const past = (mark, from) => {
      const i = text.indexOf(mark, from);
      if (i < 0) throw fail('unvollständig');
      return i;
    };
    const skip = () => {
      SPACE.lastIndex = at;
      SPACE.test(text);
      at = SPACE.lastIndex;
    };
    const name = () => {
      NAME.lastIndex = at;
      const m = NAME.exec(text);
      if (!m) throw fail('Name fehlt');
      at = NAME.lastIndex;
      return m[0];
    };
    const add = (s) => {
      if (stack.length > 1) {
        if (!each || stack.length > 2) stack.at(-1).kids.push(s);
      } else if (s.trim()) throw fail('Text außerhalb');
    };
    const part = (from, to) => {
      if (to - from > max.text) throw fail('Text zu lang');
      return text.slice(from, to);
    };
    let tags = 0, seen = at;
    while (at < text.length) {
      if (++tags >= STEP.tags || at - seen >= STEP.chars) {
        yield;
        tags = 0;
        seen = at;
      }
      if (text[at] !== '<') {
        const end = text.indexOf('<', at), to = end < 0 ? text.length : end;
        add(decode(part(at, to)));
        at = to;
      } else if (text.startsWith('<!--', at)) at = past('-->', at + 4) + 3;
      else if (text.startsWith('<![CDATA[', at)) {
        const end = past(']]>', at + 9);
        add(part(at + 9, end));
        at = end + 3;
      } else if (text.startsWith('<?', at)) at = past('?>', at + 2) + 2;
      else if (text.startsWith('<!', at)) throw fail('DTD nicht erlaubt');
      else if (text.startsWith('</', at)) {
        at += 2;
        const node = stack.pop();
        if (!stack.length || name() !== node.full) throw fail('falsch geschlossen');
        delete node.full;
        skip();
        if (text[at++] !== '>') throw fail('falsch geschlossen');
        if (each && stack.length === 2 && each(node) === false) return top.kids[0];
      } else {
        at++;
        if (--left.n < 0) throw fail('zu viele Elemente');
        const full = name(), node = { name: local(full), attrs: new Map(), kids: [], full };
        for (;;) {
          const before = at;
          skip();
          const c = text[at];
          if (c === '>' || c === '/') break;
          if (c === undefined || before === at) throw fail('unvollständig');
          const key = name();
          skip();
          if (text[at] !== '=') throw fail('Attribut ohne Wert');
          at++;
          skip();
          const quote = text[at];
          if (quote !== '"' && quote !== "'") throw fail('Attribut ohne Anführungszeichen');
          const end = past(quote, at + 1);
          if (key !== 'xmlns' && !key.startsWith('xmlns:')) {
            if (node.attrs.size >= max.attrs) throw fail('zu viele Attribute');
            // Gleicher Name mit und ohne Präfix: Der ohne gilt
            if (!node.attrs.has(local(key)) || !key.includes(':')) node.attrs.set(local(key), decode(part(at + 1, end)));
          }
          at = end + 1;
        }
        if (stack.length === 1 && top.kids.length) throw fail('mehrere Wurzeln');
        if (!each || stack.length !== 2) stack.at(-1).kids.push(node);
        if (text[at] === '/') {
          if (text[at + 1] !== '>') throw fail('unvollständig');
          at += 2;
          delete node.full;
          if (each && stack.length === 2 && each(node) === false) return top.kids[0];
        } else {
          at++;
          if (stack.length > max.depth) throw fail('zu tief verschachtelt');
          stack.push(node);
        }
      }
    }
    if (stack.length !== 1 || !top.kids.length) throw fail('unvollständig');
    return top.kids[0];
  }

  function parse(text, limits) {
    const run = steps(text, limits);
    for (;;) {
      const r = run.next();
      if (r.done) return r.value;
    }
  }

  const children = (node, name) => (node ? node.kids.filter((k) => typeof k === 'object' && (!name || k.name === name)) : []);
  const child = (node, name) => (node ? node.kids.find((k) => typeof k === 'object' && k.name === name) || null : null);
  /** Text eines Knotens ohne den seiner Kinder */
  const textOf = (node) => (node ? node.kids.filter((k) => typeof k === 'string').join('') : '');

  const api = { parse, steps, children, child, textOf };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.XmlTree = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
