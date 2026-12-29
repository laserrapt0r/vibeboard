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
const { tableRows, resolver, keyOf, short, MAX_PEOPLE } = require('./assignments');

const FROM_HOUR = 7; // Ortszeit des Servers: Niemand soll nachts E-Mails bekommen
const MAX_DAYS = 7;
const PER_BOARD = 5000; // geprüfte Elemente je Board
const PAGE = 100;
const MAIL_LINES = 20;
const KEEP_DAYS = 30;

const dayOf = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
const plus = (day, n) => new Date(Date.parse(day + 'T00:00:00Z') + n * 86400000).toISOString().slice(0, 10);
const DAY = /^\d{4}-\d{2}-\d{2}$/;

const OPEN = `(e.data->>'type' = 'card' AND e.data->>'due' BETWEEN $1 AND $2 AND NOT lower(btrim(COALESCE(e.data->>'status', ''))) = ANY($3::text[]))
  OR (e.data->>'type' = 'comment' AND e.data->'task'->>'due' BETWEEN $1 AND $2 AND COALESCE(e.data->>'resolved', '') <> 'true')
  OR (e.data->>'type' = 'table' AND jsonb_path_exists(e.data, '$.colDefs[*] ? (@.due == true)'))`;
const FIELDS = ['type', 'title', 'due', 'assignee', 'assigneeId', 'coAssignees', 'task', 'colDefs', 'cells', 'rows', 'cols', 'header', 'priv'];

/** Was in einem Element zwischen from und to fällig wird: [{ key, elId, due, label, who: [Personen] }] */
function dueIn(el, from, to) {
  const within = (d) => DAY.test(d) && d >= from && d <= to;
  if (el.type === 'card') return within(el.due || '') && !CardStatus.DONE.test(String(el.status || '').trim()) ? [{ key: el.id, elId: el.id, due: el.due, label: short(el.title), who: assigneesOf(el).map(keyOf) }] : [];
  if (el.type === 'comment') return !el.resolved && el.task && within(el.task.due || '') ? [{ key: el.id, elId: el.id, due: el.task.due, label: short(el.thread?.[0]?.text), who: ['i' + el.task.assigneeId] }] : [];
  if (el.type !== 'table') return [];
  const defs = Array.isArray(el.colDefs) ? el.colDefs : [], { cols } = TableOps.size(el), out = [];
  for (const r of tableRows(el)) {
    const row = el.cells[r.row];
    if (defs.some((d, c) => c < cols && d?.t === 'select' && CardStatus.DONE.test(String(row[c] ?? '').trim()))) continue;
    const days = defs.flatMap((d, c) => (c < cols && d?.t === 'date' && d.due ? [TableFields.parseDate(row[c])] : [])).filter((t) => t !== null).map(TableFields.isoDate).filter(within).sort();
    // Der Inhalt der Zeile steht nur als Prüfsumme im Vermerk
    if (days.length) out.push({ key: `${el.id}|${crypto.createHash('sha256').update(r.label).digest('hex').slice(0, 16)}`, elId: el.id, due: days[0], label: r.label, who: r.names.map((name) => keyOf({ name })) });
  }
  return out;
}

async function run(now = new Date()) {
  const today = dayOf(now);
  if (now.getHours() < FROM_HOUR) return;
  if ((await db.one(`SELECT value->>'day' AS day FROM settings WHERE key = 'due_reminders'`))?.day === today) return;
  const last = plus(today, MAX_DAYS), args = [today, last, CardStatus.WORDS];
  const ids = (await db.patient(`SELECT DISTINCT e.board_id AS id FROM elements e JOIN boards b ON b.id = e.board_id WHERE b.deleted_at IS NULL AND b.archived_at IS NULL AND (${OPEN})`, args)).rows.map((r) => r.id);
  const mine = new Map(); // Person -> Board -> Aufgaben
  for (const id of ids) {
    try {
      for (const [uid, items] of await onBoard(id, args)) {
        if (!mine.has(uid)) mine.set(uid, new Map());
        mine.get(uid).set(id, items);
      }
    } catch (err) {
      log.error('Fällige Aufgaben eines Boards nicht gelesen', { boardId: id, err });
    }
  }
  for (const [uid, list] of mine) {
    try {
      await remind(uid, list, today);
    } catch (err) {
      log.error('Erinnerung an fällige Aufgaben fehlgeschlagen', { userId: uid, err });
    }
  }
  await db.query(`INSERT INTO settings (key, value) VALUES ('due_reminders', jsonb_build_object('day', $1::text)) ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value`, [today]);
  await db.query('DELETE FROM due_told WHERE due < $1', [plus(today, -KEEP_DAYS)]);
}

async function onBoard(id, args) {
  const notify = require('./notify'), out = new Map();
  const found = [];
  for (let after = '', n = 0; n < PER_BOARD;) {
    const rows = (await db.query(
      `SELECT e.id, (SELECT jsonb_object_agg(k, e.data->k) FROM unnest($5::text[]) k WHERE e.data ? k) || jsonb_build_object('status', e.data->'status', 'resolved', e.data->'resolved', 'thread', jsonb_build_array(jsonb_build_object('text', left(e.data#>>'{thread,0,text}', 200)))) AS data
         FROM elements e WHERE e.board_id = $4 AND e.id COLLATE "C" > $6 AND (${OPEN}) ORDER BY e.id COLLATE "C" LIMIT ${PAGE}`, [...args, id, FIELDS, after])).rows;
    for (const r of rows) found.push(...dueIn({ ...r.data, id: r.id }, args[0], args[1]).map((x) => ({ ...x, priv: r.data.priv })));
    n += rows.length;
    if (rows.length < PAGE) break;
    after = rows.at(-1).id;
  }
  if (!found.length) return out;
  const find = resolver((await notify.boardPeople(id, null, { limit: MAX_PEOPLE })).filter((p) => !p.guest));
  for (const x of found) {
    for (const uid of new Set(x.who.map(find).filter(Boolean))) if (!x.priv || String(x.priv) === uid) out.set(uid, [...(out.get(uid) || []), x]);
  }
  return out;
}

async function remind(uid, list, today) {
  const boards = require('./boards'), notify = require('./notify');
  const user = await db.one(`SELECT * FROM users WHERE id = $1 AND status = 'active' AND role <> 'guest' AND due_days IS NOT NULL`, [uid]);
  if (!user) return;
  const until = plus(today, user.due_days);
  const want = new Map([...list].map(([id, items]) => [id, items.filter((x) => x.due <= until)]).filter(([, items]) => items.length));
  if (!want.size) return;
  const all = [];
  for (const [id, items] of want) {
    const { role } = await boards.access(id, user);
    const b = role && (await require('./cold-boards').look(new Map([[id, items.map((x) => x.elId)]]))).get(id);
    if (!b || b.archived) continue;
    const seen = items.filter((x) => {
      const el = b.elements.get(x.elId);
      if (!el || !boards.canSeeElement(b, el, uid, role)) return false;
      // Auf geöffneten Boards gilt der Stand im Speicher: Die Aufgabe kann eben erledigt oder verschoben worden sein
      return !boards.cache.has(id) || dueIn(el, x.due, x.due).some((y) => y.key === x.key && y.who.some((w) => x.who.includes(w)));
    });
    if (!seen.length) continue;
    // Erst vermerken, dann senden: Lieber fehlt nach einem Absturz eine Erinnerung, als dass sie doppelt kommt
    const fresh = new Set((await db.query(
      `INSERT INTO due_told (user_id, board_id, item, due) SELECT $1, $2, x.item, x.due FROM unnest($3::text[], $4::text[]) x(item, due) ON CONFLICT DO NOTHING RETURNING item, due`,
      [uid, id, seen.map((x) => x.key), seen.map((x) => x.due)])).rows.map((r) => `${r.item}|${r.due}`));
    const news = seen.filter((x) => fresh.has(`${x.key}|${x.due}`)).sort((p, q) => (p.due < q.due ? -1 : p.due > q.due ? 1 : 0));
    if (!news.length) continue;
    all.push(...news.map((x) => ({ ...x, boardId: id, boardName: b.name })));
    await notify.create({ boardId: id, boardName: b.name, kind: 'due_soon', actor: null, elementId: news[0].elId, excerpt: news[0].label + (news.length > 1 ? ` +${news.length - 1}` : ''), userIds: [uid], quiet: true });
  }
  if (all.length) await notify.dueSoon({ user, items: all, lines: MAIL_LINES });
}

module.exports = { run, dueIn, dayOf };
