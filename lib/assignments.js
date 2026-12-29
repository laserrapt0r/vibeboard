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

const pending = new Map(); // boardId|uid -> { boardId, by, items: elementId -> (Person -> { n, labels }), size, since, timer }
const told = new Map(); // boardId|elementId|Zeile|Person -> Zeitpunkt

const short = (t) => String(t ?? '').replace(/\s+/g, ' ').trim().slice(0, MAX_LABEL).toWellFormed();
// Gewählte Personen nach Konto, eingetragene nach Namen (wie „Meine Aufgaben“)
const keyOf = (p) => (p.id ? 'i' + p.id : 'n' + p.name.trim().toLowerCase());

/** Zeilen einer Tabelle mit den Personen darin: [{ row, label, names }]. Spalten, in denen niemand benachrichtigt werden soll, zählen nicht. */
function tableRows(el) {
  const defs = Array.isArray(el.colDefs) ? el.colDefs : [], { rows, cols } = TableOps.size(el);
  const people = defs.flatMap((d, c) => (c < cols && d?.t === 'person' && !d.mute ? [c] : []));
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

/** Person -> Bezeichnungen der Karte oder der Zeilen, für die sie zuständig ist */
function entries(el) {
  const out = new Map(), add = (key, label) => out.set(key, [...(out.get(key) || []), label]);
  if (el?.type === 'card') for (const p of assigneesOf(el)) add(keyOf(p), short(el.title));
  else if (el?.type === 'table') for (const r of tableRows(el)) for (const name of r.names) add(keyOf({ name }), r.label);
  return out;
}

/** Nach jeder Änderung an einem Element. before fehlt bei neuen Karten. uid null: Die Änderung hat keinen Namen. */
function note(boardId, before, after, uid) {
  if (!after || !['card', 'table'].includes(after.type) || uid === null || after.priv || after.anon) return;
  if (before === after || (after.type === 'table' && !after.colDefs)) return;
  // Solange ein Beitrag privat war, wusste niemand davon
  const was = before && !before.priv ? entries(before) : new Map(), now = entries(after), changed = [];
  for (const key of new Set([...was.keys(), ...now.keys()])) {
    const a = was.get(key) || [], b = now.get(key) || [];
    if (a.length !== b.length) changed.push([key, b.length - a.length, b.filter((l) => !a.includes(l)).slice(0, Math.max(0, b.length - a.length))]);
  }
  const id = `${boardId}|${uid}`;
  let p = pending.get(id);
  if (!changed.length || (!p && !changed.some(([, n]) => n > 0))) return;
  if (!p) {
    if (pending.size >= MAX_PENDING) return;
    pending.set(id, p = { boardId, by: uid, items: new Map(), size: 0, since: Date.now(), timer: null });
  }
  if (!p.items.has(after.id)) p.items.set(after.id, new Map());
  const here = p.items.get(after.id);
  for (const [key, n, labels] of changed) {
    if (!here.has(key) && p.size >= MAX_ITEMS) continue;
    if (!here.has(key)) p.size++;
    const cur = here.get(key) || { n: 0, labels: [] };
    here.set(key, { n: cur.n + n, labels: [...cur.labels, ...labels].slice(-20) });
  }
  clearTimeout(p.timer);
  p.timer = setTimeout(() => done(id), Math.max(0, Math.min(QUIET_MS, p.since + MAX_WAIT_MS - Date.now())));
  p.timer.unref();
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
  const gained = [...p.items].flatMap(([elId, m]) => [...m].filter(([, x]) => x.n > 0).map(([key, x]) => ({ elId, key, labels: x.labels })));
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
  if (!actor) return;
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
      for (const label of el.type === 'card' ? labels : g.labels.filter((l) => labels.includes(l)).concat(g.labels.length ? [] : [''])) {
        const key = `${b.id}|${g.elId}|${el.type === 'card' ? '' : label}|${to}`;
        if (now - (told.get(key) || 0) < AGAIN_MS) continue;
        told.set(key, now);
        news.push({ id: g.elId, label });
      }
    }
    if (!news.length) continue;
    try {
      auth.rateLimit('assigned:' + p.by, PER_USER, 3600000);
    } catch (e) {
      if (!e.status) throw e;
      return;
    }
    await notify.create({ boardId: b.id, boardName: b.name, kind: 'assigned', actor, elementId: news[0].id, excerpt: news[0].label + (news.length > 1 ? ` +${news.length - 1}` : ''), userIds: [to], origin });
  }
}

module.exports = { note, flush, pending, entries, tableRows, resolver, keyOf, short, MAX_PEOPLE };
