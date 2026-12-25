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

  // Nur Zahlen zählen: T-Shirt-Größen und „?“ lassen sich nicht addieren. Ohne Zahlen gibt es keine Summe.
  function pointsSum(list) {
    const texts = list.map((c) => String(c.points ?? '').trim().replace(',', '.')), nums = texts.filter(Boolean).map(Number).filter(Number.isFinite);
    return nums.length ? Math.round(nums.reduce((s, n) => s + n, 0) * 100) / 100 : null;
  }

  const api = { WORDS, DONE, pointsSum };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  root.CardStatus = api; // auch in Node: Module des Browsers laufen dort in den Tests
})(typeof globalThis !== 'undefined' ? globalThis : this);
