'use strict';
const log = require('./log').child('activity');
// Aktivitätsverlauf je Board: wer hat wann was erstellt, geändert, gelöscht oder kommentiert.
// Viele kleine Änderungen derselben Person am selben Element werden innerhalb von fünf Minuten zu einem Eintrag
// zusammengefasst (Zähler), damit der Verlauf lesbar bleibt und die Datenbank nicht mit jedem Tastendruck wächst.
const db = require('./db');
const TableOps = require('../public/js/table-ops.js');

const MERGE_MS = 5 * 60000;
const KEEP_DAYS = 90;
const KEEP_PER_BOARD = 2000;
const MAX_TRIES = 720; // so oft im 5-s-Takt, also etwa eine Stunde lang, versucht der Puffer es nach einem Fehler der Datenbank erneut
const KINDS = new Set(['created', 'changed', 'deleted', 'commented', 'resolved', 'reopened', 'assigned', 'renamed', 'revealed', 'restored', 'recorded', 'owner', 'archived', 'unarchived', 'recovered', 'fieldRemoved', 'classified']);
// Diese Arten zählen beim Zusammenfassen hoch („3×“); einmalige Ereignisse ohne Element werden nie zusammengefasst
const COUNTED = new Set(['changed', 'revealed', 'commented']);
const SINGLE = new Set(['restored', 'recorded', 'owner', 'archived', 'unarchived', 'fieldRemoved', 'classified']);

const buffer = new Map(); // boardId -> Map(key -> { row, dbId, lastAt, dirty })

const ANON = Object.freeze({ userId: null, name: 'Anonym', color: '#868e96' });
const NAMELESS = ['assigned', 'mention_text']; // Meldungen, die sonst die Person hinter einem anonymen Beitrag nennen

const text = TableOps.cellText;
// Beitrag eines Kommentars in einer Zeile; ein Bild oder eine Sprachnachricht ohne Text bekommt ein Zeichen, das keine Übersetzung braucht
const messageLabel = (m) => text((m && m.text) || (m && m.images && m.images.length ? '🖼️' : m && m.voice ? '🎤' : ''));

// Kurze Beschreibung eines Elements für den Verlauf (ohne Bilddaten oder lange Texte)
function labelOf(el) {
  if (!el) return '';
  let t = el.title || el.text || el.label || el.char || '';
  if (!t && el.type === 'table' && Array.isArray(el.cells)) t = (el.cells[0] || []).filter(Boolean).slice(0, 80).map((c) => text(c).slice(0, 1000)).join(' · ');
  if (!t && el.type === 'comment' && Array.isArray(el.thread) && el.thread[0]) t = messageLabel(el.thread[0]);
  return text(t).slice(0, 5000).replace(/\s+/g, ' ').trim().slice(0, 80);
}

// actor: { userId, name, color }
function record(boardId, actor, kind, el = null, { label, count = 1 } = {}) {
  if (!KINDS.has(kind) || !actor) return;
  // Private Elemente erscheinen erst nach dem Aufdecken im Verlauf
  if (el && el.priv) return;
  const now = Date.now();
  if (!buffer.has(boardId)) buffer.set(boardId, new Map());
  const map = buffer.get(boardId);
  // Erstellen und sofortiges Weiterbearbeiten zählt als „erstellt“
  const base = `${actor.userId}|${el ? el.id : '-'}|`;
  const key = SINGLE.has(kind) ? base + kind + '|' + now + Math.random() : base + (kind === 'changed' && map.has(base + 'created') ? 'created' : kind);
  const cur = map.get(key);
  if (cur && now - cur.lastAt < MERGE_MS) {
    // Weiterbearbeiten direkt nach dem Erstellen bleibt ein „erstellt“ ohne Zähler
    if (COUNTED.has(kind) && cur.row.kind === kind) cur.row.count += count;
    if (el) cur.row.label = label ?? labelOf(el) ?? cur.row.label;
    cur.lastAt = now;
    cur.dirty = true;
    return;
  }
  map.set(key, {
    row: {
      board_id: boardId, user_id: actor.userId || null, user_name: actor.name || '', user_color: actor.color || null, kind,
      element_id: el ? el.id : null, element_type: el ? el.type : null, label: label ?? labelOf(el), count,
    },
    dbId: null, lastAt: now, dirty: true,
  });
}

// Diese Elemente liegen jetzt in einem verborgenen Bereich: Ihre Einträge bleiben, aber ohne Auszug. Läuft gerade ein Speichern, trägt es vielleicht noch
// den alten Text ein. Darum gelten die Einträge im Puffer als geändert und werden danach noch einmal geschrieben.
function conceal(boardId, ids) {
  if (!ids.length) return;
  const covered = new Set(ids);
  for (const e of buffer.get(boardId)?.values() || []) {
    if (!covered.has(e.row.element_id)) continue;
    e.row.label = '';
    e.dirty = true;
  }
  db.query(`UPDATE board_activity SET label = '' WHERE board_id = $1 AND element_id = ANY($2::text[]) AND label <> ''`, [boardId, ids])
    .catch((err) => log.error('Auszüge im Aktivitätsverlauf nicht entfernt', { boardId, err }));
}

// Diese Elemente sind jetzt anonym: Auch ihre Einträge von vorher nennen niemanden mehr. Hier geschieht es im Puffer, das Gespeicherte ändert unname zusammen
// mit den Elementen (saveNameless in boards.js), und bis dahin lassen die Abfragen die Namen weg (watchNameless). Der Schlüssel im Puffer bleibt: Er ist nur im Speicher, und weiter
// geht es unter dem ohne Person. So bleiben die Einträge verschiedener Personen für sich, keiner geht verloren.
function forgetNames(boardId, ids) {
  expectNameless(boardId, ids);
  const those = new Set(ids);
  for (const { row } of buffer.get(boardId)?.values() || []) if (those.has(row.element_id)) Object.assign(row, { user_id: ANON.userId, user_name: ANON.name, user_color: ANON.color });
}

/** Dasselbe für das Gespeicherte, auch für Meldungen zu diesen Elementen. c: laufende Transaktion. Vorher settled abwarten. */
async function unname(c, boardId, ids) {
  if (!ids.length) return;
  await c.query(`UPDATE board_activity SET user_id = NULL, user_name = $3, user_color = $4
    WHERE board_id = $1 AND element_id = ANY($2::text[]) AND (user_id IS NOT NULL OR user_name IS DISTINCT FROM $3 OR user_color IS DISTINCT FROM $4)`, [boardId, ids, ANON.name, ANON.color]);
  await c.query(`UPDATE notifications SET actor_id = NULL, actor_name = $3
    WHERE board_id = $1 AND element_id = ANY($2::text[]) AND kind = ANY($4::text[]) AND (actor_id IS NOT NULL OR actor_name IS DISTINCT FROM $3)`, [boardId, ids, ANON.name, NAMELESS]);
}

// Diese Elemente werden gerade anonym, oder sie sind es und die Datenbank weiß noch nichts davon. Eine laufende Abfrage hat vielleicht noch den alten Stand:
// Sie erfährt auch, was während ihr dazukommt.
const watching = new Set();
function expectNameless(boardId, ids) {
  for (const seen of watching) for (const id of ids) seen.add(`${boardId}|${id}`);
}
/** query liest Zeilen mit Namen. Liefert sie und isNameless(board, element) */
async function watchNameless(query) {
  const seen = new Set();
  for (const b of require('./boards').cache.values()) for (const ids of [b.newAnon, b.turning]) for (const id of ids || []) seen.add(`${b.id}|${id}`);
  watching.add(seen);
  try {
    return { rows: (await query()).rows, isNameless: (boardId, id) => seen.has(`${boardId}|${id}`) };
  } finally {
    watching.delete(seen);
  }
}
/** Für Abfragen: Das Entfernen der Namen steht noch aus. row: Zeile mit board_id und element_id */
const PENDING = (row) => `EXISTS (SELECT 1 FROM anon_pending ap WHERE ap.board_id = ${row}.board_id AND ap.element_id = ${row}.element_id)`;

/** Wie unname. Misslingt es, bleibt es vorgemerkt, auch über einen Neustart hinweg: Der Beitrag selbst muss darauf nicht warten. */
async function unnameLater(boardId, ids) {
  try {
    await unname(db, boardId, ids);
  } catch (err) {
    await db.query('INSERT INTO anon_pending (board_id, element_id) SELECT $1, unnest($2::text[]) ON CONFLICT DO NOTHING', [boardId, ids]);
    log.error('Namen anonymer Beiträge noch nicht entfernt, es wird nachgeholt', { boardId, err });
  }
}

async function catchUp() {
  const rows = (await db.query('SELECT board_id, array_agg(element_id) AS ids FROM anon_pending GROUP BY board_id')).rows;
  for (const { board_id: id, ids } of rows) {
    try {
      await settled(id);
      await db.tx(async (c) => {
        await unname(c, id, ids);
        await c.query('DELETE FROM anon_pending WHERE board_id = $1 AND element_id = ANY($2::text[])', [id, ids]);
      });
    } catch (err) {
      log.warn('Namen anonymer Beiträge ließen sich noch nicht entfernen', { boardId: id, err });
    }
  }
}
let catching = null;
setInterval(() => { catching = catching || catchUp().catch((err) => log.warn('Ausstehende Namen konnten nicht geprüft werden', { err })).finally(() => { catching = null; }); }, 60000).unref();

/** Wartet, bis ein laufendes Speichern fertig ist: Es trägt vielleicht noch Namen ein. */
const settled = async (boardId) => { await flushing.get(boardId)?.catch(() => {}); };

// Je Board ein Speichern nach dem anderen: Wer auf die Einträge eines Boards wartet, wartet nicht auf die aller anderen
const flushing = new Map(); // boardId -> Promise
// boardId: nur den Puffer dieses Boards schreiben, wenn jemand auf dessen Einträge wartet
async function flush(boardId = null) {
  for (const id of boardId === null ? [...buffer.keys()] : [boardId]) {
    while (flushing.has(id)) await flushing.get(id);
    if (!buffer.has(id)) continue;
    const run = writeBoard(id).finally(() => flushing.delete(id));
    flushing.set(id, run);
    await run;
  }
}

const BATCH = 500;
const INSERT = `WITH src AS MATERIALIZED (
    SELECT nextval(pg_get_serial_sequence('board_activity', 'id')) AS id, x.* FROM (
      SELECT * FROM unnest($2::bigint[], $3::text[], $4::text[], $5::text[], $6::text[], $7::text[], $8::text[], $9::int[], $10::float8[]) WITH ORDINALITY
        AS t(user_id, user_name, user_color, kind, element_id, element_type, label, count, at, n) ORDER BY n) x),
  ins AS (
    INSERT INTO board_activity (id, board_id, user_id, user_name, user_color, kind, element_id, element_type, label, count, at)
    SELECT src.id, $1, u.id, src.user_name, src.user_color, src.kind, src.element_id, src.element_type, src.label, src.count, to_timestamp(src.at / 1000.0)
      FROM src LEFT JOIN users u ON u.id = src.user_id WHERE EXISTS (SELECT 1 FROM boards WHERE id = $1) RETURNING id)
  SELECT src.n, ins.id FROM src LEFT JOIN ins ON ins.id = src.id`;
const UPDATE = `UPDATE board_activity a SET count = x.count, label = x.label, at = to_timestamp(x.at / 1000.0)
  FROM unnest($1::bigint[], $2::int[], $3::text[], $4::float8[]) AS x(id, count, label, at) WHERE a.id = x.id`;

// Mehrere Einträge in einer Anweisung. Was sich währenddessen ändert, gilt wieder als geändert und kommt beim nächsten Mal dran.
async function writeBatch(boardId, list, known) {
  const col = (pick) => list.map(pick);
  if (known) return db.query(UPDATE, [col((e) => e.dbId), col((e) => e.row.count), col((e) => e.row.label), col((e) => e.lastAt)]);
  const rows = (await db.query(INSERT, [boardId, col((e) => (/^\d+$/.test(String(e.row.user_id)) ? e.row.user_id : null)), ...['user_name', 'user_color', 'kind', 'element_id', 'element_type', 'label', 'count'].map((k) => col((e) => e.row[k])),
    col((e) => e.lastAt)])).rows;
  const ids = new Map(rows.map((r) => [Number(r.n), r.id]));
  list.forEach((e, i) => { e.dbId = ids.get(i + 1) || -1; }); // -1: Board inzwischen gelöscht
}

async function writeSome(boardId, list, known) {
  for (const e of list) e.dirty = false;
  try {
    await writeBatch(boardId, list, known);
    for (const e of list) e.tries = 0;
  } catch (err) {
    const invalid = String(err.code || '').startsWith('22');
    // Ein ungültiger Eintrag soll die übrigen nicht mitreißen: einzeln weiter
    if (invalid && list.length > 1) {
      for (const e of list) await writeSome(boardId, [e], known);
      return;
    }
    // Datenbank gerade nicht erreichbar: bleibt vorgemerkt. Ungültige Daten werden auch beim nächsten Mal nicht gültig.
    for (const e of list) if (!invalid && (e.tries = (e.tries || 0) + 1) < MAX_TRIES) e.dirty = true;
    log.warn('Aktivität konnte nicht gespeichert werden', { boardId, count: list.length, err });
  }
}

async function writeBoard(boardId) {
  const map = buffer.get(boardId), now = Date.now();
  const due = [...map.values()].filter((e) => e.dirty);
  for (const known of [false, true]) {
    const list = due.filter((e) => !!e.dbId === known);
    for (let i = 0; i < list.length; i += BATCH) await writeSome(boardId, list.slice(i, i + BATCH), known);
  }
  for (const [key, e] of map) if (!e.dirty && now - e.lastAt > MERGE_MS) map.delete(key);
  if (!map.size && buffer.get(boardId) === map) buffer.delete(boardId);
}

// Kommt der Takt nicht hinterher, wartet der nächste auf den laufenden
let ticking = null;
const tick = () => (ticking = ticking || flush().finally(() => { ticking = null; }));
const timer = setInterval(tick, 5000);
timer.unref();
// Beim Beenden: Takt anhalten und Restpuffer speichern
async function stop() {
  clearInterval(timer);
  await flush();
}

// Alte Einträge entfernen (täglich). Gekürzt wird nur, wo zu viele stehen, ein Board nach dem anderen.
async function prune() {
  try {
    await db.patient(`DELETE FROM board_activity WHERE at < now() - $1 * interval '1 day'`, [KEEP_DAYS]);
    const full = (await db.patient('SELECT board_id FROM board_activity GROUP BY board_id HAVING count(*) > $1', [KEEP_PER_BOARD])).rows;
    for (const { board_id: id } of full) {
      await db.query(`DELETE FROM board_activity WHERE board_id = $1 AND (at, id) <= (SELECT at, id FROM board_activity WHERE board_id = $1 ORDER BY at DESC, id DESC OFFSET $2 LIMIT 1)`, [id, KEEP_PER_BOARD]);
    }
  } catch (err) {
    log.warn('Aktivitätsverlauf konnte nicht bereinigt werden', { err });
  }
}
setInterval(prune, 24 * 3600000).unref();
setTimeout(prune, 60000).unref();

// Blättern über (Zeitpunkt, ID): zusammengefasste Einträge wandern zeitlich nach oben, behalten aber ihre ID.
// before = „<Zeitpunkt in ms>:<ID>“ des letzten bereits geladenen Eintrags
async function list(boardId, { before = null, limit = 50 } = {}) {
  await flush(boardId);
  const m = /^(\d{1,15}):(\d{1,18})$/.exec(String(before || ''));
  const { rows, isNameless } = await watchNameless(() => db.query(
    `SELECT id, user_id, user_name, user_color, kind, element_id, element_type, label, count, date_trunc('milliseconds', at) AS at, ${PENDING('board_activity')} AS nameless
       FROM board_activity
      WHERE board_id = $1 AND ($2::float8 IS NULL OR (date_trunc('milliseconds', at), id) < (to_timestamp($2::float8 / 1000.0), $3::bigint))
      ORDER BY date_trunc('milliseconds', at) DESC, id DESC LIMIT $4`,
    [boardId, m ? Number(m[1]) : null, m ? m[2] : null, Math.max(1, Math.min(200, Number(limit) || 50))]));
  return rows.map((r) => (r.nameless || isNameless(boardId, r.element_id) ? { ...r, user_id: null, user_name: ANON.name, user_color: ANON.color } : r)).map((r) => ({
    id: String(r.id), userId: r.user_id ? String(r.user_id) : null, user: r.user_name, color: r.user_color, kind: r.kind,
    elementId: r.element_id, elementType: r.element_type, label: r.label || '', count: r.count, at: new Date(r.at).getTime(),
  }));
}

// Einzelne Ereignisse für die Neuigkeiten eines Boards, neueste zuerst: ohne Elemente, also auch ohne Verborgenes und Privates
const MILESTONES = ['owner', 'archived', 'unarchived', 'restored', 'recorded', 'classified'];
async function milestones(boardId) {
  await flush(boardId);
  const rows = (await db.query('SELECT user_name, kind, label, at FROM board_activity WHERE board_id = $1 AND kind = ANY($2::text[]) AND element_id IS NULL ORDER BY at DESC, id DESC LIMIT 100', [boardId, MILESTONES])).rows;
  return rows.map((r) => ({ kind: r.kind, at: new Date(r.at).getTime(), by: r.user_name || '', label: r.label || '' }));
}

module.exports = { ANON, NAMELESS, prune, milestones, messageLabel, record, conceal, forgetNames, unname, unnameLater, catchUp, watchNameless, expectNameless, PENDING, settled, flush, stop, list, labelOf };
