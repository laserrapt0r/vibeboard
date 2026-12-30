'use strict';
const log = require('./log').child('webhooks');
// Chat-Anbindung per Webhook (Microsoft Teams, Slack, Matrix oder allgemein JSON).
// Der Server ruft dabei fremde Adressen auf. Schutz vor Missbrauch (SSRF):
//   – nur https (http nur, wenn interne Adressen ausdrücklich erlaubt sind), keine Zugangsdaten in der Adresse
//   – die Zieladresse wird aufgelöst und geprüft: erreichbar sind nur öffentliche Adressen, private Netze erst, wenn die
//     Administration sie freigibt; Loopback, Link-Local und Metadaten-Dienste bleiben immer gesperrt
//   – die Verbindung geht genau an die geprüfte IP-Adresse (kein erneutes Auflösen → kein DNS-Rebinding)
//   – keine Weiterleitungen, kurze Zeitlimits, Antwort wird verworfen
// Protokolliert wird nur der Hostname, nie die Adresse (sie enthält meist ein Geheimnis).
const http = require('http');
const https = require('https');
const db = require('./db');
const i18n = require('./i18n');
const settings = require('./settings');
const credentials = require('./credentials');
const { isPublic, isIntranet, lookupAll, pinned } = require('./net-guard');
const { outbox } = require('./outbox');

const USER_EVENTS = { mention: 'Erwähnungen', reply: 'Antworten', task: 'Zuweisungen', team_invite: 'Team-Einladungen', review: 'Prüfungen', board_changes: 'Änderungen an abonnierten Boards', board_news: 'Statusmeldungen abonnierter Boards', board_unused: 'Aufräumen unbenutzter Boards' };
// Benachrichtigungsarten, die unter einem gemeinsamen Ereignis laufen
const EVENT_OF = { review_approved: 'review', review_rejected: 'review', review_changes: 'review', review_due: 'review', mention_text: 'mention', assigned: 'task', due_soon: 'task', chat_mention: 'mention', chat_reply: 'reply', comment: 'reply', board_tidied: 'board_unused' };
const TEAM_EVENTS = { board_shared: 'Board für das Team freigegeben', retro_summary: 'Retro-Zusammenfassungen' };
const FORMATS = ['generic', 'slack', 'teams', 'matrix'];
const MAX_PER_OWNER = 10;
const DISABLE_AFTER = 20; // aufeinanderfolgende Fehler

function fail(message, status = 400) {
  return Object.assign(new Error(message), { status });
}

async function checkUrl(raw) {
  const s = (await settings.get()).collab;
  if (String(raw).length > 2000) throw fail('Die Adresse ist zu lang.');
  let u;
  try {
    u = new URL(String(raw || '').trim());
  } catch {
    throw fail('Bitte gib eine gültige Webhook-Adresse an.');
  }
  if (u.protocol !== 'https:' && !(u.protocol === 'http:' && s.webhookPrivate)) throw fail('Webhook-Adressen müssen mit https:// beginnen.');
  if (u.username || u.password) throw fail('Die Adresse darf keine Zugangsdaten enthalten.');
  return u;
}

// Zieladresse auflösen und prüfen; liefert die zu verwendende IP
async function resolveTarget(u) {
  const s = (await settings.get()).collab;
  let addrs;
  try {
    addrs = await lookupAll(u.hostname);
  } catch {
    throw fail('Der Hostname lässt sich nicht auflösen.');
  }
  if (!addrs.length) throw fail('Der Hostname lässt sich nicht auflösen.');
  if (!addrs.every((a) => (s.webhookPrivate ? isIntranet : isPublic)(a.address))) {
    // Was auch die Freigabe nicht öffnet, soll niemand mit ihr zu lösen versuchen
    throw fail(addrs.every((a) => isIntranet(a.address)) ? 'Webhooks an interne Adressen sind nicht erlaubt (Administration → Zusammenarbeit).'
      : 'Webhooks an localhost und an reservierte Adressen sind nicht erlaubt. Verwende die Adresse im internen Netz.', 403);
  }
  return addrs[0];
}

// Meldungen enthalten Texte von Personen (Kommentare, Namen von Boards), Chat-Dienste lesen darin Auszeichnungen. Ein unsichtbares Zeichen
// (U+200B) trennt, was einen Link hinter anderem Text versteckt, HTML beginnt oder alle im Kanal benachrichtigt. Lesbar bleibt alles.
// Rundrufe gelten auch neben Satzzeichen und „_“ als solche, in E-Mail-Adressen (info@all.example) nicht.
const plainMarks = (s) => String(s ?? '').replace(/\](?=[([:])|(?<![\p{L}\p{N}])@(?=(?:all|channel|everyone|here|room)(?![\p{L}\p{N}]))/giu, '$&\u200b');
const noHtml = (s) => plainMarks(s).replace(/<(?=[a-z/!?])/gi, '$&\u200b');
// Slack, Mattermost und Rocket.Chat: <…> kennzeichnet dort Links und Rundrufe
const slackText = (s) => plainMarks(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

function payload(format, message) {
  const mask = { slack: slackText, teams: noHtml, matrix: noHtml }[format] || ((s) => s);
  const msg = { ...message, title: mask(message.title), text: mask(message.text) };
  const text = msg.url ? `${msg.text}\n${msg.url}` : msg.text;
  switch (format) {
    case 'slack':
      return { text: msg.url ? `${msg.text}\n<${msg.url}|${msg.linkText || i18n.tr('Öffnen')}>` : msg.text };
    case 'teams':
      // Ältere Connectoren lesen „text“, Workflows („Bei Webhook-Anfrage im Kanal posten“) die Adaptive Card
      return {
        text,
        type: 'message',
        attachments: [{
          contentType: 'application/vnd.microsoft.card.adaptive',
          content: {
            $schema: 'http://adaptivecards.io/schemas/adaptive-card.json', type: 'AdaptiveCard', version: '1.4',
            body: [{ type: 'TextBlock', text: msg.title || 'vibeboard', weight: 'Bolder', wrap: true }, { type: 'TextBlock', text: msg.text, wrap: true }],
            ...(msg.url ? { actions: [{ type: 'Action.OpenUrl', title: msg.linkText || i18n.tr('Öffnen'), url: msg.url }] } : {}),
          },
        }],
      };
    case 'matrix':
      return { text, msgtype: 'm.notice', username: 'vibeboard' };
    default:
      return { event: msg.event, title: msg.title || '', text: msg.text, url: msg.url || null, at: new Date().toISOString(), ...(msg.data ? { data: msg.data } : {}) };
  }
}

async function post(urlStr, body) {
  const u = await checkUrl(urlStr);
  const target = await resolveTarget(u);
  const data = Buffer.from(JSON.stringify(body));
  const mod = u.protocol === 'https:' ? https : http;
  return new Promise((resolve, reject) => {
    const req = mod.request({
      protocol: u.protocol, hostname: u.hostname, port: u.port || undefined, path: u.pathname + u.search, method: 'POST',
      headers: { 'Content-Type': 'application/json', 'Content-Length': data.length, 'User-Agent': 'vibeboard-webhook' },
      lookup: pinned(target),
      timeout: 5000,
    }, (res) => {
      // Es zählt nur der Status, der Inhalt wird nicht gelesen
      clearTimeout(timer);
      res.on('error', () => {});
      if (res.statusCode >= 200 && res.statusCode < 300) resolve(res.statusCode);
      else reject(fail(`Antwort ${res.statusCode}`));
      req.destroy();
    });
    // Gesamtzeit vom Verbindungsaufbau bis zur Antwort: „timeout“ allein zählt nur Pausen und ließe sich mit einzelnen Bytes hinhalten
    const timer = setTimeout(() => req.destroy(fail('Zeitüberschreitung')), 10000);
    req.on('timeout', () => req.destroy(fail('Zeitüberschreitung')));
    req.on('error', (e) => {
      clearTimeout(timer);
      if (e.status) return reject(e);
      // Der genaue Grund bleibt im Protokoll: Er verriete sonst Einzelheiten über das Netz des Servers
      log.debug('Webhook-Verbindung fehlgeschlagen', { code: e.code });
      reject(fail(/CERT|SIGNATURE|SELF_SIGNED|ALTNAME|SSL|TLS/.test(String(e.code)) ? 'Das Zertifikat des Servers wird nicht anerkannt.' : 'Verbindung fehlgeschlagen'));
    });
    req.end(data);
  });
}

async function deliver(hook, event, say) {
  const url = credentials.webhookUrl(hook);
  // Nichts am Webhook ändern: Mit dem richtigen Schlüssel geht er wieder
  if (url === null) return log.warn('Webhook übersprungen: Seine Adresse lässt sich nicht entschlüsseln', { webhookId: hook.id, event });
  const host = (() => {
    try {
      return new URL(url).hostname;
    } catch {
      return '?';
    }
  })();
  try {
    const status = await post(url, i18n.run(hook.locale, () => payload(hook.format, { ...say(), event })));
    await db.query('UPDATE webhooks SET last_at = now(), last_status = $2, failures = 0 WHERE id = $1', [hook.id, String(status)]);
    log.debug('Webhook zugestellt', { webhookId: hook.id, host, event });
  } catch (e) {
    await db.query('UPDATE webhooks SET last_at = now(), last_status = $2, failures = failures + 1 WHERE id = $1', [hook.id, String(e.message).slice(0, 120)]).catch(() => {});
    log.warn('Webhook konnte nicht zugestellt werden', { webhookId: hook.id, host, event, reason: e.message });
  }
}

async function enabled() {
  return !!(await settings.get()).collab.webhooks;
}

// Ereignis für eine Person (Benachrichtigungen) bzw. ein Team – läuft im Hintergrund, Fehler blockieren nichts.
// say() liefert { title, text, url, linkText, data } und läuft in der Sprache der empfangenden Person, bei einem Team in der Sprache derer, die für den
// Webhook einsteht. Es übersetzt selbst (i18n.tr): Nur dort ist bekannt, was von Personen stammt.
const LOCALE = (column) => `(SELECT s.locale FROM users s WHERE s.id = l.${column}) AS locale`;
function forUser(userId, event, say) {
  run('u' + userId, `SELECT l.*, ${LOCALE('user_id')} FROM webhooks l WHERE l.user_id = $1 AND $2 = ANY(l.events) AND l.failures < ${DISABLE_AFTER}`, [userId, EVENT_OF[event] || event], event, say);
}

// Webhook eines Teams: Er trägt Namen von Boards und Personen hinaus und gilt darum nur, solange die Person, die für ihn einsteht, das Team verwaltet.
// Sonst ruht er, bis jemand aus der Verwaltung ihn mit einer Testnachricht übernimmt.
const ruled = () => `EXISTS (SELECT 1 FROM users x WHERE x.id = l.created_by AND ${require('./teams').MAY_MANAGE})`;

function forTeam(teamId, event, say) {
  run('t' + teamId, `SELECT l.*, ${LOCALE('created_by')} FROM webhooks l WHERE l.team_id = $1 AND $2 = ANY(l.events) AND l.failures < ${DISABLE_AFTER} AND ${ruled()}`, [teamId, event], event, say);
}

// Ein langsamer Empfänger belegt nur einen Platz, und wer ihn eingetragen hat, sammelt nur begrenzt Wartendes an
const box = outbox('webhooks', { running: 8, each: 1, perKey: 200 });
function run(key, sql, args, event, say) {
  box.put(key, async () => {
    if (!(await enabled())) return;
    const hooks = (await db.query(sql, args)).rows;
    for (const h of hooks) await deliver(h, event, say);
  });
}

/* ---------------- Verwaltung ---------------- */

const pub = (h, url = credentials.webhookUrl(h)) => ({
  id: String(h.id), name: h.name, format: h.format, events: h.events, createdAt: new Date(h.created_at).getTime(),
  // Adresse nur gekürzt anzeigen – sie enthält meist ein Geheimnis
  host: (() => { try { return new URL(url).host; } catch { return ''; } })(),
  lost: url === null,
  lastAt: h.last_at ? new Date(h.last_at).getTime() : null, lastStatus: h.last_status && i18n.tr(h.last_status), failures: h.failures, disabled: h.failures >= DISABLE_AFTER,
});

async function list(owner) {
  if (!owner.teamId) return (await db.query('SELECT * FROM webhooks WHERE user_id = $1 ORDER BY created_at', [owner.userId])).rows.map((h) => pub(h));
  const rows = (await db.query(`SELECT l.*, ${ruled()} AS ruled, (SELECT COALESCE(u.display_name, u.username) FROM users u WHERE u.id = l.created_by) AS by_name
      FROM webhooks l WHERE l.team_id = $1 ORDER BY l.created_at`, [owner.teamId])).rows;
  return rows.map((h) => ({ ...pub(h), by: h.by_name || '', resting: !h.ruled }));
}

async function create(owner, body, userId) {
  if (!(await enabled())) throw fail('Webhooks sind in dieser Installation abgeschaltet.', 403);
  const allowed = owner.teamId ? TEAM_EVENTS : USER_EVENTS;
  const events = [...new Set((Array.isArray(body.events) ? body.events : []).map(String))].filter((e) => Object.hasOwn(allowed, e));
  if (!events.length) throw fail('Bitte wähle mindestens ein Ereignis.');
  const format = FORMATS.includes(body.format) ? body.format : 'generic';
  const u = await checkUrl(body.url);
  await resolveTarget(u);
  const col = owner.teamId ? 'team_id' : 'user_id';
  const { id } = await db.one(`SELECT nextval(pg_get_serial_sequence('webhooks', 'id')) AS id`); // vorab: Die Adresse ist daran gebunden
  const { text, sealed } = credentials.packWebhook({ id, url: u.toString() });
  const row = await db.tx(async (c) => {
    await db.inTurn(c, `webhooks:${col}:${owner.teamId || owner.userId}`);
    const n = Number((await c.query(`SELECT count(*) AS n FROM webhooks WHERE ${col} = $1`, [owner.teamId || owner.userId])).rows[0].n);
    if (n >= MAX_PER_OWNER) throw fail(`Höchstens ${MAX_PER_OWNER} Webhooks möglich.`);
    return (await c.query(`INSERT INTO webhooks (id, ${col}, name, url, sealed, format, events, created_by) VALUES ($1, $2, $3, $4, $5, $6, $7, $8) RETURNING *`,
      [id, owner.teamId || owner.userId, String(body.name || '').trim().slice(0, 60), text, sealed, format, events, userId])).rows[0];
  });
  return pub(row);
}

async function remove(owner, id) {
  if (!/^\d{1,18}$/.test(String(id))) throw fail('Webhook nicht gefunden.', 404);
  const r = await db.one(`DELETE FROM webhooks WHERE id = $1 AND ${owner.teamId ? 'team_id' : 'user_id'} = $2 RETURNING id`, [id, owner.teamId || owner.userId]);
  if (!r) throw fail('Webhook nicht gefunden.', 404);
}

// Testnachricht – setzt bei Erfolg auch einen wegen Fehlern pausierten Webhook zurück
// Bei einem Team steht danach die testende Person für ihn ein (userId)
async function test(owner, id, origin, userId) {
  if (!/^\d{1,18}$/.test(String(id))) throw fail('Webhook nicht gefunden.', 404);
  const h = await db.one(`SELECT * FROM webhooks WHERE id = $1 AND ${owner.teamId ? 'team_id' : 'user_id'} = $2`, [id, owner.teamId || owner.userId]);
  if (!h) throw fail('Webhook nicht gefunden.', 404);
  if (!(await enabled())) throw fail('Webhooks sind in dieser Installation abgeschaltet.', 403);
  const url = credentials.webhookUrl(h);
  if (url === null) throw fail('Die Adresse dieses Webhooks ist nicht mehr lesbar. Entferne ihn und richte ihn neu ein.', 424);
  try {
    await post(url, payload(h.format, { event: 'test', title: 'vibeboard', text: i18n.tr('✅ Testnachricht von vibeboard – der Webhook funktioniert.'), url: origin || null }));
  } catch (e) {
    await db.query('UPDATE webhooks SET last_at = now(), last_status = $2 WHERE id = $1', [h.id, String(e.message).slice(0, 120)]);
    throw fail(`Zustellung fehlgeschlagen: ${i18n.tr(e.message)}`, 422);
  }
  await db.query(`UPDATE webhooks SET last_at = now(), last_status = '200', failures = 0, created_by = CASE WHEN team_id IS NULL THEN created_by ELSE $2 END WHERE id = $1`, [h.id, userId]);
}

module.exports = { forUser, forTeam, list, create, remove, test, enabled, USER_EVENTS, TEAM_EVENTS, FORMATS, payload };
