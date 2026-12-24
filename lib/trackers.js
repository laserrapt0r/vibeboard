'use strict';
const log = require('./log').child('trackers');
// Abgleich von Karten mit Jira und Azure DevOps in beide Richtungen.
// Änderungen werden über einen Fingerabdruck erkannt; ändern sich Karte und Ticket gleichzeitig, gewinnt das Ticket.
// Die Änderungszeit allein sagt nichts: Auch der eigene Abgleich setzt sie neu. Als geändert gilt ein Ticket erst, wenn sein Inhalt abweicht.
const crypto = require('crypto');
const db = require('./db');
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
  return (await db.query('SELECT * FROM tracker_connections ORDER BY name')).rows.map(publicConn);
}

async function createConnection(user, body) {
  const kind = body.kind === 'azure' ? 'azure' : 'jira';
  const name = String(body.name || '').trim().slice(0, 80);
  const baseUrl = String(body.baseUrl || '').trim().replace(/\/+$/, '');
  const secret = String(body.secret || '').trim();
  if (!name || !/^https?:\/\/\S+$/i.test(baseUrl) || !secret) throw fail('Bitte gib Name, Adresse und Token an.');
  // Die Kennung vorab: Das Token ist an sie und die Adresse gebunden
  const { id } = await db.one(`SELECT nextval(pg_get_serial_sequence('tracker_connections', 'id')) AS id`);
  const { text, sealed } = credentials.packTracker({ id, base_url: baseUrl, secret });
  await db.query('INSERT INTO tracker_connections (id, kind, name, base_url, username, secret, sealed, created_by) VALUES ($1, $2, $3, $4, $5, $6, $7, $8)',
    [id, kind, name, baseUrl, String(body.username || '').trim().slice(0, 200), text, sealed, user.id]);
  return String(id);
}

async function replaceToken(id, body) {
  checkId(id);
  const secret = String(body.secret || '').trim();
  if (!secret) throw fail('Bitte gib das neue Token an.');
  const row = await db.one('SELECT id, name, base_url FROM tracker_connections WHERE id = $1', [id]);
  if (!row) throw fail('Verbindung nicht gefunden.', 404);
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
    log.warn('Dienst nicht erreichbar', { err: e });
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
  const data = await res.json().catch(() => undefined);
  if (data === undefined) throw fail('Unter dieser Adresse antwortet kein passender Dienst.', 424);
  return data;
}

/* ---------------- Vergleichen ---------------- */

const FIELDS = ['title', 'description', 'status', 'due', 'priority', 'tags'];
const plain = (v) => String(v || '').replace(/\s+/g, ' ').trim();
// Dienste ändern beim Speichern Leerzeichen, Umbrüche und die Reihenfolge der Schlagwörter: Das ist keine Änderung von jemandem
const loose = (field, v) => (field === 'tags' ? JSON.stringify([...new Set((v || []).map((t) => plain(t).replace(/ /g, '-').toLowerCase()))].sort()) : plain(v));
const same = (field, a, b) => loose(field, a[field]) === loose(field, b[field]);
const exact = (field, a, b) => (field === 'tags' ? JSON.stringify([...(a.tags || [])].sort()) === JSON.stringify([...(b.tags || [])].sort()) : (a[field] || '') === (b[field] || ''));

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
 * push(c, id, card, remote, link): sendet nur, was vom Ticketstand remote abweicht. So bleibt stehen, was dort jemand in einem anderen Feld ändert.
 * Liefert { warning, refused, open }: refused nimmt der Dienst nicht an, open ist gescheitert und kommt beim nächsten Abgleich erneut.
 * get(c, id, link): das Ticket, wie es jetzt ist, in derselben Form wie aus list.
 */
const jira = {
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
  async push(c, id, card, remote) {
    const fields = {}, path = `/rest/api/2/issue/${encodeURIComponent(id)}`;
    const labels = (card.tags || []).map((t) => t.replace(/\s+/g, '-'));
    if (!exact('title', card, remote)) fields.summary = card.title;
    if (!exact('description', card, remote)) fields.description = card.description || '';
    if (!exact('due', card, remote)) fields.duedate = card.due || null;
    if (!exact('tags', card, remote)) fields.labels = labels;
    if (card.priority && !exact('priority', card, remote)) fields.priority = { name: JIRA_NAME[card.priority] };
    if (Object.keys(fields).length) await call(c, path, { method: 'PUT', body: { fields } });
    if (!card.status || card.status === remote.status) return {};
    try {
      const t = await call(c, `${path}/transitions`);
      const hit = ((t && t.transitions) || []).find((x) => x.to && String(x.to.name).toLowerCase() === card.status.toLowerCase());
      if (!hit) return { warning: `${id}: Status „${card.status}“ ist von hier aus nicht erreichbar`, refused: ['status'] };
      await call(c, `${path}/transitions`, { method: 'POST', body: { transition: { id: hit.id } } });
    } catch (e) {
      return { warning: `${id}: ${i18n.tr(e.message)}`, open: ['status'] };
    }
    return {};
  },
  async create(c, link, card) {
    const r = await call(c, '/rest/api/2/issue', { method: 'POST', body: { fields: { project: { key: link.project }, issuetype: { name: 'Task' }, summary: card.title, description: card.description || '' } } });
    return r.key;
  },
  test: (c) => call(c, '/rest/api/2/myself'),
  url: (c, id) => `${c.base_url}/browse/${encodeURIComponent(id)}`,
};

/* ---------------- Azure DevOps ---------------- */

const AZ_API = 'api-version=7.1';
const AZ_PRIO = { 1: 'critical', 2: 'high', 3: 'medium', 4: 'low' };
const AZ_NUM = { critical: 1, high: 2, medium: 3, low: 4 };
const AZ_FIELDS = ['System.Title', 'System.Description', 'System.State', 'System.AssignedTo', 'System.Tags', 'System.ChangedDate', 'Microsoft.VSTS.Common.Priority', 'Microsoft.VSTS.Scheduling.DueDate', 'Microsoft.VSTS.Scheduling.TargetDate'];
const stripHtml = (s) => String(s || '').replace(/<br\s*\/?>/gi, '\n').replace(/<\/(p|div|li)>/gi, '\n').replace(/<[^>]*>/g, '').replace(/&nbsp;/g, ' ').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&').trim();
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
  async push(c, id, card, remote, link) {
    const patch = [];
    const set = (path, value) => patch.push({ op: 'add', path: `/fields/${path}`, value });
    if (!exact('title', card, remote)) set('System.Title', card.title);
    if (!exact('description', card, remote)) set('System.Description', htmlOf(card.description));
    if (!exact('tags', card, remote)) set('System.Tags', (card.tags || []).join('; '));
    if (card.priority && !exact('priority', card, remote)) set('Microsoft.VSTS.Common.Priority', AZ_NUM[card.priority]);
    if (card.status && card.status !== remote.status) set('System.State', card.status);
    const url = `${azPath(link)}/workitems/${encodeURIComponent(id)}?${AZ_API}`;
    // Mit dem Stand, auf dem die Änderung beruht: Hat das Ticket inzwischen jemand geändert, lehnt der Dienst ab
    const send = (body) => call(c, url, { method: 'PATCH', type: 'application/json-patch+json', body: [...(remote.rev ? [{ op: 'test', path: '/rev', value: remote.rev }] : []), ...body] });
    if (!card.due || card.due === remote.due) {
      if (patch.length) await send(patch);
      return {};
    }
    // Nicht jeder Work-Item-Typ kennt ein Datumsfeld: Der Rest soll trotzdem ankommen
    try {
      await send([...patch, { op: 'add', path: `/fields/Microsoft.VSTS.Scheduling.${remote.dueField}`, value: card.due }]);
      return {};
    } catch (e) {
      if (e.answered !== 400) throw e;
      if (patch.length) await send(patch);
      return { warning: `${id}: Fälligkeit nicht übernommen, dieser Typ hat kein Datumsfeld`, refused: ['due'] };
    }
  },
  async create(c, link, card) {
    const body = [{ op: 'add', path: '/fields/System.Title', value: card.title }, { op: 'add', path: '/fields/System.Description', value: htmlOf(card.description) }];
    const r = await call(c, `${azPath(link)}/workitems/$Task?${AZ_API}`, { method: 'POST', type: 'application/json-patch+json', body });
    return String(r.id);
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
  if (el) el.ext.hash = fingerprint(el);
  return el;
}

// Das Board, wie es jetzt im Speicher steht. Zwischen zwei Anfragen an den Dienst kann es entladen, wiederhergestellt, archiviert oder gelöscht worden
// sein: nach jedem await neu holen, und was es nicht mehr annimmt, geht auch nicht mehr an die Tickets
async function current(boardId) {
  const b = await boards.load(boardId);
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

// Was der Stand eines Tickets für diese Karte bedeutet: nichts, nur eine neue Änderungszeit, oder ein neuer Inhalt
function pull(b, card, issue, conn, link, result) {
  const next = cardFrom(issue, card, conn, link);
  if (!next) return false;
  // Frisch angelegte Tickets: Die Änderungszeit ist noch unbekannt
  if (!card.ext.updated || issue.updated === card.ext.updated) return false;
  if (next.ext.hash === card.ext.hash) {
    // Am Inhalt hat sich dort nichts geändert, höchstens an der Zuweisung. Was hier jemand geändert hat, bleibt und geht noch hinaus
    const who = issue.assignee === (card.assignee || '') ? {} : { assignee: next.assignee, assigneeId: undefined };
    boards.setElements(b, [{ ...card, ...who, ext: { ...card.ext, updated: issue.updated } }]);
    return false;
  }
  if (fingerprint(card) !== card.ext.hash && fingerprint(card) !== next.ext.hash) result.conflicts++;
  boards.setElements(b, [next]);
  result.updated++;
  return true;
}

/*
 * Nach dem Senden: Feld für Feld vergleichen, was gesendet wurde (own auf der Karte, full im Ticket), was vorher dort stand (before) und was jetzt
 * dort steht (after, their in der Form der Karte).
 * - angekommen: gilt als abgeglichen; was inzwischen auf der Karte dazukam, bleibt und geht beim nächsten Mal hinaus
 * - steht dort etwas Drittes, hat es jemand im Ticket geändert: Das Ticket gewinnt
 * - steht dort noch das Alte: nicht angenommen, dann zeigt die Karte wieder den Stand des Tickets, oder nur gescheitert (open), dann bleibt sie
 */
function settle(card, { own, full, known, before }, after, their, open, result) {
  const next = { ...card }, base = {};
  let fought = false;
  for (const f of FIELDS) {
    const theirs = f === 'title' && !own.title; // ohne Titel geht keiner hinaus: Es gilt der des Tickets
    if (same(f, after, full) && !theirs) {
      base[f] = own[f];
      continue;
    }
    base[f] = their[f];
    if (same(f, after, before)) {
      if (!open.includes(f) && same(f, card, own)) next[f] = their[f];
      continue;
    }
    if (!same(f, card, known)) fought = true;
    next[f] = their[f];
  }
  if (fought) result.conflicts++;
  if (after.assignee !== before.assignee) Object.assign(next, { assignee: their.assignee, assigneeId: undefined });
  for (const k of Object.keys(next)) if (next[k] === undefined) delete next[k];
  return { ...next, ext: { ...card.ext, updated: after.updated || card.ext.updated, hash: fingerprint(base) } };
}

// Die Änderungen einer Karte an ihr Ticket geben. Liefert einen Hinweis oder null; undefined: Der Abgleich endet hier.
async function pushCard(boardId, id, api, conn, link, result) {
  if (!(await linked(boardId, link))) return undefined;
  let b = null;
  const find = () => {
    const { mine, twice } = cardsOf(b, conn.id);
    return twice.has(id) ? null : mine.get(id) || null;
  };
  // Den Hinweis lesen alle, die bearbeiten dürfen: Zu einer verborgenen Karte nennt er weder Ticket noch Status
  const note = (text) => {
    const card = find();
    return card && !boards.concealedOf(b).has(card.id) ? text : 'Ein Ticket ließ sich nicht vollständig aktualisieren.';
  };
  // Die Liste kann älter sein, wenn vor dieser Karte andere an der Reihe waren: Maßgeblich ist das Ticket, wie es jetzt ist
  let problem = null;
  const before = await api.get(conn, id, link).catch((e) => void (problem = `${id}: ${i18n.tr(e.message)}`));
  b = await current(boardId);
  if (!b) return undefined;
  if (!before) return note(problem);
  // Ab hier kein await, bis die Fassung feststeht
  let card = find();
  if (!card || boardConfig.layerLocked(b.session, card) || pull(b, card, before, conn, link, result)) return null;
  const own = find(), known = cardFrom(before, own, conn, link);
  if (!known || fingerprint(own) === own.ext.hash) return null;
  const full = { ...own, title: own.title || before.title, tags: [...(own.tags || []), ...before.tags.slice(MAX_TAGS)] };
  // Was die Karte nur gekürzt zeigt und niemand geändert hat, bleibt im Ticket vollständig
  for (const f of FIELDS) if (exact(f, own, known)) full[f] = before[f];
  let refused = [], open = [], failed = false;
  try {
    ({ warning: problem = null, refused = [], open = [] } = await api.push(conn, id, full, before, link));
  } catch (e) {
    // Vielleicht kam es trotzdem an, etwa wenn nur die Antwort ausblieb: Das zeigt erst das Ticket
    problem = `${id}: ${i18n.tr(e.message)}`;
    failed = true;
    open = FIELDS;
  }
  if (!failed) result.pushed++;
  const after = await api.get(conn, id, link).catch(() => null);
  b = await current(boardId);
  if (!b) return undefined;
  card = find();
  const their = card && after && cardFrom(after, card, conn, link);
  if (their) {
    const next = settle(card, { own, full, known, before }, after, their, open, result);
    const onlyNoted = fingerprint(next) === fingerprint(card) && next.assignee === card.assignee;
    boards.setElements(b, [next], { onLocked: onlyNoted });
  } else if (card && !failed) {
    // Der neue Stand ließ sich nicht lesen. Die alte Änderungszeit bleibt: Der nächste Abgleich vergleicht den Inhalt
    const base = Object.fromEntries(FIELDS.map((f) => [f, [...refused, ...open].includes(f) ? known[f] : own[f]]));
    boards.setElements(b, [{ ...card, ext: { ...card.ext, updated: card.ext.updated || before.updated, hash: fingerprint(base) } }], { onLocked: true });
  }
  return problem && note(problem);
}

async function run(boardId) {
  const link = await db.one(LINK, [boardId]);
  if (!link) return { created: 0, updated: 0, pushed: 0, conflicts: 0 };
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
  const result = { created: 0, updated: 0, pushed: 0, conflicts: 0, warnings: [] };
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
    if (pull(b, card, issue, conn, link, result)) continue;
    if (fingerprint(card) !== card.ext.hash) out.push(issue.id);
    else if (!card.ext.updated) boards.setElements(b, [{ ...card, ext: { ...card.ext, updated: issue.updated } }], { onLocked: true });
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
    const warning = await pushCard(boardId, id, api, conn, link, result);
    if (warning === undefined) return null;
    if (warning) result.warnings.push(warning);
  }
  if (locked) result.warnings.push('Karten auf gesperrten Ebenen wurden nicht abgeglichen.');
  return result;
}

async function sync(boardId) {
  if (running.has(boardId)) return null;
  running.add(boardId);
  try {
    const r = await run(boardId);
    if (!r) return null; // Verknüpfung oder Board gilt so nicht mehr
    const note = r.warnings && r.warnings.length ? r.warnings.join('; ').slice(0, 300) : '';
    await db.query('UPDATE board_trackers SET last_sync = now(), last_error = $2 WHERE board_id = $1', [boardId, note]);
    boards.broadcast(boardId, { type: 'tracker' });
    return r;
  } catch (e) {
    await db.query('UPDATE board_trackers SET last_error = $2 WHERE board_id = $1', [boardId, String(e.message).slice(0, 300)]);
    throw e;
  } finally {
    running.delete(boardId);
  }
}

// full: Abfrage und Projekt gehen nur an die Administration
async function status(boardId, full = false) {
  const l = await db.one(`SELECT l.approved, l.query, l.project, l.last_sync, l.last_error, l.connection_id, c.name, c.kind FROM board_trackers l JOIN tracker_connections c ON c.id = l.connection_id WHERE l.board_id = $1`, [boardId]);
  return l ? { name: l.name, kind: l.kind, approved: l.approved, ...(full ? { connectionId: String(l.connection_id), query: l.query, project: l.project } : {}), lastSync: l.last_sync ? new Date(l.last_sync).getTime() : null, lastError: i18n.tr(l.last_error) } : null;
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
     ON CONFLICT (board_id) DO UPDATE SET connection_id = EXCLUDED.connection_id, query = EXCLUDED.query, project = EXCLUDED.project, created_by = EXCLUDED.created_by, approved = true, last_error = '',
       buried = CASE WHEN board_trackers.connection_id = EXCLUDED.connection_id THEN board_trackers.buried ELSE '{}' END`,
    [boardId, body.connectionId, query, project, user.id]);
}

// Alle Verknüpfungen für die Administration
async function links() {
  const rows = (await db.query(`SELECT t.board_id, b.name AS board, c.name, t.query, t.project, t.approved, coalesce(u.display_name, u.username) AS by
    FROM board_trackers t JOIN boards b ON b.id = t.board_id JOIN tracker_connections c ON c.id = t.connection_id LEFT JOIN users u ON u.id = t.created_by ORDER BY t.approved, b.name`)).rows;
  return rows.map((r) => ({ boardId: r.board_id, board: r.board, connection: r.name, query: r.query, project: r.project, approved: r.approved, by: r.by || '' }));
}

async function approve(boardId) {
  if (!(await db.query('UPDATE board_trackers SET approved = true WHERE board_id = $1', [boardId])).rowCount) throw fail('Dieses Board ist nicht verbunden.', 404);
}

async function unlink(boardId) {
  await db.query('DELETE FROM board_trackers WHERE board_id = $1', [boardId]);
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
  const id = await client(conn).create(conn, link, ready);
  await again();
  // Noch keine Änderungszeit bekannt: Der nächste Abgleich übernimmt sie, die Karte gilt so lange als unverändert
  // Der andere Dienst lässt sich Zeit: Das Board kann neu geladen, die Karte geändert oder gelöscht sein
  const live = await current(boardId), now = live?.elements.get(ready.id);
  const taken = now && [...live.elements.values()].some((e) => e.ext?.c === String(conn.id) && e.ext.id === id);
  if (now?.type === 'card' && !now.ext && !taken) boards.setElements(live, [{ ...now, key: id, link: client(conn).url(conn, id, link), ext: { c: String(conn.id), id, updated: '', hash: fingerprint(ready) } }], { onLocked: true });
  return { id };
}

function schedule() {
  const tick = async () => {
    const rows = (await db.query('SELECT t.board_id FROM board_trackers t JOIN boards b ON b.id = t.board_id WHERE b.archived_at IS NULL AND t.approved')).rows;
    for (const r of rows) await sync(r.board_id).catch((e) => log.warn('Abgleich fehlgeschlagen', { boardId: r.board_id, reason: e.message }));
  };
  setInterval(() => tick().catch((e) => log.error('Abgleich nicht möglich', { err: e })), SYNC_MS).unref();
}

module.exports = { connections, createConnection, replaceToken, removeConnection, testConnection, sync, status, links, approve, linkBoard, unlink, createIssue, schedule, fingerprint };
