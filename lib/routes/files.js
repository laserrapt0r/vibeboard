'use strict';
// Dateianhänge und eigene Vorlagen
const auth = require('../auth');
const boards = require('../boards');
const files = require('../files');
const audit = require('../audit');
const templates = require('../templates');
const templatePackage = require('../template-package');
const uploads = require('../uploads');
const urlImport = require('../url-import');
const imageSearch = require('../image-search');
const cloudFiles = require('../cloud-files');
const { MAX_URL } = require('../link-preview');
const { sendStored } = require('../send-stored');
const { turns } = require('../gate');
const settings = require('../settings');
const { HttpError, WEIGHT, guarded, recheck, sendPrivate, occupy, readRaw, readBody, readJson, json, requestHost } = require('../http');

const wrap = (fn) => async (req, res, ctx) => {
  try {
    return await fn(req, res, ctx);
  } catch (e) {
    if (e.status && !(e instanceof HttpError)) throw new HttpError(e.status, e.message, e.code);
    throw e;
  }
};

// archived: bleibt auch auf archivierten Boards erlaubt (ändert das Board nicht)
async function boardRole(req, id, min, opts = {}) {
  return guarded(req, boards.guardKey(id, min, opts), () => findRole(req, id, min, opts), boards.rightsMark);
}

async function findRole(req, id, min, opts) {
  const user = await auth.requireUser(req, { guests: !!opts.guests });
  const { board, role } = await boards.access(id, user);
  if (!board) throw new HttpError(404, 'Board nicht gefunden.');
  if (!role || boards.ROLE_RANK[role] < boards.ROLE_RANK[min]) throw new HttpError(403, 'Dafür fehlen dir die Rechte auf diesem Board.');
  boards.guardArchive(req, board, opts.archived);
  await require('../board-cleanup').touch(board);
  return boards.assertFurther({ user, board, role }, opts);
}

// Dateien in privaten Elementen und verborgenen Bereichen sieht nicht jede Person, auch nicht über ihre Kennung
async function requireVisibleFile(board, user, role, fid) {
  const file = (await files.existing(board.id, [fid])).get(fid);
  const b = await boards.load(board.id);
  if (!b || !file || !boards.mayOpenFile(b, file, user.id, role)) throw new HttpError(404, 'Datei nicht gefunden.');
}

// Beim Ausliefern in Stücken: Rechte und Sichtbarkeit noch einmal (lib/send-stored.js)
const stillVisible = (req, { board, user, role }, fid) => async () => {
  await recheck(req);
  await requireVisibleFile(board, user, role, fid);
};

// Gespeicherte Datei stückweise zum Ansehen
async function sendFile(req, res, { user, board, role }, f, headers) {
  const sent = await sendStored(req, res, {
    user, boardId: board.id, size: f.size, version: `f-${f.id}`, again: stillVisible(req, { board, user, role }, f.id), prepare: f.packed && (() => files.unpack(board.id, f.id)), read: (from, length) => files.piece(board.id, f.id, from, length),
    headers: { ...headers, 'Content-Security-Policy': "sandbox; default-src 'none'" },
  });
  if (sent === null) throw new HttpError(404, 'Datei nicht gefunden.');
}

// Eine Aufnahme liegt bis zum Speichern im Arbeitsspeicher, anders lässt sie sich nicht prüfen. Darum nur wenige zugleich, je Person eine.
// Wie lange ein Platz belegt sein kann, begrenzt das Mindesttempo beim Lesen (steady in lib/http.js).
// Wer keinen Platz bekommt, wartet kurz; ein eigenes, höheres Mindesttempo sorgt dafür, dass wenige langsame Uploads nicht alle Plätze lange halten.
const mediaTurn = turns({ running: 4, mine: 1, waiting: 2, queued: 20, waitMs: 45000, message: 'Gerade werden viele Aufnahmen hochgeladen. Bitte versuche es gleich noch einmal.' });
const MEDIA_PACE = 64 * 1024;
const mediaGate = async (userId, res, work) => {
  const leave = await mediaTurn(userId, res);
  try {
    return await work();
  } finally {
    leave();
  }
};

// Umwandeln in PDF: Datei und Ergebnis liegen dabei im Arbeitsspeicher, bis alles hinaus ist
const convertTurn = turns({ running: 3, mine: 1, together: 1, waiting: 2, waitingTogether: 5, queued: 30, waitMs: 60000, message: 'Gerade werden viele Dateien umgewandelt. Bitte versuche es gleich noch einmal.' });
const PDF_SEND_MS = 5 * 60000; // länger behält auch ein langsamer Abruf seinen Platz nicht

// Eine Vorlage hat höchstens 10 MB (templates.MAX_BYTES), der Browser schickt sie samt Feldern, die hier wegfallen
const MAX_TEMPLATE_BODY = 16 * 1024 * 1024;
const TEMPLATE_WEIGHT = Math.min(64 * 1024 * 1024, WEIGHT.large); // 10 MB aus Zeichnungen wiegen knapp 60 MB (weigh in lib/http.js)

// Auch andere Dateien liegen beim Hochladen im Arbeitsspeicher. Der Browser schickt sie nacheinander; mehrere Fenster zugleich bleiben möglich.
// Bewusst nur je Person und nicht für alle: Sonst könnten wenige mit langsamen Uploads das Hochladen für alle sperren.
const fileTurn = turns({ running: Infinity, mine: 3, waiting: 3, waitMs: 20000, message: 'Du lädst gerade schon mehrere Dateien hoch. Bitte warte, bis sie fertig sind.' });

// Dateinamen in Content-Disposition: ASCII-Ersatz plus UTF-8-Variante (RFC 6266)
const disposition = (name) => `attachment; filename="${name.replace(/[^\x20-\x7e]/g, '_').replace(/["\\]/g, '_')}"; filename*=UTF-8''${encodeURIComponent(name)}`;

function register(r) {
  /* ---------------- Dateianhänge ---------------- */

  r.route('POST', '/api/boards/:id/files', wrap(async (req, res, { params }) => {
    const { board, user } = await boardRole(req, params.id, 'editor');
    auth.rateLimit('file-try:' + user.id, 60, 60000);
    let name;
    try {
      name = decodeURIComponent(String(req.headers['x-file-name'] || ''));
    } catch {
      throw new HttpError(400, 'Ungültiger Dateiname.');
    }
    name = files.cleanName(name);
    const { collab } = await settings.get();
    files.assertAllowed(name, collab);
    const media = files.mediaOf(name), unnamed = await files.nameless(board.id);
    const receive = async () => {
      auth.rateLimit('file-upload:' + user.id, 60, 60 * 60000); // erst mit einem Platz: Wer warten muss und es noch einmal versucht, verbraucht nichts
      // Schon beim Lesen gilt die eingestellte Grenze, sonst läge der Rest unnötig im Speicher
      const buf = await readRaw(req, files.maxMb(name, collab) * 1024 * 1024, { steady: true, patient: !media, copies: 2, ...(media ? { pace: MEDIA_PACE } : {}) }).catch((e) => {
        throw e.status === 413 ? new HttpError(413, files.tooBig(name, collab)) : e;
      });
      await recheck(req); // Das Hochladen dauert: Rechte und Archiv können sich geändert haben
      return files.store(board.id, user, name, buf, req, unnamed);
    };
    if (media) return json(res, 201, await mediaGate(user.id, res, receive));
    const leave = await fileTurn(user.id, res);
    try {
      return json(res, 201, await receive());
    } finally {
      leave();
    }
  }));

  // Anhangsliste: nur, was die Person auch auf dem Board sehen darf
  r.route('GET', '/api/boards/:id/files', wrap(async (req, res, { params }) => {
    const { board, user, role } = await boardRole(req, params.id, 'viewer', { guests: true });
    auth.rateLimit('file-list:' + user.id, 60, 60000);
    const b = await boards.load(board.id);
    if (!b) throw new HttpError(404, 'Board nicht gefunden.');
    json(res, 200, { files: await files.list(b, String(user.id), role) });
  }));

  r.route('DELETE', '/api/boards/:id/files/:fid', wrap(async (req, res, { params, url }) => {
    const { board, user, role } = await boardRole(req, params.id, 'editor');
    auth.rateLimit('file-delete:' + user.id, 60, 10 * 60000);
    const b = await boards.load(board.id);
    if (!b) throw new HttpError(404, 'Board nicht gefunden.');
    const sender = { uid: String(user.id), role, user: { name: user.display_name || user.username, color: user.color, clientId: null } };
    await files.remove(b, params.fid, sender, { elements: url.searchParams.get('elements') === '1', force: url.searchParams.get('force') === '1' });
    json(res, 200, { ok: true });
  }));

  // Bild oder Datei von einer Webadresse. Dateien legt der Server ab, Bilder erhält der Browser und fügt sie wie jedes andere Bild ein.
  r.route('POST', '/api/boards/:id/url-import', wrap(async (req, res, { params }) => {
    const { board, user } = await boardRole(req, params.id, 'editor');
    const allowed = async () => {
      const { collab } = await settings.get();
      if (!collab.urlImports) throw new HttpError(403, 'Das Einfügen über eine Webadresse ist in dieser Installation abgeschaltet.');
      return collab;
    };
    const collab = await allowed();
    auth.rateLimit('url-import:' + user.id, 30, 10 * 60000);
    const { url } = await readJson(req);
    if (typeof url !== 'string' || !url.trim() || url.length > MAX_URL) throw new HttpError(400, 'Bitte gib eine gültige Adresse an.');
    const unnamed = await files.nameless(board.id);
    const got = await urlImport.fetchFrom(url, { userId: user.id, maxFile: collab.files ? collab.fileMaxMb * 1024 * 1024 : 0 });
    // Der Abruf dauert: Rechte, Archiv und Einstellung können sich geändert haben
    await recheck(req);
    await allowed();
    if (got.kind === 'file') return json(res, 201, { kind: 'file', ...await files.store(board.id, user, got.name, got.body, req, unnamed) });
    const reason = await uploads.checkBuffer(got.body, { req, userId: user.id, kind: 'Bild von einer Webadresse' });
    if (reason) throw new HttpError(422, reason);
    return json(res, 200, { kind: 'image', type: got.type, name: got.name, data: got.body.toString('base64') });
  }));

  // Datei aus der eigenen Nextcloud oder einem WebDAV-Server (lib/cloud-files.js). Abgelegt wird sie wie ein Upload, Bilder wie bei der Webadresse.
  r.route('POST', '/api/boards/:id/cloud-import', wrap(async (req, res, { params }) => {
    const { board, user } = await boardRole(req, params.id, 'editor');
    await cloudFiles.assertEnabled();
    auth.rateLimit('cloud-import:' + user.id, 60, 10 * 60000);
    const { server, path } = await readJson(req);
    const name = files.cleanName(cloudFiles.cleanPath(path, { file: true }).at(-1));
    const { collab } = await settings.get();
    const image = /\.(png|jpe?g|gif|webp|bmp|tiff?|avif|hei[cf])$/i.test(name), media = !image && files.mediaOf(name);
    if (!image) {
      // Vor dem Abruf: Was am Ende ohnehin abgelehnt würde, braucht niemand zu laden
      files.assertAllowed(name, collab);
      files.assertType(name);
    }
    const max = image ? urlImport.MAX_IMAGE : files.maxMb(name, collab) * 1024 * 1024;
    const unnamed = await files.nameless(board.id);
    const keep = async (got) => {
      // Der Abruf dauert: Rechte, Archiv und Einstellung können sich geändert haben
      await recheck(req);
      await cloudFiles.assertEnabled();
      if (!image) return json(res, 201, { kind: 'file', ...await files.store(board.id, user, name, got.body, req, unnamed) });
      const type = urlImport.pictureType(got.body);
      if (!type) throw new HttpError(415, 'Der Inhalt der Datei passt nicht zu ihrer Endung.');
      const reason = await uploads.checkBuffer(got.body, { req, userId: user.id, kind: 'Bild aus Nextcloud oder WebDAV' });
      if (reason) throw new HttpError(422, reason);
      return json(res, 200, { kind: 'image', type, name, data: got.body.toString('base64') });
    };
    const receive = () => cloudFiles.read(user, String(server), path, max, keep, res).catch((e) => {
      throw e.code === 'cloud_big' ? new HttpError(413, image ? 'Bilder dürfen höchstens 10 MB groß sein.' : files.tooBig(name, collab)) : e;
    });
    return media ? mediaGate(user.id, res, receive) : receive();
  }));

  // Bildsuche (lib/image-search.js): suchen, Vorschaubild, Bild holen. Abgelegt wird es wie bei der Webadresse vom Browser als gewöhnliches Bild.
  const searcher = async (req, id) => {
    const { user } = await boardRole(req, id, 'editor');
    return user;
  };
  r.route('POST', '/api/boards/:id/image-search', wrap(async (req, res, { params }) => {
    const user = await searcher(req, params.id);
    auth.rateLimit('image-search:' + user.id, 30, 10 * 60000);
    const { q, lang } = await readJson(req);
    json(res, 200, { source: 'Pixabay', hits: await imageSearch.search(typeof q === 'string' ? q : '', lang, user.id) });
  }));
  r.route('GET', '/api/boards/:id/image-search/:pic', wrap(async (req, res, { params }) => {
    const user = await searcher(req, params.id);
    auth.rateLimit('image-thumb:' + user.id, 900, 10 * 60000);
    const t = await imageSearch.thumb(params.pic, user.id);
    sendPrivate(req, res, t.body, { 'Content-Type': `image/${t.type}`, 'Content-Security-Policy': "sandbox; default-src 'none'" });
  }));
  r.route('POST', '/api/boards/:id/image-search/:pic', wrap(async (req, res, { params }) => {
    const user = await searcher(req, params.id);
    auth.rateLimit('image-import:' + user.id, 30, 10 * 60000);
    const got = await imageSearch.picture(params.pic, user.id);
    // Der Abruf dauert: Rechte und Archiv können sich geändert haben
    await recheck(req);
    const reason = await uploads.checkBuffer(got.body, { req, userId: user.id, kind: 'Bild aus der Bildsuche' });
    if (reason) throw new HttpError(422, reason);
    json(res, 200, { type: got.type, name: got.name, tags: got.tags, data: got.body.toString('base64') });
  }));

  r.route('GET', '/api/boards/:id/files/:fid', wrap(async (req, res, { params }) => {
    const { board, user, role } = await boardRole(req, params.id, 'viewer', { guests: true, copy: true });
    await requireVisibleFile(board, user, role, params.fid);
    const f = await files.info(board.id, params.fid);
    if (!f) throw new HttpError(404, 'Datei nicht gefunden.');
    // Immer als Download und nie im Browser ausführen lassen
    const sent = await sendStored(req, res, {
      user, boardId: board.id, size: f.size, version: `f-${f.id}`, again: stillVisible(req, { board, user, role }, f.id), prepare: f.packed && (() => files.unpack(board.id, f.id)), read: (from, length) => files.piece(board.id, f.id, from, length),
      headers: { 'Content-Type': f.mime, 'Content-Disposition': disposition(f.name), 'Content-Security-Policy': "sandbox; default-src 'none'" },
    });
    if (sent === null) throw new HttpError(404, 'Datei nicht gefunden.');
  }));

  // Ton und Video zum Abspielen, in Teilbereichen. Wie /view auch bei eingeschränktem Herunterladen: Zum Abspielen erhält der Browser die Datei.
  // Rechte und Sichtbarkeit gelten für jeden Teilbereich neu. Der Dateityp kommt aus der festen Liste in lib/files.js, nie aus dem Hochladen.
  r.route('GET', '/api/boards/:id/files/:fid/media', wrap(async (req, res, { params }) => {
    const { board, user, role } = await boardRole(req, params.id, 'viewer', { guests: true });
    auth.rateLimit('file-media:' + user.id, 1200, 10 * 60000);
    await requireVisibleFile(board, user, role, params.fid);
    const f = await files.info(board.id, params.fid);
    if (!f) throw new HttpError(404, 'Datei nicht gefunden.');
    if (!files.MEDIA_MIMES.has(f.mime)) throw new HttpError(400, 'Diese Datei lässt sich nicht abspielen.');
    const sent = await sendStored(req, res, {
      user, boardId: board.id, size: f.size, version: `f-${f.id}`, again: stillVisible(req, { board, user, role }, f.id), ranges: true, read: (from, length) => files.piece(board.id, f.id, from, length),
      headers: { 'Content-Type': f.mime, 'Content-Disposition': 'attachment', 'Content-Security-Policy': "sandbox; default-src 'none'" },
    });
    if (sent === null) throw new HttpError(404, 'Datei nicht gefunden.');
  }));

  // Inhalt für den Betrachter und „Seiten auf das Board legen“, auch wenn das Herunterladen eingeschränkt ist. Nur, was der Browser selbst
  // anzeigt (PDF, Text und Bilder). Das ist kein Kopierschutz: Zum Anzeigen erhält er die Datei.
  r.route('GET', '/api/boards/:id/files/:fid/view', wrap(async (req, res, { params }) => {
    const { board, user, role } = await boardRole(req, params.id, 'viewer', { guests: true });
    await requireVisibleFile(board, user, role, params.fid);
    auth.rateLimit('file-view:' + user.id, 600, 10 * 60000);
    const f = await files.info(board.id, params.fid);
    if (!f) throw new HttpError(404, 'Datei nicht gefunden.');
    if (files.IMAGE_MIMES.has(f.mime)) return sendFile(req, res, { user, board, role }, f, { 'Content-Type': f.mime, 'Content-Disposition': 'attachment' });
    if (!/\.(pdf|txt|md|csv|json)$/i.test(f.name)) throw new HttpError(400, 'Für diese Datei gibt es keine Ansicht im Browser.');
    await sendFile(req, res, { user, board, role }, f, { 'Content-Type': 'application/octet-stream', 'Content-Disposition': 'attachment' });
  }));

  // Office-Datei als PDF (optionaler Umwandlungsdienst), für den Betrachter und „Seiten auf das Board legen“
  r.route('GET', '/api/boards/:id/files/:fid/pdf', wrap(async (req, res, { params }) => {
    const { board, user, role } = await boardRole(req, params.id, 'viewer', { guests: true });
    await requireVisibleFile(board, user, role, params.fid);
    const f = await files.info(board.id, params.fid);
    if (!f) throw new HttpError(404, 'Datei nicht gefunden.');
    if (/\.pdf$/i.test(f.name)) return sendFile(req, res, { user, board, role }, f, { 'Content-Type': 'application/pdf' });
    files.assertConvertible(f);
    const leave = await convertTurn(user.id, res, user.role === 'guest' ? `guests:${board.id}` : null);
    let timer = null;
    try {
      auth.rateLimit('file-convert:' + user.id, 30, 60 * 60000); // erst mit einem Platz: Wer warten muss und es noch einmal versucht, verbraucht nichts
      const again = stillVisible(req, { board, user, role }, f.id);
      await again(); // Warten dauert
      const whole = await files.get(board.id, f.id);
      if (!whole) throw new HttpError(404, 'Datei nicht gefunden.');
      const pdf = await files.toPdf(whole);
      await again(); // Umwandeln auch
      occupy(res, pdf.length); // es liegt am Stück im Arbeitsspeicher, bis alles hinaus ist
      timer = setTimeout(() => res.destroy(), PDF_SEND_MS);
      return await sendStored(req, res, { user, boardId: board.id, size: pdf.length, version: `p-${f.id}`, again, read: async (from, length) => pdf.subarray(from, from + length),
        headers: { 'Content-Type': 'application/pdf', 'Content-Security-Policy': "sandbox; default-src 'none'" } });
    } finally {
      clearTimeout(timer);
      leave();
    }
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
    const png = await files.previewInfo(board.id, params.fid);
    const sent = png && await sendStored(req, res, { user, boardId: board.id, picture: true, size: png.size, version: `v-${png.version}`, again: stillVisible(req, { board, user, role }, params.fid),
      read: (from, length) => files.previewPiece(board.id, params.fid, png.version, from, length), headers: { 'Content-Type': 'image/png' } });
    if (!sent) throw new HttpError(404, 'Keine Vorschau vorhanden.');
  }));

  r.route('PUT', '/api/boards/:id/files/:fid/preview', wrap(async (req, res, { params }) => {
    // Vorschauen fremder privater Dateien bzw. in verborgenen Bereichen nicht überschreiben
    const { board, user } = await boardRole(req, params.id, 'editor', { also: (x) => requireVisibleFile(x.board, x.user, x.role, params.fid) });
    auth.rateLimit('file-preview:' + user.id, 300, 60 * 60000);
    const leave = await fileTurn(user.id, res);
    try {
      await files.setPreview(board.id, params.fid, await readBody(req, 3 * 1024 * 1024, { steady: true, patient: true }), req, user.id);
    } finally {
      leave();
    }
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

  // Vorlagenpakete. „package“ steht vor :tid und ist keine Kennung einer Vorlage.
  r.route('POST', '/api/templates/package/export', wrap(async (req, res) => {
    const u = await auth.requireUser(req);
    auth.rateLimit('template-package-try:' + u.id, 60, 60000);
    const { file, skipped } = await templatePackage.pack(u, await readJson(req, 16384), requestHost(req)?.name);
    audit.log(req, 'template_package_exported', { userId: u.id, details: { bytes: Buffer.byteLength(file) } });
    // Der Browser speichert die Datei; fehlen Elemente, sagt er es dazu
    occupy(res, file.length);
    res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8', 'Content-Disposition': 'attachment; filename="vorlagen.vibetemplates.json"', 'Cache-Control': 'no-store', 'X-Skipped': String(skipped), 'Content-Security-Policy': "sandbox; default-src 'none'" });
    res.end(file);
  }));

  r.route('POST', '/api/templates/package/import', wrap(async (req, res) => {
    const u = await auth.requireUser(req);
    auth.rateLimit('template-package-try:' + u.id, 60, 60000);
    const done = await templatePackage.unpack(u, (max) => readRaw(req, max, { steady: true, pace: MEDIA_PACE, copies: 2 }), req);
    audit.log(req, 'template_package_imported', { userId: u.id, details: done });
    json(res, 201, done);
  }));

  r.route('GET', '/api/templates/:tid', wrap(async (req, res, { params }) => {
    const u = await auth.requireUser(req);
    auth.rateLimit('template-read:' + u.id, 240, 10 * 60000);
    sendPrivate(req, res, Buffer.from(await templates.getText(u, params.tid)), { 'Content-Type': 'application/json; charset=utf-8' });
  }));

  r.route('POST', '/api/templates', wrap(async (req, res) => {
    const u = await auth.requireUser(req);
    auth.rateLimit('template:' + u.id, 30, 60 * 60000);
    const body = await readJson(req, MAX_TEMPLATE_BODY, { weight: TEMPLATE_WEIGHT });
    // Der Browser nennt das Board, aus dem die Vorlage stammt. Woher Elemente ohne diese Angabe kommen, lässt sich nicht feststellen.
    // Eine Vorlage ist wie ein Export eine Kopie: Das geht auch aus einem archivierten Board.
    if (body.boardId !== undefined) await boardRole(req, body.boardId, 'viewer', { archived: true, copy: true });
    json(res, 201, await templates.create(u, body));
  }));

  r.route('PATCH', '/api/templates/:tid', wrap(async (req, res, { params }) => {
    const u = await auth.requireUser(req);
    auth.rateLimit('template-edit:' + u.id, 120, 60 * 60000);
    await templates.update(u, params.tid, await readJson(req, 64 * 1024));
    json(res, 200, { ok: true });
  }));

  r.route('DELETE', '/api/templates/:tid', wrap(async (req, res, { params }) => {
    const u = await auth.requireUser(req);
    await templates.remove(u, params.tid);
    json(res, 200, { ok: true });
  }));
}

module.exports = { register };
