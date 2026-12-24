// Wendekarten, Klebepunkte, Zustimmungsskala, Gliederung, Angeheftetes und Wiedergabe der Versionen: zwei Personen, Live-Stream und Rückfall-Transport.
// Gewartet wird auf Zustände, nicht auf Zeiten.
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
  ok(false, m, await p.evaluate(() => (document.querySelector('.modal') || document.querySelector('#sidepanel'))?.innerText.slice(0, 200)));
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
  n.dispatchEvent(new Event('change', { bubbles: true }));
}, sel, value);

// Elemente auswählen und einen Eintrag aus „Mehr“ in der Kontextleiste wählen
const viaMenu = async (p, ids, label) => {
  await p.bringToFront();
  await core(p, (c, ids) => c.setSelection(ids), ids);
  await until(p, 'Menüknopf für ' + label, () => !!document.querySelector('#ctxbar [data-more]'));
  await click(p, '#ctxbar [data-more]');
  await until(p, 'Menüeintrag: ' + label, (c, l) => {
    const it = [...document.querySelectorAll('.popover [role^=menuitem]')].find((b) => b.querySelector('.mi-label')?.textContent.trim() === l);
    it?.click();
    return !!it;
  }, label);
};

(async () => {
  const b = await launch();
  const errs = [];
  const A = await b.newPage();
  await login(A, 'admin@test.example', 'Rotkehlchen-Wolke-47');
  const B = await (await b.createBrowserContext()).newPage();
  await login(B, 'ben@example.org', 'Gewitter-Laterne-83');
  const C = await (await b.createBrowserContext()).newPage();
  await login(C, 'cleo@example.org', 'Gewitter-Laterne-83');
  C.on('pageerror', (e) => errs.push('C ' + e.message));
  A.on('pageerror', (e) => errs.push('A ' + e.message));
  B.on('pageerror', (e) => errs.push('B ' + e.message));
  for (const transport of ['', '?transport=poll']) {
    console.log('=== ' + (transport ? 'Rückfall-Transport' : 'Live-Stream'));
    const id = (await api(A, 'POST', '/api/boards', { name: 'Widgets', elements: [
      { id: 'f1', type: 'frame', x: 0, y: 0, w: 1200, h: 700, title: 'Kapitel', order: 1, z: 1 },
      { id: 'f2', type: 'frame', x: 50, y: 50, w: 500, h: 400, title: 'Übersicht', order: 2, z: 2, stage: 'done' },
      { id: 'f3', type: 'frame', x: 1400, y: 0, w: 500, h: 400, title: 'Anhang', order: 3, z: 3 },
      { id: 'n1', type: 'sticky', x: 100, y: 100, w: 200, h: 200, text: 'Frage', z: 4 },
      { id: 's1', type: 'scale', x: 650, y: 100, w: 440, h: 180, title: 'Passt das?', min: 1, max: 5, low: 'nein', high: 'ja', color: '#4262ff', z: 5 },
    ] })).body.id;
    await api(A, 'POST', `/api/boards/${id}/members`, { email: 'ben@example.org', role: 'commenter' });
    await api(A, 'POST', `/api/boards/${id}/members`, { email: 'cleo@example.org', role: 'viewer' });
    ok((await api(A, 'POST', `/api/boards/${id}/versions`, { label: 'Anfang' })).status < 300, 'erste Version gesichert');
    for (const p of [C, A, B]) {
      await p.bringToFront();
      await p.goto(BASE + '/board/' + id + transport, { waitUntil: 'load' });
      await until(p, 'Board geladen', (c) => c.app.els.size === 5 && c.app.sync?.connected);
    }

    // Wendekarte: anlegen, umdrehen, Kommentierende nur mit Erlaubnis
    await viaMenu(A, ['n1'], 'Zur Wendekarte machen …');
    await fill(A, '.modal [data-key="back"]', 'Antwort');
    await click(A, '.modal button[type=submit]');
    await until(B, 'Rückseite ist da', (c) => c.getEl('n1').back === 'Antwort' && !!document.querySelector('[data-flip="n1"]'));
    await B.bringToFront();
    await core(B, (c) => c.app.emit('flipCard', 'n1'));
    await until(B, 'wer nicht umdrehen darf, liest die andere Seite für sich', () => document.querySelector('.modal .card-side')?.textContent === 'Antwort');
    await click(B, '.modal .form-actions button');
    await core(B, (c) => c.app.sync.op({ op: 'flip', id: 'n1', to: true }));
    await until(B, 'Umdrehen ist beantwortet', (c) => !c.app.sync.pending && !c.app.sync.sending.length); // im Hintergrund sendet der Browser später, sonst käme es nach der Erlaubnis an
    await A.bringToFront();
    await core(A, (c) => c.act(() => c.updateEl('n1', { tapAll: true })));
    await until(B, 'Erlaubnis kommt an, vorher blieb die Karte liegen', (c) => c.getEl('n1').tapAll && !c.getEl('n1').flipped);
    await B.bringToFront();
    await core(B, (c) => c.app.emit('flipCard', 'n1'));
    await until(A, 'umgedreht für alle', (c) => c.getEl('n1').flipped === true && document.querySelector('#world [data-id="n1"]').textContent.includes('Antwort'));

    // Zustimmungsskala: vor dem Ergebnis nur die Zahl und die eigene Stimme. Der Zeiger darüber bleibt für andere unsichtbar.
    await B.bringToFront();
    const where = await core(B, (c) => {
      c.fitTo(c.bounds(c.getEl('f1')), { animate: false, pad: 60 });
      const cell = c.toScreen(900, 200), away = c.toScreen(100, 600);
      return { cell: { x: cell.x, y: cell.y }, away: { x: away.x, y: away.y } };
    });
    await B.mouse.move(where.away.x, where.away.y);
    await until(A, 'Zeiger neben der Skala ist zu sehen', (c) => [...c.app.peers.values()].some((p) => p.cursor));
    await B.mouse.move(where.cell.x, where.cell.y, { steps: 4 });
    await until(A, 'über der offenen Skala verschwindet er', (c) => ![...c.app.peers.values()].some((p) => p.cursor) && !document.querySelector('.peer-cursor'));
    await core(B, (c) => c.app.emit('tapWidget', { id: 's1', value: 4 }));
    await until(B, 'Rückmeldung nach Annahme durch den Server', () => [...document.querySelectorAll('body *')].some((n) => !n.children.length && n.textContent === 'Deine Stimme: 4'));
    await until(A, 'eine Stimme, ohne Wert', (c) => JSON.stringify(c.app.session.scales?.s1) === '{"n":1,"mine":null}' || (c.app.session.scales?.s1?.n === 1 && !JSON.stringify(c.app.session.scales.s1).includes('4')));
    await until(B, 'eigene Stimme sichtbar', (c) => c.app.session.scales?.s1?.mine === 4);
    await core(B, (c) => c.app.sync.op({ op: 'scales', id: 's1', action: 'close' }));
    await A.bringToFront();
    await core(A, (c) => c.app.emit('tapWidget', { id: 's1', value: 2 }));
    await until(B, 'zweite Stimme, Kommentierende schließen nicht', (c) => c.app.session.scales?.s1?.n === 2 && !c.app.session.scales.s1.closed);
    await viaMenu(A, ['s1'], 'Ergebnis zeigen');
    await until(A, 'zu wenige Stimmen: Meldung statt Ergebnis', (c) => !c.app.session.scales.s1.closed && [...document.querySelectorAll('body *')].some((n) => !n.children.length && /erst ab 3 Stimmen/.test(n.textContent)));
    await core(C, (c) => c.app.emit('tapWidget', { id: 's1', value: 4 }));
    await until(A, 'dritte Stimme, auch von jemandem, der nur ansieht', (c) => c.app.session.scales?.s1?.n === 3);
    // n = 3 kommt mit der Runde, die alle Stimmen freigibt; ab da nimmt der Server das Ergebnis an
    await until(B, 'dritte Stimme auch bei den anderen angekommen', (c) => c.app.session.scales?.s1?.n === 3);
    await viaMenu(A, ['s1'], 'Ergebnis zeigen');
    await until(B, 'Ergebnis als Verteilung', (c) => c.app.session.scales?.s1?.closed && c.app.session.scales.s1.counts.join() === '0,1,0,2,0');

    // Klebepunkt wandert mit
    await core(A, (c) => {
      c.setSelection([]);
      c.fitTo(c.bounds(c.getEl('f1')), { animate: false, pad: 60 });
      c.app.toolOpts.dot = '🔴';
      c.setTool('emoji');
    });
    const at = await core(A, (c) => {
      const s = c.toScreen(200, 180);
      return { x: s.x, y: s.y };
    });
    await A.mouse.click(at.x, at.y);
    await until(A, 'Punkt klebt an der Notiz', (c) => [...c.app.els.values()].some((e) => e.glue && e.anchor?.id === 'n1'));
    const before = await core(A, (c) => [...c.app.els.values()].find((e) => e.glue).x);
    await core(A, (c) => {
      c.setTool('select');
      c.setSelection(['n1']);
      document.activeElement.blur();
    });
    await A.keyboard.press('ArrowRight');
    await until(B, 'Punkt wandert mit', (c, x) => [...c.app.els.values()].some((e) => e.glue && e.x > x), before);

    // Gliederung
    await core(A, () => document.querySelector('#sidepanel').classList.contains('hidden') && document.querySelector('[data-panel=frames]').click());
    const names = (p) => core(p, () => [...document.querySelectorAll('.frame-item')].map((x) => (x.dataset.level || '0') + x.querySelector('.frame-name').firstChild.textContent).join('|'));
    await until(A, 'drei Abschnitte', () => document.querySelectorAll('.frame-item').length === 3);
    ok((await names(A)) === '0Kapitel|1Übersicht|0Anhang', 'Frame im Frame ist Unterabschnitt', await names(A));
    await click(A, '.outline-fold');
    await until(A, 'eingeklappt', () => document.querySelectorAll('.frame-item').length === 2);
    await core(A, () => document.querySelector('.outline-search').focus());
    await A.keyboard.type('uber');
    await until(A, 'Suche zeigt Treffer mit seinem Abschnitt', () => document.querySelectorAll('.frame-item').length === 2 && document.querySelectorAll('.frame-item.context').length === 1 && document.activeElement.classList.contains('outline-search'));
    await click(A, '.outline-all');
    await until(A, 'Alle auswählen nimmt nur Treffer', (c) => [...c.app.sel].join() === 'f2');
    await fill(A, '.outline-search', '');
    await core(A, () => document.activeElement.blur());
    await until(A, 'Suche geleert', () => document.querySelectorAll('.frame-item').length === 2 && !document.querySelector('.frame-item.context'));
    await click(A, '[data-key="pickf3"]');
    await until(A, 'Mehrfachauswahl per Kästchen', (c) => c.app.sel.size === 2 && c.app.sel.has('f3'));

    // Am Rand anheften: nur hier, verschwindet mit dem Original
    await viaMenu(A, ['n1'], 'Am Bildschirmrand anheften');
    await until(A, 'Miniatur am Rand', () => document.querySelectorAll('#edge-pins .edge-jump svg').length === 1);
    ok(await core(B, () => document.querySelector('#edge-pins').classList.contains('hidden')), 'die andere Person sieht davon nichts');
    await core(A, (c) => {
      c.setSelection([]);
      c.fitTo({ x: 9000, y: 9000, w: 500, h: 500 }, { animate: false });
    });
    await click(A, '#edge-pins .edge-jump');
    await until(A, 'Klick springt zum Original', (c) => {
      const v = c.visibleRect(), e = c.getEl('n1');
      return c.app.sel.has('n1') && e.x > v.x && e.y > v.y && e.x + e.w < v.x + v.w;
    });
    await core(A, (c) => c.act(() => c.deleteEls(['n1'])));
    await until(A, 'gelöscht: Leiste ist weg, der Punkt auch', (c) => document.querySelector('#edge-pins').classList.contains('hidden') && ![...c.app.els.values()].some((e) => e.glue));
    await until(B, 'Löschung verteilt', (c) => !c.getEl('n1'));

    // Wiedergabe: alten Stand ansehen, Notiz zurückholen
    ok((await api(A, 'POST', `/api/boards/${id}/versions`, { label: 'Ohne Notiz' })).status < 300, 'zweite Version gesichert');
    const refused = await api(B, 'GET', `/api/boards/${id}/versions/1`);
    ok(refused.status === 403, 'Kommentierende lesen keine Versionen', refused.status);
    await core(A, () => document.activeElement.blur());
    await core(A, () => import('/js/ui.js').then((u) => u.showSidePanel('versions')));
    await until(A, 'Knopf „Wiedergabe“', () => !!document.querySelector('.replay-open'));
    await click(A, '.replay-open');
    await until(A, 'ältester Stand mit der Notiz', () => !!document.querySelector('.replay-stage g[data-id="n1"]') && /Anfang/.test(document.querySelector('.replay-when').textContent));
    await core(A, () => { document.querySelector('.replay select').value = '4'; });
    await click(A, '.replay-play');
    await until(A, 'läuft bis heute und hält an', () => /Heutiger Stand/.test(document.querySelector('.replay-when').textContent) && /Abspielen/.test(document.querySelector('.replay-play').textContent) && !document.querySelector('.replay-stage g[data-id="n1"]'));
    await fill(A, '.replay [data-key="at"]', '0');
    await until(A, 'zurück am Anfang', () => !!document.querySelector('.replay-stage g[data-id="n1"]'));
    await core(A, () => document.querySelector('.replay-stage g[data-id="n1"]').dispatchEvent(new MouseEvent('click', { bubbles: true })));
    await until(A, 'Element ausgewählt', () => !!document.querySelector('.replay-stage g[data-id="n1"].picked') && !document.querySelector('.replay .form-actions button').disabled);
    await click(A, '.replay .form-actions button');
    await until(B, 'Notiz ist als neues Element zurück', (c) => [...c.app.els.values()].some((e) => e.type === 'sticky' && e.text === 'Frage' && e.id !== 'n1'));
  }
  ok(!errs.length, 'keine Seitenfehler', errs);
  await b.close();
  process.exit(f ? 1 : 0);
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
