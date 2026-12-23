'use strict';
// Prüft Board-Operationen auf einem Board im Speicher, ohne Datenbank: Umfang der Verteilung, Kartenfelder, gesperrte Ebenen,
// Ticket-Abgleich und Gruppenarbeit. Aufruf: npm run test:ops
process.env.LOG_LEVEL = process.env.LOG_LEVEL || 'silent';
const assert = require('assert');
const db = require('../lib/db');
db.query = async () => ({ rows: [], rowCount: 0 });
db.one = async () => null;
const boards = require('../lib/boards');
const activity = require('../lib/activity');
const trackers = require('../lib/trackers');

let n = 0;
function board(elements, session = {}) {
  const id = 'b' + ++n;
  const b = {
    id, name: 'Versuch', ownerId: 1, linkAccess: null, archived: false, prevRetroId: null, session: { timer: null, voting: null, ...session }, createdAt: new Date(), updatedAt: new Date(),
    elements: new Map(elements.map((e) => [e.id, e])), owners: new Map(), dirty: new Set(), deleted: new Set(), trash: new Map(), metaDirty: false, timer: 1 /* kein Speichern */, flushing: false,
    epoch: 'x', opSeq: Date.now(), anonDeleted: new Set(), presenterBeat: Date.now(), tableSeen: new Set(), seq: 0, savedSeq: 0, saveFailed: false, lastActive: Date.now(), lastVersionAt: Date.now(),
  };
  boards.cache.set(id, b);
  return b;
}
function person(b, uid, role) {
  const clientId = 'c' + uid;
  const res = { poll: true, bytes: 0, got: [], push(msg, len) {
    this.bytes += len;
    this.got.push(...(msg.ops || []));
  }, end() {} };
  const c = { res, user: { name: 'P' + uid, color: '#000', clientId, userId: uid }, role, uid: String(uid), sid: 's' };
  if (!boards.rooms.has(b.id)) boards.rooms.set(b.id, new Map());
  boards.rooms.get(b.id).set(clientId, c);
  return c;
}
const card = (id, o = {}) => ({ id, type: 'card', x: 0, y: 0, w: 250, h: 150, title: id, z: 1, author: '', ...o });
const frame = (id, x, o = {}) => ({ id, type: 'frame', x, y: 0, w: 400, h: 300, title: id, z: 0, ...o });
const send = (b, who, ...ops) => boards.applyOps(b, boards.expandPatches(b, ops), who);
const LOCKED = { layers: [{ id: 'l_fest', name: 'Fest', locked: true }, { id: 'l_frei', name: 'Frei', locked: false }] };
const unlock = (b) => (b.session.layers = b.session.layers.map((l) => ({ ...l, locked: false })));
const field = (id, type = 'text', o = {}) => ({ id, name: id, type, show: true, ...o });

(async () => {
  /* ---- Umfang: je Paket und Art nur einmal der Endstand ---- */
  {
    const cardFields = Array.from({ length: 20 }, (_, i) => field('cf_f' + String(i).padStart(4, '0'), 'select', { options: Array.from({ length: 50 }, (_, k) => ('Wert' + k).padEnd(60, 'x')) }));
    const b = board([card('c1')], { cardFields });
    const ed = person(b, 2, 'editor'), viewer = person(b, 3, 'viewer');
    const once = JSON.stringify(cardFields).length;
    const move = (k) => Array.from({ length: k }, (_, i) => ({ op: 'cardFields', action: 'move', id: 'cf_f0000', to: (i + 1) % 2 }));
    for (const k of [1000, 5000]) {
      viewer.res.bytes = 0;
      viewer.res.got = [];
      const reply = send(b, ed, ...move(k));
      console.log(`${k} Feldoperationen: ${viewer.res.bytes} Byte je Empfänger, Antwort ${JSON.stringify(reply).length} Byte`);
      assert.strictEqual(viewer.res.got.filter((o) => o.op === 'cardFields').length, 1, 'der Zustand geht einmal je Paket hinaus');
      assert.ok(viewer.res.bytes < once * 1.2 && JSON.stringify(reply).length < once * 1.2, 'Verteilung und Antwort bleiben klein');
      assert.strictEqual(reply.blocked, 'tooMany', 'zu viele Operationen werden abgelehnt');
      assert.deepStrictEqual(viewer.res.got.at(-1).cardFields, b.session.cardFields, 'verteilt ist der Endstand');
      assert.deepStrictEqual(reply.session[0].cardFields, b.session.cardFields, 'zurückgegeben ist der Endstand');
    }
    // Abgelehnt: auch die Antwort trägt ihn nur einmal
    b.session.moderation = { active: true, by: 'O', byId: '1', facilitators: ['1'], editLock: true, reserveTools: true };
    const refused = send(b, ed, ...move(150));
    assert.ok(refused.blocked === 'editLock' && refused.session.length === 1 && JSON.stringify(refused).length < once * 1.2, 'Ablehnungen bleiben klein');
    b.session.moderation = null;
    // Dieselbe Regel für die übrigen Sitzungsoperationen
    const topics = Array.from({ length: 100 }, () => ({ id: 'c1', title: 'T'.repeat(120), votes: 0 }));
    viewer.res.got = [];
    const old = send(b, ed, { op: 'discussion', action: 'start', topics }, ...Array.from({ length: 150 }, (_, i) => ({ op: 'discussion', action: 'goto', index: i % 100 })), { op: 'timer', timer: { a: 1 } }, { op: 'timer', timer: { a: 2 } });
    assert.ok(!old.blocked, 'im Rahmen');
    assert.deepStrictEqual(viewer.res.got.map((o) => o.op).sort(), ['discussion', 'timer'], 'Besprechung und Timer je einmal');
    assert.strictEqual(viewer.res.got.find((o) => o.op === 'timer').timer.a, 2, 'letzter Timer gilt');
    // Daumen: Viele Stimmen einer Anfrage, eine Verteilung
    send(b, ed, { op: 'discussion', action: 'roman', open: true });
    viewer.res.got = [];
    const changed = new Set();
    for (let i = 0; i < 50; i++) boards.applyRomanVote(b, { op: 'romanVote', value: i % 2 ? 'up' : 'down' }, { id: 3 }, changed);
    boards.applyReaction(b, { op: 'react', id: 'c1', emoji: '👍' }, { id: 3, display_name: 'P3' }, 'viewer', changed);
    boards.sendLight(b, changed);
    assert.deepStrictEqual(viewer.res.got.map((o) => o.op), ['discussion', 'upsert'], 'Stimmen und Reaktionen einmal je Anfrage');
    assert.strictEqual(viewer.res.got[0].discussion.roman.votes[3], 'up');
  }

  /* ---- Kartenfelder ---- */
  {
    // Zwei Personen ändern Verschiedenes am selben Feld; Gelöschtes kommt durch eine späte Änderung nicht zurück
    const b = board([card('c1', { cf_text: 'alt', cf_zahl: '5' })], { cardFields: [field('cf_text'), field('cf_zahl', 'number')], ...LOCKED });
    const ed = person(b, 2, 'editor');
    send(b, ed, { op: 'cardFields', action: 'set', item: { id: 'cf_text', name: 'Neu' } });
    send(b, ed, { op: 'cardFields', action: 'set', item: { id: 'cf_text', show: false } });
    assert.deepStrictEqual(b.session.cardFields[0], { id: 'cf_text', name: 'Neu', type: 'text', show: false });
    send(b, ed, { op: 'layers', action: 'set', item: { id: 'l_weg', name: 'Zurück' } });
    assert.strictEqual(b.session.layers.length, 2, 'gelöschte Ebene bleibt gelöscht');
    // Falscher Typ: bisheriger Wert bleibt, der Absender erfährt ihn
    const reply = send(b, ed, { op: 'patch', id: 'c1', set: { cf_text: { a: 1 }, cf_zahl: 12 } });
    assert.deepStrictEqual([b.elements.get('c1').cf_text, b.elements.get('c1').cf_zahl], ['alt', '5']);
    assert.strictEqual(reply.revert[0].el.cf_text, 'alt');
    send(b, ed, { op: 'patch', id: 'c1', set: {}, unset: ['cf_text'] });
    assert.strictEqual(b.elements.get('c1').cf_text, undefined, 'Entfernen geht weiter');
  }
  // Feld löschen: Geschütztes auf dem Board, mit und ohne Wert – die Ablehnung darf keinen Unterschied machen
  for (const [what, els, session] of [
    ['Moderation', [card('c1')], { moderation: { active: true, by: 'O', byId: '1', facilitators: ['1'], editLock: false, reserveTools: false } }],
    ['modLock', [card('c1', { modLock: true })], {}], ['verborgen', [frame('f1', 0, { concealed: true }), card('c1', { x: 20, y: 20 })], {}],
    ['privat', [card('c1', { priv: '9', privName: 'X' })], {}], ['gesperrte Ebene', [card('c1', { layer: 'l_fest' })], LOCKED],
  ]) {
    const replies = [];
    for (const value of [{ cf_text: 'GEHEIM' }, {}]) {
      const b = board(els.map((e) => (e.id === 'c1' ? { ...e, ...value } : e)), { ...session, cardFields: [field('cf_text')] });
      const ed = person(b, 2, 'editor'), owner = person(b, 1, 'owner');
      const reply = send(b, ed, { op: 'cardFields', action: 'remove', id: 'cf_text' });
      assert.strictEqual(b.session.cardFields.length, 1, `Feld gelöscht trotz: ${what}`);
      assert.strictEqual(b.elements.get('c1').cf_text, value.cf_text, `Wert gelöscht trotz: ${what}`);
      delete reply.seq;
      replies.push(JSON.stringify(reply));
      const seen = [];
      const record = activity.record;
      activity.record = (...a) => seen.push(a);
      send(b, owner, { op: 'cardFields', action: 'remove', id: 'cf_text' });
      activity.record = record;
      assert.ok(!b.session.cardFields.length && b.elements.get('c1').cf_text === undefined, `Besitzer löscht nicht: ${what}`);
      assert.ok(seen.length === 1 && seen[0][2] === 'fieldRemoved' && !JSON.stringify(seen).includes('GEHEIM'), 'Verlauf ohne Werte');
    }
    assert.strictEqual(replies[0], replies[1], `Ablehnung verrät Werte: ${what}`);
  }

  /* ---- Gesperrte Ebene ---- */
  {
    const table = { id: 't1', type: 'table', x: 0, y: 0, w: 200, h: 100, rows: 1, cols: 1, cells: [['alt']], z: 1, layer: 'l_fest' };
    const link = { id: 'k1', type: 'connector', from: { id: 'x1' }, to: { id: 'y1' }, z: 2, layer: 'l_fest' };
    const make = (o = {}) => board([card('x1', o), card('y1', { layer: 'l_fest' }), link, table], LOCKED);
    let b = make(), ed = person(b, 2, 'editor');
    for (const op of [{ op: 'tpatch', id: 't1', cells: [[0, 0, 'neu']] }, { op: 'tstruct', id: 't1', action: 'insertRows', at: 0, count: 1 }, { op: 'delete', id: 'k1' }]) assert.strictEqual(send(b, ed, op).blocked, 'layerLock', op.op);
    assert.deepStrictEqual(b.elements.get('t1'), table);
    // Verbinder: nur mit seinem Element, nicht mit einem, das im selben Paket zurückkommt oder das gar nicht gelöscht werden darf
    const x1 = b.elements.get('x1');
    assert.strictEqual(send(b, ed, { op: 'delete', id: 'k1' }, { op: 'delete', id: 'x1' }, { op: 'upsert', el: x1 }).blocked, 'layerLock');
    assert.ok(b.elements.has('k1') && b.elements.has('x1'), 'Umweg über Löschen und Neuanlegen');
    b = make({ priv: '9' });
    ed = person(b, 2, 'editor');
    send(b, ed, { op: 'delete', id: 'k1' }, { op: 'delete', id: 'x1' });
    assert.ok(b.elements.has('k1') && b.elements.has('x1'), 'Umweg über ein Element, das nicht gelöscht werden darf');
    for (const ids of [['k1', 'x1'], ['x1', 'k1']]) {
      b = make();
      ed = person(b, 2, 'editor');
      const reply = send(b, ed, ...ids.map((id) => ({ op: 'delete', id })));
      assert.ok(!reply.blocked && !b.elements.has('k1') && !b.elements.has('x1'), 'Verbinder geht mit seinem Element');
    }
    // Gast mit Beiträgen
    b = board([{ id: 'n1', type: 'sticky', x: 0, y: 0, w: 100, h: 100, text: 'meins', z: 1, author: '', layer: 'l_fest' }], LOCKED);
    b.owners.set('n1', '7');
    const guest = { ...person(b, 7, 'contributor'), noteLimit: 20 };
    assert.ok(send(b, guest, { op: 'patch', id: 'n1', set: { text: 'neu' } }).blocked && send(b, guest, { op: 'delete', id: 'n1' }).blocked);
    assert.strictEqual(b.elements.get('n1')?.text, 'meins', 'Gast ändert eigene Notiz auf gesperrter Ebene');
    unlock(b);
    send(b, guest, { op: 'patch', id: 'n1', set: { text: 'neu' } });
    assert.strictEqual(b.elements.get('n1').text, 'neu', 'Gegenprobe: entsperrt geht es');
  }

  /* ---- Ticket-Abgleich ---- */
  {
    const conn = { id: '1', kind: 'jira', base_url: 'https://tickets.example', username: 'x', secret: '', connection_id: '1', approved: true, query: 'q', project: 'T' };
    const base = { title: 'alt', status: 'Offen' };
    const ext = (id) => ({ c: '1', id, updated: 'a', hash: trackers.fingerprint(base) });
    const b = board([card('t1', { ...base, layer: 'l_fest', ext: ext('T-1') }), card('t2', { ...base, title: 'lokal', layer: 'l_fest', ext: ext('T-2') }), card('t3', { ...base, ext: ext('T-3') })], LOCKED);
    const stands = { 'T-1': ['fern', 'b'], 'T-2': ['alt', 'a'], 'T-3': ['fern', 'b'] };
    const pushed = [];
    let note = '';
    db.one = async (sql) => (/board_trackers/.test(sql) ? conn : null);
    db.query = async (sql, p) => {
      if (/last_error = \$2/.test(sql)) note = p[1];
      return { rows: [], rowCount: 0 };
    };
    const real = global.fetch;
    global.fetch = async (url, o) => {
      if (o.method === 'PUT') {
        pushed.push(url.split('/').at(-1));
        return { status: 204, ok: true };
      }
      return { status: 200, ok: true, json: async () => ({ total: 3, issues: Object.entries(stands).map(([key, [summary, updated]]) => ({ key, fields: { summary, updated, status: { name: 'Offen' } } })) }) };
    };
    const title = (id) => b.elements.get(id).title;
    for (let i = 0; i < 2; i++) await trackers.sync(b.id);
    assert.deepStrictEqual([title('t1'), title('t2'), title('t3'), pushed.length], ['alt', 'lokal', 'fern', 0], 'gesperrte Karten bleiben, die übrigen laufen weiter');
    assert.ok(note.includes('gesperrten Ebenen'), 'Hinweis auf ausgelassene Karten');
    // Während des Abgleichs gesperrt: Auch dann gilt der Stand auf dem Board
    boards.setElements(b, [{ ...b.elements.get('t1'), title: 'spät' }]);
    assert.strictEqual(title('t1'), 'alt');
    unlock(b);
    await trackers.sync(b.id);
    assert.deepStrictEqual([title('t1'), title('t2'), pushed.join(), note], ['fern', 'lokal', 'T-2', ''], 'nach dem Entsperren kommt beides nach');
    global.fetch = real;
    db.one = async () => null;
  }

  /* ---- Gruppenarbeit ---- */
  {
    const b = board([frame('f1', 0), frame('f2', 900)]);
    const starter = person(b, 2, 'editor'), other = person(b, 4, 'editor'), viewer = person(b, 5, 'viewer');
    send(b, starter, { op: 'breakout', action: 'start', frames: ['f1', 'f2'] });
    assert.strictEqual(send(b, other, { op: 'breakout', action: 'stop' }).blocked, 'breakoutLead', 'Gegenprobe: Die startende Person leitet');
    viewer.res.got = [];
    send(b, starter, ...Array.from({ length: 150 }, (_, i) => ({ op: 'breakout', action: 'hold', hold: i % 2 === 0 })));
    assert.strictEqual(viewer.res.got.length, 1, 'eine Verteilung je Paket');
    // Herabgestuft, aber noch verbunden: leitet nicht mehr und sieht nur noch sich selbst
    starter.role = 'viewer';
    const own = boards.serialize(b, '2', false, 'viewer').session.breakout;
    assert.ok(own && !own.assign && !own.byId, 'herabgestufte Person sieht fremde Zuteilungen');
    assert.ok(!send(b, other, { op: 'breakout', action: 'stop' }).blocked && !b.session.breakout, 'andere Bearbeitende können beenden');
    // Von selbst: erst nach einer Minute ohne Leitung
    starter.role = 'editor';
    send(b, starter, { op: 'breakout', action: 'start', frames: ['f1'] });
    boards.endLonelyBreakouts(1000);
    boards.endLonelyBreakouts(99000);
    assert.ok(b.session.breakout, 'mit Leitung läuft sie weiter');
    boards.rooms.get(b.id).delete('c2');
    boards.endLonelyBreakouts(100000);
    boards.endLonelyBreakouts(159000);
    assert.ok(b.session.breakout, 'noch keine Minute');
    viewer.res.got = [];
    boards.endLonelyBreakouts(160000);
    assert.ok(!b.session.breakout && viewer.res.got.some((o) => o.op === 'breakout' && o.breakout === null), 'endet nach einer Minute ohne Leitung für alle');
  }
  /* ---- Aktivitäten: Quiz, Wortwolke, Skala, Rangfolge, Matrix ---- */
  {
    const b = board([]);
    const lead = person(b, 1, 'owner'), ed = person(b, 2, 'editor'), viewer = person(b, 3, 'viewer');
    const start = (o) => send(b, lead, { op: 'poll', action: 'start', question: 'Frage', ...o });
    const vote = (uid, ...values) => {
      const changed = new Set();
      for (const value of values) boards.applyPollVote(b, { op: 'pollVote', value }, { id: uid }, changed);
      boards.sendLight(b, changed);
    };
    const close = () => {
      send(b, lead, { op: 'poll', action: 'close' });
      return b.session.poll.results;
    };
    const saved = [];
    db.query = async (sql, p) => {
      if (/INSERT INTO board_polls/.test(sql)) saved.push(JSON.parse(p[3]));
      return { rows: [], rowCount: 0 };
    };

    // Quiz: Die Lösung verlässt den Server erst mit dem Auflösen, auch nicht an die startende Person
    for (const c of [lead, ed, viewer]) c.res.got = [];
    const reply = start({ kind: 'quiz', options: ['', 'Eins', ' ', 'Zwei', 'Drei'], correct: 3 });
    assert.deepStrictEqual([b.session.poll.options, b.session.poll.correct], [['Eins', 'Zwei', 'Drei'], 1], 'leere Zeilen verschieben die Lösung nicht');
    vote(2, '0');
    vote(3, 1);
    const seenBefore = JSON.stringify([reply, lead.res.got, ed.res.got, viewer.res.got, ...['1', '2', '3'].map((u) => boards.serialize(b, u, false, u === '1' ? 'owner' : 'viewer').session), send(b, viewer, { op: 'poll', action: 'close' })]);
    assert.ok(!seenBefore.includes('correct') && !seenBefore.includes('"votes"'), 'Lösung oder Stimmen vor dem Auflösen');
    assert.ok(!b.session.poll.closed, 'Betrachter löst nicht auf');
    assert.deepStrictEqual([boards.serialize(b, '2', false, 'editor').session.poll.mine, boards.serialize(b, '1', false, 'owner').session.poll.mine], ['0', null]);
    viewer.res.got = [];
    assert.deepStrictEqual(close().counts, { 0: 1, 1: 1 });
    const shown = viewer.res.got.at(-1).poll;
    assert.ok(shown.correct === 1 && shown.participants === 2 && shown.mine === null && !('votes' in shown), 'nach dem Auflösen: Lösung und Anzahl, keine Einzelstimmen');
    assert.deepStrictEqual([saved.at(-1).correct, saved.at(-1).options.length], [1, 3]);
    vote(2, '1');
    assert.deepStrictEqual(b.session.poll.votes, {}, 'nach dem Auflösen zählt nichts mehr');
    for (const correct of [undefined, -1, 0, 9, '1', NaN]) {
      const before = b.session.poll;
      start({ kind: 'quiz', options: ['', 'Eins', 'Zwei'], correct });
      assert.strictEqual(b.session.poll, before, `Quiz ohne gültige Lösung: ${correct}`);
    }

    // Wortwolke: Grenzen, Schreibweisen, gefährliche Namen, Reihenfolge ohne Bezug zur Person
    start({ kind: 'words', perPerson: 99 });
    assert.strictEqual(b.session.poll.perPerson, 3);
    vote(9, ['Zebra', 'zebra', ' ', 'x'.repeat(500), 'Vier', 'Fünf']);
    assert.deepStrictEqual(b.session.poll.votes[9], ['Zebra', 'x'.repeat(30)], 'höchstens drei Begriffe, doppelte einmal');
    vote(2, ['__proto__', 'ZEBRA', 'constructor']);
    vote(3, ['Apfel', '\u202eabc\u0000d', { a: 1 }]);
    vote(4, 'kein Array', { 0: 'x' }, 5);
    assert.ok(!(4 in b.session.poll.votes));
    vote(5, ['weg'], []);
    assert.ok(!(5 in b.session.poll.votes), 'leere Eingabe nimmt zurück');
    assert.ok(!JSON.stringify(viewer.res.got).includes('Zebra'), 'fremde Begriffe vor dem Auflösen');
    const cloud = close();
    assert.deepStrictEqual(cloud.words.map((w) => `${w.w}:${w.n}`), ['ZEBRA:2', 'Apfel:1', '__proto__:1', 'abc d:1', 'constructor:1', 'x'.repeat(30) + ':1']);
    start({ kind: 'words', perPerson: 5 });
    for (let u = 0; u < 100; u++) vote(100 + u, Array.from({ length: 5 }, (_, i) => `w${u}-${i}`));
    assert.ok(close().words.length === 60 && b.session.poll.results.different === 500, 'Ergebnis bleibt begrenzt');

    // Halbe Zeichen lehnt die Datenbank ab, unsichtbare täuschen verschiedene Begriffe vor
    start({ kind: 'words', perPerson: 5 });
    vote(2, ['\ud800abc', 'a\u200bb', 'ab', '\u200b', '\u200d', '👩\u200d💻', 'y'.repeat(29) + '😀']);
    assert.deepStrictEqual(b.session.poll.votes[2], ['abc', 'ab', '👩\u200d💻', 'y'.repeat(29) + '😀']);
    assert.ok(b.session.poll.votes[2].every((w) => w.isWellFormed()));
    // Dieselbe Stimme noch einmal: weder speichern noch verteilen
    const sent = viewer.res.got.length;
    b.metaDirty = false;
    vote(2, [...b.session.poll.votes[2]]);
    vote(3, null);
    assert.ok(!b.metaDirty && viewer.res.got.length === sent, 'unveränderte Stimme');
    // Objekte mit eigenem toString lösen keinen Fehler aus
    start({ kind: 'custom', question: { toString: 1 }, options: [{ toString: 1 }, 'A', 'B'] });
    assert.deepStrictEqual([b.session.poll.question, b.session.poll.options], ['', ['A', 'B']]);
    start({ kind: 'health', items: ['T'] });
    vote(2, { i0: { toString: 1 } }, { i0: 2 });
    assert.deepStrictEqual(b.session.poll.votes[2], { i0: '2' });

    // Skala, Rangfolge, Matrix
    start({ kind: 'scale', min: 0, max: 1e9, low: 'l'.repeat(999), high: { a: 1 } });
    assert.deepStrictEqual([b.session.poll.min, b.session.poll.max, b.session.poll.low.length, b.session.poll.high], [0, 5, 40, '']);
    vote(2, 6, -1, '2.5', 'x', [3], { toString: 1 });
    assert.deepStrictEqual(b.session.poll.votes, {});
    vote(2, 0);
    vote(3, '5');
    assert.deepStrictEqual(close().counts, { 0: 1, 5: 1 });
    start({ kind: 'rank', options: ['A', 'B', 'C'] });
    vote(2, [0, 1], [0, 1, 1], [0, 1, 3], [0, 1, '2'], 'abc', { length: 3 });
    assert.deepStrictEqual(b.session.poll.votes, {}, 'nur vollständige Reihenfolgen');
    vote(2, [0, 1, 2]);
    vote(3, [2, 0, 1]);
    assert.deepStrictEqual(close().places, [1.5, 2.5, 2]);
    start({ kind: 'matrix', options: ['A', 'B', 'C'], x: ['wenig', 'viel'], y: 'xy' });
    vote(2, [[11, 0]], [[0.5, 0]], [[1, 2, 3]], [null, null, null, [1, 1]], 'x');
    assert.deepStrictEqual(b.session.poll.votes, {});
    vote(2, [[0, 10], null]);
    vote(3, [[5, 5], [1, 2]]);
    assert.deepStrictEqual(close().points, [[2.5, 7.5, 2], [1, 2, 1], null]);
    for (const o of [{ kind: 'rank', options: ['A'] }, { kind: 'rank', options: 'AB' }, { kind: 'matrix', options: [] }, { kind: 'quiz' }]) {
      const before = b.session.poll;
      start(o);
      assert.strictEqual(b.session.poll, before, 'unbrauchbare Angaben starten nichts');
    }
    // Umfang: viele Stimmen einer Anfrage, eine Verteilung; der laufende Zustand bleibt klein, egal wie viele abgestimmt haben
    start({ kind: 'words', perPerson: 5 });
    for (let u = 0; u < 300; u++) vote(1000 + u, Array.from({ length: 5 }, (_, i) => `${u}`.padEnd(28, 'x') + i));
    viewer.res.got = [];
    viewer.res.bytes = 0;
    vote(3, ...Array.from({ length: 50 }, (_, i) => ['w' + i]));
    assert.ok(viewer.res.got.length === 1 && viewer.res.bytes < 1000, `eine kleine Verteilung je Anfrage: ${viewer.res.bytes}`);
    // Archiviert: weder starten noch abstimmen
    b.archived = true;
    vote(77, ['spät']);
    assert.ok(!(77 in b.session.poll.votes) && start({ kind: 'words' }).blocked === 'archived');
    db.query = async () => ({ rows: [], rowCount: 0 });
  }

  /* ---- Ausrichtung ---- */
  {
    const { sanitizeElement } = require('../lib/sanitize');
    const el = (o) => sanitizeElement({ id: 'x', type: 'shape', shape: 'rect', x: 0, y: 0, w: 1, h: 1, ...o });
    assert.ok(!('align' in el({ align: '__proto__' })) && !('valign' in el({ valign: 'constructor' })) && el({ align: 'right' }).align === 'right' && el({ valign: 'bottom' }).valign === 'bottom');
  }

  /* ---- Feldtypen der Spalten ---- */
  {
    const tab = () => ({ id: 't1', type: 'table', x: 0, y: 0, w: 300, h: 100, rows: 2, cols: 3, cells: [['a', 'b', 'c'], ['1', '2', '3']], styles: [], z: 1 });
    const b = board([tab()]);
    const ed = person(b, 2, 'editor'), viewer = person(b, 3, 'viewer');
    const long = { t: 'select', opts: Array.from({ length: 30 }, (_, i) => ({ n: `${i}`.padEnd(60, 'x'), c: 'red' })) };
    send(b, ed, { op: 'tpatch', id: 't1', defs: [[1, long]] });
    assert.strictEqual(b.elements.get('t1').colDefs[1].opts.length, 30);
    send(b, ed, { op: 'tstruct', id: 't1', action: 'insertCols', at: 0, count: 1, size: 50 });
    assert.deepStrictEqual(b.elements.get('t1').colDefs.map((d) => d?.t), [undefined, undefined, 'select', undefined], 'Typ wandert mit');
    // Kein Verstärkungshebel: viele kurze Verweise auf eine lange Angabe
    viewer.res.got = [];
    viewer.res.bytes = 0;
    send(b, ed, { op: 'tpatch', id: 't1', defs: Array.from({ length: 1000 }, () => [2, long]) });
    assert.ok(viewer.res.bytes > 1000 && viewer.res.bytes < 6000, `Angabe nur einmal verteilt: ${viewer.res.bytes}`);
    send(b, ed, { op: 'tpatch', id: 't1', defs: 'abc' }, { op: 'tpatch', id: 't1', defs: [[2, { t: '__proto__' }]] });
    assert.ok(!('colDefs' in b.elements.get('t1')) && b.elements.get('t1').cells[1][1] === '1', 'Unbekanntes entfernt nur den Typ, nie den Inhalt');
  }

  /* ---- Einbettungen: Nur Genanntes und Sichtbares geht hinaus ---- */
  {
    const embeds = require('../lib/embeds');
    const SECRET = 'GEHEIM-';
    const note = (id, x, o = {}) => ({ id, type: 'sticky', x, y: 10, w: 20, h: 20, text: id, z: 1, author: SECRET + 'autor', ...o });
    const fr = (id, x, o = {}) => ({ id, type: 'frame', x, y: 0, w: 100, h: 100, title: 'T-' + id, z: 0, ...o });
    const line = (id, from, to, o = {}) => ({ id, type: 'connector', from, to, z: 1, ...o });
    const b = board([
      fr('offen', 0), fr('zu', 200, { concealed: true, title: SECRET + 'rahmen' }), fr('privat', 400, { priv: '2', privName: SECRET + 'p' }),
      note('n1', 10, { link: 'mailto:' + SECRET + '@example.org', runs: [{ s: 0, e: 1, l: 'mailto:' + SECRET }], reactions: { '👍': { 2: SECRET + 'name' } }, linkTo: 'n2', notes: SECRET, modLock: true, [SECRET]: 1 }),
      note('n2', 210, { text: SECRET + 'verborgen' }), note('n3', 600, { text: SECRET + 'privat', priv: '2' }), note('draussen', 700), note('eigenes', 60, { type: 'shape', shape: 'cu-abcdef-1' }),
      { id: 'k', type: 'comment', x: 10, y: 10, thread: [{ author: SECRET, text: SECRET }] },
      { id: 'c', type: 'card', x: 30, y: 30, w: 20, h: 20, title: 'Karte', assignee: SECRET + 'person', assigneeId: '2', coAssignees: [{ name: SECRET + 'zwei' }], cf_abcd: SECRET + 'feld', ext: { id: SECRET } },
      { id: 'd', type: 'file', x: 30, y: 30, w: 20, h: 20, name: 'Plan.pdf', fileId: SECRET + '12345678', preview: true },
      { id: 't', type: 'table', x: 0, y: 50, w: 50, h: 20, rows: 3, cols: 2, cells: [['Wer', 'Was'], [SECRET + 'ada', '=A2'], ['x', SECRET + 'verdeckt']], styles: [[], [], [{ cs: 2 }]], colDefs: [{ t: 'person', rules: [{ op: 'eq', v: SECRET, c: 'red' }] }, null], z: 1 },
      { id: 'fremd', type: SECRET, x: 10, y: 10, w: 5, h: 5 },
      note('ast', 800, { collapsed: true }), note('blatt', 850, { text: SECRET + 'eingeklappt' }), line('m', { id: 'ast' }, { id: 'blatt' }, { mind: true }),
      line('l1', { id: 'n1' }, { id: 'c' }), line('l2', { id: 'n1' }, { id: 'n2' }, { label: SECRET + 'linie' }), line('l3', { id: 'n1' }, { id: 'draussen' }, { label: 'nach draussen' }), line('l4', { id: 'n1' }, { id: 'n3' }, { label: SECRET }),
    ]);
    b.name = 'Boardname';
    b.session.layers = [{ id: 'l_abcd', name: SECRET + 'ebene' }];
    const all = embeds.content(b, null), ids = (d) => d.elements.map((e) => e.id).sort();
    assert.ok(!JSON.stringify(all).includes(SECRET), JSON.stringify(all).slice(Math.max(0, JSON.stringify(all).indexOf(SECRET) - 80)).slice(0, 160));
    assert.deepStrictEqual(ids(all), ['ast', 'c', 'd', 'draussen', 'eigenes', 'l1', 'l3', 'n1', 'offen', 't']);
    assert.deepStrictEqual(all.elements.find((e) => e.id === 't').cells, [['Wer', 'Was'], ['–', '=A2'], ['–', '']]);
    assert.strictEqual(all.elements.find((e) => e.id === 'eigenes').shape, 'rect');
    const part = embeds.content(b, 'offen');
    assert.deepStrictEqual(ids(part), ['c', 'd', 'eigenes', 'l1', 'n1', 'offen', 't'], 'nur der Frame');
    assert.ok(!/Boardname|draussen/.test(JSON.stringify(part)), 'Rest des Boards bleibt auf dem Server');
    for (const id of ['zu', 'privat', 'n1', 'gibtsnicht', '__proto__']) assert.strictEqual(embeds.content(b, id), null, id);
    // Der Frame gerät in einen verborgenen Bereich: nichts mehr zu sehen
    b.elements.set('decke', { id: 'decke', type: 'frame', x: -50, y: -50, w: 300, h: 300, concealed: true });
    b.seq++;
    assert.strictEqual(embeds.content(b, 'offen'), null, 'verborgen');
    assert.ok(b.elements.get('t').cells[1][0].includes(SECRET), 'das Board selbst bleibt unverändert');
    // Vorgaben der Administration
    const on = { boardEmbeds: true, boardEmbedSites: 'a.example.org', linkMax: 'edit', linkPasswordRequired: false };
    assert.deepStrictEqual([on, { ...on, boardEmbeds: false }, { ...on, boardEmbedSites: '' }, { ...on, linkMax: 'private' }, { ...on, linkPasswordRequired: true }].map(embeds.blocked), [null, 'off', 'sites', 'links', 'password']);
    const { cleanUrl, cleanServer } = require('../lib/conference');
    for (const bad of ['http://a.example', 'javascript:alert(1)', 'https://', 'https://u:p@a.example/', 'https://a.example/\u202ex', 'https://a.example/"x', 'https://a.example/' + 'x'.repeat(2000), null, {}, ['https://a.example']]) assert.strictEqual(cleanUrl(bad), null, String(bad));
    assert.strictEqual(cleanUrl(' https://Meet.example.org/raum?x=1#pw=2 '), 'https://meet.example.org/raum?x=1#pw=2');
    assert.deepStrictEqual([cleanServer('https://meet.example.org/'), cleanServer('https://meet.example.org/a/'), cleanServer('https://meet.example.org/?x')], ['https://meet.example.org', 'https://meet.example.org/a', null]);
  }

  /* ---- Schriftart ---- */
  {
    const b = board([{ id: 'n1', type: 'sticky', x: 0, y: 0, w: 100, h: 100, text: 'a', z: 1, author: '' }, card('c1'), frame('f1', 0)]);
    const ed = person(b, 2, 'editor');
    for (const [id, font, want] of [['n1', 'serif', 'serif'], ['n1', 'x" onload="y', undefined], ['c1', 'mono', 'mono'], ['c1', '__proto__', undefined], ['f1', 'mono', undefined], ['c1', ['mono'], undefined]]) {
      send(b, ed, { op: 'upsert', el: { ...b.elements.get(id), font } });
      assert.strictEqual(b.elements.get(id).font, want, `${id}: ${font}`);
    }
    b.owners.set('n1', '7');
    const guest = { ...person(b, 7, 'contributor'), noteLimit: 20 };
    send(b, guest, { op: 'patch', id: 'n1', set: { font: 'mono' } });
    assert.strictEqual(b.elements.get('n1').font, 'mono', 'Gast wählt die Schrift der eigenen Notiz');
    send(b, guest, { op: 'patch', id: 'n1', set: {}, unset: ['font'] });
    assert.strictEqual(b.elements.get('n1').font, undefined, 'und nimmt sie zurück');
  }
  console.log('Board-Operationen: bestanden');
  process.exit(0);
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
