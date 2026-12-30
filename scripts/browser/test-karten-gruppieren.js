// Karten gruppieren und filtern, Kanban mit Zeilen, Matrix und Organigramm: zwei Personen, einmal mit Live-Stream, einmal im Rückfall-Transport.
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
  ok(false, m, await p.evaluate(() => document.querySelector('.card-views')?.innerText));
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
// Karte mit den Ereignissen des Browsers in eine Zelle ziehen. Liefert, ob die Zelle sie annahm.
const drag = (p, title, row, col) => core(p, (c, title, row, col) => {
  const card = [...document.querySelectorAll('.kanban-card')].find((x) => x.querySelector('.kanban-title').textContent === title);
  const heads = [...document.querySelectorAll('.card-grid thead th')].map((x) => x.textContent);
  const tr = [...document.querySelectorAll('.card-grid tbody tr')].find((x) => x.querySelector('th').textContent.includes(row));
  const cell = tr.querySelectorAll('td')[heads.findIndex((x) => x.startsWith(col))];
  const dataTransfer = new DataTransfer();
  const fire = (el, type) => el.dispatchEvent(new DragEvent(type, { bubbles: true, cancelable: true, dataTransfer }));
  fire(card, 'dragstart');
  const taken = !fire(cell, 'dragover');
  fire(cell, 'drop');
  fire(card, 'dragend');
  return taken;
}, title, row, col);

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
    const card = (id, title, o) => ({ id, type: 'card', x: Number(id.slice(1)) * 300, y: 0, w: 260, h: 200, title, z: 1, ...o });
    const id = (await api(A, 'POST', '/api/boards', { name: 'Gruppen', elements: [
      card('k1', 'Anmeldung', { status: 'Offen', assignee: 'Kim', priority: 'high', start: '2027-01-04', due: '2027-01-08', points: '3' }),
      card('k2', 'Bericht', { status: 'Offen', assignee: 'Alex', priority: 'low', due: '2027-01-12' }),
      card('k3', 'Handbuch', { status: 'Erledigt', assignee: 'Kim' }),
      card('k4', 'Fest', { status: 'Offen', assignee: 'Alex', locked: true }),
    ] })).body.id;
    await api(A, 'POST', `/api/boards/${id}/members`, { email: 'ben@example.org', role: 'editor' });
    for (const p of [A, B]) {
      await p.bringToFront();
      await p.goto(BASE + '/board/' + id + transport, { waitUntil: 'load' });
      await until(p, 'Board geladen', (c) => c.app.els.size === 4 && c.app.sync?.connected);
    }
    await core(A, (c) => {
      for (const [id, name, options] of [['cf_team', 'Team', ['Web', 'App']], ['cf_sprint', 'Sprint', ['S1', 'S2']]]) c.app.sync.op({ op: 'cardFields', action: 'add', item: { id, name, type: 'select', options } });
    });
    for (const p of [A, B]) await until(p, 'Felder sind da', (c) => (c.app.session.cardFields || []).length === 2);

    // Matrix Team × Sprint
    await A.bringToFront();
    await core(A, (c) => c.app.emit('openCardViews'));
    await click(A, '#view-tab-matrix');
    await fill(A, '[data-focus="by:matrixCols"]', 'cf_sprint');
    await fill(A, '[data-focus="by:matrixRows"]', 'cf_team');
    const heads = () => core(A, () => [...document.querySelectorAll('.card-grid thead th, .card-grid tbody th')].map((x) => x.textContent.replace(/[▾▸]/g, '').trim()));
    const all = await heads();
    ok(all.join('|') === 'Ohne „Sprint“ 4Σ 3|S1 0|S2 0|Ohne „Team“ 4Σ 3|Web 0|App 0', 'Matrix zeigt alle Zeilen und Spalten mit Anzahl', all);
    ok(await drag(A, 'Anmeldung', 'Web', 'S2'), 'Zelle nimmt die Karte an');
    await until(B, 'Ziehen setzt beide Werte, bei der anderen Person', (c) => c.getEl('k1').cf_team === 'Web' && c.getEl('k1').cf_sprint === 'S2');
    await core(A, (c) => c.undo());
    await until(B, 'ein Schritt zurück nimmt beide Werte zurück', (c) => !c.getEl('k1').cf_team && !c.getEl('k1').cf_sprint);
    await until(A, 'Matrix folgt', () => /Web\s*0/.test([...document.querySelectorAll('.card-grid tbody th')][1].textContent));
    await fill(A, '[data-focus="k2:status"]', 'S1');
    await fill(A, '[data-focus="k2:row"]', 'App');
    await until(B, 'dasselbe über die Auswahlfelder', (c) => c.getEl('k2').cf_team === 'App' && c.getEl('k2').cf_sprint === 'S1');
    await drag(A, 'Fest', 'Web', 'S1');
    ok(await core(A, (c) => !c.getEl('k4').cf_team && document.querySelector('[data-focus="k4:status"]').disabled), 'gesperrte Karte bleibt');
    await click(A, '[data-focus="empty"]');
    const few = await heads();
    ok(few.join('|') === 'Ohne „Sprint“ 3Σ 3|S1 1|Ohne „Team“ 3Σ 3|App 1', 'Leere ausgeblendet', few);
    await click(A, '[data-focus="empty"]');

    // Anlegen in einer Zelle
    await click(A, '[data-focus="plus:1.1"]');
    await fill(A, '[data-focus="new:1.1"]', 'Neue Aufgabe');
    await click(A, '.kanban-new button');
    await until(B, 'neue Karte trägt beide Werte der Zelle', (c) => [...c.app.els.values()].some((e) => e.title === 'Neue Aufgabe' && e.cf_team === 'Web' && e.cf_sprint === 'S1'));
    await core(A, () => document.activeElement.blur());

    // Beide ändern gleichzeitig verschiedene Werte derselben Karte
    await Promise.all([fill(A, '[data-focus="k1:row"]', 'App'), core(B, (c) => c.act(() => c.updateEl('k1', { priority: 'critical' })))]);
    for (const p of [A, B]) await until(p, 'gleichzeitige Änderungen bleiben beide', (c) => c.getEl('k1').cf_team === 'App' && c.getEl('k1').priority === 'critical');

    // Kanban mit Zeilen nach Personen
    await click(A, '#view-tab-kanban');
    ok(await core(A, () => !!document.querySelector('.kanban') && !document.querySelector('.card-grid')), 'Kanban ohne Zeilen bleibt, wie es war');
    await fill(A, '[data-focus="by:kanbanRows"]', 'person');
    await drag(A, 'Anmeldung', 'Alex', 'Erledigt');
    await until(B, 'andere Zeile und Spalte: Person und Status wechseln', (c) => c.getEl('k1').assignee === 'Alex' && c.getEl('k1').status === 'Erledigt');

    // Filter
    await click(A, '[data-focus="filter"]');
    await fill(A, '[data-focus="filter:dim"]', 'person');
    await core(A, () => {
      const s = document.querySelector('[data-focus="filter:value"]');
      s.value = [...s.options].find((o) => o.textContent === 'Kim').value;
    });
    await click(A, '[data-focus="filter:add"]');
    await until(A, 'Filter nach Person', () => [...document.querySelectorAll('.kanban-title')].map((x) => x.textContent).join() === 'Handbuch' && document.querySelector('.card-tools [role=status]').textContent === '1 von 5 Karten');
    await click(A, '.card-chip');
    await fill(A, '[data-focus="filter:text"]', 'bericht');
    await until(A, 'Suche in den Karten', () => [...document.querySelectorAll('.kanban-title')].map((x) => x.textContent).join() === 'Bericht');
    await click(A, '.card-filter button', 'Zurücksetzen');
    await until(A, 'Zurücksetzen zeigt wieder alle', () => document.querySelectorAll('.kanban-title').length === 5);
    ok(await core(A, () => !Object.entries(localStorage).some(([k, v]) => /^vibeboard\.(kanban|timeline|matrix|cards|filter)/i.test(k) && /Kim|Alex|bericht/i.test(v))), 'Filter werden nicht gespeichert');

    // Kartendialog über der Ansicht, die sich darunter neu aufbaut: Beim Schließen geht der Fokus zurück in die Ansicht, nicht auf das Board dahinter
    await core(A, () => {
      const edit = [...document.querySelectorAll('.kanban-card')].find((x) => x.querySelector('.kanban-title').textContent === 'Bericht').querySelector('.kanban-meta .btn:last-child');
      window.oldEdit = edit;
      edit.focus();
      edit.click();
    });
    await until(A, 'Kartendialog über der Ansicht', () => document.querySelectorAll('.modal-back').length === 2);
    await core(B, (c) => c.act(() => c.updateEl('k3', { points: '1' })));
    await until(A, 'Ansicht neu aufgebaut', (c) => c.getEl('k3').points === '1' && !window.oldEdit.isConnected);
    await A.keyboard.press('Escape');
    await until(A, 'nur noch die Ansicht offen', () => document.querySelectorAll('.modal-back').length === 1);
    ok(await core(A, () => !!document.querySelector('.modal-back').contains(document.activeElement)), 'Fokus in der Ansicht', await core(A, () => document.activeElement.id || document.activeElement.className || document.activeElement.tagName));
    await core(B, (c) => c.act(() => c.updateEl('k3', { points: '' })));
    await until(A, 'Punkte wieder weg', (c) => !c.getEl('k3').points);

    // Zeitleiste mit Gruppen
    await click(A, '#view-tab-timeline');
    await fill(A, '[data-focus="by:timelineBy"]', 'person');
    const rows = await core(A, () => [...document.querySelectorAll('.tl-group')].map((x) => x.textContent.replace(/[▾▸]/g, '').trim()));
    ok(rows.join('|') === 'Ohne Zuständige 1|Alex 3Σ 3|Kim 1', 'Zeitleiste nach Personen', rows);
    await click(A, '.tl-group button', 'Alex');
    ok(await core(A, () => document.querySelectorAll('.tl-row').length === 2 && [...document.querySelectorAll('.tl-group button')][1].getAttribute('aria-expanded') === 'false'), 'Gruppe eingeklappt');
    await fill(A, '[data-focus="by:timelineBy"]', 'none');

    // Private Karte: Die andere Person erfährt weder Gruppe noch Zahl
    await A.keyboard.press('Escape');
    await until(A, 'Ansicht geschlossen', () => !document.querySelector('.modal-back'));
    await core(A, (c) => c.app.sync.op({ op: 'privateMode', active: true }));
    await until(A, 'privater Modus läuft', (c) => c.app.session.privateMode?.active);
    await core(A, (c) => c.act(() => c.setEl({ id: 'geheim', type: 'card', x: 0, y: 600, w: 260, h: 200, z: 50, title: 'Streng geheim', status: 'Geheimstatus', assignee: 'Geheimperson' })));
    await until(B, 'andere Person sieht nur den Platzhalter', (c) => c.getEl('geheim')?.hidden === true);
    await B.bringToFront();
    await core(B, (c) => c.app.emit('openCardViews'));
    for (const tab of ['kanban', 'matrix', 'timeline']) {
      await click(B, '#view-tab-' + tab);
      ok(await core(B, () => !/geheim/i.test(document.querySelector('.card-views').innerHTML)), `${tab}: nichts von der privaten Karte`);
    }
    await click(B, '[data-focus="filter"]');
    for (const dim of ['status', 'person']) {
      await fill(B, '[data-focus="filter:dim"]', dim);
      ok(await core(B, () => !/geheim/i.test(document.querySelector('.card-filter').innerHTML)), `Filter ${dim}: nichts von der privaten Karte`);
    }
    await B.keyboard.press('Escape');
    await until(B, 'Ansicht geschlossen', () => !document.querySelector('.modal-back'));
    await A.bringToFront();
    await core(A, (c) => {
      c.deleteEls(['geheim']);
      c.app.sync.op({ op: 'privateMode', active: false });
    });
    await until(B, 'privater Modus beendet', (c) => !c.app.session.privateMode?.active && !c.getEl('geheim'));

    // Organigramm
    await core(A, (c) => c.app.emit('openOrgChart'));
    await fill(A, '.org-chart textarea', 'Kim – Leitung\n  Lee – Technik\n    Max\n  Sam – Vertrieb');
    await until(A, 'Vorschau', () => document.querySelector('.org-chart .diagram-preview')?.textContent.includes('Vertrieb'));
    await click(A, '.org-chart .btn.primary');
    await until(B, 'Organigramm kommt bei der anderen Person an', (c) => [...c.app.els.values()].filter((e) => e.mind && e.type === 'shape').length === 4 && [...c.app.els.values()].filter((e) => e.mind && e.type === 'connector').length === 3);
    const state = await core(A, (c) => {
      const at = (t) => [...c.app.els.values()].find((e) => e.mind && e.text?.startsWith(t));
      return { ...c.mindState(at('Max')), top: at('Kim').y < at('Lee').y && at('Lee').y < at('Max').y, level: at('Lee').y === at('Sam').y };
    });
    ok(state.dir === 'down' && state.auto && state.top && state.level, 'eine Mindmap nach unten, die sich selbst ordnet', state);
    await core(A, (c) => c.undo());
    await until(B, 'ein Schritt zurück nimmt alles zurück', (c) => ![...c.app.els.values()].some((e) => e.mind));
  }

  // Tausende Karten: gezeichnet wird ein Teil, gezählt werden alle
  const many = Array.from({ length: 3000 }, (_, i) => ({ id: 'm' + i, type: 'card', x: (i % 60) * 280, y: Math.floor(i / 60) * 220, w: 260, h: 200, z: i, title: 'Karte ' + i, status: 'Status ' + (i % 6), assignee: 'Person ' + (i % 25), due: '2027-01-' + String(1 + (i % 28)).padStart(2, '0') }));
  const big = (await api(A, 'POST', '/api/boards', { name: 'Groß', elements: many })).body.id;
  await A.goto(BASE + '/board/' + big, { waitUntil: 'load' });
  await until(A, 'großes Board geladen', (c) => c.app.els.size === 3000);
  await core(A, (c) => c.app.emit('openCardViews'));
  for (const [tab, what] of [['kanban', '.kanban-card'], ['matrix', '.kanban-card'], ['timeline', '.tl-row']]) {
    const r = await core(A, (c, tab, what) => {
      const t = performance.now();
      document.querySelector('#view-tab-' + tab).click();
      document.querySelector('.card-views').getBoundingClientRect();
      return { ms: Math.round(performance.now() - t), drawn: document.querySelectorAll(what).length, more: !!document.querySelector('[data-more]') };
    }, tab, what);
    console.log(`    ${tab}: ${r.drawn} gezeichnet, ${r.ms} ms`);
    ok(r.drawn > 0 && r.drawn <= 500 && r.more, `${tab}: 3000 Karten, nur ein Teil gezeichnet`, r);
  }
  // Auswahlfelder im großen Raster: erst nur der eigene Wert, mit dem Fokus alle
  await click(A, '#view-tab-matrix');
  const lazy = await core(A, () => {
    const s = document.querySelector('.kanban-card select');
    const before = s.options.length, value = s.value;
    s.focus();
    return { before, after: s.options.length, same: s.value === value, total: document.querySelectorAll('.card-grid option').length };
  });
  ok(lazy.before === 1 && lazy.after > 5 && lazy.same && lazy.total < 2000, 'Einträge kommen mit dem Fokus, der Wert bleibt', lazy);
  // Firefox meldet beim Ziehen über Text den Textknoten als Ziel
  ok(await core(A, () => {
    const cell = document.querySelector('.card-grid td[data-drop]');
    const text = document.createTextNode('Text');
    cell.append(text);
    const dataTransfer = new DataTransfer();
    dataTransfer.setData('text/x-card', 'm0');
    const taken = !text.dispatchEvent(new DragEvent('dragover', { bubbles: true, cancelable: true, dataTransfer }));
    const marked = cell.classList.contains('over');
    text.remove();
    cell.classList.remove('over');
    return taken && marked;
  }), 'Ziel über Text');
  // Abgelehnte Karte: Der Titel steht wieder im Feld. Die Ablehnung ist nachgestellt, bevor die Karte den Server erreicht.
  await click(A, '#view-tab-kanban');
  await click(A, '.kanban-plus');
  ok(await core(A, (c) => {
    const had = new Set(c.app.els.keys());
    document.querySelector('.kanban-new input').value = 'Bleibt stehen';
    document.querySelector('.kanban-new button').click();
    const made = [...c.app.els.keys()].find((x) => !had.has(x));
    const empty = document.querySelector('.kanban-new input').value === '';
    c.app.els.delete(made);
    c.app.emit('blocked', 'editLock');
    return !!made && empty && document.querySelector('.kanban-new input').value === 'Bleibt stehen';
  }), 'Titel bleibt nach einer Ablehnung');
  // Ungespeichertes hielte das Verlassen der Seite mit einer Rückfrage auf
  await until(A, 'alles gespeichert', (c) => !c.app.sync.unsaved);

  // Zeitleiste: Karten mit unmöglichem Datum aus der Zeit vor der Prüfung schieben nichts zusammen und werden genannt
  const odd = (await api(A, 'POST', '/api/boards', { name: 'Daten', elements: [1, 2, 3].map((i) => ({ id: 'd' + i, type: 'card', x: i * 300, y: 0, w: 260, h: 200, z: i, title: 'Karte ' + i, due: '2027-01-0' + i })) })).body.id;
  await A.goto(BASE + '/board/' + odd, { waitUntil: 'load' });
  await until(A, 'Board geladen', (c) => c.app.els.size === 3 && c.app.sync?.connected);
  const line = await core(A, (c) => {
    // Nur hier im Browser: Der Server nähme diese Werte nicht mehr an
    c.app.els.set('d1', { ...c.app.els.get('d1'), due: '0001-01-01' });
    c.app.els.set('d2', { ...c.app.els.get('d2'), due: '2027-02-31' });
    c.app.emit('openCardViews');
    document.querySelector('#view-tab-timeline').click();
    return { rows: document.querySelectorAll('.tl-row').length, bars: document.querySelectorAll('.tl-bar').length, months: document.querySelectorAll('.tl-months span').length, note: document.querySelector('.timeline > p')?.textContent };
  });
  ok(line.rows === 3 && line.bars === 1 && line.months < 200 && /^2 Karten/.test(line.note || ''), 'Zeitleiste begrenzt und ehrlich', line);
  await core(A, (c) => c.act(() => c.updateEl('d3', { due: '9999-12-31' })));
  await until(A, 'Server nimmt das Datum nicht an und sagt es', (c) => c.getEl('d3').due === '2027-01-03' && [...document.querySelectorAll('body *')].some((n) => !n.children.length && /Das Datum wurde nicht übernommen/.test(n.textContent)));
  ok(!errs.length, 'keine Seitenfehler', errs);
  await b.close();
  process.exit(f ? 1 : 0);
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
