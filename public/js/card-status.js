// Was eine Karte bedeutet, gemeinsam für Board, Listen und Startseite: Gilt ihr Status als erledigt, wie viele Story Points haben mehrere zusammen?

export const DONE_RE = /^(fertig|erledigt|done|geschlossen|closed|abgeschlossen|resolved|gelöst|übernommen|completed|finished|hecho|terminado|completado|cerrado|resuelto|transferido|terminé|fait|fermé|résolu|reporté|carried over|terminée|terminada|hecha|fermée|cerrada|completada|resuelta|résolue|reportée|transferida)$/i;

// Nur Zahlen zählen: T-Shirt-Größen und „?“ lassen sich nicht addieren. Ohne Zahlen gibt es keine Summe.
export function pointsSum(list) {
  const nums = list.map((c) => Number(String(c.points ?? '').trim().replace(',', '.'))).filter((n, i) => String(list[i].points ?? '').trim() && Number.isFinite(n));
  return nums.length ? Math.round(nums.reduce((s, n) => s + n, 0) * 100) / 100 : null;
}
