'use strict';
// Wer an einer Karte oder in der Personenspalte einer Tabelle als zuständig eingetragen wird, erfährt es. Eingetragen wird oft in einem Zug an vielen
// Stellen und Zeichen für Zeichen: Gemeldet wird darum gesammelt, sobald die eintragende Person auf diesem Board kurz ruht. Es zählt, was dann noch gilt.
//
// Ohne Namen entstandene Änderungen (Inkognito-Modus, anonyme Beiträge), Private und Einträge von Gästen melden nichts: Die Meldung nennt, wer es war.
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
const AGAIN_MS = 24 * 3600000; // derselbe Eintrag nicht noch einmal, etwa nach Löschen und Rückgängig
const PER_USER = 200; // Meldungen je eintragender Person und Stunde
const MAX_LABEL = 80;
const MAX_REMOVED = 50000;

const pending = new Map(); // boardId|uid -> { boardId, by, items: elementId -> (Person -> { add, base }), size, since, timer }
const told = new Map(); // boardId|elementId|Zeile|Person -> Zeitpunkt

const short = (t) => String(t ?? '').replace(/\s+/g, ' ').trim().slice(0, MAX_LABEL).toWellFormed();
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
    const names = [...new Set(people.map((c) => String(row[c] ?? '').trim()).filter((n) => n && n[0] !== '='))];
    if (!names.length) continue;
    const at = row.findIndex((v, c) => c < cols && !['person', 'date'].includes(defs[c]?.t) && String(v ?? '').trim() && String(v)[0] !== '=');
    out.push({ row: r, label: at < 0 ? '' : short(row[at]), names });
  }
  return out;
}

const put = (map, key, v) => (map.has(key) ? map.get(key).push(v) : map.set(key, [v]));

/** Person -> Bezeichnungen der Zeilen, für die sie zuständig ist. Bei Karten eine leere: Dort gibt es nur eine Aufgabe, ihr Titel kommt erst beim Senden. */
function entries(el) {
  const out = new Map();
  if (el?.type === 'card') for (const p of assigneesOf(el)) out.set(keyOf(p), ['']);
  else if (el?.type === 'table') for (const r of tableRows(el)) for (const name of new Set(r.names.map((n) => keyOf({ name: n })))) put(out, name, r.label);
  return out;
}

// Was in list steht und nicht in other, jede Bezeichnung so oft, wie sie dort fehlt
function missing(list, other) {
  const left = [...other];
  return list.filter((x) => {
    const i = left.indexOf(x);
    if (i >= 0) left.splice(i, 1);
    return i < 0;
  });
}

const peopleColumns = (el) => JSON.stringify((Array.isArray(el.colDefs) ? el.colDefs : []).map((d) => (d?.t === 'person' ? (d.mute ? 'm' : 'p') : 0)));

/** Unterschied zweier Stände: { add, gone }, je Person -> Bezeichnungen */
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
        for (const k of now) if (!was.has(k)) put(add, k, b.get(row).label);
        for (const k of was) if (!now.has(k)) put(gone, k, a.get(row).label);
      }
      // Umsortiert: dieselbe Aufgabe an anderer Stelle
      for (const [k, list] of add) {
        const lost = gone.get(k) || [];
        add.set(k, missing(list, lost));
        gone.set(k, missing(lost, list));
      }
      return { add, gone };
    }
  }
  const was = entries(before), now = entries(after);
  for (const [k, list] of now) add.set(k, missing(list, was.get(k) || []));
  for (const [k, list] of was) gone.set(k, missing(list, now.get(k) || []));
  return { add, gone };
}

// Vor Kurzem Ausgetragenes oder Gelöschtes: Kommt es zurück (Rückgängig), ist das keine neue Aufgabe
const removed = new Map();
const removedKey = (boardId, elId, key, label) => `${boardId}|${elId}|${key}|${label}`;
function lost(boardId, elId, key, label, uid) {
  // Noch nicht Gemeldetes ist damit erledigt, gleich wer es eingetragen hat. Die Zeile kann inzwischen anders heißen.
  const own = pending.get(`${boardId}|${uid}`);
  for (const p of [own, ...pending.values()]) {
    const list = p?.boardId === boardId && p.items.get(elId)?.get(key)?.add;
    if (!list?.length) continue;
    const i = list.indexOf(label), at = i >= 0 ? i : p === own ? list.indexOf('') : -1;
    if (at < 0) continue;
    list.splice(at, 1);
    return;
  }
  const id = removedKey(boardId, elId, key, label);
  removed.delete(id);
  removed.set(id, Date.now());
  if (removed.size > MAX_REMOVED) removed.delete(removed.keys().next().value);
}

/** Nach jeder Änderung an einem Element. before fehlt bei neuen Karten, after bei gelöschten Elementen. uid null: Die Änderung hat keinen Namen. */
function note(boardId, before, after, uid) {
  const el = after || before;
  if (!el || !['card', 'table'].includes(el.type) || before === after || (el.type === 'table' && !el.colDefs)) return;
  // Solange ein Beitrag privat war, wusste niemand davon
  const { add, gone } = changes(before?.priv ? null : before, after);
  for (const [key, labels] of gone) for (const label of labels) lost(boardId, el.id, key, label, uid);
  if (!after || uid === null || after.priv || after.anon) return;
  const id = `${boardId}|${uid}`;
  let p = pending.get(id), base = null;
  for (const [key, labels] of add) {
    const news = labels.filter((label) => Date.now() - (removed.get(removedKey(boardId, el.id, key, label)) || 0) > AGAIN_MS);
    if (!news.length) continue;
    if (!p) {
      if (pending.size >= MAX_PENDING) return;
      pending.set(id, p = { boardId, by: uid, items: new Map(), size: 0, since: Date.now(), timer: null });
    }
    if (p.size >= MAX_ITEMS) break;
    if (!p.items.has(el.id)) p.items.set(el.id, new Map());
    const here = p.items.get(el.id);
    if (!here.has(key)) here.set(key, { add: [], base: (base ||= entries(before?.priv ? null : before)).get(key) || [] });
    here.get(key).add.push(...news.slice(0, MAX_ITEMS - p.size));
    p.size += news.length;
  }
  if (!p) return;
  clearTimeout(p.timer);
  p.timer = setTimeout(() => done(id), Math.max(0, Math.min(QUIET_MS, p.since + MAX_WAIT_MS - Date.now())));
  p.timer.unref();
}

/** Welche der eingetragenen Zeilen es noch gibt. Wurde eine inzwischen anders benannt, zählt, was seither dazukam. */
function standing({ add, base }, now) {
  const same = [], left = [...now];
  let renamed = 0;
  for (const label of add) {
    const i = left.indexOf(label);
    if (i >= 0) same.push(...left.splice(i, 1));
    else renamed++;
  }
  return [...same, ...missing(left, base).slice(0, renamed)];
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
  const b = await boards.load(p.boardId), now = Date.now();
  if (told.size > 20000) for (const [k, t] of told) if (now - t > AGAIN_MS) told.delete(k);
  for (const [to, list] of mine) {
    const target = users.get(to);
    if (!target || target.notify_tasks === false || hidden.has(to)) continue;
    const { role } = await boards.access(p.boardId, target);
    // Nach jedem Warten am aktuellen Stand: Der Eintrag kann inzwischen fort, verborgen oder namenlos sein
    if (!b || b.removed || b.archived || boards.isIncognito(b)) return;
    if (!role) continue;
    const news = [];
    for (const g of list) {
      const el = b.elements.get(g.elId);
      if (!el || el.priv || el.anon || !boards.canSeeElement(b, el, to, role)) continue;
      const labels = entries(el).get(g.key);
      if (!labels) continue;
      for (const label of standing(g, labels)) {
        const key = `${b.id}|${g.elId}|${label}|${to}`;
        if (now - (told.get(key) || 0) >= AGAIN_MS) news.push({ id: g.elId, label: el.type === 'card' ? short(el.title) : label, key });
      }
    }
    if (!news.length) continue;
    try {
      auth.rateLimit('assigned:' + p.by, PER_USER, 3600000);
    } catch (e) {
      if (!e.status) throw e;
      log.warn('Zuständigkeiten nicht gemeldet: Grenze je Stunde erreicht', { boardId: b.id, userId: p.by });
      return;
    }
    for (const x of news) told.set(x.key, now);
    await notify.create({ boardId: b.id, boardName: b.name, kind: 'assigned', actor, elementId: news[0].id, excerpt: news[0].label + (news.length > 1 ? ` +${news.length - 1}` : ''), userIds: [to], origin });
  }
}

module.exports = { removed, standing, note, flush, pending, entries, tableRows, resolver, keyOf, short, MAX_PEOPLE };
