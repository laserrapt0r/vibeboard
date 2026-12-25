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
    // Viele Hinweise: gespeichert deutsch und nur ganze, übersetzt wird erst beim Anzeigen
    {
      const i18n = require('../lib/i18n'), list = Object.fromEntries(Array.from({ length: 12 }, (_, i) => [`T-${i + 1}`, { summary: 'alt' }]));
      const t = setup(Object.keys(list).map((k, i) => on(`k${i}`, k)), list, { before: (kind) => (kind === 'put' ? 500 : 0) });
      Object.keys(list).forEach((_, i) => t.set(`k${i}`, { title: 'neu' }));
      const { query } = db;
      let note = '';
      db.query = async (sql, p) => (/SET last_sync/.test(sql) && (note = p[1]), { rows: [], rowCount: 0 });
      const r = await i18n.run('en', () => t.sync());
      db.query = query;
      const kept = note.split('; ');
      assert.ok(note.length <= 300 && kept.length > 1 && kept.length < r.warnings.length && kept.every((x, i) => x === r.warnings[i]), note);
      const shown = kept.map((x) => i18n.run('en', () => trackers.spoken(x)));
      assert.ok(shown.every((x, i) => x !== kept[i] && x.startsWith(kept[i].split(':')[0])), shown.join(' | '));
      assert.deepStrictEqual(kept.map((x) => i18n.run('de', () => trackers.spoken(x))), kept);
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

/* ---- Abgleich zu dritt: gemeinsamer Stand, Karte und Ticket, je Feld ---- */
async function threeWay({ board, person, send, card }) {
  const trackers = require('../lib/trackers');
  const real = { one: db.one, query: db.query, fetch: global.fetch };
  const link = { id: '1', cid: '1', kind: 'jira', base_url: 'https://tickets.example', username: 'x', secret: '', connection_id: '1', approved: true, query: 'q', project: 'T' };
  let kind = 'jira';
  db.one = async (sql) => (/board_trackers/.test(sql) ? { ...link, kind } : null);
  let missed = 0; // Konflikte an der Verbindung, wie in der Datenbank
  db.query = async (sql, p) => {
    if (/conflicts = CASE/.test(sql)) missed = p[2] ? 0 : missed + p[3];
    else if (/SET conflicts = conflicts \+/.test(sql)) missed += p[1];
    return { rows: [], rowCount: 0 };
  };
  const base = { title: 'alt', status: 'Offen', description: '' };
  // was: Stand der Karte beim letzten Abgleich durch eine ältere Fassung
  const linked = (o = {}, was = o) => card('k', { ...base, ...o, ext: { c: '1', id: kind === 'azure' ? '7' : 'T-1', updated: '1', hash: trackers.fingerprint({ ...base, ...was }) } });
  const setup = (el, make) => {
    const b = Object.assign(board([el]), { reviewLocks: new Set() }), fake = make();
    global.fetch = fake.fetch;
    const ed = person(b, 2, 'editor');
    return { b, ...fake, el: () => b.elements.get('k'), set: (o) => send(b, ed, { op: 'patch', id: 'k', set: o }), sync: () => trackers.sync(b.id) };
  };
  const jira = (list, hooks, el = linked()) => setup(el, () => fakeTracker(list, hooks));
  const azure = (item, hooks, el = linked()) => setup(el, () => fakeTracker.azure(item, hooks));
  try {
    // Der Dienst formt um, danach kommentiert jemand das Ticket: Das ist keine inhaltliche Änderung, und was auf der Karte dazukommt, geht hinaus
    for (const [what, set, store] of [
      ['Schlagwort mit Leerzeichen', { tags: ['in arbeit'] }], ['Umbruch am Ende', { description: 'Zeile\n' }, (f) => ('description' in f ? { ...f, description: f.description.trim() } : f)],
      ['Leerzeile', { description: 'eins\n\nzwei' }, (f) => ('description' in f ? { ...f, description: f.description.replace(/\n+/g, '\n') } : f)],
    ]) {
      const list = { 'T-1': { summary: 'alt' } }, t = jira(list, { store });
      t.set(set);
      await t.sync();
      t.touch('T-1', {});
      t.set({ title: 'neue Eingabe' });
      const r = await t.sync();
      assert.deepStrictEqual([t.el().title, list['T-1'].summary, r.conflicts], ['neue Eingabe', 'neue Eingabe', 0], `${what}, danach ein Kommentar`);
      const before = t.calls.length;
      await t.sync();
      assert.deepStrictEqual(t.calls.slice(before), ['list'], `${what}: kein Hin und Her`);
    }
    // Umgeformt, während jemand weitertippt: Das Getippte bleibt, ohne Konflikt
    {
      const list = { 'T-1': { summary: 'alt' } };
      let once = true;
      const t = jira(list, { store: (f) => ('description' in f ? { ...f, description: f.description.replace(/\*/g, '') } : f), after: (k) => {
        if (k === 'put' && once) t.set({ description: '*fett* und weiter' });
        if (k === 'put') once = false;
      } });
      t.set({ description: '*fett*' });
      const first = await t.sync(), second = await t.sync();
      assert.deepStrictEqual([list['T-1'].description, t.el().description, first.conflicts + second.conflicts], ['fett und weiter', 'fett und weiter', 0], 'weitergetippt');
    }
    // Der Dienst nimmt das Ticket an, nennt aber keine Kennung: Die Karte bleibt unverbunden, und die Meldung sagt, was zu tun ist
    for (const out of [{ status: 201, ok: true, json: async () => ({}), text: async () => '' }, { status: 204, ok: true, json: async () => null, text: async () => '' }]) {
      const t = jira({}, { after: (k) => (k === 'create' ? out : null) }, card('k', { ...base, title: 'Neu' }));
      await assert.rejects(trackers.createIssue(t.b.id, 'k', { id: '2' }, 'editor', async () => {}), (e) => e.status === 424 && /keine Kennung/.test(e.message));
      assert.strictEqual(t.el().ext, undefined);
    }
    // Aus einer Karte angelegt: Schlagwörter, Termin und Priorität kommen nach, Vorgaben des Dienstes gelten nicht als Änderung. Auch wenn sich das neue
    // Ticket nicht gleich lesen lässt
    for (const deaf of [false, true]) {
      const list = {}, t = jira(list, { defaults: { status: 'Offen', priority: 'Medium' }, before: (k) => (k === 'get' && deaf && !t.el().ext ? 503 : 0) }, card('k', { ...base, title: 'Neu', tags: ['x'], due: '2030-12-31', priority: 'high' }));
      await trackers.createIssue(t.b.id, 'k', { id: '2' }, 'editor', async () => {});
      if (!deaf) t.touch('T-1', { description: 'von dort' });
      const r = await t.sync();
      t.touch('T-1', {});
      await t.sync();
      const { labels, duedate, priority } = list['T-1'], el = t.el();
      assert.deepStrictEqual([labels, duedate, priority, el.tags, el.due, el.priority, el.description, r.conflicts], [['x'], '2030-12-31', 'High', ['x'], '2030-12-31', 'high', deaf ? '' : 'von dort', 0], `neues Ticket (${deaf})`);
    }
    // Ein abgelehntes Feld hält die übrigen nicht auf und wird genannt
    {
      const list = { 'T-1': { summary: 'alt' } }, t = jira(list, { before: (k, key, touch, body) => (k === 'put' && body.fields.priority ? 400 : 0) });
      t.set({ title: 'neu', priority: 'critical' });
      const r = await t.sync();
      assert.deepStrictEqual([list['T-1'].summary, t.el().title, t.el().priority, r.warnings], ['neu', 'neu', 'critical', ['T-1: Priorität nicht angenommen']], 'Jira ohne Priorität');
      kind = 'azure';
      const item = { title: 'alt', status: 'Offen' }, u = azure(item, { before: (k, key, touch, set) => (k === 'patch' && ((set.status && set.status !== 'Offen') || set.due) ? 400 : 0) }, linked());
      u.set({ title: 'neu', status: 'Erledigt', due: '2030-12-31', description: 'Text' });
      const q = await u.sync();
      assert.deepStrictEqual([item.title, item.description, u.el().title, u.el().status, u.el().due || '', q.warnings.length, q.conflicts], ['neu', 'Text', 'neu', 'Offen', '', 2, 0], 'Azure DevOps mit unbekanntem Status');
      assert.ok(q.warnings.some((w) => /Status „Erledigt“/.test(w)) && q.warnings.some((w) => /Datumsfeld/.test(w)), 'Hinweise nennen, was fehlt');
      const calls = u.calls.length;
      await u.sync();
      assert.deepStrictEqual(u.calls.slice(calls), ['query', 'list'], 'danach ist nichts mehr offen');
      kind = 'jira';
    }
    // Karten von vor dem Update tragen nur einen Fingerabdruck der ganzen Karte
    for (const [what, el, ticket, want, conflicts] of [
      ['Karte neuer', linked({ title: 'hier' }, {}), { summary: 'alt', updated: 1 }, ['hier', ''], 0],
      ['Karte neuer, Ticket kommentiert', linked({ title: 'hier' }, {}), { summary: 'alt', updated: 5 }, ['hier', ''], 0],
      ['Ticket neuer', linked(), { summary: 'dort', updated: 5 }, ['dort', ''], 0],
      ['beide, verschiedene Felder', linked({ title: 'hier' }, {}), { summary: 'alt', description: 'dort', updated: 5 }, ['hier', 'dort'], 0],
      ['beide, dasselbe Feld', linked({ title: 'hier' }, {}), { summary: 'dort', updated: 5 }, ['dort', ''], 1],
      ['damals gescheitert', linked({ title: 'nie angekommen' }), { summary: 'alt', updated: 1 }, ['nie angekommen', ''], 0],
      ['damals umgeformt', linked({ tags: ['in arbeit'], description: 'neu' }, { tags: ['in arbeit'] }), { summary: 'alt', labels: ['in-arbeit'], updated: 5 }, ['alt', 'neu'], 0],
    ]) {
      const list = { 'T-1': ticket }, t = jira(list, {}, el), r = await t.sync();
      assert.deepStrictEqual([t.el().title, t.el().description || '', list['T-1'].summary, list['T-1'].description || '', r.conflicts], [...want, ...want, conflicts], `vor dem Update: ${what}`);
      const before = t.calls.length;
      await t.sync();
      assert.deepStrictEqual(t.calls.slice(before), ['list'], `vor dem Update: ${what}, danach Ruhe`);
    }
    // Mehr Schlagwörter, als die Karte zeigt: Keines geht im Ticket verloren, auch wenn der Dienst sie umsortiert
    {
      const labels = Array.from({ length: 11 }, (_, i) => `w${String(i).padStart(2, '0')}`), list = { 'T-1': { summary: 'alt', labels: [...labels] } };
      const t = jira(list, { store: (f) => (f.labels ? { ...f, labels: [...f.labels].sort() } : f) }, linked({ tags: labels.slice(0, 8) }));
      await t.sync();
      for (const add of ['z1', 'z2']) {
        t.set({ tags: [add, ...t.el().tags.slice(1)] });
        await t.sync();
      }
      assert.ok(['z2', 'w08', 'w09', 'w10'].every((x) => list['T-1'].labels.includes(x)), `Schlagwörter im Ticket: ${list['T-1'].labels}`);
    }
    // Während einer Prüfung ist die Karte gesperrt: Was sich bis dahin auf beiden Seiten geändert hat, ist danach ein gemeldeter Konflikt, sonst folgt sie
    for (kind of ['jira', 'azure']) {
      const read = kind === 'jira' ? (l) => l['T-1'].summary : (l) => l.title;
      for (const [what, mine, want, conflicts] of [['beide', true, 'dort', 1], ['nur das Ticket', false, 'dort', 0]]) {
        const list = kind === 'jira' ? { 'T-1': { summary: 'alt' } } : { title: 'alt', status: 'Offen' }, t = (kind === 'jira' ? jira : azure)(list);
        await t.sync();
        if (mine) t.set({ title: 'hier' });
        t.touch(...(kind === 'jira' ? ['T-1', { summary: 'dort' }] : [{ title: 'dort' }]));
        t.b.reviewLocks.add('k');
        for (let i = 0; i < 2; i++) assert.strictEqual((await t.sync()).conflicts, 0);
        assert.deepStrictEqual([t.el().title, read(list)], [mine ? 'hier' : 'alt', 'dort'], `${kind}, in der Prüfung: ${what}`);
        t.b.reviewLocks.clear();
        const r = await t.sync();
        assert.deepStrictEqual([t.el().title, read(list), r.conflicts], [want, want, conflicts], `${kind}, nach der Prüfung: ${what}`);
      }
    }
    kind = 'jira';
    // Die Suche des Dienstes hinkt nach: Sie nimmt der Karte nicht weg, was eben hinausging, auch wenn sich das Ticket danach nicht lesen ließ
    for (const deaf of [false, true]) {
      const list = { 'T-1': { summary: 'alt' } };
      let stale = false, shut = false;
      const t = jira(list, { dates: true, stale: () => stale, before: (k) => (k === 'get' && shut ? 503 : 0), after: (k) => void (k === 'put' && (shut = deaf)) });
      await t.sync();
      t.set({ title: 'neu' });
      await t.sync();
      stale = true;
      shut = false;
      const r = await t.sync();
      assert.deepStrictEqual([t.el().title, list['T-1'].summary, r.conflicts], ['neu', 'neu', 0], `veraltete Liste (${deaf})`);
      stale = false;
      await t.sync();
      const before = t.calls.length;
      await t.sync();
      assert.deepStrictEqual(t.calls.slice(before), ['list'], `veraltete Liste (${deaf}), danach Ruhe`);
    }
    // Konflikte des automatischen Abgleichs zählt die Verbindung mit, bis jemand von Hand abgleicht
    {
      const list = { 'T-1': { summary: 'alt' } }, t = jira(list);
      missed = 0;
      for (let i = 1; i <= 2; i++) {
        await t.sync();
        t.set({ title: `hier ${i}` });
        t.touch('T-1', { summary: `dort ${i}` });
        await t.sync();
        assert.strictEqual(missed, i, 'Konflikt vermerkt');
      }
      await t.sync();
      assert.strictEqual(missed, 2, 'bleibt beim nächsten automatischen Abgleich stehen');
      await trackers.sync(t.b.id, { byHand: true });
      assert.strictEqual(missed, 0, 'von Hand abgeglichen');
    }
    // Die Marken gehen an Browser: Sie verraten weder, was im Ticket steht, noch ob zwei Karten Gleiches enthalten
    {
      const b = board([]);
      global.fetch = fakeTracker({ 'T-1': { summary: 'gleich', labels: ['geheim'] }, 'T-2': { summary: 'gleich', labels: ['geheim'] } }).fetch;
      await trackers.sync(b.id);
      const [one, two] = [...b.elements.values()].map((e) => e.ext), parts = (x) => x.hash.slice(2).match(/.{8}/g);
      assert.deepStrictEqual(Object.keys(one).sort(), ['c', 'hash', 'id', 'updated']);
      assert.ok(parts(one).length === 13 && new Set([...parts(one), ...parts(two)]).size === 26, 'keine zwei Marken gleich');
      const { sanitizeElement } = require('../lib/sanitize');
      assert.strictEqual(sanitizeElement([...b.elements.values()][0]).ext.hash, one.hash, 'übersteht das Speichern');
    }

    /*
     * Zufälliger Ablauf: Karte und Ticket ändern sich in beliebiger Reihenfolge, auch mitten im Abgleich; der Dienst formt um, lehnt ab, antwortet nicht.
     * Jede Eingabe trägt eine Nummer und merkt sich, welche sie auf ihrer Seite ersetzt hat. Am Ende sind beide Seiten gleich, es geht nichts mehr hin und
     * her, und jede Eingabe ist in der letzten aufgegangen, oder der Abgleich hat einen Konflikt gemeldet.
     */
    const RUNS = Number(process.env.TICKET_RUNS) || 1500;
    let lostRuns = 0, conflictRuns = 0;
    for (let seed = 1; seed <= RUNS; seed++) {
      let s = seed * 2654435761 >>> 0 || 1;
      const r = (n) => {
        s ^= s << 13; s >>>= 0;
        s ^= s >>> 17;
        s ^= s << 5; s >>>= 0;
        return s % n;
      };
      kind = seed % 2 ? 'jira' : 'azure';
      const only = r(3) ? ['title', 'description', 'due', 'tags'][r(4)] : null, wild = r(3) > 0, log = [];
      let counter = 0, busy = true, conflicts = 0;
      const parent = new Map(), day = (n) => new Date(Date.UTC(2030, 0, n)).toISOString().slice(0, 10);
      const token = { title: (v) => v.match(/t\d+/)?.[0], description: (v) => v.match(/d\d+/)?.[0], due: (v) => v.slice(0, 10), tags: (v) => v.find((x) => /w\d+/.test(x))?.match(/w\d+/)[0] };
      const fresh = { title: (n) => ['t', ' *t', '  t'][r(3)] + n + ['', '* ', '  x'][r(3)], description: (n) => `d${n}${['', '\n', '\n\nmehr', ' *fett*'][r(4)]}`, due: day, tags: (n) => [`in arbeit w${n}`, ...(r(2) ? ['fest'] : [])] };
      const store = (f) => {
        const o = { ...f };
        for (const k of ['summary', 'title', 'description']) if (o[k]) o[k] = o[k].replace(/\*/g, seed % 3 ? '*' : '').replace(/\s+/g, ' ').trim();
        return o;
      };
      const first = { title: 't0', description: 'd0', due: day(1), tags: ['w0'], status: 'Offen', priority: 'high' };
      const item = kind === 'jira' ? { summary: 't0', description: 'd0', duedate: day(1), labels: ['w0'], status: 'Offen', priority: 'High', updated: '1' }
        : { title: 't0', description: 'd0', due: day(1), tags: 'w0', status: 'Offen', priority: 2, rev: 1 };
      const name = kind === 'jira' ? { title: 'summary', due: 'duedate', tags: 'labels' } : {};
      const there = (f) => { // Ticket in der Form der Karte
        const v = item[name[f] || f];
        if (f === 'tags') return Array.isArray(v) ? v : String(v || '').split(';').map((x) => x.trim());
        return f === 'priority' ? { High: 'high', Low: 'low', 2: 'high', 4: 'low' }[v] : String(v || '').replace(/<br>/g, '\n').slice(0, f === 'due' ? 10 : undefined);
      };
      let t = null;
      const editCard = () => {
        if (t.b.reviewLocks.size) return null; // während einer Prüfung ändert niemand die Karte
        const f = only || Object.keys(first)[r(6)];
        if (f === 'status') return t.set({ status: ['Offen', 'Fertig', 'Unbekannt'][r(3)] });
        if (f === 'priority') return t.set({ priority: ['high', 'low'][r(2)] });
        const v = fresh[f](++counter + 1), was = token[f](t.el()[f]);
        parent.set(token[f](v), was);
        log.push(`Karte ${f}=${JSON.stringify(v)}`);
        return t.set({ [f]: v });
      };
      const editTicket = () => {
        const f = only || Object.keys(first)[r(6)];
        if (f === 'status' || f === 'priority') return t.touch(...(kind === 'jira' ? ['T-1'] : []), f === 'status' ? { status: ['Offen', 'Fertig'][r(2)] } : { priority: kind === 'jira' ? ['High', 'Low'][r(2)] : [2, 4][r(2)] });
        const v = fresh[f](++counter + 1), was = token[f](there(f));
        parent.set(token[f](v), was);
        log.push(`Ticket ${f}=${JSON.stringify(v)}`);
        return t.touch(...(kind === 'jira' ? ['T-1'] : []), store({ [name[f] || f]: f === 'tags' && kind === 'azure' ? v.join('; ') : v }));
      };
      // Jira nimmt jede Änderung an, ohne den Stand zu nennen, auf dem sie beruht: Was jemand genau zwischen Lesen und Schreiben im selben Feld ändert,
      // lässt sich dort nicht bemerken. Azure DevOps lehnt in dem Fall ab.
      const blind = (k) => kind === 'jira' && (k === 'put' || (k === 'get' && !/^(put|move)/.test(t.calls.at(-2))));
      const hooks = {
        store, moves: ['Offen', 'Fertig'], dates: true, stale: () => busy && r(4) === 0,
        before: (k, key, touch, body) => {
          if (kind === 'azure' && k === 'patch' && body.status === 'Unbekannt') return 400;
          if (!busy) return 0;
          if (wild && r(4) === 0) (r(2) || blind(k) ? editCard : editTicket)();
          const no = r(12) === 0 ? [500, 503][r(2)] : 0;
          if (no) log.push(`${k} scheitert`);
          return no;
        },
        after: (k) => {
          if (!busy) return null;
          if (wild && r(4) === 0) (r(2) || blind(k) ? editCard : editTicket)();
          if (r(12)) return null;
          log.push(`${k}: Antwort verloren`);
          return { status: 502, ok: false };
        },
      };
      t = kind === 'jira' ? jira({ 'T-1': item }, hooks, linked(first)) : azure(item, hooks, linked(first));
      t.el().ext.updated = fakeTracker.iso(1);
      const sync = async () => {
        const out = await t.sync().catch((e) => {
          if (!e.status) throw e;
          return null;
        });
        conflicts += out?.conflicts || 0;
        log.push(`Abgleich ${JSON.stringify(out)} Karte ${JSON.stringify(Object.keys(first).map((f) => t.el()[f]))} Ticket ${JSON.stringify(item)}`);
      };
      for (let i = 0, n = 4 + r(14); i < n; i++) {
        const dice = r(8);
        if (r(6) === 0) {
          if (t.b.reviewLocks.size) t.b.reviewLocks.clear();
          else t.b.reviewLocks.add('k');
          log.push(`Prüfung ${t.b.reviewLocks.size ? 'beginnt' : 'endet'}`);
        }
        if (dice < 3) editCard();
        else if (dice < 5) editTicket();
        else if (dice === 5) t.touch(...(kind === 'jira' ? ['T-1'] : []), {});
        else await sync();
      }
      busy = false;
      t.b.reviewLocks.clear();
      for (let i = 0; i < 3; i++) await sync();
      const tell = (what) => `Ablauf ${seed} (${kind}): ${what}\n${log.join('\n')}`;
      const calls = t.calls.length;
      await sync();
      assert.deepStrictEqual(t.calls.slice(calls), kind === 'jira' ? ['list'] : ['query', 'list'], tell('es kehrt keine Ruhe ein'));
      const el = t.el(), flat = (f, v) => (f === 'tags' ? v.map((x) => x.replace(/ /g, '-')).sort().join() : String(v || '').replace(/[\s*]+/g, ''));
      for (const f of Object.keys(first)) assert.strictEqual(flat(f, el[f]), flat(f, there(f)), tell(`${f} ist auf Karte und Ticket verschieden`));
      const alive = new Set();
      for (const f of ['title', 'description', 'due', 'tags']) for (let x = token[f](el[f]); x && !alive.has(x); x = parent.get(x)) alive.add(x);
      const lost = [...parent.keys()].filter((x) => !alive.has(x));
      assert.ok(!lost.length || conflicts, tell(`still verloren: ${lost}`));
      if (!wild && !lost.length && !log.some((x) => /scheitert|verloren/.test(x))) assert.ok(!only || !conflicts, tell('Konflikt gemeldet, aber nichts verloren'));
      lostRuns += lost.length > 0;
      clearTimeout(t.b.timer);
      boards.rooms.delete(t.b.id);
      boards.cache.delete(t.b.id);
      conflictRuns += conflicts > 0;
    }
    assert.ok(RUNS < 500 || (lostRuns > 20 && conflictRuns < RUNS), 'der Zufallslauf erzeugt echte Konflikte');
    console.log(`Ticketabgleich: ${RUNS} zufällige Abläufe, ${conflictRuns} mit gemeldetem Konflikt (${lostRuns} mit ersetzter Eingabe), 0 mit stillem Verlust`);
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
    // Scheitert das Speichern davor, bleibt das Board offen. Lehnt die Datenbank etwas endgültig ab, geht das Löschen trotzdem
    for (const [code, want] of [['57014', 503], ['22P05', 200]]) {
      const b = board([note('n')]);
      const fail = async (sql) => {
        if (/INSERT INTO elements/.test(sql)) throw Object.assign(new Error('nein'), { code });
        return { rows: [], rowCount: 0 };
      };
      db.tx = (fn) => fn({ query: fail });
      db.query = fail;
      db.one = async (sql) => (/SET deleted_at = now/.test(sql) ? { id: b.id } : null);
      b.dirty.add('n');
      b.seq++;
      assert.strictEqual(await status(() => boards.trash(b.id, '1')), want, `Löschen nach ${code}`);
      assert.deepStrictEqual([boards.cache.has(b.id), !!b.restoring], [want === 503, false]);
      if (want === 503) assert.ok(b.dirty.has('n') && !b.removed, 'die Änderung bleibt vorgemerkt');
      clearTimeout(b.timer);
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
      db.query = async (sql) => {
        if (!/INSERT INTO board_activity/.test(sql)) return { rows: [] };
        if (++calls === 1) throw Object.assign(new Error('x'), { code });
        return { rows: [{ n: 1, id: 1 }] };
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
    // Zu viele Prüfende: ablehnen, statt die letzten still wegzulassen. Alle sind bekannt und dürfen prüfen
    const many = Array.from({ length: 31 }, (_, i) => String(i + 2)), few = notify.boardPeopleFor, query = db.query;
    notify.boardPeopleFor = async () => many.map((id) => ({ id, displayName: 'P' + id, username: 'P' + id }));
    db.query = async (sql) => ({ rows: /FROM users WHERE id = ANY/.test(sql) ? many.map((id) => ({ id, username: 'P' + id })) : [], rowCount: 0 });
    const ask = (reviewers) => status(() => reviews.create(meta(b), user, 'owner', { elementId: 'f', reviewers }, null, null));
    assert.deepStrictEqual([await ask(many.slice(1)), await ask(many)], [409, 400], '30 Prüfende gehen (hier bis zum Konflikt), 31 nicht');
    notify.boardPeopleFor = few;
    db.query = query;
    // Tage, die es nicht gibt, zählen als „ohne Frist“
    const dues = [], days = ['2027-02-28', '2027-02-31', '2027-99-99', ['2027-02-28']];
    db.tx = async (fn) => fn({ query: async (sql, args) => (/INSERT INTO reviews /.test(sql) && dues.push(args[3]), { rows: /RETURNING id/.test(sql) ? [{ id: 1 }] : [] }) });
    for (const due of days) await reviews.create(meta(b), user, 'owner', { elementId: 'f', reviewers: ['2'], due }, null, null);
    assert.deepStrictEqual(dues, ['2027-02-28', '', '', '']);
    b.elements.set('k', { id: 'k', type: 'comment', x: 0, y: 0, z: 1, thread: [{ id: 'm', uid: '1', author: 'O', text: 'x', ts: 1 }], resolved: false });
    db.one = async () => ({ id: '2', username: 'P', role: 'user' });
    const tasks = [];
    for (const due of days) {
      await require('../lib/comments').apply(b, { op: 'comment', action: 'task', id: 'k', assigneeId: '2', due }, { user: { ...user, color: '#000' }, client: { role: 'owner', uid: '1', user: { name: 'O' } }, origin: null });
      tasks.push(b.elements.get('k').task.due);
    }
    assert.deepStrictEqual(tasks, dues, 'Aufgaben im Kommentar ebenso');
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

/* ---- Konto gelöscht, Board zurückgeholt, Fristen ---- */
async function leaving({ board, frame }) {
  const reviews = require('../lib/reviews'), setup = require('../lib/setup'), real = { one: db.one, query: db.query, tx: db.tx, patient: db.patient };
  const status = (fn) => fn().then(() => 200, (e) => e.status || 500);
  try {
    // Prüfung: Die Ablehnung eines gelöschten Kontos bleibt mit Namen und Begründung und zählt weiter
    const b = board([frame('f', 0)]), row = { id: '1', board_id: b.id, element_id: 'f', note: '', due: '', created_by: '1', restricted: false, locked: false, round: 1, created_at: new Date() };
    const gone = { review_id: '1', user_id: null, user_name: 'Weg', name: 'Weg', color: null, decision: 'rejected', comment: 'zu lang', decided_at: new Date(), content_hash: 'x' };
    let people = [{ review_id: '1', user_id: '2', name: 'P2', decision: 'approved', comment: '', decided_at: new Date(), content_hash: 'x' }, gone];
    const asked = [];
    db.query = async (sql, args) => {
      asked.push(sql);
      if (/FROM reviews r/.test(sql)) return { rows: [row] };
      // Ohne LEFT JOIN fände die Datenbank das gelöschte Konto nicht
      if (/^\s*SELECT .*FROM review_people/s.test(sql)) return { rows: people.filter((p) => p.user_id || (/LEFT JOIN users/.test(sql) && !/IS NOT NULL/.test(sql))) };
      return { rows: [], rowCount: 0, args };
    };
    db.one = async (sql) => (/FROM reviews/.test(sql) ? row : null);
    const [r] = await reviews.list(b.id, { id: '1' }, 'owner');
    assert.deepStrictEqual([r.status, r.people.map((p) => [p.id, p.name, p.comment].join('/')).join()], ['rejected', '2/P2/,/Weg/zu lang'], 'Ablehnung eines gelöschten Kontos');
    // Erneut vorlegen: Das gelöschte Konto kommt in die Runde und wartet danach auf nichts. Ohne andere Prüfende geht es nicht.
    const done = [];
    db.tx = async (fn) => fn({ query: async (sql) => (done.push(sql.replace(/\s+/g, ' ')), { rows: /SELECT round, note/.test(sql) ? [{ round: 1, note: '' }] : /RETURNING id|SELECT 1/.test(sql) ? [{ id: 1 }] : [] }) });
    assert.strictEqual(await status(() => reviews.restart({ id: b.id, name: 'B' }, { id: '1', username: 'O' }, 'owner', '1', {}, null, null)), 200);
    const at = (re) => done.findIndex((sql) => re.test(sql));
    assert.ok(at(/INSERT INTO review_round_people .*user_name/) >= 0 && at(/DELETE FROM review_people .*user_id IS NULL/) > at(/INSERT INTO review_round_people/) && at(/UPDATE review_people SET decision = NULL/) > at(/DELETE FROM review_people/), done.join('\n'));
    people = [gone];
    assert.strictEqual(await status(() => reviews.restart({ id: b.id, name: 'B' }, { id: '1', username: 'O' }, 'owner', '1', {}, null, null)), 409, 'niemand mehr da, der prüft');

    // Papierkorb: Was während des Aufräumens zurückgeholt wird, bleibt samt dem, was jemand schon wieder offen hat
    const back = board([frame('f', 0)]), trash = new Set(['faellig', back.id]), left = new Set(trash);
    const drop = (sql, [id]) => {
      if (/deleted_at/.test(sql) && !trash.has(id)) return [];
      left.delete(id);
      trash.delete(back.id); // „Wiederherstellen“, während das erste gelöscht wird
      return [{ id }];
    };
    const noted = [];
    db.query = async (sql, args) => (/INTO audit_log/.test(sql) && noted.push(args), { rows: /^DELETE FROM boards/.test(sql) ? drop(sql, args) : /^SELECT id FROM boards WHERE deleted_at/.test(sql) ? [{ id: 'faellig' }, { id: back.id }] : [], rowCount: 0 });
    db.one = async (sql, args) => (/^DELETE FROM boards/.test(sql) ? drop(sql, args)[0] || null : null);
    assert.deepStrictEqual([await boards.purgeTrash(30), [...left].join(), !!back.removed, boards.cache.get(back.id) === back], [1, back.id, false, true], 'zurückgeholtes Board');
    assert.deepStrictEqual(noted.map((a) => [a[0], a[5]]), [['board_deleted', { board: 'faellig', reason: 'expired' }]], 'endgültig Gelöschtes steht im Sicherheitsprotokoll');
    assert.strictEqual(await boards.remove(back.id, { trashed: 0 }), false, 'endgültig löschen im zweiten Fenster');
    await boards.discard(back.id, '1'); // halb angelegt, nie im Papierkorb
    assert.strictEqual(left.size, 0, 'halb angelegtes Board');

    // Fristen für Benachrichtigungen und Anfragen gehören zu dem, was gleich nach dem Start läuft
    const ran = [];
    db.query = db.patient = async (sql, args) => (ran.push(`${/FROM (\w+)/.exec(sql)[1]} ${args[0]}`), { rows: [], rowCount: 0 });
    for (const what of ['Benachrichtigungen', 'Zugriffsanfragen']) await setup.HOURLY.find(([name]) => name === what)[1]();
    assert.deepStrictEqual(ran, ['notifications 90', 'access_requests 30']);
  } finally {
    Object.assign(db, real);
  }
}

module.exports = async (tools) => {
  await tickets(tools);
  await threeWay(tools);
  await replaced(tools);
  await lists(tools);
  await leaving(tools);
};
