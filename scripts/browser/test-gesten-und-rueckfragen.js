// Gesten abbrechen und verwackeln, gehaltene Pfeiltaste, Einfügen mit Bild und Text, angefangene Kommentare, Rückfragen vor dem Verlust
// fremder Stimmen, Ungespeichertes in der Administration, fremde Dateien, Ziel nach der Anmeldung
const fs = require('fs');
const path = require('path');
const { launch, login, BASE, TMP } = require('./lib');
let f = 0;
const ok = (c, m, x) => {
  console.log((c ? 'ok  ' : 'FAIL') + ' ' + m + (c || x === undefined ? '' : ' → ' + JSON.stringify(x)?.slice(0, 400)));
  if (!c) f++;
};
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const api = (p, m, u, b) => p.evaluate(async (m, u, b) => {
  const r = await fetch(u, { method: m, headers: { 'Content-Type': 'application/json', 'X-Vibeboard': '1' }, body: b ? JSON.stringify(b) : undefined });
  return { status: r.status, body: await r.json().catch(() => null) };
}, m, u, b);
// core.js gibt es nur auf dem Board
const core = (p, fn, ...a) => p.evaluate(`(location.pathname.startsWith('/board/') ? import('/js/core.js') : Promise.resolve(null)).then((c) => (${fn.toString()})(c, ...${JSON.stringify(a)}))`);
const until = async (p, m, fn, ...a) => {
  let last;
  for (const end = Date.now() + 10000; Date.now() < end; await wait(80)) if ((last = await core(p, fn, ...a))) return ok(true, m);
  ok(false, m, last);
};
const all = (p) => core(p, (c) => JSON.parse(JSON.stringify([...c.app.els.values()])));
const get = async (p, id) => (await all(p)).find((e) => e.id === id);
const mid = (p, sel) => p.evaluate((sel) => {
  const r = document.querySelector(sel).getBoundingClientRect();
  return [r.x + r.width / 2, r.y + r.height / 2];
}, sel);
// Knopf im obersten Dialog
const answer = (p, label) => p.evaluate((label) => [...[...document.querySelectorAll('.modal-back')].pop().querySelectorAll('button')].find((x) => x.textContent === label).click(), label);
const asked = (title) => [`Rückfrage „${title}“`, (c, title) => [...document.querySelectorAll('.modal-back')].pop()?.textContent.includes(title), title];

(async () => {
  const b = await launch();
  const errs = [];
  const person = async (mail, pw) => {
    const p = await (await b.createBrowserContext()).newPage();
    p.on('pageerror', (e) => errs.push(`${mail} ${e.message}`));
    await login(p, mail, pw);
    return p;
  };
  const A = await person('anna@example.org', 'Gewitter-Laterne-83');
  const id = (await api(A, 'POST', '/api/boards', { name: 'Gesten', elements: [
    { id: 's', type: 'sticky', x: 300, y: 300, w: 160, h: 160, text: 'eins', z: 2 },
    { id: 'fr', type: 'frame', x: 700, y: 150, w: 400, h: 300, title: 'Frame', z: 1 },
    { id: 'l', type: 'connector', from: { x: 300, y: 620 }, to: { x: 700, y: 620 }, z: 3 },
  ] })).body.id;
  await A.goto(`${BASE}/board/${id}`, { waitUntil: 'load' });
  await until(A, 'Board offen', (c) => c.app.loaded && c.app.sync?.connected && c.app.els.size === 3);
  await core(A, (c) => {
    Object.assign(c.app.view, { x: 0, y: 0, z: 1 });
    c.applyView();
    c.setSelection([]);
  });
  await wait(200);

  console.log('=== Gesten');
  const [sx, sy] = await mid(A, 'g[data-id="s"]');
  const s0 = await get(A, 's');
  await A.mouse.move(sx, sy);
  await A.mouse.down();
  await A.mouse.move(sx + 90, sy + 40, { steps: 5 });
  ok((await get(A, 's')).x > s0.x, 'Die Notiz folgt der Maus');
  await A.keyboard.press('Escape');
  ok((await get(A, 's')).x === s0.x && !(await core(A, (c) => c.canUndo())), 'Esc bricht das Ziehen ab, ohne Spur im Verlauf');
  await A.mouse.move(sx + 120, sy + 60);
  await A.mouse.up();
  ok((await get(A, 's')).x === s0.x, 'auch das Loslassen danach ändert nichts');

  await A.keyboard.down('Alt');
  await A.mouse.click(sx, sy);
  ok((await all(A)).length === 3, 'Alt und Klick hinterlässt keine Kopie');
  await A.mouse.move(sx, sy);
  await A.mouse.down();
  await A.mouse.move(sx, sy + 200, { steps: 5 });
  await A.mouse.up();
  await A.keyboard.up('Alt');
  ok((await all(A)).length === 4 && (await get(A, 's')).y === s0.y, 'Alt und Ziehen kopiert');
  await core(A, (c) => c.undo());

  await core(A, (c) => c.setSelection(['s']));
  await A.keyboard.down('Shift');
  await A.mouse.click(900, 400);
  await A.keyboard.up('Shift');
  ok((await core(A, (c) => [...c.app.sel])).join() === 's', 'Umschalt und Klick auf die Frame-Fläche lässt die Auswahl stehen', await core(A, (c) => [...c.app.sel]));

  await core(A, (c) => c.setSelection(['l']));
  await A.waitForSelector('[data-handle="add-0"]');
  const plus = await mid(A, '[data-handle="add-0"]');
  await A.mouse.click(...plus);
  ok(!(await get(A, 'l')).waypoints?.length, 'Ein Klick auf „+“ knickt die Linie nicht');
  await A.mouse.move(...plus);
  await A.mouse.down();
  await A.mouse.move(plus[0], plus[1] + 60, { steps: 5 });
  await A.mouse.up();
  ok((await get(A, 'l')).waypoints?.length === 1, 'Ziehen fügt den Knickpunkt ein', await get(A, 'l'));

  await core(A, (c) => c.setSelection([]));
  await A.mouse.move(600, 520);
  await core(A, (c) => c.setTool('sticky'));
  const n = (await all(A)).length;
  await A.mouse.click(600, 520, { count: 2 });
  await until(A, 'Doppelklick mit dem Notizwerkzeug: Die Eingabe bleibt offen', (c) => !!c.app.editing);
  await A.keyboard.type('doppelt');
  await A.keyboard.press('Escape');
  const made = (await all(A)).filter((e) => e.text === 'doppelt');
  ok(made.length === 1 && (await all(A)).length === n + 1, 'und legt genau eine Notiz an', made);

  await core(A, (c) => c.setSelection(['s']));
  await A.evaluate(() => document.activeElement?.blur());
  for (let i = 0; i < 6; i++) await A.keyboard.down('ArrowRight');
  await A.keyboard.up('ArrowRight');
  const moved = (await get(A, 's')).x;
  await core(A, (c) => c.undo());
  ok(moved === s0.x + 6 && (await get(A, 's')).x === s0.x, 'Die gehaltene Pfeiltaste ist ein einziger Schritt', moved);

  // Doppelklick auf einen Griff: gemeint ist die Notiz darunter
  await core(A, (c) => c.setSelection(['s']));
  await A.waitForSelector('[data-handle="se"]');
  const before = (await all(A)).length;
  await A.mouse.click(...(await mid(A, '[data-handle="se"]')), { count: 2 });
  await until(A, 'Doppelklick auf den Größengriff bearbeitet das Gewählte', (c) => c.app.editing?.id === 's');
  await A.keyboard.press('Escape');
  ok((await all(A)).length === before && (await get(A, 's')).w === s0.w, 'und legt nichts an');

  console.log('=== Einfügen und Ablegen');
  await core(A, (c) => c.setSelection([]));
  await A.evaluate(async () => {
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = 40;
    const data = new DataTransfer();
    data.items.add(new File([await new Promise((r) => canvas.toBlob(r))], 'zellen.png', { type: 'image/png' }));
    data.setData('text/plain', 'Ort\tZahl\nHof\t7');
    document.body.dispatchEvent(new ClipboardEvent('paste', { clipboardData: data, bubbles: true, cancelable: true }));
  });
  await until(A, 'Zellen mit beigelegtem Bild kommen als Inhalt an', (c) => [...c.app.els.values()].some((e) => JSON.stringify(e).includes('Hof')));
  ok(!(await all(A)).some((e) => e.type === 'image'), 'und nicht als Bild');
  ok(await A.evaluate(() => {
    const data = new DataTransfer();
    data.items.add(new File(['x'], 'x.txt'));
    const e = new DragEvent('drop', { dataTransfer: data, bubbles: true, cancelable: true });
    document.getElementById('btn-board-menu').dispatchEvent(e);
    return e.defaultPrevented && data.dropEffect !== 'copy';
  }), 'Eine neben der Fläche abgelegte Datei ersetzt die Seite nicht');

  console.log('=== Angefangener Kommentar');
  // Das Fenster baut sich kurz nach dem Öffnen noch einmal auf (gefolgt oder nicht): erst dann klicken
  const openComment = async () => {
    await core(A, (c) => c.app.emit('openComment', 'k1'));
    await until(A, 'Kommentarfenster offen', () => !!document.querySelector('.comment-pop textarea') && !!document.querySelector('.comment-follow'));
    await wait(400);
    await A.evaluate(() => document.querySelector('.comment-pop textarea').focus());
  };
  await core(A, (c) => c.app.sync.op({ op: 'comment', action: 'add', id: 'k1', x: 500, y: 200, text: 'Frage' }));
  await until(A, 'Kommentar da', (c) => c.getEl('k1')?.thread?.length === 1);
  await openComment();
  await A.keyboard.type('Halber Satz');
  await A.keyboard.press('Escape');
  await until(A, 'Esc schließt und sagt, dass das Angefangene bleibt', () => !document.querySelector('.comment-pop') && document.getElementById('toast').textContent.includes('angefangener Kommentar'));
  await core(A, (c) => c.app.emit('openComment', 'k1'));
  await until(A, 'Beim nächsten Öffnen steht es wieder da', () => document.querySelector('.comment-pop textarea')?.value === 'Halber Satz');
  await A.evaluate(() => {
    const t = document.querySelector('.comment-pop textarea');
    t.value = '';
    t.dispatchEvent(new Event('input', { bubbles: true }));
    document.querySelector('.comment-pop .icon-btn[aria-label="Schließen"]').click();
  });

  await openComment();
  await A.keyboard.type('Noch nicht fertig');
  await A.keyboard.press('Escape');
  await core(A, (c) => c.applyRemoteOp({ op: 'delete', id: 'k1' }));
  await until(A, 'Löscht jemand den Kommentar, steht der Text zum Kopieren da', () => document.querySelector('.modal .lost-text')?.value === 'Noch nicht fertig');
  await A.keyboard.press('Escape');
  await until(A, ...asked('Schon kopiert?'));
  await answer(A, 'Schließen');
  await until(A, 'und schließt erst nach der Rückfrage', () => !document.querySelector('.modal-back'));

  console.log('=== Moderieren');
  await core(A, (c) => c.app.sync.op({ op: 'poll', action: 'start', kind: 'mood', question: 'Wie geht es?' }));
  await A.waitForSelector('#poll-panel [data-focus=v3]');
  await A.click('#poll-panel [data-focus=v3]');
  await until(A, 'Stimme gezählt', (c) => c.app.session.poll?.participants === 1);
  await A.click('#poll-panel [data-focus=close]');
  await until(A, ...asked('Umfrage schließen'));
  await answer(A, 'Abbrechen');
  ok(await core(A, (c) => !!c.app.session.poll), 'Abbrechen behält die Umfrage');
  await A.click('#poll-panel [data-focus=close]');
  await until(A, ...asked('Umfrage schließen'));
  await answer(A, 'Umfrage schließen');
  await until(A, 'Bestätigt ist sie weg', (c) => !c.app.session.poll);

  await core(A, async (c) => (await import('/js/collab.js')).setTimer({ duration: 600, running: true, endsAt: c.now() + 600, remaining: 600 }));
  await until(A, 'Nach Ablauf heißt der Knopf „Neu starten“', () => document.querySelector('#timer-widget .timer-pp')?.title === 'Neu starten');
  await core(A, async () => (await import('/js/collab.js')).setTimer(null));

  await core(A, (c) => c.app.sync.op({ op: 'retro', action: 'start', steps: ['group', 'vote', 'actions'], opts: { votes: 3 } }));
  const step = async (name) => {
    await A.waitForSelector(`#retro-bar [data-focus="step:${name}"]`);
    await A.evaluate((name) => document.querySelector(`#retro-bar [data-focus="step:${name}"]`).click(), name);
  };
  await step('vote');
  await until(A, 'Abstimmung läuft', (c) => c.app.session.voting?.active && c.app.session.retro.step === 1);
  await core(A, (c) => c.app.emit('vote', 's', 1));
  const votes = (c) => Object.values(c.app.session.voting?.votes?.s || {}).reduce((a, x) => a + x, 0) === 1;
  await until(A, 'Stimme abgegeben', votes);
  await step('vote');
  await wait(400);
  ok(await core(A, votes), 'Ein Klick auf den laufenden Schritt beginnt ihn nicht von vorn');
  await step('group');
  await until(A, 'Zurück beim Gruppieren ruht die Abstimmung', (c) => c.app.session.retro.step === 0 && c.app.session.voting?.active === false);
  await step('vote');
  await until(A, 'Wieder bei der Abstimmung läuft sie weiter', (c) => c.app.session.retro.step === 1 && c.app.session.voting?.active);
  await wait(400);
  ok(await core(A, votes), 'mit den schon abgegebenen Stimmen', await core(A, (c) => c.app.session.voting));
  await core(A, (c) => c.app.sync.op({ op: 'retro', action: 'stop' }));

  console.log('=== Fremde Datei in der Übersicht');
  A.on('dialog', (d) => d.accept()); // falls noch etwas unterwegs ist
  await wait(500);
  await A.goto(BASE + '/', { waitUntil: 'load' });
  const file = path.join(TMP, 'fremd.json');
  fs.writeFileSync(file, '{"name":"paket","version":"1.0.0"}');
  await (await A.waitForSelector('input[type=file][accept*=".vsdx"]')).uploadFile(file);
  await until(A, 'Eine fremde JSON-Datei wird erklärt', () => document.getElementById('toast')?.textContent.includes('keine Board-Datei'));
  ok(new URL(A.url()).pathname === '/', 'und legt kein leeres Board an');

  console.log('=== Administration');
  const L = await person('leitung@test.example', 'Rotkehlchen-Wolke-47');
  await L.goto(BASE + '/admin#mail', { waitUntil: 'load' });
  const host = '.admin-form input[type=text]';
  await L.waitForSelector(host);
  await L.click(host);
  await L.keyboard.type('mail.beispiel.test');
  await L.evaluate(() => document.querySelector('a.admin-nav-item[href="#collab"]').click());
  await until(L, ...asked('Änderungen verwerfen?'));
  await answer(L, 'Abbrechen');
  await wait(200);
  ok(await L.evaluate((s) => location.hash === '#mail' && document.querySelector(s).value.includes('mail.beispiel.test'), host), 'Abbrechen bleibt im Bereich, die Eingabe steht noch da');
  await L.evaluate(() => document.querySelector('a.admin-nav-item[href="#collab"]').click());
  await until(L, ...asked('Änderungen verwerfen?'));
  await answer(L, 'Verwerfen');
  await until(L, 'Verwerfen wechselt', () => location.hash === '#collab' && !document.querySelector('.modal-back'));

  const fresh = await (await b.createBrowserContext()).newPage();
  await fresh.goto(BASE + '/admin#collab', { waitUntil: 'load' });
  await fresh.waitForFunction(() => location.pathname === '/login', { timeout: 10000 });
  ok(new URL(fresh.url()).searchParams.get('next') === '/admin#collab', 'Die Anmeldung merkt sich auch den Bereich', fresh.url());

  ok(!errs.length, 'Keine Seitenfehler', errs);
  await b.close();
  console.log(f ? `FAIL ${f}` : 'Alles in Ordnung');
  process.exit(f ? 1 : 0);
})().catch((e) => {
  console.error('ABBRUCH', e);
  process.exit(1);
});
