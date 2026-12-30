// Tabellenzeilen für alle ordnen, während jemand tippt, samt Rückgängig, und die Tabellenansicht für eine Person: als Betrachter, als Gast, mit der
// Tastatur und auf dem Handy. Einmal mit Live-Stream, einmal im Rückfall-Transport. Gewartet wird auf Zustände, nicht auf Zeiten.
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
const core = (p, fn, ...a) => p.evaluate(`import('/js/core.js').then((c) => (${fn.toString()})(c, ...${JSON.stringify(a)}))`);
// Wartet, bis fn den Wert want liefert, höchstens 15 Sekunden
const until = async (p, m, want, fn, ...a) => {
  const end = Date.now() + 15000, aim = JSON.stringify(want);
  let v;
  do {
    v = await core(p, fn, ...a);
    if (JSON.stringify(v) === aim) return ok(true, m);
    await wait(80);
  } while (Date.now() < end);
  ok(false, m, v);
};
const board = (c, col) => c.getEl('t')?.cells.map((r) => (col === undefined ? r[0] : r[0] + ':' + r[col])).join(' ');
const view = () => [...document.querySelectorAll('.table-view-grid tbody tr:not(.table-group)')].map((r) => r.querySelector('td').textContent).join(' ');
const status = () => document.querySelector('.table-view .card-tools [role=status]')?.textContent;
const said = () => document.querySelector('.table-view > .sr-only')?.textContent;
const toast = () => document.getElementById('toast')?.textContent || '';
const focused = () => document.activeElement?.dataset.focus || document.activeElement?.id || '';
const sorts = () => [...document.querySelectorAll('.table-view-grid thead th[aria-sort]')].map((x) => x.getAttribute('aria-sort')).join();
const pick = async (p, ...labels) => {
  for (const label of labels) {
    await p.waitForFunction((l) => [...document.querySelectorAll('.popover [role^=menuitem] .mi-label')].some((x) => x.textContent === l), {}, label);
    await p.evaluate((l) => [...document.querySelectorAll('.popover [role^=menuitem]')].find((x) => x.querySelector('.mi-label')?.textContent === l).click(), label);
  }
};
const select = (p, cell = null) => core(p, (c, cell) => {
  c.setTool('select');
  c.setSelection(['t']);
  c.app.cellSel = cell && { id: 't', r0: cell[0], c0: cell[1], r1: cell[2] ?? cell[0], c1: cell[3] ?? cell[1] };
  c.app.emit('selection');
}, cell);
const menu = async (p, ...labels) => {
  await p.waitForSelector('#ctxbar [data-more]', { visible: true });
  await p.evaluate(() => document.querySelector('#ctxbar [data-more]').click());
  await pick(p, ...labels);
};
// Mitte einer Zelle am Bildschirm. Nach einem Sprung bewegt sich das Board noch: warten, bis es steht.
const spot = async (p, r, c) => {
  const at = () => core(p, (k, r, c) => {
    const t = k.getEl('t'), s = document.getElementById('stage').getBoundingClientRect();
    const q = k.toScreen(t.x + ((c + 0.5) * t.w) / t.cols, t.y + ((r + 0.5) * t.h) / t.rows);
    return { x: Math.round(s.left + q.x), y: Math.round(s.top + q.y) };
  }, r, c);
  for (let last = null, i = 0; i < 50; i++) {
    const now = await at();
    if (JSON.stringify(now) === JSON.stringify(last)) return now;
    last = now;
    await wait(150);
  }
  throw new Error('Das Board kommt nicht zur Ruhe');
};
// Wie jemand mit der Maus: Beim Ansehen entsteht keine Auswahl
const openView = async (p, r = 2, c = 1) => {
  const at = await spot(p, r, c);
  await p.mouse.click(at.x, at.y, { count: 2 });
  await p.waitForSelector('.table-view-grid', { timeout: 8000 });
};
const rightClick = async (p, r = 2, c = 1) => {
  const at = await spot(p, r, c);
  await p.mouse.click(at.x, at.y, { button: 'right' });
  await p.waitForSelector('.popover .react-row', { timeout: 8000 });
};
/** Was wer nur ansehen darf mit der Maus erreicht: Doppelklick, Kontextmenü, Reagieren, Verschieben */
const byMouse = async (p, name, A) => {
  await openView(p);
  ok(!(await core(p, (c) => c.app.sel.size)), `${name}: Doppelklick öffnet die Ansicht, ohne Auswahl`);
  await p.keyboard.press('Escape');
  await until(p, `${name}: Esc schließt`, false, () => !!document.querySelector('.table-view'));
  await rightClick(p);
  await pointAt(p, '.popover .menu-item');
  await until(p, `${name}: Eintrag im Kontextmenü`, true, () => !!document.querySelector('.table-view-grid') && !document.querySelector('.popover'));
  await p.keyboard.press('Escape');
  await until(p, `${name}: wieder zu`, false, () => !!document.querySelector('.table-view'));
  const count = (c) => Object.keys(c.getEl('t').reactions?.['👍'] || {}).length, before = await core(A, count);
  await rightClick(p);
  await pointAt(p, '.popover .react-row button[title$="👍"]');
  await until(A, `${name}: Reagieren geht weiter`, before + 1, count);
  ok(!(await p.$('.table-view')), `${name}: und öffnet nichts`);
  const at = await spot(p, 2, 1), x0 = await core(p, (c) => c.app.view.x);
  await p.mouse.move(at.x, at.y);
  await p.mouse.down();
  await p.mouse.move(at.x + 60, at.y + 30, { steps: 5 });
  await p.mouse.up();
  await until(p, `${name}: Ziehen auf der Tabelle verschiebt die Fläche`, true, (c, x0) => c.app.view.x !== x0 && !document.querySelector('.table-view'), x0);
};
// Echter Klick auf ein Element der Oberfläche
const pointAt = async (p, sel) => {
  const q = await p.$eval(sel, (x) => { const r = x.getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2 }; });
  await p.mouse.click(q.x, q.y);
};
const open = async (p, id, query = '') => {
  await p.goto(`${BASE}/board/${id}${query}`, { waitUntil: 'load' });
  await p.waitForFunction(() => import('/js/core.js').then(({ app }) => app.loaded && !!app.sync?.connected && app.els.has('t')), { timeout: 20000 });
};

(async () => {
  const b = await launch(), errs = [];
  const person = async (name, email, pw) => {
    const p = await (await b.createBrowserContext()).newPage();
    p.on('pageerror', (e) => errs.push(name + ' ' + e.message));
    await p.goto(BASE + '/login', { waitUntil: 'networkidle0' });
    if (email && (await api(p, 'POST', '/api/auth/login', { login: email, password: pw })).status >= 300) throw new Error('Anmeldung ' + email);
    return p;
  };
  const A = await person('A', 'admin@test.example', 'Rotkehlchen-Wolke-47'), B = await person('B', 'ben@example.org', 'Gewitter-Laterne-83'), C = await person('C', 'cleo@example.org', 'Gewitter-Laterne-83'), G = await person('G');
  // Eingaben erreichen auch Seiten, die nicht vorn liegen
  for (const p of [A, B, C, G]) await (await p.createCDPSession()).send('Emulation.setFocusEmulationEnabled', { enabled: true });

  for (const query of ['', '?transport=poll']) {
    console.log('=== ' + (query ? 'Rückfall-Transport' : 'Live-Stream'));
    const cells = [['Posten', 'Betrag', 'Art', 'Notiz'], ['Miete', '900', 'fest', ''], ['Strom', '80', 'offen', ''], ['Gas', '70', 'offen', ''], ['Brot', '5', '', ''], ['Summe', '=SUMME(B2:B5)', '', '']];
    const id = (await api(A, 'POST', '/api/boards', { name: 'Ordnen', elements: [{ id: 't', type: 'table', x: 0, y: 0, w: 640, h: 300, z: 1, rows: 6, cols: 4, cells, colDefs: [null, { t: 'currency', cur: 'EUR' }, { t: 'select', opts: [{ n: 'offen', c: 'red' }, { n: 'fest', c: 'green' }] }, null] }] })).body.id;
    await api(A, 'POST', `/api/boards/${id}/members`, { email: 'ben@example.org', role: 'editor' });
    await api(A, 'POST', `/api/boards/${id}/members`, { email: 'cleo@example.org', role: 'viewer' });
    for (const p of [A, B, C]) await open(p, id, query);

    // Ben tippt mit der Tastatur in „Strom“, währenddessen ordnet A
    await core(B, (c) => c.startEdit('t', { cell: [2, 3] }));
    await B.keyboard.type('Zähler ');
    await select(A, [1, 1]);
    await menu(A, 'Spalte „Betrag“', 'Aufsteigend ordnen');
    await B.keyboard.type('ablesen', { delay: 25 });
    await until(B, 'Ben sieht die neue Reihenfolge, die Summe bleibt unten', 'Posten Brot Gas Strom Miete Summe', board);
    await B.keyboard.type(' bitte', { delay: 25 });
    await until(B, 'sein Editor steht weiter in seiner Zeile', [3, 3], (c) => c.app.editing?.cell);
    const typed = 'Posten:Notiz Brot: Gas: Strom:Zähler ablesen bitte Miete: Summe:';
    for (const [p, n] of [[A, 'A'], [B, 'Ben'], [C, 'Cleo']]) await until(p, `${n}: Alles Getippte steht bei „Strom“`, typed, board, 3);
    ok(/Zeilen geordnet/.test(await core(A, toast)), 'Ansage nach dem Ordnen', await core(A, toast));
    await until(A, 'die aktive Zelle bleibt bei „Miete“', [4, 1, 4, 1], (c) => c.app.cellSel && [c.app.cellSel.r0, c.app.cellSel.c0, c.app.cellSel.r1, c.app.cellSel.c1]);
    await B.keyboard.press('Escape');
    await until(B, 'Eingabe beendet', false, (c) => !!c.app.editing);

    // Rückgängig und Wiederholen über die Tastatur, der fremde Text bleibt
    await A.keyboard.down('Control');
    await A.keyboard.press('z');
    await A.keyboard.up('Control');
    for (const p of [A, B]) await until(p, 'Rückgängig stellt die Reihenfolge her, der fremde Text bleibt', 'Posten:Notiz Miete: Strom:Zähler ablesen bitte Gas: Brot: Summe:', board, 3);
    await until(A, 'die Summe rechnet weiter richtig', '=SUMME(B2:B5)', (c) => c.getEl('t').cells[5][1]);
    await A.keyboard.down('Control');
    await A.keyboard.press('y');
    await A.keyboard.up('Control');
    await until(B, 'Wiederholen ebenso', typed, board, 3);

    // Schon geordnet: nichts geht hinaus
    const seq = await core(A, (c) => c.app.sync.streamSeq);
    await select(A, [1, 1]);
    await menu(A, 'Spalte „Betrag“', 'Aufsteigend ordnen');
    await until(A, 'Hinweis, wenn schon alles geordnet ist', true, () => /schon in dieser Reihenfolge/.test(document.getElementById('toast')?.textContent));
    ok(await core(A, (c, seq) => !c.app.sync.pendingOps().length && c.app.sync.streamSeq === seq, seq), 'und nichts wird gesendet');

    // Dialog mit mehreren Spalten, mit der Tastatur abgeschickt. Eine Auswahl über mehrere Zeilen schrumpft auf die aktive Zelle.
    await select(A, [1, 0, 2, 0]);
    await menu(A, 'Zeilen ordnen …');
    await A.waitForSelector('.row-order');
    ok(await core(A, () => document.activeElement.matches('.row-order select')), 'der Fokus steht im Dialog');
    await A.select('[data-focus=col0]', '2');
    await A.select('[data-focus=col1]', '1');
    await A.select('[data-focus=dir1]', 'desc');
    if (process.env.SHOTS) await A.screenshot({ path: process.env.SHOTS + '/dialog.png' });
    await A.focus('.row-order button[type=submit]');
    await A.keyboard.press('Enter');
    for (const p of [A, B]) await until(p, 'nach Art, dann Betrag absteigend, Leeres zuletzt', 'Posten Strom Gas Miete Brot Summe', board);
    await until(A, 'Auswahl: nur noch die aktive Zelle „Gas“', [2, 0, 2, 0], (c) => c.app.cellSel && [c.app.cellSel.r0, c.app.cellSel.c0, c.app.cellSel.r1, c.app.cellSel.c1]);

    // Senkrecht verbundene Zellen
    await core(A, (c) => c.act(() => c.tablePatch(c.getEl('t'), { styles: [[1, 3, { rs: 2 }]] })));
    await select(A, [1, 0]);
    await menu(A, 'Spalte „Posten“', 'Aufsteigend ordnen');
    await until(A, 'Hinweis bei verbundenen Zellen', true, () => /über mehrere Zeilen verbunden/.test(document.getElementById('toast')?.textContent));
    ok((await core(A, board)) === 'Posten Strom Gas Miete Brot Summe', 'die Reihenfolge bleibt');
    await core(A, (c) => c.undo());
    await until(C, 'Verbindung wieder fort', false, (c) => !!c.getEl('t').styles?.[1]?.[3]?.rs);

    // Ansicht als Betrachter: Öffnen mit der Maus, darin alles mit der Tastatur
    await byMouse(C, 'Cleo', A);
    await openView(C);
    ok((await core(C, focused)) === 'col:0' && (await core(C, sorts)) === 'none,none,none,none', 'der Fokus steht auf der ersten Spalte', [await core(C, focused), await core(C, sorts)]);
    ok((await core(C, view)) === 'Strom Gas Miete Brot' && (await core(C, status)) === '4 Zeilen', 'zeigt die Zeilen, die Summe steht im Fuß', [await core(C, view), await core(C, status)]);
    ok(/1\.055,00/.test(await core(C, () => document.querySelector('.table-view-grid tfoot')?.textContent)), 'mit ihrem Ergebnis');
    await C.keyboard.press('Tab');
    await C.keyboard.press('Enter');
    await until(C, 'Eingabe ordnet nach Betrag', ['Brot Gas Strom Miete', 'none,ascending,none,none', 'Aufsteigend geordnet nach „Betrag“'], () => [[...document.querySelectorAll('.table-view-grid tbody tr')].map((r) => r.querySelector('td').textContent).join(' '), [...document.querySelectorAll('.table-view-grid thead th[aria-sort]')].map((x) => x.getAttribute('aria-sort')).join(), document.querySelector('.table-view > .sr-only').textContent]);
    await C.keyboard.press('Enter');
    await until(C, 'noch einmal: absteigend', 'Miete Strom Gas Brot', view);
    ok(/Absteigend/.test(await core(C, said)) && (await core(C, focused)) === 'col:1', 'Ansage, und der Fokus bleibt', [await core(C, said), await core(C, focused)]);
    ok((await core(C, board)) === 'Posten Strom Gas Miete Brot Summe' && (await core(A, board)) === 'Posten Strom Gas Miete Brot Summe', 'das Board bleibt unverändert');

    // Jemand schreibt und fügt eine Spalte davor ein: Die Ansicht folgt
    await core(A, (c) => c.act(() => c.tablePatch(c.getEl('t'), { cells: [[4, 1, '950']] })));
    await until(C, 'folgt einem geänderten Betrag', 'Brot Miete Strom Gas', view);
    await core(A, (c) => c.act(() => c.tableStruct(c.getEl('t'), { action: 'insertCols', at: 1, count: 1 })));
    await until(C, 'geordnet bleibt nach „Betrag“, auch mit einer Spalte davor', 'none,none,descending,none,none', sorts);
    await core(A, (c) => c.undo());
    await until(C, 'und wieder ohne sie', 'none,descending,none,none', sorts);

    // Suchen, filtern, gruppieren
    await C.click('[data-focus=filter]');
    await C.keyboard.type('zähler');
    await until(C, 'Suche mit Trefferzahl', ['Strom', '1 von 4 Zeilen'], () => [[...document.querySelectorAll('.table-view-grid tbody tr')].map((r) => r.querySelector('td').textContent).join(' '), document.querySelector('.table-view .card-tools [role=status]').textContent]);
    await C.click('[data-focus=reset]');
    await until(C, 'zurückgesetzt', '4 Zeilen', status);
    await C.select('[data-focus=where]', '2');
    await C.select('[data-focus=value]', 'offen');
    await C.click('[data-focus=add]');
    await until(C, 'Filter auf „offen“', ['Strom Gas', '2 von 4 Zeilen', false], () => [[...document.querySelectorAll('.table-view-grid tbody tr')].map((r) => r.querySelector('td').textContent).join(' '), document.querySelector('.table-view .card-tools [role=status]').textContent, !!document.querySelector('.table-view-grid tfoot')]);
    await C.click('[data-focus="chip:0"]');
    await until(C, 'Filter entfernt', '4 Zeilen', status);
    await C.select('[data-focus=group]', '2');
    await until(C, 'gruppiert in der Reihenfolge der Auswahlwerte', ['offen 2', 'fest 1', 'Ohne „Art“ 1'], () => [...document.querySelectorAll('.table-group button')].map((x) => x.textContent.slice(2)));
    await C.focus('[data-focus="fold:0"]');
    await C.keyboard.press('Enter');
    await until(C, 'eine Gruppe zugeklappt', ['false', 'Miete Brot'], () => [document.querySelector('[data-focus="fold:0"]').getAttribute('aria-expanded'), [...document.querySelectorAll('.table-view-grid tbody tr:not(.table-group)')].map((r) => r.querySelector('td').textContent).join(' ')]);
    await C.keyboard.press('Escape');
    await until(C, 'Esc schließt', false, () => !!document.querySelector('.table-view'));

    // Gemerkt wird die Ordnung, nicht der Filter. Pfeiltasten und Eingabe führen zur Zelle.
    await openView(C);
    await until(C, 'Ordnung und Gruppen sind noch da', ['none,descending,none,none', 3], () => [[...document.querySelectorAll('.table-view-grid thead th[aria-sort]')].map((x) => x.getAttribute('aria-sort')).join(), document.querySelectorAll('.table-group').length]);
    await C.focus('.table-row[tabindex="0"]');
    await C.keyboard.press('ArrowDown');
    await C.keyboard.press('End');
    await C.keyboard.press('ArrowUp');
    ok((await C.$$('.table-row[tabindex="0"]')).length === 1 && (await core(C, focused)) === 'row:3', 'Pfeiltasten wandern durch die Zeilen', await core(C, focused));
    await C.keyboard.press('Enter');
    await until(C, 'Eingabe führt zur Zeile auf dem Board', [false, 3, 'stage'], (c) => [!!document.querySelector('.table-view'), c.app.cellSel?.r0, document.activeElement.id]);

    // Der Sprung hat eine Zelle gewählt: Jetzt steht die Ansicht auch in der Leiste
    await C.waitForSelector('#ctxbar button[title="Tabellenansicht …"]', { visible: true });
    ok((await C.$$('#ctxbar button')).length === 1, 'Betrachter haben nur die Ansicht in der Leiste');
    await C.focus('#ctxbar button');
    await C.keyboard.press('Enter');
    await until(C, 'und öffnet sich von dort', true, () => !!document.querySelector('.table-view-grid'));
    await C.keyboard.press('Escape');

    // Verborgenes öffnet nicht, und wird die Tabelle gelöscht, schließt die Ansicht
    await core(C, (c) => {
      const t = c.getEl('t');
      c.app.els.set('t', { ...t, hidden: true });
      c.app.emit('openTableView', 't');
    });
    ok(!(await C.$('.table-view')) && /nicht zu sehen/.test(await core(C, toast)), 'verborgene Tabelle öffnet nicht', await core(C, toast));
    const veiled = await spot(C, 2, 1);
    await C.mouse.click(veiled.x, veiled.y, { count: 2 });
    await C.mouse.click(veiled.x, veiled.y, { button: 'right' });
    await wait(400);
    ok((await core(C, (c) => c.getEl('t').hidden)) && !(await C.$('.table-view, .popover')), 'auch nicht per Doppelklick oder Rechtsklick');
    await core(C, (c) => {
      const { hidden, ...t } = c.getEl('t');
      c.app.els.set('t', t);
    });
    await openView(C);
    await C.waitForSelector('.table-view-grid');
    if (!query) {
      // Handy und dunkle Darstellung
      await C.setViewport({ width: 390, height: 780 });
      await C.evaluate(() => globalThis.ColorScheme.set('dark'));
      await C.click('[data-focus=filter]');
      await wait(200);
      const m = await C.evaluate(() => {
        const box = document.querySelector('.table-view-scroll').getBoundingClientRect(), modal = document.querySelector('.modal').getBoundingClientRect();
        return { page: document.documentElement.scrollWidth, w: modal.width, right: box.right, h: box.height, note: getComputedStyle(document.querySelector('.table-view-grid thead th')).backgroundColor };
      });
      ok(m.page <= 390 && m.w <= 390 && m.right <= 390 && m.h > 200, 'passt auf ein Handy, nur die Tabelle rollt', m);
      ok(m.note === 'rgb(51, 53, 60)', 'dunkle Kopfzeile', m.note);
      if (process.env.SHOTS) await C.screenshot({ path: process.env.SHOTS + '/handy-dunkel.png' });
      await C.evaluate(() => globalThis.ColorScheme.set('light'));
      await C.setViewport({ width: 1280, height: 900 });
      if (process.env.SHOTS) await C.screenshot({ path: process.env.SHOTS + '/ansicht.png' });
    }
    // Gast mit „Ansehen“
    const { token } = (await api(A, 'POST', `/api/boards/${id}/guest-links`, { role: 'viewer', days: 1 })).body;
    // Abmelden auf einer Seite ohne Programm: Das Board ginge sonst von selbst zur Anmeldung, dem nächsten Aufruf dazwischen
    await G.goto(BASE + '/css/app.css');
    if (query) await api(G, 'POST', '/api/auth/logout');
    await G.goto(BASE + '/login', { waitUntil: 'networkidle0' });
    ok((await api(G, 'POST', '/api/guest/join', { token, name: 'Gerd', consent: true })).status === 200, 'Gast beigetreten');
    await open(G, id, query);
    await byMouse(G, 'Gast', A);
    await openView(G);
    await until(G, 'auch Gäste haben die Ansicht', 'Strom Gas Miete Brot', view);
    await core(A, (c) => c.deleteEls(['t']));
    for (const [p, n] of [[C, 'Cleo'], [G, 'Gast']]) await until(p, `${n}: gelöscht, die Ansicht schließt mit Hinweis`, [false, true], () => [!!document.querySelector('.table-view'), /Ansicht wurde geschlossen/.test(document.getElementById('toast')?.textContent)]);
  }

  console.log('=== Lange Tabelle: Rollen, Filterwert und Klicks, während andere schreiben');
  const long = [['Name', 'Art'], ...Array.from({ length: 60 }, (_, i) => ['N' + (i + 1), 'w' + (1 + (i % 9))])];
  const id = (await api(A, 'POST', '/api/boards', { name: 'Lang', elements: [{ id: 't', type: 'table', x: 0, y: 0, w: 400, h: 1830, z: 1, rows: 61, cols: 2, cells: long }] })).body.id;
  await api(A, 'POST', `/api/boards/${id}/members`, { email: 'cleo@example.org', role: 'commenter' });
  for (const p of [A, C]) await open(p, id);
  const patch = (...cells) => core(A, (c, cells) => c.act(() => c.tablePatch(c.getEl('t'), { cells })), cells);
  const shows = (text) => until(C, `„${text}“ ist angekommen`, true, (c, text) => [...document.querySelectorAll('.table-view-grid td')].some((x) => x.textContent === text), text);

  // Zwei Tipps mit dem Finger, hier mit „Kommentieren“
  const cdp = await C.createCDPSession(), tip = await spot(C, 30, 0);
  for (let i = 0; i < 2; i++) {
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [tip] });
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    await wait(60);
  }
  await until(C, 'zweimal tippen öffnet die Ansicht', true, () => !!document.querySelector('.table-view-grid'));

  await C.focus('[data-focus="row:3"]');
  await C.$eval('.table-view-scroll', (x) => (x.scrollTop = 700));
  const top = await C.$eval('.table-view-scroll', (x) => x.scrollTop);
  await patch([40, 0, 'Neu40']);
  await shows('Neu40');
  const after = await core(C, () => [document.querySelector('.table-view-scroll').scrollTop, document.activeElement.dataset.focus]);
  ok(top > 500 && JSON.stringify(after) === JSON.stringify([top, 'row:3']), 'die Rollposition bleibt, der Fokus auch', [top, after]);

  // Ein Klick zwischen dem Umbau und dem Zeichnen: im selben Zug, in dem der Umbau ankommt
  const during = (label, cell) => core(C, (c, label, cell) => {
    const row = [...document.querySelectorAll('.table-view-grid tbody tr')].find((x) => x.querySelector('td').textContent === label);
    const once = () => {
      c.app.off('tablemoved', once);
      Promise.resolve().then(() => (cell ? row.querySelector('td') : row.querySelector('button')).click());
      window.clicked = true;
    };
    window.clicked = false;
    c.app.on('tablemoved', once);
  }, label, cell);
  const landed = (c) => [window.clicked, !!document.querySelector('.table-view'), c.app.cellSel ? c.getEl('t').cells[c.app.cellSel.r0][0] : null];
  for (const cell of [false, true]) {
    if (!(await C.$('.table-view'))) await openView(C, 22, 0); // steht nach dem Sprung in der Mitte
    await core(C, (c) => (c.app.cellSel = null));
    await during('N20', cell);
    await core(A, (c) => c.act(() => c.tableStruct(c.getEl('t'), { action: 'insertRows', at: 2, count: 2 })));
    await until(C, `Klick auf ${cell ? 'eine Zelle' : 'eine Zeilennummer'} trifft trotz eingefügter Zeilen`, [true, false, 'N20'], landed);
  }
  await openView(C, 22, 0);
  await core(C, (c) => (c.app.cellSel = null));
  for (const cell of [false, true]) {
    const name = cell ? 'N31' : 'N30';
    await during(name, cell);
    await core(A, (c, name) => c.act(() => c.tableStruct(c.getEl('t'), { action: 'deleteRows', at: c.getEl('t').cells.findIndex((x) => x[0] === name), count: 1 })), name);
    await until(C, `Klick auf die eben gelöschte Zeile ${name} wählt nichts`, [true, true, null], landed);
    await until(C, 'und sie verschwindet', false, (c, name) => [...document.querySelectorAll('.table-view-grid td')].some((x) => x.textContent === name), name);
  }

  // Der gewählte Filterwert gehört der Person, auch wenn der Fokus schon auf „Filtern“ steht
  await C.click('[data-focus=filter]');
  await C.select('[data-focus=where]', '1');
  await C.select('[data-focus=value]', 'w7');
  await C.focus('[data-focus=add]');
  const rowsOf = (c, art) => c.getEl('t').cells.flatMap((x, r) => (x[1] === art ? [r] : []));
  await patch([(await core(A, rowsOf, 'w1'))[0], 1, 'a-neu']);
  await shows('a-neu');
  ok((await C.$eval('[data-focus=value]', (x) => x.value)) === 'w7' && (await core(C, focused)) === 'add', 'ein neuer Wert verstellt die Wahl nicht', await C.$eval('[data-focus=value]', (x) => x.value));
  await patch(...(await core(A, rowsOf, 'w7')).map((r) => [r, 1, 'fort']));
  await shows('fort');
  ok((await C.$eval('[data-focus=value]', (x) => x.value)) === 'w7', 'auch nicht, wenn keine Zeile ihn mehr hat', await C.$eval('[data-focus=value]', (x) => x.value));
  await C.keyboard.press('Enter');
  await until(C, 'gefiltert wird nach dem Gewählten', ['Art: w7 ✕', true], () => [document.querySelector('[data-focus="chip:0"]')?.textContent, /^0 von /.test(document.querySelector('.table-view .card-tools [role=status]').textContent)]);
  ok(!errs.length, 'keine Fehler in den Browsern', errs.slice(0, 5));
  console.log(f ? `${f} FEHLER` : 'ALLE OK');
  await b.close();
  process.exit(f ? 1 : 0);
})().catch((e) => {
  console.log('ABBRUCH ' + e.stack);
  process.exit(1);
});
