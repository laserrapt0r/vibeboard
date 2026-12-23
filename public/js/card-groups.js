// Karten nach Merkmalen ordnen und filtern: gemeinsame Rechnung für Kanban, Matrix und Zeitleiste. Sie rechnet nur mit den Karten,
// die sie bekommt, ändert nichts und zeichnet nichts (npm run test:cards).
import { T, LOCALE } from './i18n.js';
import { PRIORITIES, assigneesOf, assigneeFields } from './render.js';

/** Gruppe für Karten ohne Wert und Sammelgruppe für alles hinter der Obergrenze. In der Sammelgruppe lässt sich nichts ablegen. */
export const NONE = '', REST = '\u0000rest';

const { compare } = new Intl.Collator(LOCALE, { numeric: true, sensitivity: 'base' });
const statusOf = (c) => String(c.status || '').trim();

/** Merkmale, nach denen sich Karten ordnen lassen: [{ id, name, field? }] */
export const dimensions = (fields) => [{ id: 'status', name: T('Status') }, { id: 'person', name: T('Zuständig') }, { id: 'priority', name: T('Priorität') }, ...fields.map((f) => ({ id: f.id, name: f.name, field: f }))];

export const noneLabel = (dim) => (dim.id === 'status' ? T('Ohne Status') : dim.id === 'person' ? T('Ohne Zuständige') : dim.id === 'priority' ? T('Ohne Priorität') : T`Ohne „${dim.name}“`);

/** Personen auf den Karten. Ein von Hand eingetragener Name zählt zum Konto, wenn genau ein Konto so heißt. */
export function peopleOf(cards) {
  const ids = new Map(), people = new Map();
  const low = (p) => p.name.trim().toLowerCase();
  const all = cards.flatMap(assigneesOf);
  for (const p of all) if (p.id) ids.set(low(p), (ids.get(low(p)) || new Set()).add(p.id));
  const keyOf = (p) => {
    const same = ids.get(low(p));
    return p.id ? 'id:' + p.id : same?.size === 1 ? 'id:' + [...same][0] : 'name:' + low(p);
  };
  for (const p of all) {
    const key = keyOf(p);
    if (!people.has(key) || (p.id && !people.get(key).id)) people.set(key, p);
  }
  return { keyOf, people };
}

/** Gruppe einer Karte. Mit mehreren Zuständigen steht sie bei der ersten. */
export function keyOf(card, dim, who) {
  if (dim.id === 'status') return statusOf(card);
  if (dim.id === 'person') {
    const [first] = assigneesOf(card);
    return first ? who.keyOf(first) : NONE;
  }
  if (dim.id === 'priority') return Object.hasOwn(PRIORITIES, card.priority) ? card.priority : NONE;
  return String(card[dim.id] ?? '').trim();
}

function labelOf(key, dim, who) {
  if (key === NONE) return noneLabel(dim);
  if (dim.id === 'person') return who.people.get(key)?.name || key;
  if (dim.id === 'priority') return PRIORITIES[key].label;
  if (dim.field?.type === 'number') return Number.isFinite(Number(key)) ? Number(key).toLocaleString(LOCALE, { maximumFractionDigits: 10 }) : key;
  if (dim.field?.type === 'date') {
    const d = new Date(key + 'T00:00');
    return Number.isNaN(d.getTime()) ? key : d.toLocaleDateString(LOCALE);
  }
  return key;
}

/**
 * Gruppen eines Merkmals in fester Reihenfolge: { list: [{ key, label }], of(card) → Schlüssel }.
 * onBoard: Spalten des Boards, extra: noch leere Spalten der Ansicht, done: erledigt-Muster (nur Status).
 * none: „Ohne …“ auch dann, wenn keine Karte dort steht. Was über max hinausgeht, sammelt eine letzte Gruppe.
 */
export function groupsOf(cards, dim, who, { onBoard = [], extra = [], done = /(?!)/, none = false, max = 60 } = {}) {
  const seen = new Set(cards.map((c) => keyOf(c, dim, who)));
  const found = [...seen].filter((k) => k !== NONE);
  let keys;
  if (dim.id === 'status') {
    const more = [...new Set([...found, ...extra])].filter((s) => !onBoard.includes(s));
    keys = [...onBoard, ...more.filter((s) => !done.test(s)), ...more.filter((s) => done.test(s))];
  } else if (dim.id === 'priority') keys = Object.keys(PRIORITIES);
  else if (dim.id === 'person') keys = found.sort((a, b) => compare(labelOf(a, dim, who), labelOf(b, dim, who)) || (a < b ? -1 : 1));
  else if (dim.field.type === 'select') keys = [...dim.field.options, ...found];
  else keys = found.sort(dim.field.type === 'number' ? (a, b) => a - b || (a < b ? -1 : 1) : compare);
  keys = [...new Set([...(none || seen.has(NONE) ? [NONE] : []), ...keys])];
  const kept = new Set(keys.length > max ? keys.slice(0, max - 1) : keys);
  const list = [...kept].map((key) => ({ key, label: labelOf(key, dim, who) }));
  if (keys.length > max) list.push({ key: REST, label: T('Weitere') });
  return { list, of: (c) => {
    const k = keyOf(c, dim, who);
    return kept.has(k) ? k : REST;
  } };
}

/** Karten in Zeilen und Spalten einordnen, in einem Durchgang: Map Zeile → Map Spalte → Karten */
export function place(cards, rowOf, colOf) {
  const out = new Map();
  for (const c of cards) {
    const r = rowOf(c), k = colOf(c);
    if (!out.has(r)) out.set(r, new Map());
    const row = out.get(r);
    if (row.has(k)) row.get(k).push(c);
    else row.set(k, [c]);
  }
  return out;
}

/** Prüfung für einen Filter { text, open, by: Map Merkmal → Set Schlüssel }: Werte eines Merkmals gelten wahlweise, Merkmale zusammen. */
export function matcher(filter, dims, who, done) {
  const text = filter.text.trim().toLowerCase();
  const by = [...filter.by].map(([id, keys]) => [dims.find((d) => d.id === id), keys]).filter(([d, keys]) => d && keys.size);
  return (c) => {
    if (filter.open && done.test(statusOf(c))) return false;
    if (text && ![c.title, c.description, c.key, statusOf(c), ...assigneesOf(c).map((p) => p.name), ...(Array.isArray(c.tags) ? c.tags : []), ...dims.filter((d) => d.field).map((d) => c[d.id])]
      .some((v) => String(v ?? '').toLowerCase().includes(text))) return false;
    return by.every(([d, keys]) => {
      if (d.id !== 'person') return keys.has(keyOf(c, d, who));
      const list = assigneesOf(c);
      return list.length ? list.some((p) => keys.has(who.keyOf(p))) : keys.has(NONE);
    });
  };
}

/** Darf eine Karte in diese Gruppe? In die Sammelgruppe nicht, und bei Auswahlfeldern nur zu Werten, die es noch gibt. */
export const canTake = (dim, key) => key !== REST && (key === NONE || dim.field?.type !== 'select' || dim.field.options.includes(key));

/** Felder, die eine Karte in eine Gruppe bringen. Bei Personen wechselt die erste, weitere Zuständige bleiben. */
export function changesFor(card, dim, key, who) {
  if (!canTake(dim, key) || keyOf(card, dim, who) === key) return {};
  if (dim.id !== 'person') return { [dim.id]: key || undefined };
  const next = who.people.get(key);
  if (key !== NONE && !next) return {};
  return assigneeFields(next ? [next, ...assigneesOf(card).slice(1).filter((p) => who.keyOf(p) !== key)] : []);
}
