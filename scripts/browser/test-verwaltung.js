// Verwaltung: Papierkorb, Sicherheitsprotokoll mit Auswahl und CSV, Ankündigungen, Zwei-Faktor-Pflicht samt Einrichten bei der Anmeldung
const totp = require('../../lib/totp');
const { launch, BASE, login } = require('./lib');
let f = 0;
const ok = (c, m, x) => {
  console.log((c ? 'ok  ' : 'FAIL') + ' ' + m + (c || x === undefined ? '' : ' → ' + JSON.stringify(x).slice(0, 260)));
  if (!c) f++;
};
const api = (p, m, u, b) => p.evaluate(async (m, u, b) => {
  const r = await fetch(u, { method: m, headers: { 'Content-Type': 'application/json', 'X-Vibeboard': '1' }, body: b ? JSON.stringify(b) : undefined });
  return { status: r.status, body: await r.json().catch(() => null) };
}, m, u, b);
const answered = (p, method, part) => p.waitForResponse((r) => r.request().method() === method && r.url().includes(part));
const until = async (test, ms = 8000) => {
  for (const end = Date.now() + ms; Date.now() < end;) {
    if (await test().catch(() => false)) return true;
    await new Promise((r) => setTimeout(r, 100));
  }
  return false;
};
const press = (p, scope, text) => p.evaluate((scope, text) => {
  const b = [...document.querySelectorAll(`${scope} button, ${scope} .menu-item`)].filter((x) => x.offsetParent).find((x) => x.textContent.trim() === text);
  if (!b) throw new Error(`Kein Knopf „${text}“ in ${scope}`);
  b.click();
}, scope, text);
const PW = { admin: 'Rotkehlchen-Wolke-47', anna: 'Gewitter-Laterne-83' };
const codeFor = (secret) => totp.hotp(secret, Math.floor(Date.now() / 30000));

(async () => {
  const b = await launch(), errs = [];
  const A = await b.newPage(), B = await (await b.createBrowserContext()).newPage();
  for (const p of [A, B]) p.on('pageerror', (e) => errs.push(e.message));
  await A.setViewport({ width: 1280, height: 850 });
  await login(A, 'admin@test.example', PW.admin);
  await login(B, 'anna@example.org', PW.anna);
  const mark = Date.now().toString(36), name = 'Gelöscht ' + mark;
  const id = (await api(B, 'POST', '/api/boards', { name })).body.id, open = (await api(B, 'POST', '/api/boards', { name: 'Offen ' + mark })).body.id;

  console.log('=== Papierkorb');
  await api(B, 'DELETE', '/api/boards/' + id);
  await A.goto(BASE + '/admin#boards/trash', { waitUntil: 'load' });
  const row = (n) => A.evaluate((n) => [...document.querySelectorAll('.admin-table tbody tr')].find((r) => r.textContent.includes(n))?.textContent || '', n);
  const act = async (label) => {
    await A.evaluate((n) => [...document.querySelectorAll('.admin-table tbody tr')].find((r) => r.textContent.includes(n)).querySelector('.icon-btn').click(), name);
    await A.waitForSelector('.menu');
    await press(A, '.menu', label);
  };
  ok(await until(async () => /Tage übrig: \d+/.test(await row(name))) && !(await row('Offen ' + mark)), 'Auswahl „Im Papierkorb“ mit Restlaufzeit', await row(name));
  let done = answered(A, 'POST', `/api/trash/${id}/restore`);
  await act('Wiederherstellen');
  ok((await done).ok() && await until(async () => !(await row(name))) && (await api(B, 'GET', '/api/boards/' + id)).status === 200, 'Wiederherstellen');
  await api(B, 'DELETE', '/api/boards/' + id);
  await A.select('#admin-board-trash', '');
  await A.select('#admin-board-trash', '1');
  await until(async () => !!(await row(name)));
  await act('Endgültig löschen');
  await A.waitForSelector('.modal .btn.danger');
  done = answered(A, 'DELETE', '/api/trash/' + id);
  await A.click('.modal .btn.danger');
  ok((await done).ok() && await until(async () => !(await row(name))), 'Endgültig löschen nach Rückfrage');

  console.log('=== Ankündigungen');
  await B.goto(`${BASE}/board/${open}`, { waitUntil: 'load' });
  await A.goto(BASE + '/admin#announcements', { waitUntil: 'load' });
  await A.waitForSelector('#announce-new');
  await A.click('#announce-new');
  await A.waitForSelector('#announce-form textarea');
  const text = `Wartung ${mark}`;
  await A.type('#announce-form textarea', `${text}\n<b>Bitte</b> vorher speichern`);
  await A.select('#announce-form select', 'warn');
  await A.type('#announce-form input[type=text]', 'Mehr');
  await A.type('#announce-form input[type=url]', 'javascript:alert(1)');
  // Das Adressfeld hält auf, was keine Adresse ist, der Server den Rest
  await A.evaluate(() => (document.getElementById('announce-form').noValidate = true));
  done = answered(A, 'POST', '/api/admin/announcements');
  await press(A, '#announce-form', 'Veröffentlichen');
  ok((await done).status() === 400 && await until(() => A.$eval('#announce-form .form-error', (x) => /http:\/\//.test(x.textContent) && !x.classList.contains('hidden'))), 'Adresse mit Skript abgelehnt, Eingaben bleiben');
  await A.$eval('#announce-form input[type=url]', (x) => (x.value = 'https://status.example.org/'));
  await press(A, '#announce-form', 'Veröffentlichen');
  ok(await until(async () => /Läuft.*Wartung/s.test(await row(text))), 'Liste nennt Stand und Text', await row(text));
  const shown = (p, box) => p.evaluate((box, t) => [...document.querySelectorAll(`${box} .announcement`)].find((x) => x.textContent.includes(t))?.textContent || '', box, text);
  ok(await until(async () => /<b>Bitte<\/b> vorher/.test(await shown(B, '#board-announcements'))), 'Erscheint sofort auf dem offenen Board, als Text', await shown(B, '#board-announcements'));
  await B.goto(BASE + '/', { waitUntil: 'load' });
  ok(await until(async () => !!(await shown(B, '#dash-announcements'))), 'Erscheint auf der Übersicht');
  done = answered(B, 'POST', '/dismiss');
  await B.click('#dash-announcements .announcement .icon-btn');
  ok((await done).ok() && !(await shown(B, '#dash-announcements')), 'Ausblenden');
  await B.goto(`${BASE}/board/${open}`, { waitUntil: 'load' });
  const quiet = await B.waitForResponse((r) => r.url().endsWith('/api/announcements'));
  ok(quiet.ok() && !(await shown(B, '#board-announcements')), 'Bleibt überall ausgeblendet');
  await A.evaluate((n) => [...document.querySelectorAll('.admin-table tbody tr')].find((r) => r.textContent.includes(n)).querySelector('.btn').click(), text);
  await A.waitForSelector('#announce-form textarea');
  ok(await A.$eval('#announce-form', (x) => x.querySelector('select').value === 'warn' && x.querySelector('input[type=url]').value === 'https://status.example.org/' && x.querySelector('input[type=radio]').checked), 'Bearbeiten zeigt die gespeicherten Angaben');
  await A.type('#announce-form textarea', ' (verschoben)');
  await press(A, '#announce-form', 'Veröffentlichen');
  ok(await until(async () => /verschoben/.test(await shown(B, '#board-announcements'))), 'Geänderter Text erscheint wieder');
  await press(A, '.admin-table', 'Beenden');
  ok(await until(async () => !(await shown(B, '#board-announcements'))) && await until(async () => /Beendet/.test(await row(text))), 'Beenden wirkt sofort');
  await press(A, '.admin-table', 'Löschen');
  await A.waitForSelector('.modal .btn.danger');
  await A.click('.modal .btn.danger');
  ok(await until(async () => !(await row(text))), 'Löschen nach Rückfrage');

  console.log('=== Sicherheitsprotokoll');
  await A.goto(BASE + '/admin#audit', { waitUntil: 'load' });
  await A.waitForSelector('.audit-events-list input');
  await A.click('#audit-events summary');
  await A.type('#audit-events input[type=search]', 'Ankündigung');
  ok(await A.$$eval('.audit-events-list label', (l) => l.filter((x) => x.offsetParent).length) === 1, 'Suche in den Ereignissen');
  await A.click('.audit-events-list input[value=announcement_changed]');
  await A.$eval('#audit-events input[type=search]', (x) => {
    x.value = '';
    x.dispatchEvent(new Event('input'));
  });
  await A.click('.audit-events-list input[value=login]');
  const kinds = () => A.evaluate(() => document.querySelector('#audit-events summary').textContent);
  ok(await until(async () => (await kinds()) === '2 Ereignisse' && /Ankündigung/.test(await A.$eval('.table-wrap', (x) => x.textContent)) && !/Papierkorb/.test(await A.$eval('.table-wrap', (x) => x.textContent))), 'Zwei Ereignisse zugleich', await kinds());
  await A.keyboard.press('Escape');
  ok(await A.$eval('#audit-events', (x) => !x.open), 'Esc schließt die Auswahl');
  const file = answered(A, 'GET', '/api/admin/audit.csv');
  await A.click('#audit-csv');
  const got = await file, q = new URL(got.url()).searchParams;
  ok(got.ok() && q.getAll('event').length === 2 && /text\/csv/.test(got.headers()['content-type']), 'CSV mit derselben Auswahl');
  await A.$eval('#audit-from', (x) => {
    x.value = '2001-01-01';
    x.dispatchEvent(new Event('change'));
  });
  const none = A.waitForResponse((r) => r.url().includes('to='));
  await A.$eval('#audit-to', (x) => {
    x.value = '2001-01-02';
    x.dispatchEvent(new Event('change'));
  });
  ok((await (await none).json()).entries.length === 0, 'Zeitraum grenzt ein');

  console.log('=== Zwei-Faktor-Pflicht');
  await A.goto(BASE + '/admin#security', { waitUntil: 'load' });
  await A.waitForSelector('#require-mfa-all');
  const { secret } = (await api(A, 'POST', '/api/auth/2fa/setup', { password: PW.admin })).body;
  await api(A, 'POST', '/api/auth/2fa/enable', { code: codeFor(secret) });
  ok((await api(A, 'PUT', '/api/admin/settings', { security: { requireMfaAll: true } })).status === 200, 'Einschalten');
  ok(await until(async () => B.url().includes('/login?setup=1'), 15000), 'Offenes Board führt zum Einrichten', B.url());
  await B.waitForSelector('input[type=password]');
  await B.type('input[type=password]', PW.anna);
  await press(B, 'body', 'Weiter');
  await B.waitForSelector('code.secret');
  await B.goto(BASE + '/', { waitUntil: 'load' });
  ok(B.url().includes('/login?setup=1'), 'Andere Seiten bleiben zu', B.url());
  await B.waitForSelector('input[type=password]');
  await press(B, 'body', 'Abmelden');
  await B.waitForFunction(() => location.pathname === '/login' && !location.search.includes('setup') && document.querySelectorAll('form input').length === 2);
  // Anmelden führt mit dem eben eingegebenen Kennwort gleich zum QR-Code
  await B.goto(`${BASE}/login?next=${encodeURIComponent('/board/' + open)}`, { waitUntil: 'load' });
  await B.waitForSelector('input[type=password]');
  await B.type('form input:not([type=password])', 'anna@example.org');
  await B.type('input[type=password]', PW.anna);
  await B.click('form button[type=submit]');
  await B.waitForSelector('code.secret');
  const key = (await B.$eval('code.secret', (x) => x.textContent)).replace(/\s/g, '');
  await B.type('input[autocomplete=one-time-code]', '000000');
  await B.click('form button[type=submit]');
  ok(await until(() => B.$eval('.form-error', (x) => !!x.textContent && !x.classList.contains('hidden'))), 'Falscher Code: Hinweis, QR-Code bleibt');
  await B.$eval('input[autocomplete=one-time-code]', (x) => (x.value = ''));
  await B.type('input[autocomplete=one-time-code]', codeFor(key));
  await B.click('form button[type=submit]');
  await B.waitForSelector('#recovery-codes');
  ok((await B.$eval('#recovery-codes', (x) => x.textContent.trim().split('\n').length)) >= 8, 'Wiederherstellungscodes erscheinen');
  await press(B, 'body', 'Codes sind gesichert');
  ok(await until(async () => B.url().endsWith('/board/' + open)), 'Danach geht es dorthin, wohin man wollte', B.url());
  await api(A, 'PUT', '/api/admin/settings', { security: { requireMfaAll: false } });
  for (const [p, pw] of [[A, PW.admin], [B, PW.anna]]) await api(p, 'POST', '/api/auth/2fa/disable', { password: pw });

  ok(!errs.length, 'Keine Fehler im Browser', errs);
  await b.close();
  process.exit(f ? 1 : 0);
})().catch((e) => {
  console.error('FAIL Abbruch', e);
  process.exit(1);
});
