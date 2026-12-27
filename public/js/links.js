// Links an Elementen: Adressen im Netz und Verweise auf andere Elemente desselben Boards, mit Rückweg
import { T } from './i18n.js';
import { h, composing, modal, toast, ICONS } from './util.js';
import { openLink } from './open-link.js';
import { app, act, bounds, frames, getEl, setEl, setSelection, fitTo, isLocked, isFolded, revealFolded, animateView, wordStyle, formatWords, currentEditor } from './core.js';
import { safeLink, LINKABLE, MAX_LINK } from './render.js';
import { describeEl, buildCtx } from './ui.js';
import { presenting, presentElement } from './collab.js';

const MAX_TRAIL = 20;
const MAX_CHOICES = 60;
// Absichtlich eine einzige Meldung: Ob es das Ziel nicht mehr gibt oder ob es privat oder verborgen ist, geht niemanden etwas an
const gone = () => toast(T('Das Ziel gibt es nicht mehr oder es ist für dich nicht sichtbar.'), 4000);

/* ---------------- Springen und zurück ---------------- */

const trail = []; // Ansichten, von denen aus gesprungen wurde
const bar = h('div', { id: 'link-back', class: 'panel chrome hidden', role: 'group', 'aria-label': T('Rückweg nach einem Sprung') },
  h('button', { type: 'button', class: 'btn small', onclick: goBack }, h('span', { html: ICONS.chevLeft }), T('Zurück')),
  h('button', { type: 'button', class: 'icon-btn', title: T('Schließen'), html: ICONS.close, onclick: () => {
    trail.length = 0;
    showBar();
  } }));
document.body.append(bar);

const showBar = () => bar.classList.toggle('hidden', !trail.length);

function goBack() {
  const from = trail.pop();
  showBar();
  if (!from) return;
  animateView(from.view);
  if (getEl(from.id) && !isFolded(from.id)) setSelection([from.id]);
}

export function followLink(id, fromId = null) {
  // Wer einer Präsentation folgt, bleibt bei der gezeigten Folie
  if (document.body.classList.contains('audience')) return;
  const target = getEl(id);
  if (!target || target.hidden) return gone();
  if (presenting()) return presentElement(target);
  if (isFolded(id)) {
    revealFolded(id);
    // Wer nicht bearbeiten darf, kann den Ast nicht aufklappen: Der Hinweis dazu steht schon da
    if (isFolded(id)) return;
  }
  trail.push({ view: { ...app.view }, id: fromId });
  if (trail.length > MAX_TRAIL) trail.shift();
  setSelection([id]);
  if (target.type === 'frame') fitTo({ x: target.x, y: target.y, w: target.w, h: target.h }, { pad: 40, maxZ: 4 });
  else fitTo(bounds(target), { maxZ: 1.5, pad: 200 });
  showBar();
}

app.on('followLink', followLink);

/** Link an einem Wort öffnen: ein Element dieses Boards direkt, alles andere in einem neuen Tab */
export function openWordLink(href, fromId = null) {
  const url = safeLink(href);
  const own = url && ownElement(url);
  if (own) followLink(own, fromId);
  else if (url) openLink(url);
}
app.on('openWordLink', openWordLink);

/* ---------------- Dialog ---------------- */

// Ein kopierter „Link zu diesem Element“ desselben Boards wird zum Verweis: Er springt, statt das Board neu zu öffnen
function ownElement(value) {
  let url;
  try {
    url = new URL(value.trim());
  } catch {
    return null;
  }
  const m = /^#el=([\w-]{1,64})$/.exec(url.hash);
  return m && url.origin === location.origin && url.pathname.replace(/\/$/, '') === `/board/${encodeURIComponent(app.boardId)}` ? m[1] : null;
}

const canLink = (el) => !!el && !app.viewOnly && LINKABLE.has(el.type) && !el.hidden && !isLocked(el);

// Link für die beim Schreiben markierten Wörter. Das Feld bleibt dabei offen und behält seine Markierung.
function editWordLink(words) {
  const save = (l) => {
    m.close();
    currentEditor().focus({ preventScroll: true });
    if (!formatWords({ l })) toast(T('Das Element lässt sich gerade nicht ändern.'));
  };
  const address = h('input', { type: 'text', value: words.link || 'https://', inputmode: 'url' });
  const form = h('form', { class: 'form', onsubmit: (e) => {
    e.preventDefault();
    const v = address.value.trim();
    if (!v || v === 'https://') return save(null);
    const href = safeLink(v);
    if (href.length > globalThis.TextRuns.MAX_LINK) return toast(T`Die Adresse ist zu lang (höchstens ${globalThis.TextRuns.MAX_LINK} Zeichen).`, 4000);
    if (!globalThis.TextRuns.validValue('l', href)) return toast(T('Bitte eine gültige http(s)-Adresse angeben'));
    save(href);
  } },
  h('label', {}, T('Adresse (leer lassen zum Entfernen)'), address),
  h('p', { class: 'muted small' }, T('Öffnen: Strg+Klick auf das Wort, beim Betrachten genügt ein Klick.')),
  h('div', { class: 'form-actions' },
    words.link ? h('button', { type: 'button', class: 'btn danger', onclick: () => save(null) }, T('Link entfernen')) : null,
    h('button', { type: 'button', class: 'btn', onclick: () => {
      m.close();
      currentEditor().focus({ preventScroll: true });
    } }, T('Abbrechen')),
    h('button', { type: 'submit', class: 'btn primary' }, T('OK'))));
  const m = modal(T('Link für markierte Wörter'), form);
  setTimeout(() => {
    address.focus();
    address.select();
  }, 0);
}

function editLink(id) {
  const el = getEl(id);
  if (!canLink(el)) return;
  const words = app.editing?.id === id ? wordStyle() : null;
  if (words) return editWordLink(words);
  const target = el.linkTo ? getEl(el.linkTo) : null;
  const save = (patch) => {
    m.close();
    const cur = getEl(id);
    if (!canLink(cur)) return toast(T('Das Element lässt sich gerade nicht ändern.'));
    act(() => setEl({ ...cur, link: undefined, linkTo: undefined, ...patch }));
    // Der Link-Knopf der Leiste zeigt, ob und wohin das Element verlinkt
    buildCtx();
  };
  const linkTo = (to) => {
    if (to === id) return toast(T('Ein Element kann nicht auf sich selbst verweisen'));
    if (!getEl(to) || getEl(to).hidden) return gone();
    save({ linkTo: to });
  };
  const address = h('input', { type: 'text', value: el.link || (el.linkTo ? '' : 'https://'), inputmode: 'url' });
  const search = h('input', { type: 'search', placeholder: T('Frame oder Element suchen …'), 'aria-label': T('Frame oder Element suchen …') });
  const list = h('ul', { class: 'element-list link-targets', 'aria-label': T('Ziele auf diesem Board') });
  const order = new Map(frames().map((f, i) => [f.id, i]));
  const choices = [...app.els.values()]
    .filter((e) => e.id !== id && !e.hidden && !['comment', 'connector', 'pen'].includes(e.type))
    .sort((a, b) => (order.get(a.id) ?? 1e9) - (order.get(b.id) ?? 1e9) || a.y - b.y || a.x - b.x)
    .map((e) => ({ id: e.id, label: describeEl(e) }));
  const fill = () => {
    const words = search.value.toLowerCase().split(/\s+/).filter(Boolean);
    const hits = choices.filter((c) => words.every((w) => c.label.toLowerCase().includes(w)));
    const rows = hits.slice(0, MAX_CHOICES).map((c) => h('li', {}, h('button', { type: 'button', class: 'btn block' + (c.id === el.linkTo ? ' primary' : ''), 'data-id': c.id, onclick: () => linkTo(c.id) }, c.label)));
    if (!hits.length) rows.push(h('li', { class: 'muted' }, T('Nichts gefunden')));
    else if (hits.length > MAX_CHOICES) rows.push(h('li', { class: 'muted' }, T`… und ${hits.length - MAX_CHOICES} weitere: bitte suchen`));
    list.replaceChildren(...rows);
  };
  search.addEventListener('input', fill);
  // Enter im Suchfeld nimmt den ersten Treffer, statt die Adresse abzuschicken
  search.addEventListener('keydown', (e) => {
    if (e.key !== 'Enter' || composing(e)) return;
    e.preventDefault();
    if (search.value.trim()) list.querySelector('button')?.click();
  });
  const form = h('form', { class: 'form', onsubmit: (e) => {
    e.preventDefault();
    const v = address.value.trim();
    const own = ownElement(v);
    if (own) return linkTo(own);
    if (!v || v === 'https://') return el.linkTo ? m.close() : save({});
    const href = safeLink(v);
    if (!href) return toast(T('Bitte eine gültige http(s)-Adresse angeben'));
    // Der Server verwürfe sie stillschweigend: Der Link stünde nur hier und wäre nach dem Neuladen weg
    if (href.length > MAX_LINK) return toast(T`Die Adresse ist zu lang (höchstens ${MAX_LINK} Zeichen).`, 4000);
    save({ link: href });
  } },
  h('label', {}, T('Adresse (leer lassen zum Entfernen)'), address),
  h('div', { class: 'link-pick' }, h('div', { class: 'pop-title' }, T('Oder ein Ziel auf diesem Board')),
    el.linkTo ? h('p', { class: 'muted small' }, target && !target.hidden ? T`Aktuelles Ziel: ${describeEl(target)}` : T('Das bisherige Ziel gibt es nicht mehr oder es ist für dich nicht sichtbar.')) : null,
    search, list),
  h('div', { class: 'form-actions' },
    el.link || el.linkTo ? h('button', { type: 'button', class: 'btn danger', onclick: () => save({}) }, T('Link entfernen')) : null,
    h('button', { type: 'button', class: 'btn', onclick: () => m.close() }, T('Abbrechen')),
    h('button', { type: 'submit', class: 'btn primary' }, T('OK'))));
  fill();
  const m = modal(T('Link'), form);
  setTimeout(() => {
    address.focus();
    address.select();
  }, 0);
}

app.on('editLink', editLink);
