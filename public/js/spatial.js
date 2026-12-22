// Nachbarn auf der Fläche: reine Berechnung, ohne Zugriff auf das Board (npm run test:surface).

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
