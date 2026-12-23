// Umwandeln, Frame aus Elementen, Form in Linie, Inhalte leeren, Notizformat, Eckenradius, Lasso, Zoom-Werkzeug, gerade Striche,
// Hintergrundfarbe. Zwei Personen, eine über den Rückfall-Transport, dazu eine nur zum Ansehen. Gewartet wird auf Zustände, nicht auf Zeiten.
const { launch, BASE, pickMenu, boardMenu, ctxMore } = require('./lib');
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

(async () => {
  const b = await launch();
  const errs = [];
  const A = await b.newPage();
  const B = await (await b.createBrowserContext()).newPage();
  const V = await (await b.createBrowserContext()).newPage();
  for (const [n, p] of [['A', A], ['B', B], ['V', V]]) p.on('pageerror', (e) => errs.push(`${n} ${e.message}`));
  await login(A, 'admin@test.example', 'Rotkehlchen-Wolke-47');
  await login(B, 'anna@example.org', 'Gewitter-Laterne-83');
  await login(V, 'ben@example.org', 'Gewitter-Laterne-83');
  const id = (await api(A, 'POST', '/api/boards', { name: 'Umwandeln' })).body.id;
  await api(A, 'POST', `/api/boards/${id}/members`, { email: 'anna@example.org', role: 'editor', notify: false });
  await api(A, 'POST', `/api/boards/${id}/members`, { email: 'ben@example.org', role: 'viewer', notify: false });
  const open = async (p, query = '') => {
    await p.goto(`${BASE}/board/${id}${query}`, { waitUntil: 'load' });
    // Bereit ist das Board, wenn die Werkzeuge stehen und der Abgleich verbunden ist
    await until(() => ev(p, async () => !!document.querySelector('#tools [data-tool=select]') && !!(await import('/js/core.js')).app.sync?.connected));
    await ev(p, () => document.querySelector('#empty-start .btn:last-child')?.click());
  };
  await open(A);
  await open(B, '?transport=poll');
  await open(V);
  await A.bringToFront();

  const all = (p) => ev(p, async () => JSON.parse(JSON.stringify([...(await import('/js/core.js')).app.els.values()])));
  const get = async (p, k) => (await all(p)).find((e) => e.id === k);
  const state = (p) => ev(p, async () => {
    const { app } = await import('/js/core.js');
    return { sel: [...app.sel].sort(), tool: app.tool, z: app.view.z, background: app.session.background || null };
  });
  const put = (p, els) => ev(p, async (els) => {
    const c = await import('/js/core.js');
    c.act(() => els.forEach((e) => c.setEl(e)));
  }, els);
  const select = (p, ...ids) => ev(p, async (ids) => (await import('/js/core.js')).setSelection(ids), ids);
  const undo = (p) => ev(p, async () => (await import('/js/core.js')).undo());
  const tool = (p, t) => ev(p, async (t) => (await import('/js/core.js')).setTool(t), t);
  // Feste Ansicht: Board-Punkt (0, 0) liegt bei (300, 200)
  const home = (p) => ev(p, async () => {
    const { app, applyView } = await import('/js/core.js');
    app.view = { x: 300, y: 200, z: 1 };
    applyView();
  });
  const drag = async (p, points, z = 1) => {
    const at = ([x, y]) => [300 + x * z, 200 + y * z];
    await p.mouse.move(...at(points[0]));
    await p.mouse.down();
    for (const q of points.slice(1)) await p.mouse.move(...at(q), { steps: 6 });
    await p.mouse.up();
  };
  const dialog = (p) => p.waitForSelector('.modal .form');
  const press = (p, sel) => ev(p, (sel) => [...document.querySelectorAll('.modal')].at(-1).querySelector(sel).click(), sel);
  const noDialog = (p) => until(() => ev(p, () => !document.querySelector('.modal')));

  console.log('=== Umwandeln');
  await home(A);
  await put(A, [
    { id: 'notiz1', type: 'sticky', x: 0, y: 0, w: 160, h: 160, z: 1, fill: '#ffcee0', text: 'Fett und mehr', runs: [{ s: 0, e: 4, b: true }], fontSize: 'auto', author: 'Kim', tags: ['eins'] },
    { id: 'notiz2', type: 'sticky', x: 300, y: 0, w: 160, h: 160, z: 2, fill: '#fff9b1', text: 'Zweite', fontSize: 'auto' },
    { id: 'linie1', type: 'connector', from: { id: 'notiz1' }, to: { id: 'notiz2' }, routing: 'straight', stroke: '#e03131', strokeWidth: 4, dash: true, label: 'ja', z: 3 },
  ]);
  ok(await until(async () => (await all(B)).length === 3), 'Ausgangslage bei beiden');
  const { author } = await get(B, 'notiz1'); // Der Server ersetzt den genannten Namen durch den eigenen
  await select(A, 'notiz1', 'notiz2');
  await ctxMore(A, 'In Form umwandeln');
  const shaped = await until(async () => {
    const e = await get(B, 'notiz1');
    return e?.type === 'shape' && (await get(B, 'notiz2')).type === 'shape' && e;
  });
  ok(shaped && shaped.runs?.length === 1 && shaped.tags?.[0] === 'eins' && author && shaped.author === author && shaped.fill === '#ffcee0', 'Notizen werden Formen, Inhalt bleibt, ohne Rückfrage', shaped);
  ok(!(await ev(A, () => document.querySelector('.modal'))) && (await get(A, 'linie1')).from.id === 'notiz1', 'Verbinder hängt weiter daran');
  await undo(A);
  ok(await until(async () => (await get(B, 'notiz1')).type === 'sticky' && (await get(B, 'notiz2')).type === 'sticky'), 'ein Schritt für Rückgängig, bei beiden');
  await select(A, 'notiz1');
  await ctxMore(A, 'In Text umwandeln');
  await dialog(A);
  ok(await ev(A, () => /Schlagwörter/.test(document.querySelector('.modal').textContent)), 'Verlust steht in der Rückfrage');
  await press(A, '.btn:not(.primary)');
  await noDialog(A);
  ok((await get(A, 'notiz1')).type === 'sticky', 'Abbrechen ändert nichts');
  await ctxMore(A, 'In Text umwandeln');
  await dialog(A);
  await press(A, '.btn.primary');
  const text = await until(async () => {
    const e = await get(B, 'notiz1');
    return e?.type === 'text' && e;
  });
  ok(text && text.text === 'Fett und mehr' && !text.tags && typeof text.fontSize === 'number', 'nach Zustimmung ein Text', text);
  await undo(A);
  await until(async () => (await get(B, 'notiz1')).type === 'sticky');

  console.log('=== Gesperrt: ganz oder gar nicht');
  await select(A, 'notiz1', 'notiz2');
  await ev(A, () => document.querySelector('#ctxbar [data-more]').click());
  await A.waitForSelector('.popover [role^=menuitem]');
  await ev(B, async () => {
    const c = await import('/js/core.js');
    c.act(() => c.updateEl('notiz2', { locked: true }));
  });
  await until(async () => (await get(A, 'notiz2')).locked);
  if (!(await ev(A, () => document.querySelector('.popover [role^=menuitem]')))) await ev(A, () => document.querySelector('#ctxbar [data-more]').click());
  await pickMenu(A, 'In Form umwandeln');
  ok(await until(() => ev(A, () => /Nichts geändert/.test(document.getElementById('toast')?.textContent || document.body.textContent))), 'Meldung statt halber Umwandlung');
  ok((await get(A, 'notiz1')).type === 'sticky' && (await get(A, 'notiz2')).type === 'sticky', 'beide unverändert');
  await ev(B, async () => {
    const c = await import('/js/core.js');
    c.act(() => c.updateEl('notiz2', { locked: false }));
  });
  await until(async () => !(await get(A, 'notiz2')).locked);

  console.log('=== Zu Frame machen');
  await select(A, 'notiz2');
  await ctxMore(A, 'Zu Frame machen');
  ok(await until(async () => {
    const e = await get(B, 'notiz2');
    return e?.type === 'frame' && e.title === 'Zweite' && !('text' in e);
  }), 'Text wird Name', await get(B, 'notiz2'));
  await ctxMore(A, 'Format', 'Letter Hochformat');
  ok(await until(async () => (await get(B, 'notiz2')).w === 816 && (await get(B, 'notiz2')).h === 1056), 'Letter hoch', await get(B, 'notiz2'));
  await undo(A);
  await undo(A);
  ok(await until(async () => (await get(B, 'notiz2')).type === 'sticky' && (await get(B, 'notiz2')).w === 160), 'zurück zur Notiz');

  console.log('=== Form in Linie');
  await select(A);
  await home(A);
  await ev(A, async () => {
    (await import('/js/core.js')).app.toolOpts.shape = 'diamond';
  });
  await tool(A, 'shape');
  await A.mouse.click(300 + 230, 200 + 80);
  const parts = await until(async () => {
    const list = await all(B);
    return list.filter((e) => e.type === 'connector').length === 2 && list;
  });
  const node = parts?.find((e) => e.type === 'shape');
  const [l1, l2] = [parts?.find((e) => e.id === 'linie1'), parts?.find((e) => e.type === 'connector' && e.id !== 'linie1')];
  ok(node?.shape === 'diamond' && l1?.from.id === 'notiz1' && l1.to.id === node.id && l2?.from.id === node.id && l2.to.id === 'notiz2', 'Klick auf die Linie teilt sie', [node, l1, l2]);
  ok(l2?.stroke === '#e03131' && l2.dash === true && [l1, l2].filter((l) => l.label === 'ja').length === 1, 'Stil an beiden, Beschriftung einmal');
  await A.keyboard.press('Escape');
  await until(() => ev(A, async () => !(await import('/js/core.js')).app.editing));
  await undo(A);
  ok(await until(async () => (await all(B)).length === 3 && (await get(B, 'linie1')).to.id === 'notiz2'), 'ein Schritt für Rückgängig', (await all(B)).map((e) => e.id));
  await select(A, 'linie1');
  await ctxMore(A, 'Form einfügen', 'Ellipse');
  ok(await until(async () => (await all(B)).some((e) => e.shape === 'ellipse')), 'auch über das Menü, ohne Maus auf der Fläche');
  await until(() => ev(A, async () => !!(await import('/js/core.js')).app.editing));
  await A.keyboard.press('Escape');
  await until(() => ev(A, async () => !(await import('/js/core.js')).app.editing));
  await undo(A);
  await until(async () => (await all(B)).length === 3);

  console.log('=== Inhalt leeren');
  await ev(B, async () => (await import('/js/core.js')).app.sync.op({ op: 'react', id: 'notiz1', emoji: '👍' }));
  ok(await until(async () => (await get(A, 'notiz1')).reactions), 'Reaktion von B kommt an');
  await select(A, 'notiz1', 'notiz2');
  await ctxMore(A, 'Inhalt leeren');
  await dialog(A);
  ok(await ev(A, () => [...document.querySelectorAll('.clear-content input')].map((i) => i.name).join() === 'text,tags,reactions' && document.querySelector('.clear-content .primary').disabled), 'nur Vorhandenes, nichts vorgewählt');
  await ev(A, () => ['tags', 'reactions'].forEach((n) => document.querySelector(`.clear-content input[name=${n}]`).click()));
  await press(A, '.btn.primary');
  ok(await until(async () => {
    const [x, y] = [await get(A, 'notiz1'), await get(B, 'notiz1')];
    return [x, y].every((e) => !e.tags?.length && !e.reactions && e.text === 'Fett und mehr');
  }), 'Schlagwörter und Reaktionen weg, Text bleibt, bei beiden', await get(B, 'notiz1'));

  console.log('=== Notizformat und Eckenradius');
  await select(A, 'notiz1', 'notiz2');
  await ctxMore(A, 'Form der Notiz', 'Rechteckig');
  ok(await until(async () => {
    const e = await get(B, 'notiz1');
    return Math.abs(e.w / e.h - 1.6) < 0.03;
  }), 'Notizen werden rechteckig', await get(B, 'notiz1'));
  await put(A, [{ id: 'eck', type: 'shape', shape: 'rect', x: 0, y: 300, w: 200, h: 100, z: 5, fill: '#ffffff', stroke: '#1a1a1a', strokeWidth: 2, text: '' }]);
  await select(A, 'eck');
  await ctxMore(A, 'Eckenradius');
  await A.waitForSelector('.popover .opacity-row input');
  await ev(A, () => {
    const r = document.querySelector('.popover .opacity-row input');
    for (const v of [10, 25]) {
      r.value = v;
      r.dispatchEvent(new Event('input', { bubbles: true }));
    }
    r.dispatchEvent(new Event('change', { bubbles: true }));
  });
  ok(await until(async () => (await get(B, 'eck'))?.radius === 25) && await until(() => ev(B, () => !!document.querySelector('#world g[data-id="eck"] rect[rx="25"]'))), 'Radius kommt an', await get(B, 'eck'));
  await undo(A);
  ok(await until(async () => (await get(B, 'eck')).radius === undefined), 'ein Zug, ein Schritt', await get(B, 'eck'));
  await A.keyboard.press('Escape');

  console.log('=== Lasso');
  await put(A, [0, 1, 2].map((i) => ({ id: 'q' + i, type: 'shape', shape: 'rect', x: i * 150, y: 450, w: 100, h: 60, z: 10 + i, fill: '#a6ccf5', stroke: 'none', text: '' })));
  await select(A);
  await home(A);
  await A.keyboard.press('q');
  ok((await state(A)).tool === 'lasso', 'Taste Q');
  // Umfährt q0 und q1 ganz, q2 nur zur Hälfte
  await drag(A, [[-15, 435], [350, 435], [350, 525], [-15, 525], [-15, 440]]);
  let s = await state(A);
  ok(s.sel.join() === 'q0,q1' && s.tool === 'select', 'ab 90 % im Bereich, danach Auswahlwerkzeug', s);

  console.log('=== Gerade Striche');
  await select(A);
  await tool(A, 'highlighter');
  await A.mouse.move(300 + 520, 200 + 100);
  await A.mouse.down();
  await A.keyboard.down('Shift');
  await A.mouse.move(300 + 600, 200 + 130, { steps: 5 });
  await A.mouse.move(300 + 720, 200 + 104, { steps: 5 });
  await A.mouse.up();
  await A.keyboard.up('Shift');
  const stroke = await until(async () => (await all(B)).find((e) => e.type === 'pen'));
  ok(stroke?.points.length === 2 && stroke.h <= 1.5 && Math.abs(stroke.w - 200) < 2, 'Umschalt zeichnet gerade und rastet ein', stroke);

  console.log('=== Bereich vergrößern, auch beim Ansehen');
  await V.bringToFront();
  await home(V);
  await V.keyboard.press('z');
  ok((await state(V)).tool === 'zoom', 'Taste Z für Ansehende');
  await drag(V, [[0, 0], [160, 100]]);
  ok(await until(async () => (await state(V)).z > 3), 'aufgezogener Bereich füllt die Ansicht', await state(V));
  ok((await state(V)).tool === 'zoom' && !(await V.$('#tools [data-tool=lasso]')), 'Werkzeug bleibt, Lasso fehlt hier');
  await V.keyboard.press('Escape');

  console.log('=== Hintergrundfarbe');
  await A.bringToFront();
  const plain = await ev(A, () => getComputedStyle(document.getElementById('stage')).backgroundColor);
  await put(A, [{ id: 'frei', type: 'text', x: 520, y: 200, w: 200, h: 40, z: 30, text: 'Automatisch', fontSize: 24, color: '#1a1a1a' }]);
  await boardMenu(A, 'Hintergrundfarbe');
  await A.waitForSelector('.popover .color-panel input[type=color]');
  await ev(A, () => {
    const i = document.querySelector('.popover .color-panel input[type=color]');
    i.value = '#10203a';
    i.dispatchEvent(new Event('input', { bubbles: true }));
  });
  for (const [n, p] of [['A', A], ['B', B], ['V', V]]) {
    ok(await until(async () => (await state(p)).background === '#10203a' && await ev(p, () => getComputedStyle(document.getElementById('stage')).backgroundColor === 'rgb(16, 32, 58)')), `${n} sieht die Farbe`, await state(p));
  }
  await A.keyboard.press('Escape');
  const shown = await until(() => ev(B, () => {
    const t = document.querySelector('#world g[data-id="frei"] text');
    return t && t.outerHTML;
  }));
  ok(shown && !shown.includes('#1a1a1a'), 'automatische Schrift wird hell', shown);
  const svg = await ev(A, async () => {
    const { svgString } = await import('/js/exporter.js');
    const { boardBackground } = await import('/js/util.js');
    const { app } = await import('/js/core.js');
    return svgString([...app.els.values()], { board: boardBackground(app.session) });
  });
  ok(svg.includes('#10203a'), 'SVG trägt sie');
  const denied = await ev(V, async (id) => {
    const { app } = await import('/js/core.js');
    const r = await fetch(`/api/boards/${id}/ops`, { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Vibeboard': '1' }, body: JSON.stringify({ clientId: app.sync.clientId, ops: [{ op: 'background', background: '#ff0000' }] }) });
    return r.status;
  }, id);
  ok(denied === 403 && (await state(A)).background === '#10203a', 'Ansehende ändern sie nicht', denied);
  ok(!(await ev(V, () => {
    document.getElementById('btn-board-menu').click();
    return [...document.querySelectorAll('.popover .mi-label')].some((x) => x.textContent.includes('Hintergrundfarbe'));
  })), 'und sehen den Menüpunkt nicht');
  await open(B, '?transport=poll');
  ok(await until(async () => (await state(B)).background === '#10203a'), 'bleibt nach dem Neuladen');
  await boardMenu(A, 'Hintergrundfarbe');
  await A.waitForSelector('#board-color-reset');
  await ev(A, () => document.getElementById('board-color-reset').click());
  ok(await until(async () => !(await state(B)).background) && await until(() => ev(A, (c) => getComputedStyle(document.getElementById('stage')).backgroundColor === c, plain)), 'zurück zum Standard');

  ok(!errs.length, 'keine Seitenfehler', errs);
  await b.close();
  process.exit(f ? 1 : 0);
})().catch((e) => {
  console.log('ABBRUCH ' + (e.stack || e));
  process.exit(1);
});
