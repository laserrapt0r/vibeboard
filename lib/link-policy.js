'use strict';
// Vorgaben der Administration für Link-Freigaben: höchste erlaubte Stufe und Ablauf bei Nichtgebrauch.
// Gastlinks haben eigene Regeln (lib/guests.js).
const db = require('./db');
const boards = require('./boards');
const settings = require('./settings');
const audit = require('./audit');
const log = require('./log').child('link-policy');
const { HttpError } = require('./http');

const LEVELS = ['private', 'view', 'comment', 'edit'];
const TOUCH_MS = 60 * 60000; // so genau muss der Zeitpunkt der letzten Nutzung nicht sein

const above = (access, max) => LEVELS.indexOf(access) > LEVELS.indexOf(max);

async function assertAllowed(access) {
  if (above(access, (await settings.get()).collab.linkMax)) throw new HttpError(403, 'Die Administration hat diese Stufe der Link-Freigabe abgeschaltet.', 'link_max');
}

// Vermerkt, dass jemand das Board über die Link-Freigabe nutzt – nur den Zeitpunkt, nicht die Person
function touch(board, user, role) {
  if (!role || board.link_access === 'private' || ['guest', 'admin'].includes(user.role) || String(board.owner_id) === String(user.id)) return;
  if ((boards.ROLE_RANK[boards.ownRole(board)] || 0) >= boards.ROLE_RANK[role]) return; // Mitgliedschaft, Team oder Arbeitsbereich genügen
  if (Date.now() - new Date(board.link_used_at).getTime() < TOUCH_MS) return;
  return db.query('UPDATE boards SET link_used_at = now() WHERE id = $1', [board.id]).catch((err) => log.warn('Nutzung der Link-Freigabe nicht vermerkt', { boardId: board.id, err }));
}

// Ein durchgehend offenes Board stellt keine neue Anfrage: Wer gerade über den Link verbunden ist, nutzt ihn
async function touchConnected() {
  const due = (await db.query(`SELECT id FROM boards WHERE id = ANY($1::text[]) AND link_access <> 'private' AND link_used_at < now() - make_interval(secs => $2)`, [[...boards.rooms.keys()], TOUCH_MS / 1000])).rows;
  for (const { id } of due) {
    for (const uid of new Set([...(boards.rooms.get(id)?.values() || [])].map((c) => c.uid))) {
      const user = await db.one('SELECT * FROM users WHERE id = $1', [uid]);
      if (!user) continue;
      const { board, role } = await boards.access(id, user);
      if (board && (await touch(board, user, role))) break; // Eine Person genügt
    }
  }
}

async function apply(rows, access, event, req, actorId) {
  for (const { id } of rows) {
    boards.setLinkAccess(id, access);
    await boards.kickChanged(id);
  }
  if (rows.length) audit.log(req, event, { actorId, details: { count: rows.length, boards: rows.slice(0, 100).map((r) => r.id) } });
}

// Bestehende Freigaben an die Vorgaben anpassen: beim Ändern der Einstellungen und stündlich
async function enforce(req = null, actorId = null) {
  const { linkMax, linkExpireDays } = (await settings.get()).collab;
  const tooHigh = LEVELS.filter((l) => above(l, linkMax));
  if (tooHigh.length) {
    const rows = (await db.query('UPDATE boards SET link_access = $1 WHERE link_access = ANY($2::text[]) RETURNING id', [linkMax, tooHigh])).rows;
    await apply(rows, linkMax, 'link_limited', req, actorId);
  }
  if (linkExpireDays) {
    await touchConnected();
    const rows = (await db.query(`UPDATE boards SET link_access = 'private' WHERE link_access <> 'private' AND link_used_at < now() - make_interval(days => $1) RETURNING id`, [linkExpireDays])).rows;
    await apply(rows, 'private', 'link_expired', req, actorId);
    // Ruhende Einbettungen zählen nicht als ungenutzt
    const unused = await require('./embeds').expireUnused(linkExpireDays);
    if (unused.length) audit.log(req, 'embed_expired', { actorId, details: { count: unused.length, boards: [...new Set(unused.map((r) => r.id))].slice(0, 100) } });
  }
}

module.exports = { LEVELS, assertAllowed, touch, enforce };
