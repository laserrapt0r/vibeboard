'use strict';
// Wer an einer Karte oder in der Personenspalte einer Tabelle als zuständig eingetragen wird, erfährt es. Eingetragen wird oft in einem Zug an vielen
// Stellen und Zeichen für Zeichen: Gemeldet wird darum gesammelt, sobald die eintragende Person auf diesem Board kurz ruht. Es zählt, was dann noch gilt.
//
// Ohne Namen entstandene Änderungen (Inkognito-Modus, anonyme Beiträge), Private und Einträge von Gästen melden nichts: Die Meldung nennt, wer es war.
const crypto = require('crypto');
const db = require('./db');
const auth = require('./auth');
const log = require('./log').child('assignments');
const TableOps = require('../public/js/table-ops.js');
const { assigneesOf } = require('./sanitize');

const QUIET_MS = 15000;
const MAX_WAIT_MS = 120000;
const MAX_PENDING = 1000; // wartende Meldungen: je Board und eintragender Person eine
const MAX_ITEMS = 2000; // Einträge je wartender Meldung
const MAX_PEOPLE = 500;
const AGAIN_MS = 24 * 3600000; // Ausgetragenes, das so bald zurückkommt (Rückgängig), ist nichts Neues
const PER_USER = 200; // Meldungen je eintragender Person und Stunde
const MAX_LABEL = 80;
const MAX_NAME = 200; // Längeres ist kein Name
const MAX_REMOVED = 50000; // vermerkte Austragungen, je Board und insgesamt
const MAX_REMOVED_BOARD = 5000;

const pending = new Map(); // boardId|uid -> { boardId, by, items: elementId -> (Person -> { add, base }), size, since, timer }

// Ausschnitte halten sonst den ganzen Text im Speicher, aus dem sie stammen
const copy = (s) => Buffer.from(s).toString();
const short = (t) => copy(String(t ?? '').trimStart().slice(0, 5 * MAX_LABEL).replace(/\s+/g, ' ').trim().slice(0, MAX_LABEL));
// Gewählte Personen nach Konto, eingetragene nach Namen (wie „Meine Aufgaben“)
const keyOf = (p) => (p.id ? 'i' + p.id : 'n' + p.name.trim().toLowerCase());

/** Zeilen einer Tabelle mit den Personen darin: [{ row, label, names }]. all: auch aus Spalten, in denen niemand benachrichtigt werden soll. */
function tableRows(el, all = false) {
  const defs = Array.isArray(el.colDefs) ? el.colDefs : [], { rows, cols } = TableOps.size(el);
  const people = defs.flatMap((d, c) => (c < cols && d?.t === 'person' && (all || !d.mute) ? [c] : []));
  if (!people.length) return [];
  const out = [];
  for (let r = el.header !== false ? 1 : 0; r < rows; r++) {
    const row = Array.isArray(el.cells?.[r]) ? el.cells[r] : [];
    const names = [...new Set(people.map((c) => String(row[c] ?? '').trim()).filter((n) => n && n.length <= MAX_NAME && n[0] !== '=').map(copy))];
    if (!names.length) continue;
    const at = row.findIndex((v, c) => c < cols && !['person', 'date'].includes(defs[c]?.t) && String(v ?? '').trim() && String(v)[0] !== '=');
    out.push({ row: r, label: at < 0 ? '' : short(row[at]), names });
  }
  return out;
}

const put = (map, key, v) => (map.has(key) ? map.get(key).push(v) : map.set(key, [v]));

// Person -> Zeilen { row, label }, für die sie zuständig ist
function tasksOf(el) {
  const out = new Map();
  if (el?.type === 'card') for (const p of assigneesOf(el)) out.set(keyOf(p), [{ label: '' }]);
  else if (el?.type === 'table') for (const r of tableRows(el)) for (const name of new Set(r.names.map((n) => keyOf({ name: n })))) put(out, name, { row: r.row, label: r.label });
  return out;
}

/** Person -> Bezeichnungen dieser Zeilen. Bei Karten eine leere: Dort gibt es nur eine Aufgabe, ihr Titel kommt erst beim Senden. */
const entries = (el) => new Map([...tasksOf(el)].map(([k, list]) => [k, list.map((x) => x.label)]));

/** Prüfsumme über den Inhalt einer Zeile ohne Personen, Daten und Formeln: Gleich benannte Zeilen sind verschiedene Aufgaben. Leer, wenn nichts darin steht. */
const MARK_CHARS = 500; // je Zelle, dazu zählt ihre Länge
const marks = new WeakMap(); // Element (wird nie verändert, nur ersetzt) -> Zeile -> Prüfsumme: In einer Zeile können viele Personen stehen
function markOf(el, row) {
  if (row === undefined) return '';
  if (!marks.has(el)) marks.set(el, new Map());
  const known = marks.get(el);
  if (!known.has(row)) known.set(row, countMark(el, row));
  return known.get(row);
}
function countMark(el, row) {
  const defs = Array.isArray(el.colDefs) ? el.colDefs : [], hash = crypto.createHash('sha256');
  let any = false;
  (el.cells?.[row] || []).forEach((v, c) => {
    const text = ['person', 'date'].includes(defs[c]?.t) ? '' : String(v ?? '').trim();
    if (!text || text[0] === '=') return;
    any = true;
    hash.update(`${c}:${text.length}:`).update(text.slice(0, MARK_CHARS));
  });
  return any ? hash.digest('base64url').slice(0, 22) : '';
}

// Was in list steht und nicht in other, jedes so oft, wie es dort fehlt. by: woran man dasselbe erkennt
function missing(list, other, by = (x) => x) {
  const left = other.map(by);
  return list.filter((x) => {
    const i = left.indexOf(by(x));
    if (i >= 0) left.splice(i, 1);
    return i < 0;
  });
}

const sameRow = (x) => x.label + '\n' + x.mark;
const peopleColumns = (el) => JSON.stringify((Array.isArray(el.colDefs) ? el.colDefs : []).map((d) => (d?.t === 'person' ? (d.mute ? 'm' : 'p') : 0)));

const marked = (el, list) => (list || []).map((x) => ({ label: x.label, mark: markOf(el, x.row), row: x.row ?? null }));
/** Wofür eine Person in einem Element zuständig ist: [{ label, mark, row }], row fehlt bei Karten (null) */
const tasksFor = (el, key) => marked(el, tasksOf(el).get(key));

/** Unterschied zweier Stände: { add, gone }, je Person -> [{ label, mark, row }] */
function changes(before, after) {
  const add = new Map(), gone = new Map();
  if (before?.type === 'table' && after?.type === 'table') {
    if (before.cells === after.cells && before.colDefs === after.colDefs) return { add, gone };
    // Wird eine Spalte erst jetzt zur Personenspalte oder der Hinweis dort eingeschaltet, ist niemand neu eingetragen
    if (peopleColumns(before) !== peopleColumns(after)) return { add, gone };
    if (TableOps.size(before).rows === TableOps.size(after).rows) {
      // Zeile für Zeile: Eine umbenannte Zeile ist keine neue Aufgabe
      const a = new Map(tableRows(before).map((r) => [r.row, r])), b = new Map(tableRows(after).map((r) => [r.row, r]));
      for (const row of new Set([...a.keys(), ...b.keys()])) {
        const was = new Set((a.get(row)?.names || []).map((name) => keyOf({ name }))), now = new Set((b.get(row)?.names || []).map((name) => keyOf({ name })));
        for (const k of now) if (!was.has(k)) put(add, k, { label: b.get(row).label, mark: markOf(after, row), row });
        for (const k of was) if (!now.has(k)) put(gone, k, { label: a.get(row).label, mark: markOf(before, row), row });
      }
      // Umsortiert: dieselbe Aufgabe an anderer Stelle
      for (const [k, list] of add) {
        const lost = gone.get(k) || [];
        add.set(k, missing(list, lost, sameRow));
        gone.set(k, missing(lost, list, sameRow));
      }
      return { add, gone };
    }
  }
  const was = tasksOf(before), now = tasksOf(after), label = (x) => x.label;
  for (const [k, list] of now) add.set(k, marked(after, missing(list, was.get(k) || [], label)));
  for (const [k, list] of was) gone.set(k, marked(before, missing(list, now.get(k) || [], label)));
  return { add, gone };
}

// Vor Kurzem Ausgetragenes oder Gelöschtes: Kommt es zurück (Rückgängig), ist das keine neue Aufgabe
const removed = new Map(); // boardId -> (Prüfsumme aus Element, Person und Zeile -> { n: wie oft, at }), beide zuletzt Benutztes am Ende
let removedSize = 0;
const removedKey = (elId, key, mark) => crypto.createHash('sha256').update(JSON.stringify([elId, key, mark])).digest('base64url').slice(0, 22);

function forgetRemoved(boardId, id) {
  const list = removed.get(boardId);
  if (list?.delete(id)) removedSize--;
  if (list && !list.size) removed.delete(boardId);
}

function rememberRemoved(boardId, id) {
  const now = Date.now(), n = (removed.get(boardId)?.get(id)?.n || 0) + 1;
  forgetRemoved(boardId, id);
  const list = removed.get(boardId) || new Map();
  removed.delete(boardId);
  removed.set(boardId, list.set(id, { n, at: now }));
  list.last = now;
  removedSize++;
  // Vorn steht jeweils das Älteste
  for (const [old, x] of list) {
    if (list.size <= MAX_REMOVED_BOARD && now - x.at <= AGAIN_MS) break;
    forgetRemoved(boardId, old);
  }
  for (const [board, other] of removed) {
    if (board === boardId || (removedSize <= MAX_REMOVED && now - other.last <= AGAIN_MS)) break;
    removed.delete(board);
    removedSize -= other.size;
  }
}

// Ist das ein eben ausgetragener Eintrag? Jede Austragung entschuldigt eine Rückkehr.
function comesBack(boardId, id) {
  const x = removed.get(boardId)?.get(id);
  if (!x || Date.now() - x.at > AGAIN_MS) return false;
  if (!--x.n) forgetRemoved(boardId, id);
  return true;
}

function lost(boardId, el, key, { label, mark }, uid) {
  // Noch nicht Gemeldetes ist damit erledigt, gleich wer es eingetragen hat
  const own = pending.get(`${boardId}|${uid}`);
  for (const p of [own, ...pending.values()]) {
    const list = p?.boardId === boardId && p.items.get(el.id)?.get(key)?.add, at = list ? list.findIndex((x) => x.row === null && x.label === label && x.mark === mark) : -1; // Die anderen kennt follow
    if (at < 0) continue;
    list.splice(at, 1);
    return;
  }
  // Eine leere Zeile gleicht jeder anderen. Und steht noch eine Meldung aus, ist vielleicht deren Zeile gemeint, inzwischen beschriftet:
  // Was davon noch gilt, zeigt sich beim Senden.
  if (el.type === 'table' && (!mark || own?.items.get(el.id)?.get(key)?.add.length)) return;
  rememberRemoved(boardId, removedKey(el.id, key, mark));
}

const sameCells = (a, b) => a === b || (!!a && !!b && a.length === b.length && a.every((v, i) => v === b[i]));

/** Wohin eine Zeile kam: r -> neue Nummer, undefined: gelöscht, null: nicht eindeutig. */
function rowMap(before, after) {
  const a = before.cells || [], b = after?.cells || [], [n, m] = [a.length, b.length];
  if (!after) return () => undefined;
  const less = Math.min(n, m), d = m - n;
  let top = 0, end = 0;
  while (top < less && sameCells(a[top], b[top])) top++;
  while (end < less && sameCells(a[n - 1 - end], b[m - 1 - end])) end++;
  const alike = (rows, row) => rows.flatMap((x, i) => (sameCells(x, row) ? [i] : []));
  return (r) => {
    // Am Stück eingefügt oder gelöscht: Zwischen gleichen Nachbarn ist die Stelle offen
    if (d && top + end >= less) {
      if (r < less - end) return r;
      if (d > 0) return r >= top ? r + d : null;
      return r >= top - d ? r + d : r >= top && r < less - end - d ? undefined : null;
    }
    if (!d && sameCells(a[r], b[r])) return r;
    const now = alike(b, a[r]), was = alike(a, a[r]);
    if (now.length === 1 && was.length === 1) return now[0]; // umsortiert
    return d || now.length >= was.length && now.length ? null : r; // sonst an Ort und Stelle geändert
  };
}

// Die Zeilen, zu denen noch Meldungen ausstehen, gehen mit: umbenannt, verschoben oder erledigt, weil die Person dort nicht mehr steht. So trifft es auch unter
// gleich benannten und leeren Zeilen die richtige. Ist die Zeile nicht eindeutig, hat der Eintrag keine Nummer mehr, und es zählt wieder die Beschriftung.
// gone: Austragungen aus changes; was damit erledigt ist, entfällt darin.
function follow(boardId, before, after, gone) {
  if (before?.type !== 'table' || (after && after.type !== 'table')) return;
  const here = [...pending.values()].flatMap((p) => (p.boardId === boardId && p.items.has(before.id) ? [p.items.get(before.id)] : []));
  if (!here.length) return;
  const to = rowMap(before, after), now = after ? tasksOf(after) : new Map();
  for (const items of here) for (const [key, entry] of items) {
    for (const x of entry.base) if (x.row !== null) x.row = to(x.row) ?? null;
    entry.add = entry.add.filter((x) => {
      if (x.row === null) return true;
      const row = to(x.row), there = Number.isInteger(row) && (now.get(key) || []).find((r) => r.row === row);
      if (there) {
        Object.assign(x, marked(after, [there])[0]);
        return true;
      }
      const list = gone.get(key) || [], was = x.row;
      x.row = null;
      if (row === null) return true;
      const exact = list.findIndex((g) => g.row === was), at = exact >= 0 ? exact : list.findIndex((g) => g.label === x.label);
      if (at < 0) return true; // Dieselbe Aufgabe steht jetzt an anderer Stelle
      list.splice(at, 1);
      return false;
    });
  }
}

/** Nach jeder Änderung an einem Element. before fehlt bei neuen Karten, after bei gelöschten Elementen. uid null: Die Änderung hat keinen Namen. */
function note(boardId, before, after, uid) {
  const el = after || before;
  if (!el || !['card', 'table'].includes(el.type) || before === after || (el.type === 'table' && !el.colDefs)) return;
  // Solange ein Beitrag privat war, wusste niemand davon
  const { add, gone } = changes(before?.priv ? null : before, after);
  if (!before?.priv) follow(boardId, before, after, gone);
  for (const [key, list] of gone) for (const x of list) lost(boardId, before, key, x, uid);
  if (!after || uid === null || after.priv || after.anon) return;
  const id = `${boardId}|${uid}`;
  let p = pending.get(id), base = null, to = null;
  for (const [name, list] of add) {
    // Nichts Neues: eben erst ausgetragen, oder die Person stand in dieser Zeile schon, bevor der wartende Hinweis begann, und darin steht noch dasselbe
    const key = copy(name), old = p?.items.get(el.id)?.get(key)?.base || [], was = (x) => Number.isInteger(x.row) && old.some((o) => o.row === x.row && o.mark === x.mark);
    const news = list.filter((x) => !comesBack(boardId, removedKey(el.id, key, x.mark)) && !was(x));
    if (!news.length) continue;
    if (!p) {
      if (pending.size >= MAX_PENDING) return;
      pending.set(id, p = { boardId, by: uid, items: new Map(), size: 0, since: Date.now(), timer: null });
    }
    if (p.size >= MAX_ITEMS) break;
    if (!p.items.has(el.id)) p.items.set(el.id, new Map());
    const here = p.items.get(el.id);
    if (!here.has(key)) {
      const from = marked(before, (base ||= tasksOf(before?.priv ? null : before)).get(name));
      for (const x of from) if (x.row !== null) x.row = (to ||= rowMap(before, after))(x.row) ?? null; // Gezählt wird ab jetzt im neuen Stand
      here.set(key, { add: [], base: from });
    }
    const some = news.slice(0, MAX_ITEMS - p.size);
    here.get(key).add.push(...some);
    p.size += some.length;
  }
  if (!p) return;
  clearTimeout(p.timer);
  p.timer = setTimeout(() => done(id), Math.max(0, Math.min(QUIET_MS, p.since + MAX_WAIT_MS - Date.now())));
  p.timer.unref();
}

/** Welche der eingetragenen Zeilen es noch gibt, ohne die von vorher (base). Wurde eine inzwischen anders benannt, zählt, was seither dazukam. */
function standing({ add, base }, now) {
  // Zuerst, was seine Zeile noch hat: Eine alte, gleich benannte zählt sonst für sie. Danach die Zeilen, die nicht mehr eindeutig sind.
  const sure = new Set(), found = add.flatMap((x) => {
    const y = Number.isInteger(x.row) && now.find((r) => r.row === x.row && sameRow(r) === sameRow(x) && !sure.has(r));
    return y ? (sure.add(y), [x]) : [];
  });
  now = now.filter((r) => !sure.has(r));
  add = add.filter((x) => !found.includes(x));
  const same = [], left = missing(now, base, sameRow).map((x) => x.label);
  let renamed = 0;
  for (const { label } of add) {
    const i = left.indexOf(label);
    if (i >= 0) same.push(...left.splice(i, 1));
    else renamed++;
  }
  // Zuerst neue Namen: Eine Zeile von vorher sieht auch nur anders aus, wenn sich in ihr eine andere Zelle geändert hat
  const fresh = missing(left.map((label) => ({ label })), missing(base, now, sameRow), (x) => x.label).map((x) => x.label), old = missing(left, fresh, (x) => x);
  return [...found.map((x) => x.label), ...same, ...[...fresh, ...old].slice(0, renamed)];
}

async function done(id) {
  const p = pending.get(id);
  if (!p) return;
  clearTimeout(p.timer);
  pending.delete(id);
  await send(p).catch((err) => log.error('Zuständigkeiten konnten nicht gemeldet werden', { boardId: p.boardId, err }));
}

/** Alles Wartende sofort melden (Tests) */
const flush = async () => {
  for (const id of [...pending.keys()]) await done(id);
};

// Ein Name meint ein Konto nur, wenn ihn genau eine Person des Boards trägt
function resolver(people) {
  const ids = new Set(people.map((p) => p.id)), names = new Map();
  for (const p of people) {
    const k = p.displayName.trim().toLowerCase();
    names.set(k, names.has(k) ? null : p.id);
  }
  return (key) => (key[0] === 'i' ? (ids.has(key.slice(1)) ? key.slice(1) : null) : names.get(key.slice(1)) || null);
}

async function send(p) {
  const boards = require('./boards'), notify = require('./notify');
  const gained = [...p.items].flatMap(([elId, m]) => [...m].filter(([, x]) => x.add.length).map(([key, x]) => ({ elId, key, ...x })));
  if (!gained.length) return;
  const people = (await notify.boardPeople(p.boardId, null, { limit: MAX_PEOPLE })).filter((x) => !x.guest), find = resolver(people);
  const mine = new Map(); // Empfänger -> Einträge
  for (const g of gained) {
    const to = find(g.key);
    if (to && to !== String(p.by)) mine.set(to, [...(mine.get(to) || []), g]);
  }
  if (!mine.size) return;
  const users = new Map((await db.query('SELECT * FROM users WHERE id = ANY($1::bigint[])', [[...mine.keys(), p.by]])).rows.map((u) => [String(u.id), u]));
  const actor = users.get(String(p.by));
  if (!actor || actor.role === 'guest') return; // Gäste melden nichts, auch nicht beim Aufdecken
  const hidden = await require('./externals').hiddenOn(p.boardId, p.by), origin = await require('./settings').siteOrigin();
  const b = await boards.load(p.boardId);
  for (const [to, list] of mine) {
    const target = users.get(to);
    if (!target || target.notify_tasks === false || hidden.has(to)) continue;
    const { role } = await boards.access(p.boardId, target);
    // Nach jedem Warten am aktuellen Stand: Der Eintrag kann inzwischen fort, verborgen oder namenlos sein
    if (!b || b.removed || b.archived || boards.isIncognito(b)) return;
    if (!role) continue;
    const news = [], tasks = new Map();
    for (const g of list) {
      const el = b.elements.get(g.elId);
      if (!el || el.priv || el.anon || !boards.canSeeElement(b, el, to, role)) continue;
      if (!tasks.has(el)) tasks.set(el, tasksOf(el));
      for (const label of standing(g, marked(el, tasks.get(el).get(g.key)))) news.push({ id: g.elId, label: el.type === 'card' ? short(el.title) : label });
    }
    if (!news.length) continue;
    try {
      auth.rateLimit('assigned:' + p.by, PER_USER, 3600000);
    } catch (e) {
      if (!e.status) throw e;
      log.warn('Zuständigkeiten nicht gemeldet: Grenze je Stunde erreicht', { boardId: b.id, userId: p.by });
      return;
    }
    await notify.create({ boardId: b.id, boardName: b.name, kind: 'assigned', actor, elementId: news[0].id, excerpt: news[0].label + (news.length > 1 ? ` +${news.length - 1}` : ''), userIds: [to], origin });
  }
}

/** Alles vergessen (Tests) */
function reset() {
  for (const p of pending.values()) clearTimeout(p.timer);
  pending.clear();
  removed.clear();
  removedSize = 0;
}

module.exports = { removed, reset, standing, tasksFor, note, flush, pending, entries, tableRows, resolver, keyOf, short, MAX_PEOPLE };
