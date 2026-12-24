// Linienbrücken: Kreuzen sich zwei Verbindungen, überspringt die obere die untere mit einem kleinen Bogen. So ist zu sehen, dass sie sich
// nicht treffen. Gerechnet wird nur beim Anzeigen; gespeichert wird nichts. Ohne Abhängigkeiten, wird auch in Node geprüft (scripts/test-runs.js).
const R = 7;
const r1 = (v) => Math.round(v * 10) / 10;

/** Abstände vom Anfang des Linienzugs a, an denen b ihn kreuzt. Nahe an Ecken und Enden fehlt der Platz für einen Bogen. */
export function crossings(a, b) {
  const out = [];
  let along = 0;
  for (let i = 1; i < a.length; i++) {
    const p = a[i - 1], q = a[i];
    const dx = q.x - p.x, dy = q.y - p.y, len = Math.hypot(dx, dy);
    if (len > 2 * R) {
      for (let j = 1; j < b.length; j++) {
        const u = b[j - 1], v = b[j];
        const ex = v.x - u.x, ey = v.y - u.y;
        const det = dx * ey - dy * ex;
        if (Math.abs(det) < 1e-6 * len) continue; // gleiche Richtung
        const t = ((u.x - p.x) * ey - (u.y - p.y) * ex) / det;
        const s = ((u.x - p.x) * dy - (u.y - p.y) * dx) / det;
        // s ohne das Ende: Eine Ecke von b genau auf a zählt sonst doppelt
        if (s >= 0 && s < 1 && t * len > R && (1 - t) * len > R) out.push(along + t * len);
      }
    }
    along += len;
  }
  return out;
}

const curved = (l) => l.routing !== 'straight' && l.routing !== 'elbow';
const meets = (a, b) => a.x <= b.x + b.w && b.x <= a.x + a.w && a.y <= b.y + b.h && b.y <= a.y + a.h;

/** Wer springt: die obere der beiden Linien. Kurven bleiben glatt, dann springt die untere; zwei Kurven kreuzen sich ohne Brücke. */
export function jumpsOver(line, other, above) {
  if (curved(line)) return false;
  return above || curved(other);
}

/** Brücken einer Linie: sortierte Abstände. lines: [{ id, routing, poly, bbox }] von unten nach oben. */
export function jumpsOf(line, lines) {
  if (curved(line)) return [];
  const out = [];
  let above = true; // solange die Linie selbst noch nicht an der Reihe war, liegt die andere darunter
  for (const other of lines) {
    if (other.id === line.id) above = false;
    else if (meets(line.bbox, other.bbox) && jumpsOver(line, other, above)) out.push(...crossings(line.poly, other.poly));
  }
  return out.sort((a, b) => a - b);
}

/** Pfad des Linienzugs mit Bögen an den genannten Abständen */
export function jumpPath(pts, jumps) {
  let d = `M${r1(pts[0].x)},${r1(pts[0].y)}`;
  let along = 0, k = 0;
  for (let i = 1; i < pts.length; i++) {
    const p = pts[i - 1], q = pts[i];
    const len = Math.hypot(q.x - p.x, q.y - p.y);
    const at = (s) => `${r1(p.x + ((q.x - p.x) * s) / len)},${r1(p.y + ((q.y - p.y) * s) / len)}`;
    // Nach oben, bei senkrechten Linien nach rechts, unabhängig von der Richtung des Pfeils
    const dx = q.x - p.x, sweep = Math.abs(dx) > 0.01 ? dx > 0 : q.y > p.y;
    while (k < jumps.length && jumps[k] < along + len) {
      const from = jumps[k] - along - R;
      let to = jumps[k] - along + R;
      k++;
      // Dicht beieinander liegende Linien nimmt ein gemeinsamer, breiterer Bogen
      while (k < jumps.length && jumps[k] < along + len && jumps[k] - along - R <= to) to = jumps[k++] - along + R;
      const angle = (Math.atan2(q.y - p.y, dx) * 180) / Math.PI;
      d += ` L${at(from)} A${r1((to - from) / 2)},${R} ${r1(angle)} 0 ${sweep ? 1 : 0} ${at(to)}`;
    }
    d += ` L${r1(q.x)},${r1(q.y)}`;
    along += len;
  }
  return d;
}

// Nachbarn über ein Raster finden: Beim Verschieben des ganzen Boards vergliche sich sonst jede Linie mit jeder
const INDEX_FROM = 30;
function nearIndex(lines) {
  const cell = Math.max(100, lines.reduce((n, l) => n + l.bbox.w + l.bbox.h, 0) / lines.length);
  const span = ({ x, y, w, h }) => [x, y, x + w, y + h].map((v) => Math.floor(v / cell));
  const cells = new Map(), wide = [];
  const each = ([x0, y0, x1, y1], fn) => {
    for (let x = x0; x <= x1; x++) for (let y = y0; y <= y1; y++) fn(`${x},${y}`);
  };
  // Weit draußen zählt x++ nicht mehr weiter: Solche Linien stehen wie sehr große für sich
  const big = (s) => s.some((v) => !(Math.abs(v) <= 1e12)) || !((s[2] - s[0] + 1) * (s[3] - s[1] + 1) <= 64);
  lines.forEach((l, i) => {
    const s = span(l.bbox);
    if (big(s)) wide.push(i);
    else each(s, (k) => (cells.has(k) ? cells.get(k).push(i) : cells.set(k, [i])));
  });
  return (l) => {
    const s = span(l.bbox);
    if (big(s)) return lines;
    const found = new Set(wide);
    each(s, (k) => cells.get(k)?.forEach((i) => found.add(i)));
    return [...found].sort((a, b) => a - b).map((i) => lines[i]);
  };
}

/** Hält die Brücken eines Boards aktuell und rechnet nur neu, was sich berührt */
export class JumpBook {
  constructor() {
    this.lines = new Map();
    this.jumps = new Map();
  }

  /** changed: [[id, Linie oder null]], order: Kennungen aller Linien von unten nach oben. Liefert Linien, deren Brücken anders sind. */
  update(changed, order) {
    const areas = [];
    const again = new Set();
    for (const [id, line] of changed) {
      const was = this.lines.get(id);
      if (was) areas.push(was.bbox);
      if (line) {
        this.lines.set(id, line);
        areas.push(line.bbox);
        again.add(id);
      } else {
        this.lines.delete(id);
        this.jumps.delete(id);
      }
    }
    if (!areas.length) return [];
    const lines = order.map((id) => this.lines.get(id)).filter(Boolean);
    // Ändert sich fast alles, ist die Suche nach den Übrigen teurer, als sie mitzurechnen
    if (areas.length > lines.length) lines.forEach((l) => again.add(l.id));
    else for (const l of lines) if (!again.has(l.id) && areas.some((b) => meets(l.bbox, b))) again.add(l.id);
    const near = again.size > INDEX_FROM ? nearIndex(lines) : () => lines;
    const out = [];
    for (const l of lines) {
      if (!again.has(l.id)) continue;
      const next = jumpsOf(l, near(l));
      const was = this.jumps.get(l.id) || [];
      if (next.length !== was.length || next.some((v, i) => Math.abs(v - was[i]) > 0.05)) out.push(l.id);
      if (next.length) this.jumps.set(l.id, next);
      else this.jumps.delete(l.id);
    }
    return out;
  }
}
