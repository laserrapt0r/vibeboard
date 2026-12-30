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
const auth = require('./auth');
const embeds = require('./embeds');
const boardConfig = require('./board-config');
const publicContent = require('./public-content');
const watch = require('./synced-watch');
const { CARD_VALUE_RE, CARD_FILE_RE } = require('./sanitize');
const { HttpError } = require('./http');

const REF_RE = /^[\w-]{24}$/;
const MAX_IDS = 200; // Elemente einer Auswahl
const MAX_AREAS = 300; // je Person und Board
const MAX_REFS = 100; // je Abruf, so viele Kopien passen auf ein Board
const MAX_ELEMENTS = 1000; // je Kopie
const MAX_CHARS = 5 * 1024 * 1024; // je Kopie, siehe weigh
const MAX_ANSWER = 10 * 1024 * 1024; // je Abruf, der Rest folgt mit dem nächsten
const MAX_FRESH = 20 * 1024 * 1024; // so viel noch Ungelesenes rechnet ein Abruf
const MAX_DETACH = 20 * 1024 * 1024;
const SLICE_MS = 20; // dann kommen andere an die Reihe
// Aufwand je Person: Zeichen, die gerechnet oder ausgeliefert wurden, und je durchgesehenem Element eines
const WORK_MS = 10 * 60000;
const MAX_WORK = 1e9;
const MAX_LOADS = 20; // Boards, die ein Abruf neu laden darf
const MAX_STATES = 5000;
const MAX_CACHE = 48 * 1024 * 1024;

const NOT_THIS = () => new HttpError(400, 'Davon lässt sich keine synchronisierte Kopie anlegen. Private und verborgene Inhalte und Kommentare gehen nicht.', 'synced_unusable');
const TOO_BIG = 'Dieser Ausschnitt ist zu groß für eine synchronisierte Kopie. Möglich sind 1.000 Elemente und 5 MB.';
const GONE = () => new HttpError(404, 'Das Original ist hier nicht verfügbar.', 'synced_gone');

/* ---------------- Inhalt ---------------- */

const middle = (el) => [(el.x || 0) + (el.w || 0) / 2, (el.y || 0) + (el.h || 0) / 2];

// Größe eines Werts in Zeichen, geschätzt ohne ihn zu serialisieren: Texte zählen mit ihrer Länge, auch ein Bild von 5 MB kostet damit nichts
function weigh(v) {
  if (typeof v === 'string') return v.length + 2;
  if (typeof v !== 'object' || v === null) return 6;
  let n = 2;
  if (Array.isArray(v)) for (const x of v) n += weigh(x) + 1;
  else for (const k in v) n += k.length + 4 + weigh(v[k]);
  return n;
}

// Was alle mit Zugriff auf das Board sehen: einmal je Fassung des Boards, nicht je Ausschnitt
const views = new WeakMap(); // Board → { version, open, lines }
function viewOf(b) {
  const version = versionOf(b), old = views.get(b);
  if (old?.version === version && old.size === b.elements.size) return old;
  const folded = embeds.foldedIds(b), open = new Map(), lines = new Map();
  for (const el of b.elements.values()) {
    if (Object.hasOwn(publicContent.SHOWN, el.type) && !folded.has(el.id) && boards.isPublic(b, el)) (el.type === 'connector' ? lines : open).set(el.id, el);
  }
  const v = { version, size: b.elements.size, open, lines };
  views.set(b, v);
  return v;
}

/** Elemente des Ausschnitts, die alle mit Zugriff auf das Board sehen, in der Reihenfolge des Zeichnens. big: zu viele, dann nur das erste */
function pickElements(b, ids) {
  const { open, lines } = viewOf(b);
  const chosen = ids.map((id) => open.get(id) || lines.get(id)).filter(Boolean), wanted = new Set(chosen.map((el) => el.id));
  const frames = chosen.filter((el) => el.type === 'frame'), frame = chosen.length === 1 ? frames[0] : null;
  const inFrame = (x, y) => frames.some((f) => embeds.within(f, x, y));
  const shown = new Map(), list = [];
  for (const el of frames.length ? open.values() : chosen) {
    if (el.type === 'connector' || !(wanted.has(el.id) || inFrame(...middle(el)))) continue;
    shown.set(el.id, el);
    if (list.push(el) > MAX_ELEMENTS) return { list: [shown.get(ids[0]) || list[0]], frame, big: true };
  }
  // Klebepunkte gehören zu dem, woran sie haften
  if (!frames.length) for (const el of open.values()) {
    if (!el.glue || !el.anchor || !shown.has(el.anchor.id) || shown.has(el.id)) continue;
    shown.set(el.id, el);
    if (list.push(el) > MAX_ELEMENTS) return { list: [shown.get(ids[0]) || list[0]], frame, big: true };
  }
  // Linien nur mit beiden Enden: Sonst verrieten sie, dass und wo es noch etwas gibt
  const end = (line, e) => (e?.id ? shown.has(e.id) : wanted.has(line.id) || inFrame(e?.x || 0, e?.y || 0));
  for (const el of frames.length ? lines.values() : chosen) {
    if (el.type === 'connector' && end(el, el.from) && end(el, el.to) && list.push(el) > MAX_ELEMENTS) return { list: [shown.get(ids[0]) || list[0]], frame, big: true };
  }
  // Ebenen gibt es auf dem Zielboard nicht: Ihre Reihenfolge geht in z auf
  const place = new Map((b.session.layers || []).map((l, i) => [l.id, i + 1]));
  const at = (el) => place.get(el.layer) || 0;
  list.sort((x, y) => at(x) - at(y) || (x.z || 0) - (y.z || 0) || (x.id < y.id ? -1 : 1));
  return { list, frame };
}

// Je Element einmal, was davon hinausgeht, mit Größe und Prüfsumme. Geänderte Elemente sind in lib/boards.js neue Objekte; verglichen werden trotzdem
// alle Werte, von denen die Ausgabe abhängt. Der Rest eines Boards kostet nach einer Änderung also nur den Vergleich.
const pieces = new WeakMap(); // Element → { basis, out, chars, sum }
function pieceOf(el) {
  const fields = publicContent.SHOWN[el.type], drop = publicContent.isBackdrop(el), old = pieces.get(el);
  if (old && old.type === el.type && old.id === el.id && old.drop === drop && fields.every((k, i) => old.basis[i] === el[k])) return old;
  const out = embeds.elementOut(el, new Map(), true);
  delete out.z; // Reihenfolge im Ausschnitt, siehe content
  const p = { type: el.type, id: el.id, drop, basis: fields.map((k) => el[k]), out, chars: weigh(out), sum: null };
  pieces.set(el, p);
  return p;
}

const boxOf = (f) => ({ x: f.x || 0, y: f.y || 0, w: f.w || 0, h: f.h || 0 });

/**
 * Inhalt zum Ansehen; null, wenn nichts (mehr) zu sehen ist, { big } statt etwas Gekürztem. Erst messen, dann rechnen: Was zu groß ist, wird nie
 * serialisiert. room: so viel darf neu gerechnet werden, sonst kommt { wait }. stand ist die Prüfsumme, fresh das neu Gerechnete.
 */
function content(b, ids, room = Infinity) {
  const { list, frame, big } = pickElements(b, ids);
  if (!list.length) return null;
  const background = boardConfig.cleanBackground(b.session.background);
  const about = { ...(frame ? { box: boxOf(frame) } : {}), ...(background ? { background } : {}), eid: list.some((el) => el.id === ids[0]) ? ids[0] : list[0].id };
  const own = weigh(about), stand = (text) => crypto.createHash('sha256').update(text).digest('base64url').slice(0, 22);
  const tooBig = () => ({ data: { ...about, big: true }, stand: stand(JSON.stringify(about) + 'big'), chars: own, fresh: 0 });
  if (big) return tooBig();
  const parts = [];
  let chars = own, fresh = 0;
  for (const el of list) {
    const p = pieceOf(el);
    if ((chars += p.chars) > MAX_CHARS) return tooBig();
    if (!p.sum) fresh += p.chars;
    parts.push(p);
  }
  if (fresh > room) return { wait: true };
  for (const p of parts) p.sum ??= crypto.createHash('sha256').update(JSON.stringify(p.out)).digest('base64url');
  return { data: { ...about, elements: parts.map((p, i) => ({ ...p.out, z: i + 1 })) }, stand: stand(JSON.stringify(about) + parts.map((p) => p.sum).join()), chars, fresh };
}

// Ein Konto soll den Server nicht dauerhaft beschäftigen, auch nicht mit lauter erlaubten Abrufen. n = 0 fragt nur, ob noch etwas frei ist.
function spend(user, n) {
  if (n) auth.addToLimit('synced-work:' + user.id, WORK_MS, n);
  else auth.rateLimit('synced-work:' + user.id, MAX_WORK, WORK_MS, 0);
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
  spend(user, 0);
  const got = content(b, list);
  if (!got) throw NOT_THIS();
  spend(user, got.fresh + b.elements.size);
  if (got.data.big) throw new HttpError(413, TOO_BIG, 'synced_big');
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
let held = 0; // Zeichen in bodies

const versionOf = (b) => `${b.epoch}:${b.seq}`;
function keep(map, key, value) {
  map.delete(key);
  map.set(key, value);
  return value;
}
function dropBody(id) {
  held -= bodies.get(id)?.chars || 0;
  bodies.delete(id);
}

function known(area) {
  const s = states.get(area.id), b = boards.cache.get(area.board_id);
  if (!s || (b ? s.live !== versionOf(b) : s.stored !== area.updated_at)) return null;
  return keep(states, area.id, s);
}

// Ohne await: Gleichzeitige Abrufe finden danach den fertigen Stand. null: Dafür reicht room nicht.
function build(b, area, room) {
  const got = content(b, area.element_ids, room);
  if (got?.wait) return null;
  if (states.size >= MAX_STATES) states.delete(states.keys().next().value);
  dropBody(area.id);
  if (got) {
    bodies.set(area.id, { stand: got.stand, data: got.data, chars: got.chars });
    held += got.chars;
    for (const id of bodies.keys()) {
      if (held <= MAX_CACHE || id === area.id) break;
      dropBody(id);
    }
  }
  return Object.assign(keep(states, area.id, { live: versionOf(b), stored: area.updated_at, stand: got?.stand, gone: !got }), { fresh: got?.fresh || 0 });
}

/**
 * Welche dieser Boards darf die Person jetzt öffnen und kennt sie schon? Eine offene Link-Freigabe allein genügt nicht, auch nicht das Recht der
 * Administration, jedes Board zu öffnen: Sonst erführe jemand durch die Kopie von einem Board, von dem er nichts weiß. targetId: Dort ist die Person gerade.
 * Beide Abfragen laufen immer, auch ohne Treffer: Die Dauer soll nicht zeigen, ob es ein Original gibt.
 */
async function reachable(ids, user, targetId) {
  const found = await boards.accessMany(ids.length ? ids : [''], user), out = new Map(), unsure = [];
  for (const { board, role } of found) {
    if (!role) continue;
    if (board.id === targetId || String(board.owner_id) === String(user.id) || boards.ownRole(board)) out.set(board.id, { board, role });
    else if (user.role !== 'guest') unsure.push({ board, role });
  }
  const seen = new Set((await db.query('SELECT board_id FROM board_visits WHERE user_id = $1 AND board_id = ANY($2::text[])', [user.id, unsure.length ? unsure.map((x) => x.board.id) : ['']])).rows.map((r) => r.board_id));
  for (const x of unsure) if (seen.has(x.board.id)) out.set(x.board.id, x);
  return out;
}

// Nur Kennungen an Elementen, die diese Person auf dem Zielboard sieht: Sonst ließe sich hier jede irgendwo aufgeschnappte Kennung einlösen
function refsOn(b, user, role) {
  const refs = new Set();
  for (const el of b.elements.values()) if (el.type === 'synced' && el.syncRef && boards.canSeeElement(b, el, String(user.id), role)) refs.add(el.syncRef);
  return refs;
}

const areasOf = async (refs) => (await db.query(`SELECT a.id, a.board_id, a.element_ids, b.updated_at::text AS updated_at FROM synced_areas a JOIN boards b ON b.id = a.board_id AND b.deleted_at IS NULL WHERE a.id = ANY($1::text[])`, [refs])).rows;

/**
 * asked: „Kennung:Stand“, mit Komma getrennt; der Stand ist der, den der Browser schon hat. fresh: liest die Person neu (null: abgemeldet, gesperrt).
 * Antwort: areas mit dem Inhalt, later mit dem, was diese Person sehen darf, aber noch nicht dabei ist. Was sie nicht sehen darf oder was es nicht
 * gibt, fehlt in beidem.
 */
async function read(targetId, user, role, asked, fresh = async () => user) {
  const wish = new Map(String(asked || '').split(',', MAX_REFS + 1).map((x) => x.split(':')).filter(([ref]) => REF_RE.test(ref)).map(([ref, stand]) => [ref, stand || '']));
  if (wish.size > MAX_REFS) throw new HttpError(400, 'Zu viele Kennungen.');
  spend(user, 0);
  let turn = Date.now(), work = 0, room = MAX_FRESH, loads = 0;
  const breathe = async () => {
    if (Date.now() - turn < SLICE_MS) return;
    await new Promise((r) => setImmediate(r));
    turn = Date.now();
  };
  // Wer darf was sehen? Kam während des Rechnens ein Entzug dazwischen, wird alles neu gefragt.
  let since, list, may;
  const check = async (again) => {
    since = watch.mark();
    if (again) {
      user = await fresh();
      role = user && (await boards.access(targetId, user)).role;
      if (!role) return false;
    }
    const target = await boards.load(targetId);
    if (!target || target.removed) throw new HttpError(404, 'Board nicht gefunden.');
    const here = refsOn(target, user, role);
    const all = await areasOf([...wish.keys()].filter((ref) => here.has(ref)));
    may = await reachable([...new Set(all.map((a) => a.board_id))], user, targetId);
    list = all.filter((a) => may.has(a.board_id));
    return true;
  };
  const cut = () => watch.cutSince(targetId, since) || list.some((a) => watch.cutSince(a.board_id, since));
  // Ein Stand, der jetzt gilt; null, wenn das in diesem Abruf zu viel wird
  const current = (area) => {
    const s = known(area), b = boards.cache.get(area.board_id);
    if (s && (s.gone || s.stand === wish.get(area.id) || bodies.has(area.id))) return s;
    if (!b) return null;
    work += b.elements.size;
    const made = build(b, area, room);
    room -= made?.fresh || 0;
    work += made?.fresh || 0;
    return made;
  };
  await check(false);
  try {
    // Vorbereiten, mit Pausen für andere. Was in dieser Antwort keinen Platz mehr hat, wird nicht erst gerechnet.
    let chars = 0;
    const ready = new Set();
    for (const area of list) {
      await breathe();
      const have = wish.get(area.id);
      if (chars >= MAX_ANSWER && !have) continue;
      const old = known(area);
      if (!old || !(old.gone || old.stand === have || bodies.has(area.id))) {
        if (!boards.cache.has(area.board_id) && ++loads > MAX_LOADS) continue;
        const b = await boards.load(area.board_id);
        if (!b || b.removed) continue;
      }
      ready.add(area.id);
      const s = current(area);
      if (s && !s.gone && s.stand !== have) chars += bodies.get(area.id)?.chars || 0;
    }
    await breathe();
    for (let round = 0; cut(); round++) {
      if (round === 3 || !(await check(true))) return { areas: {}, ...(round === 3 ? { again: true } : {}) };
    }
    // Ab hier kein await: Was hinausgeht, gilt in diesem Augenblick, die Rechte wie der Inhalt
    const areas = {}, later = [], until = Date.now() + SLICE_MS * 2;
    chars = 0;
    for (const area of list) {
      const { board, role: there } = may.get(area.board_id), have = wish.get(area.id);
      const s = ready.has(area.id) && Date.now() < until ? current(area) : known(area);
      if (s?.gone) continue;
      const same = !!s && s.stand === have, entry = same || !s ? null : bodies.get(area.id);
      if (!same && (!entry || (chars && chars + entry.chars > MAX_ANSWER))) {
        later.push(area.id);
        continue;
      }
      if (!same) chars += entry.chars;
      areas[area.id] = { stand: s.stand, ...(same ? { same: true } : entry.data), board: { id: board.id, name: boards.cache.get(board.id)?.name ?? board.name }, copy: boards.mayCopy(board, there) };
      watch.add(area.board_id, targetId, String(user.id));
    }
    work += chars;
    return { areas, ...(later.length ? { later } : {}) };
  } finally {
    if (work && user) spend(user, work);
  }
}

/* ---------------- Verbindung lösen ---------------- */

/** Elemente zum Einfügen anstelle der Kopie: derselbe Umfang, den die Kopie zeigt, in der Form einer Board-Kopie (public-content.js) */
async function detach(targetId, user, role, ref) {
  spend(user, 0);
  const target = await boards.load(targetId);
  if (!target || target.removed || !REF_RE.test(ref) || !refsOn(target, user, role).has(ref)) throw GONE();
  const since = watch.mark();
  const [area] = await areasOf([ref]);
  const got = (await reachable(area ? [area.board_id] : [], user, targetId)).get(area?.board_id);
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
  if (!b || b.removed || watch.cutSince(area.board_id, since) || watch.cutSince(targetId, since)) throw GONE();
  const { list, frame, big } = pickElements(b, area.element_ids);
  if (!list.length) throw GONE();
  if (big) throw new HttpError(413, TOO_BIG, 'synced_big');
  const ids = new Set(list.map((el) => el.id));
  let chars = 0;
  const elements = list.filter((el) => el.type !== 'synced').map((el, i) => {
    const o = { ...publicContent.copied(el), z: i + 1 };
    delete o.layer;
    if (o.linkTo && !ids.has(o.linkTo)) delete o.linkTo;
    if (o.anchor && !ids.has(o.anchor.id)) delete o.anchor;
    if (o.blockedBy) o.blockedBy = o.blockedBy.filter((id) => ids.has(id));
    // Dateien und Kartenfelder gehören zu ihrem Board
    if (!same) for (const k of Object.keys(o)) if (['fileId', 'preview', 'pages'].includes(k) || CARD_VALUE_RE.test(k) || CARD_FILE_RE.test(k)) delete o[k];
    if ((chars += weigh(o)) > MAX_DETACH) throw new HttpError(413, TOO_BIG, 'synced_big');
    return o;
  });
  spend(user, chars + b.elements.size);
  return { elements, ...(frame ? { box: boxOf(frame) } : {}) };
}

module.exports = { REF_RE, MAX_REFS, create, read, detach, content };
