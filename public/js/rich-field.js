// Eingabefeld für Texte mit einzeln formatierten Wörtern. Es verhält sich nach außen wie ein textarea (value, selectionStart,
// setSelectionRange, setRangeText, Ereignis „input“), damit core.js beide gleich bedienen kann.
// Maßgeblich ist immer der eigene Stand aus Text und Bereichen (text-runs.js), nie das HTML des Feldes: Eingaben werden abgefangen und
// selbst ausgeführt. Nur während einer Silbenkomposition schreibt der Browser hinein; danach wird der Text gelesen und neu gezeichnet.
// Fremdes HTML gelangt so nicht in die Seite, auch nicht über Einfügen oder Hineinziehen.
import { contrastText } from './util.js';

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
    const r = s.getRangeAt(0);
    if (!field.contains(r.startContainer) || !field.contains(r.endContainer)) return;
    sel = [offsetOf(r.startContainer, r.startOffset), offsetOf(r.endContainer, r.endOffset)];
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
    readSelection();
    if (sel[0] === sel[1]) return false;
    e.preventDefault();
    e.clipboardData.setData('text/plain', text.slice(sel[0], sel[1]));
    return true;
  };
  field.addEventListener('copy', copy);
  field.addEventListener('cut', (e) => {
    if (!copy(e)) return;
    replace(sel[0], sel[1], '');
    typed();
  });
  field.addEventListener('dragstart', (e) => e.preventDefault());
}

/* ---------------- Rückgängig im Feld ---------------- */

// Der Verlauf des Browsers übersteht das Neuzeichnen nicht. Jeder Schritt merkt sich den Stand davor und danach; zurückgenommen wird
// nur der eigene Unterschied, was andere inzwischen geschrieben oder formatiert haben, bleibt (TextRuns.revert).
const JOIN_MS = 800;
const MAX_STEPS = 200;

export class EditHistory {
  constructor(state) {
    Object.assign(this, { past: [], future: [], last: state, at: 0, kind: '' });
  }

  /** Eigene Änderung ist geschehen. kind: Gleiche Art kurz hintereinander zählt als ein Schritt. */
  note(state, kind, now = Date.now()) {
    const before = this.last;
    this.last = state;
    if (before.text === state.text && TextRuns.equal(before.runs, state.runs)) return;
    const top = this.past[this.past.length - 1];
    if (top && kind === 'type' && this.kind === 'type' && now - this.at < JOIN_MS) top.after = state;
    else this.past.push({ before, after: state });
    if (this.past.length > MAX_STEPS) this.past.shift();
    this.future = [];
    this.at = now;
    this.kind = kind;
  }

  /** Änderung anderer: gehört zu keinem eigenen Schritt */
  others(state) {
    this.last = state;
    this.kind = '';
  }

  /** Schritte für Rückgängig (-1) oder Wiederholen (1); null, wenn es nichts gibt */
  take(dir, cur) {
    const step = (dir < 0 ? this.past : this.future).pop();
    if (!step) return null;
    (dir < 0 ? this.future : this.past).push(step);
    this.kind = '';
    return dir < 0 ? TextRuns.revert(step.after, step.before, cur) : TextRuns.revert(step.before, step.after, cur);
  }
}
