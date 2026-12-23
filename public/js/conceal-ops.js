/*
 * Verborgene Bereiche: Frames mit „concealed“ verdecken ihren Inhalt für alle außer den Moderierenden.
 * Gemeinsam für Browser und Server, damit beide dieselben Elemente als verborgen ansehen.
 * Im Browser als klassisches Skript geladen (globalThis.ConcealOps), auf dem Server per require().
 */
(function (root) {
  'use strict';

  const num = (v) => (Number.isFinite(Number(v)) ? Number(v) : 0);

  function center(el) {
    if (el.type === 'comment') return { x: num(el.x) + 15, y: num(el.y) - 15 };
    return { x: num(el.x) + num(el.w) / 2, y: num(el.y) + num(el.h) / 2 };
  }

  const inside = (p, f) => p.x >= num(f.x) && p.x <= num(f.x) + num(f.w) && p.y >= num(f.y) && p.y <= num(f.y) + num(f.h);

  // Die verbergenden Frames. Wer viele Elemente prüft, sammelt sie einmal und fragt dann inAreas.
  function areasOf(elements) {
    const out = [];
    for (const f of elements instanceof Map ? elements.values() : Array.isArray(elements) ? elements : Object.values(elements || {})) if (f && f.type === 'frame' && f.concealed) out.push(f);
    return out;
  }

  function inAreas(el, areas) {
    if (!areas.length || !el || el.type === 'connector') return false;
    const c = center(el);
    return areas.some((f) => f.id !== el.id && inside(c, f));
  }

  // Dasselbe Urteil wie concealedIds, für ein einzelnes Element
  function isConcealed(el, elements, areas) {
    if (!el || !areas.length) return false;
    const held = (e, depth) => !!e && e.type !== 'connector' && !areas.some((f) => f.id === e.id) && (inAreas(e, areas) || (!!e.anchor && depth < 5 && held(elements.get(e.anchor.id), depth + 1)));
    if (el.type !== 'connector') return held(el, 0);
    const ends = [el.from || {}, el.to || {}];
    return ends.some((e) => e.id && held(elements.get(e.id), 0)) || ends.every((e) => !e.id && areas.some((f) => inside({ x: num(e.x), y: num(e.y) }, f)));
  }

  // Schneidet die Strecke a–b das Rechteck?
  function crosses(a, b, f) {
    let t0 = 0, t1 = 1;
    for (const [p, d, lo, hi] of [[a.x, b.x - a.x, num(f.x), num(f.x) + num(f.w)], [a.y, b.y - a.y, num(f.y), num(f.y) + num(f.h)]]) {
      if (!d) {
        if (p < lo || p > hi) return false;
        continue;
      }
      const u = (lo - p) / d, v = (hi - p) / d;
      t0 = Math.max(t0, Math.min(u, v));
      t1 = Math.min(t1, Math.max(u, v));
    }
    return t0 <= t1;
  }

  // Berührt eine Linie einen dieser Bereiche? Strenger als concealedIds, für Linien aus alten Ständen: Ein Ende, ein Knickpunkt oder ein Stück genügt.
  function lineTouches(line, areas, get) {
    if (!areas.length || !line || line.type !== 'connector') return false;
    const at = (e) => (e && e.id ? (get(e.id) ? center(get(e.id)) : null) : e ? { x: num(e.x), y: num(e.y) } : null);
    const pts = [at(line.from), ...(Array.isArray(line.waypoints) ? line.waypoints : []).map((p) => ({ x: num(p && p.x), y: num(p && p.y) })), at(line.to)].filter(Boolean);
    return areas.some((f) => pts.some((p, i) => inside(p, f) || (i > 0 && crosses(pts[i - 1], p, f))));
  }

  // Liefert die Kennungen aller verborgenen Elemente (ohne die verbergenden Frames selbst)
  function concealedIds(elements) {
    const list = elements instanceof Map ? [...elements.values()] : Array.isArray(elements) ? elements : Object.values(elements || {});
    const areas = list.filter((e) => e && e.type === 'frame' && e.concealed);
    const out = new Set();
    if (!areas.length) return out;
    const areaIds = new Set(areas.map((f) => f.id));
    for (const el of list) {
      if (!el || el.type === 'connector' || areaIds.has(el.id)) continue;
      const c = center(el);
      if (areas.some((f) => inside(c, f))) out.add(el.id);
    }
    // Kommentare und Klebepunkte am Element teilen dessen Schicksal, auch wenn sie selbst außerhalb liegen
    for (const el of list) if (el && el.anchor && out.has(el.anchor.id)) out.add(el.id);
    // Verbindungen: verborgen, wenn ein Ende an einem verborgenen Element hängt oder beide freien Enden im Bereich liegen
    for (const el of list) {
      if (!el || el.type !== 'connector') continue;
      const ends = [el.from || {}, el.to || {}];
      if (ends.some((e) => e.id && out.has(e.id))) out.add(el.id);
      else if (ends.every((e) => !e.id && areas.some((f) => inside({ x: num(e.x), y: num(e.y) }, f)))) out.add(el.id);
    }
    return out;
  }

  // Liegt ein (neues oder verschobenes) Element in einem verborgenen Bereich?
  function inConcealedArea(el, elements) {
    return !!el && el.type !== 'connector' && inAreas(el, areasOf(elements));
  }

  const api = { concealedIds, inConcealedArea, areasOf, inAreas, isConcealed, lineTouches };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.ConcealOps = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
