// Aktivitäten (Quiz, Wortwolke, Rangfolge, Matrix, Skala) zu zweit, Ergebnis aufs Board, Schriftarten und Visio-Export
const { launch, BASE, boardMenu } = require('./lib');
let f = 0;
const ok = (c, m, x) => {
  console.log((c ? 'ok  ' : 'FAIL') + ' ' + m + (c || x === undefined ? '' : ' → ' + JSON.stringify(x).slice(0, 400)));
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
// Auf ein Ergebnis warten statt eine feste Zeit. fn läuft im Browser und bekommt core.js als erstes Argument.
const until = async (p, m, fn, ...a) => {
  const end = Date.now() + 15000;
  let v;
  do {
    v = await core(p, fn, ...a);
    if (v) return ok(true, m);
    await wait(100);
  } while (Date.now() < end);
  ok(false, m, await p.evaluate(() => document.getElementById('poll-panel')?.innerText));
};
const click = (p, sel, text = '') => core(p, (c, sel, text) => {
  const n = [...document.querySelectorAll(sel)].filter((x) => x.textContent.includes(text)).pop();
  if (!n) throw new Error('fehlt: ' + sel + ' ' + text);
  n.click();
}, sel, text);
const panel = (p) => p.evaluate(() => document.getElementById('poll-panel').innerText);

(async () => {
  const b = await launch();
  const errs = [];
  const A = await b.newPage();
  await login(A, 'admin@test.example', 'Rotkehlchen-Wolke-47');
  const B = await (await b.createBrowserContext()).newPage();
  await login(B, 'ben@example.org', 'Gewitter-Laterne-83');
  A.on('pageerror', (e) => errs.push('A ' + e.message));
  B.on('pageerror', (e) => errs.push('B ' + e.message));
  const start = (o) => core(A, (c, o) => c.app.sync.op({ op: 'poll', action: 'start', ...o }), o);
  const started = async (kind) => {
    for (const p of [A, B]) await until(p, `${kind} ist da`, (c, k) => c.app.session.poll?.kind === k && !c.app.session.poll.closed && !document.getElementById('poll-panel').classList.contains('hidden'), kind);
  };
  const close = async () => {
    await until(A, 'Auflösen ist möglich', () => !document.querySelector('#poll-panel .poll-close').disabled);
    await click(A, '#poll-panel .poll-close');
    for (const p of [A, B]) await until(p, 'aufgelöst', (c) => c.app.session.poll?.closed);
  };

  for (const transport of ['', '?transport=poll']) {
    console.log('=== ' + (transport ? 'Rückfall-Transport' : 'Live-Stream'));
    const id = (await api(A, 'POST', '/api/boards', { name: 'Aktivitäten', elements: [{ id: 'n1', type: 'sticky', x: 0, y: 0, w: 160, h: 160, text: 'x', z: 1 }] })).body.id;
    await api(A, 'POST', `/api/boards/${id}/members`, { email: 'ben@example.org', role: 'viewer' });
    for (const p of [A, B]) {
      await p.bringToFront();
      await p.goto(BASE + '/board/' + id + transport, { waitUntil: 'load' });
      await until(p, 'Board geladen', (c) => c.app.els.size >= 1 && c.app.sync?.connected);
    }

    // Quiz über den Dialog
    await A.bringToFront();
    await core(A, (c) => c.app.emit('openPollDialog'));
    await A.waitForSelector('.modal form select');
    await A.select('.modal form select', 'quiz');
    await A.type('.modal form input[type=text]', 'Wie viele Beine hat eine Spinne?');
    await A.type('.modal form textarea', 'Sechs\nAcht\nZehn');
    await A.select('.modal form [data-key=correct]', '1');
    await click(A, '.modal .btn.primary');
    await started('quiz');
    const raw = await Promise.all([A, B].map((p) => core(p, (c) => c.app.session.poll)));
    ok(raw.every((p) => !('correct' in p) && !('votes' in p) && p.options.length === 3), 'Lösung steht vor dem Auflösen in keinem Browser', raw);
    await click(B, '#poll-panel .poll-option', 'Acht');
    await until(B, 'eigene Antwort ist gewählt', (c) => c.app.session.poll.mine === '1');
    await click(A, '#poll-panel .poll-option', 'Zehn');
    await until(A, 'beide zählen', (c) => c.app.session.poll.participants === 2);
    await close();
    ok(/✓ Acht/.test(await panel(B)) && /Deine Antwort war richtig/.test(await panel(B)), 'Ben erfährt die Lösung', await panel(B));
    ok(/Deine Antwort: Zehn/.test(await panel(A)), 'A sieht die eigene Antwort daneben', await panel(A));
    ok(await B.evaluate(() => !document.querySelector('.poll-to-board')), 'Betrachter bekommen „Aufs Board“ nicht');
    await click(A, '.poll-to-board');
    await until(B, 'Ergebnis liegt für alle auf dem Board', (c) => [...c.app.els.values()].some((e) => e.type === 'text' && e.text === '✓ Acht') && [...c.app.els.values()].some((e) => e.type === 'frame' && e.title.includes('Spinne')));

    // Wortwolke: Eine fremde Stimme unterbricht das Tippen nicht
    await start({ kind: 'words', question: 'Woran denkst du?', perPerson: 3 });
    await started('words');
    await B.bringToFront();
    await B.focus('#poll-panel [data-focus=w0]');
    await B.keyboard.type('Son');
    await B.evaluate(() => (window.__feld = document.activeElement));
    await core(A, (c) => c.app.sync.op({ op: 'pollVote', value: ['sonne', 'Meer'] }));
    await until(B, 'fremde Stimme kommt an', () => /: 1/.test(document.querySelector('#poll-panel .poll-count').textContent));
    await B.keyboard.type('ne');
    ok(await B.evaluate(() => document.activeElement === window.__feld && window.__feld.value === 'Sonne'), 'Feld, Cursor und Text bleiben');
    ok(!(await core(B, (c) => JSON.stringify(c.app.session.poll))).includes('Meer'), 'fremde Begriffe sind nicht im Browser');
    await B.keyboard.press('Enter');
    await until(B, 'abgegeben', (c) => c.app.session.poll.mine?.[0] === 'Sonne');
    await close();
    const words = await core(B, (c) => c.app.session.poll.results.words);
    ok(words.length === 2 && words[0].n === 2 && words[0].w.toLowerCase() === 'sonne', 'Schreibweisen zählen zusammen', words);
    ok(/Meer/.test(await panel(B)), 'Wolke zeigt die Begriffe');

    // Rangfolge
    await start({ kind: 'rank', question: 'Reihenfolge', options: ['Eins', 'Zwei', 'Drei'] });
    await started('rank');
    await click(B, '#poll-panel [data-focus=up2]');
    await click(B, '#poll-panel [data-focus=up2]');
    await click(B, '#poll-panel [data-focus=send]');
    await until(B, 'Reihenfolge abgegeben', (c) => JSON.stringify(c.app.session.poll.mine) === '[2,0,1]');
    await close();
    ok(await B.evaluate(() => document.querySelector('#poll-panel .poll-rank li').textContent.startsWith('Drei')), 'Erster Platz stimmt', await panel(B));

    // Matrix: Klick in die Fläche und Regler
    await start({ kind: 'matrix', question: 'Einordnen', options: ['Alpha', 'Beta'], x: ['wenig', 'viel'], y: ['klein', 'groß'] });
    await started('matrix');
    await B.bringToFront();
    const pad = await B.evaluate(() => {
      const r = document.querySelector('#poll-panel .poll-pad').getBoundingClientRect();
      return { x: r.left, y: r.top, w: r.width, h: r.height };
    });
    await B.mouse.click(pad.x + pad.w * 0.94, pad.y + pad.h * 0.06);
    await until(B, 'Klick ordnet ein', (c) => JSON.stringify(c.app.session.poll.mine) === '[[10,10],null]');
    await click(B, '#poll-panel [data-focus=item1]');
    await B.focus('#poll-panel [data-focus=axis0]');
    await B.keyboard.press('ArrowLeft');
    await until(B, 'Regler ordnet ein', (c) => JSON.stringify(c.app.session.poll.mine) === '[[10,10],[4,5]]');
    ok(await B.evaluate(() => document.activeElement?.dataset.focus === 'axis0'), 'Regler behält den Fokus');
    await close();
    ok(await B.evaluate(() => document.querySelectorAll('#poll-panel .poll-dot').length === 2), 'Ergebnis zeigt beide Einträge');

    // Skala
    await start({ kind: 'scale', question: 'Skala', min: 0, max: 10, low: 'gar nicht', high: 'sehr' });
    await started('scale');
    ok(await B.evaluate(() => document.querySelectorAll('#poll-panel .poll-option').length === 11 && /gar nicht/.test(document.getElementById('poll-panel').innerText)), 'elf Stufen mit Beschriftung');
    await click(B, '#poll-panel .poll-option', '10');
    await close();
    ok(/Ø 10,0/.test(await panel(B)), 'Mittelwert', await panel(B));
    // Alle Ergebnisse als Elemente: gültig und ohne Fehler
    // In den Verlauf kommt eine beendete Aktivität kurz nach der Anzeige
    await until(A, 'alle fünf im Verlauf', async (c) => (await (await fetch(`/api/boards/${c.app.boardId}/polls`)).json()).polls?.length === 5);
    const kinds = await core(A, async (c) => {
      const r = await import('/js/poll-results.js');
      const { polls } = await (await fetch(`/api/boards/${c.app.boardId}/polls`)).json();
      return polls.map((p) => [p.kind, r.headline(p)?.text, r.resultElements(p, { title: p.question, values: p.kind === 'scale' ? r.scaleValues(p.results) : r.optionValues(p.results) }).every((e) => [e.x ?? 0, e.y ?? 0, e.w ?? 0, e.h ?? 0].every(Number.isFinite))]);
    });
    ok(kinds.length === 5 && kinds.every(([, t, fine]) => t && fine), 'Verlauf und Elemente für jede Art', kinds);
    await core(A, (c) => c.app.sync.op({ op: 'poll', action: 'clear' }));
    await until(B, 'geschlossen', () => document.getElementById('poll-panel').classList.contains('hidden'));
  }

  console.log('=== Schriftarten');
  const PNG = await A.evaluate(() => {
    const c = document.createElement('canvas');
    c.width = c.height = 8;
    return c.toDataURL('image/png');
  });
  const long = 'Donaudampfschiff fährt wmwm bis Wien und wieder zurück';
  const id = (await api(A, 'POST', '/api/boards', { name: 'Schrift & <Visio>', elements: [
    { id: 's1', type: 'sticky', x: 0, y: 0, w: 200, h: 200, text: long, fill: '#fff9b1', fontSize: 'auto', z: 1 },
    { id: 't1', type: 'text', x: 300, y: 0, w: 220, h: 60, text: long, fontSize: 20, color: '#1a1a1a', z: 2 },
    { id: 'c1', type: 'card', x: 600, y: 0, w: 300, h: 160, title: 'Kartentitel', description: long, z: 3 },
    { id: 'p1', type: 'shape', shape: 'cylinder', x: 0, y: 300, w: 200, h: 140, text: 'Datenbank & <Co>', fill: '#a6ccf5', stroke: '#1a1a1a', strokeWidth: 2, fontSize: 18, z: 4 },
    { id: 'i1', type: 'image', x: 300, y: 300, w: 80, h: 80, src: PNG, z: 5 },
    { id: 'k1', type: 'connector', from: { id: 's1' }, to: { id: 'p1' }, stroke: '#1a1a1a', strokeWidth: 2, label: 'Linie', z: 6 },
    { id: 'gf', type: 'frame', x: 3000, y: 0, w: 400, h: 300, title: 'Verborgen', concealed: true, z: 0 },
    { id: 'gn', type: 'sticky', x: 3050, y: 50, w: 100, h: 100, text: 'GEHEIMNIS', z: 7 },
  ] })).body.id;
  await api(A, 'POST', `/api/boards/${id}/members`, { email: 'ben@example.org', role: 'editor' });
  for (const p of [A, B]) {
    await p.bringToFront();
    await p.goto(BASE + '/board/' + id, { waitUntil: 'load' });
    await until(p, 'Board geladen', (c) => c.app.els.size >= 6 && c.app.sync?.connected);
  }
  await A.bringToFront();
  const h0 = await core(A, (c) => c.getEl('t1').h);
  await core(A, (c) => c.setSelection(['t1']));
  await A.waitForSelector('#ctxbar [title="Text"]');
  await A.evaluate(() => document.querySelector('#ctxbar [title="Text"]').click());
  await A.waitForSelector('#ctxbar [title="Schriftart"]');
  await A.evaluate(() => document.querySelector('#ctxbar [title="Schriftart"]').click());
  await A.waitForSelector('.popover [role^=menuitem]');
  await click(A, '.popover [role^=menuitem]', 'Schreibmaschine');
  await until(B, 'Schriftart kommt bei Ben an', (c) => c.getEl('t1').font === 'mono' && /Courier New/.test(document.querySelector('[data-id="t1"] text')?.getAttribute('font-family')));
  ok((await core(A, (c) => c.getEl('t1').h)) > h0, 'Das Textfeld wächst mit der breiteren Schrift', [h0, await core(A, (c) => c.getEl('t1').h)]);
  // Umbruch in der gewählten Schrift: Was gezeichnet wird, passt in die Breite
  const widths = await core(A, (c) => {
    c.act(() => ['s1', 'c1', 'p1'].forEach((id) => c.restyle(c.getEl(id), { font: 'serif' })));
    const out = {};
    for (const id of ['t1', 's1']) out[id] = [document.querySelector(`[data-id="${id}"] text`).getBBox().width, c.getEl(id).w];
    return out;
  });
  ok(Object.values(widths).every(([a, w]) => a <= w), 'Zeilen bleiben im Element', widths);
  await until(A, 'Karte zeigt die Schrift', () => [...document.querySelectorAll('[data-id="c1"] text')].some((t) => /Georgia/.test(t.getAttribute('font-family'))));
  await core(A, (c) => c.startEdit('s1'));
  ok(/Georgia/.test(await core(A, () => getComputedStyle(document.activeElement).fontFamily)), 'Eingabefeld in derselben Schrift');
  await A.keyboard.press('Escape');
  await core(A, (c) => {
    c.finishEdit();
    c.act(() => c.restyle(c.getEl('t1'), { font: undefined }));
  });
  await until(B, 'zurück zur Standardschrift', (c) => c.getEl('t1').font === undefined && c.getEl('s1').font === 'serif');

  console.log('=== Visio');
  await A.evaluate(() => {
    const real = URL.createObjectURL.bind(URL);
    URL.createObjectURL = (x) => {
      if (x.type === 'application/zip') window.__zip = x;
      return real(x);
    };
  });
  await boardMenu(A, 'Exportieren', 'Als Visio-Zeichnung');
  await until(A, 'Datei entsteht', () => !!window.__zip);
  const v = await A.evaluate(async () => {
    const { readZip } = await import('/js/zip.js');
    const zip = await readZip(await window.__zip.arrayBuffer());
    const bad = [];
    let all = '';
    for (const n of zip.names.filter((x) => /\.(xml|rels)$/.test(x))) {
      const t = await zip.text(n);
      all += t;
      if (new DOMParser().parseFromString(t, 'application/xml').querySelector('parsererror')) bad.push(n);
    }
    const page = new DOMParser().parseFromString(await zip.text('visio/pages/page1.xml'), 'application/xml');
    return {
      bad, names: zip.names, secret: /GEHEIMNIS|Verborgen/.test(all), georgia: all.includes('V="Georgia"'),
      texts: [...page.querySelectorAll('Text')].map((t) => t.textContent), foreign: page.querySelectorAll('Shape[Type=Foreign]').length,
    };
  });
  ok(!v.bad.length && v.names.includes('visio/document.xml'), 'Alle Teile sind gültiges XML', v);
  ok(!v.secret, 'Verborgenes fehlt, auch für die Leitung');
  ok(v.texts.includes('Datenbank & <Co>') && v.texts.includes(long) && v.texts.includes('Linie') && v.georgia, 'Texte bleiben Text, mit Schriftart', v.texts);
  ok(v.foreign === 2 && v.names.filter((n) => n.startsWith('visio/media/')).length === 2, 'Karte und Bild kommen als Bild', v.names);
  ok(!errs.length, 'keine Seitenfehler', errs);
  await b.close();
  process.exit(f ? 1 : 0);
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
