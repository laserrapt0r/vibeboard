// Aufbewahrungspflicht: beginnen, neutrale Anzeige im Papierkorb, Export nach Bestätigung, aufheben; Hinweise zu Zugangsdaten in der Übersicht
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
const click = (p, scope, text) => p.evaluate((scope, text) => {
  const b = [...document.querySelectorAll(`${scope} button`)].find((x) => x.textContent.trim().startsWith(text));
  if (!b) throw new Error(`Kein Knopf „${text}“ in ${scope}`);
  b.click();
}, scope, text);
const answered = (p, method, part) => p.waitForResponse((r) => r.request().method() === method && r.url().includes(part));

(async () => {
  const b = await launch(), errs = [];
  const A = await b.newPage(), B = await (await b.createBrowserContext()).newPage();
  for (const p of [A, B]) p.on('pageerror', (e) => errs.push(e.message));
  await login(A, 'admin@test.example', 'Rotkehlchen-Wolke-47');
  await login(B, 'anna@example.org', 'Gewitter-Laterne-83');
  const name = 'Aufbewahrt ' + Date.now().toString(36);
  const id = (await api(B, 'POST', '/api/boards', { name })).body.id;

  console.log('=== Beginnen');
  await A.goto(BASE + '/admin#holds', { waitUntil: 'load' });
  await A.waitForSelector('#hold-new');
  await A.click('#hold-new');
  await A.waitForSelector('#hold-form');
  await A.type('#hold-form input[type=text]', 'Vorgang 47');
  await A.type('#hold-form input[type=search]', name);
  await A.waitForFunction(() => document.querySelectorAll('#hold-form select')[0].options.length === 1);
  await A.select('#hold-form select', id);
  const made = answered(A, 'POST', '/api/admin/holds');
  await A.click('#hold-form button[type=submit]');
  ok((await made).status() === 201, 'Aufbewahrung beginnt');
  await A.waitForSelector('tr[data-hold]');
  const row = await A.$eval('tr[data-hold]', (r) => r.textContent);
  ok(/Zurückgehalten insgesamt/.test(await A.$eval('#hold-usage', (x) => x.textContent)), 'Speicherbedarf steht in der Übersicht');
  ok(row.includes('Vorgang 47') && row.includes(name) && row.includes('läuft'), 'Liste nennt Anlass und Board', row);

  console.log('=== Papierkorb');
  await api(B, 'DELETE', '/api/boards/' + id);
  await B.goto(BASE + '/', { waitUntil: 'load' });
  const openTrash = async () => {
    await B.waitForFunction(() => [...document.querySelectorAll('button,a')].some((x) => /^Papierkorb/.test(x.textContent.trim())));
    await B.evaluate(() => [...document.querySelectorAll('button,a')].find((x) => /^Papierkorb/.test(x.textContent.trim())).click());
    await B.waitForFunction((n) => [...document.querySelectorAll('.board-card.trashed')].some((c) => c.textContent.includes(n)), {}, name);
  };
  await openTrash();
  const card = () => B.evaluate((n) => [...document.querySelectorAll('.board-card.trashed')].find((c) => c.textContent.includes(n))?.textContent || '', name);
  ok(/bleibt bis auf Weiteres im Papierkorb/.test(await card()) && !/Tage übrig|Aufbewahrung/.test(await card()), 'Keine Frist, kein Grund', await card());
  await B.evaluate((n) => [...document.querySelectorAll('.board-card.trashed')].find((c) => c.textContent.includes(n)).querySelector('.trash-pick').click(), name);
  await B.waitForFunction(() => [...document.querySelectorAll('#trash-bar button')].every((x) => !x.disabled));
  await B.evaluate(() => [...document.querySelectorAll('#trash-bar button')].find((x) => x.textContent.includes('Endgültig')).click());
  await B.waitForSelector('.modal .btn.danger');
  const refused = answered(B, 'DELETE', '/api/trash/' + id);
  await B.click('.modal .btn.danger');
  ok((await refused).status() === 409, 'Endgültig löschen wird abgelehnt');
  await B.waitForFunction(() => /wende dich an die Administration/.test(document.getElementById('toast')?.textContent || ''));
  const said = await B.$eval('#toast', (t) => t.textContent);
  ok(!/Aufbewahrung/.test(said), 'Meldung bleibt neutral', said);
  ok(!!(await card()), 'Board ist noch da');

  console.log('=== Export');
  await click(A, 'tr[data-hold]', 'Boards');
  await A.waitForSelector('[data-hold-board] button');
  await A.click('[data-hold-board] button');
  await A.waitForSelector('#hold-export');
  await A.click('#hold-export button[type=submit]');
  ok(await A.$eval('#hold-export-ok', (x) => !x.checkValidity()), 'Ohne Bestätigung geht nichts');
  await A.click('#hold-export-ok');
  const ticket = answered(A, 'POST', '/export');
  await A.click('#hold-export button[type=submit]');
  ok((await ticket).status() === 200, 'Export nach Bestätigung');
  await A.waitForFunction(() => !document.getElementById('hold-export'));
  // Der Abruf läuft als Download: Beleg ist der Eintrag im Sicherheitsprotokoll
  let done = null;
  for (let i = 0; i < 100 && !done; i++) {
    done = JSON.stringify((await api(A, 'GET', '/api/admin/audit?event=hold_export_done')).body).includes(id);
    if (!done) await new Promise((r) => setTimeout(r, 200));
  }
  ok(done, 'Export steht im Sicherheitsprotokoll');

  console.log('=== Aufheben');
  await A.reload({ waitUntil: 'load' });
  await A.waitForSelector('tr[data-hold]');
  await click(A, 'tr[data-hold]', 'Aufheben');
  await A.waitForSelector('.modal .btn.danger');
  const ended = answered(A, 'POST', '/end');
  await A.click('.modal .btn.danger');
  ok((await ended).status() === 200, 'Aufgehoben');
  await A.waitForFunction(() => !/läuft/.test(document.querySelector('tr[data-hold]')?.textContent || 'läuft'));
  ok((await api(B, 'DELETE', '/api/trash/' + id)).status === 200, 'Danach endgültig löschbar');

  console.log('=== Zugangsdaten');
  await api(A, 'PUT', '/api/admin/settings', { smtp: { pass: 'geheim-0815' } });
  const over = (await api(A, 'GET', '/api/admin/overview')).body.credentials;
  ok(over.key === 'ready' && over.plain === 0 && !Object.keys(over.lost).length, 'Neues Kennwort liegt verschlüsselt', over);
  await A.goto(BASE + '/admin#overview', { waitUntil: 'load' });
  await A.reload({ waitUntil: 'networkidle0' });
  ok(!(await A.$('#credentials-lost')) && !(await A.$('#credentials-plain')), 'Kein Hinweis, wenn alles in Ordnung ist');

  const tracker = (await api(A, 'POST', '/api/admin/trackers', { kind: 'jira', name: 'Token-Probe', baseUrl: 'http://127.0.0.1:9', username: '', secret: 'alt' })).body.id;
  await A.goto(BASE + '/admin#integrations', { waitUntil: 'load' });
  await A.reload({ waitUntil: 'load' });
  await A.waitForSelector(`[data-tracker-token="${tracker}"]`);
  await A.click(`[data-tracker-token="${tracker}"]`);
  await A.waitForSelector('#tracker-token input');
  await A.type('#tracker-token input', 'neu');
  const replaced = answered(A, 'PUT', `/api/admin/trackers/${tracker}/token`);
  await A.click('#tracker-token button[type=submit]');
  ok((await replaced).status() === 200, 'Token ersetzt');
  await A.waitForFunction(() => !document.getElementById('tracker-token'));
  await api(A, 'DELETE', '/api/admin/trackers/' + tracker);

  ok(!errs.length, 'Keine Fehler auf den Seiten', errs.slice(0, 4));
  await b.close();
  console.log(f ? `FAIL ${f}` : 'Alles in Ordnung');
  process.exit(f ? 1 : 0);
})().catch((e) => {
  console.error('FAIL', e);
  process.exit(1);
});
