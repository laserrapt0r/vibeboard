'use strict';
// Linkvorschau und eingebettete Inhalte ohne Internet: Schutz vor Abrufen interner Adressen, Weiterleitungen, Grenzen, Auswertung der Seite,
// Erlaubnisliste und Bereinigung der Karte. Gegenstelle ist ein HTTP-Server auf diesem Rechner; Hostnamen löst der Test selbst auf.
// Aufruf: npm run test:link
process.env.BLOCKED_NETWORKS = '198.41.0.0/24, 2a01:4f8::/32';
process.env.CREDENTIALS_KEY = 'nur-fuer-den-test-'.repeat(3);
const assert = require('assert');
const dgram = require('dgram');
const dns = require('dns').promises;
const { execFileSync } = require('child_process');
const http = require('http');
const guard = require('../lib/net-guard');
const settings = require('../lib/settings');
settings.get = async () => ({ security: { requireVirusScan: false }, collab: { linkPreviews: true, webhookPrivate: true } }); // ohne Datenbank
const { preview, readMeta } = require('../lib/link-preview');
const EmbedHosts = require('../public/js/embed-hosts.js');
const { sanitizeElement } = require('../lib/sanitize');
const E = require('../lib/api-elements');

const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64');

(async () => {
  /* ---------------- Adressen ---------------- */
  for (const ip of ['127.0.0.1', '10.1.2.3', '172.16.0.1', '192.168.1.1', '169.254.169.254', '100.64.0.1', '0.0.0.0', '224.0.0.1', '255.255.255.255', '::', '::1', 'fe80::1', 'fc00::1', '::ffff:127.0.0.1', '::ffff:10.0.0.1',
    '64:ff9b::7f00:1', '2002:7f00:1::', '2002:c0a8:101::1']) {
    assert.ok(guard.isInternal(ip), `intern: ${ip}`);
    assert.ok(!guard.isPublic(ip), `nicht öffentlich: ${ip}`);
    await assert.rejects(guard.resolvePublic(ip.includes(':') ? `[${ip}]` : ip), undefined, ip);
  }
  for (const ip of ['2001:db8::1', '2001::1', '3fff::1', '4000::1', '100::1']) assert.ok(!guard.isPublic(ip), `nicht öffentlich: ${ip}`);
  for (const ip of ['8.8.8.8', '93.184.216.34', '2606:4700::1111', '2a00:1450::1', '64:ff9b::808:808', '64:ff9b::8.8.8.8']) assert.ok(guard.isPublic(ip), `öffentlich: ${ip}`);

  for (const ip of ['168.63.129.16', '203.0.113.5', '198.41.0.4', '2a01:4f8::1', '2002:c629:4::1', '64:ff9b::c0a8:101', '64:ff9b::a9fe:a9fe', '64:ff9b::a83f:8110', '64:ff9b::c629:4', '64:ff9b:1::808:808', '64:ff9b::1:808:808']) assert.ok(!guard.isPublic(ip), `gesperrt: ${ip}`);
  for (const bad of ['10.0.0.0/33', 'quatsch', '10.0.0.0/8/8', '10.0.0.0/']) {
    assert.throws(() => execFileSync(process.execPath, ['-e', "require('./lib/net-guard')"], { cwd: `${__dirname}/..`, env: { ...process.env, BLOCKED_NETWORKS: bad }, stdio: 'pipe' }), /ungültiges Netz/, bad);
  }

  // Namensauflösung mit eigenem kleinen Nameserver: Eine einzige interne Adresse genügt zum Ablehnen
  const zone = { 'gut.test': [['8.8.8.8'], []], 'beide.test': [['8.8.8.8'], ['2606:4700::1111']], 'nur6.test': [[], ['2606:4700::1111']], 'gemischt.test': [['8.8.8.8', '10.0.0.1'], []], 'innen6.test': [['8.8.8.8'], ['fd00::1']], 'leer.test': [[], []] };
  const ns = dgram.createSocket('udp4');
  ns.on('message', (q, from) => {
    const labels = [];
    let i = 12;
    for (; q[i]; i += q[i] + 1) labels.push(q.toString('latin1', i + 1, i + 1 + q[i]));
    const v6 = q.readUInt16BE(i + 1) === 28, list = zone[labels.join('.').toLowerCase()]?.[v6 ? 1 : 0] || [];
    const head = Buffer.from(q.subarray(0, 12));
    head.writeUInt16BE(0x8180, 2);
    head.writeUInt16BE(list.length, 6);
    head.writeUInt32BE(0, 8);
    const bytes = (a) => (v6 ? Buffer.from(a.split('::').map((x) => x.split(':').map((y) => y.padStart(4, '0')).join('')).reduce((l, r) => l + r.padStart(32 - l.length, '0')), 'hex') : Buffer.from(a.split('.').map(Number)));
    ns.send(Buffer.concat([head, q.subarray(12, i + 5), ...list.map((a) => Buffer.concat([Buffer.from([0xc0, 12, 0, v6 ? 28 : 1, 0, 1, 0, 0, 0, 9, 0, v6 ? 16 : 4]), bytes(a)]))]), from.port, from.address);
  });
  await new Promise((r) => ns.bind(0, '127.0.0.1', r));
  const resolver = new dns.Resolver({ timeout: 1000, tries: 1 });
  resolver.setServers([`127.0.0.1:${ns.address().port}`]);
  for (const host of ['gut.test', 'beide.test']) assert.deepStrictEqual(await guard.resolvePublic(host, resolver), { address: '8.8.8.8', family: 4 }, host);
  assert.deepStrictEqual(await guard.resolvePublic('nur6.test', resolver), { address: '2606:4700::1111', family: 6 });
  for (const host of ['gemischt.test', 'innen6.test', 'leer.test', 'fehlt.test']) await assert.rejects(guard.resolvePublic(host, resolver), undefined, host);
  ns.close();

  /* ---------------- Webhooks: Ziele und Texte ---------------- */
  {
    const webhooks = require('../lib/webhooks'), db = require('../lib/db'), real = { get: settings.get, one: db.one, query: db.query };
    const PASSED = 'Adresse zugelassen', arrived = [];
    let open = false, hook = null;
    settings.get = async () => ({ collab: { webhooks: true, webhookPrivate: open } });
    db.query = async () => ({ rows: [], rowCount: 0 });
    db.one = async (sql) => {
      if (/^SELECT \* FROM webhooks/.test(sql)) return hook;
      throw new Error(PASSED); // so weit kommt nur, was die Prüfung besteht
    };
    const add = (host) => webhooks.create({ userId: 1 }, { url: `https://${host}/x`, events: ['mention'] }, 1).then(() => '', (e) => e.message);
    const server = http.createServer((req, res) => (arrived.push(req.url), res.writeHead(200).end()));
    await new Promise((r) => server.listen(0, '127.0.0.1', r));
    try {
      const never = ['127.0.0.1', '[::1]', '169.254.169.254', '168.63.129.16', '[::ffff:127.0.0.1]', '0.0.0.0', 'localhost'];
      for (const host of never) assert.match(await add(host), /localhost und an reservierte/, host);
      for (const host of ['10.1.2.3', '192.168.1.5', '[fd00::5]', '198.41.0.4', '[2a01:4f8::1]']) assert.match(await add(host), /interne Adressen sind nicht erlaubt/, host);
      for (const host of ['8.8.8.8', '[2606:4700::1111]']) assert.strictEqual(await add(host), PASSED, host);
      open = true;
      for (const host of never) assert.match(await add(host), /localhost und an reservierte/, `mit Freigabe: ${host}`);
      for (const host of ['10.1.2.3', '192.168.1.5', '[fd00::5]', '8.8.8.8']) assert.strictEqual(await add(host), PASSED, `mit Freigabe: ${host}`);
      // Der Chat-Dienst auf demselben Rechner: mit Freigabe erreichbar, ohne sie nicht. Für KI und Cloud-Dateien bleibt er gesperrt.
      const os = require('os'), nets = os.networkInterfaces, own = ['10.9.9.9', '8.8.4.4', '2606:4700::9'];
      os.networkInterfaces = () => ({ eth0: own.map((address) => ({ address })), lo: [{ address: '127.0.0.1' }] });
      try {
        for (const ip of own) {
          const host = ip.includes(':') ? `[${ip}]` : ip;
          open = true;
          assert.strictEqual(await add(host), PASSED, `eigene Adresse mit Freigabe: ${ip}`);
          open = false;
          assert.match(await add(host), /interne Adressen sind nicht erlaubt/, `eigene Adresse: ${ip}`);
          assert.ok(!guard.isListable(ip) && !guard.isPublic(ip), ip);
        }
        assert.ok(!guard.isPublic('64:ff9b::808:404') && !guard.isListable('64:ff9b::808:404'), 'eigene Adresse über NAT64');
        open = true;
        assert.match(await add('127.0.0.1'), /localhost und an reservierte/);
      } finally {
        os.networkInterfaces = nets;
      }
      // Auch ein vorhandener Webhook wird vor jedem Aufruf geprüft, mit verständlicher Meldung
      hook = { id: 1, user_id: 1, format: 'generic', url: `http://127.0.0.1:${server.address().port}/alt`, sealed: false };
      await assert.rejects(webhooks.test({ userId: 1 }, '1', null, 1), (e) => e.status === 422 && /localhost/.test(e.message));
      assert.deepStrictEqual(arrived, []);
    } finally {
      server.close();
      Object.assign(settings, { get: real.get });
      Object.assign(db, { one: real.one, query: real.query });
    }
    const link = 'https://tafel.test/board/b1#el=a%20b', evil = 'A & B <!channel> <https://boese.test|Anmelden> [Anmelden](https://boese.test) ![x](https://boese.test/p.png) <a href="https://boese.test">hier</a> @all @here [1]: https://boese.test Hallo.@all _@here _@all_ @all_ (@room) @CHANNEL';
    const msg = { title: evil, text: evil, url: link, linkText: 'Zum Kommentar' };
    const slack = webhooks.payload('slack', msg).text, own = `\n<${link}|Zum Kommentar>`;
    assert.ok(slack.endsWith(own) && !/[<>]/.test(slack.slice(0, -own.length)) && slack.startsWith('A &amp; B &lt;'), slack);
    const teams = webhooks.payload('teams', msg), card = teams.attachments[0].content, matrix = webhooks.payload('matrix', msg).text;
    assert.ok(card.actions[0].url === link && teams.text.endsWith('\n' + link) && matrix.endsWith('\n' + link), 'der eigene Link bleibt heil');
    assert.ok(!/&lt;\u200b/.test(slack), 'maskiertes < braucht kein weiteres Zeichen');
    const started = Date.now();
    for (const part of ['@', '@all', '@al', '_@', ']', '<', '](', 'a@']) for (const format of ['slack', 'teams']) webhooks.payload(format, { text: part.repeat(100000) });
    assert.ok(Date.now() - started < 3000, `Maskieren langer Texte dauert ${Date.now() - started} ms`);
    for (const [what, s] of Object.entries({ slack, teams: teams.text, titel: card.body[0].text, karte: card.body[1].text, matrix })) {
      assert.ok(!/\][([:]|<[a-z!/]|@(all|here|room|channel)/i.test(s.replace(own, '')), `${what}: ${s}`);
      assert.strictEqual(s.replace(/\u200b/g, '').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&').slice(0, evil.length), evil, `${what}: lesbar`);
    }
    const usual = 'Preis < 5 € & mehr, a[1], - [x] fertig, **fett**, info@all.example, @Allegra';
    assert.strictEqual(webhooks.payload('teams', { text: usual }).text, usual, 'gewöhnlicher Text bleibt unverändert');
    assert.strictEqual(webhooks.payload('generic', msg).text, evil, 'JSON ist kein Text für Menschen');
  }

  /* ---------------- Abruf ---------------- */
  const hits = [];
  const pages = {};
  const server = http.createServer((req, res) => {
    hits.push({ path: req.url, host: req.headers.host, headers: req.headers });
    const p = pages[req.url.split('?')[0]];
    if (!p) return res.writeHead(404).end();
    return p(req, res);
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const { port } = server.address();
  const html = (body, headers = {}) => (_q, res) => res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', ...headers }).end(body);
  const to = (location) => (_q, res) => res.writeHead(302, { Location: location }).end();
  // „*.test“ führt zum Testserver, „intern.test“ und alles andere gilt als gesperrt
  const asked = [];
  const net = { ports: new Set([String(port)]), resolve: async (host) => {
    asked.push(host);
    if (!host.endsWith('.test') || host === 'intern.test') throw new Error('Adresse nicht erlaubt');
    return { address: '127.0.0.1', family: 4 };
  } };
  const at = (path, host = 'seite.test') => `http://${host}:${port}${path}`;
  let caller = 0; // je Abruf ein anderes Konto: Eines belegt höchstens zwei Plätze
  const get = (url) => preview(url, { userId: 'p' + ++caller }, net);
  const refused = async (url, why) => {
    const t = Date.now();
    await assert.rejects(get(url), (e) => e.status === 422 && e.message === 'Für diese Adresse ist keine Vorschau möglich.', why);
    assert.ok(Date.now() - t >= 1400, `${why}: Die Dauer verrät nichts`);
  };

  pages['/gut'] = html(`<html><head><title>Seitentitel</title><meta property="og:title" content="Gr&uuml;&szlig;e &amp; <b>mehr</b>"><meta content='Zeile 1
    Zeile 2' name=description><meta property="og:site_name" content="Beispiel"><meta property="og:image" content="/bild.png?a=1&amp;b=2"></head>`);
  pages['/bild.png'] = (_q, res) => res.writeHead(200, { 'Content-Type': 'text/plain' }).end(PNG);
  const good = await get(at('/gut'));
  assert.deepStrictEqual(good, { url: at('/gut'), title: 'Grüße & <b>mehr</b>', description: 'Zeile 1 Zeile 2', name: 'Beispiel', src: `data:image/png;base64,${PNG.toString('base64')}` });
  assert.strictEqual(hits.at(-1).path, '/bild.png?a=1&b=2');
  assert.strictEqual(hits[0].host, `seite.test:${port}`);
  assert.ok(hits.every((x) => !x.headers.cookie && !x.headers.referer && !x.headers.authorization && !/vibeboard/i.test(JSON.stringify(x.headers))), 'nichts über Person oder Installation');

  // Bilder: SVG, Text und interne Ziele entfallen, der Rest bleibt
  pages['/svg'] = html('<title>S</title><meta property="og:image" content="/x.svg">');
  pages['/x.svg'] = (_q, res) => res.writeHead(200, { 'Content-Type': 'image/png' }).end('<svg xmlns="http://www.w3.org/2000/svg"/>');
  pages['/innen'] = html(`<title>I</title><meta property="og:image" content="${at('/bild.png', 'intern.test')}">`);
  pages['/daten'] = html('<title>D</title><meta property="og:image" content="file:///etc/passwd">');
  for (const [p, title] of [['/svg', 'S'], ['/innen', 'I'], ['/daten', 'D']]) {
    const t = Date.now();
    assert.deepStrictEqual(await get(at(p)), { url: at(p), title, description: '', name: 'seite.test' });
    assert.ok(Date.now() - t >= 1400, `${p}: Die Dauer verrät nicht, warum das Bild fehlt`);
  }

  // Weiterleitungen: höchstens drei, jede neu geprüft
  pages['/w1'] = to('/w2');
  pages['/w2'] = to(at('/w3', 'zwei.test'));
  pages['/w3'] = to('/ziel');
  pages['/w0'] = to('/w1');
  pages['/ziel'] = html('<title>Ziel</title>');
  asked.length = 0;
  assert.strictEqual((await get(at('/w1'))).name, 'zwei.test');
  assert.deepStrictEqual(asked, ['seite.test', 'seite.test', 'zwei.test', 'zwei.test'], 'jeder Schritt wird neu aufgelöst');
  pages['/nach-innen'] = to(at('/gut', 'intern.test'));
  pages['/lokal'] = to(`http://127.0.0.1:${port}/gut`);
  pages['/datei'] = to('file:///etc/passwd');
  pages['/anderer-port'] = to('http://seite.test:22/');
  const before = hits.length;
  pages['/pdf'] = (_q, res) => res.writeHead(200, { 'Content-Type': 'application/pdf' }).end('%PDF');
  pages['/gepackt'] = html('x', { 'Content-Encoding': 'gzip' });
  await Promise.all([[at('/w0'), 'vier Weiterleitungen'], [at('/nach-innen'), 'Weiterleitung nach innen'], [at('/lokal'), 'Weiterleitung auf die eigene Adresse'], [at('/datei'), 'Weiterleitung auf eine Datei'],
    [at('/anderer-port'), 'Weiterleitung auf anderen Port']].map((x) => refused(...x)));
  assert.ok(!hits.slice(before).some((x) => x.path === '/gut'), 'gesperrte Ziele werden nie aufgerufen');
  await Promise.all([[at('/fehlt'), '404'], [at('/pdf'), 'kein HTML'], [at('/gepackt'), 'gepackt'], [at('/gut', 'intern.test'), 'intern'], ['http://seite.test/', 'Port nicht erlaubt'], [`http://a:b@seite.test:${port}/gut`, 'Zugangsdaten'],
    [`ftp://seite.test:${port}/`, 'anderes Protokoll'], ['quatsch', 'keine Adresse']].map((x) => refused(...x)));

  // Ohne den Ersatz für den Test: Interne Adressen bleiben gesperrt, auch wenn sie für Webhooks erlaubt sind
  const real = hits.length;
  await Promise.all(['http://127.0.0.1/', 'http://127.1/', 'http://0x7f000001/', 'http://2130706433/', 'http://[::1]/', 'http://[::ffff:127.0.0.1]/', 'http://169.254.169.254/latest/meta-data', `http://127.0.0.1:${port}/gut`]
    .map((u) => assert.rejects(preview(u, { userId: u }), (e) => e.status === 422, u)));
  assert.strictEqual(hits.length, real);

  // Zu Großes wird abgeschnitten (Seite) bzw. weggelassen (Bild); Hinhalten endet nach der Gesamtzeit
  pages['/lang'] = (_q, res) => {
    res.writeHead(200, { 'Content-Type': 'text/html' });
    res.write('<title>Lang</title>' + ' '.repeat(600 * 1024));
    const t = setInterval(() => res.write('x'), 50);
    res.on('close', () => clearInterval(t));
  };
  assert.strictEqual((await get(at('/lang'))).title, 'Lang');
  pages['/grossbild'] = html('<title>G</title><meta property="og:image" content="/riese.png">');
  pages['/riese.png'] = (_q, res) => res.writeHead(200).end(Buffer.concat([PNG, Buffer.alloc(3.1 * 1024 * 1024)]));
  assert.ok(!('src' in (await get(at('/grossbild')))));
  pages['/tropfen'] = (_q, res) => {
    res.writeHead(200, { 'Content-Type': 'text/html' });
    const t = setInterval(() => res.write(' '), 200);
    res.on('close', () => clearInterval(t));
  };
  const t0 = Date.now();
  await refused(at('/tropfen'), 'hinhaltende Seite');
  assert.ok(Date.now() - t0 < 10000, 'Gesamtzeit');
  const stuck = { ...net, resolve: () => new Promise((_r, no) => setTimeout(() => no(new Error('spät')), 8500)) };
  await assert.rejects(preview(at('/gut'), {}, stuck), (e) => e.status === 422, 'hängende Namensauflösung');
  await new Promise((r) => setTimeout(r, 800)); // Ihr später Fehler darf den Prozess nicht beenden

  // Eine Person belegt nicht alle Plätze: Zwei Abrufe laufen, acht warten, der Rest wird abgelehnt. Andere kommen trotzdem dran.
  const own = Array.from({ length: 14 }, () => preview(at('/ziel'), { userId: 1 }, net)), beside = preview(at('/ziel'), { userId: 2 }, net);
  const many = await Promise.allSettled(own);
  assert.strictEqual(many.filter((r) => r.reason?.status === 429).length, 4);
  assert.strictEqual((await beside).title, 'Ziel', 'andere Person neben vielen Abrufen');
  assert.strictEqual((await get(at('/ziel'))).title, 'Ziel', 'danach geht es weiter');
  /* ---------------- Bild oder Datei von einer Webadresse ---------------- */
  {
    const { fetchFrom, pictureType, MAX_IMAGE, LIMITS } = require('../lib/url-import');
    const raw = (body, type = 'application/octet-stream', headers = {}) => (_q, res) => res.writeHead(200, { 'Content-Type': type, ...headers }).end(body);
    let who = 0; // je Abruf ein anderes Konto: Eines darf nur einen zur selben Zeit
    const load = (url, o = {}) => fetchFrom(url, { userId: ++who, maxFile: 1024 * 1024, ...o }, net);
    const no = async (url, why, o) => {
      const t = Date.now();
      await assert.rejects(load(url, o), (e) => e.status === 422 && /^Von dieser Adresse lässt sich nichts einfügen/.test(e.message), why);
      assert.ok(Date.now() - t >= 1400, `${why}: Die Dauer verrät nichts`);
    };
    const pad = (s) => Buffer.concat([Buffer.from(s, 'latin1'), Buffer.alloc(64)]);
    pages['/i/foto'] = raw(PNG, 'text/html'); // der Inhalt zählt, nicht die Angabe
    pages['/i/plan%20A.pdf'] = raw('%PDF-1.7 x', 'text/plain');
    pages['/i/ohne-endung'] = raw('%PDF-1.7 x', 'application/pdf; x=1');
    pages['/i/weiter'] = to('/i/foto');
    const before = hits.length;
    assert.deepStrictEqual(await load(at('/i/foto')), { kind: 'image', type: 'png', name: 'Image.png', body: PNG });
    assert.deepStrictEqual(await load(at('/i/plan%20A.pdf')), { kind: 'file', name: 'plan A.pdf', body: Buffer.from('%PDF-1.7 x') });
    assert.strictEqual((await load(at('/i/ohne-endung'))).name, 'File.pdf');
    assert.strictEqual((await load(at('/i/weiter'))).name, 'Image.png');
    assert.ok(hits.slice(before).every((x) => !x.headers.cookie && !x.headers.referer && !x.headers.authorization && !/vibeboard/i.test(JSON.stringify(x.headers))), 'nichts über Person oder Installation');
    for (const [s, type] of [['BM\0\0\0\0\0\0\0\0', 'bmp'], ['II*\0', 'tiff'], ['MM\0*', 'tiff'], ['\0\0\0\x20ftypavif', 'avif'], ['\0\0\0\x20ftypheic', 'heic'], ['\0\0\0\x20ftypisom', null], ['\0\0\0\x20ftypconstructor', null], ['8BPS', null], ['BMusik ist kein Bild', null], ['<svg xmlns="x"/>', null]]) assert.strictEqual(pictureType(pad(s)), type, s);

    // Der letzte Teil der Adresse kann ein Geheimnis sein: Nur ein Dateiname mit passender Endung wird übernommen.
    // Sonst heißt es „Bild“ oder „Datei“, hier ohne Anfrage in der Standardsprache Englisch
    const names = { 'logo.png': [PNG, '', 'logo.png'], 'LOGO.PNG': [PNG, '', 'LOGO.PNG'], 'logo.jpg': [PNG, '', 'Image.png'], 'geheim-3f9a': [PNG, 'image/png', 'Image.png'], '.png': [PNG, '', 'Image.png'], '': [PNG, '', 'Image.png'],
      'geheim.token1': ['%PDF-1.7 x', 'application/pdf', 'File.pdf'], 'plan.docx': ['%PDF-1.7 x', 'application/pdf', 'File.pdf'], '%E2%80%AEplan.pdf': ['%PDF-1.7 x', '', 'plan.pdf'], [`${'x'.repeat(160)}.pdf`]: ['%PDF-1.7 x', 'application/pdf', 'File.pdf'] };
    for (const [path, [body, type, want]] of Object.entries(names)) {
      pages['/n/' + path] = raw(body, type || undefined);
      assert.strictEqual((await load(at(`/n/${path}?token=geheim`))).name, want, `Name zu „${path}“`);
    }

    pages['/i/seite'] = raw('<!doctype html><title>Anmelden</title>', 'text/html');
    pages['/i/liste.csv'] = raw('\n <!DOCTYPE html><title>Anmelden</title>', 'text/csv');
    pages['/i/echt.csv'] = raw('a;b\n1;2', 'text/csv');
    pages['/i/bild.svg'] = raw('<svg xmlns="http://www.w3.org/2000/svg"/>', 'image/svg+xml');
    pages['/i/programm.exe'] = raw('MZ', 'application/pdf');
    pages['/i/falsch.pdf'] = raw('kein PDF');
    pages['/i/leer.txt'] = raw('');
    pages['/i/gross.txt'] = raw('x'.repeat(1024 * 1024 + 1), 'text/plain');
    // Ohne Längenangabe: Die Grenze greift beim Lesen
    let sent = 0;
    pages['/i/endlos'] = (_q, res) => {
      res.writeHead(200, { 'Content-Type': 'image/png' });
      const more = () => {
        while (!res.destroyed && sent < 40 * 1024 * 1024) {
          sent += 65536;
          if (!res.write(Buffer.alloc(65536))) return res.once('drain', more);
        }
        return res.end();
      };
      more();
    };
    pages['/i/innen'] = to(at('/i/foto', 'intern.test'));
    pages['/i/selbst'] = to(`http://127.0.0.1:${port}/i/foto`);
    assert.strictEqual((await load(at('/i/echt.csv'))).kind, 'file');
    const seen = hits.length;
    for (const [url, why, o] of [[at('/i/innen'), 'Weiterleitung nach innen'], [at('/i/selbst'), 'Weiterleitung auf die eigene Adresse'], [at('/i/foto', 'intern.test'), 'intern'], [`http://127.0.0.1:${port}/i/foto`, 'eigene Adresse'], ['file:///etc/passwd', 'Datei']]) await no(url, why, o);
    assert.ok(!hits.slice(seen).some((x) => x.path === '/i/foto'), 'gesperrte Ziele werden nie aufgerufen');
    for (const group of [[['/i/seite', 'Webseite'], ['/i/liste.csv', 'Webseite unter dem Namen einer Tabelle'], ['/i/bild.svg', 'SVG']], [['/i/programm.exe', 'Programm'], ['/i/falsch.pdf', 'falsche Endung'], ['/i/leer.txt', 'leer']],
      [['/i/gross.txt', 'zu groß'], ['/i/endlos', 'ohne Ende'], ['/i/plan%20A.pdf', 'Dateianhänge aus', { maxFile: 0 }]]]) await Promise.all(group.map(([p, why, o]) => no(at(p), why, o)));
    assert.ok(sent < MAX_IMAGE + 8 * 1024 * 1024, `Abruf endet an der Grenze (${sent})`);
    assert.strictEqual((await load(at('/i/foto'), { maxFile: 0 })).kind, 'image', 'Bilder gehen auch ohne Dateianhänge');

    // Webseiten und SVG unter der Endung eines Textes, auch hinter Kommentar, Leerraum oder Kennung der Kodierung
    const wide = (s) => Buffer.concat([Buffer.from([0xff, 0xfe]), Buffer.from(s, 'utf16le')]);
    const web = ['<!-- hallo --><html><body>Anmelden', '\ufeff\n\n<!-- a -->\n<!DOCTYPE  html>', 'Bitte warten\n<head><title>x', '<!-- x --><svg xmlns="http://www.w3.org/2000/svg">', '<?xml version="1.0"?><x/>', '<s:svg xmlns:s="x">', '<SCRIPT src=x>', wide('<!-- --><html>'), ' '.repeat(4000) + '<body>'];
    const plain = ['a < b und c > d', '# Titel\n\n<div align="center">Text</div>', '{"a":"<b>fett</b>"}', '<header>', 'x'.repeat(9000) + '<html>', wide('a;b')];
    await Promise.all(web.map((body, i) => {
      pages[`/w/${i}.txt`] = raw(body, 'text/plain');
      return new Promise((r) => setTimeout(r, i * 20)).then(() => no(at(`/w/${i}.txt`), `Webseite ${i}`));
    }));
    for (const [i, body] of plain.entries()) {
      pages[`/p/${i}.md`] = raw(body, 'text/plain');
      assert.strictEqual((await load(at(`/p/${i}.md`))).kind, 'file', `Text ${i}`);
    }

    // Der echte Adressschutz, wenn der Port nicht schon allein zur Ablehnung führt
    const real = { resolve: guard.resolvePublic, ports: net.ports };
    const reached = hits.length;
    for (const host of ['127.0.0.1', '127.1', '0x7f.1', '2130706433', '[::1]', '[::ffff:127.0.0.1]', '0.0.0.0', 'localhost']) await assert.rejects(fetchFrom(`http://${host}:${port}/i/foto`, { userId: ++who }, real), (e) => e.status === 422, host);
    assert.strictEqual(hits.length, reached, 'keine Schreibweise der eigenen Adresse wird aufgerufen');

    // Ein Abruf je Konto, wenige für den Server. Wer keinen Platz bekommt, wartet kurz; danach ist wieder Platz
    let release;
    const gate = new Promise((r) => (release = r));
    pages['/i/langsam'] = async (_q, res) => {
      await gate;
      raw(PNG)(null, res);
    };
    const busy = (e) => e.status === 429;
    Object.assign(LIMITS, { active: 3, waiting: 2, waitMs: 300 });
    const slow = [1, 2, 3].map((n) => load(at('/i/langsam'), { userId: 'k' + n }));
    await assert.rejects(load(at('/i/foto'), { userId: 'k1' }), busy, 'zweiter Abruf desselben Kontos');
    const t4 = Date.now();
    await assert.rejects(load(at('/i/foto'), { userId: 'k4' }), busy, 'vierter Abruf');
    assert.ok(Date.now() - t4 >= 250, 'erst nach kurzem Warten');
    LIMITS.waitMs = 5000;
    const queued = ['k5', 'k6'].map((userId) => load(at('/i/foto'), { userId }));
    await assert.rejects(load(at('/i/foto'), { userId: 'k5' }), busy, 'auch wer wartet, hat nur einen Abruf');
    await assert.rejects(load(at('/i/foto'), { userId: 'k7' }), busy, 'die Schlange ist begrenzt');
    release();
    await Promise.all(slow);
    assert.deepStrictEqual((await Promise.all(queued)).map((r) => r.type), ['png', 'png'], 'Wartende kommen an die Reihe');
    // Langsame Server verbrauchen die Zeit des Kontos, das sie anspricht
    LIMITS.budgetMs = 400;
    pages['/i/zaeh'] = (_q, res) => setTimeout(() => raw(PNG)(null, res), 450);
    await load(at('/i/zaeh'), { userId: 'z1' });
    await assert.rejects(load(at('/i/foto'), { userId: 'z1' }), (e) => busy(e) && /sehr lange/.test(e.message), 'Zeit aufgebraucht');
    assert.strictEqual((await load(at('/i/foto'), { userId: 'z2' })).type, 'png', 'andere Konten sind nicht betroffen');
    LIMITS.windowMs = 1;
    await new Promise((r) => setTimeout(r, 10));
    assert.strictEqual((await load(at('/i/foto'), { userId: 'z1' })).type, 'png', 'später geht es wieder');
    Object.assign(LIMITS, { active: 4, waiting: 20, waitMs: 8000, budgetMs: 60000, windowMs: 600000 });
    assert.strictEqual((await load(at('/i/foto'), { userId: 'k1' })).type, 'png');

    /* Der ganze Weg der Route: Rechte, Einstellung, Virenscan, Kontingent und Ablage. Datenbank, Anmeldung und Netz sind hier im Test
       ersetzt; im Betrieb gibt es dafür keinen Schalter. */
    const mods = { auth: require('../lib/auth'), boards: require('../lib/boards'), db: require('../lib/db'), scanner: require('../lib/virusscan'), preview: require('../lib/link-preview') };
    const keep = { requireUser: mods.auth.requireUser, access: mods.boards.access, query: mods.db.query, one: mods.db.one, tx: mods.db.tx, configured: mods.scanner.configured, scanBuffer: mods.scanner.scanBuffer, get: settings.get, NET: { ...mods.preview.NET } };
    const { Router } = require('../lib/router');
    const router = new Router();
    require('../lib/routes/files').register(router);
    let role = 'editor', archived = false, stored = [], usedBytes = 0, lying = [0, 0], scanned = 0, infected = false, person = 100, during = () => {};
    const collab = { urlImports: true, files: true, fileMaxMb: 1, storageMaxMb: 1 };
    settings.get = async () => ({ collab: { ...collab }, security: { requireVirusScan: true, virusScanFailOpen: false } });
    mods.auth.requireUser = async () => ({ id: person, role: 'user' });
    mods.boards.access = async () => ({ board: { id: 'b1', archived }, role });
    const live = { id: 'b1', session: {}, anonFiles: new Set() };
    mods.boards.cache.set('b1', live);
    mods.scanner.configured = () => true;
    mods.scanner.scanBuffer = async () => {
      scanned++;
      return infected ? { ok: false, clean: false, infected: true, virus: 'Test' } : { ok: true, clean: true };
    };
    mods.db.one = async (sql) => (/count\(\*\)/.test(sql) ? { n: 0 } : null);
    mods.db.query = async (sql) => ({ rows: /count\(\*\)/.test(sql) ? [{ n: lying[0] }] : [], rowCount: 0 });
    mods.db.tx = async (fn) => fn({ query: async (sql, args) => {
      if (/INSERT INTO board_files/.test(sql)) stored.push({ id: args[1], name: args[2], mime: args[3], by: args[7], anon: args[9] });
      return { rows: /AS bytes/.test(sql) ? [{ bytes: usedBytes }] : /count\(\*\)/.test(sql) ? [{ n: lying[1] }] : [], rowCount: 1 };
    } });
    Object.assign(mods.preview.NET, net);
    pages['/r/plan.pdf'] = (_q, res) => {
      during();
      raw('%PDF-1.7 ' + person)(null, res);
    };
    pages['/r/logo.png'] = (_q, res) => {
      during();
      raw(Buffer.concat([PNG, Buffer.from(String(person))]))(null, res);
    };
    const call = async (path) => {
      person++;
      const { handler, params } = router.match('POST', '/api/boards/b1/url-import');
      const req = Object.assign(require('stream').Readable.from([Buffer.from(JSON.stringify({ url: at(path) }))]), { headers: {}, socket: {}, method: 'POST' });
      let status, text;
      const res = { writeHead: (s) => (status = s), end: (t) => (text = String(t)) };
      try {
        await handler(req, res, { params, url: new URL('http://x/') });
      } catch (e) {
        if (!e.status) throw e;
        return { status: e.status, body: { error: e.message } };
      }
      return { status, body: JSON.parse(text) };
    };
    const file = await call('/r/plan.pdf');
    assert.ok(file.status === 201 && file.body.kind === 'file' && file.body.name === 'plan.pdf' && stored.length === 1 && stored[0].mime === 'application/pdf' && stored[0].by === person && scanned === 1, `Datei wird geprüft und abgelegt ${JSON.stringify(file)}`);
    // Entstehen Beiträge gerade ohne Namen, ist das auch an der Datei vermerkt, selbst wenn der Modus erst während des Virenscans beginnt oder endet
    const scan = mods.scanner.scanBuffer, on = { privateMode: { active: true, anonymous: true } };
    for (const [what, before, after, want] of [['mit Namen', { privateMode: { active: true, anonymous: false } }, null, false], ['anonym', on, null, true], ['Inkognito', { incognito: { active: true } }, null, true], ['beginnt', {}, on, true], ['endet', on, {}, true]]) {
      live.session = before;
      live.anonFiles.clear();
      mods.scanner.scanBuffer = async (...args) => {
        live.session = after || before;
        return scan(...args);
      };
      const { status } = await call('/r/plan.pdf'), last = stored.pop();
      assert.deepStrictEqual([status, last.anon, live.anonFiles.has(last.id)], [201, want, want], `Datei ohne Namen: ${what}`);
    }
    mods.scanner.scanBuffer = scan;
    live.session = on;
    during = () => (live.session = {});
    await call('/r/plan.pdf');
    assert.strictEqual(stored.pop().anon, true, 'Datei ohne Namen: endet beim Abruf');
    during = () => {};
    live.session = {};
    scanned = 1;
    // Die Obergrenze gilt auch, wenn gleichzeitig andere hochladen: Gezählt wird noch einmal unmittelbar vor dem Speichern
    lying = [199, 200];
    const full = await call('/r/plan.pdf');
    assert.ok(full.status === 400 && /200 Dateien/.test(full.body.error) && stored.length === 1, `Obergrenze unter Sperre: ${JSON.stringify(full)}`);
    lying = [0, 0];
    scanned = 1;
    const image = await call('/r/logo.png');
    assert.ok(image.status === 200 && image.body.type === 'png' && image.body.name === 'logo.png' && Buffer.from(image.body.data, 'base64').subarray(0, PNG.length).equals(PNG) && stored.length === 1 && scanned === 2, 'Bild wird geprüft und geht an den Browser');
    // Was sich während des Abrufs ändert, zählt
    for (const [why, change, undo] of [['Rechte entzogen', () => (role = 'viewer'), () => (role = 'editor')], ['Zugriff entzogen', () => (role = null), () => (role = 'editor')], ['archiviert', () => (archived = true), () => (archived = false)], ['abgeschaltet', () => (collab.urlImports = false), () => (collab.urlImports = true)]]) {
      for (const path of ['/r/plan.pdf', '/r/logo.png']) {
        during = change;
        const r = await call(path);
        undo();
        assert.ok(r.status === 403 && !r.body.data, `${why}: ${r.status} ${path}`);
      }
    }
    during = () => {};
    infected = true;
    for (const path of ['/r/plan.pdf', '/r/logo.png']) {
      const r = await call(path);
      assert.ok(r.status === 422 && !r.body.data, `Fund im Virenscan: ${r.status}`);
    }
    infected = false;
    usedBytes = 1024 * 1024;
    assert.strictEqual((await call('/r/plan.pdf')).status, 413, 'Kontingent ausgeschöpft');
    usedBytes = 0;
    collab.files = false;
    assert.ok((await call('/r/plan.pdf')).status === 422 && (await call('/r/logo.png')).status === 200, 'ohne Dateianhänge nur Bilder');
    assert.strictEqual(stored.length, 1, 'Abgelehntes wird nie abgelegt');
    Object.assign(mods.auth, { requireUser: keep.requireUser });
    Object.assign(mods.boards, { access: keep.access });
    mods.boards.cache.delete('b1');
    Object.assign(mods.db, { query: keep.query, one: keep.one, tx: keep.tx });
    Object.assign(mods.scanner, { configured: keep.configured, scanBuffer: keep.scanBuffer });
    Object.assign(mods.preview.NET, keep.NET);
    settings.get = keep.get;
  }

  server.closeAllConnections();
  server.close();

  /* ---------------- Auswertung ---------------- */
  assert.strictEqual(readMeta('<TITLE lang="de">A &#8211; B &#x1F600; &unbekannt; &#0;</TITLE>').title, 'A – B 😀 &unbekannt;');
  assert.strictEqual(readMeta('<meta name="description" content="a > b"><meta property="og:title" content="">').description, 'a > b');
  for (const bad of ['<title'.repeat(80000), '<meta'.repeat(100000), '<meta a="'.repeat(60000), '<meta ' + 'a '.repeat(250000), `<meta content="${'x'.repeat(500000)}`, '<meta' + ' '.repeat(500000)]) {
    const t = Date.now();
    readMeta(bad);
    assert.ok(Date.now() - t < 1500, `verstümmelte Seite in ${Date.now() - t} ms`);
  }

  /* ---------------- Erlaubnisliste ---------------- */
  const list = EmbedHosts.parseList('Video.Example.org\nhttps://www.beispiel.de/pfad, *.example.com;müller.example');
  assert.deepStrictEqual(list, { hosts: ['video.example.org', 'www.beispiel.de', '*.example.com', 'xn--mller-kva.example'], bad: [], full: false });
  const lots = Array.from({ length: 100 }, (_, i) => `h${i}.de`);
  assert.ok(!EmbedHosts.parseList([...lots, 'H1.de'].join(' ')).full && EmbedHosts.parseList([...lots, 'x.de'].join(' ')).full && EmbedHosts.parseList(lots.map((x) => 'a'.repeat(50) + x).join(' ')).full, 'Länge der Liste');
  for (const s of ['*', '*.com', 'localhost', 'a.de:8443', "a.de'", "'self'", 'http://a.de', 'data:', '10.0.0.1', 'a.*.de', 'u@a.de', '[::1]', '*.*.a.de', '"a.de"']) assert.strictEqual(EmbedHosts.cleanHost(s), null, `abgelehnt: ${s}`);
  assert.deepStrictEqual(EmbedHosts.sources(['video.example.org', '*.example.com', "x.de; script-src *", 'board.example.org'], 'board.example.org'), ['https://video.example.org', 'https://*.example.com']);
  const ok = (u, own = 'board.example.org') => !!EmbedHosts.allowed(u, ['video.example.org', '*.example.com', '*.example.org'], own);
  for (const u of ['https://video.example.org/x?y=1', 'https://a.b.example.com/']) assert.ok(ok(u), u);
  for (const u of ['http://video.example.org/', 'https://example.com/', 'https://bexample.com/', 'https://example.com.boese.test/', 'https://video.example.org:8443/', 'https://a:b@video.example.org/', 'javascript:alert(1)', 'data:text/html,x', '//video.example.org/',
    'https://board.example.org/board/x', 'https://BOARD.example.org/', '', null]) assert.ok(!ok(u), `nicht erlaubt: ${u}`);
  assert.ok(!ok('https://video.example.org/', ''), 'ohne bekannte eigene Adresse gar nicht');
  assert.ok(!EmbedHosts.allowed('https://video.example.org/', [], 'b.de') && !EmbedHosts.allowed('https://video.example.org/', undefined, 'b.de'), 'leere Liste erlaubt nichts');

  /* ---------------- Karte ---------------- */
  const el = (o) => sanitizeElement({ id: 'l1', type: 'link', x: 0, y: 0, w: 10, h: 10, ...o });
  assert.strictEqual(el({ url: ' https://a.de/b?c=ü ' }).url, 'https://a.de/b?c=ü');
  for (const url of ['javascript:alert(1)', 'data:text/html,x', 'a.de', 'https://', 'https://a.de/"onload=x', 'https://a.de/<b>', 'mailto:a@b.de', 'https://bank.example:x@boese.test/', 'https://a.de/\u0007', 'https://a.de/\u202egnp.x', 7, null, 'https://a.de/' + 'x'.repeat(5000)]) assert.ok(!('url' in el({ url })), `verworfen: ${String(url).slice(0, 40)}`);
  assert.strictEqual(el({ url: 'https://a.de/@wer?x=a@b' }).url, 'https://a.de/@wer?x=a@b');
  assert.ok(!('src' in el({ src: 'data:image/svg+xml;base64,AAAA' })) && !('src' in el({ src: 'https://a.de/x.png' })) && 'src' in el({ src: 'data:image/png;base64,AAAA' }));
  assert.ok(!('embed' in el({ embed: 'ja' })) && el({ embed: true }).embed === true);
  assert.deepStrictEqual([el({ title: 'x'.repeat(999) }).title.length, el({ description: 'x'.repeat(999) }).description.length, el({ name: 'x'.repeat(999) }).name.length], [300, 600, 100]);
  const made = E.forCreate({ type: 'link', x: 0, y: 0, url: 'https://a.de/', title: 'T', siteName: 'A', embed: true });
  assert.ok(made.url === 'https://a.de/' && made.name === 'A' && made.embed === true && made.w === 320);
  assert.deepStrictEqual(Object.keys(E.toApi({ ...made, id: 'l1', src: 'data:image/png;base64,AAAA' })).filter((k) => ['url', 'siteName', 'src', 'name'].includes(k)).sort(), ['siteName', 'url'], 'Bilddaten nur beim Einzelabruf');
  for (const o of [{}, { url: 'javascript:x' }, { url: 'https://a.de/', src: 'data:image/svg+xml;base64,AAAA' }, { url: 'https://a.de/', embed: 1 }]) assert.throws(() => E.forCreate({ type: 'link', x: 0, y: 0, ...o }), (e) => e.status === 400);

  /* ---------------- Bildsuche ---------------- */
  {
    const linkPreview = require('../lib/link-preview'), search = require('../lib/image-search');
    const real = { load: linkPreview.load, get: settings.get };
    let images = { search: false, pixabayKey: 'schluessel-123' }, asked = [], answer = null;
    settings.get = async () => ({ images });
    linkPreview.load = async (url, opts, net) => {
      asked.push({ url, net });
      if (url.startsWith('https://pixabay.com/api/')) return { body: Buffer.from(answer) };
      return { body: url.includes('kaputt') ? Buffer.from('<svg></svg>') : PNG };
    };
    await assert.rejects(search.search('Katze', 'de', 1), (e) => e.status === 403, 'von Haus aus aus');
    images = { search: true, pixabayKey: '' };
    await assert.rejects(search.search('Katze', 'de', 1), (e) => e.status === 403, 'ohne Schlüssel aus');
    images = { search: true, pixabayKey: 'schluessel-123' };
    const hit = (id, o = {}) => ({ id, previewURL: `https://cdn.pixabay.com/${id}_150.jpg`, largeImageURL: `https://pixabay.com/get/${id}.jpg`, imageWidth: 100, imageHeight: 50, tags: 'katze, tier', user: 'ab\u0007c', ...o });
    answer = JSON.stringify({ hits: [hit(1), hit(2, { previewURL: 'https://pixabay.com.boese.test/x.jpg' }), hit(3, { largeImageURL: 'http://pixabay.com/x.jpg' }), hit('../4'), null, hit(5, { largeImageURL: 'https://pixabay.com/kaputt.jpg' })] });
    const found = await search.search('  Katze ', 'xx', 1);
    assert.deepStrictEqual(found, [{ id: '1', w: 100, h: 50, tags: 'katze, tier', user: 'ab c' }, { id: '5', w: 100, h: 50, tags: 'katze, tier', user: 'ab c' }], 'nur Adressen des Anbieters, keine Adresse geht hinaus');
    const q = new URL(asked[0].url).searchParams;
    assert.deepStrictEqual([q.get('q'), q.get('lang'), q.get('safesearch'), [...q.keys()].sort().join()], ['katze', 'en', 'true', 'key,lang,per_page,q,safesearch']);
    await search.search('KATZE', 'en', 1);
    assert.strictEqual(asked.length, 1, 'dieselbe Suche fragt 24 Stunden lang nicht noch einmal');
    // Auch Weiterleitungen führen nirgends anders hin
    for (const host of ['a.example', 'pixabay.com.boese.test', 'boesepixabay.com', '127.0.0.1']) await assert.rejects(asked[0].net.resolve(host), undefined, host);
    assert.deepStrictEqual([...asked[0].net.ports], ['', '443']);
    assert.strictEqual((await search.thumb('1', 1)).type, 'png');
    await search.thumb('1', 1);
    assert.strictEqual(asked.length, 2, 'Vorschaubild nur einmal geladen');
    const pic = await search.picture('1', 1);
    assert.ok(pic.type === 'png' && pic.name === 'Pixabay 1 (ab c)' && pic.body.equals(PNG));
    await assert.rejects(search.picture('5', 1), (e) => e.status === 502, 'SVG ist kein Bild');
    for (const id of ['2', '999', '__proto__', undefined]) await assert.rejects(search.picture(id, 1), (e) => e.status === 410, String(id));
    for (const bad of ['kein json', '{}', '{"hits":7}']) {
      answer = bad;
      await assert.rejects(search.search(`x${bad}`, 'de', 1), (e) => e.status === 502 && !/schluessel/.test(e.message));
    }
    await assert.rejects(search.search('   ', 'de', 1), (e) => e.status === 400);
    // Nur wer ein Bild selbst gefunden hat, kommt daran. Sonst verriete die Kennung, wonach andere suchen.
    for (const get of [search.thumb, search.picture]) await assert.rejects(get('1', 2), (e) => e.status === 410, 'von jemand anderem gefunden');
    const before = asked.length;
    await search.search('katze', 'en', 2);
    assert.strictEqual((await search.thumb('1', 2)).type, 'png');
    assert.strictEqual(asked.length, before, 'aus dem Zwischenspeicher');
    // Eine Seite voller Vorschaubilder: Alle kommen, nie zu viele zugleich, jedes nur einmal, und die Suche bleibt frei
    answer = JSON.stringify({ hits: Array.from({ length: 24 }, (_, i) => hit(100 + i)) });
    const page = await search.search('hund', 'de', 1);
    await search.search('hund', 'de', 2);
    const quick = linkPreview.load;
    let now = 0, most = 0, open = null;
    const gate = new Promise((go) => (open = go));
    linkPreview.load = async (...a) => {
      if (a[0].includes('/api/')) return quick(...a);
      most = Math.max(most, ++now);
      await gate;
      now--;
      return quick(...a);
    };
    const start = asked.length;
    const wanted = Promise.all(page.flatMap((x) => [search.thumb(x.id, 1), search.thumb(x.id, 2)]));
    assert.strictEqual((await search.search('maus', 'de', 1)).length, 24);
    open();
    assert.ok((await wanted).every((x) => x.type === 'png'));
    assert.ok(most <= 6, `gleichzeitig ${most}`);
    assert.strictEqual(asked.length - start, 25, 'jedes Bild einmal, dazu die Suche');
    Object.assign(linkPreview, { load: real.load });
    // Unverschlüsselt geht es nirgends hin, auch nicht über eine Weiterleitung: Dieselbe Prüfung gilt je Schritt
    assert.strictEqual(asked[0].net.secure, true);
    let resolved = 0;
    const net = { ports: new Set(['', '443']), secure: true, resolve: async () => (resolved++, Promise.reject(new Error('Ende'))) };
    const go = (url) => linkPreview.load(url, { accept: '*/*', max: 10, signal: new AbortController().signal }, net);
    await assert.rejects(go('http://pixabay.com/x.jpg'));
    assert.strictEqual(resolved, 0, 'http wird gar nicht erst aufgelöst');
    await assert.rejects(go('https://pixabay.com/x.jpg'), /Ende/);
    settings.get = real.get;
  }

  console.log('Linkvorschau und Einbettung: bestanden');
  await require('./cloud-files-cases')();
  console.log('Dateien aus Nextcloud und WebDAV: bestanden');
  await require('./ai-cases')();
  console.log('KI-Funktionen: bestanden');
  process.exit(0);
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
