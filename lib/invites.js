'use strict';
const log = require('./log').child('invites');
// Einladungen an Adressen ohne Konto: Board oder Team wird vorgemerkt und per E-Mail angeboten.
// Sobald ein Konto mit dieser (bestätigten) Adresse existiert, wird die Einladung eingelöst.
// Der Link in der E-Mail beweist den Zugriff auf das Postfach; wer sich darüber registriert, nimmt Team-Einladungen damit an.
const crypto = require('crypto');
const db = require('./db');
const settings = require('./settings');
const mail = require('./mail');
const { checkEmail } = require('./email');

const VALID_DAYS = 30;
const hash = (t) => crypto.createHash('sha256').update(String(t)).digest('hex');

function fail(message, status = 400, code) {
  return Object.assign(new Error(message), { status, ...(code ? { code } : {}) });
}

// Wie kommt jemand ohne Konto zu einem? 'register' über die Registrierung, 'login' über die erste Anmeldung bei einem Anmeldedienst, null gar nicht.
async function wayIn(s) {
  if (s.auth.localLogin === 'all' && s.general.registration !== 'closed') return 'register';
  // SCIM legt Konten auch dann an, wenn die Anmeldung selbst keine anlegt
  return (s.auth.provision !== 'off' || s.scim?.enabled) && (await settings.ssoConfigured()) ? 'login' : null;
}

// Darf an diese Adresse eingeladen werden? Die Regeln der Registrierung gelten auch hier. Liefert den Weg zum Konto.
async function assertPossible(email) {
  const s = await settings.get();
  if (!(await settings.mailConfigured())) throw fail('Einladungen per E-Mail sind erst möglich, wenn ein Administrator den E-Mail-Versand eingerichtet hat.');
  const way = await wayIn(s);
  if (!way) throw fail('Die Registrierung ist geschlossen. Neue Konten kann nur ein Administrator anlegen.', 403);
  checkEmail(email, s.security);
  return way;
}

// target: { boardId } oder { teamId }; mailText: { subject, title, paragraphs, signIn }. signIn: Absätze, wenn das Konto beim Anmelden entsteht
async function create({ email, target, role, inviter, baseUrl, mailText }) {
  const way = await assertPossible(email);
  const token = crypto.randomBytes(32).toString('base64url');
  // Erst verschicken, dann eintragen: Scheitert der Versand, gilt eine frühere Einladung mit ihrem Link weiter
  try {
    // Hinter #: So steht die Kennung in keinem Protokoll
    if (way === 'login') await mail.send(email, mailText.subject, mailText.title, mailText.signIn, { label: 'Jetzt anmelden', url: `${baseUrl}/login` });
    else await mail.send(email, mailText.subject, mailText.title, mailText.paragraphs, { label: 'Jetzt registrieren', url: `${baseUrl}/register#invite=${token}` });
  } catch (e) {
    log.error('Einladungsmail fehlgeschlagen', { userId: inviter.id, err: e });
    throw fail('Die Einladung konnte nicht verschickt werden. Bitte versuche es später erneut.', 422);
  }
  const conflict = target.boardId ? '(board_id, email) WHERE board_id IS NOT NULL' : '(team_id, email) WHERE team_id IS NOT NULL';
  await db.query(
    `INSERT INTO pending_invites (email, board_id, team_id, role, invited_by, token_hash, expires_at)
     VALUES ($1, $2, $3, $4, $5, $6, now() + make_interval(days => $7))
     ON CONFLICT ${conflict} DO UPDATE SET role = EXCLUDED.role, invited_by = EXCLUDED.invited_by, token_hash = EXCLUDED.token_hash,
       expires_at = EXCLUDED.expires_at, created_at = now()`,
    [email, target.boardId || null, target.teamId || null, role, inviter.id, hash(token), VALID_DAYS]);
  log.info('Einladung an neue Adresse verschickt', { userId: inviter.id, boardId: target.boardId, teamId: target.teamId });
}

// Angaben für die Registrierungsseite; der Token ist das Geheimnis
async function info(token) {
  const r = await db.one(
    `SELECT p.id, p.email, p.board_id, p.team_id, p.invited_by, b.name AS board_name, t.name AS team_name, COALESCE(u.display_name, u.username) AS inviter
       FROM pending_invites p
       LEFT JOIN boards b ON b.id = p.board_id
       LEFT JOIN teams t ON t.id = p.team_id
       LEFT JOIN users u ON u.id = p.invited_by
      WHERE p.token_hash = $1 AND p.expires_at > now()`, [hash(token)]);
  return r && (await stands(r)) ? { email: r.email, kind: r.board_id ? 'board' : 'team', name: r.board_name || r.team_name || '', inviter: r.inviter || '' } : null;
}

// Gilt die Einladung noch? Sie reicht nur so weit wie das Recht der einladenden Person: Wer das Board oder Team nicht mehr verwaltet, holt auch niemanden
// mehr hinein.
async function stands(p) {
  if (p.team_id) return !!(await db.one(`SELECT 1 FROM pending_invites l WHERE l.id = $1 AND ${require('./teams').STANDS}`, [p.id]));
  const by = p.invited_by && await db.one(`SELECT * FROM users WHERE id = $1 AND status = 'active'`, [p.invited_by]);
  if (!by) return false;
  const boards = require('./boards');
  const { board, role } = await boards.access(p.board_id, by);
  return !!board && boards.canManage(board, by, role);
}

// Registrierung über den Link: Team-Einladung gilt als angenommen; liefert, ob der Link zur Adresse passt
async function accept(token, email) {
  const r = await db.one('SELECT * FROM pending_invites WHERE token_hash = $1 AND email = $2 AND expires_at > now()', [hash(token), email]);
  if (!r || !(await stands(r))) return false;
  return !!(await db.one('UPDATE pending_invites SET accepted = true WHERE id = $1 RETURNING id', [r.id]));
}

// Einlösen, sobald die Adresse bestätigt ist (Registrierung, Bestätigung, geänderte Adresse, Anmeldung)
async function claim(user) {
  if (!user || !user.email || !user.email_verified_at || user.role === 'guest') return 0;
  const email = String(user.email).toLowerCase();
  const rows = (await db.query('SELECT * FROM pending_invites WHERE email = $1 AND expires_at > now()', [email])).rows;
  let done = 0;
  for (const p of rows) {
    // Boards im Papierkorb können zurückkommen: Die Einladung wartet so lange
    if (p.board_id && (await db.one('SELECT 1 FROM boards WHERE id = $1 AND deleted_at IS NOT NULL', [p.board_id]))) continue;
    if (!(await stands(p))) {
      await db.query('DELETE FROM pending_invites WHERE id = $1', [p.id]);
      log.info('Einladung verworfen: Die einladende Person verwaltet das Ziel nicht mehr', { userId: user.id, boardId: p.board_id, teamId: p.team_id });
      continue;
    }
    done++;
    if (p.board_id) {
      const added = await db.query(
        `INSERT INTO board_members (board_id, user_id, role)
         SELECT $1, $2, $3 FROM boards WHERE id = $1 AND owner_id IS DISTINCT FROM $2 ON CONFLICT DO NOTHING`, [p.board_id, user.id, p.role]);
      const by = added.rowCount && p.invited_by ? await db.one('SELECT * FROM users WHERE id = $1', [p.invited_by]) : null;
      const board = by ? await db.one('SELECT name FROM boards WHERE id = $1', [p.board_id]) : null;
      if (board) await require('./notify').boardShared({ target: user, actor: by, boardId: p.board_id, boardName: board.name });
    } else if (p.accepted) {
      await db.query('INSERT INTO team_members (team_id, user_id, role) VALUES ($1, $2, $3) ON CONFLICT DO NOTHING', [p.team_id, user.id, p.role]);
      await db.query('DELETE FROM team_left WHERE team_id = $1 AND user_id = $2', [p.team_id, user.id]);
    } else {
      // Registrierung ohne den Link: wie jede Team-Einladung erst nach Annahme
      const team = await db.one('SELECT * FROM teams WHERE id = $1', [p.team_id]);
      const by = p.invited_by ? await db.one('SELECT * FROM users WHERE id = $1', [p.invited_by]) : null;
      const member = await db.one('SELECT 1 AS x FROM team_members WHERE team_id = $1 AND user_id = $2', [p.team_id, user.id]);
      if (team && by && !member) {
        const row = await db.one(`INSERT INTO team_invitations (team_id, user_id, role, invited_by) VALUES ($1, $2, $3, $4) ON CONFLICT DO NOTHING RETURNING user_id`, [p.team_id, user.id, p.role, by.id]);
        if (row) await require('./notify').teamInvite({ target: user, actor: by, team, origin: null });
      }
    }
    await db.query('DELETE FROM pending_invites WHERE id = $1', [p.id]);
  }
  if (done) log.info('Einladungen eingelöst', { userId: user.id, count: done });
  return done;
}

const pub = (r) => ({ id: String(r.id), email: r.email, role: r.role, createdAt: new Date(r.created_at).getTime(), expiresAt: new Date(r.expires_at).getTime() });

// target.inviterId: nur Einladungen dieser Person (wer als Bearbeitende verwaltet, sieht fremde Adressen nicht)
async function listFor(target) {
  const rows = (await db.query(`SELECT * FROM pending_invites WHERE ${target.boardId ? 'board_id' : 'team_id'} = $1 AND ($2::bigint IS NULL OR invited_by = $2) AND expires_at > now() ORDER BY created_at`, [target.boardId || target.teamId, target.inviterId || null])).rows;
  return rows.map(pub);
}

async function revoke(target, id) {
  if (!/^\d{1,18}$/.test(String(id))) throw fail('Einladung nicht gefunden.', 404);
  const r = await db.one(`DELETE FROM pending_invites WHERE id = $1 AND ${target.boardId ? 'board_id' : 'team_id'} = $2 AND ($3::bigint IS NULL OR invited_by = $3) RETURNING id`, [id, target.boardId || target.teamId, target.inviterId || null]);
  if (!r) throw fail('Einladung nicht gefunden.', 404);
}

async function cleanup() {
  await db.query('DELETE FROM pending_invites WHERE expires_at < now() OR invited_by IS NULL'); // abgelaufen oder von einem gelöschten Konto: siehe stands
  // Einladungen gelöschter Konten; sonst räumt teams.revokeStaleLinks sofort auf
  await db.query(`WITH gone AS (DELETE FROM team_invitations l WHERE NOT ${require('./teams').STANDS} RETURNING l.team_id, l.user_id)
    DELETE FROM notifications n USING gone WHERE n.user_id = gone.user_id AND n.team_id = gone.team_id AND n.kind = 'team_invite'`);
}

module.exports = { create, info, accept, claim, listFor, revoke, cleanup, fail };
