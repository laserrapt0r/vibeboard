'use strict';
// Pakete von Änderungen, die schon ausgeführt sind. Bleibt die Antwort aus, schickt der Browser dasselbe Paket mit derselben Kennung noch einmal. Ohne
// dieses Gedächtnis zählte eine Stimme doppelt, eine Schätzrunde spränge weiter, und ein alter Stand überschriebe, was andere inzwischen geändert haben.
// Gemerkt wird je Board und Person und nur im Speicher, nie der Inhalt der Antwort: Bis zur Wiederholung können Rechte enden. Eine Kennung sieht nur
// die Person, die sie gewählt hat; sie steht weder im Protokoll noch in Nachrichten an andere.
const PER_PERSON = 100;
const TOTAL = 20000;
const MAX_CHARS = 16 * 1024 * 1024;
const KEEP_MS = 12 * 3600000;
const MAX_IDS = 5000; // Kennungen je Eintrag

const all = new Map(); // Schlüssel → { who, at, size, running, note }, älteste zuerst
const people = new Map(); // Board und Person → Zahl der Einträge
let chars = 0;

const whoOf = (boardId, uid) => `${boardId}|${uid}`;
const keyOf = (boardId, uid, packet) => `${boardId}|${uid}|${packet}`;

function drop(key) {
  const e = all.get(key);
  if (!e) return;
  all.delete(key);
  chars -= e.size;
  const left = (people.get(e.who) || 1) - 1;
  if (left) people.set(e.who, left);
  else people.delete(e.who);
}

function tidy(who) {
  const now = Date.now();
  for (const [key, e] of all) {
    const over = all.size > TOTAL || chars > MAX_CHARS;
    if (!over && now - e.at <= KEEP_MS) break;
    if (!e.running) drop(key);
  }
  if ((people.get(who) || 0) > PER_PERSON) {
    for (const [key, e] of all) {
      if (e.who !== who || e.running) continue;
      drop(key);
      if (people.get(who) <= PER_PERSON) break;
    }
  }
}

/** Eintrag zu diesem Paket oder undefined. running: Es wird gerade ausgeführt; das Versprechen endet, sobald es fertig ist. */
const find = (boardId, uid, packet) => all.get(keyOf(boardId, uid, packet));

/** Merkt ein Paket vor. Liefert { done(note), failed() }; bis dahin gilt es als laufend. null: zu viele zugleich. */
function begin(boardId, uid, packet) {
  const key = keyOf(boardId, uid, packet), who = whoOf(boardId, uid);
  tidy(who);
  if ((people.get(who) || 0) > PER_PERSON) return null;
  let release;
  const e = { who, at: Date.now(), size: key.length, running: new Promise((r) => (release = r)), note: null };
  all.set(key, e);
  people.set(who, (people.get(who) || 0) + 1);
  chars += e.size;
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
      const more = JSON.stringify(note).length;
      e.size += more;
      chars += more;
      all.delete(key); // nach hinten: zuletzt fertig
      all.set(key, e);
      tidy(who);
    }),
    failed: () => settle(() => drop(key)),
  };
}

// Was die erste Antwort sagte, soweit es nur aus Kennungen besteht, die der Browser selbst genannt hat. renew: Sie trug mehr (gültigen Stand,
// Hinweise). Das zeigt ihm eine neue Begrüßung nach den Rechten, die dann gelten.
const PLAIN = new Set(['ok', 'seq', 'save', 'rejected', 'gone', 'heldComments', 'again']);
const ids = (list) => (list || []).slice(0, MAX_IDS);
function noteOf(reply) {
  return {
    seq: reply.seq, rejected: ids(reply.rejected).map((x) => ({ id: x.id, reason: x.reason })), gone: ids(reply.gone), heldComments: ids(reply.heldComments), again: ids(reply.again),
    renew: Object.keys(reply).some((k) => !PLAIN.has(k)), refused: !!(reply.error || reply.blocked),
  };
}

const size = () => ({ entries: all.size, chars, people: people.size });

module.exports = { find, begin, noteOf, size, PER_PERSON };
