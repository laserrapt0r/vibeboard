// Ungünstige Umstände: Abmeldung und Entzug mitten in der Eingabe, Verlassen mit offenem Dialog, andere löschen oder sperren, woran jemand gerade
// arbeitet, mehrere Dateien mit Fehlern, viele Namen, niedrige Fenster
const { launch, login, BASE } = require('./lib');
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
const core = (p, fn, ...a) => p.evaluate(`(location.pathname.startsWith('/board/') ? import('/js/core.js') : Promise.resolve(null)).then((c) => (${fn.toString()})(c, ...${JSON.stringify(a)}))`);
const until = async (p, m, fn, ...a) => {
  let last;
  // Beim Neuladen der Seite scheitert der Aufruf kurz
  for (const end = Date.now() + 25000; Date.now() < end; await wait(100)) if ((last = await core(p, fn, ...a).catch(() => null))) return ok(true, m);
  ok(false, m, last);
};
const answer = (p, label) => p.evaluate((label) => [...[...document.querySelectorAll('.modal-back')].pop().querySelectorAll('button')].find((x) => x.textContent === label).click(), label);
const toastSays = (p, m, text) => until(p, m, (c, text) => document.querySelector('#toast')?.textContent.includes(text), text);
const field = '.modal form input[type=text]';
const retype = async (p, text) => {
  await p.click(field, { count: 3 });
  await p.keyboard.type(text);
};
const ANNA = ['anna@example.org', 'Gewitter-Laterne-83'], BEN = ['ben@example.org', ANNA[1]];

(async () => {
  const b = await launch();
  const errs = [];
  const person = async (who) => {
    const p = await (await b.createBrowserContext()).newPage();
    p.on('pageerror', (e) => errs.push(`${who[0]} ${e.message}`));
    await login(p, ...who);
    return p;
  };
  const A = await person(ANNA), B = await person(BEN);
  const card = (id, y, o = {}) => ({ id, type: 'card', x: 0, y, w: 240, h: 120, title: id, z: 3, ...o });
  const table = (id, y) => ({ id, type: 'table', x: 600, y, w: 300, h: 120, rows: 4, cols: 2, cells: [['k1', 'k2'], ['a1', 'a2'], ['b1', 'b2'], ['c1', 'c2']], z: 2 });
  const id = (await api(A, 'POST', '/api/boards', { name: 'Umstände', elements: [card('k1', 0), card('k2', 200), card('m1', 400, { action: true, status: 'Offen' }), table('t1', 0),
    { id: 'f0', type: 'frame', x: 5000, y: 0, w: 400, h: 300, title: 'Null', order: 3, z: 1 }, { id: 'f1', type: 'frame', x: 3000, y: 0, w: 400, h: 300, title: 'Eins', order: 1, z: 1 }, { id: 'f2', type: 'frame', x: 4000, y: 0, w: 400, h: 300, title: 'Zwei', order: 2, z: 1 }] })).body.id;
  await api(A, 'POST', `/api/boards/${id}/members`, { email: BEN[0], role: 'editor', notify: false });
  const open = async (p) => {
    await p.goto(`${BASE}/board/${id}`, { waitUntil: 'load' });
    await until(p, 'Board offen', (c) => c.app.loaded && c.app.sync?.connected);
  };
  await open(A);
  await open(B);
  const change = (p, id, patch) => core(p, (c, id, patch) => void c.act(() => c.updateEl(id, patch)), id, patch);
  const edit = async (p, id) => {
    await core(p, (c, id) => void c.app.emit('editCard', id), id);
    await p.waitForSelector(field);
  };

  console.log('=== Karte: gesperrt oder gelöscht, während der Dialog offen ist');
  await edit(B, 'k1');
  await retype(B, 'Bens Titel');
  await change(A, 'k1', { locked: true });
  await until(B, 'Sperre kommt an', (c) => c.getEl('k1').locked);
  await B.click('.modal button[type=submit]');
  await toastSays(B, 'Meldung zur Sperre', 'gesperrt');
  ok(await B.evaluate((s) => document.querySelector(s)?.value === 'Bens Titel', field), 'Die Eingabe steht noch da');
  await change(A, 'k1', { locked: undefined });
  await until(B, 'Sperre aufgehoben', (c) => !c.getEl('k1').locked);
  await B.click('.modal button[type=submit]');
  await until(B, 'Danach lässt sie sich speichern', (c) => c.getEl('k1').title === 'Bens Titel' && !document.querySelector('.modal'));
  await edit(B, 'k2');
  await retype(B, 'Für niemanden');
  await core(A, (c) => void c.act(() => c.deleteEls(['k2'])));
  await until(B, 'Löschen kommt an', (c) => !c.getEl('k2'));
  await B.click('.modal button[type=submit]');
  await toastSays(B, 'Meldung zum gelöschten Element', 'gibt es nicht mehr');
  ok(await B.evaluate((s) => document.querySelector(s)?.value === 'Für niemanden', field), 'Der Dialog bleibt offen');
  await answer(B, 'Abbrechen');
  await wait(300);
  if (await B.$('.modal')) await B.evaluate(() => [...document.querySelectorAll('.modal-back')].pop().querySelector('.btn.primary, .btn.danger').click()); // Rückfrage zum Verwerfen
  await until(B, 'Dialog zu', () => !document.querySelector('.modal'));

  console.log('=== Maßnahme: nur Geändertes geht hinaus');
  await core(B, async (c) => {
    const { openActionDialog } = await import('/js/retro.js');
    await openActionDialog({ el: c.getEl('m1'), title: c.getEl('m1').title });
  });
  await B.waitForSelector('.modal input[type=date]');
  await change(A, 'm1', { title: 'Annas Titel' });
  await until(B, 'Annas Titel kommt an', (c) => c.getEl('m1').title === 'Annas Titel');
  await B.$eval('.modal input[type=date]', (x) => (x.value = '2027-03-04'));
  await B.click('.modal button[type=submit]');
  await until(A, 'Frist gesetzt, der Titel von Anna bleibt', (c) => c.getEl('m1').due === '2027-03-04' && c.getEl('m1').title === 'Annas Titel');

  console.log('=== Zellauswahl');
  const cells = (r0, r1) => core(B, (c, r0, r1) => {
    c.setSelection(['t1']);
    c.app.cellSel = { id: 't1', r0, c0: 0, r1, c1: 1 };
    c.app.emit('selection');
  }, r0, r1);
  const dropRow = (at) => core(A, (c, at) => void c.act(() => c.tableStruct(c.getEl('t1'), { action: 'deleteRows', at, count: 1 })), at);
  await cells(0, 1); // die obere fällt weg
  await dropRow(0);
  await until(B, 'Fällt der obere Rand weg, bleibt der Rest gewählt', (c) => c.getEl('t1').rows === 3 && c.app.cellSel?.r0 === 0 && c.app.cellSel.r1 === 0);
  await cells(2, 1); // von unten nach oben gezogen
  await dropRow(2);
  await until(B, 'Die Auswahl schrumpft auf die übrige Zeile', (c) => c.getEl('t1').rows === 2 && c.app.cellSel?.r0 === 1 && c.app.cellSel.r1 === 1);
  await dropRow(1);
  await until(B, 'Nichts übrig: Auch die Tabelle ist nicht mehr gewählt', (c) => c.getEl('t1').rows === 1 && !c.app.cellSel && !c.app.sel.size);
  await B.keyboard.press('Delete');
  await wait(300);
  ok(await core(B, (c) => !!c.getEl('t1')), 'Entf löscht nicht die ganze Tabelle');
  await core(A, (c) => void c.act(() => c.tableStruct(c.getEl('t1'), { action: 'insertRows', at: 1, count: 1, size: 40 })));
  await until(B, 'Neue Zeile kommt an', (c) => c.getEl('t1').rows === 2);
  await cells(1, 1);
  await core(A, (c) => c.undo());
  await until(B, 'Auch zurückgenommene Zeilen heben die Wahl auf', (c) => c.getEl('t1').rows === 1 && !c.app.cellSel && !c.app.sel.size);

  console.log('=== Präsentation');
  await core(B, (c) => void c.app.emit('present', 'f1'));
  await until(B, 'Frage nach dem Publikum', () => [...document.querySelectorAll('.modal button')].some((x) => x.textContent === 'Nur für mich'));
  await answer(B, 'Nur für mich');
  const shows = (m, x) => until(B, m, (c, x) => {
    const r = c.visibleRect();
    return !document.querySelector('#present-mask').classList.contains('hidden') && Math.abs(r.x + r.w / 2 - x) < 40;
  }, x);
  await shows('Erste Folie', 3200);
  await change(A, 'f1', { x: 2000 });
  await shows('Der Ausschnitt zieht mit', 2200);
  await core(A, (c) => void c.act(() => c.deleteEls(['f0'])));
  await until(B, 'Eine spätere Folie fällt weg', () => document.querySelector('#present-bar').textContent.includes('1 / 2'));
  await core(A, (c) => void c.act(() => c.deleteEls(['f1'])));
  await shows('Gelöscht: weiter mit der nächsten Folie', 4200);
  await core(A, (c) => void c.act(() => c.deleteEls(['f2'])));
  await until(B, 'Keine Folie mehr: Die Präsentation endet', () => document.querySelector('#present-mask').classList.contains('hidden') && document.querySelector('#present-bar').classList.contains('hidden'));

  console.log('=== Mehrere Dateien');
  await core(B, (c) => ['a.xyz', 'b.xyz'].forEach((n) => c.app.emit('dropFile', new File(['x'], n), { x: 0, y: 0 })));
  await until(B, 'Eine Meldung nennt alle', () => ['2 von 2 Dateien', 'a.xyz', 'b.xyz'].every((s) => document.querySelector('#toast')?.textContent.includes(s)));

  console.log('=== Zufallsauswahl und niedrige Fenster');
  const names = Array.from({ length: 60 }, (_, i) => 'Name ' + (i + 1));
  await core(B, (c, names) => void c.app.sync.op({ op: 'picker', action: 'spin', names }), names);
  await until(B, 'Alle 60 Namen sind dabei', (c) => c.app.session.picker?.names.length === 60);
  await wait(3500);
  ok(await core(B, (c) => document.querySelector('.picker-name').textContent === '🎯 ' + c.app.session.picker.names[c.app.session.picker.result]), 'Das Rad steht nach kurzer Zeit auf dem Ergebnis');
  await core(B, (c) => void c.app.sync.op({ op: 'picker', action: 'clear' }));
  await B.setViewport({ width: 1280, height: 600 });
  await core(B, (c) => void c.app.sync.op({ op: 'estimation', action: 'start', elId: 'k1', deck: 'fib' }));
  await B.waitForSelector('#estimation [data-focus=reveal]');
  ok(await B.evaluate(() => {
    const people = document.querySelector('.est-people');
    for (let i = 0; i < 60; i++) people.append(people.firstElementChild.cloneNode(true));
    const r = document.querySelector('#estimation [data-focus=reveal]').getBoundingClientRect(), box = document.querySelector('#estimation').getBoundingClientRect();
    return box.bottom <= innerHeight && r.bottom <= box.bottom;
  }), 'Mit 60 Personen bleibt „Aufdecken“ erreichbar');
  await core(B, (c) => void c.app.sync.op({ op: 'estimation', action: 'close' }));
  await B.setViewport({ width: 900, height: 370 });
  await core(B, async () => (await import('/js/ui.js')).showSidePanel('actions'));
  ok(await B.evaluate(() => document.querySelector('#sidepanel').getBoundingClientRect().height > 180), 'Das Seitenpanel bleibt im niedrigen Fenster nutzbar', await B.evaluate(() => document.querySelector('#sidepanel').getBoundingClientRect().height));
  await B.setViewport({ width: 1280, height: 900 });

  console.log('=== Verlassen mit offenem Dialog');
  await edit(B, 'k1');
  await retype(B, 'Noch nicht gespeichert');
  const question = new Promise((go) => B.once('dialog', (d) => (go(d.type()), d.dismiss())));
  B.evaluate(() => location.reload()).catch(() => {});
  ok((await Promise.race([question, wait(5000)])) === 'beforeunload', 'Der Browser fragt nach');
  ok(await B.evaluate((s) => document.querySelector(s)?.value === 'Noch nicht gespeichert', field), 'Wer bleibt, hat die Eingabe noch');

  console.log('=== Abmeldung in einem anderen Tab');
  const other = await B.browserContext().newPage();
  await other.goto(BASE + '/impressum', { waitUntil: 'load' });
  await api(other, 'POST', '/api/auth/logout');
  await B.bringToFront();
  await until(B, 'Die Eingabe wartet verdeckt', () => !!document.querySelector('.idle-lock') && document.querySelector('.modal-back').closest('[inert]') !== null);
  ok((await api(other, 'POST', '/api/auth/login', { email: BEN[0], password: BEN[1] })).status === 200, 'Wieder angemeldet');
  await until(B, 'Es geht von selbst weiter', (c) => !document.querySelector('.idle-lock') && c.app.sync.connected);
  ok(await B.evaluate((s) => document.querySelector(s)?.value === 'Noch nicht gespeichert', field), 'Die Eingabe ist noch da');
  await B.click('.modal button[type=submit]');
  await until(A, 'und lässt sich speichern', (c) => c.getEl('k1').title === 'Noch nicht gespeichert');

  console.log('=== Zugriff entzogen');
  await edit(B, 'k1');
  await retype(B, 'Mein letzter Satz');
  const ben = (await api(A, 'GET', `/api/boards/${id}/members`)).body.members.find((m) => m.displayName === 'Ben');
  await api(A, 'DELETE', `/api/boards/${id}/members/${ben.id}`);
  await until(B, 'Die Eingabe lässt sich noch kopieren', () => document.querySelector('#lost-text')?.value.includes('Mein letzter Satz'));

  console.log('=== Selbst abgemeldet');
  await core(A, async () => void (await import('/js/util.js')).logout());
  await A.waitForFunction(() => location.pathname === '/login', { timeout: 15000 });
  await wait(1500);
  ok(await A.evaluate(() => location.search === '?loggedout=1'), 'Die Abmeldeseite erscheint, nicht der Weg zurück zum Board', A.url());

  ok(!errs.length, 'Keine Seitenfehler', errs);
  await b.close();
  console.log(f ? `FAIL ${f}` : 'Alles in Ordnung');
  process.exit(f ? 1 : 0);
})().catch((e) => {
  console.error('ABBRUCH', e);
  process.exit(1);
});
