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

/** Filter auf einen eingetragenen Namen folgt der Person, wenn der Name inzwischen zu einem Konto gehört. keys: Map Schlüssel → Name */
export const followPeople = (keys, who) => new Map([...keys].map(([key, name]) => [key.startsWith('name:') ? who.keyOf({ name }) : key, name]));

// Gleiche Zahl, gleiche Gruppe: 1, 1.0 und 01 sind dasselbe. Als Text gerechnet, damit lange Zahlen genau bleiben.
function plainNumber(s) {
  const m = /^(-?)0*(\d+)(?:\.(\d*?)0*)?$/.exec(s);
  if (!m) return s;
  const n = m[2] + (m[3] ? '.' + m[3] : '');
  return n === '0' ? n : m[1] + n;
}

/** Gruppe einer Karte. Mit mehreren Zuständigen steht sie bei der ersten. */
export function keyOf(card, dim, who) {
  if (dim.id === 'status') return statusOf(card);
  if (dim.id === 'person') {
    const [first] = assigneesOf(card);
    return first ? who.keyOf(first) : NONE;
  }
  if (dim.id === 'priority') return Object.hasOwn(PRIORITIES, card.priority) ? card.priority : NONE;
  const value = String(card[dim.id] ?? '').trim();
  return dim.field?.type === 'number' ? plainNumber(value) : value;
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
 * none: „Ohne …“ auch dann, wenn keine Karte dort steht. Was über max hinausgeht, sammelt eine letzte Gruppe; Gruppen der Karten in hits
 * (Treffer eines Filters) behalten dabei den Vorrang.
 */
export function groupsOf(cards, dim, who, { onBoard = [], extra = [], done = /(?!)/, none = false, max = 60, hits = [] } = {}) {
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
  let kept = new Set(keys);
  if (keys.length > max) {
    const wanted = new Set(hits.map((c) => keyOf(c, dim, who)));
    kept = new Set([...keys.filter((k) => wanted.has(k)), ...keys.filter((k) => !wanted.has(k))].slice(0, max - 1));
  }
  const list = keys.filter((k) => kept.has(k)).map((key) => ({ key, label: labelOf(key, dim, who) }));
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

/**
 * Wie viele Karten jede Zelle zeichnet: zusammen höchstens total, keine mehr als each. Kleine Zellen erscheinen ganz, was sie übrig
 * lassen, teilen sich die großen. sizes: Anzahl je Zelle, liefert die Grenzen in derselben Reihenfolge.
 */
export function shares(sizes, total, each) {
  const out = new Array(sizes.length).fill(0);
  let left = total;
  const order = sizes.map((n, i) => [n, i]).sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  order.forEach(([n, i], at) => {
    // Aufgerundet, damit auch bei mehr Zellen als Karten die ersten etwas zeigen
    out[i] = Math.min(n, each, Math.ceil(left / (order.length - at)));
    left -= out[i];
  });
  return out;
}

const DAY = 86400000;
/** Tag als fortlaufende Zahl, NaN für Tage, die es nicht gibt */
export function toDay(s) {
  const d = /^\d{4}-\d{2}-\d{2}$/.test(s) ? new Date(s + 'T12:00Z') : null;
  return d && d.getTime() && d.toISOString().slice(0, 10) === s ? Math.floor(d.getTime() / DAY) : NaN;
}
export const fromDay = (d) => new Date(d * DAY).toISOString().slice(0, 10);

/**
 * Zeitraum der Zeitleiste zu Karten mit [Beginn, Ende] in Tagen: { first, last }. Umfasst heute und alle Karten, solange das höchstens max Tage
 * sind. Sonst den Abschnitt um heute, und liegt dort nichts, den um die mittlere Karte: Eine vertippte Jahreszahl darf nicht alles andere zusammenschieben.
 */
export function daySpan(ranges, today, max) {
  const good = ranges.filter(([a, b]) => Number.isFinite(a) && Number.isFinite(b));
  if (!good.length) return { first: today, last: today + 30 };
  const first = good.reduce((m, [a]) => Math.min(m, a), Infinity), last = good.reduce((m, [, b]) => Math.max(m, b), -Infinity);
  if (Math.max(last, today) - Math.min(first, today) <= max) return { first: Math.min(first, today), last: Math.max(last, today) };
  if (last - first <= max) return { first, last };
  const half = Math.floor(max / 2);
  const inside = (mid) => good.filter(([a, b]) => a >= mid - half && b <= mid + half);
  let mid = today;
  if (!inside(mid).length) mid = good.map(([a]) => a).sort((a, b) => a - b)[Math.floor(good.length / 2)];
  const shown = inside(mid);
  return shown.length ? { first: shown.reduce((m, [a]) => Math.min(m, a), mid), last: shown.reduce((m, [, b]) => Math.max(m, b), mid) } : { first: mid, last: mid + 30 };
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
