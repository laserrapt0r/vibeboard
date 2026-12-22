'use strict';
// Speicherkontingent je Konto: Dateianhänge, Bilder in Kommentaren und Aufzeichnungen, die eine Person hochgeladen hat, auf allen Boards
// zusammen, auch im Papierkorb. Kopien zählen für das Konto, dem die Kopie gehört.
const db = require('./db');
const settings = require('./settings');
const { HttpError } = require('./http');

const MB = 1024 * 1024;

async function limit() {
  return (await settings.get()).collab.storageMaxMb * MB; // 0 = unbegrenzt
}

async function used(userId, c = db) {
  const r = await c.query(
    `SELECT (SELECT COALESCE(sum(size), 0) FROM board_files WHERE created_by = $1)
          + (SELECT COALESCE(sum(size), 0) FROM comment_images WHERE created_by = $1)
          + (SELECT COALESCE(sum(COALESCE(octet_length(audio), 0) + pg_column_size(track)), 0) FROM board_recordings WHERE created_by = $1) AS bytes`, [userId]);
  return Number(r.rows[0].bytes);
}

/**
 * Speichern innerhalb des Kontingents. write(c) schreibt in der Transaktion c und liefert, ob etwas dazukam (false: nichts).
 * Gezählt wird danach, unter einer Sperre je Konto: So kommen auch gleichzeitige Uploads nicht darüber.
 */
async function within(c, userId, write) {
  const max = userId ? await limit() : 0;
  if (max) await c.query('SELECT pg_advisory_xact_lock(hashtextextended($1, 0))', [`storage:${userId}`]);
  const added = await write(c);
  if (max && added !== false && (await used(userId, c)) > max) {
    throw new HttpError(413, `Das Speicherkontingent von ${max / MB} MB je Konto ist ausgeschöpft. Platz schafft das endgültige Löschen von Boards, Dateien und Aufzeichnungen.`);
  }
  return added;
}

module.exports = { limit, used, within };
