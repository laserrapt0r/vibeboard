// Selten benutzte Bereiche: Sperre bei offenem Einfüge-Dialog, Kartendialog, Tastatur in Menüs und Werkzeugen, Dokument mit Ungespeichertem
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
const press = (p, key) => p.keyboard.press(key);
const fill = (p, sel, value) => p.evaluate((sel, value) => {
  const n = document.querySelector(sel);
  n.value = value;
  n.dispatchEvent(new Event('input', { bubbles: true }));
}, sel, value);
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
  const note = (id, x, o = {}) => ({ id, type: 'sticky', x, y: 0, w: 200, h: 200, text: id, fill: '#fff9b1', z: 2, ...o });
  const id = (await api(A, 'POST', '/api/boards', { name: 'Selten', elements: [note('n1', 0), { id: 'kopf', type: 'shape', shape: 'pill', x: 600, y: 0, w: 260, h: 90, text: 'Kopf', mind: true, z: 3 },
    { id: 'k1', type: 'card', x: 0, y: 400, w: 240, h: 120, title: 'Login bauen\nSchritt 1', assignee: 'Alex', coAssignees: [{ name: 'Kim' }], z: 4 }] })).body.id;
  const members = `/api/boards/${id}/members`;
  await api(A, 'POST', members, { email: BEN[0], role: 'editor', notify: false });
  const open = async (p) => {
    await p.goto(`${BASE}/board/${id}`, { waitUntil: 'load' });
    await until(p, 'Board offen', (c) => c.app.loaded && c.app.sync?.connected);
  };
  await open(A);
  await open(B);
  await B.bringToFront();
  const count = (p) => core(p, (c) => c.app.els.size);

  console.log('=== Diagramm aus Text bei gesperrtem Bearbeiten');
  await core(B, (c) => void c.app.emit('openDiagramText'));
  await B.waitForSelector('.diagram-split textarea');
  await fill(B, '.diagram-split textarea', 'flowchart TD\n  A[Mein Anfang] --> B[Ende]');
  const before = await count(B);
  await core(B, (c) => void (c.app.viewOnly = true));
  await B.click('.modal button[type=submit]');
  await until(B, 'Eine Meldung nennt die Sperre', () => document.querySelector('#toast')?.textContent.includes('gesperrt'));
  ok(await B.evaluate(() => document.querySelector('.diagram-split textarea')?.value.includes('Mein Anfang')), 'Dialog und Text bleiben');
  await core(B, (c) => void (c.app.viewOnly = false));
  await answer(B, 'Beispiel: Klassen');
  await until(B, 'Ein Beispiel ersetzt eigenen Text nur nach Rückfrage', () => document.querySelectorAll('.modal-back').length === 2);
  await answer(B, 'Abbrechen');
  ok(await B.evaluate(() => document.querySelector('.diagram-split textarea').value.includes('Mein Anfang')), 'Abbrechen behält ihn');
  await B.click('.modal button[type=submit]');
  await until(B, 'Danach lässt es sich einfügen', (c, n) => !document.querySelector('.modal-back') && c.app.els.size === n + 3, before);

  console.log('=== Kartendialog');
  await core(B, (c) => void c.app.emit('editCard', 'k1'));
  await B.waitForSelector('.assignee-chips .blocker');
  await B.evaluate(() => document.querySelector('.assignee-chips .blocker button').click());
  await fill(B, '.assignee-field input', 'Alex');
  await B.click('.modal button[type=submit]');
  await until(A, 'Die neue Reihenfolge der Zuständigen gilt', (c) => c.getEl('k1').assignee === 'Kim' && c.getEl('k1').coAssignees?.[0]?.name === 'Alex');
  ok((await core(A, (c) => c.getEl('k1').title)) === 'Login bauen\nSchritt 1', 'Der mehrzeilige Titel bleibt, wie er war');

  await until(B, 'Dialog zu', () => !document.querySelector('.modal-back'));
  await core(B, (c) => void c.app.emit('editCard', 'k1'));
  await B.waitForSelector('.modal select[aria-label="Priorität"]');
  await core(A, (c) => void c.act(() => c.updateEl('k1', { tags: ['Bug'] })));
  await until(B, 'Ein Label kommt bei offenem Dialog an', (c) => c.getEl('k1').tags?.[0] === 'Bug');
  await B.select('.modal select[aria-label="Priorität"]', 'high');
  await B.click('.modal button[type=submit]');
  await until(A, 'Die Priorität ist gesetzt', (c) => c.getEl('k1').priority === 'high');
  ok((await core(A, (c) => c.getEl('k1').tags?.[0])) === 'Bug', 'Das inzwischen vergebene Label bleibt');

  console.log('=== Tastatur');
  await core(B, (c) => {
    c.setTool('select');
    c.setSelection(['n1']);
    document.activeElement?.blur();
  });
  await core(B, async () => {
    const { menu } = await import('/js/menu.js');
    menu(document.querySelector('#btn-help'), [{ label: 'Eins', onClick() {} }, { label: 'Zwei', onClick() {} }]);
  });
  const at = await core(B, (c) => c.getEl('n1').x);
  await press(B, 'ArrowRight');
  await press(B, 'Delete');
  ok(await core(B, (c, at) => c.getEl('n1')?.x === at, at), 'Pfeil und Entf im Menü lassen das Gewählte in Ruhe');
  await press(B, 'Escape');
  const size = await count(B);
  await core(B, (c) => c.setSelection(['kopf']));
  await press(B, 'Shift');
  await B.focus('#btn-help');
  await press(B, 'Tab');
  await wait(300);
  ok((await count(B)) === size, 'Tab auf einem Knopf legt keinen Knoten an');
  await core(B, (c) => {
    document.activeElement?.blur();
    c.setSelection(['kopf']);
  });
  await press(B, 'Tab');
  await until(B, 'Auf dem Board legt Tab einen Knoten an', (c, n) => c.app.els.size > n && !!c.app.editing, size);
  await press(B, 'Escape');
  await core(B, (c) => {
    c.finishEdit();
    c.setSelection([]);
    document.activeElement?.blur();
  });
  await press(B, 'm');
  await press(B, 'Enter');
  await until(B, 'M und Enter beginnen eine Mindmap', (c) => c.getEl(c.app.editing?.id)?.mind && !c.getEl(c.app.editing.id).text);
  await B.keyboard.type('Thema');
  await core(B, (c) => {
    c.finishEdit();
    c.setSelection([]);
    document.activeElement?.blur();
  });
  await B.focus('#tools [data-tool=frame]');
  await press(B, 'Enter');
  await press(B, 'Enter');
  await until(B, 'Werkzeug mit der Tastatur gewählt: Das nächste Enter legt an', (c) => [...c.app.els.values()].some((e) => e.type === 'frame'));
  await core(B, (c) => {
    c.finishEdit();
    c.setSelection([]);
  });

  console.log('=== Dokument: gelöscht und zurückgeholt, während jemand schreibt');
  await core(A, (c) => c.act(() => c.setEl(c.makeElement('doc', 1500, 300, { id: 'd1', title: 'Protokoll' }))));
  await until(B, 'Dokument da', (c) => c.getEl('d1')?.docRef);
  await core(B, (c) => void c.app.emit('openDoc', 'd1'));
  await B.waitForSelector('#doc-field');
  await B.focus('#doc-field');
  await B.keyboard.type('Erster Satz.');
  await until(B, 'gespeichert', () => document.querySelector('#doc-state').textContent === 'Gespeichert');
  await core(A, (c) => {
    c.setSelection([]);
    c.deleteEls(['d1']);
  });
  await B.keyboard.type(' Zweiter');
  await until(B, 'Gelöschtes wird genannt', () => document.querySelector('#doc-state')?.textContent.includes('gelöscht'));
  await core(A, (c) => c.undo());
  await until(B, 'Zurückgeholt', (c) => !!c.getEl('d1'));
  await B.keyboard.type(' Satz.');
  await until(B, 'Danach wird weiter gespeichert', () => document.querySelector('#doc-state')?.textContent === 'Gespeichert' && document.querySelector('#doc-field').value === 'Erster Satz. Zweiter Satz.');

  console.log('=== Dokument: Angefangenes übersteht das erzwungene Neuladen');
  await B.evaluate(() => {
    const real = window.fetch;
    window.fetch = (u, o) => (String(u).includes('/docs/') && o?.method === 'PUT' ? Promise.reject(new TypeError('aus')) : real(u, o));
  });
  await B.keyboard.type(' Nur hier.');
  await until(B, 'noch nicht gespeichert', (c) => {
    const list = [];
    c.app.emit('drafts', list);
    return list.some((t) => t?.includes('Nur hier.'));
  });
  const ben = (await api(A, 'GET', members)).body.members.find((m) => m.displayName === 'Ben');
  await Promise.all([B.waitForNavigation({ waitUntil: 'load', timeout: 30000 }), api(A, 'PATCH', `${members}/${ben.id}`, { role: 'commenter' })]);
  await until(B, 'Der Text steht zum Kopieren da', () => document.querySelector('.lost-text')?.value.includes('Nur hier.'));
  await answer(B, 'Schließen');
  await until(B, 'Ohne Kopieren fragt auch „Schließen“ nach', () => document.querySelectorAll('.modal-back').length === 2);
  await answer(B, 'Schließen');

  console.log('=== Kommentieren ohne Maus');
  await until(B, 'Rolle Kommentieren', (c) => c.app.loaded && c.app.realRole === 'commenter' && !document.querySelector('.modal-back'));
  await B.evaluate(() => document.activeElement?.blur());
  await press(B, 'c');
  await press(B, 'Enter');
  await until(B, 'C und Enter öffnen einen neuen Kommentar', () => !!document.querySelector('.comment-pop textarea'));

  ok(!errs.length, 'Keine Seitenfehler', errs);
  await b.close();
  console.log(f ? `FAIL ${f}` : 'Alles in Ordnung');
  process.exit(f ? 1 : 0);
})().catch((e) => {
  console.error('ABBRUCH', e);
  process.exit(1);
});
