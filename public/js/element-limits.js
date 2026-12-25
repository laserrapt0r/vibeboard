/*
 * Größte Werte, die ein Element neu annimmt – gemeinsam für Browser und Server, damit beide dieselben Grenzen kennen.
 * Im Browser als klassisches Skript geladen (globalThis.ElementLimits), auf dem Server per require().
 *
 * Gekürzt wird nie: Was darüber liegt, wird abgelehnt und gemeldet. Ältere Boards enthalten längere Texte und fernere Lagen. Sie bleiben, wie sie
 * sind, und lassen sich weiter verschieben, gestalten und kürzen; nur noch größer werden sie nicht (exceeds).
 * Die öffentliche API lässt weniger zu (lib/api-elements.js).
 */
(function (root) {
  'use strict';

  const MAX = {
    pos: 1e9, // Lage in jeder Richtung, auch von Linienenden und Stiftpunkten
    size: 1e7, // Breite und Höhe
    text: 100000, description: 100000, title: 5000, label: 5000, status: 5000, assignee: 1000, name: 1000, key: 200, char: 64,
    storyPoints: 200, tag: 500,
    cell: 10000, // Zeichen einer Tabellenzelle
    comment: 5000, // Zeichen eines Beitrags in einem Kommentar, geprüft in lib/comments.js
    penPoints: 50000,
  };
  const TEXTS = ['text', 'description', 'title', 'label', 'status', 'assignee', 'name', 'key', 'char'];

  /** Alles, was an diesem Element über einer Grenze liegt: { Name der Grenze: Wert }; null, wenn nichts darüber liegt */
  function over(el) {
    let out = null;
    const note = (k, v) => {
      if (v > MAX[k] && !(out && out[k] >= v)) (out = out || {})[k] = v;
    };
    const at = (p) => {
      if (!p) return;
      note('pos', Math.abs(p.x));
      note('pos', Math.abs(p.y));
    };
    at(el);
    note('size', Math.abs(el.w));
    note('size', Math.abs(el.h));
    for (const k of TEXTS) if (typeof el[k] === 'string') note(k, el[k].length);
    if (Array.isArray(el.tags)) for (const t of el.tags) note('tag', String(t).length);
    if (el.type === 'connector') {
      at(el.from);
      at(el.to);
      if (Array.isArray(el.waypoints)) el.waypoints.forEach(at);
    } else if (el.type === 'pen' && Array.isArray(el.points)) {
      note('penPoints', el.points.length);
      for (const p of el.points) {
        if (!p) continue;
        note('pos', Math.abs(p[0]));
        note('pos', Math.abs(p[1]));
      }
    } else if (el.type === 'card' && typeof el.points === 'string') note('storyPoints', el.points.length);
    else if (el.type === 'table' && Array.isArray(el.cells)) {
      for (const row of el.cells) if (Array.isArray(row)) for (const c of row) if (typeof c === 'string') note('cell', c.length);
    }
    return out;
  }

  /**
   * Nimmt das Element diese Werte neu an? Liefert die erste überschrittene Grenze oder null. before: Ergebnis von over() für den bisherigen Stand.
   * Bei der Lage zählt nicht jeder Schritt nach außen, sonst bliebe ein weit entferntes Element auf einer Seite hängen.
   */
  function exceeds(el, before) {
    const now = over(el);
    if (!now) return null;
    return Object.keys(now).find((k) => !(before && k in before && now[k] <= before[k] * (k === 'pos' ? 2 : 1))) || null;
  }

  /** Beides zusammen: je Grenze der größere Wert. Bei der Lage zählt der erste, sonst wüchse der Spielraum in exceeds mit jedem Schritt. */
  function union(a, b) {
    if (!a || !b) return a || b || null;
    const out = { ...a };
    for (const k of Object.keys(b)) out[k] = k === 'pos' && k in a ? a[k] : Math.max(b[k], k in a ? a[k] : 0);
    return out;
  }

  /**
   * Was von einer Liste neuer Elemente über den Grenzen liegt, bleibt weg (left: wie viele). Linien daran bleiben mit freiem Ende.
   * pointAt(linie, 'from' oder 'to') liefert die Stelle, wenn der Aufrufer sie genauer kennt als die Mitte des fehlenden Elements.
   */
  function fit(list, pointAt = () => null) {
    const kept = list.filter((e) => !e || !over(e));
    if (kept.length === list.length) return { kept, left: 0 };
    const there = new Set(kept.map((e) => e && e.id));
    const gone = new Map(list.filter((e) => e && !there.has(e.id)).map((e) => [e.id, e]));
    const out = [];
    for (const e of kept) {
      const ends = e && e.type === 'connector' ? ['from', 'to'].filter((k) => e[k] && e[k].id && gone.has(e[k].id)) : [];
      if (!ends.length) {
        out.push(e);
        continue;
      }
      const c = { ...e };
      for (const k of ends) {
        const at = gone.get(e[k].id), p = pointAt(e, k) || { x: at.x + (at.w || 0) / 2, y: at.y + (at.h || 0) / 2 };
        c[k] = { x: p.x, y: p.y };
      }
      if (ends.every((k) => Number.isFinite(c[k].x) && Number.isFinite(c[k].y)) && !over(c)) out.push(c);
    }
    return { kept: out, left: list.length - out.length };
  }

  const api = { MAX, over, exceeds, union, fit };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.ElementLimits = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
