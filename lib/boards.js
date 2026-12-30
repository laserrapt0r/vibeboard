'use strict';
const log = require('./log').child('boards');
// Boards: Zugriffsrechte, Arbeitsspeicher-Cache, Persistenz und Echtzeit-Räume
const crypto = require('crypto');
const db = require('./db');
const { safeWrite, endLive, HttpError, rightsChanged } = require('./http');
const adminRights = require('./admin-rights');
const { validId, str, sanitizeElement, sanitizeTable, isBulky, plainFields, cleanJson, RUN_TYPES, CARD_VALUE_RE, MAX_CARD_FILES, cardFileKey, cardFileKeys, fileIdsOf, showsFile, withoutCardFiles } = require('./sanitize');
// Zellgenaue Tabellenänderungen – dieselbe Logik wie im Browser
const TableOps = require('../public/js/table-ops.js');
const { tidy, sorted } = require('../public/js/element-form.js');
const Limits = require('../public/js/element-limits.js');
const TextOps = require('../public/js/text-ops.js');
const TextRuns = require('../public/js/text-runs.js');
const { TextLog, docKey } = require('./text-log');
const ConcealOps = require('../public/js/conceal-ops.js');
const activity = require('./activity');
const deletedElements = require('./deleted-elements');
const { isDeepStrictEqual } = require('util');
const boardConfig = require('./board-config');
const reviewContent = require('./review-content');
const { clean, plainText } = require('./plain-text');
const textMentions = require('./text-mentions');
const assignments = require('./assignments');
const breakout = require('./breakout');
const retro = require('./retro');
const voting = require('./voting');
const scales = require('./scales');
const { COPIED, isBackdrop } = require('./public-content');
const docBody = require('./doc-body');
const workspaceAccess = require('./workspace-access');
const syncedWatch = require('./synced-watch');
const newId = () => crypto.randomBytes(6).toString('base64url');

// Kommentieren: wie Ansehen, zusätzlich Kommentare schreiben, beantworten, erledigen und zuweisen
// Beiträge (nur Gastlinks): wie Kommentieren, zusätzlich eigene Notizen. Liegt bewusst unter Bearbeiten, canEdit bleibt falsch.
const ROLE_RANK = { viewer: 1, commenter: 2, contributor: 2.5, editor: 3, owner: 4 };
const LINK_ROLE = { view: 'viewer', comment: 'commenter', edit: 'editor' };

// Elementarten, die im privaten Modus nur für die erstellende Person sichtbar sind
const PRIVATE_TYPES = new Set(['sticky', 'text', 'card', 'shape', 'code', 'table', 'image', 'link', 'doc']);

// Felder, die bestimmen, ob ein Element noch leer ist. Wer so ein Element im privaten Modus beschreibt, schreibt privat
// (Vorlagen legen leere Notizen an). Tabellen und Bilder zählen nicht dazu: Sie sind schon durch ihre Lage und Form ein Inhalt.
const CONTENT_FIELDS = { sticky: ['text', 'back'], text: ['text'], shape: ['text'], code: ['text'], card: ['title', 'description'], doc: ['title'] };
// Bei Dokumenten zählt die Länge: Die Vorschau kann leer sein, obwohl weiter unten Text steht
const blank = (el) => !(el.type === 'doc' && el.docLen > 0) && !cardFileKeys(el).length && CONTENT_FIELDS[el.type].every((f) => !String(el[f] ?? '').trim());

// Kartendecks für Schätzrunden
const MAX_ESTIMATION_QUEUE = 200;
const DECKS = {
  fib: ['0', '1', '2', '3', '5', '8', '13', '20', '40', '100', '?', '☕'],
  tshirt: ['XS', 'S', 'M', 'L', 'XL', 'XXL', '?', '☕'],
  hours: ['1', '2', '4', '8', '16', '24', '40', '?', '☕'],
};

const MAX_SYNCED = 100; // synchronisierte Kopien je Board (lib/synced.js)

// Automatische Versionen: höchstens alle 30 Minuten, solange das Board bearbeitet wird
const AUTO_VERSION_MS = 30 * 60000;
const VERSION_KEEP = { auto: 20, manual: 30, restore: 5 };
const MAX_VERSION_BYTES = 20 * 1024 * 1024;
const canEdit = (role) => ROLE_RANK[role] >= 3;
const canComment = (role) => ROLE_RANK[role] >= 2;
const isContributor = (role) => role === 'contributor';
// Zuständig für einen Kommentar kann nur sein, wer ihn auch erledigen darf
const canResolve = (role) => canComment(role) && !isContributor(role);
const maxRole = (...roles) => roles.filter((r) => ROLE_RANK[r]).reduce((a, r) => (!a || ROLE_RANK[r] > ROLE_RANK[a] ? r : a), null);

/* ================================================================== */
/* Zugriff                                                             */
/* ================================================================== */

// SQL: Gilt die Link-Freigabe des Boards für diese Person? Mit Kennwort erst, nachdem sie es eingegeben hat.
// Jede Abfrage, die Boards über ihre Link-Freigabe findet, braucht diese Bedingung. b: Alias der Tabelle boards, uid: Ausdruck für die Person
const linkOpen = (b, uid) => `(${b}.link_access <> 'private' AND (${b}.link_password IS NULL
  OR EXISTS (SELECT 1 FROM link_unlocks lu WHERE lu.board_id = ${b}.id AND lu.user_id = ${uid})))`;

// Rolle aus den Angaben einer Board-Zeile: die höchste aus Mitgliedschaft, Team, Arbeitsbereich und Link-Freigabe (link_open aus linkOpen()).
// Gäste erhalten ausschließlich die Rolle ihres (gültigen) Gastlinks für genau dieses Board.
function roleFor(b, user) {
  if (!b || !user) return null;
  if (user.role === 'guest') return b.guest_role || null;
  if (user.role === 'admin' || String(b.owner_id) === String(user.id)) return 'owner';
  return maxRole(ownRole(b), b.link_open ? LINK_ROLE[b.link_access] : null);
}

// Besitzer im engeren Sinn oder Administration. Mitbesitzer haben ebenfalls die Rolle „owner“, dürfen das Board aber weder löschen noch
// übertragen und keine Mitbesitzer ernennen oder entfernen. Wo es darauf ankommt, zählt diese Prüfung statt der Rolle.
const isMainOwner = (b, user) => user.role === 'admin' || (b.owner_id != null && String(b.owner_id) === String(user.id));
function assertMainOwner(b, user) {
  if (!isMainOwner(b, user)) throw new HttpError(403, 'Das kann nur der Besitzer selbst, nicht ein Mitbesitzer.');
}

// Rolle ohne die Link-Freigabe: aus Mitgliedschaft, Team und Arbeitsbereich. Einzige Stelle, an der die Rolle aus einem Arbeitsbereich in die
// Rechte einfließt; jede Zeile, die hier ankommt, braucht dafür workspace_role (lib/workspace-access.js).
const ownRole = (b) => maxRole(b.member_role, b.team_member ? b.team_role : null, b.workspace_role);

// Teilnehmende verwalten: der Besitzer und, wenn er es erlaubt, Bearbeitende. Wer nur über den Link bearbeitet, verwaltet niemanden,
// externe Mitglieder des Teams auch nicht.
const canManage = (b, user, role) => role === 'owner' || (!!b.editors_manage && user.role !== 'guest' && !b.team_external && ownRole(b) === 'editor');

// Kopieren und Exportieren nach der Einstellung des Besitzers
const mayCopy = (b, role) => role === 'owner' || b.copy_policy === 'all' || (b.copy_policy === 'editors' && canEdit(role));
function assertCopy(b, role) {
  if (!mayCopy(b, role)) throw new HttpError(403, 'Der Besitzer hat Kopieren und Exportieren für dieses Board eingeschränkt.', 'copy_restricted');
}

// SQL: alles, wovon die Rolle abhängt. $2: Person, $3: ihr Gastlink
// modes: ob der Inkognito-Modus läuft, für Boards, die nicht im Speicher liegen (isQuiet)
const MODES = `jsonb_build_object('incognito', b.session->'incognito', 'voting', jsonb_build_object('active', b.session->'voting'->'active', 'quiet', b.session->'voting'->'quiet', 'endsAt', b.session->'voting'->'endsAt'))`;
const accessSql = (which) => `SELECT b.id, b.name, b.owner_id, b.link_access, b.team_id, b.team_role, b.link_used_at, b.used_at, (b.archived_at IS NOT NULL) AS archived, b.editors_manage, b.copy_policy, b.ai_off, m.role AS member_role, wa.role AS workspace_role,
            ${MODES} AS modes,
            (tm.user_id IS NOT NULL) AS team_member, (tm.role IS NOT DISTINCT FROM 'external') AS team_external, (b.link_password IS NOT NULL) AS link_protected, ${linkOpen('b', '$2')} AS link_open,
            CASE WHEN gl.password_hash IS NULL OR gu.user_id IS NOT NULL THEN gl.role END AS guest_role, gl.role AS guest_link_role
       FROM boards b
       LEFT JOIN guest_links gl ON gl.id = $3 AND gl.board_id = b.id AND gl.revoked_at IS NULL AND gl.expires_at > now()
       LEFT JOIN link_unlocks gu ON gu.board_id = b.id AND gu.user_id = $2
       LEFT JOIN board_members m ON m.board_id = b.id AND m.user_id = $2
       LEFT JOIN team_members tm ON tm.team_id = b.team_id AND tm.user_id = $2
       ${workspaceAccess.join('b', '$2')}
      WHERE ${which} AND b.deleted_at IS NULL`;
const accessArgs = (which, user) => [which, user.id, user.role === 'guest' ? user.guest_link_id : null];

// Rolle eines Benutzers für ein Board: owner | editor | commenter | viewer | null. c: in einer laufenden Transaktion
async function access(boardId, user, c = db) {
  if (!validId(boardId) || !user) return { board: null, role: null };
  user = await adminRights.effective(user, { c });
  const b = (await c.query(accessSql('b.id = $1'), accessArgs(boardId, user))).rows[0];
  if (!b) return { board: null, role: null };
  const role = roleFor(b, user);
  // Fehlt nur das Kennwort? Für Mitglieder mit weniger Rechten als der Link zählt das ebenso
  const viaLink = user.role === 'guest' ? b.guest_link_role : b.link_open ? null : LINK_ROLE[b.link_access];
  b.needs_password = (ROLE_RANK[viaLink] || 0) > (ROLE_RANK[role] || 0);
  return { board: b, role };
}

// Dasselbe für mehrere Boards in einer Abfrage. Was es nicht gibt oder im Papierkorb liegt, fehlt.
async function accessMany(ids, user) {
  if (!user) return [];
  user = await adminRights.effective(user);
  return (await db.query(accessSql('b.id = ANY($1::text[])'), accessArgs(ids, user))).rows.map((board) => ({ board, role: roleFor(board, user) }));
}

// Für http.guarded, siehe dort. opts nennt, was eine Route außer der Mindestrolle verlangt (assertFurther): Es gehört zur Prüfung und wird mit ihr wiederholt.
//  copy: kopieren und exportieren dürfen. manage: Teilnehmende verwalten. also({ board, user, role }): eigene Prüfung der Route, wirft
const guardKey = (id, min, opts) => ['board', id, min, ...['guests', 'archived', 'copy', 'manage', 'also'].map((k) => (opts[k] ? 1 : 0))].join(':');
const rightsMark = ({ user, board, role }) => [ROLE_RANK[role], isMainOwner(board, user) ? 1 : 0];
async function assertFurther(found, { copy, manage, also }) {
  if (copy) assertCopy(found.board, found.role);
  if (manage && !canManage(found.board, found.user, found.role)) throw new HttpError(403, 'Nur der Besitzer kann das ändern.');
  if (also) await also(found);
  return found;
}

/* ---------------- Archiv ---------------- */

// Archivierte Boards sind für alle schreibgeschützt, auch für Besitzer und Administration. Zwei Stellen setzen das durch:
// guardArchive in den Rechteprüfungen der Routen (jede Methode außer GET ist gesperrt, Ausnahmen nennt die Route selbst; es ruft auch guardIncognito) und
// die Prüfungen von b.archived hier im Speicher, durch die jede Änderung am Inhalt muss (auch Hintergrundabläufe und Anfragen, die
// beim Archivieren schon unterwegs waren). b: Zeile aus access() oder Board im Speicher.
function assertWritable(b) {
  if (b.archived) throw new HttpError(403, 'Dieses Board ist archiviert und schreibgeschützt.', 'archived');
  assertHere(b);
}

// Wird das Board gerade ersetzt (Wiederherstellen, Papierkorb) oder ist dieses Objekt schon verworfen, ginge eine Änderung daran still verloren
// (auch entladen und von anderen neu geladen). Der Browser schickt sein Paket nach 409 noch einmal, dann an den aktuellen Stand.
// Zeilen aus der Datenbank, die nur die Rechte belegen, haben keine Elemente.
function assertHere(b) {
  if (b.restoring || b.removed || (b.elements && cache.get(b.id) !== b)) throw new HttpError(409, 'Board wird gerade wiederhergestellt.');
}

function guardArchive(req, board, allowed = false) {
  if (req.method !== 'GET' && !allowed) assertWritable(board);
  guardIncognito(req, board);
}

/* ---------------- Inkognito-Modus ---------------- */

// Solange er läuft, verlässt weder Name noch Kennung einer Person den Server im Zusammenhang mit dem Board: keine Anwesenheit, keine
// Zeiger, keine Autorschaft. Was ohne Namen nicht geht (Kommentare, Chat, Reaktionen, Dateien …), ist so lange gesperrt. Darum gilt für
// Routen und Operationen: Was hier nicht ausdrücklich erlaubt ist, lehnt der Server ab. Neue Funktionen sind damit zunächst gesperrt.
// Auch eine Ablehnung oder Annahme darf nicht davon abhängen, ob eine bestimmte Person da ist: Das ließe sich abfragen.
const isIncognito = (b) => !!(b && (b.session.incognito?.active || (b.session.voting?.active && b.session.voting.quiet)));

// ops und signal prüfen selbst. Der Rest nennt niemanden: eigene Einstellungen, Sprechernotizen, Notizfeld des Boards, Inhalt von Dokumenten, Vorschaubild und die Verwaltung des Zugangs.
const INCOGNITO_ROUTES = /^(ops|signal|favorite|follow|comment-follows|comment-marks|chat\/read|thumb|unlock|archive|link-preview|slide-notes\/[^/]+|members(\/[^/]+)?|pending\/[^/]+|guest-links(\/[^/]+)?|template-links\/[^/]+|displays\/[^/]+|board-notes|docs\/[^/]+|access-requests?(\/[^/]+)?|)$/;
// Lesen: was schon vor dem Modus feststand oder nur die anfragende Person betrifft. Nicht dabei ist people: Es nennt auch, wer erst jetzt über
// einen Link oder als Gast dazukam. Offene Gastzugänge zählt guest-links so lange nicht, und template-links
// nennt niemanden. displays geht nur an Besitzer, und koppeln lässt sich im Modus nichts. Der Rechtetest hält jede Route dagegen.
const INCOGNITO_READS = /^(events|activity|versions|previous-actions|polls|members|share-candidates|access-requests?|slide-notes|thumb|reviews|chat|comment-follows|comment-marks|follow|comment-(images|voice)\/[^/]+|tracker|guest-links|template-links|embeds|displays|board-notes|docs\/[^/]+|conference|synced(\/[^/]+)?|recordings(\/[^/]+(\/audio)?)?|files(\/[^/]+(\/(view|media|pdf|info|preview))?)?|)$/;
const INCOGNITO_TEXT = 'Im Inkognito-Modus geht das nicht: Es würde zeigen, von wem es stammt.';

function assertNamed(b) {
  if (isIncognito(b)) throw new HttpError(403, INCOGNITO_TEXT, 'incognito');
}

// Liegt das Board nicht im Speicher, zählt der Stand der Datenbank aus access()
const isQuiet = (board) => isIncognito(cache.get(board.id) || { session: storedModes(board.modes) });

function guardIncognito(req, board) {
  if (!isQuiet(board)) return;
  const rest = String(req.url || '').split('?')[0].replace(/^\/api\/boards\/[^/]+\/?/, '').replace(/\/$/, '');
  if (!(req.method === 'GET' ? INCOGNITO_READS : INCOGNITO_ROUTES).test(rest)) throw new HttpError(403, INCOGNITO_TEXT, 'incognito');
}
const storedModes = (modes) => Object.fromEntries(['incognito', 'voting'].map((k) => [k, modes?.[k] && !(modes[k].endsAt && modes[k].endsAt <= Date.now()) ? modes[k] : null]));

// Eine Änderung, die während des Modus entstand, kann nach seinem Ende ankommen. Der Browser kennzeichnet sie. Namenlos übernimmt der
// Server sie nur, wenn er selbst weiß, dass diese Verbindung beim Ende dabei war oder kurz davor abriss, und nur bis zu ihrer ersten
// Anfrage ohne Kennzeichen. Alles andere lehnt die Route ab (409), bevor etwas geschieht: Der Browser behält es und fragt die Person.
const LATE_MS = 60000;

const startLate = (b) => {
  const now = Date.now();
  b.late = new Map([...(rooms.get(b.id)?.keys() || [])].map((cid) => [cid, now + LATE_MS]));
  for (const [cid, { at }] of b.leftQuiet || []) if (now - at < LATE_MS && !b.late.has(cid)) b.late.set(cid, now + LATE_MS);
  b.leftQuiet = null;
  b.lateFrom = new Map();
};
const mayBeLate = (b, clientId) => Date.now() < (b.late?.get(clientId) || 0);
const endLate = (b, clientId) => b.late?.delete(clientId);

// Fenster, die seit vor dem Update offen sind, kennen den Modus nicht (client.old): Sie kennzeichnen nichts und halten nach seinem Ende keine
// Karenz ein. Beides übernimmt so lange der Server.
const OLD_MS = 15000;
const SIGNAL_QUIET_MS = 3000;
const sinceEnd = (b) => Date.now() - (b?.endedAt || 0);
const lateOld = (b, c) => !!c.old && sinceEnd(b) < OLD_MS && mayBeLate(b, c.user.clientId);

// Was ein Nachzügler an einem Element mit Namen ändern darf, ohne dass jemand dafür steht: verschieben, weiterschreiben, Größe anpassen.
// Leeren, Umwandeln, Löschen und alles Übrige nicht. Verglichen wird mit dem Stand vor dem ersten Nachzug (b.lateFrom), damit viele kleine
// Schritte zusammen nicht mehr dürfen als einer.
const LATE_TEXTS = ['text', 'title', 'label', 'description'];
const LATE_FREE = new Set([...LATE_TEXTS, 'x', 'y', 'w', 'h', 'z', 'rotation', 'runs', 'cells', 'from', 'to', 'waypoints', 'author', 'reactions', 'thread', 'resolved', 'task', 'modLock', 'concealed']);
const LATE_MOVE = 5000;

function keepsText(was, is) {
  was = String(was ?? '');
  is = String(is ?? '');
  const allowed = Math.max(was.length / 4, Math.min(20, was.length / 2));
  if (TextOps.diff(was, is).reduce((n, o) => n + (o.d || 0), 0) <= allowed) return true;
  // diff kennt nur eine geänderte Stelle. Wer vorn und hinten weiterschrieb, hat trotzdem nichts entfernt: fehlende Wörter zählen
  const words = new Map();
  for (const w of is.split(/\s+/)) words.set(w, (words.get(w) || 0) + 1);
  let lost = 0;
  for (const w of was.split(/\s+/)) {
    const n = words.get(w) || 0;
    if (n) words.set(w, n - 1);
    else lost += w.length + 1;
  }
  return is.length >= was.length - allowed && lost <= allowed;
}

function mildChange(before, after) {
  const was = sanitizeElement(before), is = after && sanitizeElement(after);
  if (!was || !is || was.type !== is.type) return false;
  for (const k of new Set([...Object.keys(was), ...Object.keys(is)])) if (!LATE_FREE.has(k) && k !== 'anon' && !sameValue(sorted(was[k]), sorted(is[k]))) return false;
  if (!LATE_TEXTS.every((k) => keepsText(was[k], is[k]))) return false;
  if (['x', 'y'].some((k) => Math.abs((is[k] || 0) - (was[k] || 0)) > LATE_MOVE)) return false;
  if (['w', 'h'].some((k) => was[k] > 0 && !(is[k] >= was[k] / 2 && is[k] <= was[k] * 4))) return false;
  return (was.cells || []).every((row, r) => row.every((v, c) => keepsText(v, is.cells?.[r]?.[c])));
}

// Ergebnis einer Elementoperation, soweit es für mildChange zählt; undefined: ändert nichts
function resultOf(op, prev) {
  if (op.op === 'upsert') return op.el;
  if (op.op === 'tpatch') return TableOps.applyPatch(prev, op);
  return op.op === 'tsync' ? undefined : null; // Löschen und Zeilen oder Spalten ändern
}

function lateRefusal(b, op, prev) {
  if (!prev || prev.anon) return false;
  const next = resultOf(op, prev);
  return next !== undefined && !mildChange(b.lateFrom?.get(prev.id) || prev, next);
}

// Elemente, deren Änderungen in diesem Paket nicht mehr ohne Namen gehen. ops: noch nicht ausgerechnet
const lateConflicts = (b, ops, uid, unknown) => [...new Set(expandPatches(b, ops, uid, unknown).filter((o) => o && ELEMENT_OPS.has(o.op)).filter((o) => {
  const id = o.op === 'upsert' ? o.el?.id : o.id;
  return validId(id) && !unknown?.has(id) && lateRefusal(b, o, b.elements.get(id));
}).map((o) => (o.op === 'upsert' ? o.el.id : o.id)))];

// Nach dem Modus haben alle Verbindungen neue Kennungen: Sonst zeigten die unveränderten, wer währenddessen nicht neu geladen hat
function renewConnections(b) {
  const room = rooms.get(b.id);
  const was = [...(room || [])], left = [...(b.leftQuiet || [])];
  b.session.connRound = (Number(b.session.connRound) || 0) + 1;
  const renewed = new Map();
  const next = (cid, c) => {
    const id = (c.raw && connId(b.id, c.uid, c.raw)) || cid;
    renewed.set(cid, id);
    return id;
  };
  room?.clear();
  for (const [cid, c] of was) {
    c.user.clientId = next(cid, c);
    room.set(c.user.clientId, c);
  }
  b.leftQuiet = new Map(left.map(([cid, c]) => [next(cid, c), c]));
  for (const list of b.structLog?.values() || []) for (const s of list) s.by = renewed.get(s.by) || s.by;
  if (b.took) b.took = new Map([...b.took].map(([cid, list]) => [renewed.get(cid) || cid, list]));
}

// Unabhängig davon, wer zuerst da war
const peersIn = (room, except, role) => [...room.values()].map((c) => c.user).filter((u) => u.clientId !== except)
  .sort((x, y) => (x.name < y.name ? -1 : x.name > y.name ? 1 : x.clientId < y.clientId ? -1 : 1)).map((u) => peerFor(u, role));

// Welche Rolle andere auf dem Board haben, erfahren nur Bearbeitende. role: die der Person, die es liest
function peerFor(user, role) {
  if (canEdit(role)) return user;
  const { role: _, viewOnly, ...rest } = user;
  return rest;
}

// Damit der Modus nicht hängen bleibt, wenn niemand mehr da ist, der ihn beenden darf, hat er von Anfang an ein Ende. Verlängern darf jede
// Person mit Bearbeitungsrecht, ohne Namen: Dürften es nur bestimmte, zeigte es, dass eine von ihnen da ist.
const INCOGNITO_MINUTES = { default: 60, min: 30, max: 480, more: 30 };

function endIncognito(b) {
  b.session.incognito = null;
  b.metaDirty = true;
  schedule(b);
  broadcastOps(b, [{ op: 'incognito', incognito: null }], null);
  settleIncognito(b, true);
}

function watchIncognito(b) {
  clearTimeout(b.incognitoTimer);
  const s = b.session.incognito;
  if (!s?.active) return;
  b.incognitoTimer = setTimeout(() => cache.get(b.id) === b && b.session.incognito?.endsAt <= Date.now() && endIncognito(b), Math.max(0, s.endsAt - Date.now()) + 20);
  b.incognitoTimer.unref();
}

// Der Modus hat begonnen oder geendet: Namen verschwinden bei allen Verbundenen bzw. kommen zurück. auto: von selbst zu Ende
function settleIncognito(b, auto = false) {
  const on = isIncognito(b);
  if (on === !!b.incognito) return;
  b.incognito = on;
  const room = rooms.get(b.id);
  if (on) {
    b.leftQuiet = new Map();
    b.late = null;
    forgetHands(b.id);
    if (!room) return;
    clearTimeout(room.signalTimer);
    room.signalTimer = null;
    room.signals?.clear();
    for (const c of room.values()) delete c.user.hand; // auch kein leeres Feld: Es zeigte, wer seit dem Start neu verbunden ist
    sendAll(room, { type: 'incognito', on: true });
    return;
  }
  b.endedAt = Date.now();
  renewConnections(b);
  startLate(b);
  for (const [cid, c] of room || []) send(c.res, { type: 'incognito', on: false, ...(auto ? { auto: true } : {}), me: cid, peers: peersIn(room, cid, c.role) });
}

// Kommen, Gehen, Hand: alles, was eine Person nennt
function announce(boardId, msg, exceptClientId) {
  if (!isIncognito(cache.get(boardId))) {
    if (msg.type !== 'join') broadcast(boardId, msg, exceptClientId);
    else for (const [cid, c] of rooms.get(boardId) || []) if (cid !== exceptClientId) send(c.res, { ...msg, user: peerFor(msg.user, c.role) });
  }
  if (msg.type === 'hand') return;
  if (msg.type === 'leave') {
    const b = cache.get(boardId);
    if (b) b.leftAt = Date.now();
  }
  crowdChanged(boardId);
}

// Läuft davon gerade etwas, das Namen braucht oder zeigt?
const busyWithNames = (b) => !!(b.session.presentation || b.session.breakout || b.session.privateMode?.active || b.session.retro?.active || (b.session.estimation && !b.session.estimation.revealed)
  || (b.session.poll && !b.session.poll.closed) || b.session.discussion);

/* ---------------- Abstimmung ---------------- */

const presentIn = (boardId) => new Set([...(rooms.get(boardId)?.values() || [])].map((c) => String(c.uid)));

function finishVoting(b) {
  b.session.voting = voting.close(b.session.voting, Date.now());
  b.metaDirty = true;
  schedule(b);
  broadcastOps(b, [{ op: 'voting', voting: b.session.voting }], null);
  settleIncognito(b, true);
}

// Endet von selbst, wenn die Zeit um ist oder alle Anwesenden fertig sind
function checkVoting(b) {
  const now = Date.now(), v = b.session.voting;
  if (b.removed || b.restoring || b.archived || !voting.over(v, presentIn(b.id), now)) return false;
  // Wer eben ging, kommt vielleicht gleich wieder. Die Frist gilt für jeden Anlass zu prüfen, nur nicht, wenn die Zeit um ist.
  if (!(v.endsAt <= now) && now - (b.leftAt || 0) < CROWD_LEAVE_MS) {
    waitForCrowd(b);
    return false;
  }
  finishVoting(b);
  return true;
}

function watchVoting(b) {
  clearTimeout(b.voteTimer);
  const v = b.session.voting;
  if (!v?.active || !v.endsAt) return;
  b.voteTimer = setTimeout(() => cache.get(b.id) === b && checkVoting(b), Math.max(0, v.endsAt - Date.now()) + 50);
  b.voteTimer.unref();
}

// Zahl der Anwesenden und Fertigen: gesammelt, denn beim Beginn eines Workshops kommen viele auf einmal. Wer kurz die Verbindung verliert,
// soll die Abstimmung nicht beenden, darum erst nach einer Weile.
const CROWD_MS = 1000;
const CROWD_LEAVE_MS = 6000;
function crowdChanged(boardId) {
  const b = cache.get(boardId);
  if (!b?.session.voting?.active) return;
  if (!b.crowdTimer) {
    b.crowdTimer = setTimeout(() => {
      b.crowdTimer = null;
      if (cache.get(b.id) === b && b.session.voting?.active) sendVoting(b);
    }, CROWD_MS);
    b.crowdTimer.unref();
  }
  waitForCrowd(b);
}

function waitForCrowd(b) {
  clearTimeout(b.overTimer);
  b.overTimer = setTimeout(() => cache.get(b.id) === b && checkVoting(b), CROWD_LEAVE_MS + 50);
  b.overTimer.unref();
}

// Im Archiv könnte niemand mehr eine laufende Präsentation oder den Timer beenden
function windDown(b) {
  endPresentation(b);
  if (b.session.breakout) setBreakout(b, null);
  if (b.session.voting?.active) finishVoting(b);
  for (const kind of ['incognito', 'spotlight']) {
    if (!b.session[kind]) continue;
    b.session[kind] = null;
    b.metaDirty = true;
    schedule(b);
    broadcastOps(b, [{ op: kind, [kind]: null }], null);
  }
  settleIncognito(b);
  if (retro.finish(b)) {
    b.metaDirty = true;
    schedule(b);
  }
  if (b.session.timer) {
    b.session.timer = null;
    b.metaDirty = true;
    schedule(b);
  }
}

// Archivieren bzw. zurückholen. false: Das Board ist schon in diesem Zustand oder gibt es nicht mehr.
// only: { where, also } für das Aufräumen unbenutzter Boards. where: weitere Bedingung (SQL über die Zeile b). Gilt sie im Augenblick des Schreibens nicht mehr,
// bleibt das Board ganz unberührt, auch im Speicher: Jemand kann es gerade geöffnet haben. also: weitere Schritte derselben Anweisung über gone (id, owner_id),
// sie geschehen mit dem Verschieben oder gar nicht.
const moving = (update, only) => (only ? `WITH gone AS (${update} AND (${only.where}) RETURNING b.id, b.owner_id)${(only.also || []).map((sql, i) => `, also${i} AS (${sql})`).join('')} SELECT id FROM gone` : `${update} RETURNING b.id`);
async function setArchived(id, on, only = null) {
  const b = await load(id);
  if (!b) return false;
  if (b.restoring) throw new HttpError(409, 'Board wird gerade wiederhergestellt.');
  const before = b.archived;
  if (only && (before || inUse(id, b))) return false;
  if (on && !before && !only) {
    windDown(b);
    b.archived = true; // ab hier nimmt der Speicher nichts mehr an, Angenommenes wird noch gespeichert
    await flushBoard(id);
  }
  let row;
  try {
    row = await db.one(moving(`UPDATE boards b SET archived_at = ${on ? 'now()' : 'NULL, used_at = now()'} WHERE b.id = $1 AND b.deleted_at IS NULL AND (b.archived_at IS NULL) = $2`, only), [id, on]);
  } catch (e) {
    b.archived = before;
    throw e;
  }
  if (only && !row) return false;
  if (only) windDown(cache.get(id) || b);
  for (const x of new Set([b, cache.get(id)])) if (x) x.archived = on;
  if (!row) return false;
  if (only) await flushBoard(id);
  // Alle Verbundenen laden neu: in den Lesemodus bzw. zurück zu ihrer Rolle
  kickWhere(id, () => true, on ? 'archived' : 'unarchived');
  return true;
}

/* ---------------- Schlagwörter des Boards ---------------- */

const MAX_BOARD_TAGS = 8;
const MAX_BOARD_TAG_LENGTH = 30;

// Bereinigte Liste, ohne Doppelte (Groß- und Kleinschreibung egal). Nicht zu verwechseln mit den Schlagwörtern an Elementen.
function cleanTags(list) {
  if (!Array.isArray(list) || list.length > 100 || !list.every((t) => typeof t === 'string')) throw new HttpError(400, 'Ungültige Schlagwörter.');
  const out = new Map();
  for (const raw of list) {
    const t = clean(raw.slice(0, 1000).replaceAll(',', ' '));
    if (t.length > MAX_BOARD_TAG_LENGTH) throw new HttpError(400, 'Ein Schlagwort darf höchstens 30 Zeichen lang sein.');
    if (t && !out.has(t.toLowerCase())) out.set(t.toLowerCase(), t);
  }
  if (out.size > MAX_BOARD_TAGS) throw new HttpError(400, 'Ein Board kann höchstens 8 Schlagwörter haben.');
  return [...out.values()];
}

// list: die neuen Schlagwörter oder eine Funktion, die sie aus den bisherigen bildet. Dazwischen ändert sie niemand sonst.
async function setTags(id, list) {
  const tags = await db.tx(async (c) => {
    const now = (await c.query('SELECT tags FROM boards WHERE id = $1 FOR NO KEY UPDATE', [id])).rows[0]?.tags || [];
    const next = cleanTags(typeof list === 'function' ? list(now) : list);
    await c.query('UPDATE boards SET tags = $2 WHERE id = $1', [id, next]);
    return next;
  });
  broadcast(id, { type: 'boardTags', tags });
  return tags;
}

/* ---------------- Moderation ---------------- */

// Moderierende: Besitzer (und Admins) immer, sonst die bei laufender Moderation eingetragenen Personen, solange sie bearbeiten dürfen.
// Moderierende sehen Verborgenes: Wer nur noch ansehen darf, verliert das mit dem Recht, auch wenn der Eintrag noch steht. Damit moderiert auch kein Gast.
function isFacilitator(b, uid, role) {
  if (role === 'owner') return true;
  if (!canEdit(role)) return false;
  if (!ACCOUNT_ID.test(String(uid))) return false; // Nur Konten moderieren
  const m = b.session.moderation;
  return !!(m && m.active && Array.isArray(m.facilitators) && m.facilitators.includes(String(uid)));
}
const ACCOUNT_ID = /^[1-9]\d{0,17}$/;

// Wen Moderierende eintragen können: Personen, die das Board bearbeiten dürfen. Diese Abfrage nennt Besitzer, Mitglieder, das Team und den Arbeitsbereich; wer über den
// Link hier ist, zählt, solange die Person anwesend ist (mayFacilitate). Im Inkognito-Modus nicht, das verriete die Anwesenheit.
async function facilitatorsAmong(boardId, ids) {
  const list = [...new Set(ids.map(String))].filter((x) => ACCOUNT_ID.test(x)).slice(0, 50);
  if (!list.length) return new Set();
  const rows = (await db.query(
    `SELECT u.* FROM users u JOIN boards b ON b.id = $1 WHERE u.id = ANY($2::bigint[]) AND u.status = 'active' AND u.role <> 'guest'
        AND (b.owner_id = u.id OR EXISTS (SELECT 1 FROM board_members m WHERE m.board_id = b.id AND m.user_id = u.id)
             OR EXISTS (SELECT 1 FROM team_members t WHERE t.team_id = b.team_id AND t.user_id = u.id) OR ${workspaceAccess.reaches('b', 'u.id')})`, [boardId, list])).rows;
  const out = new Set();
  for (const u of rows) if (canEdit((await access(boardId, u)).role)) out.add(String(u.id));
  return out;
}
const mayFacilitate = (b, uid, known) => ACCOUNT_ID.test(uid) && (!!known?.has(uid)
  || (!isIncognito(b) && [...(rooms.get(b.id)?.values() || [])].some((c) => String(c.uid) === uid && canEdit(c.role))));

// Niemand mit Steuerrecht ist noch da: Sonst bliebe ein Team ausgesperrt, bis der Besitzer zurückkommt
function nobodySteering(b, startedBy) {
  for (const c of (rooms.get(b.id) || new Map()).values()) {
    // Wer nicht mehr bearbeiten darf, kann auch nichts mehr beenden, selbst wenn die Person noch zusieht
    if (canEdit(c.role) && (String(c.uid) === String(startedBy) || isFacilitator(b, c.uid, c.role))) return false;
  }
  return true;
}

// Kommt jemand mit weniger Rechten wieder, endet der Eintrag in der Moderation. Sonst stünde die Person weiter in der Liste und moderierte nach
// einer späteren Hochstufung unbemerkt wieder.
// checkFacilitators prüft das nach jeder Änderung an Rechten, join zusätzlich beim Verbinden.
function dropFacilitator(b, uid, role) {
  const m = b?.session.moderation;
  if (!m?.active || b.archived || canEdit(role) || !m.facilitators?.includes(String(uid))) return;
  b.session.moderation = { ...m, facilitators: m.facilitators.filter((x) => x !== String(uid)) };
  b.metaDirty = true;
  schedule(b);
  broadcastOps(b, [{ op: 'moderation', moderation: b.session.moderation }], null);
}

// boardId null: alle Boards, auf denen uid moderiert (Rolle des Kontos geändert). uid null: alle Moderierenden des Boards (Team, Link …)
async function checkFacilitators(boardId, uid = null) {
  if (uid !== null && !ACCOUNT_ID.test(String(uid))) return;
  const led = (b) => (b?.session.moderation?.active && b.session.moderation.facilitators) || [];
  const hit = (list) => (uid === null ? list.length > 0 : list.includes(String(uid)));
  const ids = new Set((await db.query(`SELECT b.id FROM boards b WHERE b.deleted_at IS NULL AND ($1::text IS NULL OR b.id = $1) AND jsonb_typeof(b.session#>'{moderation,facilitators}') = 'array'
    AND b.session#>'{moderation,active}' = 'true'::jsonb AND ($2::text IS NULL OR b.session#>'{moderation,facilitators}' ? $2)`, [boardId, uid === null ? null : String(uid)])).rows.map((r) => r.id));
  for (const [id, b] of cache) if ((boardId === null || id === boardId) && hit(led(b))) ids.add(id);
  for (const id of ids) {
    const b = await load(id);
    for (const one of led(b).filter((x) => uid === null || x === String(uid))) {
      const who = await db.one(`SELECT * FROM users WHERE id = $1 AND status = 'active'`, [one]);
      dropFacilitator(cache.get(id), one, who ? (await access(id, who)).role : null);
    }
    release(id);
  }
}
const facilitatorsChanged = (boardId, uid) => checkFacilitators(boardId, uid).catch((err) => log.error('Moderierende ließen sich nicht prüfen', { boardId, err }));

// Darf diese Person einen laufenden Ablauf steuern, den startedBy begonnen hat?
const leads = (b, startedBy, sender) => canEdit(sender.role) && (String(startedBy) === String(sender.uid) || isFacilitator(b, sender.uid, sender.role)
  || (!isIncognito(b) && nobodySteering(b, startedBy))); // Inkognito: Eine Übernahme verriete, dass niemand davon da ist

// Sind Timer, Abstimmung, Schätzrunde, privater Modus und „Alle zu mir“ gerade der Moderation vorbehalten?
// Ist das Bearbeiten gesperrt, gelten Teilnehmende wie Betrachtende, also auch hier.
function toolsReserved(b, uid, role) {
  const m = b.session.moderation;
  return !!(m && m.active && (m.reserveTools || m.editLock)) && !isFacilitator(b, uid, role);
}
const editLockedFor = (b, uid, role) => {
  const m = b.session.moderation;
  return !!(m && m.active && m.editLock) && !isFacilitator(b, uid, role);
};
// Darf diese Person das Element gerade nicht ändern, weil es gesperrt ist? Für Hinweise; Änderungen selbst beurteilt applyOps.
function lockedFor(b, id, uid, role) {
  const el = b.elements.get(id);
  return editLockedFor(b, uid, role) || (!!el && ((!!el.modLock && !isFacilitator(b, uid, role)) || boardConfig.layerLocked(b.session, el) || reviewContent.held(b, el)));
}
// Für Wege außerhalb von applyOps. Liefert das Board, wenn die Person nicht moderiert.
async function assertEditable(boardId, user, role) {
  const b = await load(boardId);
  if (!b || isFacilitator(b, user.id, role)) return;
  if (editLockedFor(b, user.id, role)) throw new HttpError(403, 'Die Moderation hat das Bearbeiten gerade gesperrt.');
  return b;
}

/* ---------------- Präsentation für alle ---------------- */

// Kurze Aussetzer der Verbindung beenden keine Präsentation; wer weg ist, darf das Publikum aber nicht festhalten
const PRESENTER_GRACE_MS = 6000;
// Ein stiller Abbruch (Netz weg, ohne dass die Verbindung schließt) zeigt sich nur am Ausbleiben des Lebenszeichens
const PRESENTER_BEAT_MS = 90000;

function cleanSlide(s) {
  const num = (v) => typeof v === 'number' && Number.isFinite(v) && Math.abs(v) <= 1e9;
  const whole = (v) => Number.isInteger(v) && v >= 0 && v <= 100000;
  if (!s || typeof s !== 'object' || ![s.x, s.y, s.w, s.h].every(num) || s.w <= 0 || s.h <= 0 || !whole(s.i) || !whole(s.n) || s.i >= s.n) return null;
  // Keine Titel: Die zeigt jeder Browser aus dem eigenen Stand, sonst erreichten verborgene Titel das Publikum
  return { id: validId(s.id) ? s.id : null, i: s.i, n: s.n, x: s.x, y: s.y, w: s.w, h: s.h };
}

// Startansicht des Boards: ein Frame, ein Ausschnitt oder eine Ansicht (view). Private und verborgene Frames kommen nicht in Frage, sie sähe nicht
// jeder. focus: Das Board öffnet sich nur mit diesem Inhalt. Das ist eine Anzeige, kein Schutz: Wer das Board sehen darf, bekommt weiterhin alles.
const START_VIEWS = { kanban: true, timeline: true, matrix: true, outline: false }; // true: auch mit focus
// Ein Frame oder ein Ausschnitt; usable entscheidet, welcher Frame in Frage kommt
function cleanArea(b, v, usable) {
  if (!v || typeof v !== 'object') return null;
  if (v.frame !== undefined) {
    const f = validId(v.frame) ? b.elements.get(v.frame) : null;
    return f && f.type === 'frame' && f.kind !== 'topic' && !f.priv && usable(f) ? { frame: f.id } : null;
  }
  const num = (n) => typeof n === 'number' && Number.isFinite(n) && Math.abs(n) <= 1e9;
  if (![v.x, v.y, v.w, v.h].every(num) || v.w < 1 || v.h < 1) return null;
  return { x: v.x, y: v.y, w: v.w, h: v.h };
}
const fixedStart = (v) => !!v && typeof v === 'object' && (v.view !== undefined || v.focus !== undefined);
function cleanStartView(b, v) {
  if (!v || typeof v !== 'object') return null;
  if (v.focus !== undefined && typeof v.focus !== 'boolean') return null;
  const focus = v.focus ? { focus: true } : {};
  if (v.view !== undefined) return typeof v.view === 'string' && Object.hasOwn(START_VIEWS, v.view) && (!v.focus || START_VIEWS[v.view]) ? { view: v.view, ...focus } : null;
  // Sie gilt für alle: Auch wer Verborgenes sieht, legt nur fest, was jeder sehen darf
  const area = cleanArea(b, v, (f) => isPublic(b, f));
  return area && (area.frame ? { ...area, ...focus } : v.focus ? null : area);
}
// Ist der Frame inzwischen gelöscht, privat oder verborgen, erfährt nur noch davon, wer ihn sieht
const startViewFor = (b, v, uid, role) => (v?.frame && !canSeeElement(b, b.elements.get(v.frame), uid, role) ? null : v);


// Timer: nur Zahlen und Kennzeichen. Von wem er stammt, steht nicht darin.
const MAX_TIMER = 24 * 3600000;
function cleanTimer(t, coarse = false) {
  if (!t || typeof t !== 'object') return null;
  const ms = (v) => (Number.isFinite(v) ? Math.max(0, Math.min(MAX_TIMER, Math.round(v))) : 0);
  const out = { duration: ms(t.duration), running: t.running === true, remaining: ms(t.remaining) };
  if (!out.duration) return null;
  if (out.running) out.endsAt = Number.isFinite(t.endsAt) ? Math.max(0, Math.min(Date.now() + MAX_TIMER, Math.round(t.endsAt))) : Date.now() + out.remaining;
  // Im Inkognito-Modus auf ganze Sekunden: Den Zeitpunkt nennt der Browser, seine Uhr geht immer gleich viel vor oder nach
  if (coarse && out.running) out.endsAt = Math.round(out.endsAt / 1000) * 1000;
  if (t.music === true) out.music = true;
  return out;
}

// Eine Hervorhebung, die zu einer Folie gehört, endet mit der Präsentation oder ihrer Übergabe. Niemand sonst wüsste, woher sie kommt.
function dropSlideSpot(b) {
  if (!b.session.spotlight?.slide) return [];
  b.session.spotlight = null;
  return [{ op: 'spotlight', spotlight: null }];
}

function endPresentation(b) {
  if (!b.session.presentation) return;
  b.session.presentation = null;
  b.metaDirty = true;
  schedule(b);
  broadcastOps(b, [{ op: 'presentation', presentation: null }, ...dropSlideSpot(b)], null);
}

function watchPresenter(boardId, clientId) {
  if (cache.get(boardId)?.session.presentation?.clientId !== clientId) return;
  setTimeout(() => {
    const b = cache.get(boardId);
    if (b?.session.presentation?.clientId === clientId && !rooms.get(boardId)?.has(clientId)) endPresentation(b);
  }, PRESENTER_GRACE_MS).unref();
}

/* ---------------- Gruppenarbeit in Frames ---------------- */

// Ist so lange weder die startende Person noch jemand aus der Moderation da, endet sie von selbst: Niemand soll in einem Frame
// festsitzen. Andere Bearbeitende dürfen sie in dieser Zeit schon beenden (leads), müssen es aber nicht bemerken.
const BREAKOUT_GRACE_MS = 60000;

// Nur Frames, die alle Beteiligten sehen. Sonst verriete die Zuteilung, dass es einen verborgenen gibt.
const breakoutFrame = (b) => (id) => {
  const f = validId(id) ? b.elements.get(id) : null;
  return !!f && f.type === 'frame' && f.kind !== 'topic' && !f.priv && !f.concealed && !concealedOf(b).has(id);
};

// Leitet diese Person die Gruppenarbeit? Nur dann sieht sie alle Zuteilungen und wird selbst nicht verteilt.
const guidesBreakout = (b, byId, uid, role) => isFacilitator(b, uid, role) || (String(uid) === byId && canEdit(role));

// Anwesende, die sich verteilen lassen: alle anderen
const breakoutPeople = (b, byId) => new Set([...(rooms.get(b.id)?.values() || [])].filter((c) => !guidesBreakout(b, byId, c.uid, c.role)).map((c) => String(c.uid)));

function setBreakout(b, next) {
  b.session.breakout = next;
  b.metaDirty = true;
  schedule(b);
  broadcastOps(b, [{ op: 'breakout', breakout: next }], null);
}

// Vor der Begrüßung: Die neue Person findet ihre Zuteilung darin schon vor. Von ihr erfahren sonst nur die Leitenden.
function arriveAtBreakout(boardId, clientId, client) {
  const b = cache.get(boardId);
  const bo = b?.session.breakout;
  if (!bo || b.archived || b.removed || b.restoring || guidesBreakout(b, bo.byId, client.uid, client.role)) return;
  const next = breakout.arrive(bo, client.uid, breakoutPeople(b, bo.byId));
  if (!next) return;
  b.session.breakout = next;
  b.metaDirty = true;
  schedule(b);
  const seq = ++b.opSeq;
  for (const [cid, c] of rooms.get(boardId)) {
    if (cid !== clientId && guidesBreakout(b, bo.byId, c.uid, c.role)) send(c.res, { type: 'ops', ops: [{ op: 'breakout', breakout: next }], seq });
  }
}

function endLonelyBreakouts(now) {
  for (const b of cache.values()) {
    if (!b.session.breakout || !nobodySteering(b, b.session.breakout.byId)) b.breakoutAlone = null;
    else if (!b.breakoutAlone) b.breakoutAlone = now;
    else if (now - b.breakoutAlone >= BREAKOUT_GRACE_MS && !b.restoring && !b.removed) setBreakout(b, null);
  }
}

/* ================================================================== */
/* Cache & Persistenz                                                  */
/* ================================================================== */

const cache = new Map();   // id -> Board im Speicher
const loading = new Map(); // id -> Promise
const removed = new Set(); // gerade gelöschte Boards – nicht erneut laden oder speichern

// Gespeicherte Elemente prüft beim Laden niemand noch einmal. Die Größe einer Tabelle bestimmt aber, wie viel Server und Browser anlegen.
// Objekte in Feldern mit einfachen Werten ließen ältere Versionen durch.
const stored = (el, boardId) => (plainFields(el).type === 'table' ? Object.assign(el, TableOps.size(el)) : docBody.unpack(el, boardId));

// Wer hier ein Board bekommt, arbeitet nach dem nächsten await noch damit. loads und loadedAt halten fest, dass es solche Stellen gibt:
// release und das Aufräumen unten nehmen es ihnen nicht weg, sonst änderten sie eine Fassung, die niemand mehr speichert.
// background: für den Abgleich im Hintergrund, zählt nicht als Nutzung (retire)
async function load(id, { background = false } = {}) {
  const b = await loadOnce(id);
  if (b) {
    if (!background) b.loads = (b.loads || 0) + 1;
    b.loadedAt = Date.now();
  }
  return b;
}

async function loadOnce(id) {
  if (removed.has(id)) return null;
  if (cache.has(id)) return cache.get(id);
  if (loading.has(id)) return loading.get(id);
  const p = read(id).then((b) => {
    if (!b) return null;
    watchVoting(b);
    watchIncognito(b);
    cache.set(id, b);
    // Viele Boards kurz nacheinander: nicht erst im nächsten Takt nachsehen
    if (Date.now() - swept > 5000) {
      swept = Date.now();
      setImmediate(sweep);
    }
    // Stand aus der Datenbank: Kommt die präsentierende Person nach einem Neustart nicht zurück, endet die Präsentation
    if (b.session.presentation) watchPresenter(b.id, b.session.presentation.clientId);
    return b;
  });
  loading.set(id, p);
  try {
    return await p;
  } finally {
    loading.delete(id);
  }
}

// Der jeweils aktuelle Stand, nur zum Lesen. In einer Transaktion mit deren Verbindung c: Liegt das Board nicht mehr im Speicher, braucht es so keine
// zweite, auf die unter Last alle warten könnten. Der gelesene Stand gilt nur für diesen Aufruf und kommt nicht in den Speicher.
async function current(id, c = db) {
  if (removed.has(id)) return null;
  const b = cache.get(id) || await read(id, c);
  return cache.get(id) || b;
}

async function read(id, c = db) {
  const one = async (sql) => (c === db ? db.one(sql, [id]) : (await c.query(sql, [id])).rows[0] || null);
  await loadIdSecret();
  const row = await one('SELECT id, name, owner_id, link_access, session, created_at, updated_at, prev_retro_id, (archived_at IS NOT NULL) AS archived, saves FROM boards WHERE id = $1 AND deleted_at IS NULL');
  if (!row || removed.has(id)) return null;
  const els = (await c.query('SELECT data FROM elements WHERE board_id = $1', [id])).rows;
  const lastVersion = await one('SELECT max(created_at) AS t FROM board_versions WHERE board_id = $1');
  const ids = new Set(els.map((r) => r.data.id));
  const anonGone = (await c.query('SELECT element_id FROM anon_deleted WHERE board_id = $1', [row.id])).rows.map((r) => r.element_id);
  const owned = (await c.query('SELECT element_id, user_id FROM element_owners WHERE board_id = $1', [id])).rows;
  const reviewLocks = await reviewContent.lockedIds(id, c);
  const sealedReviews = new Set((await c.query('SELECT element_id FROM reviews WHERE board_id = $1 AND restricted UNION SELECT element_id FROM slide_notes WHERE board_id = $1 AND restricted', [id])).rows.map((r) => r.element_id));
  const kept = (await c.query('SELECT id, concealed FROM deleted_elements WHERE board_id = $1', [id])).rows;
  const anonFiles = (await c.query('SELECT id FROM board_files WHERE board_id = $1 AND anon', [id])).rows.map((r) => r.id);
  const hiddenGone = new Set(kept.filter((r) => r.concealed).map((r) => r.id));
  const aside = (await one('SELECT aside FROM board_trackers WHERE board_id = $1'))?.aside;
  const loadedAt = Date.now();
  const b = {
    id: row.id,
    name: row.name,
    ownerId: row.owner_id,
    linkAccess: row.link_access,
    archived: row.archived,
    prevRetroId: row.prev_retro_id || null,
    session: { timer: null, voting: null, ...(row.session || {}) },
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    elements: new Map(els.map((r) => [r.data.id, stored(r.data, row.id)])),
    owners: new Map(owned.filter((r) => ids.has(r.element_id)).map((r) => [r.element_id, String(r.user_id)])),
    reviewLocks,
    sealedReviews, // Kennungen, deren Prüfungen und Sprechernotizen nur Moderierende sehen, siehe seal in deleted-elements.js und reopen
    keptGone: new Set(kept.map((r) => r.id)), // vor dem Laden gelöscht und noch aufbewahrt, siehe recall in deleted-elements.js
    hiddenGone, // verborgen gelöscht: Unter diesen Kennungen legen Teilnehmende nichts an
    ...(aside ? { ticketsAside: new Map(Object.entries(aside)) } : {}),
    dirty: new Set(),
    deleted: new Set(),
    trash: new Map(), // gerade gelöschte Elemente, die beim nächsten Speichern in die Aufbewahrung gehen
    metaDirty: false,
    timer: null,
    flushing: false,
    // Speicherstand für die Anzeige „Alle Änderungen gespeichert“: seq zählt Änderungen im Speicher,
    // savedSeq ist der Stand, der zuletzt vollständig in der Datenbank angekommen ist. epoch unterscheidet
    // neu geladene Boards (Zähler beginnt dann wieder bei 0).
    epoch: crypto.randomBytes(6).toString('hex'),
    saves: row.saves || [], // [epoch, seq] früherer Ladungen: bis wohin sie gespeichert waren, siehe holdsStand
    opSeq: loadedAt, // wächst auch über einen Neustart hinweg weiter
    structFrom: loadedAt, // Umbauten von Tabellen vor dem Laden sind nicht bekannt, siehe keepStruct
    anonDeleted: new Set(anonGone),
    anonFiles: new Set(anonFiles), // siehe noteAnonFiles
    presenterBeat: Date.now(),
    tableSeen: new Set(), // bereits ausgeführte Tabellenänderungen (siehe tpatch, tstruct)
    seq: 0,
    savedSeq: 0,
    saveFailed: false,
    lastActive: Date.now(),
    lastVersionAt: lastVersion && lastVersion.t ? new Date(lastVersion.t).getTime() : 0,
  };
  if (b.session.incognito && !(b.session.incognito.endsAt > Date.now())) b.session.incognito = null; // Zeit während eines Neustarts abgelaufen
  b.incognito = isIncognito(b);
  if (b.incognito) b.leftQuiet = new Map();
  noteAnonFiles(b, [...b.elements.values()]); // auch, was ohne applyOps kam: Kopien und wiederhergestellte Versionen
  return b;
}

// Entstehen Beiträge gerade ohne Namen?
const collectsAnonymously = (b) => isIncognito(b) || !!(b?.session.privateMode?.active && b.session.privateMode.anonymous);

// Dateien an anonymen Beiträgen merken, dauerhaft und mit der nächsten Speicherung: Hängt die Datei später an einer Kopie mit Namen, verriete die Dateiliste
// sonst über „hochgeladen von“, von wem der Beitrag war (files.list). Ist der Beitrag für andere nicht zu sehen (privat, verborgen,
// schon gelöscht) und die Datei anderswo offen mit Namen, bleibt der Name: Ihn zu entfernen verriete den Beitrag, und bekannt ist er schon.
// els: Elemente nach dem Paket, dazu anonyme, die gelöscht sind oder eine Datei verloren haben, in ihrer letzten Fassung.
function noteAnonFiles(b, els) {
  b.anonFiles = b.anonFiles || new Set();
  const list = els.filter((e) => e && e.anon && fileIdsOf(e).some((id) => !b.anonFiles.has(id)));
  if (!list.length) return;
  const unseen = (e) => e.priv || b.elements.get(e.id) !== e || concealedOf(b).has(e.id);
  let named = null;
  for (const e of list) {
    const quiet = unseen(e);
    if (quiet) named = named || new Set([...b.elements.values()].filter((x) => !x.anon && isPublic(b, x)).flatMap(fileIdsOf));
    for (const id of fileIdsOf(e)) {
      if (b.anonFiles.has(id) || (quiet && named.has(id))) continue;
      b.anonFiles.add(id);
      (b.newAnonFiles = b.newAnonFiles || new Set()).add(id);
    }
  }
}

// Vorhandenes ist jetzt anonym: Auch sein Verlauf nennt niemanden mehr, sofort im Speicher und in der Datenbank zusammen mit dem Element selbst
function noteNameless(b, ids) {
  if (!ids.length) return;
  b.newAnon = new Set([...(b.newAnon || []), ...ids]);
  activity.forgetNames(b.id, ids);
}

// unnamed: Kennungen aus newAnon vom Beginn des Speicherns
async function saveNameless(c, b, unnamed) {
  await (c === db ? activity.unnameLater(b.id, unnamed) : activity.unname(c, b.id, unnamed)); // Einzeln gespeichert, hält es den Beitrag nicht auf
  const ids = [...(b.newAnonFiles || [])];
  if (ids.length) await c.query('UPDATE board_files SET anon = true WHERE board_id = $1 AND id = ANY($2::text[]) AND NOT anon', [b.id, ids]);
  return () => { // erst, wenn es wirklich gespeichert ist
    ids.forEach((id) => b.newAnonFiles.delete(id));
    unnamed.forEach((id) => b.newAnon.delete(id));
  };
}

function schedule(b) {
  b.seq++;
  syncedWatch.touched(b.id);
  b.updatedAt = new Date();
  b.lastActive = Date.now();
  if (!b.timer) b.timer = setTimeout(() => flush(b), 1000);
}

// Speichern, ohne dass andere davon etwas merken: weder am Speicherstand noch am Zeitpunkt der letzten Änderung. Für Stimmen einer Skala.
function saveQuietly(b) {
  b.metaDirty = true;
  b.lastActive = Date.now();
  if (!b.timer) b.timer = setTimeout(() => flush(b), 1000);
}

// Allen Verbundenen den Speicherstand mitteilen
function saveState(b) {
  return { epoch: b.epoch, seq: b.seq, savedSeq: b.savedSeq, saveFailed: b.saveFailed };
}

function markSaved(b, seq, ok) {
  // Wurde nur still gespeichert (saveQuietly), erfährt es niemand
  if (ok && !b.saveFailed && seq <= b.savedSeq) return;
  if (ok) b.savedSeq = Math.max(b.savedSeq, seq);
  b.saveFailed = !ok;
  broadcast(b.id, { type: 'saved', ...saveState(b), at: Date.now() });
}

// Name eines Boards, gleich auf welchem Weg er kommt; leer, wenn nichts Lesbares übrig bleibt
const boardName = (v) => plainText(v, 200);

// seq: Damit ist alles bis dahin gespeichert, null: nicht alles. Steht in derselben Transaktion wie die Elemente, siehe holdsStand.
const MAX_SAVES = 20; // Ladungen des Boards, deren letzten Stand die Datenbank kennt
const saveMeta = (c, b, changed, seq = null) => c.query('UPDATE boards SET name = $2, session = $3, updated_at = CASE WHEN $4::boolean THEN now() ELSE updated_at END, saves = COALESCE($5::jsonb, saves) WHERE id = $1',
  [b.id, cleanJson(b.name), JSON.stringify(cleanJson(b.session)), changed, seq === null ? null : JSON.stringify([...(b.saves || []), [b.epoch, seq]].slice(-MAX_SAVES))]);

async function flush(b) {
  b.timer = null;
  if (b.removed) return;
  if (b.flushing) {
    b.timer = setTimeout(() => flush(b), 1000);
    return;
  }
  b.stuck = false;
  const seq = b.seq;
  const dirty = [...b.dirty];
  const deleted = [...b.deleted];
  const meta = b.metaDirty;
  // Schon wieder da (Rückgängig): nichts aufzubewahren. Das Übrige bleibt stehen, bis es gespeichert ist: Daran hängt, wer von Verborgenem weiß.
  for (const id of [...b.trash.keys()]) if (b.elements.has(id)) b.trash.delete(id);
  const trash = new Map(b.trash), unnamed = [...(b.newAnon || [])];
  const aside = b.asideChanged && b.ticketsAside ? JSON.stringify(Object.fromEntries(b.ticketsAside)) : null;
  b.saving = new Set(dirty); // steht noch nicht in der Datenbank, siehe duplicate
  for (const seen of b.copying || []) for (const id of dirty) seen.add(id);
  b.dirty.clear();
  b.deleted.clear();
  b.asideChanged = false;
  b.metaDirty = false;
  if (!dirty.length && !deleted.length && !trash.size && !meta && !b.newAnonFiles?.size && !unnamed.length) {
    // nichts zu schreiben (z. B. nur Zwischenschritte, die schon gespeichert sind)
    b.saving = null;
    if (seq > b.savedSeq) markSaved(b, seq, true);
    return;
  }
  b.flushing = true;
  let ok = true, anonSaved = null;
  try {
    // Dieselbe Fassung, zu der unnamed gehört, vor dem ersten Warten festgehalten: Was währenddessen anonym wird, käme sonst schon jetzt als anonym in die
    // Datenbank, sein Verlauf aber noch mit Namen. Es ist wieder vorgemerkt und wird mit seinem Verlauf beim nächsten Mal gespeichert.
    const list = dirty.map((id) => b.elements.get(id)).filter(Boolean).map(docBody.pack), json = JSON.stringify(list);
    if (unnamed.length) await activity.settled(b.id);
    await db.tx(async (c) => {
      if (list.length) {
        await c.query(
          `INSERT INTO elements (board_id, id, data)
           SELECT $1, e->>'id', e FROM jsonb_array_elements($2::jsonb) e
           ON CONFLICT (board_id, id) DO UPDATE SET data = EXCLUDED.data`, [b.id, json]);
      }
      if (deleted.length) await c.query('DELETE FROM elements WHERE board_id = $1 AND id = ANY($2::text[])', [b.id, deleted]);
      await saveOwners(c, b, dirty, deleted);
      if (trash.size) await deletedElements.save(c, b.id, trash);
      if (aside) await c.query('UPDATE board_trackers SET aside = $2 WHERE board_id = $1', [b.id, aside]);
      await saveMeta(c, b, seq > b.savedSeq, seq);
      anonSaved = await saveNameless(c, b, unnamed);
    });
    anonSaved?.();
    noteSealed(b, trash);
    for (const [id, entry] of trash) if (b.trash.get(id) === entry) b.trash.delete(id);
    if (trash.size) deletedElements.limit(b.id).catch((err) => log.warn('Gelöschte Elemente konnten nicht begrenzt werden', { boardId: b.id, err }));
    if (dirty.length || deleted.length) maybeAutoVersion(b);
  } catch (e) {
    // Board wurde inzwischen gelöscht (Fremdschlüssel) – nichts mehr zu speichern
    // (nur dieser Fremdschlüssel: Ein gerade entferntes Gastkonto darf die übrigen Änderungen nicht mitreißen)
    if (b.removed || (e.code === '23503' && !/user|owner_id|deleted_by/.test(e.constraint || ''))) {
      forget(b.id);
      return;
    }
    log.error('Board konnte nicht gesammelt gespeichert werden – speichere einzeln', { boardId: b.id, err: e });
    if (aside) b.asideChanged = true;
    ok = await flushIndividually(b, dirty, deleted, trash, unnamed);
  } finally {
    b.flushing = false;
    b.saving = null;
  }
  if (!b.removed) markSaved(b, seq, ok);
}

// Nach dem Speichern: Was seal in deleted-elements.js gerade gesperrt hat, gibt reopen wieder frei, sobald die Moderation es zurückholt
function noteSealed(b, trash) {
  for (const id of deletedElements.sealedOf(trash)) if (!b.elements.has(id)) (b.sealedReviews = b.sealedReviews || new Set()).add(id);
}

// Die Moderation holte ein Element zurück: Über seine Prüfungen und Sprechernotizen entscheidet wieder das Element
async function reopen(b, ids) {
  for (const id of ids) b.sealedReviews?.delete(id);
  if (b.flushing) await flushBoard(b.id); // Die Löschung ist gerade unterwegs und sperrte es danach wieder
  const there = ids.filter((id) => b.elements.has(id));
  if (!there.length) return;
  await require('./reviews').release(b.id, there);
  const frames = there.filter((id) => b.elements.get(id)?.type === 'frame');
  if (frames.length) await require('./slide-notes').release(b.id, frames);
}

// Eigentum an Notizen von Gästen: Ein inzwischen entfernter Gast hat kein Eigentum mehr und darf das Speichern nicht scheitern lassen
async function saveOwners(c, b, dirty, deleted) {
  if (deleted.length) await c.query('DELETE FROM element_owners WHERE board_id = $1 AND element_id = ANY($2::text[])', [b.id, deleted]);
  const list = dirty.filter((id) => b.owners.has(id)).map((id) => [id, b.owners.get(id)]);
  if (!list.length) return;
  await c.query(
    `INSERT INTO element_owners (board_id, element_id, user_id)
     SELECT $1, o->>0, u.id FROM jsonb_array_elements($2::jsonb) o JOIN users u ON u.id = (o->>1)::bigint
     ON CONFLICT DO NOTHING`, [b.id, JSON.stringify(list)]);
}

const invalidData = (e) => String(e.code || '').startsWith('22');

// Rückfallebene: jedes Element einzeln speichern, damit ein fehlerhaftes nicht alle anderen blockiert
async function flushIndividually(b, dirty, deleted, trash, unnamed) {
  let retry = false, left = false;
  const write = (id, data) => db.query(`INSERT INTO elements (board_id, id, data) VALUES ($1, $2, $3)
                      ON CONFLICT (board_id, id) DO UPDATE SET data = EXCLUDED.data`, [b.id, id, JSON.stringify(data)]);
  // Zuerst die Namen im Verlauf. Was danach noch in newAnon steht, wurde eben erst anonym, oder es misslang: Es wartet auf das nächste Mal.
  try {
    (await saveNameless(db, b, unnamed))();
  } catch (e) {
    log.error('Namen anonymer Beiträge konnten nicht entfernt werden', { boardId: b.id, err: e });
    b.metaDirty = true;
    retry = true;
  }
  const waits = (id) => !!b.newAnon?.has(id) && (retry = true);
  for (const id of dirty) {
    const el = b.elements.get(id);
    if (!el) continue;
    if (waits(id)) {
      b.dirty.add(id);
      continue;
    }
    try {
      try {
        await write(id, docBody.pack(el));
      } catch (e) {
        const data = docBody.pack(el), strict = invalidData(e) ? cleanJson(data) : data;
        if (strict === data) throw e;
        // Einmal ohne die Zeichen, die jsonb ablehnt. Was in der Datenbank steht, gilt dann auch im Speicher und bei allen, die das Board offen haben.
        await write(id, strict);
        log.warn('Element bereinigt gespeichert', { boardId: b.id, elementId: id });
        if (b.elements.get(id) === el) {
          const fixed = stored(docBody.isDoc(strict) ? { ...strict, body: { ...strict.body, rev: docBody.nextRev(strict.body.rev) } } : strict, b.id);
          b.elements.set(id, fixed);
          const seq = ++b.opSeq;
          for (const k of TEXT_FIELDS) if (typeof el[k] === 'string' && el[k] !== fixed[k]) textLog(b).add(docKey(id, k), TextOps.diff(el[k], fixed[k]), seq);
          broadcastOps(b, [{ op: 'upsert', el: fixed }], null, seq);
        }
      }
    } catch (e) {
      // Ungültiges bleibt vorgemerkt, und das Board gilt als nicht gespeichert. Von selbst versucht es niemand erneut, erst die nächste Änderung.
      b.dirty.add(id);
      if (invalidData(e)) {
        left = true;
        log.error('Element lässt sich nicht speichern (ungültige Daten)', { boardId: b.id, elementId: id, err: e });
      } else retry = true;
    }
  }
  try {
    if (deleted.length) await db.query('DELETE FROM elements WHERE board_id = $1 AND id = ANY($2::text[])', [b.id, deleted]);
    await saveOwners(db, b, dirty, deleted);
    await saveMeta(db, b, b.seq > b.savedSeq);
  } catch (e) {
    log.error('Board-Metadaten konnten nicht gespeichert werden', { boardId: b.id, err: e });
    // Inzwischen wieder da (Rückgängig): nicht löschen, sonst fehlte es nach dem nächsten Laden
    for (const id of deleted) if (!b.elements.has(id)) b.deleted.add(id);
    b.metaDirty = true;
    retry = true;
  }
  for (const [id, entry] of trash) {
    if (waits(id)) continue;
    const keep = (x) => deletedElements.save(db, b.id, new Map([[id, x]]));
    try {
      await keep(entry).catch((e) => {
        if (!entry || !invalidData(e)) throw e;
        return keep({ ...entry, el: cleanJson(docBody.pack(entry.el)) });
      });
      noteSealed(b, new Map([[id, entry]]));
      if (b.trash.get(id) === entry) b.trash.delete(id);
    } catch (e) {
      if (invalidData(e)) {
        log.error('Gelöschtes Element nicht aufbewahrt (ungültige Daten)', { boardId: b.id, elementId: id, err: e });
        if (b.trash.get(id) === entry) b.trash.delete(id);
      } else retry = true;
    }
  }
  if (retry && !b.removed) setTimeout(() => schedule(b), 3000);
  b.stuck = left && !retry;
  return !retry && !left;
}

async function flushBoard(id) {
  const b = cache.get(id);
  if (!b) return;
  clearTimeout(b.timer);
  b.timer = null;
  while (b.flushing) await new Promise((r) => setTimeout(r, 20));
  await flush(b);
}

async function flushAll() {
  await Promise.allSettled([...cache.keys()].map(flushBoard));
}
// Boards, auf denen noch etwas zu speichern ist. Was die Datenbank endgültig ablehnt (stuck), zählt nicht: Darauf zu warten hilft nicht.
const unsavedBoards = () => [...cache.values()].filter((b) => !b.removed && !b.stuck && (b.dirty.size || b.deleted.size || b.trash.size || b.metaDirty || b.flushing)).length;

function forget(id) {
  const b = cache.get(id);
  if (b) clearTimeout(b.timer);
  cache.delete(id);
}

// Auch, wenn gerade eine Anfrage daran arbeitet oder sich jemand verbindet
const heldBoards = () => [...holds, ...arrivals].map((x) => x.boardId);
const inUse = (id, b) => rooms.has(id) || heldBoards().includes(id) || b.dirty.size || b.deleted.size || b.trash.size || b.metaDirty || b.flushing;
const busyBoards = () => [...new Set([...rooms.keys(), ...heldBoards(), ...[...cache].filter(([id, b]) => inUse(id, b)).map(([id]) => id)])];
// Nach einer Sammelaktion: Was nur dafür geladen wurde und niemand offen hat, soll nicht minutenlang im Speicher liegen. Aufrufen nur, wenn das
// Board vorher nicht im Speicher war. Hat es seither noch jemand geladen, bleibt es und geht später mit den ungenutzten.
function release(id) {
  const b = cache.get(id);
  if (b && b.loads === 1 && !inUse(id, b)) forget(id);
}
const idleSince = (b) => Math.max(b.lastActive || 0, b.loadedAt || 0);
// Für einen Vorgang im Hintergrund geladen, der selbst mehrmals lädt (Ticketabgleich): geht in ein bis zwei Minuten. Hat es seither noch jemand
// geladen, bleibt es so lange wie jedes andere: Dessen Anfrage arbeitet vielleicht noch damit
const IDLE_MS = 5 * 60000;
function retire(id) {
  const b = cache.get(id);
  if (b && !b.loads && !inUse(id, b)) b.lastActive = b.loadedAt = Math.min(idleSince(b), Date.now() - IDLE_MS + 60000);
}

/* Geladene Boards dürfen zusammen nur einen Teil des Arbeitsspeichers belegen. Darüber gehen die am längsten ungenutzten vorzeitig: gespeicherte, die
   niemand offen hat und die eine Weile ruhten, damit kein laufender Vorgang seinen Stand verliert. Offene Boards bleiben immer. */
const HEAP = require('v8').getHeapStatistics().heap_size_limit;
const CACHE_BYTES = process.env.BOARD_CACHE_MB && Number(process.env.BOARD_CACHE_MB) > 0 ? Number(process.env.BOARD_CACHE_MB) * 1048576 : HEAP * 0.4;
const RESTED_MS = 60000, RESTED_TIGHT_MS = 10000; // die kürzere Ruhezeit gilt ab dem Anderthalbfachen
const weights = new WeakMap(); // Element → geschätzte Bytes. Geänderte Elemente sind neue Objekte
function weightOf(v) {
  if (typeof v === 'string') return 24 + v.length;
  if (!v || typeof v !== 'object') return 8;
  let n = weights.get(v) || 0;
  if (n) return n;
  n = 40;
  const body = v[docBody.BODY];
  if (body) n += weightOf(body.text) + weightOf(body.runs);
  for (const k in v) n += 16 + weightOf(v[k]);
  return n;
}
function bytesOf(b) {
  if (b.weighed?.seq === b.seq) return b.weighed.n;
  let n = 2000;
  for (const el of b.elements.values()) {
    if (!weights.has(el)) weights.set(el, weightOf(el));
    n += weights.get(el);
  }
  b.weighed = { seq: b.seq, n };
  return n;
}

// Nicht mehr genutzte Boards aus dem Speicher entfernen
function sweep({ now = Date.now(), limit = CACHE_BYTES } = {}) {
  let total = 0;
  const idle = [];
  for (const [id, b] of cache) {
    if (!inUse(id, b) && now - idleSince(b) > IDLE_MS) {
      forget(id);
      continue;
    }
    total += bytesOf(b);
    if (!inUse(id, b)) idle.push([id, b]);
  }
  const before = total;
  idle.sort((x, y) => idleSince(x[1]) - idleSince(y[1]));
  for (const [id, b] of idle) {
    if (total <= limit || now - idleSince(b) < (total > limit * 1.5 ? RESTED_TIGHT_MS : RESTED_MS)) break;
    total -= bytesOf(b);
    forget(id);
  }
  if (total < before) log.info('Speicher für Boards ausgeschöpft, unbenutzte entladen', { mb: Math.round(before / 1048576), now: Math.round(total / 1048576) });
  return total;
}
setInterval(sweep, 60000).unref();
let swept = 0;

// Neues Board (Vorlage, Import, Kopie einer Version). Zuweisungen und Moderationssperren werden nicht übernommen;
// bei nicht vertrauenswürdigen Daten (Import) verlieren Kommentare zudem die Benutzer-IDs ihrer Beiträge –
// der Name bleibt als Text erhalten, gilt aber nicht als echte Autorschaft.
function forCopy(el, trusted) {
  if (!el) return null;
  // Importiert: Die Dateien liegen auf dem Herkunfts-Board, Karten verlieren ihre Anhänge und Kacheln unten den Verweis
  const o = { ...(trusted ? el : withoutCardFiles(el)) };
  delete o.task;
  delete o.modLock;
  delete o.ext;
  delete o.stage; // Der Stand des Ablaufs gehört zum Herkunfts-Board
  // Die Nummern in Reaktionen und Erwähnungen gehören in einer anderen Installation zu anderen Personen
  if (!trusted) delete o.reactions;
  if (!trusted && o.type === 'comment' && Array.isArray(o.thread)) {
    // Bilder und Sprachnachrichten liegen auf dem Herkunfts-Board; Beiträge nur damit wären danach leer
    const kept = o.thread.filter((m) => m.text || !(m.images || m.voice)).map(({ uid, images, voice, reactions, mentions, ...m }) => m);
    if (!kept.length && o.thread.length) return null;
    o.thread = kept;
  }
  if (!trusted && o.type === 'file') {
    delete o.fileId;
    delete o.preview;
  }
  return o;
}

// Was ein Import verliert: Inhalte, die auf dem Herkunfts-Board liegen (siehe forCopy), und Elemente ohne gültige oder mit doppelter Kennung
function countSkipped(skipped, given) {
  const seen = new Set();
  for (const e of given) {
    if (!e || seen.has(e.id)) {
      skipped.invalid++;
      continue;
    }
    seen.add(e.id);
    skipped.files += fileIdsOf(e).length;
    if (e.type === 'comment') for (const m of e.thread || []) skipped.attachments += (m.images?.length || 0) + (m.voice ? 1 : 0);
  }
}

// config: Kartenfelder und Ebenen (board-config.forCopy), about: Beschreibung und Symbol (board-info.forCopy)
// grown: aus einer Bereichsvorlage, deren Verweise eben umgeschrieben wurden (doc-body.js)
// skipped: { files, attachments, invalid } zählt mit, was nicht übernommen wird (Import)
// startView: Startansicht, gilt nur, wenn sie zu den Elementen passt; notes: Notizen zum Board aus einer JSON-Datei
// linksFrom: Board, von dem die Elemente stammen (null: unbekannt). Links in Texten auf seine Elemente führen danach hierher; origin: Adresse dieser Installation
// classFrom: Board, dessen Vertraulichkeitsstufe und KI-Schalter die Kopie erbt, classId, aiOff: Stufe und KI-Schalter einer Bereichsvorlage; gibt es sie nicht (mehr), gilt der Standard (Trigger in Migration 34)
const create = (spec) => db.tx((c) => insert(c, spec));
async function insert(c, { id = newId(), name, ownerId, elements = [], trusted = false, config = {}, about = {}, classFrom = null, classId = null, aiOff = false, grown = false, skipped = null, startView = null, notes = null, linksFrom, origin = null }) {
  await c.query('INSERT INTO boards (id, name, owner_id, session, description, icon, class_id, ai_off) VALUES ($1, $2, $3, $4, $5, $6, COALESCE((SELECT class_id FROM boards WHERE id = $7), (SELECT k.id FROM board_classes k WHERE k.id = $8)), COALESCE((SELECT ai_off FROM boards WHERE id = $7), $9))', [id, boardName(name) || require('./i18n').tr('Unbenanntes Board'), ownerId, JSON.stringify(config), about.description || '', about.icon || '', classFrom, classId, aiOff]);
  let given = (Array.isArray(elements) ? elements : []).map((e) => sanitizeElement(e && docBody.pack(e)));
  // Vom Browser angelegt (Import, Vorlage): Zu Großes kommt nicht mit, und die Antwort nennt die Zahl. Kopien auf dem Server behalten, was sie haben.
  if (skipped) {
    const { kept, left } = Limits.fit(given);
    skipped.tooLarge = left;
    given = kept;
    countSkipped(skipped, given);
  }
  let list = given.map((e) => forCopy(e, trusted)).filter(Boolean)
    .map((e) => (e.type === 'doc' ? docBody.pack(docBody.unpack(e, id)) : e));
  // Was von einem Board stammt, passt schon
  const tooBig = !trusted && docBody.refusal(list, grown);
  if (tooBig) throw new HttpError(413, tooBig);
  // Verweise auf Elemente, die nicht mitkommen, liefen ins Leere
  const all = new Set(list.map((e) => e.id));
  const whole = list.filter((e) => e.type !== 'connector' || [e.from, e.to].every((x) => !x?.id || all.has(x.id)));
  if (skipped) skipped.invalid += list.length - whole.length; // Linien ohne ihr Ziel wären unsichtbar
  list = whole;
  const ids = new Set(list.map((e) => e.id));
  for (const e of list) {
    if (e.linkTo && !ids.has(e.linkTo)) delete e.linkTo;
    if (e.glue && e.anchor && !ids.has(e.anchor.id)) delete e.anchor;
    if (linksFrom !== undefined) relinkTexts(e, { from: linksFrom, to: id, ids, origin });
    boardConfig.fit(config, e, null, true);
    if (!trusted) boardConfig.limits(e);
  }
  if (list.length) {
    await c.query(
      `INSERT INTO elements (board_id, id, data)
       SELECT $1, e->>'id', e FROM jsonb_array_elements($2::jsonb) e ON CONFLICT DO NOTHING`, [id, JSON.stringify(list)]);
  }
  if (startView) {
    const start = cleanStartView({ elements: new Map(list.map((e) => [e.id, e])) }, startView);
    if (start) await c.query(`UPDATE boards SET session = session || jsonb_build_object('startView', $2::jsonb) WHERE id = $1`, [id, JSON.stringify(start)]);
    else if (skipped) skipped.startView = 1;
  }
  if (notes && !(await require('./board-notes').fill(id, notes, ids, c)) && skipped) skipped.boardNotes = 1;
  return id;
}

// Links auf Elemente im Text und im Inhalt von Dokumenten. Liefert, ob sich etwas geändert hat
function relinkTexts(e, how) {
  const was = [e.runs, e.body?.runs];
  if (e.runs) e.runs = TextRuns.relink(e.runs, how);
  if (e.body?.runs) e.body = { ...e.body, runs: TextRuns.relink(e.body.runs, how) };
  return JSON.stringify(was) !== JSON.stringify([e.runs, e.body?.runs]);
}

// Dasselbe in einer Kopie, die in der Datenbank entstand
async function relinkCopy(srcId, id, c) {
  const rows = (await c.query(`SELECT id, data->'runs' AS runs, data#>'{body,runs}' AS inner_runs FROM elements WHERE board_id = $1
    AND (strpos((data->'runs')::text, $2) > 0 OR strpos((data#>'{body,runs}')::text, $2) > 0)`, [id, `/board/${srcId}#el=`])).rows;
  if (!rows.length) return;
  const ids = new Set((await c.query('SELECT id FROM elements WHERE board_id = $1', [id])).rows.map((r) => r.id));
  const list = rows.map((r) => ({ id: r.id, ...(r.runs ? { runs: r.runs } : {}), ...(r.inner_runs ? { body: { runs: r.inner_runs } } : {}) })).filter((e) => relinkTexts(e, { from: srcId, to: id, ids }));
  for (const [path, part] of [['{runs}', (e) => e.runs], ['{body,runs}', (e) => e.body?.runs]]) {
    const set = list.filter(part).map((e) => ({ id: e.id, v: part(e) }));
    // OFFSET 0: Die Liste wird einmal gelesen. Über die eben angelegten Zeilen weiß die Datenbank noch nichts und ginge sie sonst je Element neu durch
    if (set.length) await c.query(`UPDATE elements e SET data = jsonb_set(e.data, '${path}', x.v->'v')
      FROM (SELECT v, v->>'id' AS id FROM jsonb_array_elements($2::jsonb) v OFFSET 0) x WHERE e.board_id = $1 AND e.id = x.id`, [id, JSON.stringify(set)]);
  }
}

// Dateien und Kommentarbilder, auf die die Kopie verweist, zählen für das Konto, dem sie gehört (room: siehe storage.js)
async function copyUploads(srcId, dstId, ownerId, c, room) {
  const parts = [require('./files'), require('./comment-images')];
  let bytes = 0;
  for (const p of parts) bytes += await p.referencedSize(srcId, dstId, c);
  await room(bytes);
  for (const p of parts) await p.copyReferenced(srcId, dstId, ownerId, c);
}

// Kopiert ein Board für diese Person. Bis die Transaktion läuft, kann viel Zeit vergehen (Speichern, Warteschlange des Kontingents, große Dateien):
// Ob sie kopieren darf und was sie nicht sehen darf, entscheidet darum der Stand in der Transaktion, nicht der beim Aufruf.
// part: Teil eines Ordners, der erst mit allen Boards fertig ist (folder-copy.js)
async function duplicate(srcId, user, { part = false } = {}) {
  const ownerId = user.id, uid = String(user.id);
  // Der Inhalt kommt aus der Datenbank, und was dort noch fehlt oder sich währenddessen ändert, aus dem Speicher; was die Person sehen darf, sagt immer
  // der Speicher. Ließ sich das Board nicht speichern, entsteht keine Kopie. Hat die Warteschlange lange gedauert, liegt es vielleicht nicht mehr im Speicher.
  const live = async (c) => {
    const b = await current(srcId, c);
    if (!b) throw new HttpError(404, 'Board nicht gefunden.');
    if (b.restoring || b.removed) throw new HttpError(409, 'Board wird gerade wiederhergestellt.');
    if (b.saveFailed) throw new HttpError(503, 'Das Board ließ sich gerade nicht speichern und darum nicht kopieren. Bitte versuche es gleich noch einmal.');
    return b;
  };
  if (!(await load(srcId))) throw new HttpError(404, 'Board nicht gefunden.');
  await flushBoard(srcId);
  await live();
  const id = newId();
  // Was sich ab jetzt ändert, ist entweder noch vorgemerkt (dirty) oder ging durch flush, das es hier einträgt
  const changed = new Set();
  let from = null;
  await require('./storage').run(ownerId, async (c, room) => {
    from = await live(c);
    for (const x of [...from.dirty, ...(from.saving || [])]) changed.add(x);
    (from.copying = from.copying || new Set()).add(changed);
    const allowed = async () => {
      const who = (await c.query(`SELECT * FROM users WHERE id = $1 AND status = 'active'`, [uid])).rows[0];
      const { board, role } = await access(srcId, who, c);
      if (!board || !role || !mayCopy(board, role)) throw rightsChanged();
      if (isQuiet(board)) throw new HttpError(403, INCOGNITO_TEXT, 'incognito');
      return { user: who, role };
    };
    await c.query(`INSERT INTO boards (id, name, owner_id, thumbnail, tags, description, icon, class_id, ai_off, session)
                   SELECT $2, replace($4::text, '{0}', name), $3, thumbnail, tags, description, icon, class_id, ai_off, jsonb_strip_nulls(jsonb_build_object('startView', session->'startView', 'cardFields', session->'cardFields', 'layers', session->'layers', 'commentLabels', session->'commentLabels', 'background', session->'background')) FROM boards WHERE id = $1`, [srcId, id, ownerId, require('./i18n').tr('{0} (Kopie)')]);
    if (part) await c.query('INSERT INTO unfinished_copies (board_id) VALUES ($1)', [id]);
    // Private Elemente anderer werden nicht mitkopiert, eigene werden in der Kopie öffentlich.
    await c.query(`INSERT INTO elements (board_id, id, data)
                   SELECT $2, id, data - 'priv' - 'privName' - 'task' - 'modLock' - 'reactions' - 'ext' - 'stage' FROM elements
                    WHERE board_id = $1 AND (NOT data ? 'priv' OR data->>'priv' = $3)`, [srcId, id, uid]);
    // Inhalte verborgener Bereiche nur, wenn die kopierende Person sie sehen darf. Maßgeblich ist der Speicher: Die Datenbank kann hinterherhinken.
    const reader = await allowed();
    const copied = (await c.query('SELECT id FROM elements WHERE board_id = $1', [id])).rows.map((r) => r.id);
    const before = await live(c);
    // Bis zum fertigen Text kein await: Rechte, Sichtbarkeit und Inhalt gehören zum selben Stand
    const hidden = [...before.elements.values()].filter((e) => !canSeeElement(before, e, uid, reader.role)).map((e) => e.id);
    const drop = copied.filter((x) => !canSeeElement(before, before.elements.get(x), uid, reader.role));
    const late = [...(before === from ? new Set([...changed, ...before.dirty]) : before.elements.keys())].map((x) => before.elements.get(x))
      .filter((e) => canSeeElement(before, e, uid, reader.role));
    const latest = late.length ? JSON.stringify(late.map((e) => {
      const { priv, privName, task, modLock, reactions, ext, stage, ...rest } = docBody.pack(e);
      return rest;
    })) : null;
    if (latest) {
      copied.push(...late.map((e) => e.id));
      await c.query(`INSERT INTO elements (board_id, id, data) SELECT $1, e->>'id', e FROM jsonb_array_elements($2::jsonb) e
                     ON CONFLICT (board_id, id) DO UPDATE SET data = EXCLUDED.data`, [id, latest]);
    }
    if (drop.length) await c.query('DELETE FROM elements WHERE board_id = $1 AND id = ANY($2::text[])', [id, drop]);
    // Verbinder zu einem Element, das nicht mitkommt: Ihre Beschriftung gehört zu dessen Inhalt
    await c.query(`DELETE FROM elements k WHERE k.board_id = $2 AND k.data->>'type' = 'connector'
                     AND (k.data#>>'{from,id}' = ANY($3::text[]) OR k.data#>>'{to,id}' = ANY($3::text[])
                       OR EXISTS (SELECT 1 FROM elements s WHERE s.board_id = $1 AND s.id IN (k.data#>>'{from,id}', k.data#>>'{to,id}')
                                    AND NOT EXISTS (SELECT 1 FROM elements n WHERE n.board_id = $2 AND n.id = s.id)))`, [srcId, id, hidden]);
    // Reaktionen an Kommentarbeiträgen gehören wie die an Elementen zum Herkunfts-Board
    await c.query(`UPDATE elements SET data = jsonb_set(data, '{thread}', (SELECT COALESCE(jsonb_agg(m - 'reactions' ORDER BY n), '[]') FROM jsonb_array_elements(data->'thread') WITH ORDINALITY t(m, n)))
                    WHERE board_id = $1 AND data->>'type' = 'comment' AND jsonb_path_exists(data, '$.thread[*].reactions')`, [id]);
    // Verweise auf nicht mitkopierte Elemente entfallen
    await c.query(`UPDATE elements k SET data = data - 'linkTo' WHERE k.board_id = $1 AND k.data ? 'linkTo'
                     AND NOT EXISTS (SELECT 1 FROM elements n WHERE n.board_id = $1 AND n.id = k.data->>'linkTo')`, [id]);
    // Ein Klebepunkt an etwas, das nicht mitkam, liegt danach lose
    await c.query(`UPDATE elements k SET data = data - 'anchor' WHERE k.board_id = $1 AND k.data ? 'glue' AND k.data ? 'anchor'
                     AND NOT EXISTS (SELECT 1 FROM elements n WHERE n.board_id = $1 AND n.id = k.data#>>'{anchor,id}')`, [id]);
    await relinkCopy(srcId, id, c);
    await copyUploads(srcId, id, ownerId, c, room);
    await require('./slide-notes').copy(await live(c), id, reader.user, reader.role, c);
    await require('./board-notes').copy(srcId, id, c);
    // Dateien zu kopieren dauert: Hat sich inzwischen etwas geändert, entsteht keine Kopie
    const dropped = new Set(drop), { role } = await allowed(), b = await live(c);
    if (role !== reader.role || copied.some((x) => !dropped.has(x) && b.elements.has(x) && !canSeeElement(b, b.elements.get(x), uid, role))) throw rightsChanged();
  }).finally(() => from?.copying.delete(changed));
  return id;
}

/* ================================================================== */
/* Versionen (Sicherungspunkte eines Boards)                           */
/* ================================================================== */

async function createVersion(boardId, { kind = 'manual', label = null, userId = null } = {}) {
  const r = await db.one(
    `INSERT INTO board_versions (board_id, kind, label, created_by, name, element_count, data)
     SELECT b.id, $2, $3, $4, b.name, count(e.id), COALESCE(jsonb_agg(e.data) FILTER (WHERE e.id IS NOT NULL), '[]'::jsonb)
       FROM boards b LEFT JOIN elements e ON e.board_id = b.id
      WHERE b.id = $1 AND (SELECT COALESCE(sum(octet_length(data::text)), 0) FROM elements WHERE board_id = $1) < $5
      GROUP BY b.id, b.name
     RETURNING id, created_at`, [boardId, kind, label ? String(label).slice(0, 120) : null, userId, MAX_VERSION_BYTES]);
  if (!r) return null;
  await db.query(
    `DELETE FROM board_versions WHERE board_id = $1 AND kind = $2 AND id NOT IN (
       SELECT id FROM board_versions WHERE board_id = $1 AND kind = $2 ORDER BY created_at DESC LIMIT $3)`,
    [boardId, kind, VERSION_KEEP[kind] || 25]);
  const b = cache.get(boardId);
  if (b) b.lastVersionAt = Date.now();
  return r;
}

function maybeAutoVersion(b) {
  if (Date.now() - (b.lastVersionAt || 0) < AUTO_VERSION_MS) return;
  b.lastVersionAt = Date.now();
  createVersion(b.id, { kind: 'auto' }).catch((e) => log.error('Automatische Version fehlgeschlagen', { boardId: b.id, err: e }));
}

async function versionData(boardId, versionId) {
  if (!/^\d{1,18}$/.test(String(versionId))) return null;
  return db.one('SELECT id, name, kind, label, created_at, data FROM board_versions WHERE id = $1 AND board_id = $2', [versionId, boardId]);
}

// Was eine Person von einem alten Stand sehen darf. Es gilt das Strengere aus damals und heute: Fremdes Privates und Verborgenes bleibt weg, gleich
// ob es in der Version oder erst jetzt dazu wurde, ebenso Dateien, die heute nur in Unsichtbarem stecken. live: das Board, wie es jetzt ist
function versionView(live, data, uid, role) {
  uid = String(uid);
  const all = (Array.isArray(data) ? data : []).filter((e) => e && validId(e.id));
  const foreign = (e) => !!e?.priv && String(e.priv) !== uid;
  let els = all.filter((e) => !foreign(e) && !foreign(live.elements.get(e.id)));
  if (!isFacilitator(live, uid, role)) {
    const now = concealedOf(live);
    const covering = (e) => e.type === 'frame' && (e.concealed || !!live.elements.get(e.id)?.concealed);
    const then = ConcealOps.concealedIds(all.map((e) => (covering(e) ? { ...e, concealed: true } : e)));
    const areas = ConcealOps.areasOf(live.elements), old = areas.length ? new Map(all.map((e) => [e.id, e])) : null;
    els = els.filter((e) => !then.has(e.id) && !now.has(e.id) && !ConcealOps.inAreas(e, areas) && !ConcealOps.lineTouches(e, areas, (id) => old.get(id)));
  }
  const shown = new Map(); // Datei -> zeigt sie heute etwas, das diese Person sieht?
  for (const e of live.elements.values()) for (const id of fileIdsOf(e)) if (!shown.get(id)) shown.set(id, canSeeElement(live, e, uid, role));
  const lacks = (e) => fileIdsOf(e).filter((id) => shown.get(id) === false);
  els = els.filter((e) => e.type !== 'file' || !lacks(e).length).map((e) => {
    const gone = lacks(e).map(cardFileKey);
    return gone.length ? Object.fromEntries(Object.entries(e).filter(([k]) => !gone.includes(k))) : e; // eine Karte bleibt ohne diese Anhänge
  });
  // Verbinder zu einem Element, das nicht mitkommt: Ihre Beschriftung gehört zu dessen Inhalt
  const kept = new Set(els.map((e) => e.id));
  const left = new Set(all.filter((e) => !kept.has(e.id)).map((e) => e.id));
  return els.filter((e) => ![e.from, e.to].some((x) => x && left.has(x.id)));
}

// Ein Element daraus für den Browser: ohne Autor, Gespräche, Reaktionen und Sperren. Wer etwas schrieb, kann seither namenlos geworden sein.
// Positivliste (COPIED in public-content.js): Unbekannte Felder alter Stände bleiben hier.
// null: nicht dabei (Kommentare; eigene private Beiträge, die nie aufgedeckt wurden: Herauskopiert stünden sie offen da)
const VERSION_KEEPS = ['assignee', 'assigneeId', 'coAssignees', 'stage', 'anchor', 'concealed', 'syncRef'];
function versionElement(live, el) {
  const now = live.elements.get(el.id);
  if (!Object.hasOwn(COPIED, el.type) || (el.priv && (!now || now.priv))) return null;
  const o = { id: el.id, type: el.type, ...(isBackdrop(el) || el.locked ? { backdrop: isBackdrop(el) } : {}) };
  for (const k of [...COPIED[el.type], ...VERSION_KEEPS]) if (el[k] !== undefined) o[k] = el[k];
  if (el.type === 'doc' && el.body) o.body = docBody.plain(el); // steht in der Version, also zum Lesen und Herauskopieren dabei
  if (el.type === 'card') for (const k of Object.keys(el)) if (CARD_VALUE_RE.test(k)) o[k] = el[k];
  for (const k of cardFileKeys(el)) o[k] = el[k];
  boardConfig.fit(live.session, o, null, true);
  if (typeof o.src === 'string' && now?.src === o.src) {
    delete o.src;
    o.sameSrc = true;
  }
  return o;
}

// Änderte eine Version etwas auf einer gesperrten Ebene? Reaktionen zählen nicht, sie sind dort auch sonst erlaubt.
function lockedLayersDiffer(b, list) {
  if (!(b.session.layers || []).some((l) => l.locked)) return false;
  const on = (els) => new Map([...els].filter((e) => boardConfig.layerLocked(b.session, e)).map((e) => [e.id, JSON.parse(JSON.stringify({ ...docBody.comparable(e), reactions: undefined }))]));
  return !isDeepStrictEqual(on(b.elements.values()), on(list));
}

const NOT_SAVED = 'Das Board ließ sich gerade nicht speichern. Bitte versuche es gleich noch einmal.';

// Stellt eine Version wieder her. Der aktuelle Stand wird vorher selbst als Version gesichert.
async function restoreVersion(boardId, versionId, user, role) {
  const v = await versionData(boardId, versionId);
  if (!v) return null;
  // Wer wiederherstellt, darf danach aufdecken. Private Beiträge anderer kämen so ans Licht, auch inzwischen gelöschte.
  if (role !== 'owner' && (Array.isArray(v.data) ? v.data : []).some((e) => e && e.priv && String(e.priv) !== String(user.id))) {
    throw new HttpError(403, 'Diese Version enthält private Beiträge anderer. Wiederherstellen kann sie nur der Besitzer.');
  }
  const b = await load(boardId);
  if (!b) return null;
  assertWritable(b);
  // Während des Wiederherstellens keine Änderungen annehmen (sie gingen sonst still verloren)
  b.restoring = true;
  try {
    await flushBoard(boardId);
    // Die Sicherung davor entsteht aus der Datenbank: Was dort fehlt, wäre danach nirgends mehr
    if (b.saveFailed) throw new HttpError(503, NOT_SAVED);
    // Was seither anonym wurde, kommt ohne Namen zurück
    const { nameless } = await require('./anonymous').of(boardId);
    const list = (Array.isArray(v.data) ? v.data : []).filter((e) => e && validId(e.id)).map(nameless);
    // Schon jetzt anonym oder anonym gelöscht: Der Verlauf bleibt, wie er ist. Alles andere verliert die Namen, auch wenn die Kennung früher einmal anonym war:
    // Inzwischen kann darunter etwas Neues mit Namen entstanden sein.
    const unnamed = list.filter((e) => e.anon && !(b.elements.has(e.id) ? b.elements.get(e.id).anon : b.anonDeleted.has(e.id))).map((e) => e.id);
    // Felder und Ebenen gehören zum Board, nicht zur Version: Werte gelöschter Felder und Verweise auf gelöschte Ebenen kommen nicht zurück
    list.forEach((e) => boardConfig.fit(b.session, e, null, true));
    await require('./files').dropMissing(boardId, list);
    if (lockedLayersDiffer(b, list)) throw new HttpError(409, 'Die Version unterscheidet sich auf einer gesperrten Ebene vom aktuellen Stand. Entsperre die Ebene zuerst.', 'locked');
    if (reviewContent.heldDiffers(b, list)) throw new HttpError(409, 'Die Version unterscheidet sich in einem Bereich, der gerade geprüft wird und gesperrt ist. Hebe die Sperre im Panel „Prüfungen“ zuerst auf.', 'locked');
    // Neuer Stand: Offene Dokumente erkennen daran, dass sie neu laden müssen, auch wenn der alte Text wiederkommt
    for (const e of list) if (e.type === 'doc') e.body = { ...docBody.rawBody(e.body), rev: docBody.nextRev(), saves: [] };
    const backup = await createVersion(boardId, { kind: 'restore', label: 'Stand vor dem Wiederherstellen', userId: user.id });
    if (!backup) {
      const e = new Error('Das Board ist zu groß, um den aktuellen Stand vorher zu sichern. Wiederherstellen abgebrochen.');
      e.status = 413;
      throw e;
    }
    // Enthält die Version noch nicht aufgedeckte private Elemente, bleiben sie privat und der private Modus wird
    // (wieder) aktiviert – sie müssen erneut aufgedeckt werden, statt ungefragt sichtbar zu werden
    const session = { ...b.session, voting: null, estimation: null, breakout: null, spotlight: null, scales: null };
    if (list.some((e) => e.priv) && !(session.privateMode && session.privateMode.active)) {
      session.privateMode = { active: true, by: user.display_name || user.username, byId: String(user.id), startedAt: Date.now(), anonymous: list.some((e) => e.priv && e.anon), restored: true };
    }
    clearTimeout(b.timer);
    b.timer = null;
    const back = new Set(list.map((e) => e.id)), covered = concealedOf(b);
    if (unnamed.length) await activity.flush(boardId);
    b.turning = unnamed; // Wer währenddessen den Verlauf abruft, bekommt keine Namen mehr
    activity.expectNameless(boardId, unnamed);
    const lost = [...b.elements.values()].filter((e) => !back.has(e.id));
    await db.tx(async (c) => {
      await deletedElements.seal(c, boardId, lost.filter((e) => e.priv || e.concealed || covered.has(e.id)).map((e) => e.id));
      await deletedElements.dropCommentNews(c, boardId, lost.filter((e) => e.type === 'comment').map((e) => e.id));
      await c.query('DELETE FROM elements WHERE board_id = $1', [boardId]);
      // Versionen kennen kein Eigentum: Hinter einer Kennung kann jetzt ein anderer Stand liegen, darum gehört nichts mehr einem Gast
      await c.query('DELETE FROM element_owners WHERE board_id = $1', [boardId]);
      if (list.length) {
        await c.query(`INSERT INTO elements (board_id, id, data) SELECT $1, e->>'id', e FROM jsonb_array_elements($2::jsonb) e ON CONFLICT DO NOTHING`, [boardId, JSON.stringify(list)]);
      }
      // Holt die Moderation es zurück, entscheidet über Prüfungen und Sprechernotizen wieder das Element (wie reopen)
      if (isFacilitator(b, String(user.id), role)) for (const [t, ids] of [['reviews', [...back]], ['slide_notes', list.filter((e) => e.type === 'frame').map((e) => e.id)]]) {
        await c.query(`UPDATE ${t} SET restricted = false WHERE board_id = $1 AND element_id = ANY($2::text[]) AND restricted`, [boardId, ids]);
      }
      await c.query('UPDATE boards SET session = $2, updated_at = now() WHERE id = $1', [boardId, JSON.stringify(cleanJson(session))]);
      await activity.unname(c, boardId, unnamed);
    });
    activity.forgetNames(boardId, unnamed);
    b.removed = true; // alte Instanz im Speicher verwerfen
    forget(boardId);
    // Alle Verbundenen laden den wiederhergestellten Stand neu
    kickWhere(boardId, () => true, 'restored');
    return { count: list.length };
  } finally {
    b.restoring = false;
    b.turning = null;
    if (!b.removed && b.metaDirty) schedule(b); // ohne Erfolg: Der angehaltene Takt läuft weiter
  }
}

// Endgültig löschen (Papierkorb leeren, Benutzer löschen). Unter Aufbewahrung geht es nicht: Dann bleibt alles, wie es ist (lib/legal-hold.js)
// trashed: nur, wenn das Board dann noch mindestens so viele Tage im Papierkorb liegt. Jemand kann es inzwischen zurückgeholt haben, dann bleibt alles
// unberührt. Liefert, ob es gelöscht ist.
async function remove(id, { trashed = null } = {}) {
  const legalHold = require('./legal-hold');
  if ((await legalHold.heldAmong([id])).length) throw legalHold.explain({ code: 'VB001' });
  if (trashed !== null) {
    const gone = await db.one('DELETE FROM boards WHERE id = $1 AND deleted_at <= now() - make_interval(days => $2) RETURNING id', [id, trashed]).catch((e) => {
      throw legalHold.explain(e);
    });
    if (!gone) return false;
  }
  removed.add(id);
  const b = cache.get(id);
  if (b) b.removed = true;
  broadcast(id, { type: 'deleted' });
  closeRoom(id);
  forget(id);
  try {
    if (trashed === null) await db.query('DELETE FROM boards WHERE id = $1', [id]);
  } catch (e) {
    removed.delete(id); // Es gibt das Board noch, etwa weil die Aufbewahrung eben erst begann
    throw legalHold.explain(e);
  }
  setTimeout(() => removed.delete(id), 60000).unref();
  return true;
}

// Ein halb angelegtes Board wieder entfernen. Gehört es jemandem unter Aufbewahrung, landet es stattdessen im Papierkorb.
async function discard(id, userId) {
  try {
    await remove(id);
  } catch (e) {
    if (e.code !== 'board_kept') throw e;
    await trash(id, userId);
  }
}

// In den Papierkorb legen: Board ist für alle unzugänglich, bleibt aber wiederherstellbar
// mustBe: nur, wenn diese Person dann noch Besitzer ist. only: wie bei setArchived. Liefert, ob das Board dort liegt.
async function trash(id, userId, mustBe = null, only = null) {
  while (cache.get(id)?.restoring) await new Promise((r) => setTimeout(r, 50));
  if (only && busyBoards().includes(id)) return false;
  // Zwischen dem Speichern und dem Verschieben nichts mehr annehmen: Es käme nicht mehr in die Datenbank und fehlte nach dem Zurückholen
  const held = cache.get(id);
  if (held) held.restoring = true;
  try {
    await flushBoard(id);
    // Mit dem Verschieben endet auch jeder weitere Versuch. Was die Datenbank endgültig ablehnt (stuck), hält das Löschen nicht auf.
    if (held?.saveFailed && !held.stuck) throw new HttpError(503, NOT_SAVED);
    if (!(await db.one(moving('UPDATE boards b SET deleted_at = now(), deleted_by = $2 WHERE b.id = $1 AND b.deleted_at IS NULL AND ($3::bigint IS NULL OR b.owner_id = $3)', only), [id, userId, mustBe]))) return false;
    if (held) held.removed = true;
  } finally {
    if (held) held.restoring = false;
    if (held && !held.removed && held.metaDirty) schedule(held);
  }
  const b = cache.get(id);
  if (b) b.removed = true;
  broadcast(id, { type: 'deleted' });
  closeRoom(id);
  forget(id);
  return true;
}

async function untrash(id) {
  // Im Papierkorb ruhten die Einbettungen: Ihre Frist für Ungenutztes beginnt neu, und zwar bevor sie wieder zählt
  await db.query('UPDATE board_embeds e SET used_at = now() FROM boards b WHERE b.id = $1 AND b.deleted_at IS NOT NULL AND e.board_id = b.id AND e.revoked_at IS NULL', [id]);
  const r = await db.one('UPDATE boards SET deleted_at = NULL, deleted_by = NULL, used_at = now() WHERE id = $1 AND deleted_at IS NOT NULL RETURNING id', [id]);
  return !!r;
}

// Abgelaufene Boards aus dem Papierkorb endgültig entfernen
async function purgeTrash(days) {
  const rows = (await db.query(`SELECT id FROM boards WHERE deleted_at < now() - make_interval(days => $1) AND NOT board_kept(id)`, [days])).rows;
  let count = 0;
  for (const r of rows) {
    // Eines, das sich nicht löschen lässt, hält die übrigen nicht auf
    await remove(r.id, { trashed: days }).then((gone) => {
      if (!gone) return;
      count++;
      require('./audit').log(null, 'board_deleted', { details: { board: r.id, reason: 'expired' } });
    }, (err) => log.warn('Board im Papierkorb ließ sich nicht löschen', { boardId: r.id, err }));
  }
  if (count) log.info('Papierkorb geleert', { count });
  return count;
}

async function rename(id, name) {
  name = boardName(name);
  if (!name) throw new HttpError(400, 'Bitte gib dem Board einen Namen.');
  const b = cache.get(id);
  if (b) assertWritable(b);
  if (b) {
    b.name = name;
    b.metaDirty = true;
    schedule(b);
  } else {
    await db.query('UPDATE boards SET name = $2, updated_at = now() WHERE id = $1', [id, name]);
    syncedWatch.touched(id);
  }
  broadcast(id, { type: 'ops', ops: [{ op: 'rename', name }] });
}

function setLinkAccess(id, linkAccess) {
  const b = cache.get(id);
  if (b) b.linkAccess = linkAccess;
}

// Nach einer Änderung an der Link-Freigabe: Wer dadurch eine andere Rolle hat, verbindet sich neu. Das trifft auch Mitglieder:
// Die Rolle ist das Maximum aus Mitgliedschaft und Link, sie kann also mit dem Link sinken.
async function kickChanged(boardId) {
  syncedWatch.touched(boardId, true);
  facilitatorsChanged(boardId, null);
  for (const uid of new Set(connected(boardId).filter((c) => c.role !== 'owner').map((c) => c.uid))) await kickStale(boardId, uid);
}

// Alle Verbindungen eines Boards, auch eben beendete, solche mit laufender Anfrage und solche im Aufbau
const connected = (boardId) => [...(rooms.get(boardId)?.values() || []), ...latelyOn(boardId), ...[...holds].filter((h) => h.boardId === boardId).map((h) => h.c), ...[...arrivals].filter((a) => a.boardId === boardId)].filter((c) => !c.ended);

// Trennt eine Person von einem Board, wenn eine ihrer Verbindungen eine Rolle trägt, die nicht mehr gilt
async function kickStale(boardId, uid) {
  let now = null;
  try {
    const target = await db.one('SELECT * FROM users WHERE id = $1', [uid]);
    now = target ? (await access(boardId, target)).role : null;
  } catch (err) {
    // Lieber einmal zu viel trennen: Beim Verbinden wird das Recht neu geprüft
    log.error('Rechte einer offenen Verbindung ließen sich nicht prüfen, sie wird getrennt', { boardId, err });
  }
  if (connected(boardId).some((c) => c.uid === uid && c.role !== now)) kickUser(boardId, uid);
}

// Die Vorrechte dieser Person können ruhen: Getrennt wird sie nur, wo ihre Rolle nicht mehr stimmt. Kopien aus anderen Boards holt sie überall neu.
async function kickOutdated(userId) {
  const uid = String(userId);
  syncedWatch.cutAll();
  const ids = new Set([...rooms.keys(), ...[...lately.keys()].map((key) => key.split('|')[0]), ...[...holds, ...arrivals].map((x) => x.boardId)]);
  for (const id of ids) {
    if (!connected(id).some((c) => c.uid === uid)) continue;
    await kickStale(id, uid);
    for (const c of rooms.get(id)?.values() || []) if (c.uid === uid) send(c.res, { type: 'synced' });
  }
}

// Besitz übertragen: Die neue Person wird Besitzer, die bisherige bleibt mit „Bearbeiten“ Mitglied. Wirkt auch auf Boards im
// Papierkorb (Administration). Ergebnis: null = Board gibt es nicht, { same: true } = schon Besitzer, sonst { from } (bisherige ID oder null).
// mustBe: Nur übertragen, wenn diese Person beim Sperren der Zeile noch Besitzer ist – sonst { stale: true }. Die Rechte wurden vor der
// Transaktion geprüft; zwei gleichzeitige Übertragungen gäben das Board sonst ein zweites Mal weiter, obwohl es schon abgegeben ist.
async function transferOwner(boardId, toId, mustBe = null) {
  const result = await db.again(() => db.tx(async (c) => {
    const row = (await c.query('SELECT owner_id FROM boards WHERE id = $1 FOR UPDATE', [boardId])).rows[0];
    if (!row) return null;
    if (mustBe != null && String(row.owner_id) !== String(mustBe)) return { stale: true };
    if (row.owner_id && String(row.owner_id) === String(toId)) return { same: true };
    await c.query('UPDATE boards SET owner_id = $2 WHERE id = $1', [boardId, toId]);
    await c.query('DELETE FROM board_members WHERE board_id = $1 AND user_id = $2', [boardId, toId]);
    await c.query('DELETE FROM access_requests WHERE board_id = $1 AND user_id = $2', [boardId, toId]);
    if (row.owner_id) {
      await c.query(`INSERT INTO board_members (board_id, user_id, role) VALUES ($1, $2, 'editor')
                     ON CONFLICT (board_id, user_id) DO UPDATE SET role = 'editor'`, [boardId, row.owner_id]);
    }
    return { from: row.owner_id ? String(row.owner_id) : null };
  }));
  if (!result || result.same || result.stale) return result;
  const b = cache.get(boardId);
  if (b) b.ownerId = toId;
  // Offene Verbindungen von bisherigem und neuem Besitzer mit den neuen Rechten aufbauen lassen
  if (result.from) kickUser(boardId, result.from);
  kickUser(boardId, toId);
  return result;
}

/* ================================================================== */
/* Echtzeit                                                            */
/* ================================================================== */

const rooms = new Map(); // boardId -> Map(clientId -> { res, user, role, uid })

function send(res, msg) {
  const text = JSON.stringify(msg);
  if (res.poll) res.push(msg, text.length);
  else safeWrite(res, `data: ${text}\n\n`);
}

// Rückfall für Umgebungen, in denen Server-Sent Events blockiert oder gepuffert werden:
// Nachrichten werden gesammelt und per Long-Polling abgeholt. Verhält sich nach außen wie eine Antwort (res).
const POLL_NEXT_MS = 10000; // länger als jede Pause des Browsers zwischen zwei Abfragen
const POLL_CHARS_PER_MS = 50; // Zuschlag für große Antworten auf langsamen Leitungen
const MAX_QUEUED = 48 * 1024 * 1024; // über der größten einzelnen Anfrage (40 MB)
class PollChannel {
  constructor() {
    this.poll = true;
    this.queue = [];
    this.size = 0;
    this.waiter = null;
    this.ended = false;
    this.greeting = false; // die Begrüßung geht noch hinaus
    this.lastPoll = Date.now();
    this.closeHandlers = [];
    this.goneTimer = null;
    // Nur dieser Browser erfährt sie, mit seiner Begrüßung, und nennt sie beim Abholen: So bekommt eine verspätete Abfrage der vorigen Verbindung nie
    // Nachrichten dieser, die sie verwerfen würde. Fenster von vor 4.55.2 nennen keine.
    this.key = crypto.randomBytes(12).toString('base64url');
  }
  /** Eine Antwort ist unterwegs: Der Browser fragt sofort wieder. Bleibt das aus, ist die Person gegangen. size: Größe der Antwort in Zeichen. */
  expect(size = 0, ms = POLL_NEXT_MS) {
    clearTimeout(this.goneTimer);
    if (this.ended) return;
    this.goneTimer = setTimeout(() => this.end(), Math.min(60000, ms + size / POLL_CHARS_PER_MS));
    this.goneTimer.unref();
  }
  /** Eine Abfrage ist da. */
  polled() {
    clearTimeout(this.goneTimer);
    this.lastPoll = Date.now();
  }
  // size: Zeichen der Nachricht. Wie bei Streams darf ein einzelner großer Brocken immer durch.
  push(msg, size) {
    if (this.ended) return;
    this.queue.push(msg);
    this.size += size;
    // Client holt nicht mehr ab und der Puffer läuft voll → neu laden lassen statt Nachrichten zu verlieren
    if (this.queue.length > 5000 || (this.queue.length > 1 && this.size > MAX_QUEUED)) {
      this.queue = [{ type: 'reload', reason: 'overflow' }];
      this.end();
    }
    this.wake();
  }
  take() {
    const q = this.queue;
    this.queue = [];
    this.size = 0;
    return q;
  }
  wake() {
    if (this.waiter) {
      const w = this.waiter;
      this.waiter = null;
      w();
    }
  }
  end() {
    if (this.ended) return;
    this.ended = true;
    clearTimeout(this.goneTimer);
    this.wake();
    this.closeHandlers.splice(0).forEach((f) => f());
  }
  onClose(fn) {
    this.closeHandlers.push(fn);
  }
}

// Polling-Teilnehmer, die nicht mehr abholen, entfernt schon der Kanal selbst (expect). Hier das Netz darunter, für jeden Fall, den er nicht sieht
setInterval(() => {
  const now = Date.now();
  for (const [key, f] of farewells) if (now - f.at > FAREWELL_MS) farewells.delete(key);
  for (const [key, d] of droppedHands) if (now - d.at > HAND_GRACE_MS) droppedHands.delete(key);
  for (const [bid, room] of rooms) {
    for (const [cid, c] of room) {
      if (c.res.poll && !c.res.greeting && now - c.res.lastPoll > 60000) {
        room.delete(cid);
        noteQuietLeave(bid, cid, c);
        c.res.end();
        announce(bid, { type: 'leave', clientId: cid });
        watchPresenter(bid, cid);
      }
    }
    if (!room.size) rooms.delete(bid);
    const b = cache.get(bid);
    if (b?.session.presentation && now - (b.presenterBeat || 0) > PRESENTER_BEAT_MS) endPresentation(b);
  }
  endLonelyBreakouts(now);
  for (const b of cache.values()) if (b.session.voting?.active) checkVoting(b);
}, 15000).unref();

function broadcast(boardId, msg, exceptClientId) {
  const room = rooms.get(boardId);
  if (!room) return;
  sendAll(room, msg, exceptClientId);
}

// Gleiche Nachricht an viele: nur einmal in Text wandeln. Das ist bei großen Workshops der teuerste Schritt.
function sendAll(room, msg, exceptClientId, only = null) {
  let line = null;
  for (const [cid, c] of room) {
    if (cid === exceptClientId || (only && !only(c))) continue;
    line = line || lineOf(msg);
    deliver(c, msg, line);
  }
}

// Große Nachrichten einmal als Bytes: Alle Verbindungen verweisen auf dieselben, auch solange sie noch nicht abgenommen sind
const SHARED_MIN = 16 * 1024;
function lineOf(msg) {
  const line = `data: ${JSON.stringify(msg)}\n\n`;
  return line.length < SHARED_MIN ? line : Buffer.from(line);
}
function deliver(c, msg, line) {
  if (c.res.poll) c.res.push(msg, line.length);
  else safeWrite(c.res, line);
}

// Mauszeiger und Textcursor kommen von jeder Person mehrmals pro Sekunde und gehen an alle: Das wächst mit dem Quadrat der
// Teilnehmenden. Darum gesammelt im Takt, je Person und Art nur der letzte Stand. Mehr als der Takt fällt niemandem auf.
const SIGNAL_TICK_MS = 80;
const COALESCED = new Set(['cursor', 'caret']);

function signal(boardId, from, kind, data, to = null) {
  const room = rooms.get(boardId);
  // Inkognito: Signale tragen die Kennung der Verbindung, und die ließe sich vorher und nachher einer Person zuordnen
  const b = cache.get(boardId);
  if (!room || isIncognito(b) || sinceEnd(b) < (room.get(from)?.old ? OLD_MS : SIGNAL_QUIET_MS)) return;
  if (!COALESCED.has(kind)) return sendAll(room, { type: 'signal', from, kind, data }, from, to && ((c) => c.user.clientId === to));
  if (!room.signals) room.signals = new Map();
  room.signals.set(`${from}|${kind}`, { from, kind, data });
  if (room.signalTimer) return;
  room.signalTimer = setTimeout(() => {
    room.signalTimer = null;
    const list = [...room.signals.values()];
    room.signals.clear();
    // Die eigenen Signale müssen nicht zurück, das erledigt der Browser; so bleibt es eine Nachricht für alle
    sendAll(room, { type: 'signals', list });
  }, SIGNAL_TICK_MS);
  room.signalTimer.unref();
}

/* ---------------- Hand heben ---------------- */

// Eine gehobene Hand gehört der Person und steht flüchtig an allen ihren Verbindungen (user.hand). Der Wert legt die Reihenfolge fest.
// Reißt eine Verbindung kurz ab, behält sie ihren Platz: Beim Wiederverbinden mit derselben Kennung ist die Hand wieder oben.
// Neu laden und Verlassen ergeben eine neue Kennung, damit entfällt sie.
const HAND_GRACE_MS = 30000;
const droppedHands = new Map(); // boardId|clientId -> { uid, hand, at }
let lastHand = 0;

const handOf = (room, uid) => [...room.values()].find((c) => c.uid === uid && c.user.hand)?.user.hand || null;

function forgetHands(boardId, uid = null) {
  for (const [key, d] of droppedHands) if (key.startsWith(boardId + '|') && (!uid || d.uid === uid)) droppedHands.delete(key);
}

// by: wer die Hand senkt, falls nicht die Person selbst
function setHand(boardId, uid, up, by = null) {
  const room = rooms.get(boardId);
  if (up) assertNamed(cache.get(boardId));
  if (!up) forgetHands(boardId, uid);
  if (!room || up === !!handOf(room, uid)) return;
  const hand = up ? (lastHand = Math.max(Date.now(), lastHand + 1)) : null;
  for (const c of room.values()) if (c.uid === uid) {
    if (hand) c.user.hand = hand;
    else delete c.user.hand;
  }
  sendAll(room, { type: 'hand', userId: uid, hand, ...(by && by !== uid ? { lowered: true } : {}) });
}

function lowerHands(boardId, by) {
  for (const uid of new Set([...(rooms.get(boardId)?.values() || [])].filter((c) => c.user.hand).map((c) => c.uid))) setHand(boardId, uid, false, by);
  forgetHands(boardId);
}

function restoreHand(boardId, room, clientId, client) {
  const key = `${boardId}|${clientId}`;
  const d = droppedHands.get(key);
  droppedHands.delete(key);
  const kept = d && d.uid === client.uid && Date.now() - d.at <= HAND_GRACE_MS ? d.hand : null;
  const hand = handOf(room, client.uid) || kept;
  if (!hand) return;
  client.user.hand = hand;
  const others = [...room.values()].filter((c) => c.uid === client.uid && !c.user.hand);
  for (const c of others) c.user.hand = hand;
  if (others.length) announce(boardId, { type: 'hand', userId: client.uid, hand }, clientId);
}

function join(boardId, clientId, client) {
  if (!rooms.has(boardId)) rooms.set(boardId, new Map());
  const room = rooms.get(boardId);
  const old = room.get(clientId);
  lately.delete(`${boardId}|${clientId}`);
  // Eine fremde Verbindung mit derselben clientId darf nicht verdrängt werden
  if (old && old.uid !== client.uid) return null;
  dropFacilitator(cache.get(boardId), client.uid, client.role);
  // Erst ersetzen, dann beenden: Ein Polling-Kanal meldet sich beim Beenden sofort ab (leave) und nähme sonst
  // die neue Verbindung samt Raum mit
  restoreHand(boardId, room, clientId, client);
  client.at = old?.at || Date.now(); // seit wann diese Verbindung besteht (follow-next.js)
  room.set(clientId, client);
  if (old) endStream(boardId, old, REPLACED_MS); // Dieselbe Seite hat sich neu verbunden: An der alten Leitung hört niemand mehr zu
  arriveAtBreakout(boardId, clientId, client);
  if (isIncognito(cache.get(boardId))) return [];
  return peersIn(room, clientId, client.role);
}

function leave(boardId, clientId, res) {
  const room = rooms.get(boardId);
  const c = room?.get(clientId);
  if (!c || c.res !== res) return false;
  noteQuietLeave(boardId, clientId, c);
  if (c.user.hand) droppedHands.set(`${boardId}|${clientId}`, { uid: c.uid, hand: c.user.hand, at: Date.now() });
  room.delete(clientId);
  if (!room.size) rooms.delete(boardId);
  noteDeparture(boardId, c.uid);
  watchPresenter(boardId, clientId);
  if (!c.res.poll) {
    const key = `${boardId}|${clientId}`;
    lately.set(key, c);
    setTimeout(() => lately.get(key) === c && lately.delete(key), LATELY_MS).unref();
  }
  return true;
}

// Beim Schließen der Seite gehen Abmeldung und letztes Paket getrennte Wege, und die Abmeldung ist oft schneller. Kurz danach nimmt /ops dieses Paket
// darum noch an, aber nur von derselben Verbindung und Sitzung und mit neu geprüftem Recht. Wer getrennt wurde (kickWhere, closeRoom), steht hier nie.
const LATELY_MS = 5000;
const lately = new Map(); // boardId|clientId -> Verbindung
function lateClient(boardId, clientId, uid, sid) {
  const c = lately.get(`${boardId}|${clientId}`);
  return c && !c.ended && c.uid === String(uid) && c.sid === sid ? c : null;
}
const latelyOn = (boardId) => [...lately].filter(([key]) => key.startsWith(boardId + '|')).map(([, c]) => c);
function endLately(boardId, pred) {
  for (const [key, c] of lately) if ((!boardId || key.startsWith(boardId + '|')) && pred(c)) {
    c.ended = true;
    lately.delete(key);
  }
  for (const h of holds) if ((!boardId || h.boardId === boardId) && pred(h.c)) h.c.ended = true;
}

// Verbindungen, für die gerade eine Anfrage arbeitet. Geht die Person währenddessen, steht ihre Verbindung in keinem Raum mehr und nach LATELY_MS auch nicht
// in lately. Ein Entzug muss sie trotzdem finden: Wer eine Verbindung über ein await hinweg hält, meldet das hier an und prüft danach ended.
const holds = new Set(); // { boardId, c }
function hold(boardId, c) {
  const h = { boardId, c };
  holds.add(h);
  return () => holds.delete(h);
}
// Höchstes Recht, mit dem diese Person hier verbunden ist oder es eben noch war (null: gar nicht)
function highestRole(boardId, uid) {
  const roles = [...(rooms.get(boardId)?.values() || []), ...latelyOn(boardId)].filter((c) => c.uid === String(uid)).map((c) => c.role);
  return roles.reduce((a, r) => (!a || ROLE_RANK[r] > ROLE_RANK[a] ? r : a), null);
}
const wasHere = (boardId, uid) => latelyOn(boardId).some((c) => c.uid === String(uid));

// Wer hat ein Board wann mit der letzten Verbindung verlassen? Nur für „Folgen“ über den Boardwechsel (follow-next.js), flüchtig und nie im
// Inkognito-Modus.
const DEPARTED_MS = 60000;
const departures = new Map(); // boardId|uid -> Zeitpunkt, älteste zuerst
function noteDeparture(boardId, uid) {
  if (isIncognito(cache.get(boardId)) || isConnected(boardId, uid)) return;
  const key = `${boardId}|${uid}`, now = Date.now();
  departures.delete(key);
  departures.set(key, now);
  for (const [k, t] of departures) {
    if (now - t <= DEPARTED_MS && departures.size <= 5000) break;
    departures.delete(k);
  }
}
const leftAt = (boardId, uid) => departures.get(`${boardId}|${uid}`) || null;

// Wer im Inkognito-Modus kurz vor dessen Ende die Verbindung verlor, darf Angefangenes noch namenlos nachreichen (startLate)
function noteQuietLeave(boardId, clientId, { uid, raw }) {
  const left = cache.get(boardId)?.leftQuiet;
  if (!left) return;
  left.delete(clientId); // nach hinten: Das älteste steht vorn
  left.set(clientId, { at: Date.now(), uid, raw });
  if (left.size > 1000) left.delete(left.keys().next().value);
}

// Kennung einer Verbindung, wie sie Server und andere Browser kennen. Der Browser wählt seinen Teil selbst, gebildet wird sie zusammen mit der
// Person: So kann niemand die einer anderen besetzen, übernehmen oder abfragen, ob es sie noch gibt. connRound: siehe renewConnections.
// null: Es ist noch kein Board geladen.
const connId = (boardId, uid, raw) => (validId(raw) && idSecret
  ? 'c' + crypto.createHmac('sha256', idSecret).update(`connection:${boardId}:${uid}:${raw}:${cache.get(boardId)?.session.connRound || 0}`).digest('base64url').slice(0, 27) : null);

function client(boardId, clientId) {
  return rooms.get(boardId)?.get(clientId) || null;
}

const connectionsOf = (boardId, userId) => [...(rooms.get(boardId)?.values() || [])].filter((c) => c.uid === String(userId)).length;
// Beendete Streams belegen Speicher, bis die Gegenseite den Rest abgenommen hat. Sie zählen so lange für die Höchstzahl je Person mit (openStreams).
const REPLACED_MS = 5000;
const ending = new Map(); // boardId|uid -> Zahl
function endStream(boardId, c, ms) {
  const key = `${boardId}|${c.uid}`;
  ending.set(key, (ending.get(key) || 0) + 1);
  endLive(c.res, ms, () => {
    if (ending.get(key) > 1) ending.set(key, ending.get(key) - 1);
    else ending.delete(key);
  });
}
const openStreams = (boardId, userId) => connectionsOf(boardId, userId) + (ending.get(`${boardId}|${userId}`) || 0);
const isConnected = (boardId, userId) => connectionsOf(boardId, userId) > 0;

// Verbindungen schließen, z. B. nach geänderten Rechten (Client lädt neu)
function kickUser(boardId, userId, reason = 'access') {
  kickWhere(boardId, (c) => String(c.uid) === String(userId), reason, userId);
}

// Nach Abmeldung oder Kennwortänderung: Verbindungen bestimmter Sessions schließen
function kickSessions(pred, reason = 'disabled') {
  kickWhere(null, (c) => pred(c), reason);
}

// Long-Polling: Wer gerade zwischen zwei Abfragen ist, holt die letzten Nachrichten („reload“, „deleted“) noch ab, auch wenn
// die Verbindung schon beendet ist. Sonst bekäme er nur 410, verbände sich neu und erführe den Grund nie.
const FAREWELL_MS = 60000;
const farewells = new Map(); // boardId|clientId -> { ch, uid, at }

function closeClient(boardId, clientId, c) {
  if (c.res.poll && c.res.queue.length) farewells.set(`${boardId}|${clientId}`, { ch: c.res, uid: c.uid, at: Date.now() });
  endStream(boardId, c);
}

// channel: Kennung des Kanals, den der Browser meint, siehe PollChannel; null bei älteren Fenstern
function takeFarewell(boardId, clientId, uid, channel = null) {
  const key = `${boardId}|${clientId}`;
  const f = farewells.get(key);
  if (!f || f.uid !== String(uid) || (channel && f.ch.key !== channel)) return null;
  farewells.delete(key);
  return f.ch.take();
}

// Hinweis an alle offenen Boards, etwa wenn sich eine Regel der Installation ändert
function tellAll(msg) {
  for (const room of rooms.values()) for (const c of room?.values() || []) send(c.res, msg);
}

// Synchronisierte Kopien: Die Meldung sagt nur, dass die Person ihre Kopien neu holen soll
syncedWatch.onTell((boardId, uid) => {
  for (const c of rooms.get(boardId)?.values() || []) if (c.uid === uid) send(c.res, { type: 'synced' });
});

// Verbindungen im Aufbau: Zwischen der letzten Prüfung der Rechte und dem Eintritt in den Raum fände ein Entzug sie sonst nicht. Wer trennt,
// kennzeichnet auch sie (ended). Aufrufen vor der Prüfung; danach bis zum Eintritt darf kein await mehr liegen (siehe routes/boards.js).
const arrivals = new Set();
function arriving(boardId, client) {
  const a = { boardId, ...client, ended: false };
  arrivals.add(a);
  return a;
}
const arrived = (a) => arrivals.delete(a);

// Sitzungen mit einer offenen Verbindung zu einem Board
const openSessions = () => [...new Set([...rooms.values()].flatMap((room) => [...room.values()].map((c) => c.sid).filter(Boolean)))];

// uid: nur um diese Person geht es
function kickWhere(boardId, pred, reason, uid = null) {
  if (['access', 'disabled'].includes(reason) && (boardId || uid !== null)) facilitatorsChanged(boardId || null, uid);
  // Auch ohne offenen Raum: Synchronisierte Kopien des Boards können anderswo zu sehen sein
  if (boardId) syncedWatch.touched(boardId, true);
  else syncedWatch.cutAll();
  for (const a of arrivals) if ((!boardId || a.boardId === boardId) && pred(a)) a.ended = true;
  endLately(boardId, pred);
  const list = boardId ? [[boardId, rooms.get(boardId)]] : [...rooms];
  for (const [bid, room] of list) {
    if (!room) continue;
    for (const [cid, c] of room) {
      if (!pred(c)) continue;
      c.ended = true; // Eine Anfrage dieser Verbindung, die gerade noch prüft, ändert nichts mehr
      send(c.res, { type: 'reload', reason });
      closeClient(bid, cid, c);
      room.delete(cid);
      noteQuietLeave(bid, cid, c);
      announce(bid, { type: 'leave', clientId: cid });
      noteDeparture(bid, c.uid);
      watchPresenter(bid, cid);
    }
    if (!room.size) rooms.delete(bid);
  }
}

function closeRoom(boardId) {
  syncedWatch.touched(boardId, true);
  for (const a of arrivals) if (a.boardId === boardId) a.ended = true;
  endLately(boardId, () => true);
  const room = rooms.get(boardId);
  if (!room) return;
  // Gesammelte Zeiger nicht mehr senden: Die Antworten sind beendet, ein Schreiben darauf ließe den Prozess abstürzen
  clearTimeout(room.signalTimer);
  room.signals?.clear();
  for (const [cid, c] of room) {
    c.ended = true; // wie in kickWhere: Eine Anfrage, die gerade noch prüft, ändert nichts mehr
    closeClient(boardId, cid, c);
  }
  rooms.delete(boardId);
}

/* ---------------- Privater Modus & Schätzrunden: Ansicht pro Empfänger ---------------- */

// Fremde private Elemente nur als verdeckte Platzhalter (Lage, Größe, Farbe) ausliefern
function redactEl(el, uid) {
  if (!el || !el.priv || String(el.priv) === String(uid)) return el;
  // Anonym gesammelt: auch die Benutzer-ID der erstellenden Person bleibt verborgen
  const o = { id: el.id, type: el.type, x: el.x, y: el.y, w: el.w, h: el.h, z: el.z, hidden: true, priv: el.anon ? 'anon' : el.priv, privName: el.privName };
  for (const k of ['fill', 'color', 'shape', 'groupId']) if (el[k] !== undefined) o[k] = el[k];
  return o;
}

// Vor dem Aufdecken sieht jede Person nur, wer schon geschätzt hat – nicht den Wert
function redactEstimation(est, uid) {
  if (!est || est.revealed) return est;
  const votes = {};
  for (const [k, v] of Object.entries(est.votes || {})) votes[k] = k === String(uid) ? v : { name: v.name, voted: true };
  return { ...est, votes };
}

function redactOp(b, op, uid, hidden, role) {
  // Verborgene Bereiche: Inhalte erreichen Teilnehmende nicht (ein Löschen entfernt evtl. schon vorhandene Kopien)
  if (hidden && hidden.size) {
    if (op.op === 'upsert' && op.el && hidden.has(op.el.id)) return { op: 'delete', id: op.el.id };
    if (op.op === 'patch' && hidden.has(op.id)) return { op: 'delete', id: op.id };
    if ((op.op === 'tpatch' || op.op === 'tstruct') && hidden.has(op.id)) return null;
  }
  // Eingabeschritte enthalten den Text: Sie gehen nur an den, der ihn auch sehen darf
  if (op.op === 'upsert' && op.el && op.el.priv) return { op: 'upsert', el: redactEl(op.el, uid), ...(String(op.el.priv) === String(uid) ? { ...(op.edits ? { edits: op.edits } : {}), ...(op.structs ? { structs: op.structs } : {}) } : {}) };
  if (op.op === 'startView') return { op: 'startView', startView: startViewFor(b, op.startView, uid, role) };
  if (op.op === 'estimation') return { op: 'estimation', estimation: redactEstimation(op.estimation, uid) };
  if (op.op === 'poll') return { op: 'poll', poll: retro.redactPoll(op.poll, uid) };
  if (op.op === 'voting') return { op: 'voting', voting: votingFor(b, op, uid, role) };
  if (op.op === 'scales') return { op: 'scales', scales: scalesView(b, uid, role) };
  if (op.op === 'breakout') return { op: 'breakout', breakout: op.breakout && breakout.redact(op.breakout, uid, guidesBreakout(b, op.breakout.byId, uid, role)) };
  return op;
}

// Einmal je Verteilung vorbereitet: op ist je Verteilung ein neues Objekt
const viewers = new WeakMap();
function votingFor(b, op, uid, role) {
  if (!op.voting) return null;
  if (!viewers.has(op)) viewers.set(op, voting.viewer(op.voting, presentIn(b.id)));
  return viewers.get(op)(String(uid), isFacilitator(b, uid, role) ? null : concealedOf(b));
}
const scalesView = (b, uid, role) => scales.view(b.session.scales, String(uid), (id) => canSeeElement(b, b.elements.get(id), uid, role));
const votingView = (b, uid, role) => votingFor(b, { voting: b.session.voting }, uid, role);

// Verborgene Elemente des Boards (leer, solange es keinen verborgenen Bereich gibt)
function concealedOf(b) {
  if (b.concealCache && b.concealCache.v === b.seq && b.concealCache.n === b.elements.size) return b.concealCache.set;
  const set = ConcealOps.concealedIds(b.elements);
  b.concealCache = { v: b.seq, n: b.elements.size, set };
  return set;
}

// Sieht diese Verbindung verborgene Inhalte?
const seesConcealed = (b, c) => isFacilitator(b, c.uid, c.role);

// Darf diese Person dieses Element sehen? Einzige Stelle für diese Entscheidung: Wer Elemente außerhalb des
// Echtzeit-Kanals verwendet (Prüfungen, Tickets, Exporte auf dem Server), fragt hier. Elemente im Speicher sind ungeschwärzt.
function canSeeElement(b, el, uid, role) {
  if (!el) return false;
  if (el.priv && String(el.priv) !== String(uid)) return false;
  return isFacilitator(b, String(uid), role) || !concealedOf(b).has(el.id);
}

// Für Menschen ohne Zugriff auf das Board (Einbettung, Vorlagenlink). Bewusst ohne Kennung und Rolle: Es gibt niemanden, den jemand
// zur Moderation machen könnte.
const isPublic = (b, el) => !!el && !el.priv && !(el.type === 'frame' && el.concealed) && !concealedOf(b).has(el.id);

// Wie canSeeElement, zusätzlich für Prüfungen: Ein verborgener Rahmen ist sichtbar, sein Inhalt nicht. Prüfen ließe er sich also nicht.
function canReview(b, el, uid, role) {
  return canSeeElement(b, el, uid, role) && !(el.type === 'frame' && el.concealed && !isFacilitator(b, String(uid), role));
}

/* Kleine Änderung an einem großen Element (Bild, Linkkarte, Skizze, langer Text, Tabelle): Nur die geänderten Felder gehen hinaus, sonst würde
   aus ein paar Bytes für jede Person das ganze Bild. Angaben dazu an einem upsert, sie bleiben auf dem Server:
     base    Stand vor dem Paket. Nur setzen, wenn ihn alle hatten, die das Element jetzt sehen
     fields  statt base: Nur diese Felder können sich geändert haben
   Texte und Zellen in Bearbeitung brauchen immer das ganze Element (public/js/text-sync.js). Seiten, die von vor einem Update noch offen
   sind, kennen diese Form nicht und melden sie beim Verbinden auch nicht an (client.fields): Sie erhalten weiter alles. Einzelne Beiträge
   eines Kommentars (msgs) versteht erst, wer sich mit client.msgs meldet. */
const PARTIAL_MIN = 1000; // Zeichen, die sich mindestens sparen lassen müssen
const WHOLE_FIELDS = new Set(['type', 'text', 'title', 'label', 'runs', 'cells', 'rows', 'cols']);
const sizeOf = (v) => (typeof v === 'string' ? v.length : v && typeof v === 'object' ? JSON.stringify(v).length : 0);
const sameValue = (x, y) => x === y || (!!x && !!y && typeof x === 'object' && typeof y === 'object' && JSON.stringify(x) === JSON.stringify(y));

function whole(op) {
  if (!op.base && !op.fields) return op;
  const { base, fields, ...rest } = op;
  return rest;
}

function partial(op) {
  if (op.op !== 'upsert' || !(op.base || op.fields) || op.edits || op.el.priv) return whole(op);
  const { el, base, fields } = op;
  const set = {}, unset = [], msgs = base && changedMessages(base, el);
  let saved = 0;
  for (const k of new Set([...Object.keys(base || el), ...Object.keys(el), ...(fields || [])])) {
    if (fields ? !fields.includes(k) : sameValue(base[k], el[k])) saved += sizeOf(el[k]);
    else if (WHOLE_FIELDS.has(k)) return whole(op);
    else if (k === 'thread' && msgs) saved += sizeOf(el.thread) - sizeOf(msgs);
    else if (el[k] === undefined) unset.push(k);
    else set[k] = el[k];
  }
  return saved < PARTIAL_MIN ? whole(op) : { op: 'patch', id: el.id, set, unset, ...(msgs?.length ? { msgs, n: el.thread.length } : {}) };
}

// Neue und ersetzte Beiträge eines Kommentars, sofern sonst nichts am Verlauf anders ist (nichts entfernt, nichts umsortiert). n: Beiträge danach, daran
// merkt der Browser, dass ihm etwas fehlt.
function changedMessages(base, el) {
  if (el.type !== 'comment' || !Array.isArray(base.thread) || !Array.isArray(el.thread) || el.thread.length < base.thread.length) return null;
  return base.thread.every((m, i) => m.id && m.id === el.thread[i].id) ? el.thread.filter((m, i) => m !== base.thread[i] && !sameValue(m, base.thread[i])) : null;
}

// Eingabeschritte für andere: ohne Kennung. Sie dient nur der eigenen Bestätigung, und an ihr (ältere Browserfenster bilden sie aus Zeit und
// Zähler) ließe sich erkennen, welche Eingaben von derselben Person stammen.
const forOthers = (op) => (op.edits ? { ...op, edits: op.edits.map(({ opId, ...e }) => e) } : op);

// seq legt die Reihenfolge fest: Browser ordnen damit Bestätigung und Live-Stream, die sich überholen können
// by: Person, von der Eingabeschritte darin stammen · only: nur an diese Verbindungen
function broadcastOps(b, ops, exceptClientId, seq = ++b.opSeq, by = null, only = null) {
  const room = rooms.get(b.id);
  if (!room || !ops.length) return;
  if (ops.some((o) => o.edits)) {
    if (by !== null) spread(b, room, ops, exceptClientId, seq, (c) => c.uid === by && (!only || only(c)));
    return spread(b, room, ops.map(forOthers), exceptClientId, seq, by === null ? only : (c) => c.uid !== by && (!only || only(c)));
  }
  spread(b, room, ops, exceptClientId, seq, only);
}

// Fenster von vor dem Update erkennen die eigene Präsentation an der Kennung, die sie selbst gewählt haben
const presentationFor = (p, c) => (p && c.old && c.raw && p.clientId === c.user.clientId ? { ...p, clientId: c.raw } : p);

// Operationen, deren Ansicht redactOp allein aus Verborgenem und privaten Elementen ableitet
const SAME_FOR_ALL = new Set(['upsert', 'patch', 'delete', 'tpatch', 'tstruct']);

/* Seiten von vor einem Update kennen umgeordnete Tabellenzeilen (orderRows) nicht und hielten sie für nichts oder für etwas anderes. Sie melden sich ohne
   client.order und erfahren eine Umordnung darum als „als Ganzes ersetzt“ (whole), das kennen sie. Der Server nimmt dann auch von ihnen nichts mehr an, was
   sie davor begonnen haben (structLogFor): Beide Seiten halten sich an dieselbe Regel, und nichts gerät in die falsche Zeile. */
const isOrder = (s) => s?.action === 'orderRows';
const hasOrder = (op) => isOrder(op) || !!op.structs?.some(isOrder);
function withoutOrder(b, ops) {
  const ids = new Set(ops.filter(isOrder).map((o) => o.id)), told = new Set();
  return ops.flatMap((o) => {
    if (o.op !== 'tstruct' || !ids.has(o.id)) return hasOrder(o) ? [{ ...o, structs: [{ whole: true }] }] : [o];
    const el = !told.has(o.id) && b.elements.get(o.id);
    told.add(o.id);
    return el ? [{ op: 'upsert', el, structs: [{ whole: true }] }] : [];
  });
}
// Verzeichnis der Umbauten, wie es eine solche Verbindung sieht. Was im selben Paket geschah, zählt mit: Sonst hielte sie sich nach dessen erstem Umbau
// schon für auf dem neuesten Stand.
function structLogFor(log, order) {
  const seqs = new Set(order ? [] : (log || []).filter((e) => e.s?.order?.length).map((e) => e.seq));
  return seqs.size ? Object.assign(log.map((e) => (seqs.has(e.seq) ? { seq: e.seq, by: e.by, whole: true } : e)), { from: log.from }) : log;
}

// only: nur an diese Verbindungen
function spread(b, room, ops, exceptClientId, seq, only = null) {
  if (ops.some(hasOrder)) {
    const fits = only || (() => true);
    if ([...room.values()].some((c) => !c.order)) spread(b, room, withoutOrder(b, ops), exceptClientId, seq, (c) => !c.order && fits(c));
    only = (c) => c.order && fits(c);
  }
  const short = ops.map(partial);
  ops = ops.map(whole);
  const shorter = short.some((o) => o.op === 'patch');
  const mid = short.map((o, i) => (o.msgs ? ops[i] : o));
  const hidden = concealedOf(b);
  const personal = hidden.size || (ops.some((o) => o.op === 'presentation') && [...room.values()].some((c) => c.old)) || ops.some((o) => (o.op === 'upsert' && o.el && o.el.priv) || o.op === 'estimation' || o.op === 'poll' || o.op === 'breakout' || o.op === 'voting' || o.op === 'scales');
  // Bewusst ohne Absender: Änderungen an anonymen Beiträgen dürfen nicht zuzuordnen sein
  if (!personal) {
    if (!shorter) return sendAll(room, { type: 'ops', ops, seq }, exceptClientId, only);
    for (const [list, fits] of [[short, (c) => c.msgs], [mid, (c) => c.fields && !c.msgs], [ops, (c) => !c.fields]]) sendAll(room, { type: 'ops', ops: list, seq }, exceptClientId, (c) => fits(c) && (!only || only(c)));
    return undefined;
  }
  // Die Ansicht hängt bei diesen Operationen nur an dreierlei: Welche Form der Browser versteht, ob die Person Verborgenes sieht und ob ihr ein
  // privates Element darin gehört (redactEl). Wer in allem übereinstimmt, bekommt dieselbe Nachricht. Alles andere entsteht weiter je Person.
  const alike = ops.every((o) => SAME_FOR_ALL.has(o.op)), owners = new Set(ops.filter((o) => o.el?.priv).map((o) => String(o.el.priv)));
  const made = new Map();
  for (const [cid, c] of room) {
    if (cid === exceptClientId || (only && !only(c))) continue;
    const h = hidden.size && !seesConcealed(b, c) ? hidden : null;
    if (alike) {
      const key = `${c.msgs ? 2 : c.fields ? 1 : 0}|${h ? 1 : 0}|${owners.has(String(c.uid)) ? c.uid : ''}`;
      if (!made.has(key)) {
        const list = (c.msgs ? short : c.fields ? mid : ops).map((o) => redactOp(b, o, c.uid, h, c.role)).filter(Boolean), msg = { type: 'ops', ops: list, seq };
        made.set(key, list.length ? { msg, line: lineOf(msg) } : null);
      }
      const m = made.get(key);
      if (m) deliver(c, m.msg, m.line);
      continue;
    }
    const list = (c.msgs ? short : c.fields ? mid : ops).map((o) => redactOp(b, o, c.uid, h, c.role)).filter(Boolean).map((o) => (o.op === 'presentation' ? { ...o, presentation: presentationFor(o.presentation, c) } : o));
    if (list.length) send(c.res, { type: 'ops', ops: list, seq });
  }
}

// Ein verborgener Bereich wurde geändert oder ein Element hat seine Grenze überquert: Teilnehmenden die Differenz schicken.
// Auch für Verbinder, an denen selbst nichts geändert wurde.
function syncConcealment(b, before) {
  const after = concealedOf(b);
  const added = [...after].filter((id) => !before.has(id));
  const freed = [...before].filter((id) => !after.has(id) && b.elements.has(id));
  if (!added.length && !freed.length) return;
  activity.conceal(b.id, added);
  forgetFiles(b, added.map((id) => b.elements.get(id)).filter(Boolean));
  recallFiles(b, freed);
  noteAnonFiles(b, freed.map((id) => b.elements.get(id)));
  for (const id of freed) textLog(b).reset(id, b.opSeq);
  const room = rooms.get(b.id);
  if (!room) return;
  const owners = new Set(freed.map((id) => b.elements.get(id).priv).filter(Boolean).map(String)), seq = ++b.opSeq, made = new Map();
  for (const c of room.values()) {
    if (seesConcealed(b, c)) continue;
    // Wie in spread: je Person nur, wo ihr etwas Privates darin gehört oder eine Skala läuft
    const key = b.session.scales || owners.has(String(c.uid)) ? c : null;
    if (made.has(key)) {
      deliver(c, ...made.get(key));
      continue;
    }
    const ops = [...added.map((id) => ({ op: 'delete', id })), ...freed.map((id) => ({ op: 'upsert', el: redactEl(b.elements.get(id), c.uid) })), ...(b.session.scales ? [redactOp(b, { op: 'scales' }, c.uid, null, c.role)] : [])];
    const msg = { type: 'ops', ops, seq };
    made.set(key, [msg, lineOf(msg)]);
    deliver(c, ...made.get(key));
  }
}

const onlineCount = (boardId) => rooms.get(boardId)?.size || 0;
const totalOnline = () => [...rooms.values()].reduce((s, r) => s + r.size, 0);

// Änderungen, die nicht von einer verbundenen Person stammen (Abgleich mit Jira oder Azure DevOps). Karten auf gesperrten Ebenen bleiben,
// wie sie sind; ihr Abgleich holt das nach dem Entsperren nach. onLocked: trotzdem, etwa die Kennung eines eben angelegten Tickets.
function setElements(b, list, { onLocked = false } = {}) {
  if (b.archived || b.removed || b.restoring) return;
  list = list.filter((el) => onLocked || !(boardConfig.layerLocked(b.session, b.elements.get(el.id)) || boardConfig.layerLocked(b.session, el) || reviewContent.held(b, b.elements.get(el.id)) || reviewContent.held(b, el)));
  if (!list.length) return;
  // Der Abgleich kann dauern: Inzwischen gelöschte Felder kommen nicht zurück
  list.forEach((el) => boardConfig.fit(b.session, el, b.elements.get(el.id), true));
  list = list.map(tidy);
  const typed = textLog(b), seq = ++b.opSeq;
  for (const el of list) {
    // Tippt dort gerade jemand, rechnet der Server dessen Schritte gegen diese Änderung um
    const was = b.elements.get(el.id);
    if (was) for (const k of TEXT_FIELDS) if ((was[k] ?? '') !== (el[k] ?? '')) typed.add(docKey(el.id, k), TextOps.diff(was[k] ?? '', el[k] ?? ''), seq);
    b.elements.set(el.id, el);
    b.dirty.add(el.id);
    b.deleted.delete(el.id);
  }
  schedule(b);
  broadcastOps(b, list.map((el) => ({ op: 'upsert', el })), null, seq);
}

// Feldänderungen auf den aktuellen Stand anwenden. Muss direkt vor applyOps laufen, ohne await dazwischen:
// Sonst gingen Änderungen verloren, die andere in der Zwischenzeit gemacht haben.
const MAX_PATCH_FIELDS = 500;
const PATCH_RESERVED = new Set(['id', '__proto__', 'constructor', 'prototype']);

// Gemeinsames Tippen: Texte, deren Änderungen als einzelne Schritte kommen (siehe public/js/text-ops.js)
const TEXT_FIELDS = ['text', 'title', 'description', 'label'];
// Welche Elemente welchen Text bearbeiten. Andere Felder laufen nicht über diesen Weg: Vor allem Bilder dürfen nicht
// als „Text“ um die Bildprüfung herum geändert werden.
const TEXT_TYPES = { text: ['sticky', 'shape', 'text', 'code'], title: ['frame', 'card'], description: ['card'], label: ['connector'] };
const textLog = (b) => (b.textLog = b.textLog || new TextLog(b.opSeq));
const MAX_TEXT_OP_ID = 64;
const TEXT_EFFORT = 250000; // Rechnungen je Paket, eigene Schritte mal fremde seit dem Stand des Absenders. Tippen braucht einige hundert.
const MAX_STRUCTS = 50; // Strukturänderungen je Tabelle, die eine alte Zelländerung noch einholen kann
const MAX_STRUCT_TABLES = 200;
const STRUCT_ACTIONS = new Set(['insertRows', 'insertCols', 'deleteRows', 'deleteCols', 'orderRows']);
const MAX_SHAPES = 1000; // Umbauten einer Tabelle in einem Paket, die andere einzeln erfahren; darüber gilt sie als Ganzes ersetzt
const MAX_STRUCT_HELLO = 2000; // Umbauten in einer Begrüßung

// Umbau einer Tabelle vermerken, siehe unknownTo in table-ops.js
function keepStruct(b, id, entry) {
  if (!b.structLog) b.structLog = new Map();
  const old = b.structLog.get(id), all = [...(old || []), entry], list = all.slice(-MAX_STRUCTS);
  // Was herausfällt oder nie hier war, lässt sich später nicht mehr umrechnen
  list.from = all.length > list.length ? all.at(-list.length - 1).seq : old ? old.from : b.structFrom || 0;
  b.structLog.delete(id); // nach hinten: zuletzt benutzt
  b.structLog.set(id, list);
  if (b.structLog.size > MAX_STRUCT_TABLES) {
    const [first, lost] = b.structLog.entries().next().value;
    b.structFrom = Math.max(b.structFrom || 0, lost.at(-1).seq);
    b.structLog.delete(first);
  }
}

// Eine Umordnung nennt bis zu 200 Zeilen und zählt entsprechend mehr als andere Umbauten
const bulkOf = (list) => list.reduce((n, s) => n + 1 + (s.order?.length || 0) / 10, 0);

// Umbauten einer Tabelle, wie sie eine Verbindung braucht: fremde einzeln der Reihe nach, von eigenen nur, was aus ihnen wurde
function structsFor(all, clientId, order) {
  const log = structLogFor(all, order);
  // Hat sie die Tabelle danach selbst als Ganzes geschickt, zählt für sie alles von diesem Stand aus
  const list = (log || []).slice((log || []).findLastIndex((x) => x.full && x.by === clientId) + 1);
  return list.filter((x) => !x.whole || (x.by === clientId) === !!x.lost)
    .flatMap((x) => (x.whole ? [{ seq: x.seq, whole: true }] : x.by === clientId ? [{ seq: x.seq, own: x.opId, done: !!x.s }] : x.s ? TableOps.structs(x.s).map((s) => ({ seq: x.seq, ...s })) : []));
}

// Tabellen kommen oft als ganzer Stand, und der überholt im Live-Stream die Antwort auf ein eigenes Paket. Damit der Browser es nicht ein zweites Mal
// anwendet, erfährt er im selben Stream, ab wo es enthalten ist. Nur der Absender: Aus den Kennungen ließen sich sonst anonyme Beiträge zuordnen.
const MAX_TOOK = 5, MAX_TOOK_CLIENTS = 500, MAX_TOOK_TABLES = 200;
// all: nichts daraus wurde abgelehnt. Sonst bleibt es bis zur Antwort offen, nur die genannten Tabellen (tables) stehen schon fest: Für sie ist alles aus dem
// Paket entschieden, abgelehnt sind nur die Umbauten in undone. Dann heißt die Kennung part, damit Seiten von vor einem Update nicht das ganze Paket für
// übernommen halten.
// clean: Nichts daraus braucht einen Hinweis. Nur dann bekommt das Paket einen Stand, mit dem es nach einem Neustart ausgelassen wird: Was abgelehnt wurde, wüsste
// der Server dann nicht mehr. Alles andere führt er noch einmal aus und sagt es dabei.
function noteTook(b, sender, seq, all, tables, undone, clean) {
  const some = !all && tables.length && tables.length <= MAX_TOOK_TABLES ? { part: sender.packet, tables } : null;
  // Gespeichert ist das Paket erst, wenn das Board bis hierher gespeichert ist: Die Änderungen daraus zählt schedule gleich danach
  const stand = all && clean ? { epoch: b.epoch, seq: b.seq + 1 } : null;
  const id = sender.user.clientId, list = [...(b.took?.get(id) || []), ...(all || some ? [{ key: sender.packet, entry: some || sender.packet, ...(stand ? { stand } : {}) }] : [])].slice(-MAX_TOOK);
  if (!b.took) b.took = new Map();
  b.took.delete(id);
  b.took.set(id, list);
  if (b.took.size > MAX_TOOK_CLIENTS) b.took.delete(b.took.keys().next().value);
  const c = rooms.get(b.id)?.get(id);
  if (c) send(c.res, { type: 'took', seq, ...(all ? { packet: sender.packet, ...(stand ? { stand } : {}) } : some ? { ...some, undone } : {}) });
}
const tookOf = (b, clientId) => (b.took?.get(clientId) || []).map((x) => x.entry);
const standsOf = (b, clientId) => Object.fromEntries((b.took?.get(clientId) || []).filter((x) => x.stand).map((x) => [x.key, x.stand]));

/** Ist ein Paket, das der Live-Stream mit diesem Stand als ausgeführt gemeldet hat, noch in diesem Board enthalten? Nach einem Neustart nur, wenn die Datenbank
 *  es bis dahin gespeichert hatte. epoch ist bei jedem Laden eine andere: Neue Änderungen erreichen nie den Stand einer alten. */
function holdsStand(b, stand) {
  if (!stand || typeof stand.epoch !== 'string' || !Number.isSafeInteger(stand.seq) || stand.seq < 1) return false;
  return stand.epoch === b.epoch ? stand.seq <= b.seq : (b.saves || []).some(([epoch, seq]) => epoch === stand.epoch && seq >= stand.seq);
}

/** Nach einer Unterbrechung: Umbauten der Tabellen, die diese Person sieht, damit Offenes an die richtige Stelle zieht: { structs: [{ id, from, list }], structFrom }.
 *  from bzw. für alle übrigen structFrom: Was bis dahin geschah, weiß der Server nicht mehr. */
function structsSince(b, uid, role, clientId, order) {
  const out = [];
  let n = 0, from = b.structFrom || 0;
  for (const [id, log] of [...(b.structLog || [])].reverse()) {
    const el = b.elements.get(id);
    if (!el || (el.priv && String(el.priv) !== String(uid)) || !canSeeElement(b, el, uid, role)) continue;
    const list = structsFor(log, clientId, order);
    if ((n += bulkOf(list)) > MAX_STRUCT_HELLO) from = Math.max(from, log.at(-1).seq); // passt nicht mehr hinein
    // Nach einem eigenen ganzen Stand zählt nur, was auf ihn folgte: Steht er hier, fehlt nichts
    else out.push({ id, from: log.some((x) => x.full && x.by === clientId) ? 0 : log.from, list });
  }
  return { structs: out, structFrom: from };
}

function setRuns(el, runs) {
  if (runs.length) el.runs = runs;
  else delete el.runs;
}

// Neuer Text ohne Angabe zur Formatierung (Schnittstelle, ältere Browserfassung): Die bisherige wandert mit dem Text
// Liefert, ob es etwas mitzunehmen gab: Dann braucht auch der Absender das Ergebnis, er kennt vielleicht einen älteren Stand.
function carryRuns(prev, el) {
  if (!prev.runs) return false;
  const old = String(prev.text ?? '');
  setRuns(el, TextRuns.map(TextRuns.clean(prev.runs, old.length), TextOps.diff(old, el.text), old));
  return true;
}

const cellOf = (c) => (Array.isArray(c) && c.length === 2 && c.every((n) => Number.isInteger(n) && n >= 0) ? c : null);

// Kennungen, die diese Person nicht kennen darf. Ihre Änderungen daran behandelt der Server wie solche an Elementen, die es nicht gibt: Sonst
// ließe sich abfragen, ob es ein Element gibt und dass es verborgen ist.
const NONE = new Set();
const unknownTo = (b, uid, role) => (isFacilitator(b, String(uid), role) ? NONE : concealedOf(b));

/**
 * Aus einem Element mit Text wurde eine Karte oder umgekehrt (ändert el). turned: Inhalt, aus dem es im Browser entstand. Kannte er den neuesten
 * nicht, steht danach auch das Fehlende darin. Das gilt ebenso, wenn die Person es vor dem Senden zurückgenommen hat: Dann ist die Art wieder die
 * alte, der gesendete Text aber womöglich veraltet. given: Der Absender hat die Formatierung mitgeschickt. true: Der Browser braucht den geänderten Stand.
 */
const TURNS = (e) => (e.type === 'card' ? [e.title ?? '', e.description ?? ''] : RUN_TYPES.has(e.type) ? [e.text ?? ''] : [null]).every((v) => typeof v === 'string');
function catchUp(prev, el, turned, given = !!el?.runs) {
  // Notiz, Form oder Text wurde zum Frame: Der Text steht in seinem Namen. War er leer, bekam der Frame einen freien Namen.
  if (typeof turned === 'string' && el?.type === 'frame' && prev && RUN_TYPES.has(prev.type) && typeof prev.text === 'string' && typeof (el.title ?? '') === 'string') {
    const title = TextOps.typedTitle(turned, prev.text, el.title);
    if (title === (el.title || '')) return false;
    el.title = title;
    return true;
  }
  if (typeof turned !== 'string' || !prev || !el || !TURNS(prev) || !TURNS(el)) return false;
  const inCard = (text) => TextOps.wholeText({ type: 'card', ...TextOps.cardParts(text) });
  const saved = TextOps.wholeText(prev), now = TextOps.wholeText(el);
  if (saved === turned || saved === now || (prev.type === 'card' && saved === inCard(turned))) return false;
  if (el.type === 'card') {
    if (now === inCard(saved)) return false;
    const own = now !== turned && now !== inCard(turned);
    Object.assign(el, own ? splitCard(TextOps.merge3(turned, now, saved)) : prev.type === 'card' ? { title: prev.title ?? '', description: prev.description ?? '' } : TextOps.cardParts(saved));
    return true;
  }
  // Ohne eigene Änderung gilt der gespeicherte Text samt seiner Formatierung
  el.text = now === turned ? saved : TextOps.merge3(turned, now, saved);
  if (now === turned && prev.type !== 'card') setRuns(el, TextRuns.clean(prev.runs, saved.length));
  // Ohne eigene Angabe zur Formatierung bleibt die gespeicherte, auch zwischen zwei Einfügungen
  else if (!given && prev.type !== 'card') carryRuns(prev, el);
  else if (el.runs) setRuns(el, TextRuns.map(TextRuns.clean(el.runs, now.length), TextOps.diff(now, el.text), now));
  return true;
}

// Der Titel endet am ersten Zeilenumbruch, spätestens an seiner Grenze
function splitCard(text) {
  const line = text.indexOf('\n'), max = Limits.MAX.title;
  if (line >= 0 && line <= max) return { title: text.slice(0, line), description: text.slice(line + 1) };
  if (text.length <= max) return { title: text, description: '' };
  const end = max - (/[\ud800-\udbff]/.test(text[max - 1]) ? 1 : 0);
  return { title: text.slice(0, end), description: text.slice(end) };
}

// by: Person, von der die Operationen stammen. unknown: siehe unknownTo
function expandPatches(b, ops, by = null, unknown = NONE) {
  const out = [];
  const seen = new Set();
  const typed = new Set();
  const at = new Map(); // Elemente, die dieses Paket schon anfasst: Spätere Änderungen bauen darauf auf
  const log = textLog(b), effort = { left: TEXT_EFFORT };
  // Fremdes Privates darf nie in ein gesendetes Element gelangen: Schon ob es dann zu groß ist, verriete seinen Inhalt
  // Es zählt das gespeicherte Element: Was das Paket selbst mitbringt, ist noch ungeprüft
  const open = (id) => {
    const owner = b.elements.get(id)?.priv;
    return !owner || String(owner) === String(by);
  };
  const merged = (id, el, edits, carried) => {
    if (at.has(id)) {
      const i = at.get(id);
      const prev = out[i];
      out[i] = { ...prev, el, ...(edits ? { edits: [...(prev.edits || []), ...edits] } : {}), ...(carried ? { carried } : {}) };
    } else {
      at.set(id, out.length);
      out.push({ op: 'upsert', el, patched: true, ...(edits ? { edits } : {}), ...(carried ? { carried } : {}) });
    }
  };
  for (let op of ops) {
    // edits, applied, carried, patched und parts setzt nur der Server
    if (op && typeof op === 'object' && ('edits' in op || 'applied' in op || 'carried' in op || 'patched' in op || 'parts' in op)) {
      op = { ...op };
      delete op.edits;
      delete op.applied;
      delete op.carried;
      delete op.patched;
      delete op.parts;
    }
    if (op && op.op === 'upsert' && op.el) {
      const known = b.elements.get(op.el.id), given = op.el.runs !== undefined;
      if (known?.runs && open(op.el.id) && op.el.runs === undefined && typeof op.el.text === 'string' && op.el.text !== known.text) {
        op = { ...op, el: { ...op.el } };
        if (carryRuns(known, op.el)) op.carried = true;
      }
      if (typeof op.turned === 'string' && open(op.el.id) && !unknown.has(op.el.id)) {
        op = { ...op, el: { ...op.el } };
        if (catchUp(known, op.el, op.turned, given)) op.carried = true;
      }
      at.set(op.el.id, out.length);
    }
    if (op && op.op === 'tsync') {
      const cell = cellOf(op.cell);
      const field = TEXT_FIELDS.includes(op.field) ? op.field : null;
      if (validId(op.id) && (cell || field) && Number.isFinite(op.base)) out.push({ op: 'tsync', id: op.id, field, cell, base: op.base, ...(typeof op.opId === 'string' ? { opId: op.opId } : {}), ...(typeof op.req === 'string' && op.req.length <= MAX_TEXT_OP_ID ? { req: op.req } : {}) });
      continue;
    }
    if (op && op.op === 'ttext') {
      const cell = cellOf(op.cell);
      const field = TEXT_FIELDS.includes(op.field) ? op.field : null;
      if (!validId(op.id) || (!cell && !field) || !TextOps.valid(op.ops) || !Number.isFinite(op.base)
        || typeof op.opId !== 'string' || !op.opId || op.opId.length > MAX_TEXT_OP_ID
        || (op.fmt !== undefined && !TextRuns.validFmt(op.fmt))) continue;
      const key = docKey(op.id, field, cell);
      if (typed.has(key)) continue;
      typed.add(key);
      const cur = at.has(op.id) ? out[at.get(op.id)].el : b.elements.get(op.id);
      const backToBrowser = { op: 'tsync', id: op.id, field, cell, base: op.base, opId: op.opId, req: op.opId };
      if (!cur || unknown.has(op.id) || log.seen(key, op.opId, by)) {
        out.push(backToBrowser);
        continue;
      }
      const old = cell ? cur.cells?.[cell[0]]?.[cell[1]] : cur[field];
      const fits = cell ? cur.type === 'table' && typeof old === 'string' : TEXT_TYPES[field].includes(cur.type) && (old === undefined || typeof old === 'string');
      if (!fits) {
        // Die Stelle gibt es nur deshalb nicht, weil die Tabelle inzwischen umgebaut wurde: Die Zelle ist gewandert, nicht verloren. Der Browser zieht mit
        // dem Umbau um, fragt dann von selbst nach und schickt die Eingabe noch einmal.
        if (cell && cur.type === 'table' && (b.structLog?.get(op.id) || []).some((e) => e.seq > op.base && !e.lost)) continue;
        out.push({ ...backToBrowser, refused: true });
        continue;
      }
      const rebased = log.rebaseAll(key, op.ops, op.fmt || [], op.base, effort);
      if (!rebased) {
        out.push(backToBrowser);
        continue;
      }
      const { ops: steps, fmt } = rebased;
      const text = TextOps.apply(old ?? '', steps);
      // Zeichen, die sich nicht speichern lassen: Ohne sie passten die Schritte nicht mehr zum Text
      if (text.includes('\0') || !text.isWellFormed()) {
        out.push({ ...backToBrowser, refused: true });
        continue;
      }
      if (cell) {
        out.push({ op: 'tpatch', id: op.id, cells: [[cell[0], cell[1], text]], edits: [{ c: cell, ops: steps, opId: op.opId }] });
      } else {
        const el = { ...cur, [field]: text };
        // Bereiche aus demselben Paket sind noch ungeprüft: erst begrenzen, dann rechnen.
        // Die Formatierung wandert mit dem Text; Formatschritte gelten für den Text danach
        if (field === 'text' && RUN_TYPES.has(cur.type)) setRuns(el, TextRuns.format(TextRuns.map(TextRuns.clean(cur.runs, (old ?? '').length), steps, old ?? ''), fmt, text.length));
        merged(op.id, el, [{ f: field, ops: steps, opId: op.opId }]);
      }
      continue;
    }
    // Eine Eingabe zieht in die Karte um, zu der ihre Notiz gerade wurde. from: letzter gemeinsamer Text der Notiz, to: mit dem, was hier noch fehlt
    if (op && op.op === 'cardText') {
      const { id, from, to, opId } = op;
      if (!validId(id) || typeof from !== 'string' || typeof to !== 'string' || typeof opId !== 'string' || !opId || opId.length > MAX_TEXT_OP_ID) continue;
      const key = docKey(id, 'title');
      if (typed.has(key)) continue;
      typed.add(key);
      const cur = at.has(id) ? out[at.get(id)].el : b.elements.get(id);
      if (cur?.type !== 'card' || !open(id) || unknown.has(id) || log.seen(key, opId, by) || ![cur.title ?? '', cur.description ?? ''].every((v) => typeof v === 'string')) continue;
      const text = TextOps.merge3(from, TextOps.wholeText(cur), to); // Eingefügtes an derselben Stelle: vor dem, was schon in der Karte dazukam
      if (text.includes('\0') || !text.isWellFormed()) continue;
      const parts = splitCard(text);
      merged(id, { ...cur, ...parts }, [{ f: 'title', ops: TextOps.diff(cur.title ?? '', parts.title), opId }]);
      continue;
    }
    if (!op || op.op !== 'patch') {
      out.push(op);
      continue;
    }
    // Browser senden je Element einen Patch. Mehr wären ein Hebel: Wenige Bytes ergeben jedes Mal das ganze Element.
    if (seen.has(op.id)) continue;
    seen.add(op.id);
    const prev = at.has(op.id) ? out[at.get(op.id)].el : b.elements.get(op.id);
    // Inzwischen gelöscht: Die Löschung erreicht den Browser über den Live-Stream
    if (!prev || unknown.has(op.id) || !op.set || typeof op.set !== 'object' || Array.isArray(op.set)) continue;
    const el = { ...prev }, sb = prev.type === 'table' && Number.isFinite(op.sb) ? op.sb : undefined;
    const fields = Object.entries(op.set);
    const unset = Array.isArray(op.unset) ? op.unset : [];
    if (fields.length + unset.length > MAX_PATCH_FIELDS) continue;
    for (const [k, v] of fields) if (!PATCH_RESERVED.has(k)) el[k] = v;
    for (const k of unset) if (typeof k === 'string' && !PATCH_RESERVED.has(k) && k !== 'type') delete el[k];
    const given = 'runs' in op.set || unset.includes('runs');
    const carried = typeof op.set.text === 'string' && !given && carryRuns(prev, el);
    merged(op.id, el, null, (open(op.id) && catchUp(prev, el, op.turned, given)) || carried);
    if (sb !== undefined) out[at.get(op.id)].sb = sb;
  }
  return out;
}

// Bilder, die diese Operationen auf dem aktuellen Stand ergeben und die noch nicht geprüft sind (Dateityp, Virenscan).
// Wer applyOps aufruft, wiederholt das nach jeder Prüfung, bis nichts übrig ist (siehe uploads.checkPending).
// Aufgelöst wird nur, was ein Bild oder die Art eines Elements ändern kann: Wer Bilder verschiebt, soll sie nicht jedes Mal ganz durchlaufen lassen.
const touchesImage = (o) => (o?.op === 'upsert' ? !!o.el?.src : o?.op === 'patch' && !!o.set && typeof o.set === 'object' && ('src' in o.set || 'type' in o.set));
function imageOps(ops) {
  const ids = new Set(ops.filter(touchesImage).map((o) => (o.op === 'upsert' ? o.el.id : o.id)));
  return ids.size ? ops.filter((o) => (o?.op === 'upsert' && ids.has(o.el?.id)) || (o?.op === 'patch' && ids.has(o.id))) : [];
}
const uncheckedImages = (b, ops, verified) => expandPatches(b, imageOps(ops))
  .filter((o) => o.op === 'upsert' && o.el && (o.el.type === 'image' || o.el.type === 'link') && typeof o.el.src === 'string' && o.el.src && !verified.has(o.el.src)).map((o) => o.el);

// Antwort auf eine Nachfrage zum gemeinsamen Tippen. Geht über den Live-Stream: So steht sie hinter allem, was davor verteilt wurde.
function answerText(b, sender, op, seq) {
  if (!sender.res) return;
  // req: Kennung der Sitzung oder der Eingabe, auf die das die Antwort ist. Ohne sie nähme eine neue Sitzung die Antwort an ihre Vorgängerin für ihre eigene.
  const key = docKey(op.id, op.field, op.cell), re = op.req ? { req: op.req } : {};
  const cur = b.elements.get(op.id);
  // Nach dem Umwandeln gibt es das Feld womöglich nicht mehr
  const visible = cur && canSeeElement(b, cur, sender.uid, sender.role) && (op.cell || TEXT_TYPES[op.field].includes(cur.type));
  const text = !visible ? undefined : op.cell ? cur.cells?.[op.cell[0]]?.[op.cell[1]] ?? '' : cur[op.field] ?? '';
  if (!visible || text === undefined) return send(sender.res, { type: 'tsync', key, seq, ...re, gone: true });
  const runs = op.field === 'text' && !op.cell && RUN_TYPES.has(cur.type) ? { runs: cur.runs || [] } : {};
  if (op.refused) return send(sender.res, { type: 'tsync', key, seq, ...re, refused: true, text, ...runs });
  // Beiträge: Die Schritte zeigen auch längst gelöschten Zwischentext. Den bekommt nur, wer die Notiz selbst schreibt.
  const entries = !isContributor(sender.role) || (cur.type === 'sticky' && b.owners.get(op.id) === String(sender.uid)) ? textLog(b).since(key, op.base, String(sender.uid)) : null;
  // Ohne Schritte sähe der Browser nicht, dass seine Eingabe im Text schon enthalten ist, und schickte sie endlos neu
  const acked = op.opId && !entries?.some((e) => e.opId === op.opId) && textLog(b).seen(key, op.opId, String(sender.uid)) ? { acked: op.opId } : {};
  send(sender.res, { type: 'tsync', key, seq, ...re, text, ...runs, ...(entries ? { entries } : {}), ...acked });
}

// Fremde private Beiträge kann der Browser nicht bewegen: Er kennt nur ihre Platzhalter und darf sie nicht ändern. Verschiebt
// jemand einen Frame, nimmt der Server sie mit. Lage und Größe sehen ohnehin alle, es wird also nichts bekannt.
// Inhalt ist, was beim ersten Schritt im Frame lag: Was er beim Ziehen nur überstreicht, bleibt liegen.
const CARRY_MS = 3000;

// others: Kennungen aller fremden privaten Beiträge, je Paket einmal gesammelt
function carryPrivate(b, prev, el, uid, out, others) {
  if (!prev || prev.type !== 'frame' || el.type !== 'frame') return;
  const dx = el.x - prev.x, dy = el.y - prev.y;
  if ((!dx && !dy) || el.w !== prev.w || el.h !== prev.h) return;
  const now = Date.now();
  if (!b.frameCarry || b.frameCarry.uid !== uid || now - b.frameCarry.at > CARRY_MS) b.frameCarry = { uid, frames: new Map(), taken: new Set() };
  const carry = b.frameCarry;
  carry.at = now;
  if (!carry.frames.has(el.id)) {
    // Verschachtelte Frames ziehen gemeinsam: Jeder Beitrag wandert nur mit einem von ihnen
    const inside = others().map((id) => b.elements.get(id)).filter((e) => e && e.priv && String(e.priv) !== uid && !e.modLock && !boardConfig.layerLocked(b.session, e) && !carry.taken.has(e.id)
      && e.x + e.w / 2 >= prev.x && e.x + e.w / 2 <= prev.x + prev.w && e.y + e.h / 2 >= prev.y && e.y + e.h / 2 <= prev.y + prev.h);
    carry.frames.set(el.id, inside.map((e) => e.id));
    inside.forEach((e) => carry.taken.add(e.id));
  }
  const ids = carry.frames.get(el.id);
  for (const id of [...ids]) {
    const e = b.elements.get(id);
    if (!e || !e.priv) continue;
    const moved = { ...e, x: e.x + dx, y: e.y + dy };
    // Aus einem gesperrt Geprüften nimmt der Frame nichts mit, und er legt nichts hinein. Was einmal liegen blieb, bleibt es für diesen Zug.
    if (reviewContent.held(b, e) || reviewContent.held(b, moved)) {
      ids.splice(ids.indexOf(id), 1);
      continue;
    }
    b.elements.set(id, moved);
    b.dirty.add(id);
    out.push({ op: 'upsert', el: moved });
  }
}

// Ein Bild, das schon genau so am Element hängt, ist geprüft: Nur das Übrige geht durch die Prüfung. Sonst kostete jedes Verschieben seine ganze Größe.
const KNOWN_IMAGE = { type: new Set(['image', 'link']), min: 4096, max: 7 * 1024 * 1024, stand: 'data:image/png;base64,' };
function sanitizeKnown(el, prev) {
  const same = !!el && !!prev && el.type === prev.type && KNOWN_IMAGE.type.has(el.type) && typeof prev.src === 'string'
    && prev.src.length >= KNOWN_IMAGE.min && prev.src.length <= KNOWN_IMAGE.max && el.src === prev.src;
  if (!same) return sanitizeElement(el);
  const out = sanitizeElement({ ...el, src: KNOWN_IMAGE.stand });
  if (!out) return null;
  // Zusammen über der Grenze für ein Element: Das entscheidet die ganze Prüfung
  if (JSON.stringify(out).length + prev.src.length > KNOWN_IMAGE.max) return sanitizeElement(el);
  out.src = prev.src;
  return out;
}

/* ---------------- Aufwand je Paket ---------------- */

// Tabellen: Jede Änderung rechnet mit der ganzen Tabelle, liest aber nur geänderte Texte (sanitizeTable). Aufeinanderfolgende Zelländerungen derselben Tabelle gehen darum in einem Schritt (joinCells),
// und alles zusammen hat eine Grenze. Der Browser schickt nie so viel in einem Paket (packets in public/js/sync.js).
const TABLE_WORK = 2e6; // Zellen je Paket, dazu die gelesenen Zeichen
const JOINED = ['cells', 'styles', 'defs'];
// Woraus joinCells eine Änderung zusammengesetzt hat. Ein Symbol, weil es aus einer Anfrage nie kommen kann: Die Teile werden nicht noch einmal geprüft.
const PARTS = Symbol('Teile');
// Stellen in einer Tabelle sind ganze Zahlen. Alles andere entfällt, bevor jemand damit rechnet. Beim Verbinden (was) darf nichts fehlen: Dann passt es nicht.
function tableNumbers(op) {
  if (op?.op === 'tstruct' && op.action === 'orderRows') {
    // Streng, denn eine halbe Umordnung verlöre Zeilen. Ohne order lehnt applyOps sie ab. Leer ist erlaubt: Beim Umrechnen im Browser kann nichts übrig bleiben.
    const { id, opId, sb, at, order } = op, fits = TableOps.isOrder(order) && Number.isInteger(at) && at >= 0 && at + order.length <= TableOps.MAX_ROWS;
    return { op: 'tstruct', id, opId, action: 'orderRows', sb, at: fits ? at : 0, ...(fits ? { order } : {}) };
  }
  // Nur orderRows kennt order. Ungeprüft verfälschte seine Länge sonst den gezählten Aufwand (TABLE_WORK).
  if ((op?.op === 'tstruct' || op?.op === 'tpatch') && op.order !== undefined) {
    const { order, ...rest } = op;
    op = rest;
  }
  if (op?.op === 'tstruct' && ['at', 'count', 'size'].some((k) => typeof op[k] === 'object')) return { op: 'tstruct', id: op.id, opId: op.opId, action: op.action };
  if (op?.op !== 'tpatch') return op;
  const fits = (n) => (e) => Array.isArray(e) && e.slice(0, n).length === n && e.slice(0, n).every(Number.isInteger);
  let out = op;
  for (const [k, n] of [['cells', 2], ['styles', 2], ['defs', 1]]) if (Array.isArray(op[k]) && !op[k].every(fits(n))) out = { ...out, [k]: op[k].filter(fits(n)) };
  if (Array.isArray(op.was) && !op.was.every(fits(2))) out = { ...out, was: [] };
  return out;
}
function joinable(b, op, uid) {
  return op?.op === 'tpatch' && validId(op.id) && !op.props && !op.was && !op.edits && JOINED.every((k) => op[k] === undefined || Array.isArray(op[k]))
    && (op.opId === undefined || (typeof op.opId === 'string' && !b.tableSeen.has(`${uid}|${op.opId}`)));
}
function joinCells(b, ops, uid) {
  const out = [];
  for (let i = 0; i < ops.length; i++) {
    const first = ops[i];
    if (!joinable(b, first, uid)) {
      out.push(first);
      continue;
    }
    const parts = [first], seen = new Set([first.opId]);
    for (let next = ops[i + 1]; joinable(b, next, uid) && next.id === first.id && next.sb === first.sb && (next.opId === undefined || !seen.has(next.opId)); next = ops[i + 1]) {
      parts.push(next);
      seen.add(next.opId);
      i++;
    }
    // Trifft es dieselbe Zelle mehrmals, zählt der letzte Eintrag, wie beim Anwenden nacheinander
    const list = (k) => [...new Map(parts.flatMap((p) => p[k] || []).map((e, n) => [Array.isArray(e) ? (k === 'defs' ? `${e[0]}` : `${e[0]},${e[1]}`) : n, e])).values()];
    out.push(parts.length === 1 ? first : { op: 'tpatch', id: first.id, ...(first.sb !== undefined ? { sb: first.sb } : {}), ...Object.fromEntries(JOINED.filter((k) => parts.some((p) => p[k])).map((k) => [k, list(k)])), [PARTS]: parts });
  }
  return out;
}

/** Verzeichnis für die Dauer eines Pakets: Wert -> Kennungen der Elemente, die ihn tragen. Angelegt erst, wenn jemand fragt. valuesOf(el): Liste von Texten */
class ElementIndex {
  constructor(elements, valuesOf) {
    Object.assign(this, { elements, valuesOf, map: null });
  }
  of(value) {
    if (!this.map) {
      this.map = new Map();
      for (const el of this.elements.values()) this.put(el);
    }
    return this.map.get(value) || NONE;
  }
  put(el) {
    for (const v of el ? this.valuesOf(el) : []) {
      if (this.map.has(v)) this.map.get(v).add(el.id);
      else this.map.set(v, new Set([el.id]));
    }
  }
  /** Ein Element wurde ersetzt, angelegt (prev fehlt) oder gelöscht (el fehlt). */
  change(prev, el) {
    if (!this.map) return;
    for (const v of prev ? this.valuesOf(prev) : []) this.map.get(v)?.delete(prev.id);
    this.put(el);
  }
}
const ticketOf = (el) => (el.ext ? JSON.stringify([el.ext.c, el.ext.id]) : null);
const ticketsOf = (el) => (el.ext ? [ticketOf(el)] : []);

/* ---------------- Selbst vergebene Kennungen ---------------- */

// Wer nur eigene Beiträge anlegen darf, bekommt keine freie Wahl der Kennung: Unter einer gelöschten Kennung hängen noch Verbinder,
// Prüfungen und Rückgängig-Verläufe anderer. Darum trägt die Kennung ein Kennzeichen, das nur diese Person auf diesem Board bilden kann.
// So sind Kennungen anderer ausgeschlossen, ohne dass der Server sich alle gelöschten merken muss, und das gilt auch nach einem Neustart.
// Ein festes Präfix ginge nicht: Es machte anonyme Beiträge einer Person erkennbar. Das Geheimnis liegt in der Datenbank.
const OWN_ID_RE = /^g([\w-]{12})([0-9a-f]{16})$/;
let idSecret = null;

async function loadIdSecret() {
  if (idSecret) return;
  await db.query(`INSERT INTO server_secrets (name, value) VALUES ('element_ids', $1) ON CONFLICT DO NOTHING`, [crypto.randomBytes(32).toString('hex')]);
  idSecret = (await db.one(`SELECT value FROM server_secrets WHERE name = 'element_ids'`)).value;
}

// Nur für diese Person; der Browser bildet damit seine Kennungen (siehe uid in public/js/util.js). Setzt ein geladenes Board voraus.
const idKey = (boardId, uid) => crypto.createHmac('sha256', idSecret).update(`${boardId}:${uid}`).digest('hex');

// Prüfwert über Angaben, die der Browser zurückschickt, ohne dass sich ihr Inhalt durch Ausprobieren erraten lässt. Vorher loadIdSecret abwarten.
const seal = (purpose, ...parts) => crypto.createHmac('sha256', idSecret).update(JSON.stringify([purpose, ...parts])).digest('base64url').slice(0, 27);

function ownId(boardId, uid, id) {
  const m = OWN_ID_RE.exec(id);
  return !!m && crypto.createHash('sha256').update(`${idKey(boardId, uid)}:${m[1]}`).digest('hex').slice(0, 16) === m[2];
}

/* ---------------- Gaststufe „Beiträge“: eigene Notizen ---------------- */

// Eigentum steht nicht am Element, sondern in element_owners und b.owners. So erreicht es keinen Browser (anonyme Beiträge bleiben
// anonym) und kann mit Kopien, Versionen und Exporten nicht wandern. Kein Eintrag heißt: gehört keinem Gast.
const MAX_REVEAL = 2000;
const NOTE_OPS = new Set(['upsert', 'delete', 'tsync', 'reveal']); // patch und ttext sind hier schon zu upsert aufgelöst
const NOTE_FIELDS = ['x', 'y', 'w', 'h', 'z', 'rotation', 'text', 'fill', 'textColor', 'font', 'fontSize', 'opacity'];
const NOTE_FLAGS = ['bold', 'italic', 'underline', 'strike'];
const NOTE_ALIGN = { align: ['left', 'center', 'right'], valign: ['top', 'middle', 'bottom'] };
const NOTE_MAX_TEXT = 5000;
const NOTE_MAX_SIZE = 2000;
const NOTE_MAX_POS = 1e6;

const ownedBy = (b, uid) => [...b.owners].filter(([, o]) => o === String(uid)).map(([id]) => id);

// Eigene Notiz, die ein Gast noch ändern darf: Eine Sperre gilt auch für die eigene
const mayChangeNote = (b, el, uid) => el.type === 'sticky' && b.owners.get(el.id) === uid && !el.locked && !boardConfig.layerLocked(b.session, el);

// Je Board begrenzt merken, was ein späteres Rückgängig braucht
function remembered(b, name, id, value) {
  const map = (b[name] = b[name] || new Map());
  map.set(id, value);
  if (map.size > 5000) map.delete(map.keys().next().value);
}

// Zu große Werte (public/js/element-limits.js): Neues wird abgelehnt, nie gekürzt. Was schon auf dem Board war, bleibt änderbar. Gemerkt wird
// das je Element, damit auch Rückgängig nach dem Kürzen oder Löschen eines alten, langen Texts gelingt.
function keepSize(b, el) {
  const was = el && Limits.over(el);
  if (was) remembered(b, 'oversized', el.id, { size: Limits.union(b.oversized?.get(el.id)?.size, was), priv: el.priv ? String(el.priv) : null });
}
// uid: Was jemand privat geschrieben hat, zählt nur für diese Person. Sonst verriete die Ablehnung anderen, wie lang es war, auch noch nach dem Löschen.
function tooLarge(b, el, prev, uid) {
  keepSize(b, prev);
  const known = b.oversized?.get(el.id);
  return Limits.exceeds(el, known && (!known.priv || known.priv === uid) ? known.size : null);
}

// Warum dieses Anlegen oder Ändern abgelehnt wird; null, wenn es erlaubt ist
function noteRefusal(b, el, prev, uid, limit) {
  if (el.type !== 'sticky') return 'contributor';
  const [x, y, w, h] = ['x', 'y', 'w', 'h'].map((k) => el[k] ?? prev?.[k]);
  const tooBig = String(el.text ?? '').length > NOTE_MAX_TEXT || !(Math.abs(x) <= NOTE_MAX_POS && Math.abs(y) <= NOTE_MAX_POS)
    || !(w > 0 && w <= NOTE_MAX_SIZE && h > 0 && h <= NOTE_MAX_SIZE);
  if (prev) return !mayChangeNote(b, prev, uid) ? 'contributor' : tooBig ? 'noteSize' : null;
  // Eine Kennung bringt alles zurück, was an ihr hängt: Neu anlegen geht nur unter einer eigenen, siehe ownId
  const was = b.ownerGone?.get(el.id);
  if (was ? was !== uid : !ownId(b.id, uid, el.id)) return 'contributor';
  if (tooBig) return 'noteSize';
  // Umgewandelte Notizen belegen nichts mehr. Ihr Eigentum bleibt vermerkt, damit es nach Rückgängig wieder stimmt.
  return ownedBy(b, uid).filter((id) => b.elements.get(id)?.type === 'sticky').length >= limit ? 'noteLimit' : null;
}

// Nur Felder einer Notiz: Alles andere wäre ein Weg an den Regeln anderer Elementarten vorbei
function noteFields(el, prev) {
  const o = prev ? { ...prev } : { id: el.id, type: 'sticky', author: '' };
  for (const k of NOTE_FIELDS) if (el[k] !== undefined) o[k] = el[k];
  if (el.opacity === undefined) delete o.opacity; // wieder voll deckend
  if (el.font === undefined) delete o.font; // wieder Grundschrift
  // Formatierung einzelner Wörter, von sanitizeElement geprüft. Links gehören wie am ganzen Element nicht zu den Rechten für Beiträge;
  // was jemand mit Bearbeitungsrecht gesetzt hat, bleibt.
  const links = new Set((prev?.runs || []).map((r) => r.l));
  setRuns(o, TextRuns.clean((el.runs || []).map(({ l, ...r }) => (l && links.has(l) ? { ...r, l } : r)), String(o.text ?? '').length));
  for (const k of NOTE_FLAGS) {
    if (el[k]) o[k] = true;
    else delete o[k];
  }
  for (const [k, allowed] of Object.entries(NOTE_ALIGN)) {
    if (allowed.includes(el[k])) o[k] = el[k];
    else delete o[k];
  }
  return o;
}

// Führt eine Kette von Abhängigkeiten von start aus zu target? clear: Karten, von denen aus nachweislich kein Weg dorthin führt, gemeinsam für alle Einträge
// einer Karte. Bei einem Treffer kommt nichts dazu: Über einen Teil des Verfolgten ging es ja zum Ziel.
// Ist der Vorrat an Schritten (chains.left) aufgebraucht, gilt sie als geschlossen: Der neue Eintrag entfällt, statt einen Kreis zu riskieren.
const CHAIN_STEPS = 1e6; // je Paket
function blockedByReaches(b, start, target, clear, chains) {
  const todo = [start], seen = new Set();
  while (todo.length) {
    const id = todo.pop();
    if (id === target) return true;
    if (seen.has(id) || clear.has(id)) continue;
    if (--chains.left < 0) return true;
    seen.add(id);
    for (const next of b.elements.get(id)?.blockedBy || []) todo.push(next);
  }
  for (const id of seen) clear.add(id);
  return false;
}
// Nur wer schon irgendwo als Blockierer eingetragen ist, kann einen Kreis schließen. Bei allen anderen, also allen neuen Karten, entfällt die Suche.
function blockerChains(b) {
  let named = null;
  return {
    left: CHAIN_STEPS,
    named(id) {
      if (!named) named = new Set([...b.elements.values()].flatMap((e) => e.blockedBy || []));
      return named.has(id);
    },
    add(el) {
      if (named) for (const id of el.blockedBy || []) named.add(id);
    },
  };
}

// Neue Einträge müssen sichtbare Karten sein und dürfen keinen Kreis schließen. Was schon eingetragen war, bleibt: Liegt die Karte
// nur im Rückgängig-Verlauf, kommt der Bezug mit ihr zurück. Das gilt auch für eine gelöschte Karte selbst (gone), denn beim
// Rückgängigmachen kann sie vor ihrem Blockierer ankommen. Liefert, ob etwas entfallen ist.
function checkBlockers(b, el, prev, gone, sees, chains) {
  if (!el.blockedBy) return false;
  const had = new Set(prev?.blockedBy || gone?.blockedBy || []);
  const clear = new Set();
  const ids = el.blockedBy.filter((id) => {
    if (had.has(id)) return true;
    const card = b.elements.get(id);
    return card?.type === 'card' && id !== el.id && sees(card) && !(chains.named(el.id) && blockedByReaches(b, id, el.id, clear, chains));
  });
  if (ids.length === el.blockedBy.length) return false;
  if (ids.length) el.blockedBy = ids;
  else delete el.blockedBy;
  return true;
}

// Mit welchem Ticket eine Karte verbunden ist, bestimmt nur der Abgleich (lib/trackers.js), der dafür setElements benutzt. Aus einer Änderung wird die
// Verbindung nie übernommen: Sie bleibt, wie sie ist, und kommt mit einer gelöschten oder umgewandelten Karte zurück, außer das Ticket hängt inzwischen
// an einer anderen. Liefert, ob der Absender etwas anderes angegeben hat.
const TICKET_KEYS = ['c', 'id', 'updated', 'hash'];
function keepTicket(b, el, prev, gone, tickets) {
  const given = el.ext;
  delete el.ext;
  if (prev?.type === 'card' && prev.ext && el.type !== 'card') {
    remembered(b, 'ticketsAside', el.id, prev.ext); // wird mit dem Board gespeichert
    b.asideChanged = true;
  }
  if (el.type === 'card') {
    const back = prev ? b.ticketsAside?.get(el.id) : gone?.ext;
    const ext = prev?.type === 'card' ? prev.ext
      : back && ![...tickets.of(ticketOf({ ext: back }))].some((id) => id !== el.id) ? back : null;
    if (b.ticketsAside?.delete(el.id)) b.asideChanged = true;
    if (ext) el.ext = ext;
  }
  return !!given !== !!el.ext || TICKET_KEYS.some((k) => given?.[k] !== el.ext?.[k]);
}

// Die Warteschlange einer Schätzrunde enthält nur Karten, die die startende Person sieht
const estimable = (b, id, uid, role) => {
  const card = validId(id) && b.elements.get(id);
  return !!card && card.type === 'card' && canSeeElement(b, card, uid, role);
};

// Nächste Karte der Warteschlange oder das Ende der Runde. Titel privater Karten bleiben außen vor, die verborgener leert applyOps am Ende des Pakets.
function nextEstimation(b, cur) {
  const queue = (cur.queue || []).filter((id) => b.elements.get(id)?.type === 'card');
  const elId = queue.shift();
  if (!elId) return null;
  const card = b.elements.get(elId);
  // advanced: Nur beim Start einer Runde erscheint eine Meldung, das gilt auch, wenn die erste Karte gelöscht wurde
  return { ...cur, id: Math.max(Date.now(), cur.id + 1), elId, title: card.priv ? '' : String(card.title || '').slice(0, 200), revealed: false, votes: {}, queue, done: (cur.done || 0) + 1, advanced: true };
}

// Ein länger gelöschtes Element kommt zurück: Was applyOps sonst beim Löschen vermerkt (für Rückgängig), aus der Aufbewahrung nachtragen
// concealed: war zuletzt verborgen. Wer es zurückholen will, steht nicht dabei: Ob das gelingt, ist noch offen, und bis dahin öffnet niemand die Dateien daran.
function rememberDeleted(b, el, owner, concealed = true) {
  if (!b.deletedMeta) b.deletedMeta = new Map();
  b.deletedMeta.set(el.id, { author: el.author, reactions: el.reactions, blockedBy: el.blockedBy, ext: el.ext, odd: boardConfig.oddValues(el), files: fileIdsOf(el), open: !concealed, concealed });
  keepSize(b, el);
  if (el.type === 'comment') (b.deletedComments = b.deletedComments || new Map()).set(el.id, el);
  if (el.anon) b.anonDeleted.add(el.id);
  if (owner) (b.ownerGone = b.ownerGone || new Map()).set(el.id, owner);
  // War schon für alle sichtbar: wird auch im privaten Modus nicht privat
  (b.recentlyDeleted = b.recentlyDeleted || new Set()).add(el.id);
}

// Sitzungsoperationen verteilen und beantworten den ganzen Zustand ihrer Art. Darum je Paket und Art nur einmal, mit dem Endstand
// (siehe perKind), und nicht beliebig viele: Schon das Ausführen kostet, und Browser senden einzelne.
const ELEMENT_OPS = new Set(['upsert', 'patch', 'delete', 'tpatch', 'tstruct', 'tsync', 'ttext', 'cardText']);
const STATE_OPS = new Set(['timer', 'voting', 'privateMode', 'estimation', 'moderation', 'retro', 'discussion', 'poll', 'picker', 'presentation', 'startView', 'background', 'cardFields', 'layers', 'commentLabels', 'breakout', 'spotlight', 'incognito', 'scales']);
// Im Inkognito-Modus erlaubt. Alles andere ist gesperrt, auch Unbekanntes: Die übrigen Abläufe zeigen, wer etwas beiträgt oder steuert. Eine schon
// laufende Moderation (moderation) dürfen Moderierende weiter führen.
const INCOGNITO_OPS = new Set([...ELEMENT_OPS, 'rename', 'timer', 'voting', 'startView', 'background', 'cardFields', 'layers', 'clearReactions', 'spotlight', 'incognito', 'moderation']);
// Was der Browser einem Schritt der Retro im selben Paket mitgibt (enterStep in public/js/retro.js)
const STEP_OPS = new Set(['timer', 'voting', 'privateMode', 'discussion', 'poll']);
const MAX_STATE_OPS = 200;
const MAX_CLEAR = 1000; // Elemente je „Reaktionen leeren“

const stateOp = (b, kind) => (kind === 'rename' ? { op: 'rename', name: b.name } : { op: kind, [kind]: b.session[kind] || (kind === 'cardFields' || kind === 'layers' || kind === 'commentLabels' ? [] : null) });

// Je Art nur der letzte Eintrag, und der zeigt den Endstand. Alles andere bleibt an seiner Stelle.
function perKind(b, list) {
  const seen = new Set();
  return list.reduceRight((acc, o) => {
    if (o.op !== 'rename' && !STATE_OPS.has(o.op)) acc.push(o);
    else if (!seen.has(o.op)) {
      seen.add(o.op);
      acc.push(stateOp(b, o.op));
    }
    return acc;
  }, []).reverse();
}

// Ein Feld zu löschen nimmt seine Werte von allen Karten, auch von denen, die eine Person sonst nicht ändern dürfte. Maßgeblich ist, was
// auf dem Board ohnehin zu sehen ist (Sperren, verborgene Bereiche, private Beiträge), nicht ob dort Werte stehen: Das verriete sie.
const mayDropField = (b, fac) => fac || !(b.session.moderation?.active || b.session.privateMode?.active
  || [...b.elements.values()].some((e) => e.priv || (e.type === 'frame' && e.concealed) || (e.type === 'card' && (e.modLock || boardConfig.layerLocked(b.session, e) || reviewContent.held(b, e)))));
// Gesperrt Geprüftes behält seine Werte, auch gegenüber dem Besitzer. Fremde private Beiträge darin zählen immer, ob sie den Wert tragen oder nicht:
// Dass es sie gibt, sehen alle, was darin steht, darf die Antwort nicht verraten.
const reviewKeepsField = (b, id, uid) => !!b.reviewLocks?.size
  && [...b.elements.values()].some((e) => ((e.priv && String(e.priv) !== uid) || (e.type === 'card' && e[id] !== undefined)) && reviewContent.held(b, e));

// Was zuletzt auf dem Board lag und nicht mehr da ist: gelöschte Elemente mit ihren Dateien und von Karten entfernte Anhänge, je { files, open, concealed, by }.
// open: war für alle sichtbar, concealed: war verborgen und gehört damit der Moderation, by: Person, die es entfernte. Ein Vermerk gilt, bis das Element oder der
// Anhang wieder da ist oder die Datei verborgen wird (forgetFiles).
function* removedFiles(b) {
  for (const x of b.deletedMeta?.values() || []) if (x.files) yield x;
  yield* b.detachedFiles?.values() || [];
}

const removedAs = (el, hidden, by) => ({ open: !el.priv && !hidden, ...(hidden && !el.priv ? { concealed: true } : {}), by });

// Elemente werden verborgen oder verborgen gelöscht (gone): Frühere Vermerke zu ihren Dateien und gezeigte alte Stände verschaffen niemandem mehr Zugriff. Was
// offen gelöscht wurde, bleibt bei gone nur über die Aufbewahrung zurückzuholen (openlyDeleted), das darf auch der Verlauf.
// was: So galt ein Vermerk, bevor seine Karte verborgen wurde. Ist sie wieder zu sehen, gilt er wieder (recallFiles). Lag oder liegt die Datei inzwischen in
// etwas anderem Verborgenen, nicht: Dann ist der Vermerk gelöscht oder ohne was.
function forgetFiles(b, els, gone = false) {
  const ids = new Set(els.map((e) => e.id)), files = new Set(els.flatMap(fileIdsOf));
  for (const [k, x] of b.detachedFiles || []) {
    if (ids.has(k.split('|')[0])) {
      const was = gone || files.has(x.files[0]) ? null : x.was || { open: x.open, concealed: x.concealed };
      Object.assign(x, { open: false, concealed: true, was });
    }
    else if (files.has(x.files[0])) b.detachedFiles.delete(k);
  }
  if (!files.size) return;
  if (gone) for (const x of b.deletedMeta?.values() || []) if (x.files && !x.concealed) x.files = x.files.filter((id) => !files.has(id));
  for (const k of b.shownFiles || []) if (files.has(k.split('|')[1])) b.shownFiles.delete(k);
}

// Diese Dateien kamen an etwas Verborgenes, das es schon gab oder das eben entstand: Was vorher offen davon gelöst wurde, verschafft keinen Zugriff mehr, auch
// später nicht. Vermerke der Moderation bleiben.
function coverFiles(b, ids) {
  if (!ids.length) return;
  const files = new Set(ids);
  for (const [k, x] of b.detachedFiles || []) {
    if (!files.has(x.files[0])) continue;
    if (x.concealed) x.was = null;
    else b.detachedFiles.delete(k);
  }
  for (const k of b.shownFiles || []) if (files.has(k.split('|')[1])) b.shownFiles.delete(k);
}

// Diese Elemente sind nicht mehr verborgen
function recallFiles(b, ids) {
  const back = new Set(ids);
  for (const [k, x] of b.detachedFiles || []) if (x.was && back.has(k.split('|')[0])) Object.assign(x, x.was, { was: null });
}

// Zeigte ein gelöschtes, noch aufbewahrtes Element die Datei zuletzt allen? file.open stammt aus der Datenbank, der Speicher weiß es genauer.
const openlyDeleted = (b, file) => (file.open || []).some((id) => !b.elements.has(id) && !b.trash.has(id) && !b.hiddenGone?.has(id))
  || [...b.trash.values()].some((t) => t && !t.concealed && showsFile(t.el, file.id));

// Darf diese Person die Datei an ein Element hängen? Ob es sie auf diesem Board gibt, hat die Route in der Datenbank nachgesehen
// (sender.files). Liegt sie nur in Elementen, die die Person nicht sieht, darf sie von ihr nicht wissen; Rückgängig bleibt möglich.
function mayUseFile(b, el, fileId, sender, files, sees) {
  if (b.goneFiles?.has(fileId)) return false; // wird gerade gelöscht
  if (sender.recovers) return true;
  const file = sender.files?.get(fileId);
  if (!file) return false;
  const uid = String(sender.uid), fac = isFacilitator(b, uid, sender.role), mine = (x) => !!x?.files?.includes(fileId) && (x.open || (x.concealed ? fac : x.by === uid));
  const on = [...files.of(file.id)].map((id) => b.elements.get(id)), there = on.length > 0;
  // War das gelöschte Element für alle sichtbar, darf es zurückholen, wer bearbeitet. Öffnen lässt sich die Datei erst danach wieder.
  const open = () => openlyDeleted(b, file) || [...removedFiles(b)].some((x) => x.open && x.files.includes(fileId));
  return mayOpenFile(b, file, uid, sender.role, on, sees) || (!there && open()) || mine(b.deletedMeta?.get(el.id)) || mine(b.detachedFiles?.get(`${el.id}|${fileId}`));
}

// Darf diese Person eine Datei öffnen oder verwenden? Liegt sie auf dem Board, zählt, ob die Person eines der Elemente sieht. Liegt sie nirgends mehr
// (gerade hochgeladen, Element gelöscht), öffnen sie nur die hochladende Person, der Besitzer, wer das Element gelöscht hat und wem ein alter Stand sie
// zeigt (showedFile). Wieder verwenden dürfen sie mehr, siehe mayUseFile. file: aus files.existing
// on, sees: innerhalb eines Pakets die Elemente mit dieser Datei und die Prüfung, ob die Person eines sieht
function mayOpenFile(b, file, uid, role, on = b.elements.values(), sees = (e) => canSeeElement(b, e, uid, role)) {
  uid = String(uid);
  let there = false;
  for (const e of on) {
    if (!showsFile(e, file.id)) continue;
    if (sees(e)) return true;
    there = true;
  }
  if (there) return false;
  if (role === 'owner' || file.by === uid || b.shownFiles?.has(`${uid}|${file.id}`)) return true;
  const fac = isFacilitator(b, uid, role);
  for (const x of removedFiles(b)) if (x.by === uid && x.files.includes(file.id) && (fac || !x.concealed)) return true;
  return false;
}

// Anhänge einer Karte: Neue nur, wenn die Person die Datei verwenden darf, und stets mit den Angaben aus board_files. Vorhandene behalten ihre. Was nicht
// geht, entfällt einzeln, der Rest der Änderung gilt. Liefert null (alles übernommen), 'changed' oder 'cardFiles' (Obergrenze).
function attach(el, prev, sender, may) {
  let why = null, n = cardFileKeys(prev).filter((k) => el[k] !== undefined).length;
  for (const k of cardFileKeys(el)) {
    const given = el[k], id = k.slice(3), known = prev?.type === 'card' ? prev[k] : undefined;
    if (known === undefined && (n >= MAX_CARD_FILES || !may(id))) {
      why = n >= MAX_CARD_FILES ? 'cardFiles' : why || 'changed';
      delete el[k];
      continue;
    }
    if (known === undefined) n++;
    const { at, mime, name, size } = known || sender.files?.get(id) || given; // aus der Aufbewahrung zurück (recovers): die Angaben von dort
    el[k] = { at, mime, name, size };
    if (['at', 'mime', 'name', 'size'].some((f) => given[f] !== el[k][f])) why ||= 'changed';
  }
  return why;
}

// Ein alter Stand des Boards zeigte dieser Person eine Datei (versionView hat das erlaubt): Vorschau und Herunterladen gehören dazu
function showedFile(b, uid, fileId) {
  if (!b.shownFiles) b.shownFiles = new Set();
  const key = `${uid}|${fileId}`;
  b.shownFiles.delete(key); // nach hinten: Das älteste steht vorn
  b.shownFiles.add(key);
  if (b.shownFiles.size > 5000) b.shownFiles.delete(b.shownFiles.values().next().value);
}

// Was sich an einer Tabelle geändert hat, in den geprüften Werten und ohne Beigaben des Absenders
function tableChange(el, op) {
  const { rows, cols } = TableOps.size(el);
  const spots = (list) => (Array.isArray(list) ? list : []).filter((e) => Array.isArray(e) && Number.isInteger(e[0]) && Number.isInteger(e[1]) && e[0] >= 0 && e[0] < rows && e[1] >= 0 && e[1] < cols);
  const cells = spots(op.cells), styles = spots(op.styles), props = TableOps.PROPS.filter((k) => op.props && typeof op.props === 'object' && k in op.props);
  return {
    ...(cells.length ? { cells: cells.map(([r, c]) => [r, c, el.cells?.[r]?.[c] ?? '']) } : {}),
    ...(styles.length ? { styles: styles.map(([r, c]) => [r, c, el.styles?.[r]?.[c] ?? null]) } : {}),
    ...(props.length ? { props: Object.fromEntries(props.map((k) => [k, el[k] ?? null])) } : {}),
  };
}

function applyOps(b, ops, sender) {
  const out = [];
  const all = []; // geht an alle, auch an den Absender (Server ergänzt Daten)
  const reply = {};
  if (b.archived) return { blocked: 'archived' };
  assertHere(b);
  const uid = String(sender.uid);
  const notesOnly = isContributor(sender.role);
  if (!b.recentlyDeleted) b.recentlyDeleted = new Set();
  const actor = { userId: uid, name: sender.user.name, color: sender.user.color };
  // Anonyme Beiträge (anonymer privater Modus) erscheinen im Verlauf ohne Namen
  const { ANON } = activity;
  // Inkognito-Modus: ebenso, auch bei Änderungen an Vorhandenem. late: entstand im Modus, kam aber erst nach seinem Ende an. Ob das stimmt,
  // hat die Route geprüft (mayBeLate).
  const late = () => !!sender.incognito && !isIncognito(b);
  const nameless = () => isIncognito(b) || late();
  const actorNow = () => (nameless() ? ANON : actor);
  const actorFor = (el) => (el && el.anon ? ANON : actorNow());
  const fac = isFacilitator(b, uid, sender.role);
  // Verborgene Bereiche: Stand vor den Änderungen
  const hiddenBefore = concealedOf(b), unknown = fac ? NONE : hiddenBefore;
  const now = Date.now();
  // Was dieses Paket löscht: Verbinder daran gelten als mitgelöscht
  const gone = new Set(ops.filter((o) => o && o.op === 'delete').map((o) => o.id));
  // Abgelehnte Änderung: dem Absender den gültigen Stand zurückgeben, damit sein Board nicht abweicht
  // Erst am Ende des Pakets gebildet: Der Stand muss auch spätere Operationen desselben Pakets enthalten
  const refused = new Set();
  const revert = (id) => refused.add(id);
  const mod = b.session.moderation;
  const editLocked = editLockedFor(b, uid, sender.role);
  const reserved = toolsReserved(b, uid, sender.role);
  const reservedWhy = editLocked ? 'editLock' : 'reserved';
  // Steuern (Retro-Ablauf, Besprechung, Umfragen, Zufallsauswahl): wer moderiert – ohne Moderation, wer bearbeiten darf.
  // Läuft eine Retro, leitet sie, wer sie gestartet hat.
  const rt = b.session.retro;
  const canSteer = sender.role === 'owner' || (mod && mod.active ? fac : canEdit(sender.role) && (!(rt && rt.active) || leads(b, rt.byId, sender)));
  // Abgelehnte Sitzungsänderung: dem Absender den gültigen Zustand zurückgeben
  const revertSession = (o) => (reply.session = reply.session || []).push(o);
  // Beenden oder umstellen darf den privaten Modus, wer ihn gestartet hat oder das Board leitet: Aufdecken zeigt die Beiträge aller
  const privateHeld = () => {
    const cur = b.session.privateMode;
    return !!cur?.active && cur.byId !== uid && sender.role !== 'owner' && !fac && !(canEdit(sender.role) && nobodySteering(b, cur.byId));
  };
  // Ein privater Beitrag wird für alle lesbar. Sein Tippverlauf zeigte auch Zwischentext, der nie für andere bestimmt war.
  const uncover = (el) => {
    const { priv, privName, ...open } = el;
    b.elements.set(el.id, open);
    b.dirty.add(el.id);
    uncovered.set(el.id, String(priv));
    all.push({ op: 'upsert', el: open });
    textNotes.push((seq) => textLog(b).reset(el.id, seq));
    if (!nameless()) assignments.note(b.id, el, open, String(priv));
    return open;
  };
  // Lehnt der Server Start oder Schritt einer Retro ab, gilt auch nicht, was im selben Paket dazu folgt
  let stepRefused = false;
  const reasons = new Set();
  const coveredGone = []; // verborgen gelöscht
  const gained = []; // [Element, Dateien], die in diesem Paket dazukamen
  const anonGoneFiles = []; // anonyme Elemente, die eine Datei verloren haben oder gelöscht sind, siehe noteAnonFiles
  const unseen = []; // davon erst in diesem Paket verborgen, oder aufgedeckt und gleich gelöscht: Einträge im Verlauf verlieren ihren Auszug
  // Schätzrunde zu einer Karte beenden, die es nicht mehr gibt (gelöscht oder umgewandelt), mit Warteschlange geht es bei der nächsten weiter
  const leaveEstimation = (id) => {
    const est = b.session.estimation;
    if (est && est.elId === id) b.session.estimation = nextEstimation(b, { ...est, done: (est.done || 0) - 1 });
    else if (est?.queue?.includes(id)) est.queue = est.queue.filter((x) => x !== id);
    else return;
    b.metaDirty = true;
    all.push({ op: 'estimation', estimation: b.session.estimation });
  };
  const because = (why) => {
    if (reasons.add(why).size > 1) reply.reasons = [...reasons]; // Jede abgelehnte Änderung braucht ihre Erklärung
  };
  const blocked = (why) => {
    reply.blocked = why;
    because(why);
  };
  const personal = []; // Sitzungsänderungen, die je Person anders aussehen (Umfragen)
  const textNotes = []; // Fürs gemeinsame Tippen: Texte, die dieses Paket ändert. Die Nummer steht erst am Ende fest.
  const noteText = (key, before, after, edit) => {
    if (edit) textNotes.push((seq) => textLog(b).add(key, edit.ops, seq, edit.opId, uid));
    else if (typeof after === 'string' && before !== after) textNotes.push((seq) => textLog(b).add(key, TextOps.diff(before ?? '', after), seq));
  };
  let stateOps = 0;
  // Verbinder auf gesperrten Ebenen: erst am Ende, wenn feststeht, ob das Element daran wirklich verschwunden ist
  const later = new Set();
  // Stand der geänderten Elemente vor dem Paket, siehe partial()
  const start = new Map();
  const built = new Set(); // ausgeführte Umbauten von Tabellen
  const lost = new Set(); // Tabellen, deren ganzer Stand abgelehnt wurde
  // Tabelle -> alle Umbauten dieses Pakets der Reihe nach, null: nicht als Umbauten zu beschreiben
  const shapes = new Map();
  const reshaped = (id, s) => {
    const list = shapes.has(id) ? shapes.get(id) : [];
    if (list && s) list.push(...TableOps.structs(s));
    shapes.set(id, s && list && bulkOf(list) <= MAX_SHAPES ? list : null);
  };
  const unnamed = new Set(); // in diesem Paket anonym geworden, siehe noteNameless
  const marked = new Set(); // eigene private und ohne Namen entstandene Elemente, siehe reply.marks
  const fresh = new Set(); // neue Karten, nicht zurückgeholte
  const remember = (el) => el && !start.has(el.id) && start.set(el.id, el);
  const orders = ops.map(tableNumbers);
  const queue = late() ? orders : joinCells(b, orders, uid); // Nachzügler prüft lateRefusal einzeln
  // Zusammengefasste Zelländerungen gehen als Ganzes nicht: in zwei Hälften noch einmal, bis nur die unpassenden übrig sind
  const halve = ({ [PARTS]: parts }) => {
    if (!parts) return false;
    const half = parts.length >> 1;
    queue.splice(turn + 1, 0, ...joinCells(b, parts.slice(0, half), uid), ...joinCells(b, parts.slice(half), uid));
    return true;
  };
  // Verbergende Frames nur neu sammeln, wenn sich daran etwas geändert haben kann: Pakete haben viele Änderungen, Boards viele Elemente
  // Danach nur noch nachführen, was die vorige Operation angefasst hat.
  let areas = null, touched = null;
  const areaAt = new Map(); // Kennung -> Stelle in areas
  const hiding = () => {
    if (!areas) {
      areas = ConcealOps.areasOf(b.elements);
      areaAt.clear();
      areas.forEach((f, i) => areaAt.set(f.id, i));
    }
    return areas;
  };
  const follow = (id) => {
    if (!areas) return;
    const f = b.elements.get(id), i = areaAt.get(id);
    if (f?.type === 'frame' && f.concealed) {
      if (i === undefined) areaAt.set(id, areas.push(f) - 1);
      else areas[i] = f;
    } else if (i !== undefined) {
      const last = areas.pop();
      areaAt.delete(id);
      if (last.id === id) return;
      areas[i] = last;
      areaAt.set(last.id, i);
    }
  };
  // Lange Ketten von Klebepunkten sollen ein großes Paket nicht aufhalten: Danach fehlt im Verlauf nur die Beschriftung
  const chains = { left: 2e6 };
  // Sieht diese Person das Element? Dasselbe Urteil wie canSeeElement, für den Stand mitten im Paket und ohne jedes Mal alles Verborgene neu zu bestimmen
  const looking = { left: 2e7 };
  // War das Element irgendwann in diesem Paket verborgen? Verteilt wird nur der Endstand: Was zwischendurch verborgen oder erst aufgedeckt wurde, hat niemand
  // anders so gesehen. veils: alle verbergenden Frames des Pakets, auch schon aufgedeckte und gelöschte. dropped: Gelöschtes, an dem noch etwas hing.
  let veils = null;
  const veiled = () => (veils = veils || [...hiding()]);
  const covered = new Set(), dropped = new Map(), uncovered = new Map(); // uncovered: eben noch privat -> wem es gehörte
  const ownPriv = (el) => uncovered.get(el.id) === uid; // Selbst aufgedeckt und gleich entfernt: Gesehen hat es niemand, also zählt es weiter als privat
  const underVeil = (el) => ConcealOps.isConcealed(el, { get: (id) => b.elements.get(id) || dropped.get(id) }, veiled(), looking);
  const wasHidden = (el) => hiddenBefore.has(el.id) || covered.has(el.id) || (uncovered.has(el.id) && !ownPriv(el)) || underVeil(el);
  // Nach jeder Änderung: Liegt der neue Stand verborgen, sieht ihn vielleicht nie jemand anders. Den ersetzten braucht nur zu prüfen, wer in diesem Paket schon
  // einen Bereich verborgen hat (veiling), sonst steht er in hiddenBefore oder covered. Umbauten einer Tabelle brauchen es nicht: Sie zeigen nur den Endstand
  // und leeren den Textverlauf.
  let veiling = false;
  const noteHidden = (el) => {
    if (el && !hiddenBefore.has(el.id) && !covered.has(el.id) && underVeil(el)) covered.add(el.id);
  };
  // Wer Verborgenes vor diesem Paket sah: Es kann selbst ändern, wer moderiert
  const seers = ops.some((o) => o?.op === 'moderation') ? new Set([...(rooms.get(b.id)?.values() || [])].filter((c) => seesConcealed(b, c))) : null;
  // Verborgen nach allem, was dieses Paket bis hierher geändert hat. concealedOf kennt mittendrin nur den Stand davor.
  const hiddenNow = (el) => {
    if (touched !== null) follow(touched);
    return ConcealOps.isConcealed(el, b.elements, hiding(), looking);
  };
  // Alles Verborgene mitten im Paket, für Besprechungen mit vielen Themen: Hintereinander gestartete rechnen nur einmal
  let hiddenSet = null;
  const hiddenIds = () => (hiddenSet = hiddenSet || ConcealOps.concealedIds(b.elements));
  const estBefore = b.session.estimation, topicsBefore = b.session.discussion?.topics;
  const sees = (el) => !!el && !(el.priv && String(el.priv) !== uid) && (fac || !ConcealOps.isConcealed(el, b.elements, hiding(), looking));
  const tickets = new ElementIndex(b.elements, ticketsOf), filesOn = new ElementIndex(b.elements, fileIdsOf), chainsOf = blockerChains(b);
  let foreign = null, tableWork = 0;
  const others = () => (foreign = foreign || [...b.elements.values()].filter((e) => e.priv && String(e.priv) !== uid).map((e) => e.id));
  const reopening = [], anonGone = [];
  let syncedCount = null; // synchronisierte Kopien auf dem Board, erst bei Bedarf gezählt
  const arriving = new Set(ops.map((o) => o && o.op === 'upsert' && o.el && o.el.id));
  let turn = -1, at = null, mended = false;
  // Scheitert eine Operation, gelten die übrigen des Pakets trotzdem, und verteilt wird, was gilt: Sonst wüsste niemand von dem, was schon geändert ist.
  const mend = (err) => {
    if (!mended) log.error('Operation gescheitert, das übrige Paket gilt', { boardId: b.id, op: ELEMENT_OPS.has(at.op) || STATE_OPS.has(at.op) ? at.op : 'andere', err });
    mended = true;
    blocked('failed');
    areas = touched = hiddenSet = null;
    if (at.op === 'rename' || STATE_OPS.has(at.op)) {
      b.metaDirty = true;
      return void personal.push({ op: at.op });
    }
    const { id } = at;
    if (!validId(id)) return;
    const el = b.elements.get(id);
    revert(id);
    if (el && at.owner && !b.owners.has(id)) b.owners.set(id, at.owner);
    if (el === at.was) return;
    // Halb ausgeführt: Der Stand im Speicher gilt, als Ganzes und für alle
    (el ? b.dirty : b.deleted).add(id);
    (el ? b.deleted : b.dirty).delete(id);
    out.push(el ? { op: 'upsert', el } : { op: 'delete', id });
    textNotes.push((seq) => textLog(b).reset(id, seq));
  };
  const steps = queue.values(); // setzt nach einem Fehler bei der nächsten Operation fort
  const run = () => { for (let op of steps) {
    turn++;
    if (!op || typeof op !== 'object') continue;
    const target = op.op === 'upsert' ? op.el?.id : op.id;
    at = { op: op.op, id: target, was: b.elements.get(target), owner: b.owners.get(target) };
    if (touched !== null) follow(touched);
    touched = null;
    if (op.op !== 'discussion' && op.op !== 'timer') hiddenSet = null; // Diese beiden ändern keine Elemente
    if (!['upsert', 'tpatch', 'tstruct', 'delete'].includes(op.op)) areas = null;
    else if (op.el?.type === 'frame' || b.elements.get(op.op === 'upsert' ? op.el?.id : op.id)?.type === 'frame') touched = op.op === 'upsert' ? op.el?.id : op.id;
    if (!ELEMENT_OPS.has(op.op) && ++stateOps > MAX_STATE_OPS) {
      if (op.op === 'rename' || STATE_OPS.has(op.op)) revertSession({ op: op.op });
      blocked('tooMany');
      continue;
    }
    // Nachzügler: nur, was am Inhalt der Elemente entstand, und an Elementen mit Namen nichts, was sie zerstört (mildChange). Einstellungen
    // ändern geht danach nur noch mit Namen. Neue Browser fragt schon die Route (lateConflicts).
    const lateId = late() && ELEMENT_OPS.has(op.op) ? (op.op === 'upsert' ? op.el?.id : op.id) : null;
    const lateEl = lateId && !unknown.has(lateId) ? b.elements.get(lateId) : null;
    if (late() && (!ELEMENT_OPS.has(op.op) || lateRefusal(b, op, lateEl))) {
      if (lateId) revert(lateId);
      else if (op.op === 'rename' || STATE_OPS.has(op.op)) revertSession({ op: op.op });
      blocked('incognitoLate');
      continue;
    }
    if (lateEl && !lateEl.anon && b.lateFrom && !b.lateFrom.has(lateId)) b.lateFrom.set(lateId, lateEl);
    if (op.op === 'retro') stepRefused = false;
    else if (stepRefused && STEP_OPS.has(op.op)) {
      revertSession({ op: op.op }); // Den Grund nennt schon die Ablehnung davor
      continue;
    }
    if (isIncognito(b) && (!INCOGNITO_OPS.has(op.op) || (op.op === 'moderation' && !mod?.active))) {
      if (STATE_OPS.has(op.op)) revertSession({ op: op.op });
      stepRefused = op.op === 'retro' && op.action !== 'stop';
      blocked('incognito');
      continue;
    }
    // Beiträge: Alles außer eigenen Notizen endet hier, auch Sitzungsoperationen. Was unbekannt ist, ist verboten.
    if (notesOnly && !NOTE_OPS.has(op.op)) {
      if (validId(op.id) && b.elements.has(op.id) && !unknown.has(op.id)) revert(op.id);
      blocked('contributor');
      continue;
    }
    // Gesperrtes Bearbeiten (Moderation) bzw. für Teilnehmende gesperrte Elemente
    if (['upsert', 'delete', 'tpatch', 'tstruct'].includes(op.op)) {
      const id = op.op === 'upsert' ? op.el && op.el.id : op.id;
      if (!validId(id)) continue;
      if (editLocked) {
        revert(id);
        blocked('editLock');
        continue;
      }
      const prevEl = b.elements.get(id);
      // Inhalt eines verborgenen Bereichs: wie ein Element, das es nicht gibt. Nur ein ganzes Element unter dieser Kennung lehnt der Server ab, denn
      // annehmen kann er es nicht, und es still zu verwerfen verlöre die Arbeit der Person.
      if (unknown.has(id)) {
        if (op.op === 'upsert') {
          revert(id);
          blocked('concealed');
        }
        continue;
      }
      // Ebenso, was verborgen gelöscht wurde: Etwas Neues unter dieser Kennung verdrängte, was die Moderation zurückholen kann
      if (op.op === 'upsert' && !prevEl && !fac && !sender.recovers && b.hiddenGone?.has(id)) {
        revert(id);
        blocked('concealed');
        continue;
      }
      if (op.op === 'delete' && !prevEl && !fac) continue;
      // Privates anderer ist unveränderlich. Beurteilt wird ein ganzes Element hier wie unter einer unbekannten Kennung: Keiner der Gründe weiter unten
      // darf etwas über den Inhalt verraten. Bei Löschen, Tabellen- und Feldänderungen (patched) steckt der fremde Inhalt schon darin, dann gibt es gar keinen Grund.
      if (prevEl?.priv && String(prevEl.priv) !== uid) {
        revert(id);
        if (op.op === 'delete' && notesOnly) blocked('contributor');
        else if (op.op === 'upsert' && !op.patched) {
          const large = isBulky(op.el) || Limits.over(sanitizeElement(op.el) || {});
          if (notesOnly) blocked(large ? 'noteSize' : 'contributor');
          else if (large) blocked('tooLarge');
        }
        continue;
      }
      if (prevEl && prevEl.modLock && !fac) {
        revert(id);
        blocked('modLock');
        continue;
      }
      // Gesperrte Ebene: nichts darauf ändern, nichts hinein. Verbinder verschwinden mit dem Element, an dem sie hängen,
      // Wiederhergestelltes kommt dorthin zurück, wo es lag.
      const onLocked = !sender.recovers && (boardConfig.layerLocked(b.session, prevEl) || (op.op === 'upsert' && boardConfig.layerLocked(b.session, op.el)));
      const ends = onLocked && op.op === 'delete' && prevEl.type === 'connector' ? [prevEl.from?.id, prevEl.to?.id].filter((x) => x && gone.has(x)) : [];
      if (ends.length && !later.has(op)) {
        later.add(op);
        queue.push(op);
        continue;
      }
      if (onLocked && ends.every((x) => b.elements.has(x))) {
        revert(id);
        blocked('layerLock');
        continue;
      }
      // Verborgene Bereiche und ihr Inhalt sind für Teilnehmende unveränderlich; neue Elemente dürfen nicht hinein
      if (!fac && ((prevEl && prevEl.type === 'frame' && prevEl.concealed)
        || (op.op === 'upsert' && ConcealOps.inAreas(op.el, hiding()))
        || (op.op === 'tpatch' && op.props && prevEl && ConcealOps.inAreas({ ...prevEl, ...op.props }, hiding())))) {
        revert(id);
        blocked('concealed');
        continue;
      }
      // Wird gerade geprüft und ist dafür gesperrt. Was neu hinein soll, prüft der Fall upsert am bereinigten Element.
      if (reviewContent.held(b, prevEl)) {
        revert(id);
        blocked('reviewLock');
        continue;
      }
    }
    switch (op.op) {
      case 'upsert': {
        // Verdeckte Platzhalter (z. B. aus Rückgängig oder Kopien) dürfen nie gespeichert werden
        if (op.el && op.el.hidden) {
          if (validId(op.el.id)) revert(op.el.id);
          break;
        }
        // Feldwerte von falschem Typ: Der bisherige bleibt, statt mit dem ungültigen zu verschwinden
        const kept = op.el && validId(op.el.id) ? boardConfig.keepValues(op.el, b.elements.get(op.el.id)) : null;
        if (kept) revert(op.el.id);
        let el = sanitizeKnown(kept || op.el, b.elements.get(op.el?.id));
        if (!el) {
          if (op.el && validId(op.el.id)) revert(op.el.id);
          if (isBulky(op.el)) blocked(notesOnly ? 'noteSize' : 'tooLarge');
          break;
        }
        const prev = b.elements.get(el.id);
        remember(prev);
        if (!prev && el.type === 'card' && !b.trash.has(el.id) && !b.recentlyDeleted?.has(el.id) && !b.deletedMeta?.has(el.id)) fresh.add(el.id);
        if (!sender.recovers && tooLarge(b, el, prev, uid)) {
          revert(el.id);
          blocked(notesOnly ? 'noteSize' : 'tooLarge');
          break;
        }
        // Ganzer Stand einer Tabelle, die andere inzwischen umgebaut haben: Er brächte ihre Zeilen und Spalten zum Verschwinden
        if (prev?.type === 'table' && Number.isFinite(op.sb)) {
          const log = structLogFor(b.structLog?.get(el.id), sender.order), spent = { n: 0 }, over = tableWork > TABLE_WORK;
          const missed = over ? null : TableOps.unknownTo(log || [], sender.user.clientId, op.sb, log ? log.from : b.structFrom || 0, spent);
          tableWork += spent.n;
          if (!missed || missed.length) {
            const entry = { seq: b.opSeq + 1, by: sender.user.clientId, opId: null, whole: true, lost: true };
            keepStruct(b, el.id, entry);
            textNotes.push((seq) => (entry.seq = seq));
            lost.add(el.id);
            revert(el.id);
            blocked(over ? 'tooMany' : 'tableChanged');
            break;
          }
        }
        // Dateien: kein Wechsel der Elementart, und eine andere Datei nur, wenn die Person sie auf diesem Board verwenden darf. Sonst ließe
        // sich eine fremde Datei in einen privaten Beitrag hängen, den der Besitzer nicht sieht, und wäre für ihn nicht mehr zu löschen.
        if (prev && prev.type !== el.type && (prev.type === 'file' || el.type === 'file')) {
          revert(el.id);
          break;
        }
        // Dokumente ebenso: Der Inhalt kommt nie aus einer Änderung des Elements, sondern vom Server selbst (lib/doc-body.js)
        if (prev && prev.type !== el.type && (prev.type === 'doc' || el.type === 'doc')) {
          revert(el.id);
          break;
        }
        // Synchronisierte Kopien ebenso: Sonst ginge der Inhalt eines Elements still verloren
        if (prev && prev.type !== el.type && (prev.type === 'synced' || el.type === 'synced')) {
          revert(el.id);
          break;
        }
        if (el.type === 'synced' && !prev && (syncedCount ??= [...b.elements.values()].filter((e) => e.type === 'synced').length) + 1 > MAX_SYNCED) {
          revert(el.id);
          blocked('syncedLimit');
          break;
        }
        if (el.type === 'doc') {
          const given = op[docBody.BODY] || (sender.recovers && op.el.body ? docBody.rawBody(op.el.body) : null);
          const got = docBody.resolve(b, el, prev, {
            given, found: sender.docs, empty: op.el.docLen === 0, sees, seesGone: (x) => docBody.seesGone(x, uid, fac),
          });
          if (got.refused) {
            revert(el.id);
            blocked(got.refused);
            break;
          }
          // Vorschau, Länge und Stand bildet der Server: Der Absender braucht sie, wenn er sie nicht schon richtig hat
          const shape = docBody.attach(el, got.body, b.id);
          if (!prev || ['excerpt', 'docLen', 'docRev', 'docRef'].some((k) => op.el[k] !== shape[k])) revert(el.id);
          el = shape;
        }
        const attached = attach(el, prev, sender, (id) => mayUseFile(b, el, id, sender, filesOn, sees));
        if (attached) revert(el.id);
        if (attached === 'cardFiles') blocked('cardFiles');
        if (el.fileId && el.fileId !== prev?.fileId && !mayUseFile(b, el, el.fileId, sender, filesOn, sees)) {
          revert(el.id);
          if (prev) break;
          delete el.fileId;
          delete el.preview;
        }
        if (notesOnly) {
          const refusal = noteRefusal(b, el, prev, uid, sender.noteLimit ?? 0);
          if (refusal) {
            revert(el.id);
            blocked(refusal);
            break;
          }
          const given = el.runs || [];
          el = noteFields(el, prev);
          // Entfallene Links (etwa nach Rückgängig) stünden sonst beim Absender weiter im Text
          if (given.some((r) => r.l && !(el.runs || []).some((o) => o.l === r.l))) revert(el.id);
        }
        // Sperren gelten für das, was gespeichert wird: Die Prüfung vor dem Bereinigen sah das Element, wie es ankam
        const shut = !fac && ConcealOps.inAreas(el, hiding()) ? 'concealed' : !sender.recovers && boardConfig.layerLocked(b.session, el) ? 'layerLock' : null;
        if (shut) {
          revert(el.id);
          blocked(shut);
          break;
        }
        // Neu in einen Bereich, der gerade geprüft wird: am bereinigten Element geprüft, denn das wird gespeichert
        if (reviewContent.held(b, el)) {
          revert(el.id);
          blocked('reviewLock');
          break;
        }
        // Nur Moderierende dürfen Elemente für Teilnehmende sperren oder entsperren und Bereiche verbergen
        if (!fac) {
          // Wiederhergestelltes bringt seine Sperre aus der Aufbewahrung mit
          if ((prev && prev.modLock) || (sender.recovers && op.el.modLock)) el.modLock = true;
          else delete el.modLock;
          delete el.concealed;
        }
        if (el.type !== 'frame') delete el.concealed;
        // Klebepunkt an etwas, das die Person nicht sieht: Er haftet dort nicht. Gibt es das Ziel gar nicht, geschieht dasselbe, die Antwort verrät also nichts.
        if (el.glue && el.anchor && !fac) {
          const at = b.elements.get(el.anchor.id);
          if (at ? !sees(at) : !arriving.has(el.anchor.id)) {
            delete el.anchor;
            revert(el.id);
          }
        }
        // Reaktionen ändern sich nur über die Reaktions-Operation
        const shown = JSON.stringify(el.reactions);
        if (prev && prev.reactions) el.reactions = prev.reactions;
        else delete el.reactions;
        // Eine Art ohne Reaktionen (Frame): Niemand sähe sie oder könnte die eigene zurücknehmen. Macht jemand das Umwandeln rückgängig, kommen sie wieder.
        if (prev && prev.type !== el.type) {
          if (!retro.REACT_TYPES.has(el.type)) {
            if (el.reactions) remembered(b, 'reactionsAside', el.id, el.reactions);
            delete el.reactions;
          } else if (!retro.REACT_TYPES.has(prev.type) && b.reactionsAside?.has(el.id)) {
            el.reactions = b.reactionsAside.get(el.id);
            b.reactionsAside.delete(el.id);
          }
          if (JSON.stringify(el.reactions) !== shown) revert(el.id);
        }
        // Anonym gesammelt: Autorschaft bleibt dauerhaft verborgen – auch wenn ein gelöschter Beitrag per Rückgängig
        // zurückkommt (dann bringt der Browser den alten Stand mit, evtl. samt Namen)
        if ((prev && prev.anon) || (!prev && b.anonDeleted && b.anonDeleted.has(el.id))) el.anon = true;
        else delete el.anon; // Anonym wird nur, was im anonymen privaten Modus oder im Inkognito-Modus entsteht (siehe unten)
        // Der Name kommt vom Server: Sonst ließe sich ein Beitrag einer anderen Person unterschieben.
        // Kommt ein gelöschtes Element zurück, bleibt es das der ursprünglichen Person.
        const gone = prev ? undefined : b.deletedMeta?.get(el.id), wasAnon = !!el.anon;
        if (wasAnon && !prev) marked.add(el.id);
        if (prev) {
          if (prev.author !== undefined) el.author = prev.author;
          else delete el.author;
        } else if (gone) {
          if (gone.author !== undefined) el.author = gone.author;
          else delete el.author;
          if (gone.reactions) el.reactions = gone.reactions;
          b.deletedMeta.delete(el.id);
        } else {
          if (el.author !== undefined) el.author = sender.user.name;
          // Dauerhaft, auch nach dem Ende des Modus. Der Browser der Person erfährt es mit der Antwort.
          if (nameless() && !b.recentlyDeleted.has(el.id)) {
            el.anon = true;
            marked.add(el.id);
            // Stiftdruck hat nicht jedes Gerät: Er verriete, wer mit einem solchen Stift da ist
            if (el.type === 'pen' && el.points.some((p) => p.length > 2)) {
              el.points = el.points.map((p) => p.slice(0, 2));
              revert(el.id);
            }
          }
        }
        if (el.anon) delete el.author;
        // Ob Kommentierende einen Sticker weiterschalten dürfen, entscheidet während einer Moderation nur sie
        if (el.tapAll !== prev?.tapAll && mod && mod.active && !fac) {
          if (prev?.tapAll) el.tapAll = true;
          else delete el.tapAll;
          revert(el.id);
        }
        // Kommentar-Threads ändern sich nur über Kommentar-Operationen (Autorschaft, Benachrichtigungen);
        // ein Upsert verschiebt lediglich den Kommentar und kann alte Stände nicht zurückschreiben.
        // Neue Kommentare oder ein Typwechsel von/zu „comment“ per Upsert sind nicht erlaubt – außer beim
        // Rückgängigmachen einer Löschung: dann wird der gespeicherte Serverstand wiederhergestellt.
        if ((el.type === 'comment') !== (!!prev && prev.type === 'comment') && (prev || el.type === 'comment')) {
          const saved = !prev && el.type === 'comment' && b.deletedComments && b.deletedComments.get(el.id);
          if (!saved) {
            revert(el.id);
            break;
          }
          el = { ...saved, x: el.x, y: el.y };
          b.deletedComments.delete(el.id);
        } else if (prev && prev.type === 'comment') {
          const { anchor, groupId } = el;
          el = { ...prev, x: el.x, y: el.y, z: el.z, ...(el.groupId !== undefined ? { groupId: el.groupId } : {}), ...(fac ? { modLock: el.modLock } : {}), locked: el.locked };
          if (el.modLock === undefined) delete el.modLock;
          if (!el.locked) delete el.locked;
          if (anchor) el.anchor = anchor;
          else delete el.anchor;
          if (groupId === undefined) delete el.groupId;
        }
        const pm = b.session.privateMode; // wie er an dieser Stelle des Pakets gilt: Es kann ihn selbst starten, umstellen oder beenden
        if (prev && prev.priv) {
          // Private Elemente anderer sind bis zum Aufdecken unveränderlich
          if (String(prev.priv) !== uid) {
            revert(el.id);
            break;
          }
          // Private Beiträge bleiben bei den Arten, die der private Modus kennt: Ein Frame daraus zeigte sich an Stellen, die das nicht erwarten
          if (!PRIVATE_TYPES.has(el.type)) {
            revert(el.id);
            break;
          }
          el.priv = prev.priv;
          el.privName = prev.privName;
        } else if (pm && pm.active && PRIVATE_TYPES.has(el.type)
          && (prev ? CONTENT_FIELDS[prev.type] && CONTENT_FIELDS[el.type] && blank(prev) && !blank(el) : !b.recentlyDeleted.has(el.id))) {
          // Neue Elemente und erstmals beschriebene leere – nicht per Rückgängig wiederhergestellte
          el.priv = uid;
          el.privName = pm.anonymous ? '' : sender.user.name;
          if (pm.anonymous) {
            el.anon = true;
            delete el.author;
          }
        }
        // Der Absender braucht den geprüften Stand: Wer gleichzeitig die Gegenrichtung einträgt, sieht sonst etwas anderes als alle anderen
        if (checkBlockers(b, el, prev, gone, sees, chainsOf)) revert(el.id);
        chainsOf.add(el);
        if (keepTicket(b, el, prev, gone, tickets)) revert(el.id);
        // Der Grund geht nur an die Person selbst, und erst hier: Bis hierher kommt nur, wer die Karte ändern darf
        const odd = sender.recovers ? null : boardConfig.limits(el, prev || gone?.odd);
        const misfit = boardConfig.fit(b.session, el, prev, !!(gone || sender.recovers));
        if (odd || misfit) revert(el.id);
        if (misfit) because('cardField');
        if (odd === 'cardDate') because('cardDate');
        if (misfit) reply.refused = 'cardField';
        else if (odd === 'cardDate') reply.refused = reply.refused || odd;
        el = tidy(el);
        if (el.concealed || prev?.concealed) veiled();
        if (veiling) noteHidden(prev);
        if (el.concealed) {
          veils.push(el);
          veiling = true;
        }
        b.elements.set(el.id, el);
        if (el.anon && !wasAnon) unnamed.add(el.id);
        if (!prev && b.hiddenGone?.has(el.id)) covered.add(el.id);
        noteHidden(el);
        tickets.change(prev, el);
        filesOn.change(prev, el);
        b.dirty.add(el.id);
        if (prev?.anon) anonGoneFiles.push(prev);
        for (const id of fileIdsOf(prev)) if (!showsFile(el, id)) remembered(b, 'detachedFiles', `${el.id}|${id}`, { files: [id], ...removedAs(ownPriv(prev) ? { priv: uid } : prev, wasHidden(prev), uid) });
        for (const id of fileIdsOf(el)) b.detachedFiles?.delete(`${el.id}|${id}`);
        const taken = fileIdsOf(el).filter((id) => !showsFile(prev, id));
        if (taken.length) gained.push([el.id, taken]);
        if (prev?.type === 'card' && el.type !== 'card') leaveEstimation(el.id);
        b.deleted.delete(el.id);
        if (!prev) {
          if (syncedCount !== null && el.type === 'synced') syncedCount++;
          // Kommt eine gelöschte Notiz zurück, bleibt sie die des Gastes, wer auch immer sie zurückholt
          const owner = notesOnly ? uid : el.type === 'sticky' ? b.ownerGone?.get(el.id) : null;
          if (owner) b.owners.set(el.id, owner);
          b.ownerGone?.delete(el.id);
        }
        if (!prev && voting.giveBack(b, el.id)) personal.push({ op: 'voting', voting: b.session.voting });
        carryPrivate(b, prev, el, uid, all, others);
        // Eingaben gehen auch an den Absender: Für ihn ist das die Bestätigung, an der richtigen Stelle im Live-Stream
        if (op.edits) {
          op.applied = true;
          all.push({ op: 'upsert', el, edits: op.edits });
        } else if (op.carried) all.push({ op: 'upsert', el });
        else out.push({ op: 'upsert', el, ...(prev && !prev.priv && !hiddenBefore.has(el.id) ? { base: start.get(el.id) } : {}) });
        // Struktur als ganzer Stand geändert (Rückgängig): Ist es ein einzelner Umbau, zählt er auch so. Sonst gilt alles von davor als unbekannt.
        // Vollständig geschickt (gelöscht und zurückgeholt), kann auch bei gleicher Größe jede Zeile eine andere sein.
        const both = prev?.type === 'table' && el.type === 'table', resized = both && (prev.rows !== el.rows || prev.cols !== el.cols);
        if (resized || (both && !op.patched)) {
          const same = !resized && JSON.stringify(prev.cells) === JSON.stringify(el.cells);
          // Auch bei zufällig gleichem Inhalt vermerken: Was der Absender danach schickt, rechnet mit seinem Stand (full), für andere ändert sich nichts
          const s = same ? { axis: 0, gone: [] } : resized ? TableOps.between(prev, el) : null;
          const entry = { seq: b.opSeq + 1, by: sender.user.clientId, opId: null, full: true, ...(s ? { s, own: s } : { whole: true }) };
          keepStruct(b, el.id, entry);
          textNotes.push((seq) => {
            entry.seq = seq;
            if (!same) textLog(b).moveCells(el.id, seq, (r, c) => (s ? TableOps.mapCell(TableOps.asOne(s), r, c) : null));
          });
          if (!same) reshaped(el.id, s);
        } else if (!prev && el.type === 'table' && b.structLog?.has(el.id)) {
          // Von jemandem gelöscht und hier zurückgeholt: Auch dann rechnet alles, was der Absender danach schickt, mit seinem Stand
          const entry = { seq: b.opSeq + 1, by: sender.user.clientId, opId: null, full: true, whole: true };
          keepStruct(b, el.id, entry);
          textNotes.push((seq) => (entry.seq = seq));
        }
        if (prev || op.edits) for (const f of TEXT_FIELDS) noteText(docKey(el.id, f), prev?.[f], el[f], (op.edits || []).find((e) => e.f === f));
        // Andere Art, anderes Textfeld: Schritte von vorher passen nicht mehr. Wer noch mit einem alten Stand schreibt, gleicht sich am ganzen Text ab.
        if (prev && prev.type !== el.type) {
          for (const f of TEXT_FIELDS) if (TEXT_TYPES[f].includes(prev.type) !== TEXT_TYPES[f].includes(el.type)) textNotes.push((seq) => textLog(b).renew(docKey(el.id, f), seq));
        }
        if ((el.type !== 'comment' && el.type !== 'pen') || !prev || prev.type !== el.type) {
          // Beim Wiederherstellen ein Eintrag für das Element, keiner für mitgekommene Verbinder
          const kind = prev ? 'changed' : !sender.recovers ? 'created' : sender.recovers === el.id ? 'recovered' : null;
          if (!prev && fac) {
            b.hiddenGone?.delete(el.id);
            if (b.sealedReviews?.has(el.id) || b.trash.has(el.id) || b.recentlyDeleted.has(el.id)) {
              reopening.push(el.id);
            }
          }
          activity.record(b.id, actorFor(el), kind, el, ConcealOps.isConcealed(el, b.elements, hiding(), chains) ? { label: '' } : {});
        }
        // Privat-Kennzeichen erhält der Absender per Antwort (keine verspätete Kopie, die neuere Eingaben überschreibt)
        if (el.priv) marked.add(el.id);
        break;
      }
      // Tabellen: einzelne Zellen/Formate (tpatch) bzw. Zeilen/Spalten (tstruct) auf den aktuellen Stand anwenden –
      // so gehen gleichzeitige Änderungen verschiedener Personen an verschiedenen Zellen nicht verloren
      case 'tpatch':
      case 'tstruct': {
        if (!validId(op.id)) break;
        const prev = b.elements.get(op.id);
        if (!prev || prev.type !== 'table' || (op.op === 'tstruct' && !STRUCT_ACTIONS.has(op.action))) break;
        const size = TableOps.size(prev), spent = { chars: 0 };
        // Umbauten anderer, die der Absender beim Ändern noch nicht kannte
        const structLog = structLogFor(b.structLog?.get(op.id), sender.order);
        const over = tableWork > TABLE_WORK, looked = { n: 0 };
        const unknownTo = Number.isFinite(op.sb) && !over ? TableOps.unknownTo(structLog || [], sender.user.clientId, op.sb, structLog ? structLog.from : b.structFrom || 0, looked) : [];
        const later = (unknownTo || []).flatMap(TableOps.structs);
        // Aus einem eigenen Umbau wird nichts: Was der Absender danach geschickt hat, rechnet noch mit ihm
        const sent = op, opId = typeof op.opId === 'string' && op.opId.length <= 64 ? op.opId : null;
        const noted = (s) => {
          // Nur die geprüfte Fassung: Rohe Angaben des Browsers können beliebig groß sein
          const entry = { seq: b.opSeq + 1, by: sender.user.clientId, opId, s, own: TableOps.lines(sent), ...(Number.isFinite(sent.sb) ? { sb: sent.sb } : {}) };
          textNotes.push((seq) => {
            entry.seq = seq;
            if (s) textLog(b).moveCells(sent.id, seq, (r, c) => TableOps.mapCell(TableOps.asOne(s), r, c));
          });
          // Gleich vermerken, nicht erst am Ende: Spätere Änderungen in diesem Paket gehen schon von diesem Umbau aus
          keepStruct(b, sent.id, entry);
          if (s) reshaped(sent.id, s);
          return entry;
        };
        const dropped = () => op.op === 'tstruct' && noted(null);
        // Formeln anzupassen kostet je Zeichen: beim Umbau in der ganzen Tabelle, sonst in dem, was an eine neue Stelle rückt
        const texts = (list) => (Array.isArray(list) ? list.map((e) => (Array.isArray(e) ? e[2] : null)) : []);
        const formulas = over ? 0 : op.op === 'tstruct' ? (prev.cells || []).reduce((n, row) => n + (Array.isArray(row) ? TableOps.formulaChars(row) : 0), 0)
          : later.length && later.length * (TableOps.formulaChars(texts(op.cells)) + TableOps.formulaChars(texts(op.was)));
        if ((tableWork += TableOps.OP_COST + size.rows * size.cols + (op.action === 'orderRows' && op.order ? op.order.length : 0) + formulas + looked.n) > TABLE_WORK) {
          dropped();
          revert(op.id);
          blocked('tooMany');
          break;
        }
        remember(prev);
        if (prev.priv && String(prev.priv) !== uid) {
          revert(op.id);
          break;
        }
        // Wiederholung nach verlorener Antwort: nicht doppelt ausführen, sondern den gültigen Stand zurückgeben.
        // Sonst träfe sie, wenn inzwischen eine Zeile dazukam, sogar die falsche Stelle.
        if (typeof op.opId === 'string' && b.tableSeen.has(`${uid}|${op.opId}`)) {
          built.add(op.opId);
          revert(op.id);
          break;
        }
        if (op.action === 'orderRows' && !op.order) {
          dropped();
          revert(op.id);
          break;
        }
        // Wohin die Änderung gehört, lässt sich nicht mehr sagen: lieber nichts als die falsche Zelle
        if (!unknownTo) {
          revert(op.id);
          blocked('tableChanged');
          break;
        }
        // Zelländerung auf einer älteren Struktur (jemand hat eben eine Zeile oder Spalte geändert): an die neue Stelle rechnen.
        // Eigene Strukturänderungen hat der Browser schon berücksichtigt, und wer die Zelle gelöscht hat, gewinnt.
        if (later.length) {
          revert(op.id); // Absender bekommt den gültigen Stand, sein Browser hatte die alte Stelle
        }
        let own = null;
        if (op.op === 'tstruct') {
          own = TableOps.lines(op);
          for (const s of unknownTo) own = TableOps.cross(s, own)[1];
          if (!own.gone && !own.order) own.at = Math.min(own.at, own.axis ? size.cols : size.rows); // wie applyStruct
          // Schon alles weg oder alles schon in dieser Folge
          else if (!(own.gone || own.order).length) {
            noted(own);
            if (opId) built.add(opId);
            break;
          }
          // Verstreute Zeilen gehen einzeln
          if ((tableWork += (TableOps.structs(own).length - 1) * (size.rows * size.cols + formulas)) > TABLE_WORK) {
            dropped();
            revert(op.id);
            blocked('tooMany');
            break;
          }
          op = { ...op, ...TableOps.asOne(own) };
        } else op = TableOps.relocatePatch(op, later);
        const raw = op.op === 'tpatch'
          ? TableOps.applyPatch(prev, { cells: op.cells, styles: op.styles, defs: op.defs, props: op.props })
          : TableOps.applyStruct(prev, { action: op.action, at: op.at, count: op.count, size: op.size, gone: op.gone, order: op.order });
        // Zellen verbinden: nur, wenn der Bereich noch so aussieht wie beim Absender
        if (op.op === 'tpatch' && op.was && !TableOps.mergeFits(prev, raw, op.was)) {
          revert(op.id);
          blocked('mergeCells');
          break;
        }
        const el = raw && tidy(sanitizeTable(raw, prev, spent));
        tableWork += Math.ceil(spent.chars / TableOps.CHARS_PER_CELL);
        if (!el) {
          if (halve(op)) break;
          dropped();
          revert(op.id);
          if (spent.bulky) blocked('tooLarge');
          else if (!raw) blocked('tableChanged'); // passt nicht mehr hinein, etwa weil andere sie inzwischen gefüllt haben
          break;
        }
        if (tooLarge(b, el, prev, uid)) {
          if (halve(op)) break;
          dropped();
          revert(op.id);
          blocked('tooLarge');
          break;
        }
        if (reviewContent.held(b, el)) {
          dropped();
          revert(op.id);
          blocked('reviewLock');
          break;
        }
        if (prev.priv) Object.assign(el, { priv: prev.priv, privName: prev.privName });
        for (const { opId } of op[PARTS] || [op]) {
          if (typeof opId !== 'string' || opId.length > 64) continue;
          b.tableSeen.add(`${uid}|${opId}`);
          if (b.tableSeen.size > 2000) b.tableSeen.delete(b.tableSeen.values().next().value);
        }
        b.elements.set(el.id, el);
        noteHidden(el);
        b.dirty.add(el.id);
        activity.record(b.id, actorFor(el), 'changed', el, hiddenBefore.has(el.id) ? { label: '' } : {});
        if (op.edits) op.applied = true;
        let entry = null;
        if (op.op === 'tstruct') {
          entry = noted(own);
          if (opId) built.add(opId);
        }
        else {
          for (const hit of Array.isArray(op.cells) ? op.cells : []) {
            if (!Array.isArray(hit)) continue;
            const [r, c] = hit;
            noteText(docKey(el.id, null, [r, c]), prev.cells?.[r]?.[c], el.cells?.[r]?.[c], op.edits?.find((e) => e.c[0] === r && e.c[1] === c));
          }
        }
        if (el.priv) (op.edits ? all : out).push({ op: 'upsert', el, ...(op.edits ? { edits: op.edits } : {}) }); // private Tabellen nur als (geschwärzte) Gesamtfassung verteilen
        else if (op.op === 'tpatch') {
          // an alle – auch an den Absender, damit alle Änderungen in derselben Reihenfolge ankommen
          // Eingaben mit dem gespeicherten Text: Er kann gekürzt sein
          // Feldtypen in geprüfter Fassung und je Spalte einmal: Ein kurzer Eintrag darf keine lange Angabe vervielfachen
          const cols = Array.isArray(op.defs) ? [...new Set(op.defs.slice(0, 1000).map((e) => Array.isArray(e) && e[0]).filter((c) => Number.isInteger(c) && c >= 0 && c < TableOps.size(el).cols))] : [];
          all.push({ op: 'tpatch', id: el.id, ...(cols.length ? { defs: cols.map((c) => [c, el.colDefs?.[c] ?? null]) } : {}), ...tableChange(el, op), ...(op.edits ? { edits: op.edits } : {}) });
        } else for (const one of TableOps.structs(own)) out.push({ op: 'tstruct', id: el.id, ...one, size: op.size });
        break;
      }
      case 'privateMode': {
        if (reserved) {
          revertSession({ op: 'privateMode', privateMode: b.session.privateMode || null });
          blocked(reservedWhy);
          break;
        }
        if (privateHeld()) {
          revertSession({ op: 'privateMode', privateMode: b.session.privateMode });
          blocked('privateMode');
          break;
        }
        if (op.active) {
          b.session.privateMode = { active: true, by: sender.user.name, byId: uid, startedAt: Date.now(), anonymous: !!op.anonymous };
          all.push({ op: 'privateMode', privateMode: b.session.privateMode });
          // Wechsel auf anonym: Bereits verdeckte Beiträge verlieren ihre Namen ebenfalls
          if (op.anonymous) {
            for (const el of b.elements.values()) {
              if (!el.priv || el.anon) continue;
              // Ersetzen statt ändern: Prüfsummen hängen am Objekt, und ein laufendes Speichern hält noch das bisherige
              const { author, ...rest } = el;
              const next = { ...rest, anon: true, privName: '' };
              b.elements.set(el.id, next);
              unnamed.add(el.id);
              b.dirty.add(el.id);
              all.push({ op: 'upsert', el: next });
            }
          }
        } else {
          b.session.privateMode = null;
          b.recentlyDeleted.clear();
          all.push({ op: 'privateMode', privateMode: null });
          // Aufdecken: alle privaten Elemente werden für alle sichtbar
          let revealed = 0;
          for (const el of b.elements.values()) {
            if (!el.priv) continue;
            uncover(el);
            revealed++;
          }
          if (revealed) activity.record(b.id, actorNow(), 'revealed', null, { count: revealed, label: '' });
        }
        b.metaDirty = true;
        break;
      }
      // Eigene private Beiträge schon jetzt zeigen, der Modus läuft weiter. Nur wem sie gehören, darf das, auch nicht Besitzer oder Moderation.
      case 'reveal': {
        const mine = [...new Set(Array.isArray(op.ids) ? op.ids.slice(0, MAX_REVEAL) : [])].map((id) => (validId(id) ? b.elements.get(id) : null)).filter((el) => el?.priv && String(el.priv) === uid);
        if (!mine.length) break;
        if (editLocked) {
          blocked('editLock');
          break;
        }
        for (const el of mine) {
          const open = uncover(el);
          activity.record(b.id, actorFor(open), 'changed', open, hiddenBefore.has(el.id) ? { label: '' } : {});
        }
        break;
      }
      case 'estimation': {
        if (reserved) {
          revertSession({ op: 'estimation', estimation: redactEstimation(b.session.estimation || null, uid) });
          blocked(reservedWhy);
          break;
        }
        const cur = b.session.estimation;
        // Ein Doppelklick oder eine zweite Person meint die Karte, die sie vor sich hatte, nicht schon die nächste
        if (op.round !== undefined && op.round !== cur?.id) break;
        // Verborgene Karten kennen Teilnehmende nicht: wie eine, die es nicht gibt. Der Titel bleibt auch sonst geheim.
        if (op.action === 'start' && validId(op.elId) && b.elements.has(op.elId) && !unknown.has(op.elId)) {
          const card = b.elements.get(op.elId);
          b.session.estimation = {
            // Titel einer privaten Karte nicht verraten, zu verborgenen siehe unten nach allen Operationen
            id: Date.now(), elId: op.elId, title: card.priv ? '' : String(card.title || '').slice(0, 200), deck: typeof op.deck === 'string' && Object.hasOwn(DECKS, op.deck) ? op.deck : 'fib',
            by: sender.user.name, revealed: false, votes: {},
            // Weitere Karten dieser Runde; done zählt die schon erledigten für die Fortschrittsanzeige
            ...(Array.isArray(op.queue) ? { queue: [...new Set(op.queue)].slice(0, MAX_ESTIMATION_QUEUE).filter((id) => id !== op.elId && estimable(b, id, uid, sender.role)), done: 0 } : {}),
          };
        } else if (cur && op.action === 'next') b.session.estimation = nextEstimation(b, cur);
        else if (cur && op.action === 'reveal') cur.revealed = true;
        else if (cur && op.action === 'reset') b.session.estimation = { ...cur, id: Math.max(Date.now(), cur.id + 1), revealed: false, votes: {} };
        else if (op.action === 'close') b.session.estimation = null;
        else break;
        b.metaDirty = true;
        all.push({ op: 'estimation', estimation: b.session.estimation });
        break;
      }
      case 'delete':
        if (validId(op.id)) {
          let prev = b.elements.get(op.id);
          if (prev && ownPriv(prev)) prev = { ...prev, priv: uid };
          const hidden = !!prev && wasHidden(prev);
          if (hidden ? !hiddenBefore.has(op.id) : uncovered.has(op.id)) unseen.push(op.id);
          if (notesOnly && !prev) break;
          // Vor der Regel für private Elemente: Der Gast muss die Ablehnung auch dort erfahren
          if (notesOnly && !mayChangeNote(b, prev, uid)) {
            revert(op.id);
            blocked('contributor');
            break;
          }
          if (prev && prev.priv && String(prev.priv) !== uid) {
            revert(op.id);
            break;
          }
          remember(prev);
          // Vor dem Vergessen des Eigentums; private Elemente werden nicht aufbewahrt
          if (prev) {
            const concealed = hidden || !!prev.concealed;
            const attached = prev.type === 'connector' && [prev.from?.id, prev.to?.id].some((id) => id && (gone.has(id) || !b.elements.has(id)));
            docBody.remember(b, prev, concealed);
            if (concealed && !prev.priv) {
              (b.hiddenGone = b.hiddenGone || new Set()).add(op.id);
              if (fileIdsOf(prev).length || prev.type === 'card') coveredGone.push(prev);
            }
            b.trash.set(op.id, prev.priv ? null : { el: prev, owner: b.owners.get(op.id), concealed, attached, by: prev.anon || nameless() ? null : uid, at: now });
          }
          if (b.owners.has(op.id)) {
            if (!b.ownerGone) b.ownerGone = new Map();
            b.ownerGone.set(op.id, b.owners.get(op.id));
            if (b.ownerGone.size > 5000) b.ownerGone.delete(b.ownerGone.keys().next().value);
            b.owners.delete(op.id);
          }
          const odd = prev && boardConfig.oddValues(prev);
          if (prev && (prev.author !== undefined || prev.reactions || prev.blockedBy || fileIdsOf(prev).length || prev.ext || odd)) {
            if (!b.deletedMeta) b.deletedMeta = new Map();
            b.deletedMeta.set(op.id, { author: prev.author, reactions: prev.reactions, blockedBy: prev.blockedBy, ...(fileIdsOf(prev).length ? { files: fileIdsOf(prev), ...removedAs(prev, hidden, uid) } : {}), ...(prev.ext ? { ext: prev.ext } : {}), ...(odd ? { odd } : {}) });
            if (b.deletedMeta.size > 5000) b.deletedMeta.delete(b.deletedMeta.keys().next().value);
          }
          textNotes.push((seq) => {
            textLog(b).drop(op.id, seq);
          });
          // Kommt sie zurück, dann vielleicht in einem anderen Stand: Was sich auf den alten bezieht, gilt nicht mehr
          if (prev?.type === 'table') {
            const entry = { seq: b.opSeq + 1, by: sender.user.clientId, opId: null, full: true, whole: true };
            keepStruct(b, op.id, entry);
            textNotes.push((seq) => (entry.seq = seq));
          }
          keepSize(b, prev);
          b.elements.delete(op.id);
          if (prev) dropped.set(op.id, prev);
          tickets.change(prev, null);
          filesOn.change(prev, null);
          b.deleted.add(op.id);
          b.dirty.delete(op.id);
          // Private Beiträge bleiben beim Rückgängigmachen privat; nur zuvor öffentliche nicht
          if (prev && !prev.priv) b.recentlyDeleted.add(op.id);
          if (prev && prev.anon) {
            if (!b.anonDeleted) b.anonDeleted = new Set();
            b.anonDeleted.add(op.id);
            // Dauerhaft: Auch nach einem Update darf Rückgängig keinen Namen an einen anonymen Beitrag hängen
            anonGone.push(op.id);
            anonGoneFiles.push(prev);
            if (b.anonDeleted.size > 5000) b.anonDeleted.delete(b.anonDeleted.values().next().value);
          }
          if (prev && prev.type === 'comment') {
            if (!b.deletedComments) b.deletedComments = new Map();
            b.deletedComments.set(op.id, prev);
            if (b.deletedComments.size > 500) b.deletedComments.delete(b.deletedComments.keys().next().value);
          }
          if (prev && !prev.priv) activity.record(b.id, actorFor(prev), 'deleted', prev, hidden ? { label: '' } : {});
          voting.forget(b, op.id);
          leaveEstimation(op.id);
          out.push({ op: 'delete', id: op.id });
        }
        break;
      case 'rename':
        if (editLocked) {
          revertSession({ op: 'rename', name: b.name });
          blocked('editLock');
          break;
        }
        all.push({ op: 'rename', name: b.name }); // perKind zeigt den Namen, der am Ende gilt
        if ([b.name, ''].includes(boardName(op.name))) break;
        b.name = boardName(op.name);
        b.metaDirty = true;
        activity.record(b.id, actorNow(), 'renamed', null, { label: b.name });
        break;
      case 'startView': {
        const cur = b.session.startView || null;
        const next = cleanStartView(b, op.startView);
        // null entfernt sie; ungültige Angaben ändern nichts
        // Womit sich das Board für alle bei jedem Öffnen zeigt, legt nur fest, wer es verwaltet. Bearbeitende können es auch nicht aufheben.
        const mine = sender.role === 'owner' || !(fixedStart(op.startView) || fixedStart(cur));
        if (!canEdit(sender.role) || editLocked || !mine || (op.startView !== null && !next)) {
          revertSession({ op: 'startView', startView: cur });
          if (editLocked) blocked('editLock');
          break;
        }
        b.session.startView = next;
        b.metaDirty = true;
        all.push({ op: 'startView', startView: next });
        break;
      }
      // Hintergrundfarbe des Boards für alle, null entfernt sie
      case 'background': {
        const next = boardConfig.cleanBackground(op.background);
        if (!canEdit(sender.role) || editLocked || (op.background !== null && !next)) {
          revertSession({ op: 'background', background: b.session.background || null });
          if (editLocked) blocked('editLock');
          break;
        }
        b.session.background = next;
        b.metaDirty = true;
        all.push({ op: 'background', background: next });
        break;
      }
      // Reaktionen mehrerer Elemente entfernen, alle oder keine. Eine Ablehnung nennt keine Elemente: Der Browser hat noch nichts geändert.
      case 'clearReactions': {
        const ids = Array.isArray(op.ids) ? [...new Set(op.ids.slice(0, MAX_CLEAR))].filter(validId) : [];
        // Was die Person nicht sieht, zählt wie nicht vorhanden: Eine Meldung verriete, dass es das gibt
        const els = ids.map((id) => b.elements.get(id)).filter((el) => el && canSeeElement(b, el, uid, sender.role));
        const why = !canEdit(sender.role) ? 'contributor' : editLocked ? 'editLock'
          : els.some((el) => el.modLock && !fac) ? 'modLock' : els.some((el) => boardConfig.layerLocked(b.session, el)) ? 'layerLock' : null;
        if (why) {
          blocked(why);
          break;
        }
        for (const el of els) {
          if (!el.reactions) continue;
          remember(el);
          const { reactions, ...rest } = el;
          b.elements.set(el.id, rest);
          b.dirty.add(el.id);
          all.push({ op: 'upsert', el: rest, fields: ['reactions'] });
        }
        break;
      }
      // Kartenfelder und Ebenen: Eintrag für Eintrag, damit gleichzeitige Änderungen sich nicht überschreiben
      case 'cardFields':
      case 'layers': {
        const cur = b.session[op.op] || [];
        const drops = op.op === 'cardFields' && op.action === 'remove';
        const next = canEdit(sender.role) && !editLocked ? boardConfig.change(op.op, cur, op) : null;
        if (next && drops && !mayDropField(b, fac)) {
          revertSession({ op: op.op, [op.op]: cur });
          blocked('dropField');
          break;
        }
        if (next && drops && reviewKeepsField(b, op.id, uid)) {
          revertSession({ op: op.op, [op.op]: cur });
          blocked('dropFieldReview');
          break;
        }
        if (!next) {
          revertSession({ op: op.op, [op.op]: cur });
          if (editLocked) blocked('editLock');
          break;
        }
        b.session[op.op] = next;
        b.metaDirty = true;
        all.push({ op: op.op, [op.op]: next });
        // Mit dem Feld gehen seine Werte: Sonst fände sie die Suche weiter. Browser entfernen sie selbst, sobald das Feld fehlt.
        if (drops) {
          activity.record(b.id, actorNow(), 'fieldRemoved', null, { label: cur.find((x) => x.id === op.id).name });
          for (const el of b.elements.values()) {
            if (el.type !== 'card' || el[op.id] === undefined) continue;
            const { [op.id]: value, ...rest } = el;
            b.elements.set(el.id, rest);
            b.dirty.add(el.id);
          }
        }
        break;
      }
      // Labels für Kommentare: Ob es welche gibt und wie sie heißen, legt der Besitzer fest. Wer ein Label setzen darf, prüft lib/comments.js.
      case 'commentLabels': {
        const cur = b.session.commentLabels || [];
        const next = sender.role === 'owner' ? boardConfig.change('commentLabels', cur, op) : null;
        if (!next) {
          revertSession({ op: 'commentLabels', commentLabels: cur });
          if (sender.role !== 'owner') blocked('ownerOnly');
          break;
        }
        b.session.commentLabels = next;
        b.metaDirty = true;
        all.push({ op: 'commentLabels', commentLabels: next });
        if (op.action !== 'remove') break;
        for (const el of b.elements.values()) {
          if (el.labelId !== op.id) continue;
          const { labelId, ...rest } = el;
          b.elements.set(el.id, rest);
          b.dirty.add(el.id);
        }
        break;
      }
      case 'breakout': {
        const cur = b.session.breakout || null;
        const r = breakout.apply(cur, op, {
          uid, name: sender.user.name, mayStart: canEdit(sender.role) && !reserved, leads: !!cur && canEdit(sender.role) && leads(b, cur.byId, sender),
          usable: breakoutFrame(b), people: () => breakoutPeople(b, cur ? cur.byId : uid),
        });
        if (r.refused !== undefined) {
          revertSession({ op: 'breakout', breakout: cur });
          if (r.refused) blocked(r.refused);
          break;
        }
        b.session.breakout = r.breakout;
        b.metaDirty = true;
        personal.push({ op: 'breakout', breakout: r.breakout });
        break;
      }
      case 'moderation': {
        const cur = b.session.moderation;
        // Starten darf, wer bearbeiten darf; laufend steuern nur Moderierende (und der Besitzer)
        // Sind alle Moderierenden gegangen, dürfen Bearbeitende die Moderation beenden, aber nicht übernehmen
        // Nicht im Inkognito-Modus: Ob das gelingt, verriete, ob eine dieser Personen da ist
        const orphaned = !!(cur && cur.active) && op.active === false && canEdit(sender.role) && !isIncognito(b) && nobodySteering(b, cur.byId);
        const canSteer = sender.role === 'owner' || orphaned || (cur && cur.active ? fac : canEdit(sender.role));
        if (!canSteer) {
          revertSession({ op: 'moderation', moderation: cur || null });
          blocked('reserved');
          break;
        }
        // Wer die Moderation startet, sähe verborgene Bereiche – dort darf nur der Besitzer starten
        if (!(cur && cur.active) && sender.role !== 'owner' && [...b.elements.values()].some((e) => e.type === 'frame' && e.concealed)) {
          revertSession({ op: 'moderation', moderation: cur || null });
          blocked('concealed');
          break;
        }
        if (op.active === false) b.session.moderation = null;
        else {
          const next = cur && cur.active
            ? { ...cur, facilitators: [...(cur.facilitators || [])] }
            : { active: true, by: sender.user.name, byId: uid, startedAt: Date.now(), facilitators: [uid], editLock: false, reserveTools: true };
          if (typeof op.editLock === 'boolean') next.editLock = op.editLock;
          if (typeof op.reserveTools === 'boolean') next.reserveTools = op.reserveTools;
          const add = str(op.addFacilitator), rem = str(op.removeFacilitator);
          if (!next.facilitators.includes(add) && mayFacilitate(b, add, sender.facilitators)) next.facilitators.push(add);
          if (rem) next.facilitators = next.facilitators.filter((x) => x !== rem);
          next.facilitators = next.facilitators.slice(0, 50);
          b.session.moderation = next;
        }
        b.metaDirty = true;
        all.push({ op: 'moderation', moderation: b.session.moderation });
        // Wer moderiert, sieht die ganze Zuteilung, wer es nicht mehr tut, nur noch die eigene
        if (b.session.breakout) personal.push({ op: 'breakout', breakout: b.session.breakout });
        // Wer verborgene Bereiche sieht, hängt an der Moderation – Teilnehmende laden den passenden Stand neu
        if (hiddenBefore.size) setTimeout(() => kickWhere(b.id, (c) => c.role !== 'owner' && String(c.uid) !== uid, 'moderation'), 300);
        break;
      }
      case 'timer':
        if (reserved) {
          revertSession({ op: 'timer', timer: b.session.timer || null });
          blocked(reservedWhy);
          break;
        }
        b.session.timer = cleanTimer(op.timer, isIncognito(b));
        b.metaDirty = true;
        // An alle, auch an den Absender: Bei einem Ausfall überschreibt die Begrüßung seinen Stand, bevor die Änderung ankommt
        all.push({ op: 'timer', timer: b.session.timer });
        break;
      case 'voting': {
        if (reserved) {
          revertSession({ op: 'voting', voting: b.session.voting || null });
          blocked(reservedWhy);
          break;
        }
        // Stimmen verwaltet der Server selbst; nur bei einer neuen Abstimmung (anderes startedAt) zurücksetzen
        const prev = b.session.voting;
        // Eine laufende Abstimmung beendet, wer sie gestartet hat oder das Board leitet; die Retro-Leitung schließt und öffnet sie beim Schrittwechsel
        const mayLead = !prev || leads(b, prev.byId, sender) || !!(b.session.retro?.active && b.session.retro.byId === uid);
        if (prev && prev.active && !mayLead) {
          revertSession({ op: 'voting', voting: prev });
          blocked('voting');
          break;
        }
        const nv = voting.change(prev, op.voting, { uid, name: sender.user.name, now: Date.now() });
        // Inkognito während der Abstimmung: nicht, solange etwas läuft, das Namen zeigt
        if (nv?.active && nv.quiet && !isIncognito(b) && busyWithNames(b)) {
          revertSession({ op: 'voting', voting: prev });
          blocked('incognitoBusy');
          break;
        }
        // Eine beendete Abstimmung ersetzen oder löschen darf jede Person mit Bearbeitungsrecht, wieder öffnen nur, wer sie leitet
        if (prev && nv?.active && !prev.active && nv.startedAt === prev.startedAt && !mayLead) {
          revertSession({ op: 'voting', voting: prev });
          blocked('voting');
          break;
        }
        b.session.voting = nv;
        if (nv?.votes !== prev?.votes) b.goneVotes = undefined; // eine andere Abstimmung, auch wenn der Browser denselben Beginn nennt
        b.metaDirty = true;
        watchVoting(b);
        settleIncognito(b);
        personal.push({ op: 'voting', voting: nv });
        break;
      }
      // Einen Bereich für alle hervorheben. Jede Person kann das für sich aufheben, das weiß nur ihr Browser.
      case 'spotlight': {
        const cur = b.session.spotlight || null;
        const area = op.spotlight ? cleanArea(b, op.spotlight, (f) => canSeeElement(b, f, uid, sender.role)) : null;
        if (!canEdit(sender.role) || reserved || (op.spotlight && !area)) {
          revertSession({ op: 'spotlight', spotlight: cur });
          if (reserved) blocked(reservedWhy);
          break;
        }
        const slide = b.session.presentation?.clientId === sender.user.clientId && !!sender.user.clientId;
        b.session.spotlight = area && { ...area, at: Date.now(), ...(slide ? { slide: true } : {}) };
        b.metaDirty = true;
        all.push({ op: 'spotlight', spotlight: b.session.spotlight });
        break;
      }
      case 'incognito': {
        const cur = b.session.incognito || null;
        if (op.extend) {
          if (!canEdit(sender.role) || !cur) {
            revertSession({ op: 'incognito', incognito: cur });
            break;
          }
          const endsAt = Math.min(now + INCOGNITO_MINUTES.max * 60000, cur.endsAt + INCOGNITO_MINUTES.more * 60000);
          if (endsAt - cur.endsAt < 60000) {
            revertSession({ op: 'incognito', incognito: cur });
            blocked('incognitoMax');
            break;
          }
          b.session.incognito = { ...cur, endsAt };
          b.metaDirty = true;
          watchIncognito(b);
          all.push({ op: 'incognito', incognito: b.session.incognito });
          break;
        }
        const why = op.active ? (reserved ? reservedWhy : busyWithNames(b) ? 'incognitoBusy' : null) : cur && !leads(b, cur.byId, sender) ? 'incognitoLead' : null;
        if (!canEdit(sender.role) || why) {
          revertSession({ op: 'incognito', incognito: cur });
          blocked(why || 'reserved');
          break;
        }
        const minutes = Number.isInteger(op.minutes) ? Math.max(INCOGNITO_MINUTES.min, Math.min(INCOGNITO_MINUTES.max, op.minutes)) : INCOGNITO_MINUTES.default;
        // Wer den Modus einschaltet, steht dabei: Alle sollen wissen, wer ihn beenden kann
        if (!op.active || !cur) b.session.incognito = op.active ? { active: true, by: sender.user.name, byId: uid, startedAt: now, endsAt: now + minutes * 60000 } : null;
        b.metaDirty = true;
        watchIncognito(b);
        all.push({ op: 'incognito', incognito: b.session.incognito });
        settleIncognito(b);
        break;
      }
      case 'presentation': {
        const cur = b.session.presentation || null;
        const cid = sender.user.clientId;
        const mine = !!cur && cur.clientId === cid;
        const refuse = (why) => {
          revertSession({ op: 'presentation', presentation: cur });
          if (why) blocked(why);
        };
        if (op.action === 'beat') {
          if (mine) b.presenterBeat = Date.now();
        } else if (op.action === 'stop') {
          if (!cur) break;
          // Beenden darf auch, wer das Board leitet: Sonst hielte eine verwaiste Präsentation das Publikum fest
          if (!mine && !leads(b, cur.byId, sender)) {
            refuse('presenting');
            break;
          }
          b.session.presentation = null;
          b.metaDirty = true;
          all.push({ op: 'presentation', presentation: null }, ...dropSlideSpot(b));
        } else if (op.action === 'handover') {
          // An eine anwesende Person, die auch selbst präsentieren dürfte. Ab dann gilt für sie dasselbe wie für jede andere vortragende
          // Person: Bricht ihre Verbindung ab, endet die Präsentation nach kurzer Frist. Wer übergeben hat, darf danach gehen.
          const to = validId(op.to) && op.to !== cur?.clientId ? rooms.get(b.id)?.get(op.to) : null;
          if (!cur || (!mine && !leads(b, cur.byId, sender))) {
            refuse('presenting');
            break;
          }
          if (!to || to.old || !canEdit(to.role) || toolsReserved(b, to.uid, to.role)) {
            refuse('handover');
            break;
          }
          b.session.presentation = { ...cur, by: to.user.name, byId: String(to.uid), clientId: op.to, from: cur.by, at: Date.now() };
          b.presenterBeat = Date.now();
          b.metaDirty = true;
          all.push({ op: 'presentation', presentation: b.session.presentation }, ...dropSlideSpot(b));
        } else if (op.action === 'start' || op.action === 'slide') {
          const slide = cleanSlide(op.slide);
          if (!slide || (op.action === 'slide' && !mine)) {
            refuse();
            break;
          }
          if (op.action === 'start') {
            // Dieselbe Regel wie für „Alle folgen mir“; die Rolle prüft schon die Route (nur Bearbeitende kommen bis hierher)
            if (!canEdit(sender.role) || reserved) {
              refuse(reservedWhy);
              break;
            }
            // Eine zweite Präsentation darf die laufende nicht ablösen. Wer gegangen ist, zählt nicht mehr.
            if (cur && !mine && rooms.get(b.id)?.has(cur.clientId)) {
              refuse('presenting');
              break;
            }
            b.session.presentation = { active: true, by: sender.user.name, byId: uid, clientId: cid, startedAt: Date.now(), slide };
            b.presenterBeat = Date.now();
          } else b.session.presentation = { ...cur, slide };
          b.metaDirty = true;
          all.push({ op: 'presentation', presentation: b.session.presentation });
        }
        break;
      }
      // Zustimmungsskala: Ergebnis zeigen oder neu beginnen. Stimmen selbst kommen über applyScaleVote.
      case 'scales': {
        const el = validId(op.id) ? b.elements.get(op.id) : null;
        const may = canSteer && canSeeElement(b, el, uid, sender.role) && el.type === 'scale';
        const did = may && (op.action === 'close' ? scales.close(b.session, el) : op.action === 'reset' ? !!scales.drop(b.session, el.id) : false);
        if (did !== true) {
          revertSession({ op: 'scales' });
          if (did === 'few' || did === 'fresh') blocked(did === 'few' ? 'scaleFew' : 'scaleFresh');
          else if (!canSteer) blocked(mod && mod.active ? 'reserved' : 'retroLead');
          break;
        }
        b.metaDirty = true;
        personal.push({ op: 'scales' });
        break;
      }
      default:
        retro.apply(b, op, { sender, uid, fac, canSteer, steerBlock: mod && mod.active ? 'reserved' : 'retroLead', reserved, all, personal, revertSession, blocked, hiddenIds, privateHeld, refuseStep: () => (stepRefused = true), next: (o) => queue.splice(turn + 1, 0, o) });
    }
  } };
  for (let done = false; !done;) {
    try {
      run();
      done = true;
    } catch (err) {
      mend(err);
    }
  }
  // Titel gehen an alle. Verteilt wird nur der Endstand, also zählt, was jetzt verborgen oder gelöscht ist, egal in welcher Reihenfolge es dazu kam. Was
  // schon vorher lief, behält seinen Titel: Den kennen alle.
  const untold = (id) => !b.elements.has(id) || hiddenNow(b.elements.get(id));
  // Zwischendurch verborgen oder privat: Auch der Titel ist dann der vom Ende
  const secret = (id) => hiddenBefore.has(id) || covered.has(id) || uncovered.has(id);
  const est = b.session.estimation, topics = b.session.discussion?.topics;
  if (est?.title && (est.elId !== estBefore?.elId || est.title !== estBefore.title) && (untold(est.elId) || secret(est.elId))) est.title = untold(est.elId) ? '' : String(b.elements.get(est.elId).title || '').slice(0, 200);
  if (topics && topics !== topicsBefore) for (const t of topics) if (untold(t.id) || secret(t.id)) t.title = untold(t.id) ? '' : retro.topicOf(b, t.id).title;
  if (coveredGone.length) forgetFiles(b, coveredGone, true);
  coverFiles(b, gained.filter(([id]) => hiddenBefore.has(id) || covered.has(id) || (b.elements.has(id) && hiddenNow(b.elements.get(id)))).flatMap(([, list]) => list));
  activity.conceal(b.id, unseen);
  noteNameless(b, [...unnamed]);
  if (reopening.length) reopen(b, reopening).catch((err) => log.error('Prüfungen oder Notizen zu zurückgeholten Elementen nicht freigegeben', { boardId: b.id, err }));
  if (anonGone.length) {
    db.query('INSERT INTO anon_deleted (board_id, element_id) SELECT $1, unnest($2::text[]) ON CONFLICT DO NOTHING', [b.id, anonGone])
      .catch((e) => log.error('Anonyme Elemente konnten nicht vermerkt werden', { err: e }));
  }
  if (b.session.scales || b.scalesKept?.size) {
    b.scalesKept = b.scalesKept || new Map();
    if (scales.settle(b.session, b.elements, b.scalesKept, hiddenBefore)) {
      b.metaDirty = true;
      personal.push({ op: 'scales' });
      // Zurückgeholte Stimmen können noch auf ihre Runde warten, die inzwischen ohne sie lief
      if (scales.pending(b.session)) tallyLater(b);
    }
  }
  // Neue Erwähnungen in Texten melden (text-mentions.js). Ohne Namen Entstandenes und Beiträge von Gästen melden nichts.
  if (!sender.recovers) {
    const by = nameless() || notesOnly || !canEdit(sender.role) || sender.user.guest ? null : uid;
    for (const [id, before] of start) {
      textMentions.note(b.id, before, b.elements.get(id), by);
      assignments.note(b.id, before, b.elements.get(id), by);
    }
    for (const id of fresh) if (!start.has(id)) assignments.note(b.id, null, b.elements.get(id), by);
  }
  // Änderungen können eine Prüfung entwerten: Alle Beteiligten sollen das bald sehen
  if ((out.length || all.some((o) => o.edits)) && b.hasReviews && !b.reviewTimer) {
    b.reviewTimer = setTimeout(() => {
      b.reviewTimer = null;
      broadcast(b.id, { type: 'reviews' });
    }, 1500);
    b.reviewTimer.unref();
  }
  // Erst jetzt: Dasselbe Paket kann den privaten Modus beenden oder anonym machen
  for (const id of marked) {
    const el = b.elements.get(id);
    if (el?.priv) (reply.marks = reply.marks || []).push({ id, priv: el.priv, privName: el.privName, anon: !!el.anon });
    else if (el?.anon) (reply.marks = reply.marks || []).push({ id, anon: true });
  }
  // Gültiger Stand als Antwort. Sie überholt manchmal den Live-Stream: Umbauten einer Tabelle, die er noch bringt, stehen darum mit dabei.
  const current = (cur) => {
    const shown = redactEl(cur, uid), log = !shown.hidden && shown.type === 'table' ? b.structLog?.get(shown.id) : null;
    return { op: 'upsert', el: shown, ...(log ? { missed: structsFor(log, sender.user.clientId, sender.order).filter((s) => !('own' in s)) } : {}) };
  };
  for (const id of refused) {
    const cur = b.elements.get(id);
    (reply.revert = reply.revert || []).push(cur && (fac || !hiddenBefore.has(id)) ? current(cur) : { op: 'delete', id });
  }
  // Immer eine Nummer: Auch eine Ablehnung (revert) hat ihren Platz in der Reihenfolge
  reply.seq = ++b.opSeq;
  // Umbauten, aus denen nichts wurde: Editor und Auswahl sind beim Absender schon mitgezogen und müssen zurück
  const undone = ops.filter((o) => o?.op === 'tstruct' && typeof o.opId === 'string' && o.opId.length <= 64 && !built.has(o.opId)).map((o) => o.opId);
  if (undone.length) reply.undone = undone;
  // Ihr Tippverlauf zeigte Zwischentext, siehe TextLog.reset. Was vorher verborgen oder privat war, vergessen syncConcealment und uncover.
  // Kommt jemand zur Moderation dazu, gilt es für alles Verborgene: Vorher durfte die Person es nicht sehen.
  const joined = b.session.moderation?.facilitators?.some((x) => !mod?.facilitators?.includes(x));
  if (covered.size || joined) textNotes.push((seq) => textLog(b).resetAll(joined ? new Set([...hiddenBefore, ...covered]) : covered, seq));
  for (const note of textNotes) note(reply.seq);
  if (sender.packet) {
    const tables = [...new Set(ops.filter((o) => o && SAME_FOR_ALL.has(o.op)).map((o) => (o.op === 'upsert' ? o.el?.id : o.id)))].filter((id) => b.elements.get(id)?.type === 'table' && canSeeElement(b, b.elements.get(id), uid, sender.role));
    // missing: Dazu ging schon vor dem Anwenden etwas verloren
    const open = new Set([...lost, ...(sender.missing || [])]);
    if (tables.length) noteTook(b, sender, reply.seq, !undone.length && !open.size && !sender.partial, tables.filter((id) => !open.has(id)), undone, !sender.later && !reply.blocked && !reply.refused && !reply.revert);
  }
  if (out.length || all.length || personal.length) {
    schedule(b);
    // Ein Paket, eine Nummer: Gesamtstände müssen darum den Endstand des Pakets zeigen, auch spätere Tabellenänderungen
    // Tabellenänderungen stecken dann schon darin und dürfen nicht ein zweites Mal ankommen. Zelle und Struktur im selben Paket
    // ebenso: Sie gehen über getrennte Listen und kämen sonst vertauscht an, Zellen landeten in der falschen Zeile.
    const whole = new Set([...out, ...all].filter((o) => o.op === 'upsert').map((o) => o.el.id));
    const struct = new Set(out.filter((o) => o.op === 'tstruct').map((o) => o.id));
    for (const o of all) {
      if (o.op !== 'tpatch' || !struct.has(o.id) || whole.has(o.id) || !b.elements.has(o.id)) continue;
      whole.add(o.id);
      out.push({ op: 'upsert', el: b.elements.get(o.id) });
    }
    // Der Gesamtstand geht nur an die anderen. Steckt darin eine Eingabe in eine Zelle, die sonst auch der Absender bekäme, steht er in seiner Antwort:
    // Dort gilt er zugleich mit der Bestätigung seiner eigenen Zeilen und Spalten.
    const toAll = new Set(all.filter((o) => o.op === 'upsert').map((o) => o.el.id));
    for (const id of new Set(all.filter((o) => o.op === 'tpatch' && whole.has(o.id) && !toAll.has(o.id)).map((o) => o.id))) {
      const cur = b.elements.get(id);
      if (cur && !refused.has(id)) (reply.revert = reply.revert || []).push(current(cur));
    }
    // Der Gesamtstand an alle ersetzt die Eingaben in Zellen: Ihre Bestätigung steht dann an ihm. Etwa nach „Aufdecken“ im selben Paket.
    for (const o of all) {
      const shown = o.op === 'tpatch' && o.edits && all.find((x) => x.op === 'upsert' && x.el.id === o.id);
      if (shown) shown.edits = [...(shown.edits || []), ...o.edits];
    }
    // Private Tabellen stehen je Änderung einmal darin: Die Umbauten zählen trotzdem nur einmal
    const told = new Set(), structsOnce = (id) => (!shapes.has(id) || told.has(id) ? {} : (told.add(id), { structs: shapes.get(id) || [{ whole: true }] }));
    // Was es nach dem Paket nicht mehr gibt, geht nicht mehr hinaus, nur das Löschen selbst: Ob es verborgen oder privat war, ließe sich beim Verteilen nicht
    // mehr feststellen, und niemand soll es noch einmal anlegen.
    const final = (list) => list
      .filter((o) => o.op === 'delete' || !ELEMENT_OPS.has(o.op) || b.elements.has(o.op === 'upsert' ? o.el.id : o.id))
      .filter((o) => !((o.op === 'tstruct' || o.op === 'tpatch') && whole.has(o.id)))
      // structs: alle Umbauten dieses Pakets, damit bei den anderen Editor und eigene Schritte mitwandern (Rückgängig)
      .map((o) => (o.op === 'upsert' ? { ...o, el: b.elements.get(o.el.id), ...structsOnce(o.el.id) } : o));
    const list = final(out), toEveryone = final(perKind(b, all));
    // Einzelne Schritte an Elementen, die in diesem Paket verborgen oder privat waren, zeigen Zwischenstände. Wer sie nicht durchgehend sehen durfte, bekommt
    // stattdessen ihren Endstand. Nur hier: Alle Wege der Verteilung gehen von diesen beiden Listen aus.
    const steps = new Set([...list, ...toEveryone].filter((o) => ELEMENT_OPS.has(o.op) && (o.edits || o.structs || o.op === 'tpatch' || o.op === 'tstruct')).map((o) => (o.op === 'upsert' ? o.el.id : o.id)).filter(secret));
    if (!steps.size) {
      broadcastOps(b, list, sender.user.clientId, reply.seq);
      broadcastOps(b, toEveryone, null, reply.seq, uid);
    } else {
      const owners = new Set([...steps].map((id) => uncovered.get(id)));
      const viewOf = (c) => (c.uid === uid ? 'self' : `${seesConcealed(b, c) && (!seers || seers.has(c)) ? 1 : 0}|${owners.has(c.uid) ? c.uid : ''}`);
      for (const view of new Set([...(rooms.get(b.id)?.values() || [])].map(viewOf))) {
        const [seer, owner] = view.split('|');
        const only = (c) => viewOf(c) === view;
        if (view === 'self') {
          broadcastOps(b, list, sender.user.clientId, reply.seq, null, only);
          broadcastOps(b, toEveryone, null, reply.seq, uid, only);
          continue;
        }
        const blind = new Set([...steps].filter((id) => (seer === '0' && (hiddenBefore.has(id) || covered.has(id))) || (uncovered.has(id) && uncovered.get(id) !== owner)));
        const open = (o) => !ELEMENT_OPS.has(o.op) || !blind.has(o.op === 'upsert' ? o.el.id : o.id);
        // Umbauten nennt der Endstand nur, wenn die Tabelle schon vorher zu sehen war: Sonst verlöre eine offene Eingabe darin ihre Stelle. Texte stehen dort keine.
        const ends = [...blind].map((id) => ({ op: 'upsert', el: b.elements.get(id), ...(shapes.has(id) && !hiddenBefore.has(id) && start.get(id) && !start.get(id).priv ? { structs: shapes.get(id) || [{ whole: true }] } : {}) }));
        // In einer Nachricht: Mit der ersten zu dieser Nummer hält der Browser alle Umbauten für bekannt. Eine Zelle, die jemand vor einer zweiten änderte,
        // rechnete der Server nicht mehr um, und sie landete in der falschen Zeile.
        broadcastOps(b, [...ends, ...list.filter(open), ...toEveryone.filter(open)], null, reply.seq, null, only);
      }
    }
    broadcastOps(b, perKind(b, personal), null, reply.seq);
  }
  // Umfragen und Zuteilungen sieht auch der Absender nur geschwärzt (eigene Stimme, keine fremden)
  if (reply.session || personal.length) reply.session = perKind(b, [...(reply.session || []), ...personal]).map((o) => redactOp(b, o, uid, null, sender.role));
  noteAnonFiles(b, [...out, ...all].filter((o) => o.op === 'upsert').map((o) => b.elements.get(o.el.id)).concat(anonGoneFiles));
  syncConcealment(b, hiddenBefore);
  if (b.session.breakout) {
    const next = breakout.withoutLost(b.session.breakout, breakoutFrame(b), breakoutPeople(b, b.session.breakout.byId));
    if (next !== b.session.breakout) setBreakout(b, next);
  }
  // Erst jetzt: Nachfragen sehen so den Endstand dieses Pakets, und abgelehnte Eingaben sind bekannt
  for (const op of ops) {
    if (!op) continue;
    if (op.op === 'tsync') answerText(b, sender, op, reply.seq);
    else if (op.edits) {
      const id = op.op === 'upsert' ? op.el.id : op.id;
      if (op.applied && b.elements.has(id)) continue; // Die Bestätigung kam mit der Änderung
      for (const e of op.edits) answerText(b, sender, { id, field: e.f, cell: e.c, req: e.opId, refused: true }, reply.seq);
    }
  }
  return reply;
}

// Stimme in einer Umfrage, Lean-Coffee-Daumen, Reaktion auf ein Element – auch für Betrachter. Jede Funktion merkt in changed vor, was
// sich geändert hat; sendLight verteilt es einmal je Anfrage, denn jede Verteilung trägt den ganzen Zustand.
function applyPollVote(b, op, user, changed) {
  if (!b.archived) retro.vote(b, op, user, () => changed.add('poll'));
}

function applyRomanVote(b, op, user, changed) {
  if (!b.archived && retro.romanVote(b, op, user)) changed.add('discussion');
}

// Stimme auf einer Zustimmungsskala: true, wenn sie gilt, sonst der Grund. Verteilt wird einmal je Anfrage (sendScaleVotes).
function applyScaleVote(b, op, user, role) {
  const el = validId(op.id) ? b.elements.get(op.id) : null;
  const open = !b.archived && !b.removed && !isIncognito(b) && el?.type === 'scale' && canSeeElement(b, el, user.id, role);
  return (open && scales.vote(b.session, el, op.value, String(user.id))) || 'Deine Stimme wurde nicht gezählt.';
}

// Die eigene Stimme sieht nur die Person selbst, sofort und ohne neue Nummer im Live-Stream. Alle anderen erfahren die neue Zahl gesammelt und mit
// zufälliger Verzögerung: Zusammen mit Zeigern, Auswahl und Kommen und Gehen ließe sich sonst erkennen, wer gerade abgestimmt hat.
const TALLY_MS = 4000;
function sendScaleVotes(b, userId) {
  saveQuietly(b);
  for (const c of rooms.get(b.id)?.values() || []) if (String(c.uid) === String(userId)) send(c.res, { type: 'ops', ops: [redactOp(b, { op: 'scales' }, c.uid, null, c.role)], seq: b.opSeq });
  tallyLater(b);
}

function tallyLater(b) {
  if (b.scaleTimer) return;
  b.scaleTimer = setTimeout(() => {
    b.scaleTimer = null;
    const ids = b.removed ? [] : scales.publish(b.session);
    if (!ids.length) return;
    const seq = ++b.opSeq;
    for (const c of rooms.get(b.id)?.values() || []) {
      if (ids.some((id) => canSeeElement(b, b.elements.get(id), c.uid, c.role))) send(c.res, { type: 'ops', ops: [redactOp(b, { op: 'scales' }, c.uid, null, c.role)], seq });
    }
  }, TALLY_MS + Math.random() * TALLY_MS);
  b.scaleTimer.unref();
}

function applyReaction(b, op, user, role, changed) {
  if (b.archived || (concealedOf(b).has(op.id) && !isFacilitator(b, user.id, role))) return;
  const el = retro.react(b, op, user);
  if (el) changed.add('el:' + el.id);
}

// Nur das geänderte Feld geht hinaus: Der ganze Stand überschriebe, was jemand gleichzeitig am selben Element ändert
const LIGHT_FIELDS = { el: 'reactions', sticker: 'char', flip: 'flipped' };
function sendLight(b, changed) {
  if (!changed.size) return;
  schedule(b);
  broadcastOps(b, [...changed].map((k) => {
    const at = k.indexOf(':'), field = at > 0 && LIGHT_FIELDS[k.slice(0, at)];
    return field ? { op: 'upsert', el: b.elements.get(k.slice(at + 1)), fields: [field] } : stateOp(b, k);
  }).filter((o) => o.op !== 'upsert' || o.el), null);
}

// Schätzwert abgeben – auch Betrachter dürfen schätzen; die Benutzer-ID kommt aus der Session
// true, wenn sich etwas geändert hat; verteilt wird einmal je Anfrage (sendEstimation)
function applyEstimate(b, op, user) {
  const est = b.session.estimation;
  if (!est || est.revealed || b.removed || b.archived) return false;
  const uid = String(user.id);
  const deck = Object.hasOwn(DECKS, est.deck) ? DECKS[est.deck] : DECKS.fib;
  if (op.value === null) delete est.votes[uid];
  else if (deck.includes(String(op.value))) est.votes[uid] = { name: user.display_name || user.username, value: String(op.value) };
  else return false;
  b.metaDirty = true;
  schedule(b);
  return true;
}

const sendEstimation = (b) => b.session.estimation && broadcastOps(b, [{ op: 'estimation', estimation: b.session.estimation }], null);
const sendVoting = (b) => b.session.voting && broadcastOps(b, [{ op: 'voting', voting: b.session.voting }], null);

// Eine laufende Abstimmung zeigt fremde Stimmen niemandem: Neue gehen nur an die eigenen Verbindungen dieser Person
function sendOwnVotes(b, userId) {
  if (!b.session.voting) return;
  const op = { op: 'voting', voting: b.session.voting };
  const seq = ++b.opSeq;
  for (const c of rooms.get(b.id)?.values() || []) if (String(c.uid) === String(userId)) send(c.res, { type: 'ops', ops: [redactOp(b, op, c.uid, null, c.role)], seq });
}

// Stimmen dürfen auch Betrachter abgeben – die Benutzer-ID kommt immer aus der Session. Verteilt wird einmal je Anfrage (sendOwnVotes).
function applyVote(b, op, userId, role) {
  if (b.removed || b.archived || !voting.vote(b, op, String(userId), (el) => canSeeElement(b, el, String(userId), role))) return false;
  b.metaDirty = true;
  schedule(b);
  return true;
}

// „Ich bin fertig“: Alle erfahren nur die Zahl
function applyVoteDone(b, done, userId) {
  if (b.removed || b.archived || !voting.setDone(b.session.voting, String(userId), done === true)) return;
  b.metaDirty = true;
  schedule(b);
  if (!checkVoting(b)) crowdChanged(b.id);
}

// Interaktiver Sticker (op sticker: auf einen seiner Zustände schalten) und Wendekarte (op flip: umdrehen). Mit Bearbeitungsrecht immer, mit
// Kommentarrecht nur, wenn es für das Element erlaubt ist. Was die Moderation sperrt, schaltet nur sie, auch wenn es für alle freigegeben ist.
// nameless: entstand im Inkognito-Modus
function applySticker(b, op, user, role, changed, nameless = false) {
  if (b.archived || b.removed || !canComment(role) || !validId(op.id)) return;
  const el = b.elements.get(op.id);
  const uid = String(user.id);
  if (!el || !canSeeElement(b, el, uid, role)) return;
  const flip = op.op === 'flip';
  if (flip ? el.type !== 'sticky' || el.back === undefined || typeof op.to !== 'boolean' || !!el.flipped === op.to : el.type !== 'emoji' || !el.states?.includes(op.to) || el.char === op.to) return;
  const m = b.session.moderation;
  const fac = isFacilitator(b, uid, role);
  if (!canEdit(role) && !el.tapAll) return;
  if (!fac && (el.modLock || (m?.active && m.editLock))) return;
  if (boardConfig.layerLocked(b.session, el) || reviewContent.held(b, el)) return;
  const { flipped, ...rest } = el;
  const next = tidy(flip ? { ...rest, ...(op.to ? { flipped: true } : {}) } : { ...el, char: op.to });
  b.elements.set(el.id, next);
  b.dirty.add(el.id);
  activity.record(b.id, el.anon || nameless || isIncognito(b) ? activity.ANON : { userId: uid, name: user.display_name || user.username, color: user.color }, 'changed', next, concealedOf(b).has(el.id) ? { label: '' } : {});
  changed.add((flip ? 'flip:' : 'sticker:') + el.id);
}

// Gastzugänge entfernt: Die Datenbank löscht das Eigentum selbst, geladene Boards vergessen es hier
function forgetOwners(ids) {
  for (const b of cache.values()) {
    for (const [id, o] of b.owners) if (ids.has(o)) b.owners.delete(id);
  }
}

/* Begrüßung: der ganze Stand für eine Person. Verbinden sich nach einem Neustart viele mit einem großen Board, läge er sonst einmal je Person im Speicher,
   über langsame Leitungen minutenlang. Darum hält sie nur die Liste der Elemente fest und macht daraus Stück für Stück Text, sobald die Gegenseite das
   vorige abgenommen hat. Elemente werden nie an Ort und Stelle geändert, der Stand bleibt also der vom Anfang; was danach kommt, steht dahinter in der
   Schlange. Große Elemente gibt es nur einmal als Bytes. Geteilt wird nur, was redactEl unverändert durchlässt, also dasselbe Objekt. */
const GREET_SHARED = 4096, GREET_KEEP_MS = 60000, GREET_PIECE = 256 * 1024;
let greetBytes = new WeakMap(); // Element -> Buffer oder null (zu klein)
let greetTimer = null;
function sharedBytes(el) {
  let buf = greetBytes.get(el);
  if (buf === undefined) {
    const text = JSON.stringify(el);
    buf = text.length < GREET_SHARED ? null : Buffer.from(text);
    greetBytes.set(el, buf);
    // Läuft schon einer, bleibt es bei ihm: Sonst käme er nie dran, solange laufend jemand ein Board öffnet
    greetTimer ||= setTimeout(() => {
      greetBytes = new WeakMap();
      greetTimer = null;
    }, GREET_KEEP_MS).unref();
  }
  return buf;
}
// Liefert bei jedem Aufruf das nächste Stück des Objekts mit allen Elementen, zuletzt null
function elementPieces(b, uid, sees) {
  const hidden = sees ? null : concealedOf(b);
  let list = [...b.elements.values()], i = 0, next = null;
  if (hidden?.size) list = list.filter((el) => !hidden.has(el.id));
  return () => {
    if (next) {
      const buf = next;
      next = null;
      return buf;
    }
    if (!list) return null;
    let text = i ? '' : '{';
    while (i < list.length && !next && text.length < GREET_PIECE) {
      const el = list[i], shown = redactEl(el, uid);
      next = shown === el ? sharedBytes(el) : null;
      text += `${i ? ',' : ''}${JSON.stringify(el.id)}:${next ? '' : JSON.stringify(shown)}`;
      list[i++] = null; // Ein inzwischen ersetztes Element soll nicht bis zum Ende liegen bleiben
    }
    if (i >= list.length && !next) {
      text += '}';
      list = null;
    }
    return Buffer.from(text);
  };
}
const PLACE = `elements-${crypto.randomBytes(16).toString('hex')}`; // steht nie in einem Inhalt
/** Begrüßung in Stücken für safeWrite. make(board): Nachricht mit dem Stand darin */
function greeting(b, uid, sees, role, make) {
  const text = JSON.stringify(make(serialize(b, uid, sees, role, PLACE))), at = text.indexOf(`"${PLACE}"`);
  return [Buffer.from(text.slice(0, at)), elementPieces(b, uid, sees), Buffer.from(text.slice(at + PLACE.length + 2))];
}

// sees: darf verborgene Bereiche sehen (Moderierende)
function serialize(b, uid, sees = true, role = 'owner', elements = null) {
  if (!elements) {
    const hidden = sees ? null : concealedOf(b);
    elements = {};
    for (const [id, el] of b.elements) if (!hidden || !hidden.has(id)) elements[id] = redactEl(el, uid);
  }
  let session = b.session.estimation ? { ...b.session, estimation: redactEstimation(b.session.estimation, uid) } : b.session;
  session = retro.redactSession(session, uid);
  if (session.startView) session = { ...session, startView: startViewFor(b, session.startView, uid, role) };
  if (session.voting) session = { ...session, voting: votingView(b, uid, role) };
  if (session.scales) session = { ...session, scales: scalesView(b, uid, role) };
  if (session.breakout) session = { ...session, breakout: breakout.redact(session.breakout, uid, guidesBreakout(b, session.breakout.byId, uid, role)) };
  return { id: b.id, name: b.name, createdAt: b.createdAt, updatedAt: b.updatedAt, elements, session };
}

module.exports = {
  collectsAnonymously,
  structsSince,
  tookOf,
  standsOf,
  holdsStand,
  validId, newId, guardKey, rightsMark, assertFurther, accessMany, saveState, canEdit, canComment, canResolve, isContributor, idKey, ownId, ownedBy, forgetOwners, ROLE_RANK, LINK_ROLE, linkOpen, roleFor, isMainOwner, assertMainOwner, canManage, mayCopy, assertCopy, maxRole, assertWritable, NOT_SAVED, guardArchive, setArchived, cleanTags, setTags, isFacilitator, toolsReserved, assertEditable, schedule, redactEstimation, access, load, current, flushBoard, flushAll, unsavedBoards, busyBoards, isLoading: (id) => loading.has(id), forget, release, retire, sweep, bytesOf, create, insert, duplicate, copyUploads, remove, discard, trash, untrash, purgeTrash, openSessions, rename, setLinkAccess, transferOwner,
  setHand, lowerHands, connId, mayBeLate, endLate, lateOld, lateConflicts, presentationFor, INCOGNITO_READS, INCOGNITO_OPS, INCOGNITO_MINUTES, rooms, send, broadcast, signal, broadcastOps, join, leave, client, lateClient, wasHere, highestRole, hold, isConnected, leftAt, connectionsOf, openStreams, greeting, takeFarewell, arriving, arrived, loadIdSecret, seal, kickUser, kickSessions, kickWhere, tellAll, kickChanged, kickOutdated, closeRoom, PollChannel, onlineCount, totalOnline, applyOps, rememberDeleted, applyVote, applyVoteDone, applySticker, DOC_SPACE: docBody.DOC_SPACE, sendOwnVotes, votingView, announce, isIncognito, isQuiet, assertNamed, INCOGNITO_TEXT,
  applyPollVote, applyRomanVote, applyScaleVote, sendScaleVotes, versionView, versionElement, applyReaction, sendLight, concealedOf, canSeeElement, startViewFor, isPublic, unknownTo, mayOpenFile, showedFile, facilitatorsAmong, canReview, MODES, setElements, endLonelyBreakouts, expandPatches, uncheckedImages, lockedFor,
  applyEstimate, sendEstimation, sendVoting, ownRole, serialize, cache, createVersion, restoreVersion, versionData, redactEl, DECKS,
};
