'use strict';
// Dateianhänge und eigene Vorlagen
const auth = require('../auth');
const boards = require('../boards');
const files = require('../files');
const templates = require('../templates');
const settings = require('../settings');
const { HttpError, MAX_BODY, sendPrivate, readRaw, readBody, readJson, json } = require('../http');

const wrap = (fn) => async (req, res, ctx) => {
  try {
    return await fn(req, res, ctx);
  } catch (e) {
    if (e.status && !(e instanceof HttpError)) throw new HttpError(e.status, e.message);
    throw e;
  }
};

// archived: bleibt auch auf archivierten Boards erlaubt (ändert das Board nicht)
async function boardRole(req, id, min, opts = {}) {
  const user = await auth.requireUser(req, { guests: !!opts.guests });
  const { board, role } = await boards.access(id, user);
  if (!board) throw new HttpError(404, 'Board nicht gefunden.');
  if (!role || boards.ROLE_RANK[role] < boards.ROLE_RANK[min]) throw new HttpError(403, 'Dafür fehlen dir die Rechte auf diesem Board.');
  boards.guardArchive(req, board, opts.archived);
  return { user, board, role };
}

// Dateien in privaten Elementen und verborgenen Bereichen sieht nicht jede Person, auch nicht über ihre Kennung
async function requireVisibleFile(board, user, role, fid) {
  const b = await boards.load(board.id);
  const list = [...b.elements.values()].filter((e) => e.type === 'file' && e.fileId === fid);
  if (list.length && !list.some((e) => boards.canSeeElement(b, e, user.id, role))) throw new HttpError(404, 'Datei nicht gefunden.');
}

// Dateinamen in Content-Disposition: ASCII-Ersatz plus UTF-8-Variante (RFC 6266)
const disposition = (name) => `attachment; filename="${name.replace(/[^\x20-\x7e]/g, '_').replace(/["\\]/g, '_')}"; filename*=UTF-8''${encodeURIComponent(name)}`;

function register(r) {
  /* ---------------- Dateianhänge ---------------- */

  r.route('POST', '/api/boards/:id/files', wrap(async (req, res, { params }) => {
    const { board, user } = await boardRole(req, params.id, 'editor');
    auth.rateLimit('file-upload:' + user.id, 60, 60 * 60000);
    let name;
    try {
      name = decodeURIComponent(String(req.headers['x-file-name'] || ''));
    } catch {
      throw new HttpError(400, 'Ungültiger Dateiname.');
    }
    // Schon beim Lesen gilt die eingestellte Grenze, sonst läge der Rest unnötig im Speicher
    const { fileMaxMb } = (await settings.get()).collab;
    const buf = await readRaw(req, fileMaxMb * 1024 * 1024).catch((e) => {
      throw e.status === 413 ? new HttpError(413, `Dateien dürfen höchstens ${fileMaxMb} MB groß sein.`) : e;
    });
    await boardRole(req, params.id, 'editor'); // Das Hochladen dauert: Rechte und Archiv können sich geändert haben
    json(res, 201, await files.store(board.id, user, name, buf, req));
  }));

  r.route('GET', '/api/boards/:id/files/:fid', wrap(async (req, res, { params }) => {
    const { board, user, role } = await boardRole(req, params.id, 'viewer', { guests: true });
    boards.assertCopy(board, role);
    await requireVisibleFile(board, user, role, params.fid);
    const f = await files.get(board.id, params.fid);
    if (!f) throw new HttpError(404, 'Datei nicht gefunden.');
    // Immer als Download und nie im Browser ausführen lassen
    sendPrivate(req, res, f.data, { 'Content-Type': f.mime, 'Content-Disposition': disposition(f.name), 'Content-Security-Policy': "sandbox; default-src 'none'" }, `f-${f.id}`);
  }));

  // Inhalt für den Betrachter und „Seiten auf das Board legen“, auch wenn das Herunterladen eingeschränkt ist. Nur, was der Browser selbst
  // anzeigt (PDF und Text). Das ist kein Kopierschutz: Zum Anzeigen erhält er die Datei.
  r.route('GET', '/api/boards/:id/files/:fid/view', wrap(async (req, res, { params }) => {
    const { board, user, role } = await boardRole(req, params.id, 'viewer', { guests: true });
    await requireVisibleFile(board, user, role, params.fid);
    const f = await files.get(board.id, params.fid);
    if (!f) throw new HttpError(404, 'Datei nicht gefunden.');
    if (!/\.(pdf|txt|md|csv|json)$/i.test(f.name)) throw new HttpError(400, 'Für diese Datei gibt es keine Ansicht im Browser.');
    res.writeHead(200, { 'Content-Type': 'application/octet-stream', 'Content-Length': f.data.length, 'Content-Disposition': 'attachment', 'Cache-Control': 'private, no-store', 'Content-Security-Policy': "sandbox; default-src 'none'" });
    res.end(f.data);
  }));

  // Office-Datei als PDF (optionaler Umwandlungsdienst), für den Betrachter und „Seiten auf das Board legen“
  r.route('GET', '/api/boards/:id/files/:fid/pdf', wrap(async (req, res, { params }) => {
    const { board, user, role } = await boardRole(req, params.id, 'viewer', { guests: true });
    await requireVisibleFile(board, user, role, params.fid);
    auth.rateLimit('file-convert:' + user.id, 30, 60 * 60000);
    const f = await files.get(board.id, params.fid);
    if (!f) throw new HttpError(404, 'Datei nicht gefunden.');
    const pdf = await files.toPdf(f);
    res.writeHead(200, { 'Content-Type': 'application/pdf', 'Content-Length': pdf.length, 'Cache-Control': 'private, no-store', 'Content-Security-Policy': "sandbox; default-src 'none'" });
    res.end(pdf);
  }));

  r.route('GET', '/api/boards/:id/files/:fid/info', wrap(async (req, res, { params }) => {
    const { board, user, role } = await boardRole(req, params.id, 'viewer', { guests: true });
    await requireVisibleFile(board, user, role, params.fid);
    const f = await files.info(board.id, params.fid);
    if (!f) throw new HttpError(404, 'Datei nicht gefunden.');
    json(res, 200, { id: f.id, name: f.name, mime: f.mime, size: f.size, hasPreview: f.has_preview });
  }));

  r.route('GET', '/api/boards/:id/files/:fid/preview', wrap(async (req, res, { params }) => {
    const { board, user, role } = await boardRole(req, params.id, 'viewer', { guests: true });
    await requireVisibleFile(board, user, role, params.fid);
    const png = await files.preview(board.id, params.fid);
    if (!png) throw new HttpError(404, 'Keine Vorschau vorhanden.');
    sendPrivate(req, res, png, { 'Content-Type': 'image/png' });
  }));

  r.route('PUT', '/api/boards/:id/files/:fid/preview', wrap(async (req, res, { params }) => {
    const { board, user, role } = await boardRole(req, params.id, 'editor');
    // Vorschauen fremder privater Dateien bzw. in verborgenen Bereichen nicht überschreiben
    await requireVisibleFile(board, user, role, params.fid);
    await files.setPreview(board.id, params.fid, await readBody(req, 3 * 1024 * 1024), req, user.id);
    json(res, 200, { ok: true });
  }));

  /* ---------------- Eigene Vorlagen ---------------- */

  r.route('GET', '/api/templates', wrap(async (req, res) => {
    const u = await auth.requireUser(req);
    json(res, 200, { templates: await templates.list(u), recent: await templates.recent(u) });
  }));

  // Merkt die zuletzt verwendeten Vorlagen je Konto, damit sie auf allen Geräten zuerst erscheinen
  r.route('POST', '/api/templates/used', wrap(async (req, res) => {
    const u = await auth.requireUser(req);
    await templates.markUsed(u, (await readJson(req)).id);
    json(res, 200, { ok: true });
  }));

  r.route('GET', '/api/templates/:tid', wrap(async (req, res, { params }) => {
    const u = await auth.requireUser(req);
    json(res, 200, await templates.get(u, params.tid));
  }));

  r.route('POST', '/api/templates', wrap(async (req, res) => {
    const u = await auth.requireUser(req);
    auth.rateLimit('template:' + u.id, 30, 60 * 60000);
    const body = await readJson(req, MAX_BODY);
    // Der Browser nennt das Board, aus dem die Vorlage stammt. Woher Elemente ohne diese Angabe kommen, lässt sich nicht feststellen.
    // Eine Vorlage ist wie ein Export eine Kopie: Das geht auch aus einem archivierten Board.
    if (body.boardId !== undefined) {
      const { board, role } = await boardRole(req, body.boardId, 'viewer', { archived: true });
      boards.assertCopy(board, role);
    }
    json(res, 201, { id: await templates.create(u, body) });
  }));

  r.route('DELETE', '/api/templates/:tid', wrap(async (req, res, { params }) => {
    const u = await auth.requireUser(req);
    await templates.remove(u, params.tid);
    json(res, 200, { ok: true });
  }));
}

module.exports = { register };
