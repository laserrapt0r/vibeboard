// Bereich hervorheben: Alles andere wird für alle abgedunkelt. Jede Person kann das für sich aufheben, bedienen lässt sich das Board weiter.
import { T } from './i18n.js';
import { h, ICONS, toast } from './util.js';
import { app, stage, getEl, bounds, toScreen, toWorld, fitTo, selectionBounds, visibleRect } from './core.js';
import { menu } from './ui.js';
import { toolsReserved } from './moderation.js';

const shade = h('div', { id: 'spotlight', class: 'hidden', 'aria-hidden': 'true' });
stage.append(shade);
const bar = h('div', { id: 'spotlight-bar', class: 'panel hidden', role: 'status' });
document.body.append(bar);

let dismissed = null; // at der Hervorhebung, die diese Person für sich aufgehoben hat
let local = null; // eigene Hervorhebung in einer Präsentation nur für mich

const shared = () => {
  const s = app.session.spotlight;
  if (!s) return null;
  if (!s.frame) return s;
  // Gelöscht oder für diese Person verborgen: Dann gibt es nichts hervorzuheben, statt alles zu verdunkeln
  const f = getEl(s.frame);
  return f && !f.hidden ? { ...bounds(f), at: s.at } : null;
};
const mayLead = () => !app.viewOnly && !toolsReserved();

function place() {
  const s = shared();
  const r = local || (s && s.at !== dismissed ? s : null);
  shade.classList.toggle('hidden', !r);
  if (!r) return;
  const a = toScreen(r.x, r.y), b = toScreen(r.x + r.w, r.y + r.h);
  Object.assign(shade.style, { left: a.x + 'px', top: a.y + 'px', width: b.x - a.x + 'px', height: b.y - a.y + 'px' });
}

function render() {
  place();
  const s = shared();
  bar.classList.toggle('hidden', !s);
  if (!s) return;
  const off = s.at === dismissed;
  const frame = app.session.spotlight.frame && getEl(app.session.spotlight.frame);
  const sig = JSON.stringify([s.at, off, frame?.title, mayLead()]);
  if (bar.dataset.sig === sig) return;
  bar.dataset.sig = sig;
  bar.replaceChildren(
    h('span', { class: 'pm-icon', html: ICONS.spotlight }),
    h('span', {}, frame ? T`Hervorgehoben: ${frame.title || T('Frame')}` : T('Ein Bereich ist hervorgehoben')),
    h('button', { class: 'btn small', onclick: () => fitTo(shared() || visibleRect(), { pad: 80, maxZ: 4 }) }, T('Hingehen')),
    h('button', { class: 'btn small', 'data-key': 'mine', onclick: () => {
      dismissed = off ? null : s.at;
      render();
    } }, off ? T('Wieder abdunkeln') : T('Für mich aufheben')),
    ...(mayLead() ? [h('button', { class: 'btn small primary', 'data-key': 'all', onclick: () => setSpotlight(null) }, T('Für alle beenden'))] : []));
}

/** area: { frame } oder { x, y, w, h }, null beendet */
export function setSpotlight(area) {
  app.sync.op({ op: 'spotlight', spotlight: area });
}

export function localSpotlight(area) {
  local = area;
  render();
}

/** Bereich mit Maus, Finger oder Stift aufziehen. Liefert null bei Abbruch (Esc) oder einem zu kleinen Bereich. */
export function pickArea() {
  return new Promise((resolve) => {
    const box = h('div', { class: 'area-pick-box hidden' });
    const layer = h('div', { class: 'area-pick', tabindex: '-1', role: 'application', 'aria-label': T('Bereich aufziehen, Esc bricht ab') }, box);
    let from = null;
    const done = (r) => {
      layer.remove();
      document.removeEventListener('keydown', key, true);
      resolve(r);
    };
    const key = (e) => {
      if (e.key !== 'Escape') return;
      e.preventDefault();
      e.stopImmediatePropagation();
      done(null);
    };
    const rect = (e) => ({ x: Math.min(from.x, e.clientX), y: Math.min(from.y, e.clientY), w: Math.abs(from.x - e.clientX), h: Math.abs(from.y - e.clientY) });
    layer.addEventListener('pointerdown', (e) => {
      if (from || e.button) return;
      e.preventDefault();
      from = { x: e.clientX, y: e.clientY, id: e.pointerId };
      layer.setPointerCapture(e.pointerId);
    });
    layer.addEventListener('pointermove', (e) => {
      if (from?.id !== e.pointerId) return;
      const r = rect(e);
      box.classList.remove('hidden');
      Object.assign(box.style, { left: r.x + 'px', top: r.y + 'px', width: r.w + 'px', height: r.h + 'px' });
    });
    layer.addEventListener('pointerup', (e) => {
      if (from?.id !== e.pointerId) return;
      const r = rect(e);
      if (r.w < 12 || r.h < 12) return done(null);
      const a = toWorld(r.x, r.y), b = toWorld(r.x + r.w, r.y + r.h);
      done({ x: a.x, y: a.y, w: b.x - a.x, h: b.y - a.y });
    });
    layer.addEventListener('pointercancel', () => done(null));
    document.addEventListener('keydown', key, true);
    document.body.append(layer);
    layer.focus();
    toast(T('Ziehe den Bereich auf, der hell bleiben soll'), 3000);
  });
}

app.on('session', (kind) => (kind === 'all' || kind === 'spotlight' || kind === 'moderation') && render());
app.on('view', place);
app.on('render', () => (app.session.spotlight || local) && render());

app.on('ctxItems', (items, sel, { one }) => {
  if (one?.type !== 'frame' || one.kind === 'topic' || one.concealed || one.priv || !mayLead()) return;
  const on = app.session.spotlight?.frame === one.id;
  items.push({ label: on ? T('Hervorhebung beenden') : T('Für alle hervorheben'), icon: 'spotlight', group: 'collab', onClick: () => setSpotlight(on ? null : { frame: one.id }) });
});

app.on('moderateItems', (list) => {
  if (!mayLead()) return;
  const on = !!app.session.spotlight;
  list.push({ key: 'spotlight', order: 35, label: on ? T('Hervorhebung beenden') : T('Bereich hervorheben'), icon: 'spotlight', active: on, onClick: (anchor) => {
    if (on) return setSpotlight(null);
    const b = app.sel.size ? selectionBounds() : null;
    menu(anchor, [
      { header: T('Bereich hervorheben') },
      b ? { label: T('Auswahl'), icon: 'select', onClick: () => setSpotlight({ x: b.x - 20, y: b.y - 20, w: b.w + 40, h: b.h + 40 }) } : null,
      { label: T('Bereich aufziehen'), icon: 'spotlight', onClick: async () => {
        const r = await pickArea();
        if (r) setSpotlight(r);
      } },
    ].filter(Boolean));
  } });
});
