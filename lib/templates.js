'use strict';
// Eigene Vorlagen: ein Board (oder Teile davon) als persönliche oder Team-Vorlage speichern
const db = require('./db');
const uploads = require('./uploads');
const boards = require('./boards');
const { plainText } = require('./plain-text');
const { sanitizeElement, withoutCardFiles } = require('./sanitize');
const { WITHHELD, closed } = require('./public-content');
const docBody = require('./doc-body');

const MAX_BYTES = 10 * 1024 * 1024;
const MAX_PER_OWNER = 100;
const MAX_ELEMENTS = 5000; // steht auch in der Meldung dazu
const MAX_FEATURED = 12; // steht auch in der Meldung dazu
const LANGS = new Set(['', 'de', 'en', 'es', 'fr']);
// Kommentare (Gespräche mit Autorschaft) und Dateianhänge (gehören zu einem Board) wandern nicht in Vorlagen
const SKIP_TYPES = new Set(['comment', 'file']);
// Angaben zu Personen, Sperren, Freigaben und Verweise auf das Herkunfts-Board gehören nicht in eine Vorlage. Der Inhalt von Dokumenten kommt mit (body),
// ebenso, an welchem Element der Vorlage ein Klebepunkt haftet.
const withoutPeople = (el) => Object.fromEntries(Object.entries(el).filter(([k]) => !WITHHELD.includes(k) || (k === 'anchor' && el.glue)));
// Vorlagen von vor 4.55.4 können solche Angaben noch enthalten. Nur dann wird ihr Text umgewandelt, sonst geht er hinaus, wie er ist.
const ANY_WITHHELD = new RegExp(`"(?:${WITHHELD.filter((k) => k !== 'anchor').join('|')})": ?`);
const cleaned = (data) => (ANY_WITHHELD.test(data) ? JSON.stringify(JSON.parse(data).map(withoutPeople)) : data);

function fail(message, status = 400) {
  return Object.assign(new Error(message), { status });
}

const checkId = (id) => {
  if (!/^\d{1,18}$/.test(String(id))) throw fail('Vorlage nicht gefunden.', 404);
};

async function teamRole(teamId, userId) {
  const r = await db.one('SELECT role FROM team_members WHERE team_id = $1 AND user_id = $2', [teamId, userId]);
  return r && r.role;
}

function pub(r, user) {
  return {
    id: String(r.id), name: r.name, description: r.description, icon: r.icon,
    scope: r.org ? 'org' : r.team_id ? 'team' : 'personal', teamId: r.team_id ? String(r.team_id) : null, teamName: r.team_name || null,
    by: r.by_name || '', createdAt: new Date(r.created_at).getTime(), elementCount: Number(r.n || 0),
    lang: r.lang, tags: r.tags, featured: !!(r.org && r.featured),
    canDelete: r.org ? user.role === 'admin' : r.my_team_role === 'external' ? false : String(r.created_by) === String(user.id) || String(r.owner_id) === String(user.id) || r.my_team_role === 'admin',
  };
}

async function list(user) {
  const rows = (await db.query(
    `SELECT t.id, t.name, t.description, t.icon, t.lang, t.tags, t.featured, t.owner_id, t.team_id, t.org, t.created_by, t.created_at, tm.name AS team_name,
            COALESCE(u.display_name, u.username) AS by_name, t.element_count AS n, m.role AS my_team_role
       FROM user_templates t
       LEFT JOIN teams tm ON tm.id = t.team_id
       LEFT JOIN users u ON u.id = t.created_by
       LEFT JOIN team_members m ON m.team_id = t.team_id AND m.user_id = $1
      WHERE t.owner_id = $1 OR m.user_id IS NOT NULL OR t.org
      ORDER BY t.org DESC, (t.org AND t.featured) DESC, t.created_at DESC LIMIT 500`, [user.id])).rows;
  return rows.map((r) => pub(r, user));
}

/** Eine Vorlage als fertiger JSON-Text: Ihr Inhalt kann 10 MB groß sein und geht möglichst unverändert hinaus */
async function getText(user, id) {
  checkId(id);
  const r = await db.one(
    `SELECT t.id, t.name, t.description, t.icon, t.lang, t.tags, t.featured, t.owner_id, t.team_id, t.org, t.created_by, t.created_at, t.element_count AS n, t.data::text AS data, m.role AS my_team_role
       FROM user_templates t LEFT JOIN team_members m ON m.team_id = t.team_id AND m.user_id = $2
      WHERE t.id = $1 AND (t.owner_id = $2 OR m.user_id IS NOT NULL OR t.org)`, [id, user.id]);
  if (!r) throw fail('Vorlage nicht gefunden.', 404);
  return `${JSON.stringify(pub(r, user)).slice(0, -1)},"elements":${cleaned(r.data)}}`;
}

// Angaben zur Vorlage; nur die genannten Felder
function about(body) {
  const out = {};
  if (body.name !== undefined) {
    out.name = plainText(body.name, 80);
    if (!out.name) throw fail('Bitte gib der Vorlage einen Namen.');
  }
  if (body.description !== undefined) out.description = plainText(body.description, 200);
  if (body.icon !== undefined) out.icon = plainText(body.icon, 2) || '⭐';
  if (body.lang !== undefined) {
    if (!LANGS.has(body.lang)) throw fail('Unbekannte Sprache.');
    out.lang = body.lang;
  }
  if (body.tags !== undefined) out.tags = boards.cleanTags(body.tags);
  return out;
}

// Beim Einlesen eines Pakets (template-package.js): Platz für more persönliche Vorlagen, und eine schon geprüfte ablegen
async function assertRoom(c, ownerId, more) {
  const n = Number((await c.query('SELECT count(*) AS n FROM user_templates WHERE owner_id = $1', [ownerId])).rows[0].n);
  if (n + more > MAX_PER_OWNER) throw fail(`Es sind höchstens ${MAX_PER_OWNER} Vorlagen möglich. Bitte lösche ältere.`);
}
const insertPersonal = (c, ownerId, { name, description, icon, lang, tags }, data) => c.query('INSERT INTO user_templates (name, description, icon, owner_id, data, created_by, lang, tags) VALUES ($1, $2, $3, $4, $5, $4, $6, $7)',
  [name, description, icon, ownerId, data, lang, tags]);

async function create(user, body) {
  const { name, description = '', icon = '⭐', lang = '', tags = [] } = about({ ...body, name: body.name ?? '' });
  let teamId = null;
  const org = body.org === true;
  // Zentrale Vorlagen sieht die ganze Installation: Die Entscheidung liegt bei der Administration
  if (org && user.role !== 'admin') throw fail('Zentrale Vorlagen legt die Administration an.', 403);
  if (!org && body.teamId) {
    if (!/^\d{1,18}$/.test(String(body.teamId))) throw fail('Team nicht gefunden.', 404);
    const mine = await teamRole(body.teamId, user.id);
    if (!mine) throw fail('Du bist nicht Mitglied dieses Teams.', 403);
    if (mine === 'external') throw fail('Als externes Mitglied kannst du im Team nichts ordnen oder verwalten.', 403);
    teamId = String(body.teamId);
  }
  const raw = Array.isArray(body.elements) ? body.elements : [];
  if (raw.length > MAX_ELEMENTS) throw fail('Eine Vorlage darf höchstens 5.000 Elemente enthalten.', 413);
  const valid = raw.map(sanitizeElement).filter(Boolean);
  const usable = valid.filter((e) => !SKIP_TYPES.has(e.type)).map((e) => withoutPeople(withoutCardFiles(e))), elements = closed(usable);
  if (!elements.length) throw fail('Die Vorlage enthält keine Elemente.');
  const tooBig = docBody.refusal(elements); // sonst ließe sie sich speichern, aber nicht verwenden
  if (tooBig) throw fail(tooBig, 413);
  const data = JSON.stringify(elements);
  if (data.length > MAX_BYTES) throw fail('Die Vorlage ist zu groß (höchstens 10 MB).', 413);
  const rejected = await uploads.checkElements(elements, { userId: user.id, kind: 'Vorlage' });
  if (rejected.length) throw fail(rejected[0].reason, 422);
  const count = org ? 'SELECT count(*) AS n FROM user_templates WHERE org AND $1::bigint IS NOT NULL' : teamId ? 'SELECT count(*) AS n FROM user_templates WHERE team_id = $1' : 'SELECT count(*) AS n FROM user_templates WHERE owner_id = $1';
  const row = await db.tx(async (c) => {
    await db.inTurn(c, org ? 'templates:org' : teamId ? `templates:team:${teamId}` : `templates:user:${user.id}`);
    if (Number((await c.query(count, [teamId || user.id])).rows[0].n) >= MAX_PER_OWNER) throw fail(`Es sind höchstens ${MAX_PER_OWNER} Vorlagen möglich. Bitte lösche ältere.`);
    return (await c.query(
    `INSERT INTO user_templates (name, description, icon, owner_id, team_id, data, created_by, org, lang, tags) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10) RETURNING id`,
    [name, description, icon, teamId || org ? null : user.id, teamId, data, user.id, org, lang, tags])).rows[0];
  });
  return { id: String(row.id), skipped: { invalid: raw.length - valid.length + usable.length - elements.length } };
}

// Ändern und löschen: wer sie angelegt hat, bei Team-Vorlagen auch die Team-Verwaltung, bei zentralen die Administration
async function assertMine(user, id, denied) {
  checkId(id);
  const r = await db.one('SELECT owner_id, team_id, created_by, org FROM user_templates WHERE id = $1', [id]);
  if (!r) throw fail('Vorlage nicht gefunden.', 404);
  if (r.org) {
    if (user.role !== 'admin') throw fail('Zentrale Vorlagen verwaltet die Administration.', 403);
    return r;
  }
  const own = String(r.owner_id) === String(user.id) || String(r.created_by) === String(user.id);
  const mine = r.team_id && (await teamRole(r.team_id, user.id));
  if (!(own && (!r.team_id || mine === 'member')) && mine !== 'admin') throw fail(denied, 403);
  return r;
}

// Name, Beschreibung, Symbol, Sprache und Schlagwörter; der Inhalt bleibt. Hervorheben geht nur bei zentralen Vorlagen.
async function update(user, id, body) {
  const r = await assertMine(user, id, 'Diese Vorlage kannst du nicht ändern.');
  const p = about(body);
  if (body.featured !== undefined && (typeof body.featured !== 'boolean' || !r.org)) throw fail('Hervorheben lassen sich nur zentrale Vorlagen.');
  await db.tx(async (c) => {
    if (body.featured) {
      await c.query('LOCK TABLE user_templates IN SHARE ROW EXCLUSIVE MODE');
      if (Number((await c.query('SELECT count(*) AS n FROM user_templates WHERE org AND featured AND id <> $1', [id])).rows[0].n) >= MAX_FEATURED) throw fail('Es lassen sich höchstens 12 Vorlagen hervorheben.', 409);
    }
    await c.query(`UPDATE user_templates SET name = COALESCE($2, name), description = COALESCE($3, description), icon = COALESCE($4, icon), lang = COALESCE($5, lang),
      tags = COALESCE($6::text[], tags), featured = COALESCE($7, featured) WHERE id = $1`, [id, p.name ?? null, p.description ?? null, p.icon ?? null, p.lang ?? null, p.tags ?? null, body.featured ?? null]);
  });
}

async function remove(user, id) {
  await assertMine(user, id, 'Diese Vorlage kannst du nicht löschen.');
  await db.query('DELETE FROM user_templates WHERE id = $1', [id]);
}

/* ---------------- Zuletzt verwendet ---------------- */

const MAX_RECENT = 12;
// Eingebaute Vorlagen haben sprechende Kennungen, eigene die Form „u<Zahl>“
const RECENT_ID = /^(?:u\d{1,18}|[a-z0-9][a-z0-9-]{0,47})$/;

async function recent(user) {
  const r = await db.one('SELECT recent_templates FROM users WHERE id = $1', [user.id]);
  return r ? r.recent_templates : [];
}

async function markUsed(user, id) {
  if (typeof id !== 'string' || !RECENT_ID.test(id)) throw fail('Vorlage nicht gefunden.', 404);
  await db.tx(async (c) => {
    const r = (await c.query('SELECT recent_templates FROM users WHERE id = $1 FOR NO KEY UPDATE', [user.id])).rows[0];
    if (!r) return;
    const next = [id, ...r.recent_templates.filter((x) => x !== id)].slice(0, MAX_RECENT);
    await c.query('UPDATE users SET recent_templates = $2 WHERE id = $1', [user.id, JSON.stringify(next)]);
  });
}

module.exports = { MAX_BYTES, about, assertRoom, insertPersonal, list, getText, create, update, remove, recent, markUsed };
