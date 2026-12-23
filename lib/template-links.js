'use strict';
// Vorlagenlink: Wer ein Konto hat und den Link kennt, legt sich nach einer Rückfrage eine eigene Kopie des Boards an. Zugriff auf das Board
// selbst entsteht dadurch nicht. Kopiert wird der Stand beim Aufruf, ohne Privates, Verborgenes und alles, was auf Personen hinweist.
const crypto = require('crypto');
const db = require('./db');
const auth = require('./auth');
const boards = require('./boards');
const settings = require('./settings');
const storage = require('./storage');
const queue = require('./copy-queue');
const boardConfig = require('./board-config');
const boardInfo = require('./board-info');
const { withoutPeople } = require('./templates');
const TableOps = require('../public/js/table-ops.js');
const log = require('./log').child('template-links');
const { HttpError } = require('./http');

const MAX_LINKS = 10; // steht auch in der Meldung dazu
const MAX_DAYS = 365, MAX_USES = 1000;

// Gültig nur, solange die erstellende Person das Board besitzt oder mitbesitzt. Den Verlust halten Trigger fest (Migration 31),
// hier zählt es bei jedem Aufruf noch einmal.
const VALID = `l.revoked_at IS NULL AND l.expires_at > now() AND l.uses < l.max_uses AND template_link_owner(l.board_id, l.created_by)
  AND EXISTS (SELECT 1 FROM boards b WHERE b.id = l.board_id AND b.deleted_at IS NULL)`;

const gone = () => new HttpError(404, 'Dieser Vorlagenlink ist ungültig, abgelaufen oder aufgebraucht.', 'template_link_gone');

// Der Link gibt Inhalte ohne Kennwort weiter. Lässt die Administration Link-Freigaben nicht oder nur mit Kennwort zu, ruht auch er.
const blocked = (c) => (!c.templateLinks ? 'off' : c.linkMax === 'private' ? 'links' : c.linkPasswordRequired ? 'password' : null);
const BLOCKED_TEXT = {
  off: 'Vorlagenlinks sind in dieser Installation abgeschaltet.',
  links: 'Die Administration hat Link-Freigaben abgeschaltet. Damit ruhen auch Vorlagenlinks.',
  password: 'Die Administration verlangt ein Kennwort für Links. Vorlagenlinks haben keines und ruhen deshalb.',
};
const assertAllowed = (c) => {
  const why = blocked(c);
  if (why) throw new HttpError(403, BLOCKED_TEXT[why], 'template_links_blocked');
};
// Mit Sperre aus der Datenbank: Ein gleichzeitiges Abschalten wartet auf diese Transaktion und widerruft gleich mit, oder es ist hier zu sehen
async function assertAllowedLocked(c) {
  const row = (await c.query(`SELECT value FROM settings WHERE key = 'collab' FOR SHARE`)).rows[0];
  assertAllowed({ ...settings.DEFAULTS.collab, ...row?.value });
}

/* ---------------- Verwalten ---------------- */

const publicLink = (l) => ({
  id: String(l.id), createdAt: new Date(l.created_at).getTime(), createdBy: l.creator || null, expiresAt: new Date(l.expires_at).getTime(),
  maxUses: l.max_uses, uses: l.uses, valid: l.valid,
});

async function list(boardId) {
  // Gültige zuerst: Davon gibt es höchstens MAX_LINKS, alte verdrängen sie also nie
  const rows = (await db.query(`SELECT l.*, u.display_name AS creator, (${VALID}) AS valid FROM template_links l LEFT JOIN users u ON u.id = l.created_by
    WHERE l.board_id = $1 AND l.revoked_at IS NULL ORDER BY valid DESC, l.created_at DESC LIMIT 50`, [boardId])).rows;
  return { blocked: blocked((await settings.get()).collab), links: rows.map(publicLink) };
}

const whole = (v, def, max) => (v === undefined || v === null ? def : Number.isInteger(v) && v >= 1 && v <= max ? v : null);

// Liefert die Kennung im Klartext genau einmal (gespeichert wird nur der Hash)
async function create(boardId, user, { days, maxUses }) {
  const d = whole(days, 30, MAX_DAYS), n = whole(maxUses, 100, MAX_USES);
  if (!d) throw new HttpError(400, 'Ein Vorlagenlink gilt 1 bis 365 Tage.');
  if (!n) throw new HttpError(400, 'Ein Vorlagenlink lässt 1 bis 1000 Kopien zu.');
  assertAllowed((await settings.get()).collab);
  const token = crypto.randomBytes(24).toString('base64url');
  const row = await db.tx(async (c) => {
    await assertAllowedLocked(c);
    // Erst die Zeilen sperren, von denen das Recht abhängt: Ein gleichzeitiger Entzug ist danach zu sehen, oder er wartet und widerruft diesen Link mit
    await c.query('SELECT 1 FROM boards WHERE id = $1 FOR UPDATE', [boardId]);
    await c.query('SELECT 1 FROM users WHERE id = $1 FOR SHARE', [user.id]);
    await c.query('SELECT 1 FROM board_members WHERE board_id = $1 AND user_id = $2 FOR SHARE', [boardId, user.id]);
    if (!(await c.query('SELECT template_link_owner($1, $2) AS ok', [boardId, user.id])).rows[0].ok) throw new HttpError(403, 'Nur der Besitzer kann das ändern.');
    return (await c.query(
      `INSERT INTO template_links (board_id, token_hash, created_by, expires_at, max_uses)
       SELECT $1, $2, $3, now() + make_interval(days => $4), $5
        WHERE (SELECT count(*) FROM template_links l WHERE l.board_id = $1 AND ${VALID}) < ${MAX_LINKS} RETURNING *`, [boardId, auth.sha256(token), user.id, d, n])).rows[0];
  });
  if (!row) throw new HttpError(409, 'Je Board sind höchstens 10 gültige Vorlagenlinks möglich.');
  return { token, link: publicLink({ ...row, creator: user.display_name, valid: true }) };
}

async function revoke(boardId, id) {
  const row = /^\d{1,18}$/.test(String(id)) && await db.one('UPDATE template_links SET revoked_at = now() WHERE id = $1 AND board_id = $2 AND revoked_at IS NULL RETURNING id', [id, boardId]);
  if (!row) throw new HttpError(404, 'Diesen Vorlagenlink gibt es nicht mehr.');
}

// Die Administration schaltet Vorlagenlinks ab: Alte leben beim späteren Einschalten nicht wieder auf
async function revokeAll() {
  const n = (await db.query('UPDATE template_links SET revoked_at = now() WHERE revoked_at IS NULL')).rowCount;
  log.info('Vorlagenlinks abgeschaltet – alle widerrufen', { count: n });
}

const cleanup = () => db.query(`DELETE FROM template_links WHERE revoked_at < now() - interval '30 days' OR expires_at < now() - interval '30 days'`);

/* ---------------- Aufrufen ---------------- */

const hashOf = (token) => (typeof token === 'string' && /^[\w-]{32}$/.test(token) ? auth.sha256(token) : null);
const limit = (user) => auth.rateLimit('template-link:' + user.id, 40, 10 * 60000);

async function find(token) {
  const h = hashOf(token);
  const row = h && await db.one(`SELECT l.id, l.board_id, b.name, b.description, b.icon, u.display_name AS creator FROM template_links l JOIN boards b ON b.id = l.board_id
    LEFT JOIN users u ON u.id = l.created_by WHERE l.token_hash = $1 AND ${VALID}`, [h]);
  if (!row) throw gone();
  return row;
}

// Was die angemeldete Person vor der Kopie sieht. Kopiert wird dabei nichts.
async function info(user, token) {
  limit(user);
  assertAllowed((await settings.get()).collab);
  const row = await find(token);
  return { name: boards.cache.get(row.board_id)?.name || row.name, description: row.description, icon: row.icon, by: row.creator || '' };
}

// Inhalt für Fremde: was jede Person mit Leserecht sähe (niemandes Privates, auch nicht das der erstellenden Person, nichts Verborgenes),
// ohne Gespräche und ohne Angaben zu Personen
function content(b) {
  const kept = new Map();
  for (const el of b.elements.values()) {
    if (el.type === 'comment' || el.priv || (el.type === 'frame' && el.concealed) || !boards.canSeeElement(b, el, '0', 'viewer')) continue;
    kept.set(el.id, el.type === 'table' ? table(withoutPeople(el)) : withoutPeople(el));
  }
  // Verbinder zu einem Element, das nicht mitkommt: Ihre Beschriftung gehört zu dessen Inhalt
  return [...kept.values()].filter((el) => el.type !== 'connector' || [el.from, el.to].every((e) => !e?.id || kept.has(e.id)));
}

// Nur was die Tabelle zeigt, und keine Namen aus Personenspalten
function table(el) {
  if (!Array.isArray(el.cells)) return el;
  const { rows, cols } = TableOps.size(el), head = el.header === false ? 0 : 1;
  const person = (Array.isArray(el.colDefs) ? el.colDefs : []).map((d) => d?.t === 'person');
  const cells = el.cells.slice(0, rows).map((r, y) => (Array.isArray(r) ? r.slice(0, cols).map((v, x) => (y >= head && person[x] ? '' : v)) : []));
  for (const [r0, c0, r1, c1] of TableOps.merges(el)) for (let r = r0; r <= r1; r++) for (let c = c0; c <= c1; c++) if ((r !== r0 || c !== c0) && cells[r]?.[c]) cells[r][c] = '';
  return { ...el, cells };
}

async function use(user, token) {
  limit(user);
  assertAllowed((await settings.get()).collab);
  const link = await find(token);
  auth.rateLimit('template-copy:' + user.id, 20, 60 * 60000);
  return queue.run(user.id, async () => {
    // Zuerst eine der Kopien belegen, kurz und für sich: Hielte die ganze Kopie die Zeile, stünden alle anderen mit einer Datenbankverbindung an
    const taken = await db.one(`UPDATE template_links l SET uses = uses + 1 WHERE l.id = $1 AND ${VALID} RETURNING l.id`, [link.id]);
    if (!taken) throw gone();
    let done = false;
    try {
      const inUse = boards.cache.has(link.board_id), b = await boards.load(link.board_id);
      if (!b) throw gone();
      if (boards.isIncognito(b)) throw new HttpError(409, 'Dieses Board lässt sich gerade nicht kopieren. Bitte versuche es später noch einmal.', 'template_busy');
      const about = boardInfo.forCopy(await db.one('SELECT description, icon FROM boards WHERE id = $1', [link.board_id]));
      const id = await storage.run(user.id, async (c, room) => {
        // Hat sich inzwischen etwas geändert (widerrufen, Recht entzogen, abgeschaltet, Board gelöscht)? Die eigene Nutzung ist schon gezählt.
        await assertAllowedLocked(c);
        const ok = (await c.query(`SELECT 1 FROM template_links l WHERE l.id = $1 AND ${VALID.replace('l.uses < l.max_uses', 'l.uses <= l.max_uses')}`, [link.id])).rows[0];
        if (!ok || b.removed) throw gone();
        const next = await boards.insert(c, { name: b.name, ownerId: user.id, elements: content(b), trusted: true, config: boardConfig.forCopy(b.session), about });
        await boards.copyUploads(link.board_id, next, user.id, c, room);
        return next;
      });
      done = true;
      if (!inUse) boards.release(link.board_id);
      return { id, boardId: link.board_id, linkId: String(link.id) };
    } finally {
      if (!done) await db.query('UPDATE template_links SET uses = GREATEST(uses - 1, 0) WHERE id = $1', [link.id]).catch(() => {});
    }
  });
}

module.exports = { list, create, revoke, revokeAll, cleanup, info, use, content };
