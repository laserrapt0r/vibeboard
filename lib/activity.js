'use strict';
const log = require('./log').child('activity');
// Aktivitätsverlauf je Board: wer hat wann was erstellt, geändert, gelöscht oder kommentiert.
// Viele kleine Änderungen derselben Person am selben Element werden innerhalb von fünf Minuten zu einem Eintrag
// zusammengefasst (Zähler), damit der Verlauf lesbar bleibt und die Datenbank nicht mit jedem Tastendruck wächst.
const db = require('./db');

const MERGE_MS = 5 * 60000;
const KEEP_DAYS = 90;
const KEEP_PER_BOARD = 2000;
const MAX_TRIES = 720; // so oft im 5-s-Takt, also etwa eine Stunde lang, versucht der Puffer es nach einem Fehler der Datenbank erneut
const KINDS = new Set(['created', 'changed', 'deleted', 'commented', 'resolved', 'reopened', 'assigned', 'renamed', 'revealed', 'restored', 'recorded', 'owner', 'archived', 'unarchived', 'recovered', 'fieldRemoved', 'classified']);
// Diese Arten zählen beim Zusammenfassen hoch („3×“); einmalige Ereignisse ohne Element werden nie zusammengefasst
const COUNTED = new Set(['changed', 'revealed', 'commented']);
const SINGLE = new Set(['restored', 'recorded', 'owner', 'archived', 'unarchived', 'fieldRemoved', 'classified']);

const buffer = new Map(); // boardId -> Map(key -> { row, dbId, lastAt, dirty })

// Beitrag eines Kommentars in einer Zeile; ein Bild oder eine Sprachnachricht ohne Text bekommt ein Zeichen, das keine Übersetzung braucht
const messageLabel = (m) => String((m && m.text) || (m && m.images && m.images.length ? '🖼️' : m && m.voice ? '🎤' : ''));

// Kurze Beschreibung eines Elements für den Verlauf (ohne Bilddaten oder lange Texte)
function labelOf(el) {
  if (!el) return '';
  let t = el.title || el.text || el.label || el.char || '';
  if (!t && el.type === 'table' && Array.isArray(el.cells)) t = (el.cells[0] || []).filter(Boolean).join(' · ');
  if (!t && el.type === 'comment' && Array.isArray(el.thread) && el.thread[0]) t = messageLabel(el.thread[0]);
  return String(t).replace(/\s+/g, ' ').trim().slice(0, 80);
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

// Läuft gerade ein Speichern, warten Aufrufer darauf (statt sofort zurückzukehren) und speichern danach erneut
let flushing = null;
// boardId: nur den Puffer dieses Boards schreiben, wenn jemand auf dessen Einträge wartet
async function flush(boardId = null) {
  while (flushing) await flushing;
  flushing = doFlush(boardId);
  try {
    await flushing;
  } finally {
    flushing = null;
  }
}

async function doFlush(boardId) {
  const now = Date.now();
  for (const [bid, map] of buffer) {
    if (boardId !== null && bid !== boardId) continue;
    for (const [key, e] of map) {
      if (e.dirty) {
        e.dirty = false;
        const r = e.row;
        try {
          if (e.dbId) {
            await db.query('UPDATE board_activity SET count = $2, label = $3, at = to_timestamp($4 / 1000.0) WHERE id = $1', [e.dbId, r.count, r.label, e.lastAt]);
          } else {
            const row = await db.one(
              `INSERT INTO board_activity (board_id, user_id, user_name, user_color, kind, element_id, element_type, label, count, at)
               SELECT $1, u.id, $3, $4, $5, $6, $7, $8, $9, to_timestamp($10 / 1000.0)
                 FROM (SELECT 1) x LEFT JOIN users u ON u.id = $2
                WHERE EXISTS (SELECT 1 FROM boards WHERE id = $1)
               RETURNING id`,
              [bid, /^\d+$/.test(String(r.user_id)) ? r.user_id : null, r.user_name, r.user_color, r.kind, r.element_id, r.element_type, r.label, r.count, e.lastAt]);
            e.dbId = row ? row.id : -1;
          }
          e.tries = 0;
        } catch (err) {
          // Datenbank gerade nicht erreichbar: bleibt vorgemerkt. Ungültige Daten werden auch beim nächsten Mal nicht gültig.
          if (!String(err.code || '').startsWith('22') && (e.tries = (e.tries || 0) + 1) < MAX_TRIES) e.dirty = true;
          log.warn('Aktivität konnte nicht gespeichert werden', { boardId: bid, err });
        }
      }
      if (!e.dirty && now - e.lastAt > MERGE_MS) map.delete(key);
    }
    if (!map.size) buffer.delete(bid);
  }
}

const timer = setInterval(() => flush(), 5000);
timer.unref();
// Beim Beenden: Takt anhalten und Restpuffer speichern
async function stop() {
  clearInterval(timer);
  await flush();
}

// Alte Einträge entfernen (täglich)
async function prune() {
  try {
    await db.query(`DELETE FROM board_activity WHERE at < now() - $1 * interval '1 day'`, [KEEP_DAYS]);
    await db.query(
      `DELETE FROM board_activity a USING (
         SELECT id FROM (SELECT id, row_number() OVER (PARTITION BY board_id ORDER BY at DESC) AS n FROM board_activity) x WHERE n > $1
       ) old WHERE a.id = old.id`, [KEEP_PER_BOARD]);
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
  const rows = (await db.query(
    `SELECT id, user_id, user_name, user_color, kind, element_id, element_type, label, count, date_trunc('milliseconds', at) AS at
       FROM board_activity
      WHERE board_id = $1 AND ($2::float8 IS NULL OR (date_trunc('milliseconds', at), id) < (to_timestamp($2::float8 / 1000.0), $3::bigint))
      ORDER BY date_trunc('milliseconds', at) DESC, id DESC LIMIT $4`,
    [boardId, m ? Number(m[1]) : null, m ? m[2] : null, Math.max(1, Math.min(200, Number(limit) || 50))])).rows;
  return rows.map((r) => ({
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

module.exports = { milestones, messageLabel, record, conceal, flush, stop, list, labelOf };
