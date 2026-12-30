'use strict';
// Dateien aus Nextcloud und WebDAV ohne Internet und ohne Datenbank: Verschlüsselung, Adressen, Pfade, feindliche Antworten, Anmeldung im Browser
// und der ganze Weg einer Datei auf das Board. Gegenstelle ist scripts/fake-cloud.js. Aufgerufen von scripts/test-link-preview.js.
const assert = require('assert');
const { execFileSync } = require('child_process');
const { Readable } = require('stream');
const box = require('../lib/secret-box');
const cloud = require('../lib/cloud-files');
const guard = require('../lib/net-guard');
const settings = require('../lib/settings');
const db = require('../lib/db');
const auth = require('../lib/auth');
const boards = require('../lib/boards');
const scanner = require('../lib/virusscan');
const { fakeCloud } = require('./fake-cloud');

const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64');
const status = (n, code) => (e) => e.status === n && (!code || e.code === code);

module.exports = async () => {
  /* ---- Verschlüsselung ---- */
  assert.strictEqual(process.env.CREDENTIALS_KEY, undefined, 'Unterprozesse erben den Schlüssel nicht');
  const sealed = box.seal({ password: 'geheim-äß' }, 'cloud:1:2');
  assert.ok(!sealed.includes('geheim') && !Buffer.from(sealed.slice(3), 'base64url').includes('geheim'));
  assert.notStrictEqual(sealed, box.seal({ password: 'geheim-äß' }, 'cloud:1:2'), 'gleiche Kennwörter sind nicht erkennbar');
  assert.deepStrictEqual(box.open(sealed, 'cloud:1:2'), { password: 'geheim-äß' });
  for (const other of ['cloud:2:2', 'cloud:1:3', '']) assert.strictEqual(box.open(sealed, other), null, 'in einer anderen Zeile nicht zu öffnen');
  const bent = Buffer.from(sealed.slice(3), 'base64url');
  bent[bent.length - 1] ^= 1;
  for (const bad of ['v1.' + bent.toString('base64url'), sealed.slice(0, 20), 'v1.', 'v2.' + sealed.slice(3), '', null, {}]) assert.strictEqual(box.open(bad, 'cloud:1:2'), null);
  const inOther = (key) => execFileSync(process.execPath, ['-e', `const b = require('./lib/secret-box'); process.stdout.write(b.state() + ' ' + JSON.stringify(b.open(${JSON.stringify(sealed)}, 'cloud:1:2')))`], { cwd: require('path').join(__dirname, '..'), env: { ...process.env, CREDENTIALS_KEY: key } }).toString();
  assert.strictEqual(inOther('x'.repeat(40)), 'ready null', 'anderer Schlüssel');
  assert.strictEqual(inOther('kurz'), 'short null');
  assert.strictEqual(inOther(''), 'missing null');

  /* ---- Adressen ---- */
  for (const ip of ['10.1.2.3', '192.168.1.1', '172.18.0.4', 'fd12::1', '93.184.216.34', '2a00:1450::1']) assert.ok(guard.isListable(ip), `eintragbar: ${ip}`);
  for (const ip of ['127.0.0.1', '127.9.9.9', '0.0.0.0', '169.254.169.254', '100.100.100.200', '168.63.129.16', '224.0.0.1', '255.255.255.255', '::1', '::', 'fe80::1', 'ff02::1', 'fd00:ec2::254', 'fd20:ce::254', '::ffff:127.0.0.1', '::ffff:169.254.169.254', '64:ff9b::7f00:1', '64:ff9b:1::a00:1', '::ffff:0:7f00:1', '::ffff:0:a00:1', ...Object.values(require('os').networkInterfaces()).flat().map((a) => a.address), 'x', '']) {
    assert.ok(!guard.isListable(ip), `gesperrt: ${ip}`);
  }
  for (const h of ['127.0.0.1', 'localhost', '169.254.169.254', '[::1]']) await assert.rejects(guard.resolveListed(h), undefined, h);
  assert.strictEqual((await guard.resolveListed('10.1.2.3')).address, '10.1.2.3');
  await assert.rejects(cloud.NET.resolve('10.1.2.3', false), undefined, 'intern nur, wenn es so eingetragen ist');
  // Namen auflösen: je Name eine Anfrage, höchstens zwei zugleich, Ergebnis kurz gemerkt, geprüft wird jede Adresse
  const asked = [], open = [];
  const find = guard.listedResolver((host) => new Promise((done) => {
    asked.push(host);
    open.push(done);
  }));
  const answers = [...Array(50).fill('eins.lan'), 'EINS.lan', 'zwei.lan', 'drei.lan'].map((n) => find(n));
  const settled = Promise.allSettled(answers), beat = () => new Promise((r) => setImmediate(r));
  await beat();
  assert.deepStrictEqual(asked, ['eins.lan', 'zwei.lan'], 'höchstens zwei Auflösungen zugleich');
  open[0]([{ address: '10.0.0.1', family: 4 }]);
  await beat();
  assert.deepStrictEqual(asked, ['eins.lan', 'zwei.lan', 'drei.lan']);
  open[1]([{ address: '10.0.0.2', family: 4 }, { address: '127.0.0.1', family: 4 }]);
  open[2]([]);
  const found = await settled;
  assert.ok(found.slice(0, 51).every((r) => r.value?.address === '10.0.0.1') && found.slice(51).every((r) => r.status === 'rejected'));
  assert.strictEqual((await find('eins.lan')).address, '10.0.0.1');
  assert.strictEqual(asked.length, 3, 'gemerkt');

  assert.strictEqual(cloud.cleanBase(' https://cloud.example.org/index.php/apps/files ', 'nextcloud', false), 'https://cloud.example.org');
  assert.strictEqual(cloud.cleanBase('https://example.org/nc/remote.php/dav/files/x/', 'nextcloud', false), 'https://example.org/nc');
  assert.strictEqual(cloud.cleanBase('https://example.org/dav/archiv//', 'webdav', false), 'https://example.org/dav/archiv');
  assert.strictEqual(cloud.cleanBase('http://nextcloud:8080/', 'nextcloud', true), 'http://nextcloud:8080');
  for (const bad of ['http://cloud.example.org', 'ftp://x.example', 'file:///etc/passwd', 'https://a:b@x.example', 'https://x.example/?a=1', 'https://x.example/#a', 'kein', '', null]) assert.throws(() => cloud.cleanBase(bad, 'nextcloud', false), status(400), String(bad));

  /* ---- Pfade ---- */
  assert.deepStrictEqual(cloud.cleanPath(['Ünter lagen', '100 % fertig #1?.pdf']), ['Ünter lagen', '100 % fertig #1?.pdf']);
  for (const bad of [['..'], ['.'], ['a', '..', 'b'], ['a/b'], ['a\\b'], [''], ['a\0'], ['a\nb'], ['%2e%2e'], ['a%2Fb'], ['%5C'], ['x'.repeat(256)], ['\ud800'], [1], [['a']], [{}], 'a/b', null, undefined, {}, Array(65).fill('a')]) assert.throws(() => cloud.cleanPath(bad), status(400), JSON.stringify(bad));
  assert.throws(() => cloud.cleanPath([], { file: true }), status(400));

  /* ---- Ordnerlisten: Der Server gilt als feindlich ---- */
  const entry = (href, extra = '<d:getcontentlength>5</d:getcontentlength>', ok = 'HTTP/1.1 200 OK') => `<d:response><d:href>${href}</d:href><d:propstat><d:prop>${extra}</d:prop><d:status>${ok}</d:status></d:propstat></d:response>`;
  const wrap = (s) => `<?xml version="1.0"?><d:multistatus xmlns:d="DAV:">${s}</d:multistatus>`;
  const at = ['dav', 'anna', 'Plan ä'];
  const names = async (s) => (await cloud.readListing(wrap(s), at)).entries.map((e) => e.name);
  assert.deepStrictEqual(await names([
    entry('/dav/anna/Plan%20%C3%A4/'), entry('/dav/anna/Plan%20%C3%A4/gut.pdf'), entry('https://irgendwo.example/dav/anna/Plan%20%C3%A4/auch%20gut.pdf'), entry('/dav/anna/Plan%20a%CC%88/zerlegt.pdf'),
    entry('/dav/anna/Plan%20%C3%A4/tief/er.pdf'), entry('/dav/bert/Plan%20%C3%A4/fremd.pdf'), entry('/etc/passwd'), entry('/dav/anna/Plan%20%C3%A4/..'), entry('/dav/anna/Plan%20%C3%A4/a%2Fb'), entry('/dav/anna/Plan%20%C3%A4/%252e%252e'), entry('/dav/anna/Plan%20%C3%A4/%00'), entry('/dav/anna/Plan%20%C3%A4/%zz'),
    entry('/dav/anna/Plan%20%C3%A4/gut.pdf'), entry('/dav/anna/Plan%20%C3%A4/weg.pdf', '', 'HTTP/1.1 404 Not Found'), entry(''), '<d:response/>',
  ].join('')), ['gut.pdf', 'auch gut.pdf', 'zerlegt.pdf']);
  const one = async (extra) => (await cloud.readListing(wrap(entry('/dav/anna/Plan%20%C3%A4/x', extra)), at)).entries[0];
  assert.deepStrictEqual(await one('<d:resourcetype><d:collection/></d:resourcetype>'), { name: 'x', folder: true, size: null, modified: null });
  assert.deepStrictEqual(await one('<d:getcontentlength>-1</d:getcontentlength><d:getlastmodified>gestern</d:getlastmodified>'), { name: 'x', folder: false, size: null, modified: null });
  const many = await cloud.readListing(wrap(Array.from({ length: 2500 }, (_, i) => entry('/dav/anna/Plan%20%C3%A4/f' + i)).join('')), at);
  assert.ok(many.entries.length === 2000 && many.more);
  const bomb = '<?xml version="1.0"?><!DOCTYPE m [<!ENTITY a "aaaa"><!ENTITY b "&a;&a;">]><multistatus>&b;</multistatus>';
  for (const bad of [bomb, '<!DOCTYPE m SYSTEM "file:///etc/passwd"><multistatus/>', wrap(entry('&xxe;')), wrap('<a>'.repeat(5000)), '<html></html>', '', '<multistatus', wrap('<a/>'.repeat(120000))]) await assert.rejects(cloud.readListing(bad, at), status(424), bad.slice(0, 60));
  for (const slow of ['<'.repeat(4e6), '<a ' + 'x="'.repeat(1e6), '<!--'.repeat(1e6), '&'.repeat(4e6), ' '.repeat(4e6)]) {
    const t = Date.now();
    await assert.rejects(cloud.readListing(slow, at));
    assert.ok(Date.now() - t < 2000, 'Laufzeit wächst nicht überproportional');
  }

  // Verweise ab dem Ordner, Unbrauchbares wird gezählt, der Ordner selbst nicht
  const mixed = await cloud.readListing(wrap([entry('/dav/anna/Plan%20%C3%A4/'), entry('./'), entry('nah.pdf'), entry('./auch.pdf?x=1#y'), entry('../fremd.pdf'), entry('/dav/anna/Plan%20%C3%A4/a%5Cb')].join('')), at);
  assert.deepStrictEqual([mixed.entries.map((e) => e.name), mixed.skipped, mixed.more], [['nah.pdf', 'auch.pdf'], 2, false]);
  // Kein Abruf hält den Server lange auf, auch keine feindliche Antwort von 4 MB: gemessen wird die längste Pause zwischen zwei Takten
  const heavy = {
    'ehrlich, 12.000 Dateien': wrap(Array.from({ length: 12000 }, (_, i) => entry('/dav/anna/Plan%20%C3%A4/f' + i)).join('')), 'viele Attribute': wrap(`<a ${Array.from({ length: 20 }, (_, i) => `a${i}=""`).join(' ')}/>`.repeat(24000)),
    'ohne Verweis': wrap('<d:response/>'.repeat(99000)), 'viele Texte': wrap('x<!---->'.repeat(5e5)), 'viele Entitäten': wrap('&amp;'.repeat(8e5)), 'viele Teile': wrap(`<d:response>${'<d:propstat/>'.repeat(98000)}</d:response>`),
    'lange Verweise': wrap(entry('/dav/' + 'a/'.repeat(8000)).repeat(230)), 'ein langer Text': wrap('x'.repeat(4e6)), 'ein langer Wert': wrap(`<a b="${'&lt;'.repeat(9e5)}"/>`),
  };
  for (const [what, text] of Object.entries(heavy)) {
    let last = performance.now(), worst = 0, on = true;
    const tick = () => {
      worst = Math.max(worst, performance.now() - last);
      last = performance.now();
      if (on) setImmediate(tick);
    };
    await beat();
    last = performance.now();
    setImmediate(tick);
    await cloud.readListing(text, at).catch((e) => assert.strictEqual(e.status, 424, what));
    await beat();
    on = false;
    if (process.env.SHOW_TIMES) console.log(`  Ordnerliste, ${what}: längste Pause ${Math.round(worst)} ms`);
    assert.ok(worst < 150, `${what}: ${Math.round(worst)} ms am Stück`); // Ziel sind 50 ms, der Rest ist Luft für langsame Testrechner
  }

  // Größter zulässiger Umfang mit gültigen Verweisen: bleibt auch mit wenig Arbeitsspeicher möglich (eigener Prozess mit 96 MB)
  execFileSync(process.execPath, ['--max-old-space-size=96', '-e', `const X = require('./public/js/xml-tree.js');
    for (const s of ['<a>' + '&lt;'.repeat(1e6) + '</a>', '<a>' + '&'.repeat(4e6), '<a>' + '<b/>'.repeat(99000) + '</a>', '<a>' + '<![CDATA[]]>'.repeat(3e5) + '</a>', '<a b="' + '&#65;'.repeat(8e5) + '"/>']) try { X.parse(s, { depth: 20, nodes: 100000, attrs: 20 }); } catch (e) { if (!/^XML/.test(e.message)) throw e; }`], { cwd: require('path').join(__dirname, '..'), stdio: 'pipe' });

  /* ---- Mit Gegenstelle. Datenbank und Netz sind ersetzt, im Betrieb gibt es dafür keinen Schalter. ---- */
  const annas = { 'Plan.pdf': Buffer.from('%PDF-1.7 Anna'), 'Bilder/Logo ä.png': PNG, 'Bilder/tief/a.txt': Buffer.from('Text'), 'falsch.pdf': Buffer.from('MZ'), 'tool.exe': Buffer.from('MZ'), 'bild.svg': Buffer.from('<svg/>'), 'gross.pdf': Buffer.concat([Buffer.from('%PDF-1.7 '), Buffer.alloc(1200 * 1024)]) };
  const nc = await fakeCloud({ prefix: '/nc', users: { 'anna@example.org': { password: 'app-anna', home: 'anna', files: annas }, bert: { password: 'app-bert', home: 'bert', files: { 'Bert.pdf': Buffer.from('%PDF-1.7 Bert') } } } });
  const other = await fakeCloud({ users: {} });
  const rows = { servers: new Map([['1', { id: '1', kind: 'nextcloud', name: 'Nextcloud', base_url: nc.url, internal: true }]]), accounts: new Map(), revokes: new Map() };
  let lastRevoke = 0;
  const keep = { query: db.query, one: db.one, tx: db.tx, get: settings.get, requireUser: auth.requireUser, access: boards.access, configured: scanner.configured, scanBuffer: scanner.scanBuffer, resolve: cloud.NET.resolve };
  const quiet = async (done, what) => {
    for (let i = 0; i < 200 && !done(); i++) await new Promise((r) => setTimeout(r, 10));
    assert.ok(done(), what);
  };
  let person = 'active';
  const collab = { cloudFiles: true, files: true, media: true, fileMaxMb: 1, mediaMaxMb: 1, storageMaxMb: 1 };
  settings.get = async () => ({ collab: { ...collab }, security: { requireVirusScan: true, virusScanFailOpen: false } });
  let stored = [], bytes = 0;
  db.one = async (sql, args) => {
    if (/FROM cloud_servers WHERE id/.test(sql)) return rows.servers.get(String(args[0])) || null;
    if (/^SELECT secret FROM cloud_accounts/.test(sql)) return rows.accounts.get(args.join(':')) || null;
    if (/^DELETE FROM cloud_accounts/.test(sql)) {
      const r = rows.accounts.get(args.join(':'));
      rows.accounts.delete(args.join(':'));
      return r || null;
    }
    if (/^SELECT 1 AS x FROM cloud_accounts/.test(sql)) return rows.accounts.has(args.join(':')) ? { x: 1 } : null;
    return /count\(\*\)/.test(sql) ? { n: 0 } : null;
  };
  // Vormerkungen zum Widerrufen: due ist hier eine Zeit in Millisekunden
  const revokes = (sql, args = []) => {
    const now = Date.now(), list = [...rows.revokes.values()];
    if (/^INSERT/.test(sql)) {
      const id = String(++lastRevoke);
      rows.revokes.set(id, { id, base_url: args[0], internal: args[1], secret: args[2], due: now + args[3] * 1000 });
      return { rows: [{ id }] };
    }
    if (/^DELETE FROM cloud_revokes WHERE id/.test(sql)) return { rows: [], rowCount: Number(rows.revokes.delete(String(args[0]))) };
    if (/^UPDATE cloud_revokes SET due_at = now\(\) WHERE id/.test(sql)) list.filter((r) => r.id === args[0]).forEach((r) => (r.due = now));
    else if (/WHERE base_url = \$1/.test(sql)) list.filter((r) => r.base_url === args[0] && r.due <= now).forEach((r) => (r.due = now + args[1] * 60000));
    else if (/^UPDATE cloud_revokes SET due_at = now\(\) \+/.test(sql)) {
      const hit = list.filter((r) => r.due <= now && (args[2] === null || r.id === args[2])).slice(0, args[0]);
      for (const r of hit) r.due = now + args[1] * 60000;
      return { rows: hit.map((r) => ({ ...r })) };
    }
    return { rows: [], rowCount: 0 };
  };
  db.query = async (sql, args) => {
    if (/cloud_revokes/.test(sql)) return revokes(sql, args);
    if (/count\(\*\)/.test(sql)) return { rows: [{ n: 0 }] };
    if (/^SELECT status FROM users/.test(sql)) return { rows: [{ status: person }] };
    if (/^SELECT secret FROM cloud_accounts/.test(sql)) return { rows: [rows.accounts.get(args.join(':'))].filter(Boolean) };
    if (/^SELECT 1 FROM cloud_servers/.test(sql)) return { rows: rows.servers.has(args[0]) ? [{}] : [] };
    if (/^DELETE FROM cloud_servers/.test(sql)) rows.servers.delete(args[0]);
    if (/^INSERT INTO cloud_accounts/.test(sql)) rows.accounts.set(`${args[0]}:${args[1]}`, { secret: args[2] });
    if (/^DELETE FROM cloud_accounts a USING/.test(sql)) {
      const hit = [...rows.accounts].filter(([k]) => {
        const [u, s] = k.split(':');
        return /a\.user_id = \$1 AND a\.server_id = \$2/.test(sql) ? u === String(args[0]) && s === args[1] : /a\.user_id = \$1/.test(sql) ? u === String(args[0]) : /a\.server_id = \$1/.test(sql) ? s === args[0] : true;
      });
      return { rows: hit.map(([k, a]) => {
        rows.accounts.delete(k);
        const [u, s] = k.split(':');
        return { user_id: u, secret: a.secret, ...rows.servers.get(s) };
      }) };
    }
    return { rows: [], rowCount: 0 };
  };
  db.tx = async (fn) => fn({ query: async (sql, args) => {
    if (/cloud_accounts|cloud_servers|cloud_revokes|count\(\*\)|^SELECT status FROM users/.test(sql)) return db.query(sql, args);
    if (/INSERT INTO board_files/.test(sql)) stored.push({ name: args[2], mime: args[3], by: args[7] });
    return { rows: /AS bytes/.test(sql) ? [{ bytes }] : [], rowCount: 1 };
  } });
  cloud.NET.resolve = async (host, internal) => {
    assert.ok(host === '127.0.0.1' && internal === true, 'nur der eingetragene Server');
    return { address: '127.0.0.1', family: 4 };
  };
  const anna = { id: 1 }, bert = { id: 2 };
  try {
    await assert.rejects(cloud.list(anna, '1', []), status(409, 'cloud_reconnect'), 'ohne Verbindung');
    await assert.rejects(cloud.connect(anna, '1', { login: 'anna@example.org', password: 'falsch' }), status(422));
    assert.strictEqual(rows.accounts.size, 0, 'Abgelehntes wird nicht gespeichert');
    for (const bad of [{}, { login: 'a:b', password: 'x' }, { login: ' ', password: 'x' }, { login: 'a', password: '' }, { login: 'a\n', password: 'x\r\nX: y' }, { login: ['a'], password: 'x' }]) await assert.rejects(cloud.connect(anna, '1', bad), status(400), JSON.stringify(bad));
    for (const id of ['2', '01', '0', 'x', '1 OR 1=1', '']) await assert.rejects(cloud.connect(anna, id, { login: 'a', password: 'x' }), status(404), id);
    await cloud.connect(anna, '1', { login: ' anna@example.org ', password: 'app-anna' });
    await cloud.connect(bert, '1', { login: 'bert', password: 'app-bert' });
    assert.ok(!/app-anna|anna@/.test([...rows.accounts.values()].map((r) => r.secret).join()), 'verschlüsselt abgelegt');

    // Der Ort der Dateien ist die Kennung des Kontos, nicht der Anmeldename
    const root = await cloud.list(anna, '1', []);
    assert.deepStrictEqual(root.entries.map((e) => [e.name, e.folder]).sort(), [['Bilder', true], ['Plan.pdf', false], ['bild.svg', false], ['falsch.pdf', false], ['gross.pdf', false], ['tool.exe', false]]);
    assert.strictEqual(nc.seen.at(-1).url, '/nc/remote.php/dav/files/anna/');
    assert.strictEqual(nc.seen.at(-1).headers.depth, '1');
    assert.deepStrictEqual((await cloud.list(anna, '1', ['Bilder'])).entries.map((e) => e.name).sort(), ['Logo ä.png', 'tief']);
    assert.deepStrictEqual((await cloud.list(bert, '1', [])).entries.map((e) => e.name), ['Bert.pdf']);
    await assert.rejects(cloud.list(anna, '1', ['..', 'bert']), status(400));
    await assert.rejects(cloud.list(anna, '1', ['fehlt']), status(404));
    // Eine fremde Zeile in der Datenbank nützt nichts
    rows.accounts.set('3:1', rows.accounts.get('1:1'));
    await assert.rejects(cloud.list({ id: 3 }, '1', []), status(409, 'cloud_reconnect'));
    rows.accounts.delete('3:1');
    assert.ok((await cloud.read(anna, '1', ['Bilder', 'Logo ä.png'], 1e6)).body.equals(PNG));

    /* Störungen der Gegenstelle */
    const broken = async (answer, check, call = () => cloud.list(anna, '1', [])) => {
      nc.answer = answer;
      try {
        await assert.rejects(call(), check);
      } finally {
        nc.answer = null;
      }
    };
    const reply = (code, headers, body = '') => (_q, res) => {
      res.writeHead(code, headers);
      res.end(body);
      return true;
    };
    for (const code of [301, 302, 303, 307, 308]) await broken(reply(code, { Location: `${other.url}/remote.php/dav/files/anna/` }), status(424));
    assert.strictEqual(other.seen.length, 0, 'Zugangsdaten gehen über keine Weiterleitung hinaus');
    await broken(reply(207, { 'Content-Encoding': 'gzip' }, require('zlib').gzipSync('x')), status(424));
    await broken(reply(207, { 'Content-Length': String(5 * 1024 * 1024) }), status(413));
    await broken((_q, res) => {
      res.writeHead(207);
      const more = () => (res.destroyed ? undefined : res.write(Buffer.alloc(65536, 32), () => setImmediate(more)));
      more();
      return true;
    }, status(413));
    await broken(reply(401, {}), status(409, 'cloud_reconnect'));
    await broken(reply(403, {}), status(424));
    await broken(reply(500, {}, 'app-anna'), (e) => e.status === 424 && !/app-anna/.test(e.message));
    await broken(reply(200, {}, '<html>'), status(424));
    await broken(reply(207, {}, bomb), status(424));
    await broken((q) => !!q.socket.destroy(), status(424));
    await broken((_q, res) => {
      res.writeHead(200, { 'Content-Length': '100' });
      res.write('%PDF');
      setImmediate(() => res.destroy());
      return true;
    }, status(424), () => cloud.read(anna, '1', ['Plan.pdf'], 1e6));
    await assert.rejects(cloud.read(anna, '1', ['gross.pdf'], 1000), status(413, 'cloud_big'));
    // Während des Abrufs getrennt: Es kommt nichts mehr an
    const saved = rows.accounts.get('1:1');
    await broken(() => {
      rows.accounts.delete('1:1');
      return false;
    }, status(409), () => cloud.read(anna, '1', ['Plan.pdf'], 1e6));
    rows.accounts.set('1:1', saved);

    /* Anmeldung im Browser */
    const { url: page } = await cloud.startFlow(bert, '1');
    assert.ok(page.startsWith(nc.url + '/index.php/login/v2/flow/') && ![...nc.pending.keys()].some((t) => page.includes(t)), 'das Token bleibt auf dem Server');
    // Nextcloud zeigt den User-Agent beim Bestätigen: Er nennt das Konto, ohne dass der Name die Kopfzeile verlassen kann
    const agentOf = async (name) => {
      await cloud.startFlow({ ...bert, display_name: name }, '1');
      return nc.seen.findLast((r) => r.url.endsWith('/index.php/login/v2')).headers['user-agent'];
    };
    assert.strictEqual(await agentOf('Bért Müller\r\nX-Fremd: 1\u202e'), 'vibeboard (Bert MullerX-Fremd: 1)');
    assert.strictEqual(await agentOf('李'), 'vibeboard');
    assert.strictEqual(await cloud.checkFlow(bert, '1'), false);
    await assert.rejects(cloud.checkFlow(anna, '1'), status(410), 'die Anmeldung gehört der Person');
    nc.users.bert.password = 'app-neu';
    nc.pending.set([...nc.pending.keys()].at(-1), { login: 'bert', password: 'app-neu' });
    assert.strictEqual(await cloud.checkFlow(bert, '1'), true);
    assert.strictEqual((await cloud.list(bert, '1', [])).entries.length, 1);
    await assert.rejects(cloud.checkFlow(bert, '1'), status(410), 'nur einmal');
    for (const swap of [{ login: 'https://evil.example/x', poll: { token: 'x'.repeat(30), endpoint: nc.url + '/p' } }, { login: nc.url + '/x', poll: { token: 'x'.repeat(30), endpoint: other.url + '/p' } }, { login: 'javascript:alert(1)', poll: { token: 'x'.repeat(30), endpoint: nc.url + '/p' } }, { login: nc.url + '/x', poll: { token: 'a b', endpoint: nc.url + '/p' } }, {}, null]) {
      await broken(reply(200, {}, JSON.stringify(swap)), status(424, 'cloud_manual'), () => cloud.startFlow(bert, '1'));
    }
    // Trennen widerruft nur, was vibeboard selbst bekommen hat
    assert.strictEqual(await cloud.disconnect(bert, '1'), true);
    assert.deepStrictEqual(nc.revoked, ['bert']);
    assert.strictEqual(await cloud.disconnect(bert, '1'), false);

    /* App-Kennwörter widerrufen: nur selbst erhaltene, im Hintergrund */
    const signIn = async (password) => {
      nc.users.bert.password = password;
      await cloud.startFlow(bert, '1');
      nc.pending.set([...nc.pending.keys()].at(-1), { login: 'bert', password });
    };
    const revokedBy = () => nc.seen.filter((r) => r.method === 'DELETE').map((r) => Buffer.from(r.headers.authorization.slice(6), 'base64').toString().split(':')[1]);
    await assert.rejects(cloud.disconnect(bert, '01'), status(404), 'nur eine Schreibweise der Kennung');
    await signIn('app-3');
    assert.strictEqual(await cloud.checkFlow(bert, '1'), true);
    await signIn('app-4');
    assert.strictEqual(await cloud.checkFlow(bert, '1'), true);
    await quiet(() => revokedBy().includes('app-3'), 'neu verbunden: das alte ist widerrufen');
    assert.ok(!revokedBy().includes('app-4'));
    // Der Server hat gerade Störungen: Die Anmeldung gilt weiter, auch wenn die Zugangsdaten schon da sind
    await signIn('app-5');
    for (const code of [429, 500, 503]) {
      nc.answer = reply(code, {});
      assert.strictEqual(await cloud.checkFlow(bert, '1'), false, `Fehler ${code} beendet nichts`);
    }
    nc.answer = (q, res, path) => (path === '/ocs/v2.php/cloud/user' ? reply(503, {})(q, res) : false);
    assert.strictEqual(await cloud.checkFlow(bert, '1'), false);
    nc.answer = null;
    assert.deepStrictEqual(await Promise.all([cloud.checkFlow(bert, '1'), cloud.checkFlow(bert, '1')]), [true, false], 'zwei Fenster zugleich');
    assert.strictEqual((await cloud.list(bert, '1', [])).entries.length, 1);
    // Bestätigt, aber nicht mehr zu speichern: gesperrt, neu begonnen, abgeschaltet
    await signIn('app-6');
    person = 'disabled';
    await assert.rejects(cloud.checkFlow(bert, '1'), status(403));
    person = 'active';
    await quiet(() => revokedBy().includes('app-6'), 'gesperrt: widerrufen');
    await assert.rejects(cloud.checkFlow(bert, '1'), status(410));
    await signIn('app-7');
    nc.answer = (q, res, path) => (path === '/ocs/v2.php/cloud/user' ? reply(503, {})(q, res) : false);
    assert.strictEqual(await cloud.checkFlow(bert, '1'), false);
    nc.answer = null;
    await cloud.startFlow(bert, '1');
    await quiet(() => revokedBy().includes('app-7'), 'neu begonnen: widerrufen');
    cloud.flows.clear();
    // Abschalten und Entfernen löschen alles, widerrufen wird nur Eigenes. Ein fehlender Schlüssel zählt nicht als abgeschaltet.
    await signIn('app-8');
    assert.strictEqual(await cloud.checkFlow(bert, '1'), true);
    const annaRow = rows.accounts.get('1:1'), server = rows.servers.get('1');
    await cloud.settle();
    assert.strictEqual(rows.accounts.size, 2, 'eingeschaltet: beim Start bleibt alles');
    rows.servers.set('1', { ...server, base_url: other.url });
    await assert.rejects(cloud.list(anna, '1', []), status(409, 'cloud_reconnect'), 'gilt nur für die Adresse, für die es eingegeben wurde');
    rows.servers.set('1', server);
    collab.cloudFiles = false;
    await cloud.settle();
    collab.cloudFiles = true;
    assert.strictEqual(rows.accounts.size, 0, 'abgeschaltet: beim Start wird aufgeräumt');
    await quiet(() => revokedBy().includes('app-8'), 'abgeschaltet: widerrufen');
    // Konto gesperrt: nur die eigenen Zugangsdaten gehen
    await signIn('app-10');
    assert.strictEqual(await cloud.checkFlow(bert, '1'), true);
    rows.accounts.set('1:1', annaRow);
    await cloud.forgetUser(bert.id);
    assert.deepStrictEqual([...rows.accounts.keys()], ['1:1']);
    await quiet(() => revokedBy().includes('app-10'), 'Konto gesperrt: widerrufen');
    // Die Nextcloud ist gerade nicht zu erreichen: Der Widerruf bleibt vorgemerkt, verschlüsselt und ohne Person, und gelingt später, auch nach einem Neustart
    await quiet(() => !rows.revokes.size, 'Gelungenes bleibt nicht vorgemerkt');
    await signIn('app-11');
    assert.strictEqual(await cloud.checkFlow(bert, '1'), true);
    assert.strictEqual(rows.revokes.size, 0, 'gespeicherte Anmeldung: nichts zu widerrufen');
    nc.answer = reply(503, {});
    assert.strictEqual(await cloud.disconnect(bert, '1'), true);
    const [open11] = rows.revokes.values();
    assert.ok(rows.revokes.size === 1 && !/app-11|bert/.test(JSON.stringify(open11)) && open11.due > Date.now(), 'nicht erreichbar: vorgemerkt');
    nc.answer = null;
    open11.due = 0;
    cloud.revokeLater();
    await quiet(() => !rows.revokes.size, 'später gelungen: Vormerkung entfällt');
    assert.ok(revokedBy().includes('app-11'));
    // Endet der Server zwischen Erhalten und Speichern, steht das App-Kennwort schon in der Liste, fällig erst nach dem Ende der Anmeldung
    await signIn('app-12');
    nc.answer = (q, res, path) => (path === '/ocs/v2.php/cloud/user' ? reply(503, {})(q, res) : false);
    assert.strictEqual(await cloud.checkFlow(bert, '1'), false);
    nc.answer = null;
    assert.ok(rows.revokes.size === 1 && [...rows.revokes.values()][0].due > Date.now() + 20 * 60000, 'erhalten, noch nicht gespeichert: vorgemerkt');
    cloud.revokeLater();
    await new Promise((r) => setTimeout(r, 30));
    assert.ok(rows.revokes.size === 1 && !revokedBy().includes('app-12'), 'läuft die Anmeldung noch, wird nichts widerrufen');
    assert.strictEqual(await cloud.checkFlow(bert, '1'), true);
    assert.strictEqual(rows.revokes.size, 0);
    // Ein Server ohne Antwort hält nicht jeden Eintrag einzeln auf
    nc.answer = reply(503, {});
    const calls = nc.seen.length;
    for (let i = 0; i < 30; i++) rows.revokes.set(`x${i}`, { ...open11, id: `x${i}`, due: 0 });
    cloud.revokeLater();
    await quiet(() => [...rows.revokes.values()].every((r) => r.due > 0), 'alle auf später gelegt');
    assert.ok(nc.seen.length - calls <= 6, `${nc.seen.length - calls} Versuche an einen Server ohne Antwort`);
    nc.answer = null;
    rows.revokes.clear();
    await signIn('app-9');
    assert.strictEqual(await cloud.checkFlow(bert, '1'), true);
    rows.accounts.set('1:1', annaRow);
    await cloud.removeServer('1');
    assert.ok(!rows.accounts.size && !rows.servers.size);
    await quiet(() => revokedBy().includes('app-9'), 'Server entfernt: widerrufen');
    assert.ok(!revokedBy().includes('app-anna'), 'selbst Eingegebenes bleibt');
    rows.servers.set('1', server);
    rows.accounts.set('1:1', annaRow);

    /* Der ganze Weg auf das Board */
    const { Router } = require('../lib/router');
    const router = new Router();
    require('../lib/routes/files').register(router);
    let role = 'editor', archived = false, scanned = 0, infected = false;
    auth.requireUser = async () => ({ id: 1, role: 'user' });
    boards.access = async () => ({ board: { id: 'b1', archived }, role });
    const live = { id: 'b1', session: {}, anonFiles: new Set() };
    boards.cache.set('b1', live);
    scanner.configured = () => true;
    scanner.scanBuffer = async () => {
      scanned++;
      return infected ? { ok: false, clean: false, infected: true, virus: 'Test' } : { ok: true, clean: true };
    };
    const call = async (path, server = '1') => {
      const { handler, params } = router.match('POST', '/api/boards/b1/cloud-import');
      const req = Object.assign(Readable.from([Buffer.from(JSON.stringify({ server, path }))]), { headers: {}, socket: {}, method: 'POST' });
      let code, text;
      const res = { writeHead: (s) => (code = s), end: (t) => (text = String(t)), on() {}, once() {}, off() {}, removeListener() {} };
      try {
        await handler(req, res, { params, url: new URL('http://x/') });
      } catch (e) {
        if (!e.status) throw e;
        return { status: e.status, body: { error: e.message } };
      }
      return { status: code, body: JSON.parse(text) };
    };
    const file = await call(['Plan.pdf']);
    assert.ok(file.status === 201 && file.body.kind === 'file' && file.body.name === 'Plan.pdf' && stored.length === 1 && stored[0].mime === 'application/pdf' && stored[0].by === 1 && scanned === 1, JSON.stringify(file));
    // Endet der anonyme Modus beim Abruf, bleibt die Datei trotzdem ohne Namen
    const resolve = cloud.NET.resolve;
    cloud.NET.resolve = (...args) => {
      live.session = {};
      return resolve(...args);
    };
    live.session = { privateMode: { active: true, anonymous: true } };
    await call(['Plan.pdf']);
    assert.ok(!live.session.privateMode && stored.length === 2 && live.anonFiles.size === 1, 'Datei ohne Namen: endet beim Abruf');
    cloud.NET.resolve = resolve;
    stored.pop();
    scanned = 1;
    const image = await call(['Bilder', 'Logo ä.png']);
    assert.ok(image.status === 200 && image.body.type === 'png' && Buffer.from(image.body.data, 'base64').equals(PNG) && stored.length === 1 && scanned === 2, JSON.stringify(image));
    const before = nc.seen.length;
    for (const [path, code] of [[['tool.exe'], 415], [['bild.svg'], 415], [[], 400], [['..', 'x.pdf'], 400], ['Plan.pdf', 400]]) assert.strictEqual((await call(path)).status, code, JSON.stringify(path));
    assert.strictEqual(nc.seen.length, before, 'Unerlaubtes wird gar nicht erst geholt');
    for (const [path, code] of [[['falsch.pdf'], 415], [['gross.pdf'], 413], [['fehlt.pdf'], 404]]) assert.strictEqual((await call(path)).status, code, JSON.stringify(path));
    assert.strictEqual((await call(['Plan.pdf'], '7')).status, 404);
    bytes = 1024 * 1024;
    assert.ok((await call(['Plan.pdf'])).status >= 400, 'Kontingent');
    bytes = 0;
    for (const [why, change, undo] of [['Rechte entzogen', () => (role = 'viewer'), () => (role = 'editor')], ['archiviert', () => (archived = true), () => (archived = false)], ['abgeschaltet', () => (collab.cloudFiles = false), () => (collab.cloudFiles = true)]]) {
      for (const path of [['Plan.pdf'], ['Bilder', 'Logo ä.png']]) {
        nc.answer = (q) => (q.method === 'GET' ? !!void change() : false);
        const r = await call(path);
        undo();
        nc.answer = null;
        assert.ok(r.status === 403 && !r.body.data, `${why}: ${r.status}`);
      }
    }
    infected = true;
    for (const path of [['Plan.pdf'], ['Bilder', 'Logo ä.png']]) assert.strictEqual((await call(path)).status, 422, 'Fund im Virenscan');
    assert.strictEqual(stored.length, 1, 'Abgelehntes liegt nirgends');
  } finally {
    Object.assign(db, { query: keep.query, one: keep.one, tx: keep.tx });
    settings.get = keep.get;
    auth.requireUser = keep.requireUser;
    boards.access = keep.access;
    boards.cache.delete('b1');
    Object.assign(scanner, { configured: keep.configured, scanBuffer: keep.scanBuffer });
    cloud.NET.resolve = keep.resolve;
    await nc.close();
    await other.close();
  }
};
