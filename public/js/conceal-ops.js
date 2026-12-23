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

  // Woran ein Element hängt und mit wem es darum verborgen ist: Kommentare und Klebepunkte an ihrem Anker, Linien an ihren Enden
  const holders = (el) => [el.anchor, ...(el.type === 'connector' ? [el.from, el.to] : [])].filter((r) => r && r.id).map((r) => r.id);

  // Liegt es selbst im Bereich? Linien nur, wenn beide Enden frei sind und darin liegen.
  function liesIn(el, areas) {
    if (el.type !== 'connector') return inAreas(el, areas);
    return [el.from || {}, el.to || {}].every((e) => !e.id && areas.some((f) => inside({ x: num(e.x), y: num(e.y) }, f)));
  }

  const covers = (el) => el.type === 'frame' && !!el.concealed;

  // Dasselbe Urteil wie concealedIds, für ein einzelnes Element. budget: { left } begrenzt über viele Aufrufe, wie weit Ketten verfolgt werden;
  // ist es aufgebraucht, gilt der Rest als verborgen.
  function isConcealed(el, elements, areas, budget) {
    if (!el || !areas.length) return false;
    const seen = new Set([el.id]), todo = [el];
    while (todo.length) {
      const e = todo.pop();
      if (covers(e)) continue;
      if (e !== el && budget && (budget.left -= 1 + areas.length) < 0) return true;
      if (liesIn(e, areas)) return true;
      for (const id of holders(e)) {
        const next = seen.has(id) ? null : elements.get(id);
        seen.add(id);
        if (next) todo.push(next);
      }
    }
    return false;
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
    const areas = areasOf(list);
    const out = new Set();
    if (!areas.length) return out;
    for (const el of list) if (el && !covers(el) && liesIn(el, areas)) out.add(el.id);
    // Was an Verborgenem hängt, ist es auch, über beliebig viele Glieder und unabhängig von der Reihenfolge im Board. Jedes Element kommt
    // höchstens einmal auf die Arbeitsliste, Kreise enden also von selbst.
    const hanging = new Map();
    for (const el of list) {
      if (!el || covers(el)) continue;
      for (const id of holders(el)) {
        if (hanging.has(id)) hanging.get(id).push(el.id);
        else hanging.set(id, [el.id]);
      }
    }
    // Eine Menge liefert beim Durchlaufen auch, was währenddessen dazukommt
    for (const id of out) for (const other of hanging.get(id) || []) out.add(other);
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
