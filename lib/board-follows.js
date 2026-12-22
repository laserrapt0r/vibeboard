'use strict';
const log = require('./log').child('board-follows');
// Änderungen an einem Board abonnieren. Grundlage ist der Aktivitätsverlauf; Kommentare zählen nicht, dafür gibt es comment-follows.js.
// Gemeldet wird gebündelt: sobald eine Weile Ruhe herrscht oder die erste neue Änderung schon länger her ist, und nur, was seit dem
// letzten Besuch geschah. Solange die Meldung ungelesen ist, wird sie aufgefrischt, statt dass eine zweite dazukommt.
const db = require('./db');
const boards = require('./boards');
const settings = require('./settings');
const notify = require('./notify');

const TICK_MS = 60000;
const QUIET = '5 minutes';
const LATEST = '30 minutes';
const MAX_NAMES = 3;
const COMMENT_KINDS = ['commented', 'resolved', 'reopened', 'assigned'];
// Abstand der E-Mails je Board, im Profil wählbar
const MAIL_EVERY = { hour: '1 hour', day: '1 day', off: null };

const fail = (message, status = 400) => Object.assign(new Error(message), { status });

const get = async (boardId, userId) => ({ follow: !!(await db.one('SELECT 1 AS x FROM board_follows WHERE board_id = $1 AND user_id = $2', [boardId, userId])) });

async function set(boardId, userId, follow) {
  if (typeof follow !== 'boolean') throw fail('Ungültige Angabe.');
  if (follow) await db.query('INSERT INTO board_follows (board_id, user_id) VALUES ($1, $2) ON CONFLICT DO NOTHING', [boardId, userId]);
  else {
    await db.query('DELETE FROM board_follows WHERE board_id = $1 AND user_id = $2', [boardId, userId]);
    await seen(boardId, userId);
  }
}

// Mitgliedschaft beendet: Eine spätere Einladung beginnt von vorn
const forget = (boardId, userId) => db.query('DELETE FROM board_follows WHERE board_id = $1 AND user_id = $2', [boardId, userId]);

// Wer das Board öffnet, sieht die Änderungen selbst
const seen = (boardId, userId) => db.query(`UPDATE notifications SET read_at = now() WHERE user_id = $1 AND board_id = $2 AND kind = 'board_changes' AND read_at IS NULL`, [userId, boardId]);

// „Anna, Ben +2“: braucht keine Übersetzung
function people(names) {
  const list = [...new Set(names.map((n) => String(n || '').trim()).filter(Boolean))];
  return list.slice(0, MAX_NAMES).join(', ') + (list.length > MAX_NAMES ? ` +${list.length - MAX_NAMES}` : '');
}

const DUE = `
  SELECT f.board_id, f.user_id, b.name, a.names, a.last_at::text AS last_at, a.last_at > f.checked_at AS tell,
         ($1 AND u.email IS NOT NULL AND u.notify_email AND u.change_mail <> 'off' AND a.last_at > COALESCE(f.mailed_upto, '-infinity')
           AND (f.mailed_at IS NULL OR f.mailed_at < now() - CASE u.change_mail WHEN 'hour' THEN $2::interval ELSE $3::interval END)) AS mail
    FROM board_follows f
    JOIN boards b ON b.id = f.board_id AND b.deleted_at IS NULL
    JOIN users u ON u.id = f.user_id AND u.status = 'active'
    LEFT JOIN board_visits v ON v.board_id = f.board_id AND v.user_id = f.user_id
    CROSS JOIN LATERAL (
      SELECT max(x.at) AS last_at, min(x.at) FILTER (WHERE x.at > f.checked_at) AS first_new, array_agg(DISTINCT x.user_name) AS names
        FROM board_activity x
       WHERE x.board_id = f.board_id AND x.at > GREATEST(f.created_at, v.visited_at) AND x.user_id IS DISTINCT FROM f.user_id
         AND x.kind <> ALL($4::text[]) AND x.element_type IS DISTINCT FROM 'comment') a
   WHERE a.last_at < now() - '${QUIET}'::interval OR a.first_new < now() - '${LATEST}'::interval`;

let running = false;
async function run() {
  if (running) return;
  running = true;
  try {
    const s = await settings.get();
    const origin = s.general.baseUrl || String(process.env.PUBLIC_URL || '').replace(/\/+$/, '') || null;
    const mailOk = !!(origin && s.collab.mentionEmails && (await settings.mailConfigured()));
    const rows = (await db.query(DUE, [mailOk, MAIL_EVERY.hour, MAIL_EVERY.day, COMMENT_KINDS])).rows;
    for (const r of rows) {
      if (!r.tell && !r.mail) continue;
      if (notify.onlineOn(r.board_id, r.user_id)) continue; // sieht es gerade selbst; beim Verlassen zählt der Besuch neu
      try {
        const user = await db.one('SELECT * FROM users WHERE id = $1', [r.user_id]);
        // Erst vermerken, dann melden: Ein Fehler wiederholt die Meldung sonst jede Minute
        await db.query(`UPDATE board_follows SET checked_at = GREATEST(checked_at, $3::timestamptz), mailed_at = CASE WHEN $4 THEN now() ELSE mailed_at END,
          mailed_upto = CASE WHEN $4 THEN $3::timestamptz ELSE mailed_upto END WHERE board_id = $1 AND user_id = $2`, [r.board_id, r.user_id, r.last_at, r.mail]);
        if (!user || !(await boards.access(r.board_id, user)).role) continue;
        await notify.boardChanges({ user, boardId: r.board_id, boardName: boards.cache.get(r.board_id)?.name || r.name, names: people(r.names), origin, tell: r.tell, mail: r.mail });
      } catch (err) {
        log.warn('Board-Änderungen konnten nicht gemeldet werden', { boardId: r.board_id, err });
      }
    }
  } finally {
    running = false;
  }
}

function start() {
  setInterval(() => run().catch((err) => log.warn('Abonnierte Boards konnten nicht geprüft werden', { err })), TICK_MS).unref();
}

module.exports = { get, set, forget, seen, run, start, people, MAIL_EVERY };
