// Gruppenarbeit in Frames: verteilen, festhalten, Nachzügler, beenden. Zwei Personen, Live-Stream und Rückfall-Transport
const { launch, BASE } = require('./lib');
let f = 0;
const ok = (c, m, x) => {
  console.log((c ? 'ok  ' : 'FAIL') + ' ' + m + (c || x === undefined ? '' : ' → ' + JSON.stringify(x).slice(0, 260)));
  if (!c) f++;
};
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const api = (p, m, u, b) => p.evaluate(async (m, u, b) => {
  const r = await fetch(u, { method: m, headers: { 'Content-Type': 'application/json', 'X-Vibeboard': '1' }, body: b ? JSON.stringify(b) : undefined });
  return { status: r.status, body: await r.json().catch(() => null) };
}, m, u, b);
const login = async (p, e, pw) => {
  await p.goto(BASE + '/login', { waitUntil: 'networkidle0' });
  const r = await api(p, 'POST', '/api/auth/login', { login: e, password: pw });
  if (r.status >= 300) throw new Error('login ' + e);
};
// Auf ein Ergebnis warten statt eine feste Zeit. fn läuft im Browser und bekommt core.js als erstes Argument.
let patience = 15000;
const until = async (p, m, fn, ...a) => {
  const end = Date.now() + patience;
  let v;
  do {
    v = await core(p, fn, ...a);
    if (v) return ok(true, m);
    await wait(100);
  } while (Date.now() < end);
  ok(false, m, v);
};
const core = (p, fn, ...a) => p.evaluate(`import('/js/core.js').then((c) => (${fn.toString()})(c, ...${JSON.stringify(a)}))`);
// Liegt die Bildmitte im Frame?
const inside = (c, id) => {
  const r = c.visibleRect(), e = c.getEl(id), x = r.x + r.w / 2, y = r.y + r.h / 2;
  return x >= e.x - 1 && x <= e.x + e.w + 1 && y >= e.y - 1 && y <= e.y + e.h + 1;
};
const click = (p, sel, text = '') => core(p, (c, sel, text) => {
  const n = [...document.querySelectorAll(sel)].filter((x) => x.textContent.includes(text)).pop();
  if (!n) throw new Error('fehlt: ' + sel + ' ' + text);
  n.click();
}, sel, text);

(async () => {
  const b = await launch();
  const errs = [];
  const A = await b.newPage();
  await login(A, 'admin@test.example', 'Rotkehlchen-Wolke-47');
  const B = await (await b.createBrowserContext()).newPage();
  await login(B, 'ben@example.org', 'Gewitter-Laterne-83');
  A.on('pageerror', (e) => errs.push('A ' + e.message));
  B.on('pageerror', (e) => errs.push('B ' + e.message));
  for (const transport of ['', '?transport=poll']) {
    console.log('=== ' + (transport ? 'Rückfall-Transport' : 'Live-Stream'));
    const frame = (id, x, title, o = {}) => ({ id, type: 'frame', x, y: 0, w: 800, h: 600, title, z: 0, ...o });
    const id = (await api(A, 'POST', '/api/boards', { name: 'Gruppen', elements: [frame('g1', 0, 'Rot'), frame('g2', 5000, 'Blau'), frame('g3', 10000, 'Geheim', { concealed: true }), { id: 'n1', type: 'sticky', x: 0, y: 3000, w: 160, h: 160, text: 'x', z: 1 }] })).body.id;
    await api(A, 'POST', `/api/boards/${id}/members`, { email: 'ben@example.org', role: 'editor' });
    const load = async (p) => {
      await p.bringToFront();
      await p.goto(BASE + '/board/' + id + transport, { waitUntil: 'load' });
      await until(p, 'Board geladen', (c) => c.app.els.size >= 3 && c.app.sync?.connected);
    };
    await load(A);
    await load(B);
    await wait(600);
    await core(B, (c) => {
      c.app.view = { x: 100, y: -2900, z: 1 };
      c.applyView();
    });

    // Über den Dialog, mit Festhalten
    await A.bringToFront();
    await until(A, 'Ben ist da', (c) => c.app.peers.size > 0);
    await click(A, '#btn-moderate');
    await A.waitForSelector('.popover [role^=menuitem]');
    await click(A, '.popover [role^=menuitem]', 'Gruppenarbeit in Frames');
    await until(A, 'Dialog bietet nur offene Frames an', () => document.querySelectorAll('.breakout-frames input').length === 2);
    await core(A, () => document.querySelector('.breakout-form [data-key="hold"]').click());
    await click(A, '.breakout-form .btn.primary');
    await B.bringToFront();
    await until(B, 'Ben ist zugeteilt und kennt nur den eigenen Frame', (c) => ['g1', 'g2'].includes(c.app.session.breakout?.mine) && !c.app.session.breakout.assign);
    const mine = await core(B, (c) => c.app.session.breakout.mine);
    await until(B, 'Ansicht springt in den Frame', inside, mine);
    await core(B, (c) => {
      c.app.view = { x: 90000, y: 90000, z: 0.02 };
      c.applyView();
    });
    ok(await core(B, inside, mine) && await core(B, (c) => c.app.view.z > 0.1), 'Ansicht bleibt im Frame');

    // Umsetzen durch die leitende Person
    const other = mine === 'g1' ? 'g2' : 'g1';
    await A.bringToFront();
    await until(A, 'Leitung sieht die Zuteilung', (c) => Object.values(c.app.session.breakout?.assign || {}).filter(Boolean).length === 1);
    await core(A, (c, frame) => c.app.sync.op({ op: 'breakout', action: 'assign', uid: Object.keys(c.app.session.breakout.assign)[0], frame }), other);
    await B.bringToFront();
    await until(B, 'Umsetzen kommt an', (c, o) => c.app.session.breakout?.mine === o, other);
    await until(B, 'Ansicht folgt', inside, other);
    // Neu laden behält die Zuteilung
    await load(B);
    await until(B, 'nach dem Neuladen im selben Frame', (c, o) => c.app.session.breakout?.mine === o, other);
    await until(B, 'Ansicht steht im Frame', inside, other);

    await A.bringToFront();
    await click(A, '#breakout-banner .btn', 'Beenden');
    await click(A, '.modal .btn.primary', 'Beenden');
    await B.bringToFront();
    await until(B, 'beendet, Leiste weg', (c) => !c.app.session.breakout && document.getElementById('breakout-banner').classList.contains('hidden'));
    await until(B, 'zurück an der Ansicht davor', (c) => Math.abs(c.app.view.x - 100) < 2 && Math.abs(c.app.view.y + 2900) < 2 && Math.abs(c.app.view.z - 1) < 0.01);

    // Nachzügler
    await B.goto(BASE + '/', { waitUntil: 'load' });
    await A.bringToFront();
    patience = 30000; // Über Long-Polling merkt der Server erst nach einigen Sekunden ohne neue Abfrage, dass jemand gegangen ist
    await until(A, 'Ben ist gegangen', (c) => c.app.peers.size === 0);
    patience = 15000;
    await core(A, (c) => c.app.sync.op({ op: 'breakout', action: 'start', frames: ['g2'], hold: false }));
    await until(A, 'gestartet', (c) => !!c.app.session.breakout);
    await load(B);
    await until(B, 'Nachzügler ist zugeteilt', (c) => c.app.session.breakout?.mine === 'g2');
    await until(B, 'und steht im Frame', inside, 'g2');
    await core(B, (c) => {
      c.app.view = { x: 100, y: -2900, z: 1 };
      c.applyView();
    });
    ok(!(await core(B, inside, 'g2')), 'ohne Festhalten frei beweglich');
    await core(A, (c) => c.app.sync.op({ op: 'breakout', action: 'stop' }));
    await until(B, 'beendet', (c) => !c.app.session.breakout);
  }
  ok(!errs.length, 'keine Seitenfehler', errs);
  await b.close();
  process.exit(f ? 1 : 0);
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
