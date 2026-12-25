'use strict';
// Eigene Formen: SVG-Dateien einer Person oder eines Teams. Auf dem Board landet eine Kopie als Bild. Kein Element verweist auf ein Paket:
// Darum kann niemand über ein Board an fremde Pakete gelangen, und wer eines löscht, verändert kein Board.
// Rechte: Persönliche Pakete sieht nur die Person selbst, auch die Administration nicht. Pakete eines Teams sehen seine Mitglieder, ändern
// können sie Team-Verwaltende. Fremde und unbekannte Pakete beantwortet der Server gleich.
const crypto = require('crypto');
const db = require('../db');
const { byName } = require('../collate');
const auth = require('../auth');
const audit = require('../audit');
const settings = require('../settings');
const log = require('../log').child('own-shapes');
const { plainText } = require('../plain-text');
const { MAX_BATCH, clean, store } = require('../shape-upload');
const { HttpError, readJson, json, sendPrivate } = require('../http');

const LIMITS = { packs: 10, icons: 300, bytes: 3 * 1024 * 1024 }; // Pakete je Person bzw. Team, Formen und Umfang je Paket
// Was eine Person insgesamt hochgeladen haben darf, auch in Teams: Teams legt jedes Konto beliebig viele an. Es zählt, bis die Formen gelöscht sind.
const PERSON = { icons: 1500, bytes: 15 * 1024 * 1024 };
const WORK_MS = 30000; // Rechenzeit fürs Bereinigen in zehn Minuten je Person: Manche Datei kostet viel mehr als ihre Größe vermuten lässt
const UPLOAD_KB = 40 * 1024; // in zehn Minuten je Person, auch für abgelehnte Dateien
const MAX_UPLOAD = 4 * 1024 * 1024; // je Aufruf. Kleiner als bei der Administration, denn das Prüfen kostet Rechenzeit und hier darf es jedes Konto.

const gone = () => new HttpError(404, 'Formenpaket nicht gefunden.');

async function person(req) {
  const user = await auth.requireUser(req);
  if (!(await settings.get()).collab.ownShapes) throw new HttpError(403, 'Eigene Formen sind in dieser Installation abgeschaltet.');
  return user;
}

// Paket, das diese Person sehen (edit: ändern) darf. In einer Transaktion zugleich gesperrt, damit Rechte und Grenzen beim Schreiben noch gelten.
async function packFor(c, id, user, { edit = false, lock = false } = {}) {
  if (!/^[a-z0-9]{12}$/.test(String(id))) throw gone();
  const p = (await c.query(`SELECT * FROM own_shape_packs WHERE id = $1${lock ? ' FOR UPDATE' : ''}`, [id])).rows[0];
  if (!p) throw gone();
  if (p.user_id !== null) {
    if (String(p.user_id) !== String(user.id)) throw gone();
    return p;
  }
  const m = (await c.query(`SELECT role FROM team_members WHERE team_id = $1 AND user_id = $2${lock ? ' FOR SHARE' : ''}`, [p.team_id, user.id])).rows[0];
  if (!m) throw gone();
  if (edit && m.role !== 'admin') throw new HttpError(403, 'Nur Team-Verwaltende können das ändern.');
  return p;
}

const note = (req, user, p, action, more = {}) => audit.log(req, 'own_shape_pack', { userId: user.id, details: { action, pack: p.id, team: p.team_id === null ? null : String(p.team_id), ...more } });

function register(r) {
  r.route('GET', '/api/own-shapes', async (req, res) => {
    const user = await auth.requireUser(req);
    if (!(await settings.get()).collab.ownShapes) return json(res, 200, { enabled: false, packs: [], teams: [] });
    const packs = (await db.query(`SELECT p.id, p.name, p.source, p.version, p.team_id, t.name AS team, m.role,
                                          (SELECT count(*)::int FROM own_shapes s WHERE s.pack_id = p.id) AS count, (SELECT coalesce(sum(s.bytes), 0)::int FROM own_shapes s WHERE s.pack_id = p.id) AS bytes
                                     FROM own_shape_packs p LEFT JOIN teams t ON t.id = p.team_id LEFT JOIN team_members m ON m.team_id = p.team_id AND m.user_id = $1
                                    WHERE p.user_id = $1 OR m.user_id = $1 ORDER BY p.team_id IS NOT NULL, ${byName('p.name')}, p.id`, [user.id])).rows;
    const teams = (await db.query(`SELECT t.id, t.name FROM teams t JOIN team_members m ON m.team_id = t.id WHERE m.user_id = $1 AND m.role = 'admin' ORDER BY ${byName('t.name')}, t.id`, [user.id])).rows;
    return json(res, 200, { enabled: true, limits: LIMITS, teams: teams.map((t) => ({ id: String(t.id), name: t.name })),
      packs: packs.map((p) => ({ id: p.id, name: p.name, source: p.source, version: p.version, team: p.team, mayEdit: p.team_id === null || p.role === 'admin', count: p.count, bytes: p.bytes })) });
  });

  r.route('GET', '/api/own-shapes/:opid', async (req, res, { params }) => {
    const user = await person(req);
    const p = await packFor(db, params.opid, user);
    auth.rateLimit('own-shapes-read:' + user.id, 240, 10 * 60000);
    // Als fertiger Text aus der Datenbank: Ein volles Paket zu zerlegen und wieder zusammenzusetzen hielte alle anderen auf
    const { shapes } = await db.one(`SELECT COALESCE(json_agg(json_build_object('n', n, 'name', name, 'vb', drawing->'vb', 'nodes', drawing->'nodes') ORDER BY n), '[]')::text AS shapes FROM own_shapes WHERE pack_id = $1`, [p.id]);
    sendPrivate(req, res, Buffer.from(`${JSON.stringify({ id: p.id, version: p.version }).slice(0, -1)},"shapes":${shapes}}`), { 'Content-Type': 'application/json; charset=utf-8' });
  });

  r.route('POST', '/api/own-shapes', async (req, res) => {
    const user = await person(req);
    auth.rateLimit('own-shapes:' + user.id, 60, 10 * 60000);
    const body = await readJson(req);
    const name = plainText(body.name, 80);
    if (!name) throw new HttpError(400, 'Bitte einen Namen für das Paket angeben.');
    const team = body.teamId === undefined || body.teamId === null ? null : String(body.teamId);
    if (team !== null && !/^\d{1,18}$/.test(team)) throw new HttpError(404, 'Team nicht gefunden.');
    const id = crypto.randomBytes(6).toString('hex');
    await db.tx(async (c) => {
      // Sperre auf Person bzw. Mitgliedschaft und Team: Gleichzeitige Aufrufe kämen sonst über die Grenze
      if (team === null) await c.query('SELECT 1 FROM users WHERE id = $1 FOR NO KEY UPDATE', [user.id]);
      else {
        const m = (await c.query('SELECT role FROM team_members WHERE team_id = $1 AND user_id = $2 FOR SHARE', [team, user.id])).rows[0];
        if (!m) throw new HttpError(404, 'Team nicht gefunden.');
        if (m.role !== 'admin') throw new HttpError(403, 'Nur Team-Verwaltende können das ändern.');
        await c.query('SELECT 1 FROM teams WHERE id = $1 FOR NO KEY UPDATE', [team]);
      }
      const n = (await c.query(`SELECT count(*)::int AS n FROM own_shape_packs WHERE ${team === null ? 'user_id' : 'team_id'} = $1`, [team ?? user.id])).rows[0].n;
      if (n >= LIMITS.packs) throw new HttpError(409, 'Es gibt schon zu viele Formenpakete.');
      await c.query('INSERT INTO own_shape_packs (id, user_id, team_id, name, source) VALUES ($1, $2, $3, $4, $5)', [id, team === null ? user.id : null, team, name, plainText(body.source, 300)]);
    });
    note(req, user, { id, team_id: team }, 'create');
    json(res, 201, { id });
  });

  r.route('PATCH', '/api/own-shapes/:opid', async (req, res, { params }) => {
    const user = await person(req);
    auth.rateLimit('own-shapes:' + user.id, 60, 10 * 60000);
    await packFor(db, params.opid, user, { edit: true });
    const body = await readJson(req);
    await db.tx(async (c) => {
      const p = await packFor(c, params.opid, user, { edit: true, lock: true });
      const name = body.name === undefined ? p.name : plainText(body.name, 80);
      if (!name) throw new HttpError(400, 'Bitte einen Namen für das Paket angeben.');
      await c.query('UPDATE own_shape_packs SET name = $2, source = $3, version = version + 1 WHERE id = $1', [p.id, name, body.source === undefined ? p.source : plainText(body.source, 300)]);
    });
    json(res, 200, { ok: true });
  });

  r.route('DELETE', '/api/own-shapes/:opid', async (req, res, { params }) => {
    const user = await person(req);
    const p = await db.tx(async (c) => {
      const pack = await packFor(c, params.opid, user, { edit: true, lock: true });
      await c.query('DELETE FROM own_shape_packs WHERE id = $1', [pack.id]);
      return pack;
    });
    note(req, user, p, 'delete');
    json(res, 200, { ok: true });
  });

  r.route('POST', '/api/own-shapes/:opid/icons', async (req, res, { params }) => {
    const user = await person(req);
    auth.rateLimit('own-shapes-upload:' + user.id, 60, 10 * 60000);
    // Vor dem Lesen des großen Rumpfs: Fremde sollen den Server damit nicht beschäftigen
    await packFor(db, params.opid, user, { edit: true });
    const body = await readJson(req, MAX_UPLOAD);
    const list = Array.isArray(body.icons) ? body.icons : [];
    if (!list.length || list.length > MAX_BATCH) throw new HttpError(400, 'Ungültige Anzahl an Dateien.');
    auth.rateLimit('own-shapes-kb:' + user.id, UPLOAD_KB, 10 * 60000, list.reduce((n, i) => n + (typeof i?.svg === 'string' ? Math.ceil(i.svg.length / 1024) : 1), 0));
    const work = 'own-shapes-ms:' + user.id;
    auth.rateLimit(work, WORK_MS, 10 * 60000, 0);
    // Virenscan und Bereinigen vor der Transaktion, danach gelten Rechte und Grenzen von neuem. Auf dem Board steht jede Form für sich in einem eigenen Bild: Die
    // Kennungen darin sind darum immer gleich benannt und verraten nichts über das Paket.
    const cleaned = await clean(list, { req, userId: user.id, kind: 'Eigene Form', prefix: () => 's', spent: (ms) => auth.addToLimit(work, 10 * 60000, ms) });
    // Das Prüfen dauert: Anmeldung, Konto und Freigabe können inzwischen enden
    auth.forgetRead(req);
    await person(req);
    const { p, added, rejected } = await db.tx(async (c) => {
      // Zuerst die Person, wie beim Anlegen: Gleichzeitige Aufrufe kämen sonst über ihre Grenze
      await c.query('SELECT 1 FROM users WHERE id = $1 FOR NO KEY UPDATE', [user.id]);
      const pack = await packFor(c, params.opid, user, { edit: true, lock: true });
      const stat = (await c.query('SELECT coalesce(max(n), -1)::int AS last, count(*)::int AS count, coalesce(sum(bytes), 0)::int AS bytes FROM own_shapes WHERE pack_id = $1', [pack.id])).rows[0];
      const all = (await c.query('SELECT count(*)::int AS icons, coalesce(sum(bytes), 0)::bigint AS bytes FROM own_shapes WHERE added_by = $1', [user.id])).rows[0];
      const room = { icons: PERSON.icons - all.icons, bytes: PERSON.bytes - Number(all.bytes) };
      const done = await store(cleaned, stat, { maxIcons: LIMITS.icons, maxBytes: LIMITS.bytes, room }, (drawing, name, n, size) =>
        c.query('INSERT INTO own_shapes (pack_id, n, name, drawing, bytes, added_by) VALUES ($1, $2, $3, $4, $5, $6)', [pack.id, n, name, JSON.stringify(drawing), size, user.id]));
      if (done.added.length) await c.query('UPDATE own_shape_packs SET version = version + 1 WHERE id = $1', [pack.id]);
      return { p: pack, ...done };
    });
    if (added.length) note(req, user, p, 'upload', { added: added.length, rejected: rejected.length });
    log.debug('Eigene Formen hochgeladen', { userId: user.id, added: added.length, rejected: rejected.length });
    json(res, 200, { added, rejected });
  });

  r.route('DELETE', '/api/own-shapes/:opid/icons/:n', async (req, res, { params }) => {
    const user = await person(req);
    await db.tx(async (c) => {
      const p = await packFor(c, params.opid, user, { edit: true, lock: true });
      const n = /^\d{1,9}$/.test(params.n) ? Number(params.n) : -1;
      if (!(await c.query('DELETE FROM own_shapes WHERE pack_id = $1 AND n = $2', [p.id, n])).rowCount) throw new HttpError(404, 'Symbol nicht gefunden.');
      await c.query('UPDATE own_shape_packs SET version = version + 1 WHERE id = $1', [p.id]);
    });
    json(res, 200, { ok: true });
  });
}

module.exports = { register, LIMITS, PERSON };
