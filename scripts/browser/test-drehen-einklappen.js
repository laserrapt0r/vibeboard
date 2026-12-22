// Drehen von Elementen und eingeklappte Mindmap-Äste: zwei Personen (eine über Long-Polling), dazu eine, die nur ansieht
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
const near = (a, b, d = 1.5) => Math.abs(a - b) <= d;
const shown = (p, id) => ev(p, (id) => !!document.querySelector(`#world g[data-id="${id}"]`), id);

(async () => {
  const b = await launch();
  const errs = [];
  const A = await b.newPage();
  await login(A, 'admin@test.example', 'Rotkehlchen-Wolke-47');
  A.on('pageerror', (e) => errs.push('A ' + e.message));
  const c2 = await b.createBrowserContext();
  const B = await c2.newPage();
  await login(B, 'anna@example.org', 'Gewitter-Laterne-83');
  B.on('pageerror', (e) => errs.push('B ' + e.message));
  const c3 = await b.createBrowserContext();
  const V = await c3.newPage();
  await login(V, 'ben@example.org', 'Gewitter-Laterne-83');
  V.on('pageerror', (e) => errs.push('V ' + e.message));

  const id = (await api(A, 'POST', '/api/boards', { name: 'Drehen' })).body.id;
  await api(A, 'POST', `/api/boards/${id}/members`, { email: 'anna@example.org', role: 'editor' });
  await api(A, 'POST', `/api/boards/${id}/members`, { email: 'ben@example.org', role: 'viewer' });
  await A.setViewport({ width: 1400, height: 900 });
  await A.goto(BASE + '/board/' + id, { waitUntil: 'load' });
  await B.goto(BASE + '/board/' + id + '?transport=poll', { waitUntil: 'load' });
  await V.goto(BASE + '/board/' + id, { waitUntil: 'load' });
  await wait(1300);
  await A.bringToFront();
  await ev(A, () => document.querySelector('#empty-start .btn:last-child')?.click());
  await wait(300);

  console.log('=== Drehen mit dem Griff');
  await ev(A, async () => {
    const c = await import('/js/core.js');
    c.app.view.x = 0;
    c.app.view.y = 0;
    c.app.view.z = 1;
    c.applyView();
    c.act(() => {
      c.setEl({ ...c.makeElement('shape', 400, 400, { shape: 'rect', text: 'Drehen' }), id: 'r1', x: 300, y: 300, w: 200, h: 200 });
      c.setEl({ ...c.makeElement('shape', 900, 400, { shape: 'rect' }), id: 'r2', x: 800, y: 350, w: 200, h: 100 });
      c.setEl({ ...c.makeElement('connector', 0, 0), id: 'l1', from: { id: 'r2', side: 'right' }, to: { x: 1300, y: 600 } });
    });
    c.setSelection(['r1']);
  });
  await wait(400);
  ok(await ev(A, () => !!document.querySelector('#layer-overlay [data-handle="rotate"]')), 'Dreh-Griff an der Auswahl');
  // Griff liegt schräg über der oberen rechten Ecke, also unter −45° von der Mitte. Ziehen auf +45° dreht um 90°.
  const hp = await ev(A, () => {
    const r = document.querySelector('#layer-overlay [data-handle="rotate"] circle').getBoundingClientRect();
    return { x: r.x + r.width / 2, y: r.y + r.height / 2 };
  });
  const mid = await scr(A, 400, 400);
  const rad = Math.hypot(hp.x - mid.x, hp.y - mid.y);
  await A.keyboard.down('Shift');
  await A.mouse.move(hp.x, hp.y);
  await A.mouse.down();
  for (const deg of [-20, 10, 30, 47]) {
    const a = (deg * Math.PI) / 180;
    await A.mouse.move(mid.x + Math.cos(a) * rad, mid.y + Math.sin(a) * rad, { steps: 3 });
  }
  await A.mouse.up();
  await A.keyboard.up('Shift');
  await wait(600);
  let r1 = await get(A, 'r1');
  ok(r1.rotation === 90, 'Umschalt rastet auf 90° ein', r1.rotation);
  ok(r1.x === 300 && r1.y === 300 && r1.w === 200, 'Drehen um die Mitte: Lage und Größe bleiben', r1);
  ok(await ev(A, () => /rotate\(90 400 400\)/.test(document.querySelector('#world g[data-id="r1"]').innerHTML)), 'Darstellung gedreht');
  await wait(1500);
  ok((await get(B, 'r1'))?.rotation === 90, 'Andere Person (Long-Polling) sieht die Drehung', await get(B, 'r1'));
  ok((await get(V, 'r1'))?.rotation === 90, 'Ansehende Person sieht die Drehung');
  await ev(A, async () => (await import('/js/core.js')).undo());
  await wait(300);
  ok(!(await get(A, 'r1')).rotation, 'Rückgängig nimmt die Drehung zurück', (await get(A, 'r1')).rotation);
  await ev(A, async () => (await import('/js/core.js')).redo());
  await wait(300);
  ok((await get(A, 'r1')).rotation === 90, 'Wiederholen dreht wieder');

  console.log('=== Hülle, Verbinder, Größe');
  await ev(A, async () => {
    const c = await import('/js/core.js');
    c.setSelection(['r2']);
    c.rotateSel(90);
  });
  await wait(400);
  const env = await ev(A, async () => {
    const c = await import('/js/core.js');
    const r = await import('/js/render.js');
    const el = c.getEl('r2');
    const g = r.connectorGeom(c.getEl('l1'), c.getEl);
    return { el, b: c.bounds(el), p1: g.p1 };
  });
  ok(env.el.rotation === 90, 'Kontextmenü-Befehl dreht um 90°', env.el.rotation);
  ok(near(env.b.w, 100) && near(env.b.h, 200) && near(env.b.x, 850) && near(env.b.y, 300), 'Hülle der gedrehten Form', env.b);
  ok(near(env.p1.x, 900) && near(env.p1.y, 500), 'Andockpunkt „rechts“ dreht mit (zeigt jetzt nach unten)', env.p1);
  // Seitengriff „e“ liegt nach 90° unten in der Mitte: 50 px nach unten ziehen macht die Form 50 breiter, die Gegenseite bleibt
  const eh = await ev(A, () => {
    const r = document.querySelector('#layer-overlay rect.h-e:not(.h-hit)').getBoundingClientRect();
    return { x: r.x + r.width / 2, y: r.y + r.height / 2 };
  });
  const eWorld = await scr(A, 900, 500);
  ok(near(eh.x, eWorld.x, 3) && near(eh.y, eWorld.y, 3), 'Griffe liegen in der gedrehten Lage', [eh, eWorld]);
  await A.mouse.move(eh.x, eh.y);
  await A.mouse.down();
  await A.mouse.move(eh.x, eh.y + 50, { steps: 5 });
  await A.mouse.up();
  await wait(400);
  const r2 = await get(A, 'r2');
  ok(near(r2.w, 250, 2) && r2.h === 100 && r2.rotation === 90, 'Größe in der eigenen Lage geändert', r2);
  ok(near(r2.x + r2.w / 2, 900) && near(r2.y + r2.h / 2, 425, 2), 'Gegenüberliegende Seite bleibt stehen', [r2.x + r2.w / 2, r2.y + r2.h / 2]);
  // Treffer im gedrehten Bereich: oben in der Hülle, außerhalb der ungedrehten Form
  const hitTop = await scr(A, 900, 320);
  const hitEl = await ev(A, (p) => document.elementFromPoint(p.x, p.y)?.closest('g[data-id]')?.dataset.id, hitTop);
  ok(hitEl === 'r2', 'Klickfläche folgt der Drehung', hitEl);

  console.log('=== Winkel, Zurücksetzen, Server');
  await ev(A, async () => {
    const c = await import('/js/core.js');
    c.setSelection(['r1']);
    c.setRotation(-405);
  });
  await wait(300);
  ok((await get(A, 'r1')).rotation === -45, 'Winkel-Eingabe wird auf −180 … 180 gebracht', (await get(A, 'r1')).rotation);
  await ev(A, async () => {
    const c = await import('/js/core.js');
    c.act(() => c.setEl({ ...c.getEl('r1'), rotation: 400 }));
  });
  await wait(1500);
  ok((await get(B, 'r1')).rotation === 40, 'Server prüft und normalisiert den Winkel', (await get(B, 'r1')).rotation);
  await ev(A, async () => {
    const c = await import('/js/core.js');
    c.act(() => c.setEl({ ...c.getEl('r1'), rotation: 'x"><script>' }));
  });
  await wait(1500);
  ok(!(await get(B, 'r1')).rotation, 'Ungültiger Winkel wird verworfen', (await get(B, 'r1')).rotation);
  await ev(A, async () => {
    const c = await import('/js/core.js');
    c.setSelection(['r1', 'r2']);
    c.rotateSel(0, { reset: true });
  });
  await wait(300);
  ok(!(await get(A, 'r2')).rotation, 'Drehung zurücksetzen');
  const svg = await ev(A, async () => {
    const r = await import('/js/render.js');
    return r.renderSvgDocument([{ id: 'x', type: 'sticky', x: 0, y: 0, w: 100, h: 100, rotation: 30, text: 'a' }]).svg;
  });
  ok(/rotate\(30 50 50\)/.test(svg), 'Export enthält die Drehung');
  ok(await ev(A, async () => {
    const r = await import('/js/render.js');
    return !/rotate/.test(r.renderElement({ id: 't', type: 'table', x: 0, y: 0, w: 100, h: 100, rows: 1, cols: 1, cells: [['']], rotation: 30 }));
  }), 'Tabellen bleiben gerade');

  console.log('=== Ansehen: kein Dreh-Griff');
  await V.bringToFront();
  await ev(V, async () => {
    const c = await import('/js/core.js');
    c.setSelection(['r1']);
  });
  await wait(300);
  ok(await ev(V, () => !document.querySelector('#layer-overlay [data-handle="rotate"]')), 'Kein Dreh-Griff beim Ansehen');
  await A.bringToFront();

  console.log('=== Mindmap einklappen');
  await ev(A, async () => {
    const c = await import('/js/core.js');
    const node = (id, x, y, text) => c.setEl({ ...c.makeElement('shape', 0, 0, { shape: 'pill', mind: true, text }), id, x, y, w: 160, h: 50 });
    const line = (id, a, z) => c.setEl({ ...c.makeElement('connector', 0, 0, { mind: true, arrowEnd: false }), id, from: { id: a }, to: { id: z } });
    c.act(() => {
      node('m0', 300, 900, 'Wurzel');
      node('m1', 600, 850, 'Ast eins');
      node('m2', 600, 950, 'Ast zwei');
      node('m3', 900, 850, 'Blatt tief');
      line('k1', 'm0', 'm1');
      line('k2', 'm0', 'm2');
      line('k3', 'm1', 'm3');
    });
    c.app.view.y = -500;
    c.applyView();
    c.setSelection(['m3']);
  });
  await wait(500);
  ok(await ev(A, () => !document.querySelector('#layer-overlay [data-fold]')), 'Kein Knopf am Blatt');
  await ev(A, async () => (await import('/js/core.js')).setSelection(['m0']));
  await wait(300);
  ok(await ev(A, () => !!document.querySelector('#layer-overlay [data-fold="m0"]')), 'Knopf am gewählten Knoten mit Unterknoten');
  const fb = await ev(A, () => {
    const r = document.querySelector('#layer-overlay [data-fold="m0"] rect').getBoundingClientRect();
    return { x: r.x + r.width / 2, y: r.y + r.height / 2 };
  });
  await A.mouse.move(fb.x, fb.y);
  await A.mouse.click(fb.x, fb.y);
  await wait(500);
  ok((await get(A, 'm0')).collapsed === true, 'Klick klappt den Ast ein');
  ok(!(await shown(A, 'm1')) && !(await shown(A, 'm3')) && !(await shown(A, 'k1')) && !(await shown(A, 'k3')), 'Unterknoten und ihre Linien verborgen');
  ok(await ev(A, async () => {
    const r = await import('/js/render.js');
    const c = await import('/js/core.js');
    const list = [...c.app.els.values(), { id: 'cm', type: 'comment', x: 0, y: 0, anchor: { id: 'm3', rx: 0.5, ry: 0.5 } }, { id: 'cn', type: 'comment', x: 0, y: 0, anchor: { id: 'm0', rx: 0.5, ry: 0.5 } }];
    const h = r.mindFold(list).hidden;
    return h.has('cm') && !h.has('cn') && h.has('k3') && !h.has('m0');
  }), 'Kommentare an verborgenen Knoten verborgen, am sichtbaren nicht');
  ok(await ev(A, () => document.querySelector('#layer-overlay [data-fold="m0"] text')?.textContent === '3'), 'Zahl der verborgenen Knoten', await ev(A, () => document.querySelector('#layer-overlay [data-fold="m0"] text')?.textContent));
  await wait(1500);
  ok((await get(B, 'm0'))?.collapsed === true && !(await shown(B, 'm2')), 'Für alle eingeklappt (Long-Polling)');
  ok(await ev(A, async () => {
    const c = await import('/js/core.js');
    c.setSelection(['m0', 'm1']);
    return c.app.sel.size === 1 && c.app.sel.has('m0');
  }), 'Verborgene Knoten sind nicht auswählbar');
  const svgFold = await ev(A, async () => {
    const r = await import('/js/render.js');
    const c = await import('/js/core.js');
    return r.renderSvgDocument([...c.app.els.values()]).svg;
  });
  ok(svgFold.includes('Wurzel') && !svgFold.includes('Blatt tief'), 'Export ohne eingeklappten Ast');

  // Verschieben nimmt den verborgenen Ast mit
  const m3a = await get(A, 'm3');
  await ev(A, async () => {
    const c = await import('/js/core.js');
    c.setSelection(['m0']);
    c.nudge(0, 30);
  });
  await wait(300);
  ok((await get(A, 'm3')).y === m3a.y + 30, 'Verschieben nimmt verborgene Unterknoten mit', (await get(A, 'm3')).y);

  // Ansehende Person kann nicht umklappen
  await V.bringToFront();
  await ev(V, async () => {
    const c = await import('/js/core.js');
    c.app.view.x = 0;
    c.app.view.y = -500;
    c.app.view.z = 1;
    c.applyView();
  });
  await wait(300);
  const vb = await ev(V, () => {
    const el = document.querySelector('#layer-overlay [data-fold="m0"] rect');
    if (!el) return null;
    const r = el.getBoundingClientRect();
    return { x: r.x + r.width / 2, y: r.y + r.height / 2 };
  });
  ok(!!vb, 'Ansehende sehen den eingeklappten Knoten mit Zahl');
  if (vb) await V.mouse.click(vb.x, vb.y);
  await wait(800);
  ok((await get(A, 'm0')).collapsed === true, 'Ansehen klappt nichts um');
  await A.bringToFront();

  // Suche: Treffer im eingeklappten Ast klappt auf
  await ev(A, async () => (await import('/js/core.js')).revealFolded('m3'));
  await wait(400);
  ok(!(await get(A, 'm0')).collapsed && (await shown(A, 'm3')), 'Treffer im eingeklappten Ast klappt ihn auf');

  // Tastatur: Strg+. am gewählten Knoten
  await ev(A, async () => (await import('/js/core.js')).setSelection(['m1']));
  await A.keyboard.down('Control');
  await A.keyboard.press('Period');
  await A.keyboard.up('Control');
  await wait(400);
  ok((await get(A, 'm1')).collapsed === true && !(await shown(A, 'm3')) && (await shown(A, 'm2')), 'Strg+. klappt nur diesen Ast ein');
  await A.keyboard.down('Control');
  await A.keyboard.press('Period');
  await A.keyboard.up('Control');
  await wait(400);
  ok(!(await get(A, 'm1')).collapsed && (await shown(A, 'm3')), 'Strg+. klappt wieder aus');

  // Löschen eines eingeklappten Knotens nimmt den Ast mit, Rückgängig holt alles zurück
  await ev(A, async () => {
    const c = await import('/js/core.js');
    c.toggleFold(['m1'], true);
    c.setSelection(['m1']);
    c.deleteSelection();
  });
  await wait(400);
  ok(!(await get(A, 'm1')) && !(await get(A, 'm3')) && !!(await get(A, 'm2')), 'Eingeklappter Ast wird mit dem Knoten gelöscht');
  await ev(A, async () => (await import('/js/core.js')).undo());
  await wait(400);
  ok(!!(await get(A, 'm1')) && !!(await get(A, 'm3')), 'Rückgängig stellt den Ast wieder her');

  console.log('Fehler:', errs.length ? errs.slice(0, 5) : 'keine');
  ok(errs.length === 0, 'keine Browserfehler', errs.slice(0, 3));
  await b.close();
  console.log(f ? 'FAIL ' + f : 'ALLES OK');
  process.exit(f ? 1 : 0);
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
