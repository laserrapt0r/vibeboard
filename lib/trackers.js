'use strict';
const log = require('./log').child('trackers');
// Abgleich von Karten mit Jira und Azure DevOps in beide Richtungen.
// Verglichen wird je Feld und zu dritt: der zuletzt gemeinsame Stand (als Marke, siehe „Gemeinsamer Stand“), die Karte und das Ticket. Hat sich eine
// Seite geändert, folgt die andere; haben sich beide geändert, gewinnt das Ticket, und der Abgleich zählt es als Konflikt.
// Die Änderungszeit sagt dabei nichts: Ein Kommentar im Ticket setzt sie ebenso neu wie der eigene Abgleich.
const crypto = require('crypto');
const db = require('./db');
const { byName } = require('./collate');
const credentials = require('./credentials');
const i18n = require('./i18n');
const boards = require('./boards');
const boardConfig = require('./board-config');
const reviewContent = require('./review-content');
const { sanitizeElement, elementId } = require('./sanitize');

const TIMEOUT = 15000;
const MAX_ISSUES = 500;
const PAGE = 100;
const CARD_W = 300, CARD_H = 140, CARD_GAP = 24, COLS = 5;
const SYNC_MS = 5 * 60000;
const MAX_TAGS = 8; // so viele Schlagwörter fasst eine Karte, weitere bleiben nur im Ticket
const running = new Set();

function fail(message, status = 400) {
  return Object.assign(new Error(message), { status });
}

const checkId = (id) => {
  if (!/^\d{1,18}$/.test(String(id))) throw fail('Verbindung nicht gefunden.', 404);
};

/* ---------------- Verbindungen (Administration) ---------------- */

const publicConn = (c) => ({ id: String(c.id), kind: c.kind, name: c.name, baseUrl: c.base_url, username: c.username, lost: credentials.trackerSecret(c) === null });

async function connections() {
  return (await db.query(`SELECT * FROM tracker_connections ORDER BY ${byName('name')}, id`)).rows.map(publicConn);
}

// Umbrüche und andere Steuerzeichen gehören in kein Token. Ohne Benutzername geht es unverändert in die Kopfzeile, dort ist nur ASCII erlaubt.
function checkSecret(secret, { kind, username }) {
  if (/\p{Cc}/u.test(secret) || (kind !== 'azure' && !username && /[^\x21-\x7e]/.test(secret))) throw fail('Das Token enthält ungültige Zeichen. Bitte trage es neu ein.');
}

async function createConnection(user, body) {
  const kind = body.kind === 'azure' ? 'azure' : 'jira';
  const name = String(body.name || '').trim().slice(0, 80);
  const baseUrl = String(body.baseUrl || '').trim().replace(/\/+$/, '');
  const secret = String(body.secret || '').trim();
  if (!name || !/^https?:\/\/\S+$/i.test(baseUrl) || !secret) throw fail('Bitte gib Name, Adresse und Token an.');
  const username = String(body.username || '').trim().slice(0, 200);
  checkSecret(secret, { kind, username });
  // Die Kennung vorab: Das Token ist an sie und die Adresse gebunden
  const { id } = await db.one(`SELECT nextval(pg_get_serial_sequence('tracker_connections', 'id')) AS id`);
  const { text, sealed } = credentials.packTracker({ id, base_url: baseUrl, secret });
  await db.query('INSERT INTO tracker_connections (id, kind, name, base_url, username, secret, sealed, created_by) VALUES ($1, $2, $3, $4, $5, $6, $7, $8)',
    [id, kind, name, baseUrl, username, text, sealed, user.id]);
  return String(id);
}

async function replaceToken(id, body) {
  checkId(id);
  const secret = String(body.secret || '').trim();
  if (!secret) throw fail('Bitte gib das neue Token an.');
  const row = await db.one('SELECT id, name, base_url, kind, username FROM tracker_connections WHERE id = $1', [id]);
  if (!row) throw fail('Verbindung nicht gefunden.', 404);
  checkSecret(secret, row);
  const { text, sealed } = credentials.packTracker({ ...row, secret });
  if (!(await db.one('UPDATE tracker_connections SET secret = $2, sealed = $3 WHERE id = $1 RETURNING id', [id, text, sealed]))) throw fail('Verbindung nicht gefunden.', 404);
  return row;
}

async function removeConnection(id) {
  checkId(id);
  await db.query('DELETE FROM tracker_connections WHERE id = $1', [id]);
}

/* ---------------- Anfragen ---------------- */

function authHeader(c) {
  const secret = credentials.trackerSecret(c);
  if (secret === null) throw fail('Die Zugangsdaten zu diesem Dienst sind nicht mehr lesbar. Die Administration muss das Token neu eintragen.', 424);
  if (c.kind === 'azure') return 'Basic ' + Buffer.from(':' + secret).toString('base64');
  return c.username ? 'Basic ' + Buffer.from(`${c.username}:${secret}`).toString('base64') : 'Bearer ' + secret;
}

const MAX_ANSWER = 16 * 1024 * 1024; // Bytes je Antwort: 100 Tickets mit langen Beschreibungen bleiben weit darunter
async function readAnswer(res) {
  if (!res.body) return res.json().catch(() => undefined); // leer
  const parts = [];
  let n = 0;
  try {
    for await (const chunk of res.body) {
      if ((n += chunk.length) > MAX_ANSWER) throw fail('Der Dienst antwortet mit zu vielen Daten. Bitte grenze die Abfrage ein.', 424); // bricht den Abruf ab
      parts.push(chunk);
    }
    return JSON.parse(new TextDecoder().decode(Buffer.concat(parts))); // entfernt anders als toString eine Kennung am Anfang (BOM)
  } catch (e) {
    if (e.status) throw e;
    return undefined;
  }
}

async function call(c, path, { method = 'GET', body, type = 'application/json' } = {}) {
  const Authorization = authHeader(c);
  let res;
  try {
    res = await fetch(c.base_url + path, {
      method, redirect: 'error', signal: AbortSignal.timeout(TIMEOUT),
      headers: { Authorization, Accept: 'application/json', ...(body ? { 'Content-Type': type } : {}) },
      body: body ? JSON.stringify(body) : undefined,
    });
  } catch (e) {
    // Ohne den Text des Fehlers: Er kann die Kopfzeile mit dem Token wiederholen
    log.warn('Dienst nicht erreichbar', { reason: e.name, code: e.cause?.code || e.code });
    throw fail('Der Dienst ist nicht erreichbar.', 424);
  }
  if (res.status === 204) return null;
  if (!res.ok) {
    log.warn('Anfrage abgelehnt', { status: res.status });
    if (res.status === 400) throw Object.assign(fail('Der Dienst hat die Anfrage abgelehnt. Bitte prüfe die Abfrage.', 424), { answered: 400 });
    throw fail(res.status === 401 || res.status === 403 ? 'Der Dienst hat die Zugangsdaten abgelehnt.' : `Der Dienst antwortet mit Fehler ${res.status}.`, 424);
  }
  if (res.status === 202) return null;
  // Eine Anmeldeseite oder ein falscher Pfad antwortet oft mit 200 und HTML
  const data = await readAnswer(res);
  if (data === undefined) throw fail('Unter dieser Adresse antwortet kein passender Dienst.', 424);
  return data;
}

/* ---------------- Vergleichen ---------------- */

const FIELDS = ['title', 'description', 'status', 'due', 'priority', 'tags'];
const plain = (v) => String(v || '').replace(/\s+/g, ' ').trim();
const value = (field, s) => (field === 'tags' ? JSON.stringify([...(s.tags || [])].sort()) : String(s[field] || ''));
const exact = (field, a, b) => value(field, a) === value(field, b);
// Dienste ändern beim Speichern Leerzeichen, Umbrüche und die Reihenfolge der Schlagwörter: Das ist keine Änderung von jemandem
const LOOSE = {
  tags: (s) => JSON.stringify([...new Set((s.tags || []).map((t) => plain(t).replace(/ /g, '-').toLowerCase()))].sort()),
  status: (s) => plain(s.status).toLowerCase(),
};
const loose = (field, s) => (LOOSE[field] ? LOOSE[field](s) : plain(s[field]));
const same = (field, a, b) => loose(field, a) === loose(field, b);
// Auch Auszeichnungen formen manche um („*fett*“): dieselben Buchstaben und Ziffern
const letters = (field, s) => loose(field, s).replace(/[^\p{L}\p{N}]+/gu, '');
const reworded = (field, a, b) => !!letters(field, a) && letters(field, a) === letters(field, b);

/*
 * Gemeinsamer Stand: je Feld eine Marke der Karte und eine des Tickets, wie sie nach dem letzten Abgleich aussahen. Zwei, weil der Dienst umformt, was er
 * bekommt, und die Karte manches nur gekürzt zeigt. Beides liegt in ext.hash und geht damit an Browser: Die Marken bildet darum der geheime Schlüssel des
 * Servers, je Ticket, Seite und Feld eigene. Aus ihnen lässt sich weder ein Inhalt erraten noch ablesen, ob zwei Karten Gleiches enthalten.
 */
const MARK = 8, PREFIX = '2.';
const CHANGED = '.'.repeat(MARK); // passt zu keinem Inhalt: Diese Seite gilt als geändert
const FIRST = '~'.repeat(MARK); // Ticket eben angelegt, das Feld ging nicht mit: Was dort steht, ist Vorgabe des Dienstes. Eine Angabe der Karte geht vor.
const mark = (id, side, field, s) => boards.seal('ticket', id, side, field, value(field, s)).slice(0, MARK);
const pack = (base) => PREFIX + [...FIELDS.map((f) => base.card[f]), ...FIELDS.map((f) => base.ticket[f]), base.ticket.assignee].join('');

function unpack(hash) {
  const at = (i) => hash.slice(PREFIX.length + i * MARK, PREFIX.length + (i + 1) * MARK) || CHANGED, n = FIELDS.length;
  return { card: Object.fromEntries(FIELDS.map((f, i) => [f, at(i)])), ticket: { ...Object.fromEntries(FIELDS.map((f, i) => [f, at(n + i)])), assignee: at(2 * n) } };
}

const marksOf = (id, card, ticket) => ({
  card: Object.fromEntries(FIELDS.map((f) => [f, mark(id, 'card', f, card)])),
  ticket: Object.fromEntries([...FIELDS, 'assignee'].map((f) => [f, mark(id, 'ticket', f, ticket)])),
});

/* ---------------- Jira ---------------- */

const JIRA_PRIO = { highest: 'critical', blocker: 'critical', critical: 'critical', high: 'high', major: 'high', medium: 'medium', low: 'low', lowest: 'low', minor: 'low', trivial: 'low' };
const JIRA_NAME = { critical: 'Highest', high: 'High', medium: 'Medium', low: 'Low' };
const JIRA_FIELDS = 'summary,description,status,assignee,priority,duedate,labels,updated';

// Neuere Jira-Cloud-Antworten liefern die Beschreibung als Dokumentbaum
function adfText(node) {
  if (!node) return '';
  if (typeof node === 'string') return node;
  if (node.type === 'text') return node.text || '';
  const inner = (node.content || []).map(adfText).join(node.type === 'doc' ? '\n' : '');
  return node.type === 'hardBreak' ? '\n' : inner;
}

function fromJira(i) {
  const f = i.fields || {};
  return {
    id: i.key, updated: String(f.updated || ''), title: String(f.summary || ''), description: adfText(f.description), status: f.status ? String(f.status.name) : '',
    assignee: f.assignee ? String(f.assignee.displayName || '') : '', priority: f.priority ? JIRA_PRIO[String(f.priority.name).toLowerCase()] : undefined, due: f.duedate || '', tags: Array.isArray(f.labels) ? f.labels : [],
  };
}

const jiraCloud = (c) => /\.atlassian\.net$/i.test(new URL(c.base_url).hostname);

/*
 * push(c, id, card, remote, link, todo): sendet nur die Felder in todo. So bleibt stehen, was im Ticket jemand in einem anderen Feld ändert.
 * Liefert { refused, open, problem, after }: refused nimmt der Dienst nicht an, open ist gescheitert (problem: warum) und kommt beim nächsten Abgleich
 * erneut. after: das Ticket unmittelbar nach dem Schreiben, wenn der Dienst es mitschickt.
 * wire(card): die Karte so, wie sie hinausgeht. yields: abgelehnt gilt wieder der Stand des Tickets, alles andere bleibt auf der Karte stehen.
 * keeps: lässt sich im Ticket nicht leeren.
 * get(c, id, link): das Ticket, wie es jetzt ist, in derselben Form wie aus list.
 */
async function inParts(fields, send) {
  const refused = [];
  if (!fields.length) return { refused, open: [] };
  try {
    await send(fields);
    return { refused, open: [] };
  } catch (e) {
    if (e.answered !== 400) throw e;
    if (fields.length === 1) return { refused: fields, open: [] };
  }
  // Der Dienst lehnt das Ganze ab und nennt den Grund nicht verlässlich: einzeln senden, damit ein Feld die übrigen nicht aufhält
  for (const [i, f] of fields.entries()) {
    try {
      await send([f]);
    } catch (e) {
      if (e.answered !== 400) return { refused, open: fields.slice(i), problem: e.message };
      refused.push(f);
    }
  }
  return { refused, open: [] };
}

const jira = {
  yields: ['status'],
  keeps: ['title', 'status', 'priority'],
  wire: (card) => ({ ...card, tags: (card.tags || []).map((t) => t.replace(/\s+/g, '-')) }),
  async list(c, link) {
    const out = [];
    const cloud = jiraCloud(c);
    let token = '', at = 0;
    while (out.length < MAX_ISSUES) {
      const q = new URLSearchParams({ jql: link.query, fields: JIRA_FIELDS, maxResults: String(PAGE) });
      if (cloud && token) q.set('nextPageToken', token);
      if (!cloud) q.set('startAt', String(at));
      const r = await call(c, `/rest/api/${cloud ? '3/search/jql' : '2/search'}?${q}`);
      const issues = (r && r.issues) || [];
      out.push(...issues.map(fromJira));
      at += issues.length;
      token = r && r.nextPageToken;
      if (!issues.length || (cloud ? !token : at >= (r.total || 0))) break;
    }
    return out.slice(0, MAX_ISSUES);
  },
  async get(c, id) {
    const i = await call(c, `/rest/api/${jiraCloud(c) ? 3 : 2}/issue/${encodeURIComponent(id)}?fields=${JIRA_FIELDS}`);
    if (!i?.key || !i.fields) throw fail('Unter dieser Adresse antwortet kein passender Dienst.', 424);
    return fromJira(i);
  },
  async push(c, id, card, remote, link, todo) {
    const path = `/rest/api/2/issue/${encodeURIComponent(id)}`;
    const field = {
      title: () => ({ summary: card.title }), description: () => ({ description: card.description || '' }), due: () => ({ duedate: card.due || null }),
      tags: () => ({ labels: card.tags || [] }), priority: () => ({ priority: { name: JIRA_NAME[card.priority] } }),
    };
    const done = await inParts(todo.filter((f) => f !== 'status'), (list) => call(c, path, { method: 'PUT', body: { fields: Object.assign({}, ...list.map((f) => field[f]())) } }));
    if (!todo.includes('status')) return done;
    try {
      const t = await call(c, `${path}/transitions`);
      const hit = ((t && t.transitions) || []).find((x) => x.to && String(x.to.name).toLowerCase() === card.status.toLowerCase());
      if (hit) await call(c, `${path}/transitions`, { method: 'POST', body: { transition: { id: hit.id } } });
      else done.refused.push('status');
    } catch (e) {
      done.open.push('status');
      done.problem ||= e.message;
    }
    return done;
  },
  async create(c, link, card) {
    const r = await call(c, '/rest/api/2/issue', { method: 'POST', body: { fields: { project: { key: link.project }, issuetype: { name: 'Task' }, summary: card.title, description: card.description || '' } } });
    return r?.key;
  },
  test: (c) => call(c, '/rest/api/2/myself'),
  url: (c, id) => `${c.base_url}/browse/${encodeURIComponent(id)}`,
};

/* ---------------- Azure DevOps ---------------- */

const AZ_API = 'api-version=7.1';
const AZ_PRIO = { 1: 'critical', 2: 'high', 3: 'medium', 4: 'low' };
const AZ_NUM = { critical: 1, high: 2, medium: 3, low: 4 };
const AZ_FIELDS = ['System.Title', 'System.Description', 'System.State', 'System.AssignedTo', 'System.Tags', 'System.ChangedDate', 'Microsoft.VSTS.Common.Priority', 'Microsoft.VSTS.Scheduling.DueDate', 'Microsoft.VSTS.Scheduling.TargetDate'];
const stripHtml = (s) => dropTags(String(s || '').replace(/<br\s*\/?>/gi, '\n').replace(/<\/(p|div|li)>/gi, '\n')).replace(/&nbsp;/g, ' ').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&').trim();
// Nur bis zum letzten „>“: Dahinter schließt kein Tag mehr, und die Suche danach liefe bei jedem „<“ bis zum Ende
function dropTags(s) {
  const end = s.lastIndexOf('>') + 1;
  return s.slice(0, end).replace(/<[^>]*>/g, '') + s.slice(end);
}
const htmlOf = (s) => String(s || '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/\n/g, '<br>');
const azPath = (link) => `/${encodeURIComponent(link.project)}/_apis/wit`;

function fromAzure(w) {
  const f = w.fields || {};
  const due = f['Microsoft.VSTS.Scheduling.DueDate'] || f['Microsoft.VSTS.Scheduling.TargetDate'] || '';
  const who = f['System.AssignedTo'];
  return {
    id: String(w.id), rev: w.rev, updated: String(f['System.ChangedDate'] || ''), title: String(f['System.Title'] || ''), description: stripHtml(f['System.Description']), status: String(f['System.State'] || ''),
    assignee: who ? String(who.displayName || who) : '', priority: AZ_PRIO[f['Microsoft.VSTS.Common.Priority']], due: String(due).slice(0, 10),
    dueField: f['Microsoft.VSTS.Scheduling.TargetDate'] && !f['Microsoft.VSTS.Scheduling.DueDate'] ? 'TargetDate' : 'DueDate',
    tags: String(f['System.Tags'] || '').split(';').map((t) => t.trim()).filter(Boolean),
  };
}

const azure = {
  yields: ['status', 'due'], // nicht jeder Work-Item-Typ kennt den Status oder ein Datumsfeld
  keeps: ['title', 'status', 'priority', 'due'],
  wire: (card) => ({ ...card, description: stripHtml(htmlOf(card.description)) }),
  async list(c, link) {
    const r = await call(c, `${azPath(link)}/wiql?${AZ_API}`, { method: 'POST', body: { query: link.query } });
    const ids = ((r && r.workItems) || []).map((w) => w.id).slice(0, MAX_ISSUES);
    const out = [];
    for (let i = 0; i < ids.length; i += PAGE) {
      const q = new URLSearchParams({ ids: ids.slice(i, i + PAGE).join(','), fields: AZ_FIELDS.join(','), 'api-version': '7.1' });
      const page = await call(c, `${azPath(link)}/workitems?${q}`);
      out.push(...((page && page.value) || []).map(fromAzure));
    }
    return out;
  },
  async get(c, id, link) {
    const w = await call(c, `${azPath(link)}/workitems/${encodeURIComponent(id)}?${new URLSearchParams({ fields: AZ_FIELDS.join(','), 'api-version': '7.1' })}`);
    if (!w?.id || !w.fields) throw fail('Unter dieser Adresse antwortet kein passender Dienst.', 424);
    return fromAzure(w);
  },
  async push(c, id, card, remote, link, todo) {
    const field = {
      title: () => ['System.Title', card.title], description: () => ['System.Description', htmlOf(card.description)], tags: () => ['System.Tags', (card.tags || []).join('; ')],
      priority: () => ['Microsoft.VSTS.Common.Priority', AZ_NUM[card.priority]], status: () => ['System.State', card.status], due: () => [`Microsoft.VSTS.Scheduling.${remote.dueField}`, card.due],
    };
    let rev = remote.rev, after = null;
    const done = await inParts(todo, async (list) => {
      const body = list.map((f) => field[f]()).map(([path, v]) => ({ op: 'add', path: `/fields/${path}`, value: v }));
      // Mit dem Stand, auf dem die Änderung beruht: Hat das Ticket inzwischen jemand geändert, lehnt der Dienst ab
      const w = await call(c, `${azPath(link)}/workitems/${encodeURIComponent(id)}?${AZ_API}`, { method: 'PATCH', type: 'application/json-patch+json', body: [...(rev ? [{ op: 'test', path: '/rev', value: rev }] : []), ...body] });
      after = w?.fields ? fromAzure(w) : null;
      rev = w?.rev;
    });
    return { ...done, after };
  },
  async create(c, link, card) {
    const body = [{ op: 'add', path: '/fields/System.Title', value: card.title }, { op: 'add', path: '/fields/System.Description', value: htmlOf(card.description) }];
    const r = await call(c, `${azPath(link)}/workitems/$Task?${AZ_API}`, { method: 'POST', type: 'application/json-patch+json', body });
    return r?.id;
  },
  test: (c) => call(c, `/_apis/projects?${AZ_API}&$top=1`),
  url: (c, id, link) => `${c.base_url}/${encodeURIComponent(link.project)}/_workitems/edit/${encodeURIComponent(id)}`,
};

const client = (c) => (c.kind === 'azure' ? azure : jira);

async function testConnection(id) {
  checkId(id);
  const c = await db.one('SELECT * FROM tracker_connections WHERE id = $1', [id]);
  if (!c) throw fail('Verbindung nicht gefunden.', 404);
  try {
    await client(c).test(c);
    return { ok: true };
  } catch (e) {
    return { ok: false, error: i18n.tr(e.message) };
  }
}

/* ---------------- Abgleich ---------------- */

// Bis 4.55.1: ein Fingerabdruck der ganzen Karte, siehe legacy
const SYNCED = (s) => JSON.stringify([s.title || '', s.description || '', s.status || '', s.due || '', s.priority || '', [...(s.tags || [])].sort()]);
const fingerprint = (s) => crypto.createHash('sha256').update(SYNCED(s)).digest('hex').slice(0, 24);

function freeSpot(b) {
  let maxY = null, minX = 0;
  for (const e of b.elements.values()) {
    if (e.type === 'connector' || e.type === 'comment') continue;
    maxY = Math.max(maxY ?? -Infinity, (e.y || 0) + (e.h || 0));
    minX = Math.min(minX, e.x || 0);
  }
  return { x: minX, y: maxY === null ? 0 : maxY + 80 };
}

function cardFrom(issue, base, conn, link) {
  const el = sanitizeElement({
    ...base, type: 'card', title: issue.title, description: issue.description, status: issue.status, assignee: issue.assignee, assigneeId: undefined, priority: issue.priority, due: issue.due,
    tags: issue.tags, key: issue.id, link: client(conn).url(conn, issue.id, link),
    ext: { c: String(conn.id), id: issue.id, updated: issue.updated, hash: '' },
  });
  // Nur der Name: Ein Datum zu verwerfen, löschte es beim nächsten Abgleich im Ticket
  if (el) boardConfig.limits(el, { assignee: base.assignee, due: el.due, start: el.start });
  // Erst nach der Prüfung: Dabei werden z. B. Schlagwörter begrenzt, sonst gälte die Karte als geändert
  if (el) el.ext.hash = pack(marksOf(issue.id, el, issue));
  return el;
}

// Das Board, wie es jetzt im Speicher steht. Zwischen zwei Anfragen an den Dienst kann es entladen, wiederhergestellt, archiviert oder gelöscht worden
// sein: nach jedem await neu holen, und was es nicht mehr annimmt, geht auch nicht mehr an die Tickets
async function current(boardId) {
  const b = await boards.load(boardId, { background: true });
  return b && !b.archived && !b.removed && !b.restoring ? b : null;
}

const LINK = `SELECT l.*, c.kind, c.base_url, c.username, c.secret, c.sealed FROM board_trackers l JOIN tracker_connections c ON c.id = l.connection_id WHERE l.board_id = $1`;
// Besteht die Verknüpfung, mit der dieser Abgleich begann, noch unverändert?
async function linked(boardId, link) {
  const l = await db.one(LINK, [boardId]);
  return !!l && l.approved && ['connection_id', 'query', 'project', 'base_url'].every((k) => String(l[k]) === String(link[k]));
}

// Karten dieser Verbindung nach Ticket. Mehrere zum selben Ticket (ältere Stände): Welche davon gilt, ist nicht zu erkennen
function cardsOf(b, connId) {
  const mine = new Map(), twice = new Set();
  for (const e of b.elements.values()) {
    if (e.type !== 'card' || e.priv || !e.ext || e.ext.c !== String(connId)) continue;
    if (mine.has(e.ext.id)) twice.add(e.ext.id);
    mine.set(e.ext.id, e);
  }
  return { mine, twice };
}

// Tickets, deren Karte zuletzt verborgen gelöscht wurde. Der Abgleich legt dafür keine neue an, sie stünde für alle sichtbar auf dem Board. Dauerhaft
// vermerkt, denn gelöschte Elemente bleiben nur eine Zeit lang aufbewahrt. Holt jemand die Karte zurück, gilt der Vermerk nicht mehr.
async function buriedTickets(boardId, link) {
  const c = String(link.connection_id);
  const kept = (await db.query(`SELECT id, data#>>'{ext,id}' AS ticket FROM deleted_elements WHERE board_id = $1 AND concealed AND data#>>'{ext,c}' = $2`, [boardId, c])).rows;
  const b = await current(boardId);
  if (!b) return new Set();
  // Ab hier kein await bis zum Ergebnis
  const was = new Set(link.buried || []), out = new Set(was);
  for (const r of kept) if (r.ticket && !b.elements.has(r.id)) out.add(r.ticket);
  for (const [id, t] of b.trash) if (t?.concealed && t.el.ext?.c === c && !b.elements.has(id)) out.add(t.el.ext.id);
  for (const e of b.elements.values()) if (e.ext?.c === c) out.delete(e.ext.id);
  if (out.size !== was.size || [...out].some((x) => !was.has(x))) await db.query('UPDATE board_trackers SET buried = $2 WHERE board_id = $1 AND connection_id = $3', [boardId, [...out], link.connection_id]);
  return out;
}

// Gemeinsamer Stand einer Karte von vor 4.55.2. Bekannt sind nur der Fingerabdruck der ganzen Karte nach dem letzten Abgleich und die Änderungszeit des
// Tickets davor. Was sich daraus nicht sicher ergibt, gilt auf beiden Seiten als geändert: Dann gewinnt das Ticket, aber gemeldet und nicht still.
function legacy(card, issue, their) {
  const id = issue.id, now = marksOf(id, card, issue), base = marksOf(id, card, issue), old = card.ext;
  const alike = (f) => same(f, card, their) || same(f, card, issue);
  const differ = FIELDS.filter((f) => !exact(f, card, their));
  // Hat je Feld höchstens eine Seite etwas geändert, setzt sich der alte Stand aus Feldern der Karte und des Tickets zusammen
  let was = null;
  for (let bits = 0; bits < 1 << differ.length && !was; bits++) {
    const mix = Object.fromEntries(FIELDS.map((f) => [f, card[f]]));
    differ.forEach((f, i) => bits >> i & 1 && (mix[f] = their[f]));
    if (fingerprint(mix) === old.hash) was = { mix, kept: bits === 0 };
  }
  for (const f of FIELDS) {
    const sent = f === 'title' || f === 'description';
    if (!old.updated && !sent) {
      // Aus einer Karte angelegt und noch nie abgeglichen: Hinaus gingen nur Titel und Beschreibung
      if (value(f, card) !== value(f, {})) base.card[f] = CHANGED;
      base.ticket[f] = FIRST;
    } else if (alike(f)) {
      if (was) base.card[f] = mark(id, 'card', f, was.mix);
    } else if (old.updated && old.updated === issue.updated) base.card[f] = CHANGED; // Das Ticket ist noch das von damals: Die Karte ist neuer
    else if (!was || (was.kept && !loose(f, issue) && loose(f, card))) base.card[f] = base.ticket[f] = CHANGED; // im Ticket geleert oder nie dort angekommen
    else if (exact(f, was.mix, card)) base.ticket[f] = CHANGED;
    else base.card[f] = CHANGED;
  }
  if (old.updated && old.updated !== issue.updated) base.ticket.assignee = CHANGED;
  else base.ticket.assignee = now.ticket.assignee;
  return base;
}

// Karte, Ticket und gemeinsamer Stand (base): take übernimmt die Karte, todo muss noch ins Ticket, cleared hat die Karte geleert, was dort nicht geht.
// base ist danach der neue gemeinsame Stand; Felder in todo behalten den alten, bis das Senden gelungen ist.
function compare(card, issue, their, base, api) {
  const id = issue.id, take = [], todo = [], cleared = [];
  let fought = false;
  for (const f of FIELDS) {
    const k = mark(id, 'card', f, card), t = mark(id, 'ticket', f, issue), first = base.ticket[f] === FIRST;
    const here = base.card[f] !== k, there = first ? !here : base.ticket[f] !== t;
    if (first && here) base.ticket[f] = t;
    if (!here && !there) continue;
    const settled = here && there ? same(f, card, their) || same(f, card, issue) : exact(f, card, their) || (f === 'status' && same(f, card, issue));
    if (settled) {
      Object.assign(base.card, { [f]: k });
      Object.assign(base.ticket, { [f]: t });
    } else if (there) {
      if (here) fought = true;
      take.push(f);
    } else if (api.keeps.includes(f) && !loose(f, card)) {
      cleared.push(f);
      take.push(f);
    } else todo.push(f);
  }
  return { take, todo, cleared, fought };
}

// Ergebnis eines Vergleichs auf die Karte schreiben. Steht sie unter Verschluss (gesperrte Ebene, Prüfung), bleibt ihr Inhalt, und die Marken der Felder
// bleiben, wie sie sind: Der Abgleich nach der Freigabe sieht dieselben Änderungen und meldet auch einen Konflikt. Liefert, ob sich der Inhalt geändert hat.
// Nach dem Senden (settle): adopted übernimmt, was der Dienst aus dem Gesendeten gemacht hat, fights hat dort schon jemand anderes ersetzt
function apply(b, card, issue, their, base, take, { adopted = [], fights = [] } = {}) {
  const id = issue.id, who = base.ticket.assignee !== mark(id, 'ticket', 'assignee', issue) && value('assignee', issue) !== value('assignee', card);
  const next = { ...card }, content = take.length > 0 || who;
  for (const f of take) next[f] = their[f];
  if (take.length) Object.assign(next, { key: their.key, link: their.link });
  if (who) Object.assign(next, { assignee: their.assignee, assigneeId: undefined });
  for (const k of Object.keys(next)) if (next[k] === undefined) delete next[k];
  const shut = content && (boardConfig.layerLocked(b.session, card) || reviewContent.held(b, card) || reviewContent.held(b, next));
  for (const f of take) {
    if (!shut) {
      base.card[f] = mark(id, 'card', f, next);
      base.ticket[f] = mark(id, 'ticket', f, issue);
    } else if (fights.includes(f)) base.card[f] = base.ticket[f] = CHANGED;
    else if (adopted.includes(f)) {
      base.card[f] = mark(id, 'card', f, card);
      base.ticket[f] = CHANGED;
    }
  }
  base.ticket.assignee = shut && who ? CHANGED : mark(id, 'ticket', 'assignee', issue);
  const hash = pack(base);
  if (hash !== card.ext.hash || (content && !shut) || (!card.ext.updated && issue.updated)) boards.setElements(b, [{ ...(shut ? card : next), ext: { ...card.ext, updated: issue.updated || card.ext.updated, hash } }], { onLocked: !content || !!shut });
  return content && !shut;
}

// Was der Stand eines Tickets für diese Karte bedeutet. Übernimmt, was das Ticket Neues hat, und liefert, was noch dorthin muss (todo, cleared)
function pull(b, card, issue, api, conn, link, result) {
  const their = cardFrom(issue, card, conn, link);
  if (!their) return null;
  const base = String(card.ext.hash).startsWith(PREFIX) ? unpack(card.ext.hash) : legacy(card, issue, their);
  const found = compare(card, issue, their, base, api);
  const changed = apply(b, card, issue, their, base, found.take);
  if (changed && found.take.length > found.cleared.length) result.updated++;
  if (changed && found.fought) result.conflicts++;
  return found;
}

const REFUSED = { title: 'Titel nicht angenommen', description: 'Beschreibung nicht angenommen', tags: 'Schlagwörter nicht angenommen', due: 'Fälligkeit nicht angenommen', priority: 'Priorität nicht angenommen' };
const KEPT = { title: 'Der Titel lässt sich im Ticket nicht leeren', status: 'Der Status lässt sich im Ticket nicht leeren', priority: 'Die Priorität lässt sich im Ticket nicht leeren', due: 'Die Fälligkeit lässt sich im Ticket nicht leeren' };
function refusal(id, f, card, api) {
  if (f === 'status') return `${id}: Status „${card.status}“ ist von hier aus nicht erreichbar`;
  if (f === 'due' && api.yields.includes(f)) return `${id}: Fälligkeit nicht übernommen, dieser Typ hat kein Datumsfeld`;
  return `${id}: ${REFUSED[f]}`;
}

/*
 * Nach dem Senden: own ist die Karte, wie sie dabei war, sent das, was hinausging, before und after das Ticket davor und danach. Hier geht es nur um die
 * gesendeten Felder; was sich sonst getan hat, entscheidet derselbe Vergleich wie immer.
 * - angekommen: gemeinsamer Stand. Was inzwischen auf der Karte dazukam, geht beim nächsten Mal hinaus
 * - angekommen, aber umgeformt (sure: Der Dienst hat sein Ergebnis selbst mitgeschickt): Die Karte übernimmt es, außer dort tippt schon jemand weiter
 * - etwas ganz anderes: Jemand hat das Ticket geändert, es gewinnt
 * - abgelehnt: je nach Feld bleibt es auf der Karte stehen oder das Ticket gilt wieder (yields)
 */
function settle(b, card, { own, sent, before, todo, refused, open, sure }, after, api, conn, link, result) {
  const base = unpack(card.ext.hash), id = after.id, their = cardFrom(after, card, conn, link);
  if (!their) return [];
  const take = [], lost = [], fights = [];
  for (const f of todo) {
    const mine = mark(id, 'card', f, own), there = mark(id, 'ticket', f, after), still = exact(f, card, own), failed = open.includes(f);
    if (refused.includes(f) && !api.yields.includes(f)) continue;
    const back = refused.includes(f) || (!failed && exact(f, after, before)); // auch ohne Fehlermeldung nicht übernommen
    if (!same(f, after, sent) && back) {
      if (!refused.includes(f)) lost.push(f);
      if (still) take.push(f);
      Object.assign(base.card, { [f]: mark(id, 'card', f, their) });
      Object.assign(base.ticket, { [f]: there });
    } else if (same(f, after, sent)) {
      Object.assign(base.card, { [f]: mine });
      Object.assign(base.ticket, { [f]: there });
    } else if (failed && exact(f, after, before)) continue;
    else if ((sure && !failed) || reworded(f, after, sent)) {
      if (still) take.push(f);
      Object.assign(base.card, { [f]: mine });
      Object.assign(base.ticket, { [f]: there });
    } else {
      // Die Karte zeigt noch, was eben hinausging und dort schon wieder ersetzt ist
      if (still) fights.push(f);
      Object.assign(base.card, { [f]: mine });
      Object.assign(base.ticket, { [f]: mark(id, 'ticket', f, sent) });
    }
  }
  const shown = { ...card };
  for (const f of take) shown[f] = their[f];
  for (const f of take) base.card[f] = mark(id, 'card', f, shown);
  const found = compare(shown, after, their, base, api);
  const changed = apply(b, card, after, their, base, [...new Set([...take, ...found.take])], { adopted: take, fights });
  if (changed && (fights.length || found.fought)) result.conflicts++;
  return [...lost.map((f) => refusal(id, f, own, api)), ...found.cleared.map((f) => `${id}: ${KEPT[f]}`)];
}

// Die Änderungen einer Karte an ihr Ticket geben. Liefert Hinweise; undefined: Der Abgleich endet hier.
async function pushCard(boardId, id, api, conn, link, result) {
  if (!(await linked(boardId, link))) return undefined;
  let b = null;
  const find = () => {
    const { mine, twice } = cardsOf(b, conn.id);
    return twice.has(id) ? null : mine.get(id) || null;
  };
  // Die Liste kann älter sein, wenn vor dieser Karte andere an der Reihe waren: Maßgeblich ist das Ticket, wie es jetzt ist
  const notes = [];
  const before = await api.get(conn, id, link).catch((e) => void notes.push(`${id}: ${e.message}`));
  b = await current(boardId);
  if (!b) return undefined;
  if (!before) return discreet(b, find(), notes);
  // Ab hier kein await, bis die Fassung feststeht
  let card = find();
  if (!card || boardConfig.layerLocked(b.session, card)) return [];
  const found = pull(b, card, before, api, conn, link, result);
  if (!found) return [];
  for (const f of found.cleared) notes.push(`${id}: ${KEPT[f]}`);
  const own = find(), { todo } = found;
  if (!todo.length) return discreet(b, own, notes);
  const full = { ...own };
  if (todo.includes('tags') && before.tags.length > MAX_TAGS) {
    // Die Karte zeigt nur die ersten Schlagwörter, die übrigen bleiben im Ticket. Welche das sind, ist nur sicher, solange die Reihenfolge noch stimmt;
    // sonst entfällt dort lieber keines.
    const shown = { tags: before.tags.slice(0, MAX_TAGS) }, known = unpack(own.ext.hash).card.tags === mark(id, 'card', 'tags', shown);
    full.tags = [...new Set([...(own.tags || []), ...(known ? before.tags.slice(MAX_TAGS) : before.tags)])];
  }
  const sent = api.wire(full);
  let done;
  try {
    done = await api.push(conn, id, sent, before, link, todo);
  } catch (e) {
    // Vielleicht kam es trotzdem an, etwa wenn nur die Antwort ausblieb: Das zeigt erst das Ticket
    done = { refused: [], open: todo, problem: e.message };
  }
  const { refused, open, problem } = done;
  if (problem) notes.push(`${id}: ${problem}`);
  for (const f of refused) notes.push(refusal(id, f, own, api));
  if (refused.length + open.length < todo.length) result.pushed++;
  const sure = !!done.after && !open.length;
  const after = (sure && done.after) || (await api.get(conn, id, link).catch(() => null));
  b = await current(boardId);
  if (!b) return undefined;
  card = find();
  if (card && after) {
    notes.push(...settle(b, card, { own, sent, before, todo, refused, open, sure }, after, api, conn, link, result));
  } else if (card) {
    // Der neue Stand ließ sich nicht lesen: Angenommenes gilt so, wie es hinausging. Ohne updated liest der nächste Abgleich das Ticket einzeln (behind).
    const base = unpack(card.ext.hash);
    for (const f of todo.filter((x) => !refused.includes(x) && !open.includes(x))) {
      base.card[f] = mark(id, 'card', f, own);
      base.ticket[f] = mark(id, 'ticket', f, sent);
    }
    boards.setElements(b, [{ ...card, ext: { ...card.ext, updated: '', hash: pack(base) } }], { onLocked: true });
  }
  return discreet(b, card, notes);
}

// Die Hinweise lesen alle, die bearbeiten dürfen: Zu einer verborgenen Karte nennen sie weder Ticket noch Status
const discreet = (b, card, notes) => (!notes.length || (card && !boards.concealedOf(b).has(card.id)) ? notes : ['Ein Ticket ließ sich nicht vollständig aktualisieren.']);

// Die Suche mancher Dienste hinkt nach: Zeigt sie einen älteren Stand als den, den wir schon kennen, nähme der Abgleich der Karte die eben gesendete
// Änderung wieder weg. Kennen wir ihn nicht (updated fehlt), gilt sie auch nicht. Dann entscheidet das Ticket selbst, siehe pushCard.
const STAMP = /^\d{4}-\d\d-\d\dT/;
const moment = (s) => (STAMP.test(s) ? Date.parse(s) : NaN);
const behind = (issue, card) => String(card.ext.hash).startsWith(PREFIX) && (!card.ext.updated || moment(issue.updated) < moment(card.ext.updated));

// result zählt mit, auch wenn der Abgleich später scheitert
async function run(boardId, result) {
  const link = await db.one(LINK, [boardId]);
  if (!link) return result;
  if (!link.approved) throw fail('Diese Verknüpfung ruht, bis die Administration sie freigibt.', 403);
  const conn = { id: link.connection_id, kind: link.kind, base_url: link.base_url, username: link.username, secret: link.secret, sealed: link.sealed };
  const api = client(conn);
  if (!(await current(boardId))) return null;
  const issues = await api.list(conn, link);
  const buried = await buriedTickets(boardId, link);
  if (!(await linked(boardId, link))) return null;
  const b = await current(boardId);
  if (!b) return null;
  // Erst alles, was vom Ticket zur Karte geht, in einem Zug ohne await: So gilt überall der Stand von jetzt
  const { mine, twice } = cardsOf(b, conn.id);
  const fresh = [], out = [], unclear = [];
  let locked = false, dug = false;
  const spot = freeSpot(b);
  let z = Math.max(0, ...[...b.elements.values()].map((e) => e.z || 0));
  for (const issue of issues) {
    const card = mine.get(issue.id);
    if (!card) {
      if (buried.has(issue.id)) {
        dug = true;
        continue;
      }
      const col = result.created % COLS, row = Math.floor(result.created / COLS);
      fresh.push(cardFrom(issue, { id: elementId(), z: ++z, x: spot.x + col * (CARD_W + CARD_GAP), y: spot.y + row * (CARD_H + CARD_GAP), w: CARD_W, h: CARD_H, color: conn.kind === 'azure' ? '#0078d4' : '#2684ff' }, conn, link));
      result.created++;
      continue;
    }
    // Mehrere Karten zum selben Ticket: Es ändert sich weder eine Karte noch das Ticket
    if (twice.has(issue.id)) {
      unclear.push(issue.id);
      continue;
    }
    // Gesperrte Ebene: weder Karte noch Ticket ändern. Der gemerkte Stand bleibt, darum holt der nächste Abgleich nach dem Entsperren beides nach.
    if (boardConfig.layerLocked(b.session, card)) {
      locked = true;
      continue;
    }
    if (behind(issue, card)) {
      out.push(issue.id);
      continue;
    }
    const found = pull(b, card, issue, api, conn, link, result);
    if (found?.todo.length) out.push(issue.id);
    if (found?.cleared.length) result.warnings.push(...discreet(b, card, found.cleared.map((f) => `${issue.id}: ${KEPT[f]}`)));
  }
  boards.setElements(b, fresh.filter(Boolean));
  if (unclear.length) {
    // Das Ticket nennt der Hinweis nur, wenn keine seiner Karten verborgen ist
    const hidden = boards.concealedOf(b), known = unclear.filter((id) => ![...b.elements.values()].some((e) => e.ext?.id === id && hidden.has(e.id)));
    if (known.length) result.warnings.push(`Zu ${known.slice(0, 5).join(', ')} gibt es mehrere Karten. Es wurde nicht abgeglichen.`);
    if (known.length < unclear.length) result.warnings.push('Zu einem Ticket gibt es mehrere Karten. Es wurde nicht abgeglichen.');
  }
  if (dug) log.info('Tickets ohne neue Karte: Die bisherige wurde verborgen gelöscht', { boardId });
  // Dann die Karten zu ihren Tickets, jede für sich. Ein abgelehntes Ticket hält die übrigen nicht auf
  for (const id of out) {
    const notes = await pushCard(boardId, id, api, conn, link, result);
    if (!notes) return null;
    result.warnings.push(...notes);
  }
  if (locked) result.warnings.push('Karten auf gesperrten Ebenen wurden nicht abgeglichen.');
  return result;
}

// Hinweise liegen deutsch in der Datenbank, denn der Abgleich im Hintergrund kennt keine Sprache. Übersetzt wird beim Anzeigen (spoken): entweder der
// ganze Hinweis oder, wenn er mit dem Ticket beginnt, der Grund dahinter. Gekürzt wird nur zwischen zwei Hinweisen, sonst fände sich der letzte nicht mehr.
const NOTE_LENGTH = 300;
function shorten(notes) {
  let out = '';
  for (const n of notes) {
    if (out && out.length + 2 + n.length > NOTE_LENGTH) break;
    out += (out ? '; ' : '') + n;
  }
  return out.slice(0, NOTE_LENGTH);
}
function spoken(note) {
  const whole = i18n.tr(note), at = note.indexOf(': ') + 2;
  return whole !== note || at < 2 ? whole : note.slice(0, at) + i18n.tr(note.slice(at));
}

// byHand: Jemand hat den Abgleich angestoßen und erfährt sein Ergebnis. Konflikte des automatischen sieht niemand, darum zählt sie die Verbindung mit,
// bis zum nächsten von Hand.
async function sync(boardId, { byHand = false } = {}) {
  if (running.has(boardId)) return null;
  running.add(boardId);
  const result = { created: 0, updated: 0, pushed: 0, conflicts: 0, warnings: [] };
  const missed = () => result.conflicts && db.query('UPDATE board_trackers SET conflicts = conflicts + $2::int WHERE board_id = $1', [boardId, result.conflicts]);
  try {
    const r = await run(boardId, result);
    if (!r) { // Verknüpfung oder Board gilt so nicht mehr
      await missed();
      return null;
    }
    const note = shorten(r.warnings || []);
    await db.query('UPDATE board_trackers SET last_sync = now(), last_error = $2, conflicts = CASE WHEN $3::boolean THEN 0 ELSE conflicts + $4::int END WHERE board_id = $1', [boardId, note, byHand, r.conflicts]);
    boards.broadcast(boardId, { type: 'tracker' });
    return r;
  } catch (e) {
    await missed();
    await db.query('UPDATE board_trackers SET last_error = $2 WHERE board_id = $1', [boardId, e.status ? String(e.message).slice(0, NOTE_LENGTH) : 'Interner Fehler']); // ohne Status: nicht für Menschen geschrieben
    throw e;
  } finally {
    running.delete(boardId);
  }
}

// full: Abfrage und Projekt gehen nur an die Administration
async function status(boardId, full = false) {
  const l = await db.one(`SELECT l.approved, l.query, l.project, l.last_sync, l.last_error, l.conflicts, l.connection_id, c.name, c.kind FROM board_trackers l JOIN tracker_connections c ON c.id = l.connection_id WHERE l.board_id = $1`, [boardId]);
  return l ? { name: l.name, kind: l.kind, approved: l.approved, ...(full ? { connectionId: String(l.connection_id), query: l.query, project: l.project } : {}), conflicts: l.conflicts || 0, lastSync: l.last_sync ? new Date(l.last_sync).getTime() : null, lastError: String(l.last_error || '').split('; ').map(spoken).join('; ') } : null;
}

async function linkBoard(boardId, user, body) {
  checkId(body.connectionId);
  const c = await db.one('SELECT kind FROM tracker_connections WHERE id = $1', [body.connectionId]);
  if (!c) throw fail('Verbindung nicht gefunden.', 404);
  const query = String(body.query || '').trim().slice(0, 2000);
  const project = String(body.project || '').trim().slice(0, 200);
  if (!query) throw fail('Bitte gib eine Abfrage an.');
  if (c.kind === 'azure' && !project) throw fail('Für Azure DevOps ist das Projekt nötig.');
  await db.query(
    `INSERT INTO board_trackers (board_id, connection_id, query, project, created_by, approved) VALUES ($1, $2, $3, $4, $5, true)
     ON CONFLICT (board_id) DO UPDATE SET connection_id = EXCLUDED.connection_id, query = EXCLUDED.query, project = EXCLUDED.project, created_by = EXCLUDED.created_by, approved = true, last_error = '', conflicts = 0,
       buried = CASE WHEN board_trackers.connection_id = EXCLUDED.connection_id THEN board_trackers.buried ELSE '{}' END`,
    [boardId, body.connectionId, query, project, user.id]);
}

// Alle Verknüpfungen für die Administration
async function links() {
  const rows = (await db.query(`SELECT t.board_id, b.name AS board, c.name, t.query, t.project, t.approved, coalesce(u.display_name, u.username) AS by
    FROM board_trackers t JOIN boards b ON b.id = t.board_id JOIN tracker_connections c ON c.id = t.connection_id LEFT JOIN users u ON u.id = t.created_by ORDER BY t.approved, ${byName('b.name')}, b.id`)).rows;
  return rows.map((r) => ({ boardId: r.board_id, board: r.board, connection: r.name, query: r.query, project: r.project, approved: r.approved, by: r.by || '' }));
}

async function approve(boardId) {
  if (!(await db.query('UPDATE board_trackers SET approved = true WHERE board_id = $1', [boardId])).rowCount) throw fail('Dieses Board ist nicht verbunden.', 404);
}

async function unlink(boardId) {
  await db.query('DELETE FROM board_trackers WHERE board_id = $1', [boardId]);
}

// Gemeinsamer Stand gleich nach dem Anlegen: nur Titel und Beschreibung, denn nur sie gingen hinaus. Alles Übrige der Karte holt der nächste Abgleich nach,
// und was sie nicht angibt, kommt aus dem Ticket.
function firstMarks(id, card, made, api) {
  const sent = api.wire(card), base = marksOf(id, card, made || sent);
  for (const f of FIELDS) {
    if (f === 'title' || f === 'description') {
      if (made && !same(f, made, sent)) base.ticket[f] = mark(id, 'ticket', f, sent);
    } else if (value(f, card) !== value(f, {})) {
      base.card[f] = CHANGED;
      if (!made) base.ticket[f] = FIRST;
    } else base.ticket[f] = made ? CHANGED : FIRST;
  }
  return base;
}

// Karte als neues Ticket anlegen
// again(): Rechte noch einmal prüfen, denn der andere Dienst lässt sich Zeit
async function createIssue(boardId, elementId, user, role, again) {
  const link = await db.one(`SELECT l.*, c.id AS cid, c.kind, c.base_url, c.username, c.secret, c.sealed FROM board_trackers l JOIN tracker_connections c ON c.id = l.connection_id WHERE l.board_id = $1`, [boardId]);
  if (!link) throw fail('Dieses Board ist nicht verbunden.');
  if (!link.approved) throw fail('Diese Verknüpfung ruht, bis die Administration sie freigibt.', 403);
  if (!link.project) throw fail('Für neue Tickets fehlt das Projekt in der Verbindung des Boards.');
  const b = await boards.load(boardId);
  const card = b && b.elements.get(String(elementId));
  if (!card || card.type !== 'card' || !boards.canSeeElement(b, card, user.id, role)) throw fail('Karte nicht gefunden.', 404);
  if (card.ext) throw fail('Diese Karte ist bereits verbunden.', 409);
  const assertOpen = (el) => {
    if (boardConfig.layerLocked(b.session, el)) throw fail('Die Ebene dieses Elements ist gesperrt. Entsperre sie zuerst auf dem Board.', 409);
    if (reviewContent.held(b, el)) throw fail('Dieser Bereich wird gerade geprüft und ist dafür gesperrt.', 409);
  };
  assertOpen(card);
  const conn = { id: link.cid, kind: link.kind, base_url: link.base_url, username: link.username, secret: link.secret, sealed: link.sealed };
  await again(); // vor dem Anlegen: Ein Ticket ließe sich nicht zurücknehmen
  const ready = b.elements.get(card.id);
  if (b.removed || ready?.type !== 'card' || ready.ext || !boards.canSeeElement(b, ready, user.id, role)) throw fail('Karte nicht gefunden.', 404);
  boards.assertWritable(b);
  assertOpen(ready);
  const api = client(conn), created = await api.create(conn, link, ready);
  // Angenommen, aber ohne Kennung: Verbinden lässt sich die Karte so nicht, und ein zweiter Versuch legte das Ticket womöglich doppelt an
  if (!created) throw fail('Der Dienst hat zum neuen Ticket keine Kennung genannt. Sieh dort nach, ob es angelegt wurde, bevor du es noch einmal versuchst.', 424);
  const id = String(created);
  // Was der Dienst von sich aus eingetragen hat (Status, Priorität), ist noch keine Änderung von jemandem
  const made = await api.get(conn, id, link).catch(() => null);
  await again();
  // Der andere Dienst lässt sich Zeit: Das Board kann neu geladen, die Karte geändert oder gelöscht sein
  const live = await current(boardId), now = live?.elements.get(ready.id);
  const taken = now && [...live.elements.values()].some((e) => e.ext?.c === String(conn.id) && e.ext.id === id);
  if (now?.type === 'card' && !now.ext && !taken) boards.setElements(live, [{ ...now, key: id, link: client(conn).url(conn, id, link), ext: { c: String(conn.id), id, updated: made?.updated || '', hash: pack(firstMarks(id, ready, made, api)) } }], { onLocked: true });
  return { id };
}

// Alle verbundenen Boards nacheinander. Dauert ein Durchgang länger als der Takt, fällt der nächste aus.
let ticking = false;
async function tick() {
  if (ticking) return;
  ticking = true;
  try {
    const rows = (await db.query('SELECT t.board_id FROM board_trackers t JOIN boards b ON b.id = t.board_id WHERE b.archived_at IS NULL AND b.deleted_at IS NULL AND t.approved')).rows;
    for (const { board_id: id } of rows) {
      const fresh = !boards.cache.has(id) && !boards.isLoading(id);
      await sync(id).catch((e) => log.warn('Abgleich fehlgeschlagen', { boardId: id, reason: e.message }));
      // Nur hierfür geladen: nicht im Speicher behalten. Was dabei geändert wurde, muss vorher gespeichert sein
      if (fresh) {
        await boards.flushBoard(id);
        boards.retire(id);
      }
    }
  } finally {
    ticking = false;
  }
}

function schedule() {
  setInterval(() => tick().catch((e) => log.error('Abgleich nicht möglich', { err: e })), SYNC_MS).unref();
}

module.exports = { connections, createConnection, replaceToken, removeConnection, testConnection, sync, status, links, approve, linkBoard, unlink, createIssue, schedule, tick, spoken, stripHtml, fingerprint };
