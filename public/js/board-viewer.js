// Ein Board nur zum Ansehen: zeichnen, verschieben, vergrößern. Gemeinsam für die Einbettung (embed.js) und das Display (display.js); beide Seiten
// haben dieselben Elemente „embed-…“. Woher der Inhalt kommt und wie lange er gilt, entscheidet die jeweilige Seite.
import { T } from './i18n.js';
import { renderSvgDocument, safeLink, setBoardConfig } from './render.js';
import { iconsFor, onIconsLoaded } from './icons.js';
import { openLink } from './open-link.js';
import { boardBackground } from './util.js';

const MIN = 0.05, MAX = 8;
const $ = (id) => document.getElementById(id);
const stage = $('embed-stage'), note = $('embed-note');

let data = null, home = null, view = null, moved = false;
// Am Display: Das Rad vergrößert ohne Strg, denn es gibt keine umgebende Seite. Links öffnen sich nicht, sie führten das Gerät vom Board weg.
let display = false;

export const say = (text) => {
  note.textContent = text;
  note.hidden = !text;
};

/** Inhalt zeigen; Ausschnitt und Vergrößerung bleiben, sobald jemand sie verändert hat */
export function showBoard(next) {
  data = next;
  draw();
  iconsFor(data.elements).catch(() => {});
}
/** Nichts bleibt stehen, auch nicht der Name */
export function clearBoard() {
  data = null;
  view = null;
  moved = false;
  stage.replaceChildren();
  $('embed-name').textContent = '';
}
export const onDisplay = () => (display = true);

/* ---------------- Ansicht ---------------- */

const svg = () => stage.querySelector('svg');
const size = () => ({ w: Math.max(1, stage.clientWidth), h: Math.max(1, stage.clientHeight) });

function fitted() {
  const s = size(), k = Math.min(s.w / home.w, s.h / home.h, 2);
  return { k, x: home.x + home.w / 2 - s.w / k / 2, y: home.y + home.h / 2 - s.h / k / 2 };
}
function paint() {
  if (!svg() || !view) return;
  const s = size();
  svg().setAttribute('viewBox', `${view.x} ${view.y} ${s.w / view.k} ${s.h / view.k}`);
}
function fit() {
  moved = false;
  if (home) view = fitted();
  paint();
}
function zoom(factor, px = size().w / 2, py = size().h / 2) {
  if (!view) return;
  const k = Math.max(Math.min(MIN, fitted().k), Math.min(MAX, view.k * factor));
  view = { k, x: view.x + px / view.k - px / k, y: view.y + py / view.k - py / k };
  moved = true;
  paint();
}
function pan(dx, dy) {
  if (!view) return;
  view = { ...view, x: view.x - dx / view.k, y: view.y - dy / view.k };
  moved = true;
  paint();
}

function draw() {
  setBoardConfig({ layers: data.layers });
  document.documentElement.style.setProperty('--board', boardBackground(data) || 'var(--canvas)');
  const r = renderSvgDocument(data.elements, { background: null, board: boardBackground(data), ids: true, seesConcealed: false, ...(data.frame ? { bounds: data.frame, padding: 24 } : {}) });
  home = r.viewBox;
  stage.innerHTML = r.svg;
  svg().removeAttribute('width');
  svg().removeAttribute('height');
  if (!display) for (const el of stage.querySelectorAll('[data-link], [data-href]')) el.classList.add('embed-link');
  if (!view || !moved) view = fitted();
  paint();
  $('embed-name').textContent = data.name;
  say(data.elements.length ? '' : T('Hier ist noch nichts zu sehen.'));
}

/* ---------------- Bedienung ---------------- */

const pointers = new Map();
let start = null, travelled = 0;
const spread = () => {
  const [a, b] = [...pointers.values()];
  return { d: Math.hypot(a.x - b.x, a.y - b.y), x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
};
const local = (e) => {
  const r = stage.getBoundingClientRect();
  return { x: e.clientX - r.left, y: e.clientY - r.top };
};

function follow(target) {
  const hit = target.closest?.('[data-link], [data-href]');
  let url = hit ? safeLink(hit.dataset.link || hit.dataset.href) : '';
  if (!hit) {
    const id = target.closest?.('[data-id]')?.dataset.id, el = id && data?.elements.find((x) => x.id === id);
    if (el?.type === 'link') url = safeLink(el.url);
  }
  if (/^https?:/i.test(url) && !display) openLink(url);
}

stage.addEventListener('pointerdown', (e) => {
  if (e.pointerType === 'mouse' && e.button !== 0) return;
  if (!pointers.size) travelled = 0;
  pointers.set(e.pointerId, local(e));
  start = e.target;
  stage.setPointerCapture(e.pointerId);
});
stage.addEventListener('pointermove', (e) => {
  const old = pointers.get(e.pointerId);
  if (!old) return;
  const now = local(e);
  travelled += Math.hypot(now.x - old.x, now.y - old.y);
  if (pointers.size === 2) {
    const before = spread();
    pointers.set(e.pointerId, now);
    const after = spread();
    pan(after.x - before.x, after.y - before.y);
    if (before.d > 0) zoom(after.d / before.d, after.x, after.y);
    return;
  }
  pointers.set(e.pointerId, now);
  if (travelled > 4) pan(now.x - old.x, now.y - old.y);
});
const end = (e) => {
  if (!pointers.delete(e.pointerId)) return;
  if (e.type === 'pointerup' && travelled <= 4 && start) follow(start);
  start = null;
};
stage.addEventListener('pointerup', end);
stage.addEventListener('pointercancel', end);
// Ohne Strg rollt die umgebende Seite weiter: Ein eingebettetes Board soll niemanden beim Lesen festhalten
stage.addEventListener('wheel', (e) => {
  if (!display && !e.ctrlKey && !e.metaKey) return;
  e.preventDefault();
  const p = local(e);
  zoom(Math.exp(-Math.max(-60, Math.min(60, e.deltaY)) * 0.01), p.x, p.y);
}, { passive: false });
// Safari am Mac: Aufziehen auf dem Trackpad kommt als eigenes Ereignis, nicht als Rad mit Strg
let gestureScale = 1;
for (const type of ['gesturestart', 'gesturechange']) {
  stage.addEventListener(type, (e) => {
    e.preventDefault();
    const p = local(e), f = type === 'gesturestart' ? 1 : e.scale / gestureScale;
    gestureScale = type === 'gesturestart' ? 1 : e.scale;
    if (!pointers.size && f !== 1) zoom(f, p.x, p.y);
  }, { passive: false });
}
stage.addEventListener('keydown', (e) => {
  const step = { ArrowLeft: [60, 0], ArrowRight: [-60, 0], ArrowUp: [0, 60], ArrowDown: [0, -60] }[e.key];
  if (step) pan(...step);
  else if (e.key === '+' || e.key === '=') zoom(1.25);
  else if (e.key === '-') zoom(0.8);
  else if (e.key === '0') fit();
  else return;
  e.preventDefault();
});
$('embed-in').onclick = () => zoom(1.25);
$('embed-out').onclick = () => zoom(0.8);
$('embed-fit').onclick = fit;

let redraw = null;
onIconsLoaded(() => {
  clearTimeout(redraw);
  redraw = setTimeout(() => data && draw(), 50);
});
new ResizeObserver(() => (moved ? paint() : fit())).observe(stage);
$('embed-bar').hidden = false;
