'use strict';
// Aktivitätsfeed auf der Startseite: neue Boards, Statusmeldungen und laufende Sitzungen auf Boards, zu denen die Person heute gehört. Ein Board, das
// sie nur über einen Link kennt, gehört nicht dazu, auch nicht das Recht der Administration, jedes Board zu öffnen.
// Der Feed ist kein Mittel, Personen zu überwachen: keine Uhrzeiten (nur Tage), nicht wer gerade was tut, nichts aus Boards im Inkognito-Modus, keine Gäste.
// Namen in laufenden Sitzungen gibt es nur, wenn die Administration sie einschaltet, und wer sich im Profil ausnimmt, zählt auch nicht mit.
const db = require('./db');
const boards = require('./boards');
const settings = require('./settings');
const externals = require('./externals');
const { reaches } = require('./workspace-access');
const { current } = require('./i18n');

const DAYS = 30;
const MAX_ITEMS = 20, MAX_ROWS = 200, MAX_LIVE = 10, MAX_NAMES = 5, MAX_ROOMS = 1000;

// Boards der Person ($1), ohne Papierkorb und Archiv
const MINE = `b.deleted_at IS NULL AND b.archived_at IS NULL AND (b.owner_id = $1
  OR EXISTS (SELECT 1 FROM board_members m WHERE m.board_id = b.id AND m.user_id = $1)
  OR EXISTS (SELECT 1 FROM team_members t WHERE t.team_id = b.team_id AND t.user_id = $1)
  OR ${reaches('b', '$1')})`;

// Den Namen des Teams erfährt nur, wer dazugehört oder das Board besitzt
const TEAM = `CASE WHEN ${externals.owns('b', '$1::bigint')} OR EXISTS (SELECT 1 FROM team_members mt WHERE mt.team_id = b.team_id AND mt.user_id = $1) THEN t.name END`;
// Tag in der Zeitzone der Person, ohne gültige Angabe in UTC. Den genauen Zeitpunkt verrät die Wahl der Zone nur, wer das Board ohnehin öffnen kann: Dort
// steht er in den Neuigkeiten.
function dayIn(zone) {
  const make = (timeZone) => new Intl.DateTimeFormat('sv-SE', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit' });
  let f;
  try {
    f = make(zone || 'UTC');
  } catch {
    f = make('UTC');
  }
  return (d) => f.format(new Date(d));
}
// Boards im Inkognito-Modus fehlen, auch wenn sie nicht im Speicher liegen (modes). Geprüft nach allen Abfragen, denn er kann inzwischen begonnen haben.
const shown = (rows) => rows.filter((r) => !boards.isQuiet(r)).slice(0, MAX_ITEMS);
const base = (r) => ({ boardId: r.id, boardName: boards.cache.get(r.id)?.name || r.name, team: r.team || null });

async function live(user, hidden, names) {
  const ids = [...boards.rooms.keys()].filter((id) => !boards.isIncognito(boards.cache.get(id))).slice(0, MAX_ROOMS);
  if (!ids.length) return [];
  const rows = (await db.query(`SELECT b.id, b.name, ${TEAM} AS team, ${externals.owns('b', '$1::bigint')} AS mine FROM boards b LEFT JOIN teams t ON t.id = b.team_id WHERE b.id = ANY($2::text[]) AND ${MINE}`, [user.id, ids])).rows;
  const me = String(user.id), there = new Map();
  for (const r of rows) {
    const uids = new Set([...(boards.rooms.get(r.id)?.values() || [])].map((c) => String(c.uid)).filter((uid) => /^[1-9]\d{0,17}$/.test(uid) && uid !== me && (r.mine || !hidden.has(uid))));
    if (uids.size) there.set(r, [...uids]);
  }
  if (!there.size) return [];
  const shown = new Map((await db.query(`SELECT id, COALESCE(display_name, username) AS name FROM users WHERE id = ANY($1::bigint[]) AND status = 'active' AND role <> 'guest' AND feed_presence`,
    [[...new Set([...there.values()].flat())]])).rows.map((u) => [String(u.id), u.name]));
  // Während der Abfragen kann der Inkognito-Modus begonnen haben
  return [...there].filter(([r]) => !boards.isIncognito(boards.cache.get(r.id))).map(([r, uids]) => {
    const people = uids.filter((uid) => shown.has(uid));
    return { ...base(r), count: people.length, ...(names ? { names: people.map((uid) => shown.get(uid)).sort((a, b) => a.localeCompare(b, current())).slice(0, MAX_NAMES) } : {}) };
  }).filter((x) => x.count).sort((a, b) => b.count - a.count || (a.boardId < b.boardId ? -1 : 1)).slice(0, MAX_LIVE);
}

async function feed(user, zone = '') {
  const day = dayIn(zone);
  const { activityFeed, feedNames } = (await settings.get()).collab;
  if (!activityFeed) return { enabled: false };
  const hidden = await externals.hiddenFrom(user.id);
  const [fresh, news, sessions] = await Promise.all([
    db.query(`SELECT b.id, b.name, b.created_at, ${boards.MODES} AS modes, ${TEAM} AS team FROM boards b LEFT JOIN teams t ON t.id = b.team_id
      WHERE ${MINE} AND b.owner_id IS DISTINCT FROM $1 AND b.created_at > now() - interval '${DAYS} days' ORDER BY b.created_at DESC LIMIT ${MAX_ROWS}`, [user.id]),
    db.query(`SELECT b.id, b.name, ${boards.MODES} AS modes, ${TEAM} AS team, n.id AS news_id, n.text, n.created_at, COALESCE(u.display_name, u.username) AS by_name
      FROM board_news n JOIN boards b ON b.id = n.board_id LEFT JOIN teams t ON t.id = b.team_id LEFT JOIN users u ON u.id = n.user_id
      WHERE ${MINE} AND n.created_at > now() - interval '${DAYS} days' ORDER BY n.created_at DESC, n.id DESC LIMIT ${MAX_ROWS}`, [user.id]),
    live(user, hidden, feedNames),
  ]);
  return {
    enabled: true,
    live: sessions,
    news: shown(news.rows).map((r) => ({ ...base(r), id: String(r.news_id), day: day(r.created_at), by: r.by_name || '', text: r.text.replace(/\s+/g, ' ').slice(0, 300) })),
    boards: shown(fresh.rows).map((r) => ({ ...base(r), day: day(r.created_at) })),
  };
}

module.exports = { feed, dayIn };
