/*
 * Gemeinsames Tippen: Textänderungen als einzelne Schritte, die sich gegeneinander umrechnen lassen.
 * Gemeinsam für Browser und Server, damit beide identisch rechnen. Im Browser als klassisches Skript geladen
 * (globalThis.TextOps), auf dem Server per require().
 *
 * Schritt:  { p, i: 'Text' } fügt an Stelle p ein, { p, d: Anzahl } löscht ab Stelle p.
 * Liste:    Schritte nacheinander; jeder bezieht sich auf das Ergebnis des vorigen.
 * Stellen zählen UTF-16-Einheiten wie JavaScript-Zeichenketten; diff() trennt keine Ersatzpaare.
 * Der Server legt die Reihenfolge fest: An derselben Stelle steht sein Text vor dem noch offenen eigenen.
 */
(function (root) {
  'use strict';

  const MAX_STEPS = 500;
  const high = (c) => c >= 0xd800 && c <= 0xdbff;
  const low = (c) => c >= 0xdc00 && c <= 0xdfff;

  function apply(text, ops) {
    let out = String(text ?? '');
    if (ops.length > FEW) return applyMany(out, ops);
    for (const o of ops) {
      const p = Math.max(0, Math.min(out.length, o.p));
      if (o.i !== undefined) out = out.slice(0, p) + o.i + out.slice(p);
      else out = out.slice(0, p) + out.slice(p + o.d);
    }
    return out;
  }

  // Viele Schritte: Der Text bleibt in Stücken und wird erst am Ende zusammengesetzt, statt für jeden Schritt neu
  const FEW = 4;
  function applyMany(text, ops) {
    const parts = [text];
    let length = text.length;
    // Grenze zwischen zwei Stücken an Stelle p schaffen; liefert die Nummer des Stücks dahinter
    const cut = (p) => {
      let i = 0;
      while (i < parts.length && p >= parts[i].length) p -= parts[i++].length;
      if (p > 0) {
        parts.splice(i, 1, parts[i].slice(0, p), parts[i].slice(p));
        i++;
      }
      return i;
    };
    for (const o of ops) {
      const p = Math.max(0, Math.min(length, o.p));
      if (o.i !== undefined) {
        if (!o.i) continue;
        parts.splice(cut(p), 0, o.i);
        length += o.i.length;
      } else {
        const end = Math.min(length, p + o.d);
        if (end <= p) continue;
        const from = cut(p);
        parts.splice(from, cut(end) - from);
        length -= end - p;
      }
    }
    return parts.join('');
  }

  /** Schritte von a nach b. caret: Cursor in b; legt bei gleichen Nachbarzeichen fest, wo getippt wurde. */
  function diff(a, b, caret = null) {
    a = String(a ?? '');
    b = String(b ?? '');
    if (a === b) return [];
    const room = Math.min(a.length, b.length);
    let start = 0;
    // Hinter dem Cursor endet die Eingabe: Bis zu ihrem Anfang kann der Text nur unverändert sein
    const lead = caret === null ? room : Math.max(0, Math.min(room, caret - Math.max(0, b.length - a.length)));
    while (start < lead && a.charCodeAt(start) === b.charCodeAt(start)) start++;
    if (start > 0 && high(a.charCodeAt(start - 1))) start--;
    let tail = 0;
    const most = room - start;
    while (tail < most && a.charCodeAt(a.length - 1 - tail) === b.charCodeAt(b.length - 1 - tail)) tail++;
    if (tail > 0 && low(a.charCodeAt(a.length - tail))) tail--;
    const del = a.length - start - tail, ins = b.slice(start, b.length - tail);
    const ops = [];
    if (del) ops.push({ p: start, d: del });
    if (ins) ops.push({ p: start, i: ins });
    return ops;
  }

  /* ---- Vergleich mit mehreren Stellen ---- */

  // Aufwand: Zeilen bzw. Wörter, die sich höchstens unterscheiden dürfen, bevor gröber verglichen wird, und Schritte im Ergebnis
  const MAX_LINES = 1000, MAX_WORDS = 300, MAX_CHANGES = 300;

  /** Kürzeste Folge von Abschnitten { same|del|ins: Anzahl } von a nach b (Listen); null bei mehr als max Unterschieden */
  function shortest(a, b, max) {
    let top = 0, tail = 0;
    const room = Math.min(a.length, b.length);
    while (top < room && a[top] === b[top]) top++;
    while (tail < room - top && a[a.length - 1 - tail] === b[b.length - 1 - tail]) tail++;
    const n = a.length - top - tail, m = b.length - top - tail, trace = [];
    const back = [];
    if (!n || !m) {
      if (m) back.push(['ins', m]);
      if (n) back.push(['del', n]);
    } else {
      // Verfahren von Myers: v[k] ist die weiteste Stelle in a auf der Diagonale k
      const limit = Math.min(max, n + m), v = new Int32Array(2 * limit + 3), mid = limit + 1;
      let found = -1;
      for (let d = 0; d <= limit && found < 0; d++) {
        trace.push(v.slice(mid - d - 1, mid + d + 2));
        for (let k = -d; k <= d; k += 2) {
          let x = k === -d || (k !== d && v[mid + k - 1] < v[mid + k + 1]) ? v[mid + k + 1] : v[mid + k - 1] + 1;
          while (x < n && x - k < m && a[top + x] === b[top + x - k]) x++;
          v[mid + k] = x;
          if (x >= n && x - k >= m) {
            found = d;
            break;
          }
        }
      }
      if (found < 0) return null;
      let x = n, y = m;
      for (let d = found; d > 0; d--) {
        const old = trace[d], at = (k) => old[k + d + 1], k = x - y;
        const down = k === -d || (k !== d && at(k - 1) < at(k + 1));
        const px = at(down ? k + 1 : k - 1), py = px - (down ? k + 1 : k - 1);
        const run = down ? x - px : x - px - 1;
        if (run) back.push(['same', run]);
        back.push([down ? 'ins' : 'del', 1]);
        x = px;
        y = py;
      }
      if (x) back.push(['same', x]);
    }
    const out = [];
    for (const [kind, count] of [['same', top], ...back.reverse(), ['same', tail]]) {
      const last = out[out.length - 1];
      if (!count) continue;
      if (last && last[0] === kind) last[1] += count;
      else out.push([kind, count]);
    }
    return out;
  }

  // Abschnitte über Teile (Zeilen, Zeichen) als [{ same, del, ins }] mit ihrem Text
  function pieces(a, b, parts) {
    let i = 0, j = 0;
    return parts.map(([kind, count]) => {
      const text = (kind === 'ins' ? b.slice(j, j + count) : a.slice(i, i + count)).join('');
      if (kind !== 'ins') i += count;
      if (kind !== 'del') j += count;
      return { kind, text };
    });
  }

  // Zu Blöcken { same } oder { del, ins } zusammenfassen
  function blocks(list) {
    const out = [];
    for (const { kind, text } of list) {
      const last = out[out.length - 1];
      if (kind === 'same') out.push({ same: text });
      else if (last && last.same === undefined) last[kind] += text;
      else out.push({ del: '', ins: '', [kind]: text });
    }
    return out;
  }

  // Ein Wort samt Satzzeichen und den Leerzeichen dahinter; Schriften ohne Wortabstand Zeichen für Zeichen
  const WORDS = /(?:(?![\p{sc=Han}\p{sc=Hiragana}\p{sc=Katakana}\p{sc=Thai}\p{Co}])\S)+ *|[^]/gu;

  // Ersetzter Zeilenblock: Wort für Wort, bei zu vielen Unterschieden als Ganzes. Buchstabe für Buchstabe fände auch Zufälliges gleich („lml0d“ und
  // „aea1d“ enden beide auf „d“): Was jemand anderes daneben schreibt, stünde dann mitten im neuen Wort.
  function within(del, ins) {
    if (!del || !ins) return [{ del, ins }];
    const a = del.match(WORDS), b = ins.match(WORDS), parts = shortest(a, b, MAX_WORDS);
    if (!parts) return [{ del, ins }];
    return blocks(pieces(a, b, parts)).flatMap(inWord);
  }

  // Kam in einem Wort nur etwas dazu oder fiel nur etwas weg, bleibt der Rest unverändert
  function inWord(x) {
    if (!x.del || !x.ins) return [x];
    const ops = diff(x.del, x.ins);
    if (ops.length !== 1) return [x];
    const { p, d = 0, i = '' } = ops[0];
    return [{ same: x.del.slice(0, p) }, { del: x.del.slice(p, p + d), ins: i }, { same: x.del.slice(p + d) }].filter((y) => y.same !== '');
  }

  /** Schritte von a nach b an beliebig vielen Stellen: erst Zeilen, dann Wörter innerhalb der geänderten Zeilen. Zu Verschiedenes wird gröber verglichen. */
  function changes(a, b) {
    a = String(a ?? '');
    b = String(b ?? '');
    if (a === b) return [];
    const lines = (t) => t.match(/[^\n]*\n|[^\n]+$/g) || [];
    const la = lines(a), lb = lines(b), parts = shortest(la, lb, MAX_LINES);
    if (!parts) return diff(a, b);
    const rough = blocks(pieces(la, lb, parts));
    const steps = (list) => {
      const ops = [];
      let p = 0;
      for (const x of list) {
        if (x.same !== undefined) p += x.same.length;
        else {
          if (x.del) ops.push({ p, d: x.del.length });
          if (x.ins) ops.push({ p, i: x.ins });
          p += x.ins.length;
        }
      }
      return ops;
    };
    for (const list of [rough.flatMap((x) => (x.same !== undefined ? [x] : within(x.del, x.ins))), rough]) {
      const ops = steps(list);
      if (ops.length <= MAX_CHANGES) return ops;
    }
    return diff(a, b);
  }

  // Ein Schritt a, wenn zuvor b ausgeführt wurde. after: a steht bei gleicher Stelle hinter b.
  function step(a, b, after) {
    const ins = a.i !== undefined;
    if (b.i !== undefined) {
      const n = b.i.length;
      if (ins) return a.p < b.p || (a.p === b.p && !after) ? [a] : [{ p: a.p + n, i: a.i }];
      if (b.p <= a.p) return [{ p: a.p + n, d: a.d }];
      if (b.p >= a.p + a.d) return [a];
      // Fremder Text mitten im gelöschten Bereich bleibt stehen: Es wird davor und dahinter gelöscht
      const first = b.p - a.p;
      return [{ p: a.p, d: first }, { p: a.p + n, d: a.d - first }];
    }
    const end = b.p + b.d;
    if (ins) {
      if (a.p <= b.p) return [a];
      return [{ p: a.p >= end ? a.p - b.d : b.p, i: a.i }];
    }
    const aEnd = a.p + a.d;
    if (aEnd <= b.p) return [a];
    if (a.p >= end) return [{ p: a.p - b.d, d: a.d }];
    const left = Math.max(0, b.p - a.p), right = Math.max(0, aEnd - end);
    return left + right ? [{ p: Math.min(a.p, b.p), d: left + right }] : [];
  }

  /**
   * Zwei gleichzeitige Listen: liefert [A nach B, B nach A]. A steht bei gleicher Stelle hinter B. Gerechnet wird Schritt für Schritt: Jeder aus A geht
   * durch alle aus B, und was dabei aus B wird, gilt für den nächsten aus A. budget: { left } begrenzt die Zahl der Rechnungen über mehrere Aufrufe; ist
   * sie aufgebraucht, ist das Ergebnis null.
   */
  function transform(A, B, budget = null) {
    if (!A.length || !B.length) return [A, B];
    const out = [];
    let theirs = B;
    for (const a of A) {
      let mine = [a];
      const next = [];
      for (const b of theirs) {
        if (budget && (budget.left -= Math.max(1, mine.length)) < 0) return null;
        if (!mine.length) next.push(b);
        else if (mine.length === 1) {
          next.push(...step(b, mine[0], false));
          mine = step(mine[0], b, true);
        } else {
          // a ist unterwegs in mehrere Stücke zerfallen
          const both = transform(mine, [b], budget);
          if (!both) return null;
          mine = both[0];
          next.push(...both[1]);
        }
      }
      for (const m of mine) out.push(m);
      theirs = next;
    }
    return [out, theirs];
  }

  /** Cursor über Schritte verschieben. Text direkt am Cursor schiebt ihn nicht: Die eigene Eingabe geht dort weiter.
   *  behind: Text genau an der Stelle bleibt vor ihr stehen (für Bereiche, die nur Eigenes enthalten sollen). */
  function mapPos(pos, ops, behind = false) {
    let p = pos;
    for (const o of ops) {
      if (o.i !== undefined) {
        if (o.p < p || (behind && o.p === p)) p += o.i.length;
      } else if (o.p < p) p -= Math.min(o.d, p - o.p);
    }
    return p;
  }

  /** Dreiwege: Was von base nach mine geändert wurde, auf theirs übertragen. */
  function merge3(base, mine, theirs) {
    if (mine === base) return theirs;
    if (theirs === base || theirs === mine) return mine;
    const [own] = transform(diff(base, mine), diff(base, theirs));
    return apply(theirs, own);
  }

  /** Aufeinanderfolgendes Tippen und Löschen zu einem Schritt zusammenfassen. */
  function compact(ops) {
    const out = [];
    for (const o of ops) {
      const last = out[out.length - 1];
      if (last && last.i !== undefined && o.i !== undefined && o.p === last.p + last.i.length) last.i += o.i;
      else if (last && last.d !== undefined && o.d !== undefined && o.p === last.p) last.d += o.d;
      else if (last && last.d !== undefined && o.d !== undefined && o.p + o.d === last.p) out[out.length - 1] = { p: o.p, d: o.d + last.d };
      else out.push({ ...o });
    }
    return out;
  }

  const valid = (ops) => Array.isArray(ops) && ops.length <= MAX_STEPS && ops.every((o) => o && Number.isInteger(o.p) && o.p >= 0
    && (typeof o.i === 'string' ? o.d === undefined : Number.isInteger(o.d) && o.d > 0));

  /* ---- Karten: Text einer Notiz als Titel und Beschreibung ---- */

  const CARD_TITLE = 100; // So viel zeigt eine Karte vom Titel in ihren drei Zeilen
  const FRAME_TITLE = 200; // Länge eines Frame-Namens, der aus Text entsteht

  /** Der ganze Text eines Elements, gleich in welchen Feldern er steht */
  const wholeText = (el) => (el.type === 'card' ? [el.title, el.description].filter(Boolean).join('\n') : (el.type === 'frame' ? el.title : el.text) ?? '');

  /** Text als Titel und Beschreibung einer Karte: die erste Zeile und der Rest. Von einer langen ersten Zeile steht das Ende in der Beschreibung. */
  function cardParts(text, max = CARD_TITLE) {
    const all = String(text || '').trim(), end = all.indexOf('\n');
    let cut = end < 0 ? all.length : end;
    if (cut > max) {
      const space = all.lastIndexOf(' ', max);
      cut = space > max / 2 ? space : max;
      if (high(all.charCodeAt(cut - 1))) cut--;
    }
    return { title: all.slice(0, cut).trim(), description: all.slice(cut).trim() };
  }

  /** Text als Name eines Frames. Kein halbes Zeichenpaar am Ende: Die Datenbank nähme es nicht an. */
  const frameTitle = (text, max = FRAME_TITLE) => String(text || '').replace(/\s+/g, ' ').trim().slice(0, max).replace(/[\ud800-\udbff]$/, '');

  const FREE_TITLE = /^(Frame|Marco|Cadre) \d+$/; // von selbst vergebener Name, in jeder Sprache

  /** Name eines Frames, der aus einem Text entstand: Der wurde inzwischen von from zu to. title: jetziger Name, den auch jemand geändert haben kann */
  function typedTitle(from, to, title, max = FRAME_TITLE) {
    const a = frameTitle(from, max), b = frameTitle(to, max), now = title || '';
    if (!b || a === b) return now;
    const has = (all, part) => ` ${all} `.includes(` ${part} `), grown = (x, y) => diff(x, y).every((o) => o.i !== undefined);
    if (has(now, b) && !has(a, b)) return now; // Alles steht schon darin
    if (a ? grown(a, now) && grown(now, b) : b.startsWith(now)) return b; // Ein Teil steht schon darin
    if (!a) return FREE_TITLE.test(now) ? b : frameTitle(`${now} ${b}`, max);
    return frameTitle(merge3(a, b, now), max);
  }

  const api = { apply, diff, changes, transform, mapPos, merge3, compact, valid, wholeText, cardParts, frameTitle, typedTitle, FRAME_TITLE, MAX_STEPS };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.TextOps = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
