// Arbeiten auf der Fläche: teilweise radieren, Mindmaps anordnen, mit der Tastatur von Element zu Element
const { launch, BASE } = require('./lib');
let f = 0;
const ok = (c, m, x) => {
  console.log((c ? 'ok  ' : 'FAIL') + ' ' + m + (c || x === undefined ? '' : ' → ' + JSON.stringify(x).slice(0, 260)));
  if (!c) f++;
};
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const api = (p, m, u, b) =>
  p.evaluate(
    async (m, u, b) => {
      const r = await fetch(u, {
        method: m,
        headers: { 'Content-Type': 'application/json', 'X-Vibeboard': '1' },
        body: b ? JSON.stringify(b) : undefined,
      });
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
const ev = (p, fn, ...a) => p.evaluate(fn, ...a);
const get = (p, id) =>
  ev(p, async (id) => {
    const c = await import('/js/core.js');
    return JSON.parse(JSON.stringify(c.getEl(id) || null));
  }, id);
// Weltpunkt → Bildschirmpunkt
const scr = (p, x, y) =>
  ev(p, async (x, y) => {
    const c = await import('/js/core.js');
    const r = c.stageRect();
    const s = c.toScreen(x, y);
    return { x: r.left + s.x, y: r.top + s.y };
  }, x, y);
(async () => {
  const b = await launch();
  const errs = [];
  const A = await b.newPage();
  await login(A, 'admin@test.example', 'Rotkehlchen-Wolke-47');
  A.on('pageerror', (e) => errs.push('A ' + e.message));
  const c2 = await b.createBrowserContext();
  const V = await c2.newPage();
  await login(V, 'ben@example.org', 'Gewitter-Laterne-83');
  V.on('pageerror', (e) => errs.push('V ' + e.message));
  const id = (await api(A, 'POST', '/api/boards', { name: 'Fläche' })).body.id;
  await api(A, 'POST', `/api/boards/${id}/members`, { email: 'ben@example.org', role: 'viewer' });
  await A.setViewport({ width: 1400, height: 900 });
  await V.setViewport({ width: 1400, height: 900 });
  await A.goto(BASE + '/board/' + id, { waitUntil: 'load' });
  await V.goto(BASE + '/board/' + id + '?transport=poll', { waitUntil: 'load' });
  await wait(1300);
  await A.bringToFront();
  await ev(A, () => document.querySelector('#empty-start .btn:last-child')?.click());
  await wait(300);
  const pens = (p) => ev(p, async () => {
    const c = await import('/js/core.js');
    return [...c.app.els.values()].filter((e) => e.type === 'pen').map((e) => ({ id: e.id, x: e.x, w: e.w, z: e.z, stroke: e.stroke })).sort((a, b) => a.x - b.x);
  });
  const put = (p, els) => ev(p, async (els) => {
    const c = await import('/js/core.js');
    c.app.view.x = 0;
    c.app.view.y = 0;
    c.app.view.z = 1;
    c.applyView();
    c.act(() => els.forEach((e) => c.setEl({ ...c.makeElement(e.type, 0, 0, {}), ...e })));
  }, els);
  const opts = (p, o) => ev(p, async (o) => {
    const c = await import('/js/core.js');
    Object.assign(c.app.toolOpts, o);
    c.syncEraserCursor();
    c.setTool('eraser');
    (await import('/js/menu.js')).closePop();
  }, o);
  const drag = async (p, x0, y0, x1, y1, steps = 1) => {
    const a = await scr(p, x0, y0), z = await scr(p, x1, y1);
    await p.mouse.move(a.x, a.y);
    await p.mouse.down();
    await p.mouse.move(z.x, z.y, { steps });
    await p.mouse.up();
    await wait(200);
  };
  const undo = (p) => ev(p, async () => (await import('/js/core.js')).undo());

  console.log('=== Radierer');
  const strokeEl = (id, y, o = {}) => ({ id, type: 'pen', x: 400, y, w: 400, h: 1, points: [[0, 0], [200, 0], [400, 0]], stroke: '#1a1a1a', strokeWidth: 4, opacity: 1, ...o });
  await put(A, [strokeEl('s1', 300), strokeEl('s2', 360, { locked: true })]);
  await opts(A, { eraser: 'part', eraserSize: 20 });
  ok((await ev(A, () => getComputedStyle(document.querySelector('#stage')).cursor)).includes('data:image/svg+xml'), 'Mauszeiger zeigt die Größe');
  // Schnell quer über beide Striche: ein einziger Mausschritt
  await drag(A, 600, 250, 600, 420);
  let list = await pens(A);
  ok(list.length === 3 && list.filter((e) => e.id === 's1').length === 1, 'Strich zerfällt in zwei Stücke, der gesperrte bleibt', list);
  const parts = list.filter((e) => e.id !== 's2');
  ok(parts.length === 2 && Math.abs(parts[0].w - 188) < 1.5 && Math.abs(parts[1].x - 612) < 1.5, 'Lücke so breit wie der Radierer', parts);
  await wait(900);
  ok((await pens(V)).length === 3, 'andere sehen beide Stücke');
  await undo(A);
  list = await pens(A);
  ok(list.length === 2 && list.find((e) => e.id === 's1').w === 400, 'ein Schritt Rückgängig', list);
  await drag(A, 390, 300, 810, 300, 5);
  ok((await pens(A)).length === 1, 'ganz überstrichen: Strich weg');
  await undo(A);
  await put(A, [{ id: 'lid', type: 'sticky', x: 500, y: 220, w: 200, h: 200, fill: '#fff9b1', text: '', z: 9000 }]);
  await wait(200);
  await drag(A, 600, 200, 600, 440);
  ok((await pens(A)).length === 2 && (await get(A, 's1')).w === 400, 'unter einer Notiz wird nichts wegradiert');
  await opts(A, { eraser: 'stroke' });
  ok((await ev(A, () => getComputedStyle(document.querySelector('#stage')).cursor)) === 'cell', 'ganze Striche: üblicher Mauszeiger');
  await drag(A, 450, 300, 451, 300);
  ok(!(await get(A, 's1')) && (await get(A, 's2')), 'ganzer Strich');
  await ev(A, async () => {
    const c = await import('/js/core.js');
    c.setTool('select');
    c.act(() => ['lid', 's2'].forEach((id) => c.deleteEl(id)));
  });

  console.log('=== Mindmap');
  const node = (id, x, y, o = {}) => ({ id, type: 'shape', shape: 'roundrect', mind: true, x, y, w: 180, h: 50, fill: '#ffffff', stroke: '#4262ff', text: id, fontSize: 16, ...o });
  const link = (from, to) => ({ id: `l-${to}`, type: 'connector', mind: true, from: { id: from }, to: { id: to }, routing: 'curve', arrowEnd: false, stroke: '#4262ff' });
  await put(A, [node('m0', 600, 400), node('m1', 900, 300), node('m2', 900, 420), node('m3', 900, 500), node('m11', 1200, 300), node('m12', 1200, 320), link('m0', 'm1'), link('m0', 'm2'), link('m0', 'm3'), link('m1', 'm11'), link('m1', 'm12')]);
  const arrange = (o) => ev(A, async (o) => (await import('/js/core.js')).mindArrange('m0', o), o);
  const boxes = async (p = A) => Object.fromEntries(await Promise.all(['m0', 'm1', 'm2', 'm3', 'm11', 'm12'].map(async (i) => [i, await get(p, i)])));
  await ev(A, async () => (await import('/js/core.js')).setSelection(['m2']));
  await wait(300);
  const entry = await ev(A, async () => {
    const c = await import('/js/core.js');
    const items = [];
    c.app.emit('ctxItems', items, c.selectedEls(), { locked: false, one: c.getEl('m2') });
    items.find((i) => i.icon === 'mindmap')?.onClick(document.querySelector('#ctxbar'));
    return [...document.querySelectorAll('.menu [role=menuitemcheckbox]')].map((e) => e.getAttribute('aria-checked'));
  });
  ok(entry.join() === 'true,false,false,false', 'Menü zeigt Richtung und Automatik', entry);
  await ev(A, () => document.querySelectorAll('.menu [role=menuitemcheckbox]')[2].click());
  await wait(200);
  let m = await boxes();
  ok(m.m0.x === 600 && m.m0.y === 400 && m.m0.mindDir === 'down', 'Hauptthema bleibt liegen', m.m0);
  ok(m.m1.y === 510 && m.m2.y === 510 && m.m1.x < m.m2.x && m.m2.x < m.m3.x && m.m11.y === 620 && m.m12.x === m.m11.x + 204, 'nach unten geordnet, Reihenfolge bleibt', m);
  await undo(A);
  m = await boxes();
  ok(!m.m0.mindDir && m.m1.x === 900 && m.m12.y === 320, 'ein Schritt Rückgängig');
  await arrange({ dir: 'right', auto: true });
  m = await boxes();
  ok(m.m12.y === m.m11.y + 74 && m.m0.mindAuto === true, 'nach rechts, ohne Überlappung', m);
  // Automatik: neuer Knoten, Größe, Löschen und Ziehen
  const y3 = m.m3.y;
  await ev(A, async () => {
    const c = await import('/js/core.js');
    c.mindAddChild(c.getEl('m2'));
  });
  await wait(100);
  await A.keyboard.type('neu');
  await A.keyboard.press('Escape');
  await ev(A, async () => (await import('/js/core.js')).finishEdit());
  await ev(A, async () => {
    const c = await import('/js/core.js');
    c.act(() => c.updateEl('m2', { h: 150 }));
  });
  m = await boxes();
  ok(m.m3.y === m.m2.y + 174 && m.m3.y > y3, 'größerer Knoten schafft sich Platz', m);
  await ev(A, async () => {
    const c = await import('/js/core.js');
    c.act(() => c.setEl({ ...c.getEl('m3'), y: -500 }));
  });
  m = await boxes();
  ok(m.m3.y < m.m1.y && m.m1.y < m.m2.y && m.m3.x === m.m1.x, 'verschobener Ast reiht sich neu ein', m);
  await ev(A, async () => {
    const c = await import('/js/core.js');
    c.toggleFold(['m1'], true);
  });
  const folded = await boxes();
  ok(folded.m2.y - folded.m1.y === 74 && folded.m12.y - folded.m1.y === m.m12.y - m.m1.y, 'eingeklappter Ast braucht nur den Platz seines Knotens und nimmt ihn mit', f);
  await wait(1200);
  const v = await boxes(V);
  ok(['m1', 'm2', 'm3'].every((i) => v[i].y === folded[i].y) && v.m0.mindAuto === true, 'andere sehen dieselbe Anordnung', v);
  const before = JSON.stringify(v);
  await ev(V, async () => (await import('/js/core.js')).mindArrange('m0', { dir: 'down' }));
  ok(JSON.stringify(await boxes(V)) === before, 'nur Ansehen: ordnet nichts');
  // Gleichzeitig: Nach dem Rückgängigmachen ordnet sich ein, was inzwischen von anderen kam
  await ev(A, async () => {
    const c = await import('/js/core.js');
    c.act(() => c.updateEl('m2', { h: 300 }));
    c.applyRemoteOp({ op: 'upsert', el: { ...c.makeElement('shape', 0, 0, {}), id: 'mx', mind: true, x: 900, y: 9000, w: 180, h: 50, text: 'fremd' } });
    c.applyRemoteOp({ op: 'upsert', el: { ...c.makeElement('connector', 0, 0, {}), id: 'l-mx', mind: true, from: { id: 'm0' }, to: { id: 'mx' } } });
    c.undo();
  });
  const [m2, mx] = [await get(A, 'm2'), await get(A, 'mx')];
  ok(m2.h === 150 && mx.y === m2.y + 174, 'Rückgängig ordnet neu, wenn andere etwas angelegt haben', { m2, mx });
  // Leer verworfener Knoten: Knickpunkte bleiben, kein Schritt im Verlauf
  const empty = await ev(A, async () => {
    const c = await import('/js/core.js');
    c.act(() => ['mx', 'l-mx'].forEach((k) => c.deleteEl(k)));
    c.act(() => c.updateEl('l-m2', { waypoints: [{ x: 850, y: 100 }] }));
    const state = () => JSON.stringify([...c.app.els.values()].sort((a, b) => (a.id < b.id ? -1 : 1)));
    const was = state();
    c.mindAddChild(c.getEl('m0'));
    c.finishEdit();
    const same = state() === was;
    c.undo();
    return { same, undone: !c.getEl('l-m2').waypoints?.length };
  });
  ok(empty.same && empty.undone, 'leerer Knoten hinterlässt nichts', empty);
  // Gesperrtes Hauptthema: Die Automatik ruht
  const rest = await ev(A, async () => {
    const c = await import('/js/core.js');
    c.act(() => c.updateEl('m0', { locked: true }));
    c.act(() => c.updateEl('m2', { x: 1500 }));
    const x = c.getEl('m2').x;
    c.undo();
    c.undo();
    return { x, locked: !!c.getEl('m0').locked };
  });
  ok(rest.x === 1500 && !rest.locked, 'gesperrtes Hauptthema: keine Automatik', rest);
  await wait(900);
  await A.reload({ waitUntil: 'load' });
  await wait(1300);
  m = await boxes();
  ok(m.m0.mindDir === 'right' && m.m0.mindAuto === true && m.m2.y === folded.m2.y, 'nach dem Neuladen gleich', m.m0);
  await ev(A, async () => {
    const c = await import('/js/core.js');
    c.act(() => [...c.app.els.keys()].forEach((k) => c.deleteEl(k)));
  });

  console.log('=== Von Element zu Element');
  const note = (id, x, y) => ({ id, type: 'sticky', x, y, w: 100, h: 100, fill: '#fff9b1', text: 'Notiz ' + id });
  await put(A, [{ id: 'fr', type: 'frame', x: 300, y: 200, w: 400, h: 300, title: 'Ideen' }, note('n1', 320, 250), note('n2', 500, 250), note('n3', 320, 380), note('n4', 800, 250)]);
  await wait(1000);
  for (const [p, who] of [[A, 'Bearbeiten'], [V, 'nur Ansehen']]) {
    await p.bringToFront();
    await ev(p, async () => {
      const c = await import('/js/core.js');
      c.app.view.x = c.app.view.y = 0;
      c.app.view.z = 1;
      c.applyView();
      c.setSelection(['n1']);
      c.stage.focus();
    });
    const sel = () => ev(p, async () => [...(await import('/js/core.js')).app.sel].join());
    const press = async (...keys) => {
      for (const k of keys.slice(0, -1)) await p.keyboard.down(k);
      await p.keyboard.press(keys.at(-1));
      for (const k of keys.slice(0, -1)) await p.keyboard.up(k);
      await wait(60);
      return sel();
    };
    ok((await press('Control', 'ArrowRight')) === 'n2', who + ': rechter Nachbar');
    ok((await press('Control', 'ArrowRight')) === 'n4', who + ': über den Rand des Frames hinaus');
    ok((await press('Control', 'ArrowLeft')) === 'fr', who + ': von außen zuerst der Frame');
    ok((await press('Alt', 'Enter')) === 'n1', who + ': in den Frame hinein');
    ok((await press('Control', 'ArrowDown')) === 'n3', who + ': unterer Nachbar');
    ok((await press('Alt', 'Shift', 'Enter')) === 'fr', who + ': zum Frame zurück');
    ok((await press('Alt', 'PageDown')) === 'n1' && (await press('Alt', 'PageDown')) === 'n2' && (await press('Alt', 'PageUp')) === 'n1', who + ': Leserichtung');
    const live = await ev(p, () => [...document.querySelectorAll('.sr-only[role=status]')].map((e) => e.textContent).join('|'));
    ok(live.includes('Notiz n1') && live.includes('Ideen'), who + ': Ansage nennt Element und Frame', live);
    await press('Alt', 'i');
    ok(/5/.test(await ev(p, () => document.querySelector('#toast')?.textContent || '')), who + ': Überblick', await ev(p, () => document.querySelector('#toast')?.textContent));
    const pos = await get(p, 'n1');
    ok(pos.x === 320 && pos.y === 250, who + ': nichts verschoben');
  }
  ok(!errs.length, 'keine Seitenfehler', errs);
  await b.close();
  process.exit(f ? 1 : 0);
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
