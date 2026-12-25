// Kennwort für Link-Freigabe und Gastlink, Teilnehmende durch Bearbeitende verwalten, Kopieren und Exportieren einschränken
const { launch, login, BASE } = require('./lib');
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
// Erst am Ende der Ladeanzeige nach dem Stand fragen, damit der Import nicht mit dem Neuladen zusammenfällt. Die Kennwortseite (dash-page) hat keine Ladeanzeige.
const loaded = (p) => p.waitForFunction(() => document.readyState === 'complete' && !document.body.classList.contains('dash-page')
  && !document.getElementById('board-loader') && import('/js/core.js').then((m) => m.app.loaded === true), { timeout: 15000 });
const openBoard = async (p, url) => {
  await p.goto(url, { waitUntil: 'load' });
  await loaded(p);
};
const waitText = (p, text, timeout = 10000) => p.waitForFunction((t) => document.body?.innerText.includes(t), { timeout }, text);
const text = (p) => p.evaluate(() => document.body.innerText);
const app = (p, key) => p.evaluate(async (key) => (await import('/js/core.js')).app[key], key);
const waitApp = (p, key, value) => p.waitForFunction((key, value) => import('/js/core.js').then((m) => m.app[key] === value, () => false), { timeout: 10000 }, key, value);
// Füllt das Feld im obersten Dialog aus und bestätigt
const answer = async (p, value) => {
  await p.waitForFunction(() => document.querySelectorAll('.modal-back').length === 2, { timeout: 8000 });
  await p.evaluate((value) => {
    const top = [...document.querySelectorAll('.modal-back')].pop();
    top.querySelector('input').value = value;
    top.querySelector('button[type=submit]').click();
  }, value);
  await p.waitForFunction(() => document.querySelectorAll('.modal-back').length === 1, { timeout: 8000 });
};
const enter = async (p, password) => {
  await p.waitForSelector('.link-password-form input[type=password]');
  await p.evaluate((password) => {
    document.querySelector('.link-password-form input').value = password;
    document.querySelector('.link-password-form button[type=submit]').click();
  }, password);
};
// Strg+C und Strg+V über die Ereignisse des Browsers, die echte Zwischenablage ist hier nicht erreichbar
const clip = (p, kind, data) => p.evaluate((kind, data) => {
  const dt = new DataTransfer();
  if (data) dt.setData('text/plain', data);
  document.dispatchEvent(new ClipboardEvent(kind, { clipboardData: dt, bubbles: true, cancelable: true }));
  return dt.getData('text/plain');
}, kind, data);
const count = (p) => p.evaluate(async () => (await import('/js/core.js')).app.els.size);
const menuLabels = async (p) => {
  await p.evaluate(() => document.getElementById('btn-board-menu').click());
  await p.waitForSelector('.popover [role^=menuitem]');
  const labels = await p.$$eval('.popover [role^=menuitem] .mi-label', (l) => l.map((x) => x.textContent));
  await p.keyboard.press('Escape');
  return labels;
};

const errs = [];
const pages = [];
(async () => {
  const b = await launch();
  const watch = (page, who) => {
    pages.push([who, page]);
    page.on('dialog', (d) => d.accept().catch(() => {})); // „Dieses Board wurde gelöscht.“ beim Aufräumen
    page.on('pageerror', (e) => errs.push(who + ': ' + e.message));
  };
  const person = async (email) => {
    const page = await (await b.createBrowserContext()).newPage();
    watch(page, email);
    await login(page, email, PASSWORD);
    return page;
  };
  const A = await person('anna@example.org');
  const B = await person('ben@example.org');
  const C = await person('cleo@example.org');
  const name = 'Geheimprojekt ' + Date.now();
  const note = 'Vertraulicher Entwurf';
  const PW = 'Laterne-im-Wind-4';
  const id = (await api(A, 'POST', '/api/boards', { name, elements: [{ id: 'n1', type: 'sticky', x: 0, y: 0, w: 160, h: 160, text: note, z: 1 }] })).body.id;
  const url = `${BASE}/board/${id}`;
  await api(A, 'POST', `/api/boards/${id}/members`, { email: 'ben@example.org', role: 'editor', notify: false });

  console.log('=== Kennwort für die Link-Freigabe');
  await openBoard(A, `${url}#share`);
  await A.waitForSelector('.modal .share-rights');
  ok(!(await A.evaluate(() => [...document.querySelectorAll('.share > div > .link-password')].some((x) => x.offsetParent))), 'Ohne Link-Freigabe keine Angabe zum Kennwort');
  await A.evaluate(() => {
    const s = [...document.querySelectorAll('.share select')].find((x) => [...x.options].some((o) => o.value === 'private'));
    s.value = 'edit';
    s.dispatchEvent(new Event('change'));
  });
  await waitText(A, 'Ohne Kennwort');
  await clickText(A, '.modal button', 'Kennwort setzen …');
  await answer(A, PW);
  await waitText(A, 'Mit Kennwort geschützt');
  ok((await api(A, 'GET', `/api/boards/${id}/members`)).body.hasLinkPassword === true, 'Kennwort über den Teilen-Dialog gesetzt');

  await C.goto(url, { waitUntil: 'networkidle0' });
  await waitText(C, 'Kennwort erforderlich');
  const page = await text(C);
  ok(!page.includes(name) && !page.includes('Anna') && !(await C.title()).includes(name), 'Vor der Eingabe bleiben Name und Besitzer verborgen');
  ok(await C.evaluate(() => !!document.querySelector('details .access-request-form form')), 'Zugriff anfragen steht zusätzlich bereit');
  await enter(C, 'falsch-falsch');
  await waitText(C, 'Das Kennwort ist falsch.');
  ok(true, 'Falsches Kennwort wird gemeldet');
  await wait(100);
  ok(await C.evaluate(() => !document.querySelector('.link-password-form button[type=submit]').disabled), 'Nach einem falschen Kennwort bleibt das Formular benutzbar');
  await enter(C, PW);
  await loaded(C);
  ok((await app(C, 'name')) === name && (await app(C, 'role')) === 'editor', 'Richtiges Kennwort öffnet das Board');
  await C.reload({ waitUntil: 'load' });
  await loaded(C);
  ok(true, 'Nach dem Neuladen keine erneute Eingabe');

  await clickText(A, '.modal button', 'Kennwort ändern …');
  await answer(A, PW + '-neu');
  await waitText(C, 'Kennwort erforderlich');
  ok(!(await text(C)).includes(name), 'Änderung sperrt das offene Board sofort');
  ok((await api(B, 'GET', `/api/boards/${id}`)).status === 200, 'Mitglieder betrifft das Kennwort nicht');
  await enter(C, PW + '-neu');
  await loaded(C);

  console.log('=== Gastlink mit Kennwort');
  const link = (await api(A, 'POST', `/api/boards/${id}/guest-links`, { role: 'viewer', days: 1, password: PW })).body;
  const G = await (await b.createBrowserContext()).newPage();
  watch(G, 'Gast');
  await G.goto(`${BASE}/g/${link.token}`, { waitUntil: 'networkidle0' });
  ok((await text(G)).includes('Einladung zu einem Board') && !(await text(G)).includes(name), 'Beitrittsseite nennt das Board nicht');
  await G.type('input[autocomplete=name]', 'Gast Gabi');
  await G.click('input[type=checkbox]');
  await G.type('input[type=password]', 'falsch-falsch');
  await G.click('button[type=submit]');
  await waitText(G, 'Das Kennwort ist falsch.');
  await G.evaluate(() => (document.querySelector('input[type=password]').value = ''));
  await G.type('input[type=password]', PW);
  await Promise.all([G.waitForNavigation({ waitUntil: 'load' }), G.click('button[type=submit]')]);
  await loaded(G);
  ok((await app(G, 'name')) === name, 'Gast tritt mit Kennwort bei');
  await api(A, 'PATCH', `/api/boards/${id}/guest-links/${link.link.id}`, { password: PW + '-neu' });
  await waitText(G, 'Kennwort erforderlich');
  await enter(G, PW + '-neu');
  await loaded(G);
  ok((await app(G, 'guest')) === true, 'Gast gibt das neue Kennwort ein und bleibt derselbe Gast');

  console.log('=== Bearbeitende verwalten Teilnehmende');
  await openBoard(B, url);
  ok((await app(B, 'canManage')) === false, 'Standard: Ben verwaltet niemanden');
  await openBoard(A, `${url}?neu=1#share`);
  await A.waitForSelector('.share-rights input[type=checkbox]');
  await A.evaluate(() => document.querySelector('.share-rights input[type=checkbox]').click());
  await waitApp(B, 'canManage', true);
  ok(true, 'Einschalten kommt im offenen Board an');
  await B.evaluate(async () => (await import('/js/core.js')).app.emit('openShare'));
  await B.waitForSelector('.share .invite input[type=email]');
  ok(await B.evaluate(() => !document.querySelector('.share-rights') && !document.querySelector('.guest-links') && !document.querySelector('[aria-label="Neuer Besitzer"]')), 'Ben sieht weder Gastlinks noch Rechte noch Besitzwechsel');
  await B.type('.share .invite input[type=email]', 'dora@example.org');
  await B.evaluate(() => {
    document.querySelector('.share .invite select').value = 'viewer';
    document.querySelector('.share .invite button[type=submit]').click();
  });
  await B.waitForFunction(() => [...document.querySelectorAll('.share .members .member')].some((m) => m.textContent.includes('Dora')), { timeout: 8000 });
  ok(!(await B.evaluate(() => document.querySelector('.share').innerText.includes('@example.org'))), 'Ben lädt Dora ein und sieht keine E-Mail-Adressen');
  await B.keyboard.press('Escape');

  console.log('=== Kopieren und Exportieren einschränken');
  ok((await menuLabels(B)).includes('Exportieren'), 'Gegenprobe: Ben kann exportieren');
  await A.select('.share-rights select', 'owner');
  await waitApp(B, 'canCopy', false);
  const labels = await menuLabels(B);
  ok(labels.length > 2 && !labels.some((l) => ['Exportieren', 'Board duplizieren', 'Board als Vorlage speichern …'].includes(l)), 'Boardmenü ohne Exportieren, Duplizieren und Vorlage', labels);
  ok((await api(B, 'POST', `/api/boards/${id}/duplicate`)).body.code === 'copy_restricted', 'Server lehnt das Duplizieren ab');
  await B.evaluate(async () => (await import('/js/core.js')).setSelection(['n1']));
  const copied = await clip(B, 'copy');
  ok(copied && !copied.includes(note), 'Die Zwischenablage enthält nur einen Verweis', copied);
  const before = await count(B);
  await clip(B, 'paste', copied);
  await wait(500);
  ok((await count(B)) === before + 1, 'Einfügen im selben Board geht');
  const other = (await api(B, 'POST', '/api/boards', { name: 'Bens Board' })).body.id;
  await openBoard(B, `${BASE}/board/${other}`);
  await clip(B, 'paste', copied);
  await waitText(B, 'Der Besitzer hat das Kopieren eingeschränkt');
  ok((await count(B)) === 0, 'In ein anderes Board lässt sich nichts einfügen');
  ok((await app(A, 'canCopy')) === true, 'Der Besitzer behält alle Möglichkeiten');

  ok(!errs.length, 'keine Skriptfehler', errs);
  // Wer das Board noch offen hat, würde beim Löschen zur Startseite geschickt
  await Promise.all([A, B].map((p) => p.goto(`${BASE}/`, { waitUntil: 'load' })));
  await api(A, 'DELETE', `/api/boards/${id}`);
  await api(B, 'DELETE', `/api/boards/${other}`);
  await b.close();
  console.log(f ? f + ' FEHLER' : 'ALLE OK');
})().catch(async (e) => {
  console.log('ABBRUCH', e.message, String(e.stack).split('\n').filter((l) => l.includes('test-link')).join(' '));
  console.log('Skriptfehler:', JSON.stringify(errs));
  for (const [who, p] of pages) console.log(`${who}: ${p.url()} „${(await text(p).catch((x) => x.message)).replace(/\s+/g, ' ').slice(0, 160)}“`);
  process.exit(1);
});
