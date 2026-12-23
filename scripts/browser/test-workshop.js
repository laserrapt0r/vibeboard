// Abstimmung mit Bereich und „fertig“, Präsentation übergeben, Hervorheben, interaktive Sticker, Notizstapel, Inkognito-Modus.
// Zwei Personen, Live-Stream und Rückfall-Transport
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
// Auf ein Ergebnis warten statt eine feste Zeit. fn läuft im Browser und bekommt core.js als erstes Argument.
const until = async (p, m, fn, ...a) => {
  const end = Date.now() + 15000;
  let v;
  do {
    v = await core(p, fn, ...a);
    if (v) return ok(true, m);
    await wait(100);
  } while (Date.now() < end);
  ok(false, m, v);
};
const click = (p, sel, text = '') => core(p, (c, sel, text) => {
  const n = [...document.querySelectorAll(sel)].filter((x) => x.textContent.includes(text)).pop();
  if (!n) throw new Error('fehlt: ' + sel + ' ' + text);
  n.click();
}, sel, text);
const moderate = async (p, text) => {
  await click(p, '#btn-moderate');
  await p.waitForSelector('.popover [role^=menuitem]');
  await click(p, '.popover [role^=menuitem]', text);
};
// Mitte eines Elements auf dem Bildschirm
const mid = (p, id) => core(p, (c, id) => {
  const e = c.getEl(id), s = c.toScreen(e.x + e.w / 2, e.y + e.h / 2);
  return s;
}, id);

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
    const note = (id, x, y, o = {}) => ({ id, type: 'sticky', x, y, w: 160, h: 160, text: id, fill: '#fff9b1', z: 2, ...o });
    const id = (await api(A, 'POST', '/api/boards', { name: 'Workshop', elements: [
      { id: 'f1', type: 'frame', x: 0, y: 0, w: 800, h: 600, title: 'Eins', z: 0, order: 1 }, { id: 'f2', type: 'frame', x: 1000, y: 0, w: 800, h: 600, title: 'Zwei', z: 0, order: 2 },
      note('drin', 100, 100), note('draussen', 1100, 100), note('stapel', 500, 100, { stack: true, fill: '#ff0000', w: 120, h: 120, text: 'Hier' }),
      { id: 'st', type: 'emoji', x: 400, y: 400, w: 64, h: 64, char: '⬜', states: ['⬜', '👍', '👎'], tapAll: true, z: 3 },
    ] })).body.id;
    await api(A, 'POST', `/api/boards/${id}/members`, { email: 'ben@example.org', role: 'editor' });
    const load = async (p) => {
      await p.bringToFront();
      await p.goto(BASE + '/board/' + id + transport, { waitUntil: 'load' });
      await until(p, 'Board geladen', (c) => c.app.els.size >= 6 && c.app.sync?.connected);
    };
    const show = (p) => core(p, (c) => c.fitTo({ x: -100, y: -100, w: 1000, h: 800 }, { animate: false }));
    await load(A);
    await load(B);
    await A.bringToFront();
    await until(A, 'Ben ist da', (c) => c.app.peers.size === 1);

    console.log('--- Abstimmung');
    await core(A, async () => (await import('/js/collab.js')).setVoting({ active: true, votesPerUser: 2, scope: 'f1', autoEnd: true, votes: {}, startedAt: Date.now() }));
    await B.bringToFront();
    await until(B, 'Abstimmung läuft, zwei Anwesende', (c) => c.app.session.voting?.active && c.app.session.voting.present === 2 && document.querySelector('.vote-done-count')?.textContent.includes('0'));
    await core(B, (c) => ['drin', 'draussen'].forEach((x) => c.app.emit('vote', x, 1)));
    await until(B, 'Stimme im Bereich zählt', (c) => c.app.session.voting.votes?.drin?.[c.app.user.id] === 1);
    ok(await core(B, (c) => !c.app.session.voting.votes.draussen), 'außerhalb nicht');
    await click(B, '#voting-banner [data-key="done"]');
    await until(B, 'Fertig gemeldet', () => document.querySelector('#voting-banner [data-key="done"]')?.getAttribute('aria-pressed') === 'true');
    await A.bringToFront();
    await until(A, 'Zahl kommt an, Stimmen nicht', (c) => c.app.session.voting.doneCount === 1 && !Object.keys(c.app.session.voting.votes).length);
    await click(A, '#voting-banner [data-key="done"]');
    await until(A, 'Alle fertig: von selbst beendet, ohne Kennungen', (c) => !c.app.session.voting.active && JSON.stringify(c.app.session.voting.votes) === '{"drin":{"x1":1}}');
    await core(A, async (c) => (await import('/js/collab.js')).setVoting({ ...c.app.session.voting, active: true }));
    await B.bringToFront();
    await until(B, 'Wieder geöffnet, eigene Stimme noch da', (c) => c.app.session.voting.active && c.app.session.voting.votes.drin?.[c.app.user.id] === 1);
    await core(A, async () => (await import('/js/collab.js')).setVoting(null));
    await until(B, 'Abstimmung weg', (c) => !c.app.session.voting);

    console.log('--- Sticker und Stapel');
    await show(B);
    let p = await mid(B, 'st');
    await B.mouse.click(p.x, p.y);
    await until(B, 'Klick schaltet weiter', (c) => c.getEl('st').char === '👍');
    await A.bringToFront();
    await until(A, 'auch bei der anderen Person', (c) => c.getEl('st').char === '👍');
    await B.bringToFront();
    p = await mid(B, 'stapel');
    const to = await core(B, (c) => c.toScreen(650, 450));
    await B.mouse.move(p.x, p.y);
    await B.mouse.down();
    await B.mouse.move(p.x + 20, p.y + 20, { steps: 4 });
    await B.mouse.move(to.x, to.y, { steps: 6 });
    await B.mouse.up();
    const taken = (c) => [...c.app.els.values()].filter((e) => e.type === 'sticky' && !['drin', 'draussen', 'stapel'].includes(e.id));
    await until(B, 'Eine Notiz abgezogen, Farbe und Größe vom Stapel', `(c) => { const t = (${taken})(c); return t.length === 1 && !t[0].stack && !t[0].text && t[0].fill === '#ff0000' && t[0].w === 120 && t[0].h === 120 && t[0].y > 300; }`);
    ok(await core(B, (c) => c.getEl('stapel').x === 500 && c.getEl('stapel').stack), 'Der Stapel bleibt liegen');
    await A.bringToFront();
    await until(A, 'Die Notiz kommt an', `(c) => (${taken})(c).length === 1`);

    console.log('--- Hervorheben');
    await core(A, async () => (await import('/js/spotlight.js')).setSpotlight({ frame: 'f1' }));
    await until(A, 'Abgedunkelt', () => !document.getElementById('spotlight').classList.contains('hidden'));
    await B.bringToFront();
    await until(B, 'Auch bei Ben', () => !document.getElementById('spotlight').classList.contains('hidden'));
    await click(B, '#spotlight-bar [data-key="mine"]');
    await until(B, 'Für sich aufgehoben', () => document.getElementById('spotlight').classList.contains('hidden') && !document.getElementById('spotlight-bar').classList.contains('hidden'));
    ok(await core(A, () => !document.getElementById('spotlight').classList.contains('hidden')), 'bei der anderen Person bleibt es');
    await core(A, async () => (await import('/js/spotlight.js')).setSpotlight(null));
    await until(B, 'Beendet', () => document.getElementById('spotlight-bar').classList.contains('hidden'));

    console.log('--- Präsentation übergeben');
    await A.bringToFront();
    await core(A, (c) => c.app.emit('present', 'f1'));
    await A.waitForSelector('.modal .btn.primary');
    await click(A, '.modal .btn.primary', 'Für alle');
    await until(A, 'Läuft', (c) => c.app.session.presentation?.clientId === c.app.sync.connectionId);
    await B.bringToFront();
    await until(B, 'Ben folgt', () => document.body.classList.contains('audience'));
    await A.bringToFront();
    await click(A, '#btn-handover');
    await A.waitForSelector('.popover [role^=menuitem]');
    await click(A, '.popover [role^=menuitem]', 'Ben');
    await until(A, 'Ich folge jetzt als Publikum', (c) => c.app.session.presentation?.by === 'Ben' && document.body.classList.contains('audience') && document.getElementById('present-bar').classList.contains('hidden'));
    await B.bringToFront();
    await until(B, 'Ben führt', () => !document.body.classList.contains('audience') && !document.getElementById('present-bar').classList.contains('hidden'));
    await B.keyboard.press('ArrowRight');
    await A.bringToFront();
    await until(A, 'Das Publikum folgt der neuen Person', (c) => c.app.session.presentation?.slide.id === 'f2');
    await B.bringToFront();
    await B.keyboard.press('Escape');
    await until(B, 'Ben beendet', (c) => !c.app.session.presentation);
    await A.bringToFront();
    await until(A, 'Für alle beendet', (c) => !c.app.session.presentation && !document.body.classList.contains('presenting'));

    console.log('--- Inkognito-Modus');
    await moderate(A, 'Inkognito-Modus');
    await A.waitForSelector('.incognito-info .btn.primary');
    await click(A, '.incognito-info .btn.primary');
    await until(A, 'Niemand mehr zu sehen, Leiste da', (c) => c.app.peers.size === 0 && c.app.sync.incognito && !document.getElementById('incognito-banner').classList.contains('hidden'));
    await B.bringToFront();
    await until(B, 'auch bei Ben, ohne Knopf zum Beenden', (c) => c.app.peers.size === 0 && !document.getElementById('incognito-banner').textContent.includes('Beenden'));
    await core(B, (c) => c.act(() => c.setEl(c.makeElement('sticky', 200, 500, { id: 'geheim', text: 'von wem?' }))));
    await until(B, 'Der eigene Browser erfährt das Kennzeichen', (c) => c.getEl('geheim')?.anon === true);
    await A.bringToFront();
    await until(A, 'Die Notiz kommt ohne Namen an', (c) => c.getEl('geheim')?.anon === true && !c.getEl('geheim').author);
    await load(B);
    await until(B, 'Nach dem Neuladen weiter niemand zu sehen', (c) => c.app.sync.incognito && c.app.peers.size === 0);
    const log = (await api(A, 'GET', `/api/boards/${id}/activity`)).body.items.find((e) => e.elementId === 'geheim');
    ok(log && !log.userId && log.user === 'Anonym', 'Die Aktivität nennt niemanden', log);
    ok((await api(B, 'POST', `/api/boards/${id}/chat`, { text: 'hallo' })).status === 403, 'Chat gesperrt');
    await A.bringToFront();
    const ends = await core(A, (c) => c.app.session.incognito.endsAt);
    await B.bringToFront();
    await click(B, '#incognito-banner [data-key=extend]');
    await A.bringToFront();
    await until(A, 'Ben verlängert, ohne genannt zu werden', (c, was) => c.app.session.incognito.endsAt === was + 30 * 60000 && !/\bBen\b/.test(document.getElementById('incognito-banner').textContent), ends);
    await click(A, '#incognito-banner [data-key=end]');
    await until(A, 'Danach bleibt der eigene Zeiger verborgen, der Hinweis steht da', (c) => c.app.sync.quiet && !document.getElementById('incognito-banner').classList.contains('hidden'));
    await until(A, 'Beendet: Ben ist wieder zu sehen', (c) => !c.app.sync.incognito && [...c.app.peers.values()].some((p) => p.name === 'Ben'));
    ok(await core(A, (c) => c.getEl('geheim').anon === true), 'Die Notiz bleibt anonym');

    console.log('--- Inkognito-Modus endet mitten in der Arbeit');
    await core(A, (c) => c.act(() => c.setEl(c.makeElement('sticky', 500, 500, { id: 'benannt', text: 'steht mit Namen da' }))));
    await B.bringToFront();
    await until(B, 'Notiz mit Namen ist da', (c) => c.getEl('benannt') && !c.getEl('benannt').anon);
    await core(A, (c) => c.app.sync.op({ op: 'incognito', active: true, minutes: 60 }));
    await until(B, 'Wieder eingeschaltet', (c) => c.app.sync.incognito);
    await core(B, (c) => c.act(() => c.setEl(c.makeElement('sticky', 200, 700, { id: 'getippt', text: '' }))));
    await until(B, 'Eigene Notiz ohne Namen', (c) => c.getEl('getippt')?.anon === true);
    // Bens Änderungen kommen erst nach dem Ende an: Löschen einer Notiz mit Namen, ein Kommentar und Getipptes
    await core(B, (c) => {
      const real = window.fetch, held = new Promise((r) => (window.letGo = r));
      window.fetch = async (url, o) => {
        if (String(url).endsWith('/ops')) await held;
        return real(url, o);
      };
      c.deleteEls(['benannt']);
      c.app.sync.op({ op: 'comment', action: 'add', id: 'spaeter', x: 700, y: 700, text: 'bleibt erhalten' });
      c.setSelection(['getippt']);
      c.startEdit('getippt');
    });
    await B.keyboard.type('Hallo');
    await core(A, (c) => c.app.sync.op({ op: 'incognito', active: false }));
    await until(B, 'Das Ende schließt die Eingabe und sagt es', (c) => !c.app.sync.incognito && !c.app.editing && /fertiggestellt/.test(document.body.textContent));
    await core(B, (c) => c.setSelection(['getippt']));
    for (const key of ['r', 'n', 'Backspace', 'Delete', 'Enter']) await B.keyboard.press(key);
    const after = await core(B, (c) => ({ tool: c.app.tool, editing: !!c.app.editing, there: !!c.getEl('getippt'), text: c.getEl('getippt')?.text }));
    ok(after.tool === 'select' && !after.editing && after.there && after.text === 'Hallo', 'Weitergetipptes löst nichts aus und löscht nichts', after);
    await core(B, () => window.letGo());
    await until(B, 'Zum Löschen mit Namen kommt eine Rückfrage', () => !!document.querySelector('#incognito-banner [data-key=drop]'));
    await until(A, 'Alles andere kam an, das Getippte ohne Namen', (c) => c.getEl('getippt')?.text === 'Hallo' && c.getEl('getippt').anon === true);
    ok(await core(A, (c) => !!c.getEl('benannt')), 'Bis zur Antwort ist nichts gelöscht');
    await click(B, '#incognito-banner [data-key=drop]');
    await until(B, 'Verworfen: Die Notiz ist wieder da', (c) => !!c.getEl('benannt') && !c.app.sync.asks);
    await until(A, 'Der Kommentar blieb und kam an', (c) => !!c.getEl('spaeter'));
    await wait(2500); // Die Tastenpause ist vorbei
    await core(B, (c) => c.setSelection(['getippt']));
    await B.keyboard.press('Delete');
    await until(B, 'Gegenprobe: Danach löscht Entf wieder', (c) => !c.getEl('getippt'));
    await A.bringToFront();
  }
  ok(!errs.length, 'keine Seitenfehler', errs);
  await b.close();
  process.exit(f ? 1 : 0);
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
