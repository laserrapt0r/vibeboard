/*
 * Formatierung einzelner Wörter. Der Text eines Elements bleibt reiner Text; daneben steht runs, eine Liste von Bereichen:
 *   { s: Anfang, e: Ende, b, i, u, x: true|false, c: Textfarbe, h: Hintergrundfarbe, l: Webadresse }
 * Was fehlt, gilt wie beim ganzen Element. Stellen zählen UTF-16-Einheiten wie in text-ops.js.
 * Normalform: sortiert, ohne Überlappung, gleiche Nachbarn zusammengefasst, nichts Leeres.
 *
 * Formatschritt (fmt): { p: Stelle, n: Länge, set: { b: true, c: null } }; null nimmt die Angabe zurück.
 * Gemeinsam für Browser (globalThis.TextRuns) und Server (require), damit beide identisch rechnen.
 */
(function (root) {
  'use strict';

  const TextOps = typeof module !== 'undefined' && module.exports ? require('./text-ops.js') : root.TextOps;

  const FLAGS = ['b', 'i', 'u', 'x'];
  const COLORS = ['c', 'h'];
  const KEYS = [...FLAGS, ...COLORS, 'l'];
  const MAX_RUNS = 500; // je Text
  const MAX_FMT = 500; // Formatschritte je Paket
  const MAX_LINK = 2000;
  const COLOR_RE = /^#(?:[0-9a-f]{3}|[0-9a-f]{6})$/i;
  // Anders als beim Link des ganzen Elements nur vollständige Adressen: So ist ohne Raten klar, wohin ein Klick führt
  // \u0000 und halbe Zeichenpaare lehnt die Datenbank ab
  const LINK_RE = /^(?:https?:\/\/|mailto:)[^\s<>"\u0000\p{Cs}]+$/iu;

  function validValue(k, v) {
    if (FLAGS.includes(k)) return typeof v === 'boolean';
    if (COLORS.includes(k)) return typeof v === 'string' && COLOR_RE.test(v);
    return k === 'l' && typeof v === 'string' && v.length <= MAX_LINK && LINK_RE.test(v);
  }

  const attrs = (r) => {
    const out = {};
    for (const k of KEYS) if (r[k] !== undefined) out[k] = r[k];
    return out;
  };
  const same = (a, b) => KEYS.every((k) => a[k] === b[k]);
  const plain = (r) => KEYS.every((k) => r[k] === undefined);

  // Sortierte Bereiche ohne Überlappung in Normalform bringen
  function tidy(list) {
    const out = [];
    for (const r of list) {
      if (r.e <= r.s || plain(r)) continue;
      const last = out[out.length - 1];
      if (last && last.e === r.s && same(last, r)) last.e = r.e;
      else out.push({ s: r.s, e: r.e, ...attrs(r) });
    }
    return out;
  }

  /** Fremde Angaben prüfen und in Normalform bringen. Bei Überlappung gilt der frühere Bereich. max: Dokumente erlauben mehr (doc-format.js) */
  function clean(runs, length, max = MAX_RUNS) {
    if (!Array.isArray(runs)) return [];
    const list = [];
    for (const r of runs.slice(0, max)) {
      if (!r || typeof r !== 'object' || !Number.isInteger(r.s) || !Number.isInteger(r.e)) continue;
      const o = { s: Math.max(0, r.s), e: Math.min(length, r.e) };
      for (const k of KEYS) if (validValue(k, r[k])) o[k] = r[k];
      list.push(o);
    }
    list.sort((a, b) => a.s - b.s);
    let end = 0;
    for (const r of list) {
      r.s = Math.max(r.s, end);
      end = Math.max(end, r.e);
    }
    return tidy(list);
  }

  const at = (runs, pos) => runs.find((r) => r.s <= pos && pos < r.e);

  /** Lückenlose Abschnitte von from bis to: [{ s, e, …Angaben }] */
  function slices(runs, from, to) {
    const out = [];
    let p = from;
    for (const r of runs || []) {
      if (r.e <= p) continue;
      if (r.s >= to) break;
      if (r.s > p) out.push({ s: p, e: r.s });
      const s = Math.max(p, r.s), e = Math.min(to, r.e);
      out.push({ s, e, ...attrs(r) });
      p = e;
    }
    if (p < to) out.push({ s: p, e: to });
    return out;
  }

  function insert(runs, p, n, given) {
    const out = [];
    let mid = given;
    if (mid === undefined) {
      const left = p > 0 ? at(runs, p - 1) : null;
      mid = left ? attrs(left) : {};
      // Am Ende eines Links geht gewöhnlicher Text weiter, mitten darin gehört das Getippte dazu
      if (left && left.e === p) delete mid.l;
    }
    for (const r of runs) if (r.s < p) out.push({ ...r, e: Math.min(r.e, p) });
    out.push({ s: p, e: p + n, ...mid });
    for (const r of runs) if (r.e > p) out.push({ ...r, s: Math.max(r.s, p) + n, e: r.e + n });
    return tidy(out);
  }

  function remove(runs, p, n) {
    const pos = (v) => (v <= p ? v : Math.max(p, v - n));
    return tidy(runs.map((r) => ({ ...r, s: pos(r.s), e: pos(r.e) })));
  }

  /** Bereiche über Textschritte mitführen. text ist der Text vor den Schritten. */
  function map(runs, ops, text) {
    let out = runs || [];
    if (!out.length) return out;
    let length = String(text ?? '').length;
    let gone = null; // Ersetzen: Neuer Text an der Stelle des eben gelöschten sieht aus wie dessen erstes Zeichen
    for (const o of ops) {
      const p = Math.max(0, Math.min(length, o.p));
      if (o.i !== undefined) {
        out = insert(out, p, o.i.length, gone && gone.p === p ? gone.a : undefined);
        length += o.i.length;
        gone = null;
      } else {
        const n = Math.min(o.d, length - p);
        if (n > 0) {
          gone = { p, a: attrs(at(out, p) || {}) };
          out = remove(out, p, n);
          length -= n;
        }
      }
    }
    return out;
  }

  /** Formatschritte anwenden. length: Länge des Textes, für den sie gelten. */
  function format(runs, fmt, length) {
    let out = runs || [];
    for (const f of fmt || []) {
      const s = Math.min(length, f.p), e = Math.min(length, f.p + f.n);
      if (e <= s) continue;
      out = tidy(slices(out, 0, length).flatMap((r) => {
        const a = Math.max(r.s, s), b = Math.min(r.e, e);
        if (a >= b) return [r];
        const mid = { ...r, s: a, e: b };
        for (const [k, v] of Object.entries(f.set)) {
          if (v === null) delete mid[k];
          else mid[k] = v;
        }
        return [{ ...r, e: a }, mid, { ...r, s: b }];
      }));
    }
    return out;
  }

  /**
   * Formatschritte über Textschritte verschieben, die davor eingeschoben werden.
   * own: Die Schritte sind die eigene Eingabe nach dem Formatieren. Dann läuft die Formatierung am Ende weiter wie in map().
   */
  function mapFmt(fmt, ops, own = false) {
    if (!ops.length) return fmt || [];
    const out = [];
    for (const f of fmt || []) {
      const s = TextOps.mapPos(f.p, ops, true);
      const e = TextOps.mapPos(f.p + f.n, ops, own && !f.set.l);
      if (e > s) out.push({ p: s, n: e - s, set: f.set });
    }
    return out;
  }

  /** Formatschritte, die a in b überführen; beide gelten für denselben Text der Länge length. */
  function diff(a, b, length) {
    const cuts = new Set([0, length]);
    for (const r of [...(a || []), ...(b || [])]) for (const v of [r.s, r.e]) if (v < length) cuts.add(v);
    const list = [...cuts].sort((x, y) => x - y);
    const out = [];
    for (let n = 0; n + 1 < list.length; n++) {
      const p = list[n], from = at(a || [], p) || {}, to = at(b || [], p) || {};
      const set = {};
      for (const k of KEYS) if (from[k] !== to[k]) set[k] = to[k] === undefined ? null : to[k];
      if (Object.keys(set).length) out.push({ p, n: list[n + 1] - p, set });
    }
    return out;
  }

  /**
   * Die Änderung from → to auf einen inzwischen anderen Stand cur übertragen (Rückgängig: from nachher, to vorher).
   * Stände sind { text, runs }. Liefert { ops, fmt }: erst die Textschritte, dann die Formatschritte.
   */
  function revert(from, to, cur) {
    const own = TextOps.diff(from.text, to.text);
    const [ops, theirs] = TextOps.transform(own, TextOps.diff(from.text, cur.text));
    return { ops, fmt: mapFmt(diff(map(from.runs, own, from.text), to.runs, to.text.length), theirs) };
  }

  /**
   * Eigene Änderungen auf einen neuen Stand des Servers übertragen. base: gemeinsamer Ausgangspunkt, own: eigene Schritte seitdem,
   * cur: eigener Stand, next: Stand des Servers. Liefert { state, theirs, own }: neuer eigener Stand, fremde Schritte für cur, eigene für next.
   */
  function merge(base, own, cur, next) {
    let mine = TextOps.compact(own);
    if (mine.length > 300) mine = TextOps.changes(base.text, cur.text);
    const [ops, theirs] = TextOps.transform(mine, TextOps.changes(base.text, next.text));
    const fmt = mapFmt(diff(map(base.runs, mine, base.text), cur.runs, cur.text.length), theirs);
    return { state: advance(next, { ops, fmt }), theirs, own: ops };
  }

  /** Stand nach { ops, fmt } */
  function advance(cur, { ops, fmt }) {
    const text = TextOps.apply(cur.text, ops);
    return { text, runs: format(map(cur.runs, ops, cur.text), fmt, text.length) };
  }

  const validFmt = (fmt) => Array.isArray(fmt) && fmt.length <= MAX_FMT && fmt.every((f) => {
    if (!f || !Number.isInteger(f.p) || f.p < 0 || !Number.isInteger(f.n) || f.n <= 0 || !f.set || typeof f.set !== 'object' || Array.isArray(f.set)) return false;
    const set = Object.entries(f.set);
    return set.length > 0 && set.every(([k, v]) => KEYS.includes(k) && (v === null || validValue(k, v)));
  });

  /** Links auf Elemente eines Boards umschreiben, wenn ihr Ziel mitkam. ids: Map oder Set der Kennungen, from: Herkunfts-Board (null: jedes),
   *  to: neues Board, origin: Adresse dieser Installation (ohne: bleibt) */
  const ELEMENT_LINK = /^(https?:\/\/[^/]+)\/board\/([\w-]+)#el=([\w-]+)$/;
  function relink(runs, { from = null, to, ids, origin = null }) {
    if (!Array.isArray(runs)) return runs;
    return runs.map((x) => {
      const m = typeof x?.l === 'string' && ELEMENT_LINK.exec(x.l);
      if (!m || (from !== null && m[2] !== from) || !ids.has(m[3])) return x;
      return { ...x, l: `${origin || m[1]}/board/${to}#el=${ids.get ? ids.get(m[3]) : m[3]}` };
    });
  }

  const equal = (a, b) => JSON.stringify(a || []) === JSON.stringify(b || []);

  const api = { clean, slices, map, format, mapFmt, diff, revert, merge, advance, validFmt, validValue, relink, equal, KEYS, MAX_RUNS, MAX_FMT, MAX_LINK };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.TextRuns = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
