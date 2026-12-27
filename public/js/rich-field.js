// Eingabefeld für Texte mit einzeln formatierten Wörtern. Es verhält sich nach außen wie ein textarea (value, selectionStart,
// setSelectionRange, setRangeText, Ereignis „input“), damit core.js beide gleich bedienen kann.
// Maßgeblich ist immer der eigene Stand aus Text und Bereichen (text-runs.js), nie das HTML des Feldes: Eingaben werden abgefangen und
// selbst ausgeführt. Nur während einer Silbenkomposition schreibt der Browser hinein; danach wird der Text gelesen und neu gezeichnet.
// Fremdes HTML gelangt so nicht in die Seite, auch nicht über Einfügen oder Hineinziehen.
import { contrastText, listItem } from './util.js';
import { RUNS_MIME, clipboardFormat } from './paste-format.js';

const TextRuns = globalThis.TextRuns;

export const RUN_TYPES = new Set(['sticky', 'shape', 'text']);

/** Darstellung eines Abschnitts als CSS; base: Angaben des ganzen Elements */
export function runStyle(r, base) {
  const u = r.u ?? (base.underline || !!r.l), x = r.x ?? base.strike;
  return {
    fontWeight: (r.b ?? base.bold) ? 'bold' : 'normal',
    fontStyle: (r.i ?? base.italic) ? 'italic' : 'normal',
    textDecoration: [u && 'underline', x && 'line-through'].filter(Boolean).join(' ') || 'none',
    color: r.c || (r.h ? contrastText(r.h) : ''),
    background: r.h || '',
  };
}

export function runSpans(text, runs, base, from = 0, to = text.length) {
  return TextRuns.slices(runs, from, to).map((r) => {
    const s = document.createElement('span');
    s.textContent = text.slice(r.s, r.e);
    Object.assign(s.style, runStyle(r, base));
    return s;
  });
}

/** Gilt die Zwischenablage diesem Feld? Firefox meldet Kopieren, Ausschneiden und Einfügen auch dem verlassenen Feld, solange die Schreibmarke darin
 *  steht. In einem Dialog bleibt es gemeint, auch wenn dort ein Knopf den Fokus hat, im Panel der Notizen nur mit dem Fokus
 *  in ihrer Leiste: Ein Klick auf einen Verweis darunter wählt etwas auf dem Board. */
export const holdsClipboard = (field) => document.activeElement === field || !!field.closest('.modal-back') || (!!document.activeElement?.closest('.board-notes-tools') && !!field.closest('.panel')?.contains(document.activeElement) && field.getClientRects().length > 0);

export function setupRichField(field) {
  let text = '', runs = [], base = {};
  let sel = [0, 0];
  let composing = false;
  let stale = true;

  const point = (offset) => {
    let left = offset;
    const walker = document.createTreeWalker(field, NodeFilter.SHOW_TEXT);
    let last = null;
    for (let n = walker.nextNode(); n; n = walker.nextNode()) {
      if (left <= n.length) return [n, left];
      left -= n.length;
      last = n;
    }
    return last ? [last, last.length] : [field, 0];
  };

  const offsetOf = (node, offset) => {
    const r = document.createRange();
    r.setStart(field, 0);
    r.setEnd(node, offset);
    return Math.min(r.toString().length, composing ? Infinity : text.length);
  };

  const readSelection = () => {
    const s = document.getSelection();
    if (!s.rangeCount) return;
    // Anker und Fokus statt des ersten Bereichs: Firefox hält mit Strg mehrere Bereiche, es gilt der zuletzt gesetzte
    if (!field.contains(s.anchorNode) || !field.contains(s.focusNode)) return;
    sel = [offsetOf(s.anchorNode, s.anchorOffset), offsetOf(s.focusNode, s.focusOffset)].sort((a, b) => a - b);
  };

  const showSelection = () => {
    if (document.activeElement !== field) return;
    const [a, b] = [point(sel[0]), point(sel[1])];
    document.getSelection().setBaseAndExtent(a[0], a[1], b[0], b[1]);
  };

  const draw = () => {
    if (composing) {
      stale = true;
      return;
    }
    stale = false;
    // Der Umbruch am Schluss hält eine leere letzte Zeile offen; er zählt nicht zum Text
    field.replaceChildren(...runSpans(text, runs, base), document.createElement('br'));
    field.decorate?.(TextRuns.slices(runs, 0, text.length)); // Zusätze nur als Attribute, nie als Text
    showSelection();
  };

  const clampSel = () => {
    sel = sel.map((v) => Math.max(0, Math.min(text.length, v)));
    if (sel[1] < sel[0]) sel = [sel[0], sel[0]];
  };

  const setText = (next) => {
    if (next === text) return;
    runs = TextRuns.map(runs, globalThis.TextOps.diff(text, next, null), text);
    text = next;
    clampSel();
    stale = true;
  };

  const replace = (from, to, insert) => {
    const steps = [];
    if (to > from) steps.push({ p: from, d: to - from });
    if (insert) steps.push({ p: from, i: insert });
    runs = TextRuns.map(runs, steps, text);
    text = text.slice(0, from) + insert + text.slice(to);
    sel = [from + insert.length, from + insert.length];
    draw();
  };

  const typed = () => field.dispatchEvent(new Event('input', { bubbles: true }));
  const clean = (s) => String(s || '').replace(/\r\n?/g, '\n').replace(/\u00a0/g, ' ');

  Object.defineProperties(field, {
    value: {
      get: () => (composing ? field.textContent : text),
      set: (v) => {
        setText(String(v ?? ''));
        draw();
      },
    },
    selectionStart: { get: () => { if (document.activeElement === field) readSelection(); return sel[0]; } },
    selectionEnd: { get: () => { if (document.activeElement === field) readSelection(); return sel[1]; } },
  });

  field.setSelectionRange = (a, b) => {
    sel = [a, Math.max(a, b)];
    clampSel();
    showSelection();
  };
  field.select = () => field.setSelectionRange(0, text.length);
  field.setRangeText = (insert, a, b) => replace(a, b, clean(insert));

  /** Text mit Formatierung zeigen. style: Fett, Kursiv, Unterstrichen, Durchgestrichen des ganzen Elements */
  field.show = (nextText, nextRuns, style) => {
    const same = text === nextText && TextRuns.equal(runs, nextRuns) && JSON.stringify(style) === JSON.stringify(base);
    if (same && !stale) return;
    if (document.activeElement === field && !composing) readSelection();
    text = nextText;
    runs = nextRuns;
    base = style;
    clampSel();
    draw();
  };

  document.addEventListener('selectionchange', () => {
    if (document.activeElement === field && !composing) readSelection();
  });
  // Der Fokus kommt aus der Leiste zurück: Die Markierung steht dort, wo sie war. Ein Klick ins Feld setzt sie danach neu.
  field.addEventListener('focus', showSelection);

  // Der Browser meldet, welchen Bereich er ändern würde (ganze Wörter bei Strg+Rücktaste, Zeichen aus mehreren Einheiten …)
  const target = (e) => {
    const r = e.getTargetRanges?.()[0];
    if (!r || !field.contains(r.startContainer) || !field.contains(r.endContainer)) return null;
    return [offsetOf(r.startContainer, r.startOffset), offsetOf(r.endContainer, r.endOffset)];
  };

  field.addEventListener('beforeinput', (e) => {
    if (composing || e.inputType === 'insertCompositionText' || e.inputType === 'deleteCompositionText') return;
    e.preventDefault();
    readSelection();
    const kind = e.inputType;
    if (kind === 'historyUndo' || kind === 'historyRedo') {
      field.dispatchEvent(new CustomEvent('history', { detail: kind === 'historyUndo' ? -1 : 1 }));
      return;
    }
    let [a, b] = sel;
    let insert = '';
    if (kind === 'insertLineBreak' || kind === 'insertParagraph') insert = '\n';
    else if (kind.startsWith('insert')) insert = clean(e.data ?? e.dataTransfer?.getData('text/plain'));
    else if (!kind.startsWith('delete')) return; // Formatbefehle des Browsers: Das Programm hat eigene
    // Bild in der Zwischenablage und Ähnliches: ohne Text bleibt das Markierte stehen
    if (kind.startsWith('insert') && !insert) return;
    if (kind.startsWith('delete') || kind === 'insertReplacementText' || kind === 'insertFromDrop') {
      const t = target(e);
      if (t && (a === b || kind === 'insertReplacementText' || kind === 'insertFromDrop')) [a, b] = t;
      else if (a === b && kind.startsWith('delete')) {
        if (kind.endsWith('Forward')) b = Math.min(text.length, b + 1);
        else a = Math.max(0, a - 1);
      }
      // Keine halben Zeichenpaare
      if (a > 0 && /[\udc00-\udfff]/.test(text[a] || '') && /[\ud800-\udbff]/.test(text[a - 1])) a--;
      if (b < text.length && /[\udc00-\udfff]/.test(text[b]) && /[\ud800-\udbff]/.test(text[b - 1] || '')) b++;
    }
    if (a === b && !insert) return;
    replace(a, b, insert);
    typed();
  });

  field.addEventListener('compositionstart', () => {
    readSelection();
    composing = true;
  });
  // Läuft vor dem Empfänger in core.js (dieses Feld wird zuerst eingerichtet): Der liest danach schon den fertigen Text
  field.addEventListener('compositionend', () => {
    const next = field.textContent;
    readSelection();
    const caret = sel[1];
    composing = false;
    const steps = globalThis.TextOps.diff(text, next, caret);
    runs = TextRuns.map(runs, steps, text);
    text = next;
    sel = [caret, caret];
    clampSel();
    draw();
  });

  const copy = (e) => {
    if (!holdsClipboard(field)) return false;
    readSelection();
    if (sel[0] === sel[1]) return false;
    e.preventDefault();
    e.clipboardData.setData('text/plain', text.slice(sel[0], sel[1]));
    const rich = clipboardFormat(text, runs, sel[0], sel[1]);
    if (rich) {
      e.clipboardData.setData(RUNS_MIME, rich.own);
      e.clipboardData.setData('text/html', rich.html);
    }
    return true;
  };
  field.addEventListener('copy', copy);
  field.addEventListener('cut', (e) => {
    if (!copy(e)) return;
    field.focus({ preventScroll: true }); // von einem Knopf zurück ins Feld, sonst ginge die Schreibmarke verloren
    replace(sel[0], sel[1], '');
    typed();
  });
  field.addEventListener('dragstart', (e) => e.preventDefault());
}

/* ---------------- Listen ---------------- */

/**
 * Schritte von alten zu neuen Listenzeilen, Zeile für Zeile. Ein einziger Unterschied reichte beim Umnummerieren über alle Punkte
 * hinweg, und die Formatierung dazwischen ginge verloren. Gleiche Punkte erkennt man am Text ohne Zeichen und Nummer.
 */
export function lineSteps(old, next) {
  const { diff } = globalThis.TextOps;
  const body = (l) => listItem(l)?.text ?? l;
  const room = Math.min(old.length, next.length);
  let top = 0, tail = 0;
  while (top < room && body(old[top]) === body(next[top])) top++;
  while (tail < room - top && body(old[old.length - 1 - tail]) === body(next[next.length - 1 - tail])) tail++;
  const starts = [];
  old.reduce((p, l) => (starts.push(p), p + l.length + 1), 0);
  const ops = [];
  const put = (p, from, to) => ops.push(...diff(from, to).map((o) => ({ ...o, p: o.p + p })));
  // Von hinten nach vorn: So gelten die Stellen des alten Textes
  for (let i = 1; i <= tail; i++) put(starts[old.length - i], old[old.length - i], next[next.length - i]);
  const was = old.slice(top, old.length - tail), now = next.slice(top, next.length - tail);
  if (was.length && now.length) {
    // Geteilte oder verbundene Zeile: gemeinsam vergleichen
    put(starts[top], was.join('\n'), now.join('\n'));
  } else if (was.length || now.length) {
    const lines = (was.length ? was : now).join('\n');
    // Ganze Zeilen samt Umbruch: dahinter, in der letzten Zeile davor
    const end = top === old.length - was.length;
    const p = end && top > 0 ? starts[top - 1] + old[top - 1].length : starts[top] ?? 0;
    const text = end && top > 0 ? `\n${lines}` : end ? lines : `${lines}\n`;
    ops.push(was.length ? { p, d: text.length } : { p, i: text });
  }
  for (let i = top - 1; i >= 0; i--) put(starts[i], old[i], next[i]);
  return ops;
}

/* ---------------- Rückgängig im Feld ---------------- */

// Der Verlauf des Browsers übersteht das Neuzeichnen nicht. Jeder Eintrag enthält die Schritte { ops, fmt }, die eine eigene Änderung
// zurücknehmen. Schreiben andere dazwischen, werden sie umgerechnet: So nimmt Rückgängig nur Eigenes zurück.
const JOIN_MS = 800;
const MAX_STEPS = 200;

export class EditHistory {
  constructor(state) {
    Object.assign(this, { past: [], future: [], last: state, at: 0, kind: '', edge: null });
  }

  /** Eigene Änderung ist geschehen. Was kurz hintereinander an derselben Stelle getippt oder gelöscht wird, zählt als ein Schritt. */
  note(state, kind, now = Date.now()) {
    const old = this.last;
    this.last = state;
    if (old.text === state.text && TextRuns.equal(old.runs, state.runs)) return;
    const top = this.past[this.past.length - 1];
    const steps = globalThis.TextOps.diff(old.text, state.text);
    // Nur Anschließendes: Zwei entfernte Stellen in einem Schritt hieße, beim Zurücknehmen auch alles dazwischen zu ersetzen
    const next = steps.length > 0 && (steps[0].p === this.edge || steps[0].p + (steps[0].d || 0) === this.edge);
    const joined = top?.before && next && kind === 'type' && this.kind === 'type' && now - this.at < JOIN_MS;
    const last = steps[steps.length - 1];
    this.edge = last ? last.p + (last.i?.length || 0) : null;
    if (joined) this.past.pop();
    const before = joined ? top.before : old;
    this.past.push({ ...TextRuns.revert(state, before, state), before });
    if (this.past.length > MAX_STEPS) this.past.shift();
    this.future = [];
    this.at = now;
    this.kind = kind;
  }

  /** Andere haben geschrieben oder formatiert: ops sind ihre Schritte, state der Stand danach */
  others(ops, state) {
    for (const list of [this.past, this.future]) {
      let theirs = ops;
      for (let i = list.length - 1; i >= 0; i--) {
        const [own, rest] = globalThis.TextOps.transform(list[i].ops, theirs);
        list[i] = { ops: own, fmt: TextRuns.mapFmt(list[i].fmt, rest) };
        theirs = rest;
      }
    }
    this.last = state;
    this.kind = '';
  }

  /** Schritte für Rückgängig (-1) oder Wiederholen (1); null, wenn es nichts gibt */
  take(dir, cur) {
    const [from, to] = dir < 0 ? [this.past, this.future] : [this.future, this.past];
    this.kind = '';
    while (from.length) {
      const { ops, fmt } = from.pop();
      const next = TextRuns.advance(cur, { ops, fmt });
      // Was andere inzwischen gelöscht haben, lässt nichts mehr übrig: gleich zum nächsten Schritt
      if (next.text === cur.text && TextRuns.equal(next.runs, cur.runs)) continue;
      to.push(TextRuns.revert(next, cur, next));
      this.last = next;
      return { ops, fmt };
    }
    return null;
  }
}
