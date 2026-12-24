'use strict';
// Kopien ganzer Boards, die viele zugleich auslösen können (Vorlagenlink im Workshop, ganzer Ordner): Es laufen nur wenige gleichzeitig,
// der Rest wartet hier und nicht mit einer belegten Datenbankverbindung. Je Person läuft oder wartet immer nur ein Vorgang.
const db = require('./db');
const { HttpError } = require('./http');

const MAX_RUNNING = 2, MAX_WAITING = 100;
const MAX_ELEMENTS = 50000, MAX_BYTES = 300 * 1024 * 1024; // stehen auch in den Meldungen dazu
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

// Was eine Kopie höchstens umfassen darf. Geprüft, bevor etwas geladen ist.
async function assertSize(ids, message, maxElements = MAX_ELEMENTS, maxBytes = MAX_BYTES) {
  const size = await db.one('SELECT count(*)::int AS n, COALESCE(sum(pg_column_size(data)), 0)::bigint AS bytes FROM elements WHERE board_id = ANY($1::text[])', [ids]);
  if (size.n > maxElements || Number(size.bytes) > maxBytes) throw new HttpError(409, message, 'copy_too_big');
}

module.exports = { run, assertSize };
