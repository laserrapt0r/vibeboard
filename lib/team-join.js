'use strict';
// Zwei Wege in ein Team neben der persönlichen Einladung: die bestätigte E-Mail-Domain und der Einladungslink.
// Beide vergeben die einfache Mitgliedsrolle. Hat die Verwaltung die Person als extern eingeladen, bleibt es dabei; eine bestehende
// Mitgliedschaft ändern sie nie.
const crypto = require('crypto');
const net = require('net');
const { domainToASCII, domainToUnicode } = require('url');
const db = require('./db');
const { byName } = require('./collate');
const auth = require('./auth');
const audit = require('./audit');
const settings = require('./settings');
const teams = require('./teams');
const { isDisposable } = require('./email');
const log = require('./log').child('teams');
const { HttpError } = require('./http');

// SQL: Rolle beim Beitritt ohne persönliche Annahme. team, uid: Ausdrücke
const JOIN_ROLE = (team, uid) => `CASE WHEN EXISTS (SELECT 1 FROM team_invitations i WHERE i.team_id = ${team} AND i.user_id = ${uid} AND i.role = 'external')
  OR EXISTS (SELECT 1 FROM pending_invites p JOIN users pu ON pu.id = ${uid} AND lower(pu.email) = p.email WHERE p.team_id = ${team} AND p.role = 'external' AND p.expires_at > now()) THEN 'external' ELSE 'member' END`;

/* ---------------- E-Mail-Domains ---------------- */

const MAX_PER_TEAM = 50, MAX_DOMAINS = 500; // stehen auch in den Meldungen dazu
// Anbieter, bei denen sich jede Person eine Adresse holen kann. Nicht vollständig: Die Liste löst nur eine Rückfrage aus.
const PUBLIC = new Set(`gmail.com googlemail.com outlook.com outlook.de outlook.fr outlook.es hotmail.com hotmail.de hotmail.fr hotmail.es hotmail.it hotmail.co.uk
  live.com live.de live.fr live.nl live.co.uk msn.com passport.com yahoo.com yahoo.de yahoo.fr yahoo.es yahoo.it yahoo.co.uk yahoo.co.jp yahoo.com.br yahoo.co.in
  ymail.com rocketmail.com aol.com aol.de aim.com icloud.com me.com mac.com gmx.de gmx.net gmx.at gmx.ch gmx.com gmx.org gmx.eu web.de email.de mail.de freenet.de
  t-online.de magenta.de arcor.de online.de vodafone.de posteo.de posteo.net mailbox.org proton.me protonmail.com protonmail.ch pm.me tuta.com tuta.io tutanota.com
  tutanota.de tutamail.com keemail.me fastmail.com fastmail.fm hey.com zoho.com zohomail.eu mail.com email.com usa.com inbox.com hushmail.com runbox.com
  mail.ru inbox.ru list.ru bk.ru yandex.ru yandex.com ya.ru rambler.ru qq.com foxmail.com 163.com 126.com sina.com naver.com daum.net hanmail.net
  orange.fr wanadoo.fr free.fr laposte.net sfr.fr bbox.fr neuf.fr libero.it virgilio.it tiscali.it alice.it tin.it telefonica.net terra.es
  bluewin.ch hispeed.ch sunrise.ch a1.net aon.at chello.at utanet.at btinternet.com sky.com virginmedia.com ntlworld.com talktalk.net
  comcast.net verizon.net att.net sbcglobal.net bellsouth.net cox.net charter.net earthlink.net shaw.ca rogers.com sympatico.ca bigpond.com optusnet.com.au
  uol.com.br bol.com.br terra.com.br seznam.cz wp.pl o2.pl onet.pl interia.pl abv.bg ukr.net kpnmail.nl ziggo.nl xs4all.nl telenet.be skynet.be
  duck.com privaterelay.appleid.com users.noreply.github.com simplelogin.com anonaddy.com rediffmail.com`.split(/\s+/));

// Schreibweise, in der Domains verglichen werden: klein und als Punycode. null = keine gültige Domain (auch IP-Adressen und Platzhalter).
function cleanDomain(v) {
  if (typeof v !== 'string' || v.length > 300) return null;
  const raw = v.normalize('NFKC').trim().replace(/^@/, '');
  if (!raw || /[\s/\\:?#@%*[\]]/.test(raw)) return null;
  const d = domainToASCII(raw).toLowerCase();
  if (!d || d.length > 253 || net.isIP(d)) return null;
  const labels = d.split('.');
  if (labels.length < 2 || !labels.every((l) => /^[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?$/.test(l)) || /^\d+$/.test(labels.at(-1))) return null;
  return d;
}

// Domain einer gespeicherten Adresse; nur bei genau einem @ und nur, wenn sie schon in Normalform dasteht (Punycode oder Unicode, Groß- und
// Kleinschreibung egal). Unsichtbare Zeichen, volle Breite oder Leerraum würden beim Bereinigen sonst zur Domain der Firma, obwohl die Post
// an diese Adresse womöglich anders zugestellt wird.
function domainOf(email) {
  const parts = String(email || '').split('@');
  if (parts.length !== 2 || !parts[0]) return null;
  const given = parts[1].toLowerCase(), d = cleanDomain(parts[1]);
  return d && (given === d || given === domainToUnicode(d)) ? d : null;
}

const publicDomain = (r) => ({ teamId: String(r.team_id), team: r.team, domain: r.domain, publicProvider: PUBLIC.has(r.domain), createdAt: new Date(r.created_at).getTime() });

// Für die Administration: alle Zuordnungen und die Teams, die zur Auswahl stehen
async function listDomains() {
  const rows = (await db.query(`SELECT d.*, t.name AS team FROM team_domains d JOIN teams t ON t.id = d.team_id ORDER BY ${byName('t.name')}, d.team_id, d.domain LIMIT ${MAX_DOMAINS}`)).rows;
  const all = (await db.query(`SELECT t.id, t.name, (SELECT count(*)::int FROM team_members m WHERE m.team_id = t.id) AS members FROM teams t ORDER BY ${byName('t.name')}, t.id LIMIT 2000`)).rows;
  return { domains: rows.map(publicDomain), teams: all.map((t) => ({ id: String(t.id), name: t.name, members: t.members })) };
}

const domainsOf = async (teamId) => (await db.query(`SELECT domain FROM team_domains WHERE team_id = $1 ORDER BY domain LIMIT ${MAX_PER_TEAM}`, [teamId])).rows.map((r) => r.domain);

async function addDomain(user, { teamId, domain, allowPublic }) {
  if (!/^\d{1,18}$/.test(String(teamId))) throw new HttpError(404, 'Team nicht gefunden.');
  const d = cleanDomain(domain);
  if (!d) throw new HttpError(400, 'Bitte gib eine gültige Domain an, zum Beispiel firma.example. Platzhalter sind nicht möglich.');
  if (isDisposable(d)) throw new HttpError(400, 'Anbieter für Wegwerf-Adressen lassen sich keinem Team zuordnen.');
  if (PUBLIC.has(d) && allowPublic !== true) throw new HttpError(409, 'Bei diesem Anbieter kann sich jede Person eine Adresse einrichten und käme damit in das Team.', 'public_domain');
  await db.tx(async (c) => {
    if (!(await c.query('SELECT 1 FROM teams WHERE id = $1 FOR KEY SHARE', [teamId])).rows[0]) throw new HttpError(404, 'Team nicht gefunden.');
    await c.query('LOCK TABLE team_domains IN SHARE ROW EXCLUSIVE MODE'); // gleichzeitige Anfragen kommen nicht über die Grenzen
    const n = (await c.query('SELECT count(*)::int AS total, count(*) FILTER (WHERE team_id = $1)::int AS team, count(*) FILTER (WHERE team_id = $1 AND domain = $2)::int AS same FROM team_domains', [teamId, d])).rows[0];
    if (n.same) throw new HttpError(409, 'Diese Domain ist dem Team bereits zugeordnet.');
    if (n.team >= MAX_PER_TEAM) throw new HttpError(409, 'Je Team sind höchstens 50 Domains möglich.');
    if (n.total >= MAX_DOMAINS) throw new HttpError(409, 'Insgesamt sind höchstens 500 Domains möglich.');
    await c.query('INSERT INTO team_domains (team_id, domain, created_by) VALUES ($1, $2, $3)', [teamId, d, user.id]);
  });
  return d;
}

async function removeDomain(teamId, domain) {
  const d = cleanDomain(domain);
  const row = d && /^\d{1,18}$/.test(String(teamId)) && await db.one('DELETE FROM team_domains WHERE team_id = $1 AND domain = $2 RETURNING domain', [teamId, d]);
  if (!row) throw new HttpError(404, 'Diese Zuordnung gibt es nicht mehr.');
  return d;
}

// Bei jeder neuen Sitzung und nach einer bestätigten Adressänderung. Nur aktive Konten mit bestätigter Adresse; wer ausgetreten ist oder
// entfernt wurde, bleibt draußen. Wirft nie: Eine Anmeldung darf daran nicht scheitern.
async function autoJoin(userId, req = null) {
  try {
    if (!(await db.one('SELECT 1 AS x FROM team_domains LIMIT 1'))) return [];
    const joined = await db.tx(async (c) => {
      // Vor dem Lesen: Ein gleichzeitiges Entfernen ist danach entweder schon vermerkt oder wartet auf diesen Beitritt
      await c.query('LOCK TABLE team_members IN ROW EXCLUSIVE MODE');
      const u = (await c.query(`SELECT id, email FROM users WHERE id = $1 AND status = 'active' AND role <> 'guest' AND email_verified_at IS NOT NULL FOR SHARE`, [userId])).rows[0];
      const domain = u && domainOf(u.email);
      if (!domain) return [];
      return (await c.query(
        `INSERT INTO team_members (team_id, user_id, role)
         SELECT d.team_id, $1, ${JOIN_ROLE('d.team_id', '$1')} FROM team_domains d
          WHERE d.domain = $2 AND NOT EXISTS (SELECT 1 FROM team_left l WHERE l.team_id = d.team_id AND l.user_id = $1)
         ON CONFLICT DO NOTHING RETURNING team_id`, [userId, domain])).rows.map((r) => String(r.team_id));
    });
    for (const teamId of joined) {
      audit.log(req, 'team_joined', { userId, details: { team: teamId, via: 'domain' } });
      await teams.refreshTeamBoards(teamId, userId);
    }
    return joined;
  } catch (e) {
    log.error('Automatischer Teambeitritt gescheitert', { userId, err: e });
    return [];
  }
}

/* ---------------- Einladungslink ---------------- */

const MAX_LINKS = 10; // steht auch in der Meldung dazu
const MAX_DAYS = 90, MAX_USES = 500;

// Ein Link gilt nur, solange die Person, die ihn erstellt hat, das Team noch verwalten darf
const VALID = `l.revoked_at IS NULL AND l.expires_at > now() AND l.uses < l.max_uses AND EXISTS (
  SELECT 1 FROM users x WHERE x.id = l.created_by AND ${teams.MAY_MANAGE})`;

const off = () => new HttpError(403, 'Einladungslinks für Teams sind in dieser Installation abgeschaltet.', 'team_links_off');
const invalid = () => new HttpError(404, 'Dieser Einladungslink ist ungültig, abgelaufen oder aufgebraucht.', 'team_link_gone');

async function assertOn() {
  if (!(await settings.get()).collab.teamLinks) throw off();
}
// Mit Sperre aus der Datenbank, nicht aus dem Zwischenspeicher: Ein gleichzeitiges Abschalten wartet entweder auf diese Transaktion und
// widerruft den Link gleich mit, oder es ist hier schon zu sehen.
async function assertOnLocked(c) {
  const row = (await c.query(`SELECT value FROM settings WHERE key = 'collab' FOR SHARE`)).rows[0];
  if (row?.value?.teamLinks !== true) throw off();
}

const publicLink = (l) => ({
  id: String(l.id), createdAt: new Date(l.created_at).getTime(), createdBy: l.creator || null, expiresAt: new Date(l.expires_at).getTime(),
  maxUses: l.max_uses, uses: l.uses, valid: l.valid,
});

async function listLinks(teamId, user) {
  await teams.requireMember(teamId, user, true);
  // Gültige zuerst: Davon gibt es höchstens MAX_LINKS, alte verdrängen sie also nie
  const rows = (await db.query(`SELECT l.*, u.display_name AS creator, (${VALID}) AS valid FROM team_links l LEFT JOIN users u ON u.id = l.created_by
    WHERE l.team_id = $1 AND l.revoked_at IS NULL ORDER BY valid DESC, l.created_at DESC LIMIT 50`, [teamId])).rows;
  return { enabled: (await settings.get()).collab.teamLinks, links: rows.map(publicLink) };
}

const whole = (v, def, max) => {
  if (v === undefined || v === null) return def;
  if (!Number.isInteger(v) || v < 1 || v > max) return null;
  return v;
};

// Liefert die Kennung im Klartext genau einmal (gespeichert wird nur der Hash)
async function createLink(teamId, user, { days, maxUses }) {
  await teams.requireMember(teamId, user, true);
  await assertOn();
  const d = whole(days, 7, MAX_DAYS), n = whole(maxUses, 25, MAX_USES);
  if (!d) throw new HttpError(400, 'Ein Einladungslink gilt 1 bis 90 Tage.');
  if (!n) throw new HttpError(400, 'Ein Einladungslink lässt 1 bis 500 Beitritte zu.');
  const token = crypto.randomBytes(24).toString('base64url');
  const row = await db.tx(async (c) => {
    await assertOnLocked(c);
    // Wird der Person das Recht gleichzeitig entzogen, ist das hier schon zu sehen, oder der Entzug wartet und widerruft diesen Link mit
    await c.query('LOCK TABLE team_members IN ROW EXCLUSIVE MODE');
    await c.query('SELECT 1 FROM teams WHERE id = $1 FOR NO KEY UPDATE', [teamId]);
    await c.query('SELECT 1 FROM users WHERE id = $1 FOR SHARE', [user.id]);
    if (!(await c.query(`SELECT 1 FROM users x, (SELECT $1::bigint AS team_id) l WHERE x.id = $2 AND ${teams.MAY_MANAGE}`, [teamId, user.id])).rows[0]) throw new HttpError(403, 'Nur Team-Verwaltende können das ändern.');
    return (await c.query(
      `INSERT INTO team_links (team_id, token_hash, created_by, expires_at, max_uses)
       SELECT $1, $2, $3, now() + make_interval(days => $4), $5
        WHERE (SELECT count(*) FROM team_links l WHERE l.team_id = $1 AND ${VALID}) < ${MAX_LINKS} RETURNING *`, [teamId, auth.sha256(token), user.id, d, n])).rows[0];
  });
  if (!row) throw new HttpError(409, 'Je Team sind höchstens 10 gültige Einladungslinks möglich.');
  return { token, link: publicLink({ ...row, creator: user.display_name, valid: true }) };
}

async function revokeLink(teamId, user, id) {
  await teams.requireMember(teamId, user, true);
  const row = /^\d{1,18}$/.test(String(id)) && await db.one('UPDATE team_links SET revoked_at = now() WHERE id = $1 AND team_id = $2 AND revoked_at IS NULL RETURNING id', [id, teamId]);
  if (!row) throw new HttpError(404, 'Diesen Einladungslink gibt es nicht mehr.');
}

// Die Administration schaltet Einladungslinks ab: Alte leben beim späteren Einschalten nicht wieder auf
async function revokeAll() {
  const n = (await db.query('UPDATE team_links SET revoked_at = now() WHERE revoked_at IS NULL')).rowCount;
  if (n) log.info('Einladungslinks für Teams abgeschaltet – alle widerrufen', { count: n });
}

const hashOf = (token) => (typeof token === 'string' && /^[\w-]{32}$/.test(token) ? auth.sha256(token) : null);
const limit = (user) => auth.rateLimit('team-link:' + user.id, 40, 10 * 60000);
const removedError = () => new HttpError(403, 'Du gehörst nicht mehr zu diesem Team. Zurück kommst du nur mit einer persönlichen Einladung.', 'team_removed');

// Was die angemeldete Person vor dem Beitritt sieht
async function linkInfo(user, token) {
  limit(user);
  await assertOn();
  const h = hashOf(token);
  const row = h && await db.one(
    `SELECT t.name, u.display_name AS creator, (SELECT count(*)::int FROM team_members m WHERE m.team_id = t.id AND m.role <> 'external') AS members,
            EXISTS (SELECT 1 FROM team_members m WHERE m.team_id = t.id AND m.user_id = $2) AS mine,
            EXISTS (SELECT 1 FROM team_left f WHERE f.team_id = t.id AND f.user_id = $2 AND f.removed) AS removed
       FROM team_links l JOIN teams t ON t.id = l.team_id LEFT JOIN users u ON u.id = l.created_by WHERE l.token_hash = $1 AND ${VALID}`, [h, user.id]);
  if (!row) throw invalid();
  if (row.removed && !row.mine) throw removedError();
  return { team: row.name, by: row.creator || '', members: row.members, member: row.mine };
}

async function joinByLink(user, token, req) {
  limit(user);
  const h = hashOf(token);
  if (!h) throw invalid();
  const done = await db.tx(async (c) => {
    await assertOnLocked(c);
    const found = (await c.query('SELECT id, team_id FROM team_links WHERE token_hash = $1', [h])).rows[0];
    if (!found) throw invalid();
    // Reihenfolge der Sperren wie beim Entfernen und beim Löschen eines Teams: erst Mitglieder und Team, dann der Link
    await c.query('LOCK TABLE team_members IN ROW EXCLUSIVE MODE');
    await c.query('SELECT 1 FROM teams WHERE id = $1 FOR KEY SHARE', [found.team_id]);
    await c.query('SELECT 1 FROM team_links WHERE id = $1 FOR UPDATE', [found.id]);
    if (!(await c.query(`SELECT 1 FROM team_links l WHERE l.id = $1 AND ${VALID}`, [found.id])).rows[0]) throw invalid();
    const teamId = String(found.team_id);
    if ((await c.query('SELECT 1 FROM team_members WHERE team_id = $1 AND user_id = $2', [teamId, user.id])).rows[0]) return { teamId, already: true };
    if ((await c.query('SELECT 1 FROM team_left WHERE team_id = $1 AND user_id = $2 AND removed', [teamId, user.id])).rows[0]) throw removedError();
    const added = await c.query(`INSERT INTO team_members (team_id, user_id, role) VALUES ($1, $2, ${JOIN_ROLE('$1', '$2')}) ON CONFLICT DO NOTHING`, [teamId, user.id]);
    if (!added.rowCount) return { teamId, already: true };
    await c.query('DELETE FROM team_left WHERE team_id = $1 AND user_id = $2', [teamId, user.id]);
    await c.query('UPDATE team_links SET uses = uses + 1 WHERE id = $1', [found.id]);
    return { teamId, already: false, link: String(found.id) };
  });
  if (!done.already) {
    audit.log(req, 'team_joined', { userId: user.id, details: { team: done.teamId, via: 'link', link: done.link } });
    await teams.refreshTeamBoards(done.teamId, user.id);
  }
  return { teamId: done.teamId, already: done.already };
}

const cleanup = () => db.query(`DELETE FROM team_links WHERE revoked_at < now() - interval '30 days' OR expires_at < now() - interval '30 days'`);

module.exports = { cleanDomain, domainOf, listDomains, domainsOf, addDomain, removeDomain, autoJoin, listLinks, createLink, revokeLink, revokeAll, linkInfo, joinByLink, cleanup };
