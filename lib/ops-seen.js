'use strict';
// Pakete von Änderungen, die schon ausgeführt sind. Bleibt die Antwort aus, schickt der Browser dasselbe Paket mit derselben Kennung noch einmal. Ohne
// dieses Gedächtnis zählte eine Stimme doppelt, eine Schätzrunde spränge weiter, und ein alter Stand überschriebe, was andere inzwischen geändert haben.
// Gemerkt wird je Board und Person und nur im Speicher, nie der Inhalt der Antwort: Bis zur Wiederholung können Rechte enden. Eine Kennung sieht nur
// die Person, die sie gewählt hat; sie steht weder im Protokoll noch in Nachrichten an andere.
const { validId } = require('./sanitize');

const PER_PERSON = 100;
const TOTAL = 20000;
const MAX_CHARS = 16 * 1024 * 1024;
const KEEP_MS = 12 * 3600000;
const MAX_IDS = 5000; // Kennungen je Eintrag
const MAX_ENTRY = 32 * 1024; // Zeichen je Eintrag
const MAX_PERSON = 256 * 1024; // Zeichen je Person und Board

const all = new Map(); // Schlüssel → { who, uid, at, size, running, note }, älteste zuerst
const people = new Map(); // Board und Person → { count, size }
const persons = new Map(); // Person → dasselbe über alle Boards
let chars = 0;

function count(map, key, n, size) {
  const p = map.get(key) || { count: 0, size: 0 };
  p.count += n;
  p.size += size;
  if (p.count) map.set(key, p);
  else map.delete(key);
}

const whoOf = (boardId, uid) => `${boardId}|${uid}`;
const keyOf = (boardId, uid, packet) => `${boardId}|${uid}|${packet}`;

function drop(key) {
  const e = all.get(key);
  if (!e) return;
  all.delete(key);
  chars -= e.size;
  count(people, e.who, -1, -e.size);
  count(persons, e.uid, -1, -e.size);
}

function tidy(who) {
  const now = Date.now();
  for (const [key, e] of all) {
    if (now - e.at <= KEEP_MS) break;
    if (!e.running) drop(key);
  }
  const mine = () => people.get(who);
  if (mine()?.count > PER_PERSON || mine()?.size > MAX_PERSON) shrink((e) => e.who === who, () => !mine() || (mine().count <= PER_PERSON && mine().size <= MAX_PERSON));
  // Wird es insgesamt zu viel, gibt nach, wer über alle Boards am meisten belegt, je nach Grenze an Einträgen oder an Zeichen: So verdrängt niemand die
  // Einträge der anderen, auch nicht mit vielen eigenen Boards
  while (all.size > TOTAL || chars > MAX_CHARS) {
    const by = all.size > TOTAL ? 'count' : 'size';
    let most = null;
    for (const [uid, p] of persons) if (!most || p[by] > most.p[by]) most = { uid, p };
    const half = most ? most.p[by] / 2 : 0, before = all.size;
    if (most) shrink((e) => e.uid === most.uid, () => most.p[by] <= half);
    if (all.size === before) break; // nur noch Laufendes
  }
}

// Älteste Einträge entfernen, auf die which zutrifft, bis es reicht
function shrink(which, enough) {
  for (const [key, e] of all) {
    if (enough()) return;
    if (!e.running && which(e)) drop(key);
  }
}

/** Eintrag zu diesem Paket oder undefined. running: Es wird gerade ausgeführt; das Versprechen endet, sobald es fertig ist. */
const find = (boardId, uid, packet) => all.get(keyOf(boardId, uid, packet));

/** Merkt ein Paket vor. Liefert { done(note), failed() }; bis dahin gilt es als laufend. null: zu viele zugleich. */
function begin(boardId, uid, packet) {
  const key = keyOf(boardId, uid, packet), who = whoOf(boardId, uid);
  tidy(who);
  if (people.get(who)?.count > PER_PERSON) return null;
  let release;
  const e = { who, uid: String(uid), at: Date.now(), size: 0, running: new Promise((r) => (release = r)), note: null };
  all.set(key, e);
  const grow = (n) => {
    e.size += n;
    chars += n;
    count(people, who, 0, n);
    count(persons, e.uid, 0, n);
  };
  count(people, who, 1, 0);
  count(persons, e.uid, 1, 0);
  grow(key.length);
  const settle = (fn) => {
    if (!e.running) return;
    e.running = null;
    fn();
    release();
  };
  return {
    done: (note) => settle(() => {
      e.note = note;
      e.at = Date.now();
      grow(JSON.stringify(note).length);
      all.delete(key); // nach hinten: zuletzt fertig
      all.set(key, e);
      tidy(who);
    }),
    failed: () => settle(() => drop(key)),
  };
}

// Was die erste Antwort sagte, soweit es nur aus Kennungen besteht, die der Browser selbst genannt hat. renew: Sie trug mehr (gültigen Stand,
// Hinweise). Das zeigt ihm eine neue Begrüßung nach den Rechten, die dann gelten.
const PLAIN = new Set(['ok', 'seq', 'save', 'rejected', 'gone', 'heldComments', 'again', 'refusedComments', 'undone']);
const ids = (list) => (list || []).filter(validId).slice(0, MAX_IDS);
function noteOf(reply) {
  const note = {
    seq: reply.seq, rejected: (reply.rejected || []).filter((x) => validId(x.id)).slice(0, MAX_IDS).map((x) => ({ id: x.id, reason: x.reason })), gone: ids(reply.gone), heldComments: ids(reply.heldComments), again: ids(reply.again), refusedComments: ids(reply.refusedComments), undone: (reply.undone || []).slice(0, MAX_IDS),
    renew: Object.keys(reply).some((k) => !PLAIN.has(k)), refused: !!(reply.error || reply.blocked || reply.refused),
  };
  // Zu viel für einen Eintrag: Statt der Einzelheiten holt der Browser den gültigen Stand. Kommentare, die noch einmal kommen sollen oder abgelehnt sind, bleiben genannt.
  return JSON.stringify(note).length <= MAX_ENTRY ? note : { ...note, rejected: [], gone: [], refused: note.refused || note.rejected.length > 0, renew: true };
}

const size = () => ({ entries: all.size, chars, people: people.size });

module.exports = { find, begin, noteOf, size, PER_PERSON, MAX_ENTRY };
