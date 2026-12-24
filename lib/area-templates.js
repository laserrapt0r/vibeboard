'use strict';
// Vorlagen für ganze Bereiche: die Boards eines Ordners als eine Vorlage, persönlich oder für ein Team. Gespeichert wird je Board, was auch ein
// Vorlagenlink weitergäbe (content in template-links.js): nichts Privates oder Verborgenes, keine Kommentare, keine Angaben zu Personen, keine
// Dateien. Verweise zwischen den Boards stehen als Platzhalter darin (board-links.js) und zeigen nach dem Anlegen auf die neuen Boards.
const db = require('./db');
const auth = require('./auth');
const adminRights = require('./admin-rights');
const boards = require('./boards');
const teams = require('./teams');
const queue = require('./copy-queue');
const jobs = require('./copy-jobs');
const storage = require('./storage');
const folderCopy = require('./folder-copy');
const boardConfig = require('./board-config');
const boardInfo = require('./board-info');
const { toHolders, fromHolders } = require('./board-links');
const { plainText } = require('./plain-text');
const { HttpError } = require('./http');

const MAX_BOARDS = folderCopy.MAX_BOARDS;
const MAX_ELEMENTS = 20000, MAX_BYTES = 15 * 1024 * 1024, MAX_PER_OWNER = 30; // stehen auch in den Meldungen dazu
const MAX_FILLED = 3 * MAX_BYTES; // nach dem Einsetzen der Adressen
const TOO_BIG = 'Dieser Bereich ist zu groß für eine Vorlage (höchstens 20.000 Elemente und 15 MB).';

const gone = () => new HttpError(404, 'Vorlage nicht gefunden.');
const COLUMNS = `t.id, t.name, t.description, t.icon, t.owner_id, t.team_id, t.created_by, t.created_at, tm.name AS team_name, COALESCE(u.display_name, u.username) AS by_name, m.role AS my_team_role`;
const FROM = `FROM area_templates t LEFT JOIN teams tm ON tm.id = t.team_id LEFT JOIN users u ON u.id = t.created_by
  LEFT JOIN team_members m ON m.team_id = t.team_id AND m.user_id = $1 WHERE (t.owner_id = $1 OR m.user_id IS NOT NULL)`;

// Wie bei Vorlagen einzelner Boards: wer sie angelegt hat, im Team auch die Verwaltung; externe Mitglieder nie
const mine = (r, user) => (r.team_id ? r.my_team_role === 'admin' || (r.my_team_role === 'member' && String(r.created_by) === String(user.id)) : String(r.owner_id) === String(user.id));

async function list(user) {
  const rows = (await db.query(`SELECT ${COLUMNS}, t.board_names ${FROM} ORDER BY t.created_at DESC LIMIT 200`, [user.id])).rows;
  return rows.map((r) => ({
    id: String(r.id), name: r.name, description: r.description, icon: r.icon, scope: r.team_id ? 'team' : 'personal', teamName: r.team_name || null,
    by: r.by_name || '', createdAt: new Date(r.created_at).getTime(), boards: r.board_names, canDelete: mine(r, user),
  }));
}

async function find(user, id, data = false) {
  const r = /^\d{1,18}$/.test(String(id)) && await db.one(`SELECT ${COLUMNS}${data ? ', t.boards' : ''} ${FROM} AND t.id = $2`, [user.id, id]);
  if (!r) throw gone();
  return r;
}

async function assertRoom(c, ownerId, teamId, more = 1) {
  const n = Number((await c.query(`SELECT count(*) AS n FROM area_templates WHERE ${teamId ? 'team_id' : 'owner_id'} = $1`, [teamId || ownerId])).rows[0].n);
  if (n + more > MAX_PER_OWNER) throw new HttpError(409, 'Es sind höchstens 30 Bereichsvorlagen möglich. Bitte lösche ältere.');
}

/** Ein Board der Vorlage als fertiger Text: { name, description, icon, config, classId, aiOff } und die Elemente, schon als JSON */
const part = (about, elements) => ({ name: about.name, json: `${JSON.stringify(about).slice(0, -1)},"elements":${elements}}` });

// room: aus storage.run, die Vorlage zählt zum Kontingent der Person. Namen, Zahl und Größe stehen in eigenen Spalten: Die Liste entpackt keine Inhalte.
async function insert(c, room, { name, description, icon, ownerId, teamId = null, createdBy, boards: list }) {
  const json = `[${list.map((p) => p.json).join(',')}]`, size = Buffer.byteLength(json);
  await room(size);
  return String((await c.query('INSERT INTO area_templates (name, description, icon, owner_id, team_id, boards, board_names, board_count, size, created_by) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10) RETURNING id',
    [name, description, icon, teamId ? null : ownerId, teamId, json, list.map((p) => p.name), list.length, size, createdBy])).rows[0].id);
}

// Lange Listen in Stücken: Nach je 10 ms kommen andere Anfragen an die Reihe
async function inSteps(list, work) {
  const out = [];
  let since = performance.now();
  for (const x of list) {
    out.push(work(x));
    if (performance.now() - since < 10) continue;
    await new Promise(setImmediate);
    since = performance.now();
  }
  return out;
}

/* ---------------- Speichern ---------------- */

// Die Person nach dem Warten, mit der Rolle, die jetzt gilt
const fresh = async (id) => adminRights.effective(await db.one(`SELECT * FROM users WHERE id = $1 AND status = 'active'`, [id]));
const changed = () => new HttpError(409, 'Die Rechte an einem Board haben sich gerade geändert. Es wurde nichts gespeichert.');

function save(user, body, onDone) {
  const name = plainText(body.name, 80), description = plainText(body.description, 200), icon = plainText(body.icon, 2) || '🗂️';
  if (!name) throw new HttpError(400, 'Bitte gib der Vorlage einen Namen.');
  const folderId = String(body.folderId ?? ''), teamId = body.teamId ? String(body.teamId) : null, skip = body.skip === true;
  if (teamId && !/^\d{1,18}$/.test(teamId)) throw new HttpError(404, 'Team nicht gefunden.');
  const wish = `area-save:${JSON.stringify([folderId, teamId, skip, name, description, icon])}`;
  return jobs.start(user, wish, () => collect(user, { name, description, icon, folderId, teamId, skip }), onDone);
}

async function collect(user, { name, description, icon, folderId, teamId, skip }) {
  auth.rateLimit('area-template:' + user.id, 20, 60 * 60000);
  const folder = await teams.requireFolder(folderId, user);
  if (teamId) await teams.requireMember(teamId, user, 'inside');
  await assertRoom(db, user.id, teamId);
  return queue.run(user.id, async () => {
    const all = await folderCopy.visible(folder, user);
    const usable = all.filter((x) => folderCopy.copyable(x.board, x.role));
    if (!usable.length) throw new HttpError(409, all.length ? 'Keines der Boards in diesem Ordner darfst du kopieren.' : 'In diesem Ordner liegen keine Boards.');
    if (usable.length < all.length && !skip) {
      return { copied: 0, refused: all.filter((x) => !usable.includes(x)).map((x) => ({ id: x.id, name: boards.cache.get(x.id)?.name || x.board.name })) };
    }
    if (usable.length > MAX_BOARDS) throw new HttpError(409, 'Eine Bereichsvorlage umfasst höchstens 30 Boards.');
    await queue.assertSize(usable.map((x) => x.id), TOO_BIG, MAX_ELEMENTS, 2 * MAX_BYTES); // gepackt und samt Kommentaren; genau zählt unten
    const ids = new Map(usable.map((x, i) => [x.id, i]));
    const parts = [];
    let elements = 0, bytes = 0;
    for (const { id } of usable) {
      const who = await fresh(user.id);
      const { board, role } = await boards.access(id, who);
      if (!board || !role || !folderCopy.copyable(board, role)) throw changed();
      const row = await db.one('SELECT description, icon, class_id, ai_off FROM boards WHERE id = $1', [id]);
      const loaded = boards.cache.has(id), b = await boards.load(id);
      if (!b || !row) throw changed();
      // Inhalt und Zustand in einem Zug, ohne dazwischen zu warten: als Text, den danach keine Änderung am Board mehr erreicht. Die Größe zählt dabei
      // gleich mit, denn gepackt ist ein Board oft viel kleiner. Umgeschrieben werden die Verweise erst danach, in Stücken.
      let shot;
      try {
        shot = snapshot(b, MAX_ELEMENTS - elements, MAX_BYTES - bytes);
      } finally {
        if (!loaded) boards.release(id);
      }
      const about = { name: shot.name, ...boardInfo.forCopy(row), config: shot.config, classId: row.class_id ? String(row.class_id) : null, ...(row.ai_off ? { aiOff: true } : {}) };
      const list = await inSteps(shot.elements, (s) => (s.includes('/board/') ? JSON.stringify(toHolders(JSON.parse(s), ids)) : s));
      const made = part(about, `[${list.join(',')}]`);
      elements += list.length;
      bytes += Buffer.byteLength(made.json);
      if (bytes > MAX_BYTES) throw new HttpError(409, TOO_BIG, 'copy_too_big');
      parts.push(made);
    }
    // Das Lesen dauert: Rechte an Boards und Team noch einmal, bevor etwas entsteht
    const who = await fresh(user.id);
    if (!who) throw changed();
    for (const { id } of usable) {
      const { board, role } = await boards.access(id, who);
      if (!board || !role || !folderCopy.copyable(board, role)) throw changed();
    }
    if (teamId) await teams.requireMember(teamId, who, 'inside');
    const made = await storage.run(user.id, async (c, room) => {
      await c.query('SELECT pg_advisory_xact_lock(hashtextextended($1, 0))', [`area-templates:${teamId ? 't' + teamId : user.id}`]);
      await assertRoom(c, user.id, teamId);
      return insert(c, room, { name, description, icon, ownerId: user.id, teamId, createdBy: user.id, boards: parts });
    });
    return { copied: parts.length, id: made, refused: [] };
  });
}

// Wie bei einem Vorlagenlink, dazu ohne Dateien: Die gehören zu ihrem Board, auch in Vorlagen einzelner Boards
function content(b) {
  const list = require('./template-links').content(b).filter((el) => el.type !== 'file');
  const ids = new Set(list.map((el) => el.id));
  return list.filter((el) => el.type !== 'connector' || [el.from, el.to].every((e) => !e?.id || ids.has(e.id)));
}

function snapshot(b, maxElements, maxBytes) {
  const list = content(b), out = [];
  let bytes = 0;
  if (list.length > maxElements) throw new HttpError(409, TOO_BIG, 'copy_too_big');
  for (const el of list) {
    const s = JSON.stringify(el);
    if ((bytes += s.length) > maxBytes) throw new HttpError(409, TOO_BIG, 'copy_too_big');
    out.push(s);
  }
  return { name: b.name, config: boardConfig.forCopy({ ...b.session, commentLabels: null }), elements: out };
}

/* ---------------- Verwenden ---------------- */

const use = (user, id, origin, onDone) => jobs.start(user, `area-use:${id}`, () => build(user, id, origin), onDone);

async function build(user, id, origin) {
  auth.rateLimit('area-use:' + user.id, 20, 60 * 60000);
  if (origin.length > 300) throw new HttpError(400, 'Ungültige Adresse'); // steht in jedem Verweis
  await find(user, id);
  return queue.run(user.id, async () => {
    const who = await fresh(user.id);
    if (!who) throw gone();
    const t = await find(who, id, true); // Nach dem Warten: Vorlage und Mitgliedschaft gibt es noch
    const next = t.boards.map(() => boards.newId());
    const filled = [];
    // Jeder Verweis wächst dabei um die Adresse dieser Installation: Was klein gespeichert ist, kann so ein Vielfaches groß werden
    let bytes = 0;
    for (const b of t.boards) {
      filled.push(await inSteps(b.elements, (el) => {
        const out = fromHolders(el, origin, next);
        if ((bytes += JSON.stringify(out).length) > MAX_FILLED) throw new HttpError(409, 'Die Boards dieser Vorlage würden zu groß. Verwende sie über eine kürzere Adresse oder teile sie auf.', 'copy_too_big');
        return out;
      }));
    }
    const folderId = await db.tx(async (c) => {
      for (const [i, b] of t.boards.entries()) {
        await boards.insert(c, { id: next[i], name: b.name, ownerId: user.id, elements: filled[i], config: boardConfig.forCopy(b.config), about: boardInfo.forCopy(b), classId: b.classId, aiOff: b.aiOff === true, grown: true });
      }
      const f = (await c.query('INSERT INTO folders (name, user_id) VALUES ($1, $2) RETURNING id', [t.name, user.id])).rows[0].id;
      await c.query('INSERT INTO folder_boards (folder_id, board_id) SELECT $1, unnest($2::text[])', [f, next]);
      return String(f);
    });
    return { copied: next.length, folderId, refused: [] };
  });
}

async function remove(user, id) {
  const r = await find(user, id);
  if (!mine(r, user)) throw new HttpError(403, 'Diese Vorlage kannst du nicht löschen.');
  await db.query('DELETE FROM area_templates WHERE id = $1', [id]);
}

module.exports = { build, MAX_FILLED, list, find, mine, save, use, remove, insert, part, assertRoom, snapshot, inSteps, MAX_BOARDS, MAX_ELEMENTS, MAX_BYTES };
