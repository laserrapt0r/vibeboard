// Persönliche Zugriffstokens: einschalten, anlegen, einmal anzeigen, benutzen, widerrufen, Übersicht der Administration
const { launch, login, pickMenu, BASE } = require('./lib');
const PASSWORD = 'Gewitter-Laterne-83';
let f = 0;
const ok = (c, m, x) => {
  console.log((c ? 'ok  ' : 'FAIL') + ' ' + m + (c || x === undefined ? '' : ' → ' + JSON.stringify(x)));
  if (!c) f++;
};
// Klickt im obersten Dialog den Knopf mit diesem Text
const clickTop = (p, text) => p.evaluate((text) => {
  const top = [...document.querySelectorAll('.modal-back')].pop();
  const el = [...top.querySelectorAll('button')].find((x) => x.textContent.trim() === text);
  if (!el) throw new Error(`Knopf nicht gefunden: „${text}“`);
  el.click();
}, text);
const waitText = (p, text) => p.waitForFunction((t) => document.body?.innerText.includes(t), { timeout: 8000 }, text);
// Aufruf wie von einem Programm: ohne Browser, ohne Cookie
const call = async (token, method, path, body) => {
  const r = await fetch(BASE + path, { method, headers: { Authorization: `Bearer ${token}`, ...(body ? { 'Content-Type': 'application/json' } : {}) }, body: body ? JSON.stringify(body) : undefined });
  return { status: r.status, body: await r.json().catch(() => null) };
};
const setApi = (p, enabled) => p.evaluate(async (enabled) => (await fetch('/api/admin/settings', {
  method: 'PUT', headers: { 'Content-Type': 'application/json', 'X-Vibeboard': '1' }, body: JSON.stringify({ api: { enabled } }),
})).status, enabled);

(async () => {
  const b = await launch();
  const errs = [];
  const person = async (email, password) => {
    const ctx = await b.createBrowserContext();
    const page = await ctx.newPage();
    page.on('pageerror', (e) => errs.push(email + ': ' + e.message));
    await login(page, email, password);
    return page;
  };
  const openSecurity = async (p) => {
    await p.goto(BASE + '/', { waitUntil: 'networkidle0' });
    await p.click('#dash-user');
    await pickMenu(p, 'Sicherheit & Geräte');
    await p.waitForFunction(() => document.querySelector('.modal')?.innerText.includes('Kennwort ändern'), { timeout: 8000 });
  };
  const L = await person('leitung@test.example', 'Rotkehlchen-Wolke-47');
  const A = await person('anna@example.org', PASSWORD);
  try {
    // 1. Von Haus aus aus: Im Konto steht nichts davon. Dann in der Administration einschalten.
    ok((await setApi(L, false)) === 200, 'Ausgangslage: API aus');
    await openSecurity(A);
    ok(!(await A.$('#api-tokens')), 'Ohne eingeschaltete API kein Abschnitt im Konto');
    await L.goto(BASE + '/admin#integrations', { waitUntil: 'networkidle0' });
    await L.waitForSelector('#api-enabled');
    ok(!(await L.$eval('#api-enabled', (x) => x.checked)), 'Schalter steht auf aus');
    await L.evaluate(() => {
      const box = document.querySelector('#api-enabled');
      box.click();
      box.form.querySelector('button[type=submit]').click();
    });
    await waitText(L, 'Einstellungen gespeichert');

    // 2. Anlegen: falsches Kennwort wird abgelehnt, der Dialog bleibt offen
    const name = 'Bericht ' + Date.now();
    await openSecurity(A);
    await A.waitForSelector('#api-tokens');
    await clickTop(A, 'Neues Zugriffstoken …');
    await A.waitForFunction(() => document.querySelectorAll('.modal-back').length === 2, { timeout: 8000 });
    await A.evaluate(() => ([...document.querySelectorAll('.modal-back')].pop().id = 'token-dialog'));
    const field = (sel) => `#token-dialog ${sel}`;
    ok((await A.$$eval(field('select'), (s) => s.map((x) => x.value))).join() === 'read,30', 'Vorbelegt: nur lesen, 30 Tage');
    await A.type(field('input[type=text]'), name);
    await A.type(field('input[type=password]'), 'falsch');
    await A.keyboard.press('Enter');
    await A.waitForFunction(() => [...document.querySelectorAll('.modal-back')].pop().innerText.includes('Das Kennwort ist falsch.'), { timeout: 8000 });
    ok(true, 'Falsches Kennwort abgelehnt');
    await A.$eval(field('input[type=password]'), (x) => (x.value = ''));
    await A.type(field('input[type=password]'), PASSWORD);
    await A.keyboard.press('Enter');
    await A.waitForSelector('.api-token-value');
    const token = await A.$eval('.api-token-value', (x) => x.value);
    ok(/^vbp_[\w-]{43}$/.test(token), 'Token wird angezeigt');
    await A.keyboard.press('Escape');
    await A.waitForFunction(() => /Schon kopiert/.test([...document.querySelectorAll('.modal-back')].pop()?.innerText || ''), { timeout: 8000 });
    ok(await A.$('.api-token-value'), 'Nicht kopiert: Erst fragt ein Dialog nach');
    await A.evaluate(() => [...[...document.querySelectorAll('.modal-back')].pop().querySelectorAll('button')].find((x) => x.textContent === 'Schließen').click());
    await A.waitForFunction((n) => !document.querySelector('.api-token-value') && document.querySelector('#api-tokens')?.innerText.includes(n), { timeout: 8000 }, name);
    ok(!(await A.evaluate((t) => document.documentElement.innerHTML.includes(t), token)), 'Danach steht das Token nirgends mehr');
    ok(await A.$eval('#api-tokens', (s, p) => s.innerText.includes(p) && s.innerText.includes('nur lesen') && s.innerText.includes('noch nie benutzt'), token.slice(0, 10)), 'Liste zeigt Anfang, Umfang und Verwendung');

    // 3. Benutzen: lesen ja, schreiben nein, interne Routen nie
    ok((await call(token, 'GET', '/api/v1/boards')).status === 200, 'Lesen mit dem Token');
    const write = await call(token, 'POST', '/api/v1/boards', { name: 'x' });
    ok(write.status === 403 && write.body.error.code === 'insufficient_scope', 'Nur-lesendes Token schreibt nicht', write);
    ok((await call(token, 'GET', '/api/boards')).status === 401, 'Token gilt nicht für interne Routen');

    // 4. Die Administration sieht das Token ohne Klartext und kann es widerrufen
    await L.reload({ waitUntil: 'networkidle0' });
    await L.waitForSelector('#admin-api-tokens');
    ok(await L.evaluate((n, t) => document.querySelector('#admin-api-tokens').innerText.includes(n) && !document.documentElement.innerHTML.includes(t), name, token), 'Übersicht der Administration ohne Klartext');
    ok(await L.evaluate((n) => [...document.querySelectorAll('#admin-api-tokens button')].some((x) => x.getAttribute('aria-label') === `Zugriffstoken „${n}“ widerrufen`), name), 'Widerrufen in der Administration angeboten');

    // 5. Selbst widerrufen, mit Rückfrage
    await A.evaluate((n) => [...document.querySelectorAll('#api-tokens .api-token button')].find((x) => x.getAttribute('aria-label').includes(n)).click(), name);
    await waitText(A, 'verlieren sofort den Zugriff');
    await clickTop(A, 'Widerrufen');
    await A.waitForFunction((n) => !document.querySelector('#api-tokens')?.innerText.includes(n), { timeout: 8000 }, name);
    ok((await call(token, 'GET', '/api/v1/boards')).status === 401, 'Widerrufenes Token gilt nicht mehr');
  } finally {
    // Andere Tests erwarten den Auslieferungszustand
    await setApi(L, false);
  }
  ok(!errs.length, 'keine Skriptfehler', errs);
  await b.close();
  console.log(f ? f + ' FEHLER' : 'ALLE OK');
})().catch((e) => {
  console.log('ABBRUCH', e);
  process.exit(1);
});
