// Vorlagen mit Sprache und Hervorhebung, Vorlagenlink mit einer zweiten Person, Warnung vor fremden Links
const { launch, login, pickMenu, BASE } = require('./lib');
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
  const person = async (email, pw = PASSWORD) => {
    const page = await (await b.createBrowserContext()).newPage();
    page.on('pageerror', (e) => errs.push(email + ': ' + e.message));
    await login(page, email, pw);
    return page;
  };
  const admin = await person(process.env.ADMIN_EMAIL || 'admin@test.example', process.env.ADMIN_PASSWORD || 'Rotkehlchen-Wolke-47');
  const A = await person('anna@example.org');
  const B = await person('ben@example.org');
  const stamp = Date.now(), name = 'Quelle ' + stamp;
  const set = (body) => api(admin, 'PUT', '/api/admin/settings', body);
  const made = [];
  try {
    // 1. Vorlagen: Sprache, Schlagwörter, Hervorheben
    const elements = [{ id: 't1', type: 'sticky', x: 0, y: 0, w: 160, h: 160, text: 'Idee', z: 1 }];
    const org = (await api(admin, 'POST', '/api/templates', { name: 'Zentrale ' + stamp, elements, org: true, lang: 'es', tags: ['Klausur'] })).body.id;
    const own = (await api(admin, 'POST', '/api/templates', { name: 'Weitere ' + stamp, elements, org: true, lang: 'de' })).body.id;
    made.push(org, own);
    const gallery = async (p) => {
      await p.goto(BASE + '/', { waitUntil: 'networkidle0' });
      await p.waitForSelector('.dash-new');
      await p.click('.dash-new');
      await pickMenu(p, 'Alle Vorlagen');
      await p.waitForSelector('.modal .tpl-grid');
      await waitText(p, 'Zentrale ' + stamp);
    };
    const names = (p) => p.$$eval('.modal .tpl-grid .tpl-name', (x) => x.map((e) => e.textContent));
    const detail = async (p, t) => {
      await p.evaluate((n) => [...document.querySelectorAll('.modal .tpl-card-wrap')].find((x) => x.querySelector('.tpl-name').textContent.includes(n)).querySelector('.tpl-more').click(), t);
      await p.waitForSelector('#tpl-detail');
    };
    await gallery(admin);
    await detail(admin, 'Zentrale ' + stamp);
    await admin.click('#tpl-edit');
    await admin.waitForSelector('#template-featured');
    await admin.click('#template-featured');
    await topButton(admin, 'Speichern');
    await admin.waitForSelector('.modal .tpl-badge');
    await gallery(B);
    await B.waitForSelector('.modal .tpl-badge');
    ok((await names(B)).findIndex((n) => n.includes('Zentrale ' + stamp)) === 1, 'Hervorgehobene steht bei Ben gleich nach dem leeren Board', (await names(B)).slice(0, 3));
    await B.select('.modal .tpl-lang', 'es');
    const spanish = await names(B);
    ok(spanish.some((n) => n.includes('Zentrale ' + stamp)) && !spanish.some((n) => n.includes('Weitere ' + stamp)), 'Sprachfilter', spanish);
    await detail(B, 'Zentrale ' + stamp);
    ok(!(await B.$('#tpl-edit')) && /Klausur/.test(await B.$eval('#tpl-detail', (x) => x.textContent)), 'Ben sieht Vorschau und Schlagwörter, ändern kann er nichts');

    // 2. Vorlagenlink: abgeschaltet fehlt der Abschnitt, eingeschaltet legt Ben sich eine Kopie an
    const id = (await api(A, 'POST', '/api/boards', { name, elements: [
      { id: 'n1', type: 'sticky', x: 0, y: 0, w: 160, h: 160, text: 'Für alle', z: 1 },
    ] })).body.id;
    await openBoard(A, `${BASE}/board/${id}`);
    await A.evaluate(async () => {
      const c = await import('/js/core.js');
      c.app.sync.op({ op: 'comment', action: 'add', id: 'c1', x: 300, y: 0, text: 'Nur unter uns' });
      c.app.sync.op({ op: 'privateMode', active: true });
    });
    await A.waitForFunction(async () => (await import('/js/core.js')).app.session.privateMode?.active === true, { timeout: 15000 });
    await A.evaluate(async () => {
      const c = await import('/js/core.js');
      c.act(() => c.setEl({ id: 'p1', type: 'sticky', x: 600, y: 0, w: 160, h: 160, text: 'Mein Geheimnis', z: 3 }));
    });
    await A.waitForFunction(async () => (await import('/js/core.js')).app.sync.saveState().state === 'saved', { timeout: 15000 });
    await openBoard(A, `${BASE}/board/${id}?neu=0#share`);
    const before = await A.evaluate(async () => [...(await import('/js/core.js')).app.els.values()].map((e) => ({ text: e.text, priv: !!e.priv })));
    ok(before.length === 3 && before.some((e) => e.priv && e.text === 'Mein Geheimnis'), 'Auf dem Original stehen auch ein Kommentar und eine private Notiz', before);
    await A.waitForSelector('.modal .copy-row');
    ok((await api(A, 'POST', `/api/boards/${id}/template-links`, {})).status === 403 && !(await A.$('#template-links')), 'Von Haus aus gibt es keine Vorlagenlinks');
    ok((await set({ collab: { templateLinks: true } })).status === 200, 'Vorlagenlinks eingeschaltet');
    await openBoard(A, `${BASE}/board/${id}?neu=1#share`);
    await A.waitForSelector('#template-links form');
    await topButton(A, 'Vorlagenlink erstellen');
    await A.waitForSelector('#template-links .copy-row input');
    const link = await A.$eval('#template-links .copy-row input', (x) => x.value);
    ok(/\/use#[\w-]{32}$/.test(link), 'Der Link erscheint einmal, die Kennung steht hinter #');
    // Eine Störung kostet den Link nicht, gleich an welcher der beiden Anfragen
    await B.setRequestInterception(true);
    let down = '/api/auth/me';
    const fail = (r) => (r.url().endsWith(down) ? r.respond({ status: 503, contentType: 'application/json', body: '{"error":"gestört"}' }) : r.continue());
    B.on('request', fail);
    const again = () => B.waitForFunction(() => [...document.querySelectorAll('button')].some((x) => x.textContent === 'Erneut versuchen') && document.body?.innerText.includes('gestört'), { timeout: 15000 });
    const retry = () => B.evaluate(() => [...document.querySelectorAll('button')].find((x) => x.textContent === 'Erneut versuchen').click());
    await B.goto(link, { waitUntil: 'load' });
    await again();
    down = '/api/template-links/info';
    await Promise.all([B.waitForNavigation({ waitUntil: 'load' }), retry()]);
    await again();
    B.off('request', fail);
    await B.setRequestInterception(false);
    await Promise.all([B.waitForNavigation({ waitUntil: 'load' }), retry()]);
    await B.waitForSelector('#use-ok');
    const page = await B.evaluate(() => document.body.innerText);
    ok(page.includes(name) && page.includes('Anna') && !B.url().includes('#'), 'Ben sieht, worum es geht; die Kennung verschwindet aus der Adresse', B.url());
    ok(!(await api(B, 'GET', '/api/boards')).body.owned.some((x) => x.name === name), 'Vor der Bestätigung entsteht nichts');
    await B.click('#use-ok');
    await B.waitForFunction(() => location.pathname.startsWith('/board/'), { timeout: 15000 });
    await B.waitForFunction(async () => (await import('/js/core.js')).app.loaded === true, { timeout: 15000 });
    const copy = await B.evaluate(async () => {
      const { app } = await import('/js/core.js');
      return { id: app.boardId, texts: [...app.els.values()].map((e) => e.text) };
    });
    ok(copy.id !== id && copy.texts.join() === 'Für alle', 'Die Kopie enthält nur, was alle sehen, ohne Kommentare', copy);
    ok((await api(B, 'GET', '/api/boards/' + id)).status === 403, 'Zugriff auf das Original hat Ben nicht');
    await openBoard(A, `${BASE}/board/${id}?neu=2#share`);
    await A.waitForSelector('#template-links [data-link]');
    const row = await A.$eval('#template-links [data-link]', (x) => x.innerText);
    ok(/1 von 100 Kopien/.test(row) && !row.includes('Ben'), 'Anna sieht die Zahl der Kopien, nicht von wem', row);
    await A.click('#template-links [data-link] button');
    await waitText(A, 'Vorlagenlink widerrufen');
    await topButton(A, 'Widerrufen');
    await A.waitForFunction(() => !document.querySelector('#template-links [data-link]'), { timeout: 10000 });
    await B.goto(link, { waitUntil: 'load' });
    await waitText(B, 'Vorlage nicht verfügbar');
    ok(!(await B.$('#use-ok')), 'Widerrufen: keine Kopie mehr');

    // 3. Warnung vor fremden Links, auch bei einem Namen, der nur aussieht wie ein bekannter
    const lid = (await api(A, 'POST', '/api/boards', { name: 'Links ' + stamp, elements: [
      { id: 'l1', type: 'sticky', x: 0, y: 0, w: 200, h: 200, text: 'example.org', link: 'https://ex\u0430mple.org/hilfe', z: 1 },
    ] })).body.id;
    const visit = async (p) => {
      await openBoard(p, `${BASE}/board/${lid}`);
      await p.evaluate(async () => {
        window.opened = [];
        window.open = (u) => {
          window.opened.push(u);
          return null;
        };
        await (await import('/js/util.js')).designReady;
        (await import('/js/core.js')).fitTo({ x: 0, y: 0, w: 200, h: 200 }, { pad: 200, maxZ: 1, animate: false });
      });
      await p.waitForSelector('.link-badge');
    };
    // Erst klicken, wenn die Ansicht steht
    const click = async (p) => {
      await p.bringToFront();
      let last = null;
      for (let i = 0; i < 50; i++) {
        const at = await p.$eval('.link-badge', (x) => {
          const r = x.getBoundingClientRect();
          return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
        });
        if (last && at.x === last.x && at.y === last.y) break;
        last = at;
        await new Promise((r) => setTimeout(r, 100));
      }
      await p.mouse.click(last.x, last.y);
    };
    const opened = (p) => p.evaluate(() => window.opened);
    await visit(A);
    await click(A);
    await A.waitForFunction(() => window.opened.length === 1, { timeout: 10000 });
    ok(!(await A.$('#link-warning')), 'Ohne Vorgabe öffnet sich die Seite wie bisher');
    ok((await set({ security: { linkWarning: 'ask' } })).status === 200, 'Warnung eingeschaltet');
    await visit(A);
    await click(A);
    await A.waitForSelector('#link-warning');
    const host = await A.$eval('.link-host', (x) => x.textContent);
    ok(host.startsWith('xn--') && !(await opened(A)).length, 'Der Hinweis zeigt den echten Namen, geöffnet ist noch nichts', host);
    ok((await A.$$('#link-warning .hint.warn')).length === 1, 'Auf die Verwechslungsgefahr weist er hin');
    await A.click('#link-trust');
    await A.click('#link-go');
    ok((await opened(A)).length === 1 && (await opened(A))[0].includes(host), 'Nach der Bestätigung öffnet sich genau diese Seite', await opened(A));
    await noModal(A);
    await click(A);
    await A.waitForFunction(() => window.opened.length === 2, { timeout: 10000 });
    ok(!(await A.$('#link-warning')), 'Für diese Seite fragt der Browser nicht mehr');
    await set({ security: { linkWarning: 'always' } });
    await visit(A);
    await click(A);
    await A.waitForSelector('#link-warning');
    ok(!(await A.$('#link-trust')) && !(await opened(A)).length, 'Erzwungen: Die Ausnahme gilt nicht mehr');
  } finally {
    // Die Datenbank teilt sich dieser Test mit den nächsten
    await set({ collab: { templateLinks: false }, security: { linkWarning: 'off' } }).catch(() => {});
    for (const t of made) await api(admin, 'DELETE', '/api/templates/' + t).catch(() => {});
  }
  ok(!errs.length, 'keine Skriptfehler', errs);
  await b.close();
  console.log(f ? f + ' FEHLER' : 'ALLE OK');
})().catch((e) => {
  console.log('ABBRUCH', e);
  process.exit(1);
});
