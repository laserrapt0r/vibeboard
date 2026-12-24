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
    // Zwischen dem Aufruf und der Transaktion vergeht Zeit: change ändert so lange Rechte oder Inhalt
    const copy = async ({ role = 'viewer', policy = 'all', during = () => {}, late = () => {} } = {}) => {
      const b = board([frame('f', 0), card('drin', { x: 10, y: 10, w: 100, h: 50 }), card('offen', { x: 900 })]);
      const now = { role, policy, status: 'active' };
      let removed = [];
      const c = { query: async (sql, args) => {
        if (/SELECT \* FROM users/.test(sql)) return { rows: now.status === 'active' ? [{ id: '7', role: 'user' }] : [] };
        if (/^SELECT b\.id, b\.name/.test(sql)) return { rows: now.role ? [{ id: b.id, name: b.name, owner_id: '1', link_access: 'private', member_role: now.role, copy_policy: now.policy }] : [] };
        if (/^SELECT id FROM elements/.test(sql)) return { rows: ['f', 'drin', 'offen'].map((id) => ({ id })) };
        if (/^DELETE FROM elements WHERE board_id = \$1 AND id = ANY/.test(sql)) removed = args[1];
        if (/COALESCE\(sum\(size\)/.test(sql)) late(b, now); // Dateien werden kopiert
        return { rows: /sum\(/.test(sql) ? [{ n: 0 }] : [], rowCount: 0 };
      } };
      storage.run = async (uid, work) => {
        during(b, now);
        return work(c, async () => {});
      };
      const s = await status(() => boards.duplicate(b.id, { id: '7' }));
      return { s, removed: removed.join() };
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
      'Kopieren eingeschränkt': (b, now) => (now.policy = 'editors'), 'Inkognito-Modus': (b) => (b.session.incognito = { active: true }),
    })) {
      assert.strictEqual((await copy({ during: change })).s, 409, `Duplizieren, davor: ${what}`);
      assert.strictEqual((await copy({ late: change })).s, 409, `Duplizieren, währenddessen: ${what}`);
    }
    assert.strictEqual((await copy({ late: hide })).s, 409, 'währenddessen verborgen');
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
      const now = { role: 'editor' };
      let forgot = 0, checks = 0;
      req._forget = () => forgot++;
      const check = async () => {
        checks++;
        if (!now.role) throw new http.HttpError(403, 'nein');
        return now.role;
      };
      await http.guarded(req, 'k', check, (r) => r);
      setTimeout(() => (now.role = after), 5);
      const s = await status(async () => {
        await http.readJson(req);
        if (recheck) await http.recheck(req);
      });
      return [s, checks, forgot].join();
    };
    assert.strictEqual(await attempt(250, 'editor'), '200,2,1', 'unverändert: geht durch, einmal nachgeprüft');
    assert.strictEqual(await attempt(250, null), '403,2,1', 'entzogen, während der Körper unterwegs war');
    assert.strictEqual(await attempt(250, 'viewer'), '409,2,1', 'andere Rolle: Was die Route sich gemerkt hat, gilt nicht mehr');
    assert.strictEqual(await attempt(20, 'viewer', { recheck: true }), '409,2,1', 'ausdrückliche Nachprüfung');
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
    }
  }

  /* ---- Aktivitätsverlauf: kein Auszug von dem, was inzwischen verborgen ist ---- */
  {
    const activity = require('../lib/activity'), deleted = require('../lib/deleted-elements');
    const table = [], gone = [];
    db.one = async (sql, args) => {
      if (!/INSERT INTO board_activity/.test(sql)) return null;
      table.push({ id: table.length + 1, user_id: null, element_id: args[5], label: args[7], kind: args[4], count: 1, at: new Date() });
      return { id: table.length };
    };
    db.query = async (sql, args) => {
      if (/^UPDATE board_activity SET label/.test(sql)) for (const r of table) if (args[1].includes(r.element_id)) r.label = '';
      if (/^UPDATE board_activity SET count/.test(sql)) table.find((r) => r.id === args[0]).label = args[2];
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
  const late = async (p, routes, what, take, giveBack, least) => {
    let held = 0;
    const open = routes.filter((r) => !AT_ONCE.has(r.key));
    for (let i = 0; i < open.length; i += 10) {
      const part = open.slice(i, i + 10).map((r) => ({ r, s: slow(BASE, p, r.method, fill(r, ids), bodyOf(r)) }));
      await sleep(500);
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
  await leave();
  console.log(`Entzug während der Anfrage: ${n1} Routen mit gesperrtem Konto, ${n2} nach dem Entfernen vom Board`);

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
    check(seen.status === 200 && !seen.text.includes(mark) && (await viewer.call('GET', url)).text.includes(`${mark}-TEAM`), 'Gast erfährt den Namen des Teams');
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
}

// Zuletzt: Danach sind alle lokalen Sitzungen außer denen der Administration beendet
async function accounts({ BASE, PASSWORD, Person, admin, scimToken, login, check, auditEntry }) {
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
  check(trail.join(' ') === 'disabled,scim active, disabled,admin disabled,admin disabled,admin disabled,admin active,', `SCIM und Sperren der Administration → ${trail.join(' ')}`);
  check(await auditEntry(admin, 'scim_user_enabled', () => true), 'SCIM: Entsperren fehlt im Protokoll');

  /* ---- Abgleich abgeschaltet, Zugriffstoken widerrufen: während der Körper noch unterwegs ist ---- */
  const change = JSON.stringify({ Operations: [{ op: 'replace', path: 'displayName', value: 'Zu spät' }] });
  const s = slow(BASE, null, 'PATCH', `/scim/v2/Users/${uid}`, change, bearer);
  await sleep(500);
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
  await sleep(500);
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
}

module.exports = { inMemory, live, accounts };
