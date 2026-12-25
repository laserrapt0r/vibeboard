// Ebenen schrittweise, Deckkraft, eigene Farben, ausgeblendete Folien, CSV, Kopieren als Bild und Text, Startansicht, interne Links
const { launch, BASE, boardMenu, ctxMore } = require('./lib');
let f = 0;
const ok = (c, m, x) => {
  console.log((c ? 'ok  ' : 'FAIL') + ' ' + m + (c || x === undefined ? '' : ' → ' + JSON.stringify(x).slice(0, 260)));
  if (!c) f++;
};
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const api = (p, m, u, b) =>
  p.evaluate(
    async (m, u, b) => {
      const r = await fetch(u, { method: m, headers: { 'Content-Type': 'application/json', 'X-Vibeboard': '1' }, body: b ? JSON.stringify(b) : undefined });
      let j = null;
      try {
        j = await r.json();
      } catch {}
      return { status: r.status, body: j };
    },
    m,
    u,
    b,
  );
const login = async (p, e, pw) => {
  await p.goto(BASE + '/login', { waitUntil: 'networkidle0' });
  const r = await api(p, 'POST', '/api/auth/login', { login: e, password: pw });
  if (r.status >= 300) throw new Error('login ' + e);
};
const ev = (p, fn, ...a) => p.evaluate(fn, ...a);
const get = (p, id) =>
  ev(p, async (id) => {
    const c = await import('/js/core.js');
    return JSON.parse(JSON.stringify(c.getEl(id) || null));
  }, id);
const select = (p, ...ids) => ev(p, async (ids) => (await import('/js/core.js')).setSelection(ids), ids);
const undo = (p) => ev(p, async () => (await import('/js/core.js')).undo());
const toastText = (p) => ev(p, () => document.getElementById('toast')?.textContent || '');
const markup = (p, id) => ev(p, (id) => document.querySelector(`#world g[data-id="${id}"]`)?.innerHTML || '', id);
const inView = (p, x, y) =>
  ev(p, async (x, y) => {
    const v = (await import('/js/core.js')).visibleRect();
    return x >= v.x && x <= v.x + v.w && y >= v.y && y <= v.y + v.h && v;
  }, x, y);

(async () => {
  const b = await launch();
  const errs = [];
  const A = await b.newPage();
  await login(A, 'admin@test.example', 'Rotkehlchen-Wolke-47');
  A.on('pageerror', (e) => errs.push('A ' + e.message));
  const c2 = await b.createBrowserContext();
  const B = await c2.newPage();
  await login(B, 'anna@example.org', 'Gewitter-Laterne-83');
  B.on('pageerror', (e) => errs.push('B ' + e.message));
  const c3 = await b.createBrowserContext();
  const V = await c3.newPage();
  await login(V, 'ben@example.org', 'Gewitter-Laterne-83');
  V.on('pageerror', (e) => errs.push('V ' + e.message));

  const id = (await api(A, 'POST', '/api/boards', { name: 'Editor' })).body.id;
  await api(A, 'POST', `/api/boards/${id}/members`, { email: 'anna@example.org', role: 'editor' });
  await api(A, 'POST', `/api/boards/${id}/members`, { email: 'ben@example.org', role: 'viewer' });
  await A.setViewport({ width: 1400, height: 900 });
  await A.goto(BASE + '/board/' + id, { waitUntil: 'load' });
  await B.goto(BASE + '/board/' + id + '?transport=poll', { waitUntil: 'load' });
  await wait(1300);
  await A.bringToFront();
  await ev(A, () => document.querySelector('#empty-start .btn:last-child')?.click());
  await wait(300);

  console.log('=== Ebenen schrittweise');
  await ev(A, async () => {
    const c = await import('/js/core.js');
    Object.assign(c.app.view, { x: 0, y: 0, z: 1 });
    c.applyView();
    c.act(() => {
      const s = (id, x, y, z, o = {}) => c.setEl({ ...c.makeElement('sticky', x, y), id, x, y, w: 150, h: 150, z, text: id, ...o });
      s('e1', 300, 200, 1);
      s('e2', 340, 220, 2);
      s('fern', 900, 500, 3);
      s('e3', 380, 240, 4);
    });
    c.setSelection(['e1']);
  });
  await wait(300);
  await A.keyboard.press('PageUp');
  await wait(150);
  let z = await Promise.all(['e1', 'e2', 'e3', 'fern'].map(async (k) => (await get(A, k)).z));
  ok(z[0] > z[1] && z[0] < z[2] && z[1] === 2 && z[2] === 4 && z[3] === 3, 'Bild↑: vor das nächste berührende Element, andere bleiben', z);
  await A.keyboard.press('PageUp');
  await wait(150);
  z = await Promise.all(['e1', 'e2', 'e3'].map(async (k) => (await get(A, k)).z));
  ok(z[0] > z[2], 'Zweiter Schritt überspringt, was nicht berührt', z);
  await A.keyboard.press('PageUp');
  await wait(150);
  ok(/Davor liegt nichts/.test(await toastText(A)), 'Ganz vorn sagt es eine Meldung', await toastText(A));
  await ctxMore(A, 'Eine Ebene nach hinten');
  await wait(150);
  z = await Promise.all(['e1', 'e2', 'e3'].map(async (k) => (await get(A, k)).z));
  ok(z[0] < z[2] && z[0] > z[1], 'Menü: eine Ebene nach hinten', z);
  await undo(A);
  await wait(150);
  ok((await get(A, 'e1')).z > 4, 'Rückgängig nimmt genau einen Schritt zurück');
  // Im Chatverlauf und in Listen blättern die Tasten: Dort ändern sie nichts an der Auswahl auf dem Board
  await ev(A, async () => {
    (await import('/js/core.js')).setSelection(['e1']);
    const box = document.createElement('div');
    box.id = 'blaettern';
    box.tabIndex = 0;
    Object.assign(box.style, { position: 'fixed', left: '0', top: '0', width: '40px', height: '40px', overflowY: 'auto' });
    const inner = document.createElement('div');
    inner.style.height = '400px';
    box.append(inner);
    document.body.append(box);
    box.focus();
  });
  await A.keyboard.press('PageDown');
  await wait(150);
  ok((await get(A, 'e1')).z > 4, 'Bild↓ in einem Bereich mit eigenem Bildlauf lässt die Ebene stehen', (await get(A, 'e1')).z);
  await ev(A, () => {
    document.getElementById('blaettern').remove();
    document.getElementById('stage').focus();
  });
  await A.keyboard.press('PageDown');
  await wait(150);
  ok((await get(A, 'e1')).z < 4, 'Danach wirkt die Taste wieder auf die Auswahl', (await get(A, 'e1')).z);
  await A.keyboard.down('Control');
  await A.keyboard.press('BracketLeft');
  await A.keyboard.up('Control');

  console.log('=== Deckkraft');
  await select(A, 'fern');
  await wait(200);
  await ev(A, () => document.querySelector('#ctxbar [title="Farbe"]').click());
  await wait(150);
  ok(await ev(A, () => !!document.querySelector('.popover .opacity-row input[type=range]')), 'Regler im Farbfenster der Notiz');
  await ev(A, () => {
    const r = document.querySelector('.popover .opacity-row input');
    for (const v of ['60', '40', '30']) {
      r.value = v;
      r.dispatchEvent(new Event('input', { bubbles: true }));
    }
    r.dispatchEvent(new Event('change', { bubbles: true }));
  });
  await wait(300);
  ok((await get(A, 'fern')).opacity === 0.3, 'Deckkraft gespeichert', (await get(A, 'fern')).opacity);
  ok(/<g opacity="0.3">/.test(await markup(A, 'fern')), 'Fläche scheint durch');
  await wait(900);
  ok((await get(B, 'fern'))?.opacity === 0.3, 'Kommt über Long-Polling an');
  await undo(A);
  await wait(200);
  ok((await get(A, 'fern')).opacity === undefined, 'Ein Zug am Regler ist ein Schritt für Rückgängig', (await get(A, 'fern')).opacity);
  const ink = await ev(A, async () => {
    const c = await import('/js/core.js');
    const { renderSvgDocument } = await import('/js/render.js');
    c.updateEl('fern', { fill: '#1a1a1a', opacity: 0.1, textColor: undefined });
    await new Promise((r) => setTimeout(r, 200));
    const color = (s) => /<text[^>]*fill="(#[0-9a-f]{6})"/i.exec(s)?.[1];
    const svg = renderSvgDocument([c.getEl('fern')]).svg;
    return { board: color(document.querySelector('#world g[data-id="fern"]').innerHTML), file: color(svg), svg: /opacity="0.1"/.test(svg) };
  });
  ok(ink.board === '#1a1a1a' && ink.file === '#1a1a1a' && ink.svg, 'Schrift auf durchscheinendem Schwarz bleibt dunkel, auch im Export', ink);
  await ev(A, async () => (await import('/js/core.js')).updateEl('fern', { opacity: 0 }));
  await wait(1200);
  ok((await get(B, 'fern')).opacity === 0.1, 'Server lässt nichts unsichtbar werden', (await get(B, 'fern')).opacity);

  console.log('=== Eigene Farben und Pipette');
  await select(A, 'e2');
  await wait(200);
  await ev(A, () => {
    window.EyeDropper = class {
      open() {
        return Promise.resolve({ sRGBHex: '#12AB34' });
      }
    };
    document.querySelector('#ctxbar [title="Farbe"]').click();
  });
  await wait(150);
  await ev(A, () => document.querySelector('.popover [title="Farbe vom Bildschirm aufnehmen"]').click());
  await wait(200);
  ok((await get(A, 'e2')).fill === '#12ab34', 'Pipette setzt die Farbe', (await get(A, 'e2')).fill);
  const press = (text) => ev(A, (t) => [...document.querySelectorAll('.popover .btn')].find((x) => x.textContent === t).click(), text);
  await press('Merken');
  await wait(100);
  const own = () => ev(A, () => [...document.querySelectorAll('.popover .swatches.own .swatch')].map((x) => x.dataset.color));
  ok((await own()).join() === '#12ab34', 'Gemerkte Farbe steht in der Auswahl', await own());
  await ev(A, () => {
    delete window.EyeDropper;
    document.querySelector('#ctxbar [title="Farbe"]').click();
  });
  await wait(150);
  ok(await ev(A, () => !document.querySelector('.popover [title="Farbe vom Bildschirm aufnehmen"]')) && (await own()).length === 1, 'Ohne EyeDropper kein Knopf, die Farbe bleibt');
  await press('Entfernen …');
  await ev(A, () => document.querySelector('.popover .swatches.own .swatch').click());
  await wait(100);
  ok((await own()).length === 0 && (await get(A, 'e2')).fill === '#12ab34', 'Entfernen löscht nur die gemerkte Farbe');
  await A.keyboard.press('Escape');

  console.log('=== Folie ausblenden');
  await ev(A, async () => {
    const c = await import('/js/core.js');
    c.act(() => {
      for (const [i, id] of ['f1', 'f2', 'f3'].entries()) c.setEl({ ...c.makeElement('frame', 0, 0), id, x: i * 1500, y: 2000, w: 1200, h: 700, title: `Folie ${id}`, order: i + 1 });
      c.setEl({ ...c.makeElement('text', 0, 0), id: 't1', x: 100, y: 2100, w: 300, h: 40, text: '=1+1', fontSize: 20 });
      c.setEl({ ...c.makeElement('card', 0, 0), id: 'k1', x: 1600, y: 2100, w: 260, h: 140, title: 'Karte; "eins"', description: 'Zeile 1\nZeile 2', status: 'Offen', tags: ['rot', 'blau'], priority: 'high', points: '-5' });
      c.setEl({ ...c.makeElement('table', 0, 0), id: 'tab', x: 3100, y: 2100, w: 300, h: 120, rows: 2, cols: 2, cells: [['Name', 'Wert'], ['a', '=2*3']] });
    });
    c.setSelection(['f2']);
  });
  await wait(300);
  await ctxMore(A, 'Folie ausblenden');
  await wait(300);
  ok((await get(A, 'f2')).slideOff === true && /slide-off/.test(await markup(A, 'f2')), 'Frame ist gekennzeichnet');
  await wait(900);
  await V.goto(BASE + '/board/' + id, { waitUntil: 'load' });
  await wait(1300);
  ok((await get(V, 'f2')).slideOff === true && !/slide-off/.test(await markup(V, 'f2')), 'Wer nur ansieht, sieht keine Marke');
  await V.bringToFront();
  await ev(V, async () => (await import('/js/core.js')).app.emit('present', 'f2'));
  await wait(500);
  const bar = () => ev(V, () => document.querySelector('#present-bar span')?.textContent);
  ok(/^2 \/ 2 · Folie f3/.test((await bar()) || ''), 'Präsentation überspringt die Folie und beginnt mit der nächsten', await bar());
  await V.keyboard.press('ArrowLeft');
  await wait(300);
  ok(/^1 \/ 2 · Folie f1/.test((await bar()) || ''), 'Zurück überspringt sie ebenso', await bar());
  await V.keyboard.press('Escape');
  await A.bringToFront();

  console.log('=== CSV');
  await ev(A, () => {
    window.__files = [];
    const make = URL.createObjectURL.bind(URL);
    URL.createObjectURL = (blob) => {
      // Vorschaubilder nutzen denselben Weg: nur die Dateien zählen
      if (/^text\/csv/.test(blob.type)) window.__files.push(blob);
      return make(blob);
    };
  });
  const lastFile = () => ev(A, async () => {
    const blob = window.__files.at(-1);
    return blob && { type: blob.type, bom: new Uint8Array(await blob.slice(0, 3).arrayBuffer()).join(), text: await blob.text() };
  });
  await boardMenu(A, 'Exportieren', 'Als CSV-Tabelle');
  await wait(500);
  let csv = await lastFile();
  ok(csv?.bom === '239,187,191' && /^text\/csv/.test(csv.type), 'CSV beginnt mit BOM', csv);
  ok(/^\ufeff?Art;Frame;Text;/.test(csv.text), 'Kopfzeile mit Semikolon', csv.text.slice(0, 80));
  ok(csv.text.includes("Folie f1;'=1+1;"), 'Formel ist entschärft, Frame steht dabei', csv.text);
  ok(csv.text.includes('"Karte; ""eins"""') && csv.text.includes('"Zeile 1\nZeile 2"') && /;-5;/.test(csv.text), 'Karte: Maskierung, Zeilenumbruch und Zahl', csv.text);
  await select(A, 'tab');
  await wait(200);
  await ctxMore(A, 'Tabelle als CSV exportieren');
  await wait(400);
  csv = await lastFile();
  ok(csv.text.replace(/^\ufeff/, '') === 'Name;Wert\r\na;6\r\n', 'Tabelle mit Struktur und Formelergebnis', csv.text);
  const passed = await ev(A, async () => (await import('/js/text-export.js')).tableCsv({ type: 'table', rows: 1, cols: 3, cells: [['1.000', '=A1', '=2,17/2']] }));
  ok(passed.replace(/^\ufeff/, '') === '1.000;1.000;"1,0850"\r\n', 'Weitergegebener Text bleibt, Berechnetes liest sich wieder als dieselbe Zahl', passed);

  console.log('=== Als Bild und Text kopieren');
  await ev(A, () => {
    window.__clip = {};
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: {
      write: async (items) => { window.__clip.image = (await items[0].getType('image/png')).size; },
      writeText: async (t) => { window.__clip.text = t; },
      readText: async () => '',
    } });
  });
  await ctxMore(A, 'Als Text kopieren');
  await wait(200);
  ok((await ev(A, () => window.__clip.text)) === 'Name\tWert\na\t6', 'Tabelle als Text mit Tabulatoren', await ev(A, () => window.__clip.text));
  await select(A, 'f1', 'f3');
  await wait(200);
  await ctxMore(A, 'Als Text kopieren');
  await wait(200);
  ok((await ev(A, () => window.__clip.text)) === 'Folie f1\n\n=1+1\n\nFolie f3\n\nName\tWert\na\t6', 'Mehrere Frames: jeder mit seinem Inhalt, in der Reihenfolge des Panels', await ev(A, () => window.__clip.text));
  await select(A, 'tab');
  await wait(200);
  await ctxMore(A, 'Als Bild kopieren');
  await wait(1200);
  ok((await ev(A, () => window.__clip.image)) > 100, 'PNG liegt in der Zwischenablage', await toastText(A));
  await ev(A, () => (navigator.clipboard.write = () => Promise.reject(new DOMException('nein', 'NotAllowedError'))));
  await ctxMore(A, 'Als Bild kopieren');
  await wait(1200);
  ok(/nicht erlaubt/.test(await toastText(A)) && /Als PNG exportieren/.test(await toastText(A)), 'Abgelehnt: Meldung mit Ausweg', await toastText(A));

  console.log('=== Startansicht');
  await select(A, 'f3');
  await wait(200);
  await ctxMore(A, 'Als Startansicht festlegen');
  await wait(900);
  const c4 = await b.createBrowserContext();
  const N = await c4.newPage();
  await login(N, 'ben@example.org', 'Gewitter-Laterne-83');
  N.on('pageerror', (e) => errs.push('N ' + e.message));
  await N.goto(BASE + '/board/' + id, { waitUntil: 'load' });
  await wait(1500);
  const seen = await inView(N, 3600, 2350);
  ok(seen && seen.w < 3000, 'Neue Person beginnt am Frame', seen);
  const c5 = await b.createBrowserContext();
  const L = await c5.newPage();
  await login(L, 'ben@example.org', 'Gewitter-Laterne-83');
  await L.goto(BASE + '/board/' + id + '#el=e2', { waitUntil: 'load' });
  await wait(2000);
  ok(await inView(L, 415, 295), 'Direktlink hat Vorrang');
  ok(await ev(B, async () => (await import('/js/core.js')).app.session.startView?.frame === 'f3'), 'Andere erfahren es ohne Neuladen');
  const client = await ev(V, async () => (await import('/js/core.js')).app.sync.clientId);
  const denied = await api(V, 'POST', `/api/boards/${id}/ops`, { clientId: client, ops: [{ op: 'startView', startView: null }] });
  await wait(500);
  ok(denied.status === 403 && await ev(A, async () => (await import('/js/core.js')).app.session.startView?.frame === 'f3'), 'Wer nur ansieht, kann sie nicht ändern');
  await c4.close();
  await c5.close();

  console.log('=== Interne Links');
  await A.bringToFront();
  await select(A, 'e2');
  await wait(200);
  await ev(A, () => document.querySelector('#ctxbar [title="Link hinzufügen"]').click());
  await wait(200);
  await A.focus('.modal input[type=search]');
  await A.keyboard.type('folie f3');
  await wait(150);
  await A.keyboard.press('Enter');
  await wait(300);
  ok((await get(A, 'e2')).linkTo === 'f3' && !(await ev(A, () => !!document.querySelector('.modal'))), 'Ziel aus der Liste gewählt', await get(A, 'e2'));
  ok(await ev(A, () => document.querySelector('#ctxbar [title="Link: Folie f3"]')?.classList.contains('active')), 'Knopf in der Leiste nennt das Ziel sofort');
  // Eine Adresse, die der Server verwürfe, nimmt schon der Dialog nicht an
  await ev(A, () => document.querySelector('#ctxbar [title^="Link: "]').click());
  await wait(200);
  await ev(A, () => {
    const field = document.querySelector('.modal form input[type=text]');
    field.value = 'https://a.de/' + 'x'.repeat(4100);
    field.closest('form').requestSubmit();
  });
  await wait(200);
  ok(/zu lang/.test(await toastText(A)) && (await get(A, 'e2')).linkTo === 'f3' && !(await get(A, 'e2')).link, 'Zu lange Adresse: Meldung, der bisherige Link bleibt', await toastText(A));
  await A.keyboard.press('Escape');
  await wait(150);
  ok(/data-target="f3"/.test(await markup(A, 'e2')) && /Springen zu: Folie f3/.test(await markup(A, 'e2')), 'Symbol nennt das Ziel');
  await ev(A, async () => {
    const c = await import('/js/core.js');
    c.updateEl('e2', { z: 50 });
    c.setSelection([]);
    c.fitTo(c.bounds(c.getEl('e2')), { animate: false });
  });
  await wait(300);
  const spot = await ev(A, () => {
    const r = document.querySelector('#world g[data-id="e2"] .link-badge').getBoundingClientRect();
    return { x: r.x + r.width / 2, y: r.y + r.height / 2 };
  });
  await A.mouse.click(spot.x, spot.y);
  await wait(700);
  ok(await inView(A, 3600, 2350), 'Klick springt zum Frame');
  ok(await ev(A, () => !document.querySelector('#link-back').classList.contains('hidden')), '„Zurück“ erscheint');
  await ev(A, () => document.querySelector('#link-back .btn').click());
  await wait(700);
  ok(await inView(A, 415, 295), '„Zurück“ führt zur vorigen Ansicht');
  const copies = await ev(A, async () => {
    const c = await import('/js/core.js');
    c.setEl({ ...c.getEl('e3'), linkTo: 'e2' });
    const out = c.duplicateEls(c.collectForCopy(['e2', 'e3']));
    const [two, three] = ['e2', 'e3'].map((t) => out.find((x) => x.text === t));
    return { inner: three.linkTo === two.id, outer: two.linkTo };
  });
  ok(copies.inner && copies.outer === 'f3', 'Kopie verweist innerhalb der Kopie, sonst auf dasselbe Ziel', copies);
  await undo(A);
  await ev(A, async () => (await import('/js/core.js')).deleteEls(['f3']));
  await wait(300);
  ok(/Ziel nicht verfügbar/.test(await markup(A, 'e2')), 'Gelöschtes Ziel: Symbol ohne Namen');
  await select(A, 'e2');
  await wait(200);
  await ctxMore(A, 'Zum verlinkten Element springen');
  await wait(200);
  ok(/nicht mehr oder/.test(await toastText(A)), 'Gelöschtes Ziel: Meldung', await toastText(A));
  await ev(A, async () => (await import('/js/core.js')).updateEl('e1', { linkTo: 'e1', link: 'javascript:alert(1)' }));
  await wait(1200);
  const bad = await get(B, 'e1');
  ok(!bad.linkTo && !bad.link, 'Server verwirft Selbstverweis und gefährliche Adresse', { a: bad.linkTo, b: bad.link });

  console.log('Fehler:', errs.length ? errs.slice(0, 5) : 'keine');
  ok(errs.length === 0, 'keine Browserfehler', errs.slice(0, 3));
  await b.close();
  console.log(f ? 'FAIL ' + f : 'ALLES OK');
  process.exit(f ? 1 : 0);
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
