'use strict';
// Synchronisierte Kopien: ein Ausschnitt eines Boards, der auf demselben oder einem anderen Board erscheint und dem Original folgt.
// Am Element (Art „synced“) steht nur eine zufällige Kennung (syncRef). Wohin sie führt, weiß nur die Tabelle synced_areas: Die Kennung des
// Quellboards wäre bei offenen Link-Freigaben schon der Link selbst. Den Inhalt liefert der Server je Person und nur, wenn sie das
// Quellboard in diesem Augenblick öffnen darf und schon kennt. In jedem anderen Fall fehlt die Kennung einfach in der Antwort: kein Recht, gelöscht,
// Papierkorb oder verborgen sind nicht zu unterscheiden. Hinaus geht nur, was auch eine Einbettung zeigte (boards.isPublic, public-content.js),
// also nichts Privates, nichts Verborgenes und niemand mit Namen. Kopien in Kopien bleiben Platzhalter, Kreise kann es darum nicht geben.
const crypto = require('crypto');
const db = require('./db');
const boards = require('./boards');
const embeds = require('./embeds');
const boardConfig = require('./board-config');
const publicContent = require('./public-content');
const watch = require('./synced-watch');
const { CARD_VALUE_RE } = require('./sanitize');
const { HttpError } = require('./http');

const REF_RE = /^[\w-]{24}$/;
const MAX_IDS = 200; // Elemente einer Auswahl
const MAX_AREAS = 300; // je Person und Board
const MAX_REFS = 100; // je Abruf, so viele Kopien passen auf ein Board
const MAX_ELEMENTS = 1000; // je Kopie
const MAX_CHARS = 5 * 1024 * 1024; // je Kopie
const MAX_ANSWER = 20 * 1024 * 1024;
const MAX_LOADS = 20; // Boards, die ein Abruf neu laden darf
const MAX_STATES = 5000;
const MAX_CACHE = 48 * 1024 * 1024;

const NOT_THIS = () => new HttpError(400, 'Davon lässt sich keine synchronisierte Kopie anlegen. Private und verborgene Inhalte und Kommentare gehen nicht.', 'synced_unusable');
const TOO_BIG = 'Dieser Ausschnitt ist zu groß für eine synchronisierte Kopie. Möglich sind 1.000 Elemente und 5 MB.';
const GONE = () => new HttpError(404, 'Das Original ist hier nicht verfügbar.', 'synced_gone');

/* ---------------- Inhalt ---------------- */

const middle = (el) => [(el.x || 0) + (el.w || 0) / 2, (el.y || 0) + (el.h || 0) / 2];

/** Elemente des Ausschnitts, die alle mit Zugriff auf das Board sehen, in der Reihenfolge des Zeichnens */
function pickElements(b, ids) {
  const folded = embeds.foldedIds(b);
  const open = (el) => !!el && Object.hasOwn(publicContent.SHOWN, el.type) && !folded.has(el.id) && boards.isPublic(b, el);
  const chosen = ids.map((id) => b.elements.get(id)).filter(open), wanted = new Set(chosen.map((el) => el.id));
  const frames = chosen.filter((el) => el.type === 'frame');
  const inFrame = (x, y) => frames.some((f) => embeds.within(f, x, y));
  const shown = new Map(), lines = [];
  for (const el of frames.length ? b.elements.values() : chosen) {
    if (!open(el)) continue;
    if (el.type === 'connector') lines.push(el);
    else if (wanted.has(el.id) || inFrame(...middle(el))) shown.set(el.id, el);
  }
  // Linien nur mit beiden Enden: Sonst verrieten sie, dass und wo es noch etwas gibt
  const end = (line, e) => (e?.id ? shown.has(e.id) : wanted.has(line.id) || inFrame(e?.x || 0, e?.y || 0));
  const list = [...shown.values(), ...lines.filter((el) => end(el, el.from) && end(el, el.to))];
  // Ebenen gibt es auf dem Zielboard nicht: Ihre Reihenfolge geht in z auf
  const place = new Map((b.session.layers || []).map((l, i) => [l.id, i + 1]));
  const at = (el) => place.get(el.layer) || 0;
  list.sort((x, y) => at(x) - at(y) || (x.z || 0) - (y.z || 0) || (x.id < y.id ? -1 : 1));
  return { list, frame: chosen.length === 1 ? frames[0] : null };
}

const boxOf = (f) => ({ x: f.x || 0, y: f.y || 0, w: f.w || 0, h: f.h || 0 });

/** Inhalt zum Ansehen; null, wenn nichts (mehr) zu sehen ist, { big } statt etwas Gekürztem */
function content(b, ids) {
  const { list, frame } = pickElements(b, ids);
  if (!list.length) return null;
  const background = boardConfig.cleanBackground(b.session.background);
  const about = { ...(frame ? { box: boxOf(frame) } : {}), ...(background ? { background } : {}), eid: list.some((el) => el.id === ids[0]) ? ids[0] : list[0].id };
  if (list.length > MAX_ELEMENTS) return { ...about, big: true };
  const elements = list.map((el, i) => ({ ...embeds.elementOut(el, new Map(), true), z: i + 1 }));
  return JSON.stringify(elements).length > MAX_CHARS ? { ...about, big: true } : { ...about, elements };
}

/* ---------------- Anlegen ---------------- */

/** Liefert die Kennung für das Element. Dieselbe Auswahl ergibt dieselbe Kennung. */
async function create(boardId, user, role, ids) {
  if (!Array.isArray(ids) || !ids.length || ids.length > MAX_IDS || !ids.every(boards.validId)) throw new HttpError(400, 'Ungültige Auswahl.');
  const list = [...new Set(ids)], b = await boards.load(boardId);
  if (!b || b.removed) throw new HttpError(404, 'Board nicht gefunden.');
  const els = list.map((id) => b.elements.get(id));
  // Eine Antwort für alles: Sonst ließe sich erfragen, ob es ein privates oder verborgenes Element mit dieser Kennung gibt
  if (!els.every((el) => el && Object.hasOwn(publicContent.SHOWN, el.type) && boards.canSeeElement(b, el, String(user.id), role) && boards.isPublic(b, el))) throw NOT_THIS();
  if (els.every((el) => el.type === 'synced')) throw NOT_THIS();
  const data = content(b, list);
  if (!data) throw NOT_THIS();
  if (data.big) throw new HttpError(413, TOO_BIG, 'synced_big');
  const print = crypto.createHash('sha256').update([...list].sort().join()).digest('base64url');
  const find = () => db.one('SELECT id FROM synced_areas WHERE board_id = $1 AND fingerprint = $2', [boardId, print]);
  const old = await find();
  if (old) return { ref: old.id };
  const made = await db.one(
    `INSERT INTO synced_areas (id, board_id, element_ids, fingerprint, created_by)
     SELECT $1, $2, $3::text[], $4, $5 WHERE (SELECT count(*) FROM synced_areas WHERE board_id = $2 AND created_by = $5) < $6
     ON CONFLICT (board_id, fingerprint) DO NOTHING RETURNING id`, [crypto.randomBytes(18).toString('base64url'), boardId, list, print, user.id, MAX_AREAS]);
  const row = made || (await find());
  if (!row) throw new HttpError(409, 'Von einem Board kannst du höchstens 300 verschiedene Ausschnitte synchronisiert kopieren.', 'synced_limit');
  return { ref: row.id };
}

/* ---------------- Abrufen ---------------- */

// Je Ausschnitt der letzte Stand: an welcher Fassung des Boards er gilt (im Speicher und in der Datenbank) und seine Prüfsumme. So muss ein Board, an dem
// niemand arbeitet, für eine Nachfrage nicht geladen werden. Zuletzt benutzte stehen am Ende.
const states = new Map(); // Kennung → { live, stored, stand } oder mit gone
const bodies = new Map(); // Kennung → { stand, data, chars }

const versionOf = (b) => `${b.epoch}:${b.seq}`;
function keep(map, key, value) {
  map.delete(key);
  map.set(key, value);
  return value;
}

function known(area) {
  const s = states.get(area.id), b = boards.cache.get(area.board_id);
  if (!s || (b ? s.live !== versionOf(b) : s.stored !== area.updated_at)) return null;
  return keep(states, area.id, s);
}

async function build(area) {
  const b = await boards.load(area.board_id);
  if (!b || b.removed) return null;
  const data = content(b, area.element_ids);
  const text = data && JSON.stringify(data), stand = data && crypto.createHash('sha256').update(text).digest('base64url').slice(0, 22);
  if (states.size >= MAX_STATES) states.delete(states.keys().next().value);
  const s = keep(states, area.id, { live: versionOf(b), stored: area.updated_at, stand, gone: !data });
  bodies.delete(area.id);
  if (data) {
    bodies.set(area.id, { stand, data, chars: text.length });
    let chars = 0;
    for (const [k, v] of [...bodies].reverse()) if ((chars += v.chars) > MAX_CACHE && k !== area.id) bodies.delete(k);
  }
  return s;
}

/**
 * Welche dieser Boards darf die Person jetzt öffnen und kennt sie schon? Eine offene Link-Freigabe allein genügt nicht, auch nicht das Recht der
 * Administration, jedes Board zu öffnen: Sonst erführe jemand durch die Kopie von einem Board, von dem er nichts weiß. targetId: Dort ist die Person gerade.
 */
async function reachable(ids, user, targetId) {
  const found = await boards.accessMany(ids, user), out = new Map(), unsure = [];
  for (const { board, role } of found) {
    if (!role) continue;
    if (board.id === targetId || String(board.owner_id) === String(user.id) || boards.ownRole(board)) out.set(board.id, { board, role });
    else if (user.role !== 'guest') unsure.push({ board, role });
  }
  if (unsure.length) {
    const seen = new Set((await db.query('SELECT board_id FROM board_visits WHERE user_id = $1 AND board_id = ANY($2::text[])', [user.id, unsure.map((x) => x.board.id)])).rows.map((r) => r.board_id));
    for (const x of unsure) if (seen.has(x.board.id)) out.set(x.board.id, x);
  }
  return out;
}

// Nur Kennungen an Elementen, die diese Person auf dem Zielboard sieht: Sonst ließe sich hier jede irgendwo aufgeschnappte Kennung einlösen
function refsOn(b, user, role) {
  const refs = new Set();
  for (const el of b.elements.values()) if (el.type === 'synced' && el.syncRef && boards.canSeeElement(b, el, String(user.id), role)) refs.add(el.syncRef);
  return refs;
}

const areasOf = async (refs) => (refs.length
  ? (await db.query(`SELECT a.id, a.board_id, a.element_ids, b.updated_at::text AS updated_at FROM synced_areas a JOIN boards b ON b.id = a.board_id AND b.deleted_at IS NULL WHERE a.id = ANY($1::text[])`, [refs])).rows
  : []);

/** asked: „Kennung:Stand“, mit Komma getrennt; der Stand ist der, den der Browser schon hat */
async function read(targetId, user, role, asked) {
  const wish = new Map(String(asked || '').split(',', MAX_REFS + 1).map((x) => x.split(':')).filter(([ref]) => REF_RE.test(ref)).map(([ref, stand]) => [ref, stand || '']));
  if (wish.size > MAX_REFS) throw new HttpError(400, 'Zu viele Kennungen.');
  const target = await boards.load(targetId);
  if (!target || target.removed) throw new HttpError(404, 'Board nicht gefunden.');
  const here = refsOn(target, user, role), since = watch.mark();
  const list = await areasOf([...wish.keys()].filter((ref) => here.has(ref)));
  const may = await reachable([...new Set(list.map((a) => a.board_id))], user, targetId);
  const ready = [], later = [];
  let loads = 0;
  for (const area of list) {
    if (!may.has(area.board_id)) continue;
    let s = known(area);
    if (!s || (!s.gone && s.stand !== wish.get(area.id) && !bodies.has(area.id))) {
      if (!boards.cache.has(area.board_id) && ++loads > MAX_LOADS) {
        later.push(area.id);
        continue;
      }
      s = await build(area);
    }
    if (s && !s.gone) ready.push({ area, stand: s.stand, entry: s.stand === wish.get(area.id) ? null : bodies.get(area.id) });
  }
  // Ab hier kein await: Was zwischen der Prüfung und jetzt entzogen wurde, geht nicht mehr hinaus. Der Browser fragt dafür gleich noch einmal.
  const areas = {};
  let chars = 0;
  for (const { area, stand, entry } of ready) {
    const { board, role: there } = may.get(area.board_id);
    const have = stand === wish.get(area.id);
    if (watch.cutSince(area.board_id, since) || (!have && (entry?.stand !== stand || (chars && chars + entry.chars > MAX_ANSWER)))) {
      later.push(area.id);
      continue;
    }
    if (!have) chars += entry.chars;
    areas[area.id] = { stand, ...(have ? { same: true } : entry.data), board: { id: board.id, name: boards.cache.get(board.id)?.name ?? board.name }, copy: boards.mayCopy(board, there) };
    watch.add(area.board_id, targetId, String(user.id));
    // Während andere Ausschnitte noch gerechnet wurden, ging es am Original weiter: gleich noch einmal melden
    if (!known(area)) watch.touched(area.board_id);
  }
  return { areas, ...(later.length ? { later } : {}) };
}

/* ---------------- Verbindung lösen ---------------- */

/** Elemente zum Einfügen anstelle der Kopie: derselbe Umfang, den die Kopie zeigt, in der Form einer Board-Kopie (public-content.js) */
async function detach(targetId, user, role, ref) {
  const target = await boards.load(targetId);
  if (!target || target.removed || !REF_RE.test(ref) || !refsOn(target, user, role).has(ref)) throw GONE();
  const since = watch.mark();
  const [area] = await areasOf([ref]);
  const got = area && (await reachable([area.board_id], user, targetId)).get(area.board_id);
  if (!got) throw GONE();
  boards.assertCopy(got.board, got.role);
  const same = area.board_id === targetId;
  if (!same) {
    // Was einer höheren Stufe unterliegt, soll nicht als freier Inhalt auf einem Board niedrigerer Stufe landen
    const rows = (await db.query('SELECT b.id, COALESCE(k.position, -1) AS level FROM boards b LEFT JOIN board_classes k ON k.id = b.class_id WHERE b.id = ANY($1::text[])', [[area.board_id, targetId]])).rows;
    const level = (id) => rows.find((r) => r.id === id)?.level ?? -1;
    if (level(area.board_id) > level(targetId)) throw new HttpError(403, 'Das Original hat eine höhere Vertraulichkeitsstufe als dieses Board. Die Verbindung lässt sich hier nicht lösen.', 'synced_class');
  }
  const b = await boards.load(area.board_id);
  if (!b || b.removed || watch.cutSince(area.board_id, since)) throw GONE();
  const { list, frame } = pickElements(b, area.element_ids);
  if (!list.length) throw GONE();
  if (list.length > MAX_ELEMENTS) throw new HttpError(413, TOO_BIG, 'synced_big');
  const ids = new Set(list.map((el) => el.id));
  const elements = list.filter((el) => el.type !== 'synced').map((el, i) => {
    const o = { ...publicContent.copied(el), z: i + 1 };
    delete o.layer;
    if (o.linkTo && !ids.has(o.linkTo)) delete o.linkTo;
    if (o.blockedBy) o.blockedBy = o.blockedBy.filter((id) => ids.has(id));
    // Dateien und Kartenfelder gehören zu ihrem Board
    if (!same) for (const k of Object.keys(o)) if (['fileId', 'preview', 'pages'].includes(k) || CARD_VALUE_RE.test(k)) delete o[k];
    return o;
  });
  if (JSON.stringify(elements).length > MAX_ANSWER) throw new HttpError(413, TOO_BIG, 'synced_big');
  return { elements, ...(frame ? { box: boxOf(frame) } : {}) };
}

module.exports = { REF_RE, MAX_REFS, create, read, detach, content };
