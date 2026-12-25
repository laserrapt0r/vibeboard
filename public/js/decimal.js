// Kaufmännisch runden, wie es Menschen und Tabellenprogramme tun: 1,005 auf zwei Stellen ist 1,01. toFixed rundet die Zahl, wie sie im
// Rechner steht (1,00499…), und käme auf 1,00.
const shift = (n, d) => {
  const [m, e = 0] = String(n).split('e');
  return Number(`${m}e${Number(e) + d}`);
};

/** Zahl mit genau d Nachkommastellen als Text, Dezimalpunkt */
export function fixed(n, d) {
  const units = Math.round(shift(Number(Math.abs(n).toPrecision(15)), d));
  // Mehr Stellen, als eine Zahl fasst: nichts zu runden
  if (!(units < Number.MAX_SAFE_INTEGER)) return n.toFixed(d);
  return (n < 0 && units ? '-' : '') + shift(units, -d).toFixed(d);
}
