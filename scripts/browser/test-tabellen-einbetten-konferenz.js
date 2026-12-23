// Feldtypen in Tabellen, Einbetten in fremde Seiten und Konferenz zum Board: zwei Personen, einmal mit Live-Stream, einmal im Rückfall-Transport
const { launch, BASE } = require('./lib');
let f = 0;
const ok = (c, m, x) => {
  console.log((c ? 'ok  ' : 'FAIL') + ' ' + m + (c || x === undefined ? '' : ' → ' + JSON.stringify(x).slice(0, 260)));
  if (!c) f++;
};
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const api = (p, m, u, b) => p.evaluate(async (m, u, b) => {
  const r = await fetch(u, { method: m, headers: { 'Content-Type': 'application/json', 'X-Vibeboard': '1' }, body: b ? JSON.stringify(b) : undefined });
  return { status: r.status, body: await r.json().catch(() => null) };
}, m, u, b);
const login = async (p, e, pw) => {
  await p.goto(BASE + '/login', { waitUntil: 'networkidle0' });
  const r = await api(p, 'POST', '/api/auth/login', { login: e, password: pw });
  if (r.status >= 300) throw new Error('login ' + e);
};
const core = (p, fn, ...a) => p.evaluate(`import('/js/core.js').then((c) => (${fn.toString()})(c, ...${JSON.stringify(a)}))`);
const poll = async (m, get) => {
  const end = Date.now() + 15000;
  let v;
  do {
    v = await get().catch((e) => ({ fehler: e.message }));
    if (v === true) return ok(true, m);
    await wait(100);
  } while (Date.now() < end);
  ok(false, m, v);
};
const until = (p, m, fn, ...a) => poll(m, () => core(p, fn, ...a));
const click = (p, sel, text = '') => core(p, (c, sel, text) => {
  const n = [...document.querySelectorAll(sel)].filter((x) => x.textContent.includes(text)).pop();
  if (!n) throw new Error('fehlt: ' + sel + ' ' + text);
  n.click();
}, sel, text);
const fill = (p, sel, value) => core(p, (c, sel, value) => {
  const n = [...document.querySelectorAll(sel)].pop();
  n.value = value;
  n.dispatchEvent(new Event('input', { bubbles: true }));
  n.dispatchEvent(new Event('change', { bubbles: true }));
}, sel, value);
const openColumn = (p, c) => p.evaluate(`import('/js/table-columns.js').then((m) => m.openColumn('t1', ${c}))`);

(async () => {
  // Die einbettenden Seiten gibt es nur in diesem Test. Ohne die Schalter sperrte Chrome ihnen vorab den Weg zum Server auf diesem Rechner.
  const b = await launch(['--disable-features=LocalNetworkAccessChecks,BlockInsecurePrivateNetworkRequests,PrivateNetworkAccessForNavigations']);
  const errs = [];
  const A = await b.newPage();
  await login(A, 'admin@test.example', 'Rotkehlchen-Wolke-47');
  const B = await (await b.createBrowserContext()).newPage();
  await login(B, 'ben@example.org', 'Gewitter-Laterne-83');
  A.on('pageerror', (e) => errs.push('A ' + e.message));
  B.on('pageerror', (e) => errs.push('B ' + e.message));
  await api(A, 'PUT', '/api/admin/settings', { collab: { boardEmbeds: true, boardEmbedSites: 'intranet.example.org', conference: true, conferenceServer: 'https://treffen.example.org' } });

  for (const transport of ['', '?transport=poll']) {
    console.log('=== ' + (transport ? 'Rückfall-Transport' : 'Live-Stream'));
    const id = (await api(A, 'POST', '/api/boards', { name: 'Zahlen und Rahmen', elements: [
      { id: 't1', type: 'table', x: 40, y: 40, w: 600, h: 200, rows: 4, cols: 3, header: true, cells: [['Posten', 'Betrag', 'Stand'], ['Miete', '1200', 'offen'], ['Strom', '80,5', 'fertig'], ['Rest', 'unklar', 'offen']], styles: [], z: 1 },
      { id: 'f1', type: 'frame', x: 0, y: 0, w: 700, h: 300, title: 'Übersicht', z: 0 },
      { id: 'n1', type: 'sticky', x: 1200, y: 40, w: 150, h: 150, text: 'Nicht im Rahmen', z: 2 },
    ] })).body.id;
    await api(A, 'POST', `/api/boards/${id}/members`, { email: 'ben@example.org', role: 'editor' });
    for (const p of [A, B]) {
      await p.bringToFront();
      await p.goto(BASE + '/board/' + id + transport, { waitUntil: 'load' });
      await until(p, 'Board geladen', (c) => c.app.els.size === 3 && !!c.app.sync?.connected);
      await core(p, (c) => c.fitAll(false));
    }
    const text = (p) => core(p, () => document.querySelector('g[data-id="t1"]').textContent.replace(/\s/g, ' '));

    /* ---- Feldtypen ---- */
    await A.bringToFront();
    await openColumn(A, 1);
    await fill(A, '#col-type', 'currency');
    await until(A, 'Dialog nennt die unpassende Zelle', () => document.querySelector('.table-column').textContent.includes('Eine Zelle passt nicht'));
    await click(A, '.table-column .btn', 'Bedingung hinzufügen');
    await fill(A, '.table-column [aria-label="Vergleichswert"]', '1000');
    await click(A, '.table-column .btn.primary', 'Speichern');
    for (const [p, n] of [[A, 'erste'], [B, 'zweite']]) await until(p, `${n} Person sieht Beträge in Euro`, () => /1\.200,00 €/.test(document.querySelector('g[data-id="t1"]').textContent.replace(/\s/g, ' ')));
    ok((await text(B)).includes('unklar') && (await core(B, (c) => c.getEl('t1').cells[1][1])) === '1200', 'der Inhalt bleibt, wie er getippt wurde');
    await openColumn(A, 2);
    await fill(A, '#col-type', 'select');
    ok((await core(A, () => [...document.querySelectorAll('.table-column [aria-label="Auswahlwert"]')].map((x) => x.value))).join() === 'offen,fertig', 'Auswahlwerte aus der Spalte vorgeschlagen');
    // Gleichzeitig fügt die zweite Person links eine Spalte ein: Der Typ landet trotzdem an seiner Spalte
    await core(B, (c) => c.act(() => c.tableStruct(c.getEl('t1'), { action: 'insertCols', at: 0, count: 1, size: 100 })));
    await until(A, 'eingefügte Spalte ist da', (c) => c.getEl('t1').cols === 4);
    await click(A, '.table-column .btn.primary', 'Speichern');
    for (const [p, n] of [[A, 'erste'], [B, 'zweite']]) await until(p, `${n} Person: Typen sind mitgewandert`, (c) => JSON.stringify((c.getEl('t1').colDefs || []).map((d) => d?.t || '')) === '["","","currency","select"]');
    // Auswahl per Menü
    await core(A, (c) => c.startEdit('t1', { cell: [2, 3] }));
    await A.waitForSelector('.popover [role^=menuitem]', { timeout: 5000 });
    await click(A, '.popover [role^=menuitem]', 'offen');
    await until(B, 'Auswahl aus dem Menü kommt an', (c) => c.getEl('t1').cells[2][3] === 'offen');
    await core(A, (c) => c.undo());
    await until(B, 'Rückgängig gilt für die Zelle', (c) => c.getEl('t1').cells[2][3] === 'fertig' && c.getEl('t1').colDefs?.[3]?.t === 'select');

    // Rückgängig für einen Feldtyp, während jemand links eine Spalte einfügt: Es trifft weiter die richtige Spalte
    await core(B, (c) => c.act(() => c.tableStruct(c.getEl('t1'), { action: 'insertCols', at: 0, count: 1, size: 100 })));
    await until(A, 'zweite eingefügte Spalte ist da', (c) => c.getEl('t1').cols === 5);
    await core(A, (c) => c.undo());
    await until(B, 'Rückgängig nimmt den Typ von der verschobenen Spalte', (c) => JSON.stringify((c.getEl('t1').colDefs || []).map((d) => d?.t || '')) === '["","","","currency",""]');
    await core(B, (c) => c.act(() => c.tableStruct(c.getEl('t1'), { action: 'deleteCols', at: 0, count: 1 })));
    await until(A, 'Spalte wieder weg', (c) => c.getEl('t1').cols === 4);

    /* ---- Einbetten ---- */
    await core(A, (c) => c.app.emit('openShare'));
    await A.waitForSelector('#embed-share select');
    await core(A, () => {
      const s = document.querySelector('#embed-share select');
      s.value = 'f1';
    });
    await click(A, '#embed-share .btn', 'Einbettung erstellen');
    await A.waitForSelector('#embed-share .embed-code');
    const code = await core(A, () => document.querySelector('#embed-share .embed-code').value);
    const src = /src="([^"]+)"/.exec(code)[1];
    ok(src.startsWith(BASE + '/embed#') && !src.includes(id), 'Code nennt die Einbettung, nicht das Board', src);

    // Eine erlaubte und eine fremde Seite, beide in einem Browser ohne Anmeldung
    const ctx = await b.createBrowserContext(), E = await ctx.newPage();
    const sent = [];
    E.on('pageerror', (e) => errs.push('E ' + e.message));
    await E.setRequestInterception(true);
    E.on('request', (r) => {
      if (/^https:\/\/(intranet|fremd)\.example\.org\//.test(r.url())) return r.respond({ status: 200, contentType: 'text/html', body: `<body style="margin:0"><h1>Startseite</h1>${code}</body>` });
      sent.push(r.url());
      return r.continue();
    });
    await E.goto('https://intranet.example.org/', { waitUntil: 'load' });
    const inner = () => E.frames().find((x) => x.url().includes('/embed'));
    await poll('erlaubte Seite zeigt den Rahmen', async () => (await inner().evaluate(() => document.querySelector('#embed-stage')?.textContent || '')).includes('Miete'));
    const seen = await inner().evaluate(() => ({ text: document.body.textContent.replace(/\s/g, ' '), cookie: document.cookie }));
    ok(/1\.200,00 €/.test(seen.text) && !seen.text.includes('Nicht im Rahmen') && !seen.text.includes('Zahlen und Rahmen') && !seen.cookie, 'nur der Rahmen, mit Feldtypen, ohne Boardname', seen);
    ok(!sent.some((u) => u.includes(src.split('#')[1]) && !u.includes('#')) && !sent.some((u) => /\/api\/(boards|auth)/.test(u)), 'Kennung steht in keiner Adresse, nichts vom Board abgefragt', sent.filter((u) => u.includes('/api/')));
    // Auf die Ablehnung durch den Browser warten: Nur sie beweist, dass der Rahmen geladen werden sollte und nicht durfte
    const refused = [];
    E.on('requestfailed', (r) => r.url().startsWith(BASE + '/embed') && refused.push(r.failure()?.errorText));
    E.on('console', (m) => /frame-ancestors/.test(m.text()) && refused.push(m.text()));
    await E.goto('https://fremd.example.org/', { waitUntil: 'load' });
    await poll('nicht erlaubte Seite: Browser lehnt den Rahmen ab', async () => refused.length > 0);
    ok(!E.frames().some((x) => x.url().includes('/embed')) || !(await inner().evaluate(() => !!document.querySelector('#embed-stage')).catch(() => false)), 'nicht erlaubte Seite bekommt keinen Rahmen', refused);

    // Direkt geöffnet: vergrößern, dann widerrufen
    await E.goto(src, { waitUntil: 'load' });
    await poll('Einbettung lässt sich direkt öffnen', async () => (await E.evaluate(() => document.querySelector('#embed-stage svg')?.textContent || '')).includes('Miete'));
    const box = () => E.evaluate(() => Number(document.querySelector('#embed-stage svg').getAttribute('viewBox').split(' ')[2]));
    const before = await box();
    await E.click('#embed-in');
    ok(await box() < before, 'Vergrößern');
    await click(A, '#embed-share .btn.danger', 'Widerrufen');
    await click(A, '.modal .btn.danger', 'Widerrufen');
    await poll('Widerruf angekommen', async () => (await api(A, 'GET', `/api/boards/${id}/embeds`)).body.embeds.length === 0);
    await E.reload({ waitUntil: 'load' });
    await poll('nach dem Widerruf ist nichts mehr zu sehen', async () => E.evaluate(() => document.body.textContent.includes('nicht verfügbar') && !document.querySelector('#embed-stage svg')));
    await ctx.close();
    await A.keyboard.press('Escape');
    await until(A, 'Dialog geschlossen', () => !document.querySelector('.modal-back'));

    /* ---- Konferenz ---- */
    ok(await core(B, () => !document.querySelector('#btn-conference')), 'ohne Konferenz kein Knopf für andere');
    await A.waitForSelector('#btn-conference');
    await core(A, () => document.querySelector('#btn-conference').click());
    await click(A, '#conference-room');
    await until(A, 'Raum auf dem eingetragenen Server', () => /^https:\/\/treffen\.example\.org\/board-[0-9a-f]{40}$/.test(document.querySelector('#conference-open')?.href || ''));
    await until(B, 'zweite Person bekommt den Knopf', () => !!document.querySelector('#btn-conference'));
    await core(B, () => document.querySelector('#btn-conference').click());
    ok(await core(B, () => {
      const a = document.querySelector('#conference-open');
      return a.target === '_blank' && a.rel === 'noopener noreferrer' && !document.querySelector('.conference form');
    }), 'öffnet in neuem Tab, ändern kann nur der Besitzer');
    await B.keyboard.press('Escape');
    await click(A, '#conference-remove');
    await until(B, 'entfernt: Knopf verschwindet', () => !document.querySelector('#btn-conference'));
    await A.keyboard.press('Escape');
  }
  await api(A, 'PUT', '/api/admin/settings', { collab: { boardEmbeds: false, boardEmbedSites: '', conference: false, conferenceServer: '' } });
  ok(!errs.length, 'keine Skriptfehler', errs);
  await b.close();
  console.log(f ? `FAIL ${f}` : 'alles bestanden');
  process.exit(f ? 1 : 0);
})().catch((e) => {
  console.error('FAIL Abbruch', e);
  process.exit(1);
});
