// Farbschemata für einen Frame und seinen Inhalt: reine Berechnung ohne Board, die Bedienung steht in frame-style-dialog.js.
// Geändert werden nur vorhandene Farbfelder. Gleichfarbiges bleibt gleichfarbig, Neutrales bleibt neutral, Text und Linien bleiben lesbar.
import { T } from './i18n.js';
import { contrastRatio, inkOn, luminance } from './util.js';
import { groundFor, labelOutside, shownFill, sortForRender, elBounds } from './render.js';
import { isIconKey } from './icons.js';

// ground: Fläche des Frames. surface: neutrale Flächen darauf. ink: Text. line: Linien und Rahmen, auf ground (3 : 1) und als
// Beschriftung auf Weiß (4,5 : 1) lesbar. accents: Farben für Notizen, Formen und hinterlegte Texte.
export const FRAME_STYLES = [
  { id: 'standard', name: T('Standard'), ground: '#ffffff', surface: '#f4f4f5', ink: '#1a1a1a', line: '#1a1a1a', accents: ['#fff9b1', '#a6ccf5', '#93d275', '#ff9d48', '#c9b2e8', '#ffcee0'] },
  { id: 'ocean', name: T('Meer'), ground: '#eef6fc', surface: '#fdfeff', ink: '#0b2f4a', line: '#1f5f8b', accents: ['#b9dcf5', '#1f6fa8', '#c4ebe6', '#0f766e', '#dbe4ff', '#ffe3b0'] },
  { id: 'forest', name: T('Wald'), ground: '#f1f7ee', surface: '#fdfffc', ink: '#1d3520', line: '#3d6b43', accents: ['#c8e6b8', '#2f6f3e', '#e9edb4', '#7a5a2b', '#bfe3d5', '#f6d9b0'] },
  { id: 'sunset', name: T('Abendrot'), ground: '#fff5ee', surface: '#fffdfb', ink: '#4a1d12', line: '#a03c1f', accents: ['#ffd2b0', '#b5401c', '#ffe6a3', '#9c2f55', '#f8c6cf', '#ecd6f2'] },
  { id: 'lavender', name: T('Lavendel'), ground: '#f6f2fd', surface: '#fefdff', ink: '#2e1f52', line: '#6741b8', accents: ['#dccff7', '#6a45bd', '#f5cfe6', '#a12e78', '#cfd9fa', '#d3efe4'] },
  { id: 'stone', name: T('Schiefer'), ground: '#eff0f2', surface: '#fbfbfc', ink: '#22262d', line: '#4f5865', accents: ['#c9d1dc', '#475467', '#d9cfc0', '#6f5d49', '#bcd3d1', '#e3c9c9'] },
  { id: 'contrast', name: T('Hoher Kontrast'), ground: '#ffffff', surface: '#ffffff', ink: '#000000', line: '#000000', accents: ['#ffe600', '#00338d', '#00e0b8', '#8a0030', '#ffb000', '#4b0082'] },
  { id: 'night', name: T('Nacht'), ground: '#161c28', surface: '#263043', ink: '#eef2f8', line: '#5872a2', accents: ['#f2cc60', '#7fb2f0', '#6fd3b5', '#f19a7b', '#b9a5f2', '#ef9fc0'] },
];
const byId = new Map(FRAME_STYLES.map((s) => [s.id, s]));

const lower = (c) => String(c || '').trim().toLowerCase();
const open = (c) => !c || lower(c) === 'none' || lower(c) === 'transparent';
const six = (c) => {
  const m = /^#([0-9a-f]{3,8})$/.exec(lower(c));
  if (!m) return null;
  return '#' + (m[1].length < 6 ? [...m[1]].map((d) => d + d).join('') : m[1]).slice(0, 6);
};
const ratio = (a, b) => contrastRatio(luminance(a), luminance(b));

// Farben der Schemata behalten beim Wechsel ihre Aufgabe
const SURFACES = new Set(FRAME_STYLES.flatMap((s) => [s.ground, s.surface]));
const INKS = new Set(FRAME_STYLES.flatMap((s) => [s.ink, s.line]));
const PLACES = new Map(FRAME_STYLES.flatMap((s) => s.accents.map((c, i) => [c, i])));

// 'surface', 'ink' oder null für eine Farbe
function roleOf(c) {
  if (SURFACES.has(c)) return 'surface';
  if (INKS.has(c)) return 'ink';
  if (PLACES.has(c)) return null;
  const v = [1, 3, 5].map((i) => parseInt(c.slice(i, i + 2), 16));
  if (Math.max(...v) - Math.min(...v) >= 24) return null;
  return luminance(c) < 0.08 ? 'ink' : 'surface';
}

// Was ein Schema färbt. Karten, Tabellen, Bilder, Code, Dateien und Diagramme haben eigene Flächen und bleiben, wie sie sind.
export const STYLABLE = new Set(['frame', 'sticky', 'shape', 'text', 'connector', 'pen']);

const without = (el, key) => {
  const next = { ...el };
  delete next[key];
  return next;
};
const differs = (a, b) => ['fill', 'stroke', 'color', 'textColor', 'runs'].some((k) => JSON.stringify(a[k]) !== JSON.stringify(b[k]));

/**
 * Schema auf einen Frame und seinen Inhalt anwenden. els: Inhalt ohne den Frame. fixed(el): darf nicht geändert werden, zählt aber als Untergrund.
 * Liefert die geänderten Elemente; was schon passt, fehlt darin.
 */
export function styleFrame(frame, els, id, fixed = () => false) {
  const s = byId.get(id);
  if (!s) return [];
  const list = sortForRender([frame, ...els]);
  const map = new Map(list.map((e) => [e.id, e])), get = (k) => map.get(k);

  /* Bunte Flächen der Reihe nach verteilen, bekannte Farben behalten ihren Platz */
  const places = new Map();
  const fills = list.filter((e) => ['sticky', 'shape', 'text'].includes(e.type) && !fixed(e) && !open(e.fill) && !isIconKey(e.shape)).map((e) => six(e.fill)).filter((c) => c && !roleOf(c));
  for (const c of fills) if (PLACES.has(c)) places.set(c, PLACES.get(c));
  const taken = new Set(places.values());
  let next = 0;
  for (const c of fills) {
    if (places.has(c)) continue;
    while (taken.has(next) && taken.size < s.accents.length) next = (next + 1) % s.accents.length;
    places.set(c, next);
    taken.add(next);
    next = (next + 1) % s.accents.length;
  }
  const fillFor = (e) => {
    if (e.type === 'frame') return e.id === frame.id ? s.ground : s.surface;
    const c = six(e.fill || (e.type === 'sticky' ? '#fff9b1' : ''));
    if (!c) return e.fill; // Farben mit eigener Schreibweise (rgba) kommen nur aus Importen
    const role = roleOf(c);
    return role === 'surface' ? s.surface : role === 'ink' ? s.ink : s.accents[places.get(c) ?? 0];
  };

  /* Erst alle Flächen, dann Text und Linien passend zu dem, was darunterliegt */
  const filled = list.map((e) => {
    if (fixed(e) || !STYLABLE.has(e.type) || e.type === 'connector' || e.type === 'pen' || isIconKey(e.shape)) return e;
    if (e.type !== 'frame' && e.type !== 'sticky' && open(e.fill)) return e;
    return { ...e, fill: fillFor(e) };
  });
  const areas = filled.filter((e) => ['sticky', 'shape', 'frame'].includes(e.type));
  const at = new Map(areas.map((e, i) => [e.id, i]));
  const order = new Map(filled.map((e, i) => [e.id, i]));
  // Flächen unter einem Element, in Zeichenreihenfolge
  const under = (e) => {
    let to = at.get(e.id);
    if (to === undefined) {
      const mine = order.get(e.id);
      let lo = 0, hi = areas.length;
      while (lo < hi) {
        const mid = (lo + hi) >> 1;
        if (order.get(areas[mid].id) < mine) lo = mid + 1;
        else hi = mid;
      }
      to = lo;
    }
    let below = areas.slice(0, to), b = e;
    if (e.type === 'connector') {
      // Eine Linie läuft an Formen vorbei: Für sie zählt nur, was sie ganz umschließt
      b = elBounds(e, get);
      below = below.filter((a) => a.x <= b.x && a.y <= b.y && a.x + a.w >= b.x + b.w && a.y + a.h >= b.y + b.h);
    }
    return six(groundFor({ id: '', x: b.x, y: b.y, w: b.w, h: b.h }, below, s.ground)) || s.ground;
  };
  const inkFor = (bg) => (ratio(s.ink, bg) >= 4.5 ? s.ink : inkOn(bg));
  const lineFor = (bg) => (ratio(s.line, bg) >= 3 ? s.line : inkOn(bg));
  // Einzeln gefärbte Wörter bleiben, solange man sie lesen kann
  const words = (e, bg) => {
    if (!Array.isArray(e.runs) || !e.runs.some((r) => r.c && !r.h && ratio(six(r.c) || '#000000', bg) < 4.5)) return e;
    const runs = globalThis.TextRuns.clean(e.runs.map((r) => (r.c && !r.h && ratio(six(r.c) || '#000000', bg) < 4.5 ? without(r, 'c') : r)), String(e.text || '').length);
    return runs.length ? { ...e, runs } : without(e, 'runs');
  };
  const out = [];
  filled.forEach((e, i) => {
    if (fixed(e) || !STYLABLE.has(e.type)) return;
    let n = e;
    if (e.type === 'frame') n = e.stroke ? without(e, 'stroke') : e;
    else {
      const bg = under(e);
      if (e.type === 'connector') n = { ...e, stroke: lineFor(bg) };
      else if (e.type === 'pen') n = ratio(six(e.stroke) || '#1a1a1a', bg) < 3 ? { ...e, stroke: lineFor(bg) } : e;
      else if (e.type === 'text') {
        const base = open(e.fill) ? bg : six(e.fill) || bg;
        n = words({ ...e, color: inkFor(base) }, base);
      } else if (isIconKey(e.shape)) n = words({ ...e, stroke: inkFor(bg), textColor: inkFor(bg) }, bg);
      else {
        const clear = open(e.fill), outside = e.type === 'shape' && (clear || labelOutside(e.shape));
        const base = outside ? bg : six(shownFill(e, bg)) || bg;
        // Auf der eigenen Fläche wählt die Darstellung die Schriftfarbe selbst, passend auch nach späteren Änderungen
        n = words(outside ? { ...e, textColor: inkFor(bg) } : without(e, 'textColor'), base);
        if (e.type === 'shape' && !open(e.stroke) && (e.strokeWidth ?? 2) > 0) n = { ...n, stroke: lineFor(bg) };
      }
    }
    if (differs(list[i], n)) out.push(n);
  });
  return out;
}
