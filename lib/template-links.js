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
const publicContent = require('./public-content');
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

// quiet: Inkognito-Modus. Dann nur, was zum Widerrufen nötig ist, und niemand mit Namen
async function list(boardId, quiet = false) {
  // Gültige zuerst: Davon gibt es höchstens MAX_LINKS, alte verdrängen sie also nie
  const rows = (await db.query(`SELECT l.*, u.display_name AS creator, (${VALID}) AS valid FROM template_links l LEFT JOIN users u ON u.id = l.created_by
    WHERE l.board_id = $1 AND l.revoked_at IS NULL ORDER BY valid DESC, l.created_at DESC LIMIT 50`, [boardId])).rows;
  return { blocked: blocked((await settings.get()).collab), links: rows.map(publicLink).map((l) => (quiet ? { ...l, createdBy: null } : l)) };
}

const whole = (v, def, max) => (v === undefined || v === null ? def : Number.isInteger(v) && v >= 1 && v <= max ? v : null);

// Liefert die Kennung im Klartext genau einmal (gespeichert wird nur der Hash)
async function create(boardId, user, { days, maxUses }) {
  const d = whole(days, 30, MAX_DAYS), n = whole(maxUses, 100, MAX_USES);
  if (!d) throw new HttpError(400, 'Ein Vorlagenlink gilt 1 bis 365 Tage.');
  if (!n) throw new HttpError(400, 'Ein Vorlagenlink lässt 1 bis 1000 Kopien zu.');
  assertAllowed((await settings.get()).collab);
  await require('./board-classes').assertAllows(boardId, 'template');
  const token = crypto.randomBytes(24).toString('base64url');
  const row = await db.again(() => db.tx(async (c) => {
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
  }));
  if (!row) throw new HttpError(409, 'Je Board sind höchstens 10 gültige Vorlagenlinks möglich.');
  if (row.revoked_at) throw require('./board-classes').refusal('template');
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

// Inhalt für Fremde: was alle mit Leserecht sähen, ohne Gespräche und Angaben zu Personen. Welche Felder das sind, steht in public-content.js.
function content(b) {
  const kept = new Map();
  for (const el of b.elements.values()) {
    const copy = boards.isPublic(b, el) && publicContent.copied(el);
    if (copy) kept.set(el.id, copy);
  }
  // Verbinder zu einem Element, das nicht mitkommt: Ihre Beschriftung gehört zu dessen Inhalt
  return [...kept.values()].filter((el) => el.type !== 'connector' || [el.from, el.to].every((e) => !e?.id || kept.has(e.id)));
}

async function use(user, token) {
  limit(user);
  assertAllowed((await settings.get()).collab);
  const link = await find(token);
  auth.rateLimit('template-copy:' + user.id, 20, 60 * 60000);
  return queue.run(user.id, async () => {
    await queue.assertSize([link.board_id], 'Dieses Board ist zu groß, um es über einen Vorlagenlink zu kopieren (höchstens 50.000 Elemente und 300 MB).');
    // Zuerst eine der Kopien belegen, kurz und für sich: Hielte die ganze Kopie die Zeile, stünden alle anderen mit einer Datenbankverbindung an
    const taken = await db.one(`UPDATE template_links l SET uses = uses + 1 WHERE l.id = $1 AND ${VALID} RETURNING l.id`, [link.id]);
    if (!taken) throw gone();
    let done = false;
    try {
      const inUse = boards.cache.has(link.board_id), b = await boards.load(link.board_id);
      if (!b) throw gone();
      if (boards.isIncognito(b)) throw new HttpError(409, 'Dieses Board lässt sich gerade nicht kopieren. Bitte versuche es später noch einmal.', 'template_busy');
      const about = boardInfo.forCopy(await db.one('SELECT description, icon FROM boards WHERE id = $1', [link.board_id]));
      // Kommentare kommen nicht mit, also auch nicht die Labels dafür: Ihre Namen sind für die Beteiligten gedacht
      const id = await storage.run(user.id, async (c, room) => {
        // Hat sich inzwischen etwas geändert (widerrufen, Recht entzogen, abgeschaltet, Board gelöscht)? Die eigene Nutzung ist schon gezählt.
        await assertAllowedLocked(c);
        const ok = (await c.query(`SELECT 1 FROM template_links l WHERE l.id = $1 AND ${VALID.replace('l.uses < l.max_uses', 'l.uses <= l.max_uses')}`, [link.id])).rows[0];
        if (!ok || b.removed) throw gone();
        const next = await boards.insert(c, { name: b.name, ownerId: user.id, elements: content(b), trusted: true, config: boardConfig.forCopy({ ...b.session, commentLabels: null }), about, classFrom: link.board_id });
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
