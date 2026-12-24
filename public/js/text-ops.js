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
    for (const o of ops) {
      const p = Math.max(0, Math.min(out.length, o.p));
      if (o.i !== undefined) out = out.slice(0, p) + o.i + out.slice(p);
      else out = out.slice(0, p) + out.slice(p + o.d);
    }
    return out;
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

  // Aufwand: Zeilen bzw. Zeichen, die sich höchstens unterscheiden dürfen, bevor gröber verglichen wird, und Schritte im Ergebnis
  const MAX_LINES = 1000, MAX_CHARS = 300, MAX_CHANGES = 300;
  const NEAR = 12; // so lange Reste zwischen zwei Ersetzungen in einer Zeile gelten als Zufall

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

  // Wird ein Wort durch ein anderes ersetzt, stimmen einzelne Buchstaben zufällig überein. Blieben sie als „unverändert“ stehen, verlöre das neue Wort
  // sie, sobald jemand das alte löscht. Kurze Reste zwischen zwei größeren Änderungen gehören deshalb zur Ersetzung.
  function tidyWords(list) {
    const out = [];
    for (const b of list) {
      out.push(b);
      while (out.length >= 3) {
        const [x, eq, y] = out.slice(-3);
        if (eq.same === undefined || y.same !== undefined || eq.same.length > NEAR || eq.same.includes('\n')) break;
        if (!(x.del || y.del) || !(x.ins || y.ins)) break;
        if (eq.same.length > Math.max(x.del.length, x.ins.length) || eq.same.length > Math.max(y.del.length, y.ins.length)) break;
        out.splice(-3, 3, { del: x.del + eq.same + y.del, ins: x.ins + eq.same + y.ins });
      }
    }
    return out;
  }

  // Ersetzter Zeilenblock: Zeichen für Zeichen, bei zu vielen Unterschieden Wort für Wort, sonst als Ganzes
  function within(del, ins) {
    if (!del || !ins) return [{ del, ins }];
    for (const split of [(t) => Array.from(t), (t) => t.match(/\s+|[^\s]+/g) || []]) {
      const a = split(del), b = split(ins), parts = shortest(a, b, MAX_CHARS);
      if (parts) return tidyWords(blocks(pieces(a, b, parts)));
    }
    return [{ del, ins }];
  }

  /** Schritte von a nach b an beliebig vielen Stellen: erst Zeilen, dann innerhalb der geänderten Zeilen. Zu Verschiedenes wird gröber verglichen. */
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

  /** Zwei gleichzeitige Listen: liefert [A nach B, B nach A]. A steht bei gleicher Stelle hinter B. */
  function transform(A, B) {
    if (!A.length || !B.length) return [A, B];
    if (A.length === 1 && B.length === 1) return [step(A[0], B[0], true), step(B[0], A[0], false)];
    if (A.length > 1) {
      const [a1, b1] = transform(A.slice(0, 1), B);
      const [a2, b2] = transform(A.slice(1), b1);
      return [[...a1, ...a2], b2];
    }
    const [a1, b1] = transform(A, B.slice(0, 1));
    const [a2, b2] = transform(a1, B.slice(1));
    return [a2, [...b1, ...b2]];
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

  const api = { apply, diff, changes, transform, mapPos, merge3, compact, valid, MAX_STEPS };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.TextOps = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
