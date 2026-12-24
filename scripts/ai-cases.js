'use strict';
// KI-Funktionen ohne Internet und ohne Datenbank: Adressen und Einstellungen, Weg zum Anbieter, feindliche Antworten, was hinausgeht und was zurückkommt.
// Gegenstelle ist scripts/fake-ai.js. Rechte aller Rollen über den echten Server prüft scripts/test-access.js. Aufgerufen von scripts/test-link-preview.js.
const assert = require('assert');
const { EventEmitter } = require('events');
const provider = require('../lib/ai-provider');
const ai = require('../lib/ai');
const auth = require('../lib/auth');
const boards = require('../lib/boards');
const boardClasses = require('../lib/board-classes');
const externals = require('../lib/externals');
const notify = require('../lib/notify');
const settings = require('../lib/settings');
const { fakeAi } = require('./fake-ai');

const KEY = 'MARKE-KI-SCHLUESSEL';
const coded = (code) => (e) => {
  assert.ok(!`${e.message} ${e.stack} ${JSON.stringify(e)}`.includes(KEY), 'Schlüssel im Fehler');
  assert.ok(!/GEHEIM/.test(e.message), 'Fehlertext des Anbieters weitergegeben');
  return e.code === code && e.status === 424;
};

module.exports = async () => {
  /* ---- Adressen und Einstellungen ---- */
  const base = (url, kind = 'openai', internal = false) => provider.cleanBase(url, kind, internal);
  assert.strictEqual(base('https://ki.example.org/v1/'), 'https://ki.example.org/v1');
  assert.strictEqual(base('https://ki.example.org/v1/chat/completions'), 'https://ki.example.org/v1');
  for (const u of ['https://ki.example.org', 'https://ki.example.org/', 'https://ki.example.org/v1', 'https://ki.example.org/v1/messages']) assert.strictEqual(base(u, 'anthropic'), 'https://ki.example.org');
  assert.strictEqual(base('http://10.0.0.5:8000/v1', 'openai', true), 'http://10.0.0.5:8000/v1');
  for (const u of ['http://ki.example.org/v1', 'ftp://ki.example.org', 'https://a:b@ki.example.org', 'https://ki.example.org/?key=1', 'https://ki.example.org/#x', '', 'x', null, {}]) assert.throws(() => base(u), undefined, String(u));
  await assert.rejects(provider.NET.resolve('10.1.2.3', false), undefined, 'intern nur, wenn es so eingetragen ist');
  for (const h of ['127.0.0.1', 'localhost', '169.254.169.254', '[::1]']) await assert.rejects(provider.NET.resolve(h, true), undefined, h);

  const fake = await fakeAi({ key: KEY }), realResolve = provider.NET.resolve;
  const cfg = { enabled: true, kind: 'openai', baseUrl: `${fake.url}/v1`, internal: true, model: 'probe-1', aiKey: KEY, timeoutSeconds: 1, hourPerson: 1000, hourTotal: 10000, parallel: 4, dayPerson: 1e8, dayTotal: 1e9 };
  provider.NET.resolve = async () => ({ address: '127.0.0.1', family: 4 });

  /* ---- Weg zum Anbieter ---- */
  const q = { system: 'Form: {"ok":true}', user: 'x\n\nDATA-000000000000000000000000\n["a"]\nDATA-000000000000000000000000' };
  const ask = (c = {}, signal) => provider.ask({ ...cfg, ...c }, { ...q, signal });
  assert.strictEqual(await ask(), '{"ok":true}');
  assert.deepStrictEqual([fake.seen[0].url, fake.seen[0].headers.authorization, Object.keys(fake.seen[0].body).sort().join()], ['/v1/chat/completions', `Bearer ${KEY}`, 'messages,model,stream']);
  assert.strictEqual(await ask({ kind: 'anthropic', baseUrl: fake.url }), '{"ok":true}');
  assert.deepStrictEqual([fake.seen[1].url, fake.seen[1].headers['x-api-key'], !!fake.seen[1].headers['anthropic-version'], fake.seen[1].headers.authorization], ['/v1/messages', KEY, true, undefined]);
  assert.deepStrictEqual(Object.keys(fake.seen[1].body).sort(), ['max_tokens', 'messages', 'model', 'system'], 'keine Werkzeuge, nichts Überflüssiges');
  await assert.rejects(ask({ aiKey: 'falsch' }), coded('ai_refused'));

  const raw = (status, head, body) => (_a, res) => {
    res.writeHead(status, head);
    res.end(body);
    return true;
  };
  const chat = (choice) => raw(200, {}, JSON.stringify({ choices: [choice] }));
  const other = await fakeAi();
  for (const [what, answer, code] of [
    ['Weiterleitung', raw(307, { Location: `${other.url}/v1/chat/completions` }, ''), 'ai_redirect'],
    ['Weiterleitung ins eigene Netz', raw(302, { Location: 'http://169.254.169.254/' }, ''), 'ai_redirect'],
    ['Fehlertext mit Inhalt', raw(400, {}, `GEHEIM ${KEY}`), 'ai_refused'],
    ['Kontingent', raw(429, {}, 'GEHEIM'), 'ai_refused'],
    ['Störung', raw(500, {}, 'GEHEIM'), 'ai_refused'],
    ['kein JSON', raw(200, {}, '<html>GEHEIM'), 'ai_answer'],
    ['leer', raw(200, {}, ''), 'ai_answer'],
    ['anderes JSON', raw(200, {}, 'null'), 'ai_answer'],
    ['ohne Auswahl', raw(200, {}, '{"choices":[]}'), 'ai_answer'],
    ['Werkzeugaufruf', chat({ finish_reason: 'tool_calls', message: { content: null, tool_calls: [{ function: { name: 'x' } }] } }), 'ai_answer'],
    ['abgeschnitten', chat({ finish_reason: 'length', message: { content: '{"ok":true}' } }), 'ai_answer'],
    ['abgelehnt', chat({ finish_reason: 'content_filter', message: { content: '' } }), 'ai_declined'],
    ['gepackt', raw(200, { 'Content-Encoding': 'gzip' }, 'x'), 'ai_answer'],
    ['angekündigt zu groß', raw(200, { 'Content-Length': 5e6 }, ''), 'ai_answer'],
    ['endlos', (_a, res) => {
      const more = () => !res.destroyed && res.write('x'.repeat(65536), () => setImmediate(more));
      res.writeHead(200);
      more();
      return true;
    }, 'ai_answer'],
    ['abgerissen', (_a, res) => {
      res.writeHead(200, { 'Content-Length': 100 });
      res.write('{', () => res.destroy());
      return true;
    }, 'ai_unreachable'],
    ['schweigt', () => true, 'ai_late'],
    ['tröpfelt', (_a, res) => {
      res.writeHead(200);
      const t = setInterval(() => res.write(' '), 100);
      res.on('close', () => clearInterval(t));
      return true;
    }, 'ai_late'],
  ]) {
    fake.answer = answer;
    await assert.rejects(ask(), coded(code), what);
  }
  assert.strictEqual(other.seen.length, 0, 'Weiterleitung befolgt');
  const block = (over) => raw(200, {}, JSON.stringify({ stop_reason: 'end_turn', content: [{ type: 'text', text: '{"ok":true}' }], ...over }));
  for (const [over, code] of [[{ stop_reason: 'refusal' }, 'ai_declined'], [{ stop_reason: 'max_tokens' }, 'ai_answer'], [{ stop_reason: 'tool_use' }, 'ai_answer'], [{ content: 'x' }, 'ai_answer'], [{ content: [{ type: 'thinking', thinking: 'GEHEIM' }] }, 'ai_answer']]) {
    fake.answer = block(over);
    await assert.rejects(ask({ kind: 'anthropic', baseUrl: fake.url }), coded(code), JSON.stringify(over));
  }
  fake.answer = block({ content: [{ type: 'thinking', thinking: 'x' }, { type: 'text', text: '{"ok":' }, { type: 'text', text: 'true}' }] });
  assert.strictEqual(await ask({ kind: 'anthropic', baseUrl: fake.url }), '{"ok":true}');
  // Abbruch durch die Person beendet auch die Verbindung zum Anbieter
  let closed;
  const gone = new Promise((r) => (closed = r));
  const stop = new AbortController();
  fake.answer = (_a, res) => {
    res.on('close', closed);
    setImmediate(() => stop.abort());
    return true;
  };
  await assert.rejects(ask({ timeoutSeconds: 30 }, stop.signal), coded('ai_unreachable'));
  await gone;
  fake.answer = null;

  /* ---- Ganzer Weg mit nachgebautem Board ---- */
  const real = { requireUser: auth.requireUser, freshUser: auth.freshUser, access: boards.access, load: boards.load, get: settings.get, allows: boardClasses.assertAllows, people: notify.boardPeople, visibleOn: externals.visibleOn };
  const me = { id: '7', role: 'user', name: 'MARKE-PERSON' }, els = [
    { id: 'n1', type: 'sticky', text: 'Erste Notiz', author: 'MARKE-AUTOR', z: 1 },
    { id: 'n2', type: 'sticky', text: 'Zweite\nNotiz', back: 'Rückseite', z: 2 },
    { id: 'n3', type: 'sticky', text: 'Dritte Notiz', z: 3 },
    { id: 'privat', type: 'sticky', text: 'MARKE-PRIVAT', priv: '7', z: 4 }, // sogar das eigene Private bleibt hier
    { id: 'fremd', type: 'sticky', text: 'MARKE-FREMD', priv: '8', z: 5 },
    { id: 'karte', type: 'card', title: 'Karte', description: 'Beschreibung', assignee: 'MARKE-ZUSTAENDIG', z: 6 },
    { id: 'tab', type: 'table', rows: 2, cols: 2, cells: [['Kopf', 'Summe'], ['Wert', '=1+1']], z: 7 },
    { id: 'kopie', type: 'synced', syncRef: 'MARKE-VERWEIS', z: 8 },
    { id: 'doc', type: 'doc', title: 'MARKE-DOKUMENT', excerpt: 'MARKE-DOKUMENT', z: 9 },
    { id: 'datei', type: 'file', name: 'MARKE-DATEI.pdf', z: 10 },
    { id: 'code', type: 'code', text: 'MARKE-CODE', z: 11 },
  ];
  const b = { id: 'brett', elements: new Map(els.map((e) => [e.id, e])), session: {} };
  let role = 'editor', board = { id: 'brett', name: 'MARKE-BOARD', copy_policy: 'all' }, now = cfg;
  auth.requireUser = auth.freshUser = async () => me;
  boards.access = async () => ({ board, role });
  boards.load = async () => b;
  settings.get = async () => ({ ai: now });
  boardClasses.assertAllows = async () => {};
  const res = () => Object.assign(new EventEmitter(), { writableFinished: false, destroyed: false });
  const req = { headers: {} }, all = els.map((e) => e.id);
  const show = (action, ids = all) => ai.preview(req, 'brett', { action, ids });
  const run = async (action, more = {}, ids = all) => {
    const p = await show(action, ids);
    return ai.run(req, res(), 'brett', { action, ids, stand: p.stand, service: p.service, ...more });
  };
  try {
    // Genau das Gezeigte geht hinaus, und nichts davon ist privat oder nennt Personen
    const before = fake.seen.length, p = await show('summary');
    assert.deepStrictEqual([p.host, p.model, p.elements, p.texts.length], [fake.host, 'probe-1', 5, 10]);
    assert.strictEqual(fake.seen.length, before, 'Vorschau sendet schon');
    assert.ok(!/MARKE/.test(JSON.stringify(p)), 'Vorschau zeigt Privates, Namen oder den Schlüssel');
    const sum = await run('summary');
    assert.deepStrictEqual(sum, { themes: [{ title: 'Zusammengefasst', points: ['10 Texte'] }], steps: ['Termin machen'] });
    assert.deepStrictEqual(fake.seen.at(-1).data, p.texts, 'gesendet wird etwas anderes als gezeigt');
    assert.ok(!/MARKE|brett|"n1"/.test(fake.seen.at(-1).raw), 'Kennungen oder Privates beim Anbieter');
    // Geändert oder anderer Dienst: nichts geht hinaus
    const sent = fake.seen.length;
    for (const over of [{ stand: 'x' }, { stand: undefined }, { service: 'andere' }, { service: undefined }]) await assert.rejects(run('summary', over), (e) => e.status === 409 && e.code === 'ai_changed');
    for (const over of [{ ids: ['privat', 'fremd', 'kopie', 'doc', 'datei', 'code', 'gibtsnicht', '__proto__'] }]) await assert.rejects(show('summary', over.ids), (e) => e.status === 400 && e.code === 'ai_empty');
    for (const ids of [null, [], 'n1', [1], [{}], ['x'.repeat(65)], Array(1001).fill('n1')]) await assert.rejects(show('summary', ids), (e) => e.status === 400);
    for (const [action, more] of [['tun', {}], ['constructor', {}], ['group', {}], ['group', { by: 'x' }], ['translate', {}], ['translate', { lang: 'constructor' }], ['translate', { lang: 'xx' }]]) await assert.rejects(ai.run(req, res(), 'brett', { action, ids: all, stand: 'x', service: p.service, ...more }), (e) => e.status === 400, action);
    b.elements.set('riesig', { id: 'riesig', type: 'text', text: 'a'.repeat(60001) });
    await assert.rejects(show('summary', ['riesig']), (e) => e.status === 413);
    assert.strictEqual(fake.seen.length, sent);

    // Gruppieren: Vergessenes, Doppeltes und Erfundenes
    const notes = ['n1', 'n2', 'n3'];
    assert.deepStrictEqual(await run('group', { by: 'theme' }), { groups: [{ title: 'Erste Gruppe', ids: ['n1', 'n2'] }], rest: ['n3'] });
    assert.deepStrictEqual(await run('group', { by: 'mood' }), { groups: [{ title: 'positive', ids: ['n1'] }, { title: 'negative', ids: ['n2', 'n3'] }], rest: [] });
    fake.answer = () => ({ groups: [{ title: 'A @anna', notes: [2, 2, 99, 0, -1, 1.5, 'n1', '1'] }, { title: 'B', notes: [2, 3] }, { title: '', notes: [1] }, { title: 'Leer', notes: [] }] });
    assert.deepStrictEqual(await run('group', { by: 'theme' }, notes), { groups: [{ title: 'A anna', ids: ['n2'] }, { title: 'B', ids: ['n3'] }], rest: ['n1'] });
    await assert.rejects(run('group', { by: 'theme' }, ['n1', 'karte']), (e) => e.code === 'ai_empty', 'eine einzelne Notiz');

    // Übersetzen: nur bekannte Nummern, Formeln bleiben, Fehlendes wird gezählt
    fake.answer = null;
    const t = await run('translate', { lang: 'en' });
    assert.ok(t.missing === 0 && !t.texts.some((x) => x.from.startsWith('=')) && t.texts.every((x) => x.text === `EN ${x.from}`));
    assert.deepStrictEqual(t.texts.filter((x) => x.id === 'n2').map((x) => x.key), ['text', 'back']);
    assert.deepStrictEqual(t.texts.filter((x) => x.id === 'tab').map((x) => x.key), ['0.0', '0.1', '1.0']);
    fake.answer = () => ({ texts: [{ n: 1, text: 'One\u0000\u202e' }, { n: 1, text: 'doppelt' }, { n: 9, text: 'x' }, { n: 2, text: 'y'.repeat(9999) }, { n: 'x', text: 'x' }, null] });
    assert.deepStrictEqual(await run('translate', { lang: 'en' }, ['n1', 'n3']), { texts: [{ id: 'n1', key: 'text', from: 'Erste Notiz', text: 'One' }], missing: 1 });

    // Unbrauchbares ergibt einen Fehler, nie ein halbes Ergebnis
    for (const [action, more, bad] of [
      ['summary', {}, 'Gern! Hier ist die Zusammenfassung.'], ['summary', {}, '[]'], ['summary', {}, '{"themes":'], ['summary', {}, { themes: 'x' }], ['summary', {}, { themes: [], steps: [] }], ['summary', {}, { themes: [{ title: 'x', points: [{}] }] }],
      ['summary', {}, { themes: Array(21).fill({ title: 'x', points: [] }) }], ['summary', {}, { themes: [{ title: 'x'.repeat(121), points: [] }] }],
      ['group', { by: 'theme' }, { groups: [] }], ['group', { by: 'theme' }, { groups: [{ title: 'x', notes: [99] }] }], ['group', { by: 'mood' }, { groups: [{ title: 'wütend', notes: [1] }] }], ['group', { by: 'theme' }, { groups: { length: 1 } }],
      ['translate', { lang: 'en' }, { texts: [] }], ['translate', { lang: 'en' }, { texts: [{ n: 99, text: 'x' }] }],
    ]) {
      fake.answer = () => bad;
      await assert.rejects(run(action, more), (e) => e.status === 424 && e.code === 'ai_answer', JSON.stringify(bad).slice(0, 80));
    }
    fake.answer = () => '```json\n{"themes":[{"title":"<img src=x>","points":["@anna macht das"]}]}\n```';
    assert.deepStrictEqual(await run('summary'), { themes: [{ title: '<img src=x>', points: ['anna macht das'] }], steps: [] }, 'nur Text, und niemand wird benachrichtigt');

    /* ---- Diagramm und Mindmap ---- */
    fake.answer = null;
    const draw = (kind, more = {}) => ai.diagram(req, res(), 'brett', { kind, text: 'Ein Ablauf', service: p.service, ...more });
    const first = await draw('flow');
    assert.deepStrictEqual(first, { kind: 'flow', source: 'flowchart TD\n  A[Start] --> B[Ende]' });
    assert.ok((await draw('flow', { previous: first.source })).source.endsWith('C[Neu]'));
    assert.deepStrictEqual(await draw('mindmap'), { kind: 'mindmap', source: 'Mitte\n  Links\n  Rechts' });
    for (const over of [{ kind: 'bild' }, { kind: 'constructor' }, { text: '' }, { text: 'x'.repeat(4001) }, { text: 5 }, { previous: 'x'.repeat(20001) }]) await assert.rejects(draw('flow', over), (e) => e.status === 400, JSON.stringify(over).slice(0, 40));
    fake.answer = () => ({ code: '\n%% Kommentar\nflowchart TD\n  A --> B\n  click A "https://boese.example.org"\n' });
    assert.strictEqual((await draw('flow')).source, 'flowchart TD\n  A --> B');
    for (const code of ['sequenceDiagram\n A->>B: x', '<script>', '', 5, 'flowchart TD\n' + 'A-->B\n'.repeat(700), 'flowchart TD' + ' '.repeat(20001)]) {
      fake.answer = () => ({ code });
      await assert.rejects(draw('flow'), (e) => e.code === 'ai_answer', String(code).slice(0, 30));
    }
    for (const nodes of [[], [{ depth: 1, text: 'x' }], [{ depth: 0, text: 'x' }, { depth: 0, text: 'y' }], [{ depth: 0, text: 'x' }, { depth: 2, text: 'y' }], [{ depth: 0, text: '' }], [{ depth: '0', text: 'x' }], Array(301).fill({ depth: 0, text: 'x' }), 'x', null]) {
      fake.answer = () => ({ nodes });
      await assert.rejects(draw('mindmap'), (e) => e.code === 'ai_answer', JSON.stringify(nodes)?.slice(0, 60));
    }

    // Klickanweisungen an jeder Stelle, und nichts davon benachrichtigt jemanden
    fake.answer = () => ({ code: 'flowchart TD; click A "https://boese.example.org"\n  A["Erst; click hier"] --> B[@Anna (@Anna mail@anna.de]; click B "javascript:alert(1)" ; B --> C\n  Click C href "x"\n  click --> A' });
    assert.strictEqual((await draw('flow')).source, 'flowchart TD\n  A["Erst; click hier"] --> B[Anna (Anna mail＠anna.de]; B --> C\n  click --> A');
    fake.answer = () => ({ code: 'classDiagram\n  A <|-- B; link A "https://boese.example.org"\n  callback A "f"\n  link --> B' });
    assert.strictEqual((await draw('class')).source, 'classDiagram\n  A <|-- B\n  link --> B');
    fake.answer = () => ({ code: 'sequenceDiagram\n  A->>B: Hallo; link A: Seite @ https://boese.example.org\n  links A: {"x": "https://boese.example.org"}\n  link->>A: ja' });
    assert.strictEqual((await draw('sequence')).source, 'sequenceDiagram\n  A->>B: Hallo\n  link->>A: ja');

    /* ---- Erwähnungen, gemessen mit der Erkennung selbst ---- */
    const people = [{ id: '1', displayName: 'Anna' }, { id: '2', displayName: 'Anna Meier' }, { id: '3', displayName: 'Firma' }];
    const told = (v) => [...notify.mentionedIds(JSON.stringify(v), people)];
    fake.answer = () => ({ themes: [{ title: 'Für (@Anna)', points: ['@Anna direkt', 'x\u200c@Anna', '„@Anna Meier“ macht es', 'a,@anna', 'info@firma.de', '@@Anna', '\u202e@Anna'] }], steps: ['→@AnnaMeier'] });
    const calm = await run('summary');
    assert.ok(!told(calm).length && !JSON.stringify(calm).includes('@') && calm.themes[0].points.includes('info＠firma.de'), JSON.stringify(calm));
    fake.answer = () => ({ nodes: [{ depth: 0, text: '(@Anna' }, { depth: 1, text: 'an info@firma.de' }] });
    assert.strictEqual((await draw('mindmap')).source, '(Anna\n  an info＠firma.de');
    notify.boardPeople = async () => people;
    externals.visibleOn = async (_b, _u, list) => list;
    b.elements.set('ruf', { id: 'ruf', type: 'sticky', text: 'Bitte @Anna, prüfen: info@firma.de' });
    for (const [answer, want] of [['Please @Anna, check: info@firma.de', 'Please @Anna, check: info@firma.de'], ['@Firma: please @Anna.', 'Firma: please @Anna.'], ['Please @Anna Meier', 'Please Anna Meier']]) {
      fake.answer = () => ({ texts: [{ n: 1, text: answer }] });
      assert.strictEqual((await run('translate', { lang: 'en' }, ['ruf'])).texts[0].text, want);
    }

    /* ---- Lange Antworten ---- */
    const stack = 'a' + '\u0301\u0316'.repeat(100000);
    for (const [action, more, bad] of [['translate', { lang: 'en' }, { texts: [{ n: 1, text: stack }] }], ['summary', {}, { themes: [{ title: stack, points: [] }] }], ['summary', {}, { themes: [], steps: ['x'], pad: 'x'.repeat(ai.MAX.answer) }]]) {
      fake.answer = () => bad;
      const since = performance.now();
      await assert.rejects(run(action, more, ['n1']), (e) => e.code === 'ai_answer', action);
      assert.ok(performance.now() - since < 1000, `${action}: ${Math.round(performance.now() - since)} ms`);
    }

    /* ---- Was sich während der Anfrage ändert ---- */
    const during = (change, back) => async () => {
      fake.answer = () => {
        change();
        return undefined;
      };
      try {
        return await run('summary', {}, notes);
      } finally {
        back();
      }
    };
    const n1 = b.elements.get('n1');
    for (const [i, id] of notes.entries()) b.elements.set(id, { ...b.elements.get(id), x: i * 200, y: 0, w: 100, h: 100 });
    for (const [what, go, status] of [
      ['Recht entzogen', during(() => (role = 'viewer'), () => (role = 'editor')), 403],
      ['Zugriff entzogen', during(() => (role = null), () => (role = 'editor')), 403],
      ['Kopieren gesperrt', during(() => (board = { ...board, copy_policy: 'owner' }), () => (board = { ...board, copy_policy: 'all' })), 403],
      ['auf dem Board abgeschaltet', during(() => (board = { ...board, ai_off: true }), () => (board = { ...board, ai_off: false })), 403],
      ['insgesamt abgeschaltet', during(() => (now = { ...cfg, enabled: false }), () => (now = cfg)), 403],
      ['Dienst gewechselt', during(() => (now = { ...cfg, baseUrl: 'https://neu.example.org' }), () => (now = cfg)), 409],
      ['Modell gewechselt', during(() => (now = { ...cfg, model: 'probe-2' }), () => (now = cfg)), 409],
      ['Pfad gewechselt', during(() => (now = { ...cfg, baseUrl: `${fake.url}/v2` }), () => (now = cfg)), 409],
      ['Notiz in verborgenem Bereich', during(() => b.elements.set('zu', { id: 'zu', type: 'frame', concealed: true, x: -50, y: -50, w: 5000, h: 5000 }), () => b.elements.delete('zu')), 409],
      ['Notiz privat', during(() => b.elements.set('n1', { ...n1, priv: '7' }), () => b.elements.set('n1', n1)), 409],
      ['abgemeldet', during(() => (auth.freshUser = async () => null), () => (auth.freshUser = auth.requireUser)), 401],
    ]) await assert.rejects(go(), (e) => e.status === status, what);
    fake.answer = null;
    assert.ok(await run('summary', {}, notes), 'danach geht es wieder');

    /* ---- Grenzen ---- */
    let free;
    const held = new Promise((r) => (free = r)), arrived = new Promise((r) => (fake.answer = async () => {
      r();
      await held;
      return undefined;
    }));
    const slow = run('summary', {}, notes);
    await arrived;
    await assert.rejects(run('summary', {}, notes), (e) => e.status === 429, 'zwei Vorgänge derselben Person');
    now = { ...cfg, parallel: 1 };
    me.id = '9';
    await assert.rejects(run('summary', {}, notes), (e) => e.status === 429, 'mehr gleichzeitige Vorgänge als erlaubt');
    free();
    me.id = '7';
    await slow;
    fake.answer = null;
    for (const less of [{ dayPerson: 1000 }, { dayTotal: 1000 }]) {
      now = { ...cfg, ...less };
      await assert.rejects(run('summary', {}, notes), (e) => e.status === 429 && e.code === 'ai_limit', JSON.stringify(less));
    }
    now = { ...cfg, hourPerson: 2 };
    me.id = '11';
    await run('summary', {}, notes);
    await run('summary', {}, notes);
    await assert.rejects(run('summary', {}, notes), (e) => e.status === 429, 'Anfragen je Stunde');
    // Verbindungstest: ohne Boardinhalt, ohne Fehlertext des Anbieters
    now = cfg;
    assert.deepStrictEqual(await ai.test(res()), { ok: true });
    fake.answer = raw(400, {}, 'GEHEIM');
    const failed = await ai.test(res());
    assert.ok(failed.ok === false && failed.status === 400 && !/GEHEIM/.test(failed.error));
    now = { ...cfg, aiKey: '', lost: ['aiKey'] };
    const n = fake.seen.length;
    await assert.rejects(run('summary', {}, notes), (e) => e.status === 424, 'Schlüssel nicht lesbar');
    assert.strictEqual(fake.seen.length, n, 'ohne Schlüssel weitergemacht');
  } finally {
    Object.assign(auth, { requireUser: real.requireUser, freshUser: real.freshUser });
    Object.assign(boards, { access: real.access, load: real.load });
    settings.get = real.get;
    notify.boardPeople = real.people;
    externals.visibleOn = real.visibleOn;
    boardClasses.assertAllows = real.allows;
    provider.NET.resolve = realResolve;
    await Promise.all([fake.close(), other.close()]);
  }
};
