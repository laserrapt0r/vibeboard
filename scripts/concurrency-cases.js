'use strict';
// Gleichzeitigkeit und Datenverlust: Fälle auf dem Board im Speicher, ohne Datenbank und Browser. Aufgerufen aus scripts/test-board-ops.js
const assert = require('assert');
const db = require('../lib/db');
const boards = require('../lib/boards');
const fakeTracker = require('./fake-tracker');

const wait = (ms) => new Promise((r) => setTimeout(r, ms));

/* ---- Abgleich mit Tickets: keine Änderung auf der Karte und keine im Ticket geht verloren ---- */
async function tickets({ board, person, send, card, frame }) {
  const trackers = require('../lib/trackers');
  const real = { one: db.one, query: db.query, fetch: global.fetch };
  const link = { id: '1', kind: 'jira', base_url: 'https://tickets.example', username: 'x', secret: '', connection_id: '1', approved: true, query: 'q', project: 'T' };
  let linked = link;
  db.one = async (sql) => (/board_trackers/.test(sql) ? linked : null);
  db.query = async () => ({ rows: [], rowCount: 0 });
  const base = { title: 'alt', status: 'Offen', description: '' };
  const on = (id, key, o = {}) => card(id, { ...base, ...o, ext: { c: '1', id: key, updated: '1', hash: trackers.fingerprint({ ...base, ...o }) } });
  const setup = (els, list, hooks = {}) => {
    const b = board(els), fake = fakeTracker(list, hooks);
    global.fetch = fake.fetch;
    linked = link;
    const ed = person(b, 2, 'editor');
    return { b, ed, ...fake, el: (id) => b.elements.get(id), set: (id, o) => send(b, ed, { op: 'patch', id, set: o }), sync: () => trackers.sync(b.id) };
  };
  try {
    // Der eigene Abgleich setzt die Änderungszeit neu: Was danach auf der Karte dazukommt, geht trotzdem noch hinaus
    {
      const list = { 'T-1': { summary: 'alt' } }, t = setup([on('k', 'T-1')], list);
      t.set('k', { title: 'neuer Titel' });
      await t.sync();
      t.set('k', { description: 'drei Minuten später' });
      const r = await t.sync();
      assert.deepStrictEqual([t.el('k').title, t.el('k').description, list['T-1'].summary, list['T-1'].description, r.conflicts], ['neuer Titel', 'drei Minuten später', 'neuer Titel', 'drei Minuten später', 0], 'zweite Änderung nach dem eigenen Abgleich');
      const before = t.calls.length;
      await t.sync();
      assert.deepStrictEqual(t.calls.slice(before), ['list'], 'danach ist nichts mehr offen');
    }
    // Während der Dienst antwortet, arbeitet jemand weiter: Text, Lage und Farbe bleiben, auch auf Karten, die eben geholt werden
    {
      const list = { 'T-0': { summary: 'fern', updated: 2 }, 'T-1': { summary: 'alt' } };
      const t = setup([on('k0', 'T-0'), on('k1', 'T-1')], list, { before: (kind) => {
        if (kind !== 'put') return;
        t.set('k1', { title: 'erste Fassung, weiter', x: 700 });
        t.set('k0', { x: 900, color: '#ff0000' });
      } });
      t.set('k1', { title: 'erste Fassung' });
      await t.sync();
      assert.deepStrictEqual([t.el('k1').title, t.el('k1').x, t.el('k0').title, t.el('k0').x, t.el('k0').color], ['erste Fassung, weiter', 700, 'fern', 900, '#ff0000'], 'Änderungen während des Abgleichs');
      await t.sync();
      assert.strictEqual(list['T-1'].summary, 'erste Fassung, weiter', 'und beim nächsten Mal im Ticket');
    }
    // Jemand ändert das Ticket zwischen dem Abruf der Liste, dem Senden und dem Nachlesen: Es wird weder überschrieben noch übersehen
    for (const at of ['before put', 'after put', 'after list']) {
      const list = { 'T-1': { summary: 'alt' } };
      let done = false;
      const act = (when) => (kind, key, touch) => {
        if (done || at !== `${when} ${kind}`) return;
        done = true;
        touch('T-1', { description: 'von dort' });
      };
      const t = setup([on('k', 'T-1')], list, { before: act('before'), after: act('after') });
      t.set('k', { title: 'von hier' });
      await t.sync();
      await t.sync();
      assert.strictEqual(list['T-1'].description, 'von dort', `Ticket nicht überschrieben (${at})`);
      assert.strictEqual(t.el('k').description, 'von dort', `Änderung im Ticket kommt an (${at})`);
      if (at !== 'after list') assert.deepStrictEqual([t.el('k').title, list['T-1'].summary], ['von hier', 'von hier'], `eigene Änderung bleibt (${at})`);
    }
    // Dasselbe Feld auf beiden Seiten: Das Ticket gewinnt wie bisher
    {
      let done = false;
      const list = { 'T-1': { summary: 'alt' } };
      const t = setup([on('k', 'T-1')], list, { after: (kind, key, touch) => {
        if (kind === 'put' && !done) touch('T-1', { summary: 'dort' });
        if (kind === 'put') done = true;
      } });
      t.set('k', { title: 'hier' });
      const r = await t.sync();
      assert.deepStrictEqual([t.el('k').title, list['T-1'].summary, r.conflicts], ['dort', 'dort', 1], 'Konflikt im selben Feld');
    }
    // Abgelehnt oder nicht erreichbar: gilt nicht als abgeglichen. Kam es trotzdem an, zählt es nicht als fremde Änderung
    let fails;
    for (const [name, hooks] of [['abgelehnt', { before: (kind) => (kind === 'put' && fails ? 500 : 0) }], ['Antwort verloren', { after: (kind) => (kind === 'put' && fails ? { status: 500, ok: false } : null) }]]) {
      fails = true;
      const list = { 'T-1': { summary: 'alt' } }, t = setup([on('k', 'T-1')], list, hooks);
      t.set('k', { title: 'eins' });
      assert.strictEqual((await t.sync()).warnings.length, 1, name);
      t.set('k', { description: 'zwei' });
      fails = false;
      const r = await t.sync();
      assert.deepStrictEqual([list['T-1'].summary, list['T-1'].description, t.el('k').title, r.conflicts], ['eins', 'zwei', 'eins', 0], `${name}: wird nachgeholt`);
    }
    // Status: nicht erreichbar → sofort wieder der des Tickets, vorübergehend gescheitert → bleibt und geht später hinaus
    {
      const list = { 'T-1': { summary: 'alt' } }, t = setup([on('k', 'T-1')], list, { moves: ['In Arbeit'] });
      t.set('k', { status: 'Fertig', title: 'neu' });
      const r = await t.sync();
      assert.deepStrictEqual([t.el('k').status, t.el('k').title, r.warnings.length], ['Offen', 'neu', 1], 'nicht erreichbarer Status');
      let down = true;
      const list2 = { 'T-1': { summary: 'alt' } }, u = setup([on('k', 'T-1')], list2, { moves: ['Fertig'], before: (kind) => (kind === 'move' && down ? 503 : 0) });
      u.set('k', { status: 'Fertig' });
      await u.sync();
      assert.deepStrictEqual([u.el('k').status, list2['T-1'].status], ['Fertig', undefined], 'gescheiterter Übergang setzt nichts zurück');
      down = false;
      await u.sync();
      assert.strictEqual(list2['T-1'].status, 'Fertig', 'gescheiterter Übergang wird nachgeholt');
    }
    // Der Dienst speichert anders, als er bekam (Leerzeichen, Schlagwörter): keine fremde Änderung
    {
      const list = { 'T-1': { summary: 'alt' } }, t = setup([on('k', 'T-1')], list, { after: (kind, key) => {
        if (kind === 'put') list[key].summary = list[key].summary.trim();
      } });
      t.set('k', { title: 'Titel ', tags: ['in arbeit'] });
      await t.sync();
      t.set('k', { title: 'Titel geht weiter' });
      const r = await t.sync();
      assert.deepStrictEqual([t.el('k').title, t.el('k').tags.join(), list['T-1'].summary, r.conflicts], ['Titel geht weiter', 'in arbeit', 'Titel geht weiter', 0], 'umgeformt gespeichert');
    }
    // Board neu geladen, während der Dienst antwortet: Der Abgleich schreibt auf das geltende, nicht auf das verworfene
    {
      const list = { 'T-1': { summary: 'fern', updated: 2 } };
      let fresh = null;
      const t = setup([on('k', 'T-1')], list, { before: (kind) => {
        if (kind !== 'list') return;
        t.b.removed = true;
        fresh = { ...t.b, removed: false, elements: new Map(t.b.elements), dirty: new Set() };
        boards.cache.set(t.b.id, fresh);
      } });
      await t.sync();
      assert.deepStrictEqual([fresh.elements.get('k').title, [...fresh.dirty], t.el('k').title], ['fern', ['k'], 'alt'], 'neu geladenes Board');
    }
    // Verknüpfung während des Abgleichs getrennt: Es geht nichts mehr hinaus
    {
      const list = { 'T-1': { summary: 'alt' }, 'T-2': { summary: 'alt' } };
      const t = setup([on('k1', 'T-1'), on('k2', 'T-2')], list, { after: (kind) => {
        if (kind === 'put') linked = null;
      } });
      t.set('k1', { title: 'a' });
      t.set('k2', { title: 'b' });
      await t.sync();
      assert.strictEqual(t.calls.filter((c) => c.startsWith('put')).length, 1, 'getrennt: kein weiteres Ticket');
    }
    // Neues Ticket aus einer Karte, deren Bereich gesperrt geprüft wird
    {
      const t = setup([card('k'), frame('f', -50, { y: -50, w: 900, h: 900 })], {});
      t.b.reviewLocks = new Set(['f']);
      await assert.rejects(trackers.createIssue(t.b.id, 'k', { id: '2' }, 'editor', async () => {}), (e) => e.status === 409);
      assert.strictEqual(t.calls.length, 0, 'gesperrte Prüfung: kein Ticket');
    }
    // Azure DevOps: Der Dienst lehnt ab, wenn sich das Ticket seit dem Lesen geändert hat, und beides kommt beim nächsten Mal an
    {
      const azure = { ...link, kind: 'azure' }, item = { rev: 1, title: 'alt', text: '' };
      const b = board([on('k', '7')]), ed = person(b, 2, 'editor');
      let foreign = true;
      const fields = () => ({ 'System.Title': item.title, 'System.Description': item.text, 'System.State': 'Offen', 'System.ChangedDate': String(item.rev) });
      const json = (status, data) => ({ status, ok: status < 300, json: async () => data });
      global.fetch = async (url, o = {}) => {
        if (/wiql/.test(url)) return json(200, { workItems: [{ id: 7 }] });
        if (/workitems\?/.test(url)) return json(200, { value: [{ id: 7, rev: item.rev, fields: fields() }] });
        if (o.method !== 'PATCH') return json(200, { id: 7, rev: item.rev, fields: fields() });
        if (foreign) Object.assign(item, { rev: item.rev + 1, text: 'von dort' });
        foreign = false;
        const ops = JSON.parse(o.body), at = ops.find((x) => x.op === 'test');
        if (at.value !== item.rev) return json(412, {});
        for (const x of ops) if (/Title/.test(x.path)) item.title = x.value;
        item.rev++;
        return json(200, { id: 7, rev: item.rev, fields: fields() });
      };
      linked = azure;
      send(b, ed, { op: 'patch', id: 'k', set: { title: 'von hier' } });
      await trackers.sync(b.id);
      await trackers.sync(b.id);
      const k = b.elements.get('k');
      assert.deepStrictEqual([item.title, item.text, k.title, k.description], ['von hier', 'von dort', 'von hier', 'von dort'], 'Azure DevOps');
    }
    // Kommt der Titel aus dem Ticket, während jemand darin tippt, rechnet der Server die Eingabe darauf um
    {
      const t = setup([on('k', 'T-1')], { 'T-1': { summary: 'XX alt', updated: 2 } });
      const at = t.b.opSeq;
      await t.sync();
      send(t.b, t.ed, { op: 'ttext', id: 'k', field: 'title', ops: [{ p: 3, i: '!' }], base: at, opId: 'x1' });
      assert.strictEqual(t.el('k').title, 'XX alt!', 'gemeinsames Tippen neben dem Abgleich');
    }
  } finally {
    Object.assign(db, { one: real.one, query: real.query });
    global.fetch = real.fetch;
  }
}

/* ---- Board wird ersetzt, verschoben oder gespeichert, während sich etwas ändert ---- */
async function replaced({ board, person, send, card }) {
  const real = { one: db.one, query: db.query, tx: db.tx };
  const status = (fn) => Promise.resolve().then(fn).then(() => 200, (e) => e.status || e);
  const note = (id, o = {}) => ({ ...card(id, o), type: 'sticky', text: id });
  const reset = () => Object.assign(db, real);
  try {
    // Wiederherstellen läuft oder Board verworfen: keine Änderung, die still verschwände
    for (const flag of ['restoring', 'removed']) {
      const b = board([note('n')]), ed = person(b, 2, 'editor');
      b[flag] = true;
      assert.strictEqual(await status(() => send(b, ed, { op: 'patch', id: 'n', set: { text: 'x' } })), 409, flag);
      boards.setElements(b, [note('neu')]);
      assert.ok(!b.elements.has('neu') && b.elements.get('n').text === 'n', flag);
    }
    // Zweimal zugleich wiederherstellen; und nie, solange der jetzige Stand nicht gespeichert ist
    {
      const b = board([note('n')]);
      db.one = async (sql) => (/FROM board_versions/.test(sql) ? { id: 1, data: [note('alt')] } : null);
      db.tx = async () => {
        await wait(20);
        throw Object.assign(new Error('weg'), { code: 'ECONNREFUSED' });
      };
      db.query = async (sql) => {
        if (/^\s*(INSERT|DELETE|UPDATE)/.test(sql)) throw Object.assign(new Error('weg'), { code: 'ECONNREFUSED' });
        return { rows: [], rowCount: 0 };
      };
      b.dirty.add('n');
      const user = { id: '1', username: 'O' };
      const both = await Promise.all([1, 2].map(() => status(() => boards.restoreVersion(b.id, '1', user, 'owner'))));
      assert.deepStrictEqual(both.sort(), [409, 503], 'zwei Wiederherstellungen, Speichern gescheitert');
      assert.ok(!b.restoring && b.dirty.has('n') && b.elements.has('n'), 'der jetzige Stand bleibt');
      clearTimeout(b.timer);
      reset();
    }
    // Papierkorb: Was zwischen Speichern und Verschieben käme, wird abgelehnt statt verschluckt. Misslingt es, geht es normal weiter
    for (const works of [true, false]) {
      const b = board([note('n')]), ed = person(b, 2, 'editor');
      let during;
      db.one = async (sql) => {
        if (!/SET deleted_at = now/.test(sql)) return null;
        during = await status(() => send(b, ed, { op: 'patch', id: 'n', set: { text: 'spät' } }));
        return works ? { id: b.id } : null;
      };
      assert.strictEqual(await boards.trash(b.id, '1'), works);
      assert.strictEqual(during, 409, 'Änderung während des Verschiebens');
      if (!works) assert.strictEqual(await status(() => send(b, ed, { op: 'patch', id: 'n', set: { text: 'weiter' } })), 200, 'danach wieder beschreibbar');
      reset();
    }
    // Gelöscht, Speichern scheitert, inzwischen per Rückgängig wieder da: Der nächste Versuch löscht es nicht aus der Datenbank
    {
      const b = board([note('n')]), ed = person(b, 2, 'editor');
      const el = b.elements.get('n');
      send(b, ed, { op: 'delete', id: 'n' });
      db.tx = async () => {
        throw Object.assign(new Error('weg'), { code: 'ECONNREFUSED' });
      };
      let once = true;
      db.query = async (sql) => {
        if (once && /^DELETE FROM elements/.test(sql)) {
          once = false;
          send(b, ed, { op: 'upsert', el });
        }
        throw Object.assign(new Error('weg'), { code: 'ECONNREFUSED' });
      };
      await boards.flushBoard(b.id);
      assert.ok(!once && b.elements.has('n') && !b.deleted.has('n') && b.dirty.has('n'), 'wieder da und nicht mehr zum Löschen vorgemerkt');
      b.removed = true;
      reset();
    }
    // Aufdecken und Wechsel auf anonym ersetzen die Elemente: Ein Speichern, das noch läuft, und Prüfsummen hängen am bisherigen Objekt
    {
      const b = board([note('p', { priv: '2', privName: 'P2', author: 'P2' })], { privateMode: { active: true, by: 'P2', byId: '2', startedAt: 1, anonymous: false } }), own = person(b, 1, 'owner');
      const first = b.elements.get('p');
      send(b, own, { op: 'privateMode', active: true, anonymous: true });
      const second = b.elements.get('p');
      send(b, own, { op: 'privateMode', active: false });
      assert.deepStrictEqual([first.priv, first.anon, second.anon, second.priv, second.author, b.elements.get('p').priv], ['2', undefined, true, '2', undefined, undefined], 'bisherige Objekte bleiben unverändert');
    }
    // Kommentar, der während des Wartens auf ein neu geladenes Board trifft
    {
      const comments = require('../lib/comments'), notify = require('../lib/notify'), people = notify.boardPeople;
      const b = board([]), ed = person(b, 2, 'editor');
      notify.boardPeople = async () => {
        boards.cache.set(b.id, { ...b, elements: new Map() });
        return [];
      };
      assert.strictEqual(await status(() => comments.apply(b, { op: 'comment', action: 'add', id: 'kk', x: 0, y: 0, text: 'x' }, { user: { id: '2', role: 'user', color: '#000' }, client: ed, origin: null })), 409, 'Kommentar auf verworfenem Stand');
      notify.boardPeople = people;
    }
  } finally {
    reset();
  }
}

/* ---- Abfragen, die sich überholen ---- */
async function lists({ board, frame }) {
  const real = { one: db.one, query: db.query, tx: db.tx }, status = (fn) => Promise.resolve().then(fn).then(() => 200, (e) => e.status || e);
  const notify = require('../lib/notify'), settings = require('../lib/settings'), kept = { people: notify.boardPeopleFor, access: boards.access, get: settings.get };
  const user = { id: '1', username: 'O', role: 'user' }, meta = (b) => ({ id: b.id, owner_id: '1' });
  try {
    const activity = require('../lib/activity');
    // Verlauf: Nach einem Fehler der Datenbank kommt der Eintrag beim nächsten Mal, Ungültiges nicht ewig
    for (const [code, tries] of [['ECONNREFUSED', 2], ['22P05', 1]]) {
      let calls = 0;
      db.one = async (sql) => {
        if (!/INSERT INTO board_activity/.test(sql)) return null;
        if (++calls === 1) throw Object.assign(new Error('x'), { code });
        return { id: 1 };
      };
      activity.record('verlauf' + code, { userId: '1', name: 'O' }, 'renamed', null, { label: 'x' });
      for (let i = 0; i < 3; i++) await activity.flush('verlauf' + code);
      assert.strictEqual(calls, tries, `Verlauf nach ${code}`);
    }
    // Prüfungen: Eine ältere, leere Liste darf eine eben angelegte nicht vergessen lassen; zwei zugleich sind ein Konflikt, kein Serverfehler
    const reviews = require('../lib/reviews');
    const b = board([frame('f', 0)]);
    notify.boardPeopleFor = async () => [{ id: '2', displayName: 'P', username: 'P' }];
    boards.access = async () => ({ role: 'editor' });
    let release;
    db.query = async (sql) => {
      if (/^SELECT r\.\*, COALESCE/.test(sql.trim())) await new Promise((r) => (release = r));
      return { rows: /FROM users WHERE id = ANY/.test(sql) ? [{ id: '2', username: 'P' }] : [], rowCount: 0 };
    };
    db.tx = async (fn) => fn({ query: async (sql) => ({ rows: /RETURNING id/.test(sql) ? [{ id: 1 }] : [] }) });
    const listing = reviews.list(b.id, user, 'owner');
    await wait(5);
    await reviews.create(meta(b), user, 'owner', { elementId: 'f', reviewers: ['2'] }, null, null);
    release();
    await listing;
    assert.strictEqual(b.hasReviews, true, 'neue Prüfung bleibt bekannt');
    db.tx = async () => {
      throw Object.assign(new Error('doppelt'), { code: '23505' });
    };
    assert.strictEqual(await status(() => reviews.create(meta(b), user, 'owner', { elementId: 'f', reviewers: ['2'] }, null, null)), 409, 'zwei Prüfungen zugleich');
    // Chat: Nachricht wird gelöscht, während ihre Bearbeitung noch läuft
    const chat = require('../lib/chat');
    settings.get = async () => ({ collab: { chat: true } });
    const row = { id: 5, rev: 1, user_id: '1', author: 'O', text: 'alt', mentions: [], created_at: new Date() };
    let reads = 0;
    db.query = async () => ({ rows: [], rowCount: 0 });
    db.one = async (sql) => (/^UPDATE board_chat/.test(sql.trim()) ? { id: 5 } : reads++ ? { ...row, text: '', deleted_at: new Date() } : row);
    assert.strictEqual(await status(() => chat.edit(meta(b), user, 5, { text: 'neu' }, null)), 404, 'gelöschte Nachricht');
  } finally {
    Object.assign(db, real);
    notify.boardPeopleFor = kept.people;
    boards.access = kept.access;
    settings.get = kept.get;
  }
}

module.exports = async (tools) => {
  await tickets(tools);
  await replaced(tools);
  await lists(tools);
};
