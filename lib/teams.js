'use strict';
// Teams (gemeinsame Bereiche mit Rechten für alle Mitglieder) und Ordner (persönlich oder im Team)
const db = require('./db');
const { byName } = require('./collate');
const { looksLikeEmail } = require('./email');
const workspaceAccess = require('./workspace-access');
const boards = require('./boards');
const settings = require('./settings');
const adminRights = require('./admin-rights');
const audit = require('./audit');
const { plainText, fill } = require('./plain-text');
const { tr } = require('./i18n');
const { knows, hiddenFrom } = require('./externals');

function fail(message, status = 400) {
  return Object.assign(new Error(message), { status });
}

const validName = (n, what) => {
  const s = plainText(n, 80);
  if (!s) throw fail(`Bitte gib einen Namen für ${what} an.`);
  return s;
};
const checkId = (id) => {
  if (!/^\d{1,18}$/.test(String(id))) throw fail('Nicht gefunden.', 404);
  return String(id);
};

async function membership(teamId, userId) {
  return db.one('SELECT role FROM team_members WHERE team_id = $1 AND user_id = $2', [teamId, userId]);
}

// Rollen im Team. Externe sehen und bearbeiten die Boards nach der Rolle des Teams, ordnen und verwalten dort aber nichts, siehe externals.js
const ROLES = ['admin', 'member', 'external'];
const cleanRole = (role) => (ROLES.includes(role) ? role : 'member');
const assertInside = (role) => {
  if (role === 'external') throw fail('Als externes Mitglied kannst du im Team nichts ordnen oder verwalten.', 403);
};

// need: 'inside' = nicht extern, true = Team-Verwaltende
async function requireMember(teamId, user, need = false) {
  checkId(teamId);
  const team = await db.one('SELECT * FROM teams WHERE id = $1', [teamId]);
  const m = await membership(teamId, user.id);
  const isAdmin = user.role === 'admin' || (m && m.role === 'admin');
  // Dieselbe Antwort, ob es das Team nicht gibt oder die Person nicht dazugehört: Sonst ließe sich abzählen, welche Teams es gibt
  if (!team || (!m && user.role !== 'admin')) throw fail('Team nicht gefunden.', 404);
  if (need === true && !isAdmin) throw fail('Nur Team-Verwaltende können das ändern.', 403);
  if (need && !isAdmin) assertInside(m.role);
  return { team, myRole: m ? m.role : 'admin' };
}

// Boards, an denen Mitglieder über dieses Team Rechte haben: zugeordnete und die aus Arbeitsbereichen, denen das Team angehört
const boardIds = async (c, teamId) => (await c.query(`SELECT id FROM boards WHERE team_id = $1
  UNION SELECT wb.board_id FROM workspace_boards wb JOIN workspace_members m ON m.workspace_id = wb.workspace_id WHERE m.team_id = $1`, [teamId])).rows.map((r) => r.id);
// Rechte haben sich geändert: Alle außer Besitzern bauen ihre Verbindung neu auf
const reconnect = (boardId) => boards.kickWhere(boardId, (c) => c.role !== 'owner', 'access');

// Verbindungen einer Person auf allen Boards eines Teams neu aufbauen lassen: nach dem Beitritt. Für einen Entzug kommt die Liste aus der Transaktion.
async function refreshTeamBoards(teamId, userId) {
  for (const id of await boardIds(db, teamId)) boards.kickUser(id, userId);
}

async function listMine(user) {
  const rows = (await db.query(
    `SELECT t.id, t.name, m.role, (SELECT count(*) FROM team_members x WHERE x.team_id = t.id AND ${knows('m', 'x')})::int AS members,
            (SELECT count(*) FROM boards b WHERE b.team_id = t.id AND b.deleted_at IS NULL)::int AS boards
       FROM teams t JOIN team_members m ON m.team_id = t.id AND m.user_id = $1 ORDER BY ${byName('t.name')}, t.id`, [user.id])).rows;
  return rows.map((t) => ({ id: String(t.id), name: t.name, role: t.role, members: t.members, boards: t.boards }));
}

async function create(user, name) {
  const s = (await settings.get()).collab;
  if (s.teamCreation === 'admins' && user.role !== 'admin') throw fail('Teams können in dieser Installation nur Administratoren anlegen.', 403);
  const n = validName(name, 'das Team');
  return db.tx(async (c) => {
    const t = (await c.query('INSERT INTO teams (name, created_by) VALUES ($1, $2) RETURNING id', [n, user.id])).rows[0];
    await c.query(`INSERT INTO team_members (team_id, user_id, role) VALUES ($1, $2, 'admin')`, [t.id, user.id]);
    return String(t.id);
  });
}

async function details(teamId, user) {
  const { team, myRole } = await requireMember(teamId, user);
  const admin = myRole === 'admin';
  const hidden = myRole === 'external' ? await hiddenFrom(user.id) : new Set();
  const members = (await db.query(
    `SELECT u.id, u.username, u.display_name, u.color, u.email, m.role FROM team_members m JOIN users u ON u.id = m.user_id
      WHERE m.team_id = $1 ORDER BY m.role, ${byName('COALESCE(u.display_name, u.username)')}, u.id`, [team.id])).rows.filter((u) => !hidden.has(String(u.id)));
  // Offene Einladungen sehen nur Team-Verwaltende (mit E-Mail-Adresse, da Namen nicht eindeutig sind)
  const invites = admin ? (await db.query(
    `SELECT u.id, u.display_name, u.username, u.email, u.color, i.role, i.created_at FROM team_invitations i JOIN users u ON u.id = i.user_id
      WHERE i.team_id = $1 ORDER BY i.created_at`, [team.id])).rows : [];
  return {
    id: String(team.id), name: team.name, myRole,
    // Team-Verwaltende sehen zur Unterscheidung gleichnamiger Personen die E-Mail-Adressen
    members: members.map((u) => ({ id: String(u.id), displayName: u.display_name || u.username, color: u.color, role: u.role, ...(admin ? { email: u.email || '' } : {}) })),
    invitations: invites.map((u) => ({ id: String(u.id), displayName: u.display_name || u.username, email: u.email || '', color: u.color, role: u.role, createdAt: new Date(u.created_at).getTime() })),
    pending: admin ? await require('./invites').listFor({ teamId: team.id }) : [],
    domains: admin ? await require('./team-join').domainsOf(team.id) : [],
    links: admin && (await settings.get()).collab.teamLinks,
  };
}

async function rename(teamId, user, name) {
  await requireMember(teamId, user, true);
  await db.query('UPDATE teams SET name = $2 WHERE id = $1', [teamId, validName(name, 'das Team')]);
}

async function remove(teamId, user) {
  await requireMember(teamId, user, true);
  const { ids, spaces } = await db.again(() => db.tx(async (c) => {
    await workspaceAccess.lockByTeam(c, teamId);
    await c.query('SELECT 1 FROM teams WHERE id = $1 FOR UPDATE', [teamId]); // Gerade zugeordnete Boards sind danach dabei
    const list = await boardIds(c, teamId), at = await workspaceAccess.ofTeams(c, [teamId]);
    await c.query('DELETE FROM teams WHERE id = $1', [teamId]);
    return { ids: list, spaces: at };
  }));
  // Erst nach dem Löschen neu verbinden lassen, sonst gälte beim sofortigen Wiederverbinden noch die Teamrolle
  ids.forEach(reconnect);
  return spaces; // Arbeitsbereiche, die damit ein Mitglied verlieren
}

// Einladen über die genaue E-Mail-Adresse. Mitglied wird die Person erst, wenn sie die Einladung annimmt.
async function invite(teamId, user, email, role, origin, inviteUnregistered = false) {
  const { team } = await requireMember(teamId, user, true);
  const addr = String(email || '').trim().toLowerCase();
  if (!looksLikeEmail(addr)) throw fail('Bitte gib eine vollständige E-Mail-Adresse an.');
  require('./auth').rateLimit('team-invite:' + user.id, 150, 60 * 60000);
  const target = await db.one(`SELECT * FROM users WHERE lower(email) = $1 AND status = 'active' AND role <> 'guest'`, [addr]);
  const r = cleanRole(role);
  if (!target) {
    if (!inviteUnregistered) throw Object.assign(fail('Zu dieser E-Mail-Adresse gibt es noch kein Konto.', 404), { code: 'not_registered' });
    const auth = require('./auth');
    auth.rateLimit('invite-mail:' + user.id, 20, 60 * 60000);
    auth.rateLimit('invite-mail-to:' + addr, 5, 24 * 60 * 60000);
    if (!origin) throw fail('Die öffentliche Adresse ist nicht eingerichtet.');
    const who = user.display_name || user.username;
    await require('./invites').create({
      email: addr, target: { teamId }, role: r, inviter: user, baseUrl: origin,
      mailText: {
        subject: `${who} lädt dich in das Team „${team.name}“ ein`, title: 'Einladung in ein Team',
        paragraphs: [`${who} lädt dich in das Team „${team.name}“ ein.`, 'Registriere dich jetzt kostenlos über den Link in dieser E-Mail – damit trittst du dem Team bei und siehst seine Boards. Die Einladung ist 30 Tage gültig.', 'Kennst du die Person nicht, kannst du diese E-Mail ignorieren.'],
        signIn: [`${who} lädt dich in das Team „${team.name}“ ein.`, 'Melde dich mit dem Konto deiner Organisation an und nimm die Einladung auf der Startseite an – danach siehst du die Boards des Teams. Die Einladung ist 30 Tage gültig.', 'Kennst du die Person nicht, kannst du diese E-Mail ignorieren.'],
      },
    });
    return { invited: true };
  }
  if (await membership(teamId, target.id)) throw fail('Diese Person ist bereits im Team.', 409);
  // Eine Einladung, die nicht mehr gilt (STANDS), steht einer neuen nicht im Weg
  const row = await db.one(
    `INSERT INTO team_invitations AS l (team_id, user_id, role, invited_by) VALUES ($1, $2, $3, $4)
     ON CONFLICT (team_id, user_id) DO UPDATE SET role = EXCLUDED.role, invited_by = EXCLUDED.invited_by, created_at = now() WHERE NOT ${STANDS} RETURNING user_id`, [teamId, target.id, r, user.id]);
  if (!row) throw fail('Diese Person ist bereits eingeladen.', 409);
  await require('./notify').teamInvite({ target, actor: user, team, origin });
  return { invited: false };
}

async function revokeInvite(teamId, user, uid) {
  await requireMember(teamId, user, true);
  checkId(uid);
  await db.query('DELETE FROM team_invitations WHERE team_id = $1 AND user_id = $2', [teamId, uid]);
  // Die Benachrichtigung zur zurückgezogenen Einladung ergibt keinen Sinn mehr
  await db.query(`DELETE FROM notifications WHERE user_id = $1 AND team_id = $2 AND kind = 'team_invite'`, [uid, teamId]);
}

// Eigene offene Einladungen
async function myInvitations(user) {
  const rows = (await db.query(
    `SELECT t.id, t.name, l.role, l.created_at, COALESCE(u.display_name, u.username) AS by_name
       FROM team_invitations l JOIN teams t ON t.id = l.team_id JOIN users u ON u.id = l.invited_by
      WHERE l.user_id = $1 AND ${STANDS} ORDER BY l.created_at DESC`, [user.id])).rows;
  return rows.map((r) => ({ teamId: String(r.id), teamName: r.name, role: r.role, by: r.by_name || '', createdAt: new Date(r.created_at).getTime() }));
}

// Einladung annehmen oder ablehnen
async function answer(teamId, user, accept) {
  checkId(teamId);
  // Sperren in derselben Reihenfolge wie setMemberRole und removeMember, sonst könnten sie sich gegenseitig aufhalten
  const done = await db.again(() => db.tx(async (c) => {
    await workspaceAccess.lockByTeam(c, teamId);
    await c.query('LOCK TABLE team_members IN SHARE ROW EXCLUSIVE MODE');
    const inv = (await c.query(`DELETE FROM team_invitations l WHERE l.team_id = $1 AND l.user_id = $2 RETURNING l.role, ${STANDS} AS stands`, [teamId, user.id])).rows[0];
    if (!inv || (accept && !inv.stands)) return false;
    if (accept) await c.query(`INSERT INTO team_members (team_id, user_id, role) VALUES ($1, $2, $3)
      ON CONFLICT (team_id, user_id) DO UPDATE SET role = 'admin' WHERE EXCLUDED.role = 'admin'`, [teamId, user.id, inv.role]); // inzwischen über Domain oder Link beigetreten: Die angebotene Verwaltung gilt trotzdem
    if (accept) await c.query('DELETE FROM team_left WHERE team_id = $1 AND user_id = $2', [teamId, user.id]);
    return true;
  }));
  await db.query(`UPDATE notifications SET read_at = now() WHERE user_id = $1 AND team_id = $2 AND kind = 'team_invite' AND read_at IS NULL`, [user.id, teamId]);
  if (!done) throw fail('Diese Einladung gibt es nicht mehr.', 404);
  if (accept) await refreshTeamBoards(teamId, user.id);
  return done;
}

async function setMemberRole(teamId, user, uid, role) {
  await requireMember(teamId, user, true);
  checkId(uid);
  if (!ROLES.includes(role)) throw fail('Ungültige Rolle.');
  const r = role;
  // Mit „extern“ ändert sich, wer das Board mit verwaltet und wen die Person dort sieht: offene Boards neu verbinden
  const { changed, ids } = await db.again(() => db.tx(async (c) => {
    await workspaceAccess.lockByTeam(c, teamId);
    await c.query('LOCK TABLE team_members IN SHARE ROW EXCLUSIVE MODE');
    const was = (await c.query('SELECT role FROM team_members WHERE team_id = $1 AND user_id = $2', [teamId, uid])).rows[0]?.role;
    if (!was || was === r) return { changed: false, ids: [] };
    const list = [was, r].includes('external') ? await boardIds(c, teamId) : [];
    if (was === 'admin') {
      const others = (await c.query(`SELECT count(*)::int AS n FROM team_members WHERE team_id = $1 AND role = 'admin' AND user_id <> $2`, [teamId, uid])).rows[0].n;
      if (!others) throw fail('Ein Team braucht mindestens eine verwaltende Person.');
    }
    await c.query('UPDATE team_members SET role = $3 WHERE team_id = $1 AND user_id = $2', [teamId, uid, r]);
    if (was === 'admin') await revokeStaleLinks(c, uid);
    return { changed: was, ids: list };
  }));
  for (const id of ids) boards.kickUser(id, uid);
  return changed;
}

// Darf x (Konto) das Team des Einladungslinks l verwalten?
const MAY_MANAGE = `x.status = 'active' AND (${adminRights.admin('x')}
    OR EXISTS (SELECT 1 FROM team_members a WHERE a.team_id = l.team_id AND a.user_id = x.id AND a.role = 'admin'))`;

// Gilt die Einladung l (team_invitations, pending_invites) noch? Nur, solange die einladende Person das Team verwaltet
const STANDS = `EXISTS (SELECT 1 FROM users x WHERE x.id = l.invited_by AND ${MAY_MANAGE})`;

// Wer ein Team nicht mehr verwaltet, soll dort auch keinen gültigen Einladungslink und keine offene Einladung mehr in Umlauf haben, und eingerichtete
// Webhooks ruhen, bis jemand aus der Verwaltung sie übernimmt. Endgültig: Käme das Recht später
// zurück (entsperrt, wieder ernannt), lebte beides sonst mit auf. Aufrufen nach jeder Änderung an Rolle oder Status, in derselben
// Transaktion. Die Sperre reiht gleichzeitige Änderungen am selben Konto auf, sonst verließe sich jede auf das Recht, das die andere nimmt.
async function revokeStaleLinks(c, uid) {
  await c.query('SELECT 1 FROM users WHERE id = $1 FOR SHARE', [uid]);
  await c.query(`UPDATE team_links l SET revoked_at = now() WHERE l.created_by = $1 AND l.revoked_at IS NULL
    AND NOT EXISTS (SELECT 1 FROM users x WHERE x.id = l.created_by AND ${MAY_MANAGE})`, [uid]);
  await c.query(`DELETE FROM pending_invites l WHERE l.invited_by = $1 AND l.team_id IS NOT NULL AND NOT ${STANDS}`, [uid]);
  await c.query(`WITH gone AS (DELETE FROM team_invitations l WHERE l.invited_by = $1 AND NOT ${STANDS} RETURNING l.team_id, l.user_id)
    DELETE FROM notifications n USING gone WHERE n.user_id = gone.user_id AND n.team_id = gone.team_id AND n.kind = 'team_invite'`, [uid]);
  const hooks = (await c.query(`UPDATE webhooks l SET created_by = NULL WHERE l.created_by = $1 AND l.team_id IS NOT NULL
    AND NOT EXISTS (SELECT 1 FROM users x WHERE x.id = l.created_by AND ${MAY_MANAGE}) RETURNING l.id, l.team_id`, [uid])).rows;
  for (const w of hooks) audit.log(null, 'webhook_paused', { userId: uid, details: { webhook: String(w.id), team: String(w.team_id) } });
}

// Mitglied entfernen (Verwaltende) oder selbst austreten. Der Vermerk in team_left verhindert, dass die Domain-Regel die Person
// bei der nächsten Anmeldung wieder aufnimmt; eine angenommene Einladung hebt ihn auf.
async function removeMember(teamId, user, uid) {
  checkId(uid);
  if (String(uid) !== String(user.id)) await requireMember(teamId, user, true);
  else await requireMember(teamId, user);
  const ids = await db.again(() => db.tx(async (c) => {
    await workspaceAccess.lockByTeam(c, teamId);
    await c.query('LOCK TABLE team_members IN SHARE ROW EXCLUSIVE MODE');
    const m = (await c.query('SELECT role FROM team_members WHERE team_id = $1 AND user_id = $2', [teamId, uid])).rows[0];
    if (!m) return [];
    const list = await boardIds(c, teamId);
    if (m.role === 'admin') {
      const others = (await c.query(`SELECT count(*)::int AS n FROM team_members WHERE team_id = $1 AND role = 'admin' AND user_id <> $2`, [teamId, uid])).rows[0].n;
      if (!others) throw fail('Die letzte verwaltende Person kann das Team nicht verlassen. Ernenne zuerst jemand anderen oder lösche das Team.');
    }
    await c.query('DELETE FROM team_members WHERE team_id = $1 AND user_id = $2', [teamId, uid]);
    // Auch nach dem eigenen Austritt: Über einen Einladungslink käme eine externe Person sonst als einfaches Mitglied zurück
    const removed = String(uid) !== String(user.id) || m.role === 'external';
    await c.query(`INSERT INTO team_left (team_id, user_id, removed) VALUES ($1, $2, $3)
      ON CONFLICT (team_id, user_id) DO UPDATE SET removed = team_left.removed OR EXCLUDED.removed, left_at = now()`, [teamId, uid, removed]);
    await revokeStaleLinks(c, uid);
    // Über Domain oder Link beigetreten, während eine Einladung offen war: Sie wäre sonst der Weg zurück
    await c.query('DELETE FROM team_invitations WHERE team_id = $1 AND user_id = $2', [teamId, uid]);
    await c.query(`DELETE FROM notifications WHERE user_id = $1 AND team_id = $2 AND kind = 'team_invite'`, [uid, teamId]);
    return list;
  }));
  for (const id of ids) boards.kickUser(id, uid);
}

// Board einem Team zuordnen (nur Besitzer, nur eigene Teams) oder die Zuordnung lösen
// announce: false, wenn die aufrufende Stelle den Webhook selbst auslöst (announceBoards)
// keepRole: Gehört das Board schon zu diesem Team, bleibt dessen Rolle; sonst ist die Rolle Pflicht.
// Ergebnis: true, wenn das Board vorher nicht zu diesem Team gehörte
async function assignBoard(boardId, user, teamId, teamRole, origin = null, { announce = true, keepRole = false } = {}) {
  const role = ['editor', 'commenter', 'viewer'].includes(teamRole) ? teamRole : 'editor';
  if (teamId) await requireMember(teamId, user, 'inside');
  const moved = await db.tx(async (c) => {
    const before = (await c.query('SELECT team_id FROM boards WHERE id = $1 FOR UPDATE', [boardId])).rows[0];
    const other = String(before?.team_id || '') !== String(teamId || '');
    if (keepRole && !other) return false;
    if (keepRole && teamId) throw fail(ROLE_MISSING);
    if (teamId) await c.query('UPDATE boards SET team_id = $2, team_role = $3 WHERE id = $1', [boardId, teamId, role]);
    else await c.query(`UPDATE boards SET team_id = NULL, team_role = 'editor' WHERE id = $1`, [boardId]);
    // Aus Ordnern des bisherigen Teams entfernen
    if (before?.team_id && other) await c.query('DELETE FROM folder_boards fb USING folders f WHERE fb.folder_id = f.id AND f.team_id = $1 AND fb.board_id = $2', [before.team_id, boardId]);
    return other;
  });
  if (!(keepRole && !moved)) reconnect(boardId);
  // Team-Webhook: Board neu für das Team freigegeben
  if (announce && teamId && moved) {
    const info = await db.one('SELECT b.name, t.name AS team FROM boards b JOIN teams t ON t.id = $2 WHERE b.id = $1', [boardId, teamId]);
    if (info) {
      require('./webhooks').forTeam(teamId, 'board_shared', () => ({
        title: tr('Neues Board im Team'), text: fill(tr('{0} hat das Board „{1}“ für das Team „{2}“ freigegeben.'), user.display_name || user.username, info.name, info.team),
        url: origin ? `${origin}/board/${boardId}` : null, linkText: tr('Board öffnen'), data: { boardId, teamId: String(teamId) },
      }));
    }
  }
  return moved;
}
const ROLE_MISSING = 'Das Board gehört noch nicht zu diesem Team. Wähle aus, was die Mitglieder dort dürfen.';

// Mehrere Boards auf einmal zugeordnet: eine Nachricht für alle
async function announceBoards(teamId, user, ids, origin) {
  const team = await db.one('SELECT name FROM teams WHERE id = $1', [teamId]);
  if (!team) return;
  require('./webhooks').forTeam(teamId, 'board_shared', () => ({
    title: tr('Neue Boards im Team'), text: fill(tr('{0} hat Boards für das Team „{1}“ freigegeben. Anzahl: {2}'), user.display_name || user.username, team.name, ids.length),
    url: origin ? `${origin}/` : null, linkText: tr('Übersicht öffnen'), data: { boardIds: ids, teamId: String(teamId) },
  }));
}

/* ---------------- Ordner ---------------- */

async function listFolders(user) {
  const rows = (await db.query(
    `SELECT f.id, f.name, f.team_id, f.user_id FROM folders f
      WHERE f.user_id = $1 OR f.team_id IN (SELECT team_id FROM team_members WHERE user_id = $1)
      ORDER BY ${byName('f.name')}, f.id`, [user.id])).rows;
  return rows.map((f) => ({ id: String(f.id), name: f.name, teamId: f.team_id ? String(f.team_id) : null }));
}

// write: im Team ordnen nur interne Mitglieder
async function requireFolder(folderId, user, write = false) {
  checkId(folderId);
  const f = await db.one('SELECT * FROM folders WHERE id = $1', [folderId]);
  if (!f) throw fail('Ordner nicht gefunden.', 404);
  if (f.user_id && String(f.user_id) !== String(user.id)) throw fail('Ordner nicht gefunden.', 404);
  // Dieselbe Antwort wie bei einem unbekannten Ordner
  if (f.team_id && user.role !== 'admin') {
    const m = await membership(f.team_id, user.id);
    if (!m) throw fail('Ordner nicht gefunden.', 404);
    if (write) assertInside(m.role);
  }
  return f;
}

async function createFolder(user, name, teamId) {
  const n = validName(name, 'den Ordner');
  if (teamId) {
    await requireMember(teamId, user, 'inside');
    return String((await db.one('INSERT INTO folders (name, team_id) VALUES ($1, $2) RETURNING id', [n, teamId])).id);
  }
  return String((await db.one('INSERT INTO folders (name, user_id) VALUES ($1, $2) RETURNING id', [n, user.id])).id);
}

async function renameFolder(folderId, user, name) {
  await requireFolder(folderId, user, true);
  await db.query('UPDATE folders SET name = $2 WHERE id = $1', [folderId, validName(name, 'den Ordner')]);
}

async function deleteFolder(folderId, user) {
  await requireFolder(folderId, user, true);
  await db.query('DELETE FROM folders WHERE id = $1', [folderId]); // Boards bleiben erhalten
}

// Board in einen Ordner legen; je Bereich (persönlich bzw. Team) liegt ein Board in höchstens einem Ordner
async function moveBoard(folderId, user, boardId) {
  const f = await requireFolder(folderId, user, true);
  const { board, role } = await boards.access(boardId, user);
  if (!board || !role) throw fail('Board nicht gefunden.', 404);
  if (f.team_id && String(board.team_id) !== String(f.team_id)) throw fail('Das Board gehört nicht zu diesem Team. Ordne es zuerst dem Team zu.');
  await db.tx(async (c) => {
    if (f.team_id) await c.query('DELETE FROM folder_boards fb USING folders x WHERE fb.folder_id = x.id AND x.team_id = $1 AND fb.board_id = $2', [f.team_id, boardId]);
    else await c.query('DELETE FROM folder_boards fb USING folders x WHERE fb.folder_id = x.id AND x.user_id = $1 AND fb.board_id = $2', [user.id, boardId]);
    await c.query('INSERT INTO folder_boards (folder_id, board_id) VALUES ($1, $2) ON CONFLICT DO NOTHING', [f.id, boardId]);
  });
}

async function unfileBoard(folderId, user, boardId) {
  await requireFolder(folderId, user, true);
  await db.query('DELETE FROM folder_boards WHERE folder_id = $1 AND board_id = $2', [folderId, boardId]);
}

module.exports = {
  ROLE_MISSING, requireMember, requireFolder, announceBoards, refreshTeamBoards, revokeStaleLinks, MAY_MANAGE, STANDS,
  listMine, create, details, rename, remove, invite, revokeInvite, myInvitations, answer, setMemberRole, removeMember, assignBoard, membership,
  listFolders, createFolder, renameFolder, deleteFolder, moveBoard, unfileBoard,
};
