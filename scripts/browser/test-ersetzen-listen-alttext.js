// Suchen und Ersetzen, Einzeltasten-Kürzel abschaltbar, Bildbeschreibung (Alternativtext), Listen im Text
const { launch, BASE, ctxMore, boardMenu } = require('./lib');
let f = 0;
const ok = (c, m, x) => {
  console.log((c ? 'ok  ' : 'FAIL') + ' ' + m + (c || x === undefined ? '' : ' → ' + JSON.stringify(x).slice(0, 300)));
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
const login = async (p, e, pw) => {
  await p.goto(BASE + '/login', { waitUntil: 'networkidle0' });
  const r = await api(p, 'POST', '/api/auth/login', { login: e, password: pw });
  if (r.status >= 300) throw new Error('login ' + e);
};
const get = (p, id) =>
  p.evaluate(async (id) => {
    const c = await import('/js/core.js');
    return JSON.parse(JSON.stringify(c.getEl(id) || null));
  }, id);
const ev = (p, fn, ...a) => p.evaluate(fn, ...a);
const toast = (p) =>
  ev(p, () => {
    const t = document.getElementById('toast');
    return t && t.classList.contains('show') ? t.textContent : '';
  });
const idle = async (...pages) => {
  for (let i = 0; i < 80; i++) {
    const b = await Promise.all(pages.map((p) => ev(p, async () => (await import('/js/core.js')).app.sync.pending)));
    if (!b.some(Boolean)) return;
    await wait(100);
  }
};
const clickText = (p, sel, text) =>
  ev(
    p,
    (sel, text) => {
      const b = [...document.querySelectorAll(sel)].find((x) => x.textContent.trim() === text);
      if (!b) throw new Error('Kein Knopf: ' + text);
      b.click();
    },
    sel,
    text,
  );
const PNG = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAoAAAAKCAYAAACNMs+9AAAAFUlEQVR42mNk+M9Qz0AEYBxVSFIhAJbzBA3rQ8u4AAAAAElFTkSuQmCC';

(async () => {
  const b = await launch();
  const errs = [];
  const A = await b.newPage();
  A.on('pageerror', (e) => errs.push('A ' + e.message));
  await login(A, 'admin@test.example', 'Rotkehlchen-Wolke-47');
  const cB = await b.createBrowserContext();
  const B = await cB.newPage();
  B.on('pageerror', (e) => errs.push('B ' + e.message));
  await login(B, 'anna@example.org', 'Gewitter-Laterne-83');
  const cV = await b.createBrowserContext();
  const V = await cV.newPage();
  V.on('pageerror', (e) => errs.push('V ' + e.message));
  await login(V, 'ben@example.org', 'Gewitter-Laterne-83');
  for (const p of [A, B, V]) {
    const c = await p.createCDPSession();
    await c.send('Emulation.setFocusEmulationEnabled', { enabled: true });
  }

  const long = 'x'.repeat(1200);
  const created = await api(A, 'POST', '/api/boards', {
    name: 'Ersetzen',
    elements: [
      { id: 'n1', type: 'sticky', x: 0, y: 0, w: 200, h: 200, text: 'Apfel und apfel', fill: '#fff9b1', z: 1 },
      { id: 't1', type: 'text', x: 250, y: 0, w: 260, h: 40, text: 'Apfelbaum', fontSize: 24, align: 'left', z: 2 },
      { id: 'n2', type: 'sticky', x: 0, y: 250, w: 200, h: 200, text: 'Apfel gesperrt', fill: '#fff9b1', locked: true, z: 3 },
      { id: 'tb', type: 'table', x: 250, y: 250, w: 300, h: 100, rows: 2, cols: 2, fontSize: 14, cells: [['Apfel', '=A1'], ['x', 'Apfelsaft']], z: 4 },
      { id: 'c1', type: 'card', x: 600, y: 0, w: 300, h: 140, title: 'Apfel', description: 'Ein Apfel', z: 5 },
      { id: 'img1', type: 'image', x: 600, y: 250, w: 100, h: 100, src: PNG, alt: 'Roter Apfel', z: 6 },
      { id: 'img2', type: 'image', x: 750, y: 250, w: 100, h: 100, src: PNG, alt: `Zeile\neins ${long}`, z: 7 },
      { id: 'm1', type: 'shape', shape: 'pill', x: 0, y: 500, w: 200, h: 70, text: 'Apfel', mind: true, fill: '#ffffff', z: 8 },
      { id: 'n3', type: 'sticky', x: 300, y: 500, w: 200, h: 200, text: 'Hallo Welt', fill: '#fff9b1', z: 9 },
      { id: 's1', type: 'sticky', x: 600, y: 500, w: 200, h: 200, text: 'Notiz', fill: '#fff9b1', alt: 'gehört nicht hierher', z: 10 },
      { id: 't2', type: 'text', x: 0, y: 800, w: 400, h: 40, text: 'x', fontSize: 20, align: 'left', z: 11 },
      { id: 't3', type: 'text', x: 500, y: 800, w: 150, h: 40, text: '• Ein sehr langer Listenpunkt, der sicher umbricht', fontSize: 16, align: 'left', z: 12 },
    ],
  });
  const id = created.body.id;
  ok(created.status === 201 && !created.body.rejected.length, 'Board mit Testinhalt angelegt', created);
  await api(A, 'POST', `/api/boards/${id}/members`, { email: 'anna@example.org', role: 'editor' });
  await api(A, 'POST', `/api/boards/${id}/members`, { email: 'ben@example.org', role: 'viewer' });
  for (const p of [A, B, V]) await p.goto(BASE + '/board/' + id, { waitUntil: 'load' });
  await wait(2000);

  console.log('=== Bildbeschreibung: Server begrenzt und prüft');
  const img2 = await get(A, 'img2');
  ok(img2.alt.length === 1000 && img2.alt.startsWith('Zeile eins x'), 'Alternativtext: eine Zeile, höchstens 1000 Zeichen', img2.alt.slice(0, 20));
  ok((await get(A, 's1')).alt === undefined, 'Alternativtext nur an Bildern und Dateien');

  console.log('=== Suchen mit Optionen');
  await A.bringToFront();
  await ev(A, () => document.getElementById('stage').focus());
  await A.keyboard.down('Control');
  await A.keyboard.press('f');
  await A.keyboard.up('Control');
  await wait(200);
  ok(await ev(A, () => document.activeElement?.closest('#search-box') !== null), 'Strg+F öffnet die Suche');
  await A.keyboard.type('apfel');
  await wait(300);
  const hits = () => ev(A, async () => (await import('/js/core.js')).app.searchHits.slice().sort());
  ok(JSON.stringify(await hits()) === JSON.stringify(['c1', 'img1', 'm1', 'n1', 'n2', 't1', 'tb']), 'Treffer in allen Elementarten, auch im Alternativtext', await hits());
  await ev(A, () => document.querySelector('#search-box [aria-label="Optionen und Ersetzen"]').click());
  await wait(100);
  ok(await ev(A, () => !document.querySelector('#search-more').classList.contains('hidden')), 'Optionen und Ersetzen aufklappbar');
  await ev(A, () => document.querySelector('#search-box [data-opt="word"]').click());
  await wait(200);
  ok(!(await hits()).includes('t1'), 'Nur ganze Wörter: „Apfelbaum“ ist kein Treffer', await hits());
  await ev(A, () => document.querySelector('#search-box [data-opt="caseSens"]').click());
  await wait(200);
  const cased = await hits();
  ok(cased.includes('n1') && !cased.includes('c1'), 'Groß-/Kleinschreibung: „apfel“ trifft „Apfel und apfel“, nicht „Apfel“', cased);
  await ev(A, () => document.querySelector('#search-box [data-opt="caseSens"]').click());
  await wait(200);
  await ev(A, () => {
    const s = document.querySelector('#search-box .search-kind');
    s.value = 'card';
    s.dispatchEvent(new Event('change'));
  });
  await wait(200);
  ok(JSON.stringify(await hits()) === '["c1"]', 'Filter nach Elementart', await hits());
  await ev(A, () => {
    const s = document.querySelector('#search-box .search-kind');
    s.value = '';
    s.dispatchEvent(new Event('change'));
  });
  await wait(200);

  console.log('=== Alle ersetzen');
  await A.focus('#search-box .search-by');
  await A.keyboard.type('Birne');
  await clickText(A, '#search-box button', 'Alle ersetzen');
  await wait(300);
  const t = await toast(A);
  ok(/Stellen ersetzt/.test(t) && /1 Treffer lässt sich nicht ändern/.test(t), 'Meldung nennt Ersetztes und Gesperrtes', t);
  await idle(A, B);
  await wait(800);
  const state = async (p) => ({
    n1: (await get(p, 'n1')).text,
    t1: (await get(p, 't1')).text,
    n2: (await get(p, 'n2')).text,
    tb: (await get(p, 'tb')).cells,
    c1: [(await get(p, 'c1')).title, (await get(p, 'c1')).description],
    img1: (await get(p, 'img1')).alt,
    m1: (await get(p, 'm1')).text,
  });
  const want = { n1: 'Birne und Birne', t1: 'Apfelbaum', n2: 'Apfel gesperrt', tb: [['Birne', '=A1'], ['x', 'Apfelsaft']], c1: ['Birne', 'Ein Birne'], img1: 'Roter Birne', m1: 'Birne' };
  for (const [name, p] of [['bei A', A], ['bei B', B], ['beim Betrachter', V]]) {
    const s = await state(p);
    ok(JSON.stringify(s) === JSON.stringify(want), 'Ersetzt in Notiz, Karte, Zelle, Mindmap, Bildbeschreibung; Formel und Gesperrtes unverändert ' + name, s);
  }
  ok(JSON.stringify(await hits()) === '["n2"]', 'Danach trifft nur noch das Gesperrte', await hits());
  ok(/nicht änderbar/.test(await ev(A, () => document.querySelector('#search-box [role=status]').textContent)), 'Gesperrter Treffer ist als nicht änderbar gekennzeichnet');

  console.log('=== Rückgängig in einem Schritt');
  await A.keyboard.press('Escape');
  await wait(100);
  await ev(A, () => document.getElementById('stage').focus());
  await A.keyboard.down('Control');
  await A.keyboard.press('z');
  await A.keyboard.up('Control');
  await idle(A, B);
  await wait(800);
  const back = await state(B);
  ok(back.n1 === 'Apfel und apfel' && back.c1[0] === 'Apfel' && back.c1[1] === 'Ein Apfel' && back.tb[0][0] === 'Apfel' && back.img1 === 'Roter Apfel' && back.m1 === 'Apfel', 'Ein Strg+Z nimmt alles zurück', back);

  console.log('=== Ersetzen, während jemand im selben Text tippt');
  await ev(B, async () => {
    const c = await import('/js/core.js');
    c.setSelection([]);
    c.startEdit('n3', { selectAll: false });
    document.getElementById('editor').setSelectionRange(10, 10);
  });
  await A.bringToFront();
  await ev(A, async () => (await import('/js/ui.js')).openSearch());
  await A.keyboard.type('Welt');
  await A.evaluate(() => {
    const by = document.querySelector('#search-box .search-by');
    by.value = 'Erde';
    by.dispatchEvent(new Event('input'));
  });
  await Promise.all([
    B.keyboard.type(' und mehr', { delay: 60 }),
    (async () => {
      await wait(200);
      await clickText(A, '#search-box button', 'Alle ersetzen');
    })(),
  ]);
  await wait(500);
  await ev(B, async () => (await import('/js/core.js')).finishEdit());
  await idle(A, B);
  await wait(1200);
  const n3 = [(await get(A, 'n3')).text, (await get(B, 'n3')).text, (await get(V, 'n3')).text];
  ok(n3.every((x) => x === 'Hallo Erde und mehr'), 'Gleichzeitiges Tippen bleibt erhalten, Ersetzung kommt überall an', n3);
  await A.keyboard.press('Escape');

  console.log('=== Rechte: Ansehen ersetzt nicht');
  await V.bringToFront();
  await ev(V, async () => (await import('/js/ui.js')).openSearch());
  await V.keyboard.type('Apfel');
  await ev(V, () => document.querySelector('#search-box [aria-label="Optionen und Ersetzen"]').click());
  await wait(200);
  ok(await ev(V, () => !document.querySelector('#search-box .search-by') && !!document.querySelector('#search-box .search-kind')), 'Betrachter: Optionen ja, Ersetzen nein');
  await V.keyboard.press('Escape');

  console.log('=== Einzeltasten-Kürzel abschalten');
  await A.bringToFront();
  await ev(A, () => document.getElementById('btn-help').click());
  await wait(200);
  await ev(A, () => document.querySelector('[data-help="keys"]').click());
  await wait(100);
  ok(await ev(A, () => document.getElementById('single-keys')?.checked === true), 'Hilfe zeigt: Einzeltasten an');
  await ev(A, () => document.getElementById('single-keys').click());
  await wait(100);
  ok(/Ausgeschaltet/.test(await ev(A, () => document.getElementById('single-keys-note').textContent)), 'Hilfe zeigt: ausgeschaltet');
  await A.keyboard.press('Escape');
  await wait(200);
  const tool = () => ev(A, async () => (await import('/js/core.js')).app.tool);
  await ev(A, async () => {
    (await import('/js/core.js')).setSelection([]);
    document.getElementById('stage').focus();
  });
  await A.keyboard.press('n');
  await A.keyboard.press('?');
  await wait(150);
  ok((await tool()) === 'select' && !(await ev(A, () => !!document.querySelector('.modal-back'))), 'N und ? wirken nicht', await tool());
  await A.keyboard.down('Control');
  await A.keyboard.press('f');
  await A.keyboard.up('Control');
  await wait(150);
  ok(await ev(A, () => !document.getElementById('search-box').classList.contains('hidden')), 'Strg+F wirkt weiter');
  await A.keyboard.press('Escape');
  await A.reload({ waitUntil: 'load' });
  await wait(1500);
  ok(await ev(A, async () => (await import('/js/core.js')).app.settings.noSingleKeys === true), 'Einstellung bleibt nach dem Neuladen');
  await ev(A, async () => {
    const c = await import('/js/core.js');
    c.app.settings.noSingleKeys = false;
    c.saveSettings();
    document.getElementById('stage').focus();
  });
  await A.keyboard.press('n');
  await wait(100);
  ok((await tool()) === 'sticky', 'Wieder eingeschaltet: N wählt die Notiz', await tool());
  await A.keyboard.press('Escape');

  console.log('=== Listen im Text');
  await ev(A, async () => {
    const c = await import('/js/core.js');
    c.setTool('select');
    c.setSelection([]);
    c.startEdit('t2', { selectAll: true });
  });
  await A.keyboard.type('- Eins');
  await A.keyboard.press('Enter');
  await A.keyboard.type('Zwei');
  await A.keyboard.press('Tab');
  await A.keyboard.press('Enter');
  await A.keyboard.type('Drei');
  await A.keyboard.down('Shift');
  await A.keyboard.press('Tab');
  await A.keyboard.up('Shift');
  await A.keyboard.press('Enter');
  await A.keyboard.press('Enter');
  await A.keyboard.type('1. A');
  await A.keyboard.press('Enter');
  await A.keyboard.type('B');
  const edVal = await ev(A, () => document.getElementById('editor').value);
  ok(edVal === '• Eins\n  ◦ Zwei\n• Drei\n1. A\n2. B', 'Autoformat, Enter, Tab, Umschalt+Tab, leerer Punkt beendet die Liste, Nummern', edVal);
  await ev(A, async () => (await import('/js/core.js')).finishEdit());
  await idle(A, B);
  await wait(500);
  ok((await get(B, 't2')).text === edVal, 'Liste kommt als Klartext bei anderen an', (await get(B, 't2')).text);
  // Rückgängig in der Liste markiert nichts: Sonst überschriebe der nächste Buchstabe die ganze Liste
  await A.evaluate(async () => (await import('/js/core.js')).startEdit('t2', { selectAll: false }));
  await A.keyboard.press('Tab');
  await A.keyboard.down('Control');
  await A.keyboard.press('KeyZ');
  await A.keyboard.up('Control');
  await A.keyboard.type('x');
  const undone = await ev(A, () => document.getElementById('editor').value);
  ok(undone.startsWith('• Eins\n  ◦ Zwei') && undone.includes('x'), 'Strg+Z nach dem Einrücken lässt die Liste stehen', undone);
  await A.keyboard.press('Backspace');
  await A.keyboard.press('Escape');
  // Mitten in der Liste: Enter fügt einen Punkt ein und nummeriert die folgenden neu
  await ev(A, async () => {
    const c = await import('/js/core.js');
    c.startEdit('t2', { selectAll: false });
    const ed = document.getElementById('editor');
    const at = ed.value.indexOf('1. A') + 4;
    ed.setSelectionRange(at, at);
  });
  await A.keyboard.press('Enter');
  await A.keyboard.type('A2');
  const renum = await ev(A, () => document.getElementById('editor').value);
  ok(renum.endsWith('1. A\n2. A2\n3. B'), 'Einfügen mitten in der Liste nummeriert neu', renum);
  await ev(A, async () => (await import('/js/core.js')).finishEdit());
  const xs = await ev(A, () => [...document.querySelectorAll('g[data-id="t3"] tspan')].map((s) => Number(s.getAttribute('x'))));
  ok(xs.length >= 2 && xs.slice(1).every((x) => x > xs[0] + 5), 'Hängender Einzug: Folgezeilen beginnen unter dem Text', xs);

  console.log('=== Bildbeschreibung bearbeiten');
  await ev(A, async () => (await import('/js/core.js')).setSelection(['img1']));
  await wait(300);
  await ctxMore(A, 'Bildbeschreibung ändern');
  await A.waitForSelector('.modal-back input[type=text]');
  await ev(A, () => {
    const i = document.querySelector('.modal-back input[type=text]');
    i.value = '';
  });
  await A.type('.modal-back input[type=text]', 'Grüner Apfel');
  await A.keyboard.press('Enter');
  await idle(A, B);
  await wait(500);
  ok((await get(B, 'img1')).alt === 'Grüner Apfel', 'Bildbeschreibung geändert und verteilt', (await get(B, 'img1')).alt);
  const svg = await ev(A, () => {
    const g = document.querySelector('g[data-id="img1"]');
    return { title: g?.querySelector('title')?.textContent, label: g?.querySelector('image')?.getAttribute('aria-label') };
  });
  ok(svg.title === 'Grüner Apfel' && svg.label === 'Grüner Apfel', 'Bild trägt <title> und aria-label', svg);
  const exported = await ev(A, async () => {
    const r = await import('/js/render.js');
    const c = await import('/js/core.js');
    return r.renderSvgDocument([c.getEl('img1')]).svg;
  });
  ok(exported.includes('<title>Grüner Apfel</title>'), 'SVG-Export enthält die Beschreibung');
  await boardMenu(A, 'Elementliste');
  await wait(300);
  const items = await ev(A, () => [...document.querySelectorAll('.element-list button')].map((x) => x.textContent));
  ok(items.includes('Bild: Grüner Apfel'), 'Elementliste nennt die Beschreibung', items);
  ok(!items.some((x) => /Bild ohne Beschreibung/.test(x)), 'Kein Bild ohne Beschreibung', items);
  await A.keyboard.press('Escape');

  ok(!errs.length, 'keine Skriptfehler', errs);
  await b.close();
  console.log(f ? f + ' FEHLER' : 'ALLE OK');
  process.exit(f ? 1 : 0);
})().catch((e) => {
  console.log('ABBRUCH', e);
  process.exit(1);
});
