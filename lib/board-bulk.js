'use strict';
// Mehrere Boards auf einmal ordnen. Es gelten je Board dieselben Rechte wie einzeln. Zuerst wird alles geprüft: Fehlt bei einem Board das Recht,
// ändert sich nichts, und die Antwort nennt die Boards. Erst auf ausdrücklichen Wunsch (partial) geschieht der Rest. Vor jeder einzelnen
// Änderung zählen Konto und Rechte noch einmal frisch aus der Datenbank.
const db = require('./db');
const boards = require('./boards');
const teams = require('./teams');
const audit = require('./audit');
const activity = require('./activity');
const { HttpError } = require('./http');

const MAX = 100; // steht auch in der Meldung dazu

const denied = (text, code) => new HttpError(403, text, code);

// Unbekannt, im Papierkorb und nicht zugänglich lauten gleich: Die Sammelaktion ist kein Weg, Boards anderer aufzuspüren
async function reach(user, id) {
  const { board, role } = await boards.access(id, user);
  if (!board || !role) throw new HttpError(404, 'Board nicht gefunden.');
  return { board, role };
}

// check: darf die Person das? run: ausführen, unmittelbar nach einer erneuten Prüfung
const ACTIONS = {
  favorite: {
    parse: ({ on }) => ({ on: on === true }),
    check: async () => {},
    run: (user, id, { on }) => db.query(on ? 'INSERT INTO board_favorites (user_id, board_id) VALUES ($1, $2) ON CONFLICT DO NOTHING' : 'DELETE FROM board_favorites WHERE user_id = $1 AND board_id = $2', [user.id, id]),
  },
  tags: {
    parse: ({ add = [], remove = [] }) => {
      const p = { add: boards.cleanTags(add), remove: new Set(boards.cleanTags(remove).map((t) => t.toLowerCase())) };
      if (!p.add.length && !p.remove.size) throw new HttpError(400, 'Bitte gib mindestens ein Schlagwort an.');
      return p;
    },
    check: async (user, { board, role }, p) => {
      if (!boards.canEdit(role)) throw denied('Du darfst dieses Board nicht bearbeiten.');
      boards.assertWritable(board);
      if (boards.isQuiet(board)) throw denied(boards.INCOGNITO_TEXT, 'incognito');
      const lock = (await db.one(`SELECT session->'moderation' AS m FROM boards WHERE id = $1`, [board.id]))?.m, live = boards.cache.get(board.id);
      const m = live ? live.session.moderation : lock;
      if (role !== 'owner' && m?.active && m.editLock && !(live && boards.isFacilitator(live, user.id, role))) throw denied('Die Moderation hat das Bearbeiten gerade gesperrt.');
      return next(board.id, p);
    },
    run: async (user, id, p) => boards.setTags(id, await next(id, p)),
  },
  folder: {
    parse: ({ folderId }) => {
      if (folderId !== null && !/^\d{1,18}$/.test(String(folderId))) throw new HttpError(404, 'Ordner nicht gefunden.');
      return { folderId: folderId === null ? null : String(folderId) };
    },
    before: (user, { folderId }) => folderId && teams.requireFolder(folderId, user),
    check: async (user, { board }, { folderId }, folder) => {
      if (folder?.team_id && String(board.team_id) !== String(folder.team_id)) throw new HttpError(400, 'Das Board gehört nicht zu diesem Team. Ordne es zuerst dem Team zu.');
    },
    run: (user, id, { folderId }) => (folderId ? teams.moveBoard(folderId, user, id)
      : db.query('DELETE FROM folder_boards fb USING folders f WHERE fb.folder_id = f.id AND f.user_id = $1 AND fb.board_id = $2', [user.id, id])),
  },
  team: {
    parse: ({ teamId, teamRole }) => {
      if (teamId !== null && !/^\d{1,18}$/.test(String(teamId))) throw new HttpError(404, 'Team nicht gefunden.');
      if (teamId !== null && !['editor', 'commenter', 'viewer'].includes(teamRole)) throw new HttpError(400, 'Ungültige Rolle.');
      return { teamId: teamId === null ? null : String(teamId), teamRole };
    },
    before: (user, { teamId }) => teamId && teams.requireMember(teamId, user),
    check: async (user, { board, role }, { teamId }) => {
      if (role !== 'owner') throw denied('Nur der Besitzer kann das ändern.');
      if (teamId) boards.assertWritable(board); // Entziehen geht auch im Archiv
    },
    run: (user, id, { teamId, teamRole }) => teams.assignBoard(id, user, teamId, teamRole, null, { announce: false }),
    // Eine Nachricht für alle statt einer je Board: Sonst löste eine Anfrage hundert Aufrufe beim Chat-Dienst aus
    after: (user, { teamId }, done, origin) => teamId && done.length && teams.announceBoards(teamId, user, done, origin),
  },
  archive: {
    parse: ({ on }) => ({ on: on !== false }),
    check: async (user, { role }) => {
      if (role !== 'owner') throw denied('Nur der Besitzer kann das ändern.');
    },
    run: (user, id, { on }, req) => setArchived(req, user, id, on),
  },
  trash: {
    parse: () => ({}),
    check: async (user, { board, role }) => {
      if (role !== 'owner') throw denied('Nur der Besitzer kann das ändern.');
      boards.assertMainOwner(board, user);
    },
    run: async (user, id, p, req) => {
      if (!(await boards.trash(id, user.id, user.role === 'admin' ? null : user.id))) throw new HttpError(404, 'Board nicht gefunden.');
      audit.log(req, 'board_trashed', { userId: user.id, details: { board: id } });
    },
  },
};

// Schlagwörter danach; wirft, wenn es zu viele wären
async function next(id, { add, remove }) {
  const now = (await db.one('SELECT tags FROM boards WHERE id = $1', [id]))?.tags || [];
  return boards.cleanTags([...now.filter((t) => !remove.has(t.toLowerCase())), ...add]);
}

async function setArchived(req, user, id, on) {
  const loaded = boards.cache.has(id);
  if (await boards.setArchived(id, on)) {
    audit.log(req, on ? 'board_archived' : 'board_unarchived', { userId: user.id, details: { board: id } });
    activity.record(id, { userId: String(user.id), name: user.display_name || user.username, color: user.color }, on ? 'archived' : 'unarchived', null, { label: '' });
  }
  if (!loaded) boards.release(id);
}

/**
 * Liefert { done: [Kennung], refused: [{ id, error }] }. Ohne partial ist done leer, sobald refused etwas nennt.
 * Fehler des Servers brechen nicht ab, sie stehen beim betroffenen Board.
 */
async function run(req, user, body, origin = null) {
  const kind = typeof body.action === 'string' && Object.hasOwn(ACTIONS, body.action) ? ACTIONS[body.action] : null;
  if (!kind) throw new HttpError(400, 'Unbekannte Aktion.');
  if (!Array.isArray(body.ids) || !body.ids.length || body.ids.length > MAX || !body.ids.every(boards.validId)) throw new HttpError(400, 'Bitte wähle 1 bis 100 Boards aus.');
  const ids = [...new Set(body.ids)], params = kind.parse(body);
  const scope = await kind.before?.(user, params);
  const refused = [], ready = [], done = [];
  const refuse = (id, e) => {
    if (!e.status || e.status >= 500) require('./log').child('boards').error('Sammelaktion auf einem Board gescheitert', { boardId: id, action: body.action, err: e });
    refused.push({ id, error: e.status && e.status < 500 ? e.message : 'Interner Fehler' });
  };
  const attempt = async (id, who, work) => {
    try {
      await kind.check(who, await reach(who, id), params, scope);
      await work();
      return true;
    } catch (e) {
      refuse(id, e);
      return false;
    }
  };
  for (const id of ids) if (await attempt(id, user, () => {})) ready.push(id);
  if (refused.length && body.partial !== true) return { done, refused };
  for (const id of ready) {
    // Gesperrt, herabgestuft oder entfernt, während die Aktion lief: Ab hier geschieht nichts mehr
    const who = await db.one(`SELECT * FROM users WHERE id = $1 AND status = 'active'`, [user.id]);
    if (!who) throw new HttpError(401, 'Nicht angemeldet.');
    if (await attempt(id, who, () => kind.run(who, id, params, req))) done.push(id);
  }
  await kind.after?.(user, params, done, origin);
  return { done, refused };
}

module.exports = { run, setArchived, MAX };
