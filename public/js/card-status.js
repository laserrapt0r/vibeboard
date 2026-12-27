/*
 * Was eine Karte bedeutet: welche Zustände als erledigt gelten, in allen Sprachen der Oberfläche, und wie viele Story Points mehrere zusammen
 * haben. Gemeinsam für Browser (import, globalThis.CardStatus) und Server (require).
 */
(function (root) {
  'use strict';

  // klein geschrieben: So vergleicht sie auch die Datenbank
  const WORDS = ('fertig|erledigt|done|geschlossen|closed|abgeschlossen|resolved|gelöst|übernommen|completed|finished|hecho|terminado|completado|cerrado|resuelto|transferido'
    + '|terminé|fait|fermé|résolu|reporté|carried over|terminée|terminada|hecha|fermée|cerrada|completada|resuelta|résolue|reportée|transferida').split('|');
  const DONE = new RegExp(`^(${WORDS.join('|')})$`, 'i');

  // In die nächste Retro übernommen: hier nicht mehr offen, aber auch nicht erledigt
  const CARRIED = /^(übernommen|transferid[oa]|carried over|reportée?)$/i;

  // Nur Zahlen zählen: T-Shirt-Größen und „?“ lassen sich nicht addieren. Ohne Zahlen gibt es keine Summe.
  function pointsSum(list) {
    const texts = list.map((c) => String(c.points ?? '').trim().replace(',', '.')), nums = texts.filter(Boolean).map(Number).filter(Number.isFinite);
    return nums.length ? Math.round(nums.reduce((s, n) => s + n, 0) * 100) / 100 : null;
  }

  // Zahl aus einer nach Fälligkeit gekürzten Liste offener Aufgaben: „+“, wenn alle gelieferten dazugehören, denn dann können weitere folgen
  const countOf = (open, fits, cut) => {
    const n = open.filter(fits).length;
    return cut && n && n === open.length ? `${n}+` : n;
  };

  const api = { WORDS, DONE, CARRIED, pointsSum, countOf };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  root.CardStatus = api; // auch in Node: Module des Browsers laufen dort in den Tests
})(typeof globalThis !== 'undefined' ? globalThis : this);
