// Überschriften, Schrift einpassen und mitskalieren, Frames einzeln exportieren, Zellrahmen, Verbindungen als Liste, Voreinstellungen der Werkzeuge,
// Layout-Bausteine, eigene Formen, Bildsuche (nur der ausgeschaltete Zustand und der Dialog: Der Test fragt keinen fremden Dienst).
// Zwei Personen, eine über den Rückfall-Transport, dazu eine nur zum Ansehen. Gewartet wird auf Zustände, nicht auf Zeiten.
const fs = require('fs');
const path = require('path');
const { launch, BASE, TMP, pickMenu, ctxMore } = require('./lib');
let f = 0;
const ok = (c, m, x) => {
  console.log((c ? 'ok  ' : 'FAIL') + ' ' + m + (c || x === undefined ? '' : ' → ' + JSON.stringify(x).slice(0, 300)));
  if (!c) f++;
};
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const ev = (p, fn, ...a) => p.evaluate(fn, ...a);
const until = async (fn, ms = 15000) => {
  for (const end = Date.now() + ms; Date.now() < end; await wait(100)) {
    const v = await fn();
    if (v) return v;
  }
  return null;
};
const api = (p, method, url, body) => ev(p, async (method, url, body) => {
  const r = await fetch(url, { method, headers: { 'Content-Type': 'application/json', 'X-Vibeboard': '1' }, body: body ? JSON.stringify(body) : undefined });
  return { status: r.status, body: await r.json().catch(() => null) };
}, method, url, body);
const login = async (p, login, password) => {
  await p.goto(BASE + '/login', { waitUntil: 'networkidle0' });
  const r = await api(p, 'POST', '/api/auth/login', { login, password });
  if (r.status >= 300) throw new Error('login ' + login);
};

const CATCH_DOWNLOADS = `(() => {
  const blobs = new Map();
  const make = URL.createObjectURL.bind(URL);
  URL.createObjectURL = (b) => {
    const url = make(b);
    blobs.set(url, b);
    return url;
  };
  window.__files = [];
  const click = HTMLAnchorElement.prototype.click;
  HTMLAnchorElement.prototype.click = function () {
    if (this.download && blobs.has(this.href)) window.__files.push({ name: this.download, blob: blobs.get(this.href) });
    return click.call(this);
  };
})()`;

(async () => {
  const b = await launch();
  const errs = [];
  const A = await b.newPage();
  const B = await (await b.createBrowserContext()).newPage();
  const V = await (await b.createBrowserContext()).newPage();
  for (const [n, p] of [['A', A], ['B', B], ['V', V]]) {
    p.on('pageerror', (e) => errs.push(`${n} ${e.message}`));
    await p.evaluateOnNewDocument(CATCH_DOWNLOADS);
  }
  await login(A, 'admin@test.example', 'Rotkehlchen-Wolke-47');
  await login(B, 'anna@example.org', 'Gewitter-Laterne-83');
  await login(V, 'ben@example.org', 'Gewitter-Laterne-83');
  const id = (await api(A, 'POST', '/api/boards', { name: 'Formen' })).body.id;
  await api(A, 'POST', `/api/boards/${id}/members`, { email: 'anna@example.org', role: 'editor', notify: false });
  await api(A, 'POST', `/api/boards/${id}/members`, { email: 'ben@example.org', role: 'viewer', notify: false });
  const open = async (p, query = '') => {
    await p.goto(`${BASE}/board/${id}${query}`, { waitUntil: 'load' });
    await until(() => ev(p, async () => !!document.querySelector('#tools [data-tool=select]') && !!(await import('/js/core.js')).app.sync?.connected));
    await ev(p, () => document.querySelector('#empty-start .btn:last-child')?.click());
  };
  await open(A);
  await open(B, '?transport=poll');
  await open(V);
  await A.bringToFront();

  const all = (p) => ev(p, async () => JSON.parse(JSON.stringify([...(await import('/js/core.js')).app.els.values()])));
  const get = async (p, k) => (await all(p)).find((e) => e.id === k);
  const put = (p, els) => ev(p, async (els) => {
    const c = await import('/js/core.js');
    c.act(() => els.forEach((e) => c.setEl(e)));
  }, els);
  const select = (p, ...ids) => ev(p, async (ids) => (await import('/js/core.js')).setSelection(ids), ids);
  const chosen = (p) => ev(p, async () => [...(await import('/js/core.js')).app.sel]);
  const undo = (p) => ev(p, async () => (await import('/js/core.js')).undo());
  const tool = (p, t) => ev(p, async (t) => (await import('/js/core.js')).setTool(t), t);
  // Klick auf einen Knopf der Kontextleiste. Regler liegen in Zusatzzeilen, die sub öffnet.
  const bar = async (p, title, sub = null) => {
    const find = (title) => [...document.querySelectorAll('#ctxbar button')].some((x) => x.title === title);
    if (sub && !(await ev(p, find, title))) await ev(p, (s) => [...document.querySelectorAll('#ctxbar button')].find((x) => x.title === s).click(), sub);
    await p.waitForFunction(find, { timeout: 8000 }, title);
    await ev(p, (title) => [...document.querySelectorAll('#ctxbar button')].find((x) => x.title === title).click(), title);
  };
  const popButton = async (p, text) => {
    await p.waitForFunction((t) => [...document.querySelectorAll('.popover button')].some((x) => x.textContent.trim() === t), { timeout: 8000 }, text);
    await ev(p, (t) => [...document.querySelectorAll('.popover button')].find((x) => x.textContent.trim() === t).click(), text);
  };
  const files = (p, n) => until(() => ev(p, async (n) => {
    if (window.__files.length < n) return null;
    return Promise.all(window.__files.splice(0).map(async ({ name, blob }) => {
      const bytes = new Uint8Array(await blob.arrayBuffer());
      const img = name.endsWith('.png') ? await createImageBitmap(blob) : null;
      return { name, text: new TextDecoder('latin1').decode(bytes), w: img?.width, h: img?.height };
    }));
  }, n));
  const hex = (s) => [...s].map((c) => c.charCodeAt(0).toString(16).padStart(4, '0').toUpperCase()).join('');

  console.log('=== Überschriften und Schriftgröße');
  await put(A, [
    { id: 'f1', type: 'frame', x: 0, y: 0, w: 800, h: 450, title: 'Eins', fill: '#ffffff', order: 1, z: 1 },
    { id: 'f2', type: 'frame', x: 1000, y: 0, w: 400, h: 300, title: 'Zwei', fill: '#ffffff', order: 2, z: 2 },
    { id: 't1', type: 'text', x: 40, y: 40, w: 300, h: 38, text: 'Unsere Ziele', fontSize: 24, color: '#1a1a1a', align: 'left', z: 3 },
    { id: 's1', type: 'shape', shape: 'rect', x: 400, y: 200, w: 160, h: 80, text: 'Form', fontSize: 16, fill: '#ffffff', stroke: '#1a1a1a', strokeWidth: 2, z: 4 },
  ]);
  ok(await until(async () => (await all(B)).length === 4), 'Ausgangslage bei beiden');
  await select(A, 't1');
  await bar(A, 'Textart', 'Text');
  await pickMenu(A, 'Überschrift 2');
  const head = await until(async () => {
    const e = await get(B, 't1');
    return e?.level === 2 && e;
  });
  ok(head && head.fontSize === 40 && head.bold === true && head.h > 38, 'Überschrift 2 mit Größe und Fett, auch bei der anderen Person', head);
  await ev(A, async () => (await import('/js/ui.js')).showSidePanel('frames'));
  ok(await until(() => ev(A, () => document.querySelector('#sidepanel .outline-item[data-level="2"]')?.textContent === 'Unsere Ziele')), 'Gliederung nennt die Überschrift mit ihrer Ebene');
  await ev(A, async () => (await import('/js/ui.js')).toggleSidePanel('frames'));
  await bar(A, 'Schriftgröße', 'Text');
  await pickMenu(A, 'Auto');
  ok(await until(async () => (await get(B, 't1')).fontSize === 'auto'), 'Text passt seine Schrift ein');
  await undo(A);
  ok(await until(async () => (await get(B, 't1')).fontSize === 40), 'Rückgängig stellt die Größe wieder her');
  // Umschalt-Ziehen an der Ecke: Schrift der Form wächst mit
  await ev(A, async () => {
    const { app, applyView } = await import('/js/core.js');
    app.view = { x: 200, y: 150, z: 1 };
    applyView();
  });
  await select(A, 's1');
  // Bis zum nächsten Zeichnen steht dort noch der Griff der vorigen Auswahl: Gesucht ist der an der Ecke der Form (560, 280)
  const corner = await until(() => ev(A, () => {
    const g = [...document.querySelectorAll('#stage [data-handle="se"]')].find((x) => {
      const n = (k) => Number(x.getAttribute(k));
      return Math.abs(n('x') + n('width') / 2 - 560) < 1 && Math.abs(n('y') + n('height') / 2 - 280) < 1;
    });
    const r = g?.getBoundingClientRect();
    return r && r.width ? { x: r.x + r.width / 2, y: r.y + r.height / 2 } : null;
  }));
  ok(!!corner, 'Eckgriff gefunden');
  if (corner) {
    await A.mouse.move(corner.x, corner.y);
    await A.keyboard.down('Shift');
    await A.mouse.down();
    await A.mouse.move(corner.x + 160, corner.y + 80, { steps: 8 });
    await A.mouse.up();
    await A.keyboard.up('Shift');
    const big = await until(async () => {
      const e = await get(B, 's1');
      return e.w > 250 && e;
    });
    ok(big && big.fontSize > 24 && big.fontSize <= 34, 'Schrift der Form skaliert mit', big);
  }

  console.log('=== Frames einzeln exportieren');
  await select(A, 'f1');
  await ctxMore(A, 'Frame als PDF');
  const [pdf] = (await files(A, 1)) || [];
  ok(pdf && /Eins\.pdf$/.test(pdf.name) && (pdf.text.match(/\/Type \/Page\b/g) || []).length === 1, 'Ein Frame wird ein PDF mit einer Seite', pdf?.name);
  ok(pdf?.text.includes('FEFF' + hex('Unsere Ziele')) && !pdf.text.includes('FEFF' + hex('Zwei')), 'Überschrift als Lesezeichen, anderer Frame fehlt');
  await select(A, 'f1', 'f2');
  await ctxMore(A, 'Frames als PNG');
  const pngs = (await files(A, 2)) || [];
  ok(pngs.length === 2 && pngs[0].w === 1600 && pngs[0].h === 900 && pngs[1].w === 800 && pngs[1].h === 600, 'Je Frame ein Bild in seiner Größe', pngs.map((p) => [p.name, p.w, p.h]));

  console.log('=== Zellrahmen');
  await put(A, [{ id: 'tab', type: 'table', x: 0, y: 600, w: 300, h: 120, rows: 2, cols: 2, cells: [['a', 'b'], ['c', 'd']], fontSize: 14, z: 5 }]);
  await select(A, 'tab');
  await bar(A, 'Rahmen der Zellen');
  await popButton(A, 'Gestrichelt');
  await A.waitForSelector('.cell-borders [data-color="#ef4444"]');
  await ev(A, () => document.querySelector('.cell-borders [data-color="#ef4444"]').click());
  const edged = await until(async () => {
    const e = await get(B, 'tab');
    return e?.styles?.[1]?.[1]?.bc === '#ef4444' && e;
  });
  ok(edged && edged.styles.flat().length === 4 && edged.styles.flat().every((s) => s.bd === 'dashed' && s.bc === '#ef4444'), 'Farbe und Strichart gelten für alle Zellen, bei beiden', edged?.styles);
  ok(await until(() => ev(A, () => document.querySelectorAll('g[data-id="tab"] line[stroke="#ef4444"][stroke-dasharray]').length === 6)), 'Gezeichnet werden durchgehende Linien');
  await bar(A, 'Rahmen der Zellen');
  await popButton(A, 'Wie die Tabelle');
  ok(await until(async () => !JSON.stringify((await get(B, 'tab')).styles || []).includes('bc')), 'Zurück zur Farbe der Tabelle');

  console.log('=== Verbindungen als Liste');
  await put(A, [
    { id: 'n1', type: 'sticky', x: 500, y: 600, w: 120, h: 120, fill: '#fff9b1', text: 'Start', fontSize: 'auto', z: 6 },
    { id: 'n2', type: 'sticky', x: 800, y: 600, w: 120, h: 120, fill: '#fff9b1', text: 'Ziel', fontSize: 'auto', z: 7 },
    { id: 'c1', type: 'connector', from: { id: 'n1' }, to: { id: 'n2' }, routing: 'straight', stroke: '#1a1a1a', strokeWidth: 2, arrowEnd: true, label: 'dann', z: 8 },
  ]);
  ok(await until(async () => !!(await get(V, 'c1'))), 'Linie ist bei allen da');
  const list = (p) => until(() => ev(p, () => [...document.querySelectorAll('.connection-list .btn.block')].map((x) => x.textContent).join('|')));
  for (const [name, p] of [['bearbeiten', A], ['nur ansehen', V]]) {
    await p.bringToFront();
    await ev(p, () => document.activeElement?.blur?.());
    await select(p, 'n1');
    await p.keyboard.down('Control');
    await p.keyboard.press('Period');
    await p.keyboard.up('Control');
    const text = await list(p);
    ok(text === 'Führt zu Notiz: Ziel – Beschriftung: dann', `Strg+. nennt Richtung, Ziel und Beschriftung (${name})`, text);
    ok(await ev(p, () => !!document.activeElement.closest('.connection-list')), 'Der Fokus steht in der Liste');
    await p.keyboard.press('Enter');
    ok(await until(async () => (await chosen(p)).join() === 'n2' && await ev(p, () => !document.querySelector('.modal'))), 'Eingabe springt zum Ziel');
  }
  await A.bringToFront();

  console.log('=== Voreinstellungen der Werkzeuge');
  await select(A);
  await tool(A, 'sticky');
  await A.waitForSelector('.popover .preset-size select');
  await A.select('.popover .preset-size select', '32');
  await popButton(A, 'Aktuelle Einstellungen merken …');
  await A.waitForSelector('.modal input[type=text]');
  await A.type('.modal input[type=text]', 'Große Notiz');
  await A.keyboard.press('Enter');
  const saved = await until(async () => (await api(A, 'GET', '/api/auth/me/tool-presets')).body?.presets?.find((x) => x.name === 'Große Notiz'));
  ok(saved && saved.tool === 'sticky' && saved.settings.fontSize === 32, 'Voreinstellung liegt am Konto', saved);
  ok((await api(B, 'GET', '/api/auth/me/tool-presets')).body.presets.length === 0, 'Andere sehen sie nicht');
  await tool(A, 'select');
  await tool(A, 'sticky');
  await A.waitForSelector('.popover .preset-size select');
  await A.select('.popover .preset-size select', '14');
  await A.waitForSelector('.popover [data-preset]');
  await ev(A, () => document.querySelector('.popover [data-preset]').click());
  ok(await ev(A, async () => (await import('/js/core.js')).app.toolOpts.stickySize) === 32, 'Anwenden setzt die Vorgaben');
  await tool(A, 'select');
  await tool(A, 'text');
  ok(await ev(A, () => !document.querySelector('.popover')), 'Das Textwerkzeug öffnet von sich aus kein Fenster');
  await tool(A, 'select');

  console.log('=== Layout-Baustein');
  const before = (await all(A)).length;
  await ev(A, async () => (await import('/js/core.js')).app.emit('openLayoutBlocks'));
  await A.waitForSelector('.layout-blocks [data-block="1"]');
  await ev(A, () => document.querySelector('.layout-blocks [data-block="1"]').click());
  const added = await until(async () => {
    const list = await all(B);
    return list.length === before + 8 && list.filter((e) => e.groupId);
  });
  ok(added && added.length === 8 && new Set(added.map((e) => e.groupId)).size === 1, 'Baustein kommt als eine Gruppe an', added?.length);
  await undo(A);
  ok(await until(async () => (await all(B)).length === before), 'ein Schritt für Rückgängig');

  console.log('=== Eigene Formen');
  const svg = path.join(TMP, 'Blitz.svg');
  fs.writeFileSync(svg, '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 40 80" onload="window.pwned=1"><script>window.pwned=1</script><path d="M0 0h40v80z" fill="#e8590c"/></svg>');
  await ev(A, async () => (await import('/js/shapes-panel.js')).openShapesPanel());
  await A.waitForSelector('#own-shapes-upload:not([hidden])');
  const [chooser] = await Promise.all([A.waitForFileChooser({ timeout: 10000 }), A.click('#own-shapes-upload')]);
  await chooser.accept([svg]);
  await A.waitForSelector('.modal input[type=text]');
  await ev(A, () => {
    document.querySelector('.modal input[type=text]').value = 'Meine Zeichen';
    document.querySelector('.modal button[type=submit]').click();
  });
  ok(await until(() => ev(A, () => /Import abgeschlossen/.test(document.querySelector('.modal')?.textContent || ''))), 'Hochladen über das Panel');
  await A.keyboard.press('Escape');
  await A.waitForSelector('.own-pack .shape-group-head');
  await ev(A, () => document.querySelector('.own-pack .shape-group-head').click());
  await A.waitForSelector('.own-shape');
  const backs = await ev(A, () => {
    const back = () => getComputedStyle(document.querySelector('.own-shape img')).backgroundColor, was = document.documentElement.classList.contains('dark');
    document.documentElement.classList.remove('dark');
    const light = back();
    document.documentElement.classList.add('dark');
    const dark = back();
    document.documentElement.classList.toggle('dark', was);
    return [light, dark];
  });
  ok(backs[0] === 'rgba(0, 0, 0, 0)' && backs[1] === 'rgb(233, 236, 239)', 'Im dunklen Design liegen eigene Formen auf hellem Grund', backs);
  await ev(A, () => document.querySelector('.own-shape').click());
  const mine = await until(async () => (await all(B)).find((e) => e.type === 'image' && e.name === 'Blitz'));
  const drawn = mine ? Buffer.from(mine.src.split(',')[1], 'base64').toString() : '';
  ok(mine && mine.w === 60 && mine.h === 120 && /#e8590c/.test(drawn) && !/script|onload/.test(drawn), 'Auf dem Board liegt eine bereinigte Kopie als Bild', { mine: mine && [mine.w, mine.h], drawn });
  const pack = (await api(A, 'GET', '/api/own-shapes')).body.packs[0];
  ok((await api(B, 'GET', '/api/own-shapes')).body.packs.length === 0 && (await api(B, 'GET', `/api/own-shapes/${pack.id}`)).status === 404, 'Andere kommen nicht an das Paket');
  await api(A, 'DELETE', `/api/own-shapes/${pack.id}`);
  ok(!!(await get(B, mine?.id)), 'Nach dem Löschen des Pakets bleibt das Bild');
  ok(!(await ev(A, () => window.pwned)) && !(await ev(B, () => window.pwned)), 'Nichts aus der Datei wurde ausgeführt');

  console.log('=== Bildsuche');
  ok(!(await ev(A, async () => (await import('/js/core.js')).app.features.imageSearch)) && (await api(A, 'POST', `/api/boards/${id}/image-search`, { q: 'berg' })).status === 403, 'Von Haus aus aus');
  ok((await api(A, 'PUT', '/api/admin/settings', { images: { search: true } })).status === 400, 'Ohne Schlüssel nicht einzuschalten');
  const on = await api(A, 'PUT', '/api/admin/settings', { images: { search: true, pixabayKey: 'schluessel-0123456789' } });
  const shown = await api(A, 'GET', '/api/admin/settings');
  ok(on.status === 200 && shown.body.images.hasKey && !JSON.stringify(shown.body).includes('0123456789'), 'Der Schlüssel kommt nie zurück');
  await open(B);
  await B.bringToFront();
  await ev(B, async () => (await import('/js/core.js')).app.emit('openImageSearch', null));
  ok(await until(() => ev(B, () => /Pixabay/.test(document.querySelector('.image-search')?.textContent || ''))), 'Dialog nennt die Herkunft');
  await api(A, 'PUT', '/api/admin/settings', { images: { search: false, clearKey: true } });

  ok(!errs.length, 'keine Seitenfehler', errs);
  await b.close();
  process.exit(f ? 1 : 0);
})().catch((e) => {
  console.log('ABBRUCH ' + (e.stack || e));
  process.exit(1);
});
