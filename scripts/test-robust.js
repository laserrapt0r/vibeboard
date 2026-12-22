'use strict';
// Prüft, dass Fehler auf einer Verbindung den Prozess nicht beenden: echte HTTP-Antworten, die schon beendet oder abgerissen sind.
// Dazu die Bereinigung neuer Elementfelder und das Schreiben von CSV-Dateien.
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

  assert.strictEqual(el({ linkTo: 'frame_1' }).linkTo, 'frame_1');
  for (const o of [{ linkTo: 'e1' }, { linkTo: 'a b' }, { linkTo: '__proto__' }, { linkTo: ['x'] }, { linkTo: 5 }, { type: 'table', linkTo: 'x' }]) assert.ok(!('linkTo' in el(o)), `Verweis verworfen: ${JSON.stringify(o)}`);
  for (const s of ['https://a.de/b', 'mailto:a@b.de', 'a.de', 'www.a-b.de/x?y=1']) assert.strictEqual(el({ link: ` ${s} ` }).link, s);
  for (const s of ['javascript:alert(1)', ' JavaScript:x', 'data:text/html,x', '//a.de', 'a', '', null, 7, {}, 'https://' + 'a'.repeat(5000)]) assert.ok(!('link' in el({ link: s })), `Adresse verworfen: ${JSON.stringify(s)}`.slice(0, 80));

  const { csvCell, toCsv } = await import('../public/js/csv.js');
  for (const s of ['=1+1', '+A1', '-A1', '@SUM(A1)', '  =1+1', '\u00a0=1', '\uff1dA1', '- Punkt', '\t=1', '-1+cmd|x']) assert.match(csvCell(s), /^"?'/, `Formel entschärft: ${JSON.stringify(s)}`);
  for (const s of ['-5', '+3,5 %', '-1.234,50 €', '12', 'a=b', 'x@y.de']) assert.ok(!/^"?'/.test(csvCell(s)), `bleibt, wie es ist: ${s}`);
  assert.strictEqual(csvCell('sagt "ja"; nein\nZeile 2', ';'), '"sagt ""ja""; nein\nZeile 2"');
  assert.strictEqual(csvCell(null), '');
  assert.strictEqual(toCsv([['ä', 'b'], ['1', '']], ';'), '\ufeffä;b\r\n1;\r\n');
  console.log('Robustheit: bestanden');
  process.exit(0);
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
