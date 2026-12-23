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
const boardConfig = require('./board-config');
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
const MAX_STATES = 2000; // gemerkte Stände ohne Inhalt, je einige Dutzend Byte
// Ganze Antworten je zehn Minuten. Ein Intranet kommt oft über eine einzige Adresse: Der Aufbau ist für alle derselbe, es zählt also vor
// allem die Datenmenge. Sie ist je Herkunft eigens begrenzt, auf etwa das, was 300 größtmögliche Antworten ausmachen.
const LIMIT_MS = 10 * 60000;
const LIMITS = { ip: 1500, one: 3000, bytes: 8e9 };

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

function frameInfo(b, id) {
  const el = b?.elements.get(id), available = frameOk(b, el);
  return { title: available ? String(el.title || '').slice(0, 200) : '', available };
}

const publicEmbed = (b) => (e) => ({
  id: String(e.id), label: e.label || '', createdAt: new Date(e.created_at).getTime(), createdBy: e.creator || null,
  expiresAt: e.expires_at ? new Date(e.expires_at).getTime() : null, expired: !!e.expires_at && new Date(e.expires_at) <= new Date(),
  frame: e.frame_id ? frameInfo(b, e.frame_id) : null,
});

async function list(boardId) {
  const c = (await settings.get()).collab;
  const b = await boards.load(boardId);
  // Gültige zuerst: Davon gibt es höchstens MAX_ACTIVE, abgelaufene verdrängen sie also nie
  const rows = (await db.query(`SELECT e.*, u.display_name AS creator FROM board_embeds e LEFT JOIN users u ON u.id = e.created_by
    WHERE e.board_id = $1 AND e.revoked_at IS NULL ORDER BY (e.expires_at IS NOT NULL AND e.expires_at <= now()), e.created_at DESC LIMIT 200`, [boardId])).rows;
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
  const { collab } = await settings.get();
  const why = blocked(collab);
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
    // Schaltet die Administration das Einbetten gerade ab, wartet entweder sie auf dieses Anlegen und widerruft es gleich mit, oder die neue
    // Einstellung ist hier schon zu sehen. Darum mit Sperre aus der Datenbank gelesen, nicht aus dem Zwischenspeicher.
    const now = (await c.query(`SELECT value FROM settings WHERE key = 'collab' FOR SHARE`)).rows[0];
    const off = blocked({ ...collab, ...now?.value });
    if (off) throw new HttpError(403, BLOCKED_TEXT[off], 'embed_blocked');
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
  return !!row;
}

// Die Administration schaltet das Einbetten ab: Alte Links leben beim späteren Einschalten nicht wieder auf
async function revokeAll() {
  const n = (await db.query('UPDATE board_embeds SET revoked_at = now() WHERE revoked_at IS NULL')).rowCount;
  states.clear();
  bodies.clear();
  log.info('Einbetten abgeschaltet – alle Einbettungen widerrufen', { count: n });
}

// Dieselbe Frist wie für Link-Freigaben: Was so lange niemand aufruft, endet. Was ruht, kann niemand aufrufen, und zählt darum nicht
// als ungenutzt: wegen der Vorgaben (blocked) oder weil das Board im Papierkorb liegt. Danach beginnt die Frist neu (wake, boards.untrash).
async function expireUnused(days) {
  if (blocked((await settings.get()).collab)) return [];
  return (await db.query(`UPDATE board_embeds e SET revoked_at = now() FROM boards b
    WHERE b.id = e.board_id AND b.deleted_at IS NULL AND e.revoked_at IS NULL AND e.used_at < now() - make_interval(days => $1) RETURNING e.board_id AS id`, [days])).rows;
}

// Vor jeder Änderung der Vorgaben: Ruhen gerade alle, beginnt ihre Frist neu, damit ein stündlicher Lauf sie nicht sofort beendet
async function wake() {
  if (blocked((await settings.get()).collab)) await db.query('UPDATE board_embeds SET used_at = now() WHERE revoked_at IS NULL');
}

const cleanup = () => db.query(`DELETE FROM board_embeds WHERE revoked_at < now() - interval '30 days' OR expires_at < now() - interval '30 days'`);

/* ---------------- Ausliefern: Positivliste ---------------- */

const BOX = ['x', 'y', 'w', 'h', 'z', 'rotation'];
const TEXT = ['text', 'runs', 'font', 'fontSize', 'bold', 'italic', 'underline', 'strike', 'align', 'valign', 'textColor'];
const LINE = ['stroke', 'strokeWidth', 'dash'];
const FIELDS = {
  sticky: [...BOX, ...TEXT, 'link', 'opacity', 'fill', 'tags', 'shape', 'stack'],
  text: [...BOX, ...TEXT, 'link', 'opacity', 'color', 'fill'],
  shape: [...BOX, ...TEXT, ...LINE, 'link', 'opacity', 'shape', 'fill', 'radius', 'tags'],
  frame: [...BOX, 'link', 'title', 'fill', 'stroke', 'lanes', 'kind'],
  card: [...BOX, 'link', 'title', 'description', 'color', 'font', 'status', 'priority', 'key', 'start', 'due', 'points', 'tags'],
  code: [...BOX, 'link', 'text', 'lang', 'theme', 'fontSize', 'title', 'lineNumbers'],
  table: [...BOX, 'rows', 'cols', 'cells', 'styles', 'colDefs', 'colW', 'rowH', 'header', 'headerFill', 'fill', 'stroke', 'textColor', 'fontSize'],
  emoji: [...BOX, 'link', 'opacity', 'char'], // ohne Zustände: Schalten lässt er sich hier nicht
  image: [...BOX, 'link', 'opacity', 'src', 'alt', 'crop', 'borderColor', 'borderWidth', 'borderOpacity', 'radius', 'mask'], // ohne origW: Das braucht nur das Bearbeiten
  link: [...BOX, 'url', 'title', 'description', 'name', 'src'],
  connector: ['z', ...LINE, 'from', 'to', 'waypoints', 'label', 'labelPos', 'routing', 'arrowStart', 'arrowEnd', 'fontSize', 'color', 'textColor', 'mind'],
  pen: [...BOX, 'points', 'stroke', 'strokeWidth', 'opacity'],
  file: [...BOX, 'name', 'mime', 'size', 'alt'], // nur die Kachel: Es gibt hier keinen Weg zur Datei
  chart: [...BOX, 'title', 'chartKind', 'sourceId'],
};
const MASK = '–';
// Adressen und Bilddaten noch einmal prüfen, statt sich auf die Bereinigung beim Speichern zu verlassen. „example.org/x“ gilt wie auf dem Board
// als https. Keine E-Mail-Adressen: Sie gehören Personen.
const webLink = (v) => typeof v === 'string' && /^(https?:\/\/\S|(?!mailto:)[\w.-]+\.[a-z]{2,}(\/|$))/i.test(v.trim());
const IMAGES = { image: /^data:image\/(png|jpe?g|gif|webp|svg\+xml);base64,/i, link: /^data:image\/(png|jpe?g|gif|webp);base64,/i };

function tableOut(el, o) {
  // Nur was die Tabelle auf dem Board zeigt: Darüber hinaus kann noch Inhalt gespeichert sein
  const { rows, cols } = TableOps.size(el);
  Object.assign(o, { rows, cols });
  if (Array.isArray(o.styles)) o.styles = o.styles.slice(0, rows).map((r) => (Array.isArray(r) ? r.slice(0, cols) : []));
  else delete o.styles;
  if (Array.isArray(o.colDefs)) o.colDefs = o.colDefs.slice(0, cols);
  else delete o.colDefs;
  for (const [k, n] of [['colW', cols], ['rowH', rows]]) if (!Array.isArray(o[k]) || o[k].length !== n) delete o[k];
  if (!Array.isArray(o.cells)) return void delete o.cells;
  o.cells = o.cells.slice(0, rows).map((r) => (Array.isArray(r) ? r.slice(0, cols) : []));
  // Text in den verdeckten Zellen eines verbundenen Bereichs ist auf dem Board nicht zu sehen
  for (const [r0, c0, r1, c1] of TableOps.merges(el)) for (let r = r0; r <= r1; r++) for (let c = c0; c <= c1; c++) if ((r !== r0 || c !== c0) && o.cells[r]?.[c]) o.cells[r][c] = '';
  if (!Array.isArray(el.colDefs)) return;
  // Personen und die Regeln, die sich auf sie beziehen, bleiben hier. Die Überschrift der Spalte gehört zur Tabelle.
  const person = o.colDefs.map((d) => d?.t === 'person');
  for (let r = el.header === false ? 0 : 1; r < o.cells.length; r++) for (let c = 0; c < person.length; c++) if (person[c] && String(o.cells[r][c] ?? '').trim()) o.cells[r][c] = MASK;
  o.colDefs = o.colDefs.map((d, c) => (person[c] ? null : d));
}

function elementOut(el, layers) {
  const o = { id: el.id, type: el.type };
  for (const k of FIELDS[el.type]) if (el[k] !== undefined && el[k] !== null) o[k] = el[k];
  for (const k of ['link', 'url']) if (k in o && !webLink(o[k])) delete o[k];
  if ('src' in o && !(typeof o.src === 'string' && IMAGES[el.type]?.test(o.src))) delete o.src;
  if (o.runs) o.runs = Array.isArray(o.runs) ? o.runs.map((r) => (r && r.l !== undefined && !webLink(r.l) ? { ...r, l: undefined } : r)) : undefined;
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
    layers: [...layers.keys()].map((id) => ({ id })), ...(boardConfig.cleanBackground(b.session.background) ? { background: b.session.background } : {}), elements,
  };
}

/* ---------------- Abrufen ---------------- */

// Beides je Board und Frame, nicht je Einbettung: Mehrere Einbettungen desselben Bereichs teilen sich den Inhalt. Ob eine Kennung gilt,
// prüft valid bei jedem Abruf. Der Stand ist winzig und bleibt, auch wenn der Inhalt aus dem Speicher weichen muss.
const states = new Map(); // Schlüssel → { version, at, etag, sizes } oder { version, gone }, zuletzt benutzte am Ende
const bodies = new Map(); // Schlüssel → { etag, body, packed }, ebenso
const building = new Map();

function keep(map, key, value) {
  map.delete(key);
  map.set(key, value);
  return value;
}
const versionOf = (b) => `${b.epoch}:${b.seq}:${b.name}`;

// Bekannter Stand, solange er gilt, sonst null
async function known(e, key) {
  const s = states.get(key);
  if (!s) return null;
  if (s.gone || Date.now() - s.at >= FRESH_MS) {
    const b = await boards.load(e.board_id);
    if (!b) throw gone();
    if (s.version !== versionOf(b)) return null;
  }
  return keep(states, key, s);
}

async function build(e, key) {
  const b = await boards.load(e.board_id);
  if (!b) throw gone();
  const version = versionOf(b), at = Date.now(), data = content(b, e.frame_id);
  if (states.size >= MAX_STATES) states.delete(states.keys().next().value);
  if (!data) {
    bodies.delete(key);
    keep(states, key, { version, gone: true });
    throw gone();
  }
  const body = Buffer.from(JSON.stringify(data)), packed = await gzip(body, { level: 5 });
  const etag = `"${crypto.createHash('sha256').update(body).digest('base64url').slice(0, 27)}"`;
  keep(states, key, { version, at, etag, sizes: { body: body.length, packed: packed.length } });
  const entry = keep(bodies, key, { etag, body, packed });
  let bytes = 0;
  for (const [k, v] of [...bodies].reverse()) if ((bytes += v.body.length + v.packed.length) > MAX_CACHE_BYTES && k !== key) bodies.delete(k);
  return entry;
}

// Gleichzeitige Abrufe desselben Inhalts warten auf einen gemeinsamen Aufbau
function shared(e, key) {
  if (!building.has(key)) building.set(key, build(e, key).finally(() => building.delete(key)));
  return building.get(key);
}

async function valid(token) {
  if (typeof token !== 'string' || !/^[\w-]{32}$/.test(token)) throw gone();
  if (blocked((await settings.get()).collab)) throw gone();
  const e = await db.one(
    `SELECT e.id, e.board_id, e.frame_id, e.used_at FROM board_embeds e JOIN boards b ON b.id = e.board_id AND b.deleted_at IS NULL
      WHERE e.token_hash = $1 AND e.revoked_at IS NULL AND (e.expires_at IS NULL OR e.expires_at > now())`, [auth.sha256(token)]);
  if (!e) throw gone();
  if (Date.now() - new Date(e.used_at).getTime() > TOUCH_MS) db.query('UPDATE board_embeds SET used_at = now() WHERE id = $1', [e.id]).catch((err) => log.warn('Nutzung der Einbettung nicht vermerkt', { err }));
  return e;
}

/**
 * Antwort zu einer Kennung: { etag, body }, ohne body, wenn der Browser diesen Stand schon hat (known: sein ETag).
 * Gültigkeit und Vorgaben gelten bei jedem Abruf neu, nur der Inhalt darf einige Sekunden alt sein.
 */
async function answer(token, { known: has, packed = false, ip }) {
  const e = await valid(token), key = `${e.board_id}|${e.frame_id || ''}`, form = packed ? 'packed' : 'body';
  const s = await known(e, key);
  if (s?.gone) throw gone();
  if (s && s.etag === has) return { etag: s.etag };
  // Erst zählen, dann aufbauen
  const counters = ['embed-full:' + ip, 'embed-one:' + e.id];
  auth.rateLimit(counters[0], LIMITS.ip, LIMIT_MS);
  auth.rateLimit(counters[1], LIMITS.one, LIMIT_MS);
  const volume = (bytes) => auth.rateLimit('embed-bytes:' + ip, LIMITS.bytes, LIMIT_MS, bytes);
  if (s) volume(s.sizes[form]);
  const hit = s && bodies.get(key);
  const entry = hit && hit.etag === s.etag ? keep(bodies, key, hit) : await shared(e, key);
  // Das Board hat sich geändert, der gezeigte Bereich nicht: keine ganze Antwort
  if (entry.etag === has) {
    counters.forEach(auth.rateRefund);
    return { etag: entry.etag };
  }
  if (!s) volume(entry[form].length);
  return { etag: entry.etag, body: entry[form] };
}

module.exports = { ancestors, blocked, list, create, revoke, revokeAll, expireUnused, wake, cleanup, content, answer, FIELDS, LIMITS, LIMIT_MS };
