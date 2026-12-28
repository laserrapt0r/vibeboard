'use strict';
// Eigene Formenpakete: Die Administration lädt SVG-Dateien hoch (einzeln oder aus einem ZIP-Archiv, entpackt im Browser). Visio-Schablonen gehen zuerst
// als Ganzes durch den Virenscan, dann macht der Browser SVG daraus (public/js/stencil-svg.js).
// Jede Datei läuft durch lib/svg-clean.js. Gespeichert und ausgeliefert wird nur die bereinigte Baumstruktur, nie die Datei selbst.
const crypto = require('crypto');
const db = require('../db');
const { byName } = require('../collate');
const auth = require('../auth');
const audit = require('../audit');
const log = require('../log').child('shape-packs');
const uploads = require('../uploads');
const { turns } = require('../gate');
const { MAX_BATCH, clean, store } = require('../shape-upload');
const { HttpError, MAX_BODY, readJson, readRaw, json, sendPrivate } = require('../http');

const MAX_PACKS = 50;
const MAX_ICONS = 3000;           // je Paket
const MAX_PACK_BYTES = 24 * 1024 * 1024;
const MAX_GROUPS = 200;
const ID_RE = /^[a-z0-9]{6,12}$/; // Gleiche Form in public/js/icons.js (cu-<Paket>-<Nr>)

const MAX_STENCIL = 50 * 1024 * 1024; // Gleiche Grenze in public/js/vsdx-import.js (LIMITS.file)
// Eine Schablonendatei liegt zum Scannen ganz im Arbeitsspeicher, darum immer nur eine
const scanTurn = turns({ running: 1, mine: 1, waiting: 1, queued: 5, waitMs: 30000, message: 'Gerade wird schon eine Datei geprüft. Bitte versuche es gleich noch einmal.' });

// Fingerabdruck wie in der Spalte print (Migration 51): Die Kennungen in einer Zeichnung sind je Symbol andere, der Rest ist bei derselben Zeichnung gleich
const PRINT = String.raw`hashtextextended(regexp_replace(($1::jsonb)::text, 'cu-[a-z0-9-]+-([a-z0-9]+)', 'p-\1', 'g'), 0)`;

const text = (v, max) => String(v ?? '').replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max).replace(/\p{Cs}/gu, ''); // Das Kürzen kann ein Zeichenpaar teilen

// Nummer eines Symbols zur Basis 36. Sie steht in einer INT-Spalte: Größere Werte wären ein Datenbankfehler (500) statt „nicht gefunden“
const numberOf = (n) => (typeof n === 'string' && /^[a-z0-9]{1,6}$/.test(n) && parseInt(n, 36) <= 2147483647 ? parseInt(n, 36) : null);

const iconsOf = (body) => {
  const list = Array.isArray(body.icons) ? body.icons : [];
  if (!list.length || list.length > MAX_BATCH) throw new HttpError(400, 'Ungültige Anzahl an Dateien.');
  return list;
};

// Das Prüfen dauert: Anmeldung und Rechte können inzwischen enden
const stillAdmin = (req) => {
  auth.forgetRead(req);
  return auth.requireAdmin(req);
};

// Geht nur die Antwort verloren, schickt der Browser dieselbe Portion mit derselben Kennung (once) noch einmal. Sie wird dann nicht wieder ausgeführt,
// auch nicht, solange der erste Aufruf noch läuft. Nur im Arbeitsspeicher und eine Stunde lang: Nach einem Neustart oder später lägen die Symbole doppelt im Paket.
const KEEP_MS = 60 * 60000;
const portionsSeen = new Map();
function once(key, run) {
  if (!key) return run();
  const seen = portionsSeen.get(key);
  if (seen) return seen;
  const work = run();
  portionsSeen.set(key, work);
  work.then(() => setTimeout(() => portionsSeen.delete(key), KEEP_MS).unref(), () => portionsSeen.delete(key));
  return work;
}

function checkId(id) {
  if (!ID_RE.test(String(id))) throw new HttpError(404, 'Formenpaket nicht gefunden.');
}

async function packOr404(id, c = db) {
  checkId(id);
  const p = (await c.query('SELECT * FROM shape_packs WHERE id = $1', [id])).rows[0];
  if (!p) throw new HttpError(404, 'Formenpaket nicht gefunden.');
  return p;
}

function register(r) {
  // Liste für das Panel und die Verwaltung. Alle Angemeldeten dürfen sie sehen, auch Gäste: Ihre Boards zeigen die Symbole ebenfalls.
  r.route('GET', '/api/shape-packs', async (req, res) => {
    await auth.requireUser(req, { guests: true });
    const rows = (await db.query(`SELECT p.id, p.name, p.source, p.version, p.updated_at, count(i.n)::int AS count, coalesce(sum(i.bytes), 0)::int AS bytes
                                    FROM shape_packs p LEFT JOIN shape_pack_icons i ON i.pack_id = p.id GROUP BY p.id ORDER BY ${byName('p.name')}, p.id`)).rows;
    json(res, 200, rows.map((p) => ({ id: p.id, name: p.name, source: p.source, version: p.version, count: p.count, bytes: p.bytes, updatedAt: p.updated_at })));
  });

  // Inhalt eines Pakets im Format der mitgelieferten Sätze (scripts/build-symbols.js). Die Version steckt im ETag.
  r.route('GET', '/api/shape-packs/:pid', async (req, res, { params: { pid: id } }) => {
    const user = await auth.requireUser(req, { guests: true });
    auth.rateLimit('shape-packs-read:' + user.id, 600, 10 * 60000);
    const p = await packOr404(id);
    const etag = `"sp-${p.id}-${p.version}"`;
    if (req.headers['if-none-match'] === etag) {
      res.writeHead(304, { ETag: etag, 'Cache-Control': 'private, no-cache' });
      return res.end();
    }
    // Als fertiger Text aus der Datenbank. Die Nummer steht darin zur Basis 36 und kommt darum getrennt davor
    const icons = (await db.query(`SELECT n, json_build_array(grp, name, tags, drawing->'vb', drawing->'nodes')::text AS rest FROM shape_pack_icons WHERE pack_id = $1 ORDER BY n`, [p.id])).rows;
    const body = { set: 'cu-' + p.id, name: p.name, source: p.source, version: p.version, mode: 'color',
      groups: (p.groups || []).map((g, i) => [String(i), g]) };
    return sendPrivate(req, res, Buffer.from(`${JSON.stringify(body).slice(0, -1)},"icons":[${icons.map((i) => `["${i.n.toString(36)}",${i.rest.slice(1)}`).join(',')}]}`),
      { 'Content-Type': 'application/json; charset=utf-8' }, etag.slice(1, -1));
  });

  r.route('POST', '/api/admin/shape-packs', async (req, res) => {
    const admin = await auth.requireAdmin(req);
    auth.rateLimit('shape-pack-create:' + admin.id, 30, 10 * 60000);
    const body = await readJson(req);
    const name = text(body.name, 80);
    if (!name) throw new HttpError(400, 'Bitte einen Namen für das Paket angeben.');
    const id = crypto.randomBytes(6).toString('hex').slice(0, 10);
    await db.tx(async (c) => {
      await db.inTurn(c, 'shape-packs');
      if (Number((await c.query('SELECT count(*) AS n FROM shape_packs')).rows[0].n) >= MAX_PACKS) throw new HttpError(400, 'Es gibt schon zu viele Formenpakete.');
      await c.query('INSERT INTO shape_packs (id, name, source, created_by) VALUES ($1, $2, $3, $4)', [id, name, text(body.source, 300), admin.id]);
    });
    audit.log(req, 'admin_shape_pack', { actorId: admin.id, details: { action: 'create', pack: id, name } });
    log.info('Formenpaket angelegt', { pack: id });
    json(res, 201, { id });
  });

  r.route('PATCH', '/api/admin/shape-packs/:pid', async (req, res, { params: { pid: id } }) => {
    const admin = await auth.requireAdmin(req);
    const p = await packOr404(id);
    const body = await readJson(req);
    // Was die Anfrage nicht nennt, bleibt, wie es beim Schreiben ist, nicht wie beim Lesen
    const name = body.name !== undefined ? text(body.name, 80) : null;
    if (name === '') throw new HttpError(400, 'Bitte einen Namen für das Paket angeben.');
    const source = body.source !== undefined ? text(body.source, 300) : null;
    const now = await db.one('UPDATE shape_packs SET name = COALESCE($2, name), source = COALESCE($3, source), version = version + 1, updated_at = now() WHERE id = $1 RETURNING name', [p.id, name, source]);
    if (!now) throw new HttpError(404, 'Formenpaket nicht gefunden.');
    audit.log(req, 'admin_shape_pack', { actorId: admin.id, details: { action: 'update', pack: p.id, name: now.name } });
    json(res, 200, { ok: true });
  });

  r.route('DELETE', '/api/admin/shape-packs/:pid', async (req, res, { params: { pid: id } }) => {
    const admin = await auth.requireAdmin(req);
    const p = await packOr404(id);
    await db.query('DELETE FROM shape_packs WHERE id = $1', [p.id]);
    audit.log(req, 'admin_shape_pack', { actorId: admin.id, details: { action: 'delete', pack: p.id, name: p.name } });
    log.info('Formenpaket gelöscht', { pack: p.id });
    json(res, 200, { ok: true });
  });

  // Virenscan einer Visio-Schablone im Original, bevor der Browser sie öffnet. Gespeichert wird sie nicht.
  r.route('POST', '/api/admin/shape-packs/scan', async (req, res) => {
    const admin = await auth.requireAdmin(req);
    auth.rateLimit('shape-pack-scan:' + admin.id, 100, 10 * 60000);
    const leave = await scanTurn(admin.id, res), ctx = { req, userId: admin.id, kind: 'Visio-Schablone' };
    try {
      const file = await readRaw(req, MAX_STENCIL, { steady: true, pace: 64 * 1024 });
      // .vssx ist ein ZIP-Archiv, .vss eine Verbunddatei wie bei alten Office-Dateien
      if (file.length < 22 || ![0x04034b50, 0xe011cfd0].includes(file.readUInt32LE(0))) throw new HttpError(422, uploads.typeRejected('Diese Datei ist keine Visio-Schablone (.vssx, .vss).', ctx));
      const reason = await uploads.checkBuffer(file, ctx);
      if (reason) throw new HttpError(422, reason);
    } finally {
      leave();
    }
    json(res, 200, { ok: true });
  });

  // Vorschau: prüft und bereinigt wie beim Hinzufügen, speichert aber nichts. Zu jeder Datei die Zeichnung, ihr Fingerabdruck und wo es sie schon gibt.
  r.route('POST', '/api/admin/shape-packs/preview', async (req, res) => {
    const admin = await auth.requireAdmin(req);
    auth.rateLimit('shape-pack-preview:' + admin.id, 600, 10 * 60000);
    const list = iconsOf(await readJson(req, MAX_BODY));
    const cleaned = await clean(list, { req, userId: admin.id, kind: 'Formenpaket', admin: true, prefix: () => 'cu-v' });
    await stillAdmin(req);
    const out = [];
    for (const { reason, drawing } of cleaned) {
      if (reason) {
        out.push({ reason });
        continue;
      }
      const { print, same } = await db.one(`WITH x AS (SELECT ${PRINT} AS print)
        SELECT x.print::text AS print, (SELECT COALESCE(json_agg(json_build_object('pack', s.pack_id, 'n', s.n)), '[]') FROM (SELECT i.pack_id, i.n FROM shape_pack_icons i WHERE i.print = x.print ORDER BY i.pack_id, i.n LIMIT 20) s) AS same FROM x`, [JSON.stringify(drawing)]);
      out.push({ drawing, print, same: same.map((s) => ({ pack: s.pack, n: s.n.toString(36) })) });
    }
    json(res, 200, { items: out });
  });

  // Dateien in Portionen hinzufügen. Mit replace (Nummer eines Symbols) tritt eine Zeichnung an dessen Stelle. Was die Prüfung nicht besteht, kommt mit Grund zurück, der Rest wird gespeichert.
  r.route('POST', '/api/admin/shape-packs/:pid/icons', async (req, res, { params: { pid: id } }) => {
    const admin = await auth.requireAdmin(req);
    auth.rateLimit('shape-pack-upload:' + admin.id, 600, 10 * 60000);
    checkId(id);
    const body = await readJson(req, MAX_BODY);
    const list = iconsOf(body);
    await packOr404(id);
    const key = typeof body.once === 'string' && /^[a-f0-9]{16,64}$/.test(body.once) ? `${admin.id}:${id}:${body.once}` : null;
    const result = await once(key, () => addIcons(req, admin, id, list));
    await stillAdmin(req);
    json(res, 200, result);
  });

  async function addIcons(req, admin, id, list) {
    // Virenscan und Bereinigen vor der Transaktion. Die Kennungen in der Zeichnung brauchen nur eine eigene Vorsilbe je Symbol, denn mehrere stehen in einem Dokument.
    const cleaned = await clean(list, { req, userId: admin.id, kind: 'Formenpaket', admin: true, prefix: () => `cu-${id}-${crypto.randomBytes(5).toString('hex')}` });
    await stillAdmin(req);
    let added = [];
    const replaced = [], rejected = [];
    await db.tx(async (c) => {
      // Sperre: Zwei gleichzeitige Portionen vergeben sonst dieselben Nummern
      const p = (await c.query('SELECT * FROM shape_packs WHERE id = $1 FOR UPDATE', [id])).rows[0];
      if (!p) throw new HttpError(404, 'Formenpaket nicht gefunden.');
      const stat = (await c.query('SELECT $2::int - 1 AS last, count(*)::int AS count, coalesce(sum(bytes), 0)::int AS bytes FROM shape_pack_icons WHERE pack_id = $1', [p.id, p.next_n])).rows[0];
      const groups = Array.isArray(p.groups) ? [...p.groups] : [];
      const groupOf = (item) => {
        const group = text(item.group, 60), at = groups.indexOf(group);
        if (at >= 0) return at;
        return groups.length < MAX_GROUPS ? groups.push(group) - 1 : 0;
      };
      // Ersetzen behält die Nummer: Boards zeigen danach die neue Zeichnung
      const fresh = [];
      for (const f of cleaned) {
        if (f.reason || f.item.replace === undefined) {
          fresh.push(f);
          continue;
        }
        const n = numberOf(f.item.replace), old = n === null ? null : (await c.query('SELECT bytes FROM shape_pack_icons WHERE pack_id = $1 AND n = $2 FOR UPDATE', [p.id, n])).rows[0];
        const no = !old ? 'Symbol nicht gefunden.' : stat.bytes - old.bytes + f.size > MAX_PACK_BYTES ? 'Das Paket ist voll.' : null;
        if (no) {
          rejected.push({ name: f.name, reason: no });
          continue;
        }
        await c.query('UPDATE shape_pack_icons SET name = $3, grp = $4, tags = $5, drawing = $6, bytes = $7 WHERE pack_id = $1 AND n = $2', [p.id, n, f.name, groupOf(f.item), text(f.item.tags, 300), JSON.stringify(f.drawing), f.size]);
        stat.bytes += f.size - old.bytes;
        replaced.push({ key: `cu-${p.id}-${n.toString(36)}`, name: f.name });
      }
      const done = await store(fresh, stat, { maxIcons: MAX_ICONS, maxBytes: MAX_PACK_BYTES }, (drawing, name, n, size, item) => {
        const grp = groupOf(item);
        return c.query('INSERT INTO shape_pack_icons (pack_id, n, name, grp, tags, drawing, bytes) VALUES ($1, $2, $3, $4, $5, $6, $7)',
          [p.id, n, name, grp, text(item.tags, 300), JSON.stringify(drawing), size]);
      });
      added = done.added.map((a) => ({ key: `cu-${p.id}-${a.n.toString(36)}`, name: a.name }));
      rejected.push(...done.rejected);
      if (!groups.length) groups.push('');
      await c.query('UPDATE shape_packs SET groups = $2, next_n = next_n + $3, version = version + 1, updated_at = now() WHERE id = $1', [p.id, JSON.stringify(groups), done.added.length]);
    });
    if (added.length || replaced.length) audit.log(req, 'admin_shape_pack', { actorId: admin.id, details: { action: 'upload', pack: id, added: added.length, replaced: replaced.length, rejected: rejected.length } });
    return { added, replaced, rejected };
  }

  // Einzelne Symbole entfernen
  r.route('DELETE', '/api/admin/shape-packs/:pid/icons/:n', async (req, res, { params: { pid: id, n } }) => {
    const admin = await auth.requireAdmin(req);
    const p = await packOr404(id);
    if (numberOf(n) === null) throw new HttpError(404, 'Symbol nicht gefunden.');
    const gone = await db.query('DELETE FROM shape_pack_icons WHERE pack_id = $1 AND n = $2', [p.id, numberOf(n)]);
    if (!gone.rowCount) throw new HttpError(404, 'Symbol nicht gefunden.');
    await db.query('UPDATE shape_packs SET version = version + 1, updated_at = now() WHERE id = $1', [p.id]);
    audit.log(req, 'admin_shape_pack', { actorId: admin.id, details: { action: 'remove', pack: p.id } });
    json(res, 200, { ok: true });
  });
}

module.exports = { register, MAX_BATCH, MAX_ICONS };
