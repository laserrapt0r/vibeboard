'use strict';
// Prüft den Abgleich gleichzeitiger Änderungen mit zufälligen Abläufen: Mehrere Browser ändern dieselben Elemente, Bestätigung
// und Live-Stream überholen sich, Antworten gehen verloren, der Server lehnt ab, Verbindungen brechen ab. Am Ende müssen alle
// denselben Stand haben wie der Server. Verwendet die echte Logik aus public/js/merge.js; nur Server und Netz sind nachgestellt.
// Aufruf: npm run test:sync (SYNC_RUNS=… für mehr Abläufe)
const path = require('path');

const RUNS = Number(process.env.SYNC_RUNS) || 20000;
const clone = (x) => JSON.parse(JSON.stringify(x));

function random(seed) {
  let s = seed >>> 0 || 1;
  return (n) => {
    s ^= s << 13; s >>>= 0;
    s ^= s >>> 17;
    s ^= s << 5; s >>>= 0;
    return s % n;
  };
}

// Tabellen vereinfacht: tpatch setzt eine Zelle und geht an alle, tstruct fügt vorn eine Zeile ein und geht an alle außer den
// Absender. Wie im Original hängt das Ergebnis also von der Reihenfolge ab: Eine Zelle gehört zu ihrer Zeilennummer.
function applyTable(el, op) {
  if (op.op === 'tstruct') return { ...el, rows: [op.row, ...el.rows] };
  if (op.at >= el.rows.length) return el;
  return { ...el, rows: el.rows.map((v, i) => (i === op.at ? op.val : v)) };
}

class Server {
  constructor(els) {
    this.els = new Map(clone(els).map((e) => [e.id, e]));
    this.seq = 1000;
    this.seen = new Set();
    this.known = new Map(); // ausgeführte Pakete, wie lib/ops-seen.js
    this.clients = [];
  }

  // wie expandPatches und applyOps: ein Paket, eine Nummer
  receive(from, ops, m, { refuse }) {
    const before = this.known.get(ops);
    if (before) return { ...before, gone: before.gone.filter((id) => !this.els.has(id)) };
    const seq = ++this.seq;
    const others = [], all = [], refused = new Set(), gone = [];
    const start = new Map();
    for (const op of ops) {
      const id = m.idOf(op);
      if (this.els.has(id) && !start.has(id)) start.set(id, this.els.get(id));
      if (refuse(op)) refused.add(id);
      else if (op.op === 'patch') {
        const prev = this.els.get(id);
        if (!prev) {
          gone.push(id);
          continue;
        }
        const el = m.applyPatch(prev, op);
        this.els.set(id, el);
        others.push({ op: 'upsert', el, base: start.get(id) });
      } else if (op.op === 'upsert') {
        const base = this.els.has(id) ? start.get(id) : undefined;
        this.els.set(id, clone(op.el));
        others.push({ ...op, base });
      } else if (op.op === 'delete') {
        if (this.els.delete(id)) others.push(op);
      } else if (this.seen.has(op.opId)) {
        // Wiederholung nach verlorener Antwort: nicht doppelt ausführen, gültigen Stand zurückgeben
        refused.add(id);
      } else if (this.els.has(id)) {
        this.seen.add(op.opId);
        this.els.set(id, applyTable(this.els.get(id), op));
        (op.op === 'tpatch' ? all : others).push(op);
      }
    }
    // wie applyOps: erst am Ende des Pakets, damit der Stand vollständig ist
    const revert = [...refused].map((id) => {
      const cur = this.els.get(id);
      return cur ? { op: 'upsert', el: clone(cur) } : { op: 'delete', id };
    });
    // wie applyOps: Gesamtstände zeigen den Endstand des Pakets
    const whole = new Set([...others, ...all].filter((o) => o.op === 'upsert').map((o) => o.el.id));
    const struct = new Set(others.filter((o) => o.op === 'tstruct').map((o) => o.id));
    for (const o of all) {
      if (o.op !== 'tpatch' || !struct.has(o.id) || whole.has(o.id)) continue;
      whole.add(o.id);
      others.push({ op: 'upsert', el: this.els.get(o.id) });
    }
    const final = (list) => list
      .filter((o) => !((o.op === 'tstruct' || o.op === 'tpatch') && whole.has(o.id)))
      .map((o) => (o.op === 'upsert' && this.els.has(o.el.id) ? { ...o, el: this.els.get(o.el.id) } : o));
    // wie partial in lib/boards.js: Wer es versteht, erhält nur die geänderten Felder. Zeilen einer Tabelle gehen immer als Ganzes.
    const shorten = (c) => ({ base, ...o }) => {
      const d = c.fields && base && (m.diff(base, o.el) || { set: {}, unset: [] });
      return d && !d.set.rows ? { op: 'patch', id: o.el.id, ...d } : o;
    };
    for (const c of this.clients) {
      const list = final(c === from ? all : [...others, ...all]).map((o) => (o.op === 'upsert' ? shorten(c)(o) : o));
      if (list.length) c.stream.push({ ops: clone(list), seq, epoch: c.epoch });
    }
    this.known.set(ops, { seq, revert: [], gone, renew: revert.length > 0 });
    return { seq, revert: clone(revert), gone };
  }
}

class Browser {
  constructor(name, server, els, m) {
    Object.assign(this, { name, server, m });
    this.els = new Map(clone(els).map((e) => [e.id, e]));
    this.merge = new m.Reconciler({ applyOther: applyTable, now: () => 0 });
    this.queue = new Map();
    this.extra = [];
    this.sending = [];
    this.stream = [];  // Live-Stream: in sich geordnet
    this.replies = []; // Antworten auf POST: unabhängig davon
    this.outbox = [];
    this.failed = new Set(); // Pakete mit unklarem Ausgang: gehen unverändert noch einmal hinaus, vorher nichts Neues
    this.epoch = 0;
    this.missing = 0; // Feldänderungen ohne Element: Der echte Browser verbände sich neu
    this.connected = true;
  }

  change(id, fields) {
    const prev = this.els.get(id);
    if (!prev) return;
    const next = { ...prev, ...fields };
    this.els.set(id, next);
    this.merge.touch(id, prev);
    this.m.enqueue(this.queue, next, prev);
  }

  table(op) {
    const prev = this.els.get(op.id);
    if (!prev) return;
    this.merge.touch(op.id, prev);
    this.els.set(op.id, applyTable(prev, op));
    this.extra.push(this.m.stamped(op));
  }

  remove(id) {
    const prev = this.els.get(id);
    if (!prev) return;
    this.els.delete(id);
    this.merge.touch(id, prev);
    this.m.enqueueDelete(this.queue, id);
  }

  add(el) {
    this.els.set(el.id, el);
    this.merge.touch(el.id, undefined);
    this.m.enqueue(this.queue, el, undefined);
  }

  flush() {
    if (this.failed.size) return;
    if (!this.queue.size && !this.extra.length) return;
    const part = [...this.queue.values(), ...this.extra];
    this.queue.clear();
    this.extra = [];
    this.sending.push(part);
    this.outbox.push(part);
  }

  // Nächstes Paket. Leer geworden, weil Neueres schon angenommen ist: Es gibt nichts zu senden.
  next() {
    const part = this.outbox.shift();
    this.failed.delete(part);
    if (part.length) return part;
    this.sending = this.sending.filter((p) => p !== part);
    return null;
  }

  open(id) {
    const out = [...this.sending.flat(), ...this.extra].filter((o) => this.m.idOf(o) === id);
    if (this.queue.has(id)) out.push(this.queue.get(id));
    return out;
  }

  isOpen(id) {
    return this.open(id).length > 0;
  }

  show(id) {
    const v = this.merge.view(id, this.open(id));
    if (!v) return;
    if (v.el) this.els.set(id, v.el);
    else this.els.delete(id);
  }

  raw(op) {
    if (op.op === 'delete') this.els.delete(op.id);
    else if (op.op === 'upsert') this.els.set(op.el.id, op.el);
    else if (op.op === 'patch') {
      if (this.els.has(op.id)) this.els.set(op.id, this.m.applyPatch(this.els.get(op.id), op));
      else this.missing++;
    } else if (this.els.has(op.id)) this.els.set(op.id, applyTable(this.els.get(op.id), op));
  }

  onStream(msg) {
    if (msg.epoch !== this.epoch) return;
    for (const op of msg.ops) {
      const id = this.m.idOf(op);
      if (op.op === 'upsert' || op.op === 'delete') {
        if (this.merge.remote(op, msg.seq)) this.show(id);
        else this.raw(op);
      } else if (this.merge.partial(op, msg.seq)) {
        if (this.merge.has(id)) this.show(id);
        else this.raw(op);
      }
    }
  }

  onReply(part, res) {
    for (const id of res.gone) {
      const op = part.find((o) => o.op === 'patch' && o.id === id);
      const v = op && this.m.wasRetried(op) && this.merge.view(id, this.open(id));
      if (v && v.el) this.queue.set(id, this.m.stamped({ op: 'upsert', el: clone(v.el) }));
    }
    this.sending = this.sending.filter((p) => p !== part);
    this.merge.acked(part, res.seq);
    part.forEach((o) => {
      this.m.supersede(this.queue, o);
      this.m.supersedeParts([...new Set([...this.outbox, ...this.failed])], o);
    });
    for (const op of res.revert) if (!this.merge.remote(op, res.seq)) this.raw(op);
    for (const op of part) this.show(this.m.idOf(op));
    if (res.renew) this.hello();
  }

  // Antwort verloren oder Verbindung gestört: wie post().catch
  onLost(part) {
    this.failed.add(part);
    part.forEach(this.m.markRetried);
    for (const waiting of this.outbox.filter((p) => !this.failed.has(p))) {
      this.sending = this.sending.filter((p) => p !== waiting);
      for (const o of waiting) {
        if (['upsert', 'patch', 'delete'].includes(o.op)) this.m.requeue(this.queue, o);
        else this.extra.push(o);
      }
    }
    // der Reihe nach, wie sie zuerst hinausgingen
    this.outbox = this.sending.filter((p) => this.failed.has(p));
    this.extra.sort(this.m.byStamp);
  }

  // wie s.on('hello'): Der Live-Stream begann neu, der Stand kommt vollständig
  hello() {
    this.epoch++;
    this.stream = [];
    const before = this.els;
    this.els = new Map(clone([...this.server.els.values()]).map((e) => [e.id, e]));
    this.merge.reset();
    const seq = this.server.seq;
    for (const op of [...this.sending.flat(), ...this.extra, ...this.queue.values()]) {
      const id = this.m.idOf(op);
      this.merge.rebase(id, this.els.get(id), seq);
    }
    for (const op of [...this.sending.flat(), ...this.extra, ...this.queue.values()]) {
      const id = this.m.idOf(op);
      if (op.op === 'patch' && !this.els.has(id) && before.get(id)) this.queue.set(id, this.m.stamped({ op: 'upsert', el: clone(before.get(id)) }));
    }
    for (const id of new Set([...this.sending.flat(), ...this.extra, ...this.queue.values()].map(this.m.idOf))) this.show(id);
  }
}

const canon = (map) => JSON.stringify([...map.values()].map((e) => Object.fromEntries(Object.entries(e).sort())).sort((a, b) => a.id.localeCompare(b.id)));

function run(seed, m, opts) {
  const r = random(seed * 2654435761);
  const start = [
    { id: 'a', x: 0, y: 0, text: 't', color: 'c' },
    { id: 'b', x: 1, y: 1, text: 'u', color: 'd' },
    { id: 't', x: 3, rows: ['z0', 'z1', 'z2'] },
  ];
  const server = new Server(start);
  const clients = ['P', 'Q', 'R'].slice(0, 2 + r(2)).map((n) => new Browser(n, server, start, m));
  server.clients = clients;
  // Nach einem Update sind ältere Browserfenster noch offen: Beide Formen müssen nebeneinander gehen
  clients.forEach((c, i) => (c.fields = opts.fields === 'all' || (!!opts.fields && (seed >> i) % 2 === 1)));
  const FIELDS = ['x', 'y', 'text', 'color'];
  let counter = 0;
  const trace = [];
  // Abgelehnt wird alles von R an Element b, solange die Sperre gilt: wie Moderation oder fremde private Elemente
  const locked = { on: false };
  const refuse = (c) => (op) => opts.refuse && locked.on && c.name === 'R' && server.els.has('b') && m.idOf(op) === 'b';

  const arrive = (c) => {
    const part = c.next();
    if (!part) return;
    const lost = opts.flaky ? r(12) : 1;
    if (lost === 0) {
      trace.push(`${c.name} Paket verloren`);
      c.onLost(part);
      return;
    }
    const res = server.receive(c, part, m, { refuse: refuse(c) });
    trace.push(`${c.name} sendet ${res.seq} ${JSON.stringify(part)}`);
    // Antwort verloren: Der Server hat es übernommen, der Browser weiß es nicht und sendet erneut
    if (opts.flaky && r(12) === 0) {
      trace.push(`${c.name} Antwort verloren`);
      c.replies.push({ part, lost: true });
    } else c.replies.push({ part, res });
  };

  const pump = () => {
    const ready = clients.filter((c) => c.outbox.length || c.stream.length || c.replies.length);
    if (!ready.length) return false;
    const c = ready[r(ready.length)];
    const moves = [];
    if (c.outbox.length && !(c.failed.size && c.replies.length)) moves.push('out');
    if (c.stream.length) moves.push('stream');
    if (c.replies.length) moves.push('reply');
    const move = moves[r(moves.length)];
    if (move === 'out') arrive(c);
    else if (move === 'stream') {
      const msg = c.stream.shift();
      trace.push(`${c.name} Stream ${msg.seq}`);
      c.onStream(msg);
    } else {
      const x = c.replies.shift();
      if (x.lost) c.onLost(x.part);
      else {
        trace.push(`${c.name} Antwort ${x.res.seq}`);
        c.onReply(x.part, x.res);
      }
    }
    return true;
  };

  const steps = 8 + r(40);
  for (let i = 0; i < steps; i++) {
    const c = clients[r(clients.length)];
    const id = opts.tables ? ['a', 'b', 't'][r(3)] : ['a', 'b'][r(2)];
    const dice = r(24);
    if (opts.structure && dice === 0 && id !== 't') {
      c.remove(id);
      trace.push(`${c.name} löscht ${id}`);
    } else if (opts.structure && dice === 1) {
      c.add({ id: `n${++counter}`, x: 2, y: 2, text: '', color: 'e' });
    } else if (opts.tables && dice === 2) {
      c.table({ op: 'tpatch', id: 't', opId: `p${++counter}`, at: r(3), val: `${c.name}${counter}` });
      if (r(2)) c.change('t', { x: `${c.name}${++counter}` });
    } else if (opts.tables && dice === 3) {
      c.table({ op: 'tstruct', id: 't', opId: `s${++counter}`, row: `${c.name}${counter}` });
    } else if (opts.refuse && dice === 4) {
      locked.on = !locked.on;
    } else if (opts.reconnect && dice === 5) {
      trace.push(`${c.name} verbindet neu`);
      c.hello();
    } else {
      const k = id === 't' ? 'x' : FIELDS[r(FIELDS.length)];
      c.change(id, { [k]: `${c.name}${++counter}` });
      trace.push(`${c.name} ${id}.${k}=${c.name}${counter}`);
    }
    if (r(2)) c.flush();
    for (let n = r(4); n > 0; n--) pump();
  }
  locked.on = false;
  for (const c of clients) c.flush();
  for (;;) {
    while (pump()) for (const c of clients) c.flush();
    for (const c of clients) c.flush();
    if (!clients.some((c) => c.outbox.length)) break;
  }
  const want = canon(server.els);
  for (const c of clients) {
    const got = canon(c.els);
    if (got !== want || c.missing) return { seed, client: c.name, want, got, trace };
  }
  return null;
}

// Verschiedene Felder: Keine Änderung darf verloren gehen
function noLostFields(m) {
  for (let seed = 1; seed <= 2000; seed++) {
    const r = random(seed * 40503);
    const start = [{ id: 'a', x: 0, text: 't' }];
    const server = new Server(start);
    const p = new Browser('P', server, start, m), q = new Browser('Q', server, start, m);
    server.clients = [p, q];
    p.change('a', { x: 'von-P' });
    q.change('a', { text: 'von-Q' });
    p.flush();
    q.flush();
    const all = [p, q];
    for (;;) {
      const ready = all.filter((c) => c.outbox.length || c.stream.length || c.replies.length);
      if (!ready.length) break;
      const c = ready[r(ready.length)];
      const pick = r(3);
      if (pick === 0 && c.outbox.length) {
        const part = c.outbox.shift();
        c.replies.push({ part, res: server.receive(c, part, m, { refuse: () => false }) });
      } else if (pick === 1 && c.stream.length) c.onStream(c.stream.shift());
      else if (pick === 2 && c.replies.length) {
        const x = c.replies.shift();
        c.onReply(x.part, x.res);
      }
    }
    const e = server.els.get('a');
    if (e.x !== 'von-P' || e.text !== 'von-Q' || canon(p.els) !== canon(server.els) || canon(q.els) !== canon(server.els)) return { seed, e, p: canon(p.els), q: canon(q.els) };
  }
  return null;
}

// Eine Person, gestörte Verbindung: Der Stand muss am Ende ihrer letzten Eingabe entsprechen. Gleichheit aller Browser reicht
// dafür nicht: Sie könnten auch gemeinsam den falschen Stand haben.
function lastInputWins(m) {
  for (let seed = 1; seed <= 20000; seed++) {
    const r = random(seed * 69069);
    const start = [{ id: 'a', x: 0, y: 0, text: 't' }];
    const server = new Server(start);
    const p = new Browser('P', server, start, m);
    server.clients = [p];
    const want = { ...start[0] };
    const noRefuse = { refuse: () => false };
    const step = () => {
      const moves = [];
      // Wie die Sendekette im Browser: Das nächste Paket geht erst nach der Antwort auf das vorige
      if (p.outbox.length && !p.replies.length) moves.push('out');
      if (p.replies.length) moves.push('reply');
      if (p.stream.length) moves.push('stream');
      if (!moves.length) return false;
      const move = moves[r(moves.length)];
      if (move === 'stream') p.onStream(p.stream.shift());
      else if (move === 'reply') {
        const x = p.replies.shift();
        if (x.lost) p.onLost(x.part);
        else p.onReply(x.part, x.res);
      } else {
        const part = p.next();
        if (!part) return true;
        const fate = r(4);
        if (fate === 0) p.onLost(part);
        else {
          const res = server.receive(p, part, m, noRefuse);
          p.replies.push(fate === 1 ? { part, lost: true } : { part, res });
        }
      }
      return true;
    };
    for (let i = 0, n = 6 + r(24); i < n; i++) {
      const k = ['x', 'y', 'text'][r(3)];
      want[k] = `v${i}`;
      p.change('a', { [k]: `v${i}` });
      if (r(2)) p.flush();
      for (let j = r(3); j > 0; j--) step();
    }
    for (;;) {
      p.flush();
      if (!step() && !p.queue.size) break;
    }
    if (canon(server.els) !== canon(new Map([['a', want]]))) return { seed, want, got: canon(server.els) };
  }
  return null;
}

// Einzelne Regeln, die der Zufall nicht gezielt trifft
function rules(m) {
  const out = [];
  const check = (name, ok) => { if (!ok) out.push(name); };
  const q = new Map();
  const base = { id: 'a', x: 1, tags: ['a'] };
  check('nichts geändert, nichts gesendet', m.enqueue(q, { ...base, tags: ['a'] }, base) === false && q.size === 0);
  m.enqueue(q, { ...base, x: 2 }, base);
  check('nur das geänderte Feld', JSON.stringify(q.get('a')) === '{"op":"patch","id":"a","set":{"x":2},"unset":[]}');
  const inPlace = { id: 'b', x: 1 };
  m.enqueue(q, inPlace, inPlace);
  check('Änderung an Ort und Stelle geht vollständig', q.get('b').op === 'upsert');
  const cleared = new Map();
  m.enqueue(cleared, { ...base, group: undefined }, { ...base, group: 'g' });
  check('auf undefined gesetztes Feld gilt als entfernt', JSON.stringify(cleared.get('a').unset) === '["group"]' && !('group' in cleared.get('a').set));
  check('undefined ohne Vorwert ändert nichts', m.diff(base, { ...base, group: undefined }) === null);
  check('Feld kommt zurück', JSON.stringify(m.diff({ id: 'a', n: undefined }, { id: 'a', n: 0 }).set) === '{"n":0}');
  m.enqueue(q, { id: 'c', x: 1 }, { id: 'c', x: 0, draft: true });
  check('Entwürfe gehen vollständig', q.get('c').op === 'upsert');
  m.enqueue(q, { id: 'a', tags: ['a'] }, { ...base, x: 2 });
  check('entferntes Feld', JSON.stringify(q.get('a').unset) === '["x"]' && !('x' in q.get('a').set));
  // Dateien an Karten: je Datei ein Feld, so geht nur die eigene Änderung hinaus und keine fremde verloren
  const file = (name) => ({ at: 1, mime: 'text/plain', name, size: 1 }), k = { id: 'k', type: 'card', af_dateieins: file('a') };
  const plus = m.diff(k, { ...k, af_dateizwei: file('b') }), minus = m.diff(k, { ...k, af_dateieins: undefined });
  check('Anhang: nur das eigene Feld', Object.keys(plus.set).join() === 'af_dateizwei' && !plus.unset.length && minus.unset.join() === 'af_dateieins' && !Object.keys(minus.set).length);
  check('Anhängen und Entfernen gleichzeitig', JSON.stringify([m.applyPatch(m.applyPatch(k, plus), minus), m.applyPatch(m.applyPatch(k, minus), plus)].map((e) => Object.keys(e).sort().join())) === '["af_dateizwei,id,type","af_dateizwei,id,type"]');
  const patch = (set) => m.stamped({ op: 'patch', id: 'a', set, unset: [] });
  const older = patch({ x: 'alt', y: 1 }), newer = patch({ x: 'neu' });
  const retry = new Map([['a', newer]]);
  m.requeue(retry, older);
  check('erneutes Senden überschreibt Neueres nicht', retry.get('a').set.x === 'neu' && retry.get('a').set.y === 1);
  const first = patch({ x: 1 }), del = m.stamped({ op: 'delete', id: 'a' });
  const gone = new Map();
  m.requeue(gone, first);
  m.requeue(gone, del);
  check('spätere Löschung gewinnt, wenn zwei Pakete scheitern', gone.get('a').op === 'delete');
  // Letzte Eingabe gewinnt, auch wenn ein Paket mit jüngerer Eingabe zusammengefasst wurde (a: Paket 1 und 2, b: später getippt)
  const p1 = m.stamped({ op: 'patch', id: 'k', set: { a: 1 }, unset: [] }), p2 = m.stamped({ op: 'patch', id: 'k', set: { a: 2 }, unset: [] });
  const typed = new Map();
  m.enqueue(typed, { id: 'k', a: 2, b: 1 }, { id: 'k', a: 2 });
  m.requeue(typed, p1);
  m.requeue(typed, p2);
  check('beide scheitern: a behält den neueren Wert', typed.get('k').set.a === 2 && typed.get('k').set.b === 1);
  const p3 = m.stamped({ op: 'patch', id: 'k', set: { a: 1 }, unset: [] }), p4 = m.stamped({ op: 'patch', id: 'k', set: { a: 2 }, unset: [] });
  const typedNew = new Map();
  m.requeue(typedNew, p3);
  m.enqueue(typedNew, { id: 'k', a: 1, b: 1 }, { id: 'k', a: 1 });
  m.supersede(typedNew, p4);
  check('Paket 2 angenommen: Der alte Wert geht nicht mehr raus, die Eingabe schon', !('a' in typedNew.get('k').set) && typedNew.get('k').set.b === 1);
  // Eine Karte, die vor dem Senden nochmals geändert wird, muss ihren Ausgangstext behalten: Sonst ergänzt der Server nicht, was andere schrieben
  const turnedPatch = (turned, set = { type: 'card', title: 'T' }) => Object.assign(patch(set), turned === undefined ? {} : { turned });
  const kept = (first, change) => { const x = new Map([['a', first]]); change(x); return x.get('a'); };
  const move = (x) => m.enqueue(x, { id: 'a', type: 'card', x: 5 }, { id: 'a', type: 'card', x: 1 });
  check('Ausgangstext bleibt bei weiterer Änderung', kept(turnedPatch('alt'), move).turned === 'alt');
  check('auch bei leerem Ausgangstext', kept(turnedPatch(''), move).turned === '');
  const whole = () => Object.assign(m.stamped({ op: 'upsert', el: { id: 'a', type: 'card' } }), { turned: 'alt' });
  check('auch am ganzen Element', kept(whole(), move).turned === 'alt');
  check('auch bei Änderung an Ort und Stelle', kept(turnedPatch('alt'), (x) => { const el = { id: 'a', type: 'card' }; m.enqueue(x, el, el); }).turned === 'alt');
  const early = turnedPatch('alt'), late = turnedPatch('neu'), plain = patch({ x: 9 });
  check('zwei Umwandlungen: der ältere Text zählt', kept(late, (x) => m.requeue(x, early)).turned === 'alt');
  check('gescheiterte Umwandlung nach neuerer Änderung', kept(plain, (x) => m.requeue(x, turnedPatch('alt'))).turned === 'alt');
  check('auch hinter einem neueren ganzen Element', (() => { const o = turnedPatch('alt'), n = m.stamped({ op: 'upsert', el: { id: 'a', type: 'card' } }); return kept(n, (x) => m.requeue(x, o)).turned === 'alt'; })());
  check('Löschen braucht ihn nicht', !('turned' in kept(turnedPatch('alt'), (x) => m.requeue(x, m.stamped({ op: 'delete', id: 'a' })))));
  check('ohne Umwandlung kein Ausgangstext', !('turned' in kept(patch({ x: 1 }), move)));
  const stale = patch({ x: 'alt', y: 1 }), won = patch({ x: 'neu' });
  const waiting = new Map([['a', stale]]);
  m.supersede(waiting, won);
  check('gescheitertes älteres Paket überschreibt angenommenes neueres nicht', !('x' in waiting.get('a').set) && waiting.get('a').set.y === 1);
  const none = new Map([['a', patch({ x: 1 })]]);
  m.supersede(none, m.stamped({ op: 'delete', id: 'a' }));
  check('angenommene Löschung ersetzt ältere Änderung', !none.size);
  const made = m.stamped({ op: 'upsert', el: { id: 'a', x: 1 } }), then = patch({ x: 2 });
  const fresh = new Map([['a', then]]);
  m.requeue(fresh, made);
  check('neues Element bleibt neu, wenn es scheitert', fresh.get('a').op === 'upsert' && fresh.get('a').el.x === 2);
  check('Marke geht nicht über die Leitung', JSON.stringify(m.stamped({ op: 'delete', id: 'a' })) === '{"op":"delete","id":"a"}');
  const rec = new m.Reconciler();
  rec.rebase('h', { id: 'h', hidden: true }, 5);
  check('verborgene Stände bleiben unberührt', rec.view('h', [{ op: 'patch', id: 'h', set: { text: 'x' }, unset: [] }]).el.text === undefined);
  let t = 0;
  const old = new m.Reconciler({ now: () => t });
  old.touch('a', base);
  t = 200000;
  old.sweep(() => true);
  check('offene Einträge bleiben', old.has('a'));
  old.sweep(() => false);
  check('alte Einträge werden vergessen', !old.has('a'));
  let t2 = 0;
  const folds = new m.Reconciler({ now: () => t2, applyOther: applyTable });
  folds.touch('t', { id: 't', rows: ['a', 'b'] });
  for (let i = 0; i < 50; i++) folds.partial({ op: 'tpatch', id: 't', at: 0, val: `v${i}` }, 10 + i);
  t2 = 200000;
  folds.partial({ op: 'tpatch', id: 't', at: 1, val: 'neu' }, 100);
  folds.sweep(() => true);
  check('altes Log wird in die Grundlage übernommen', folds.entries.get('t').log.length === 1 && folds.view('t', []).el.rows.join() === 'v49,neu');
  return out;
}

// Ende des Inkognito-Modus am echten Sync-Modul, ohne Browser: Die Bestätigung einer Texteingabe kommt über den Live-Stream und damit oft
// erst nach der Antwort auf das Paket. Auch dann muss die Nachfrist enden, sonst bleiben Rückfrage und zurückgestellte Kommentare liegen.
async function incognitoEnd() {
  const assert = require('assert');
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
  const posts = [];
  put('fetch', (url, o) => (String(url).endsWith('/ops') ? new Promise((done) => posts.push({ body: JSON.parse(o.body), keepalive: o.keepalive, answer: (status, body) => done({ ok: status < 400, status, headers: { get: () => null }, json: async () => body, clone() { return this; } }) }))
    : Promise.resolve({ ok: true, status: 200, headers: { get: () => null }, json: async () => ({}), clone() { return this; } })));
  const { Sync } = await import(path.join(__dirname, '../public/js/sync.js'));
  const tick = () => new Promise((r) => setTimeout(r, 60));
  const save = { epoch: 'a', seq: 1, savedSeq: 1 };

  // Eingabe getippt und unterwegs, der Modus endet; heldComments: Der Server hat einen Kommentar zurückgestellt
  const start = async ({ ask = false, comment = false } = {}) => {
    posts.length = 0;
    const s = new Sync('b', { id: '1' });
    let asked = 0;
    s.on('incognitoOver', () => asked++);
    s.connected = true;
    s.setIncognito(true);
    const t = s.texts.open({ id: 'n', field: 'text' }, '', []);
    t.asked = 0;
    s.extra = [];
    t.type('Hallo');
    if (comment) s.op({ op: 'comment', action: 'add', id: 'k', text: 'x' });
    s.texts.close(t);
    await tick();
    s.setIncognito(false);
    if (ask) s.asking.add('fremd');
    assert.ok(posts.length === 1 && s.incognitoTail, 'Paket unterwegs, Nachfrist läuft');
    posts[0].answer(200, { ok: true, seq: 1, save, ...(comment ? { heldComments: ['k'] } : {}) });
    await tick();
    assert.ok(s.incognitoTail && !s.asks, 'ohne Bestätigung im Stream läuft die Nachfrist weiter');
    return { s, t, asked: () => asked };
  };
  const confirm = (s, t) => {
    s.handlers.ops = (m) => m.ops.forEach((o) => s.texts.incoming(o, m.seq));
    s.dispatch({ type: 'ops', seq: 2, ops: [{ op: 'upsert', el: { id: 'n', type: 'sticky', text: 'Hallo' }, edits: [{ f: 'text', ops: [{ p: 0, i: 'Hallo' }], opId: t.flying.opId }] }] });
  };

  const ways = {
    'Bestätigung im Stream': confirm,
    'Antwort auf eine Nachfrage': (s, t) => s.dispatch({ type: 'tsync', key: 'n|f|text', seq: 2, text: 'Hallo', acked: t.flying.opId }),
    'Element gelöscht': (s) => s.dispatch({ type: 'tsync', key: 'n|f|text', seq: 2, gone: true }),
    'Rolle geändert': (s) => {
      s.viewOnly = true;
      s.op({ op: 'tsync', id: 'n', field: 'text' });
    },
    Neuverbinden: (s) => {
      s.handlers.hello = () => s.texts.drop('n');
      s.dispatch({ type: 'hello', seq: 2, save: { ...save, seq: 2, savedSeq: 2 } });
    },
  };
  for (const [name, way] of Object.entries(ways)) {
    const x = await start({ ask: true });
    way(x.s, x.t);
    assert.ok(!x.s.incognitoTail && x.s.asks && x.asked() === 1, `${name}: Die Rückfrage kommt genau einmal, ohne weiteres Zutun`);
    x.s.dispatch({ type: 'saved', ...save });
    assert.strictEqual(x.asked(), 1, `${name}: nicht noch einmal`);
  }

  const x = await start({ comment: true });
  confirm(x.s, x.t);
  x.s.dispatch({ type: 'saved', ...save });
  await tick();
  assert.deepStrictEqual(posts.slice(1).map((p) => [p.body.incognito, p.body.ops.map((o) => o.id)]), [[undefined, ['k']]], 'Zurückgestellter Kommentar geht genau einmal und mit Namen hinaus');
  posts[1].answer(200, { ok: true, seq: 3, save });
  await tick();
  assert.ok(posts.length === 2 && !x.s.later.length && !x.s.extra.length, 'danach ist nichts mehr offen');

  // Ein wartendes Paket ist leer geworden, weil Neueres schon angenommen ist: Auch damit endet die Nachfrist
  const y = new Sync('b', { id: '1' }), empty = [];
  let over = 0;
  y.on('incognitoOver', () => over++);
  Object.assign(y, { incognitoTail: true, sending: [empty] });
  y.asking.add('fremd');
  await y.post(empty);
  assert.ok(over === 1 && !y.incognitoTail, 'leeres Paket beendet die Nachfrist');
  console.log('Ende des Inkognito-Modus: bestanden');
  // Mehrere Gründe in einer Antwort: jeder einmal, ein älterer Server nennt nur einen
  for (const [reply, want] of [[{ blocked: 'modLock', reasons: ['layerLock', 'modLock'] }, 'layerLock modLock'], [{ blocked: 'modLock' }, 'modLock'], [{ blocked: 'incognito', reasons: ['a', 'b'] }, 'a b incognito'], [{}, '']]) {
    const s = new Sync('b', { id: '1' }), heard = [];
    s.on('blocked', (why) => heard.push(why));
    posts.length = 0;
    s.connected = true;
    s.op({ op: 'layers', layers: [] });
    await tick();
    posts[0].answer(200, { ok: true, seq: 1, save, ...reply });
    await tick();
    assert.strictEqual(heard.join(' '), want);
  }
  await sending(Sync, posts, tick, assert);
  console.log('Senden bei Störungen: bestanden');
}

// Was mit Paketen geschieht, deren Ausgang unklar ist, und was beim Verlassen der Seite noch hinausgeht
async function sending(Sync, posts, tick, assert) {
  const ids = (p) => p.body.ops.map((o) => (o.el || o).id);
  const note = (id, more) => ({ id, type: 'sticky', x: 0, ...more });
  const hello = (epoch, seq) => ({ type: 'hello', seq, save: { epoch, seq, savedSeq: seq } });
  const fresh = () => {
    posts.length = 0;
    const s = new Sync('b', { id: '1' });
    s.renewed = 0;
    s.renew = () => {
      s.renewed++;
      s.greeting = true;
    };
    s.dispatch(hello('a', 5));
    return s;
  };
  const good = (seq, more) => ({ ok: true, seq, save: { epoch: 'a', seq, savedSeq: 0 }, ...more });

  // Übernommen, aber die Antwort ging verloren: dasselbe Paket mit derselben Kennung, Neueres wartet und mischt sich nicht hinein
  let s = fresh();
  s.upsert(note('n1'));
  s.op({ op: 'comment', action: 'add', id: 'k', text: 'x' });
  await tick();
  assert.ok(posts.length === 1 && /^[\w-]{8,}$/.test(posts[0].body.packet) && posts[0].body.ops[1].key, 'Paket und Beitrag tragen eine Kennung');
  s.upsert(note('n2'));
  await tick();
  posts[0].answer(502, {});
  await tick();
  assert.ok(posts.length === 1 && s.sending.length === 1 && s.queue.has('n2') && s.saveState().state === 'error', 'Neueres wartet hinter dem Paket mit unklarem Ausgang');
  s.dispatch(hello('a', 6));
  await tick();
  assert.deepStrictEqual(posts[1].body, posts[0].body, 'Die Wiederholung ist unverändert');
  posts[1].answer(200, good(6, { known: true }));
  await tick();
  assert.ok(posts.length === 3 && ids(posts[2]).join() === 'n2' && posts[2].body.packet !== posts[0].body.packet, 'danach das Neuere mit eigener Kennung');
  posts[2].answer(200, good(7));
  await tick();
  assert.ok(!s.unsaved || s.save.ackSeq === 7, 'nichts bleibt liegen');
  assert.strictEqual(s.sending.length + s.queue.size + s.extra.length, 0);

  // Der Server hat das Paket schon ausgeführt, die verlorene Antwort trug aber mehr: den gültigen Stand holen
  s.upsert(note('n3'));
  await tick();
  posts[3].answer(200, good(8, { known: true, renew: true }));
  await tick();
  assert.strictEqual(s.renewed, 1, 'gültigen Stand geholt');

  // Bestätigt, dann erst kommt eine Begrüßung von davor: verwerfen und neu anfordern. Ein neu geladenes Board zählt von vorn.
  s = fresh();
  let greeted = 0;
  s.on('hello', () => greeted++);
  s.upsert(note('n1'));
  await tick();
  posts[0].answer(200, good(9));
  await tick();
  s.dispatch(hello('a', 7));
  assert.ok(greeted === 0 && s.renewed === 1, 'veraltete Begrüßung gilt nicht');
  s.upsert(note('n2'));
  await tick();
  assert.strictEqual(posts.length, 1, 'bis zur Begrüßung geht nichts hinaus');
  s.dispatch(hello('a', 9));
  await tick();
  assert.ok(greeted === 1 && posts.length === 2, 'die neue gilt, danach geht es weiter');
  posts[1].answer(200, good(10));
  await tick();
  s.dispatch(hello('b', 1));
  assert.ok(greeted === 2 && s.renewed === 1, 'neuer Zähler nach einem Neustart des Servers');

  // Der Server kennt die Verbindung nicht mehr: neu verbinden statt weiter abzuwarten
  s = fresh();
  s.upsert(note('n1'));
  await tick();
  posts[0].answer(409, { code: 'not_connected' });
  await tick();
  assert.strictEqual(s.renewed, 1, 'verbindet neu');
  s.dispatch(hello('a', 5));
  await tick();
  assert.ok(posts.length === 2 && posts[1].body.packet === posts[0].body.packet, 'und sendet danach dasselbe Paket');
  posts[1].answer(200, good(6));

  // Verlassen der Seite: auch, was in der Kette noch wartet, und nichts doppelt
  s = fresh();
  s.upsert(note('n1'));
  await tick();
  s.upsert(note('n2', { text: 'ü'.repeat(20000) }));
  await tick();
  s.upsert(note('n3', { text: 'ü'.repeat(20000) }));
  assert.strictEqual(posts.length, 1);
  assert.ok(s.hasLargePacket(), 'gezählt werden Bytes, nicht Zeichen');
  s.flushNow();
  assert.deepStrictEqual(posts.map((p) => [ids(p).join(), p.keepalive]), [['n1', true], ['n2', true], ['n3', false]], 'alles geht hinaus, keepalive nur bis zur Grenze');
  s.flushNow();
  posts.slice().forEach((p, i) => p.answer(200, good(6 + i)));
  await tick();
  assert.ok(posts.length === 3 && !s.sending.length, 'die Kette sendet nichts noch einmal');

  // Ziehen einer großen Auswahl über eine langsame Leitung: Während ein Paket unterwegs ist, entstehen keine weiteren. Die Zwischenstände fassen sich
  // zusammen, und der Aufwand je Antwort wächst mit der Zahl der Elemente, nicht mit ihrem Quadrat.
  {
    const count = 2000, steps = 25;
    s = fresh();
    let reads = 0, most = 0, seq = 5;
    const els = Array.from({ length: count }, (_, i) => note(`z${i}`, { w: 10 })), server = new Map();
    const answer = async () => {
      const part = s.sending[0], post = posts.at(-1);
      // Zugriffe auf die Operationen zählen statt Zeit zu messen
      part.forEach((o, i) => (part[i] = new Proxy(o, { get: (x, k) => (reads++, x[k]) })));
      for (const o of post.body.ops) server.set((o.el || o).id, { ...server.get((o.el || o).id), ...(o.el || o.set) });
      post.answer(200, good(++seq));
      await tick();
    };
    for (let step = 1; step <= steps; step++) {
      els.forEach((el, i) => {
        const next = { ...el, x: step };
        s.upsert(next, el);
        els[i] = next;
      });
      await tick();
      most = Math.max(most, s.sending.length);
      if (step % 5 === 0) await answer();
    }
    assert.strictEqual(most, 1, 'höchstens ein Paket unterwegs');
    while (s.sending.length) await answer();
    assert.ok(posts.length <= steps / 5 + 1, `${posts.length} Pakete statt ${steps}`);
    assert.ok(reads < posts.length * count * 60, `Aufwand je Antwort wächst gerade: ${reads} Zugriffe`);
    assert.ok(els.every((el) => server.get(el.id).x === steps) && !s.queue.size, 'der letzte Stand ist angekommen');
  }

  // Viele Änderungen an Tabellen: in Paketen, die der Server annimmt, vollständig und in der Reihenfolge
  {
    s = fresh();
    for (let i = 0; i < 400; i++) s.op({ op: 'tpatch', id: 'tab', cells: [[i, 0, `z${i}`]] });
    await tick();
    const got = [];
    let last = 0, most = 0;
    for (let seq = 6; s.sending.length && seq < 30; seq++) {
      assert.ok(posts.length > last, 'das nächste Paket geht hinaus');
      last = posts.length;
      const { ops } = posts.at(-1).body;
      most = Math.max(most, ops.length);
      got.push(...ops.map((o) => o.cells[0][0]));
      posts.at(-1).answer(200, good(seq));
      await tick();
    }
    assert.ok(most <= 150 && got.length === 400 && got.every((r, i) => r === i), `Pakete bis ${most}, ${got.length} Änderungen`);
  }

  // Umbauten einer großen Tabelle kosten den Server mehr als einzelne Zellen: Davon kommen weniger in ein Paket
  {
    const TableOps = globalThis.TableOps = require('../public/js/table-ops.js');
    const prev = { id: 'gross', type: 'table', rows: 200, cols: 50, cells: Array.from({ length: 200 }, () => Array(50).fill('Text '.repeat(40))), styles: [] };
    s = fresh();
    for (let i = 0; i < 60; i++) s.op({ op: 'tstruct', id: 'gross', action: 'insertRows', at: 0, count: 1, prev });
    s.flush();
    assert.ok(s.sending.length > 1 && s.sending.every((part) => part.length * TableOps.work(prev, part[0]) <= 1.5e6) && s.sending.flat().length === 60, 'Aufwand je Paket');
    clearTimeout(s.flushTimer);
  }

  await inOrder(fresh, good, posts, tick, assert);

  // Eigener ganzer Stand einer Tabelle, laut Live-Stream mit Nummer 6 ausgeführt. Die Antwort kommt erst nach einem Neustart und trägt eine spätere Nummer: Ein
  // Umbau dazwischen gilt trotzdem noch als neu.
  {
    const table = { id: 't', type: 'table', x: 0, y: 0, w: 100, h: 90, rows: 2, cols: 1, cells: [['a'], ['b']] };
    s = fresh();
    s.upsert(table);
    s.flush();
    await tick();
    s.dispatch({ type: 'took', seq: 6, packet: posts[0].body.packet });
    posts[0].answer(200, good(1008, { known: true }));
    await tick();
    assert.strictEqual(s.structSeen.get('t'), 6, 'was schon feststand, bekommt keine spätere Nummer');
    s.sending = [];
    clearTimeout(s.retryTimer);
  }

  // Nach einem Neustart sieht die Tabelle aus wie zuletzt bekannt, weil sich zwei fremde Umbauten seither aufheben. Die Begrüßung nennt sie, sie stecken aber schon
  // im verglichenen Stand: Die offene Zelle bleibt, wo sie ist.
  {
    const table = { id: 't', type: 'table', x: 0, y: 0, w: 100, h: 90, rows: 3, cols: 1, cells: [['a'], ['b'], ['c']] };
    s = fresh();
    s.lastSeq = s.streamSeq = 5;
    s.merge.remote({ op: 'upsert', el: table }, 5);
    s.op({ op: 'tpatch', id: 't', cells: [[1, 0, 'b!']], opId: 'e1', prev: table, sb: 5 });
    s.streamSeq = 1007;
    const swap = { action: 'orderRows', at: 0, order: [1, 0] };
    s.on('struct', ({ op, seq }) => s.structBeside(op, seq));
    s.catchUp({ structs: [{ id: 't', from: 1005, list: [{ seq: 1006, ...swap }, { seq: 1007, action: 'orderRows', at: 1, order: [1, 0] }] }], structFrom: 1005, board: { elements: { t: table } } });
    assert.deepStrictEqual(s.pendingOps().find((o) => o.op === 'tpatch').cells, [[1, 0, 'b!']], 'nicht noch einmal umgezogen');
    s.sending = [];
    clearTimeout(s.flushTimer);
  }

  // Ganz übernommen, gemeldet im Live-Stream oder in der Begrüßung: Die Wiederholung nennt den Stand
  for (const greeted of [false, true]) {
    s = fresh();
    s.upsert(note('n', { x: 5 }), note('n'));
    s.flush();
    await tick();
    const { packet } = posts[0].body, stand = { epoch: 'e1', seq: 3 };
    if (!greeted) s.dispatch({ type: 'took', seq: 6, packet, stand });
    else s.catchUp({ took: [packet], stands: { [packet]: stand, anderes: { epoch: 'e1', seq: 9 } }, board: { elements: {} } });
    posts[0].answer(502, {});
    await tick();
    s.retry();
    await tick();
    assert.deepStrictEqual([posts[1].body.packet, posts[1].body.done], [packet, stand], 'der Server erfährt, bis wohin es gespeichert sein muss');
    posts[1].answer(200, good(6, { known: true }));
    await tick();
  }

  // Aus einem Paket fiel etwas weg (hier ein inzwischen gelöschtes Element), und die Antwort bleibt aus: Der Umbau der Tabelle steht trotzdem fest und zählt im
  // nächsten ganzen Stand nicht doppelt. Das Übrige klärt die Wiederholung: Was gelöscht war, kommt mit der eigenen Änderung zurück.
  for (const undone of [[], ['e1']]) {
    const table = { id: 't', type: 'table', x: 0, y: 0, w: 100, h: 90, rows: 2, cols: 1, cells: [['a'], ['b']] }, insert = { action: 'insertRows', at: 1, count: 1 };
    s = fresh();
    s.upsert(note('n', { x: 5 }), note('n'));
    s.op({ op: 'tstruct', id: 't', ...insert, opId: 'e1', prev: table, sb: 5 });
    s.op({ op: 'tpatch', id: 't', cells: [[2, 0, 'b!']], opId: 'e2', sb: 5 });
    await tick();
    const { packet } = posts[0].body, back = [];
    s.on('structBack', ({ structs }) => back.push(...structs));
    s.dispatch({ type: 'took', seq: 6, part: packet, tables: ['t'], undone });
    const rows = () => s.resolved('t').el.cells.map((r) => r[0]).join('|');
    assert.deepStrictEqual([rows(), s.openOps('t').length, s.openOps('n').length, back.map((x) => x.action)], undone.length ? ['a|b!', 0, 1, ['deleteRows']] : ['a||b!', 0, 1, []]);
    s.incoming({ op: 'upsert', el: { ...table, rows: 3, cells: [['a'], ['neu'], ['b!']] } }, 7);
    assert.strictEqual(rows(), 'a|neu|b!', 'nichts doppelt');
    posts[0].answer(502, {});
    await tick();
    s.retry();
    await tick();
    assert.deepStrictEqual([posts[1].body.packet, posts[0].body.done, posts[1].body.done], [packet, undefined, undefined], 'nur zum Teil übernommen: Der Server führt es nach einem Neustart noch einmal aus und nennt die Ablehnung');
    posts[1].answer(200, good(6, { known: true, gone: ['n'], ...(undone.length ? { undone } : {}) }));
    await tick();
    assert.deepStrictEqual([rows(), posts[2]?.body.ops.map((o) => [o.op, o.el?.x])], ['a|neu|b!', [['upsert', 5]]], 'das gelöschte Element kommt zurück');
    s.sending = [];
    clearTimeout(s.retryTimer);
  }

  // Zu langsam angekommen (408): nichts ist verloren
  s = fresh();
  s.upsert(note('n1'));
  await tick();
  posts[0].answer(408, { error: 'x' });
  await tick();
  assert.ok(s.sending.length === 1 && s.unsaved, 'zu langsam: bleibt stehen');
  s.sending = [];
  clearTimeout(s.retryTimer);

  // Long-Polling: Beim Abholen nennt der Browser den Kanal seiner Begrüßung
  {
    const real = globalThis.fetch, polls = [];
    globalThis.fetch = (url) => {
      const reply = (body) => ({ ok: true, status: 200, headers: { get: () => null }, json: async () => body, clone() { return this; } });
      if (String(url).includes('/events')) return Promise.resolve(reply({ messages: [hello('p', 1)], channel: `kanal${polls.length + 1}` }));
      return new Promise((done) => polls.push({ url: String(url), done: (body) => done(reply(body)) }));
    };
    const p = new Sync('b', { id: '1' });
    let got = 0;
    p.on('ops', () => got++);
    p.connectPoll();
    await tick();
    p.connectPoll();
    await tick();
    assert.deepStrictEqual(polls.map((x) => new URL(x.url, 'http://x').searchParams.get('channel')), ['kanal1', 'kanal2'], 'Kennung des Kanals');
    polls[0].done({ messages: [{ type: 'ops', seq: 2, ops: [] }] });
    await tick();
    assert.strictEqual(got, 0);
    p.close();
    globalThis.fetch = real;
  }

  // Nur der Kommentar scheiterte: Genau er kommt noch einmal, mit derselben Kennung
  s = fresh();
  s.upsert(note('n1'));
  s.op({ op: 'comment', action: 'add', id: 'k', text: 'x' });
  await tick();
  const { key } = posts[0].body.ops[1];
  posts[0].answer(200, good(6, { again: [key] }));
  await tick();
  assert.ok(s.unsaved && posts.length === 1, 'nach einer Pause, bis dahin gilt er als offen');
  await new Promise((r) => setTimeout(r, 2100));
  assert.ok(posts.length === 2 && posts[1].body.ops.length === 1 && posts[1].body.ops[0].key === key, 'nur der Kommentar');
  posts[1].answer(200, good(7));
  await tick();

  // Endgültig abgelehnte Beiträge kommen mit Text zurück, die übrigen nicht; bei einem ganz abgelehnten Paket alle
  const refused = [];
  s = fresh();
  s.on('commentsRefused', (x) => refused.push([x.ops.map((o) => o.text), x.error]));
  for (const text of ['eins', 'zwei']) s.op({ op: 'comment', action: 'add', id: 'k', text });
  s.op({ op: 'comment', action: 'resolve', id: 'k', on: true });
  await tick();
  posts.at(-1).answer(200, good(8, { refusedComments: [posts.at(-1).body.ops[1].key], error: 'zu lang' }));
  await tick();
  assert.deepStrictEqual(refused, [[['zwei'], 'zu lang']]);
  s.op({ op: 'comment', action: 'add', id: 'k', text: 'drei' });
  await tick();
  posts.at(-1).answer(403, { error: 'nein' });
  await tick();
  assert.deepStrictEqual(refused[1], [['drei'], 'nein']);

  // Mehr als 50 Kommentare nimmt der Server je Paket nicht an: Der Rest geht im nächsten
  s = fresh();
  for (let i = 0; i < 60; i++) s.op({ op: 'comment', action: 'add', id: 'k', text: String(i) });
  await tick();
  const before = posts.length, first = posts.at(-1).body.ops.length;
  posts.at(-1).answer(200, good(9));
  await tick();
  assert.deepStrictEqual([first, posts.length - before, posts.at(-1).body.ops.length], [50, 1, 10]);
  posts.at(-1).answer(200, good(10));
  await tick();
}

// Reihenfolge zwischen den beiden Schlangen des Browsers. Der echte Server rechnet: Egal wie lange Antworten dauern und welche Pakete dabei entstehen,
// am Ende steht dasselbe da, wie wenn jede Änderung sofort und einzeln angekommen wäre.
async function inOrder(fresh, good, posts, tick, assert) {
  process.env.LOG_LEVEL = 'silent';
  require('./failed-ops');
  const db = require('../lib/db');
  db.query = async () => ({ rows: [], rowCount: 0 });
  const boards = require('../lib/boards'), TableOps = globalThis.TableOps = require('../public/js/table-ops.js');
  const sticky = (id, o) => ({ id, type: 'sticky', x: 0, y: 0, w: 9, h: 9, z: 1, text: '', author: '', ...o });
  const card = (id, o) => ({ id, type: 'card', x: 0, y: 0, w: 9, h: 9, z: 1, title: id, ...o });
  const sheet = () => ({ id: 't', type: 'table', x: 0, y: 0, w: 90, h: 90, z: 1, rows: 3, cols: 3, cells: Array.from({ length: 3 }, () => ['', '', '']), styles: [] });
  const field = (n) => ({ op: 'cardFields', action: 'add', item: { id: `cf_feld${n}`, name: `F${n}`, type: 'text' } });
  const server = () => {
    const b = { id: 'b', session: {}, elements: new Map(), owners: new Map(), dirty: new Set(), deleted: new Set(), trash: new Map(), timer: 1, opSeq: 1, tableSeen: new Set(), seq: 0 };
    const who = { res: { poll: true, push() {} }, user: { name: 'P', clientId: 'c' }, role: 'editor', uid: '1' };
    b.take = (ops) => {
      boards.cache.set('b', b);
      return boards.applyOps(b, boards.expandPatches(b, JSON.parse(JSON.stringify(ops)), '1'), who);
    };
    b.shown = () => JSON.stringify([[...b.elements.values()].map(({ updatedAt, ...e }) => e).sort((p, q) => (p.id < q.id ? -1 : 1)), (b.session.cardFields || []).map((f) => f.id)]);
    return b;
  };
  const turn = () => new Promise((r) => setImmediate(r));

  // Der Import legt Felder an und gleich danach Karten, die sie benutzen, während ein Paket unterwegs ist
  let s = fresh(), b = server();
  s.upsert(sticky('vorher'));
  await tick();
  s.op(field(1000));
  s.flush();
  s.upsert(card('karte', { cf_feld1000: 'Wert' }));
  const drain = async () => {
    for (let i = 0, n = 0; s.sending.length && i < 50; i++) {
      for (; n < posts.length; n++) {
        b.take(posts[n].body.ops);
        posts[n].answer(200, good(6 + n));
      }
      await tick();
    }
  };
  await drain();
  assert.strictEqual(b.elements.get('karte')?.cf_feld1000, 'Wert', 'Feldwerte aus dem Import kommen an');

  // Tippen, Editor schließen, rückgängig
  s = fresh();
  b = server();
  b.take([{ op: 'upsert', el: sticky('n') }]);
  s.upsert(sticky('vorher'));
  await tick();
  s.op({ op: 'ttext', id: 'n', field: 'text', ops: [{ p: 0, i: 'Hallo' }], base: 1e9, opId: 'x1' });
  s.upsert(sticky('n'), sticky('n', { text: 'Hallo' }));
  await drain();
  assert.strictEqual(b.elements.get('n').text, '', 'Rückgängig gilt nach dem Tippen');

  // Wer auf flush wartet, wartet auch auf das Folgepaket
  s = fresh();
  s.upsert(sticky('a'));
  await tick();
  s.upsert(sticky('b'));
  let done = false;
  s.flush().then(() => (done = true));
  posts[0].answer(200, good(6));
  await tick();
  assert.ok(posts.length === 2 && !done, 'das Folgepaket ist noch unterwegs');
  posts[1].answer(200, good(7));
  await tick();
  assert.ok(done, 'jetzt ist alles beantwortet');

  // Beim Ziehen ändert sich nichts daran, dass Zwischenstände zusammenfallen, auch wenn daneben jemand abstimmt oder kommentiert
  s = fresh();
  s.upsert(sticky('a'));
  await tick();
  for (let i = 1; i < 50; i++) {
    s.upsert(sticky('a', { x: i }), sticky('a', { x: i - 1 }));
    s.op({ op: 'vote', elId: 'anderes', delta: 1 });
  }
  posts[0].answer(200, good(6));
  await tick();
  assert.ok(posts.length === 2 && posts[1].body.ops.filter((o) => o.op === 'patch').length === 1 && !s.unsent().length, 'ein Paket, ein Stand');
  posts[1].answer(200, good(7));
  await tick();

  let seed = 11;
  const rnd = (n) => {
    seed = (seed * 1103515245 + 12345) % 2147483648;
    return Math.floor(seed / 2147483648 * n);
  };
  for (let round = 0; round < 400; round++) {
    s = fresh();
    b = server();
    const direct = server(), els = new Map(), trace = [];
    const seen = { n: 0, seq: 5 };
    const both = (op) => {
      trace.push(JSON.stringify(op));
      const reply = direct.take([op]);
      assert.ok(!reply.blocked && !reply.refused, `der Ablauf ist erlaubt: ${trace.at(-1)} ${JSON.stringify(reply)}`);
    };
    const put = (next, prev) => {
      both(prev ? { op: 'patch', id: next.id, set: Object.fromEntries(Object.entries(next).filter(([k, v]) => JSON.stringify(v) !== JSON.stringify(prev[k]))), unset: [] } : { op: 'upsert', el: next });
      s.upsert(next, prev);
      els.set(next.id, next);
    };
    let fields = 0;
    for (let i = 0; i < 30; i++) {
      const id = ['n', 'm', 'k', 't'][rnd(4)], el = els.get(id);
      const kind = rnd(8);
      if (!el) put(id === 't' ? sheet() : id === 'k' ? card('k') : sticky(id));
      else if (kind === 0) {
        both({ op: 'delete', id });
        s.remove(id, el);
        els.delete(id);
      } else if (kind === 1) {
        const op = field(1000 + fields++);
        both(op);
        s.op(op);
      } else if (kind === 2 || kind === 3) put({ ...el, x: el.x + 1 + rnd(5) }, el);
      else if (id === 't') {
        const op = kind === 4 && el.rows < 8 ? { op: 'tstruct', id, action: 'insertRows', at: rnd(el.rows + 1), count: 1, opId: `o${round}-${i}` }
          : { op: 'tpatch', id, cells: [[rnd(3), rnd(3), `z${i}`]], opId: `o${round}-${i}` };
        const next = op.op === 'tstruct' ? TableOps.applyStruct(el, op) : TableOps.applyPatch(el, op);
        if (kind === 5) put({ ...el, cells: el.cells.map((row, r) => row.map((c, k) => (r === 0 && k === 0 ? `ganz${i}` : c))) }, el);
        else {
          both(op);
          s.op({ ...op, prev: el });
          els.set(id, next);
        }
      } else if (id === 'k') put({ ...el, ...(fields ? { [`cf_feld${1000 + rnd(fields)}`]: `w${i}` } : { title: `t${i}` }) }, el);
      else if (kind < 6) {
        // Höchstens eine Eingabe je Text ist unterwegs, wie bei TextSession
        const open = [...s.sending.flat(), ...s.unsent()].some((o) => o.op === 'ttext' && o.id === id);
        if (open) continue;
        const op = { op: 'ttext', id, field: 'text', ops: [{ p: 0, i: `s${i}` }], base: 1e9, opId: `x${round}-${i}` };
        both(op);
        s.op(op);
        els.set(id, { ...el, text: `s${i}${el.text}` });
      } else put({ ...el, text: `ganz${i}` }, el);
      // Antworten kommen irgendwann
      if (rnd(3) === 0) s.flush();
      if (rnd(3) === 0) {
        await turn();
        for (; seen.n < posts.length; seen.n++) {
          b.take(posts[seen.n].body.ops);
          posts[seen.n].answer(200, good(++seen.seq));
        }
        for (let k = 0; k < 3; k++) await turn();
      }
    }
    for (let k = 0; k < 100 && (s.sending.length || s.pending); k++) {
      s.flush();
      await turn();
      for (; seen.n < posts.length; seen.n++) {
        b.take(posts[seen.n].body.ops);
        posts[seen.n].answer(200, good(++seen.seq));
      }
      await turn();
    }
    clearTimeout(s.flushTimer);
    assert.strictEqual(b.shown(), direct.shown(), `Ablauf ${round}:\n${trace.join('\n')}\nPakete:\n${posts.map((p) => JSON.stringify(p.body.ops)).join('\n')}`);
  }
  console.log('Reihenfolge der Änderungen: bestanden');
}

(async () => {
  const m = await import(path.join(__dirname, '../public/js/merge.js'));
  let failed = false;
  await incognitoEnd();
  const SETS = [
    ['Felder', {}],
    ['Anlegen und Löschen', { structure: true }],
    ['Tabellen', { tables: true }],
    ['Ablehnungen', { structure: true, refuse: true }],
    ['Verlorene Pakete', { flaky: true, structure: true }],
    ['Wiederverbinden', { reconnect: true, structure: true }],
    ['alles zusammen', { flaky: true, structure: true, tables: true, refuse: true, reconnect: true }],
    ['Feldänderungen', { fields: 'all', structure: true, tables: true, refuse: true }],
    ['Feldänderungen mit Störungen', { fields: 'some', flaky: true, structure: true, tables: true, refuse: true, reconnect: true }],
  ];
  for (const [name, opts] of SETS) {
    let bad = null, count = 0;
    for (let seed = 1; seed <= RUNS; seed++) {
      const f = run(seed, m, opts);
      if (f) {
        count++;
        bad = bad || f;
      }
    }
    console.log(`${name}: ${RUNS} Abläufe, ${count} Abweichungen`);
    if (bad) {
      failed = true;
      if (process.env.SYNC_TRACE) console.error(JSON.stringify({ seed: bad.seed, client: bad.client, want: bad.want, got: bad.got }, null, 1) + '\n' + bad.trace.join('\n'));
    }
  }
  const lost = noLostFields(m);
  console.log(lost ? `Verlorene Felder: ${JSON.stringify(lost)}` : 'Verschiedene Felder: nichts verloren');
  const stale = lastInputWins(m);
  console.log(stale ? `Letzte Eingabe verloren: ${JSON.stringify(stale)}` : 'Letzte Eingabe gewinnt: bestanden');
  const broken = rules(m);
  console.log(broken.length ? `Regeln verletzt: ${broken.join('; ')}` : 'Einzelregeln: bestanden');
  process.exit(failed || lost || stale || broken.length ? 1 : 0);
})();
