'use strict';
// Ordner samt Boards duplizieren. Je Board zählt das Kopierrecht, die Kopien gehören der kopierenden Person und liegen in einem neuen
// persönlichen Ordner. Scheitert etwas (Speicherkontingent, entzogenes Recht), verschwinden die schon angelegten Kopien wieder.
const db = require('./db');
const { byName } = require('./collate');
const auth = require('./auth');
const boards = require('./boards');
const teams = require('./teams');
const queue = require('./copy-queue');
const jobs = require('./copy-jobs');
const log = require('./log').child('folders');
const { HttpError } = require('./http');
const { tr } = require('./i18n');
const { fill } = require('./plain-text');

const MAX_BOARDS = 30; // steht auch in der Meldung dazu

const copyable = (board, role) => boards.mayCopy(board, role) && !boards.isQuiet(board);

// Boards des Ordners, die diese Person in der Übersicht darin sieht. Andere bleiben unerwähnt.
async function visible(folder, user) {
  const rows = (await db.query(`SELECT b.id FROM folder_boards fb JOIN boards b ON b.id = fb.board_id
    WHERE fb.folder_id = $1 AND b.deleted_at IS NULL AND b.archived_at IS NULL AND ($2::bigint IS NULL OR b.team_id = $2) ORDER BY ${byName('b.name')}, b.id LIMIT 500`, [folder.id, folder.team_id])).rows;
  const out = [];
  for (const { id } of rows) {
    const { board, role } = await boards.access(id, user);
    if (board && role) out.push({ id, board, role });
  }
  return out;
}

const start = (folderId, user, { skip } = {}, onDone) => jobs.start(user, `folder:${folderId}:${skip === true}`, () => copy(folderId, user, { skip }), onDone);

async function copy(folderId, user, { skip } = {}) {
  auth.rateLimit('folder-copy:' + user.id, 20, 60 * 60000);
  const folder = await teams.requireFolder(folderId, user);
  return queue.run(user.id, async () => {
    const all = await visible(folder, user);
    const list = all.filter((x) => copyable(x.board, x.role)), left = all.length - list.length;
    if (!list.length) throw new HttpError(409, all.length ? 'Keines der Boards in diesem Ordner darfst du kopieren.' : 'In diesem Ordner liegen keine Boards.');
    if (left && skip !== true) {
      return { copied: 0, refused: all.filter((x) => !list.includes(x)).map((x) => ({ id: x.id, name: boards.cache.get(x.id)?.name || x.board.name })) };
    }
    if (list.length > MAX_BOARDS) throw new HttpError(409, 'Auf einmal lassen sich höchstens 30 Boards kopieren.');
    await queue.assertSize(list.map((x) => x.id), 'Dieser Ordner ist zu groß, um ihn auf einmal zu kopieren (höchstens 50.000 Elemente und 300 MB). Dupliziere die Boards einzeln.');
    const made = [];
    try {
      for (const { id } of list) {
        const who = await db.one(`SELECT * FROM users WHERE id = $1 AND status = 'active'`, [user.id]);
        const { board, role } = await boards.access(id, who);
        if (!board || !role || !copyable(board, role)) throw new HttpError(409, 'Die Rechte an einem Board haben sich gerade geändert. Es wurde nichts kopiert.');
        const loaded = boards.cache.has(id);
        made.push(await boards.duplicate(id, who, { part: true })); // prüft in der Transaktion noch einmal
        if (!loaded) boards.release(id);
      }
      const next = await db.tx(async (c) => {
        // Gekürzt wird der Name, nicht der Zusatz: Sonst hießen beide Ordner gleich
        const as = tr('{0} (Kopie)'), name = fill(as, [...folder.name].slice(0, 80 - fill(as, '').length).join('').trimEnd());
        const f = (await c.query('INSERT INTO folders (name, user_id) VALUES ($1, $2) RETURNING id', [name, user.id])).rows[0].id;
        await c.query('INSERT INTO folder_boards (folder_id, board_id) SELECT $1, unnest($2::text[])', [f, made]);
        await c.query('DELETE FROM unfinished_copies WHERE board_id = ANY($1::text[])', [made]);
        return String(f);
      });
      return { copied: made.length, folderId: next, refused: [] };
    } catch (e) {
      if (made.length && (await drop(made, user.id))) throw new HttpError(500, 'Das Kopieren wurde abgebrochen. Einige Kopien sind noch da, du findest sie unter „Meine Boards“ oder im Papierkorb.');
      throw e;
    }
  });
}

// Kopien ohne ihren Ordner. touched: Die Zeile des Boards ist nicht mehr die, die mit der Vormerkung in einer Transaktion entstand (xmin). So zählt jede
// Änderung, auch eine an Schlagwörtern oder Freigaben, die updated_at nicht berührt. Ebenso Zeilen, die nur neben dem Board stehen (BESIDE). gone: Es liegt schon im Papierkorb.
const BESIDE = ['board_notes', 'slide_notes', 'board_members', 'board_files'].map((t) => `EXISTS (SELECT 1 FROM ${t} x WHERE x.board_id = u.board_id AND x.xmin::text <> u.xmin::text)`).join(' OR ');
const unfinished = async (ids = null) => (await db.query(`SELECT u.board_id AS id, b.owner_id AS owner, (b.xmin::text <> u.xmin::text OR ${BESIDE}) AS touched, b.deleted_at IS NOT NULL AS gone
  FROM unfinished_copies u JOIN boards b ON b.id = u.board_id WHERE $1::text[] IS NULL OR u.board_id = ANY($1::text[])`, [ids])).rows;
const settle = (ids) => db.query('DELETE FROM unfinished_copies WHERE board_id = ANY($1::text[])', [ids]);

// Gleich nach dem Scheitern. Woran schon jemand arbeitet oder was offen ist, bleibt ein gewöhnliches Board. Liefert, wie viele noch da sind.
async function drop(ids, userId) {
  let left = 0;
  try {
    const list = await unfinished(ids);
    for (const { id, owner, touched, gone } of list) {
      if (gone) continue;
      if (touched || boards.cache.has(id) || String(owner) !== String(userId)) left++;
      else {
        await boards.discard(id, userId).catch((err) => {
          left++;
          log.error('Kopie eines abgebrochenen Ordners ließ sich nicht entfernen', { boardId: id, err });
        });
      }
    }
    await settle(ids);
  } catch (err) {
    log.error('Abgebrochene Kopien ließen sich nicht aufräumen, der nächste Start holt es nach', { err });
    return ids.length;
  }
  return left;
}

/** Beim Start, vor den ersten Anfragen: Der Server endete, während ein Ordner dupliziert wurde, oder das Entfernen scheiterte. Dann hieß es womöglich, die
 *  Kopien seien noch da: Sie kommen nur in den Papierkorb, und woran inzwischen jemand gearbeitet hat, bleibt. */
async function tidy() {
  const list = await unfinished(), done = [];
  if (!list.length) return;
  let moved = 0;
  for (const { id, owner, touched, gone } of list) {
    try {
      if (!touched && !gone && (await boards.trash(id, owner))) moved++;
      done.push(id);
    } catch (err) {
      log.error('Kopie eines abgebrochenen Ordners ließ sich nicht in den Papierkorb legen', { boardId: id, err });
    }
  }
  await settle(done);
  log.info('Abgebrochene Kopien von Ordnern in den Papierkorb gelegt', { count: moved, kept: list.length - moved });
}

module.exports = { start, tidy, visible, copyable, MAX_BOARDS };
