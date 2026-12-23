'use strict';
// @Erwähnungen in Notizen, Textfeldern und Formen. Getippt wird Zeichen für Zeichen: Gemeldet wird darum erst, wenn das Element kurz ruht, und nur,
// wer in dieser Zeit neu dazukam. Der Zustand liegt im Speicher; ein Neustart verschluckt höchstens die letzten Sekunden.
//
// Ohne Namen entstandene Änderungen (Inkognito-Modus, anonyme Beiträge) und private Beiträge melden nie etwas: Die Meldung nennt, wer geschrieben hat.
const db = require('./db');
const auth = require('./auth');
const log = require('./log').child('text-mentions');

const TYPES = new Set(['sticky', 'text', 'shape']);
const QUIET_MS = 15000; // so lange muss das Element ruhen
const MAX_WAIT_MS = 120000; // spätestens dann, auch wenn weiter getippt wird
const MAX_STEPS = 20; // Wechsel zwischen Schreibenden, die auseinandergehalten werden
const MAX_PENDING = 2000; // schützt den Speicher
const MAX_BOARD = 300; // Kein Board und keine Person soll allen anderen die Plätze nehmen
const MAX_PERSON = 50;
const MAX_TEXT = 5000;
const AGAIN_MS = 24 * 3600000; // dieselbe Person am selben Element nicht noch einmal
const PER_USER = 60; // Meldungen je schreibender Person und Stunde

const pending = new Map(); // boardId|elementId -> { boardId, id, first, by, steps: [{ uid, text }], timer, since }
const told = new Map(); // boardId|elementId|uid -> Zeitpunkt

const textOf = (el) => String(el?.text || '').slice(0, MAX_TEXT);
const forget = (boardId, id) => {
  const key = `${boardId}|${id}`, p = pending.get(key);
  if (p) clearTimeout(p.timer);
  pending.delete(key);
};

// Noch Platz für ein weiteres Element? Es zählt bei der Person, die es angefangen hat.
function room(boardId, uid) {
  if (pending.size >= MAX_PENDING) return false;
  let onBoard = 0, own = 0;
  for (const p of pending.values()) {
    if (p.boardId === boardId) onBoard++;
    if (p.by === uid) own++;
  }
  return onBoard < MAX_BOARD && own < MAX_PERSON;
}

// Nach jeder Änderung an einem Element. uid null: Die Änderung hat keinen Namen, dann zählt auch nicht, was gerade in Arbeit war.
function note(boardId, before, after, uid) {
  if (!after || !TYPES.has(after.type) || textOf(before) === textOf(after)) return;
  const key = `${boardId}|${after.id}`;
  if (uid === null || after.priv || after.anon) return forget(boardId, after.id);
  let p = pending.get(key);
  if (!p) {
    // Nichts zu melden, solange kein „@“ im Text steht
    if (!textOf(after).includes('@') || !room(boardId, uid)) return;
    p = { boardId, id: after.id, by: uid, first: textOf(before), steps: [], timer: null, since: Date.now() };
    pending.set(key, p);
  }
  const last = p.steps.at(-1);
  if (last && last.uid === uid) last.text = textOf(after);
  else p.steps.push({ uid, text: textOf(after) });
  clearTimeout(p.timer);
  const wait = p.steps.length > MAX_STEPS ? 0 : Math.max(0, Math.min(QUIET_MS, p.since + MAX_WAIT_MS - Date.now()));
  p.timer = setTimeout(() => {
    pending.delete(key);
    send(p).catch((err) => log.error('Erwähnungen in einem Element konnten nicht gemeldet werden', { boardId, err }));
  }, wait);
  p.timer.unref();
}

// Wer kam bei wem dazu? Ein Name, der am Ende nicht mehr dasteht, zählt nicht.
function added(p, people) {
  const { mentionedIds } = require('./notify');
  const out = new Map(); // Erwähnte -> Schreibende
  const initial = mentionedIds(p.first, people);
  let was = initial;
  for (const s of p.steps) {
    const now = mentionedIds(s.text, people);
    for (const id of now) if (!was.has(id)) out.set(id, s.uid);
    was = now;
  }
  for (const id of [...out.keys()]) if (!was.has(id) || initial.has(id)) out.delete(id);
  return out;
}

async function send(p) {
  const boards = require('./boards');
  const notify = require('./notify');
  const people = (await notify.boardPeople(p.boardId)).filter((x) => !x.guest);
  const who = added(p, people);
  if (!who.size) return;
  const b = await boards.load(p.boardId);
  const el = () => b.elements.get(p.id);
  const users = new Map((await db.query('SELECT * FROM users WHERE id = ANY($1::bigint[])', [[...new Set([...who.keys(), ...who.values()])]])).rows.map((u) => [String(u.id), u]));
  const now = Date.now();
  if (told.size > 5000) for (const [k, t] of told) if (now - t > AGAIN_MS) told.delete(k);
  const origin = await require('./settings').siteOrigin();
  const hidden = new Map();
  for (const by of new Set(who.values())) hidden.set(by, await require('./externals').hiddenOn(p.boardId, by));
  for (const [id, by] of who) {
    if (hidden.get(by).has(id)) continue;
    const key = `${p.boardId}|${p.id}|${id}`;
    const target = users.get(id), actor = users.get(by);
    if (id === by || !target || !actor || now - (told.get(key) || 0) < AGAIN_MS) continue;
    const { role } = await boards.access(p.boardId, target);
    // Nach jedem Warten am aktuellen Stand: Das Element kann inzwischen gelöscht, verborgen oder namenlos sein
    if (!b || b.removed || b.archived || boards.isIncognito(b) || !el() || el().priv || el().anon) return;
    if (!role || !boards.canSeeElement(b, el(), id, role)) continue;
    try {
      auth.rateLimit('mention-text:' + by, PER_USER, 3600000);
    } catch (e) {
      if (!e.status) throw e;
      continue;
    }
    told.set(key, now);
    await notify.create({ boardId: b.id, boardName: b.name, kind: 'mention_text', actor, elementId: p.id, excerpt: textOf(el()), userIds: [id], origin });
  }
}

module.exports = { note, forget, added, pending, MAX_PERSON, MAX_BOARD };
