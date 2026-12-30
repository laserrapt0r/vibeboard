'use strict';
const log = require('../log').child('collab');
// Zusammenarbeit im Team: Benachrichtigungen, Gastlinks, Teams und Ordner, Aufzeichnungen
const auth = require('../auth');
const boards = require('../boards');
const notify = require('../notify');
const guests = require('../guests');
const linkPasswords = require('../link-passwords');
const teams = require('../teams');
const teamJoin = require('../team-join');
const embeds = require('../embeds');
const displays = require('../displays');
const templateLinks = require('../template-links');
const folderCopy = require('../folder-copy');
const copyJobs = require('../copy-jobs');
const areaTemplates = require('../area-templates');
const conference = require('../conference');
const recordings = require('../recordings');
const activity = require('../activity');
const audit = require('../audit');
const webhooks = require('../webhooks');
const reviews = require('../reviews');
const chat = require('../chat');
const follows = require('../comment-follows');
const boardFollows = require('../board-follows');
const commentMarks = require('../comment-marks');
const profiles = require('../profiles');
const followNext = require('../follow-next');
const commentImages = require('../comment-images');
const { sendStored } = require('../send-stored');
const { turns } = require('../gate');
const trackers = require('../trackers');
const linkPreview = require('../link-preview');
const { baseUrl } = require('./auth');
const { HttpError, guarded, recheck, sendPrivate, occupy, readJson, readRaw, json, limitIp, requestOrigin } = require('../http');

// Fachliche Fehler der Module (mit status) als HTTP-Fehler weitergeben
const wrap = (fn) => async (req, res, ctx) => {
  try {
    return await fn(req, res, ctx);
  } catch (e) {
    if (e.status && !(e instanceof HttpError)) throw new HttpError(e.status, e.message, e.code);
    throw e;
  }
};

// archived: Diese Änderung bleibt auch auf archivierten Boards erlaubt
async function boardRole(req, id, min, opts = {}) {
  return guarded(req, boards.guardKey(id, min, opts), () => findRole(req, id, min, opts), boards.rightsMark);
}

async function findRole(req, id, min, opts) {
  const user = await auth.requireUser(req, { guests: !!opts.guests });
  const { board, role } = await boards.access(id, user);
  if (!board) throw new HttpError(404, 'Board nicht gefunden.');
  if (!role || boards.ROLE_RANK[role] < boards.ROLE_RANK[min]) throw new HttpError(403, min === 'owner' ? 'Nur der Besitzer kann das ändern.' : 'Dafür fehlen dir die Rechte auf diesem Board.');
  boards.guardArchive(req, board, opts.archived);
  require('../link-policy').touch(board, user, role);
  await require('../board-cleanup').touch(board);
  return boards.assertFurther({ user, board, role }, opts);
}

// Inhalt eines Boards für Menschen ohne Konto (Einbettung, Display): schon gepackt, 304 ohne Inhalt. key: Kopf mit der Kennung
const takesGzip = (req) => /\bgzip\b/.test(req.headers['accept-encoding'] || '');
function sendContent(res, e, packed, key) {
  const head = { ETag: e.etag, 'Cache-Control': 'no-store', Vary: `Accept-Encoding, ${key}` };
  if (!e.body) {
    res.writeHead(304, head);
    return res.end();
  }
  occupy(res, e.body.length, packed ? e.body : null); // gepackt bekommen alle dieselben Bytes
  res.writeHead(200, { ...head, 'Content-Type': 'application/json; charset=utf-8', 'Content-Length': e.body.length, ...(packed ? { 'Content-Encoding': 'gzip' } : {}) });
  return res.end(e.body);
}

const MAX_RECORDING_BODY = 25 * 1024 * 1024;
// Ein Kamerabild liegt beim Hochladen im Arbeitsspeicher, darum nur zwei zugleich. Damit niemand die Plätze lange hält: je Person und für alle Gäste eines
// Boards zusammen einer, ein höheres Mindesttempo als sonst, und wer keinen bekommt, wartet kurz und kommt vor denen, die schon einen haben.
const cameraTurn = turns({ running: 2, mine: 1, few: 1, together: 1, waiting: 1, waitingTogether: 3, queued: 10, waitMs: 45000, message: 'Gerade werden viele Aufnahmen hochgeladen. Bitte versuche es gleich noch einmal.' });
const CAMERA_PACE = 160 * 1024;
// Ebenso ohne Kamerabild, denn Ton und Zeitspur liegen genauso im Arbeitsspeicher. Die Zeit läuft erst ab dem Lesen: Wer auf einen Platz gewartet hat, bekommt dafür nicht weniger.
const recordingTurn = turns({ running: 4, mine: 1, few: 1, together: 1, waiting: 1, queued: 20, waitMs: 45000, message: 'Gerade werden viele Aufnahmen hochgeladen. Bitte versuche es gleich noch einmal.' });
const MAX_CHAT_BODY = 64 * 1024;

function register(r) {
  /* ---------------- Prüfungen ---------------- */

  const originOf = (req) => baseUrl(req).catch(() => null);

  r.route('GET', '/api/boards/:id/reviews', wrap(async (req, res, { params }) => {
    const { board, user, role } = await boardRole(req, params.id, 'viewer');
    auth.rateLimit('reviews-read:' + user.id, 300, 60000);
    json(res, 200, { reviews: await reviews.list(board.id, user, role) });
  }));

  r.route('POST', '/api/boards/:id/reviews', wrap(async (req, res, { params }) => {
    const { board, user, role } = await boardRole(req, params.id, 'editor');
    auth.rateLimit('review:' + user.id, 60, 60 * 60000);
    await reviews.create(board, user, role, await readJson(req), await originOf(req), req);
    json(res, 201, { ok: true });
  }));

  // Prüfende brauchen nur das Recht zu kommentieren
  r.route('POST', '/api/boards/:id/reviews/:rid/decision', wrap(async (req, res, { params }) => {
    const { board, user, role } = await boardRole(req, params.id, 'commenter');
    await reviews.decide(board, user, role, params.rid, await readJson(req), await originOf(req), req);
    json(res, 200, { ok: true });
  }));

  r.route('POST', '/api/boards/:id/reviews/:rid/restart', wrap(async (req, res, { params }) => {
    const { board, user, role } = await boardRole(req, params.id, 'editor');
    await reviews.restart(board, user, role, params.rid, await readJson(req), await originOf(req), req);
    json(res, 200, { ok: true });
  }));

  // Sperre des Geprüften ein- und ausschalten
  r.route('PATCH', '/api/boards/:id/reviews/:rid', wrap(async (req, res, { params }) => {
    const { board, user, role } = await boardRole(req, params.id, 'editor');
    auth.rateLimit('review:' + user.id, 60, 60 * 60000);
    await reviews.setLock(board, user, role, params.rid, await readJson(req), req);
    json(res, 200, { ok: true });
  }));

  r.route('DELETE', '/api/boards/:id/reviews/:rid', wrap(async (req, res, { params }) => {
    const { board, user, role } = await boardRole(req, params.id, 'editor');
    await reviews.remove(board, user, role, params.rid, req);
    json(res, 200, { ok: true });
  }));

  /* ---------------- Board-Chat ---------------- */

  // Lesen ab Ansehen, Schreiben ab Kommentieren, auch für Gäste. Welche Nachricht jemand ändern oder löschen darf, prüft lib/chat.js.
  r.route('GET', '/api/boards/:id/chat', wrap(async (req, res, { params, url }) => {
    const { board, user } = await boardRole(req, params.id, 'viewer', { guests: true });
    json(res, 200, await chat.list(board.id, user.id, { before: url.searchParams.get('before'), limit: url.searchParams.get('limit') }));
  }));

  r.route('POST', '/api/boards/:id/chat', wrap(async (req, res, { params }) => {
    const { board, user } = await boardRole(req, params.id, 'commenter', { guests: true });
    auth.rateLimit('chat:' + user.id, 40, 60000);
    json(res, 201, { msg: await chat.send(board, user, await readJson(req, MAX_CHAT_BODY), await originOf(req)) });
  }));

  // Eigener Lesestand (Zähler ungelesener Nachrichten)
  r.route('POST', '/api/boards/:id/chat/read', wrap(async (req, res, { params }) => {
    const { board, user } = await boardRole(req, params.id, 'viewer', { guests: true, archived: true });
    auth.rateLimit('chat-read:' + user.id, 300, 60000);
    json(res, 200, await chat.markRead(board.id, user.id, (await readJson(req, MAX_CHAT_BODY)).lastId));
  }));

  r.route('PATCH', '/api/boards/:id/chat/:mid', wrap(async (req, res, { params }) => {
    const { board, user } = await boardRole(req, params.id, 'commenter', { guests: true });
    auth.rateLimit('chat-change:' + user.id, 120, 60000);
    json(res, 200, { msg: await chat.edit(board, user, params.mid, await readJson(req, MAX_CHAT_BODY), await originOf(req)) });
  }));

  r.route('DELETE', '/api/boards/:id/chat/:mid', wrap(async (req, res, { params }) => {
    const { board, user, role } = await boardRole(req, params.id, 'commenter', { guests: true });
    auth.rateLimit('chat-change:' + user.id, 120, 60000);
    json(res, 200, { msg: await chat.remove(board, user, role, params.mid) });
  }));

  r.route('POST', '/api/boards/:id/chat/:mid/reactions', wrap(async (req, res, { params }) => {
    const { board, user } = await boardRole(req, params.id, 'commenter', { guests: true });
    auth.rateLimit('chat-change:' + user.id, 120, 60000);
    json(res, 200, { msg: await chat.react(board, user, params.mid, await readJson(req, MAX_CHAT_BODY)) });
  }));

  /* ---------------- Kommentare: folgen und Bilder ---------------- */

  // Persönlich: Niemand sonst erfährt davon, und das Board ändert sich nicht. Gäste erhalten keine Benachrichtigungen.
  r.route('GET', '/api/boards/:id/comment-follows', wrap(async (req, res, { params }) => {
    const { board, user } = await boardRole(req, params.id, 'viewer');
    json(res, 200, await follows.list(board.id, user.id));
  }));

  // Änderungen am Board abonnieren, ebenfalls nur für einen selbst
  r.route('GET', '/api/boards/:id/follow', wrap(async (req, res, { params }) => {
    const { board, user } = await boardRole(req, params.id, 'viewer');
    json(res, 200, await boardFollows.get(board.id, user.id));
  }));

  r.route('PUT', '/api/boards/:id/follow', wrap(async (req, res, { params }) => {
    const { board, user } = await boardRole(req, params.id, 'viewer', { archived: true });
    auth.rateLimit('board-follow:' + user.id, 60, 60000);
    await boardFollows.set(board.id, user.id, (await readJson(req)).follow);
    json(res, 200, await boardFollows.get(board.id, user.id));
  }));

  r.route('PUT', '/api/boards/:id/comment-follows', wrap(async (req, res, { params }) => {
    const { board, user, role } = await boardRole(req, params.id, 'viewer', { archived: true });
    auth.rateLimit('comment-follow:' + user.id, 120, 60000);
    const body = await readJson(req);
    const elementId = body.elementId ?? null;
    if (elementId !== null) {
      const b = await boards.load(board.id);
      const el = b && boards.validId(elementId) ? b.elements.get(elementId) : null;
      if (!el || el.type !== 'comment' || !boards.canSeeElement(b, el, user.id, role)) throw new HttpError(404, 'Kommentar nicht gefunden.');
    }
    await follows.set(board.id, user.id, elementId, body.follow);
    json(res, 200, await follows.list(board.id, user.id));
  }));

  // Angeheftete und als ungelesen gekennzeichnete Threads, ebenfalls nur für einen selbst
  r.route('GET', '/api/boards/:id/comment-marks', wrap(async (req, res, { params }) => {
    const { board, user } = await boardRole(req, params.id, 'viewer');
    json(res, 200, await commentMarks.list(board.id, user.id));
  }));

  r.route('PUT', '/api/boards/:id/comment-marks', wrap(async (req, res, { params }) => {
    const { board, user, role } = await boardRole(req, params.id, 'viewer', { archived: true });
    auth.rateLimit('comment-mark:' + user.id, 120, 60000);
    const { elementId, pinned, unread } = await readJson(req);
    const b = await boards.load(board.id);
    const el = b && boards.validId(elementId) ? b.elements.get(elementId) : null;
    if (!el || el.type !== 'comment' || !boards.canSeeElement(b, el, user.id, role)) throw new HttpError(404, 'Kommentar nicht gefunden.');
    await commentMarks.set(board.id, user.id, elementId, { pinned, unread });
    json(res, 200, await commentMarks.list(board.id, user.id));
  }));

  /* ---------------- Profilbilder und Kurzbeschreibungen, Folgen ---------------- */

  // Dieselbe Grenze wie bei people: ab Kommentieren und nur mit Konto. Im Inkognito-Modus gesperrt, denn die Liste nennt auch Anwesende.
  r.route('GET', '/api/boards/:id/profiles', wrap(async (req, res, { params }) => {
    const { board, user } = await boardRole(req, params.id, 'commenter');
    auth.rateLimit('profiles:' + user.id, 120, 60000);
    json(res, 200, { people: await profiles.forBoard(board.id, user.id) });
  }));

  r.route('GET', '/api/boards/:id/profiles/:uid/avatar', wrap(async (req, res, { params }) => {
    const { board, user } = await boardRole(req, params.id, 'commenter');
    auth.rateLimit('avatar:' + user.id, 1200, 60000);
    const a = await profiles.avatarOn(board.id, params.uid, user.id);
    if (!a) throw new HttpError(404, 'Bild nicht gefunden.');
    sendPrivate(req, res, a.data, { 'Content-Type': a.mime, 'Content-Security-Policy': "sandbox; default-src 'none'" }, a.rev);
  }));

  // Wohin ging die Person, der ich folge? Immer dieselbe leere Antwort, wenn ich das Board nicht schon kenne (lib/follow-next.js)
  r.route('GET', '/api/boards/:id/follow-next', wrap(async (req, res, { params, url }) => {
    const { board, user } = await boardRole(req, params.id, 'viewer');
    followNext.limit(user);
    json(res, 200, { board: await followNext.next(board.id, user, url.searchParams.get('user')) });
  }));

  // Angaben zu einer Webadresse für eine Karte auf dem Board. Nichts wird gespeichert, die Karte legt der Browser an.
  r.route('POST', '/api/boards/:id/link-preview', wrap(async (req, res, { params }) => {
    const { user } = await boardRole(req, params.id, 'editor');
    if (!(await linkPreview.enabled())) throw new HttpError(403, 'Linkvorschauen sind in dieser Installation abgeschaltet.');
    auth.rateLimit('link-preview:' + user.id, 60, 10 * 60000);
    const { url } = await readJson(req);
    if (typeof url !== 'string' || !url.trim() || url.length > linkPreview.MAX_URL) throw new HttpError(400, 'Bitte gib eine gültige Adresse an.');
    json(res, 200, await linkPreview.preview(url, { req, userId: user.id }));
  }));

  r.route('POST', '/api/boards/:id/comment-images', wrap(async (req, res, { params, url }) => {
    const { board, user } = await boardRole(req, params.id, 'commenter', { guests: true });
    auth.rateLimit('comment-image:' + user.id, user.role === 'guest' ? 30 : 120, 60 * 60000);
    const buf = await readRaw(req, commentImages.MAX_BYTES + 1024);
    await recheck(req); // Das Hochladen dauert: Rechte und Archiv können sich geändert haben
    json(res, 201, await commentImages.store(board.id, user, buf, { w: url.searchParams.get('w'), h: url.searchParams.get('h') }, req));
  }));

  r.route('DELETE', '/api/boards/:id/comment-images/:iid', wrap(async (req, res, { params }) => {
    const { board, user } = await boardRole(req, params.id, 'commenter', { guests: true });
    await commentImages.discard(board.id, params.iid, user);
    json(res, 200, { ok: true });
  }));

  r.route('GET', '/api/boards/:id/comment-images/:iid', wrap(async (req, res, { params }) => {
    const { board, user, role } = await boardRole(req, params.id, 'viewer', { guests: true });
    const b = await boards.load(board.id);
    const visible = (iid) => {
      const cur = boards.cache.get(board.id) || b;
      return [...cur.elements.values()].some((el) => el.type === 'comment' && (el.thread || []).some((m) => (m.images || []).some((x) => x.id === iid)) && boards.canSeeElement(cur, el, user.id, role));
    };
    const find = () => commentImages.imageInfo(board.id, params.iid, user, visible);
    const img = await find();
    // Stückweise und bei Andrang mit Wartezeit statt mit einer Absage: Ein <img> fragt nicht noch einmal
    const sent = img && await sendStored(req, res, {
      user, boardId: board.id, picture: true, size: img.size, version: `i-${params.iid}`, read: (from, length) => commentImages.imagePiece(board.id, params.iid, from, length),
      again: async () => {
        await recheck(req);
        if (!(await find())) throw new HttpError(404, 'Bild nicht gefunden.');
      },
      headers: { 'Content-Type': img.mime, 'Content-Security-Policy': "sandbox; default-src 'none'" },
    });
    if (!sent) throw new HttpError(404, 'Bild nicht gefunden.');
  }));

  // Sprachnachrichten in Kommentaren: nur mit Konto, siehe voiceLimit in lib/comment-images.js
  r.route('POST', '/api/boards/:id/comment-voice', wrap(async (req, res, { params, url }) => {
    const { board, user, role } = await boardRole(req, params.id, 'commenter', { guests: true });
    if (boards.isContributor(role)) throw new HttpError(403, 'Dafür fehlen dir die Rechte auf diesem Board.');
    const seconds = await commentImages.voiceLimit(user);
    auth.rateLimit('comment-voice:' + user.id, 60, 60 * 60000);
    const buf = await readRaw(req, commentImages.voiceMaxBytes(seconds), { steady: true, patient: true });
    await recheck(req); // Das Hochladen dauert: Rechte, Archiv und Inkognito-Modus können sich geändert haben
    json(res, 201, await commentImages.storeVoice(board.id, user, buf, url.searchParams.get('ms'), req));
  }));

  r.route('DELETE', '/api/boards/:id/comment-voice/:iid', wrap(async (req, res, { params }) => {
    const { board, user } = await boardRole(req, params.id, 'commenter', { guests: true });
    await commentImages.discard(board.id, params.iid, user, true);
    json(res, 200, { ok: true });
  }));

  r.route('GET', '/api/boards/:id/comment-voice/:iid', wrap(async (req, res, { params }) => {
    const { board, user, role } = await boardRole(req, params.id, 'viewer', { guests: true });
    auth.rateLimit('comment-voice-play:' + user.id, 1200, 10 * 60000);
    const b = await boards.load(board.id);
    const visible = (iid) => [...(boards.cache.get(board.id) || b).elements.values()].some((el) => el.type === 'comment' && (el.thread || []).some((m) => m.voice?.id === iid) && boards.canSeeElement(b, el, user.id, role));
    const find = () => commentImages.voiceInfo(board.id, params.iid, user, visible);
    const voice = await find();
    const again = async () => {
      await recheck(req);
      if (!(await find())) throw new HttpError(404, 'Sprachnachricht nicht gefunden.');
    };
    const sent = voice && await sendStored(req, res, {
      again, user, boardId: board.id, size: voice.size, version: `v-${params.iid}`, ranges: true, read: (from, length) => commentImages.voicePiece(board.id, params.iid, from, length),
      headers: { 'Content-Type': voice.mime, 'Content-Disposition': 'attachment', 'Content-Security-Policy': "sandbox; default-src 'none'" },
    });
    if (!sent) throw new HttpError(404, 'Sprachnachricht nicht gefunden.');
  }));

  /* ---------------- Jira und Azure DevOps ---------------- */

  r.route('GET', '/api/boards/:id/tracker', wrap(async (req, res, { params }) => {
    const { board, user } = await boardRole(req, params.id, 'editor');
    // Welche Tickets auf das Board kommen, bestimmt nur die Administration: Die Verbindung liest mit einem Dienstkonto, das meist
    // mehr sieht als die Person. Alle anderen erfahren deshalb auch nicht, welche Verbindungen es gibt.
    const canLink = user.role === 'admin';
    json(res, 200, { canLink, connections: canLink ? await trackers.connections().then((l) => l.map(({ baseUrl, username, ...c }) => c)) : [], link: await trackers.status(board.id, canLink) });
  }));

  r.route('PUT', '/api/boards/:id/tracker', wrap(async (req, res, { params }) => {
    const { board, user, role } = await boardRole(req, params.id, 'editor');
    await auth.requireAdmin(req); // siehe oben: Editoren bestimmen die Abfrage nicht
    const body = await readJson(req);
    await boards.assertEditable(board.id, user, role);
    await trackers.linkBoard(board.id, user, body);
    audit.log(req, 'tracker_linked', { userId: user.id, details: { board: board.id } });
    json(res, 200, { ok: true });
  }));

  r.route('DELETE', '/api/boards/:id/tracker', wrap(async (req, res, { params }) => {
    const { board, user, role } = await boardRole(req, params.id, 'editor');
    await boards.assertEditable(board.id, user, role);
    await trackers.unlink(board.id);
    audit.log(req, 'tracker_unlinked', { userId: user.id, details: { board: board.id } });
    json(res, 200, { ok: true });
  }));

  r.route('POST', '/api/boards/:id/tracker/sync', wrap(async (req, res, { params }) => {
    const { board, user, role } = await boardRole(req, params.id, 'editor');
    auth.rateLimit('tracker-sync:' + user.id, 30, 10 * 60000);
    await boards.assertEditable(board.id, user, role);
    const result = await trackers.sync(board.id, { byHand: true });
    json(res, 200, { result: result && { ...result, warnings: result.warnings.map(trackers.spoken) } });
  }));

  r.route('POST', '/api/boards/:id/tracker/issue', wrap(async (req, res, { params }) => {
    const { board, user, role } = await boardRole(req, params.id, 'editor');
    auth.rateLimit('tracker-sync:' + user.id, 30, 10 * 60000);
    const { elementId } = await readJson(req);
    await boards.assertEditable(board.id, user, role);
    json(res, 201, await trackers.createIssue(board.id, elementId, user, role, () => recheck(req)));
  }));

  /* ---------------- Benachrichtigungen ---------------- */

  r.route('GET', '/api/notifications', wrap(async (req, res, { url }) => {
    const u = await auth.requireUser(req);
    auth.rateLimit('notify-read:' + u.id, 300, 60000);
    json(res, 200, await notify.list(u.id, Number(url.searchParams.get('limit')) || 50));
  }));

  r.route('POST', '/api/notifications/read', wrap(async (req, res) => {
    const u = await auth.requireUser(req);
    auth.rateLimit('notify-read:' + u.id, 300, 60000);
    const body = await readJson(req);
    await notify.markRead(u.id, { ids: body.ids, all: body.all === true, boardId: boards.validId(body.boardId) ? body.boardId : null, elementId: boards.validId(body.elementId) ? body.elementId : null });
    json(res, 200, await notify.list(u.id, 50));
  }));

  /* ---------------- Gastlinks ---------------- */

  r.route('GET', '/api/boards/:id/guest-links', wrap(async (req, res, { params }) => {
    const { board } = await boardRole(req, params.id, 'owner');
    const links = await guests.list(board.id);
    // Im Inkognito-Modus ohne Zahl der Gäste: Ein Link geht oft an eine bestimmte Person
    json(res, 200, { enabled: await guests.enabled(), links: boards.isQuiet(board) ? links.map((l) => ({ ...l, guests: null })) : links });
  }));

  r.route('POST', '/api/boards/:id/guest-links', wrap(async (req, res, { params }) => {
    const { board, user } = await boardRole(req, params.id, 'owner');
    auth.rateLimit('guest-link:' + user.id, 30, 60 * 60000);
    const body = await readJson(req);
    const { token, link } = await guests.create(board.id, user, body);
    audit.log(req, 'guest_link_created', { userId: user.id, details: { board: board.id, role: link.role, expiresAt: link.expiresAt, protected: link.hasPassword } });
    json(res, 201, { token, link });
  }));

  // Kennwort des Gastlinks: { password: string } setzt oder ändert es, { password: null } entfernt es
  r.route('PATCH', '/api/boards/:id/guest-links/:lid', wrap(async (req, res, { params }) => {
    const { board, user } = await boardRole(req, params.id, 'owner');
    const { password } = await readJson(req);
    if (password === undefined) throw new HttpError(400, 'Es gibt nichts zu ändern.');
    if (!(await linkPasswords.setGuestLink(board.id, params.lid, password))) throw new HttpError(404, 'Gastlink nicht gefunden.');
    audit.log(req, password === null ? 'link_password_removed' : 'link_password_set', { userId: user.id, details: { board: board.id, link: params.lid } });
    json(res, 200, { ok: true });
  }));

  r.route('DELETE', '/api/boards/:id/guest-links/:lid', wrap(async (req, res, { params }) => {
    const { board, user } = await boardRole(req, params.id, 'owner', { archived: true });
    if (!(await guests.revoke(board.id, params.lid))) throw new HttpError(404, 'Gastlink nicht gefunden.');
    audit.log(req, 'guest_link_revoked', { userId: user.id, details: { board: board.id, link: params.lid } });
    json(res, 200, { ok: true });
  }));

  /* ---------------- Vorlagenlinks ---------------- */

  // Wer das Board teilen darf, darf auch Kopien davon verteilen: Besitzer und Mitbesitzer
  r.route('GET', '/api/boards/:id/template-links', wrap(async (req, res, { params }) => {
    const { board } = await boardRole(req, params.id, 'owner');
    json(res, 200, await templateLinks.list(board.id, boards.isQuiet(board)));
  }));

  r.route('POST', '/api/boards/:id/template-links', wrap(async (req, res, { params }) => {
    const { board, user } = await boardRole(req, params.id, 'owner');
    auth.rateLimit('template-link-create:' + user.id, 60, 60 * 60000);
    const { token, link } = await templateLinks.create(board.id, user, await readJson(req, 4096));
    audit.log(req, 'template_link_created', { userId: user.id, details: { board: board.id, link: link.id, maxUses: link.maxUses, expiresAt: new Date(link.expiresAt).toISOString() } });
    json(res, 201, { link, path: `/use#${token}` });
  }));

  r.route('DELETE', '/api/boards/:id/template-links/:lid', wrap(async (req, res, { params }) => {
    const { board, user } = await boardRole(req, params.id, 'owner', { archived: true });
    await templateLinks.revoke(board.id, params.lid);
    audit.log(req, 'template_link_revoked', { userId: user.id, details: { board: board.id, link: params.lid } });
    json(res, 200, { ok: true });
  }));

  r.route('POST', '/api/template-links/info', wrap(async (req, res) => {
    const u = await auth.requireUser(req);
    json(res, 200, await templateLinks.info(u, (await readJson(req, 4096)).token));
  }));

  r.route('POST', '/api/template-links/use', wrap(async (req, res) => {
    const u = await auth.requireUser(req);
    const { id, boardId, linkId } = await templateLinks.use(u, (await readJson(req, 4096)).token);
    audit.log(req, 'template_link_used', { userId: u.id, details: { board: boardId, link: linkId, copy: id } });
    json(res, 201, { id });
  }));

  /* ---------------- Einbettungen ---------------- */

  r.route('GET', '/api/boards/:id/embeds', wrap(async (req, res, { params }) => {
    const { board } = await boardRole(req, params.id, 'owner');
    json(res, 200, await embeds.list(board.id));
  }));

  r.route('POST', '/api/boards/:id/embeds', wrap(async (req, res, { params }) => {
    const { board, user } = await boardRole(req, params.id, 'owner');
    auth.rateLimit('embed-create:' + user.id, 30, 60 * 60000);
    const { token, embed } = await embeds.create(board.id, user, await readJson(req));
    audit.log(req, 'embed_created', { userId: user.id, details: { board: board.id, embed: embed.id, frame: !!embed.frame, expiresAt: embed.expiresAt } });
    json(res, 201, { token, embed });
  }));

  r.route('DELETE', '/api/boards/:id/embeds/:eid', wrap(async (req, res, { params }) => {
    const { board, user } = await boardRole(req, params.id, 'owner', { archived: true });
    if (!(await embeds.revoke(board.id, params.eid))) throw new HttpError(404, 'Einbettung nicht gefunden.');
    audit.log(req, 'embed_revoked', { userId: user.id, details: { board: board.id, embed: params.eid } });
    json(res, 200, { ok: true });
  }));

  // Inhalt für die eingebettete Seite: Es zählt nur die Kennung im Kopf. Cookies liest diese Route nicht, eine Anmeldung ändert nichts.
  r.route('GET', '/api/embed', wrap(async (req, res) => {
    const ip = limitIp(req);
    // Die Kennung hat 192 Bit und lässt sich nicht erraten. Fehlversuche zählen darum nicht eigens: Eine Seite mit einem widerrufenen
    // Link sperrte sonst alle gültigen im selben Netz.
    auth.rateLimit('embed:' + ip, 20000, 10 * 60000); // offene Seiten fragen jede Minute, ganze Antworten zählt answer eigens
    const packed = takesGzip(req);
    sendContent(res, await embeds.answer(req.headers['x-embed-token'], { known: req.headers['if-none-match'], packed, ip }), packed, 'X-Embed-Token');
  }));

  /* ---------------- Displays ---------------- */

  r.route('GET', '/api/boards/:id/displays', wrap(async (req, res, { params }) => {
    const { board } = await boardRole(req, params.id, 'owner');
    json(res, 200, await displays.list(board.id));
  }));

  r.route('POST', '/api/boards/:id/displays', wrap(async (req, res, { params }) => {
    const { board, user } = await boardRole(req, params.id, 'owner');
    // Auch richtige Eingaben zählen: Die Grenze soll das Durchprobieren von Codes verhindern
    auth.rateLimit('display-pair:' + user.id, 10, 10 * 60000);
    const display = await displays.pair(board.id, user, await readJson(req, 4096));
    audit.log(req, 'display_paired', { userId: user.id, details: { board: board.id, display: display.id, expiresAt: display.expiresAt } });
    json(res, 201, { display });
  }));

  r.route('DELETE', '/api/boards/:id/displays/:did', wrap(async (req, res, { params }) => {
    const { board, user } = await boardRole(req, params.id, 'owner', { archived: true });
    if (!(await displays.revoke(board.id, params.did))) throw new HttpError(404, 'Display nicht gefunden.');
    audit.log(req, 'display_ended', { userId: user.id, details: { board: board.id, display: params.did, reason: 'person' } });
    json(res, 200, { ok: true });
  }));

  // Am Gerät: Wie bei der Einbettung zählt nur das Geheimnis im Kopf. Cookies liest keine der drei Routen.
  r.route('POST', '/api/display/code', wrap(async (req, res) => {
    // Ein wartendes Gerät braucht alle fünf Minuten einen Code. Wer viele IPv6-Netze besitzt, bekommt trotzdem nur einen kleinen Teil aller Plätze.
    auth.rateLimit('display-code:' + limitIp(req), 60, 10 * 60000);
    auth.rateLimit('display-code-net:' + limitIp(req, 3), 240, 10 * 60000);
    json(res, 201, await displays.start());
  }));

  r.route('GET', '/api/display', wrap(async (req, res) => {
    const ip = limitIp(req);
    auth.rateLimit('display:' + ip, 20000, 10 * 60000); // jedes Gerät fragt alle paar Sekunden
    const packed = takesGzip(req);
    const e = await displays.answer(req.headers['x-display-token'], { known: req.headers['if-none-match'], packed, ip });
    if (e.waiting) return json(res, 200, { waiting: true });
    return sendContent(res, e, packed, 'X-Display-Token');
  }));

  r.route('DELETE', '/api/display', wrap(async (req, res) => {
    auth.rateLimit('display-leave:' + limitIp(req), 60, 10 * 60000);
    await displays.leave(req.headers['x-display-token']);
    json(res, 200, { ok: true });
  }));

  /* ---------------- Konferenz ---------------- */

  r.route('GET', '/api/boards/:id/conference', wrap(async (req, res, { params }) => {
    const { board } = await boardRole(req, params.id, 'viewer', { guests: true });
    json(res, 200, await conference.read(board.id));
  }));

  // Nur ein Hinweis an alle im Board, die Adresse holt sich jeder Browser mit seinen eigenen Rechten
  r.route('PUT', '/api/boards/:id/conference', wrap(async (req, res, { params }) => {
    const { board, user } = await boardRole(req, params.id, 'owner');
    auth.rateLimit('conference:' + user.id, 60, 60 * 60000);
    const body = await readJson(req);
    if (body.generate !== true && body.url === undefined) throw new HttpError(400, 'Es gibt nichts zu ändern.');
    const next = await conference.set(board.id, body);
    boards.broadcast(board.id, { type: 'conference' });
    audit.log(req, 'conference_changed', { userId: user.id, details: { board: board.id, set: !!next.url, generated: next.generated } });
    json(res, 200, next);
  }));

  // Beitrittsseite (ohne Anmeldung)
  r.route('GET', '/api/guest/:token', wrap(async (req, res, { params }) => {
    auth.rateLimit('guest-info:' + limitIp(req), 600, 10 * 60000);
    const me = await auth.currentUser(req);
    json(res, 200, { ...(await guests.info(params.token, me)), signedIn: !!(me && me.role !== 'guest') });
  }));

  r.route('POST', '/api/guest/join', wrap(async (req, res) => {
    // Ganze Workshops kommen über einen Link und oft dieselbe Adresse: Die Grenze gilt je Link. Je Adresse zählen nur
    // Fehlversuche, damit sich keine Links erraten lassen und ungültige Kennungen den Zähler nicht umgehen.
    const failures = 'guest-join-fail:' + limitIp(req);
    auth.rateLimit(failures, 20, 10 * 60000);
    const me = await auth.currentUser(req);
    if (me && me.role !== 'guest') throw new HttpError(400, 'Du bist bereits angemeldet. Gastlinks sind für Personen ohne Konto gedacht.');
    const body = await readJson(req, 16 * 1024);
    if (body.consent !== true) throw new HttpError(400, 'Bitte bestätige den Hinweis zum Datenschutz.');
    const valid = (await guests.info(body.token)).valid;
    if (valid) {
      auth.rateRefund(failures);
      auth.rateLimit('guest-join:' + auth.sha256(body.token), 300, 10 * 60000);
    }
    const hash = valid ? await guests.checkPassword(body.token, body.password, limitIp(req)) : null;
    const { boardId, user } = await guests.join(body.token, body.name, hash, req, res, me?.id);
    // Eine bestehende Gastsitzung ist jetzt ersetzt, das alte Gastkonto entfällt samt seiner Sitzung. Erst nach dem Beitritt: Scheitert er,
    // behält die Person ihren bisherigen Zugang und ihre Beiträge. Das neue Cookie hat das alte schon überschrieben.
    if (me) await guests.drop(me.id).catch((err) => log.warn('Bisheriges Gastkonto nicht entfernt', { userId: me.id, err }));
    audit.log(req, 'guest_joined', { userId: user.id, details: { board: boardId } });
    json(res, 200, { boardId });
  }));

  /* ---------------- Teams ---------------- */

  r.route('GET', '/api/teams', wrap(async (req, res) => {
    const u = await auth.requireUser(req);
    json(res, 200, { teams: await teams.listMine(u) });
  }));

  r.route('POST', '/api/teams', wrap(async (req, res) => {
    const u = await auth.requireUser(req);
    auth.rateLimit('team-create:' + u.id, 20, 60 * 60000);
    const body = await readJson(req);
    json(res, 201, { id: await teams.create(u, body.name) });
  }));

  r.route('GET', '/api/teams/:tid', wrap(async (req, res, { params }) => {
    const u = await auth.requireUser(req);
    json(res, 200, await teams.details(params.tid, u));
  }));

  r.route('PATCH', '/api/teams/:tid', wrap(async (req, res, { params }) => {
    const u = await auth.requireUser(req);
    const body = await readJson(req);
    await teams.rename(params.tid, u, body.name);
    json(res, 200, { ok: true });
  }));

  r.route('DELETE', '/api/teams/:tid', wrap(async (req, res, { params }) => {
    const u = await auth.requireUser(req);
    for (const w of await teams.remove(params.tid, u)) audit.log(req, 'workspace_member_changed', { userId: u.id, actorId: u.id, details: { ...w, to: null, reason: 'team' } });
    json(res, 200, { ok: true });
  }));

  // Einladen (Mitglied erst nach Annahme)
  r.route('POST', '/api/teams/:tid/invitations', wrap(async (req, res, { params }) => {
    const u = await auth.requireUser(req);
    const body = await readJson(req);
    json(res, 201, await teams.invite(params.tid, u, body.email, body.role, await require('./auth').baseUrl(req).catch(() => null), body.inviteUnregistered === true));
  }));

  r.route('DELETE', '/api/teams/:tid/invitations/:uid', wrap(async (req, res, { params }) => {
    const u = await auth.requireUser(req);
    await teams.revokeInvite(params.tid, u, params.uid);
    json(res, 200, { ok: true });
  }));

  r.route('DELETE', '/api/teams/:tid/pending/:pid', wrap(async (req, res, { params }) => {
    const u = await auth.requireUser(req);
    await teams.requireMember(params.tid, u, true);
    await require('../invites').revoke({ teamId: params.tid }, params.pid);
    json(res, 200, { ok: true });
  }));

  // Angaben zur Einladung für die Registrierungsseite (ohne Anmeldung; der Token ist das Geheimnis und kommt darum im Körper, nie in der Adresse)
  r.route('POST', '/api/invites/info', wrap(async (req, res) => {
    auth.rateLimit('invite-info:' + limitIp(req), 60, 10 * 60000);
    const i = await require('../invites').info(String((await readJson(req, 4096)).token || ''));
    if (!i) throw new HttpError(404, 'Diese Einladung ist ungültig oder abgelaufen.');
    json(res, 200, i);
  }));

  /* Einladungslinks: verwalten nur Team-Verwaltende; einlösen darf jede angemeldete Person mit Konto, nie ein Gast.
     Die Kennung kommt im Körper der Anfrage, damit sie in keinem Protokoll landet. */
  r.route('GET', '/api/teams/:tid/links', wrap(async (req, res, { params }) => {
    const u = await auth.requireUser(req);
    json(res, 200, await teamJoin.listLinks(params.tid, u));
  }));

  r.route('POST', '/api/teams/:tid/links', wrap(async (req, res, { params }) => {
    const u = await auth.requireUser(req);
    auth.rateLimit('team-link-create:' + u.id, 60, 60 * 60000);
    const { token, link } = await teamJoin.createLink(params.tid, u, await readJson(req));
    audit.log(req, 'team_link_created', { userId: u.id, details: { team: params.tid, link: link.id, maxUses: link.maxUses, expiresAt: new Date(link.expiresAt).toISOString() } });
    json(res, 201, { link, path: `/join#${token}` });
  }));

  r.route('DELETE', '/api/teams/:tid/links/:lid', wrap(async (req, res, { params }) => {
    const u = await auth.requireUser(req);
    await teamJoin.revokeLink(params.tid, u, params.lid);
    audit.log(req, 'team_link_revoked', { userId: u.id, details: { team: params.tid, link: params.lid } });
    json(res, 200, { ok: true });
  }));

  r.route('POST', '/api/team-links/info', wrap(async (req, res) => {
    const u = await auth.requireUser(req);
    json(res, 200, await teamJoin.linkInfo(u, (await readJson(req)).token));
  }));

  r.route('POST', '/api/team-links/join', wrap(async (req, res) => {
    const u = await auth.requireUser(req);
    json(res, 200, await teamJoin.joinByLink(u, (await readJson(req)).token, req));
  }));

  r.route('GET', '/api/team-invitations', wrap(async (req, res) => {
    const u = await auth.requireUser(req);
    json(res, 200, { invitations: await teams.myInvitations(u) });
  }));

  r.route('POST', '/api/team-invitations/:tid/accept', wrap(async (req, res, { params }) => {
    const u = await auth.requireUser(req);
    await teams.answer(params.tid, u, true);
    json(res, 200, { ok: true });
  }));

  r.route('POST', '/api/team-invitations/:tid/decline', wrap(async (req, res, { params }) => {
    const u = await auth.requireUser(req);
    await teams.answer(params.tid, u, false);
    json(res, 200, { ok: true });
  }));

  r.route('PATCH', '/api/teams/:tid/members/:uid', wrap(async (req, res, { params }) => {
    const u = await auth.requireUser(req);
    const body = await readJson(req);
    const was = await teams.setMemberRole(params.tid, u, params.uid, body.role);
    if (was) audit.log(req, 'team_role_changed', { userId: params.uid, actorId: u.id, details: { team: params.tid, from: was, to: body.role } });
    json(res, 200, { ok: true });
  }));

  r.route('DELETE', '/api/teams/:tid/members/:uid', wrap(async (req, res, { params }) => {
    const u = await auth.requireUser(req);
    await teams.removeMember(params.tid, u, params.uid);
    json(res, 200, { ok: true });
  }));

  /* ---------------- Webhooks (Chat-Anbindung) ---------------- */

  r.route('GET', '/api/webhooks/meta', wrap(async (req, res) => {
    await auth.requireUser(req);
    json(res, 200, { enabled: await webhooks.enabled(), userEvents: webhooks.USER_EVENTS, teamEvents: webhooks.TEAM_EVENTS, formats: webhooks.FORMATS });
  }));

  // Eigentümer eines Webhooks: die eigene Person oder ein Team (nur Team-Verwaltende)
  const hookOwner = async (req, tid) => {
    const u = await auth.requireUser(req);
    if (!tid) return { u, owner: { userId: u.id } };
    await guarded(req, 'team:' + tid, () => teams.requireMember(tid, u, true));
    return { u, owner: { teamId: tid } };
  };

  for (const [base, team] of [['/api/webhooks', false], ['/api/teams/:tid/webhooks', true]]) {
    r.route('GET', base, wrap(async (req, res, { params }) => {
      const { owner } = await hookOwner(req, team ? params.tid : null);
      json(res, 200, { webhooks: await webhooks.list(owner) });
    }));
    r.route('POST', base, wrap(async (req, res, { params }) => {
      const { u, owner } = await hookOwner(req, team ? params.tid : null);
      auth.rateLimit('webhook:' + u.id, 20, 60 * 60000);
      const hook = await webhooks.create(owner, await readJson(req), u.id);
      audit.log(req, 'webhook_created', { userId: u.id, details: { webhook: hook.id, host: hook.host, team: team ? params.tid : null } });
      json(res, 201, hook);
    }));
    r.route('DELETE', base + '/:hid', wrap(async (req, res, { params }) => {
      const { u, owner } = await hookOwner(req, team ? params.tid : null);
      await webhooks.remove(owner, params.hid);
      audit.log(req, 'webhook_deleted', { userId: u.id, details: { webhook: params.hid, team: team ? params.tid : null } });
      json(res, 200, { ok: true });
    }));
    r.route('POST', base + '/:hid/test', wrap(async (req, res, { params }) => {
      const { u, owner } = await hookOwner(req, team ? params.tid : null);
      auth.rateLimit('webhook-test:' + u.id, 20, 10 * 60000);
      await webhooks.test(owner, params.hid, await require('./auth').baseUrl(req).catch(() => null), u.id);
      json(res, 200, { ok: true });
    }));
  }

  /* ---------------- Ordner ---------------- */

  r.route('GET', '/api/folders', wrap(async (req, res) => {
    const u = await auth.requireUser(req);
    json(res, 200, { folders: await teams.listFolders(u) });
  }));

  r.route('POST', '/api/folders', wrap(async (req, res) => {
    const u = await auth.requireUser(req);
    const body = await readJson(req);
    json(res, 201, { id: await teams.createFolder(u, body.name, body.teamId ? String(body.teamId) : null) });
  }));

  r.route('PATCH', '/api/folders/:fid', wrap(async (req, res, { params }) => {
    const u = await auth.requireUser(req);
    const body = await readJson(req);
    await teams.renameFolder(params.fid, u, body.name);
    json(res, 200, { ok: true });
  }));

  r.route('DELETE', '/api/folders/:fid', wrap(async (req, res, { params }) => {
    const u = await auth.requireUser(req);
    await teams.deleteFolder(params.fid, u);
    json(res, 200, { ok: true });
  }));

  const tellCopy = (res, u, r) => {
    // Erst wenn die Antwort ganz hinausging, gilt das Ergebnis als zugestellt
    if (!r.running) res.on('finish', () => copyJobs.told(u, r.job));
    json(res, r.running ? 202 : r.copied ? 201 : 200, r);
  };
  // Ordner samt Boards duplizieren. Darf die Person einzelne Boards nicht kopieren, nennt die Antwort sie, und es geschieht nichts; mit skip bleiben sie weg.
  r.route('POST', '/api/folders/:fid/duplicate', wrap(async (req, res, { params }) => {
    const u = await auth.requireUser(req);
    const { skip } = await readJson(req, 4096);
    tellCopy(res, u, await folderCopy.start(params.fid, u, { skip }, (done) => audit.log(req, 'folder_copied', { userId: u.id, details: { folder: params.fid, boards: done.copied } })));
  }));

  // Dauert die Kopie länger, fragt der Browser hier nach dem Ergebnis: nur der eigene Vorgang. Gilt auch für Vorlagen ganzer Bereiche.
  r.route('GET', '/api/folder-copies/:job', wrap(async (req, res, { params }) => {
    const u = await auth.requireUser(req);
    tellCopy(res, u, await copyJobs.wait(u, params.job));
  }));

  /* ---------------- Vorlagen für ganze Bereiche ---------------- */

  r.route('GET', '/api/area-templates', wrap(async (req, res) => {
    const u = await auth.requireUser(req);
    auth.rateLimit('area-list:' + u.id, 60, 60000);
    json(res, 200, { areas: await areaTemplates.list(u) });
  }));

  // Ordner samt Boards als Vorlage speichern. Antwort und skip wie beim Duplizieren, auch das Nachfragen über folder-copies.
  r.route('POST', '/api/area-templates', wrap(async (req, res) => {
    const u = await auth.requireUser(req);
    const body = await readJson(req, 16384);
    tellCopy(res, u, await areaTemplates.save(u, body, (done) => audit.log(req, 'area_template_saved', { userId: u.id, details: { template: done.id, boards: done.copied } })));
  }));

  // Boards und Ordner daraus anlegen
  r.route('POST', '/api/area-templates/:aid/boards', wrap(async (req, res, { params }) => {
    const u = await auth.requireUser(req);
    const origin = (await originOf(req)) || requestOrigin(req); // ohne festgelegte Adresse die, unter der die Person gerade arbeitet
    tellCopy(res, u, await areaTemplates.use(u, params.aid, origin, (done) => audit.log(req, 'area_template_used', { userId: u.id, details: { template: params.aid, boards: done.copied } })));
  }));

  r.route('DELETE', '/api/area-templates/:aid', wrap(async (req, res, { params }) => {
    const u = await auth.requireUser(req);
    await areaTemplates.remove(u, params.aid);
    json(res, 200, { ok: true });
  }));

  r.route('PUT', '/api/folders/:fid/boards/:id', wrap(async (req, res, { params }) => {
    const u = await auth.requireUser(req);
    await teams.moveBoard(params.fid, u, params.id);
    json(res, 200, { ok: true });
  }));

  r.route('DELETE', '/api/folders/:fid/boards/:id', wrap(async (req, res, { params }) => {
    const u = await auth.requireUser(req);
    await teams.unfileBoard(params.fid, u, params.id);
    json(res, 200, { ok: true });
  }));

  /* ---------------- Aufzeichnungen ---------------- */

  r.route('GET', '/api/boards/:id/recordings', wrap(async (req, res, { params }) => {
    const { board } = await boardRole(req, params.id, 'viewer', { guests: true });
    json(res, 200, { recordings: await recordings.list(board.id) });
  }));

  // Beiträge sind eigene Notizen und sonst nichts, eine Aufzeichnung wäre ein Upload
  const mayRecord = async (req, id) => {
    const got = await boardRole(req, id, 'commenter', { guests: true });
    if (boards.isContributor(got.role)) throw new HttpError(403, 'Dafür fehlen dir die Rechte auf diesem Board.');
    return got;
  };
  // again: noch einmal gesendet, weil die Antwort nicht ankam. Bekannt gemacht ist die Aufnahme dann schon
  const recorded = (board, user, { id, title, again }, res) => {
    if (again) return json(res, 200, { id });
    activity.record(board.id, { userId: String(user.id), name: user.display_name || user.username, color: user.color }, 'recorded', null, { label: title.slice(0, 80) });
    boards.broadcast(board.id, { type: 'recordings' });
    return json(res, 201, { id });
  };
  r.route('POST', '/api/boards/:id/recordings', wrap(async (req, res, { params }) => {
    const { board, user } = await mayRecord(req, params.id);
    auth.rateLimit('recording-try:' + user.id, 60, 60 * 60000);
    const leave = await recordingTurn(user.id, res, user.role === 'guest' ? `guests:${board.id}` : null);
    req._deadline?.arm(); // Volle Zeit ab dem Platz, aber nicht mehr: Es gibt nur wenige
    const again = () => recheck(req); // Das Hochladen dauert: Rechte und Archiv können sich geändert haben
    let made;
    try {
      auth.rateLimit('recording:' + user.id, 30, 60 * 60000); // erst mit einem Platz: Wer warten muss und es noch einmal versucht, verbraucht nichts
      const body = await readJson(req, MAX_RECORDING_BODY, { weight: recordings.MAX_WEIGHT }).catch((e) => {
        throw e.code === 'too_many_parts' ? new HttpError(413, 'Die Aufzeichnung enthält zu viele Ereignisse.') : e;
      });
      await again();
      made = await recordings.create(board.id, user, body, req, { again });
    } finally {
      leave();
    }
    recorded(board, user, made, res);
  }));

  // Mit Kamerabild: Angaben und Bild in einer Anfrage (recordings.unpack). Das Bild liegt bis zum Speichern im Arbeitsspeicher, darum wenige zugleich.
  r.route('POST', '/api/boards/:id/recordings/camera', wrap(async (req, res, { params }) => {
    const { board, user } = await mayRecord(req, params.id);
    auth.rateLimit('recording-try:' + user.id, 60, 60 * 60000);
    const limit = recordings.cameraLimit(await recordings.assertCamera());
    const again = () => recheck(req);
    const leave = await cameraTurn(user.id, res, user.role === 'guest' ? `guests:${board.id}` : null);
    let made;
    try {
      auth.rateLimit('recording:' + user.id, 30, 60 * 60000);
      const sent = recordings.unpack(await readRaw(req, limit, { steady: true, pace: CAMERA_PACE, copies: 2 }));
      await again();
      made = await recordings.create(board.id, user, sent.body, req, { sent, again });
    } finally {
      leave();
    }
    recorded(board, user, made, res);
  }));

  // Kürzen darf, wer löschen darf
  r.route('POST', '/api/boards/:id/recordings/:rid/cut', wrap(async (req, res, { params }) => {
    const { board, user, role } = await boardRole(req, params.id, 'viewer', { guests: true });
    auth.rateLimit('recording-cut:' + user.id, 30, 10 * 60000);
    const made = await recordings.cut(board.id, params.rid, user, role, await readJson(req), async () => {
      await recheck(req);
      return { user, role };
    });
    boards.broadcast(board.id, { type: 'recordings' });
    json(res, 200, made);
  }));

  r.route('GET', '/api/boards/:id/recordings/:rid', wrap(async (req, res, { params }) => {
    const { board, user } = await boardRole(req, params.id, 'viewer', { guests: true });
    auth.rateLimit('recording-read:' + user.id, 120, 60000);
    const rec = await recordings.get(board.id, params.rid);
    if (!rec) throw new HttpError(404, 'Aufzeichnung nicht gefunden.');
    // Der Verlauf geht als Text aus der Datenbank durch: Lange Rundgänge zu zerlegen und wieder zusammenzusetzen hielte alle anderen auf
    const { track, ...about } = rec;
    sendPrivate(req, res, Buffer.from(`${JSON.stringify(about).slice(0, -1)},"track":${track}}`), { 'Content-Type': 'application/json; charset=utf-8' });
  }));

  // Ton oder Kamerabild mit Ton, in Teilbereichen; Rechte gelten für jeden neu
  r.route('GET', '/api/boards/:id/recordings/:rid/audio', wrap(async (req, res, { params }) => {
    const { board, user } = await boardRole(req, params.id, 'viewer', { guests: true });
    auth.rateLimit('recording-media:' + user.id, 1200, 10 * 60000);
    const a = await recordings.media(board.id, params.rid);
    if (!a) throw new HttpError(404, 'Keine Tonspur vorhanden.');
    const sent = await sendStored(req, res, {
      user, boardId: board.id, size: a.size, again: () => recheck(req), version: `rec-${params.rid}-${a.revision}`, ranges: true, read: (from, length) => recordings.piece(board.id, params.rid, a.revision, from, length),
      headers: { 'Content-Type': a.type, 'Content-Disposition': 'attachment', 'Content-Security-Policy': "sandbox; default-src 'none'" },
    });
    if (sent === null) throw new HttpError(404, 'Keine Tonspur vorhanden.');
  }));

  r.route('DELETE', '/api/boards/:id/recordings/:rid', wrap(async (req, res, { params }) => {
    const { board, user, role } = await boardRole(req, params.id, 'viewer', { guests: true });
    await recordings.remove(board.id, params.rid, user, role);
    boards.broadcast(board.id, { type: 'recordings' });
    json(res, 200, { ok: true });
  }));
}

module.exports = { register };
