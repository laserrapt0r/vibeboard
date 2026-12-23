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
 * Plätze mit kurzer Warteschlange: enter(person, res) liefert leave(). Höchstens running im ganzen Server und mine je Person; wer mehr will, wartet
 * bis zu waitMs, ohne andere aufzuhalten. Endet die Verbindung (res), ist auch das Warten vorbei.
 */
function turns({ running, mine = running, waiting = 20, waitMs, message }) {
  const active = new Map(), queue = [];
  let all = 0;
  const count = (key, by) => {
    const n = (active.get(key) || 0) + by;
    all += by;
    if (n) active.set(key, n);
    else active.delete(key);
  };
  const free = (key) => all < running && (active.get(key) || 0) < mine;
  const start = (key) => {
    count(key, 1);
    let left = false;
    return () => {
      if (left) return;
      left = true;
      count(key, -1);
      for (let i = 0; i < queue.length && all < running;) {
        if (free(queue[i].key)) queue.splice(i, 1)[0].go();
        else i++;
      }
    };
  };
  return (person, res = null) => {
    const key = String(person);
    if (free(key)) return Promise.resolve(start(key));
    if (queue.filter((q) => q.key === key).length >= waiting) return Promise.reject(crowded(message));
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
      const entry = { key, go: () => {
        done();
        resolve(start(key));
      } };
      const timer = setTimeout(quit, waitMs);
      queue.push(entry);
      res?.on('close', quit);
    });
  };
}

module.exports = { gate, turns };
