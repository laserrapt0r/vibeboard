// BPMN-Export, PlantUML, Wireframe-Formen und Farbschemata für Frames: zwei Personen, einmal mit Live-Stream, einmal im Rückfall-Transport.
// Gewartet wird auf Zustände, nicht auf Zeiten.
const { launch, BASE, boardMenu, ctxMore } = require('./lib');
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
const login = async (p, e, pw) => {
  await p.goto(BASE + '/login', { waitUntil: 'networkidle0' });
  const r = await api(p, 'POST', '/api/auth/login', { login: e, password: pw });
  if (r.status >= 300) throw new Error('login ' + e);
};
const core = (p, fn, ...a) => p.evaluate(`import('/js/core.js').then((c) => (${fn.toString()})(c, ...${JSON.stringify(a)}))`);
const until = async (p, m, fn, ...a) => {
  const end = Date.now() + 15000;
  let v;
  do {
    v = await core(p, fn, ...a);
    if (v) return ok(true, m);
    await wait(100);
  } while (Date.now() < end);
  ok(false, m, await p.evaluate(() => (document.querySelector('.modal') || document.getElementById('toast'))?.innerText));
};
const click = (p, sel, text = '') => core(p, (c, sel, text) => {
  const n = [...document.querySelectorAll(sel)].find((x) => x.textContent.includes(text));
  if (!n) throw new Error('fehlt: ' + sel + ' ' + text);
  n.click();
}, sel, text);
const fill = (p, sel, value) => core(p, (c, sel, value) => {
  const n = document.querySelector(sel);
  if (!n) throw new Error('fehlt: ' + sel);
  n.value = value;
  n.dispatchEvent(new Event('input', { bubbles: true }));
}, sel, value);
const select = async (p, ...ids) => {
  await core(p, (c, ids) => c.setSelection(ids), ids);
  await until(p, 'Auswahl hat ein Menü', (c) => !!document.querySelector('#ctxbar:not(.hidden) [data-more]'));
};
// Die nächste BPMN-Datei abwarten und lesen
const bpmn = async (p, m) => {
  await until(p, m, () => !!window.__bpmn);
  return p.evaluate(async () => {
    const xml = await window.__bpmn.text();
    window.__bpmn = null;
    const doc = new DOMParser().parseFromString(xml, 'application/xml');
    const names = (tag) => [...doc.getElementsByTagNameNS('*', tag)].map((n) => n.getAttribute('name') || '');
    return {
      xml, broken: !!doc.querySelector('parsererror'), users: names('userTask'), tasks: names('task'), flows: names('sequenceFlow'),
      drawn: doc.getElementsByTagNameNS('*', 'BPMNShape').length, edges: doc.getElementsByTagNameNS('*', 'BPMNEdge').length,
    };
  });
};

(async () => {
  const b = await launch();
  const errs = [];
  const A = await b.newPage();
  await login(A, 'admin@test.example', 'Rotkehlchen-Wolke-47');
  const B = await (await b.createBrowserContext()).newPage();
  await login(B, 'ben@example.org', 'Gewitter-Laterne-83');
  A.on('pageerror', (e) => errs.push('A ' + e.message));
  B.on('pageerror', (e) => errs.push('B ' + e.message));

  for (const transport of ['', '?transport=poll']) {
    console.log('=== ' + (transport ? 'Rückfall-Transport' : 'Live-Stream'));
    const shape = (id, kind, x, y, w, h, text) => ({ id, type: 'shape', shape: kind, x, y, w, h, text, fill: '#a6ccf5', stroke: '#1a1a1a', strokeWidth: 2, fontSize: 16, z: 2 });
    const line = (id, from, to, label) => ({ id, type: 'connector', from: { id: from }, to: { id: to }, stroke: '#1a1a1a', strokeWidth: 2, label, z: 3 });
    const id = (await api(A, 'POST', '/api/boards', { name: 'Ablauf', elements: [
      { id: 'f1', type: 'frame', x: 0, y: 0, w: 1000, h: 500, title: 'Prozess', fill: '#ffffff', z: 0 },
      shape('los', 'event', 60, 100, 60, 60, 'Los'),
      shape('pruef', 'taskuser', 220, 80, 180, 100, 'Prüfen & <ok>'),
      shape('pack', 'roundrect', 520, 80, 180, 100, 'Packen'),
      line('l1', 'los', 'pruef', ''),
      line('l2', 'pruef', 'pack', 'gut'),
      { id: 'n1', type: 'sticky', x: 60, y: 280, w: 140, h: 140, text: 'Notiz', fill: '#fff9b1', fontSize: 16, z: 4 },
      { id: 'fest', type: 'sticky', x: 260, y: 280, w: 140, h: 140, text: 'Fest', fill: '#fff9b1', fontSize: 16, locked: true, z: 5 },
      { id: 'ebene', type: 'sticky', x: 460, y: 280, w: 140, h: 140, text: 'Entwurf', fill: '#fff9b1', fontSize: 16, z: 6 },
      shape('weit', 'taskuser', 1400, 80, 180, 100, 'Woanders'),
      { id: 'gf', type: 'frame', x: 3000, y: 0, w: 400, h: 300, title: 'Verborgen', concealed: true, z: 0 },
      shape('gt', 'taskuser', 3050, 50, 180, 100, 'GEHEIMNIS'),
    ] })).body.id;
    await api(A, 'POST', `/api/boards/${id}/members`, { email: 'ben@example.org', role: 'editor' });
    for (const p of [A, B]) {
      await p.bringToFront();
      await p.goto(BASE + '/board/' + id + transport, { waitUntil: 'load' });
      await until(p, 'Board geladen', (c) => !!c.getEl('weit') && c.app.sync?.connected);
    }
    await A.evaluate(() => {
      const real = URL.createObjectURL.bind(URL);
      URL.createObjectURL = (x) => {
        if (x.type === 'application/xml') window.__bpmn = x;
        return real(x);
      };
    });

    // Eine Ebene, die A nur für sich ausblendet
    await core(A, (c) => c.app.sync.op({ op: 'layers', action: 'add', item: { id: 'l_entwurf', name: 'Entwurf' } }));
    for (const p of [A, B]) await until(p, 'Ebene ist da', (c) => c.app.session.layers?.some((l) => l.id === 'l_entwurf'));
    await core(A, (c) => c.act(() => c.updateEl('ebene', { layer: 'l_entwurf' })));
    await until(B, 'Notiz liegt auf der Ebene', (c) => c.getEl('ebene').layer === 'l_entwurf');
    await core(A, (c) => c.showLayer('l_entwurf', false));
    ok(await core(A, (c) => c.isFolded('ebene')), 'Ebene ist für A ausgeblendet');

    // Privater Beitrag der anderen Person mitten im Frame
    await core(B, (c) => c.app.sync.op({ op: 'privateMode', active: true }));
    await until(B, 'privater Modus läuft', (c) => c.app.session.privateMode?.active);
    await core(B, (c) => c.act(() => c.setEl({ id: 'privat', type: 'shape', shape: 'taskuser', x: 760, y: 280, w: 160, h: 100, z: 50, text: 'PRIVATES', fill: '#a6ccf5', stroke: '#1a1a1a', strokeWidth: 2, fontSize: 16 })));
    await until(A, 'A sieht nur den Platzhalter', (c) => c.getEl('privat')?.hidden === true);

    // BPMN: ganzes Board
    await A.bringToFront();
    await boardMenu(A, 'Exportieren', 'Als BPMN-Datei');
    const all = await bpmn(A, 'BPMN-Datei des Boards entsteht');
    ok(!all.broken && all.users.sort().join('|') === 'Prüfen & <ok>|Woanders' && all.tasks.join() === 'Packen' && all.flows.join('|') === '|gut', 'Aufgaben und Abläufe stehen darin', all);
    ok(all.drawn === 4 && all.edges === 2, 'Anordnung steht darin', [all.drawn, all.edges]);
    ok(!/GEHEIMNIS|PRIVATES|Verborgen|example\.org/.test(all.xml), 'Privates, Verborgenes und Adressen fehlen');
    await until(A, 'Dialog nennt, was fehlt', () => /keine BPMN-Formen sind: 2/.test(document.querySelector('.bpmn-notes')?.textContent || ''));
    await click(A, '.bpmn-notes .btn.primary');
    await until(A, 'Dialog zu', () => !document.querySelector('.modal-back'));

    // BPMN: nur der Frame
    await select(A, 'f1');
    await ctxMore(A, 'Auswahl als BPMN-Datei');
    const part = await bpmn(A, 'BPMN-Datei des Frames entsteht');
    ok(!part.broken && part.users.join() === 'Prüfen & <ok>' && part.drawn === 3 && part.edges === 2, 'Nur der Inhalt des Frames', part);
    await until(A, 'Dialog da', () => !!document.querySelector('.bpmn-notes'));
    await click(A, '.bpmn-notes .btn.primary');
    await until(A, 'Dialog zu', () => !document.querySelector('.modal-back'));

    // Farbschema: Vorschau, Anwenden, Ausgelassenes, ein Rückgängig-Schritt
    const look = (c) => JSON.stringify(['f1', 'n1', 'pruef', 'pack', 'l1', 'fest'].map((k) => [c.getEl(k).fill, c.getEl(k).stroke, c.getEl(k).textColor]));
    const before = await core(A, look);
    await select(A, 'f1');
    await ctxMore(A, 'Farbschema');
    await until(A, 'acht Schemata mit Vorschau', () => document.querySelectorAll('.frame-styles [data-style] svg').length === 8 && !!document.querySelector('.frame-style-big svg'));
    ok(await core(A, () => [...document.querySelectorAll('.modal .btn.primary')].every((x) => x.disabled)), 'Ohne Wahl kein Anwenden');
    await click(A, '[data-style="ocean"]');
    ok(await core(A, () => document.querySelector('[data-style="ocean"]').getAttribute('aria-pressed') === 'true' && /#eef6fc/i.test(document.querySelector('.frame-style-big').innerHTML)), 'Vorschau zeigt das Schema am eigenen Inhalt');
    ok((await core(A, look)) === before, 'Die Vorschau ändert nichts');
    await click(A, '.modal .btn.primary', 'Anwenden');
    await until(A, 'Meldung nennt Gesperrtes und Unsichtbares', () => /„Meer“ angewendet.*: 3$/.test(document.getElementById('toast').textContent.trim()));
    await until(B, 'Schema kommt bei der anderen Person an', (c) => c.getEl('f1').fill === '#eef6fc' && c.getEl('n1').fill !== '#fff9b1' && c.getEl('pack').fill !== '#a6ccf5' && c.getEl('l1').stroke !== '#1a1a1a');
    ok(await core(B, (c) => c.getEl('fest').fill === '#fff9b1' && c.getEl('ebene').fill === '#fff9b1' && c.getEl('privat').fill === '#a6ccf5' && c.getEl('weit').fill === '#a6ccf5'), 'Gesperrtes, Privates, Ausgeblendetes und alles außerhalb bleibt');
    await core(A, (c) => c.undo());
    ok((await core(A, look)) === before, 'Ein Schritt zurück stellt alles wieder her', [before, await core(A, look)]);
    await until(B, 'Rückgängig kommt an', (c) => c.getEl('f1').fill === '#ffffff' && c.getEl('n1').fill === '#fff9b1' && c.getEl('l1').stroke === '#1a1a1a');
    await core(B, (c) => c.app.sync.op({ op: 'privateMode', active: false }));
    await until(A, 'privater Modus beendet', (c) => !c.app.session.privateMode?.active);

    // PlantUML: Übersprungenes, Fehler, Beispiel, Einfügen
    await core(A, (c) => c.app.emit('openDiagramText'));
    await until(A, 'Dialog offen', () => !!document.querySelector('.diagram-split textarea'));
    await fill(A, '.diagram-split textarea', '@startuml\n!include https://example.org/x.puml\nKunde -> Shop : <img src=x>Anfrage\n@enduml');
    await until(A, 'Übersprungene Zeile wird genannt', () => /Zeile 2\)/.test(document.querySelector('.diagram-notes:not(.hidden)')?.textContent || '') && document.querySelector('.diagram-preview').textContent.includes('Anfrage'));
    ok(await core(A, () => !document.querySelector('.diagram-preview img')), 'Text wird in der Vorschau nicht zu Markup');
    await fill(A, '.diagram-split textarea', '@startuml\nA -> B : x\nalt offen\n@enduml');
    await until(A, 'Fehler steht im Dialog', () => /end/.test(document.querySelector('.modal .form-error:not(.hidden)')?.textContent || '') && !document.querySelector('.diagram-preview svg'));
    await click(A, '.modal .btn.small', 'Beispiel: PlantUML');
    await until(A, 'Eigener Text weicht nur nach Rückfrage', () => document.querySelectorAll('.modal-back').length === 2);
    await click(A, '.modal .btn', 'Ersetzen');
    await until(A, 'Beispiel ohne Auslassungen', () => document.querySelector('.diagram-preview').textContent.includes('Web-App') && document.querySelector('.diagram-notes').classList.contains('hidden'));
    await click(A, '.modal .btn.primary', 'Einfügen');
    await until(B, 'Diagramm kommt bei der anderen Person an', (c) => ['Kunde', 'Web-App', 'Lager'].every((t) => [...c.app.els.values()].some((e) => e.text === t)));

    // Wireframe: suchen und ablegen
    await A.evaluate(async () => (await import('/js/shapes-panel.js')).openShapesPanel());
    await until(A, 'Panel offen', () => !!document.querySelector('.shape-search input'));
    await fill(A, '.shape-search input', 'Eingabefeld');
    // Suchen und Ablegen in einem Zug: Nachladende Symbolsätze bauen die Trefferliste neu auf und nähmen dem Knopf den Fokus
    await until(A, 'Suche findet das Eingabefeld, Eingabe legt es ab', (c) => {
      const k = document.querySelector('.shape-btn[data-shape="wfinput"]');
      if (!k?.offsetParent) return false;
      k.focus();
      k.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }));
      return [...c.app.els.values()].some((e) => e.shape === 'wfinput');
    });
    await core(A, (c) => c.finishEdit());
    await until(B, 'Baustein kommt bei der anderen Person an', (c) => [...c.app.els.values()].some((e) => e.shape === 'wfinput'));
    await B.bringToFront();
    await core(B, (c) => {
      const e = [...c.app.els.values()].find((x) => x.shape === 'wfinput');
      c.fitTo({ x: e.x, y: e.y, w: e.w, h: e.h }, { maxZ: 1 });
    });
    await until(B, 'Baustein ist gezeichnet', (c) => !!document.querySelector(`[data-id="${[...c.app.els.values()].find((x) => x.shape === 'wfinput').id}"] path`));

    // Eingeschränktes Kopieren: Der Eintrag verschwindet
    const labels = async () => {
      await click(B, '#ctxbar [data-more]');
      await B.waitForSelector('.popover .mi-label');
      return core(B, () => [...document.querySelectorAll('.popover .mi-label')].map((x) => x.textContent));
    };
    await select(B, 'pruef');
    const open = await labels();
    ok(open.includes('Auswahl als BPMN-Datei'), 'Gegenprobe: Ben kann ausgeben', open);
    await B.keyboard.press('Escape');
    ok((await api(A, 'PATCH', `/api/boards/${id}`, { copyPolicy: 'owner' })).status < 300, 'Kopieren eingeschränkt');
    await until(B, 'Einschränkung kommt an', (c) => c.app.canCopy === false && !document.querySelector('.popover'));
    await select(B, 'pruef');
    const shut = await labels();
    ok(shut.length > 3 && !shut.some((l) => /BPMN|PNG/.test(l)), 'Kein BPMN-Export ohne Kopierrecht', shut);
    await B.keyboard.press('Escape');
  }
  ok(!errs.length, 'keine Seitenfehler', errs);
  await b.close();
  process.exit(f ? 1 : 0);
})().catch((e) => {
  console.log('ABBRUCH');
  console.log(e.stack || e);
  process.exit(1);
});
