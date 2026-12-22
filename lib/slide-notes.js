'use strict';
// Sprechernotizen zu Frames. Sie stehen bewusst nicht am Element: Elemente gehen an alle, die das Board sehen, die Notizen nur an
// Personen, die es bearbeiten dürfen. Die Rechte prüft die Route.
const db = require('./db');
const boards = require('./boards');
const { HttpError } = require('./http');

const MAX_LENGTH = 5000;
const clean = (t) => t.replace(/\r\n?/g, '\n').replace(/[\u0000-\u0008\u000b-\u001f\u007f]/g, '').trimEnd();

const frameFor = (b, id, user, role) => {
  const el = b.elements.get(id);
  return el && el.type === 'frame' && boards.canSeeElement(b, el, String(user.id), role) ? el : null;
};

async function list(boardId, user, role) {
  const b = await boards.load(boardId);
  if (!b) throw new HttpError(404, 'Board nicht gefunden.');
  const rows = (await db.query('SELECT element_id, text, rev FROM slide_notes WHERE board_id = $1', [boardId])).rows;
  return rows.filter((r) => frameFor(b, r.element_id, user, role)).map((r) => ({ id: r.element_id, text: r.text, rev: r.rev }));
}

// rev: Stand, auf dem die Änderung beruht (0 = noch keine Notiz). Hat inzwischen jemand anderes gespeichert, geht nichts verloren: 409.
async function save(boardId, elementId, user, role, { text, rev }) {
  if (typeof text !== 'string' || text.length > MAX_LENGTH) throw new HttpError(400, 'Sprechernotizen dürfen höchstens 5000 Zeichen lang sein.');
  if (!Number.isSafeInteger(rev) || rev < 0 || rev > 2 ** 31 - 2) throw new HttpError(400, 'Ungültige Angabe.');
  const b = await boards.load(boardId);
  if (!b) throw new HttpError(404, 'Board nicht gefunden.');
  boards.assertWritable(b);
  if (!frameFor(b, elementId, user, role)) throw new HttpError(404, 'Diesen Frame gibt es nicht mehr.');
  // Auch eine geleerte Notiz bleibt als Zeile stehen: Sonst begänne die Zählung neu und ein alter Stand passte wieder
  const row = rev
    ? await db.one('UPDATE slide_notes SET text = $3, rev = rev + 1 WHERE board_id = $1 AND element_id = $2 AND rev = $4 RETURNING rev', [boardId, elementId, clean(text), rev])
    : await db.one('INSERT INTO slide_notes (board_id, element_id, text) VALUES ($1, $2, $3) ON CONFLICT DO NOTHING RETURNING rev', [boardId, elementId, clean(text)]);
  if (!row) throw new HttpError(409, 'Die Notizen wurden inzwischen von jemand anderem geändert.', 'notes_changed');
  return { rev: row.rev };
}

// Notizen der Frames übernehmen, die es im neuen Board gibt
const copy = (fromId, toId, c = db) => c.query(
  `INSERT INTO slide_notes (board_id, element_id, text)
   SELECT $2, n.element_id, n.text FROM slide_notes n JOIN elements e ON e.board_id = $2 AND e.id = n.element_id
    WHERE n.board_id = $1 AND n.text <> '' ON CONFLICT DO NOTHING`, [fromId, toId]);

// Ein gelöschter Frame lässt sich zurückholen (Aktivität, Versionen): Seine Notizen bleiben so lange wie der Papierkorb
async function cleanup(days) {
  await db.query(`UPDATE slide_notes n SET orphan_since = CASE WHEN n.orphan_since IS NULL THEN now() END
    WHERE (n.orphan_since IS NULL) <> EXISTS (SELECT 1 FROM elements e WHERE e.board_id = n.board_id AND e.id = n.element_id)`);
  await db.query('DELETE FROM slide_notes WHERE orphan_since < now() - make_interval(days => $1)', [days]);
}

module.exports = { MAX_LENGTH, list, save, copy, cleanup };
