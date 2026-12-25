'use strict';
// Notizfeld zum Board: ein formatierter Text neben der Leinwand, etwa für Ziele, Ablauf oder Ergebnisse. Lesen dürfen es alle, die das Board
// sehen, schreiben alle, die es bearbeiten. Die Rechte prüft die Route. Von wem etwas stammt, steht nirgends. Mitlesende bekommen nur gemeldet,
// dass es einen neuen Stand gibt, und holen ihn über die Route: So gilt für jeden Abruf das Recht dieser Person.
const db = require('./db');
const boards = require('./boards');
const TextRuns = require('../public/js/text-runs.js');
const { HttpError } = require('./http');

const MAX_LENGTH = 20000; // steht auch in der Meldung dazu und in public/js/board-notes.js
const KEPT_SAVES = 200; // so viele Speicherungen anderer darf eine verlorene Antwort alt sein
const TAG_RE = /^[\w-]{8,40}$/;
const clean = (t) => t.replace(/\r\n?/g, '\n').replace(/[\u0000-\u0008\u000b-\u001f\u007f]/g, '');

// tags: Kennungen eigener Speicherungen, auf die keine Antwort kam, durch Komma getrennt. saved nennt die angekommene davon; fremde Kennungen
// erfährt niemand.
async function get(boardId, tags = '') {
  const asked = String(tags || '').slice(0, 1000).split(',').filter((t) => TAG_RE.test(t)).slice(0, 20);
  const row = await db.one('SELECT text, runs, rev, saves FROM board_notes WHERE board_id = $1', [boardId]);
  const hit = row && asked.find((t) => row.saves.includes(t));
  return { ...(row ? { text: row.text, runs: row.runs, rev: row.rev } : { text: '', runs: [], rev: 0 }), ...(hit ? { saved: hit } : {}) };
}

// rev: Stand, auf dem die Änderung beruht (0 = noch leer). Ist er überholt, geht nichts verloren: 409, und der Browser führt beides zusammen.
async function save(boardId, user, role, { text, runs, rev, tag }) {
  if (typeof text !== 'string' || text.length > MAX_LENGTH) throw new HttpError(400, 'Die Notizen zum Board dürfen höchstens 20.000 Zeichen lang sein.');
  if (!Number.isSafeInteger(rev) || rev < 0 || rev > 2 ** 31 - 2 || (tag !== undefined && !(typeof tag === 'string' && TAG_RE.test(tag)))) throw new HttpError(400, 'Ungültige Angabe.');
  const b = await boards.load(boardId);
  if (!b) throw new HttpError(404, 'Board nicht gefunden.');
  boards.assertWritable(b);
  const m = b.session.moderation;
  if (m && m.active && m.editLock && !boards.isFacilitator(b, String(user.id), role)) throw new HttpError(403, 'Die Moderation hat das Bearbeiten gerade gesperrt.', 'edit_lock');
  const t = clean(text), r = TextRuns.clean(runs, t.length), args = [boardId, t, JSON.stringify(r), tag ? [tag] : []];
  // Auch ein geleertes Feld bleibt als Zeile stehen: Sonst begänne die Zählung neu und ein alter Stand passte wieder
  const row = rev
    ? await db.one(`UPDATE board_notes SET text = $2, runs = $3::jsonb, rev = rev + 1, updated_at = now(),
        saves = (saves || $4::text[])[greatest(1, cardinality(saves) + cardinality($4::text[]) - $6::int + 1):] WHERE board_id = $1 AND rev = $5 RETURNING rev`, [...args, rev, KEPT_SAVES])
    : await db.one('INSERT INTO board_notes (board_id, text, runs, saves) VALUES ($1, $2, $3::jsonb, $4::text[]) ON CONFLICT DO NOTHING RETURNING rev', args);
  if (!row) throw new HttpError(409, 'Die Notizen wurden inzwischen von jemand anderem geändert.', 'notes_changed');
  boards.broadcast(boardId, { type: 'boardNotes', rev: row.rev });
  return { rev: row.rev, text: t, runs: r };
}

// In eine Kopie des Boards übernehmen. Verweise auf Elemente zeigen danach auf die Kopie; kam das Ziel nicht mit, meldet der Browser wie immer nur,
// dass es das Ziel nicht (mehr) gibt.
const copy = (fromId, toId, c = db) => c.query(
  `INSERT INTO board_notes (board_id, text, runs) SELECT $2, text, replace(runs::text, '/board/' || $1 || '#el=', '/board/' || $2 || '#el=')::jsonb
     FROM board_notes WHERE board_id = $1 AND text <> '' ON CONFLICT DO NOTHING`, [fromId, toId]);

// Aus einer JSON-Datei in ein neues Board. ids: Elemente darauf. Verweise auf sie führen danach hierher
// (notes.origin: Adresse dieser Installation), andere bleiben. Zu Langes kommt nicht mit (false).
async function fill(boardId, notes, ids, c = db) {
  if (typeof notes?.text !== 'string' || notes.text.length > MAX_LENGTH) return false;
  const t = clean(notes.text), r = TextRuns.clean(notes.runs, t.length);
  const runs = JSON.stringify(r.map((x) => {
    const [, from, id] = /^(https?:\/\/[^/]+)\/board\/[\w-]+#el=([\w-]+)$/.exec(x.l || '') || [];
    return id && ids.has(id) ? { ...x, l: `${notes.origin || from}/board/${boardId}#el=${id}` } : x;
  }));
  if (t) await c.query('INSERT INTO board_notes (board_id, text, runs) VALUES ($1, $2, $3::jsonb)', [boardId, t, runs]);
  return true;
}

module.exports = { MAX_LENGTH, get, save, copy, fill };
