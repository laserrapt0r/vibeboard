'use strict';
// Wiederholungen beim Anlegen über die öffentliche API (Kopfzeile „Idempotency-Key“). Geht eine Antwort unterwegs verloren, weiß das Programm nicht, ob
// etwas entstanden ist. Mit demselben Schlüssel noch einmal gesendet, entsteht nichts Zweites.
//
// Gemerkt wird je Token nur, unter welcher Kennung angelegt wird, nie der Inhalt oder die Antwort. Die Kennung steht vor dem Anlegen fest: Auch zwei
// gleichzeitige Versuche oder einer nach einem Abbruch treffen so dasselbe. Was die Wiederholung liefert, liest die Route mit den Rechten von jetzt.
const crypto = require('crypto');
const db = require('./db');
const { HttpError } = require('./http');

const HOURS = 24;
const MAX_PER_TOKEN = 10000;
const hash = (text) => crypto.createHash('sha256').update(text).digest('hex');

function keyOf(req) {
  const key = req.headers['idempotency-key'];
  if (key === undefined) return null;
  if (!/^[\x21-\x7e]{1,255}$/.test(key)) throw new HttpError(400, 'Die Kopfzeile Idempotency-Key ist ungültig (1 bis 255 sichtbare ASCII-Zeichen).', 'invalid_idempotency_key');
  return key;
}

/**
 * what: was angelegt wird und wo, content: geprüfter Körper der Anfrage, ref: Kennung für einen ersten Versuch.
 * Ohne Schlüssel null, sonst { ref, again, done, finish }. done: Ein früherer Versuch ist fertig geworden. finish nach dem Anlegen aufrufen.
 */
async function claim(req, tokenId, what, content, ref) {
  const key = keyOf(req);
  if (key === null) return null;
  const args = [tokenId, hash(key)], print = hash(`${what}\n${JSON.stringify(content)}`);
  // Abgelaufenes, das noch dasteht, zählt nicht mehr
  const fresh = await db.one(`INSERT INTO api_replays (token_id, key_hash, print, ref) VALUES ($1, $2, $3, $4)
    ON CONFLICT (token_id, key_hash) DO UPDATE SET print = EXCLUDED.print, ref = EXCLUDED.ref, done = false, created_at = now()
      WHERE api_replays.created_at < now() - make_interval(hours => $5) RETURNING ref`, [...args, print, ref, HOURS]);
  const row = fresh ? { ref, print, done: false } : await db.one('SELECT ref, print, done FROM api_replays WHERE token_id = $1 AND key_hash = $2', args);
  if (!row) throw new HttpError(409, 'Jemand hat gerade dasselbe geändert. Bitte versuche es noch einmal.');
  if (row.print !== print) throw new HttpError(422, 'Dieser Idempotency-Key gehört schon zu einer anderen Anfrage.', 'idempotency_key_reused');
  return { ref: row.ref, again: !fresh, done: row.done, finish: () => db.query('UPDATE api_replays SET done = true WHERE token_id = $1 AND key_hash = $2 AND ref = $3', [...args, row.ref]) };
}

async function cleanup() {
  await db.query('DELETE FROM api_replays WHERE created_at < now() - make_interval(hours => $1)', [HOURS]);
  await db.query(`DELETE FROM api_replays r USING (
      SELECT token_id, key_hash, row_number() OVER (PARTITION BY token_id ORDER BY created_at DESC, key_hash) AS n FROM api_replays) x
    WHERE x.n > $1 AND r.token_id = x.token_id AND r.key_hash = x.key_hash`, [MAX_PER_TOKEN]);
}

module.exports = { claim, cleanup };
