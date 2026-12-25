'use strict';
// Prüft ohne Datenbank: Dateitypen von Ton und Video, stückweises Ausliefern, Verweise zwischen Boards, Vorlagenpakete samt feindlichen Eingaben
// und Sprachnachrichten am Beitrag. Aufruf: npm run test:packages
process.env.LOG_LEVEL = process.env.LOG_LEVEL || 'silent';
const assert = require('assert');
const http = require('http');
const db = require('../lib/db');
db.query = async () => ({ rows: [], rowCount: 0 });
db.one = async () => null;
const files = require('../lib/files');
const { sendStored, parseRange, PIECE, MAX_RANGE } = require('../lib/send-stored');
const links = require('../lib/board-links');
const { gate, turns } = require('../lib/gate');
const { readRaw, bodyDeadline, BODY_LIMITS } = require('../lib/http');
const sideProcess = require('../lib/side-process');
const areaTemplates = require('../lib/area-templates');
const commentImages = require('../lib/comment-images');
const { compute, LIMITS } = require('../lib/template-package');
const { sanitizeElement } = require('../lib/sanitize');
const { audioType } = require('../lib/recordings');

const get = (port, headers) => new Promise((resolve, reject) => http.get({ port, headers, agent: false }, (res) => {
  const parts = [];
  res.on('data', (d) => parts.push(d));
  res.on('end', () => resolve({ status: res.statusCode, headers: res.headers, body: Buffer.concat(parts) }));
  res.on('error', reject);
}).on('error', reject));

(async () => {
  /* ---- Statische Dateien: Ein abgebrochener Abruf lässt keine Datei offen ---- */
  {
    const fs = require('fs'), path = require('path'), { serveStatic } = require('../lib/http');
    const root = path.join(__dirname, '..', 'public'), name = 'js/core.js', size = fs.statSync(path.join(root, name)).size;
    const server = http.createServer((req, res) => serveStatic(res, root, req.url));
    await new Promise((r) => server.listen(0, '127.0.0.1', r));
    const { port } = server.address();
    const open = () => fs.readdirSync('/proc/self/fd').filter((n) => { try { return fs.readlinkSync('/proc/self/fd/' + n).endsWith(name); } catch { return false; } }).length;
    await Promise.all(Array.from({ length: 20 }, () => new Promise((done) => http.get({ port, path: '/' + name, agent: false }, (res) => res.once('data', () => { res.destroy(); done(); })).on('error', done))));
    for (const end = Date.now() + 5000; open() && Date.now() < end;) await new Promise((r) => setTimeout(r, 20));
    assert.strictEqual(open(), 0, 'Dateien nach Abbruch noch offen');
    const whole = await new Promise((ok, no) => http.get({ port, path: '/' + name, agent: false }, (res) => { let n = 0; res.on('data', (d) => (n += d.length)); res.on('end', () => ok(n)); }).on('error', no));
    assert.strictEqual(whole, size, 'ganze Datei kommt weiter an');
    server.close();
  }

  /* ---- Teilbereiche ---- */
  {
    const cases = [['bytes=0-', { from: 0, to: 99 }], ['bytes=10-19', { from: 10, to: 19 }], ['bytes=90-500', { from: 90, to: 99 }], ['bytes=-10', { from: 90, to: 99 }], ['bytes=-500', { from: 0, to: 99 }], ['bytes=100-', 'bad'], ['bytes=-0', 'bad'],
      ['bytes=20-10', null], ['bytes=-', null], ['bytes=0-1,5-6', null], ['zeilen=0-1', null], ['bytes=0x1-2', null], ['bytes=1e2-', null], ['bytes=9999999999999999999-', null], [undefined, null]];
    for (const [head, want] of cases) assert.deepStrictEqual(parseRange(head, 100), want, String(head));

    const data = Buffer.alloc(5 * 1024 * 1024 + 7, 0);
    for (let i = 0; i < data.length; i += 997) data[i] = i % 251;
    let reads = [], gone = false, ranges = true;
    const server = http.createServer(async (req, res) => {
      const sent = await sendStored(req, res, { user: { id: req.headers['x-person'] || '1' }, boardId: 'b', size: data.length, version: 'v1', headers: { 'Content-Type': 'video/mp4' }, ranges, again: async () => {}, read: async (from, length) => {
        reads.push(length);
        return gone ? null : data.subarray(from, from + length);
      } });
      if (sent === null) res.writeHead(404).end();
    }).listen(0);
    await new Promise((r) => server.once('listening', r));
    const { port } = server.address();
    const whole = await get(port, {});
    assert.ok(whole.status === 200 && whole.body.equals(data) && whole.headers['accept-ranges'] === 'bytes');
    assert.ok(Math.max(...reads) <= PIECE, 'nie mehr als ein Stück im Speicher');
    const open = await get(port, { Range: 'bytes=0-' });
    assert.deepStrictEqual([open.status, open.body.length, open.headers['content-range']], [206, MAX_RANGE, `bytes 0-${MAX_RANGE - 1}/${data.length}`], 'ein offener Teilbereich ist begrenzt');
    const mid = await get(port, { Range: 'bytes=700000-1400000' });
    assert.ok(mid.status === 206 && mid.body.equals(data.subarray(700000, 1400001)));
    const last = await get(port, { Range: 'bytes=-7' });
    assert.ok(last.status === 206 && last.body.equals(data.subarray(-7)));
    const far = await get(port, { Range: `bytes=${data.length}-` });
    assert.deepStrictEqual([far.status, far.headers['content-range'], far.body.length], [416, `bytes */${data.length}`, 0]);
    assert.strictEqual((await get(port, { 'If-None-Match': '"v1"' })).status, 304);
    assert.strictEqual((await get(port, { Range: 'bytes=0-9', 'If-Range': '"alt"' })).status, 200, 'veralteter Stand: ganze Datei');
    assert.strictEqual((await get(port, { Range: 'bytes=0-9', 'If-Range': '"v1"' })).status, 206);
    ranges = false;
    assert.strictEqual((await get(port, { Range: 'bytes=0-9' })).status, 200, 'ohne Teilbereiche immer ganz');
    gone = true;
    assert.strictEqual((await get(port, {})).status, 404, 'vor den Kopfzeilen gelöscht');
    gone = false;
    ranges = true;
    // Viele auf einmal: Eine Person bekommt nicht mehr als ihre Plätze, wartet aber, statt abgewiesen zu werden
    reads = [];
    const many = await Promise.all(Array.from({ length: 30 }, (_, i) => get(port, { Range: `bytes=${i * 1000}-${i * 1000 + 999}` })));
    assert.ok(many.every((r, i) => r.status === 206 && r.body.equals(data.subarray(i * 1000, i * 1000 + 1000))), 'Mehrere Aufnahmen zugleich');
    server.close();
  }

  /* ---- Während des Auslieferns endet das Recht ---- */
  {
    const size = 40 * PIECE; // mehr, als in die Puffer der Verbindung passt
    let checks = 0, allow = Infinity;
    const server = http.createServer((req, res) => sendStored(req, res, {
      user: { id: '1' }, boardId: 'b', size, version: 'v1', headers: {}, read: async (from, length) => Buffer.alloc(length), againMs: 0,
      again: async () => {
        if (++checks > allow) throw new Error('kein Recht mehr');
      },
    })).listen(0);
    await new Promise((r) => server.once('listening', r));
    const load = () => new Promise((resolve) => http.get({ port: server.address().port, agent: false }, (res) => {
      let n = 0;
      res.on('data', (d) => (n += d.length));
      res.on('error', () => {});
      res.on('close', () => resolve({ n, complete: res.complete }));
    }));
    assert.deepStrictEqual(await load(), { n: size, complete: true }, 'mit Recht: vollständig');
    assert.strictEqual(checks, 40, 'geprüft vor jedem Stück');
    [checks, allow] = [0, 3];
    const cut = await load();
    assert.ok(!cut.complete && cut.n <= 4 * PIECE, `nach dem Entzug kommt nichts mehr: ${cut.n}`);
    server.close();
    // Ohne diese Prüfung keine Auslieferung: Sonst bräche nur eine langsame ab, und das still
    await assert.rejects(sendStored({ headers: {} }, {}, { user: { id: '1' }, boardId: 'b', size: 1, version: 'v1', headers: {}, read: async () => Buffer.alloc(1) }), TypeError);
    // Während des Wartens auf einen Leseplatz endet das Recht: Das wartende Stück geht nicht mehr hinaus
    let right = true, given = 0, open;
    const hold = new Promise((r) => (open = r));
    const slow = http.createServer((req, res) => sendStored(req, res, {
      user: { id: '7' }, boardId: 'b', size: 10, version: 'v1', headers: {}, againMs: 50,
      read: async (from, length) => {
        given++;
        await hold;
        return Buffer.alloc(length);
      },
      again: async () => {
        if (!right) throw new Error('kein Recht mehr');
      },
    }).catch(() => res.writeHead(403).end())).listen(0);
    await new Promise((r) => slow.once('listening', r));
    const four = Array.from({ length: 4 }, () => get(slow.address().port, {}));
    while (given < 3) await new Promise((r) => setTimeout(r, 5)); // drei Plätze je Person, die vierte wartet
    right = false;
    setTimeout(open, 100);
    assert.deepStrictEqual((await Promise.all(four)).map((r) => r.status).sort(), [200, 200, 200, 403], 'das Warten zählt mit');
    assert.strictEqual(given, 3);
    slow.close();

    // Ein Board voller Vorschauen: Der Browser fordert alle auf einmal an, und keine darf mit einer Absage enden
    const wall = http.createServer((req, res) => sendStored(req, res, { user: { id: '8' }, boardId: 'b', picture: true, size: 10, version: 'v1', headers: {}, again: async () => {}, read: async (from, length) => {
      await new Promise((r) => setTimeout(r, 2));
      return Buffer.alloc(length);
    } }).catch((e) => res.writeHead(e.status || 500).end())).listen(0);
    await new Promise((r) => wall.once('listening', r));
    const seen = await Promise.all(Array.from({ length: 300 }, () => get(wall.address().port, {})));
    assert.deepStrictEqual([...new Set(seen.map((r) => r.status))], [200], 'viele Bilder auf einmal');
    wall.close();
  }

  /* ---- Plätze ---- */
  {
    const run = gate(2, { mine: 'eigene', busy: 'alle' });
    let free;
    const wait = new Promise((r) => (free = r));
    const a = run(1, () => wait), b = run(2, () => wait);
    await assert.rejects(run('1', () => 0), (e) => e.status === 429 && e.message === 'eigene');
    await assert.rejects(run(3, () => 0), (e) => e.status === 429 && e.message === 'alle');
    free();
    await Promise.all([a, b]);
    await assert.rejects(run(1, async () => {
      throw new Error('kaputt');
    }), /kaputt/);
    assert.strictEqual(await run(1, () => 5), 5, 'auch nach einem Fehler ist der Platz wieder frei');

    const enter = turns({ running: 3, mine: 2, waiting: 2, waitMs: 60, message: 'voll' });
    const full = (e) => e.status === 429 && e.message === 'voll' && e.retryAfter > 0;
    const [x1, x2] = [await enter('x'), await enter('x')];
    let third = false;
    const x3 = enter('x').then((leave) => {
      third = true;
      return leave;
    });
    const y1 = await enter('y');
    assert.ok(!third, 'Wer seine Plätze belegt, wartet und hält andere nicht auf');
    const gone = new (require('events'))();
    const left = assert.rejects(enter('x', gone), full);
    await assert.rejects(enter('x'), full, 'Schlange je Person begrenzt');
    gone.emit('close');
    await left;
    x1();
    x1(); // zweimal zählt einmal
    const l3 = await x3;
    await assert.rejects(enter('x'), full, 'Wartezeit begrenzt');
    for (const leave of [x2, y1, l3]) leave();
    const again = await Promise.all([enter('z'), enter('z'), enter('y')]);
    for (const leave of again) leave();

    // Wer schon viel belegt, rückt nicht vor anderen nach
    const fair = turns({ running: 4, mine: 4, few: 2, together: 3, waitMs: 1000, message: 'voll' }), order = [];
    const held = [await fair('a'), await fair('a'), await fair('b'), await fair('b')];
    const later = ['a', 'a', 'c'].map((who) => fair(who).then((leave) => (order.push(who), leave)));
    held[0]();
    await new Promise(setImmediate);
    assert.deepStrictEqual(order, ['c'], 'zuerst, wer noch keinen Platz hat');
    held[2]();
    await new Promise(setImmediate);
    assert.deepStrictEqual(order, ['c', 'a'], 'ab der Hälfte höchstens few je Person');
    held[1]();
    held[3]();
    for (const leave of await Promise.all(later)) leave();
    // Gäste zählen auch gemeinsam
    const guests = await Promise.all(['g1', 'g2', 'g3'].map((g) => fair(g, null, 'gäste')));
    let fourth = false;
    const g4 = fair('g4', null, 'gäste').then((leave) => {
      fourth = true;
      return leave;
    });
    (await fair('mitglied'))();
    await new Promise(setImmediate);
    assert.ok(!fourth, 'Gäste eines Boards lassen anderen Platz');
    guests[0]();
    (await g4)();
    for (const leave of guests.slice(1)) leave();
  }

  /* ---- Tröpfelnde Uploads ---- */
  {
    const before = { ...BODY_LIMITS };
    Object.assign(BODY_LIMITS, { bodyMs: 300, tickMs: 50, ticks: 4, bytesPerSecond: 100000 });
    const seen = [];
    const server = http.createServer((req, res) => {
      bodyDeadline(req, res);
      readRaw(req, 1e6, { steady: req.url !== '/anders', patient: req.url === '/klein', ...(req.url === '/eilig' ? { pace: 1000000 } : {}) }).then((b) => [200, String(b.length)], (e) => [e.status || 499, e.message]).then(([status, text]) => {
        seen.push(status);
        if (!res.destroyed) res.writeHead(status, { Connection: 'close' }).end(text);
      });
    }).listen(0);
    await new Promise((r) => server.once('listening', r));
    // Schickt alle 20 ms size Bytes, insgesamt n-mal
    const drip = (path, size, n, first = 0) => new Promise((resolve) => {
      const req = http.request({ port: server.address().port, path, method: 'POST', agent: false, headers: { 'Content-Length': first + size * n } }, (res) => {
        res.resume();
        resolve(res.statusCode);
      });
      req.on('error', () => resolve('getrennt'));
      if (first) req.write(Buffer.alloc(first));
      let left = n;
      const t = setInterval(() => {
        if (req.destroyed || left-- <= 0) {
          clearInterval(t);
          req.end();
        } else req.write(Buffer.alloc(size));
      }, 20);
    });
    const t0 = Date.now();
    assert.strictEqual(await drip('/datei', 1, 500), 408, 'tröpfelnd');
    assert.ok(Date.now() - t0 < 1500, 'und zwar bald');
    assert.strictEqual(await drip('/datei', 1, 500, 500000), 408, 'erst schnell, dann tröpfelnd');
    assert.strictEqual(await drip('/klein', 10, 12), 200, 'klein und langsam, aber innerhalb der üblichen Frist');
    assert.strictEqual(await drip('/klein', 1, 500), 408, 'danach gilt auch hier das Mindesttempo');
    assert.strictEqual(await drip('/datei', 8000, 40), 200, 'stetig, aber länger als die Frist der übrigen Routen');
    assert.strictEqual(await drip('/eilig', 8000, 40), 408, 'eigenes, höheres Mindesttempo');
    assert.ok([408, 'getrennt'].includes(await drip('/anders', 8000, 40)), 'Für andere Routen bleibt die feste Frist');
    assert.strictEqual(await drip('/anders', 100, 3), 200);
    server.close();
    Object.assign(BODY_LIMITS, before);
  }

  /* ---- Rechnen im eigenen Prozess ---- */
  {
    const os = require('os'), fs = require('fs'), path = require('path');
    const file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'vb-')), 'probe.js');
    fs.writeFileSync(file, `require(${JSON.stringify(require.resolve('../lib/side-process'))}).answer((m) => {
      if (m === 'umgebung') return Object.keys(process.env);
      if (m === 'schleife') for (;;);
      if (m === 'viel') return 'x'.repeat(5e6);
      if (m === 'laut') { console.error('x'.repeat(1e6)); process.exit(3); }
      if (m === 'speicher') return JSON.parse('[' + '[],'.repeat(5e6) + '0]').length;
      return m;
    });`);
    process.env.GEHEIMNIS_PROBE = 'x';
    const run = (m) => sideProcess.run(file, m, { memoryMb: 64, ms: 3000, maxOutput: 1e6 });
    assert.deepStrictEqual((await run({ a: Buffer.from('ä') })).value, { a: Buffer.from('ä') });
    assert.ok(!(await run('umgebung')).value.some((k) => /GEHEIMNIS|PG|DATABASE|PATH/.test(k)), 'erbt keine Umgebung');
    assert.strictEqual((await run('schleife')).stopped, 'time');
    assert.strictEqual((await run('viel')).stopped, 'size');
    const loud = await run('laut');
    assert.ok(loud.stopped === 'died' && loud.stderr.length <= 2000);
    // Ohne freie Dateinummern liefert spawn einen Prozess ohne Leitungen und meldet den Fehler erst danach
    const cp = require('child_process'), spawn0 = cp.spawn;
    delete require.cache[require.resolve('../lib/side-process')];
    cp.spawn = () => {
      const p = new (require('events'))();
      process.nextTick(() => p.emit('error', Object.assign(new Error('spawn EMFILE'), { code: 'EMFILE' })));
      return p;
    };
    const failed = await require('../lib/side-process').run(file, 1, { memoryMb: 64, ms: 3000, maxOutput: 1e6 });
    cp.spawn = spawn0;
    delete require.cache[require.resolve('../lib/side-process')]; // die Fassung mit dem nachgebauten spawn
    assert.ok(failed.stopped === 'died' && failed.code === 'EMFILE', 'ein gescheiterter Start beendet den Server nicht');
    assert.strictEqual((await run('speicher')).stopped, 'died', 'Speichermangel in JSON.parse beendet nur den eigenen Prozess');
  }

  /* ---- Sprachnachricht: verbraucht erst mit dem Beitrag ---- */
  {
    const calls = [];
    const { one, query } = db;
    let sent = false;
    db.one = async (sql) => {
      if (!/UPDATE comment_images SET sent = true/.test(sql) || sent) return null;
      sent = true;
      return { id: 'abcdefgh1234', duration_ms: 900 };
    };
    db.query = async (sql) => {
      calls.push(sql);
      if (/SET sent = false/.test(sql)) sent = false;
      return { rows: [], rowCount: 1 };
    };
    const settings = require('../lib/settings'), get0 = settings.get;
    settings.get = async () => ({ collab: { voiceComments: true, voiceMaxSeconds: 60 } });
    const user = { id: 1, role: 'user' }, take = () => commentImages.voiceForMessage('b', user, 'abcdefgh1234');
    const both = await Promise.allSettled([take(), take()]);
    assert.strictEqual(both.filter((r) => r.status === 'fulfilled').length, 1, 'nur ein Beitrag bekommt sie');
    await commentImages.releaseVoice('b', user, 'abcdefgh1234');
    assert.strictEqual((await take()).id, 'abcdefgh1234', 'nach dem Freigeben wieder verwendbar');
    assert.ok(calls.every((sql) => /created_by = \$2/.test(sql) && /duration_ms IS NOT NULL/.test(sql)));
    settings.get = get0;
    Object.assign(db, { one, query });
  }

  /* ---- Dateitypen ---- */
  {
    const head = (...parts) => Buffer.concat([...parts.map((p) => Buffer.from(p, 'latin1')), Buffer.alloc(64)]);
    const real = {
      mp4: head('\0\0\0\x20ftypisom'), mov: head('\0\0\0\x14ftypqt  '), m4a: head('\0\0\0\x20ftypM4A '), webm: head('\x1a\x45\xdf\xa3\x9f\x42\x86\x81\x01\x42\x82\x84webm'), mp3: head('ID3\x04'), ogg: head('OggS\0'), wav: head('RIFF\0\0\0\0WAVEfmt '),
    };
    const html = head('<!doctype html><script>alert(1)</script>'), svg = head('<svg xmlns="http://www.w3.org/2000/svg">');
    for (const [ext, buf] of Object.entries(real)) {
      const [mime, is] = files.mediaOf('Aufnahme.' + ext.toUpperCase());
      assert.ok(files.MEDIA_MIMES.has(mime) && /^(audio|video)\//.test(mime) && is(buf), ext);
      for (const wrong of [html, svg, Buffer.alloc(0), Buffer.from('%PDF-1.7'), head('PK\x03\x04')]) assert.ok(!is(wrong), `${ext} nimmt nur Aufnahmen`);
    }
    assert.ok(!files.mediaOf('x.mp4')[1](head('\0\0\0\x20ftypavif')) && !files.mediaOf('x.webm')[1](head('\x1a\x45\xdf\xa3\x9f\x42\x82\x88matroska')), 'Bilder und Matroska nicht');
    for (const name of ['x.html', 'x.svg', 'x.constructor', 'x', 'mp4', 'x.mp4.html', '']) assert.strictEqual(files.mediaOf(name), null, name);
    const s = { files: true, media: true, fileMaxMb: 10, mediaMaxMb: 25 };
    assert.deepStrictEqual([files.maxMb('a.mp4', s), files.maxMb('a.pdf', s)], [25, 10]);
    files.assertAllowed('a.mp4', s);
    files.assertAllowed('a.pdf', { ...s, media: false });
    for (const [name, off] of [['a.mp4', { media: false }], ['a.mp4', { files: false }], ['a.pdf', { files: false }]]) assert.throws(() => files.assertAllowed(name, { ...s, ...off }), (e) => e.status === 403);
    assert.ok(audioType(real.ogg) && !audioType(html));
  }

  /* ---- Sprachnachricht am Beitrag ---- */
  {
    const said = (voice) => sanitizeElement({ id: 'k1', type: 'comment', x: 0, y: 0, thread: [{ id: 'm1', uid: '1', author: 'A', text: '', ts: 1, voice }] })?.thread?.[0]?.voice;
    assert.deepStrictEqual(said({ id: 'abcdefgh1234', ms: 4200, src: 'https://fremd.example/x' }), { id: 'abcdefgh1234', ms: 4200 }, 'nur Kennung und Dauer');
    for (const bad of [{ id: '../../etc', ms: 1 }, { id: 5 }, 'abcdefgh1234', [], null]) assert.strictEqual(said(bad), undefined);
  }

  /* ---- Verweise zwischen Boards ---- */
  {
    const ids = new Map([['boardEins1', 0], ['boardZwei2', 1]]), next = ['neuEins000', 'neuZwei000'], own = ['tafel.example.org'];
    const el = { id: 't1', type: 'text', text: 'Siehe https://tafel.example.org/board/boardZwei2#el=x und mehr', link: 'https://tafel.example.org/board/boardEins1', src: 'data:/board/boardEins1', runs: [{ s: 0, e: 5, b: true }, { s: 54, e: 57, b: true }] };
    const word = (e) => e.text.slice(e.runs[1].s, e.runs[1].e), before = word(el);
    const held = links.toHolders(el, ids);
    assert.strictEqual(held.text, 'Siehe https://board.invalid/1#el=x und mehr');
    assert.ok(held.link === 'https://board.invalid/0' && held.src === el.src && word(held) === before, 'Formatierung bleibt am Wort');
    const back = links.fromHolders(held, 'https://neu.example.org', next);
    assert.ok(back.text === 'Siehe https://neu.example.org/board/neuZwei000#el=x und mehr' && back.link === 'https://neu.example.org/board/neuEins000' && word(back) === before);
    assert.strictEqual(links.toHolders({ id: 'a', type: 'text', text: 'https://tafel.example.org/board/fremdesBoard' }, ids).text, 'https://tafel.example.org/board/fremdesBoard', 'andere Boards bleiben');
    assert.strictEqual(links.fromHolders({ id: 'a', type: 'text', text: 'https://board.invalid/7 https://board.invalid/1234' }, 'https://neu.example.org', next).text, 'https://board.invalid/7 https://board.invalid/1234', 'unbekannte Nummern bleiben ohne Ziel');

    for (const url of ['https://tafel.example.org/x', 'https://a.tafel.example.org', 'http://localhost:3000', 'http://10.0.0.5/', 'http://[::1]/', 'https://wiki.intranet/x', 'http://server/', 'mailto:a@b.de', 'https://fremd.example.com/board/abcdef123', 'https://board.invalid/abc', 'http://2130706433/']) assert.ok(links.isInner(url, own), url);
    for (const url of ['https://example.com/', 'https://nichttafel.example.org/', 'https://board.invalid/12', 'https://board.invalid/3#el=a']) assert.ok(!links.isInner(url, own), url);
    const text = 'Frag anna.muster@firma.example oder http://10.1.2.3/plan, sonst https://example.com/a';
    const out = links.withoutInner({ id: 'a', type: 'text', text, link: 'http://10.1.2.3/', runs: [{ s: 0, e: 4, b: true, l: 'http://10.1.2.3/' }] }, own);
    assert.ok(out.text.length === text.length && !/anna|firma|10\.1/.test(JSON.stringify(out)) && out.text.includes('https://example.com/a') && !('link' in out) && !('l' in out.runs[0]));
    assert.strictEqual(links.withoutInner({ id: 'a', type: 'link', url: 'http://10.1.2.3/' }, own), null);
    // Freier Text: was verdeckt wird und was stehen bleibt
    for (const t of ['max@müller.de', 'jürgen.müller@firma.example', 'tafel.example.org/board/abcdef123', 'tafel.example.org/intern', 'ftp://10.0.0.5/x', '\\\\server\\freigabe\\Plan.docx', 'HTTPS://TAFEL.example.org/x', 'https://user:geheim@example.com/', 'https://[fd00::1]/x', 'http://0x7f.1/',
      'smb://nas/x', 'file:///home/x', 'wiki.lan', 'server:8080/x', 'nas01.home/x', '192.168.1.5', 'fd00::1', 'mailto:a%40b.de', 'tel:+49123', 'xmpp:max@firma.example', 'andere.example.com/board/abcdef123']) {
      const got = links.scrub(`Siehe ${t} heute`, own);
      assert.ok(/^Siehe •+ heute$/.test(got) && got.length === t.length + 12, `${t} → ${got}`);
    }
    for (const t of ['https://example.com/a?b=c#d', 'Version 4.47.0 um 12:30:45', '@anna hallo', 'paket@1.2.3', 'Verhältnis 3:2/1', 'std::vector a::b', 'https://board.invalid/3', 'a\\\\b', 'Mach.Private']) assert.strictEqual(links.scrub(t, own), t);
    assert.ok(!links.scrub('Plan auf tafel.müller.example/x', ['tafel.xn--mller-kva.example']).includes('müller'), 'eigener Name mit Umlaut');
    assert.deepStrictEqual(links.scrubAll({ name: 'a@b.de', list: ['http://intranet/x', 5] }, own), { name: '••••••', list: ['•••••••••••••••••', 5] });

    // 8 MB je Text: Das Umschreiben läuft im Server und darf ihn nicht aufhalten, das Bereinigen im eigenen Prozess muss in dessen Frist passen
    const MB8 = 8 * 1024 * 1024, big = (unit) => unit.repeat(MB8 / unit.length) + ' /board/x';
    const took = (work) => {
      const t0 = performance.now();
      work();
      return performance.now() - t0;
    };
    for (const unit of ['a', 'a.', 'a/board/', '/board/boardEins1', 'https://board.invalid/0 ', 'http://', 'ü']) {
      const text = big(unit), slow = Math.max(took(() => links.toHolders({ id: 'a', type: 'text', text }, ids)), took(() => links.fromHolders({ id: 'a', type: 'text', text }, 'https://neu.example.org', next)));
      assert.ok(slow < 1500, `Verweise in 8 MB „${unit}“: ${Math.round(slow)} ms`);
    }
    for (const unit of ['a', 'a@', 'a@b.', 'http://a', 'mailto:', '\\\\a', ':', 'a1:', '1.', 'ü.', 'a/']) {
      const text = big(unit), slow = Math.max(took(() => links.scrub(text, own)), took(() => links.isInner(text, own)));
      assert.ok(slow < 8000, `Bereinigen von 8 MB „${unit}“: ${Math.round(slow)} ms`);
    }
  }

  /* ---- Bereichsvorlage: Abbild und Umschreiben ---- */
  {
    const board = (elements) => ({ id: 'b', name: 'Eins', session: {}, elements: new Map(elements.map((e) => [e.id, e])) });
    const note = (id, text) => ({ id, type: 'sticky', x: 0, y: 0, w: 10, h: 10, text });
    const b = board([note('n1', 'vorher')]), shot = areaTemplates.snapshot(b, 10, 1e6);
    b.elements.get('n1').text = 'nachher';
    assert.ok(shot.elements.length === 1 && shot.elements[0].includes('vorher'), 'Das Abbild ändert sich nicht mehr');
    assert.throws(() => areaTemplates.snapshot(board([note('n1', 'x'), note('n2', 'x')]), 1, 1e6), (e) => e.status === 409);
    assert.throws(() => areaTemplates.snapshot(board([note('n1', 'x'.repeat(1000))]), 10, 900), (e) => e.status === 409, 'ungepackte Größe');
    let ticks = 0;
    const timer = setInterval(() => ticks++, 1);
    const wait = (x) => {
      for (const end = performance.now() + 4; performance.now() < end;);
      return x * 2;
    };
    assert.deepStrictEqual(await areaTemplates.inSteps([1, 2, 3, 4, 5, 6, 7, 8, 9], wait), [2, 4, 6, 8, 10, 12, 14, 16, 18]);
    clearInterval(timer);
    assert.ok(ticks > 0, 'Dazwischen kommen andere an die Reihe');
  }

  /* ---- Vorlagenpakete ---- */
  {
    const refused = (file, what) => assert.rejects(compute({ op: 'unpack', file: Buffer.isBuffer(file) ? file : Buffer.from(typeof file === 'string' ? file : JSON.stringify(file)) }), (e) => e.status === 422, what);
    const box = (o = {}) => ({ id: 'a1', type: 'sticky', x: 0, y: 0, w: 100, h: 100, text: 'Hallo', ...o });
    const pack = (elements, o = {}) => ({ format: LIMITS.format, version: 1, templates: [{ name: 'V', elements }], ...o });
    const read = async (d) => {
      const r = await compute({ op: 'unpack', file: Buffer.from(JSON.stringify(d)) });
      return { ...r, els: r.templates.map((t) => JSON.parse(t.data)) };
    };
    const png = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';

    // Aus der Datenbank in die Datei und zurück
    const own = ['tafel.example.org'];
    const secret = { author: 'Anna Muster', authorId: '7', uid: '7', reactions: { '👍': { 7: 'Anna Muster' } } };
    const made = await compute({ op: 'pack', own, templates: [{ name: 'Rückblick', description: 'D', icon: '⭐', lang: 'de', tags: ['x'], data: JSON.stringify([
      box({ ...secret, text: 'Text http://10.0.0.8/plan und a.b@firma.example' }), { id: 'b1', type: 'image', x: 0, y: 0, w: 10, h: 10, src: png, ...secret }, { id: 'd1', type: 'file', x: 0, y: 0, w: 10, h: 10, fileId: 'abcdefgh1234', name: 'Geheim.pdf' },
      { id: 'l1', type: 'link', x: 0, y: 0, w: 100, h: 100, url: 'https://tafel.example.org/intern' }, { id: 'k1', type: 'comment', x: 0, y: 0, thread: [{ id: 'm', uid: '7', author: 'Anna Muster', text: 'psst', ts: 1 }] },
      { id: 'c1', type: 'connector', from: { id: 'a1' }, to: { id: 'l1' } }]) }], areas: [{ name: 'Bereich', description: '', icon: '🗂️', data: JSON.stringify([{ name: 'Eins', description: '', icon: '', classId: '4711', config: {}, elements: [box({ link: 'https://board.invalid/1' })] }, { name: 'Zwei', config: {}, elements: [] }]) }] });
    assert.ok(!/Anna|firma|10\.0\.0|tafel|Geheim|psst|4711|authorId/.test(made.file), made.file);
    assert.strictEqual(made.skipped, 1, 'die Linkkarte ins eigene Netz');
    const again = await compute({ op: 'unpack', file: Buffer.from(made.file) });
    assert.deepStrictEqual([again.templates.length, again.areas[0].boards.length, again.images.length], [1, 2, 1]);
    assert.deepStrictEqual(JSON.parse(again.templates[0].data).map((e) => e.id), ['a1', 'b1'], 'die Verbindung ins Leere fehlt');
    assert.strictEqual(JSON.parse(again.areas[0].boards[0].data)[0].link, 'https://board.invalid/1');

    // Dokumente: Der Inhalt kommt mit, Adressen des eigenen Netzes weder im Text noch in Links oder Vorschau
    const paper = { id: 'dk', type: 'doc', x: 0, y: 0, w: 300, h: 400, title: 'Plan a.b@firma.example', docRef: 'fremd/x', docRev: 5, body: { text: '# Los http://10.0.0.8/plan\nmehr dazu', runs: [{ s: 2, e: 5, b: true, l: 'http://10.0.0.8/' }, { s: 27, e: 31, l: 'https://example.com/' }], saves: ['abcdefgh'], rev: 7 } };
    const sent = await compute({ op: 'pack', own, templates: [{ name: 'D', description: '', icon: '⭐', lang: 'de', tags: [], data: JSON.stringify([paper]) }], areas: [] });
    assert.ok(!/firma|10\.0\.0|saves|docRe[fv]/.test(sent.file), sent.file);
    const back = JSON.parse((await compute({ op: 'unpack', file: Buffer.from(sent.file) })).templates[0].data)[0];
    assert.ok(back.body.text.startsWith('# Los ') && back.body.text.endsWith('\nmehr dazu') && back.body.runs[0].b && !back.body.runs[0].l && back.body.runs[1].l === 'https://example.com/' && back.docLen === back.body.text.length, JSON.stringify(back));

    // Feindliche Dateien
    await refused('', 'leer');
    await refused('kein JSON', 'kein JSON');
    await refused('[' .repeat(2e6), 'tief verschachtelt');
    await refused('{"format":"vibeboard-templates","version":1,"templates":' + '['.repeat(60) + ']'.repeat(60) + '}', 'tiefer als erlaubt');
    for (const [d, what] of [[[], 'Liste'], [{}, 'ohne Kennzeichen'], [pack([box()], { format: 'anders' }), 'anderes Format'], [pack([box()], { version: 2 }), 'neuere Fassung'], [pack([box()], { version: '1' }), 'Fassung als Text'], [pack('x'), 'Elemente als Text'], [pack([]), 'leere Vorlage'],
      [pack([box()], { templates: { length: 1 } }), 'Vorlagen als Objekt'], [pack([box()], { templates: [null] }), 'null'], [{ format: LIMITS.format, version: 1, areas: [{ name: 'x', boards: [] }] }, 'Bereich ohne Boards'],
      [pack([box()], { templates: Array(LIMITS.templates + 1).fill({ name: 'x', elements: [box()] }) }), 'zu viele Vorlagen'], [pack(Array(LIMITS.perTemplate + 1).fill(0)), 'zu viele Elemente'],
      [{ format: LIMITS.format, version: 1, areas: [{ name: 'x', boards: Array(LIMITS.boards + 1).fill({ name: 'b', elements: [] }) }] }, 'zu viele Boards']]) await refused(d, what);
    const { els } = await read(pack([box(), box({ text: 'doppelt' }), box({ id: 'a2', type: 'script' }), box({ id: 'a3', link: 'javascript:alert(1)', ...secret, locked: true, priv: '7', hidden: true, unbekannt: 1 }), box({ id: 'a4', text: 'a\u0000b\ud800' }), 5, null, 'x',
      { id: 'a5', type: 'image', x: 0, y: 0, w: 1, h: 1, src: 'https://fremd.example/zaehler.png' }, { id: 'a6', type: 'image', x: 0, y: 0, w: 1, h: 1, src: 'data:text/html;base64,PGI+' }, box({ id: '../x' }), { id: 'c9', type: 'connector', from: { id: 'a1' }, to: { id: 'fehlt' } }]));
    const text = JSON.stringify(els[0]);
    assert.ok(!/javascript|Anna|doppelt|fremd\.example|text\/html|unbekannt|\\u0000|\\ud800|\.\.\/x/.test(text), text);
    assert.deepStrictEqual(els[0].filter((e) => e.type === 'sticky').map((e) => e.id), ['a1', 'a3', 'a4']);
    assert.ok(!els[0].some((e) => e.priv || e.hidden || e.type === 'connector'));
    // Viele winzige Werte: Daran brach V8 im Thread den ganzen Prozess ab. Der Server muss weiterlaufen und antworten, auch ohne die Zählung vorab.
    const head = `{"format":"${LIMITS.format}","version":1,"templates":[{"name":"x","elements":[`;
    let last = Date.now(), gap = 0;
    const beat = setInterval(() => {
      gap = Math.max(gap, Date.now() - last);
      last = Date.now();
    }, 20);
    const { values } = LIMITS;
    for (const count of [values, Infinity]) {
      LIMITS.values = count;
      for (const unit of count === values ? ['[],', '{},', '0,', '"",', '{"a":0},'] : ['[],']) {
        const many = Buffer.alloc(Math.floor(30 * 1024 * 1024 / unit.length) * unit.length, unit); // als Puffer, damit der Test selbst wenig braucht
        last = Date.now();
        await refused(Buffer.concat([Buffer.from(head), many, Buffer.from('0]}]}')]), `30 MB aus ${unit}`);
        await assert.rejects(compute({ op: 'pack', own: [], areas: [], templates: [{ name: 'x', data: `[${many.toString('latin1')}0]` }] }), (e) => e.status === 422, `Ausgeben: ${unit}`);
      }
    }
    LIMITS.values = values;
    clearInterval(beat);
    assert.ok(gap < 2000, `Der Server stand ${gap} ms`);
    assert.strictEqual((await read(pack([box()]))).els[0].length, 1, 'danach geht es weiter');

    // Auch Namen, Beschreibungen, Schlagwörter, Kartenfelder und Ebenen werden bereinigt
    const leak = 'anna@firma.example http://10.0.0.8/plan', all = await compute({ op: 'pack', own, templates: [{ name: leak, description: leak, tags: [leak], icon: '⭐', lang: 'de', data: JSON.stringify([box({ text: leak })]) }],
      areas: [{ name: leak, description: leak, icon: '', data: JSON.stringify([{ name: leak, description: leak, icon: '', config: { cardFields: [{ id: 'cf_abcd', name: leak, type: 'select', options: [leak] }], layers: [{ id: 'l_abcd', name: leak }] }, elements: [box()] }]) }] });
    assert.ok(!/anna|firma|10\.0/.test(all.file) && all.file.includes('cf_abcd') && all.file.includes('l_abcd'), all.file);
    // Geerbte Eigenschaften lassen sich nicht unterschieben
    await compute({ op: 'unpack', file: Buffer.from('{"format":"vibeboard-templates","version":1,"templates":[{"name":"x","__proto__":{"boese":1},"elements":[{"id":"a1","type":"sticky","x":0,"y":0,"w":9,"h":9,"text":"t","__proto__":{"boese":1}}]}]}') }).then((r) => assert.ok(!JSON.stringify(r).includes('boese') && ({}).boese === undefined));
    // Viel Inhalt bleibt unter der Zeitgrenze
    const t0 = performance.now();
    await read(pack(Array.from({ length: 5000 }, (_, i) => box({ id: 'e' + i, text: 'Wort '.repeat(100) }))));
    console.log(`Paket mit 5000 Elementen einlesen: ${Math.round(performance.now() - t0)} ms`);
  }
  // Archiv für Prüfungen: Namen bleiben im Ordner, große Dateien gehen stückweise, ZIP64 greift ab der Grenze
  {
    const { zipStream, safeName } = require('../lib/zip-stream'), { names } = require('../lib/legal-export');
    for (const [name, want] of [['../../etc/passwd', '__.._etc_passwd'], ['a\\b:c*.pdf', 'a_b_c_.pdf'], ['..', '_'], ['', '_'], ['x\u202egnp.exe', 'x_gnp.exe'], ['Größe 1.pdf', 'Größe 1.pdf'], ['ende. ', 'ende_']]) assert.strictEqual(safeName(name), want, name);
    for (const name of ['😀'.repeat(200) + '.pdf', '漢'.repeat(120) + '.tar.gz', 'a' + 'é'.repeat(300), 'x.' + 'y'.repeat(400), '.'.repeat(300) + 'a'.repeat(300)]) {
      for (const max of [60, 150]) {
        const s = safeName(name, max), ext = /\.\w{1,5}$/.exec(name)?.[0] || '';
        assert.ok(Buffer.byteLength(s) <= max && Buffer.byteLength(s) > max - 8 && s.isWellFormed() && s.endsWith(ext) && !/^\./.test(s), `${s} (${Buffer.byteLength(s)})`);
      }
    }
    const big = Buffer.alloc(300000, 'abc'), make = async (limits, read = async (at) => big.subarray(at, at + 65536)) => {
      const out = [], zip = zipStream(async (x) => void out.push(Buffer.from(x)), limits);
      await zip.add('ü.txt', 'Hallo');
      await zip.addPieces('files/groß.bin', read);
      await zip.addPieces('leer.bin', async () => null);
      const done = await zip.end(), all = Buffer.concat(out);
      assert.deepStrictEqual([done.bytes, done.sha256], [all.length, require('crypto').createHash('sha256').update(all).digest('hex')]);
      assert.deepStrictEqual(zip.files.map((f) => f.size), [5, 300000, 0]);
      return all;
    };
    const small = await make(), far = await make({ big: 1000, many: 2 });
    if (process.env.ZIP_OUT) for (const [n, x] of [['klein', small], ['zip64', far]]) require('fs').writeFileSync(`${process.env.ZIP_OUT}/${n}.zip`, x);
    const zip64 = Buffer.from([0x50, 0x4b, 6, 6]);
    assert.ok(!small.includes(zip64) && far.includes(zip64) && small.includes(big) && small.includes(require('zlib').deflateRawSync('Hallo')));
    let reads = 0;
    await assert.rejects(make({}, async (at) => (at === 0 && ++reads === 2 ? null : big.subarray(at, at + 65536))), /geändert/, 'verschwundener Inhalt');
    // Ohne Namen Entstandenes nennt niemanden, Übriges bleibt vollständig
    const one = (el, ids = []) => names(new Set(ids)).clean(el), by = { priv: '12', privName: 'Anna', author: 'Anna' };
    assert.deepStrictEqual(one({ id: 'a', text: 't', ...by, anon: true }), { id: 'a', text: 't', anon: true, priv: true });
    assert.deepStrictEqual(one({ id: 'a', ...by }), { id: 'a', ...by });
    // Anderswo anonym: auch die ältere Kopie; gibt es Anonymes auf dem Board, dann keine private Kopie mit Namen
    assert.deepStrictEqual(one({ id: 'a', ...by }, ['a']), { id: 'a', priv: true });
    assert.deepStrictEqual(one({ id: 'b', author: 'Anna' }, ['b']), { id: 'b' });
    assert.deepStrictEqual(one({ id: 'weg', ...by }, ['a']), { id: 'weg', priv: true });
    assert.deepStrictEqual(one({ id: 'c', author: 'Anna' }, ['a']), { id: 'c', author: 'Anna' });
    // Erst während des Exports anonym: nur stören, was mit Namen hinausging
    const who = names(new Set()), later = names(new Set());
    who.all([{ id: 'a', author: 'Anna' }, { id: 'b' }]);
    later.clean({ id: 'p', priv: '12' });
    assert.deepStrictEqual([who.exposed(new Set()), who.exposed(new Set(['b', 'neu'])), who.exposed(new Set(['a'])), later.exposed(new Set()), later.exposed(new Set(['neu']))], [false, false, true, false, true]);
  }
  await require('./recording-cases').run();
  console.log('Medien und Vorlagenpakete: bestanden');
  process.exit(0);
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
