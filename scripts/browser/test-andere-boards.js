// Befehlspalette: andere Boards nach Namen und Inhalt finden und dorthin wechseln
const { launch, BASE } = require('./lib');
let f = 0;
const ok = (c, m, x) => {
  console.log((c ? 'ok  ' : 'FAIL') + ' ' + m + (c || x === undefined ? '' : ' → ' + JSON.stringify(x).slice(0, 250)));
  if (!c) f++;
};
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const api = (p, m, u, b) => p.evaluate(async (m, u, b) => {
  const r = await fetch(u, { method: m, headers: { 'Content-Type': 'application/json', 'X-Vibeboard': '1' }, body: b ? JSON.stringify(b) : undefined });
  return { status: r.status, body: await r.json().catch(() => null) };
}, m, u, b);
const rows = (p) => p.evaluate(() => [...document.querySelectorAll('.palette-item')].map((li) => ({ label: li.querySelector('.palette-label').textContent, group: li.querySelector('.small').textContent, first: li.classList.contains('palette-elsewhere'), sel: li.getAttribute('aria-selected') === 'true' })));
const open = async (p, q) => {
  await p.evaluate(async () => (await import('/js/core.js')).app.emit('openPalette'));
  await p.waitForSelector('.palette-input');
  await p.type('.palette-input', q);
};
const until = async (fn, ms = 5000) => {
  for (const end = Date.now() + ms; Date.now() < end; await wait(60)) if (await fn()) return true;
  return false;
};

(async () => {
  const b = await launch(), A = await b.newPage(), errs = [];
  A.on('pageerror', (e) => errs.push(e.message));
  await A.goto(BASE + '/login', { waitUntil: 'networkidle0' });
  await api(A, 'POST', '/api/auth/login', { login: 'admin@test.example', password: 'Rotkehlchen-Wolke-47' });
  const make = async (name) => (await api(A, 'POST', '/api/boards', { name })).body.id;
  const one = await make('Quartalsplanung Nord'), two = await make('Quartalsplanung Süd'), old = await make('Quartalsplanung Alt');
  await api(A, 'POST', `/api/boards/${old}/archive`, { archived: true });
  await A.goto(`${BASE}/board/${two}`, { waitUntil: 'load' });
  await wait(1000);
  await A.evaluate(async () => {
    const c = await import('/js/core.js');
    c.act(() => c.setEl({ ...c.makeElement('sticky', 3000, 3000), id: 'ziel', text: 'Eichelhäher am Fenster' }));
  });
  await wait(2500);
  await A.goto(`${BASE}/board/${one}`, { waitUntil: 'load' });
  await wait(1000);
  await open(A, 'quartalsplanung');
  ok(await until(async () => (await rows(A)).some((r) => r.label === 'Quartalsplanung Süd')), 'Name eines anderen Boards gefunden', await rows(A));
  const list = await rows(A);
  ok(list.filter((r) => r.first).length === 1 && !list.some((r) => r.label === 'Quartalsplanung Nord' && r.group === 'Anderes Board'), 'das offene Board steht nicht unter den anderen, eine Trennlinie', list);
  ok(list.some((r) => /Alt.*archiviert/.test(r.label)), 'archivierte sind gekennzeichnet', list);
  // Die Auswahl springt nicht, wenn Treffer nachkommen
  await A.evaluate(() => {
    const i = document.querySelector('.palette-input');
    i.value = '';
    i.dispatchEvent(new Event('input'));
  });
  await A.type('.palette-input', 'raster');
  await A.keyboard.press('ArrowDown');
  const was = (await rows(A)).find((r) => r.sel)?.label;
  await wait(900);
  ok(was && (await rows(A)).find((r) => r.sel)?.label === was, 'gewählter Eintrag bleibt gewählt', [was, await rows(A)]);
  await A.evaluate(() => {
    const i = document.querySelector('.palette-input');
    i.value = '';
    i.dispatchEvent(new Event('input'));
  });
  await A.type('.palette-input', 'eichelhäher');
  ok(await until(async () => (await rows(A)).some((r) => /Eichelhäher/.test(r.label) && r.group === 'Quartalsplanung Süd')), 'Inhalt eines anderen Boards gefunden, mit Boardnamen', await rows(A));
  await Promise.all([A.waitForNavigation({ waitUntil: 'load' }), A.keyboard.press('Enter')]);
  ok(A.url().includes(`/board/${two}#el=ziel`), 'Enter wechselt das Board und springt zum Element', A.url());
  ok(await until(() => A.evaluate(async () => (await import('/js/core.js')).app.sel.has('ziel'))), 'das Element ist gewählt');
  await A.evaluate(() => (window.fetch = async () => new Response('{}', { status: 500 })));
  await open(A, 'quartal');
  ok(await until(() => A.evaluate(() => /lassen sich gerade nicht durchsuchen/.test(document.querySelector('.palette-list').textContent))), 'Störung wird gesagt, die Palette bleibt bedienbar');
  ok(!errs.length, 'keine Fehler im Browser', errs);
  console.log(f ? `${f} FEHLER` : 'ALLE OK');
  await b.close();
  process.exit(f ? 1 : 0);
})();
