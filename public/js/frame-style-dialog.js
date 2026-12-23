// Farbschema für Frames wählen: Vorschau am eigenen Inhalt, Anwenden als ein Rückgängig-Schritt. Gerechnet wird in frame-styles.js.
import { T } from './i18n.js';
import { h, modal, toast } from './util.js';
import { app, act, bounds, finishEdit, frameChildren, getEl, isFolded, isLocked, setEl } from './core.js';
import { renderSvgDocument } from './render.js';
import { FRAME_STYLES, STYLABLE, styleFrame } from './frame-styles.js';

const MAX_ELEMENTS = 3000; // je Frame
const MAX_PREVIEW = 400; // Elemente in der Vorschau

// Inhalt eines Frames ohne ausgeblendete Ebenen und eingeklappte Äste, samt der Linien, deren Enden beide darin liegen
function contentOf(frame) {
  const els = frameChildren(frame).filter((e) => e.type !== 'comment' && !isFolded(e.id));
  const ids = new Set(els.map((e) => e.id));
  const inside = (e) => (e.id ? ids.has(e.id) : e.x >= frame.x && e.x <= frame.x + frame.w && e.y >= frame.y && e.y <= frame.y + frame.h);
  for (const e of app.els.values()) if (e.type === 'connector' && !e.hidden && !isFolded(e.id) && !ids.has(e.id) && inside(e.from) && inside(e.to)) els.push(e);
  return els;
}

// Was diese Person gerade nicht sieht, bleibt unberührt: Privates anderer, Verborgenes, ausgeblendete Ebenen, eingeklappte Äste
const unseen = (frame) => [...app.els.values()].filter((e) => {
  if (!(e.hidden || (isFolded(e.id) && STYLABLE.has(e.type))) || e.type === 'comment' || e.type === 'connector') return false;
  const b = bounds(e), x = b.x + b.w / 2, y = b.y + b.h / 2;
  return x >= frame.x && x <= frame.x + frame.w && y >= frame.y && y <= frame.y + frame.h;
}).length;

const styleable = (f) => f?.type === 'frame' && f.kind !== 'topic' && !f.hidden && !isLocked(f);

function apply(ids, style) {
  finishEdit();
  const frames = ids.map(getEl).filter(Boolean);
  // Während der Dialog offen war, können andere etwas gesperrt oder gelöscht haben
  if (app.viewOnly || frames.length !== ids.length || !frames.every(styleable)) return toast(T('Nichts geändert: Mindestens ein Frame ist gesperrt oder nicht mehr da.'), 5000);
  const changes = new Map(), left = new Set();
  let away = 0;
  for (const f of frames) {
    const els = contentOf(f);
    if (els.length > MAX_ELEMENTS) return toast(T`Ein Frame mit mehr als ${MAX_ELEMENTS} Elementen lässt sich nicht auf einmal umfärben.`, 5000);
    for (const e of els) if (STYLABLE.has(e.type) && isLocked(e)) left.add(e.id);
    away += unseen(f);
    for (const e of styleFrame(f, els, style.id, isLocked)) changes.set(e.id, e);
  }
  act(() => changes.forEach((e) => setEl(e)));
  const skipped = left.size + away;
  const done = changes.size ? T`Farbschema „${style.name}“ angewendet.` : T('Der Frame hat dieses Farbschema schon.');
  return toast(skipped ? `${done} ${T`Unverändert, weil gesperrt, in Prüfung oder für dich nicht sichtbar: ${skipped}`}` : done, skipped ? 7000 : 4000);
}

// Beispiel, falls der Frame leer oder sehr voll ist
const sample = () => {
  const frame = { id: 'f', type: 'frame', x: 0, y: 0, w: 480, h: 270, fill: '#ffffff', title: ' ' };
  const shape = (id, x, fill) => ({ id, type: 'shape', shape: 'roundrect', x, y: 110, w: 110, h: 60, fill, stroke: '#1a1a1a', strokeWidth: 2, text: 'Abc', fontSize: 20, z: 2 });
  return [frame, [
    { id: 't', type: 'text', x: 30, y: 24, w: 300, h: 50, text: T('Überschrift'), fontSize: 32, bold: true, color: '#1a1a1a', z: 1 },
    shape('a', 30, '#a6ccf5'), shape('b', 185, '#ffffff'), shape('c', 340, '#93d275'),
    { id: 'l', type: 'connector', from: { id: 'a', side: 'right' }, to: { id: 'b', side: 'left' }, routing: 'straight', stroke: '#1a1a1a', strokeWidth: 3, z: 3 },
    { id: 'm', type: 'connector', from: { id: 'b', side: 'right' }, to: { id: 'c', side: 'left' }, routing: 'straight', stroke: '#1a1a1a', strokeWidth: 3, z: 3 },
    { id: 's', type: 'sticky', x: 340, y: 190, w: 64, h: 64, text: 'Abc', fill: '#fff9b1', fontSize: 14, z: 4 },
  ]];
};

function picture(frame, els, id, fixed) {
  const changed = new Map(styleFrame(frame, els, id, fixed).map((e) => [e.id, e]));
  const list = [frame, ...els].map((e) => changed.get(e.id) || e);
  // Verbinder nach draußen brauchen ihr Ziel nicht: Sie fehlen im Bild
  return renderSvgDocument(list, { bounds: { x: frame.x, y: frame.y, w: frame.w, h: frame.h }, padding: 0 }).svg;
}

function openStyles(ids) {
  finishEdit();
  const first = getEl(ids[0]);
  if (app.viewOnly || !styleable(first)) return;
  const own = contentOf(first), real = own.length > 0 && own.length <= MAX_PREVIEW;
  const [frame, els] = real ? [first, own] : sample();
  const [demo, parts] = sample();
  let chosen = null;
  const big = h('div', { class: 'frame-style-big', 'aria-hidden': 'true' });
  const ok = h('button', { type: 'button', class: 'btn primary', disabled: true, onclick: () => {
    m.close();
    apply(ids, chosen);
  } }, T('Anwenden'));
  const pick = (style, card) => {
    chosen = style;
    ok.disabled = false;
    for (const b of cards) b.setAttribute('aria-pressed', String(b === card));
    big.innerHTML = picture(frame, els, style.id, real ? isLocked : undefined);
  };
  const cards = FRAME_STYLES.map((s) => {
    const card = h('button', { type: 'button', class: 'tpl-card', 'data-style': s.id, 'aria-pressed': 'false', onclick: () => pick(s, card) },
      h('span', { class: 'tpl-prev', 'aria-hidden': 'true', html: picture(demo, parts, s.id) }),
      h('span', { class: 'tpl-info' }, h('span', { class: 'tpl-name' }, s.id === 'standard' ? T('Standard (zurücksetzen)') : s.name)));
    return card;
  });
  big.innerHTML = renderSvgDocument([frame, ...els], { bounds: { x: frame.x, y: frame.y, w: frame.w, h: frame.h }, padding: 0 }).svg;
  const m = modal(ids.length === 1 ? T('Farbschema des Frames') : T('Farbschema der Frames'), h('div', { class: 'form' },
    h('p', { class: 'muted' }, T('Ein Schema färbt den Frame, seine Notizen, Formen, Texte und Linien. Karten, Tabellen, Bilder und Code behalten ihre Farben. „Standard“ setzt auf die üblichen Farben zurück, die Farben von vorher holt „Rückgängig“ zurück.')),
    h('div', { class: 'frame-style-split' }, h('div', { class: 'tpl-grid frame-styles', role: 'group', 'aria-label': T('Farbschemata') }, cards), big),
    real || !own.length ? null : h('p', { class: 'muted small' }, T('Der Frame ist zu voll für eine Vorschau. Das Bild zeigt ein Beispiel.')),
    h('div', { class: 'form-actions' }, h('button', { type: 'button', class: 'btn', onclick: () => m.close() }, T('Abbrechen')), ok)), { wide: true });
}

app.on('ctxItems', (items, sel, { only }) => {
  if (app.viewOnly || only !== 'frame' || !sel.every(styleable)) return;
  items.push({ label: T('Farbschema …'), icon: 'palette', group: 'format', onClick: () => openStyles(sel.map((f) => f.id)) });
});
