'use strict';
// Ein Board auf einem Display zeigen, etwa im Besprechungsraum. Das Gerät hat kein Konto: Es zeigt einen kurzlebigen Code, eine Person mit
// Besitzerrechten gibt ihn am Board ein. Danach liest das Gerät genau dieses Board in der Sicht für Menschen ohne Zugriff, auf demselben Weg wie
// eine Einbettung (embeds.deliver), nie in der Sicht der koppelnden Person. Schreiben kann es nicht.
// Code und Geheimnis des Geräts sind voneinander unabhängig: Wer den Code vom Bildschirm abliest, kann das Board nicht abrufen.
const crypto = require('crypto');
const db = require('./db');
const auth = require('./auth');
const boards = require('./boards');
const embeds = require('./embeds');
const settings = require('./settings');
const audit = require('./audit');
const log = require('./log').child('displays');
const { plainText } = require('./plain-text');
const { HttpError } = require('./http');

const ALPHABET = '23456789ABCDEFGHJKMNPQRSTUVWXYZ'; // ohne 0/O und 1/I/L, die sich auf einem Bildschirm verwechseln lassen
const CODE_LENGTH = 8;
const CODE_MINUTES = 5;
// Gleichzeitig offene Codes der ganzen Installation, nur gegen das Volllaufen der Tabelle. Was eine Herkunft davon belegen kann, begrenzt die Route
// (je Adresse und je Netz) auf einen kleinen Teil.
const MAX_CODES = 50000;
const MAX_ACTIVE = 10; // steht auch in der Meldung dazu
const HOURS = [1, 4, 8, 24];
const SWEEP_MS = 20000, SWEEP_MAX = 500; // so oft und so viele Kopplungen je Durchgang werden ohne Abruf geprüft

const gone = () => new HttpError(404, 'Diese Kopplung gilt nicht mehr.', 'display_gone');
const codeHash = (code) => auth.sha256('display-code:' + code);
const readCode = (v) => (typeof v === 'string' && v.length <= 40 ? v.toUpperCase().replace(/[\s-]/g, '') : '');

/* ---------------- Vorgaben der Administration ---------------- */

// Ein Display ist eine Freigabe ohne Konto und ohne Kennwort, wie eine Einbettung
function blocked(c) {
  if (!c.boardDisplays) return 'off';
  if (c.linkMax === 'private') return 'links';
  return c.linkPasswordRequired ? 'password' : null;
}
const BLOCKED_TEXT = {
  off: 'Boards auf Displays zu zeigen ist in dieser Installation abgeschaltet.',
  links: 'Die Administration hat Link-Freigaben abgeschaltet. Damit sind auch Displays gesperrt.',
  password: 'Die Administration verlangt ein Kennwort für Links. Displays haben keines und sind deshalb gesperrt.',
};
const refused = (why) => new HttpError(403, BLOCKED_TEXT[why], 'display_blocked');

/* ---------------- Am Gerät ---------------- */

async function start() {
  const why = blocked((await settings.get()).collab);
  if (why) throw refused(why);
  await db.query('DELETE FROM display_codes WHERE expires_at <= now()');
  const device = crypto.randomBytes(24).toString('base64url');
  for (let i = 0; i < 5; i++) {
    const code = Array.from({ length: CODE_LENGTH }, () => ALPHABET[crypto.randomInt(ALPHABET.length)]).join('');
    const row = await db.tx(async (c) => {
      await db.inTurn(c, 'display-codes');
      return (await c.query(`INSERT INTO display_codes (code_hash, device_hash, expires_at) SELECT $1, $2, now() + $3::int * interval '1 minute'
      WHERE (SELECT count(*) FROM display_codes) < $4 ON CONFLICT (code_hash) DO NOTHING RETURNING code_hash`, [codeHash(code), auth.sha256(device), CODE_MINUTES, MAX_CODES])).rows[0];
    });
    if (row) return { code: `${code.slice(0, 4)}-${code.slice(4)}`, device, seconds: CODE_MINUTES * 60 };
  }
  throw new HttpError(429, 'Gerade warten zu viele Displays auf ihre Kopplung. Bitte versuche es in einigen Minuten erneut.');
}

const deviceHash = (v) => (typeof v === 'string' && /^[\w-]{32}$/.test(v) ? auth.sha256(v) : null);

// Endgültig beenden, statt nur nichts zu liefern: Bekommt die Person den Zugriff zurück, lebt das Display nicht wieder auf
async function end(d, reason) {
  const row = await db.one('UPDATE board_displays SET revoked_at = now(), end_reason = $2, logged = true WHERE id = $1 AND revoked_at IS NULL RETURNING id', [d.id, reason]);
  if (row) audit.log(null, 'display_ended', { userId: d.created_by, details: { board: d.board_id, display: String(d.id), reason } });
}

// Vorgaben und das Recht der koppelnden Person; fehlt etwas, endet die Kopplung hier. d kommt aus ACTIVE. Vertraulichkeitsstufe, Archiv und
// Papierkorb setzen revoked_at in der Datenbank (Migration 36).
const ACTIVE = `SELECT d.id, d.board_id, d.created_by FROM board_displays d JOIN boards b ON b.id = d.board_id AND b.deleted_at IS NULL AND b.archived_at IS NULL
  WHERE d.revoked_at IS NULL AND d.expires_at > now()`;
async function check(d) {
  if (blocked((await settings.get()).collab)) {
    await end(d, 'settings');
    return false;
  }
  const user = await db.one(`SELECT * FROM users WHERE id = $1 AND status = 'active' AND email_verified_at IS NOT NULL`, [d.created_by]);
  const role = user && (await boards.access(d.board_id, user)).role;
  if (role !== 'owner') {
    await end(d, 'rights');
    return false;
  }
  return true;
}
// Gilt bei jedem Abruf neu
async function valid(hash) {
  const d = await db.one(`${ACTIVE} AND d.token_hash = $1`, [hash]);
  return d && (await check(d)) ? d : null;
}

// Ohne Abruf (Gerät aus oder ohne Netz) fiele ein entzogenes Recht sonst nicht auf, und mit dem Recht kehrte auch das Bild zurück. Darum geht der
// Server alle Kopplungen zusätzlich selbst durch, je Durchgang höchstens SWEEP_MAX, beim nächsten Mal ab der Stelle, an der er aufgehört hat.
let sweeping = false, cursor = '0';
async function sweep() {
  if (sweeping) return;
  sweeping = true;
  try {
    await report();
    const rows = (await db.query(`${ACTIVE} AND d.id > $1 ORDER BY d.id LIMIT ${SWEEP_MAX}`, [cursor])).rows;
    cursor = rows.length < SWEEP_MAX ? '0' : rows.at(-1).id;
    for (const d of rows) await check(d).catch((err) => log.warn('Kopplung konnte nicht geprüft werden', { display: String(d.id), err }));
  } finally {
    sweeping = false;
  }
}
const schedule = () => setInterval(() => sweep().catch((err) => log.error('Displays konnten nicht geprüft werden', { err })), SWEEP_MS).unref();

// Was die Datenbank (Archiv, Papierkorb, Vertraulichkeitsstufe) oder eine Vorgabe gesammelt beendet hat, kommt als ein Eintrag je Board ins Protokoll
async function report() {
  const { rows } = await db.query(`WITH done AS (UPDATE board_displays SET logged = true WHERE id IN
      (SELECT id FROM board_displays WHERE revoked_at IS NOT NULL AND NOT logged ORDER BY id LIMIT 1000) RETURNING board_id, end_reason)
    SELECT board_id, COALESCE(end_reason, 'class') AS reason, count(*)::int AS n FROM done GROUP BY 1, 2`);
  for (const r of rows) audit.log(null, 'display_ended', { details: { board: r.board_id, reason: r.reason, count: r.n } });
}

/** Antwort für das Gerät: { waiting } bis zur Kopplung, danach { etag, body } wie bei einer Einbettung */
async function answer(device, { known, packed, ip }) {
  const hash = deviceHash(device);
  if (!hash) throw gone();
  const d = await valid(hash);
  if (d) {
    return embeds.deliver({ id: d.id, board_id: d.board_id, frame_id: null }, { known, packed, ip, kind: 'display' }).catch((e) => {
      throw e.status === 404 ? gone() : e; // Board im selben Augenblick gelöscht: Das Gerät kennt nur die eigene Meldung
    });
  }
  if (await db.one('SELECT 1 FROM display_codes WHERE device_hash = $1 AND expires_at > now()', [hash])) return { waiting: true };
  throw gone();
}

// Trennen am Gerät selbst: Wer den Raum verlässt, muss dafür nicht ans Board
async function leave(device) {
  const hash = deviceHash(device);
  if (!hash) return;
  await db.query('DELETE FROM display_codes WHERE device_hash = $1', [hash]);
  const d = await db.one('SELECT id, board_id, created_by FROM board_displays WHERE token_hash = $1 AND revoked_at IS NULL', [hash]);
  if (d) await end(d, 'device');
}

/* ---------------- Am Board ---------------- */

const publicDisplay = (d) => ({ id: String(d.id), label: d.label || '', createdAt: new Date(d.created_at).getTime(), createdBy: d.creator || null, expiresAt: new Date(d.expires_at).getTime() });

async function list(boardId) {
  const rows = (await db.query(`SELECT d.*, u.display_name AS creator FROM board_displays d LEFT JOIN users u ON u.id = d.created_by
    WHERE d.board_id = $1 AND d.revoked_at IS NULL AND d.expires_at > now() ORDER BY d.created_at DESC`, [boardId])).rows;
  return { blocked: blocked((await settings.get()).collab), displays: rows.map(publicDisplay) };
}

async function pair(boardId, user, { code, hours, label }) {
  const { collab } = await settings.get();
  const why = blocked(collab);
  if (why) throw refused(why);
  await require('./board-classes').assertAllows(boardId, 'display');
  const h = hours === undefined ? 8 : hours;
  if (!HOURS.includes(h)) throw new HttpError(400, 'Ungültige Gültigkeit.');
  const typed = readCode(code);
  const wrong = () => new HttpError(400, 'Dieser Code gilt nicht. Er ist nur wenige Minuten gültig, das Display zeigt danach einen neuen.', 'display_code');
  if (typed.length !== CODE_LENGTH) throw wrong();
  const name = plainText(label, 80);
  const row = await db.again(() => db.tx(async (c) => {
    // Sperren wie bei embeds.create: Schaltet die Administration gerade ab oder wird das Board gerade archiviert, gilt in jedem Fall das Strengere
    const now = (await c.query(`SELECT value FROM settings WHERE key = 'collab' FOR SHARE`)).rows[0];
    const off = blocked({ ...collab, ...now?.value });
    if (off) throw refused(off);
    const b = (await c.query('SELECT archived_at FROM boards WHERE id = $1 AND deleted_at IS NULL FOR UPDATE', [boardId])).rows[0];
    if (!b) throw new HttpError(404, 'Board nicht gefunden.');
    boards.assertWritable({ archived: !!b.archived_at });
    const n = (await c.query('SELECT count(*)::int AS n FROM board_displays WHERE board_id = $1 AND revoked_at IS NULL AND expires_at > now()', [boardId])).rows[0].n;
    if (n >= MAX_ACTIVE) throw new HttpError(409, 'Je Board sind höchstens 10 Displays gleichzeitig möglich.');
    // Einmalig: Geben zwei Personen denselben Code ein, bekommt ihn nur eine
    const hit = (await c.query('DELETE FROM display_codes WHERE code_hash = $1 AND expires_at > now() RETURNING device_hash', [codeHash(typed)])).rows[0];
    if (!hit) throw wrong();
    const made = (await c.query(`INSERT INTO board_displays (board_id, token_hash, label, created_by, expires_at) VALUES ($1, $2, $3, $4, now() + $5::int * interval '1 hour') RETURNING *`,
      [boardId, hit.device_hash, name || null, user.id, h])).rows[0];
    // Der Trigger der Vertraulichkeitsstufe hat es gleich beendet: nichts davon behalten
    if (made.revoked_at) throw require('./board-classes').refusal('display');
    return made;
  }));
  return publicDisplay(row);
}

async function revoke(boardId, id) {
  if (!/^\d{1,18}$/.test(String(id))) return false;
  return !!(await db.one(`UPDATE board_displays SET revoked_at = now(), end_reason = 'person', logged = true WHERE id = $1 AND board_id = $2 AND revoked_at IS NULL RETURNING id`, [id, boardId]));
}

// Nach jeder Änderung der Vorgaben: Verbieten sie Displays, enden alle endgültig, auch die gerade wartenden Codes
async function enforce() {
  if (!blocked((await settings.get()).collab)) return;
  await db.query('DELETE FROM display_codes');
  const n = (await db.query(`UPDATE board_displays SET revoked_at = now(), end_reason = 'settings' WHERE revoked_at IS NULL`)).rowCount;
  await report();
  if (n) log.info('Vorgaben verbieten Displays – alle getrennt', { count: n });
}

async function cleanup() {
  await db.query('DELETE FROM display_codes WHERE expires_at <= now()');
  await db.query(`DELETE FROM board_displays WHERE revoked_at < now() - interval '7 days' OR expires_at < now() - interval '7 days'`);
}

module.exports = { blocked, start, answer, leave, list, pair, revoke, enforce, sweep, schedule, cleanup, ALPHABET };
