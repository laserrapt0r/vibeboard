/*
 * Aufbau eines Dokuments auf dem Board. Der Inhalt ist reiner Text; was eine Zeile ist, sagt ihr Anfang (wie in Markdown):
 *   # Überschrift, ## und ### · - Punkt · 1. Punkt · - [ ] und - [x] zum Abhaken · > Zitat · --- Trennlinie · ``` um Codeblöcke
 * Zwei Leerzeichen davor rücken einen Punkt ein. Fett, Kursiv, Unterstrichen, Durchgestrichen und Links stehen daneben als Bereiche (text-runs.js),
 * Code im Text steht zwischen `…`. So genügt fürs gemeinsame Schreiben das Zusammenführen von Text, und jede Zeile bleibt für sich gültig.
 * Rechnet nur, zeichnet nichts und kennt kein HTML. Gemeinsam für Browser (globalThis.DocFormat) und Server (require).
 */
(function (root) {
  'use strict';

  const TextRuns = typeof module !== 'undefined' && module.exports ? require('./text-runs.js') : root.TextRuns;
  const MAX_TEXT = 80000; // steht auch in Meldungen dazu
  const MAX_RUNS = 2000;
  const FORMATS = ['b', 'i', 'u', 'x', 'l'];
  const MAX_EXCERPT = 600, EXCERPT_LINES = 24;
  const MAX_OPEN = 50; // offene Formatzeichen je Zeile beim Einlesen: hält den Aufwand gerade

  /** Zeilen mit ihrer Bedeutung: { s, e, from (Anfang des Inhalts), kind, level, no, done }. Stellen zählen im ganzen Text. */
  function lines(text) {
    const out = [];
    let s = 0, code = false;
    for (const raw of String(text).split('\n')) {
      const e = s + raw.length, l = { s, e, from: s, kind: 'text', level: 0 };
      let m;
      if (/^```/.test(raw)) {
        code = !code;
        l.kind = 'fence';
      } else if (code) l.kind = 'code';
      else if ((m = /^(#{1,3}) +/.exec(raw))) Object.assign(l, { kind: 'heading', level: m[1].length });
      else if ((m = /^( {0,12})- \[([ xX])\](?: |$)/.exec(raw))) Object.assign(l, { kind: 'task', level: m[1].length >> 1, done: m[2] !== ' ', box: s + m[1].length + 3 });
      else if ((m = /^( {0,12})[-*•] /.exec(raw))) Object.assign(l, { kind: 'bullet', level: m[1].length >> 1 });
      else if ((m = /^( {0,12})(\d{1,4})[.)] /.exec(raw))) Object.assign(l, { kind: 'number', level: m[1].length >> 1, no: Number(m[2]) });
      else if ((m = /^> ?/.exec(raw))) l.kind = 'quote';
      else if (/^ {0,3}(?:-{3,}|\*{3,}) *$/.test(raw)) l.kind = 'rule';
      if (m) l.from = s + m[0].length;
      out.push(l);
      s = e + 1;
    }
    return out;
  }

  /** Überschriften zum Springen: [{ level, s, text }] */
  const outline = (text) => lines(text).filter((l) => l.kind === 'heading').map((l) => ({ level: l.level, s: l.s, text: text.slice(l.from, l.e).replace(/`/g, '').trim() })).filter((x) => x.text);

  /** Codestellen `…` einer Zeile: [{ s, e }] samt den Zeichen darum */
  function codeSpans(text, from, to) {
    const out = [], own = text.slice(from, to); // Nur in der Zeile suchen: Sonst liefe jede bis zum Ende des Textes
    for (let p = own.indexOf('`'); p >= 0; p = own.indexOf('`', p)) {
      const end = own.indexOf('`', p + 1);
      if (end < 0) break;
      if (end > p + 1) out.push({ s: from + p, e: from + end + 1 });
      p = end + 1;
    }
    return out;
  }

  /** Inhalt einer Zeile in Abschnitten gleichen Aussehens: [{ s, e, code, b, i, u, x, l }]. Bei code zählen s und e ohne die Zeichen darum. */
  function spans(text, runs, l) {
    if (l.kind === 'code' || l.kind === 'fence') return l.e > l.s ? [{ s: l.s, e: l.e }] : [];
    const out = [];
    let p = l.from;
    const plain = (to) => {
      if (to > p) out.push(...TextRuns.slices(runs, p, to));
    };
    for (const c of codeSpans(text, l.from, l.e)) {
      plain(c.s);
      out.push(...TextRuns.slices(runs, c.s + 1, c.e - 1).map((r) => ({ ...r, code: true })));
      p = c.e;
    }
    plain(l.e);
    return out;
  }

  /** Anfang des Textes für die Vorschau auf dem Board: ohne Formatzeichen, mit einfachen Zeichen für Listen */
  function excerpt(text) {
    const out = [];
    let size = 0;
    // Nur den Anfang zerlegen: Das geschieht bei jeder Speicherung
    for (const l of lines(String(text).slice(0, MAX_EXCERPT * 4))) {
      if (out.length >= EXCERPT_LINES || size >= MAX_EXCERPT) break;
      if (l.kind === 'fence' || l.kind === 'rule') continue;
      const own = text.slice(l.from, l.e).replace(/`([^`]+)`/g, '$1').trimEnd(), pad = '  '.repeat(l.level);
      if (!own.trim() && (l.kind !== 'text' || !out.length || !out.at(-1))) continue;
      const line = (l.kind === 'bullet' ? `${pad}• ` : l.kind === 'number' ? `${pad}${l.no}. ` : l.kind === 'task' ? `${pad}${l.done ? '☑' : '☐'} ` : '') + own;
      out.push(line);
      size += line.length + 1;
    }
    return out.join('\n').slice(0, MAX_EXCERPT).replace(/[\ud800-\udbff]$/, '').trimEnd();
  }

  /** Nur die Angaben, die es in Dokumenten gibt, in Normalform */
  const cleanRuns = (runs, length, max = MAX_RUNS) => TextRuns.clean(Array.isArray(runs) ? runs.map((r) => (r && typeof r === 'object' ? { ...r, c: undefined, h: undefined } : r)) : [], length, max);

  /* ---------------- Zeilen umformen: Schritte für text-ops.js ---------------- */

  const LISTS = new Set(['bullet', 'number', 'task']);
  const touched = (text, a, b) => lines(text).filter((l) => l.e >= a && l.s <= b && l.kind !== 'code' && l.kind !== 'fence' && l.kind !== 'rule');
  // Von hinten nach vorn: So gelten die Stellen des ungeänderten Textes
  const swap = (list) => list.reverse().flatMap(({ p, d, i }) => [...(d ? [{ p, d }] : []), ...(i ? [{ p, i }] : [])]);

  /** Zeilen von a bis b zu einer Art machen (h1, h2, h3, bullet, number, task, quote); sind es schon alle, wird daraus wieder Text */
  function setKind(text, a, b, want) {
    const all = touched(text, a, b), rows = all.length > 1 ? all.filter((l) => text.slice(l.from, l.e).trim()) : all;
    const nameOf = (l) => (l.kind === 'heading' ? `h${l.level}` : l.kind), off = rows.every((l) => nameOf(l) === want);
    let no = 0;
    return swap(rows.map((l) => {
      const pad = LISTS.has(want) && LISTS.has(l.kind) ? '  '.repeat(l.level) : '';
      const pre = off ? '' : { h1: '# ', h2: '## ', h3: '### ', bullet: `${pad}- `, number: `${pad}${++no}. `, task: `${pad}- [ ] `, quote: '> ' }[want];
      return { p: l.s, d: l.from - l.s, i: pre };
    }));
  }

  /** Listenpunkte ein- (1) oder ausrücken (-1) */
  const indent = (text, a, b, dir) => swap(touched(text, a, b).filter((l) => LISTS.has(l.kind) && (dir > 0 ? l.level < 6 : l.level > 0)).map((l) => (dir > 0 ? { p: l.s, i: '  ' } : { p: l.s, d: 2 })));

  /** Eingabetaste in Listen und Zitaten: führt sie fort, auf einem leeren Punkt endet die Liste. null: gewöhnlicher Umbruch */
  function enter(text, p) {
    const l = touched(text, p, p)[0];
    if (!l || p < l.from || !(LISTS.has(l.kind) || l.kind === 'quote')) return null;
    if (!text.slice(l.from, l.e).trim()) return [{ p: l.s, d: l.e - l.s }];
    const pad = '  '.repeat(l.level);
    return [{ p, i: `\n${{ bullet: `${pad}- `, number: `${pad}${l.no + 1}. `, task: `${pad}- [ ] `, quote: '> ' }[l.kind]}` }];
  }

  /* ---------------- Markdown ---------------- */

  const MARKS = { b: ['**', '**'], i: ['*', '*'], x: ['~~', '~~'], u: ['<u>', '</u>'] };
  const ORDER = ['l', 'b', 'i', 'x', 'u'];
  // Text, den das Einlesen für den Anfang eines Punktes hielte: „+ x“, ein einzelnes „-“ oder „25.“
  const noPoint = (s) => s.replace(/^( *)([-+])(?= |$)/, '$1\\$2').replace(/^( *\d{1,4})([.)])$/, '$1\\$2');
  const escape = (s) => s.replace(/[\\`*_[\]<~]/g, '\\$&');
  const linkTo = (l) => l.replace(/[()\\]/g, (c) => ({ '(': '%28', ')': '%29', '\\': '%5C' })[c]);

  function inlineOut(text, runs, l) {
    let out = '', gap = ''; // gap: Leerraum an Übergängen steht außerhalb der Formatzeichen, sonst gelten sie nicht
    const open = [];
    const close = () => {
      const { k, v } = open.pop();
      out += k === 'l' ? `](${linkTo(v)})` : MARKS[k][1];
    };
    for (const r of spans(text, runs, l)) {
      const part = text.slice(r.s, r.e);
      while (open.some(({ k, v }) => r[k] !== v)) close();
      if (!r.code && !part.trim()) {
        gap += part;
        continue;
      }
      // Ohne regulären Ausdruck: Lange Folgen von Leerzeichen kosteten sonst quadratisch viel Zeit
      const body = r.code ? `\`${part}\`` : part.trim();
      out += r.code ? gap : gap + part.slice(0, part.length - part.trimStart().length);
      gap = r.code ? '' : part.slice(part.trimEnd().length);
      for (const k of ORDER) {
        if (!r[k] || open.some((o) => o.k === k)) continue;
        open.push({ k, v: r[k] });
        out += k === 'l' ? '[' : MARKS[k][0];
      }
      out += r.code ? body : escape(body);
    }
    while (open.length) close();
    return out + gap;
  }

  /** Dokument als Markdown */
  function toMarkdown(text, runs) {
    const list = lines(text);
    return list.map((l, i) => {
      if (l.kind === 'code' || l.kind === 'fence' || l.kind === 'rule') return text.slice(l.s, l.e);
      // Hinter dem Zeichen eines leeren Punktes bleibt das Leerzeichen stehen, sonst wäre er beim Einlesen Text
      const inner = inlineOut(text, runs, l).trimEnd(), own = l.kind === 'text' ? noPoint(inner) : inner, line = text.slice(l.s, l.from).replace(/^( *)[*•] /, '$1- ') + own, next = list[i + 1];
      // Jede Zeile ist ein Absatz für sich: Ohne die beiden Leerzeichen zöge Markdown sie zusammen
      const joins = l.kind !== 'heading' && own && next && (next.kind === 'text' || (next.kind === 'quote' && l.kind === 'quote')) && text.slice(next.from, next.e).trim();
      return joins ? `${line}  ` : line;
    }).join('\n');
  }

  // Eine Zeile Markdown: { text, runs }. Zeichen ohne Gegenstück bleiben stehen, wie sie sind.
  function inlineIn(s) {
    const parts = [], stack = [];
    const word = (c) => c !== undefined && /[\p{L}\p{N}]/u.test(c);
    const text = (v) => parts.push({ v });
    const top = () => stack.at(-1);
    let p = 0;
    const mark = (k, raw) => {
      const before = s[p - 1], after = s[p + raw.length], inner = raw.startsWith('_');
      let at = -1;
      for (let i = stack.length - 1; i >= 0; i--) if (stack[i].k === k && stack[i].raw === raw) {
        at = i;
        break;
      }
      const part = { v: raw, k };
      if (at >= 0 && before !== undefined && !/\s/.test(before) && !(inner && word(after)) && stack[at].part !== parts.at(-1)) {
        part.start = stack[at].part;
        stack.length = at;
        part.start.used = part.used = true;
      } else if (after !== undefined && !/\s/.test(after) && !(inner && word(before)) && stack.length < MAX_OPEN) stack.push({ k, raw, part });
      parts.push(part);
      p += raw.length;
    };
    while (p < s.length) {
      const c = s[p], two = s.slice(p, p + 2);
      if (c === '\\' && /[!-/:-@[-`{-~]/.test(s[p + 1] || '')) {
        text(s[p + 1]);
        p += 2;
      } else if (c === '`') {
        const end = s.indexOf('`', p + 1);
        text(end > p + 1 ? s.slice(p, end + 1) : c);
        p = end > p + 1 ? end + 1 : p + 1;
      } else if (c === '*' || c === '_') {
        const single = two !== c + c || (top()?.k === 'i' && top().raw === c && s[p + 2] === c);
        mark(single ? 'i' : 'b', single ? c : two);
      } else if (two === '~~') mark('x', two);
      else if (c === '<' && s.startsWith('<u>', p) && stack.length < MAX_OPEN) {
        const part = { v: '<u>', k: 'u' };
        stack.push({ k: 'u', raw: 'u', part });
        parts.push(part);
        p += 3;
      } else if (c === '<' && s.startsWith('</u>', p)) {
        let at = stack.length - 1;
        while (at >= 0 && stack[at].k !== 'u') at--;
        const part = { v: '</u>', k: 'u' };
        if (at >= 0) {
          part.start = stack[at].part;
          part.start.used = part.used = true;
          stack.length = at;
        }
        parts.push(part);
        p += 4;
      } else if (c === '<') {
        const m = /^<((?:https?:\/\/|mailto:)[^\s<>"]{1,2000})>/i.exec(s.slice(p, p + 2100)), br = /^<br ?\/?>/i.exec(s.slice(p, p + 6));
        if (m) parts.push({ v: m[1], l: m[1] });
        else text(br ? ' ' : c);
        p += (m || br || [c])[0].length;
      } else if (c === '[' || two === '![') {
        if (stack.length < MAX_OPEN) {
          const part = { v: c === '[' ? '[' : '![', k: 'l' };
          stack.push({ k: 'l', raw: '[', part });
          parts.push(part);
        } else text(c === '[' ? '[' : '![');
        p += c === '[' ? 1 : 2;
      } else if (c === ']') {
        let at = stack.length - 1;
        while (at >= 0 && stack[at].k !== 'l') at--;
        const m = at >= 0 && s[p + 1] === '(' ? /^\]\(\s?([^\s()<>"]{1,2000})(?:\s"[^"]{0,500}")?\)/.exec(s.slice(p, p + 2600)) : null;
        if (m && TextRuns.validValue('l', m[1])) {
          const part = { v: m[0], k: 'l', start: stack[at].part, value: m[1], used: true };
          part.start.used = true;
          stack.length = at;
          parts.push(part);
          p += m[0].length;
        } else {
          if (at >= 0) stack.splice(at, 1);
          text(c);
          p++;
        }
      } else {
        const m = /^[^\\`*_~<[\]!]+/.exec(s.slice(p, p + 400));
        text(m ? m[0] : c);
        p += m ? m[0].length : 1;
      }
    }
    let out = '';
    const on = [];
    for (const part of parts) {
      if (part.used) {
        if (!part.start) part.at = out.length;
        else if (out.length > part.start.at) on.push({ s: part.start.at, e: out.length, k: part.k, v: part.value ?? true });
        continue;
      }
      if (part.l) on.push({ s: out.length, e: out.length + part.v.length, k: 'l', v: part.l });
      out += part.v;
    }
    return { text: out, on };
  }

  /** Markdown lesen: { text, runs }. Was es hier nicht gibt (Tabellen, HTML), bleibt als Text stehen; Zeilen eines Absatzes werden verbunden. */
  function fromMarkdown(md) {
    const src = String(md).replace(/\r\n?/g, '\n').replace(/\t/g, '  ').replace(/[\u0000-\u0008\u000b-\u001f\u007f]/g, '').split('\n');
    const rows = []; // { pre, own, raw }
    let code = false, joins = false;
    for (const line of src) {
      if (/^ {0,3}(```|~~~)/.test(line)) {
        rows.push({ raw: line.trim().replace(/^~~~/, '```') });
        code = !code;
        joins = false;
        continue;
      }
      if (code) {
        rows.push({ raw: line });
        continue;
      }
      if (!line.trim()) {
        if (rows.length && rows.at(-1).raw !== '') rows.push({ raw: '' });
        joins = false;
        continue;
      }
      let m, pre = '', own = line, plain = false;
      const starts = ([mark]) => /[ \]]$/.test(mark) || !(joins && rows.at(-1).pre === ''); // Ein bloßes Zeichen mitten im Absatz ist Text
      if ((m = /^ {0,3}(#{1,6}) +(.*)$/.exec(line))) [pre, own] = [`${m[1].slice(0, 3)} `, m[2].trimEnd().replace(/ #+$/, '')];
      else if (/^ {0,3}(?:-{3,}|\*{3,}|_{3,}) *$/.test(line)) {
        rows.push({ raw: '---' });
        joins = false;
        continue;
      } else if ((m = /^( *)(?:[-*+•] +|[-*+]$)(?:\[([ xX])\](?: +|$))?/.exec(line)) && starts(m)) [pre, own] = [`${m[1].slice(0, 12)}- ${m[2] ? `[${m[2].toLowerCase()}] ` : ''}`, line.slice(m[0].length)];
      else if ((m = /^( *)(\d{1,4})[.)](?: +|$)/.exec(line)) && starts(m)) [pre, own] = [`${m[1].slice(0, 12)}${m[2]}. `, line.slice(m[0].length)];
      else if ((m = /^ {0,3}> ?/.exec(line))) [pre, own] = ['> ', line.slice(m[0].length)];
      else {
        plain = !/^\s*\|/.test(line); // Zeilen einer Tabelle bleiben für sich
        own = line.trimStart();
      }
      const hard = own.endsWith('  ') || own.endsWith('\\');
      own = own.trimEnd().replace(/([^\\])\\$/, '$1');
      const last = rows.at(-1);
      if (joins && last && (plain || (pre === '> ' && last.pre === '> '))) last.own += ` ${own}`;
      else rows.push({ pre, own });
      joins = !hard && own !== '' && !/^#/.test(pre) && (plain || pre !== '');
    }
    while (rows.length && rows.at(-1).raw === '') rows.pop();
    const out = [], fmt = [];
    let at = 0;
    for (const r of rows) {
      let line = r.raw;
      if (line === undefined) {
        const { text, on } = inlineIn(r.own);
        line = r.pre + text;
        for (const o of on) fmt.push({ p: at + r.pre.length + o.s, n: o.e - o.s, k: o.k, v: o.v });
      }
      out.push(line);
      at += line.length + 1;
    }
    return { text: out.join('\n'), runs: overlay(fmt) };
  }

  // Sich überlagernde Angaben zu Bereichen zusammenführen, in einem Durchgang von links nach rechts
  function overlay(fmt) {
    const cuts = [];
    for (const f of fmt) cuts.push([f.p, 1, f], [f.p + f.n, 0, f]);
    cuts.sort((a, b) => a[0] - b[0] || a[1] - b[1]);
    const on = { b: 0, i: 0, u: 0, x: 0 }, links = [], out = [];
    let p = 0;
    for (const [pos, start, f] of cuts) {
      if (pos > p) {
        const r = { s: p, e: pos };
        for (const k of ['b', 'i', 'u', 'x']) if (on[k]) r[k] = true;
        if (links.length) r.l = links.at(-1);
        if (Object.keys(r).length > 2) out.push(r);
      }
      p = pos;
      if (f.k !== 'l') on[f.k] += start ? 1 : -1;
      else if (start) links.push(f.v);
      else links.splice(links.lastIndexOf(f.v), 1);
    }
    return TextRuns.clean(out, Infinity, Infinity);
  }

  const api = { lines, outline, spans, excerpt, cleanRuns, setKind, indent, enter, toMarkdown, fromMarkdown, MAX_TEXT, MAX_RUNS, FORMATS };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.DocFormat = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
