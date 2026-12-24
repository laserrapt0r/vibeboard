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

module.exports = async (tools) => {
  await tickets(tools);
};
