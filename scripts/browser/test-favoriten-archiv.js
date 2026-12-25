// Favoriten, Schlagwörter des Boards und Archiv: Übersicht, Boardmenü und Lesemodus bei offenen Boards
const { launch, login, boardMenu, pickMenu, BASE } = require('./lib');
const PASSWORD = 'Gewitter-Laterne-83';
let f = 0;
const ok = (c, m, x) => {
  console.log((c ? 'ok  ' : 'FAIL') + ' ' + m + (c || x === undefined ? '' : ' → ' + JSON.stringify(x)));
  if (!c) f++;
};
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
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
// Klickt das erste passende Element mit diesem Text
const clickText = (p, sel, text) => p.evaluate((sel, text) => {
  const el = [...document.querySelectorAll(sel)].find((x) => x.textContent.trim() === text);
  if (!el) throw new Error(`Nicht gefunden: ${sel} „${text}“`);
  el.click();
}, sel, text);
// Board öffnen und warten, bis der Stand geladen ist
const openBoard = async (p, url) => {
  await p.goto(url, { waitUntil: 'load' });
  await p.waitForFunction(async () => (await import('/js/core.js')).app.loaded === true, { timeout: 15000 });
};
const waitText = (p, text, timeout = 8000) => p.waitForFunction((t) => document.body?.innerText.includes(t), { timeout }, text);

(async () => {
  const b = await launch();
  const errs = [];
  const person = async (email) => {
    const ctx = await b.createBrowserContext();
    const page = await ctx.newPage();
    page.on('pageerror', (e) => errs.push(email + ': ' + e.message));
    await login(page, email, PASSWORD);
    return page;
  };
  const A = await person('anna@example.org');
  const B = await person('ben@example.org');
  const stamp = Date.now();
  const name = 'Ablage ' + stamp;
  const other = 'Anderes ' + stamp;
  const id = (await api(A, 'POST', '/api/boards', { name, elements: [{ id: 'n1', type: 'sticky', x: 0, y: 0, w: 160, h: 160, text: 'Notiz', z: 1 }] })).body.id;
  const id2 = (await api(A, 'POST', '/api/boards', { name: other })).body.id;
  await api(A, 'PUT', `/api/boards/${id2}/tags`, { tags: ['Entwurf'] });
  await api(A, 'POST', `/api/boards/${id}/members`, { email: 'ben@example.org', role: 'editor', notify: false });

  const home = async (p) => {
    await p.goto(BASE + '/', { waitUntil: 'networkidle0' });
    await p.waitForSelector('.dash-nav-item');
  };
  const view = async (p, label) => {
    await p.evaluate((l) => {
      const el = [...document.querySelectorAll('.dash-nav-item')].find((x) => x.querySelector('.nav-label')?.textContent === l);
      if (!el) throw new Error('Keine Ansicht: ' + l);
      el.click();
    }, label);
    await p.waitForFunction((l) => document.getElementById('dash-title').textContent === l, { timeout: 8000 }, label);
  };
  const cards = (p) => p.$$eval('#dash-boards .board-card .board-name', (x) => x.map((e) => e.textContent));
  const cardMenu = async (p, title, ...labels) => {
    await p.evaluate((t) => [...document.querySelectorAll('#dash-boards .board-card')].find((c) => c.querySelector('.board-name').textContent === t).querySelector('.icon-btn:not(.board-star)').click(), title);
    await pickMenu(p, ...labels);
  };
  const confirm = (p) => p.evaluate(() => [...document.querySelectorAll('.modal-back')].pop().querySelector('.btn.primary, .btn.danger').click());

  // 1. Favorit mit der Tastatur, nur für einen selbst
  await home(A);
  await view(A, 'Alle Boards');
  await A.focus(`#dash-boards [data-star="${id}"]`);
  await A.keyboard.press('Enter');
  await A.waitForFunction((i) => document.querySelector(`#dash-boards [data-star="${i}"]`)?.getAttribute('aria-pressed') === 'true', { timeout: 8000 }, id);
  ok(A.url() === BASE + '/', 'Der Stern öffnet das Board nicht');
  ok(await A.evaluate((i) => document.activeElement?.dataset.star === i, id), 'Fokus bleibt am Stern');
  await view(A, 'Favoriten');
  ok((await cards(A)).includes(name) && !(await cards(A)).includes(other), 'Ansicht „Favoriten“ zeigt nur das markierte Board', await cards(A));
  ok((await api(B, 'GET', `/api/boards/${id}`)).body.favorite === false, 'Ben erfährt nichts vom Favoriten');

  // 2. Schlagwörter über das Kartenmenü, mit Vorschlag aus den eigenen Boards
  await view(A, 'Alle Boards');
  await cardMenu(A, name, 'Schlagwörter des Boards');
  await A.waitForSelector('#board-tags-input');
  await A.waitForSelector('.modal .tag-chip');
  await A.type('#board-tags-input', 'Vertraulich');
  await A.evaluate(() => [...document.querySelectorAll('.modal .tag-chip')].find((x) => x.textContent.includes('Entwurf')).click());
  ok((await A.$eval('#board-tags-input', (x) => x.value)) === 'Vertraulich, Entwurf', 'Vorschlag übernommen');
  await A.click('.modal button[type=submit]');
  await A.waitForSelector('#dash-tagbar [data-tag="vertraulich"]');
  const pick = (tag) => A.evaluate((t) => document.querySelector(`#dash-tagbar [data-tag="${t}"]`).click(), tag);
  await pick('entwurf');
  let shown = await cards(A);
  ok(shown.includes(name) && shown.includes(other), 'Filter „Entwurf“ zeigt beide Boards', shown);
  await pick('vertraulich');
  shown = await cards(A);
  ok(shown.includes(name) && !shown.includes(other), 'Mehrere Schlagwörter müssen alle passen', shown);
  ok((await A.$eval('#dash-tagbar [data-tag="vertraulich"]', (x) => x.getAttribute('aria-pressed'))) === 'true', 'Gewählter Filter ist auch für Bildschirmleser erkennbar');
  await clickText(A, '#dash-tagbar button', 'Filter aufheben');
  ok((await cards(A)).includes(other), 'Filter aufgehoben');

  // 3. Ben hat das Board offen, Anna archiviert es im Board
  await openBoard(B, `${BASE}/board/${id}`);
  ok(await B.evaluate(async () => !(await import('/js/core.js')).app.viewOnly), 'Ben kann vorher bearbeiten');
  await openBoard(A, `${BASE}/board/${id}`);
  await boardMenu(A, 'Archivieren');
  await A.waitForSelector('.modal-back');
  await confirm(A);
  for (const [p, who] of [[A, 'Anna'], [B, 'Ben']]) {
    await p.waitForSelector('#archive-banner:not(.hidden)', { timeout: 15000 });
    ok(await p.evaluate(async () => (await import('/js/core.js')).app.viewOnly), `${who} ist im Lesemodus`);
  }
  ok(!!(await A.$('#btn-unarchive')) && !(await B.$('#btn-unarchive')), '„Wiederherstellen“ nur für die Besitzerin');
  const refused = await api(A, 'PATCH', `/api/boards/${id}`, { name: 'x' });
  ok(refused.status === 403 && refused.body.code === 'archived', 'Auch die Besitzerin kann nichts ändern', refused);
  await boardMenu(B, 'Schlagwörter des Boards');
  await B.waitForSelector('.modal .board-tag-list');
  ok((await B.$$eval('.modal .board-tag-list li', (x) => x.map((e) => e.textContent))).join() === 'Vertraulich,Entwurf' && !(await B.$('#board-tags-input')), 'Schlagwörter im Archiv nur lesend');

  // 4. Übersicht: nur noch unter „Archiv“
  await home(B);
  await view(B, 'Alle Boards');
  ok(!(await cards(B)).includes(name), 'Archiviertes Board fehlt in „Alle Boards“');
  await view(B, 'Archiv');
  ok((await cards(B)).includes(name), 'Archiviertes Board steht unter „Archiv“');

  // 5. Zurückholen über den Hinweis auf dem Board
  await A.click('#btn-unarchive');
  await A.waitForFunction(async () => {
    const { app } = await import('/js/core.js');
    return app.loaded === true && !app.archived && !app.viewOnly;
  }, { timeout: 15000 });
  ok(!(await A.$('#archive-banner:not(.hidden)')), 'Hinweis ist weg, Anna kann wieder bearbeiten');
  ok((await api(B, 'PATCH', `/api/boards/${id}`, { name: name + ' neu' })).status === 200, 'Ben kann wieder ändern');

  ok(!errs.length, 'keine Skriptfehler', errs);
  await b.close();
  console.log(f ? f + ' FEHLER' : 'ALLE OK');
})().catch((e) => {
  console.log('ABBRUCH', e);
  process.exit(1);
});
