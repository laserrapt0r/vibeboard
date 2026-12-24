// Notizfeld zum Board im Seitenpanel: ein formatierter Text für alle, die das Board sehen, geändert von allen, die es bearbeiten. Gespeichert
// wird kurz nach dem Tippen auf Grundlage des letzten bekannten Standes (rev). Hat inzwischen jemand anderes gespeichert, holt der Browser
// dessen Text und überträgt die eigene Änderung darauf, mit denselben Rechenwegen wie beim Tippen in Elementen (text-ops.js, text-runs.js).
import { T, LOCALE } from './i18n.js';
import { h, api, modal, toast, ICONS } from './util.js';
import { app, selectedEls } from './core.js';
import { currentSidePanel, elementLabel, showSidePanel } from './ui.js';
import { setupRichField, runStyle, EditHistory } from './rich-field.js';
import { runsFromClipboard } from './paste-format.js';
import { safeLink } from './render.js';

const TextOps = globalThis.TextOps, TextRuns = globalThis.TextRuns;
const MAX = 20000; // wie in lib/board-notes.js
const SAVE_MS = 600, RETRY_MS = 5000;
const MARK = '#f5d128';
const FORMATS = [['b', T('Fett'), 'bold'], ['i', T('Kursiv'), 'italic'], ['u', T('Unterstrichen'), 'underline'], ['x', T('Durchgestrichen'), 'strike']];
const url = () => `/api/boards/${encodeURIComponent(app.boardId)}/board-notes`;
const empty = () => ({ text: '', runs: [] });
const same = (a, b) => a.text === b.text && TextRuns.equal(a.runs, b.runs);

// base: letzter Stand des Servers, cur: was im Feld steht, sent: Abgeschicktes, zu dem noch keine Antwort kam
let base = empty(), cur = empty(), sent = [], rev = -1;
let busy = false, composing = false, wanted = false, failed = '', timer = null;
let history = new EditHistory(cur);

const mayWrite = () => ['editor', 'owner'].includes(app.role) && !app.viewOnly;
const open = () => currentSidePanel() === 'boardNotes';
const dirty = () => !same(base, cur);

/* ---------------- Feld ---------------- */

const field = h('div', { id: 'board-notes', class: 'board-notes-text', contenteditable: 'true', role: 'textbox', 'aria-multiline': 'true', 'aria-label': T('Notizen zum Board'), spellcheck: 'true' });
setupRichField(field);
const state = h('span', { class: 'muted small', role: 'status', id: 'board-notes-state' });
const refs = h('div', { class: 'board-notes-refs' });
const printButton = h('button', { type: 'button', class: 'btn small', id: 'board-notes-print', onclick: () => print() }, h('span', { html: ICONS.download }), T('Als PDF drucken'));

const show = () => {
  field.show(cur.text, cur.runs, {});
  printButton.classList.toggle('hidden', !app.canCopy || !cur.text);
};

function changed(kind) {
  history.note(cur, kind);
  failed = '';
  show();
  paintRefs();
  save(SAVE_MS);
}

function typed() {
  if (composing) return;
  const text = field.value, ops = TextOps.diff(cur.text, text, field.selectionStart);
  if (!ops.length) return;
  cur = { text, runs: TextRuns.map(cur.runs, ops, cur.text) };
  changed('type');
}

function step(dir) {
  const s = history.take(dir, cur);
  if (!s) return;
  cur = TextRuns.advance(cur, s);
  const last = s.ops.at(-1);
  show();
  if (last) field.setSelectionRange(last.p + (last.i?.length || 0), last.p + (last.i?.length || 0));
  failed = '';
  paintRefs();
  save(SAVE_MS);
}

field.addEventListener('compositionstart', () => (composing = true));
field.addEventListener('compositionend', () => {
  composing = false;
  typed();
  if (wanted) load();
});
field.addEventListener('input', typed);
field.addEventListener('history', (e) => step(e.detail));
field.addEventListener('keydown', (e) => {
  if (e.key === 'Escape') return; // schließt wie überall das Panel
  e.stopPropagation();
  if (!(e.ctrlKey || e.metaKey) || e.altKey) return;
  const key = e.key.toLowerCase();
  const act = key === 'z' ? () => step(e.shiftKey ? 1 : -1) : key === 'y' ? () => step(1) : ['b', 'i', 'u'].includes(key) ? () => toggle(key) : null;
  if (!act) return;
  e.preventDefault();
  act();
});
// Formatierung aus der Zwischenablage kommt mit, den Text allein fügt das Feld selbst ein
field.addEventListener('paste', (e) => {
  const text = e.clipboardData?.getData('text/plain').replace(/\r\n?/g, '\n').replace(/\u00a0/g, ' ');
  const runs = text ? runsFromClipboard(e.clipboardData, text) : [];
  if (!runs.length) return;
  e.preventDefault();
  insert(text, runs, 'paste');
});
field.addEventListener('click', (e) => {
  if (!e.ctrlKey && !e.metaKey) return;
  const at = field.selectionStart, r = cur.runs.find((x) => x.l && x.s <= at && at <= x.e);
  if (r) app.emit('openWordLink', r.l);
});

function insert(text, runs, kind) {
  const a = field.selectionStart, b = field.selectionEnd;
  const ops = [...(b > a ? [{ p: a, d: b - a }] : []), { p: a, i: text }];
  // Zuerst ohne Formatierung: Sonst erbte das Eingefügte die der Umgebung, etwa deren Link
  const fmt = [{ p: a, n: text.length, set: Object.fromEntries(['b', 'i', 'u', 'x', 'c', 'h', 'l'].map((k) => [k, null])) }, ...runs.map(({ s, e, ...set }) => ({ p: a + s, n: e - s, set }))];
  cur = TextRuns.advance(cur, { ops, fmt });
  changed(kind);
  field.setSelectionRange(a + text.length, a + text.length);
}

/* ---------------- Formatieren und verweisen ---------------- */

const marked = () => {
  const a = field.selectionStart, b = field.selectionEnd;
  return b > a ? [a, b] : null;
};
function format(set) {
  const m = marked();
  if (!m) return toast(T('Markiere zuerst die Wörter in den Notizen.'));
  cur = { text: cur.text, runs: TextRuns.format(cur.runs, [{ p: m[0], n: m[1] - m[0], set }], cur.text.length) };
  changed('format');
  field.focus({ preventScroll: true });
}
function toggle(key, value = true) {
  const m = marked();
  format({ [key]: m && TextRuns.slices(cur.runs, ...m).every((r) => r[key] === value) ? null : value });
}

// Was andere nicht sehen, darf hier nicht stehen: Von privaten und verborgenen Elementen kommt nur die Art in den Text. Ob das Ziel sichtbar ist,
// prüft jeder Browser beim Öffnen an seinem eigenen Stand, mit einer einzigen Meldung für gelöscht, privat und verborgen.
function nameOf(el) {
  const secret = !!el.priv || !!el.anon || globalThis.ConcealOps.concealedIds(app.els).has(el.id) || !!el.concealed;
  const own = secret ? '' : String(el.title || (el.type === 'link' ? '' : el.text) || el.name || '').replace(/\s+/g, ' ').trim();
  return own ? (own.length > 60 ? own.slice(0, 60) + '…' : own) : elementLabel(el);
}
function linkElement() {
  const [el, more] = selectedEls().filter((e) => !e.hidden && e.type !== 'comment');
  if (!el || more) return toast(T('Wähle zuerst genau ein Element auf dem Board aus.'));
  const l = `${location.origin}/board/${encodeURIComponent(app.boardId)}#el=${el.id}`;
  if (marked()) return format({ l });
  const text = nameOf(el), a = field.selectionStart;
  const before = a > 0 && !/\s/.test(cur.text[a - 1]) ? ' ' : '';
  insert(`${before}${text} `, [{ s: before.length, e: before.length + text.length, l }], 'link');
  return field.focus({ preventScroll: true });
}
function linkWeb() {
  const m = marked();
  if (!m) return toast(T('Markiere zuerst die Wörter in den Notizen.'));
  const now = TextRuns.slices(cur.runs, ...m).find((r) => r.l)?.l || '';
  const address = h('input', { type: 'text', inputmode: 'url', value: now || 'https://' });
  const done = (l) => {
    dialog.close();
    field.setSelectionRange(...m);
    format({ l });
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
  h('div', { class: 'form-actions' }, h('button', { type: 'button', class: 'btn', onclick: () => dialog.close() }, T('Abbrechen')), h('button', { type: 'submit', class: 'btn primary' }, T('OK')))));
  return undefined;
}

// Links des Textes noch einmal als Knöpfe: So sind sie auch beim Schreiben und mit der Tastatur erreichbar
function paintRefs() {
  const seen = new Map();
  for (const r of cur.runs) if (r.l && !seen.has(r.l)) seen.set(r.l, cur.text.slice(r.s, r.e).trim() || r.l);
  const sig = JSON.stringify([...seen]);
  if (refs.dataset.sig === sig) return;
  refs.dataset.sig = sig;
  refs.replaceChildren(...(seen.size ? [h('div', { class: 'label' }, T('Verweise')), ...[...seen].slice(0, 100).map(([l, name]) => h('button', { type: 'button', class: 'btn small', onclick: () => app.emit('openWordLink', l) }, name.slice(0, 80)))] : []));
}

/* ---------------- Abgleich ---------------- */

function say(text) {
  if (state.textContent !== text) state.textContent = text;
}
const tell = () => say(failed || (cur.text.length > MAX ? T`Zu lang: ${cur.text.length.toLocaleString(LOCALE)} von ${MAX.toLocaleString(LOCALE)} Zeichen. Nicht gespeichert.` : busy || dirty() ? T('Wird gespeichert …') : rev > 0 ? T('Gespeichert') : ''));

function take(server) {
  // Kam unsere letzte Änderung an, ohne dass wir die Antwort erhielten? Dann ist sie im neuen Stand schon enthalten.
  if (server.rev > rev) base = sent.find((s) => same(server, s)) || base;
  sent = [];
  const next = { text: server.text, runs: server.runs };
  if (rev < 0) {
    base = cur = next;
    history = new EditHistory(cur);
  } else if (server.rev !== rev) {
    const caret = [field.selectionStart, field.selectionEnd];
    const theirs = TextRuns.revert(base, next, cur).ops;
    cur = TextRuns.advance(next, TextRuns.revert(base, cur, next));
    base = next;
    history.others(theirs, cur);
    show();
    if (document.activeElement === field) field.setSelectionRange(...caret.map((p) => TextOps.mapPos(p, theirs)));
  }
  rev = server.rev;
}

async function load() {
  // Während einer Silbenkomposition gehört das Feld dem Browser, während des Speicherns steht der eigene Stand noch nicht fest
  if (busy || composing) return void (wanted = true);
  wanted = false;
  busy = true;
  const first = rev < 0;
  try {
    take(await api(url(), { quiet: true }));
    failed = '';
  } catch (e) {
    failed = first ? e.message : failed;
    if (first) wanted = false;
    else if (!(e.status >= 400 && e.status < 500)) retry();
  } finally {
    busy = false;
  }
  // Beim Lesen steht der Text nicht im Feld, sondern wird mit dem Panel aufgebaut
  if (open() && (first || !mayWrite())) app.emit('renderBoardNotes');
  else show();
  paintRefs();
  if (dirty()) save(0);
  tell();
}

function retry() {
  clearTimeout(timer);
  timer = setTimeout(() => (dirty() ? put() : load()), RETRY_MS);
}
function save(ms) {
  clearTimeout(timer);
  timer = setTimeout(put, ms);
  tell();
}

async function put() {
  clearTimeout(timer);
  if (rev < 0 || busy || composing || !dirty()) return void (busy && dirty() && save(SAVE_MS));
  if (!mayWrite() || cur.text.length > MAX) return tell();
  busy = true;
  const mine = cur;
  sent.push(mine);
  tell();
  let again = false;
  try {
    const r = await api(url(), { method: 'PUT', quiet: true, body: { text: mine.text, runs: mine.runs, rev } });
    sent = [];
    rev = r.rev;
    base = mine;
    failed = '';
    // Hat der Server etwas bereinigt, gilt sein Stand
    if (!same(mine, r)) {
      cur = TextRuns.advance({ text: r.text, runs: r.runs }, TextRuns.revert(mine, cur, r));
      base = { text: r.text, runs: r.runs };
      show();
    }
  } catch (e) {
    if (e.code === 'notes_changed') again = true;
    else {
      failed = e.message;
      // Abgelehnt: Die Eingabe bleibt stehen und geht mit der nächsten Änderung oder nach dem Ende der Sperre erneut hinaus
      if (!e.status || e.status >= 500 || e.status === 429 || ['edit_lock', 'incognito'].includes(e.code)) retry();
      if (e.status && e.status < 500) sent.pop();
    }
  } finally {
    busy = false;
  }
  if (again || wanted) return load();
  if (dirty() && !failed) save(SAVE_MS);
  return tell();
}

app.on('boardNotes', (n) => {
  if (n <= rev) return;
  if (open() || dirty()) load();
  else wanted = true;
});
let greeted = false;
app.on('loaded', () => {
  // Nach einer Unterbrechung kann etwas verpasst worden sein
  if (greeted && rev >= 0) (open() || dirty() ? load() : (wanted = true));
  greeted = true;
});
addEventListener('beforeunload', (e) => {
  if (!dirty() || !mayWrite()) return;
  put();
  e.preventDefault();
});

/* ---------------- Panel ---------------- */

// Text zum Lesen: Links sind anklickbar, alles andere ist reiner Text
function reading(doc = document) {
  return TextRuns.slices(cur.runs, 0, cur.text.length).map((r) => {
    const l = r.l && safeLink(r.l), n = doc.createElement(l ? 'a' : 'span');
    n.textContent = cur.text.slice(r.s, r.e);
    Object.assign(n.style, runStyle(r, {}));
    if (l) {
      n.href = l;
      n.rel = 'noopener noreferrer';
      n.onclick = (e) => {
        e.preventDefault();
        app.emit('openWordLink', l);
      };
    }
    return n;
  });
}

// Wie bei den Neuigkeiten: Das Druckfenster des Browsers schreibt die PDF-Datei
function print() {
  const win = window.open('', '_blank');
  if (!win) return toast(T('Der Browser hat das Fenster blockiert. Erlaube Pop-ups für diese Seite.'), 6000);
  const doc = win.document, title = T`Notizen: ${app.name}`;
  const put = (tag, css, ...kids) => {
    const n = doc.createElement(tag);
    n.style.cssText = css;
    n.append(...kids);
    return n;
  };
  doc.title = title;
  doc.body.style.cssText = 'font-family:sans-serif;max-width:800px;margin:24px auto;overflow-wrap:anywhere';
  doc.body.append(put('h1', 'font-size:22px', title), put('p', 'color:#555', T`Stand: ${new Date().toLocaleString(LOCALE)}`), put('div', 'white-space:pre-wrap;line-height:1.5;print-color-adjust:exact;-webkit-print-color-adjust:exact', ...reading(doc)));
  setTimeout(() => win.print(), 300);
}

const tool = (icon, title, onclick, extra = {}) => h('button', { type: 'button', class: 'icon-btn', title, 'aria-label': title, html: ICONS[icon], onpointerdown: (e) => e.preventDefault(), onclick, ...extra });

function renderPanel(side, close) {
  side.append(h('div', { class: 'side-head' }, h('h3', {}, T('Notizen zum Board')), h('span', { class: 'spacer' }), close));
  if (rev < 0 && !failed) {
    if (!busy) load();
    return void side.append(h('p', { class: 'muted pad', role: 'status' }, T('Wird geladen …')));
  }
  if (rev < 0) {
    const text = failed;
    failed = '';
    return void side.append(h('p', { class: 'muted pad', role: 'alert' }, text));
  }
  if (wanted) load();
  const writes = mayWrite();
  show();
  if (!writes) {
    side.append(h('div', { class: 'board-notes-text reading', id: 'board-notes-read', tabindex: '0' }, cur.text ? reading() : h('span', { class: 'muted' }, T('Hier steht noch nichts.'))), h('div', { class: 'side-actions' }, printButton));
    return;
  }
  side.append(
    h('div', { class: 'board-notes-tools', role: 'toolbar', 'aria-label': T('Formatierung') },
      FORMATS.map(([k, title, icon]) => tool(icon, title, () => toggle(k), { 'data-format': k })),
      tool('highlighter', T('Textmarker'), () => toggle('h', MARK), { 'data-format': 'h' }),
      tool('link', T('Link zu einer Webadresse'), linkWeb, { id: 'board-notes-web' }),
      h('button', { type: 'button', class: 'btn small', id: 'board-notes-element', onpointerdown: (e) => e.preventDefault(), onclick: linkElement }, T('Auf Element verweisen'))),
    field, h('div', { class: 'side-actions' }, state, h('span', { class: 'spacer' }), printButton),
    refs, h('p', { class: 'muted small pad' }, T('Alle, die das Board sehen, können das hier lesen. Ändern können es alle, die es bearbeiten.')));
  paintRefs();
  tell();
}

app.on('renderPanel', (kind, side, close) => {
  if (kind === 'boardNotes') renderPanel(side, close);
});
app.on('renderBoardNotes', () => open() && showSidePanel('boardNotes'));
