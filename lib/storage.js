'use strict';
// Speicherkontingent je Konto: Dateianhänge, Bilder und Sprachnachrichten in Kommentaren und Aufzeichnungen (mit Ton und Kamerabild) auf allen Boards zusammen, auch im Papierkorb,
// dazu selbst gespeicherte Bereichsvorlagen, auch die für ein Team.
// Es zählt, wer hochgeladen hat. Kopien zählen für das Konto, dem die Kopie gehört. Uploads von Gästen und gelöschten Konten zählen für den
// Besitzer des Boards: Sonst ließe sich die Grenze mit einem Gastlink auf das eigene Board umgehen.
const db = require('./db');
const settings = require('./settings');
const { HttpError } = require('./http');

const MB = 1024 * 1024;

async function limit() {
  return (await settings.get()).collab.storageMaxMb * MB; // 0 = unbegrenzt
}

async function used(userId, c = db) {
  const mine = `(created_by = $1 OR (board_id IN (SELECT id FROM boards WHERE owner_id = $1)
                 AND (created_by IS NULL OR created_by IN (SELECT id FROM users WHERE role = 'guest'))))`;
  const r = await c.query(
    `SELECT (SELECT COALESCE(sum(size), 0) FROM board_files WHERE ${mine})
          + (SELECT COALESCE(sum(size), 0) FROM comment_images WHERE ${mine})
          + (SELECT COALESCE(sum(COALESCE(octet_length(audio), 0) + pg_column_size(track)), 0) FROM board_recordings WHERE ${mine})
          + (SELECT COALESCE(sum(size), 0) FROM area_templates WHERE created_by = $1) AS bytes`, [userId]);
  return Number(r.rows[0].bytes);
}

// Konto, auf das ein Upload zählt
async function payer(boardId, user) {
  return user.role === 'guest' ? (await db.one('SELECT owner_id FROM boards WHERE id = $1', [boardId]))?.owner_id : user.id;
}

// Je Konto läuft immer nur ein Vorgang. Gewartet wird hier und nicht in der Datenbank: Sonst belegten viele gleichzeitige Uploads eines
// Kontos alle Verbindungen, und der Server stünde für alle.
const queues = new Map(); // Konto → letzter Vorgang

function enqueue(key, fn) {
  const run = (queues.get(key) || Promise.resolve()).then(fn);
  const done = run.catch(() => {}).then(() => {
    if (queues.get(key) === done) queues.delete(key);
  });
  queues.set(key, done);
  return run;
}

/**
 * Transaktion, in der ein Konto Speicher belegt: work(c, room). Vor dem Schreiben ruft work room(bytes) auf; reicht der Platz nicht,
 * endet alles mit 413. Die Sperre in der Datenbank gilt auch gegenüber einem zweiten Server.
 */
async function run(userId, work) {
  const max = userId ? await limit() : 0;
  if (!max) return db.tx((c) => work(c, async () => {}));
  return enqueue(String(userId), () => db.tx(async (c) => {
    await c.query('SELECT pg_advisory_xact_lock(hashtextextended($1, 0))', [`storage:${userId}`]);
    return work(c, async (bytes) => {
      if (bytes > 0 && (await used(userId, c)) + bytes > max) throw new HttpError(413, `Das Speicherkontingent von ${max / MB} MB je Konto ist ausgeschöpft.`);
    });
  }));
}

module.exports = { limit, used, payer, run };
