'use strict';
const log = require('../log').child('scim');
const tidyUp = require('../tidy-up');
// SCIM 2.0: Der Identitätsanbieter legt Konten an, ändert sie und sperrt sie. Gruppen werden nicht übertragen.
const crypto = require('crypto');
const db = require('../db');
const auth = require('../auth');
const boards = require('../boards');
const settings = require('../settings');
const audit = require('../audit');
const invites = require('../invites');
const teams = require('../teams');
const { guarded, readRaw, parseJson, limitIp } = require('../http');
const { looksLikeEmail } = require('../email');

const USER = 'urn:ietf:params:scim:schemas:core:2.0:User';
const LIST = 'urn:ietf:params:scim:api:messages:2.0:ListResponse';
const ERROR = 'urn:ietf:params:scim:api:messages:2.0:Error';
const PATCH = 'urn:ietf:params:scim:api:messages:2.0:PatchOp';
const MAX_PAGE = 200;

const send = (res, status, body, headers = {}) => {
  res.writeHead(status, { 'Content-Type': 'application/scim+json; charset=utf-8', 'Cache-Control': 'no-store', ...headers });
  res.end(body === undefined ? '' : JSON.stringify(body));
};

class ScimError extends Error {
  constructor(status, detail, scimType) {
    super(detail);
    this.status = status;
    this.scimType = scimType;
  }
}

async function authorized(req) {
  const s = (await settings.get()).scim;
  if (!s.enabled || !s.tokenHash) throw new ScimError(404, 'SCIM is not enabled.');
  auth.rateLimit('scim:' + limitIp(req), 600, 60000);
  const m = /^Bearer\s+(\S+)$/i.exec(String(req.headers.authorization || ''));
  const given = Buffer.from(auth.sha256(m ? m[1] : ''));
  if (!crypto.timingSafeEqual(given, Buffer.from(s.tokenHash))) {
    auth.rateLimit('scim-fail:' + limitIp(req), 20, 15 * 60000);
    throw new ScimError(401, 'Invalid token.');
  }
}

const baseOf = (req) => `/scim/v2`;

function toScim(u, req) {
  return {
    schemas: [USER], id: String(u.id), userName: u.email, displayName: u.display_name || u.username, active: u.status === 'active',
    name: { formatted: u.display_name || u.username }, emails: [{ value: u.email, primary: true, type: 'work' }],
    meta: { resourceType: 'User', created: new Date(u.created_at).toISOString(), lastModified: new Date(u.last_login_at || u.created_at).toISOString(), location: `${baseOf(req)}/Users/${u.id}` },
  };
}

const truthy = (v) => v === true || String(v).toLowerCase() === 'true';
const validEmail = looksLikeEmail;

// Anmeldeadresse aus einer Liste: Hauptadresse oder dienstliche, sonst eine ohne Angabe der Art. Private und andere Nebenadressen pflegen Personen oft
// selbst, sie werden nie zur Anmeldeadresse.
const loginAddress = (list) => {
  const all = [].concat(list ?? []).map((e) => (e && typeof e === 'object' ? e : { value: e })), kind = (e) => String(e.type ?? '').toLowerCase();
  return (all.find((e) => e.value && truthy(e.primary)) || all.find((e) => e.value && kind(e) === 'work') || all.find((e) => e.value && !kind(e)))?.value;
};
const LOGIN_EMAIL = /^emails(\[(type eq "?work"?|primary eq "?true"?)( and [^\]]*)?\])?(\.value)?$/;
const addressOf = (v) => String(v || '').trim().toLowerCase();

// Ein Wert null heißt in SCIM dasselbe wie „nicht angegeben“ (RFC 7643, 2.5)
const given = (v) => v !== undefined && v !== null;

// Angaben aus einem SCIM-Benutzer, unabhängig davon, wie der Anbieter sie schickt
function fieldsOf(body) {
  const email = addressOf(body.userName || loginAddress(body.emails));
  const name = String(body.displayName || (body.name && (body.name.formatted || [body.name.givenName, body.name.familyName].filter(Boolean).join(' '))) || email.split('@')[0] || '').trim();
  return { email, name, active: given(body.active) ? truthy(body.active) : undefined };
}

async function byId(id) {
  if (!/^\d{1,18}$/.test(String(id))) throw new ScimError(404, 'User not found.');
  const u = await db.one(`SELECT * FROM users WHERE id = $1 AND role <> 'guest'`, [id]);
  if (!u) throw new ScimError(404, 'User not found.');
  return u;
}

// Das letzte lokale Admin-Konto bleibt, auch wenn der Identitätsanbieter es abschaltet, und ebenso das letzte aktive überhaupt.
// Nur unter der Tabellensperre aufrufen, die auch die Administration nimmt: Zwei gleichzeitige Änderungen zählten sonst jeweils die andere Person mit.
async function assertMayDisable(c, u) {
  if (u.role !== 'admin' || u.status !== 'active') return;
  const r = (await c.query(`SELECT count(*)::int AS n, count(*) FILTER (WHERE password_hash <> $1)::int AS local FROM users WHERE role = 'admin' AND status = 'active' AND id <> $2`, [auth.EXTERNAL_HASH, u.id])).rows[0];
  if (u.password_hash !== auth.EXTERNAL_HASH && !r.local) throw new ScimError(409, 'The last local administrator cannot be disabled.', 'mutability');
  if (!r.n) throw new ScimError(409, 'The last administrator cannot be disabled.', 'mutability');
}

// $4: active aus der Anfrage oder null. Entsperren kann der Abgleich nur, was er selbst gesperrt hat: Eine Sperre der Administration bleibt, bis sie
// dort aufgehoben wird, sonst nähme sie der nächste Lauf des Identitätsanbieters zurück.
const ACTIVE = `status = CASE WHEN $4::boolean IS FALSE THEN 'disabled' WHEN $4 AND x.status = 'disabled' AND x.disabled_by = 'scim' THEN 'active' ELSE x.status END,
  disabled_by = CASE WHEN $4 IS FALSE AND x.status <> 'disabled' THEN 'scim' WHEN $4 AND x.disabled_by = 'scim' THEN NULL ELSE x.disabled_by END`;

async function update(id, f, req) {
  const name = auth.nameFrom(f.name) || null;
  if (f.email && !validEmail(f.email)) throw new ScimError(400, 'Invalid e-mail address.', 'invalidValue');
  let row, u;
  try {
    // Unbestätigtes Konto: Jemand anderes könnte es mit dieser Adresse angelegt haben. Der Abgleich bestätigt es, darum gilt das bisherige
    // Kennwort nicht weiter (wie beim Verknüpfen in identity.js). Entschieden wird in der Anweisung selbst, nicht nach dem gelesenen Stand.
    row = await db.tx(async (c) => {
      if (f.active === false) await db.lockUsers(c);
      // Erst jetzt lesen: Bis hierher hat die Anfrage auf ihren Körper gewartet. Was sie nicht nennt, bleibt, wie es in der Datenbank steht.
      u = (await c.query(`SELECT * FROM users WHERE id = $1 AND role <> 'guest' FOR UPDATE`, [id])).rows[0];
      if (!u) throw new ScimError(404, 'User not found.');
      if (f.email && auth.ownsAddress(u) && f.email.toLowerCase() !== String(u.email).toLowerCase()) throw new ScimError(403, 'The address of a local administrator cannot be changed through SCIM.', 'mutability');
      if (f.active === false) await assertMayDisable(c, u);
      const done = (await c.query(`UPDATE users x SET email = COALESCE($2, x.email), display_name = COALESCE($3, x.display_name), username = COALESCE($3, x.display_name, x.username), ${ACTIVE}, email_verified_at = COALESCE(x.email_verified_at, now()),
                               password_hash = CASE WHEN x.email_verified_at IS NULL THEN $5 ELSE x.password_hash END
                          FROM (SELECT id, email_verified_at IS NULL AS unverified, status AS was FROM users WHERE id = $1 FOR UPDATE) old WHERE x.id = old.id RETURNING x.*, old.unverified, old.was`,
    [u.id, f.email || null, name, f.active ?? null, auth.EXTERNAL_HASH])).rows[0];
      if (done.status !== 'active') await teams.revokeStaleLinks(c, u.id);
      return done;
    });
  } catch (e) {
    if (e.code === '23505') throw new ScimError(409, 'This e-mail address is already in use.', 'uniqueness');
    throw e;
  }
  auth.invalidateUser(u.id);
  const { status } = row, disabled = status === 'disabled' && row.was !== 'disabled';
  if (disabled) boards.kickUser(null, u.id, 'disabled'); // zuerst, das Übrige kann scheitern
  if (row.unverified) await auth.destroyUserSessions(u.id);
  const moved = String(row.email).toLowerCase() !== String(u.email).toLowerCase();
  if (moved && !row.unverified) await auth.dropTokens(u.id);
  if (moved) {
    audit.log(req, 'email_changed', { userId: u.id, details: { from: u.email, to: row.email, provider: 'scim' } });
    if (row.password_hash !== auth.EXTERNAL_HASH) require('../mail').addressChanged(u, row.email);
  }
  if (disabled) {
    await auth.destroyUserSessions(u.id);
    audit.log(req, 'scim_user_disabled', { userId: u.id });
    await tidyUp(() => require('../guests').dropStale());
  }
  if (status === 'active' && row.was === 'disabled') audit.log(req, 'scim_user_enabled', { userId: u.id });
  if (status !== 'active') await require('../cloud-files').forgetUser(u.id);
  return row;
}

// Nur die einfachen Pfade, die Identitätsanbieter tatsächlich senden
function applyPatch(f, ops) {
  let mail = '';
  const name = {}; // Schlüssel klein geschrieben: formatted, givenname, familyname
  for (const op of ops) {
    if (!op || typeof op !== 'object') throw new ScimError(400, 'Invalid operation.', 'invalidSyntax');
    if (!/^(add|replace)$/i.test(String(op.op))) {
      if (/^remove$/i.test(String(op.op))) continue;
      throw new ScimError(400, 'Unknown operation.', 'invalidSyntax');
    }
    const path = String(op.path || '');
    const values = path ? { [path]: op.value } : (op.value && typeof op.value === 'object' ? op.value : {});
    for (const [k, v] of Object.entries(values)) {
      const key = k.toLowerCase();
      if (!given(v)) continue;
      if (key === 'active') f.active = truthy(v);
      else if (key === 'username') f.email = addressOf(v);
      else if (LOGIN_EMAIL.test(key)) mail = addressOf(key.includes('[') && !Array.isArray(v) ? v?.value ?? v : loginAddress(v)) || mail;
      else if (key === 'displayname') f.name = String(v).trim();
      else if (key === 'name' && typeof v === 'object') for (const [part, x] of Object.entries(v)) given(x) && (name[part.toLowerCase()] = String(x).trim());
      else if (key.startsWith('name.')) name[key.slice(5)] = String(v).trim();
    }
  }
  if (!f.email && mail) f.email = mail; // userName hat Vorrang
  // Ein einzelner Namensteil genügt nicht: Den anderen kennt vibeboard nicht, der Anzeigename verlöre ihn
  if (!f.name) f.name = name.formatted || (given(name.givenname) && given(name.familyname) ? [name.givenname, name.familyname].filter(Boolean).join(' ') : '');
  return f;
}

async function listUsers(req, res, url) {
  const start = Math.min(1e9, Math.max(1, Math.floor(Number(url.searchParams.get('startIndex'))) || 1));
  const count = Math.max(0, Math.min(MAX_PAGE, Math.floor(Number(url.searchParams.get('count') ?? 100)) || 0));
  const filter = url.searchParams.get('filter') || '';
  let where = `role <> 'guest' AND email IS NOT NULL`;
  const args = [];
  if (filter) {
    const m = /^(userName|emails\.value|emails)\s+eq\s+"([^"]*)"$/i.exec(filter.trim());
    if (!m) throw new ScimError(400, 'This filter is not supported.', 'invalidFilter');
    args.push(m[2].toLowerCase());
    where += ` AND lower(email) = $${args.length}`;
  }
  const total = (await db.one(`SELECT count(*)::int AS n FROM users WHERE ${where}`, args)).n;
  const rows = (await db.query(`SELECT * FROM users WHERE ${where} ORDER BY id LIMIT ${count} OFFSET ${start - 1}`, args)).rows;
  send(res, 200, { schemas: [LIST], totalResults: total, startIndex: start, itemsPerPage: rows.length, Resources: rows.map((u) => toScim(u, req)) });
}

async function createUser(req, res, body) {
  const f = fieldsOf(body);
  if (!validEmail(f.email)) throw new ScimError(400, 'userName must be an e-mail address.', 'invalidValue');
  const name = auth.nameFrom(f.name, f.email.split('@')[0], 'Konto');
  const row = await db.tx(async (c) => {
    await db.lockUsers(c);
    if ((await c.query('SELECT 1 FROM users WHERE lower(email) = $1', [f.email])).rows[0]) throw new ScimError(409, 'This account already exists.', 'uniqueness');
    return (await c.query(
      `INSERT INTO users (username, email, display_name, password_hash, role, status, color, email_verified_at, password_changed_at, disabled_by)
       VALUES ($1, $2, $1, $3, 'user', $4, $5, now(), now(), CASE WHEN $4::text = 'disabled' THEN 'scim' END) RETURNING *`,
      [name, f.email, auth.EXTERNAL_HASH, f.active === false ? 'disabled' : 'active', auth.randomColor()])).rows[0];
  });
  audit.log(req, 'scim_user_created', { userId: row.id });
  await invites.claim(row).catch((e) => log.error('Einladungen konnten nicht eingelöst werden', { userId: row.id, err: e }));
  send(res, 201, toScim(row, req));
}

const SERVICE_CONFIG = {
  schemas: ['urn:ietf:params:scim:schemas:core:2.0:ServiceProviderConfig'],
  patch: { supported: true }, bulk: { supported: false, maxOperations: 0, maxPayloadSize: 0 }, filter: { supported: true, maxResults: MAX_PAGE },
  changePassword: { supported: false }, sort: { supported: false }, etag: { supported: false },
  authenticationSchemes: [{ type: 'oauthbearertoken', name: 'Bearer', description: 'Token from the administration' }],
};
const RESOURCE_TYPE = { schemas: ['urn:ietf:params:scim:schemas:core:2.0:ResourceType'], id: 'User', name: 'User', endpoint: '/Users', schema: USER };

async function route(req, res, url) {
  await guarded(req, 'scim', () => authorized(req));
  const path = url.pathname.replace(/^\/scim\/v2\/?/, '').replace(/\/$/, '');
  const [kind, id] = path.split('/');
  const parse = async () => {
    const body = await readRaw(req, 256 * 1024).then((buf) => parseJson(buf, undefined, req)).catch((e) => {
      if (e.status === 413) throw new ScimError(413, 'Request too large.');
      if (e.status === 400) throw new ScimError(400, 'Invalid JSON.', 'invalidSyntax');
      throw e;
    });
    if (Array.isArray(body)) throw new ScimError(400, 'Invalid JSON.', 'invalidSyntax');
    return body;
  };
  if (kind === 'ServiceProviderConfig' && req.method === 'GET') return send(res, 200, SERVICE_CONFIG);
  if (kind === 'ResourceTypes' && req.method === 'GET') return send(res, 200, { schemas: [LIST], totalResults: 1, Resources: [RESOURCE_TYPE] });
  if (kind === 'Schemas' && req.method === 'GET') return send(res, 200, { schemas: [LIST], totalResults: 1, Resources: [{ id: USER, name: 'User', attributes: [] }] });
  if (kind !== 'Users') throw new ScimError(404, 'Not found.');
  if (!id) {
    if (req.method === 'GET') return listUsers(req, res, url);
    if (req.method === 'POST') return createUser(req, res, await parse());
    throw new ScimError(405, 'Method not allowed.');
  }
  const u = await byId(id);
  if (req.method === 'GET') return send(res, 200, toScim(u, req));
  if (req.method === 'PUT') return send(res, 200, toScim(await update(u.id, fieldsOf(await parse()), req), req));
  if (req.method === 'PATCH') {
    const body = await parse();
    if (!Array.isArray(body.Operations)) throw new ScimError(400, 'Operations are missing.', 'invalidSyntax');
    return send(res, 200, toScim(await update(u.id, applyPatch({}, body.Operations), req), req));
  }
  // Gelöscht wird nicht: Boards und Verlauf bleiben, die Person kommt nur nicht mehr hinein
  if (req.method === 'DELETE') {
    await update(u.id, { active: false }, req);
    return send(res, 204);
  }
  throw new ScimError(405, 'Method not allowed.');
}

const sendBusy = (res) => send(res, 503, { schemas: [ERROR], status: '503', detail: 'Please try again.' }, { 'Retry-After': '5' });

async function handle(req, res, url) {
  try {
    await route(req, res, url);
  } catch (e) {
    if (e instanceof ScimError || (e.status && e.status < 500)) return send(res, e.status, { schemas: [ERROR], status: String(e.status), detail: e.message, ...(e.scimType ? { scimType: e.scimType } : {}) });
    // Gerade ändert jemand anderes Konten: Der Anbieter versucht es von selbst noch einmal
    if (db.isConflict(e)) return sendBusy(res);
    if (db.isBadValue(e)) {
      log.warn('Die Datenbank nahm einen Wert nicht an', { method: req.method, code: e.code });
      return send(res, 400, { schemas: [ERROR], status: '400', detail: 'Invalid value.', scimType: 'invalidValue' });
    }
    log.error('SCIM-Anfrage fehlgeschlagen', { err: e });
    send(res, 500, { schemas: [ERROR], status: '500', detail: 'Internal error' });
  }
}

module.exports = { handle, sendBusy, PATCH };
