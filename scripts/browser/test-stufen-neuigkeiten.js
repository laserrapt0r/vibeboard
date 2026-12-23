// Vertraulichkeitsstufen, Neuigkeiten eines Boards, externe Teammitglieder und Aktivitätsfeed: Bedienung mit zwei Personen
const { launch, BASE } = require('./lib');
let f = 0;
const ok = (c, m, x) => {
  console.log((c ? 'ok  ' : 'FAIL') + ' ' + m + (c || x === undefined ? '' : ' → ' + JSON.stringify(x).slice(0, 260)));
  if (!c) f++;
};
const api = (p, m, u, b) => p.evaluate(async (m, u, b) => {
  const r = await fetch(u, { method: m, headers: { 'Content-Type': 'application/json', 'X-Vibeboard': '1' }, body: b ? JSON.stringify(b) : undefined });
  return { status: r.status, body: await r.json().catch(() => null) };
}, m, u, b);
const login = async (p, e, pw) => {
  await p.goto(BASE + '/login', { waitUntil: 'networkidle0' });
  const r = await api(p, 'POST', '/api/auth/login', { login: e, password: pw });
  if (r.status >= 300) throw new Error('login ' + e);
};
const until = async (p, m, fn, ...a) => {
  const end = Date.now() + 30000;
  let v;
  do {
    v = await p.evaluate(fn, ...a).catch((e) => ({ fehler: e.message }));
    if (v === true) return ok(true, m);
    await new Promise((r) => setTimeout(r, 150));
  } while (Date.now() < end);
  ok(false, m, v);
};
const click = (p, sel, text = '') => p.evaluate((sel, text) => {
  const n = [...document.querySelectorAll(sel)].filter((x) => x.textContent.includes(text)).pop();
  if (!n) throw new Error('fehlt: ' + sel + ' ' + text);
  n.click();
}, sel, text);
const choose = (p, sel, text) => p.evaluate((sel, text) => {
  const s = [...document.querySelectorAll(sel)].pop();
  s.value = [...s.options].find((o) => o.textContent === text).value;
  s.dispatchEvent(new Event('change', { bubbles: true }));
}, sel, text);
const ADMIN = ['admin@test.example', 'Rotkehlchen-Wolke-47'], BEN = ['ben@example.org', 'Gewitter-Laterne-83'];

(async () => {
  const b = await launch();
  const errs = [];
  const A = await b.newPage();
  await login(A, ...ADMIN);
  const B = await (await b.createBrowserContext()).newPage();
  await login(B, ...BEN);
  A.on('pageerror', (e) => errs.push('A ' + e.message));
  B.on('pageerror', (e) => errs.push('B ' + e.message));
  const ben = (await api(B, 'GET', '/api/auth/me')).body.user.id;
  const id = (await api(A, 'POST', '/api/boards', { name: 'Strategie', elements: [] })).body.id;
  await api(A, 'POST', `/api/boards/${id}/members`, { email: BEN[0], role: 'editor', notify: false });
  await api(A, 'PATCH', `/api/boards/${id}`, { linkAccess: 'view' });

  /* ---- Stufen in der Administration ---- */
  await A.goto(BASE + '/admin#classes', { waitUntil: 'load' });
  await until(A, 'Administration bietet Stufen an', () => !!document.querySelector('#class-new'));
  for (const [name, rules] of [['Intern', []], ['Streng', ['noLinks', 'noGuests', 'noCopy']]]) {
    await click(A, '#class-new');
    await until(A, `Dialog für „${name}“`, () => !!document.querySelector('.class-form'));
    await A.evaluate((name, rules) => {
      const form = document.querySelector('.class-form');
      form.querySelector('input[type=text]').value = name;
      for (const r of rules) form.querySelector(`[data-rule=${r}]`).checked = true;
      form.requestSubmit();
    }, name, rules);
    await until(A, `„${name}“ steht in der Liste`, (name) => [...document.querySelectorAll('[data-class-row] .class-tag')].some((x) => x.textContent === name), name);
  }

  /* ---- Einstufen im Teilen-Dialog ---- */
  await A.goto(`${BASE}/board/${id}#share`, { waitUntil: 'load' });
  await until(A, 'Teilen-Dialog zeigt die Auswahl', () => !!document.querySelector('#class-share select'));
  await choose(A, '#class-share select', 'Streng');
  await until(A, 'Rückfrage nennt die Grenzen', () => [...document.querySelectorAll('.modal')].pop().textContent.includes('Keine Link-Freigaben'));
  await click(A, '.modal .btn', 'Ändern');
  await until(A, 'Grenzen stehen im Dialog', () => document.querySelectorAll('.class-rules li').length === 3);
  await until(A, 'gesperrte Wege stehen nicht zur Wahl', () => document.querySelectorAll('.share-rights select option').length === 1 && ![...document.querySelectorAll('.modal option')].some((o) => o.value === 'edit'));
  await until(A, 'Marke im Kopf des Boards', () => document.querySelector('#top-class')?.textContent === 'Streng');
  ok((await api(A, 'GET', `/api/boards/${id}/members`)).body.linkAccess === 'private', 'Link-Freigabe ist beendet');
  // Eine höhere Stufe, die weniger verbietet, fällt in der Administration auf
  const loose = (await api(A, 'POST', '/api/admin/board-classes', { name: 'Locker', color: '#2f9e44' })).body.id;
  await A.goto(BASE + '/admin#classes', { waitUntil: 'load' });
  await until(A, 'Warnung vor einer höheren Stufe mit weniger Grenzen', () => document.querySelector('.class-odd')?.textContent.includes('Locker') === true);
  await api(A, 'DELETE', `/api/admin/board-classes/${loose}`);

  /* ---- Übersicht: Marke und Filter ---- */
  await B.evaluate(() => localStorage.setItem('vibeboard.dashView', JSON.stringify({ kind: 'all' })));
  await B.goto(BASE + '/', { waitUntil: 'load' });
  await until(B, 'Karte trägt die Stufe', () => [...document.querySelectorAll('#dash-boards .board-card')].find((x) => x.textContent.includes('Strategie'))?.querySelector('.class-tag')?.textContent === 'Streng');
  await choose(B, '#dash-class', 'Intern');
  await until(B, 'Filter blendet andere Stufen aus', () => !document.querySelector('#dash-boards .class-tag'));
  await choose(B, '#dash-class', 'Streng');
  await until(B, 'Filter zeigt die Stufe', () => [...document.querySelectorAll('#dash-boards .board-card')].length > 0 && [...document.querySelectorAll('#dash-boards .board-card')].every((x) => x.querySelector('.class-tag')?.textContent === 'Streng'));

  /* ---- Neuigkeiten ---- */
  await B.goto(`${BASE}/board/${id}#news`, { waitUntil: 'load' });
  await until(B, 'Direktlink öffnet die Neuigkeiten', () => document.querySelector('.news-list')?.textContent.includes('Board angelegt'));
  await B.click('.news-follow input');
  await until(B, 'abonniert', async (id) => (await (await fetch(`/api/boards/${id}/follow`)).json()).follow === true, id);
  ok(await B.evaluate(() => !document.querySelector('.news-print')), 'ohne Kopierrecht kein Druck');
  await A.goto(`${BASE}/board/${id}#news`, { waitUntil: 'load' });
  await until(A, 'Besitzer kann schreiben und drucken', () => !!document.querySelector('#news-text') && !!document.querySelector('.news-print'));
  await A.type('#news-text', 'Der Entwurf <b>steht</b>');
  await click(A, '.news-form button', 'Veröffentlichen');
  await until(A, 'Meldung steht in der Zeitleiste', () => document.querySelector('.news-item.own .news-text')?.textContent === 'Der Entwurf <b>steht</b>');
  await until(B, 'erscheint bei der anderen Person sofort', () => document.querySelector('.news-item.own .news-text')?.textContent === 'Der Entwurf <b>steht</b>');
  await until(B, 'Glocke zählt die Meldung', () => [...document.querySelectorAll('.bell-badge')].some((x) => !x.classList.contains('hidden')));
  const printed = await A.evaluate(async () => {
    const open = window.open;
    let html = '', calls = 0;
    window.open = () => ({ document: { write: (t) => (html += t), close() {} }, print: () => calls++ });
    document.querySelector('.news-print').click();
    await new Promise((r) => { const t = setInterval(() => calls && (clearInterval(t), r()), 50); });
    window.open = open;
    return html;
  });
  ok(printed.includes('Der Entwurf &lt;b&gt;steht&lt;/b&gt;') && !printed.includes('<b>steht'), 'Druckfassung enthält die Meldung als Text', printed.slice(0, 200));
  await click(A, '.news-item.own .btn', 'Löschen');
  await until(A, 'Rückfrage beim Löschen', () => !!document.querySelector('.modal .btn.danger'));
  await click(A, '.modal .btn.danger', 'Löschen');
  await until(B, 'gelöschte Meldung verschwindet', () => !!document.querySelector('.news-list') && !document.querySelector('.news-item.own'));

  /* ---- Externes Teammitglied ---- */
  const team = (await api(A, 'POST', '/api/teams', { name: 'Werkstatt' })).body.id;
  await api(A, 'POST', `/api/teams/${team}/invitations`, { email: BEN[0], role: 'external' });
  await B.evaluate(() => localStorage.setItem('vibeboard.dashView', JSON.stringify({ kind: 'start' })));
  await B.goto(BASE + '/', { waitUntil: 'load' });
  await until(B, 'Einladung nennt die Rolle', () => document.querySelector('.invite-card .invite-text')?.textContent.includes('Extern') === true);
  await click(B, '.invite-card .btn', 'Annehmen');
  await until(B, 'Teamansicht ohne Ordner anlegen', () => document.querySelector('#dash-title')?.textContent.includes('Werkstatt') && document.querySelectorAll('#dash-view-actions button').length === 1);
  await A.evaluate((id) => localStorage.setItem('vibeboard.dashView', JSON.stringify({ kind: 'team', id })), team);
  await A.goto(BASE + '/', { waitUntil: 'load' });
  await until(A, 'Team-Ansicht zeigt ihre Schaltflächen', () => document.querySelectorAll('#dash-view-actions button').length > 1);
  await click(A, '#dash-view-actions button', 'Mitglieder');
  await until(A, 'Rolle „Extern“ ist gewählt', () => [...document.querySelectorAll('.modal .member select')].some((s) => s.value === 'external'));

  /* ---- Aktivitätsfeed ---- */
  ok(await A.evaluate(() => document.querySelector('#dash-feed').classList.contains('hidden')), 'Feed ist von Haus aus aus');
  await api(A, 'PUT', '/api/admin/settings', { collab: { activityFeed: true, feedNames: true } });
  await api(A, 'POST', `/api/boards/${id}/news`, { text: 'Für den Feed' });
  await B.goto(`${BASE}/board/${id}`, { waitUntil: 'load' });
  await until(B, 'Ben ist im Board', () => document.querySelector('#stage')?.getAttribute('aria-busy') !== 'true');
  await A.evaluate(() => localStorage.setItem('vibeboard.dashView', JSON.stringify({ kind: 'start' })));
  await A.goto(BASE + '/', { waitUntil: 'load' });
  await until(A, 'Feed zeigt Statusmeldung und laufende Sitzung', () => {
    const t = document.querySelector('#dash-feed:not(.hidden)')?.textContent || '';
    return (t.includes('Für den Feed') && t.includes('Gerade dabei: Ben')) || t;
  });
  await api(B, 'PATCH', '/api/auth/me', { feedPresence: false });
  ok(!(await api(A, 'GET', '/api/feed')).body.live.length, 'wer sich herausnimmt, zählt nicht mehr mit');

  ok(!errs.length, 'keine Fehler im Browser', errs);
  // Aufräumen: Andere Tests laufen auf derselben Datenbank
  await api(B, 'PATCH', '/api/auth/me', { feedPresence: true });
  await api(A, 'PUT', '/api/admin/settings', { collab: { activityFeed: false, feedNames: false } });
  for (const k of (await api(A, 'GET', '/api/admin/board-classes')).body.classes) await api(A, 'DELETE', `/api/admin/board-classes/${k.id}?replace=none`);
  await api(A, 'DELETE', `/api/teams/${team}`);
  await api(A, 'DELETE', `/api/boards/${id}`);
  if (!ben) throw new Error('Ben fehlt');
  await b.close();
  console.log(f ? `FAIL ${f}` : 'alles bestanden');
  process.exit(f ? 1 : 0);
})().catch((e) => {
  console.log('ABBRUCH ' + (e.stack || e));
  process.exit(1);
});
