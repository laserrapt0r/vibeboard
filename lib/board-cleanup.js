'use strict';
// Aufräumen unbenutzter Boards: eine Regel der Administration, von Haus aus aus. Ein täglicher Lauf kündigt Boards, die lange niemand geöffnet oder geändert
// hat, ihren Besitzern und Mitbesitzern an und verschiebt sie nach der Hinweisfrist ins Archiv oder in den Papierkorb. Im Zweifel bleibt ein Board stehen:
//  – Verschoben wird nur, was angekündigt ist, und nur, solange noch jemand Besitzer ist, der die Ankündigung bekam.
//  – Die Hinweisfrist zählt nur Tage, an denen der Lauf stattfand: Weder eine springende Uhr noch ein langer Stillstand verkürzt sie.
//  – Alle Bedingungen stehen noch einmal im UPDATE, das verschiebt (READY). Wer das Board eben öffnet, kommt dem zuvor (touch).
//  – Ist unklar, ob die Ankündigung jemanden erreicht hat, wird aus dem Papierkorb das Archiv.
const db = require('./db');
const audit = require('./audit');
const boards = require('./boards');
const settings = require('./settings');
const log = require('./log').child('board-cleanup');
const { HttpError } = require('./http');
const { dayOf } = require('./due-reminders');

const FROM_HOUR = 7; // wie bei den Erinnerungen: Niemand soll nachts E-Mails bekommen
const TOUCH_MS = 60 * 60000; // so genau muss der Zeitpunkt der letzten Nutzung nicht sein
const LIMITS = { perDay: 200 }; // Verschiebungen je Tag, falls eine Regel mehr trifft als gedacht
const TRIES = 3; // je Tag, falls der Server mitten im Lauf endet
const MAIL_FAILS = 3; // so viele Fehler hintereinander, dann gilt der Mailserver für heute als ausgefallen
const MAX_IDS = 500;
const MIGRATION = 54; // seit ihr ist die letzte Nutzung bekannt
const ACTIONS = ['archive', 'trash'], SCOPES = ['all', 'teams', 'classes'];

/* ---------------- Regel ---------------- */

/** Angaben der Administration prüfen (lib/settings.js). Der Bereich ist ausdrücklich: Fehlt die Auswahl, gilt die Regel nie ersatzweise für alle. */
function cleanRule(next) {
  const within = (v, lo, hi) => Math.max(lo, Math.min(hi, Math.round(v)));
  next.days = next.days > 0 ? within(next.days, 30, 3650) : 0;
  next.noticeDays = within(next.noticeDays, 7, 60);
  if (!ACTIONS.includes(next.action) || !SCOPES.includes(next.scope)) throw new Error('Ungültige Regel zum Aufräumen.');
  const ids = Array.isArray(next.ids) ? [...new Set(next.ids.map(String))] : [];
  if (ids.length > MAX_IDS || !ids.every((x) => /^\d{1,18}$/.test(x))) throw new Error('Ungültige Regel zum Aufräumen.');
  next.ids = next.scope === 'all' ? [] : ids.sort();
  if (next.days && next.scope !== 'all' && !next.ids.length) throw new Error(next.scope === 'teams' ? 'Wähle mindestens ein Team, für dessen Boards die Regel gilt.' : 'Wähle mindestens eine Vertraulichkeitsstufe, für deren Boards die Regel gilt.');
  return next;
}

const sameRule = (a, b) => JSON.stringify(cleanRule({ ...a })) === JSON.stringify(cleanRule({ ...b }));

// Fürs Sicherheitsprotokoll
const ruleText = ({ days, action, noticeDays, scope, ids }) => (days ? `days=${days} action=${action} noticeDays=${noticeDays} scope=${scope}${ids.length ? ` ids=${ids.join(',')}` : ''}` : 'off');

// Aus der Datenbank, nicht aus dem Zwischenspeicher. lock: Bis zum Ende der Transaktion ändert sie niemand.
async function ruleNow(c = db, lock = false) {
  const row = (await c.query(`SELECT value FROM settings WHERE key = 'cleanup'${lock ? ' FOR SHARE' : ''}`)).rows[0];
  return cleanRule({ ...settings.DEFAULTS.cleanup, ...row?.value });
}

/* ---------------- Bedingungen (SQL über boards b und board_cleanup n) ---------------- */

const USED = 'GREATEST(b.used_at, b.updated_at)';
const OWNS = (uid) => `(b.owner_id = ${uid} OR EXISTS (SELECT 1 FROM board_members cm WHERE cm.board_id = b.id AND cm.user_id = ${uid} AND cm.role = 'owner'))`;
// Aktive, bestätigte Besitzer und Mitbesitzer
const PEOPLE = `SELECT u.id FROM users u JOIN (SELECT b.owner_id AS id UNION SELECT cm.user_id FROM board_members cm WHERE cm.board_id = b.id AND cm.role = 'owner') own ON own.id = u.id
  WHERE u.status = 'active' AND u.email_verified_at IS NOT NULL AND u.role <> 'guest'`;

// Zahlen und Kennungen kommen aus cleanRule und stehen darum unmittelbar im Text: Dieselbe Bedingung gilt so in jeder Abfrage, gleich welche Angaben sie sonst hat
// Ohne Team bzw. Stufe muss „nein“ herauskommen, nicht NULL: Die Bedingung wird auch verneint
const scoped = ({ scope, ids }) => {
  const col = scope === 'teams' ? 'b.team_id' : 'b.class_id';
  return scope === 'all' ? 'true' : ids.length ? `(${col} IS NOT NULL AND ${col} IN (${ids.join(', ')}))` : 'false';
};
const unused = (rule) => `(b.deleted_at IS NULL AND b.archived_at IS NULL AND ${USED} < now() - make_interval(days => ${rule.days}) AND ${scoped(rule)})`;

// Warum ein unbenutztes Board trotzdem stehen bleibt, sonst NULL. Aufbewahrung samt Nachfrist geht vor allem anderen.
const SPARED = `(CASE WHEN board_kept(b.id) THEN 'kept'
  WHEN EXISTS (SELECT 1 FROM board_embeds x WHERE x.board_id = b.id AND x.revoked_at IS NULL AND (x.expires_at IS NULL OR x.expires_at > now())) THEN 'embed'
  WHEN EXISTS (SELECT 1 FROM board_displays x WHERE x.board_id = b.id AND x.revoked_at IS NULL AND x.expires_at > now()) THEN 'display'
  WHEN EXISTS (SELECT 1 FROM guest_links x WHERE x.board_id = b.id AND x.revoked_at IS NULL AND x.expires_at > now()) THEN 'guestLink'
  WHEN EXISTS (SELECT 1 FROM template_links x WHERE x.board_id = b.id AND x.revoked_at IS NULL AND x.expires_at > now() AND x.uses < x.max_uses) THEN 'templateLink'
  WHEN EXISTS (SELECT 1 FROM synced_areas x JOIN elements e ON e.data->>'syncRef' = x.id AND e.data->>'type' = 'synced' JOIN boards t ON t.id = e.board_id AND t.deleted_at IS NULL
                WHERE x.board_id = b.id AND e.board_id <> b.id) THEN 'synced'
  WHEN NOT EXISTS (${PEOPLE}) THEN 'owner' END)`;
const due = (rule) => `${unused(rule)} AND ${SPARED} IS NULL`;

// Mindestens eine Person, die heute (Mit-)Besitzer ist, bekam die Ankündigung bzw. hat sie nachweislich erhalten
const TOLD = `EXISTS (SELECT 1 FROM (${PEOPLE}) p WHERE p.id = ANY(n.told))`;
const REACHED = `EXISTS (SELECT 1 FROM (${PEOPLE}) p WHERE p.id = ANY(n.reached))`;
const over = (rule) => `n.runs >= ${rule.noticeDays} AND n.noticed_at <= now() - make_interval(days => ${rule.noticeDays}) AND ${TOLD}`;
const READY = (rule, to) => `${due(rule)} AND EXISTS (SELECT 1 FROM board_cleanup n WHERE n.board_id = b.id AND ${over(rule)}${to === 'trash' ? ` AND ${REACHED}` : ''})`;
// Frühester Tag, an dem es so weit ist
const MOVES_AT = (rule) => `GREATEST(n.noticed_at + make_interval(days => ${rule.noticeDays}), now() + make_interval(days => GREATEST(0, ${rule.noticeDays} - n.runs)))`;

/* ---------------- Letzte Nutzung ---------------- */

/** Jemand benutzt das Board. Nur der Zeitpunkt, nicht die Person. Vor dem Öffnen abwarten: Danach verschiebt es kein Lauf mehr. board: Zeile aus access() */
async function touch(board) {
  if (!board.used_at || Date.now() - new Date(board.used_at).getTime() < TOUCH_MS) return;
  await db.query('UPDATE boards SET used_at = now() WHERE id = $1', [board.id]).catch((err) => log.warn('Nutzung des Boards nicht vermerkt', { boardId: board.id, err }));
}

// Ein durchgehend offenes Board stellt keine neue Anfrage. Läuft stündlich, auch bei ausgeschalteter Regel: Sonst fehlte die Nutzung, wenn sie später gilt.
const touchConnected = () => db.query('UPDATE boards SET used_at = now() WHERE id = ANY($1::text[]) AND used_at < now() - make_interval(secs => $2)', [[...boards.rooms.keys()], TOUCH_MS / 1000]);

/** „Behalten“: Die Frist beginnt neu. Das Recht prüft der Aufrufer (lib/board-bulk.js). */
async function keep(req, user, id) {
  await db.query('UPDATE boards SET used_at = now() WHERE id = $1', [id]);
  const row = await db.one('DELETE FROM board_cleanup WHERE board_id = $1 RETURNING board_id', [id]);
  if (row) audit.log(req, 'cleanup_kept', { userId: user.id, details: { board: id } });
}

/* ---------------- Ansehen ---------------- */

const time = (t) => (t ? new Date(t).getTime() : null);

/** Was die Regel heute träfe, für die Administration. Auch für noch nicht gespeicherte Angaben. */
async function preview(rule, { limit, offset }) {
  if (!rule.days) throw new HttpError(400, 'Gib an, nach wie vielen Tagen ohne Nutzung ein Board als unbenutzt gilt.');
  const hit = `WITH hit AS MATERIALIZED (SELECT b.id, b.name, b.owner_id, ${USED} AS used_at, CASE WHEN b.id = ANY($1::text[]) THEN 'open' ELSE ${SPARED} END AS why FROM boards b WHERE ${unused(rule)})`;
  const busy = boards.busyBoards();
  const counts = (await db.query(`${hit} SELECT why, count(*)::int AS n FROM hit GROUP BY why`, [busy])).rows;
  const rows = (await db.query(`${hit} SELECT h.*, COALESCE(o.display_name, o.username) AS owner FROM hit h LEFT JOIN users o ON o.id = h.owner_id
    ORDER BY h.why IS NOT NULL, h.used_at, h.id LIMIT $2 OFFSET $3`, [busy, limit, offset])).rows;
  const since = await db.one('SELECT applied_at FROM schema_migrations WHERE version = $1', [MIGRATION]);
  const affected = counts.find((r) => r.why === null)?.n || 0, total = counts.reduce((n, r) => n + r.n, 0);
  return {
    countedSince: time(since?.applied_at), total, affected, spared: total - affected,
    items: rows.map((b) => ({ id: b.id, name: boards.cache.get(b.id)?.name || b.name, owner: b.owner || '', usedAt: time(b.used_at), why: b.why })),
  };
}

/** Eigene angekündigte Boards. opened: Die Person sieht die Liste wirklich, damit hat die Ankündigung sie erreicht. */
async function mine(user, opened) {
  const rule = await ruleNow();
  if (!rule.days) return { boards: [] };
  const rows = (await db.query(`SELECT b.id, b.name, ${USED} AS used_at, (b.thumbnail IS NOT NULL) AS has_thumb, ${MOVES_AT(rule)} AS moves_at
    FROM board_cleanup n JOIN boards b ON b.id = n.board_id WHERE ${OWNS('$1')} AND ${due(rule)} ORDER BY moves_at, ${USED}, b.id`, [user.id])).rows;
  if (opened && rows.length) await reached(user.id, rows.map((b) => b.id));
  return { action: rule.action, boards: rows.map((b) => ({ id: b.id, name: boards.cache.get(b.id)?.name || b.name, usedAt: time(b.used_at), movesAt: time(b.moves_at), hasThumb: b.has_thumb })) };
}

const reached = (uid, ids) => db.query('UPDATE board_cleanup SET reached = reached || $1::bigint WHERE board_id = ANY($2::text[]) AND $1::bigint <> ALL(reached)', [uid, ids]);

/* ---------------- Täglicher Lauf ---------------- */

// Der Server ruft das stündlich auf: Dauert ein Lauf länger, kommt kein zweiter dazu
let running = false;
async function run(now = new Date()) {
  if (running || now.getHours() < FROM_HOUR) return;
  running = true;
  try {
    await runOnce(dayOf(now));
  } finally {
    running = false;
  }
}

async function runOnce(today) {
  const rule = await ruleNow();
  if (!rule.days) return;
  // Schon vor dem Lauf vermerken: Scheitert der Server daran, soll er es nicht bei jedem Start wieder tun
  const start = await db.one(`INSERT INTO settings (key, value) VALUES ('board_cleanup', jsonb_build_object('day', $1::text, 'tries', 1, 'moved', 0))
    ON CONFLICT (key) DO UPDATE SET value = CASE WHEN settings.value->>'day' = $1 THEN settings.value || jsonb_build_object('tries', (settings.value->>'tries')::int + 1) ELSE EXCLUDED.value END
      WHERE settings.value->>'day' IS DISTINCT FROM $1 OR (settings.value->>'done' IS NULL AND (settings.value->>'tries')::int < ${TRIES}) RETURNING value`, [today]);
  if (!start) return;
  await touchConnected();
  await refresh(rule, today);
  await move(rule, LIMITS.perDay - (start.value.moved || 0));
  await announce(rule, today);
  await db.query(`UPDATE settings SET value = value || '{"done": true}' WHERE key = 'board_cleanup' AND value->>'day' = $1`, [today]);
}

// Bisherige Ankündigungen: Was wieder benutzt oder ausgenommen ist, verliert sie. Ist niemand mehr Besitzer, der sie bekam, beginnt sie von vorn.
async function refresh(rule, today) {
  await db.patient(`DELETE FROM board_cleanup n USING boards b WHERE b.id = n.board_id AND NOT (${due(rule)})`);
  await db.query(`UPDATE board_cleanup n SET noticed_at = now(), runs = 0, last_day = $1, told = '{}', reached = '{}' FROM boards b WHERE b.id = n.board_id AND NOT ${TOLD}`, [today]);
  // Ein späterer Vermerk stammt von einer Uhr, die vorging: Er zählt nicht als Tag und hält die folgenden nicht auf
  await db.query('UPDATE board_cleanup SET runs = runs + (last_day < $1)::int, last_day = $1 WHERE last_day <> $1', [today]);
}

async function move(rule, room) {
  if (room <= 0) return;
  const rows = (await db.query(`SELECT b.id, b.name, b.owner_id, ${REACHED} AS reached, ARRAY(${PEOPLE}) AS people FROM boards b JOIN board_cleanup n ON n.board_id = b.id
    WHERE ${due(rule)} AND ${over(rule)} AND b.id <> ALL($1::text[]) ORDER BY n.noticed_at, ${USED}, b.id LIMIT $2`, [boards.busyBoards(), room])).rows;
  const moved = new Map(); // Person und Ziel -> Boards
  for (const b of rows) {
    const to = rule.action === 'trash' && b.reached ? 'trash' : 'archive';
    try {
      const loaded = boards.cache.has(b.id);
      const gone = to === 'trash' ? await boards.trash(b.id, null, null, READY(rule, to)) : await boards.setArchived(b.id, true, READY(rule, to));
      if (!loaded) boards.release(b.id);
      if (!gone) continue;
    } catch (err) {
      log.error('Unbenutztes Board ließ sich nicht verschieben', { boardId: b.id, err });
      continue;
    }
    await audit.write(null, 'cleanup_moved', { userId: b.owner_id, details: { board: b.id, to } }).catch((err) => log.error('Eintrag im Sicherheitsprotokoll fehlgeschlagen', { boardId: b.id, err }));
    await db.query('DELETE FROM board_cleanup WHERE board_id = $1', [b.id]);
    await db.query(`UPDATE settings SET value = jsonb_set(value, '{moved}', to_jsonb((value->>'moved')::int + 1)) WHERE key = 'board_cleanup'`);
    for (const uid of b.people) {
      const key = `${uid}|${to}`;
      if (!moved.has(key)) moved.set(key, { uid, to, boards: [] });
      moved.get(key).boards.push({ id: b.id, name: b.name });
    }
  }
  if (rows.length) log.info('Unbenutzte Boards aufgeräumt', { count: new Set([...moved.values()].flatMap((m) => m.boards.map((b) => b.id))).size });
  const letters = [];
  for (const m of moved.values()) {
    await tell({ uid: m.uid, kind: 'board_tidied', to: m.to, boards: m.boards }, letters).catch((err) => log.error('Meldung über aufgeräumte Boards fehlgeschlagen', { userId: String(m.uid), err }));
  }
  await post(letters);
}

async function announce(rule, today) {
  const fresh = await db.tx(async (c) => {
    // Ändert die Administration die Regel gerade, wartet entweder sie auf diese Ankündigungen und verwirft sie gleich mit, oder es entstehen keine mehr
    if (!sameRule(rule, await ruleNow(c, true))) return null;
    const ids = (await c.query(`INSERT INTO board_cleanup (board_id, last_day) SELECT b.id, $1 FROM boards b WHERE ${due(rule)} AND b.id <> ALL($2::text[]) ON CONFLICT DO NOTHING RETURNING board_id`, [today, boards.busyBoards()])).rows.map((r) => r.board_id);
    if (ids.length) await c.query(`INSERT INTO audit_log (event, user_id, details) SELECT 'cleanup_noticed', owner_id, jsonb_build_object('board', id) FROM boards WHERE id = ANY($1::text[])`, [ids]);
    return ids;
  });
  if (!fresh) return;
  if (fresh.length) log.info('Unbenutzte Boards angekündigt', { count: fresh.length });
  // Wer von einem angekündigten Board noch nichts weiß: bei neuen alle, sonst neue Mitbesitzer oder wen ein Abbruch ausließ
  const rows = (await db.query(`SELECT p.id AS uid, b.id, b.name, ${MOVES_AT(rule)} AS moves_at FROM board_cleanup n JOIN boards b ON b.id = n.board_id CROSS JOIN LATERAL (${PEOPLE}) p
    WHERE p.id <> ALL(n.told) AND ${due(rule)} ORDER BY p.id, moves_at, ${USED}, b.id`)).rows;
  const people = new Map();
  for (const r of rows) people.set(r.uid, [...(people.get(r.uid) || []), { id: r.id, name: r.name, movesAt: r.moves_at }]);
  const letters = [];
  for (const [uid, list] of people) {
    await tell({ uid, kind: 'board_unused', to: rule.action, boards: list }, letters).catch((err) => log.error('Ankündigung unbenutzter Boards fehlgeschlagen', { userId: String(uid), err }));
  }
  await post(letters);
}

// Eine Meldung je Person für alle ihre Boards. Vermerkt ist die Person erst zusammen mit ihrer Meldung: Ohne sie verschiebt niemand das Board.
async function tell(m, letters) {
  const notify = require('./notify');
  const user = await db.one(`SELECT * FROM users WHERE id = $1 AND status = 'active'`, [m.uid]);
  if (!user) return;
  const show = await db.tx(async (c) => {
    if (m.kind === 'board_unused') await c.query('UPDATE board_cleanup SET told = told || $1::bigint WHERE board_id = ANY($2::text[]) AND $1::bigint <> ALL(told)', [m.uid, m.boards.map((b) => b.id)]);
    return notify.cleanupNote(c, user, m);
  });
  await show();
  letters.push({ user, ...m });
}

// Die E-Mails zuletzt und nacheinander: Fällt der Mailserver aus, stehen die Meldungen schon in der Glocke. Abgewartet wird jede, denn nur eine angenommene zählt.
async function post(letters) {
  const notify = require('./notify');
  let fails = 0;
  for (const m of letters) {
    if (fails >= MAIL_FAILS) return log.warn('Mailserver nicht erreichbar, weitere E-Mails zum Aufräumen entfallen', { count: letters.length - letters.indexOf(m) });
    try {
      if ((await notify.cleanupMail(m)) && m.kind === 'board_unused') await reached(m.uid, m.boards.map((b) => b.id));
      fails = 0;
    } catch (err) {
      fails++;
      log.error('E-Mail zum Aufräumen unbenutzter Boards nicht verschickt', { userId: String(m.uid), err });
    }
  }
}

module.exports = { cleanRule, sameRule, ruleText, touch, touchConnected, keep, preview, mine, run, LIMITS };
