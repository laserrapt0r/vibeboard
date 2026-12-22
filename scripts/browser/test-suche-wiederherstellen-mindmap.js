// Suche in Board-Inhalten, Gelöschtes wiederherstellen, Mindmap-Knoten umhängen
const { launch, login, BASE } = require('./lib');
let f = 0;
const ok = (c, m, x) => {
  console.log((c ? 'ok  ' : 'FAIL') + ' ' + m + (c || x === undefined ? '' : ' → ' + JSON.stringify(x)?.slice(0, 600)));
  if (!c) f++;
};
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const ev = (p, fn, ...a) => p.evaluate(fn, ...a);
const core = (p, fn, ...a) => p.evaluate(`(async()=>{const c=await import('/js/core.js');return (${fn})(c,...${JSON.stringify(a)})})()`);
const api = (p, m, u, b) => ev(p, async (m, u, b) => {
  const r = await fetch(u, { method: m, headers: { 'Content-Type': 'application/json', 'X-Vibeboard': '1' }, body: b ? JSON.stringify(b) : undefined });
  return { status: r.status, body: await r.json().catch(() => null) };
}, m, u, b);
const until = async (fn, ms = 8000) => {
  for (const end = Date.now() + ms; Date.now() < end; await wait(100)) if (await fn()) return true;
  return false;
};
const all = (p) => core(p, (c) => JSON.parse(JSON.stringify([...c.app.els.values()])));
const get = async (p, id) => (await all(p)).find((e) => e.id === id);

(async () => {
  const b = await launch();
  const errs = [];
  const person = async (mail, pw) => {
    const p = await (await b.createBrowserContext()).newPage();
    await login(p, mail, pw);
    p.on('pageerror', (e) => errs.push(`${mail} ${e.message}`));
    return p;
  };
  const A = await person('admin@test.example', 'Rotkehlchen-Wolke-47');
  const B = await person('anna@example.org', 'Gewitter-Laterne-83');
  const node = (id, x, y, text, col, kid) => ({ id, type: 'shape', mind: true, shape: kid ? 'pill' : 'roundrect', x, y, w: kid ? 180 : 220, h: kid ? 50 : 64, text, z: 5, fill: kid ? '#ffffff' : col, stroke: kid ? col : 'none', strokeWidth: 2, fontSize: 16 });
  const link = (from, to, col, w) => ({ id: `v-${to}`, type: 'connector', mind: true, from: { id: from }, to: { id: to }, stroke: col, strokeWidth: w, routing: 'curve', arrowEnd: false, z: 1 });
  const elements = [
    { id: 'n1', type: 'sticky', x: 0, y: 1200, w: 200, h: 200, text: 'Flaschenpost am <b>Strand</b>', z: 1 },
    { id: 'n2', type: 'sticky', x: 400, y: 1200, w: 200, h: 200, text: 'Ziel', z: 1 },
    { id: 'nv', type: 'connector', from: { id: 'n1' }, to: { id: 'n2' }, z: 1 },
    node('w', 0, 0, 'Thema', '#1a1a1a'), node('r', 400, -100, 'Rechts', '#4262ff'), node('l', -400, -100, 'Links', '#12b886'),
    node('r1', 720, -140, 'R1', '#4262ff', true), node('r2', 720, -60, 'R2', '#4262ff', true), node('l1', -700, -100, 'L1', '#12b886', true),
    link('w', 'r', '#4262ff', 4), link('w', 'l', '#12b886', 4), link('r', 'r1', '#4262ff', 2), link('r', 'r2', '#4262ff', 2), link('l', 'l1', '#12b886', 2),
  ];
  const made = await api(A, 'POST', '/api/boards', { name: 'Umbau', elements });
  const id = made.body.id;
  await api(A, 'POST', `/api/boards/${id}/members`, { email: 'anna@example.org', role: 'editor', notify: false });

  console.log('=== Suche in der Übersicht');
  await A.goto(BASE + '/', { waitUntil: 'load' });
  await A.bringToFront();
  await A.waitForSelector('#dash-search');
  await A.type('#dash-search', 'strand flaschen');
  ok(await until(() => ev(A, (id) => !!document.querySelector(`[data-hits="${id}"] .dash-hit`), id)), 'Notiz über den Inhalt gefunden');
  const hit = await ev(A, () => ({ href: document.querySelector('.dash-hit').getAttribute('href'), marks: [...document.querySelectorAll('.dash-hit mark')].map((m) => m.textContent), text: document.querySelector('.dash-hit-text').textContent, state: document.getElementById('dash-hits-state').textContent }));
  ok(hit.href === `/board/${id}#el=n1` && hit.marks.join() === 'Flaschen,Strand' && hit.text.includes('<b>'), 'Treffer mit Sprungziel, Hervorhebung und wörtlichem Text', hit);
  await ev(A, () => {
    const s = document.getElementById('dash-search');
    s.value = 'gibtesnirgendwo';
    s.dispatchEvent(new Event('input'));
  });
  ok(await until(() => ev(A, () => !document.querySelector('.dash-hit') && /Keine Treffer/.test(document.getElementById('dash-hits-state').textContent))), 'Kein Treffer wird gemeldet');
  await ev(A, () => {
    const s = document.getElementById('dash-search');
    s.value = '';
    s.dispatchEvent(new Event('input'));
  });
  ok(await ev(A, () => document.getElementById('dash-hits').classList.contains('hidden')), 'Ohne Suchwort kein Abschnitt');
  await A.goto(BASE + hit.href, { waitUntil: 'load' });
  ok(await until(() => core(A, (c) => c.app.sel.has('n1'))), 'Link springt zur Notiz');
  await B.goto(`${BASE}/board/${id}?transport=poll`, { waitUntil: 'load' });
  ok(await until(async () => !!(await get(B, 'n1'))), 'Zweite Person ist da');

  console.log('=== Gelöschtes wiederherstellen');
  await A.bringToFront();
  await core(A, (c) => c.deleteEls(['n1']));
  ok(await until(async () => !(await get(B, 'n1')) && !(await get(B, 'nv'))), 'Notiz und Verbindung sind bei beiden weg');
  await B.bringToFront();
  await ev(B, async () => (await import('/js/activity.js')).toggleActivity());
  ok(await until(() => ev(B, () => !!document.querySelector('[data-restore="n1"]'))), 'Knopf „Wiederherstellen“ für die andere Person');
  await B.click('[data-restore="n1"]');
  ok(await until(async () => !!(await get(A, 'n1')) && !!(await get(A, 'nv')) && !!(await get(B, 'n1'))), 'Notiz und Verbindung sind bei beiden zurück');
  const back = await get(A, 'n1');
  ok(back?.x === 0 && back.y === 1200 && back.text === elements[0].text, 'An alter Stelle mit altem Inhalt', back);
  ok(await until(() => ev(B, () => !document.querySelector('[data-restore="n1"]') && /hat wiederhergestellt/.test(document.querySelector('.activity-list')?.textContent || ''))), 'Verlauf vermerkt es, Knopf ist weg');

  console.log('=== Mindmap-Knoten umhängen');
  await A.bringToFront();
  await core(A, (c) => {
    c.setSelection([]);
    c.fitTo({ x: -800, y: -300, w: 1800, h: 700 }, { maxZ: 1 });
  });
  await wait(500);
  const at = async (p, eid) => core(p, (c, eid) => {
    const e = c.getEl(eid), r = document.getElementById('stage').getBoundingClientRect(), v = c.app.view;
    return { x: r.left + v.x + (e.x + e.w / 2) * v.z, y: r.top + v.y + (e.y + e.h / 2) * v.z };
  }, eid);
  const drag = async (from, to, { key, check } = {}) => {
    // Die Leiste an der bisherigen Auswahl könnte den Knoten verdecken
    await core(A, (c) => c.setSelection([]));
    await wait(150);
    const s = await at(A, from), t = await at(A, to);
    await A.mouse.move(s.x, s.y);
    await A.mouse.down();
    if (key) await A.keyboard.down(key);
    await A.mouse.move((s.x + t.x) / 2, (s.y + t.y) / 2, { steps: 4 });
    await A.mouse.move(t.x, t.y, { steps: 4 });
    await wait(80);
    const shown = await ev(A, () => !!document.querySelector('.mind-drop'));
    if (check) check(shown);
    await A.mouse.up();
    if (key) await A.keyboard.up(key);
    await wait(200);
  };
  const parentOf = async (p, eid) => (await all(p)).filter((e) => e.type === 'connector' && e.mind && e.to.id === eid).map((e) => e.from.id).join();
  const start = JSON.stringify((await all(A)).sort((a, b) => (a.id < b.id ? -1 : 1)));

  await drag('r', 'l', { check: (s) => ok(s, 'Ziel ist hervorgehoben') });
  ok((await parentOf(A, 'r')) === 'l' && (await parentOf(A, 'r1')) === 'r', 'Ast hängt am neuen Knoten', await parentOf(A, 'r'));
  let m = Object.fromEntries((await all(A)).map((e) => [e.id, e]));
  ok(m.r.x + m.r.w <= m.l.x && m.r1.x + m.r1.w <= m.r.x && m.r2.x + m.r2.w <= m.r.x, 'Links gespiegelt angeordnet', [m.l, m.r, m.r1].map((e) => [e.x, e.y]));
  const nodes = ['w', 'l', 'r', 'l1', 'r1', 'r2'].map((k) => m[k]);
  ok(!nodes.some((a, i) => nodes.some((c, j) => j > i && a.x < c.x + c.w && c.x < a.x + a.w && a.y < c.y + c.h && c.y < a.y + a.h)), 'Keine Überlappung', nodes.map((e) => [e.id, e.x, e.y]));
  ok(m.r.fill === '#12b886' && m.r1.stroke === '#12b886' && m['v-r'].stroke === '#12b886' && m['v-r1'].stroke === '#12b886', 'Farbe des neuen Asts', [m.r.fill, m.r1.stroke, m['v-r'].stroke]);
  ok(await until(async () => (await parentOf(B, 'r')) === 'l' && (await get(B, 'r1'))?.x === m.r1.x), 'Andere Person sieht dasselbe');
  await core(A, (c) => c.undo());
  await wait(300);
  const undone = JSON.stringify((await all(A)).sort((a, b) => (a.id < b.id ? -1 : 1)));
  ok(undone === start, 'Ein Rückgängig-Schritt stellt alles wieder her');

  await drag('r', 'r1', { check: (s) => ok(!s, 'Eigener Ast ist kein Ziel') });
  ok((await parentOf(A, 'r')) === 'w', 'Kein Kreis entstanden');
  await core(A, (c) => c.undo());
  await wait(200);
  await drag('r1', 'l1', { key: 'Control', check: (s) => ok(!s, 'Mit Strg nur verschieben') });
  ok((await parentOf(A, 'r1')) === 'r', 'Mit Strg bleibt die Verbindung');
  await core(A, (c) => c.undo());
  await wait(200);
  // Eingeklapptes Ziel klappt auf
  await core(A, (c) => c.toggleFold(['l'], true));
  await wait(200);
  await drag('r2', 'l');
  ok((await parentOf(A, 'r2')) === 'l' && !(await get(A, 'l')).collapsed, 'Eingeklapptes Ziel klappt auf', [await parentOf(A, 'r2'), await get(A, 'l'), await get(A, 'r2')]);
  await core(A, (c) => c.undo());
  await wait(200);
  // Gesperrter Unterknoten bleibt liegen
  await core(A, (c) => c.act(() => c.updateEl('l1', { locked: true })));
  await drag('l', 'r');
  ok((await parentOf(A, 'l')) === 'r' && (await get(A, 'l1')).x === -700, 'Gesperrter Unterknoten bleibt liegen', await get(A, 'l1'));
  // Hauptthema an einen Knoten einer anderen Mindmap
  await core(A, (c) => c.act(() => {
    c.setEl(c.makeElement('shape', 0, 0, { id: 'z', x: 200, y: 300, w: 220, h: 64, mind: true, shape: 'roundrect', text: 'Zweites Thema' }));
  }));
  await core(A, (c) => c.setSelection([]));
  await wait(200);
  await drag('z', 'r1');
  ok((await parentOf(A, 'z')) === 'r1' && (await get(A, 'z')).x > (await get(A, 'r1')).x, 'Hauptthema wird zum Unterast');

  ok(errs.length === 0, 'keine Skriptfehler', errs);
  await b.close();
  console.log(f ? `${f} fehlgeschlagen` : 'alles ok');
  process.exit(f ? 1 : 0);
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
