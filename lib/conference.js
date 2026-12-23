'use strict';
// Konferenz zu einem Board: eine hinterlegte Adresse oder ein Raum auf dem Server, den die Administration eingetragen hat.
// Das Board speichert und zeigt nur einen Link. Es lädt nichts von dort und gibt keine Namen weiter.
const crypto = require('crypto');
const db = require('./db');
const settings = require('./settings');
const { HttpError } = require('./http');

const MAX_URL = 2000;
const ROOM_RE = /^room:([0-9a-f]{40})$/;

// Nur https, ohne Zugangsdaten und unsichtbare Zeichen; null, wenn die Adresse nicht taugt
function cleanUrl(value) {
  const s = typeof value === 'string' ? value.trim() : '';
  if (!s || s.length > MAX_URL || !/^https:\/\/[^\s\p{C}"'<>\\`]+$/iu.test(s) || !URL.canParse(s)) return null;
  const u = new URL(s);
  return u.protocol === 'https:' && u.hostname && !u.username && !u.password && u.href.length <= MAX_URL ? u.href : null;
}

// Adresse des Konferenzservers: dazu ohne Abfrage und Anker, denn der Raumname kommt dahinter
function cleanServer(value) {
  const url = cleanUrl(value);
  if (!url || /[?#]/.test(url)) return null;
  return url.replace(/\/+$/, '');
}

const urlOf = (stored, server) => {
  const room = ROOM_RE.exec(stored || '');
  if (!room) return cleanUrl(stored);
  return server ? `${server}/board-${room[1]}` : null;
};

async function read(boardId) {
  const c = (await settings.get()).collab;
  if (!c.conference) return { enabled: false, url: null, generated: false, canGenerate: false };
  const row = await db.one('SELECT conference FROM boards WHERE id = $1 AND deleted_at IS NULL', [boardId]);
  const url = urlOf(row?.conference, c.conferenceServer);
  return { enabled: true, url, generated: ROOM_RE.test(row?.conference || ''), canGenerate: !!c.conferenceServer };
}

/** { url } hinterlegt eine Adresse, { generate: true } erzeugt einen neuen Raum, { url: null } entfernt beides */
async function set(boardId, body) {
  const c = (await settings.get()).collab;
  // Entfernen geht immer, auch wenn die Administration Konferenzen inzwischen abgeschaltet hat
  let stored = null;
  if (body.generate === true) {
    if (!c.conference || !c.conferenceServer) throw new HttpError(403, 'Die Administration hat keinen Konferenzserver eingetragen.');
    stored = 'room:' + crypto.randomBytes(20).toString('hex');
  } else if (body.url !== null) {
    if (!c.conference) throw new HttpError(403, 'Konferenzen sind in dieser Installation abgeschaltet.');
    stored = cleanUrl(body.url);
    if (!stored) throw new HttpError(400, 'Bitte gib eine vollständige Adresse an, die mit https:// beginnt.');
  }
  await db.query('UPDATE boards SET conference = $2 WHERE id = $1', [boardId, stored]);
  return read(boardId);
}

module.exports = { read, set, cleanUrl, cleanServer };
