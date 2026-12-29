'use strict';
// Ankündigungen der Administration, zum Beispiel Wartungsfenster: für alle oder einzelne Teams, mit Beginn und Ende. Sie erscheinen auf der Übersicht und auf
// offenen Boards. Wer eine ausblendet, sieht sie auf keinem Gerät mehr, bis sich ihr Text, ihre Wichtigkeit oder ihr Knopf ändert.
const db = require('./db');
const audit = require('./audit');
const boards = require('./boards');
const { plain, visible, cleanHelpUrl } = require('./branding');
const { HttpError } = require('./http');
const { byName } = require('./collate');

const LEVELS = ['info', 'warn', 'urgent'];
const MAX_TEXT = 1000, MAX_LINES = 10, MAX_LABEL = 40, MAX_TEAMS = 200, MAX_DAYS = 366, KEEP = 200, SHOW = 5;
const DAY = 86400000;

const bad = (text) => new HttpError(400, text);
const stateOf = (a, now = Date.now()) => (a.draft ? 'draft' : new Date(a.ends_at) <= now ? 'ended' : new Date(a.starts_at) > now ? 'planned' : 'active');

function moment(v, missing) {
  const t = typeof v === 'string' && /^\d{4}-\d\d-\d\dT[\d:.]+Z$/.test(v) ? Date.parse(v) : NaN;
  if (Number.isNaN(t)) throw bad(missing);
  return new Date(t);
}

function clean(body) {
  const text = visible(plain(typeof body.text === 'string' ? body.text.slice(0, 20000) : '').trim());
  if (!text) throw bad('Bitte gib einen Text ein.');
  if ([...text].length > MAX_TEXT || text.split('\n').length > MAX_LINES) throw bad('Eine Ankündigung darf höchstens 1000 Zeichen und 10 Zeilen haben.');
  if (!LEVELS.includes(body.level)) throw bad('Ungültige Einstellung.');
  const url = cleanHelpUrl(typeof body.linkUrl === 'string' ? body.linkUrl : '');
  if (url === null) throw bad('Die Adresse des Knopfes muss mit http:// oder https:// beginnen und darf keine Zugangsdaten enthalten.');
  const label = visible(plain(typeof body.linkLabel === 'string' ? body.linkLabel.slice(0, 1000) : '').replace(/\s+/g, ' ').trim());
  if ([...label].length > MAX_LABEL) throw bad('Die Beschriftung des Knopfes darf höchstens 40 Zeichen haben.');
  if (url && !label) throw bad('Bitte gib dem Knopf eine Beschriftung.');
  const starts = body.startsAt ? moment(body.startsAt, 'Der Beginn ist ungültig.') : new Date(), ends = moment(body.endsAt, 'Das Ende fehlt oder ist ungültig.');
  if (ends <= starts) throw bad('Das Ende muss nach dem Beginn liegen.');
  if (ends - starts > MAX_DAYS * DAY) throw bad('Eine Ankündigung läuft höchstens ein Jahr.');
  const all = body.forAll === true;
  const teams = all ? [] : [...new Set((Array.isArray(body.teamIds) ? body.teamIds : []).map(String))];
  if (!all && !teams.length) throw bad('Bitte wähle mindestens ein Team oder alle Personen.');
  if (teams.length > MAX_TEAMS || !teams.every((t) => /^\d{1,18}$/.test(t))) throw bad('Ungültige Auswahl der Teams.');
  return { text, level: body.level, url, label: url ? label : '', starts, ends, all, teams, draft: body.draft === true };
}

async function setTeams(c, id, teams) {
  await c.query('DELETE FROM announcement_teams WHERE announcement_id = $1', [id]);
  if (!teams.length) return;
  const n = (await c.query('INSERT INTO announcement_teams (announcement_id, team_id) SELECT $1, t.id FROM teams t WHERE t.id = ANY($2::bigint[])', [id, teams])).rowCount;
  if (n !== teams.length) throw new HttpError(409, 'Mindestens eines der Teams gibt es nicht mehr. Bitte lade die Seite neu.');
}

const changed = () => boards.tellAll({ type: 'announcements' });
const note = (req, admin, id, action, v) => audit.log(req, 'announcement_changed', { actorId: admin.id, details: { id: String(id), action, ...(v ? { draft: v.draft, from: v.starts.toISOString(), to: v.ends.toISOString(), teams: v.all ? 'all' : v.teams } : {}) } });

async function create(req, admin, body) {
  const v = clean(body);
  const id = await db.tx(async (c) => {
    const row = (await c.query(`INSERT INTO announcements (text, level, link_url, link_label, starts_at, ends_at, for_all, draft, created_by) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9) RETURNING id`,
      [v.text, v.level, v.url, v.label, v.starts, v.ends, v.all, v.draft, admin.id])).rows[0];
    await setTeams(c, row.id, v.teams);
    // Der Verlauf bleibt überschaubar: Die ältesten beendeten entfallen
    await c.query('DELETE FROM announcements WHERE NOT draft AND ends_at < now() AND id NOT IN (SELECT id FROM announcements ORDER BY id DESC LIMIT $1)', [KEEP]);
    return String(row.id);
  });
  note(req, admin, id, 'created', v);
  if (!v.draft) changed();
  return id;
}

const known = (id) => {
  if (!/^\d{1,18}$/.test(String(id))) throw new HttpError(404, 'Diese Ankündigung gibt es nicht mehr.');
  return id;
};

async function update(req, admin, id, body) {
  known(id);
  const v = clean(body);
  await db.tx(async (c) => {
    const was = (await c.query('SELECT * FROM announcements WHERE id = $1 FOR UPDATE', [id])).rows[0];
    if (!was) known('');
    await c.query('UPDATE announcements SET text = $2, level = $3, link_url = $4, link_label = $5, starts_at = $6, ends_at = $7, for_all = $8, draft = $9, updated_at = now() WHERE id = $1',
      [id, v.text, v.level, v.url, v.label, v.starts, v.ends, v.all, v.draft]);
    await setTeams(c, id, v.teams);
    // Etwas Neues steht darin: Auch wer sie ausgeblendet hat, soll es erfahren
    if (was.text !== v.text || was.level !== v.level || was.link_url !== v.url || was.link_label !== v.label) await c.query('DELETE FROM announcement_seen WHERE announcement_id = $1', [id]);
  });
  note(req, admin, id, 'updated', v);
  changed();
}

async function end(req, admin, id) {
  const row = await db.one('UPDATE announcements SET ends_at = now(), starts_at = LEAST(starts_at, now()), updated_at = now() WHERE id = $1 AND NOT draft AND ends_at > now() RETURNING id', [known(id)]);
  if (!row) throw new HttpError(409, 'Diese Ankündigung läuft nicht mehr.');
  note(req, admin, id, 'ended');
  changed();
}

async function remove(req, admin, id) {
  if (!(await db.one('DELETE FROM announcements WHERE id = $1 RETURNING id', [known(id)]))) known('');
  note(req, admin, id, 'deleted');
  changed();
}

async function overview() {
  const rows = (await db.query(
    `SELECT a.*, COALESCE(u.display_name, u.username) AS author, (SELECT count(*)::int FROM announcement_seen s WHERE s.announcement_id = a.id) AS seen,
            ARRAY(SELECT t.team_id::text FROM announcement_teams t WHERE t.announcement_id = a.id) AS teams
       FROM announcements a LEFT JOIN users u ON u.id = a.created_by ORDER BY a.id DESC LIMIT 500`)).rows;
  const teams = (await db.query(`SELECT t.id, t.name FROM teams t ORDER BY ${byName('t.name')}, t.id LIMIT 2000`)).rows;
  return {
    teams: teams.map((t) => ({ id: String(t.id), name: t.name })),
    items: rows.map((a) => ({
      id: String(a.id), text: a.text, level: a.level, linkUrl: a.link_url, linkLabel: a.link_label, startsAt: a.starts_at, endsAt: a.ends_at, forAll: a.for_all, teamIds: a.teams, draft: a.draft,
      state: stateOf(a), author: a.author || '', seen: a.seen,
    })),
  };
}

// Für wen gilt sie? Gäste gehören keinem Team an und sehen nur, was für alle ist.
const REACHES = `NOT a.draft AND a.starts_at <= now() AND a.ends_at > now()
  AND (a.for_all OR EXISTS (SELECT 1 FROM announcement_teams t JOIN team_members m ON m.team_id = t.team_id WHERE t.announcement_id = a.id AND m.user_id = $1))`;

// Kennzeichnet den Inhalt: Ausgeblendet wird nur, was die Person gesehen hat. Dieselben Felder wie in update.
const MARK = 'md5(jsonb_build_array(a.text, a.level, a.link_url, a.link_label)::text)';

async function activeFor(user) {
  const rows = (await db.query(
    `SELECT a.id, a.text, a.level, a.link_url, a.link_label, a.ends_at, ${MARK} AS mark FROM announcements a
      WHERE ${REACHES} AND NOT EXISTS (SELECT 1 FROM announcement_seen s WHERE s.announcement_id = a.id AND s.user_id = $1)
      ORDER BY array_position(ARRAY['urgent', 'warn', 'info'], a.level), a.starts_at DESC, a.id DESC LIMIT ${SHOW}`, [user.id])).rows;
  return rows.map((a) => ({ id: String(a.id), text: a.text, level: a.level, endsAt: a.ends_at, mark: a.mark, ...(a.link_url ? { link: { url: a.link_url, label: a.link_label } } : {}) }));
}

// Eine, die die Person nicht sehen kann, wird still übergangen: Die Antwort verriete sonst, dass es sie gibt. Ebenso eine inzwischen geänderte.
// Die Sperre wartet eine gleichzeitige Änderung ab, danach gilt die Bedingung für den neuen Inhalt.
async function dismiss(user, id, mark) {
  if (typeof mark !== 'string') throw bad('Ungültige Anfrage.');
  await db.query(`INSERT INTO announcement_seen (announcement_id, user_id) SELECT a.id, $1 FROM announcements a WHERE a.id = $2 AND ${MARK} = $3 AND ${REACHES} FOR SHARE OF a ON CONFLICT DO NOTHING`, [user.id, known(id), mark]);
}

module.exports = { create, update, end, remove, overview, activeFor, dismiss, clean, stateOf };
