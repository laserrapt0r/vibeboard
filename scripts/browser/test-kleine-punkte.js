// Tabelle aus Datei, Linienbrücken, Farbzeichen, gegliederte Elementliste, Abstimmungsergebnis, Notizen gruppieren
const fs = require('fs');
const { launch, login, BASE, TMP, boardMenu, ctxMore } = require('./lib');
let f = 0;
const ok = (c, m, x) => {
  console.log((c ? 'ok  ' : 'FAIL') + ' ' + m + (c || x === undefined ? '' : ' → ' + JSON.stringify(x)?.slice(0, 600)));
  if (!c) f++;
};
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const ev = (p, fn, ...a) => p.evaluate(fn, ...a);
const api = (p, m, u, b) => ev(p, async (m, u, b) => {
  const r = await fetch(u, { method: m, headers: { 'Content-Type': 'application/json', 'X-Vibeboard': '1' }, body: b ? JSON.stringify(b) : undefined });
  return { status: r.status, body: await r.json().catch(() => null) };
}, m, u, b);
const until = async (fn, ms = 8000) => {
  for (const end = Date.now() + ms; Date.now() < end; await wait(100)) if (await fn()) return true;
  return false;
};
const els = (p) => ev(p, async () => JSON.parse(JSON.stringify([...(await import('/js/core.js')).app.els.values()])));
const get = async (p, id) => (await els(p)).find((e) => e.id === id);
const select = (p, ...ids) => ev(p, async (ids) => (await import('/js/core.js')).setSelection(ids), ids);
const setting = (p, key, on) => ev(p, async (key, on) => {
  const c = await import('/js/core.js');
  c.app.settings[key] = on;
  c.saveSettings();
}, key, on);
const toastText = (p) => ev(p, () => document.getElementById('toast')?.textContent || '');

const NS = 'xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"';
const REL = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
const XLSX = {
  'xl/workbook.xml': `<workbook ${NS}><sheets><sheet name="Plan &amp; Ist" sheetId="7" r:id="rId3"/><sheet name="Geheim" sheetId="8" state="hidden" r:id="rId4"/><sheet name="Leer" sheetId="9" r:id="rId5"/><sheet name="Zwei" sheetId="10" r:id="rId6"/></sheets></workbook>`,
  'xl/_rels/workbook.xml.rels': `<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${[[3, 'worksheets/sheet1.xml'], [4, 'worksheets/sheet2.xml'], [5, '/xl/worksheets/sheet3.xml'], [6, 'blatt4.xml'], [7, 'sharedStrings.xml'], [8, 'styles.xml']].map(([n, t]) => `<Relationship Id="rId${n}" Type="${REL}/${n < 7 ? 'worksheet' : 'x'}" Target="${t}"/>`).join('')}</Relationships>`,
  'xl/sharedStrings.xml': `<sst ${NS}><si><t>Name</t></si><si><r><t xml:space="preserve">Zwei </t></r><r><rPr><b/></rPr><t>Teile</t></r><rPh sb="0" eb="1"><t>weg</t></rPh></si><si><t>=SUMME(A1)</t></si></sst>`,
  'xl/styles.xml': `<styleSheet ${NS}><numFmts><numFmt numFmtId="164" formatCode="dd.mm.yyyy"/></numFmts><dxfs><dxf><numFmt numFmtId="164" formatCode="General"/></dxf></dxfs><cellStyleXfs><xf numFmtId="9"/></cellStyleXfs><cellXfs><xf numFmtId="0"/><xf numFmtId="164"/><xf numFmtId="10"/></cellXfs></styleSheet>`,
  'xl/worksheets/sheet1.xml': `<worksheet ${NS}><sheetData><row r="3"><c r="B3" t="s"><v>0</v></c><c r="C3" t="s"><v>1</v></c><c r="D3" t="inlineStr"><is><t>Drei_x000A_Zeilen</t></is></c></row><row r="5"><c r="B5" s="1"><v>46378</v></c><c r="C5" s="2"><v>0.125</v></c><c r="D5"><f>1+1</f><v>2.5</v></c><c r="E5" t="s"><v>2</v></c><c r="F5" t="b"><v>1</v></c><c r="G5" t="e"><v>#DIV/0!</v></c></row></sheetData></worksheet>`,
  'xl/worksheets/sheet2.xml': `<worksheet ${NS}><sheetData><row r="1"><c r="A1"><v>1</v></c></row></sheetData></worksheet>`,
  'xl/worksheets/sheet3.xml': `<worksheet ${NS}><sheetData/></worksheet>`,
  'xl/blatt4.xml': `<worksheet ${NS}><sheetData><row><c><v>1</v></c><c><v>2</v></c></row></sheetData></worksheet>`,
};
const O = 'xmlns:office="urn:oasis:names:tc:opendocument:xmlns:office:1.0" xmlns:table="urn:oasis:names:tc:opendocument:xmlns:table:1.0" xmlns:text="urn:oasis:names:tc:opendocument:xmlns:text:1.0"';
const ODS = {
  mimetype: 'application/vnd.oasis.opendocument.spreadsheet',
  'content.xml': `<office:document-content ${O}><office:body><office:spreadsheet><table:table table:name="Blatt"><table:table-header-rows><table:table-row><table:table-cell office:value-type="string"><text:p>Kopf<text:s text:c="2"/>eins</text:p><office:annotation><text:p>Notiz</text:p></office:annotation></table:table-cell><table:table-cell table:number-columns-repeated="2" office:value-type="float" office:value="3.5"><text:p>3,50</text:p></table:table-cell><table:table-cell table:number-columns-repeated="16381"/></table:table-row></table:table-header-rows><table:table-row table:number-rows-repeated="2"><table:table-cell/><table:covered-table-cell office:value-type="percentage" office:value="0.5"/><table:table-cell office:value-type="string"><text:p>=x</text:p><text:p>y</text:p></table:table-cell></table:table-row><table:table-row table:number-rows-repeated="1048573"><table:table-cell table:number-columns-repeated="16384"/></table:table-row></table:table></office:spreadsheet></office:body></office:document-content>`,
};

(async () => {
  const b = await launch();
  const errs = [];
  const A = await b.newPage();
  A.on('pageerror', (e) => errs.push('A ' + e.message));
  await login(A, 'admin@test.example', 'Rotkehlchen-Wolke-47');
  const B = await (await b.createBrowserContext()).newPage();
  B.on('pageerror', (e) => errs.push('B ' + e.message));
  await login(B, 'anna@example.org', 'Gewitter-Laterne-83');

  const note = (id, x, y, o = {}) => ({ id, type: 'sticky', x, y, w: 200, h: 200, text: id, fill: '#fff9b1', z: 10, ...o });
  const line = (id, x1, y1, x2, y2, o = {}) => ({ id, type: 'connector', from: { x: x1, y: y1 }, to: { x: x2, y: y2 }, routing: 'straight', stroke: '#1a1a1a', strokeWidth: 2, z: 20, ...o });
  const made = await api(A, 'POST', '/api/boards', { name: 'Kleine Punkte', elements: [
    { id: 'fr1', type: 'frame', x: 0, y: 1000, w: 900, h: 400, title: 'Planung', order: 1, z: 1 },
    { id: 'fr2', type: 'frame', x: 0, y: 0, w: 900, h: 400, title: 'Ideen', order: 2, z: 1 },
    note('n1', 50, 50, { tags: ['Blau'], text: '=Formel' }), note('n2', 300, 50, { fill: '#a6ccf5', tags: ['alt', 'Blau'] }), note('n3', 550, 50, { fill: '#123456', tags: ['blau'] }),
    note('n4', 50, 1100, { text: 'Wort '.repeat(60).trim() }), note('n5', 2000, 0),
    line('quer', 2300, 100, 2700, 100, { z: 20 }), line('hoch', 2500, 0, 2500, 200, { z: 21 }), line('bogen', 2600, 0, 2600, 200, { routing: 'curve', z: 22 }),
  ] });
  const id = made.body.id;
  ok(made.status === 201, 'Board angelegt', made.body);
  await api(A, 'POST', `/api/boards/${id}/members`, { email: 'anna@example.org', role: 'editor' });
  for (const p of [A, B]) {
    await p.goto(`${BASE}/board/${id}`, { waitUntil: 'load' });
    await p.waitForSelector('g[data-id="n1"]', { timeout: 8000 });
  }
  await A.bringToFront();

  console.log('=== Tabelle aus Datei');
  const file = async (name, entries) => {
    const bytes = await ev(A, async (list) => {
      const { writeZip } = await import('/js/zip.js');
      const blob = await writeZip(Object.entries(list).map(([name, data]) => ({ name, data })));
      return [...new Uint8Array(blob instanceof Blob ? await blob.arrayBuffer() : blob)];
    }, entries);
    fs.writeFileSync(`${TMP}/${name}`, Buffer.from(bytes));
    return `${TMP}/${name}`;
  };
  const importTable = async (path) => {
    const before = new Set((await els(A)).map((e) => e.id));
    const [chooser] = await Promise.all([A.waitForFileChooser({ timeout: 5000 }), boardMenu(A, 'Importieren', 'Tabelle aus Datei')]);
    await chooser.accept([path]);
    return async () => {
      await until(async () => (await els(A)).some((e) => !before.has(e.id)), 5000);
      return (await els(A)).find((e) => !before.has(e.id));
    };
  };
  let done = await importTable(await file('plan.xlsx', XLSX));
  await A.waitForSelector('.modal select', { timeout: 5000 });
  const names = await ev(A, () => [...document.querySelectorAll('.modal select option')].map((o) => o.textContent));
  ok(same(names, ['Plan & Ist (3 × 6)', 'Zwei (1 × 2)']), 'Dialog nennt sichtbare Blätter mit Inhalt', names);
  await ev(A, () => document.querySelector('.modal button[type=submit]').click());
  let t = await done();
  ok(same(t?.cells, [['Name', 'Zwei Teile', 'Drei\nZeilen', '', '', ''], ['', '', '', '', '', ''], ['22.12.2026', '12,50 %', '2,5', "'=SUMME(A1)", 'WAHR', '#DIV/0!']]), 'Excel: Texte, Datum, Prozent, Ergebnis der Formel', t?.cells);
  ok(t?.rows === 3 && t.cols === 6 && t.colW.length === 6 && t.rowH.length === 3 && t.rowH[0] > t.rowH[1], 'Größe folgt dem Inhalt', t);
  done = await importTable(await file('liste.ods', ODS));
  t = await done();
  ok(same(t?.cells, [['Kopf  eins', '3,50', '3,50'], ['', '50 %', "'=x\ny"], ['', '50 %', "'=x\ny"]]), 'OpenDocument: Wiederholungen, Leerzeichen, ohne Kommentar', t?.cells);
  fs.writeFileSync(`${TMP}/alt.csv`, Buffer.from('Stadt;Wert\r\nM\xfcnchen;1,5\r\n', 'latin1'));
  done = await importTable(`${TMP}/alt.csv`);
  t = await done();
  ok(same(t?.cells, [['Stadt', 'Wert'], ['München', '1,5']]), 'CSV in Windows-1252', t?.cells);
  fs.writeFileSync(`${TMP}/pkw.csv`, 'PKW;Preis\nGolf;20000\n');
  done = await importTable(`${TMP}/pkw.csv`);
  t = await done();
  ok(same(t?.cells, [['PKW', 'Preis'], ['Golf', '20000']]), 'CSV, die mit „PK“ anfängt', t?.cells);
  const bomb = '<table:table-row table:number-rows-repeated="1000"><table:table-cell table:number-columns-repeated="1000"><text:p>x</text:p></table:table-cell></table:table-row>'.repeat(3000);
  const start = Date.now();
  done = await importTable(await file('viel.ods', { ...ODS, 'content.xml': ODS['content.xml'].replace(/<table:table-header-rows>.*<\/table:table>/s, () => `${bomb}</table:table>`) }));
  t = await done();
  ok(t?.rows === 200 && t.cols === 50 && Date.now() - start < 15000 && /gekürzt auf 200 Zeilen und 50 Spalten/.test(await toastText(A)), 'Millionen wiederholte Zellen: gekürzt und flott', [t?.rows, t?.cols, Date.now() - start]);
  await ev(A, async () => (await import('/js/core.js')).undo());
  fs.writeFileSync(`${TMP}/kaputt.xlsx`, Buffer.concat([Buffer.from('PK\x03\x04'), Buffer.alloc(100, 7)]));
  const count = (await els(A)).length;
  await importTable(`${TMP}/kaputt.xlsx`);
  ok(await until(async () => /konnte nicht gelesen werden/.test(await toastText(A))) && (await els(A)).length === count, 'Beschädigte Datei: Meldung, keine Tabelle', await toastText(A));
  fs.writeFileSync(`${TMP}/alt.xls`, Buffer.from([0xd0, 0xcf, 0x11, 0xe0, 1, 2, 3]));
  await importTable(`${TMP}/alt.xls`);
  ok(await until(async () => /als \.xlsx/.test(await toastText(A))), 'Altes Excel-Format: Hinweis', await toastText(A));
  ok(await until(async () => (await els(B)).filter((e) => e.type === 'table').length === 4), 'Tabellen kommen bei anderen an');

  console.log('=== Linienbrücken');
  const path = (p, x) => ev(p, (x) => document.querySelector(`g[data-id="${x}"] path:not(.hit)`).getAttribute('d'), x);
  const arcs = async (p, x) => ((await path(p, x)).match(/A/g) || []).length;
  ok((await arcs(A, 'hoch')) === 0 && (await arcs(A, 'quer')) === 0, 'Von Haus aus ohne Brücken');
  await setting(A, 'lineJumps', true);
  await wait(300);
  ok((await arcs(A, 'hoch')) === 1 && (await arcs(A, 'quer')) === 1 && (await arcs(A, 'bogen')) === 0, 'Die obere springt, bei Kurven die gerade Linie', [await path(A, 'hoch'), await path(A, 'quer')]);
  ok((await arcs(B, 'hoch')) === 0, 'Gilt nur für die eigene Ansicht');
  await ev(B, async () => {
    const c = await import('/js/core.js');
    c.act(() => c.setEl({ ...c.getEl('quer'), from: { x: 2300, y: 500 }, to: { x: 2700, y: 500 } }));
  });
  ok(await until(async () => !(await arcs(A, 'hoch')) && !(await arcs(A, 'quer'))), 'Verschiebt jemand anders die untere Linie, verschwindet die Brücke der oberen', await path(A, 'hoch'));
  await ev(B, async () => (await import('/js/core.js')).undo());
  ok(await until(async () => (await arcs(A, 'hoch')) === 1), 'Zurück am alten Platz ist sie wieder da');
  const svg = (p, look) => ev(p, async (look) => {
    const c = await import('/js/core.js');
    return (await import('/js/exporter.js')).svgString([...c.app.els.values()], { look });
  }, look);
  ok(/ A7,7 /.test(await svg(A, { lineJumps: true })) && !/ A7,7 /.test(await svg(A, {})), 'Export mit Brücken nur auf Wunsch');
  await setting(A, 'lineJumps', false);
  await wait(300);
  ok((await arcs(A, 'hoch')) === 0, 'Ausgeschaltet sind alle Linien wieder glatt');

  console.log('=== Unterscheiden ohne Farbe');
  ok(!(await A.$('.color-sign')), 'Von Haus aus ohne Zeichen');
  await setting(A, 'colorSigns', true);
  await wait(300);
  const signs = await ev(A, () => Object.fromEntries(['n1', 'n2', 'n3', 'n4'].map((id) => [id, document.querySelector(`g[data-id="${id}"] .color-sign`)?.innerHTML])));
  ok(signs.n1 && signs.n1 === signs.n4 && signs.n1 !== signs.n2, 'Gleiche Farbe gleiches Zeichen, andere Farbe anderes', signs);
  ok(/<rect x="2" y="21"/.test(signs.n3) && !/<rect x="2" y="21"/.test(signs.n1), 'Eigene Farben sind am Strich zu erkennen', signs.n3);
  const all = await ev(A, async () => {
    const u = await import('/js/util.js');
    return new Set(u.STICKY_COLORS.map((c) => u.colorSign(c, '#000'))).size === u.STICKY_COLORS.length;
  });
  ok(all, 'Jede angebotene Farbe hat ein eigenes Zeichen');
  await setting(A, 'colorSigns', false);

  console.log('=== Elementliste');
  await boardMenu(A, 'Elementliste');
  await A.waitForSelector('.element-list section');
  const outline = await ev(A, () => [...document.querySelectorAll('.element-list section')].map((s) => [s.querySelector('h3')?.textContent, [...s.querySelectorAll('li button')].map((b) => b.dataset.id)]));
  ok(outline[0][0] === 'Frame: Planung1 Element' && same(outline[0][1], ['n4']) && outline[1][0] === 'Frame: Ideen3 Elemente' && same(outline[1][1], ['n1', 'n2', 'n3'])
    && outline.length === 3 && outline[2][0].startsWith('Ohne Frame') && outline[2][1].includes('n5'), 'Abschnitte in der Reihenfolge der Frames', outline);
  const long = await ev(A, () => document.querySelector('.element-list [data-id="n4"]').textContent);
  ok(long.length > 290 && !long.endsWith('…'), 'Lange Texte stehen ganz da', long.length);
  await ev(A, () => document.querySelector('.element-list [data-id="fr2"]').click());
  await wait(200);
  ok(!(await A.$('.modal')) && (await ev(A, async () => [...(await import('/js/core.js')).app.sel])).join() === 'fr2', 'Die Überschrift wählt den Frame');

  console.log('=== Notizen gruppieren');
  const cluster = async (label, ...ids) => {
    await select(A, ...ids);
    await wait(200);
    await ctxMore(A, 'Notizen gruppieren', label);
    await wait(300);
    const list = (await els(A)).filter((e) => ids.includes(e.id));
    return list.sort((a, c) => a.x - c.x || a.y - c.y).map((e) => e.id);
  };
  const order = await cluster('Nach Schlagwort', 'n1', 'n2', 'n3', 'n5');
  ok(order[0] === 'n2' && order[3] === 'n5' && /3 Gruppen gebildet: alt, .*lau, ohne Schlagwort/.test(await toastText(A)), 'Nach dem ersten Schlagwort, ohne Schlagwort zuletzt', [order, await toastText(A)]);
  await ev(A, async () => (await import('/js/core.js')).undo());
  ok((await get(A, 'n5')).x === 2000, 'Ein Schritt nimmt es zurück');
  await cluster('Nach Farbe', 'n1', 'n2', 'n4');
  ok(/2 Gruppen gebildet: Hellgelb, Hellblau/.test(await toastText(A)), 'Nach Farbe', await toastText(A));
  await ev(A, async () => (await import('/js/core.js')).undo());

  console.log('=== Abstimmungsergebnis');
  await ev(A, async () => {
    const c = await import('/js/core.js');
    (await import('/js/collab.js')).setVoting({ active: true, votesPerUser: 5, votes: {}, title: 'Was zuerst?', by: 'Admin', startedAt: Date.now() });
  });
  const vote = (p, el, n = 1) => ev(p, async (el, n) => {
    const c = await import('/js/core.js');
    for (let i = 0; i < n; i++) c.app.emit('vote', el, 1);
    await new Promise((r) => setTimeout(r, 400));
  }, el, n);
  await until(async () => ev(B, async () => !!(await import('/js/core.js')).app.session.voting?.active));
  await vote(A, 'n1');
  await vote(B, 'n1');
  await vote(A, 'n2', 2);
  await vote(B, 'n5');
  await ev(A, async () => {
    const c = await import('/js/core.js');
    (await import('/js/collab.js')).setVoting({ ...c.app.session.voting, active: false, endedAt: Date.now() });
    (await import('/js/ui.js')).showSidePanel('votes');
  });
  await until(async () => (await A.$$('.vote-row')).length === 3);
  ok(same(await ev(A, () => [...document.querySelectorAll('.vote-rank')].map((x) => x.textContent)), ['1', '1', '3']), 'Gleich viele Stimmen, gleicher Platz');
  const had = new Set((await els(A)).map((e) => e.id));
  await ev(A, () => [...document.querySelectorAll('#side button, .side-actions button')].find((x) => x.textContent === 'Als Tabelle aufs Board').click());
  await wait(400);
  t = (await els(A)).find((e) => !had.has(e.id));
  ok(t?.type === 'table' && same(t.cells[0], ['Platz', 'Stimmen', 'Abstimmende', 'Art', 'Text']) && t.cells.length === 4 && same(t.cells.find((r) => r[4].includes('Formel')), ['1', '2', '2', 'Notiz', "'=Formel"])
    && same(t.cells[3], ['3', '1', '1', 'Notiz', 'n5']), 'Ergebnis als Tabelle, ohne Formel und ohne Namen', t?.cells);
  const csv = await ev(A, async () => {
    const make = URL.createObjectURL;
    let blob = null;
    URL.createObjectURL = (x) => {
      blob = x;
      return make.call(URL, x);
    };
    [...document.querySelectorAll('.side-actions button')].find((x) => x.textContent === 'Als CSV exportieren').click();
    await new Promise((r) => setTimeout(r, 300));
    URL.createObjectURL = make;
    return blob && blob.text();
  });
  ok(/Platz;Stimmen;Abstimmende;Art;Text\r\n/.test(csv) && csv.includes("1;2;2;Notiz;'=Formel"), 'Ergebnis als CSV', csv);

  ok(errs.length === 0, 'keine Skriptfehler', errs);
  await b.close();
  console.log(f ? `${f} fehlgeschlagen` : 'alles ok');
  process.exit(f ? 1 : 0);
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
