// Arbeitsbereiche: anlegen, Mitglieder, Board mit Vorschau hineinlegen, mit der Tastatur ordnen, Teilen-Dialog, Entzug im offenen Fenster
const { launch, login, pickMenu, BASE } = require('./lib');
const PASSWORD = 'Gewitter-Laterne-83';
let f = 0;
const ok = (c, m, x) => {
  console.log((c ? 'ok  ' : 'FAIL') + ' ' + m + (c || x === undefined ? '' : ' → ' + JSON.stringify(x)));
  if (!c) f++;
};
const api = (p, m, u, b) => p.evaluate(async (m, u, b) => {
  const r = await fetch(u, { method: m, headers: { 'Content-Type': 'application/json', 'X-Vibeboard': '1' }, body: b ? JSON.stringify(b) : undefined });
  return { status: r.status, body: await r.json().catch(() => null) };
}, m, u, b);
const until = (p, fn, ...a) => p.waitForFunction(fn, { timeout: 15000 }, ...a);
const waitText = (p, text) => until(p, (t) => document.body.innerText.includes(t), text);
// Knopf im obersten Dialog
const topButton = async (p, text) => {
  await until(p, (t) => [...([...document.querySelectorAll('.modal-back')].pop()?.querySelectorAll('button') || [])].some((b) => b.textContent.trim() === t && !b.disabled), text);
  await p.evaluate((t) => [...[...document.querySelectorAll('.modal-back')].pop().querySelectorAll('button')].find((b) => b.textContent.trim() === t).click(), text);
};
const noModal = (p) => until(p, () => !document.querySelector('.modal-back'));
const press = async (p, key) => {
  await until(p, (k) => document.querySelector(`#dash-workspace-view [data-key="${k}"]:not([disabled])`), key);
  await p.focus(`#dash-workspace-view [data-key="${key}"]`);
  await p.keyboard.press('Enter');
};
const sections = (p) => p.$$eval('#dash-workspace-view .ws-section', (x) => x.map((s) => [s.querySelector('h3')?.textContent || '', ...[...s.querySelectorAll('.board-name')].map((n) => n.textContent)].join('|')));
const waitSections = (p, want) => until(p, (w) => JSON.stringify([...document.querySelectorAll('#dash-workspace-view .ws-section')].map((s) => [s.querySelector('h3')?.textContent || '', ...[...s.querySelectorAll('.board-name')].map((n) => n.textContent)].join('|'))) === JSON.stringify(w), want)
  .catch(async (e) => {
    throw new Error(`Abschnitte: erwartet ${JSON.stringify(want)}, zu sehen ${JSON.stringify(await sections(p))} (${e.message})`);
  });

(async () => {
  const b = await launch();
  const errs = [];
  const person = async (email, password = PASSWORD) => {
    const page = await (await b.createBrowserContext()).newPage();
    page.on('pageerror', (e) => errs.push(email + ': ' + e.message));
    await login(page, email, password);
    return page;
  };
  const A = await person('anna@example.org');
  const B = await person('ben@example.org');
  const stamp = Date.now(), N = (n) => `${n} ${stamp}`;
  const make = async (n) => (await api(A, 'POST', '/api/boards', { name: N(n), elements: [{ id: 'n1', type: 'sticky', x: 0, y: 0, w: 160, h: 160, text: 'Notiz ' + n, z: 1 }] })).body.id;
  const alpha = await make('Alpha'), beta = await make('Beta');

  // Anlegen über die Navigation
  await A.goto(BASE + '/', { waitUntil: 'networkidle0' });
  await A.waitForSelector('.dash-nav-head button[title="Arbeitsbereich anlegen"]');
  await A.click('.dash-nav-head button[title="Arbeitsbereich anlegen"]');
  await A.waitForSelector('#ws-name');
  await A.type('#ws-name', N('Raum'));
  await A.type('#ws-description', 'Worum es hier geht');
  await topButton(A, 'Speichern');
  await until(A, (t) => document.getElementById('ws-title')?.textContent === t, N('Raum')).catch(async (e) => {
    const seen = await A.evaluate(() => ({ hash: location.hash, titel: document.getElementById('ws-title')?.textContent, name: document.getElementById('ws-name')?.value, meldung: document.getElementById('toast')?.textContent, dialoge: document.querySelectorAll('.modal-back').length }));
    throw new Error(`Neuer Arbeitsbereich erscheint nicht: ${JSON.stringify(seen)} ${errs.join(' | ')} (${e.message})`);
  });
  const wid = (await A.evaluate(() => location.hash)).replace('#arbeitsbereich-', '');
  ok(/^\d+$/.test(wid) && (await A.$eval('.ws-description', (x) => x.textContent)) === 'Worum es hier geht', 'Übersichtsseite mit eigener Adresse und Beschreibung', wid);

  // Mitglied über die E-Mail-Adresse
  await press(A, 'members');
  await A.waitForSelector('#ws-mail');
  await A.type('#ws-mail', 'ben@example.org');
  await A.select('#ws-role', 'viewer');
  await topButton(A, 'Hinzufügen');
  await until(A, () => [...document.querySelectorAll('#ws-members .member b')].some((x) => x.textContent === 'Ben'));
  ok(true, 'Ben steht in der Mitgliederliste');
  await A.keyboard.press('Escape');
  await noModal(A);

  // Hineinlegen: Vorher steht da, wer Zugriff bekommt
  const putIn = async (id) => {
    // Zeichnet die Seite zwischen Fokus und Eingabetaste neu, geht der Druck ins Leere: dann noch einmal
    for (let i = 0; i < 5 && !(await A.$('#ws-pick')); i++) {
      await press(A, 'add-board');
      await A.waitForSelector('#ws-pick', { timeout: 5000 }).catch(() => {});
    }
    await A.waitForSelector('#ws-pick');
    await A.select('#ws-pick', id);
    await topButton(A, 'Weiter');
    await A.waitForSelector('#ws-confirm');
    const text = await A.$eval('#ws-preview', (x) => x.innerText);
    await A.click('#ws-confirm');
    await noModal(A);
    await A.waitForSelector(`[data-ws-board="${id}"]`);
    return text;
  };
  const text = await putIn(alpha);
  ok(text.includes('Ben') && text.includes('darf ansehen') && text.includes('Verwaltende können'), 'Die Vorschau nennt Person und Recht', text);
  await putIn(beta);
  await waitSections(A, [`|${N('Alpha')}|${N('Beta')}`]);

  // Abschnitte anlegen und alles nur mit der Tastatur ordnen
  for (const name of ['Plan', 'Archivgut']) {
    await press(A, 'add-section');
    await until(A, () => document.activeElement?.matches('.modal input[type=text]'));
    await A.keyboard.type(name);
    await A.keyboard.press('Enter');
    await until(A, (n) => [...document.querySelectorAll('.ws-section h3')].some((x) => x.textContent === n), name);
  }
  const sec = Object.fromEntries((await api(A, 'GET', `/api/workspaces/${wid}`)).body.sections.map((s) => [s.name, s.id]));
  const choose = async (id, label) => {
    await press(A, 'board-' + id);
    await A.waitForSelector('.popover [role^=menuitem]');
    for (let i = 0; i < 12; i++) {
      if (await A.evaluate((l) => document.activeElement?.closest('.popover') && document.activeElement.textContent.includes(l), label)) break;
      await A.keyboard.press('ArrowDown');
    }
    ok(await A.evaluate((l) => !!document.activeElement?.closest('.popover') && document.activeElement.textContent.includes(l), label), `Menüeintrag „${label}“ mit Pfeiltasten erreichbar`);
    await A.keyboard.press('Enter');
  };
  await choose(alpha, 'Nach hinten');
  await waitSections(A, [`|${N('Beta')}|${N('Alpha')}`, 'Plan', 'Archivgut']);
  await until(A, (k) => document.activeElement?.dataset.key === k, 'board-' + alpha);
  ok(true, 'Nach dem Ordnen bleibt der Fokus am Board');
  await choose(alpha, 'In „Plan“ verschieben');
  await waitSections(A, [`|${N('Beta')}`, `Plan|${N('Alpha')}`, 'Archivgut']);
  await press(A, 'down-' + sec.Plan);
  await waitSections(A, [`|${N('Beta')}`, 'Archivgut', `Plan|${N('Alpha')}`]);
  ok(await A.$eval(`[data-key="down-${sec.Plan}"]`, (x) => x.disabled) && !(await A.$eval(`[data-key="up-${sec.Plan}"]`, (x) => x.disabled)), 'Der letzte Abschnitt lässt sich nicht weiter nach unten schieben');

  // Ben sieht dasselbe, ordnet aber nichts
  await B.goto(`${BASE}/#arbeitsbereich-${wid}`, { waitUntil: 'load' });
  await B.reload({ waitUntil: 'load' });
  await waitSections(B, [`|${N('Beta')}`, 'Archivgut', `Plan|${N('Alpha')}`]);
  ok(await B.evaluate(() => !document.querySelector('#dash-workspace-view [data-key="add-board"], #dash-workspace-view [data-key^="board-"], #dash-workspace-view [data-key="delete"]')), 'Mit „Ansehen“ fehlen die Knöpfe zum Ändern');

  // Teilen-Dialog nennt den Arbeitsbereich. Herausnehmen schließt das offene Board bei Ben
  await B.goto(`${BASE}/board/${alpha}`, { waitUntil: 'load' });
  await until(B, async () => (await import('/js/core.js')).app.loaded === true);
  ok((await api(B, 'GET', `/api/boards/${alpha}`)).body.role === 'viewer', 'Ben öffnet das Board mit „Ansehen“');
  await A.goto(`${BASE}/board/${alpha}`, { waitUntil: 'load' });
  await until(A, async () => (await import('/js/core.js')).app.loaded === true);
  await A.evaluate(async () => {
    (await import('/js/core.js')).app.emit('openShare');
  });
  await until(A, (t) => document.getElementById('share-workspace')?.innerText.includes(t), N('Raum'));
  await A.evaluate(() => [...document.querySelectorAll('#share-workspace button')].find((x) => x.textContent === 'Herausnehmen').click());
  await waitText(A, 'verliert sofort den Zugriff');
  await topButton(A, 'Herausnehmen');
  await until(A, () => document.getElementById('share-workspace') && !document.getElementById('share-workspace').innerText.includes('Liegt in'));
  // Bens Fenster hat das Board nicht mehr: Es lädt neu und zeigt die Seite ohne Zugriff
  let ended = false;
  for (const end = Date.now() + 20000; !ended && Date.now() < end; await new Promise((r) => setTimeout(r, 200))) {
    ended = await B.evaluate(async (id) => {
      const { app } = await import('/js/core.js');
      return (await fetch('/api/boards/' + id)).status === 403 && !app.loaded && !app.sync?.connected;
    }, alpha).catch(() => false); // mitten im Neuladen
  }
  ok(ended, 'Bens offenes Board endet mit dem Herausnehmen');

  // Ben legt ein eigenes Board hinein, danach kommt ein Team dazu: Die Glocke nennt es und führt in den Arbeitsbereich
  const benRow = (await api(A, 'GET', `/api/workspaces/${wid}`)).body.members.find((m) => m.name === 'Ben');
  await api(A, 'PATCH', `/api/workspaces/${wid}/members/${benRow.id}`, { role: 'editor' });
  await B.goto(BASE + '/', { waitUntil: 'load' });
  const gamma = (await api(B, 'POST', '/api/boards', { name: N('Gamma') })).body.id;
  const { stand } = (await api(B, 'GET', `/api/workspaces/${wid}/boards/${gamma}/preview`)).body;
  ok((await api(B, 'POST', `/api/workspaces/${wid}/boards`, { boardId: gamma, stand })).status === 201, 'Ben legt mit „Bearbeiten“ ein eigenes Board hinein');
  const crew = (await api(A, 'POST', '/api/teams', { name: N('Crew') })).body.id;
  ok((await api(A, 'POST', `/api/workspaces/${wid}/members`, { teamId: crew, role: 'commenter' })).status === 201, 'Ein Team kommt dazu');
  await B.reload({ waitUntil: 'load' });
  await B.waitForSelector('.bell');
  await B.evaluate(() => document.querySelector('.bell').click());
  await until(B, (t) => [...document.querySelectorAll('.notif-item')].some((x) => x.textContent.includes(t)), N('Crew'));
  const notice = await B.evaluate((t) => [...document.querySelectorAll('.notif-item')].find((x) => x.textContent.includes(t)).textContent, N('Crew'));
  ok(notice.includes('Anna hat mehr Zugriff auf deine Boards gegeben') && notice.includes(`Team ${N('Crew')}: Kommentieren`) && notice.includes(N('Raum')), 'Die Glocke nennt Team, Rolle und Arbeitsbereich', notice);
  await B.evaluate((t) => [...document.querySelectorAll('.notif-item')].find((x) => x.textContent.includes(t)).click(), N('Crew'));
  await until(B, (t) => document.getElementById('ws-title')?.textContent === t, N('Raum'));
  ok(true, 'Die Meldung öffnet den Arbeitsbereich');

  // Lässt sich die Seite nicht laden, steht das da, und ein neuer Versuch gelingt
  const C = await person('anna@example.org');
  await C.evaluateOnNewDocument((id) => {
    window.__kaputt = true;
    const real = window.fetch;
    window.fetch = (url, o) => (window.__kaputt && String(url).endsWith('/api/workspaces/' + id) ? Promise.resolve(new Response('{"error":"Gerade nicht erreichbar"}', { status: 500, headers: { 'Content-Type': 'application/json' } })) : real(url, o));
  }, wid);
  await C.goto('about:blank');
  await C.goto(`${BASE}/#arbeitsbereich-${wid}`, { waitUntil: 'load' });
  await C.waitForSelector('#ws-error button');
  ok((await C.$eval('#ws-error', (x) => x.textContent)).includes('Der Arbeitsbereich ließ sich nicht laden.'), 'Fehler beim Laden steht auf der Seite');
  await C.evaluate(() => {
    window.__kaputt = false;
  });
  await until(C, () => {
    const b = document.querySelector('#ws-error button');
    if (b && !b.disabled) b.click();
    return !!document.getElementById('ws-title');
  });
  ok(!(await C.$('#ws-error')), 'Ein neuer Versuch zeigt den Arbeitsbereich');

  // Die Administration findet jeden Arbeitsbereich, auch ohne dort Mitglied zu sein
  const D = await person('admin@test.example', 'Rotkehlchen-Wolke-47');
  await D.goto(`${BASE}/admin#workspaces`, { waitUntil: 'load' });
  await D.waitForSelector(`#admin-workspaces [data-workspace="${wid}"]`);
  const line = await D.$eval(`#admin-workspaces [data-workspace="${wid}"]`, (x) => x.innerText);
  ok(line.includes(N('Raum')) && line.includes('Anna') && (await D.$eval(`#admin-workspaces [data-workspace="${wid}"] a`, (x) => x.getAttribute('href'))) === '/#arbeitsbereich-' + wid, 'Liste der Administration mit Verwaltenden', line);

  // Eine langsame Antwort ersetzt nicht den Bereich, der inzwischen offen ist
  await D.evaluate(() => {
    const real = window.fetch;
    window.fetch = (url, o) => (String(url) === '/api/admin/overview' && !window.vbLate ? new Promise((done) => (window.vbLate = done)).then(() => real(url, o)) : real(url, o));
    location.hash = 'overview';
  });
  await until(D, () => !!window.vbLate);
  await D.evaluate(() => (location.hash = 'boards'));
  await until(D, () => document.querySelector('#admin-main h1')?.textContent === 'Boards');
  await D.evaluate(async () => {
    window.vbLate();
    await (await import('/js/util.js')).api('/api/admin/overview').catch(() => {});
  }).catch(() => {});
  ok(await D.evaluate(() => document.querySelector('#admin-main h1').textContent === 'Boards' && document.querySelector('#admin-nav [aria-current=page]').hash === '#boards'), 'Die Administration bleibt beim gewählten Bereich');

  // Löschen legt das Board in den Papierkorb, und das steht auch da
  const waste = N('Ablage');
  await api(A, 'POST', '/api/boards', { name: waste });
  const search = (p) => p.evaluate((q) => {
    const i = document.querySelector('.admin-search');
    i.value = q;
    i.dispatchEvent(new Event('input'));
  }, waste);
  await search(D);
  await until(D, (t) => document.querySelectorAll('.admin-table tbody tr').length === 1 && document.querySelector('.admin-table tbody tr').textContent.includes(t), waste);
  await D.click('.admin-table tbody .actions button');
  await pickMenu(D, 'In den Papierkorb');
  await until(D, () => /Anna kann es dort wiederherstellen/.test(document.querySelector('.modal')?.textContent || ''));
  await topButton(D, 'In den Papierkorb');
  await until(D, () => /im Papierkorb/.test(document.querySelector('.admin-table tbody tr')?.textContent || ''));
  ok(await D.evaluate((q) => document.querySelector('.admin-search').value === q && document.querySelectorAll('.admin-table tbody tr').length === 1, waste), 'Die Zeile ist gekennzeichnet, die Suche bleibt');
  ok((await api(A, 'GET', '/api/trash')).body.boards.some((x) => x.name === waste), 'Anna findet das Board in ihrem Papierkorb');

  // Löschen: Boards bleiben, die Ansicht kehrt zur Startseite zurück
  await A.goto(`${BASE}/#arbeitsbereich-${wid}`, { waitUntil: 'load' });
  await waitSections(A, [`|${N('Beta')}|${N('Gamma')}`, 'Archivgut', 'Plan']);
  await press(A, 'delete');
  await topButton(A, 'Löschen');
  await until(A, () => !document.getElementById('dash-start').classList.contains('hidden') && document.getElementById('dash-workspace-view').classList.contains('hidden'));
  ok((await api(A, 'GET', `/api/boards/${beta}`)).status === 200 && (await api(B, 'GET', `/api/boards/${beta}`)).status === 403, 'Das Board bleibt, Bens Zugriff endet');

  ok(!errs.length, 'keine Skriptfehler', errs);
  await b.close();
  console.log(f ? f + ' FEHLER' : 'ALLE OK');
})().catch((e) => {
  console.log('ABBRUCH', e);
  process.exit(1);
});
