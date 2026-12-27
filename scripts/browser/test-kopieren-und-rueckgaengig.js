// Kopieren, Rückgängig, Duplizieren und Export im Zusammenspiel: zwischen Boards, mit verbundenen Zellen, Klebepunkten und zwei Personen
const { launch, BASE } = require('./lib');
let f = 0;
const ok = (c, m, x) => {
  console.log((c ? 'ok  ' : 'FAIL') + ' ' + m + (c || x === undefined ? '' : ' → ' + JSON.stringify(x).slice(0, 300)));
  if (!c) f++;
};
const same = (got, want, m) => ok(JSON.stringify(got) === JSON.stringify(want), m, got);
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
const until = async (p, fn, ...a) => {
  for (let i = 0; i < 80; i++) {
    if (await p.evaluate(fn, ...a).catch(() => false)) return true;
    await wait(100);
  }
  return false;
};
const idle = (p) => until(p, async () => {
  const { app } = await import('/js/core.js');
  return app.loaded && !app.sync.pending;
});
const make = async (p, name, elements) => (await api(p, 'POST', '/api/boards', { name, elements })).body.id;
const open = async (p, id) => {
  await p.goto(`${BASE}/board/${id}`, { waitUntil: 'domcontentloaded' });
  await idle(p);
};
const all = (p) => p.evaluate(async () => JSON.parse(JSON.stringify([...(await import('/js/core.js')).app.els.values()])));
const get = async (p, id) => (await all(p)).find((e) => e.id === id);
// Kopieren und Ausschneiden liefern, was in der Zwischenablage stünde; Einfügen nimmt es entgegen
const clip = (p, type, ids, cells = null) => p.evaluate(async (type, ids, cells) => {
  const c = await import('/js/core.js'), data = new DataTransfer();
  c.setSelection(ids);
  if (cells) c.app.cellSel = { id: ids[0], ...cells };
  // Firefox übernimmt clipboardData nicht aus dem Konstruktor
  document.body.dispatchEvent(Object.defineProperty(new ClipboardEvent(type, { bubbles: true, cancelable: true }), 'clipboardData', { value: data }));
  return Object.fromEntries([...data.types].map((t) => [t, data.getData(t)]));
}, type, ids, cells);
const paste = async (p, given, { at = null, cells = null } = {}) => {
  if (at) {
    const s = await p.evaluate(async (x, y) => (await import('/js/core.js')).toScreen(x, y), ...at);
    await p.mouse.move(s.x, s.y);
  }
  await p.evaluate(async (given, cells) => {
    const c = await import('/js/core.js'), data = new DataTransfer();
    for (const [t, v] of Object.entries(given)) data.setData(t, v);
    c.setSelection(cells ? [cells.id] : []);
    if (cells) c.app.cellSel = cells;
    document.body.dispatchEvent(Object.defineProperty(new ClipboardEvent('paste', { bubbles: true, cancelable: true }), 'clipboardData', { value: data }));
  }, given, cells);
  await wait(500);
  await idle(p);
};
// Als Text ausgewertet: Die Seite selbst erlaubt kein eval
const run = (p, fn, ...a) => p.evaluate(`import('/js/core.js').then((c) => (${fn})(c, ...${JSON.stringify(a)})).then(() => null)`);

const note = (id, x, y, o = {}) => ({ id, type: 'sticky', x, y, w: 120, h: 120, text: id, fill: '#fff9b1', z: 1, ...o });
const dot = (id, on, x, y) => ({ id, type: 'emoji', char: '🔴', x, y, w: 30, h: 30, glue: true, anchor: { id: on, rx: 0.5, ry: 0.5 }, z: 5 });

(async () => {
  const b = await launch(), errs = [];
  const A = await b.newPage();
  A.on('pageerror', (e) => errs.push('A ' + e.message));
  await login(A, 'admin@test.example', 'Rotkehlchen-Wolke-47');
  const B = await (await b.createBrowserContext()).newPage();
  B.on('pageerror', (e) => errs.push('B ' + e.message));
  await login(B, 'anna@example.org', 'Gewitter-Laterne-83');

  /* Ausschneiden und auf einem anderen Board einfügen */
  const one = await make(A, 'Quelle', [{ id: 'd', type: 'doc', x: 0, y: 0, w: 240, h: 300, z: 1, title: 'Protokoll', body: { text: 'Der ganze Inhalt', runs: [] } }, note('n', 300, 0), dot('p', 'n', 345, 45)]);
  const two = await make(A, 'Ziel', [note('da', 1000, 0)]);
  await open(A, one);
  const cut = await clip(A, 'cut', ['d', 'n']);
  await idle(A);
  same((await all(A)).length, 0, 'ausgeschnitten');
  await open(A, two);
  await paste(A, cut);
  await until(A, async () => (await import('/js/core.js')).app.els.size === 4);
  let els = await all(A), doc = els.find((e) => e.type === 'doc');
  same(doc && (await api(A, 'GET', `/api/boards/${two}/docs/${doc.id}`)).body.text, 'Der ganze Inhalt', 'Dokument samt Text auf dem anderen Board');
  ok(els.find((e) => e.glue)?.anchor.id === els.find((e) => e.text === 'n')?.id, 'der Klebepunkt haftet an der Kopie', els.map((e) => [e.type, e.anchor]));

  /* Verbundene Zelle, gesperrter Frame, Kanban-Spalte */
  const cells = [['Kopf', '', 'c1'], ['', '', 'c2'], ['a3', 'b3', 'c3'], ['a4', 'b4', 'c4']];
  const three = await make(A, 'Einzelnes', [
    { id: 't', type: 'table', x: 0, y: 0, w: 300, h: 160, rows: 4, cols: 3, cells, styles: cells.map((r, i) => r.map((_, j) => (i || j ? null : { rs: 2, cs: 2 }))), z: 1 },
    { id: 'f', type: 'frame', x: 0, y: 300, w: 400, h: 200, title: 'Fest', locked: true, z: 0 }, note('i', 20, 320),
    { id: 'z', type: 'shape', shape: 'rect', x: 500, y: 0, w: 240, h: 400, statusCol: true, z: 0 }, { id: 'zk', type: 'shape', shape: 'rect', x: 500, y: 0, w: 240, h: 40, text: 'Fertig', z: 1 },
    { id: 'k', type: 'card', x: 800, y: 0, w: 200, h: 100, title: 'Karte', status: 'Offen', z: 1 },
  ]);
  await open(A, three);
  await run(A, (c) => c.fitAll(false));
  await paste(A, await clip(A, 'copy', ['t'], { r0: 0, c0: 0, r1: 1, c1: 1 }), { cells: { id: 't', r0: 2, c0: 0, r1: 2, c1: 0 } });
  same((await get(A, 't')).cells.slice(2), [['Kopf', 'b3', 'c3'], ['a4', 'b4', 'c4']], 'verbundene Zelle ist ein Wert, daneben bleibt alles stehen');
  await clip(A, 'cut', ['f']);
  ok((await get(A, 'f')) && (await get(A, 'i')), 'gesperrter Frame behält seinen Inhalt');
  await paste(A, await clip(A, 'copy', ['k']), { at: [620, 200] });
  els = await all(A);
  same(els.filter((e) => e.type === 'card').map((e) => e.status), ['Offen', 'Fertig'], 'eingefügte Karte übernimmt die Spalte');

  /* Zu zweit: Rückgängig in einer Tabelle, in die jemand eine Zeile einfügt */
  const four = await make(A, 'Zu zweit', [{ id: 't', type: 'table', x: 0, y: 0, w: 300, h: 160, rows: 3, cols: 2, cells: [['Miete', '100'], ['Strom', '50'], ['Gas', '70']], z: 1 }, note('w', 500, 0)]);
  await api(A, 'PATCH', `/api/boards/${four}`, { linkAccess: 'edit' });
  await open(A, four);
  await open(B, four);
  await run(A, (c) => c.act(() => c.tablePatch(c.getEl('t'), { cells: [[1, 1, '55']] })));
  await until(B, async () => (await import('/js/core.js')).getEl('t').cells[1][1] === '55');
  await run(B, (c) => c.act(() => c.tableStruct(c.getEl('t'), { action: 'deleteRows', at: 0, count: 1 })));
  await until(A, async () => (await import('/js/core.js')).getEl('t').rows === 2);
  await run(A, (c) => c.undo());
  await idle(A);
  const want = [['Strom', '50'], ['Gas', '70']];
  same((await get(A, 't')).cells, want, 'Rückgängig trifft die eigene Zelle');
  await until(B, async () => (await import('/js/core.js')).getEl('t').cells[0][1] === '50');
  same((await get(B, 't')).cells, want, 'auch bei der anderen Person');
  // Gelöscht, von der anderen Person zurückgeholt und weitergeschrieben
  const old = await get(A, 'w');
  await run(A, (c) => c.deleteEls(['w']));
  await until(B, async () => !(await import('/js/core.js')).getEl('w'));
  await run(B, (c, el) => c.act(() => c.setEl({ ...el, text: 'weitergeschrieben' })), old);
  await until(A, async () => !!(await import('/js/core.js')).getEl('w'));
  await run(A, (c) => c.undo());
  await wait(400);
  same([(await get(A, 'w')).text, (await get(B, 'w')).text], ['weitergeschrieben', 'weitergeschrieben'], 'Rückgängig überschreibt Zurückgeholtes nicht');

  /* Board-Notizen: Ein Knopf der Leiste hat den Fokus, die Markierung im Text gilt weiter */
  await run(A, (c) => c.setSelection(['t']));
  await A.evaluate(async () => void (await import('/js/ui.js')).showSidePanel('boardNotes'));
  await A.waitForSelector('#board-notes');
  await wait(500);
  await A.click('#board-notes');
  await A.keyboard.type('hallo welt');
  const word = await A.evaluate(() => {
    const notes = document.getElementById('board-notes'), walk = document.createTreeWalker(notes, 4), data = new DataTransfer(), text = walk.nextNode(), r = document.createRange();
    r.setStart(text, 0);
    r.setEnd(text, 5);
    getSelection().removeAllRanges();
    getSelection().addRange(r);
    document.querySelector('.board-notes-tools button').focus({ preventScroll: true });
    const marked = getSelection().toString(), on = document.activeElement.tagName;
    notes.dispatchEvent(Object.defineProperty(new ClipboardEvent('cut', { bubbles: true, cancelable: true }), 'clipboardData', { value: data }));
    return [on, marked, data.getData('text/plain'), notes.textContent.trim(), document.activeElement === notes];
  });
  same(word, ['BUTTON', 'hallo', 'hallo', 'welt', true], 'das Wort ist ausgeschnitten');
  ok(await get(A, 't'), 'das gewählte Element auf dem Board bleibt');
  await until(A, () => document.querySelector('#board-notes-state').textContent === 'Gespeichert'); // sonst fragt der Browser beim Verlassen nach

  /* Mehrere Klebepunkte per Enter behalten ihren Abstand */
  const dots = await make(A, 'Punkte', [note('n', 0, 0, { w: 300, h: 300 })]);
  await open(A, dots);
  await run(A, (c) => {
    const v = c.viewCenter();
    c.act(() => c.updateEl('n', { x: v.x - 100, y: v.y - 100 }));
    c.app.toolOpts.dot = '🔴';
    c.setTool('emoji');
    document.activeElement?.blur();
  });
  for (let i = 0; i < 3; i++) await A.keyboard.press('Enter');
  const spots = async () => (await all(A)).filter((e) => e.glue).map((e) => [Math.round(e.x), Math.round(e.y)]);
  const before = await spots();
  await run(A, (c) => {
    c.setTool('select');
    c.act(() => c.updateEl('n', { x: c.getEl('n').x + 50 }));
  });
  ok(before.length === 3 && new Set(before.map(String)).size === 3, 'drei Punkte nebeneinander', before);
  same(await spots(), before.map(([x, y]) => [x + 50, y]), 'sie wandern gemeinsam mit');

  /* Links auf Elemente: Duplizieren, Datei, Vorlage */
  const link = (board, id) => ({ s: 0, e: 4, l: `${BASE}/board/${board}#el=${id}` });
  const five = await make(A, 'Links', [note('q', 0, 0, { text: 'Hier entlang' }), note('ziel', 300, 0), note('priv', 600, 0), { id: 'l', type: 'connector', from: { id: 'q' }, to: { id: 'ziel' }, z: 2 }]);
  await open(A, five);
  await run(A, (c, runs) => c.act(() => c.updateEl('q', { runs })), [link(five, 'ziel')]);
  await idle(A);
  await api(A, 'PUT', `/api/boards/${five}/board-notes`, { text: 'Hier Dort', runs: [link(five, 'ziel'), { ...link(two, 'ziel'), s: 5, e: 9 }], rev: 0 });
  const copy = (await api(A, 'POST', `/api/boards/${five}/duplicate`)).body.id;
  const file = (await api(A, 'GET', `/api/boards/${five}/export`)).body;
  same([file.source, file.boardNotes?.text], [five, 'Hier Dort'], 'Sammel-Download enthält Notizen und Herkunft');
  const fresh = (await api(A, 'POST', '/api/boards', file)).body.id;
  for (const [id, how] of [[copy, 'dupliziert'], [fresh, 'importiert']]) {
    const got = (await api(A, 'GET', `/api/boards/${id}/export`)).body;
    ok(got.elements.find((e) => e.id === 'q')?.runs?.[0].l.endsWith(`/board/${id}#el=ziel`), `Link im Text, ${how}`, got.elements);
    same(got.boardNotes.runs.map((x) => x.l.split('/board/')[1]), [`${id}#el=ziel`, `${two}#el=ziel`], `Links der Notizen, ${how}`);
  }
  same((await api(A, 'GET', `/api/boards/${two}/export`)).body.source, '', 'ohne eigene Links steht die Kennung des Boards nicht in der Datei');

  ok(!errs.length, 'keine Skriptfehler', errs);
  await b.close();
  console.log(f ? f + ' FEHLER' : 'ALLE OK');
  process.exit(f ? 1 : 0);
})().catch((e) => {
  console.log('ABBRUCH', e);
  process.exit(1);
});
