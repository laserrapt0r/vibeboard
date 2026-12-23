'use strict';
// Einbettungen: ein Board oder ein einzelner Frame davon zum Ansehen in fremden Seiten, ohne Konto und ohne Sitzung.
// Hinaus geht nur, was die Positivliste unten nennt: keine Kommentare, Namen von Konten, Reaktionen oder Dateien, nichts Privates und
// nichts Verborgenes. Bei einem Frame verlässt auch der Rest des Boards den Server nicht.
const crypto = require('crypto');
const zlib = require('zlib');
const { promisify } = require('util');
const db = require('./db');
const auth = require('./auth');
const boards = require('./boards');
const settings = require('./settings');
const EmbedHosts = require('../public/js/embed-hosts.js');
const TableOps = require('../public/js/table-ops.js');
const log = require('./log').child('embeds');
const { HttpError } = require('./http');

const gzip = promisify(zlib.gzip);
const MAX_ACTIVE = 20; // steht auch in der Meldung dazu
const MAX_DAYS = 3650;
const TOUCH_MS = 60 * 60000; // so genau muss der Zeitpunkt der letzten Nutzung nicht sein
const FRESH_MS = 5000; // so lange gilt ein Stand, auch wenn sich das Board gerade laufend ändert
const MAX_IMAGE_CHARS = 25 * 1024 * 1024; // Bilddaten einer Antwort zusammen
const MAX_CACHE_BYTES = 64 * 1024 * 1024;

const gone = () => new HttpError(404, 'Dieses eingebettete Board ist nicht verfügbar.', 'embed_gone');

/* ---------------- Vorgaben der Administration ---------------- */

// Seiten, die einbetten dürfen, als Quellen für frame-ancestors. Leer: Es gibt keine Einbettungen.
const sources = (c) => (c.boardEmbeds ? EmbedHosts.sources(EmbedHosts.parseList(c.boardEmbedSites).hosts, null) : []);
async function ancestors() {
  return sources((await settings.get()).collab);
}

// Eine Einbettung ist eine Freigabe ohne Konto und ohne Kennwort. Lässt die Administration solche Freigaben nicht zu, ruhen auch sie.
function blocked(c) {
  if (!c.boardEmbeds) return 'off';
  if (!sources(c).length) return 'sites';
  if (c.linkMax === 'private') return 'links';
  return c.linkPasswordRequired ? 'password' : null;
}

/* ---------------- Verwalten ---------------- */

const frameOk = (b, el) => !!el && el.type === 'frame' && !el.concealed && boards.canSeeElement(b, el, '0', 'viewer');

const publicEmbed = (b) => (e) => ({
  id: String(e.id), label: e.label || '', createdAt: new Date(e.created_at).getTime(), createdBy: e.creator || null,
  expiresAt: e.expires_at ? new Date(e.expires_at).getTime() : null, expired: !!e.expires_at && new Date(e.expires_at) <= new Date(),
  frame: e.frame_id ? { title: String(b?.elements.get(e.frame_id)?.title || '').slice(0, 200), available: frameOk(b, b?.elements.get(e.frame_id)) } : null,
});

async function list(boardId) {
  const c = (await settings.get()).collab;
  const b = await boards.load(boardId);
  const rows = (await db.query(`SELECT e.*, u.display_name AS creator FROM board_embeds e LEFT JOIN users u ON u.id = e.created_by
    WHERE e.board_id = $1 AND e.revoked_at IS NULL ORDER BY e.created_at DESC LIMIT 200`, [boardId])).rows;
  const frames = b ? [...b.elements.values()].filter((el) => el.type === 'frame' && el.kind !== 'topic' && frameOk(b, el)) : [];
  return {
    blocked: blocked(c), sites: sources(c), embeds: rows.map(publicEmbed(b)),
    frames: frames.sort((a, z) => (a.order || 0) - (z.order || 0)).slice(0, 500).map((el) => ({ id: el.id, title: String(el.title || '').slice(0, 200) })),
  };
}

const BLOCKED_TEXT = {
  off: 'Das Einbetten von Boards ist in dieser Installation abgeschaltet.',
  sites: 'Die Administration hat noch keine Seiten zum Einbetten erlaubt.',
  links: 'Die Administration hat Link-Freigaben abgeschaltet. Damit ruhen auch Einbettungen.',
  password: 'Die Administration verlangt ein Kennwort für Links. Einbettungen haben keines und ruhen deshalb.',
};

// Liefert die Kennung im Klartext genau einmal (gespeichert wird nur der Hash)
async function create(boardId, user, { frameId, days, label }) {
  const why = blocked((await settings.get()).collab);
  if (why) throw new HttpError(403, BLOCKED_TEXT[why], 'embed_blocked');
  const b = await boards.load(boardId);
  if (!b) throw new HttpError(404, 'Board nicht gefunden.');
  const frame = frameId === undefined || frameId === null || frameId === '' ? null : frameId;
  if (frame !== null && (typeof frame !== 'string' || !frameOk(b, b.elements.get(frame)))) throw new HttpError(400, 'Dieser Frame lässt sich nicht einbetten.');
  const d = days === undefined || days === null || days === 0 ? null : Number(days);
  if (d !== null && !(Number.isInteger(d) && d >= 1 && d <= MAX_DAYS)) throw new HttpError(400, 'Ungültige Gültigkeit.');
  const name = typeof label === 'string' ? label.replace(/[\p{Cc}\p{Cs}\u061c\u200b\u200e\u200f\u2028-\u202e\u2060-\u2069\ufeff]+/gu, ' ').trim().slice(0, 80).replace(/[\ud800-\udbff]$/, '') : '';
  const token = crypto.randomBytes(24).toString('base64url');
  // Zählen und Anlegen in einer Transaktion mit Sperre auf dem Board: Gleichzeitige Anfragen kommen nicht über die Grenze
  const row = await db.tx(async (c) => {
    await c.query('SELECT 1 FROM boards WHERE id = $1 FOR UPDATE', [boardId]);
    return (await c.query(
      `INSERT INTO board_embeds (board_id, token_hash, frame_id, label, created_by, expires_at)
       SELECT $1, $2, $3, $4, $5, now() + $6::int * interval '1 day'
        WHERE (SELECT count(*) FROM board_embeds WHERE board_id = $1 AND revoked_at IS NULL AND (expires_at IS NULL OR expires_at > now())) < $7
       RETURNING *`, [boardId, auth.sha256(token), frame, name || null, user.id, d, MAX_ACTIVE])).rows[0];
  });
  if (!row) throw new HttpError(409, 'Je Board sind höchstens 20 Einbettungen möglich.');
  return { token, embed: publicEmbed(b)(row) };
}

async function revoke(boardId, id) {
  if (!/^\d{1,18}$/.test(String(id))) return false;
  const row = await db.one('UPDATE board_embeds SET revoked_at = now() WHERE id = $1 AND board_id = $2 AND revoked_at IS NULL RETURNING id', [id, boardId]);
  if (row) cache.delete(String(row.id));
  return !!row;
}

// Die Administration schaltet das Einbetten ab: Alte Links leben beim späteren Einschalten nicht wieder auf
async function revokeAll() {
  const n = (await db.query('UPDATE board_embeds SET revoked_at = now() WHERE revoked_at IS NULL')).rowCount;
  cache.clear();
  log.info('Einbetten abgeschaltet – alle Einbettungen widerrufen', { count: n });
}

// Dieselbe Frist wie für Link-Freigaben: Was so lange niemand aufruft, endet
async function expireUnused(days) {
  return (await db.query('UPDATE board_embeds SET revoked_at = now() WHERE revoked_at IS NULL AND used_at < now() - make_interval(days => $1) RETURNING board_id AS id', [days])).rows;
}

const cleanup = () => db.query(`DELETE FROM board_embeds WHERE revoked_at < now() - interval '30 days' OR expires_at < now() - interval '30 days'`);

/* ---------------- Ausliefern: Positivliste ---------------- */

const BOX = ['x', 'y', 'w', 'h', 'z', 'rotation'];
const TEXT = ['text', 'runs', 'font', 'fontSize', 'bold', 'italic', 'underline', 'strike', 'align', 'valign', 'textColor'];
const LINE = ['stroke', 'strokeWidth', 'dash'];
const FIELDS = {
  sticky: [...BOX, ...TEXT, 'link', 'opacity', 'fill', 'tags', 'shape'],
  text: [...BOX, ...TEXT, 'link', 'opacity', 'color'],
  shape: [...BOX, ...TEXT, ...LINE, 'link', 'opacity', 'shape', 'fill', 'tags'],
  frame: [...BOX, 'link', 'title', 'fill', 'stroke', 'lanes', 'kind'],
  card: [...BOX, 'link', 'title', 'description', 'color', 'font', 'status', 'priority', 'key', 'start', 'due', 'points', 'tags'],
  code: [...BOX, 'link', 'text', 'lang', 'theme', 'fontSize', 'title', 'lineNumbers'],
  table: [...BOX, 'rows', 'cols', 'cells', 'styles', 'colDefs', 'colW', 'rowH', 'header', 'headerFill', 'fill', 'stroke', 'textColor', 'fontSize'],
  emoji: [...BOX, 'link', 'opacity', 'char'],
  image: [...BOX, 'link', 'opacity', 'src', 'alt', 'crop'],
  link: [...BOX, 'url', 'title', 'description', 'name', 'src'],
  connector: ['z', ...LINE, 'from', 'to', 'waypoints', 'label', 'labelPos', 'routing', 'arrowStart', 'arrowEnd', 'fontSize', 'color', 'textColor', 'mind'],
  pen: [...BOX, 'points', 'stroke', 'strokeWidth', 'opacity'],
  file: [...BOX, 'name', 'mime', 'size', 'alt'], // nur die Kachel: Es gibt hier keinen Weg zur Datei
  chart: [...BOX, 'title', 'chartKind', 'sourceId'],
};
const MASK = '–';
const mail = (v) => typeof v === 'string' && /^\s*mailto:/i.test(v);

function tableOut(el, o) {
  if (!Array.isArray(o.cells)) return;
  o.cells = o.cells.map((r) => (Array.isArray(r) ? [...r] : []));
  // Text in den verdeckten Zellen eines verbundenen Bereichs ist auf dem Board nicht zu sehen
  for (const [r0, c0, r1, c1] of TableOps.merges(el)) for (let r = r0; r <= r1; r++) for (let c = c0; c <= c1; c++) if ((r !== r0 || c !== c0) && o.cells[r]?.[c]) o.cells[r][c] = '';
  if (!Array.isArray(el.colDefs)) return;
  // Personen und die Regeln, die sich auf sie beziehen, bleiben hier. Die Überschrift der Spalte gehört zur Tabelle.
  const person = el.colDefs.map((d) => d?.t === 'person');
  for (let r = el.header === false ? 0 : 1; r < o.cells.length; r++) for (let c = 0; c < person.length; c++) if (person[c] && String(o.cells[r][c] ?? '').trim()) o.cells[r][c] = MASK;
  o.colDefs = el.colDefs.map((d, c) => (person[c] ? null : d));
}

function elementOut(el, layers) {
  const o = { id: el.id, type: el.type };
  for (const k of FIELDS[el.type]) if (el[k] !== undefined && el[k] !== null) o[k] = el[k];
  if (mail(o.link)) delete o.link; // Adressen von Personen
  if (o.runs) o.runs = o.runs.map((r) => (mail(r.l) ? { ...r, l: undefined } : r));
  if (el.layer && layers.has(el.layer)) o.layer = el.layer;
  // Eigene Formenpakete gibt es nur mit Anmeldung: Hier bleibt ein Rahmen mit der Beschriftung
  if (typeof o.shape === 'string' && o.shape.startsWith('cu-')) o.shape = 'rect';
  // Reihenfolge beim Zeichnen, siehe isBackdrop in public/js/render.js
  if (el.backdrop ?? (!!el.locked && el.author === undefined && !el.anon)) o.backdrop = true;
  if (el.type === 'table') tableOut(el, o);
  return o;
}

// Inhalt eingeklappter Mindmap-Äste ist auf dem Board nicht zu sehen (Gegenstück: mindFold in public/js/render.js)
function foldedIds(b) {
  const out = new Set(), kids = new Map();
  if (![...b.elements.values()].some((el) => el.collapsed === true)) return out;
  for (const el of b.elements.values()) {
    if (el.type !== 'connector' || !el.mind || !el.from?.id || !el.to?.id || el.from.id === el.to.id) continue;
    if (!kids.has(el.from.id)) kids.set(el.from.id, []);
    kids.get(el.from.id).push(el.to.id);
  }
  for (const el of b.elements.values()) {
    if (el.collapsed !== true || !kids.has(el.id)) continue;
    const seen = new Set([el.id]), stack = [...kids.get(el.id)];
    while (stack.length) {
      const id = stack.pop();
      if (seen.has(id)) continue;
      seen.add(id);
      out.add(id);
      stack.push(...(kids.get(id) || []));
    }
  }
  return out;
}

const within = (f, x, y) => x >= f.x && x <= f.x + f.w && y >= f.y && y <= f.y + f.h;

/** Inhalt für die Einbettung; null, wenn der Frame fehlt oder nicht (mehr) gezeigt werden darf */
function content(b, frameId) {
  const frame = frameId ? b.elements.get(frameId) : null;
  if (frameId && !frameOk(b, frame)) return null;
  const folded = foldedIds(b);
  if (frame && folded.has(frame.id)) return null;
  const layers = new Map((b.session.layers || []).map((l) => [l.id, l]));
  const shown = new Map(), lines = [];
  for (const el of b.elements.values()) {
    if (!Object.hasOwn(FIELDS, el.type) || folded.has(el.id) || !boards.canSeeElement(b, el, '0', 'viewer') || (el.type === 'frame' && el.concealed)) continue;
    if (el.type === 'connector') lines.push(el);
    else if (!frame || el.id === frame.id || within(frame, (el.x || 0) + (el.w || 0) / 2, (el.y || 0) + (el.h || 0) / 2)) shown.set(el.id, el);
  }
  // Linien nur, wenn beide Enden zu sehen sind: Sonst verrieten sie, dass und wo es noch etwas gibt
  const end = (e) => (e?.id ? shown.has(e.id) : !frame || within(frame, e?.x || 0, e?.y || 0));
  const elements = [...shown.values(), ...lines.filter((el) => end(el.from) && end(el.to))].map((el) => elementOut(el, layers));
  let chars = 0;
  for (const o of elements) if (typeof o.src === 'string' && (chars += o.src.length) > MAX_IMAGE_CHARS) delete o.src;
  return {
    name: String((frame ? frame.title : b.name) || ''), ...(frame ? { frame: { x: frame.x, y: frame.y, w: frame.w, h: frame.h } } : {}),
    // Ebenen nur als Reihenfolge, ihre Namen sind auf dem Board nicht zu sehen
    layers: [...layers.keys()].map((id) => ({ id })), elements,
  };
}

/* ---------------- Abrufen ---------------- */

const cache = new Map(); // Einbettung → { version, at, etag, body, packed }, die zuletzt benutzten am Ende
const building = new Map();

async function build(e) {
  const b = await boards.load(e.board_id);
  if (!b) throw gone();
  const id = String(e.id), version = `${b.epoch}:${b.seq}:${b.name}`, old = cache.get(id);
  if (old && (old.version === version || Date.now() - old.at < FRESH_MS)) {
    cache.delete(id);
    cache.set(id, old);
    return old;
  }
  const data = content(b, e.frame_id);
  if (!data) {
    cache.delete(id);
    throw gone();
  }
  const body = Buffer.from(JSON.stringify(data));
  const entry = { version, at: Date.now(), etag: `"${crypto.createHash('sha256').update(body).digest('base64url').slice(0, 27)}"`, body, packed: await gzip(body, { level: 5 }) };
  cache.delete(id);
  cache.set(id, entry);
  let bytes = 0;
  for (const [k, v] of [...cache].reverse()) if ((bytes += v.body.length + v.packed.length) > MAX_CACHE_BYTES && k !== id) cache.delete(k);
  return entry;
}

/** Stand zu einer Kennung. Gültigkeit und Vorgaben gelten bei jedem Abruf neu, nur der Inhalt darf einige Sekunden alt sein. */
async function read(token) {
  if (typeof token !== 'string' || !/^[\w-]{32}$/.test(token)) throw gone();
  if (blocked((await settings.get()).collab)) throw gone();
  const e = await db.one(
    `SELECT e.id, e.board_id, e.frame_id, e.used_at FROM board_embeds e JOIN boards b ON b.id = e.board_id AND b.deleted_at IS NULL
      WHERE e.token_hash = $1 AND e.revoked_at IS NULL AND (e.expires_at IS NULL OR e.expires_at > now())`, [auth.sha256(token)]);
  if (!e) throw gone();
  if (Date.now() - new Date(e.used_at).getTime() > TOUCH_MS) db.query('UPDATE board_embeds SET used_at = now() WHERE id = $1', [e.id]).catch((err) => log.warn('Nutzung der Einbettung nicht vermerkt', { err }));
  const id = String(e.id);
  if (!building.has(id)) building.set(id, build(e).finally(() => building.delete(id)));
  return { id, ...(await building.get(id)) };
}

module.exports = { ancestors, blocked, list, create, revoke, revokeAll, expireUnused, cleanup, content, read, FIELDS };
