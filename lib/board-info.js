'use strict';
// Beschreibung, Symbol und Status eines Boards. Alle mit Zugriff sehen sie; wer sie geändert hat, wird nirgends vermerkt.
const db = require('./db');
const { HttpError } = require('./http');
const { STATUS } = require('./sanitize');

const MAX_DESCRIPTION = 300; // gleicher Wert im Dialog (public/js/board-info.js)

// Einzeiliger Freitext, den andere sehen: ohne Steuerzeichen, halbe Zeichen und unsichtbare oder die Schreibrichtung ändernde Zeichen.
// U+200C und U+200D bleiben, Schriften und Emojis brauchen sie. Besteht er nur daraus, ist er leer.
function plainText(v, max) {
  if (typeof v !== 'string') return '';
  const s = [...v.slice(0, max * 8).replace(/(?![\u200c\u200d])\p{Cf}|\p{Cs}/gu, '').replace(/[\p{Cc}\s]+/gu, ' ').trim()].slice(0, max).join('').trim();
  return /[^\p{Cf}\p{M}\s\u115f\u1160\u2800\u3164\uffa0]/u.test(s) ? s : '';
}

// Genau ein Emoji aus dem festen Vorrat von Unicode, sonst ''. ❤ ohne Darstellungszeichen gilt als ❤️.
const EMOJI = new RegExp('^\\p{RGI_Emoji}$', 'v');
function cleanIcon(v) {
  if (typeof v !== 'string' || v.length > 40) return '';
  const s = v.trim();
  return [s, s + '\ufe0f'].find((x) => EMOJI.test(x)) || '';
}

const cleanStatus = (v) => (STATUS.includes(v) ? v : null);

// Prüft nur die genannten Felder. '' bzw. null entfernt.
function change(body) {
  const out = {};
  if (body.description !== undefined) {
    if (typeof body.description !== 'string' || body.description.length > 4000) throw new HttpError(400, 'Ungültige Beschreibung.');
    out.description = plainText(body.description, MAX_DESCRIPTION);
  }
  if (body.icon !== undefined) {
    out.icon = cleanIcon(body.icon);
    if (body.icon !== '' && !out.icon) throw new HttpError(400, 'Als Symbol geht genau ein Emoji.');
  }
  if (body.status !== undefined) {
    out.status = cleanStatus(body.status);
    if (body.status !== null && !out.status) throw new HttpError(400, 'Unbekannter Status.');
  }
  return Object.keys(out).length ? out : null;
}

// Das Archiv gilt auch hier noch: Zwischen Prüfung und Schreiben kann jemand das Board archiviert haben
async function save(boardId, patch) {
  const row = await db.one(`UPDATE boards SET description = COALESCE($2, description), icon = COALESCE($3, icon), status = CASE WHEN $4 THEN $5 ELSE status END
    WHERE id = $1 AND deleted_at IS NULL AND archived_at IS NULL RETURNING description, icon, status`, [boardId, patch.description ?? null, patch.icon ?? null, 'status' in patch, patch.status ?? null]);
  if (!row) throw new HttpError(403, 'Dieses Board ist archiviert und schreibgeschützt.', 'archived');
  require('./boards').broadcast(boardId, { type: 'boardInfo', ...row });
  return row;
}

// Für Kopien und Importe. Der Status bleibt weg: Eine Kopie ist nicht freigegeben, nur weil das Original es war.
const forCopy = (source) => ({ description: plainText(source?.description, MAX_DESCRIPTION), icon: cleanIcon(source?.icon) });

module.exports = { MAX_DESCRIPTION, STATUS, plainText, cleanIcon, cleanStatus, change, save, forCopy };
