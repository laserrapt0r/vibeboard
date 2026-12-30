// Zeilen und Spalten einfügen oder löschen und dazwischen sofort in Zellen schreiben, allein und zu zweit: Niemandem fehlt danach Text
const { launch, BASE } = require('./lib');
let f = 0;
const ok = (c, m, x) => {
  console.log((c ? 'ok  ' : 'FAIL') + ' ' + m + (c || x === undefined ? '' : ' → ' + JSON.stringify(x).slice(0, 1500)));
  if (!c) f++;
};
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const api = (p, m, u, b) => p.evaluate(async (m, u, b) => {
  const r = await fetch(u, { method: m, headers: { 'Content-Type': 'application/json', 'X-Vibeboard': '1' }, body: b ? JSON.stringify(b) : undefined });
  return { status: r.status, body: await r.json().catch(() => null) };
}, m, u, b);

// Läuft im Browser. type: Zeichen an den Anfang der Zelle, in der gerade key steht (Umbauten verschieben sie)
const play = (p, id, steps, gap) => p.evaluate(async (id, steps, gap) => {
  const c = await import('/js/core.js');
  for (const [name, a, b] of steps) {
    const t = c.getEl(id);
    if (name === 'type') {
      const r = t.cells.findIndex((row) => row.some((x) => String(x).includes(a)));
      const col = r < 0 ? -1 : t.cells[r].findIndex((x) => String(x).includes(a));
      if (r >= 0) c.act(() => c.stepText(id, { cell: [r, col] }, () => [{ p: 0, i: b }]));
    } else if (name === 'at') c.act(() => c.stepText(id, { cell: a }, () => [{ p: 0, i: b }]));
    else if (name === 'undo' || name === 'redo') c[name]();
    else if (name === 'patch') {
      const r = t.cells.findIndex((row) => row.some((x) => String(x).includes(a)));
      if (r >= 0) c.act(() => c.tablePatch(c.getEl(id), { cells: [[r, 1, b]] }));
    } else if (name === 'wait') await new Promise((r) => setTimeout(r, a));
    else c.act(() => c.tableStruct(t, { action: name, at: a, count: 1 }));
    if (gap) await new Promise((r) => setTimeout(r, gap));
  }
}, id, steps, gap);
const cells = (p, id) => p.evaluate(async (id) => (await import('/js/core.js')).getEl(id)?.cells, id);
const settle = async (...ps) => {
  for (let i = 0, still = 0; i < 160 && still < 3; i++) {
    const busy = await Promise.all(ps.map((p) => p.evaluate(async () => {
      const { app } = await import('/js/core.js');
      return app.sync.pending || app.sync.sending.length > 0;
    })));
    still = busy.some(Boolean) ? 0 : still + 1;
    await wait(40);
  }
};
const delay = (p, ms) => p.evaluate((ms) => (window.__req = ms), ms);

(async () => {
  const b = await launch(), A = await b.newPage(), B = await b.newPage(), errs = [];
  for (const p of [A, B]) {
    p.on('pageerror', (e) => errs.push(e.message));
    await p.evaluateOnNewDocument(() => {
      const real = window.fetch;
      window.fetch = async (u, o) => {
        if (String(u).endsWith('/ops') && window.__req) await new Promise((r) => setTimeout(r, window.__req));
        return real(u, o);
      };
    });
  }
  await A.goto(BASE + '/login', { waitUntil: 'networkidle0' });
  await api(A, 'POST', '/api/auth/login', { login: 'admin@test.example', password: 'Rotkehlchen-Wolke-47' });
  const board = (await api(A, 'POST', '/api/boards', { name: 'Umbauen und tippen' })).body.id;
  for (const p of [A, B]) await p.goto(`${BASE}/board/${board}`, { waitUntil: 'load' });
  await wait(1200);
  const NAMES = [['alpha', 'beta'], ['gamma', 'delta'], ['eins', 'zwei']];
  const make = async (id) => {
    await A.evaluate(async (id, cells) => {
      const c = await import('/js/core.js');
      const t = c.makeElement('table', 300, 300);
      c.act(() => c.setEl({ ...t, id, rows: 3, cols: 2, cells, colW: [120, 120], rowH: [40, 40, 40] }));
    }, id, NAMES);
    await settle(A, B);
  };
  const has = (grid, text) => !!grid?.some((row) => row.includes(text));

  let n = 0;
  const FIXED = [
    ['Zeile, tippen, Zeile löschen', [['insertRows', 1], ['type', 'alpha', 'X'], ['deleteRows', 2]], [], ['Xalpha']],
    ['Zeile, tippen, Zeile davor', [['insertRows', 0], ['type', 'alpha', 'X'], ['insertRows', 0]], [], ['Xalpha']],
    ['Zeile, tippen, Zeile dahinter', [['insertRows', 1], ['type', 'alpha', 'X'], ['insertRows', 2]], [], ['Xalpha']],
    ['Spalte, zwei Zellen, Spalte', [['insertCols', 0], ['type', 'alpha', 'X'], ['type', 'delta', 'Y'], ['insertCols', 1]], [], ['Xalpha', 'Ydelta']],
    ['tippen und zurück', [['insertRows', 0], ['type', 'alpha', 'X'], ['deleteRows', 0], ['type', 'alpha', 'Y']], [], ['YXalpha']],
    ['zu zweit in derselben Zelle', [['type', 'alpha', 'X'], ['insertRows', 0]], [['type', 'pha', 'O'], ['type', 'pha', 'P']], null],
  ];
  const check = async (name, sa, sb, want, gap, slow) => {
    const id = `t${n++}`;
    await make(id);
    await Promise.all([A, B].map((p) => delay(p, slow)));
    await Promise.all([play(A, id, sa, gap), play(B, id, sb, gap)]);
    await settle(A, B);
    await Promise.all([A, B].map((p) => delay(p, 0)));
    const [x, y] = [await cells(A, id), await cells(B, id)];
    const sent = [...sa, ...sb].filter((s) => s[0] === 'type').map((s) => s[2]).sort().join('');
    const kept = (x || []).flat().join('').replace(/[^A-Z]/g, '').split('').sort().join('');
    const same = JSON.stringify(x) === JSON.stringify(y);
    // Jeder Buchstabe steht bei dem Wort, vor das er geschrieben wurde
    const placed = [...sa, ...sb].every((s) => s[0] !== 'type' || x?.flat().some((v) => v.includes(s[1]) && v.includes(s[2])));
    return { good: same && placed && (want ? want.every((w) => has(x, w)) : true), same: same && placed, sent, kept, x, y };
  };
  for (const [slow, gap] of [[0, 0], [0, 30], [60, 30], [60, 100], [200, 40]]) {
    for (const [name, sa, sb, want] of FIXED) {
      const r = await check(name, sa, sb, want, gap, slow);
      ok(r.good && r.sent === r.kept, `${name} (Leitung ${slow} ms, Abstand ${gap} ms)`, [r.x, r.y]);
    }
  }

  // Zurücknehmen und Wiederholen eines Umbaus, während jemand anderes im selben Moment umbaut und schreibt: Beides bleibt
  const rows = (g) => g?.map((r) => r.join(':')).join(' ');
  for (const slow of [0, 150]) {
    const id = `t${n++}`, both = async (sa, sb) => {
      await Promise.all([A, B].map((p) => delay(p, slow)));
      await Promise.all([play(A, id, sa, 0), play(B, id, sb, 0)]);
      await settle(A, B);
      await Promise.all([A, B].map((p) => delay(p, 0)));
      return [rows(await cells(A, id)), rows(await cells(B, id))];
    };
    const is = (got, want, m) => ok(got.every((x) => x === want), `${m} (Leitung ${slow} ms)`, [got, want]);
    await make(id);
    await play(A, id, [['insertRows', 1]], 0);
    await settle(A, B);
    is(await both([['undo']], [['type', 'gamma', 'X'], ['insertRows', 4], ['type', 'eins', 'Y']]), 'alpha:beta Xgamma:delta Yeins:zwei :', 'Einfügen zurückgenommen');
    await play(A, id, [['deleteRows', 0]], 0);
    await settle(A, B);
    is(await both([['undo']], [['type', 'zwei', 'Z'], ['insertCols', 2]]), 'alpha:beta: Xgamma:delta: Yeins:Zzwei: ::', 'Löschen zurückgenommen');
    is(await both([['deleteRows', 3], ['patch', 'eins', 'A']], [['deleteRows', 3], ['patch', 'gamma', 'B']]), 'alpha:beta: Xgamma:B: Yeins:A:', 'dieselbe Zeile zugleich gelöscht');
    is(await both([['deleteRows', 1], ['undo']], [['deleteRows', 1], ['undo']]), 'alpha:beta: Xgamma:B: Yeins:A:', 'und von beiden zurückgeholt: einmal da');
    is(await both([['deleteCols', 1], ['undo']], [['deleteCols', 1], ['undo']]), 'alpha:beta: Xgamma:B: Yeins:A:', 'ebenso dieselbe Spalte');
    if (slow) continue;
    await B.goto(`${BASE}/board/${board}?transport=poll`, { waitUntil: 'load' }); // die zweite Runde im Rückfall-Transport
    await wait(1200);
  }

  // Zufällige Folgen beider zugleich. Gelöscht wird nur, was vorher eingefügt wurde und leer ist: So darf nie Text verloren gehen.
  let seed = Number(process.env.SEED) || 815;
  const rnd = (k) => ((seed = (seed * 1103515245 + 12345) & 0x7fffffff) >> 8) % k;
  const bad = [], RUNS = Number(process.env.RUNS) || 40;
  for (let i = 0; i < RUNS; i++) {
    const both = rnd(3) > 0, letters = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ'.split('');
    const plan = (writes) => Array.from({ length: 3 + rnd(4) }, () => (writes || rnd(2)
      ? ['type', ['alpha', 'beta', 'gamma', 'delta', 'eins', 'zwei'][rnd(6)], letters.shift()]
      : [rnd(3) ? 'insertRows' : 'insertCols', rnd(3)]));
    const sa = plan(false), sb = both ? plan(rnd(2)) : [], gap = [0, 20, 30, 60, 110][rnd(5)], slow = [0, 0, 60, 150][rnd(4)];
    const r = await check('', sa, sb, null, gap, slow);
    if (!r.same || r.sent !== r.kept) bad.push({ i, gap, slow, sa, sb, x: r.x, y: r.y });
  }
  for (const x of bad.slice(0, 5)) console.error(JSON.stringify(x)); // run.js kürzt gewöhnliche Zeilen
  ok(!bad.length, `${RUNS} zufällige Folgen: beide zeigen dasselbe, nichts Getipptes fehlt`, bad.length);
  ok(!errs.length, 'keine Fehler im Browser', errs);
  console.log(f ? `${f} FEHLER` : 'ALLE OK');
  await b.close();
  process.exit(f ? 1 : 0);
})();
