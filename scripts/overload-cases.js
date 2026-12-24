'use strict';
// Aufwand und Arbeitsspeicher: Große Eingaben dürfen den Server nicht aufhalten, und was ehrlich gebraucht wird, muss weiter gehen. Gezählt werden Zugriffe
// und Aufrufe statt Zeit, damit langsame Rechner nichts ändern. inMemory läuft in test-board-ops.js, http in test-robust.js, live in test-live.js.
const assert = require('assert');
const nodeHttp = require('http');

const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const until = async (what, fn, ms = 8000) => {
  for (const from = Date.now(); !fn();) {
    if (Date.now() - from > ms) assert.fail(`${what}: nach ${ms} ms nicht eingetreten`);
    await wait(10);
  }
};
// Zählt, wie oft fn die Methode name von obj aufruft
function calls(obj, name, fn) {
  const real = obj[name];
  let n = 0;
  obj[name] = function (...a) {
    n++;
    return real.apply(this, a);
  };
  try {
    fn();
  } finally {
    obj[name] = real;
  }
  return n;
}
// Map, die zählt, wie viele Einträge gelesen werden
class Counted extends Map {
  get(k) {
    this.reads = (this.reads || 0) + 1;
    return super.get(k);
  }
  * values() {
    for (const v of super.values()) {
      this.reads = (this.reads || 0) + 1;
      yield v;
    }
  }
}
let seed = 7;
const rnd = (n) => {
  seed = (seed * 1103515245 + 12345) % 2147483648;
  return Math.floor(seed / 2147483648 * n);
};
const grid = (n, f) => Array.from({ length: n }, (_, i) => f(i));

/* ================ Auf dem Board im Speicher ================ */

async function inMemory({ board, person, send, card, frame }) {
  const db = require('../lib/db'), boards = require('../lib/boards'), TableOps = require('../public/js/table-ops.js'), ConcealOps = require('../public/js/conceal-ops.js');
  const note = (id, o = {}) => ({ id, type: 'sticky', x: 0, y: 0, w: 100, h: 100, text: id, z: 1, author: '', ...o });
  const table = (rows, cols) => ({ id: 't', type: 'table', x: 0, y: 0, w: 400, h: 300, z: 1, rows, cols, cells: grid(rows, () => grid(cols, () => '')), styles: [] });
  // Begrüßung ganz abholen: alle Stücke, wie sie entstehen
  const pieces = (parts) => parts.flatMap((p) => {
    const out = [];
    if (typeof p !== 'function') return [p];
    for (let x = p(); x; x = p()) out.push(x);
    return out;
  });
  const plain = (b) => JSON.parse(JSON.stringify([...b.elements.values()].map(({ updatedAt, ...e }) => e)));

  /* ---- Tabellen: Zelländerungen eines Pakets gehen in einem Schritt, mit demselben Ergebnis wie nacheinander ---- */
  {
    const b = board([table(200, 50)]), ed = person(b, 2, 'editor');
    const n = calls(TableOps, 'applyPatch', () => send(b, ed, ...grid(400, (i) => ({ op: 'tpatch', id: 't', cells: [[i % 200, i % 50, `w${i}`]], opId: `o${i}` }))));
    assert.ok(n <= 2, `400 Zellen in einem Schritt, nicht in ${n}`);
    assert.strictEqual(b.elements.get('t').cells[199][49], 'w399');
    // Woraus eine Änderung besteht, sagt nur der Server: Mitgeschicktes liefe an der Prüfung von Inhalten vorbei
    const long = 'x'.repeat(900), huge = grid(10000, (i) => [Math.floor(i / 50), i % 50, long]);
    const inside = { op: 'upsert', el: { id: 'fremd', type: 'sticky', x: 0, y: 0, w: 100, h: 100, z: 1, text: 'x' } };
    for (const [what, parts] of [['eine Liste', [inside, inside]], ['eine Zahl', 5], ['ein Text', 'ab']]) {
      send(b, ed, { op: 'tpatch', id: 't', cells: huge, parts });
      assert.strictEqual(b.elements.get('t').cells[199][49], 'w399', `${what}: zu groß, also abgelehnt`);
      assert.ok(!b.elements.has('fremd'), `${what} als Teile: ohne Wirkung`);
      send(b, ed, { op: 'tpatch', id: 't', cells: [[0, 1, 'gut']], parts });
      assert.strictEqual(b.elements.get('t').cells[0][1], 'gut', `${what}: Die Änderung selbst gilt`);
    }
    for (let round = 0; round < 40; round++) {
      const ops = grid(30, (i) => (rnd(12) ? { op: 'tpatch', id: 't', opId: `r${round}-${i}`, ...(rnd(3) ? { cells: [[rnd(5), rnd(5), `t${i}`], [rnd(5), rnd(5), `u${i}`]] } : {}), ...(rnd(3) ? {} : { styles: [[rnd(5), rnd(5), rnd(3) ? { b: 1 } : null]] }) }
        : { op: 'tstruct', id: 't', action: rnd(2) ? 'insertRows' : 'deleteRows', at: rnd(4), count: 1 }));
      const one = board([table(5, 5)]), many = board([table(5, 5)]);
      send(one, person(one, 2, 'editor'), ...ops);
      const who = person(many, 2, 'editor');
      for (const o of ops) send(many, who, o);
      assert.deepStrictEqual(plain(one), plain(many), 'gemeinsam wie einzeln');
    }
    // Umbauten lassen sich nicht zusammenfassen. Über der Grenze kommt der gültige Stand zurück, darunter geht alles
    const c = board([table(200, 50)]), who = person(c, 2, 'editor'), swap = (k) => grid(k, (i) => ({ op: 'tstruct', id: 't', action: i % 2 ? 'insertRows' : 'deleteRows', at: 0, count: 1 }));
    assert.ok(!send(c, who, ...swap(150)).blocked, 'so viel schickt der Browser höchstens in einem Paket');
    let reply;
    const work = calls(TableOps, 'applyStruct', () => (reply = send(c, who, ...swap(1000))));
    assert.ok(work <= 200 && reply.blocked === 'tooMany' && reply.revert?.some((o) => (o.el || o).id === 't'), `Umbauten sind begrenzt: ${work}`);
  }

  /* ---- Tabellen mit viel Text: Eine Änderung liest nur, was sich ändert ---- */
  {
    const { sanitizeElement, sanitizeTable } = require('../lib/sanitize');
    const full = (rows, cols, length, id = 't') => ({ ...table(rows, cols), id, cells: grid(rows, () => grid(cols, () => 'ä'.repeat(length))) });
    // Zeichen, die fn als JSON schreibt: So liest der Server die Texte
    const written = (fn) => {
      const real = JSON.stringify;
      let n = 0;
      JSON.stringify = (...a) => {
        const out = real(...a);
        n += out?.length || 0;
        return out;
      };
      try {
        fn();
      } finally {
        JSON.stringify = real;
      }
      return n;
    };
    const size = 500 * 1000;
    const typing = grid(300, (i) => ({ op: 'ttext', id: 't', cell: [Math.floor(i / 50), i % 50], base: 1e15, opId: `o${i}`, ops: [{ p: 0, i: 'x' }] }));
    const turns = grid(300, (i) => ({ op: 'tpatch', id: i % 2 ? 't' : 'v', cells: [[0, 0, `x${i}`]], opId: `o${i}` }));
    for (const [what, ops] of [['Tippen in vielen Zellen', typing], ['abwechselnd in zwei Tabellen', turns]]) {
      const b = board([full(10, 50, 1000), full(1, 1, 0, 'v')]), who = person(b, 2, 'editor');
      let reply;
      const n = written(() => (reply = send(b, who, ...ops)));
      assert.ok(!reply.blocked && n < 12 * size, `${what}: ${n} Zeichen gelesen`);
      assert.ok(b.elements.get('t').cells[0].some((c) => c.startsWith('x')), `${what}: ${b.elements.get('t').cells[0].map((c) => c.slice(0, 5))} ${JSON.stringify(reply).slice(0, 300)}`);
    }
    // Umbauten lesen alles: Sie sind nach Text, Formaten und Formeln begrenzt
    const formulas = { ...table(10, 50), cells: grid(10, () => grid(50, () => `=${'A9+'.repeat(500)}1`)) };
    const f = board([formulas]);
    let refused;
    const built = calls(TableOps, 'applyStruct', () => (refused = send(f, person(f, 2, 'editor'), ...grid(200, (i) => ({ op: 'tstruct', id: 't', action: i % 2 ? 'insertRows' : 'deleteRows', at: 0, count: 1 })))));
    assert.ok(refused.blocked === 'tooMany' && built < 5, `Umbauten voller Formeln: ${built}`);

    // Dasselbe Ergebnis wie die Prüfung des ganzen Elements
    const odd = ['', 'a', 'ä"\\', '\u0000x', '\ud83d', '😀', 5, true, null, undefined, { toString: 1 }, ['x'], '\\u0000'];
    let plainOne = table(4, 4);
    for (let round = 0; round < 400; round++) {
      const change = { cells: grid(rnd(4), () => [rnd(4), rnd(4), odd[rnd(odd.length)]]), ...(rnd(3) ? {} : { styles: [[rnd(4), rnd(4), [{ b: 1, c: 'x' }, { al: 'left', bg: '#123456' }, null][rnd(3)]]] }), ...(rnd(5) ? {} : { props: { w: rnd(500), foo: 1 } }) };
      const raw = rnd(6) ? TableOps.applyPatch(plainOne, change) : TableOps.applyStruct(plainOne, { action: ['insertRows', 'deleteRows', 'insertCols', 'deleteCols'][rnd(4)], at: rnd(3), count: 1 }) || plainOne;
      if (!rnd(4)) raw.cells = [...raw.cells.slice(0, 1).map((r) => [...r.slice(1), odd[rnd(odd.length)]]), ...raw.cells.slice(1)];
      const next = sanitizeTable(raw, plainOne);
      assert.deepStrictEqual(Object.fromEntries(Object.entries(next).sort()), Object.fromEntries(Object.entries(sanitizeElement(raw)).sort()), JSON.stringify(change));
      plainOne = next.rows < 9 && next.cols < 9 ? next : table(4, 4);
    }
    for (const [length, ok] of [[8300, true], [8500, false]]) assert.strictEqual(!!sanitizeTable({ ...full(20, 50, 0), cells: grid(20, () => grid(50, () => 'x'.repeat(length))) }), ok, `Obergrenze des Elements bei ${length}`);

    // Gewöhnlicher Gebrauch geht immer durch, auch gestaltet und in vollen Paketen, wie der Browser sie teilt
    const styled = { ...full(200, 50, 30), styles: grid(200, () => grid(50, () => ({ b: true, i: true, al: 'center', va: 'middle', fs: 14, c: '#112233', bg: '#445566', bc: '#778899', bd: 'solid' }))) };
    const many = (op, make) => grid(Math.floor(1.5e6 / TableOps.work(styled, op)), make);
    const uses = {
      'eine Person füllt 200 × 50 Zellen': grid(5000, (i) => ({ op: 'tpatch', id: 't', cells: [[Math.floor(i / 50), i % 50, `Wert ${i}`]], opId: `o${i}` })),
      'Einfügen aus einer Tabellenkalkulation': [{ op: 'tpatch', id: 't', cells: grid(10000, (i) => [Math.floor(i / 50), i % 50, 'v'.repeat(200)]), opId: 'e' }],
      'Tippen in 150 Zellen': typing.slice(0, 150),
      'Zeilen einfügen und löschen': many({ op: 'tstruct' }, (i) => ({ op: 'tstruct', id: 't', action: i % 2 ? 'insertRows' : 'deleteRows', at: 5, count: 1, opId: `o${i}` })),
      'Zellen gestalten, abwechselnd in zwei Tabellen': many({ op: 'tpatch', styles: [] }, (i) => ({ op: 'tpatch', id: i % 2 ? 't' : 'v', styles: [[i, 1, { b: true }]], opId: `o${i}` })),
    };
    for (const [what, ops] of Object.entries(uses)) {
      const b = board([styled, { ...styled, id: 'v' }]), reply = send(b, person(b, 2, 'editor'), ...ops);
      assert.ok(!reply.blocked && !reply.revert, `${what}: ${reply.blocked}`);
    }
  }

  /* ---- Zusammengefasste Zellen: Nur die unpassende fällt weg. Unbrauchbare Stellen stören nicht. ---- */
  {
    const cell = (r, c, text, i) => ({ op: 'tpatch', id: 't', cells: [[r, c, text]], opId: `o${i}` });
    const b = board([table(3, 3)]), who = person(b, 2, 'editor');
    const reply = send(b, who, cell(0, 0, 'gut', 1), cell(0, 1, 'x'.repeat(10001), 2), cell(0, 2, 'auch gut', 3), cell(1, 0, 'und noch eine', 4));
    assert.deepStrictEqual([b.elements.get('t').cells, reply.blocked], [[['gut', '', 'auch gut'], ['und noch eine', '', ''], ['', '', '']], 'tooLarge']);
    const wide = board([table(200, 50)]);
    const n = calls(TableOps, 'applyPatch', () => send(wide, person(wide, 2, 'editor'), ...grid(5000, (i) => cell(Math.floor(i / 50), i % 50, i === 1234 ? 'x'.repeat(10001) : 'v', i))));
    assert.ok(n < 30 && wide.elements.get('t').cells.flat().filter(Boolean).length === 4999, `eine von 5000 Zellen ist zu lang: ${n} Schritte`);
    const bad = { toString: 1 };
    send(b, who, { op: 'tpatch', id: 't', cells: [[bad, 0, 'x'], [0, bad, 'x'], [2, 2, 'da'], [2, 1, bad]], styles: [[bad, bad, { b: 1 }]], defs: [[bad, null]], opId: 'p1' }, { op: 'tpatch', id: 't', cells: [], opId: 'p2' },
      { op: 'tstruct', id: 't', action: 'insertRows', at: bad, count: bad, size: bad, opId: 'p3' });
    assert.strictEqual(b.elements.get('t').cells.at(-1)[2], 'da', 'was brauchbar ist, gilt');
  }

  /* ---- Abhängigkeiten: nie ein Kreis, egal in welcher Reihenfolge und Zusammenstellung ---- */
  {
    const b = board([card('T'), card('X', { blockedBy: ['T'] }), card('Y', { blockedBy: ['X'] })]);
    send(b, person(b, 2, 'editor'), { op: 'patch', id: 'T', set: { blockedBy: ['X', 'Y'] } });
    assert.strictEqual(b.elements.get('T').blockedBy, undefined, 'X und Y warten beide auf T');
    for (let round = 0; round < 300; round++) {
      const ids = grid(9, (i) => `k${i}`), one = board(ids.map((id) => card(id))), want = new Map(ids.map((id) => [id, []]));
      const leads = (from, to, seen = new Set()) => from === to || (!seen.has(from) && !!seen.add(from) && want.get(from).some((next) => leads(next, to, seen)));
      const ops = grid(9, () => rnd(9)).filter((v, i, all) => all.indexOf(v) === i).map((i) => ({ op: 'patch', id: ids[i], set: { blockedBy: [...new Set(grid(rnd(6), () => ids[rnd(9)]))] } }));
      for (const { id, set } of ops) {
        const had = want.get(id);
        want.set(id, set.blockedBy.filter((x) => x !== id && (had.includes(x) || !leads(x, id))));
      }
      send(one, person(one, 2, 'editor'), ...ops);
      assert.deepStrictEqual(ids.map((id) => one.elements.get(id).blockedBy || []), ids.map((id) => want.get(id)), JSON.stringify(ops));
    }
  }

  /* ---- Verbundene Zellen: dieselben Bereiche wie beim Vergleich jedes mit jedem ---- */
  {
    const span = (v) => Math.max(1, Number.isInteger(v) ? v : 1);
    const plainMerges = (t, rows, cols) => {
      const out = [];
      t.styles.forEach((line, r) => r < rows && line.forEach((st, c) => {
        if (!st || c >= cols) return;
        const m = [r, c, Math.min(rows, r + span(st.rs)) - 1, Math.min(cols, c + span(st.cs)) - 1];
        if ((m[2] > r || m[3] > c) && !out.some((o) => o[0] <= m[2] && m[0] <= o[2] && o[1] <= m[3] && m[1] <= o[3])) out.push(m);
      }));
      return out;
    };
    for (let i = 0; i < 300; i++) {
      const rows = 1 + rnd(8), cols = 1 + rnd(8), t = { styles: grid(rows, () => grid(cols, () => (rnd(3) ? null : { rs: 1 + rnd(4), cs: 1 + rnd(4) }))) };
      assert.deepStrictEqual(TableOps.findMerges(t, rows, cols), plainMerges(t, rows, cols));
    }
  }

  /* ---- Abhängigkeiten: Viele Karten auf einmal einfügen wächst gerade, und Kreise bleiben ausgeschlossen ---- */
  {
    const cost = (n) => {
      const b = board(grid(n, (i) => card(`a${i}`, i ? { blockedBy: [`a${i - 1}`] } : {}))), ed = person(b, 2, 'editor');
      b.elements = new Counted(b.elements);
      const reply = send(b, ed, ...grid(n, (i) => ({ op: 'upsert', el: card(`n${i}`, { blockedBy: [i ? `n${i - 1}` : `a${n - 1}`] }) })));
      assert.ok(!reply.revert && b.elements.get(`n${n - 1}`).blockedBy[0] === `n${n - 2}`, 'die Kette ist vollständig angekommen');
      return b.elements.reads;
    };
    const small = cost(300), large = cost(600);
    assert.ok(large < small * 3, `Kette doppelt so lang: ${small} -> ${large} Zugriffe`);
    const b = board(grid(4, (i) => card(`k${i}`, i ? { blockedBy: [`k${i - 1}`] } : {}))), ed = person(b, 2, 'editor');
    send(b, ed, { op: 'patch', id: 'k0', set: { blockedBy: ['k3'] } });
    assert.ok(!b.elements.get('k0').blockedBy?.length, 'kein Kreis über eine bestehende Kette');
    send(b, ed, { op: 'upsert', el: card('x1', {}) }, { op: 'upsert', el: card('x2', { blockedBy: ['x1'] }) }, { op: 'patch', id: 'x1', set: { blockedBy: ['x2'] } });
    assert.ok(!b.elements.get('x1').blockedBy?.length, 'auch nicht innerhalb eines Pakets');
  }

  /* ---- Tickets und Dateien: je Element kein Durchlauf über das ganze Board ---- */
  {
    const cost = (n) => {
      const b = board(grid(n, (i) => note(`f${i}`)));
      b.ticketsAside = new Map(grid(n, (i) => [`t${i}`, { c: '1', id: `T-${i}` }]));
      grid(n, (i) => b.elements.set(`t${i}`, note(`t${i}`)));
      const ed = person(b, 2, 'editor');
      b.elements = new Counted(b.elements);
      b.deletedMeta = new Map(grid(n, (i) => [`c${i}`, { ext: { c: '1', id: `T-${i}` } }]));
      send(b, ed, ...grid(n, (i) => ({ op: 'upsert', el: card(`c${i}`) })));
      return [b.elements.reads, b.elements.get('c1').ext?.id];
    };
    const [small, had] = cost(300), [large] = cost(600);
    assert.strictEqual(had, 'T-1', 'die Verbindung zum Ticket kommt mit der Karte zurück');
    assert.ok(large < small * 3, `Karten mit Tickets zurückholen: ${small} -> ${large} Zugriffe`);
  }

  /* ---- Verborgene Bereiche: Ein Paket mit vielen Frames sammelt sie nicht jedes Mal neu, das Ergebnis ist dasselbe wie einzeln ---- */
  {
    const n = 300, b = board(grid(n, (i) => frame(`f${i}`, i * 500, { concealed: true }))), own = person(b, 1, 'owner');
    const times = calls(ConcealOps, 'areasOf', () => send(b, own, ...grid(n, (i) => ({ op: 'patch', id: `f${i}`, set: { y: 40 } }))));
    assert.ok(times < 20, `Bereiche ${times}-mal gesammelt`);
    for (let round = 0; round < 60; round++) {
      const start = [...grid(4, (i) => frame(`f${i}`, i * 500, { concealed: !!rnd(2) })), ...grid(8, (i) => note(`n${i}`, { x: rnd(2000), y: 50 }))];
      const ops = grid(25, () => {
        const f = rnd(4), k = rnd(6);
        if (k === 0) return { op: 'delete', id: `f${f}` };
        if (k === 1) return { op: 'upsert', el: frame(`f${f}`, rnd(2000), { concealed: !!rnd(2) }) };
        return { op: 'upsert', el: note(`n${rnd(8)}`, { x: rnd(2000), y: 50, text: `t${rnd(99)}` }) };
      });
      for (const [uid, role] of [[1, 'owner'], [2, 'editor']]) {
        const run = (pack) => {
          const x = board(start.map((e) => ({ ...e }))), who = person(x, uid, role);
          pack(x, who);
          assert.deepStrictEqual(Object.keys(boards.serialize(x, '3', false, 'viewer').elements).sort(), [...x.elements.keys()].filter((id) => !boards.concealedOf(x).has(id)).sort());
          return plain(x);
        };
        const one = run((x, who) => boards.applyOps(x, ops, who));
        const many = run((x, who) => ops.forEach((o) => boards.applyOps(x, [o], who)));
        assert.deepStrictEqual(one, many, 'gemeinsam wie einzeln');
      }
    }
  }

  /* ---- Bilder: Wer sie nur verschiebt, lässt sie nicht noch einmal prüfen ---- */
  {
    const src = `data:image/png;base64,${'A'.repeat(400000)}`, b = board(grid(10, (i) => ({ id: `p${i}`, type: 'image', x: i, y: 0, w: 10, h: 10, z: 1, src }))), ed = person(b, 2, 'editor');
    const move = grid(10, (i) => ({ op: 'patch', id: `p${i}`, set: { x: 50 + i } }));
    // Zeichen zählen, die durch reguläre Ausdrücke laufen
    const real = RegExp.prototype.exec;
    let chars = 0;
    RegExp.prototype.exec = function (s) {
      if (typeof s === 'string' && s.length > 100000) chars += s.length;
      return real.call(this, s);
    };
    try {
      assert.strictEqual(boards.uncheckedImages(b, move, new Set([src])).length, 0);
      send(b, ed, ...move);
    } finally {
      RegExp.prototype.exec = real;
    }
    assert.ok(chars < src.length, `${chars} Zeichen durchsucht`);
    assert.ok(b.elements.get('p3').x === 53 && b.elements.get('p3').src === src);
    // Ein neues Bild und eine Umwandlung werden weiter geprüft, auch wenn das Paket sie auf mehrere Änderungen verteilt
    const fresh = src.replace('AAAA', 'BBBB');
    const open = (...ops) => boards.uncheckedImages(b, ops, new Set([src])).map((e) => e.id);
    assert.deepStrictEqual(open({ op: 'patch', id: 'p1', set: { x: 1, src: fresh } }), ['p1']);
    assert.deepStrictEqual(open({ op: 'upsert', el: { id: 'neu', type: 'sticky', x: 0, y: 0, src: fresh } }, { op: 'patch', id: 'neu', set: { type: 'image' } }), ['neu']);
    send(b, ed, { op: 'patch', id: 'p2', set: { src: 'javascript:alert(1)' } });
    assert.ok(!String(b.elements.get('p2')?.src).startsWith('javascript'), 'andere Quellen laufen durch die ganze Prüfung');
  }

  /* ---- Verteilen: gleiche Ansicht, gleiche Nachricht. Privates und Verborgenes bleibt je Person getrennt ---- */
  {
    const b = board([frame('v', 0, { concealed: true }), note('p', { x: 5000, priv: '10', privName: 'P10', text: 'GEHEIM-P' }), note('i', { x: 50, y: 50, text: 'GEHEIM-V' })], { privateMode: { active: true, by: 'O', byId: '1' } });
    const own = person(b, 1, 'owner'), many = grid(60, (i) => person(b, 10 + i, 'viewer')), msgs = new Map();
    for (const c of many) {
      const { push } = c.res;
      c.res.push = function (msg, len) {
        msgs.set(c.uid, msg);
        return push.call(this, msg, len);
      };
    }
    boards.broadcastOps(b, [{ op: 'upsert', el: b.elements.get('p') }, { op: 'upsert', el: note('o', { x: 9000, text: 'offen' }) }, { op: 'upsert', el: b.elements.get('i') }], own.user.clientId);
    const all = [...msgs.values()], text = (uid) => JSON.stringify(msgs.get(uid));
    assert.ok(all.length === 60 && new Set(all).size === 2, `zwei Fassungen für 60 Personen, nicht ${new Set(all).size}`);
    assert.ok(text('10').includes('GEHEIM-P') && many.slice(1).every((c) => !text(c.uid).includes('GEHEIM')) && many.every((c) => text(c.uid).includes('offen')), 'Privates sieht nur, wem es gehört');
    // Aufdecken: ebenso
    msgs.clear();
    b.elements.set('q', note('q', { x: 60, y: 60, text: 'GEHEIM-Q', priv: '11', privName: 'P11' }));
    const seen = new Map(many.map((c) => [c.uid, []]));
    for (const c of many) {
      const { push } = c.res;
      c.res.push = function (msg, len) {
        seen.get(c.uid).push(msg);
        return push.call(this, msg, len);
      };
    }
    send(b, own, { op: 'patch', id: 'v', set: { concealed: false } });
    const got = (uid) => JSON.stringify(seen.get(uid));
    assert.ok(many.every((c) => got(c.uid).includes('GEHEIM-V')), 'aufgedeckt für alle');
    assert.ok(got('11').includes('GEHEIM-Q') && many.every((c) => c.uid === '11' || !got(c.uid).includes('GEHEIM-Q')), 'Privates bleibt privat');
  }

  /* ---- Eine große Nachricht an viele Verbindungen liegt einmal im Speicher ---- */
  {
    const b = board([]), chunks = [];
    grid(20, (i) => {
      const c = person(b, 50 + i, 'viewer');
      c.res = { writableLength: 0, write: (d) => (chunks.push([i, d]), true) };
    });
    boards.broadcastOps(b, [{ op: 'upsert', el: note('gross', { text: 'x'.repeat(300000) }) }], null);
    assert.ok(chunks.length >= 20 && chunks.every(([, d]) => Buffer.isBuffer(d)) && new Set(chunks.map(([, d]) => d.buffer)).size === 1, 'alle verweisen auf dieselben Bytes');
    const of = (i) => Buffer.concat(chunks.filter(([k]) => k === i).map(([, d]) => d)).toString();
    assert.ok(of(0) === of(19) && of(0).startsWith('data: {') && of(0).endsWith('}\n\n'));
  }

  /* ---- Begrüßung: Großes nur einmal, der Inhalt bleibt je Person genau der bisherige ---- */
  {
    const big = 'x'.repeat(20000);
    const b = board([frame('v', 0, { concealed: true }), note('drin', { x: 50, y: 50, text: `GEHEIM-V${big}` }), note('p', { x: 5000, priv: '10', privName: 'P10', text: `GEHEIM-P${big}` }), note('o', { x: 9000, text: big }), note('klein', { x: 9000 })], { privateMode: { active: true, by: 'O', byId: '1' } });
    const parts = {};
    for (const [uid, sees, role] of [['1', true, 'owner'], ['10', false, 'viewer'], ['11', false, 'viewer'], ['12', false, 'commenter']]) {
      const g = pieces(boards.greeting(b, uid, sees, role, (x) => ({ type: 'hello', board: x }))), text = Buffer.concat(g).toString();
      parts[uid] = g;
      assert.deepStrictEqual(JSON.parse(text), JSON.parse(JSON.stringify({ type: 'hello', board: boards.serialize(b, uid, sees, role) })), `Begrüßung für ${uid}`);
      assert.strictEqual(text.includes('GEHEIM-P'), uid === '10', `privat: ${uid}`);
      assert.strictEqual(text.includes('GEHEIM-V'), uid === '1', `verborgen: ${uid}`);
    }
    const shared = parts['11'].filter((p) => parts['12'].includes(p));
    assert.ok(shared.length === 1 && shared[0].length > big.length, 'dieselben Bytes für beide');
    // Ein geändertes Element ist ein neues Objekt, also auch neu in Bytes
    send(b, person(b, 1, 'owner'), { op: 'patch', id: 'o', set: { text: `neu${big}` } });
    assert.ok(Buffer.concat(pieces(boards.greeting(b, '11', false, 'viewer', (x) => x))).includes(`"neu${big}`));
  }

  /* ---- Langsame Leser: Die Begrüßung entsteht erst beim Abnehmen, zeigt den Stand vom Anfang, und Späteres steht dahinter ---- */
  {
    const { safeWrite } = require('../lib/http'), { EventEmitter } = require('events');
    const b = board(grid(20000, (i) => note(`n${i}`, { text: `${i} ${'x'.repeat(120)}` }))), own = person(b, 1, 'owner');
    const res = new EventEmitter(), got = [];
    let ended = 0;
    Object.assign(res, { writableLength: 0, write: (d) => (got.push(Buffer.from(d)), false), destroy: () => assert.fail('die Verbindung bleibt') });
    const want = JSON.stringify({ board: boards.serialize(b, '3', false, 'viewer') });
    let made = 0;
    const parts = boards.greeting(b, '3', false, 'viewer', (x) => ({ board: x })).map((p) => (typeof p !== 'function' ? p : () => {
      const x = p();
      made += x?.length || 0;
      return x;
    }));
    safeWrite(res, parts, () => ended++);
    for (let i = 0; i < 3; i++) res.emit('drain');
    assert.ok(made < 1024 * 1024 && want.length > 4 * 1024 * 1024, `erst ${made} von ${want.length} Bytes im Speicher`);
    send(b, own, { op: 'patch', id: 'n19999', set: { text: 'danach' } }, { op: 'delete', id: 'n19998' }, { op: 'upsert', el: note('spaeter') });
    safeWrite(res, 'data: danach\n\n');
    while (!ended) res.emit('drain');
    const text = Buffer.concat(got).toString();
    assert.ok(text.endsWith('data: danach\n\n') && ended === 1, 'Späteres kommt danach');
    assert.strictEqual(text.slice(0, -'data: danach\n\n'.length), want, 'der Stand vom Anfang, vollständig');
    // Bytes großer Elemente: Der Zeitgeber läuft weiter, auch wenn laufend jemand kommt
    const real = global.setTimeout;
    let timers = 0;
    global.setTimeout = (fn, ms, ...a) => (ms === 60000 && timers++, real(fn, ms, ...a));
    try {
      const c = board(grid(5, (i) => note(`g${i}`, { text: 'x'.repeat(20000) })));
      for (let i = 0; i < 5; i++) pieces(boards.greeting(c, '3', false, 'viewer', (x) => x));
    } finally {
      global.setTimeout = real;
    }
    assert.ok(timers <= 1, `${timers} Zeitgeber`);
  }

  /* ---- Anonyme Beiträge löschen und Verborgenes zurückholen: gesammelt in der Datenbank ---- */
  {
    const real = db.query, sqls = [];
    db.query = async (sql, args) => (sqls.push([sql.replace(/\s+/g, ' '), args]), { rows: [], rowCount: 0 });
    const b = board(grid(300, (i) => note(`a${i}`, { anon: true })));
    send(b, person(b, 1, 'owner'), ...grid(300, (i) => ({ op: 'delete', id: `a${i}` })));
    await wait(20);
    const noted = sqls.filter(([s]) => /anon_deleted/.test(s));
    assert.ok(noted.length === 1 && noted[0][1][1].length === 300, `${noted.length} Abfragen für 300 Beiträge`);
    sqls.length = 0;
    const c = board([]);
    c.sealedReviews = new Set(grid(200, (i) => `f${i}`));
    send(c, person(c, 1, 'owner'), ...grid(200, (i) => ({ op: 'upsert', el: frame(`f${i}`, i * 500) })));
    await wait(20);
    const freed = sqls.filter(([s]) => /^UPDATE (reviews|slide_notes)|UPDATE \w+ SET (restricted|sealed)/.test(s));
    assert.ok(freed.length && freed.length <= 2 && freed[0][1][1].length === 200, `${freed.length} Abfragen zum Freigeben`);
    db.query = real;
  }

  /* ---- Tippen mit sehr altem Stand: Über dem Vorrat gleicht sich der Browser selbst ab, und kein Text geht verloren ---- */
  {
    Object.assign(globalThis, { TextOps: require('../public/js/text-ops.js'), TextRuns: require('../public/js/text-runs.js') });
    const { TextSession } = await import('../public/js/text-sync.js');
    const b = board([note('n', { text: 'Anfang. Ende.' })]), first = person(b, 2, 'editor'), late = person(b, 3, 'editor'), out = [], base = b.opSeq;
    const s = new TextSession({ id: 'n', field: 'text' }, 'Anfang. Ende.', base, (op) => out.push(op));
    // Die eine Person tippt viel, jede Eingabe aus vielen Schritten
    for (let i = 0; i < 250; i++) {
      const ops = grid(20, (k) => ({ p: (i + k) % 7, i: 'b' }));
      send(b, first, { op: 'ttext', id: 'n', field: 'text', base: b.opSeq, opId: `e${i}`, ops });
    }
    assert.strictEqual(b.elements.get('n').text.replace(/[^b]/g, '').length, 5000);
    // Die andere war so lange ohne Verbindung und schickt ebenfalls viele Schritte
    s.typed = true;
    s.flying = { ops: grid(200, (i) => ({ p: 13 + i, i: String(i % 10) })), fmt: [], opId: 'spaet', at: 0 };
    s.post();
    const inbox = [];
    late.res.push = (msg) => inbox.push(msg);
    let asked = 0;
    for (let round = 0; round < 10 && (out.length || inbox.length); round++) {
      for (const op of out.splice(0)) send(b, late, op);
      for (const m of inbox.splice(0)) {
        if (m.type === 'tsync') {
          asked++;
          s.sync(m);
        } else for (const o of m.ops || []) {
          const e = (o.edits || []).find((x) => x.f === 'text');
          if (e) s.remote((o.el || b.elements.get('n')).text ?? b.elements.get('n').text, e, m.seq);
        }
      }
    }
    const text = b.elements.get('n').text;
    assert.ok(asked >= 1, 'der Server hat nicht selbst gerechnet');
    assert.strictEqual(text.replace(/\D/g, ''), grid(200, (i) => i % 10).join(''), 'alles Getippte ist da, einmal und in der richtigen Reihenfolge');
    assert.strictEqual(text.replace(/[^b]/g, '').length, 5000, 'und nichts von der anderen Person fehlt');
    assert.strictEqual(s.value, text, 'beide sehen dasselbe');
  }

  /* ---- Viele Bilder mit falschem Typ: ein Eintrag im Protokoll, und andere Anfragen kommen dazwischen ---- */
  {
    const audit = require('../lib/audit'), uploads = require('../lib/uploads'), real = audit.log, noted = [];
    audit.log = (req, what, more) => noted.push([what, more.details]);
    let turns = 0, running = true;
    const tick = () => {
      turns++;
      if (running) setImmediate(tick);
    };
    setImmediate(tick);
    const bad = await uploads.checkElements(grid(50000, (i) => ({ id: `e${i}`, type: 'image', src: `data:image/png;base64,${Buffer.from(`nein${i}`).toString('base64')}` })), { userId: '1', kind: 'Import' });
    running = false;
    audit.log = real;
    assert.ok(bad.length === 50000 && bad[49999].reason, 'alle abgelehnt');
    assert.ok(noted.length <= 1 && (!noted.length || noted[0][1].count === 50000), `${noted.length} Einträge im Sicherheitsprotokoll`);
    assert.ok(turns >= 2, 'andere Anfragen kommen dazwischen');
  }
  console.log('Aufwand je Paket: bestanden');
}

/* ================ HTTP: Vorrat, Gewicht, stehende Empfänger ================ */

async function http() {
  const { Budget } = require('../lib/budget');
  const H = require('../lib/http');

  /* ---- Vorrat ---- */
  {
    const b = new Budget({ max: 100, mine: 60, small: 5 });
    const a = b.open('a'), a2 = b.open('a');
    assert.ok(a.add(50) && !a2.add(20) && a2.add(5) && b.used === 55, 'je Person begrenzt, Kleines immer');
    let out = 0;
    const slow = b.open('b', () => out++);
    assert.ok(slow.add(45) && b.used === 100);
    const c = b.open('c');
    assert.ok(!c.add(30) && out === 0 && c.size === 0, 'Wer am meisten belegt, lässt sich nicht mehr abbrechen: Dann wartet die neue Person');
    a.evict = () => out++;
    assert.ok(c.add(30) && out === 1 && !a.add(1), 'sonst weicht die Person, die am meisten belegt');
    for (const l of [a, a2, slow, c, c]) l.close();
    assert.ok(b.used === 0 && !b.people.size, 'alles frei, auch bei doppeltem Schließen');
    const alone = b.open('x');
    assert.ok(alone.add(500), 'Ein Vorgang allein darf mehr, sonst ginge eine erlaubte große Datei nie');
    alone.close();
    // Überfällig: weicht, aber erst, wenn jemand den Platz braucht, und vorher nie
    let ended = 0;
    const early = b.open('a'), late = b.open('b'), next = b.open('c');
    assert.ok(early.add(50) && late.add(50));
    early.late = { at: Date.now() + 60000, end: () => assert.fail('noch in der Zeit') };
    late.late = { at: Date.now() + 60000, end: () => ended++ };
    assert.ok(!next.add(20) && !ended, 'solange alle in der Zeit sind, weicht niemand');
    late.late.at = Date.now() - 1;
    assert.ok(!ended && next.add(20) && ended === 1 && b.used === 70);
    for (const l of [early, late, next]) l.close();
    assert.ok(b.used === 0 && !b.people.size);
  }

  /* ---- Gewicht: Vor dem Umwandeln steht fest, ob der Inhalt in den Speicher passt ---- */
  {
    const real = JSON.parse;
    let parsed = 0;
    JSON.parse = (...a) => (parsed++, real(...a));
    try {
      assert.throws(() => H.parseJson(Buffer.from(`[${'{},'.repeat(500000)}{}]`)), { status: 413, code: 'too_many_parts' });
      assert.strictEqual(parsed, 0, 'gar nicht erst umgewandelt');
      assert.deepStrictEqual(H.parseJson(Buffer.from('{"a":"[{,:\\"{","b":[1,2]}')), { a: '[{,:"{', b: [1, 2] });
    } finally {
      JSON.parse = real;
    }
    const el = (i) => ({ id: `e${i}abcdefgh`, type: 'sticky', x: i * 10, y: i * 7, w: 180, h: 180, z: i, text: 'Ein gewöhnlicher Satz auf einer Haftnotiz', color: '#ffee88', author: 'Anna Beispiel', fontSize: 16 });
    const usual = Buffer.from(JSON.stringify(grid(5000, el)));
    assert.ok(H.weigh(usual) / usual.length * H.MAX_BODY < 200 * 1024 * 1024, 'ein ganzes Board aus gewöhnlichen Elementen bleibt im Rahmen');
    assert.ok(H.weigh(Buffer.from(`"${'x'.repeat(1e6)}"`)) < 100, 'Bilder wiegen nichts, sie bleiben ein Text');
  }

  /* ---- Echte Verbindungen ---- */
  const big = 'x'.repeat(12 * 1024 * 1024), errors = [];
  let mode = 'get', stalled = 400, pause = 0, size = big.length;
  const packed = Buffer.alloc(3 * 1024 * 1024);
  const server = nodeHttp.createServer(async (req, res) => {
    H.watchReceiver(res, stalled);
    req._payer = req.headers['x-who'];
    try {
      if (mode === 'body') {
        const buf = await H.readRaw(req, 40 * 1024 * 1024, { copies: 2 });
        await wait(30);
        H.json(res, 200, { n: buf.length, used: H.bodies.used });
      } else if (mode === 'shared') {
        H.occupy(res, packed.length, packed);
        res.end(packed);
      } else {
        if (pause) await wait(pause);
        H.json(res, 200, { big: size < big.length ? big.slice(0, size) : big });
      }
    } catch (e) {
      errors.push(e.code);
      if (!res.headersSent) H.json(res, e.status || 500, { code: e.code });
    } finally {
      H.releaseBody(req);
    }
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const { port } = server.address();
  const ask = (method, who, { data = null, length = null, read = true } = {}) => {
    const o = {};
    o.done = new Promise((resolve) => {
      o.req = nodeHttp.request({ port, method, path: '/', agent: false, headers: { 'x-who': who, ...(length ? { 'content-length': length } : {}) } }, (res) => {
        o.res = res;
        o.status = res.statusCode;
        let n = 0, text = '';
        if (!read) return;
        res.on('data', (c) => {
          n += c.length;
          if (n < 1000) text += c;
        });
        res.on('end', () => resolve({ status: res.statusCode, n, text }));
        res.on('error', () => resolve({ broken: true }));
      });
      o.req.on('error', () => resolve({ broken: true }));
      if (length) o.req.write(data);
      else o.req.end(data);
    });
    return o;
  };
  const kept = { out: { ...H.outgoing }, in: { ...H.bodies } };
  try {
    // Antworten: Wer nichts abnimmt, bekommt bald nichts Neues; andere schon, und nach der Frist ist alles wieder frei
    Object.assign(H.outgoing, { max: 40 * 1024 * 1024, mine: 20 * 1024 * 1024 });
    const still = ask('GET', 'a', { read: false });
    await until('erste Antwort', () => still.status === 200);
    assert.strictEqual((await ask('GET', 'a').done).status, 429, 'zweite große Antwort für dieselbe Person');
    assert.strictEqual((await ask('POST', 'a').done).status, 200, 'Antworten auf Änderungen gehen immer hinaus');
    assert.strictEqual((await ask('GET', 'b').done).status, 200, 'andere merken nichts');
    await until('stehender Empfänger getrennt', () => H.outgoing.used === 0);
    still.req.destroy();
    // Langsam ist nicht stehend: Wer stetig abnimmt, bekommt alles, auch weit über die Frist hinaus
    const slow = ask('GET', 'c', { read: false });
    await until('Antwort beginnt', () => !!slow.res);
    let n = 0;
    const from = Date.now(), over = new Promise((resolve) => ['end', 'close', 'error'].forEach((e) => slow.res.on(e, resolve)));
    slow.res.on('data', (c) => {
      n += c.length;
      slow.res.pause();
      setTimeout(() => slow.res.resume(), 8);
    });
    await over;
    assert.ok(n > big.length && Date.now() - from > stalled * 2, `langsamer Empfänger bekommt alles: ${n} Bytes in ${Date.now() - from} ms`);

    // Abbruch, bevor die Antwort fertig ist: Nichts bleibt belegt, auch nicht bei mehreren Anfragen auf einmal über eine Verbindung
    pause = 60;
    for (let i = 0; i < 8; i++) {
      const o = ask('GET', 'a');
      setTimeout(() => o.req.destroy(), 20);
      await o.done;
    }
    const line = require('net').connect(port, '127.0.0.1');
    line.on('error', () => {});
    line.write('GET / HTTP/1.1\r\nHost: x\r\nx-who: a\r\n\r\n'.repeat(3));
    await wait(30);
    line.destroy();
    await wait(200);
    assert.strictEqual(H.outgoing.used, 0, 'nach Abbrüchen vor der Antwort ist alles frei');
    pause = 0;

    // Gemeinsame Bytes zählen einmal, bis die letzte Verbindung fertig ist
    mode = 'shared';
    stalled = 30000;
    const both = [ask('GET', 'a', { read: false }), ask('GET', 'b', { read: false })];
    await until('beide Antworten', () => both.every((o) => o.status === 200));
    assert.strictEqual(H.outgoing.used, packed.length, 'einmal gezählt');
    both[0].req.destroy();
    await wait(50);
    assert.strictEqual(H.outgoing.used, packed.length, 'die zweite Verbindung braucht sie noch');
    both[1].req.destroy();
    await until('danach frei', () => H.outgoing.used === 0);

    // Tröpfelnde Leser zweier Personen, mit dem echten Verhältnis der Grenzen: Andere bekommen ihre Antwort trotzdem
    mode = 'get';
    size = 8 * 1024 * 1024;
    const max = 100 * 1024 * 1024;
    Object.assign(H.outgoing, { max, mine: kept.out.mine / kept.out.max * max });
    const drip = (who) => {
      const o = ask('GET', who, { read: false });
      const timer = setInterval(() => o.res?.read(16 * 1024), 20);
      o.req.on('close', () => clearInterval(timer));
      return o;
    };
    const drips = grid(20, (i) => drip(i % 2 ? 'a' : 'b'));
    await until('tröpfelnde Leser', () => drips.every((o) => o.status));
    assert.strictEqual((await ask('GET', 'c').done).status, 200, 'eine dritte Person kommt durch');
    // Voll durch viele Personen: Innerhalb der Geduld weicht niemand, danach die Überfälligen
    const crowd = grid(12, (i) => drip(`viele${i}`));
    await until('alle beantwortet', () => crowd.every((o) => o.status));
    assert.strictEqual((await ask('GET', 'd').done).status, 429, 'noch in der Zeit: niemand wird hinausgeworfen');
    assert.ok(crowd.some((o) => o.status === 200));
    const patience = { ...H.PATIENCE };
    Object.assign(H.PATIENCE, { ms: 0, bytesPerSecond: 1e12 });
    drips.concat(crowd).forEach((o) => o.req.destroy());
    await until('alle weg', () => H.outgoing.used === 0);
    const slowOnes = grid(13, (i) => drip(`langsam${i}`));
    await until('Vorrat voll', () => slowOnes.every((o) => o.status));
    await wait(20);
    assert.strictEqual((await ask('GET', 'e').done).status, 200, 'Überfällige weichen');
    Object.assign(H.PATIENCE, patience);
    slowOnes.forEach((o) => o.req.destroy());
    await until('wieder frei', () => H.outgoing.used === 0);

    // Körper: gezählt mit allen Kopien, frei nach Ende, Abbruch und Ablehnung
    mode = 'body';
    stalled = 30000;
    const MB = 1024 * 1024, data = Buffer.alloc(3 * MB);
    assert.strictEqual(H.bodies.used, 0);
    const one = JSON.parse((await ask('POST', 'a', { data }).done).text);
    assert.deepStrictEqual(one, { n: 3 * MB, used: 6 * MB }, 'zwei Kopien zählen zweimal');
    await until('wieder frei', () => H.bodies.used === 0);
    Object.assign(H.bodies, { max: 8 * MB, mine: 6 * MB });
    const half = [1, 2].map(() => ask('POST', 'a', { data: Buffer.alloc(2.5 * MB), length: 20 * MB }));
    await until('zwei halbe Uploads', () => H.bodies.used >= 5 * MB);
    assert.strictEqual((await ask('POST', 'a', { data }).done).status, 429, 'je Person begrenzt');
    assert.strictEqual((await ask('POST', 'a', { data: Buffer.alloc(100000) }).done).status, 200, 'Kleines geht immer');
    // Eine andere Person verdrängt den größten halben Upload, statt an ihm zu scheitern
    assert.strictEqual((await ask('POST', 'b', { data: Buffer.alloc(4 * MB) }).done).status, 200, 'andere kommen durch');
    assert.ok(errors.filter((c) => c === 'busy').length >= 2, 'die verdrängte Anfrage hat eine Antwort bekommen');
    half.forEach((h) => h.req.destroy());
    await until('nach dem Abbruch frei', () => H.bodies.used === 0);
    assert.strictEqual(H.bodies.people.size, 0);
  } finally {
    Object.assign(H.outgoing, { max: kept.out.max, mine: kept.out.mine });
    Object.assign(H.bodies, { max: kept.in.max, mine: kept.in.mine });
    server.closeAllConnections();
    server.close();
  }

  /* ---- Nach dem Beenden einer Live-Verbindung bleibt nichts liegen ---- */
  {
    let live = null, gone = 0;
    const s = nodeHttp.createServer((req, res) => {
      res.writeHead(200, { 'Content-Type': 'text/event-stream' });
      live = res;
    });
    await new Promise((r) => s.listen(0, '127.0.0.1', r));
    const req = nodeHttp.get({ port: s.address().port, agent: false });
    req.on('error', () => {});
    await until('Verbindung', () => !!live);
    live.flushHeaders();
    H.safeWrite(live, Buffer.alloc(8 * 1024 * 1024));
    H.endLive(live, 200, () => gone++);
    await until('getrennt', () => gone === 1 && live.destroyed);
    req.destroy();
    s.close();
  }
  console.log('Arbeitsspeicher und Verbindungen: bestanden');
}

/* ================ Mit echten Routen ================ */

async function live({ port, board, person, sticky, open, request, boards }) {
  const H = require('../lib/http');
  const post = (path, user, body) => request(port, 'POST', path, user, body).done;
  const ed = person(71, 'Eva'), viewer = person(72, 'Veit', 'viewer');
  const b = board([sticky('n1'), sticky('n2')]);
  const mine = await open(port, b, ed, 'evaFenster01'), other = await open(port, b, viewer, 'veitFenster1');
  const ops = (user, clientId, list) => post(`/api/boards/${b.id}/ops`, user, { clientId, ops: list });

  // Sehr viele kleine Teile: abgelehnt vor dem Umwandeln, mit verständlichem Grund
  const many = await new Promise((resolve, reject) => {
    const req = nodeHttp.request({ port, method: 'POST', path: `/api/boards/${b.id}/ops`, agent: false, headers: { 'x-user': ed.id, 'content-type': 'application/json' } }, (res) => {
      let text = '';
      res.on('data', (c) => (text += c)).on('end', () => resolve({ status: res.statusCode, body: JSON.parse(text) }));
    });
    req.on('error', reject);
    req.end(`{"clientId":"evaFenster01","ops":[${'{},'.repeat(1500000)}{}]}`);
  });
  assert.ok(many.status === 413 && many.body.code === 'too_many_parts', `viele Teile: ${many.status}`);
  // Ohne Bearbeitungsrecht genügt wenig, und das steht vor dem Körper fest
  const filler = [{ op: 'react', id: 'n1', emoji: '👍', x: 'x'.repeat(3 * 1024 * 1024) }];
  assert.ok((await ops(viewer, 'veitFenster1', filler)).status !== 200, 'Zusehende schicken keine großen Pakete');
  assert.strictEqual((await ops(ed, 'evaFenster01', [{ op: 'patch', id: 'n1', set: { x: 5 } }])).status, 200);

  // Signale: Auch die Menge zählt
  const data = { ids: ['x'.repeat(15000)] };
  let sent = 0;
  for (let i = 0; i < 800; i++) {
    const r = await post(`/api/boards/${b.id}/signal`, ed, { clientId: 'evaFenster01', kind: 'sel', data });
    if (r.status === 429) break;
    assert.strictEqual(r.status, 200);
    sent += 15000;
  }
  assert.ok(sent > 5 * 1024 * 1024 && sent < 9 * 1024 * 1024, `Signale je Minute: ${sent} Bytes`);
  // Aufzeichnungen: Der Platz steht vor dem Lesen. Je Person läuft eine, eine wartet, die nächste erfährt es sofort und nicht erst nach dem Hochladen
  const begin = () => {
    const o = {};
    o.req = nodeHttp.request({ port, method: 'POST', path: `/api/boards/${b.id}/recordings`, agent: false, headers: { 'x-user': ed.id, 'content-type': 'application/json', 'content-length': 20 * 1024 * 1024 } }, (res) => {
      o.status = res.statusCode;
      res.resume();
    });
    o.req.on('error', () => {});
    o.req.write(' ');
    return o;
  };
  const three = [begin(), begin(), begin()];
  await until('dritte Aufzeichnung abgewiesen', () => three.some((o) => o.status === 429));
  assert.strictEqual(three.filter((o) => o.status).length, 1, 'die anderen beiden bleiben unberührt');
  three.forEach((o) => o.req.destroy());

  // Warten auf einen Platz geht nicht von der Zeit zum Hochladen ab
  const { bodyMs } = H.BODY_LIMITS;
  H.BODY_LIMITS.bodyMs = 1500;
  const holder = begin(), track = JSON.stringify({ durationMs: 1, track: [] });
  await wait(100);
  const patient = await new Promise((resolve) => {
    const req = nodeHttp.request({ port, method: 'POST', path: `/api/boards/${b.id}/recordings`, agent: false, headers: { 'x-user': ed.id, 'content-type': 'application/json', 'content-length': track.length } }, (res) => {
      res.resume();
      resolve(res.statusCode);
    });
    req.on('error', () => resolve('abgerissen'));
    req.write(track.slice(0, 5));
    setTimeout(() => holder.req.destroy(), 700);
    setTimeout(() => req.end(track.slice(5)), 1900);
  });
  H.BODY_LIMITS.bodyMs = bodyMs;
  assert.ok(![408, 429, 'abgerissen'].includes(patient), `nach dem Warten hochgeladen: ${patient}`);

  // Eine erlaubte Vorlage aus Zeichnungen
  const pens = grid(9000, (i) => ({ id: `p${i}`, type: 'pen', x: 0, y: 0, z: i, color: '#333333', width: 3, points: grid(75, (k) => [i + k * 3, k * 7]) }));
  const templates = require('../lib/templates'), { create } = templates;
  templates.create = async (u, body) => String(body.elements.length);
  const template = await post('/api/templates', ed, { name: 'Zeichnungen', elements: pens });
  templates.create = create;
  assert.ok(JSON.stringify(pens).length > 6 * 1024 * 1024 && template.status === 201, `Vorlage: ${template.status} ${template.body?.error}`);

  // Viele langsame Leser eines großen Boards: Andere öffnen es ohne Wartezeit, auch über den Rückfall
  {
    const big = board(grid(50000, (i) => sticky(`n${i}`, { text: `${i} ${'y'.repeat(120)}` })));
    const slow = grid(20, (i) => {
      const req = nodeHttp.get({ port, path: `/api/boards/${big.id}/events?client=langsam${i}xx&fields=2&incognito=1`, agent: false, headers: { 'x-user': (i % 2 ? ed : viewer).id } }, (res) => res.pause());
      req.on('error', () => {});
      return req;
    });
    await wait(500);
    const third = person(73, 'Dora'), dora = await open(port, big, third, 'doraFenster1');
    assert.strictEqual(Object.keys(dora.got.find((m) => m.type === 'hello').board.elements).length, 50000, 'vollständig');
    const polled = await request(port, 'GET', `/api/boards/${big.id}/events?client=doraFenster2&fields=2&incognito=1&transport=poll`, third).done;
    assert.ok(polled.status === 200 && Object.keys(polled.body.messages[0].board.elements).length === 50000 && polled.body.channel, 'ebenso über den Rückfall');
    dora.close();
    slow.forEach((r) => r.destroy());
    boards.closeRoom(big.id);
  }

  mine.close();
  other.close();
  await until('Verbindungen gezählt und wieder frei', () => boards.openStreams(b.id, ed.id) === 0);
  await until('nichts bleibt belegt', () => H.bodies.used === 0 && H.outgoing.used === 0);
  console.log('Überlast mit echten Routen: bestanden');
}

module.exports = { inMemory, http, live };
