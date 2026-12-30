'use strict';
// Gelöschte Zeilen und Spalten von Tabellen, die jemand zurückholt. Löschen zwei Personen gleichzeitig dieselbe Zeile und nehmen es beide zurück, bevor sie
// voneinander wissen, käme sie zweimal. Am Inhalt lässt sich das nicht erkennen: Gleich aussehende Zeilen gibt es auch mit Absicht. Darum bekommt jede
// gelöschte Zeile hier eine Nummer. Der Browser nennt beim Zurückholen (back) nur die Kennung seines eigenen Löschens, und der Server weiß, welche Zeilen es
// damals traf und welche davon schon wieder da sind. Alles steht nur im Speicher: Nach einem Neustart zählt jedes Zurückholen für sich.
const crypto = require('node:crypto');
const TableOps = require('../public/js/table-ops.js');

const MAX_LINES = 500; // gemerkte Zeilen und Spalten je Board
const MAX_ASKED = 500; // Löschungen je Board

// next: nächste Nummer, nach einem Neustart immer eine neue. was: Nummer -> Tabelle und Inhalt beim Löschen. back: was wieder da ist, mit Tabelle und Stelle. asked: wer welches Löschen geschickt hat
const stateOf = (b) => (b.tableLines = b.tableLines || { next: Date.now() * 1000, was: new Map(), back: new Map(), asked: new Map() });
const trim = (map, max) => {
  while (map.size > max) map.delete(map.keys().next().value);
};

// Inhalt einer Zeile oder Spalte zum Vergleichen. Formeln passen sich beim Umbau an, Langes steht als Prüfsumme: Sonst hielte der Speicher Gelöschtes fest.
const mark = (v) => {
  const text = TableOps.cellText(v);
  return text[0] === '=' ? '=' : text.length > 40 ? `${text.length}|${crypto.createHash('sha1').update(text).digest('base64')}` : text;
};
const lineOf = (t, axis, n) => (axis ? (t.cells || []).map((row) => row?.[n]) : t.cells?.[n] || []);
const marksOf = (t, axis, n) => lineOf(t, axis, n).map(mark);

/** Ein Umbau s (Linien) der Tabelle prev: Gelöschtes bekommt seine Nummern (s.tags), Zurückgeholtes behält seine und zieht mit um. */
function moved(b, id, s, prev) {
  const st = stateOf(b), mine = [...st.back].filter(([, x]) => x.id === id);
  if (s.gone) {
    s.tags = s.gone.map((n) => {
      const [key, x] = mine.find(([, y]) => y.axis === s.axis && y.n === n) || [];
      if (x?.twin) return x.twin;
      const tag = key || st.next++;
      st.was.delete(tag);
      st.was.set(tag, { id, axis: s.axis, marks: marksOf(prev, s.axis, n) });
      return tag;
    });
    trim(st.was, MAX_LINES);
  }
  const one = TableOps.asOne(s), places = new Map(), place = (n) => {
    if (!places.has(n)) places.set(n, TableOps.mapCell(one, ...(s.axis ? [0, n] : [n, 0]))?.[s.axis] ?? null);
    return places.get(n);
  };
  for (const [key, x] of mine) {
    if (x.axis !== s.axis) continue;
    if (place(x.n) === null) st.back.delete(key);
    else x.n = place(x.n);
  }
  // Umbau quer dazu: Die Zellen darin stehen jetzt anders
  const across = (marks) => {
    const out = Array(TableOps.size(prev)[s.axis ? 'cols' : 'rows'] + (s.count || 0) - (s.gone?.length || 0)).fill('');
    marks.forEach((v, i) => place(i) !== null && place(i) < out.length && (out[place(i)] = v));
    return out;
  };
  for (const x of st.was.values()) if (x.id === id && x.axis !== s.axis) x.marks = across(x.marks);
  for (const [, x] of mine) if (x.first && x.axis !== s.axis) x.first = across(x.first);
}

/** Die Tabelle wurde als Ganzes ersetzt: Welche Zeile welche ist, weiß niemand mehr */
function replaced(b, id) {
  for (const [key, x] of b.tableLines?.back || []) if (x.id === id) b.tableLines.back.delete(key);
}

const validIndex = (i) => Number.isInteger(i) && i >= 0 && i < TableOps.MAX_ROWS;

/** Zeilen eines Löschens, die andere schon gelöscht hatten und die sein Browser darum selbst herausgenommen hat (met): [Nummer], leer an den übrigen Stellen */
function metOf(b, op) {
  const out = [];
  for (const x of Array.isArray(op.met) ? op.met.slice(0, TableOps.MAX_ROWS) : []) if (Array.isArray(x) && validIndex(x[0]) && b.tableLines?.was.get(x[1])?.id === op.id) out[x[0]] = x[1];
  return out;
}

/** Ein Löschen, wie es jemand geschickt hat: Nummern in der Reihenfolge seiner Zeilen, auch für die, die schon jemand anderes gelöscht hatte */
function asked(b, id, uid, opId, tags) {
  const st = stateOf(b);
  st.asked.set(`${uid}|${opId}`, { id, tags });
  trim(st.asked, MAX_ASKED);
}

/** Eingefügt (s) wurde, was dieses Löschen (back) entfernt hatte. */
function restored(b, id, s, uid, back) {
  const st = stateOf(b), was = st.asked.get(`${uid}|${back}`);
  if (was?.id !== id || was.tags.length !== s.count) return;
  was.tags.forEach((tag, i) => {
    const twin = st.back.has(tag);
    st.back.set(twin ? st.next++ : tag, { id, axis: s.axis, n: s.at + i, ...(twin ? { twin: tag } : {}) });
  });
  trim(st.back, MAX_LINES);
}

/**
 * Am Ende eines Pakets: Änderungen, nach denen jede zurückgeholte Zeile nur noch einmal da ist. Es bleibt die, die zuerst zurück war. Steht darin noch ein
 * älterer Text als beim Löschen oder keiner, bekommt sie den aus der zweiten. Ist unklar, welcher von zwei Texten gilt, bleiben beide Zeilen.
 */
function twins(b) {
  const st = b.tableLines, groups = new Map();
  for (const [key, x] of st?.back || []) {
    const t = b.elements.get(x.id);
    if (t?.type !== 'table') st.back.delete(key);
    else if (!x.twin) x.first ||= marksOf(t, x.axis, x.n);
    else if (!x.done) {
      x.done = true;
      const stays = st.back.get(x.twin);
      if (!stays) continue;
      const was = st.was.get(x.twin)?.marks || [], now = marksOf(t, x.axis, stays.n), other = marksOf(t, x.axis, x.n), cells = [];
      const same = was.length === now.length, untouched = stays.first?.length === now.length;
      const lossless = other.every((v, i) => {
        if (!v || v === now[i]) return true;
        const still = untouched && now[i] === stays.first[i]; // seit dem Zurückholen nichts geändert
        if (same && v === was[i] && !still) return true;
        if (!still || !(now[i] === '' || (same && v === was[i])) || v === '=') return false; // Eine Formel zählt ab ihrer eigenen Zeile
        const text = TableOps.cellText(lineOf(t, x.axis, x.n)[i]);
        cells.push(x.axis ? [i, stays.n, text] : [stays.n, i, text]);
        return true;
      });
      if (!lossless) continue;
      const group = groups.get(`${x.id}|${x.axis}`) || { id: x.id, axis: x.axis, gone: [], cells: [] };
      groups.set(`${x.id}|${x.axis}`, group);
      group.gone.push(x.n);
      group.cells.push(...cells);
    }
  }
  // Erst alle Zellen: Ihre Stellen gelten vor dem Umbau
  const list = [...groups.values()];
  return [...list.filter((g) => g.cells.length).map(({ id, cells }) => ({ op: 'tpatch', id, cells })),
    ...list.map(({ id, axis, gone }) => ({ op: 'tstruct', id, action: axis ? 'deleteCols' : 'deleteRows', at: 0, count: 1, gone }))];
}

module.exports = { validIndex, metOf, moved, replaced, asked, restored, twins };
