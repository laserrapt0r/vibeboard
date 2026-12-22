'use strict';
// Bilder in Kommentaren. Der Beitrag trägt nur Kennung und Maße, die Bilddaten liegen in einer eigenen Tabelle: Ein Thread geht bei jeder
// Antwort vollständig an alle Verbundenen. Der Bildtyp wird am Inhalt erkannt, jedes Bild läuft durch den Virenscanner.
const crypto = require('crypto');
const log = require('./log').child('comment-images');
const db = require('./db');
const settings = require('./settings');
const uploads = require('./uploads');
const { imageType } = require('./virusscan');

const MAX_BYTES = 5 * 1024 * 1024;
const MAX_PER_MESSAGE = 4;
const MAX_PER_BOARD = 500;
const MAX_BOARD_BYTES = 250 * 1024 * 1024;
const MAX_PER_GUEST = 50;
// SVG fehlt bewusst: Der Browser wandelt es vor dem Hochladen um
const MIME = { png: 'image/png', jpeg: 'image/jpeg', gif: 'image/gif', webp: 'image/webp' };

const fail = (message, status = 400) => Object.assign(new Error(message), { status });
const validImageId = (id) => typeof id === 'string' && /^[A-Za-z0-9_-]{8,32}$/.test(id);
const side = (v) => Math.max(1, Math.min(20000, Math.round(Number(v)) || 1));

async function assertAllowed(user) {
  if (user.role === 'guest' && !(await settings.get()).collab.guestCommentImages) throw fail('Gäste können in dieser Installation keine Bilder an Kommentare anhängen.', 403);
}

// size: Breite und Höhe laut Browser. Sie bestimmen nur den Platz in der Anzeige.
async function store(boardId, user, buf, size, req) {
  await assertAllowed(user);
  if (!buf.length) throw fail('Die Datei ist leer.');
  if (buf.length > MAX_BYTES) throw fail('Bilder in Kommentaren dürfen höchstens 5 MB groß sein.', 413);
  const mime = MIME[imageType(buf)];
  if (!mime) throw fail('Ungültiges Bildformat', 415);
  const used = await db.one('SELECT count(*)::int AS n, COALESCE(sum(size), 0)::bigint AS bytes, count(*) FILTER (WHERE created_by = $2)::int AS own FROM comment_images WHERE board_id = $1', [boardId, user.id]);
  if (used.n >= MAX_PER_BOARD || Number(used.bytes) + buf.length > MAX_BOARD_BYTES || (user.role === 'guest' && used.own >= MAX_PER_GUEST)) throw fail('Für die Kommentare dieses Boards sind keine weiteren Bilder möglich.');
  const reason = await uploads.checkBuffer(buf, { req, userId: user.id, kind: 'Kommentarbild' });
  if (reason) throw fail(reason, 422);
  const id = crypto.randomBytes(9).toString('base64url');
  const w = side(size.w), h = side(size.h);
  await db.query('INSERT INTO comment_images (board_id, id, mime, size, w, h, data, created_by) VALUES ($1, $2, $3, $4, $5, $6, $7, $8)', [boardId, id, mime, buf.length, w, h, buf, user.id]);
  log.info('Kommentarbild gespeichert', { boardId, imageId: id, mime, bytes: buf.length, userId: user.id });
  return { id, w, h };
}

// Bilder für einen neuen Beitrag: nur selbst hochgeladene von diesem Board, mit den Maßen aus der Datenbank
async function forMessage(boardId, user, wanted) {
  const ids = [...new Set((Array.isArray(wanted) ? wanted : []).slice(0, 20))];
  if (!ids.length) return [];
  if (ids.length > MAX_PER_MESSAGE) throw fail('Ein Beitrag kann höchstens 4 Bilder enthalten.');
  await assertAllowed(user);
  const rows = ids.every(validImageId) ? (await db.query('SELECT id, w, h FROM comment_images WHERE board_id = $1 AND created_by = $2 AND id = ANY($3::text[])', [boardId, user.id, ids])).rows : [];
  if (rows.length !== ids.length) throw fail('Ein angehängtes Bild gibt es nicht mehr. Bitte hänge es erneut an.');
  return ids.map((id) => rows.find((r) => r.id === id)).map(({ id, w, h }) => ({ id, w, h }));
}

// visible(id): Steht das Bild in einem Kommentar, den die Person sehen darf? Eigene Bilder sieht sie auch vor dem Absenden.
async function get(boardId, id, user, visible) {
  if (!validImageId(id)) return null;
  const seen = visible(id);
  return db.one('SELECT mime, data FROM comment_images WHERE board_id = $1 AND id = $2 AND ($3 OR created_by = $4)', [boardId, id, seen, user.id]);
}

// Kopie eines Boards: nur Bilder, auf die ein Kommentar der Kopie verweist
async function copyReferenced(srcId, dstId, c = db) {
  await c.query(`INSERT INTO comment_images (board_id, id, mime, size, w, h, data, created_by, created_at)
                 SELECT $2, id, mime, size, w, h, data, created_by, created_at FROM comment_images WHERE board_id = $1
                   AND id IN (SELECT i->>'id' FROM elements e, jsonb_path_query(e.data, '$.thread[*].images[*]') i WHERE e.board_id = $2 AND e.data->>'type' = 'comment')
                 ON CONFLICT DO NOTHING`, [srcId, dstId]);
}

// Bilder, auf die nach sieben Tagen weder ein Kommentar noch eine Version verweist (so lange bleibt Rückgängig möglich).
// Zwei Schritte: Versionen sind groß und werden nur für die wenigen Bilder ohne Kommentar durchsucht.
async function cleanup() {
  const loose = (await db.query(
    `SELECT f.board_id, f.id FROM comment_images f WHERE f.created_at < now() - interval '7 days'
        AND NOT EXISTS (SELECT 1 FROM elements e WHERE e.board_id = f.board_id AND e.data->>'type' = 'comment'
                          AND e.data @> jsonb_build_object('thread', jsonb_build_array(jsonb_build_object('images', jsonb_build_array(jsonb_build_object('id', f.id))))))
      LIMIT 1000`)).rows;
  let count = 0;
  for (const x of loose) {
    const r = await db.query(
      `DELETE FROM comment_images WHERE board_id = $1 AND id = $2
          AND NOT EXISTS (SELECT 1 FROM board_versions v WHERE v.board_id = $1 AND v.data @> $3::jsonb)`,
      [x.board_id, x.id, JSON.stringify([{ thread: [{ images: [{ id: x.id }] }] }])]);
    count += r.rowCount;
  }
  if (count) log.info('Nicht mehr verwendete Kommentarbilder entfernt', { count });
}

module.exports = { store, forMessage, get, copyReferenced, cleanup, MAX_BYTES };
