// Dokumente auf dem Board lesen und bearbeiten. Auf dem Board liegt nur eine Karte mit Titel und Anfang, den ganzen Text holt erst diese Ansicht.
// Gespeichert wird kurz nach dem Tippen auf Grundlage des letzten bekannten Standes (rev). Hat inzwischen jemand anderes gespeichert, holt der
// Browser dessen Text und überträgt die eigenen Schritte darauf (note-state.js). Vom neuen Stand erfährt er über docRev am Element.
// Aufbau des Textes: doc-format.js. Beim Lesen entstehen nur eigene Knoten, fremdes HTML gibt es nirgends.
import { T, LOCALE } from './i18n.js';
import { h, composing, api, modal, toast, confirmDialog, ICONS, idleHooks } from './util.js';
import { app, getEl, act, updateEl, makeElement, isLocked, textOpen, offerLost } from './core.js';
import { placeElements } from './ui.js';
import { setupRichField, runStyle, EditHistory } from './rich-field.js';
import { runsFromClipboard } from './paste-format.js';
import { download, safeName } from './exporter.js';
import { safeLink } from './render.js';
import { NoteState } from './note-state.js';

const { TextOps, TextRuns, DocFormat } = globalThis;
const MAX = DocFormat.MAX_TEXT;
const RETRY_MS = 5000;
const FORMATS = [['b', T('Fett'), 'bold'], ['i', T('Kursiv'), 'italic'], ['u', T('Unterstrichen'), 'underline'], ['x', T('Durchgestrichen'), 'strike']];
const KINDS = [['h1', T('Überschrift 1'), 'H1'], ['h2', T('Überschrift 2'), 'H2'], ['h3', T('Überschrift 3'), 'H3'], ['bullet', T('Aufzählung'), '•'], ['number', T('Nummerierte Liste'), '1.'], ['task', T('Liste zum Abhaken'), '☑'], ['quote', T('Zitat'), '❝']];

const open = new Map(); // Kennung -> Sitzung; bleibt nach dem Schließen, bis alles gespeichert ist
let shown = null;

const mayWrite = (id) => {
  const el = getEl(id);
  return !!el && !el.hidden && ['editor', 'owner'].includes(app.role) && !app.viewOnly && (!isLocked(el) || textOpen(el));
};

/* ---------------- Stand und Abgleich ---------------- */

class DocSession {
  constructor(id) {
    Object.assign(this, { id, note: new NoteState(), busy: false, failed: '', gone: false, timer: null, misses: 0, nameless: false, asking: false, could: mayWrite(id), pause: 0, view: null });
    this.history = new EditHistory(this.note.cur);
  }

  get url() {
    return `/api/boards/${encodeURIComponent(app.boardId)}/docs/${encodeURIComponent(this.id)}`;
  }

  // Neu angelegt oder kopiert: Erst wenn der Server das Element kennt, gibt es dort einen Inhalt
  get ready() {
    return getEl(this.id)?.docRef === `${app.boardId}/${this.id}`;
  }

  get stale() {
    return this.ready && (this.note.rev < 0 || (getEl(this.id).docRev || 0) > this.note.rev);
  }

  edit(ops, next, kind) {
    if (!this.note.dirty) this.nameless = false; // alles davor ist gespeichert
    this.note.edit(ops, next);
    this.history.note(this.note.cur, kind);
    this.touched();
  }

  step(dir) {
    const s = this.history.take(dir, this.note.cur);
    if (!s) return null;
    if (!this.note.dirty) this.nameless = false;
    this.note.edit(s.ops, TextRuns.advance(this.note.cur, s));
    this.touched();
    return s.ops;
  }

  touched() {
    if (app.sync?.incognito) this.nameless = true;
    this.failed = '';
    this.view?.paint();
    this.save();
  }

  // Lange Texte seltener: Jede Speicherung überträgt den ganzen Text
  save(ms = 700 + this.note.cur.text.length / 40) {
    clearTimeout(this.timer);
    this.timer = setTimeout(() => this.put(), ms);
    this.view?.tell();
  }

  retry(ms = RETRY_MS) {
    clearTimeout(this.timer);
    this.timer = setTimeout(() => (this.note.dirty && !this.note.open.length ? this.put() : this.load()), ms);
  }

  take(server) {
    const first = this.note.rev < 0, { text, runs } = this.note.cur;
    const theirs = this.note.take(server);
    if (first) this.history = new EditHistory(this.note.cur);
    if (first || !theirs || (!theirs.length && text === this.note.cur.text && TextRuns.equal(runs, this.note.cur.runs))) return;
    this.history.others(theirs, this.note.cur);
    this.view?.paint(theirs);
  }

  async load() {
    if (this.busy || this.gone || this.view?.composing) return;
    this.busy = true;
    const first = this.note.rev < 0;
    try {
      // Nach einer verlorenen Antwort sagt der Server, ob die eigene Speicherung angekommen ist
      const tags = this.note.open.join(',');
      this.take(await api(this.url + (tags ? `?saved=${encodeURIComponent(tags)}` : ''), { quiet: true }));
      this.failed = '';
      this.misses = 0;
    } catch (e) {
      this.pause = Date.now() + RETRY_MS; // nicht bei jedem Zeichnen des Boards erneut
      // Kennt der Server das Element noch nicht (eben zurückgeholt), hilft ein weiterer Versuch
      if (e.status === 404 && getEl(this.id) && ++this.misses < 4) this.retry(1000);
      else if (e.status === 404) this.gone = true;
      else if (!(e.status >= 400 && e.status < 500) || e.status === 429) this.retry();
      if (first && e.status !== 404) this.failed = e.message;
    } finally {
      this.busy = false;
    }
    if (first) this.view?.build();
    if (this.note.dirty && !this.gone) this.save();
    else this.settle();
  }

  async put() {
    clearTimeout(this.timer);
    if (this.note.rev < 0 || this.gone || this.asking || this.view?.composing) return;
    if (this.busy) return void this.save();
    if (!this.note.dirty) return this.settle();
    if (!mayWrite(this.id) || this.note.cur.text.length > MAX) return void this.view?.tell();
    this.busy = true;
    // Reiner Zufall und nicht uid(): Deren Ende ließe sich einer Person zuordnen
    const tag = [...crypto.getRandomValues(new Uint8Array(12))].map((x) => x.toString(16).padStart(2, '0')).join('');
    const { rev } = this.note, { text, runs } = this.note.send(tag);
    this.view?.tell();
    let again = false;
    try {
      const r = await api(this.url, { method: 'PUT', quiet: true, body: { text, runs, rev, tag, ...(this.nameless ? { incognito: true } : {}) } });
      this.failed = '';
      this.misses = 0;
      this.take({ ...r, saved: tag }); // hat der Server etwas bereinigt, gilt sein Stand
      if (!this.note.dirty && !app.sync?.incognito) this.nameless = false;
    } catch (e) {
      if (e.status >= 400 && e.status < 500) this.note.refused(tag); // sicher nicht angekommen; sonst klärt es der nächste Abruf
      if (e.code === 'notes_changed') again = true;
      else if (e.code === 'incognito_over') this.askName();
      // Liegt es (wieder) auf dem Board, war der Server nur noch nicht so weit
      else if (e.code === 'doc_gone') this.gone = !getEl(this.id) || ++this.misses >= 4;
      else {
        this.failed = e.message;
        // Die Eingabe bleibt stehen und geht mit der nächsten Änderung oder nach dem Ende der Sperre erneut hinaus
        if (!e.status || e.status >= 500 || e.status === 429 || e.code === 'edit_lock') this.retry();
      }
    } finally {
      this.busy = false;
    }
    if (again || this.stale) return this.load();
    if (this.note.dirty && !this.failed && !this.asking && !this.gone) this.save();
    else this.settle();
    return undefined;
  }

  // Zu spät angekommen: weder still mit Namen übernehmen noch still verwerfen
  async askName() {
    this.asking = true;
    const keep = await confirmDialog(T('Inkognito-Modus beendet'), T('Deine letzten Änderungen am Dokument sind noch nicht gespeichert und lassen sich nicht mehr ohne Namen übernehmen. Mit deinem Namen speichern? Sonst werden sie verworfen.'), T('Mit meinem Namen speichern'));
    this.asking = this.nameless = false;
    if (keep) return this.put();
    this.note = new NoteState();
    return this.load();
  }

  settle() {
    this.view?.tell();
    if (!this.view && (!this.note.dirty || this.gone)) {
      clearTimeout(this.timer);
      if (open.get(this.id) !== this) return;
      open.delete(this.id);
      // Auch nach dem Schließen der Ansicht. Privates anderer bietet es nicht noch einmal an
      if (this.note.dirty && !getEl(this.id)?.hidden && this.note.cur.text.trim()) offerLost(this.note.cur.text, 'gone');
    }
  }
}

/* ---------------- Lesen ---------------- */

/** Text als Knoten. onCheck(Stelle im Text, an) schaltet einen Punkt um; heads sammelt die Überschriften in ihrer Reihenfolge */
function readable(doc, text, runs, { onCheck = null, heads = [] } = {}) {
  const root = doc.createDocumentFragment(), lists = [];
  let block = null, code = null, gap = false;
  const make = (tag, cls) => {
    const n = doc.createElement(tag);
    if (cls) n.className = cls;
    return n;
  };
  const inline = (node, l) => {
    for (const r of DocFormat.spans(text, runs, l)) {
      const href = r.l && safeLink(r.l), n = make(href ? 'a' : r.code ? 'code' : 'span');
      n.textContent = text.slice(r.s, r.e);
      Object.assign(n.style, runStyle(r, {}));
      if (l.kind === 'heading' && !r.b) n.style.fontWeight = '';
      if (href) {
        n.href = href;
        n.rel = 'noopener noreferrer';
        n.onclick = (e) => {
          e.preventDefault();
          app.emit('openWordLink', href);
        };
      }
      node.append(n);
    }
    return node;
  };
  const add = (n) => {
    if (gap) n.classList.add('gap');
    gap = false;
    root.append(n);
    return n;
  };
  for (const l of DocFormat.lines(text)) {
    if (l.kind === 'fence') {
      if (code) code = null;
      else {
        const pre = add(make('pre'));
        code = pre.appendChild(make('code'));
        lists.length = 0;
        block = null;
      }
      continue;
    }
    if (l.kind === 'code') {
      code.append(`${text.slice(l.s, l.e)}\n`);
      continue;
    }
    if (['bullet', 'number', 'task'].includes(l.kind)) {
      block = null;
      const tag = l.kind === 'number' ? 'ol' : 'ul';
      while (lists.length && (lists.at(-1).level > l.level || (lists.at(-1).level === l.level && lists.at(-1).kind !== l.kind))) lists.pop();
      let top = lists.at(-1);
      if (!top || top.level < l.level) {
        const node = make(tag, l.kind === 'task' ? 'tasks' : '');
        if (top?.last) top.last.append(node);
        else add(node);
        lists.push(top = { level: l.level, kind: l.kind, node, last: null });
      }
      const li = make('li');
      if (l.kind === 'number') li.value = l.no;
      if (l.kind === 'task') {
        const box = make('input');
        box.type = 'checkbox';
        box.checked = l.done;
        box.disabled = !onCheck;
        box.dataset.box = String(l.box);
        box.setAttribute('aria-label', text.slice(l.from, l.e).trim() || T('Punkt ohne Text'));
        if (onCheck) box.onchange = () => onCheck(l.box, box.checked);
        li.append(box, inline(make('span', l.done ? 'done' : ''), l));
      } else inline(li, l);
      top.node.append(li);
      top.last = li;
      continue;
    }
    lists.length = 0;
    if (l.kind === 'quote') {
      block = block || add(make('blockquote'));
      block.append(inline(make('p'), l));
      continue;
    }
    block = null;
    if (l.kind === 'rule') add(make('hr'));
    else if (l.kind === 'heading') {
      const n = inline(add(make(`h${l.level + 2}`)), l); // darüber steht der Titel des Dokuments
      n.tabIndex = -1;
      if (n.textContent.trim()) heads.push(n);
    } else if (l.e > l.s && text.slice(l.s, l.e).trim()) inline(add(make('p')), l);
    else gap = true;
  }
  return root;
}

/* ---------------- Ausgeben ---------------- */

const titleOf = (id) => getEl(id)?.title || T('Dokument ohne Titel');
function saveMarkdown(s) {
  if (!app.canCopy) return;
  const { text, runs } = s.note.cur, title = getEl(s.id)?.title;
  const md = (title ? `# ${title.replace(/([\\`*_[\]<~])/g, '\\$1')}\n\n` : '') + DocFormat.toMarkdown(text, runs);
  download(`${safeName(title || T('Dokument'))}.md`, new Blob([md], { type: 'text/markdown;charset=utf-8' }));
}

// Wie bei den Notizen zum Board: Das Druckfenster des Browsers schreibt die PDF-Datei
const PRINT_CSS = { h3: 'font-size:20px;margin:18px 0 6px', h4: 'font-size:17px;margin:14px 0 4px', h5: 'font-size:15px;margin:12px 0 4px', p: 'margin:0', ul: 'margin:4px 0;padding-left:26px', ol: 'margin:4px 0;padding-left:26px', blockquote: 'margin:6px 0;padding-left:12px;border-left:3px solid #aaa', pre: 'white-space:pre-wrap;background:#f1f3f5;padding:8px', code: 'font-family:monospace' };
function print(s) {
  if (!app.canCopy) return;
  const win = window.open('', '_blank');
  if (!win) return void toast(T('Der Browser hat das Fenster blockiert. Erlaube Pop-ups für diese Seite.'), 6000);
  const doc = win.document, title = doc.createElement('h1'), body = doc.createElement('div');
  doc.title = title.textContent = titleOf(s.id);
  title.style.fontSize = '26px';
  body.append(readable(doc, s.note.cur.text, s.note.cur.runs));
  for (const [tag, css] of Object.entries(PRINT_CSS)) for (const n of body.querySelectorAll(tag)) n.style.cssText = css;
  for (const n of body.querySelectorAll('.gap')) n.style.marginTop = '12px';
  for (const n of body.querySelectorAll('.tasks')) n.style.listStyle = 'none';
  doc.body.style.cssText = 'font-family:sans-serif;max-width:800px;margin:24px auto;line-height:1.5;overflow-wrap:anywhere;print-color-adjust:exact;-webkit-print-color-adjust:exact';
  doc.body.append(title, body);
  setTimeout(() => win.print(), 300);
}

/* ---------------- Ansicht ---------------- */

class DocView {
  constructor(session) {
    this.s = session;
    this.composing = false;
    this.writing = false;
    this.root = h('div', { class: 'doc-view' });
    this.state = h('span', { class: 'muted small', role: 'status', id: 'doc-state' });
    this.dialog = modal(T('Dokument'), this.root, { wide: true, onClose: () => this.closed() });
    this.dialog.box.classList.add('doc-modal');
    this.build();
  }

  closed() {
    if (this.field) this.typed();
    if (this.title) this.rename(); // „change“ kommt beim Entfernen des Feldes nicht
    this.s.view = null;
    if (shown === this.s) shown = null;
    if (this.s.note.dirty) {
      this.s.put();
      if (!this.s.gone && (this.s.failed || !mayWrite(this.s.id) || this.s.note.cur.text.length > MAX)) toast(T('Dein Text in diesem Dokument ist noch nicht gespeichert. Öffne es noch einmal, um ihn zu sehen oder zu kopieren.'), 7000);
    }
    this.s.settle();
  }

  build() {
    const { s } = this;
    if (s.note.rev < 0) {
      this.root.replaceChildren(h('p', { class: 'muted pad', role: s.failed || s.gone ? 'alert' : 'status' }, s.gone ? T('Dieses Dokument gibt es hier nicht (mehr).') : s.failed || T('Wird geladen …')));
      return;
    }
    const writes = mayWrite(s.id), el = getEl(s.id);
    if (this.canWrite === undefined) this.writing = writes && !s.note.cur.text;
    // Nach einer Sperre geht es an derselben Stelle weiter
    if (!writes && this.field) this.before = [this.field.selectionStart, this.field.selectionEnd];
    const back = writes ? this.before : null;
    if (back) this.before = null;
    this.canWrite = writes;
    this.writing = writes && (this.writing || !!back);
    this.title = h('input', { type: 'text', id: 'doc-title', class: 'doc-title', maxlength: 300, value: el?.title || '', placeholder: T('Dokument ohne Titel'), 'aria-label': T('Titel des Dokuments'), readonly: !writes, oninput: () => (this.renaming = true), onchange: () => this.rename() });
    this.renaming = false;
    const mode = writes ? h('button', { type: 'button', class: 'btn small', id: 'doc-mode', onclick: () => this.turn() }) : null;
    this.mode = mode;
    const button = (id, icon, label, onclick) => h('button', { type: 'button', class: 'btn small', id, onclick }, h('span', { html: ICONS[icon] }), label);
    this.tools = h('div', { class: 'doc-tools', role: 'toolbar', 'aria-label': T('Formatierung') });
    this.main = h('div', { class: 'doc-main' });
    this.nav = h('nav', { class: 'doc-outline', 'aria-label': T('Gliederung') });
    this.root.replaceChildren(
      h('div', { class: 'doc-head' }, this.title, mode, writes ? button('doc-import', 'upload', T('Markdown einfügen …'), () => this.askMarkdown()) : null,
        app.canCopy ? [button('doc-export', 'download', T('Als Markdown'), () => saveMarkdown(s)), button('doc-print', 'present', T('Als PDF drucken'), () => print(s))] : null),
      this.tools, h('div', { class: 'doc-body' }, this.nav, this.main), h('div', { class: 'doc-foot' }, this.state));
    this.fill();
    if (back) this.field.setSelectionRange(...back);
    // Ein Dialog darüber, etwa „Markdown einfügen“, behält den Fokus
    if (![...document.querySelectorAll('.modal-back')].pop()?.contains(this.root)) return;
    if (writes && !el?.title && !s.note.cur.text) this.title.focus();
    else (this.field || this.reading).focus({ preventScroll: true });
  }

  fill() {
    const { s } = this;
    if (this.mode) this.mode.textContent = this.writing ? T('Lesen') : T('Bearbeiten');
    this.tools.classList.toggle('hidden', !this.writing);
    this.field = this.reading = null;
    if (this.writing) {
      this.tools.replaceChildren(...this.buttons());
      this.field = this.makeField();
      this.main.replaceChildren(this.field);
    } else {
      this.reading = h('div', { class: 'doc-text', id: 'doc-read', tabindex: '0', role: 'document', 'aria-label': T('Text des Dokuments') });
      this.main.replaceChildren(this.reading);
    }
    this.sig = null;
    this.paint();
    s.view = this;
  }

  turn() {
    if (this.field) this.typed();
    this.writing = !this.writing && mayWrite(this.s.id);
    this.fill();
    (this.field || this.reading).focus({ preventScroll: true });
  }

  /** Stand zeigen. theirs: Schritte anderer; die Schreibmarke bleibt an ihrer Stelle im Text */
  paint(theirs = null) {
    if (!this.main) return;
    const { text, runs } = this.s.note.cur;
    if (this.field) {
      const caret = theirs?.length ? [this.field.selectionStart, this.field.selectionEnd] : null;
      this.field.show(text, runs, {});
      // Auch ohne Fokus, etwa bei offenem Dialog: Das Markierte bleibt dasselbe
      if (caret) this.field.setSelectionRange(...this.moved(caret, theirs));
    } else {
      if (this.before && theirs?.length) this.before = this.moved(this.before, theirs);
      const top = this.main.scrollTop, box = document.activeElement?.dataset?.box;
      this.heads = [];
      const write = mayWrite(this.s.id);
      this.reading.replaceChildren(text ? readable(document, text, runs, { heads: this.heads, onCheck: write ? (p, on) => this.check(p, on) : null }) : h('p', { class: 'muted' }, T('Hier steht noch nichts.')));
      this.main.scrollTop = top;
      if (box) this.reading.querySelector(`[data-box="${box}"]`)?.focus({ preventScroll: true });
    }
    this.outline();
    this.tell();
  }

  // Was jemand genau vor die Markierung schreibt, gehört nicht dazu
  moved([a, b], theirs) {
    return [TextOps.mapPos(a, theirs, b > a), TextOps.mapPos(b, theirs)];
  }

  outline() {
    const list = DocFormat.outline(this.s.note.cur.text), sig = JSON.stringify(list.map((x) => [x.level, x.text]));
    this.list = list;
    if (sig === this.sig) return;
    this.sig = sig;
    this.nav.classList.toggle('hidden', !list.length);
    this.nav.replaceChildren(h('div', { class: 'label' }, T('Gliederung')), h('ul', {}, list.map((x, i) => h('li', { class: `level-${x.level}` }, h('button', { type: 'button', class: 'doc-jump', onclick: () => this.jump(i) }, x.text.slice(0, 200))))));
  }

  jump(i) {
    if (!this.field) {
      const n = this.heads?.[i];
      n?.scrollIntoView({ block: 'start' });
      return void n?.focus({ preventScroll: true });
    }
    const { s, text } = this.list[i] || {};
    if (s === undefined) return;
    this.field.focus({ preventScroll: true });
    this.field.setSelectionRange(s, s + text.length);
    const r = document.getSelection().rangeCount ? document.getSelection().getRangeAt(0).getBoundingClientRect() : null;
    if (r?.height) this.main.scrollTop += r.top - this.main.getBoundingClientRect().top - 12;
    this.field.setSelectionRange(s, s);
  }

  tell() {
    const { s } = this, { length } = s.note.cur.text, n = (x) => x.toLocaleString(LOCALE);
    const text = s.gone ? T('Dieses Dokument wurde gelöscht oder ist für dich nicht mehr zugänglich. Kopiere, was du noch brauchst.')
      : s.note.dirty && !mayWrite(s.id) ? T('Nicht gespeichert: Du darfst dieses Dokument gerade nicht ändern. Kopiere, was du noch brauchst.')
      : s.failed || (length > MAX ? T`Zu lang: ${n(length)} von ${n(MAX)} Zeichen. Nicht gespeichert.` : s.busy || s.note.dirty ? T('Wird gespeichert …') : this.canWrite ? T('Gespeichert') : '');
    if (this.state.textContent !== text) this.state.textContent = text;
  }

  rename() {
    if (!this.renaming) return;
    this.renaming = false;
    const title = this.title.value.replace(/\s+/g, ' ').trim(), el = getEl(this.s.id);
    if (!el || !mayWrite(this.s.id) || title === (el.title || '')) return;
    act(() => updateEl(this.s.id, { title }));
    this.title.defaultValue = this.title.value; // steht jetzt am Element
  }

  check(p, on) {
    const { text } = this.s.note.cur;
    if (!mayWrite(this.s.id) || !/[ xX]/.test(text[p] || '')) return;
    this.apply([{ p, d: 1 }, { p, i: on ? 'x' : ' ' }], 'check');
  }

  apply(ops, kind) {
    const { text, runs } = this.s.note.cur;
    if (ops.length) this.s.edit(ops, { text: TextOps.apply(text, ops), runs: TextRuns.map(runs, ops, text) }, kind);
  }

  /* ---- Feld ---- */

  typed() {
    if (this.composing || !this.field) return;
    const { cur } = this.s.note, text = this.field.value, ops = TextOps.diff(cur.text, text, this.field.selectionStart);
    if (ops.length) this.s.edit(ops, { text, runs: TextRuns.map(cur.runs, ops, cur.text) }, 'type');
  }

  undo(dir) {
    const ops = this.s.step(dir), last = ops?.at(-1);
    if (last && this.field) this.field.setSelectionRange(last.p + (last.i?.length || 0), last.p + (last.i?.length || 0));
  }

  makeField() {
    const field = h('div', { id: 'doc-field', class: 'doc-text doc-field', contenteditable: 'true', role: 'textbox', 'aria-multiline': 'true', 'aria-label': T('Text des Dokuments'), spellcheck: 'true' });
    setupRichField(field);
    field.addEventListener('compositionstart', () => (this.composing = true));
    field.addEventListener('compositionend', () => {
      this.composing = false;
      this.typed();
      if (this.s.stale) this.s.load();
    });
    field.addEventListener('input', () => this.typed());
    field.addEventListener('history', (e) => this.undo(e.detail));
    field.addEventListener('keydown', (e) => {
      if (e.key === 'Escape' || e.key === 'Tab') return; // Schließen und Weitergehen wie in jedem Dialog
      e.stopPropagation();
      if (e.key === 'Enter' && !e.shiftKey && !e.ctrlKey && !e.metaKey && !e.altKey && !composing(e) && field.selectionStart === field.selectionEnd) {
        const ops = DocFormat.enter(this.s.note.cur.text, field.selectionStart);
        if (!ops) return;
        e.preventDefault();
        const last = ops.at(-1), at = last.p + (last.i?.length || 0);
        this.apply(ops, 'enter');
        return void field.setSelectionRange(at, at);
      }
      if (!(e.ctrlKey || e.metaKey) || e.altKey) return;
      const key = e.key.toLowerCase();
      const run = key === 'z' ? () => this.undo(e.shiftKey ? 1 : -1) : key === 'y' ? () => this.undo(1) : ['b', 'i', 'u'].includes(key) ? () => this.toggle(key) : key === 'k' ? () => this.askLink() : null;
      if (!run) return;
      e.preventDefault();
      run();
    });
    // Formatierung aus der Zwischenablage kommt mit, den Text allein fügt das Feld selbst ein
    field.addEventListener('paste', (e) => {
      if (document.activeElement !== field) return; // Firefox meldet es auch dem verlassenen Feld
      const text = e.clipboardData?.getData('text/plain').replace(/\r\n?/g, '\n').replace(/\u00a0/g, ' ');
      const runs = text ? DocFormat.cleanRuns(runsFromClipboard(e.clipboardData, text), text.length, Infinity) : [];
      if (!runs.length) return;
      e.preventDefault();
      this.insert(text, runs);
    });
    field.addEventListener('click', (e) => {
      if (!e.ctrlKey && !e.metaKey) return;
      const at = field.selectionStart, r = this.s.note.cur.runs.find((x) => x.l && x.s <= at && at <= x.e);
      if (r) app.emit('openWordLink', r.l);
    });
    return field;
  }

  insert(text, runs) {
    const a = this.field.selectionStart, b = this.field.selectionEnd, { cur } = this.s.note;
    if (cur.text.length - (b - a) + text.length > MAX) return void toast(T`Das wäre zu lang: Ein Dokument fasst ${MAX.toLocaleString(LOCALE)} Zeichen.`, 5000);
    const ops = [...(b > a ? [{ p: a, d: b - a }] : []), { p: a, i: text }];
    // Zuerst ohne Formatierung: Sonst erbte das Eingefügte die der Umgebung, etwa deren Link
    const fmt = [{ p: a, n: text.length, set: Object.fromEntries(DocFormat.FORMATS.map((k) => [k, null])) }, ...runs.map(({ s, e, ...set }) => ({ p: a + s, n: e - s, set }))];
    this.s.edit(ops, TextRuns.advance(cur, { ops, fmt }), 'paste');
    return void this.field.setSelectionRange(a + text.length, a + text.length);
  }

  /* ---- Werkzeuge ---- */

  buttons() {
    const tool = (title, content, onclick, data = {}) => h('button', { type: 'button', class: 'icon-btn', title, 'aria-label': title, onpointerdown: (e) => e.preventDefault(), onclick, ...(ICONS[content] ? { html: ICONS[content] } : {}), ...data }, ICONS[content] ? null : content);
    return [
      ...KINDS.map(([k, title, sign]) => tool(title, sign, () => this.lines((t, a, b) => DocFormat.setKind(t, a, b, k)), { 'data-kind': k })),
      tool(T('Weniger einrücken'), 'chevLeft', () => this.lines((t, a, b) => DocFormat.indent(t, a, b, -1))),
      tool(T('Weiter einrücken'), 'chevRight', () => this.lines((t, a, b) => DocFormat.indent(t, a, b, 1))),
      ...FORMATS.map(([k, title, icon]) => tool(title, icon, () => this.toggle(k), { 'data-format': k })),
      tool(T('Code'), 'code', () => this.code(), { 'data-format': 'code' }),
      tool(T('Link (Strg+K)'), 'link', () => this.askLink(), { 'data-format': 'l' }),
    ];
  }

  marked() {
    const a = this.field.selectionStart, b = this.field.selectionEnd;
    if (b > a) return [a, b];
    toast(T('Markiere zuerst die Wörter im Text.'));
    return null;
  }

  lines(change) {
    const a = this.field.selectionStart, b = this.field.selectionEnd, ops = change(this.s.note.cur.text, a, b);
    this.apply(ops, 'lines');
    this.field.focus({ preventScroll: true });
    this.field.setSelectionRange(TextOps.mapPos(a, ops, true), TextOps.mapPos(b, ops, true));
  }

  format(set, m) {
    const { text, runs } = this.s.note.cur;
    this.s.edit([], { text, runs: TextRuns.format(runs, [{ p: m[0], n: m[1] - m[0], set }], text.length) }, 'format');
    this.field.focus({ preventScroll: true });
  }

  toggle(key) {
    const m = this.marked();
    if (m) this.format({ [key]: TextRuns.slices(this.s.note.cur.runs, ...m).every((r) => r[key] === true) ? null : true }, m);
  }

  // Code steht zwischen `…`: Die Zeichen gehören zum Text
  code() {
    const m = this.marked(), { text } = this.s.note.cur;
    if (!m) return;
    const [a, b] = m;
    if (/[`\n]/.test(text.slice(a, b))) return void toast(T('Code im Text geht nur innerhalb einer Zeile. Für ganze Zeilen schreibst du ``` darüber und darunter.'), 6000);
    const on = text[a - 1] === '`' && text[b] === '`';
    this.apply(on ? [{ p: b, d: 1 }, { p: a - 1, d: 1 }] : [{ p: b, i: '`' }, { p: a, i: '`' }], 'format');
    this.field.focus({ preventScroll: true });
    this.field.setSelectionRange(a + (on ? -1 : 1), b + (on ? -1 : 1));
  }

  askLink() {
    const m = this.marked();
    if (!m) return;
    const before = this.s.note.cur, now = TextRuns.slices(before.runs, ...m).find((r) => r.l)?.l || '';
    const address = h('input', { type: 'text', inputmode: 'url', value: now || 'https://' });
    const done = (l) => {
      dialog.close();
      // Hat inzwischen jemand anderes geschrieben, stünden die Stellen woanders
      if (this.s.note.cur.text !== before.text || !this.field) return void toast(T('Der Text hat sich inzwischen geändert. Bitte noch einmal markieren.'), 5000);
      this.format({ l }, m);
      return void this.field.setSelectionRange(...m);
    };
    const dialog = modal(T('Link für markierte Wörter'), h('form', { class: 'form', onsubmit: (e) => {
      e.preventDefault();
      const v = address.value.trim();
      if (!v || v === 'https://') return done(null);
      const href = safeLink(v);
      if (!TextRuns.validValue('l', href)) return toast(T('Bitte eine gültige http(s)-Adresse angeben'));
      return done(href);
    } },
    h('label', {}, T('Adresse (leer lassen zum Entfernen)'), address),
    h('div', { class: 'form-actions' }, h('button', { type: 'button', class: 'btn', onclick: () => dialog.close() }, T('Abbrechen')), h('button', { type: 'submit', class: 'btn primary' }, T('OK')))), { onClose: () => this.field?.focus({ preventScroll: true }) });
    address.select();
  }

  askMarkdown() {
    if (!mayWrite(this.s.id)) return;
    const area = h('textarea', { id: 'doc-markdown', rows: 14, spellcheck: 'false' });
    const pick = h('input', { type: 'file', accept: '.md,.markdown,.txt,text/markdown,text/plain', onchange: async () => {
      const text = await readText(pick.files[0]);
      if (text !== null) area.value = text;
    } });
    const dialog = modal(T('Markdown einfügen'), h('form', { class: 'form', onsubmit: (e) => {
      e.preventDefault();
      const { text, runs } = DocFormat.fromMarkdown(area.value);
      // Vor dem Schließen prüfen: Im Feld Bearbeitetes gäbe es sonst nicht mehr. 1: Umbruch davor
      const marked = this.field ? this.field.selectionEnd - this.field.selectionStart : 0;
      if (this.s.note.cur.text.length - marked + 1 + text.length > MAX) return void toast(T`Das wäre zu lang: Ein Dokument fasst ${MAX.toLocaleString(LOCALE)} Zeichen.`, 5000);
      if (text && !mayWrite(this.s.id)) return void toast(T('Das Bearbeiten ist gerade gesperrt. Deine Eingabe bleibt im Dialog stehen.'), 6000);
      dialog.close();
      if (!text) return;
      if (!this.field) {
        this.writing = true;
        this.fill();
        this.field.setSelectionRange(this.s.note.cur.text.length, this.s.note.cur.text.length);
      }
      this.field.focus({ preventScroll: true });
      const at = this.field.selectionStart, line = at > 0 && this.s.note.cur.text[at - 1] !== '\n' ? '\n' : '';
      this.insert(line + text, runs.map((r) => ({ ...r, s: r.s + line.length, e: r.e + line.length })));
    } },
    h('label', {}, T('Text mit Markdown-Zeichen'), area), h('label', {}, T('Oder aus einer Datei'), pick),
    h('p', { class: 'muted small' }, T('Der Text kommt an die Schreibmarke. Bilder, Tabellen und HTML gibt es in Dokumenten nicht, sie bleiben als Text stehen.')),
    h('div', { class: 'form-actions' }, h('button', { type: 'button', class: 'btn', onclick: () => dialog.close() }, T('Abbrechen')), h('button', { type: 'submit', class: 'btn primary' }, T('Einfügen')))), { onClose: () => (this.field || this.reading)?.focus({ preventScroll: true }) });
  }
}

/* ---------------- Öffnen und Mitverfolgen ---------------- */

async function readText(file) {
  if (!file) return null;
  if (file.size > 1024 * 1024) {
    toast(T('Diese Datei ist zu groß.'));
    return null;
  }
  return (await file.text()).replace(/^\ufeff/, '');
}

app.on('openDoc', (id) => {
  const el = getEl(id);
  if (!el || el.type !== 'doc' || el.hidden || shown?.id === id) return;
  shown?.view?.dialog.close();
  let s = open.get(id);
  if (!s || s.gone) open.set(id, s = new DocSession(id));
  shown = s;
  s.view = new DocView(s);
  if (s.stale) s.load();
});

// Hinweise auf neue Stände kommen mit dem Element. Gelöschtes und Verborgenes schließt sich, solange nichts Eigenes offen ist.
app.on('render', () => {
  for (const s of open.values()) {
    const el = getEl(s.id), { view } = s;
    if (!el || el.hidden) {
      s.away = true;
      if (s.note.dirty && !el?.hidden) {
        s.gone = true;
        s.settle();
      } else {
        s.gone = true;
        if (view) {
          view.field = null;
          view.dialog.close();
          toast(T('Dieses Dokument gibt es hier nicht (mehr).'));
        } else s.settle();
      }
      continue;
    }
    // Zurückgeholt: Weiter geht es mit dem Stand des Servers und dem, was hier noch offen ist
    if (s.away) {
      Object.assign(s, { away: false, gone: false, misses: 0 });
      s.load();
      view?.tell();
    }
    if (s.stale && !s.busy && !s.misses && Date.now() >= s.pause) s.load();
    // Eine Sperre ist zu Ende: Getipptes geht hinaus, auch wenn die Ansicht schon geschlossen ist
    const can = mayWrite(s.id);
    if (can && !s.could && s.note.dirty) s.save();
    s.could = can;
    if (!view?.title) continue;
    if (!view.renaming && view.title.value !== (el.title || '')) view.title.value = view.title.defaultValue = el.title || '';
    // Sperren, Moderation und Rollen gelten sofort; Getipptes bleibt und geht danach hinaus
    if (view.canWrite !== can) view.build();
  }
});
app.on('loaded', () => {
  for (const s of open.values()) if (s.note.rev >= 0 && !s.gone) s.load(); // nach einer Unterbrechung kann etwas verpasst worden sein
});
app.on('drafts', (list) => {
  for (const s of open.values()) if (s.note.dirty) list.push(s.note.cur.text); // bleibt nach einem erzwungenen Neuladen kopierbar
});
idleHooks.unsaved.push(() => [...open.values()].some((s) => s.note.dirty));
addEventListener('beforeunload', (e) => {
  const late = [...open.values()].filter((s) => s.note.dirty); // auch, was sich gerade nicht speichern lässt
  if (!late.length) return;
  for (const s of late) s.put();
  e.preventDefault();
});

app.on('ctxItems', (items, sel, { one }) => {
  if (one?.type === 'doc') items.push({ label: T('Dokument öffnen (Enter)'), icon: 'doc', primary: true, onClick: () => app.emit('openDoc', one.id) });
});

// Markdown-Datei als neues Dokument; eine Überschrift der ersten Ebene ganz oben wird der Titel
app.on('importDoc', () => {
  const pick = h('input', { type: 'file', accept: '.md,.markdown,.txt,text/markdown,text/plain', onchange: async () => {
    const file = pick.files[0], md = await readText(file);
    if (md === null || app.viewOnly) return;
    let { text, runs } = DocFormat.fromMarkdown(md), title = file.name.replace(/\.(md|markdown|txt)$/i, '');
    const top = DocFormat.lines(text)[0];
    if (top.kind === 'heading' && top.level === 1 && text.slice(top.from, top.e).trim()) {
      title = text.slice(top.from, top.e).replace(/`/g, '').trim();
      const cut = /^\n*/.exec(text.slice(top.e))[0].length + top.e, ops = [{ p: 0, d: cut }];
      runs = TextRuns.map(runs, ops, text);
      text = text.slice(cut);
    }
    if (text.length > MAX) return void toast(T`Das wäre zu lang: Ein Dokument fasst ${MAX.toLocaleString(LOCALE)} Zeichen.`, 5000);
    if (placeElements([makeElement('doc', 0, 0, { title: title.slice(0, 300), body: { text, runs: DocFormat.cleanRuns(runs, text.length, Infinity) } })], { select: true })) toast(T('Dokument eingefügt'));
  } });
  pick.click();
});
