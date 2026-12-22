// Board auf Barrierefreiheit prüfen (WCAG 2.2 AA): Kontrast von Text und Linien, Bildbeschreibungen, Frame-Titel. Mit Korrektur per Klick.
// Geprüft wird die helle Darstellung, wie sie auch Exporte zeigen.
import { T, LOCALE } from './i18n.js';
import { h, modal, toast, throttle, luminance, contrastRatio, contrastText, blend, promptDialog, fontPx } from './util.js';
import { app, getEl, act, setEl, isLocked, isFolded, setSelection, fitTo, bounds, stage } from './core.js';
import { sortForRender, groundFor, shownFill, labelOutside } from './render.js';
import { describeEl, editAltText } from './ui.js';

const TEXT_MIN = 4.5, LARGE_MIN = 3, LINE_MIN = 3;
const MAX_SHOWN = 200;

const open = (c) => !c || c === 'none' || c === 'transparent';
const solid = (c) => blend(c, c, 1); // einheitlich #rrggbb
const contrast = (a, b) => contrastRatio(luminance(solid(a)), luminance(solid(b)));

// Große Schrift (ab 24 px, fett ab 18,66 px) braucht weniger Kontrast. Automatische Größe zählt als normale Schrift.
const minFor = (el, bold) => {
  const size = el.fontSize === 'auto' || el.fontSize == null ? 16 : fontPx(el.fontSize);
  return size >= 24 || (bold && size >= 18.66) ? LARGE_MIN : TEXT_MIN;
};

// Hintergrund, auf dem der Text eines Elements steht
function textGround(el, list) {
  const under = groundFor(el, list) || '#ffffff';
  if (el.type === 'shape' && (labelOutside(el.shape) || open(el.fill))) return under;
  return open(el.fill) ? under : shownFill(el, under);
}

// Bereiche mit eigener Farbe, die sich zu wenig abhebt
const badRun = (el, r, bg) => !!r.c && contrast(r.c, r.h || bg) < minFor(el, r.b ?? !!el.bold);

function textProblem(el, list) {
  if (!['sticky', 'shape', 'text'].includes(el.type) || !String(el.text || '').trim()) return null;
  const bg = textGround(el, list);
  const color = el.type === 'text' ? el.color : el.textColor;
  // Ohne eigene Farbe wählt vibeboard selbst eine lesbare
  const whole = !!color && contrast(color, bg) < minFor(el, !!el.bold);
  if (!whole && !(el.runs || []).some((r) => badRun(el, r, bg))) return null;
  const values = [...(whole ? [contrast(color, bg)] : []), ...(el.runs || []).filter((r) => badRun(el, r, bg)).map((r) => contrast(r.c, r.h || bg))];
  return { ratio: Math.min(...values), fix: (cur) => {
    const next = { ...cur };
    if (whole) {
      if (cur.type === 'text') next.color = contrastText(solid(bg));
      else delete next.textColor;
    }
    if (cur.runs) {
      next.runs = cur.runs.map((r) => {
        if (!badRun(cur, r, bg)) return r;
        const { c, ...rest } = r;
        return rest;
      }).filter((r) => Object.keys(r).some((k) => k !== 's' && k !== 'e'));
      if (!next.runs.length) delete next.runs;
    }
    return next;
  } };
}

function lineProblem(el, list) {
  if (el.type !== 'connector') return null;
  const color = el.stroke || '#1a1a1a', bg = groundFor({ id: el.id, ...bounds(el) }, list) || '#ffffff';
  const ratio = contrast(color, bg);
  if (ratio >= LINE_MIN) return null;
  return { ratio, fix: (cur) => {
    // Farbton behalten und nur so weit abdunkeln bzw. aufhellen, bis es reicht
    const to = contrastText(solid(bg)) === '#ffffff' ? '#ffffff' : '#000000';
    let next = solid(color);
    for (let a = 0.95; a >= 0 && contrast(next, bg) < LINE_MIN; a -= 0.05) next = blend(color, to, a);
    return { ...cur, stroke: next };
  } };
}

/** Alle Befunde: [{ id, kind, text, fix? }]. fix(el) liefert das korrigierte Element. */
export function findProblems() {
  const list = sortForRender([...app.els.values()].filter((el) => !el.hidden && !el.draft && !isFolded(el.id)));
  const titles = new Map();
  const isSlide = (el) => el.type === 'frame' && el.kind !== 'topic';
  for (const el of list) if (isSlide(el)) titles.set((el.title || '').trim(), (titles.get((el.title || '').trim()) || 0) + 1);
  const out = [];
  const num = (n) => n.toLocaleString(LOCALE, { maximumFractionDigits: 1, minimumFractionDigits: 1 });
  for (const el of list) {
    const text = textProblem(el, list), stroke = lineProblem(el, list);
    if (text) out.push({ id: el.id, kind: 'contrast', text: T`Textfarbe hebt sich zu wenig ab (Kontrast ${num(text.ratio)} : 1)`, fix: text.fix });
    if (stroke) out.push({ id: el.id, kind: 'contrast', text: T`Linie hebt sich zu wenig ab (Kontrast ${num(stroke.ratio)} : 1)`, fix: stroke.fix });
    if ((el.type === 'image' || el.type === 'file') && !(el.alt || '').trim() && !(el.type === 'file' && !el.preview)) out.push({ id: el.id, kind: 'alt', text: T('Bildbeschreibung fehlt') });
    if (isSlide(el)) {
      const t = (el.title || '').trim();
      if (!t) out.push({ id: el.id, kind: 'title', text: T('Frame ohne Titel') });
      else if (titles.get(t) > 1) out.push({ id: el.id, kind: 'title', text: T('Mehrere Frames tragen diesen Titel') });
    }
  }
  return out;
}

const mayFix = (id) => {
  const el = getEl(id);
  return !app.viewOnly && !!el && !el.hidden && !isLocked(el);
};

// Neu prüfen statt den alten Befund anwenden: Inzwischen kann jemand das Element geändert haben
function fixAll(ids) {
  const wanted = new Set(ids);
  const todo = findProblems().filter((p) => p.fix && wanted.has(p.id) && mayFix(p.id));
  act(() => todo.forEach((p) => setEl(p.fix(getEl(p.id)))));
  return todo.length;
}

async function rename(id) {
  const v = await promptDialog(T('Titel des Frames'), T('Ein eigener Titel hilft beim Zurechtfinden mit Bildschirmleser und Gliederung.'), getEl(id)?.title || '');
  if (v === null || !v.trim() || !mayFix(id)) return;
  act(() => setEl({ ...getEl(id), title: v.trim().slice(0, 200) }));
}

app.on('openA11yCheck', () => {
  const box = h('div', { class: 'element-list a11y-list' });
  const summary = h('p', { role: 'status' });
  let sig = null;
  const show = (id) => {
    const el = getEl(id);
    if (!el) return fill();
    m.close();
    setSelection([id]);
    fitTo(bounds(el), { maxZ: 1.5, pad: 200 });
    stage.focus({ preventScroll: true });
  };
  const row = (p) => {
    const name = describeEl(getEl(p.id), 80);
    const fix = !mayFix(p.id) ? null
      : p.kind === 'contrast' ? [T('Beheben'), () => fixAll([p.id])]
      : p.kind === 'alt' ? [T('Beschreiben …'), () => editAltText(p.id)]
      : [T('Umbenennen …'), () => rename(p.id)];
    return h('li', { 'data-id': p.id }, h('button', { type: 'button', class: 'btn block', onclick: () => show(p.id) }, name, h('span', { class: 'muted small a11y-what' }, p.text)),
      fix ? h('button', { type: 'button', class: 'btn small', 'aria-label': `${fix[0]} ${name}`, onclick: async () => { await fix[1](); fill(); } }, fix[0]) : null);
  };
  const fill = () => {
    const list = findProblems();
    const next = JSON.stringify(list.map((p) => [p.id, p.text, mayFix(p.id), describeEl(getEl(p.id), 80)]));
    if (next === sig) return;
    sig = next;
    const at = [...box.querySelectorAll('li button')].indexOf(document.activeElement);
    summary.textContent = !list.length ? T('Keine Probleme gefunden.') : list.length === 1 ? T('1 Stelle gefunden.') : T`${list.length} Stellen gefunden.`;
    const groups = [['contrast', T('Kontrast')], ['alt', T('Bildbeschreibungen')], ['title', T('Frame-Titel')]];
    box.replaceChildren(...groups.map(([kind, title]) => {
      const part = list.filter((p) => p.kind === kind);
      if (!part.length) return null;
      const fixable = part.filter((p) => p.fix && mayFix(p.id));
      return h('section', {}, h('h3', {}, h('span', { class: 'section-name' }, `${title} (${part.length})`),
        fixable.length > 1 ? h('button', { type: 'button', class: 'btn small', onclick: () => {
          const n = fixAll(fixable.map((p) => p.id));
          toast(T`${n} Stellen behoben. Rückgängig nimmt alles zusammen zurück.`, 4000);
          fill();
        } }, T('Alle beheben')) : null),
      h('ul', {}, part.slice(0, MAX_SHOWN).map(row)), part.length > MAX_SHOWN ? h('p', { class: 'muted small' }, T`Gezeigt werden die ersten ${MAX_SHOWN}.`) : null);
    }).filter(Boolean));
    // Nach dem Beheben verschwindet die Zeile: Der Fokus rückt auf die nächste statt verloren zu gehen
    if (at >= 0) (box.querySelectorAll('li button')[at] || box.querySelector('li button') || m.box.querySelector('button'))?.focus();
  };
  const watch = throttle(fill, 500);
  const m = modal(T('Barrierefreiheit prüfen'), h('div', { class: 'form' },
    h('p', { class: 'muted' }, T('Geprüft werden Textfarben von Notizen, Formen und Texten (4,5 : 1, große Schrift 3 : 1), Linien (3 : 1), Bildbeschreibungen und Frame-Titel in der hellen Darstellung. Ob Inhalte verständlich sind, kann nur ein Mensch beurteilen.')),
    summary, box), { onClose: () => app.off('render', watch) });
  fill();
  app.on('render', watch);
});
