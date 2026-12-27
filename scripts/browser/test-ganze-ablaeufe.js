// Ganze Abläufe: Schätzrunde mit Doppelklick, Besprechung schließen und fortsetzen, Bewertung in der Zusammenfassung, übernommene Maßnahmen,
// Anordnen mit Rahmen und Gruppen, Folienfolge beim Einfügen, Team-Dialog nach einer Einladung
const { launch, login, BASE, TMP } = require('./lib');
let f = 0;
const ok = (c, m, x) => {
  console.log((c ? 'ok  ' : 'FAIL') + ' ' + m + (c || x === undefined ? '' : ' → ' + JSON.stringify(x)?.slice(0, 400)));
  if (!c) f++;
};
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const api = (p, m, u, b) => p.evaluate(async (m, u, b) => {
  const r = await fetch(u, { method: m, headers: { 'Content-Type': 'application/json', 'X-Vibeboard': '1' }, body: b ? JSON.stringify(b) : undefined });
  return { status: r.status, body: await r.json().catch(() => null) };
}, m, u, b);
// core.js gibt es nur auf dem Board
const core = (p, fn, ...a) => p.evaluate(`(location.pathname.startsWith('/board/') ? import('/js/core.js') : Promise.resolve(null)).then((c) => (${fn.toString()})(c, ...${JSON.stringify(a)}))`);
const until = async (p, m, fn, ...a) => {
  let last;
  for (const end = Date.now() + 10000; Date.now() < end; await wait(80)) if ((last = await core(p, fn, ...a))) return ok(true, m);
  ok(false, m, last);
};
const all = (p) => core(p, (c) => JSON.parse(JSON.stringify([...c.app.els.values()])));
const get = async (p, id) => (await all(p)).find((e) => e.id === id);
const mid = (p, sel) => p.evaluate((sel) => {
  const r = document.querySelector(sel).getBoundingClientRect();
  return [r.x + r.width / 2, r.y + r.height / 2];
}, sel);
// Knopf im obersten Dialog
const answer = (p, label) => p.evaluate((label) => [...[...document.querySelectorAll('.modal-back')].pop().querySelectorAll('button')].find((x) => x.textContent === label).click(), label);
// „Automatisch anordnen“ aus dem Kontextmenü
const arrange = async (p, ids, label) => {
  await core(p, (c, ids) => {
    c.setSelection(ids);
    const items = [];
    c.app.emit('ctxItems', items, c.selectedEls(), { locked: false, one: ids.length === 1 ? c.getEl(ids[0]) : null });
    items.find((i) => i.label.startsWith('Automatisch anordnen')).onClick(document.body);
  }, ids);
  await until(p, `Menü „${label}“`, (c, label) => [...document.querySelectorAll('.menu button')].some((x) => x.textContent.includes(label)), label);
  await p.evaluate((label) => [...document.querySelectorAll('.menu button')].find((x) => x.textContent.includes(label)).click(), label);
  await wait(200);
  return Object.fromEntries((await all(p)).map((e) => [e.id, e]));
};
const asked = (title) => [`Rückfrage „${title}“`, (c, title) => [...document.querySelectorAll('.modal-back')].pop()?.textContent.includes(title), title];

(async () => {
  const b = await launch();
  const errs = [];
  const person = async (mail, pw) => {
    const p = await (await b.createBrowserContext()).newPage();
    p.on('pageerror', (e) => errs.push(`${mail} ${e.message}`));
    await login(p, mail, pw);
    return p;
  };
  const A = await person('anna@example.org', 'Gewitter-Laterne-83');
  const box = (id, x, y, w, h, o = {}) => ({ id, type: 'shape', shape: 'rect', x, y, w, h, fill: '#ffffff', stroke: '#1a1a1a', strokeWidth: 2, text: id, fontSize: 16, z: 2, ...o });
  const line = (from, to) => ({ id: `${from}-${to}`, type: 'connector', from: { id: from }, to: { id: to }, z: 5 });
  const card = (id, y) => ({ id, type: 'card', x: 0, y, w: 240, h: 120, title: id, z: 3 });
  const id = (await api(A, 'POST', '/api/boards', { name: 'Abläufe', elements: [
    card('k3', 400), card('k1', 0), card('k2', 200), { ...card('m1', 600), action: true, status: 'Offen' },
    { id: 't1', type: 'frame', kind: 'topic', x: 2000, y: 0, w: 300, h: 200, title: 'Erstes', z: 1 }, { id: 't2', type: 'frame', kind: 'topic', x: 2400, y: 0, w: 300, h: 200, title: 'Zweites', z: 1 },
    box('E', 1000, 1000, 510, 154, { z: 1 }), box('L', 1600, 1000, 510, 154, { z: 1 }), box('e1', 1040, 1050, 160, 54), box('e2', 1310, 1050, 160, 54), box('l1', 1640, 1050, 160, 54), box('l2', 1910, 1050, 160, 54, { groupId: 'g' }),
    box('schild', 1920, 1060, 40, 20, { groupId: 'g', z: 4 }), line('e1', 'e2'), line('e2', 'l1'), line('l1', 'l2'),
    { id: 'f2', type: 'frame', x: 3000, y: 0, w: 200, h: 150, title: 'B', order: 2, z: 1 }, { id: 'f1', type: 'frame', x: 3300, y: 0, w: 200, h: 150, title: 'A', order: 1, z: 1 },
  ] })).body.id;
  const open = async (p, board) => {
    await p.goto(`${BASE}/board/${board}`, { waitUntil: 'load' });
    await until(p, 'Board offen', (c) => c.app.loaded && c.app.sync?.connected);
  };
  await open(A, id);
  const op = (p, ...ops) => core(p, (c, ops) => ops.forEach((o) => c.app.sync.op(o)), ops);
  const press = (p, sel) => p.evaluate((sel) => document.querySelector(sel).click(), sel);

  console.log('=== Schätzrunde');
  await core(A, (c) => c.app.emit('startEstimation', ['k3', 'k1', 'k2']));
  await until(A, 'Auswahl in Leserichtung', () => [...document.querySelectorAll('.est-queue li')].map((x) => x.textContent).join() === 'k1,k2,k3');
  await press(A, '.modal button[type=submit]');
  await until(A, 'Runde läuft', (c) => c.app.session.estimation?.elId === 'k1' && document.querySelector('#estimation [data-focus=next]'));
  await wait(300);
  await A.mouse.click(...(await mid(A, '#estimation [data-focus=next]')), { count: 2 });
  await until(A, 'Nächste Karte', (c) => c.app.session.estimation.elId === 'k2');
  await wait(500);
  ok(await core(A, (c) => c.app.session.estimation.elId === 'k2'), 'Ein Doppelklick überspringt keine Karte');
  await op(A, { op: 'estimation', action: 'close' });

  console.log('=== Besprechung und Abschluss');
  await op(A, { op: 'retro', action: 'start', steps: ['discuss', 'close'], opts: { discussMin: 0 } }, { op: 'discussion', action: 'start', byVotes: true, minutes: 0 });
  await until(A, 'Besprechung läuft', () => document.querySelector('#discussion-panel:not(.hidden) [data-focus=next]'));
  await press(A, '#discussion-panel [data-focus=next]');
  await until(A, 'Zweites Thema', (c) => c.app.session.discussion.index === 1);
  await press(A, '#discussion-panel [data-focus=close]');
  await until(A, 'Knopf zum Fortsetzen', () => document.querySelector('#retro-bar [data-focus=talk]')?.textContent === 'Besprechung fortsetzen');
  await press(A, '#retro-bar [data-focus=talk]');
  await until(A, 'weiter beim zweiten Thema, das erste abgehakt', (c) => c.app.session.discussion?.index === 1 && c.app.session.discussion.done.length === 1 && !document.querySelector('#retro-bar [data-focus=talk]'));
  await press(A, '#retro-bar [data-focus=next]');
  await until(A, 'Bewertung läuft', (c) => c.app.session.poll?.kind === 'roti' && !c.app.session.discussion);
  await op(A, { op: 'pollVote', value: '4' });
  await until(A, 'eine Stimme', (c) => c.app.session.poll.participants === 1);
  await press(A, '#retro-bar [data-focus=summary]');
  await until(A, 'Die Zusammenfassung nennt die offene Bewertung', () => document.querySelector('#summary-poll button') && !document.querySelector('.summary-text').value.includes('ROTI'));
  await press(A, '#summary-poll button');
  await until(A, 'Aufgelöst steht sie darin', () => document.querySelectorAll('.summary-text').length === 1 && document.querySelector('.summary-text').value.includes('ROTI') && !document.querySelector('#summary-poll'));
  await A.keyboard.press('Escape');
  await op(A, { op: 'retro', action: 'stop' }, { op: 'poll', action: 'clear' });

  console.log('=== Anordnen');
  const before = await all(A);
  const els = await arrange(A, ['E', 'L', 'e1', 'e2', 'l1', 'l2', 'schild'], 'Von oben nach unten'), was = Object.fromEntries(before.map((e) => [e.id, e]));
  const holds = (a, b) => a.x <= b.x && a.y <= b.y && a.x + a.w >= b.x + b.w && a.y + a.h >= b.y + b.h;
  ok(els.e2.y > els.e1.y && els.l1.y > els.e2.y, 'von oben nach unten', [els.e1, els.e2, els.l1]);
  ok(holds(els.E, els.e1) && holds(els.E, els.e2) && holds(els.L, els.l1) && holds(els.L, els.l2), 'Jeder Bereich behält seinen Inhalt', [els.E, els.L]);
  ok(els.schild.x - els.l2.x === was.schild.x - was.l2.x && els.schild.y - els.l2.y === was.schild.y - was.l2.y, 'Die Gruppe bleibt zusammen');

  // Rahmen, der nur über eine Linie dazukommt; Frame in einer Gruppe, sein Inhalt mitgewählt; Linie der Gruppe mit freiem Ende; Fläche um alles
  const more = (await api(A, 'POST', '/api/boards', { name: 'Anordnen', elements: [
    box('x', 0, 600, 160, 54), box('R', 40, 0, 400, 200, { z: 1 }), box('r1', 80, 60, 160, 54), line('x', 'R'),
    { id: 'gf', type: 'frame', x: 2000, y: 0, w: 400, h: 300, title: 'G', z: 1, groupId: 'g' }, box('gs', 2500, 0, 100, 60, { groupId: 'g' }), box('kind', 2100, 100, 160, 54), box('n', 2000, 800, 160, 54),
    { ...line('n', 'gs') }, { id: 'frei', type: 'connector', from: { id: 'gs' }, to: { x: 2700, y: 200 }, groupId: 'g', z: 5 },
    box('P', 5000, 0, 900, 600, { z: 1 }), box('p1', 5050, 60, 160, 54), box('p2', 5060, 200, 160, 54), box('p3', 5070, 400, 160, 54), line('p1', 'p2'), line('p1', 'p3'),
  ] })).body.id;
  await open(A, more);
  const start = Object.fromEntries((await all(A)).map((e) => [e.id, e])), moved = (now, k) => [Math.round((now[k].x ?? now[k].to.x) - (start[k].x ?? start[k].to.x)), Math.round((now[k].y ?? now[k].to.y) - (start[k].y ?? start[k].to.y))].join();
  let now = await arrange(A, ['x'], 'Von links nach rechts');
  ok(holds(now.R, now.r1) && moved(now, 'R') !== '0,0' && moved(now, 'R') === moved(now, 'r1'), 'Ein verbundener Bereich nimmt seinen Inhalt mit', [now.R, now.r1]);
  now = await arrange(A, ['gf', 'gs', 'kind', 'n'], 'Von links nach rechts');
  ok(moved(now, 'gf') !== '0,0' && ['gs', 'kind', 'frei'].every((k) => moved(now, k) === moved(now, 'gf')), 'Gruppe mit Frame: Inhalt und freies Linienende wandern genau einmal mit', ['gf', 'gs', 'kind', 'frei'].map((k) => moved(now, k)));
  now = await arrange(A, ['p1'], 'Als Mindmap');
  ok(holds(now.P, now.p2) && holds(now.P, now.p3) && now.p2.x > now.p1.x + 160 && now.p3.x > now.p1.x + 160, 'Mindmap auf einer Fläche', [now.P, now.p1, now.p2, now.p3]);
  await A.goto(BASE + '/', { waitUntil: 'load' });
  await api(A, 'DELETE', `/api/boards/${more}`);

  console.log('=== Folien');
  const other = (await api(A, 'POST', '/api/boards', { name: 'Ziel', elements: [{ id: 'z', type: 'frame', x: 0, y: 0, w: 200, h: 150, title: 'Z', order: 1, z: 1 }] })).body.id;
  const slides = before.filter((e) => ['f1', 'f2'].includes(e.id));
  await open(A, other);
  const titles = (c) => c.frames().map((f) => f.title).join('');
  await core(A, (c, list) => c.pasteElements(list, { x: 2000, y: 0 }), slides);
  ok((await core(A, titles)) === 'ZAB', 'Eingefügt: hinter den vorhandenen, in ihrer Folge', await core(A, titles));
  await core(A, async (c, list) => (await import('/js/ui.js')).placeElements(list), slides.map((f) => ({ ...f, title: f.title.toLowerCase() })));
  ok((await core(A, titles)) === 'ZABab', 'Eigene Vorlage: ebenso', await core(A, titles));

  // Zwischenablage aus einer anderen Installation: Die Nummer der Person gehört hier jemand anderem
  const paste = (origin) => core(A, async (c, origin) => {
    const el = c.makeElement('card', 0, 0, { title: 'Von ' + origin, assignee: 'Kim', assigneeId: String(c.app.me.id), coAssignees: [{ id: String(c.app.me.id), name: 'Lou' }] });
    const dt = new DataTransfer();
    dt.setData('text/plain', 'vibeboard-clipboard:' + JSON.stringify({ from: 'anderes', origin: origin || location.origin, els: [el] }));
    document.dispatchEvent(new ClipboardEvent('paste', { clipboardData: dt, bubbles: true, cancelable: true }));
    const got = [...c.app.els.values()].find((e) => e.title === 'Von ' + origin);
    return got && [got.assignee, !!got.assigneeId, got.coAssignees[0].name, !!got.coAssignees[0].id].join();
  }, origin);
  const pasted = [await paste('https://woanders.example'), await paste('')];
  ok(pasted.join(' ') === 'Kim,false,Lou,false Kim,true,Lou,true', 'Einfügen aus einer anderen Installation: ohne Nummer, mit Namen', pasted);

  console.log('=== Maßnahmen der letzten Retro');
  const next = (await api(A, 'POST', `/api/boards/${id}/next-retro`, { name: 'Nächste' })).body.id;
  await open(A, next);
  await core(A, async () => (await import('/js/ui.js')).showSidePanel('actions'));
  const take = () => [...document.querySelectorAll('.prev-actions button')].find((x) => x.textContent === 'In diese Retro übernehmen');
  await until(A, 'Offene Maßnahme', take);
  await A.evaluate(`(${take})().click()`);
  await until(A, 'Übernommen, kein zweites Mal angeboten', `(c) => [...c.app.els.values()].some((e) => e.fromAction === 'm1') && document.querySelector('.prev-actions')?.textContent.includes('Übernommen') && !(${take})()`);
  await core(A, async () => (await import('/js/retro.js')).openSummary());
  await until(A, 'In der Zusammenfassung übernommen, nicht erledigt', () => /- \[ \] m1.*\(übernommen\)/.test(document.querySelector('.summary-text')?.value));
  await A.keyboard.press('Escape');
  await core(A, (c) => c.undo());
  await until(A, 'Nach dem Rückgängigmachen lässt sie sich wieder übernehmen', take);

  console.log('=== Team');
  const team = (await api(A, 'POST', '/api/teams', { name: 'Ablauf ' + Date.now() })).body.id;
  // Einladungslinks sind ab Werk aus
  const admin = await person('admin@test.example', 'Rotkehlchen-Wolke-47');
  const teamLinks = async (on) => ok((await api(admin, 'PUT', '/api/admin/settings', { collab: { teamLinks: on } })).status === 200, `Einladungslinks ${on ? 'ein' : 'aus'}`);
  await teamLinks(true);
  await A.bringToFront();
  await A.goto(BASE + '/', { waitUntil: 'load' });
  await until(A, 'Team in der Seitenleiste', (c, team) => document.querySelector(`[data-focus="nav:team:${team}"]`), team);
  await press(A, `[data-focus="nav:team:${team}"]`);
  await until(A, 'Teamansicht', () => document.querySelector('[data-focus=team-members]'));
  await press(A, '[data-focus=team-members]');
  await A.waitForSelector('.modal form.invite select');
  await A.waitForSelector('.team-links form button');
  await press(A, '.team-links form button');
  await until(A, 'Einladungslink', () => document.querySelector('.team-link-url')?.value.includes('/'));
  const link = await A.evaluate(() => document.querySelector('.team-link-url').value);
  await A.select('.modal form.invite select', 'external');
  await A.type('.modal form.invite input[type=email]', 'ben@example.org');
  await press(A, '.modal form.invite button[type=submit]');
  await until(A, 'Einladung verschickt', () => document.querySelector('.modal')?.textContent.includes('Offene Einladungen (1)'));
  ok(await A.evaluate(() => document.querySelector('.modal form.invite select').value === 'external' && !document.querySelector('.modal form.invite input[type=email]').value), 'Die gewählte Rolle bleibt, die Adresse ist leer');
  ok(await A.evaluate((link) => document.querySelector('.team-link-url')?.value === link, link), 'Der Einladungslink bleibt stehen');
  await api(A, 'DELETE', `/api/teams/${team}`);
  await teamLinks(false);

  ok(!errs.length, 'Keine Seitenfehler', errs);
  await b.close();
  console.log(f ? `FAIL ${f}` : 'Alles in Ordnung');
  process.exit(f ? 1 : 0);
})().catch((e) => {
  console.error('ABBRUCH', e);
  process.exit(1);
});
