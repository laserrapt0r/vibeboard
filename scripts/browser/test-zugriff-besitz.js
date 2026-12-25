// Zugriff anfragen (Seite „Kein Zugriff“, Boardmenü), Anfragen im Teilen-Dialog entscheiden, Besitz übertragen
const { launch, login, boardMenu, BASE } = require('./lib');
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
  const C = await person('cleo@example.org');
  const name = 'Geheimprojekt ' + Date.now();
  const id = (await api(A, 'POST', '/api/boards', { name })).body.id;
  ok((await api(A, 'POST', `/api/boards/${id}/members`, { email: 'ben@example.org', role: 'viewer', notify: false })).status === 200, 'Ben als Betrachter eingeladen');
  const ids = Object.fromEntries((await api(A, 'GET', `/api/boards/${id}/members`)).body.members.map((m) => [m.displayName, m.id]));

  // 1. Cleo öffnet den Link ohne Zugriff und fragt an
  await C.goto(`${BASE}/board/${id}`, { waitUntil: 'networkidle0' });
  await C.waitForSelector('.access-request-form textarea');
  const page = await C.evaluate(() => document.body.innerText);
  ok(page.includes('Kein Zugriff'), 'Seite „Kein Zugriff“');
  ok(!page.includes(name) && !page.includes('Anna'), 'Name und Besitzer des Boards bleiben verborgen');
  await C.select('.access-request-form select', 'editor');
  await C.type('.access-request-form textarea', 'Ich arbeite am Projekt mit.');
  await C.click('.access-request-form button[type=submit]');
  await waitText(C, 'Anfrage zurückziehen');
  ok(true, 'Anfrage gestellt, Zurückziehen angeboten');
  await C.reload({ waitUntil: 'networkidle0' });
  await waitText(C, 'Anfrage zurückziehen');
  ok(true, 'Offene Anfrage bleibt nach dem Neuladen sichtbar');
  ok((await api(C, 'POST', `/api/boards/${id}/access-request`, { role: 'viewer' })).status === 409, 'Keine zweite offene Anfrage');

  // 2. Anna bekommt eine Benachrichtigung und nimmt im Teilen-Dialog mit „kommentieren“ an
  const bell = (await api(A, 'GET', '/api/notifications')).body.items.find((n) => n.kind === 'access_request' && n.boardId === id);
  ok(bell && bell.excerpt === 'Ich arbeite am Projekt mit.', 'Benachrichtigung über die Anfrage', bell);
  await openBoard(A, `${BASE}/board/${id}#share`);
  await A.waitForSelector('.modal .access-request');
  ok(await A.evaluate(() => document.querySelector('.modal').innerText.includes('1 offene Zugriffsanfrage')), 'Teilen-Dialog zeigt die Anfrage');
  ok((await A.$eval('.access-request select', (s) => s.value)) === 'editor', 'Gewünschtes Recht ist vorbelegt');
  await A.select('.access-request select', 'commenter');
  await clickText(A, '.access-request button', 'Annehmen');
  await A.waitForFunction(() => !document.querySelector('.modal .access-request'), { timeout: 8000 });
  const meta = await api(C, 'GET', `/api/boards/${id}`);
  ok(meta.status === 200 && meta.body.role === 'commenter', 'Cleo hat jetzt „kommentieren“', meta);
  ok((await api(C, 'GET', '/api/notifications')).body.items.some((n) => n.kind === 'access_granted' && n.boardId === id), 'Cleo wird über die Annahme benachrichtigt');

  // 3. Ben (Betrachter) bittet im Board um mehr Rechte, Anna lehnt ab
  await openBoard(B, `${BASE}/board/${id}`);
  await boardMenu(B, 'Mehr Rechte anfragen');
  await B.waitForSelector('.modal .access-request-form select');
  ok((await B.$$eval('.modal .access-request-form select option', (o) => o.map((x) => x.value))).join() === 'commenter,editor', 'Nur höhere Rechte werden angeboten');
  await B.click('.modal .access-request-form button[type=submit]');
  await waitText(B, 'Anfrage zurückziehen');
  const open = (await api(A, 'GET', `/api/boards/${id}/access-requests`)).body.requests;
  ok(open.length === 1 && open[0].user.id === ids.Ben && open[0].role === 'editor', 'Bens Anfrage liegt beim Besitzer', open);
  await openBoard(A, `${BASE}/board/${id}?neu=1#share`);
  await A.waitForSelector('.modal .access-request');
  await clickText(A, '.access-request button', 'Ablehnen');
  await A.waitForFunction(() => !document.querySelector('.modal .access-request'), { timeout: 8000 });
  ok((await api(B, 'GET', `/api/boards/${id}`)).body.role === 'viewer', 'Ben bleibt nach der Ablehnung Betrachter');
  ok((await api(B, 'GET', '/api/notifications')).body.items.some((n) => n.kind === 'access_denied'), 'Ben wird über die Ablehnung benachrichtigt');

  // 4. Anna überträgt das Board an Ben und bleibt mit „Bearbeiten“
  await A.waitForSelector('.modal select[aria-label="Neuer Besitzer"]');
  await A.select('.modal select[aria-label="Neuer Besitzer"]', ids.Ben);
  await clickText(A, '.modal button', 'Übertragen …');
  // Bestätigung: der oberste Dialog
  await A.waitForFunction(() => document.querySelectorAll('.modal-back').length === 2, { timeout: 8000 });
  await A.evaluate(() => [...document.querySelectorAll('.modal-back')].pop().querySelector('.btn.danger').click());
  await wait(3000);
  ok((await api(B, 'GET', `/api/boards/${id}`)).body.role === 'owner', 'Ben ist jetzt Besitzer');
  ok((await api(A, 'GET', `/api/boards/${id}`)).body.role === 'editor', 'Anna bleibt mit „Bearbeiten“');
  ok((await api(B, 'GET', '/api/notifications')).body.items.some((n) => n.kind === 'board_owner' && n.boardId === id), 'Ben wird über den Besitzwechsel benachrichtigt');
  ok((await api(A, 'POST', `/api/boards/${id}/owner`, { userId: ids.Cleo })).status === 403, 'Anna kann nicht mehr übertragen');

  ok(!errs.length, 'keine Skriptfehler', errs);
  await b.close();
  console.log(f ? f + ' FEHLER' : 'ALLE OK');
})().catch((e) => {
  console.log('ABBRUCH', e);
  process.exit(1);
});
