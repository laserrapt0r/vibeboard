// Mehrere Zuständige je Karte, verbundene Tabellenzellen, Board-Änderungen abonnieren
const { launch, login, BASE } = require('./lib');
let f = 0;
const ok = (c, m, x) => {
  console.log((c ? 'ok  ' : 'FAIL') + ' ' + m + (c || x === undefined ? '' : ' → ' + JSON.stringify(x)?.slice(0, 600)));
  if (!c) f++;
};
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const ev = (p, fn, ...a) => p.evaluate(fn, ...a);
const api = (p, m, u, b) => ev(p, async (m, u, b) => {
  const r = await fetch(u, { method: m, headers: { 'Content-Type': 'application/json', 'X-Vibeboard': '1' }, body: b ? JSON.stringify(b) : undefined });
  return { status: r.status, body: await r.json().catch(() => null) };
}, m, u, b);
const until = async (fn, ms = 8000) => {
  for (const end = Date.now() + ms; Date.now() < end; await wait(100)) if (await fn()) return true;
  return false;
};
const el = (p, id) => ev(p, async (id) => JSON.parse(JSON.stringify((await import('/js/core.js')).getEl(id) || null)), id);
const merges = (p) => ev(p, async () => globalThis.TableOps.merges((await import('/js/core.js')).getEl('t1')));
const sel = (p) => ev(p, async () => {
  const c = (await import('/js/core.js')).tableRange();
  return c && !c.whole ? [c.r0, c.c0, c.r1, c.c1] : null;
});
const pick = (p, r0, c0, r1 = r0, c1 = c0) => ev(p, async (r0, c0, r1, c1) => {
  const { app, setSelection, scheduleRender } = await import('/js/core.js');
  setSelection(['t1']);
  app.cellSel = { id: 't1', r0, c0, r1, c1 };
  scheduleRender(true);
  app.emit('selection');
}, r0, c0, r1, c1);
const call = (p, fn, ...a) => ev(p, async (fn, a) => {
  await (await import('/js/core.js'))[fn](...a);
}, fn, a);
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const toast = (p) => ev(p, () => document.getElementById('toast')?.textContent || '');
// Mitte einer Zelle auf dem Bildschirm
const spot = (p, r, c) => ev(p, async (r, c) => {
  const { app, getEl, stageRect } = await import('/js/core.js');
  const { tableLayout } = await import('/js/render.js');
  const { xs, ys } = tableLayout(getEl('t1'));
  const box = stageRect(), v = app.view;
  return [box.left + v.x + ((xs[c] + xs[c + 1]) / 2) * v.z, box.top + v.y + ((ys[r] + ys[r + 1]) / 2) * v.z];
}, r, c);
const dialog = (p) => ev(p, () => !!document.querySelector('.modal .assignee-chips'));
const chips = (p) => ev(p, () => [...document.querySelectorAll('.modal .assignee-chips .blocker')].map((c) => c.textContent.trim()));
const save = (p) => ev(p, () => document.querySelector('.modal .btn.primary').click());
const openCard = async (p) => {
  await ev(p, async () => (await import('/js/core.js')).app.emit('editCard', 'c1'));
  return until(async () => (await dialog(p)) && ev(p, () => document.querySelectorAll('.modal select[aria-label="Person auswählen"] option').length > 1));
};
const typeName = async (p, name) => {
  await p.click('.modal input[aria-label="Name eintragen"]');
  await p.keyboard.type(name);
};

(async () => {
  const b = await launch();
  const errs = [];
  const person = async (mail, pw) => {
    const p = await (await b.createBrowserContext()).newPage();
    await login(p, mail, pw);
    p.on('pageerror', (e) => errs.push(`${mail} ${e.message}`));
    return p;
  };
  const A = await person('admin@test.example', 'Rotkehlchen-Wolke-47');
  const B = await person('anna@example.org', 'Gewitter-Laterne-83');
  const id = (await api(A, 'POST', '/api/boards', { name: 'Gemeinsam', elements: [
    { id: 'c1', type: 'card', x: 0, y: 0, w: 300, h: 140, title: 'Aufgabe', description: '', color: '#4262ff', z: 1 },
    { id: 't1', type: 'table', x: 400, y: 0, w: 480, h: 240, rows: 4, cols: 4, header: true, fontSize: 14, z: 2,
      cells: [['Kopf', '', 'K2', ''], ['a', 'b', '3', '4'], ['', 'e', '5', '6'], ['', '', '', '']] },
  ] })).body.id;
  await api(A, 'POST', `/api/boards/${id}/members`, { email: 'anna@example.org', role: 'editor', notify: false });
  for (const p of [A, B]) {
    await p.goto(`${BASE}/board/${id}`, { waitUntil: 'load' });
    await until(() => ev(p, async () => (await import('/js/core.js')).app.els.has('t1')));
  }
  const annaId = await ev(B, async () => String((await import('/js/core.js')).app.user.id));

  console.log('=== Zuständige');
  await A.bringToFront();
  ok(await openCard(A), 'Kartendialog mit Personenauswahl');
  await A.select('.modal select[aria-label="Person auswählen"]', annaId);
  await typeName(A, 'Extern');
  await A.keyboard.press('Enter');
  ok((await chips(A)).length === 2 && (await dialog(A)), 'Enter im Namensfeld übernimmt den Namen, statt zu speichern', await chips(A));
  await typeName(A, 'extern');
  await A.keyboard.press('Enter');
  ok((await chips(A)).length === 2, 'Dieselbe Person steht nur einmal da', await chips(A));
  await typeName(A, 'Dritte');
  await save(A);
  ok(await until(async () => (await el(B, 'c1'))?.coAssignees?.length === 2), 'Drei Zuständige kommen an, auch der noch nicht übernommene Name', await el(B, 'c1'));
  let c = await el(B, 'c1');
  ok(c.assigneeId === annaId && c.coAssignees.map((x) => x.name).join() === 'Extern,Dritte', 'Reihenfolge und Konto stimmen', c);
  ok((await ev(B, () => document.querySelectorAll('[data-id="c1"] circle').length)) >= 3, 'Karte zeigt drei Kreise');
  await openCard(A);
  ok(await ev(A, () => document.querySelector('.modal select[aria-label="Person auswählen"]').disabled && document.querySelector('.modal input[aria-label="Name eintragen"]').disabled), 'Mehr als drei geht nicht');
  // Während A den Dialog offen hat, tauscht B jemanden aus
  await ev(B, async () => {
    const { act, updateEl } = await import('/js/core.js');
    act(() => updateEl('c1', { coAssignees: [{ name: 'Extern' }, { name: 'Neu von Anna' }] }));
  });
  await until(async () => (await el(A, 'c1')).coAssignees?.some((x) => x.name === 'Neu von Anna'));
  await ev(A, () => document.querySelectorAll('.modal .assignee-chips .blocker')[1].querySelector('button').click());
  await save(A);
  ok(await until(async () => (await el(B, 'c1')).coAssignees?.map((x) => x.name).join() === 'Neu von Anna'), 'Gleichzeitige Änderung bleibt erhalten', await el(B, 'c1'));
  await ev(A, async () => (await import('/js/core.js')).undo());
  ok(await until(async () => (await el(B, 'c1')).coAssignees?.length === 2), 'Rückgängig holt die entfernte Person zurück', await el(B, 'c1'));
  await openCard(B);
  await save(B);
  await wait(300);
  ok((await el(A, 'c1')).coAssignees?.length === 2, 'Unverändert speichern ändert nichts');
  ok(await until(async () => (await api(B, 'GET', '/api/tasks')).body.tasks.some((t) => t.boardId === id)), 'Karte steht unter „Meine Aufgaben“');

  console.log('=== Zellen verbinden');
  await pick(A, 1, 0, 2, 1);
  await call(A, 'mergeCells');
  ok(await until(async () => same(await merges(B), [[1, 0, 2, 1]])), 'Verbinden kommt bei anderen an', await merges(B));
  let t = await el(B, 't1');
  ok(t.cells[1][0] === 'a\nb\ne' && !t.cells[1][1] && !t.cells[2][1], 'Kein Inhalt geht verloren', t.cells);
  await pick(A, 0, 0);
  await A.keyboard.press('ArrowDown');
  ok(same(await sel(A), [1, 0, 2, 1]), 'Pfeil nach unten wählt den ganzen Bereich', await sel(A));
  await A.keyboard.press('ArrowDown');
  ok(same(await sel(A), [3, 0, 3, 0]), 'Der nächste Schritt verlässt ihn', await sel(A));
  await pick(A, 2, 2);
  await A.keyboard.press('ArrowLeft');
  ok(same(await sel(A), [1, 0, 2, 1]), 'Von der Seite führt der Pfeil in den Bereich', await sel(A));
  await A.keyboard.press('ArrowRight');
  ok(same(await sel(A), [1, 2, 1, 2]), 'Und auf der anderen Seite wieder hinaus', await sel(A));
  await pick(A, 2, 1, 3, 2);
  ok(same(await sel(A), [1, 0, 3, 2]), 'Eine berührende Auswahl umfasst den Bereich ganz', await sel(A));
  await ev(A, async () => (await import('/js/core.js')).setSelection(['t1']));
  const at = await spot(A, 2, 1);
  await A.mouse.click(...at, { count: 2 });
  ok(await until(async () => same(await ev(A, async () => (await import('/js/core.js')).app.editing?.cell || null), [1, 0])), 'Doppelklick in die verdeckte Zelle bearbeitet die verbundene', await ev(A, async () => (await import('/js/core.js')).app.editing?.cell || null));
  await A.keyboard.press('Tab');
  ok(same(await ev(A, async () => (await import('/js/core.js')).app.editing?.cell), [1, 2]), 'Tab überspringt verdeckte Zellen');
  await call(A, 'finishEdit');
  await pick(A, 1, 2, 2, 3);
  await call(A, 'formatCells', { b: true });
  await pick(A, 1, 0);
  await call(A, 'tableAction', 'clearFormat');
  ok(same(await merges(A), [[1, 0, 2, 1]]), 'Formatierung entfernen löst die Verbindung nicht');
  await pick(A, 2, 2);
  await call(A, 'tableAction', 'rowAbove');
  ok(await until(async () => same(await merges(B), [[1, 0, 3, 1]])), 'Eine Zeile mitten im Bereich vergrößert ihn', await merges(B));
  await call(A, 'undo');
  ok(await until(async () => same(await merges(B), [[1, 0, 2, 1]])), 'Rückgängig verkleinert ihn wieder', await merges(B));
  await pick(A, 1, 0);
  await call(A, 'splitCells');
  ok(await until(async () => !(await merges(B)).length), 'Trennen');
  await call(A, 'undo');
  await call(A, 'undo');
  ok(await until(async () => same(await merges(B), [[1, 0, 2, 1]])), 'Rückgängig verbindet wieder', await merges(B));
  const lines = (p) => ev(p, () => document.querySelectorAll('[data-id="t1"] line').length);
  ok((await lines(A)) > 6, 'Linien sind am Bereich unterbrochen', await lines(A));

  // Formel mit weiterem Inhalt: nicht verbinden
  await ev(A, async () => {
    const { act, tablePatch, getEl } = await import('/js/core.js');
    act(() => tablePatch(getEl('t1'), { cells: [[3, 2, '=SUMME(C2:C3)'], [3, 3, 'x']] }));
  });
  await pick(A, 3, 2, 3, 3);
  await call(A, 'mergeCells');
  ok(/Formeln/.test(await toast(A)) && (await merges(A)).length === 1, 'Formel neben anderem Inhalt wird nicht verschluckt', await toast(A));

  // B schreibt in einer Zelle, die A gerade verbindet
  await B.bringToFront();
  await ev(B, async () => (await import('/js/core.js')).startEdit('t1', { cell: [0, 1] }));
  await B.keyboard.type('Rest');
  await until(async () => (await el(A, 't1')).cells[0][1] === 'Rest');
  await pick(A, 0, 0, 0, 1);
  await call(A, 'mergeCells');
  ok(await until(async () => (await ev(B, async () => !(await import('/js/core.js')).app.editing)) && /verbunden/.test(await toast(B))), 'Wer in einer verbundenen Zelle schreibt, erfährt es', await toast(B));
  ok(await until(async () => (await el(B, 't1')).cells[0][0] === 'Kopf\nRest'), 'Das Getippte bleibt erhalten', (await el(B, 't1')).cells);
  ok(await until(async () => same((await el(A, 't1')).cells, (await el(B, 't1')).cells) && same(await merges(A), await merges(B))), 'Beide sehen dasselbe');

  console.log('=== Board abonnieren');
  await ev(B, async () => (await import('/js/ui.js')).toggleSidePanel('activity'));
  ok(await until(() => ev(B, () => document.querySelector('.board-follow input')?.checked === false)), 'Schalter im Panel „Aktivität“, von Haus aus aus');
  await ev(B, () => document.querySelector('.board-follow input').click());
  ok(await until(async () => (await api(B, 'GET', `/api/boards/${id}/follow`)).body.follow === true), 'Abonniert');
  ok((await api(A, 'GET', `/api/boards/${id}/follow`)).body.follow === false, 'Gilt nur für einen selbst');
  await ev(B, async () => {
    const me = (await (await fetch('/api/auth/me')).json()).user;
    (await import('/js/account.js')).openProfileDialog(me);
  });
  ok(await until(() => ev(B, () => [...document.querySelectorAll('.modal select')].some((s) => s.value === 'day'))), 'Profil: E-Mail-Häufigkeit, voreingestellt täglich');
  await ev(B, () => {
    [...document.querySelectorAll('.modal select')].find((s) => s.value === 'day').value = 'off';
    document.querySelector('.modal .btn.primary').click();
  });
  ok(await until(async () => (await api(B, 'GET', '/api/auth/me')).body.user.changeMail === 'off'), 'Häufigkeit gespeichert');

  ok(errs.length === 0, 'keine Skriptfehler', errs);
  await b.close();
  console.log(f ? `${f} fehlgeschlagen` : 'alles ok');
  process.exit(f ? 1 : 0);
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
