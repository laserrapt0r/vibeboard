// Notizfeld zum Board im Seitenpanel: ein formatierter Text für alle, die das Board sehen, geändert von allen, die es bearbeiten. Gespeichert
// wird kurz nach dem Tippen auf Grundlage des letzten bekannten Standes (rev). Hat inzwischen jemand anderes gespeichert, holt der Browser
// dessen Text und überträgt die eigenen Schritte darauf (note-state.js).
import { T, LOCALE } from './i18n.js';
import { h, api, modal, toast, ICONS, idleHooks } from './util.js';
import { app, selectedEls } from './core.js';
import { currentSidePanel, elementLabel, showSidePanel } from './ui.js';
import { setupRichField, holdsClipboard, runStyle, EditHistory } from './rich-field.js';
import { runsFromClipboard } from './paste-format.js';
import { safeLink } from './render.js';
import { NoteState } from './note-state.js';

const TextOps = globalThis.TextOps, TextRuns = globalThis.TextRuns;
const MAX = 20000; // wie in lib/board-notes.js
const SAVE_MS = 600, RETRY_MS = 5000;
const MARK = '#f5d128';
const FORMATS = [['b', T('Fett'), 'bold'], ['i', T('Kursiv'), 'italic'], ['u', T('Unterstrichen'), 'underline'], ['x', T('Durchgestrichen'), 'strike']];
const url = () => `/api/boards/${encodeURIComponent(app.boardId)}/board-notes`;

const note = new NoteState();
let busy = false, composing = false, wanted = false, failed = '', timer = null;
let history = new EditHistory(note.cur);

const mayWrite = () => ['editor', 'owner'].includes(app.role) && !app.viewOnly;
const open = () => currentSidePanel() === 'boardNotes';

/* ---------------- Feld ---------------- */

const field = h('div', { id: 'board-notes', translate: 'no', class: 'board-notes-text', contenteditable: 'true', role: 'textbox', 'aria-multiline': 'true', 'aria-label': T('Notizen zum Board'), spellcheck: 'true' });
setupRichField(field);
const state = h('span', { class: 'muted small', role: 'status', id: 'board-notes-state' });
const refs = h('div', { class: 'board-notes-refs' });
const printButton = h('button', { type: 'button', class: 'btn small', id: 'board-notes-print', onclick: () => print() }, h('span', { html: ICONS.download }), T('Als PDF drucken'));

const show = () => {
  field.show(note.cur.text, note.cur.runs, {});
  printButton.classList.toggle('hidden', !app.canCopy || !note.cur.text);
};

function changed(kind) {
  history.note(note.cur, kind);
  failed = '';
  show();
  paintRefs();
  save(SAVE_MS);
}

function typed() {
  if (composing) return;
  const text = field.value, ops = TextOps.diff(note.cur.text, text, field.selectionStart);
  if (!ops.length) return;
  note.edit(ops, { text, runs: TextRuns.map(note.cur.runs, ops, note.cur.text) });
  changed('type');
}

function step(dir) {
  const s = history.take(dir, note.cur);
  if (!s) return;
  note.edit(s.ops, TextRuns.advance(note.cur, s));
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
  if (!holdsClipboard(field)) return;
  field.focus({ preventScroll: true });
  const text = e.clipboardData?.getData('text/plain').replace(/\r\n?/g, '\n').replace(/\u00a0/g, ' ');
  const runs = text ? runsFromClipboard(e.clipboardData, text) : [];
  if (!runs.length) return;
  e.preventDefault();
  insert(text, runs, 'paste');
});
field.addEventListener('click', (e) => {
  if (!e.ctrlKey && !e.metaKey) return;
  const at = field.selectionStart, r = note.cur.runs.find((x) => x.l && x.s <= at && at <= x.e);
  if (r) app.emit('openWordLink', r.l);
});

function insert(text, runs, kind) {
  const a = field.selectionStart, b = field.selectionEnd;
  const ops = [...(b > a ? [{ p: a, d: b - a }] : []), { p: a, i: text }];
  // Zuerst ohne Formatierung: Sonst erbte das Eingefügte die der Umgebung, etwa deren Link
  const fmt = [{ p: a, n: text.length, set: Object.fromEntries(['b', 'i', 'u', 'x', 'c', 'h', 'l'].map((k) => [k, null])) }, ...runs.map(({ s, e, ...set }) => ({ p: a + s, n: e - s, set }))];
  note.edit(ops, TextRuns.advance(note.cur, { ops, fmt }));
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
  note.edit([], { text: note.cur.text, runs: TextRuns.format(note.cur.runs, [{ p: m[0], n: m[1] - m[0], set }], note.cur.text.length) });
  changed('format');
  field.focus({ preventScroll: true });
}
function toggle(key, value = true) {
  const m = marked();
  format({ [key]: m && TextRuns.slices(note.cur.runs, ...m).every((r) => r[key] === value) ? null : value });
}

// Der Text nennt nie den Titel des Ziels, nur dessen Art: Er bliebe sonst für alle stehen, wenn das Element später privat oder verborgen wird. Den
// Titel zeigt jeder Browser daneben aus dem eigenen, schon geschwärzten Stand. Er steht nur in einem Attribut und im CSS (::after): So gehört er
// nicht zum Text des Feldes und kommt weder über Bearbeiten noch über Kopieren hinein.
function titleOf(l) {
  const head = `${location.origin}/board/${encodeURIComponent(app.boardId)}#el=`;
  const el = l?.startsWith(head) ? app.els.get(l.slice(head.length)) : null;
  if (!el || el.hidden) return '';
  const own = String(el.title || (el.type === 'link' ? '' : el.text) || el.name || '').replace(/\s+/g, ' ').trim();
  return own.length > 60 ? own.slice(0, 60) + '…' : own;
}
// Titel hinter jedem Verweis; nodes und parts gehören paarweise zusammen. Wer den Titel selbst als Wort gewählt hat, sieht ihn nicht doppelt.
// Ein Verweis aus mehreren Abschnitten bekommt ihn nur am Ende.
function eachTitle(parts, nodes, put) {
  parts.forEach((r, i) => {
    if (!nodes[i]) return;
    const title = r.l && parts[i + 1]?.l !== r.l ? titleOf(r.l) : '';
    put(nodes[i], title && title !== nodes[i].textContent.trim() ? `(${title})` : '');
  });
}
function markTitles(node, parts) {
  eachTitle(parts, node.children, (n, title) => {
    if ((n.dataset.target || '') === title) return;
    if (title) n.dataset.target = title;
    else delete n.dataset.target;
  });
}
field.decorate = (parts) => markTitles(field, parts);
let watching = null;
app.on('render', () => {
  if (watching || !open()) return;
  watching = setTimeout(() => {
    watching = null;
    const parts = TextRuns.slices(note.cur.runs, 0, note.cur.text.length), read = document.getElementById('board-notes-read');
    if (read && note.cur.text) markTitles(read, parts);
    else if (!composing && field.value === note.cur.text) markTitles(field, parts);
    paintRefs();
  }, 300);
});

function linkElement() {
  const [el, more] = selectedEls().filter((e) => !e.hidden && e.type !== 'comment');
  if (!el || more) return toast(T('Wähle zuerst genau ein Element auf dem Board aus.'));
  const l = `${location.origin}/board/${encodeURIComponent(app.boardId)}#el=${el.id}`;
  if (marked()) return format({ l });
  const text = elementLabel(el), a = field.selectionStart;
  const before = a > 0 && !/\s/.test(note.cur.text[a - 1]) ? ' ' : '';
  insert(`${before}${text} `, [{ s: before.length, e: before.length + text.length, l }], 'link');
  return field.focus({ preventScroll: true });
}
function linkWeb() {
  const m = marked();
  if (!m) return toast(T('Markiere zuerst die Wörter in den Notizen.'));
  const before = note.cur.text, now = TextRuns.slices(note.cur.runs, ...m).find((r) => r.l)?.l || '';
  const address = h('input', { type: 'text', inputmode: 'url', value: now || 'https://' });
  const done = (l) => {
    dialog.close();
    // Hat inzwischen jemand anderes geschrieben, stünden die Stellen woanders
    if (note.cur.text !== before) return void toast(T('Der Text hat sich inzwischen geändert. Bitte noch einmal markieren.'), 5000);
    field.setSelectionRange(...m);
    return void format({ l });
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
  address.select();
  return undefined;
}

// Links des Textes noch einmal als Knöpfe: So sind sie auch beim Schreiben und mit der Tastatur erreichbar
function paintRefs() {
  const seen = new Map();
  for (const r of note.cur.runs) if (r.l && !seen.has(r.l)) seen.set(r.l, [note.cur.text.slice(r.s, r.e).trim() || r.l, titleOf(r.l)].filter((x, i, all) => x && all.indexOf(x) === i).join(': '));
  const sig = JSON.stringify([...seen]);
  if (refs.dataset.sig === sig) return;
  refs.dataset.sig = sig;
  refs.replaceChildren(...(seen.size ? [h('div', { class: 'label' }, T('Verweise')), ...[...seen].slice(0, 100).map(([l, name]) => h('button', { type: 'button', class: 'btn small', onclick: () => app.emit('openWordLink', l) }, name.slice(0, 120)))] : []));
}

/* ---------------- Abgleich ---------------- */

function say(text) {
  if (state.textContent !== text) state.textContent = text;
}
const tell = () => say(failed || (note.cur.text.length > MAX ? T`Zu lang: ${note.cur.text.length.toLocaleString(LOCALE)} von ${MAX.toLocaleString(LOCALE)} Zeichen. Nicht gespeichert.` : busy || note.dirty ? (busy || mayWrite() ? T('Wird gespeichert …') : T('Das Bearbeiten ist gerade gesperrt')) : note.rev > 0 ? T('Gespeichert') : ''));

// Stand des Servers übernehmen; die Schreibmarke bleibt an ihrer Stelle im Text
function take(server) {
  const first = note.rev < 0, { runs } = note.cur, caret = [field.selectionStart, field.selectionEnd];
  const theirs = note.take(server);
  if (first) history = new EditHistory(note.cur);
  if (first || !theirs || (!theirs.length && TextRuns.equal(runs, note.cur.runs))) return;
  history.others(theirs, note.cur);
  show();
  if (theirs.length) field.setSelectionRange(...caret.map((p, i) => TextOps.mapPos(p, theirs, !i && caret[1] > caret[0])));
}

async function load() {
  // Während einer Silbenkomposition gehört das Feld dem Browser, während des Speicherns steht der eigene Stand noch nicht fest
  if (busy || composing) return void (wanted = true);
  wanted = false;
  busy = true;
  const first = note.rev < 0;
  try {
    // Nach einer verlorenen Antwort sagt der Server, ob die eigene Speicherung angekommen ist
    const open = note.open.join(',');
    take(await api(url() + (open ? `?saved=${encodeURIComponent(open)}` : ''), { quiet: true }));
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
  if (note.dirty) save(0);
  tell();
}

function retry() {
  clearTimeout(timer);
  timer = setTimeout(() => (note.dirty && !note.open.length ? put() : load()), RETRY_MS);
}
function save(ms) {
  clearTimeout(timer);
  timer = setTimeout(put, ms);
  tell();
}

async function put() {
  clearTimeout(timer);
  if (note.rev < 0 || busy || composing || !note.dirty) return void (busy && note.dirty && save(SAVE_MS));
  if (!mayWrite() || note.cur.text.length > MAX) return tell();
  busy = true;
  // Reiner Zufall und nicht uid(): Deren Ende ließe sich einer Person zuordnen
  const tag = [...crypto.getRandomValues(new Uint8Array(12))].map((x) => x.toString(16).padStart(2, '0')).join(''), { rev } = note, { text, runs } = note.send(tag);
  tell();
  let again = false;
  try {
    const r = await api(url(), { method: 'PUT', quiet: true, body: { text, runs, rev, tag } });
    failed = '';
    take({ ...r, saved: tag }); // hat der Server etwas bereinigt, gilt sein Stand
  } catch (e) {
    if (e.status >= 400 && e.status < 500) note.refused(tag); // sicher nicht angekommen; sonst klärt es der nächste Abruf
    if (e.code === 'notes_changed') again = true;
    else {
      failed = e.message;
      // Abgelehnt: Die Eingabe bleibt stehen und geht mit der nächsten Änderung oder nach dem Ende der Sperre erneut hinaus
      if (!e.status || e.status >= 500 || e.status === 429 || ['edit_lock', 'incognito'].includes(e.code)) retry();
    }
  } finally {
    busy = false;
  }
  if (again || wanted) return load();
  if (note.dirty && !failed) save(SAVE_MS);
  return tell();
}

app.on('boardNotes', (n) => {
  if (n <= note.rev) return;
  if (open() || note.dirty) load();
  else wanted = true;
});
app.on('drafts', (list) => note.dirty && list.push(note.cur.text)); // bleibt nach einem erzwungenen Neuladen kopierbar
// Während einer Sperre getippt oder nicht mehr losgeworden: Mit ihrem Ende geht es hinaus
let couldWrite = mayWrite();
app.on('moderation', () => {
  if (note.dirty && mayWrite()) save(0);
  if (mayWrite() === couldWrite) return;
  couldWrite = mayWrite();
  if (open()) app.emit('renderBoardNotes');
  tell();
});
let greeted = false;
app.on('loaded', () => {
  // Nach einer Unterbrechung kann etwas verpasst worden sein
  if (greeted && note.rev >= 0) (open() || note.dirty ? load() : (wanted = true));
  greeted = true;
});
idleHooks.unsaved.push(() => note.dirty);
addEventListener('beforeunload', (e) => {
  if (!note.dirty) return;
  put(); // sendet nur, wenn gerade geschrieben werden darf
  e.preventDefault();
});

/* ---------------- Panel ---------------- */

// Text zum Lesen: Links sind anklickbar, alles andere ist reiner Text
function reading(doc = document) {
  return TextRuns.slices(note.cur.runs, 0, note.cur.text.length).map((r) => {
    const l = r.l && safeLink(r.l), n = doc.createElement(l ? 'a' : 'span');
    n.textContent = note.cur.text.slice(r.s, r.e);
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

// Im Ausdruck stehen die Titel als Text, aber nicht markierbar: Auch von dort soll keiner zurück in die Notizen gelangen
function printed(doc) {
  const nodes = reading(doc), out = [];
  eachTitle(TextRuns.slices(note.cur.runs, 0, note.cur.text.length), nodes, (node, title) => {
    out.push(node);
    if (!title) return;
    const n = doc.createElement('span');
    n.textContent = ` ${title}`;
    n.style.cssText = 'color:#555;user-select:none;-webkit-user-select:none';
    out.push(n);
  });
  return out;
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
  doc.body.append(put('h1', 'font-size:22px', title), put('p', 'color:#555', T`Stand: ${new Date().toLocaleString(LOCALE)}`), put('div', 'white-space:pre-wrap;line-height:1.5;print-color-adjust:exact;-webkit-print-color-adjust:exact', ...printed(doc)));
  setTimeout(() => win.print(), 300);
}

const tool = (icon, title, onclick, extra = {}) => h('button', { type: 'button', class: 'icon-btn', title, 'aria-label': title, html: ICONS[icon], onpointerdown: (e) => e.preventDefault(), onclick, ...extra });

function renderPanel(side, close) {
  side.append(h('div', { class: 'side-head' }, h('h3', {}, T('Notizen zum Board')), h('span', { class: 'spacer' }), close));
  if (note.rev < 0 && !failed) {
    if (!busy) load();
    return void side.append(h('p', { class: 'muted pad', role: 'status' }, T('Wird geladen …')));
  }
  if (note.rev < 0) {
    const text = failed;
    failed = '';
    return void side.append(h('p', { class: 'muted pad', role: 'alert' }, text));
  }
  if (wanted) load();
  const writes = mayWrite();
  show();
  if (!writes) {
    const read = h('div', { class: 'board-notes-text reading', id: 'board-notes-read', tabindex: '0' }, note.cur.text ? reading() : h('span', { class: 'muted' }, T('Hier steht noch nichts.')));
    if (note.cur.text) markTitles(read, TextRuns.slices(note.cur.runs, 0, note.cur.text.length));
    side.append(read, h('div', { class: 'side-actions' }, printButton));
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
