'use strict';
// Ankündigungen der Administration: anzeigen, ausblenden, verwalten
const auth = require('../auth');
const announcements = require('../announcements');
const { readJson, json } = require('../http');

function register(r) {
  r.route('GET', '/api/announcements', async (req, res) => {
    const u = await auth.requireUser(req, { guests: true });
    auth.rateLimit('announcements:' + u.id, 120, 60000);
    json(res, 200, { items: await announcements.activeFor(u) });
  });

  r.route('POST', '/api/announcements/:aid/dismiss', async (req, res, { params }) => {
    const u = await auth.requireUser(req, { guests: true });
    auth.rateLimit('announcements:' + u.id, 120, 60000);
    await announcements.dismiss(u, params.aid, (await readJson(req, 1024)).mark);
    json(res, 200, { ok: true });
  });

  r.route('GET', '/api/admin/announcements', async (req, res) => {
    await auth.requireAdmin(req);
    json(res, 200, await announcements.overview());
  });

  r.route('POST', '/api/admin/announcements', async (req, res) => {
    const admin = await auth.requireAdmin(req);
    json(res, 201, { id: await announcements.create(req, admin, await readJson(req, 64 * 1024)) });
  });

  r.route('PUT', '/api/admin/announcements/:aid', async (req, res, { params }) => {
    const admin = await auth.requireAdmin(req);
    await announcements.update(req, admin, params.aid, await readJson(req, 64 * 1024));
    json(res, 200, { ok: true });
  });

  r.route('POST', '/api/admin/announcements/:aid/end', async (req, res, { params }) => {
    const admin = await auth.requireAdmin(req);
    await announcements.end(req, admin, params.aid);
    json(res, 200, { ok: true });
  });

  r.route('DELETE', '/api/admin/announcements/:aid', async (req, res, { params }) => {
    const admin = await auth.requireAdmin(req);
    await announcements.remove(req, admin, params.aid);
    json(res, 200, { ok: true });
  });
}

module.exports = { register };
