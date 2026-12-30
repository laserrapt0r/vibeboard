/*
 * Feldtypen für Tabellenspalten – gemeinsam für Browser und Server, damit beide dieselben Angaben gelten lassen.
 * Im Browser als klassisches Skript geladen (globalThis.TableFields), auf dem Server per require().
 *
 * Der Inhalt einer Zelle bleibt immer der getippte Text. Der Typ steuert nur, wie er erscheint und ob er als passend gilt:
 * Wer einen Typ setzt, ändert oder entfernt, verliert darum nie etwas.
 *
 * Tabelle:  colDefs = [null | Angabe, …], eine je Spalte (fehlt ganz, solange keine Spalte einen Typ hat)
 * Angabe:   { t: Typ, d: Nachkommastellen, cur: Währung, opts: [{ n: Name, c: Farbe }], rules: [{ op, v, c: Farbe }] }
 */
(function (root) {
  'use strict';

  const Formula = () => (typeof module !== 'undefined' && module.exports ? require('./table-formula.js') : root.TableFormula);

  const TYPES = ['text', 'number', 'currency', 'percent', 'progress', 'date', 'select', 'person'];
  const NUMERIC = new Set(['number', 'currency', 'percent', 'progress']);
  const SHARE = new Set(['percent', 'progress']); // Anteile: „45“ und „45 %“ meinen dasselbe
  const CURRENCIES = ['EUR', 'USD', 'GBP', 'CHF', 'JPY', 'CNY', 'PLN', 'CZK', 'SEK', 'NOK', 'DKK', 'CAD', 'AUD', 'MXN', 'BRL', 'INR'];
  // Farben als feste Namen: Hintergrund und Schrift passen so immer zusammen, und in SVG-Attribute gelangt kein fremder Wert
  const COLORS = {
    red: ['#ffd8d8', '#8c1d1d'], orange: ['#ffe3c2', '#7a3e00'], yellow: ['#fff0a8', '#5f4b00'], green: ['#cdf2d4', '#14532d'],
    blue: ['#d3e4ff', '#173f8a'], purple: ['#e7dcff', '#4c2a99'], gray: ['#e3e6ea', '#343a40'],
  };
  const OPS = ['gt', 'ge', 'lt', 'le', 'eq', 'ne', 'has', 'empty', 'filled'];
  const NO_VALUE = new Set(['empty', 'filled']);
  const ORDER = new Set(['gt', 'ge', 'lt', 'le']);
  const MAX_COLS = 50, MAX_OPTIONS = 30, MAX_RULES = 5, MAX_NAME = 60, MAX_DECIMALS = 6;

  const hasOwn = (o, k) => typeof k === 'string' && Object.prototype.hasOwnProperty.call(o, k);

  // Eine Zeile Text: ohne Steuer-, Richtungs- und unsichtbare Zeichen und ohne halbe Zeichenpaare, auch nicht nach dem Kürzen.
  // Der Verbinder U+200D bleibt, er gehört zu vielen Emojis.
  function line(v, max) {
    if (typeof v !== 'string') return '';
    const s = v.slice(0, max * 8).replace(/[\p{Cc}\u061c\u200b\u200e\u200f\u2028-\u202e\u2060-\u2069\ufeff]+/gu, ' ').replace(/\s+/g, ' ').trim();
    const cut = s.slice(0, max).replace(/[\ud800-\udbff](?![\udc00-\udfff])|(?<![\ud800-\udbff])[\udc00-\udfff]/g, '').trim();
    return /[^\u200d\s]/.test(cut) ? cut : '';
  }

  /** Angabe zu einer Spalte prüfen und auf bekannte Felder beschränken; null = Spalte ohne Typ */
  function cleanDef(def) {
    if (!def || typeof def !== 'object' || Array.isArray(def) || !TYPES.includes(def.t)) return null;
    const out = { t: def.t };
    if (['number', 'currency', 'percent'].includes(def.t) && Number.isInteger(def.d) && def.d >= 0 && def.d <= MAX_DECIMALS) out.d = def.d;
    if (def.t === 'currency') out.cur = CURRENCIES.includes(def.cur) ? def.cur : 'EUR';
    if (def.t === 'select') {
      const names = new Set();
      out.opts = [];
      for (const o of Array.isArray(def.opts) ? def.opts.slice(0, MAX_OPTIONS) : []) {
        const n = line(o && o.n, MAX_NAME);
        if (!n || names.has(n.toLowerCase())) continue;
        names.add(n.toLowerCase());
        out.opts.push({ n, c: hasOwn(COLORS, o.c) ? o.c : 'gray' });
      }
    }
    if (def.t === 'person' && def.mute === true) out.mute = true; // Eingetragene erfahren nichts davon
    if (def.t === 'date' && def.due === true) out.due = true; // Personen der Zeile vorher erinnern
    const rules = [];
    for (const r of Array.isArray(def.rules) ? def.rules.slice(0, MAX_RULES) : []) {
      if (!r || typeof r !== 'object' || !OPS.includes(r.op) || !hasOwn(COLORS, r.c)) continue;
      const v = line(r.v, MAX_NAME);
      if (!NO_VALUE.has(r.op) && !v) continue;
      rules.push(NO_VALUE.has(r.op) ? { op: r.op, c: r.c } : { op: r.op, v, c: r.c });
    }
    if (rules.length) out.rules = rules;
    return def.t === 'text' && !rules.length ? null : out;
  }

  /** Liste für die ganze Tabelle, genau eine Angabe je Spalte; undefined, wenn keine Spalte einen Typ hat */
  function cleanDefs(list, cols) {
    if (!Array.isArray(list)) return undefined;
    const out = Array.from({ length: columns(cols) }, (_, c) => cleanDef(list[c]));
    return out.some(Boolean) ? out : undefined;
  }

  const columns = (n) => Math.max(1, Math.min(MAX_COLS, Math.round(n) || 1));

  /** Teiländerung [[Spalte, Angabe | null], …]: je Spalte zählt der letzte Eintrag, Spalten außerhalb entfallen */
  function patchDefs(list, cols, changes) {
    const n = columns(cols), out = Array.from({ length: n }, (_, c) => (Array.isArray(list) && list[c]) || null);
    for (const e of changes.slice(0, 1000)) if (Array.isArray(e) && Number.isInteger(e[0]) && e[0] >= 0 && e[0] < n) out[e[0]] = e[1];
    return cleanDefs(out, n);
  }

  /** Angabe, die für diese Zelle gilt; null in der Kopfzeile und in Spalten ohne Typ */
  const defAt = (table, r, c) => (r === 0 && table.header !== false ? null : (Array.isArray(table.colDefs) && table.colDefs[c]) || null);

  /* ---------------- Werte lesen ---------------- */

  function day(y, m, d) {
    const t = Date.UTC(y, m - 1, d), x = new Date(t);
    return y >= 1000 && x.getUTCFullYear() === y && x.getUTCMonth() === m - 1 && x.getUTCDate() === d ? t : null;
  }

  // Datum als Zeitwert (UTC). Alle müssen dasselbe Datum sehen, darum hängt die Deutung nicht an der Sprache: JJJJ-MM-TT und TT.MM.JJJJ gelten,
  // Schrägstriche nur, wenn eindeutig ist, welche Zahl der Tag ist.
  function parseDate(text) {
    const s = String(text == null ? '' : text).trim();
    if (s.length > 10) return null;
    let m = /^(\d{4})-(\d{1,2})-(\d{1,2})$/.exec(s);
    if (m) return day(+m[1], +m[2], +m[3]);
    m = /^(\d{1,2})\.(\d{1,2})\.(\d{4})$/.exec(s);
    if (m) return day(+m[3], +m[2], +m[1]);
    m = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec(s);
    if (!m || (+m[1] <= 12 && +m[2] <= 12 && +m[1] !== +m[2])) return null;
    return +m[1] > 12 ? day(+m[3], +m[2], +m[1]) : day(+m[3], +m[1], +m[2]);
  }
  const isoDate = (t) => new Date(t).toISOString().slice(0, 10);

  // Zahl einer Zelle oder Regel in dieser Spalte; null, wenn dort keine steht
  function parseNumber(def, text) {
    const n = Formula().numberOf(text);
    return n !== null && SHARE.has(def.t) && !String(text).includes('%') ? Number((n / 100).toPrecision(15)) : n;
  }

  /* ---------------- Darstellen ---------------- */

  const formats = new Map();
  function format(locale, options) {
    const key = locale + JSON.stringify(options);
    if (!formats.has(key)) {
      if (formats.size > 200) formats.clear();
      formats.set(key, options.dateStyle ? new Intl.DateTimeFormat(locale, { timeZone: 'UTC', day: '2-digit', month: '2-digit', year: 'numeric' }) : new Intl.NumberFormat(locale, options));
    }
    return formats.get(key);
  }

  function showNumber(def, n, locale) {
    if (def.t === 'progress') return format(locale, { style: 'percent', maximumFractionDigits: 0 }).format(n);
    const digits = def.d === undefined ? {} : { minimumFractionDigits: def.d, maximumFractionDigits: def.d };
    if (def.t === 'currency') return format(locale, { style: 'currency', currency: def.cur || 'EUR', ...digits }).format(n);
    if (def.t === 'percent') return format(locale, { style: 'percent', maximumFractionDigits: 2, ...digits }).format(n);
    return format(locale, { maximumFractionDigits: 10, ...digits }).format(n);
  }

  const optionOf = (def, text) => (def.opts || []).find((o) => o.n.toLowerCase() === String(text).trim().toLowerCase()) || null;

  // Erste passende Regel. key: Wert zum Vergleichen (Zahl, Zeitwert oder Text), null = leer oder unpassend
  function ruleColor(def, text, key) {
    const empty = !String(text).trim();
    for (const r of def.rules || []) {
      if (NO_VALUE.has(r.op)) {
        if ((r.op === 'empty') === empty) return r.c;
        continue;
      }
      if (empty) continue;
      if (r.op === 'has') {
        if (String(text).toLowerCase().includes(r.v.toLowerCase())) return r.c;
        continue;
      }
      let a = key, b = NUMERIC.has(def.t) ? parseNumber(def, r.v) : def.t === 'date' ? parseDate(r.v) : r.v.toLowerCase();
      if (a === null || b === null) {
        // Unpassendes hat keine Reihenfolge, gleich oder ungleich lässt sich am Text entscheiden
        if (ORDER.has(r.op)) continue;
        a = String(text).trim().toLowerCase();
        b = r.v.toLowerCase();
      }
      if ({ gt: a > b, ge: a >= b, lt: a < b, le: a <= b, eq: a === b, ne: a !== b }[r.op]) return r.c;
    }
    return null;
  }

  // Wert zum Vergleichen: Zahl, Zeitwert oder Text, null = passt nicht zum Typ. calculated: Ergebnis einer Formel
  function keyOf(def, value, calculated) {
    if (NUMERIC.has(def.t)) return typeof value === 'number' ? value : calculated ? Formula().numberOf(value) : parseNumber(def, value);
    return def.t === 'date' ? parseDate(value) : String(value).trim().toLowerCase();
  }

  /**
   * Womit eine Zelle beim Ordnen zählt: { rank, v }. rank 0: passend (Zahl, Datum, Auswahl nach Reihenfolge der Optionen, Text), 1: passt nicht zum Typ,
   * 2: leer. In Spalten ohne Typ kommen Zahlen vor Texten.
   */
  function sortKey(table, calc, r, c) {
    const def = defAt(table, r, c), raw = String((table.cells && table.cells[r] && table.cells[r][c]) ?? ''), calculated = Formula().valid(raw);
    const v = calculated ? calc.value(r, c) : raw;
    if (v && typeof v === 'object') return { rank: 1, v: v.error };
    if (v === null || (typeof v === 'string' && !v.trim())) return { rank: 2, v: '' };
    const text = String(v).trim();
    if (typeof v === 'number' && calculated && Formula().counts(raw)) return { rank: 0, v };
    let key = text;
    if (!def || def.t === 'text') key = Formula().numberOf(v);
    else if (def.t === 'select') key = optionOf(def, v) ? def.opts.indexOf(optionOf(def, v)) : null;
    else if (def.t !== 'person') key = keyOf(def, v, calculated);
    return key === null ? { rank: 1, v: text } : { rank: 0, v: key };
  }

  /** Reihenfolge zweier solcher Werte. Unpassendes und Leeres steht auch absteigend hinten. collator: Intl.Collator der Sprache */
  function compareKeys(a, b, collator, desc = false) {
    if (a.rank !== b.rank) return a.rank - b.rank;
    const n = typeof a.v === 'number' && typeof b.v === 'number' ? a.v - b.v : collator.compare(String(a.v), String(b.v));
    return desc ? -n : n;
  }

  /**
   * Anzeige einer Zelle; null, wenn für sie kein Typ gilt.
   * calc: Ergebnis von TableFormula.compute(table)
   * { text, bad: passt nicht zum Typ, right: Zahl (rechtsbündig), bar: Anteil 0 … 1, chip: Farbe der Auswahl, person, tone: Farbe der Regel }
   */
  function view(table, calc, r, c, locale) {
    const def = defAt(table, r, c);
    if (!def) return null;
    const raw = String((table.cells && table.cells[r] && table.cells[r][c]) ?? '');
    const F = Formula();
    const calculated = F.valid(raw);
    let value = raw, text = raw;
    if (calculated) {
      const v = calc.value(r, c);
      text = calc.text(r, c, locale);
      if (v && typeof v === 'object') return { text };
      // „3 Einträge“ ist keine Summe in Euro
      if (typeof v === 'number' && F.counts(raw)) return { text, right: true };
      value = v === null ? '' : v;
    }
    if (typeof value === 'string' && !value.trim()) return { text, tone: ruleColor(def, '', null) };
    const out = { text };
    const key = keyOf(def, value, calculated);
    if (NUMERIC.has(def.t)) {
      if (key === null) out.bad = true;
      else {
        out.text = showNumber(def, key, locale);
        out.right = def.t !== 'progress';
        if (def.t === 'progress') out.bar = Math.max(0, Math.min(1, key));
      }
    } else if (def.t === 'date') {
      if (key === null) out.bad = true;
      else out.text = format(locale, { dateStyle: 'short' }).format(key);
    } else if (def.t === 'select') {
      const o = optionOf(def, value);
      if (o) out.chip = o.c;
      else out.bad = true;
    } else if (def.t === 'person') out.person = true;
    out.tone = ruleColor(def, typeof value === 'number' ? out.text : value, key);
    return out;
  }

  const api = {
    TYPES, NUMERIC, SHARE, CURRENCIES, COLORS, OPS, NO_VALUE, ORDER, MAX_OPTIONS, MAX_RULES, MAX_NAME, MAX_DECIMALS,
    cleanDef, cleanDefs, patchDefs, defAt, parseDate, isoDate, parseNumber, optionOf, view, sortKey, compareKeys, line,
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.TableFields = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
