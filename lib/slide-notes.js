'use strict';
// Sprechernotizen zu Frames. Sie stehen bewusst nicht am Element: Elemente gehen an alle, die das Board sehen, die Notizen nur an
// Personen, die es bearbeiten dürfen. Die Rechte prüft die Route.
const db = require('./db');
const boards = require('./boards');
const { HttpError } = require('./http');

const MAX_LENGTH = 5000;
const clean = (t) => t.replace(/\r\n?/g, '\n').replace(/[\u0000-\u0008\u000b-\u001f\u007f]/g, '').trimEnd();

const facilitates = (b, user, role) => boards.isFacilitator(b, String(user.id), role);

// Wie bei Prüfungen: Auch der verbergende Frame selbst zählt als verborgen, seine Notizen beschreiben ja den Inhalt
const frameFor = (b, id, user, role) => {
  const el = b.elements.get(id);
  return el && el.type === 'frame' && boards.canReview(b, el, String(user.id), role) ? el : null;
};

async function list(boardId, user, role) {
  const b = await boards.load(boardId);
  if (!b) throw new HttpError(404, 'Board nicht gefunden.');
  const rows = (await db.query('SELECT element_id, text, rev FROM slide_notes WHERE board_id = $1 AND (NOT restricted OR $2)', [boardId, facilitates(b, user, role)])).rows;
  return rows.filter((r) => frameFor(b, r.element_id, user, role)).map((r) => ({ id: r.element_id, text: r.text, rev: r.rev }));
}

// rev: Stand, auf dem die Änderung beruht (0 = noch keine Notiz). Hat inzwischen jemand anderes gespeichert, geht nichts verloren: 409.
async function save(boardId, elementId, user, role, { text, rev }) {
  if (typeof text !== 'string' || text.length > MAX_LENGTH) throw new HttpError(400, 'Sprechernotizen dürfen höchstens 5000 Zeichen lang sein.');
  if (!Number.isSafeInteger(rev) || rev < 0 || rev > 2 ** 31 - 2) throw new HttpError(400, 'Ungültige Angabe.');
  const b = await boards.load(boardId);
  if (!b) throw new HttpError(404, 'Board nicht gefunden.');
  boards.assertWritable(b);
  const frame = frameFor(b, elementId, user, role);
  if (!frame) throw new HttpError(404, 'Diesen Frame gibt es nicht mehr.');
  const fac = facilitates(b, user, role), m = b.session.moderation;
  // Notizen stehen in keiner Version: Was Teilnehmende während einer Sperre überschrieben, wäre verloren
  if (!fac && ((m && m.active && m.editLock) || frame.modLock)) throw new HttpError(403, 'Die Moderation hat das Bearbeiten gerade gesperrt.');
  // Auch eine geleerte Notiz bleibt als Zeile stehen: Sonst begänne die Zählung neu und ein alter Stand passte wieder
  const row = rev
    ? await db.one('UPDATE slide_notes SET text = $3, rev = rev + 1, restricted = false WHERE board_id = $1 AND element_id = $2 AND rev = $4 AND (NOT restricted OR $5) RETURNING rev', [boardId, elementId, clean(text), rev, fac])
    : await db.one('INSERT INTO slide_notes (board_id, element_id, text) VALUES ($1, $2, $3) ON CONFLICT DO NOTHING RETURNING rev', [boardId, elementId, clean(text)]);
  if (!row) throw new HttpError(409, 'Die Notizen wurden inzwischen von jemand anderem geändert.', 'notes_changed');
  return { rev: row.rev };
}

// Notizen in ein neues Board übernehmen: nur zu Frames, die mitkamen, und nur, was diese Person am bisherigen Board lesen darf.
// Maßgeblich ist der heutige Stand. In einer alten Version kann noch offen liegen, was inzwischen verborgen ist.
// b: das Board, wie es gerade ist. Hier wird nicht geladen, in einer Transaktion bräuchte das eine zweite Verbindung
async function copy(b, toId, user, role, c = db) {
  if (!boards.canEdit(role)) return;
  const ids = [...b.elements.keys()].filter((id) => frameFor(b, id, user, role));
  await c.query(
    `INSERT INTO slide_notes (board_id, element_id, text)
     SELECT $2, n.element_id, n.text FROM slide_notes n JOIN elements e ON e.board_id = $2 AND e.id = n.element_id
      WHERE n.board_id = $1 AND n.text <> '' AND n.element_id = ANY($3::text[]) AND (NOT n.restricted OR $4) ON CONFLICT DO NOTHING`, [b.id, toId, ids, facilitates(b, user, role)]);
}

// In einem verborgenen Bereich gelöscht: Wer danach einen Frame mit derselben Kennung anlegt, kommt so nicht an die alte Notiz
const restrict = (c, boardId, ids) => c.query('UPDATE slide_notes SET restricted = true WHERE board_id = $1 AND element_id = ANY($2::text[])', [boardId, ids]);
const release = (boardId, ids) => db.query('UPDATE slide_notes SET restricted = false WHERE board_id = $1 AND element_id = ANY($2::text[]) AND restricted', [boardId, ids]);

// Ein gelöschter Frame lässt sich zurückholen (Aktivität, Versionen): Seine Notizen bleiben so lange wie der Papierkorb
async function cleanup(days) {
  await db.patient(`UPDATE slide_notes n SET orphan_since = CASE WHEN n.orphan_since IS NULL THEN now() END
    WHERE (n.orphan_since IS NULL) <> EXISTS (SELECT 1 FROM elements e WHERE e.board_id = n.board_id AND e.id = n.element_id)`);
  await db.patient('DELETE FROM slide_notes WHERE orphan_since < now() - make_interval(days => $1)', [days]);
}

module.exports = { MAX_LENGTH, list, save, copy, restrict, release, cleanup };
