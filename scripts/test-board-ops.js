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
  console.log('Board-Operationen: bestanden');
  process.exit(0);
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
