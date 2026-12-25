/*
 * Welche Zustände einer Karte als erledigt gelten, in allen Sprachen der Oberfläche. Gemeinsam für Browser und Server.
 * Im Browser per import geladen (globalThis.CardStatus), auf dem Server per require().
 */
(function (root) {
  'use strict';

  // klein geschrieben: So vergleicht sie auch die Datenbank
  const WORDS = ('fertig|erledigt|done|geschlossen|closed|abgeschlossen|resolved|gelöst|übernommen|completed|finished|hecho|terminado|completado|cerrado|resuelto|transferido'
    + '|terminé|fait|fermé|résolu|reporté|carried over|terminée|terminada|hecha|fermée|cerrada|completada|resuelta|résolue|reportée|transferida').split('|');
  const DONE = new RegExp(`^(${WORDS.join('|')})$`, 'i');

  const api = { WORDS, DONE };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.CardStatus = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
