// Eingebettetes Board: nur ansehen, ohne Anmeldung. Die Seite kennt weder das Board noch ein Konto: Sie zeigt, was /api/embed zu ihrer
// Kennung liefert. Die Kennung steht hinter „#“ und erreicht so weder Protokolle noch die Seite, auf die ein Link führt.
import { T } from './i18n.js';
import { renderSvgDocument, safeLink, setBoardConfig } from './render.js';
import { iconsFor, onIconsLoaded } from './icons.js';
import { openLink } from './open-link.js';
import { boardBackground } from './util.js';

const REFRESH_MS = 60000;
const GONE_MS = 10 * 60000; // Nicht verfügbar kann vorübergehen: ein verborgener Frame, eine ruhende Freigabe
const MIN = 0.05, MAX = 8;
const $ = (id) => document.getElementById(id);
const stage = $('embed-stage'), note = $('embed-note'), bar = $('embed-bar');

let data = null, etag = '', home = null, view = null, moved = false, timer = null, gone = false, run = 0;

const token = () => location.hash.slice(1);
const say = (text) => {
  note.textContent = text;
  note.hidden = !text;
};

async function load() {
  // Ohne Cookies: Auch wer in diesem Browser angemeldet ist, sieht hier nur, was alle sehen
  const res = await fetch('/api/embed', { credentials: 'omit', cache: 'no-store', referrerPolicy: 'no-referrer', headers: { 'X-Embed-Token': token(), ...(etag ? { 'If-None-Match': etag } : {}) } });
  if (res.status === 304) return false;
  const body = await res.json().catch(() => ({}));
  if (!res.ok) throw Object.assign(new Error(body.error || T('Der Server ist gerade nicht erreichbar.')), { status: res.status });
  gone = false;
  data = body;
  etag = res.headers.get('etag') || '';
  return true;
}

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
  for (const el of stage.querySelectorAll('[data-link], [data-href]')) el.classList.add('embed-link');
  if (!view || !moved) view = fitted();
  paint();
  $('embed-name').textContent = data.name;
  document.title = data.name || T('Eingebettetes Board – vibeboard');
  say(data.elements.length ? '' : T('Hier ist noch nichts zu sehen.'));
}

async function refresh() {
  clearTimeout(timer);
  const mine = ++run;
  try {
    if (await load() && mine === run) {
      draw();
      iconsFor(data.elements).catch(() => {});
    }
  } catch (e) {
    if (mine !== run) return;
    // Widerrufen, abgelaufen oder verborgen: Das bisher Gezeigte verschwindet, und die Seite fragt nur noch selten nach
    if (e.status === 404) {
      gone = true;
      data = null;
      etag = '';
      stage.replaceChildren();
      $('embed-name').textContent = '';
      say(T('Dieses eingebettete Board ist nicht verfügbar.'));
    } else if (!data) say(e.status ? e.message : T('Der Server ist gerade nicht erreichbar.'));
  }
  if (mine === run) schedule();
}
function schedule() {
  clearTimeout(timer);
  // Etwas gestreut, damit viele offene Seiten nicht im selben Augenblick fragen
  if (!document.hidden) timer = setTimeout(refresh, (gone ? GONE_MS : REFRESH_MS) * (0.9 + Math.random() * 0.2));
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
  if (/^https?:/i.test(url)) openLink(url);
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
  if (!e.ctrlKey && !e.metaKey) return;
  e.preventDefault();
  const p = local(e);
  zoom(Math.exp(-Math.max(-60, Math.min(60, e.deltaY)) * 0.01), p.x, p.y);
}, { passive: false });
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
document.addEventListener('visibilitychange', () => (document.hidden ? clearTimeout(timer) : refresh()));
addEventListener('hashchange', () => {
  data = null;
  etag = '';
  view = null;
  moved = false;
  gone = false;
  stage.replaceChildren();
  refresh();
});
bar.hidden = false;
refresh();
