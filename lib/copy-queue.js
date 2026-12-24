'use strict';
// Kopien ganzer Boards, die viele zugleich auslösen können (Vorlagenlink im Workshop, ganzer Ordner): Es laufen nur wenige gleichzeitig,
// der Rest wartet hier und nicht mit einer belegten Datenbankverbindung. Je Person läuft oder wartet immer nur ein Vorgang.
const db = require('./db');
const { HttpError } = require('./http');
const { turns } = require('./gate');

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

/* ---- Ein einzelnes Board: duplizieren, Version anlegen oder als Board öffnen ---- */

// Gewöhnliche Boards kommen sofort dran, auch wenn gerade Großes läuft. Was groß ist, belegt lange eine Verbindung zur Datenbank und wartet deshalb auf
// einen von zwei Plätzen, statt abgelehnt zu werden. Eine Obergrenze gibt es hier nicht, dafür zählt das Speicherkontingent.
const SMALL = { elements: 5000, bytes: 20 * 1024 * 1024 };
const message = 'Gerade wird sehr viel kopiert. Bitte versuche es in ein paar Minuten noch einmal.';
const lanes = {
  small: turns({ running: 4, mine: 2, waiting: 5, queued: 100, waitMs: 60000, message }),
  large: turns({ running: 2, mine: 1, waiting: 3, queued: 50, waitMs: 120000, message }),
};

/** Umfang mit Dateien und Kommentarbildern. versionId: statt des heutigen Inhalts der einer Version */
async function laneFor(boardId, { versionId = null, files = true } = {}) {
  const size = await db.one(`SELECT ${versionId ? '(SELECT element_count FROM board_versions WHERE id = $2 AND board_id = $1)' : '(SELECT count(*) FROM elements WHERE board_id = $1)'}::int AS n,
      ${versionId ? '(SELECT pg_column_size(data) FROM board_versions WHERE id = $2 AND board_id = $1)' : '(SELECT sum(pg_column_size(data)) FROM elements WHERE board_id = $1)'}::bigint AS bytes
      ${files ? `, (SELECT sum(size) FROM board_files WHERE board_id = $1)::bigint AS files, (SELECT sum(size) FROM comment_images WHERE board_id = $1)::bigint AS images` : ''}`, versionId ? [boardId, versionId] : [boardId]);
  const bytes = [size.bytes, size.files, size.images].reduce((n, x) => n + Number(x || 0), 0);
  return size.n > SMALL.elements || bytes > SMALL.bytes ? 'large' : 'small';
}

/** work läuft, sobald ein Platz frei ist. Rechte danach noch einmal prüfen. */
async function single(userId, res, boardId, work, what) {
  const leave = await lanes[await laneFor(boardId, what)](userId, res);
  try {
    return await work();
  } finally {
    leave();
  }
}

module.exports = { run, assertSize, single, laneFor };
