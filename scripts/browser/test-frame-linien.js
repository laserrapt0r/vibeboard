// Linien und Frames: halb freie Pfeile wandern mit dem Frame, freie Linien mit ihrer Gruppe. Zwei Personen, eine über Long-Polling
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
const near = (a, b) => Math.abs(a - b) < 0.6;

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

  const id = (await api(A, 'POST', '/api/boards', { name: 'Linien im Frame' })).body.id;
  await api(A, 'POST', `/api/boards/${id}/members`, { email: 'anna@example.org', role: 'editor' });
  await A.setViewport({ width: 1400, height: 900 });
  await A.goto(BASE + '/board/' + id, { waitUntil: 'load' });
  await B.goto(BASE + '/board/' + id + '?transport=poll', { waitUntil: 'load' });
  await wait(1300);
  await A.bringToFront();
  await ev(A, () => document.querySelector('#empty-start .btn:last-child')?.click());
  await wait(300);

  console.log('=== Frame mit halb freien Pfeilen ziehen');
  await ev(A, async () => {
    const c = await import('/js/core.js');
    c.app.view.x = 0;
    c.app.view.y = 0;
    c.app.view.z = 1;
    c.applyView();
    c.act(() => {
      c.setEl({ ...c.makeElement('frame', 0, 0), id: 'f', x: 300, y: 250, w: 400, h: 250, title: 'Rahmen' });
      c.setEl({ ...c.makeElement('shape', 0, 0, { shape: 'rect' }), id: 'a', x: 340, y: 300, w: 100, h: 80 });
      c.setEl({ ...c.makeElement('connector', 0, 0), id: 'in', from: { id: 'a', side: 'right' }, to: { x: 600, y: 450 } });
      c.setEl({ ...c.makeElement('connector', 0, 0), id: 'out', from: { id: 'a', side: 'bottom' }, to: { x: 420, y: 700 } });
    });
    c.setSelection([]);
  });
  await wait(500);
  const from = await scr(A, 330, 242);
  await A.mouse.move(from.x, from.y);
  await A.mouse.down();
  await A.mouse.move(from.x + 40, from.y + 10, { steps: 3 });
  await A.mouse.move(from.x + 150, from.y + 60, { steps: 6 });
  await wait(200);
  await A.mouse.up();
  await wait(500);
  // Hilfslinien dürfen einrasten: Maßgeblich ist der Weg des Frames
  const f1 = await get(A, 'f'), dx = f1.x - 300, dy = f1.y - 250;
  ok(dx > 100 && dy > 30, 'Frame am Titel gezogen', { dx, dy });
  const moved = async (p) => {
    const [a, into, out] = [await get(p, 'a'), await get(p, 'in'), await get(p, 'out')];
    return { a: near(a.x, 340 + dx) && near(a.y, 300 + dy), into: into.from.id === 'a' && near(into.to.x, 600 + dx) && near(into.to.y, 450 + dy), out: out.from.id === 'a' && near(out.to.x, 420) && near(out.to.y, 700) };
  };
  const atA = await moved(A);
  ok(atA.a && atA.into, 'Form und freies Ende im Frame wandern mit', atA);
  ok(atA.out, 'freies Ende außerhalb bleibt stehen', atA);
  await wait(1500);
  const atB = await moved(B);
  ok(atB.a && atB.into && atB.out, 'Andere Person (Long-Polling) sieht dasselbe', atB);
  await ev(A, async () => (await import('/js/core.js')).undo());
  await wait(300);
  const back = await get(A, 'in');
  ok(near((await get(A, 'f')).x, 300) && near(back.to.x, 600) && near(back.to.y, 450), 'ein Rückgängig stellt Frame und Pfeil zurück', back.to);

  console.log('=== Gruppe mit freier Linie lückenlos anordnen');
  await ev(A, async () => {
    const c = await import('/js/core.js');
    c.act(() => {
      c.setEl({ ...c.makeElement('shape', 0, 0, { shape: 'rect' }), id: 'c', x: 1000, y: 100, w: 100, h: 80 });
      c.setEl({ ...c.makeElement('shape', 0, 0, { shape: 'rect' }), id: 's', x: 1200, y: 100, w: 100, h: 80, groupId: 'g' });
      c.setEl({ ...c.makeElement('connector', 0, 0), id: 'l', from: { x: 1180, y: 220 }, to: { x: 1340, y: 220 }, groupId: 'g' });
      c.setEl({ ...c.makeElement('connector', 0, 0), id: 'fest', from: { x: 1200, y: 260 }, to: { x: 1300, y: 260 }, groupId: 'g', locked: true });
    });
    c.setSelection(['c', 's', 'l', 'fest']);
    c.packSel('h', 0);
  });
  await wait(1500);
  for (const [who, p] of [['A', A], ['B', B]]) {
    const [c, s, l, fest] = [await get(p, 'c'), await get(p, 's'), await get(p, 'l'), await get(p, 'fest')];
    // Die Linie beginnt 20 links von der Form: Sie ist der linke Rand der Gruppe und schließt an die erste Form an
    ok(c.x === 1000 && near(l.from.x, 1100) && near(l.to.x, 1260) && near(s.x, 1120), `${who}: Gruppe rückt samt freier Linie an`, { c: c.x, l: [l.from.x, l.to.x], s: s.x });
    ok(near(fest.from.x, 1200) && near(fest.to.x, 1300), `${who}: gesperrte Linie bleibt liegen`, fest.from);
  }

  console.log('Fehler:', errs.length ? errs.slice(0, 5) : 'keine');
  ok(errs.length === 0, 'keine Browserfehler', errs.slice(0, 3));
  await b.close();
  console.log(f ? 'FAIL ' + f : 'ALLES OK');
  process.exit(f ? 1 : 0);
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
