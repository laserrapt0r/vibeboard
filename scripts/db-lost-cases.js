'use strict';
// Die Datenbank beendet eine Verbindung, während ein Vorgang sie ausgeliehen hat und gerade nichts abfragt. Nachgebaut ist nur das Nötigste ihres Protokolls:
// Jede Anweisung gelingt leer, nach BEGIN endet die Verbindung wie bei idle_in_transaction_session_timeout.
const assert = require('assert');
const net = require('net');

const msg = (type, body) => {
  const head = Buffer.alloc(5);
  head.write(type);
  head.writeInt32BE(body.length + 4, 1);
  return Buffer.concat([head, body]);
};
const ready = msg('Z', Buffer.from('I')), done = msg('C', Buffer.from('SET\0'));
const seen = [];
let cut = true;
const server = net.createServer((s) => {
  let greeted = false, rest = Buffer.alloc(0);
  s.on('error', () => {});
  s.on('data', (d) => {
    if (!greeted) {
      greeted = true;
      return s.write(Buffer.concat([msg('R', Buffer.alloc(4)), ready]));
    }
    rest = Buffer.concat([rest, d]);
    while (rest.length > 4 && rest.length >= 1 + rest.readInt32BE(1)) {
      const end = 1 + rest.readInt32BE(1), type = String.fromCharCode(rest[0]), text = rest.subarray(5, end - 1).toString();
      rest = rest.subarray(end);
      if (type !== 'Q') continue;
      seen.push(text);
      s.write(Buffer.concat([done, ready]));
      if (cut && text === 'BEGIN') setTimeout(() => s.end(msg('E', Buffer.from('SFATAL\0C25P03\0Mterminating connection due to idle-in-transaction timeout\0\0'))), 30);
    }
    return undefined;
  });
});
const pause = (ms) => new Promise((r) => setTimeout(r, ms));

server.listen(0, '127.0.0.1', async () => {
  process.env.DATABASE_URL = `postgres://a:b@127.0.0.1:${server.address().port}/x`;
  const warnings = [];
  process.on('warning', (w) => warnings.push(w.message));
  process.on('uncaughtException', (e) => {
    console.error('Eine beendete Verbindung trifft den ganzen Server:', e);
    process.exit(1);
  });
  const db = require('../lib/db');
  await db.query('SELECT 1');
  assert.ok(/statement_timeout/.test(seen[0]) && seen[1] === 'SELECT 1', `Zeitgrenzen vor der ersten Abfrage → ${seen}`);
  await assert.rejects(db.tx(async (c) => {
    await pause(150);
    await c.query('SELECT 2');
  }), 'der Vorgang selbst scheitert');
  assert.ok(!seen.includes('SELECT 2') && !seen.includes('COMMIT'));
  await assert.rejects(db.tx(() => pause(150)), 'auch ohne weitere Abfrage gilt nichts als gespeichert');
  await assert.rejects(db.migrateWith(db.pool, { upTo: 1, log: () => {} }));
  // Die Verbindung geht nicht in den Vorrat zurück: Danach läuft alles weiter
  cut = false;
  assert.strictEqual(await db.tx(async (c) => (await c.query('SELECT 3'), 'ok')), 'ok');
  assert.ok(seen.includes('SELECT 3') && db.pool.totalCount === 1, `${db.pool.totalCount} Verbindungen`);
  await pause(20);
  assert.deepStrictEqual(warnings, []);
  console.log('Beendete Datenbankverbindungen: bestanden');
  process.exit(0);
});
