'use strict';
// Begrenzt, was viel Arbeitsspeicher, Rechenzeit oder Verbindungen braucht
const { HttpError } = require('./http');

const RETRY_SECONDS = 5; // So bald darf der Browser es noch einmal versuchen
const crowded = (message) => Object.assign(new HttpError(429, message), { retryAfter: RETRY_SECONDS });

/** Je Person ein Vorgang, im ganzen Server höchstens running zugleich. Gewartet wird nicht: Wer wartet, hielte die Verbindung offen. */
function gate(running, { mine, busy }) {
  const people = new Set();
  return async (userId, work) => {
    const key = String(userId);
    if (people.has(key)) throw crowded(mine);
    if (people.size >= running) throw crowded(busy);
    people.add(key);
    try {
      return await work();
    } finally {
      people.delete(key);
    }
  };
}

/**
 * Plätze mit kurzer Warteschlange: enter(person, res, group) liefert leave(). Höchstens running im ganzen Server, mine je Person und together je Gruppe
 * (Gäste eines Boards: Jeder Beitritt ist ein neues Konto). Ist die Hälfte belegt, gilt je Person nur noch few. Wer mehr will, wartet bis zu waitMs, ohne
 * andere aufzuhalten: Ein freier Platz geht an die Person mit den wenigsten. waiting und waitingTogether begrenzen die Wartenden je Person und je
 * Gruppe, queued alle Wartenden zusammen; waiting und queued dürfen Funktionen sein. Endet die Verbindung (res), ist auch das Warten vorbei; war sie es
 * schon vorher, gibt es keinen Platz.
 */
function turns({ running, mine = running, few = mine, together = running, waiting = 20, waitingTogether = Infinity, queued = Infinity, waitMs, message }) {
  const active = new Map(), groups = new Map(), queue = [];
  let all = 0;
  const add = (map, key, by) => {
    const n = (map.get(key) || 0) + by;
    if (n) map.set(key, n);
    else map.delete(key);
  };
  const count = (key, group, by) => {
    all += by;
    add(active, key, by);
    if (group) add(groups, group, by);
  };
  const has = (key) => active.get(key) || 0;
  const limit = (v) => (typeof v === 'function' ? v() : v);
  const free = (key, group) => all < running && has(key) < (all < running / 2 ? mine : few) && (!group || (groups.get(group) || 0) < together);
  // Wer als Nächstes darf: die wenigsten Plätze, bei Gleichstand die längste Wartezeit
  const following = () => {
    let best = null;
    for (const q of queue) if (free(q.key, q.group) && (!best || has(q.key) < has(best.key))) best = q;
    return best;
  };
  const start = (key, group) => {
    count(key, group, 1);
    let left = false;
    return () => {
      if (left) return;
      left = true;
      count(key, group, -1);
      for (let q = following(); q; q = following()) {
        queue.splice(queue.indexOf(q), 1);
        q.go();
      }
    };
  };
  return (person, res = null, group = null) => {
    const key = String(person);
    if (res?.destroyed) return Promise.reject(crowded(message)); // close kam schon: Den Platz gäbe niemand zurück
    if (free(key, group)) return Promise.resolve(start(key, group));
    if (queue.filter((q) => q.key === key).length >= limit(waiting) || (group && queue.filter((q) => q.group === group).length >= waitingTogether) || queue.length >= limit(queued)) return Promise.reject(crowded(message));
    return new Promise((resolve, reject) => {
      const done = () => {
        clearTimeout(timer);
        res?.off('close', quit);
      };
      const quit = () => {
        queue.splice(queue.indexOf(entry), 1);
        done();
        reject(crowded(message));
      };
      const entry = { key, group, go: () => {
        done();
        resolve(start(key, group));
      } };
      const timer = setTimeout(quit, waitMs);
      queue.push(entry);
      res?.on('close', quit);
    });
  };
}

module.exports = { gate, turns };
