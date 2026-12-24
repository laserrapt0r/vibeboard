'use strict';
// Aufbewahrungspflicht, nur für die Administration (lib/legal-hold.js, lib/legal-export.js)
const auth = require('../auth');
const hold = require('../legal-hold');
const exporter = require('../legal-export');
const { readJson, json } = require('../http');

function register(r) {
  r.route('GET', '/api/admin/holds', async (req, res) => {
    await auth.requireAdmin(req);
    json(res, 200, { holds: await hold.list(), usage: await hold.usage(), graceDays: hold.GRACE_DAYS });
  });

  r.route('POST', '/api/admin/holds', async (req, res) => {
    const admin = await auth.requireAdmin(req);
    json(res, 201, await hold.create(req, admin, await readJson(req, 16 * 1024)));
  });

  r.route('GET', '/api/admin/holds/:hid', async (req, res, { params }) => {
    await auth.requireAdmin(req);
    json(res, 200, await hold.boardsOf(params.hid));
  });

  r.route('POST', '/api/admin/holds/:hid/end', async (req, res, { params }) => {
    const admin = await auth.requireAdmin(req);
    await hold.end(req, admin, params.hid);
    json(res, 200, { ok: true });
  });

  // Erst bestätigen, dann einmal abrufen: Ein Link allein löst nie einen Export aus
  r.route('POST', '/api/admin/holds/:hid/boards/:bid/export', async (req, res, { params }) => {
    const admin = await auth.requireAdmin(req);
    json(res, 200, { url: `/api/admin/hold-export/${await exporter.ticket(admin, params.hid, params.bid, await readJson(req, 16 * 1024))}` });
  });

  r.route('GET', '/api/admin/hold-export/:ticket', async (req, res, { params }) => {
    await exporter.send(req, res, await auth.requireAdmin(req), params.ticket);
  });
}

module.exports = { register };
