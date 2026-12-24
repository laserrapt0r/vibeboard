'use strict';
// Prüft Dokumente auf dem Board: Aufbau des Textes, Markdown hin und zurück, Bearbeiten von Zeilen (public/js/doc-format.js) und den Weg des Inhalts durch
// die Board-Operationen (lib/doc-body.js), im Speicher und ohne Datenbank. Aufruf: npm run test:docs
process.env.LOG_LEVEL = process.env.LOG_LEVEL || 'silent';
const assert = require('assert');
const TextOps = require('../public/js/text-ops.js');
const TextRuns = require('../public/js/text-runs.js');
const Doc = require('../public/js/doc-format.js');
const db = require('../lib/db');
let gone = []; // was die Datenbank an gelöschten Elementen kennt
db.query = async (sql, args) => (/FROM deleted_elements/.test(sql) && /type = 'doc'/.test(sql) ? { rows: gone.filter((r) => args[1].includes(r.id) && (args[2] || !r.concealed)) } : { rows: [], rowCount: 0 });
db.one = async () => null;
const boards = require('../lib/boards');
const boardDocs = require('../lib/board-docs');
const body = require('../lib/doc-body');
const { sanitizeElement } = require('../lib/sanitize');

let seed = 7;
const rnd = (n) => (seed = (seed * 1103515245 + 12345) & 0x7fffffff) % n;

/* ---------------- Aufbau ---------------- */
{
  const text = '# Titel\nText\n\n- eins\n  - zwei\n1. drei\n- [ ] offen\n- [x] fertig\n> Zitat\n---\n```\n# Code\n```\n#kein Titel';
  const l = Doc.lines(text);
  assert.deepStrictEqual(l.map((x) => x.kind), ['heading', 'text', 'text', 'bullet', 'bullet', 'number', 'task', 'task', 'quote', 'rule', 'fence', 'code', 'fence', 'text']);
  assert.deepStrictEqual([l[4].level, l[5].no, l[6].done, l[7].done], [1, 1, false, true]);
  assert.deepStrictEqual([text[l[6].box], text[l[7].box]], [' ', 'x']);
  assert.deepStrictEqual(Doc.outline(text), [{ level: 1, s: 0, text: 'Titel' }]);
  assert.strictEqual(Doc.excerpt(text), 'Titel\nText\n\n• eins\n  • zwei\n1. drei\n☐ offen\n☑ fertig\nZitat\n# Code\n#kein Titel');
  assert.ok(Doc.excerpt('ä'.repeat(90000)).length <= 600 && Doc.excerpt('\n'.repeat(90000)) === '');
  const s = 'a `b` c';
  assert.deepStrictEqual(Doc.spans(s, [], Doc.lines(s)[0]).map((r) => [s.slice(r.s, r.e), !!r.code]), [['a ', false], ['b', true], [' c', false]]);
}

/* ---------------- Zeilen umformen ---------------- */
{
  const kind = (t, a, b, k) => TextOps.apply(t, Doc.setKind(t, a, b, k));
  assert.strictEqual(kind('eins\nzwei\n\ndrei', 0, 99, 'number'), '1. eins\n2. zwei\n\n3. drei');
  assert.strictEqual(kind('- eins\n  - zwei', 0, 99, 'task'), '- [ ] eins\n  - [ ] zwei');
  assert.strictEqual(kind('- eins\n- zwei', 0, 99, 'bullet'), 'eins\nzwei');
  assert.strictEqual(kind('## T', 0, 0, 'h1'), '# T');
  assert.strictEqual(kind('', 0, 0, 'h2'), '## ');
  assert.strictEqual(kind('```\nx\n```', 0, 99, 'h1'), '```\nx\n```', 'Code bleibt, wie er ist');
  const enter = (t, p = t.length) => (Doc.enter(t, p) ? TextOps.apply(t, Doc.enter(t, p)) : null);
  assert.deepStrictEqual(['- a', '3. a', '- [x] a', '> a', '  - a', '- a\n- ', 'Text', '# T'].map((t) => enter(t)), ['- a\n- ', '3. a\n4. ', '- [x] a\n- [ ] ', '> a\n> ', '  - a\n  - ', '- a\n', null, null]);
  assert.strictEqual(enter('- a', 1), null, 'vor dem Inhalt: gewöhnlicher Umbruch');
  assert.strictEqual(TextOps.apply('- a\nText\n  - b', Doc.indent('- a\nText\n  - b', 0, 99, 1)), '  - a\nText\n    - b');
  assert.strictEqual(TextOps.apply('- a\n  - b', Doc.indent('- a\n  - b', 0, 99, -1)), '- a\n- b');
}

/* ---------------- Markdown ---------------- */
{
  const md = (s) => Doc.fromMarkdown(s);
  const at = (s, k) => md(s).runs.filter((r) => r[k]).map((r) => [md(s).text.slice(r.s, r.e), r[k]]);
  assert.deepStrictEqual(at('a **fett** b', 'b'), [['fett', true]]);
  assert.deepStrictEqual(at('__fett__ und _kursiv_ und snake_case_name', 'i'), [['kursiv', true]]);
  assert.strictEqual(md('__fett__ und _kursiv_ und snake_case_name').text, 'fett und kursiv und snake_case_name');
  assert.deepStrictEqual(at('[Ziel](https://a.example/x "Titel") ~~weg~~', 'l'), [['Ziel', 'https://a.example/x']]);
  assert.deepStrictEqual(at('<https://a.example/x>', 'l'), [['https://a.example/x', 'https://a.example/x']]);
  assert.deepStrictEqual(at('***beides***', 'b'), [['beides', true]]);
  assert.deepStrictEqual(at('***beides***', 'i'), [['beides', true]]);
  // Fremdes HTML und fremde Adressen bleiben Text
  for (const s of ['<img src=x onerror=alert(1)>', '<script>alert(1)</script>']) assert.deepStrictEqual(md(s), { text: s, runs: [] });
  for (const s of ['[x](javascript:alert(1))', '[x](data:text/html,1)', '[x](/pfad)']) assert.ok(!md(s).runs.some((r) => r.l), s);
  assert.strictEqual(md('Zeile eins\nZeile zwei\n\nneu').text, 'Zeile eins Zeile zwei\n\nneu');
  assert.strictEqual(md('Zeile eins  \nZeile zwei').text, 'Zeile eins\nZeile zwei');
  assert.strictEqual(md('* a\n+ b\n1) c\n- [X] d\n~~~\n**x**\n~~~').text, '- a\n- b\n1. c\n- [x] d\n```\n**x**\n```');

  // Hin und zurück: Text und Formatierung bleiben gleich, auch mit Zeichen, die in Markdown etwas bedeuten
  const words = ['Haus', 'a*b', 'snake_case', '[x]', '<u>', '~~', 'ä😀', '\\', '1.', '#', '*', '_', '!', '(y)', '**', 'https://a.example/a_b'];
  const pre = ['', '', '# ', '## ', '- ', '  - ', '1. ', '- [ ] ', '- [x] ', '> '];
  for (let round = 0; round < 4000; round++) {
    const rows = Array.from({ length: 1 + rnd(5) }, () => pre[rnd(pre.length)] + `W${rnd(9)} ` + Array.from({ length: rnd(5) }, () => words[rnd(words.length)]).join(' ')).map((r) => r.trimEnd());
    const text = rows.join('\n');
    const lines = Doc.lines(text), runs = [];
    for (const l of lines) {
      // Ganze Wörter: Formatierung mitten im Wort oder an Leerzeichen kennt Markdown nur eingeschränkt
      const own = [...text.slice(l.from, l.e).matchAll(/\S+/g)].map((m) => [l.from + m.index, l.from + m.index + m[0].length]);
      for (const [s, e] of own) {
        const f = rnd(9);
        if (f < 5) runs.push({ s, e, ...[{ b: true }, { i: true }, { x: true }, { u: true }, { l: 'https://a.example/(x)' }][f] });
      }
    }
    const clean = Doc.cleanRuns(runs, text.length).map((r) => (r.l ? { ...r, l: 'https://a.example/%28x%29' } : r)), back = md(Doc.toMarkdown(text, clean));
    assert.strictEqual(back.text, text, JSON.stringify([text, Doc.toMarkdown(text, clean)]));
    assert.deepStrictEqual(back.runs, clean, JSON.stringify([text, Doc.toMarkdown(text, clean)]));
  }

  // Aufwand wächst gerade: ungünstige Eingaben in voller Länge
  for (const s of ['*', '**a ', '[', '](', '`', '_a', '<u>', '~~', '![', '- [ ] ', '> ', '[a](https://x ', '\\', '#', '|\n', '1. *\n']) {
    const long = s.repeat(Math.ceil(80000 / s.length)).slice(0, 80000), t0 = performance.now();
    const { text, runs } = md(long);
    Doc.toMarkdown(text, runs);
    Doc.outline(text);
    Doc.excerpt(text);
    const ms = performance.now() - t0;
    assert.ok(ms < 2500, `${JSON.stringify(s)}: ${Math.round(ms)} ms`);
  }
}

/* ---------------- Bereinigung ---------------- */
{
  const el = sanitizeElement({ id: 'd', type: 'doc', x: 0, y: 0, w: 100, h: 100, title: 'T\u0000\nx', excerpt: 'GEFÄLSCHT', docLen: 9, docRev: 5, docRef: '../x', body: { text: 'Hallo\u0000 Welt', runs: [{ s: 0, e: 5, b: true, c: '#ff0000' }, { s: 0, e: 5, l: 'javascript:1' }], rev: 9, saves: ['x'] } });
  assert.deepStrictEqual([el.title, el.excerpt, el.docLen, el.docRev, el.docRef, el.body], ['T x', 'Hallo Welt', 10, undefined, undefined, { text: 'Hallo Welt', runs: [{ s: 0, e: 5, b: true }] }]);
  assert.ok(sanitizeElement({ id: 'd', type: 'doc', x: 0, y: 0, w: 1, h: 1, body: { text: 'x'.repeat(200000) } }).body.text.length === 80000);
  const note = sanitizeElement({ id: 'n', type: 'sticky', x: 0, y: 0, w: 1, h: 1, text: 'a', body: { text: 'x' }, excerpt: 'x', docRef: 'a/b' });
  assert.ok(!('body' in note) && !('excerpt' in note) && !('docRef' in note), 'andere Arten tragen keinen Dokumentinhalt');
}

/* ---------------- Board-Operationen ---------------- */
let n = 0;
const { BODY } = body;
const doc = (id, text, o = {}) => ({ id, type: 'doc', x: 0, y: 0, w: 300, h: 400, z: 1, title: id, body: { text, runs: [], rev: 1, saves: [] }, ...o });
function board(elements, session = {}) {
  const id = 'd' + ++n;
  const b = {
    id, name: 'Versuch', ownerId: 1, linkAccess: null, archived: false, prevRetroId: null, session: { timer: null, voting: null, ...session }, createdAt: new Date(), updatedAt: new Date(),
    elements: new Map(elements.map((e) => [e.id, body.unpack(e, id)])), owners: new Map(), dirty: new Set(), deleted: new Set(), trash: new Map(), metaDirty: false, timer: 1, flushing: false,
    epoch: 'x', opSeq: Date.now(), anonDeleted: new Set(), presenterBeat: Date.now(), tableSeen: new Set(), seq: 0, savedSeq: 0, saveFailed: false, lastActive: Date.now(), lastVersionAt: Date.now(),
  };
  boards.cache.set(id, b);
  return b;
}
function person(b, uid, role) {
  const res = { poll: true, queue: [], bytes: 0, got: [], push(msg) {
    this.got.push(JSON.stringify(msg));
  }, end() {} };
  const c = { res, user: { name: 'P' + uid, color: '#000', clientId: 'c' + uid, userId: uid }, role, uid: String(uid), sid: 's' };
  if (!boards.rooms.has(b.id)) boards.rooms.set(b.id, new Map());
  boards.rooms.get(b.id).set('c' + uid, c);
  return c;
}
const send = (b, who, ...ops) => boards.applyOps(b, boards.expandPatches(b, ops, who.uid), who);
const user = (id) => ({ id, username: 'P' + id, color: '#000', role: 'user' });
const textOf = (b, id) => b.elements.get(id)?.[BODY]?.text;
const code = (c) => (e) => e.code === c;

(async () => {
  const M = 'MARKE-INHALT';
  /* Der Inhalt geht nur auf Abruf hinaus */
  {
    const long = `Anfang\n${'x'.repeat(700)}\n${M}`;
    const b = board([doc('a', long)]), ed = person(b, 2, 'editor'), viewer = person(b, 3, 'viewer');
    assert.ok(!JSON.stringify(boards.serialize(b, '3', true, 'viewer')).includes(M));
    const reply = send(b, ed, { op: 'patch', id: 'a', set: { x: 50, title: 'Neu', excerpt: 'GEFÄLSCHT', docLen: 1, docRev: 1, body: { text: 'GEFÄLSCHT', runs: [] } }, unset: [] });
    assert.deepStrictEqual([textOf(b, 'a'), b.elements.get('a').title, b.elements.get('a').x], [long, 'Neu', 50]);
    assert.ok(!/MARKE-INHALT|GEFÄLSCHT/.test(viewer.res.got.join() + JSON.stringify(reply)), viewer.res.got.join().slice(0, 500));
    assert.strictEqual((await boardDocs.get(b.id, 'a', user(3), 'viewer')).text, long);
    assert.strictEqual(body.pack(b.elements.get('a')).body.text, long, 'in die Datenbank geht er mit');
    // Typwechsel: Weder wird ein Dokument zur Notiz noch umgekehrt
    send(b, ed, { op: 'upsert', el: { ...b.elements.get('a'), type: 'sticky', text: 'x' } }, { op: 'patch', id: 'a', set: { type: 'text' }, unset: [] });
    assert.deepStrictEqual([b.elements.get('a').type, textOf(b, 'a')], ['doc', long]);
    // Speichern: Stand, Rechte und Meldung an andere
    viewer.res.got = [];
    const { rev } = await boardDocs.get(b.id, 'a', user(2), 'editor');
    const saved = await boardDocs.save(b.id, 'a', user(2), 'editor', { text: `# Neu\n${'y'.repeat(700)}${M}2`, runs: [{ s: 0, e: 3, b: true, h: '#ffff00' }], rev, tag: 'kennung-0001' });
    assert.ok(saved.rev > rev && JSON.stringify(saved.runs) === '[{"s":0,"e":3,"b":true}]');
    assert.ok(viewer.res.got.join().includes(`"docRev":${saved.rev}`) && !viewer.res.got.join().includes(M), 'andere erfahren nur Stand und Vorschau');
    await assert.rejects(boardDocs.save(b.id, 'a', user(2), 'editor', { text: 'alt', runs: [], rev }), code('notes_changed'));
    assert.strictEqual((await boardDocs.get(b.id, 'a', user(2), 'editor', 'kennung-0001')).saved, 'kennung-0001');
    assert.ok(!('saved' in await boardDocs.get(b.id, 'a', user(2), 'editor', 'kennung-0002')));
    for (const bad of [{ text: 5 }, { text: 'x'.repeat(80001) }, { runs: 'x' }, { rev: '1' }, { tag: 'kurz' }, { tag: ['kennung-0001'] }]) await assert.rejects(boardDocs.save(b.id, 'a', user(2), 'editor', { text: 'x', runs: [], rev: saved.rev, ...bad }), (e) => e.status === 400, JSON.stringify(bad).slice(0, 60));
    await assert.rejects(boardDocs.save(b.id, 'a', user(3), 'viewer', { text: 'x', runs: [], rev: saved.rev }));
    await assert.rejects(boardDocs.get(b.id, 'fehlt', user(2), 'editor'), code('doc_gone'));
    // Sperren
    const blocked = async (what, set, clear) => {
      set();
      await assert.rejects(boardDocs.save(b.id, 'a', user(2), 'editor', { text: 'x', runs: [], rev: saved.rev }), (e) => [403, 409].includes(e.status), what);
      clear();
      assert.ok(textOf(b, 'a').startsWith('# Neu'), what);
    };
    await blocked('gesperrt', () => (b.elements.get('a').locked = true), () => delete b.elements.get('a').locked);
    await blocked('Ebene', () => (b.session.layers = [{ id: 'l_fest', name: 'F', locked: true }], b.elements.get('a').layer = 'l_fest'), () => (delete b.elements.get('a').layer, b.session.layers = []));
    await blocked('Moderation', () => (b.session.moderation = { active: true, by: 'O', byId: '1', facilitators: ['1'], editLock: true }), () => (b.session.moderation = null));
    await blocked('Archiv', () => (b.archived = true), () => (b.archived = false));
  }
  /* Kopieren, Löschen, Zurückholen */
  {
    const b = board([doc('a', M)]), ed = person(b, 2, 'editor'), viewer = person(b, 3, 'viewer');
    const { [BODY]: own, ...shown } = b.elements.get('a');
    const reply = send(b, ed, { op: 'upsert', el: { ...shown, id: 'kopie' } });
    assert.ok(own.text === M && textOf(b, 'kopie') === M && b.elements.get('kopie').docRef === `${b.id}/kopie`);
    assert.ok(reply.revert.some((o) => o.el?.docRef === `${b.id}/kopie`), 'der Absender erfährt den neuen Stand');
    send(b, ed, { op: 'delete', id: 'a' });
    send(b, ed, { op: 'upsert', el: shown });
    assert.strictEqual(textOf(b, 'a'), M, 'Rückgängig bringt den Inhalt zurück');
    // Fremde Boards und Unbekanntes: kein Inhalt, mit Hinweis
    const other = board([doc('f', 'FREMD')]);
    assert.strictEqual(send(b, ed, { op: 'upsert', el: { ...shown, id: 'k2', docRef: `${other.id}/f` } }).refused, 'docSource');
    assert.strictEqual(textOf(b, 'k2'), '');
    // Vorlage gelöscht, Inhalt nur noch in der Datenbank
    b.deletedDocs = new Map();
    gone = [{ id: 'weg', data: { body: { text: 'AUS DER DATENBANK', runs: [] } } }, { id: 'zu', concealed: true, data: { body: { text: 'VERBORGEN', runs: [] } } }];
    const ops = ['weg', 'zu'].map((id) => ({ op: 'upsert', el: { ...shown, id, docRef: `${b.id}/${id}` } }));
    const docs = await boardDocs.lost(b, ops, '2', 'editor');
    assert.deepStrictEqual([...docs.keys()], ['weg']);
    boards.applyOps(b, boards.expandPatches(b, ops, '2'), { ...ed, docs });
    assert.deepStrictEqual([textOf(b, 'weg'), textOf(b, 'zu')], ['AUS DER DATENBANK', '']);
    gone = [];
    assert.ok(!viewer.res.got.join().includes('"body"'));
  }
  /* Privates und Verborgenes: weder lesen noch über eine Kopie an den Inhalt kommen */
  {
    const b = board([{ id: 'zu', type: 'frame', x: 1000, y: 0, w: 900, h: 900, title: 'zu', z: 0, concealed: true }, doc('v', 'VERBORGEN', { x: 1100, y: 50 }), doc('p', 'PRIVAT', { priv: '7' })]);
    const ed = person(b, 2, 'editor'), lead = person(b, 1, 'owner');
    for (const id of ['v', 'p']) {
      for (const run of [() => boardDocs.get(b.id, id, user(2), 'editor'), () => boardDocs.save(b.id, id, user(2), 'editor', { text: 'x', runs: [], rev: 1 })]) await assert.rejects(run(), code('doc_gone'), id);
      send(b, ed, { op: 'upsert', el: { id: `k-${id}`, type: 'doc', x: 0, y: 0, w: 9, h: 9, z: 1, docRef: `${b.id}/${id}` } });
      assert.strictEqual(textOf(b, `k-${id}`), '', `Kopie von ${id}`);
    }
    assert.strictEqual((await boardDocs.get(b.id, 'v', user(1), 'owner')).text, 'VERBORGEN');
    assert.strictEqual((await boardDocs.get(b.id, 'p', user(7), 'editor')).text, 'PRIVAT');
    await assert.rejects(boardDocs.get(b.id, 'p', user(1), 'owner').then((r) => assert.ok(r.text !== 'PRIVAT')), () => true);
    // Gelöscht: dieselbe Regel
    send(b, lead, { op: 'delete', id: 'v' });
    send(b, ed, { op: 'upsert', el: { id: 'v', type: 'doc', x: 0, y: 0, w: 9, h: 9, z: 1 } });
    assert.notStrictEqual(textOf(b, 'v'), 'VERBORGEN');
    send(b, ed, { op: 'upsert', el: { id: 'v2', type: 'doc', x: 0, y: 0, w: 9, h: 9, z: 1, docRef: `${b.id}/v` } });
    assert.notStrictEqual(textOf(b, 'v2'), 'VERBORGEN');
  }
  /* Grenze je Board */
  {
    const b = board(Array.from({ length: 25 }, (_, i) => doc('g' + i, 'x'.repeat(i === 24 ? 79990 : 80000)))), ed = person(b, 2, 'editor');
    const put = async (text) => boardDocs.save(b.id, 'g24', user(2), 'editor', { text, runs: [], rev: b.elements.get('g24')[BODY].rev });
    await put('x'.repeat(80000));
    assert.strictEqual(send(b, ed, { op: 'upsert', el: { ...b.elements.get('g0'), id: 'mehr' } }).blocked, 'docSpace');
    assert.ok(!b.elements.has('mehr'));
    await put('kurz'); // kürzer geht immer
    assert.ok(body.used(b.elements.values()) < body.MAX_BOARD);
    // Laufzeit: viele Änderungen am Element schreiben den Inhalt nicht um
    const t0 = performance.now();
    for (let i = 0; i < 2000; i++) send(b, ed, { op: 'patch', id: 'g1', set: { x: i }, unset: [] });
    const ms = performance.now() - t0;
    console.log(`2000 Verschiebungen eines Dokuments mit 80000 Zeichen: ${Math.round(ms)} ms`);
    assert.ok(ms < 4000 && b.elements.get('g1').x === 1999 && textOf(b, 'g1').length === 80000, `${ms} ms, ${b.elements.get('g1').x}`);
  }
  assert.ok(TextRuns.MAX_RUNS === undefined || Doc.MAX_RUNS >= TextRuns.MAX_RUNS);
  console.log('Dokumente: bestanden');
  process.exit(0);
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
