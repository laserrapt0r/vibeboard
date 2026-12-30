'use strict';
const log = require('../log').child('api');
/*
 * Öffentliche API (/api/v1) mit persönlichen Zugriffstokens. Beschreibung: docs/api.md, docs/openapi.yaml.
 *
 * Getrennt von den internen Routen: eigener Router, Anmeldung nur über „Authorization: Bearer“. Sitzungs-Cookies zählen hier nicht,
 * Zugriffstokens umgekehrt nirgends sonst (die internen Routen lesen nur Cookies). Kein CORS: Die API ist für Programme gedacht,
 * nicht für fremde Webseiten.
 *
 * Rechte sind die der Person, der das Token gehört, jedes Mal frisch aus der Datenbank. Geändert wird nur über boards.applyOps mit
 * denselben Vorprüfungen wie bei POST /api/boards/:id/ops.
 */
const db = require('../db');
const auth = require('../auth');
const boards = require('../boards');
const uploads = require('../uploads');
const settings = require('../settings');
const tokens = require('../api-tokens');
const replays = require('../api-replays');
const i18n = require('../i18n');
const E = require('../api-elements');
const { plainText } = require('../plain-text');
const boardConfig = require('../board-config');
const boardClasses = require('../board-classes');
const { Router } = require('../router');
const { HttpError, readJson, json, failure, limitIp } = require('../http');
const workspaceAccess = require('../workspace-access');

const REPLAYED = { 'Idempotency-Replayed': 'true' };
const RATE_MAX = 120; // Anfragen je Token und Minute
const RATE_PERSON = 360; // und je Person über alle ihre Tokens
const BAD_TOKEN_MAX = 60; // ungültige Tokens je Adresse und Minute; gültige sind davon nie betroffen
const PAGE_DEFAULT = 50;
const PAGE_MAX = 200;
const PAGE_BYTES = 4 * 1024 * 1024; // Seiten mit sehr großen Inhalten enden früher
const BODY_MAX = 1024 * 1024;
const BODY_MAX_ELEMENT = 12 * 1024 * 1024; // Bilder: 8 MB je Element (lib/sanitize.js), in JSON etwas mehr

const CODES = { 400: 'invalid_request', 401: 'unauthorized', 403: 'forbidden', 404: 'not_found', 405: 'method_not_allowed', 408: 'timeout', 409: 'conflict', 413: 'too_large', 422: 'rejected', 429: 'rate_limited' };

/* ---------------- Anmeldung und Rechte ---------------- */

async function identify(req, scope) {
  if (!(await settings.get()).api.enabled) throw new HttpError(403, 'Die API ist in dieser Installation abgeschaltet.', 'api_disabled');
  const m = /^Bearer +(\S+)$/i.exec(String(req.headers.authorization || ''));
  const who = m && await tokens.authenticate(m[1]);
  if (!who) {
    if (m) auth.rateLimit('api-bad:' + limitIp(req), BAD_TOKEN_MAX, 60000);
    throw new HttpError(401, 'Das Zugriffstoken fehlt, ist ungültig, abgelaufen oder widerrufen.');
  }
  assertScope(who, scope);
  req._payer = `user:${who.user.id}`; // auf dieses Konto zählt, was die Anfrage im Speicher belegt (lib/http.js)
  return who;
}

function assertScope(who, scope) {
  if (scope === 'write' && who.scope !== 'write') throw new HttpError(403, 'Dieses Zugriffstoken darf nur lesen.', 'insufficient_scope');
}

// Unbekannt und nicht zugänglich sehen gleich aus: Ein Token ist kein Weg, Boards anderer aufzuspüren
async function access(user, id) {
  const { board, role } = await boards.access(id, user);
  if (!board || !role) throw new HttpError(404, 'Board nicht gefunden.');
  require('../link-policy').touch(board, user, role);
  await require('../board-cleanup').touch(board);
  return { board, role };
}

// Inhalte über die API zu lesen heißt, sie zu exportieren: Es gilt die Einstellung „Kopieren und Exportieren“ des Boards.
// Name, Rolle und Zeitpunkte des Boards bleiben lesbar, Ändern bleibt Bearbeitenden möglich.
async function readable(user, id) {
  const { board, role } = await access(user, id);
  boards.assertCopy(board, role);
  return { role };
}

async function loaded(id) {
  const b = await boards.load(id);
  if (!b || b.removed) throw new HttpError(404, 'Board nicht gefunden.');
  return b;
}

const senderOf = (user, role) => ({ uid: String(user.id), role, user: { name: user.display_name || user.username, color: user.color, clientId: null } });

/* ---------------- Ändern ---------------- */

const REVIEW_LOCKED = 'Dieser Bereich wird gerade geprüft und ist dafür gesperrt.';
const BLOCKED = {
  editLock: 'Die Moderation hat das Bearbeiten gesperrt.',
  modLock: 'Dieses Element hat die Moderation für Teilnehmende gesperrt.',
  archived: 'Dieses Board ist archiviert und schreibgeschützt.',
  incognitoLate: 'Nach dem Ende des Inkognito-Modus geht das nicht mehr ohne Namen. Die Änderung wurde nicht übernommen.',
  concealed: 'Dieser Bereich ist verborgen. Nur der Besitzer oder die Moderation kann hier etwas ändern.',
};

/*
 * plan(b, uid, role) prüft auf dem aktuellen Stand und liefert { ops, result }. Vor jedem Durchlauf werden Token und Rolle neu gelesen und
 * das Board neu geholt: Während einer Bildprüfung kann der Zugriff enden, das Board wiederhergestellt oder aus dem Speicher
 * genommen werden. Zwischen dem letzten Holen und applyOps liegt kein await.
 */
async function change(req, boardId, plan) {
  const verified = new Set();
  let nameless = false; // Begann die Anfrage im Inkognito-Modus, bleibt sie ohne Namen, auch wenn er inzwischen endet
  for (let round = 0; ; round++) {
    const { user } = await identify(req, 'write');
    const { board, role } = await access(user, boardId);
    if (!boards.canEdit(role)) throw new HttpError(403, 'Du darfst dieses Board nicht bearbeiten.');
    boards.assertWritable(board);
    const b = await loaded(boardId);
    if (b.restoring) throw new HttpError(409, 'Board wird gerade wiederhergestellt.');
    nameless = nameless || boards.isIncognito(b);
    const uid = String(user.id);
    const { ops, result } = plan(b, uid, role);
    const todo = boards.uncheckedImages(b, ops, verified);
    if (!todo.length) {
      const reply = boards.applyOps(b, boards.expandPatches(b, ops, uid, boards.unknownTo(b, uid, role)), { ...senderOf(user, role), incognito: nameless });
      return result(reply);
    }
    const rejected = await uploads.checkPending(todo, verified, { req, userId: user.id }, round);
    if (rejected.length) throw new HttpError(422, rejected[0].reason, 'upload_rejected');
  }
}

const LAYER_LOCKED = 'Die Ebene dieses Elements ist gesperrt. Entsperre sie zuerst auf dem Board.';

function refuse(reply) {
  if (reply.blocked === 'failed') throw new HttpError(500, 'Interner Serverfehler');
  if (reply.blocked === 'layerLock') throw new HttpError(409, LAYER_LOCKED, 'locked');
  if (reply.blocked === 'reviewLock') throw new HttpError(409, REVIEW_LOCKED, 'locked');
  if (reply.blocked === 'tooLarge') throw new HttpError(413, 'Das Element ist zu groß oder liegt zu weit außen.', 'too_large');
  if (reply.blocked === 'docSpace') throw new HttpError(409, boards.DOC_SPACE, 'doc_space');
  if (BLOCKED[reply.blocked]) throw new HttpError(403, BLOCKED[reply.blocked], ['concealed', 'archived'].includes(reply.blocked) ? reply.blocked : 'moderation_locked');
  throw new HttpError(409, 'Die Änderung wurde nicht übernommen.');
}

// Fremde private und verborgene Elemente gibt es für diese Person nicht. Kommentare haben eigene Routen und Regeln.
function visibleElement(b, id, uid, role) {
  const el = b.elements.get(id);
  if (!el || el.type === 'comment' || !boards.canSeeElement(b, el, uid, role)) throw new HttpError(404, 'Element nicht gefunden.');
  return el;
}

// Verbindungen nur zu Elementen, die es gibt und die die Person sieht. prev: Was schon verbunden war, darf bleiben.
function checkEnds(b, ends, uid, role) {
  for (const [name, end] of ends) {
    if (!end || !end.id) continue;
    const target = b.elements.get(end.id);
    if (!target || ['connector', 'comment'].includes(target.type) || !boards.canSeeElement(b, target, uid, role)) throw E.invalid(name);
  }
}

/* ---------------- Lesen ---------------- */

function pageOf(url) {
  const limit = url.searchParams.get('limit') ?? String(PAGE_DEFAULT);
  const cursor = url.searchParams.get('cursor');
  if (!/^\d{1,4}$/.test(limit) || Number(limit) < 1 || Number(limit) > PAGE_MAX) throw E.invalid('limit');
  if (cursor !== null && !boards.validId(cursor)) throw E.invalid('cursor');
  return { limit: Number(limit), cursor };
}

// Feste Reihenfolge nach Kennung: Kommt beim Blättern etwas dazu oder fällt weg, wird nichts übersprungen und nichts doppelt geliefert
// Sortiert wird je Board und Stand nur einmal: Wer ein großes Board durchblättert, fragt sonst hundertmal nach derselben Reihenfolge.
const orders = new WeakMap(); // Board → { seq, size, ids }
function orderOf(b) {
  const known = orders.get(b);
  if (known && known.seq === b.seq && known.size === b.elements.size) return known.ids;
  const ids = [...b.elements.keys()].sort((x, y) => (x < y ? -1 : 1));
  orders.set(b, { seq: b.seq, size: ids.length, ids });
  return ids;
}
function after(ids, cursor) {
  if (cursor === null) return 0;
  let lo = 0, hi = ids.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (ids[mid] > cursor) hi = mid;
    else lo = mid + 1;
  }
  return lo;
}

// fits(el): gehört es in die Liste und darf die Person es sehen?
function paged(b, fits, { limit, cursor }, view) {
  const ids = orderOf(b), items = [];
  let bytes = 0;
  for (let i = after(ids, cursor); i < ids.length; i++) {
    const el = b.elements.get(ids[i]);
    if (!el || !fits(el)) continue;
    const item = view(el);
    bytes += JSON.stringify(item).length;
    if (items.length && (items.length >= limit || bytes > PAGE_BYTES)) return { items, nextCursor: items[items.length - 1].id };
    items.push(item);
  }
  return { items, nextCursor: null };
}

const BOARD_COLUMNS = `${boardClasses.COLUMNS}, b.id, b.name, b.created_at, b.updated_at, b.owner_id, b.link_access, b.team_id, b.team_role, b.tags, b.description, b.icon, b.status, (b.archived_at IS NOT NULL) AS archived, m.role AS member_role, wa.role AS workspace_role, (tm.user_id IS NOT NULL) AS team_member, ${boards.linkOpen('b', '$1')} AS link_open,
  COALESCE(o.display_name, o.username) AS owner_name`;
const BOARD_JOINS = `LEFT JOIN users o ON o.id = b.owner_id
  LEFT JOIN board_members m ON m.board_id = b.id AND m.user_id = $1
  LEFT JOIN team_members tm ON tm.team_id = b.team_id AND tm.user_id = $1
  ${workspaceAccess.join('b', '$1')}`;

function boardView(row, user) {
  // Noch nicht gespeicherte Änderungen aus dem Arbeitsspeicher bevorzugen
  const live = boards.cache.get(row.id);
  return {
    id: row.id, name: live ? live.name : row.name, role: boards.roleFor(row, user), owner: row.owner_name || null,
    createdAt: new Date(row.created_at).toISOString(), updatedAt: new Date(live ? live.updatedAt : row.updated_at).toISOString(),
    tags: row.tags, archived: row.archived, description: row.description, icon: row.icon || null, status: row.status, classification: row.class?.name ?? null,
  };
}

async function readBoard(user, id) {
  const { board, role } = await access(user, id);
  const row = await db.one(`SELECT ${BOARD_COLUMNS} FROM boards b ${BOARD_JOINS} WHERE b.id = $2 AND b.deleted_at IS NULL`, [user.id, id]);
  if (!row) throw new HttpError(404, 'Board nicht gefunden.');
  const view = boardView(row, user);
  // Namen von Feldern und Ebenen gehören zum Inhalt: Es gilt „Kopieren und Exportieren“ wie bei den Elementen
  if (!boards.mayCopy(board, role)) return view;
  const s = boards.cache.get(id)?.session || (await db.one(`SELECT jsonb_build_object('cardFields', session->'cardFields', 'layers', session->'layers', 'background', session->'background') AS s FROM boards WHERE id = $1`, [id])).s;
  return {
    ...view,
    cardFields: (s.cardFields || []).map((x) => ({ id: x.id, name: x.name, type: x.type, ...(x.options ? { options: x.options } : {}), shown: x.show })),
    layers: (s.layers || []).map((l) => ({ id: l.id, name: l.name, locked: l.locked })),
    background: s.background || null,
  };
}

function boardName(body) {
  E.assertObject(body);
  for (const k of Object.keys(body)) if (k !== 'name') throw E.unknown(k);
  const name = plainText(body.name, 200);
  if (!name || body.name.trim().length > 200) throw E.invalid('name');
  return name;
}

/* ---------------- Routen ---------------- */

async function body(req, limit = BODY_MAX) {
  // Angekündigte Übergröße gleich ablehnen: Beim Lesen hilft nur noch, die Verbindung zu trennen
  if (Number(req.headers['content-length']) > limit) throw new HttpError(413, 'Anfrage zu groß');
  // Ein Bild darf über eine langsame Leitung länger als die feste Frist brauchen
  return readJson(req, limit, limit > BODY_MAX ? { steady: true, patient: true } : undefined);
}

function register(r) {
  // Jede Route läuft hier durch: Token prüfen, zählen, dann erst arbeiten. Der Umfang kommt nach dem Zählen: Sonst blieben
  // Schreibversuche mit einem nur lesenden Token ungezählt und ließen sich beliebig oft wiederholen.
  const route = (method, pattern, scope, handler) => r.route(method, pattern, async (req, res, ctx) => {
    const who = await identify(req);
    auth.rateLimit('api:' + who.tokenId, RATE_MAX, 60000);
    auth.rateLimit('api-user:' + who.user.id, RATE_PERSON, 60000); // Viele Tokens ergeben nicht beliebig viele Aufrufe
    assertScope(who, scope);
    return handler(req, res, { ...ctx, user: who.user });
  });

  // Dieselbe Auswahl wie in der Board-Übersicht: eigene, geteilte, Boards der Teams und Arbeitsbereiche und über einen Link besuchte
  route('GET', '/api/v1/boards', 'read', async (req, res, { user, url }) => {
    const { limit, cursor } = pageOf(url);
    const rows = (await db.query(
      `SELECT ${BOARD_COLUMNS} FROM boards b ${BOARD_JOINS}
         LEFT JOIN board_visits v ON v.board_id = b.id AND v.user_id = $1
        WHERE b.deleted_at IS NULL AND (b.owner_id = $1 OR m.user_id IS NOT NULL OR tm.user_id IS NOT NULL OR wa.role IS NOT NULL OR (v.user_id IS NOT NULL AND ${boards.linkOpen('b', '$1')}))
          AND ($2::text IS NULL OR b.id COLLATE "C" > $2)
        ORDER BY b.id COLLATE "C" LIMIT $3`, [user.id, cursor, limit + 1])).rows;
    const items = rows.slice(0, limit).map((row) => boardView(row, user));
    json(res, 200, { items, nextCursor: rows.length > limit ? items[items.length - 1].id : null });
  });

  route('POST', '/api/v1/boards', 'write', async (req, res) => {
    const name = boardName(await body(req));
    const { user, tokenId } = await identify(req, 'write');
    const replay = await replays.claim(req, tokenId, 'board', { name }, boards.newId()), id = replay?.ref;
    const there = async () => !!(await db.one('SELECT 1 AS x FROM boards WHERE id = $1', [id]));
    if (replay?.again && (replay.done || await there())) {
      // Inzwischen gelöscht oder ohne Zugriff: wie bei jedem anderen Abruf „nicht gefunden“
      const view = await readBoard(user, id);
      if (!replay.done) await replay.finish();
      return json(res, 201, view, REPLAYED);
    }
    let made;
    try {
      made = await boards.create({ ...(id ? { id } : {}), name, ownerId: user.id });
    } catch (e) {
      if (!id || e.code !== '23505' || !(await there())) throw e;
      made = id; // Zwei Versuche mit demselben Schlüssel zugleich: Der andere war schneller
    }
    await replay?.finish();
    json(res, 201, await readBoard(user, made));
  });

  route('GET', '/api/v1/boards/:id', 'read', async (req, res, { user, params }) => json(res, 200, await readBoard(user, params.id)));

  route('PATCH', '/api/v1/boards/:id', 'write', async (req, res, { user, params }) => {
    const name = boardName(await body(req));
    await change(req, params.id, () => ({
      ops: [{ op: 'rename', name }],
      result: (reply) => {
        if (reply.blocked) refuse(reply);
      },
    }));
    json(res, 200, await readBoard(user, params.id));
  });

  route('GET', '/api/v1/boards/:id/elements', 'read', async (req, res, { user, params, url }) => {
    const page = pageOf(url);
    const types = url.searchParams.get('type') === null ? null : url.searchParams.get('type').split(',');
    if (types && !types.every((t) => E.TYPES.includes(t))) throw E.invalid('type');
    const { role } = await readable(user, params.id);
    const b = await loaded(params.id);
    const fits = (el) => el.type !== 'comment' && (!types || types.includes(el.type)) && boards.canSeeElement(b, el, String(user.id), role);
    json(res, 200, paged(b, fits, page, (el) => E.toApi(el, { session: b.session })));
  });

  route('POST', '/api/v1/boards/:id/elements', 'write', async (req, res, { params }) => {
    const sent = await body(req, BODY_MAX_ELEMENT), el = E.forCreate(sent);
    const { user, tokenId } = await identify(req, 'write');
    const replay = await replays.claim(req, tokenId, `element:${params.id}`, sent, el.id);
    if (replay) el.id = replay.ref;
    const out = await change(req, params.id, (b, uid, role) => {
      if (replay?.again) {
        if (b.elements.has(el.id)) return { ops: [], result: () => null };
        if (replay.done) throw new HttpError(404, 'Element nicht gefunden.'); // angelegt und inzwischen gelöscht
      }
      if (el.type === 'connector') checkEnds(b, [['from', el.from], ['to', el.to]], uid, role);
      E.assertConfig(b.session, el);
      const seen = [...b.elements.values()].filter((e) => boards.canSeeElement(b, e, uid, role));
      const next = { ...el };
      // Ohne Angabe obenauf bzw. als letzter Frame, wie im Browser
      if (next.z === undefined) next.z = seen.reduce((m, e) => Math.max(m, Number(e.z) || 0), 0) + 1;
      if (next.type === 'frame' && next.order === undefined) next.order = seen.reduce((m, e) => (e.type === 'frame' ? Math.max(m, Number(e.order) || 0) : m), 0) + 1;
      return {
        ops: [{ op: 'upsert', el: next }],
        result: (reply) => (b.elements.has(el.id) ? E.toApi(b.elements.get(el.id), { full: true, session: b.session }) : refuse(reply)),
      };
    });
    await replay?.finish();
    if (out) return json(res, 201, out);
    // Schon angelegt: der Stand von jetzt. Wie jede Antwort auf eine Änderung auch, wenn das Kopieren eingeschränkt ist (change hat das Bearbeiten geprüft).
    const { role } = await access(user, params.id), b = await loaded(params.id);
    return json(res, 201, E.toApi(visibleElement(b, el.id, String(user.id), role), { full: true, session: b.session }), REPLAYED);
  });

  route('GET', '/api/v1/boards/:id/elements/:eid', 'read', async (req, res, { user, params }) => {
    const { role } = await readable(user, params.id);
    const b = await loaded(params.id);
    json(res, 200, E.toApi(visibleElement(b, params.eid, String(user.id), role), { full: true, session: b.session }));
  });

  route('PATCH', '/api/v1/boards/:id/elements/:eid', 'write', async (req, res, { params }) => {
    const patch = await body(req);
    const out = await change(req, params.id, (b, uid, role) => {
      const prev = visibleElement(b, params.eid, uid, role);
      const ops = E.forPatch(prev, patch);
      if (ops[0]?.set) E.assertConfig(b.session, ops[0].set);
      if (boardConfig.layerLocked(b.session, prev)) throw new HttpError(409, LAYER_LOCKED, 'locked');
      if (E.lockedAgainst(prev, patch)) throw new HttpError(409, 'Dieses Element ist gesperrt. Entsperre es zuerst.', 'locked');
      if (prev.type === 'connector') {
        const set = ops[0]?.set || {};
        checkEnds(b, ['from', 'to'].filter((k) => set[k] && set[k].id !== prev[k]?.id).map((k) => [k, set[k]]), uid, role);
      }
      return {
        ops,
        result: (reply) => {
          const el = b.elements.get(params.eid);
          return el && el !== prev && !reply.blocked ? E.toApi(el, { full: true, session: b.session }) : refuse(reply);
        },
      };
    });
    json(res, 200, out);
  });

  route('DELETE', '/api/v1/boards/:id/elements/:eid', 'write', async (req, res, { params }) => {
    const deleted = await change(req, params.id, (b, uid, role) => {
      const el = visibleElement(b, params.eid, uid, role);
      if (boardConfig.layerLocked(b.session, el)) throw new HttpError(409, LAYER_LOCKED, 'locked');
      if (el.locked) throw new HttpError(409, 'Dieses Element ist gesperrt. Entsperre es zuerst.', 'locked');
      // Wie im Browser verschwinden angeschlossene Verbinder mit, sonst blieben sie ohne Ziel zurück
      const lines = [...b.elements.values()].filter((e) => e.type === 'connector' && e.id !== el.id && (e.from?.id === el.id || e.to?.id === el.id)
        && boards.canSeeElement(b, e, uid, role) && (!e.modLock || boards.isFacilitator(b, uid, role)));
      const ids = [el.id, ...lines.map((e) => e.id)];
      return { ops: ids.map((id) => ({ op: 'delete', id })), result: (reply) => (b.elements.has(el.id) ? refuse(reply) : ids.filter((id) => !b.elements.has(id))) };
    });
    json(res, 200, { deleted });
  });

  // Kommentare liest wie im Browser jede Rolle
  route('GET', '/api/v1/boards/:id/comments', 'read', async (req, res, { user, params, url }) => {
    const page = pageOf(url);
    const { role } = await readable(user, params.id);
    const b = await loaded(params.id);
    const sees = (el) => boards.canSeeElement(b, el, String(user.id), role);
    json(res, 200, paged(b, (el) => el.type === 'comment' && sees(el), page, (el) => E.commentToApi(el, !!el.anchor && sees(b.elements.get(el.anchor.id)))));
  });
}

const router = new Router();
register(router);

function sendError(req, res, err) {
  // Zwei Änderungen haben sich gegenseitig blockiert, die Datenbank hat eine zurückgerollt: Ein neuer Versuch gelingt
  const e = db.isConflict(err) ? new HttpError(409, 'Jemand hat gerade dasselbe geändert. Bitte versuche es noch einmal.', 'conflict') : db.isBadValue(err) ? new HttpError(400, 'Ungültige Angabe.') : err;
  if (db.isBadValue(err)) log.warn('Die Datenbank nahm einen Wert nicht an', { method: req.method, code: err.code });
  const status = e.status || 500;
  if (status < 500 || e.code === 'restarting') log.debug('Anfrage abgelehnt', { method: req.method, status, code: e.code || CODES[status] });
  else log.error('Unerwarteter Fehler bei der Anfrage', { method: req.method, err: e });
  if (res.headersSent) return res.end();
  const headers = {};
  if (status === 401) headers['WWW-Authenticate'] = 'Bearer';
  if (status === 429) headers['Retry-After'] = String(e.retryAfter || 60);
  if (e.code === 'restarting') headers['Retry-After'] = '5';
  // Der Rest einer zu großen oder zu langsamen Anfrage soll nicht als nächste Anfrage gelesen werden
  if (status === 408 || status === 413) headers.Connection = 'close';
  const message = status === 429 ? i18n.tr(`Zu viele Anfragen. Bitte warte ${headers['Retry-After']} Sekunden.`) : failure(e).error;
  return json(res, status, { error: { code: status >= 500 && e.code !== 'restarting' ? 'internal' : e.code || CODES[status] || 'error', message, requestId: res.getHeader('X-Request-Id') } }, headers);
}

async function handle(req, res, url) {
  try {
    const m = router.match(req.method, url.pathname);
    if (!m) throw new HttpError(404, 'Nicht gefunden');
    if (m.methodNotAllowed) throw new HttpError(405, 'Methode nicht erlaubt');
    if (m.badRequest) throw new HttpError(400, 'Ungültige Adresse');
    await m.handler(req, res, { params: m.params, url });
  } catch (e) {
    sendError(req, res, e);
  }
}

module.exports = { register, handle, sendError };
