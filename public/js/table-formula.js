/*
 * Formeln in Tabellen. Die Zelle speichert den Text („=SUMME(B2:B5)“), gerechnet wird nur beim Anzeigen: So brauchen Server,
 * Export und Abgleich kein eigenes Ergebnis zu kennen. Eigener kleiner Parser, kein eval: Inhalte stammen von anderen Personen.
 * Text, der mit „=“ beginnt, aber keine gültige Formel ist, bleibt Text. Bestehende Tabellen ändern sich dadurch nicht.
 * Im Browser als klassisches Skript geladen (globalThis.TableFormula), auf dem Server per require() (Bezüge bei Strukturänderungen).
 */
(function (root) {
  'use strict';

  const ERR = { div: '#DIV/0!', value: '#VALUE!', name: '#NAME?', ref: '#REF!', cycle: '#CYCLE!', num: '#NUM!' };
  class Failure {
    constructor(code) {
      this.code = code;
    }
  }
  const MAX_NESTING = 40;
  const MAX_CHAIN = 1500;
  const MAX_STEPS = 2000000; // Zellen je Berechnung: Eine Tabelle voller gegenseitiger Bezüge darf das Board nicht einfrieren
  const SPENT = new Error('Schritte verbraucht'); // beendet die ganze Berechnung, damit keine Funktion darüber hinweg weiterzählt
  const CACHE_MAX = 20000, CACHE_CHARS = 4e6;

  const FUNCTIONS = {
    sum: ['SUMME', 'SUM', 'SUMA', 'SOMME'],
    average: ['MITTELWERT', 'AVERAGE', 'AVG', 'PROMEDIO', 'MOYENNE'],
    min: ['MIN'],
    max: ['MAX'],
    count: ['ANZAHL', 'COUNT', 'CONTAR', 'NB'],
    counta: ['ANZAHL2', 'COUNTA', 'CONTARA', 'NBVAL'],
    round: ['RUNDEN', 'ROUND', 'REDONDEAR', 'ARRONDI'],
    abs: ['ABS'],
    if: ['WENN', 'IF', 'SI'],
  };
  const LOCAL_FUNCTION = /(?<![A-Za-z0-9_.])(SUMME|MITTELWERT|ANZAHL2?|RUNDEN|WENN|SUMA|PROMEDIO|CONTARA?|REDONDEAR|SI|SOMME|MOYENNE|NB|NBVAL|ARRONDI)\s*\(/i;
  const ALIASES = new Map(Object.entries(FUNCTIONS).flatMap(([fn, names]) => names.map((n) => [n, fn])));

  const isFormula = (s) => typeof s === 'string' && s.length > 1 && s[0] === '=';

  function colName(c) {
    let out = '';
    for (let n = c + 1; n > 0; n = Math.floor((n - 1) / 26)) out = String.fromCharCode(65 + ((n - 1) % 26)) + out;
    return out;
  }
  const refName = (r, c) => colName(c) + (r + 1);

  function parseRef(text) {
    const m = /^(\$?)([A-Za-z]{1,2})(\$?)(\d{1,3})$/.exec(text);
    if (!m) return null;
    let c = 0;
    for (const ch of m[2].toUpperCase()) c = c * 26 + ch.charCodeAt(0) - 64;
    return { r: Number(m[4]) - 1, c: c - 1, absCol: m[1], absRow: m[3] };
  }

  /* ---------------- Zerlegen ---------------- */

  const TOKEN = new RegExp([
    '(\\s+)',
    '("(?:[^"]|"")*")',
    '(\\d+(?:\\.\\d+)?(?:[eE][+-]?\\d+)?|\\.\\d+)',
    '(#REF!)',
    '(\\$?[A-Za-z]{1,2}\\$?\\d{1,3})(?![A-Za-z0-9_.(])',
    '([A-Za-zÄÖÜäöüß_][A-Za-z0-9ÄÖÜäöüß_.]*)',
    '(<=|>=|<>|[-+*/^%()<>=:;,])',
  ].join('|'), 'y');

  function tokenize(src) {
    // Dezimalkomma: Mit „;“ als Trennzeichen oder Funktionen in Deutsch, Spanisch oder Französisch ist jedes Komma zwischen
    // Ziffern eines; sonst nur außerhalb von Klammern. Die Regel hängt bewusst an der Formel, nicht an der Sprache der
    // Oberfläche: Alle müssen dasselbe Ergebnis sehen.
    const code = src.replace(/"(?:[^"]|"")*"/g, '');
    const semi = code.includes(';') || LOCAL_FUNCTION.test(code);
    const out = [];
    let depth = 0;
    TOKEN.lastIndex = 0;
    while (TOKEN.lastIndex < src.length) {
      const m = TOKEN.exec(src);
      if (!m) return null;
      if (m[1]) continue;
      if (m[2]) out.push({ t: 'str', v: m[2].slice(1, -1).replace(/""/g, '"') });
      else if (m[3]) {
        let text = m[3];
        const more = (semi || depth === 0) && /^,(\d+)/.exec(src.slice(TOKEN.lastIndex));
        if (more && !/[.eE]/.test(text)) {
          text += '.' + more[1];
          TOKEN.lastIndex += more[0].length;
        }
        out.push({ t: 'num', v: Number(text) });
      } else if (m[4]) out.push({ t: 'err' });
      else if (m[5]) out.push({ t: 'ref', v: parseRef(m[5]) });
      else if (m[6]) out.push({ t: 'name', v: m[6].toUpperCase() });
      else {
        if (m[7] === '(') depth++;
        if (m[7] === ')') depth--;
        out.push({ t: 'op', v: m[7] });
      }
    }
    return out;
  }

  /* ---------------- Syntaxbaum ---------------- */

  function parseTokens(tokens) {
    let i = 0, depth = 0;
    const peek = (v) => tokens[i] && tokens[i].t === 'op' && tokens[i].v === v;
    const eat = (v) => (peek(v) ? (i++, true) : false);
    const nested = (fn) => {
      if (++depth > MAX_NESTING) throw new SyntaxError('tief');
      const r = fn();
      depth--;
      return r;
    };
    const binary = (next, ops) => () => {
      let left = next();
      for (;;) {
        const op = ops.find(peek);
        if (!op) return left;
        i++;
        left = { k: 'bin', op, a: left, b: next() };
      }
    };
    const primary = () => {
      const tk = tokens[i];
      if (!tk) throw new SyntaxError('Ende');
      i++;
      if (tk.t === 'num' || tk.t === 'str') return { k: 'val', v: tk.v };
      if (tk.t === 'err') return { k: 'fail', code: ERR.ref };
      if (tk.t === 'ref') {
        if (eat(':')) {
          const to = tokens[i++];
          if (!to || to.t !== 'ref') throw new SyntaxError('Bereich');
          return { k: 'range', a: tk.v, b: to.v };
        }
        return { k: 'ref', v: tk.v };
      }
      if (tk.t === 'name') {
        if (!eat('(')) throw new SyntaxError('Name');
        const args = [];
        if (!eat(')')) {
          do args.push(nested(compare));
          while (eat(';') || eat(','));
          if (!eat(')')) throw new SyntaxError('Klammer');
        }
        return { k: 'call', name: tk.v, args };
      }
      if (tk.t === 'op' && tk.v === '(') {
        const inner = nested(compare);
        if (!eat(')')) throw new SyntaxError('Klammer');
        return inner;
      }
      throw new SyntaxError('Zeichen');
    };
    const postfix = () => {
      let v = primary();
      while (eat('%')) v = { k: 'pct', a: v };
      return v;
    };
    const unary = () => {
      if (eat('-')) return nested(() => ({ k: 'neg', a: unary() }));
      if (eat('+')) return nested(unary);
      return postfix();
    };
    const power = () => {
      const left = unary();
      return eat('^') ? { k: 'bin', op: '^', a: left, b: nested(power) } : left;
    };
    const product = binary(power, ['*', '/']);
    const sum = binary(product, ['+', '-']);
    const compare = binary(sum, ['<=', '>=', '<>', '=', '<', '>']);
    const tree = compare();
    if (i !== tokens.length) throw new SyntaxError('Rest');
    return tree;
  }

  const cache = new Map();
  let cacheChars = 0;
  function parse(text) {
    if (cache.has(text)) return cache.get(text);
    let tree = null;
    try {
      const tokens = tokenize(text.slice(1));
      if (tokens && tokens.length) tree = parseTokens(tokens);
    } catch (e) {
      if (!(e instanceof SyntaxError)) throw e;
    }
    if (cache.size >= CACHE_MAX || cacheChars > CACHE_CHARS) {
      cache.clear();
      cacheChars = 0;
    }
    cache.set(text, tree);
    cacheChars += text.length;
    return tree;
  }

  /* ---------------- Zahlen aus Zellen ---------------- */

  // Gleiche Regeln wie für Diagramme aus Tabellen (cellNumber in render.js)
  function cellNumber(v) {
    if (typeof v === 'number') return Number.isFinite(v) ? v : null;
    // Nur Zahlen mit Währung oder Prozent: „1e3“ oder „1,5k“ sind Text, Klammern stehen für negativ
    let raw = String(v ?? '').trim().replace(/[%€$£¥\s\u00a0]|\b(EUR|USD|CHF|GBP)\b/gi, '');
    const negative = /^\(.*\)$/.test(raw);
    if (negative) raw = raw.slice(1, -1);
    if (!/^-?[\d.,]+$/.test(raw) || !/\d/.test(raw)) return null;
    let s = raw;
    const dots = (s.match(/\./g) || []).length, commas = (s.match(/,/g) || []).length;
    if (dots && commas) s = s.lastIndexOf(',') > s.lastIndexOf('.') ? s.replace(/\./g, '').replace(',', '.') : s.replace(/,/g, '');
    else if (dots + commas > 1) s = s.replace(/[.,]/g, ''); // nur Tausendertrenner: 1.234.567
    else if (dots + commas === 1) {
      // Genau drei Stellen dahinter sind in Tabellen ein Tausendertrenner: 2.000, 1,234 – aber 0.125 nicht
      s = /^-?[1-9]\d{0,2}[.,]\d{3}$/.test(s) ? s.replace(/[.,]/, '') : s.replace(',', '.');
    }
    const n = Number(s);
    return Number.isFinite(n) ? (negative ? -n : n) : null;
  }

  /* ---------------- Rechnen ---------------- */

  const failed = (v) => v instanceof Failure;

  // Zahl zum Rechnen. Strenger als bei Diagrammen: Ein Datum oder „1.2.3“ ist hier keine Tausenderzahl, und „19 %“ sind 0,19.
  function numberOf(v) {
    if (typeof v === 'number') return v;
    const text = String(v ?? '').trim();
    if (/[.,]$/.test(text)) return null;
    if (/\d[.,]\d+[.,]/.test(text) && !/^\D*\d{1,3}([.,]\d{3})+([.,]\d+)?\D*$/.test(text)) return null;
    const n = cellNumber(text);
    return n !== null && text.includes('%') ? n / 100 : n;
  }

  function asNumber(v) {
    if (failed(v)) return v;
    if (v === null || v === '') return 0;
    if (typeof v === 'number') return v;
    const n = numberOf(v);
    return n === null ? new Failure(ERR.value) : n;
  }

  // Reste der Gleitkommazahlen: Eine Summe ist nicht genauer als die 15 Stellen ihres größten Teils, 0,3-0,1-0,2 ist 0.
  function tidy(sum, ...parts) {
    const most = Math.max(...parts.map(Math.abs));
    const digits = 14 - Math.floor(Math.log10(most || 1));
    return Number.isFinite(sum) && digits >= 0 && digits <= 100 ? Number(sum.toFixed(digits)) + 0 : sum;
  }
  function total(list) {
    // rest sammelt, was beim Addieren hinten wegfällt: Bei Tausenden Zellen reichte es sonst bis in die sichtbaren Stellen
    let sum = 0, rest = 0, most = 0;
    for (const n of list) {
      const next = sum + n;
      rest += Math.abs(sum) >= Math.abs(n) ? sum - next + n : n - next + sum;
      sum = next;
      most = Math.max(most, Math.abs(n), Math.abs(sum));
    }
    return tidy(Number.isFinite(rest) ? sum + rest : sum, most);
  }

  // Zahl als Zelltext, der sich wieder als dieselbe Zahl liest: Genau drei Stellen nach dem Komma gälten als Tausender, „1,085“ wird „1,0850“
  const exact = (text) => String(text).replace(/^(-?[1-9]\d{0,2}[.,]\d{3})(?=$|\s?[%€$£]$)/, '$10');

  function compute(table) {
    const cells = Array.isArray(table && table.cells) ? table.cells : [];
    const memo = new Map(), numeric = new Map();
    let chain = 0, steps = 0;
    const spend = (n) => {
      if ((steps += n) > MAX_STEPS) throw SPENT;
    };

    // Spalten für Prozent und Fortschritt (table-fields.js): Dort ist „45“ dasselbe wie „45 %“
    const share = (r, c) => {
      const def = r === 0 && table.header !== false ? null : Array.isArray(table.colDefs) && table.colDefs[c];
      return !!def && (def.t === 'percent' || def.t === 'progress');
    };
    const plainValue = (r, c, text) => {
      if (text === '') return null;
      const n = share(r, c) && !text.includes('%') ? numberOf(text) : null;
      return n === null ? text : Number((n / 100).toPrecision(15));
    };

    const raw = (r, c) => {
      const v = cells[r] && cells[r][c];
      return v === undefined || v === null ? '' : String(v);
    };

    // Verdeckte Zellen verbundener Bereiche (table-ops.js, erst beim Rechnen geladen: Es braucht selbst diese Datei) → erste Zelle
    const Ops = typeof module !== 'undefined' && module.exports ? require('./table-ops.js') : root.TableOps;
    const { rows, cols } = Ops ? Ops.size(table) : { rows: Math.max(1, Math.min(200, (table && table.rows) | 0)), cols: Math.max(1, Math.min(50, (table && table.cols) | 0)) };
    const covered = new Map();
    for (const [r0, c0, r1, c1] of Ops ? Ops.merges(table) : []) {
      for (let r = r0; r <= r1; r++) for (let c = c0; c <= c1; c++) if (r !== r0 || c !== c0) covered.set(r * 1000 + c, [r0, c0]);
    }
    // Ein einzelner Bezug in den Bereich meint dessen sichtbaren Inhalt
    const shown = (a) => value(...(covered.get(a.r * 1000 + a.c) || [a.r, a.c]));

    function value(r, c) {
      const key = r * 1000 + c;
      spend(1);
      if (memo.has(key)) {
        const m = memo.get(key);
        return m === VISITING ? new Failure(ERR.cycle) : m;
      }
      const text = raw(r, c);
      const tree = isFormula(text) ? parse(text) : null;
      if (!tree) {
        const plain = plainValue(r, c, text);
        memo.set(key, plain);
        return plain;
      }
      if (chain >= MAX_CHAIN) {
        const stop = new Failure(ERR.num);
        memo.set(key, stop);
        return stop;
      }
      chain++;
      memo.set(key, VISITING);
      const v = evaluate(tree);
      chain--;
      memo.set(key, v);
      return v;
    }

    const inside = (a) => a.r >= 0 && a.c >= 0 && a.r < rows && a.c < cols;

    function single(v) {
      if (v === undefined) return new Failure(ERR.value);
      return v;
    }

    // Einzelwerte für Funktionen: Bereiche liefern alles außer Leerem und Text wird dort übergangen, wie in Tabellenkalkulationen
    function* collect(args) {
      for (const a of args) {
        if (a.k === 'range') {
          const r0 = Math.min(a.a.r, a.b.r), r1 = Math.min(rows - 1, Math.max(a.a.r, a.b.r));
          const c0 = Math.min(a.a.c, a.b.c), c1 = Math.min(cols - 1, Math.max(a.a.c, a.b.c));
          if (r0 < 0 || c0 < 0 || r0 >= rows || c0 >= cols) yield { v: new Failure(ERR.ref), direct: true };
          else for (let r = r0; r <= r1; r++) for (let c = c0; c <= c1; c++) {
            if (covered.has(r * 1000 + c)) spend(1);
            else yield { v: value(r, c), direct: false, key: r * 1000 + c };
          }
        } else if (a.k === 'ref') {
          yield { v: inside(a.v) ? shown(a.v) : new Failure(ERR.ref), direct: false };
        } else yield { v: evaluate(a), direct: true };
      }
    }

    // Zahl einer Zelle in einem Bereich: einmal lesen, auch wenn viele Formeln sie brauchen
    function numberAt(v, key) {
      if (typeof v !== 'string' || key === undefined) return readNumber(v);
      if (!numeric.has(key)) numeric.set(key, readNumber(v));
      return numeric.get(key);
    }
    // Lange Texte zählen mehr als einen Schritt
    function readNumber(v) {
      if (typeof v === 'string') spend(v.length >> 6);
      return numberOf(v);
    }

    function toNum(v) {
      if (typeof v === 'string') spend(v.length >> 6);
      return asNumber(v);
    }

    function numbers(args) {
      const out = [];
      for (const { v, direct, key } of collect(args)) {
        if (failed(v)) return v;
        if (v === null) continue;
        const n = numberAt(v, key);
        if (n !== null) out.push(n);
        else if (direct) return new Failure(ERR.value);
      }
      return out;
    }

    function call(name, args) {
      const fn = ALIASES.get(name);
      if (!fn) return new Failure(ERR.name);
      if (fn === 'if') {
        if (args.length < 2 || args.length > 3) return new Failure(ERR.value);
        const test = toNum(evaluate(args[0]));
        if (failed(test)) return test;
        if (test !== 0) return single(evaluate(args[1]));
        return args[2] ? single(evaluate(args[2])) : 0;
      }
      if (fn === 'counta' || fn === 'count') {
        let n = 0;
        // Wie in Tabellenkalkulationen: Eine Zelle mit Fehler stört das Zählen nicht
        for (const { v, key } of collect(args)) if (v !== null && (fn === 'counta' || (!failed(v) && numberAt(v, key) !== null))) n++;
        return n;
      }
      if (fn === 'round') {
        if (!args.length || args.length > 2) return new Failure(ERR.value);
        const x = toNum(evaluate(args[0])), d = args[1] ? toNum(evaluate(args[1])) : 0;
        if (failed(x)) return x;
        if (failed(d)) return d;
        const f = 10 ** Math.trunc(d);
        return Math.sign(x) * (Math.round(Number((Math.abs(x) * f).toPrecision(15))) / f);
      }
      if (fn === 'abs') {
        if (args.length !== 1) return new Failure(ERR.value);
        const x = toNum(evaluate(args[0]));
        return failed(x) ? x : Math.abs(x);
      }
      const list = numbers(args);
      if (failed(list)) return list;
      if (fn === 'sum') return total(list);
      if (fn === 'average') return list.length ? total(list) / list.length : new Failure(ERR.div);
      if (fn === 'min') return list.length ? list.reduce((a, b) => Math.min(a, b)) : 0;
      return list.length ? list.reduce((a, b) => Math.max(a, b)) : 0;
    }

    // Verglichen wird, was zu sehen ist: ohne den Rest hinter der 15. Stelle. Lange ganze Zahlen (Kennungen) haben keinen.
    function comparable(v) {
      if (v === null) return null;
      const n = readNumber(v);
      return n === null ? String(v).toLowerCase() : Number.isSafeInteger(n) ? n : Number(n.toPrecision(15));
    }

    function binaryOp(op, a, b) {
      if (failed(a)) return a;
      if (failed(b)) return b;
      if (['=', '<>', '<', '>', '<=', '>='].includes(op)) {
        // Leere Zellen gleichen je nach Gegenseite der Null oder dem leeren Text: =WENN(B1="";…)
        // Zellinhalte sind immer Text, darum entscheidet die gedeutete Gegenseite.
        let x = comparable(a), y = comparable(b);
        const blank = (other) => (typeof other === 'string' ? '' : 0);
        if (x === null) x = blank(y);
        if (y === null) y = blank(x);
        const same = typeof x === typeof y;
        const lt = same ? x < y : typeof x === 'number';
        const eq = same && x === y;
        return ({ '=': eq, '<>': !eq, '<': lt, '>': !lt && !eq, '<=': lt || eq, '>=': !lt })[op] ? 1 : 0;
      }
      const x = toNum(a), y = toNum(b);
      if (failed(x)) return x;
      if (failed(y)) return y;
      switch (op) {
        case '+': return tidy(x + y, x, y);
        case '-': return tidy(x - y, x, y);
        case '*': return x * y;
        case '/': return y === 0 ? new Failure(ERR.div) : x / y;
        default: return x ** y;
      }
    }

    function evaluate(n) {
      switch (n.k) {
        case 'val': return n.v;
        case 'fail': return new Failure(n.code);
        case 'ref': return inside(n.v) ? shown(n.v) : new Failure(ERR.ref);
        case 'range': return new Failure(ERR.value);
        case 'neg': {
          const x = toNum(evaluate(n.a));
          return failed(x) ? x : -x;
        }
        case 'pct': {
          const x = toNum(evaluate(n.a));
          return failed(x) ? x : x / 100;
        }
        case 'bin': return binaryOp(n.op, evaluate(n.a), evaluate(n.b));
        case 'call': return call(n.name, n.args);
        default: return new Failure(ERR.value);
      }
    }

    const finished = (v) => {
      if (typeof v !== 'number') return v;
      return Number.isFinite(v) ? Number(v.toPrecision(15)) : new Failure(ERR.num);
    };

    // Sehr tiefe Formeln können den Aufrufstapel sprengen, sehr viele die erlaubten Schritte verbrauchen: Dann zeigt die Tabelle in den übrigen
    // Formeln einen Fehler, statt nicht gezeichnet zu werden. Fertige Ergebnisse und Zellen ohne Formel bleiben.
    let blown = false;
    const safe = (r, c) => {
      if (blown) {
        const known = memo.get(r * 1000 + c), text = raw(r, c);
        if (known !== undefined && known !== VISITING) return finished(known);
        return isFormula(text) && parse(text) ? new Failure(ERR.num) : plainValue(r, c, text);
      }
      try {
        return finished(value(r, c));
      } catch (e) {
        if (!(e instanceof RangeError) && e !== SPENT) throw e;
        blown = true;
        return new Failure(ERR.num);
      }
    };

    return {
      // Wert zum Weiterrechnen: Zahl, Text, null (leer) oder { error }
      value(r, c) {
        const v = safe(r, c);
        return failed(v) ? { error: v.code } : v;
      },
      // Text zum Anzeigen
      text(r, c, locale) {
        const text = raw(r, c);
        if (!isFormula(text) || !parse(text)) return text;
        const v = safe(r, c);
        if (failed(v)) return v.code;
        if (v === null) return '';
        return typeof v === 'number' ? (Math.abs(v) < 5e-11 ? 0 : v).toLocaleString(locale, { maximumFractionDigits: 10, useGrouping: false }) : String(v);
      },
    };
  }
  const VISITING = Symbol('visiting');

  /* ---------------- Bezüge bei Strukturänderungen ---------------- */

  // Zeile oder Spalte wandert mit; null = gelöscht
  function shift(i, at, count, insert) {
    if (insert) return i >= at ? i + count : i;
    if (i < at) return i;
    return i >= at + count ? i - count : null;
  }

  function shiftRange(a, b, at, count, insert) {
    const lo = Math.min(a, b), hi = Math.max(a, b);
    if (insert) return [shift(a, at, count, true), shift(b, at, count, true)];
    if (lo >= at && hi < at + count) return null;
    const nl = lo >= at && lo < at + count ? at : shift(lo, at, count, false);
    const nh = hi >= at && hi < at + count ? at - 1 : shift(hi, at, count, false);
    return a <= b ? [nl, nh] : [nh, nl];
  }

  // Über den darstellbaren Bereich hinaus gibt es keinen gültigen Bezug mehr
  const refText = (ref, r, c) => (r > 998 || c > 701 ? '#REF!' : `${ref.absCol}${colName(c)}${ref.absRow}${r + 1}`);

  // Ragt eine Ecke hinaus, gilt der ganze Bereich nicht mehr: „#REF!:B2“ wäre keine Formel
  const rangeText = (a, b) => ([a, b].includes('#REF!') ? '#REF!' : `${a}:${b}`);

  // Zeilen a bis b eines Bereichs nach einer Umordnung; null: Sie liegen danach nicht mehr beisammen. order: siehe table-ops.js
  function orderRange(a, b, at, order) {
    const lo = Math.min(a, b), hi = Math.max(a, b), end = at + order.length;
    if (hi < at || lo >= end || (lo <= at && hi >= end - 1)) return [a, b];
    let min = Infinity, max = -1;
    for (let r = lo; r <= hi; r++) {
      const to = r >= at && r < end ? at + order[r - at] : r;
      min = Math.min(min, to);
      max = Math.max(max, to);
      if (max - min > hi - lo) return null;
    }
    return a <= b ? [min, max] : [max, min];
  }

  /** Umfasst ein Bereich dieser Formel nur einen Teil der umgeordneten Zeilen, sodass sie danach verstreut lägen? */
  function torn(formula, at, order) {
    if (!isFormula(formula) || !parse(formula)) return false;
    let found = false;
    eachRef(formula, (whole, a, b) => {
      if (b && !orderRange(a.r, b.r, at, order)) found = true;
      return whole;
    });
    return found;
  }

  // Jeden Bezug (a) oder Bereich (a bis b) ersetzen. Texte in Anführungszeichen bleiben unberührt.
  function eachRef(formula, fn) {
    return formula.replace(/"(?:[^"]|"")*"|(\$?[A-Za-z]{1,2}\$?\d{1,3})(?:\s*:\s*(\$?[A-Za-z]{1,2}\$?\d{1,3}))?(?![A-Za-z0-9_.(])/g, (whole, first, second, pos, str) => {
      if (!first || /[A-Za-z0-9_.$ÄÖÜäöüß]/.test(str[pos - 1] || '')) return whole;
      const a = parseRef(first), b = second ? parseRef(second) : null;
      return !a || (second && !b) ? whole : fn(whole, a, b);
    });
  }

  /** Bezüge einer Formel nach „Zeilen/Spalten einfügen, löschen oder umordnen“ anpassen. Texte in Anführungszeichen bleiben unberührt. */
  function adjust(formula, action, at, count, order) {
    // Nur echte Formeln: „== Kapitel B2 ==“ bleibt, wie es ist
    if (!isFormula(formula) || !parse(formula)) return formula;
    if (action === 'orderRows') {
      return eachRef(formula, (whole, a, b) => {
        const pair = orderRange(a.r, (b || a).r, at, order);
        if (!pair || (pair[0] === a.r && pair[1] === (b || a).r)) return whole;
        return b ? rangeText(refText(a, pair[0], a.c), refText(b, pair[1], b.c)) : refText(a, pair[0], a.c);
      });
    }
    const rowsMove = action === 'insertRows' || action === 'deleteRows';
    const insert = action === 'insertRows' || action === 'insertCols';
    return eachRef(formula, (whole, a, b) => {
      if (!b) {
        const moved = shift(rowsMove ? a.r : a.c, at, count, insert);
        if (moved === null) return '#REF!';
        return rowsMove ? refText(a, moved, a.c) : refText(a, a.r, moved);
      }
      const pair = rowsMove ? shiftRange(a.r, b.r, at, count, insert) : shiftRange(a.c, b.c, at, count, insert);
      if (!pair) return '#REF!';
      return rowsMove
        ? rangeText(refText(a, pair[0], a.c), refText(b, pair[1], b.c))
        : rangeText(refText(a, a.r, pair[0]), refText(b, b.r, pair[1]));
    });
  }

  /** Bezüge beim Kopieren in eine andere Zelle mitwandern lassen; mit $ festgehaltene bleiben. */
  function move(formula, dr, dc) {
    if (!isFormula(formula) || !parse(formula) || (!dr && !dc)) return formula;
    const one = (ref) => {
      const r = ref.absRow ? ref.r : ref.r + dr, c = ref.absCol ? ref.c : ref.c + dc;
      return r < 0 || c < 0 ? '#REF!' : refText(ref, r, c);
    };
    return eachRef(formula, (whole, a, b) => (b ? rangeText(one(a), one(b)) : one(a)));
  }

  // Zählt diese Formel nur? Ihr Ergebnis ist dann eine Anzahl, auch in einer Spalte mit Währung oder Prozent.
  function counts(text) {
    const tree = isFormula(text) ? parse(text) : null;
    return !!tree && tree.k === 'call' && ['count', 'counta'].includes(ALIASES.get(tree.name));
  }

  // Ist die ganze Zelle eine Auswertung wie „=SUMME(…)“?
  function aggregates(text) {
    const tree = isFormula(text) ? parse(text) : null;
    return !!tree && tree.k === 'call' && ['sum', 'average', 'min', 'max', 'count', 'counta'].includes(ALIASES.get(tree.name));
  }

  const api = { numberOf, exact, counts, aggregates, isFormula, compute, adjust, torn, move, refName, parseRef, cellNumber, valid: (s) => isFormula(s) && !!parse(s), ERR };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.TableFormula = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
