// Automatisches Layout: reine Berechnung, ohne Zugriff auf das Board.
// Eingabe: nodes [{ id, x, y, w, h }], edges [{ from, to }]. Ausgabe: Map id -> { x, y }.

const GAP_LAYER = 100;
const GAP_NODE = 40;

function adjacency(nodes, edges) {
  const ids = new Set(nodes.map((n) => n.id));
  const out = new Map(nodes.map((n) => [n.id, []]));
  const inc = new Map(nodes.map((n) => [n.id, []]));
  for (const e of edges) {
    if (!ids.has(e.from) || !ids.has(e.to) || e.from === e.to) continue;
    out.get(e.from).push(e.to);
    inc.get(e.to).push(e.from);
  }
  return { out, inc };
}

// Rückwärtskanten (Zyklen) ignorieren, damit jede Kante „vorwärts“ zeigt
function forwardEdges(nodes, out) {
  const state = new Map();
  const keep = [];
  const visit = (start) => {
    const stack = [[start, 0]];
    state.set(start, 1);
    while (stack.length) {
      const top = stack[stack.length - 1];
      const list = out.get(top[0]);
      if (top[1] >= list.length) {
        state.set(top[0], 2);
        stack.pop();
        continue;
      }
      const to = list[top[1]++];
      if (state.get(to) === 1) continue;
      keep.push([top[0], to]);
      if (!state.has(to)) {
        state.set(to, 1);
        stack.push([to, 0]);
      }
    }
  };
  for (const n of nodes) if (!state.has(n.id)) visit(n.id);
  return keep;
}

function ranks(nodes, edges) {
  const rank = new Map(nodes.map((n) => [n.id, 0]));
  const incoming = new Map(nodes.map((n) => [n.id, 0]));
  const next = new Map(nodes.map((n) => [n.id, []]));
  for (const [a, b] of edges) {
    incoming.set(b, incoming.get(b) + 1);
    next.get(a).push(b);
  }
  const queue = nodes.filter((n) => !incoming.get(n.id)).map((n) => n.id);
  while (queue.length) {
    const id = queue.shift();
    for (const to of next.get(id)) {
      rank.set(to, Math.max(rank.get(to), rank.get(id) + 1));
      incoming.set(to, incoming.get(to) - 1);
      if (!incoming.get(to)) queue.push(to);
    }
  }
  return rank;
}

// Schichten nach dem Mittelwert der Nachbarn sortieren, das verringert Kreuzungen
function orderLayers(layers, edges) {
  const pos = new Map();
  const remember = () => layers.forEach((l) => l.forEach((id, i) => pos.set(id, i)));
  remember();
  const links = new Map();
  for (const [a, b] of edges) for (const [id, other] of a === b ? [[a, b]] : [[a, b], [b, a]]) links.has(id) ? links.get(id).push(other) : links.set(id, [other]);
  const nearby = (id) => {
    const v = (links.get(id) || []).map((other) => pos.get(other));
    return v.length ? v.reduce((s, x) => s + x, 0) / v.length : pos.get(id);
  };
  for (let round = 0; round < 6; round++) {
    const seq = round % 2 ? [...layers].reverse() : layers;
    for (const layer of seq) {
      const key = new Map(layer.map((id) => [id, nearby(id)]));
      layer.sort((a, b) => key.get(a) - key.get(b));
      layer.forEach((id, i) => pos.set(id, i));
    }
  }
}

/** Geschichtetes Layout. dir: 'LR' (von links nach rechts) oder 'TB' (von oben nach unten). */
export function layered(nodes, edges, dir = 'LR', origin = null) {
  const byId = new Map(nodes.map((n) => [n.id, n]));
  const { out } = adjacency(nodes, edges);
  const forward = forwardEdges(nodes, out);
  const rank = ranks(nodes, forward);
  const layers = [];
  for (const n of [...nodes].sort((a, b) => (dir === 'LR' ? a.y - b.y : a.x - b.x))) {
    (layers[rank.get(n.id)] ||= []).push(n.id);
  }
  const used = layers.filter(Boolean);
  orderLayers(used, forward);
  const lr = dir === 'LR';
  const main = (n) => (lr ? n.w : n.h), cross = (n) => (lr ? n.h : n.w);
  const crossSizes = used.map((l) => l.reduce((s, id) => s + cross(byId.get(id)), 0) + GAP_NODE * (l.length - 1));
  const widest = Math.max(...crossSizes);
  const ox = origin ? origin.x : Math.min(...nodes.map((n) => n.x));
  const oy = origin ? origin.y : Math.min(...nodes.map((n) => n.y));
  const result = new Map();
  let at = 0;
  used.forEach((layer, i) => {
    const thick = Math.max(...layer.map((id) => main(byId.get(id))));
    let c = (widest - crossSizes[i]) / 2;
    for (const id of layer) {
      const n = byId.get(id);
      const m = at + (thick - main(n)) / 2;
      result.set(id, lr ? { x: ox + m, y: oy + c } : { x: ox + c, y: oy + m });
      c += cross(n) + GAP_NODE;
    }
    at += thick + GAP_LAYER;
  });
  return result;
}

const hull = (list) => {
  const x = Math.min(...list.map((n) => n.x)), y = Math.min(...list.map((n) => n.y));
  return { x, y, w: Math.max(...list.map((n) => n.x + n.w)) - x, h: Math.max(...list.map((n) => n.y + n.h)) - y };
};
const encloses = (a, b) => a !== b && a.x <= b.x && a.y <= b.y && a.x + a.w >= b.x + b.w && a.y + a.h >= b.y + b.h && a.w * a.h > b.w * b.h;

/**
 * Wie layered und tree, aber Rahmen behalten ihren Inhalt: Er wird zuerst für sich angeordnet, der Rahmen darum gelegt und dann als Ganzes platziert.
 * nodes: zusätzlich frame: true, wo ein Element andere umschließen darf. mode: 'LR', 'TB' oder 'tree', preferred(id): bevorzugte Wurzel des Baums.
 * Ausgabe: Map id -> { x, y, w, h }, null, wenn für einen Baum die Verbindungen fehlen.
 */
export function nested(nodes, edges, mode, preferred = () => false) {
  const parent = new Map(), kids = new Map([[null, []]]);
  const frames = nodes.filter((n) => n.frame).sort((a, b) => a.w * a.h - b.w * b.h);
  for (const n of nodes) {
    const p = frames.find((f) => encloses(f, n))?.id ?? null;
    parent.set(n.id, p);
    if (!kids.has(p)) kids.set(p, []);
    kids.get(p).push(n);
  }
  const chain = (id) => {
    const out = [id];
    while (parent.get(out.at(-1)) != null) out.push(parent.get(out.at(-1)));
    return out;
  };
  // Jede Kante gilt dort, wo sich die Wege ihrer Enden trennen
  const linksIn = new Map();
  for (const e of edges) {
    if (!parent.has(e.from) || !parent.has(e.to)) continue;
    const a = chain(e.from), b = chain(e.to);
    while (a.length && b.length && a.at(-1) === b.at(-1)) {
      a.pop();
      b.pop();
    }
    if (!a.length || !b.length) continue; // vom Rahmen zum eigenen Inhalt
    const scope = parent.get(a.at(-1));
    linksIn.set(scope, [...(linksIn.get(scope) || []), { from: a.at(-1), to: b.at(-1) }]);
  }
  if (mode === 'tree' && !linksIn.size) return null;
  // Umschließt ein Rahmen alles Verbundene, entsteht die Mindmap darin
  const treeIn = (scope) => mode === 'tree' && (scope === null || !linksIn.has(null));
  const box = new Map(nodes.map((n) => [n.id, { x: n.x, y: n.y, w: n.w, h: n.h }]));
  const shift = (id, dx, dy) => {
    const b = box.get(id);
    b.x += dx;
    b.y += dy;
    for (const k of kids.get(id) || []) shift(k.id, dx, dy);
  };
  // Rahmen um alles Gewählte: Ist darin nichts verbunden, ordnet sich trotzdem sein Inhalt, sonst geschähe gar nichts
  let sole = null;
  while (mode !== 'tree' && kids.get(sole).length === 1 && kids.has(kids.get(sole)[0].id)) sole = kids.get(sole)[0].id;
  const solve = (scope) => {
    let grown = false;
    for (const k of kids.get(scope)) if (kids.has(k.id)) grown = solve(k.id) || grown;
    const links = linksIn.get(scope) || [];
    const list = kids.get(scope).map((n) => ({ id: n.id, ...box.get(n.id) }));
    if (scope !== null && (list.length < 2 || (!links.length && !grown && scope !== sole))) return false;
    if (scope === null && mode === 'tree' && !links.length) return true; // Die Mindmap liegt in einem Rahmen, Loses daneben bleibt liegen
    const before = hull(kids.get(scope));
    let to = null;
    if (treeIn(scope) && links.length) {
      const heads = new Set(links.map((e) => e.to));
      to = tree(list, links, (list.find((n) => preferred(n.id) && !heads.has(n.id)) || list.find((n) => !heads.has(n.id)) || list[0]).id);
      if (scope !== null && to.size < list.length) {
        if (links.some((e) => !to.has(e.from))) to = null; // eine zweite Mindmap daneben: alles in Ebenen
        else aside(list, to);
      }
    }
    to ||= layered(list, links, mode === 'tree' ? 'LR' : mode);
    for (const [id, p] of to) shift(id, p.x - box.get(id).x, p.y - box.get(id).y);
    if (scope === null) return true;
    // Der Rand bleibt, soweit er üblich ist: Oben steht oft ein Titel
    const f = nodes.find((n) => n.id === scope), c = hull(list.map((n) => box.get(n.id)));
    const pad = (v) => Math.max(20, Math.min(90, v));
    const l = before.x - f.x, t = before.y - f.y, r = f.x + f.w - before.x - before.w, b = f.y + f.h - before.y - before.h;
    // Viel freier Platz ist Absicht, etwa auf einer großen Fläche: Solche Seiten bleiben, wo sie sind, und weichen nur nach außen
    const low = (room, need, was) => (room > 90 ? Math.min(need, was) : need), high = (room, need, was) => (room > 90 ? Math.max(need, was) : need);
    const x = low(l, c.x - pad(l), f.x), y = low(t, c.y - pad(t), f.y);
    Object.assign(box.get(scope), { x, y, w: high(r, c.x + c.w + pad(r), f.x + f.w) - x, h: high(b, c.y + c.h + pad(b), f.y + f.h) - y });
    return true;
  };
  solve(null);
  return box;
}

// Was nicht zur Mindmap gehört (Titel, Loses), liegt danach darüber oder darunter statt unter den Ästen. Untereinander behält es seine Lage.
function aside(list, to) {
  const was = hull(list.filter((n) => to.has(n.id))), now = hull(list.filter((n) => to.has(n.id)).map((n) => ({ ...n, ...to.get(n.id) })));
  const rest = list.filter((n) => !to.has(n.id)), above = (n) => n.y + n.h / 2 < was.y + was.h / 2;
  for (const part of [rest.filter(above), rest.filter((n) => !above(n))]) {
    if (!part.length) continue;
    const b = hull(part), dx = now.x + now.w / 2 - was.x - was.w / 2;
    const dy = above(part[0]) ? Math.min(0, now.y - GAP_NODE - b.y - b.h) : Math.max(0, now.y + now.h + GAP_NODE - b.y);
    for (const n of part) to.set(n.id, { x: n.x + dx, y: n.y + dy });
  }
}

/** Baum um eine Wurzel, die direkten Kinder bleiben auf ihrer Seite (Mindmap). */
export function tree(nodes, edges, rootId) {
  const byId = new Map(nodes.map((n) => [n.id, n]));
  const links = new Map(nodes.map((n) => [n.id, []]));
  for (const e of edges) {
    if (!links.has(e.from) || !links.has(e.to)) continue;
    links.get(e.from).push(e.to);
    links.get(e.to).push(e.from);
  }
  const kids = new Map();
  const seen = new Set([rootId]);
  const queue = [rootId];
  while (queue.length) {
    const id = queue.shift();
    const list = links.get(id).filter((k) => !seen.has(k));
    list.forEach((k) => seen.add(k));
    list.sort((a, b) => byId.get(a).y - byId.get(b).y);
    kids.set(id, list);
    queue.push(...list);
  }
  const height = new Map();
  const measureTree = (id) => {
    const list = kids.get(id) || [];
    const sum = list.reduce((s, k) => s + measureTree(k), 0) + GAP_NODE * Math.max(0, list.length - 1);
    height.set(id, Math.max(byId.get(id).h, sum));
    return height.get(id);
  };
  const root = byId.get(rootId);
  const result = new Map([[rootId, { x: root.x, y: root.y }]]);
  const place = (id, side, left, top) => {
    const n = byId.get(id);
    const h = height.get(id);
    result.set(id, { x: side > 0 ? left : left - n.w, y: top + (h - n.h) / 2 });
    let y = top;
    for (const k of kids.get(id) || []) {
      place(k, side, side > 0 ? left + n.w + GAP_LAYER : left - n.w - GAP_LAYER, y);
      y += height.get(k) + GAP_NODE;
    }
  };
  const first = kids.get(rootId) || [];
  const cx = root.x + root.w / 2;
  let right = first.filter((k) => byId.get(k).x + byId.get(k).w / 2 >= cx);
  const onRight = new Set(right);
  let left = first.filter((k) => !onRight.has(k));
  // Liegt alles auf einer Seite, verteilt die Mindmap sich gleichmäßig
  if (!left.length && right.length > 3) {
    left = right.filter((_, i) => i % 2);
    right = right.filter((_, i) => !(i % 2));
  }
  measureTree(rootId);
  const side = (list, dir) => {
    const total = list.reduce((s, k) => s + height.get(k), 0) + GAP_NODE * Math.max(0, list.length - 1);
    let y = root.y + root.h / 2 - total / 2;
    for (const k of list) {
      place(k, dir, dir > 0 ? root.x + root.w + GAP_LAYER : root.x - GAP_LAYER, y);
      y += height.get(k) + GAP_NODE;
    }
  };
  side(right, 1);
  side(left, -1);
  return result;
}

/** Prozess in Swimlanes: Spalten nach Abfolge, die Bahn jedes Elements bleibt erhalten. */
export function lanes(nodes, edges, laneOf, laneCount) {
  const { out } = adjacency(nodes, edges);
  const rank = ranks(nodes, forwardEdges(nodes, out));
  const cells = new Map();
  for (const n of [...nodes].sort((a, b) => a.y - b.y)) {
    const key = `${rank.get(n.id)}:${laneOf(n)}`;
    if (!cells.has(key)) cells.set(key, []);
    cells.get(key).push(n);
  }
  const colCount = Math.max(...nodes.map((n) => rank.get(n.id))) + 1;
  const colW = Array(colCount).fill(0);
  for (const n of nodes) colW[rank.get(n.id)] = Math.max(colW[rank.get(n.id)], n.w);
  const laneH = Array.from({ length: laneCount }, (_, l) => {
    let need = 0;
    for (let c = 0; c < colCount; c++) {
      const list = cells.get(`${c}:${l}`) || [];
      need = Math.max(need, list.reduce((s, n) => s + n.h, 0) + GAP_NODE * Math.max(0, list.length - 1));
    }
    return need;
  });
  return { rank, cells, colW, laneH, colCount, GAP_LAYER, GAP_NODE };
}

/* ---------------- Mindmap in fester Richtung ---------------- */

// Abstand zwischen den Ebenen und zwischen Geschwistern, wie beim Anlegen neuer Knoten
export const MIND_LEVEL = 100, MIND_LEVEL_DOWN = 60, MIND_GAP = 24;

/**
 * Mindmap oder Ast um seine Wurzel ordnen, die Wurzel bleibt liegen.
 * boxes: Map id → { x, y, w, h }, kids: Map id → [id, …].
 * dir: 'both' (Äste links und rechts), 'right', 'left' oder 'down'.
 * was: bisherige Richtung, sie bestimmt die Reihenfolge der Geschwister (von oben nach unten bzw. von links nach rechts).
 * spread: Hauptäste neu auf beide Seiten verteilen, statt sie auf ihrer Seite zu lassen.
 * Ergebnis: Map id → { x, y }.
 */
export function mindTree(boxes, kids, rootId, { dir = 'both', was = dir, spread = false } = {}) {
  const down = dir === 'down';
  const mid = (id) => boxes.get(id).x + boxes.get(id).w / 2;
  const [first, second] = was === 'down' ? ['x', 'y'] : ['y', 'x'];
  // Jeder Knoten zählt einmal, auch wenn er an zwei Eltern hängt oder ein Kreis entstanden ist
  const own = new Map(), seen = new Set([rootId]), order = [rootId];
  for (const id of order) {
    const list = [...new Set(kids.get(id) || [])].filter((k) => boxes.has(k) && !seen.has(k));
    list.forEach((k) => seen.add(k));
    list.sort((a, b) => boxes.get(a)[first] - boxes.get(b)[first] || boxes.get(a)[second] - boxes.get(b)[second]);
    own.set(id, list);
    order.push(...list);
  }
  const cross = down ? 'w' : 'h';
  const size = new Map();
  const total = (list) => list.reduce((s, k) => s + size.get(k), 0) + MIND_GAP * Math.max(0, list.length - 1);
  for (const id of [...order].reverse()) size.set(id, Math.max(boxes.get(id)[cross], total(own.get(id))));
  const root = boxes.get(rootId);
  const out = new Map([[rootId, { x: root.x, y: root.y }]]);
  const stack = [];
  // Geschwister mittig neben (bzw. unter) ihren Elternknoten
  const row = (id, list, side) => {
    const p = { ...boxes.get(id), ...out.get(id) };
    let at = (down ? p.x + p.w / 2 : p.y + p.h / 2) - total(list) / 2;
    for (const k of list) {
      const b = boxes.get(k), c = at + (size.get(k) - b[cross]) / 2;
      out.set(k, down ? { x: c, y: p.y + p.h + MIND_LEVEL_DOWN } : { x: side > 0 ? p.x + p.w + MIND_LEVEL : p.x - MIND_LEVEL - b.w, y: c });
      stack.push([k, side]);
      at += size.get(k) + MIND_GAP;
    }
  };
  const top = own.get(rootId);
  if (dir === 'both') {
    const right = spread ? top.filter((_, i) => i % 2 === 0) : top.filter((k) => mid(k) >= mid(rootId));
    row(rootId, right, 1);
    const onRight = new Set(right);
    row(rootId, top.filter((k) => !onRight.has(k)), -1);
  } else row(rootId, top, dir === 'left' ? -1 : 1);
  while (stack.length) {
    const [id, side] = stack.pop();
    row(id, own.get(id), side);
  }
  return out;
}
