// Wendekarten, Punkte zum Aufkleben und Zustimmungsskalen. Umdrehen, Abstimmen und Schließen prüft der Server (lib/boards.js, lib/scales.js).
import { T } from './i18n.js';
import { h, modal, toast, uid, confirmDialog, savePref } from './util.js';
import { app, getEl, act, updateEl, isLocked, makeElement, setSelection, fitTo, revealFolded, isFolded, setTool, bounds, refuseEdit } from './core.js';
import { closePop, describeEl, placeElements } from './ui.js';
import { isFlipCard, scaleSteps, scaleState, scaleNote } from './render.js';
import { mayTap } from './stickers.js';
import { canSteer } from './retro.js';
import { isFacilitator } from './moderation.js';

const button = (label, onclick, cls = 'btn') => h('button', { type: 'button', class: cls, onclick }, label);
const actions = (...kids) => h('div', { class: 'form-actions' }, kids);
const usable = (el) => !!el && !el.hidden && !app.viewOnly && !isLocked(el);

/* ---------------- Wendekarten ---------------- */

const OPEN_BACK = T('Die Rückseite ist kein Geheimnis: Wer das Board sieht, kann beide Seiten lesen.');

function flip(id) {
  const el = getEl(id);
  if (!isFlipCard(el) || el.hidden) return false;
  if (mayTap(el)) {
    app.sync.op({ op: 'flip', id, to: !el.flipped }); // Der Server verteilt den neuen Stand an alle, auch hierher
    return true;
  }
  // Wer nicht für alle umdrehen darf, liest die andere Seite für sich
  const m = modal(el.flipped ? T('Vorderseite') : T('Rückseite'), h('div', { class: 'form' },
    h('div', { class: 'card-side' }, (el.flipped ? el.text : el.back) || T('Diese Seite ist leer.')),
    h('p', { class: 'muted small' }, T('Nur du siehst diese Ansicht. Für alle umdrehen darf, wer das Board bearbeitet.')),
    actions(button(T('Schließen'), () => m.close()))));
  return true;
}
app.on('flipCard', flip);

function editBack(id) {
  const el = getEl(id);
  if (!usable(el) || el.type !== 'sticky') return;
  const text = h('textarea', { rows: 7, maxlength: 10000, 'data-key': 'back' });
  text.value = el.back || '';
  // Während einer Moderation entscheidet nur sie, was Kommentierende dürfen (prüft auch der Server)
  const all = h('input', { type: 'checkbox', checked: !!el.tapAll, disabled: !!app.session.moderation?.active && !isFacilitator(), 'data-key': 'tapAll' });
  const m = modal(T('Rückseite der Karte'), h('form', { class: 'form', onsubmit: (e) => {
    e.preventDefault();
    const cur = getEl(id);
    if (refuseEdit(cur?.type === 'sticky' ? cur : null)) return;
    m.close();
    act(() => updateEl(id, { back: text.value, tapAll: all.checked || undefined }));
  } },
  h('label', {}, T('Text auf der Rückseite'), text),
  h('p', { class: 'muted small' }, OPEN_BACK),
  h('label', { class: 'check' }, all, T('Auch Personen, die nur kommentieren dürfen, können die Karte für alle umdrehen')),
  actions(button(T('Abbrechen'), () => m.close()), h('button', { type: 'submit', class: 'btn primary' }, T('Übernehmen')))));
  text.focus();
}
app.on('editBack', editBack);

/* ---------------- Punkte zum Aufkleben ---------------- */

const DOTS = [['🔴', T('Rot')], ['🟠', T('Orange')], ['🟡', T('Gelb')], ['🟢', T('Grün')], ['🔵', T('Blau')], ['🟣', T('Violett')], ['⚫', T('Schwarz')]];

app.on('toolFlyout', (id, content, done) => {
  if (id !== 'emoji' || !content) return;
  const o = app.toolOpts;
  content.append(h('div', { class: 'pop-title' }, T('Punkte zum Aufkleben')),
    h('div', { class: 'emoji-grid dot-grid' }, DOTS.map(([char, name]) => h('button', {
      class: 'emoji-btn' + (o.dot === char ? ' active' : ''), title: T`Punkt: ${name}`, 'aria-label': T`Punkt: ${name}`, 'aria-pressed': String(o.dot === char), onclick: () => {
        o.dot = char;
        savePref('toolOpts', o);
        setTool('emoji');
        done();
        toast(T('Tippe auf Elemente, um Punkte aufzukleben. Sie wandern mit. Anonym sind sie nicht: Der Verlauf nennt, wer sie geklebt hat.'), 4500);
      },
    }, char))),
    h('div', { class: 'row wrap' }, button(T('Punkte auswerten'), () => { closePop(); countDots(); }, 'btn small'), button(T('Zustimmungsskala …'), () => { closePop(); editScale(null); }, 'btn small')));
});

function countDots() {
  const rows = new Map();
  for (const el of app.els.values()) {
    if (!el.glue || el.hidden) continue;
    const target = el.anchor ? getEl(el.anchor.id) : null;
    const key = target && !target.hidden ? target.id : '';
    if (!rows.has(key)) rows.set(key, new Map());
    rows.get(key).set(el.char, (rows.get(key).get(el.char) || 0) + 1);
  }
  const sum = (r) => [...r.values()].reduce((a, b) => a + b, 0);
  const list = [...rows].sort((a, b) => !a[0] - !b[0] || sum(b[1]) - sum(a[1]));
  const m = modal(T('Punkte je Element'), h('div', { class: 'form' },
    list.length ? h('ul', { class: 'dot-counts' }, list.map(([id, r]) => h('li', {},
      id ? button(describeEl(getEl(id), 80), () => {
        m.close();
        revealFolded(id);
        setSelection([id]);
        if (getEl(id)) fitTo(bounds(getEl(id)), { maxZ: 1.5, pad: 200 });
      }, 'btn block') : h('span', { class: 'muted' }, T('Auf keinem Element')),
      h('span', { class: 'dot-sum' }, `${DOTS.filter(([c]) => r.has(c)).map(([c]) => `${c} ${r.get(c)}`).join('  ')}  = ${sum(r)}`)))) : h('p', { class: 'muted' }, T('Auf dem Board kleben noch keine Punkte. Du findest sie beim Sticker-Werkzeug.')),
    actions(button(T('Schließen'), () => m.close()))));
}

/* ---------------- Zustimmungsskala ---------------- */

const scaleOf = (id) => {
  const el = getEl(id);
  return el?.type === 'scale' && !el.hidden ? el : null;
};

function vote(id, value) {
  const el = scaleOf(id), s = el && scaleState(id);
  if (!el || s?.closed) return;
  const back = value === null || s?.mine === value;
  app.sync.op({ op: 'scaleVote', id, value: back ? null : value });
}
// Erst wenn der Server die Stimme angenommen hat. Lehnt er sie ab, nennt er den Grund.
app.on('scaleVotes', (list) => {
  const { value } = list.at(-1);
  toast(value === null ? T('Deine Stimme ist zurückgenommen') : T`Deine Stimme: ${value}`, 1800);
});
app.on('tapWidget', ({ id, value }) => vote(id, value));

const ANON = T('Bis zum Ergebnis sehen alle nur, wie viele abgestimmt haben, mit einigen Sekunden Verzögerung. Ein Ergebnis gibt es ab 3 Stimmen: Es zeigt nur die Verteilung, einzelne Stimmen werden dabei gelöscht. Stimmen alle gleich, ist damit klar, wie jede Person gestimmt hat. Wer andere Stimmen kennt, kann bei wenigen Teilnehmenden die übrigen errechnen.');

// Ohne Maus: Stufen als Knöpfe in einem Dialog
function openVote(id) {
  const el = scaleOf(id);
  if (!el) return;
  const s = scaleState(id);
  const m = modal(el.title || T('Zustimmungsskala'), h('div', { class: 'form' },
    s?.closed ? h('ul', {}, s.counts.map((n, i) => h('li', {}, T`Stufe ${s.min + i}: ${n}`))) : h('div', { class: 'scale-pick', role: 'group', 'aria-label': [el.low, el.high].filter(Boolean).join(' – ') || T('Stufen') },
      scaleSteps(el).map((v) => h('button', { type: 'button', class: 'btn' + (s?.mine === v ? ' primary' : ''), 'aria-pressed': String(s?.mine === v), onclick: () => { m.close(); vote(id, v); } }, String(v)))),
    el.low || el.high ? h('p', { class: 'muted scale-ends' }, h('span', {}, el.low), h('span', {}, el.high)) : null,
    h('p', { class: 'muted small' }, scaleNote(s)), s?.closed ? null : h('p', { class: 'muted small' }, ANON),
    actions(button(T('Schließen'), () => m.close()))));
}

function editScale(id) {
  const el = id ? scaleOf(id) : { min: 1, max: 5, title: '', low: T('stimme nicht zu'), high: T('stimme voll zu') };
  if (!el || app.viewOnly || (id && !usable(el))) return;
  const line = (key, max) => h('input', { type: 'text', maxlength: max, value: el[key] || '', 'data-key': key });
  const title = line('title', 300), low = line('low', 40), high = line('high', 40);
  const min = h('select', { 'data-key': 'min' }, [0, 1].map((v) => h('option', { value: v, selected: v === el.min }, String(v))));
  const max = h('select', { 'data-key': 'max' }, Array.from({ length: 8 }, (_, i) => h('option', { value: i + 3, selected: i + 3 === el.max }, String(i + 3))));
  const m = modal(id ? T('Zustimmungsskala bearbeiten') : T('Zustimmungsskala einfügen'), h('form', { class: 'form', onsubmit: (e) => {
    e.preventDefault();
    const next = { title: title.value.trim(), low: low.value.trim(), high: high.value.trim(), min: Number(min.value), max: Number(max.value) };
    if (refuseEdit(id ? scaleOf(id) : {})) return;
    m.close();
    if (!id) return void placeElements([{ ...makeElement('scale', 0, 0, { w: 440, h: 180, color: '#4262ff', ...next }), id: uid() }], { select: true });
    act(() => updateEl(id, next));
  } },
  h('label', {}, T('Frage oder Aussage'), title),
  h('div', { class: 'row wrap' }, h('label', {}, T('Von'), min), h('label', {}, T('Bis'), max)),
  h('label', {}, T('Beschriftung links (optional)'), low), h('label', {}, T('Beschriftung rechts (optional)'), high),
  h('p', { class: 'muted small' }, scaleState(id)?.n ? T('Änderst du Frage, Beschriftungen oder Stufen, verfallen alle bisherigen Stimmen und das Ergebnis.') : ANON),
  actions(button(T('Abbrechen'), () => m.close()), h('button', { type: 'submit', class: 'btn primary' }, id ? T('Übernehmen') : T('Einfügen')))));
  title.focus();
}
app.on('editScale', editScale);
app.on('moderateItems', (list) => !app.viewOnly && list.push({ key: 'scale', order: 71, label: T('Zustimmungsskala …'), icon: 'chart', onClick: () => editScale(null) }));

/* ---------------- Menü und Tastatur ---------------- */

app.on('ctxItems', (items, sel, { one, locked }) => {
  if (!one || one.hidden) return;
  const add = (label, icon, run, more = {}) => items.push({ label, icon, group: 'format', ...more, onClick: () => { closePop(); run(); } });
  if (one.type === 'scale') {
    const s = scaleState(one.id);
    if (!s?.closed) add(T('Abstimmen …'), 'vote', () => openVote(one.id), { primary: true });
    if (canSteer() && s?.n) {
      if (!s.closed) add(T('Ergebnis zeigen'), 'eye', () => app.sync.op({ op: 'scales', id: one.id, action: 'close' }));
      add(T('Skala neu beginnen'), 'undo', async () => {
        if (await confirmDialog(T('Skala neu beginnen?'), T('Alle Stimmen und das Ergebnis dieser Skala werden gelöscht.'), T('Neu beginnen'), true)) app.sync.op({ op: 'scales', id: one.id, action: 'reset' });
      });
    }
    if (usable(one)) add(T('Skala bearbeiten …'), 'edit', () => editScale(one.id));
    return;
  }
  if (one.glue) add(T('Punkte auswerten'), 'list', countDots);
  if (one.type !== 'sticky' || one.stack || app.viewOnly || locked) return;
  if (!isFlipCard(one)) return void add(T('Zur Wendekarte machen …'), 'swap', () => editBack(one.id));
  add(T('Karte umdrehen'), 'swap', () => flip(one.id), { primary: true });
  add(T('Rückseite bearbeiten …'), 'edit', () => editBack(one.id));
  add(T('Rückseite entfernen'), 'close', () => act(() => updateEl(one.id, { back: undefined, flipped: undefined, tapAll: undefined })));
});

app.on('key', (e) => {
  if (e.key !== 'Enter' || e.ctrlKey || e.metaKey || e.altKey || e.shiftKey || app.sel.size !== 1 || app.tool !== 'select') return;
  const el = getEl([...app.sel][0]);
  if (!el || el.hidden || isFolded(el.id)) return;
  if (el.type === 'scale') openVote(el.id);
  else if (!(app.viewOnly && isFlipCard(el) && flip(el.id))) return;
  e.preventDefault();
});
