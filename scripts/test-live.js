'use strict';
// Echte Routen für Live-Stream, Long-Polling und Änderungen über einen echten HTTP-Server, dazu das geordnete Beenden; nur die Datenbank ist nachgebaut.
// Geprüft wird, was sich im Speicher allein nicht zeigt: verlorene Antworten, abgerissene Verbindungen, Anfragen mitten im Beenden.
// Aufruf: node scripts/test-live.js (läuft mit npm run test:ops)
process.env.LOG_LEVEL = process.env.LOG_LEVEL || 'silent';
const assert = require('assert');
require('./failed-ops');
const http = require('http');
const db = require('../lib/db');

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const until = async (what, fn, ms = 5000) => {
  const from = Date.now();
  while (!fn()) {
    if (Date.now() - from > ms) assert.fail(`${what}: nach ${ms} ms nicht eingetreten`);
    await sleep(15);
  }
  return Date.now() - from;
};
const NONE = () => null;
const fake = { delay: 0, saved: new Map(), rows: NONE, fail: false };
const run = async (text, params) => {
  if (fake.delay) await sleep(fake.delay);
  const sql = text.replace(/\s+/g, ' ').trim();
  if (fake.fail && /^(INSERT|UPDATE|DELETE)/.test(sql)) throw Object.assign(new Error('nicht erreichbar'), { code: 'ECONNREFUSED' });
  if (/^INSERT INTO elements/.test(sql)) for (const e of params.length > 2 ? [JSON.parse(params[2])] : JSON.parse(params[1])) fake.saved.set(e.id, e); // einzeln oder gesammelt
  if (/FROM server_secrets/.test(sql)) return { rows: [{ value: 'geheimnis-fuer-den-test' }], rowCount: 1 };
  const rows = fake.rows(sql, params) || [];
  return { rows, rowCount: rows.length };
};
db.query = run;
db.one = async (text, params) => (await run(text, params)).rows[0] || null;
db.tx = async (fn) => fn({ query: run });

const auth = require('../lib/auth');
const people = new Map();
auth.requireUser = async (req) => {
  const u = people.get(String(req.headers['x-user'] || ''));
  if (!u) throw Object.assign(new Error('nicht angemeldet'), { status: 401 });
  req._sid = 'sitzung' + u.id;
  return u;
};
auth.assertSamePerson = () => {};
auth.freshUser = auth.requireUser;
const boards = require('../lib/boards');
const notify = require('../lib/notify');
const createShutdown = require('../lib/shutdown');
const opsSeen = require('../lib/ops-seen');
const { json, bodyDeadline, releaseBody, watchReceiver, BODY_LIMITS } = require('../lib/http');
const { Router } = require('../lib/router');
boards.access = async (id, user) => ({ board: { id, name: 'V', owner_id: 1, link_access: 'private', archived: false, copy_policy: 'all' }, role: user.boardRole });
const router = new Router();
require('../lib/routes/boards').register(router);
require('../lib/routes/collab').register(router);
require('../lib/routes/files').register(router);

// Ein Server wie in server.js; quiet: Protokoll des Beendens
const quiet = { info() {}, warn() {}, error() {} };
function serve(limits, pending) {
  const codes = [];
  const server = http.createServer((req, res) => shutdown.guard(req, res, async () => {
    bodyDeadline(req, res);
    watchReceiver(res);
    const url = new URL(req.url, 'http://localhost'), m = router.match(req.method, url.pathname);
    try {
      await m.handler(req, res, { params: m.params, url });
    } catch (e) {
      if (!e.status && e.code !== 'ECONNRESET') console.error(e); // abgebrochene Anfragen gehören zu den Fällen
      if (res.headersSent) res.end();
      else json(res, e.status || 500, { error: e.message, code: e.code });
    } finally {
      releaseBody(req);
    }
  }, () => json(res, 503, { code: 'restarting' })));
  const shutdown = createShutdown({
    server, log: quiet, limits, pending, save: boards.flushAll, open: boards.unsavedBoards, finish: async () => {}, exit: (code) => codes.push(code),
    closeRooms: () => [...boards.rooms.keys()].forEach(boards.closeRoom),
  });
  return new Promise((r) => server.listen(0, '127.0.0.1', () => r({ port: server.address().port, shutdown, codes, server })));
}

let count = 0;
function board(elements = [], session = {}) {
  const id = 'brett' + ++count;
  const b = {
    id, name: 'V', ownerId: 1, linkAccess: null, archived: false, prevRetroId: null, session: { timer: null, voting: null, ...session }, createdAt: new Date(), updatedAt: new Date(),
    elements: new Map(elements.map((e) => [e.id, e])), owners: new Map(), dirty: new Set(), deleted: new Set(), trash: new Map(), metaDirty: false, timer: null, flushing: false,
    epoch: 'x' + count, opSeq: Date.now(), anonDeleted: new Set(), presenterBeat: Date.now(), tableSeen: new Set(), seq: 0, savedSeq: 0, saveFailed: false, lastActive: Date.now(),
    lastVersionAt: Date.now(), reviewLocks: new Set(), sealedReviews: new Set(), hiddenGone: new Set(), keptGone: new Set(),
  };
  boards.cache.set(id, b);
  return b;
}
const person = (id, name, boardRole = 'editor') => {
  const u = { id: String(id), username: name, display_name: name, role: 'user', color: '#123456', boardRole };
  people.set(u.id, u);
  return u;
};
const sticky = (id, o = {}) => ({ id, type: 'sticky', x: 0, y: 0, w: 100, h: 100, text: id, z: 1, author: '', ...o });

// Eine Anfrage. req.destroy() bricht sie ab; done liefert { status, body } oder { broken }
function request(port, method, path, user, body) {
  let req;
  const done = new Promise((resolve) => {
    const data = body ? JSON.stringify(body) : null;
    req = http.request({ host: '127.0.0.1', port, method, path, agent: false, headers: { 'x-user': user.id, ...(data ? { 'content-type': 'application/json', 'content-length': Buffer.byteLength(data) } : {}) } }, (res) => {
      let s = '';
      res.on('data', (c) => (s += c));
      res.on('end', () => resolve({ status: res.statusCode, body: s ? JSON.parse(s) : null }));
      res.on('error', () => resolve({ broken: true }));
    });
    req.on('error', () => resolve({ broken: true }));
    req.end(data);
  });
  return { done, req };
}
// Live-Stream; got sammelt die Nachrichten
async function open(port, b, user, raw) {
  const got = [];
  const req = http.request({ host: '127.0.0.1', port, path: `/api/boards/${b.id}/events?client=${raw}&fields=1&incognito=1`, agent: false, headers: { 'x-user': user.id } }, (res) => {
    let rest = []; // Stücke der angefangenen Nachricht: Eine große kommt in Tausenden an
    res.setEncoding('utf8');
    res.on('data', (c) => {
      const before = rest.length ? rest[rest.length - 1].slice(-1) : '';
      rest.push(c);
      if (!(before + c).includes('\n\n')) return;
      const messages = rest.join('').split('\n\n'), last = messages.pop();
      rest = last ? [last] : [];
      for (const message of messages) {
        const line = message.split('\n').find((l) => l.startsWith('data: '));
        if (line) got.push(JSON.parse(line.slice(6)));
      }
    });
    res.on('error', () => {});
  });
  req.on('error', () => {});
  req.end();
  await until('Begrüßung', () => got.some((m) => m.type === 'hello'));
  return { got, close: () => req.destroy() };
}

(async () => {
  await boards.loadIdSecret();
  const s = await serve();
  const { port } = s;
  const anna = person(2, 'Anna'), ben = person(3, 'Ben');
  const send = (b, user, raw, ops, more = {}) => request(port, 'POST', `/api/boards/${b.id}/ops`, user, { clientId: raw, ops, ...more }).done;

  await require('./overload-cases').live({ port, board, person, sticky, open, request, boards });

  /* ---- Bilder: Die Prüfung gilt für das, was gespeichert würde, auch mit Zeichen, die beim Bereinigen entfallen ---- */
  {
    const b = board([]), src = `data:image/png;base64,${Buffer.from('kein Bild').toString('base64')}`, pic = (o) => ({ id: 'bild', type: 'image', x: 0, y: 0, w: 10, h: 10, z: 1, src, ...o });
    await open(port, b, anna, 'annaFenster1');
    for (const el of [pic(), pic({ type: 'image\u0000' }), pic({ type: 'im\ud800age' })]) {
      const r = await send(b, anna, 'annaFenster1', [{ op: 'upsert', el }, { op: 'upsert', el: sticky('zettel', { text: 'x\u0000y' }) }]);
      assert.ok(!b.elements.has('bild') && r.body.rejected?.[0]?.id === 'bild', JSON.stringify(r));
      assert.strictEqual(b.elements.get('zettel').text, 'xy');
    }
    assert.strictEqual((await send(b, anna, 'annaFenster1', [{ op: 'upsert', el: { ...pic({ src: undefined }), 'src\u0000': src } }])).status, 400, 'im Feldnamen');
    const made = await request(port, 'POST', '/api/boards', anna, { name: 'Import', elements: [pic({ type: 'image\u0000' })] }).done;
    assert.ok(made.status >= 400 || made.body.rejected?.length, `Import: ${JSON.stringify(made)}`);
  }

  /* ---- Bilder: Das Ergebnis gehört zum Inhalt, nicht zur Kennung. Falscher Dateityp und Fund des Virenscanners, in jeder Reihenfolge ---- */
  {
    const scanner = require('../lib/virusscan'), real = { configured: scanner.configured, scanBuffer: scanner.scanBuffer };
    const png = (text) => `data:image/png;base64,${Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.from(text)]).toString('base64')}`;
    const pic = (id, src) => ({ id, type: 'image', x: 0, y: 0, w: 10, h: 10, z: 1, src }), up = (id, src) => ({ op: 'upsert', el: pic(id, src) }), patch = (id, src) => ({ op: 'patch', id, set: { src } });
    const orders = (list) => (list.length < 2 ? [list] : list.flatMap((x, i) => orders(list.filter((_, k) => k !== i)).map((rest) => [x, ...rest])));
    let scans = 0;
    Object.assign(scanner, { configured: () => true, scanBuffer: async (buf) => (scans++, buf.includes('BEFALLEN') ? { clean: false, virus: 'Test' } : { clean: true }) });
    try {
      let round = 0;
      for (const kind of ['Dateityp', 'Fund']) {
        const bad = () => (kind === 'Fund' ? png(`BEFALLEN${++round}`) : `data:image/png;base64,${Buffer.from(`kein Bild ${++round}`).toString('base64')}`);
        const sets = [(x, ok) => [up('B', x), up('A', x), up('A', ok)], (x, ok) => [up('B', x), patch('alt', x), up('alt', ok), up('C', ok)], (x, ok) => [up('A', ok), up('A', x), up('B', ok), up('B', x)]];
        for (const make of sets) {
          for (const order of orders([...make('', '').keys()])) {
            const b = board([pic('alt', png('von früher'))]), x = bad(), ok = png(`gut${round}`), ops = make(x, ok);
            const live = await open(port, b, anna, 'annaFenster1'), n = scans;
            const r = await send(b, anna, 'annaFenster1', order.map((i) => ops[i]));
            assert.ok(r.status === 200 && r.body.rejected.length && ![...b.elements.values()].some((e) => e.src === x), `${kind}, ${order}: ${JSON.stringify(r.body)}`);
            assert.ok(r.body.rejected.every((e) => ops.some((o) => (o.el?.id || o.id) === e.id && (o.el || o.set).src === x)), `${kind}, ${order}: abgelehnt ist nur, wozu ein schlechtes Bild kam`);
            assert.ok(scans - n <= 2, 'gleicher Inhalt nur einmal');
            live.close();
          }
        }
        // Import: auch mit doppelten, fehlenden und ungültigen Kennungen
        const ok = png(`Import ${kind}`), stored = async (elements) => {
          await boards.flushAll(); // Frühere Boards speichern bis zu einer Sekunde später
          fake.saved.clear();
          const r = await request(port, 'POST', '/api/boards', anna, { name: 'Import', elements }).done;
          assert.strictEqual(r.status, 201, JSON.stringify(r));
          return { r, all: [...fake.saved.values()] };
        };
        const x = bad(), list = [pic('B', x), pic('A', x), pic('A', ok), { ...pic('weg', x), id: undefined }, pic('C', ok), { ...pic('weg', ok), id: undefined }, pic('un gültig', x), { id: 'n', type: 'sticky', x: 0, y: 0, w: 10, h: 10, z: 1, text: 'x' }];
        for (let i = 0; i < list.length; i++) {
          const { r, all } = await stored([...list.slice(i), ...list.slice(0, i)]);
          assert.deepStrictEqual(all.map((e) => e.id).sort(), ['A', 'C', 'n'], 'was angenommen ist, bleibt');
          assert.ok(all.every((e) => e.src !== x) && r.body.rejected.length === 4 && r.body.skipped.invalid === 1, JSON.stringify(r.body));
        }
        // Eigene Vorlage: ganz oder gar nicht
        await assert.rejects(require('../lib/templates').create(anna, { name: 'V', elements: [pic('A', ok), pic('A', x), pic('A', ok)] }), { status: 422 });
      }
    } finally {
      Object.assign(scanner, real);
    }
  }

  /* ---- Boardname: Unlesbares wird abgelehnt statt still verworfen ---- */
  {
    const b = board([]), owner = person(1, 'Olga', 'owner');
    for (const name of ['', ' ', '\u200b', '\u0000']) assert.strictEqual((await request(port, 'PATCH', `/api/boards/${b.id}`, owner, { name }).done).status, 400, JSON.stringify(name));
    assert.ok(b.name === 'V' && (await request(port, 'PATCH', `/api/boards/${b.id}`, owner, { name: 'Neu\u200b' }).done).status === 200 && b.name === 'Neu');
  }

  /* ---- „Bearbeitet gerade …“ zeigt nur, wer es auch darf ---- */
  {
    const b = board([sticky('fremd'), sticky('eigen')]), look = person(41, 'Nur Blick', 'viewer'), guest = person(42, 'Beitrag', 'contributor');
    b.owners.set('eigen', '42');
    const seen = (await open(port, b, anna, 'annaFenster1')).got;
    await open(port, b, look, 'blickFenster1');
    await open(port, b, guest, 'gastFenster01');
    await open(port, b, ben, 'benFenster1');
    const signal = async (who, raw, kind, data) => {
      assert.strictEqual((await request(port, 'POST', `/api/boards/${b.id}/signal`, who, { clientId: raw, kind, data }).done).status, 200, `${who.username}: ${kind}`);
      await sleep(120); // Textcursor gehen gesammelt hinaus
      return seen.splice(0).flatMap((m) => (m.type === 'signals' ? m.list : m.type === 'signal' ? [m] : [])).filter((x) => x.kind === kind).map((x) => x.data);
    };
    const about = { editing: (id) => id, busy: (id) => ({ what: 'card', ids: [id] }), caret: (id) => ({ id, field: 'text', pos: 0, end: 0 }) };
    await sleep(100);
    seen.length = 0;
    for (const [kind, of] of Object.entries(about)) {
      assert.deepStrictEqual(await signal(ben, 'benFenster1', kind, of('fremd')), [of('fremd')], `Bearbeiten: ${kind}`);
      assert.deepStrictEqual(await signal(look, 'blickFenster1', kind, of('fremd')), [], `Ansehen: ${kind}`);
      assert.deepStrictEqual(await signal(guest, 'gastFenster01', kind, of('fremd')), [], `Beiträge, fremd: ${kind}`);
      for (const id of ['eigen', 'geradeAngelegt']) assert.deepStrictEqual(await signal(guest, 'gastFenster01', kind, of(id)), [of(id)], `Beiträge, eigen: ${kind}`);
      assert.deepStrictEqual(await signal(look, 'blickFenster1', kind, null), [null], `Ende: ${kind}`);
    }
    assert.deepStrictEqual(await signal(guest, 'gastFenster01', 'busy', { what: 'card', ids: ['eigen', 'fremd'] }), [], 'gemischt');
    for (const odd of [5, 'x', { ids: 'eigen' }, { ids: [{}] }]) assert.deepStrictEqual(await signal(guest, 'gastFenster01', 'busy', odd), [], 'unbrauchbar');
    assert.deepStrictEqual(await signal(look, 'blickFenster1', 'sel', ['fremd']), [['fremd']], 'die Auswahl bleibt sichtbar');
    // Gesperrtes bearbeitet auch mit der Rolle „Bearbeiten“ niemand
    b.elements.set('zu', sticky('zu', { modLock: true }));
    b.elements.set('ebene', sticky('ebene', { layer: 'l_fest' }));
    b.session.layers = [{ id: 'l_fest', name: 'Fest', locked: true }];
    for (const [kind, of] of Object.entries(about)) {
      for (const id of ['zu', 'ebene']) assert.deepStrictEqual(await signal(ben, 'benFenster1', kind, of(id)), [], `gesperrt: ${kind}, ${id}`);
      b.session.moderation = { active: true, by: 'O', byId: '1', facilitators: ['1'], editLock: true };
      assert.deepStrictEqual(await signal(ben, 'benFenster1', kind, of('fremd')), [], `Bearbeiten gesperrt: ${kind}`);
      assert.deepStrictEqual(await signal(ben, 'benFenster1', kind, null), [null], `Ende: ${kind}`);
      b.session.moderation = null;
      assert.deepStrictEqual(await signal(ben, 'benFenster1', kind, of('fremd')), [of('fremd')], `wieder frei: ${kind}`);
    }
  }

  /* ---- Dasselbe Paket noch einmal: einmal ausgeführt ---- */
  {
    const card = (id) => ({ ...sticky(id), type: 'card', title: id });
    const b = board([sticky('n1'), card('k1'), card('k2'), card('k3')]);
    await open(port, b, anna, 'annaFenster1');
    await open(port, b, ben, 'benFenster1');
    await send(b, anna, 'annaFenster1', [{ op: 'voting', voting: { active: true, startedAt: 1700000000000, votesPerUser: 5, kind: 'dots' } }, { op: 'estimation', action: 'start', elId: 'k1', queue: ['k2', 'k3'] }]);
    const ops = [{ op: 'patch', id: 'n1', set: { text: 'von Anna' } }, { op: 'vote', elId: 'n1', delta: 1 }, { op: 'estimation', action: 'next' }];
    const packet = 'paketAnna0001', state = () => [b.session.voting.votes.n1?.['2'] || 0, b.session.estimation.elId, b.elements.get('n1').text];
    const one = await send(b, anna, 'annaFenster1', ops, { packet });
    assert.ok(one.body.ok && !one.body.known);
    assert.deepStrictEqual(state(), [1, 'k2', 'von Anna']);
    await send(b, ben, 'benFenster1', [{ op: 'patch', id: 'n1', set: { text: 'danach von Ben GEHEIM' } }]);
    const two = await send(b, anna, 'annaFenster1', ops, { packet });
    assert.deepStrictEqual(state(), [1, 'k2', 'danach von Ben GEHEIM'], 'Wiederholung ändert nichts und überschreibt nichts');
    assert.deepStrictEqual([two.status, two.body.ok, two.body.known, two.body.seq, two.body.renew], [200, true, true, one.body.seq, true], 'Antwort auf die Wiederholung');
    assert.ok(!/GEHEIM|votes|estimation/.test(JSON.stringify(two.body)), 'keine Inhalte in der Wiederholung');
    // Dieselbe Kennung einer anderen Person ist ein anderes Paket, und niemand erfährt davon
    const other = await send(b, ben, 'benFenster1', [{ op: 'vote', elId: 'n1', delta: 1 }], { packet });
    assert.ok(!other.body.known && b.session.voting.votes.n1['3'] === 1, 'Kennung gilt je Person');
    // Fenster von vor dem Update nennen keine Kennung
    for (let i = 0; i < 2; i++) await send(b, anna, 'annaFenster1', [{ op: 'vote', elId: 'n1', delta: 1 }]);
    assert.strictEqual(state()[0], 3, 'ohne Kennung wie bisher');
    // Nach dem Ende der Verbindung (Rechte entzogen) antwortet auch die Wiederholung nicht mehr
    boards.kickUser(b.id, '2');
    assert.strictEqual((await send(b, anna, 'annaFenster1', ops, { packet })).status, 409, 'Rechte gelten auch für die Wiederholung');
  }

  /* ---- Noch während der Ausführung: Die Wiederholung wartet auf das Ergebnis ---- */
  {
    const uploads = require('../lib/uploads'), real = uploads.checkPending;
    let runs = 0;
    uploads.checkPending = async (todo, verified) => {
      runs++;
      await sleep(150);
      for (const el of todo) verified.add(el.src);
      return [];
    };
    const b = board();
    await open(port, b, anna, 'annaFenster2');
    const ops = [{ op: 'upsert', el: { id: 'bild1', type: 'image', x: 0, y: 0, w: 10, h: 10, src: 'data:image/png;base64,iVBORw0KGgo=' } }, { op: 'sticker', id: 'x' }];
    const both = await Promise.all([send(b, anna, 'annaFenster2', ops, { packet: 'paketAnna0002' }), sleep(40).then(() => send(b, anna, 'annaFenster2', ops, { packet: 'paketAnna0002' }))]);
    assert.deepStrictEqual([runs, both[0].body.ok, both[1].body.known, both[1].body.seq], [1, true, true, both[0].body.seq], 'gleichzeitige Wiederholung');
    uploads.checkPending = real;
    // Vor dem Übernehmen abgelehnt: Dieselbe Kennung darf es noch einmal versuchen
    b.restoring = true;
    const refused = await send(b, anna, 'annaFenster2', [{ op: 'upsert', el: sticky('n9') }], { packet: 'paketAnna0003' });
    b.restoring = false;
    const again = await send(b, anna, 'annaFenster2', [{ op: 'upsert', el: sticky('n9') }], { packet: 'paketAnna0003' });
    assert.ok(refused.status === 409 && again.body.ok && !again.body.known && b.elements.has('n9'), 'abgelehntes Paket ist nicht verbraucht');
  }

  /* ---- Wiederherstellen läuft: Auch Stimmen und Reaktionen gehen nicht auf dem verworfenen Stand unter ---- */
  {
    const b = board([sticky('n1')]);
    await open(port, b, anna, 'annaFenster3');
    b.restoring = true;
    assert.strictEqual((await send(b, anna, 'annaFenster3', [{ op: 'react', id: 'n1', emoji: '👍' }])).status, 409);
    b.restoring = false;
  }

  /* ---- Der Live-Stream meldete das Paket als ausgeführt, die Antwort kam nicht mehr, und der Server startete neu: Noch einmal ausgeführt wird genau, was nicht gespeichert war ---- */
  {
    const table = (...names) => ({ id: 'tab', type: 'table', x: 0, y: 0, w: 90, h: 90, z: 1, rows: names.length, cols: 1, cells: names.map((n) => [n]) });
    const names = (b) => b.elements.get('tab').cells.map((r) => r[0]).join(), before = [sticky('n1'), sticky('weg'), table('alt')];
    const ops = [{ op: 'upsert', el: table('a', 'b') }, { op: 'upsert', el: sticky('neu', { text: 'neu' }) }, { op: 'patch', id: 'weg', set: { text: 'x' } }, { op: 'patch', id: 'n1', set: { text: 'alt' } }, { op: 'comment', action: 'add', id: 'komm9', x: 1, y: 1, text: 'Hallo', key: 'beitrag00009' }];
    let saves = [], packets = 0;
    fake.rows = (sql, params) => (/^UPDATE boards SET name/.test(sql) && params[4] && (saves = JSON.parse(params[4])), null);
    // Das Board nach einem Neustart: was in der Datenbank steht, Kennung und Zähler neu
    const loaded = (elements) => Object.assign(board(elements), { saves: structuredClone(saves) });
    const sent = async (b) => {
      const live = await open(port, b, anna, 'annaFenster3'), packet = `paketAnna01${String(++packets).padStart(2, '0')}`;
      const r = await send(b, anna, 'annaFenster3', ops, { packet });
      assert.ok(r.body.ok, JSON.stringify(r));
      const find = () => live.got.find((m) => m.type === 'took' && (m.packet || m.part) === packet);
      await until('Meldung im Live-Stream', find);
      const took = find();
      assert.ok(took?.stand, 'der Live-Stream nennt den Stand');
      live.close();
      return { packet, done: took.stand };
    };
    const again = async (b, more, runs, what) => {
      await open(port, b, anna, 'annaFenster3');
      const r = await send(b, anna, 'annaFenster3', ops, more);
      assert.deepStrictEqual([r.status, !!r.body.known, b.elements.get('n1').text === 'alt', b.elements.has('neu'), names(b)], [200, !runs, runs, runs, runs ? 'a,b' : 'a,dazu,b'], what);
      return r;
    };
    const later = () => [sticky('n1'), table('a', 'dazu', 'b')]; // Andere haben seither etwas geändert, und zwei Notizen sind gelöscht
    const one = board(before), first = await sent(one);
    // Absturz vor dem Speichern: Die neue Notiz muss kommen
    await again(loaded(before), first, true, 'nicht gespeichert');
    // Danach laufen neue Änderungen über dieselbe Nummer hinaus und werden gespeichert: Mit dem Paket hat das nichts zu tun
    const two = loaded(before);
    Object.assign(two, { seq: 50, metaDirty: true });
    await boards.flushBoard(two.id);
    assert.deepStrictEqual(saves, [[two.epoch, 50]]);
    await again(loaded(before), first, true, 'eine höhere Nummer eines späteren Laufs zählt nicht');
    // Nur einzeln gespeichert: Etwas davon kann fehlen
    const three = board(before), third = await sent(three), tx = db.tx;
    saves = [];
    db.tx = async () => { throw new Error('gesammelt nicht möglich'); };
    await boards.flushBoard(three.id);
    db.tx = tx;
    assert.ok(three.savedSeq >= third.done.seq && !saves.length, 'einzeln gespeichert zählt nicht als sicher');
    await again(loaded(before), third, true, 'einzeln gespeichert');
    // Gespeichert: nicht noch einmal, auch wenn das Board seither oft neu geladen wurde
    const four = board(before), fourth = await sent(four);
    await boards.flushBoard(four.id);
    assert.ok(saves.length === 1 && saves[0][0] === four.epoch && saves[0][1] >= fourth.done.seq, JSON.stringify(saves));
    for (let i = 0; i < 3; i++) {
      const next = loaded(later()), seq = next.opSeq;
      const r = await again(next, fourth, false, 'gespeichert');
      assert.deepStrictEqual([r.body.renew, r.body.gone, r.body.seq >= seq, next.elements.get('komm9').thread.length], [true, ['weg'], true, 1], 'der Browser holt sich den Stand, der Kommentar kommt an');
      await again(next, fourth, false, 'und noch einmal');
      assert.strictEqual(next.elements.get('komm9').thread.length, 1, 'der Kommentar nur einmal');
      next.metaDirty = true;
      await boards.flushBoard(next.id);
    }
    assert.ok(saves.length === 4 && saves[0][0] === four.epoch, 'frühere Läufe bleiben bekannt');
    // Zu weit, erfunden oder unbrauchbar: ausführen wie ohne Angabe
    for (const done of [{ ...fourth.done, seq: saves[0][1] + 1 }, { epoch: 'fremd', seq: 1 }, { ...fourth.done, seq: 0 }, { epoch: fourth.done.epoch }, { epoch: [four.epoch], seq: 1 }, true, 'x', [], null, undefined]) await again(loaded(later()), { packet: fourth.packet, done }, true, JSON.stringify(done));
    // Ohne Neustart weiß es der Server ohnehin, und ohne Kennung zählt die Angabe nicht
    await again(loaded(later()), { done: fourth.done }, true, 'ohne Kennung');
    // Etwas daraus abgelehnt, die Antwort verloren: Nach dem Neustart weiß der Server es nicht mehr. Er nennt darum keinen Stand, führt noch einmal aus und sagt es dabei.
    const cell = (o) => ({ op: 'tpatch', id: 'tab', cells: [[0, 0, 'x']], ...o }), image = { op: 'upsert', el: { id: 'bild', type: 'image', x: 0, y: 0, w: 10, h: 10, src: `data:image/png;base64,${Buffer.from('kein Bild').toString('base64')}` } };
    const cases = {
      Bild: [(b) => [cell({ sb: b.opSeq }), image], (r) => r.rejected?.[0]?.id === 'bild'],
      Tabelle: [(b) => [{ op: 'upsert', el: sticky('neu') }, cell({ sb: b.opSeq - 5 })], (r) => r.blocked === 'tableChanged'],
      Danach: [(b) => [cell({ sb: b.opSeq }), { op: 'react', id: 'n1', emoji: '👍' }], (r) => r.ok && !r.known],
    };
    for (const [what, [make, told]] of Object.entries(cases)) {
      const b = board(before), packet = `paketAnna02${what}`;
      b.structFrom = b.opSeq;
      const live = await open(port, b, anna, 'annaFenster3'), list = make(b), first = await send(b, anna, 'annaFenster3', list, { packet });
      assert.ok(told(first.body), `${what}: ${JSON.stringify(first.body)}`);
      const find = () => live.got.find((m) => m.type === 'took' && (m.packet || m.part) === packet);
      await until('Meldung im Live-Stream', find);
      await boards.flushBoard(b.id);
      const next = loaded([...b.elements.values()]), { stand } = find();
      next.structFrom = next.opSeq;
      const hello = (await open(port, b, anna, 'annaFenster3')).got.find((m) => m.type === 'hello');
      assert.deepStrictEqual([stand, hello.stands], [undefined, {}], `${what}: kein Stand`);
      await open(port, next, anna, 'annaFenster3');
      const r = await send(next, anna, 'annaFenster3', list, { packet, done: stand });
      assert.ok(told(r.body) && !r.body.known, `${what}, nach dem Neustart: ${JSON.stringify(r.body)}`);
    }
    fake.rows = NONE;
  }

  /* ---- Kommentar scheitert, der Rest des Pakets ist übernommen ---- */
  {
    const real = notify.boardPeople;
    let fails = 1;
    notify.boardPeople = async () => {
      if (fails-- > 0) throw new Error('Datenbank weg');
      return [];
    };
    const b = board([sticky('n1')]);
    await open(port, b, anna, 'annaFenster4');
    const comment = { op: 'comment', action: 'add', id: 'komm1', x: 1, y: 1, text: 'Hallo', key: 'beitrag00001' };
    const one = await send(b, anna, 'annaFenster4', [{ op: 'patch', id: 'n1', set: { text: 'neu' } }, comment], { packet: 'paketAnna0004' });
    assert.deepStrictEqual([one.status, one.body.again, one.body.revert, b.elements.get('n1').text], [200, ['beitrag00001'], undefined, 'neu'], 'nur der Kommentar kommt noch einmal');
    // Auch wenn das Gedächtnis für Pakete leer ist (Neustart), entsteht kein doppelter Beitrag
    for (const packet of ['paketAnna0005', 'paketAnna0006']) assert.ok((await send(b, anna, 'annaFenster4', [comment], { packet })).body.ok);
    const thread = b.elements.get('komm1').thread;
    assert.ok(thread.length === 1 && !thread[0].id.includes('beitrag'), 'ein Beitrag, seine Kennung verrät die des Browsers nicht');
    // Ein altes Fenster ohne Kennung erfährt den Fehler
    fails = 1;
    const old = await send(b, anna, 'annaFenster4', [{ op: 'comment', action: 'add', id: 'komm2', x: 1, y: 1, text: 'Hallo' }]);
    assert.ok(old.status === 200 && old.body.error && old.body.revert[0].id === 'komm2', 'altes Fenster');
    notify.boardPeople = async () => [];
    // Abgelehntes wird mit seiner Kennung genannt, auch wenn das Paket noch einmal kommt
    const long = { op: 'comment', action: 'add', id: 'komm3', x: 1, y: 1, text: 'x'.repeat(5001), key: 'beitrag00003', whole: true };
    for (const round of [1, 2]) {
      const r = await send(b, anna, 'annaFenster4', [{ ...comment, text: 'Danach', key: 'beitrag00002' }, long], { packet: 'paketAnna0007' });
      assert.deepStrictEqual([r.status, r.body.refusedComments, r.body.again, !!r.body.error], [200, ['beitrag00003'], undefined, true], `abgelehnter Beitrag, Durchgang ${round}`);
    }
    assert.ok(!b.elements.has('komm3') && b.elements.get('komm1').thread.length === 2);
    // Fenster von vor dieser Fassung verlören den ganzen Text: Für sie wird gekürzt, aber mit Hinweis
    const { whole, ...older } = long;
    const r = await send(b, anna, 'annaFenster4', [{ ...older, key: 'beitrag00004' }]);
    assert.ok(!r.body.refusedComments && r.body.error && b.elements.get('komm3').thread[0].text.length === 5000, 'altes Fenster: gekürzt mit Hinweis');
    notify.boardPeople = real;
  }

  /* ---- Letztes Paket nach der Abmeldung ---- */
  {
    const b = board([sticky('n1')]);
    const patch = (text) => [{ op: 'patch', id: 'n1', set: { text } }];
    const leave = async (raw) => {
      const w = await open(port, b, anna, raw);
      w.close();
      await until('abgemeldet', () => !boards.isConnected(b.id, '2'));
    };
    await leave('annaFenster5');
    assert.ok((await send(b, anna, 'annaFenster5', patch('beim Schließen'))).body.ok && b.elements.get('n1').text === 'beim Schließen', 'kurz nach der Abmeldung');
    assert.strictEqual((await send(b, anna, 'annaFensterX', patch('fremd'))).body.code, 'not_connected', 'nur dieselbe Verbindung');
    anna.boardRole = 'viewer';
    assert.strictEqual((await send(b, anna, 'annaFenster5', patch('ohne Recht'))).status, 409, 'Rolle inzwischen geändert');
    anna.boardRole = 'editor';
    boards.kickUser(b.id, '2');
    assert.strictEqual((await send(b, anna, 'annaFenster5', patch('nach dem Entzug'))).status, 409, 'Zugriff entzogen');
    assert.strictEqual(b.elements.get('n1').text, 'beim Schließen');
  }

  /* ---- Rückgängig nach einem Neustart: Ticket, Autorschaft und Reaktionen kommen aus der Aufbewahrung zurück ---- */
  {
    const b = board();
    b.keptGone = new Set(['k1', 'k2']);
    const kept = (id) => ({ ...sticky(id), type: 'card', title: id, author: 'Cem', ext: { c: '1', id: 'T-' + id, updated: '1', hash: 'h' }, reactions: { '👍': { 9: 'Cem' } } });
    fake.rows = (sql) => (/FROM deleted_elements/.test(sql) ? [{ id: 'k1', data: kept('k1'), owner_id: null, concealed: false }, { id: 'k2', data: kept('k2'), owner_id: null, concealed: true }] : null);
    await open(port, b, anna, 'annaFenster6');
    await send(b, anna, 'annaFenster6', ['k1', 'k2'].map((id) => ({ op: 'upsert', el: { ...sticky(id), type: 'card', title: id } })));
    fake.rows = NONE;
    const [k1, k2] = ['k1', 'k2'].map((id) => b.elements.get(id));
    assert.deepStrictEqual([k1.ext?.id, k1.author, !!k1.reactions], ['T-k1', 'Cem', true], 'aus der Aufbewahrung ergänzt');
    assert.ok(!k2?.ext && k2?.author !== 'Cem', 'zu verborgen Gelöschtem erfährt niemand etwas');
  }

  /* ---- Long-Polling: Wer geht, ist nach Sekunden weg, nicht nach Minuten ---- */
  {
    const b = board([sticky('n1')]), quietBoard = board();
    const a = await open(port, b, anna, 'annaFenster7');
    const join = (on, raw) => request(port, 'GET', `/api/boards/${on.id}/events?client=${raw}&transport=poll&incognito=1`, ben).done;
    const poll = (on, raw) => request(port, 'GET', `/api/boards/${on.id}/poll?client=${raw}`, ben);
    await join(b, 'benFenster2');
    await join(b, 'benFenster3'); // holt nur die Begrüßung
    await join(quietBoard, 'benFenster4');
    let p = poll(b, 'benFenster2');
    await sleep(60);
    await send(b, anna, 'annaFenster7', [{ op: 'patch', id: 'n1', set: { text: 'y' } }]);
    assert.ok((await p.done).body.messages.length, 'Nachricht abgeholt'); // danach fragt dieses Fenster nicht mehr
    // Abgerissen, bevor die Rechteprüfung fertig ist
    const slow = auth.requireUser;
    auth.requireUser = async (req) => (await sleep(80), slow(req));
    p = poll(quietBoard, 'benFenster4');
    await sleep(30);
    p.req.destroy();
    await p.done;
    auth.requireUser = slow;
    // Wer weiter abfragt, bleibt
    await join(b, 'benFenster5');
    let stay = true;
    const loop = (async () => {
      while (stay) await poll(b, 'benFenster5').done;
    })();
    const ms = await until('beide weg', () => boards.connectionsOf(b.id, '3') === 1 && boards.connectionsOf(quietBoard.id, '3') === 0, 14000);
    assert.ok(ms > 3000, 'nicht zu früh');
    await sleep(1500);
    assert.strictEqual(boards.connectionsOf(b.id, '3'), 1, 'wer weiter abfragt, bleibt');
    assert.strictEqual(a.got.filter((m) => m.type === 'leave').length, 2, 'die anderen erfahren es');
    stay = false;
    boards.kickUser(b.id, '3');
    await loop;
  }

  /* ---- Verspätete Abfrage der vorigen Verbindung: bekommt nichts, was der neuen gehört ---- */
  {
    const b = board([sticky('n1')]), a = await open(port, b, anna, 'annaFenster9');
    const join = async () => (await request(port, 'GET', `/api/boards/${b.id}/events?client=benFenster6&transport=poll&incognito=1`, ben).done).body.channel;
    const poll = async (channel) => (await request(port, 'GET', `/api/boards/${b.id}/poll?client=benFenster6${channel ? `&channel=${channel}` : ''}`, ben).done);
    const old = await join(), now = await join();
    assert.ok(old && now && old !== now, 'je Verbindung eine Kennung');
    const say = (text) => send(b, anna, 'annaFenster9', [{ op: 'patch', id: 'n1', set: { text } }]);
    await say('eins');
    assert.strictEqual((await poll(old)).status, 410, 'die vorige Schleife ist zu Ende');
    assert.ok(JSON.stringify((await poll(now)).body.messages).includes('eins'), 'die Nachricht wartet auf die neue');
    await say('zwei');
    assert.ok(JSON.stringify((await poll()).body.messages).includes('zwei'), 'Fenster von vor 4.55.2 nennen keine Kennung');
    // Auch die letzten Nachrichten einer beendeten Verbindung gehören nur ihr
    boards.kickUser(b.id, '3');
    assert.strictEqual((await poll(old)).status, 410);
    assert.ok(JSON.stringify((await poll(now)).body.messages).includes('reload'), 'der Grund der Trennung kommt an');
    assert.ok(!JSON.stringify(a.got).includes(now), 'andere erfahren die Kennung nicht');
  }

  /* ---- Recht endet, während ein Paket noch geprüft wird und die Person schon gegangen ist ---- */
  {
    const uploads = require('../lib/uploads'), real = { check: uploads.checkPending, people: notify.boardPeople };
    const image = (id) => [{ op: 'upsert', el: { id, type: 'image', x: 0, y: 0, w: 10, h: 10, src: 'data:image/png;base64,iVBORw0KGgo=' } }];
    let go = null;
    const gate = () => new Promise((r) => (go = r));
    uploads.checkPending = async (todo, verified) => {
      await gate();
      for (const el of todo) verified.add(el.src);
      return [];
    };
    const gone = (b, uid) => until('gegangen', () => !boards.isConnected(b.id, uid));
    // poll: steht nach dem Gehen nirgends mehr. Stream, 5 Sekunden später: ebenso. kommt: Gegenprobe ohne Entzug
    for (const [what, wait, kick] of [['Long-Polling', 0, true], ['Stream', 5300, true], ['Stream, gleich', 0, true], ['ohne Entzug', 5300, false]]) {
      go = null;
      const b = board();
      let leave;
      if (what === 'Long-Polling') {
        await request(port, 'GET', `/api/boards/${b.id}/events?client=annaFensterA&transport=poll&incognito=1`, anna).done;
        leave = () => boards.client(b.id, boards.connId(b.id, '2', 'annaFensterA')).res.end();
      } else leave = (await open(port, b, anna, 'annaFensterA')).close;
      const answer = send(b, anna, 'annaFensterA', image('spaet'), { packet: 'paketAnna0' + wait + kick + what.length });
      await until('Prüfung läuft', () => go);
      leave();
      await gone(b, '2');
      await sleep(wait);
      if (kick) boards.kickUser(b.id, '2');
      go();
      assert.deepStrictEqual([(await answer).status, b.elements.has('spaet')], kick ? [409, false] : [200, true], what);
    }
    // Ebenso ein Kommentar, der noch auf die Datenbank wartet
    const b = board();
    await open(port, b, anna, 'annaFensterB');
    go = null;
    notify.boardPeople = async () => (await gate(), []);
    const comment = send(b, anna, 'annaFensterB', [{ op: 'comment', action: 'add', id: 'komm3', x: 1, y: 1, text: 'Hallo', key: 'beitrag00003' }], { packet: 'paketAnna0009' });
    await until('Kommentar wartet', () => go);
    boards.kickUser(b.id, '2');
    go();
    await comment;
    assert.ok(!b.elements.has('komm3'), 'Kommentar nach dem Entzug');
    uploads.checkPending = real.check;
    notify.boardPeople = real.people;
  }

  /* ---- Ein großes Paket über eine langsame Leitung kommt an ---- */
  {
    const b = board(), was = BODY_LIMITS.bodyMs;
    await open(port, b, anna, 'annaFensterC');
    BODY_LIMITS.bodyMs = 150;
    const data = JSON.stringify({ clientId: 'annaFensterC', ops: [{ op: 'upsert', el: sticky('langsam') }] });
    const status = await new Promise((resolve) => {
      const req = http.request({ host: '127.0.0.1', port, method: 'POST', path: `/api/boards/${b.id}/ops`, agent: false, headers: { 'x-user': '2', 'content-type': 'application/json', 'content-length': data.length } }, (res) => {
        res.resume();
        resolve(res.statusCode);
      });
      req.on('error', () => resolve('abgebrochen'));
      req.write(data.slice(0, 20));
      setTimeout(() => req.end(data.slice(20)), 500);
    });
    BODY_LIMITS.bodyMs = was;
    assert.deepStrictEqual([status, b.elements.has('langsam')], [200, true]);
  }

  /* ---- Große Pakete: Auch das größte kommt beim Mindesttempo vor der äußersten Grenze an, je Person nur wenige zugleich, Kleines geht immer ---- */
  {
    const { MAX_BODY } = require('../lib/http'), server = require('fs').readFileSync(require('path').join(__dirname, '../server.js'), 'utf8');
    assert.ok(BODY_LIMITS.bodyMs + MAX_BODY / BODY_LIMITS.opsBytesPerSecond * 1000 < BODY_LIMITS.requestMs && server.includes('server.requestTimeout = BODY_LIMITS.requestMs;'), 'größtes Paket über die langsamste Leitung');
    const b = board();
    await open(port, b, anna, 'annaFensterD');
    await open(port, b, ben, 'benFensterD');
    // Kündigt so viele Bytes an oder (length null) schickt sie stückweise ohne Ankündigung, und bleibt dann stehen
    const upload = (user, length) => {
      const x = { status: null };
      x.req = http.request({ host: '127.0.0.1', port, method: 'POST', path: `/api/boards/${b.id}/ops`, agent: false, headers: { 'x-user': user.id, 'content-type': 'application/json', ...(length ? { 'content-length': length } : { 'transfer-encoding': 'chunked' }) } }, (res) => {
        res.resume();
        x.status = res.statusCode;
      });
      x.req.on('error', () => {});
      x.req.write(length ? '{' : Buffer.alloc(5 * 1024 * 1024, 32));
      return x;
    };
    const first = [1, 2, 3, 4].map(() => upload(anna, 5 * 1024 * 1024));
    await sleep(150);
    const more = [upload(anna, 5 * 1024 * 1024), upload(anna, null)];
    await until('kein Platz mehr', () => more.every((x) => x.status));
    assert.deepStrictEqual([more.map((x) => x.status), first.map((x) => x.status)], [[429, 429], [null, null, null, null]]);
    assert.strictEqual((await send(b, anna, 'annaFensterD', [{ op: 'upsert', el: sticky('klein') }])).status, 200, 'Kleines geht immer');
    const other = upload(ben, 5 * 1024 * 1024);
    await sleep(100);
    assert.strictEqual(other.status, null, 'andere haben eigene Plätze');
    for (const x of [...first, ...more, other]) x.req.destroy();
    await sleep(100);
    assert.strictEqual((await send(b, anna, 'annaFensterD', [{ op: 'upsert', el: sticky('gross') }], { fill: 'x'.repeat(5 * 1024 * 1024) })).status, 200, 'danach ist wieder Platz');
  }

  /* ---- Vorrechte ruhen: Getrennt wird nur, wo die Rolle nicht mehr stimmt ---- */
  {
    const settings = require('../lib/settings'), was = settings.get, chief = { ...person(4, 'Cem', 'owner'), role: 'admin', status: 'active', totp_enabled: false };
    const own = board(), foreign = board();
    fake.rows = (sql, p) => {
      if (/^SELECT \* FROM users WHERE id/.test(sql)) return [chief];
      return /FROM boards b LEFT JOIN guest_links/.test(sql) ? [{ id: p[0], owner_id: p[0] === own.id ? 4 : 1, link_access: 'private' }] : null;
    };
    const [a, c] = [await open(port, own, chief, 'cemFenster1'), await open(port, foreign, chief, 'cemFenster2')], told = (x) => x.got.some((m) => m.type === 'reload');
    const rule = async (on) => {
      const now = await was();
      settings.get = async () => ({ ...now, security: { ...now.security, requireMfaAdmins: on } });
      await boards.kickOutdated('4');
      await sleep(60);
      return [told(a), told(c), boards.isConnected(own.id, '4'), boards.isConnected(foreign.id, '4')];
    };
    try {
      assert.deepStrictEqual(await rule(false), [false, false, true, true], 'nichts geändert');
      assert.deepStrictEqual(await rule(true), [false, true, true, false], 'eigenes Board bleibt offen, das fremde nicht');
      assert.ok(a.got.some((m) => m.type === 'synced'), 'Kopien aus anderen Boards holt es neu');
    } finally {
      settings.get = was;
      fake.rows = NONE;
    }
  }

  /* ---- Export unter Aufbewahrung: nur mit gespeichertem Stand; was die Datenbank endgültig ablehnt, wird genannt ---- */
  {
    const { saved } = require('../lib/legal-export'), b = board([sticky('neu')]), was = [db.tx, db.query];
    const failing = (e) => {
      b.dirty.add('neu');
      db.tx = async () => {
        throw e;
      };
      db.query = async (sql, ...a) => {
        if (/INTO elements/.test(sql)) throw e;
        return was[1](sql, ...a);
      };
    };
    try {
      failing(new Error('Verbindung weg'));
      await assert.rejects(saved(b.id), (e) => e.status === 503);
      failing(Object.assign(new Error('ungültig'), { code: '22P05' }));
      assert.deepStrictEqual(await saved(b.id), ['neu'], 'endgültig abgelehnt');
    } finally {
      [db.tx, db.query] = was;
      b.removed = true;
      boards.cache.delete(b.id);
    }
    assert.deepStrictEqual(await saved(b.id), [], 'nicht geladen');
  }

  /* ---- Gedächtnis der Pakete: begrenzt ---- */
  {
    const others = opsSeen.size().entries;
    for (let i = 0; i < 500; i++) opsSeen.begin('brettX', '1', 'p' + i).done(opsSeen.noteOf({ seq: i, gone: ['a'] }));
    assert.ok(!opsSeen.find('brettX', '1', 'p0') && opsSeen.find('brettX', '1', 'p499').note.seq === 499, 'die neuesten bleiben');
    assert.ok(opsSeen.size().entries <= opsSeen.PER_PERSON + others);
    assert.deepStrictEqual([{ refused: 2 }, { blocked: 'x' }, {}].map((x) => opsSeen.noteOf({ seq: 1, ...x }).refused), [true, true, false], 'Ablehnung bleibt gemerkt');
    const open2 = Array.from({ length: 300 }, (_, i) => opsSeen.begin('brettY', '1', 'q' + i));
    assert.ok(open2.includes(null) && open2[0], 'laufende sind je Person begrenzt');
    open2.forEach((x) => x?.failed());
    assert.ok(!opsSeen.find('brettY', '1', 'q0'), 'gescheiterte geben den Platz frei');
    // Kennungen beliebiger Länge oder Zahl: Niemand verdrängt damit die Einträge anderer
    opsSeen.begin('brettZ', '2', 'behalten').done(opsSeen.noteOf({ seq: 7 }));
    const before = opsSeen.size().chars;
    for (const gone of [Array.from({ length: 5000 }, () => 'x'.repeat(5000)), Array.from({ length: 5000 }, (_, i) => 'k'.repeat(50) + i)]) {
      for (let i = 0; i < 200; i++) opsSeen.begin('brettZ', '1', 'viel' + gone[0].length + i).done(opsSeen.noteOf({ seq: i, gone, again: ['beitrag'] }));
    }
    assert.ok(opsSeen.size().chars - before < 300 * 1024, `je Person begrenzt: ${opsSeen.size().chars - before}`);
    assert.strictEqual(opsSeen.find('brettZ', '2', 'behalten')?.note.seq, 7, 'andere behalten ihre Einträge');
    const cut = opsSeen.find('brettZ', '1', 'viel5000199') || opsSeen.find('brettZ', '1', 'viel51199');
    assert.ok(cut.note.renew && cut.note.again.join() === 'beitrag', 'gekürzt: Der Browser holt den gültigen Stand');
    // Viele eigene Boards mit winzigen Einträgen: Es weichen die eigenen, nicht die größeren anderer
    const some = Array.from({ length: 20 }, (_, i) => 'k'.repeat(40) + i), alive = () => Array.from({ length: 30 }, (_, u) => Array.from({ length: 20 }, (_x, i) => !!opsSeen.find('brettW', 'w' + u, 'p' + i))).flat().filter(Boolean).length;
    for (let u = 0; u < 30; u++) for (let i = 0; i < 20; i++) opsSeen.begin('brettW', 'w' + u, 'p' + i).done(opsSeen.noteOf({ seq: i, gone: some }));
    for (let k = 0; k < 250; k++) for (let i = 0; i < 100; i++) opsSeen.begin('eigen' + k, 'viele', 'p' + i).done(opsSeen.noteOf({ seq: i }));
    assert.deepStrictEqual([alive(), opsSeen.size().entries <= 20001, !!opsSeen.find('eigen249', 'viele', 'p99')], [600, true, true], 'auch über viele Boards');
    // Insgesamt voll: Es weicht, wer am meisten belegt
    const half = Array.from({ length: 400 }, (_, i) => 'k'.repeat(60) + i);
    for (let u = 0; u < 120; u++) for (let i = 0; i < 8; i++) opsSeen.begin('brettV', 'v' + u, 'p' + i).done(opsSeen.noteOf({ seq: i, gone: half }));
    assert.ok(opsSeen.size().chars <= 16 * 1024 * 1024 && opsSeen.find('brettZ', '2', 'behalten'), 'Obergrenze für alle');
  }

  /* ---- Beenden: Jede Antwort ist ein Fehler, oder der Inhalt steht in der Datenbank ---- */
  {
    const uploads = require('../lib/uploads'), real = uploads.checkPending;
    uploads.checkPending = async (todo, verified) => {
      await sleep(150);
      for (const el of todo) verified.add(el.src);
      return [];
    };
    const b = board();
    await open(port, b, anna, 'annaFenster8');
    fake.delay = 20;
    fake.saved.clear();
    const image = send(b, anna, 'annaFenster8', [{ op: 'upsert', el: { id: 'spaet1', type: 'image', x: 0, y: 0, w: 10, h: 10, src: 'data:image/png;base64,iVBORw0KGgo=' } }]);
    await sleep(60);
    const version = request(port, 'POST', `/api/boards/${b.id}/versions`, anna, { label: 'x' });
    boards.setElements(b, [sticky('hintergrund')]);
    await sleep(5);
    const ended = s.shutdown.stop();
    const late = request(port, 'POST', `/api/boards/${b.id}/ops`, anna, { clientId: 'annaFenster8', ops: [{ op: 'upsert', el: sticky('zuSpaet') }] }).done;
    const answer = await image;
    await ended;
    assert.ok(!answer.body?.ok || fake.saved.has('spaet1'), 'bestätigt, aber nicht gespeichert');
    assert.ok(fake.saved.has('hintergrund') && !b.dirty.size, 'Offenes ist gespeichert');
    assert.ok((await late).broken || (await late).status === 503, 'neue Anfragen nimmt er nicht mehr an');
    await version.done;
    assert.deepStrictEqual(s.codes, [0]);
    fake.delay = 0;
    uploads.checkPending = real;
  }
  // Die Datenbank ist kurz weg: Das Beenden versucht es erneut. Bleibt sie weg oder hängt etwas, endet es trotzdem, und das Ergebnis sagt es.
  {
    const limits = { requestsMs: 200, saveMs: 1500, totalMs: 2000 };
    let x = await serve(limits), b = board();
    boards.setElements(b, [sticky('nachgeholt')]);
    fake.fail = true;
    setTimeout(() => (fake.fail = false), 300);
    await x.shutdown.stop();
    assert.ok(fake.saved.has('nachgeholt') && x.codes[0] === 0, 'zweiter Versuch');
    x = await serve(limits);
    b = board();
    boards.setElements(b, [sticky('verloren')]);
    fake.delay = 60000;
    let from = Date.now();
    await x.shutdown.stop();
    assert.ok(Date.now() - from < 2500 && x.codes[0] === 1, 'hängende Datenbank');
    fake.delay = 0;
    // Eine Anfrage, die nie fertig wird, hält ebenfalls nichts auf
    x = await serve(limits);
    boards.cache.clear();
    x.server.removeAllListeners('request');
    x.server.on('request', (req, res) => x.shutdown.guard(req, res, () => new Promise(() => {}), () => res.end()));
    const hung = request(x.port, 'POST', '/x', anna, { a: 1 }).done;
    await sleep(50);
    from = Date.now();
    await x.shutdown.stop();
    assert.ok(Date.now() - from < 1500 && (await hung).broken && x.codes[0] === 0, 'hängende Anfrage');
    // Eine Kopie im Hintergrund, deren Anfrage schon beantwortet ist: Das Beenden wartet auf sie, aber nicht länger als auf Anfragen
    const jobs = require('../lib/copy-jobs');
    let finish, finished = false;
    const job = jobs.start(anna, 'ordner', () => new Promise((r) => (finish = r)).then(() => ((finished = true), { copied: 1 })));
    x = await serve(limits, jobs.running);
    setTimeout(finish, 100);
    await x.shutdown.stop();
    assert.ok(finished && jobs.running() === 0 && x.codes[0] === 0, 'laufende Kopie');
    await job;
    jobs.start(ben, 'ordner', () => new Promise(() => {}));
    x = await serve(limits, jobs.running);
    from = Date.now();
    await x.shutdown.stop();
    assert.ok(Date.now() - from >= 190 && Date.now() - from < 1500 && x.codes[0] === 0, 'hängende Kopie');
  }

  /* ---------------- E-Mails im Namen von Personen ---------------- */
  {
    const settings = require('../lib/settings'), webhooks = require('../lib/webhooks'), nodemailer = require('nodemailer'), { settle } = require('../lib/outbox');
    const smtp = { host: 'mail.test', port: 587, security: 'starttls', user: 'versand', pass: 'gespeichert', from: 'board@mail.test', rejectUnauthorized: true };
    const values = { general: { siteName: 'Tafel', baseUrl: 'https://tafel.test' }, collab: { mentionEmails: true }, smtp }, sent = [], hooked = [];
    settings.get = async () => values;
    settings.mailConfigured = async () => true;
    nodemailer.createTransport = (o) => ({ sendMail: async (m) => (sent.push({ ...m, transport: o }), { messageId: 'x' }) });
    webhooks.forTeam = (team, event, say) => hooked.push(require('../lib/i18n').run('de', say));
    const x = await serve(), b = board();
    const chef = person(71, 'Chefin Clara', 'owner');
    const all = [{ id: 71, email: 'clara@mail.test', locale: 'de', notify_email: true }, { id: 72, email: 'ohne@mail.test', locale: 'de', notify_email: false },
      { id: 73, email: 'english@mail.test', locale: 'en', notify_email: true }, { id: 74, email: 'besuch@mail.test', locale: 'de', notify_email: true }];
    fake.rows = (sql, p) => (/^SELECT DISTINCT u\.id, u\.username/.test(sql) ? all.filter((u) => u.id !== 74 || p[2] !== false).map((u) => ({ ...u, username: 'p' + u.id, role: 'user' }))
      : /^SELECT email, locale.* FROM users/.test(sql) ? all.filter((u) => p[0].map(String).includes(String(u.id))) : null);
    const post = (who, at, lines, o = { email: true }) => request(x.port, 'POST', `/api/boards/${at.id}/summary`, who, { lines, ...o }).done;
    let r = await post(chef, b, ['## Themen', '  - Board öffnen\u202e\n\u0000Zeile', 'Abbrechen', '\u200b', { a: 1 }]);
    await settle(2000);
    assert.deepStrictEqual([r.status, sent.map((m) => m.to.address).sort()], [200, ['clara@mail.test', 'english@mail.test']], 'weder wer E-Mails abgeschaltet hat noch wer nur zu Besuch war');
    assert.strictEqual(r.body.mailed, 3, 'die Zahl verrät nicht, dass jemand abgeschaltet hat');
    assert.ok(sent.every((m) => m.text.includes('Chefin Clara') && m.html.includes('Chefin Clara')), 'die Mail nennt, wer sie verschickt');
    const english = sent.find((m) => m.to.address === 'english@mail.test').text;
    assert.ok(english.includes('sent this summary') && english.includes('\n  - Board öffnen Zeile\nAbbrechen\n') && !english.includes('[object'), `Texte des Boards bleiben, wie sie sind: ${english}`);
    // Große Retros gehen ganz hinaus, auch lange Beiträge. Was darüber liegt, wird mit Meldung abgelehnt statt gekürzt.
    sent.length = 0;
    const big = [...Array.from({ length: 400 }, () => '  - ' + 'x'.repeat(140)), '- ' + 'y'.repeat(5000), '## Maßnahmen', '- [ ] Letzte Maßnahme'];
    assert.strictEqual((await post(chef, b, big)).status, 200);
    await settle(2000);
    assert.ok(sent.length === 2 && sent.every((m) => m.text.includes('- [ ] Letzte Maßnahme') && m.text.includes('y'.repeat(5000)) && m.text.split('x'.repeat(140)).length === 401), 'nichts fehlt');
    sent.length = 0;
    const other = board();
    for (const [at, long] of [[b, Array.from({ length: 501 }, () => 'x')], [other, ['x'.repeat(100001)]]]) {
      r = await post(chef, at, long);
      assert.ok(r.status === 413 && /zu lang/.test(r.body.error), JSON.stringify(r));
    }
    assert.strictEqual((await post(chef, other, ['x'.repeat(100001)], { webhook: true })).status, 413);
    await settle(2000);
    assert.deepStrictEqual([sent.length, hooked.length], [0, 0]);
    assert.strictEqual((await post(chef, b, ['\u200b', ' '])).status, 400, 'nur Unsichtbares');
    // Von der Administration abgeschaltet: keine E-Mail, der Kanal des Teams bleibt
    values.collab.mentionEmails = false;
    sent.length = 0;
    const quietBoard = board();
    assert.strictEqual((await post(chef, quietBoard, ['x'])).status, 403);
    const access = boards.access;
    boards.access = async (...a) => { const got = await access(...a); return { ...got, board: { ...got.board, team_id: 5, team_member: true } }; };
    r = await post(chef, quietBoard, ['x'], { webhook: true });
    boards.access = access;
    assert.ok(r.status === 200 && !sent.length && hooked.length === 1 && hooked[0].text === 'Verschickt von Chefin Clara:\nx', JSON.stringify(hooked));
    values.collab.mentionEmails = true;
    // Je Person begrenzt, auch über viele Boards. Andere betrifft das nicht.
    const codes = [], viel = person(76, 'Emil', 'owner');
    for (let i = 0; i < 11; i++) codes.push((await post(viel, board(), ['x'])).status);
    assert.deepStrictEqual(codes, [...Array(10).fill(200), 429]);
    assert.strictEqual((await post(person(75, 'Dora', 'owner'), board(), ['x'])).status, 200);

    /* Test-Mail: Das gespeicherte Kennwort geht nur mit unverändertem Schutz hinaus */
    const admin = new Router();
    auth.requireAdmin = async () => ({ id: '1', email: 'admin@mail.test' });
    require('../lib/routes/admin').register(admin);
    const handler = admin.match('POST', '/api/admin/test-mail').handler;
    const server = http.createServer((req, res) => handler(req, res, {}).catch((e) => json(res, e.status || 500, { error: e.message })));
    await new Promise((go) => server.listen(0, '127.0.0.1', go));
    const probe = (o) => request(server.address().port, 'POST', '/', chef, { to: 'admin@mail.test', smtp: { ...smtp, pass: '', ...o } }).done;
    await settle(2000);
    sent.length = 0;
    assert.strictEqual((await probe({})).status, 200);
    assert.strictEqual(sent[0].transport.auth.pass, 'gespeichert');
    for (const o of [{ security: 'none' }, { rejectUnauthorized: false }, { host: 'anders.test' }]) assert.strictEqual((await probe(o)).status, 400, JSON.stringify(o));
    assert.strictEqual(sent.length, 1);
    assert.strictEqual((await probe({ security: 'none', pass: 'neu' })).status, 200, 'mit eingegebenem Kennwort geht alles');
    // Scheitert der Versand, steht der Grund in der Antwort, und kein Proxy ersetzt sie
    nodemailer.createTransport = () => ({ sendMail: async () => { throw new Error('535 Anmeldung abgelehnt'); } });
    const refused = await probe({});
    assert.ok(refused.status === 424 && /^Versand fehlgeschlagen: .*535 Anmeldung abgelehnt/.test(refused.body.error), JSON.stringify(refused));
    server.close();

    // Fehler ab 500: Nur Text, den jemand für Menschen geschrieben hat, geht hinaus
    const { failure, HttpError } = require('../lib/http'), { run } = require('../lib/i18n');
    const told = 'Das Board ließ sich gerade nicht speichern und darum nicht kopieren. Bitte versuche es gleich noch einmal.';
    run('de', () => {
      assert.deepStrictEqual(failure(new HttpError(503, told, 'busy'), 'r1'), { error: told, code: 'busy', requestId: 'r1' });
      for (const e of [new TypeError('x of undefined'), Object.assign(new Error('SELECT geheim'), { code: '42P01' }), Object.assign(new Error('10.0.0.7:5432'), { status: 503 })]) assert.deepStrictEqual(failure(e, 'r1'), { error: 'Interner Serverfehler', requestId: 'r1' });
      assert.deepStrictEqual(failure(Object.assign(new Error('Nicht gefunden'), { status: 404 }), 'r1'), { error: 'Nicht gefunden' });
    });
    assert.notStrictEqual(run('en', () => failure(new HttpError(503, told), 'r1')).error, told, 'übersetzt');
    assert.ok(require('fs').readFileSync(require('path').join(__dirname, '..', 'server.js'), 'utf8').includes('failure(e, reqId)'));
    fake.rows = NONE;
    x.server.close();
  }
  console.log('Echtzeit und Beenden: bestanden');
  process.exit(0);
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
