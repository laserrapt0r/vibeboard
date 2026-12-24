'use strict';
// Dateien aus Nextcloud und WebDAV (lib/cloud-files.js): Server verwalten, eigenes Konto verbinden, Ordner ansehen.
// Eingefügt wird über POST /api/boards/:id/cloud-import (lib/routes/files.js).
const crypto = require('crypto');
const auth = require('../auth');
const audit = require('../audit');
const cloud = require('../cloud-files');
const { HttpError, readJson, json } = require('../http');

const wrap = (fn) => async (req, res, ctx) => {
  try {
    return await fn(req, res, ctx);
  } catch (e) {
    if (e.status && !(e instanceof HttpError)) throw new HttpError(e.status, e.message, e.code);
    throw e;
  }
};

function register(r) {
  /* ---------------- Administration ---------------- */

  r.route('GET', '/api/admin/cloud-servers', async (req, res) => {
    await auth.requireAdmin(req);
    json(res, 200, { key: cloud.keyState(), servers: await cloud.servers() });
  });

  r.route('POST', '/api/admin/cloud-servers', wrap(async (req, res) => {
    const admin = await auth.requireAdmin(req);
    const id = await cloud.addServer(admin, await readJson(req));
    audit.log(req, 'cloud_server_added', { actorId: admin.id, details: { server: id } });
    json(res, 201, { id });
  }));

  r.route('DELETE', '/api/admin/cloud-servers/:cloud', wrap(async (req, res, { params }) => {
    const admin = await auth.requireAdmin(req);
    await cloud.removeServer(params.cloud);
    audit.log(req, 'cloud_server_removed', { actorId: admin.id, details: { server: params.cloud } });
    json(res, 200, { ok: true });
  }));

  r.route('POST', '/api/admin/cloud-servers/:cloud/test', wrap(async (req, res, { params }) => {
    const admin = await auth.requireAdmin(req);
    auth.rateLimit('cloud-test:' + admin.id, 30, 10 * 60000);
    json(res, 200, await cloud.test(params.cloud));
  }));

  /* ---------------- Eigenes Konto: nur Personen mit Konto, keine Gäste ---------------- */

  r.route('GET', '/api/cloud', wrap(async (req, res) => {
    const user = await auth.requireUser(req);
    json(res, 200, { servers: await cloud.overview(user.id) });
  }));

  r.route('POST', '/api/cloud/:cloud/connect', wrap(async (req, res, { params }) => {
    const user = await auth.requireUser(req);
    await cloud.assertEnabled();
    auth.rateLimit('cloud-connect:' + user.id, 10, 10 * 60000);
    const { login, password } = await readJson(req);
    cloud.checkId(params.cloud);
    // Fehlversuche je Server und Anmeldename, gleich von wem: vibeboard soll nicht zum Raten fremder Kennwörter taugen. Gezählt wird vor der Prüfung.
    const key = `cloud-fail:${params.cloud}:${crypto.createHash('sha256').update(String(login || '').trim().toLowerCase()).digest('base64url')}`;
    auth.rateLimit(key, 10, 15 * 60000);
    try {
      await cloud.connect(user, params.cloud, { login, password });
    } catch (e) {
      if (e.code === 'cloud_refused') audit.log(req, 'cloud_connect_failed', { userId: user.id, details: { server: params.cloud } });
      else auth.rateRefund(key);
      throw e;
    }
    auth.rateRefund(key);
    audit.log(req, 'cloud_connected', { userId: user.id, details: { server: params.cloud } });
    json(res, 200, { ok: true });
  }));

  r.route('POST', '/api/cloud/:cloud/login', wrap(async (req, res, { params }) => {
    const user = await auth.requireUser(req);
    await cloud.assertEnabled();
    auth.rateLimit('cloud-connect:' + user.id, 10, 10 * 60000);
    json(res, 200, await cloud.startFlow(user, params.cloud));
  }));

  r.route('POST', '/api/cloud/:cloud/login/check', wrap(async (req, res, { params }) => {
    const user = await auth.requireUser(req);
    await cloud.assertEnabled();
    auth.rateLimit('cloud-check:' + user.id, 400, 10 * 60000);
    const connected = await cloud.checkFlow(user, params.cloud);
    if (connected) audit.log(req, 'cloud_connected', { userId: user.id, details: { server: params.cloud } });
    json(res, 200, { connected });
  }));

  // Trennen geht immer, auch wenn die Funktion abgeschaltet ist
  r.route('DELETE', '/api/cloud/:cloud', wrap(async (req, res, { params }) => {
    const user = await auth.requireUser(req);
    auth.rateLimit('cloud-off:' + user.id, 30, 10 * 60000);
    if (!(await cloud.disconnect(user, params.cloud))) throw new HttpError(404, 'Dieses Konto ist nicht verbunden.');
    audit.log(req, 'cloud_disconnected', { userId: user.id, details: { server: params.cloud } });
    json(res, 200, { ok: true });
  }));

  // POST, damit Ordnernamen nicht in Adressen und damit in Zugriffsprotokollen von Proxys stehen
  r.route('POST', '/api/cloud/:cloud/list', wrap(async (req, res, { params }) => {
    const user = await auth.requireUser(req);
    await cloud.assertEnabled();
    auth.rateLimit('cloud-list:' + user.id, 300, 10 * 60000);
    const { path } = await readJson(req);
    json(res, 200, await cloud.list(user, params.cloud, path, res));
  }));
}

module.exports = { register };
