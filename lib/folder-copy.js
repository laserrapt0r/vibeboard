'use strict';
// Ordner samt Boards duplizieren. Je Board zählt das Kopierrecht, die Kopien gehören der kopierenden Person und liegen in einem neuen
// persönlichen Ordner. Scheitert etwas (Speicherkontingent, entzogenes Recht), verschwinden die schon angelegten Kopien wieder.
const db = require('./db');
const auth = require('./auth');
const boards = require('./boards');
const teams = require('./teams');
const queue = require('./copy-queue');
const log = require('./log').child('folders');
const { HttpError } = require('./http');

const MAX_BOARDS = 30, MAX_ELEMENTS = 50000, MAX_BYTES = 300 * 1024 * 1024; // stehen auch in den Meldungen dazu

const copyable = (board, role) => boards.mayCopy(board, role) && !boards.isQuiet(board);

// Boards des Ordners, die diese Person in der Übersicht darin sieht. Andere bleiben unerwähnt.
async function visible(folder, user) {
  const rows = (await db.query(`SELECT b.id FROM folder_boards fb JOIN boards b ON b.id = fb.board_id
    WHERE fb.folder_id = $1 AND b.deleted_at IS NULL AND b.archived_at IS NULL AND ($2::bigint IS NULL OR b.team_id = $2) ORDER BY lower(b.name), b.id LIMIT 500`, [folder.id, folder.team_id])).rows;
  const out = [];
  for (const { id } of rows) {
    const { board, role } = await boards.access(id, user);
    if (board && role) out.push({ id, board, role });
  }
  return out;
}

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
    const size = await db.one('SELECT count(*)::int AS n, COALESCE(sum(pg_column_size(data)), 0)::bigint AS bytes FROM elements WHERE board_id = ANY($1::text[])', [list.map((x) => x.id)]);
    if (size.n > MAX_ELEMENTS || Number(size.bytes) > MAX_BYTES) throw new HttpError(409, 'Dieser Ordner ist zu groß, um ihn auf einmal zu kopieren (höchstens 50.000 Elemente und 300 MB). Dupliziere die Boards einzeln.');
    const made = [];
    try {
      for (const { id } of list) {
        const who = await db.one(`SELECT * FROM users WHERE id = $1 AND status = 'active'`, [user.id]);
        const { board, role } = await boards.access(id, who);
        if (!board || !role || !copyable(board, role)) throw new HttpError(409, 'Die Rechte an einem Board haben sich gerade geändert. Es wurde nichts kopiert.');
        const loaded = boards.cache.has(id), live = await boards.load(id);
        const hidden = live && !boards.isFacilitator(live, who.id, role) ? boards.concealedOf(live) : null;
        made.push(await boards.duplicate(id, who.id, hidden, { user: who, role }));
        if (!loaded) boards.release(id);
      }
      const next = await db.tx(async (c) => {
        const name = [...`${folder.name} (Kopie)`].slice(0, 80).join('');
        const f = (await c.query('INSERT INTO folders (name, user_id) VALUES ($1, $2) RETURNING id', [name, user.id])).rows[0].id;
        await c.query('INSERT INTO folder_boards (folder_id, board_id) SELECT $1, unnest($2::text[])', [f, made]);
        return String(f);
      });
      return { copied: made.length, folderId: next, refused: [] };
    } catch (e) {
      let stuck = 0;
      for (const id of made) {
        await boards.remove(id).catch((err) => {
          stuck++;
          log.error('Kopie eines abgebrochenen Ordners ließ sich nicht entfernen', { boardId: id, err });
        });
      }
      if (stuck) throw new HttpError(500, 'Das Kopieren wurde abgebrochen. Einige Kopien ließen sich nicht entfernen, du findest sie unter „Meine Boards“.');
      throw e;
    }
  });
}

module.exports = { copy, MAX_BOARDS };
