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

// Lange Listen: dasselbe Ergebnis wie die einfache Fassung, die nach der Regel für zwei Schritte zerlegt, aber gerade statt mit dem Quadrat wachsend
function longLists() {
  const simple = (A, B) => {
    if (!A.length || !B.length) return [A, B];
    if (A.length === 1 && B.length === 1) return TextOps.transform(A, B);
    if (A.length > 1) {
      const [a1, b1] = simple(A.slice(0, 1), B), [a2, b2] = simple(A.slice(1), b1);
      return [[...a1, ...a2], b2];
    }
    const [a1, b1] = simple(A, B.slice(0, 1)), [a2, b2] = simple(a1, B.slice(1));
    return [a2, [...b1, ...b2]];
  };
  const one = (text, ops) => ops.reduce((t, o) => TextOps.apply(t, [o]), text);
  const r = random(4711);
  const steps = (length, n) => Array.from({ length: n }, () => {
    const p = r(length + 1);
    if (r(2) || p >= length) {
      const i = 'abcXYZ'.slice(0, 1 + r(5));
      length += i.length;
      return { p, i };
    }
    const d = 1 + r(Math.min(6, length - p));
    length -= d;
    return { p, d };
  });
  for (let i = 0; i < 3000; i++) {
    const text = 'Ein kurzer Text zum Rechnen'.slice(0, r(28)), A = steps(text.length, 1 + r(12)), B = steps(text.length, 1 + r(12));
    assert.deepStrictEqual(TextOps.transform(A, B), simple(A, B), 'wie die einfache Fassung');
    assert.strictEqual(TextOps.apply(text, A), one(text, A), 'viele Schritte wie einzeln');
  }
  const need = (n) => {
    const budget = { left: 1e9 };
    TextOps.transform(steps(3000, n), steps(3000, 400), budget);
    return 1e9 - budget.left;
  };
  const small = need(200), large = need(400);
  assert.ok(large < small * 3.5, `doppelt so viele eigene Schritte: ${small} -> ${large} Rechnungen`);
  assert.strictEqual(TextOps.transform(steps(3000, 400), steps(3000, 400), { left: 1000 }), null, 'über dem Vorrat kein halbes Ergebnis');
  // Zusammensetzen: Der Text wird nicht für jeden Schritt neu gebaut
  const real = String.prototype.slice, base = 'x'.repeat(200000);
  let copied = 0;
  String.prototype.slice = function (...a) {
    const out = real.apply(this, a);
    copied += out.length;
    return out;
  };
  try {
    TextOps.apply(base, steps(base.length, 400));
  } finally {
    String.prototype.slice = real;
  }
  assert.ok(copied < base.length * 60, `${Math.round(copied / base.length)}-mal den ganzen Text kopiert`);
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

  // Als eigene Funktion, damit nur ein Teil sie rechnet
  async function notes(R, T) {
    /* ---- Notizfeld zum Board (note-state.js): ganzer Text je Speicherung, zusammengeführt wird im Browser ---- */
    const { NoteState } = await import('../public/js/note-state.js');
    const st = (text, runs = []) => ({ text, runs });
    const join = (from, mine, theirs, own = T.changes(from, mine)) => R.merge(st(from), own, st(mine), st(theirs)).state.text;
    {
      const from = 'Agenda\nPunkt 1: Montag\nPunkt 2: Budget\nPunkt 3: Termine\nEnde';
      const mine = from.replace('Agenda', 'Agenda 24.12.').replace('Ende', 'Ende der Sitzung');
      for (const [was, now] of [['Budget', 'Budget 2027'], ['Punkt 2: Budget\n', ''], ['Montag', 'Dienstag'], ['Punkt 3', 'Neu\nPunkt 3']]) {
        const theirs = from.replace(was, now), want = mine.replace(was, now);
        assert.deepStrictEqual([join(from, mine, theirs), join(from, theirs, mine)], [want, want], `an zwei Stellen, dazwischen „${was}“`);
      }
      // Ein neues Wort bleibt ganz, auch wenn einzelne Buchstaben zum alten passen
      assert.strictEqual(join('Punkt: Budget heute', 'Punkt: heute', 'Punkt: Personalkosten heute').includes('Personalkosten'), true);
      // Löschen oder Ersetzen direkt neben fremder Eingabe: Wörter bleiben ganz, auch wenn sie Buchstaben gemeinsam haben
      for (const [from, mine, theirs, want] of [
        ['abc lml0d xyz', 'abc xyz', 'abc aea1d lml0d xyz', 'abc aea1d xyz'],
        ['abc lml0d xyz', 'abc xyz', 'abc lml0d mla1d xyz', 'abc mla1d xyz'],
        ['eins\nzwei\ndrei', 'eins\ndrei', 'eins\nzweig\nzwei\ndrei', 'eins\nzweig\ndrei'],
      ]) assert.deepStrictEqual([join(from, mine, theirs), join(from, theirs, mine)], [want, want], `neben „${from}“`);
      // Vergleich: führt immer zum Ziel, trennt keine Ersatzpaare, bleibt auch bei großen Unterschieden begrenzt
      assert.deepStrictEqual(T.changes('😀', '😁'), [{ p: 0, d: 2 }, { p: 0, i: '😁' }]);
      assert.deepStrictEqual(T.changes('x 😀 y', 'x 😀😁 y'), [{ p: 4, i: '😁' }]);
      const big = (f) => Array.from({ length: 4000 }, (_, i) => f(i)).join('\n').slice(0, 20000);
      const began = Date.now();
      for (const [x, y] of [[big((i) => i), big((i) => -i * 7)], [big((i) => i % 3), big((i) => i % 5)], ['a'.repeat(20000), 'ab'.repeat(10000)], ['', big((i) => i)]]) {
        const ops = T.changes(x, y);
        assert.ok(T.apply(x, ops) === y && ops.length <= 300, 'großer Unterschied');
      }
      assert.ok(Date.now() - began < 5000, `Vergleich dauert zu lange: ${Date.now() - began} ms`);
      // Formatierung kommt auf beiden Seiten mit
      const both = R.merge(st('eins zwei drei'), [{ p: 14, i: '!' }], st('eins zwei drei!', [{ s: 0, e: 4, b: true }]), st('eins zwei und drei', [{ s: 5, e: 9, i: true }])).state;
      assert.deepStrictEqual(both, st('eins zwei und drei!', [{ s: 0, e: 4, b: true }, { s: 5, e: 9, i: true }]));
    }
    // Einmal gleichzeitig geändert. Jedes Zeichen der Grundlage kommt nur einmal vor, so ist eindeutig, was damit geschehen ist.
    let near = 0;
    for (let seed = 1; seed <= RUNS; seed++) {
      const r = random(seed * 48271), chars = Array.from({ length: 20 + r(50) }, (_, i) => (r(12) ? String.fromCharCode(0x4e00 + i) : '\n')), from = chars.join('');
      const edit = (mark) => {
        let text = from;
        const own = [], put = [], touched = [];
        for (let k = 0, n = 1 + r(3); k < n; k++) {
          const at = r(text.length + 1), base = [...text.slice(0, at)].filter((c) => from.includes(c)).pop();
          const spot = base === undefined ? 0 : base === '\n' ? null : from.indexOf(base) + 1;
          const d = r(3) ? 0 : Math.min(1 + r(4), text.length - at);
          const step = d ? { p: at, d } : { p: at, i: `${mark}${put.length}${mark}` };
          if (d && [...text.slice(at, at + d)].some((c) => /[A-Z0-9]/.test(c))) continue;
          if (!d && /[A-Z0-9]/.test(text[at - 1] || '') && /[A-Z0-9]/.test(text[at] || '')) continue;
          if (!d) put.push(step.i);
          touched.push(spot, spot === null ? null : spot + d);
          own.push(step);
          text = T.apply(text, [step]);
        }
        return { text, own, put, touched };
      };
      const m = edit('M'), t = edit('T'), out = join(from, m.text, t.text, m.own), about = JSON.stringify({ from, m, t, out });
      for (const tok of [...m.put, ...t.put]) assert.strictEqual(out.split(tok).length, 2, `Eingefügtes verloren oder doppelt: ${about}`);
      for (const [i, c] of [...from].entries()) {
        if (c === '\n') continue;
        const n = out.split(c).length - 1, left = m.text.includes(c) && t.text.includes(c);
        if (left) assert.strictEqual(n, 1, `Unverändertes verloren oder doppelt: ${about}`);
        else if (n) {
          // Nur, wenn die andere Seite dicht davor und dicht dahinter geändert hat
          near++;
          assert.ok(!m.text.includes(c) && t.text.includes(c) && (t.touched.includes(null) || (t.touched.some((x) => x <= i && i - x <= 12) && t.touched.some((x) => x > i && x - i <= 13))), `Gelöschtes ist zurück: ${about}`);
        }
      }
    }
    assert.ok(near < RUNS / 20, `Gelöschtes kommt zu oft zurück: ${near}`);

    // Ganze Abläufe: Speicherungen und Antworten gehen verloren oder kommen verspätet an, mehrere schreiben
    const session = (seed, everyoneDeletes) => {
      const r = random(seed * 69621), from = Array.from({ length: 30 }, (_, i) => (i % 9 === 8 ? '\n' : String.fromCharCode(0x4e00 + i))).join('');
      const srv = { rev: 1, ...st(from), saves: [] }, late = [], gone = new Set(), typed = [];
      let next = 0xe000, tags = 0;
      const save = (q) => {
        if (q.rev !== srv.rev) return null;
        Object.assign(srv, { rev: srv.rev + 1, text: q.text, runs: q.runs });
        srv.saves.push(q.tag);
        return { rev: srv.rev, text: srv.text, runs: srv.runs, saved: q.tag };
      };
      const people = [0, 1, 2].map((i) => ({ i, n: new NoteState() }));
      const get = ({ n }) => n.take({ rev: srv.rev, text: srv.text, runs: srv.runs, saved: n.open.find((x) => srv.saves.includes(x)) });
      const put = (p, loss) => {
        if (!p.n.dirty) return;
        const tag = `s${tags++}`, { text, runs } = p.n.send(tag), q = { tag, text, runs, rev: p.n.rev };
        if (loss === 1) return void late.push(q); // kommt später an oder nie
        const a = save(q);
        if (loss === 2) return; // Antwort verloren
        if (!a) p.n.refused(tag);
        p.n.take(a || { rev: -5 });
        if (!a) get(p);
      };
      const type = ({ i, n }) => {
        const { text } = n.cur;
        const old = [...text].map((c, x) => [c, x]).filter(([c]) => c >= '\u4e00' && c < '\u9fff');
        if (r(3) === 0 && old.length && (everyoneDeletes || i === 0)) {
          const [c, p] = old[r(old.length)];
          gone.add(c);
          return n.edit([{ p, d: 1 }], R.advance(n.cur, { ops: [{ p, d: 1 }], fmt: [] }));
        }
        if (r(5) === 0 && text.length) return n.edit([], R.advance(n.cur, { ops: [], fmt: [{ p: r(text.length), n: 1 + r(5), set: { b: r(2) ? true : null } }] }));
        const c = String.fromCharCode(next++), ops = [{ p: r(text.length + 1), i: c }];
        typed.push(c);
        return n.edit(ops, R.advance(n.cur, { ops, fmt: [] }));
      };
      people.forEach(get);
      for (let k = 0; k < 60; k++) {
        const p = people[r(3)];
        [() => type(p), () => type(p), () => type(p), () => put(p, r(4)), () => put(p, 0), () => get(p), () => late.length && save(late.splice(r(late.length), 1)[0])][r(7)]();
        const c = p.n.cur;
        if (T.apply(p.n.base.text, p.n.own) !== c.text) return 'Schritte passen nicht zum Text';
        if (!R.equal(R.clean(c.runs, c.text.length), c.runs)) return 'Formatierung nicht in Normalform';
      }
      late.length = 0;
      for (let k = 0; k < 6; k++) for (const p of people) {
        get(p);
        put(p, 0);
      }
      people.forEach(get);
      if (people.some(({ n }) => n.dirty || n.cur.text !== srv.text || !R.equal(n.cur.runs, srv.runs))) return 'Stände weichen ab';
      for (const c of typed) if (srv.text.split(c).length !== 2) return `Getipptes steht ${srv.text.split(c).length - 1}-mal da`;
      for (const c of from.replace(/\n/g, '')) {
        const n = srv.text.split(c).length - 1;
        if (gone.has(c) ? n && !everyoneDeletes : n !== 1) return `${gone.has(c) ? 'Gelöschtes' : 'Unverändertes'} steht ${n}-mal da`;
        if (n > 1) return 'Gelöschtes steht doppelt da';
      }
      return null;
    };
    for (const [name, all] of [['eine Person löscht', false], ['alle löschen', true]]) {
      let first = null, count = 0;
      for (let seed = 1; seed <= RUNS / 4; seed++) {
        const f = session(seed, all);
        if (f) first = (count++, first || `Ablauf ${seed}: ${f}`);
      }
      console.log(`Notizfeld, ${name}: ${RUNS / 4} Abläufe, ${count} Abweichungen${first ? ` (${first})` : ''}`);
      if (count) failed++;
    }

    // Wörter mit gemeinsamen Buchstaben: Jeder fügt welche ein und löscht nur eigene. Am Ende steht jedes übrige Wort genau einmal unverstümmelt da.
    const wordSession = (seed) => {
      const r = random(seed * 48271), srv = { rev: 1, ...st(''), saves: [] }, words = new Map();
      const people = Array.from({ length: 2 + (seed % 2) }, (_, i) => ({ i, n: new NoteState(), own: [], k: 0 }));
      let tags = 0;
      const get = ({ n }) => n.take({ rev: srv.rev, text: srv.text, runs: [], saved: n.open.find((x) => srv.saves.includes(x)) });
      const put = (p, lossy) => {
        const tag = `w${tags++}`, { text } = p.n.send(tag), { rev } = p.n, loss = lossy ? r(8) : 9;
        if (loss === 0) return;
        const done = rev === srv.rev;
        if (done) {
          Object.assign(srv, { rev: rev + 1, text });
          srv.saves.push(tag);
        }
        if (loss === 1) return;
        if (!done) p.n.refused(tag);
        get(p);
      };
      const edit = ({ n }, op) => n.edit([op], st(T.apply(n.cur.text, [op])));
      people.forEach(get);
      for (let s = 0; s < 150; s++) {
        const p = people[r(people.length)], k = r(10), { text } = p.n.cur;
        if (k === 0) get(p);
        else if (k > 5) p.n.dirty && put(p, true);
        else if (r(5) === 0 && p.own.some((w) => words.get(w) && text.includes(w))) {
          const w = p.own.filter((x) => words.get(x) && text.includes(x))[0];
          words.set(w, false);
          edit(p, { p: text.indexOf(w), d: w.length });
        } else {
          const spots = [0, ...[...text.matchAll(/ /g)].map((m) => m.index + 1)], w = `${'abcd'[r(4)]}${'abcd'[r(4)]}${(p.i * 5000 + p.k++).toString(36)}${'abcd'[r(4)]} `;
          words.set(w, true);
          p.own.push(w);
          edit(p, { p: spots[r(spots.length)], i: w });
        }
      }
      for (let k = 0; k < 6; k++) for (const p of people) {
        get(p);
        if (p.n.dirty) put(p, false);
      }
      people.forEach(get);
      if (people.some(({ n }) => n.dirty || n.cur.text !== srv.text)) return 'Stände weichen ab';
      const is = srv.text.split(' ').slice(0, -1).map((w) => `${w} `).sort().join(), want = [...words].filter(([, on]) => on).map(([w]) => w).sort().join();
      return is === want ? null : 'Wörter verstümmelt, verloren oder doppelt';
    };
    {
      const n = Math.min(300, RUNS), bad = [];
      for (let seed = 1; seed <= n; seed++) if (wordSession(seed)) bad.push(`${seed}: ${wordSession(seed)}`);
      console.log(`Notizfeld, Löschen neben fremden Wörtern: ${n} Abläufe, ${bad.length} Abweichungen${bad.length ? ` (${bad[0]})` : ''}`);
      if (bad.length) failed++;
    }
  }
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
    const { TextSessions: Sessions, fitsText, worthKeeping } = await import('../public/js/text-sync.js');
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
    // Abgelehnte Eingabe: Was dabei verloren geht, bietet der Browser zum Kopieren an, ohne die unbrauchbaren Zeichen
    const lost = [], typed = all.open({ id: 'm', field: 'text' }, 'abc', []);
    typed.sync({ seq: 6, text: 'abc', runs: [] });
    all.onLost = (target, ...rest) => lost.push(worthKeeping(...rest, 20));
    for (const next of ['abc gut\ud800', 'abc\u0000', 'abc'.repeat(10), 'abcd']) {
      typed.type(next);
      typed.sync({ seq: 7, refused: true, text: 'abc', runs: [] });
      assert.strictEqual(typed.value, 'abc');
    }
    assert.deepStrictEqual(lost, [{ text: ' gut', why: 'odd' }, null, { text: 'abc'.repeat(9), why: 'long' }, null]);
    // Gesperrt oder gescheitert: Ein paar Zeichen sind schnell getippt, mehr wird angeboten. Ebenso, wenn mitten im Tippen das Schreibrecht endet.
    lost.length = 0;
    all.onLost = (target, ...rest) => lost.push(worthKeeping(...rest, 1000));
    const more = ' und noch ein ganzer Satz, der nicht verloren gehen soll';
    typed.type('abc' + more);
    typed.sync({ seq: 8, refused: true, text: 'abc', runs: [] });
    typed.type('abc' + more);
    all.abandon();
    all.abandon();
    assert.deepStrictEqual(lost, [{ text: more, why: 'refused' }, { text: more, why: 'refused' }]);
    assert.strictEqual(typed.value, 'abc');
  }
  if (PART === 1) await notes(R, T);
  if (PART === 1) longLists();
  console.log('Einzelregeln: bestanden');
  process.exit(failed ? 1 : 0);
})();
