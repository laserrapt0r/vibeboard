/*
 * Gesperrte Prüfungen: Solange eine Prüfung mit Sperre läuft, bleibt das Geprüfte, wie es ist. Welche Elemente dazugehören, entscheidet hier
 * dieselbe Regel für Browser, Server und den Fingerabdruck des geprüften Inhalts (lib/review-content.js).
 * Im Browser als klassisches Skript geladen (globalThis.ReviewArea), auf dem Server per require().
 */
(function (root) {
  'use strict';

  const num = (v) => (Number.isFinite(Number(v)) ? Number(v) : 0);
  const within = (f, x, y) => x >= num(f.x) && x <= num(f.x) + num(f.w) && y >= num(f.y) && y <= num(f.y) + num(f.h);
  const inside = (f, e) => within(f, num(e.x) + num(e.w) / 2, num(e.y) + num(e.h) / 2);

  // Gehört el zum geprüften Frame? get(id) liefert das Element zu einer Kennung. Kommentare gehören nie dazu: Sie sind die Rückmeldung.
  // Verbinder zählen, wenn beide Enden darin liegen.
  function part(frame, el, get) {
    if (el.id === frame.id || el.type === 'comment') return false;
    if (el.type !== 'connector') return inside(frame, el);
    const holds = (end) => {
      if (!end) return false;
      if (!end.id) return within(frame, num(end.x), num(end.y));
      const at = get(end.id);
      return !!at && at.id !== frame.id && at.type !== 'comment' && at.type !== 'connector' && inside(frame, at);
    };
    return holds(el.from) && holds(el.to);
  }

  // Was von diesen Elementen zur geprüften Fassung gehört: der Frame und seine Teile. Ein Diagramm, dessen Tabelle nicht dazugehört, verliert sie:
  // Ihre Zahlen hat niemand geprüft, und sie können sich seither geändert haben.
  function content(frame, els, get) {
    return els.filter((e) => e.id === frame.id || part(frame, e, get)).map((e) => {
      const table = e.type === 'chart' && e.sourceId ? get(e.sourceId) : null;
      return table && !part(frame, table, get) ? { ...e, sourceId: '' } : e;
    });
  }

  // Hält eine der gesperrten Prüfungen (Kennungen ihrer Elemente) dieses Element fest?
  function held(ids, el, get) {
    if (!el || el.type === 'comment') return false;
    for (const id of ids || []) {
      if (id === el.id) return true;
      const f = get(id);
      if (f && f.type === 'frame' && part(f, el, get)) return true;
    }
    return false;
  }

  const api = { inside, part, content, held };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.ReviewArea = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
