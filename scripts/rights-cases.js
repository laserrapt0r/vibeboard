'use strict';
// Rechte, die enden, während etwas läuft, und Verborgenes, von dem niemand erfahren darf.
// inMemory: ohne Datenbank, Teil von npm run test:ops. live: gegen den laufenden Server, Teil von npm run test:access.
const assert = require('assert');

async function inMemory({ board, person, send, card, frame }) {
  const db = require('../lib/db'), boards = require('../lib/boards'), http = require('../lib/http'), settings = require('../lib/settings');
  const real = { query: db.query, one: db.one, tx: db.tx, settings: settings.get };
  const status = async (work) => {
    try {
      await work();
      return 200;
    } catch (e) {
      if (!e.status) throw e;
      return e.status;
    }
  };

  /* ---- Unbekannte und verborgene Kennungen ergeben dieselbe Antwort ---- */
  {
    const table = (id, x) => ({ id, type: 'table', x, y: 10, w: 100, h: 50, rows: 1, cols: 1, cells: [['geheim']], z: 2, author: '' });
    const make = () => {
      const b = board([frame('zu', 0, { concealed: true }), card('drin', { x: 10, y: 10, w: 100, h: 50, title: 'geheim' }), table('tab', 200), card('offen', { x: 900 })]);
      return { b, ed: person(b, 2, 'editor'), fac: person(b, 1, 'owner') };
    };
    const ops = {
      patch: (id) => ({ op: 'patch', id, set: { title: 'x' } }),
      ttext: (id, b) => ({ op: 'ttext', id, cell: [0, 0], ops: [{ p: 0, i: 'x' }], base: b.opSeq, opId: 'o1' }),
      tpatch: (id) => ({ op: 'tpatch', id, cells: [[0, 0, 'x']] }),
      tstruct: (id) => ({ op: 'tstruct', id, action: 'insertRows', at: 0 }),
      delete: (id) => ({ op: 'delete', id }),
      cardText: (id) => ({ op: 'cardText', id, from: 'geheim', to: 'geheim und mehr', opId: 'o1' }),
    };
    for (const [name, op] of Object.entries(ops)) {
      for (const id of ['drin', 'tab']) {
        const answers = [id, 'gibtesnicht'].map((x) => {
          const { b, ed } = make(), before = JSON.stringify(b.elements.get(id)), stand = b.seq;
          const { seq, ...reply } = send(b, ed, op(x, b));
          assert.ok(seq > 0 && JSON.stringify(b.elements.get(id)) === before, `${name}: Verborgenes geändert`);
          return JSON.stringify([reply, b.seq - stand, ed.res.queue.length]);
        });
        assert.strictEqual(answers[0], answers[1], `${name} an ${id} verrät, dass es das Element gibt`);
      }
      const { b, fac } = make();
      send(b, fac, op(name.startsWith('t') ? 'tab' : 'drin', b));
      assert.ok(JSON.stringify([...b.elements]) !== JSON.stringify([...make().b.elements]), `Gegenprobe: ${name} wirkt für den Besitzer`);
    }
    // Ein ganzes Element unter dieser Kennung lässt sich nicht annehmen. Das sagt der Server, ohne den Inhalt zu nennen.
    const { b, ed } = make(), reply = send(b, ed, { op: 'upsert', el: card('drin', { x: 2000 }) });
    assert.ok(reply.blocked === 'concealed' && !JSON.stringify(reply).includes('geheim') && b.elements.get('drin').title === 'geheim', 'ganzes Element');
  }

  /* ---- Fremde private Notiz: Ob ein Element zu groß ist, darf nicht von ihrem Inhalt abhängen ---- */
  {
    const secret = 'Gehalt 4711 Kim', runs = Array.from({ length: 7 }, (_, i) => ({ s: i * 2, e: i * 2 + 1, b: 1 }));
    const ask = (role, op, own) => {
      const b = board([{ id: 'p', type: 'sticky', x: 0, y: 0, w: 9, h: 9, z: 1, text: secret, runs, priv: own ? '2' : '3', privName: 'P', author: 'P' }]);
      const who = person(b, 2, role), { seq, ...reply } = send(b, who, op);
      if (!own) assert.ok(seq > 0 && b.elements.get('p').text === secret, 'Fremde private Notiz geändert');
      return JSON.stringify([reply, who.res.queue.length]);
    };
    const card = (n, turned) => ({ op: 'upsert', el: { id: 'p', type: 'card', x: 0, y: 0, w: 200, h: 140, z: 1, title: '~'.repeat(n), description: '' }, ...(turned === undefined ? {} : { turned }) });
    for (const role of ['editor', 'contributor']) {
      // Größte Länge, die noch nicht als zu groß gilt
      const limit = (turned) => {
        let lo = 0, hi = 400000;
        while (lo < hi) {
          const mid = (lo + hi + 1) >> 1;
          if (/tooLarge|noteSize/.test(ask(role, card(mid, turned)))) hi = mid - 1;
          else lo = mid;
        }
        return lo;
      };
      const plain = limit(undefined);
      assert.ok(plain > 0 && plain < 400000, `${role}: Es gibt eine Grenze`);
      for (const turned of ['', 'x', 'G', 'Gehalt', secret]) assert.strictEqual(limit(turned), plain, `${role}: Die Grenze verrät eine fremde private Notiz (${turned})`);
      for (const n of [1, 100, plain, plain + 1]) {
        for (const op of [{ op: 'patch', id: 'p', set: { type: 'card', title: '~'.repeat(n) }, unset: ['text'] }, { op: 'patch', id: 'p', set: { type: 'sticky', text: '~'.repeat(n) }, unset: [] },
          { op: 'upsert', el: { id: 'p', type: 'sticky', x: 0, y: 0, w: 9, h: 9, z: 1, text: '~'.repeat(n) } }, { op: 'cardText', id: 'p', from: 'x', to: 'y'.repeat(n), opId: 'o1' }]) {
          const [first, ...rest] = ['x', 'Gehalt', secret].map((t) => ask(role, op.op !== 'cardText' ? { ...op, turned: t } : { ...op, from: t }));
          assert.ok(rest.every((r) => r === first), `${role}: ${op.op} verrät eine fremde private Notiz`);
        }
      }
    }
    // Die mitwandernde Formatierung gehört ebenso zum Inhalt
    const [el] = boards.expandPatches(board([{ id: 'p', type: 'sticky', x: 0, y: 0, w: 9, h: 9, z: 1, text: secret, runs, priv: '3' }]), [{ op: 'upsert', el: { id: 'p', type: 'sticky', x: 0, y: 0, w: 9, h: 9, z: 1, text: secret + '!' } }], '2').map((o) => o.el);
    assert.ok(!('runs' in el), 'Formatierung einer fremden privaten Notiz');
    // Gegenprobe: An der eigenen privaten Notiz ergänzt der Server das Fehlende
    const b = board([{ id: 'p', type: 'sticky', x: 0, y: 0, w: 9, h: 9, z: 1, text: secret, priv: '2', privName: 'P', author: 'P' }]);
    const [own] = boards.expandPatches(b, [{ ...card(0, 'Gehalt'), el: { ...card(0).el, title: 'Gehalt' } }], '2');
    assert.strictEqual(own.el.title, secret, 'eigene private Notiz');
  }

  /* ---- Schätzrunde und Kommentare: ebenso ---- */
  {
    const comments = require('../lib/comments');
    const make = () => {
      const b = board([frame('zu', 0, { concealed: true }), card('drin', { x: 10, y: 10, w: 100, h: 50, title: 'geheim' }), { id: 'k', type: 'comment', x: 20, y: 60, z: 3, modLock: true, thread: [{ id: 'm', uid: '1', text: 'GEHEIM', at: 1 }] }]);
      return { b, ed: person(b, 2, 'editor') };
    };
    const start = (id) => {
      const { b, ed } = make(), { seq, ...reply } = send(b, ed, { op: 'estimation', action: 'start', elId: id, deck: 'fib' });
      assert.ok(seq > 0 && !b.session.estimation, 'Schätzrunde zu Verborgenem');
      return JSON.stringify([reply, b.metaDirty, ed.res.got]);
    };
    assert.strictEqual(start('drin'), start('gibtesnicht'), 'Schätzrunde verrät, dass es die Karte gibt');
    for (const action of ['reply', 'edit', 'resolve', 'task', 'react', 'decide', 'label', 'delete', 'remove', 'erfunden']) {
      const say = async (id) => {
        const { b, ed } = make();
        try {
          return JSON.stringify([await comments.apply(b, { op: 'comment', action, id, msgId: 'm', text: 'x', emoji: '👍', on: true, resolved: true }, { user: { id: '2', display_name: 'P2' }, client: ed }) ?? null]);
        } catch (e) {
          if (!e.status && e.constructor !== Error) throw e;
          return `${e.status} ${e.message}`;
        }
      };
      const unknown = await say('gibtesnicht');
      for (const id of ['k', 'drin']) assert.strictEqual(await say(id), unknown, `Kommentar ${action}: ${id} verrät sich`);
    }
  }

  /* ---- Verborgen gelöscht: Unter der alten Kennung legt nur die Moderation wieder etwas an, und ihr Vermerk bleibt so lange ---- */
  {
    const make = (concealed) => {
      const b = board([frame('zu', 0, { concealed }), card('k', { x: 10, y: 10, w: 100, h: 50, author: 'GEHEIM', reactions: { '👍': { 1: 'GEHEIM' } }, ext: { c: '1', id: 'GEHEIM', updated: '', hash: '' } })]);
      const own = person(b, 1, 'owner'), ed = person(b, 2, 'editor');
      send(b, own, { op: 'delete', id: 'k' }, { op: 'delete', id: 'zu' });
      return { b, own, ed };
    };
    const back = ({ b }, who) => {
      const reply = send(b, who, { op: 'upsert', el: card('k', { x: 2000, author: 'x' }) });
      return JSON.stringify([reply, b.elements.get('k')]);
    };
    const hid = make(true), open = make(false), boss = make(true);
    const refused = back(hid, hid.ed);
    assert.ok(refused.includes('"blocked":"concealed"') && !refused.includes('GEHEIM') && !hid.b.elements.has('k'), 'Teilnehmende belegt die Kennung eines verborgen gelöschten Elements');
    assert.strictEqual(hid.b.trash.get('k')?.el.author, 'GEHEIM', 'was aufbewahrt wird, bleibt');
    assert.ok(back(hid, hid.own).includes('GEHEIM'), 'und die Moderation holt es mit allem zurück');
    send(hid.b, hid.own, { op: 'delete', id: 'k' });
    assert.ok(!back(hid, hid.ed).includes('blocked'), 'danach offen gelöscht: wie sonst');
    assert.ok(back(open, open.ed).includes('GEHEIM') && back(boss, boss.own).includes('GEHEIM'), 'Gegenprobe: offen gelöscht, und für die Moderation');
  }

  /* ---- Verbergen, Aufdecken und Löschen in einem Paket: Es zählt auch, was zwischendurch galt ---- */
  {
    const activity = require('../lib/activity'), concealReal = activity.conceal, F = 'datei-geheim', cardFile = { [`af_${F}`]: { at: 1, mime: 'application/pdf', name: 'a.pdf', size: 7 } };
    const at = { x: 20, y: 20, w: 60, h: 40, z: 2, author: 'GEHEIM' };
    const kinds = {
      card: card('k', { ...at, ...cardFile }), file: { id: 'k', type: 'file', ...at, fileId: F, name: 'a.pdf' }, sticky: { id: 'k', type: 'sticky', ...at, text: 'geheim' }, text: { id: 'k', type: 'text', ...at, text: 'geheim' },
      shape: { id: 'k', type: 'shape', shape: 'rect', ...at, text: 'geheim' }, frame: { id: 'k', type: 'frame', ...at, title: 'innen' }, comment: { id: 'k', type: 'comment', ...at, thread: [{ id: 'm', text: 'geheim', author: 'P1', uid: '1', at: 1 }] },
      table: { id: 'k', type: 'table', ...at, rows: 1, cols: 1, cells: [['geheim']] }, pen: { id: 'k', type: 'pen', ...at, points: [[0, 0], [5, 5]] },
      doc: { id: 'k', type: 'doc', ...at, title: 'geheim', body: { text: 'geheim', rev: 1 } }, connector: { id: 'k', type: 'connector', z: 2, author: 'GEHEIM', from: { x: 20, y: 20 }, to: { x: 60, y: 60 }, label: 'geheim' },
      // Hängt an etwas im Bereich, liegt selbst aber daneben
      'Linie zu Verborgenem': { id: 'k', type: 'connector', z: 2, author: 'GEHEIM', from: { id: 'anker' }, to: { x: 900, y: 900 }, label: 'geheim' }, 'Kommentar an Verborgenem': { id: 'k', type: 'comment', ...at, x: 900, anchor: { id: 'anker', dx: 1, dy: 1 }, thread: [{ id: 'm', text: 'geheim', author: 'P1', uid: '1', at: 1 }] },
    };
    const cover = { op: 'patch', id: 'zu', set: { concealed: true } }, open = { op: 'patch', id: 'zu', set: {}, unset: ['concealed'] }, del = (id = 'k') => ({ op: 'delete', id });
    const out = (el) => ({ ...el, x: 2000, ...(el.from ? { from: { x: 2000, y: 0 }, to: { x: 2100, y: 0 } } : {}) });
    const run = (el, concealed, there, ...ops) => {
      const b = board([frame('zu', 0, { concealed }), card('anker', { x: 30, y: 30, w: 50, h: 50 }), ...(there ? [el.type === 'doc' ? require('../lib/doc-body').unpack(el, 'b') : el] : [])]), blanked = [];
      const own = Object.assign(person(b, 1, 'owner'), { files: new Map([[F, { id: F, by: '1', open: [], name: 'a.pdf', mime: 'application/pdf', size: 7, at: 1 }]]) }), ed = person(b, 2, 'editor');
      activity.conceal = (id, ids) => blanked.push(...ids);
      send(b, own, ...ops);
      activity.conceal = concealReal;
      const kept = b.trash.get('k'), meta = b.deletedMeta?.get('k');
      const reply = send(b, ed, { op: 'upsert', el: { ...out(el), anchor: undefined } });
      return { kept, meta, blanked, back: b.elements.has('k'), refused: reply.blocked, b, own };
    };
    for (const [kind, el] of Object.entries(kinds)) {
      const hung = kind.includes('Verborgenem'), secret = {
        'verbergen, löschen': run(el, false, true, cover, del()), 'aufdecken, löschen': run(el, true, true, open, del()), 'verbergen, löschen, aufdecken': run(el, false, true, cover, del(), open),
        'verbergen, Bereich löschen, löschen': run(el, false, true, cover, del('zu'), del()), 'verbergen, Anker löschen, löschen': run(el, false, true, cover, del('anker'), del()),
        ...(kind.toLowerCase().includes('comment') || hung ? {} : {
          'verborgen anlegen, aufdecken, löschen': run(el, true, false, { op: 'upsert', el }, open, del()), 'verborgen anlegen, hinausschieben, löschen': run(el, true, false, { op: 'upsert', el }, { op: 'upsert', el: out(el) }, del()),
          'hineinschieben, aufdecken, löschen': run(out(el), true, true, { op: 'upsert', el }, open, del()),
        }),
      };
      for (const [how, r] of Object.entries(secret)) {
        assert.ok(r.kept?.concealed === true && !r.back && r.refused === 'concealed', `${kind}: ${how} → ${JSON.stringify([r.kept?.concealed, r.back, r.refused])}`);
        assert.ok(!r.meta?.files || (r.meta.concealed && !r.meta.open), `${kind}: ${how}, Dateien`);
        if (!how.startsWith('aufdecken')) assert.ok(r.blanked.includes('k'), `${kind}: ${how}, Auszug im Verlauf`);
      }
      const plain = run(el, false, true, del());
      assert.ok(plain.kept?.concealed === false && plain.back && !plain.refused && !plain.blanked.length, `Gegenprobe ${kind}: offen gelöscht holt zurück, wer bearbeitet → ${JSON.stringify([plain.kept?.concealed, plain.back, plain.refused])}`);
    }
    // Verborgen gelöscht, dann in einem Paket ins Offene geholt und wieder gelöscht
    const twice = run(kinds.sticky, true, true, del());
    send(twice.b, twice.own, { op: 'upsert', el: out(kinds.sticky) }, del());
    assert.strictEqual(twice.b.trash.get('k').concealed, true, 'zurückgeholt und gleich wieder gelöscht');
    // Die Moderation bekommt es zurück
    const boss = run(kinds.card, false, true, cover, del());
    send(boss.b, boss.own, { op: 'upsert', el: kinds.card });
    assert.ok(boss.b.elements.get('k')?.author === 'GEHEIM', 'die Moderation holt es zurück');
    // Private Beiträge, aufgedeckt und gleich gelöscht: der eigene bleibt privat, fremde gehören danach der Moderation
    for (const [whose, step, want] of [['1', { op: 'reveal', ids: ['k'] }, 'privat'], ['1', { op: 'privateMode', active: false }, 'privat'], ['3', { op: 'privateMode', active: false }, 'verborgen']]) {
      const b = board([{ ...kinds.sticky, priv: whose, privName: 'x' }], { privateMode: { active: true, by: 'P1', byId: '1', startedAt: 1, anonymous: false } }), own = person(b, 1, 'owner');
      send(b, own, step, del());
      const kept = b.trash.get('k');
      assert.ok(!b.elements.has('k') && (want === 'privat' ? kept === null && !b.hiddenGone?.has('k') : kept.concealed && b.hiddenGone.has('k')), `${step.op}, Beitrag von ${whose}: ${JSON.stringify(kept)}`);
    }
  }

  /* ---- Schätzrunde und Besprechung: Einen Titel, den in diesem Paket etwas verbirgt, erfährt niemand ---- */
  {
    const at = { w: 100, h: 50, title: 'GEHEIM' }, inside = card('k', { x: 10, y: 10, ...at }), outside = card('k', { x: 2000, y: 10, ...at }), put = (el) => ({ op: 'upsert', el });
    const cover = { op: 'patch', id: 'zu', set: { concealed: true } }, open = { op: 'patch', id: 'zu', set: {}, unset: ['concealed'] };
    const start = { op: 'estimation', action: 'start', elId: 'k', deck: 'fib' }, vor = { op: 'estimation', action: 'start', elId: 'vor', deck: 'fib', queue: ['k'] }, next = { op: 'estimation', action: 'next' };
    const talk = { op: 'discussion', action: 'start', topics: [{ id: 'vor' }, { id: 'k' }] };
    const heard = (concealed, there, ...packets) => {
      const b = board([frame('zu', 0, { concealed }), card('vor', { x: 3000, title: 'Vorher' }), ...there]), own = person(b, 1, 'owner'), ed = person(b, 2, 'editor'), before = ed.res.got.length;
      for (const p of packets) send(b, own, ...p);
      return JSON.stringify([ed.res.got.slice(before), b.session.estimation, b.session.discussion]);
    };
    const secret = {
      'verborgen anlegen': [true, [], [put(inside)]], 'verbergen': [false, [inside], [cover]], 'hineinschieben': [true, [outside], [{ op: 'patch', id: 'k', set: { x: 10 } }]],
    };
    const ways = {
      'Schätzrunde': (pre) => [[...pre, start]], 'nächste Karte': (pre) => [[vor], [...pre, next]], 'nächste, weil gelöscht': (pre) => [[vor], [...pre, { op: 'delete', id: 'vor' }]],
      'nächste, weil umgewandelt': (pre) => [[vor], [...pre, put({ id: 'vor', type: 'sticky', x: 3000, y: 0, w: 99, h: 99, z: 1, text: 'x' })]], 'Besprechung': (pre) => [[...pre, talk]],
    };
    for (const [how, [concealed, there, pre]] of Object.entries(secret)) for (const [what, packets] of Object.entries(ways)) {
      // In der Warteschlange stehen nur Karten, die es beim Start schon gab
      if (what.startsWith('nächste') && !there.length) continue;
      const known = there.length ? /"title":"GEHEIM"[^{}]*"revealed"|"id":"k","title":"GEHEIM","votes"/ : /GEHEIM/;
      assert.ok(!known.test(heard(concealed, there, ...packets(pre))), `${what}, ${how}`);
    }
    for (const [what, packets] of Object.entries(ways)) assert.ok(/"title":"GEHEIM"[^{}]*"revealed"|"id":"k","title":"GEHEIM","votes"/.test(heard(false, [inside], ...packets([]))), `Gegenprobe: ${what}, offen`);
    for (const [how, [concealed, there, pre]] of Object.entries(secret)) assert.strictEqual(JSON.parse(heard(concealed, there, [...pre, talk]))[2].topics.map((t) => t.id).join(), 'vor', `Besprechung ohne das Verborgene, ${how}`);
    // Reihenfolge nach Stimmen: Themen sind hier Frames
    const topic = frame('k', 0, { x: 10, y: 10, w: 100, h: 50, kind: 'topic', title: 'GEHEIM' }), open2 = frame('vor', 3000, { kind: 'topic', title: 'Vorher' }), ranked = { op: 'discussion', action: 'start', byVotes: true };
    for (const [pre, want] of [[[put(topic), put(open2), cover], 'vor'], [[put(topic), put(open2)], 'k,vor']]) assert.strictEqual(JSON.parse(heard(false, [], [...pre, ranked]))[2].topics.map((t) => t.id).sort().join(), want, 'Themengruppen');
    // Erst nach dem Start verborgen: Bis dahin wurde nichts verteilt
    for (const go of [start, { ...talk, topics: [{ id: 'k' }] }]) {
      assert.ok(!heard(false, [], [put(inside), go, cover]).includes('GEHEIM'), `${go.op}, dann verbergen`);
      assert.ok(!heard(true, [], [put(outside), go, put(inside)]).includes('GEHEIM'), `${go.op}, dann hineinschieben`);
    }
    // Zweimal gestartet, dazwischen verborgen: Der zweite Start kennt den neuen Stand
    for (const go of [talk, ranked]) assert.strictEqual(JSON.parse(heard(false, [topic, open2], [go, cover, go]))[2].topics.map((t) => t.id).join(), 'vor', 'zweiter Start');
    // Aufgedeckt, gestartet und gelöscht: Auch dann hat den Titel niemand gesehen
    for (const go of [start, { ...talk, topics: [{ id: 'k' }] }]) assert.ok(!heard(true, [inside], [open, go, { op: 'delete', id: 'k' }]).includes('GEHEIM'), `${go.op}, dann löschen`);
    // Aufgedeckt und dann gestartet gilt wie in getrennten Paketen
    assert.strictEqual(JSON.parse(heard(true, [inside], [open, start]))[1].title, 'GEHEIM', 'aufdecken, dann schätzen');
    // Eine laufende Runde behält ihren Titel, wenn die Karte später verborgen wird
    assert.strictEqual(JSON.parse(heard(false, [inside], [start], [cover, { op: 'estimation', action: 'reset' }]))[1].title, 'GEHEIM', 'laufende Runde');
  }

  /* ---- Angelegt oder geändert und im selben Paket gelöscht: Andere erfahren nur vom Löschen ---- */
  {
    const at = { x: 20, y: 20, w: 60, h: 40, z: 2 }, S = 'GEHEIM', far = { op: 'upsert', el: card('andere', { x: 3000 }) }, del = { op: 'delete', id: 'k' }, open = { op: 'patch', id: 'zu', set: {}, unset: ['concealed'] };
    const kinds = {
      card: { id: 'k', type: 'card', ...at, title: S }, sticky: { id: 'k', type: 'sticky', ...at, text: S }, table: { id: 'k', type: 'table', ...at, rows: 2, cols: 1, cells: [[S], ['b']] },
      comment: { id: 'k', type: 'comment', ...at, thread: [{ id: 'm', text: S, author: 'P1', uid: '1', at: 1 }] }, pen: { id: 'k', type: 'pen', ...at, color: '#123456', points: [[0, 0], [5, 5]], label: S }, connector: { id: 'k', type: 'connector', z: 2, from: { x: 20, y: 20 }, to: { x: 60, y: 60 }, label: S },
    };
    const plain = { card: { title: 'x' }, sticky: { text: 'x' }, table: { cells: [['x'], ['b']] } };
    const told = (el, steps, { concealed = true, session = {} } = {}) => {
      const b = board([frame('zu', 0, { concealed }), ...(el ? [el] : [])], session), own = person(b, 1, 'owner'), seen = [person(b, 2, 'editor'), person(b, 3, 'viewer'), person(b, 4, 'commenter')];
      own.res.push = (msg) => own.res.got.push(msg.type === 'ops' ? msg.ops : msg);
      const reply = send(b, own, ...(typeof steps === 'function' ? steps(b) : steps));
      return { b, own, reply, got: seen.map((c) => c.res.got) };
    };
    const quiet = (what, { b, got }) => {
      assert.ok(!b.elements.has('k'), `${what}: gelöscht`);
      for (const list of got) {
        assert.ok(!JSON.stringify(list).includes(S) && !list.some((o) => o.op !== 'delete' && (o.id === 'k' || o.el?.id === 'k')), `${what} → ${JSON.stringify(list)}`);
        assert.ok(list.some((o) => o.op === 'delete' && o.id === 'k'), `${what}: Das Löschen kommt an`);
      }
    };
    for (const [kind, el] of Object.entries(kinds)) {
      quiet(`${kind} anlegen`, told(null, [{ op: 'upsert', el }, del]));
      quiet(`${kind} anlegen, aufdecken`, told(null, [{ op: 'upsert', el }, open, del]));
      quiet(`${kind} ganz ändern`, told({ ...el, ...plain[kind] }, [{ op: 'upsert', el: { ...el, y: 30 } }, far, del]));
      quiet(`${kind} teilweise ändern`, told(el, [{ op: 'patch', id: 'k', set: { z: 9 } }, far, del]));
      quiet(`offene ${kind}`, told({ ...el, ...plain[kind] }, [{ op: 'upsert', el: { ...el, y: 30 } }, far, del], { concealed: false }));
    }
    const type = (b, more) => ({ op: 'ttext', id: 'k', base: b.opSeq, opId: 'tippen', ops: [{ p: 0, i: S }], ...more });
    quiet('Notiz tippen', told({ ...kinds.sticky, text: 'x' }, (b) => [type(b, { field: 'text' }), del]));
    quiet('Zelle tippen', told({ ...kinds.table, cells: [['x'], ['b']] }, (b) => [type(b, { cell: [0, 0] }), del]));
    quiet('Zelle ändern', told({ ...kinds.table, cells: [['x'], ['b']] }, [{ op: 'tpatch', id: 'k', cells: [[0, 0, S]] }, del]));
    quiet('Zeile einfügen', told(kinds.table, [{ op: 'tstruct', id: 'k', action: 'insertRows', at: 1, count: 1, opId: 'zeile' }, { op: 'tpatch', id: 'k', cells: [[1, 0, S]] }, del]));
    // Wer tippte, bekommt trotzdem eine Antwort: Sonst wartete die Eingabe für immer auf ihre Bestätigung
    const typed = told({ ...kinds.sticky, text: 'x' }, (b) => [type(b, { field: 'text' }), del]);
    assert.ok(typed.own.res.got.some((m) => m.type === 'tsync' && m.gone && m.req === 'tippen'), `Antwort an die tippende Person: ${JSON.stringify(typed.own.res.got)}`);
    // Privates: aufgedeckt und gleich gelöscht
    const session = { privateMode: { active: true, by: 'P1', byId: '1', startedAt: 1, anonymous: false } }, priv = { ...kinds.sticky, x: 2000, priv: '1', privName: 'x' };
    for (const step of [{ op: 'reveal', ids: ['k'] }, { op: 'privateMode', active: false }, { op: 'patch', id: 'k', set: { y: 50 } }]) quiet(`privat, ${step.op}`, told(priv, [step, del], { session }));
    // Gegenprobe: Gelöscht und im selben Paket zurückgeholt kommt an
    const back = told({ ...kinds.sticky, x: 2000, text: 'x' }, [del, { op: 'upsert', el: { ...kinds.sticky, x: 2000 } }]);
    assert.ok(back.b.elements.has('k') && back.got.every((l) => l.at(-1).el?.text === S), 'Gegenprobe: zurückgeholt');
  }

  /* ---- Zwischenstände: Wer etwas nicht durchgehend sehen durfte, erhält nur den Endstand. Beide Transporte, danach lässt sich weitertippen. ---- */
  {
    const activity = require('../lib/activity'), record = activity.record, conceal = activity.conceal, S = 'GEHEIM', at = { x: 20, y: 20, w: 60, h: 40, z: 2 };
    const far = { op: 'upsert', el: card('andere', { x: 3000 }) }, put = (el) => ({ op: 'upsert', el });
    const cover = put(frame('zu', 0, { concealed: true })), open = put(frame('zu', 0)); // je Element gilt nur ein Patch im Paket
    const mod = { active: true, by: 'P1', byId: '1', startedAt: 1, facilitators: ['1', '5'], editLock: false, reserveTools: false }, pm = { active: true, by: 'P1', byId: '1', startedAt: 1, anonymous: false };
    const live = (c) => {
      const got = [];
      c.res = { got, write: (line) => (String(line).startsWith('data: ') && got.push(JSON.parse(String(line).slice(6))), true), writableLength: 0, once() {}, on() {}, end() {} };
      return c;
    };
    const poll = (c) => ((c.res.push = (msg) => c.res.got.push(JSON.parse(JSON.stringify(msg)))), c);
    const kinds = {
      Notiz: { el: { id: 'k', type: 'sticky', ...at, text: 'alt' }, field: 'text' }, Karte: { el: { id: 'k', type: 'card', ...at, title: 'alt', desc: '' }, field: 'title' },
      Tabelle: { el: { id: 'k', type: 'table', ...at, rows: 2, cols: 1, cells: [['alt'], ['b']] }, cell: [0, 0] },
    };
    for (const [kind, { el, field, cell }] of Object.entries(kinds)) {
      const with_ = (t) => (cell ? { ...el, cells: [[t], ['b']] } : { ...el, [field]: t }), where = cell ? { cell } : { field };
      const type = (b, i, opId, base = b.opSeq) => ({ op: 'ttext', id: 'k', ...where, base, opId, ops: [{ p: 0, i }] });
      const set = (t) => (cell ? { op: 'tpatch', id: 'k', cells: [[...cell, t]] } : { op: 'patch', id: 'k', set: { [field]: t } });
      const changes = { getippt: (b) => [type(b, S, 'eins'), far, cell ? set('neu') : put(with_('neu'))], gesetzt: () => [set(S), far, put(with_('neu'))], ganz: () => [put(with_(S)), far, put(with_('neu'))] };
      if (cell) changes.umgebaut = () => [{ op: 'tstruct', id: 'k', action: 'insertRows', at: 0, count: 1, opId: 'reihe' }, { op: 'tpatch', id: 'k', cells: [[0, 0, S]] }, { op: 'tstruct', id: 'k', action: 'deleteRows', at: 0, count: 1, opId: 'weg' }, set('neu')];
      const cases = {
        'verborgen, dann aufgedeckt': { concealed: true, wrap: (c) => [...c, open] },
        'sichtbar, verborgen, wieder sichtbar': { concealed: false, wrap: (c) => [cover, ...c, open] },
        'hineingeschoben, wieder heraus': { concealed: true, x: 2000, at: 20, wrap: (c) => [put({ ...el, x: 20 }), far, ...c, put({ ...with_('neu'), x: 2000 })] },
        'sichtbar geändert, verborgen, ersetzt, aufgedeckt': { concealed: false, wrap: (c) => [c[0], cover, ...c.slice(1), open] },
        'sichtbar geändert, verborgen, herausgeschoben und ersetzt': { concealed: false, wrap: (c) => [c[0], cover, put({ ...with_('neu'), x: 2000 }), open], moved: true },
        'privat, einzeln aufgedeckt': { priv: '1', x: 2000, wrap: (c) => [...c, { op: 'reveal', ids: ['k'] }] },
        'privat, Modus beendet': { priv: '1', x: 2000, wrap: (c) => [...c, { op: 'privateMode', active: false }] },
        'privat, erst nach dem Aufdecken ersetzt': { priv: '1', x: 2000, wrap: (c) => [c[0], { op: 'privateMode', active: false }, ...c.slice(1)] },
        'verborgen, Moderation im selben Paket vergeben': { concealed: true, wrap: (c) => [...c, { op: 'moderation', addFacilitator: '2' }, open] },
      };
      for (const [how, c] of Object.entries(cases)) for (const [change, make] of Object.entries(changes)) {
        const what = `${kind} ${change}, ${how}`, first = { ...el, ...(c.x ? { x: c.x } : {}), ...(c.priv ? { priv: c.priv, privName: 'P1' } : {}) };
        const b = board([frame('zu', 0, { concealed: !!c.concealed }), first], { moderation: mod, ...(c.priv ? { privateMode: pm } : {}) });
        const own = poll(person(b, 1, 'owner')), ed = live(person(b, 2, 'editor')), viewer = poll(person(b, 3, 'viewer')), boss = poll(person(b, 5, 'editor')), labels = new Map(), base = b.opSeq;
        own.res.got.length = 0;
        // Verlauf: je Element und Art der letzte Auszug, wie activity.js zusammenfasst
        activity.record = (id, actor, art, e, { label } = {}) => e && !e.priv && labels.set(e.id, label ?? JSON.stringify([e.title, e.text, e.cells]));
        activity.conceal = (id, ids) => ids.forEach((x) => labels.has(x) && labels.set(x, ''));
        // Die ganzen Elemente der Fälle tragen die Lage von el: an die Lage des Falls anpassen
        const place = (o) => (o.op === 'upsert' && o.el.id === 'k' ? { ...o, el: { ...o.el, x: c.at ?? first.x } } : o);
        send(b, own, ...c.wrap(make(b).map(place)));
        Object.assign(activity, { record, conceal });
        const now = b.elements.get('k'), clean = (e) => JSON.parse(JSON.stringify(e));
        assert.ok(now && !now.priv && JSON.stringify(now).includes('neu') && !JSON.stringify(now).includes(S), `${what}: Endstand ${JSON.stringify(now)}`);
        const readers = [ed, viewer, ...(c.priv ? [boss] : [])];
        for (const r of readers) {
          assert.ok(!JSON.stringify(r.res.got).includes(S), `${what}: ${r.user.name} erhält ${JSON.stringify(r.res.got)}`);
          const last = r.res.got.flatMap((m) => m.ops || []).filter((o) => o.el?.id === 'k' || o.id === 'k').at(-1);
          assert.deepStrictEqual(last?.el, clean(now), `${what}: ${r.user.name} hat den Endstand`);
          // Schon mit der ersten Nachricht dieser Nummer: Was die Person danach ändert, rechnet mit ihr
          assert.deepStrictEqual(r.res.got.find((m) => m.type === 'ops').ops.findLast((o) => o.el?.id === 'k')?.el, clean(now), `${what}: ${r.user.name}, erste Nachricht`);
        }
        assert.ok(!JSON.stringify([...labels]).includes(S), `${what}: Verlauf`);
        // Wer durchgehend sehen darf, erhält weiter jeden Schritt, und die tippende Person ihre Bestätigung
        if (change === 'getippt' && !(cell && (c.at || c.moved))) { // Eine Tabelle, die im selben Paket noch als Ganzes kommt, bestätigt die Antwort
          assert.ok(own.res.got.some((m) => m.ops?.some((o) => o.edits?.some((e) => e.opId === 'eins'))), `${what}: Bestätigung`);
          if (!c.priv) assert.ok(boss.res.got.some((m) => m.ops?.some((o) => o.edits?.length && !o.edits[0].opId)), `${what}: Die Moderation sieht die Schritte`);
        }
        // Danach weitertippen: vom alten Stand aus (er wird abgeglichen, ohne Zwischentext zu zeigen) und vom neuen
        ed.res.got.length = 0;
        const edit = (...ops) => send(b, ed, ...ops);
        if (!c.priv && !c.concealed) edit(type(b, 'X', 'zwei', base));
        edit({ op: 'tsync', id: 'k', ...where, base, req: 'r' });
        assert.ok(ed.res.got.some((m) => m.type === 'tsync' && m.text !== undefined) && !JSON.stringify(ed.res.got).includes(S), `${what}: Nachfrage → ${JSON.stringify(ed.res.got)}`);
        const text = () => (cell ? b.elements.get('k').cells[cell[0]][cell[1]] : b.elements.get('k')[field]), before = text();
        edit(type(b, 'Y', 'drei'));
        assert.ok(text() === `Y${before}` && ed.res.got.some((m) => m.ops?.some((o) => o.edits?.some((e) => e.opId === 'drei'))), `${what}: weitertippen → ${text()}`);
      }
      // Titel einer Schätzrunde und eines Themas: der vom Ende
      if (kind === 'Karte') for (const go of [{ op: 'estimation', action: 'start', elId: 'k', deck: 'fib' }, { op: 'discussion', action: 'start', topics: [{ id: 'k' }] }]) {
        const b = board([frame('zu', 0, { concealed: true }), el]), own = person(b, 1, 'owner'), ed = person(b, 2, 'editor');
        send(b, own, set(S), ...(go.op === 'estimation' ? [go, put(with_('neu')), open] : [open, put(with_(S)), go, put(with_('neu'))]));
        assert.ok(!JSON.stringify(ed.res.got).includes(S) && (b.session.estimation?.title || b.session.discussion?.topics[0].title) === 'neu', `${go.op}: Titel → ${JSON.stringify(b.session.estimation || b.session.discussion)}`);
      }
      // Moderation im selben Paket vergeben, das Element bleibt verborgen: Auch auf Nachfrage kein Zwischentext
      {
        const b = board([frame('zu', 0, { concealed: true }), el], { moderation: mod }), own = person(b, 1, 'owner'), ed = live(person(b, 2, 'editor')), base = b.opSeq;
        send(b, own, type(b, S, 'eins'), far, cell ? set('neu') : put(with_('neu')), { op: 'moderation', addFacilitator: '2' });
        assert.ok(b.session.moderation.facilitators.includes('2'));
        send(b, ed, { op: 'tsync', id: 'k', ...where, base, req: 'r' });
        assert.ok(ed.res.got.some((m) => m.type === 'tsync' && m.text === 'neu') && !JSON.stringify(ed.res.got).includes(S), `${kind}, neue Moderation: ${JSON.stringify(ed.res.got)}`);
      }
      // Eine Tabelle, die schon vorher zu sehen war: Offene Eingaben darin ziehen mit
      if (cell) {
        const b = board([frame('zu', 0), el]), own = person(b, 1, 'owner'), ed = person(b, 2, 'editor'), base = b.opSeq;
        send(b, own, cover, { op: 'tstruct', id: 'k', action: 'insertRows', at: 0, count: 1, opId: 'reihe' }, open);
        assert.ok(ed.res.got.some((o) => o.structs?.length === 1 && o.structs[0].action === 'insertRows' && o.el.rows === 3), `Umbau: ${JSON.stringify(ed.res.got)}`);
        send(b, ed, { op: 'tpatch', id: 'k', cells: [[1, 0, 'später']], sb: base, opId: 'spaet' });
        assert.deepStrictEqual(b.elements.get('k').cells.map((r) => r[0]), ['', 'alt', 'später'], 'Eine Zelle vom Stand davor landet in der richtigen Zeile');
      }
    }
  }

  /* ---- Privater Modus: Beim Anlegen zählt, was an dieser Stelle des Pakets gilt. Beide Transporte, mit einem zweiten Fenster der Person. ---- */
  {
    const activity = require('../lib/activity'), { record } = activity, S = 'GEHEIM', at = { x: 20, y: 20, w: 60, h: 40, z: 2, author: 'erfunden' };
    const mode = (anonymous) => ({ op: 'privateMode', active: true, anonymous }), offen = mode(false), anonym = mode(true), ende = { op: 'privateMode', active: false };
    const running = (anonymous, byId = '2') => ({ active: true, by: `P${byId}`, byId, startedAt: 1, anonymous }), step = { op: 'retro', action: 'start', steps: ['collect'], opts: { anonymous: true } };
    const lead = { active: true, by: 'P1', byId: '1', startedAt: 1, facilitators: ['1'], editLock: false, reserveTools: true };
    const copy = (x) => JSON.parse(JSON.stringify(x));
    const live = (c) => {
      const got = [];
      c.res = { got, write: (line) => (String(line).startsWith('data: ') && got.push(JSON.parse(String(line).slice(6))), true), writableLength: 0, once() {}, on() {}, end() {} };
      return c;
    };
    const poll = (c) => ((c.res.push = (msg) => c.res.got.push(copy(msg))), c);
    const kinds = { Notiz: { type: 'sticky', text: S }, Karte: { type: 'card', title: S, desc: '' }, Tabelle: { type: 'table', rows: 1, cols: 1, cells: [[S]] } };
    for (const [kind, content] of Object.entries(kinds)) {
      const el = { id: 'k', ...at, ...content }, neu = { op: 'upsert', el }, weg = { op: 'delete', id: 'k' };
      const tippen = { op: 'ttext', id: 'k', field: content.title ? 'title' : 'text', opId: 't1', ops: [{ p: 0, i: S }] };
      const leer = { ...el, author: 'P2', ...(content.cells ? { cells: [['']] } : content.title ? { title: '' } : { text: '' }) };
      // want: 'offen' (für alle mit Namen), 'privat', 'anonym' (privat ohne Namen), 'gezeigt' (aufgedeckt ohne Namen)
      const cases = [
        ['Start', [offen, neu], 'privat'], ['anonymer Start', [anonym, neu], 'anonym'], ['Start mit der Retro', [step, neu], 'anonym'],
        ['anonym, dann mit Namen', [anonym, offen, neu], 'privat'], ['mit Namen, dann anonym', [offen, anonym, neu], 'anonym'],
        ['angelegt, dann anonym', [offen, neu, anonym], 'anonym'], ['anonym angelegt, dann mit Namen', [anonym, neu, offen], 'anonym'],
        ['läuft, wird anonym', [anonym, neu], 'anonym', { pm: running(false) }], ['läuft anonym, wird offen', [offen, neu], 'privat', { pm: running(true) }],
        ['Ende', [ende, neu], 'offen', { pm: running(false) }], ['anonymes Ende', [ende, neu], 'offen', { pm: running(true) }],
        ['Start, Ende', [offen, neu, ende], 'offen'], ['anonymer Start, Ende', [anonym, neu, ende], 'gezeigt'], ['läuft, angelegt, Ende', [neu, ende], 'offen', { pm: running(false) }],
        ['Start, Ende, angelegt', [anonym, ende, neu], 'offen'], ['Start, Ende, Start', [offen, ende, anonym, neu], 'anonym'], ['vor dem Start angelegt', [neu, offen], 'offen'],
        ['Start abgelehnt', [anonym, neu], 'offen', { moderation: lead }], ['Umstellen abgelehnt', [anonym, neu], 'privat', { pm: running(false, '1') }], ['Ende abgelehnt', [ende, neu], 'privat', { pm: running(false, '1') }],
        ['Gelöschtes zurückgeholt', [weg, offen, neu], 'offen', { before: { ...el, author: 'P2' } }], ['Privates gelöscht, nach dem Ende zurück', [weg, ende, neu], 'offen', { pm: running(false), before: { ...el, author: 'P2', priv: '2', privName: 'P2' } }],
        ...(content.cells ? [] : [['Leeres beschrieben', [offen, neu], 'privat', { before: leer }], ['Leeres nach dem Ende beschrieben', [ende, neu], 'offen', { pm: running(false), before: leer }],
          // So bündelt der Browser: Tippen beginnt nach dem Start kein neues Paket
          ['Start, in Leeres getippt', [offen, tippen], 'privat', { before: leer }], ['anonymer Start, in Leeres getippt', [anonym, tippen], 'anonym', { before: leer }],
          ['Ende, in Leeres getippt', [ende, tippen], 'offen', { pm: running(false), before: leer }], ['Start, getippt, Ende', [offen, tippen, ende], 'offen', { before: leer }]]),
      ];
      for (const [how, ops, want, { pm, moderation, before } = {}] of cases) {
        const what = `${kind}, ${how}`, b = board(before ? [before] : [], { ...(pm ? { privateMode: pm } : {}), ...(moderation ? { moderation } : {}) });
        const second = live(person(b, 2, 'editor')), own = poll(person(b, 2, 'editor')), owner = poll(person(b, 1, 'owner')), ed = live(person(b, 3, 'editor')), viewer = poll(person(b, 4, 'viewer')), log = [];
        second.user = { ...second.user, clientId: 'c2-zweites' };
        boards.rooms.get(b.id).set('c2-zweites', second);
        activity.record = (id, actor, art, e) => e && !e.priv && log.push([actor.name, art, e.id]);
        const reply = copy(send(b, own, ...ops.map((o) => (o === tippen ? { ...o, base: b.opSeq } : o))));
        activity.record = record;
        const now = b.elements.get('k'), hidden = want === 'privat' || want === 'anonym', nameless = want === 'anonym' || want === 'gezeigt';
        assert.deepStrictEqual([now.priv, now.privName, !!now.anon, now.author], [hidden ? '2' : undefined, hidden ? (nameless ? '' : 'P2') : undefined, nameless, nameless ? undefined : 'P2'], `${what}: ${JSON.stringify(now)}`);
        const last = (c, id = 'k') => c.res.got.flatMap((m) => m.ops || []).filter((o) => o.el?.id === id).at(-1)?.el;
        const said = (c) => JSON.stringify(c.res.got.map((m) => ({ ...m, ops: (m.ops || []).filter((o) => o.el?.id === 'k' || o.id === 'k') })));
        for (const c of [owner, ed, viewer]) {
          assert.strictEqual(JSON.stringify(c.res.got).includes(S), !hidden, `${what}: ${c.user.name} erhält ${said(c)}`);
          if (nameless) assert.ok(!/P2|erfunden|author|"by"/.test(said(c)), `${what}: ${c.user.name} erfährt den Namen ${said(c)}`);
          assert.ok(last(c) && (hidden ? last(c).hidden : JSON.stringify(last(c)).includes(S) && !last(c).priv), `${what}: ${c.user.name} sieht ${said(c)}`);
        }
        // Die Person selbst: im zweiten Fenster ganz, im sendenden über das Kennzeichen der Antwort
        assert.ok(JSON.stringify(last(second)).includes(S) && last(second).priv === now.priv && !!last(second).anon === nameless, `${what}: zweites Fenster ${said(second)}`);
        const mark = (reply.marks || []).filter((m) => m.id === 'k');
        assert.deepStrictEqual(mark, hidden ? [{ id: 'k', priv: '2', privName: now.privName, anon: nameless }] : nameless ? [{ id: 'k', anon: true }] : [], `${what}: Kennzeichen ${JSON.stringify(reply.marks)}`);
        if (hidden || nameless) assert.ok(!log.some(([, art, id]) => id === 'k' && art !== 'deleted'), `${what}: Verlauf ${JSON.stringify(log)}`);
        else if (!['Start, Ende', 'läuft, angelegt, Ende', 'Start, getippt, Ende'].includes(how)) assert.ok(log.some(([name, art, id]) => name === 'P2' && id === 'k' && art !== 'deleted'), `${what}: Verlauf ${JSON.stringify(log)}`);
        // Danach endet der Modus: Alle sehen den Beitrag, ohne Namen bleibt er ohne
        for (const c of [owner, ed, viewer]) c.res.got.length = 0;
        send(b, owner, ende);
        assert.ok(![...b.elements.values()].some((e) => e.priv), `${what}: nach dem Ende`);
        if (hidden) for (const c of [owner, ed, viewer]) assert.ok(JSON.stringify(last(c)).includes(S) && !last(c).priv && (last(c).author === undefined) === nameless, `${what}: aufgedeckt, ${c.user.name} ${said(c)}`);
      }
    }
  }

  /* ---- Zurückgeholt durch die Moderation, auch lange danach: Prüfungen und Sprechernotizen gelten wieder ---- */
  {
    const sealed = new Set(), run = async (sql, args = []) => {
      const m = /UPDATE (reviews|slide_notes) SET restricted = (true|false)/.exec(sql);
      if (m) for (const id of [args[1]].flat()) sealed[m[2] === 'true' ? 'add' : 'delete'](`${m[1]}:${id}`);
      return { rows: [], rowCount: 0 };
    };
    let hold = null;
    Object.assign(db, { query: run, tx: async (fn) => {
      const r = await fn({ query: run });
      await hold;
      return r;
    } });
    const settled = async () => {
      for (let i = 0; i < 20; i++) await new Promise((r) => setImmediate(r));
      return [...sealed].sort().join();
    };
    const make = () => {
      sealed.clear();
      const b = board([frame('zu', 0, { concealed: true })]);
      return { b, own: person(b, 1, 'owner') };
    };
    const back = { op: 'upsert', el: frame('zu', 0) };
    {
      const { b, own } = make();
      send(b, own, { op: 'delete', id: 'zu' });
      await boards.flushBoard(b.id);
      assert.strictEqual(await settled(), 'reviews:zu,slide_notes:zu', 'Gegenprobe: verborgen gelöscht');
      for (const active of [true, false]) send(b, own, { op: 'privateMode', active });
      send(b, own, back);
      assert.strictEqual(await settled(), '', 'nach dem Speichern und einem privaten Modus');
      b.removed = true;
    }
    {
      const { b, own } = make();
      send(b, own, { op: 'delete', id: 'zu' });
      let go;
      hold = new Promise((r) => (go = r));
      const saving = boards.flushBoard(b.id);
      await settled();
      send(b, own, back);
      sealed.add('reviews:zu').add('slide_notes:zu'); // die Sperre der noch laufenden Transaktion gilt erst jetzt
      go();
      await saving;
      for (let i = 0; i < 100 && await settled(); i++) await new Promise((r) => setTimeout(r, 10));
      assert.strictEqual(await settled(), '', 'zurückgeholt, während das Speichern läuft');
      b.removed = true;
    }
    Object.assign(db, { query: real.query, tx: real.tx });
  }

  /* ---- Solange das Speichern läuft, gilt weiter, was verborgen gelöscht wurde ---- */
  {
    const b = board([frame('zu', 0, { concealed: true }), card('k', { x: 10, y: 10, w: 100, h: 50 })]);
    send(b, person(b, 1, 'owner'), { op: 'delete', id: 'k' });
    let go, fail = false;
    db.tx = async () => {
      await new Promise((r) => (go = r));
      if (fail) throw new Error('Datenbank weg');
    };
    let saving = boards.flushBoard(b.id);
    while (!go) await new Promise((r) => setImmediate(r));
    assert.strictEqual(b.trash.get('k')?.concealed, true, 'während des Speicherns');
    go();
    await saving;
    assert.strictEqual(b.trash.size, 0, 'danach');
    // Gescheitert: bleibt vermerkt
    b.trash.set('w', { el: card('w'), concealed: true, at: 1 });
    [go, fail] = [null, true];
    db.query = async () => {
      throw new Error('Datenbank weg');
    };
    saving = boards.flushBoard(b.id);
    while (!go) await new Promise((r) => setImmediate(r));
    go();
    await saving;
    assert.ok(b.trash.has('w') && b.saveFailed, 'nach einem Fehler');
    b.removed = true;
    Object.assign(db, { query: real.query, tx: real.tx });
  }

  /* ---- Wer das Recht zu bearbeiten verliert, steht nicht weiter in der Moderation ---- */
  {
    const make = () => {
      const b = board([]);
      b.session.moderation = { active: true, by: 'P1', byId: '1', facilitators: ['2', '4'], editLock: false, reserveTools: false };
      return b;
    };
    const roles = { 2: 'viewer', 4: 'editor' };
    db.one = async (sql, args) => (/FROM users WHERE id/.test(sql) ? { id: args[0], role: 'user' } : null);
    db.query = async (sql, args) => ({ rows: /b\.owner_id/.test(sql) ? [{ id: args[0], owner_id: '1', link_access: 'private', member_role: roles[args[1]] }] : [], rowCount: 0 });
    const led = async (b, how) => {
      how(b);
      for (let i = 0; i < 50; i++) await new Promise((r) => setImmediate(r));
      return b.session.moderation.facilitators.join();
    };
    assert.strictEqual(await led(make(), () => {}), '2,4', 'Gegenprobe');
    assert.strictEqual(await led(make(), (b) => boards.kickUser(b.id, '2')), '4', 'Mitglied herabgestuft, ohne offene Verbindung');
    assert.strictEqual(await led(make(), (b) => boards.kickWhere(b.id, () => false, 'access')), '4', 'Rolle des Teams geändert');
    assert.strictEqual(await led(make(), () => boards.kickUser(null, '2')), '4', 'Rolle des Kontos geändert');
    assert.strictEqual(await led(make(), (b) => boards.kickChanged(b.id)), '4', 'Link-Freigabe geändert');
    Object.assign(db, { query: real.query, one: real.one });
  }

  /* ---- Vorgeschriebener zweiter Faktor: Ohne ihn ruhen die Vorrechte der Administration ---- */
  {
    const rights = require('../lib/admin-rights'), on = { requireMfaAdmins: true }, off = { requireMfaAdmins: false };
    const boss = (o = {}) => ({ id: '9', role: 'admin', password_hash: 'x', totp_enabled: false, ...o });
    const ext = { password_hash: rights.EXTERNAL_HASH };
    for (const [what, user, method, security, want] of [
      ['nicht vorgeschrieben', boss(), 'local', off, 'admin'], ['ohne Faktor', boss(), 'local', on, 'user'], ['mit Faktor', boss({ totp_enabled: true }), 'local', on, 'admin'],
      ['Keycloak', boss(ext), 'oidc', on, 'admin'], ['LDAP', boss(ext), 'ldap', on, 'user'], ['Keycloak mit lokalem Kennwort', boss(), 'oidc', on, 'user'], ['ohne Vorrechte', boss({ role: 'user' }), 'local', on, 'user'],
    ]) {
      const got = rights.judge(user, method, security);
      assert.strictEqual(got.role, want, what);
      assert.strictEqual(rights.isAdminAccount(got), user.role === 'admin', `${what}: Rolle des Kontos`);
    }
    // Fremdes Board: Auch wer die Person selbst geladen hat, kommt nicht daran vorbei
    settings.get = async () => ({ security: on });
    db.query = async (sql, args) => ({ rows: /FROM user_identities/.test(sql) ? ({ 8: ['saml'], 10: ['ldap', 'saml'], 11: ['saml', 'ldap'], 12: ['oidc', 'saml'] }[args[0]] || []).map((provider) => ({ provider })) : /b\.owner_id/.test(sql) ? [{ id: 'fremd', owner_id: '1', link_access: 'private' }] : [], rowCount: 0 });
    const role = async (u) => (await boards.access('fremd', u)).role;
    assert.deepStrictEqual([await role(boss()), await role(boss({ totp_enabled: true })), await role(boss(ext)), await role(boss({ ...ext, id: '8' })), await role(boss({ id: '1' }))], [null, 'owner', null, 'owner', 'owner'], 'fremdes und eigenes Board');
    const ofLinked = [];
    for (const id of ['8', '10', '11', '12']) ofLinked.push(await role(boss({ ...ext, id })));
    assert.deepStrictEqual(ofLinked, ['owner', null, null, 'owner'], 'mehrere Verknüpfungen: stark nur ohne eine schwache');
    assert.deepStrictEqual((await boards.accessMany(['fremd'], boss())).map((x) => x.role), [null], 'mehrere Boards');
    settings.get = real.settings;
    db.query = real.query;
  }

  /* ---- Prüfungen zu gelöschten Elementen ---- */
  {
    const reviews = require('../lib/reviews');
    const b = board([frame('da', 0)]);
    const row = { id: '1', board_id: b.id, element_id: 'weg', note: 'GEHEIM', due: '', created_by: '5', restricted: false, locked: false, round: 1, created_at: new Date() };
    db.query = async (sql) => ({ rows: /FROM reviews r/.test(sql) ? [row] : /FROM review_people/.test(sql) ? [{ review_id: '1', user_id: '6', name: 'P6', decision: null, comment: '' }] : [], rowCount: 0 });
    db.one = async (sql) => (/FROM reviews/.test(sql) ? row : null);
    const seen = async (id, role) => (await reviews.list(b.id, { id }, role)).length;
    const who = async () => [await seen(1, 'owner'), await seen(5, 'editor'), await seen(6, 'commenter'), await seen(7, 'editor'), await seen(8, 'viewer')].join('');
    assert.strictEqual(await who(), '11100', 'Element gelöscht: nur Beteiligte');
    row.restricted = true;
    assert.strictEqual(await who(), '10000', 'verborgen gelöscht: nur Moderierende');
    for (const [what, act] of Object.entries({
      entscheiden: () => reviews.decide(b, { id: 6 }, 'commenter', '1', { decision: 'approved' }, null, {}),
      'neu vorlegen': () => reviews.restart(b, { id: 5 }, 'editor', '1', {}, null, {}),
      sperren: () => reviews.setLock(b, { id: 5 }, 'editor', '1', { locked: false }, {}),
      entfernen: () => reviews.remove(b, { id: 5 }, 'editor', '1', {}),
    })) assert.strictEqual(await status(act), 404, `verborgen gelöscht: ${what}`);
    // Zurückgeholt durch die Moderation: Darüber entscheidet wieder das Element, gleich welcher Art und auch nach dem Entladen
    const freed = [], asked = db.query;
    db.query = async (sql, args) => {
      if (/UPDATE reviews SET restricted = false/.test(sql)) freed.push(...args[1]);
      return asked(sql, args);
    };
    const own = person(b, 1, 'owner'), ed = person(b, 2, 'editor');
    b.sealedReviews = new Set(['s1', 's2']);
    send(b, own, { op: 'upsert', el: card('s1', { x: 900 }) });
    send(b, ed, { op: 'upsert', el: card('s2', { x: 1500 }) });
    b.recentlyDeleted.add('s3');
    send(b, own, { op: 'upsert', el: { id: 's3', type: 'sticky', x: 2000, y: 0, w: 100, h: 100, text: 'x', z: 1 } });
    for (let i = 0; i < 20; i++) await new Promise((r) => setImmediate(r));
    assert.deepStrictEqual(freed, ['s1', 's3'], 'nur, was die Moderation zurückholt');
    db.query = asked;
    row.restricted = false;
    b.trash.set('weg', { el: frame('weg', 0), concealed: true });
    assert.strictEqual(await who(), '10000', 'noch nicht gespeichert: gilt schon');
    b.trash.clear();
    // Beim Speichern wird vermerkt, was verborgen oder privat war
    const deleted = require('../lib/deleted-elements'), marked = [];
    const c = { query: async (sql, args) => (marked.push([/^\s*(\w+)\s+(?:FROM\s+|INTO\s+)?(\w+)/.exec(sql).slice(1).join(' '), args[1]]), { rows: [], rowCount: 0 }) };
    await deleted.save(c, b.id, new Map([['v', { el: frame('v', 0), concealed: true, at: 1 }], ['p', null], ['o', { el: frame('o', 0), concealed: false, at: 1 }], ['k', { el: { id: 'k', type: 'comment' }, concealed: false, at: 1 }]]));
    const about = (what) => marked.filter(([w]) => w === what).map(([, ids]) => ids.join()).join('|');
    assert.strictEqual(about('UPDATE reviews'), 'v,p', 'Prüfungen gekennzeichnet');
    assert.strictEqual(about('DELETE notifications'), 'v,p|k', 'Meldungen entfernt');
    Object.assign(db, { query: real.query, one: real.one });
  }

  /* ---- Erwähnungen: je „@“ der längste Name ---- */
  {
    const { mentionedIds } = require('../lib/notify');
    const people = ['Anna', 'Anna Müller', 'Anna-Lena', 'Max', 'Max Mustermann', 'Kim Lee', 'Kim Lee', 'Kim'].map((displayName, i) => ({ id: String(i + 1), displayName }));
    const told = (text, picked) => [...mentionedIds(text, people, picked)].sort().join();
    for (const [text, picked, want] of [
      ['Hallo @Anna Müller', ['2'], '2'], ['Hallo @Anna Müller', [], '2'], ['@AnnaMüller', [], '2'], ['@Anna-Lena, bitte', [], '3'], ['@Max Mustermann', ['5'], '5'],
      ['@Anna Müller und @Anna', [], '1,2'], ['@anna, @Anna Müller', ['2', '1'], '1,2'], ['@Anna Schmidt', [], '1'], ['@Annabelle', [], ''],
      // Gleiche Namen: Es gilt die Auswahl, ohne sie niemand, auch nicht die Person mit dem kürzeren Namen
      ['@Kim Lee', ['7'], '7'], ['@Kim Lee', ['6', '7'], '6,7'], ['@Kim Lee', [], ''], ['@Kim', [], '8'],
      // Ausgewählt ist Anna, da steht aber ein längerer Name: Niemand fällt still aus. Eine Auswahl gilt auch mit angehängtem Buchstaben.
      ['@Anna Müller', ['1'], '1,2'], ['@Annas Idee', ['1'], '1'], ['@Kim Lee', ['8'], '8'], ['ohne', ['1'], ''], ['@', ['1'], ''],
    ]) assert.strictEqual(told(text, picked), want, `${text} [${picked}]`);
    // Ausgewählte stehen vorn, auch wenn sie zuletzt im Text kommen: Beim Begrenzen fallen sie nicht weg
    const crowd = [...Array.from({ length: 60 }, (_, i) => ({ id: `t${i}`, displayName: `Gast ${i}x` })), { id: 'k1', displayName: 'Kim' }, { id: 'k2', displayName: 'Kim' }];
    const order = [...mentionedIds(`${crowd.slice(0, 60).map((c) => '@' + c.displayName).join(' ')} @Kim`, crowd, ['k2'])];
    assert.ok(order.length === 61 && order[0] === 'k2', 'Ausgewählte zuerst');
    const many = Array.from({ length: 500 }, (_, i) => ({ id: String(i), displayName: `Person ${i} ${'x'.repeat(i % 60)}` })), since = performance.now();
    mentionedIds('@person '.repeat(3000), many);
    assert.ok(performance.now() - since < 1500, 'viele „@“ und viele Personen');
  }

  /* ---- Meldungen zu Kommentaren ---- */
  {
    const notify = require('../lib/notify');
    const comment = (id, x) => ({ id, type: 'comment', x, y: 60, z: 3, thread: [{ id: 'm', uid: '1', text: 'GEHEIM' }] });
    const b = board([frame('zu', 0, { concealed: true }), comment('verborgen', 20), comment('offen', 900)]);
    const kinds = ['mention', 'reply', 'comment', 'task', 'mention_all'];
    let role = 'commenter';
    const rows = kinds.flatMap((kind) => ['verborgen', 'offen', 'geloescht'].map((element_id) => ({ id: `${kind}-${element_id}`, kind, board_id: b.id, element_id, excerpt: 'GEHEIM', created_at: new Date(), read_at: null })));
    db.query = async (sql) => ({ rows: /FROM notifications n LEFT JOIN/.test(sql) ? rows : /FROM boards b/.test(sql) ? [{ id: b.id, owner_id: role === 'owner' ? '7' : '1', link_access: 'private', member_role: role }] : [], rowCount: 0 });
    db.one = async (sql) => (/count\(\*\)/.test(sql) ? { n: rows.length } : /FROM users/.test(sql) ? { id: '7', role: 'user' } : null);
    const got = await notify.list('7');
    assert.deepStrictEqual(got.items.map((n) => n.id), kinds.map((k) => `${k}-offen`), 'Auszüge verborgener und gelöschter Kommentare');
    assert.strictEqual(got.unread, kinds.length, 'und die Zahl daran');
    // Auch hinter der Liste zählt Verborgenes nicht
    const listed = Array.from({ length: 50 }, (_, i) => ({ id: 'g' + i, kind: 'board_shared', board_id: b.id, created_at: new Date(), read_at: new Date() })), plain = db.query;
    db.query = async (sql, args) => (/SELECT n\.\*, b\.name/.test(sql) ? { rows: listed } : plain(sql, args));
    const bell = await notify.list('7');
    assert.ok(bell.unread === kinds.length && bell.items.length === 50, `Zahl hinter der Liste: ${bell.unread}`);
    db.query = plain;
    role = 'owner';
    assert.strictEqual((await notify.list('7')).items.length, kinds.length * 2, 'wer Verborgenes sieht, behält die Meldungen');
    Object.assign(db, { query: real.query, one: real.one });
  }

  /* ---- Aktivitätsfeed: nichts aus dem Inkognito-Modus, auch wenn das Board nicht im Speicher liegt ---- */
  {
    settings.get = async () => ({ collab: { activityFeed: true, feedNames: false } });
    const quiet = { incognito: { active: true }, voting: null }, loud = { incognito: null, voting: null };
    const rows = [['still', quiet], ['laut', loud], ['abstimmung', { incognito: null, voting: { active: true, quiet: true } }]].map(([id, modes], i) => ({ id, name: id, modes, created_at: new Date(), news_id: i, text: 'Meldung', team: null }));
    db.query = async (sql) => ({ rows: /FROM board_news|b\.owner_id IS DISTINCT/.test(sql) ? rows : [], rowCount: 0 });
    const got = await require('../lib/feed').feed({ id: 7 });
    assert.deepStrictEqual([got.news.map((n) => n.boardId), got.boards.map((n) => n.boardId)], [['laut'], ['laut']], 'Feed und Inkognito-Modus');
    const live = board([]);
    live.session.incognito = { active: true };
    rows.push({ ...rows[1], id: live.id });
    assert.ok(!JSON.stringify(await require('../lib/feed').feed({ id: 7 })).includes(live.id), 'der Speicher ist neuer als die Datenbank');
    settings.get = real.settings;
    db.query = real.query;
  }

  /* ---- Duplizieren: Es gilt der Stand in der Transaktion ---- */
  {
    const storage = require('../lib/storage'), run = storage.run;
    const stored = { row: () => null, elements: [] }, second = [];
    // Zwischen dem Aufruf und der Transaktion vergeht Zeit: change ändert so lange Rechte oder Inhalt
    const copy = async ({ role = 'viewer', policy = 'all', during = () => {}, late = () => {}, reading = () => {} } = {}) => {
      const b = board([frame('f', 0), card('drin', { x: 10, y: 10, w: 100, h: 50 }), card('offen', { x: 900 })]);
      const now = { role, policy, status: 'active' };
      let removed = [], latest = [];
      const c = { query: async (sql, args) => {
        if (/SELECT \* FROM users/.test(sql)) return { rows: now.status === 'active' ? [{ id: '7', role: 'user' }] : [] };
        if (/^SELECT b\.id, b\.name/.test(sql)) return { rows: now.role ? [{ id: b.id, name: b.name, owner_id: '1', link_access: 'private', member_role: now.role, copy_policy: now.policy }] : [] };
        // Liegt das Board nicht mehr im Speicher, liest es dieselbe Verbindung neu
        if (/^SELECT id, name, owner_id/.test(sql)) return { rows: [stored.row(args[0])].filter(Boolean) };
        if (/^SELECT data FROM elements/.test(sql)) return { rows: stored.elements.map((data) => ({ data })) };
        if (/^SELECT id FROM elements/.test(sql)) return { rows: ['f', 'drin', 'offen'].map((id) => ({ id })) };
        if (/^DELETE FROM elements WHERE board_id = \$1 AND id = ANY/.test(sql)) removed = args[1];
        if (/INSERT INTO elements[\s\S]*FROM elements/.test(sql)) await reading(b); // die Datenbank kennt nur, was schon gespeichert ist
        if (/INSERT INTO elements[\s\S]*jsonb_array_elements/.test(sql)) latest = JSON.parse(args[1]);
        if (/COALESCE\(sum\(size\)/.test(sql)) late(b, now); // Dateien werden kopiert
        return { rows: /sum\(/.test(sql) ? [{ n: 0 }] : [], rowCount: 0 };
      } };
      storage.run = async (uid, work) => {
        during(b, now);
        return work(c, async () => {});
      };
      const s = await status(() => boards.duplicate(b.id, { id: '7' }));
      return { s, removed: removed.join(), ...(latest.length ? { latest: latest.map((e) => `${e.id}:${e.title}${'ext' in e || 'priv' in e ? '!' : ''}`).join() } : {}) };
    };
    const hide = (b) => {
      b.elements.set('f', { ...b.elements.get('f'), concealed: true });
      b.seq++;
    };
    assert.deepStrictEqual(await copy(), { s: 200, removed: '' }, 'Gegenprobe');
    assert.deepStrictEqual(await copy({ during: hide }), { s: 200, removed: 'drin' }, 'inzwischen Verborgenes');
    assert.deepStrictEqual(await copy({ during: hide, role: 'owner' }), { s: 200, removed: '' }, 'der Besitzer nimmt es mit');
    for (const [what, change] of Object.entries({
      'Zugriff entzogen': (b, now) => (now.role = null), 'Konto gesperrt': (b, now) => (now.status = 'disabled'),
      'Kopieren eingeschränkt': (b, now) => (now.policy = 'editors'), 'Inkognito-Modus': (b) => (b.session.incognito = { active: true }), 'nicht gespeichert': (b) => (b.saveFailed = true),
    })) {
      const want = { 'Inkognito-Modus': 403, 'nicht gespeichert': 503 }[what] || 409; // jeder Grund mit eigener Meldung
      assert.strictEqual((await copy({ during: change })).s, want, `Duplizieren, davor: ${what}`);
      assert.strictEqual((await copy({ late: change })).s, want, `Duplizieren, währenddessen: ${what}`);
    }
    assert.strictEqual((await copy({ late: hide })).s, 409, 'währenddessen verborgen');
    // Noch nicht Gespeichertes kommt aus dem Speicher, ob es vor oder während des Kopierens entstand, und auch, wenn es dabei gespeichert wird
    const edit = (b) => {
      b.elements.set('offen', { ...b.elements.get('offen'), title: 'neu', ext: { c: '1' } });
      b.elements.set('dazu', card('dazu', { x: 2000, title: 'auch neu' }));
      for (const id of ['offen', 'dazu']) b.dirty.add(id);
      b.seq++;
    };
    const saved = async (b) => {
      edit(b);
      db.tx = async () => {};
      await boards.flushBoard(b.id);
      db.tx = real.tx;
    };
    const now = { s: 200, removed: '', latest: 'offen:neu,dazu:auch neu' };
    for (const [what, opt] of Object.entries({ 'vor dem Kopieren': { during: edit }, währenddessen: { reading: edit }, 'währenddessen, schon gespeichert': { reading: saved } })) assert.deepStrictEqual(await copy(opt), now, `ungespeichert ${what}`);
    let end;
    const inFlight = (b) => {
      edit(b);
      db.tx = () => new Promise((r) => (end = r));
      boards.flushBoard(b.id);
      db.tx = real.tx;
    };
    const flying = await copy({ during: inFlight });
    end();
    assert.deepStrictEqual(flying, now, 'das Speichern läuft noch');
    assert.deepStrictEqual(await copy({ reading: (b) => {
      edit(b);
      hide(b);
      b.elements.set('drin', { ...b.elements.get('drin'), title: 'GEHEIM' });
      b.dirty.add('drin');
    } }), { ...now, removed: 'drin' }, 'Verborgenes kommt auch aus dem Speicher nicht mit');
    // Lange gewartet: Das Board liegt nicht mehr im Speicher und wird neu geladen, statt „wird wiederhergestellt“ zu melden
    db.one = async (sql) => (/server_secrets/.test(sql) ? { value: 'x' } : (second.push(sql), null));
    db.query = async (sql) => (/server_secrets/.test(sql) || second.push(sql), { rows: [], rowCount: 0 });
    stored.row = (id) => ({ id, name: 'Versuch', owner_id: '1', session: {} });
    stored.elements = [frame('f', 0), card('drin', { x: 10, y: 10, w: 100, h: 50 }), card('offen', { x: 900 })];
    assert.deepStrictEqual(await copy({ during: (b) => boards.cache.delete(b.id) }), { s: 200, removed: '', latest: 'f:f,drin:drin,offen:offen' }, 'inzwischen entladen: alles aus dem eben gelesenen Stand');
    assert.deepStrictEqual(await copy({ reading: (b) => boards.cache.delete(b.id) }), { s: 200, removed: '', latest: 'f:f,drin:drin,offen:offen' }, 'während des Kopierens entladen: Was sich geändert hat, ist nicht bekannt, also gilt alles aus dem Speicher');
    assert.deepStrictEqual(second, [], 'die Transaktion braucht keine zweite Verbindung');
    // Das Speichern scheitert schon beim Aufruf: gar nicht erst beginnen
    db.tx = async () => {
      throw new Error('Datenbank weg');
    };
    db.query = async () => {
      throw new Error('Datenbank weg');
    };
    let begun = false;
    storage.run = async () => (begun = true);
    const unsaved = board([card('neu')]);
    unsaved.dirty.add('neu');
    unsaved.seq = 1;
    assert.ok((await status(() => boards.duplicate(unsaved.id, { id: '7' }))) === 503 && !begun, 'ungespeicherter Stand');
    unsaved.removed = true;
    Object.assign(db, real);
    storage.run = run;
  }

  /* ---- Nachprüfung, nachdem der Körper da ist ---- */
  {
    const { Readable } = require('stream');
    const request = (slow) => Object.assign(Readable.from((async function* body() {
      yield Buffer.from('{"a":');
      await new Promise((r) => setTimeout(r, slow));
      yield Buffer.from('1}');
    })()), { method: 'POST', headers: {}, socket: {} });
    const attempt = async (slow, after, { recheck = false } = {}) => {
      const req = request(slow);
      const now = { role: 'editor' }, rank = { viewer: 1, editor: 3, owner: 4 };
      let forgot = 0, checks = 0;
      req._forget = () => forgot++;
      const check = async () => {
        checks++;
        if (!now.role) throw new http.HttpError(403, 'nein');
        return now.role;
      };
      await http.guarded(req, 'k', check, (r) => [rank[r]]);
      setTimeout(() => (now.role = after), 5);
      const s = await status(async () => {
        await http.readJson(req);
        if (recheck) await http.recheck(req);
      });
      return [s, checks, forgot].join();
    };
    assert.strictEqual(await attempt(250, 'editor'), '200,2,1', 'unverändert: geht durch, einmal nachgeprüft');
    assert.strictEqual(await attempt(250, null), '403,2,1', 'entzogen, während der Körper unterwegs war');
    assert.strictEqual(await attempt(250, 'owner'), '200,2,1', 'mehr Rechte schaden nicht');
    assert.strictEqual(await attempt(250, 'viewer'), '409,2,1', 'andere Rolle: Was die Route sich gemerkt hat, gilt nicht mehr');
    assert.strictEqual(await attempt(20, 'viewer', { recheck: true }), '409,2,1', 'ausdrückliche Nachprüfung');
    // Was eine Route nicht verlangt, hält sie auch nicht auf. Was sie verlangt, gehört zur Prüfung
    const user = { id: '7', role: 'user' }, was = { owner_id: '1', member_role: 'editor', editors_manage: true, copy_policy: 'all', ai_off: false };
    const through = async (opts, change) => {
      const req = { url: '/', _forget: () => {} }, row = { ...was };
      await http.guarded(req, 'k', () => boards.assertFurther({ user, board: { ...row }, role: boards.roleFor(row, user) }, opts), boards.rightsMark);
      Object.assign(row, change);
      return status(() => http.recheck(req));
    };
    for (const change of [{ editors_manage: false }, { copy_policy: 'owner' }, { ai_off: true }]) assert.strictEqual(await through({}, change), 200, `nicht benötigt: ${JSON.stringify(change)}`);
    assert.strictEqual(await through({ manage: true }, { editors_manage: false }), 403, 'verwalten');
    assert.strictEqual(await through({ copy: true }, { copy_policy: 'owner' }), 403, 'kopieren');
    assert.strictEqual(await through({ also: ({ board }) => {
      if (board.ai_off) throw new http.HttpError(403, 'nein');
    } }, { ai_off: true }), 403, 'eigene Prüfung der Route');
    assert.strictEqual(await through({}, { member_role: 'viewer' }), 409, 'Rolle gesunken');
    const key = (o) => boards.guardKey('b', 'viewer', o);
    assert.strictEqual(new Set([{}, { copy: true }, { manage: true }, { also: () => {} }, { guests: true }].map(key)).size, 5, 'jede Prüfung zählt für sich');
  }
  /* ---- Womit eine Karte verbunden ist, bestimmt nur der Abgleich ---- */
  {
    const trackers = require('../lib/trackers');
    const TICKET = { c: '1', id: 'T-1', updated: 'u1', hash: 'h' };
    const linked = (id, o = {}) => card(id, { w: 100, h: 50, y: 10, ext: { ...TICKET }, ...o });
    const make = (...els) => {
      const b = board([frame('zu', 0, { concealed: true }), ...els]);
      return { b, ed: person(b, 2, 'editor'), fac: person(b, 1, 'owner') };
    };
    const ext = (b, id) => b.elements.get(id)?.ext;
    // Neu, geändert, als einzelnes Feld: nie übernommen, und der Absender erfährt es
    for (const who of ['ed', 'fac']) {
      const t = make(linked('echt', { x: 10 }), card('frei', { x: 900 }), linked('andere', { x: 1500, ext: { ...TICKET, id: 'T-2' } }));
      const { b } = t;
      const corrected = (r, id) => (r.revert || []).some((o) => o.op === 'upsert' && o.el?.id === id && JSON.stringify(o.el.ext) === JSON.stringify(ext(b, id)));
      assert.ok(corrected(send(b, t[who], { op: 'upsert', el: linked('neu', { x: 2000 }) }), 'neu') && b.elements.has('neu') && !ext(b, 'neu'), 'neue Karte mit Verbindung');
      assert.ok(corrected(send(b, t[who], { op: 'upsert', el: { ...b.elements.get('frei'), ext: TICKET } }), 'frei') && !ext(b, 'frei'), 'Verbindung nachgetragen');
      send(b, t[who], { op: 'patch', id: 'frei', set: { ext: TICKET } });
      assert.ok(!ext(b, 'frei'), 'Verbindung als einzelnes Feld');
      send(b, t[who], { op: 'patch', id: 'andere', set: { ext: TICKET } });
      send(b, t[who], { op: 'patch', id: 'andere', unset: ['ext'] });
      send(b, t[who], { op: 'upsert', el: { ...b.elements.get('andere'), title: 'neu', ext: { ...TICKET, id: 'T-2', updated: '', hash: '' } } });
      assert.deepStrictEqual([ext(b, 'andere'), b.elements.get('andere').title], [{ ...TICKET, id: 'T-2' }, 'neu'], 'bestehende Verbindung bleibt, die Änderung daneben gilt');
    }
    // Rückgängig: nach dem Löschen und nach dem Umwandeln kommt die echte Verbindung wieder, eine andere nicht
    {
      const { b, ed } = make(linked('k', { x: 900 }));
      const was = b.elements.get('k');
      const back = () => send(b, ed, { op: 'upsert', el: { ...was, ext: { ...TICKET, id: 'T-9' } } });
      send(b, ed, { op: 'delete', id: 'k' });
      back();
      assert.deepStrictEqual(ext(b, 'k'), TICKET, 'nach dem Löschen');
      send(b, ed, { op: 'upsert', el: { id: 'k', type: 'sticky', x: 900, y: 10, w: 100, h: 50, z: 1, text: 'k' } });
      assert.ok(b.elements.get('k').type === 'sticky' && !ext(b, 'k'), 'umgewandelt');
      back();
      assert.deepStrictEqual(ext(b, 'k'), TICKET, 'zurück umgewandelt');
      // Aus der Aufbewahrung, etwa nach einem Neustart
      send(b, ed, { op: 'delete', id: 'k' });
      b.deletedMeta.clear();
      boards.rememberDeleted(b, was, null);
      boards.applyOps(b, [{ op: 'upsert', el: was }], { uid: '2', role: 'editor', user: { name: 'P2', color: '#000', clientId: null }, recovers: 'k' });
      assert.deepStrictEqual(ext(b, 'k'), TICKET, 'aus dem Verlauf zurückgeholt');
      // Der Abgleich hat dem Ticket inzwischen eine neue Karte gegeben: Die alte kommt ohne Verbindung zurück
      send(b, ed, { op: 'delete', id: 'k' });
      boards.setElements(b, [linked('ersatz', { x: 3000 })]);
      back();
      assert.ok(b.elements.has('k') && !ext(b, 'k') && ext(b, 'ersatz'), 'nie zwei Karten zu einem Ticket');
    }
    // Umgewandelt und zurück: Die Verbindung übersteht auch das Entladen dazwischen
    {
      const { b, ed } = make(linked('wandel', { x: 900 }));
      send(b, ed, { op: 'patch', id: 'wandel', set: { type: 'sticky', text: 'x' } });
      let saved = null;
      db.tx = async (fn) => fn({ query: async (sql, args) => {
        if (/UPDATE board_trackers SET aside/.test(sql)) saved = JSON.parse(args[1]);
        return { rows: [], rowCount: 0 };
      } });
      await boards.flushBoard(b.id);
      assert.strictEqual(saved?.wandel?.id, 'T-1', 'mit dem Board gespeichert');
      const data = [...b.elements.values()];
      boards.cache.delete(b.id);
      db.one = async (sql, args) => (/server_secrets/.test(sql) ? { value: 'x' } : /SELECT aside/.test(sql) ? { aside: saved } : /FROM boards WHERE id/.test(sql) ? { id: args[0], name: 'V', owner_id: '1', session: {} } : null);
      db.query = async (sql) => ({ rows: /^SELECT data FROM elements/.test(sql) ? data.map((x) => ({ data: x })) : [], rowCount: 0 });
      const again = await boards.load(b.id);
      again.timer = 1;
      send(again, ed, { op: 'patch', id: 'wandel', set: { type: 'card', title: 'x' } });
      assert.strictEqual(ext(again, 'wandel')?.id, 'T-1', 'nach dem Laden wieder verbunden');
      Object.assign(db, { query: real.query, one: real.one, tx: real.tx });
    }
    // Neues Ticket aus einer Karte: Erst die Rechte, dann der andere Dienst. Dort ließe es sich nicht zurücknehmen
    {
      const { b } = make(card('neu', { x: 900 })), fetched = global.fetch;
      let calls = 0;
      db.one = async (sql) => (/board_trackers/.test(sql) ? { cid: 1, kind: 'jira', base_url: 'https://x.test', username: '', secret: '', connection_id: 1, approved: true, query: 'q', project: 'T' } : null);
      global.fetch = async (url, o = {}) => {
        if (o.method === 'POST') calls++;
        return { status: 201, ok: true, json: async () => ({ key: 'T-9' }), text: async () => '' };
      };
      const denied = () => Promise.reject(new http.HttpError(403, 'nein'));
      assert.ok((await status(() => trackers.createIssue(b.id, 'neu', { id: '2' }, 'editor', denied))) === 403 && calls === 0, 'Ticket ohne Recht angelegt');
      assert.ok((await status(() => trackers.createIssue(b.id, 'neu', { id: '2' }, 'editor', async () => {}))) === 200 && calls === 1 && ext(b, 'neu')?.id === 'T-9', 'Gegenprobe');
      global.fetch = fetched;
      db.one = real.one;
    }
    // Verborgen gelöschte Karte: Der Abgleich legt sie nicht für alle sichtbar neu an, auch nicht, wenn die Aufbewahrung abgelaufen ist
    {
      const { b, fac } = make(linked('tief', { x: 10 }), linked('oben', { x: 900, ext: { ...TICKET, id: 'T-2' } })), fetched = global.fetch;
      let buried = [];
      db.one = async (sql) => (/board_trackers/.test(sql) ? { id: 1, kind: 'jira', base_url: 'https://x.test', username: '', secret: '', connection_id: 1, approved: true, query: 'q', buried } : null);
      db.query = async (sql, args) => {
        if (/SET buried/.test(sql)) buried = args[1];
        return { rows: [], rowCount: 0 };
      };
      global.fetch = async () => ({ status: 200, ok: true, json: async () => ({ total: 2, transitions: [], issues: ['T-1', 'T-2'].map((key) => ({ key, fields: { summary: 'MARKE', description: null, updated: 'u1', status: { name: 'Offen' }, labels: [] } })) }), text: async () => '' });
      send(b, fac, { op: 'delete', id: 'tief' }, { op: 'delete', id: 'oben' });
      const tickets = () => [...b.elements.values()].map((e) => e.ext?.id).filter(Boolean).join();
      await trackers.sync(b.id);
      assert.deepStrictEqual([tickets(), buried.join()], ['T-2', 'T-1'], 'nur das offen gelöschte kommt neu');
      b.trash.clear();
      await trackers.sync(b.id);
      assert.strictEqual(tickets(), 'T-2', 'bleibt so nach dem Aufräumen');
      send(b, fac, { op: 'upsert', el: linked('tief', { x: 10 }) });
      await trackers.sync(b.id);
      assert.ok(tickets().split(',').includes('T-1') && buried.length === 0, 'zurückgeholt: gilt wieder');
      global.fetch = fetched;
      Object.assign(db, { query: real.query, one: real.one });
    }
    // Zwei Karten zu einem Ticket aus älteren Ständen: Der Abgleich fasst weder sie noch das Ticket an
    {
      const { b } = make(linked('echt', { x: 10, modLock: true }), linked('zweite', { x: 900, title: 'überschrieben' }));
      const before = JSON.stringify([...b.elements.values()]), calls = [], fetched = global.fetch;
      db.one = async (sql) => (/board_trackers/.test(sql) ? { id: 1, kind: 'jira', base_url: 'https://x.test', username: '', secret: '', connection_id: 1, approved: true, query: 'q' } : null);
      global.fetch = async (url, o = {}) => {
        calls.push(o.method || 'GET');
        const issue = { key: 'T-1', fields: { summary: 'MARKE', description: null, updated: 'u2', status: { name: 'Offen' }, labels: [] } };
        return { status: 200, ok: true, json: async () => ({ total: 1, issues: [issue], transitions: [] }), text: async () => '' };
      };
      const r = await trackers.sync(b.id);
      global.fetch = fetched;
      db.one = real.one;
      assert.strictEqual(JSON.stringify([...b.elements.values()]), before, 'Abgleich ändert eine von zwei Karten');
      assert.ok(!calls.includes('PUT') && r.warnings.length === 1 && !/T-1|MARKE|echt/.test(r.warnings[0]), 'Hinweis ohne Einzelheiten');
      // Ist keine der Karten verborgen, nennt er das Ticket: Sonst ließe es sich kaum finden
      const open = make(linked('eins', { x: 900 }), linked('zwei', { x: 1500 })).b;
      db.one = async (sql) => (/board_trackers/.test(sql) ? { id: 1, kind: 'jira', base_url: 'https://x.test', username: '', secret: '', connection_id: 1, approved: true, query: 'q' } : null);
      global.fetch = async () => ({ status: 200, ok: true, json: async () => ({ total: 1, issues: [{ key: 'T-1', fields: { summary: 'x', description: null, updated: 'u1', status: { name: 'Offen' }, labels: [] } }], transitions: [] }), text: async () => '' });
      assert.match((await trackers.sync(open.id)).warnings.join(), /^Zu T-1 gibt es/, 'Hinweis nennt das Ticket');
      global.fetch = fetched;
      db.one = real.one;
    }
  }

  /* ---- Wird ein Beitrag anonym, nennt auch sein bisheriger Verlauf niemanden mehr: gespeichert, im Puffer und während ein Speichern läuft ---- */
  {
    const activity = require('../lib/activity'), clock = Date.now, S = 'Idee', anonym = { op: 'privateMode', active: true, anonymous: true }, offen = { ...anonym, anonymous: false };
    const note = (id, text, x = 0) => ({ op: 'upsert', el: { id, type: 'sticky', x, y: 0, w: 50, h: 50, text, z: 1, author: '' } });
    await activity.flush(); // Der Takt speichert die Puffer aller Boards: Was frühere Prüfungen hinterließen, soll nicht dazwischenkommen
    let table, meldungen, wait, failing, disk = new Map(), asked = null, written = null, pending = new Set(), busy = 0; // pending: Tabelle anon_pending
    const answer = async (sql, args) => {
      if (/INSERT INTO board_activity/.test(sql)) {
        const rows = args[1].map((uid, i) => ({ id: table.length + 1 + i, board_id: args[0], user_id: uid, user_name: args[2][i], user_color: args[3][i], kind: args[4][i], element_id: args[5][i], label: args[7][i], count: args[8][i], at: new Date() }));
        await wait;
        table.push(...rows);
        return { rows: rows.map((r, i) => ({ n: i + 1, id: r.id })) };
      }
      if (/^UPDATE board_activity a SET count/.test(sql)) args[0].forEach((id, i) => Object.assign(table.find((r) => r.id === id), { count: args[1][i], label: args[2][i] }));
      if (/^UPDATE board_activity SET user_id = NULL|INTO anon_pending/.test(sql) && failing-- > 0) throw Object.assign(new Error('Absicht'), { code: '57P01' });
      if (/INTO anon_pending/.test(sql)) args[1].forEach((id) => pending.add(`${args[0]}|${id}`));
      if (/^DELETE FROM anon_pending/.test(sql)) args[1].forEach((id) => pending.delete(`${args[0]}|${id}`));
      if (/^SELECT board_id, array_agg.* FROM anon_pending/.test(sql)) return { rows: [...new Set([...pending].map((x) => x.split('|')[0]))].map((id) => ({ board_id: id, ids: [...pending].filter((x) => x.startsWith(id + '|')).map((x) => x.split('|')[1]) })) };
      const nameless = (r) => pending.has(`${r.board_id}|${r.element_id}`);
      if (/^UPDATE board_activity SET user_id = NULL/.test(sql)) {
        for (const r of table) if (args[1].includes(r.element_id)) Object.assign(r, { user_id: null, user_name: args[2], user_color: args[3] });
      }
      if (/^UPDATE notifications SET actor_id = NULL/.test(sql)) for (const m of meldungen) if (args[1].includes(m.element_id)) Object.assign(m, { actor_id: null, actor_name: args[2] });
      if (/INSERT INTO elements/.test(sql)) for (const el of args.length === 2 ? JSON.parse(args[1]) : [JSON.parse(args[2])]) disk.set(el.id, el);
      const found = /FROM board_activity/.test(sql) ? table.filter((r) => r.board_id === args[0]).map((r) => ({ ...r, nameless: nameless(r) })) : /FROM notifications n LEFT JOIN/.test(sql) ? meldungen.map((m) => ({ ...m, nameless: nameless(m) })) : [];
      if (found.length) await asked?.();
      return { rows: found, rowCount: 0 };
    };
    // Fiele der Server jetzt aus: Steht ein Beitrag schon als anonym in der Datenbank, nennt sein Verlauf dort auch niemanden mehr
    const leaks = []; // Ein Fehler von hier aus landete nur in der Rückfallebene des Speicherns, darum gesammelt
    // Vorgemerktes gilt als namenlos. Während einer Transaktion gilt der Stand davor, geprüft wird erst danach: Dazwischen speichert der Takt vielleicht anderes.
    const crash = () => busy || leaks.push(...table.filter((r) => disk.get(r.element_id)?.anon && r.user_name !== 'Anonym' && !pending.has(`${r.board_id}|${r.element_id}`)).map((r) => r.element_id));
    const query = async (sql, args) => {
      const res = await answer(sql, args);
      crash();
      if (/INSERT INTO elements/.test(sql)) written?.(args[1]);
      return res;
    };
    const tx = async (fn) => {
      const before = new Map(disk);
      busy++;
      try {
        await fn({ query: answer });
      } catch (e) {
        disk = before;
        throw e;
      } finally {
        busy--;
        crash();
      }
    };
    Object.assign(db, { one: async () => null, query, tx });
    const world = () => {
      pending.clear();
      [table, disk, asked, written, meldungen, wait, failing] = [[], new Map(), null, null, [{ element_id: 'k', actor_id: '2', actor_name: 'P2' }, { element_id: 'fremd', actor_id: '2', actor_name: 'P2' }], null, 0];
      const b = board([]);
      return { b, own: person(b, 1, 'owner'), ed: person(b, 2, 'editor'), three: person(b, 3, 'editor') };
    };
    const said = async (b, id) => (await activity.list(b.id)).filter((x) => x.elementId === id).map((x) => `${x.userId ?? '-'} ${x.user} ${x.kind} ${x.count}`).sort();
    const stored = (b, id) => table.filter((r) => r.board_id === b.id && r.element_id === id).map((r) => `${r.user_id ?? '-'} ${r.user_name} ${r.user_color} ${r.kind} ${r.count}`).sort();
    const later = async (b) => { // Danach stehen die Einträge nur noch in der Datenbank
      await activity.flush(b.id);
      Date.now = () => clock() + 3600000;
      await activity.flush(b.id);
      Date.now = clock;
    };
    const ways = {
      'beschrieben, getrennte Pakete': ({ b, own }, who) => (send(b, own, anonym), send(b, who, note('k', S))), 'beschrieben, ein Paket': ({ b }, who) => send(b, who, anonym, note('k', S)),
      'getippt': ({ b, own }, who) => (send(b, own, anonym), send(b, who, { op: 'ttext', id: 'k', field: 'text', opId: 't', base: b.opSeq, ops: [{ p: 0, i: S }] })),
      'mit Namen beschrieben, dann umgestellt': ({ b, own }, who) => (send(b, own, offen), send(b, who, note('k', S)), send(b, own, anonym)),
      'umgestellt und gelöscht in einem Paket': ({ b }, who) => (send(b, who, offen, note('k', S)), send(b, who, anonym, { op: 'delete', id: 'k' })),
    };
    for (const [how, go] of Object.entries(ways)) for (const state of ['Puffer', 'gespeichert', 'läuft gerade']) for (const uid of [2, 3]) {
      const what = `${how}, ${state}, beschrieben von P${uid}`, w = world(), { b, ed, three } = w;
      // Zwei Personen haben Einträge zu k, dazu gibt es Fremdes
      send(b, ed, note('k', ''), note('fremd', 'x', 900), note('andere', 'x', 1800));
      if (state === 'gespeichert') await activity.flush(b.id);
      send(b, three, { op: 'patch', id: 'k', set: { x: 5 } });
      send(b, three, { op: 'patch', id: 'k', set: { x: 6 } });
      if (state === 'gespeichert') await later(b);
      let release = () => {}, running = null;
      if (state === 'läuft gerade') {
        wait = new Promise((r) => { release = r; });
        running = activity.flush(b.id);
        await new Promise((r) => setImmediate(r));
      }
      go(w, uid === 2 ? ed : three);
      if (!how.includes('gelöscht')) assert.ok(b.elements.get('k').anon, `${what}: anonym`);
      const saving = boards.flushBoard(b.id);
      if (running) {
        await new Promise((r) => setTimeout(r, 5));
        assert.strictEqual(table.length, 0, `${what}: Aufbau`);
        release();
        wait = null;
        await running;
      }
      await saving;
      const want = ['- Anonym #868e96 changed 2', '- Anonym #868e96 created 1'];
      await activity.flush(b.id);
      assert.deepStrictEqual(stored(b, 'k'), want, `${what}: gespeichert`);
      assert.ok(stored(b, 'fremd').join() === '2 P2 #000 created 1' && stored(b, 'andere')[0].startsWith('2 P2 #000 created'), `${what}: Fremdes ${JSON.stringify(table)}`);
      assert.deepStrictEqual(meldungen.map((m) => [m.actor_id, m.actor_name]), [[null, 'Anonym'], ['2', 'P2']], `${what}: Meldungen`);
      assert.ok(!b.newAnon.size, `${what}: erledigt`);
      if (how.includes('gelöscht')) continue;
      // Weiter geht es ohne Namen, für Fremdes mit
      send(b, ed, { op: 'privateMode', active: false });
      send(b, w.own, { op: 'privateMode', active: false });
      send(b, ed, { op: 'patch', id: 'k', set: { x: 9 } }, { op: 'patch', id: 'fremd', set: { x: 901 } });
      assert.deepStrictEqual(await said(b, 'k'), ['- Anonym changed 1', '- Anonym changed 2', '- Anonym created 1'], `${what}: danach`);
      assert.ok((await said(b, 'fremd')).every((x) => x.startsWith('2 P2 ')), `${what}: Fremdes danach`);
    }
    // Die Datenbank fällt aus: Bis es gelingt, nennt der Verlauf trotzdem niemanden, und danach auch die Datenbank nicht mehr
    {
      const { b, own, ed } = world();
      send(b, ed, note('k', ''), note('fremd', 'x', 900));
      await later(b);
      failing = 3; // gesammelt, einzeln und das Vormerken
      send(b, own, anonym);
      send(b, ed, note('k', S));
      assert.deepStrictEqual(await said(b, 'k'), ['- Anonym created 1'], 'Verlauf vor dem Speichern');
      await boards.flushBoard(b.id);
      assert.ok(stored(b, 'k')[0].startsWith('2 P2') && b.metaDirty && b.newAnon.has('k'), `Ausfall: vorgemerkt ${JSON.stringify([stored(b, 'k'), b.metaDirty])}`);
      assert.deepStrictEqual([await said(b, 'k'), await said(b, 'fremd')], [['- Anonym created 1'], ['2 P2 created 1']], 'Verlauf während des Ausfalls');
      await boards.flushBoard(b.id);
      assert.ok(stored(b, 'k').join() === '- Anonym #868e96 created 1' && !b.newAnon.size, `nach dem Ausfall ${stored(b, 'k')}`);
      assert.deepStrictEqual(leaks, [], 'Ausfall: nach einem Absturz anonym gespeichert, der Verlauf aber mit Namen');
      b.removed = true;
    }
    // Misslingt allein das Entfernen der Namen, und das dauerhaft: Der Beitrag ist gespeichert, niemand sieht die Namen, auch nach einem Neustart, und sie werden nachgeholt
    {
      const { b, own, ed } = world(), id = b.id;
      send(b, ed, note('k', ''), note('fremd', 'x', 900));
      await later(b);
      send(b, own, anonym);
      send(b, ed, note('k', S));
      const { query: usual, tx: whole } = db;
      let broken = true;
      const guard = (q) => async (sql, args) => {
        if (broken && /^UPDATE board_activity SET user_id = NULL/.test(sql)) throw Object.assign(new Error('Absicht'), { code: '57014' });
        return q(sql, args);
      };
      Object.assign(db, { query: guard(usual), tx: (fn) => whole((c) => fn({ query: guard(c.query) })) });
      await boards.flushBoard(id);
      assert.ok(disk.get('k')?.text === S && !b.saveFailed && b.savedSeq === b.seq && !b.dirty.size && !b.metaDirty, `Namen bleiben: Beitrag nicht gespeichert ${JSON.stringify([disk.get('k'), b.saveFailed])}`);
      assert.ok(stored(b, 'k')[0].startsWith('2 P2') && pending.has(`${id}|k`), 'Namen bleiben: vorgemerkt');
      boards.cache.delete(id); // wie nach einem Neustart
      const names = async () => [await said(b, 'k'), await said(b, 'fremd')], want = [['- Anonym created 1'], ['2 P2 created 1']];
      assert.deepStrictEqual(await names(), want, 'Namen bleiben: Verlauf');
      await activity.catchUp();
      assert.ok(stored(b, 'k')[0].startsWith('2 P2') && pending.size === 1, 'Namen bleiben: weiter vorgemerkt');
      broken = false;
      await activity.catchUp();
      assert.ok(stored(b, 'k').join() === '- Anonym #868e96 created 1' && !pending.size, `Namen bleiben: nachgeholt ${stored(b, 'k')}`);
      assert.deepStrictEqual([await names(), leaks], [want, []], 'Namen bleiben: danach');
      Object.assign(db, { query: usual, tx: whole });
      b.removed = true;
    }
    // Wird das Speichern fertig, während der Verlauf oder die Meldungen abgefragt sind, tragen die Zeilen noch Namen. Hinaus gehen sie ohne.
    for (const [what, look] of [['Verlauf', (b) => said(b, 'k')], ['Meldungen', async () => (await require('../lib/notify').list('7')).items.map((n) => `${n.elementId} ${n.actor}`)]]) for (const state of ['vorher anonym', 'währenddessen anonym']) {
      const { b, own, ed } = world();
      meldungen = ['k', 'fremd'].map((id, i) => ({ id: i + 1, board_id: b.id, kind: 'assigned', element_id: id, actor_id: '2', actor_name: 'P2', created_at: new Date(), read_at: new Date() }));
      const access = boards.access;
      boards.access = async () => ({ role: 'owner' });
      db.one = async (sql) => (/count\(/.test(sql) ? { n: 0 } : { id: '7', role: 'user' });
      send(b, ed, note('k', ''), note('fremd', 'x', 900));
      await later(b);
      const end = { op: 'privateMode', active: false }, change = () => (send(b, own, anonym), send(b, ed, note('k', S)), send(b, ed, end), send(b, own, end)); // danach für alle zu sehen
      if (state === 'vorher anonym') change();
      asked = async () => {
        asked = null;
        if (state === 'vorher anonym') await boards.flushBoard(b.id);
        else change();
      };
      const got = await look(b);
      assert.strictEqual(b.newAnon.size, state === 'vorher anonym' ? 0 : 1, `${what}, ${state}: Aufbau`);
      assert.deepStrictEqual(got, what === 'Verlauf' ? ['- Anonym created 1'] : ['k Anonym', 'fremd P2'], `${what} während des Speicherns, ${state}`);
      boards.access = access;
      db.one = async () => null;
      b.removed = true;
    }
    // Ein zweiter Beitrag wird anonym, während das Speichern schon läuft, gesammelt oder einzeln: Er wartet auf das nächste Mal, und nichts geht verloren
    for (const how of ['wartet auf den Verlauf', 'einzeln', 'einzeln, Namen bleiben zuerst']) {
      const { b, own, ed } = world();
      send(b, ed, note('k', ''), note('k2', '', 300), note('fremd', 'x', 900));
      await later(b);
      await boards.flushBoard(b.id);
      send(b, own, anonym);
      let release = () => {}, running = null;
      if (how === 'wartet auf den Verlauf') {
        send(b, ed, { op: 'patch', id: 'fremd', set: { x: 901 } });
        wait = new Promise((done) => { release = done; });
        running = activity.flush(b.id);
        await new Promise((done) => setImmediate(done));
      } else failing = how === 'einzeln' ? 1 : 3;
      send(b, ed, note('k', S), { op: 'patch', id: 'k2', set: { x: 301 } }, { op: 'patch', id: 'fremd', set: { x: 902 } });
      const second = () => { written = null; send(b, ed, note('k2', S, 301), { op: 'patch', id: 'fremd', set: { x: 903 } }); };
      if (!running) written = second;
      const saving = boards.flushBoard(b.id);
      if (running) {
        second();
        release();
        wait = null;
        await running;
      }
      await saving;
      assert.deepStrictEqual(leaks, [], `${how}: nach einem Absturz anonym gespeichert, der Verlauf aber mit Namen`);
      assert.ok(b.elements.get('k2').anon && b.newAnon.has('k2') && b.dirty.has('k2'), `${how}: vorgemerkt ${JSON.stringify([[...b.newAnon], [...b.dirty]])}`);
      assert.ok(b.savedSeq < b.seq, `${how}: gilt noch nicht als gespeichert`);
      await boards.flushBoard(b.id);
      for (const id of ['k', 'k2', 'fremd']) assert.deepStrictEqual(disk.get(id), JSON.parse(JSON.stringify(b.elements.get(id))), `${how}: ${id} gespeichert`);
      assert.ok(!b.newAnon.size && !b.dirty.size && !b.saveFailed && b.savedSeq === b.seq, `${how}: erledigt ${JSON.stringify([[...b.newAnon], [...b.dirty], b.saveFailed, b.savedSeq, b.seq])}`);
      assert.ok(['k', 'k2'].every((id) => stored(b, id).every((x) => x.startsWith('- Anonym'))) && stored(b, 'fremd')[0].startsWith('2 P2'), `${how}: Verlauf ${JSON.stringify(table)}`);
      b.removed = true;
    }
    // Schon länger Anonymes bleibt, wie es ist. Zurückgeholt trägt es für die Person das Kennzeichen.
    {
      const { b, ed } = world();
      b.elements.set('k', { ...note('k', S).el, anon: true });
      table.push({ id: 1, board_id: b.id, element_id: 'k', user_id: '2', user_name: 'P2', user_color: '#000', kind: 'created', count: 1, label: '', at: new Date() });
      send(b, ed, anonym, { op: 'patch', id: 'k', set: { text: 'neu' } });
      send(b, ed, { op: 'delete', id: 'k' });
      const back = send(b, ed, note('k', 'neu'));
      await boards.flushBoard(b.id);
      assert.ok(b.elements.get('k').anon && !b.newAnon?.size && table[0].user_name === 'P2', 'Altbestand geändert');
      assert.deepStrictEqual(back.marks, [{ id: 'k', anon: true }], 'zurückgeholt: Kennzeichen');
    }
    Object.assign(db, { query: real.query, one: real.one, tx: real.tx });
  }

  /* ---- Aktivitätsverlauf: kein Auszug von dem, was inzwischen verborgen ist ---- */
  {
    const activity = require('../lib/activity'), deleted = require('../lib/deleted-elements');
    const table = [], gone = [];
    db.one = async () => null;
    db.query = async (sql, args) => {
      if (/INSERT INTO board_activity/.test(sql)) return { rows: args[4].map((kind, i) => ({ n: i + 1, id: table.push({ id: table.length + 1, user_id: null, element_id: args[5][i], label: args[7][i], kind, count: 1, at: new Date() }) })) };
      if (/^UPDATE board_activity SET label/.test(sql)) for (const r of table) if (args[1].includes(r.element_id)) r.label = '';
      if (/^UPDATE board_activity a SET count/.test(sql)) args[0].forEach((id, i) => { table.find((r) => r.id === id).label = args[2][i]; });
      return { rows: /FROM board_activity/.test(sql) ? table : /FROM deleted_elements/.test(sql) ? gone.filter((id) => args[1].includes(id)).map((id) => ({ id })) : [] };
    };
    const b = board([frame('f', 0)]);
    const own = person(b, 1, 'owner'), ed = person(b, 2, 'editor');
    const labels = async (uid, role) => {
      const items = await activity.list(b.id);
      await deleted.blankConcealed(b.id, items, uid, role);
      return Object.fromEntries(items.map((i) => [i.elementId, i.label]));
    };
    send(b, ed, { op: 'upsert', el: card('alt', { x: 10, y: 10, w: 50, h: 50, title: 'GEHEIM' }) });
    // „alt“ steht danach nur noch in der Tabelle, „puffer“ auch im Speicher
    const clock = Date.now;
    await activity.flush(b.id);
    Date.now = () => clock() + 3600000;
    await activity.flush(b.id);
    Date.now = clock;
    send(b, ed, { op: 'upsert', el: card('puffer', { x: 90, y: 10, w: 50, h: 50, title: 'GEHEIM' }) }, { op: 'upsert', el: card('offen', { x: 900, title: 'offen' }) });
    assert.strictEqual((await labels('2', 'editor')).alt, 'GEHEIM', 'Gegenprobe');
    send(b, own, { op: 'patch', id: 'f', set: { concealed: true } });
    await activity.flush(b.id);
    assert.deepStrictEqual(table.map((r) => [r.element_id, r.label]).filter(([, l]) => l === 'GEHEIM'), [], 'gespeicherter Auszug');
    // Ältere Einträge, die vor dieser Fassung stehen blieben
    for (const r of table) if (['alt', 'puffer'].includes(r.element_id)) r.label = 'GEHEIM';
    table.push({ id: 99, element_id: 'weg', label: 'GEHEIM', kind: 'created', count: 1, at: new Date() });
    gone.push('weg');
    assert.deepStrictEqual(Object.values(await labels('2', 'editor')).filter((l) => l === 'GEHEIM'), [], 'Teilnehmende');
    assert.strictEqual((await labels('1', 'owner')).alt, 'GEHEIM', 'wer moderiert, sieht ihn');
    Object.assign(db, { query: real.query, one: real.one });
  }

  /* ---- Gesperrtes Bearbeiten: Teilnehmende gelten wie Betrachtende, auch bei den Werkzeugen der Sitzung ---- */
  {
    const make = () => {
      const b = board([frame('f', 0), card('k', { x: 900 }), { id: 's', type: 'sticky', x: 1500, y: 0, w: 100, h: 100, z: 1, text: 's', author: '' }], { voting: { active: true, startedAt: 1, votesPerUser: 3, votes: {} } });
      b.session.moderation = { active: true, by: 'P1', byId: '1', facilitators: ['1'], editLock: true, reserveTools: false };
      return { b, fac: person(b, 1, 'editor'), ed: person(b, 2, 'editor'), vi: person(b, 3, 'viewer') };
    };
    const now = Date.now();
    const tools = {
      timer: { op: 'timer', timer: { endsAt: now + 60000, duration: 60000 } }, voting: { op: 'voting', voting: { active: true, votesPerUser: 5, startedAt: now } },
      privateMode: { op: 'privateMode', active: true, anonymous: true }, estimation: { op: 'estimation', action: 'start', elId: 'k', deck: 'fib' },
      spotlight: { op: 'spotlight', spotlight: { x: 0, y: 0, w: 500, h: 500 } }, breakout: { op: 'breakout', action: 'start', frames: ['f'], minutes: 5 },
      presentation: { op: 'presentation', action: 'start', slide: { id: 'f', i: 0, n: 1, x: 0, y: 0, w: 100, h: 100 } }, incognito: { op: 'incognito', active: true, minutes: 30 },
      poll: { op: 'poll', action: 'start', question: 'Frage?', options: ['a', 'b'] },
    };
    for (const [name, op] of Object.entries(tools)) {
      const { b, ed } = make(), before = JSON.stringify(b.session);
      const r = send(b, ed, op);
      assert.strictEqual(JSON.stringify(b.session), before, `Bearbeiten gesperrt: ${name}`);
      assert.ok(['editLock', 'reserved'].includes(r.blocked), `${name}: ohne Grund abgelehnt`);
      // Der Inkognito-Modus startet neben einer Moderation auch für sie nicht unbedingt, alles andere schon
      const t = make();
      send(t.b, t.fac, op);
      if (name !== 'incognito') assert.notStrictEqual(JSON.stringify(t.b.session), before, `Gegenprobe Moderation: ${name}`);
    }
    // Mitmachen geht weiter, wie für Betrachtende
    for (const who of ['ed', 'vi']) {
      const t = make();
      boards.applyVote(t.b, { op: 'vote', elId: 'k', delta: 1 }, t[who].uid, t[who].role);
      boards.applyReaction(t.b, { op: 'react', id: 's', emoji: '👍' }, { id: t[who].uid, display_name: who }, t[who].role, new Set());
      assert.ok(JSON.stringify(t.b.session.voting.votes) !== '{}', `Stimme trotz Sperre: ${who}`);
      assert.ok(t.b.elements.get('s').reactions, `Reaktion trotz Sperre: ${who}`);
    }
    const { b } = make();
    for (const [uid, role, want] of [['2', 'editor', 403], ['1', 'editor', 200], ['9', 'owner', 200]]) {
      assert.strictEqual(await status(() => boards.assertEditable(b.id, { id: uid }, role)), want, `Wege außerhalb: ${uid}`);
    }
  }

  /* ---- Rollen anderer erfahren nur Bearbeitende ---- */
  {
    const b = board([]);
    const heard = {};
    const enter = (uid, role) => {
      const res = { poll: true, push: (msg) => (heard[uid] = heard[uid] || []).push(msg), end() {} };
      const user = { clientId: 'c' + uid, userId: uid, name: 'P' + uid, color: '#000', viewOnly: !boards.canEdit(role), role };
      const peers = boards.join(b.id, 'c' + uid, { res, user, role, uid, sid: 's' });
      boards.announce(b.id, { type: 'join', user }, 'c' + uid);
      return peers;
    };
    enter('1', 'owner');
    const seen = { viewer: enter('2', 'viewer'), commenter: enter('3', 'commenter'), editor: enter('4', 'editor') };
    enter('5', 'viewer');
    const roles = (list) => list.filter((u) => 'role' in u || 'viewOnly' in u).length;
    assert.deepStrictEqual([roles(seen.viewer), roles(seen.commenter), roles(seen.editor)], [0, 0, 3], 'in der Begrüßung');
    const joined = (uid) => heard[uid].filter((m) => m.type === 'join').map((m) => m.user);
    assert.ok(joined('2').length === 3 && !roles(joined('2')) && joined('2').every((u) => u.name), 'Kommen anderer: Ansehen');
    assert.ok(joined('4').length === 1 && roles(joined('4')) === 1, 'Kommen anderer: Bearbeiten');
  }
  Object.assign(db, { query: real.query, one: real.one, tx: real.tx });
}

/* ---------------- Gegen den laufenden Server ---------------- */

const http = require('http');
const crypto = require('crypto');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// Lesen keinen Körper: Sie wirken sofort und störten den übrigen Test, oder sie rechnen länger und sähen aus, als warteten sie auf den Körper
const AT_ONCE = new Set(['POST /api/boards/:id/archive', 'POST /api/boards/:id/versions/:vid/restore', 'POST /api/trash/:id/restore', 'POST /api/admin/scim/token', 'POST /api/admin/holds/:hid/end',
  'POST /api/admin/users/:uid/reset-link', 'POST /api/admin/users/:uid/revoke-sessions', 'POST /api/admin/users/:uid/resend-verification',
  'POST /api/boards/:id/duplicate', 'POST /api/boards/:id/versions/:vid/copy', 'POST /api/area-templates/:aid/boards', 'POST /api/boards/:id/tracker/sync', 'POST /api/admin/trackers/:tid/test',
  'POST /api/admin/cloud-servers/:cloud/test', 'POST /api/admin/ai/test', 'POST /api/boards/:id/image-search/:pic']);

// Bis sich bei den offenen Anfragen nichts mehr tut: Was dann noch keine Antwort hat, wartet auf seinen Körper. probe: eine Anfrage, die denselben Weg
// nimmt; solange der Server für sie braucht, ist er auch mit den übrigen noch beschäftigt. Mindestens SETTLED_MS aus lib/http.js, sonst gilt die Prüfung noch als frisch.
async function settle(open, probe) {
  const from = Date.now();
  for (let same = 0, last = -1; Date.now() - from < 4000 && (same < 3 || Date.now() - from < 250);) {
    await probe();
    await sleep(40);
    const n = open.filter((s) => s.res).length;
    same = n === last ? same + 1 : 0;
    last = n;
  }
}

// Schickt Kopf und das erste Zeichen, den Rest erst mit finish(). res ist gesetzt, sobald die Antwort da ist.
function slow(base, p, method, url, body, headers = {}) {
  const data = Buffer.from(body), out = { res: null };
  const req = http.request(base + url, { method, agent: false, headers: { 'X-Vibeboard': '1', 'Content-Type': 'application/json', 'Content-Length': data.length, ...(p?.cookie ? { Cookie: p.cookie } : {}), ...headers } });
  out.done = new Promise((ok) => {
    const settle = (r) => {
      out.res ||= r;
      ok(out.res);
      req.destroy();
    };
    req.on('response', (r) => {
      let text = '';
      r.setEncoding('utf8');
      r.on('data', (c) => (text += c));
      for (const e of ['end', 'error', 'close']) r.on(e, () => settle({ status: r.statusCode, text }));
    });
    req.on('error', (e) => settle({ status: 0, text: '', error: e.message }));
  });
  req.write(data.subarray(0, 1));
  out.finish = () => !out.res && req.end(data.subarray(1));
  return out;
}

async function live({ BASE, PASSWORD, BODY, PUBLIC, STRANGER_ALLOWED, SECRET, PNG, Person, people, ids, list, login, fill, leaks, allowed, check, ownBoard, pollClient, auditEntry }) {
  const { admin, owner, editor, viewer, commenter, stranger, anon, guest } = people;
  const auth = require('../lib/auth'), db = require('../lib/db'), boards = require('../lib/boards');
  const writes = list.filter((r) => ['POST', 'PUT', 'PATCH'].includes(r.method) && !PUBLIC.has(r.key));
  const person = async (name, role = 'user') => {
    const u = await admin.json('POST', '/api/admin/users', { name, email: `${name}@example.org`, password: PASSWORD, role });
    return Object.assign(await login(new Person(name), `${name}@example.org`), { uid: String(u.id), email: `${name}@example.org` });
  };
  const bodyOf = (r) => JSON.stringify({ pruefung: 1, ...(BODY[r.key] || {}) });

  /* ---- Ohne Anmeldung wartet der Server auf keinen Körper ---- */
  for (let i = 0; i < writes.length; i += 10) {
    await Promise.all(writes.slice(i, i + 10).map(async (r) => {
      const s = slow(BASE, anon, r.method, fill(r, ids), bodyOf(r));
      const res = await Promise.race([s.done, sleep(4000)]);
      check(!!res && allowed(res.status), `Körper vor der Anmeldung gelesen: ${r.key} → ${res?.status}`);
      s.finish();
    }));
  }

  /* ---- Recht entzogen, während der Körper noch unterwegs ist: für alle ändernden Routen ---- */
  // at: andere Gegenstände als die des Durchlaufs
  const late = async (p, routes, what, take, giveBack, least, at = ids) => {
    let held = 0;
    const open = routes.filter((r) => !AT_ONCE.has(r.key));
    for (let i = 0; i < open.length; i += 10) {
      const part = open.slice(i, i + 10).map((r) => ({ r, s: slow(BASE, p, r.method, fill(r, at), bodyOf(r)) }));
      await settle(part.map(({ s }) => s), () => p.call('GET', '/api/auth/me'));
      // Was jetzt schon beantwortet ist, hat keinen Körper gebraucht oder ihn gar nicht erst angenommen
      const waiting = part.filter(({ s }) => !s.res);
      await take();
      for (const { s } of part) s.finish();
      for (const { r, s } of waiting) {
        const res = await s.done;
        held++;
        check(allowed(res.status), `${what}, danach noch angenommen: ${r.key} → ${res.status} ${res.text.slice(0, 80)}`);
        check(!leaks(res.text).length, `${what}: ${r.key} zeigt Geheimes`);
      }
      await Promise.all(part.map(({ s }) => s.done));
      await giveBack();
    }
    check(held >= least, `${what}: nur ${held} Anfragen warteten auf den Körper, der Test beweist zu wenig`);
    return held;
  };
  const chief = await person('spaet-admin', 'admin');
  await owner.json('POST', `/api/boards/${ids.id}/members`, { email: chief.email, role: 'editor', notify: false });
  await owner.json('PATCH', `/api/boards/${ids.id}/members/${chief.uid}`, { role: 'owner' });
  const status = (s) => db.query('UPDATE users SET status = $2 WHERE id = $1', [chief.uid, s]);
  const n1 = await late(chief, writes, 'Konto gesperrt', () => status('disabled'), () => status('active'), 40);
  await owner.json('DELETE', `/api/boards/${ids.id}/members/${chief.uid}`);
  const near = await person('spaet-mitbesitz');
  const join = async () => {
    await owner.json('POST', `/api/boards/${ids.id}/members`, { email: near.email, role: 'editor', notify: false });
    await owner.json('PATCH', `/api/boards/${ids.id}/members/${near.uid}`, { role: 'owner' });
    await near.call('GET', `/api/boards/${ids.id}/events?client=${BODY['POST /api/boards/:id/ops'].clientId}&transport=poll&incognito=1`);
  };
  const leave = () => owner.json('DELETE', `/api/boards/${ids.id}/members/${near.uid}`);
  await join();
  const onBoard = writes.filter((r) => r.pattern.startsWith('/api/boards/:id') && !STRANGER_ALLOWED.has(r.key));
  const n2 = await late(near, onBoard, 'Vom Board entfernt', leave, join, 20);
  // Herabgestuft: Wer eben noch mitbesaß und jetzt nur ansieht, ändert nichts mehr
  const n3 = await late(near, onBoard, 'Auf Ansehen herabgestuft', () => owner.json('PATCH', `/api/boards/${ids.id}/members/${near.uid}`, { role: 'viewer' }), async () => {
    await owner.json('PATCH', `/api/boards/${ids.id}/members/${near.uid}`, { role: 'owner' });
    await near.call('GET', `/api/boards/${ids.id}/events?client=${BODY['POST /api/boards/:id/ops'].clientId}&transport=poll&incognito=1`);
  }, 20);
  await leave();
  // Rechte im Team: nicht mehr verwaltend, nicht mehr dabei
  const chair = await person('spaet-team-besitz');
  const crew = (await chair.json('POST', '/api/teams', { name: 'Spät' })).id, crewUrl = `/api/teams/${crew}`;
  const crewIds = { ...ids, team: crew, uid: String(people.ids.viewer), folder: (await chair.json('POST', '/api/folders', { name: 'Spät', teamId: crew })).id };
  const crewRole = (uid, role) => db.query('INSERT INTO team_members (team_id, user_id, role) VALUES ($1, $2, $3) ON CONFLICT (team_id, user_id) DO UPDATE SET role = EXCLUDED.role', [crew, uid, role]);
  await crewRole(near.uid, 'admin');
  await crewRole(crewIds.uid, 'member');
  const inCrew = writes.filter((r) => r.pattern.startsWith('/api/teams/:tid')), inFolder = writes.filter((r) => r.pattern.startsWith('/api/folders/:fid'));
  const n4 = await late(near, inCrew, 'Im Team nicht mehr verwaltend', () => chair.json('PATCH', `${crewUrl}/members/${near.uid}`, { role: 'member' }), () => crewRole(near.uid, 'admin'), 4, crewIds);
  const n5 = await late(near, [...inCrew, ...inFolder], 'Aus dem Team entfernt', () => chair.json('DELETE', `${crewUrl}/members/${near.uid}`), () => crewRole(near.uid, 'admin'), 5, crewIds);
  await chair.json('DELETE', crewUrl);
  console.log(`Entzug während der Anfrage: ${n1} Routen mit gesperrtem Konto, ${n2} nach dem Entfernen vom Board, ${n3} nach dem Herabstufen, ${n4} ohne Teamverwaltung, ${n5} nach dem Entfernen aus dem Team`);

  /* ---- Kennung von Board B unter Board A ---- */
  {
    const mine = await ownBoard(stranger, 'Eigenes Board A', [{ id: 'a1', type: 'sticky', x: 0, y: 0, w: 100, h: 100, text: 'a', z: 1 }]);
    const url = `/api/boards/${ids.id}`;
    const look = async () => {
      const out = {};
      for (const x of ['/reviews', '/files', '/recordings', '/chat', '/guest-links', '/versions', '/members', '/slide-notes', '/embeds', '/displays', '/template-links', `/comment-images/${ids.image}`, `/comment-voice/${ids.voice}`, `/files/${ids.fid}/info`]) {
        const r = await owner.call('GET', url + x);
        // Ein automatischer Stand kann dazwischen dazukommen, verschwinden darf der vorhandene nicht
        out[x] = x === '/versions' ? r.text.includes(`"${ids.vid}"`) || r.text.includes(`:${ids.vid},`) : `${r.status} ${r.text}`;
      }
      return out;
    };
    const before = await look();
    for (const r of list.filter((x) => /^\/api\/boards\/:id\/.*:/.test(x.pattern))) {
      const s = await stranger.call(r.method, fill(r, { ...ids, id: mine.id }), r.method === 'GET' ? undefined : BODY[r.key] || {});
      check(s.status !== 0, `Kennung eines anderen Boards: ${r.key} → keine Antwort`);
      check(!leaks(s.text).length, `Kennung eines anderen Boards zeigt Geheimes: ${r.key}`);
      if (r.method === 'GET') check(s.status >= 400, `Kennung eines anderen Boards wird ausgeliefert: ${r.key} → ${s.status}`);
    }
    const after = await look();
    for (const k of Object.keys(before)) check(before[k] === after[k], `Kennung eines anderen Boards: ${k} hat sich dort geändert`);
    await stranger.json('DELETE', mine.url);
  }

  /* ---- Außerhalb des Durchlaufs: Angaben zum Server ---- */
  {
    check((await anon.call('GET', '/api/info')).status === 401 && (await guest.call('GET', '/api/info')).status >= 400, 'Angaben zum Server ohne Konto');
    for (const p of [viewer, commenter, editor, stranger, owner]) check(!(await p.json('GET', '/api/info')).addresses.length, `${p.name} erfährt die Adressen des Servers`);
    for (const p of [anon, guest, stranger, admin]) check((await p.call('GET', '/healthz')).text === '{"ok":true}', 'Zustand nennt mehr als nötig');
    for (const p of [viewer, admin]) for (const m of ['GET', 'POST']) check([401, 403, 404].includes((await p.call(m, '/scim/v2/Users', m === 'POST' ? {} : undefined)).status), `SCIM mit der Sitzung von ${p.name}`);
  }

  /* ---- Einladungen und Webhooks gelten nur, solange die Person dafür noch einsteht ---- */
  {
    const owner = await person('einladungen-besitz'), boss = await person('einladend');
    const team = (await owner.json('POST', '/api/teams', { name: 'Einladungen' })).id, turl = `/api/teams/${team}`;
    const target = await person('eingeladen');
    const inTeam = (role) => db.query('INSERT INTO team_members (team_id, user_id, role) VALUES ($1, $2, $3) ON CONFLICT (team_id, user_id) DO UPDATE SET role = EXCLUDED.role', [team, boss.uid, role]);
    const { id: bid, url } = await ownBoard(owner, 'Einladungen');
    await owner.json('POST', `${url}/members`, { email: boss.email, role: 'editor', notify: false });
    await owner.json('PATCH', `${url}/members/${boss.uid}`, { role: 'owner' });
    const pending = async (where, value) => {
      const token = crypto.randomBytes(16).toString('hex');
      await db.query(`INSERT INTO pending_invites (email, ${where}, role, invited_by, token_hash, expires_at) VALUES ('noch-ohne-konto@example.org', $1, $2, $3, $4, now() + interval '1 day')`,
        [value, where === 'team_id' ? 'admin' : 'editor', boss.uid, crypto.createHash('sha256').update(token).digest('hex')]);
      return () => anon.call('POST', '/api/invites/info', { token }).then((r) => r.status);
    };
    await inTeam('admin');
    const forTeam = await pending('team_id', team), forBoard = await pending('board_id', bid);
    await boss.json('POST', `${turl}/invitations`, { email: target.email, role: 'admin' });
    const hook = (await db.one(`INSERT INTO webhooks (team_id, url, created_by) VALUES ($1, 'https://hook.example', $2) RETURNING id`, [team, boss.uid])).id;
    const hooks = async () => (await owner.json('GET', `${turl}/webhooks`)).webhooks.find((h) => String(h.id) === String(hook));
    const invited = async () => (await target.json('GET', '/api/team-invitations')).invitations.length;
    check((await forTeam()) === 200 && (await forBoard()) === 200 && (await invited()) === 1, 'Einladungen: Gegenprobe');
    check((await hooks()).resting === false && (await hooks()).by === 'einladend', 'Webhook eines Teams: Gegenprobe');
    await owner.json('PATCH', `${turl}/members/${boss.uid}`, { role: 'member' });
    check((await forTeam()) === 404 && (await invited()) === 0, 'Einladung ins Team gilt ohne die Verwaltung weiter');
    check((await target.call('POST', `/api/team-invitations/${team}/accept`)).status === 404, 'Einladung ins Team lässt sich ohne die Verwaltung noch annehmen');
    check((await hooks()).resting === true, 'Webhook eines Teams läuft ohne die Verwaltung weiter');
    check(await auditEntry(admin, 'webhook_paused', (e) => e.details?.webhook === String(hook)), 'Webhook eines Teams: Protokoll');
    check((await forBoard()) === 200, 'Einladung aufs Board: Gegenprobe');
    await owner.json('PATCH', `${url}/members/${boss.uid}`, { role: 'viewer' });
    check((await forBoard()) === 404, 'Einladung aufs Board gilt ohne das Recht dazu weiter');
    await owner.json('DELETE', turl);
    await owner.json('DELETE', url);
  }

  /* ---- Verbindungen enden mit der Sitzung und mit der Rolle ---- */
  {
    const { id, url } = await ownBoard(owner, 'Verbindungen');
    const identity = require('../lib/identity');
    const connect = (uid, role, sid) => {
      const clientId = 'v' + crypto.randomBytes(8).toString('hex');
      const c = { res: new boards.PollChannel(), user: { clientId, userId: uid, name: 'Probe', color: '#000', role }, role, uid, sid };
      boards.join(id, clientId, c);
      return c;
    };
    await boards.load(id);
    const uid = String(people.ids.editor), hash = () => crypto.randomBytes(32).toString('hex');
    const [old, good] = [hash(), hash()];
    await db.query(`INSERT INTO sessions (token_hash, user_id, expires_at) VALUES ($1, $3, now() + interval '1 hour'), ($2, $3, now() + interval '1 hour')`, [old, good, uid]);
    const a = connect(uid, 'editor', old), b = connect(uid, 'editor', good);
    // Ablauf und Aufräumen dicht nacheinander: Der Server räumt einmal in der Minute selbst auf
    await db.query(`UPDATE sessions SET expires_at = now() - interval '1 second' WHERE token_hash = $1`, [old]);
    await auth.sweepExpired();
    check(a.ended && !b.ended, 'Verbindung überlebt die abgelaufene Sitzung');
    // 14 Tage ohne Anfrage: Mit offenem Board gilt die Sitzung als benutzt, sonst verschwindet sie samt Adresse und Browser
    const unused = hash();
    await db.query(`INSERT INTO sessions (token_hash, user_id, expires_at, last_seen_at) VALUES ($1, $2, now() + interval '10 days', now() - interval '15 days')`, [unused, uid]);
    await db.query(`UPDATE sessions SET last_seen_at = now() - interval '15 days' WHERE token_hash = $1`, [good]);
    const listed = async () => (await auth.listSessions(uid, { headers: {}, socket: {} })).filter((s) => [unused, good].some((h) => h.startsWith(s.id))).length;
    check((await listed()) === 0, 'Unbenutzte Sitzung steht in der Geräteliste');
    await auth.sweepExpired();
    const rest = (await db.query('SELECT token_hash FROM sessions WHERE token_hash = ANY($1)', [[unused, good]])).rows.map((r) => r.token_hash);
    check(rest.join() === good && !b.ended && (await listed()) === 1, `Unbenutzte Sitzungen: ${rest.length} übrig, Verbindung beendet: ${!!b.ended}`);
    await db.query('DELETE FROM sessions WHERE token_hash = $1', [good]);
    boards.kickUser(id, uid);
    // Rolle aus dem Verzeichnis
    const group = (isAdmin) => identity.resolve(null, { provider: 'oidc', externalId: 'verbindung-1', email: 'verbindung@example.org', emailVerified: true, name: 'Verbindung', isAdmin });
    const chef = await group(true), c = connect(String(chef.id), 'owner', hash());
    await group(true);
    check(!c.ended, 'Verbindung: Gegenprobe, gleiche Rolle trennt');
    await group(false);
    check(c.ended, 'Verbindung behält nach dem Wechsel der Rolle im Verzeichnis die alten Rechte');
    // Unbestätigtes Konto wird vom Verzeichnis übernommen
    const squat = (await db.one(`INSERT INTO users (username, email, display_name, password_hash, role, status, color) VALUES ('Vorab', 'vorab-verzeichnis@example.org', 'Vorab', 'x', 'user', 'active', '#4262ff') RETURNING id`)).id;
    const d = connect(String(squat), 'viewer', hash());
    await identity.resolve(null, { provider: 'oidc', externalId: 'verbindung-2', email: 'vorab-verzeichnis@example.org', emailVerified: true, name: 'Echt' });
    check(d.ended, 'Verbindung überlebt die Übernahme eines unbestätigten Kontos');
    await db.query('DELETE FROM users WHERE id = ANY($1::bigint[])', [[chef.id, squat]]);
    await owner.json('DELETE', url);
  }

  /* ---- Ein Board mit allem, was Teilnehmende nicht erfahren oder ändern sollen ---- */
  {
    // Eigenes Konto: Bei owner sind die Grenzen je Stunde nach dem übrigen Test fast erreicht
    const owner = await person('runde-besitz');
    const mark = `MARKE-VERLAUF-${Math.random().toString(36).slice(2, 8)}`;
    const note = (id, x, text) => ({ op: 'upsert', el: { id, type: 'sticky', x, y: 50, w: 100, h: 100, text, z: 2 } });
    const { id, url } = await ownBoard(owner, 'Runde', [{ id: 'f1', type: 'frame', x: 0, y: 0, w: 500, h: 500, title: 'Bereich', z: 1 }]);
    for (const [p, role] of [[editor, 'editor'], [viewer, 'viewer']]) await owner.json('POST', `${url}/members`, { email: `${p.name}@example.org`, role, notify: false });
    const oc = await pollClient(owner, url), ec = await pollClient(editor, url), vc = await pollClient(viewer, url);
    const send = (p, c, ...ops) => p.json('POST', `${url}/ops`, { clientId: c.client, ops });

    // Rollen anderer
    check(ec.hello.peers.length && ec.hello.peers.every((p) => p.role) && vc.hello.peers.length === 2 && !vc.hello.peers.some((p) => 'role' in p || 'viewOnly' in p), 'Anwesende: Ansehen erfährt die Rollen');

    // Verlauf: Was gespeichert und danach verborgen wurde
    await send(owner, oc, note('n1', 50, mark), note('n2', 900, 'offen'));
    const story = (p) => p.call('GET', `${url}/activity`);
    check((await story(viewer)).text.includes(mark), 'Verlauf: Gegenprobe');
    await send(owner, oc, { op: 'patch', id: 'f1', set: { concealed: true }, unset: [] });
    for (const p of [viewer, editor]) check(!(await story(p)).text.includes(mark) && (await story(p)).text.includes('offen'), `Verlauf: ${p.name} liest Verborgenes`);
    let rows = 1;
    for (let i = 0; i < 40 && rows; i++) {
      rows = (await db.query('SELECT 1 FROM board_activity WHERE board_id = $1 AND label LIKE $2', [id, `%${mark}%`])).rows.length;
      if (rows) await sleep(100);
    }
    check(!rows, 'Verlauf: Auszug bleibt gespeichert');
    // Ein älterer Eintrag zu etwas, das verborgen gelöscht wurde
    await send(owner, oc, { op: 'delete', id: 'n1' });
    for (let i = 0; i < 60 && !(await db.one(`SELECT 1 AS x FROM deleted_elements WHERE board_id = $1 AND id = 'n1'`, [id])); i++) await sleep(100);
    await story(owner); // speichert, was noch im Puffer liegt
    for (let i = 0; i < 60 && !(await db.query(`UPDATE board_activity SET label = $2 WHERE board_id = $1 AND element_id = 'n1'`, [id, mark])).rowCount; i++) await sleep(100);
    check(!(await story(viewer)).text.includes(mark) && (await story(owner)).text.includes(mark), 'Verlauf: verborgen Gelöschtes');

    // Vorschaubild und Werkzeuge während der Sperre
    const thumb = async (p) => (await fetch(`${BASE}${url}/thumb`, { method: 'PUT', body: PNG, headers: { 'X-Vibeboard': '1', 'Content-Type': 'text/plain', Cookie: p.cookie } })).status;
    const summon = async (p, c, kind) => (await p.call('POST', `${url}/signal`, { clientId: c.client, kind, data: {} })).status;
    check((await thumb(editor)) === 200 && (await summon(editor, ec, 'lead')) === 200, 'Sperre: Gegenprobe');
    await send(owner, oc, { op: 'moderation', active: true, editLock: true, reserveTools: false });
    const now = await pollClient(editor, url), lead = await pollClient(owner, url);
    check((await thumb(editor)) === 403 && (await thumb(owner)) === 200, 'Vorschaubild trotz gesperrtem Bearbeiten');
    for (const kind of ['summon', 'lead']) check((await summon(editor, now, kind)) === 403 && (await summon(owner, lead, kind)) === 200, `Sperre: ${kind}`);
    const timer = { op: 'timer', timer: { endsAt: Date.now() + 60000, duration: 60000 } };
    check((await send(editor, now, timer)).blocked === 'editLock' && !(await pollClient(owner, url)).hello.board.session.timer, 'Sperre: Teilnehmende starten den Timer');
    for (const [m, path] of [['POST', '/tracker/sync'], ['POST', '/tracker/issue'], ['DELETE', '/tracker']]) {
      const r = await editor.call(m, url + path, m === 'POST' ? {} : undefined);
      check(r.status === 403, `Sperre: ${m} ${path} → ${r.status}`);
    }
    await send(owner, lead, { op: 'moderation', active: false }, { op: 'privateMode', action: 'start', active: true });
    check((await thumb(editor)) === 409, 'Vorschaubild während des privaten Modus');
    await send(owner, lead, { op: 'privateMode', active: false });

    // Privater Modus und Beitrag in einem Paket: Es gilt der Modus an dieser Stelle, auch über die Schnittstellen und im Verlauf
    {
      const hush = `${mark}-privat`, start = { op: 'privateMode', active: true, anonymous: true }, end = { op: 'privateMode', active: false };
      const [e1, v1] = [await pollClient(editor, url), await pollClient(viewer, url)], seen = async (p) => (await pollClient(p, url)).hello.board.elements;
      const done = await send(editor, e1, start, note('still', 3000, hush));
      check(done.marks?.some((m) => m.id === 'still' && m.priv && m.anon && !m.privName), `Start und Beitrag: Kennzeichen ${JSON.stringify(done.marks)}`);
      const got = [await v1.next(), JSON.stringify(await seen(viewer)), JSON.stringify(await seen(owner)), (await viewer.call('GET', `${url}/activity`)).text];
      check(got.every((t) => !t.includes(hush)) && (await seen(viewer)).still?.hidden && !(await seen(viewer)).still.privName, 'Start und Beitrag: andere sehen Inhalt oder Namen');
      check((await seen(editor)).still.text === hush, 'Start und Beitrag: Die Person sieht ihren Beitrag nicht mehr');
      check(!(await db.one("SELECT 1 FROM board_activity WHERE board_id = $1 AND element_id = 'still'", [id])), 'Start und Beitrag: im Verlauf');
      const last = await send(editor, e1, end, note('danach', 3300, `${hush}-offen`));
      const open = await seen(viewer);
      check(!last.marks && open.still.text === hush && !open.still.author && open.still.anon && open.danach.text === `${hush}-offen` && !open.danach.priv && !open.danach.anon, `Ende und Beitrag: ${JSON.stringify([last.marks, open.still, open.danach])}`);
      check((await seen(owner)).danach.text, 'Ende und Beitrag: für den Besitzer verdeckt');
      await send(editor, e1, { op: 'delete', id: 'still' }, { op: 'delete', id: 'danach' });
    }

    // Wird ein Beitrag anonym, nennt auch sein bisheriger Verlauf niemanden mehr, ebenso gespeicherte Meldungen dazu
    {
      const start = { op: 'privateMode', active: true, anonymous: true }, end = { op: 'privateMode', active: false };
      const [e1, o1] = [await pollClient(editor, url), await pollClient(owner, url)], uid = e1.hello.me.userId;
      const story = async (el) => (await editor.json('GET', `${url}/activity?limit=200`)).items.filter((x) => x.elementId === el).map((x) => [x.userId, x.user]);
      const rows = async (el) => (await db.query('SELECT user_id, user_name, user_color, kind, count FROM board_activity WHERE board_id = $1 AND element_id = $2 ORDER BY id', [id, el])).rows;
      const gone = (list) => list.length > 0 && list.every((r) => r.user_id === null && r.user_name === 'Anonym' && r.user_color === '#868e96');
      const until = async (fn) => {
        for (let i = 0; i < 100 && !(await fn()); i++) await sleep(100);
        return fn();
      };
      const blank = ['v-getrennt', 'v-zusammen', 'v-umgestellt', 'v-fremd'].map((el, i) => note(el, 4000 + i * 200, ''));
      await send(editor, e1, ...blank);
      await send(owner, o1, ...blank.slice(0, 4).map((o) => ({ op: 'patch', id: o.el.id, set: { y: 60 }, unset: [] })));
      check((await story('v-getrennt')).length === 2 && (await rows('v-getrennt')).every((r) => r.user_id), `Anonym geworden: Aufbau ${JSON.stringify(await rows('v-getrennt'))}`);
      for (const el of ['v-getrennt', 'v-fremd']) {
        await db.query(`INSERT INTO notifications (user_id, board_id, kind, actor_id, actor_name, element_id, excerpt) VALUES ($1, $2, 'assigned', $1, 'Benannt', $3, 'x'), ($1, $2, 'mention_text', $1, 'Benannt', $3, 'x')`, [uid, id, el]);
      }
      const text = (el) => ({ op: 'patch', id: el, set: { text: 'Idee' }, unset: [] });
      await send(editor, e1, end, start, text('v-zusammen'));
      await send(editor, e1, text('v-getrennt'));
      check((await story('v-getrennt')).every(([u, n]) => u === null && n === 'Anonym'), `Anonym geworden: sofort ${JSON.stringify(await story('v-getrennt'))}`);
      await send(editor, e1, end);
      await send(editor, e1, { ...start, anonymous: false }, text('v-umgestellt'));
      check((await rows('v-umgestellt')).every((r) => r.user_id), 'Anonym geworden: Gegenprobe mit Namen');
      await send(editor, e1, start);
      for (const el of ['v-getrennt', 'v-zusammen', 'v-umgestellt']) check(await until(async () => gone(await rows(el))), `Anonym geworden, ${el}: ${JSON.stringify(await rows(el))}`);
      check((await rows('v-getrennt')).map((r) => `${r.kind} ${r.count}`).join() === 'created 1,changed 1', `Anonym geworden: Einträge ${JSON.stringify(await rows('v-getrennt'))}`);
      check((await rows('v-fremd')).length === 2 && (await rows('v-fremd')).every((r) => r.user_id && r.user_name !== 'Anonym'), `Anonym geworden: Fremdes ${JSON.stringify(await rows('v-fremd'))}`);
      const news = (await db.query('SELECT element_id, actor_id, actor_name FROM notifications WHERE board_id = $1 AND element_id = ANY($2::text[])', [id, ['v-getrennt', 'v-fremd']])).rows;
      check(news.length === 4 && news.every((n) => (n.element_id === 'v-fremd' ? n.actor_id && n.actor_name === 'Benannt' : n.actor_id === null && n.actor_name === 'Anonym')), `Anonym geworden: Meldungen ${JSON.stringify(news)}`);
      // Private Beiträge mit Namen, die erst das Wiederherstellen einer Version anonym macht
      await send(editor, e1, end);
      await send(editor, e1, note('v-version', 5000, ''));
      await send(editor, e1, { ...start, anonymous: false }, text('v-version'));
      check(await until(async () => (await rows('v-version')).some((r) => r.user_id)), 'Anonym durch Wiederherstellen: Aufbau');
      const version = (await owner.json('POST', `${url}/versions`, { label: 'Privat mit Namen' })).id;
      await db.query(`INSERT INTO notifications (user_id, board_id, kind, actor_id, actor_name, element_id, excerpt) VALUES ($1, $2, 'assigned', $1, 'Benannt', 'v-version', 'x')`, [uid, id]);
      // Mitten im Wiederherstellen fragt jemand den Verlauf und die Meldungen ab. Eine Sperre hält es an: Neues steht schon in der Transaktion, sie ist noch offen.
      let restoring;
      await db.tx(async (c) => {
        await c.query(`SELECT 1 FROM board_activity WHERE board_id = $1 AND element_id = 'v-version' FOR UPDATE`, [id]);
        restoring = owner.json('POST', `${url}/versions/${version}/restore`, {});
        const waiting = async () => (await db.query(`SELECT 1 FROM pg_stat_activity WHERE wait_event_type = 'Lock' AND query LIKE 'UPDATE board_activity SET user_id = NULL%'`)).rows.length;
        check(await until(waiting), 'Verlauf während des Wiederherstellens: Aufbau');
        const now = await story('v-version'), bell = (await editor.json('GET', '/api/notifications')).items.filter((n) => n.elementId === 'v-version').map((n) => n.actor);
        check(now.length && now.every(([u, n]) => u === null && n === 'Anonym'), `Verlauf während des Wiederherstellens: ${JSON.stringify(now)}`);
        check(bell.join() === 'Anonym', `Meldungen während des Wiederherstellens: ${JSON.stringify(bell)}`);
      });
      await restoring;
      check((await pollClient(editor, url)).hello.board.elements['v-version'].anon && gone(await rows('v-version')) && (await rows('v-fremd')).every((r) => r.user_id), `Anonym durch Wiederherstellen: ${JSON.stringify(await rows('v-version'))}`);
      // Unter einer Kennung, die einmal anonym war, entstand inzwischen etwas Neues mit Namen: Bringt eine Version das Anonyme zurück, gehen auch dessen Namen.
      // Ist es jetzt schon anonym, bleibt der Verlauf, wie er ist.
      {
        const restore = (v) => owner.json('POST', `${url}/versions/${v}/restore`, {}), save = async (label) => (await owner.json('POST', `${url}/versions`, { label })).id;
        const without = await save('Ohne den Beitrag'), oa = await pollClient(owner, url);
        await send(owner, oa, end);
        await send(owner, oa, start);
        await send(editor, await pollClient(editor, url), note('v-neu', 5400, 'anonym'), note('v-alt', 5600, 'anonym'));
        const nameless = await save('Mit anonymem Beitrag');
        await db.query(`INSERT INTO board_activity (board_id, user_id, user_name, user_color, kind, element_id) VALUES ($1, $2, 'Altbestand', '#123456', 'changed', 'v-alt')`, [id, uid]);
        await restore(nameless);
        check((await rows('v-alt')).some((r) => r.user_id && r.user_name === 'Altbestand'), 'Wiederherstellen: Altbestand anonymer Beiträge geändert');
        await restore(without);
        const [eb, ob] = [await pollClient(editor, url), await pollClient(owner, url)];
        await send(owner, ob, end);
        await send(editor, eb, note('v-neu', 5400, 'offen'));
        check(!(await pollClient(owner, url)).hello.board.elements['v-neu'].anon && await until(async () => (await rows('v-neu')).some((r) => r.user_id)), `Kennung neu benutzt: Aufbau ${JSON.stringify(await rows('v-neu'))}`);
        await restore(nameless);
        check((await pollClient(editor, url)).hello.board.elements['v-neu'].anon && gone(await rows('v-neu')), `Kennung neu benutzt: ${JSON.stringify(await rows('v-neu'))}`);
      }
      const [e2, o2] = [await pollClient(editor, url), await pollClient(owner, url)];
      await send(owner, o2, end);
      // Das Entfernen der Namen misslingt dauerhaft: Der Beitrag ist trotzdem gespeichert, die Namen sieht niemand, und sie werden nachgeholt
      await send(editor, e2, end, note('v-dauer', 5200, ''));
      check(await until(async () => (await rows('v-dauer')).some((r) => r.user_id)) || (await story('v-dauer')).length, 'Namen bleiben: Aufbau');
      await db.query(`INSERT INTO notifications (user_id, board_id, kind, actor_id, actor_name, element_id, excerpt) VALUES ($1, $2, 'assigned', $1, 'Benannt', 'v-dauer', 'x')`, [uid, id]);
      await db.query(`CREATE FUNCTION test_names_stay() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'Absicht'; END $$;
        CREATE TRIGGER test_names_stay BEFORE UPDATE ON board_activity FOR EACH ROW WHEN (NEW.element_id = 'v-dauer' AND NEW.user_id IS NULL AND OLD.user_id IS NOT NULL) EXECUTE FUNCTION test_names_stay()`);
      const activity = require('../lib/activity'), pending = async () => (await db.query('SELECT element_id FROM anon_pending WHERE board_id = $1', [id])).rows.length;
      await send(editor, e2, start, text('v-dauer'));
      const kept = async () => (await db.one(`SELECT data FROM elements WHERE board_id = $1 AND id = 'v-dauer'`, [id]))?.data;
      check(await until(async () => (await kept())?.text === 'Idee') && (await kept()).anon && (await pending()) === 1, `Namen bleiben: gespeichert ${JSON.stringify([await kept(), await pending()])}`);
      check((await rows('v-dauer')).some((r) => r.user_id), 'Namen bleiben: Gegenprobe, die Datenbank kennt sie noch');
      const mute = (list) => list.length > 0 && list.every((x) => x.userId === null && x.user === 'Anonym');
      const cold = async () => (await activity.list(id, { limit: 200 })).filter((x) => x.elementId === 'v-dauer'); // Hier ist kein Board geladen
      check(mute((await story('v-dauer')).map(([userId, user]) => ({ userId, user }))) && mute(await cold()), `Namen bleiben: Verlauf ${JSON.stringify([await story('v-dauer'), await cold()])}`);
      const bell = (await require('../lib/notify').list(uid)).items.filter((n) => n.elementId === 'v-dauer');
      check(bell.length === 1 && bell[0].actor === 'Anonym', `Namen bleiben: Meldungen ${JSON.stringify(bell)}`);
      await db.query('DROP TRIGGER test_names_stay ON board_activity; DROP FUNCTION test_names_stay()');
      await activity.catchUp();
      check(gone(await rows('v-dauer')) && !(await pending()), `Namen bleiben: nachgeholt ${JSON.stringify([await rows('v-dauer'), await pending()])}`);
      await send(editor, e2, end);
      await send(owner, o2, end);
      await send(editor, e2, ...[...blank.map((o) => o.el.id), 'v-version', 'v-dauer', 'v-neu', 'v-alt'].map((x) => ({ op: 'delete', id: x })));
    }

    // Ticket einer Karte
    const c2 = await pollClient(editor, url);
    await send(editor, c2, { op: 'upsert', el: { id: 'karte', type: 'card', x: 900, y: 400, w: 200, h: 100, title: 'x', z: 3, ext: { c: '1', id: 'T-1', updated: '', hash: '' } } });
    const card = (await pollClient(owner, url)).hello.board.elements.karte;
    check(card && !card.ext, 'Karte bestimmt selbst, mit welchem Ticket sie verbunden ist');

    // Datei ohne Kachel: nur, wer sie hochgeladen hat, und der Besitzer
    const up = await (await fetch(`${BASE}${url}/files`, { method: 'POST', body: '%PDF-1.4 lose', headers: { 'X-Vibeboard': '1', 'Content-Type': 'application/octet-stream', 'X-File-Name': 'lose.pdf', Cookie: editor.cookie } })).json();
    const open = async (p) => (await p.call('GET', `${url}/files/${up.id}/info`)).status;
    check((await open(editor)) === 200 && (await open(owner)) === 200 && (await open(viewer)) === 404, 'Datei ohne Kachel für alle lesbar, die ihre Kennung haben');

    // Gäste erfahren nichts vom Team
    const team = (await owner.json('POST', '/api/teams', { name: `${mark}-TEAM` })).id;
    await owner.json('PATCH', url, { teamId: team, teamRole: 'viewer' });
    const { token } = await owner.json('POST', `${url}/guest-links`, { role: 'viewer', days: 7 });
    const visitor = new Person('gast-runde');
    await visitor.json('POST', '/api/guest/join', { token, name: 'Gast', consent: true });
    const seen = await visitor.call('GET', url);
    check(seen.status === 200 && !seen.text.includes(mark) && (await owner.call('GET', url)).text.includes(`${mark}-TEAM`), 'Gast erfährt den Namen des Teams');
    const ofGuest = (await visitor.json('GET', `${url}/activity`)).items;
    check(ofGuest.length && ofGuest.every((i) => !i.userId), 'Verlauf nennt Gästen Kennungen');

    // Vorherige Retro: Kennung nie, die Tatsache nur mit Zugriff
    const prev = await ownBoard(owner, 'Vorherige Retro');
    const twin = (await owner.json('POST', '/api/boards', { name: 'Serie' })).id;
    await db.query('UPDATE boards SET prev_retro_id = $2 WHERE id = $1', [twin, prev.id]);
    await owner.json('POST', `/api/boards/${twin}/members`, { email: 'viewer@example.org', role: 'viewer', notify: false });
    const [seesNot, sees] = [(await pollClient(viewer, `/api/boards/${twin}`)).hello, (await pollClient(owner, `/api/boards/${twin}`)).hello];
    check(!JSON.stringify([seesNot, sees]).includes(prev.id) && seesNot.board.prevRetro === false && sees.board.prevRetro === true, 'Serie: Vorherige Retro verrät sich');
    for (const u of [`/api/boards/${twin}`, prev.url, url]) await owner.json('DELETE', u);
    await owner.json('DELETE', `/api/teams/${team}`);
  }

  /* ---- Team eines Boards: Name, Mitgliederzahl, Zusammenfassung ---- */
  {
    const mark = `MARKE-TEAMNAME-${Math.random().toString(36).slice(2, 8)}`;
    const [boss, inside, other, x1, x2] = [await person('team-besitz'), await person('team-intern'), await person('team-fremd'), await person('team-extern-1'), await person('team-extern-2')];
    const team = (await boss.json('POST', '/api/teams', { name: mark })).id;
    for (const [p, role] of [[inside, 'member'], [x1, 'external'], [x2, 'external']]) await db.query('INSERT INTO team_members (team_id, user_id, role) VALUES ($1, $2, $3)', [team, p.uid, role]);
    const { id, url } = await ownBoard(boss, 'Mit Team');
    await boss.json('PATCH', url, { teamId: team, teamRole: 'editor' });
    for (const p of [other, x1, x2]) await boss.json('POST', `${url}/members`, { email: p.email, role: 'editor', notify: false });
    await admin.json('PUT', '/api/admin/settings', { collab: { activityFeed: true }, smtp: { host: '127.0.0.1', port: 9, from: 'probe@example.org', pass: SECRET.token } });
    await boss.json('POST', `${url}/news`, { text: 'Neues im Teamboard' });
    const named = async (p) => {
      const out = [];
      for (const path of [url, '/api/boards', '/api/feed']) out.push((await p.call('GET', path)).text.includes(mark));
      return out.join();
    };
    check(await named(inside) === 'true,true,true' && await named(boss) === 'true,true,true', `Name des Teams: Gegenprobe → ${await named(inside)} / ${await named(boss)}`);
    check(await named(other) === 'false,false,false', `Name des Teams: Wer nicht dazugehört, erfährt ihn → ${await named(other)}`);
    const count = async (p) => Object.values(await p.json('GET', '/api/boards')).filter(Array.isArray).flat().find((b) => b.id === id)?.memberCount;
    check(await count(boss) === 3 && await count(inside) === 3 && await count(x1) === 2, `Mitgliederzahl zählt verborgene Externe mit → ${[await count(boss), await count(inside), await count(x1)]}`);
    const c = await pollClient(boss, url);
    await boss.json('POST', `${url}/ops`, { clientId: c.client, ops: [{ op: 'moderation', active: true }, { op: 'moderation', active: true, addFacilitator: inside.uid }, { op: 'moderation', active: true, addFacilitator: x1.uid }, { op: 'moderation', active: true, addFacilitator: other.uid }] });
    const sum = (p) => p.call('POST', `${url}/summary`, { lines: ['Ergebnis'], email: true, webhook: true }).then((r) => `${r.status}:${r.data?.mailed}:${r.data?.webhook}`);
    const told = [await sum(boss), await sum(inside), await sum(x1), await sum(other)].join(' ');
    check(/^200:[1-9]\d*:true 200:true:true 200:true:false 200:true:false$/.test(told), `Zusammenfassung: Anzahl und Kanal des Teams → ${told}`);
    // Wer das Board nur über seinen Link besucht hat, gehört nicht zu den Angeschriebenen
    const known = async () => (await boss.json('GET', `${url}/people`)).people.length, members = await known();
    await boss.json('PATCH', url, { linkAccess: 'view' });
    await pollClient(stranger, url);
    for (let i = 0; i < 50 && (await known()) === members; i++) await new Promise((r) => setTimeout(r, 50));
    const visited = await known(), after = await sum(boss);
    check(visited === members + 1 && after === told.split(' ')[0], `Zusammenfassung geht an Besuch über den Link → ${members}, ${visited}; ${told}, dann ${after}`);
    await admin.json('PUT', '/api/admin/settings', { collab: { activityFeed: false }, smtp: { host: '', from: '', pass: SECRET.token } });

    /* Mitgliedschaft entzogen, der Link erlaubt weiter das Bearbeiten: Was nur Mitglieder dürfen, geht nicht mehr */
    await boss.json('PATCH', url, { linkAccess: 'edit', teamId: null });
    const post = () => slow(BASE, other, 'POST', `${url}/news`, JSON.stringify({ text: 'Zu spät' }));
    const fine = post();
    fine.finish();
    check([200, 201].includes((await fine.done).status), 'Statusmeldung: Gegenprobe');
    const cut = post();
    await settle([cut], () => other.call('GET', '/api/auth/me'));
    check(!cut.res, 'Statusmeldung: Gegenprobe, wartet nicht auf den Körper');
    await boss.json('DELETE', `${url}/members/${other.uid}`);
    cut.finish();
    check((await cut.done).status === 403 && (await other.call('GET', url)).status === 200, `Statusmeldung ohne Mitgliedschaft angenommen → ${cut.res.status}`);
    await boss.json('DELETE', url);

    /* Annehmen einer Einladung sperrt in derselben Reihenfolge wie das Ändern der Mitglieder: Es wartet, bevor es die Einladung anfasst */
    await boss.json('POST', `/api/teams/${team}/invitations`, { email: other.email, role: 'member' });
    const lock = await db.pool.connect(), peek = await db.pool.connect();
    try {
      await lock.query('BEGIN');
      await lock.query('LOCK TABLE team_members IN SHARE ROW EXCLUSIVE MODE');
      const accept = other.call('POST', `/api/team-invitations/${team}/accept`);
      let waits = false;
      for (let i = 0; i < 40 && !waits; i++) {
        await sleep(50);
        waits = (await peek.query('SELECT count(*)::int AS n FROM pg_locks WHERE NOT granted')).rows[0].n > 0;
      }
      check(waits, 'Einladung annehmen: Gegenprobe, wartet nicht');
      const free = await peek.query('SELECT 1 FROM team_invitations WHERE team_id = $1 AND user_id = $2 FOR UPDATE NOWAIT', [team, other.uid]).then((r) => r.rowCount === 1, () => false);
      check(free, 'Einladung annehmen: hält die Einladung, während es auf die Mitglieder wartet');
      await lock.query('COMMIT');
      check((await accept).status === 200, 'Einladung annehmen: nach dem Warten');
    } finally {
      await lock.query('ROLLBACK').catch(() => {});
      lock.release();
      peek.release();
    }
    await boss.json('DELETE', `/api/teams/${team}`);
  }

  /* ---- Prüfungen zu Zurückgekehrtem, Verborgenes in der vorherigen Retro ---- */
  {
    const boss = await person('rueckkehr-besitz');
    const { id, url } = await ownBoard(boss, 'Rückkehr', [
      { id: 'f1', type: 'frame', x: 0, y: 0, w: 500, h: 500, title: 'Bereich', z: 1 },
      { id: 'n1', type: 'sticky', x: 50, y: 50, w: 100, h: 100, text: 'geprüft', z: 2 },
      { id: 'zu', type: 'frame', x: 1000, y: 0, w: 500, h: 500, title: 'Zu', concealed: true, z: 3 },
      { id: 'k1', type: 'card', x: 1050, y: 50, w: 200, h: 100, title: 'Verborgene Maßnahme', action: true, z: 4 },
      { id: 'k2', type: 'card', x: 600, y: 50, w: 200, h: 100, title: 'Offene Maßnahme', action: true, z: 5 },
    ]);
    await boss.json('POST', `${url}/members`, { email: 'editor@example.org', role: 'editor', notify: false });
    await boss.json('POST', `${url}/reviews`, { elementId: 'f1', reviewers: [people.ids.editor] });
    const version = (await boss.json('POST', `${url}/versions`, { label: 'Vorher' })).id;
    const send = async (...ops) => boss.json('POST', `${url}/ops`, { clientId: (await pollClient(boss, url)).client, ops });
    const sealed = async () => (await db.one(`SELECT restricted FROM reviews WHERE board_id = $1 AND element_id = 'f1'`, [id]))?.restricted;
    const noteSealed = async () => (await db.one(`SELECT restricted FROM slide_notes WHERE board_id = $1 AND element_id = 'f1'`, [id]))?.restricted;
    await boss.json('PUT', `${url}/slide-notes/f1`, { text: 'Notiz', rev: 0 });
    await send({ op: 'patch', id: 'f1', set: { concealed: true }, unset: [] });
    await send({ op: 'delete', id: 'f1' });
    for (let i = 0; i < 100 && !(await sealed()); i++) await sleep(100);
    check((await sealed()) === true && (await noteSealed()) === true, 'Prüfung und Notiz: Gegenprobe, verborgen gelöscht');
    await boss.json('POST', `${url}/versions/${version}/restore`, {});
    check((await noteSealed()) === false && (await editor.json('GET', `${url}/slide-notes`)).notes.some((n) => n.id === 'f1'), 'Sprechernotiz bleibt nach dem Wiederherstellen einer Version verborgen');
    check((await sealed()) === false && (await editor.json('GET', `${url}/reviews`)).reviews.some((r) => r.elementId === 'f1'), 'Prüfung bleibt nach dem Wiederherstellen einer Version verborgen');

    const twin = await ownBoard(boss, 'Serie', [{ id: 'zu', type: 'frame', x: 0, y: 0, w: 500, h: 500, title: 'Zu', concealed: true, z: 1 },
      { id: 'neu', type: 'card', x: 50, y: 50, w: 200, h: 100, title: 'Offene Maßnahme', action: true, fromAction: 'k2', z: 2 }]);
    await db.query('UPDATE boards SET prev_retro_id = $2 WHERE id = $1', [twin.id, id]);
    await boss.json('POST', `${twin.url}/members`, { email: 'editor@example.org', role: 'editor', notify: false });
    // Übernommen, aber verborgen: Der Browser erfährt, dass es die Karte gibt, sonst entstünde sie doppelt
    const unseen = async (p) => (await p.json('GET', `${twin.url}/previous-actions`)).actions.filter((a) => a.unseen).map((a) => a.id).join();
    check((await unseen(editor)) === 'k2' && (await unseen(boss)) === '', 'Vorherige Retro: verborgene übernommene Maßnahme');
    const mark = (p, el) => p.call('POST', `${twin.url}/previous-actions/${el}`, { done: true });
    const [shown, hidden, unknown, ofBoss] = [await mark(editor, 'k2'), await mark(editor, 'k1'), await mark(editor, 'gibtesnicht'), await mark(boss, 'k1')];
    check(shown.status === 200 && ofBoss.status === 200, `Vorherige Retro: Gegenprobe → ${shown.status} ${ofBoss.status}`);
    check(hidden.status === 404 && hidden.text === unknown.text, `Vorherige Retro: verborgene Maßnahme ist an der Antwort zu erkennen → ${hidden.status}`);
    for (const u of [twin.url, url]) await boss.json('DELETE', u);
  }
}

// Zuletzt: Danach sind alle lokalen Sitzungen außer denen der Administration beendet
async function accounts({ BASE, PASSWORD, Person, people, ownBoard, pollClient, allowed, admin, scimToken, login, check, auditEntry }) {
  const db = require('../lib/db'), settings = require('../lib/settings'), tokens = require('../lib/api-tokens');
  const bearer = { Authorization: `Bearer ${scimToken}`, 'Content-Type': 'application/scim+json' };
  const scim = (uid, active) => fetch(`${BASE}/scim/v2/Users/${uid}`, { method: 'PATCH', headers: bearer, body: JSON.stringify({ Operations: [{ op: 'replace', path: 'active', value: active }] }) });
  const make = async (name) => String((await admin.json('POST', '/api/admin/users', { name, email: `${name}@example.org`, password: PASSWORD, role: 'user' })).id);
  const state = async (uid) => Object.values(await db.one('SELECT status, disabled_by FROM users WHERE id = $1', [uid])).join();

  /* ---- Eine Sperre hebt nur auf, wer sie gesetzt hat ---- */
  const uid = await make('gesperrt-probe'), trail = [];
  const step = async (fn) => {
    await fn();
    trail.push(await state(uid));
  };
  await step(() => scim(uid, false));
  await step(() => scim(uid, true));
  await step(() => admin.json('PATCH', `/api/admin/users/${uid}`, { status: 'disabled' }));
  await step(() => scim(uid, true));
  await step(() => scim(uid, false));
  await step(() => scim(uid, true));
  await step(() => admin.json('PATCH', `/api/admin/users/${uid}`, { status: 'active' }));
  // Sperre der Benutzerverwaltung übernehmen: Danach hebt auch nur die Administration sie auf
  await step(() => scim(uid, false));
  await step(() => admin.json('PATCH', `/api/admin/users/${uid}`, { displayName: 'gesperrt-probe' }));
  await step(() => admin.json('PATCH', `/api/admin/users/${uid}`, { status: 'disabled' }));
  await step(() => scim(uid, true));
  await step(() => admin.json('PATCH', `/api/admin/users/${uid}`, { status: 'active' }));
  check(trail.join(' ') === 'disabled,scim active, disabled,admin disabled,admin disabled,admin disabled,admin active, disabled,scim disabled,scim disabled,admin disabled,admin active,', `SCIM und Sperren der Administration → ${trail.join(' ')}`);
  check(await auditEntry(admin, 'scim_user_enabled', () => true), 'SCIM: Entsperren fehlt im Protokoll');

  /* ---- Abgleich abgeschaltet, Zugriffstoken widerrufen: während der Körper noch unterwegs ist ---- */
  const change = JSON.stringify({ Operations: [{ op: 'replace', path: 'displayName', value: 'Zu spät' }] });
  const s = slow(BASE, null, 'PATCH', `/scim/v2/Users/${uid}`, change, bearer);
  await settle([s], () => admin.call('GET', '/api/auth/me'));
  check(!s.res, 'SCIM: Gegenprobe, wartet nicht auf den Körper');
  await admin.json('PUT', '/api/admin/settings', { scim: { enabled: false } });
  s.finish();
  check([401, 404].includes((await s.done).status) && (await db.one('SELECT display_name AS n FROM users WHERE id = $1', [uid])).n !== 'Zu spät', 'SCIM: nach dem Abschalten noch angenommen');
  await admin.json('PUT', '/api/admin/settings', { scim: { enabled: true } });
  const stray = slow(BASE, null, 'POST', '/scim/v2/Users', change, { ...bearer, Authorization: 'Bearer falsch' });
  check((await Promise.race([stray.done, sleep(4000)]))?.status === 401, 'SCIM: Körper vor der Prüfung des Tokens gelesen');
  stray.finish();

  await admin.json('PUT', '/api/admin/settings', { api: { enabled: true } });
  const key = await tokens.create(await db.one('SELECT * FROM users WHERE id = $1', [uid]), { name: 'spaet', scope: 'write' });
  const write = () => slow(BASE, null, 'POST', '/api/v1/boards', JSON.stringify({ name: 'Zu spät' }), { Authorization: `Bearer ${key.token}` });
  const fine = write();
  fine.finish();
  check((await fine.done).status === 201, 'Zugriffstoken: Gegenprobe');
  const cut = write();
  await settle([cut], () => admin.call('GET', '/api/auth/me'));
  check(!cut.res, 'Zugriffstoken: Gegenprobe, wartet nicht auf den Körper');
  await tokens.revoke(key.info.id);
  cut.finish();
  check((await cut.done).status === 401, 'Zugriffstoken: nach dem Widerruf noch angenommen');

  /* ---- Lokale Anmeldung nur noch für die Administration ---- */
  const local = await login(new Person('lokal'), 'gesperrt-probe@example.org');
  const long = async (id) => (await db.one(`INSERT INTO api_tokens (user_id, name, token_hash, prefix, scope, expires_at) VALUES ($1, 'lang', $2, 'vb', 'read', now() + interval '300 days') RETURNING id`, [id, crypto.randomBytes(32).toString('hex')])).id;
  const chief = (await db.one(`SELECT id FROM users WHERE email = 'admin@example.org'`)).id, both = [await long(uid), await long(chief)];
  const days = async () => (await db.query('SELECT ceil(extract(epoch FROM expires_at - now()) / 86400)::int AS d FROM api_tokens WHERE id = ANY($1::bigint[]) ORDER BY user_id = $2', [both, chief])).rows.map((r) => r.d).join();
  await tokens.capLocal({ sessions: true });
  check((await days()) === '300,300' && (await local.call('GET', '/api/auth/me')).status === 200, 'Lokale Anmeldung: Gegenprobe');
  await settings.update('auth', { localLogin: 'admins' });
  await tokens.capLocal({ sessions: true });
  const left = await db.one(`SELECT count(*)::int AS n FROM sessions WHERE user_id = $1`, [uid]);
  check((await days()) === `${tokens.MAX_DAYS_EXTERNAL},300` && left.n === 0 && (await admin.call('GET', '/api/auth/me')).status === 200, `Lokale Anmeldung abgeschaltet: Tokens ${await days()} Tage, ${left.n} Sitzungen`);
  await settings.update('auth', { localLogin: 'all' });
  await db.query('DELETE FROM api_tokens WHERE id = ANY($1::bigint[])', [both]);

  /* ---- Herabgestuft, während sich nur noch die Administration lokal anmeldet: Die Sitzung mit dem Kennwort endet ---- */
  const makeAdmin = async (name) => {
    const id = String((await admin.json('POST', '/api/admin/users', { name, email: `${name}@example.org`, password: PASSWORD, role: 'admin' })).id);
    return Object.assign(await login(new Person(name), `${name}@example.org`), { uid: id });
  };
  const former = await makeAdmin('herabgestuft');
  const signedIn = async () => (await db.one('SELECT count(*)::int AS n FROM sessions WHERE user_id = $1', [former.uid])).n;
  await admin.json('PUT', '/api/admin/settings', { oidc: { enabled: true, issuer: 'https://anmeldung.example', clientId: 'probe' }, auth: { localLogin: 'admins' } });
  check((await signedIn()) === 1, 'Herabstufen: Gegenprobe');
  await admin.json('PATCH', `/api/admin/users/${former.uid}`, { role: 'user' });
  check((await signedIn()) === 0 && (await former.call('GET', '/api/auth/me')).status === 401, 'Herabstufen: Sitzung mit lokalem Kennwort bleibt');
  await admin.json('PUT', '/api/admin/settings', { auth: { localLogin: 'all' }, oidc: { enabled: false } });

  /* ---- Zweiter Faktor für die Administration vorgeschrieben: Ohne ihn ruhen alle Vorrechte, das Eigene und das Einrichten nicht ---- */
  const totp = require('../lib/totp');
  const enrol = async (p) => {
    const { secret } = await p.json('POST', '/api/auth/2fa/setup', { password: PASSWORD });
    await p.json('POST', '/api/auth/2fa/enable', { code: totp.hotp(secret, Math.floor(Date.now() / 30000)) });
  };
  const holder = Object.assign(await login(new Person('faktor-besitz'), (await make('faktor-besitz')) && 'faktor-besitz@example.org'));
  const rest = await makeAdmin('ohne-faktor');
  const foreign = await ownBoard(holder, 'Fremdes Board'), own = await ownBoard(rest, 'Eigenes Board');
  const crew = (await holder.json('POST', '/api/teams', { name: 'Fremdes Team' })).id, room = (await holder.json('POST', '/api/workspaces', { name: 'Fremder Bereich' })).id;
  const mine = await tokens.create(await db.one('SELECT * FROM users WHERE id = $1', [rest.uid]), { name: 'ohne-faktor', scope: 'write' });
  const viaToken = (id) => fetch(`${BASE}/api/v1/boards/${id}`, { headers: { Authorization: `Bearer ${mine.token}` } }).then((r) => r.status);
  const privileges = async () => [(await rest.call('GET', foreign.url)).status, (await rest.call('PATCH', foreign.url, { name: 'Fremdes Board' })).status, (await rest.call('GET', `/api/teams/${crew}`)).status,
    (await rest.call('PATCH', `/api/teams/${crew}`, { name: 'Fremdes Team' })).status, (await rest.call('GET', `/api/workspaces/${room}`)).status, await viaToken(foreign.id), (await rest.call('GET', '/api/admin/users')).status];
  check((await privileges()).every((x) => x === 200), `Zweiter Faktor: Gegenprobe → ${await privileges()}`);
  const watching = await pollClient(rest, foreign.url);
  await enrol(admin);
  await admin.json('PUT', '/api/admin/settings', { security: { requireMfaAdmins: true } });
  check((await watching.next()).includes('"reload"'), 'Zweiter Faktor: offene Verbindung behält die Vorrechte');
  const without = await privileges();
  check(without.every(allowed), `Zweiter Faktor: Vorrechte gelten ohne ihn → ${without}`);
  // Dieselbe Regel in Abfragen: Mehrere Verknüpfungen gelten nur als stark, wenn keine schwache dabei ist
  const adminRights = require('../lib/admin-rights'), linked = [];
  const outside = (await db.one(`INSERT INTO users (username, email, display_name, password_hash, role, status, color) VALUES ('Extern', 'extern-faktor@example.org', 'Extern', $1, 'admin', 'active', '#4262ff') RETURNING id`, [adminRights.EXTERNAL_HASH])).id;
  for (const provider of [null, 'saml', 'oidc', 'ldap']) {
    if (provider) await db.query('INSERT INTO user_identities (provider, external_id, user_id) VALUES ($1, $2, $3)', [provider, `faktor-${provider}`, outside]);
    linked.push((await db.one(`SELECT ${adminRights.admin('u')} AS ok FROM users u WHERE u.id = $1`, [outside])).ok);
  }
  check(linked.join() === 'false,true,true,false', `Zweiter Faktor: externe Konten in Abfragen → ${linked}`);
  await db.query('DELETE FROM users WHERE id = $1', [outside]);
  const me = await rest.json('GET', '/api/auth/me');
  check((await rest.call('GET', own.url)).status === 200 && (await viaToken(own.id)) === 200 && me.adminResting === true && me.mfaRequired === true, 'Zweiter Faktor: Eigenes geht ohne ihn nicht mehr');
  await enrol(rest);
  check((await privileges()).every((x) => x === 200) && (await rest.json('GET', '/api/auth/me')).adminResting === false, `Zweiter Faktor: nach dem Einrichten → ${await privileges()}`);
  await admin.json('PUT', '/api/admin/settings', { security: { requireMfaAdmins: false } });
  await admin.json('POST', '/api/auth/2fa/disable', { password: PASSWORD }); // spätere Fälle melden sich wieder nur mit dem Kennwort an
}

module.exports = { inMemory, live, accounts };
