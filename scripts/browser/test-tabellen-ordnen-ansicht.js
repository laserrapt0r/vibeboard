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
// Über die Tastatur: Nach einem Sprung bewegt sich die Leiste noch
const openView = async (p) => {
  await select(p);
  await p.waitForSelector('#ctxbar button[title="Tabellenansicht …"]', { visible: true });
  await p.focus('#ctxbar button[title="Tabellenansicht …"]');
  await p.keyboard.press('Enter');
  await p.waitForSelector('.table-view-grid');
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

    // Ansicht als Betrachter, ganz mit der Tastatur
    await select(C);
    await C.waitForSelector('#ctxbar button[title="Tabellenansicht …"]', { visible: true });
    ok((await C.$$('#ctxbar button')).length === 1, 'Betrachter haben nur die Ansicht in der Leiste');
    await C.focus('#ctxbar button');
    await C.keyboard.press('Enter');
    await C.waitForSelector('.table-view-grid');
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

    // Verborgenes öffnet nicht, und wird die Tabelle gelöscht, schließt die Ansicht
    await core(C, (c) => {
      const t = c.getEl('t');
      c.app.els.set('t', { ...t, hidden: true });
      c.app.emit('openTableView', 't');
      c.app.els.set('t', t);
    });
    ok(!(await C.$('.table-view')) && /nicht zu sehen/.test(await core(C, toast)), 'verborgene Tabelle öffnet nicht', await core(C, toast));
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
    await openView(G);
    await until(G, 'auch Gäste haben die Ansicht', 'Strom Gas Miete Brot', view);
    await core(A, (c) => c.deleteEls(['t']));
    for (const [p, n] of [[C, 'Cleo'], [G, 'Gast']]) await until(p, `${n}: gelöscht, die Ansicht schließt mit Hinweis`, [false, true], () => [!!document.querySelector('.table-view'), /Ansicht wurde geschlossen/.test(document.getElementById('toast')?.textContent)]);
  }
  ok(!errs.length, 'keine Fehler in den Browsern', errs.slice(0, 5));
  console.log(f ? `${f} FEHLER` : 'ALLE OK');
  await b.close();
  process.exit(f ? 1 : 0);
})().catch((e) => {
  console.log('ABBRUCH ' + e.stack);
  process.exit(1);
});
