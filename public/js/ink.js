// Freihandstriche teilweise radieren: reine Berechnung, ohne Zugriff auf das Board (npm run test:surface).

// Abstand des Punkts p von der Strecke a–b
function distance(p, a, b) {
  const dx = b.x - a.x, dy = b.y - a.y, len = dx * dx + dy * dy;
  const t = len ? Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / len)) : 0;
  return Math.hypot(p.x - a.x - t * dx, p.y - a.y - t * dy);
}

// Zwischenpunkt eines Abschnitts, der Stiftdruck (dritter Wert) wandert mit
function between(p, q, t) {
  const out = [p[0] + (q[0] - p[0]) * t, p[1] + (q[1] - p[1]) * t];
  if (p.length > 2 || q.length > 2) out.push((p[2] ?? 0.5) + ((q[2] ?? 0.5) - (p[2] ?? 0.5)) * t);
  return out;
}

const lengthOf = (pts) => pts.slice(1).reduce((s, p, i) => s + Math.hypot(p[0] - pts[i][0], p[1] - pts[i][1]), 0);

// Teil [von, bis] des Abschnitts p–q in einem um deg Grad gedrehten Rechteck, sonst null
function insideBox(p, q, box) {
  const a = (-(box.deg || 0) * Math.PI) / 180, cos = Math.cos(a), sin = Math.sin(a);
  const cx = box.x + box.w / 2, cy = box.y + box.h / 2;
  const turn = ([x, y]) => [(x - cx) * cos - (y - cy) * sin, (x - cx) * sin + (y - cy) * cos];
  const u = turn(p), v = turn(q);
  let from = 0, to = 1;
  for (const [k, half] of [[0, box.w / 2], [1, box.h / 2]]) {
    const d = v[k] - u[k];
    if (!d) {
      if (Math.abs(u[k]) > half) return null;
      continue;
    }
    const s = (-half - u[k]) / d, t = (half - u[k]) / d;
    from = Math.max(from, Math.min(s, t));
    to = Math.min(to, Math.max(s, t));
  }
  return from < to || (from === to && u[0] === v[0] && u[1] === v[1]) ? [from, to] : null;
}

// Bereich ohne die zugedeckten Teile
function minus(span, covered) {
  let list = [span];
  for (const [a, b] of covered) list = list.flatMap(([from, to]) => [[from, Math.min(to, a)], [Math.max(from, b), to]].filter(([s, t]) => s < t));
  return list;
}

/**
 * Was von einem Strich bleibt, wenn der Radierer (Kreis mit Radius r) von a nach b fährt.
 * points: [[x, y, Druck?], …]. Ergebnis: Liste der übrigen Stücke, null, wenn der Radierer den Strich nicht berührt.
 * Stücke, die kürzer als min sind, entfallen: Von ihnen bliebe nur ein Punkt.
 * lids: Rechtecke [{ x, y, w, h, deg }], unter denen der Strich verdeckt ist und deshalb stehen bleibt.
 */
export function eraseStroke(points, a, b, r, min = 1, lids = []) {
  if (!points?.length) return null;
  const at = (p) => distance({ x: p[0], y: p[1] }, a, b);
  if (points.length === 1) return at(points[0]) <= r && !lids.some((l) => insideBox(points[0], points[0], l)) ? [] : null;
  const box = { x0: Math.min(a.x, b.x) - r, x1: Math.max(a.x, b.x) + r, y0: Math.min(a.y, b.y) - r, y1: Math.max(a.y, b.y) + r };
  const pieces = [];
  let piece = [points[0]], hit = false;
  const cut = () => {
    if (piece.length > 1) pieces.push(piece);
    piece = [];
  };
  for (let i = 0; i + 1 < points.length; i++) {
    const p = points[i], q = points[i + 1];
    if (!piece.length) piece.push(p);
    const inside = inner(p, q);
    let end = 0;
    for (const [from, to] of inside ? minus(inside, lids.map((l) => insideBox(p, q, l)).filter(Boolean)) : []) {
      hit = true;
      if (from > 0) piece.push(between(p, q, from));
      cut();
      if (to < 1) piece.push(between(p, q, to));
      end = to;
    }
    if (end < 1) piece.push(q);
  }
  cut();
  return hit ? pieces.filter((s) => lengthOf(s) >= min) : null;

  // Teil [von, bis] des Abschnitts p–q unter dem Radierer. Die überstrichene Fläche ist konvex, es ist also höchstens ein Teil,
  // und der Abstand hat entlang des Abschnitts genau eine Senke.
  function inner(p, q) {
    if (Math.max(p[0], q[0]) < box.x0 || Math.min(p[0], q[0]) > box.x1 || Math.max(p[1], q[1]) < box.y0 || Math.min(p[1], q[1]) > box.y1) return null;
    const d = (t) => at(between(p, q, t));
    let lo = 0, hi = 1;
    for (let k = 0; k < 40; k++) {
      const u = lo + (hi - lo) / 3, v = hi - (hi - lo) / 3;
      if (d(u) <= d(v)) hi = v;
      else lo = u;
    }
    const low = [0, 1, (lo + hi) / 2].reduce((best, t) => (d(t) < d(best) ? t : best));
    if (d(low) > r) return null;
    // Rand zwischen einer Stelle außerhalb und der tiefsten Stelle
    const edge = (out) => {
      if (d(out) <= r) return out;
      let o = out, i = low;
      for (let k = 0; k < 30; k++) {
        const m = (o + i) / 2;
        if (d(m) > r) o = m;
        else i = m;
      }
      return o;
    };
    return [edge(0), edge(1)];
  }
}
