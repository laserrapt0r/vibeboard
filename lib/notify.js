'use strict';
const log = require('./log').child('notify');
// Benachrichtigungen: Erwähnungen, Antworten in eigenen Kommentar-Threads und zugewiesene Kommentare.
// Sie erscheinen sofort in der Glocke (live, falls die Person gerade verbunden ist) und optional per E-Mail.
const db = require('./db');
const { byName } = require('./collate');
const boards = require('./boards');
const { ANON, NAMELESS, PENDING, watchNameless } = require('./activity');
const auth = require('./auth');
const settings = require('./settings');
const adminRights = require('./admin-rights');
const webhooks = require('./webhooks');
const mail = require('./mail');
const externals = require('./externals');
const { tr, run } = require('./i18n');
const { fill } = require('./plain-text');
const { reaches, people: workspacePeople } = require('./workspace-access');

const MAIL_PAUSE_MS = 10 * 60000; // höchstens eine E-Mail je Person und Board in zehn Minuten
const KEEP_DAYS = 90;
const lastMail = new Map();
let mailSwept = 0;
const MAX_MENTIONS = 50; // Personen je Beitrag
const MENTIONS_HOUR = 600; // Erwähnte je schreibender Person und Stunde
const LOUD_HOUR = 2000; // Empfänger je handelnder Person und Stunde, darüber hinaus nur noch in die Glocke

// Erwähnt jemand so viele, dass die Meldungen entfallen? Zählt nach Empfängern: Viele einzelne Namen sind sonst dasselbe wie „@Alle“ ohne dessen Grenze.
function mentionsSpent(actorId, count) {
  if (!count) return false;
  try {
    auth.rateLimit('mention-people:' + actorId, MENTIONS_HOUR, 3600000, count);
    return false;
  } catch (e) {
    if (!e.status) throw e;
    return true;
  }
}

// Personen, die ein Board kennen: Besitzer, Mitglieder, Team, Arbeitsbereich, aktive Gäste und (bei Link-Prüfung) Besucher.
// Für Erwähnungen und die Zuweisung von Kommentaren. visitors: false lässt weg, wer das Board nur über seinen Link kennt.
async function boardPeople(boardId, only = null, { visitors = true, limit = 500 } = {}) {
  const rows = (await db.query(
    `SELECT DISTINCT u.id, u.username, u.display_name, u.color, u.role, ${byName('COALESCE(u.display_name, u.username)')} AS sort FROM users u
      WHERE u.status = 'active' AND u.email_verified_at IS NOT NULL AND (u.role <> 'guest' OR u.guest_expires_at > now()) AND ($2::bigint IS NULL OR u.id = $2) AND (
            u.id = (SELECT owner_id FROM boards WHERE id = $1)
         OR u.id IN (SELECT user_id FROM board_members WHERE board_id = $1)
         OR u.id IN (SELECT tm.user_id FROM team_members tm JOIN boards b ON b.team_id = tm.team_id WHERE b.id = $1)
         OR u.id IN ${workspacePeople('$1')}
         OR u.guest_link_id IN (SELECT id FROM guest_links WHERE board_id = $1 AND revoked_at IS NULL)
         OR ($3 AND u.id IN (SELECT user_id FROM board_visits WHERE board_id = $1 AND visited_at > now() - interval '180 days')
             AND EXISTS (SELECT 1 FROM boards b WHERE b.id = $1 AND ${boards.linkOpen('b', 'u.id')})))
      ORDER BY sort, u.id LIMIT $4`, [boardId, only, visitors, limit])).rows;
  return rows.map((u) => ({ id: String(u.id), displayName: u.display_name || u.username, color: u.color, guest: u.role === 'guest' }));
}

// @Erwähnungen. Namen sind nicht eindeutig: Maßgeblich sind die im Eingabefeld ausgewählten Personen (explicit, IDs),
// sofern „@Name“ noch im Text steht. Ohne Auswahl getippte Namen zählen nur, wenn sie unter den Beteiligten eindeutig
// sind (voller Name oder Name ohne Leerzeichen, Groß-/Kleinschreibung egal). Je „@“ zählt der längste passende Name:
// „@Anna Müller“ meint nicht auch Anna. Steht dort eine ausgewählte Person und passt ein längerer Name, gelten beide.
function mentionedIds(text, people, explicit = []) {
  const chosen = new Set(), ids = new Set(), t = String(text || '').toLowerCase();
  if (!t.includes('@')) return ids;
  const names = new Map(), picked = new Map();
  for (const p of people) {
    for (const key of new Set([p.displayName.toLowerCase(), p.displayName.replace(/\s+/g, '').toLowerCase()])) {
      names.set(key, names.has(key) ? null : p.id); // null = mehrdeutig
    }
  }
  for (const id of new Set((explicit || []).map(String))) {
    const p = people.find((x) => x.id === id), key = p?.displayName.toLowerCase();
    if (p) picked.set(key, [...(picked.get(key) || []), id]);
  }
  const lengths = [...new Set([...names.keys()].map((k) => k.length))].sort((a, b) => b - a);
  for (let i = t.indexOf('@'); i >= 0; i = t.indexOf('@', i + 1)) {
    let found = false;
    for (const n of lengths) {
      const key = t.slice(i + 1, i + 1 + n);
      if (key.length < n || !names.has(key)) continue;
      if (picked.has(key)) {
        for (const id of picked.get(key)) chosen.add(id);
        break;
      }
      // ganzes Wort: danach kein Buchstabe und keine Ziffer
      if (found || /[\p{L}\p{N}]/u.test(t.charAt(i + 1 + n))) continue;
      found = true;
      if (names.get(key)) ids.add(names.get(key));
    }
  }
  return new Set([...chosen, ...ids]); // Ausgewählte zuerst: Begrenzt jemand die Zahl, fallen sie zuletzt weg
}

const onlineOn = (boardId, uid) => [...(boards.rooms.get(boardId)?.values() || [])].some((c) => c.uid === String(uid));

function pushLive(uid, item) {
  for (const room of boards.rooms.values()) {
    for (const c of room.values()) if (c.uid === String(uid)) boards.send(c.res, { type: 'notify', item });
  }
}

const SUBJECT = {
  mention: (a) => `${a} hat dich erwähnt`,
  reply: (a) => `${a} hat auf einen Kommentar geantwortet`,
  comment: (a) => `${a} hat einen Kommentar geschrieben`,
  task: (a) => `${a} hat dir einen Kommentar zugewiesen`,
  review: (a) => `${a} bittet dich um eine Prüfung`,
  review_result: (a) => `${a} hat über deine Prüfung entschieden`,
  review_approved: (a) => `${a} hat deine Prüfung genehmigt`,
  review_rejected: (a) => `${a} hat deine Prüfung abgelehnt`,
  review_changes: (a) => `${a} hat deine Prüfung mit Änderungen angenommen`,
  review_due: () => 'Die Frist einer Prüfung ist abgelaufen',
  mention_all: (a) => `${a} hat alle erwähnt`,
  mention_text: (a) => `${a} hat dich auf einem Board erwähnt`,
  assigned: (a) => `${a} hat dich als zuständig eingetragen`,
  due_soon: () => 'Bald fällig: Du bist zuständig',
  board_news: (a) => `${a} hat eine Statusmeldung geschrieben`,
  chat_mention: (a) => `${a} hat dich im Board-Chat erwähnt`,
  chat_reply: (a) => `${a} hat dir im Board-Chat geantwortet`,
};

// Direkt zum Kommentar, zur Nachricht im Chat (elementId ist dort ihre Nummer) bzw. ins Prüfungen-Panel
const isChat = (kind) => kind.startsWith('chat_');
const elementHash = (kind, id) => (kind === 'board_news' ? '#news' : id ? `#${kind.startsWith('review') ? 'review' : isChat(kind) ? 'chat' : 'el'}=${encodeURIComponent(id)}` : '');
const linkText = (kind) => (kind.startsWith('review') ? 'Zur Prüfung' : isChat(kind) ? 'Zum Chat' : ['mention_text', 'assigned', 'due_soon'].includes(kind) ? 'Zum Element' : kind === 'board_news' ? 'Zu den Neuigkeiten' : 'Zum Kommentar');

const nameOf = (u) => u.display_name || u.username;
/** Name mit Zusatz in der gerade geltenden Sprache, für E-Mail und Webhook */
const called = (u) => (u ? nameOf(u) + (u.role === 'guest' ? tr(' (Gast)') : '') : '');

// Legt Benachrichtigungen an (nicht für die handelnde Person selbst und nur für Personen mit Zugriff auf das Board).
// origin: Basisadresse für Links in E-Mails (oder null), actor null: ohne handelnde Person (Mahnung)
// quiet: nur in die Glocke. Ein Beitrag mit „@Alle“ darf nicht zu hunderten E-Mails und Webhook-Aufrufen werden.
async function create({ boardId, boardName, kind, actor, elementId, excerpt, userIds, origin, quiet = false }) {
  const targets = [...new Set([...userIds].map(String))].filter((id) => id !== String(actor?.id) && /^\d{1,18}$/.test(id));
  if (!targets.length) return;
  const users = (await db.query(`SELECT * FROM users WHERE id = ANY($1::bigint[]) AND status = 'active'`, [targets])).rows;
  if (!quiet && actor) {
    try {
      auth.rateLimit('notify-out:' + actor.id, LOUD_HOUR, 3600000, users.length);
    } catch (e) {
      if (!e.status) throw e;
      quiet = true;
    }
  }
  const s = await settings.get();
  const mailOk = s.collab.mentionEmails && (await settings.mailConfigured());
  const actorName = actor ? nameOf(actor) + (actor.role === 'guest' ? ' (Gast)' : '') : ''; // gespeichert deutsch, der Browser übersetzt den Zusatz (guestName)
  for (const u of users) {
    if (u.role === 'guest') continue;
    const { role } = await boards.access(boardId, u);
    if (!role) continue;
    const row = await db.one(
      `INSERT INTO notifications (user_id, board_id, kind, actor_id, actor_name, element_id, excerpt)
       VALUES ($1, $2, $3, $4, $5, $6, $7) RETURNING id, created_at`,
      [u.id, boardId, kind, !actor || actor.role === 'guest' ? null : actor.id, actorName, elementId, String(excerpt || '').slice(0, 300)]);
    pushLive(u.id, {
      id: String(row.id), kind, boardId, boardName, actor: actorName, elementId, excerpt: String(excerpt || '').slice(0, 300),
      createdAt: new Date(row.created_at).getTime(), read: false,
    });
    if (quiet) continue;
    // Eigener Webhook der Person (z. B. Chat-Kanal) – unabhängig von E-Mail und Anwesenheit
    webhooks.forUser(u.id, kind, () => {
      const title = fill(tr(SUBJECT[kind]('{0}')), called(actor));
      return {
        title, text: fill(tr('{0} – Board „{1}“: „{2}“'), title, boardName, String(excerpt || '').slice(0, 300)),
        url: origin ? `${origin}/board/${boardId}${elementHash(kind, elementId)}` : null, linkText: tr(linkText(kind)),
      };
    });
    // E-Mail nur, wenn die Person gerade nicht im Board ist – und nicht öfter als alle zehn Minuten je Board
    const key = `${u.id}:${boardId}`;
    if (!mailOk || u.role === 'guest' || !u.email || u.notify_email === false || !origin || onlineOn(boardId, u.id)) continue;
    if (Date.now() - (lastMail.get(key) || 0) < MAIL_PAUSE_MS) continue;
    lastMail.set(key, Date.now());
    const url = `${origin}/board/${boardId}${elementHash(kind, elementId)}`;
    const subject = SUBJECT[kind](run(u.locale, () => called(actor)));
    mail.sendLater(u, subject, subject,
      [`Board: „${boardName}“`, `„${String(excerpt || '').slice(0, 300)}“`, 'Weitere Hinweise siehst du in der Glocke oben rechts. E-Mail-Benachrichtigungen kannst du in deinem Profil abschalten.'],
      { label: linkText(kind), url });
  }
  if (lastMail.size > 5000 && Date.now() - mailSwept > 60000 && (mailSwept = Date.now())) for (const [k, t] of lastMail) if (Date.now() - t > MAIL_PAUSE_MS) lastMail.delete(k);
}

// Bald Fälliges, gesammelt über alle Boards: höchstens eine E-Mail und eine Nachricht an den eigenen Webhook am Tag. In der Glocke steht es schon.
async function dueSoon({ user, items, total }) {
  const s = await settings.get(), origin = await settings.siteOrigin();
  const one = total === 1;
  const url = !origin ? null : one ? `${origin}/board/${items[0].boardId}${elementHash('due_soon', items[0].elId)}` : `${origin}/#aufgaben`;
  const day = (d) => new Intl.DateTimeFormat(user.locale || 'de', { timeZone: 'UTC', day: '2-digit', month: '2-digit', year: 'numeric' }).format(Date.parse(d + 'T00:00:00Z'));
  const list = items.map((x) => `${day(x.due)}: „${x.label || '–'}“ (${x.boardName})`), rest = total - list.length;
  webhooks.forUser(user.id, 'due_soon', () => ({ title: tr('Bald fällig: Du bist zuständig'), text: [...list, ...(rest ? [`+${rest}`] : [])].join('\n'), url, linkText: tr(one ? 'Zum Element' : 'Meine Aufgaben') }));
  if (!s.collab.mentionEmails || !user.email || user.notify_email === false || !origin || !(await settings.mailConfigured())) return;
  mail.sendLater(user, 'Bald fällig: Du bist zuständig', 'Bald fällig: Du bist zuständig',
    [...[...list, ...(rest ? [`+${rest}`] : [])].map((raw) => ({ raw })), 'Wie lange vorher du erinnert wirst, bestimmst du in deinem Profil.'], { label: one ? 'Zum Element' : 'Meine Aufgaben', url });
}

// Aufräumen unbenutzter Boards (lib/board-cleanup.js): eine Meldung je Person über alle ihre Boards, ohne board_id. Sie merkt sich nur Kennungen. Die Namen
// stammen beim Lesen aus den Boards, die der Person dann noch gehören, auch im Papierkorb; gehört ihr keines mehr, erscheint sie nicht (reachable).
// m: { kind, to, own, boards: [{ id, name, own, movesAt }] }. own: Die Boards gehören der Person selbst. Aus dem Papierkorb holt sie sonst nur der Besitzer zurück,
// Mitbesitzer sehen sie dort nicht. In der Transaktion c; liefert, was danach zu tun ist. mail: Die E-Mail dazu steht noch aus, siehe owedMails.
const NOTED = 500;
const CLEANUP = {
  board_unused: { title: 'Unbenutzte Boards werden bald aufgeräumt', hash: () => '#unbenutzt', link: () => 'Boards ansehen' },
  board_tidied: { title: 'Unbenutzte Boards wurden aufgeräumt', hash: (to) => (to === 'trash' ? '#papierkorb' : '#archiv'), link: (to) => (to === 'trash' ? 'Zum Papierkorb' : 'Zum Archiv') },
};
const OTHERS_TRASH = 'Nur der Besitzer kann sie aus dem Papierkorb zurückholen. Bitte wende dich an ihn, wenn ihr sie noch braucht.';
const othersTrash = ({ kind, to, own }) => kind === 'board_tidied' && to === 'trash' && !own;
async function cleanupNote(c, user, m) {
  const { kind, to, boards: list } = m;
  const details = { to, boards: list.slice(0, NOTED).map((b) => b.id), more: Math.max(0, list.length - NOTED), mail: true };
  const { id } = (await c.query('INSERT INTO notifications (user_id, kind, details) VALUES ($1, $2, $3) RETURNING id', [user.id, kind, details])).rows[0];
  return async () => {
    const n = await db.one(`SELECT n.*, ${CLEANUP_COLUMNS} FROM notifications n WHERE n.id = $1`, [id]);
    if (n?.cleanup_names) pushLive(user.id, view(n)); // sonst hat sich eben alles erledigt
    const origin = await settings.siteOrigin(), { title, hash, link } = CLEANUP[kind];
    webhooks.forUser(user.id, kind, () => ({ title: tr(title), text: list.slice(0, 20).map((b) => b.name).join('\n') + (list.length > 20 ? `\n+${list.length - 20}` : '') + (othersTrash(m) ? `\n${tr(OTHERS_TRASH)}` : ''), url: origin && !othersTrash(m) ? `${origin}/${hash(to)}` : null, linkText: tr(link(to)) }));
  };
}

/** Meldungen, deren E-Mail noch aussteht, auch von vor einem Neustart. Was so lange liegt, ist überholt. */
const owedMails = async () => (await db.query(`SELECT id FROM notifications WHERE kind = ANY($1::text[]) AND details ? 'mail' AND created_at > now() - interval '3 days' ORDER BY id`, [Object.keys(CLEANUP)])).rows.map((r) => r.id);

/**
 * Angaben für cleanupMail zu einer solchen Meldung, nach heutigem Stand. Der Vermerk fällt schon jetzt, vor dem Versand: Bricht der Server mittendrin ab, fehlt
 * die E-Mail eher, als dass sie doppelt kommt. null: Es ist keine mehr zu verschicken.
 */
async function takeMail(id) {
  const n = await db.one(`UPDATE notifications SET details = details - 'mail' WHERE id = $1 AND details ? 'mail' RETURNING *`, [id]);
  const user = n && await db.one(`SELECT * FROM users WHERE id = $1 AND status = 'active'`, [n.user_id]);
  if (!user) return null;
  const rows = (await db.query(`SELECT l.*, COALESCE(o.display_name, o.username) AS owner, c.noticed_at, c.runs, c.last_day
    FROM notifications n CROSS JOIN LATERAL (SELECT cb.id, cb.name, cb.owner_id, GREATEST(cb.used_at, cb.updated_at) AS used_at, i.at ${TIDIED}) l
    LEFT JOIN users o ON o.id = l.owner_id LEFT JOIN board_cleanup c ON c.board_id = l.id WHERE n.id = $1 ORDER BY l.at`, [id])).rows;
  if (!rows.length) return null;
  const hidden = await externals.hiddenFrom(n.user_id), mine = (b) => String(b.owner_id) === String(n.user_id);
  return { user, uid: n.user_id, kind: n.kind, to: n.details.to, own: rows.some(mine), more: n.details.more || 0,
    boards: rows.map((b) => ({ ...b, own: mine(b), owner: hidden.has(String(b.owner_id)) ? null : b.owner })) };
}

/** Liefert, ob der Mailserver die E-Mail angenommen hat. false: Es war keine zu verschicken (abgeschaltet, keine Adresse). */
async function cleanupMail(m) {
  const { user, kind, to, boards: list, more = 0 } = m;
  const s = await settings.get(), origin = await settings.siteOrigin();
  if (!s.collab.mentionEmails || !user.email || user.notify_email === false || !origin || !(await settings.mailConfigured())) return false;
  const day = (d) => new Intl.DateTimeFormat(user.locale || 'de', { day: '2-digit', month: '2-digit', year: 'numeric' }).format(new Date(d));
  const { title, hash, link } = CLEANUP[kind], days = s.collab.trashDays;
  const called = (b) => (othersTrash(m) && b.owner ? run(user.locale, () => fill(tr('„{0}“ (Besitzer: {1})'), b.name, b.owner)) : `„${b.name}“`);
  const names = list.slice(0, 20).map((b) => ({ raw: b.movesAt ? `${day(b.movesAt)}: „${b.name}“` : called(b) })), rest = Math.max(0, list.length - 20) + more;
  if (rest) names.push({ raw: `+${rest}` });
  const text = kind === 'board_tidied'
    ? [to === 'trash' ? 'Diese Boards hat lange niemand benutzt. Sie liegen jetzt im Papierkorb:' : 'Diese Boards hat lange niemand benutzt. Sie liegen jetzt im Archiv:', ...names,
      ...(othersTrash(m) ? [`Im Papierkorb werden sie nach ${days} Tagen endgültig gelöscht.`] : []),
      othersTrash(m) ? OTHERS_TRASH : to === 'trash' ? `Aus dem Papierkorb kannst du sie ${days} Tage lang zurückholen, danach werden sie endgültig gelöscht.` : 'Im Archiv bleiben sie lesbar, und du kannst sie jederzeit zurückholen.']
    : [to === 'trash' ? 'Diese Boards hat lange niemand benutzt. Ab dem genannten Tag kommen sie in den Papierkorb:' : 'Diese Boards hat lange niemand benutzt. Ab dem genannten Tag kommen sie ins Archiv:', ...names,
      ...(to === 'trash' ? [`Im Papierkorb werden sie nach ${days} Tagen endgültig gelöscht.`] : []),
      ...(to === 'trash' && list.some((b) => !b.own) ? ['Bist du nur Mitbesitzer, kann dort nur der Besitzer das Board zurückholen.'] : []),
      'Willst du ein Board behalten, öffne es oder wähle in der Liste „Behalten“.'];
  await mail.send(user, title, title, text, othersTrash(m) ? null : { label: link(to), url: `${origin}/${hash(to)}` });
  return true;
}

// Einladung in ein Team: Glocke, live und (sofern erlaubt) per E-Mail
async function teamInvite({ target, actor, team, origin }) {
  const actorName = actor.display_name || actor.username;
  const row = await db.one(
    `INSERT INTO notifications (user_id, team_id, kind, actor_id, actor_name, excerpt) VALUES ($1, $2, 'team_invite', $3, $4, $5) RETURNING id, created_at`,
    [target.id, team.id, actor.id, actorName, String(team.name).slice(0, 300)]);
  pushLive(target.id, { id: String(row.id), kind: 'team_invite', teamId: String(team.id), actor: actorName, excerpt: team.name, createdAt: new Date(row.created_at).getTime(), read: false });
  webhooks.forUser(target.id, 'team_invite', () => ({
    title: tr('Einladung in ein Team'), text: fill(tr('{0} lädt dich in das Team „{1}“ ein.'), actorName, team.name),
    url: origin ? `${origin}/#einladungen` : null, linkText: tr('Einladung ansehen'),
  }));
  const s = await settings.get();
  if (s.collab.mentionEmails && target.email && target.notify_email !== false && origin && (await settings.mailConfigured())) {
    mail.sendLater(target, `Einladung in das Team „${team.name}“`, 'Du wurdest in ein Team eingeladen',
      [`${actorName} lädt dich in das Team „${team.name}“ ein.`, 'Als Mitglied siehst du die Boards des Teams. Annehmen oder ablehnen kannst du die Einladung auf der Startseite.'],
      { label: 'Einladung ansehen', url: `${origin}/#einladungen` });
  }
}

// Ein Board wurde mit dieser Person geteilt: immer in die Glocke, auch ohne Mailserver. Die E-Mail verschickt der Aufrufer.
async function boardShared({ target, actor, boardId, boardName }) {
  const actorName = actor.display_name || actor.username;
  const excerpt = String(boardName || '').slice(0, 300);
  const row = await db.one(
    `INSERT INTO notifications (user_id, board_id, kind, actor_id, actor_name, excerpt) VALUES ($1, $2, 'board_shared', $3, $4, $5) RETURNING id, created_at`,
    [target.id, boardId, actor.id, actorName, excerpt]);
  pushLive(target.id, { id: String(row.id), kind: 'board_shared', boardId, boardName, actor: actorName, excerpt, createdAt: new Date(row.created_at).getTime(), read: false });
}

// Besitzwechsel und Zugriffsanfragen: Glocke, live und – nach den Einstellungen der Administration und der Person – per E-Mail.
// boardId null: Die Meldung nennt kein Board (abgelehnte Anfrage einer Person ohne Zugriff). mailText: { subject, title, lines, label, hash }
async function boardEvent({ target, actor, kind, boardId = null, boardName = '', excerpt = '', origin = null, mailText = null }) {
  const actorName = actor.display_name || actor.username || '';
  const text = String(excerpt || '').slice(0, 300);
  const row = await db.one(
    `INSERT INTO notifications (user_id, board_id, kind, actor_id, actor_name, excerpt) VALUES ($1, $2, $3, $4, $5, $6) RETURNING id, created_at`,
    [target.id, boardId, kind, actor.id, actorName, text]);
  pushLive(target.id, { id: String(row.id), kind, boardId, boardName: boardId ? boardName : '', actor: actorName, excerpt: text, createdAt: new Date(row.created_at).getTime(), read: false });
  if (!mailText || !target.email || target.notify_email === false || !origin) return;
  const s = await settings.get();
  if (!s.collab.mentionEmails || !(await settings.mailConfigured())) return;
  mail.sendLater(target, mailText.subject, mailText.title, [...mailText.lines, 'Weitere Hinweise siehst du in der Glocke oben rechts. E-Mail-Benachrichtigungen kannst du in deinem Profil abschalten.'],
    boardId ? { label: mailText.label || 'Board öffnen', url: `${origin}/board/${boardId}${mailText.hash || ''}` } : undefined);
}

// In einen Arbeitsbereich kam jemand dazu oder bekam dort mehr Rechte (uid oder team, neue Rolle role): Wer dort Boards besitzt oder mitbesitzt,
// erfährt es in der Glocke. Eine Meldung je Arbeitsbereich, eine ungelesene wird ergänzt statt vermehrt, nie per E-Mail oder Webhook.
// Personen, die jemand als Externe nicht sehen soll, stehen ohne Namen darin, auch wenn sie selbst handeln.
const LISTED = 5;
async function workspaceAccess({ workspaceId, actor, uid = null, team = null, role }) {
  try {
    const at = await db.one(`SELECT w.name, COALESCE((SELECT t.name FROM teams t WHERE t.id = $2), (SELECT COALESCE(u.display_name, u.username) FROM users u WHERE u.id = $3)) AS who FROM workspaces w WHERE w.id = $1`, [workspaceId, team, uid]);
    if (!at) return;
    const owners = (await db.query(
      `SELECT o.uid FROM (SELECT b.owner_id AS uid FROM workspace_boards wb JOIN boards b ON b.id = wb.board_id AND b.deleted_at IS NULL WHERE wb.workspace_id = $1
          UNION SELECT m.user_id FROM workspace_boards wb JOIN boards b ON b.id = wb.board_id AND b.deleted_at IS NULL JOIN board_members m ON m.board_id = b.id AND m.role = 'owner' WHERE wb.workspace_id = $1) o
         JOIN users u ON u.id = o.uid AND u.status = 'active' WHERE o.uid <> $2 AND o.uid IS DISTINCT FROM $3::bigint`, [workspaceId, actor.id, uid])).rows.map((r) => String(r.uid));
    for (const to of owners) {
      const hidden = await externals.hiddenFrom(to);
      const entry = { key: team ? 't' + team : 'u' + uid, name: uid && hidden.has(String(uid)) ? null : at.who, team: !!team, role };
      const by = hidden.has(String(actor.id)) ? null : actor.display_name || actor.username;
      const { row, fresh } = await db.tx(async (c) => {
        const old = (await c.query(`SELECT id, details FROM notifications WHERE user_id = $1 AND workspace_id = $2 AND kind = 'workspace_access' AND read_at IS NULL ORDER BY id DESC LIMIT 1 FOR UPDATE`, [to, workspaceId])).rows[0];
        const all = [entry, ...(old?.details?.people || []).filter((p) => p.key !== entry.key)];
        const details = JSON.stringify({ people: all.slice(0, LISTED), more: (old?.details?.more || 0) + Math.max(0, all.length - LISTED) });
        const res = old ? await c.query('UPDATE notifications SET actor_id = $2, actor_name = $3, details = $4, created_at = now() WHERE id = $1 RETURNING *', [old.id, actor.id, by, details])
          : await c.query(`INSERT INTO notifications (user_id, workspace_id, kind, actor_id, actor_name, details) VALUES ($1, $2, 'workspace_access', $3, $4, $5) RETURNING *`, [to, workspaceId, actor.id, by, details]);
        return { row: res.rows[0], fresh: !old };
      });
      if (fresh) pushLive(to, view({ ...row, ...(await db.one(`SELECT ${WORKSPACE_COLUMNS} FROM notifications n WHERE n.id = $1`, [row.id])) }));
    }
  } catch (err) {
    log.warn('Besitzer konnten über Änderungen im Arbeitsbereich nicht benachrichtigt werden', { workspaceId, err }); // Die Änderung selbst gilt
  }
}

// Wohin die Meldung führt: in den Arbeitsbereich, wenn die Person dazugehört, sonst zu einem eigenen Board darin
const OWN_THERE = `SELECT ob.id FROM workspace_boards ow JOIN boards ob ON ob.id = ow.board_id AND ob.deleted_at IS NULL
  WHERE ow.workspace_id = n.workspace_id AND (ob.owner_id = n.user_id OR EXISTS (SELECT 1 FROM board_members om WHERE om.board_id = ob.id AND om.user_id = n.user_id AND om.role = 'owner'))`;
const WORKSPACE_COLUMNS = `(SELECT w.name FROM workspaces w WHERE w.id = n.workspace_id) AS workspace_name,
  EXISTS (SELECT 1 FROM workspace_grants wg WHERE wg.workspace_id = n.workspace_id AND wg.user_id = n.user_id) AS workspace_member, (${OWN_THERE} ORDER BY ob.id LIMIT 1) AS workspace_board`;

// Boards einer Meldung zum Aufräumen, die der Person heute noch gehören. Eine Ankündigung nennt nur, was noch vorgemerkt ist: Behaltenes und seither Benutztes entfällt.
// Eine Meldung danach nennt nur, was seither ohne Unterbrechung im Archiv oder im Papierkorb liegt: Zurückgeholtes entfällt.
const TIDIED = `FROM jsonb_array_elements_text(n.details->'boards') WITH ORDINALITY i(id, at) JOIN boards cb ON cb.id = i.id
  AND (cb.owner_id = n.user_id OR EXISTS (SELECT 1 FROM board_members om WHERE om.board_id = cb.id AND om.user_id = n.user_id AND om.role = 'owner'))
  AND (n.kind <> 'board_tidied' OR COALESCE(CASE WHEN n.details->>'to' = 'trash' THEN cb.deleted_at WHEN cb.deleted_at IS NULL THEN cb.archived_at END <= n.created_at, false))
  AND (n.kind <> 'board_unused' OR EXISTS (SELECT 1 FROM board_cleanup bc WHERE bc.board_id = cb.id AND bc.moved_to IS NULL AND bc.noticed_at <= n.created_at AND GREATEST(cb.used_at, cb.updated_at) <= bc.noticed_at))`;
const CLEANUP_COLUMNS = `(SELECT jsonb_agg(cb.name ORDER BY i.at) ${TIDIED}) AS cleanup_names, (SELECT bool_or(cb.owner_id = n.user_id) ${TIDIED}) AS cleanup_own`;
const cleanupText = (n) => {
  const names = n.cleanup_names || [], rest = Math.max(0, names.length - 3) + (n.details.more || 0);
  return names.slice(0, 3).join(', ') + (rest ? ` +${rest}` : '');
};

const view = (n) => ({
  id: String(n.id), kind: n.kind, boardId: n.board_id, teamId: n.team_id ? String(n.team_id) : null, boardName: boards.cache.get(n.board_id)?.name || n.board_name || '',
  actor: n.actor_name || '', elementId: n.element_id, excerpt: CLEANUP[n.kind] ? cleanupText(n) : n.excerpt || '', createdAt: new Date(n.created_at).getTime(), read: !!n.read_at,
  ...(n.workspace_id ? { workspace: { id: String(n.workspace_id), name: n.workspace_name || '', member: !!n.workspace_member, boardId: n.workspace_board || null },
    people: (n.details?.people || []).map((p) => ({ name: p.name, team: p.team, role: p.role })), more: n.details?.more || 0 } : {}),
  ...(CLEANUP[n.kind] ? { tidied: n.details.to, own: !!n.cleanup_own } : {}),
});

// Änderungen an einem abonnierten Board (gebündelt durch board-follows.js). names: wer geändert hat, tell: Glocke, mail: E-Mail ist fällig.
// Eine noch ungelesene Meldung wird aufgefrischt. Was geändert wurde, steht nicht darin: Es könnte inzwischen verborgen sein.
async function boardChanges({ user, boardId, boardName, names, origin, tell, mail: mailDue }) {
  const url = origin ? `${origin}/board/${boardId}` : null;
  if (tell) {
    const old = await db.one(`UPDATE notifications SET actor_name = $3, created_at = now() WHERE user_id = $1 AND board_id = $2 AND kind = 'board_changes' AND read_at IS NULL RETURNING id`, [user.id, boardId, names]);
    if (!old) {
      const row = await db.one(`INSERT INTO notifications (user_id, board_id, kind, actor_name) VALUES ($1, $2, 'board_changes', $3) RETURNING id, created_at`, [user.id, boardId, names]);
      pushLive(user.id, { id: String(row.id), kind: 'board_changes', boardId, boardName, actor: names, excerpt: '', createdAt: new Date(row.created_at).getTime(), read: false });
      webhooks.forUser(user.id, 'board_changes', () => ({ title: tr('Neue Änderungen auf einem Board'), text: fill(tr('Neue Änderungen auf dem Board „{0}“ von {1}'), boardName, names), url, linkText: tr('Board öffnen') }));
    }
  }
  if (mailDue && url && user.email) {
    mail.sendLater(user, `Neue Änderungen auf dem Board „${boardName}“`, 'Neue Änderungen auf einem Board',
      [`Board: „${boardName}“`, `Geändert von: ${names}`, 'Du hast dieses Board abonniert. Das Abo beendest du dort unter „Aktivität“, wie oft E-Mails kommen, bestimmst du in deinem Profil.'],
      { label: 'Board öffnen', url });
  }
}

// Meldungen zu Prüfungen tragen den Titel des Elements, Erwähnungen auf dem Board seinen Text, Meldungen zu Kommentaren einen Auszug. Sie erscheinen
// nur, solange die Person Board und Element sehen darf (Papierkorb, verborgene Bereiche). Zu gelöschten Kommentaren und zu verborgen Gelöschtem gibt
// es keine Meldungen mehr (seal in deleted-elements.js); bis das gespeichert ist, hält sie der Stand im Speicher zurück.
const { COMMENT_KINDS } = require('./deleted-elements');
async function unseen(userId, rows) {
  // Zuständigkeiten gelten wie Kommentare: Zu Gelöschtem gibt es keine Meldung mehr, und sehen genügt
  const comment = (n) => COMMENT_KINDS.includes(n.kind) || n.kind === 'assigned' || n.kind === 'due_soon';
  const list = rows.filter((n) => n.board_id && (n.kind.startsWith('review') || n.kind === 'mention_text' || (comment(n) && n.element_id)));
  if (!list.length) return new Set();
  const user = await db.one('SELECT * FROM users WHERE id = $1', [userId]);
  const ids = [...new Set(list.map((n) => n.board_id))];
  const roles = new Map();
  for (const id of ids) roles.set(id, user ? (await boards.access(id, user)).role : null);
  // Die Glocke fragt jede Minute über viele Boards: Geladen wird dafür keines
  const asked = new Map(ids.filter((id) => roles.get(id)).map((id) => [id, list.filter((n) => n.board_id === id).map((n) => n.element_id)]));
  const loaded = await require('./cold-boards').look(asked);
  const hidden = new Set();
  for (const n of list) {
    const role = roles.get(n.board_id);
    const b = loaded.get(n.board_id);
    const el = b && b.elements.get(n.element_id);
    if (!role || !b || (el ? !(comment(n) ? boards.canSeeElement : boards.canReview)(b, el, userId, role) : (comment(n) || (b.trash.has(n.element_id) && (b.trash.get(n.element_id)?.concealed ?? true))))) hidden.add(n.id);
  }
  return hidden;
}

// Meldungen nennen Namen und Auszüge. Sie erscheinen darum nur, solange die Person das Board heute öffnen könnte: nicht nach dem Entzug, nicht
// aus dem Papierkorb und nicht hinter einem Kennwort, das sie nicht eingegeben hat. Kommt der Zugriff wieder, sind sie wieder da.
// Dieselben Wege wie in boards.access; Gäste bekommen keine Meldungen.
// Meldungen aus einem Arbeitsbereich gelten, solange dort noch ein eigenes Board liegt.
const reachable = () => `(n.kind NOT IN ('board_unused', 'board_tidied') OR EXISTS (SELECT 1 ${TIDIED})) AND (n.workspace_id IS NULL OR EXISTS (${OWN_THERE})) AND (n.board_id IS NULL OR (b.deleted_at IS NULL AND (b.owner_id = n.user_id OR ${boards.linkOpen('b', 'n.user_id')}
  OR EXISTS (SELECT 1 FROM board_members m WHERE m.board_id = b.id AND m.user_id = n.user_id)
  OR EXISTS (SELECT 1 FROM team_members tm WHERE tm.team_id = b.team_id AND tm.user_id = n.user_id)
  OR ${reaches('b', 'n.user_id')}
  OR EXISTS (SELECT 1 FROM users u WHERE u.id = n.user_id AND ${adminRights.admin('u')}))))`;

const FROM = () => `FROM notifications n LEFT JOIN boards b ON b.id = n.board_id WHERE n.user_id = $1 AND ${reachable()}`;
const SHOWN = 100, CHECKED = 1000; // Ab 100 zeigt die Glocke „99+“: Bis dahin stimmt die Zahl genau, geprüft werden höchstens so viele

async function list(userId, limit = 50) {
  const { rows: all, isNameless } = await watchNameless(() => db.query(
    `SELECT n.*, b.name AS board_name, ${PENDING('n')} AS nameless, ${WORKSPACE_COLUMNS}, ${CLEANUP_COLUMNS} ${FROM()} ORDER BY n.created_at DESC, n.id DESC LIMIT $2`, [userId, Math.max(1, Math.min(100, limit))]));
  for (const n of all) if (NAMELESS.includes(n.kind) && (n.nameless || isNameless(n.board_id, n.element_id))) n.actor_name = ANON.name;
  const hidden = await unseen(userId, all);
  const total = Number((await db.one(`SELECT count(*) AS n ${FROM()} AND n.read_at IS NULL`, [userId])).n);
  const open = all.filter((n) => !n.read_at);
  let gone = open.filter((n) => hidden.has(n.id)).length, seen = open.length - gone;
  // Ungelesene hinter der Liste: Auch darunter zählt nicht, was die Person nicht sehen darf
  if (total > open.length && seen < SHOWN) {
    const listed = new Set(all.map((n) => n.id));
    const older = (await db.query(`SELECT n.id, n.board_id, n.kind, n.element_id ${FROM()} AND n.read_at IS NULL ORDER BY n.created_at DESC, n.id DESC LIMIT ${CHECKED}`, [userId])).rows.filter((n) => !listed.has(n.id));
    for (let i = 0; i < older.length && seen < SHOWN; i += SHOWN) {
      const part = older.slice(i, i + SHOWN), away = (await unseen(userId, part)).size;
      gone += away;
      seen += part.length - away;
    }
  }
  return {
    unread: Math.max(0, total - gone),
    items: all.filter((n) => !hidden.has(n.id)).map(view),
  };
}

async function markRead(userId, { ids, all, boardId, elementId }) {
  if (all) return db.query('UPDATE notifications SET read_at = now() WHERE user_id = $1 AND read_at IS NULL', [userId]);
  if (boardId && elementId) {
    return db.query('UPDATE notifications SET read_at = now() WHERE user_id = $1 AND board_id = $2 AND element_id = $3 AND read_at IS NULL', [userId, boardId, elementId]);
  }
  const list = (Array.isArray(ids) ? ids : []).map(String).filter((x) => /^\d{1,18}$/.test(x)).slice(0, 200);
  if (list.length) await db.query('UPDATE notifications SET read_at = now() WHERE user_id = $1 AND id = ANY($2::bigint[])', [userId, list]);
}

// Stündlich, siehe setup.js
const cleanup = () => db.patient(`DELETE FROM notifications WHERE created_at < now() - $1 * interval '1 day'`, [KEEP_DAYS]);

// Dieselbe Liste, wie diese Person sie sehen darf (externe Teammitglieder: siehe externals.js)
const boardPeopleFor = async (boardId, viewer) => externals.visibleOn(boardId, viewer, await boardPeople(boardId));

module.exports = { dueSoon, cleanupNote, cleanupMail, owedMails, takeMail, MAX_MENTIONS, mentionsSpent, workspaceAccess, boardPeople, boardPeopleFor, mentionedIds, create, teamInvite, boardShared, boardEvent, boardChanges, onlineOn, list, markRead, cleanup };
