'use strict';
// Bilder in Kommentaren. Der Beitrag trägt nur Kennung und Maße, die Bilddaten liegen in einer eigenen Tabelle: Ein Thread geht bei jeder
// Antwort vollständig an alle Verbundenen. Der Bildtyp wird am Inhalt erkannt, jedes Bild läuft durch den Virenscanner.
const crypto = require('crypto');
const log = require('./log').child('comment-images');
const db = require('./db');
const settings = require('./settings');
const uploads = require('./uploads');
const storage = require('./storage');
const { imageType } = require('./virusscan');

const MAX_BYTES = 5 * 1024 * 1024;
const MAX_PER_MESSAGE = 4;
const MAX_PER_BOARD = 500;
const MAX_BOARD_BYTES = 250 * 1024 * 1024;
const MAX_PER_GUEST = 50;
const MAX_UNSENT = 20; // je Person: Sonst ließe sich das Kontingent des Boards mit nie gesendeten Bildern füllen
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
  const used = await db.one('SELECT count(*)::int AS n, COALESCE(sum(size), 0)::bigint AS bytes, count(*) FILTER (WHERE created_by = $2)::int AS own, count(*) FILTER (WHERE created_by = $2 AND NOT sent)::int AS unsent FROM comment_images WHERE board_id = $1', [boardId, user.id]);
  if (used.n >= MAX_PER_BOARD || used.unsent >= MAX_UNSENT || Number(used.bytes) + buf.length > MAX_BOARD_BYTES || (user.role === 'guest' && used.own >= MAX_PER_GUEST)) throw fail('Für die Kommentare dieses Boards sind keine weiteren Bilder möglich.');
  const reason = await uploads.checkBuffer(buf, { req, userId: user.id, kind: 'Kommentarbild' });
  if (reason) throw fail(reason, 422);
  const id = crypto.randomBytes(9).toString('base64url');
  const w = side(size.w), h = side(size.h);
  await storage.run(await storage.payer(boardId, user), async (c, room) => {
    await room(buf.length);
    await c.query('INSERT INTO comment_images (board_id, id, mime, size, w, h, data, created_by) VALUES ($1, $2, $3, $4, $5, $6, $7, $8)', [boardId, id, mime, buf.length, w, h, buf, user.id]);
  });
  log.info('Kommentarbild gespeichert', { boardId, imageId: id, mime, bytes: buf.length, userId: user.id });
  return { id, w, h };
}

// Bilder für einen neuen Beitrag: nur selbst hochgeladene von diesem Board, mit den Maßen aus der Datenbank
async function forMessage(boardId, user, wanted) {
  const ids = [...new Set((Array.isArray(wanted) ? wanted : []).slice(0, 20))];
  if (!ids.length) return [];
  if (ids.length > MAX_PER_MESSAGE) throw fail('Ein Beitrag kann höchstens 4 Bilder enthalten.');
  await assertAllowed(user);
  const rows = ids.every(validImageId) ? (await db.query('UPDATE comment_images SET sent = true, loose_since = NULL WHERE board_id = $1 AND created_by = $2 AND id = ANY($3::text[]) RETURNING id, w, h', [boardId, user.id, ids])).rows : [];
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
const REFERENCED = `board_id = $1 AND id IN (SELECT i->>'id' FROM elements e, jsonb_path_query(e.data, '$.thread[*].images[*]') i WHERE e.board_id = $2 AND e.data->>'type' = 'comment')`;

const referencedSize = async (srcId, dstId, c) => Number((await c.query(`SELECT COALESCE(sum(size), 0) AS n FROM comment_images WHERE ${REFERENCED}`, [srcId, dstId])).rows[0].n);

// ownerId: siehe files.js
async function copyReferenced(srcId, dstId, ownerId, c) {
  await c.query(`INSERT INTO comment_images (board_id, id, mime, size, w, h, data, created_by, created_at, sent)
                 SELECT $2, id, mime, size, w, h, data, $3, created_at, true FROM comment_images WHERE ${REFERENCED}
                 ON CONFLICT DO NOTHING`, [srcId, dstId, ownerId]);
}

// Eigenes, noch nicht gesendetes Bild verwerfen
async function discard(boardId, id, user) {
  const r = validImageId(id) ? await db.query('DELETE FROM comment_images WHERE board_id = $1 AND id = $2 AND created_by = $3 AND NOT sent', [boardId, id, user.id]) : null;
  if (!r || !r.rowCount) throw fail('Bild nicht gefunden.', 404);
}

// Nie gesendete Bilder verschwinden nach einem Tag. Gesendete, wenn seit sieben Tagen kein Kommentar darauf verweist, auch kein aufbewahrter gelöschter (so lange bleibt
// Rückgängig möglich) und auch keine Version. loose_since merkt sich, seit wann der Verweis fehlt.
async function cleanup() {
  let count = (await db.query(`DELETE FROM comment_images WHERE NOT sent AND created_at < now() - interval '1 day'`)).rowCount;
  await db.query(
    `WITH used AS (
       SELECT DISTINCT e.board_id, i->>'id' AS id FROM elements e, jsonb_path_query(e.data, '$.thread[*].images[*]') i
        WHERE e.data->>'type' = 'comment' AND e.board_id IN (SELECT board_id FROM comment_images WHERE sent)
       UNION
       SELECT d.board_id, i->>'id' FROM deleted_elements d, jsonb_path_query(d.data, '$.thread[*].images[*]') i WHERE d.type = 'comment'
     ), state AS (
       SELECT f.board_id, f.id, u.id IS NULL AS loose FROM comment_images f LEFT JOIN used u ON u.board_id = f.board_id AND u.id = f.id WHERE f.sent
     )
     UPDATE comment_images f SET loose_since = CASE WHEN s.loose THEN now() END FROM state s
      WHERE s.board_id = f.board_id AND s.id = f.id AND s.loose <> (f.loose_since IS NOT NULL)`);
  const due = (await db.query(`SELECT board_id, array_agg(id) AS ids FROM comment_images WHERE sent AND loose_since < now() - interval '7 days' GROUP BY board_id`)).rows;
  for (const x of due) {
    // Versionen sind groß: je Board einmal lesen, und was sie noch halten, erst in sieben Tagen wieder prüfen
    const held = (await db.query(`SELECT DISTINCT i->>'id' AS id FROM board_versions v, jsonb_path_query(v.data, '$[*].thread[*].images[*]') i WHERE v.board_id = $1`, [x.board_id])).rows.map((r) => r.id);
    await db.query('UPDATE comment_images SET loose_since = now() WHERE board_id = $1 AND id = ANY($2::text[]) AND id = ANY($3::text[]) AND loose_since IS NOT NULL', [x.board_id, x.ids, held]);
    count += (await db.query(`DELETE FROM comment_images WHERE board_id = $1 AND id = ANY($2::text[]) AND loose_since < now() - interval '7 days'`, [x.board_id, x.ids])).rowCount;
  }
  if (count) log.info('Nicht mehr verwendete Kommentarbilder entfernt', { count });
}

module.exports = { store, forMessage, get, discard, copyReferenced, referencedSize, cleanup, MAX_BYTES };
