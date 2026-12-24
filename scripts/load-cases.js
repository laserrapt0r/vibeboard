'use strict';
// Überlast: Grenzen, Warteschlangen und Rechenaufwand, ohne Datenbank. Echt ist der Code in lib/, die Datenbank antwortet mit dem, was der Fall braucht.
// Läuft in einem eigenen Prozess (npm run test:packages). Was eine Datenbank braucht, steht in data-live-cases.js.
process.env.OFFICE_CONVERTER_URL = 'http://umwandler.test';
const assert = require('assert');
const crypto = require('crypto');
const { EventEmitter } = require('events');
const db = require('../lib/db');

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const until = async (fn) => {
  for (const end = Date.now() + 10000; !fn(); await sleep(5)) assert.ok(Date.now() < end, `Wartet vergeblich auf ${fn}`);
};
const status = (p) => Promise.resolve(p).then(() => 200, (e) => {
  if (!e.status) throw e;
  return e.status;
});
/** Versprechen, das der Fall selbst einlöst */
const latch = () => {
  let open;
  const p = new Promise((r) => (open = r));
  return Object.assign(p, { open });
};
const none = { rows: [], rowCount: 0 };
// answer(sql, werte) liefert Zeilen oder nichts; alle Anweisungen stehen in der Liste, die zurückkommt
function answers(answer = () => null) {
  const seen = [];
  db.query = async (sql, args = []) => {
    seen.push(String(sql));
    const rows = await answer(String(sql), args);
    return rows ? { rows, rowCount: rows.length } : none;
  };
  db.one = async (sql, args) => (await db.query(sql, args)).rows[0] || null;
  db.tx = async (fn) => fn({ query: db.query });
  db.patient = db.query;
  return seen;
}
const boards = require('../lib/boards');
let count = 0;
function board(elements, o = {}) {
  const b = {
    id: `last${++count}`, name: 'Last', ownerId: 1, linkAccess: null, archived: false, session: { timer: null, voting: null }, createdAt: new Date(), updatedAt: new Date(), elements: new Map(elements.map((e) => [e.id, e])), owners: new Map(),
    dirty: new Set(), deleted: new Set(), trash: new Map(), metaDirty: false, timer: 1, flushing: false, epoch: 'x', opSeq: 1, anonDeleted: new Set(), tableSeen: new Set(), seq: 0, savedSeq: 0, lastActive: Date.now(), lastVersionAt: Date.now(), ...o,
  };
  boards.cache.set(b.id, b);
  return b;
}
function connect(b, uid, role, o = {}) {
  const c = { user: { name: 'P' + uid, color: '#000', clientId: 'c' + uid, userId: uid }, uid: String(uid), role, sid: 's', ...o,
    res: { poll: true, queue: [], bytes: 0, got: [], push(msg, len) { this.bytes += len; this.got.push(...(msg.ops || [])); }, end() {} } };
  if (!boards.rooms.has(b.id)) boards.rooms.set(b.id, new Map());
  boards.rooms.get(b.id).set('c' + uid, c);
  return c;
}

/* ---- Warteschlange für E-Mails, Webhooks und Meldungen ---- */
async function background() {
  const { outbox, settle } = require('../lib/outbox');
  const box = outbox('versuch', { running: 2, each: 1, waiting: 6, perKey: 4 }), ran = [], gates = new Map();
  let now = 0, most = 0;
  const put = (key, name, o) => box.put(key, async () => {
    most = Math.max(most, ++now);
    ran.push(name);
    gates.set(name, latch());
    await gates.get(name);
    now--;
  }, o);
  assert.ok(put('a', 'a1') && put('a', 'a2') && put('b', 'b1') && put('c', 'c1') && put('d', 'dringend', { urgent: true }));
  await until(() => ran.length === 2);
  assert.deepStrictEqual(ran, ['a1', 'b1'], 'je Empfänger einer zugleich, der nächste Empfänger rückt vor');
  gates.get('b1').open();
  await until(() => ran.length === 3);
  assert.strictEqual(ran[2], 'dringend', 'Dringendes geht vor');
  gates.get('dringend').open();
  await until(() => ran.length === 4);
  assert.strictEqual(ran[3], 'c1');
  assert.deepStrictEqual([put('a', 'a3'), put('a', 'a4'), put('a', 'a5'), put('a', 'a6')], [true, true, true, false], 'je Empfänger begrenzt');
  assert.deepStrictEqual([put('e', 'e1'), put('f', 'f1'), put('g', 'g1')], [true, true, false], 'insgesamt begrenzt');
  assert.strictEqual(put('g', 'wichtig', { urgent: true }), true, 'Dringendes hat Reserve');
  const free = setInterval(() => gates.forEach((g) => g.open()), 1);
  await settle(5000);
  clearInterval(free);
  assert.ok(box.open() === 0 && most === 2 && ran.length === 11, `Beenden wartet auf alles Angenommene → ${ran}`);
  // Ein Fehler hält die übrigen nicht auf; was hängt, hält das Beenden nur begrenzt auf
  box.put('x', async () => { throw new Error('Absicht'); });
  let after = false;
  box.put('x', async () => { after = true; });
  await until(() => after);
  const stuck = latch();
  box.put('y', () => stuck);
  await settle(50);
  stuck.open();
  await until(() => box.open() === 0);
}

/* ---- Wer viele erwähnt: Beitrag bleibt, Meldungen sind begrenzt ---- */
async function mentions() {
  const comments = require('../lib/comments'), notify = require('../lib/notify'), externals = require('../lib/externals');
  const real = { people: notify.boardPeople, create: notify.create, visible: externals.visibleOn };
  const people = Array.from({ length: 80 }, (_, i) => ({ id: String(100 + i), displayName: `Person${i}x` }));
  notify.boardPeople = async () => people;
  externals.visibleOn = async (_b, _u, list) => list;
  const told = [];
  notify.create = async (o) => void (o.kind === 'mention' && told.push([...o.userIds].length));
  try {
    const b = board([]), c = connect(b, 7, 'editor'), hints = [], text = people.map((p) => '@' + p.displayName).join(' ');
    const add = (id, words) => comments.apply(b, { op: 'comment', action: 'add', id, x: 0, y: 0, text: words }, { user: { id: '7', display_name: 'P7', color: '#000', role: 'user' }, client: c, origin: null, hint: (t) => void hints.push(t) });
    const el = await add('k0', text);
    assert.ok(el.thread[0].mentions.length === 50 && told[0] === 50 && hints.length === 1, `Erwähnte je Beitrag → ${told} ${hints}`);
    for (let i = 1; i < 12; i++) await add('k' + i, text);
    assert.ok(told.length === 12 && hints.length === 12, 'bis 600 in der Stunde kommt alles an');
    await add('k12', text);
    assert.ok(told.length === 12 && b.elements.has('k12') && /nicht benachrichtigt/.test(hints.at(-1)), 'darüber bleibt der Beitrag, nur der Hinweis fehlt');
    await add('k13', 'ohne Namen');
    assert.ok(b.elements.has('k13'));
    // Der Verlauf eines Kommentars geht bei jedem Öffnen an alle
    b.elements.set('voll', { id: 'voll', type: 'comment', x: 0, y: 0, z: 1, thread: Array.from({ length: 60 }, (_, i) => ({ id: 'm' + i, uid: '1', text: 'x'.repeat(5000) })) });
    assert.strictEqual(await status(add('voll', 'noch einer')), 400, 'Thread nach Zeichen begrenzt');
  } finally {
    Object.assign(notify, { boardPeople: real.people, create: real.create });
    externals.visibleOn = real.visible;
  }
}

/* ---- Kommentare: Verteilt wird nur der geänderte Beitrag ---- */
async function threads() {
  const { applyPatch } = await import('../public/js/merge.js').then((m) => (m.applyPatch ? m : m.default));
  const thread = Array.from({ length: 200 }, (_, i) => ({ id: 'm' + i, uid: '1', author: 'P1', text: 'x'.repeat(500), ts: i }));
  const was = { id: 'k', type: 'comment', x: 0, y: 0, z: 1, thread, resolved: false }, b = board([was]);
  const now = connect(b, 1, 'editor', { fields: true, msgs: true }), earlier = connect(b, 2, 'editor', { fields: true }), old = connect(b, 3, 'editor');
  const change = (next) => {
    for (const c of [now, earlier, old]) Object.assign(c.res, { bytes: 0, got: [] });
    boards.broadcastOps(b, [{ op: 'upsert', el: next, base: was }], null);
    for (const c of [earlier, old]) assert.deepStrictEqual((c.res.got[0].el || applyPatch(was, c.res.got[0])).thread, next.thread, 'frühere Fenster erhalten weiter den ganzen Verlauf');
    return now.res.got[0];
  };
  const liked = { ...was, thread: thread.map((m, i) => (i === 7 ? { ...m, reactions: { '👍': ['1'] } } : m)) }, more = { ...was, thread: [...thread, { id: 'neu', uid: '1', text: 'dazu' }] };
  for (const next of [liked, more]) {
    const op = change(next);
    assert.ok(op.op === 'patch' && op.msgs.length === 1 && op.n === next.thread.length && now.res.bytes < 2000 && earlier.res.bytes > 100000, `eine Reaktion verteilt ${now.res.bytes} Bytes`);
    assert.deepStrictEqual(applyPatch(was, op), next, 'Ergebnis im Browser');
  }
  // Entfernt oder umsortiert: ganzer Verlauf
  for (const next of [{ ...was, thread: thread.slice(1) }, { ...was, thread: [...thread].reverse() }]) {
    const op = change(next);
    assert.ok(!op.msgs);
    assert.deepStrictEqual((op.el || applyPatch(was, op)).thread, next.thread);
  }
}

/* ---- Verlauf: Ein volles Board hält kein anderes auf ---- */
async function activities() {
  const activity = require('../lib/activity'), actor = { userId: '1', name: 'P', color: '#000' }, hold = latch(), written = [];
  let id = 0;
  answers(async (sql, args) => {
    if (!/INSERT INTO board_activity/.test(sql)) return null;
    if (args[0] === 'voll') await hold;
    written.push([args[0], args[1].length]);
    return args[1].map((_, i) => ({ n: i + 1, id: ++id }));
  });
  for (let i = 0; i < 20000; i++) activity.record('voll', actor, 'created', { id: 'e' + i, type: 'sticky', text: 'x' });
  activity.record('klein', actor, 'created', { id: 'e', type: 'sticky', text: 'x' });
  const all = activity.flush('voll');
  await activity.flush('klein');
  assert.deepStrictEqual(written, [['klein', 1]], 'das kleine Board wartet nicht');
  hold.open();
  await all;
  assert.ok(written.length === 41 && written.reduce((n, w) => n + w[1], 0) === 20001, `in Stapeln, nichts fehlt → ${written.length}`);
  // Ein ungültiger Eintrag reißt die übrigen nicht mit
  const good = [];
  answers((sql, args) => {
    if (!/INSERT INTO board_activity/.test(sql)) return null;
    if (args[5].includes('schlecht')) throw Object.assign(new Error('Absicht'), { code: '22021' });
    good.push(...args[5]);
    return args[1].map((_, i) => ({ n: i + 1, id: ++id }));
  });
  for (const x of ['a', 'schlecht', 'c']) activity.record('gemischt', actor, 'created', { id: x, type: 'sticky', text: x });
  await activity.flush('gemischt');
  assert.deepStrictEqual(good, ['a', 'c']);
}

/* ---- Abgleich mit Tickets: Aufwand, Größe der Antwort, kein Überlappen ---- */
async function tickets() {
  const trackers = require('../lib/trackers');
  const before = (s) => String(s || '').replace(/<br\s*\/?>/gi, '\n').replace(/<\/(p|div|li)>/gi, '\n').replace(/<[^>]*>/g, '').replace(/&nbsp;/g, ' ').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&').trim();
  for (const s of ['', 'a < b', '<p>a</p><p>b<br/>c</p>', 'x > y < z', '<div a="1">t</div', '<<b>>', '&lt;b&gt; &amp;amp;', '<b\nc>d']) assert.strictEqual(trackers.stripHtml(s), before(s), s);
  const start = Date.now();
  assert.strictEqual(trackers.stripHtml('<'.repeat(400000)).length, 400000);
  assert.ok(Date.now() - start < 3000, `Text aus lauter „<“ dauert ${Date.now() - start} ms`);

  const real = { fetch: global.fetch, load: boards.load };
  const link = { id: '1', kind: 'jira', base_url: 'https://tickets.example', username: 'x', secret: '', connection_id: '1', approved: true, query: 'q', project: 'T' };
  answers((sql) => (/FROM board_trackers/.test(sql) ? [link] : null));
  let sent = 0, ended = false;
  const MB = Buffer.alloc(1048576, ' ');
  global.fetch = async () => new Response(new ReadableStream({ pull(c) { if (++sent > 200) return c.close(); return c.enqueue(MB); }, cancel() { ended = true; } }), { status: 200 });
  try {
    const b = board([]);
    await assert.rejects(trackers.sync(b.id), (e) => e.status === 424 && /zu vielen Daten/.test(e.message));
    assert.ok(sent < 25 && ended, `Abruf läuft nach der Grenze weiter: ${sent} MB`);
    // Ein langsamer Durchgang: Der nächste Takt fängt keinen zweiten an
    const hold = latch();
    let rounds = 0;
    answers(async (sql) => {
      if (/SELECT t.board_id FROM board_trackers/.test(sql)) {
        rounds++;
        await hold;
      }
      return null;
    });
    const first = trackers.tick();
    await trackers.tick();
    assert.strictEqual(rounds, 1, 'zwei Abgleiche zugleich');
    hold.open();
    await first;
    await trackers.tick();
    assert.strictEqual(rounds, 2);
  } finally {
    global.fetch = real.fetch;
  }
}

/* ---- Geladene Boards: Obergrenze für den Arbeitsspeicher ---- */
function memory() {
  boards.cache.clear();
  const big = () => [{ id: 'n', type: 'sticky', text: 'x'.repeat(100000) }], now = Date.now() + 3600000, rested = (s) => ({ lastActive: now - s * 1000, loadedAt: now - s * 1000 });
  const oldest = board(big(), rested(200)), older = board(big(), rested(150)), fresh = board(big(), rested(5)), open = board(big(), rested(250)), unsaved = board(big(), rested(250));
  connect(open, 1, 'editor');
  unsaved.dirty.add('n');
  const has = () => [oldest, older, fresh, open, unsaved].map((b) => boards.cache.has(b.id));
  boards.sweep({ now, limit: 1e9 });
  assert.deepStrictEqual(has(), [true, true, true, true, true], 'unter der Grenze bleibt alles');
  boards.sweep({ now, limit: 450000 });
  assert.deepStrictEqual(has(), [false, true, true, true, true], 'nur so viele wie nötig, das älteste zuerst');
  boards.sweep({ now, limit: 1000 });
  assert.deepStrictEqual(has(), [false, false, true, true, true], 'gerade Benutztes, Offenes und Ungespeichertes bleiben');
  boards.sweep({ now: now + 400000, limit: 1e9 });
  assert.deepStrictEqual(has(), [false, false, false, true, true], 'nach fünf Minuten geht Ungenutztes wie bisher');
  boards.cache.clear();
}

/* ---- Fingerabdruck geprüfter Inhalte ---- */
function reviewed() {
  const review = require('../lib/review-content'), ReviewArea = require('../public/js/review-area.js'), { comparable } = require('../lib/doc-body');
  // Die Rechnung, mit der gespeicherte Entscheidungen entstanden sind. Weicht das Ergebnis ab, gälten sie als überholt: nie an den Code in lib/ angleichen
  const VOLATILE = new Set(['z', 'reactions', 'author', 'locked', 'modLock', 'groupId', 'votes', 'ext']);
  const canon = (v) => (Array.isArray(v) ? v.map(canon) : v && typeof v === 'object' ? Object.fromEntries(Object.keys(v).sort().filter((k) => !VOLATILE.has(k)).map((k) => [k, k === 'fontSize' && typeof v[k] === 'number' ? Math.min(v[k], 128) : canon(v[k])])) : v);
  const stored = (b, el) => {
    const parts = [], rel = (v, o) => Math.round((v || 0) - o + 1e-6), point = (p) => ({ x: rel(p.x, el.x), y: rel(p.y, el.y) });
    if (el.type === 'frame') {
      const get = (id) => b.elements.get(id);
      for (const e of b.elements.values()) if (e.type !== 'connector' && ReviewArea.part(el, e, get)) parts.push({ ...comparable(e), ...point(e) });
      for (const e of b.elements.values()) {
        if (e.type !== 'connector' || !ReviewArea.part(el, e, get)) continue;
        const end = (p) => (p.id ? { id: p.id, ax: p.ax, ay: p.ay, side: p.side } : point(p));
        parts.push({ ...e, from: end(e.from), to: end(e.to), waypoints: (e.waypoints || []).map(point) });
      }
      parts.sort((a, c) => String(a.id).localeCompare(String(c.id)));
      parts.unshift({ title: el.title, w: Math.round(el.w), h: Math.round(el.h), lanes: el.lanes });
    } else parts.push({ fileId: el.fileId, name: el.name });
    return crypto.createHash('sha256').update(JSON.stringify(canon(parts))).digest('hex');
  };
  let reads = 0;
  const image = { id: 'bild', type: 'image', x: 50.4, y: 60, w: 20, h: 20, z: 4 };
  Object.defineProperty(image, 'src', { enumerable: true, get: () => (reads++, 'data:image/png;base64,AAAA') });
  const b = board([
    { id: 'f', type: 'frame', x: 10.2, y: 20, w: 400.6, h: 300, title: 'Entwurf', z: 0 }, { id: 'f2', type: 'frame', x: 2000, y: 0, w: 100, h: 100, title: 'leer', z: 0 }, { id: 'datei', type: 'file', x: 900, y: 0, w: 50, h: 50, fileId: 'a1', name: 'Plan.pdf', z: 1 },
    { id: 'zettel', type: 'sticky', x: 100, y: 100, w: 50, h: 50, text: 'alt', fontSize: 300, reactions: { x: ['1'] }, votes: 3, z: 2 }, { id: 'aussen', type: 'sticky', x: 1500, y: 100, w: 50, h: 50, text: 'draußen', z: 2 }, image,
    { id: 'linie', type: 'connector', from: { id: 'zettel', ax: 0, ay: 1 }, to: { x: 120, y: 90 }, waypoints: [{ x: 60, y: 60 }], z: 3 }, { id: 'Ähre', type: 'text', x: 30, y: 40, w: 20, h: 20, text: 'ü', z: 5 },
  ]);
  const at = (id) => review.contentHash(b, b.elements.get(id)), set = (id, o) => b.elements.set(id, { ...b.elements.get(id), ...o });
  for (const id of ['f', 'f2', 'datei']) assert.strictEqual(at(id), stored(b, b.elements.get(id)), `Fingerabdruck von ${id} geändert`);
  const first = at('f');
  reads = 0;
  for (let i = 0; i < 40; i++) assert.strictEqual(at('f'), first);
  assert.ok(reads === 0 && review.hashKnown(b, b.elements.get('f')), 'Unverändertes wird nicht neu gerechnet');
  set('aussen', { text: 'anders' });
  assert.ok(review.hashKnown(b, b.elements.get('f')), 'Änderungen anderswo zählen nicht');
  for (const change of [() => set('zettel', { text: 'neu' }), () => set('zettel', { x: 1200 }), () => set('aussen', { x: 200 }), () => set('f', { title: 'Zweiter' }), () => b.elements.delete('Ähre')]) {
    const was = at('f');
    change();
    assert.ok(at('f') !== was && at('f') === stored(b, b.elements.get('f')), `nach ${change}`);
  }
  const was = at('f');
  set('zettel', { reactions: {}, votes: 9, z: 88 });
  assert.strictEqual(at('f'), was, 'Reaktionen sind kein Inhalt');
}

/* ---- Nicht geladene Boards bleiben draußen ---- */
async function cold() {
  const { look } = require('../lib/cold-boards');
  boards.cache.clear();
  answers((sql, args) => {
    if (/FROM boards WHERE id = ANY/.test(sql)) return args[0].filter((id) => id !== 'weg').map((id) => ({ id, name: `N ${id}`, moderation: null, archived: false }));
    if (/JOIN elements e/.test(sql) && /unnest/.test(sql)) return args[0].map((board_id, i) => ({ board_id, id: args[1][i], data: { type: 'frame', x: 0, y: 0, w: 9, h: 9 } })).filter((r) => r.id !== 'fehlt');
    return null;
  });
  const live = board([{ id: 'e', type: 'frame', x: 0, y: 0, w: 1, h: 1, z: 0 }]);
  const wanted = new Map([...Array.from({ length: 100 }, (_, i) => ['kalt' + i, ['e', 'fehlt']]), ['weg', ['e']], [live.id, ['e']]]);
  const got = await look(wanted);
  assert.ok(boards.cache.size === 1 && got.get(live.id) === live && !got.has('weg') && got.size === 101, `im Speicher: ${boards.cache.size}`);
  const b = got.get('kalt3');
  assert.ok(boards.canSeeElement(b, b.elements.get('e'), '5', 'viewer') && !b.elements.has('fehlt'));
}

/* ---- Einzelne Kopien: Gewöhnliches sofort, Großes wartet ---- */
async function copying() {
  const queue = require('../lib/copy-queue'), size = { klein: { n: 5000, bytes: 1e6 }, viele: { n: 5001, bytes: 1 }, dateien: { n: 1, bytes: 1, files: 30e6 } };
  answers((_sql, args) => [size[args[0]]]);
  assert.deepStrictEqual(await Promise.all(Object.keys(size).map((id) => queue.laneFor(id))), ['small', 'large', 'large']);
  const done = [], hold = latch(), run = (who, id) => queue.single(who, null, id, async () => {
    if (id !== 'klein') await hold;
    done.push(`${who}:${id}`);
  });
  const large = ['p1', 'p2', 'p3'].map((p) => run(p, 'viele'));
  await run('p4', 'klein');
  await run('p1', 'klein');
  assert.deepStrictEqual(done, ['p4:klein', 'p1:klein'], 'Kleines wartet auf Großes');
  hold.open();
  await Promise.all(large);
  assert.strictEqual(done.length, 5, 'Großes scheitert nicht, es wartet');
}

/* ---- Plätze: auch Wartende je Gruppe, und wer geht, gibt seinen frei ---- */
async function places() {
  const { turns } = require('../lib/gate');
  const enter = turns({ running: 1, waiting: 2, waitingTogether: 3, queued: 10, waitMs: 60000, message: 'voll' }), leave = await enter('x', null, 'g'), res = new EventEmitter();
  const waiting = [enter('a', res, 'g'), enter('b', null, 'g'), enter('c', null, 'g')];
  assert.deepStrictEqual([await status(enter('d', null, 'g'))], [429], 'Wartende einer Gruppe begrenzt');
  const other = enter('e', null, 'h');
  res.emit('close');
  assert.strictEqual(await status(waiting[0]), 429);
  leave();
  for (const p of [waiting[1], waiting[2], other]) (await p)();
}

/* ---- Anmeldung: viele hinter einer Adresse, und die Zähler dazu ---- */
async function signIn() {
  const auth = require('../lib/auth'), gone = new EventEmitter(), stored = await auth.hashPassword('richtig');
  let started = 0;
  const check = (o) => auth.verifyPassword('richtig', stored, { from: 'schule', first: () => started++, ...o });
  const many = Array.from({ length: 10 }, () => check({})), left = check({ res: gone });
  gone.emit('close');
  assert.strictEqual(await status(left), 429);
  assert.deepStrictEqual(await Promise.all(many), Array(10).fill(true), 'alle hinter derselben Adresse kommen dran');
  assert.strictEqual(started, 10, 'für Getrennte wird nichts mehr gerechnet');
  // 200.000 offene Zähler: Aufgeräumt wird höchstens jede Sekunde, nicht bei jedem Aufruf
  for (let i = 0; i < 200000; i++) auth.rateLimit('fall:' + i, 5, 3600000);
  const start = Date.now();
  for (let i = 0; i < 3000; i++) auth.rateLimit('aufruf', 1e6, 3600000);
  assert.ok(Date.now() - start < 3000, `3.000 Aufrufe dauern ${Date.now() - start} ms`);
}

/* ---- Aufräumen: nie zweimal zugleich, in Portionen, ein Fehler hält das Übrige nicht auf ---- */
async function cleaning() {
  const setup = require('../lib/setup'), guests = require('../lib/guests'), classes = require('../lib/board-classes'), hold = latch(), ran = [];
  const first = setup.inOrder([['a', async () => { ran.push('a'); await hold; }], ['b', async () => { ran.push('b'); throw new Error('Absicht'); }], ['c', async () => void ran.push('c')]]);
  assert.strictEqual(await setup.inOrder([['d', async () => void ran.push('d')]]), false);
  assert.deepStrictEqual(ran, ['a'], 'nacheinander');
  hold.open();
  assert.ok((await first) === true && ran.join('') === 'abc');

  let left = 45;
  const portions = [];
  answers((sql, args) => {
    if (/^SELECT id FROM users/.test(sql)) return Array.from({ length: Math.min(left, 20) }, (_, i) => ({ id: String(i + 1) }));
    if (!/DELETE FROM users/.test(sql)) return null;
    portions.push(args[0].length);
    left -= args[0].length;
    return args[0].map((id) => ({ id }));
  });
  await Promise.all([guests.cleanup(), guests.cleanup()]);
  assert.deepStrictEqual(portions, [20, 20, 5], 'Gastkonten in Portionen');

  // Standardstufe für den Bestand: je Portion eine kurze Transaktion
  let open = 1200, txs = 0;
  answers((sql, args) => {
    if (/WHERE is_default/.test(sql)) return [{ id: '4', name: 'Intern' }];
    if (!/SET class_id/.test(sql)) return null;
    const n = Math.min(open, args[1]);
    open -= n;
    return Array.from({ length: n }, (_, i) => ({ id: `s${open + i}` }));
  });
  const { tx } = db;
  db.tx = (fn) => (txs++, tx(fn));
  assert.deepStrictEqual([await classes.applyDefault(null, { id: '1' }), txs >= 3, open], [1200, true, 0]);
}

/* ---- Fremde Boards: keine Sperre, bevor feststeht, dass jemand darf ---- */
async function strangers() {
  const workspaces = require('../lib/workspaces');
  const seen = answers((sql) => (/archived_at IS NOT NULL AS archived/.test(sql) ? [{ archived: false, owns: false }] : /FROM users/.test(sql) ? [{ id: '9', role: 'user', status: 'active' }] : null));
  const code = await workspaces.removeBoard('1', { id: '9', role: 'user' }, 'fremdesboard').then(() => 200, (e) => e.status);
  assert.ok(code === 404 && seen.length > 1 && !seen.some((s) => /FROM boards .*FOR NO KEY UPDATE/s.test(s)), `Sperre auf fremdem Board (${code})`);
}

/* ---- Umwandeln in PDF: Ergebnis begrenzt ---- */
async function converting() {
  const files = require('../lib/files'), real = global.fetch, MB = Buffer.alloc(1048576, 'x');
  let sent = 0;
  const answer = (mb) => async () => new Response(new ReadableStream({ pull(c) { if (++sent > mb) return c.close(); return c.enqueue(MB); } }), { status: 200 });
  try {
    global.fetch = answer(3);
    assert.strictEqual((await files.toPdf({ name: 'a.docx', data: Buffer.from('x') })).length, 3 * 1048576);
    sent = 0;
    global.fetch = answer(500);
    assert.strictEqual(await status(files.toPdf({ name: 'a.xlsx', data: Buffer.from('x') })), 422);
    assert.ok(sent < 80, `gelesen: ${sent} MB`);
  } finally {
    global.fetch = real;
  }
}

/* ---- Bereichsvorlagen: Verweise wachsen beim Verwenden um die Adresse ---- */
async function areas() {
  const areaTemplates = require('../lib/area-templates');
  assert.ok(areaTemplates.MAX_FILLED >= areaTemplates.MAX_BYTES);
  const user = { id: '31', role: 'user', status: 'active' };
  const holder = (await areaTemplates.inSteps([{ id: 'x' }], (e) => e)).length; // Gegenprobe: läuft ohne Datenbank
  assert.strictEqual(holder, 1);
  const text = 'x'.repeat(1000), of = (n) => ({ id: '5', name: 'V', boards: [{ name: 'B', elements: Array.from({ length: n }, (_, i) => ({ id: 'e' + i, type: 'text', x: 0, y: 0, w: 1, h: 1, text })) }] });
  let t = of(3);
  const seen = answers((sql) => (/FROM users WHERE id/.test(sql) ? [user] : /area_templates/.test(sql) ? [t] : /INSERT INTO folders/.test(sql) ? [{ id: '1' }] : null));
  t = of(Math.ceil(areaTemplates.MAX_FILLED / 1000));
  assert.strictEqual(await status(areaTemplates.build(user, '5', 'https://a.example')), 409, 'zu groß nach dem Einsetzen');
  assert.ok(!seen.some((s) => /INSERT/.test(s)), 'nichts Halbes angelegt');
  assert.strictEqual(await status(areaTemplates.build(user, '5', 'https://' + 'a'.repeat(400))), 400);
}

(async () => {
  answers(() => [{ value: 'x' }]);
  await boards.loadIdSecret();
  const only = process.argv.slice(2); // einzelne Fälle: node scripts/load-cases.js memory cold
  for (const run of [background, mentions, threads, activities, tickets, memory, reviewed, cold, copying, places, signIn, cleaning, strangers, converting, areas].filter((f) => !only.length || only.includes(f.name))) {
    try {
      answers();
      // Wartet ein Fall auf etwas, das nie kommt, soll der Lauf scheitern statt still zu enden
      let timer;
      await Promise.race([run(), new Promise((_, no) => { timer = setTimeout(() => no(new Error('hängt')), 60000); })]);
      clearTimeout(timer);
    } catch (e) {
      e.message = `${run.name}: ${e.message}`;
      throw e;
    }
  }
  console.log('Überlast: bestanden');
  process.exit(0);
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
