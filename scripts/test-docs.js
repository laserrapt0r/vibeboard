'use strict';
// Prüft Dokumente auf dem Board: Aufbau des Textes, Markdown hin und zurück, Bearbeiten von Zeilen (public/js/doc-format.js) und den Weg des Inhalts durch
// die Board-Operationen (lib/doc-body.js), im Speicher und ohne Datenbank. Aufruf: npm run test:docs
process.env.LOG_LEVEL = process.env.LOG_LEVEL || 'silent';
const assert = require('assert');
require('./failed-ops');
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
const apiElements = require('../lib/api-elements');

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

  // Leere Punkte bleiben Punkte, auch wenn ein Editor das Leerzeichen am Zeilenende entfernt hat; mitten im Absatz ist ein Zeichen Text
  for (const s of ['- ', '- a\n- \n- b', '1. \nText', '- \nText', '  - ', '# \nText', 'Text\n- \nText', '> \n> a', '- [ ] \nText', 'Text\n- [ ] ', '- [x] \n1. ']) assert.strictEqual(md(Doc.toMarkdown(s, [])).text, s, JSON.stringify(s));
  // Umgekehrt wird Text, der nur aus so einem Zeichen besteht, kein Punkt
  for (const s of ['-', '+', '•', '*', '25.', '3)', 'a\n\n-\n\nb', 'a\n25.\nb', '+ x', '- a\n-\n- b']) assert.strictEqual(md(Doc.toMarkdown(s, [])).text, s, JSON.stringify(s));
  assert.strictEqual(md('- a\n-\n1.\n- [ ]').text, '- a\n- \n1. \n- [ ] ');
  assert.strictEqual(md('am\n25.\n-\nDezember').text, 'am 25. - Dezember');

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
  // Lange Folgen gleicher Zeichen, in einer Zeile und verteilt, auf jedem Weg: Einlesen, Ausgeben, Vorschau und über die Schnittstelle
  let slowest = 0;
  for (const c of [' ', '\u00a0', '\t', '#', ' #', '\\', '`', '` ', '-', '.', '* ', '> ']) {
    for (const make of [(n) => `a${c.repeat(n)}b`, (n) => `a${c.repeat(n)}`, (n) => c.repeat(n), (n) => `# a${c.repeat(n)}b`, (n) => `**a**${c.repeat(n)}*b*`, (n) => `a${c.repeat(n / 40)}b\n\n`.repeat(39)]) {
      const long = make(Math.floor(79000 / c.length)).slice(0, 80000), t0 = performance.now();
      let el = null;
      try {
        el = apiElements.forCreate({ type: 'doc', x: 0, y: 0, markdown: long });
      } catch (e) {
        // Abgelehnt wird nur, was wirklich zu viele Formate oder (Tabulatoren werden zu Leerzeichen) zu viel Text ergibt
        assert.ok(e.code === 'invalid_field' && (md(long).runs.length > 2000 || md(long).text.length > 80000), `${JSON.stringify(c)}: ${e.message}`);
      }
      if (el) apiElements.toApi(body.unpack({ ...el, body: { ...el.body, rev: 1, saves: [] } }, 'b1'), { full: true });
      Doc.toMarkdown(long, []);
      Doc.excerpt(long);
      Doc.outline(long);
      body.problem({ text: body.cleanText(long), runs: [] });
      slowest = Math.max(slowest, performance.now() - t0);
      assert.ok(slowest < 1500, `${JSON.stringify(c)}: ${Math.round(slowest)} ms`);
    }
  }
  const many = '`a` '.repeat(20000).slice(0, 80000), marks = Doc.cleanRuns(Array.from({ length: 2000 }, (_, i) => ({ s: i * 40, e: i * 40 + 3, b: true })), many.length), t1 = performance.now();
  Doc.toMarkdown(many, marks);
  Doc.toMarkdown('a\n'.repeat(40000), marks);
  assert.ok(performance.now() - t1 < 3000, `viele Codestellen und Formate: ${Math.round(performance.now() - t1)} ms`);
  console.log(`Lange Folgen gleicher Zeichen: höchstens ${Math.round(slowest)} ms`);
}

/* ---------------- Bereinigung ---------------- */
{
  const el = sanitizeElement({ id: 'd', type: 'doc', x: 0, y: 0, w: 100, h: 100, title: 'T\u0000\nx', excerpt: 'GEFÄLSCHT', docLen: 9, docRev: 5, docRef: '../x', body: { text: 'Hallo\u0000 Welt', runs: [{ s: 0, e: 5, b: true, c: '#ff0000' }, { s: 0, e: 5, l: 'javascript:1' }], rev: 9, saves: ['x'] } });
  assert.deepStrictEqual([el.title, el.excerpt, el.docLen, el.docRev, el.docRef, el.body], ['T x', 'Hallo Welt', 10, undefined, undefined, { text: 'Hallo Welt', runs: [{ s: 0, e: 5, b: true }] }]);
  // Gekürzt wird nie still: Zu Großes nennt einen Grund, Links bleiben auch bei vielen Formaten
  const big = (text, runs = []) => sanitizeElement({ id: 'd', type: 'doc', x: 0, y: 0, w: 1, h: 1, body: { text, runs } });
  assert.strictEqual(big('x'.repeat(80001)).body.text.length, 80001);
  const longLinks = Array.from({ length: 400 }, (_, i) => ({ s: i * 2, e: i * 2 + 1, l: `https://a.example/${'x'.repeat(900)}${i}` }));
  assert.strictEqual(big('ab'.repeat(400), longLinks).body.runs.filter((r) => r.l).length, 400);
  assert.strictEqual(body.refusal([big('x'.repeat(80000))]), null);
  for (const el of [big('x'.repeat(80001)), big('ab'.repeat(400), longLinks), big('ab'.repeat(2001), Array.from({ length: 2001 }, (_, i) => ({ s: i * 2, e: i * 2 + 1, b: true })))]) assert.ok(body.refusal([el]));
  assert.strictEqual(body.refusal([big('x'.repeat(80001))], true), null, 'durch umgeschriebene Verweise gewachsen');
  assert.ok(body.refusal(Array.from({ length: 26 }, () => big('x'.repeat(80000)))).includes('2 Millionen'));
  // Links mit Zeichen, die die Datenbank ablehnt, gelten in keiner Elementart
  for (const l of ['https://a.example/x\u0000y', 'https://a.example/\ud800', 'mailto:a\udc00@b']) {
    assert.ok(!TextRuns.validValue('l', l) && !TextRuns.validFmt([{ p: 0, n: 1, set: { l } }]) && body.problem({ text: 'Hallo', runs: [{ s: 0, e: 5, l }] }), JSON.stringify(l));
  }
  for (const l of ['https://a.example/ä😀?q=1#x', 'mailto:a@b.example', `https://a.example/\u0001`]) assert.ok(TextRuns.validValue('l', l), JSON.stringify(l));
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
    for (const bad of [{ text: 5 }, { text: 'x'.repeat(80001) }, { runs: 'x' }, { rev: '1' }, { runs: [{ s: 0, e: 1, l: 'https://a.example/x\u0000y' }] }, { runs: [{ s: 0, e: 1, l: 'https://a.example/\ud800' }] }, { tag: 'kurz' }, { tag: ['kennung-0001'] }]) await assert.rejects(boardDocs.save(b.id, 'a', user(2), 'editor', { text: 'x', runs: [], rev: saved.rev, ...bad }), (e) => e.status === 400, JSON.stringify(bad).slice(0, 60));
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
    assert.strictEqual(send(b, ed, { op: 'upsert', el: { ...shown, id: 'k2', docRef: `${other.id}/f` } }).blocked, 'docSource');
    assert.ok(!b.elements.has('k2'), 'statt eines leeren Dokuments entsteht nichts');
    // Vorlage gelöscht, Inhalt nur noch in der Datenbank
    b.deletedDocs = new Map();
    gone = [{ id: 'weg', data: { body: { text: 'AUS DER DATENBANK', runs: [] } } }, { id: 'zu', concealed: true, data: { body: { text: 'VERBORGEN', runs: [] } } }];
    const ops = ['weg', 'zu'].map((id) => ({ op: 'upsert', el: { ...shown, id, docRef: `${b.id}/${id}` } }));
    const docs = await boardDocs.lost(b, ops, '2', 'editor');
    assert.deepStrictEqual([...docs.keys()], ['weg']);
    assert.strictEqual(boards.applyOps(b, boards.expandPatches(b, ops, '2'), { ...ed, docs }).blocked, 'docSource');
    assert.deepStrictEqual([textOf(b, 'weg'), b.elements.has('zu')], ['AUS DER DATENBANK', false]);
    gone = [];
    // Zu großes wird abgelehnt, nicht gekürzt
    assert.strictEqual(send(b, ed, { op: 'upsert', el: { id: 'lang', type: 'doc', x: 0, y: 0, w: 9, h: 9, z: 1, body: { text: `${'x'.repeat(79995)} ENDE!`, runs: [] } } }).blocked, 'docSize');
    assert.ok(!b.elements.has('lang'));
    assert.ok(!viewer.res.got.join().includes('"body"'));
  }
  /* Privates und Verborgenes: weder lesen noch über eine Kopie an den Inhalt kommen */
  {
    const b = board([{ id: 'zu', type: 'frame', x: 1000, y: 0, w: 900, h: 900, title: 'zu', z: 0, concealed: true }, doc('v', 'VERBORGEN', { x: 1100, y: 50 }), doc('p', 'PRIVAT', { priv: '7' })]);
    const ed = person(b, 2, 'editor'), lead = person(b, 1, 'owner');
    for (const id of ['v', 'p']) {
      for (const run of [() => boardDocs.get(b.id, id, user(2), 'editor'), () => boardDocs.save(b.id, id, user(2), 'editor', { text: 'x', runs: [], rev: 1 })]) await assert.rejects(run(), code('doc_gone'), id);
      send(b, ed, { op: 'upsert', el: { id: `k-${id}`, type: 'doc', x: 0, y: 0, w: 9, h: 9, z: 1, docRef: `${b.id}/${id}` } });
      assert.ok(!b.elements.has(`k-${id}`), `Kopie von ${id}`);
    }
    assert.strictEqual((await boardDocs.get(b.id, 'v', user(1), 'owner')).text, 'VERBORGEN');
    assert.strictEqual((await boardDocs.get(b.id, 'p', user(7), 'editor')).text, 'PRIVAT');
    await assert.rejects(boardDocs.get(b.id, 'p', user(1), 'owner').then((r) => assert.ok(r.text !== 'PRIVAT')), () => true);
    // Ausschneiden: Der Inhalt eben gelöschter Dokumente lässt sich ausdrücklich noch abrufen, nach derselben Regel
    const gone1 = (id, n, role) => boardDocs.get(b.id, id, user(n), role, '', true);
    assert.strictEqual((await gone1('v', 1, 'owner')).text, 'VERBORGEN', 'gibt es das Dokument noch, gilt der gewöhnliche Weg');
    send(b, person(b, 7, 'editor'), { op: 'delete', id: 'p' });
    assert.strictEqual((await gone1('p', 7, 'editor')).text, 'PRIVAT');
    for (const [n, role] of [[2, 'editor'], [1, 'owner'], [7, 'viewer']]) await assert.rejects(gone1('p', n, role), code('doc_gone'), `${n} ${role}`);
    await assert.rejects(boardDocs.get(b.id, 'p', user(7), 'editor'), code('doc_gone'), 'ohne ausdrückliche Bitte bleibt es fort');
    // Gelöscht: dieselbe Regel
    send(b, lead, { op: 'delete', id: 'v' });
    await assert.rejects(gone1('v', 2, 'editor'), code('doc_gone'));
    assert.strictEqual((await gone1('v', 1, 'owner')).text, 'VERBORGEN');
    send(b, ed, { op: 'upsert', el: { id: 'v', type: 'doc', x: 0, y: 0, w: 9, h: 9, z: 1 } });
    assert.notStrictEqual(textOf(b, 'v'), 'VERBORGEN');
    send(b, ed, { op: 'upsert', el: { id: 'v2', type: 'doc', x: 0, y: 0, w: 9, h: 9, z: 1, docRef: `${b.id}/v` } });
    assert.notStrictEqual(textOf(b, 'v2'), 'VERBORGEN');
  }
  /* Privates nach einem Neustart: Der Inhalt steht nirgends mehr. Rückgängig legt dann nichts Leeres an, sondern sagt es. */
  {
    const b = board([doc('p', 'MEIN PRIVATER TEXT', { priv: '2', privName: 'P2' }), doc('leer', '', { priv: '2', privName: 'P2' })], { privateMode: { active: true, by: 'P1', byId: '1', anonymous: false } }), ed = person(b, 2, 'editor');
    const [p, leer] = ['p', 'leer'].map((id) => JSON.parse(JSON.stringify(b.elements.get(id))));
    send(b, ed, { op: 'delete', id: 'p' }, { op: 'delete', id: 'leer' });
    assert.ok(b.trash.get('p') === null, 'Privates geht nicht in die Aufbewahrung');
    send(b, ed, { op: 'upsert', el: p });
    assert.strictEqual(textOf(b, 'p'), 'MEIN PRIVATER TEXT', 'ohne Neustart kommt es ganz zurück');
    send(b, ed, { op: 'delete', id: 'p' });
    b.deletedDocs = new Map();
    const docs = await boardDocs.lost(b, [{ op: 'upsert', el: p }], '2', 'editor');
    const reply = boards.applyOps(b, [{ op: 'upsert', el: p }], { ...ed, docs });
    assert.deepStrictEqual([reply.blocked, b.elements.has('p')], ['docSource', false]);
    assert.ok(reply.revert.some((o) => o.op === 'delete' && o.id === 'p'), 'der Browser nimmt es wieder weg');
    send(b, ed, { op: 'upsert', el: leer });
    assert.strictEqual(textOf(b, 'leer'), '', 'was leer war, darf leer zurückkommen');
  }
  /* Privater Modus: Ein fremdes Dokument wird nicht privat, nur weil seine Vorschau leer ist */
  {
    const b = board([doc('unten', `${'\n'.repeat(2500)}WEIT UNTEN`, { title: '' }), doc('neu', '', { title: '' })], { privateMode: { active: true, by: 'P1', byId: '1', anonymous: false } });
    person(b, 2, 'editor');
    for (const [id, priv] of [['unten', undefined], ['neu', '2']]) {
      await boardDocs.save(b.id, id, user(2), 'editor', { text: `Oben\n${textOf(b, id)}`, runs: [], rev: b.elements.get(id)[BODY].rev });
      assert.strictEqual(b.elements.get(id).priv, priv, id);
    }
  }
  /* Nach dem Inkognito-Modus: keine namenlose Änderung mehr, auch nicht in kleinen Schritten */
  {
    const b = board([doc('a', 'Zeile mit Inhalt\n'.repeat(300))]), before = textOf(b, 'a');
    b.endedAt = Date.now() - 1000;
    const { rev } = b.elements.get('a')[BODY];
    for (const text of [`${before}mehr`, before.slice(0, -100)]) await assert.rejects(boardDocs.save(b.id, 'a', user(9), 'editor', { text, runs: [], rev, incognito: true }), code('incognito_over'));
    assert.strictEqual(textOf(b, 'a'), before);
  }
  /* Speichern: Was die Datenbank ablehnt, geht einmal bereinigt hinaus. Gelingt auch das nicht, gilt das Board nicht als gespeichert. */
  {
    const b = board([doc('a', 'Hallo Welt'), { id: 'n', type: 'sticky', x: 0, y: 0, w: 9, h: 9, z: 1, text: 'gut' }]), viewer = person(b, 3, 'viewer');
    const rows = new Map(), query = db.query, tx = db.tx, fail = () => Object.assign(new Error('unsupported Unicode escape sequence'), { code: '22P05' });
    let never = false, writes = 0;
    const run = async (sql, args) => {
      const data = /INSERT INTO elements/.test(sql) ? args.at(-1) : '';
      if (data) writes++;
      if (data && (/\\u0000|\\ud800/.test(data) || (never && data.includes('Hallo')))) throw fail();
      if (data && args.length === 3) rows.set(args[1], JSON.parse(data));
      else if (data) for (const e of JSON.parse(data)) rows.set(e.id, e);
      return { rows: [], rowCount: 0 };
    };
    db.query = run;
    db.tx = (fn) => fn({ query: run });
    const spoil = () => {
      const el = b.elements.get('a');
      el[BODY] = { ...el[BODY], runs: [{ s: 0, e: 5, l: 'https://a.example/x\u0000y' }] };
      b.elements.set('n', { ...b.elements.get('n'), text: 'auch\ud800' });
      for (const id of ['a', 'n']) b.dirty.add(id);
      b.seq++;
    };
    spoil();
    await boards.flushBoard(b.id);
    assert.deepStrictEqual([rows.get('a').body.text, rows.get('a').body.runs[0].l, rows.get('n').text], ['Hallo Welt', 'https://a.example/xy', 'auch']);
    assert.deepStrictEqual([b.elements.get('a')[BODY].runs[0].l, b.elements.get('n').text, b.saveFailed, b.dirty.size, b.savedSeq], ['https://a.example/xy', 'auch', false, 0, b.seq], 'Speicher und Datenbank gleich');
    assert.ok(viewer.res.got.some((m) => m.includes('"auch"')) && !viewer.res.got.join().includes('a.example'), 'offene Fenster erfahren den bereinigten Stand, nicht den Inhalt');
    never = true;
    writes = 0;
    spoil();
    await boards.flushBoard(b.id);
    assert.deepStrictEqual([b.saveFailed, [...b.dirty], b.savedSeq < b.seq, writes], [true, ['a'], true, 5], 'nicht als gespeichert gemeldet');
    await new Promise((r) => setTimeout(r, 50));
    assert.strictEqual(writes, 5, 'keine Schleife');
    never = false;
    await boards.flushBoard(b.id);
    assert.deepStrictEqual([b.saveFailed, b.dirty.size], [false, 0]);
    Object.assign(db, { query, tx });
  }
  /* Vorlagen: Was nicht auf ein Board passt, lässt sich auch nicht als Vorlage speichern */
  {
    const templates = require('../lib/templates');
    const list = (n, len) => Array.from({ length: n }, (_, i) => doc('v' + i, 'x'.repeat(len)));
    await assert.rejects(templates.create(user(2), { name: 'V', elements: list(26, 80000) }), (e) => e.status === 413 && e.message.includes('2 Millionen'));
    await assert.rejects(templates.create(user(2), { name: 'V', elements: list(1, 80001) }), (e) => e.status === 413 && e.message.includes('80.000'));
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
  /* Rechtstexte (public/js/markdown.js): Nummern bleiben, wie sie geschrieben sind */
  {
    require('./dom-stub');
    class Node {
      constructor(tag) {
        Object.assign(this, { tag, kids: [] });
      }
      append(...list) {
        this.kids.push(...list);
      }
      get text() {
        return this.textContent ?? this.kids.map((k) => k.text).join('');
      }
    }
    Object.assign(document, { createElement: (t) => new Node(t), createDocumentFragment: () => new Node('#'), createTextNode: (t) => Object.assign(new Node('#text'), { textContent: t }) });
    const { renderMarkdown } = await import('../public/js/markdown.js');
    // Nummern, wie der Browser sie zeigt
    const shown = (src) => renderMarkdown(src).kids.map((n) => {
      let no = (n.start ?? 1) - 1;
      return n.tag === 'ol' ? n.kids.map((li) => `${no = li.value ?? no + 1}. ${li.text}`) : n.tag === 'ul' ? n.kids.map((li) => `- ${li.text}`) : n.text;
    });
    assert.deepStrictEqual(shown('1. Geltung\n\nText\n\n2. Haftung\n\n25. Dezember 2026 tritt dies in Kraft.'), [['1. Geltung'], 'Text', ['2. Haftung'], ['25. Dezember 2026 tritt dies in Kraft.']]);
    assert.deepStrictEqual(shown('3. c\n5) e\n6. f\n\n1. a\n1. b\n\n- x\n* y\n\n12345678901. Nummer\n\n25. Mai\n25. Juni'), [['3. c', '5. e', '6. f'], ['1. a', '2. b'], ['- x', '- y'], '12345678901. Nummer', ['25. Mai', '25. Juni']]);
  }
  console.log('Dokumente: bestanden');
  process.exit(0);
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
