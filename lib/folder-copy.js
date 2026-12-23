'use strict';
// Ordner samt Boards duplizieren. Je Board zählt das Kopierrecht, die Kopien gehören der kopierenden Person und liegen in einem neuen
// persönlichen Ordner. Scheitert etwas (Speicherkontingent, entzogenes Recht), verschwinden die schon angelegten Kopien wieder.
const crypto = require('crypto');
const db = require('./db');
const auth = require('./auth');
const boards = require('./boards');
const teams = require('./teams');
const queue = require('./copy-queue');
const log = require('./log').child('folders');
const { HttpError } = require('./http');

const MAX_BOARDS = 30; // steht auch in der Meldung dazu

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

/* Eine Kopie kann länger dauern, als ein Proxy auf eine Antwort wartet. Darum läuft sie als Vorgang im Hintergrund: start und wait antworten nach
   höchstens WAIT_MS, notfalls mit { running, job }, und der Browser fragt nach. Geht die Antwort unterwegs verloren, findet ein neuer Versuch
   denselben Vorgang vor, statt noch einmal zu kopieren. Je Person gibt es einen Vorgang, sein Ergebnis bleibt KEEP_MS abrufbar. */
const WAIT_MS = 20000, KEEP_MS = 10 * 60000;
const jobs = new Map(); // Kennung der Person → { id, folderId, skip, work, over, told }

async function outcome(job) {
  let timer;
  const late = new Promise((resolve) => (timer = setTimeout(resolve, WAIT_MS, null)));
  try {
    const r = await Promise.race([job.work, late]);
    if (!r) return { running: true, job: job.id };
    if (r.error) throw r.error;
    return { ...r.value, job: job.id };
  } finally {
    clearTimeout(timer);
  }
}

async function start(folderId, user, { skip } = {}, onDone = () => {}) {
  const key = String(user.id), old = jobs.get(key);
  const same = old && old.folderId === String(folderId) && old.skip === (skip === true);
  // Derselbe Wunsch noch einmal, während er läuft oder bevor sein Ergebnis ankam
  if (same && (!old.over || (!old.told && old.copied))) return outcome(old);
  if (old && !old.over) throw new HttpError(409, 'Für dich läuft gerade schon eine Kopie. Bitte warte, bis sie fertig ist.', 'copy_running');
  const job = { id: crypto.randomBytes(9).toString('base64url'), folderId: String(folderId), skip: skip === true, over: false, told: false, copied: false };
  jobs.set(key, job);
  job.work = copy(folderId, user, { skip }).then((value) => {
    job.copied = value.copied > 0;
    if (job.copied) onDone(value);
    return { value };
  }).catch((error) => ({ error })).finally(() => {
    job.over = true;
    setTimeout(() => jobs.get(key) === job && jobs.delete(key), KEEP_MS).unref();
  });
  return outcome(job);
}

async function wait(user, id) {
  const job = jobs.get(String(user.id));
  if (!job || job.id !== id) throw new HttpError(404, 'Diesen Kopiervorgang gibt es nicht mehr. Sieh nach, ob der Ordner schon kopiert ist.', 'copy_gone');
  return outcome(job);
}

// Die Antwort mit dem Ergebnis ist hinausgegangen: Ein weiterer Aufruf ist ein neuer Wunsch
function told(user, id) {
  const job = jobs.get(String(user.id));
  if (job?.id === id && job.over) job.told = true;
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
    await queue.assertSize(list.map((x) => x.id), 'Dieser Ordner ist zu groß, um ihn auf einmal zu kopieren (höchstens 50.000 Elemente und 300 MB). Dupliziere die Boards einzeln.');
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

module.exports = { start, wait, told, MAX_BOARDS };
