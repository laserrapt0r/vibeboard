/*
 * Einheitliche Form eines Elements: dieselben Felder in derselben Reihenfolge, gleich auf welchem Weg es entstand (Browser, ältere
 * Browserfassung, Gast mit Beiträgen, Schnittstelle, Import). Sonst ließe sich an der Reihenfolge ablesen, woher ein anonymer Beitrag
 * stammt. Im Browser als klassisches Skript geladen (globalThis.ElementForm), auf dem Server per require().
 */
(function (root) {
  'use strict';

  // Diese Felder baut sanitizeElement (lib/sanitize.js) selbst auf, ihre Reihenfolge steht damit fest. Browser vergleichen sie Zeichen für
  // Zeichen mit ihren eigenen, darum bleiben sie, wie sie sind. Bei allem Übrigen könnte die Reihenfolge vom Absender stammen.
  const PLAIN = new Set(['points', 'cells', 'src', 'runs', 'from', 'to', 'waypoints', 'crop', 'lanes', 'styles', 'colDefs', 'thread', 'anchor', 'task', 'ext', 'coAssignees']);
  // An Notizen bedeutet „aus“ dasselbe wie „nicht angegeben“
  const FLAGS = ['bold', 'italic', 'underline', 'strike'];

  function sorted(v) {
    if (Array.isArray(v)) return v.map(sorted);
    if (!v || typeof v !== 'object') return v;
    const out = {};
    for (const k of Object.keys(v).sort()) if (v[k] !== undefined) out[k] = PLAIN.has(k) ? v[k] : sorted(v[k]);
    return out;
  }

  function tidy(el) {
    if (!el) return el;
    const { id, type, ...rest } = el;
    if (type === 'sticky') for (const k of FLAGS) if (rest[k] === false) delete rest[k];
    const out = { id, type, ...sorted(rest) };
    // Was der Server nur für sich am Element führt (Inhalt von Dokumenten, lib/doc-body.js), bleibt daran und geht nie hinaus
    for (const s of Object.getOwnPropertySymbols(el)) out[s] = el[s];
    return out;
  }

  const api = { tidy, sorted };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.ElementForm = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
