// Dateien aus einer nachgebauten Nextcloud auf das Board legen (Administration, Anmeldung im Browser, App-Kennwort) und Visio-Dateien importieren
const fs = require('fs');
const { launch, BASE, TMP } = require('./lib');
const { fakeCloud, ownAddress } = require('../fake-cloud');
const { sample, shape, cells, poly, RECT } = require('../vsdx-samples');
let f = 0;
const ok = (c, m, x) => {
  console.log((c ? 'ok  ' : 'FAIL') + ' ' + m + (c || x === undefined ? '' : ' → ' + JSON.stringify(x).slice(0, 400)));
  if (!c) f++;
};
const api = (p, m, u, b) => p.evaluate(async (m, u, b) => {
  const r = await fetch(u, { method: m, headers: { 'Content-Type': 'application/json', 'X-Vibeboard': '1' }, body: b ? JSON.stringify(b) : undefined });
  return { status: r.status, body: await r.json().catch(() => null) };
}, m, u, b);
const login = async (p, e, pw) => {
  await p.goto(BASE + '/login', { waitUntil: 'networkidle0' });
  const r = await api(p, 'POST', '/api/auth/login', { login: e, password: pw });
  if (r.status >= 300) throw new Error('login ' + e);
};
// core.js gibt es nur auf Boards, sonst ist c null
const core = (p, fn, ...a) => p.evaluate(`(location.pathname.startsWith('/board/') ? import('/js/core.js') : Promise.resolve(null)).then((c) => (${fn.toString()})(c, ...${JSON.stringify(a)}))`);
// Wartet auf ein Ergebnis und liefert es; fn läuft im Browser und bekommt core.js. Mitten in einem Seitenwechsel zählt der nächste Versuch.
const until = async (p, m, fn, ...a) => {
  const end = Date.now() + 30000;
  let v = null;
  do {
    v = await core(p, fn, ...a).catch(() => null);
    if (v) {
      ok(true, m);
      return v;
    }
    await new Promise((r) => setTimeout(r, 100));
  } while (Date.now() < end);
  ok(false, m, await p.evaluate(() => document.querySelector('.modal')?.innerText || document.getElementById('cloud-server-form')?.innerText || document.body.innerText.slice(0, 300)).catch(() => ''));
  throw new Error('Nicht eingetreten: ' + m);
};
const click = async (p, sel, text = '') => {
  await p.waitForFunction((s, t) => [...document.querySelectorAll(s)].some((n) => n.textContent.includes(t) && !n.disabled), { timeout: 30000 }, sel, text);
  await p.evaluate((s, t) => [...document.querySelectorAll(s)].find((n) => n.textContent.includes(t) && !n.disabled).click(), sel, text);
};
const fill = (p, sel, value) => p.evaluate((sel, value) => {
  const n = document.querySelector(sel);
  n.value = value;
  n.dispatchEvent(new Event('input', { bubbles: true }));
}, sel, value);
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64');

(async () => {
  const errs = [];
  const fake = await fakeCloud({ host: ownAddress(), users: { ben: { password: 'app-kennwort-ben', home: 'ben', files: { 'Bericht.pdf': Buffer.from('%PDF-1.7 Bericht'), 'Bilder/Logo ä.png': PNG } } } });
  const b = await launch();
  const A = await b.newPage();
  await login(A, 'admin@test.example', 'Rotkehlchen-Wolke-47');
  const B = await (await b.createBrowserContext()).newPage();
  await login(B, 'ben@example.org', 'Gewitter-Laterne-83');
  A.on('pageerror', (e) => errs.push('A ' + e.message));
  B.on('dialog', (d) => d.accept()); // Rückfrage beim Verlassen, falls noch etwas unterwegs ist
  B.on('pageerror', (e) => errs.push('B ' + e.message));

  /* ---- Administration ---- */
  await A.bringToFront();
  await A.goto(BASE + '/admin#integrations', { waitUntil: 'load' });
  await A.waitForSelector('#cloud-server-form');
  ok(await A.evaluate(() => !document.getElementById('cloud-files-on').checked && !document.getElementById('cloud-files-on').disabled && !document.getElementById('cloud-key-hint')), 'von Haus aus aus, mit Schlüssel einschaltbar');
  await fill(A, '#cloud-server-form input[type=text]', 'Unsere Nextcloud');
  await fill(A, '#cloud-server-form input[type=url]', fake.url);
  await click(A, '#cloud-server-form button[type=submit]');
  await until(A, 'http ohne internes Netz wird abgelehnt', () => document.getElementById('cloud-server-form').textContent.includes('nur Server im internen Netz'));
  await click(A, '#cloud-server-form input[type=checkbox]');
  await click(A, '#cloud-server-form button[type=submit]');
  await until(A, 'Server steht in der Liste', (c, url) => [...document.querySelectorAll('.row')].some((r) => r.textContent.includes(url) && r.textContent.includes('Unsere Nextcloud')), fake.url);
  await A.evaluate((url) => [...[...document.querySelectorAll('.row')].find((r) => r.textContent.includes(url)).querySelectorAll('button')].find((b) => b.textContent === 'Testen').click(), fake.url);
  await until(A, 'Test gelingt', () => document.body.textContent.includes('✓ Verbindung funktioniert'));
  await click(A, '#cloud-files-on');
  let on = false;
  for (let i = 0; i < 300 && !on; i++) {
    on = (await api(A, 'GET', '/api/admin/settings')).body.collab.cloudFiles;
    if (!on) await new Promise((r) => setTimeout(r, 100));
  }
  ok(on, 'eingeschaltet');

  /* ---- Verbinden und einfügen ---- */
  await B.bringToFront();
  const id = (await api(B, 'POST', '/api/boards', { name: 'Cloud', elements: [] })).body.id;
  await B.goto(BASE + '/board/' + id, { waitUntil: 'load' });
  await until(B, 'Board offen', (c) => c.app.loaded && c.app.sync?.connected && c.app.features.cloudFiles);
  ok(await B.evaluate(async () => (await import('/js/ui.js')).importItems().some((i) => i?.label?.includes('Nextcloud'))), 'Eintrag im Import-Menü');
  const open = () => core(B, (c) => void c.app.emit('openCloudFiles'));
  await open();
  await click(B, '#cloud-signin');
  await until(B, 'Warten auf die Anmeldung', () => !!document.getElementById('cloud-open'));
  fake.pending.set([...fake.pending.keys()].at(-1), { login: 'ben', password: 'app-kennwort-ben' });
  await until(B, 'nach der Bestätigung erscheint der Ordner', () => [...document.querySelectorAll('.cloud-row')].map((r) => r.querySelector('.cloud-name').textContent).join() === 'Bilder,Bericht.pdf');
  ok(await B.evaluate(() => document.querySelector('.cloud-files').textContent.includes('Verbunden als ben')), 'zeigt das eigene Konto');
  await click(B, '.cloud-row', 'Bericht.pdf');
  await until(B, 'Datei liegt auf dem Board', (c) => [...c.app.els.values()].some((e) => e.type === 'file' && e.name === 'Bericht.pdf') && !document.querySelector('.cloud-files'));
  await open();
  await click(B, '.cloud-row', 'Bilder');
  await click(B, '.cloud-row', 'Logo ä.png');
  await until(B, 'Bild liegt auf dem Board', (c) => [...c.app.els.values()].some((e) => e.type === 'image') && !document.querySelector('.cloud-files'));

  // Trennen und mit App-Kennwort verbinden
  await open();
  await click(B, '#cloud-disconnect');
  await click(B, '.modal .btn.danger', 'Trennen');
  await until(B, 'getrennt', () => !!document.getElementById('cloud-connect') && !document.getElementById('cloud-disconnect'));
  ok(fake.revoked.includes('ben'), 'das ausgestellte App-Kennwort ist widerrufen');
  await fill(B, '#cloud-connect input[type=text]', 'ben');
  await fill(B, '#cloud-connect input[type=password]', 'falsch');
  await B.evaluate(() => document.getElementById('cloud-connect').requestSubmit());
  await until(B, 'falsches Kennwort wird gemeldet', () => document.querySelector('.cloud-files [role=status]').textContent.includes('abgelehnt'));
  await fill(B, '#cloud-connect input[type=password]', 'app-kennwort-ben');
  await B.evaluate(() => document.getElementById('cloud-connect').requestSubmit());
  await until(B, 'mit App-Kennwort verbunden', () => document.querySelectorAll('.cloud-row').length === 2);
  // Nicht mehr gültig: Der Dialog bietet das Verbinden wieder an
  fake.users.ben.password = 'inzwischen-anders';
  await click(B, '.cloud-row', 'Bilder');
  await until(B, 'abgelaufene Zugangsdaten führen zum Verbinden', () => !!document.getElementById('cloud-connect') && document.querySelector('.cloud-files [role=status]').textContent.includes('neu'));
  await B.keyboard.press('Escape');

  /* ---- Visio ---- */
  const { writeZip } = await import('../../public/js/zip.js');
  const blob = await writeZip(sample({ pages: [
    { name: 'Ablauf', shapes: shape(1, { NameU: 'Process' }, cells({ PinX: 2, PinY: 8, Width: 2, Height: 1 }) + poly(RECT) + '<Text>Antrag prüfen</Text>') + "<Shape ID='2' Type='Foreign'><Cell N='PinX' V='5'/><Cell N='PinY' V='5'/><Cell N='Width' V='1'/><Cell N='Height' V='1'/><ForeignData ForeignType='Object'/></Shape>" },
    { name: 'Details', shapes: shape(1, { NameU: 'Decision' }, cells({ PinX: 2, PinY: 8, Width: 2, Height: 1 }) + poly(RECT) + '<Text>Zulässig?</Text>') },
  ] }));
  const file = TMP + '/Antrag.vsdx';
  fs.writeFileSync(file, Buffer.from(await blob.arrayBuffer()));
  await (await B.$('input[type=file][accept*=".vsdx"]')).uploadFile(file);
  const has = (c) => {
    const all = [...c.app.els.values()], text = JSON.stringify(all);
    return all.filter((e) => e.type === 'frame').length === 2 && ['Antrag prüfen', 'Zulässig?', 'Ablauf', 'Details'].every((t) => text.includes(t));
  };
  await until(B, 'Visio-Seiten kommen als Frames mit Formen', has);
  await until(B, 'Weggelassenes wird genannt', () => document.querySelectorAll('.import-notes li').length > 0);
  await click(B, '.import-notes .btn');

  await B.goto(BASE + '/', { waitUntil: 'load' });
  await B.waitForSelector('#dash-import');
  await (await B.waitForSelector('input[type=file][accept*=".vsdx"]')).uploadFile(file);
  await click(B, '.import-notes .btn');
  await B.waitForFunction(() => location.pathname.startsWith('/board/'), { timeout: 30000 });
  await until(B, 'neues Board aus der Visio-Datei', has);

  ok(!errs.length, 'keine Seitenfehler', errs);
  await b.close();
  await fake.close();
  process.exit(f ? 1 : 0);
})().catch((e) => {
  console.error('ABBRUCH', e);
  process.exit(1);
});
