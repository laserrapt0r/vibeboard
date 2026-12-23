'use strict';
// Kopien ganzer Boards, die viele zugleich auslösen können (Vorlagenlink im Workshop, ganzer Ordner): Es laufen nur wenige gleichzeitig,
// der Rest wartet hier und nicht mit einer belegten Datenbankverbindung. Je Person läuft oder wartet immer nur ein Vorgang.
const { HttpError } = require('./http');

const MAX_RUNNING = 2, MAX_WAITING = 100;
const people = new Set(), waiting = [];
let running = 0;

async function run(userId, work) {
  const key = String(userId);
  if (people.has(key)) throw new HttpError(409, 'Für dich läuft gerade schon eine Kopie. Bitte warte, bis sie fertig ist.', 'copy_running');
  if (running >= MAX_RUNNING && waiting.length >= MAX_WAITING) throw new HttpError(503, 'Gerade wird sehr viel kopiert. Bitte versuche es in ein paar Minuten noch einmal.', 'copy_busy');
  people.add(key);
  try {
    if (running >= MAX_RUNNING) await new Promise((resolve) => waiting.push(resolve)); // Der Platz geht direkt über, running bleibt gleich
    else running++;
    try {
      return await work();
    } finally {
      const next = waiting.shift();
      if (next) next();
      else running--;
    }
  } finally {
    people.delete(key);
  }
}

module.exports = { run };
