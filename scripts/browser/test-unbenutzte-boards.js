// Aufräumen unbenutzter Boards: Regel mit Vorschau einschalten, Ankündigung in Glocke und Liste, behalten, Archiv, zurückholen
const { launch, BASE, login } = require('./lib');
const db = require('../../lib/db');
const cleanup = require('../../lib/board-cleanup');
let f = 0;
const ok = (c, m, x) => {
  console.log((c ? 'ok  ' : 'FAIL') + ' ' + m + (c || x === undefined ? '' : ' → ' + JSON.stringify(x).slice(0, 260)));
  if (!c) f++;
};
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const until = async (fn, ms = 6000) => {
  for (const end = Date.now() + ms; Date.now() < end; await wait(60)) if (await fn()) return true;
  return false;
};
const api = (p, m, u, b) => p.evaluate(async (m, u, b) => {
  const r = await fetch(u, { method: m, headers: { 'Content-Type': 'application/json', 'X-Vibeboard': '1' }, body: b ? JSON.stringify(b) : undefined });
  return { status: r.status, body: await r.json().catch(() => null) };
}, m, u, b);
const set = (p, sel, v) => p.$eval(sel, (x, v) => {
  x.value = v;
  for (const t of ['input', 'change']) x.dispatchEvent(new Event(t, { bubbles: true }));
}, v);
const text = (p, sel) => p.$$eval(sel, (l) => l.map((x) => x.textContent).join(' | ')).catch(() => '');
const click = (p, sel) => p.$eval(sel, (x) => x.click());
const dialog = async (p) => {
  await p.waitForSelector('.modal .btn');
  return p.$eval('.modal', (x) => x.textContent);
};
const noon = (days) => {
  const d = new Date();
  d.setHours(12, 0, 0, 0);
  d.setDate(d.getDate() + days);
  return d;
};

(async () => {
  const b = await launch(), errs = [];
  const other = async () => (await b.createBrowserContext()).newPage();
  const A = await b.newPage(), N = await other(), M = await other(), V = await other();
  for (const p of [A, N, M, V]) p.on('pageerror', (e) => errs.push(e.message));
  await login(A, 'admin@test.example', 'Rotkehlchen-Wolke-47');
  for (const [p, who] of [[N, 'anna'], [M, 'ben'], [V, 'cleo']]) await login(p, who + '@example.org', 'Gewitter-Laterne-83');
  const tag = Date.now().toString(36), ids = {};
  for (const n of ['Behalten', 'Geöffnet', 'Archiv', 'Gastlink', 'Frisch']) ids[n] = (await api(N, 'POST', '/api/boards', { name: `${n} ${tag}` })).body.id;
  await api(N, 'POST', `/api/boards/${ids.Archiv}/members`, { email: 'ben@example.org', role: 'editor', notify: false });
  ok((await api(N, 'PATCH', `/api/boards/${ids.Archiv}/members/${(await api(M, 'GET', '/api/auth/me')).body.user.id}`, { role: 'owner' })).status < 300, 'Mitbesitzer eingetragen');
  await api(N, 'POST', `/api/boards/${ids.Archiv}/members`, { email: 'cleo@example.org', role: 'editor', notify: false });
  ok((await api(N, 'POST', `/api/boards/${ids.Gastlink}/guest-links`, { role: 'viewer', days: 7 })).status < 300, 'Gastlink angelegt');
  await db.query(`UPDATE boards SET used_at = now() - interval '100 days', updated_at = now() - interval '100 days' WHERE id = ANY($1)`, [['Behalten', 'Geöffnet', 'Archiv', 'Gastlink'].map((n) => ids[n])]);

  const rule = async (cleanup) => {
    const { stands } = (await api(A, 'GET', '/api/admin/settings')).body;
    const r = await api(A, 'PUT', '/api/admin/settings', { cleanup, stands });
    ok(r.status === 200, 'Regel gesetzt', r);
  };
  console.log('=== Regel');
  await A.goto(BASE + '/admin#collab', { waitUntil: 'load' });
  await A.waitForSelector('#cleanup-form');
  ok(await A.$eval('#cleanup-days', (x) => x.value) === '0' && await A.$eval('#cleanup-action', (x) => x.value) === 'archive', 'von Haus aus aus, Vorgabe Archiv');
  await set(A, '#cleanup-days', '5');
  await click(A, '#cleanup-preview');
  ok(await until(async () => /frühestens nach 30 Tagen/.test(await text(A, '#cleanup-form .form-error'))), 'zu wenige Tage: Meldung statt stiller Änderung');
  await set(A, '#cleanup-days', '90');
  await click(A, '#cleanup-preview');
  ok(await until(async () => /^3 Boards würden aufgeräumt\. 1 weiteres/.test(await text(A, '#cleanup-sum'))), 'Vorschau nennt die Anzahl', await text(A, '#cleanup-sum'));
  const rows = await A.$$eval('#cleanup-result tbody tr', (l) => l.map((x) => x.textContent));
  ok(rows.length === 4 && rows.some((r) => r.includes('Gastlink ' + tag) && r.includes('hat einen gültigen Gastlink')) && !rows.some((r) => r.includes('Frisch')), 'Vorschau nennt Boards und Gründe', rows);
  // Eine verspätete Antwort gehört nicht zu inzwischen geänderten Angaben
  await A.evaluate(() => {
    const real = window.fetch;
    window.fetch = async (u, ...a) => {
      const r = await real(u, ...a);
      if (String(u).includes('/cleanup/preview')) await new Promise((x) => setTimeout(x, 700));
      return r;
    };
    window.fetchBack = () => (window.fetch = real);
  });
  await click(A, '#cleanup-preview');
  await set(A, '#cleanup-days', '3000');
  await wait(1200);
  ok(await A.$eval('#cleanup-result', (x) => x.classList.contains('hidden')) && await text(A, '#cleanup-sum') === '', 'verspätete Vorschau erscheint nicht neben neuen Angaben', await text(A, '#cleanup-sum'));
  await A.evaluate(() => window.fetchBack());
  await set(A, '#cleanup-days', '5000');
  await click(A, '#cleanup-preview');
  await wait(500);
  ok(await A.$eval('#cleanup-result', (x) => x.classList.contains('hidden')) && !(await A.$eval('#cleanup-form', (x) => x.checkValidity())), 'zu viele Tage: keine Vorschau');
  await set(A, '#cleanup-days', '90');
  await set(A, '#cleanup-scope', 'teams');
  ok(await A.$eval('#cleanup-result', (x) => x.classList.contains('hidden')) && await A.$eval('#cleanup-teams', (x) => !x.classList.contains('hidden')), 'andere Angaben: Vorschau weg, Teams wählbar');

  // Beide Formulare des Bereichs speichern für sich, ohne dass im anderen etwas verloren geht
  await A.evaluate(() => document.querySelector('.admin-form:not([id])').requestSubmit());
  ok(await until(async () => /Einstellungen gespeichert/.test(await text(A, '#toast'))), 'Formular nebenan gespeichert');
  await wait(400);
  ok(await A.$eval('#cleanup-days', (x) => x.value) === '90' && await A.$eval('#cleanup-teams', (x) => !x.classList.contains('hidden')), 'Eingaben überstehen das Speichern nebenan');
  await A.$eval('.admin-form:not([id]) input[type=number]', (x) => {
    x.value = '44';
    x.dispatchEvent(new Event('input', { bubbles: true }));
  });
  await click(A, '#cleanup-form [type=submit]');
  ok(await until(async () => /mindestens ein Team/.test(await text(A, '#cleanup-form .form-error'))), 'Team ohne Auswahl: abgelehnt, gilt nicht für alle', await text(A, '#cleanup-form .form-error'));
  await set(A, '#cleanup-scope', 'all');
  await set(A, '#cleanup-action', 'trash');
  await click(A, '#cleanup-form [type=submit]');
  const warn = await dialog(A);
  ok(/3 Boards würden/.test(warn) && /endgültig gelöscht/.test(warn) && /frühestens 14 Tage/.test(warn), 'Papierkorb: Rückfrage mit Anzahl und Folge', warn);
  await A.evaluate(() => [...document.querySelectorAll('.modal .btn')].find((x) => x.textContent.includes('Abbrechen')).click());
  await until(async () => !(await A.$('.modal')));
  ok((await api(A, 'GET', '/api/admin/settings')).body.cleanup.days === 0, 'abgebrochen: nichts gespeichert');
  await set(A, '#cleanup-action', 'archive');
  await click(A, '#cleanup-form [type=submit]');
  ok(/ins Archiv\?/.test(await dialog(A)), 'Archiv: Rückfrage');
  // Nach dem Speichern scheitert jeder weitere Abruf: Das ist kein Fehler des Speicherns
  await A.evaluate(() => {
    const real = window.fetch;
    window.fetch = (u, o, ...a) => (String(u).includes('/admin/settings') && o?.method !== 'PUT' ? Promise.reject(new TypeError('Probe')) : real(u, o, ...a));
    window.fetchBack = () => (window.fetch = real);
  });
  await A.evaluate(() => [...document.querySelectorAll('.modal .btn')].find((x) => x.textContent.trim() === 'Einschalten').click());
  ok(await until(() => A.evaluate(() => document.activeElement?.id === 'cleanup-days')) && !(await A.$('#cleanup-form .form-error:not(.hidden)')), 'gespeichert, ohne Fehlermeldung', await text(A, '#cleanup-form .form-error'));
  await A.evaluate(() => window.fetchBack());
  ok(await until(async () => (await api(A, 'GET', '/api/admin/settings')).body.cleanup.days === 90), 'Regel gespeichert');
  ok(await A.$eval('.admin-form:not([id]) input[type=number]', (x) => x.value) === '44', 'das andere Formular behält seine Eingabe');

  console.log('=== Ankündigung');
  await cleanup.run(noon(1));
  const names = (p) => p.$$eval('#dash-unused .board-name', (l) => l.map((x) => x.textContent).sort());
  // Aus einem geöffneten Board heraus, auch ohne Stream
  await N.goto(`${BASE}/board/${ids.Frisch}?transport=poll`, { waitUntil: 'load' });
  await N.waitForFunction(async () => (await import('/js/core.js')).app.loaded);
  await click(N, '.bell');
  ok(await until(async () => /Unbenutzte Boards werden bald aufgeräumt/.test(await text(N, '.notif-item'))), 'Glocke nennt die Ankündigung', await text(N, '.notif-item'));
  ok((await text(N, '.notif-item')).includes('Archiv ' + tag) && !(await text(N, '.notif-item')).includes('Gastlink'), 'Glocke nennt die Boards');
  await Promise.all([N.waitForNavigation({ waitUntil: 'load' }), click(N, '.notif-item')]);
  ok(await until(async () => (await names(N).catch(() => [])).length === 3) && N.url().endsWith('/#unbenutzt'), 'Meldung führt zur Liste', [N.url(), await names(N)]);
  const annaId = (await api(N, 'GET', '/api/auth/me')).body.user.id;
  const reached = async () => (await db.query('SELECT reached FROM board_cleanup WHERE board_id = $1', [ids.Archiv])).rows[0]?.reached.map(String) || [];
  ok(await until(async () => (await reached()).includes(String(annaId))), 'Liste gesehen: Ankündigung gilt als angekommen', await reached());
  ok(/kommt ab .* ins Archiv/.test(await text(N, '#dash-unused .board-meta')), 'Liste nennt den Tag');
  // Während der Suche stehen Treffer da: Ein erneuter Aufruf derselben Adresse führt zurück zur Liste
  await N.type('#dash-search', 'xyz');
  ok(await N.$eval('#dash-unused-view', (x) => x.classList.contains('hidden')), 'Suche ersetzt die Liste');
  await N.evaluate(() => { location.href = '/#unbenutzt'; });
  ok(await until(() => N.evaluate(() => !document.getElementById('dash-unused-view').classList.contains('hidden') && !document.getElementById('dash-search').value)), 'dieselbe Adresse noch einmal: Liste ist wieder da');

  await M.goto(BASE + '/', { waitUntil: 'load' });
  ok(await until(async () => /Unbenutzte Boards1/.test(await text(M, '.dash-nav-item'))), 'Mitbesitzer: Eintrag mit Anzahl in der Übersicht', await text(M, '.dash-nav-item'));
  await V.goto(BASE + '/#unbenutzt', { waitUntil: 'load' });
  ok(await until(async () => /Keines deiner Boards/.test(await text(V, '#dash-unused'))), 'wer nur bearbeitet, sieht nichts davon', await text(V, '#dash-unused'));
  ok(!(await api(V, 'GET', '/api/notifications')).body.items.some((n) => n.kind === 'board_unused'), 'und bekommt keine Meldung');

  console.log('=== Behalten');
  const order = await N.$$eval('[data-focus^="keep:"]', (l) => l.map((x) => x.dataset.focus)), at = order.indexOf('keep:' + ids.Behalten);
  await N.focus(`[data-focus="keep:${ids.Behalten}"]`);
  await N.keyboard.press('Enter');
  ok(await until(async () => (await names(N)).length === 2), 'behalten: verschwindet aus der Liste', await names(N));
  const rest = order.filter((x) => x !== 'keep:' + ids.Behalten);
  ok(await until(() => N.evaluate((k) => document.activeElement?.dataset.focus === k, rest[Math.min(at, rest.length - 1)])), 'Fokus beim nächsten „Behalten“', await N.evaluate(() => document.activeElement?.dataset.focus || document.activeElement?.id));
  const O = await N.browserContext().newPage();
  await O.goto(`${BASE}/board/${ids['Geöffnet']}`, { waitUntil: 'load' });
  await O.waitForFunction(async () => (await import('/js/core.js')).app.loaded);
  await O.close();
  await N.evaluate(() => { location.hash = '#papierkorb'; });
  ok(await until(() => N.$eval('#dash-trash-view', (x) => !x.classList.contains('hidden'))), 'Adresse #papierkorb öffnet den Papierkorb');
  await N.evaluate(() => { location.hash = '#unbenutzt'; });
  ok(await until(async () => (await names(N)).join() === 'Archiv ' + tag), 'geöffnet: ebenso', await names(N));
  const seen = (sel) => until(() => N.$eval(sel, (x) => !x.classList.contains('hidden')));
  await N.evaluate(() => history.back());
  ok(await seen('#dash-trash-view') && await N.$eval('#dash-unused-view', (x) => x.classList.contains('hidden')), '„Zurück“ führt zur Ansicht davor', N.url());
  await N.evaluate(() => history.forward());
  ok(await seen('#dash-unused-view') && N.url().endsWith('/#unbenutzt'), '„Vorwärts“ wieder zur Liste', N.url());

  console.log('=== Verschieben');
  await db.query(`UPDATE board_cleanup SET runs = 13, noticed_at = now() - interval '15 days' WHERE board_id = $1`, [ids.Archiv]);
  await cleanup.run(noon(2));
  await N.goto(BASE + '/', { waitUntil: 'load' });
  await until(() => N.$('.bell'));
  await click(N, '.bell');
  ok(await until(async () => /Unbenutzte Boards liegen jetzt im Archiv/.test(await text(N, '.notif-item'))), 'Glocke nennt das Archiv', await text(N, '.notif-item'));
  await N.evaluate(() => [...document.querySelectorAll('.notif-item')].find((x) => x.textContent.includes('liegen jetzt')).click());
  const cards = () => N.$$eval('#dash-boards-view:not(.hidden) .board-card.archived', (l) => l.map((x) => x.textContent)).catch(() => []);
  ok(await until(async () => (await cards()).some((c) => c.includes('Archiv ' + tag))), 'Meldung führt ins Archiv', await cards());
  ok(!(await cards()).some((c) => c.includes('Behalten') || c.includes('Geöffnet') || c.includes('Gastlink')), 'die übrigen stehen noch', await cards());
  ok(!/Unbenutzte Boards/.test(await text(N, '.dash-nav-item')), 'Eintrag in der Übersicht ist weg');
  ok((await api(N, 'POST', '/api/boards/bulk', { ids: [ids.Archiv], action: 'archive', on: false })).body.done?.length === 1, 'zurückgeholt');
  await cleanup.run(noon(3));
  ok(!(await db.query('SELECT 1 FROM board_cleanup WHERE board_id = $1', [ids.Archiv])).rows.length, 'zurückgeholt zählt als benutzt');

  console.log('=== Papierkorb');
  await rule({ days: 90, action: 'trash', noticeDays: 14, scope: 'all', ids: [] });
  await db.query(`UPDATE boards SET used_at = now() - interval '100 days', updated_at = now() - interval '100 days' WHERE id = $1`, [ids.Archiv]);
  await db.query(`DELETE FROM settings WHERE key = 'board_cleanup'`);
  await cleanup.run(noon(4));
  for (const p of [N, M]) await p.goto(BASE + '/#unbenutzt', { waitUntil: 'load' });
  ok(await until(async () => /nach 30 Tagen endgültig gelöscht/.test(await text(N, '#dash-unused'))) && !/nur der Besitzer/.test(await text(N, '#dash-unused')), 'Liste nennt die endgültige Löschung', await text(N, '#dash-unused'));
  ok(await until(async () => /Zurückholen kann es dort nur der Besitzer/.test(await text(M, '#dash-unused'))), 'Mitbesitzer: Hinweis auf den Besitzer', await text(M, '#dash-unused'));
  await until(async () => (await reached()).includes(String(annaId)));
  await db.query(`UPDATE board_cleanup SET runs = 13, noticed_at = now() - interval '15 days'`);
  await cleanup.run(noon(5));
  await click(M, '.bell');
  ok(await until(async () => /liegen jetzt beim Besitzer im Papierkorb/.test(await text(M, '.notif-item'))), 'Mitbesitzer: eigene Meldung', await text(M, '.notif-item'));
  await M.evaluate(() => [...document.querySelectorAll('.notif-item')].find((x) => x.textContent.includes('beim Besitzer')).click());
  ok(await until(async () => /Bitte wende dich an ihn/.test(await text(M, '#toast'))) && await M.$eval('#dash-trash-view', (x) => x.classList.contains('hidden')), 'Mitbesitzer: Hinweis statt leerem Papierkorb');
  ok(await until(async () => /Keines deiner Boards/.test(await text(M, '#dash-unused')), 35000) && !/bald aufgeräumt/.test(await text(M, '#dash-unused-view')), 'leere Liste kündigt nichts an', await text(M, '#dash-unused-view'));
  await click(N, '.bell');
  await until(async () => /liegen jetzt im Papierkorb/.test(await text(N, '.notif-item')));
  await N.evaluate(() => [...document.querySelectorAll('.notif-item')].find((x) => x.textContent.includes('jetzt im Papierkorb')).click());
  ok(await until(async () => (await text(N, '#dash-trash-view:not(.hidden) .board-name')).includes('Archiv ' + tag)), 'Besitzer: Meldung führt in den Papierkorb', await text(N, '#dash-trash-view'));

  await rule({ days: 0, action: 'archive', noticeDays: 14, scope: 'all', ids: [] });
  await db.query(`DELETE FROM settings WHERE key = 'board_cleanup'`);
  ok(!errs.length, 'keine Skriptfehler', errs);
  await b.close();
  await db.pool.end();
  console.log(f ? `${f} fehlgeschlagen` : 'alles ok');
  process.exit(f ? 1 : 0);
})().catch((e) => {
  console.log('ABBRUCH ' + e.stack);
  process.exit(1);
});
