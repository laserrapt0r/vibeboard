'use strict';
// Prüft das gemeinsame Tippen mit zufälligen Abläufen: Mehrere Browser tippen gleichzeitig, Nachrichten sind unterwegs, gehen
// verloren oder Verbindungen brechen ab. Verwendet die echte Logik (text-ops.js, text-runs.js, text-log.js, text-sync.js); nur Netz und
// Speicher sind nachgebaut. Aufruf: npm run test:text (TEXT_RUNS=… für mehr Abläufe,
// TEXT_PART=1/2 und 2/2 teilen die Gruppen auf, damit sie nebeneinander laufen können)
const assert = require('assert');
const TextOps = require('../public/js/text-ops.js');
const TextRuns = require('../public/js/text-runs.js');
const { TextLog, docKey } = require('../lib/text-log.js');

globalThis.TextOps = TextOps;
globalThis.TextRuns = TextRuns;
const RUNS = Number(process.env.TEXT_RUNS) || 20000;
const [PART, PARTS] = (process.env.TEXT_PART || '1/1').split('/').map(Number);
assert(PART >= 1 && PART <= PARTS, 'TEXT_PART: zum Beispiel 1/2');

function random(seed) {
  let s = seed >>> 0 || 1;
  return (n) => {
    s ^= s << 13; s >>>= 0;
    s ^= s >>> 17;
    s ^= s << 5; s >>>= 0;
    return s % n;
  };
}

// Server wie lib/boards.js: nummeriert, rechnet um, verteilt den ganzen Text
class Server {
  constructor(text) {
    this.seq = 1000;
    this.text = text;
    this.runs = [];
    this.log = new TextLog(this.seq);
    this.key = docKey('n', 'text');
    this.clients = [];
  }

  sync(c, base, stale, opId) {
    const entries = this.log.since(this.key, base);
    c.down.push({ type: 'tsync', key: this.key, seq: this.seq, text: this.text, runs: this.runs, ...(entries && !stale ? { entries } : opId && this.log.seen(this.key, opId) ? { acked: opId } : {}) });
  }

  receive(c, m) {
    if (m.op === 'tsync') return this.sync(c, m.base, false, m.opId);
    if (this.log.seen(this.key, m.opId)) return this.sync(c, m.base, false, m.opId);
    assert(TextOps.valid(m.ops) && (m.fmt === undefined || TextRuns.validFmt(m.fmt)), 'ungültiges Paket');
    const r = this.log.rebaseAll(this.key, m.ops, m.fmt || [], m.base);
    if (!r) return this.sync(c, m.base, true);
    const ops = r.ops;
    const before = this.text;
    this.text = TextOps.apply(before, ops);
    this.runs = TextRuns.format(TextRuns.map(this.runs, ops, before), r.fmt, this.text.length);
    const seq = ++this.seq;
    this.log.add(this.key, ops, seq, m.opId);
    for (const x of this.clients) if (x.online) x.down.push({ type: 'ops', seq, text: this.text, runs: this.runs, edit: { f: 'text', ops, opId: m.opId } });
  }

  // Jemand ohne Sitzung setzt den Text (Rückgängig, Format übertragen)
  replace(text) {
    const ops = TextOps.diff(this.text, text);
    this.runs = TextRuns.map(this.runs, ops, this.text);
    this.text = text;
    const seq = ++this.seq;
    this.log.add(this.key, ops, seq);
    for (const x of this.clients) if (x.online) x.down.push({ type: 'ops', seq, text, runs: this.runs, edit: null });
  }

  // Aufdecken: Der Verlauf ist weg, der Text geht als ganzer Stand an alle
  reveal() {
    const seq = ++this.seq;
    this.log.reset('n', seq);
    for (const x of this.clients) if (x.online) x.down.push({ type: 'ops', seq, text: this.text, runs: this.runs, edit: null });
  }

  restart() {
    this.log = new TextLog(++this.seq);
    for (const c of this.clients) c.disconnect();
  }
}

(async () => {
  const { TextSessions } = await import('../public/js/text-sync.js');

  class Client {
    constructor(srv, i, rnd) {
      Object.assign(this, { srv, i, rnd, up: [], down: [], online: true });
      this.sessions = new TextSessions((m) => this.up.push(m), () => srv.seq);
      this.s = this.sessions.open({ id: 'n', field: 'text' }, srv.text);
      this.typed = [];
      this.shown = this.s.runs;
      this.s.listener = () => { this.shown = this.s.runs; };
    }

    // Einige Zeichen fett, farbig oder zurück auf Standard
    paint() {
      const v = this.text;
      if (!v.length) return;
      const p = this.rnd(v.length);
      const set = [{ b: true }, { b: false }, { b: null }, { c: '#e03131' }, { c: null, h: '#ffec99' }, { l: 'https://example.org/' }, { l: null }][this.rnd(7)];
      this.s.format([{ p, n: 1 + this.rnd(v.length - p), set }]);
      this.shown = this.s.runs;
    }

    get text() {
      return this.s.value;
    }

    disconnect() {
      this.online = false;
      this.down = [];
    }

    reconnect() {
      this.online = true;
      this.sessions.reconnected();
    }

    typeChar(char, opts) {
      const v = this.text;
      if (opts.deletes && this.rnd(4) === 0 && v.length) {
        const p = this.rnd(v.length), n = 1 + this.rnd(Math.min(3, v.length - p));
        this.s.type(v.slice(0, p) + v.slice(p + n));
        this.shown = this.s.runs;
        return;
      }
      const p = this.rnd(v.length + 1);
      this.s.type(v.slice(0, p) + char + v.slice(p), p + 1);
      this.typed.push(char);
      this.shown = this.s.runs;
    }

    deliver() {
      const m = this.down.shift();
      if (!m) return;
      if (m.type === 'tsync') this.sessions.onSync(m);
      else this.sessions.incoming({ op: 'upsert', el: { id: 'n', type: 'sticky', text: m.text, runs: m.runs }, edits: m.edit ? [m.edit] : [] }, m.seq);
    }
  }

  function run(seed, opts) {
    const rnd = random(seed * 2654435761);
    const srv = new Server(opts.deletes ? 'Hallo Welt' : '');
    const clients = [0, 1, 2].slice(0, 2 + rnd(2)).map((i) => new Client(srv, i, rnd));
    srv.clients = clients;
    let next = 0xe000;
    const steps = 20 + rnd(60);
    for (let n = 0; n < steps; n++) {
      const c = clients[rnd(clients.length)];
      if (opts.paint && rnd(4) === 0) c.paint();
      if (opts.reveal && rnd(15) === 0) srv.reveal();
      switch (rnd(opts.flaky ? 7 : 5)) {
        case 0: case 1: c.typeChar(String.fromCharCode(next++), opts); break;
        case 2: if (c.online && c.up.length) srv.receive(c, c.up.shift()); break;
        case 3: c.deliver(); break;
        case 4:
          if (opts.replace && rnd(10) === 0) srv.replace(`${srv.text.slice(0, rnd(srv.text.length + 1))}#`);
          else if (c.online && c.up.length) srv.receive(c, c.up.shift());
          break;
        case 5: if (c.online) c.disconnect(); else c.reconnect(); break;
        case 6: if (opts.restart && rnd(6) === 0) srv.restart(); else c.deliver(); break;
      }
    }
    // Alles zustellen, Ausfälle wie im Browser über die Nachfrage beheben
    for (const c of clients) if (!c.online) c.reconnect();
    for (let round = 0; round < 400; round++) {
      let idle = true;
      for (const c of clients) {
        while (c.up.length) {
          idle = false;
          srv.receive(c, c.up.shift());
        }
        while (c.down.length) {
          idle = false;
          c.deliver();
        }
      }
      if (idle) {
        const stuck = clients.filter((c) => c.s.busy);
        if (!stuck.length) break;
        stuck.forEach((c) => c.s.requestSync());
      }
    }
    for (const c of clients) clearInterval(c.sessions.timer);
    for (const c of clients) {
      if (c.s.busy) return `Browser ${c.i} bleibt hängen`;
      if (c.text !== srv.text) return `Browser ${c.i} weicht ab: ${JSON.stringify(c.text)} statt ${JSON.stringify(srv.text)}`;
    }
    for (const c of clients) {
      if (!TextRuns.equal(c.s.runs, srv.runs)) return `Formatierung in Browser ${c.i} weicht ab: ${JSON.stringify(c.s.runs)} statt ${JSON.stringify(srv.runs)}`;
      if (!TextRuns.equal(c.shown, srv.runs)) return `Browser ${c.i} hat eine Änderung der Formatierung nicht gemeldet`;
    }
    if (!TextRuns.equal(TextRuns.clean(srv.runs, srv.text.length), srv.runs)) return `Formatierung nicht in Normalform: ${JSON.stringify(srv.runs)}`;
    // Ohne Löschen und Ersetzen geht kein getipptes Zeichen verloren und keines kommt doppelt an
    if (!opts.deletes && !opts.replace && !opts.restart) {
      for (const c of clients) {
        for (const ch of c.typed) {
          const n = srv.text.split(ch).length - 1;
          if (n !== 1) return `Zeichen ${ch.charCodeAt(0).toString(16)} steht ${n}-mal im Text`;
        }
      }
    }
    return null;
  }

  // Rechenregeln: Beide Wege führen zum selben Text
  function converge(seed) {
    const r = random(seed * 40503);
    const pick = (t) => {
      const ops = [];
      let cur = t;
      for (let i = 0, n = 1 + r(3); i < n; i++) {
        if (r(2) && cur.length) {
          const p = r(cur.length);
          ops.push({ p, d: 1 + r(Math.min(4, cur.length - p)) });
        } else ops.push({ p: r(cur.length + 1), i: 'xyzäö'.slice(r(4)) });
        cur = TextOps.apply(cur, ops.slice(-1));
      }
      return ops;
    };
    const t = 'abcdefghijkl'.slice(r(12));
    const a = pick(t), b = pick(t);
    const [a2, b2] = TextOps.transform(a, b);
    const one = TextOps.apply(TextOps.apply(t, b), a2), two = TextOps.apply(TextOps.apply(t, a), b2);
    return one === two ? null : { t, a, b, one, two };
  }

  let failed = 0;
  let bad = null;
  if (PART === 1) for (let s = 1; s <= RUNS * 5; s++) bad = bad || converge(s);
  if (PART === 1) console.log(bad ? `Umrechnung falsch: ${JSON.stringify(bad)}` : `Umrechnung: ${RUNS * 5} Paare, beide Wege gleich`);
  if (bad) failed++;

  const SETS = [
    ['Nur Tippen', {}],
    ['Tippen und Löschen', { deletes: true }],
    ['Ersetzen von außen', { deletes: true, replace: true }],
    ['Abbrüche', { flaky: true }],
    ['Tippen und Formatieren', { deletes: true, paint: true }],
    ['alles mit Formatieren', { deletes: true, replace: true, flaky: true, restart: true, paint: true }],
    ['Aufdecken und Abbrüche', { flaky: true, reveal: true }],
    ['Aufdecken mit Formatieren', { deletes: true, replace: true, flaky: true, reveal: true, paint: true }],
    ['alles zusammen', { deletes: true, replace: true, flaky: true, restart: true }],
  ];
  for (const [i, [name, opts]] of SETS.entries()) {
    if (i % PARTS !== PART - 1) continue;
    let count = 0, first = null;
    for (let seed = 1; seed <= RUNS; seed++) {
      const f = run(seed, opts);
      if (f) {
        count++;
        first = first || `Ablauf ${seed}: ${f}`;
      }
    }
    console.log(`${name}: ${RUNS} Abläufe, ${count} Abweichungen${first ? ` (${first})` : ''}`);
    if (count) failed++;
  }

  // Einzelregeln
  const T = TextOps;
  assert.deepStrictEqual(T.diff('aaa', 'aaaa', 2), [{ p: 1, i: 'a' }]);
  assert.deepStrictEqual(T.diff('😀', '😁'), [{ p: 0, d: 2 }, { p: 0, i: '😁' }]);
  assert.strictEqual(T.merge3('Hallo', 'Hallo Welt', 'Oh Hallo'), 'Oh Hallo Welt');
  assert.strictEqual(T.merge3('Hallo', 'Hallo', 'Oh Hallo'), 'Oh Hallo');
  assert.strictEqual(T.apply('abcXdef', T.transform([{ p: 1, d: 4 }], [{ p: 3, i: 'X' }])[0]), 'aXf');
  assert.strictEqual(T.mapPos(3, [{ p: 3, i: 'x' }]), 3);
  assert.strictEqual(T.mapPos(3, [{ p: 1, i: 'x' }]), 4);
  assert.strictEqual(T.valid([{ p: -1, i: 'x' }]), false);
  assert.strictEqual(T.valid([{ p: 1, d: 1, i: 'x' }]), false);
  const R = TextRuns;
  const bold = [{ s: 3, e: 6, b: true }];
  const link = [{ s: 3, e: 6, l: 'https://example.org/' }];
  // Mitten im Bereich und direkt dahinter läuft die Formatierung weiter, davor nicht; ein Link endet mit seinem letzten Zeichen
  assert.deepStrictEqual(R.map(bold, [{ p: 4, i: 'xx' }], 'abcdefghi'), [{ s: 3, e: 8, b: true }]);
  assert.deepStrictEqual(R.map(bold, [{ p: 6, i: 'xx' }], 'abcdefghi'), [{ s: 3, e: 8, b: true }]);
  assert.deepStrictEqual(R.map(bold, [{ p: 3, i: 'xx' }], 'abcdefghi'), [{ s: 5, e: 8, b: true }]);
  assert.deepStrictEqual(R.map(link, [{ p: 6, i: 'xx' }], 'abcdefghi'), link);
  assert.deepStrictEqual(R.map(link, [{ p: 5, i: 'xx' }], 'abcdefghi'), [{ s: 3, e: 8, l: 'https://example.org/' }]);
  // Ersetzen behält das Aussehen des Ersetzten, Löschen nimmt es mit
  assert.deepStrictEqual(R.map(bold, [{ p: 3, d: 3 }, { p: 3, i: 'neu!' }], 'abcdefghi'), [{ s: 3, e: 7, b: true }]);
  assert.deepStrictEqual(R.map(bold, [{ p: 2, d: 5 }], 'abcdefghi'), []);
  // Setzen, zurücknehmen, Unterschied
  assert.deepStrictEqual(R.format(bold, [{ p: 4, n: 4, set: { b: null, c: '#ff0000' } }], 9), [{ s: 3, e: 4, b: true }, { s: 4, e: 8, c: '#ff0000' }]);
  const other = [{ s: 0, e: 4, i: true }, { s: 5, e: 9, c: '#00ff00' }];
  assert.deepStrictEqual(R.format(bold, R.diff(bold, other, 9), 9), other);
  // Rückgängig nimmt genau den eigenen Schritt zurück, auch wenn andere inzwischen geschrieben und formatiert haben
  for (let seed = 1; seed <= 20000; seed++) {
    const r = random(seed * 7919);
    const change = (st) => {
      const p = r(st.text.length + 1), d = r(Math.min(4, st.text.length - p + 1));
      const ops = [...(d ? [{ p, d }] : []), ...(r(2) ? [{ p, i: 'neu'.slice(r(3)) }] : [])];
      const mid = R.advance(st, { ops, fmt: [] });
      if (!mid.text.length) return mid;
      const at = r(mid.text.length);
      return R.advance(mid, { ops: [], fmt: r(2) ? [{ p: at, n: 1 + r(mid.text.length - at), set: [{ b: true }, { b: null }, { c: '#ff0000' }, { h: '#00ff00', b: false }][r(4)] }] : [] });
    };
    const one = change({ text: 'abcdefghij', runs: R.clean([{ s: r(5), e: 5 + r(6), b: true }], 10) });
    const two = change(one);
    assert.deepStrictEqual(R.advance(two, R.revert(two, one, two)), one, `Rückgängig falsch: ${JSON.stringify({ one, two })}`);
    const three = change(two);
    const back = R.advance(three, R.revert(two, one, three));
    assert.deepStrictEqual(R.clean(back.runs, back.text.length), back.runs);
  }
  const mine = R.revert({ text: 'Hallo Welt', runs: [{ s: 0, e: 5, b: true }] }, { text: 'Hallo Welt', runs: [] }, { text: 'Oh Hallo Welt', runs: [{ s: 3, e: 8, b: true }, { s: 9, e: 13, i: true }] });
  assert.deepStrictEqual(R.advance({ text: 'Oh Hallo Welt', runs: [{ s: 3, e: 8, b: true }, { s: 9, e: 13, i: true }] }, mine).runs, [{ s: 9, e: 13, i: true }]);
  // Fremde Angaben
  assert.deepStrictEqual(R.clean([{ s: 4, e: 99, b: true, onclick: 'x' }, { s: 0, e: 5, c: 'red"' }, { s: 1, e: 3, l: 'javascript:alert(1)' }, null, { s: 'x', e: 2, b: true }], 6), [{ s: 5, e: 6, b: true }]);
  assert.strictEqual(R.validFmt([{ p: 0, n: 1, set: { l: 'javascript:alert(1)' } }]), false);
  assert.strictEqual(R.validFmt([{ p: 0, n: 1, set: {} }]), false);
  assert.strictEqual(R.validFmt([{ p: 0, n: 1, set: { b: null } }]), true);
  // Umgewandelt: Sitzungen ohne passendes Textfeld enden, Getipptes kommt heraus; passende bleiben
  {
    const { TextSessions: Sessions, fitsText } = await import('../public/js/text-sync.js');
    const sent = [], all = new Sessions((m) => sent.push(m), () => 5);
    const s = all.open({ id: 'n', field: 'text' }, 'abc', []);
    s.sync({ seq: 5, text: 'abc', runs: [] });
    s.type('abcX');
    assert.strictEqual(all.leave({ id: 'n', type: 'shape' }), null);
    assert.ok(all.map.size === 1 && !fitsText({ type: 'frame' }, { field: 'text' }));
    assert.deepStrictEqual(all.leave({ id: 'n', type: 'frame' }), { field: 'text', value: 'abcX', server: 'abc' });
    assert.strictEqual(all.map.size, 0);
    all.open({ id: 'n', field: 'title' }, 'abc', []);
    assert.strictEqual(all.leave({ id: 'n', type: 'sticky' }), null, 'nichts getippt, nichts mitzunehmen');
  }
  console.log('Einzelregeln: bestanden');
  process.exit(failed ? 1 : 0);
})();
