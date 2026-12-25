'use strict';
// Arbeitsbereiche: mehrere Boards mit Übersichtsseite, frei sortierten Abschnitten und eigenen Mitgliedern (Personen und Teams). Die Rolle im
// Arbeitsbereich gilt für alle Boards darin. Nicht zu verwechseln mit Vorlagen für ganze Bereiche (area-templates.js).
// - Wie aus der Mitgliedschaft ein Recht am Board wird, steht nur in Migration 40 und workspace-access.js.
// - Ein Board bringt nur ein, wer es besitzt oder mitbesitzt. Verwaltende vergeben damit nie mehr, als sie dort selbst haben: Am Board ergibt
//   auch „Verwalten“ nur „Bearbeiten“.
// - Jede Änderung sperrt zuerst die Zeile des Arbeitsbereichs (nach der des Boards) und prüft das Recht erst dann. So sind gleichzeitiges
//   Hinzufügen und Entfernen aufgereiht.
// - Entzug: erst schreiben, dann sofort die offenen Verbindungen schließen.
const crypto = require('crypto');
const db = require('./db');
const { byName, compareNames } = require('./collate');
const auth = require('./auth');
const boards = require('./boards');
const teams = require('./teams');
const settings = require('./settings');
const adminRights = require('./admin-rights');
const externals = require('./externals');
const { lockTeams } = require('./workspace-access');
const { looksLikeEmail } = require('./email');
const plain = require('./plain-text');
const notify = require('./notify');
const { HttpError } = require('./http');

const LEVEL = { viewer: 1, commenter: 2, editor: 3, manager: 4 };
const ROLES = Object.keys(LEVEL);
const AT_BOARD = { viewer: 'viewer', commenter: 'commenter', editor: 'editor', manager: 'editor' };
const MAX = { name: 80, description: 2000, sections: 50, boards: 500, members: 200 }; // stehen auch in den Meldungen
const SHOWN_PEOPLE = 200;

// Eine Antwort für fremd und unbekannt
const gone = () => new HttpError(404, 'Arbeitsbereich nicht gefunden.');
const isId = (v) => /^[1-9]\d{0,17}$/.test(String(v));
const changedMeanwhile = () => new HttpError(409, 'Der Arbeitsbereich wurde inzwischen geändert. Bitte versuche es noch einmal.', 'workspace_changed');

function nameOf(v, missing) {
  const s = plain.clean(typeof v === 'string' ? v.slice(0, 2000) : '');
  if (!s) throw new HttpError(400, missing);
  if ([...s].length > MAX.name) throw new HttpError(400, 'Der Name ist zu lang (höchstens 80 Zeichen).');
  return s;
}
function descriptionOf(v) {
  const s = (typeof v === 'string' ? v : '').replace(/\0/g, '').replace(/\r\n?/g, '\n').toWellFormed().trim();
  if (s.length > MAX.description) throw new HttpError(400, 'Die Beschreibung ist zu lang (höchstens 2000 Zeichen).');
  return s;
}
function roleOf(v) {
  if (!Object.hasOwn(LEVEL, String(v))) throw new HttpError(400, 'Ungültige Rolle.');
  return String(v);
}

// Arbeitsbereich mit der eigenen Rolle, oder 404. Die Administration verwaltet jeden. In einer Transaktion mit lock gesperrt.
async function enter(c, wid, user, min = 'viewer', lock = false) {
  if (!isId(wid) || user.role === 'guest') throw gone();
  const w = (await c.query(`SELECT id, name, description FROM workspaces WHERE id = $1${lock ? ' FOR NO KEY UPDATE' : ''}`, [wid])).rows[0];
  if (!w) throw gone();
  let site = user.role;
  if (lock) {
    site = await adminRights.roleNow(c, user.id);
    if (!site) throw gone();
    await lockTeams(c, w.id, user.id);
  }
  const level = site === 'admin' ? LEVEL.manager : (await c.query('SELECT level FROM workspace_people WHERE workspace_id = $1 AND user_id = $2', [w.id, user.id])).rows[0]?.level;
  if (!level) throw gone();
  if (level < LEVEL[min]) throw new HttpError(403, min === 'manager' ? 'Das können nur Verwaltende des Arbeitsbereichs.' : 'Dafür brauchst du im Arbeitsbereich mindestens die Rolle „Bearbeiten“.');
  return { ...w, id: String(w.id), role: ROLES[level - 1] };
}

const locked = (fn) => db.again(() => db.tx(async (c) => {
  await c.query(`SET LOCAL lock_timeout = '5s'`);
  return fn(c);
}));
const change = (wid, user, min, fn) => locked(async (c) => fn(c, await enter(c, wid, user, min, true)));

const boardIds = async (c, wid) => (await c.query('SELECT board_id FROM workspace_boards WHERE workspace_id = $1', [wid])).rows.map((r) => r.board_id);
const reconnect = (id) => boards.kickWhere(id, (c) => c.role !== 'owner', 'access');
// Nach einer Änderung an einem Mitglied: Die Person verbindet sich neu, bei einem Team alle außer Besitzern
const refresh = ({ ids, uid }) => ids.forEach((id) => (uid ? boards.kickUser(id, uid) : reconnect(id)));

/* ---------------- Lesen ---------------- */

async function listMine(user) {
  const rows = (await db.query(
    `SELECT w.id, w.name, p.level, (SELECT count(*)::int FROM workspace_boards wb JOIN boards b ON b.id = wb.board_id AND b.deleted_at IS NULL WHERE wb.workspace_id = w.id) AS boards
       FROM workspaces w JOIN workspace_people p ON p.workspace_id = w.id AND p.user_id = $1 ORDER BY ${byName('w.name')}, w.id`, [user.id])).rows;
  return rows.map((w) => ({ id: String(w.id), name: w.name, role: ROLES[w.level - 1], boards: w.boards }));
}

// Abschnitte und Boards in ihrer Reihenfolge, ohne Papierkorb. stand: Prüfwert dieser Anordnung, wer umordnet, schickt ihn zurück.
// Jedes Mitglied hat an jedem dieser Boards mindestens „Ansehen“, darum stehen hier alle Namen.
async function layout(c, wid) {
  const { rows } = await c.query(
    `SELECT 0 AS kind, s.id::text AS id, s.name, NULL AS section, s.position AS at, now() AS added FROM workspace_sections s WHERE s.workspace_id = $1
     UNION ALL SELECT 1, b.id, b.name, wb.section_id::text, wb.position, wb.added_at FROM workspace_boards wb JOIN boards b ON b.id = wb.board_id AND b.deleted_at IS NULL WHERE wb.workspace_id = $1`, [wid]);
  const sections = rows.filter((r) => r.kind === 0).sort((a, b) => a.at - b.at || Number(BigInt(a.id) - BigInt(b.id)));
  const list = rows.filter((r) => r.kind === 1).sort((a, b) => a.at - b.at || a.added - b.added || (a.id < b.id ? -1 : 1));
  const stand = crypto.createHash('sha256').update(JSON.stringify([sections.map((s) => s.id), list.map((b) => [b.id, b.section])])).digest('base64url').slice(0, 22);
  return { sections, list, stand };
}

async function details(wid, user) {
  const w = await enter(db, wid, user);
  const [{ sections, list, stand }, members, hidden] = await Promise.all([
    layout(db, w.id),
    db.query(`SELECT m.id, m.role, m.user_id, m.team_id, COALESCE(t.name, u.display_name, u.username) AS name, u.color,
                     (SELECT count(*)::int FROM team_members x WHERE x.team_id = m.team_id AND x.role <> 'external') AS size
                FROM workspace_members m LEFT JOIN users u ON u.id = m.user_id LEFT JOIN teams t ON t.id = m.team_id
               WHERE m.workspace_id = $1 ORDER BY m.team_id IS NULL, ${byName('COALESCE(t.name, u.display_name, u.username)')}, m.id`, [w.id]),
    // Verwaltende sehen alle, sonst ließe sich ein Zugang nicht entziehen
    w.role === 'manager' ? new Set() : externals.hiddenFrom(user.id),
  ]);
  return {
    ...w,
    stand,
    sections: sections.map((s) => ({ id: s.id, name: s.name })),
    boards: list.map((b) => ({ id: b.id, name: boards.cache.get(b.id)?.name || b.name, sectionId: b.section })),
    members: members.rows.filter((m) => !m.user_id || !hidden.has(String(m.user_id))).map((m) => ({
      id: String(m.id), role: m.role, name: m.name, ...(m.team_id ? { team: true, size: m.size } : { color: m.color, me: String(m.user_id) === String(user.id) }),
    })),
  };
}

/* ---------------- Arbeitsbereich und Abschnitte ---------------- */

// Es gilt dieselbe Vorgabe wie für Teams: Beides gibt Gruppen auf einmal Zugriff
async function create(user, body) {
  if ((await settings.get()).collab.teamCreation === 'admins' && user.role !== 'admin') throw new HttpError(403, 'Arbeitsbereiche können in dieser Installation nur Administratoren anlegen.');
  const name = nameOf(body.name, 'Bitte gib einen Namen für den Arbeitsbereich an.'), description = descriptionOf(body.description);
  auth.rateLimit('workspace:' + user.id, 30, 60 * 60000);
  return db.tx(async (c) => {
    const { id } = (await c.query('INSERT INTO workspaces (name, description, created_by) VALUES ($1, $2, $3) RETURNING id', [name, description, user.id])).rows[0];
    await c.query(`INSERT INTO workspace_members (workspace_id, user_id, role) VALUES ($1, $2, 'manager')`, [id, user.id]);
    return String(id);
  });
}

const update = (wid, user, body) => change(wid, user, 'editor', async (c, w) => {
  const name = body.name === undefined ? w.name : nameOf(body.name, 'Bitte gib einen Namen für den Arbeitsbereich an.');
  const description = body.description === undefined ? w.description : descriptionOf(body.description);
  await c.query('UPDATE workspaces SET name = $2, description = $3 WHERE id = $1', [w.id, name, description]);
});

async function remove(wid, user) {
  const ids = await change(wid, user, 'manager', async (c, w) => {
    const list = await boardIds(c, w.id);
    await c.query('DELETE FROM workspaces WHERE id = $1', [w.id]);
    return list;
  });
  ids.forEach(reconnect);
  return ids.length;
}

const addSection = (wid, user, body) => change(wid, user, 'editor', async (c, w) => {
  const name = nameOf(body.name, 'Bitte gib einen Namen für den Abschnitt an.');
  const { n, next } = (await c.query('SELECT count(*)::int AS n, COALESCE(max(position), 0) + 1 AS next FROM workspace_sections WHERE workspace_id = $1', [w.id])).rows[0];
  if (n >= MAX.sections) throw new HttpError(400, 'Ein Arbeitsbereich hat höchstens 50 Abschnitte.');
  return String((await c.query('INSERT INTO workspace_sections (workspace_id, name, position) VALUES ($1, $2, $3) RETURNING id', [w.id, name, next])).rows[0].id);
});

const noSection = () => new HttpError(404, 'Abschnitt nicht gefunden.');
const renameSection = (wid, user, sec, body) => change(wid, user, 'editor', async (c, w) => {
  const name = nameOf(body.name, 'Bitte gib einen Namen für den Abschnitt an.');
  if (!isId(sec) || !(await c.query('UPDATE workspace_sections SET name = $3 WHERE id = $1 AND workspace_id = $2', [sec, w.id, name])).rowCount) throw noSection();
});
// Die Boards darin bleiben im Arbeitsbereich, ohne Abschnitt
const removeSection = (wid, user, sec) => change(wid, user, 'editor', async (c, w) => {
  if (!isId(sec) || !(await c.query('DELETE FROM workspace_sections WHERE id = $1 AND workspace_id = $2', [sec, w.id])).rowCount) throw noSection();
});

// Reihenfolge von Abschnitten und Boards auf einmal. stand: Prüfwert der Anordnung, von der die Person ausging. Hat inzwischen jemand umgeordnet,
// etwas hinzugefügt oder entfernt, geschieht nichts. Boards im Papierkorb behalten ihren Platz.
const order = (wid, user, body) => change(wid, user, 'editor', async (c, w) => {
  const list = Array.isArray(body.sections) ? body.sections : null;
  if (!list || list.length > MAX.sections + 1 || !list.every((s) => s && (s.id === null || isId(s.id)) && Array.isArray(s.boards) && s.boards.every((b) => typeof b === 'string'))) throw new HttpError(400, 'Ungültige Reihenfolge.');
  const before = await layout(c, w.id), sections = before.sections.map((s) => s.id), present = before.list.map((b) => b.id);
  if (body.stand !== before.stand) throw changedMeanwhile();
  const same = (a, b) => a.length === b.length && new Set(a).size === a.length && b.every((x) => a.includes(x));
  const ordered = list.filter((s) => s.id !== null).map((s) => String(s.id)), placed = list.flatMap((s) => s.boards.map((b) => [b, s.id]));
  if (list.length - ordered.length > 1 || !same(ordered, sections) || !same(placed.map(([b]) => b), present)) throw changedMeanwhile();
  await c.query('UPDATE workspace_sections s SET position = o.n FROM unnest($2::bigint[]) WITH ORDINALITY AS o(id, n) WHERE s.id = o.id AND s.workspace_id = $1', [w.id, ordered]);
  await c.query(`UPDATE workspace_boards wb SET position = o.n, section_id = o.section FROM unnest($2::text[], $3::bigint[]) WITH ORDINALITY AS o(id, section, n)
    WHERE wb.board_id = o.id AND wb.workspace_id = $1`, [w.id, placed.map(([b]) => b), placed.map(([, s]) => s)]);
  return { stand: (await layout(c, w.id)).stand };
});

/* ---------------- Boards ---------------- */

// Wer ein Board einbringt, gibt damit allen Mitgliedern Zugriff. Das darf, wer das Board auch einem Team zuordnen darf.
async function ownBoard(boardId, user) {
  const { board, role } = await boards.access(boardId, user);
  if (!board || !role) throw new HttpError(404, 'Board nicht gefunden.');
  if (role !== 'owner') throw new HttpError(403, 'Nur der Besitzer kann das ändern.');
  return board;
}

// Dasselbe innerhalb der Transaktion, mit Sperre auf dem Board: Ein gleichzeitig entzogener Mitbesitz zählt schon
// also: Wer nicht besitzt, darf es vielleicht aus einem anderen Grund (wirft sonst). Erst danach wird gesperrt: Fremde halten so kein Board auf.
async function ownsNow(c, boardId, user, also = null) {
  const seen = (await c.query(`SELECT archived_at IS NOT NULL AS archived, (owner_id = $2 OR EXISTS (SELECT 1 FROM board_members m WHERE m.board_id = b.id AND m.user_id = $2 AND m.role = 'owner')) AS owns
    FROM boards b WHERE id = $1 AND deleted_at IS NULL`, [boardId, user.id])).rows[0];
  if (!seen?.owns && (await adminRights.roleNow(c, user.id)) !== 'admin') {
    if (also) await also();
    else return { found: !!seen, archived: !!seen?.archived, owns: false };
  }
  const b = (await c.query('SELECT owner_id, (archived_at IS NOT NULL) AS archived FROM boards WHERE id = $1 AND deleted_at IS NULL FOR NO KEY UPDATE', [boardId])).rows[0];
  if (!b) return { found: false };
  const site = await adminRights.roleNow(c, user.id);
  const co = (await c.query(`SELECT 1 FROM board_members WHERE board_id = $1 AND user_id = $2 AND role = 'owner' FOR SHARE`, [boardId, user.id])).rows.length > 0;
  return { found: true, archived: b.archived, owns: !!site && (site === 'admin' || String(b.owner_id) === String(user.id) || co) };
}

// Personen mit Zugriff über den Arbeitsbereich und ein Prüfwert dieses Stands: für diese Person, dieses Board und den Arbeitsbereich, in dem es
// jetzt liegt (at). Er ist mit einem Geheimnis des Servers gebildet: Sonst ließe sich durch Ausprobieren herausfinden, welche Externen dabei sind.
// Vorher boards.loadIdSecret abwarten.
async function peopleOf(c, wid, { user, boardId, at }) {
  const rows = (await c.query(
    `SELECT u.id, COALESCE(u.display_name, u.username) AS name, u.color, p.level FROM workspace_people p JOIN users u ON u.id = p.user_id
      WHERE p.workspace_id = $1 ORDER BY ${byName('COALESCE(u.display_name, u.username)')}, u.id`, [wid])).rows;
  return { rows, stand: boards.seal('workspace-people', String(wid), String(user.id), boardId, at ? String(at) : null, rows.map((r) => `${r.id}:${r.level}`).sort()) };
}

// Vor dem Einbringen: Wer bekommt Zugriff, und womit? Personen, die sich als Externe nicht sehen sollen, stehen nur als Zahl da.
async function preview(wid, user, boardId) {
  const w = await enter(db, wid, user, 'editor');
  await ownBoard(boardId, user);
  await boards.loadIdSecret();
  const at = await db.one('SELECT w.id, w.name FROM workspace_boards wb JOIN workspaces w ON w.id = wb.workspace_id WHERE wb.board_id = $1', [boardId]);
  const [{ rows, stand }, hidden] = await Promise.all([peopleOf(db, w.id, { user, boardId, at: at?.id }), externals.hiddenFrom(user.id)]);
  const others = rows.filter((r) => String(r.id) !== String(user.id)), shown = others.filter((r) => !hidden.has(String(r.id))).slice(0, SHOWN_PEOPLE);
  return {
    name: w.name, stand, inside: !!at && String(at.id) === w.id, from: at && String(at.id) !== w.id ? at.name : null,
    people: shown.map((r) => ({ name: r.name, color: r.color, role: AT_BOARD[ROLES[r.level - 1]] })), more: others.length - shown.length,
  };
}

// stand: aus der Vorschau. Hat sich inzwischen geändert, wer Zugriff bekäme oder wo das Board liegt, geschieht nichts.
async function addBoard(wid, user, body) {
  const boardId = String(body.boardId ?? '');
  await enter(db, wid, user, 'editor');
  await ownBoard(boardId, user);
  await boards.loadIdSecret();
  const from = await locked(async (c) => {
    const own = await ownsNow(c, boardId, user);
    if (!own.found) throw new HttpError(404, 'Board nicht gefunden.');
    if (!own.owns) throw new HttpError(403, 'Nur der Besitzer kann das ändern.');
    if (own.archived) throw new HttpError(403, 'Dieses Board ist archiviert und schreibgeschützt.', 'archived');
    const w = await enter(c, wid, user, 'editor', true);
    const was = (await c.query('SELECT workspace_id FROM workspace_boards WHERE board_id = $1', [boardId])).rows[0];
    if (was && String(was.workspace_id) === w.id) throw new HttpError(409, 'Das Board liegt schon in diesem Arbeitsbereich.');
    if ((await peopleOf(c, w.id, { user, boardId, at: was?.workspace_id })).stand !== body.stand) throw new HttpError(409, 'Inzwischen hat sich geändert, wer Zugriff bekommt oder wo das Board liegt. Bitte sieh dir die Liste noch einmal an.', 'people_changed');
    const { n, next } = (await c.query('SELECT count(*)::int AS n, COALESCE(max(position), 0) + 1 AS next FROM workspace_boards WHERE workspace_id = $1', [w.id])).rows[0];
    if (n >= MAX.boards) throw new HttpError(400, 'In einen Arbeitsbereich passen höchstens 500 Boards.');
    const section = body.sectionId == null ? null : isId(body.sectionId) && (await c.query('SELECT id FROM workspace_sections WHERE id = $1 AND workspace_id = $2', [body.sectionId, w.id])).rows[0]?.id;
    if (section === false || section === undefined) throw noSection();
    await c.query(`INSERT INTO workspace_boards (board_id, workspace_id, section_id, position, added_by) VALUES ($1, $2, $3, $4, $5)
      ON CONFLICT (board_id) DO UPDATE SET workspace_id = $2, section_id = $3, position = $4, added_by = $5, added_at = now()`, [boardId, w.id, section, next, user.id]);
    return was ? String(was.workspace_id) : null;
  });
  // Auch der bisherige Arbeitsbereich endet damit
  reconnect(boardId);
  return { from };
}

// Herausnehmen: Besitzer des Boards (auch ohne Mitglied zu sein und auch archiviert) und Verwaltende des Arbeitsbereichs
async function removeBoard(wid, user, boardId) {
  if (!isId(wid) || user.role === 'guest') throw gone();
  await locked(async (c) => {
    const { owns } = await ownsNow(c, boardId, user, () => enter(c, wid, user, 'manager'));
    if (!owns) await enter(c, wid, user, 'manager', true);
    if (!(await c.query('DELETE FROM workspace_boards WHERE workspace_id = $1 AND board_id = $2', [wid, boardId])).rowCount) throw gone();
  });
  reconnect(boardId);
}

/* ---------------- Mitglieder ---------------- */

// Vorschläge: Personen aus eigenen Teams (wie beim Teilen eines Boards) und Teams, in denen die Person nicht extern ist
async function candidates(wid, user) {
  const w = await enter(db, wid, user, 'manager');
  const people = (await db.query(
    `SELECT u.id, COALESCE(u.display_name, u.username) AS name, u.color, array_agg(DISTINCT t.name) AS teams
       FROM team_members mine JOIN team_members other ON other.team_id = mine.team_id AND other.user_id <> mine.user_id AND ${externals.knows('mine', 'other')}
       JOIN teams t ON t.id = mine.team_id JOIN users u ON u.id = other.user_id AND u.status = 'active' AND u.role <> 'guest' AND u.email_verified_at IS NOT NULL
      WHERE mine.user_id = $1 AND NOT EXISTS (SELECT 1 FROM workspace_members m WHERE m.workspace_id = $2 AND m.user_id = u.id)
      GROUP BY u.id ORDER BY ${byName('COALESCE(u.display_name, u.username)')}, u.id LIMIT 300`, [user.id, w.id])).rows;
  const own = (await db.query(
    `SELECT t.id, t.name FROM teams t JOIN team_members m ON m.team_id = t.id AND m.user_id = $1 AND m.role <> 'external'
      WHERE NOT EXISTS (SELECT 1 FROM workspace_members x WHERE x.workspace_id = $2 AND x.team_id = t.id) ORDER BY ${byName('t.name')}, t.id`, [user.id, w.id])).rows;
  return { people: people.map((u) => ({ id: String(u.id), name: u.name, color: u.color, teams: u.teams.sort(compareNames) })), teams: own.map((t) => ({ id: String(t.id), name: t.name })) };
}

const ACTIVE = `u.status = 'active' AND u.role <> 'guest' AND u.email_verified_at IS NOT NULL`;
async function targetOf(user, body) {
  if (body.teamId != null) return { team: String((await teams.requireMember(String(body.teamId), user, 'inside')).team.id) };
  if (body.userId != null) {
    const u = isId(body.userId) && await db.one(
      `SELECT u.id FROM users u WHERE u.id = $1 AND ${ACTIVE}
          AND EXISTS (SELECT 1 FROM team_members a JOIN team_members b ON b.team_id = a.team_id WHERE a.user_id = $2 AND b.user_id = u.id AND ${externals.knows('a', 'b')})`, [body.userId, user.id]);
    if (!u) throw new HttpError(404, 'Diese Person ist in keinem deiner Teams. Lade sie über ihre E-Mail-Adresse ein.');
    return { uid: String(u.id) };
  }
  const email = String(body.email || '').trim().toLowerCase();
  if (!looksLikeEmail(email)) throw new HttpError(400, 'Bitte gib eine vollständige E-Mail-Adresse an.');
  auth.rateLimit('share-email:' + user.id, 150, 60 * 60000); // gemeinsam mit dem Teilen von Boards, gegen das Ausforschen von Adressen
  const u = await db.one(`SELECT u.id FROM users u WHERE lower(u.email) = $1 AND ${ACTIVE}`, [email]);
  if (!u) throw new HttpError(404, 'Zu dieser E-Mail-Adresse gibt es noch kein Konto.', 'not_registered');
  return { uid: String(u.id) };
}

async function addMember(wid, user, body) {
  await enter(db, wid, user, 'manager');
  const role = roleOf(body.role), { uid = null, team = null } = await targetOf(user, body);
  let done;
  try {
    done = await change(wid, user, 'manager', async (c, w) => {
      if ((await c.query('SELECT count(*)::int AS n FROM workspace_members WHERE workspace_id = $1', [w.id])).rows[0].n >= MAX.members) throw new HttpError(400, 'Ein Arbeitsbereich hat höchstens 200 Mitglieder. Nimm für größere Gruppen ein Team auf.');
      const row = (await c.query('INSERT INTO workspace_members (workspace_id, user_id, team_id, role) VALUES ($1, $2, $3, $4) ON CONFLICT DO NOTHING RETURNING id', [w.id, uid, team, role])).rows[0];
      if (!row) throw new HttpError(409, team ? 'Dieses Team ist schon dabei.' : 'Diese Person ist schon dabei.');
      return { id: String(row.id), wid: w.id, ids: await boardIds(c, w.id), uid, team, role };
    });
  } catch (e) {
    if (e.code === '23503') throw changedMeanwhile(); // Konto oder Team gerade gelöscht
    throw e;
  }
  refresh(done); // Wer schon über einen Link dort ist, hat jetzt vielleicht mehr Rechte
  await notify.workspaceAccess({ workspaceId: done.wid, actor: user, ...done });
  return done;
}

const memberFor = async (c, w, mid) => {
  const m = isId(mid) && (await c.query('SELECT id, user_id, team_id, role FROM workspace_members WHERE id = $1 AND workspace_id = $2', [mid, w.id])).rows[0];
  if (!m) throw new HttpError(404, 'Mitglied nicht gefunden.');
  return { ...m, uid: m.user_id && String(m.user_id), team: m.team_id && String(m.team_id) };
};
// Ein Team zählt nicht: Es kann leer werden, ohne dass hier jemand etwas ändert
async function assertManagerLeft(c, w, m) {
  if (!m.uid || m.role !== 'manager') return;
  const other = (await c.query(`SELECT 1 FROM workspace_members x JOIN users u ON u.id = x.user_id AND u.status = 'active' WHERE x.workspace_id = $1 AND x.role = 'manager' AND x.id <> $2 LIMIT 1`, [w.id, m.id])).rows[0];
  if (!other) throw new HttpError(400, 'Ein Arbeitsbereich braucht mindestens eine Person, die ihn verwaltet. Ernenne zuerst jemand anderen oder lösche ihn.');
}

async function setRole(wid, user, mid, body) {
  const done = await change(wid, user, 'manager', async (c, w) => {
    const role = roleOf(body.role), m = await memberFor(c, w, mid);
    if (m.role === role) return null;
    await assertManagerLeft(c, w, m);
    await c.query('UPDATE workspace_members SET role = $2 WHERE id = $1', [m.id, role]);
    return { ...m, wid: w.id, from: m.role, role, ids: await boardIds(c, w.id) };
  });
  if (done) refresh(done);
  if (done && LEVEL[done.role] > LEVEL[done.from]) await notify.workspaceAccess({ workspaceId: done.wid, actor: user, ...done });
  return done;
}

// Entfernen dürfen Verwaltende, sich selbst jede eingetragene Person
async function removeMember(wid, user, mid) {
  const done = await change(wid, user, 'viewer', async (c, w) => {
    const own = isId(mid) && (await c.query('SELECT 1 FROM workspace_members WHERE id = $1 AND workspace_id = $2 AND user_id = $3', [mid, w.id, user.id])).rows.length;
    if (w.role !== 'manager' && !own) throw new HttpError(403, 'Das können nur Verwaltende des Arbeitsbereichs.');
    const m = await memberFor(c, w, mid);
    await assertManagerLeft(c, w, m);
    await c.query('DELETE FROM workspace_members WHERE id = $1', [m.id]);
    return { ...m, from: m.role, role: null, ids: await boardIds(c, w.id) };
  });
  refresh(done);
  return done;
}

// Erster Schritt beim Löschen eines Kontos, vor jeder Änderung an Teams: hält alle Arbeitsbereiche fest, die es betrifft (Reihenfolge der Sperren)
const lockAll = (c, uid) => c.query(`SELECT 1 FROM workspaces WHERE id IN (SELECT workspace_id FROM workspace_members WHERE user_id = $1
  OR team_id IN (SELECT team_id FROM team_members WHERE user_id = $1)) ORDER BY id FOR NO KEY UPDATE`, [uid]);

// Vor dem Löschen eines Kontos, in dessen Transaktion, nach lockAll. Verwaltet danach niemand mehr, übernimmt die Administration, die das Konto löscht, so wie
// bei Boards. Ergebnis fürs Sicherheitsprotokoll: gelöschte (mit Zahl der Boards) und übernommene Arbeitsbereiche. Ein anderes Mitglied rückt nicht nach: Es bekäme damit Rechte an Boards, die deren Besitzer so nie gesehen haben.
async function handOver(c, uid, adminId) {
  const mine = (await c.query('SELECT workspace_id AS id FROM workspace_members WHERE user_id = $1', [uid])).rows.map((r) => r.id);
  const alone = (await c.query(`SELECT w.id, (SELECT count(*)::int FROM workspace_boards wb WHERE wb.workspace_id = w.id) AS boards FROM workspaces w
    WHERE w.id = ANY($1::bigint[]) AND NOT EXISTS (SELECT 1 FROM workspace_members m WHERE m.workspace_id = w.id AND m.user_id IS DISTINCT FROM $2)`, [mine, uid])).rows;
  await c.query('DELETE FROM workspaces WHERE id = ANY($1::bigint[])', [alone.map((w) => w.id)]);
  const taken = (await c.query(`INSERT INTO workspace_members (workspace_id, user_id, role)
    SELECT m.workspace_id, $2::bigint, 'manager' FROM workspace_members m WHERE m.workspace_id = ANY($3::bigint[]) AND m.user_id = $1 AND m.role = 'manager'
       AND NOT EXISTS (SELECT 1 FROM workspace_members x JOIN users u ON u.id = x.user_id AND u.status = 'active' WHERE x.workspace_id = m.workspace_id AND x.role = 'manager' AND x.user_id <> $1)
    ON CONFLICT (workspace_id, user_id) DO UPDATE SET role = 'manager' RETURNING workspace_id`, [uid, adminId, mine])).rows;
  return { removed: alone.map((w) => ({ workspace: String(w.id), boards: w.boards })), taken: taken.map((r) => String(r.workspace_id)) };
}

// Für die Administration: alle Arbeitsbereiche, damit auch solche zu finden sind, die niemand mehr verwaltet. Teams zählen dafür nicht mit.
// q: für ILIKE entschärft
async function listAll({ q = '', limit = 100, offset = 0 } = {}) {
  const where = `($1 = '' OR w.name ILIKE '%' || $1 || '%')`;
  const rows = (await db.query(
    `SELECT w.id, w.name, w.created_at,
            (SELECT count(*)::int FROM workspace_members m WHERE m.workspace_id = w.id) AS members,
            (SELECT count(*)::int FROM workspace_boards wb JOIN boards b ON b.id = wb.board_id AND b.deleted_at IS NULL WHERE wb.workspace_id = w.id) AS boards,
            ARRAY(SELECT COALESCE(u.display_name, u.username) FROM workspace_members m JOIN users u ON u.id = m.user_id AND u.status = 'active'
                   WHERE m.workspace_id = w.id AND m.role = 'manager' ORDER BY ${byName('COALESCE(u.display_name, u.username)')}, u.id) AS managers
       FROM (SELECT * FROM workspaces w WHERE ${where} ORDER BY ${byName('w.name')}, w.id LIMIT $2 OFFSET $3) w ORDER BY ${byName('w.name')}, w.id`, [q, limit, offset])).rows;
  const { total } = await db.one(`SELECT count(*)::int AS total FROM workspaces w WHERE ${where}`, [q]);
  return { total, items: rows.map((w) => ({ id: String(w.id), name: w.name, members: w.members, boards: w.boards, managers: w.managers, createdAt: w.created_at })) };
}

module.exports = { listAll, lockAll, listMine, details, create, update, remove, addSection, renameSection, removeSection, order, preview, addBoard, removeBoard, candidates, addMember, setRole, removeMember, handOver };
