'use strict';
// Zwei Personen bauen eine Tabelle um und schreiben gleichzeitig hinein: echter Server-Teil (lib/boards.js), echter Abgleich im Browser (sync.js, text-sync.js),
// dazwischen eine Leitung, die Antworten und Live-Stream beliebig verzögert, Antworten verliert und abreißt.
// Jede Zeile trägt einen eigenen Namen. Geprüft wird nicht nur, dass alle dasselbe sehen, sondern dass jede Eingabe in der Zeile steht, für die sie gedacht war.
// Aufruf: npm run test:table-together (RUNS=…, SEED=… für andere Abläufe, KIND=… nur Arten, deren Name das enthält)
const assert = require('assert');
const path = require('path');

process.env.LOG_LEVEL = 'silent';
require('./failed-ops');
const db = require('../lib/db');
db.query = async () => ({ rows: [], rowCount: 0 });
db.one = async () => null;

const el = () => ({ style: {}, dataset: {}, classList: { add() {}, remove() {}, toggle() {}, contains: () => false }, addEventListener() {}, setAttribute() {}, append() {}, appendChild: (x) => x, querySelector: () => null, querySelectorAll: () => [], getContext: () => ({ measureText: () => ({ width: 1 }) }) });
const events = { addEventListener() {}, removeEventListener() {} };
const put = (k, value) => Object.defineProperty(globalThis, k, { value, configurable: true, writable: true });
put('window', Object.assign(globalThis, events));
put('document', { ...events, ...el(), hidden: false, documentElement: el(), body: el(), head: el(), createElement: el, getElementById: () => null });
put('navigator', { language: 'de', languages: ['de'] });
put('location', { search: '', hash: '', origin: 'http://test', pathname: '/' });
put('localStorage', { getItem: () => null, setItem() {}, removeItem() {} });
globalThis.TextOps = require('../public/js/text-ops.js');
globalThis.TextRuns = require('../public/js/text-runs.js');
const TableOps = (globalThis.TableOps = require('../public/js/table-ops.js'));
const boards = require('../lib/boards'), opsSeen = require('../lib/ops-seen');

const turn = () => new Promise((r) => setImmediate(r));
const copy = (v) => JSON.parse(JSON.stringify(v));
let posts = null;
put('fetch', (url, o) => new Promise((done, fail) => posts.push({ from: JSON.parse(o.body).clientId, body: JSON.parse(o.body), fail: () => fail(new Error('weg')),
  answer: (status, body) => done({ ok: status < 400, status, headers: { get: () => null }, json: async () => body, clone() { return this; } }) })));

// Gleichmäßig genug und wiederholbar
const random = (seed) => {
  let a = seed >>> 0;
  return (n) => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) % n;
  };
};

const save = { epoch: 'a', seq: 0, savedSeq: 0 };
const HEAD = ['NAME', 'MARKE', 'TEXT'];

class World {
  constructor(rows, priv) {
    this.b = { id: 'b', session: {}, elements: new Map([['t', { id: 't', type: 'table', ...(priv ? { priv: '1', privName: 'A' } : {}), x: 0, y: 0, w: 300, h: 300, z: 1, rows: rows.length + 1, cols: 3, cells: [[...HEAD], ...rows.map((n) => [n, '', ''])] }]]), owners: new Map(), dirty: new Set(), deleted: new Set(), trash: new Map(), timer: 1, opSeq: 100, tableSeen: new Set(), seq: 0 };
    this.notes = new Map();
    this.people = [];
    posts = [];
    boards.rooms.delete('b');
    boards.cache.set('b', this.b);
  }

  get table() {
    return this.b.elements.get('t');
  }

  connect(p) {
    const who = { res: { poll: true, queue: [], push: (m) => p.stream.push(copy(m)), end() {} }, user: { name: p.name, clientId: p.conn, userId: p.uid }, role: 'editor', uid: p.uid, sid: 's', order: !p.old };
    if (!boards.rooms.has('b')) boards.rooms.set('b', new Map());
    boards.rooms.get('b').set(p.conn, who);
    p.who = who;
    p.stream = [];
    p.sync.dispatch({ type: 'hello', me: { userId: p.uid, clientId: p.conn }, seq: this.b.opSeq, save, ...copy(boards.structsSince(this.b, p.uid, 'editor', p.conn, !p.old)), took: copy(boards.tookOf(this.b, p.conn)), board: { elements: this.table ? { t: copy(this.table) } : {} } });
  }

  // Der Server startet neu: Gespeichert ist die Tabelle, alles übrige Wissen ist fort
  restart() {
    for (const k of ['structLog', 'took', 'textLog', 'deletedMeta', 'recentlyDeleted']) delete this.b[k];
    this.b.tableSeen.clear();
    this.b.structFrom = this.b.opSeq += 1000;
    this.notes.clear();
  }

  // Ein Paket ausführen; dieselbe Kennung ein zweites Mal ergibt nur die Bestätigung (wie repeated in lib/routes/boards.js)
  take(post) {
    const p = this.people.find((x) => x.sync.clientId === post.from), key = `${p.uid}|${post.body.packet}`;
    const { ops, known } = { ops: post.body.ops, known: this.notes.get(key) };
    if (known) return { ok: true, known: true, seq: known.seq, ...(known.undone.length ? { undone: known.undone } : {}), ...(known.renew ? { renew: true } : {}), save };
    // Abgelehntes Ordnen: Der Server kann es nicht ausführen
    const real = TableOps.applyStruct;
    if (this.spoil) TableOps.applyStruct = (t, s) => (s.action === 'orderRows' && !this.spoil(3) ? null : real(t, s));
    const reply = copy({ ok: true, ...boards.applyOps(this.b, boards.expandPatches(this.b, ops, p.uid), { ...p.who, packet: post.body.packet, partial: !!this.partial?.(3) }), save });
    TableOps.applyStruct = real;
    this.notes.set(key, opsSeen.noteOf(reply));
    return reply;
  }
}

// Das Nötigste aus core.js und collab.js
class Person {
  // old: Seite von vor dem Update, die umgeordnete Zeilen nicht kennt
  constructor(world, Sync, name, uid = String(world.people.length + 1), old = false) {
    Object.assign(this, { world, name, uid, old, conn: `conn-${name}`, stream: [], replies: [], sessions: new Map(), blocked: [] });
    const s = (this.sync = new Sync('b', { id: this.uid }));
    s.renew = () => {
      s.greeting = true;
      this.again = true;
    };
    s.on('hello', (m) => this.hello(m));
    s.on('ops', (m) => m.ops.forEach((op) => this.incoming(op, m.seq)));
    s.on('apply', (ops) => ops.forEach((op) => this.show(op)));
    s.on('struct', ({ op, seq }) => this.follow(s.structBeside(op, seq)));
    s.on('structBack', ({ structs }) => this.follow(structs));
    s.on('blocked', (why) => this.blocked.push(why));
    s.on('textchange', ({ target, text }) => text !== undefined && this.show({ op: 'upsert', el: this.withCell(target.cell, text) }));
    s.shown = () => this.t;
    world.people.push(this);
    world.connect(this);
  }

  withCell([r, c], text) {
    if (!this.t) return null;
    return { ...this.t, cells: this.t.cells.map((row, i) => (i === r ? row.map((x, k) => (k === c ? text : x)) : row)) };
  }

  show(op) {
    if (op.op === 'delete') this.t = null;
    else if (op.el) this.t = this.sync.texts.overlay(op.el);
  }

  follow(structs) {
    for (const st of structs) this.sync.texts.moveCell('t', (r, c) => TableOps.mapCell(st, r, c));
  }

  hello(m) {
    if (this.t) this.sync.catchUp(m);
    this.t = m.board.elements.t;
    this.sync.rebase(m.seq, () => this.t);
    for (const op of this.sync.pendingOps()) {
      if (op.op === 'upsert' || op.op === 'delete') this.t = op.el || null;
      else if (!this.t) continue;
      else if (op.op === 'patch') this.t = { ...this.t, ...op.set };
      else if (op.op === 'tpatch') this.t = TableOps.applyPatch(this.t, op);
      else if (op.op === 'tstruct') this.t = TableOps.applyStruct(this.t, op) || this.t;
    }
    if (this.t) this.show({ op: 'upsert', el: this.t });
    this.sync.texts.reconnected();
  }

  incoming(op, seq) {
    const s = this.sync;
    if (op.op === 'tstruct') this.follow(s.structBeside(op, seq));
    else if (op.op === 'upsert') for (const st of op.structs || []) this.follow(s.structBeside({ id: 't', ...st }, seq));
    s.texts.incoming(op, seq);
    if (op.op !== 'tpatch' && op.op !== 'tstruct' && op.op !== 'patch') return this.show(s.incoming(op, seq));
    if (!s.incomingPartial(op, seq) || !this.t) return;
    const next = s.merge.has('t') && s.resolved('t');
    this.show(next || { op: 'upsert', el: op.op === 'patch' ? { ...this.t, ...op.set } : op.op === 'tstruct' ? TableOps.applyStruct(this.t, op) : TableOps.applyPatch(this.t, op) });
  }

  // Wie tableStruct und tablePatch in core.js
  struct(st) {
    const n = TableOps.applyStruct(this.t, st);
    if (!n || this.sync.refuses('t')) return false;
    const prev = this.t;
    this.follow([st]);
    this.t = n;
    this.sync.op({ op: 'tstruct', id: 't', ...st, opId: `${this.name}-${this.count = (this.count || 0) + 1}`, prev, sb: this.sync.tableSeq('t') });
    return true;
  }

  patch(cells) {
    const prev = this.t;
    this.t = TableOps.applyPatch(prev, { cells });
    this.sync.op({ op: 'tpatch', id: 't', cells, opId: `${this.name}-${this.count = (this.count || 0) + 1}`, prev, sb: this.sync.tableSeq('t') });
  }

  column(name) {
    return this.t.cells[0].indexOf(name);
  }

  find(name) {
    const c = this.column('NAME');
    return this.t.cells.findIndex((row) => row[c] === name);
  }

  // Im geöffneten Editor weitertippen: Die Sitzung gehört zu ihrer Zeile, wohin die auch wandert
  type(name) {
    let e = this.sessions.get(name);
    if (!e || !this.sync.texts.of('t').includes(e)) {
      const r = this.find(name);
      if (r < 1) return false;
      const cell = [r, this.column('TEXT')];
      e = this.sync.texts.open({ id: 't', field: 'text', cell }, String(this.t.cells[r][cell[1]] ?? ''), []);
      this.sessions.set(name, e);
    }
    e.type(`${name}${this.name}~${e.value}`, 0); // je Person verschieden: Gleicher Text gilt im Abgleich als schon angekommen
    this.t = this.sync.texts.overlay(this.t);
    return true;
  }

  close() {
    for (const e of this.sessions.values()) this.sync.texts.close(e);
    this.sessions.clear();
  }

  get busy() {
    return this.sync.sending.length > 0 || this.sync.pending || this.sync.texts.busy || this.again;
  }
}

async function round(Sync, seed, opts) {
  const rnd = random(seed), trace = [], names = Array.from({ length: opts.rows || 4 }, (_, i) => `z${i}`);
  const w = new World(names, opts.twin), A = new Person(w, Sync, 'A'), B = new Person(w, Sync, 'B', opts.twin ? '1' : '2', opts.old), people = [A, B];
  if (opts.partial) w.partial = random(seed + 1); // eigener Zufall: Die übrigen Abläufe bleiben, wie sie sind
  const shuffle = opts.order && random(seed + 2); // ebenso
  if (opts.refuse) w.spoil = random(seed + 3);
  const wrote = [], deleted = new Set();
  let made = 0, whole = !!(opts.old || opts.refuse);
  const say = (p, ...x) => trace.push(`${p.name} ${x.join(' ')}`);
  const act = (p) => {
    if (!p.t) return;
    if (shuffle && !p.old && !shuffle(4)) return order(p);
    const k = rnd(12), c = p.column('NAME');
    if (opts.remove && !rnd(8) && !p.busy) {
      // Gelöscht und mit Rückgängig zurückgeholt: Es gilt der Stand dieser Person
      say(p, 'löscht die Tabelle und holt sie zurück');
      whole = true;
      const t = p.t;
      p.sync.texts.drop('t');
      p.sync.remove('t', t);
      if (rnd(2)) p.sync.flush();
      return void p.sync.upsert(t);
    }
    if (k < 3) {
      const at = 1 + rnd(p.t.rows), name = `n${p.name}${made++}`;
      say(p, 'Zeile', at, name);
      if (p.struct({ action: 'insertRows', at, count: 1 })) p.patch([[at, c, name]]);
    } else if (k === 3 && p.t.cols < 7) {
      const at = rnd(p.t.cols + 1);
      say(p, 'Spalte', at);
      p.struct({ action: 'insertCols', at, count: 1 });
    } else if (k < 6) {
      const count = 1 + rnd(3), at = 1 + rnd(Math.max(1, p.t.rows - count));
      if (p.t.rows - count < 3) return;
      const gone = p.t.cells.slice(at, at + count).map((row) => row[c]);
      say(p, 'lösche', at, count, gone);
      if (p.struct({ action: 'deleteRows', at, count })) gone.forEach((n) => deleted.add(n));
    } else if (k < 9) {
      const r = 1 + rnd(p.t.rows - 1), name = p.t.cells[r]?.[c], m = p.column('MARKE');
      if (!name) return;
      say(p, 'Marke', name);
      p.patch([[r, m, `${name}!`]]);
      wrote.push(['MARKE', name]);
    } else if (k < 11) {
      const r = 1 + rnd(p.t.rows - 1), name = [...p.sessions.keys()][0] || p.t.cells[r]?.[c];
      if (!name) return;
      say(p, 'tippt', name);
      if (p.type(name)) wrote.push(['TEXT', name]);
      if (!rnd(3)) p.close();
    } else if (opts.undo && !p.busy) {
      // Rückgängig: die Tabelle ohne eine Zeile als ganzer Stand
      const r = 1 + rnd(p.t.rows - 1), n = TableOps.applyStruct(p.t, { action: 'deleteRows', at: r, count: 1 });
      if (!n || p.t.rows < 4) return;
      say(p, 'ganz ohne', r, p.t.cells[r][c]);
      deleted.add(p.t.cells[r][c]);
      whole ||= opts.undo === 'whole';
      // Wie tableWhole in core.js. Lässt es sich nicht als Umbau sagen, geht es im Ganzen: hier absichtlich immer
      const prev = p.t, steps = opts.undo === 'steps' && TableOps.asSteps(prev, n, r);
      if (opts.undo === 'steps') assert.ok(steps && !steps.patch, 'als Umbau');
      if (steps) return void p.struct(steps.struct);
      p.follow([{ action: 'deleteRows', at: r, count: 1 }]);
      p.t = n;
      p.sync.upsert(n, prev);
    }
  };
  // Zeilen ordnen: nach einer Spalte, oder ein Stück davon beliebig
  const order = (p) => {
    let st = TableOps.sortRows(p.t, [{ c: shuffle(p.t.cols), desc: !shuffle(2) }], 'de');
    if (!st || !shuffle(2)) {
      const at = 1 + shuffle(p.t.rows - 1), n = Math.min(p.t.rows - at, 2 + shuffle(5)), left = Array.from({ length: n }, (_, i) => i);
      st = { action: 'orderRows', at, order: Array.from({ length: n }, () => left.splice(shuffle(left.length), 1)[0]) };
    }
    say(p, 'ordnet', st.at, st.order.join());
    p.struct(st);
  };
  const move = async (quiet) => {
    const p = people[rnd(2)], k = rnd(quiet ? 5 : 8);
    if (k === 0) p.sync.flush();
    else if (k < 3) {
      const i = posts.findIndex((x) => x.from === p.sync.clientId);
      if (i >= 0 && !p.off) {
        const [post] = posts.splice(i, 1), reply = opts.flaky && !quiet && !rnd(6) && rnd(2) ? null : w.take(post);
        if (opts.flaky && !quiet && !rnd(5)) {
          say(p, 'Antwort verloren', !!reply);
          post.fail();
        } else if (reply) p.replies.push({ go: () => post.answer(200, reply), fail: post.fail });
        else post.fail();
      }
    } else if (k === 3) p.replies.shift()?.go();
    else if (k === 4) {
      const m = !p.off && p.stream.shift();
      if (m) p.sync.dispatch(m);
    } else if (k === 5 && opts.flaky && !rnd(4)) {
      // Verbindung reißt ab: Unterwegs Befindliches ist verloren, der Live-Stream auch
      say(p, p.off ? 'verbindet' : 'getrennt');
      if (p.off) p.again = true;
      if (p.off) p.off = false;
      else cut(p);
    }
    for (const x of people) {
      if (!x.again || x.off) continue;
      await turn();
      x.again = false;
      w.connect(x);
    }
    await turn();
  };
  const cut = (p) => {
    p.off = true;
    p.sync.connected = false;
    p.sync.greeting = true;
    boards.rooms.get('b').delete(p.conn);
    p.stream = [];
    for (const post of posts.filter((x) => x.from === p.sync.clientId)) post.fail();
    posts = posts.filter((x) => x.from !== p.sync.clientId);
    for (const r of p.replies.splice(0)) r.fail();
  };
  for (let i = 0; i < opts.steps; i++) {
    act(people[rnd(2)]);
    if (opts.restart && !rnd(6)) {
      trace.push('Neustart');
      whole = true;
      people.forEach(cut);
      await turn();
      w.restart();
      // Wer zuerst zurück ist, ändert vielleicht schon etwas, bevor die andere Person kommt
      const back = rnd(2) ? people : [...people].reverse();
      for (const p of back) {
        if (rnd(2)) act(p);
        Object.assign(p, { off: false, again: true });
        for (let k = rnd(8); k > 0; k--) await move(true);
      }
    }
    for (let k = rnd(5); k > 0; k--) await move(false);
  }
  people.forEach((p) => p.close());
  for (const p of people) if (p.off) Object.assign(p, { off: false, again: true });
  for (let i = 0; i < 4000 && (i < 40 || people.some((p) => p.busy || p.stream.length || p.replies.length)); i++) {
    for (const p of people) {
      if (p.sync.sending.some((x) => p.sync.sent.get(x)?.failed) && !p.sync.greeting) p.sync.retry();
      // Der Takt, der nach verlorenen Bestätigungen fragt
      if (i % 50 === 49) for (const e of p.sync.texts.map.values()) e.tick(Date.now() + 60000);
    }
    await move(true);
  }
  for (const p of people) {
    clearTimeout(p.sync.flushTimer);
    clearTimeout(p.sync.retryTimer);
    clearInterval(p.sync.texts.timer);
  }
  const t = w.table, at = HEAD.map((h) => t.cells[0].indexOf(h)), said = () => `Ablauf ${seed} ${JSON.stringify(opts)}\n${trace.join('\n')}\n${t.cells.slice(0, 30).map((r) => r.join(' | ')).join('\n')}`;
  assert.ok(!people.some((p) => p.busy), `kommt nicht zur Ruhe: ${said()}`);
  for (const p of people) assert.strictEqual(JSON.stringify(p.t.cells), JSON.stringify(t.cells), `${p.name} zeigt etwas anderes: ${said()}`);
  assert.ok(at.every((c) => c >= 0), `Kopfzeile fehlt: ${said()}`);
  const seen = new Map();
  for (const row of t.cells.slice(1)) {
    const [name, mark, text] = at.map((c) => row[c]);
    assert.ok((!mark || mark === `${name}!`) && (!text || text.split('~').every((x, i, all) => (i === all.length - 1 ? x === '' : x === `${name}A` || x === `${name}B`))), `falsche Zeile: ${JSON.stringify(row)} ${said()}`);
    assert.ok(!name || !seen.has(name), `doppelte Zeile ${name}: ${said()}`);
    assert.ok(row.every((v, c) => !v || at.includes(c)), `falsche Spalte: ${JSON.stringify(row)} ${said()}`);
    if (name) seen.set(name, { MARKE: mark, TEXT: text });
  }
  // Nichts fehlt, es sei denn, jemand hat die Zeile gelöscht
  if (whole || people.some((p) => p.blocked.length)) return;
  for (const n of names) assert.ok(seen.has(n) || deleted.has(n), `Zeile ${n} fehlt: ${said()}`);
  for (const [what, name] of wrote) assert.ok(deleted.has(name) || seen.get(name)?.[what], `${what} in ${name} fehlt: ${said()}`);
  const typed = new Map();
  for (const [what, name] of wrote) if (what === 'TEXT') typed.set(name, (typed.get(name) || 0) + 1);
  for (const [name, n] of typed) assert.ok(deleted.has(name) || seen.get(name).TEXT.split('~').length - 1 === n, `Eingaben in ${name}: ${n} erwartet. ${said()}`);
  // Was niemand gelöscht hat, ist da, und was gelöscht wurde, ist weg
  for (const n of deleted) assert.ok(!n || !seen.has(n), `${n} ist noch da: ${said()}`);
}

(async () => {
  const { Sync } = await import(path.join(__dirname, '../public/js/sync.js'));
  const RUNS = Number(process.env.RUNS) || 400, first = Number(process.env.SEED) || 1;
  const kinds = [['gleichzeitig', { steps: 14 }], ['Störungen', { steps: 14, flaky: true }], ['Rückgängig als ganzer Stand', { steps: 12, undo: 'whole' }], ['Rückgängig als Umbau', { steps: 12, undo: 'steps', flaky: true }], ['volle Tabelle', { steps: 8, rows: 198 }, 0.1],
    ['Neustart des Servers', { steps: 14, flaky: true, restart: true }], ['gelöscht und zurückgeholt', { steps: 14, flaky: true, remove: true }], ['private Tabelle in zwei Fenstern', { steps: 14, twin: true, flaky: true }], ['gelöscht, Pakete teils unvollständig', { steps: 14, flaky: true, remove: true, partial: true }]];
  // Dieselben Arten noch einmal, in denen auch jemand Zeilen ordnet
  for (const [name, opts, share = 1] of [...kinds]) kinds.push([`${name}, mit Ordnen`, { ...opts, order: true }, share / 2]);
  kinds.push(['Ordnen wird abgelehnt', { steps: 14, order: true, refuse: true, flaky: true }], ['Ordnen neben einer alten Seite', { steps: 14, order: true, old: true, flaky: true }]);
  const wanted = kinds.filter(([name]) => !process.env.KIND || name.includes(process.env.KIND));
  let bad = 0;
  {
    // Zelle geleert, dann Neustart des Servers: Steht dort inzwischen etwas Drittes, ist es vielleicht eine andere Zeile
    const w = new World(['a', 'b']), p = new Person(w, Sync, 'A'), before = copy(w.table);
    p.patch([[1, 0, '']]);
    const now = (v) => ({ ...before, cells: before.cells.map((row, r) => (r === 1 ? [v, '', ''] : row)) });
    assert.deepStrictEqual(['a', '', 'neu'].map((v) => p.sync.unmoved('t', now(v))), [true, true, false], 'unverändert ist nur, was bekannt oder das Eigene ist');
    clearTimeout(p.sync.flushTimer);
  }
  const rare = { 'Rückgängig als ganzer Stand': [8200342], 'gelöscht und zurückgeholt': [500600, 501328, 1006062, 1008341, 701352], 'volle Tabelle': [7503063], 'gelöscht, Pakete teils unvollständig': [1000805, 1001764, 4000648, 512497, 701352], 'Ordnen wird abgelehnt': [2243, 3979, 206922], 'Ordnen neben einer alten Seite': [560, 4030] };
  for (const [name, opts, share = 1] of wanted) {
    const wrong = [], n = Math.ceil(RUNS * share);
    for (const seed of rare[name] || []) await round(Sync, seed, opts).catch((e) => wrong.push(e.message)); // seltene Fälle
    for (let i = 0; i < n; i++) {
      await round(Sync, first + i, opts).catch((e) => wrong.push(e.message));
    }
    console.log(`${wrong.length ? 'FEHLER' : 'ok'}  ${name}: ${n + (rare[name] || []).length} Abläufe${wrong.length ? `, ${wrong.length} falsch` : ''}`);
    if (wrong.length) console.log(wrong.sort((a, b) => a.length - b.length)[0].slice(0, 3000), '\n', Object.entries(wrong.reduce((m, x) => ({ ...m, [x.slice(0, 14)]: (m[x.slice(0, 14)] || 0) + 1 }), {})));
    bad += wrong.length;
  }
  process.exit(bad ? 1 : 0);
})();
