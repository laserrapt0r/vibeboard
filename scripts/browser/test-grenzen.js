// Größengrenzen: Älteres über der Grenze lässt sich kürzen und zurückholen, nicht Eingefügtes wird gezählt, und beim Tippen geht nichts still verloren
const { Client } = require('pg');
const { launch, BASE, login, ctxMore } = require('./lib');
let f = 0;
const ok = (c, m, x) => {
  console.log((c ? 'ok  ' : 'FAIL') + ' ' + m + (c || x === undefined ? '' : ' → ' + JSON.stringify(x).slice(0, 300)));
  if (!c) f++;
};
// Wartet, bis get() true liefert, im Browser oder hier
const wait = async (m, get) => {
  const end = Date.now() + 30000;
  let v;
  do {
    v = await get().catch((e) => ({ fehler: e.message }));
    if (v === true) return ok(true, m);
    await new Promise((r) => setTimeout(r, 150));
  } while (Date.now() < end);
  ok(false, m, v);
};
const until = (p, m, fn, ...a) => wait(m, () => p.evaluate(fn, ...a));
const core = (p, fn, ...a) => p.evaluate(`import('/js/core.js').then((c) => (${fn.toString()})(c, ...${JSON.stringify(a)}))`);

(async () => {
  const db = new Client({ connectionString: process.env.DATABASE_URL });
  await db.connect();
  const b = await launch();
  const errs = [];
  const p = await b.newPage();
  p.on('pageerror', (e) => errs.push(e.message));
  // Alle Meldungen merken: Eine spätere überschreibt die frühere
  await p.evaluateOnNewDocument(() => {
    window.meldungen = [];
    new MutationObserver(() => {
      const t = document.getElementById('toast')?.textContent;
      if (t && window.meldungen.at(-1) !== t) window.meldungen.push(t);
    }).observe(document, { childList: true, subtree: true });
  });
  await login(p, 'admin@test.example', 'Rotkehlchen-Wolke-47');
  const said = (m, text) => until(p, m, (text) => window.meldungen.some((t) => t.includes(text)) || window.meldungen, text);
  const forget = () => p.evaluate(() => {
    const t = document.getElementById('toast'); // sonst trüge der Beobachter die alte Meldung wieder ein
    if (t) t.textContent = '';
    return new Promise((done) => setTimeout(() => done(void (window.meldungen.length = 0)), 0));
  });

  const board = await p.evaluate(async () => {
    const elements = [{ id: 'n1', type: 'sticky', x: 0, y: 0, w: 160, h: 160, text: 'Ahorn', z: 1 }];
    const r = await fetch('/api/boards', { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Vibeboard': '1' }, body: JSON.stringify({ name: 'Grenzen', elements }) });
    return (await r.json()).id;
  });
  // Aus einer älteren Fassung: Zelle und Titel sind länger, als heute neu möglich ist. Eingetragen, bevor jemand das Board öffnet.
  const long = 'Wort '.repeat(2400) + 'Ende', title = 'Titel '.repeat(1000).trim();
  for (const el of [
    { id: 't1', type: 'table', x: 300, y: 0, w: 480, h: 160, rows: 2, cols: 2, cells: [[long, 'Nachbar'], ['', '']], z: 2 },
    { id: 'k1', type: 'card', x: 0, y: 400, w: 240, h: 140, title, z: 3 },
  ]) await db.query('INSERT INTO elements (board_id, id, data) VALUES ($1, $2, $3)', [board, el.id, el]);
  const saved = (m, test) => wait(m, async () => {
    const { cells } = (await db.query(`SELECT data FROM elements WHERE board_id = $1 AND id = 't1'`, [board])).rows[0].data;
    return test(cells) || [cells[0][0].length, cells[0][1]];
  });

  await p.goto(`${BASE}/board/${board}`, { waitUntil: 'load' });
  await until(p, 'Board geladen', async () => {
    const { app } = await import('/js/core.js');
    return app.loaded === true && app.els.size >= 3 && !!app.sync?.connected;
  });
  const openCell = async () => {
    await core(p, (c) => c.startEdit('t1', { cell: [0, 0], selectAll: false }));
    await until(p, 'Zelle ist offen', () => document.activeElement?.id === 'editor' && document.activeElement.value.length > 0);
  };

  /* ---- Kürzen und Rückgängig ---- */
  await openCell();
  await p.evaluate(() => document.getElementById('editor').select());
  await p.keyboard.sendCharacter('kurz');
  await core(p, (c) => c.finishEdit());
  await saved('Gekürzte Zelle ist gespeichert', (c) => c[0][0] === 'kurz' && c[0][1] === 'Nachbar');
  await core(p, (c) => c.undo());
  await saved('Rückgängig bringt den ganzen Text zurück', (c) => c[0][0] === long && c[0][1] === 'Nachbar');
  ok(await core(p, (c, long) => c.getEl('t1').cells[0][0] === long, long), 'auch auf dem Board');

  /* ---- Tippen an der Grenze ---- */
  await openCell();
  await forget();
  await p.keyboard.down('Shift');
  await p.keyboard.press('Enter');
  await p.keyboard.up('Shift');
  await said('Ein Zeilenumbruch über der Grenze wird abgelehnt und gemeldet', 'Zu lang');
  await forget();
  await p.keyboard.sendCharacter('mehr');
  await said('Text über der Grenze ebenso', 'Zu lang');
  ok(await p.evaluate((long) => document.getElementById('editor').value === long, long), 'Im Feld steht weiter der ganze Text');
  // Einen Absatz ans Ende verschieben: Beim Einfügen ist der Text wieder länger als die Grenze für Neues
  const part = 'Satz '.repeat(199) + 'Satz.';
  await p.evaluate(() => document.getElementById('editor').setSelectionRange(0, 1000));
  await p.keyboard.press('Backspace');
  await saved('Ausgeschnittenes ist auch auf dem Server fort', (c) => c[0][0] === long.slice(1000));
  await p.evaluate(() => {
    const e = document.getElementById('editor');
    e.setSelectionRange(e.value.length, e.value.length);
  });
  await p.keyboard.sendCharacter(part);
  await core(p, (c) => c.finishEdit());
  await saved('An anderer Stelle eingefügt bleibt es erhalten', (c) => c[0][0] === long.slice(1000) + part);

  /* ---- Einfügen: Was fehlt, wird gezählt ---- */
  await forget();
  const placed = await p.evaluate(async () => {
    const [{ placeElements }, { app }] = await Promise.all([import('/js/ui.js'), import('/js/core.js')]);
    const before = new Set(app.els.keys());
    const made = placeElements([
      { id: 'a', type: 'sticky', x: 0, y: 0, w: 160, h: 160, text: 'Birke', z: 1 },
      { id: 'b', type: 'sticky', x: 400, y: 0, w: 160, h: 160, text: 'x'.repeat(100001), z: 2 },
      { id: 'c', type: 'connector', from: { id: 'a' }, to: { id: 'b' }, z: 3 },
    ]);
    const fresh = [...app.els.values()].filter((e) => !before.has(e.id)), line = fresh.find((e) => e.type === 'connector');
    return { left: made.left, types: fresh.map((e) => e.type).sort(), from: line?.from?.id === fresh.find((e) => e.type === 'sticky')?.id, to: line?.to };
  });
  ok(placed.left === 1 && placed.types.join() === 'connector,sticky', 'Das Übrige wird eingefügt', placed);
  ok(placed.from && !placed.to?.id && Number.isFinite(placed.to?.x), 'Die Linie bleibt mit freiem Ende', placed);
  await said('Eine Meldung nennt das fehlende Element', '1 Element wurde nicht eingefügt');

  /* ---- Synchronisierte Kopie lösen ---- */
  await core(p, (c) => {
    c.fitAll();
    c.setSelection(['k1']);
  });
  await until(p, 'Kontextleiste mit „Mehr“', () => !!document.querySelector('#ctxbar [data-more]'));
  await ctxMore(p, 'Als synchronisierte Kopie einfügen');
  await until(p, 'Kopie zeigt das Original', async () => {
    const { app } = await import('/js/core.js');
    const copy = [...app.els.values()].find((e) => e.type === 'synced');
    return !!copy && (app.syncedExport(copy.syncRef)?.inner || '').includes('Titel');
  });
  await core(p, (c) => c.setSelection([[...c.app.els.values()].find((e) => e.type === 'synced').id]));
  await until(p, 'Kontextleiste der Kopie', () => !!document.querySelector('#ctxbar [data-more]'));
  const count = await core(p, (c) => c.app.els.size);
  await forget();
  await ctxMore(p, 'Verbindung lösen');
  await until(p, 'Rückfrage', () => {
    const yes = [...document.querySelectorAll('.form-actions .btn.primary')].find((x) => x.textContent === 'Verbindung lösen');
    yes?.click();
    return !!yes;
  });
  await said('Zu langes Original: Die Verbindung bleibt, und eine Meldung sagt es', 'Die Verbindung bleibt bestehen');
  ok(await core(p, (c, count) => c.app.els.size === count && [...c.app.els.values()].some((e) => e.type === 'synced'), count), 'Die Kopie steht noch auf dem Board');

  /* ---- Eingaben und Kommentare gehen nicht still verloren ---- */
  await core(p, (c) => {
    c.finishEdit();
    c.addElements([
      c.makeElement('frame', 0, 0, { id: 'fr', x: 3000, y: 0, w: 600, h: 400, title: 'Umzug' }), c.makeElement('sticky', 0, 0, { id: 'drin', x: 3050, y: 50 }),
      c.makeElement('sticky', 0, 0, { id: 'weg1', x: 4000, y: 0 }), c.makeElement('sticky', 0, 0, { id: 'weg2', x: 4300, y: 0 }),
      c.makeElement('code', 0, 0, { id: 'code', x: 4000, y: 400, text: '    a' }),
      c.makeElement('table', 0, 0, { id: 'dat', x: 4000, y: 800, w: 300, h: 100, rows: 2, cols: 1, cells: [['Frist'], ['Ende März']], colDefs: [{ t: 'date' }] }),
    ], { select: false });
    // Ein Kommentar im Frame, nur hier im Browser: Es geht um die Auswahl beim Ausschneiden
    c.app.els.set('ko', { id: 'ko', type: 'comment', x: 3300, y: 200, z: 1, thread: [{ id: '1', text: 'Bitte prüfen' }] });
    c.setSelection(['fr']);
    document.activeElement?.blur();
    document.body.dispatchEvent(new ClipboardEvent('cut', { clipboardData: new DataTransfer(), bubbles: true, cancelable: true }));
  });
  ok(await core(p, (c) => !c.getEl('fr') && !c.getEl('drin') && !!c.getEl('ko')), 'Ausgeschnittener Frame lässt den Kommentar stehen');
  await said('und sagt es', '1 Kommentar bleibt an seiner Stelle');

  const typed = 'Ein längerer Text, den niemand gern noch einmal schreibt, nur weil die Notiz fort ist.';
  await core(p, (c) => c.startEdit('weg1'));
  await p.keyboard.sendCharacter(typed);
  await core(p, (c) => c.applyRemoteOp({ op: 'delete', id: 'weg1' }));
  await until(p, 'Beim Tippen gelöscht: Der Text steht zum Kopieren da', (typed) => document.querySelector('.modal .lost-text')?.value === typed, typed);
  await p.keyboard.press('Escape');
  await until(p, 'Nicht kopiert: Schließen fragt nach', () => document.querySelectorAll('.modal-back').length === 2);
  await p.evaluate(() => [...[...document.querySelectorAll('.modal-back')].pop().querySelectorAll('button')].find((x) => x.textContent === 'Schließen').click());
  await until(p, 'und schließt dann', () => !document.querySelector('.modal-back'));

  await core(p, (c) => c.app.emit('editBack', 'weg2'));
  await until(p, 'Dialog der Rückseite', () => document.activeElement?.dataset.key === 'back');
  await p.keyboard.sendCharacter(typed);
  await forget();
  // In einem Schritt: Auf dem Server gibt es das Element noch, ein Abgleich dazwischen brächte es zurück
  await core(p, (c) => {
    c.applyRemoteOp({ op: 'delete', id: 'weg2' });
    document.querySelector('.modal button[type=submit]').click();
  });
  await said('Übernehmen nennt den Grund', 'Dieses Element gibt es nicht mehr');
  ok(await p.evaluate((typed) => document.querySelector('.modal [data-key=back]')?.value === typed, typed), 'und der Dialog behält den Text');
  await p.keyboard.press('Escape');

  await core(p, (c) => c.startEdit('code', { selectAll: false }));
  await p.keyboard.down('Shift');
  await p.keyboard.press('Tab');
  await p.keyboard.up('Shift');
  ok(await p.evaluate(() => document.getElementById('editor').value === '  a' && document.activeElement.id === 'editor'), 'Umschalt+Tab rückt im Code aus');
  await core(p, (c) => {
    c.finishEdit();
    c.startEdit('dat', { cell: [1, 0] });
  });
  await until(p, 'Datumsauswahl', () => !!document.querySelector('.cell-date'));
  ok(await p.evaluate(() => {
    const names = [...document.querySelectorAll('.cell-date button')].map((x) => x.textContent);
    document.querySelector('.cell-date button[type=submit]').click();
    return names.includes('Leeren');
  }), 'Unpassender Inhalt lässt sich ausdrücklich leeren');
  ok(await core(p, (c) => c.getEl('dat').cells[1][0] === 'Ende März'), 'Übernehmen ohne Datum löscht ihn nicht');
  await core(p, (c) => {
    c.addElements([c.makeElement('table', 0, 0, { id: 'breit', x: 5000, y: 0, w: 2000, h: 60, rows: 1, cols: 50, cells: [Array(50).fill('')] })]);
    c.tableAction('colRight');
  });
  await said('Größte Zahl an Spalten: Der Befehl sagt es', 'die größte Zahl an Spalten');

  ok(!errs.length, 'Keine Fehler auf der Seite', errs);
  await b.close();
  await db.end();
  console.log(f ? `FAIL ${f}` : 'alles bestanden');
  process.exit(f ? 1 : 0);
})().catch((e) => {
  console.error('FAIL Abbruch', e);
  process.exit(1);
});
