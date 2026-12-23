// Gliederung der Frames: Ein Frame, der ganz in einem anderen liegt, ist dessen Unterabschnitt. Rechnet nur, gezeichnet wird im Panel (ui.js).
const within = (o, i) => i.x >= o.x && i.y >= o.y && i.x + i.w <= o.x + o.w && i.y + i.h <= o.y + o.h;
const area = (f) => f.w * f.h;

/** list: Frames in ihrer Reihenfolge. Liefert sie als Baum von oben nach unten: [{ f, no, level, parent, kids }], no ist die Nummer als Folie */
export function frameTree(list) {
  const rows = list.map((f, i) => ({ f, no: i + 1, level: 0, parent: null, kids: [] }));
  const roots = [];
  for (const row of rows) {
    // Der kleinste umschließende Frame. Nur echt größere zählen: So entsteht nie ein Kreis.
    for (const o of rows) if (o !== row && area(o.f) > area(row.f) && within(o.f, row.f) && (!row.parent || area(o.f) < area(row.parent.f))) row.parent = o;
    (row.parent ? row.parent.kids : roots).push(row);
  }
  const out = [];
  const walk = (row, level) => {
    row.level = level;
    out.push(row);
    row.kids.forEach((k) => walk(k, level + 1));
  };
  roots.forEach((r) => walk(r, 0));
  return out;
}

const plain = (s) => String(s || '').normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();

/** Zeilen, die zu sehen sind. closed: eingeklappte Kennungen; q und keep(f) filtern. Zu einem Treffer bleiben die Abschnitte darüber stehen (context). */
export function visibleRows(tree, { closed = new Set(), q = '', keep = null } = {}) {
  const words = plain(q).split(/\s+/).filter(Boolean);
  if (!words.length && !keep) {
    const gone = new Set();
    return tree.filter((r) => {
      if (r.parent && (gone.has(r.parent) || closed.has(r.parent.f.id))) gone.add(r);
      return !gone.has(r);
    }).map((r) => ({ ...r, context: false }));
  }
  const hits = new Set(tree.filter((r) => (!keep || keep(r.f)) && words.every((w) => plain(r.f.title).includes(w))));
  const shown = new Set(hits);
  for (const r of hits) for (let p = r.parent; p; p = p.parent) shown.add(p);
  return tree.filter((r) => shown.has(r)).map((r) => ({ ...r, context: !hits.has(r) }));
}
