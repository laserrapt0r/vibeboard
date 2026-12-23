'use strict';
// Profilbild und Kurzbeschreibung eines Kontos. Beides ist freiwillig und nur für Personen zu sehen, die gemeinsam auf einem Board arbeiten.
const crypto = require('crypto');
const db = require('./db');
const uploads = require('./uploads');
const { imageType } = require('./virusscan');
const { imageSize } = require('./branding');
const { still } = require('./image-meta');

const MAX_BYTES = 100 * 1024; // Der Browser verkleinert vorher auf 192 × 192 Pixel
const MAX_SIDE = 512; // Ein winziges Bild kann entpackt den Speicher jedes Browsers füllen
const MAX_BIO = 160;

const fail = (message, status = 400) => Object.assign(new Error(message), { status });

const getAvatar = (userId) => db.one('SELECT rev, mime, data FROM user_avatars WHERE user_id = $1', [userId]);

const hasAvatar = async (userId) => (await db.one('SELECT rev FROM user_avatars WHERE user_id = $1', [userId]))?.rev || null;

const FORMATS = 'Als Profilbild gehen nur unbewegte Bilder in PNG und JPEG.';

// Nur PNG und JPEG: SVG kann Skripte enthalten, und animierte Bilder lenkten auf jedem Board ab. Aufnahmedaten (Ort, Gerät, Zeit) werden nicht
// gespeichert, auch wenn sie jemand an der Oberfläche vorbei mitschickt.
async function setAvatar(userId, buf, req) {
  if (!Buffer.isBuffer(buf) || !buf.length || buf.length > MAX_BYTES) throw fail(`Das Profilbild darf höchstens ${MAX_BYTES / 1024} KB groß sein.`, 413);
  const type = imageType(buf);
  const size = ['png', 'jpeg'].includes(type) ? imageSize(type, buf) : null;
  if (!size) throw fail(FORMATS);
  if (!size.every((n) => n >= 1 && n <= MAX_SIDE)) throw fail(`Das Profilbild darf höchstens ${MAX_SIDE} × ${MAX_SIDE} Pixel groß sein.`);
  const problem = await uploads.checkBuffer(buf, { req, userId, kind: 'Profilbild' });
  if (problem) throw fail(problem);
  const data = still(type, buf);
  if (!data) throw fail(FORMATS);
  const rev = crypto.createHash('sha256').update(data).digest('hex').slice(0, 16);
  await db.query(
    `INSERT INTO user_avatars (user_id, rev, mime, data) VALUES ($1, $2, $3, $4)
     ON CONFLICT (user_id) DO UPDATE SET rev = EXCLUDED.rev, mime = EXCLUDED.mime, data = EXCLUDED.data, updated_at = now()`, [userId, rev, `image/${type}`, data]);
  return rev;
}

const removeAvatar = async (userId) => (await db.query('DELETE FROM user_avatars WHERE user_id = $1', [userId])).rowCount > 0;

// Personen mit Bezug zum Board: wer dort erwähnt werden kann, und wer gerade da ist
async function peopleOf(boardId) {
  const boards = require('./boards');
  const ids = new Set((await require('./notify').boardPeople(boardId)).filter((p) => !p.guest).map((p) => p.id));
  for (const c of boards.rooms.get(boardId)?.values() || []) if (/^[1-9]\d{0,17}$/.test(c.uid)) ids.add(c.uid);
  return ids;
}

// Externe Teammitglieder sehen andere Externe nur, während beide auf dem Board sind oder wenn ihnen das Board gehört
async function hides(boardId, viewer, userId = null) {
  const hidden = await require('./externals').hiddenOn(boardId, viewer);
  for (const c of hidden.size ? require('./boards').rooms.get(boardId)?.values() || [] : []) hidden.delete(String(c.uid));
  return userId === null ? hidden : hidden.has(String(userId));
}

// Nur, wer etwas angegeben hat: [{ id, rev, bio }]
async function forBoard(boardId, viewer) {
  const hidden = await hides(boardId, viewer);
  const rows = (await db.query(
    `SELECT u.id, u.bio, a.rev FROM users u LEFT JOIN user_avatars a ON a.user_id = u.id
      WHERE u.id = ANY($1::bigint[]) AND u.role <> 'guest' AND u.status = 'active' AND (u.bio <> '' OR a.rev IS NOT NULL)`, [[...await peopleOf(boardId)].filter((id) => !hidden.has(id))])).rows;
  return rows.map((u) => ({ id: String(u.id), rev: u.rev || null, bio: u.bio }));
}

// Gehört diese eine Person zum Board? Wie peopleOf, aber ohne für jedes Bild die ganze Liste zu holen
async function belongs(boardId, userId) {
  const boards = require('./boards');
  if ([...(boards.rooms.get(boardId)?.values() || [])].some((c) => c.uid === userId)) return true;
  return (await require('./notify').boardPeople(boardId, userId)).some((p) => !p.guest && p.id === userId);
}

// Bild einer Person, die zu diesem Board gehört; null für alle anderen
async function avatarOn(boardId, userId, viewer) {
  if (!/^[1-9]\d{0,17}$/.test(String(userId)) || !(await belongs(boardId, String(userId))) || (await hides(boardId, viewer, userId))) return null;
  return db.one(`SELECT a.rev, a.mime, a.data FROM user_avatars a JOIN users u ON u.id = a.user_id WHERE a.user_id = $1 AND u.status = 'active'`, [userId]);
}

module.exports = { MAX_BYTES, MAX_BIO, getAvatar, hasAvatar, setAvatar, removeAvatar, forBoard, avatarOn };
