'use strict';
// Prüft, dass Fehler auf einer Verbindung den Prozess nicht beenden: echte HTTP-Antworten, die schon beendet oder abgerissen sind.
// Dazu die Bereinigung neuer Elementfelder, ihr Format in der öffentlichen API und das Schreiben von CSV-Dateien.
const assert = require('assert');
const http = require('http');
const { safeWrite, isConnectionError } = require('../lib/http');

let uncaught = null;
process.on('uncaughtException', (e) => (uncaught = e));
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

(async () => {
  const seen = [];
  const server = http.createServer((req, res) => {
    res.writeHead(200, { 'Content-Type': 'text/event-stream' });
    res.write(': hallo\n\n');
    seen.push(res);
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const { port } = server.address();
  const open = () => new Promise((resolve) => {
    const req = http.get({ port, path: '/' }, (res) => resolve({ req, res }));
  });

  // Beendete Antwort: Das ungeschützte write löst hier genau die Ausnahme aus
  const a = await open();
  const ended = seen.at(-1);
  ended.end();
  assert.strictEqual(safeWrite(ended, 'data: x\n\n'), false, 'beendete Antwort wird nicht beschrieben');
  await wait(50);
  assert.strictEqual(uncaught, null, 'kein Absturz nach beendeter Antwort');
  a.req.destroy();

  // Gegenprobe: Ohne Schutz gibt es den Fehler wirklich, sonst prüft dieser Test nichts
  const c = await open();
  const raw = seen.at(-1);
  raw.end();
  raw.write('data: x\n\n');
  await wait(50);
  assert.ok(isConnectionError(uncaught), `ungeschütztes Schreiben ist ein Verbindungsfehler: ${uncaught?.code}`);
  uncaught = null;
  c.req.destroy();

  // Vom Gegenüber abgerissen
  const b = await open();
  const torn = seen.at(-1);
  b.req.destroy();
  await wait(50);
  for (let i = 0; i < 5; i++) safeWrite(torn, 'data: x\n\n');
  await wait(50);
  assert.strictEqual(uncaught, null, 'kein Absturz nach abgerissener Verbindung');

  // Wer nichts abholt, füllt nicht den Speicher
  const slow = await open();
  slow.res.pause();
  const lazy = seen.at(-1);
  const chunk = 'x'.repeat(1024 * 1024);
  let taken = 0;
  while (taken < 200 && !lazy.destroyed) {
    safeWrite(lazy, chunk);
    taken++;
  }
  assert.ok(lazy.destroyed && taken < 40, `Verbindung mit Rückstau endet nach ${taken} MB`);
  slow.res.on('error', () => {});
  slow.req.on('error', () => {});
  slow.req.destroy();
  const whole = await open();
  whole.res.pause();
  assert.ok(safeWrite(seen.at(-1), 'x'.repeat(30 * 1024 * 1024)) !== undefined && !seen.at(-1).destroyed, 'ein großer Board-Stand beendet die Verbindung nicht');
  whole.res.on('error', () => {});
  whole.req.on('error', () => {});
  whole.req.destroy();
  await wait(50);
  assert.strictEqual(uncaught, null, 'kein Absturz nach Rückstau');

  for (const code of ['EPIPE', 'ECONNRESET', 'ERR_STREAM_WRITE_AFTER_END']) assert.ok(isConnectionError({ code }), code);
  assert.ok(!isConnectionError(new TypeError('Programmfehler')), 'Programmfehler zählen nicht als Verbindungsfehler');
  assert.ok(!isConnectionError(null));
  server.closeAllConnections();
  server.close();

  const { sanitizeElement } = require('../lib/sanitize');
  const el = (o) => sanitizeElement({ id: 'e1', type: 'sticky', x: 0, y: 0, w: 10, h: 10, ...o });
  for (const [v, want] of [[0.5, 0.5], ['0.55', 0.55], [0, 0.1], [-3, 0.1], [7, 1], [NaN, undefined], ['x', undefined], [null, undefined], [true, undefined]]) {
    assert.strictEqual(el({ opacity: v }).opacity, want, `Deckkraft ${v}`);
  }
  assert.ok(!('opacity' in el({ type: 'table', opacity: 0.5 })), 'Deckkraft nur an Elementen, die sie zeigen');
  assert.strictEqual(el({ type: 'frame', slideOff: true }).slideOff, true);
  for (const o of [{ type: 'frame', slideOff: 1 }, { type: 'frame', kind: 'topic', slideOff: true }, { slideOff: true }]) assert.ok(!('slideOff' in el(o)), 'ausgeblendete Folie nur an Frames');
  assert.strictEqual(el({ type: 'frame', stage: 'review' }).stage, 'review');
  for (const o of [{ type: 'frame', stage: 'geheim' }, { type: 'frame', stage: ['review'] }, { type: 'frame', kind: 'topic', stage: 'done' }, { type: 'sticky', stage: 'done' }]) assert.ok(!('stage' in el(o)), 'Status nur an Frames und nur aus der Liste');

  assert.strictEqual(el({ linkTo: 'frame_1' }).linkTo, 'frame_1');
  for (const o of [{ linkTo: 'e1' }, { linkTo: 'a b' }, { linkTo: '__proto__' }, { linkTo: ['x'] }, { linkTo: 5 }, { type: 'table', linkTo: 'x' }]) assert.ok(!('linkTo' in el(o)), `Verweis verworfen: ${JSON.stringify(o)}`);
  for (const s of ['https://a.de/b', 'mailto:a@b.de', 'a.de', 'www.a-b.de/x?y=1', 'https://a.de/' + 'a'.repeat(5000)]) assert.strictEqual(el({ link: ` ${s} ` }).link, s);
  for (const s of ['javascript:alert(1)', ' JavaScript:x', 'data:text/html,x', '//a.de', 'a', '', null, 7, {}, 'https://' + 'a'.repeat(70000)]) assert.ok(!('link' in el({ link: s })), `Adresse verworfen: ${JSON.stringify(s)}`.slice(0, 80));

  // Öffentliche API: Deckkraft in denselben Grenzen, und eine Adresse ersetzt den Verweis auf ein Element des Boards
  const E = require('../lib/api-elements');
  const note = { id: 'e1', type: 'sticky', x: 0, y: 0, w: 10, h: 10, opacity: 0.4, linkTo: 'f1', slideOff: true };
  assert.strictEqual(E.toApi(note).opacity, 0.4);
  assert.ok(!('linkTo' in E.toApi(note)) && !('slideOff' in E.toApi(note)), 'interne Felder bleiben in der API unsichtbar');
  assert.deepStrictEqual(E.forPatch(note, { opacity: 0.25 }), [{ op: 'patch', id: 'e1', set: { opacity: 0.25 }, unset: [] }]);
  assert.deepStrictEqual(E.forPatch(note, { opacity: null }), [{ op: 'patch', id: 'e1', set: {}, unset: ['opacity'] }]);
  for (const v of [0, 0.05, 1.5, '0.5', true]) assert.throws(() => E.forPatch(note, { opacity: v }), /opacity/, `Deckkraft ${v} abgelehnt`);
  // basedOn: Der neue Text entstand aus einem älteren, was inzwischen dazukam, bleibt
  const told = { ...note, text: 'Einkauf heute' }, setOf = (el, body) => E.forPatch(el, body)[0].set;
  assert.deepStrictEqual(setOf(told, { text: 'Mein Einkauf', basedOn: { text: 'Einkauf' } }), { text: 'Mein Einkauf heute' });
  assert.deepStrictEqual(setOf(told, { text: 'Mein Einkauf' }), { text: 'Mein Einkauf' });
  assert.deepStrictEqual(setOf(told, { text: 'Einkauf neu', textRuns: [{ start: 8, end: 11, bold: true }], basedOn: { text: 'Einkauf' } }).runs, [{ s: 14, e: 17, b: true }]);
  // Ein fettes Wort zwischen zwei Einfügungen bleibt fett
  const fat = { ...told, runs: [{ s: 0, e: 7, b: true }] };
  assert.deepStrictEqual(setOf(fat, { text: 'Mein Einkauf heute noch' }).runs, [{ s: 5, e: 12, b: true }]);
  assert.ok(!('runs' in setOf(fat, { text: 'Mein Einkauf', textRuns: null })) && E.forPatch(fat, { text: '' })[0].unset.includes('runs'));
  for (const basedOn of [null, 'x', [], { text: 1 }, { title: 'x' }, { x: 'x' }, { toString: 'x' }]) assert.throws(() => E.forPatch(told, { text: 'a', basedOn }), /basedOn/, JSON.stringify(basedOn));
  assert.throws(() => E.forPatch(told, { basedOn: {} }), /keine Änderung/);
  assert.throws(() => E.forPatch({ ...note, text: 'x'.repeat(50000) }, { text: 'ab', basedOn: { text: 'a' } }), /text/, 'zusammen zu lang');
  assert.throws(() => E.forPatch({ id: 't1', type: 'table' }, { opacity: 0.5 }), /opacity/, 'Deckkraft nur an Elementen, die sie zeigen');
  assert.strictEqual(E.forCreate({ type: 'emoji', x: 0, y: 0, char: '⭐', opacity: 0.5 }).opacity, 0.5);
  assert.deepStrictEqual(E.forPatch(note, { link: 'https://a.de' }), [{ op: 'patch', id: 'e1', set: { link: 'https://a.de' }, unset: ['linkTo'] }]);
  assert.deepStrictEqual(E.forPatch(note, { link: null }), [{ op: 'patch', id: 'e1', set: {}, unset: ['link'] }], 'Adresse entfernen lässt den Verweis stehen');
  assert.deepStrictEqual(E.forPatch(note, { x: 5 })[0].unset, [], 'andere Änderungen lassen Verweis und Deckkraft stehen');

  const { csvCell, toCsv } = await import('../public/js/csv.js');
  for (const s of ['=1+1', '+A1', '-A1', '@SUM(A1)', '  =1+1', '\u00a0=1', '\uff1dA1', '- Punkt', '\t=1', '-1+cmd|x']) assert.match(csvCell(s), /^"?'/, `Formel entschärft: ${JSON.stringify(s)}`);
  for (const s of ['-5', '+3,5 %', '-1.234,50 €', '12', 'a=b', 'x@y.de']) assert.ok(!/^"?'/.test(csvCell(s)), `bleibt, wie es ist: ${s}`);
  assert.strictEqual(csvCell('sagt "ja"; nein\nZeile 2', ';'), '"sagt ""ja""; nein\nZeile 2"');
  assert.strictEqual(csvCell(null), '');
  assert.strictEqual(toCsv([['ä', 'b'], ['1', '']], ';'), '\ufeffä;b\r\n1;\r\n');

  // Übersetzen: dieselben Werte wie der naheliegende reguläre Ausdruck, aber auch bei langen Texten schnell
  const i18n = require('../lib/i18n');
  const dict = require('../public/i18n/en.json');
  const esc = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const keys = Object.keys(dict).filter((k) => /\{\d+\}/.test(k) && k.replace(/\{\d+\}/g, '').trim().length > 3).sort((x, y) => y.length - x.length)
    .map((k) => ({ k, order: [...k.matchAll(/\{(\d+)\}/g)].map((m) => m[1]), re: new RegExp('^' + k.split(/\{\d+\}/).map(esc).join('([\\s\\S]*?)') + '$') }));
  const slowTr = (s) => {
    if (dict[s] !== undefined) return dict[s];
    for (const p of keys) {
      const m = p.re.exec(s);
      if (!m) continue;
      const vals = {};
      p.order.forEach((n, i) => (vals[n] = m[i + 1]));
      return dict[p.k].replace(/\{(\d+)\}/g, (_, n) => vals[n] ?? '');
    }
    return s;
  };
  for (const { k } of keys) for (const fill of ['', 'Clara', 'a „b“ hat c: d. e, f']) {
    const text = k.replace(/\{\d+\}/g, fill);
    assert.strictEqual(i18n.tr(text, 'en'), slowTr(text), `Übersetzung: ${text}`);
  }
  const t0 = Date.now();
  for (const part of ['“ hat ', ' „', ': ', '. ']) i18n.tr(part.repeat(200000), 'en');
  assert.ok(Date.now() - t0 < 3000, `Übersetzen langer Texte dauert ${Date.now() - t0} ms`);

  // Versuche zählen: IPv6 je Netz, sonst je Adresse
  const { limitIp } = require('../lib/http');
  const from = (ip) => limitIp({ socket: { remoteAddress: ip }, headers: {} });
  const net = (ip) => limitIp({ socket: { remoteAddress: ip }, headers: {} }, 3);
  assert.deepStrictEqual([net('2001:db8:1:2::5'), net('2001:db8:1:ffff::1'), net('2001:db8:2::1'), net('203.0.113.7')], ['2001:db8:1::/48', '2001:db8:1::/48', '2001:db8:2::/48', '203.0.113.7']);
  for (const [ip, want] of [['203.0.113.7', '203.0.113.7'], ['::ffff:203.0.113.7', '203.0.113.7'], ['2001:db8:1:2:3:4:5:6', '2001:db8:1:2::/64'], ['2001:DB8:1:2::9', '2001:db8:1:2::/64'], ['2001:db8::1', '2001:db8:0:0::/64'], ['::1', '0:0:0:0::/64']]) assert.strictEqual(from(ip), want);

  // Tippverlauf nach dem Aufdecken: Zwischentext ist weg, eine wiederholte Eingabe zählt nicht doppelt
  const { TextLog } = require('../lib/text-log');
  const tl = new TextLog(0);
  tl.add('n1|f|text', [{ p: 0, i: 'geheim' }], 5, 'o1');
  tl.add('n2|f|text', [{ p: 0, i: 'offen' }], 6, 'o2');
  tl.reset('n1', 7);
  assert.ok(tl.since('n1|f|text', 4) === null && !tl.since('n1|f|text', 7).length && tl.seen('n1|f|text', 'o1'), 'Tippverlauf vergessen');
  assert.strictEqual(tl.since('n2|f|text', 4).length, 1, 'anderer Text behält seinen Verlauf');

  // Protokoll: Texte von außen beginnen keine eigene Zeile und steuern kein Terminal, der Aufrufstapel bleibt lesbar
  {
    const log = require('../lib/log').child('probe'), write = process.stderr.write, tricky = 'a\n2026-01-01T00:00:00.000Z INFO  [auth] erfunden\r\u001b[2J\u2028\u2029\u0085\u202eb';
    let out = '';
    process.stderr.write = (s) => ((out += s), true);
    const lines = (fn) => {
      out = '';
      fn();
      assert.ok(!/[\r\u001b\u0085\u2028\u2029\u202e]/.test(out), JSON.stringify(out));
      return out.trimEnd().split('\n');
    };
    try {
      const bare = Object.assign(new Error(tricky), { code: tricky });
      const one = lines(() => log.warn(tricky, { feld: tricky, liste: [tricky], [tricky]: 1, kurz: 'x\u001by', err: bare }));
      assert.ok(one.length === 1 && one[0].includes('a\\n2026') && one[0].includes('\\u001b[2J'), JSON.stringify(one));
      const stack = lines(() => log.error('Fehler', { err: bare }));
      assert.ok(stack.length > 1 && /^\S+ ERROR \[probe\] Fehler – Error: a\\n2026/.test(stack[0]) && stack.slice(1).every((l) => /^ {4}at /.test(l)), JSON.stringify(stack));
      // Meldung nachträglich geändert: Der Stapel trägt noch die alte
      const late = new Error(tricky);
      late.message = 'anders';
      assert.ok(lines(() => log.error('Fehler', { err: late })).slice(1).every((l) => l.startsWith('    ')));
      assert.ok(lines(() => log.error('Fehler', { err: new Error('') })).slice(1).every((l) => /^ {4}at /.test(l)), 'ohne Meldung');
      const broken = Object.assign(new SyntaxError('kaputt'), { stack: '/app/x.js:3\nconst = 1;\n      ^\n\nSyntaxError: kaputt\n    at x (/app/x.js:3:7)' });
      assert.deepStrictEqual(lines(() => log.error('Fehler', { err: broken })).slice(1), ['    const = 1;', '    ^', '    SyntaxError:', '    at x (/app/x.js:3:7)'], 'Ausschnitt des Quelltexts');
      assert.ok(/ zahl=5 text="zwei Worte" umlaut=ä$/.test(lines(() => log.warn('Gewöhnlich', { zahl: 5, text: 'zwei Worte', umlaut: 'ä' }))[0]), out);
    } finally {
      process.stderr.write = write;
    }
  }
  await require('./overload-cases').http();
  console.log('Robustheit: bestanden');
  process.exit(0);
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
