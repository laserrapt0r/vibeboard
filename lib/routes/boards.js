'use strict';
// Boards, Mitglieder und Echtzeit-Kanal
const log = require('../log').child('boards');
const db = require('../db');
const { byName, compareNames } = require('../collate');
const storage = require('../storage');
const EmbedHosts = require('../../public/js/embed-hosts.js');
const auth = require('../auth');
const { clean, plainText, fill } = require('../plain-text');
const { looksLikeEmail } = require('../email');
const boardConfig = require('../board-config');
const boards = require('../boards');
const settings = require('../settings');
const adminRights = require('../admin-rights');
const mail = require('../mail');
const uploads = require('../uploads');
const files = require('../files');
const copyQueue = require('../copy-queue');
const audit = require('../audit');
const comments = require('../comments');
const opsSeen = require('../ops-seen');
const activity = require('../activity');
const deletedElements = require('../deleted-elements');
const search = require('../search');
const { areasOf, concealedAmong } = require('../concealed-rows');
const boardFollows = require('../board-follows');
const boardClasses = require('../board-classes');
const boardNews = require('../board-news');
const externals = require('../externals');
const tidyUp = require('../tidy-up');
const guests = require('../guests');
const anonymous = require('../anonymous');
const { feed } = require('../feed');
const commentMarks = require('../comment-marks');
const { assigneesOf, CARD_FILE_RE, fileIdsOf } = require('../sanitize');
const notify = require('../notify');
const reviews = require('../reviews');
const teams = require('../teams');
const invites = require('../invites');
const accessRequests = require('../access-requests');
const linkPasswords = require('../link-passwords');
const linkPolicy = require('../link-policy');
const boardCleanup = require('../board-cleanup');
const slideNotes = require('../slide-notes');
const boardNotes = require('../board-notes');
const boardDocs = require('../board-docs');
const recordings = require('../recordings');
const synced = require('../synced');
const syncedWatch = require('../synced-watch');
const docBody = require('../doc-body');
const boardInfo = require('../board-info');
const boardBulk = require('../board-bulk');
const dashPrefs = require('../dash-prefs');
const imageSearch = require('../image-search');
const ai = require('../ai');
const cloudFiles = require('../cloud-files');
const ElementForm = require('../../public/js/element-form.js');
const CardStatus = require('../../public/js/card-status.js');
const { takeVisible } = require('../take-visible');
const MAX_TASKS = 500; // je offene und erledigte in „Meine Aufgaben“, steht auch im Hinweis dazu
const i18n = require('../i18n');
const { VERSION } = require('../version');
const { baseUrl } = require('./auth');
const { safeWrite, sendParts, guarded, recheck, HttpError, MAX_BODY, BODY_LIMITS, WEIGHT, payer, sendPrivate, readJson, readBody, json, limitIp } = require('../http');
const { turns } = require('../gate');
const workspaceAccess = require('../workspace-access');
const workspaces = require('../workspaces');

const MAX_ELEMENTS = 100000; // je neuem Board (steht auch in der Meldung)
const MAX_THUMB = 2 * 1024 * 1024;
const POLL_GONE_MS = 4000; // länger als die Pause des Browsers vor dem nächsten Versuch
const MAX_CONNECTIONS = 100; // je Person und Board: Tabs, Geräte und Verbindungen, die gerade erst abreißen
// Eine Begrüßung hält den Stand des Boards fest, bis sie ganz abgenommen ist, über langsame Leitungen minutenlang. Sie entsteht erst beim Senden, belegt also
// fast nichts für sich allein (boards.greeting), und niemand wartet auf andere: Begrenzt sind nur die unfertigen je Person und je Gastlink (REQ-NFR-015).
const greetTurn = (waitMs) => turns({ running: Infinity, mine: 6, together: 100, waiting: 100, waitMs, message: 'Der Server ist gerade stark ausgelastet. Bitte versuche es gleich noch einmal.' });
const greetings = { stream: greetTurn(5 * 60000), poll: greetTurn(40000) }; // Beim Rückfall wartet der Browser auf eine Antwort, und Proxys geben nach einer Minute auf
// Große Pakete liegen bis zum Übernehmen im Arbeitsspeicher, über langsame Leitungen minutenlang: je Person nur wenige zugleich. Kleine zählen nicht.
const MAX_SMALL_OPS = 2 * 1024 * 1024;
const LARGE_OPS = 4 * 1024 * 1024, MAX_LARGE_OPS = 4;
const largeOps = new Map(); // Person -> Zahl
function largeSlot(uid) {
  let mine = false;
  return {
    over: LARGE_OPS,
    take: () => (largeOps.get(uid) || 0) < MAX_LARGE_OPS && !!largeOps.set(uid, (largeOps.get(uid) || 0) + 1) && (mine = true),
    leave() {
      if (!mine) return;
      mine = false;
      if (largeOps.get(uid) > 1) largeOps.set(uid, largeOps.get(uid) - 1);
      else largeOps.delete(uid);
    },
  };
}
const MAX_SIGNAL = 16 * 1024; // Zeichen je Signal; am größten ist eine Auswahl aus 200 Elementen
const SIGNAL_KB = 8 * 1024; // je Person, Board und Minute
const SIGNALS = new Set(['cursor', 'view', 'sel', 'laser', 'reaction', 'summon', 'lead', 'chat', 'presence', 'editing', 'busy', 'caret']);

// „Bearbeitet gerade …“ hält andere davon ab, dasselbe zu tun: Das zeigt nur, wer es auch darf. Bei Beiträgen sind das eigene Notizen; eine eben angelegte
// kennt der Server vielleicht noch nicht. Gesperrtes bearbeitet niemand. Das Ende (null) kommt immer an, auch nach einem Entzug der Rechte.
const WORKING = new Set(['editing', 'busy', 'caret']);
function mayAnnounce(b, client, kind, data) {
  if (!WORKING.has(kind) || data === null || data === undefined) return true;
  const ids = kind === 'editing' ? [data] : kind === 'caret' ? [data.id] : data.ids;
  if (b && Array.isArray(ids) && ids.some((id) => boards.lockedFor(b, id, client.uid, client.role))) return false;
  if (boards.canEdit(client.role)) return true;
  if (!b || !boards.isContributor(client.role)) return false;
  return Array.isArray(ids) && ids.every((id) => boards.validId(id) && (!b.elements.has(id) || String(b.owners.get(id)) === client.uid));
}

// guests: auch Gäste (Zugang per Gastlink) zulassen – sonst nur Personen mit Konto
// archived: Diese Änderung bleibt auch auf archivierten Boards erlaubt
// usage: zählt als Nutzung des Boards und der Link-Freigabe, siehe lib/board-cleanup.js und lib/link-policy.js
async function requireRole(req, id, min, opts = {}) {
  return guarded(req, boards.guardKey(id, min, opts), () => findRole(req, id, min, opts), boards.rightsMark);
}

async function findRole(req, id, min, opts) {
  const { guests = false, archived = false, usage = true } = opts;
  const user = await auth.requireUser(req, { guests });
  const { board, role } = await boards.access(id, user);
  if (!board) throw new HttpError(404, 'Board nicht gefunden.');
  // Name und Besitzer bleiben auch hier ungenannt, die Seite fragt nur nach dem Kennwort
  if (!role && board.needs_password) throw new HttpError(403, 'Dieses Board ist mit einem Kennwort geschützt.', 'link_password');
  if (!role) throw new HttpError(403, 'Du hast keinen Zugriff auf dieses Board.');
  if (boards.ROLE_RANK[role] < boards.ROLE_RANK[min]) {
    throw new HttpError(403, min === 'owner' ? 'Nur der Besitzer kann das ändern.' : min === 'commenter' ? 'Du darfst dieses Board nur ansehen.' : 'Du darfst dieses Board nicht bearbeiten.');
  }
  boards.guardArchive(req, board, archived);
  if (usage) {
    linkPolicy.touch(board, user, role);
    await boardCleanup.touch(board); // abgewartet, damit es vor dem Öffnen des Streams feststeht
  }
  return boards.assertFurther({ user, board, role }, opts);
}

// Teilnehmende verwalten: der Besitzer und, wenn er es erlaubt hat, Bearbeitende. Geprüft wird bei jeder Anfrage, auch das Abschalten wirkt sofort.
const requireManager = (req, id, opts) => requireRole(req, id, 'viewer', { ...opts, manage: true });

// Während der Moderation: Bearbeitungssperre bzw. gesperrte Elemente gelten auch für REST-Aufrufe
const checkModeration = boards.assertEditable;

// Hand heben und senken darf jede teilnehmende Person für sich, die Hände anderer senken nur Moderierende.
// data: { up } für die eigene Hand, { userId } für die einer anderen Person, { all: true } für alle
async function raiseHand(boardId, user, client, data) {
  const uid = String(user.id);
  const other = data.userId !== undefined && String(data.userId) !== uid;
  if (!other && data.all !== true) {
    auth.rateLimit('hand:' + uid, 60, 60000);
    return boards.setHand(boardId, uid, data.up === true);
  }
  const release = boards.hold(boardId, client);
  const b = await boards.load(boardId).finally(release);
  if (!b || client.ended || !boards.isFacilitator(b, uid, client.role)) throw new HttpError(403, 'Die Hände anderer können nur Moderierende senken.');
  if (data.all === true) boards.lowerHands(boardId, uid);
  else boards.setHand(boardId, String(data.userId), false, uid);
}

// Beiträge: Nur der Gast selbst erfährt, welche Notizen seine sind
// Für die Begrüßung: eigene Notizen und der Schlüssel für eigene Kennungen, siehe boards.ownId
const mineFor = (b, user, role) => ({
  ...(boards.isContributor(role) ? { mine: boards.ownedBy(b, user.id) } : {}),
  ...(boards.canComment(role) && !boards.canEdit(role) ? { idKey: boards.idKey(b.id, user.id) } : {}),
});

// Rolle aus einer Anfrage: „owner“ gibt es nur über PATCH …/members/:uid. Fehlt die Rolle oder ist sie unbekannt, gilt die Vorgabe der Administration.
const memberRole = async (role) => (accessRequests.ROLES.includes(role) ? role : (await settings.get()).collab.shareDefaultRole);

// Mitbesitzer ändert nur der Besitzer selbst. Beide Bedingungen stehen in der Abfrage: So gilt der Stand beim Schreiben, nicht der beim Prüfen.
const MAY_TOUCH = (user, uid) => `(m.role <> 'owner' OR ${user} OR EXISTS (SELECT 1 FROM boards o WHERE o.id = m.board_id AND o.owner_id = ${uid}))`;
async function assertNotCoOwner(board, user, uid) {
  if (boards.isMainOwner(board, user)) return;
  const m = await db.one('SELECT role FROM board_members WHERE board_id = $1 AND user_id = $2', [board.id, uid]);
  if (m && m.role === 'owner') throw new HttpError(403, 'Mitbesitzer ändert und entfernt nur der Besitzer selbst.');
}

// Verwaltet diese Person ($2) die Teilnehmenden des Boards ($1) in diesem Augenblick? Gegenstück zu boards.canManage, mit Sperre auf den
// Zeilen, von denen es abhängt: Ein gleichzeitiger Entzug ist entweder schon zu sehen, oder er wartet, bis die Sammeländerung fertig ist.
// Die Zeile des Boards reiht Sammeländerungen am selben Board auf. Sonst warteten zwei Personen, die sich gegenseitig ändern, endlos aufeinander.
async function managesNow(c, boardId, uid) {
  const b = (await c.query('SELECT owner_id, editors_manage, team_id, team_role, archived_at FROM boards WHERE id = $1 AND deleted_at IS NULL FOR NO KEY UPDATE', [boardId])).rows[0];
  const site = await adminRights.roleNow(c, uid);
  if (!b || !site) return {};
  const m = (await c.query('SELECT role FROM board_members WHERE board_id = $1 AND user_id = $2 FOR SHARE', [boardId, uid])).rows[0];
  const t = b.team_id && (await c.query('SELECT role FROM team_members WHERE team_id = $1 AND user_id = $2 FOR SHARE', [b.team_id, uid])).rows[0];
  const main = site === 'admin' || String(b.owner_id) === String(uid), role = boards.ownRole({ member_role: m?.role, team_member: !!t, team_role: b.team_role, workspace_role: await workspaceAccess.lockedRole(c, boardId, uid) });
  return { main, archived: !!b.archived_at, ok: main || role === 'owner' || (b.editors_manage && role === 'editor' && t?.role !== 'external') };
}

// Basisadresse für Links in E-Mails (fehlt sie, werden keine E-Mails verschickt)
const originOf = (req) => baseUrl(req).catch(() => null);

// Live-Werte aus dem Cache bevorzugen (noch nicht gespeicherte Änderungen)
function liveMeta(row, folders) {
  const c = boards.cache.get(row.id);
  return {
    // Den Namen des Teams und des Arbeitsbereichs erfährt nur, wer dazugehört oder das Board besitzt
    team: row.team_id && (row.team_member || row.role === 'owner') ? { id: String(row.team_id), name: row.team_name, role: row.team_role, member: !!row.team_member } : null,
    workspace: row.workspace && (row.workspace_role || row.role === 'owner') ? row.workspace : null,
    folders: folders ? folders.get(row.id) || [] : [],
    id: row.id,
    name: c ? c.name : row.name,
    createdAt: new Date(row.created_at).getTime(),
    updatedAt: new Date(c ? c.updatedAt : row.updated_at).getTime(),
    elementCount: c ? c.elements.size : Number(row.element_count),
    hasThumb: row.has_thumb,
    online: boards.isIncognito(c) ? null : boards.onlineCount(row.id), // Kommen und Gehen lässt sich sonst mitzählen
    linkAccess: row.link_access,
    role: row.role,
    mainOwner: !!row.main_owner,
    owner: row.owner_name ? { displayName: row.owner_display || row.owner_name } : null,
    memberCount: Number(row.member_count || 0),
    member: !!row.is_member,
    canCopy: boards.mayCopy(row, row.role),
    favorite: !!row.favorite,
    tags: row.tags,
    description: row.description,
    icon: row.icon,
    status: row.status,
    visitedAt: row.visited_at ? new Date(row.visited_at).getTime() : null,
    archived: !!row.archived_at,
    class: row.class,
  };
}

const LIST_COLUMNS = `${boardClasses.COLUMNS}, b.id, b.name, b.created_at, b.updated_at, b.link_access, b.copy_policy, (b.thumbnail IS NOT NULL) AS has_thumb,
  b.owner_id, b.team_id, b.team_role, t.name AS team_name, b.tags, b.archived_at, b.description, b.icon, b.status,
  (SELECT bv.visited_at FROM board_visits bv WHERE bv.board_id = b.id AND bv.user_id = $1) AS visited_at,
  EXISTS (SELECT 1 FROM board_favorites bf WHERE bf.board_id = b.id AND bf.user_id = $1) AS favorite,
  (SELECT count(*) FROM elements e WHERE e.board_id = b.id) AS element_count,
  (SELECT jsonb_build_object('id', w.id::text, 'name', w.name) FROM workspace_boards wb JOIN workspaces w ON w.id = wb.workspace_id WHERE wb.board_id = b.id) AS workspace,
  o.username AS owner_name, o.display_name AS owner_display`;

// Nach einem Besitzwechsel (Board-Dialog oder Administration): Protokoll, Aktivitätsverlauf und Benachrichtigung der neuen Person
async function ownerChanged(req, { boardId, boardName, target, actor, from, event }) {
  const who = actor.display_name || actor.username;
  const name = boards.cache.get(boardId)?.name || boardName;
  audit.log(req, event, { userId: target.id, actorId: actor.id, details: { board: boardId, from } });
  activity.record(boardId, { userId: String(actor.id), name: who, color: actor.color }, 'owner', null, { label: target.display_name || target.username });
  if (String(target.id) === String(actor.id)) return;
  await notify.boardEvent({
    target, actor, kind: 'board_owner', boardId, boardName: name, excerpt: name, origin: await originOf(req),
    mailText: {
      subject: `${who} hat dir das Board „${name}“ übertragen`, title: 'Du bist jetzt Besitzer eines Boards',
      lines: [`${who} hat dir das Board „${name}“ übertragen. Du verwaltest jetzt Freigaben, Team und Gastlinks.`, 'Die bisherige Besitzerin bzw. der bisherige Besitzer bleibt mit der Rolle „Bearbeiten“ Mitglied.'],
    },
  });
}

function register(r) {
  r.route('GET', '/api/boards', async (req, res) => {
    const u = await auth.requireUser(req);
    // Ordnerzuordnung: persönliche Ordner und Ordner der eigenen Teams
    const fb = (await db.query(
      `SELECT fb.board_id, fb.folder_id FROM folder_boards fb JOIN folders f ON f.id = fb.folder_id
        WHERE f.user_id = $1 OR f.team_id IN (SELECT team_id FROM team_members WHERE user_id = $1)`, [u.id])).rows;
    const folders = new Map();
    for (const r of fb) folders.set(r.board_id, [...(folders.get(r.board_id) || []), String(r.folder_id)]);
    const owned = (await db.query(
      `SELECT ${LIST_COLUMNS}, (SELECT count(*) FROM board_members bm WHERE bm.board_id = b.id) AS member_count, 'owner' AS role, true AS main_owner, wa.role AS workspace_role, (tm.user_id IS NOT NULL) AS team_member FROM boards b
         LEFT JOIN users o ON o.id = b.owner_id LEFT JOIN teams t ON t.id = b.team_id
         LEFT JOIN team_members tm ON tm.team_id = b.team_id AND tm.user_id = $1
         ${workspaceAccess.join('b', '$1')}
        WHERE b.owner_id = $1 AND b.deleted_at IS NULL`, [u.id])).rows;
    // Wer vor dieser Person verborgen ist (lib/externals.js), zählt auch nicht mit
    const shared = (await db.query(
      `SELECT ${LIST_COLUMNS}, (SELECT count(*) FROM board_members bm WHERE bm.board_id = b.id AND ($2 OR m.role = 'owner' OR bm.user_id <> ALL($3::bigint[]))) AS member_count, m.role AS member_role, wa.role AS workspace_role, (tm.user_id IS NOT NULL) AS team_member,
              (m.user_id IS NOT NULL) AS is_member, ${boards.linkOpen('b', '$1')} AS link_open
         FROM boards b
         LEFT JOIN users o ON o.id = b.owner_id
         LEFT JOIN teams t ON t.id = b.team_id
         LEFT JOIN board_members m ON m.board_id = b.id AND m.user_id = $1
         LEFT JOIN team_members tm ON tm.team_id = b.team_id AND tm.user_id = $1
         LEFT JOIN board_visits v ON v.board_id = b.id AND v.user_id = $1
         ${workspaceAccess.join('b', '$1')}
        WHERE b.owner_id IS DISTINCT FROM $1 AND b.deleted_at IS NULL
          AND (m.user_id IS NOT NULL OR tm.user_id IS NOT NULL OR wa.role IS NOT NULL OR (v.user_id IS NOT NULL AND ${boards.linkOpen('b', '$1')})
               -- Die Administration öffnet jedes Board und findet ihre Favoriten hier wieder
               OR ($2 AND EXISTS (SELECT 1 FROM board_favorites bf WHERE bf.board_id = b.id AND bf.user_id = $1)))`, [u.id, u.role === 'admin', [...await externals.hiddenFrom(u.id)]])).rows;
    // Admins sehen fremde Boards hier nur als geteilt (nicht als eigene), mit ihrer eigentlichen Rolle
    const asUser = { ...u, role: 'user' };
    json(res, 200, {
      owned: owned.map((b) => liveMeta(b, folders)),
      shared: shared.map((b) => liveMeta({ ...b, role: boards.roleFor(b, asUser) || 'viewer' }, folders)),
      teams: await teams.listMine(u),
      workspaces: await workspaces.listMine(u),
      folderList: await teams.listFolders(u),
      prefs: await dashPrefs.load(u),
      classes: await boardClasses.publicList(),
    });
  });

  // Aktivitätsfeed der Startseite, siehe lib/feed.js
  r.route('GET', '/api/feed', async (req, res, { url }) => {
    const u = await auth.requireUser(req);
    auth.rateLimit('feed:' + u.id, 120, 60000);
    json(res, 200, await feed(u, url.searchParams.get('tz')));
  });

  // Eigene Boards, die bald aufgeräumt werden. Behalten: Sammelaktion „keep“. opened=1: Die Person sieht die Liste gerade, nicht nur ihre Zahl.
  r.route('GET', '/api/cleanup/mine', async (req, res, { url }) => {
    const u = await auth.requireUser(req);
    auth.rateLimit('cleanup-mine:' + u.id, 120, 60000);
    json(res, 200, await boardCleanup.mine(u, url.searchParams.get('opened') === '1'));
  });

  // Karten oder Liste, Sortierung: nur für einen selbst
  r.route('PUT', '/api/me/dashboard', async (req, res) => {
    const u = await auth.requireUser(req);
    auth.rateLimit('dash-prefs:' + u.id, 120, 60000);
    json(res, 200, await dashPrefs.save(u, await readJson(req, 4096)));
  });

  // Mehrere Boards auf einmal, siehe lib/board-bulk.js
  r.route('POST', '/api/boards/bulk', async (req, res) => {
    const u = await auth.requireUser(req);
    const body = await readJson(req, 64 * 1024);
    auth.rateLimit('board-bulk:' + u.id, 1500, 10 * 60000, Array.isArray(body.ids) ? Math.min(Math.max(body.ids.length, 1), boardBulk.MAX) : 1);
    try {
      json(res, 200, await boardBulk.run(req, u, body, await originOf(req)));
    } catch (e) {
      if (e.status && !(e instanceof HttpError)) throw new HttpError(e.status, e.message, e.code);
      throw e;
    }
  });

  // Karten aus einer Datei: Die Nummer einer Person gilt nur, wenn hier das Konto dieses Namens sie trägt. Aus einer anderen Installation
  // gehörte sie sonst jemand Fremdem. Der Name bleibt in jedem Fall. Es zählen nur Personen, die man aus Teams, Arbeitsbereichen oder von Boards kennt: Sonst
  // verriete die Antwort, welche Nummer zu welchem Namen gehört.
  async function ownPeople(elements, me) {
    const cards = elements.filter((e) => e && e.type === 'card'), co = (e) => (Array.isArray(e.coAssignees) ? e.coAssignees : []).filter((p) => p && typeof p === 'object');
    const given = (v) => (/^\d{1,18}$/.test(String(v ?? '')) ? [String(v)] : []);
    const ids = [...new Set(cards.flatMap((e) => [...given(e.assigneeId), ...co(e).flatMap((p) => given(p.id))]))];
    if (!ids.length) return;
    const hidden = await externals.hiddenFrom(me);
    const rows = (await db.query(
      `SELECT u.id::text AS id, u.username, u.display_name FROM users u
        WHERE u.id = ANY($1::bigint[]) AND (u.id = $2
              OR EXISTS (SELECT 1 FROM team_members a JOIN team_members t ON t.team_id = a.team_id WHERE a.user_id = $2 AND t.user_id = u.id AND ${externals.knows('a', 't')})
              OR EXISTS (SELECT 1 FROM workspace_grants a JOIN workspace_members t ON t.workspace_id = a.workspace_id WHERE a.user_id = $2 AND t.user_id = u.id)
              OR EXISTS (SELECT 1 FROM boards b WHERE b.deleted_at IS NULL
                          AND (b.owner_id = $2 OR EXISTS (SELECT 1 FROM board_members m WHERE m.board_id = b.id AND m.user_id = $2))
                          AND (b.owner_id = u.id OR EXISTS (SELECT 1 FROM board_members m WHERE m.board_id = b.id AND m.user_id = u.id))))`, [ids, me])).rows.filter((x) => !hidden.has(x.id));
    const names = new Map(rows.map((u) => [u.id, [u.display_name, u.username].filter(Boolean).map((n) => n.trim().toLowerCase())]));
    const fits = (id, name) => !!names.get(String(id))?.includes(String(name || '').trim().toLowerCase());
    for (const e of cards) {
      if (e.assigneeId !== undefined && !fits(e.assigneeId, e.assignee)) delete e.assigneeId;
      for (const p of co(e)) if (p.id !== undefined && !fits(p.id, p.name)) delete p.id;
    }
  }

  const spoken = (x) => ({ ...x, reason: i18n.tr(x.reason) }); // Grund einer Ablehnung in der Sprache der Person

  r.route('POST', '/api/boards', async (req, res) => {
    const u = await auth.requireUser(req);
    auth.rateLimit('board-create:' + u.id, 300, 10 * 60000);
    const body = await readJson(req, MAX_BODY, { steady: true, patient: true, weight: WEIGHT.large });
    const elements = Array.isArray(body.elements) ? body.elements : [];
    if (elements.length > MAX_ELEMENTS) throw new HttpError(413, 'Ein Board darf beim Anlegen höchstens 100.000 Elemente enthalten.');
    // Bilder aus Importen ebenfalls prüfen; abgelehnte werden nicht übernommen
    const { kept, rejected } = await uploads.sortOut(elements, { req, userId: u.id, kind: 'Import' });
    await ownPeople(kept, u.id);
    // Was nicht mitkommt, zählt die Antwort: Nichts verschwindet still
    const skipped = { files: 0, attachments: 0, invalid: 0, tooLarge: 0, config: boardConfig.skipped(body) };
    // Ältere Dateien nennen ihre Herkunft nicht
    const from = typeof body.source === 'string' ? body.source : null, origin = await originOf(req);
    const id = await boards.create({ name: body.name, ownerId: u.id, linksFrom: from, origin, elements: kept, config: boardConfig.forCopy(body), about: boardInfo.forCopy(body), skipped, startView: body.startView, notes: body.boardNotes ? { text: body.boardNotes.text, runs: body.boardNotes.runs, from, origin } : null });
    json(res, 201, { id, rejected: rejected.map(spoken), skipped });
  });

  r.route('GET', '/api/boards/:id', async (req, res, { params }) => {
    const { board, role, user } = await requireRole(req, params.id, 'viewer', { guests: true });
    const owner = board.owner_id ? await db.one('SELECT username, display_name FROM users WHERE id = $1', [board.owner_id]) : null;
    const thumb = await db.one(`SELECT (b.thumbnail IS NOT NULL) AS has, b.tags, b.archived_at, b.description, b.icon, b.status, ${boardClasses.COLUMNS},
      EXISTS (SELECT 1 FROM board_favorites WHERE board_id = $1 AND user_id = $2) AS favorite FROM boards b WHERE b.id = $1`, [board.id, user.id]);
    const team = board.team_id && (board.team_member || role === 'owner') ? await db.one('SELECT id, name FROM teams WHERE id = $1', [board.team_id]) : null;
    const s = (await settings.get()).collab;
    json(res, 200, {
      id: board.id, name: board.name, role, linkAccess: board.link_access, guest: user.role === 'guest',
      owner: owner ? { displayName: owner.display_name || owner.username } : null,
      hasThumb: !!(thumb && thumb.has),
      archived: board.archived,
      archivedAt: thumb?.archived_at ? new Date(thumb.archived_at).getTime() : null,
      tags: thumb?.tags || [],
      description: thumb?.description || '', icon: thumb?.icon || '', status: thumb?.status || null,
      favorite: !!thumb?.favorite, class: thumb?.class || null,
      mailEnabled: s.mentionEmails && await settings.mailConfigured(),
      // mine: selbst dabei, der Zugriff besteht also auch ohne persönliche Einladung. steers: darf die Rolle des Teams ändern (teams.requireMember)
      team: team ? { id: String(team.id), name: team.name, role: board.team_role, mine: !!board.team_member, steers: user.role === 'admin' || (!!board.team_member && !board.team_external) } : null,
      inWorkspace: !!board.workspace_role,
      workspace: board.workspace_role || role === 'owner' ? await db.one('SELECT w.id::text AS id, w.name FROM workspace_boards wb JOIN workspaces w ON w.id = wb.workspace_id WHERE wb.board_id = $1', [board.id]) || null : null,
      mainOwner: boards.isMainOwner(board, user), canManage: boards.canManage(board, user, role), canCopy: boards.mayCopy(board, role), needsPassword: board.needs_password,
      features: { chat: s.chat, files: s.files, media: s.files && s.media, mediaMaxMb: s.mediaMaxMb, voiceMaxSeconds: s.voiceComments && user.role !== 'guest' ? s.voiceMaxSeconds : 0, guestLinks: s.guestLinks, guestMaxDays: s.guestMaxDays, guestContributions: s.guestContributions, guestNoteLimit: s.guestNoteLimit, guestCommentImages: s.guestCommentImages, recordings: s.recordings, recordingMaxMinutes: s.recordingMaxMinutes, recordingCameraMb: recordings.cameraOn(s) ? recordings.cameraMb(s) : 0,
        conference: s.conference, linkPreviews: s.linkPreviews && user.role !== 'guest' && boards.canEdit(role), urlImports: s.urlImports && user.role !== 'guest' && boards.canEdit(role), cloudFiles: user.role !== 'guest' && boards.canEdit(role) && await cloudFiles.enabled(), imageSearch: user.role !== 'guest' && boards.canEdit(role) && await imageSearch.enabled(), ai: await ai.offered(board, user, role), ownShapes: s.ownShapes && user.role !== 'guest' && boards.canEdit(role), embedHosts: EmbedHosts.parseList(s.embedHosts).hosts },
    });
  });

  // Personen mit Bezug zum Board (für @Erwähnungen und das Zuweisen von Kommentaren)
  r.route('GET', '/api/boards/:id/people', async (req, res, { params, url }) => {
    const { board, user, role } = await requireRole(req, params.id, 'commenter', { guests: true });
    let people = await notify.boardPeopleFor(board.id, user.id);
    const assignable = !!url.searchParams.get('assignable');
    // Rollen brauchen nur, wer Prüfungen anfordern darf; Gäste und Kommentierende sehen sie auch sonst nicht
    if (url.searchParams.get('roles') && !boards.canEdit(role)) throw new HttpError(403, 'Du darfst dieses Board nur ansehen.');
    // Für Aufgaben: nur, wer den Kommentar auch erledigen darf. Für Prüfungen: alle mit ihrer Rolle
    if (assignable || url.searchParams.get('roles')) {
      const kept = [];
      for (let i = 0; i < people.length; i += 25) {
        const part = await Promise.all(people.slice(i, i + 25).map(async (p) => {
          const target = await db.one('SELECT * FROM users WHERE id = $1', [p.id]);
          const role = target && (await boards.access(board.id, target)).role;
          return assignable ? (boards.canResolve(role) ? p : null) : { ...p, role };
        }));
        kept.push(...part.filter(Boolean));
      }
      people = kept;
    }
    // Gästen keine Anmeldenamen verraten – Erwähnen geht auch über den Anzeigenamen
    json(res, 200, { people: user.role === 'guest' ? people.map(({ username, ...p }) => p) : people });
  });

  // Aktivitätsverlauf (neueste zuerst); lastVisit: vorheriger Besuch der anfragenden Person
  r.route('GET', '/api/boards/:id/activity', async (req, res, { params, url }) => {
    const { board, user, role } = await requireRole(req, params.id, 'viewer', { guests: true });
    const items = await activity.list(board.id, { before: url.searchParams.get('before'), limit: url.searchParams.get('limit') });
    await deletedElements.blankConcealed(board.id, items, String(user.id), role);
    // Wer gehandelt hat, steht mit Namen da. Die Kennung brauchen Gäste nur, um sich selbst zu erkennen.
    if (user.role === 'guest') for (const i of items) if (i.userId !== String(user.id)) i.userId = null;
    const back = await deletedElements.restorable(board.id, items.filter((i) => i.kind === 'deleted').map((i) => i.elementId), String(user.id), role);
    // Mehrmals gelöscht: Der Knopf steht nur am neuesten Eintrag
    for (const i of items) if (i.kind === 'deleted' && back.delete(i.elementId)) i.restorable = true;
    json(res, 200, { items, me: String(user.id) });
  });

  // Gelöschtes Element an seine alte Stelle zurückholen (aus dem Aktivitätsverlauf)
  r.route('POST', '/api/boards/:id/deleted/:eid/restore', async (req, res, { params }) => {
    const { board, user, role } = await requireRole(req, params.id, 'editor', { guests: true });
    auth.rateLimit('restore-element:' + user.id, 120, 60000);
    json(res, 200, await deletedElements.restore(board.id, params.eid, { uid: String(user.id), role, user: { name: user.display_name || user.username, color: user.color, clientId: null } }));
  });

  r.route('PATCH', '/api/boards/:id', async (req, res, { params }) => {
    await auth.requireUser(req); // vor dem Körper; welches Recht nötig ist, hängt von ihm ab
    const body = await readJson(req);
    const rights = body.editorsManage !== undefined || body.copyPolicy !== undefined || body.aiOff !== undefined;
    const link = body.linkAccess !== undefined || body.linkPassword !== undefined;
    const needOwner = link || rights || body.teamId !== undefined;
    // Freigaben entziehen geht auch auf archivierten Boards, sonst nichts: Unbekannte und weitere Felder sperren die Ausnahme
    const withdraws = needOwner && Object.keys(body).every((k) => (k === 'linkAccess' && body[k] === 'private') || (k === 'teamId' && !body[k]) || (k === 'teamRole' && body.teamId !== undefined));
    const { board, user, role } = await requireRole(req, params.id, needOwner ? 'owner' : 'editor', { archived: withdraws });
    if (body.linkAccess !== undefined && !['private', 'view', 'comment', 'edit'].includes(body.linkAccess)) throw new HttpError(400, 'Ungültiger Zugriff.');
    if (body.editorsManage !== undefined && typeof body.editorsManage !== 'boolean') throw new HttpError(400, 'Ungültige Einstellung.');
    if (body.aiOff !== undefined && typeof body.aiOff !== 'boolean') throw new HttpError(400, 'Ungültige Einstellung.');
    if (body.copyPolicy !== undefined && !['all', 'editors', 'owner'].includes(body.copyPolicy)) throw new HttpError(400, 'Ungültige Einstellung.');
    if (body.copyPolicy !== undefined && body.copyPolicy !== 'owner') await boardClasses.assertAllows(board.id, 'copy');
    const info = boardInfo.change(body);
    if (typeof body.name === 'string' || info) await checkModeration(board.id, user, role);
    if (typeof body.name === 'string') await boards.rename(board.id, body.name);
    if (info) await boardInfo.save(board.id, info);
    if (body.teamId !== undefined) {
      try {
        await teams.assignBoard(board.id, user, body.teamId ? String(body.teamId) : null, body.teamRole, await originOf(req));
      } catch (e) {
        if (e.status) throw new HttpError(e.status, e.message);
        throw e;
      }
    }
    if (link) {
      await linkPasswords.setBoard(board, { access: body.linkAccess, password: body.linkPassword });
      if (body.linkAccess !== undefined) boards.setLinkAccess(board.id, body.linkAccess);
      if (body.linkPassword !== undefined) audit.log(req, body.linkPassword === null ? 'link_password_removed' : 'link_password_set', { userId: user.id, details: { board: board.id } });
      // Verbundene Nutzer mit Link-Zugriff neu verbinden lassen
      await boards.kickChanged(board.id);
    }
    if (rights) {
      const now = await db.one('UPDATE boards SET editors_manage = COALESCE($2, editors_manage), copy_policy = COALESCE($3, copy_policy), ai_off = COALESCE($4, ai_off) WHERE id = $1 RETURNING editors_manage, copy_policy, ai_off',
        [board.id, body.editorsManage ?? null, body.copyPolicy ?? null, body.aiOff ?? null]);
      audit.log(req, 'board_rights_changed', { userId: user.id, details: { board: board.id, editorsManage: now.editors_manage, copyPolicy: now.copy_policy, aiOff: now.ai_off } });
      syncedWatch.touched(board.id, true); // Kopien auf anderen Boards: Exportieren und Lösen gehen sofort nicht mehr
      // Der Server prüft ohnehin jede Anfrage; offene Seiten passen damit auch ihre Menüs an
      boards.broadcast(board.id, { type: 'rights' });
    }
    json(res, 200, { ok: true });
  });

  /* ---------------- Vertraulichkeitsstufe ---------------- */

  // Stufen zur Auswahl für Besitzer; lower: Darf die Person dieses Board auch herabstufen?
  r.route('GET', '/api/boards/:id/class', async (req, res, { params }) => {
    const { board, user } = await requireRole(req, params.id, 'owner');
    const current = (await db.one(`SELECT ${boardClasses.COLUMNS} FROM boards b WHERE b.id = $1`, [board.id]))?.class;
    json(res, 200, { classes: await boardClasses.publicList(), current: current?.id || null, lower: await boardClasses.mayLower(board, user) });
  });

  // Auch auf archivierten Boards: Ihr Inhalt bleibt lesbar und damit schutzbedürftig
  r.route('PUT', '/api/boards/:id/class', async (req, res, { params }) => {
    const { board, user } = await requireRole(req, params.id, 'owner', { archived: true });
    auth.rateLimit('board-class:' + user.id, 200, 10 * 60000);
    const { classId } = await readJson(req, 4096);
    if (classId === undefined) throw new HttpError(400, 'Es gibt nichts zu ändern.');
    await boardClasses.setClass(req, board, user, classId);
    json(res, 200, { ok: true });
  });

  /* ---------------- Neuigkeiten ---------------- */

  r.route('GET', '/api/boards/:id/news', async (req, res, { params }) => {
    const { board, user, role } = await requireRole(req, params.id, 'viewer');
    auth.rateLimit('news-read:' + user.id, 300, 60000);
    json(res, 200, { ...(await boardNews.timeline(board, user, role)), mayPost: boardNews.mayPost(board, user, role), ...(await boardFollows.get(board.id, user.id)) });
  });

  r.route('POST', '/api/boards/:id/news', async (req, res, { params }) => {
    // Über einen Link allein reicht es nicht, um allen Abonnierenden eine Meldung zu schicken
    const { board, user } = await requireRole(req, params.id, 'editor', { also: (x) => {
      if (!boardNews.mayPost(x.board, x.user, x.role)) throw new HttpError(403, 'Statusmeldungen schreiben nur Mitglieder des Boards.');
    } });
    auth.rateLimit('news:' + user.id, 20, 60 * 60000);
    const text = (await readJson(req, 64 * 1024)).text;
    json(res, 201, { id: await boardNews.post(board, user, text, await originOf(req)) });
  });

  r.route('DELETE', '/api/boards/:id/news/:nid', async (req, res, { params }) => {
    // Eigenes zurücknehmen geht auch mit weniger Rechten und auf archivierten Boards; wem was gehört, prüft remove
    const { board, user, role } = await requireRole(req, params.id, 'viewer', { archived: true });
    await boardNews.remove(board, user, role, params.nid);
    json(res, 200, { ok: true });
  });

  // Kennwort der Link-Freigabe bzw. des Gastlinks eingeben
  r.route('POST', '/api/boards/:id/unlock', async (req, res, { params }) => {
    const user = await auth.requireUser(req, { guests: true });
    const { board, role } = await boards.access(params.id, user);
    if (!board) throw new HttpError(404, 'Board nicht gefunden.');
    if (!board.needs_password) throw role ? new HttpError(409, 'Für diesen Zugang ist kein Kennwort nötig.') : new HttpError(403, 'Du hast keinen Zugriff auf dieses Board.');
    await linkPasswords.unlock(board, user, (await readJson(req, 16 * 1024)).password, limitIp(req));
    // Ein schon offenes Board (Mitglied mit weniger Rechten als der Link) verbindet sich mit der neuen Rolle
    boards.kickUser(board.id, user.id);
    json(res, 200, { ok: true });
  });

  // Löschen legt das Board in den Papierkorb; endgültig entfernt es erst der Papierkorb (oder die Frist)
  r.route('DELETE', '/api/boards/:id', async (req, res, { params }) => {
    const { board, user } = await requireRole(req, params.id, 'owner', { archived: true });
    boards.assertMainOwner(board, user);
    if (!(await boards.trash(params.id, user.id, user.role === 'admin' ? null : user.id))) throw new HttpError(404, 'Board nicht gefunden.');
    audit.log(req, 'board_trashed', { userId: user.id, details: { board: params.id } });
    json(res, 200, { ok: true, trashDays: (await settings.get()).collab.trashDays });
  });

  /* ---------------- Favoriten, Schlagwörter, Archiv ---------------- */

  // Persönlich: Niemand sonst erfährt davon, und das Board ändert sich nicht
  r.route('PUT', '/api/boards/:id/favorite', async (req, res, { params }) => {
    const { board, user } = await requireRole(req, params.id, 'viewer', { archived: true });
    await db.query('INSERT INTO board_favorites (user_id, board_id) VALUES ($1, $2) ON CONFLICT DO NOTHING', [user.id, board.id]);
    json(res, 200, { ok: true, favorite: true });
  });

  r.route('DELETE', '/api/boards/:id/favorite', async (req, res, { params }) => {
    const { board, user } = await requireRole(req, params.id, 'viewer', { archived: true });
    await db.query('DELETE FROM board_favorites WHERE user_id = $1 AND board_id = $2', [user.id, board.id]);
    json(res, 200, { ok: true, favorite: false });
  });

  r.route('PUT', '/api/boards/:id/tags', async (req, res, { params }) => {
    const { board, user, role } = await requireRole(req, params.id, 'editor');
    const { tags } = await readJson(req);
    await checkModeration(board.id, user, role); // zuletzt: Die Sperre kann eben begonnen haben
    json(res, 200, { tags: await boards.setTags(board.id, tags) });
  });

  const archive = (on) => async (req, res, { params }) => {
    const { board, user } = await requireRole(req, params.id, 'owner', { archived: true });
    await boardBulk.setArchived(req, user, board.id, on);
    json(res, 200, { ok: true, archived: on });
  };
  r.route('POST', '/api/boards/:id/archive', archive(true));
  r.route('DELETE', '/api/boards/:id/archive', archive(false));

  // Inhalt als JSON-Datei, wie der Export auf dem Board: nur was diese Person dort sieht, und nur, wenn sie kopieren darf
  r.route('GET', '/api/boards/:id/export', async (req, res, { params }) => {
    const { board, user, role } = await requireRole(req, params.id, 'viewer', { copy: true });
    if (user.role === 'guest') throw new HttpError(403, 'Als Gast hast du darauf keinen Zugriff.', 'guest');
    auth.rateLimit('board-export:' + user.id, 200, 10 * 60000);
    const loaded = boards.cache.has(board.id), b = await boards.load(board.id);
    if (!b) throw new HttpError(404, 'Board nicht gefunden.');
    const elements = [...b.elements.values()].filter((el) => boards.canSeeElement(b, el, String(user.id), role)).map((el) => docBody.pack(ElementForm.tidy(boards.redactEl(el, String(user.id))))).map((el) => (el.type === 'doc' ? { ...el, body: docBody.plain(el), docRev: undefined, docRef: undefined } : el));
    const start = boards.startViewFor(b, b.session.startView, String(user.id), role), shared = boardConfig.forCopy(b.session), name = b.name;
    const about = await db.one('SELECT description, icon FROM boards WHERE id = $1', [board.id]), notes = await boardNotes.get(board.id);
    const data = { format: 'vibeboard', version: 1, name, exportedAt: new Date().toISOString(), ...boardInfo.forCopy(about), elements, ...shared,
      ...(start ? { startView: start } : {}), ...(notes.text ? { boardNotes: { text: notes.text, runs: notes.runs } } : {}) };
    // Wie sourceOf in public/js/json-file.js: Die Kennung steht nur darin, wenn ein Link sie ohnehin nennt
    const links = (...runs) => runs.some((x) => x && JSON.stringify(x).includes(`/board/${board.id}#el=`));
    data.source = elements.some((e) => links(e.runs, e.body?.runs)) || links(notes.runs) ? board.id : '';
    json(res, 200, data);
    if (!loaded) boards.release(board.id);
  });

  /* ---------------- Papierkorb (nur eigene Boards) ---------------- */

  const trashed = async (req, id) => {
    const u = await auth.requireUser(req);
    if (!boards.validId(id)) throw new HttpError(404, 'Nicht im Papierkorb.');
    const row = await db.one('SELECT id, owner_id FROM boards WHERE id = $1 AND deleted_at IS NOT NULL', [id]);
    if (!row || (String(row.owner_id) !== String(u.id) && u.role !== 'admin')) throw new HttpError(404, 'Nicht im Papierkorb.');
    // Fürs Protokoll: Handelt die Administration, betrifft es trotzdem die besitzende Person
    return String(row.owner_id) === String(u.id) ? { userId: u.id } : { userId: row.owner_id, actorId: u.id };
  };

  r.route('GET', '/api/trash', async (req, res) => {
    const u = await auth.requireUser(req);
    const days = (await settings.get()).collab.trashDays;
    const rows = (await db.query(
      `SELECT b.id, b.name, b.deleted_at, (b.thumbnail IS NOT NULL) AS has_thumb, board_kept(b.id) AS kept,
              (SELECT count(*) FROM elements e WHERE e.board_id = b.id)::int AS element_count
         FROM boards b WHERE b.owner_id = $1 AND b.deleted_at IS NOT NULL ORDER BY b.deleted_at DESC`, [u.id])).rows;
    json(res, 200, {
      days,
      boards: rows.map((b) => ({
        id: b.id, name: b.name, deletedAt: new Date(b.deleted_at).getTime(), elementCount: b.element_count, hasThumb: b.has_thumb,
        // Unter Aufbewahrung endet die Frist nicht. Den Grund erfährt hier niemand.
        purgeAt: b.kept ? null : new Date(b.deleted_at).getTime() + days * 86400000,
      })),
    });
  });

  // Vorschaubild gelöschter Boards: Die normale Route gilt nur für Boards außerhalb des Papierkorbs
  r.route('GET', '/api/trash/:id/thumb', async (req, res, { params }) => {
    await trashed(req, params.id);
    const row = await db.one('SELECT thumbnail FROM boards WHERE id = $1', [params.id]);
    if (!row || !row.thumbnail) throw new HttpError(404, 'Kein Vorschaubild');
    sendPrivate(req, res, row.thumbnail, { 'Content-Type': 'image/png' });
  });

  r.route('POST', '/api/trash/:id/restore', async (req, res, { params }) => {
    const who = await trashed(req, params.id);
    if (!(await boards.untrash(params.id))) throw new HttpError(404, 'Nicht im Papierkorb.'); // eben endgültig gelöscht
    audit.log(req, 'board_restored_trash', { ...who, details: { board: params.id } });
    // Im Papierkorb behielt es seinen Platz im Arbeitsbereich: Dessen Mitglieder haben wieder Zugriff, das soll die Person erfahren
    const at = await db.one('SELECT w.name FROM workspace_boards wb JOIN workspaces w ON w.id = wb.workspace_id WHERE wb.board_id = $1', [params.id]);
    json(res, 200, { ok: true, workspace: at?.name || null });
  });

  r.route('DELETE', '/api/trash/:id', async (req, res, { params }) => {
    const who = await trashed(req, params.id);
    if (!(await boards.remove(params.id, { trashed: 0 }))) throw new HttpError(404, 'Nicht im Papierkorb.'); // eben zurückgeholt
    audit.log(req, 'board_deleted', { ...who, details: { board: params.id } });
    json(res, 200, { ok: true });
  });

  /* ---------------- Meine Aufgaben (Karten über alle Boards) ---------------- */

  // Suche in den Inhalten aller zugänglichen Boards (Übersicht)
  r.route('GET', '/api/search', async (req, res, { url }) => {
    const u = await auth.requireUser(req);
    auth.rateLimit('search:' + u.id, 120, 60000);
    json(res, 200, await search.search(u, url.searchParams.get('q'), res, { names: url.searchParams.get('names') === '1' }));
  });

  r.route('GET', '/api/tasks', async (req, res) => {
    const u = await auth.requireUser(req);
    auth.rateLimit('tasks:' + u.id, 120, 60000);
    const names = [...new Set([u.display_name, u.username].filter(Boolean).map((n) => n.trim().toLowerCase()))];
    // Zuerst nur Kennungen, offene nach Fälligkeit, erledigte mit den spätesten zuerst. Die Inhalte folgen in Stücken, siehe takeVisible.
    // Hinweis: Karten-Zuständigkeiten sind Freitext; bei gleichen Namen erscheinen Karten bei allen Gleichnamigen
    const found = (await db.query(
      `SELECT x.* FROM (
       SELECT b.id AS board_id, b.name AS board_name, b.owner_id, m.role AS member_role, e.id,
              CASE WHEN e.data->>'type' = 'comment' THEN COALESCE(e.data->>'resolved', '') = 'true' ELSE lower(btrim(COALESCE(e.data->>'status', ''))) = ANY($4::text[]) END AS done,
              substring(CASE WHEN e.data->>'type' = 'comment' THEN e.data->'task'->>'due' ELSE e.data->>'due' END FROM '^[0-9]{4}-[0-9]{2}-[0-9]{2}$') AS due
         FROM elements e
         JOIN boards b ON b.id = e.board_id
         LEFT JOIN board_members m ON m.board_id = b.id AND m.user_id = $1
         LEFT JOIN board_visits v ON v.board_id = b.id AND v.user_id = $1
        WHERE b.deleted_at IS NULL AND b.archived_at IS NULL AND ((e.data->>'type' = 'card' AND (e.data->>'assigneeId' = $3 OR (NOT e.data ? 'assigneeId' AND lower(btrim(e.data->>'assignee')) = ANY($2::text[]))
                OR EXISTS (SELECT 1 FROM jsonb_array_elements(CASE jsonb_typeof(e.data->'coAssignees') WHEN 'array' THEN e.data->'coAssignees' ELSE '[]' END) c
                            WHERE c->>'id' = $3 OR (NOT c ? 'id' AND lower(btrim(c->>'name')) = ANY($2::text[])))))
            OR (e.data->>'type' = 'comment' AND e.data->'task'->>'assigneeId' = $3))
          AND (b.owner_id = $1 OR m.user_id IS NOT NULL OR (v.user_id IS NOT NULL AND ${boards.linkOpen('b', '$1')})
               OR b.team_id IN (SELECT team_id FROM team_members WHERE user_id = $1) OR ${workspaceAccess.reaches('b', '$1')})
          AND (NOT e.data ? 'priv' OR e.data->>'priv' = $3)
        ) x ORDER BY x.done, CASE WHEN NOT x.done THEN x.due END COLLATE "C" NULLS LAST, CASE WHEN x.done THEN x.due END COLLATE "C" DESC NULLS LAST,
                     x.board_id COLLATE "C", x.id COLLATE "C"`, [u.id, names, String(u.id), CardStatus.WORDS])).rows;
    const read = async (part) => {
      // Vom Kommentar zählt nur der erste Beitrag, von der Karte alles bis auf die Beschreibung
      const data = new Map((await db.query(
        `SELECT board_id, id, CASE WHEN data->>'type' = 'comment' THEN jsonb_set(data, '{thread}', jsonb_build_array(data->'thread'->0)) ELSE data - 'description' END AS data
           FROM elements WHERE (board_id, id) IN (SELECT * FROM unnest($1::text[], $2::text[]))`, [part.map((r) => r.board_id), part.map((r) => r.id)])).rows.map((e) => [`${e.board_id}|${e.id}`, e.data]));
      const rows = part.map((r) => ({ ...r, data: data.get(`${r.board_id}|${r.id}`) })).filter((r) => r.data);
      // Verborgenes auf den betroffenen Boards, auch auf solchen, die gerade nicht im Speicher sind
      const seesAll = (r) => String(r.owner_id) === String(u.id) || r.member_role === 'owner' || u.role === 'admin';
      const cold = new Map();
      for (const r of rows) if (!seesAll(r) && !boards.cache.has(r.board_id)) cold.set(r.board_id, [...(cold.get(r.board_id) || []), { ...r.data, id: r.id }]);
      const covered = await concealedAmong(await areasOf([...cold.keys()]), cold);
      // Wer moderiert, sieht Verborgenes, braucht dafür aber weiterhin das Recht zu bearbeiten
      const led = [...new Set(rows.filter((r) => !seesAll(r) && boards.cache.get(r.board_id)?.session.moderation?.facilitators?.includes(String(u.id))).map((r) => r.board_id))];
      const roles = new Map((led.length ? await boards.accessMany(led, u) : []).map((x) => [x.board.id, x.role]));
      const isConcealed = (r, live) => {
        if (seesAll(r)) return false;
        if (live) return boards.concealedOf(live).has(r.id) && !boards.isFacilitator(live, u.id, roles.get(r.board_id));
        return cold.has(r.board_id) ? !!covered.get(r.board_id)?.has(r.id) : true; // eben erst aus dem Speicher genommen: beim nächsten Abruf
      };
      return rows.map((r) => {
        // Noch nicht gespeicherte Änderungen aus dem Arbeitsspeicher bevorzugen
        const live = boards.cache.get(r.board_id);
        const d = live ? live.elements.get(r.id) : r.data;
        // Elemente in verborgenen Bereichen erscheinen erst nach dem Aufdecken
        if (d && isConcealed(r, live)) return null;
        // Zugewiesene Kommentare: Text des ersten Beitrags als Titel, „Erledigt“ = Kommentar erledigt
        if (d && d.type === 'comment') {
          if (!d.task || d.task.assigneeId !== String(u.id)) return null;
          const first = (d.thread || [])[0];
          return {
            boardId: r.board_id, boardName: live ? live.name : r.board_name, id: r.id, comment: true,
            title: String(first ? activity.messageLabel(first) : i18n.tr('Kommentar')).slice(0, 200), status: i18n.tr(d.resolved ? 'Erledigt' : 'Offen'), due: /^\d{4}-\d{2}-\d{2}$/.test(d.task.due) ? d.task.due : '',
            priority: '', points: '', key: '', color: '#f59f00', by: d.task.by || '',
          };
        }
        if (!d || d.type !== 'card') return null;
        // Zuständigkeit: bevorzugt die ausgewählte Person (ID), sonst der eingetragene Name
        if (!assigneesOf(d).some((p) => (p.id ? p.id === String(u.id) : names.includes(p.name.trim().toLowerCase())))) return null;
        if (d.priv && String(d.priv) !== String(u.id)) return null;
        return {
          boardId: r.board_id, boardName: live ? live.name : r.board_name, id: r.id,
          title: String(d.title || ''), status: String(d.status || '').trim(), due: /^\d{4}-\d{2}-\d{2}$/.test(d.due) ? d.due : '',
          priority: String(d.priority || ''), points: d.points == null ? '' : String(d.points), key: String(d.key || ''), color: d.color || '#4262ff',
        };
      }).filter(Boolean);
    };
    // Gezählt wird nur, was die Person sieht: Sonst verriete der Hinweis Verborgenes
    const isDone = (t) => CardStatus.DONE.test(t.status), tasks = [];
    for (const done of [false, true]) tasks.push(...await takeVisible(found.filter((r) => r.done === done), MAX_TASKS + 1, read, (t) => isDone(t) === done));
    const count = { open: 0, done: 0 };
    const shown = tasks.filter((t) => ++count[isDone(t) ? 'done' : 'open'] <= MAX_TASKS);
    json(res, 200, { tasks: shown, cut: { open: count.open > MAX_TASKS, done: count.done > MAX_TASKS }, reviews: await reviews.waitingFor(u) });
  });

  /* ---------------- Versionen ---------------- */

  r.route('GET', '/api/boards/:id/versions', async (req, res, { params }) => {
    const { board } = await requireRole(req, params.id, 'editor');
    const rows = (await db.query(
      `SELECT v.id, v.kind, v.label, v.name, v.element_count, v.created_at, u.display_name, u.username
         FROM board_versions v LEFT JOIN users u ON u.id = v.created_by
        WHERE v.board_id = $1 ORDER BY v.created_at DESC LIMIT 200`, [board.id])).rows;
    json(res, 200, {
      versions: rows.map((v) => ({
        id: String(v.id), kind: v.kind, label: v.label, name: v.name, elementCount: v.element_count,
        createdAt: new Date(v.created_at).getTime(), by: v.display_name || v.username || null,
      })),
    });
  });

  r.route('POST', '/api/boards/:id/versions', async (req, res, { params }) => {
    const { board, user } = await requireRole(req, params.id, 'editor');
    auth.rateLimit('version-save:' + user.id, 60, 10 * 60000);
    const body = await readJson(req);
    const label = typeof body.label === 'string' ? body.label.trim() : '';
    const v = await copyQueue.single(user.id, res, board.id, async () => {
      await recheck(req);
      // Erst hier, denn gewartet wird bis zu einer Minute. Die Version entsteht aus der Datenbank: Ohne diese Meldung fehlte darin still das Neueste
      await boards.flushBoard(board.id);
      if (boards.cache.get(board.id)?.saveFailed) throw new HttpError(503, boards.NOT_SAVED);
      return boards.createVersion(board.id, { kind: 'manual', label: label || null, userId: user.id });
    }, { files: false });
    if (!v) throw new HttpError(413, 'Das Board ist zu groß für eine Version.');
    json(res, 201, { id: String(v.id) });
  });

  r.route('POST', '/api/boards/:id/versions/:vid/restore', async (req, res, { params }) => {
    const { board, user, role } = await requireRole(req, params.id, 'editor');
    // Wiederherstellen ersetzt alle Elemente – nicht erlaubt, solange die Moderation Bearbeiten oder Elemente sperrt
    const live = await checkModeration(board.id, user, role);
    if (live && [...live.elements.values()].some((e) => e.modLock || (e.type === 'frame' && e.concealed))) {
      throw new HttpError(403, 'Das Board enthält gesperrte Elemente oder verborgene Bereiche. Wiederherstellen kann nur, wer moderiert, oder der Besitzer.');
    }
    let r2;
    try {
      r2 = await boards.restoreVersion(board.id, params.vid, user, role);
    } catch (e) {
      if (e.status) throw new HttpError(e.status, e.message);
      throw e;
    }
    if (!r2) throw new HttpError(404, 'Version nicht gefunden.');
    audit.log(req, 'board_restored', { userId: user.id, details: { board: board.id, version: params.vid } });
    activity.record(board.id, { userId: String(user.id), name: user.display_name || user.username, color: user.color }, 'restored', null, { label: '' });
    json(res, 200, { ok: true, ...r2 });
  });

  // Inhalt einer Version für die Wiedergabe und zum Herauskopieren. Wie beim Öffnen als neues Board nur, wer das Board kopieren darf.
  // Bilder, die das heutige Element unverändert hat, gehen nicht noch einmal hinaus (sameSrc): Der Browser hat sie schon.
  r.route('GET', '/api/boards/:id/versions/:vid', async (req, res, { params }) => {
    const { board, user, role } = await requireRole(req, params.id, 'editor', { archived: true, copy: true });
    auth.rateLimit('version-view:' + user.id, 120, 60000);
    const v = await boards.versionData(board.id, params.vid);
    const live = v && await boards.load(board.id);
    if (!live) throw new HttpError(404, 'Version nicht gefunden.');
    const shown = boards.versionView(live, v.data, user.id, role).map((e) => boards.versionElement(live, e)).filter(Boolean);
    for (const id of shown.flatMap(fileIdsOf)) boards.showedFile(live, user.id, id);
    await files.dropMissing(board.id, shown);
    json(res, 200, { id: String(v.id), createdAt: new Date(v.created_at).getTime(), elements: shown });
  });

  // Version als neues Board öffnen (ohne fremde private Inhalte)
  r.route('POST', '/api/boards/:id/versions/:vid/copy', async (req, res, { params }) => {
    const { board, user, role } = await requireRole(req, params.id, 'editor', { archived: true, copy: true });
    auth.rateLimit('board-copy:' + user.id, 120, 60 * 60000);
    if (!/^\d{1,18}$/.test(params.vid)) throw new HttpError(404, 'Version nicht gefunden.');
    const id = await copyQueue.single(user.id, res, board.id, async () => {
      const v = await boards.versionData(board.id, params.vid);
      if (!v) throw new HttpError(404, 'Version nicht gefunden.');
      const live = await boards.load(board.id);
      if (!live) throw new HttpError(404, 'Board nicht gefunden.');
      await recheck(req); // Große Stände brauchen beim Laden
      // Wie beim Duplizieren: Reaktionen und der Stand des Ablaufs gehören zum Herkunfts-Board
      const { nameless } = await anonymous.of(board.id);
      const els = boards.versionView(live, v.data, user.id, role).map(nameless).map(({ reactions, stage, ...e }) => (
        e.type === 'comment' && Array.isArray(e.thread) ? { ...e, thread: e.thread.map(({ reactions: gone, ...m }) => m) } : e));
      await files.dropMissing(board.id, els); // Die Version kann auf inzwischen gelöschte Dateien verweisen
      // In welcher Zeitzone die Person ist, weiß der Server nicht: Darum steht seine dabei
      const stamp = new Date(v.created_at).toLocaleString(i18n.current(), { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit', timeZone: 'Europe/Berlin', timeZoneName: 'short' });
      // Alles in einem Schritt: Endet der Server dazwischen, bleibt kein halbes Board zurück
      return storage.run(user.id, async (c, room) => {
        const as = i18n.tr('{0} (Stand {1})'), name = plainText(v.name, 200 - fill(as, '', stamp).length); // gekürzt wird der Name, nicht der Zusatz
        const next = await boards.insert(c, { name: fill(as, name, stamp), ownerId: user.id, elements: els, trusted: true, config: boardConfig.forCopy(live?.session), classFrom: board.id, startView: live.session.startView, linksFrom: board.id });
        await c.query('UPDATE boards SET tags = s.tags, description = s.description, icon = s.icon FROM boards s WHERE boards.id = $1 AND s.id = $2', [next, board.id]);
        await boards.copyUploads(board.id, next, user.id, c, room);
        const now = await boards.current(board.id, c);
        if (now) await slideNotes.copy(now, next, user, role, c);
        await boardNotes.copy(board.id, next, c); // der heutige Stand, wie die Sprechernotizen
        return next;
      });
    }, { versionId: params.vid });
    json(res, 201, { id });
  });

  r.route('POST', '/api/boards/:id/duplicate', async (req, res, { params }) => {
    const { board, user, role } = await requireRole(req, params.id, 'viewer', { archived: true, copy: true });
    auth.rateLimit('board-copy:' + user.id, 120, 60 * 60000);
    const id = await copyQueue.single(user.id, res, board.id, () => boards.duplicate(board.id, user)); // prüft die Rechte selbst noch einmal
    json(res, 201, { id });
  });

  /* ---------------- Retro-Serie: nächste Retro, Maßnahmen der letzten, Umfrage-Verlauf ---------------- */

  // Nächste Retro: neues Board mit der Struktur dieses Boards (ohne Beiträge), verknüpft als Serie
  r.route('POST', '/api/boards/:id/next-retro', async (req, res, { params }) => {
    const { board, user, role } = await requireRole(req, params.id, 'editor', { archived: true, copy: true });
    const body = await readJson(req);
    const live = await boards.load(board.id);
    if (!live) throw new HttpError(404, 'Board nicht gefunden.');
    await boards.flushBoard(board.id);
    await recheck(req); // Speichern kann dauern
    const hidden = boards.isFacilitator(live, user.id, role) ? new Set() : boards.concealedOf(live);
    const CONTENT = new Set(['sticky', 'card', 'comment', 'pen', 'image', 'file', 'link', 'doc']);
    // Texte der Vorlage haben keine Autorschaft – selbst geschriebene sind Beiträge, ebenso Code und Sticker. Formen und Tabellen mit Autorschaft
    // können selbst gezeichnete Struktur sein, sie bleiben. Verdeckt Gesammeltes und Ergebnisse („Aufs Board“) sind immer Beiträge.
    const contribution = (e) => CONTENT.has(e.type) || e.outcome || (['text', 'code', 'emoji'].includes(e.type) && e.author) || (e.anon && !['frame', 'connector'].includes(e.type));
    const keep = [...live.elements.values()].filter((e) => !e.priv && !hidden.has(e.id) && !contribution(e) && !(e.type === 'frame' && e.kind === 'topic'));
    const kept = new Set(keep.map((e) => e.id));
    // Verbindungen zu weggelassenen Elementen entfallen
    const els = keep.filter((e) => e.type !== 'connector' || [e.from, e.to].every((x) => !x || !x.id || kept.has(x.id)))
      .map((e) => {
        const o = { ...e };
        for (const k of ['reactions', 'anon', 'author', 'stage']) delete o[k];
        return o;
      });
    auth.rateLimit('next-retro:' + user.id, 30, 60 * 60000); // legt evtl. ein Board im Namen des Besitzers an
    const name = String(body.name || '').trim() || i18n.tr(`${live.name} (nächste)`);
    // Legt ein Mitbesitzer die nächste Retro an, gehört sie wie die Serie dem Besitzer. Sonst käme er so an eine eigene Mitgliederliste samt Adressen.
    const ownerId = board.member_role === 'owner' && board.owner_id && !boards.isMainOwner(board, user) ? board.owner_id : user.id;
    const id = await boards.create({ name, ownerId, elements: els, trusted: true, config: boardConfig.forCopy(live.session), classFrom: board.id, linksFrom: board.id });
    await slideNotes.copy((await boards.current(board.id)) || live, id, user, role);
    // Serie verknüpfen; Team und Freigabe übernimmt nur der Besitzer
    await db.query('UPDATE boards SET prev_retro_id = s.id, tags = s.tags, description = s.description, icon = s.icon FROM boards s WHERE boards.id = $1 AND s.id = $2', [id, board.id]);
    if (role === 'owner') {
      // Eine Link-Freigabe ohne Kennwort geht nicht mit über, wenn neue inzwischen eines brauchen. Das Kennwort selbst gilt weiter,
      // eingegeben wird es im neuen Board erneut.
      await db.query(`UPDATE boards SET team_id = s.team_id, team_role = s.team_role, link_password = s.link_password, editors_manage = s.editors_manage, copy_policy = s.copy_policy,
                             link_access = CASE WHEN $3 AND s.link_password IS NULL THEN 'private' ELSE s.link_access END
                        FROM boards s WHERE boards.id = $1 AND s.id = $2`, [id, board.id, await linkPasswords.required()]);
      await db.query(`INSERT INTO board_members (board_id, user_id, role) SELECT $1, user_id, role FROM board_members WHERE board_id = $2 AND user_id <> $3
                      ON CONFLICT DO NOTHING`, [id, board.id, ownerId]);
    }
    json(res, 201, { id });
  });

  // Vorgänger-Boards der Serie, auf die die Person Zugriff hat (neueste zuerst, höchstens zehn)
  async function seriesChain(boardId, user) {
    const out = [];
    let cur = (await db.one('SELECT prev_retro_id FROM boards WHERE id = $1', [boardId]))?.prev_retro_id;
    const seen = new Set([boardId]);
    while (cur && !seen.has(cur) && out.length < 10) {
      seen.add(cur);
      const { board, role } = await boards.access(cur, user);
      if (!board || !role) break;
      out.push({ id: board.id, name: board.name, role, archived: board.archived, used_at: board.used_at });
      cur = (await db.one('SELECT prev_retro_id FROM boards WHERE id = $1', [cur]))?.prev_retro_id;
    }
    return out;
  }

  const actionCards = (b) => [...b.elements.values()].filter((e) => e.type === 'card' && e.action && !e.priv && !boards.concealedOf(b).has(e.id));

  r.route('GET', '/api/boards/:id/previous-actions', async (req, res, { params }) => {
    const { board, user, role } = await requireRole(req, params.id, 'viewer');
    const chain = await seriesChain(board.id, user);
    if (!chain.length) return json(res, 200, { previous: null, actions: [] });
    const prev = chain[0];
    await boardCleanup.touch(prev); // Seine offenen Maßnahmen stehen hier
    const pb = await boards.load(prev.id), b = await boards.load(board.id);
    // Schon übernommen, die Karte liegt aber verborgen: Ohne das böte der Browser sie ein zweites Mal an
    const unseen = new Set([...(b?.elements.values() || [])].filter((e) => e.fromAction && !boards.canSeeElement(b, e, String(user.id), role)).map((e) => e.fromAction));
    const is = (re, e) => re.test(String(e.status || '').trim());
    const actions = pb ? actionCards(pb).map((e) => ({
      id: e.id, title: String(e.title || ''), assignee: String(e.assignee || ''), assigneeId: e.assigneeId || null, coAssignees: e.coAssignees || [], due: e.due || '', status: String(e.status || ''),
      done: is(CardStatus.DONE, e) && !is(CardStatus.CARRIED, e), carried: is(CardStatus.CARRIED, e), ...(unseen.has(e.id) ? { unseen: true } : {}),
    })) : [];
    json(res, 200, { previous: { id: prev.id, name: prev.name, canEdit: boards.canEdit(prev.role) && !prev.archived }, actions });
  });

  // Maßnahme der vorherigen Retro als erledigt bzw. offen markieren (Rechte auf dem vorherigen Board nötig)
  r.route('POST', '/api/boards/:id/previous-actions/:eid', async (req, res, { params }) => {
    const { board, user } = await requireRole(req, params.id, 'viewer');
    const body = await readJson(req);
    const chain = await seriesChain(board.id, user);
    const prev = chain[0];
    if (!prev || !boards.canEdit(prev.role)) throw new HttpError(403, 'Auf der vorherigen Retro darfst du nichts ändern.');
    boards.assertWritable(prev);
    const pb = await boards.load(prev.id);
    const el = pb && pb.elements.get(params.eid);
    if (!el || el.type !== 'card' || !el.action || !boards.canSeeElement(pb, el, String(user.id), prev.role)) throw new HttpError(404, 'Maßnahme nicht gefunden.');
    const sender = { uid: String(user.id), role: prev.role, user: { name: user.display_name || user.username, color: user.color, clientId: null } };
    const status = i18n.tr(body.carried ? 'Übernommen' : body.done ? 'Erledigt' : 'Offen');
    const reply = boards.applyOps(pb, [{ op: 'upsert', el: { ...el, status } }], sender);
    if (reply.blocked === 'layerLock') throw new HttpError(409, 'Die Ebene dieser Maßnahme ist in der vorherigen Retro gesperrt.', 'locked');
    if (reply.blocked === 'reviewLock') throw new HttpError(409, 'Diese Maßnahme wird in der vorherigen Retro gerade geprüft und ist dafür gesperrt.', 'locked');
    if (reply.blocked) throw new HttpError(403, 'Die Moderation der vorherigen Retro hat das Bearbeiten gesperrt.');
    // Rückblick bei allen im aktuellen Board aktualisieren
    boards.broadcast(board.id, { type: 'actionsChanged' });
    json(res, 200, { ok: true });
  });

  // Ergebnisse von Schnellumfragen dieses Boards und der vorherigen Retros (für den Verlauf)
  r.route('GET', '/api/boards/:id/polls', async (req, res, { params }) => {
    const { board, user } = await requireRole(req, params.id, 'viewer', { guests: true });
    const chain = user.role === 'guest' ? [] : await seriesChain(board.id, user);
    const ids = [board.id, ...chain.map((c) => c.id)];
    const names = new Map([[board.id, board.name], ...chain.map((c) => [c.id, c.name])]);
    const rows = (await db.query('SELECT board_id, kind, question, results, participants, created_at FROM board_polls WHERE board_id = ANY($1::text[]) ORDER BY created_at DESC, id DESC LIMIT 500', [ids])).rows.reverse(); // Die neuesten zählen
    json(res, 200, {
      polls: rows.map((p) => ({ boardId: p.board_id, boardName: names.get(p.board_id) || '', kind: p.kind, question: p.question, results: p.results, participants: p.participants, createdAt: new Date(p.created_at).getTime() })),
    });
  });

  // Retro-Zusammenfassung per E-Mail an die Beteiligten bzw. an den Team-Webhook (nur Moderierende)
  const SUMMARY = { lines: 500, chars: 100000 };
  r.route('POST', '/api/boards/:id/summary', async (req, res, { params }) => {
    const { board, user, role } = await requireRole(req, params.id, 'editor', { copy: true, also: async (x) => {
      const b = await boards.load(x.board.id);
      // Verschicken nur durch Besitzer oder Moderierende – sonst könnte jede bearbeitende Person beliebigen Text mailen
      if (!b || !boards.isFacilitator(b, x.user.id, x.role)) throw new HttpError(403, 'Die Zusammenfassung verschickt der Besitzer oder wer moderiert.');
      // Moderation starten kann jede bearbeitende Person. Über einen Link reicht das nicht, um im Namen der Installation Post zu verschicken.
      if (x.role !== 'owner' && !boards.canEdit(boards.ownRole(x.board))) throw new HttpError(403, 'Die Zusammenfassung verschicken nur Mitglieder des Boards.');
    } });
    auth.rateLimit('summary:' + board.id, 5, 60 * 60000);
    auth.rateLimit('summary-by:' + user.id, 10, 60 * 60000);
    const body = await readJson(req);
    // Der Text entsteht im Browser und kann darum alles enthalten: einzeilig bereinigt und unten als Text dieser Person gekennzeichnet.
    // Zu langes wird abgelehnt, nie gekürzt: Am Ende stehen die Maßnahmen.
    const lines = (Array.isArray(body.lines) ? body.lines : []).map((l) => [l, clean(l)]).filter(([, text]) => text)
      .map(([l, text]) => (/^\s{2}/.test(l) ? '  ' : '') + text); // Einrückung der Beiträge zu einem Thema
    if (lines.length > SUMMARY.lines || lines.reduce((n, l) => n + l.length, 0) > SUMMARY.chars) {
      throw new HttpError(413, 'Die Zusammenfassung ist zu lang zum Verschicken (höchstens 500 Zeilen und 100.000 Zeichen). Lade sie herunter und verschicke sie als Datei.');
    }
    const by = plainText(user.display_name || user.username, 80) || user.username;
    if (!lines.length) throw new HttpError(400, 'Die Zusammenfassung ist leer.');
    const origin = await originOf(req);
    const url = origin ? `${origin}/board/${board.id}` : null;
    const name = (await boards.load(board.id))?.name;
    if (name === undefined) throw new HttpError(404, 'Board nicht gefunden.'); // inzwischen gelöscht
    let mailed = 0;
    if (body.email) {
      if (!(await settings.mailConfigured())) throw new HttpError(400, 'Es ist kein Mailserver eingerichtet.');
      if (!(await settings.get()).collab.mentionEmails) throw new HttpError(403, 'E-Mail-Benachrichtigungen sind in dieser Installation abgeschaltet.');
      const people = (await notify.boardPeople(board.id, null, { visitors: false, limit: null })).filter((p) => !p.guest).map((p) => p.id);
      const rows = (await db.query(`SELECT email, locale, notify_email FROM users WHERE id = ANY($1::bigint[]) AND email IS NOT NULL AND status = 'active'`, [people])).rows;
      const text = [`${by} hat diese Zusammenfassung verschickt. Der folgende Text stammt von dieser Person:`, ...lines.map((raw) => ({ raw })), 'E-Mail-Benachrichtigungen kannst du in deinem Profil abschalten.'];
      for (const r2 of rows) {
        // Gezählt werden alle Angeschriebenen: Eine kleinere Zahl verriete, dass jemand E-Mails abgeschaltet hat
        mailed++;
        if (r2.notify_email !== false) mail.sendLater(r2, `Zusammenfassung: ${name}`, `Zusammenfassung „${name}“`, text, url ? { label: 'Board öffnen', url } : undefined);
      }
    }
    let hooked = false;
    // In den Kanal eines Teams schreibt nur, wer dort Mitglied ist (nicht extern) oder das Board besitzt
    if (body.webhook && board.team_id && ((board.team_member && !board.team_external) || role === 'owner')) {
      require('../webhooks').forTeam(board.team_id, 'retro_summary', () => ({ title: fill(i18n.tr('Zusammenfassung: {0}'), name), text: [fill(i18n.tr('Verschickt von {0}:'), by), ...lines].join('\n'), url, linkText: i18n.tr('Board öffnen') }));
      hooked = true;
    }
    // Wie viele Personen beteiligt sind, erfährt nur, wer das Board besitzt: Zugänge können vor anderen verborgen sein (lib/externals.js)
    json(res, 200, { mailed: role === 'owner' ? mailed : mailed > 0, webhook: hooked });
  });

  /* ---------------- Mitglieder ---------------- */

  r.route('GET', '/api/boards/:id/members', async (req, res, { params }) => {
    const { board, role, user } = await requireRole(req, params.id, 'viewer');
    const manager = boards.canManage(board, user, role);
    const main = boards.isMainOwner(board, user);
    const policy = (await settings.get()).collab;
    const owner = board.owner_id ? await db.one('SELECT * FROM users WHERE id = $1', [board.owner_id]) : null;
    // team_only: Person teilt mit der anfragenden ein Team, in dem diese nicht verwaltet – dort bleibt die Adresse
    // verborgen (wie in der Team-Ansicht), sonst ließe sie sich über ein eigenes Board auslesen
    const members = (await db.query(
      `SELECT u.*, m.role AS member_role,
              (EXISTS (SELECT 1 FROM team_members a JOIN team_members b ON b.team_id = a.team_id WHERE a.user_id = $2 AND b.user_id = u.id)
               AND NOT EXISTS (SELECT 1 FROM team_members a JOIN team_members b ON b.team_id = a.team_id WHERE a.user_id = $2 AND a.role = 'admin' AND b.user_id = u.id)) AS team_only
         FROM board_members m JOIN users u ON u.id = m.user_id
        WHERE m.board_id = $1 ORDER BY ${byName('COALESCE(u.display_name, u.username)')}, u.id`, [board.id, user.id])).rows;
    // Wer das Board verwaltet, sieht alle Mitglieder: Sonst ließe sich ein Zugang nicht wieder entziehen
    const hidden = await externals.hiddenOn(board.id, user.id);
    // Namen sind nicht eindeutig: Der Besitzer sieht zur Unterscheidung die E-Mail-Adressen, alle anderen nur Namen, auch Mitbesitzer
    const pub = (u) => ({ id: String(u.id), displayName: u.display_name || u.username, color: u.color, ...(main && !u.team_only ? { email: u.email || '' } : {}) });
    json(res, 200, {
      myRole: role,
      linkAccess: board.link_access,
      canManage: manager,
      mainOwner: main,
      ...(manager ? { defaultRole: policy.shareDefaultRole } : {}),
      ...(role === 'owner' ? { hasLinkPassword: board.link_protected, linkPasswordRequired: await linkPasswords.required(), editorsManage: board.editors_manage, copyPolicy: board.copy_policy, aiOff: board.ai_off, aiOffered: await ai.enabled(), linkMax: policy.linkMax, linkExpireDays: policy.linkExpireDays } : {}),
      owner: owner ? pub(owner) : null,
      members: members.filter((m) => !hidden.has(String(m.id))).map((m) => ({ ...pub(m), role: m.member_role })),
      // Mitbesitzer und verwaltende Bearbeitende sehen nur die Adressen, die sie selbst eingeladen haben
      pending: manager ? await invites.listFor({ boardId: board.id, inviterId: main ? null : user.id }) : [],
    });
  });

  // Einladung an eine Adresse ohne Konto zurückziehen
  r.route('DELETE', '/api/boards/:id/pending/:pid', async (req, res, { params }) => {
    const { board, user } = await requireManager(req, params.id, { archived: true });
    try {
      await invites.revoke({ boardId: board.id, inviterId: boards.isMainOwner(board, user) ? null : user.id }, params.pid);
    } catch (e) {
      if (e.status) throw new HttpError(e.status, e.message);
      throw e;
    }
    json(res, 200, { ok: true });
  });

  // Personen aus den eigenen Teams als Vorschläge zum Teilen (keine Suche über alle Nutzenden)
  r.route('GET', '/api/boards/:id/share-candidates', async (req, res, { params }) => {
    const { board, user } = await requireManager(req, params.id);
    const rows = (await db.query(
      `SELECT u.id, u.display_name, u.username, u.color, array_agg(DISTINCT t.name) AS teams
         FROM team_members mine
         JOIN team_members other ON other.team_id = mine.team_id AND other.user_id <> mine.user_id AND ${externals.knows('mine', 'other')}
         JOIN teams t ON t.id = mine.team_id
         JOIN users u ON u.id = other.user_id AND u.status = 'active' AND u.role <> 'guest'
        WHERE mine.user_id = $1
          AND u.id IS DISTINCT FROM (SELECT owner_id FROM boards WHERE id = $2)
          AND u.id NOT IN (SELECT user_id FROM board_members WHERE board_id = $2)
        GROUP BY u.id ORDER BY ${byName('COALESCE(u.display_name, u.username)')}, u.id LIMIT 300`, [user.id, board.id])).rows;
    // Ohne E-Mail-Adressen; gleiche Namen unterscheiden sich über die gemeinsamen Teams
    json(res, 200, { candidates: rows.map((u) => ({ id: String(u.id), displayName: u.display_name || u.username, color: u.color, teams: u.teams.sort(compareNames) })) });
  });

  // Einladen: Person aus einem gemeinsamen Team (userId) oder über die genaue E-Mail-Adresse
  r.route('POST', '/api/boards/:id/members', async (req, res, { params }) => {
    const { board, user } = await requireManager(req, params.id);
    const body = await readJson(req);
    if (body.role === 'owner') throw new HttpError(400, 'Mitbesitzer kann nur werden, wer schon Mitglied des Boards ist.');
    const role = await memberRole(body.role);
    let target = null;
    if (body.userId) {
      if (!/^\d{1,18}$/.test(String(body.userId))) throw new HttpError(404, 'Person nicht gefunden.');
      target = await db.one(
        `SELECT u.* FROM users u WHERE u.id = $1 AND u.status = 'active' AND u.role <> 'guest'
            AND EXISTS (SELECT 1 FROM team_members a JOIN team_members b ON b.team_id = a.team_id WHERE a.user_id = $2 AND b.user_id = u.id AND ${externals.knows('a', 'b')})`,
        [body.userId, user.id]);
      if (!target) throw new HttpError(404, 'Diese Person ist in keinem deiner Teams. Lade sie über ihre E-Mail-Adresse ein.');
    } else {
      const email = String(body.email || body.user || '').trim().toLowerCase();
      if (!looksLikeEmail(email)) throw new HttpError(400, 'Bitte gib eine vollständige E-Mail-Adresse an.');
      // Gegen das Ausforschen von Adressen; großzügig genug, um eine Workshop-Gruppe einzeln einzuladen
      auth.rateLimit('share-email:' + user.id, 150, 60 * 60000);
      target = await db.one(`SELECT * FROM users WHERE lower(email) = $1 AND status = 'active' AND role <> 'guest'`, [email]);
      if (!target) {
        // Ohne Konto: erst nachfragen (Hinweis im Browser), nach Bestätigung per E-Mail zur Registrierung einladen
        if (!body.inviteUnregistered) throw new HttpError(404, 'Zu dieser E-Mail-Adresse gibt es noch kein Konto.', 'not_registered');
        auth.rateLimit('invite-mail:' + user.id, 20, 60 * 60000);
        auth.rateLimit('invite-mail-to:' + email, 5, 24 * 60 * 60000);
        const who = user.display_name || user.username;
        try {
          await invites.create({
            email, target: { boardId: board.id }, role, inviter: user, baseUrl: await baseUrl(req),
            mailText: {
              subject: `${who} möchte das Board „${board.name}“ mit dir teilen`, title: 'Einladung zu einem Board',
              paragraphs: [`${who} möchte das Board „${board.name}“ mit dir teilen.`, 'Registriere dich jetzt kostenlos, um darauf zuzugreifen – danach ist das Board automatisch mit dir geteilt. Die Einladung ist 30 Tage gültig.', 'Kennst du die Person nicht, kannst du diese E-Mail ignorieren.'],
              signIn: [`${who} möchte das Board „${board.name}“ mit dir teilen.`, 'Melde dich mit dem Konto deiner Organisation an, um darauf zuzugreifen – danach ist das Board automatisch mit dir geteilt. Die Einladung ist 30 Tage gültig.', 'Kennst du die Person nicht, kannst du diese E-Mail ignorieren.'],
            },
          });
        } catch (e) {
          if (e.status) throw new HttpError(e.status, e.message);
          throw e;
        }
        audit.log(req, 'invite_sent', { userId: user.id, details: { board: board.id } });
        return json(res, 201, { invited: true });
      }
    }
    if (String(target.id) === String(board.owner_id)) throw new HttpError(400, 'Das ist bereits der Besitzer des Boards.');
    // Schon Mitglied: keine zweite Einladung und kein Hinauswurf aus dem offenen Board, wenn sich nichts ändert
    const had = await db.one('SELECT role FROM board_members WHERE board_id = $1 AND user_id = $2', [board.id, target.id]);
    if (had && had.role === role) return json(res, 200, { ok: true, already: true });
    if (had && had.role === 'owner') throw new HttpError(400, 'Diese Person ist bereits Mitbesitzer des Boards.');
    await db.query(
      `INSERT INTO board_members (board_id, user_id, role) VALUES ($1, $2, $3)
       ON CONFLICT (board_id, user_id) DO UPDATE SET role = EXCLUDED.role WHERE board_members.role <> 'owner'`, [board.id, target.id, role]);
    boards.kickUser(board.id, target.id);
    // Eine offene Zugriffsanfrage ist damit erledigt
    await accessRequests.remove(board.id, target.id);
    let mailed = false;
    const base = await baseUrl(req).catch(() => null);
    if (had) return json(res, 200, { ok: true, roleChanged: true });
    // Hinzufügen und Entfernen im Wechsel darf niemanden zuschütten: Die Mitgliedschaft gilt, die Meldung entfällt
    let quiet = false;
    try {
      auth.rateLimit('board-shared-to:' + target.id, 5, 60 * 60000);
    } catch {
      quiet = true;
    }
    if (!quiet) await notify.boardShared({ target, actor: user, boardId: board.id, boardName: board.name });
    if (!quiet && body.notify !== false && target.email && base && (await settings.mailConfigured())) {
      const url = `${base}/board/${board.id}`;
      mail.sendQuietly(target, `Einladung zu „${board.name}“`, 'Du wurdest zu einem Board eingeladen',
        [`${user.display_name || user.username} hat dich zum Board „${board.name}“ eingeladen (${{ editor: 'darf bearbeiten', commenter: 'darf kommentieren', viewer: 'darf ansehen' }[role]}).`],
        { label: 'Board öffnen', url });
      mailed = true;
    }
    json(res, 200, { ok: true, mailed });
  });

  r.route('PATCH', '/api/boards/:id/members/:uid', async (req, res, { params }) => {
    if (!/^\d{1,18}$/.test(params.uid)) throw new HttpError(404, 'Benutzer nicht gefunden.');
    const { board, user, role: mine } = await requireManager(req, params.id);
    const body = await readJson(req);
    if (String(params.uid) === String(board.owner_id)) throw new HttpError(400, 'Das ist bereits der Besitzer des Boards.');
    const role = body.role === 'owner' ? 'owner' : await memberRole(body.role);
    if (role === 'owner') boards.assertMainOwner(board, user);
    else await assertNotCoOwner(board, user, params.uid);
    const admin = user.role === 'admin';
    const before = await db.one('SELECT role FROM board_members WHERE board_id = $1 AND user_id = $2', [board.id, params.uid]);
    const changed = await db.query(
      `UPDATE board_members m SET role = $3 WHERE m.board_id = $1 AND m.user_id = $2 AND ${MAY_TOUCH('$4', '$5')}
          AND ($3 <> 'owner' OR $4 OR EXISTS (SELECT 1 FROM boards o WHERE o.id = m.board_id AND o.owner_id = $5))`, [board.id, params.uid, role, admin, user.id]);
    // Wer kein Mitglied ist (Besitzer, Team, Gäste), behält Rolle und Verbindung
    if (changed.rowCount || mine === 'owner') boards.kickUser(board.id, params.uid);
    if (changed.rowCount && before && before.role !== role && [before.role, role].includes('owner')) {
      audit.log(req, role === 'owner' ? 'co_owner_added' : 'co_owner_removed', { userId: params.uid, actorId: user.id, details: { board: board.id } });
    }
    // Eine offene Anfrage nach höchstens diesen Rechten ist damit erledigt – sonst stünde sie weiter im Teilen-Dialog
    if (changed.rowCount) await tidyUp(() => before?.role === 'owner' && guests.dropStale(), () => accessRequests.settle(board.id, params.uid, role));
    json(res, 200, { ok: true });
  });

  r.route('DELETE', '/api/boards/:id/members/:uid', async (req, res, { params }) => {
    if (!/^\d{1,18}$/.test(params.uid)) throw new HttpError(404, 'Benutzer nicht gefunden.');
    const user = await auth.requireUser(req);
    // Mitglieder dürfen sich selbst entfernen, sonst der Besitzer und verwaltende Bearbeitende – diese nur eingetragene Mitglieder
    let admin = false;
    if (String(user.id) !== String(params.uid)) {
      const { board, role } = await requireManager(req, params.id, { archived: true });
      if (role !== 'owner' && !(await db.one('SELECT 1 AS x FROM board_members WHERE board_id = $1 AND user_id = $2', [params.id, params.uid]))) throw new HttpError(404, 'Benutzer nicht gefunden.');
      if (String(params.uid) === String(board.owner_id)) throw new HttpError(400, 'Der Besitzer lässt sich nicht entfernen. Übertrage zuerst den Besitz.');
      await assertNotCoOwner(board, user, params.uid);
      admin = user.role === 'admin';
    }
    const gone = await db.tx(async (c) => {
      const m = (await c.query(`DELETE FROM board_members m WHERE m.board_id = $1 AND m.user_id = $2 AND ($2::bigint = $4::bigint OR ${MAY_TOUCH('$3', '$4')}) RETURNING role`, [params.id, params.uid, admin, user.id])).rows[0];
      // Auch eine frühere Freischaltung per Kennwort endet, sonst käme die Person über den Link gleich wieder hinein. Das Gastkonto hat dafür seinen Link.
      await c.query(`DELETE FROM link_unlocks lu USING users u WHERE lu.board_id = $1 AND lu.user_id = $2 AND u.id = lu.user_id AND u.role <> 'guest'`, [params.id, params.uid]);
      return m;
    });
    boards.kickUser(params.id, params.uid);
    if (gone?.role === 'owner') audit.log(req, 'co_owner_removed', { userId: params.uid, actorId: user.id, details: { board: params.id } });
    await tidyUp(
      () => gone?.role === 'owner' && guests.dropStale(),
      () => db.query('DELETE FROM board_visits WHERE board_id = $1 AND user_id = $2', [params.id, params.uid]),
      () => db.query('DELETE FROM board_favorites WHERE board_id = $1 AND user_id = $2', [params.id, params.uid]),
      () => require('../comment-follows').forget(params.id, params.uid),
      () => commentMarks.forget(params.id, params.uid),
      () => boardFollows.forget(params.id, params.uid));
    json(res, 200, { ok: true });
  });

  // Rolle mehrerer Mitglieder ändern (role) oder sie entfernen (remove): alle oder niemand. Es gelten die Regeln wie einzeln; zu Mitbesitzern
  // ernennt diese Route nicht, und sich selbst nimmt sie nicht an.
  r.route('POST', '/api/boards/:id/members/bulk', async (req, res, { params }) => {
    await auth.requireUser(req); // vor dem Körper; welches Recht nötig ist, hängt von ihm ab
    const body = await readJson(req, 64 * 1024);
    const remove = body.remove === true;
    const { board, user } = await requireManager(req, params.id, { archived: remove });
    if (!Array.isArray(body.userIds) || !body.userIds.length || body.userIds.length > 200 || !body.userIds.every((x) => /^\d{1,18}$/.test(String(x)))) throw new HttpError(400, 'Bitte wähle 1 bis 200 Mitglieder aus.');
    if (!remove && !accessRequests.ROLES.includes(body.role)) throw new HttpError(400, 'Ungültige Rolle.');
    const ids = [...new Set(body.userIds.map(String))];
    if (ids.includes(String(user.id))) throw new HttpError(400, 'Deine eigene Rolle lässt sich hier nicht ändern.');
    auth.rateLimit('members-bulk:' + user.id, 2000, 10 * 60000, ids.length);
    const before = await db.tx(async (c) => {
      const mine = await managesNow(c, board.id, user.id);
      if (!mine.ok) throw new HttpError(403, 'Nur der Besitzer kann das ändern.');
      if (mine.archived && !remove) throw new HttpError(403, 'Dieses Board ist archiviert und schreibgeschützt.', 'archived');
      const rows = (await c.query('SELECT user_id, role FROM board_members WHERE board_id = $1 AND user_id = ANY($2::bigint[]) ORDER BY user_id FOR UPDATE', [board.id, ids])).rows;
      if (rows.length !== ids.length) throw new HttpError(409, 'Die Mitgliederliste hat sich inzwischen geändert. Es wurde nichts geändert.', 'members_changed');
      if (!mine.main && rows.some((m) => m.role === 'owner')) throw new HttpError(403, 'Mitbesitzer ändert und entfernt nur der Besitzer selbst.');
      if (remove) {
        await c.query('DELETE FROM board_members WHERE board_id = $1 AND user_id = ANY($2::bigint[])', [board.id, ids]);
        await c.query('DELETE FROM board_visits WHERE board_id = $1 AND user_id = ANY($2::bigint[])', [board.id, ids]);
        await c.query('DELETE FROM link_unlocks WHERE board_id = $1 AND user_id = ANY($2::bigint[])', [board.id, ids]);
        await c.query('DELETE FROM board_favorites WHERE board_id = $1 AND user_id = ANY($2::bigint[])', [board.id, ids]);
      } else await c.query('UPDATE board_members SET role = $3 WHERE board_id = $1 AND user_id = ANY($2::bigint[])', [board.id, ids, body.role]);
      return rows;
    });
    // Zuerst alle Verbindungen, erst dann, was warten oder scheitern kann
    for (const m of before) if (remove || m.role !== body.role) boards.kickUser(board.id, m.user_id);
    if (before.some((m) => m.role === 'owner')) await tidyUp(() => guests.dropStale());
    for (const m of before) {
      const uid = String(m.user_id);
      if (m.role === 'owner') audit.log(req, 'co_owner_removed', { userId: uid, actorId: user.id, details: { board: board.id } });
      if (remove) await tidyUp(() => require('../comment-follows').forget(board.id, uid), () => commentMarks.forget(board.id, uid), () => boardFollows.forget(board.id, uid));
      else await tidyUp(() => accessRequests.settle(board.id, uid, body.role));
    }
    json(res, 200, { ok: true, changed: before.length });
  });

  /* ---------------- Besitz übertragen ---------------- */

  // Neuer Besitzer: Mitglied des Boards, Mitglied des zugeordneten Teams oder Arbeitsbereichs oder jemand aus einem gemeinsamen Team (keine Suche über alle
  // Konten). Die Administration darf jedes aktive Konto wählen. Gäste sind ausgeschlossen. Der bisherige Besitzer bleibt mit „Bearbeiten“.
  r.route('POST', '/api/boards/:id/owner', async (req, res, { params }) => {
    const { board, user } = await requireRole(req, params.id, 'owner');
    boards.assertMainOwner(board, user);
    const body = await readJson(req);
    const uid = String(body.userId ?? '');
    if (!/^\d{1,18}$/.test(uid)) throw new HttpError(404, 'Person nicht gefunden.');
    const target = await db.one(
      `SELECT u.* FROM users u JOIN boards b ON b.id = $2 WHERE u.id = $1 AND u.status = 'active' AND u.role <> 'guest'
          AND ($3 OR EXISTS (SELECT 1 FROM board_members m WHERE m.board_id = $2 AND m.user_id = u.id)
               OR EXISTS (SELECT 1 FROM team_members tm WHERE tm.team_id = b.team_id AND tm.user_id = u.id
                              AND NOT (tm.role = 'external' AND EXISTS (SELECT 1 FROM team_members me WHERE me.team_id = tm.team_id AND me.user_id = $4 AND me.role = 'external')))
               OR (${workspaceAccess.reaches('b', 'u.id')} AND NOT EXISTS (SELECT 1 FROM team_members a JOIN team_members t ON t.team_id = a.team_id WHERE a.user_id = $4 AND t.user_id = u.id AND NOT ${externals.knows('a', 't')}))
               OR EXISTS (SELECT 1 FROM team_members a JOIN team_members t ON t.team_id = a.team_id WHERE a.user_id = $4 AND t.user_id = u.id AND ${externals.knows('a', 't')}))`,
      [uid, board.id, user.role === 'admin', user.id]);
    if (!target) throw new HttpError(404, 'Diese Person kann das Board nicht übernehmen. Lade sie zuerst ein.');
    // Die Administration überträgt jedes Board; sonst muss die handelnde Person bis zuletzt Besitzer sein
    const result = await boards.transferOwner(board.id, target.id, user.role === 'admin' ? null : user.id);
    if (!result) throw new HttpError(404, 'Board nicht gefunden.');
    if (result.stale) throw new HttpError(403, 'Nur der Besitzer kann das ändern.');
    if (result.same) throw new HttpError(400, 'Das ist bereits der Besitzer des Boards.');
    await ownerChanged(req, { boardId: board.id, boardName: board.name, target, actor: user, from: result.from, event: 'board_owner_transferred' });
    json(res, 200, { ok: true });
  });

  /* ---------------- Zugriff anfragen ---------------- */

  // Board einer Zugriffsanfrage: Dass es existiert, ist schon heute am Unterschied zwischen „nicht gefunden“ und „kein Zugriff“ erkennbar.
  // Name, Besitzer und Inhalt erfahren Personen ohne Zugriff hier nicht. Gäste fragen nicht an (requireUser ohne Gäste).
  async function requestTarget(req, id) {
    const user = await auth.requireUser(req);
    const { board, role } = await boards.access(id, user);
    if (!board) throw new HttpError(404, 'Board nicht gefunden.');
    return { user, board, role };
  }

  const ROLE_FRAGMENT = { editor: 'darf bearbeiten', commenter: 'darf kommentieren', viewer: 'darf ansehen' };
  const liveName = (board) => boards.cache.get(board.id)?.name || board.name;

  r.route('GET', '/api/boards/:id/access-request', async (req, res, { params }) => {
    const { user, board, role } = await requestTarget(req, params.id);
    json(res, 200, {
      enabled: !!(await settings.get()).collab.accessRequests,
      role: role || null,
      pending: role === 'owner' ? null : await accessRequests.pendingOf(board.id, user.id),
    });
  });

  r.route('POST', '/api/boards/:id/access-request', async (req, res, { params }) => {
    const { user, board, role } = await requestTarget(req, params.id);
    // Mehr Rechte gibt es im Archiv nicht. Wer keinen Zugriff hat, erfährt vom Archiv nichts und fragt wie sonst an.
    if (role) boards.assertWritable(board);
    if (!(await settings.get()).collab.accessRequests) throw new HttpError(403, 'Zugriffsanfragen sind in dieser Installation abgeschaltet.');
    const body = await readJson(req);
    const wanted = accessRequests.ROLES.includes(body.role) ? body.role : 'viewer';
    if (role && boards.ROLE_RANK[role] >= boards.ROLE_RANK[wanted]) throw new HttpError(409, 'Diese Rechte hast du bereits.');
    if (await accessRequests.pendingOf(board.id, user.id)) throw new HttpError(409, 'Du hast für dieses Board schon eine offene Anfrage.');
    // Gegen das Zuschütten des Besitzers: wenige Anfragen je Board und Tag, insgesamt begrenzt
    auth.rateLimit('access-request:' + user.id, 10, 60 * 60000);
    auth.rateLimit(`access-request:${user.id}:${board.id}`, 3, 24 * 60 * 60000);
    const message = accessRequests.cleanMessage(body.message);
    if (!(await accessRequests.create(board.id, user.id, wanted, message))) throw new HttpError(409, 'Du hast für dieses Board schon eine offene Anfrage.');
    audit.log(req, 'access_requested', { userId: user.id, details: { board: board.id, role: wanted } });
    // Besitzer und Mitbesitzer: Die Anfrage bleibt nicht liegen, wenn eine Person fehlt
    const owners = (await db.query(
      `SELECT * FROM users WHERE status = 'active' AND (id = $1 OR id IN (SELECT user_id FROM board_members WHERE board_id = $2 AND role = 'owner')) LIMIT 20`, [board.owner_id, board.id])).rows;
    for (const owner of owners) {
      const who = user.display_name || user.username;
      const name = liveName(board);
      await notify.boardEvent({
        target: owner, actor: user, kind: 'access_request', boardId: board.id, boardName: name, excerpt: message, origin: await originOf(req),
        mailText: {
          subject: `${who} bittet um Zugriff auf „${name}“`, title: 'Anfrage für ein Board', label: 'Anfrage ansehen', hash: '#share',
          lines: [`${who} bittet um Zugriff auf das Board „${name}“ (gewünscht: ${ROLE_FRAGMENT[wanted]}).`, ...(message ? [`„${message}“`] : []), 'Annehmen oder ablehnen kannst du die Anfrage im Teilen-Dialog des Boards.'],
        },
      });
    }
    json(res, 201, { ok: true });
  });

  // Eigene offene Anfrage zurückziehen
  r.route('DELETE', '/api/boards/:id/access-request', async (req, res, { params }) => {
    const { user, board } = await requestTarget(req, params.id);
    await accessRequests.remove(board.id, user.id);
    json(res, 200, { ok: true });
  });

  // Offene Anfragen für den Besitzer und verwaltende Bearbeitende; die E-Mail-Adresse sieht wie bei Mitgliedern nur der Besitzer selbst
  r.route('GET', '/api/boards/:id/access-requests', async (req, res, { params }) => {
    const { board, user } = await requireManager(req, params.id);
    const requests = await accessRequests.listFor(board.id);
    if (!boards.isMainOwner(board, user)) for (const q of requests) delete q.user.email;
    json(res, 200, { requests });
  });

  // Anfrage annehmen (mit Rolle) oder ablehnen; die anfragende Person wird benachrichtigt
  r.route('POST', '/api/boards/:id/access-requests/:qid', async (req, res, { params }) => {
    await auth.requireUser(req); // vor dem Körper; welches Recht nötig ist, hängt von ihm ab
    const body = await readJson(req);
    const { board, user } = await requireManager(req, params.id, { archived: body.action === 'deny' });
    if (!['grant', 'deny'].includes(body.action)) throw new HttpError(400, 'Unbekannte Aktion.');
    const row = await accessRequests.take(board.id, params.qid);
    if (!row) throw new HttpError(404, 'Diese Anfrage gibt es nicht mehr.');
    const target = await db.one(`SELECT * FROM users WHERE id = $1 AND status = 'active' AND role <> 'guest'`, [row.user_id]);
    const had = target && await db.one('SELECT role FROM board_members WHERE board_id = $1 AND user_id = $2', [board.id, target.id]);
    // Inzwischen Besitzer oder Mitbesitzer: Die Anfrage ist erledigt, die Rolle sinkt dadurch nicht
    if (!target || String(target.id) === String(board.owner_id) || had?.role === 'owner') return json(res, 200, { ok: true, gone: true });
    const who = user.display_name || user.username;
    const name = liveName(board);
    const origin = await originOf(req);
    if (body.action === 'grant') {
      const role = accessRequests.ROLES.includes(body.role) ? body.role : row.role;
      await db.query(
        `INSERT INTO board_members (board_id, user_id, role) VALUES ($1, $2, $3)
         ON CONFLICT (board_id, user_id) DO UPDATE SET role = EXCLUDED.role WHERE board_members.role <> 'owner'`, [board.id, target.id, role]);
      boards.kickUser(board.id, target.id);
      audit.log(req, 'access_granted', { userId: target.id, actorId: user.id, details: { board: board.id, role } });
      await notify.boardEvent({
        target, actor: user, kind: 'access_granted', boardId: board.id, boardName: name, excerpt: name, origin,
        mailText: { subject: `${who} hat dir Zugriff auf „${name}“ gegeben`, title: 'Zugriff erteilt', lines: [`${who} hat deine Anfrage angenommen: Du hast jetzt Zugriff auf das Board „${name}“ (${ROLE_FRAGMENT[role]}).`] },
      });
      return json(res, 200, { ok: true, role });
    }
    audit.log(req, 'access_denied', { userId: target.id, actorId: user.id, details: { board: board.id } });
    // Ohne Zugriff erfährt die Person weder Namen des Boards noch, wem es gehört – nur die Adresse, die sie schon kennt
    const { role: now } = await boards.access(board.id, target);
    await notify.boardEvent(now
      ? { target, actor: user, kind: 'access_denied', boardId: board.id, boardName: name, excerpt: name, origin,
        mailText: { subject: 'Deine Zugriffsanfrage wurde abgelehnt', title: 'Anfrage abgelehnt', lines: [`${who} hat deine Anfrage für das Board „${name}“ abgelehnt.`] } }
      : { target, actor: { id: null, display_name: '' }, kind: 'access_denied', excerpt: `/board/${board.id}`, origin,
        mailText: { subject: 'Deine Zugriffsanfrage wurde abgelehnt', title: 'Anfrage abgelehnt', lines: [`Deine Anfrage für das Board ${origin}/board/${board.id} wurde abgelehnt.`] } });
    json(res, 200, { ok: true });
  });

  /* ---------------- Sprechernotizen ---------------- */

  // Nur ab Bearbeiten: Wer zusieht, soll weder Text noch Vorhandensein einer Notiz erfahren
  r.route('GET', '/api/boards/:id/slide-notes', async (req, res, { params }) => {
    const { board, user, role } = await requireRole(req, params.id, 'editor');
    json(res, 200, { notes: await slideNotes.list(board.id, user, role) });
  });

  r.route('PUT', '/api/boards/:id/slide-notes/:eid', async (req, res, { params }) => {
    const { board, user, role } = await requireRole(req, params.id, 'editor');
    auth.rateLimit('slide-notes:' + user.id, 120, 60000);
    json(res, 200, await slideNotes.save(board.id, params.eid, user, role, await readJson(req, 64 * 1024)));
  });

  /* ---------------- Notizfeld zum Board ---------------- */

  r.route('GET', '/api/boards/:id/board-notes', async (req, res, { params, url }) => {
    const { board } = await requireRole(req, params.id, 'viewer', { guests: true });
    json(res, 200, await boardNotes.get(board.id, url.searchParams.get('saved')));
  });

  r.route('PUT', '/api/boards/:id/board-notes', async (req, res, { params }) => {
    const { board, user, role } = await requireRole(req, params.id, 'editor');
    auth.rateLimit('board-notes:' + user.id, 150, 60000);
    json(res, 200, await boardNotes.save(board.id, user, role, await readJson(req, 512 * 1024)));
  });

  /* ---------------- Inhalt von Dokumenten ---------------- */

  r.route('GET', '/api/boards/:id/docs/:eid', async (req, res, { params, url }) => {
    const { board, user, role } = await requireRole(req, params.id, 'viewer', { guests: true });
    auth.rateLimit('docs-read:' + user.id, 600, 60000);
    json(res, 200, await boardDocs.get(board.id, params.eid, user, role, url.searchParams.get('saved'), url.searchParams.get('gone') === '1'));
  });

  r.route('PUT', '/api/boards/:id/docs/:eid', async (req, res, { params }) => {
    const { board, user, role } = await requireRole(req, params.id, 'editor', { guests: true });
    auth.rateLimit('docs:' + user.id, 240, 60000);
    json(res, 200, await boardDocs.save(board.id, params.eid, user, role, await readJson(req, 2 * 1024 * 1024)));
  });

  /* ---------------- Synchronisierte Kopien ---------------- */

  // Hier ist das Board das Original: Kennung für eine Kopie anlegen. Sie allein gewährt nichts, darum genügt, wer ansehen und kopieren darf.
  r.route('POST', '/api/boards/:id/synced', async (req, res, { params }) => {
    const { board, user, role } = await requireRole(req, params.id, 'viewer', { archived: true, copy: true });
    auth.rateLimit('synced-create:' + user.id, 60, 60000);
    json(res, 200, await synced.create(board.id, user, role, (await readJson(req, 64 * 1024)).ids));
  });

  // Hier ist es das Board mit den Kopien. Das Original gilt durch das Ansehen einer Kopie nicht als benutzt oder besucht.
  r.route('GET', '/api/boards/:id/synced', async (req, res, { params, url }) => {
    const { board, user, role } = await requireRole(req, params.id, 'viewer', { guests: true, usage: false });
    auth.rateLimit('synced:' + user.id, 300, 60000);
    json(res, 200, await synced.read(board.id, user, role, url.searchParams.get('refs'), () => auth.freshUser(req)));
  });

  r.route('GET', '/api/boards/:id/synced/:ref', async (req, res, { params }) => {
    const { board, user, role } = await requireRole(req, params.id, 'editor');
    auth.rateLimit('synced-detach:' + user.id, 60, 60000);
    json(res, 200, await synced.detach(board.id, user, role, params.ref));
  });

  /* ---------------- Vorschaubild ---------------- */

  r.route('GET', '/api/boards/:id/thumb', async (req, res, { params }) => {
    // Die Übersicht lädt Vorschaubilder von selbst, benutzt ist das Board damit nicht
    await requireRole(req, params.id, 'viewer', { usage: false });
    const row = await db.one('SELECT thumbnail FROM boards WHERE id = $1', [params.id]);
    if (!row || !row.thumbnail) throw new HttpError(404, 'Kein Vorschaubild');
    sendPrivate(req, res, row.thumbnail, { 'Content-Type': 'image/png' });
  });

  r.route('PUT', '/api/boards/:id/thumb', async (req, res, { params }) => {
    const { user, role } = await requireRole(req, params.id, 'editor');
    const txt = await readBody(req, MAX_THUMB * 1.4);
    const m = /^data:image\/png;base64,(.+)$/.exec(txt);
    if (!m) throw new HttpError(400, 'PNG-Data-URL erwartet');
    const reason = await uploads.checkDataUrl(txt, { req, kind: 'Vorschaubild' });
    if (reason) throw new HttpError(422, reason, 'upload_rejected');
    // Wie im Browser: kein Bild, solange die Moderation das Bearbeiten sperrt oder private Beiträge entstehen. Erst hier, denn beides kann eben begonnen haben.
    await checkModeration(params.id, user, role);
    if ((await boards.load(params.id))?.session.privateMode?.active) throw new HttpError(409, 'Während des privaten Modus entsteht kein Vorschaubild.');
    await db.query('UPDATE boards SET thumbnail = $2 WHERE id = $1', [params.id, Buffer.from(m[1], 'base64')]);
    json(res, 200, { ok: true });
  });

  /* ---------------- Echtzeit ---------------- */

  r.route('GET', '/api/boards/:id/events', async (req, res, { params, url }) => {
    // Abbruch durch den Client schon während der Datenbankabfragen erkennen
    let closed = false;
    res.on('close', () => (closed = true));
    // Ein EventSource kann keine Kopfzeilen senden. Vor der Rolle, denn die andere Person hat vielleicht gar keinen Zugriff.
    auth.assertSamePerson(await auth.requireUser(req, { guests: true }), url.searchParams.get('as'));
    const { user, role } = await requireRole(req, params.id, 'viewer', { guests: true });
    if (!boards.validId(url.searchParams.get('client'))) throw new HttpError(400, 'client fehlt');
    const poll = url.searchParams.get('transport') === 'poll';
    // Kennt den Inkognito-Modus: kennzeichnet, was darin entstand. Seiten von vor dem Update nicht, siehe lateOld in lib/boards.js
    const old = url.searchParams.get('incognito') !== '1', raw = url.searchParams.get('client');
    const form = url.searchParams.get('fields'), fields = form === '1' || form === '2', msgs = form === '2'; // Der Browser versteht Änderungen einzelner Felder (siehe partial in lib/boards.js)
    const order = url.searchParams.get('order') === '1'; // Er kennt umgeordnete Tabellenzeilen (siehe withoutOrder in lib/boards.js)
    if (!poll) {
      // Stream sofort öffnen – noch vor dem (bei großen Boards evtl. langsamen) Laden. Das Polster am Anfang hilft
      // Proxys und Virenscannern, die Daten erst ab einigen KB weitergeben; „stream“ zeigt dem Browser, dass Ereignisse
      // durchkommen, damit er nicht vorschnell auf Long-Polling wechselt.
      // Fehler auf dieser Verbindung gehen nur sie etwas an
      res.on('error', () => {});
      res.writeHead(200, {
        'Content-Type': 'text/event-stream',
        'Cache-Control': 'no-cache, no-transform',
        Connection: 'keep-alive',
        'X-Accel-Buffering': 'no',
      });
      safeWrite(res, ':' + ' '.repeat(2048) + '\nretry: 2000\n\ndata: {"type":"stream"}\n\n');
    }
    // Fehler nach dem Öffnen des Streams lassen sich nicht mehr als HTTP-Status melden
    const fail = (status, message) => {
      if (poll) throw new HttpError(status, message);
      res.end();
    };
    const b = await boards.load(params.id);
    if (!b) return fail(404, 'Board nicht gefunden.');
    let clientId = boards.connId(b.id, user.id, raw);
    // Eine Verbindung, die diese ersetzt, zählt nicht, wohl aber alle beendeten, die noch nicht abgenommen sind
    if (user.role !== 'admin' && boards.openStreams(b.id, user.id) - (boards.client(b.id, clientId) ? 1 : 0) >= MAX_CONNECTIONS) return fail(429, 'Du hast dieses Board zu oft gleichzeitig geöffnet.');
    const info = {
      clientId,
      userId: String(user.id),
      name: (user.display_name || user.username) + (user.role === 'guest' ? ' (Gast)' : ''),
      color: user.color,
      viewOnly: !boards.canEdit(role),
      role,
      guest: user.role === 'guest',
    };
    // Letzter Besuch (für „Änderungen seit deinem letzten Besuch“); ein Wiederverbinden innerhalb von 30 Minuten
    // zählt nicht als neuer Besuch
    const prevVisit = await db.one('SELECT visited_at, previous_visit_at FROM board_visits WHERE board_id = $1 AND user_id = $2', [b.id, user.id]).catch(() => null);
    const lastVisit = prevVisit ? new Date(Date.now() - new Date(prevVisit.visited_at) > 30 * 60000 ? prevVisit.visited_at : prevVisit.previous_visit_at || 0).getTime() || null : null;
    // Gehört das Board zu einer Serie? Nur, wer die vorherige Retro öffnen darf, erfährt davon, und niemand ihre Kennung (previous-actions prüft selbst)
    const prevRetro = !!b.prevRetroId && !!(await boards.access(b.prevRetroId, user)).role;
    if (user.role !== 'guest') await boardFollows.seen(b.id, user.id).catch(() => {});
    // Der Takt läuft schon beim Warten: So bleibt die Leitung auch durch Proxys offen. Als Nachricht statt als Kommentarzeile: Nur so bemerkt der
    // Browser, wenn eine tote Leitung nichts mehr bringt
    const ping = poll ? null : setInterval(() => safeWrite(res, 'data: {"type":"ping"}\n\n'), 20000);
    res.on('close', () => clearInterval(ping));
    if (closed) return clearInterval(ping);
    let leave;
    try {
      leave = await greetings[poll ? 'poll' : 'stream'](user.id, res, user.role === 'guest' ? payer(req) : null);
    } catch (e) {
      if (poll) throw e;
      return res.end(); // Der Browser verbindet sich von selbst neu
    }
    res.on('close', leave);
    if (closed) return leave();
    // Während des Ladens kann der Zugriff geendet haben: Diese Verbindung stand noch nicht im Raum, die Trennung hätte sie verfehlt
    // Das gilt auch noch, während diese Prüfung läuft: Ein Entzug kennzeichnet die Verbindung im Aufbau. Dann wird noch einmal geprüft.
    let arrival, now;
    for (let round = 0; round < 5; round++) {
      arrival = boards.arriving(b.id, { uid: String(user.id), role, sid: req._sid });
      try {
        const fresh = await auth.freshUser(req);
        now = fresh ? (await boards.access(b.id, fresh)).role : null;
      } finally {
        boards.arrived(arrival);
      }
      if (now !== role || !arrival.ended) break;
    }
    if (now !== role) return fail(403, 'Du hast keinen Zugriff auf dieses Board.');
    if (arrival.ended) return fail(409, 'Keine aktive Verbindung zum Board.');
    // Beim Warten auf Platz kann das Board entladen und neu geladen worden sein. Der Browser verbindet sich dann von selbst mit dem neuen.
    if (boards.cache.get(b.id) !== b) return fail(409, 'Keine aktive Verbindung zum Board.');
    // Bis zum Eintritt in den Raum kein await mehr.
    // Erst nach dem letzten await prüfen: Ein Abbruch davor löst „close“ aus, bevor der Handler unten hängt – die Verbindung bliebe
    // sonst als Geist im Raum (samt Ping-Zeitgeber)
    if (closed) return;
    // Endete der Inkognito-Modus inzwischen, gelten neue Kennungen. Danach steht die gültige immer in info (renewConnections in lib/boards.js).
    clientId = info.clientId = boards.connId(b.id, user.id, raw);
    const hello = (peers, more = {}) => boards.greeting(b, user.id, boards.isFacilitator(b, user.id, role), role, (stand) => {
      const board = { ...stand, prevRetro };
      if (old && board.session.presentation) board.session = { ...board.session, presentation: boards.presentationFor(board.session.presentation, { old, raw, user: info }) };
      return { type: 'hello', serverTime: Date.now(), version: VERSION, role, archived: b.archived, me: info, lastVisit, seq: b.opSeq, board, save: boards.saveState(b), peers, ...boards.structsSince(b, user.id, role, clientId, order), took: boards.tookOf(b, clientId), stands: boards.standsOf(b, clientId), ...more, ...mineFor(b, user, role) };
    });
    const visit = () => db.query(`INSERT INTO board_visits (board_id, user_id) VALUES ($1, $2)
              ON CONFLICT (board_id, user_id) DO UPDATE SET
                previous_visit_at = CASE WHEN board_visits.visited_at < now() - interval '30 minutes' THEN board_visits.visited_at ELSE board_visits.previous_visit_at END,
                visited_at = now()`, [b.id, user.id]).catch(() => {});
    // Beim Verlassen: „letzter Besuch“ ist das Ende, nicht der Beginn der Sitzung
    const leftAt = () => db.query('UPDATE board_visits SET visited_at = now() WHERE board_id = $1 AND user_id = $2', [b.id, user.id]).catch(() => {});

    // Rückfall-Transport: Long-Polling (falls Server-Sent Events blockiert werden)
    if (poll) {
      const ch = new boards.PollChannel();
      const peers = boards.join(b.id, clientId, { res: ch, user: info, role, uid: String(user.id), sid: req._sid, fields, msgs, order, raw, old });
      ch.onClose(() => {
        if (boards.leave(b.id, info.clientId, ch)) boards.announce(b.id, { type: 'leave', clientId: info.clientId });
        leftAt();
      });
      boards.announce(b.id, { type: 'join', user: info }, clientId);
      visit();
      // Solange die Begrüßung unterwegs ist, holt der Browser nichts ab. Danach ist ein Rest noch in den Leitungen, darum richtet sich die Frist nach der Größe.
      ch.greeting = true;
      return sendParts(res, [Buffer.from('{"messages":['), ...hello(peers, { transport: 'poll' }), Buffer.from(`],"channel":${JSON.stringify(ch.key)}}`)], (bytes) => {
        ch.greeting = false;
        ch.lastPoll = Date.now();
        if (res.destroyed) ch.expect(0, POLL_GONE_MS);
        else ch.expect(bytes);
        leave();
      });
    }

    const peers = boards.join(b.id, clientId, { res, user: info, role, uid: String(user.id), sid: req._sid, fields, msgs, order, raw, old });
    safeWrite(res, [Buffer.from('data: '), ...hello(peers), Buffer.from('\n\n')], leave);
    boards.announce(b.id, { type: 'join', user: info }, clientId);
    visit();
    res.on('close', () => {
      if (boards.leave(b.id, info.clientId, res)) boards.announce(b.id, { type: 'leave', clientId: info.clientId });
      leftAt();
    });
  });

  // Nachrichten abholen (Long-Polling): antwortet sofort, wenn etwas vorliegt, sonst nach spätestens 25 s
  r.route('GET', '/api/boards/:id/poll', async (req, res, { params, url }) => {
    const user = await auth.requireUser(req, { guests: true });
    const clientId = boards.connId(params.id, user.id, url.searchParams.get('client'));
    const c = boards.client(params.id, clientId), channel = url.searchParams.get('channel');
    if (!c || !c.res.poll || c.uid !== String(user.id) || c.res.ended || (channel && channel !== c.res.key)) {
      const last = boards.takeFarewell(params.id, clientId, user.id, channel);
      if (last && last.length) return json(res, 200, { messages: last });
      throw new HttpError(410, 'Verbindung beendet – bitte neu verbinden.');
    }
    const ch = c.res;
    res._owed = true; // Abgeholte Nachrichten gibt es nicht noch einmal
    if (res.destroyed) return; // schon während der Prüfung abgerissen: Der Kanal wartet weiter auf die nächste Abfrage
    ch.polled();
    const round = (ch.rounds = (ch.rounds || 0) + 1);
    if (!ch.queue.length) {
      ch.wake(); // eine evtl. noch wartende ältere Abfrage freigeben
      await new Promise((resolve) => {
        const answer = () => {
          clearTimeout(t);
          if (ch.waiter === answer) ch.waiter = null;
          resolve();
        };
        const t = setTimeout(answer, 25000);
        ch.waiter = answer;
        res.on('close', () => {
          if (ch.waiter !== answer) return;
          answer();
          // Abgerissen, statt beantwortet: Tab zu oder Netz weg. Kommt keine neue Abfrage, ist die Person gegangen. Zuverlässiger
          // als eine Abmeldung beim Schließen, die Browser verwerfen dürfen; auch nach einem Absturz des Tabs.
          ch.expect(0, POLL_GONE_MS);
        });
      });
    }
    if (ch.rounds !== round) return json(res, 200, { messages: [] }); // Eine neuere Abfrage hat übernommen und bekommt die Nachrichten
    ch.lastPoll = Date.now();
    if (res.destroyed) return;
    ch.expect(json(res, 200, { messages: ch.take() }));
  });

  r.route('POST', '/api/boards/:id/ops', async (req, res, { params }) => {
    const user = await auth.requireUser(req, { guests: true }), large = largeSlot(String(user.id));
    try {
      await postOps(req, res, params, user, large);
    } finally {
      large.leave();
    }
  });

  async function postOps(req, res, params, user, large) {
    // Große Anfragen nur von Personen annehmen, die mit dem Board verbunden sind (oder es eben noch waren, siehe lateClient)
    const NOT_CONNECTED = () => new HttpError(409, 'Keine aktive Verbindung zum Board.', 'not_connected');
    if (!boards.isConnected(params.id, user.id) && !boards.wasHere(params.id, user.id)) throw NOT_CONNECTED();
    // Wer nichts bearbeiten darf, schickt nur Stimmen, Reaktionen, Kommentare und eigene Notizen
    const limit = boards.canEdit(boards.highestRole(params.id, user.id)) ? { max: MAX_BODY, weight: WEIGHT.ops } : { max: MAX_SMALL_OPS, weight: WEIGHT.json / 2 };
    // Bilder reisen im Paket mit: Über langsame Leitungen gilt darum ein Mindesttempo statt der festen Frist, sonst käme ein großes nie an
    const body = await readJson(req, limit.max, { steady: true, patient: true, pace: BODY_LIMITS.opsBytesPerSecond, large, weight: limit.weight });
    if (!Array.isArray(body.ops)) throw new HttpError(400, 'ops fehlt');
    // Dasselbe Paket noch einmal, weil die Antwort ausblieb: nicht zweimal ausführen (lib/ops-seen.js). Fenster von vor 4.55.2 nennen keine Kennung.
    const packet = boards.validId(body.packet) ? body.packet : null;
    let b, known;
    for (;;) {
      b = await boards.load(params.id);
      if (!b) throw new HttpError(404, 'Board nicht gefunden.');
      known = packet ? opsSeen.find(b.id, user.id, packet) : undefined;
      if (!known?.running) break;
      await known.running;
      await recheck(req);
    }
    // Operationen nur von einer aktiven Verbindung desselben Benutzers. Bis hierher kein await seit dem letzten Blick auf das Paket.
    const id = boards.connId(params.id, user.id, body.clientId);
    let client = boards.client(params.id, id);
    if (client && client.uid !== String(user.id)) throw NOT_CONNECTED();
    if (known) {
      if (!client) throw NOT_CONNECTED();
      return json(res, 200, repeated(b, known.note, user, client));
    }
    const once = packet ? opsSeen.begin(b.id, user.id, packet) : null;
    if (packet && !once) throw new HttpError(429, 'Zu viele Anfragen. Bitte warte kurz.');
    const state = { applied: false };
    let release = client ? boards.hold(b.id, client) : null; // Ab hier findet ein Entzug diese Verbindung, auch wenn die Person inzwischen geht
    try {
      if (!client) {
        client = boards.lateClient(params.id, id, user.id, req._sid);
        if (client) release = boards.hold(b.id, client);
        // Die Verbindung ist schon weg, ein Entzug hätte sie nicht mehr getrennt: Es zählt das Recht von jetzt
        if (!client || (await boards.access(b.id, user)).role !== client.role || client.ended) throw NOT_CONNECTED();
      }
      // Der Live-Stream hat dem Browser gemeldet, dass es ohne Ablehnung ausgeführt ist (noteTook), hier weiß es seit einem Neustart niemand mehr. Ist es gespeichert, überschriebe
      // eine zweite Ausführung, was andere seither geändert haben. Nur Kommentare entstehen erst nach der Meldung; ihre Kennung (key) verhindert doppelte.
      const executed = !!once && boards.holdsStand(b, body.done), patched = executed ? body.ops.filter((o) => o?.op === 'patch').map((o) => o.id) : [];
      if (executed) body.ops = body.ops.filter((o) => o?.op === 'comment');
      const { status = 200, data } = await takeOps(req, { user, client, b, body }, state);
      if (executed && status === 200) {
        const unknown = boards.unknownTo(b, user.id, client.role), gone = patched.filter((id) => !b.elements.has(id) || unknown.has(id));
        Object.assign(data, { known: true, seq: b.opSeq, renew: true, ...(gone.length ? { gone } : {}) });
      }
      if (state.applied) once?.done(opsSeen.noteOf(data));
      else once?.failed();
      json(res, status, data);
    } catch (e) {
      // Vor dem Übernehmen gescheitert: Das Paket darf noch einmal kommen. Danach gilt es als ausgeführt, der Browser holt sich den gültigen Stand
      if (state.applied) once?.done(opsSeen.noteOf({ error: true }));
      else once?.failed();
      throw e;
    } finally {
      release?.();
    }
  }

  // Antwort auf ein Paket, das schon ausgeführt ist. client: geltende Verbindung, ihre Rechte sind die von jetzt. Inhalte stehen hier keine.
  function repeated(b, note, user, client) {
    const unknown = boards.unknownTo(b, user.id, client.role);
    return {
      ok: true, known: true, seq: note.seq,
      ...(note.rejected.length ? { rejected: note.rejected } : {}),
      ...(note.gone.length ? { gone: note.gone.filter((id) => !b.elements.has(id) || unknown.has(id)) } : {}),
      ...(note.heldComments.length ? { heldComments: note.heldComments } : {}),
      ...(note.again.length ? { again: note.again } : {}),
      ...(note.refusedComments.length ? { refusedComments: note.refusedComments } : {}),
      ...(note.refused ? { error: i18n.tr('Ein Teil deiner letzten Änderungen wurde nicht übernommen.') } : {}),
      ...(note.undone?.length ? { undone: note.undone } : {}),
      ...(note.renew ? { renew: true } : {}),
      save: boards.saveState(b),
    };
  }

  // Ein Paket prüfen und übernehmen. state.applied: Ab da ist es ausgeführt, auch wenn danach noch etwas scheitert. Liefert { status, data }.
  async function takeOps(req, { user, client, b, body }, state) {
    boards.assertWritable(b); // auch Stimmen, Schätzwerte, Umfragen, Reaktionen und Kommentare
    // Im Inkognito-Modus entstanden: bleibt namenlos, auch wenn er während der Anfrage endet. Das Kennzeichen des Browsers gilt nur für
    // Verbindungen, die beim Ende dabei waren (mayBeLate). Sonst geschieht nichts, und der Browser fragt, was mit den Änderungen werden soll.
    const { clientId } = client.user; // erst hier: Mit dem Ende des Modus ändert sie sich
    let nameless = boards.isIncognito(b), graceOld = false;
    if (!nameless && body.incognito === true) {
      const TOO_LATE = 'Der Inkognito-Modus ist beendet. Diese Änderungen lassen sich nicht mehr ohne Namen übernehmen.';
      if (!boards.mayBeLate(b, clientId)) throw new HttpError(409, TOO_LATE, 'incognito_over');
      // Ein Teil davon würde Elemente mit Namen zerstören: Der Browser stellt nur diesen zurück und schickt den Rest noch einmal
      const ids = boards.lateConflicts(b, body.ops, String(user.id), boards.unknownTo(b, user.id, client.role));
      if (ids.length) return { status: 409, data: { error: i18n.tr(TOO_LATE), code: 'incognito_over', ids } };
      nameless = true;
    } else if (!nameless && boards.lateOld(b, client)) nameless = graceOld = true;
    else if (!nameless) boards.endLate(b, clientId);
    const contributor = boards.isContributor(client.role);
    const collab = contributor ? (await settings.get()).collab : null;
    if (contributor && !collab.guestContributions) throw new HttpError(403, 'Die Stufe „Beiträge“ ist in dieser Installation abgeschaltet.');
    // Stimmen und Schätzwerte dürfen auch Betrachter abgeben, Kommentare ab der Rolle „Kommentieren“
    const votes = body.ops.filter((o) => o && o.op === 'vote');
    const estimates = body.ops.filter((o) => o && o.op === 'estimate');
    const commentOps = body.ops.filter((o) => o && o.op === 'comment');
    // Umfrage-Stimmen, Lean-Coffee-Daumen und Reaktionen dürfen alle Teilnehmenden abgeben (auch Betrachter)
    const OPEN_OPS = new Set(['vote', 'voteDone', 'estimate', 'comment', 'pollVote', 'romanVote', 'react', 'sticker', 'flip', 'scaleVote']);
    const doneOps = body.ops.filter((o) => o && o.op === 'voteDone');
    const lightOps = body.ops.filter((o) => o && ['pollVote', 'romanVote', 'react', 'sticker', 'flip', 'scaleVote'].includes(o.op));
    let rest = body.ops.filter((o) => o && !OPEN_OPS.has(o.op));
    const asked = rest;
    const reply = {};
    // Vor allen Prüfungen, die Datenbank oder Virenscanner beschäftigen
    if (rest.length && !boards.canEdit(client.role) && !contributor) throw new HttpError(403, 'Du darfst dieses Board nur ansehen.');
    // Welche der neu angehängten Dateien gibt es auf diesem Board? Alle anderen (etwa aus einem anderen Board eingefügt) erscheinen als
    // „nicht verfügbar“. Ob die Person sie verwenden darf, entscheidet applyOps.
    const names = (v) => !!v && typeof v === 'object' && (!!v.fileId || Object.keys(v).some((k) => CARD_FILE_RE.test(k)));
    const wanted = rest.some((o) => names(o.el) || names(o.set)) ? boards.expandPatches(b, rest).filter((o) => o.op === 'upsert').flatMap((o) => fileIdsOf(o.el)) : [];
    const attached = await files.existing(b.id, wanted, { used: true });
    const facilitators = await boards.facilitatorsAmong(b.id, rest.filter((o) => o.op === 'moderation' && o.addFacilitator).map((o) => o.addFacilitator));
    // Kommt ein Dokument zurück, dessen Inhalt nur noch die Datenbank kennt? Der Browser hat ihn nie.
    const docs = boards.canEdit(client.role) ? await boardDocs.lost(b, rest, String(user.id), client.role) : null;
    const recalled = await deletedElements.recall(b, rest, user.id, client.role);
    // Hochgeladene Bilder vor dem Übernehmen prüfen (Dateityp + Virenscan). Feldänderungen ergeben ihr Ergebnis erst auf dem
    // aktuellen Stand, und der kann sich während der Prüfung ändern: Darum wird geprüft, bis nichts Ungeprüftes mehr übrig ist.
    // Zwischen dem letzten Durchlauf und dem Übernehmen liegt kein await.
    if (boards.canEdit(client.role)) {
      const verified = new Set();
      for (let round = 0; ; round++) {
        const todo = boards.uncheckedImages(b, rest, verified);
        if (!todo.length) break;
        const rejected = await uploads.checkPending(todo, verified, { req, userId: user.id }, round);
        const bad = new Set(rejected.map((x) => x.id)); // Zu einem Element mit abgelehntem Bild gilt nichts aus dem Paket
        if (rejected.length) {
          rest = rest.filter((o) => !(o.op === 'upsert' && o.el && bad.has(o.el.id)) && !(o.op === 'patch' && bad.has(o.id)));
          reply.rejected = [...(reply.rejected || []), ...rejected.map(spoken)];
        }
      }
    }
    // Während der Prüfungen oben kann der Zugriff geendet oder sich die Rolle geändert haben. Ab hier folgt bis zu den Kommentaren kein await.
    if (client.ended) throw new HttpError(409, 'Keine aktive Verbindung zum Board.', 'not_connected');
    // Ebenso kann ein Wiederherstellen begonnen oder geendet haben: Änderungen, auch Stimmen und Reaktionen, gingen sonst still verloren
    boards.assertWritable(b);
    state.applied = true;
    recalled();
    if (rest.length) {
      // Beiträge: Welche Operation erlaubt ist, entscheidet applyOps je Operation
      // Kein await zwischen Prüfen, Anwenden und Übernehmen: Änderungen anderer dürfen nicht dazwischenrutschen
      const unknown = boards.unknownTo(b, user.id, client.role);
      const gone = rest.filter((o) => o.op === 'patch' && (!b.elements.has(o.id) || unknown.has(o.id))).map((o) => o.id);
      if (gone.length) reply.gone = gone;
      const dropped = [];
      if (contributor) {
        // Löschen gibt das Kontingent frei: Ohne diese Grenze ließe sich der Verlauf mit Anlegen und Löschen fluten.
        // Änderungen an eigenen Notizen laufen in Verlauf und an alle Verbundenen. 50 je Sekunde sind mehr, als Tippen und Ziehen erzeugen.
        rest = rest.filter((o) => {
          const id = o.op === 'upsert' ? o.el?.id : o.id;
          if (!boards.validId(id) || !['upsert', 'patch', 'ttext'].includes(o.op)) return true;
          const isNew = o.op === 'upsert' && !b.elements.has(id);
          if (!isNew && b.owners.get(id) !== String(user.id)) return true;
          try {
            if (isNew) auth.rateLimit('guest-note:' + user.id, 60, 60000);
            else auth.rateLimit('guest-note-change:' + user.id, 3000, 60000);
            return true;
          } catch (e) {
            if (!e.status) throw e;
            reply.error = i18n.tr(e.message);
            // Eingaben holt der Browser selbst nach: Ohne Bestätigung fragt er nach und sendet sie erneut
            if (o.op !== 'ttext') dropped.push(isNew || unknown.has(id) ? { op: 'delete', id } : { op: 'upsert', el: b.elements.get(id) });
            return false;
          }
        });
      }
      const kept = new Set(rest), missing = [...gone, ...asked.filter((o) => !kept.has(o)).map((o) => (o.op === 'upsert' ? o.el?.id : o.id))];
      Object.assign(reply, boards.applyOps(b, boards.expandPatches(b, rest, String(user.id), unknown), { ...client, files: attached, docs, facilitators, incognito: nameless,
        // Der Live-Stream nennt der Person ihr eigenes Paket (noteTook), aber nur als ganz übernommen, wenn hier nichts davon wegfiel
        packet: boards.validId(body.packet) ? body.packet : null, partial: missing.length > 0, missing,
        // Was erst danach an die Reihe kommt, kann noch abgelehnt werden. Kommentare zählen nicht, sie laufen auch bei einem ausgelassenen Paket.
        later: asked.length + commentOps.length < body.ops.length, ...(contributor ? { noteLimit: collab.guestNoteLimit } : {}) }));
      if (dropped.length) reply.revert = [...(reply.revert || []), ...dropped];
    }
    // Abstimmen dürfen alle, und jede Stimme geht an alle: je Anfrage und Minute begrenzt, verteilt wird nur der Endstand
    let mayVote = true;
    if (votes.length || doneOps.length || estimates.length || lightOps.some((o) => !['react', 'sticker', 'flip'].includes(o.op))) {
      try {
        auth.rateLimit(`vote:${user.id}:${b.id}`, 600, 60000);
      } catch (e) {
        if (!e.status) throw e;
        mayVote = false;
        reply.error = i18n.tr(e.message);
        if (votes.length && b.session.voting) reply.voting = boards.votingView(b, user.id, client.role);
      }
    }
    if (mayVote && votes.length) {
      let changed = false;
      for (const v of votes.slice(0, 200)) changed = boards.applyVote(b, v, user.id, client.role) || changed;
      if (b.session.voting) reply.voting = boards.votingView(b, user.id, client.role);
      if (changed) boards.sendOwnVotes(b, user.id);
    }
    if (mayVote && doneOps.length) {
      boards.applyVoteDone(b, doneOps.at(-1).done, user.id);
      if (b.session.voting) reply.voting = boards.votingView(b, user.id, client.role);
    }
    // Inkognito: Schätzwerte, Umfragen und Reaktionen tragen Namen. Sticker und Wendekarten nicht. Was dieses Paket selbst eingeschaltet hat, gilt schon.
    nameless = nameless || boards.isIncognito(b);
    if (nameless && (estimates.length || lightOps.some((o) => !['sticker', 'flip'].includes(o.op)))) reply.blocked = 'incognito';
    // Beim Schätzen zählt nur der letzte Wert
    if (mayVote && !nameless && estimates.length && boards.applyEstimate(b, estimates.at(-1), user)) boards.sendEstimation(b);
    const light = new Set();
    for (const o of lightOps.slice(0, 50)) {
      if (nameless && !['sticker', 'flip'].includes(o.op)) continue;
      if (!['react', 'sticker', 'flip'].includes(o.op) && !mayVote) continue;
      if (o.op === 'pollVote') boards.applyPollVote(b, o, user, light);
      else if (o.op === 'romanVote') boards.applyRomanVote(b, o, user, light);
      else if (o.op === 'scaleVote') {
        const done = boards.applyScaleVote(b, o, user, client.role);
        if (done === true) (reply.scaleVotes = reply.scaleVotes || []).push({ id: o.id, value: o.value });
        else reply.error = i18n.tr(done);
      } else if (['react', 'sticker', 'flip'].includes(o.op)) {
        // Die Änderungen des Pakets sind übernommen: Eine Drosselung darf die Antwort nicht mehr zur Ablehnung machen
        try {
          auth.rateLimit('react:' + user.id, 300, 60000);
          if (o.op === 'react') boards.applyReaction(b, o, user, client.role, light);
          else boards.applySticker(b, o, user, client.role, light, nameless);
        } catch (e) {
          if (!e.status) throw e;
          reply.error = i18n.tr(e.message);
        }
      }
    }
    if (reply.scaleVotes) boards.sendScaleVotes(b, user.id);
    boards.sendLight(b, light);
    if (commentOps.length) {
      const origin = await originOf(req);
      for (const o of commentOps.slice(0, 50)) {
        try {
          if (client.ended) throw new HttpError(409, 'Keine aktive Verbindung zum Board.', 'not_connected');
          // Ein Kommentar trägt immer einen Namen. Seiten von vor dem Update heben ihn nicht auf, darum nimmt der Server ihn kurz nach dem Ende an.
          if ((nameless && !graceOld) || boards.isIncognito(b)) throw new HttpError(403, boards.INCOGNITO_TEXT, 'incognito');
          auth.rateLimit('comment:' + user.id, 120, 60000);
          await comments.apply(b, o, { user, client, origin, hint: (text) => (reply.error = i18n.tr(text)) });
        } catch (e) {
          // Das Übrige des Pakets ist schon übernommen: Scheitert es hier an der Technik oder an der Verbindung, kommt nur dieser Beitrag noch einmal.
          // Seine Kennung (key) verhindert, dass er doppelt erscheint.
          const passing = !e.status || e.status >= 500 || e.code === 'not_connected' || b.restoring || b.removed || boards.cache.get(b.id) !== b;
          if (!e.status) log.error('Kommentar nicht übernommen', { boardId: b.id, err: e });
          if (passing && boards.validId(o.key)) {
            (reply.again = reply.again || []).push(o.key);
            continue;
          }
          reply.error = i18n.tr(e.status ? e.message : 'Der Kommentar konnte nicht gespeichert werden. Bitte versuche es noch einmal.');
          // Vor dem Modus geschrieben und erst jetzt angekommen: Der Browser hebt den Beitrag auf und schickt ihn danach
          if (e.code === 'incognito' && o.action === 'add' && boards.validId(o.id)) {
            (reply.heldComments = reply.heldComments || []).push(o.id);
            reply.error = i18n.tr('Kommentare tragen einen Namen. Deiner wird gesendet, sobald der Inkognito-Modus endet.');
          } else if (o.action === 'add' && boards.validId(o.key)) {
            // Endgültig abgelehnt: Der Browser legt Text und Anhänge zurück ins Eingabefeld
            (reply.refusedComments = reply.refusedComments || []).push(o.key);
          }
          const cur = b.elements.get(o.id);
          if (o.action === 'add' && !cur) (reply.revert = reply.revert || []).push({ op: 'delete', id: o.id });
          // Sofort Angezeigtes zurücknehmen; verborgene Kommentare bleiben für Teilnehmende unbekannt
          else if (cur && cur.type === 'comment' && (!boards.concealedOf(b).has(o.id) || boards.isFacilitator(b, String(user.id), client.role))) (reply.revert = reply.revert || []).push({ op: 'upsert', el: cur });
        }
      }
    }
    // Seiten von vor dem Update zeigen den Modus nicht an. Den Knopf zum Neuladen haben sie seit dem Update (Hinweis auf die neue Version).
    if (client.old && boards.isIncognito(b) && !reply.error && Date.now() - (client.toldOld || 0) > 60000) {
      client.toldOld = Date.now();
      reply.error = i18n.tr('Hier läuft der Inkognito-Modus. Dieses Fenster ist veraltet und zeigt ihn nicht an: Lade die Seite neu.');
    }
    if (client.old && reply.session) reply.session = reply.session.map((o) => (o.op === 'presentation' ? { ...o, presentation: boards.presentationFor(o.presentation, client) } : o));
    // Speicherstand: der Browser zeigt „gespeichert“, sobald savedSeq diesen Stand erreicht
    return { data: { ok: true, ...reply, save: boards.saveState(b) } };
  }

  r.route('POST', '/api/boards/:id/signal', async (req, res, { params }) => {
    const user = await auth.requireUser(req, { guests: true });
    const body = await readJson(req, MAX_SIGNAL * 2);
    const clientId = boards.connId(params.id, user.id, body.clientId);
    const client = boards.client(params.id, clientId);
    if (!client || client.uid !== String(user.id)) throw new HttpError(409, 'Keine aktive Verbindung zum Board.');
    // Reichlich für Zeigen, Auswählen und Mitlaufen zugleich; Mauszeiger und Textcursor fasst der Server ohnehin zusammen
    // und sind dafür klein. Gezählt wird je Person: Weitere Verbindungen bringen nicht mehr.
    const steady = ['cursor', 'caret'].includes(body.kind);
    if (!steady) auth.rateLimit(`signal:${params.id}:${user.id}`, 6000, 60000);
    const kind = String(body.kind || '');
    if (kind === 'hand') {
      await raiseHand(params.id, user, client, body.data || {});
      return json(res, 200, { ok: true });
    }
    if (!SIGNALS.has(kind)) throw new HttpError(400, 'Unbekanntes Signal.');
    // Signale gehen ungeprüft an alle Verbundenen: Ohne Grenze ließen sich jedem viele Megabyte schicken
    const size = JSON.stringify(body.data ?? null).length;
    if (size > (steady ? 400 : MAX_SIGNAL)) throw new HttpError(413, 'Anfrage zu groß');
    // Jedes Signal geht an alle: Auch die Menge zählt. Eine laufende Führung mit Laser und Auswahl kommt auf höchstens 5 MB je Minute.
    if (!steady) auth.rateLimit(`signal-kb:${params.id}:${user.id}`, SIGNAL_KB, 60000, size / 1024);
    // Ansichten anderer steuern dürfen nur Bearbeitende
    if ((kind === 'summon' || kind === 'lead') && !boards.canEdit(client.role)) throw new HttpError(403, 'Du darfst dieses Board nur ansehen.');
    if (kind === 'summon' || kind === 'lead') {
      const b = boards.cache.get(params.id);
      if (b && boards.toolsReserved(b, user.id, client.role)) throw new HttpError(403, 'Das ist während der Moderation den Moderierenden vorbehalten.');
    }
    // Angezeigte Namen kommen vom Server, nicht aus dem Browser: sonst ließe sich im Namen anderer rufen oder reagieren
    const data = body.data && typeof body.data === 'object' && !Array.isArray(body.data) && 'name' in body.data ? { ...body.data, name: client.user?.name || '' } : body.data;
    // Eine einzelne Person zu sich holen: Das Signal geht nur an ihre Verbindung
    let to = null;
    if (kind === 'summon' && data && typeof data === 'object' && data.to !== undefined) {
      to = String(data.to);
      if (!boards.client(params.id, to)) return json(res, 200, { ok: true });
    }
    if (mayAnnounce(boards.cache.get(params.id), client, kind, data)) boards.signal(params.id, clientId, kind, data, to);
    json(res, 200, { ok: true });
  });
}

module.exports = { register, ownerChanged };
