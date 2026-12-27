'use strict';
const log = require('./log').child('reviews');
// Prüfungen: Frames und Dateien werden Prüfenden vorgelegt. Eine Prüfung gilt nur für den Stand, der geprüft wurde.
const db = require('./db');
const { byName } = require('./collate');
const boards = require('./boards');
const notify = require('./notify');
const audit = require('./audit');
const settings = require('./settings');

const MAX_PEOPLE = 30;
const MAX_REVIEWS = 200; // je Board: Für jede wird beim Öffnen des Bereichs der geprüfte Inhalt verglichen
const MAX_NOTE = 2000;
const RUNNING = 'Für dieses Element läuft bereits eine Prüfung.';

// Zu Langes ablehnen statt still kürzen: Sonst fehlt der Schluss einer Begründung, ohne dass es jemand merkt
function cleanNote(v) {
  const note = String(v ?? '').trim();
  if (note.length > MAX_NOTE) throw fail(`Der Text ist zu lang (höchstens ${MAX_NOTE} Zeichen).`);
  return note;
}

function fail(message, status = 400) {
  return Object.assign(new Error(message), { status });
}

const { contentHash, contentHashes, refreshLocks } = require('./review-content');
const { layerLocked, validDate } = require('./board-config');
const { look } = require('./cold-boards');

function statusOf(people, current) {
  if (people.some((p) => p.decision === 'rejected')) return 'rejected';
  if (!people.length || people.some((p) => !p.decision)) return 'open';
  // Wer mit Änderungen annimmt, erwartet, dass sich noch etwas ändert: Überholt ist nur, was ohne Auflage genehmigt wurde
  if (people.some((p) => p.decision === 'approved' && p.hash !== current)) return 'outdated';
  return people.some((p) => p.decision === 'changes') ? 'changes' : 'approved';
}

// Darf diese Person von einer Prüfung wissen? Solange es das Element gibt, entscheidet es darüber. Danach bleiben Anfordernde, Prüfende, der Besitzer und
// Moderierende. Was verborgen gelöscht wurde (restricted, siehe seal in deleted-elements.js), kennen nur Moderierende.
function maySee(b, r, user, role, people) {
  const uid = String(user.id), el = b.elements.get(r.element_id), fac = boards.isFacilitator(b, uid, role);
  if (r.restricted || (!el && b.trash.get(r.element_id)?.concealed)) return fac;
  if (el) return boards.canReview(b, el, uid, role);
  return fac || String(r.created_by) === uid || people.includes(uid);
}
const restrict = (c, boardId, ids) => c.query('UPDATE reviews SET restricted = true WHERE board_id = $1 AND element_id = ANY($2::text[]) AND NOT restricted', [boardId, ids]);
// Moderierende holten das Element zurück: Jetzt entscheidet wieder das Element. Aufrufen nur über reopen in boards.js, das ein laufendes Speichern abwartet
async function release(boardId, ids) {
  const b = boards.cache.get(boardId);
  ids = ids.filter((id) => b?.elements.has(id));
  if (!ids.length) return;
  const r = await db.query('UPDATE reviews SET restricted = false WHERE board_id = $1 AND element_id = ANY($2::text[]) AND restricted', [boardId, ids]);
  if (r.rowCount) changed(boardId);
}

// Wer entschieden hat, bleibt nach dem Löschen des Kontos mit Namen stehen, dann ohne Kennung (user_id NULL, Migration 49)
const PERSON = 'COALESCE(u.display_name, u.username, p.user_name)', idOf = (p) => (p.user_id === null ? null : String(p.user_id));

// brief: ohne Stand und frühere Runden, für Aufzählungen, die beides nicht zeigen
async function list(boardId, user, role, { brief = false } = {}) {
  let b = await boards.load(boardId);
  if (!b) return [];
  const since = b.reviewsMade || 0;
  const rows = (await db.query(
    `SELECT r.*, COALESCE(u.display_name, u.username) AS by_name FROM reviews r LEFT JOIN users u ON u.id = r.created_by
      WHERE r.board_id = $1 ORDER BY r.created_at DESC`, [boardId])).rows;
  // Kam während der Abfrage eine Prüfung dazu, gilt das ältere Ergebnis nicht: Sonst erführe niemand mehr von Änderungen am Geprüften
  if (since === (b.reviewsMade || 0)) b.hasReviews = rows.length > 0;
  await refreshLocks(b);
  if (!rows.length) return [];
  const people = (await db.query(
    `SELECT p.*, ${PERSON} AS name, u.color FROM review_people p LEFT JOIN users u ON u.id = p.user_id
      WHERE p.review_id = ANY($1::bigint[]) ORDER BY p.decided_at NULLS LAST, ${byName(PERSON)}, p.id`, [rows.map((r) => r.id)])).rows;
  const byReview = new Map(rows.map((r) => [String(r.id), []]));
  for (const p of people) byReview.get(String(p.review_id))?.push(p);
  const sees = (r) => maySee(b, r, user, role, byReview.get(String(r.id)).map(idOf));
  const rounds = brief ? new Map() : await pastRounds(rows.filter(sees).map((r) => r.id));
  // Der Fingerabdruck zählt nur, wenn ihn eine Entscheidung trägt. Vorab gerechnet mit Pausen, damit andere dazwischen drankommen.
  const needsHash = (r) => !brief && byReview.get(String(r.id)).some((p) => ['approved', 'rejected'].includes(p.decision));
  const hashes = await contentHashes(() => boards.cache.get(boardId) || b, rows.filter(needsHash).map((r) => r.element_id));
  b = boards.cache.get(boardId) || b;
  // Ab hier ohne Warten: Zwischen dem Urteil über die Sichtbarkeit und der Antwort darf sich nichts ändern
  return rows.filter(sees).map((r) => {
    const el = b.elements.get(r.element_id);
    const hash = el && needsHash(r) ? hashes.get(r.element_id) || contentHash(b, el) : null;
    const who = byReview.get(String(r.id)).map((p) => ({
      id: idOf(p), name: p.name, color: p.color, decision: p.decision, comment: p.comment,
      decidedAt: p.decided_at ? new Date(p.decided_at).getTime() : null, hash: p.content_hash,
    }));
    const status = brief ? null : el ? statusOf(who, hash) : 'missing';
    return {
      id: String(r.id), elementId: r.element_id, title: el ? (el.title || el.name || '') : '', note: r.note, due: r.due || '', by: r.by_name || '', byId: r.created_by ? String(r.created_by) : null,
      createdAt: new Date(r.created_at).getTime(), status, people: who.map(({ hash: _h, ...p }) => ({ ...p, outdated: ['approved', 'rejected'].includes(p.decision) && _h !== hash })),
      locked: r.locked, holds: !!b.reviewLocks?.has(r.element_id), round: r.round, rounds: rounds.get(String(r.id)) || [],
    };
  });
}

// Frühere Runden je Prüfung, neueste zuerst
async function pastRounds(ids) {
  const out = new Map();
  if (!ids.length) return out;
  const rows = (await db.query(
    `SELECT o.*, COALESCE(u.display_name, u.username) AS by_name FROM review_rounds o LEFT JOIN users u ON u.id = o.closed_by
      WHERE o.review_id = ANY($1::bigint[]) ORDER BY o.round DESC`, [ids])).rows;
  if (!rows.length) return out;
  const people = (await db.query(
    `SELECT p.*, ${PERSON} AS name, u.color FROM review_round_people p LEFT JOIN users u ON u.id = p.user_id
      WHERE p.round_id = ANY($1::bigint[]) ORDER BY p.decided_at NULLS LAST, ${byName(PERSON)}, p.id`, [rows.map((r) => r.id)])).rows;
  for (const r of rows) {
    const key = String(r.review_id);
    out.set(key, [...(out.get(key) || []), {
      round: r.round, note: r.note, closedAt: new Date(r.closed_at).getTime(), closedBy: r.by_name || '',
      people: people.filter((p) => String(p.round_id) === String(r.id)).map((p) => ({
        id: idOf(p), name: p.name, color: p.color, decision: p.decision, comment: p.comment, decidedAt: p.decided_at ? new Date(p.decided_at).getTime() : null,
      })),
    }]);
  }
  return out;
}

// Was gerade auf diese Person wartet, über alle Boards. Eine Ablehnung beendet die Runde, bis jemand erneut vorlegt.
// Entscheiden wird beim Klick erneut geprüft; hier zählt, dass die Liste nichts zeigt, was die Person nicht sehen darf.
async function waitingFor(user) {
  const rows = (await db.query(
    `SELECT r.id, r.board_id, r.element_id, r.created_by, r.restricted, r.note, r.due, r.created_at, b.name AS board_name, COALESCE(u.display_name, u.username) AS by_name
       FROM review_people p
       JOIN reviews r ON r.id = p.review_id
       JOIN boards b ON b.id = r.board_id AND b.deleted_at IS NULL AND b.archived_at IS NULL
       LEFT JOIN users u ON u.id = r.created_by
      WHERE p.user_id = $1 AND p.decision IS NULL
        AND NOT EXISTS (SELECT 1 FROM review_people o WHERE o.review_id = r.id AND o.decision = 'rejected')
      ORDER BY r.created_at LIMIT 200`, [user.id])).rows;
  const roles = new Map();
  for (const r of rows) if (!roles.has(r.board_id)) roles.set(r.board_id, (await boards.access(r.board_id, user)).role);
  const mine = rows.filter((r) => roles.get(r.board_id) && boards.canComment(roles.get(r.board_id)));
  const wanted = new Map();
  for (const r of mine) wanted.set(r.board_id, [...(wanted.get(r.board_id) || []), r.element_id]);
  const at = await look(wanted);
  const out = [];
  for (const r of mine) {
    const role = roles.get(r.board_id), b = at.get(r.board_id);
    const el = b && b.elements.get(r.element_id);
    if (!el || !maySee(b, r, user, role, [])) continue;
    out.push({ id: String(r.id), boardId: r.board_id, boardName: b.name, elementId: r.element_id, title: el.title || el.name || '', due: r.due || '', by: r.by_name || '', createdAt: new Date(r.created_at).getTime() });
  }
  return out;
}

// Wer zum Element gerade keinen Zugang hat, bekommt auch keine Meldung mit seinem Titel
async function canStillSee(b, el, ids) {
  const users = (await db.query('SELECT * FROM users WHERE id = ANY($1::bigint[])', [ids])).rows;
  const out = [];
  for (const u of users) {
    const { role } = await boards.access(b.id, u);
    if (role && boards.canReview(b, el, u.id, role)) out.push(u.id);
  }
  return out;
}

// Tag, bis zu dem entschieden werden soll, leer ohne Frist
const cleanDue = (v) => (validDate(v) ? v : '');
// Welche Zeitzone gemeint war, weiß der Server nicht. Verstrichen ist eine Frist darum erst, wenn ihr Tag überall vorbei ist (UTC−12), also um 12 Uhr UTC
// am Tag danach. Der Browser rechnet beim erneuten Vorlegen mit dem Tag der Person und schickt die Frist immer mit.
const HALF_DAY = 12 * 3600000;
const lastToday = (now = Date.now()) => new Date(now - HALF_DAY).toISOString().slice(0, 10);

const changed = (boardId) => boards.broadcast(boardId, { type: 'reviews' });

// Eine Sperre hält alle auf, auch Moderierende. Setzen darf sie deshalb nur, wer das Element gerade selbst ändern dürfte, und nie allein für sich:
// Ohne andere prüfende Person gäbe es niemanden, dessen Entscheidung sie beendet.
function assertMayLock(b, el, user, role, reviewers, requester) {
  const uid = String(user.id), mod = b.session.moderation, fac = boards.isFacilitator(b, uid, role);
  if (mod?.active && mod.editLock && !fac) throw fail('Die Moderation hat das Bearbeiten gerade gesperrt.', 403);
  if (boards.toolsReserved(b, uid, role)) throw fail('Das ist während der Moderation den Moderierenden vorbehalten.', 403);
  if (el && ((el.modLock && !fac) || layerLocked(b.session, el))) throw fail('Dieses Element ist gesperrt. Entsperre es zuerst.', 409);
  if (!reviewers.some((id) => String(id) !== String(requester))) throw fail('Sperren lässt sich der Inhalt nur, wenn mindestens eine andere Person prüft.');
}
// Ohne gelöschte Konten: Sie entscheiden nichts mehr
const reviewersOf = async (id) => (await db.query('SELECT user_id FROM review_people WHERE review_id = $1 AND user_id IS NOT NULL', [id])).rows.map((p) => String(p.user_id));

// Mit einem Konto verschwinden seine offenen Entscheidungen, und damit kann eine Sperre enden. ids: Boards, auf denen es prüfte.
// Scheitert ein Board, sind die übrigen trotzdem dran. Dort bleibt der alte Stand der Sperren im Speicher, bis jemand die Prüfungen öffnet oder ändert.
async function refreshAll(ids) {
  for (const id of ids) {
    try {
      // Auch ein Board, das gerade lädt: Es kann die Sperren noch von vorher gelesen haben
      if (boards.cache.has(id) || boards.isLoading(id)) await refreshLocks(await boards.load(id));
    } catch (err) {
      log.error('Sperren durch Prüfungen nicht aufgefrischt', { err, boardId: id });
    }
    changed(id);
  }
}

async function create(board, user, role, body, origin, req) {
  const b = await boards.load(board.id);
  const el = b && typeof body.elementId === 'string' ? b.elements.get(body.elementId) : null;
  if (!el || !['frame', 'file'].includes(el.type) || !boards.canSeeElement(b, el, user.id, role)) throw fail('Zur Prüfung lassen sich Frames und Dateien vorlegen.');
  if (el.type === 'frame' && el.concealed) throw fail('Verborgene Bereiche lassen sich nicht vorlegen.');
  const ids = [...new Set((Array.isArray(body.reviewers) ? body.reviewers : []).map(String))];
  if (!ids.length) throw fail('Bitte wähle mindestens eine prüfende Person aus.');
  if (ids.length > MAX_PEOPLE) throw fail('Eine Prüfung kann höchstens 30 prüfende Personen haben.');
  const known = new Set((await notify.boardPeopleFor(board.id, user.id)).filter((p) => !p.guest).map((p) => p.id));
  if (!ids.every((id) => known.has(id))) throw fail('Geprüft werden kann nur von Personen mit Zugriff auf das Board.');
  // Entscheiden braucht mindestens das Recht zu kommentieren
  const users = (await db.query('SELECT * FROM users WHERE id = ANY($1::bigint[])', [ids])).rows;
  for (const u of users) {
    const { role: r } = await boards.access(board.id, u);
    const name = u.display_name || u.username;
    if (!r || boards.ROLE_RANK[r] < boards.ROLE_RANK.commenter) throw fail(`${name} darf nur ansehen und kann deshalb nicht prüfen. Prüfende brauchen mindestens das Recht zu kommentieren.`);
    if (!boards.canSeeElement(b, el, u.id, r)) throw fail(`${name} kann dieses Element nicht sehen und deshalb nicht prüfen.`);
  }
  const lock = body.locked === true;
  if (lock) assertMayLock(b, el, user, role, ids, user.id);
  const due = cleanDue(body.due);
  const note = cleanNote(body.note);
  await db.tx(async (c) => {
    const old = (await c.query('SELECT id FROM reviews WHERE board_id = $1 AND element_id = $2', [board.id, el.id])).rows[0];
    if (old) throw fail(RUNNING, 409);
    await db.inTurn(c, 'reviews:' + board.id);
    if ((await c.query('SELECT id FROM reviews WHERE board_id = $1 LIMIT $2', [board.id, MAX_REVIEWS])).rows.length >= MAX_REVIEWS) throw fail('Auf einem Board sind höchstens 200 Prüfungen möglich. Entferne zuerst abgeschlossene.', 409);
    const r = (await c.query(`INSERT INTO reviews (board_id, element_id, note, due, created_by, locked) VALUES ($1, $2, $3, $4, $5, $6) RETURNING id`, [board.id, el.id, note, due, user.id, lock])).rows[0];
    for (const id of ids) await c.query('INSERT INTO review_people (review_id, user_id) VALUES ($1, $2)', [r.id, id]);
  }).catch((e) => {
    // Zwei Personen legen im selben Augenblick vor: Eine war schneller
    if (e.code === '23505') throw fail(RUNNING, 409);
    throw e;
  });
  b.reviewsMade = (b.reviewsMade || 0) + 1;
  b.hasReviews = true;
  await refreshLocks(b);
  audit.log(req, 'review_requested', { userId: user.id, details: { board: board.id, element: el.id } });
  if (lock) audit.log(req, 'review_locked', { userId: user.id, details: { board: board.id, element: el.id } });
  notify.create({ boardId: board.id, boardName: b.name, kind: 'review', actor: user, elementId: el.id, excerpt: el.title || el.name || '', userIds: ids, origin })
    .catch((e) => log.error('Benachrichtigung fehlgeschlagen', { err: e }));
  changed(board.id);
}

// Prüfung für eine Aktion dieser Person. Was sie nicht sehen darf, gibt es für sie nicht.
async function load(boardId, id, user, role) {
  if (!/^\d{1,18}$/.test(String(id))) throw fail('Prüfung nicht gefunden.', 404);
  const r = await db.one('SELECT * FROM reviews WHERE id = $1 AND board_id = $2', [id, boardId]);
  const people = r ? await reviewersOf(r.id) : [], b = await boards.load(boardId);
  if (!r || !b || !maySee(b, r, user, role, people)) throw fail('Prüfung nicht gefunden.', 404);
  return r;
}

async function decide(board, user, role, id, body, origin, req) {
  const r = await load(board.id, id, user, role);
  const decision = body.decision;
  if (!['approved', 'changes', 'rejected'].includes(decision)) throw fail('Ungültige Entscheidung.');
  const comment = cleanNote(body.comment);
  if (decision === 'rejected' && !comment) throw fail('Bitte begründe die Ablehnung.');
  if (decision === 'changes' && !comment) throw fail('Bitte beschreibe die gewünschten Änderungen.');
  const b = await boards.load(board.id);
  const el = b.elements.get(r.element_id);
  if (!el) throw fail('Das Element existiert nicht mehr.', 409);
  if (!boards.canReview(b, el, user.id, role)) throw fail('Prüfung nicht gefunden.', 404);
  // Legt gerade jemand neu vor, zählt die Entscheidung danach: Sonst fiele sie zwischen der alten und der neuen Runde weg
  const hash = contentHash(b, el);
  const hit = await db.again(() => db.tx(async (c) => {
    await c.query('SELECT 1 FROM reviews WHERE id = $1 FOR SHARE', [r.id]);
    return (await c.query(
      `UPDATE review_people SET decision = $3, comment = $4, content_hash = $5, decided_at = now() WHERE review_id = $1 AND user_id = $2 RETURNING user_id`,
      [r.id, user.id, decision, comment, hash])).rows[0];
  }));
  if (!hit) throw fail('Du bist für diese Prüfung nicht als prüfende Person eingetragen.', 403);
  await refreshLocks(b);
  audit.log(req, 'review_decided', { userId: user.id, details: { board: board.id, element: r.element_id, decision } });
  if (r.created_by) {
    notify.create({ boardId: board.id, boardName: b.name, kind: `review_${decision}`, actor: user, elementId: r.element_id, excerpt: el.title || el.name || '', userIds: await canStillSee(b, el, [r.created_by]), origin })
      .catch((e) => log.error('Benachrichtigung fehlgeschlagen', { err: e }));
  }
  changed(board.id);
}

// Neu vorlegen: Die Entscheidungen gelten nicht mehr, bleiben aber als Runde erhalten. Ohne Entscheidung gibt es keine Runde
// (auch nicht, wenn zwei Personen gleichzeitig vorlegen), der Hinweis ersetzt dann nur den bisherigen.
async function restart(board, user, role, id, body, origin, req) {
  const r = await load(board.id, id, user, role);
  if (String(r.created_by) !== String(user.id) && role !== 'owner') throw fail('Das darf nur, wer die Prüfung angefordert hat, oder der Besitzer.', 403);
  const b = await boards.load(board.id);
  const el = b.elements.get(r.element_id);
  if (el && !boards.canReview(b, el, user.id, role)) throw fail('Prüfung nicht gefunden.', 404);
  const left = await reviewersOf(r.id);
  if (!left.length) throw fail('Die Konten aller prüfenden Personen sind gelöscht. Entferne die Prüfung und fordere eine neue an.', 409);
  if (r.locked) assertMayLock(b, el, user, role, left, r.created_by); // die neue Runde sperrt wieder
  const hint = cleanNote(body.note);
  let round = r.round;
  // Frist: die genannte, sonst bleibt die bisherige, solange sie nicht verstrichen ist
  const due = body.due !== undefined ? cleanDue(body.due) : r.due >= lastToday() ? r.due : '';
  const ids = await db.tx(async (c) => {
    const cur = (await c.query('SELECT round, note FROM reviews WHERE id = $1 FOR UPDATE', [r.id])).rows[0];
    if (!cur) throw fail('Prüfung nicht gefunden.', 404);
    const had = (await c.query('SELECT 1 FROM review_people WHERE review_id = $1 AND decision IS NOT NULL LIMIT 1', [r.id])).rows.length > 0;
    round = cur.round;
    if (had) {
      const past = (await c.query('INSERT INTO review_rounds (review_id, round, note, closed_by) VALUES ($1, $2, $3, $4) RETURNING id', [r.id, cur.round, cur.note, user.id])).rows[0];
      await c.query(`INSERT INTO review_round_people (round_id, user_id, user_name, decision, comment, decided_at)
                     SELECT $1, user_id, user_name, decision, comment, decided_at FROM review_people WHERE review_id = $2`, [past.id, r.id]);
      await c.query('DELETE FROM review_people WHERE review_id = $1 AND user_id IS NULL', [r.id]); // steht jetzt in der Runde, neu entscheiden kann ein gelöschtes Konto nicht
      round = cur.round + 1;
    }
    await c.query('UPDATE reviews SET round = $2, note = $3, due = $4, reminded_at = NULL WHERE id = $1', [r.id, round, hint || cur.note, due]);
    return (await c.query(
      `UPDATE review_people SET decision = NULL, comment = '', content_hash = NULL, decided_at = NULL WHERE review_id = $1 RETURNING user_id`, [r.id])).rows.map((p) => p.user_id);
  });
  await refreshLocks(b);
  audit.log(req, 'review_restarted', { userId: user.id, details: { board: board.id, element: r.element_id, round } });
  if (el) notify.create({ boardId: board.id, boardName: b.name, kind: 'review', actor: user, elementId: el.id, excerpt: el.title || el.name || '', userIds: await canStillSee(b, el, ids), origin }).catch((e) => log.error('Benachrichtigung fehlgeschlagen', { err: e }));
  changed(board.id);
}

async function remove(board, user, role, id, req) {
  const r = await load(board.id, id, user, role);
  if (String(r.created_by) !== String(user.id) && role !== 'owner') throw fail('Das darf nur, wer die Prüfung angefordert hat, oder der Besitzer.', 403);
  await db.query('DELETE FROM reviews WHERE id = $1', [r.id]);
  await refreshLocks(boards.cache.get(board.id));
  audit.log(req, 'review_removed', { userId: user.id, details: { board: board.id, element: r.element_id } });
  changed(board.id);
}

// Sperre des Geprüften ein- oder ausschalten. Setzen kann sie, wer die Prüfung angefordert hat, oder der Besitzer. Aufheben können sie auch
// Moderierende: Ohne diese Grenze hielte sie niemanden auf, ohne diesen Weg stünde das Board still, wenn jemand nicht entscheidet.
async function setLock(board, user, role, id, body, req) {
  if (typeof body.locked !== 'boolean') throw fail('Ungültige Angabe.');
  const r = await load(board.id, id, user, role);
  const b = await boards.load(board.id);
  const el = b.elements.get(r.element_id);
  if (el && !boards.canReview(b, el, user.id, role)) throw fail('Prüfung nicht gefunden.', 404);
  if (String(r.created_by) !== String(user.id) && role !== 'owner' && (body.locked || !boards.isFacilitator(b, String(user.id), role))) throw fail('Das darf nur, wer die Prüfung angefordert hat, oder der Besitzer.', 403);
  if (body.locked) assertMayLock(b, el, user, role, await reviewersOf(r.id), r.created_by);
  await db.query('UPDATE reviews SET locked = $2 WHERE id = $1', [r.id, body.locked]);
  await refreshLocks(b);
  audit.log(req, body.locked ? 'review_locked' : 'review_unlocked', { userId: user.id, details: { board: board.id, element: r.element_id } });
  changed(board.id);
}

// Nach Ablauf der Frist einmal an alle erinnern, die noch nicht entschieden haben. Erst vermerken, dann senden: Lieber fehlt nach einem Absturz
// eine Mahnung, als dass sie jede Stunde kommt. Wer das Element nicht (mehr) sehen darf, erfährt auch hier nichts davon.
async function remind() {
  const rows = (await db.query(
    `UPDATE reviews r SET reminded_at = now() FROM boards b
      WHERE b.id = r.board_id AND b.deleted_at IS NULL AND b.archived_at IS NULL AND r.reminded_at IS NULL AND r.due <> '' AND r.due < $1
        AND EXISTS (SELECT 1 FROM review_people p WHERE p.review_id = r.id AND p.decision IS NULL)
        AND NOT EXISTS (SELECT 1 FROM review_people p WHERE p.review_id = r.id AND p.decision = 'rejected')
      RETURNING r.id, r.board_id, r.element_id, r.restricted`, [lastToday()])).rows;
  if (!rows.length) return;
  const origin = await settings.siteOrigin();
  for (const r of rows) {
    try {
      const b = (await look(new Map([[r.board_id, [r.element_id]]]))).get(r.board_id);
      const el = b && b.elements.get(r.element_id);
      if (!el || r.restricted) continue;
      const open = (await db.query('SELECT user_id FROM review_people WHERE review_id = $1 AND decision IS NULL', [r.id])).rows.map((p) => p.user_id);
      await notify.create({ boardId: b.id, boardName: b.name, kind: 'review_due', actor: null, elementId: el.id, excerpt: el.title || el.name || '', userIds: await canStillSee(b, el, open), origin });
    } catch (err) {
      log.error('Mahnung zu einer Prüfung fehlgeschlagen', { boardId: r.board_id, err });
    }
  }
}

module.exports = { lastToday, restrict, release, list, waitingFor, create, decide, restart, setLock, remind, remove, refreshAll };
