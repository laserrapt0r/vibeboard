// Gliederung der Frames: Ein Frame, der ganz in einem anderen liegt, ist dessen Unterabschnitt. Rechnet nur, gezeichnet wird im Panel (ui.js).
const within = (o, i) => i.x >= o.x && i.y >= o.y && i.x + i.w <= o.x + o.w && i.y + i.h <= o.y + o.h;
const area = (f) => f.w * f.h;

/** list: Frames in ihrer Reihenfolge. Liefert sie als Baum von oben nach unten: [{ f, no, level, parent, kids }], no ist die Nummer als Folie */
export function frameTree(list) {
  const rows = list.map((f, i) => ({ f, no: i + 1, level: 0, parent: null, kids: [] }));
  // Nach Fläche geordnet: Der erste passende ist der kleinste umschließende Frame. Nur echt größere zählen, so entsteht nie ein Kreis.
  const bySize = [...rows].sort((a, b) => area(a.f) - area(b.f) || a.no - b.no);
  bySize.forEach((row, i) => {
    for (let k = i + 1; k < bySize.length; k++) {
      const o = bySize[k];
      if (area(o.f) > area(row.f) && within(o.f, row.f)) return void (row.parent = o);
    }
  });
  for (const row of rows) if (row.parent) row.parent.kids.push(row);
  const out = [], todo = rows.filter((r) => !r.parent).reverse();
  while (todo.length) {
    const row = todo.pop();
    row.level = row.parent ? row.parent.level + 1 : 0;
    out.push(row);
    for (let k = row.kids.length - 1; k >= 0; k--) todo.push(row.kids[k]);
  }
  return out;
}

const sectionOf = (row) => {
  const out = [row];
  for (let i = 0; i < out.length; i++) for (const k of out[i].kids) out.push(k);
  return out;
};

/** Abschnitt samt Unterabschnitten vor (d = -1) oder hinter (d = 1) seinen Nachbarn derselben Ebene setzen: neue Reihenfolge der Frames oder null */
export function moveSection(list, id, d) {
  const tree = frameTree(list), row = tree.find((r) => r.f.id === id);
  if (!row) return null;
  const near = row.parent ? row.parent.kids : tree.filter((r) => !r.parent), other = near[near.indexOf(row) + d];
  if (!other) return null;
  const byNo = (r) => sectionOf(r).sort((a, b) => a.no - b.no);
  const block = [...byNo(d < 0 ? row : other), ...byNo(d < 0 ? other : row)];
  const at = block.reduce((m, r) => Math.min(m, r.no), Infinity) - 1;
  const taken = new Set(block.map((r) => r.f));
  return [...list.slice(0, at), ...taken, ...list.slice(at).filter((f) => !taken.has(f))];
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
  for (const r of hits) for (let p = r.parent; p && !shown.has(p); p = p.parent) shown.add(p);
  return tree.filter((r) => shown.has(r)).map((r) => ({ ...r, context: !hits.has(r) }));
}
