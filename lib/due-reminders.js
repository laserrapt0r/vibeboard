'use strict';
// Erinnerung vor Fälligkeit: Karten, zugewiesene Kommentare und Tabellenzeilen. Einmal am Tag, gesammelt: je Board eine Meldung in der Glocke, dazu höchstens
// eine E-Mail. An dieselbe Aufgabe mit demselben Datum wird jede Person nur einmal erinnert (due_told). Wie viele Tage vorher, steht im Profil.
// Bei Tabellen zählen Datumsspalten, für die das eingeschaltet ist, und die Personen derselben Zeile.
const crypto = require('crypto');
const db = require('./db');
const log = require('./log').child('due-reminders');
const CardStatus = require('../public/js/card-status.js');
const TableOps = require('../public/js/table-ops.js');
const TableFields = require('../public/js/table-fields.js');
const { assigneesOf } = require('./sanitize');
const { validDate } = require('./board-config');
const { tableRows, resolver, keyOf, short, MAX_PEOPLE } = require('./assignments');

const FROM_HOUR = 7; // Ortszeit des Servers: Niemand soll nachts E-Mails bekommen
const MAX_DAYS = 7;
const PER_BOARD = 5000; // geprüfte Elemente je Board
const MAX_FOUND = 10000; // fällige Aufgaben je Board
const PAGE = 100; // Tabellen dagegen einzeln: Eine kann mehrere Megabyte haben
const TRIES = 3; // je Tag, falls der Server mitten im Lauf endet
const MAIL_LINES = 20;
const KEEP_DAYS = 30;

const dayOf = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
const plus = (day, n) => new Date(Date.parse(day + 'T00:00:00Z') + n * 86400000).toISOString().slice(0, 10);
const breathe = () => new Promise((r) => setImmediate(r));

const OPEN = `(e.data->>'type' = 'card' AND e.data->>'due' BETWEEN $1 AND $2 AND NOT lower(btrim(COALESCE(e.data->>'status', ''))) = ANY($3::text[]))
  OR (e.data->>'type' = 'comment' AND e.data->'task'->>'due' BETWEEN $1 AND $2 AND COALESCE(e.data->>'resolved', '') <> 'true')
  OR (e.data->>'type' = 'table' AND jsonb_path_exists(e.data, '$.colDefs[*] ? (@.due == true)'))`;
const FIELDS = ['type', 'title', 'due', 'assignee', 'assigneeId', 'coAssignees', 'task', 'colDefs', 'cells', 'rows', 'cols', 'header', 'priv', 'status', 'resolved'];

/** Was in einem Element zwischen from und to fällig wird: [{ key, elId, due, label, who: [Personen] }] */
function dueIn(el, from, to) {
  const within = (d) => validDate(d) && d >= from && d <= to;
  if (el.type === 'card') return within(el.due || '') && !CardStatus.DONE.test(String(el.status || '').trim()) ? [{ key: el.id, elId: el.id, due: el.due, label: short(el.title), who: assigneesOf(el).map(keyOf) }] : [];
  if (el.type === 'comment') return !el.resolved && el.task && within(el.task.due || '') ? [{ key: el.id, elId: el.id, due: el.task.due, label: short(el.thread?.[0]?.text), who: ['i' + el.task.assigneeId] }] : [];
  if (el.type !== 'table') return [];
  const defs = Array.isArray(el.colDefs) ? el.colDefs : [], { cols } = TableOps.size(el), out = [];
  for (const r of tableRows(el, true)) {
    const row = el.cells[r.row];
    if (defs.some((d, c) => c < cols && d?.t === 'select' && CardStatus.DONE.test(String(row[c] ?? '').trim()))) continue;
    const days = defs.flatMap((d, c) => (c < cols && d?.t === 'date' && d.due ? [TableFields.parseDate(row[c])] : [])).filter((t) => t !== null).map(TableFields.isoDate).filter(within).sort();
    // Der Inhalt der Zeile steht nur als Prüfsumme im Vermerk
    if (days.length) out.push({ key: `${el.id}|${crypto.createHash('sha256').update(r.label).digest('hex').slice(0, 16)}`, elId: el.id, due: days[0], label: r.label, who: r.names.map((name) => keyOf({ name })) });
  }
  return out;
}

// Der Server ruft das stündlich auf: Dauert ein Lauf länger, kommt kein zweiter dazu
let running = false;
async function run(now = new Date()) {
  if (running || now.getHours() < FROM_HOUR) return;
  running = true;
  try {
    await runOnce(now);
  } finally {
    running = false;
  }
}

async function runOnce(now) {
  const today = dayOf(now);
  // Schon vor dem Lauf vermerken: Scheitert der Server daran, soll er es nicht bei jedem Start wieder tun
  const start = await db.one(`INSERT INTO settings (key, value) VALUES ('due_reminders', jsonb_build_object('day', $1::text, 'tries', 1))
    ON CONFLICT (key) DO UPDATE SET value = CASE WHEN settings.value->>'day' = $1 THEN settings.value || jsonb_build_object('tries', (settings.value->>'tries')::int + 1) ELSE EXCLUDED.value END
      WHERE settings.value->>'day' IS DISTINCT FROM $1 OR (settings.value->>'done' IS NULL AND (settings.value->>'tries')::int < ${TRIES}) RETURNING 1 AS ok`, [today]);
  if (!start) return;
  const last = plus(today, MAX_DAYS), args = [today, last, CardStatus.WORDS];
  const ids = (await db.patient(`SELECT DISTINCT e.board_id AS id FROM elements e JOIN boards b ON b.id = e.board_id WHERE b.deleted_at IS NULL AND b.archived_at IS NULL AND (${OPEN})`, args)).rows.map((r) => r.id);
  // Board für Board: So hängt nichts davon ab, wie viel auf anderen fällig ist. Für die E-Mail bleibt je Person nur, was sie zeigt.
  const mails = new Map(); // Person -> { total, items }
  for (const id of ids) {
    try {
      for (const [uid, items] of await onBoard(id, args)) {
        await breathe();
        const news = await remind(uid, id, items, today).catch((err) => {
          log.error('Erinnerung an fällige Aufgaben fehlgeschlagen', { boardId: id, userId: uid, err });
          return [];
        });
        if (!news.length) continue;
        const m = mails.get(uid) || { total: 0, items: [] };
        mails.set(uid, { total: m.total + news.length, items: [...m.items, ...news.slice(0, MAIL_LINES)].sort(byDue).slice(0, MAIL_LINES) });
      }
    } catch (err) {
      log.error('Erinnerung an fällige Aufgaben eines Boards fehlgeschlagen', { boardId: id, err });
    }
  }
  for (const [uid, m] of mails) {
    try {
      await mail(uid, m);
    } catch (err) {
      log.error('Erinnerung an fällige Aufgaben nicht verschickt', { userId: uid, err });
    }
  }
  await db.query(`UPDATE settings SET value = value || '{"done": true}' WHERE key = 'due_reminders' AND value->>'day' = $1`, [today]);
  await db.query('DELETE FROM due_told WHERE due < $1', [plus(today, -KEEP_DAYS)]);
}

async function onBoard(id, args) {
  const notify = require('./notify'), out = new Map();
  const found = [];
  const ids = (await db.query(`SELECT e.id, e.data->>'type' = 'table' AS big FROM elements e WHERE e.board_id = $4 AND (${OPEN}) ORDER BY big, e.id COLLATE "C" LIMIT ${PER_BOARD}`, [...args, id])).rows;
  for (let i = 0; i < ids.length && found.length < MAX_FOUND;) {
    const part = ids[i].big ? [ids[i]] : ids.slice(i, i + PAGE).filter((r) => !r.big);
    i += part.length;
    const rows = (await db.query(
      `SELECT e.id, (SELECT jsonb_object_agg(k, e.data->k) FROM unnest($3::text[]) k WHERE e.data ? k) || jsonb_build_object('thread', jsonb_build_array(jsonb_build_object('text', left(e.data#>>'{thread,0,text}', 200)))) AS data
         FROM elements e WHERE e.board_id = $1 AND e.id = ANY($2::text[])`, [id, part.map((r) => r.id), FIELDS])).rows;
    for (const r of rows) for (const x of dueIn({ ...r.data, id: r.id }, args[0], args[1])) found.push({ ...x, priv: r.data.priv });
    await breathe();
  }
  if (!found.length) return out;
  const find = resolver((await notify.boardPeople(id, null, { limit: MAX_PEOPLE })).filter((p) => !p.guest));
  for (const x of found) {
    for (const uid of new Set(x.who.map(find).filter(Boolean))) {
      if (x.priv && String(x.priv) !== uid) continue;
      if (!out.has(uid)) out.set(uid, []);
      out.get(uid).push(x);
    }
  }
  return out;
}

const byDue = (p, q) => (p.due < q.due ? -1 : p.due > q.due ? 1 : 0);
const personOf = (uid) => db.one(`SELECT * FROM users WHERE id = $1 AND status = 'active' AND role <> 'guest' AND due_days IS NOT NULL`, [uid]);

/** Meldung in der Glocke für ein Board. Liefert, woran erinnert wurde. */
async function remind(uid, id, list, today) {
  const boards = require('./boards'), notify = require('./notify');
  const user = await personOf(uid);
  if (!user) return [];
  const last = plus(today, user.due_days), items = list.filter((x) => x.due <= last);
  if (!items.length) return [];
  const { role } = await boards.access(id, user);
  const b = role && (await require('./cold-boards').look(new Map([[id, items.map((x) => x.elId)]]))).get(id);
  if (!b || b.archived) return [];
  // Je Element einmal: Eine Tabelle hat viele Zeilen
  const open = new Map(), live = boards.cache.has(id), until = plus(today, MAX_DAYS);
  for (const elId of new Set(items.map((x) => x.elId))) {
    const el = b.elements.get(elId);
    if (!el || !boards.canSeeElement(b, el, uid, role)) continue;
    // Auf geöffneten Boards gilt der Stand im Speicher: Die Aufgabe kann eben erledigt oder verschoben worden sein
    open.set(elId, live ? new Set(dueIn(el, today, until).flatMap((y) => y.who.map((w) => `${y.key}|${y.due}|${w}`))) : null);
  }
  const seen = items.filter((x) => {
    const now = open.get(x.elId);
    return now === null || (now && x.who.some((w) => now.has(`${x.key}|${x.due}|${w}`)));
  });
  if (!seen.length) return [];
  // Erst vermerken, dann senden: Lieber fehlt nach einem Absturz eine Erinnerung, als dass sie doppelt kommt
  const fresh = new Set((await db.query(
    `INSERT INTO due_told (user_id, board_id, item, due) SELECT $1, $2, x.item, x.due FROM unnest($3::text[], $4::text[]) x(item, due) ON CONFLICT DO NOTHING RETURNING item, due`,
    [uid, id, seen.map((x) => x.key), seen.map((x) => x.due)])).rows.map((r) => `${r.item}|${r.due}`));
  const news = seen.filter((x) => fresh.has(`${x.key}|${x.due}`)).sort(byDue);
  if (!news.length) return [];
  await notify.create({ boardId: id, boardName: b.name, kind: 'due_soon', actor: null, elementId: news[0].elId, excerpt: news[0].label + (news.length > 1 ? ` +${news.length - 1}` : ''), userIds: [uid], quiet: true });
  return news.map(({ due, label, elId }) => ({ due, label, elId, boardId: id, boardName: b.name }));
}

/** Eine E-Mail über alle Boards. Seit der Meldung kann Zeit vergangen sein: Was die Person nicht mehr sehen darf, bleibt draußen. */
async function mail(uid, { total, items }) {
  const boards = require('./boards'), user = await personOf(uid);
  if (!user) return;
  const roles = new Map();
  for (const id of new Set(items.map((x) => x.boardId))) roles.set(id, (await boards.access(id, user)).role);
  const mine = items.filter((x) => roles.get(x.boardId)), wanted = new Map();
  for (const x of mine) wanted.set(x.boardId, [...(wanted.get(x.boardId) || []), x.elId]);
  const now = await require('./cold-boards').look(wanted);
  const left = mine.filter((x) => {
    const b = now.get(x.boardId), el = b?.elements.get(x.elId);
    return el && !b.archived && boards.canSeeElement(b, el, uid, roles.get(x.boardId));
  });
  if (left.length) await require('./notify').dueSoon({ user, items: left, total: total - (items.length - left.length) });
}

module.exports = { run, dueIn, dayOf };
