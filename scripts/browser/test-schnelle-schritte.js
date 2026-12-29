// Rückgängig und Wiederholen schnell hintereinander, während Antworten des Servers auf sich warten lassen: feste und zufällige Folgen
const { launch, BASE } = require('./lib');
let f = 0;
const ok = (c, m, x) => {
  console.log((c ? 'ok  ' : 'FAIL') + ' ' + m + (c || x === undefined ? '' : ' → ' + JSON.stringify(x).slice(0, 400)));
  if (!c) f++;
};
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const api = (p, m, u, b) => p.evaluate(async (m, u, b) => {
  const r = await fetch(u, { method: m, headers: { 'Content-Type': 'application/json', 'X-Vibeboard': '1' }, body: b ? JSON.stringify(b) : undefined });
  return { status: r.status, body: await r.json().catch(() => null) };
}, m, u, b);

// Läuft im Browser: führt Schritte aus und wartet dazwischen. Jeder Schritt ist eine eigene Handlung.
const play = (p, steps, gap) => p.evaluate(async (steps, gap) => {
  const c = await import('/js/core.js');
  const DO = {
    add: (id, type, more) => c.act(() => c.setEl({ ...c.makeElement(type, 300, 300), ...more, id })),
    set: (id, patch) => c.act(() => c.updateEl(id, patch)),
    cell: (id, r, col, text) => c.act(() => c.tablePatch(c.getEl(id), { cells: [[r, col, text]] })),
    row: (id) => c.act(() => c.tableStruct(c.getEl(id), { action: 'addRow', at: 0, count: 1 })),
    del: (id) => c.deleteEls([id]),
    turn: (id, type) => c.act(() => {
      const { text, title, description, runs, ...rest } = c.getEl(id);
      const all = globalThis.TextOps.wholeText(c.getEl(id));
      c.setEl({ ...rest, type, ...(type === 'card' ? globalThis.TextOps.cardParts(all) : { text: all }) });
    }),
    undo: () => c.undo(),
    redo: () => c.redo(),
  };
  for (const [name, ...args] of steps) {
    DO[name](...args);
    if (gap) await new Promise((r) => setTimeout(r, gap));
  }
}, steps, gap);
const state = (p) => p.evaluate(async () => {
  const { app } = await import('/js/core.js');
  return Object.fromEntries([...app.els.values()].filter((e) => !e.draft).map((e) => [e.id, { type: e.type, text: globalThis.TextOps.wholeText(e), cells: e.cells }]).sort());
});
const settle = async (...ps) => {
  for (let i = 0; i < 100; i++) {
    const busy = await Promise.all(ps.map((p) => p.evaluate(async () => {
      const { app } = await import('/js/core.js');
      return app.sync.pending || app.sync.sending.length > 0;
    })));
    if (!busy.some(Boolean)) return wait(80);
    await wait(50);
  }
};
const delay = (p, ms) => p.evaluate((ms) => (window.__req = ms), ms);

(async () => {
  const b = await launch(), A = await b.newPage(), B = await b.newPage(), errs = [];
  for (const p of [A, B]) p.on('pageerror', (e) => errs.push(e.message));
  await A.evaluateOnNewDocument(() => {
    const real = window.fetch;
    window.fetch = async (u, o) => {
      if (String(u).endsWith('/ops') && window.__req) await new Promise((r) => setTimeout(r, window.__req));
      return real(u, o);
    };
  });
  await A.goto(BASE + '/login', { waitUntil: 'networkidle0' });
  await api(A, 'POST', '/api/auth/login', { login: 'admin@test.example', password: 'Rotkehlchen-Wolke-47' });
  const id = (await api(A, 'POST', '/api/boards', { name: 'Schnelle Schritte' })).body.id;
  for (const p of [A, B]) await p.goto(`${BASE}/board/${id}`, { waitUntil: 'load' });
  await wait(1200);

  // before: gespeichert, then: schnell hintereinander. Beide Browser müssen am Ende den Stand want haben.
  const u = ['undo'], r = ['redo'], words = 'viel Milch heute';
  const CASES = [
    ['anlegen und Text', (e) => [['add', e, 'sticky', { text: 'Milch' }], ['set', e, { text: words }]], [u, u, r, r], words],
    ['anlegen, zwei Textschritte', (e) => [['add', e, 'sticky', { text: 'Milch' }], ['set', e, { text: 'viel Milch' }], ['set', e, { text: words }]], [u, u, u, r, r, r], words],
    ['ändern und löschen', (e) => [['add', e, 'shape', { text: 'Milch' }], ['set', e, { text: words }], ['del', e]], [u, u, u, r, r], words],
    ['Karte, dann Titel', (e) => [['add', e, 'sticky', { text: 'eins' }], ['turn', e, 'card'], ['set', e, { title: 'eins zwei' }]], [u, u], 'eins'],
    ['Karte, dann Beschreibung', (e) => [['add', e, 'sticky', { text: 'eins' }], ['turn', e, 'card'], ['set', e, { description: 'Milch' }]], [u, u, r], 'eins'],
    ['Karte und Beschreibung wiederholt', (e) => [['add', e, 'sticky', { text: 'eins' }], ['turn', e, 'card'], ['set', e, { description: 'Milch' }]], [u, u, r, r], 'eins\nMilch'],
    ['Karte wird Notiz, dann Text', (e) => [['add', e, 'card', { title: 'D', description: '' }], ['turn', e, 'sticky'], ['set', e, { text: 'D neu' }]], [u, u], 'D'],
    ['Tabelle anlegen, zwei Zellen', (e) => [['add', e, 'table', {}], ['cell', e, 0, 0, 'delta'], ['cell', e, 0, 0, 'ein delta 2']], [u, u, u, r, r, r], 'ein delta 2'],
    ['Zeile, dann Zelle', (e) => [['add', e, 'table', {}], ['cell', e, 0, 0, 'B'], ['row', e], ['cell', e, 1, 0, 'mein B neu']], [u, u, r, r], 'mein B neu', 1],
    ['Formel, dann Text in anderer Zelle', (e) => [['add', e, 'table', {}], ['cell', e, 0, 0, 'K'], ['cell', e, 1, 1, '=1+1'], ['cell', e, 0, 0, 'K neu']], [u, u], 'K'],
  ];
  let n = 0;
  for (const [slow, gap] of [[0, 0], [300, 0], [300, 60], [300, 120], [150, 250]]) {
    const all = CASES.map(([name, before, then, want, row = 0]) => ({ name, id: `f${n++}`, before, then, want, row }));
    for (const c of all) {
      await delay(A, 0);
      await play(A, c.before(c.id), 0);
      await settle(A, B);
      await delay(A, slow);
      await play(A, c.then, gap);
      await settle(A, B);
      const got = await Promise.all([A, B].map(async (p) => {
        const e = (await state(p))[c.id];
        return e?.type === 'table' ? e.cells[c.row][0] : e?.text;
      }));
      ok(got[0] === c.want && got[1] === c.want, `${c.name} (Leitung ${slow} ms, Abstand ${gap} ms)`, got);
    }
  }

  // Wer in einem anderen Element schreibt, wartet nicht auf das Ende fortlaufender Löschungen
  await B.evaluate(async () => {
    const c = await import('/js/core.js');
    c.setEl({ ...c.makeElement('sticky', 900, 900), id: 'tippen', text: '' });
    for (let i = 0; i < 60; i++) c.setEl({ ...c.makeElement('sticky', 1200 + i, 900), id: `weg${i}` });
  });
  await settle(A, B);
  await delay(A, 150);
  const late = B.evaluate(async () => {
    const c = await import('/js/core.js');
    let at = null;
    for (let i = 0; i < 60; i++) {
      c.deleteEl(`weg${i}`);
      await new Promise((r) => setTimeout(r, 60));
      if (at === null && c.getEl('tippen').text === 'Hallo') at = i;
    }
    return at;
  });
  await wait(300);
  await A.evaluate(async () => {
    const c = await import('/js/core.js');
    c.act(() => c.stepText('tippen', { field: 'text' }, () => [{ p: 0, i: 'Hallo' }]));
  });
  const seen = await late;
  ok(seen !== null && seen < 40, 'Eingabe erscheint, während jemand fortlaufend löscht', seen);
  await settle(A, B);

  // Zufällige Folgen: Der angezeigte Stand direkt nach dem letzten Schritt ist auch der, bei dem beide ankommen
  let seed = Number(process.env.SEED) || 4711;
  const rnd = (k) => (seed = (seed * 1103515245 + 12345) & 0x7fffffff) % k;
  const pick = (l) => l[rnd(l.length)];
  const bad = [], RUNS = Number(process.env.RUNS) || 40;
  for (let i = 0; i < RUNS; i++) {
    const e = `z${i}`, steps = [['add', e, 'sticky', { text: 'Milch Brot' }]];
    let w = 0;
    // Nur Handlungen, die zur jeweiligen Art passen; danach nur noch zurück und wiederholen
    let kind = 'sticky', gone = false;
    for (let k = 2 + rnd(4); k-- && !gone;) {
      const how = rnd(6), text = pick([`x${w} Milch y${w++}`, `Milch z${w++}`, `a${w++} Milch Brot`, '']);
      if (how === 0) steps.push(['turn', e, (kind = kind === 'card' ? 'sticky' : 'card')]);
      else if (how === 1 && k === 0) gone = !!steps.push(['del', e]);
      else steps.push(['set', e, kind === 'card' ? { [pick(['title', 'description'])]: text } : { text }]);
    }
    const quick = Array.from({ length: 3 + rnd(7) }, () => pick([u, u, r]));
    const split = rnd(2) ? steps.length : 1 + rnd(steps.length), slow = pick([0, 100, 300]), gap = pick([0, 30, 100, 200]);
    await delay(A, 0);
    await play(A, steps.slice(0, split), 0);
    await settle(A, B);
    await delay(A, slow);
    await play(A, [...steps.slice(split), ...quick], gap);
    const now = (await state(A))[e];
    await settle(A, B);
    const [x, y] = [(await state(A))[e], (await state(B))[e]].map((v) => JSON.stringify(v));
    if (x !== y || x !== JSON.stringify(now)) bad.push({ i, split, slow, gap, steps: [...steps, ...quick].map((s) => s.join(' ')), now, x, y });
  }
  ok(!bad.length, `${RUNS} zufällige Folgen enden bei beiden mit dem zuletzt gezeigten Stand`, bad.slice(0, 2));
  if (bad.length) console.log(JSON.stringify(bad, null, 1).slice(0, 4000));
  ok(!errs.length, 'keine Fehler im Browser', errs);
  await b.close();
  process.exit(f ? 1 : 0);
})().catch((e) => {
  console.error('FAIL', e);
  process.exit(1);
});
