'use strict';
// Arbeitsbereiche, siehe lib/workspaces.js. Rechte prüft das Modul vor jeder Eingabe: Fremde und Unbekanntes antworten gleich.
const auth = require('../auth');
const audit = require('../audit');
const workspaces = require('../workspaces');
const { HttpError, readJson, json } = require('../http');

const LIMIT = 64 * 1024;

function register(r) {
  const route = (method, path, fn) => r.route(method, path, async (req, res, { params }) => {
    const u = await auth.requireUser(req);
    const body = ['POST', 'PUT', 'PATCH'].includes(method) ? await readJson(req, LIMIT) : null;
    try {
      const out = await fn(u, params, body && typeof body === 'object' ? body : {}, (event, details) => audit.log(req, event, { userId: details.uid || u.id, actorId: u.id, details: { ...details, uid: undefined } }));
      json(res, method === 'POST' ? 201 : 200, out || { ok: true });
    } catch (e) {
      if (e.status && !(e instanceof HttpError)) throw new HttpError(e.status, e.message, e.code); // aus teams.js
      throw e;
    }
  });

  route('GET', '/api/workspaces', async (u) => ({ workspaces: await workspaces.listMine(u) }));
  route('POST', '/api/workspaces', async (u, p, body) => ({ id: await workspaces.create(u, body) }));
  route('GET', '/api/workspaces/:wid', (u, p) => workspaces.details(p.wid, u));
  route('PATCH', '/api/workspaces/:wid', (u, p, body) => workspaces.update(p.wid, u, body));
  route('DELETE', '/api/workspaces/:wid', async (u, p, body, note) => {
    note('workspace_removed', { workspace: p.wid, boards: await workspaces.remove(p.wid, u) });
  });

  route('POST', '/api/workspaces/:wid/sections', async (u, p, body) => ({ id: await workspaces.addSection(p.wid, u, body) }));
  route('PATCH', '/api/workspaces/:wid/sections/:sec', (u, p, body) => workspaces.renameSection(p.wid, u, p.sec, body));
  route('DELETE', '/api/workspaces/:wid/sections/:sec', (u, p) => workspaces.removeSection(p.wid, u, p.sec));
  route('PUT', '/api/workspaces/:wid/order', (u, p, body) => workspaces.order(p.wid, u, body));

  route('GET', '/api/workspaces/:wid/boards/:bid/preview', (u, p) => workspaces.preview(p.wid, u, p.bid));
  route('POST', '/api/workspaces/:wid/boards', async (u, p, body, note) => {
    const { from } = await workspaces.addBoard(p.wid, u, body);
    note('workspace_board_added', { workspace: p.wid, board: String(body.boardId), from });
  });
  route('DELETE', '/api/workspaces/:wid/boards/:bid', async (u, p, body, note) => {
    await workspaces.removeBoard(p.wid, u, p.bid);
    note('workspace_board_removed', { workspace: p.wid, board: p.bid });
  });

  const member = (note, p, m) => note('workspace_member_changed', { uid: m.uid, workspace: p.wid, team: m.team || undefined, from: m.from || null, to: m.role });
  route('GET', '/api/workspaces/:wid/candidates', (u, p) => workspaces.candidates(p.wid, u));
  route('POST', '/api/workspaces/:wid/members', async (u, p, body, note) => {
    const m = await workspaces.addMember(p.wid, u, body);
    member(note, p, m);
    return { id: m.id };
  });
  route('PATCH', '/api/workspaces/:wid/members/:wm', async (u, p, body, note) => {
    const m = await workspaces.setRole(p.wid, u, p.wm, body);
    if (m) member(note, p, m);
  });
  route('DELETE', '/api/workspaces/:wid/members/:wm', async (u, p, body, note) => member(note, p, await workspaces.removeMember(p.wid, u, p.wm)));
}

module.exports = { register };
