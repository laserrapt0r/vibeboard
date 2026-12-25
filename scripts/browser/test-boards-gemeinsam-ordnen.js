// Übersicht: mehrere Boards gemeinsam ordnen, Liste, Sortierung, Beschreibung und Status, QR-Code, Mitglieder gesammelt, Ordner duplizieren
const { launch, login, pickMenu, boardMenu, ctxMore, BASE } = require('./lib');
const PASSWORD = 'Gewitter-Laterne-83';
let f = 0;
const ok = (c, m, x) => {
  console.log((c ? 'ok  ' : 'FAIL') + ' ' + m + (c || x === undefined ? '' : ' → ' + JSON.stringify(x)));
  if (!c) f++;
};
const api = (p, m, u, b) =>
  p.evaluate(
    async (m, u, b) => {
      const r = await fetch(u, { method: m, headers: { 'Content-Type': 'application/json', 'X-Vibeboard': '1' }, body: b ? JSON.stringify(b) : undefined });
      let j = null;
      try {
        j = await r.json();
      } catch {}
      return { status: r.status, body: j };
    },
    m,
    u,
    b,
  );
const openBoard = async (p, url) => {
  await p.goto(url, { waitUntil: 'load' });
  await p.waitForFunction(async () => (await import('/js/core.js')).app.loaded === true, { timeout: 15000 });
};
// Wartet, bis der Text irgendwo steht. Kommt er nicht, schlägt der Test an dieser Stelle fehl
const waitText = (p, text, timeout = 10000) => p.waitForFunction((t) => document.body?.innerText.includes(t), { timeout }, text);
// Knopf im obersten Dialog
const topButton = async (p, text) => {
  await p.waitForFunction((t) => [...([...document.querySelectorAll('.modal-back')].pop()?.querySelectorAll('button') || [])].some((b) => b.textContent.trim() === t && !b.disabled), { timeout: 10000 }, text);
  await p.evaluate((t) => [...[...document.querySelectorAll('.modal-back')].pop().querySelectorAll('button')].find((b) => b.textContent.trim() === t).click(), text);
};
const noModal = (p) => p.waitForFunction(() => !document.querySelector('.modal-back'), { timeout: 10000 });

(async () => {
  const b = await launch();
  const errs = [];
  const person = async (email) => {
    const page = await (await b.createBrowserContext()).newPage();
    page.on('pageerror', (e) => errs.push(email + ': ' + e.message));
    await login(page, email, PASSWORD);
    return page;
  };
  const A = await person('anna@example.org');
  const B = await person('ben@example.org');
  const stamp = Date.now(), N = (n) => `${n} ${stamp}`;
  const make = async (p, n, more = {}) => (await api(p, 'POST', '/api/boards', { name: N(n), elements: [{ id: 'n1', type: 'sticky', x: 0, y: 0, w: 160, h: 160, text: 'Notiz ' + n, z: 1 }], ...more })).body.id;
  const alpha = await make(A, 'Alpha', { elements: [{ id: 'fr1', type: 'frame', x: 0, y: 0, w: 800, h: 450, title: 'Einstieg', z: 0 }] });
  const beta = await make(A, 'Beta');
  const gamma = await make(B, 'Gamma');
  await api(B, 'POST', `/api/boards/${gamma}/members`, { email: 'anna@example.org', role: 'viewer', notify: false });
  await api(A, 'POST', `/api/boards/${alpha}/members`, { email: 'ben@example.org', role: 'editor', notify: false });

  const home = async (p) => {
    await p.goto(BASE + '/', { waitUntil: 'networkidle0' });
    await p.waitForSelector('.dash-nav-item');
  };
  const view = async (p, label) => {
    await p.waitForFunction((l) => [...document.querySelectorAll('.dash-nav-item .nav-label')].some((x) => x.textContent === l), { timeout: 10000 }, label);
    await p.evaluate((l) => [...document.querySelectorAll('.dash-nav-item')].find((x) => x.querySelector('.nav-label')?.textContent === l).click(), label);
    await p.waitForFunction((l) => document.getElementById('dash-title').textContent.includes(l), { timeout: 10000 }, label);
  };
  // Nur die Boards dieses Laufs, in der gezeigten Reihenfolge
  const cards = (p) => p.$$eval('#dash-boards .board-card .board-name', (x, s) => x.map((e) => e.textContent).filter((t) => t.includes(s)).map((t) => t.replace(' ' + s, '')), String(stamp));
  const until = (p, fn, ...a) => p.waitForFunction(fn, { timeout: 10000 }, ...a);
  const pick = async (p, ...ids) => {
    for (const id of ids) {
      await p.waitForSelector(`#dash-boards [data-pick="${id}"]`);
      await p.evaluate((i) => document.querySelector(`#dash-boards [data-pick="${i}"]`).click(), id);
      await until(p, (i) => document.querySelector(`#dash-boards [data-pick="${i}"]`)?.checked, id);
    }
  };
  const bulk = async (p, key) => {
    await until(p, (k) => document.querySelector(`[data-bulk="${k}"]`)?.disabled === false, key);
    await p.evaluate((k) => document.querySelector(`[data-bulk="${k}"]`).click(), key);
  };

  // 1. Sammelaktion: Gamma gehört Ben, Anna darf dort nur ansehen
  await home(A);
  await view(A, 'Alle Boards');
  await A.click('#dash-select');
  await pick(A, alpha, beta, gamma);
  ok(A.url() === BASE + '/', 'Auswählen öffnet kein Board');
  await bulk(A, 'tags');
  await A.waitForSelector('#bulk-tags-add');
  await A.type('#bulk-tags-add', 'Quartal, Team');
  await topButton(A, 'Speichern');
  await A.waitForSelector('#bulk-refused');
  const refused = await A.$eval('#bulk-refused', (x) => x.innerText);
  ok(refused.includes(N('Gamma')) && !refused.includes(N('Alpha')), 'Der Dialog nennt nur das Board ohne Recht', refused);
  const tagsOf = async (p, id) => (await api(p, 'GET', '/api/boards/' + id)).body.tags;
  ok(!(await tagsOf(A, alpha)).length && !(await tagsOf(A, beta)).length, 'Bis zur Entscheidung ist nichts geändert');
  await A.click('#bulk-rest');
  await until(A, (i) => document.querySelector(`#dash-boards [data-pick="${i}"]`)?.closest('.board-card').textContent.includes('Quartal'), beta);
  ok((await tagsOf(A, alpha)).join() === 'Quartal,Team' && (await tagsOf(A, beta)).join() === 'Quartal,Team', 'Mit den übrigen Boards ging es weiter');
  ok(!(await A.$('#bulk-refused')), 'Die bestätigte Ablehnung erscheint nicht noch einmal');
  ok(!(await tagsOf(B, gamma)).length, 'Bens Board blieb unverändert');

  // Team zuordnen: Nichts ist vorausgewählt, und vor dem Bestätigen steht da, wer Zugriff bekommt oder verliert
  const team = N('Runde'), teamId = (await api(A, 'POST', '/api/teams', { name: team })).body.id;
  const teamDialog = async (value) => {
    await home(A);
    await view(A, 'Alle Boards');
    await A.click('#dash-select');
    await pick(A, alpha, beta);
    await bulk(A, 'team');
    await A.waitForSelector('#bulk-team');
    const first = await A.evaluate(() => [document.querySelector('#bulk-team').value, document.querySelector('#bulk-team-role').value, document.querySelector('#bulk-team-effect').innerText]);
    ok(first.every((x) => x === ''), 'Team-Dialog: nichts vorausgewählt', first);
    await A.select('#bulk-team', value);
    return A.$eval('#bulk-team-effect', (x) => x.innerText);
  };
  const teamOf = async (id) => (await api(A, 'GET', '/api/boards')).body.owned.find((x) => x.id === id)?.team;
  const waitTeams = (want) => until(A, async (ids, w) => {
    const l = (await (await fetch('/api/boards')).json()).owned;
    return ids.every((i) => (l.find((x) => x.id === i)?.team?.id || null) === w);
  }, [alpha, beta], want);
  ok((await teamDialog(teamId)).includes(team), 'Der Dialog nennt das Team, das Zugriff bekommt');
  await topButton(A, 'Zuordnen');
  ok(!!(await A.$('#bulk-team')) && !(await teamOf(alpha)), 'Ohne gewählte Rolle bekommt kein neues Team Zugriff');
  await A.select('#bulk-team-role', 'viewer');
  await topButton(A, 'Zuordnen');
  await waitTeams(teamId);
  ok((await teamOf(beta)).role === 'viewer', 'Beide Boards gehören dem Team mit der gewählten Rolle');
  ok((await teamDialog('-')).includes(team), 'Vor dem Entfernen steht da, wer den Zugriff verliert');
  await topButton(A, 'Zuordnung entfernen');
  await waitTeams(null);
  ok(true, 'Zuordnung entfernt');

  // 2. In einen Ordner legen und den Ordner duplizieren
  const folder = N('Ablage');
  await api(A, 'POST', '/api/folders', { name: folder });
  await home(A);
  await view(A, 'Alle Boards');
  await A.click('#dash-select');
  await pick(A, alpha, beta);
  await bulk(A, 'folder');
  await pickMenu(A, folder);
  await waitText(A, `In „${folder}“ verschoben`);
  await view(A, folder);
  ok((await cards(A)).sort().join() === 'Alpha,Beta', 'Beide Boards liegen im Ordner', await cards(A));
  await A.evaluate(() => [...document.querySelectorAll('#dash-view-actions button')].find((x) => x.textContent.trim() === 'Ordner').click());
  await pickMenu(A, 'Ordner mit Boards duplizieren');
  await until(A, (t) => document.getElementById('dash-title').textContent.includes(t), folder + ' (Kopie)');
  await until(A, () => document.querySelectorAll('#dash-boards .board-card').length === 2);
  const list = (await api(A, 'GET', '/api/boards')).body;
  const copies = list.owned.filter((x) => x.name.includes(String(stamp)) && ![alpha, beta].includes(x.id));
  ok(copies.length === 2 && copies.every((x) => x.folders.length === 1), 'Die Kopien gehören Anna und liegen im neuen Ordner', copies);
  const seen = (await api(B, 'GET', '/api/boards')).body.shared;
  ok(seen.some((x) => x.id === alpha) && !seen.some((x) => copies.some((c) => c.id === x.id)), 'Ben, Mitglied des Originals, sieht die Kopie nicht');

  // 3. Archivieren und in den Papierkorb; das Auswählen ist noch eingeschaltet
  await pick(A, ...copies.map((x) => x.id));
  await bulk(A, 'archive');
  await topButton(A, 'Archivieren');
  await until(A, () => !document.querySelector('#dash-boards .board-card'));
  await view(A, 'Archiv');
  await pick(A, ...copies.map((x) => x.id));
  ok(!(await A.$('[data-bulk="tags"]')) && !(await A.$('[data-bulk="team"]')), 'Im Archiv nur, was dort geht');
  await bulk(A, 'trash');
  await topButton(A, 'In den Papierkorb');
  await until(A, (ids) => !ids.some((i) => document.querySelector(`#dash-boards [data-pick="${i}"]`)), copies.map((x) => x.id));
  const trash = (await api(A, 'GET', '/api/trash')).body.boards.map((x) => x.id);
  ok(copies.every((x) => trash.includes(x.id)), 'Beide Kopien liegen im Papierkorb');

  // 4. Liste und Sortierung bleiben am Konto
  await home(A);
  await view(A, 'Alle Boards');
  await A.click('[data-layout="list"]');
  await A.waitForSelector('#dash-boards.list');
  await A.select('#dash-sort', 'name');
  await until(A, (s) => {
    const n = [...document.querySelectorAll('#dash-boards .board-name')].map((x) => x.textContent).filter((t) => t.includes(s));
    return n.length === 3 && n[0].startsWith('Alpha') && n[2].startsWith('Gamma');
  }, String(stamp));
  await until(A, async () => {
    const p = (await (await fetch('/api/boards')).json()).prefs;
    return p.layout === 'list' && p.sort === 'name';
  });
  await home(A);
  await A.waitForSelector('#dash-boards.list');
  ok((await A.$eval('#dash-sort', (x) => x.value)) === 'name', 'Ansicht und Sortierung bleiben nach dem Neuladen');
  ok((await api(B, 'GET', '/api/boards')).body.prefs.layout === 'cards', 'Bens Ansicht ist davon unberührt');

  // 5. Beschreibung und Status im Board, Ben hat es offen
  await openBoard(B, `${BASE}/board/${alpha}`);
  await openBoard(A, `${BASE}/board/${alpha}`);
  await boardMenu(A, 'Beschreibung und Status');
  await A.waitForSelector('#board-info-text');
  await A.type('#board-info-text', 'Plan für das Quartal');
  await A.type('#board-info-icon', '🚀');
  await A.select('#board-info-status', 'review');
  await topButton(A, 'Speichern');
  await noModal(A);
  await until(B, async () => {
    const m = (await import('/js/core.js')).app.boardMeta;
    return m.status === 'review' && m.icon === '🚀' && m.description === 'Plan für das Quartal';
  });
  ok(true, 'Ben sieht Beschreibung, Symbol und Status sofort');
  // Die JSON-Datei vom Board enthält dieselben Angaben wie der Download aus der Übersicht
  await until(A, async () => (await import('/js/core.js')).app.boardMeta.icon === '🚀');
  await A.evaluate(() => {
    const real = URL.createObjectURL.bind(URL);
    URL.createObjectURL = (x) => {
      if (x.type === 'application/json') x.text().then((t) => (window.exported = JSON.parse(t)));
      return real(x);
    };
  });
  await boardMenu(A, 'Exportieren', 'Als JSON-Datei');
  await until(A, () => window.exported);
  const file = await A.evaluate(() => window.exported);
  ok(file.description === 'Plan für das Quartal' && file.icon === '🚀' && !('status' in file), 'Export vom Board mit Beschreibung und Symbol', [file.description, file.icon]);
  const empty = await make(A, 'Leer', { elements: [] });
  await openBoard(A, `${BASE}/board/${empty}`);
  await A.evaluate(async (d) => (await import('/js/core.js')).app.emit('importFile', new File([JSON.stringify(d)], 'sicherung.vibeboard.json', { type: 'application/json' })), file);
  await until(A, async (i) => (await (await fetch('/api/boards/' + i)).json()).description === 'Plan für das Quartal', empty);
  ok(true, 'Ein Import auf ein leeres Board übernimmt die Angaben');
  await until(A, async () => {
    const { app } = await import('/js/core.js');
    return app.els.size && app.sync.connected && !app.sync.unsaved;
  });
  await openBoard(A, `${BASE}/board/${alpha}`);
  await api(A, 'DELETE', '/api/boards/' + empty); // erst jetzt: Auf dem offenen Board hielte die Meldung dazu die Seite an
  await home(B);
  await view(B, 'Alle Boards');
  await B.waitForSelector('#dash-status:not(.hidden)');
  await B.select('#dash-status', 'review');
  ok((await cards(B)).join() === '🚀 Alpha', 'Bens Übersicht filtert nach Status', await cards(B));
  await B.select('#dash-status', 'approved');
  ok(!(await cards(B)).length, 'Ein anderer Status blendet das Board aus', await cards(B));

  // 6. Status am Frame
  await openBoard(B, `${BASE}/board/${alpha}`);
  await A.evaluate(async () => {
    const c = await import('/js/core.js');
    c.fitAll(false);
    c.setSelection(['fr1']);
  });
  await A.waitForSelector('#ctxbar [data-more]');
  await ctxMore(A, 'Status …', 'Freigegeben');
  await until(B, () => document.querySelector('.frame-stage[data-stage="approved"]')?.textContent.includes('Freigegeben'));
  ok(true, 'Ben sieht das Etikett am Frame');

  // 7. QR-Code und Mitglieder gesammelt
  for (const who of ['cleo', 'dora']) await api(A, 'POST', `/api/boards/${alpha}/members`, { email: who + '@example.org', role: 'viewer', notify: false });
  await openBoard(A, `${BASE}/board/${alpha}?neu=1#share`);
  await A.waitForSelector('.modal [data-qr]');
  const shown = await A.$eval('.modal .copy-row input', (x) => x.value);
  await A.$eval('.modal [data-qr]', (x) => x.click()); // nicht mit der Maus: Der Dialog lädt noch nach und verschiebt sich
  await A.waitForSelector('#qr-code svg');
  ok(shown.endsWith('/board/' + alpha) && (await A.$eval('#qr-code', (x) => x.dataset.url)) === shown, 'Der QR-Code steht für den gezeigten Link', shown);
  await A.evaluate(() => [...document.querySelectorAll('.modal-back')].pop().querySelector('.modal-head .icon-btn').click());
  const members = async () => Object.fromEntries((await api(A, 'GET', `/api/boards/${alpha}/members`)).body.members.map((m) => [m.displayName, m]));
  const m = await members();
  const choose = async (...names) => {
    for (const n of names) {
      await A.waitForSelector(`.member-pick[data-member="${m[n].id}"]`);
      await A.evaluate((i) => {
        const x = document.querySelector(`.member-pick[data-member="${i}"]`);
        if (!x.checked) x.click();
      }, m[n].id);
    }
  };
  await choose('Cleo', 'Dora');
  await A.select('#member-bar select', 'commenter');
  await waitText(A, 'Rollen geändert');
  let now = await members();
  ok(now.Cleo.role === 'commenter' && now.Dora.role === 'commenter' && now.Ben.role === 'editor', 'Beide kommentieren, Ben bleibt Bearbeiter', now);
  await until(A, () => document.querySelector('#member-bar select')?.disabled === true); // Liste ist neu aufgebaut
  await choose('Cleo', 'Dora');
  await until(A, () => document.querySelector('#member-bar .btn.danger')?.disabled === false);
  await A.click('#member-bar .btn.danger');
  await waitText(A, 'verlieren den Zugriff');
  await topButton(A, 'Entfernen');
  await waitText(A, 'Mitglieder entfernt');
  now = await members();
  ok(!now.Cleo && !now.Dora && !!now.Ben, 'Beide sind entfernt, Ben nicht', Object.keys(now));

  await api(A, 'PUT', '/api/me/dashboard', { layout: 'cards', sort: 'updated' });
  ok(!errs.length, 'keine Skriptfehler', errs);
  await b.close();
  console.log(f ? f + ' FEHLER' : 'ALLE OK');
})().catch((e) => {
  console.log('ABBRUCH', e);
  process.exit(1);
});
