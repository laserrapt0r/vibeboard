// Nachbarn, Zugehörigkeit von Linien und Maße auf der Fläche: reine Berechnung, ohne Zugriff auf das Board (npm run test:surface).

// Lücke zwischen zwei Bereichen auf einer Achse, 0 bei Überlappung
const gap = (a0, a1, b0, b1) => Math.max(0, b0 - a1, a0 - b1);

/**
 * Nächstes Rechteck in einer Richtung. from: { x, y, w, h }, list: [{ id, x, y, w, h }], dir: left, right, up, down.
 * In Frage kommt, was mit seiner Mitte in dieser Richtung liegt: auf gleicher Höhe oder höchstens schräg davor. So ist jedes
 * Rechteck mit anderer Mitte in mindestens einer Richtung erreichbar. Es gewinnt der kleinste Weg, seitlicher Versatz zählt doppelt.
 */
export function neighbour(from, list, dir) {
  const flat = dir === 'left' || dir === 'right';
  const sign = dir === 'right' || dir === 'down' ? 1 : -1;
  const [p, s, c, d] = flat ? ['x', 'w', 'y', 'h'] : ['y', 'h', 'x', 'w'];
  let best = null, least = Infinity;
  for (const r of list) {
    const ahead = (r[p] + r[s] / 2 - from[p] - from[s] / 2) * sign;
    if (!(ahead > 0.5)) continue;
    const aside = Math.abs(r[c] + r[d] / 2 - from[c] - from[d] / 2);
    const off = gap(from[c], from[c] + from[d], r[c], r[c] + r[d]);
    if (off > 0 && aside > ahead) continue;
    const cost = gap(from[p], from[p] + from[s], r[p], r[p] + r[s]) + off * 2 + aside * 0.3 + ahead * 0.01;
    if (cost < least) [best, least] = [r, cost];
  }
  return best;
}

const holds = (f, p) => p.x >= f.x && p.x <= f.x + f.w && p.y >= f.y && p.y <= f.y + f.h;
const near = (a, b) => Math.abs(a.dx - b.dx) < 1e-6 && Math.abs(a.dy - b.dy) < 1e-6;

/**
 * Versatz, um den eine Linie als Ganzes mitwandert, sonst undefined. shiftOf(id): Versatz { dx, dy } eines Elements oder undefined,
 * frames: bewegte Frames in alter Lage samt Versatz. Jedes Ende hängt an einem bewegten Element oder liegt frei in einem bewegten Frame.
 * Liegt ein freies Ende außerhalb, führt die Linie hinaus: Sie gehört so wenig dazu wie eine zu einem Element außerhalb.
 */
export function lineShift(line, shiftOf, frames = []) {
  const at = (end) => (end.id ? [shiftOf(end.id)].filter(Boolean) : frames.filter((f) => holds(f, end)));
  const to = at(line.to);
  const by = to.length ? at(line.from).find((s) => to.some((q) => near(s, q))) : undefined;
  return by && { dx: by.dx, dy: by.dy };
}

export const STAY = Object.freeze({ dx: 0, dy: 0 });

/** Linien, die ganz zu diesen Elementen (Set von Kennungen) und Frames gehören: dieselbe Regel für Verschieben, Kopieren und Ausgaben */
export function linesWithin(lines, ids, frames = []) {
  const still = frames.map(({ x, y, w, h }) => ({ x, y, w, h, ...STAY }));
  return lines.filter((c) => lineShift(c, (id) => (ids.has(id) ? STAY : undefined), still));
}

/** Rechteck zwischen zwei Punkten; square: Quadrat, das am ersten Punkt hängen bleibt */
export function boxFrom(a, b, square = false) {
  const w = Math.abs(a.x - b.x), h = Math.abs(a.y - b.y), m = Math.max(w, h);
  if (!square) return { x: Math.min(a.x, b.x), y: Math.min(a.y, b.y), w, h };
  return { x: b.x < a.x ? a.x - m : a.x, y: b.y < a.y ? a.y - m : a.y, w: m, h: m };
}

// Kleinstes Maß beim Ziehen. Was schon flacher ist (ein waagerechter Strich), behält sein Maß, statt auf 10 zu springen.
export const leastSide = (was) => Math.min(10, was);
// Mit festem Seitenverhältnis: Bei flachen Kästen zählt nur die lange Seite, sonst ließen sie sich nicht verkleinern.
export const leastScale = (w, h) => (Math.min(w, h) > 10 ? 10 / Math.min(w, h) : Math.min(1, 10 / Math.max(w, h)));

/** Gezogenes Rechteck auf das kleinste Maß bringen; die Seite gegenüber dem Griff bleibt stehen. was: Ausgangsmaß */
export function atLeast(box, was, handle) {
  const w = Math.max(leastSide(was.w), box.w), h = Math.max(leastSide(was.h), box.h);
  return { x: handle.includes('w') ? box.x - (w - box.w) : box.x, y: handle.includes('n') ? box.y - (h - box.h) : box.y, w, h };
}
