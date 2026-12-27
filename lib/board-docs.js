'use strict';
// Dokumente auf dem Board öffnen und speichern. Der Inhalt hängt am Element (lib/doc-body.js) und geht nur hier hinaus, auf ausdrücklichen Abruf und nach
// derselben Regel wie das Element selbst (boards.canSeeElement). Gespeichert wird über boards.applyOps: So gelten Archiv, Moderation, Ebenen, verborgene
// Bereiche, Prüfungssperren, privater Modus und Inkognito-Modus wie bei jeder anderen Änderung. Andere erfahren über das Element nur den neuen Stand
// (docRev) und die Vorschau und holen den Text selbst.
const db = require('./db');
const boards = require('./boards');
const boardConfig = require('./board-config');
const docBody = require('./doc-body');
const DocFormat = require('../public/js/doc-format.js');
const { HttpError } = require('./http');

const { BODY } = docBody;
const KEPT_SAVES = 200; // so viele Speicherungen anderer darf eine verlorene Antwort alt sein
const TAG_RE = /^[\w-]{8,40}$/;

const REFUSED = {
  editLock: ['Die Moderation hat das Bearbeiten gerade gesperrt.', 'edit_lock'],
  modLock: ['Dieses Element hat die Moderation für Teilnehmende gesperrt.', 'edit_lock'],
  layerLock: ['Die Ebene dieses Dokuments ist gesperrt.', 'edit_lock'],
  reviewLock: ['Dieser Bereich wird gerade geprüft und ist dafür gesperrt.', 'edit_lock'],
  concealed: ['Dieser Bereich ist verborgen. Nur der Besitzer oder die Moderation kann hier etwas ändern.', 'edit_lock'],
  archived: ['Dieses Board ist archiviert und schreibgeschützt.', 'archived'],
  docSpace: [boards.DOC_SPACE, 'doc_space'],
  incognitoLate: ['Der Inkognito-Modus ist beendet. Diese Änderungen lassen sich nicht mehr ohne Namen übernehmen.', 'incognito_over'],
};

// Fremde private und verborgene Dokumente gibt es für diese Person nicht: Die Antwort unterscheidet sie nicht von gelöschten
async function find(boardId, eid, user, role) {
  const b = await boards.load(boardId);
  const el = b && !b.removed && boards.validId(eid) ? b.elements.get(eid) : null;
  if (!docBody.isDoc(el) || !boards.canSeeElement(b, el, String(user.id), role)) throw new HttpError(404, 'Dieses Dokument gibt es hier nicht (mehr).', 'doc_gone');
  return { b, el };
}

// Ein eben gelöschtes Dokument, um es woanders einzufügen (Ausschneiden): nur wer bearbeitet, denn auch auf dem Board selbst holen es nur diese
// Personen zurück, und nach denselben Regeln (seesGone in doc-body.js, lost).
async function findGone(boardId, eid, user, role) {
  const b = await boards.load(boardId);
  if (!b || b.removed || !boards.validId(eid) || b.elements.has(eid) || !boards.canEdit(role)) return null;
  const uid = String(user.id), kept = b.deletedDocs?.get(eid);
  if (kept) return docBody.seesGone(kept, uid, boards.isFacilitator(b, uid, role)) ? kept.body : null;
  return (await lost(b, [{ op: 'upsert', el: { id: eid, type: 'doc' } }], uid, role))?.get(eid) || null;
}

// tags: Kennungen eigener Speicherungen, auf die keine Antwort kam. saved nennt die angekommene davon, fremde Kennungen erfährt niemand.
async function get(boardId, eid, user, role, tags = '', gone = false) {
  const body = gone && await findGone(boardId, eid, user, role);
  if (body) return { text: body.text, runs: body.runs, rev: body.rev };
  const { el } = await find(boardId, eid, user, role);
  const { text, runs, rev, saves } = el[BODY];
  const hit = String(tags || '').slice(0, 1000).split(',').filter((t) => TAG_RE.test(t)).slice(0, 20).find((t) => saves.includes(t));
  return { text, runs, rev, ...(hit ? { saved: hit } : {}) };
}

// Ging der Inkognito-Modus zu Ende, während diese Änderung entstand, fragt der Browser, ob sie mit Namen gelten soll. Eine Nachfrist gibt es für
// Dokumente nicht: In vielen kleinen Schritten ließe sich darin ein fremder Text namenlos leeren.
function assertNotLate(b, asked) {
  if (asked !== true || boards.isIncognito(b)) return;
  throw new HttpError(409, ...REFUSED.incognitoLate);
}

// rev: Stand, auf dem die Änderung beruht. Ist er überholt, geht nichts verloren: 409, und der Browser führt beides zusammen.
async function save(boardId, eid, user, role, { text, runs, rev, tag, incognito }) {
  const wrong = docBody.problem({ text, runs });
  if (wrong) throw new HttpError(400, wrong);
  if (!Number.isSafeInteger(rev) || rev < 0 || (tag !== undefined && !(typeof tag === 'string' && TAG_RE.test(tag)))) throw new HttpError(400, 'Ungültige Angabe.');
  if (!boards.canEdit(role)) throw new HttpError(403, 'Du darfst dieses Board nur ansehen.');
  const { b, el } = await find(boardId, eid, user, role);
  // Ab hier kein await: Der Stand darf sich zwischen Prüfen und Übernehmen nicht ändern
  boards.assertWritable(b);
  if (b.restoring) throw new HttpError(409, 'Board wird gerade wiederhergestellt.');
  const old = el[BODY];
  if (old.rev !== rev) throw new HttpError(409, 'Das Dokument wurde inzwischen von jemand anderem geändert.', 'notes_changed');
  if (el.locked && el.locked !== 'text') throw new HttpError(409, 'Dieses Element ist gesperrt. Entsperre es zuerst.', 'edit_lock');
  if (boardConfig.layerLocked(b.session, el)) throw new HttpError(403, ...REFUSED.layerLock);
  const own = docBody.cleanText(text);
  const next = { text: own, runs: DocFormat.cleanRuns(runs, own.length), rev: docBody.nextRev(old.rev), saves: tag ? [...old.saves, tag].slice(-KEPT_SAVES) : old.saves };
  assertNotLate(b, incognito);
  // Ohne Kennung der Verbindung: Auch das eigene Fenster bekommt Vorschau und Stand über den Live-Stream
  const sender = { uid: String(user.id), role, user: { name: user.display_name || user.username, color: user.color, clientId: null, guest: user.role === 'guest' } };
  const reply = boards.applyOps(b, [{ op: 'upsert', el: { ...el }, [BODY]: next }], sender);
  if (b.elements.get(eid)?.[BODY] !== next) throw new HttpError(403, ...(REFUSED[reply.blocked] || ['Die Änderung wurde nicht übernommen.']));
  return { rev: next.rev, text: next.text, runs: next.runs };
}

/**
 * Vor dem Übernehmen von Änderungen: Kommt ein gelöschtes Dokument zurück (Rückgängig, Ausschneiden und Einfügen) und kennt der Speicher seinen Inhalt nicht
 * mehr, etwa nach einem Neustart, holt ihn das hier aus der Aufbewahrung. Nur, was diese Person sehen darf: Verborgenes bekommt nur die Moderation,
 * Privates wird nie aufbewahrt. Liefert Kennung → Inhalt oder null.
 */
async function lost(b, ops, uid, role) {
  const ids = new Set();
  for (const o of ops) {
    if (o?.op !== 'upsert' || !docBody.isDoc(o.el) || b.elements.has(o.el.id) || ids.size >= 200) continue;
    for (const id of [o.el.id, docBody.sourceOf(b, o.el)]) if (boards.validId(id) && !b.elements.has(id) && !b.deletedDocs?.has(id)) ids.add(id);
  }
  if (!ids.size) return null;
  if (b.trash.size || b.flushing) await boards.flushBoard(b.id);
  const rows = (await db.query(`SELECT id, data FROM deleted_elements WHERE board_id = $1 AND id = ANY($2::text[]) AND type = 'doc' AND ($3 OR NOT concealed)`,
    [b.id, [...ids], boards.isFacilitator(b, uid, role)])).rows;
  return new Map(rows.map((r) => [r.id, docBody.rawBody(r.data.body)]));
}

module.exports = { get, save, lost };
