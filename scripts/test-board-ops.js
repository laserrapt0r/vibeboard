'use strict';
// Prüft Board-Operationen auf einem Board im Speicher, ohne Datenbank: Umfang der Verteilung, Kartenfelder, gesperrte Ebenen,
// Ticket-Abgleich und Gruppenarbeit. Aufruf: npm run test:ops
process.env.LOG_LEVEL = process.env.LOG_LEVEL || 'silent';
const assert = require('assert');
const failedOps = require('./failed-ops');
const db = require('../lib/db');
db.query = async () => ({ rows: [], rowCount: 0 });
db.one = async () => null;
const boards = require('../lib/boards');
const activity = require('../lib/activity');
const fakeTracker = require('./fake-tracker');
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
  const res = { poll: true, queue: [], bytes: 0, got: [], push(msg, len) {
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
const send = (b, who, ...ops) => boards.applyOps(b, boards.expandPatches(b, ops, who.uid, boards.unknownTo(b, who.uid, who.role)), who);
const LOCKED = { layers: [{ id: 'l_fest', name: 'Fest', locked: true }, { id: 'l_frei', name: 'Frei', locked: false }] };
const unlock = (b) => (b.session.layers = b.session.layers.map((l) => ({ ...l, locked: false })));
const field = (id, type = 'text', o = {}) => ({ id, name: id, type, show: true, ...o });

(async () => {
  {
    const { one } = db;
    db.one = async () => ({ value: 'x' });
    await boards.loadIdSecret();
    db.one = one;
  }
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
    const old = send(b, ed, { op: 'discussion', action: 'start', topics }, ...Array.from({ length: 150 }, (_, i) => ({ op: 'discussion', action: 'goto', index: i % 100 })), { op: 'timer', timer: { duration: 1000 } }, { op: 'timer', timer: { duration: 2000 } });
    assert.ok(!old.blocked, 'im Rahmen');
    assert.deepStrictEqual(viewer.res.got.map((o) => o.op).sort(), ['discussion', 'timer'], 'Besprechung und Timer je einmal');
    assert.strictEqual(viewer.res.got.find((o) => o.op === 'timer').timer.duration, 2000, 'letzter Timer gilt');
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

  /* ---- Grenzen für Texte, Lage und Größe ---- */
  require('./limit-cases').server({ boards, board, person, send });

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
  // Beginn, Fälligkeit und Namen: Neue Werte brauchen einen echten Tag im Zeitraum, vorhandene bleiben beim Ändern anderer Felder stehen
  {
    const long = 'N'.repeat(300);
    const b = board([card('c1', { start: '2027-01-04', due: '2027-01-08' }), card('alt', { start: '0202-01-05', due: '2027-02-31', assignee: long }), card('weg', { due: '9999-99-99' })], { cardFields: [field('cf_team', 'select', { options: ['Web'] }), field('cf_sprint', 'select', { options: ['S1'] })] });
    const ed = person(b, 2, 'editor'), el = (id) => b.elements.get(id);
    const { contentHash } = require('../lib/review-content');
    const area = { id: 'f', ...frame('f', 0), x: -100, y: -100, w: 5000, h: 5000 };
    for (const due of ['2027-02-31', '9999-12-31', '0001-01-01', '1899-12-31', '2200-01-01', '2027-13-01']) {
      const reply = send(b, ed, { op: 'patch', id: 'c1', set: { due } });
      assert.deepStrictEqual([el('c1').due, reply.refused, reply.revert[0].el.due], ['2027-01-08', 'cardDate', '2027-01-08'], due);
    }
    for (const due of ['1900-01-01', '2199-12-31', '2028-02-29']) assert.ok(!send(b, ed, { op: 'patch', id: 'c1', set: { due } }).refused && el('c1').due === due, due);
    send(b, ed, { op: 'patch', id: 'c1', set: {}, unset: ['due'] });
    assert.strictEqual(el('c1').due, undefined, 'Entfernen geht weiter');
    // Altbestand: andere Felder ändern und verschieben schadet ihm nicht, auch nicht mit dem ganzen Stand eines älteren Browsers
    const before = contentHash(b, area);
    assert.ok(!send(b, ed, { op: 'patch', id: 'alt', set: { z: 9 } }).refused);
    assert.ok(!send(b, ed, { op: 'upsert', el: { ...el('alt') } }).refused);
    assert.strictEqual(contentHash(b, area), before, 'Prüfsumme bleibt');
    send(b, ed, { op: 'patch', id: 'alt', set: { title: 'neu' } });
    assert.deepStrictEqual([el('alt').title, el('alt').start, el('alt').due, el('alt').assignee], ['neu', '0202-01-05', '2027-02-31', long]);
    // Löschen und Rückgängig bringt ihn zurück, aber keinen anderen falschen Wert
    const old = { ...el('weg') };
    send(b, ed, { op: 'delete', id: 'weg' });
    send(b, ed, { op: 'upsert', el: old });
    assert.strictEqual(el('weg').due, '9999-99-99');
    send(b, ed, { op: 'delete', id: 'weg' });
    send(b, ed, { op: 'upsert', el: { ...old, due: '9998-01-01' } });
    assert.strictEqual(el('weg').due, '9999-99-99', 'es gilt der Wert, den die Karte vorher hatte');
    // Neu angelegt
    const made = send(b, ed, { op: 'upsert', el: card('neu', { start: '2027-02-31', due: '2027-03-01', assignee: long }) });
    assert.deepStrictEqual([el('neu').start, el('neu').due, el('neu').assignee.length, made.refused], [undefined, '2027-03-01', 200, 'cardDate']);
    // Zug über zwei Felder, eines gilt nicht mehr: Das andere ist gespeichert, und die Person erfährt es
    const half = send(b, ed, { op: 'patch', id: 'c1', set: { cf_team: 'Web', cf_sprint: 'S9' } });
    assert.deepStrictEqual([el('c1').cf_team, el('c1').cf_sprint, half.refused], ['Web', undefined, 'cardField']);
    assert.ok(!send(b, ed, { op: 'patch', id: 'c1', set: { cf_sprint: 'S1' } }).refused);
    // Neben einer anderen Ablehnung geht der Grund nicht unter
    const mixed = send(b, ed, { op: 'patch', id: 'c1', set: { due: '1800-01-01' } }, { op: 'patch', id: 'neu', set: { cf_sprint: 'S9' } }, { op: 'patch', id: 'alt', set: { x: 1e12 } });
    assert.deepStrictEqual(mixed.reasons, ['cardDate', 'cardField', 'tooLarge']);
    // An fremdem Privatem verrät die Antwort nichts: weder ob es ein falscher Wert war noch dass es einer Karte galt
    const p = board([card('p1', { priv: '9', privName: 'X' })], { cardFields: [field('cf_sprint', 'select', { options: ['S1'] })] });
    const other = person(p, 2, 'editor');
    for (const set of [{ cf_sprint: 'S9' }, { due: '2027-02-31' }, { cf_sprint: 'S1' }]) assert.strictEqual(send(p, other, { op: 'patch', id: 'p1', set }).refused, undefined);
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
    // Verschiedene Gründe in einem Paket: jeder einmal, dieselben nicht doppelt
    const wide = { op: 'upsert', el: { ...b.elements.get('x1'), x: 1e12 } }, fixed = { op: 'delete', id: 'k1' };
    assert.deepStrictEqual(send(b, ed, fixed, wide, fixed).reasons?.sort(), ['layerLock', 'tooLarge']);
    assert.strictEqual(send(b, ed, fixed, fixed).reasons, undefined, 'ein Grund steht in blocked');
    // Verbinder: nur mit seinem Element, nicht mit einem, das im selben Paket zurückkommt oder das gar nicht gelöscht werden darf
    const x1 = b.elements.get('x1');
    assert.strictEqual(send(b, ed, { op: 'delete', id: 'k1' }, { op: 'delete', id: 'x1' }, { op: 'upsert', el: x1 }).blocked, 'layerLock');
    assert.ok(b.elements.has('k1') && b.elements.has('x1'), 'Umweg über Löschen und Neuanlegen');
    // Fremdes Privates: dieselbe Antwort, ob frei, auf gesperrter Ebene oder von der Moderation gesperrt
    for (const op of [{ op: 'delete', id: 't1' }, { op: 'tpatch', id: 't1', cells: [[0, 0, 'neu']] }, { op: 'tstruct', id: 't1', action: 'insertRows', at: 0, count: 1 }]) {
      const seen = [{ layer: undefined }, {}, { layer: undefined, modLock: true }].map((o) => {
        const p = board([{ ...table, priv: '9', ...o }], LOCKED), r = send(p, person(p, 2, 'editor'), op);
        assert.ok(p.elements.has('t1') && p.elements.get('t1').rows === 1 && p.elements.get('t1').cells[0][0] === 'alt', op.op);
        return JSON.stringify([r.blocked, r.refused, r.reasons, r.revert?.length]);
      });
      assert.ok(seen[0] === seen[1] && seen[1] === seen[2] && seen[0].startsWith('[null,null,null'), `${op.op}: ${seen}`);
    }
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
    const tickets = { 'T-1': { summary: 'fern', updated: 'b' }, 'T-2': { summary: 'alt', updated: 'a' }, 'T-3': { summary: 'fern', updated: 'b' } };
    const service = fakeTracker(tickets), pushed = () => service.calls.filter((c) => c.startsWith('put'));
    let note = '';
    db.one = async (sql) => (/board_trackers/.test(sql) ? conn : null);
    db.query = async (sql, p) => {
      if (/last_error = \$2/.test(sql)) note = p[1];
      return { rows: [], rowCount: 0 };
    };
    const real = global.fetch;
    global.fetch = service.fetch;
    const title = (id) => b.elements.get(id).title;
    for (let i = 0; i < 2; i++) await trackers.sync(b.id);
    assert.deepStrictEqual([title('t1'), title('t2'), title('t3'), pushed().length], ['alt', 'lokal', 'fern', 0], 'gesperrte Karten bleiben, die übrigen laufen weiter');
    assert.ok(note.includes('gesperrten Ebenen'), 'Hinweis auf ausgelassene Karten');
    // Während des Abgleichs gesperrt: Auch dann gilt der Stand auf dem Board
    boards.setElements(b, [{ ...b.elements.get('t1'), title: 'spät' }]);
    assert.strictEqual(title('t1'), 'alt');
    unlock(b);
    await trackers.sync(b.id);
    assert.deepStrictEqual([title('t1'), title('t2'), pushed().join(), note], ['fern', 'lokal', 'put T-2', ''], 'nach dem Entsperren kommt beides nach');
    // Den Hinweis lesen alle, die bearbeiten dürfen: Zu verborgenen Karten nennt er weder Ticket noch Grund
    global.fetch = fakeTracker({ 'T-3': tickets['T-3'] }, { before: (kind) => (kind === 'put' ? 400 : 0) }).fetch;
    b.elements.set('t3', { ...b.elements.get('t3'), title: 'von hier' });
    await trackers.sync(b.id);
    assert.ok(note.startsWith('T-3: '), `Gegenprobe, sichtbare Karte: ${note}`);
    b.elements.set('t3', { ...b.elements.get('t3'), title: 'noch einmal' });
    b.elements.set('zu', frame('zu', 0, { concealed: true, w: 5000, h: 5000, x: -100, y: -100 }));
    b.seq++;
    await trackers.sync(b.id);
    assert.strictEqual(note, 'Ein Ticket ließ sich nicht vollständig aktualisieren.', 'verborgene Karte');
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

  /* ---- Textart, Zellrahmen und Voreinstellungen der Werkzeuge ---- */
  {
    const { sanitizeElement } = require('../lib/sanitize');
    const text = (o) => sanitizeElement({ id: 'x', type: 'text', x: 0, y: 0, w: 1, h: 1, text: 'a', ...o });
    for (const level of [1, 2, 3, 4, 5]) assert.strictEqual(text({ level }).level, level);
    for (const level of [0, 6, 1.5, '1', null, [1], true]) assert.ok(!('level' in text({ level })), String(level));
    assert.ok(!('level' in sanitizeElement({ id: 'x', type: 'shape', shape: 'rect', x: 0, y: 0, w: 1, h: 1, level: 1 })), 'nur an Textfeldern');
    // Vorhandene Elemente bekommen nichts dazu: Sonst würden Genehmigungen ungültig
    assert.ok(!('level' in text({})));
    const cell = (st) => sanitizeElement({ id: 't', type: 'table', x: 0, y: 0, w: 1, h: 1, rows: 1, cols: 1, cells: [['a']], styles: [[st]] }).styles?.[0]?.[0] ?? null;
    assert.deepStrictEqual(cell({ bc: '#e03131', bd: 'dotted', b: true }), { b: true, bc: '#e03131', bd: 'dotted' });
    assert.ok(!/<|url|dick/.test(JSON.stringify(cell({ b: true, bc: '"><script>', bd: 'dick' }))) && !('bd' in cell({ b: true, bd: ['solid'] })));

    const { clean } = require('../lib/tool-presets');
    assert.deepStrictEqual(clean('shape', { shape: 'rect', fill: '#FFF9B1', stroke: 'none', strokeWidth: 0, dash: 'dotted', fontSize: 'auto', id: 'x', runs: [] }), { shape: 'rect', fill: '#fff9b1', stroke: 'none', strokeWidth: 0, dash: 'dotted', fontSize: 'auto' });
    assert.deepStrictEqual(clean('text', { fontSize: 1e9, bold: 'ja', level: 9, font: 'fremd', color: '#123456' }), { color: '#123456' });
    for (const [tool, v] of [['__proto__', { color: '#123456' }], ['constructor', {}], ['pen', null], ['pen', []], ['pen', { width: NaN }], [['pen'], { width: 3 }], ['eraser', { width: 3 }]]) assert.strictEqual(clean(tool, v), null, String(tool));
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
    // Kopie über einen Vorlagenlink: dieselben Grenzen
    b.elements.delete('decke');
    b.seq++;
    const copies = require('../lib/template-links').content(b), copyOf = (id) => copies.find((e) => e.id === id);
    const told = JSON.stringify(copies).replaceAll(SECRET + '12345678', '').replaceAll(SECRET + 'eingeklappt', '').replaceAll(SECRET + 'feld', '').replaceAll('mailto:' + SECRET, ''); // Datei, Ast, Kartenfeld und Links kommen mit
    assert.ok(!told.includes(SECRET), told.slice(Math.max(0, told.indexOf(SECRET) - 80)).slice(0, 160));
    assert.deepStrictEqual(copies.map((e) => e.id).sort(), ['ast', 'blatt', 'c', 'd', 'draussen', 'eigenes', 'l1', 'l3', 'm', 'n1', 'offen', 't']);
    assert.ok(copyOf('t').cells[1][0] === '' && copyOf('t').colDefs[0].t === 'person' && !copyOf('n1').linkTo && copyOf('ast').collapsed && copyOf('d').fileId, 'Bearbeitbares bleibt');
    // „Niemand“ hat keine Kennung: Auch eine Moderation, in der irgendetwas eingetragen ist, öffnet nichts
    const loose = { active: true, by: 'O', byId: '1', facilitators: ['0', '', 'null', 'undefined', '-1', '2'], editLock: false, reserveTools: true };
    b.session.moderation = loose;
    for (const data of [embeds.content(b, null), require('../lib/template-links').content(b)]) assert.ok(!/verborgen|GEHEIM-privat|GEHEIM-rahmen/.test(JSON.stringify(data)), 'mit eingetragener Moderation');
    assert.strictEqual(embeds.content(b, 'zu'), null);
    for (const uid of ['0', '', null, undefined, 'null', '-1']) assert.ok(!boards.isFacilitator(b, uid, 'viewer') && !boards.canSeeElement(b, b.elements.get('n2'), uid, 'viewer'), `Kennung ${uid}`);
    // Vorgaben der Administration
    const on = { boardEmbeds: true, boardEmbedSites: 'a.example.org', linkMax: 'edit', linkPasswordRequired: false };
    assert.deepStrictEqual([on, { ...on, boardEmbeds: false }, { ...on, boardEmbedSites: '' }, { ...on, linkMax: 'private' }, { ...on, linkPasswordRequired: true }].map(embeds.blocked), [null, 'off', 'sites', 'links', 'password']);
    const shown = { boardDisplays: true, linkMax: 'edit', linkPasswordRequired: false };
    assert.deepStrictEqual([shown, { ...shown, boardDisplays: false }, { ...shown, linkMax: 'private' }, { ...shown, linkPasswordRequired: true }].map(require('../lib/displays').blocked), [null, 'off', 'links', 'password']);
    const { cleanUrl, cleanServer } = require('../lib/conference');
    for (const bad of ['http://a.example', 'javascript:alert(1)', 'https://', 'https://u:p@a.example/', 'https://a.example/\u202ex', 'https://a.example/"x', 'https://a.example/' + 'x'.repeat(2000), null, {}, ['https://a.example']]) assert.strictEqual(cleanUrl(bad), null, String(bad));
    assert.strictEqual(cleanUrl(' https://Meet.example.org/raum?x=1#pw=2 '), 'https://meet.example.org/raum?x=1#pw=2');
    assert.deepStrictEqual([cleanServer('https://meet.example.org/'), cleanServer('https://meet.example.org/a/'), cleanServer('https://meet.example.org/?x')], ['https://meet.example.org', 'https://meet.example.org/a', null]);
  }

  /* ---- Standardansicht: Ansichten und Fokus legt nur fest, wer das Board verwaltet; Verborgenes kommt nicht in Frage ---- */
  {
    const b = board([frame('offen', 0), frame('zu', 1000, { concealed: true }), frame('darin', 1050, { w: 50, h: 50 }), frame('privat', 3000, { priv: '1' })]);
    const own = person(b, 1, 'owner'), ed = person(b, 2, 'editor'), other = person(b, 3, 'owner');
    const now = () => b.session.startView || null;
    const set = (who, startView) => {
      send(b, who, { op: 'startView', startView });
      return now();
    };
    assert.deepStrictEqual([set(ed, { view: 'kanban' }), set(ed, { frame: 'offen', focus: true }), set(ed, { frame: 'offen' })], [null, null, { frame: 'offen' }]);
    assert.deepStrictEqual(set(own, { view: 'matrix', focus: true, mehr: 1 }), { view: 'matrix', focus: true });
    for (const v of [null, { frame: 'offen' }, { x: 0, y: 0, w: 5, h: 5 }, { view: 'kanban' }]) assert.deepStrictEqual(set(ed, v), { view: 'matrix', focus: true }, 'Bearbeitende heben sie nicht auf');
    for (const v of [{ view: 'outline', focus: true }, { view: 'constructor' }, { view: 5 }, { view: 'kanban', focus: 1 }, { frame: 'fehlt', focus: true }, { frame: 'privat', focus: true }, { frame: 'zu' }, { frame: 'zu', focus: true }, { frame: 'darin' }]) assert.deepStrictEqual(set(other, v), { view: 'matrix', focus: true }, JSON.stringify(v));
    assert.deepStrictEqual([set(own, { view: 'outline' }), set(own, { frame: 'offen', focus: true }), set(own, null)], [{ view: 'outline' }, { frame: 'offen', focus: true }, null]);
    // Später verborgen, privat oder gelöscht: Die Kennung bekommt nur noch, wer den Frame sieht, beim Laden, in Antworten und verteilt
    const inner = b.elements.get('darin'), shown = (who) => boards.serialize(b, who.uid, boards.isFacilitator(b, who.uid, who.role), who.role).session.startView ?? null;
    b.session.moderation = { active: true, byId: '1', by: 'P1', facilitators: ['1'] };
    b.session.startView = { frame: 'darin', focus: true };
    assert.deepStrictEqual([shown(own), shown(ed)], [{ frame: 'darin', focus: true }, null]);
    assert.deepStrictEqual(send(b, ed, { op: 'startView', startView: { view: 'kanban' } }).session, [{ op: 'startView', startView: null }], 'Antwort auf eine abgelehnte Änderung');
    boards.broadcastOps(b, [{ op: 'startView', startView: b.session.startView }], null);
    assert.deepStrictEqual([own, ed].map((p) => p.res.got.filter((o) => o.op === 'startView').at(-1).startView), [{ frame: 'darin', focus: true }, null]);
    b.elements.set('darin', { ...inner, x: 6000 });
    b.seq++;
    assert.deepStrictEqual(shown(ed), { frame: 'darin', focus: true }, 'wieder sichtbar');
    b.elements.set('darin', { ...inner, x: 6000, priv: '1' });
    b.seq++;
    assert.deepStrictEqual([shown(own), shown(ed)], [{ frame: 'darin', focus: true }, null], 'privat');
    b.elements.delete('darin');
    b.seq++;
    assert.deepStrictEqual([shown(own), shown(ed)], [null, null], 'gelöscht');
  }

  /* ---- Übergroße Tabellen: neu gesendet und schon gespeichert ---- */
  {
    const HUGE = 100000000;
    const { toApi, forPatch } = require('../lib/api-elements');
    const embeds = require('../lib/embeds');
    const Formula = require('../public/js/table-formula.js');
    const TableOps = require('../public/js/table-ops.js');
    const { sanitizeElement } = require('../lib/sanitize');
    const huge = (o = {}) => ({ id: 't', type: 'table', x: 0, y: 0, w: 100, h: 100, rows: HUGE, cols: HUGE, cells: [['a', '=A1']], colDefs: [{ t: 'number' }], z: 1, ...o });
    for (const [rows, cols, want] of [[HUGE, HUGE, [200, 50]], [0, -5, [1, 1]], [2.6, '3', [3, 3]], ['x', null, [1, 1]], [undefined, 1e300, [1, 50]]]) {
      const el = sanitizeElement(huge({ rows, cols }));
      assert.deepStrictEqual([el.rows, el.cols], want, `${rows} × ${cols}`);
    }
    // Schon gespeichert: Das Element liegt ungeprüft auf dem Board
    const steps = {
      Feldtypen: { op: 'tpatch', id: 't', defs: [[0, { t: 'date' }], [HUGE - 1, { t: 'date' }]] },
      Formate: { op: 'tpatch', id: 't', styles: [[0, 0, { b: true }], [HUGE - 1, 0, { b: true }]] },
      Zellen: { op: 'tpatch', id: 't', cells: [[0, 0, 'neu'], [HUGE - 1, 0, 'x'], [0, HUGE - 1, 'x'], [0.5, 0, 'x'], ['0', 0, 'x']] },
      'Zeile dazu': { op: 'tstruct', id: 't', action: 'insertRows', at: 0, count: 1 },
      'Spalte weg': { op: 'tstruct', id: 't', action: 'deleteCols', at: 1, count: 1 },
      Verschieben: { op: 'patch', id: 't', set: { x: 5 }, unset: [] },
    };
    for (const [name, op] of Object.entries(steps)) {
      const b = board([huge()]), ed = person(b, 2, 'editor'), viewer = person(b, 3, 'viewer');
      send(b, ed, op);
      const el = b.elements.get('t');
      assert.ok(TableOps.size(el).rows <= 200 && TableOps.size(el).cols <= 50 && JSON.stringify(el).length < 200000 && viewer.res.bytes < 200000, name);
      if (name === 'Zellen') assert.deepStrictEqual(el.cells, [['neu', '=A1']], name);
    }
    {
      const b = board([]);
      send(b, person(b, 2, 'editor'), { op: 'upsert', el: huge() });
      assert.deepStrictEqual([b.elements.get('t').rows, b.elements.get('t').cols], [200, 50], 'neu gesendet');
    }
    const api = toApi(huge(), { full: true });
    assert.deepStrictEqual([api.rows, api.columns, api.columnTypes.length], [200, 50, 50], 'API');
    assert.throws(() => forPatch(huge(), { cellUpdates: [{ row: 5000, column: 0, text: 'x' }] }), 'API: Zelle außerhalb');
    assert.strictEqual(Formula.compute(huge()).value(0, 1), 'a', 'Formeln');
    const out = embeds.content(board([huge()]), null).elements[0];
    assert.deepStrictEqual([out.rows, out.cols, out.colDefs.length], [200, 50, 1], 'Einbettung');
    // Laden aus der Datenbank
    const query = db.query, one = db.one;
    db.one = async (sql) => (/FROM boards WHERE/.test(sql) ? { id: 'geladen', name: 'G', owner_id: 1, session: {} } : /instance|secret/i.test(sql) ? { value: 'x' } : null);
    db.query = async (sql) => ({ rows: /^SELECT data FROM elements/.test(sql) ? [{ data: huge() }] : [], rowCount: 0 });
    const loaded = (await boards.load('geladen')).elements.get('t');
    Object.assign(db, { query, one });
    assert.deepStrictEqual([loaded.rows, loaded.cols], [200, 50], 'Laden');
    // Viele Zeilen in den Daten dürfen beim Umbauen nicht aufgefüllt werden
    const many = huge({ cells: Array.from({ length: 300000 }, () => ['']) });
    assert.strictEqual(TableOps.applyStruct(many, { action: 'deleteRows', at: 0, count: 1 }).cells.length, 199, 'leere Zeilen jenseits der Grenze');
  }

  /* ---- Tabelle mit mehr Spalten, als das Board zeigt (Import): Nichts geht verloren ---- */
  {
    const cells = Array.from({ length: 3 }, (_, r) => Array.from({ length: 60 }, (_, c) => `${r}/${c}`));
    const b = board([{ id: 't', type: 'table', x: 0, y: 0, w: 600, h: 90, rows: 3, cols: 60, cells, z: 1 }]), ed = person(b, 2, 'editor');
    const now = () => b.elements.get('t');
    send(b, ed, { op: 'tpatch', id: 't', cells: [[0, 0, 'neu']] }, { op: 'tstruct', id: 't', action: 'insertRows', at: 1, count: 1 });
    assert.deepStrictEqual([now().rows, now().cols, now().cells[0].length, now().cells[0][59], now().cells[3][59]], [4, 50, 60, '0/59', '2/59'], 'Inhalt bleibt');
    send(b, ed, { op: 'tstruct', id: 't', action: 'deleteCols', at: 0, count: 4 });
    assert.deepStrictEqual([now().cols, now().cells[0][49], now().cells[0].length, now().cells[1].length], [50, '0/53', 56, 50], 'Spalten rücken nach');
    send(b, ed, { op: 'tstruct', id: 't', action: 'deleteCols', at: 0, count: 10 });
    assert.deepStrictEqual([now().cols, now().cells[0].length, now().cells[0][45]], [46, 46, '0/59'], 'bis alle zu sehen sind');
    const tall = board([{ id: 't', type: 'table', x: 0, y: 0, w: 10, h: 900, rows: 230, cols: 1, cells: Array.from({ length: 230 }, (_, r) => ['z' + r]), z: 1 }]);
    send(tall, person(tall, 2, 'editor'), { op: 'tstruct', id: 't', action: 'deleteRows', at: 0, count: 40 });
    const t = tall.elements.get('t');
    assert.deepStrictEqual([t.rows, t.cells.length, t.cells.at(-1)[0]], [190, 190, 'z229'], 'Zeilen rücken nach');
  }

  /* ---- Privater Modus: Aufdecken einzelner eigener Beiträge ---- */
  {
    const note = (id, o = {}) => ({ id, type: 'sticky', x: 0, y: 0, w: 100, h: 100, z: 1, text: 'geheim ' + id, ...o });
    const make = (session = {}) => {
      const b = board([note('meins', { priv: '2', privName: 'P2' }), note('noch', { priv: '2', privName: 'P2' }), note('fremd', { priv: '3', privName: 'P3' }), note('offen')], { privateMode: { active: true, by: 'P1', byId: '1', startedAt: 1, anonymous: false }, ...session });
      return { b, owner: person(b, 1, 'owner'), two: person(b, 2, 'editor'), three: person(b, 3, 'editor'), v: person(b, 4, 'viewer') };
    };
    const { b, owner, two, three, v } = make();
    send(b, two, { op: 'reveal', ids: ['meins', 'fremd', 'offen', 'fehlt', null, {}] });
    assert.deepStrictEqual(['meins', 'noch', 'fremd'].map((id) => b.elements.get(id).priv ?? null), [null, '2', '3'], 'nur das eigene Genannte');
    assert.ok(!('privName' in b.elements.get('meins')) && b.session.privateMode.active, 'der Modus läuft weiter');
    for (const p of [owner, three, v]) assert.deepStrictEqual(p.res.got.filter((o) => o.op === 'upsert').map((o) => [o.el.id, o.el.text]), [['meins', 'geheim meins']], 'andere sehen genau diesen Beitrag');
    assert.ok(![owner, three, v].some((p) => JSON.stringify(p.res.got).includes('noch')), 'vom Rest erfährt niemand');
    send(b, owner, { op: 'reveal', ids: ['noch', 'fremd'] });
    send(b, v, { op: 'reveal', ids: ['noch', 'fremd'] });
    assert.deepStrictEqual(['noch', 'fremd'].map((id) => b.elements.get(id).priv), ['2', '3'], 'auch der Besitzer deckt Fremdes nicht einzeln auf');
    send(b, two, { op: 'patch', id: 'meins', set: { text: 'weiter' } });
    assert.ok(!b.elements.get('meins').priv, 'Aufgedecktes bleibt beim Weiterschreiben offen');
    // Verborgenes Ende des Tippverlaufs: Zwischentext ist nicht mehr abrufbar
    const again = make(), type = (i, opId) => ({ op: 'ttext', id: 'noch', field: 'text', ops: [{ p: 0, i }], base: again.b.opSeq, opId });
    const start = again.b.opSeq;
    send(again.b, again.two, type('Zwischentext', 'k1'));
    send(again.b, again.two, { op: 'ttext', id: 'noch', field: 'text', ops: [{ p: 0, d: 12 }], base: again.b.opSeq, opId: 'k2' });
    send(again.b, again.two, { op: 'reveal', ids: ['noch'] });
    again.three.res.got = [];
    const raw = [];
    again.three.res.push = (msg) => raw.push(msg);
    send(again.b, again.three, { op: 'tsync', id: 'noch', field: 'text', base: start });
    assert.ok(raw.length && !JSON.stringify(raw).includes('Zwischentext'), 'der Tippverlauf bleibt verborgen');
    // Aufdecken und im selben Paket in eine Zelle tippen: Die Bestätigung steht im Strom, andere sehen nur den Endstand
    {
      const t = make(), cells = [['alt', 'x']], entry = (c, i, opId) => ({ op: 'ttext', id: 'tab', cell: [0, c], ops: [{ p: 0, i }], base: t.b.opSeq, opId });
      t.b.elements.set('tab', { id: 'tab', type: 'table', x: 0, y: 0, w: 100, h: 50, z: 1, rows: 1, cols: 2, cells, priv: '2', privName: 'P2' });
      send(t.b, t.two, { op: 'reveal', ids: ['tab'] }, entry(0, 'Neu ', 'z1'), entry(1, 'y', 'z2'));
      const of = (p) => p.res.got.filter((o) => (o.op === 'upsert' ? o.el.id : o.id) === 'tab');
      assert.deepStrictEqual(t.b.elements.get('tab').cells, [['Neu alt', 'yx']]);
      assert.deepStrictEqual(of(t.two).flatMap((o) => (o.edits || []).map((e) => e.opId)), ['z1', 'z2'], 'Bestätigung der eigenen Eingaben');
      assert.ok(of(t.three).length === 1 && of(t.three)[0].el.cells[0][0] === 'Neu alt' && !of(t.three)[0].edits, `andere: ${JSON.stringify(of(t.three))}`);
    }
    const locked = make({ moderation: { active: true, facilitators: ['1'], editLock: true } });
    send(locked.b, locked.two, { op: 'reveal', ids: ['meins'] });
    assert.strictEqual(locked.b.elements.get('meins').priv, '2', 'nicht während einer Bearbeitungssperre');
    const anon = make();
    anon.b.elements.set('ohne', note('ohne', { priv: '2', privName: '', anon: true }));
    send(anon.b, anon.two, { op: 'reveal', ids: ['ohne'] });
    assert.ok(anon.b.elements.get('ohne').anon && !JSON.stringify(anon.three.res.got).includes('P2'), 'anonym bleibt anonym');
  }

  /* ---- Tabelle: gleichzeitige Umbauten und Eingaben treffen die gemeinten Zeilen ---- */
  {
    const TableOps = require('../public/js/table-ops.js');
    const fresh = (rows = ['a', 'b', 'c', 'd']) => {
      const b = board([{ id: 't', type: 'table', x: 0, y: 0, w: 100, h: 90, rows: rows.length, cols: 1, cells: rows.map((r) => [r]), z: 1 }]);
      return { b, one: person(b, 2, 'editor'), two: person(b, 3, 'editor'), rows: () => b.elements.get('t').cells.map((r) => r[0]).join('|') };
    };
    const change = (action, at, count, sb, opId) => ({ op: 'tstruct', id: 't', action, at, count, sb, opId });
    {
      const { b, one, two, rows } = fresh(), sb = b.opSeq;
      send(b, one, change('insertRows', 0, 1, sb, 'e1'));
      const r = send(b, two, change('deleteRows', 1, 1, sb, 'z1'));
      assert.strictEqual(rows(), '|a|c|d', 'gelöscht wird die gemeinte Zeile, nicht die an ihre Stelle gerückte');
      assert.deepStrictEqual([r.revert[0].el.cells.length, r.revert[0].missed.map((s) => [s.action, s.at])], [4, [['insertRows', 0]]], 'die Antwort nennt den fremden Umbau');
      assert.strictEqual(one.res.got.at(-1).at, 2, 'andere erfahren die wirkliche Stelle');
    }
    {
      // Sehr viele Umbauten in einem Paket: Der Aufwand wächst nicht mit dem Quadrat, und das Board bleibt bedienbar
      const { b, one, two } = fresh(), sb = b.opSeq;
      send(b, one, change('insertRows', 0, 1, sb, 'e1'));
      const from = process.cpuUsage().user, r = send(b, two, ...Array.from({ length: 80000 }, (_, i) => change(i % 2 ? 'deleteRows' : 'insertRows', 0, 1, sb, `v${i}`)));
      assert.ok((process.cpuUsage().user - from) / 1e6 < 15, `80.000 Umbauten in ${((process.cpuUsage().user - from) / 1e6).toFixed(1)} s`);
      assert.strictEqual(r.blocked, 'tooMany', 'was über die Grenze geht, bleibt aus');
    }
    {
      // Viele abgelehnte und fremde Umbauten im Vermerk zählen zum Aufwand
      const log = Array.from({ length: 40 }, (_, i) => ({ seq: i + 1, by: i % 2 ? 'ich' : 'andere', sb: 0, s: { axis: 0, gone: Array.from({ length: 30 }, (_, k) => k) }, own: { axis: 0, gone: Array.from({ length: 30 }, (_, k) => k) } })), spent = { n: 0 };
      TableOps.unknownTo(log, 'ich', 0, 0, spent);
      assert.ok(spent.n >= 20 * 30 * 30, `Aufwand ${spent.n}`);
    }
    {
      const { b, one, two, rows } = fresh(), sb = b.opSeq;
      send(b, one, change('insertRows', 2, 1, sb, 'e1'));
      send(b, two, change('deleteRows', 1, 2, sb, 'z1'));
      assert.strictEqual(rows(), 'a||d', 'mitten darin steht Neues: Es bleibt');
      const at = b.opSeq;
      send(b, one, change('deleteRows', 0, 1, at, 'e2'));
      const r = send(b, two, change('deleteRows', 0, 1, at, 'z2'), { op: 'tpatch', id: 't', cells: [[1, 0, 'D!']], sb: at, opId: 'z3' });
      assert.deepStrictEqual([rows(), r.undone], ['|D!', undefined], 'schon gelöscht: nicht noch die nächste Zeile, und Folgendes trifft die richtige');
      send(b, one, change('deleteRows', 0, 1, undefined, 'e3'));
      assert.strictEqual(rows(), 'D!', 'ohne Angabe zum Stand wie bisher');
    }
    {
      // Eigener Umbau und danach eine Zelle, dazwischen kam ein fremder
      const { b, one, two, rows } = fresh(), sb = b.opSeq;
      send(b, one, change('insertRows', 1, 1, sb, 'e1'));
      send(b, two, change('insertRows', 0, 1, sb, 'z1'), { op: 'tpatch', id: 't', cells: [[1, 0, 'A']], sb, opId: 'z2' });
      assert.strictEqual(rows(), '|A||b|c|d');
    }
    {
      const { b, one, two, rows } = fresh();
      const type = (who, base, i, opId, r = 0) => ({ op: 'ttext', id: 't', cell: [r, 0], ops: [{ p: 0, i }], base, opId });
      const r = send(b, one, type(one, b.opSeq, 'X', 'k1'), change('insertRows', 0, 1, b.opSeq, 'e1'));
      assert.deepStrictEqual([rows(), r.revert?.[0].el.cells[1][0]], ['|Xa|b|c|d', 'Xa'], 'Eingabe und Umbau in einem Paket: Auch der Absender erfährt den Stand');
      send(b, one, type(one, b.opSeq, 'X', 'k1', 1));
      assert.strictEqual(rows(), '|Xa|b|c|d', 'dieselbe Eingabe zählt auch nach dem Umzug nur einmal');
      send(b, two, { op: 'tpatch', id: 't', cells: [[1, 0, 'ganz neu']], sb: b.opSeq, opId: 'z1' });
      assert.strictEqual(rows(), '|ganz neu|b|c|d');
    }
    {
      // Der Absender erfährt im Live-Stream, ab wo sein Paket enthalten ist, und nur er: Kennungen verrieten sonst, welche Beiträge zusammengehören
      const { b, one, two } = fresh(), raw = { one: [], two: [] };
      one.res.push = (m) => raw.one.push(m);
      two.res.push = (m) => raw.two.push(m);
      const r = send(b, { ...one, packet: 'paket-1' }, change('insertRows', 1, 1, b.opSeq, 'e1'));
      assert.deepStrictEqual([raw.one.filter((m) => m.type === 'took'), raw.two.map((m) => m.type), JSON.stringify(raw.two).includes('paket-1')], [[{ type: 'took', seq: r.seq, packet: 'paket-1' }], ['ops'], false]);
      assert.deepStrictEqual([boards.tookOf(b, one.user.clientId), boards.tookOf(b, two.user.clientId)], [['paket-1'], []], 'auch in der Begrüßung nur das Eigene');
      for (let i = 0; i < 20; i++) send(b, { ...one, packet: `p${i}` }, { op: 'tpatch', id: 't', cells: [[0, 0, String(i)]], sb: b.opSeq, opId: `o${i}` });
      assert.strictEqual(boards.tookOf(b, one.user.clientId).length, 5);
      // Etwas abgelehnt: Bis zur Antwort bleibt es offen
      raw.one = [];
      send(b, { ...one, packet: 'paket-2' }, change('deleteRows', 0, 5, b.opSeq, 'e9'));
      assert.ok(raw.one.some((m) => m.type === 'took' && !m.packet) && !boards.tookOf(b, one.user.clientId).includes('paket-2'));
    }
    {
      // Abgelehnte Umbauten in Mengen: Danach bleibt jede Änderung schnell, und vermerkt wird nur Geprüftes
      const { b, one, two, rows } = fresh(), from = b.opSeq, junk = 'x'.repeat(5000);
      for (let i = 0; i < 60; i++) send(b, one, { ...change(i % 2 ? 'deleteRows' : 'deleteCols', 0, 200, from, `v${i}`), at: i % 3 ? 0 : junk, gone: i % 5 ? undefined : Array.from({ length: 5000 }, (_, k) => (k % 2 ? 2 * k : junk)) });
      assert.strictEqual(rows(), 'a|b|c|d');
      const log = JSON.stringify([...b.structLog.values()]);
      assert.ok(!log.includes('xxx') && log.length < 100000, `Verzeichnis: ${log.length} Zeichen`);
      const t0 = performance.now();
      for (let i = 0; i < 50; i++) send(b, one, { op: 'tpatch', id: 't', cells: [[0, 0, String(i)]], sb: b.opSeq, opId: `s${i}` });
      const each = (performance.now() - t0) / 50;
      assert.ok(each < 40, `${each} ms je Zelländerung nach abgelehnten Umbauten`);
      // Sehr viele auf einmal: Ab der Grenze wird nicht mehr gerechnet
      const t1 = performance.now(), r = send(b, two, ...Array.from({ length: 5000 }, (_, i) => change('deleteRows', 0, 200, from, `w${i}`)));
      assert.ok(performance.now() - t1 < 4000 && r.undone.length === 5000, `${performance.now() - t1} ms für 5000 abgelehnte Umbauten`);
    }
    {
      // Private Tabelle: Das andere Fenster derselben Person erfährt den Umbau, sonst niemand. Je Paket nur einmal, auch wenn mehreres geschieht.
      const { b, one, two } = fresh(), raw = { mine: [], other: [] }, t = b.elements.get('t');
      b.elements.set('t', { ...t, priv: one.uid, privName: 'x' });
      const window2 = person(b, one.uid, 'editor');
      boards.rooms.get(b.id).delete(window2.user.clientId);
      window2.user = { ...window2.user, clientId: 'fenster2' };
      boards.rooms.get(b.id).set('fenster2', window2).set(one.user.clientId, one);
      window2.res.push = (m) => raw.mine.push(m);
      two.res.push = (m) => raw.other.push(m);
      send(b, one, change('insertRows', 1, 1, b.opSeq, 'e1'), { op: 'tpatch', id: 't', cells: [[1, 0, 'neu']], sb: b.opSeq, opId: 'e2' });
      const got = raw.mine.flatMap((m) => m.ops || []).filter((o) => o.structs);
      assert.deepStrictEqual(got.map((o) => o.structs), [[{ action: 'insertRows', at: 1, count: 1 }]]);
      assert.ok(!/structs|neu/.test(JSON.stringify(raw.other)), JSON.stringify(raw.other));
      assert.deepStrictEqual([boards.structsSince(b, one.uid, 'editor', 'fenster2').structs.length, boards.structsSince(b, two.uid, 'editor', two.user.clientId).structs.length], [1, 0]);
    }
    {
      // Gelöscht und zurückgeholt: Was sich auf den alten Stand bezieht, trifft keine Zelle mehr. Wer es selbst tat, arbeitet weiter.
      const { b, one, two, rows } = fresh(), back = b.elements.get('t'), sb = b.opSeq;
      send(b, one, { op: 'delete', id: 't' });
      send(b, one, { op: 'upsert', el: { ...back, cells: [...back.cells].reverse() } });
      const cell = (text, opId) => ({ op: 'tpatch', id: 't', cells: [[0, 0, text]], sb, opId });
      assert.strictEqual(send(b, two, cell('FALSCH', 'z1')).blocked, 'tableChanged');
      assert.ok(!send(b, one, cell('richtig', 'e1')).blocked);
      assert.strictEqual(rows(), 'richtig|c|b|a');
    }
    {
      // Ganzer Stand und danach ein Umbau in einem Paket: Andere erfahren beide
      const { b, one, two, rows } = fresh(), t = b.elements.get('t'), next = TableOps.applyStruct(t, { action: 'deleteRows', at: 0, count: 1 });
      const whole = (n, sb) => ({ op: 'patch', id: 't', set: { rows: n.rows, cells: n.cells, h: n.h, rowH: n.rowH, colW: n.colW, styles: n.styles }, unset: [], sb });
      send(b, one, whole(next, b.opSeq), change('insertRows', 1, 1, b.opSeq, 'e1'), { op: 'tpatch', id: 't', cells: [[1, 0, 'neu']], sb: b.opSeq, opId: 'e2' });
      const { structs } = two.res.got.at(-1), { tags } = structs[0];
      assert.ok(tags.length === 1 && Number.isSafeInteger(tags[0]), 'Gelöschtes nennt seine Nummer (lib/table-lines.js)');
      assert.deepStrictEqual([rows(), structs], ['b|neu|c|d', [{ action: 'deleteRows', at: 0, count: 1, tags }, { action: 'insertRows', at: 1, count: 1 }]]);
      // Kein einzelner Umbau: Andere erfahren, dass sich die Stellen nicht umrechnen lassen
      send(b, one, whole({ ...next, rows: 2, cells: [['x'], ['y']] }, b.opSeq));
      assert.deepStrictEqual(two.res.got.at(-1).structs, [{ whole: true }]);
      // Andere haben inzwischen umgebaut: Der ganze Stand gilt nicht, und was im selben Paket auf ihm aufbaut, ebenso wenig
      const old = b.opSeq;
      send(b, two, change('insertRows', 0, 1, old, 'z1'), { op: 'tpatch', id: 't', cells: [[0, 0, 'fremd']], sb: old, opId: 'z2' });
      const r = send(b, one, whole(next, old), { op: 'tpatch', id: 't', cells: [[1, 0, 'falsch']], sb: old, opId: 'e3' });
      assert.deepStrictEqual([rows(), r.blocked], ['fremd|x|y', 'tableChanged']);
      send(b, one, { op: 'tpatch', id: 't', cells: [[1, 0, 'richtig']], sb: b.opSeq, opId: 'e4' });
      assert.strictEqual(rows(), 'fremd|richtig|y', 'mit dem neuen Stand geht es weiter');
    }
    {
      // Die alte Stelle einer Eingabe gibt es nach einem Umbau nicht mehr: Das ist keine Ablehnung, die Zelle ist gewandert
      const { b, one, two } = fresh(), raw = [], base = b.opSeq;
      two.res.push = (m) => raw.push(m);
      send(b, one, change('deleteRows', 0, 2, base, 'e1'));
      send(b, two, { op: 'ttext', id: 't', cell: [3, 0], ops: [{ p: 0, i: 'X' }], base, opId: 'k1' });
      assert.ok(!raw.some((m) => m.refused), JSON.stringify(raw));
    }
    // Zeilen ordnen
    const order = (at, list, sb, opId) => ({ op: 'tstruct', id: 't', action: 'orderRows', at, order: list, sb, opId });
    const knows = (...who) => who.forEach((p) => (p.order = true));
    {
      const { b, one, two, rows } = fresh(), sb = b.opSeq;
      knows(one, two);
      const r = send(b, one, { ...order(0, [3, 0, 1, 2], sb, 'e1'), size: 5, gone: [1], count: 3 });
      assert.deepStrictEqual([rows(), r.undone, two.res.got.at(-1)], ['b|c|d|a', undefined, { op: 'tstruct', id: 't', action: 'orderRows', at: 0, order: [3, 0, 1, 2], size: undefined }]);
      send(b, one, order(0, [3, 0, 1, 2], sb, 'e1'));
      assert.strictEqual(rows(), 'b|c|d|a', 'dieselbe Umordnung noch einmal zählt nicht');
      // Die andere Person wusste davon nichts: Eingaben und Umbauten treffen ihre Zeile
      const z = send(b, two, { op: 'tpatch', id: 't', cells: [[0, 0, 'A!']], sb, opId: 'z1' }, change('insertRows', 1, 1, sb, 'z2'), change('deleteRows', 4, 1, sb, 'z3'));
      assert.deepStrictEqual([rows(), z.revert[0].missed], ['b|c|A!|', [{ seq: r.seq, action: 'orderRows', at: 0, order: [3, 0, 1, 2] }]]);
    }
    {
      // Zwei zugleich: Es gilt, was später eintrifft. Dieselbe Folge noch einmal ändert nichts und ist keine Ablehnung.
      const { b, one, two, rows } = fresh(), sb = b.opSeq;
      knows(one, two);
      send(b, one, order(0, [3, 2, 1, 0], sb, 'e1'));
      const r = send(b, two, order(0, [1, 0, 2, 3], sb, 'z1'), { op: 'tpatch', id: 't', cells: [[0, 0, 'B!']], sb, opId: 'z2' });
      assert.deepStrictEqual([rows(), r.undone], ['B!|a|c|d', undefined]);
      const at = b.opSeq;
      send(b, one, order(1, [1, 0], at, 'e2'));
      const same = send(b, two, order(1, [1, 0], at, 'z3'), order(0, [], at, 'z4'));
      assert.deepStrictEqual([rows(), same.undone, same.blocked], ['B!|c|a|d', undefined, undefined]);
    }
    {
      // Ungültiges ändert nichts, der Absender erhält den gültigen Stand, und vermerkt wird davon nichts
      const { b, one, two, rows } = fresh(), junk = 'x'.repeat(5000), many = Array.from({ length: 201 }, (_, i) => 200 - i);
      knows(one, two);
      const bad = [[0, 0], [1, 2], [0, 1.5], ['1', '0'], [1, null], [[1], 0], { length: 2, 0: 1, 1: 0 }, null, undefined, junk, many, [1, 0, 2, 4], [1, NaN], [1, -0.5]].map((list) => order(0, list, b.opSeq));
      bad.push(...[-1, 1.5, '0', [0], null, undefined, 3, 199, 1e9].map((at) => order(at, [1, 0], b.opSeq)));
      bad.forEach((op, i) => {
        const r = send(b, one, { ...op, opId: `u${i}` });
        assert.deepStrictEqual([rows(), r.undone, r.revert?.[0].el.cells.length], ['a|b|c|d', [`u${i}`], 4], JSON.stringify(op).slice(0, 200));
      });
      assert.ok(!two.res.got.length && !JSON.stringify([...b.structLog.values()]).includes('xxx'));
      // Hohe Verbindung: gleichzeitig entstanden, also hier abgelehnt
      const sb = b.opSeq;
      send(b, two, { op: 'tpatch', id: 't', styles: [[0, 0, { rs: 2 }]], sb, opId: 'z1' });
      assert.deepStrictEqual([send(b, one, order(0, [1, 0], sb, 'e1')).undone, send(b, one, order(0, [2, 3, 0, 1], b.opSeq, 'e2')).undone, rows()], [['e1'], undefined, 'c|d|a|b']);
    }
    // Ein order an anderen Änderungen zählt nicht: Eine erfundene Länge höbe die Grenze sonst für das ganze Paket auf
    for (const make of [(i, b) => change(i % 2 ? 'deleteRows' : 'insertRows', 0, 1, b.opSeq, `e${i}`), (i, b) => ({ op: 'tpatch', id: 't', props: { header: i % 2 > 0 }, sb: b.opSeq, opId: `e${i}` })]) {
      const undone = [undefined, { length: -1e15 }, { length: 'abc' }, { length: 1e15 }].map((o) => {
        const { b, one } = fresh(Array.from({ length: 200 }, (_, i) => `z${i}`));
        const r = send(b, one, ...Array.from({ length: 12000 }, (_, i) => ({ ...make(i, b), ...(i || !o ? {} : { order: o }) })));
        assert.strictEqual(r.blocked, 'tooMany', JSON.stringify(o));
        return r.undone?.length; // nur Umbauten stehen einzeln in der Antwort
      });
      assert.ok(undone[0] !== 0 && undone.every((n) => n === undone[0]), undone.join(' '));
    }
    {
      // Aufwand: Auch Umordnungen haben eine Grenze, und in der Begrüßung stehen nicht beliebig viele
      const { b, one, two } = fresh(Array.from({ length: 200 }, (_, i) => `z${i}`)), turn = Array.from({ length: 200 }, (_, i) => 199 - i);
      knows(one, two);
      const t0 = performance.now(), r = send(b, one, ...Array.from({ length: 8000 }, (_, i) => order(0, turn, b.opSeq, `e${i}`)));
      assert.ok(r.blocked === 'tooMany' && r.undone.length > 3000 && performance.now() - t0 < 10000, `${r.undone?.length} abgelehnt in ${performance.now() - t0} ms`);
      for (let i = 0; i < 60; i++) send(b, one, order(0, turn, b.opSeq, `f${i}`));
      const at = performance.now();
      send(b, two, order(0, turn, b.opSeq - 45, 'z1'));
      assert.ok(performance.now() - at < 200, `nach vielen fremden: ${performance.now() - at} ms`);
      assert.ok(JSON.stringify(boards.structsSince(b, two.uid, 'editor', two.user.clientId, true)).length < 100000);
      assert.ok(TableOps.work(b.elements.get('t'), order(0, turn)) >= 200 + TableOps.work(b.elements.get('t'), change('insertRows', 0, 1)), 'auch der Browser rechnet sie ein');
    }
    {
      // Eine Seite von vor dem Update kennt das nicht: Sie erfährt den ganzen Stand und dass sich die Stellen nicht umrechnen lassen
      const { b, one, two, rows } = fresh(), sb = b.opSeq;
      knows(one);
      send(b, one, change('insertRows', 4, 1, sb, 'e1'), order(0, [1, 0], sb, 'e2'));
      assert.deepStrictEqual(two.res.got.map((o) => [o.op, o.structs, o.el?.cells.map((r) => r[0]).join('|')]), [['upsert', [{ whole: true }], 'b|a|c|d|']]);
      send(b, one, order(0, [1, 0], b.opSeq, 'e3'), { op: 'tpatch', id: 't', cells: [[0, 0, 'A!']], sb: b.opSeq, opId: 'e4' });
      assert.deepStrictEqual([rows(), two.res.got.length, two.res.got.at(-1).structs], ['A!|b|c|d|', 2, [{ whole: true }]]);
      assert.deepStrictEqual(boards.structsSince(b, two.uid, 'editor', two.user.clientId).structs[0].list.map((s) => Object.keys(s).join()), ['seq,whole', 'seq,whole', 'seq,whole']);
      // Was sie davor begonnen hat, nimmt der Server nicht an: Sie selbst hat es schon verworfen
      const r = send(b, two, { op: 'tpatch', id: 't', cells: [[0, 0, 'FALSCH']], sb, opId: 'z1' }, change('deleteRows', 0, 1, sb, 'z2'));
      assert.deepStrictEqual([rows(), r.blocked, r.undone, JSON.stringify(r).includes('orderRows')], ['A!|b|c|d|', 'tableChanged', ['z2'], false]);
      send(b, two, { op: 'tpatch', id: 't', cells: [[1, 0, 'B!']], sb: b.opSeq, opId: 'z3' });
      assert.strictEqual(rows(), 'A!|B!|c|d|', 'mit dem neuen Stand geht es weiter');
    }
    {
      // Teils weggefallen oder abgelehnt: Der Live-Stream nennt die Tabellen, deren Teil trotzdem feststeht, und die abgelehnten Umbauten
      const { b, one } = fresh(), raw = [], other = { ...b.elements.get('t'), id: 'u' };
      b.elements.set('u', other);
      one.res.push = (m) => raw.push(m);
      const at = b.opSeq, both = [change('insertRows', 1, 1, at, 'e1'), { ...change('deleteRows', 0, 4, at, 'e2'), id: 'u' }];
      send(b, { ...one, packet: 'paket-1', partial: true, missing: ['weg'] }, ...both);
      assert.deepStrictEqual([raw.at(-1).part, raw.at(-1).packet, raw.at(-1).tables, raw.at(-1).undone], ['paket-1', undefined, ['t', 'u'], ['e2']]);
      send(b, { ...one, packet: 'paket-2', partial: true, missing: ['t'] }, change('insertRows', 1, 1, b.opSeq, 'e3'));
      assert.deepStrictEqual([Object.keys(raw.at(-1)).join(), boards.tookOf(b, one.user.clientId)], ['type,seq', [{ part: 'paket-1', tables: ['t', 'u'] }]], 'fiel zu der Tabelle selbst etwas weg, bleibt sie offen');
    }
    {
      // Von jemand anderem gelöscht und hier zurückgeholt: Was danach kommt, rechnet mit dem eigenen Stand, auch wenn es die Löschung noch nicht kannte
      const { b, one, two, rows } = fresh(), sb = b.opSeq, t = b.elements.get('t');
      send(b, two, { op: 'delete', id: 't' });
      const r = send(b, one, { op: 'upsert', el: t }, change('deleteRows', 0, 1, sb, 'e1'));
      const next = send(b, one, { op: 'tpatch', id: 't', cells: [[0, 0, 'B!']], sb, opId: 'e2' });
      assert.deepStrictEqual([rows(), r.undone, r.blocked, next.blocked], ['B!|c|d', undefined, undefined, undefined]);
      assert.strictEqual(send(b, two, { op: 'tpatch', id: 't', cells: [[0, 0, 'FALSCH']], sb, opId: 'z1' }).blocked, 'tableChanged');
    }
    {
      // Umsortiert ist niemand neu zuständig
      const as = require('../lib/assignments'), { b, one } = fresh(), t = { ...b.elements.get('t'), cols: 2, header: false, cells: [['a', 'Ada'], ['b', 'Bob'], ['c', ''], ['d', 'Ada']], colDefs: [null, { t: 'person' }] };
      b.elements.set('t', t);
      as.reset();
      send(b, one, order(0, [3, 2, 1, 0], b.opSeq, 'e1'));
      assert.deepStrictEqual([b.elements.get('t').cells.map((r) => r[1]).join('|'), [...(as.pending.get(`${b.id}|2`)?.items.values() || [])].flatMap((m) => [...m.values()]).filter((x) => x.add.length).length], ['Ada||Bob|Ada', 0]);
      send(b, one, { op: 'tpatch', id: 't', cells: [[1, 1, 'Cem']], sb: b.opSeq, opId: 'e2' });
      assert.ok(as.pending.get(`${b.id}|2`), 'eine neue Eintragung schon');
      as.reset();
    }
    // Zwei Umbauten desselben Standes führen in jeder Reihenfolge zur selben Tabelle
    let seed = 7;
    const rnd = (k) => ((seed = (seed * 1103515245 + 12345) & 0x7fffffff) >> 8) % k;
    const some = () => {
      const count = 1 + rnd(3), del = rnd(2);
      return { action: (del ? 'delete' : 'insert') + (rnd(4) ? 'Rows' : 'Cols'), at: rnd(del ? 6 - count : 6), count };
    };
    const play = (g, list, mark) => list.reduce((at, s) => {
      const out = at.map((l) => l.slice()), line = out[s.action.endsWith('Rows') ? 0 : 1];
      line.splice(s.at, ...(s.action.startsWith('delete') ? [s.count] : [0, ...Array(s.count).fill(mark)]));
      return out;
    }, g);
    for (let i = 0; i < 20000; i++) {
      const f = some(), s = some(), [f2, s2] = TableOps.cross(TableOps.lines(f), TableOps.lines(s)), start = [[0, 1, 2, 3, 4, 5], [0, 1, 2, 3, 4, 5]];
      assert.deepStrictEqual(play(play(start, [f], 'f'), TableOps.structs(s2), 's'), play(play(start, [s], 's'), TableOps.structs(f2), 'f'), JSON.stringify([f, s]));
    }
  }

  /* ---- Einbettung: nur Sichtbares einer Tabelle, nur geprüfte Adressen und Bilder ---- */
  {
    const embeds = require('../lib/embeds');
    const png = 'data:image/png;base64,AAAA', svg = 'data:image/svg+xml;base64,AAAA';
    const at = (id, type, o) => ({ id, type, x: 0, y: 0, w: 10, h: 10, z: 1, ...o });
    const b = board([
      at('t', 'table', { rows: 1, cols: 2, cells: [['a', 'b', 'GEHEIM'], ['GEHEIM']], styles: [[null, null, { c: 'GEHEIM' }], [{ c: 'GEHEIM' }]], colW: [0.5, 0.3, 0.2] }),
      at('i1', 'image', { src: png }), at('i2', 'image', { src: 'https://fremd.example/x.png' }), at('i3', 'image', { src: ['x'] }), at('l1', 'link', { url: 'https://a.example/', src: svg }), at('l2', 'link', { url: 'javascript:alert(1)', src: png }),
      ...['https://a.example/x', 'example.org/x', 'javascript:alert(1)', ' MAILTO:a@example.org', 'data:text/html,x', 5].map((link, i) => at('n' + i, 'sticky', { text: 'abc', link, runs: [{ s: 0, e: 1, b: true, l: link }] })),
    ]);
    const els = Object.fromEntries(JSON.parse(JSON.stringify(embeds.content(b, null))).elements.map((e) => [e.id, e]));
    assert.ok(!JSON.stringify(els).includes('GEHEIM') && !els.t.colW, JSON.stringify(els.t));
    assert.deepStrictEqual([els.i1.src, els.i2.src, els.i3.src, els.l1.src, els.l2.src, els.l1.url, els.l2.url], [png, undefined, undefined, undefined, png, 'https://a.example/', undefined]);
    assert.deepStrictEqual([0, 1, 2, 3, 4, 5].map((i) => [!!els['n' + i].link, !!els['n' + i].runs[0].l, els['n' + i].runs[0].b]), [[true, true, true], [true, true, true], ...Array(4).fill([false, false, true])]);
  }

  /* ---- Einbettung: gemeinsamer Aufbau, Verdrängung und Grenzen ---- */
  {
    const embeds = require('../lib/embeds'), settings = require('../lib/settings'), auth = require('../lib/auth');
    const real = { get: settings.get, one: db.one, see: boards.isPublic, now: Date.now };
    settings.get = async () => ({ collab: { boardEmbeds: true, boardEmbedSites: 'a.example.org', linkMax: 'edit', linkPasswordRequired: false } });
    const rows = new Map(), token = (n) => String(n).padStart(32, 'a');
    const embed = (n, b, frame = null) => rows.set(auth.sha256(token(n)), { id: n, board_id: b.id, frame_id: frame, used_at: new Date() });
    db.one = async (sql, p) => (/board_embeds/.test(sql) && rows.get(p[0])) || null;
    let builds = 0;
    boards.isPublic = (b, el) => {
      if (el.id === 'zaehler') builds++;
      return real.see(b, el);
    };
    let shift = 0;
    Date.now = () => real.now() + shift;
    // Bilddaten, die sich nicht packen lassen: Zwei solcher Boards passen hier nicht zugleich in den Speicher
    const room = embeds.LIMITS.cache;
    embeds.LIMITS.cache = 24 * 1024 * 1024;
    const image = (id) => ({ id, type: 'image', x: 0, y: 0, w: 10, h: 10, z: 1, src: 'data:image/png;base64,' + require('crypto').randomBytes(8 * 1024 * 1024).toString('base64') });
    const small = (id = 'zaehler') => ({ id, type: 'sticky', x: 0, y: 0, w: 10, h: 10, text: 'x', z: 1 });
    const one = board([small(), image('i1'), image('i2')]), two = board([small(), image('i3'), image('i4')]), few = board([small()]);
    [[1, one], [2, one], [3, two], [4, few]].forEach(([n, b]) => embed(n, b));
    const ask = (n, known, ip = 'ip-a') => embeds.answer(token(n), { known, packed: true, ip });
    const got = await Promise.all([ask(1), ask(2), ask(1)]);
    assert.strictEqual(builds, 1, 'gleichzeitige Abrufe und zwei Einbettungen desselben Boards: ein Aufbau');
    assert.ok(got[0].body && got[0].body === got[1].body && got[0].etag === got[2].etag);
    const other = await ask(3);
    assert.strictEqual(builds, 2);
    // „one“ ist verdrängt: Wer den Stand schon hat, löst trotzdem keinen Aufbau aus, auch nicht nach Ablauf der fünf Sekunden
    for (const wait of [0, 6000]) {
      shift += wait;
      assert.strictEqual((await ask(1, got[0].etag)).body, undefined, 'unverändert ohne Inhalt');
      assert.strictEqual((await ask(3, other.etag)).body, undefined);
    }
    assert.strictEqual(builds, 2, 'Unverändertes braucht den Inhalt nicht');
    assert.ok((await ask(2)).body.equals(got[0].body));
    assert.strictEqual(builds, 3, 'verdrängter Inhalt entsteht neu');
    // Wer nicht gepackt fragt, bekommt denselben Inhalt aus dem gemerkten
    const bare = await embeds.answer(token(2), { packed: false, ip: 'ip-a' });
    assert.ok(builds === 3 && bare.body.equals(require('zlib').gunzipSync(got[0].body)), 'ungepackt');
    embeds.LIMITS.cache = room;
    // Geändert: höchstens alle fünf Sekunden ein Aufbau
    const first = await ask(4);
    builds = 0;
    for (let i = 0; i < 5; i++) {
      few.seq++;
      await ask(4, first.etag);
    }
    assert.strictEqual(builds, 0, 'innerhalb der Frist kein neuer Aufbau');
    shift += 6000;
    assert.strictEqual((await ask(4, first.etag)).body, undefined, 'neuer Stand, gleicher Inhalt');
    assert.strictEqual(builds, 1);
    // Grenzen: gezählt wird vor dem Aufbau, Unverändertes zählt nicht mit
    const stop = (n, known, ip) => assert.rejects(ask(n, known, ip), (e) => e.status === 429);
    for (let i = 0; i < embeds.LIMITS.ip; i++) await ask(4, null, 'ip-b');
    few.seq++;
    shift += 6000;
    builds = 0;
    await stop(4, null, 'ip-b');
    assert.strictEqual(builds, 0, 'abgelehnt vor dem Aufbau');
    assert.ok((await ask(4, null, 'ip-c')).body, 'andere Herkunft nicht betroffen');
    assert.strictEqual((await ask(4, first.etag, 'ip-b')).body, undefined, 'Unverändertes geht weiter');
    auth.rateLimit('embed-one:4', Infinity, embeds.LIMIT_MS, embeds.LIMITS.one);
    await stop(4, null, 'ip-d');
    assert.ok((await ask(1, null, 'ip-d')).body, 'andere Einbettung nicht betroffen');
    auth.rateLimit('embed-bytes:ip-e', Infinity, embeds.LIMIT_MS, embeds.LIMITS.bytes - 1000);
    await stop(1, null, 'ip-e');
    // Widerruf wirkt sofort, auch wenn der Inhalt noch im Speicher liegt und eine andere Einbettung ihn teilt
    rows.delete(auth.sha256(token(1)));
    await assert.rejects(ask(1, got[0].etag), (e) => e.status === 404);
    assert.strictEqual((await ask(2, got[0].etag)).etag, got[0].etag);
    Date.now = real.now;
    settings.get = real.get;
    db.one = real.one;
    boards.isPublic = real.see;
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
  /* ---- Gestaltung von Bildern ---- */
  {
    const pic = { id: 'p1', type: 'image', x: 0, y: 0, w: 100, h: 100, src: 'data:image/png;base64,iVBORw0KGgo=', z: 1, author: '' };
    const b = board([pic, { id: 'n1', type: 'sticky', x: 0, y: 0, w: 100, h: 100, text: 'a', z: 1, author: '' }]);
    const ed = person(b, 2, 'editor');
    const set = (o) => {
      send(b, ed, { op: 'upsert', el: { ...pic, ...o } });
      const { borderColor, borderWidth, borderOpacity, radius, mask, origW } = b.elements.get('p1');
      return JSON.parse(JSON.stringify({ borderColor, borderWidth, borderOpacity, radius, mask, origW }));
    };
    assert.deepStrictEqual(set({ borderColor: '#ff0000', borderWidth: 4, borderOpacity: 0.5, radius: 12, mask: 'circle', origW: 800 }), { borderColor: '#ff0000', borderWidth: 4, borderOpacity: 0.5, radius: 12, mask: 'circle', origW: 800 });
    assert.deepStrictEqual(set({ borderWidth: 1e9, borderOpacity: 0, radius: 1e300, origW: -5 }), { borderWidth: 40, borderOpacity: 0.1, radius: 500, origW: 1 }, 'Zahlen sind begrenzt');
    assert.deepStrictEqual(set({ borderColor: '"/><script>', borderWidth: '4" onload="x', borderOpacity: null, radius: [5], mask: 'url(#x)', origW: true }), {}, 'Unsinn entfällt');
    send(b, ed, { op: 'upsert', el: { ...b.elements.get('n1'), radius: 5, borderWidth: 5, borderColor: '#ff0000', fileId: 'datei-1234', mask: 'circle', origW: 5 } });
    assert.ok(['radius', 'borderWidth', 'borderColor', 'fileId', 'mask', 'origW'].every((k) => !(k in b.elements.get('n1'))), 'nur an Bildern');
    // Feldänderung ohne die Bilddaten, wie sie der Browser sendet
    set({ radius: 5 });
    send(b, ed, { op: 'patch', id: 'p1', set: { borderWidth: 99 }, unset: ['radius'] });
    assert.ok(b.elements.get('p1').borderWidth === 40 && !('radius' in b.elements.get('p1')) && b.elements.get('p1').src === pic.src, 'Feldänderung wird ebenso geprüft');

    const E = require('../lib/api-elements');
    // Die Beschreibung sagt „link“ nur dort zu, wo der Server es annimmt
    const yaml = require('fs').readFileSync(require('path').join(__dirname, '../docs/openapi.yaml'), 'utf8').split(/^(?=    [A-Z]\w+:$)/m);
    for (const type of E.TYPES) {
      const block = yaml.find((x) => x.includes(`type: { const: ${type} }`));
      let takes = true;
      try {
        E.forPatch({ id: 'a', type }, { link: 'https://example.org' });
      } catch {
        takes = false;
      }
      assert.strictEqual(!!block?.includes('schemas/Linked"'), takes, `openapi.yaml: link bei ${type}`);
    }
    const made = E.forCreate({ type: 'image', x: 0, y: 0, src: pic.src, borderColor: '#00ff00', borderWidth: 3, borderOpacity: 0.4, cornerRadius: 9, mask: 'circle' });
    assert.ok(made.radius === 9 && made.mask === 'circle' && made.borderWidth === 3);
    const out = E.toApi({ ...made, id: 'p1', origW: 900 });
    assert.ok(out.cornerRadius === 9 && out.borderOpacity === 0.4 && out.borderColor === '#00ff00' && !('origW' in out) && !('radius' in out));
    for (const o of [{ borderWidth: 41 }, { borderOpacity: 0 }, { cornerRadius: 501 }, { mask: 'star' }, { borderColor: 'x' }, { origW: 5 }]) assert.throws(() => E.forCreate({ type: 'image', x: 0, y: 0, src: pic.src, ...o }), (e) => e.status === 400, JSON.stringify(o));
  }

  /* ---- Anhangsliste: Sichtbarkeit und Löschen, Datenbank nachgestellt ---- */
  {
    const files = require('../lib/files');
    const file = (id, fileId, x = 0, o = {}) => ({ id, type: 'file', x, y: 10, w: 100, h: 100, fileId, name: 'x.pdf', z: 1, author: '', ...o });
    const b = board([frame('zu', 5000, { concealed: true }), file('offen', 'datei-offen'), file('versteckt', 'datei-versteckt', 5010), file('beides1', 'datei-beides'), file('beides2', 'datei-beides', 5120), file('fest', 'datei-fest', 0, { locked: true })]);
    const rows = ['offen', 'versteckt', 'beides', 'fest', 'lose'].map((n) => ({ id: 'datei-' + n, name: `${n}.pdf`, size: 7, created_at: new Date(), created_by: '2', display_name: 'P2' }));
    let kept = false;
    const real = { query: db.query, one: db.one }, gone = [];
    db.query = async (sql, args) => {
      if (/^DELETE FROM board_files/.test(sql)) gone.push(args[1]);
      return { rows: /FROM board_files f/.test(sql) ? rows : [], rowCount: 0 };
    };
    db.one = async (sql, args) => (/AS kept/.test(sql) ? { kept } : /FROM board_files/.test(sql) ? rows.find((r) => r.id === args[1]) || null : null);
    const names = async (uid, role) => (await files.list(b, uid, role)).map((f) => f.name.replace('.pdf', ''));
    assert.deepStrictEqual(await names('1', 'owner'), ['offen', 'versteckt', 'beides', 'fest', 'lose']);
    assert.deepStrictEqual(await names('3', 'viewer'), ['offen', 'beides', 'fest'], 'verborgene und unbenutzte Dateien anderer fehlen');
    assert.deepStrictEqual(await names('2', 'editor'), ['offen', 'beides', 'fest', 'lose'], 'die eigene unbenutzte Datei erscheint, die in einem verborgenen Bereich nicht');
    const both = (await files.list(b, '3', 'viewer')).find((f) => f.id === 'datei-beides');
    assert.deepStrictEqual(both.places, ['beides1'], 'nur sichtbare Fundstellen, auch nicht als Zahl');
    assert.ok((await files.list(b, '3', 'editor')).every((f) => !f.canDelete) && (await files.list(b, '2', 'editor')).every((f) => f.canDelete) && (await files.list(b, '2', 'viewer')).every((f) => !f.canDelete));

    // Eine Zeile mit altem Datum: Gerade Hochgeladenes hat eine Schonfrist
    for (const r of rows) r.created_at = new Date(Date.now() - 3600e3);
    const who = (uid, role) => ({ uid, role, user: { name: 'P' + uid, color: '#000', clientId: null } });
    const refused = (id, p, opts, status, code) => assert.rejects(files.remove(b, 'datei-' + id, p, opts), (e) => e.status === status && e.code === code, `${id} ${status}`);
    const all = { elements: true, force: true };
    await refused('versteckt', who('2', 'editor'), all, 404);
    await refused('lose', who('3', 'editor'), all, 404);
    await refused('offen', who('3', 'editor'), all, 403);
    await refused('offen', who('2', 'viewer'), all, 403);
    await refused('beides', who('2', 'editor'), all, 409, 'file_needed');
    await refused('fest', who('1', 'owner'), all, 409, 'locked');
    await refused('offen', who('2', 'editor'), {}, 409, 'file_used');
    kept = true;
    await refused('offen', who('2', 'editor'), all, 409, 'file_needed');
    await refused('offen', who('1', 'owner'), { elements: true }, 409, 'file_kept');
    kept = false;
    b.session.moderation = { active: true, editLock: true, facilitators: [] };
    await refused('offen', who('2', 'editor'), all, 409, 'locked');
    b.session.moderation = null;
    b.archived = true;
    await refused('offen', who('1', 'owner'), all, 403);
    b.archived = false;
    assert.ok(!gone.length && ['offen', 'versteckt', 'beides1', 'beides2', 'fest'].every((id) => b.elements.has(id)), 'Abgelehntes ändert nichts');
    const watch = person(b, 9, 'viewer');
    await files.remove(b, 'datei-offen', who('2', 'editor'), { elements: true });
    assert.ok(!b.elements.has('offen') && gone.join() === 'datei-offen' && watch.res.got.some((o) => o.op === 'delete' && o.id === 'offen'), 'Element verschwindet bei allen');
    kept = true;
    await files.remove(b, 'datei-beides', who('1', 'owner'), all);
    assert.ok(!b.elements.has('beides1') && !b.elements.has('beides2') && gone.length === 2, 'Besitzer löscht auch, was noch gebraucht wird');
    kept = false;
    // Ganz oder gar nicht: Ein gesperrtes Element unter mehreren verhindert alles
    const add = (name, ...els) => {
      rows.push({ id: 'datei-' + name, name: name + '.pdf', size: 7, created_at: new Date(Date.now() - 3600e3), created_by: '2', display_name: 'P2' });
      els.forEach((e) => b.elements.set(e.id, e));
    };
    b.session.layers = [{ id: 'l_fest', name: 'Fest', locked: true }];
    add('ebene', file('e1', 'datei-ebene'), file('e2', 'datei-ebene', 300, { layer: 'l_fest' }));
    add('mod', file('m1', 'datei-mod'), file('m2', 'datei-mod', 300, { modLock: true }));
    await refused('ebene', who('1', 'owner'), all, 409, 'locked');
    await refused('mod', who('2', 'editor'), all, 409, 'locked');
    assert.ok(['e1', 'e2', 'm1', 'm2'].every((id) => b.elements.has(id)) && gone.length === 2, 'gemischter Fall: nichts verschwindet');
    await files.remove(b, 'datei-mod', who('1', 'owner'), all);
    assert.ok(!b.elements.has('m1') && !b.elements.has('m2'), 'der Besitzer darf trotz Sperre der Moderation');
    // Verbinder verschwinden mit
    add('linie', file('k', 'datei-linie'), card('ziel'), { id: 'v', type: 'connector', from: { id: 'k' }, to: { id: 'ziel' }, z: 2 }, { id: 'v2', type: 'connector', from: { id: 'ziel' }, to: { x: 1, y: 1 }, z: 2 });
    await files.remove(b, 'datei-linie', who('2', 'editor'), { elements: true });
    assert.ok(!b.elements.has('v') && b.elements.has('v2') && b.elements.has('ziel'), 'angeschlossene Verbinder verschwinden mit');
    // Eben Gelöschtes, das noch nicht in der Datenbank steht
    add('korb');
    b.trash.set('weg', { el: file('weg', 'datei-korb') });
    const { flushBoard } = boards;
    b.flushing = false;
    boards.flushBoard = async () => {};
    await refused('korb', who('2', 'editor'), all, 409, 'file_needed');
    await refused('korb', who('1', 'owner'), { elements: true }, 409, 'file_kept');
    boards.flushBoard = flushBoard;
    b.trash.clear();
    // Gerade hochgeladen, noch nicht abgelegt
    add('neu');
    rows.at(-1).created_at = new Date();
    await refused('neu', who('1', 'owner'), all, 409, 'file_fresh');
    await files.remove(b, 'datei-neu', who('2', 'editor'), all);

    // Wer eine Datei an ein Element hängen darf
    const known = (...list) => new Map(list.map((x) => [x, { id: x, by: '2', open: [] }]));
    const ed = { ...person(b, 3, 'editor'), files: known('datei-ebene', 'datei-geheim', 'datei-andere', 'datei-frei') };
    const put = (el, by = ed) => send(b, by, { op: 'upsert', el });
    add('geheim', file('g1', 'datei-geheim', 5010));
    put(file('neu1', 'datei-ebene'));
    put(file('neu2', 'datei-geheim'));
    put(file('neu3', 'datei-fremdes-board'));
    put(file('neu4', 'datei-frei'));
    put(file('neu5', 'datei-ebene'), { ...ed, files: undefined });
    assert.deepStrictEqual(['neu1', 'neu2', 'neu3', 'neu4', 'neu5'].map((id) => b.elements.get(id).fileId), ['datei-ebene', undefined, undefined, undefined, undefined], 'nur Dateien dieses Boards, die die Person sehen kann');
    // Ohne Element auf dem Board: hochladende Person, Besitzer, und wer sie schon vor sich hatte
    const may = (uid, role, more = {}, at = b) => boards.mayOpenFile(at, { id: 'datei-frei', by: '2', open: [], ...more }, uid, role);
    assert.deepStrictEqual([may('2', 'editor'), may('1', 'owner'), may('3', 'editor'), may('3', 'editor', { open: ['aufbewahrt'] }), may('3', 'editor', { by: null })], [true, true, false, false, false], 'Datei ohne Element');
    boards.showedFile(b, '3', 'datei-frei');
    assert.ok(may('3', 'viewer') && !may('4', 'viewer'), 'nur wem ein alter Stand sie zeigte');
    add('versteckt', file('v1', 'datei-frei', 5010));
    assert.ok(!may('3', 'viewer', { open: ['aufbewahrt'] }) && !may('2', 'editor') && may('1', 'owner'), 'liegt sie im verborgenen Bereich, zählt nur das');
    b.elements.delete('v1');
    b.shownFiles.clear();
    // Eben offen gelöscht: Ausschneiden und Einfügen geht für alle, die sie sahen. Verborgen gelöscht: nur für die Moderation
    add('schnitt', file('s1', 'datei-frei'), file('s2', 'datei-tief', 5010));
    send(b, who('1', 'owner'), { op: 'delete', id: 's1' }, { op: 'delete', id: 's2' });
    assert.ok(!may('3', 'editor') && !may('9', 'viewer', { open: ['aufbewahrt'] }) && !may('3', 'editor', { id: 'datei-tief' }) && may('1', 'owner', { id: 'datei-tief' }), 'nach dem Löschen öffnet sie niemand sonst');
    ed.files.set('datei-tief', { id: 'datei-tief', by: '2', open: [] });
    put(file('s1', 'datei-frei'));
    put(file('s1-kopie', 'datei-frei'));
    put(file('s2', 'datei-tief'));
    assert.ok(!b.elements.has('s2'), 'die Kennung des verborgen Gelöschten bleibt der Moderation');
    put(file('s2-kopie', 'datei-tief'));
    assert.deepStrictEqual(['s1', 's1-kopie', 's2-kopie'].map((id) => b.elements.get(id).fileId), ['datei-frei', 'datei-frei', undefined], 'zurückholen darf es, wer bearbeitet');
    assert.ok(may('3', 'editor'), 'danach öffnen es wieder alle');
    for (const id of ['s1', 's1-kopie', 's2-kopie']) b.elements.delete(id);
    ed.files.set('datei-frei', { id: 'datei-frei', by: '2', open: ['aufbewahrt'] });
    put(file('s3', 'datei-frei'));
    assert.strictEqual(b.elements.get('s3').fileId, 'datei-frei', 'auch nach dem Entladen des Boards (Aufbewahrung)');
    b.elements.delete('s3');
    ed.files.set('datei-frei', { id: 'datei-frei', by: '2', open: [] });
    b.deletedMeta.clear();
    const back = send(b, ed, { op: 'patch', id: 'neu1', set: { fileId: 'datei-geheim', x: 7 } });
    assert.ok(b.elements.get('neu1').fileId === 'datei-ebene' && b.elements.get('neu1').x === 0 && back.revert[0].el.fileId === 'datei-ebene', 'auch nicht nachträglich');
    send(b, ed, { op: 'patch', id: 'neu1', set: { x: 9 } });
    assert.ok(b.elements.get('neu1').x === 9 && b.elements.get('neu1').fileId === 'datei-ebene', 'andere Änderungen gehen');
    send(b, ed, { op: 'delete', id: 'neu1' });
    put(file('neu1', 'datei-ebene'));
    assert.strictEqual(b.elements.get('neu1').fileId, 'datei-ebene', 'Rückgängig behält die Datei');
    // Rückgängig auch, wenn die Datei inzwischen nur noch in einem verborgenen Bereich liegt
    add('nur', file('sicht', 'datei-nur'), file('zu2', 'datei-nur', 5020));
    ed.files.set('datei-nur', { id: 'datei-nur', by: '2', open: [] });
    send(b, ed, { op: 'delete', id: 'sicht' });
    put(file('anders', 'datei-nur'));
    put(file('sicht', 'datei-nur'));
    assert.ok(!b.elements.get('anders').fileId && b.elements.get('sicht').fileId === 'datei-nur', 'das eigene gelöschte Element ja, ein neues nicht');
    // Eine gelöschte Datei hängt danach niemand mehr an, auch nicht mit einer älteren Prüfung
    add('eben', file('eb', 'datei-eben'));
    ed.files.set('datei-eben', { id: 'datei-eben', by: '2', open: [] });
    await files.remove(b, 'datei-eben', who('1', 'owner'), all);
    put(file('spaet', 'datei-eben'));
    assert.ok(!b.elements.get('spaet').fileId, 'gleichzeitig gelöschte Datei');
    // Ein privater Beitrag wird nicht zur Datei: Der Besitzer sähe ihn nicht und könnte die Datei nie löschen
    b.session.privateMode = { active: true, by: 'P1', byId: '1', startedAt: 1, anonymous: false };
    put({ id: 'priv', type: 'sticky', x: 900, y: 900, w: 100, h: 100, text: 'geheim', z: 1, author: '' });
    assert.strictEqual(b.elements.get('priv').priv, '3');
    put(file('priv', 'datei-frei'));
    send(b, ed, { op: 'patch', id: 'priv', set: { type: 'file', fileId: 'datei-frei' } }, { op: 'patch', id: 'neu4', set: { type: 'sticky', text: 'x' } });
    assert.ok(b.elements.get('priv').type === 'sticky' && !b.elements.get('priv').fileId && b.elements.get('neu4').type === 'file', 'kein Wechsel von oder zu einer Datei');
    // Altbestand: Der Besitzer erfährt, woran es liegt
    add('alt', file('alt1', 'datei-alt', 0, { priv: '3' }), file('alt2', 'datei-alt'));
    await refused('alt', who('1', 'owner'), all, 409, 'file_private');
    b.session.privateMode = null;
    // Fehlende Dateien in einer Version
    db.query = async () => ({ rows: [{ id: 'da-ist-sie' }] });
    const old = [file('a', 'da-ist-sie'), file('b', 'geloescht1', 0, { preview: true })];
    await files.dropMissing(b.id, old);
    assert.ok(old[0].fileId && !old[1].fileId && !old[1].preview);
    Object.assign(db, real);
  }
  /* ---- Dateien an Karten: Vermerke für Rückgängig verschaffen später keinen Zugriff ---- */
  {
    const files = require('../lib/files'), deletedElements = require('../lib/deleted-elements'), { cardFileKeys, fileIdsOf, withoutCardFiles } = require('../lib/sanitize');
    const F = 'datei-eins', key = `af_${F}`, facts = (id, open = []) => ({ id, by: '9', open, name: 'a.pdf', mime: 'application/pdf', size: 7, at: 1 }), field = { [key]: { at: 1, mime: 'application/pdf', name: 'a.pdf', size: 7 } };
    const make = (...els) => {
      const b = board([card('k', field), frame('bereich', 0, { w: 400, h: 300 }), ...els]);
      const known = () => new Map([[F, facts(F)]]), as = (uid, role) => Object.assign(person(b, uid, role), { files: known() });
      const own = as(1, 'owner'), anna = as(2, 'editor'), karl = as(3, 'editor');
      const opens = (who, open) => boards.mayOpenFile(b, facts(F, open), who.uid, who.role), has = (id) => !!b.elements.get(id)?.[key];
      const attach = (who, id = 'neu') => {
        if (!b.elements.has(id)) send(b, own, { op: 'upsert', el: card(id, { x: 2000 }) });
        send(b, who, { op: 'patch', id, set: { [key]: { name: 'x' } } });
        const ok = has(id);
        if (ok) send(b, own, { op: 'patch', id, set: {}, unset: [key] });
        return ok;
      };
      const loosen = (who, id = 'k') => send(b, who, { op: 'patch', id, set: {}, unset: [key] }), hide = (on = true) => send(b, own, { op: 'patch', id: 'bereich', set: { concealed: on } });
      return { b, own, anna, karl, opens, has, attach, loosen, hide };
    };
    {
      // Lösen, rückgängig, verbergen, verborgen löschen
      const t = make();
      t.loosen(t.anna);
      assert.ok(t.opens(t.anna) && !t.opens(t.karl), 'Gegenprobe: gelöst öffnet sie, wer sie löste');
      send(t.b, t.anna, { op: 'patch', id: 'k', set: field });
      assert.ok(t.has('k') && !t.b.detachedFiles.size, 'wieder an der Karte: kein Vermerk mehr');
      boards.showedFile(t.b, '3', F); // Karl sah einen alten Stand
      t.hide();
      assert.ok(!t.opens(t.anna) && !t.opens(t.karl) && !t.attach(t.anna) && t.opens(t.own));
      send(t.b, t.own, { op: 'delete', id: 'k' });
      assert.ok(!t.opens(t.anna) && !t.opens(t.karl) && !t.attach(t.anna) && !t.attach(t.karl), 'verborgen gelöscht: weder zu öffnen noch anzuhängen');
      assert.ok(t.attach(t.own), 'der Besitzer schon');
    }
    {
      // Gelöst und erst danach an eine verborgene Karte gehängt; ebenso ein Vermerk an einer Karte, die verborgen wird
      const t = make(card('zwei', { x: 100, y: 100 }), card('drei', { x: 900 }));
      send(t.b, t.own, { op: 'patch', id: 'drei', set: field });
      t.loosen(t.anna, 'drei');
      t.hide();
      assert.ok(!t.b.detachedFiles.has(`drei|${F}`) && !t.attach(t.anna, 'drei'), 'wird die Datei verborgen, gilt der ältere Vermerk nicht mehr');
      const u = make();
      u.loosen(u.anna);
      u.hide();
      assert.ok(!u.opens(u.anna) && !u.attach(u.anna), 'Karte mit Vermerk verborgen');
      send(u.b, u.own, { op: 'patch', id: 'k', set: field });
      assert.ok(u.has('k'), 'die Moderation holt den Anhang zurück');
      // Wieder aufgedeckt gilt der Vermerk von vorher: Rückgängig holt den Anhang zurück. War die Datei inzwischen in etwas Verborgenem, nicht.
      const undo = (t) => {
        send(t.b, t.anna, { op: 'patch', id: 'k', set: field });
        return t.has('k');
      };
      const w = make();
      w.loosen(w.anna);
      w.hide();
      w.hide(false);
      assert.ok(w.opens(w.anna) && !w.opens(w.karl) && undo(w), 'verborgen und wieder aufgedeckt');
      const vault = (t) => send(t.b, t.own, { op: 'upsert', el: frame('zwei', 1000, { w: 400, h: 300, concealed: true }) }, { op: 'upsert', el: card('tresor', { x: 1100, y: 100 }) });
      const secret = card('geheim', { x: 100, y: 100, ...field }), away = card('geheim', { x: 2000, ...field }), all = [key];
      const between = {
        'liegt noch in etwas Verborgenem': (t) => (t.hide(), send(t.b, t.own, { op: 'upsert', el: frame('zwei', 1000, { w: 400, h: 300, concealed: true }) }, { op: 'upsert', el: { ...secret, x: 1100 } }), t.hide(false)),
        'hing verborgen an einer anderen Karte': (t) => (t.hide(), send(t.b, t.own, { op: 'upsert', el: secret }), send(t.b, t.own, { op: 'patch', id: 'geheim', set: {}, unset: all }), t.hide(false)),
        'zugleich mit einer anderen Karte verborgen': (t) => (send(t.b, t.own, { op: 'upsert', el: away }), send(t.b, t.own, { op: 'patch', id: 'geheim', set: { x: 100, y: 100 } }, { op: 'patch', id: 'bereich', set: { concealed: true } }), send(t.b, t.own, { op: 'patch', id: 'geheim', set: {}, unset: all }), t.hide(false)),
        'verborgen angehängt und gelöst': (t) => (t.hide(), send(t.b, t.own, { op: 'patch', id: 'k', set: field }), t.loosen(t.own), t.hide(false)),
        // Hier ist die Karte selbst nie verborgen, oder das Verborgene lag schon da
        'hing an etwas längst Verborgenem': (t) => (vault(t), t.hide(), send(t.b, t.own, { op: 'patch', id: 'tresor', set: field }), t.hide(false), send(t.b, t.own, { op: 'patch', id: 'tresor', set: {}, unset: all })),
        'hing an etwas längst Verborgenem, die Karte war nie verborgen': (t) => (vault(t), send(t.b, t.own, { op: 'patch', id: 'tresor', set: field }), send(t.b, t.own, { op: 'patch', id: 'tresor', set: {}, unset: all })),
        'in einem Paket an Verborgenes und wieder ab': (t) => (vault(t), send(t.b, t.own, { op: 'upsert', el: card('tresor', { x: 1100, y: 100, ...field }) }, { op: 'upsert', el: card('tresor', { x: 1100, y: 100 }) })),
        'verborgen angelegt und im selben Paket gelöst': (t) => (vault(t), send(t.b, t.own, { op: 'upsert', el: { ...secret, x: 1100 } }, { op: 'upsert', el: card('geheim', { x: 1100, y: 100 }) })),
        'verborgen angelegt und im selben Paket gelöscht': (t) => (vault(t), send(t.b, t.own, { op: 'upsert', el: { ...secret, x: 1100 } }, { op: 'delete', id: 'geheim' })),
        'aus dem Papierkorb zurück und im selben Paket gelöst': (t) => (vault(t), send(t.b, t.own, { op: 'upsert', el: { ...secret, x: 1100 } }), send(t.b, t.own, { op: 'delete', id: 'geheim' }), send(t.b, t.anna, { op: 'patch', id: 'k', set: field }), t.loosen(t.anna), send(t.b, t.own, { op: 'upsert', el: { ...secret, x: 1100 } }, { op: 'upsert', el: card('geheim', { x: 1100, y: 100 }) })),
        'verborgen gelöscht und zurück': (t) => (t.hide(), send(t.b, t.own, { op: 'delete', id: 'k' }), send(t.b, t.own, { op: 'upsert', el: card('k') }), t.hide(false)),
      };
      for (const [how, go] of Object.entries(between)) {
        const t = make();
        t.loosen(t.anna);
        go(t);
        assert.ok(t.b.elements.has('k') && !t.opens(t.anna) && !undo(t), how);
      }
      const z = make(card('offen', { x: 2000 }));
      z.loosen(z.anna);
      vault(z);
      send(z.b, z.own, { op: 'patch', id: 'offen', set: field }, { op: 'patch', id: 'tresor', set: { title: 'x' } });
      send(z.b, z.own, { op: 'patch', id: 'offen', set: {}, unset: all });
      assert.ok(z.opens(z.anna) && undo(z), 'Gegenprobe: an etwas Offenem gilt der Vermerk weiter');
      // Verbergen und lösen in einem Paket
      const v = make();
      send(v.b, v.own, { op: 'patch', id: 'bereich', set: { concealed: true } }, { op: 'patch', id: 'k', set: {}, unset: [key] });
      assert.ok(!v.has('k') && !v.attach(v.anna));
    }
    {
      // Offen gelöscht und im Papierkorb: bleibt zurückzuholen, auch wenn dieselbe Datei an anderer Stelle verborgen gelöscht wird
      const t = make(card('offen', { x: 900, ...field }));
      send(t.b, t.anna, { op: 'delete', id: 'offen' });
      t.hide();
      send(t.b, t.own, { op: 'delete', id: 'k' });
      assert.ok(!t.opens(t.anna), 'zu öffnen ist sie erst, wenn die Karte zurück ist');
      send(t.b, t.karl, { op: 'upsert', el: card('offen', { x: 900, ...field }) });
      assert.ok(t.has('offen'), 'eben gelöscht');
      // Der Stand aus der Datenbank ist älter: Das Element ist längst wieder da oder inzwischen verborgen gelöscht
      const u = make();
      u.hide();
      send(u.b, u.own, { op: 'delete', id: 'k' });
      u.karl.files.set(F, facts(F, ['k']));
      assert.ok(!u.attach(u.karl), 'überholte Zeile der Aufbewahrung');
      u.b.trash.clear();
      assert.ok(!u.attach(u.karl), 'auch nach dem Speichern');
      u.karl.files.set(F, facts(F, ['sonst']));
      assert.ok(u.attach(u.karl), 'Gegenprobe: anderes, offen gelöschtes Element');
    }
    {
      // Moderation löst den Anhang einer verborgenen Karte und gibt danach ab
      const t = make();
      t.b.session.moderation = { active: true, by: 'P1', byId: '1', facilitators: ['1', '2'], editLock: false };
      t.hide();
      send(t.b, t.anna, { op: 'delete', id: 'k' });
      assert.ok(!t.b.elements.has('k') && t.opens(t.anna), 'Gegenprobe: moderiert noch');
      t.b.session.moderation = null;
      assert.ok(!t.opens(t.anna) && !t.attach(t.anna), 'nur solange die Person moderiert');
    }
    {
      // Nach einem Neustart: Wer nicht zurückholen darf, öffnet durch den Versuch nichts
      const real = { query: db.query };
      const again = async (role, row, el = card('weg', field)) => {
        const b = board([]), who = Object.assign(person(b, 5, role), { files: new Map([[F, facts(F, row.concealed ? [] : ['weg'])]]) });
        b.keptGone = new Set(['weg']);
        if (row.concealed) b.hiddenGone = new Set(['weg']);
        db.query = async () => ({ rows: [{ id: 'weg', type: el.type, data: { ...el, reactions: { '👍': { 1: 'P1' } } }, owner_id: null, ...row }] });
        const ops = [{ op: 'upsert', el }];
        (await deletedElements.recall(b, ops, who.uid, role))();
        const noted = !!b.deletedMeta?.has('weg'), before = boards.mayOpenFile(b, facts(F), who.uid, role);
        send(b, who, ...ops);
        return { noted, before, back: !!b.elements.get('weg'), file: !!b.elements.get('weg')?.[key], after: boards.mayOpenFile(b, facts(F), who.uid, role) };
      };
      const note = { id: 'weg', type: 'sticky', x: 0, y: 0, w: 9, h: 9, text: 'x', z: 1, author: '' };
      assert.deepStrictEqual(await again('contributor', { concealed: false }), { noted: false, before: false, back: false, file: false, after: false }, 'Beiträge');
      assert.deepStrictEqual([(await again('contributor', { concealed: false, owner_id: 5 }, note)).noted, (await again('contributor', { concealed: false, owner_id: 6 }, note)).noted], [true, false], 'eigene Notiz, fremde Notiz');
      assert.deepStrictEqual(await again('editor', { concealed: false }), { noted: true, before: false, back: true, file: true, after: true }, 'Bearbeiten: erst, wenn die Karte wirklich zurück ist');
      assert.deepStrictEqual(await again('editor', { concealed: true }), { noted: false, before: false, back: false, file: false, after: false }, 'verborgen gelöscht');
      Object.assign(db, real);
    }
    {
      // Dateiliste: Vom anonymen Beitrag gelöst, nennt sie niemanden, außer der eigenen Person
      const t = make(), one = { query: db.query };
      db.query = async () => ({ rows: [{ id: F, name: 'a.pdf', size: 7, created_at: new Date(), created_by: 9, display_name: 'P9' }] });
      const by = async (uid, role) => (await files.list(t.b, uid, role)).map((f) => f.by);
      assert.deepStrictEqual(await by('1', 'owner'), ['P9'], 'Gegenprobe');
      t.b.elements.set('k', { ...t.b.elements.get('k'), anon: true });
      assert.deepStrictEqual(await by('1', 'owner'), [null]);
      t.loosen(t.own);
      assert.deepStrictEqual([await by('1', 'owner'), await by('9', 'editor')], [[null], ['P9']], 'gelöst');
      t.b.elements.set('k', { id: 'k', type: 'file', x: 0, y: 0, w: 9, h: 9, z: 1, fileId: F, anon: true });
      send(t.b, t.own, { op: 'delete', id: 'k' });
      assert.deepStrictEqual(await by('1', 'owner'), [null], 'gelöschte Kachel');
      Object.assign(db, one);
    }
    {
      // Anonymer Beitrag kopiert, Original gelöscht: Die Kopie nennt weiter niemanden. Ein Name, der schon da war, verschwindet nicht wegen etwas Verborgenem.
      const one = { query: db.query }, look = async (t) => {
        db.query = async () => ({ rows: [{ id: F, name: 'a.pdf', size: 7, created_at: new Date(), created_by: 9, display_name: 'P9' }] });
        const seen = [(await files.list(t.b, '3', 'editor'))[0]?.by, (await files.list(t.b, '9', 'editor'))[0]?.by];
        db.query = one.query;
        return seen;
      };
      const quiet = (...els) => {
        const t = make(...els);
        t.b.elements.delete('k');
        t.b.anonDeleted.add('a'); // So kommt ein Beitrag anonym an, ohne den Inkognito-Modus nachzuspielen
        t.nine = Object.assign(person(t.b, 9, 'editor'), { files: new Map([[F, facts(F)]]) });
        return t;
      };
      const tile = (id, o = {}) => ({ id, type: 'file', x: 2000, y: 0, w: 99, h: 99, z: 1, fileId: F, name: 'a.pdf', ...o }), kinds = { Karte: (id, o) => card(id, { x: 2000, ...field, ...o }), Kachel: tile };
      for (const [kind, el] of Object.entries(kinds)) {
        const t = quiet();
        send(t.b, t.nine, { op: 'upsert', el: el('a') });
        assert.ok(t.b.elements.get('a').anon, `${kind}: anonym`);
        send(t.b, t.karl, { op: 'upsert', el: el('b') });
        send(t.b, t.karl, { op: 'delete', id: 'a' });
        assert.ok(!t.b.elements.get('b').anon, 'die Kopie trägt einen Namen');
        assert.deepStrictEqual(await look(t), [null, 'P9'], `${kind}: Kopie ohne Original`);
        const plain = quiet();
        send(plain.b, plain.nine, { op: 'upsert', el: el('c') });
        assert.deepStrictEqual(await look(plain), ['P9', 'P9'], 'Gegenprobe: nie anonym');
      }
      // Offen mit Namen zu sehen, dazu privat oder verborgen anonym: Für andere ändert sich nichts, bis der Beitrag selbst zu sehen ist
      const t = quiet(tile('b'));
      t.b.elements.set('p', { ...tile('p'), anon: true, priv: '9', privName: '' });
      t.b.elements.set('v', { ...tile('v', { x: 50, y: 50 }), anon: true });
      t.hide();
      send(t.b, t.own, { op: 'patch', id: 'v', set: { x: 60 } });
      assert.deepStrictEqual([await look(t), !!t.b.newAnonFiles], [['P9', null], false], 'verborgen und privat');
      send(t.b, t.own, { op: 'delete', id: 'v' });
      assert.deepStrictEqual(await look(t), ['P9', null], 'verborgen gelöscht');
      send(t.b, t.nine, { op: 'reveal', ids: ['p'] });
      send(t.b, t.nine, { op: 'delete', id: 'p' });
      assert.deepStrictEqual(await look(t), [null, 'P9'], 'aufgedeckt, dann gelöscht');
      // Nur verborgen: gemerkt, denn eine Kopie der Moderation nennte sonst den Namen. Aufdecken zählt ebenso.
      const only = quiet();
      send(only.b, only.own, { op: 'patch', id: 'bereich', set: { concealed: true } }, { op: 'upsert', el: tile('a', { x: 50, y: 50 }) });
      send(only.b, only.own, { op: 'upsert', el: tile('b') });
      assert.deepStrictEqual(await look(only), [null, 'P9'], 'Kopie aus einem verborgenen Bereich');
      const freed = quiet(tile('b'));
      freed.b.elements.set('v', { ...tile('v', { x: 50, y: 50 }), anon: true });
      freed.b.elements.set('bereich', { ...freed.b.elements.get('bereich'), concealed: true });
      freed.hide(false);
      send(freed.b, freed.own, { op: 'delete', id: 'v' });
      assert.deepStrictEqual(await look(freed), [null, 'P9'], 'Bereich aufgedeckt');
      // Nie sichtbar gewesen: Privat und anonym angelegt, dann gelöscht oder gelöst. Hängt danach jemand die lose Datei an etwas mit Namen, nennt sie niemanden.
      const anonymous = { active: true, by: 'P1', byId: '1', startedAt: 1, anonymous: true }, loose = { op: 'patch', id: 'p', set: {}, unset: [`af_${F}`] }, gone = { op: 'delete', id: 'p' };
      const ways = {
        'privat gelöscht': (s, who) => send(s.b, who, gone), 'privat gelöst': (s, who) => send(s.b, who, loose), 'angelegt und gelöst in einem Paket': (s, who) => send(s.b, who, { op: 'upsert', el: kinds.Karte('p') }, { op: 'upsert', el: card('p', { x: 2000 }) }),
        'angelegt und gelöscht in einem Paket': (s, who) => send(s.b, who, { op: 'upsert', el: kinds.Karte('p') }, gone),
        'aufgedeckt und gelöscht in einem Paket': (s) => send(s.b, s.own, { op: 'privateMode', active: false }, gone), 'aufgedeckt und gelöst in einem Paket': (s) => send(s.b, s.own, { op: 'privateMode', active: false }, loose),
      };
      for (const [how, go] of Object.entries(ways)) for (const mode of [anonymous, { ...anonymous, anonymous: false }]) {
        const s = quiet();
        s.b.session.privateMode = mode;
        if (!how.startsWith('angelegt')) send(s.b, s.nine, { op: 'upsert', el: kinds.Karte('p') });
        go(s, s.nine);
        assert.ok(![...s.b.elements.values()].some((e) => e.id !== 'k' && JSON.stringify(e).includes(F)), `${how}: Datei ist los`);
        s.b.session.privateMode = null;
        send(s.b, s.own, { op: 'upsert', el: tile('b') });
        assert.deepStrictEqual(await look(s), [mode.anonymous ? null : 'P9', 'P9'], `${how}, ${mode.anonymous ? 'anonym' : 'Gegenprobe mit Namen'}`);
      }
      // Dieselbe Datei steht offen mit Namen da: Sonst verriete der verschwindende Name den privaten Beitrag
      for (const step of [gone, loose]) {
        const s = quiet(tile('b'));
        s.b.session.privateMode = anonymous;
        send(s.b, s.nine, { op: 'upsert', el: kinds.Karte('p') });
        send(s.b, s.nine, step);
        assert.deepStrictEqual([await look(s), !!s.b.newAnonFiles?.size], [['P9', 'P9'], false], `offen mit Namen, privat ${step.op}`);
      }
    }
    {
      // Privater Modus: Ein Anhang an einer leeren Karte ist ein Inhalt
      const t = make(card('leer', { x: 900, title: '' }), card('voll', { x: 1200, title: 'da' }));
      t.b.session.privateMode = { active: true, by: 'P1', byId: '1', startedAt: 1, anonymous: false };
      t.anna.files.set('datei-neu1', { ...facts('datei-neu1'), by: '2' });
      for (const id of ['leer', 'voll']) send(t.b, t.anna, { op: 'patch', id, set: { 'af_datei-neu1': { name: 'x' } } });
      assert.deepStrictEqual([t.b.elements.get('leer').priv, t.b.elements.get('voll').priv], ['2', undefined]);
      assert.ok(!boards.mayOpenFile({ ...t.b, elements: new Map([['leer', t.b.elements.get('leer')]]) }, facts('datei-neu1'), '3', 'editor'));
    }
    {
      // Alter Bestand: Unter dem Schlüssel steht kein Anhang
      const { plainFields } = require('../lib/sanitize'), api = require('../lib/api-elements'), odd = { 'af_datei-null': null, 'af_datei-text': 'x', 'af_datei-list': [1], 'af_datei-zahl': 3 };
      const el = card('k', { ...field, ...odd });
      assert.deepStrictEqual([cardFileKeys(el), fileIdsOf(el), api.toApi(el).attachments.length], [[key], [F], 1]);
      assert.ok(!Object.keys(withoutCardFiles(card('k', odd))).some((k) => k.startsWith('af_')));
      assert.deepStrictEqual(Object.keys(plainFields({ ...el, 'af_datei-leer': {} })).filter((k) => k.startsWith('af_')), [key, 'af_datei-leer'], 'beim Laden verworfen');
      assert.deepStrictEqual(plainFields(card('k', { 'af_datei-leer': {} }))['af_datei-leer'], { at: 0, mime: '', name: '', size: 0 });
    }
  }
  /* ---- Dateien an Karten: je Datei ein Feld, alle Angaben vom Server ---- */
  {
    const files = require('../lib/files'), publicContent = require('../lib/public-content'), { MAX_CARD_FILES } = require('../lib/sanitize');
    const facts = (id) => ({ id, by: '2', open: [], name: `${id}.pdf`, mime: 'application/pdf', size: 7, at: 1000 });
    const real = ({ name, mime, size, at }) => ({ at, mime, name, size });
    const field = (id) => ({ [`af_${id}`]: real(facts(id)) });
    const known = (...ids) => new Map(ids.map((id) => [id, facts(id)]));
    const lie = { name: '<b>falsch</b>.exe', mime: 'text/html', size: -1, at: 9, by: '1' };
    const b = board([card('k'), card('zu', { x: 5050, y: 10, ...field('datei-geheim') }), frame('bereich', 5000, { concealed: true }), card('fest', { modLock: true, ...field('datei-fest') })]);
    const ada = { ...person(b, 2, 'editor'), files: known('datei-eins', 'datei-zwei') }, bob = { ...person(b, 3, 'editor'), files: known('datei-geheim', 'datei-eins') }, watch = person(b, 4, 'viewer');
    const on = (id) => Object.keys(b.elements.get(id)).filter((k) => k.startsWith('af_')).map((k) => k.slice(3)).sort();
    const add = (who, id, ...fids) => send(b, who, { op: 'patch', id, set: Object.fromEntries(fids.map((f) => [`af_${f}`, lie])) });

    // Zwei Änderungen aus demselben Stand: Beide Anhänge bleiben. Gefälschtes ersetzt der Server und nennt es der Person.
    const first = add(ada, 'k', 'datei-eins');
    add(ada, 'k', 'datei-zwei');
    assert.deepStrictEqual(on('k'), ['datei-eins', 'datei-zwei']);
    assert.deepStrictEqual(b.elements.get('k')['af_datei-eins'], real(facts('datei-eins')), 'Angaben aus der Datenbank');
    assert.deepStrictEqual(first.revert[0].el['af_datei-eins'], real(facts('datei-eins')));
    assert.ok(!/falsch|text\/html/.test(JSON.stringify(watch.res.got)), 'Gefälschtes geht nicht hinaus');
    send(b, ada, { op: 'patch', id: 'k', set: { 'af_datei-eins': lie } });
    assert.deepStrictEqual(b.elements.get('k')['af_datei-eins'], real(facts('datei-eins')), 'auch nachträglich nicht zu ändern');
    // Einer entfernt, der andere ändert etwas anderes
    send(b, bob, { op: 'patch', id: 'k', set: {}, unset: ['af_datei-zwei'] });
    send(b, ada, { op: 'patch', id: 'k', set: { title: 'neu' } });
    assert.ok(on('k').join() === 'datei-eins' && b.elements.get('k').title === 'neu');

    // Rückgängig: wer es entfernte, und wer die Datei darf. Die Datei liegt nun nirgends mehr.
    const back = (who) => (add(who, 'k', 'datei-zwei'), on('k').includes('datei-zwei'));
    bob.files = known('datei-zwei', 'datei-geheim');
    assert.ok(back(bob), 'von allen Gesehenes holt zurück, wer bearbeitet');
    send(b, bob, { op: 'patch', id: 'k', set: {}, unset: ['af_datei-zwei'] });
    b.detachedFiles.clear();
    assert.ok(!back(bob) && back(ada), 'ohne Vermerk nur, wer sie hochlud');

    // Unerlaubtes entfällt einzeln, der Rest derselben Änderung gilt
    const mixed = send(b, bob, { op: 'patch', id: 'k', set: { title: 'zwei', 'af_datei-geheim': lie, 'af_datei-fremdes': lie } });
    assert.ok(b.elements.get('k').title === 'zwei' && on('k').join() === 'datei-eins,datei-zwei' && mixed.revert.length === 1 && !mixed.blocked, 'fremde und verborgene Kennung');
    assert.ok(!boards.mayOpenFile(b, facts('datei-geheim'), '2', 'editor') && boards.mayOpenFile(b, facts('datei-geheim'), '1', 'owner'), 'im verborgenen Bereich öffnet sie auch die hochladende Person nicht');
    assert.ok(boards.mayOpenFile(b, facts('datei-eins'), '4', 'viewer') && !boards.mayOpenFile(b, facts('datei-lose'), '4', 'viewer'), 'Betrachter öffnen, was an sichtbaren Karten hängt');

    // Nur an Karten, nur gültige Schlüssel
    const extra = send(b, ada, { op: 'upsert', el: { id: 'zettel', type: 'sticky', x: 0, y: 0, w: 9, h: 9, text: '', z: 1, author: '', 'af_datei-eins': lie } }, { op: 'patch', id: 'k', set: { af_kurz: lie, 'af_datei/../x': lie, 'af_datei-eins2': 'text' } });
    assert.ok(!('af_datei-eins' in b.elements.get('zettel')) && on('k').length === 2 && !extra.blocked);
    // Gesperrt und geprüft
    add(ada, 'fest', 'datei-eins');
    b.reviewLocks = new Set(['k']);
    send(b, ada, { op: 'patch', id: 'k', set: {}, unset: ['af_datei-eins'] });
    assert.ok(on('fest').join() === 'datei-fest' && on('k').length === 2, 'gesperrte und geprüfte Karte bleiben');
    b.reviewLocks = new Set();
    // Kommentierende und Ansehende
    for (const [uid, role] of [[7, 'commenter'], [8, 'viewer']]) add({ ...person(b, uid, role), files: known('datei-eins') }, 'fest', 'datei-eins');
    assert.deepStrictEqual(on('fest'), ['datei-fest']);

    // Obergrenze: Vorhandenes bleibt, was darüber hinausgeht, entfällt mit Meldung
    const many = Array.from({ length: MAX_CARD_FILES + 2 }, (_, i) => `datei-viel-${i}`);
    ada.files = known(...many, 'datei-spaet');
    send(b, ada, { op: 'upsert', el: card('voll', Object.fromEntries(many.slice(0, MAX_CARD_FILES - 1).map((f) => [`af_${f}`, lie]))) });
    const over = send(b, ada, { op: 'patch', id: 'voll', set: { title: 'voll', [`af_${many[MAX_CARD_FILES]}`]: lie, 'af_datei-spaet': lie } });
    assert.ok(on('voll').length === MAX_CARD_FILES && over.blocked === 'cardFiles' && b.elements.get('voll').title === 'voll', `Obergrenze: ${on('voll').length} ${over.blocked}`);
    send(b, ada, { op: 'patch', id: 'voll', set: { 'af_datei-spaet': lie }, unset: [`af_${many[0]}`] });
    assert.ok(on('voll').length === MAX_CARD_FILES, 'tauschen geht');

    // Löschen und Umwandeln: Rückgängig bringt die Anhänge zurück
    ada.files = known('datei-eins', 'datei-zwei');
    const whole = b.elements.get('k');
    send(b, ada, { op: 'delete', id: 'k' });
    b.elements.delete('fest');
    const other = { ...person(b, 6, 'editor'), files: known('datei-eins', 'datei-zwei') };
    send(b, other, { op: 'upsert', el: { ...whole } });
    assert.deepStrictEqual(on('k'), ['datei-eins', 'datei-zwei'], 'gelöschte Karte');
    send(b, ada, { op: 'upsert', el: { id: 'k', type: 'sticky', x: 0, y: 0, w: 99, h: 99, text: 'neu', z: 1, author: '' } });
    assert.ok(!Object.keys(b.elements.get('k')).some((k) => k.startsWith('af_')), 'umgewandelt');
    send(b, other, { op: 'upsert', el: { ...whole } });
    assert.deepStrictEqual(on('k'), ['datei-eins', 'datei-zwei'], 'Umwandeln rückgängig');
    // Nach einem Neustart kennt nur noch die Aufbewahrung den Anhang
    b.deletedMeta.clear();
    b.detachedFiles?.clear();
    b.elements.delete('k');
    boards.rememberDeleted(b, { ...whole }, null, false);
    send(b, other, { op: 'upsert', el: { ...whole } });
    assert.deepStrictEqual(on('k'), ['datei-eins', 'datei-zwei'], 'nach einem Neustart');

    // Datei löschen: Kachel weg, Karte bleibt
    const db1 = { query: db.query, one: db.one }, gone = [];
    const rows = ['datei-eins', 'datei-zwei', 'datei-geheim'].map((id) => ({ ...facts(id), created_at: new Date(Date.now() - 3600e3), created_by: '2', display_name: 'P2' }));
    db.query = async (sql, args) => (/^DELETE FROM board_files/.test(sql) && gone.push(args[1]), { rows: /FROM board_files f/.test(sql) ? rows : [], rowCount: 0 });
    db.one = async (sql, args) => (/AS kept/.test(sql) ? { kept: false } : /FROM board_files/.test(sql) ? rows.find((r) => r.id === args[1]) || null : null);
    const who = (uid, role) => ({ uid, role, user: { name: 'P' + uid, color: '#000', clientId: null } });
    b.elements.set('kachel', { id: 'kachel', type: 'file', x: 0, y: 0, w: 9, h: 9, fileId: 'datei-eins', name: 'x', z: 1, author: '' });
    assert.deepStrictEqual((await files.list(b, '4', 'viewer')).map((f) => [f.id, f.places]), [['datei-eins', ['k', 'kachel']], ['datei-zwei', ['k']]], 'Liste nennt Karten als Fundstelle, Verborgenes nicht');
    await files.remove(b, 'datei-eins', who('2', 'editor'), { elements: true });
    assert.ok(on('k').join() === 'datei-zwei' && !b.elements.has('kachel') && gone.join() === 'datei-eins', 'Karte bleibt ohne den Anhang');
    b.reviewLocks = new Set(['k']);
    await assert.rejects(files.remove(b, 'datei-zwei', who('2', 'editor'), { elements: true }), (e) => e.code === 'locked');
    b.reviewLocks = new Set();
    assert.deepStrictEqual(on('k'), ['datei-zwei']);
    b.trash.set('weg', { el: card('weg', field('datei-zwei')) });
    const { flushBoard } = boards;
    boards.flushBoard = async () => {};
    await assert.rejects(files.remove(b, 'datei-zwei', who('2', 'editor'), { elements: true }), (e) => e.code === 'file_needed', 'eben gelöschte Karte');
    boards.flushBoard = flushBoard;
    b.trash.clear();
    // Fehlende Dateien einer Version: Die Karte bleibt
    db.query = async () => ({ rows: [{ id: 'datei-eins', created_at: new Date() }] });
    const old = [card('v', { ...field('datei-eins'), ...field('datei-weg') })];
    await files.dropMissing(b.id, old);
    assert.ok(old[0]['af_datei-eins'] && !old[0]['af_datei-weg'] && old[0].title === 'v');
    Object.assign(db, db1);

    // Alte Stände: Was heute verborgen ist, fehlt an der Karte
    const then = [card('alt', { ...field('datei-zwei'), ...field('datei-geheim') })];
    const view = (uid, role) => Object.keys(boards.versionView(b, then, uid, role)[0]).filter((k) => k.startsWith('af_')).join();
    assert.deepStrictEqual([view('4', 'viewer'), view('1', 'owner')], ['af_datei-zwei', 'af_datei-zwei,af_datei-geheim']);
    // Was das Board verlässt
    const out = card('aus', { title: 'Aus', cf_abcd: 'x', ...field('datei-zwei') });
    const { toApi } = require('../lib/api-elements');
    assert.ok(!/datei-zwei/.test(JSON.stringify(publicContent.shown(out))) && publicContent.copied(out)['af_datei-zwei'], 'Einbettung ohne, Vorlagenlink mit');
    assert.deepStrictEqual(toApi(out).attachments, [{ name: 'datei-zwei.pdf', mime: 'application/pdf', size: 7 }], 'Schnittstelle ohne Kennung');
    assert.ok(!/af_|"at"/.test(JSON.stringify(toApi(out))) && !('attachments' in toApi(card('ohne'))));
  }
  /* ---- Kleine Änderung an großen Elementen: Nur die Felder gehen hinaus ---- */
  {
    const src = 'data:image/png;base64,iVBORw0KGgo' + 'A'.repeat(2 * 1024 * 1024);
    const b = board([{ id: 'p1', type: 'image', x: 0, y: 0, w: 100, h: 100, src, z: 1, author: '' }, { id: 'p2', type: 'image', x: 0, y: 0, w: 100, h: 100, src, z: 1, author: '', priv: '2', privName: 'P2' },
      { id: 'l1', type: 'link', x: 0, y: 0, w: 100, h: 100, url: 'https://example.org/', title: 'T', src, z: 1 }, { id: 's1', type: 'pen', x: 0, y: 0, w: 100, h: 100, points: Array.from({ length: 5000 }, (_, i) => [i % 90, i % 80]), stroke: '#ff0000', z: 1 },
      { id: 'n1', type: 'sticky', x: 0, y: 0, w: 100, h: 100, text: 'a'.repeat(9000), z: 1, author: '' }, { id: 'n2', type: 'sticky', x: 0, y: 0, w: 100, h: 100, text: 'kurz', z: 1, author: '' },
      { id: 't1', type: 'table', x: 0, y: 0, w: 100, h: 100, rows: 40, cols: 10, cells: Array.from({ length: 40 }, () => Array(10).fill('Inhalt')), z: 1 }]);
    const ed = person(b, 2, 'editor'), now = person(b, 3, 'viewer'), old = person(b, 4, 'viewer');
    for (const c of [ed, now]) c.fields = true; // „old“ ist ein Fenster von vor dem Update
    const state = (c) => (c.els = new Map(Object.entries(JSON.parse(JSON.stringify(boards.serialize(b, c.uid, boards.isFacilitator(b, c.uid, c.role), c.role).elements)))));
    [now, old].forEach(state);
    // wie der Browser: ganze Elemente ersetzen, Felder einsetzen
    const take = (c) => {
      for (const o of JSON.parse(JSON.stringify(c.res.got.splice(0)))) {
        if (o.op === 'upsert') c.els.set(o.el.id, o.el);
        else if (o.op === 'delete') c.els.delete(o.id);
        else if (o.op === 'patch') {
          assert.ok(c.els.has(o.id) && !c.els.get(o.id).hidden, `Felder für ein unbekanntes Element ${o.id}`);
          const el = { ...c.els.get(o.id), ...o.set };
          o.unset.forEach((k) => delete el[k]);
          c.els.set(o.id, el);
        }
      }
    };
    const step = (label, max, ...ops) => {
      now.res.bytes = old.res.bytes = 0;
      const reply = send(b, ed, ...ops);
      assert.ok(now.res.bytes < max, `${label}: ${now.res.bytes} Byte je Person`);
      assert.ok(!now.res.got.concat(old.res.got).some((o) => 'base' in o || 'fields' in o), 'Angaben für den Server bleiben dort');
      assert.ok(!old.res.got.some((o) => o.op === 'patch'), 'ältere Fenster erhalten ganze Elemente');
      for (const c of [now, old]) {
        take(c);
        const want = boards.serialize(b, c.uid, boards.isFacilitator(b, c.uid, c.role), c.role).elements;
        assert.deepStrictEqual(Object.fromEntries([...c.els].sort()), JSON.parse(JSON.stringify(Object.fromEntries(Object.entries(want).sort()))), `${label}: gleicher Stand`);
      }
      return reply;
    };
    const patch = (id, set, unset = []) => ({ op: 'patch', id, set, unset });
    step('Rahmen', 400, patch('p1', { borderWidth: 5, borderColor: '#ff0000' }));
    console.log(`Rahmen an einem Bild von 2 MB: ${now.res.bytes} Byte je Person`);
    step('Verschieben', 400, patch('p1', { x: 5, y: 6 }));
    step('Deckkraft', 400, patch('p1', { opacity: 0.5 }, ['borderColor']));
    step('Ohne Wirkung', 400, patch('p1', { x: 5 }));
    step('Ganzes Element vom Browser', 400, { op: 'upsert', el: { ...b.elements.get('p1'), x: 44 } });
    step('Zweimal im selben Paket', 800, { op: 'upsert', el: { ...b.elements.get('p1'), x: 1 } }, { op: 'upsert', el: { ...b.elements.get('p1'), x: 1, w: 90 } });
    step('Linkkarte', 400, patch('l1', { x: 9 }));
    step('Skizze', 400, patch('s1', { stroke: '#00ff00' }));
    step('Langer Text', 400, patch('n1', { fill: '#ffffff' }));
    step('Tabelle', 400, patch('t1', { x: 70 }));
    step('Zelle und Lage zugleich', 1e6, { op: 'tpatch', id: 't1', cells: [[0, 0, 'neu']], opId: 'q1' }, patch('t1', { x: 80 }));
    step('Kleines Element', 600, patch('n2', { x: 3 }));
    assert.ok(send(b, ed, patch('n2', { x: 4 })) && now.res.got.at(-1).op === 'upsert', 'kleine Elemente gehen wie bisher ganz');
    [now, old].forEach(take);
    step('Neuer Inhalt', 400, patch('p1', { src: 'data:image/png;base64,iVBORw0KGgo=' }));
    step('Zurück', 3e6, patch('p1', { src }));
    step('Löschen und Zurückholen', 3e6, { op: 'delete', id: 'p1' }, { op: 'upsert', el: { ...b.elements.get('p1') } });
    step('Fremdes Privates', 600, patch('p2', { x: 8 }));
    // Reaktionen dürfen auch Ansehende setzen
    now.res.bytes = 0;
    const light = new Set();
    boards.applyReaction(b, { id: 'l1', emoji: require('../lib/retro').REACTIONS[0] }, { id: 3, username: 'P3' }, 'viewer', light);
    boards.sendLight(b, light);
    assert.ok(!light.size || now.res.bytes < 400, `Reaktion: ${now.res.bytes} Byte`);
    [now, old].forEach(take);
    // Verborgener Bereich: Wer das Element erst jetzt sieht, braucht es ganz
    step('Bereich', 1e4, { op: 'upsert', el: { id: 'f1', type: 'frame', x: 5000, y: 0, w: 900, h: 900, title: 'Zu', z: 0 } });
    const owner = { ...person(b, 1, 'owner'), fields: true };
    const lead = (...ops) => {
      send(b, owner, ...ops);
      [now, old].forEach(take);
      for (const c of [now, old]) assert.deepStrictEqual([...c.els.keys()].sort(), Object.keys(boards.serialize(b, c.uid, false, c.role).elements).sort());
    };
    lead(patch('f1', { concealed: true }));
    lead(patch('p1', { x: 5100, y: 100 }));
    assert.ok(!now.els.has('p1'), 'im verborgenen Bereich verschwindet es');
    lead(patch('p1', { opacity: 0.9 }));
    lead(patch('p1', { x: 0 }));
    assert.ok(now.els.get('p1').src === src && now.els.get('p1').opacity === 0.9 && old.els.get('p1').src === src, 'wieder sichtbar kommt es ganz');
    lead(patch('p1', { x: 5100 }));
    lead(patch('f1', {}, ['concealed']));
    assert.strictEqual(now.els.get('p1').src, src, 'auch beim Aufdecken');
  }
  /* ---- Hintergrundfarbe: wer sie ändern darf, was gilt, einmal je Paket ---- */
  {
    const b = board([], {});
    const people = Object.fromEntries(['owner', 'editor', 'contributor', 'commenter', 'viewer'].map((r, i) => [r, person(b, i + 1, r)]));
    const paint = (who, background) => send(b, who, { op: 'background', background });
    assert.ok(!paint(people.editor, '#ABCDEF').blocked && b.session.background === '#abcdef', 'Bearbeiten legt sie fest, eine Schreibweise');
    for (const r of ['contributor', 'commenter', 'viewer']) {
      paint(people[r], '#000000');
      paint(people[r], null);
      assert.strictEqual(b.session.background, '#abcdef', r + ' ändert sie nicht');
    }
    for (const bad of ['red', '#fff', '#12345g', '#1234567', 'url(#x)', '#ffffff"/>', 5, {}, [], ['#ffffff'], undefined, true, '']) {
      const reply = paint(people.editor, bad);
      assert.strictEqual(b.session.background, '#abcdef', 'ungültig: ' + JSON.stringify(bad));
      assert.strictEqual(reply.session?.[0]?.background, '#abcdef', 'der Browser erfährt den geltenden Stand');
    }
    people.viewer.res.got = [];
    send(b, people.editor, ...Array.from({ length: 100 }, (_, i) => ({ op: 'background', background: '#0000' + String(i).padStart(2, '0') })));
    assert.deepStrictEqual(people.viewer.res.got.map((o) => [o.op, o.background]), [['background', '#000099']], 'einmal je Paket, der letzte Stand');
    b.session.moderation = { active: true, by: 'O', byId: '1', facilitators: ['1'], editLock: true };
    assert.ok(paint(people.editor, '#ffffff').blocked === 'editLock' && b.session.background === '#000099', 'Bearbeitungssperre');
    b.session.moderation = null;
    paint(people.owner, null);
    assert.ok(b.session.background === null, 'zurück zum Standard');
    b.archived = true;
    try {
      paint(people.owner, '#ffffff');
    } catch {}
    assert.strictEqual(b.session.background, null, 'archiviert bleibt alles');
  }
  /* ---- Reaktionen leeren: alle oder keine ---- */
  {
    const R = { '👍': ['1', '2'] };
    const note = (id, o = {}) => ({ id, type: 'sticky', x: 0, y: 0, w: 100, h: 100, text: id, z: 1, reactions: R, ...o });
    const fresh = (o = {}, session = {}) => board([note('a'), note('b', o), note('c', { reactions: undefined }), { ...card('gross'), description: 'x'.repeat(50000), reactions: R }], session);
    const left = (b) => [...b.elements.values()].filter((e) => e.reactions).map((e) => e.id).join();
    const clear = (b, who, ids) => send(b, who, { op: 'clearReactions', ids });
    let b = fresh(), ed = person(b, 2, 'editor'), viewer = person(b, 3, 'viewer');
    viewer.fields = true;
    for (const r of ['contributor', 'commenter', 'viewer']) {
      clear(b, person(b, 9, r), ['a']);
      assert.strictEqual(left(b), 'a,b,gross', r + ' entfernt keine Reaktionen');
    }
    viewer.res.bytes = 0;
    viewer.res.got = [];
    assert.ok(!clear(b, ed, ['a', 'a', 'c', 'gross', 'gibtsnicht', { x: 1 }, null]).blocked);
    assert.ok(left(b) === 'b' && b.elements.get('a').text === 'a' && viewer.res.bytes < 2000, `nur Genanntes, kleine Verteilung (${viewer.res.bytes} Byte)`);
    viewer.res.got = [];
    clear(b, ed, ['a', 'c', 'gross']);
    assert.strictEqual(viewer.res.got.length, 0, 'ohne Reaktionen keine Verteilung');
    for (const ids of [undefined, 'a', {}, 5, [[]], ['__proto__']]) clear(b, ed, ids);
    assert.strictEqual(left(b), 'b');
    // Eine Sperre hält alles an, auch das übrige
    const sperre = { moderation: { active: true, by: 'O', byId: '1', facilitators: ['1'] } };
    for (const [name, o, session, why] of [['Moderation', { modLock: true }, sperre, 'modLock'], ['Ebene', { layer: 'l_fest' }, LOCKED, 'layerLock'], ['Bearbeitungssperre', {}, { moderation: { ...sperre.moderation, editLock: true } }, 'editLock']]) {
      b = fresh(o, session);
      ed = person(b, 2, 'editor');
      assert.strictEqual(clear(b, ed, ['a', 'b']).blocked, why, name);
      assert.strictEqual(left(b), 'a,b,gross', name + ': nichts geändert');
    }
    // Fremdes Privates zählt wie nicht vorhanden, ohne Hinweis
    b = fresh({ priv: '7', modLock: true }, { privateMode: { active: true, by: 'O', byId: '1', startedAt: 1 } });
    ed = person(b, 2, 'editor');
    const hush = clear(b, ed, ['a', 'b']);
    assert.ok(!hush.blocked && !JSON.stringify(hush).includes('"b"') && left(b) === 'b,gross', 'Privates bleibt unerwähnt');
  }
  /* ---- Umwandeln: private Beiträge, Gäste, Radius ---- */
  {
    const b = board([{ id: 'p', type: 'sticky', x: 0, y: 0, w: 100, h: 100, text: 'geheim', z: 1, priv: '2' }, { id: 'n', type: 'sticky', x: 300, y: 0, w: 100, h: 100, text: 'offen', z: 1 }], { privateMode: { active: true, by: 'O', byId: '1', startedAt: 1 } });
    const own = person(b, 2, 'editor'), other = person(b, 3, 'editor'), guest = person(b, 4, 'contributor');
    const turn = (who, id, type, o = {}) => send(b, who, { op: 'upsert', el: { id, type, x: 0, y: 0, w: 100, h: 100, text: 'geheim', title: 'geheim', z: 1, ...o } });
    turn(own, 'p', 'frame');
    assert.strictEqual(b.elements.get('p').type, 'sticky', 'aus einem privaten Beitrag wird kein Frame');
    turn(own, 'p', 'shape', { shape: 'rect' });
    assert.ok(b.elements.get('p').type === 'shape' && b.elements.get('p').priv, 'umgewandelt bleibt er privat');
    assert.ok(!JSON.stringify(other.res.got).includes('geheim'), 'andere sehen den Text nicht');
    turn(other, 'p', 'text');
    assert.strictEqual(b.elements.get('p').type, 'shape', 'Fremdes wandelt niemand um');
    turn(guest, 'n', 'shape', { shape: 'rect' });
    assert.strictEqual(b.elements.get('n').type, 'sticky', 'Gäste mit Beiträgen wandeln nichts um');
    const r = (o) => (turn(other, 'form', 'shape', o), b.elements.get('form')?.radius);
    b.session.privateMode = null;
    assert.deepStrictEqual([12.345, 1e9, -5, 'x', null, {}].map((radius) => r({ shape: 'rect', radius })), [12.35, 500, 0, undefined, undefined, undefined], 'Radius begrenzt');
    assert.strictEqual(r({ shape: 'star', radius: 5 }), undefined, 'nur an Rechtecken');
  }
  /* ---- Umwandeln: Autor, Kontingent der Gäste, Reaktionen, Stimmen, gemeinsames Tippen ---- */
  {
    const note = (id, o = {}) => ({ id, type: 'sticky', x: 0, y: 0, w: 100, h: 100, text: id, z: 1, ...o });
    const toFrame = (b, who, id, title = id) => send(b, who, { op: 'patch', id, set: { type: 'frame', title }, unset: ['text', 'runs'] });
    const toNote = (b, who, id, text = id, o = {}) => send(b, who, { op: 'patch', id, set: { type: 'sticky', text, ...o }, unset: ['title'] });
    const R = { '👍': { 5: 'Eva' } };
    let b = board([note('n1', { author: 'Kim', reactions: R }), note('n2', { x: 300 })]);
    let ed = person(b, 2, 'editor'), other = person(b, 3, 'editor');
    send(b, ed, { op: 'patch', id: 'n1', set: { type: 'shape', shape: 'rect', author: 'P2' } });
    assert.ok(b.elements.get('n1').author === 'Kim' && b.elements.get('n1').reactions, 'Autor und Reaktionen bleiben, wenn jemand anderes umwandelt');

    // Reaktionen: an einem Frame könnte sie niemand sehen oder zurücknehmen
    toFrame(b, ed, 'n1');
    assert.ok(b.elements.get('n1').type === 'frame' && !b.elements.get('n1').reactions && b.elements.get('n1').author === 'Kim');
    assert.ok(!('reactions' in other.res.got.at(-1).el), 'auch bei den anderen sind sie weg');
    let r = toNote(b, ed, 'n1', 'n1', { reactions: { '👍': { 9: 'erfunden' } } });
    assert.deepStrictEqual(b.elements.get('n1').reactions, R, 'Rückgängig bringt die echten zurück, keine erfundenen');
    assert.ok(JSON.stringify(r).includes('Eva'), 'und der Absender bekommt den gültigen Stand');
    toFrame(b, ed, 'n2');
    toNote(b, ed, 'n2', 'n2', { reactions: { '👍': { 9: 'erfunden' } } });
    assert.ok(!b.elements.get('n2').reactions, 'ohne frühere Reaktionen entstehen keine');

    // Stimmen lassen sich am umgewandelten Element zurücknehmen und sind dann wieder frei
    b.session.voting = { active: true, votesPerUser: 1, startedAt: 1, votes: {} };
    assert.ok(boards.applyVote(b, { elId: 'n2', delta: 1 }, 5) && !boards.applyVote(b, { elId: 'n1', delta: 1 }, 5));
    toFrame(b, ed, 'n2');
    assert.ok(boards.applyVote(b, { elId: 'n2', delta: -1 }, 5) && boards.applyVote(b, { elId: 'n1', delta: 1 }, 5), 'Stimme am Frame zurückgenommen und neu vergeben');
    b.session.voting = { active: true, target: 'topics', votesPerUser: 1, startedAt: 2, votes: { n1: { 5: 1 } } };
    assert.ok(boards.applyVote(b, { elId: 'n1', delta: -1 }, 5) && !boards.applyVote(b, { elId: 'n1', delta: 1 }, 5), 'auch bei Themen, neue nur für Themen');

    // Gelöscht und zurückgeholt: Die Stimmen kommen wieder, aber nur so viele, wie noch frei sind, und nur in derselben Abstimmung
    const back = (id) => send(b, ed, { op: 'upsert', el: note(id) }), votes = () => b.session.voting.votes;
    b.session.voting = { active: true, votesPerUser: 3, startedAt: 3, votes: { n1: { 5: 2, 6: 1 }, n2: { 5: 1 } } };
    send(b, ed, { op: 'delete', id: 'n1' });
    assert.deepStrictEqual({ ...votes() }, { n2: { 5: 1 } });
    assert.ok(back('n1').session.some((o) => o.op === 'voting'), 'der Absender erfährt es');
    assert.deepStrictEqual(votes().n1, { 5: 2, 6: 1 });
    send(b, ed, { op: 'delete', id: 'n1' });
    votes().n2 = { 5: 2, 6: 3 };
    back('n1');
    assert.deepStrictEqual(votes().n1, { 5: 1 }, 'höchstens das Kontingent');
    send(b, ed, { op: 'delete', id: 'n1' });
    b.session.voting = { active: true, votesPerUser: 3, startedAt: 4, votes: {} };
    back('n1');
    assert.deepStrictEqual({ ...votes() }, {}, 'eine andere Abstimmung');
    // Denselben Beginn nennt der Browser: Trotzdem ist es eine neue
    b.session.voting = null;
    const poll = (o) => send(b, ed, { op: 'voting', voting: o });
    poll({ startedAt: 100, active: true });
    votes().n1 = { 5: 3 };
    send(b, ed, { op: 'delete', id: 'n1' });
    poll(null);
    poll({ startedAt: 100, active: true, kind: 'approval' });
    back('n1');
    assert.deepStrictEqual({ ...votes() }, {}, 'gleicher Beginn, andere Abstimmung');
    b.session.voting = { active: false, kind: 'approval', votesPerUser: 1, startedAt: 5, votes: { n1: { 5: -1, 6: 1 } } };
    send(b, ed, { op: 'delete', id: 'n1' });
    back('n1');
    assert.deepStrictEqual(votes().n1, { 5: -1, 6: 1 }, 'auch nach dem Ende und bei Ablehnung');

    // Gäste: Umgewandeltes belegt kein Kontingent, bleibt aber nach Rückgängig die eigene Notiz
    b = board([note('g1'), note('g2', { x: 300 })]);
    ed = person(b, 2, 'editor');
    const guest = { ...person(b, 7, 'contributor'), noteLimit: 2 };
    b.owners.set('g1', '7').set('g2', '7');
    for (const set of [{ type: 'shape', shape: 'rect' }, { type: 'text' }, { type: 'frame', title: 'x' }]) {
      assert.strictEqual(send(b, guest, { op: 'patch', id: 'g1', set }).blocked, 'contributor', 'auch die eigene Notiz wandelt ein Gast nicht um');
      assert.strictEqual(b.elements.get('g1').type, 'sticky');
    }
    // Eine eigene, gelöschte Notiz kommt zurück: So braucht der Versuch kein Geheimnis aus der Datenbank
    b.ownerGone = new Map([['g3', '7']]);
    const fresh = () => send(b, guest, { op: 'upsert', el: note('g3', { x: 600 }) }).blocked;
    assert.strictEqual(fresh(), 'noteLimit', 'Gegenprobe: Kontingent voll');
    toFrame(b, ed, 'g1');
    assert.strictEqual(fresh(), undefined, 'der Frame zählt nicht mehr');
    toNote(b, ed, 'g1');
    assert.ok(!send(b, guest, { op: 'patch', id: 'g1', set: { text: 'meins' } }).blocked && b.elements.get('g1').text === 'meins', 'nach Rückgängig wieder die eigene');

    // Gemeinsames Tippen: Eingaben auf einem Stand von vor dem Umwandeln landen nicht an falscher Stelle
    const type = (b, who, base, ops, opId, field = 'text') => send(b, who, { op: 'ttext', id: 's', field, ops, base, opId });
    for (const history of [true, false]) {
      b = board([note('s', { text: 'abcd' })]);
      ed = person(b, 2, 'editor');
      other = person(b, 3, 'editor');
      const told = [];
      other.res.push = (m) => told.push(m);
      const base = history ? type(b, other, b.opSeq, [{ p: 4, i: '!' }], 'o1').seq : b.opSeq;
      const now = b.elements.get('s').text;
      toFrame(b, ed, 's');
      type(b, other, base, [{ p: 1, i: 'X' }], 'o2');
      assert.ok(told.at(-1).type === 'tsync' && told.at(-1).gone && !b.elements.get('s').text && b.elements.get('s').title === 's', 'am Frame gibt es das Textfeld nicht mehr');
      toNote(b, ed, 's', `NEU ${now}`);
      type(b, other, base, [{ p: 1, i: 'Z' }], 'o3');
      assert.strictEqual(b.elements.get('s').text, `NEU ${now}`, 'alter Stand: nichts an falscher Stelle');
      assert.ok(told.at(-1).type === 'tsync' && told.at(-1).text === `NEU ${now}` && !told.at(-1).entries, 'stattdessen der ganze Text zum Abgleichen');
      if (history) {
        type(b, other, base, [{ p: 4, i: '!' }], 'o1');
        assert.strictEqual(b.elements.get('s').text, `NEU ${now}`, 'eine wiederholte Eingabe zählt nicht doppelt');
      }
      type(b, other, told.at(-1).seq, [{ p: 0, i: 'Z' }], 'o4');
      assert.strictEqual(b.elements.get('s').text, `ZNEU ${now}`, 'auf dem neuen Stand geht es weiter');
      // Zwischen Notiz und Form bleibt das Textfeld: Wer schreibt, merkt nichts
      const at = b.opSeq;
      send(b, ed, { op: 'patch', id: 's', set: { type: 'shape', shape: 'rect' } });
      type(b, other, at, [{ p: 1, i: '-' }], 'o5');
      assert.strictEqual(b.elements.get('s').text, `Z-NEU ${now}`);
    }
  }
  /* ---- Abstimmung: Schwärzung, Bereich, Arten, fertig, Zustimmung, wieder öffnen ---- */
  {
    const note = (id, x, o = {}) => ({ id, type: 'sticky', x, y: 10, w: 100, h: 100, text: id, z: 1, ...o });
    const b = board([frame('f1', 0), frame('geheim', 5000, { concealed: true }), note('n1', 10), note('n2', 2000), note('n3', 150, { type: 'shape', shape: 'rect' }), note('n4', 5010), note('stapel', 200, { stack: true })]);
    const own = person(b, 1, 'owner'), ed = person(b, 2, 'editor'), vi = person(b, 3, 'viewer');
    const vote = (p, elId, o = { delta: 1 }) => boards.applyVote(b, { op: 'vote', elId, ...o }, p.uid, p.role);
    const start = (o = {}) => send(b, ed, { op: 'voting', voting: { active: true, startedAt: 1000 + ++n, votesPerUser: 2, by: 'Falsch', byId: '9', done: ['1'], votes: { n1: { 7: 5 } }, unsinn: 'x', ...o } });
    start({ scope: 'f1', types: ['sticky', 'frame', 'quatsch'] });
    const v = () => b.session.voting;
    assert.ok(v().byId === '2' && v().by === 'P2' && !Object.keys(v().votes).length && !v().done.length && !('unsinn' in v()), 'nur bekannte Felder, Stimmen vom Server');
    assert.deepStrictEqual([v().scope, v().types], ['f1', ['sticky']]);
    assert.deepStrictEqual(['n1', 'n2', 'n3', 'stapel', 'f1', 'gibtsnicht', '__proto__'].map((id) => vote(vi, id)), [true, false, false, false, false, false, false], 'nur Notizen in diesem Frame');
    // Stimmen einer laufenden Abstimmung sieht nur, wer sie abgab
    vi.res.got = [];
    ed.res.got = [];
    boards.sendOwnVotes(b, vi.uid);
    assert.ok(!ed.res.got.length && vi.res.got[0].voting.votes.n1[3] === 1, 'nur an die eigenen Verbindungen');
    for (const p of [own, ed]) assert.deepStrictEqual(boards.votingView(b, p.uid, p.role).votes, {}, 'auch der Besitzer sieht keine Zwischenstände');
    assert.ok(!('done' in boards.votingView(b, ed.uid, ed.role)));
    // Das Element verlässt den Bereich oder wird umgewandelt: keine neuen Stimmen, Zurücknehmen geht und gibt die Stimme frei
    send(b, ed, { op: 'patch', id: 'n1', set: { x: 3000 } });
    assert.ok(!vote(vi, 'n1') && vote(vi, 'n1', { delta: -1 }) && !v().votes.n1);
    send(b, ed, { op: 'patch', id: 'n1', set: { x: 10 } });
    assert.ok(vote(vi, 'n1') && vote(ed, 'n1') && vote(ed, 'n1') && !vote(ed, 'n1'), 'Kontingent');
    // Andere dürfen nicht beenden, laufende Regeln stehen fest
    send(b, ed, { op: 'voting', voting: { ...v(), votesPerUser: 50, types: [] } });
    assert.strictEqual(v().votesPerUser, 2);
    send(b, own, { op: 'voting', voting: { ...v(), active: false } });
    assert.ok(!v().active && v().endedAt);
    const seen = boards.votingView(b, vi.uid, vi.role).votes;
    assert.deepStrictEqual(seen, { n1: { 3: 1, x1: 2 } }, 'Ergebnis ohne fremde Kennungen');
    assert.deepStrictEqual(boards.votingView(b, own.uid, own.role).votes, { n1: { x1: 2, x2: 1 } });
    // Wieder öffnen: Stimmen bleiben. Nur die Leitung.
    const third = person(b, 4, 'editor');
    assert.strictEqual(send(b, third, { op: 'voting', voting: { ...v(), active: true } }).blocked, 'voting');
    boards.applyVoteDone(b, true, 2);
    send(b, ed, { op: 'voting', voting: { ...v(), active: true } });
    assert.ok(v().active && v().votes.n1[2] === 2 && !v().done.length && !v().endedAt, 'wieder geöffnet');
    send(b, ed, { op: 'voting', voting: null });
    start({ scope: 'geheim' });
    assert.ok(!vote(vi, 'n4') && vote(own, 'n4'), 'Verborgenes bekommt keine Stimmen von Teilnehmenden');
    send(b, ed, { op: 'voting', voting: { ...v(), active: false } });
    assert.ok(!boards.votingView(b, vi.uid, vi.role).votes.n4 && boards.votingView(b, own.uid, own.role).votes.n4, 'Verborgenes fehlt im Ergebnis');
    // Gibt es den Bereich nicht, gilt die Abstimmung nicht stillschweigend für das ganze Board
    start({ scope: 'gibtsnicht' });
    assert.ok(v().scope && !vote(vi, 'n2'));
    send(b, ed, { op: 'voting', voting: null });
    // Zustimmen oder ablehnen: je Element und Person genau ein Wert
    start({ kind: 'approval' });
    assert.deepStrictEqual([{ value: 1 }, { value: 1 }, { value: -1 }, { value: 5 }, { delta: 1 }, { value: '1' }].map((o) => vote(vi, 'n1', o)), [true, false, true, false, false, false]);
    assert.ok(vote(vi, 'n2', { value: 1 }) && vote(vi, 'n3', { value: 1 }), 'kein Kontingent');
    assert.ok(vote(vi, 'n1', { value: 0 }) && !v().votes.n1);
    send(b, ed, { op: 'voting', voting: null });
    // Alle Anwesenden fertig: endet von selbst, nur wenn gewünscht
    for (const autoEnd of [false, true]) {
      start({ autoEnd });
      vi.res.got = [];
      for (const p of [own, ed, vi]) boards.applyVoteDone(b, true, p.uid);
      assert.ok(v().active && boards.votingView(b, vi.uid, vi.role).doneCount === 3 && boards.votingView(b, vi.uid, vi.role).present === 4 && boards.votingView(b, vi.uid, vi.role).mineDone, 'einer fehlt noch');
      boards.applyVoteDone(b, true, third.uid);
      assert.strictEqual(v().active, !autoEnd);
      send(b, own, { op: 'voting', voting: null });
    }
    // Zeit um
    start({ minutes: 1 });
    assert.ok(v().endsAt > Date.now() + 50000 && v().endsAt < Date.now() + 70000);
    boards.applyVoteDone(b, true, 2);
    assert.ok(v().active, 'Gegenprobe: vorher nicht');
    boards.applyVoteDone(b, false, 2);
    v().endsAt = Date.now() - 1;
    boards.applyVoteDone(b, true, 2);
    assert.ok(!v().active, 'nach Ablauf beendet');
    // Wer eben ging, kommt vielleicht wieder: Auch die Fertigmeldung einer anderen Person beendet die Abstimmung nicht vorzeitig
    start({ autoEnd: true });
    for (const p of [own, ed, vi]) boards.applyVoteDone(b, true, p.uid);
    boards.rooms.get(b.id).delete('c4');
    boards.announce(b.id, { type: 'leave', clientId: 'c4' });
    boards.applyVoteDone(b, false, 3);
    boards.applyVoteDone(b, true, 3);
    assert.ok(v().active, 'nicht, solange die Frist läuft');
    b.leftAt -= 7000;
    boards.applyVoteDone(b, false, 3);
    boards.applyVoteDone(b, true, 3);
    assert.ok(!v().active, 'danach schon');
    boards.rooms.get(b.id).set('c4', third);
    // Archivieren beendet
    start({ quiet: true });
    assert.ok(boards.isIncognito(b) && v().endsAt > Date.now(), 'mit Inkognito-Modus immer befristet');
    vi.res.push = function (msg) {
      if (msg.type === 'incognito') this.ended = msg;
    };
    await boards.setArchived(b.id, true);
    assert.ok(b.archived && !v().active && !boards.isIncognito(b) && vi.res.ended?.on === false, 'Archivieren beendet Abstimmung und Modus');
    // Auch Retro, Besprechung, Schätzrunde, Auswahl und Umfrage: Im Archiv könnte sie niemand mehr schließen
    const real = db.query, saved = [];
    db.query = async (sql, args) => (/INSERT INTO board_polls/.test(sql) && saved.push(args), { rows: [] });
    const a = board([card('k1')], { retro: { active: true, steps: ['close'], step: 0, startedAt: 7 }, discussion: { active: true, topics: [{ id: 'k1' }], index: 0, done: [] }, estimation: { id: 1, elId: 'k1', votes: {} },
      picker: { kind: 'wheel', names: ['A'], result: 0 }, poll: { id: 1, kind: 'roti', question: 'Wert?', closed: false, votes: { 3: '4' } } });
    await boards.setArchived(a.id, true);
    db.query = real;
    const s = a.session;
    assert.ok(a.archived && !s.discussion && !s.estimation && !s.picker && !s.poll && !s.retro.active && s.retro.startedAt === 7 && saved.length === 1, 'Archivieren beendet alle Abläufe');
  }

  /* ---- Präsentation übergeben ---- */
  {
    const b = board([frame('f1', 0)]);
    const own = person(b, 1, 'owner'), ed = person(b, 2, 'editor'), ed3 = person(b, 3, 'editor'), vi = person(b, 4, 'viewer');
    const slide = { id: 'f1', i: 0, n: 1, x: 0, y: 0, w: 400, h: 300 };
    const p = () => b.session.presentation;
    send(b, ed, { op: 'presentation', action: 'start', slide });
    const at = p().startedAt;
    const over = (who, to) => send(b, who, { op: 'presentation', action: 'handover', to }).blocked;
    assert.ok([over(ed, 'c4'), over(ed, 'c99'), over(ed, undefined), over(ed, 'c2')].every((x) => x === 'handover') && p().byId === '2', 'nur an Anwesende mit Recht');
    assert.ok(over(ed3, 'c3') === 'presenting' && over(vi, 'c4') && p().byId === '2', 'niemand nimmt sie sich selbst');
    vi.res.got = [];
    assert.ok(!over(ed, 'c3'));
    assert.ok(p().byId === '3' && p().clientId === 'c3' && p().from === 'P2' && p().startedAt === at && p().slide, 'Folie und Präsentation bleiben');
    assert.strictEqual(vi.res.got.at(-1).presentation.by, 'P3', 'das Publikum erfährt es');
    // Die alte Person steuert nicht mehr und darf gehen, ohne dass sie endet
    send(b, ed, { op: 'presentation', action: 'slide', slide: { ...slide, x: 77 } });
    send(b, ed, { op: 'presentation', action: 'stop' });
    assert.ok(p() && p().slide.x === 0);
    send(b, ed3, { op: 'presentation', action: 'slide', slide: { ...slide, x: 5 } });
    assert.strictEqual(p().slide.x, 5);
    b.session.moderation = { active: true, byId: '1', by: 'P1', facilitators: ['1', '3'], reserveTools: true };
    assert.strictEqual(over(ed3, 'c2'), 'handover', 'nicht an der Moderation vorbei');
    assert.ok(!over(own, 'c1'), 'der Besitzer darf sie übernehmen');
    // Hervorhebung auf einer Folie: endet mit Übergabe und Ende, eine andere bleibt
    b.session.moderation = null;
    const spot = (who) => send(b, who, { op: 'spotlight', spotlight: { frame: 'f1' } });
    spot(own);
    assert.ok(b.session.spotlight && !over(own, 'c2') && !b.session.spotlight, 'Übergabe hebt sie auf');
    spot(ed);
    send(b, ed, { op: 'presentation', action: 'stop' });
    assert.ok(!p() && !b.session.spotlight, 'Ende hebt sie auf');
    send(b, ed, { op: 'presentation', action: 'start', slide });
    spot(ed3);
    send(b, ed, { op: 'presentation', action: 'stop' });
    assert.ok(b.session.spotlight, 'die einer anderen Person bleibt');
  }

  /* ---- Hervorheben, interaktive Sticker, Notizstapel, Timer ---- */
  {
    const sticker = (id, o = {}) => ({ id, type: 'emoji', x: 0, y: 0, w: 64, h: 64, char: '⬜', states: ['⬜', '👍', '👎'], z: 1, ...o });
    const b = board([frame('f1', 0), frame('geheim', 900, { concealed: true }), sticker('zu'), sticker('auf', { tapAll: true }), sticker('fest', { modLock: true }), sticker('drin', { x: 1000, y: 50, tapAll: true })]);
    const own = person(b, 1, 'owner'), ed = person(b, 2, 'editor'), co = person(b, 3, 'commenter'), vi = person(b, 4, 'viewer');
    send(b, ed, { op: 'spotlight', spotlight: { frame: 'f1', boese: 1 } });
    assert.ok(b.session.spotlight.frame === 'f1' && b.session.spotlight.at && !('boese' in b.session.spotlight));
    for (const bad of [{ frame: 'gibtsnicht' }, { x: NaN, y: 0, w: 1, h: 1 }, 'x', { view: 'kanban' }, { view: 'matrix', focus: true }]) send(b, ed, { op: 'spotlight', spotlight: bad });
    assert.strictEqual(b.session.spotlight.frame, 'f1', 'ungültige Bereiche ändern nichts');
    send(b, ed, { op: 'spotlight', spotlight: { frame: 'f1', focus: true, view: 'kanban' } });
    assert.deepStrictEqual(Object.keys(b.session.spotlight), ['frame', 'at'], 'Ansicht und Fokus gehören nur zur Standardansicht');
    b.session.moderation = { active: true, byId: '1', by: 'P1', facilitators: ['1'], reserveTools: true };
    assert.strictEqual(send(b, ed, { op: 'spotlight', spotlight: null }).blocked, 'reserved');
    send(b, ed, { op: 'patch', id: 'zu', set: { tapAll: true } });
    assert.ok(!b.elements.get('zu').tapAll, 'Freigabe für Kommentierende: nur die Moderation');
    b.session.moderation = null;
    send(b, own, { op: 'spotlight', spotlight: null });
    assert.strictEqual(b.session.spotlight, null);

    const tap = (p, id, to) => {
      const changed = new Set();
      boards.applySticker(b, { op: 'sticker', id, to }, { id: p.uid, display_name: p.user.name }, p.role, changed);
      return changed.size === 1;
    };
    assert.deepStrictEqual([tap(ed, 'zu', '👍'), tap(ed, 'zu', '👍'), tap(ed, 'zu', '💣'), tap(co, 'zu', '👎'), tap(co, 'auf', '👎'), tap(vi, 'auf', '👍'), tap(ed, 'fest', '👍'), tap(own, 'fest', '👍'), tap(co, 'drin', '👍')],
      [true, false, false, false, true, false, false, true, false], 'wer welchen Sticker schaltet');
    assert.ok(b.elements.get('zu').char === '👍' && b.elements.get('auf').char === '👎');
    // Sperren der Moderation gelten auch für freigegebene Sticker, nur sie selbst schaltet dann
    b.session.moderation = { active: true, byId: '1', by: 'P1', facilitators: ['1'], editLock: true };
    assert.deepStrictEqual([tap(co, 'auf', '👍'), tap(ed, 'auf', '👍'), tap(own, 'auf', '👍')], [false, false, true], 'Bearbeiten gesperrt');
    b.session.moderation = null;
    b.elements.set('auf', { ...b.elements.get('auf'), modLock: true });
    assert.deepStrictEqual([tap(co, 'auf', '👎'), tap(ed, 'auf', '👎'), tap(own, 'auf', '👎')], [false, false, true], 'Element gesperrt');
    b.archived = true;
    assert.ok(!tap(own, 'zu', '👎'), 'im Archiv nicht');
    b.archived = false;
    send(b, ed, { op: 'upsert', el: sticker('viele', { char: 'X', states: ['a', 'a', '', 5, 'x'.repeat(17), 'b', 'c', 'd', 'e', 'f', 'g'] }) }, { op: 'upsert', el: sticker('einer', { states: ['a'], tapAll: true }) },
      { op: 'upsert', el: { id: 'st', type: 'sticky', x: 0, y: 0, w: 100, h: 100, text: '', stack: 'ja', states: ['a', 'b'], z: 1 } });
    assert.deepStrictEqual(b.elements.get('viele').states, ['a', 'b', 'c', 'd', 'e', 'f']);
    assert.ok(b.elements.get('viele').char === 'a' && !('states' in b.elements.get('einer')) && !('tapAll' in b.elements.get('einer')) && !('stack' in b.elements.get('st')) && !('states' in b.elements.get('st')));

    send(b, ed, { op: 'timer', timer: { duration: 1e12, running: true, remaining: -5, endsAt: 'x', music: 'ja', by: 'Falsch', byId: '9', riesig: 'x'.repeat(1e5) } });
    const t = b.session.timer;
    assert.ok(t.duration === 24 * 3600000 && t.remaining === 0 && !t.music && Number.isFinite(t.endsAt) && Object.keys(t).sort().join() === 'duration,endsAt,remaining,running', 'nur Zahlen, kein Name');
    send(b, ed, { op: 'timer', timer: { duration: 1000, music: true } });
    assert.ok(b.session.timer.music === true);
  }

  /* ---- Inkognito-Modus: Namen und Kennungen verlassen den Server nicht ---- */
  {
    const b = board([card('alt', { author: 'Früher' }), frame('f1', 0)]);
    const own = person(b, 1, 'owner'), ed = person(b, 2, 'editor'), vi = person(b, 3, 'viewer');
    const heard = [];
    vi.res.push = (msg) => heard.push(JSON.parse(JSON.stringify(msg)));
    const logged = [];
    const record = activity.record;
    activity.record = (id, actor, kind, el) => logged.push([kind, el?.id, actor.userId, actor.name]);
    // Nicht, solange etwas läuft, das Namen zeigt
    b.session.poll = { question: 'x', closed: false };
    assert.strictEqual(send(b, ed, { op: 'incognito', active: true }).blocked, 'incognitoBusy');
    b.session.poll = null;
    assert.ok(send(b, vi, { op: 'incognito', active: true }).blocked && !boards.isIncognito(b), 'nicht für Betrachter');
    assert.ok(!send(b, ed, { op: 'incognito', active: true }).blocked && boards.isIncognito(b));
    assert.ok(heard.some((m) => m.type === 'incognito' && m.on && !m.peers), 'alle erfahren es');
    heard.length = 0;
    // Signale, Kommen und Gehen, Hand
    for (const kind of ['cursor', 'caret', 'sel', 'editing', 'busy', 'reaction', 'summon']) boards.signal(b.id, 'c2', kind, { x: 1 });
    boards.announce(b.id, { type: 'join', user: { userId: '9', name: 'P9' } });
    boards.announce(b.id, { type: 'leave', clientId: 'c9' });
    await new Promise((r) => setTimeout(r, 120)); // Zeiger gehen gesammelt hinaus
    assert.deepStrictEqual(heard, [], 'nichts davon geht hinaus');
    assert.throws(() => boards.setHand(b.id, '2', true), (e) => e.status === 403);
    const late = person(b, 5, 'editor');
    assert.deepStrictEqual(boards.join(b.id, 'c5', late), [], 'Hinzukommende sehen niemanden');
    // Änderungen: ohne Namen, dauerhaft. Der Absender erfährt das Kennzeichen.
    const r = send(b, ed, { op: 'upsert', el: { ...card('neu'), author: 'P2', anon: false } }, { op: 'patch', id: 'alt', set: { title: 'anders' } }, { op: 'rename', name: 'Neu benannt' });
    assert.ok(b.elements.get('neu').anon === true && !b.elements.get('neu').author && r.marks.some((m) => m.id === 'neu' && m.anon));
    send(b, ed, { op: 'delete', id: 'alt' });
    assert.ok(logged.length >= 4 && logged.every(([, , uid, name]) => uid === null && name === 'Anonym'), JSON.stringify(logged));
    assert.strictEqual(b.trash.get('alt').by, null);
    const all = JSON.stringify(heard);
    assert.ok(heard.length && !/P2|"c2"|userId/.test(all), all);
    // Jede Operation, die es im Code gibt, ist entweder bewusst erlaubt oder gesperrt. Unbekanntes ist gesperrt.
    const known = ['../lib/boards.js', '../lib/retro.js'].flatMap((f) => [...require('fs').readFileSync(require.resolve(f), 'utf8').matchAll(/^\s+case '(\w+)':/gm)].map((m) => m[1]));
    assert.ok(known.length > 20 && known.includes('picker') && known.includes('upsert'));
    const named = ['privateMode', 'estimation', 'moderation', 'retro', 'discussion', 'poll', 'picker', 'presentation', 'breakout', 'commentLabels', 'scales', 'reveal'];
    const free = ['upsert', 'delete', 'tpatch', 'tstruct', 'rename', 'startView', 'background', 'clearReactions', 'cardFields', 'layers', 'timer', 'voting', 'spotlight', 'incognito'];
    assert.deepStrictEqual(known.filter((k) => !named.includes(k) && !free.includes(k)), [], 'neue Operation: hier einordnen, ob sie im Inkognito-Modus Namen zeigt');
    assert.ok(free.every((k) => boards.INCOGNITO_OPS.has(k)) && named.every((k) => k === 'moderation' || !boards.INCOGNITO_OPS.has(k)));
    assert.strictEqual(send(b, own, { op: 'neueFunktion' }).blocked, 'incognito');
    for (const op of ['privateMode', 'estimation', 'moderation', 'retro', 'discussion', 'poll', 'picker', 'presentation', 'breakout']) assert.strictEqual(send(b, own, { op, action: 'start', active: true }).blocked, 'incognito', op);
    // Routen: Nur die Erlaubnisliste geht
    const post = (path) => {
      try {
        boards.guardArchive({ method: 'POST', url: `/api/boards/${b.id}${path}` }, b);
        return true;
      } catch (e) {
        return e.code === 'incognito' ? false : e;
      }
    };
    assert.deepStrictEqual(['/ops', '/signal', '', '?x=1', '/favorite', '/members/3', '/archive', '/ops/', '/displays/3', '/board-notes'].map(post), Array(10).fill(true));
    const get = (path, board = b) => {
      try {
        boards.guardArchive({ method: 'GET', url: `/api/boards/${b.id}${path}` }, board);
        return true;
      } catch (e) {
        return e.code === 'incognito' ? false : e;
      }
    };
    assert.deepStrictEqual(['', '/activity', '/files/x/view', '/files/x/media', '/comment-voice/x', '/events?client=x', '/recordings/1/audio'].map((x) => get(x)), Array(7).fill(true));
    assert.deepStrictEqual(['/people', '/people?assignable=1', '/neue-funktion', '/files/x/y', '/files/x/media/y', '/comment-voice'].map((x) => get(x)), Array(6).fill(false));
    // Board nicht im Speicher: Es zählt, was in der Datenbank steht
    const stored = (modes) => get('/people', { id: 'nichtGeladen', modes });
    assert.deepStrictEqual([{ incognito: { active: true, endsAt: Date.now() + 9e4 } }, { voting: { active: true, quiet: true, endsAt: null } }, { incognito: { active: true, endsAt: 5 } }, { voting: { active: true } }, undefined].map(stored), [false, false, true, true, true]);
    assert.deepStrictEqual(['/chat', '/files', '/comment-voice', '/versions', '/reviews', '/recordings', '/recordings/camera', '/recordings/1/cut', '/owner', '/neue-funktion', '/ops/x', '/files/ops', '/versions/1/restore', '/deleted/alt/restore', '/displays'].map(post), Array(15).fill(false));
    // Beenden: nur die startende Person, Besitzer, Moderation. Auch dann nicht, wenn keine davon da ist: Das verriete es.
    const room = boards.rooms.get(b.id);
    room.delete('c1');
    room.delete('c2');
    assert.ok(send(b, late, { op: 'incognito', active: false }).blocked === 'incognitoLead' && boards.isIncognito(b));
    // Ebenso eine laufende Moderation: Gelingt das Beenden nur, wenn niemand davon da ist, wäre es eine Probe auf Anwesenheit
    b.session.moderation = { active: true, by: 'P1', byId: '1', facilitators: ['1'], editLock: false, reserveTools: false };
    assert.strictEqual(send(b, late, { op: 'moderation', active: false }).blocked, 'reserved', 'ohne Besitzer');
    room.set('c1', own);
    assert.strictEqual(send(b, late, { op: 'moderation', active: false }).blocked, 'reserved', 'mit Besitzer');
    b.session.moderation = null;
    // Verlängern darf jede Person, die bearbeiten darf, und niemand erfährt, wer es war
    const ends = b.session.incognito.endsAt;
    assert.ok(ends > Date.now() + 59 * 60000 && ends < Date.now() + 61 * 60000);
    heard.length = 0;
    send(b, late, { op: 'incognito', extend: true });
    assert.ok(b.session.incognito.endsAt === ends + 30 * 60000 && b.session.incognito.byId === '2' && !/P5|"5"/.test(JSON.stringify(heard)));
    for (let i = 0; i < 40; i++) send(b, late, { op: 'incognito', extend: true });
    assert.ok(b.session.incognito.endsAt <= Date.now() + 480 * 60000, 'höchstens acht Stunden im Voraus');
    send(b, vi, { op: 'incognito', extend: true });
    // c2 verlor kurz vor dem Ende die Verbindung, c8 vor langer Zeit
    const lost = { ...person(b, 8, 'editor'), res: {} };
    room.set('c8', lost);
    boards.leave(b.id, 'c8', lost.res);
    b.leftQuiet.set('c8', Date.now() - 61000);
    room.set('c2', ed);
    boards.leave(b.id, 'c2', ed.res);
    heard.length = 0;
    assert.ok(!send(b, own, { op: 'incognito', active: false }).blocked && !boards.isIncognito(b));
    const end = heard.find((m) => m.type === 'incognito');
    assert.ok(end && !end.on && end.peers.length === 2 && end.peers.every((p) => p.clientId !== 'c3'), 'danach sind alle wieder zu sehen');
    // Nachreichen ohne Namen: nur, wer beim Ende da war oder eben erst abriss, bis zur ersten Anfrage ohne Kennzeichen
    assert.deepStrictEqual(['c1', 'c2', 'c5', 'c8', 'c99', null].map((c) => boards.mayBeLate(b, c)), [true, true, true, false, false, false]);
    boards.endLate(b, 'c5');
    assert.ok(!boards.mayBeLate(b, 'c5') && boards.mayBeLate(b, 'c1'));
    b.late.set('c1', Date.now() - 1);
    assert.ok(!boards.mayBeLate(b, 'c1'), 'und nur kurz');
    room.set('c2', ed);
    // Was danach kommt, trägt wieder Namen, das Alte nicht. Nachzügler aus dem Modus bleiben namenlos.
    logged.length = 0;
    send(b, ed, { op: 'patch', id: 'neu', set: { title: 'x' } }, { op: 'upsert', el: card('offen') });
    assert.ok(b.elements.get('neu').anon && b.elements.get('offen').author === 'P2' && !b.elements.get('offen').anon);
    assert.deepStrictEqual(logged.map((x) => x[3]), ['Anonym', 'P2']);
    const tail = { ...ed, incognito: true };
    send(b, tail, { op: 'upsert', el: card('nachzug') });
    assert.ok(b.elements.get('nachzug').anon && logged.at(-1)[3] === 'Anonym');
    // Fremdes löschen oder Einstellungen ändern geht so nicht
    b.elements.set('fremd', card('fremd', { author: 'Früher' }));
    const wipe = send(b, tail, { op: 'delete', id: 'fremd' });
    assert.ok(wipe.blocked === 'incognitoLate' && b.elements.has('fremd') && wipe.revert[0].op === 'upsert');
    assert.ok(send(b, tail, { op: 'rename', name: 'Namenlos' }).blocked === 'incognitoLate' && b.name === 'Neu benannt');
    assert.ok(!send(b, tail, { op: 'delete', id: 'nachzug' }).blocked && !b.elements.has('nachzug'), 'Eigenes aus dem Modus schon');
    // Sticker, die im Modus geschaltet wurden und danach ankommen
    b.elements.set('st', { id: 'st', type: 'emoji', x: 0, y: 0, w: 9, h: 9, char: 'a', states: ['a', 'b'] });
    boards.applySticker(b, { op: 'sticker', id: 'st', to: 'b' }, { id: 2, display_name: 'P2' }, 'editor', new Set(), true);
    assert.deepStrictEqual([logged.at(-1)[1], logged.at(-1)[3]], ['st', 'Anonym']);
    // Endet im selben Paket: Der Rest entstand noch im Modus
    send(b, ed, { op: 'incognito', active: true, minutes: 1 });
    send(b, { ...ed, incognito: true }, { op: 'incognito', active: false }, { op: 'upsert', el: card('rest') });
    assert.ok(!boards.isIncognito(b) && b.elements.get('rest').anon);
    // Endet von selbst
    send(b, ed, { op: 'incognito', active: true, minutes: 1 });
    b.session.incognito.endsAt = Date.now() - 1;
    heard.length = 0;
    send(b, own, { op: 'incognito', active: true }); // läuft schon: ändert nichts, stellt aber den Zeitgeber neu
    await new Promise((r) => setTimeout(r, 80));
    assert.ok(!boards.isIncognito(b) && heard.some((m) => m.type === 'incognito' && !m.on && m.auto), 'von selbst zu Ende');
    // Mit einer Abstimmung: gilt genau so lange
    send(b, ed, { op: 'voting', voting: { active: true, startedAt: 5, quiet: true } });
    assert.ok(boards.isIncognito(b));
    send(b, ed, { op: 'voting', voting: { ...b.session.voting, active: false } });
    assert.ok(!boards.isIncognito(b));
    activity.record = record;
  }

  /* ---- Inkognito-Modus: Wer was tat, ist an nichts zu erkennen ---- */
  // Derselbe Ablauf mehrmals, jedes Mal handelt jemand anderes: alles A, alles B, abwechselnd, dazu Gast, Schnittstelle und zweiter Tab.
  // Was die anderen davon erfahren (Live-Stream, Begrüßung, Nachfragen, Verlauf, auch nach dem Ende), muss gleich sein. Das findet auch
  // Merkmale, an die hier niemand gedacht hat. Die Eingaben tragen absichtlich Kennungen, die ihre Person verraten, so wie sie ältere
  // Browserfenster bilden. Verglichen wird der Rohtext, also auch die Reihenfolge der Felder.
  {
    const crypto = require('crypto');
    db.one = async (q) => (/server_secrets/.test(String(q)) ? { value: 'geheimnis' } : null);
    await boards.load('gibtesnicht'); // lädt nur das Geheimnis für die Kennungen
    // Zeitpunkte des Servers und die Kennungen der Verbindungen unterscheiden sich von Lauf zu Lauf; Kennungen neuer Elemente sind Zufall
    const plain = (b, v, names) => {
      let text = JSON.stringify(v, (k, x) => (['at', 'startedAt', 'endsAt', 'createdAt', 'updatedAt'].includes(k) && x ? (k === 'endsAt' ? x < 1.89e12 ? 'Zeit' : x % 1000 : 'Zeit') : k === 'id' && x === b.id ? 'Board' : x));
      for (const [from, to] of names) text = text.replaceAll(from, to);
      return text;
    };
    const same = (runs, what) => {
      const [[first, one], ...rest] = Object.entries(runs);
      for (const [name, two] of rest) {
        let i = 0;
        while (i < one.length && one[i] === two[i]) i++;
        assert.ok(one === two, `${what}, Spur einer Person (${first} gegen ${name}): …${one.slice(Math.max(0, i - 200), i + 120)}…\n gegen …${two.slice(Math.max(0, i - 40), i + 120)}`);
      }
      return one;
    };
    const joined = (b, uid, role, raw = 'roh' + uid) => {
      const clientId = boards.connId(b.id, uid, raw);
      const c = { res: { poll: true, queue: [], push() {}, end() {} }, user: { name: 'P' + uid, color: '#0000' + uid, clientId, userId: String(uid) }, role, uid: String(uid), sid: 's', raw };
      boards.join(b.id, clientId, c);
      return c;
    };
    const recording = async (fn) => {
      const logged = [], record = activity.record;
      activity.record = (id, actor, kind, el, o) => logged.push([actor, kind, el?.id, o]);
      try {
        return [await fn(), logged];
      } finally {
        activity.record = record;
      }
    };

    // Alles, was Bearbeitende tun können. pick: wer an der Reihe ist. device: Merkmal des Geräts
    const world = async (pick, device) => {
      const table = { id: 'tab', type: 'table', x: 0, y: 900, w: 300, h: 200, rows: 2, cols: 2, cells: [['a', 'b'], ['c', 'd']], z: 1 };
      const b = board([card('k', { author: 'Früher' }), { id: 'n', type: 'sticky', x: 0, y: 0, w: 100, h: 100, text: 'Text', z: 1 }, table, frame('f1', 0), frame('g', 5000, { concealed: true }),
        { id: 'st', type: 'emoji', x: 0, y: 0, w: 9, h: 9, char: 'a', states: ['a', 'b'], z: 1 }]);
      b.opSeq = 1000;
      const own = joined(b, 1, 'owner'), vi = joined(b, 3, 'viewer'), other = joined(b, 7, 'editor');
      const people = [joined(b, 21, 'editor'), joined(b, 22, 'owner')];
      const heard = [];
      for (const c of [vi, other]) c.res.push = (msg) => heard.push([c.uid, JSON.parse(JSON.stringify(msg))]);
      let turn = 0;
      const who = () => people[pick(turn++)];
      const act = (p, ops) => {
        const mark = `${p.uid}-geraet-${turn}`;
        // Beigaben eines fremden oder veränderten Browsers
        return send(b, p, ...ops.map((o) => (['ttext', 'tpatch', 'tstruct'].includes(o.op) ? { ...o, opId: mark, by: p.uid, clientId: p.user.clientId, ...(o.props ? { props: { ...o.props, spur: p.uid } } : {}) } : o)));
      };
      const by = (...ops) => act(who(), ops);
      const type = (o, i) => by({ op: 'ttext', ops: [{ p: 0, i }], base: b.opSeq, ...o });
      const [, logged] = await recording(async () => {
        send(b, own, { op: 'incognito', active: true });
        const from = b.opSeq;
        type({ id: 'n', field: 'text' }, 'x');
        type({ id: 'n', field: 'text' }, 'y');
        type({ id: 'tab', cell: [0, 0] }, 'z');
        type({ id: 'tab', cell: [0, 0] }, 'q');
        for (const id of ['neu1', 'neu2']) by({ op: 'upsert', el: device ? { ...card(id), author: 'ich' } : { author: 'du', ...card(id) } });
        by({ op: 'upsert', el: { id: 'stift', type: 'pen', x: 0, y: 0, w: 9, h: 9, points: device ? [[0, 0], [5, 5]] : [[0, 0, 0.3], [5, 5, 0.7]], z: 1 } });
        by({ op: 'patch', id: 'k', set: device ? { title: 'anders', color: '#ff0000' } : { color: '#ff0000', title: 'anders' } });
        by({ op: 'patch', id: 'neu1', set: { status: 'offen' } });
        by({ op: 'tpatch', id: 'tab', cells: [[1, 1, 'neu']], styles: [[1, 1, device ? { b: true, al: 'left' } : { al: 'left', b: true, spur: 1 }]], props: device ? { x: 5, w: 400 } : { w: 400, x: 5 } });
        by({ op: 'tstruct', id: 'tab', action: 'insertRows', at: 1, count: 1 });
        by({ op: 'layers', action: 'add', entry: { id: 'l_neue1', name: 'Neu' } });
        by({ op: 'background', background: '#ff0000' }, { op: 'rename', name: 'Anders' });
        by({ op: 'timer', timer: { duration: 60000, running: true, remaining: 60000, endsAt: 1900000000000 + (device ? 37 : 412) } });
        by({ op: 'spotlight', spotlight: { frame: 'f1' } });
        by({ op: 'incognito', extend: true });
        for (const kind of ['cursor', 'caret', 'sel', 'busy', 'editing', 'presence']) boards.signal(b.id, who().user.clientId, kind, { x: 1 });
        const changed = new Set(), p = who();
        boards.applySticker(b, { op: 'sticker', id: 'st', to: 'b' }, { id: p.uid, display_name: p.user.name, color: p.uid }, p.role, changed);
        boards.sendLight(b, changed);
        by({ op: 'delete', id: 'k' });
        // Nachfragen nach dem, was andere tippten
        for (const o of [{ id: 'n', field: 'text' }, { id: 'tab', cell: [0, 0] }]) for (const c of [other, vi]) send(b, c, { op: 'tsync', base: from, ...o });
        // Jemand lädt neu: andere Kennung, hinten in der Reihe
        const back = who();
        boards.leave(b.id, back.user.clientId, back.res);
        boards.announce(b.id, { type: 'leave', clientId: back.user.clientId });
        Object.assign(back, joined(b, back.uid, back.role, `neu${back.uid}`));
        boards.announce(b.id, { type: 'join', user: back.user }, back.user.clientId);
        await new Promise((r) => setTimeout(r, 120));
        heard.push(boards.serialize(b, '7', false, 'editor'));
        // Nach dem Ende: Nachzügler und sofort gesendete Zeiger
        const before = new Set([...boards.rooms.get(b.id).keys()]);
        send(b, own, { op: 'incognito', active: false });
        assert.ok([...boards.rooms.get(b.id)].every(([cid, c]) => !before.has(cid) && c.user.clientId === cid), 'alle haben eine neue Kennung');
        const last = who();
        assert.ok(boards.mayBeLate(b, last.user.clientId));
        act({ ...last, incognito: true }, [{ op: 'upsert', el: card('nachzug') }, { op: 'patch', id: 'n', set: { x: 40 } }, { op: 'ttext', id: 'n', field: 'text', ops: [{ p: 0, i: 'w' }], base: b.opSeq }]);
        for (const kind of ['cursor', 'sel', 'editing']) boards.signal(b.id, last.user.clientId, kind, { x: 1 });
        await new Promise((r) => setTimeout(r, 120));
        heard.push(boards.serialize(b, '7', false, 'editor'));
      });
      const names = [...boards.rooms.get(b.id).values()].map((c) => [c.user.clientId, `Verbindung ${c.user.name}`]);
      return plain(b, [heard, logged], names);
    };
    const all = same({ 'alles A': await world(() => 0, 0), 'alles B': await world(() => 1, 1), abwechselnd: await world((t) => t % 2, 1), umgekehrt: await world((t) => (t + 1) % 2, 0) }, 'Bearbeitende');
    const end = all.indexOf('"type":"incognito","on":false');
    assert.ok(all.length > 2000 && end > 0 && !/geraet|"opId"|P21|P22|spur/.test(all.slice(0, end)), 'auch nichts Gleichbleibendes nennt sie');
    assert.ok(/"edits":\[\{/.test(all) && /"entries":\[\{/.test(all) && /"peers":\[\{[^\]]*P21/.test(all) && all.includes('nachzug'), 'Gegenprobe: Eingabeschritte, Anwesende und Nachzug waren dabei');

    // Dieselbe Notiz auf jedem Weg: Bearbeitende, Gast mit Beiträgen, Schnittstelle, zweiter Tab, ältere Browserfassung
    const RND = 'AAAAAAAAAAAA';
    const notes = async (way) => {
      const b = board([]);
      b.opSeq = 1000;
      const own = joined(b, 1, 'owner'), vi = joined(b, 3, 'viewer');
      const heard = [];
      vi.res.push = (msg) => heard.push(JSON.parse(JSON.stringify(msg)));
      const p = joined(b, way === 'Gast' ? 50 : 21, way === 'Gast' ? 'contributor' : 'editor');
      const tab = way === 'zweiter Tab' ? joined(b, 21, 'editor', 'tab2') : p;
      const as = (c) => (way === 'Gast' ? { ...c, noteLimit: 20 } : way === 'Schnittstelle' ? { uid: c.uid, role: c.role, user: { ...c.user, clientId: null } } : c);
      const id = `g${RND}${crypto.createHash('sha256').update(`${boards.idKey(b.id, p.uid)}:${RND}`).digest('hex').slice(0, 16)}`;
      const values = { x: 100, y: 100, w: 200, h: 200, z: 1, fill: '#fff9b1', text: '', fontSize: 'auto' };
      const el = way === 'Schnittstelle' ? { ...require('../lib/api-elements').forCreate({ type: 'sticky', x: 100, y: 100 }), id, z: 1 }
        : way === 'ältere Fassung' ? { text: '', fontSize: 'auto', ...values, bold: false, author: 'P21', type: 'sticky', id } : { id, type: 'sticky', author: p.user.name, ...values };
      const [, logged] = await recording(async () => {
        send(b, own, { op: 'incognito', active: true });
        for (const [c, op] of [[p, { op: 'upsert', el }], [tab, { op: 'patch', id, set: { text: 'Hallo', bold: true } }], [p, { op: 'patch', id, set: { fill: '#ffc9c9', x: 300 } }], [tab, { op: 'patch', id, set: { bold: false } }]]) {
          assert.ok(!send(b, as(c), op).blocked, `${way}: angenommen`);
        }
        heard.push(boards.serialize(b, '3', false, 'viewer'));
      });
      return plain(b, [heard, logged], [[id, 'Kennung']]);
    };
    const runs = {};
    for (const way of ['Bearbeitende', 'Gast', 'Schnittstelle', 'zweiter Tab', 'ältere Fassung']) runs[way] = await notes(way);
    assert.ok(same(runs, 'Notiz').includes('Hallo'));
    db.one = async () => null;
  }

  /* ---- Inkognito-Modus: Nachzug, Fenster von vor dem Update, Anwesende danach ---- */
  {
    const named = (id, o = {}) => ({ id, type: 'sticky', x: 0, y: 0, w: 200, h: 200, text: 'wichtiger Text von früher, der hier stehen bleibt', author: 'Früher', z: 1, fill: '#fff9b1', ...o });
    const table = { id: 'tab', type: 'table', x: 0, y: 900, w: 300, h: 200, rows: 2, cols: 2, cells: [['Umsatz im Jahr', 'b'], ['c', 'd']], z: 1 };
    const b = board([named('n1'), named('n2'), named('n3', { anon: true, author: undefined }), named('n4'), table, card('karte', { author: 'P1' })]);
    const own = person(b, 1, 'owner'), ed = person(b, 2, 'editor'), old = person(b, 6, 'editor'), vi = person(b, 3, 'viewer');
    old.old = true;
    old.raw = 'selbst';
    const heard = [];
    vi.res.push = (msg) => heard.push(JSON.parse(JSON.stringify(msg)));
    const logged = [], record = activity.record;
    activity.record = (id, actor, kind, el) => logged.push([kind, el?.id, actor.name]);
    // Umwandeln steht im Verlauf, auch in einen Strich
    send(b, ed, { op: 'upsert', el: { id: 'n4', type: 'pen', x: 0, y: 0, w: 9, h: 9, points: [[0, 0], [5, 5]], z: 1 } });
    assert.deepStrictEqual(logged, [['changed', 'n4', 'P2']], 'Umwandeln in einen Strich ohne Eintrag');
    send(b, own, { op: 'incognito', active: true, minutes: 1 });
    assert.ok(b.session.incognito.endsAt > Date.now() + 29 * 60000, 'mindestens 30 Minuten');
    send(b, own, { op: 'incognito', active: false });
    send(b, own, { op: 'incognito', active: true, minutes: 9999 });
    assert.ok(b.session.incognito.endsAt < Date.now() + 481 * 60000, 'höchstens 8 Stunden');
    assert.strictEqual(send(b, ed, { op: 'incognito', extend: true }).blocked, 'incognitoMax', 'Verlängern am Anschlag meldet sich');
    boards.signal(b.id, 'c6', 'sel', ['n1']);
    send(b, own, { op: 'incognito', active: false });
    const tail = { ...ed, incognito: true };
    const ok = (op) => {
      const conflicts = boards.lateConflicts(b, [op], '2'), r = send(b, tail, op);
      assert.strictEqual(conflicts.length > 0, r.blocked === 'incognitoLate', `Vorprüfung und Ausführung uneins: ${JSON.stringify(op)}`);
      return !r.blocked;
    };
    const patch = (id, set, unset = []) => ({ op: 'patch', id, set, unset });
    for (const op of [patch('n1', { x: 300, y: -40 }), patch('n1', { text: 'wichtiger Text von früher, der hier stehen bleibt. Und mehr' }), { op: 'ttext', id: 'n1', field: 'text', ops: [{ p: 0, i: 'a' }], base: b.opSeq, opId: 'x' }, patch('n3', { text: '' }), { op: 'tpatch', id: 'tab', cells: [[1, 0, 'cd']] }, { op: 'upsert', el: card('ganzneu') }]) {
      assert.ok(ok(op), `erlaubt: ${JSON.stringify(op)}`);
    }
    for (const op of [{ op: 'delete', id: 'n2' }, patch('n2', { text: '' }), patch('n2', { text: 'x' }), patch('n2', { w: 1, h: 1 }), patch('n2', { x: 999999 }), patch('n2', { fill: '#000000' }), patch('n2', { type: 'shape' }),
      { op: 'upsert', el: { id: 'karte', type: 'pen', x: 0, y: 0, w: 1, h: 1, points: [[0, 0], [1, 1]], z: 1 } }, { op: 'tpatch', id: 'tab', cells: [[0, 0, '']] }, { op: 'tstruct', id: 'tab', action: 'deleteRows', at: 0, count: 1 }]) {
      const before = JSON.stringify([...b.elements]);
      assert.ok(!ok(op), `abgelehnt: ${JSON.stringify(op)}`);
      assert.strictEqual(JSON.stringify([...b.elements]), before, 'nichts geändert');
    }
    // Viele kleine Schritte dürfen zusammen nicht mehr als einer
    for (let i = 0; i < 30; i++) send(b, tail, patch('n2', { text: b.elements.get('n2').text.slice(3) }));
    assert.ok(b.elements.get('n2').text.length >= 28, 'scheibchenweise geleert');
    // Alte Fenster: ohne Kennzeichen, der Server übernimmt die Karenz
    heard.length = 0;
    for (const c of [ed, old]) boards.signal(b.id, c.user.clientId, 'sel', ['n1']);
    b.endedAt = Date.now() - 4000;
    assert.ok(!heard.length && boards.lateOld(b, old) && !boards.lateOld(b, ed));
    for (const c of [ed, old]) boards.signal(b.id, c.user.clientId, 'sel', ['n1']);
    assert.deepStrictEqual(heard.map((m) => m.from), ['c2'], 'alte Fenster länger still');
    b.endedAt = Date.now() - 16000;
    boards.signal(b.id, old.user.clientId, 'sel', ['n1']);
    assert.ok(heard.length === 2 && !boards.lateOld(b, old));
    // Sie erkennen die eigene Präsentation weiter an ihrer eigenen Kennung, alle anderen an der des Servers
    old.res.got = [];
    heard.length = 0;
    send(b, old, { op: 'presentation', action: 'start', slide: { x: 0, y: 0, w: 100, h: 100, i: 0, n: 1 } });
    assert.ok(old.res.got.find((o) => o.op === 'presentation').presentation.clientId === 'selbst' && heard[0].ops[0].presentation.clientId === old.user.clientId);
    assert.strictEqual(boards.presentationFor(b.session.presentation, old).clientId, 'selbst');
    // Reihenfolge der Anwesenden: nicht die des Beitritts
    const names = boards.join(b.id, 'c0', { ...person(b, 0, 'viewer') }).map((u) => u.name);
    assert.deepStrictEqual(names, [...names].sort());
    activity.record = record;
  }

  /* ---- Moderation: eintragen lässt sich nur, wer da ist oder Zugriff hat ---- */
  {
    const b = board([frame('zu', 0, { concealed: true }), { id: 'drin', type: 'sticky', x: 10, y: 10, w: 20, h: 20, text: 'verborgen', z: 1 }]);
    const owner = person(b, 1, 'owner');
    person(b, 2, 'editor');
    person(b, 3, 'contributor');
    person(b, 4, 'viewer');
    person(b, 5, 'commenter');
    send(b, owner, { op: 'moderation', active: true });
    const add = (id, o = {}) => (boards.applyOps(b, [{ op: 'moderation', addFacilitator: id }], { ...owner, ...o }), b.session.moderation.facilitators);
    for (const id of ['0', '00', '007', '3', '4', '5', '99', '-1', 'x', {}]) assert.deepStrictEqual(add(id), ['1'], `eingetragen: ${id}`);
    assert.deepStrictEqual(add('2'), ['1', '2'], 'anwesende Person');
    assert.deepStrictEqual(add('7', { facilitators: new Set(['7']) }), ['1', '2', '7'], 'Mitglied, gerade nicht da');
    // Inkognito: Ob es gelingt, verriete sonst, wer da ist
    send(b, owner, { op: 'moderation', removeFacilitator: '2' });
    b.session.incognito = { active: true };
    assert.ok(boards.isIncognito(b) && !add('2').includes('2') && add('2', { facilitators: new Set(['2']) }).includes('2'), 'Inkognito');
    b.session.incognito = null;
    // Mit dem Recht zu bearbeiten endet auch die Moderation: sofort in der Wirkung, und beim nächsten Verbinden im Eintrag
    const drin = b.elements.get('drin'), roles = ['editor', 'commenter', 'viewer', 'contributor', null, undefined];
    assert.deepStrictEqual(roles.map((r) => boards.isFacilitator(b, '2', r)), [true, false, false, false, false, false], 'Moderieren verlangt das Recht zu bearbeiten');
    assert.deepStrictEqual(roles.map((r) => boards.canSeeElement(b, drin, '2', r)), [true, false, false, false, false, false], 'Verborgenes ebenso');
    boards.join(b.id, 'wieder', { ...person(b, 2, 'viewer'), user: { name: 'P2', clientId: 'wieder' } });
    assert.ok(!b.session.moderation.facilitators.includes('2') && b.session.moderation.facilitators.includes('7'), 'der Eintrag endet mit');
    assert.ok(!boards.isFacilitator(b, '2', 'editor'), 'eine spätere Hochstufung bringt ihn nicht zurück');
  }

  /* ---- Felder für Menschen ohne Zugriff: Neue müssen bewusst eingeordnet werden ---- */
  {
    const { SHOWN, COPIED, WITHHELD, copied, shown } = require('../lib/public-content');
    const read = (f) => require('fs').readFileSync(require('path').join(__dirname, '..', f), 'utf8');
    const rules = read('lib/sanitize.js'), known = new Set([...Object.values(COPIED).flat(), ...WITHHELD]), found = new Set();
    const body = rules.slice(rules.indexOf('function sanitizeElement'), rules.indexOf('// Alle Zuständigen einer Karte'));
    for (const m of body.matchAll(/'(\w+)' in o\b|\bo\.(\w+)|delete o\.(\w+)/g)) found.add(m[1] || m[2] || m[3]);
    for (const m of body.matchAll(/for \(const k of \[([^\]]+)\]\) (?:if \((?:typeof o\[k\]|k in o|o\.type[^)]*k in o)|\{\s+if \(k in o)/g)) for (const x of m[1].matchAll(/'(\w+)'/g)) found.add(x[1]);
    for (const m of read('lib/api-elements.js').matchAll(/\bf\('(\w+)'/g)) found.add(m[1]);
    for (const f of ['core', 'ui', 'images', 'files', 'convert', 'layers', 'layout', 'stickers', 'board-extras', 'board-tools', 'link-cards', 'template-kit']) {
      for (const m of read(`public/js/${f}.js`).matchAll(/updateEl\([\w.]+, \{([^{}]*)\}/g)) for (const x of m[1].matchAll(/(?:^|,)\s*(\w+)(?=\s*[:,]|\s*$)/g)) found.add(x[1]);
    }
    for (const k of ['id', 'type']) found.delete(k);
    assert.ok(found.size > 80, `Felder gefunden: ${found.size}`);
    assert.deepStrictEqual([...found].filter((k) => !known.has(k)), [], 'Neues Feld: in lib/public-content.js bei SHOWN oder EDITED aufnehmen oder unter WITHHELD begründet zurückhalten');
    assert.deepStrictEqual(Object.values(COPIED).flat().filter((k) => WITHHELD.includes(k)), []);
    for (const type of Object.keys(SHOWN)) {
      const el = { id: 'x', type, cells: [['a']], neuesFeld: 'NEU', ...Object.fromEntries(WITHHELD.map((k) => [k, 'GEHEIM'])) };
      for (const out of [shown(el), copied(el)]) assert.ok(!/NEU|GEHEIM/.test(JSON.stringify(out)), `${type}: ${JSON.stringify(out)}`);
    }
    // Klebepunkte behalten ihren Halt; was auf Fehlendes zeigt, geht nicht hinaus
    const { closed } = require('../lib/public-content');
    const dot = (id, to) => copied({ id, type: 'emoji', char: '🔴', glue: true, anchor: { id: to, rx: 0.5, ry: 0.5 } });
    const out = closed([{ id: 'n', type: 'sticky', linkTo: 'geheim', blockedBy: ['geheim', 'n'] }, dot('p', 'n'), dot('q', 'geheim'), { id: 'm', type: 'sticky', linkTo: 'n' }, { id: 'l', type: 'connector', label: 'x', from: { id: 'n' }, to: { id: 'geheim' } }]);
    assert.ok(out.length === 4 && out[3].linkTo === 'n' && out[1].anchor.id === 'n' && !out[2].anchor && out[2].glue && !JSON.stringify(out).includes('geheim'), JSON.stringify(out));
    assert.deepStrictEqual(closed([{ id: 'n', type: 'sticky', linkTo: 'l' }, { id: 'c', type: 'chart', sourceId: 'geheim' }, { id: 'l', type: 'connector', from: { id: 'n' }, to: { id: 'geheim' } }]), [{ id: 'n', type: 'sticky' }, { id: 'c', type: 'chart' }]);
    assert.ok(!copied({ id: 'x', type: 'emoji', char: 'a', anchor: { id: 'n' } }).anchor, 'nur Klebepunkte');
    assert.ok(shown({ id: 'x', type: 'comment' }) === null && copied({ id: 'x', type: 'constructor' }) === null);
    assert.deepStrictEqual(copied({ id: 'x', type: 'card', title: 'K', cf_abcd: '1', cf_: '2' }), { id: 'x', type: 'card', title: 'K', cf_abcd: '1' });
    // Gesperrtes mit Autor ist kein Hintergrund und wird es durch die Kopie nicht
    assert.deepStrictEqual([{ author: 'A' }, {}, { backdrop: false }, { anon: true }].map((o) => copied({ id: 'x', type: 'shape', locked: true, ...o }).backdrop), [false, true, false, false]);
  }

  /* ---- Synchronisierte Kopien: nur der Verweis am Element, Grenze je Board, Meldung nur an die, die den Inhalt haben ---- */
  {
    const { sanitizeElement } = require('../lib/sanitize'), { shown, copied } = require('../lib/public-content'), { toApi } = require('../lib/api-elements');
    const watch = require('../lib/synced-watch'), synced = require('../lib/synced');
    const REF = 'r'.repeat(24), copy = (id, o = {}) => ({ id, type: 'synced', x: 0, y: 0, w: 100, h: 100, z: 1, syncRef: REF, ...o });
    const clean = sanitizeElement(copy('s', { text: 'X', title: 'X', link: 'https://example.org', src: 'X', runs: [], locked: true }));
    assert.deepStrictEqual(Object.keys(clean).sort(), ['h', 'id', 'locked', 'syncRef', 'type', 'w', 'x', 'y', 'z']);
    for (const bad of ['kurz', 5, {}, `${REF}x`, '"><script>'.padEnd(24, 'x')]) assert.strictEqual(sanitizeElement(copy('s', { syncRef: bad })).syncRef, undefined);
    assert.strictEqual(sanitizeElement({ id: 'n', type: 'sticky', text: '', syncRef: REF }).syncRef, undefined, 'Verweis an einer Notiz');
    for (const out of [shown(clean), copied(clean), toApi(clean, { full: true })]) assert.ok(out.type === 'synced' && !JSON.stringify(out).includes(REF), 'Verweis geht hinaus');

    const b = board([{ id: 'n1', type: 'sticky', x: 0, y: 0, w: 10, h: 10, text: 'alt', z: 1 }]), ed = person(b, 2, 'editor');
    const reply = send(b, ed, ...Array.from({ length: 101 }, (_, i) => ({ op: 'upsert', el: copy('s' + i) })));
    assert.strictEqual([...b.elements.values()].filter((e) => e.type === 'synced').length, 100, 'Grenze je Board');
    assert.strictEqual(reply.blocked, 'syncedLimit');
    assert.strictEqual(send(b, ed, { op: 'upsert', el: copy('s0', { x: 50 }) }).blocked, undefined, 'Verschieben an der Grenze');
    send(b, ed, { op: 'upsert', el: copy('n1') }, { op: 'upsert', el: { id: 's1', type: 'sticky', x: 0, y: 0, w: 10, h: 10, text: 'x', z: 1 } });
    assert.ok(b.elements.get('n1').text === 'alt' && b.elements.get('s1').type === 'synced', 'Wechsel der Art');

    // Ausschnitt: Reihenfolge der Ebenen, Linien nur mit beiden Enden, zu Großes wird nicht gekürzt
    const line = (id, from, to) => ({ id, type: 'connector', from, to, z: 9 }), note = (id, x, o = {}) => ({ id, type: 'sticky', x, y: 10, w: 20, h: 20, text: id, z: 5, ...o });
    const src = board([frame('f', 0), note('a', 10, { layer: 'l_frei' }), note('b', 40, { z: 7 }), note('weg', 900), line('ab', { id: 'a' }, { id: 'b' }), line('aus', { id: 'a' }, { id: 'weg' })], LOCKED);
    const got = synced.content(src, ['f']).data;
    assert.deepStrictEqual(got.elements.map((e) => [e.id, e.z, e.layer]), [['f', 1, undefined], ['b', 2, undefined], ['ab', 3, undefined], ['a', 4, undefined]]);
    assert.deepStrictEqual(got.box, { x: 0, y: 0, w: 400, h: 300 });
    assert.strictEqual(synced.content(src, ['fehlt']), null);
    const many = synced.content(board([frame('f', 0), ...Array.from({ length: 1000 }, (_, i) => note('m' + i, 10))]), ['f']).data;
    assert.ok(many.big === true && !many.elements, 'zu viele Elemente');

    // Meldungen
    const told = (c) => c.res.queue2.filter((m) => m.type === 'synced').length;
    const there = board([]), has = person(there, 5, 'viewer'), not = person(there, 6, 'viewer');
    for (const c of [has, not]) {
      c.res.queue2 = [];
      c.res.push = (m) => c.res.queue2.push(m);
    }
    watch.add(src.id, there.id, '5');
    const since = watch.mark();
    boards.kickWhere(src.id, () => false, 'access');
    assert.ok(told(has) === 1 && told(not) === 0 && watch.cutSince(src.id, since) && !watch.cutSince(b.id, since), 'Entzug wird sofort gemeldet');
    assert.deepStrictEqual(has.res.queue2, [{ type: 'synced' }], 'Meldung nennt nichts');
    watch.add(src.id, there.id, '5'); // jede Meldung gilt einmal, bis der Browser wieder nachfragt
    const writer = person(src, 2, 'editor');
    for (let i = 0; i < 20; i++) send(src, writer, { op: 'upsert', el: note('b', 40 + i) });
    assert.strictEqual(told(has), 1, 'Änderungen werden gebündelt');
    await new Promise((r) => setTimeout(r, watch.WAIT_MS + 400));
    assert.ok(told(has) === 2 && told(not) === 0, 'eine Meldung für viele Änderungen');

    // Prüfsumme des Ausschnitts: Unbeteiligtes ändert sie nicht, alles Sichtbare und jede Änderung der Sichtbarkeit schon
    const look = board([frame('f', 0), note('a', 10), note('b', 40), note('weit', 900), note('kind', 200), line('ast', { id: 'a' }, { id: 'kind' }), { ...frame('zu', 5000), w: 50, h: 50 }], { layers: [{ id: 'l1', name: 'x' }] });
    look.elements.set('ast', { ...look.elements.get('ast'), mind: true });
    let was = synced.content(look, ['f']).stand;
    const step = (what, changes, el, session) => {
      if (el) look.elements.set(el.id, { ...look.elements.get(el.id), ...el });
      if (session) Object.assign(look.session, session);
      look.seq++;
      const now = synced.content(look, ['f'])?.stand;
      assert.strictEqual(now !== was, changes, what);
      was = now;
    };
    step('nichts', false);
    step('Unbeteiligtes', false, { id: 'weit', text: 'neu' });
    step('Autor', false, { id: 'a', author: 'Wer' });
    step('Text', true, { id: 'a', text: 'neu' });
    step('hinein', true, { id: 'weit', x: 100 });
    step('hinaus', true, { id: 'weit', x: 900 });
    step('eingeklappt', true, { id: 'a', collapsed: true });
    step('ausgeklappt', true, { id: 'a', collapsed: undefined });
    step('privat', true, { id: 'b', priv: '9' });
    step('aufgedeckt', true, { id: 'b', priv: undefined });
    step('Ebene', true, { id: 'a', layer: 'l1' });
    step('Hintergrund', true, null, { background: '#fff3bf' });
    step('verdeckter Rahmen darüber', true, { id: 'zu', x: 40, y: 10, concealed: true });
    step('wieder offen', true, { id: 'zu', x: 5000, concealed: undefined });
    step('Rahmen selbst verdeckt', true, { id: 'f', concealed: true });
    assert.strictEqual(synced.content(look, ['f']), null, 'verdeckter Rahmen');
    step('und offen', true, { id: 'f', concealed: undefined });
    look.elements.get('a').text = 'an Ort und Stelle'; // so ändert lib/boards.js nichts, auffallen muss es trotzdem
    step('dasselbe Objekt', true);

    // Abrufen: Datenbank und Rechte nachgebaut
    const auth = require('../lib/auth'), real = { query: db.query, many: boards.accessMany, access: boards.access };
    const refs = (n, kind = 'ref') => Array.from({ length: n }, (_, i) => `${kind}${i}`.padEnd(24, 'x')); // jeder Ausschnitt mit eigener Kennung
    let areas = [], role = 'viewer', asked = 0;
    db.query = async (sql, args) => {
      if (/synced_areas a JOIN/.test(sql)) return { rows: areas.filter((a) => args[0].includes(a.id)) };
      if (/board_visits/.test(sql)) asked++;
      return { rows: [], rowCount: 0 };
    };
    boards.accessMany = async (ids) => {
      asked++;
      return ids.filter(Boolean).map((id) => ({ board: { id, name: 'S', owner_id: 1, copy_policy: 'all', member_role: role }, role }));
    };
    boards.access = async (id) => ({ board: { id }, role: 'viewer' });
    const copies = (n, kind) => board(refs(n, kind).map((r, i) => copy('k' + i, { syncRef: r })));
    // Längster Halt der Ereignisschleife während fn
    const stall = async (fn) => {
      let last = performance.now(), worst = 0;
      const beat = () => {
        worst = Math.max(worst, performance.now() - last);
        last = performance.now();
      };
      const timer = setInterval(beat, 2);
      await new Promise((r) => setTimeout(r, 20));
      worst = 0;
      const out = await fn();
      await new Promise((r) => setTimeout(r, 5));
      beat();
      clearInterval(timer);
      return { out, ms: Math.round(worst) };
    };
    try {
      // 100 Ausschnitte mit je einem Bild von 4,9 MB: Es wird nur gerechnet, was in die Antwort passt, der Rest steht unter later
      const image = 'data:image/png;base64,' + 'A'.repeat(4.9 * 1024 * 1024);
      const big = board([{ id: 'img', type: 'image', x: 0, y: 0, w: 9, h: 9, z: 1, src: image }, ...refs(100).map((_, i) => note('n' + i, 100))]), to = copies(100), me = { id: 71, role: 'user' };
      areas = refs(100).map((id, i) => ({ id, board_id: big.id, element_ids: ['img', 'n' + i], updated_at: 't' }));
      const first = await stall(() => synced.read(to.id, me, 'viewer', refs(100).join()));
      assert.ok(Object.keys(first.out.areas).length === 2 && first.out.later.length === 98, 'Antwortgrenze');
      const have = new Map();
      for (let i = 0; have.size < 100 && i < 60; i++) for (const [k, a] of Object.entries((await synced.read(to.id, me, 'viewer', refs(100).map((r) => (have.has(r) ? `${r}:${have.get(r)}` : r)).join())).areas)) have.set(k, a.stand);
      assert.strictEqual(have.size, 100, 'nach und nach kommt alles');
      send(big, person(big, 2, 'editor'), { op: 'upsert', el: note('fremd', 9000) });
      const calm = await stall(() => synced.read(to.id, me, 'viewer', refs(100).map((r) => `${r}:${have.get(r)}`).join()));
      assert.ok(Object.values(calm.out.areas).length === 100 && Object.values(calm.out.areas).every((a) => a.same), 'Unbeteiligte Änderung: alles gleich');

      // Zu große Frames werden nicht serialisiert, viele Frames auf einem vollen Board halten niemanden auf
      const huge = board([frame('f', 0), ...Array.from({ length: 30 }, (_, i) => ({ id: 'i' + i, type: 'image', x: 9, y: 9, w: 9, h: 9, z: 1, src: image + i }))]);
      areas = refs(100, 'gross').map((id) => ({ id, board_id: huge.id, element_ids: ['f'], updated_at: 't' }));
      const over = await stall(() => synced.read(copies(100, 'gross').id, { id: 72, role: 'user' }, 'viewer', refs(100, 'gross').join()));
      assert.ok(Object.values(over.out.areas).length === 100 && Object.values(over.out.areas).every((a) => a.big && !a.elements), 'zu große Frames');
      const full = board([...refs(100).map((_, i) => frame('f' + i, i * 500)), ...Array.from({ length: 20000 }, (_, i) => note('m' + i, (i % 100) * 500 + 10))]);
      areas = refs(100, 'voll').map((id, i) => ({ id, board_id: full.id, element_ids: ['f' + i], updated_at: 't' }));
      const wide = await stall(() => synced.read(copies(100, 'voll').id, { id: 73, role: 'user' }, 'viewer', refs(100, 'voll').join()));
      assert.ok(Object.values(wide.out.areas).some((a) => a.elements?.length === 201), 'volles Board');
      console.log(`Synchronisierte Kopien, längster Halt: große Bilder ${first.ms} ms, unbeteiligte Änderung ${calm.ms} ms, zu große Frames ${over.ms} ms, 100 Frames mit 20000 Elementen ${wide.ms} ms`);
      // Weite Grenze, weil Testrechner schwanken. Vorher waren es mehrere Sekunden
      for (const [what, r] of Object.entries({ first, calm, over, wide })) assert.ok(r.ms < 600, `${what}: hält ${r.ms} ms an`);

      // Entzug während des Rechnens, auch ohne Angabe eines Boards: neu gefragt, dann fehlt es ohne Hinweis
      areas = [{ id: refs(1, 'einzeln')[0], board_id: src.id, element_ids: ['f'], updated_at: 't' }];
      const single = copies(1, 'einzeln'), read = (user, fresh) => synced.read(single.id, { id: user, role: 'user' }, 'viewer', refs(1, 'einzeln')[0], fresh);
      assert.ok((await read(74)).areas[refs(1, 'einzeln')[0]].elements.length, 'Gegenprobe');
      const during = async (change, fresh) => {
        const load = boards.accessMany;
        boards.accessMany = async (...a) => {
          const out = await load(...a);
          boards.accessMany = load;
          change();
          return out;
        };
        return read(75, fresh);
      };
      const nothing = { areas: {} };
      assert.deepStrictEqual(await during(() => {
        role = null;
        boards.kickUser(src.id, 75);
      }), nothing, 'Entzug am Original');
      role = 'viewer';
      assert.deepStrictEqual(await during(() => boards.kickSessions(() => false), async () => null), nothing, 'Sitzung beendet');
      assert.ok((await during(() => boards.kickSessions(() => false), async () => ({ id: 75, role: 'user' }))).areas[refs(1, 'einzeln')[0]], 'Abmeldung einer anderen Person');

      // Unbekannt und verboten: gleiche Antwort, gleich viele Abfragen
      role = null;
      asked = 0;
      assert.deepStrictEqual(await read(76), nothing, 'ohne Zugriff');
      const forbidden = asked;
      areas = [];
      asked = 0;
      assert.deepStrictEqual(await read(76), nothing, 'unbekannt');
      assert.ok(asked === forbidden && asked === 2, `Abfragen: ${asked} und ${forbidden}`);

      // Ein Konto kann den Server nicht dauerhaft beschäftigen
      auth.addToLimit('synced-work:77', 600000, 1e9 + 1);
      await assert.rejects(() => read(77), (e) => e.status === 429);
    } finally {
      db.query = real.query;
      Object.assign(boards, { accessMany: real.many, access: real.access });
    }
  }

  /* ---- Einzeiliger Freitext ---- */
  {
    const { plainText } = require('../lib/plain-text');
    const blank = ['\u3164', '\u115f\u1160', '\uffa0 \uffa0', '\u2800\u2800', '\u200b\u2060', '\u0301\u0301', '\u200d'];
    for (const s of blank) assert.strictEqual(plainText(s, 300), '', JSON.stringify(s));
    assert.strictEqual(plainText('Name\u3164\u115f\u1160\u2800Ende', 300), 'Name Ende');
    assert.strictEqual(plainText('Rechnung\u202efdp.exe', 300), 'Rechnungfdp.exe');
    assert.ok([...plainText('Z' + '\u0335'.repeat(400) + 'a', 300)].length <= 8, 'gestapelte Akzente');
    // Schriften, die mehrere Zeichen je Buchstabe brauchen, Koreanisch und Emojis bleiben, wie sie sind
    for (const s of ['한국어 보드 설명', 'ㅋㅋㅋ 재미있는 보드', 'Tiếng Việt: Nguyễn, ưỡn ẹo', 'ที่นี่ น้ำ ผู้', 'שָׁלוֹם בְּרֵאשִׁ֖ית', 'བསྒྲུབས་ཧཱུྃ', 'क्षत्रिय र्‍य', 'မြန်မာဘာသာ', 'العَرَبِيَّةُ', '👨‍👩‍👧 ❤️ 1️⃣ 🇰🇷']) assert.strictEqual(plainText(s, 300), s.normalize('NFC'), s);
    assert.strictEqual(plainText('😀'.repeat(400), 300), '😀'.repeat(300));
    // normal ist normalize mit einer Grenze für Folgen von Akzenten; geprüft an allen Zeichen und an gewöhnlichen Texten, auch zerlegt
    const { normal, clean } = require('../lib/plain-text');
    let every = '';
    for (let c = 1; c < 0x30000; c++) if (c < 0xd800 || c > 0xdfff) every += `${String.fromCodePoint(c)}a`;
    const samples = [every, '각'.normalize('NFD').repeat(5000), ...['한국어', 'Nguyễn ưỡn ẹo', 'שָׁלוֹם בְּרֵאשִׁ֖ית', 'العَرَبِيَّةُ', 'क्षत्रिय र्‍य', 'བསྒྲུབས་ཧཱུྃ', 'ｶﾞｷﾞ ﬁ ①', 'a' + '\u0316\u0301'.repeat(15)].flatMap((s) => [s, s.normalize('NFD'), s.normalize('NFD').repeat(500)])];
    for (const s of samples) for (const form of ['NFC', 'NFD', 'NFKC', 'NFKD']) assert.ok(normal(s, form) === s.normalize(form), `${form}: ${s.slice(0, 20)}`);
    const MIB = 1024 * 1024, long = ['\u0301\u0316', '\uff9e\u0301', '\u0f73\u0f71', '\u{1d165}\u0301', 'a\u0301\u0316', '\u200c\u0301\u0316'].map((s) => s.repeat(MIB / 4));
    const auth = require('../lib/auth');
    // Namen von Personen: dieselbe Bereinigung. Wer seinen bisherigen Namen nur mitschickt, behält ihn.
    for (const s of [...blank, 'x'.repeat(61), '']) assert.throws(() => auth.validateName(s), { status: 400 }, JSON.stringify(s));
    for (const [given, want] of [['Erika\u202e Muster\u200b', 'Erika Muster'], ['  Ｊürgen\tvon  der Heide ', 'Jürgen von der Heide'], ['👨‍👩‍👧 Müller', '👨‍👩‍👧 Müller'], ['한국어', '한국어']]) assert.strictEqual(auth.validateName(given), want);
    assert.deepStrictEqual([auth.changedName({ displayName: '\u200b' }, '\u200b'), auth.changedName({}, 'Alt'), auth.changedName({ name: 'Neu\u200b' }, 'Alt')], ['\u200b', 'Alt', 'Neu']);
    const swift = (what, fn) => {
      const since = performance.now();
      try {
        fn();
      } catch (e) {
        if (!e.status) throw e;
      }
      const ms = performance.now() - since;
      assert.ok(ms < 1500, `${what}: ${Math.round(ms)} ms`);
    };
    for (const [i, s] of long.entries()) for (const form of ['NFC', 'NFKC']) swift(`normal ${form} ${i}`, () => normal(s, form));
    swift('clean', () => clean(long[0]));
    swift('Name', () => auth.validateName(long[0]));
    swift('E-Mail', () => require('../lib/email').normalizeEmail(long[1]));
    swift('Dateiname', () => require('../lib/files').cleanName(long[0]));
    // Kennwörter werden nie umgeformt: Jedes gültige ergibt genau den Wert von String.normalize, ob als ganzes Zeichen oder zerlegt getippt
    const { scryptSync } = require('crypto');
    for (const pw of ['Grüße aus Köln 7', 'Z' + '\u0301\u0316'.repeat(100) + ' lang genug', 'é'.repeat(255) + 'x']) {
      const made = await auth.hashPassword(pw), [, N, r, p, salt, hash] = made.split('$');
      assert.strictEqual(scryptSync(pw.normalize('NFKC'), Buffer.from(salt, 'base64'), Buffer.from(hash, 'base64').length, { N: +N, r: +r, p: +p, maxmem: 256 * MIB }).toString('base64'), hash, pw.slice(0, 10));
      for (const typed of [pw, pw.normalize('NFD'), pw.normalize('NFC')]) assert.ok(await auth.verifyPassword(typed, made), `anders getippt: ${pw.slice(0, 10)}`);
      for (const wrong of [pw + 'x', pw.slice(0, -1), pw + ' '.repeat(auth.MAX_PASSWORD), long[0]]) assert.ok(!(await auth.verifyPassword(wrong, made)), 'falsches Kennwort angenommen');
    }
    assert.ok(auth.MAX_PASSWORD >= 4 * require('../lib/password').MAX_LENGTH, 'kürzer als erlaubt, auch wenn ein Gerät Umlaute zerlegt sendet');
    // Neue Stellen im Server sollen normal benutzen. Ausnahmen haben unmittelbar davor eine enge Grenze.
    const fs = require('fs'), path = require('path'), root = path.join(__dirname, '../lib');
    const direct = fs.readdirSync(root, { recursive: true }).filter((f) => f.endsWith('.js') && /(?<!path)\.normalize\(/.test(fs.readFileSync(path.join(root, f), 'utf8'))).sort();
    assert.deepStrictEqual(direct, ['auth.js', 'plain-text.js', 'retro.js', 'team-join.js'], 'String.normalize ohne Längengrenze? plain-text.js: normal');
    assert.deepStrictEqual(boards.cleanTags(['a\u202eb', 'ab', '\u3164', ' Eins , Zwei ']), ['ab', 'Eins Zwei']);
    assert.throws(() => boards.cleanTags(['x'.repeat(31)]), /30 Zeichen/);
  }

  /* ---- Sammelaktion: Ergebnis stimmt auch, wenn unterwegs etwas geschieht ---- */
  {
    const bulk = require('../lib/board-bulk'), teams = require('../lib/teams');
    const real = { access: boards.access, one: db.one, member: teams.requireMember, assign: teams.assignBoard, announce: teams.announceBoards };
    let accounts = 0, limit = Infinity;
    const told = [];
    boards.access = async (id) => ({ board: { id, team_id: id === 'neu' ? null : '7' }, role: 'owner' });
    db.one = async (sql) => (/FROM users/.test(sql) && ++accounts <= limit ? { id: 1, status: 'active' } : null);
    teams.requireMember = async () => ({});
    teams.assignBoard = async (id) => {
      if (id === 'voll') throw new (require('../lib/http').HttpError)(503, 'Gerade nicht möglich.');
      if (id === 'klemmt') throw Object.assign(new Error('deadlock detected'), { code: '40P01' });
      return id === 'neu';
    };
    teams.announceBoards = (...a) => told.push(a[2]);
    const run = (ids, o = {}) => bulk.run({}, { id: 1 }, { ids, action: 'team', teamId: '7', teamRole: 'viewer', ...o });
    assert.deepStrictEqual(await run(['alt', 'neu']), { done: ['alt', 'neu'], refused: [] });
    assert.deepStrictEqual(told, [['neu']], 'gemeldet sind nur neu zugeordnete Boards');
    await run(['alt']);
    assert.strictEqual(told.length, 1, 'nichts Neues, keine Nachricht');
    const stuck = await run(['klemmt', 'alt']);
    assert.ok(stuck.done.join() === 'alt' && stuck.refused.length === 1 && !/Interner/.test(stuck.refused[0].error), 'Verklemmung: noch einmal versuchen');
    assert.strictEqual((await run(['voll', 'alt'])).refused[0].error, 'Gerade nicht möglich.', 'Texte für Menschen kommen an');
    // Das Konto wird nach dem ersten Board gesperrt: Die Antwort nennt, was geschehen ist, und alles Übrige
    accounts = 0;
    limit = 1;
    const cut = await run(['alt', 'neu', 'dritt']);
    assert.ok(cut.done.join() === 'alt' && cut.refused.map((r) => r.id).join() === 'neu,dritt', JSON.stringify(cut));
    boards.access = real.access;
    db.one = real.one;
    Object.assign(teams, { requireMember: real.member, assignBoard: real.assign, announceBoards: real.announce });
  }

  /* ---- Kopien: je Person ein Vorgang ---- */
  {
    const queue = require('../lib/copy-queue');
    let free;
    const first = queue.run(5, () => new Promise((r) => (free = r)));
    await assert.rejects(queue.run('5', async () => {}), (e) => e.status === 409, 'dieselbe Person belegt nie beide Plätze');
    assert.strictEqual(await queue.run(6, async () => 'frei'), 'frei', 'der zweite Platz bleibt für andere');
    free('fertig');
    assert.strictEqual(await first, 'fertig');
    assert.strictEqual(await queue.run(5, async () => 'wieder'), 'wieder');
  }

  /* ---- Speicher: Ein gerade geladenes Board verwaist nicht ---- */
  {
    const real = { one: db.one, query: db.query };
    db.one = async (sql) => (/FROM boards/.test(sql) ? { id: 'frisch', name: 'F', owner_id: 1, session: {}, created_at: new Date(), updated_at: new Date(), archived: false } : /secret/i.test(sql) ? { value: 'x'.repeat(44) } : null);
    const one = await boards.load('frisch');
    boards.release('frisch');
    assert.ok(!boards.cache.has('frisch'), 'nur für eine Aktion geladen: gleich wieder weg');
    const [a, c] = await Promise.all([boards.load('frisch'), boards.load('frisch')]);
    assert.ok(a === c && a !== one);
    boards.release('frisch');
    assert.strictEqual(await boards.load('frisch'), a, 'Jemand anderes hat es gerade geholt und ändert gleich diese Fassung');
    boards.cache.delete('frisch');
    Object.assign(db, real);
  }

  /* ---- Kennungen von Verbindungen und Eingaben gehören der Person ---- */
  {
    const b = board([{ id: 'n', type: 'sticky', x: 0, y: 0, w: 100, h: 100, text: 'Text', z: 1 }]);
    const a = person(b, 2, 'editor'), c = person(b, 3, 'editor');
    a.res.push = c.res.push = function (msg) {
      (this.all = this.all || []).push(JSON.parse(JSON.stringify(msg)));
    };
    const base = b.opSeq;
    send(b, a, { op: 'ttext', id: 'n', field: 'text', ops: [{ p: 0, i: 'x' }], base, opId: 'gleich' });
    assert.ok(a.res.all[0].ops[0].edits[0].opId === 'gleich' && !('opId' in c.res.all[0].ops[0].edits[0]), 'Bestätigung nur an die eigene Person');
    send(b, c, { op: 'ttext', id: 'n', field: 'text', ops: [{ p: 0, i: 'y' }], base: b.opSeq, opId: 'gleich' });
    assert.strictEqual(b.elements.get('n').text, 'yxText', 'dieselbe Kennung einer anderen Person zählt nicht als Wiederholung');
    send(b, a, { op: 'ttext', id: 'n', field: 'text', ops: [{ p: 0, i: 'x' }], base, opId: 'gleich' });
    assert.strictEqual(b.elements.get('n').text, 'yxText', 'die eigene Wiederholung schon');
    const steps = a.res.all.at(-1).entries;
    assert.deepStrictEqual(steps.map((e) => e.opId), ['gleich', undefined], 'Nachfrage nennt nur eigene Kennungen');
  }

  /* ---- Prüfung mit Sperre: Das Geprüfte bleibt für alle, wie es ist ---- */
  {
    const line = (id, from, to) => ({ id, type: 'connector', from, to, z: 1 });
    const els = () => [frame('f1', 0), card('drin', { x: 20, y: 20 }), card('draussen', { x: 900, y: 20 }), line('innen', { x: 10, y: 10 }, { id: 'drin' }), line('hinaus', { id: 'drin' }, { id: 'draussen' }),
      { id: 'k1', type: 'comment', x: 50, y: 50, z: 1, thread: [], resolved: false }, { id: 'st', type: 'emoji', char: '🙂', states: ['🙂', '😀'], tapAll: true, x: 200, y: 200, w: 40, h: 40, z: 1 }];
    const b = board(els());
    const own = person(b, 1, 'owner'), ed = person(b, 2, 'editor');
    b.reviewLocks = new Set(['f1']);
    const before = JSON.stringify([...b.elements.values()]);
    for (const who of [own, ed]) {
      for (const op of [
        { op: 'patch', id: 'drin', set: { title: 'neu' } }, { op: 'patch', id: 'drin', set: { x: 900 } }, { op: 'delete', id: 'drin' }, { op: 'delete', id: 'f1' }, { op: 'patch', id: 'f1', set: { title: 'neu' } },
        { op: 'patch', id: 'f1', set: { x: 5000 } }, { op: 'patch', id: 'draussen', set: { x: 20 } }, { op: 'patch', id: 'draussen', set: { x: '20' } }, { op: 'patch', id: 'innen', set: { label: 'x' } }, { op: 'delete', id: 'innen' },
      ]) assert.strictEqual(send(b, who, op).blocked, 'reviewLock', JSON.stringify(op));
      // Neues hinein, auch mit Zahlen als Zeichenkette oder ohne Größe
      for (const el of [card('neu', { x: 30, y: 30 }), card('neu', { x: '30', y: '30', w: '20', h: '20' }), { id: 'neu', type: 'card', x: 30, y: 30 }, line('neu', { x: 5, y: 5 }, { x: '50', y: 50 }), line('neu', { id: 'drin' }, { x: 50, y: 50 })]) {
        const r = send(b, who, { op: 'upsert', el });
        assert.ok(r.blocked === 'reviewLock' && !b.elements.has('neu') && r.revert.some((o) => o.op === 'delete' && o.id === 'neu'), JSON.stringify(el));
      }
      const light = new Set();
      boards.applySticker(b, { id: 'st', to: '😀' }, { id: who.uid }, who.role, light);
      assert.strictEqual(light.size, 0, 'Sticker im geprüften Bereich');
    }
    boards.setElements(b, [card('drin', { x: 20, y: 20, title: 'aus dem Ticket' })]);
    assert.strictEqual(JSON.stringify([...b.elements.values()]), before, 'am Geprüften hat sich nichts geändert');
    // Frei bleibt, was nicht dazugehört, und Rückmeldung
    for (const op of [{ op: 'patch', id: 'draussen', set: { title: 'frei' } }, { op: 'patch', id: 'hinaus', set: { label: 'frei' } }, { op: 'patch', id: 'k1', set: { x: 60 } }, { op: 'upsert', el: card('daneben', { x: 900, y: 400 }) }]) assert.ok(!send(b, ed, op).blocked, JSON.stringify(op));
    // Wiederherstellen einer Version: nur, wenn das Geprüfte gleich bleibt
    const { heldDiffers, contentHash } = require('../lib/review-content');
    const now = [...b.elements.values()].map((e) => JSON.parse(JSON.stringify(e)));
    assert.strictEqual(heldDiffers(b, now), false);
    assert.strictEqual(heldDiffers(b, now.map((e) => (e.id === 'draussen' ? { ...e, title: 'alt' } : e))), false);
    assert.strictEqual(heldDiffers(b, now.map((e) => (e.id === 'drin' ? { ...e, title: 'alt' } : e))), true);
    assert.strictEqual(heldDiffers(b, now.filter((e) => e.id !== 'drin')), true);
    assert.strictEqual(heldDiffers(b, [...now, card('dazu', { x: 30, y: 30 })]), true);
    // Der Fingerabdruck meint dieselben Elemente wie die Sperre
    const hash = contentHash(b, b.elements.get('f1'));
    b.reviewLocks = new Set();
    send(b, ed, { op: 'patch', id: 'daneben', set: { title: 'egal' } }, { op: 'patch', id: 'k1', set: { x: 70 } });
    assert.strictEqual(contentHash(b, b.elements.get('f1')), hash);
    assert.ok(!send(b, ed, { op: 'patch', id: 'drin', set: { title: 'neu' } }).blocked && contentHash(b, b.elements.get('f1')) !== hash);
  }

  /* ---- Konto gelöscht: Scheitert das Auffrischen auf einem Board, sind die übrigen trotzdem dran ---- */
  {
    const real = db.query;
    const [one, two] = ['auffrischen-1', 'auffrischen-2'].map((id) => ({ id, reviewLocks: new Set(['alt']), clients: new Map() }));
    for (const x of [one, two]) boards.cache.set(x.id, x);
    db.query = async (_sql, args) => {
      if (args?.[0] === one.id) throw new Error('Datenbank gerade weg');
      return { rows: [], rowCount: 0 };
    };
    try {
      await require('../lib/reviews').refreshAll([one.id, 'nicht-geladen', two.id]);
    } finally {
      db.query = real;
      for (const x of [one, two]) boards.cache.delete(x.id);
    }
    assert.deepStrictEqual([one.reviewLocks.size, two.reviewLocks.size], [1, 0]);
  }

  /* ---- Prüfung mit Sperre: Umwege über Kartenfelder, private Beiträge, Vorschaubilder und das PDF ---- */
  {
    const fields = { cardFields: [field('cf_wert'), field('cf_leer')] };
    const drop = (b, who, id) => send(b, who, { op: 'cardFields', action: 'remove', id }).blocked || null;
    const make = (extra = []) => {
      const b = board([frame('f1', 0), card('drin', { x: 20, y: 20, cf_wert: 'x' }), card('draussen', { x: 900, y: 20, cf_leer: 'y' }), ...extra], JSON.parse(JSON.stringify(fields)));
      b.reviewLocks = new Set(['f1']);
      return [b, person(b, 1, 'owner')];
    };
    const [b, own] = make();
    assert.deepStrictEqual([drop(b, own, 'cf_wert'), b.elements.get('drin').cf_wert, drop(b, own, 'cf_leer')], ['dropFieldReview', 'x', null], 'nur Werte im Geprüften halten ein Feld');
    b.reviewLocks = new Set();
    assert.ok(!drop(b, own, 'cf_wert') && !('cf_wert' in b.elements.get('drin')));
    // Fremdes Privates im Geprüften: dieselbe Antwort, ob es den Wert trägt oder nicht
    const answers = [{ cf_leer: 'geheim' }, {}].map((o) => drop(...make([card('fremd', { x: 40, y: 40, priv: '2', ...o })]), 'cf_leer'));
    assert.deepStrictEqual(answers, ['dropFieldReview', 'dropFieldReview']);

    // Ein Frame nimmt fremdes Privates mit, aber nichts aus dem Geprüften heraus und nichts hinein
    const p = (id, x) => ({ id, type: 'sticky', x, y: 50, w: 20, h: 20, text: id, z: 1, priv: '2' });
    const c = board([frame('f1', 0), frame('f2', 300), p('beide', 310), p('hinein', 250), p('mit', 10)]);
    const owner = person(c, 1, 'owner');
    c.reviewLocks = new Set(['f2']);
    const xs = () => ['beide', 'hinein', 'mit'].map((id) => c.elements.get(id).x);
    assert.ok(!send(c, owner, { op: 'patch', id: 'f1', set: { x: -5 } }).blocked);
    assert.deepStrictEqual(xs(), [310, 245, 5], 'Gesperrtes bleibt liegen');
    send(c, owner, { op: 'patch', id: 'f1', set: { x: 95 } });
    assert.deepStrictEqual(xs(), [310, 245, 105], 'nichts wandert in das Geprüfte');

    // Vorschaubild einer Datei
    const files = require('../lib/files'), uploads = require('../lib/uploads');
    const d = board([{ id: 'pdf', type: 'file', fileId: 'abcdefghijkl', name: 'a.pdf', x: 0, y: 0, w: 200, h: 200, z: 1 }]);
    const real = db.one, check = uploads.checkDataUrl;
    let saved = 0;
    uploads.checkDataUrl = async () => null;
    db.one = async (sql) => (/UPDATE board_files SET preview/.test(sql) ? { id: ++saved } : null);
    const png = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';
    const put = () => files.setPreview(d.id, 'abcdefghijkl', png, null, '2').then(() => 'ok', (e) => e.status || e);
    d.reviewLocks = new Set(['pdf']);
    assert.deepStrictEqual([await put(), saved], [409, 0]);
    d.reviewLocks = new Set();
    assert.deepStrictEqual([await put(), saved], ['ok', 1]);
    db.one = real;
    uploads.checkDataUrl = check;

    // Das PDF der genehmigten Fassung besteht aus dem, was der Fingerabdruck erfasst
    const area = require('../public/js/review-area.js');
    const chart = (id, sourceId) => ({ id, type: 'chart', x: 50, y: 50, w: 50, h: 50, sourceId });
    const els = [frame('f1', 0), card('drin', { x: 20, y: 20 }), card('ragt', { x: 390, y: 20 }), { id: 't1', type: 'table', x: 100, y: 100, w: 50, h: 50 }, { id: 't2', type: 'table', x: 900, y: 0, w: 50, h: 50 }, chart('c1', 't1'), chart('c2', 't2'),
      { id: 'v', type: 'connector', from: { id: 'drin' }, to: { id: 'ragt' } }];
    const got = area.content(els[0], els, (id) => els.find((e) => e.id === id));
    assert.deepStrictEqual(got.map((e) => e.id), ['f1', 'drin', 't1', 'c1', 'c2']);
    assert.deepStrictEqual(got.filter((e) => e.type === 'chart').map((e) => e.sourceId), ['t1', ''], 'Zahlen von außerhalb hat niemand geprüft');
  }

  /* ---- Profilbild: Begleitdaten fallen weg, Bewegtes und Kaputtes kommt nicht durch ---- */
  {
    const { still } = require('../lib/image-meta');
    const chunk = (type, data = '') => {
      const out = Buffer.alloc(12 + Buffer.byteLength(data));
      out.writeUInt32BE(Buffer.byteLength(data), 0);
      out.write(type + data, 4, 'latin1');
      return out;
    };
    const head = Buffer.from('89504e470d0a1a0a', 'hex'), core = [chunk('IHDR', 'x'.repeat(13)), chunk('IDAT', 'bild'), chunk('IEND')];
    const clean = Buffer.concat([head, ...core]);
    assert.ok(still('png', clean).equals(clean));
    assert.ok(still('png', Buffer.concat([head, core[0], chunk('eXIf', 'GPS'), chunk('tEXt', 'Ort'), core[1], chunk('tIME', '1234567'), core[2], Buffer.from('dahinter')])).equals(clean));
    for (const bad of [Buffer.concat([head, core[0], chunk('acTL', '12345678'), core[1], core[2]]), clean.subarray(0, -12), clean.subarray(0, -5), Buffer.concat([head, core[0], core[2]]), head]) assert.strictEqual(still('png', bad), null);
    const seg = (m, data) => Buffer.concat([Buffer.from([0xff, m, 0, data.length + 2]), Buffer.from(data, 'latin1')]);
    const soi = Buffer.from([0xff, 0xd8]), scan = Buffer.concat([seg(0xda, 'kopf'), Buffer.from([1, 0xff, 0, 2, 0xff, 0xd3, 3])]), eoi = Buffer.from([0xff, 0xd9]);
    const keep = [seg(0xe2, 'ICC_PROFILE\0p'), seg(0xdb, 'q'), scan, seg(0xc4, 'h'), scan, eoi];
    const jpg = Buffer.concat([soi, ...keep]);
    assert.ok(still('jpeg', jpg).equals(jpg));
    assert.ok(still('jpeg', Buffer.concat([soi, seg(0xe0, 'JFIF\0'), seg(0xe1, 'Exif\0\0GPS'), seg(0xe2, 'MPF\0'), seg(0xfe, 'Notiz'), ...keep, Buffer.from('zweites Bild')])).equals(jpg));
    for (const bad of [jpg.subarray(0, -2), Buffer.concat([soi, eoi]), Buffer.concat([soi, Buffer.from('xx')]), Buffer.concat([soi, Buffer.from([0xff, 0xe1, 0xff, 0xff])]), Buffer.concat([soi, Buffer.from([0xff, 0xe1, 0, 0])])]) assert.strictEqual(still('jpeg', bad), null);
  }

  /* ---- GIF als Anhang: Begleitdaten fallen weg, die Wiederholung bleibt ---- */
  {
    const { gif } = require('../lib/image-meta');
    const text = (s) => Buffer.concat([Buffer.from([s.length]), Buffer.from(s, 'latin1')]), end = Buffer.from([0]);
    const ext = (m, ...parts) => Buffer.concat([Buffer.from([0x21, m]), ...parts, end]);
    const head = Buffer.concat([Buffer.from('GIF89a', 'latin1'), Buffer.from([1, 0, 1, 0, 0x80, 0, 0, 1, 2, 3, 4, 5, 6])]);
    const loop = ext(0xff, text('NETSCAPE2.0'), Buffer.from([3, 1, 0, 0])), control = ext(0xf9, Buffer.from([4, 0, 5, 0, 0]));
    const image = Buffer.concat([Buffer.from([0x2c, 0, 0, 0, 0, 1, 0, 1, 0, 0, 2]), Buffer.from([2, 0x44, 1, 0])]), stop = Buffer.from([0x3b]);
    const clean = Buffer.concat([head, loop, control, image, control, image, stop]);
    assert.ok(gif(clean).equals(clean));
    assert.ok(gif(Buffer.concat([head, ext(0xfe, text('Notiz')), loop, ext(0xff, text('XMP DataXMP'), text('Ort')), control, image, ext(1, text('klartext')), control, image, stop, Buffer.from('dahinter')])).equals(clean));
    for (const bad of [head, Buffer.concat([head, stop]), clean.subarray(0, 40), Buffer.concat([head, Buffer.from('xx')]), Buffer.from('GIF89a'), Buffer.concat([head, image.subarray(0, 9)])]) assert.strictEqual(gif(bad), null);
  }

  /* ---- WebP als Anhang: Begleitdaten fallen weg, auch in den Einzelbildern ---- */
  {
    const { webp } = require('../lib/image-meta');
    const part = (type, data) => {
      const d = Buffer.from(data, 'latin1'), h = Buffer.alloc(8);
      h.write(type, 'latin1');
      h.writeUInt32LE(d.length, 4);
      return Buffer.concat([h, d, Buffer.alloc(d.length & 1)]);
    };
    const file = (...parts) => {
      const h = Buffer.from('RIFF\0\0\0\0WEBP', 'latin1'), body = Buffer.concat(parts);
      h.writeUInt32LE(body.length + 4, 4);
      return Buffer.concat([h, body]);
    };
    const inFrame = (...parts) => part('ANMF', `${'\x01'.repeat(16)}${Buffer.concat(parts).toString('latin1')}`), head = (flags) => part('VP8X', `${String.fromCharCode(flags)}${'\0'.repeat(9)}`);
    const alpha = part('ALPH', 'abc'), pic = part('VP8 ', 'bildd'), pic2 = part('VP8L', 'verl');
    const clean = file(head(0x12), part('ANIM', '123456'), inFrame(alpha, pic), inFrame(pic2));
    assert.ok(webp(clean).equals(clean));
    const dirty = file(head(0x1e), part('ANIM', '123456'), inFrame(alpha, part('EXIF', 'GPS'), pic, part('XMP ', 'Ort')), part('EXIF', 'GPS2'), inFrame(part('ICCP', 'x'), pic2, part('ABCD', 'y')));
    assert.ok(webp(dirty).equals(clean), 'EXIF im Einzelbild');
    assert.ok(webp(file(pic).subarray(0, -1)).equals(file(pic)), 'fehlendes Füllbyte am Ende');
    for (const bad of [file(part('ANMF', 'kurz')), file(inFrame(pic).subarray(0, -4)), file(part('EXIF', 'GPS')), Buffer.concat([file(), Buffer.alloc(4)])]) assert.strictEqual(webp(bad), null);
  }

  /* ---- Bilder aus Millionen winziger Abschnitte: weder Speicher noch lange Rechenzeit, auch bei der größten erlaubten Datei ---- */
  {
    const { still, webp, gif, MAX_PARTS } = require('../lib/image-meta');
    const SIZE = 100 * 1024 * 1024, buf = Buffer.alloc(SIZE); // Höchstwert von fileMaxMb
    const bytes = (...list) => Buffer.concat(list.map((x) => Buffer.from(x, 'latin1')));
    const gifHead = 'GIF89a\x01\0\x01\0\0\0\0', image = ',\0\0\0\0\x01\0\x01\0\0\x02';
    // Anfang, wiederholter Abschnitt, Ende, erwartet
    const cases = {
      gifSteuerbloecke: [gif, gifHead, '!\xf9\0', '', false], gifKommentare: [gif, gifHead, '!\xfe\0', '', false], gifTeilbloecke: [gif, gifHead + image, '\x01\x01', '\0;', true],
      jpegAbschnitte: [(b) => still('jpeg', b), '\xff\xd8', '\xff\xdb\0\x02', '', false], jpegFuellbytes: [(b) => still('jpeg', b), '\xff\xd8', '\xff\xff', '', false], jpegBilddaten: [(b) => still('jpeg', b), '\xff\xd8\xff\xda\0\x02', '\xff\0', '\xff\xd9', true],
      png: [(b) => still('png', b), '\x89PNG\r\n\x1a\n', '\0\0\0\0IDAT\0\0\0\0', '', false], webp: [webp, 'RIFF\0\0\0\0WEBP', 'ALPH\0\0\0\0', '', false],
      webpEinzelbild: [webp, 'RIFF\0\0\0\0WEBPANMF\xe0\xff\x3f\x06' + '\0'.repeat(16), 'ALPH\0\0\0\0', '', false],
    };
    for (const [name, [run, start, unit, end, fine]] of Object.entries(cases)) {
      const room = SIZE - start.length - end.length;
      buf.fill(bytes(unit), start.length);
      buf.write(start, 0, 'latin1');
      const whole = buf.subarray(0, start.length + room - (room % unit.length) + end.length);
      whole.write(end, whole.length - end.length, 'latin1');
      const heap = process.memoryUsage().heapUsed, at = performance.now(), got = run(whole), ms = performance.now() - at, more = process.memoryUsage().heapUsed - heap;
      assert.ok(fine ? got?.length === whole.length : got === null, `${name}: ${got?.length}`);
      assert.ok(ms < 1500 && more < 60 * 1024 * 1024, `${name}: ${Math.round(ms)} ms, ${Math.round(more / 1048576)} MB`);
    }
    // Knapp unter der Grenze geht es, darüber nicht
    const many = (n) => bytes(gifHead, '!\xf9\0'.repeat(n - 1), image, '\x01\x01\0;');
    assert.ok(gif(many(MAX_PARTS)).length === many(MAX_PARTS).length && gif(many(MAX_PARTS + 1)) === null);
  }

  /* ---- Folgen: Die Antwortzeit verrät nicht, ob gesucht wurde ---- */
  {
    const follow = require('../lib/follow-next');
    const b = board([]);
    person(b, 2, 'editor');
    const time = async (fn) => {
      const start = Date.now();
      await fn();
      return Date.now() - start;
    };
    const none = await time(() => follow.next(b.id, { id: '2', role: 'user' }, 'x'));
    const gone = person(b, 3, 'editor');
    boards.leave(b.id, 'c3', gone.res);
    person(board([]), 3, 'editor').at = Date.now();
    const real = boards.access;
    let asked = 0;
    boards.access = async () => {
      asked++;
      await new Promise((r) => setTimeout(r, 20));
      return { board: null, role: null };
    };
    const searched = await time(() => follow.next(b.id, { id: '2', role: 'user' }, '3'));
    boards.access = real;
    assert.ok(asked && none >= follow.STEP_MS - 5 && searched >= follow.STEP_MS - 5 && searched < 2 * follow.STEP_MS - 5, `${none} ms ohne, ${searched} ms mit Suche auf ${asked} Boards`);
  }

  /* ---- Kommentare: Labels, Reaktionen, Entscheidungen ---- */
  {
    const comments = require('../lib/comments');
    const msg = (id, uid) => ({ id, uid, author: 'P' + uid, text: id, ts: 1 });
    const b = board([{ id: 'k1', type: 'comment', x: 0, y: 0, z: 1, thread: [msg('m1', '1'), msg('m2', '2')], resolved: false }, { id: 'zu', type: 'comment', x: 0, y: 0, z: 1, thread: [msg('m3', '1')], resolved: false, modLock: true },
      frame('f1', 2000, { concealed: true }), { id: 'geheim', type: 'comment', x: 2050, y: 50, z: 1, thread: [msg('m4', '1')], resolved: false }]);
    const own = person(b, 1, 'owner'), ed = person(b, 2, 'editor'), com = person(b, 3, 'commenter'), con = person(b, 4, 'contributor'), view = person(b, 5, 'viewer');
    const act = (who, o) => comments.apply(b, { op: 'comment', id: 'k1', ...o }, { user: { id: who.uid, display_name: who.user.name, color: '#000000', role: who === con ? 'guest' : 'user' }, client: who, origin: null }).then(() => 'ok', (e) => e.status || e);
    const m = (id = 'm1') => b.elements.get('k1').thread.find((x) => x.id === id);
    // Die Liste gehört dem Besitzer
    const label = { id: 'k_offen', name: 'Offen', color: '#ff0000' };
    assert.strictEqual(send(b, ed, { op: 'commentLabels', action: 'add', item: label }).blocked, 'ownerOnly');
    for (const item of [{ ...label, color: 'url(x)' }, { ...label, id: 'x' }, { ...label, name: '\u202e' }]) send(b, own, { op: 'commentLabels', action: 'add', item });
    assert.ok(!b.session.commentLabels?.length);
    send(b, own, { op: 'commentLabels', action: 'add', item: { ...label, mehr: 1 } });
    assert.deepStrictEqual(b.session.commentLabels, [label]);
    assert.strictEqual(await act(com, { action: 'label', labelId: 'k_offen' }), 'ok');
    assert.strictEqual(b.elements.get('k1').labelId, 'k_offen');
    assert.deepStrictEqual([await act(com, { action: 'label', labelId: 'k_nix' }), await act(con, { action: 'label', labelId: null }), await act(view, { action: 'label', labelId: null })], [409, 403, 403]);
    // Auch beim Anlegen setzt ein Label nur, wer Kommentare erledigen darf
    for (const [who, want] of [[com, 'k_offen'], [con, undefined]]) {
      const part = 'AAAAAAAAAAAA';
      const id = `g${part}${require('crypto').createHash('sha256').update(`${boards.idKey(b.id, who.uid)}:${part}`).digest('hex').slice(0, 16)}`;
      assert.strictEqual(await act(who, { id, action: 'add', x: 0, y: 0, text: 'neu', labelId: 'k_offen' }), 'ok');
      assert.strictEqual(b.elements.get(id).labelId, want);
    }
    // Ein Upsert ändert weder Label noch Thread
    send(b, ed, { op: 'patch', id: 'k1', set: { labelId: 'k_nix', thread: [], x: 5 } });
    assert.ok(b.elements.get('k1').labelId === 'k_offen' && b.elements.get('k1').thread.length === 2 && b.elements.get('k1').x === 5);
    send(b, own, { op: 'commentLabels', action: 'remove', id: 'k_offen' });
    assert.ok(!('labelId' in b.elements.get('k1')), 'mit dem Label verschwindet der Verweis');
    // Reaktionen: im eigenen Namen, je Person einmal
    for (const who of [com, com, con]) assert.strictEqual(await act(who, { action: 'react', msg: 'm1', emoji: '👍', on: true, uid: '1', name: 'Falsch' }), 'ok');
    assert.deepStrictEqual(m().reactions, { '👍': { 3: 'P3', 4: 'P4' } });
    await act(com, { action: 'react', msg: 'm1', emoji: '👍', on: false });
    await act(con, { action: 'react', msg: 'm1', emoji: '👍', on: false });
    assert.ok(!('reactions' in m()));
    assert.deepStrictEqual([await act(com, { action: 'react', msg: 'm1', emoji: '<b>' }), await act(com, { action: 'react', msg: 'fehlt', emoji: '👍' }), await act(view, { action: 'react', msg: 'm1', emoji: '👍' }),
      await act(com, { id: 'zu', action: 'react', msg: 'm3', emoji: '👍' }), await act(com, { id: 'geheim', action: 'react', msg: 'm4', emoji: '👍' }), await act(com, { id: 'geheim', action: 'decide', msg: 'm4' })], [400, 404, 403, 403, 404, 404]);
    // Entscheidung
    assert.deepStrictEqual([await act(con, { action: 'decide', msg: 'm2' }), await act(com, { action: 'decide', msg: 'm2' })], [403, 'ok']);
    assert.strictEqual(m('m2').decision.by, 'P3');
    const { sanitizeElement } = require('../lib/sanitize');
    assert.deepStrictEqual(sanitizeElement(b.elements.get('k1')).thread, JSON.parse(JSON.stringify(b.elements.get('k1').thread)), 'Speichern und Laden erhalten die Angaben');
    await act(com, { action: 'decide', msg: 'm2', on: false });
    assert.ok(!('decision' in m('m2')));
    b.session.incognito = { active: true };
    assert.strictEqual(await act(com, { action: 'react', msg: 'm1', emoji: '👍' }), 403, 'im Inkognito-Modus keine Namen');
    b.session.incognito = null;
    b.archived = true;
    assert.strictEqual(await act(com, { action: 'react', msg: 'm1', emoji: '👍' }), 403, 'im Archiv nichts');
  }

  /* ---- @Alle: nur ausgewählt, nur mit Bearbeitungsrecht, selten, ohne E-Mail ---- */
  {
    const comments = require('../lib/comments'), notify = require('../lib/notify');
    const real = [notify.boardPeople, notify.create];
    const sent = [];
    notify.boardPeople = async () => [1, 2, 3, 4, 5].map((i) => ({ id: String(i), displayName: 'P' + i, guest: i === 5 }));
    notify.create = async (o) => void sent.push({ ...o, userIds: [...o.userIds].map(String).filter((x) => x !== o.actor.id).sort() }); // wie das Original ohne die Person selbst
    const b = board([]);
    const own = person(b, 1, 'owner'), com = person(b, 3, 'commenter');
    const hints = [];
    const add = async (who, text, mentions) => {
      sent.length = 0;
      hints.length = 0;
      await comments.apply(b, { op: 'comment', id: 'k1', action: 'add', x: 0, y: 0, text, mentions }, { user: { id: who.uid, display_name: who.user.name, color: '#000000', role: 'user' }, client: who, origin: null, hint: (t) => void hints.push(t) });
      await new Promise((r) => setTimeout(r, 20));
      return sent.find((s) => s.kind === 'mention_all');
    };
    const hit = await add(own, 'Hallo @Alle und @P2', ['all', '2']);
    assert.ok(hit.quiet === true && JSON.stringify(hit.userIds) === '["3","4"]', JSON.stringify(hit));
    assert.strictEqual(b.elements.get('k1').thread[0].all, true);
    assert.ok(!(await add(own, 'Hallo @Alle', [])) && !(await add(own, 'Hallo @Allerlei', ['all'])) && !hints.length, 'nur ausgewählt und als ganzes Wort');
    assert.ok(!(await add(com, 'Hallo @Alle', ['all'])) && hints.length === 1 && !b.elements.get('k1').thread.at(-1).all, 'Kommentieren genügt nicht');
    b.session.moderation = { active: true, by: 'X', byId: '9', facilitators: ['9'], reserveTools: true };
    const ed = person(b, 2, 'editor');
    assert.ok(!(await add(ed, 'Hallo @Alle', ['all'])) && hints.length === 1, 'während der Moderation nicht');
    b.session.moderation = null;
    let n2 = 1;
    while (await add(own, 'Hallo @Alle', ['all'])) n2++;
    assert.ok(n2 === 5 && hints.length === 1 && b.elements.get('k1').thread.at(-1).text === 'Hallo @Alle', 'Grenze je Stunde, der Beitrag bleibt');
    [notify.boardPeople, notify.create] = real;
  }

  /* ---- Erwähnung in Notizen: nur neu Hinzugekommenes, nie ohne Namen ---- */
  {
    const tm = require('../lib/text-mentions');
    const people = [{ id: '2', displayName: 'Bea' }, { id: '3', displayName: 'Cem' }, { id: '4', displayName: 'Dana' }];
    const note = (id, text) => ({ id, type: 'sticky', x: 0, y: 0, w: 100, h: 100, text, z: 1 });
    const b = board([note('n1', 'für @Bea'), note('n2', ''), note('n3', ''), note('n4', 'x')]);
    const ed = person(b, 2, 'editor'), other = person(b, 3, 'editor');
    const at = (id) => tm.pending.get(`${b.id}|${id}`);
    send(b, ed, { op: 'patch', id: 'n1', set: { text: 'für @Bea und @Cem' } });
    send(b, other, { op: 'patch', id: 'n1', set: { text: 'für @Bea, @Cem und @Dana' } });
    assert.deepStrictEqual([...tm.added(at('n1'), people)], [['3', '2'], ['4', '3']], 'wer dazukam, und durch wen');
    send(b, ed, { op: 'patch', id: 'n1', set: { text: 'für @Bea' } });
    assert.strictEqual(tm.added(at('n1'), people).size, 0, 'wieder entfernt');
    // Verschieben, neue Elemente mit Text (Einfügen, Kopie) und fremde Arten melden nichts
    send(b, ed, { op: 'patch', id: 'n4', set: { x: 50 } }, { op: 'upsert', el: note('kopie', 'für @Bea') });
    assert.ok(!at('n4') && !at('kopie'));
    // Inkognito: verwirft auch, was gerade in Arbeit war
    send(b, ed, { op: 'patch', id: 'n2', set: { text: '@Cem' } });
    assert.ok(at('n2'));
    b.session.incognito = { active: true };
    send(b, ed, { op: 'patch', id: 'n2', set: { text: '@Cem @Dana' } }, { op: 'patch', id: 'n3', set: { text: '@Cem' } });
    assert.ok(!at('n2') && !at('n3'), 'ohne Namen keine Meldung');
    b.session.incognito = null;
    const guest = person(b, 8, 'editor');
    guest.user.guest = true;
    send(b, guest, { op: 'patch', id: 'n3', set: { text: '@Cem @Dana' } });
    assert.ok(!at('n3'), 'Gäste melden nichts');
    tm.forget(b.id, 'n1');
    // Eine Person und ein Board belegen nicht alle Plätze
    const many = (k) => board(Array.from({ length: k }, (_, i) => note('m' + i, '')));
    const fill = (x, who, from, k) => {
      for (let i = from; i < from + k; i++) tm.note(x.id, note('m' + i, ''), note('m' + i, '@Cem'), who);
      return [...tm.pending.values()].filter((e) => e.boardId === x.id).length;
    };
    const x = many(0), y = many(0);
    assert.strictEqual(fill(x, '50', 0, tm.MAX_PERSON + 10), tm.MAX_PERSON);
    assert.strictEqual(fill(y, '50', 0, 1), 0, 'die Grenze der Person gilt über alle Boards');
    assert.strictEqual(fill(y, '51', 0, 1), 1, 'andere haben weiter Platz');
    for (let i = 0; i < 10; i++) fill(x, String(60 + i), 1000 * (i + 1), tm.MAX_PERSON);
    assert.strictEqual(fill(x, '80', 0, 0), tm.MAX_BOARD);
    assert.strictEqual(fill(y, '80', 5, 1), 2, 'andere Boards auch');
    for (const e of [...tm.pending.values()]) tm.forget(e.boardId, e.id);
  }

  /* ---- Zuständigkeit: gesammelt wird nur, was unterm Strich dazukam, nie ohne Namen ---- */
  {
    const as = require('../lib/assignments'), due = require('../lib/due-reminders');
    const b = board([card('z1'), card('z2')]), ed = person(b, 2, 'editor');
    const at = () => as.pending.get(`${b.id}|2`), net = () => [...(at()?.items || [])].flatMap(([el, m]) => [...m].filter(([, x]) => x.add.length).map(([k]) => `${el}:${k}`)).join();
    send(b, ed, { op: 'patch', id: 'z1', set: { x: 5, title: 'neu' } });
    assert.ok(!at(), 'anderes meldet nichts');
    send(b, ed, { op: 'patch', id: 'z1', set: { assignee: 'Bea', assigneeId: '7' } }, { op: 'patch', id: 'z2', set: { assignee: 'cem' } });
    assert.strictEqual(net(), 'z1:i7,z2:ncem');
    send(b, ed, { op: 'patch', id: 'z1', set: { assignee: '' }, unset: ['assigneeId'] });
    assert.strictEqual(net(), 'z2:ncem', 'wieder ausgetragen');
    // Neue Karte zählt, eine zurückgeholte nicht
    send(b, ed, { op: 'upsert', el: { ...card('z3'), assignee: 'Dana' } });
    assert.strictEqual(net(), 'z2:ncem,z3:ndana');
    as.reset();
    const back = b.elements.get('z3');
    send(b, ed, { op: 'delete', id: 'z3' });
    send(b, ed, { op: 'upsert', el: back });
    assert.ok(b.elements.has('z3') && !at(), 'Rückgängig meldet nichts');
    b.session.incognito = { active: true };
    send(b, ed, { op: 'patch', id: 'z1', set: { assignee: 'Bea' } });
    b.session.incognito = null;
    assert.ok(!at(), 'ohne Namen keine Meldung');
    // Tabellen: eigene Zeilen je Person, stumme Spalten und Kopfzeile zählen nicht
    const t = { id: 't', type: 'table', rows: 3, cols: 3, header: true, colDefs: [null, { t: 'person' }, { t: 'person', mute: true }], cells: [['A', 'Kopf', 'x'], ['eins', 'Bea', 'Cem'], ['zwei', ' bea ', '']] };
    assert.deepStrictEqual([...as.entries(t)], [['nbea', ['eins', 'zwei']]]);
    assert.deepStrictEqual([...as.entries({ ...t, header: false })].length, 2);
    as.reset();
    const news = (from, to) => {
      as.note('bx', from, to, '9');
      const g = [...(as.pending.get('bx|9')?.items.get('t') || [])].map(([k, x]) => [k, x]).find(([k]) => k === 'nbea')?.[1];
      return g ? as.standing(g, as.tasksFor(to, 'nbea')).join() : null;
    };
    const clear = as.reset;
    const people = (cells, defs = t.colDefs) => ({ ...t, rows: cells.length, cells, colDefs: defs }), head = ['A', 'Kopf', 'x'];
    const none = people([head, ['', '', ''], ['zwei', '', '']]), first = people([head, ['', 'Bea', ''], ['zwei', '', '']]), titled = people([head, ['Angebot', 'Bea', ''], ['zwei', '', '']]);
    news(none, first);
    assert.strictEqual(news(first, titled), 'Angebot', 'erst die Person, dann der Text');
    assert.strictEqual(news(titled, people([head, ['Angebot', '', ''], ['zwei', '', '']])), '', 'wieder ausgetragen, obwohl die Zeile umbenannt wurde');
    clear();
    assert.strictEqual(news(titled, people([head, ['Angebot 2', 'Bea', ''], ['zwei', '', '']])), null, 'Umbenennen ist keine neue Aufgabe');
    assert.strictEqual(news(titled, people([head, ['Angebot', '', ''], ['zwei', 'Bea', '']])), 'zwei', 'in eine andere Zeile umgesetzt');
    clear();
    assert.strictEqual(news(titled, people([head, ['zwei', '', ''], ['Angebot', 'Bea', '']])), null, 'umsortiert');
    const less = people([head, ['zwei', '', '']]);
    assert.strictEqual(news(titled, less), null);
    assert.strictEqual(news(less, titled), null, 'Zeile gelöscht und zurückgeholt');
    clear();
    assert.strictEqual(news(less, titled), 'Angebot', 'Gegenprobe: neue Zeile');
    clear();
    for (const defs of [[null, { t: 'person', mute: true }, { t: 'person', mute: true }], [null, null, { t: 'person', mute: true }]]) assert.strictEqual(news(people(titled.cells, defs), titled), null, 'Spalte umgestellt');
    clear();
    // Gleich benannte und leere Zeilen sind verschiedene Aufgaben, auch nach dem Senden (hier: clear ohne das Vergessen der Austragungen)
    const wide = (...rows) => ({ ...t, rows: rows.length + 1, cols: 4, colDefs: [null, { t: 'person' }, null, { t: 'date' }], cells: [['Projekt', 'Wer', 'Was', 'Bis'], ...rows] });
    const sent = () => {
      clearTimeout(as.pending.get('bx|9')?.timer);
      as.pending.clear();
    };
    const [w0, w1, w2, w12] = [['', ''], ['Bea', ''], ['', 'Bea'], ['Bea', 'Bea']].map(([p, q]) => wide(['Umbau', p, 'Dach', ''], ['Umbau', q, 'Keller', '']));
    assert.strictEqual(news(w0, w1), 'Umbau');
    sent();
    assert.strictEqual(news(w1, w12), 'Umbau', 'zweite Zeile gleichen Namens');
    clear();
    news(w1, w0);
    assert.strictEqual(news(w0, w2), 'Umbau', 'in der einen aus-, in der anderen eingetragen');
    clear();
    news(w1, w12);
    assert.strictEqual(news(w12, w2), 'Umbau', 'erst ein-, dann aus der anderen ausgetragen');
    clear();
    news(w1, w0);
    assert.strictEqual(news(w0, w1), null, 'dieselbe Zeile zurück');
    news(w1, w0);
    assert.strictEqual(news(w0, w1), null, 'und noch einmal');
    clear();
    const [e0, e1, e2] = [['', ''], ['Bea', ''], ['Bea', 'Bea']].map(([p, q]) => wide(['', p, '', ''], ['', q, '', '']));
    news(e0, e1);
    sent();
    assert.strictEqual(news(e1, e2), '', 'die nächste leere Zeile zählt wieder');
    clear();
    const old = (p, q, title) => wide(['alt', p, '', ''], [title, q, '', '']);
    news(old('Bea', '', ''), old('Bea', 'Bea', ''));
    news(old('Bea', 'Bea', ''), old('', 'Bea', ''));
    assert.strictEqual(news(old('', 'Bea', ''), old('', 'Bea', 'Neue Aufgabe')), 'Neue Aufgabe', 'Austragen der alten Zeile lässt den wartenden Hinweis stehen');
    clear();
    // Zwei leere Zeilen: Die alte wird benannt, die neue ausgetragen. Und umgekehrt: Der Hinweis zur neuen bleibt.
    const play = (...names) => {
      clear();
      let last;
      for (let i = 1; i < names.length; i++) last = news(names[i - 1], names[i]);
      return last;
    };
    const two = (a, p, b, q) => wide([a, p, '', ''], [b, q, '', '']);
    assert.strictEqual(play(two('', 'Bea', '', ''), two('', 'Bea', '', 'Bea'), two('A1', 'Bea', '', 'Bea'), two('A1', 'Bea', '', '')), '', 'die alte Zeile heißt jetzt anders');
    assert.strictEqual(play(two('', '', '', 'Bea'), two('', 'Bea', '', 'Bea'), two('', 'Bea', 'A1', 'Bea'), two('', '', 'A1', 'Bea')), '', 'ebenso, wenn die neue oben steht');
    assert.strictEqual(play(two('', 'Bea', 'x', ''), two('', 'Bea', 'x', 'Bea'), two('', '', 'x', 'Bea'), two('', 'Bea', 'x', 'Bea')), 'x', 'aus der alten leeren Zeile aus- und wieder eingetragen');
    assert.strictEqual(play(two('', 'Bea', '', ''), two('', 'Bea', '', 'Bea'), two('A1', 'Bea', '', 'Bea'), two('A1', '', '', 'Bea')), '', 'gemeldet wird die neue, noch leere');
    assert.deepStrictEqual(as.pending.get('bx|9').items.get('t').get('nbea').add.map((x) => x.row), [2], 'gemeint ist die zweite');
    assert.strictEqual(play(two('', 'Bea', '', ''), two('', 'Bea', '', 'Bea'), wide(['', '', '', ''], ['', 'Bea', '', ''], ['', 'Bea', '', '']), wide(['', '', '', ''], ['', 'Bea', '', ''], ['Neu', 'Bea', '', ''])), 'Neu', 'darüber kam eine Zeile dazu');
    // In einem Paket kommt darüber eine Zeile dazu und Bea in eine andere: Die Zeilen von vorher zählen danach im neuen Stand
    const rows = (...list) => wide(...list.map(([title, p]) => [title, p, '', '']));
    for (const [old, title] of [['Alt', 'Neu1'], ['', '']]) {
      const start = rows([old, 'Bea'], ['C', '']), more = (name, who) => rows([name, who], [old, 'Bea'], ['C', 'Bea']);
      assert.strictEqual(play(start, more('', ''), more(title, ''), more(title, 'Bea')).split(',').sort().join(), [title, 'C'].sort().join(), `beide neuen Zeilen: „${title}“`);
    }
    // Die alte Zeile geleert und neu vergeben: eine neue Aufgabe, auch solange sie noch keinen Namen hat
    const reused = [rows(['Alt', 'Bea'], ['C', '']), rows(['Alt', 'Bea'], ['C', 'Bea']), rows(['Alt', ''], ['C', 'Bea']), rows(['', ''], ['C', 'Bea'])];
    for (const title of ['Neu', '']) assert.strictEqual(play(...reused, rows([title, ''], ['C', 'Bea']), rows([title, 'Bea'], ['C', 'Bea'])).split(',').sort().join(), [title, 'C'].sort().join(), `alte Zeile neu vergeben: „${title}“`);
    clear();
    // Alte Zeile ausgetragen und mit Rückgängig zurück, während die Meldung zur neuen noch aussteht
    news(old('Bea', '', 'neu'), old('Bea', 'Bea', 'neu'));
    news(old('Bea', 'Bea', 'neu'), old('', 'Bea', 'neu'));
    assert.strictEqual(news(old('', 'Bea', 'neu'), old('Bea', 'Bea', 'neu')), 'neu', 'nur die neue Zeile');
    clear();
    // Neue Zeile erst nach dem Eintragen benannt, dazu in der alten etwas anderes geändert oder links eine Spalte eingefügt
    news(old('Bea', '', ''), old('Bea', 'Bea', ''));
    news(old('Bea', 'Bea', ''), old('Bea', 'Bea', 'Neue Aufgabe'));
    const other = wide(['alt', 'Bea', 'erledigt', ''], ['Neue Aufgabe', 'Bea', '', '']);
    assert.strictEqual(news(old('Bea', 'Bea', 'Neue Aufgabe'), other), 'Neue Aufgabe', 'nicht die alte, nur geänderte Zeile');
    assert.strictEqual(news(other, { ...other, cols: 5, colDefs: [null, ...other.colDefs], cells: other.cells.map((row) => ['', ...row]) }), 'Neue Aufgabe', 'auch mit einer Spalte mehr');
    clear();
    // Umgehängt auf eine Zeile, die danach wie die alte heißt: Der Hinweis bleibt, ob die alte ausgetragen oder gelöscht wird
    for (const [left, done] of [[old('', 'Bea', ''), wide(['alt', '', '', ''], ['alt', 'Bea', 'Neues', ''])], [wide(['', 'Bea', '', '']), wide(['alt', 'Bea', 'Neues', ''])]]) {
      clear();
      news(old('Bea', '', ''), old('Bea', 'Bea', ''));
      news(old('Bea', 'Bea', ''), left);
      assert.strictEqual(news(left, done), 'alt', 'gleichnamige neue Zeile');
    }
    clear();
    // Neue Zeile eingetragen, benannt und wieder ausgetragen: Eine andere Änderung in der alten Zeile ist kein Anlass mehr
    const back2 = [old('Bea', '', ''), old('Bea', 'Bea', ''), old('Bea', 'Bea', 'Neu'), old('Bea', '', 'Neu'), wide(['alt', 'Bea', 'erledigt', ''], ['Neu', '', '', ''])];
    for (const names of [back2, [back2[0], back2[1], old('Bea', 'Bea', 'N'), ...back2.slice(2)]]) {
      clear();
      let last;
      for (let i = 1; i < names.length; i++) last = news(names[i - 1], names[i]);
      assert.strictEqual(last, '', 'wieder ausgetragen: kein Hinweis zur alten Zeile');
    }
    // Umbenannt und dann die andere, alte Zeile ausgetragen: Der Hinweis zur neuen bleibt
    clear();
    news(old('Bea', '', ''), old('Bea', 'Bea', ''));
    news(old('Bea', 'Bea', ''), old('Bea', 'Bea', 'Neu'));
    assert.strictEqual(news(old('Bea', 'Bea', 'Neu'), old('', 'Bea', 'Neu')), 'Neu', 'alte Zeile ausgetragen');
    // Beide Zeilen vertauscht: weiter genau die neue
    clear();
    news(old('Bea', '', 'neu'), old('Bea', 'Bea', 'neu'));
    assert.strictEqual(news(old('Bea', 'Bea', 'neu'), wide(['neu', 'Bea', '', ''], ['alt', 'Bea', '', ''])), 'neu', 'umsortiert, während der Hinweis aussteht');
    clear();
    // Viele Personen in langen Zeilen: Der Inhalt einer Zeile wird je Stand nur einmal gerechnet
    const crowd = (n) => ({ ...t, rows: 200, cols: 50, header: false, colDefs: [null, null, null, null, ...Array(46).fill({ t: 'person' })], cells: Array.from({ length: 200 }, (_, r) => [...Array.from({ length: 4 }, (_, c) => `${r}-${c}`.padEnd(9900, 'x')), ...Array.from({ length: 46 }, (_, c) => `P${n}-${c}`)]) });
    const [c1, c2] = [crowd(1), crowd(2)], t0 = process.cpuUsage(), spent = () => process.cpuUsage(t0).user / 1000; // Rechenzeit: Andere Last zählt nicht
    as.note('bx', c1, c2, '9');
    assert.ok(spent() < 400, `${spent()} ms für 9200 neue Zuständigkeiten`);
    clear();
    // Was vermerkt bleibt, ist begrenzt und enthält keine Inhalte
    const long = (n) => wide(...Array.from({ length: 200 }, (_, i) => [`Zeile ${i}`, n < 0 ? '' : `${n}-${i} ` + 'x'.repeat(n % 2 ? 9000 : 100), '', '']));
    for (let n = 0; n < 60; n++) {
      news(long(-1), long(n));
      sent();
      news(long(n), long(-1));
    }
    const kept = as.removed.get('bx');
    assert.ok(kept.size === 5000 && [...kept.keys()].every((k) => k.length === 22), `Vermerke: ${kept.size}`);
    for (const x of kept.values()) x.at -= 25 * 3600000;
    news(w1, w0);
    assert.strictEqual(as.removed.get('bx').size, 1, 'Abgelaufenes ist fort');
    clear();
    // Eine Karte ohne weitere Angaben: gelöscht, im privaten Modus zurückgeholt, aufgedeckt
    b.elements.set('z4', { ...card('z4'), assignee: 'Bea' });
    const plain = b.elements.get('z4');
    send(b, ed, { op: 'delete', id: 'z4' });
    as.note(b.id, { ...plain, priv: '2' }, plain, '2');
    assert.ok(!at(), 'zurückgeholt und aufgedeckt');
    clear();
    // Gleicher Name bei zweien: Niemand ist gemeint
    const find = as.resolver([{ id: '1', displayName: 'Bea' }, { id: '2', displayName: 'bea ' }, { id: '3', displayName: 'Cem' }]);
    assert.deepStrictEqual([find('nbea'), find('ncem'), find('i2'), find('i9')], [null, '3', '2', null]);
    const dt = { ...t, colDefs: [null, { t: 'person' }, { t: 'date', due: true }], cells: [['A', 'B', 'C'], ['eins', 'Bea', '2027-01-02'], ['zwei', 'Bea', 'irgendwann']] };
    assert.deepStrictEqual(due.dueIn(dt, '2027-01-01', '2027-01-08').map((x) => [x.due, x.label, x.who]), [['2027-01-02', 'eins', ['nbea']]]);
    assert.strictEqual(due.dueIn({ ...dt, colDefs: [null, { t: 'person' }, { t: 'date' }] }, '2027-01-01', '2027-01-08').length, 0, 'nur eingeschaltete Spalten');
    assert.strictEqual(due.dueIn({ ...dt, colDefs: [null, { t: 'person', mute: true }, { t: 'date', due: true }] }, '2027-01-01', '2027-01-08').length, 1, 'der Hinweis beim Eintragen ist davon unabhängig');
    assert.strictEqual(due.dueIn({ ...card('k'), due: '2026-12-32', assignee: 'Bea' }, '2026-12-30', '2027-01-06').length, 0, 'kein Datum');
  }

  /* ---- Einzelne holen und Weggang merken ---- */
  {
    const b = board([]);
    const a = person(b, 2, 'editor'), c = person(b, 3, 'viewer'), d = person(b, 4, 'viewer');
    for (const p of [a, c, d]) p.res.push = function (m) {
      (this.all = this.all || []).push(m);
    };
    boards.signal(b.id, 'c2', 'summon', { to: 'c3' }, 'c3');
    assert.ok(c.res.all?.length === 1 && !d.res.all && !a.res.all, 'nur die gemeinte Verbindung');
    assert.strictEqual(boards.leftAt(b.id, '3'), null);
    boards.leave(b.id, 'c3', c.res);
    assert.ok(Date.now() - boards.leftAt(b.id, '3') < 1000);
    b.session.incognito = { active: true };
    boards.leave(b.id, 'c4', d.res);
    assert.strictEqual(boards.leftAt(b.id, '4'), null, 'im Inkognito-Modus wird nichts gemerkt');
  }
  /* ---- Zustimmungsskala: Einzelstimmen verlassen den Server nie, das Ergebnis erst nach dem Schließen ---- */
  {
    const { sanitizeElement } = require('../lib/sanitize');
    const scale = (id, o = {}) => ({ id, type: 'scale', x: 0, y: 0, w: 400, h: 160, z: 1, title: 'Einig?', low: 'nein', high: 'ja', min: 1, max: 5, ...o });
    assert.deepStrictEqual((({ min, max, title }) => [min, max, title])(sanitizeElement(scale('s', { min: 7, max: 99, title: '\u202eHallo' }))), [1, 10, 'Hallo']);
    const b = board([scale('s1'), scale('s2', { x: 1000 }), frame('dunkel', 900, { concealed: true, w: 700 }), card('k')]);
    const own = person(b, 1, 'owner'), ed = person(b, 2, 'editor'), viewer = person(b, 3, 'viewer');
    const vote = (c, id, value) => {
      const done = boards.applyScaleVote(b, { op: 'scaleVote', id, value }, { id: c.uid }, c.role);
      if (done === true) boards.sendScaleVotes(b, c.uid);
      return done;
    };
    // Die verzögerte Runde sofort auslösen
    const tally = () => {
      const run = b.scaleTimer?._onTimeout;
      clearTimeout(b.scaleTimer);
      run?.();
    };
    const sees = (uid, role) => boards.serialize(b, uid, role === 'owner', role).session.scales;
    // Nebenwege: Vor der verzögerten Runde merkt niemand außer der Person selbst etwas, auch nicht an Nummern, Zeitpunkten oder beim Neuladen
    const watcher = person(b, 9, 'viewer'), quiet = [b.opSeq, b.seq, b.updatedAt];
    assert.strictEqual(vote(viewer, 's1', 4), true);
    assert.deepStrictEqual([b.opSeq, b.seq, b.updatedAt, b.metaDirty], [...quiet, true], 'gespeichert wird still');
    assert.strictEqual(watcher.res.got.length, 0);
    assert.deepStrictEqual(viewer.res.got.at(-1).scales, { s1: { n: 1, mine: 4 } }, 'die eigene Stimme sofort');
    assert.deepStrictEqual(sees('9', 'viewer'), { s1: { n: 0, mine: null } }, 'Neuladen zeigt die alte Zahl');
    tally();
    assert.deepStrictEqual(watcher.res.got.map((o) => o.scales), [{ s1: { n: 1, mine: null } }]);
    vote(viewer, 's1', 3);
    vote(viewer, 's1', 4);
    tally();
    vote(viewer, 's1', null);
    vote(viewer, 's1', 4);
    tally();
    assert.strictEqual(watcher.res.got.length, 1, 'gleiche Zahl: keine Nachricht an andere');
    assert.ok(vote(ed, 's1', 2) === true && vote(own, 's2', 5) === true);
    assert.deepStrictEqual(sees('3', 'viewer'), { s1: { n: 1, mine: 4 } }, 'auch wer schon gestimmt hat, sieht neue Stimmen verzögert');
    tally();
    assert.strictEqual(watcher.res.got.length, 2);
    vote(own, 's2', null);
    tally();
    assert.strictEqual(watcher.res.got.length, 2, 'Bewegung an einer verborgenen Skala bleibt unbemerkt');
    vote(own, 's2', 5);
    tally();
    boards.rooms.get(b.id).delete('c9');
    for (const bad of [0, 6, 2.5, '3', undefined, {}]) assert.notStrictEqual(vote(viewer, 's1', bad), true, String(bad));
    const no = vote(viewer, 'gibtEsNicht', 1);
    assert.ok(typeof no === 'string' && no === vote(viewer, 's2', 1), 'verborgene Skala: gleiche Ablehnung wie ohne Skala');
    for (const id of ['k', 'constructor', '__proto__']) assert.strictEqual(vote(viewer, id, 1), no);
    assert.deepStrictEqual(sees('3', 'viewer'), { s1: { n: 2, mine: 4 } }, 'nur Zahl und eigene Stimme, nichts zu Verborgenem');
    assert.deepStrictEqual(sees('9', 'viewer'), { s1: { n: 2, mine: null } });
    assert.deepStrictEqual(sees('1', 'owner').s2, { n: 1, mine: 5 });
    assert.ok(!JSON.stringify([own, ed, viewer, watcher].map((c) => c.res.got)).includes('votes'));
    assert.ok(!viewer.res.got.some((o) => o.op === 'scales' && o.scales?.s2), 'Live-Stream nennt die verborgene Skala');
    // Wer nicht steuert, beendet nichts
    assert.ok(send(b, viewer, { op: 'scales', id: 's1', action: 'close' }).blocked && !b.session.scales.s1.closed);
    b.session.moderation = { active: true, facilitators: [], byId: '1' };
    assert.ok(send(b, ed, { op: 'scales', id: 's1', action: 'close' }).blocked && !b.session.scales.s1.closed, 'in der Moderation steuert nur sie');
    b.session.moderation = null;
    assert.ok(!send(b, ed, { op: 'scales', id: 's2', action: 'close' }).session?.[0].scales?.s2 && !b.session.scales.s2.closed, 'Verborgenes schließt nur, wer es sieht');
    // Löschen und Rückgängig nimmt die Stimmen mit und bringt sie wieder, andere Stufen verwerfen sie
    send(b, ed, { op: 'delete', id: 's1' });
    assert.ok(!b.session.scales.s1);
    send(b, ed, { op: 'upsert', el: scale('s1') });
    assert.strictEqual(Object.keys(b.session.scales.s1.votes).length, 2);
    // Andere Frage, Beschriftung oder Stufe: Stimmen verfallen, Rückgängig bringt sie wieder, Verschieben ändert nichts
    for (const [k, v, old] of [['title', 'Etwas anderes?', 'Einig?'], ['low', 'x', 'nein'], ['high', 'x', 'ja'], ['max', 7, 5]]) {
      send(b, ed, { op: 'patch', id: 's1', set: { [k]: v } });
      assert.ok(!b.session.scales.s1, k);
      if (k === 'title') assert.ok(vote(viewer, 's1', 1) === true, 'neue Frage, neue Stimmen');
      send(b, ed, { op: 'patch', id: 's1', set: { [k]: old } });
      assert.deepStrictEqual(Object.values(b.session.scales.s1.votes), [2, 4], 'zurück: ' + k);
    }
    send(b, ed, { op: 'patch', id: 's1', set: { x: 5, color: '#e03131' } });
    assert.strictEqual(Object.keys(b.session.scales.s1.votes).length, 2);
    viewer.res.got = [];
    const close = () => send(b, ed, { op: 'scales', id: 's1', action: 'close' }).blocked;
    assert.ok(close() === 'scaleFew' && !b.session.scales.s1.closed, 'Ergebnis erst ab drei Stimmen');
    assert.strictEqual(vote(own, 's1', 2), true);
    assert.ok(close() === 'scaleFew' && !b.session.scales.s1.closed, 'die dritte Stimme zählt erst, wenn alle ihre Zahl kennen');
    tally();
    vote(own, 's1', 3);
    assert.ok(close() === 'scaleFresh' && !b.session.scales.s1.closed, 'auch eine geänderte Stimme wartet auf die nächste Runde');
    vote(own, 's1', 2);
    tally();
    // Fehlt die Skala, während die Runde läuft, stößt ihre Rückkehr eine neue an
    vote(own, 's1', null);
    send(b, ed, { op: 'delete', id: 's1' });
    tally();
    b.scaleTimer = null;
    send(b, ed, { op: 'upsert', el: scale('s1') });
    assert.ok(b.scaleTimer && sees('9', 'viewer').s1.n === 3, 'zurückgeholt: noch die alte Zahl');
    tally();
    assert.strictEqual(sees('9', 'viewer').s1.n, 2);
    vote(own, 's1', 2);
    tally();
    viewer.res.got = [];
    close();
    assert.deepStrictEqual(b.session.scales.s1, { min: 1, max: 5, q: ['Einig?', 'nein', 'ja'], closed: true, counts: [0, 2, 0, 1, 0], n: 3 }, 'Einzelstimmen sind verworfen');
    assert.deepStrictEqual(viewer.res.got.at(-1).scales, { s1: { closed: true, counts: [0, 2, 0, 1, 0], n: 3, min: 1 } });
    assert.match(vote(viewer, 's1', 1), /steht schon fest/);
    send(b, ed, { op: 'patch', id: 's1', set: { title: 'Ganz anders?' } });
    assert.ok(!b.session.scales.s1, 'auch ein Ergebnis gehört nur zu seiner Frage');
    // Aufdecken bringt den Stand der Skala mit
    viewer.res.got = [];
    send(b, own, { op: 'patch', id: 'dunkel', set: { concealed: false } });
    assert.deepStrictEqual(viewer.res.got.filter((o) => o.op === 'scales').at(-1).scales, { s2: { n: 1, mine: null } });
    send(b, own, { op: 'scales', id: 's2', action: 'reset' });
    assert.strictEqual(b.session.scales, null);
    b.session.incognito = { active: true };
    assert.strictEqual(vote(viewer, 's2', 1), no, 'im Inkognito-Modus keine Stimmen');
    b.session.incognito = null;
    b.session.scales = Object.fromEntries(Array.from({ length: 50 }, (_, i) => ['x' + i, { min: 1, max: 5, votes: {} }]));
    assert.match(String(vote(viewer, 's2', 1)), /50 Skalen/);
    const s2 = b.elements.get('s2'), full = { min: 1, max: 5, q: [s2.title, s2.low, s2.high], votes: Object.fromEntries(Array.from({ length: 2000 }, (_, i) => ['u' + i, 1])) };
    b.session.scales = { s2: full };
    assert.match(String(vote(viewer, 's2', 1)), /2000 Stimmen/);
    // Kaputter Zustand aus der Datenbank stört nicht
    for (const bad of [null, 5, [], {}, { closed: true }, { min: 1, max: 5, votes: null }, { min: 1, max: 5, q: full.q, closed: true, counts: 'x' }]) {
      b.session.scales = { s2: bad };
      assert.strictEqual(sees('3', 'viewer'), null, JSON.stringify(bad));
      send(b, ed, { op: 'patch', id: 'k', set: { title: 'k' } });
      assert.strictEqual(vote(viewer, 's2', 1), true, JSON.stringify(bad));
    }
    for (const bad of ['x', 7, []]) {
      b.session.scales = bad;
      assert.strictEqual(sees('3', 'viewer'), null);
    }
    b.session.scales = null;
    clearTimeout(b.scaleTimer);
    assert.strictEqual(send(b, own, { op: 'scales', id: 's2', action: 'close' }).blocked, 'scaleFew', 'ohne Stimmen dieselbe Antwort wie mit zu wenigen');
    // Wer dauernd abstimmt, hält das Ergebnis nicht auf: Nach der Wartezeit zählt der freigegebene Stand
    const scales = require('../lib/scales'), busy = {}, at = scale('s');
    for (const u of ['a', 'b', 'c']) scales.vote(busy, at, 2, u);
    scales.publish(busy);
    scales.vote(busy, at, 5, 'd');
    assert.deepStrictEqual([0, 5000, 9999].map((t) => scales.close(busy, at, 1e6 + t)), ['fresh', 'fresh', 'fresh']);
    scales.publish(busy);
    scales.vote(busy, at, 1, 'e');
    assert.strictEqual(scales.close(busy, at, 1e6 + 10000), true);
    assert.deepStrictEqual([busy.scales.s.counts, busy.scales.s.n], [[0, 3, 0, 0, 1], 4], 'ohne die noch nicht freigegebene Stimme');
    const late = {};
    for (const u of ['a', 'b', 'c']) scales.vote(late, at, 2, u);
    scales.publish(late);
    scales.vote(late, at, 5, 'd');
    assert.deepStrictEqual([0, 70000].map((t) => scales.close(late, at, 1e6 + t)), ['fresh', 'fresh'], 'ein alter Versuch zählt nicht');
  }

  /* ---- Wendekarte und Klebepunkt ---- */
  {
    const { sanitizeElement } = require('../lib/sanitize');
    const note = (o = {}) => ({ id: 'n', type: 'sticky', x: 0, y: 0, w: 200, h: 200, text: 'vorn', z: 1, ...o });
    const keep = (o) => Object.fromEntries(Object.entries(sanitizeElement(o)).filter(([k]) => ['back', 'flipped', 'tapAll', 'glue', 'anchor'].includes(k)));
    assert.deepStrictEqual(keep(note({ back: 'x'.repeat(20000), flipped: true, tapAll: true })), { back: 'x'.repeat(10000), flipped: true, tapAll: true });
    for (const o of [note({ flipped: true, tapAll: true }), note({ back: 'h', stack: true, flipped: true }), note({ back: 5 }), { ...note({ back: 'h', flipped: true }), type: 'text' }, note({ anchor: { id: 'a', rx: 0, ry: 0 }, glue: true })]) assert.deepStrictEqual(keep(o), {});
    const dot = (o) => ({ id: 'p', type: 'emoji', char: '🔴', x: 0, y: 0, w: 28, h: 28, ...o });
    assert.deepStrictEqual(keep(dot({ glue: true, anchor: { id: 'a', rx: 0.5, ry: 99, boese: 1 } })), { glue: true, anchor: { id: 'a', rx: 0.5, ry: 10 } });
    assert.deepStrictEqual(keep(dot({ anchor: { id: 'a', rx: 0, ry: 0 } })), {});
    const b = board([note({ back: 'hinten' }), note({ id: 'offen', back: 'hinten', tapAll: true }), note({ id: 'plain' }), note({ id: 'fremd', back: 'GEHEIM', priv: '1' }), frame('dunkel', 900, { concealed: true }), note({ id: 'drin', x: 950, back: 'GEHEIM', tapAll: true }), dot({ id: 'rand', x: 1500, glue: true, anchor: { id: 'drin', rx: 1, ry: 1 } })]);
    const flip = (uid, role, id, to) => {
      const changed = new Set();
      boards.applySticker(b, { op: 'flip', id, to }, { id: uid }, role, changed);
      return changed.size;
    };
    assert.ok(!flip('5', 'viewer', 'offen', true) && !flip('5', 'commenter', 'n', true) && !flip('5', 'editor', 'plain', true) && !flip('5', 'editor', 'n', 'ja') && !flip('5', 'editor', 'n', false));
    assert.ok(!flip('5', 'editor', 'fremd', true) && !flip('5', 'editor', 'drin', true) && !b.elements.get('drin').flipped, 'Unsichtbares dreht niemand um');
    assert.ok(flip('5', 'commenter', 'offen', true) && flip('5', 'editor', 'n', true) && b.elements.get('n').flipped === true && b.elements.get('n').text === 'vorn');
    assert.ok(flip('5', 'editor', 'n', false) && !('flipped' in b.elements.get('n')));
    b.session.moderation = { active: true, editLock: true, facilitators: [], byId: '1' };
    assert.ok(!flip('5', 'editor', 'n', true));
    b.session.moderation = null;
    const seen = boards.serialize(b, '5', false, 'viewer');
    assert.ok(!JSON.stringify(seen).includes('GEHEIM') && !seen.elements.rand, 'Rückseite von Privatem und Verborgenem, Punkt an Verborgenem');
    // An andere geht nur das umgedrehte Feld, damit gleichzeitig Geändertes bleibt
    {
      const w = person(b, 8, 'viewer'), changed = new Set();
      w.fields = true;
      b.elements.set('n', { ...b.elements.get('n'), text: 'lang '.repeat(400) });
      boards.applySticker(b, { op: 'flip', id: 'n', to: true }, { id: '5' }, 'editor', changed);
      boards.sendLight(b, changed);
      assert.deepStrictEqual(w.res.got, [{ op: 'patch', id: 'n', set: { flipped: true }, unset: [] }]);
    }
    // Klebepunkt an Unsichtbarem haftet nicht. Die Antwort ist dieselbe wie bei einem Ziel, das es nicht gibt.
    {
      const who = person(b, 5, 'editor'), stick = (id, at) => ({ ...dot({ id, x: 600 }), glue: true, anchor: { id: at, rx: 0, ry: 0 } });
      const plainReply = (o, id) => JSON.stringify([o.revert, o.blocked]).replaceAll(id, 'X');
      const hid = send(b, who, { op: 'upsert', el: stick('d1', 'drin') }), none = send(b, who, { op: 'upsert', el: stick('d2', 'gibtEsNicht') }), priv = send(b, who, { op: 'upsert', el: stick('d3', 'fremd') });
      assert.ok(['d1', 'd2', 'd3'].every((id) => b.elements.has(id) && !b.elements.get(id).anchor));
      assert.ok(plainReply(hid, 'd1') === plainReply(none, 'd2') && plainReply(priv, 'd3') === plainReply(none, 'd2'));
      send(b, who, { op: 'upsert', el: stick('d4', 'n') });
      send(b, who, { op: 'patch', id: 'd4', set: { anchor: { id: 'drin', rx: 0, ry: 0 } } });
      assert.ok(!b.elements.get('d4').anchor, 'auch als Feldänderung');
      send(b, who, { op: 'upsert', el: stick('d5', 'neu') }, { op: 'upsert', el: note({ id: 'neu', x: 600 }) });
      assert.strictEqual(b.elements.get('d5').anchor.id, 'neu', 'Ziel im selben Paket');
      send(b, person(b, 1, 'owner'), { op: 'upsert', el: stick('d6', 'drin') });
      assert.strictEqual(b.elements.get('d6').anchor.id, 'drin', 'wer moderiert, sieht das Ziel');
    }
    // Schnittstelle: Ohne Rückseite bleiben auch „umgedreht“ und die Freigabe nicht zurück
    {
      const api = require('../lib/api-elements');
      const el = note({ id: 'a', back: 'h', flipped: true, tapAll: true });
      const [op] = api.forPatch(el, { backText: null });
      assert.deepStrictEqual([op.set, op.unset], [{}, ['back', 'flipped', 'tapAll']]);
    }
    // Eine im privaten Modus beschriebene Rückseite macht die Notiz privat
    b.session.privateMode = { active: true, byId: '1' };
    b.elements.set('leer', note({ id: 'leer', text: '', back: '' }));
    send(b, person(b, 5, 'editor'), { op: 'patch', id: 'leer', set: { back: 'nur meins' } });
    assert.strictEqual(b.elements.get('leer').priv, '5');
  }

  /* ---- Alte Stände: Es gilt das Strengere aus damals und heute ---- */
  {
    const c = (id, o = {}) => card(id, { author: 'Anna', ...o });
    const src = 'data:image/png;base64,AAAA';
    const live = board([
      frame('zu', 1000, { concealed: true }), c('jetztDrin', { x: 1100, y: 50 }), c('jetztPrivat', { priv: '1' }), c('offen', { title: 'heute' }), { id: 'bild', type: 'image', x: 0, y: 0, w: 9, h: 9, src },
      { id: 'dateiZu', type: 'file', x: 1100, y: 100, w: 9, h: 9, fileId: 'geheimeDatei' }, c('aufgedeckt'),
    ]);
    const data = [
      frame('zu', 5000), frame('damalsZu', 3000, { concealed: true }), c('offen', { title: 'früher', reactions: { '👍': { 7: 'Bea' } }, assignee: 'Cem', modLock: true }),
      c('jetztDrin', { x: 0 }), c('jetztPrivat'), c('damalsDrin', { x: 3100, y: 50 }), c('imAltenRahmen', { x: 5100, y: 50 }), c('imHeutigenBereich', { x: 1100, y: 60 }), c('damalsPrivat', { priv: '7' }), c('eigenesPrivates', { priv: '5' }), c('aufgedeckt', { priv: '5' }),
      { id: 'linie', type: 'connector', from: { id: 'offen' }, to: { id: 'damalsPrivat' }, label: 'GEHEIM' }, { id: 'bild', type: 'image', x: 0, y: 0, w: 9, h: 9, src }, { id: 'gespraech', type: 'comment', x: 0, y: 0, thread: [{ author: 'Anna', text: 'GEHEIM' }] },
      { id: 'dateiAlt', type: 'file', x: 0, y: 0, w: 9, h: 9, fileId: 'geheimeDatei' },
    ];
    const view = (uid, role) => boards.versionView(live, data, uid, role).map((e) => boards.versionElement(live, e)).filter(Boolean);
    const mine = view('5', 'editor');
    assert.deepStrictEqual(mine.map((e) => e.id), ['zu', 'damalsZu', 'offen', 'aufgedeckt', 'bild']);
    assert.ok(!/Anna|Bea|GEHEIM|"priv"|modLock/.test(JSON.stringify(mine)), JSON.stringify(mine));
    const old = mine.find((e) => e.id === 'offen');
    assert.deepStrictEqual([old.title, old.assignee], ['früher', 'Cem']);
    const pic = mine.find((e) => e.id === 'bild');
    assert.ok(pic.sameSrc && !pic.src);
    const lead = view('1', 'owner').map((e) => e.id);
    // Freie Linien: Ende, Knick oder ein Stück im heute verborgenen Bereich genügt
    const line = (id, from, to, o = {}) => ({ id, type: 'connector', from, to, label: id, ...o }), far = { x: 0, y: 900 };
    const lines = [line('ganz', { x: 1100, y: 50 }, { x: 1200, y: 90 }), line('ende', far, { x: 1100, y: 50 }), line('quer', { x: 900, y: 100 }, { x: 1700, y: 100 }), line('knick', far, { x: 50, y: 900 }, { waypoints: [{ x: 1100, y: 60 }] }), line('draussen', far, { x: 3000, y: 900 }), line('haengt', { id: 'offen' }, { x: 1700, y: 75 })];
    assert.deepStrictEqual(boards.versionView(live, [...lines, c('offen')], '5', 'editor').map((e) => e.id), ['draussen', 'offen']);
    assert.strictEqual(boards.versionView(live, [...lines, c('offen')], '1', 'owner').length, 7);
    // Unbekannte Felder alter Stände gehen nicht hinaus, bekannte bleiben
    const { COPIED } = require('../lib/public-content');
    for (const type of Object.keys(COPIED)) {
      const e = boards.versionElement(live, { id: 'q', type, x: 1, author: 'Anna', bearbeitetVon: 'GEHEIM', votes: { 7: 1 }, approval: { by: 'GEHEIM' }, ext: { key: 'GEHEIM' }, reactions: {}, cf_ab12cd34: 'Wert' });
      assert.deepStrictEqual(Object.keys(e).filter((k) => !['id', 'type', 'x', 'cf_ab12cd34', 'backdrop'].includes(k)), [], type);
    }
    assert.strictEqual(boards.versionElement(live, { id: 'q', type: 'unbekannt' }), null);
    // Laufzeit: großer alter Stand gegen großes Board mit und ohne verborgenen Bereich
    for (const concealed of [false, true]) {
      const many = Array.from({ length: 50000 }, (_, i) => c('g' + i, { x: 3000 + i * 10, y: 5000 }));
      const huge = board([frame('zu', 1000, { concealed }), ...many]), t0 = performance.now();
      const n = boards.versionView(huge, many, '5', 'editor').length, ms = performance.now() - t0;
      console.log(`Alter Stand mit 50000 Elementen prüfen: ${Math.round(ms)} ms`);
      assert.ok(n === 50000 && ms < 3000, `${ms} ms`);
      const who = person(huge, 5, 'editor'), t1 = performance.now();
      send(huge, who, ...Array.from({ length: 2000 }, (_, i) => ({ op: 'patch', id: 'g' + i, set: { x: i } })));
      const took = performance.now() - t1;
      console.log(`2000 Änderungen auf diesem Board: ${Math.round(took)} ms`);
      assert.ok(took < 3000, `${took} ms`);
    }
    // Nicht geladene Boards: Auch Verweise auf Fehlendes verbrauchen die Grenze beim Nachlesen. Ist sie erreicht, gilt Angehängtes als verborgen.
    {
      const { concealedAmong } = require('../lib/concealed-rows');
      const all = new Map([['innen', { type: 'sticky', x: 1100, y: 100, w: 10, h: 10 }], ['mitte', { type: 'emoji', x: 9000, y: 0, w: 10, h: 10, anchor: { id: 'innen' } }]]);
      // Wie die Abfrage: höchstens LIMIT Verweise, für jeden eine Zeile, bei Fehlendem ohne Kennung
      const c = { query: async (sql, [bids, ids]) => {
        const need = new Set(ids);
        for (const id of need) if (all.get(id)?.anchor) need.add(all.get(id).anchor.id);
        return { rows: [...need].slice(0, Number(/LIMIT (\d+)/.exec(sql)[1])).map((id) => ({ board_id: bids[0], id: all.has(id) ? id : null, data: all.get(id) || {} })) };
      } };
      const at = (id, to) => ({ id, type: 'comment', x: 9000, y: 0, anchor: { id: to } });
      const asked = new Map([['x', [at('a', 'fehlt1'), at('b', 'fehlt2'), at('c', 'mitte'), { id: 'frei', type: 'sticky', x: 9000, y: 0, w: 10, h: 10 }]]]), areas = new Map([['x', [frame('zu', 1000, { concealed: true })]]]);
      const hidden = async (max) => [...(await concealedAmong(areas, asked, { c, max })).get('x')].join();
      assert.strictEqual(await hidden(100), 'c');
      for (const max of [1, 2, 3]) assert.strictEqual(await hidden(max), 'a,b,c', `Grenze ${max}`);
    }
    // Das Urteil über ein einzelnes Element stimmt mit dem über alle überein
    {
      const Ops = require('../public/js/conceal-ops');
      let s = 7;
      const rnd = (n) => (s = (s * 1103515245 + 12345) % 2147483648) % n;
      for (let round = 0; round < 5000; round++) {
        const list = Array.from({ length: 12 }, (_, i) => {
          const box = { id: 'e' + i, x: rnd(900), y: rnd(900), w: 60, h: 60 }, end = () => (rnd(2) ? { id: 'e' + rnd(12) } : { x: rnd(900), y: rnd(900) });
          return [() => ({ ...box, type: 'frame', w: 400, h: 400, concealed: !!rnd(2) }), () => ({ ...box, type: 'connector', from: end(), to: end() }), () => ({ ...box, type: 'card' }), () => ({ ...box, type: 'emoji', anchor: { id: 'e' + rnd(12) } }), () => ({ ...box, type: 'comment', anchor: { id: 'e' + rnd(12) } })][rnd(5)]();
        });
        const map = new Map(list.map((e) => [e.id, e])), set = Ops.concealedIds(map), areas = Ops.areasOf(map);
        for (const e of list) assert.strictEqual(Ops.isConcealed(e, map, areas), set.has(e.id), JSON.stringify([e, list]));
        const turned = Ops.concealedIds([...list].reverse());
        assert.deepStrictEqual([...turned].sort(), [...set].sort(), 'unabhängig von der Reihenfolge');
      }
      // Lange Ketten: Klebepunkte an Klebepunkten und Linien an Linien, in ungünstiger Reihenfolge, dazu ein Kreis außerhalb
      const chain = [frame('zu', 1000, { concealed: true }), c('k0', { x: 1050, y: 50 })];
      for (let i = 1; i < 50000; i++) chain.push(i % 2 ? { id: 'k' + i, type: 'emoji', x: 9000, y: 9000, w: 30, h: 30, anchor: { id: 'k' + (i - 1) } } : { id: 'k' + i, type: 'connector', from: { id: 'k' + (i - 1) }, to: { x: 9000, y: 0 } });
      chain.push({ id: 'r1', type: 'emoji', x: 9000, y: 9000, w: 30, h: 30, anchor: { id: 'r2' } }, { id: 'r2', type: 'emoji', x: 9000, y: 9000, w: 30, h: 30, anchor: { id: 'r1' } });
      for (const list of [chain, [...chain].reverse()]) {
        const map = new Map(list.map((e) => [e.id, e])), areas = Ops.areasOf(map), t0 = performance.now(), n = Ops.concealedIds(map).size, ms = performance.now() - t0;
        console.log(`Kette aus 50000 Gliedern verbergen: ${Math.round(ms)} ms`);
        assert.ok(n === 50000 && ms < 2000, `${n}, ${ms} ms`);
        assert.ok(Ops.isConcealed(map.get('k49999'), map, areas) && !Ops.isConcealed(map.get('r1'), map, areas));
      }
      // Viele Änderungen am Ende einer solchen Kette
      const long = board(chain), who = person(long, 5, 'owner'), t0 = performance.now();
      send(long, who, ...Array.from({ length: 2000 }, () => ({ op: 'patch', id: 'k49999', set: { x: 1 + rnd(100) } })));
      const took = performance.now() - t0;
      console.log(`2000 Änderungen am Ende der Kette: ${Math.round(took)} ms`);
      assert.ok(took < 3000, `${took} ms`);
    }
    assert.ok(['jetztDrin', 'damalsDrin', 'imAltenRahmen', 'jetztPrivat', 'dateiAlt'].every((id) => lead.includes(id) || id === 'jetztPrivat') && !lead.includes('damalsPrivat') && !lead.includes('eigenesPrivates'), lead.join());
  }
  /* ---- Entzug genau während des Verbindens und während einer Anfrage ---- */
  {
    const auth = require('../lib/auth'), files = require('../lib/files');
    const real = { access: boards.access, requireUser: auth.requireUser, freshUser: auth.freshUser, existing: files.existing };
    const { Router } = require('../lib/router'), router = new Router();
    require('../lib/routes/boards').register(router);
    const user = { id: 7, username: 'P7', color: '#000', role: 'user' };
    auth.requireUser = async (req) => {
      req._sid = 's7';
      return user;
    };
    const call = async (method, path, body) => {
      const { Readable } = require('stream'), { EventEmitter } = require('events');
      const req = Object.assign(Readable.from(body ? [Buffer.from(JSON.stringify(body))] : []), { method, url: path, headers: { 'content-type': 'application/json' }, socket: {} });
      const res = Object.assign(new EventEmitter(), { statusCode: 200, text: '', ended: false, headers: {}, setHeader() {}, getHeader() {}, destroy() {}, writeHead(code) {
        this.statusCode = code;
        this.headersSent = true;
        return this;
      }, write(t) {
        this.text += t;
        return true;
      }, end(t) {
        if (t) this.text += t;
        this.ended = true;
      } });
      const url = new URL(path, 'http://localhost'), m = router.match(method, url.pathname);
      let status = null;
      try {
        await m.handler(req, res, { params: m.params, url });
      } catch (e) {
        status = e.status || 500;
        if (!e.status) throw e;
      }
      return { res, status: status || res.statusCode };
    };
    // Die erste Prüfung (requireRole) und die letzte vor dem Eintritt lesen noch die alte Rolle. Während die Antwort der letzten unterwegs ist,
    // wird das Recht geändert und getrennt (change). Weitere Prüfungen sehen den neuen Stand.
    const attempt = async (poll, change) => {
      const b = board([{ id: 'e1', type: 'sticky', x: 0, y: 0, w: 10, h: 10, text: 'alt', z: 1 }]);
      const now = { role: 'editor', user };
      let reads = 0;
      auth.freshUser = async () => now.user;
      boards.access = async (id) => {
        const role = now.role;
        reads++;
        if (reads === 2) change?.(b, now);
        return { board: { id, name: b.name, link_access: 'private' }, role };
      };
      const out = await call('GET', `/api/boards/${b.id}/events?client=verbindung7&incognito=1${poll ? '&transport=poll' : ''}`);
      return { b, ...out, inRoom: [...(boards.rooms.get(b.id)?.values() || [])] };
    };
    const write = (b) => call('POST', `/api/boards/${b.id}/ops`, { clientId: 'verbindung7', ops: [{ op: 'patch', id: 'e1', set: { text: 'neu' } }] });
    for (const poll of [false, true]) {
      const how = poll ? 'Long-Polling' : 'Stream';
      const plain = await attempt(poll);
      assert.ok(plain.status === 200 && plain.inRoom.length === 1 && plain.inRoom[0].role === 'editor', `${how}: Gegenprobe, Verbindung steht`);
      assert.strictEqual((await write(plain.b)).status, 200, `${how}: Gegenprobe, Ändern geht`);
      assert.strictEqual(plain.b.elements.get('e1').text, 'neu', `${how}: Gegenprobe, die Änderung gilt`);
      for (const [what, change] of Object.entries({
        'Zugriff entzogen': (b, now) => {
          now.role = null;
          boards.kickUser(b.id, 7);
        },
        'Rolle herabgesetzt': (b, now) => {
          now.role = 'viewer';
          boards.kickWhere(b.id, (c) => c.role !== 'owner', 'access');
        },
        'Sitzung beendet': (b, now) => {
          now.user = null;
          boards.kickSessions((c) => c.sid === 's7');
        },
      })) {
        const late = await attempt(poll, change);
        assert.strictEqual(late.inRoom.length, 0, `${how}, ${what}: Verbindung steht trotzdem im Raum`);
        assert.ok(poll ? late.status === 403 : late.res.ended && !late.res.text.includes('"hello"'), `${how}, ${what}: → ${late.status}`);
        assert.strictEqual((await write(late.b)).status, 409, `${how}, ${what}: Ändern geht noch`);
        assert.strictEqual(late.b.elements.get('e1').text, 'alt', `${how}, ${what}: Änderung angekommen`);
      }
      // Trennen ohne Folgen für die eigene Rolle (etwa eine andere Person im Team): Die Verbindung kommt zustande
      const same = await attempt(poll, (b) => boards.kickWhere(b.id, () => true, 'access'));
      assert.ok(same.status === 200 && same.inRoom.length === 1, `${how}: Verbindung scheitert, obwohl die Rolle bleibt`);
    }
    // Entzug, während eine Änderung der stehenden Verbindung noch geprüft wird
    const open = await attempt(true);
    files.existing = async () => {
      boards.kickUser(open.b.id, 7);
      return new Map();
    };
    assert.strictEqual((await write(open.b)).status, 409, 'Änderung läuft nach dem Entzug durch');
    assert.strictEqual(open.b.elements.get('e1').text, 'alt', 'Änderung nach dem Entzug angekommen');
    // Serie: Ob es eine vorherige Retro gibt, erfährt nur, wer sie öffnen darf. Ihre Kennung nennt der Server nie.
    for (const allowed of [true, false]) {
      const b = board([]);
      b.prevRetroId = 'vorgaenger-kennung';
      auth.freshUser = async () => user;
      boards.access = async (id) => ({ board: { id, name: 'x', link_access: 'private' }, role: id === b.id ? 'editor' : allowed ? 'viewer' : null });
      const hello = JSON.parse((await call('GET', `/api/boards/${b.id}/events?client=serie7&incognito=1&transport=poll`)).res.text).messages[0];
      assert.ok(hello.board.prevRetro === allowed && !JSON.stringify(hello).includes('vorgaenger-kennung'), `Serie: Zugriff ${allowed}`);
    }
    boards.access = real.access;
    files.existing = real.existing;
    Object.assign(auth, { requireUser: real.requireUser, freshUser: real.freshUser });
  }
  /* ---- Eingaben: Geprüft wird, was gespeichert wird, und kein Wert bricht ein Paket ab ---- */
  {
    const { parseJson } = require('../lib/http'), { sanitizeElement } = require('../lib/sanitize');
    const come = (v) => parseJson(Buffer.from(JSON.stringify(v)));
    const NUL = '\u0000', HALF = '\ud800', TURN = '\u202e';
    // Steuerzeichen und halbe Zeichen entfallen beim Eingang, in Feldnamen führen sie zur Ablehnung; Kennwörter bleiben, wie sie sind
    assert.deepStrictEqual(come({ a: `x${NUL}y${HALF}😀`, b: [`${HALF}`, { c: NUL }], n: 1, z: null }), { a: 'xy😀', n: 1, z: null, b: ['', { c: '' }] });
    for (const k of ['password', 'current', 'linkPassword', 'clientSecret', 'pass', 'aiKey']) assert.strictEqual(come({ s: { [k]: `x${HALF}` } }).s[k], `x${HALF}`, k);
    assert.deepStrictEqual(parseJson(Buffer.from('{"a":"\\ud83d\\ude00","b":"\\\\u0000","__proto__":"x\\u0000"}')), JSON.parse('{"a":"😀","b":"\\\\u0000","__proto__":"x"}'));
    for (const name of [`b${NUL}`, `b${HALF}`]) for (const v of [{ [name]: 1 }, { a: [{ [name]: 'x' }] }]) assert.throws(() => come(v), { status: 400 });
    assert.throws(() => parseJson(Buffer.from(`${'['.repeat(5000)}${']'.repeat(5000)}`)), { status: 413, message: /verschachtelt/ });
    // Sehr viele Felder: Die Prüfung legt je Feld nichts an
    {
      const real = Object.entries;
      Object.entries = (o) => assert.fail(`Paare für ${Object.keys(o).length} Felder`);
      try {
        const n = 200000, v = parseJson(Buffer.from(`{"x":"a\\u0000",${Array.from({ length: n }, (_, i) => `"k${i}":1`).join(',')}}`));
        assert.ok(v.x === 'a' && Object.keys(v).length === n + 1);
      } finally {
        Object.entries = real;
      }
    }
    const large = Buffer.from(JSON.stringify({ els: Array.from({ length: 60000 }, (_, i) => ({ id: 'e' + i, text: 'Ein gewöhnlicher Satz 😀' })) })), at = [performance.now()];
    JSON.parse(large.toString('utf8'));
    at.push(performance.now());
    parseJson(large);
    at.push(performance.now());
    console.log(`${Math.round(large.length / 1024)} KB lesen: ${Math.round(at[1] - at[0])} ms, mit Prüfung ${Math.round(at[2] - at[1])} ms`);
    // Bilder: Was als Bild gespeichert würde, geht vorher durch die Prüfung
    const src = 'data:image/png;base64,AAAA', pic = (o) => ({ id: 'p', type: 'image', x: 0, y: 0, w: 10, h: 10, z: 1, src, ...o });
    for (const el of [pic({ type: `image${NUL}` }), pic({ type: `im${HALF}age` })]) {
      const ops = come([{ op: 'upsert', el }]);
      assert.strictEqual(boards.uncheckedImages(board([]), ops, new Set()).length, 1, 'neues Bild');
    }
    assert.strictEqual(boards.uncheckedImages(board([pic({ src: `${src}BBBB` })]), come([{ op: 'patch', id: 'p', set: { type: `image${NUL}`, src } }]), new Set()).length, 1, 'geändertes Bild');
    // Gesperrte Ebenen und verborgene Bereiche gelten für das bereinigte Element, auch bei Werten, die erst dabei zu Zahlen werden
    {
      const b = board([frame('zu', 0, { concealed: true })], structuredClone(LOCKED)), ed = person(b, 2, 'editor');
      assert.strictEqual(send(b, ed, ...come([{ op: 'upsert', el: card('k1', { x: 5000, layer: `l_fest${NUL}` }) }])).blocked, 'layerLock');
      assert.strictEqual(send(b, ed, { op: 'upsert', el: card('k2', { x: 5000, layer: `l_fest${NUL}` }) }).blocked, 'layerLock', 'auch ohne Bereinigung beim Eingang');
      assert.strictEqual(send(b, ed, ...come([{ op: 'upsert', el: card('k3', { x: `50${NUL}` }) }])).blocked, 'concealed');
      assert.deepStrictEqual([...b.elements.keys()], ['zu']);
    }
    // Gemeinsames Tippen: Ein unbrauchbares Zeichen wird abgelehnt statt still entfernt, ein ganzes Emoji aus zwei Schritten nicht
    {
      const b = board([{ id: 'n', type: 'sticky', x: 0, y: 0, w: 10, h: 10, z: 1, text: 'ab' }]), ed = person(b, 2, 'editor'), viewer = person(b, 3, 'viewer'), type = (opId, ops) => ({ op: 'ttext', id: 'n', field: 'text', base: b.opSeq, opId, ops });
      for (const [i, bad] of [NUL, HALF].entries()) send(b, ed, ...come([type(`s${i}`, [{ p: 1, i: bad }])]));
      assert.ok(b.elements.get('n').text === 'ab' && !viewer.res.got.length, 'die übrigen erfahren keinen Schritt, der nicht zum gespeicherten Text passt');
      send(b, ed, ...come([type('s9', [{ p: 1, i: '\ud83d' }, { p: 2, i: '\ude00' }])]));
      assert.strictEqual(b.elements.get('n').text, 'a😀b');
    }
    // Namen von Boards: ein Weg für alle, und was dort steht, lässt sich speichern
    {
      const b = board([]), ed = person(b, 2, 'editor'), odd = ` Plan${NUL}\n${TURN}A${HALF} `;
      send(b, ed, { op: 'rename', name: odd });
      assert.strictEqual(b.name, 'Plan A');
      for (const bad of [`${TURN}\u200b`, NUL, '', 5, null, { toString: 1 }, ['x']]) send(b, ed, { op: 'rename', name: bad });
      assert.strictEqual(b.name, 'Plan A', 'unlesbar: der bisherige bleibt');
      const { record } = activity, noted = [];
      activity.record = (id, actor, kind, el, more) => noted.push([kind, more?.label]);
      try {
        const viewer = person(b, 3, 'viewer');
        for (const same of [TURN, '', 'Plan A', ' Plan A\u200b']) send(b, ed, { op: 'rename', name: same });
        assert.ok(!noted.length && viewer.res.got.every((o) => o.name === 'Plan A') && viewer.res.got.length === 4, 'unverändert: kein Eintrag im Verlauf, der Browser erfährt den gültigen Namen');
        send(b, ed, { op: 'rename', name: 'Plan B' });
        assert.deepStrictEqual(noted, [['renamed', 'Plan B']]);
      } finally {
        activity.record = record;
      }
      for (const bad of ['', TURN, NUL]) await assert.rejects(boards.rename(b.id, bad), { status: 400 });
      await boards.rename(b.id, `${TURN}Neu${NUL}`);
      assert.strictEqual(b.name, 'Neu');
      send(b, ed, { op: 'rename', name: '😀'.repeat(300) });
      assert.strictEqual(b.name, '😀'.repeat(200), 'kein Zeichen zerteilt');
      const names = [];
      await boards.insert({ query: async (sql, args) => (/INTO boards/.test(sql) && names.push(args[1]), { rows: [], rowCount: 0 }) }, { name: odd, ownerId: 1 });
      await boards.insert({ query: async (sql, args) => (/INTO boards/.test(sql) && names.push(args[1]), { rows: [], rowCount: 0 }) }, { name: TURN, ownerId: 1 });
      assert.deepStrictEqual(names, ['Plan A', require('../lib/i18n').tr('Unbenanntes Board')]);
      // Namen aus älteren Ständen: Die Datenbank nimmt sie an, gesammelt wie einzeln
      const real = { tx: db.tx, query: db.query }, query = async (sql, args) => {
        if ((args || []).some((a) => typeof a === 'string' && a.includes(NUL))) throw Object.assign(new Error('invalid byte sequence'), { code: '22021' });
        return { rows: [], rowCount: 0 };
      };
      for (const together of [true, false]) {
        Object.assign(db, { query, tx: async (fn) => (together ? fn({ query }) : Promise.reject(Object.assign(new Error('nein'), { code: '22021' }))) });
        Object.assign(b, { name: `Alt${NUL}`, metaDirty: true, seq: b.seq + 1 });
        await boards.flushBoard(b.id);
        assert.ok(b.savedSeq === b.seq && !b.saveFailed && !b.metaDirty, together ? 'gesammelt' : 'einzeln');
      }
      Object.assign(db, real);
      b.timer = 1;
    }
    // Teams und Ordner
    {
      const teams = require('../lib/teams'), sqls = [], real = db.one;
      db.one = async () => ({ role: 'admin' }); // Team und Mitgliedschaft
      const query = db.query;
      db.query = async (sql, args) => (/UPDATE teams SET name/.test(sql) && sqls.push(args), { rows: [], rowCount: 1 });
      await teams.rename('5', { id: '2', role: 'user' }, `Ver\n${TURN}trieb${NUL}`);
      assert.strictEqual(sqls.at(-1)[1], 'Ver trieb');
      for (const bad of [TURN, { toString: 1 }, ['x']]) await assert.rejects(teams.rename('5', { id: '2', role: 'user' }, bad), { status: 400 });
      Object.assign(db, { one: real, query });
    }
    // Nimmt die Datenbank einen Wert nicht an, liegt es an der Anfrage und nicht am Server
    {
      const settings = require('../lib/settings'), api = require('../lib/routes/api-v1'), real = { one: db.one, get: settings.get };
      const server = require('http').createServer((req, res) => api.handle(req, res, new URL(req.url, 'http://localhost')));
      await new Promise((r) => server.listen(0, '127.0.0.1', r));
      settings.get = async () => ({ ...settings.DEFAULTS, api: { ...settings.DEFAULTS.api, enabled: true } });
      const status = async (code) => {
        db.one = async () => Promise.reject(Object.assign(new Error('Versuch'), { code }));
        const r = await fetch(`http://127.0.0.1:${server.address().port}/api/v1/boards`, { headers: { Authorization: `Bearer vbp_${'x'.repeat(43)}` } });
        return [r.status, (await r.json()).error.code];
      };
      for (const code of ['22021', '22P02', '22003', '22P05']) assert.deepStrictEqual(await status(code), [400, 'invalid_request'], code);
      assert.deepStrictEqual(await status('42601'), [500, 'internal'], 'andere Fehler bleiben Fehler');
      Object.assign(settings, { get: real.get });
      db.one = real.one;
      server.close();
    }
    // Jedes Feld mit jedem falschen Typ: nichts wirft, und was davor im Paket stand, ist verteilt und gespeichert
    {
      const { COPIED, WITHHELD } = require('../lib/public-content');
      const wrong = [{ toString: 1, valueOf: 1 }, ['x', { toString: 1 }], 7, null, true, { a: { b: [{ toString: 1 }] } }, [[{ toString: 1, valueOf: 1 }]]];
      const whole = { from: { x: 0, y: 0 }, to: { x: 50, y: 50 }, char: '👍', cells: [['a', 'b']], text: 'T', title: 'T', thread: [{ text: 'T' }] };
      const b = board([]), ed = person(b, 2, 'editor'), viewer = person(b, 3, 'viewer');
      let tried = 0;
      for (const type of [...Object.keys(COPIED), 'comment']) {
        for (const k of new Set([...(COPIED[type] || []), ...WITHHELD, 'neuesFeld', 'cf_abcd'])) {
          for (const v of wrong) {
            const el = { id: `x${++tried}`, type, x: 0, y: 0, w: 100, h: 100, z: 1, ...whole, [k]: v };
            const clean = sanitizeElement(el);
            assert.ok(clean, `${type}.${k}`);
            activity.labelOf(clean);
            b.elements.set('weg', card('weg'));
            viewer.res.got = [];
            send(b, ed, { op: 'delete', id: 'weg' }, { op: 'upsert', el }, { op: 'patch', id: el.id, set: { [k]: v } });
            assert.ok(viewer.res.got.some((o) => o.op === 'delete' && o.id === 'weg'), `${type}.${k}: das Löschen davor kommt an`);
            b.elements.delete(el.id);
            b.dirty.clear();
          }
        }
      }
      console.log(`${tried} Felder mit falschem Typ`);
      // Dasselbe für alle übrigen Operationen
      const STATE = { rename: ['name'], timer: ['timer'], voting: ['voting'], privateMode: ['active', 'anonymous'], estimation: ['action', 'elId', 'deck', 'queue'], moderation: ['active', 'addFacilitator', 'removeFacilitator', 'editLock'],
        retro: ['action', 'steps', 'opts', 'step'], discussion: ['action', 'topics', 'byVotes', 'minutes', 'index', 'from'], poll: ['action', 'kind', 'question', 'options', 'items', 'x', 'y', 'low', 'min'], picker: ['action', 'names'], presentation: ['action', 'slide', 'to'],
        startView: ['startView'], background: ['background'], cardFields: ['action', 'id', 'name', 'item', 'field'], layers: ['action', 'id', 'name', 'item'], commentLabels: ['action', 'id', 'name'], breakout: ['action', 'groups', 'minutes'], spotlight: ['spotlight'],
        incognito: ['active', 'minutes'], scales: ['action', 'id'], clearReactions: ['ids'], reveal: ['ids'], tpatch: ['id', 'cells', 'styles', 'defs', 'props', 'was', 'opId'], tstruct: ['id', 'action', 'at', 'count', 'size', 'gone'], ttext: ['id', 'ops', 'base', 'fmt'], tsync: ['id', 'cell', 'base'], cardText: ['id', 'from', 'to', 'opId'] };
      const good = { action: 'start', elId: 'k', id: 't', topics: [{ id: 'k' }], names: ['A', 'B'], kind: 'custom', options: ['A', 'B'], active: true, field: 'text', opId: 'o', base: 1, cells: [[0, 0, 'x']] };
      for (const [op, keys] of Object.entries(STATE)) {
        for (const k of keys) {
          for (const v of [...wrong, ...wrong.map((x) => ({ duration: x, x, y: x, w: x, h: x, id: x, title: x, name: x, active: x, votesPerUser: x, rowH: x, colW: x })), ...wrong.map((x) => [x])]) {
            const c = board([card('k'), card('weg'), { id: 't', type: 'table', x: 0, y: 0, w: 100, h: 100, z: 1, rows: 2, cols: 2, cells: [['a', 'b'], ['c', 'd']] }]), boss = person(c, 1, 'owner'), other = person(c, 3, 'viewer');
            send(c, boss, { op: 'delete', id: 'weg' }, { ...good, op, [k]: v }, { op: 'patch', id: 'k', set: { title: 'danach' } });
            assert.ok(other.res.got.some((o) => o.op === 'delete' && o.id === 'weg') && c.elements.get('k').title === 'danach', `${op}.${k}`);
            for (const t of [c.session, c.name]) JSON.stringify(t);
            boards.cache.delete(c.id);
            boards.rooms.delete(c.id);
          }
        }
      }
    }
    assert.deepStrictEqual(failedOps.take(), [], 'kein falscher Typ bringt eine Operation zum Scheitern');
    // Scheitert eine Operation trotzdem mittendrin: Das übrige Paket gilt, alle haben denselben Stand
    {
      const b = board([card('a'), card('weg'), card('k')]), ed = person(b, 2, 'editor'), viewer = person(b, 3, 'viewer'), record = activity.record;
      b.owners.set('k', '9');
      activity.record = (id, actor, kind, el) => {
        if (el?.id === 'a' || (el?.id === 'k' && kind === 'deleted') || kind === 'renamed') throw new TypeError('Versuch');
      };
      let reply;
      try {
        reply = send(b, ed, { op: 'delete', id: 'weg' }, { op: 'patch', id: 'a', set: { title: 'neu' } }, { op: 'delete', id: 'k' }, { op: 'rename', name: 'Anders' }, { op: 'upsert', el: card('z') });
      } finally {
        activity.record = record;
      }
      assert.ok(failedOps.take().length === 1 && reply.blocked === 'failed', 'ein Eintrag im Protokoll, und die Person erfährt davon');
      assert.deepStrictEqual([...b.elements.keys()], ['a', 'z']);
      const got = viewer.res.got, last = (id) => got.filter((o) => (o.el?.id || o.id) === id).at(-1);
      assert.ok(last('weg').op === 'delete' && last('k').op === 'delete' && last('z').op === 'upsert' && last('a').el.title === 'neu', JSON.stringify(got));
      assert.ok(got.some((o) => o.op === 'rename' && o.name === 'Anders'), 'Name');
      assert.ok(b.dirty.has('a') && b.dirty.has('z') && b.deleted.has('k') && b.metaDirty && reply.seq === b.opSeq);
      assert.ok(reply.revert.some((o) => o.el?.id === 'a' && o.el.title === 'neu') && reply.revert.some((o) => o.op === 'delete' && o.id === 'k'), 'der Absender erfährt den gültigen Stand');
    }
  }

  /* ---- Besprechung: Titel und Stimmen stammen vom Board; Texte ohne unsichtbare Zeichen ---- */
  {
    const votes = { c1: { 2: 2, 3: 1 }, c2: { 2: 1 } }, b = board([card('c1', { title: 'Eins\u202e' }), card('c2', { priv: '9' }), card('c3')], { voting: { active: false, startedAt: 1, votes } }), ed = person(b, 2, 'editor');
    const start = () => (send(b, ed, { op: 'discussion', action: 'start', topics: [{ id: 'c2', title: 'Falsch', votes: 999 }, { id: 'c1', title: 'Falsch', votes: 999 }, { id: 'c3', votes: 5 }, { id: 'fehlt', title: 'x' }] }), b.session.discussion.topics);
    assert.deepStrictEqual(start(), [{ id: 'c2', title: '', votes: 1 }, { id: 'c1', title: 'Eins', votes: 3 }, { id: 'c3', title: 'c3', votes: 0 }]);
    Object.assign(b.session.voting, { kind: 'approval', votes: { c1: { 2: -1, 3: -1 }, c2: { 2: 1, 3: 1 } } });
    assert.deepStrictEqual(start().map((t) => t.votes), [2, 0, 0], 'überwiegend abgelehnt: nie unter null');
    b.session.voting.active = true;
    assert.deepStrictEqual(start().map((t) => t.votes), [0, 0, 0], 'laufende Abstimmung bleibt geheim');
    send(b, ed, { op: 'poll', action: 'start', kind: 'custom', question: 'Wa\u202es\n?', options: ['A\u200b', 7, '\u202e', { toString: 1 }] });
    assert.deepStrictEqual([b.session.poll.question, b.session.poll.options], ['Was ?', ['A', '7']]);
    send(b, ed, { op: 'poll', action: 'start', kind: 'health', items: ['Tempo\u202e'] });
    const { id } = b.session.poll.items[0];
    require('../lib/retro').vote(b, { value: { [id]: 2 } }, { id: 3 }, () => {});
    assert.deepStrictEqual([b.session.poll.items[0].label, b.session.poll.votes['3']], ['Tempo', { [id]: '2' }]);
    send(b, ed, { op: 'picker', action: 'spin', names: ['An\u202ena', 'Anna', 'Ben'] });
    assert.deepStrictEqual(b.session.picker.names, ['Anna', 'Ben']);
    for (const [count, kept] of [[60, 60], [501, 500]]) {
      send(b, ed, { op: 'picker', action: 'order', names: Array.from({ length: count }, (_, i) => 'Person ' + i) });
      assert.deepStrictEqual([b.session.picker.names.length, b.session.picker.order.length], [kept, kept]);
    }
  }

  /* ---- Retro: Der Server beginnt das verdeckte Sammeln und ordnet die Themen ---- */
  {
    const note = (id) => ({ id, type: 'sticky', x: 0, y: 0, w: 100, h: 100, z: 1, text: id });
    // Auch ein Browser, der nur den Start schickt: Schon der erste fremde Beitrag danach ist verdeckt und ohne Namen
    for (const [opts, anonymous] of [[{}, true], [{ anonymous: false }, false]]) {
      const b = board([]), lead = person(b, 2, 'editor'), mate = person(b, 3, 'editor');
      send(b, lead, { op: 'retro', action: 'start', steps: ['collect', 'reveal'], opts });
      assert.ok(b.session.privateMode?.active && b.session.privateMode.anonymous === anonymous && b.session.privateMode.byId === '2', 'privater Modus läuft mit dem Start');
      assert.deepStrictEqual(mate.res.got.map((o) => o.op).sort(), ['privateMode', 'retro'], 'beides kommt zusammen an');
      send(b, mate, { op: 'upsert', el: note('n') });
      const n = b.elements.get('n');
      assert.ok(n.priv === '3' && !!n.anon === anonymous && (!anonymous || !n.author), JSON.stringify(n));
      // Ältere Browser schicken den Modus danach selbst
      assert.ok(!send(b, lead, { op: 'privateMode', active: true, anonymous }).blocked && b.session.privateMode.active && b.elements.get('n').priv === '3');
    }
    // Läuft er schon, bleibt er; mit anderem erstem Schritt oder abgelehntem Start beginnt nichts
    {
      const running = { active: true, by: 'P2', byId: '2', startedAt: 1, anonymous: true }, b = board([], { privateMode: running }), lead = person(b, 2, 'editor'), other = person(b, 3, 'editor');
      send(b, lead, { op: 'retro', action: 'start', steps: ['collect'], opts: {} });
      assert.strictEqual(b.session.privateMode, running);
      b.session.privateMode = null;
      assert.strictEqual(send(b, other, { op: 'retro', action: 'start', steps: ['collect'], opts: {} }).blocked, 'retroLead');
      send(b, lead, { op: 'retro', action: 'start', steps: ['checkin', 'collect'], opts: {} });
      assert.strictEqual(b.session.privateMode, null);
    }
    // „Anonym“ gewählt, aber es läuft ein privater Modus mit Namen, den nur andere umstellen dürfen: Das Sammeln beginnt nicht, auch nicht als späterer Schritt
    {
      const named = { active: true, by: 'P3', byId: '3', startedAt: 1, anonymous: false }, old = { duration: 1000, running: false, remaining: 5 };
      const more = [{ op: 'privateMode', active: true, anonymous: true }, { op: 'timer', timer: { duration: 420000, running: true, endsAt: Date.now() + 420000 } }];
      const start = (steps, opts = {}) => ({ op: 'retro', action: 'start', steps, opts });
      const b = board([], { privateMode: named, timer: old }), lead = person(b, 2, 'editor'), owner = person(b, 1, 'owner');
      person(b, 3, 'editor');
      const res = send(b, lead, start(['collect', 'reveal']), ...more);
      assert.ok(res.blocked === 'notAnonymous' && !b.session.retro && b.session.privateMode === named && b.session.timer === old, 'Start: ' + JSON.stringify([res.blocked, b.session]));
      send(b, lead, start(['checkin', 'collect']));
      assert.ok(send(b, lead, { op: 'retro', action: 'step', step: 1 }, ...more).blocked === 'notAnonymous' && b.session.retro.step === 0 && b.session.timer === old, 'späterer Schritt');
      send(b, lead, { op: 'retro', action: 'stop' });
      // Mit Namen gewollt: geht. Wer das Board leitet, stellt den Modus um.
      assert.ok(!send(b, lead, start(['collect'], { anonymous: false })).blocked && b.session.retro.active && b.session.privateMode === named);
      const { startedAt } = b.session.retro;
      send(b, lead, { op: 'retro', action: 'stop' });
      assert.deepStrictEqual(b.session.retro, { active: false, startedAt }, 'der Beginn bleibt, Namen nicht');
      assert.ok(!send(b, owner, start(['collect'])).blocked && b.session.privateMode.anonymous === true);
    }
    // Abgelehnter Start: Was der Browser im selben Paket dazu schickt, gilt auch nicht. In einem eigenen Paket bleibt es erlaubt.
    for (const incognito of [true, false]) {
      const old = { duration: 1000, running: false, remaining: 5 }, retro = { active: true, steps: ['collect', 'vote'], step: 0, opts: {}, byId: '3', by: 'P3', startedAt: 1 };
      const b = board([card('c1')], { timer: old, ...(incognito ? { incognito: { active: true, byId: '3', by: 'P3', startedAt: Date.now(), endsAt: Date.now() + 3600000 } } : { retro }) }), who = person(b, 2, 'editor');
      person(b, 3, 'editor');
      const timer = { op: 'timer', timer: { duration: 420000, running: true, endsAt: Date.now() + 420000, remaining: 420000 } };
      const res = send(b, who, { op: 'retro', action: 'start', steps: ['vote'], opts: {} }, { op: 'voting', voting: { active: true, votesPerUser: 3, votes: {}, startedAt: 7 } }, timer);
      assert.ok(res.blocked === (incognito ? 'incognito' : 'retroLead') && !b.session.voting && b.session.timer === old, 'Folgeschritte: ' + JSON.stringify([res.blocked, b.session]));
      assert.ok(['retro', 'voting', 'timer'].every((k) => res.session.some((o) => o.op === k)), 'der Browser bekommt den gültigen Stand zurück');
      assert.ok(!send(b, who, timer).blocked && b.session.timer.running, 'unabhängig davon geht es');
    }
    // Start und erster Schritt in einem Paket: Die Leitung darf eine fremde Abstimmung beenden, wie bei jedem Wechsel
    {
      const vote = { active: true, startedAt: 5, byId: '3', by: 'P3', votesPerUser: 3, votes: {} }, b = board([card('c1')], { voting: vote }), lead = person(b, 2, 'editor');
      const other = person(b, 3, 'editor'), third = person(b, 4, 'editor');
      assert.ok(!send(b, lead, { op: 'retro', action: 'start', steps: ['checkin'], opts: {} }, { op: 'voting', voting: { ...vote, active: false } }).blocked && !b.session.voting.active);
      // Zurück zum Abstimmen: Die Leitung öffnet sie auch wieder, sonst niemand; nach der Retro auch sie nicht mehr
      assert.strictEqual(send(b, third, { op: 'voting', voting: { ...vote, active: true } }).blocked, 'voting');
      assert.ok(!send(b, lead, { op: 'voting', voting: { ...vote, active: true } }).blocked && b.session.voting.active && b.session.voting.byId === '3');
      send(b, other, { op: 'voting', voting: { ...vote, active: false } });
      send(b, lead, { op: 'retro', action: 'stop' });
      assert.strictEqual(send(b, lead, { op: 'voting', voting: { ...vote, active: true } }).blocked, 'voting');
    }
    // Besprechen: Der Browser der Leitung kennt nur eigene Stimmen und ordnet darum nichts
    const vote = { active: true, startedAt: 5, byId: '2', by: 'P2', votesPerUser: 3, target: 'topics', votes: { t2: { 3: 2 }, t1: { 2: 1 } } };
    const topic = (id, o = {}) => ({ ...frame(id, 0), kind: 'topic', title: id, ...o });
    const b = board([topic('t1'), topic('t2'), topic('t3'), { ...frame('huelle', 5000), concealed: true }, topic('zu', { x: 5000 }), frame('kein', 0), card('c1')], { voting: vote, timer: { duration: 1000, running: false, remaining: 5, music: true } }), lead = person(b, 2, 'editor');
    const start = { op: 'discussion', action: 'start', byVotes: true, minutes: 5 };
    send(b, lead, { op: 'voting', voting: { ...vote, votes: { t1: { 2: 1 } }, active: false } }, start);
    assert.deepStrictEqual(b.session.discussion.topics.map((t) => [t.id, t.votes]), [['t2', 2], ['t1', 1], ['t3', 0]], 'nach allen Stimmen, auch Themen ohne');
    const { timer } = b.session;
    assert.ok(timer.duration === 300000 && timer.running && timer.music && timer.endsAt > Date.now(), 'der Timer läuft mit');
    // Ohne Themengruppen: die bewerteten Beiträge, Verborgenes und fremde private nie
    const c = board([card('c1'), card('c2'), card('c3', { priv: '3' }), { ...frame('f', 5000), concealed: true }, card('c4', { x: 5010, y: 10 })],
      { voting: { ...vote, target: undefined, active: false, votes: { c1: { 3: 1 }, c2: { 3: 1, 2: 1 }, c3: { 3: 3 }, c4: { 3: 3 }, weg: { 3: 3 } } } }), ed = person(c, 2, 'editor');
    send(c, ed, start);
    assert.deepStrictEqual(c.session.discussion.topics.map((t) => t.id), ['c2', 'c1']);
    // Geschlossen und wieder geöffnet: gleiche Stelle, Erledigtes bleibt abgehakt. Eine neue Retro beginnt von vorn.
    const talk = (action, o) => send(b, lead, { op: 'discussion', action, ...o }), at = () => [b.session.discussion.index, b.session.discussion.done.join()];
    talk('stop');
    send(b, lead, { op: 'retro', action: 'start', steps: ['vote', 'discuss', 'actions'] }, { op: 'retro', action: 'step', step: 1 }, start);
    assert.deepStrictEqual(at(), [0, '']);
    talk('goto', { index: 1, markDone: true });
    talk('stop');
    assert.ok(!b.session.discussion && b.session.retro.talk.at === 't1');
    send(b, lead, start);
    assert.deepStrictEqual(at(), [1, 't2'], 'weiter beim zweiten Thema');
    send(b, lead, { op: 'retro', action: 'step', step: 2 }, { op: 'discussion', action: 'stop' });
    send(b, lead, { op: 'delete', id: 't1' }, { op: 'retro', action: 'step', step: 1 }, start);
    assert.deepStrictEqual(at(), [1, 't2'], 'Thema gelöscht: das nächste offene');
    // Die Besprechung bleibt offen, eine neue Retro beginnt und schließt sie erst dann: Deren Stand gilt nicht
    b.session.discussion.startedAt -= 1000;
    send(b, lead, { op: 'retro', action: 'stop' }, { op: 'retro', action: 'start', steps: ['vote', 'discuss'] }, { op: 'discussion', action: 'stop' });
    assert.ok(b.session.retro.active && !b.session.retro.talk);
    send(b, lead, { op: 'retro', action: 'step', step: 1 }, start);
    assert.deepStrictEqual(at(), [0, ''], 'neue Retro nach offener Besprechung');
    talk('stop');
    // Nachzügler ändern die Reihenfolge: weiter beim offenen Thema mit den meisten Stimmen. Ein zweiter Klick hakt nicht auch das nächste ab.
    {
      const late = board(['a', 'b', 'c'].map((id, i) => frame(id, i * 1000)), { voting: { ...vote, active: false, votes: { a: { 3: 3 }, b: { 3: 2 }, c: { 3: 1 } } } }), who = person(late, 3, 'owner');
      const go = (o) => send(late, who, { op: 'discussion', ...o }), now = () => [late.session.discussion.topics[late.session.discussion.index].id, late.session.discussion.done.join()];
      send(late, who, { op: 'retro', action: 'start', steps: ['vote', 'discuss'] }, { op: 'retro', action: 'step', step: 1 }, start);
      assert.deepStrictEqual(now(), ['a', '']);
      go({ action: 'stop' });
      late.session.voting.votes = { a: { 3: 1 }, b: { 3: 2 }, c: { 3: 3 } };
      send(late, who, start);
      assert.deepStrictEqual(now(), ['c', ''], 'neue Reihenfolge: von vorn');
      const next = { action: 'goto', index: 1, markDone: true, from: 'c' };
      go(next);
      go(next);
      assert.deepStrictEqual(now(), ['b', 'c'], 'der zweite Klick gilt nicht');
      go({ action: 'goto', index: 2, markDone: true, from: 'b' });
      assert.deepStrictEqual(now(), ['a', 'c,b']);
    }
    send(b, lead, { op: 'retro', action: 'stop' }, { op: 'retro', action: 'start', steps: ['discuss'] }, start);
    assert.deepStrictEqual(at(), [0, ''], 'neue Retro');
    // Bewertung zum Abschluss: Wer die Retro beendet, löst sie auf. Ohne Stimmen bleibt sie offen.
    const real = db.query, saved = [];
    db.query = async (sql, args) => (/INSERT INTO board_polls/.test(sql) && saved.push(args), { rows: [] });
    const roti = { op: 'poll', action: 'start', kind: 'roti', question: 'Wert?' };
    send(b, lead, roti, { op: 'retro', action: 'stop' });
    assert.ok(!b.session.poll.closed && !saved.length, 'ohne Stimmen');
    send(b, lead, { op: 'retro', action: 'start', steps: ['close'] }, roti);
    b.session.poll.votes = { 3: '4' };
    send(b, lead, { op: 'retro', action: 'stop' });
    assert.ok(b.session.poll.closed && b.session.poll.participants === 1 && saved.length === 1 && saved[0][1] === 'roti' && !b.session.retro.active, 'aufgelöst und gespeichert');
    db.query = real;
    // Schätzrunde: Ein zweiter Klick meint die Karte, die er vor sich hatte
    const e = board(['k1', 'k2', 'k3'].map((id) => card(id))), one = person(e, 2, 'editor'), two = person(e, 3, 'editor'), est = () => e.session.estimation;
    send(e, one, { op: 'estimation', action: 'start', elId: 'k1', queue: ['k2', 'k3'] });
    const round = est().id;
    send(e, one, { op: 'estimation', action: 'next', round });
    for (const action of ['next', 'reveal', 'reset', 'close']) send(e, two, { op: 'estimation', action, round });
    assert.ok(est().elId === 'k2' && est().queue.join() === 'k3' && !est().revealed && est().id > round, 'zweites „Nächste Karte“ zur alten Karte');
    send(e, two, { op: 'estimation', action: 'next', round: est().id });
    send(e, two, { op: 'estimation', action: 'reveal' }); // Browser vor 4.56.6 nennen keine Karte
    assert.ok(est().elId === 'k3' && est().revealed);
    // Aus einer Karte wird etwas anderes: Sie verlässt die Runde wie eine gelöschte
    send(e, two, { op: 'estimation', action: 'start', elId: 'k1', queue: ['k2', 'k3'] });
    const turn = (id) => send(e, two, { op: 'upsert', el: { id, type: 'sticky', x: 0, y: 0, w: 200, h: 200, z: 1, fill: '#fff9b1', text: id } });
    turn('k2');
    assert.ok(est().elId === 'k1' && est().queue.join() === 'k3', 'aus der Warteschlange');
    turn('k1');
    assert.ok(est().elId === 'k3' && !est().queue.length, 'weiter mit der nächsten');
    turn('k3');
    assert.strictEqual(est(), null, 'keine Karte mehr: Ende der Runde');
    // Nichts zu besprechen: Die Person erfährt es, und kein Timer läuft
    const d = board([card('c1')]), who = person(d, 2, 'editor');
    assert.ok(send(d, who, start).blocked === 'noTopics' && !d.session.discussion && !d.session.timer);
  }

  /* ---- Eingaben ziehen in eine Karte um: gleichzeitige bleiben alle, wiederholte zählen einmal ---- */
  {
    const b = board([card('k', { title: 'Einkauf' }), card('zu', { title: 'fest', modLock: true }), { id: 'n', type: 'sticky', x: 0, y: 0, w: 10, h: 10, z: 1, text: 'Notiz' }]);
    const one = person(b, 2, 'editor'), two = person(b, 3, 'editor'), guest = person(b, 4, 'contributor'), k = () => b.elements.get('k');
    const move = (who, id, from, to, opId) => send(b, who, { op: 'cardText', id, from, to, opId });
    move(one, 'k', 'Einkauf', 'Einkauf AAAA', 'a');
    move(two, 'k', 'Einkauf', 'Einkauf BBBB\nZeile', 'b');
    move(one, 'k', 'Einkauf', 'Einkauf AAAA', 'a');
    const all = `${k().title}\n${k().description}`;
    assert.ok(['AAAA', 'BBBB', 'Zeile'].every((t) => all.split(t).length === 2), all);
    // Wer umwandelt, kannte die letzte Eingabe noch nicht: Der Server ergänzt sie aus der Notiz und sagt es auch der Person
    const turn = (text, turned, title, description = '', how = 'patch') => {
      send(b, two, { op: 'upsert', el: { id: 'w', type: 'sticky', x: 0, y: 0, w: 10, h: 10, z: 1, text } });
      one.res.got = [];
      const set = { type: 'card', title, description };
      send(b, one, how === 'patch' ? { op: 'patch', id: 'w', set, unset: ['text'], turned } : { op: 'upsert', el: { id: 'w', x: 0, y: 0, w: 10, h: 10, z: 1, ...set }, turned });
      const { title: t, description: d, turned: rest } = b.elements.get('w');
      assert.strictEqual(rest, undefined);
      return [t, d, one.res.got.some((o) => o.op === 'upsert' && o.el.id === 'w')];
    };
    for (const how of ['patch', 'upsert']) {
      assert.deepStrictEqual(turn('Einkauf haben heute\nMilch', 'Einkauf', 'Einkauf', '', how), ['Einkauf haben heute', 'Milch', true], how);
      assert.deepStrictEqual(turn('Einkauf heute', 'Einkauf', 'Einkauf', 'Schon ergänzt', how), ['Einkauf heute', 'Schon ergänzt', true], 'eigene Beschreibung bleibt');
      assert.deepStrictEqual(turn('Einkauf', 'Einkauf', 'Einkauf neu', '', how), ['Einkauf neu', '', false], 'nichts Neues: wie gesendet');
      assert.deepStrictEqual(turn('Einkauf heute', 'Einkauf', 'Einkauf heute', '', how), ['Einkauf heute', '', false], 'schon enthalten');
    }
    // Vor dem Senden zurückgenommen, oder von der Karte zur Notiz: Auch dann fehlt nichts
    const back = (from, turned, text, runs) => {
      send(b, two, { op: 'upsert', el: { id: 'w', x: 0, y: 0, w: 10, h: 10, z: 1, ...from } });
      one.res.got = [];
      send(b, one, { op: 'patch', id: 'w', set: { type: 'sticky', text, ...(runs ? { runs } : {}) }, unset: ['title', 'description'], turned });
      const el = b.elements.get('w');
      assert.ok(el.type === 'sticky' && !('title' in el) && !('turned' in el));
      return [el.text, one.res.got.some((o) => o.op === 'upsert' && o.el.id === 'w'), ...(el.runs ? [el.runs] : [])];
    };
    const note = (text, runs) => ({ type: 'sticky', text, ...(runs ? { runs } : {}) }), bold = (s, e) => [{ s, e, b: true }];
    assert.deepStrictEqual(back(note('Einkauf heute'), 'Einkauf', 'Einkauf'), ['Einkauf heute', true], 'zurückgenommen');
    assert.deepStrictEqual(back(note('Einkauf heute'), 'Einkauf', 'Einkauf neu').slice(0, 1), ['Einkauf heute neu'], 'zurückgenommen und selbst geschrieben');
    assert.deepStrictEqual(back(note('Einkauf'), 'Einkauf', 'Einkauf neu'), ['Einkauf neu', false], 'nichts Neues');
    assert.deepStrictEqual(back(note('Einkauf neu'), 'Einkauf', 'Einkauf neu'), ['Einkauf neu', false], 'wiederholt gesendet');
    assert.deepStrictEqual(back({ type: 'card', title: 'Einkauf heute', description: 'Milch' }, 'Einkauf', 'Einkauf'), ['Einkauf heute\nMilch', true], 'aus der Karte');
    assert.deepStrictEqual(back({ type: 'card', title: 'Einkauf', description: '' }, ' Einkauf ', ' Einkauf '), [' Einkauf ', false], 'Leerraum am Rand ist nichts Neues');
    const [said, , runs] = back(note('Der Einkauf heute', bold(4, 11)), 'Einkauf', 'Einkauf', bold(0, 7));
    assert.ok(said === 'Der Einkauf heute' && runs.length === 1 && runs[0].s === 4 && runs[0].e === 11, 'die Formatierung bleibt am Wort');
    // Notiz wird Frame: Der Name nennt auch, was beim Umwandeln noch fehlte
    const framed = (text, turned, title) => {
      send(b, two, { op: 'upsert', el: { id: 'w', x: 0, y: 0, w: 10, h: 10, z: 1, type: 'sticky', text } });
      send(b, one, { op: 'patch', id: 'w', set: { type: 'frame', title }, unset: ['text'], turned });
      return b.elements.get('w').title;
    };
    assert.deepStrictEqual([framed('Einkauf\nheute', 'Einkauf', 'Einkauf'), framed('Einkauf heute', 'Einkauf', 'Mein Einkauf'), framed('Neu', '', 'Frame 3'), framed('Neu', '', 'Planung'), framed('Zweite und mehr', 'Zweite', 'Zweite und'), framed('Einkauf', 'Einkauf', 'Anders'), framed('', '', 'Frame 3')],
      ['Einkauf heute', 'Mein Einkauf heute', 'Neu', 'Planung Neu', 'Zweite und mehr', 'Anders', 'Frame 3'], 'Name des Frames');
    // Löschen macht ältere Stände nur für die Texte dieses Elements unbekannt
    {
      const { TextLog, docKey } = require('../lib/text-log');
      const log = new TextLog(5), of = (id, cell) => (cell ? docKey(id, null, cell) : docKey(id, 'text'));
      log.drop('x', 10);
      log.moveCells('t', 11, () => null);
      assert.deepStrictEqual([['a'], ['x'], ['t', [0, 0]], ['t'], ['a', [0, 0]]].map((k) => log.known(of(...k), 7)), [true, false, false, true, true]);
      log.add(of('x'), [{ p: 0, i: 'neu' }], 12);
      assert.ok(!log.known(of('x'), 9) && log.known(of('x'), 10) && log.known(of('t', [0, 0]), 11));
      for (let i = 0; i < 2100; i++) log.drop(`g${i}`, 20 + i);
      assert.ok(log.gone.size === 2000 && !log.known(of('a'), 7) && log.known(of('a'), 1000), 'begrenzt, und nur sehr alte Stände entfallen');
      // Umgezogene Zellen: Der alte Stand gilt nicht mehr, aber was schon ausgeführt ist, bleibt bekannt
      log.add(of('t', [0, 0]), [{ p: 0, i: 'x' }], 3000, 'k1', '1');
      log.add(of('t', [1, 0]), [{ p: 0, i: 'y' }], 3001, 'k2', '1');
      log.moveCells('t', 3002, (r, c) => (r ? [r + 1, c] : null));
      assert.deepStrictEqual([log.seen(of('t', [2, 0]), 'k2', '1'), log.seen(of('t', [1, 0]), 'k2', '1'), log.seen(of('t', [0, 0]), 'k1', '1'), log.known(of('t', [2, 0]), 3001), log.known(of('t', [2, 0]), 3002)], [true, false, false, false, true]);
    }
    const T = require('../public/js/text-ops.js');
    for (const [from, to, title, want] of [
      ['Zweite', 'Xabc Zweite', 'Xa Zweite', 'Xabc Zweite'], ['', 'Neu', 'Planung Neu', 'Planung Neu'], ['', 'Neu', 'Neuland', 'Neuland Neu'], ['Zweite', 'Neu Zweite', 'Neu Zweite Plan', 'Neu Zweite Plan'],
      ['Zweite Plan', 'Zweite', 'Zweite Plan', 'Zweite'], ['Plan', 'Plan', 'x'.repeat(300), 'x'.repeat(300)], ['', 'Neu', '', 'Neu'], ['', 'Neues', 'Neu', 'Neues'],
    ]) assert.strictEqual(T.typedTitle(from, to, title), want, `${from} → ${to} bei ${title}`);
    // Eigener Text ohne Angabe zur Formatierung: Die gespeicherte bleibt
    send(b, two, { op: 'upsert', el: { id: 'w', x: 0, y: 0, w: 10, h: 10, z: 1, type: 'sticky', text: 'Einkauf heute', runs: bold(8, 13) } });
    send(b, one, { op: 'patch', id: 'w', set: { text: 'Mein Einkauf' }, turned: 'Einkauf' });
    assert.deepStrictEqual([b.elements.get('w').text, b.elements.get('w').runs], ['Mein Einkauf heute', bold(13, 18)], 'fremdes Fett, das der Absender nicht kannte');
    // Danach kommt bei beiden nur dazu, was der Server nicht kannte. Gleiche Anfänge und Enden bleiben ganz.
    for (const [i, [x, y]] of [['heute', 'haben'], ['Milch', 'auch'], ['und Brot', 'und Butter']].entries()) {
      turn('Einkauf für alle', 'Einkauf', 'Einkauf');
      move(one, 'w', 'Einkauf für alle', `Einkauf für alle ${x}`, `x${i}`);
      move(two, 'w', 'Einkauf für alle', `Einkauf für alle ${y}`, `y${i}`);
      assert.strictEqual(b.elements.get('w').title, `Einkauf für alle ${y} ${x}`);
    }
    send(b, one, { op: 'patch', id: 'k', set: { title: 'Einkauf', description: '' } });
    move(one, 'k', 'Einkauf', 'Einkauf ' + 'x'.repeat(6000), 'l');
    assert.ok(k().title.length === 5000 && k().title.length + k().description.length === 6008, 'zu lange erste Zeile: Der Rest steht in der Beschreibung');
    send(b, one, { op: 'patch', id: 'k', set: { title: { toString: 1 } } }, { op: 'cardText', id: 'k', from: '', to: 'x', opId: 'm' });
    const before = JSON.stringify([...b.elements]);
    for (const [who, id, from, why] of [[guest, 'k', 'Einkauf', 'nur eigene Notizen'], [one, 'zu', 'fest', 'gesperrt'], [one, 'n', 'Notiz', 'keine Karte'], [one, 'gibtesnicht', '', 'unbekannt']]) {
      move(who, id, from, `${from}!`, 'x' + id);
      assert.strictEqual(JSON.stringify([...b.elements]), before, why);
    }
  }

  /* ---- Vorlagen: ohne Angaben zu Personen und Verweise auf das Herkunfts-Board, Dokumente mit Inhalt ---- */
  {
    const templates = require('../lib/templates'), { WITHHELD } = require('../lib/public-content'), real = { tx: db.tx }, saved = [];
    db.tx = async (fn) => fn({ query: async (sql, args) => (/INSERT INTO user_templates/.test(sql) && saved.push(JSON.parse(args[5])), { rows: [{ id: 1, n: 0 }] }) });
    const REF = 'r'.repeat(24), more = { author: 'Anna', assignee: 'Bea', assigneeId: '5', stage: 'review', modLock: true, fileRef: 'dateikennung', syncRef: REF };
    await templates.create({ id: '2', role: 'user' }, { name: 'V', elements: [
      { ...card('a'), ...more }, { ...frame('f', 0), ...more }, { id: 's', type: 'synced', x: 0, y: 0, w: 10, h: 10, z: 1, syncRef: REF },
      { id: 'e', type: 'emoji', x: 0, y: 0, w: 10, h: 10, z: 1, char: '🔴', glue: true, anchor: { id: 'a', rx: 0, ry: 0 } },
      { id: 'd', type: 'doc', x: 0, y: 0, w: 10, h: 10, z: 1, title: 'D', docRef: 'brett/dok', body: { text: 'Ganzer Text', runs: [] } },
    ] });
    Object.assign(db, real);
    assert.deepStrictEqual(saved[0].map((e) => e.id), ['a', 'f', 's', 'e', 'd']);
    for (const e of saved[0]) assert.deepStrictEqual(Object.keys(e).filter((k) => WITHHELD.includes(k)), e.id === 'e' ? ['anchor'] : [], e.id);
    assert.strictEqual(saved[0][3].anchor.id, 'a', 'der Punkt haftet weiter');
    // Vorlagen aus der Zeit davor: beim Lesen ebenso, alles andere geht unverändert hinaus
    {
      const { one, query } = db, row = (data) => (db.one = async () => ({ id: 1, name: 'V', created_at: new Date(), n: 1, data })), read = () => templates.getText({ id: '2', role: 'user' }, '1');
      row(`[{"id": "s", "type": "synced", "syncRef": "${REF}"}, {"id": "d", "type": "doc", "docRef": "brett/dok", "body": {"text": "Ganz"}}, {"id": "n", "text": "\\"docRef\\": 1"}]`);
      assert.deepStrictEqual(JSON.parse(await read()).elements, [{ id: 's', type: 'synced' }, { id: 'd', type: 'doc', body: { text: 'Ganz' } }, { id: 'n', text: '"docRef": 1' }]);
      const plain = '[{"id": "n",  "text": "\\"docRef\\": 1", "z": 1}]';
      row(plain);
      assert.ok((await read()).endsWith(`"elements":${plain}}`));
      Object.assign(db, { one, query });
    }
    assert.strictEqual(saved[0][4].body.text, 'Ganzer Text');
  }

  /* ---- Vorlagenlink: Beginnt der Inkognito-Modus während des Wartens, entsteht keine Kopie ---- */
  {
    const links = require('../lib/template-links'), settings = require('../lib/settings'), real = { one: db.one, tx: db.tx, get: settings.get }, b = board([card('a')]), sqls = [], user = { id: '77', role: 'user' }, token = 'x'.repeat(32);
    db.one = async (sql) => (/FROM template_links/.test(sql) ? { id: 1, board_id: b.id, name: 'V' } : /count\(\*\)/.test(sql) ? { n: 1, bytes: 10 } : /description, icon/.test(sql) ? { description: '', icon: '' } : null);
    const collab = { ...settings.DEFAULTS.collab, templateLinks: true };
    settings.get = async () => ({ ...settings.DEFAULTS, collab });
    let meanwhile = () => {};
    db.tx = async (fn) => fn({ query: async (sql) => {
      sqls.push(sql);
      if (/FROM settings/.test(sql)) meanwhile();
      return { rows: /RETURNING/.test(sql) ? [{ id: 1 }] : /FROM settings/.test(sql) ? [{ value: collab }] : / AS n\b/.test(sql) ? [{ n: 0 }] : [], rowCount: 1 };
    } });
    assert.ok((await links.use(user, token)).id, 'gewöhnlich');
    sqls.length = 0;
    for (const change of [() => (b.session.incognito = { active: true, by: 'P', byId: '2', startedAt: Date.now(), endsAt: Date.now() + 60000 }), () => (b.restoring = true)]) {
      meanwhile = change;
      await assert.rejects(links.use(user, token), { status: 409, code: 'template_busy' });
      delete b.session.incognito;
      delete b.restoring;
    }
    assert.ok(!sqls.some((s) => /INSERT/.test(s)), 'nichts angelegt');
    Object.assign(db, { one: real.one, tx: real.tx });
    settings.get = real.get;
  }
  await require('./concurrency-cases')({ board, person, send, card, frame });
  await require('./rights-cases').inMemory({ board, person, send, card, frame });
  await require('./overload-cases').inMemory({ board, person, send, card, frame });
  console.log('Board-Operationen: bestanden');
  process.exit(0);
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
