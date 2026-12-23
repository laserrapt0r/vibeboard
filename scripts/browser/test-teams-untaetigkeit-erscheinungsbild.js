// Team per Einladungslink und Domain, eigenes Erscheinungsbild und Abmeldung nach Untätigkeit: zwei Personen, Live-Stream und Rückfall-Transport
const { Client } = require('pg');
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
const signIn = (p, e, pw) => api(p, 'POST', '/api/auth/login', { login: e, password: pw });
const login = async (p, e, pw) => {
  await p.goto(BASE + '/login', { waitUntil: 'networkidle0' });
  const r = await signIn(p, e, pw);
  if (r.status >= 300) throw new Error('login ' + e);
};
const until = async (p, m, fn, ...a) => {
  const end = Date.now() + 30000;
  let v;
  do {
    v = await p.evaluate(fn, ...a).catch((e) => ({ fehler: e.message }));
    if (v === true) return ok(true, m);
    await wait(150);
  } while (Date.now() < end);
  ok(false, m, v);
};
const click = (p, sel, text = '') => p.evaluate((sel, text) => {
  const n = [...document.querySelectorAll(sel)].filter((x) => x.textContent.includes(text)).pop();
  if (!n) throw new Error('fehlt: ' + sel + ' ' + text);
  n.click();
}, sel, text);
const core = (p, fn, ...a) => p.evaluate(`import('/js/core.js').then((c) => (${fn.toString()})(c, ...${JSON.stringify(a)}))`);
const ADMIN = ['admin@test.example', 'Rotkehlchen-Wolke-47'], BEN = ['ben@example.org', 'Gewitter-Laterne-83'], CLEO = ['cleo@example.org', 'Gewitter-Laterne-83'];
// PNG, 10 × 10
const PNG = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAoAAAAKCAYAAACNMs+9AAAAFUlEQVR42mNk+M9Qz0AEYBxVSFIhAJbzBA3rQ8u4AAAAAElFTkSuQmCC';

(async () => {
  const db = new Client({ connectionString: process.env.DATABASE_URL });
  await db.connect();
  const b = await launch();
  const errs = [];
  const A = await b.newPage();
  await login(A, ...ADMIN);
  const other = await b.createBrowserContext();
  const B = await other.newPage();
  await login(B, ...BEN);
  A.on('pageerror', (e) => errs.push('A ' + e.message));
  B.on('pageerror', (e) => errs.push('B ' + e.message));
  const ben = (await api(B, 'GET', '/api/auth/me')).body.user.id;
  const settings = (s) => api(A, 'PUT', '/api/admin/settings', s);

  /* ---- Einladungslink ---- */
  await settings({ collab: { teamLinks: true } });
  const team = (await api(A, 'POST', '/api/teams', { name: 'Werkstatt' })).body.id;
  await A.evaluate((id) => localStorage.setItem('vibeboard.dashView', JSON.stringify({ kind: 'team', id })), team);
  await A.goto(BASE + '/', { waitUntil: 'load' });
  await until(A, 'Team-Ansicht zeigt ihre Schaltflächen', () => document.querySelectorAll('#dash-view-actions button').length > 0);
  await click(A, '#dash-view-actions button', 'Mitglieder');
  await until(A, 'Teamdialog bietet Einladungslinks an', () => !!document.querySelector('.team-links form'));
  await click(A, '.team-links .btn', 'Link erstellen');
  await until(A, 'Link steht einmal da', () => /\/join#[\w-]{32}$/.test(document.querySelector('.team-link-url')?.value || ''));
  const link = await A.evaluate(() => document.querySelector('.team-link-url').value);
  const C = await (await b.createBrowserContext()).newPage();
  C.on('pageerror', (e) => errs.push('C ' + e.message));
  await C.goto(link, { waitUntil: 'networkidle0' });
  ok(await C.evaluate(() => !document.body.textContent.includes('Werkstatt') && !location.hash && !!document.querySelector('a[href="/login?next=%2Fjoin"]')), 'ohne Anmeldung kein Teamname, Kennung nicht mehr in der Adresse');
  await C.goto(BASE + '/login?next=%2Fjoin', { waitUntil: 'networkidle0' });
  await C.type('input[autocomplete=username]', CLEO[0]);
  await C.type('input[type=password]', CLEO[1]);
  await C.keyboard.press('Enter');
  await until(C, 'nach der Anmeldung fragt die Seite nach dem Beitritt', () => document.body.textContent.includes('Team „Werkstatt“ beitreten?'));
  ok((await api(A, 'GET', `/api/teams/${team}`)).body.members.length === 1, 'vor der Bestätigung kein Mitglied');
  await click(C, '#join-ok');
  await until(C, 'nach dem Beitritt öffnet sich das Team', () => location.pathname === '/' && document.querySelector('#dash-title')?.textContent.includes('Werkstatt'));
  ok((await api(A, 'GET', `/api/teams/${team}`)).body.members.some((m) => m.displayName === 'Cleo' && m.role === 'member'), 'als einfaches Mitglied');

  /* ---- Domain in der Administration ---- */
  await A.goto(BASE + '/admin#collab', { waitUntil: 'load' });
  await until(A, 'Administration zeigt Teams nach Domain', () => !!document.querySelector('.team-domains form'));
  await A.evaluate((id) => {
    document.querySelector('.team-domains input').value = 'gmail.com';
    document.querySelector('.team-domains select').value = id;
  }, team);
  await click(A, '.team-domains .btn', 'Domain zuordnen');
  await until(A, 'Rückfrage beim öffentlichen Anbieter', () => !!document.querySelector('.modal')?.textContent.includes('gmail.com'));
  await click(A, '.modal .btn', 'Trotzdem zuordnen');
  await until(A, 'zugeordnet und gekennzeichnet', () => !!document.querySelector('.team-domains td')?.textContent.includes('gmail.comöffentlicher Anbieter'));

  /* ---- Erscheinungsbild ---- */
  const look = () => {
    const top = getComputedStyle(document.querySelector('.dash-top')), btn = document.querySelector('.btn.primary');
    return { bg: top.backgroundColor, brand: getComputedStyle(document.querySelector('.dash-brand')).color, logo: document.querySelector('.dash-brand img')?.alt || null, edge: btn && getComputedStyle(btn).borderTopColor };
  };
  await B.goto(BASE + '/', { waitUntil: 'networkidle0' });
  const before = await B.evaluate(look);
  ok(before.logo === null && !(await B.evaluate(() => document.body.classList.contains('branded-header') || !!document.querySelector('.dash-welcome'))), 'ohne Einstellungen unverändert', before);
  const saved = await settings({ branding: { logo: PNG, headerColor: '#ffe066', banner: 'Willkommen!\n<b>Zweite</b> Zeile', helpUrl: 'https://hilfe.example.org/', helpLabel: 'Hausregeln' }, design: { accent: '#fff3bf' } });
  ok(saved.status === 200, 'Einstellungen gespeichert', saved);
  for (const dark of [false, true]) {
    await B.evaluate((d) => localStorage.setItem('vibeboard.settings', JSON.stringify({ dark: d })), dark);
    await B.goto(BASE + '/', { waitUntil: 'networkidle0' });
    const now = await B.evaluate(look);
    ok(now.bg === 'rgb(255, 224, 102)' && now.brand === 'rgb(0, 0, 0)' && !!now.logo, `Kopfzeile ${dark ? 'dunkel' : 'hell'}: Farbe, lesbare Schrift, Logo`, now);
    ok(dark ? now.edge === 'rgb(255, 243, 191)' : now.edge !== 'rgb(255, 243, 191)', `heller Akzent ${dark ? 'dunkel' : 'hell'}: Rand nur, wo er nötig ist`, now);
  }
  ok(await B.evaluate(() => document.querySelector('.dash-welcome p').textContent === 'Willkommen!\n<b>Zweite</b> Zeile' && !document.querySelector('.dash-welcome b')), 'Willkommenstext ist reiner Text');
  await click(B, '.dash-welcome button');
  await B.reload({ waitUntil: 'networkidle0' });
  ok(await B.evaluate(() => !document.querySelector('.dash-welcome')), 'ausgeblendet bleibt ausgeblendet');
  await click(B, '#dash-user');
  ok(await B.evaluate(() => [...document.querySelectorAll('.popover [role^=menuitem]')].some((x) => x.textContent.includes('Hausregeln'))), 'Hilfe-Link im Kontomenü');
  await settings({ branding: { logo: '', headerColor: '', banner: '', helpUrl: '' }, design: { accent: '' } });

  /* ---- Untätigkeit ---- */
  const age = (uid, minutes) => db.query(`UPDATE sessions SET active_at = now() - $2::float8 * interval '1 minute' WHERE user_id = $1`, [uid, minutes]);
  // Der Server merkt sich den Stand einer Sitzung einige Sekunden. Ein gespeichertes Profil verwirft ihn, danach zählt der gealterte.
  const ageSeen = async (uid, minutes) => {
    await age(uid, minutes);
    const r = await api(B, 'PUT', '/api/auth/me/shape-packs', { off: [] });
    if (r.status !== 200) throw new Error('Zwischenspeicher nicht verworfen: ' + r.status);
  };
  // Wartet, bis der Server die Sitzungen von selbst beendet hat
  const swept = async () => {
    for (let i = 0; i < 100; i++) {
      if (!(await db.query('SELECT 1 FROM sessions WHERE user_id = $1', [ben])).rows.length) return true;
      await wait(200);
    }
    return false;
  };
  // Abgelaufen. Beim Rückfall erfährt der Browser den Grund nicht vom Server, sondern von seiner eigenen Uhr, und die ist im Test ja nicht
  // wirklich weitergelaufen. Wiederholt, weil eine Antwort aus dem Zwischenspeicher noch den alten Stand nennen kann.
  const expire = async (transport) => {
    await age(ben, 6);
    if (transport) await swept();
    if (transport) await B.evaluate(() => import('/js/idle.js').then((i) => {
      setInterval(() => i.update(300000, 0), 300);
    }));
  };
  const loaded = (p) => p.evaluate(() => performance.getEntriesByType('resource').some((r) => r.name.endsWith('/js/idle.js')));
  await B.goto(BASE + '/', { waitUntil: 'networkidle0' });
  ok(!(await loaded(B)), 'ohne die Regel wird nichts dafür geladen');
  await settings({ security: { idleMinutes: 5 } });

  for (const transport of ['', '?transport=poll']) {
    console.log('=== ' + (transport ? 'Rückfall-Transport' : 'Live-Stream'));
    await login(B, ...BEN);
    const id = (await api(B, 'POST', '/api/boards', { name: 'Werkbank', elements: [{ id: 'n1', type: 'sticky', x: 0, y: 0, w: 150, h: 150, text: 'alt', z: 1 }] })).body.id;
    await B.bringToFront();
    await B.goto(BASE + '/board/' + id + transport, { waitUntil: 'load' });
    const ready = (p) => until(p, 'Board geladen', `import('/js/core.js').then((c) => c.app.els.size >= 1 && !!c.app.sync?.connected)`);
    await ready(B);

    // Warnung in beiden Tabs; Angemeldet bleiben in einem schließt sie auch im anderen
    const B2 = await other.newPage();
    B2.on('pageerror', (e) => errs.push('B2 ' + e.message));
    await ageSeen(ben, 3.5);
    await B2.goto(BASE + '/', { waitUntil: 'load' });
    await until(B2, 'Warnung im zweiten Tab', () => !!document.querySelector('#idle-stay') && /^[01]:\d\d$/.test(document.querySelector('.idle-clock').textContent));
    await B.bringToFront();
    await B.reload({ waitUntil: 'load' });
    await until(B, 'Warnung auf dem Board', () => !!document.querySelector('#idle-stay'));
    await B.mouse.move(300, 300);
    await B.mouse.move(420, 360);
    ok(await B.evaluate(() => !!document.querySelector('#idle-stay')), 'während der Warnung genügt eine Mausbewegung nicht');
    await click(B, '#idle-stay');
    await until(B, 'Warnung ist weg', () => !document.querySelector('#idle-stay'));
    await B2.bringToFront();
    await until(B2, 'auch im anderen Tab', () => !document.querySelector('#idle-stay'));
    const m = (await db.query('SELECT min(EXTRACT(EPOCH FROM now() - active_at))::float8 AS s FROM sessions WHERE user_id = $1', [ben])).rows[0].s;
    ok(m < 60, 'der Server hat die Tätigkeit vermerkt', m);
    await B2.close();

    // Echte Eingaben melden sich selbst, Bewegungen im Hintergrund nicht
    await B.bringToFront();
    await age(ben, 2);
    await wait(2500);
    const quiet = (await db.query('SELECT min(EXTRACT(EPOCH FROM now() - active_at))::float8 AS s FROM sessions WHERE user_id = $1', [ben])).rows[0].s;
    ok(quiet >= 120, 'ohne Eingabe altert die Sitzung', quiet);

    // Ablauf mit Ungespeichertem: verdeckt, nichts verloren, nach der Anmeldung derselben Person geht es weiter
    await B.reload({ waitUntil: 'load' });
    await ready(B);
    await B.setOfflineMode(true);
    await core(B, (c) => c.act(() => c.updateEl('n1', { text: 'noch nicht gespeichert' })));
    await age(ben, 6);
    await until(B, 'Änderung wartet', `import('/js/core.js').then((c) => c.app.sync.unsaved)`);
    ok(await swept(), 'der Server beendet die Sitzung von selbst');
    await B.evaluate(() => import('/js/idle.js').then((i) => i.update(300000, 0)));
    await B.setOfflineMode(false);
    await until(B, 'Inhalt ist verdeckt und gesperrt', () => !!document.querySelector('.idle-lock') && document.querySelector('#stage').closest('[inert]') !== null);
    const held = await core(B, (c) => ({ paused: c.app.sync.paused, unsaved: c.app.sync.unsaved }));
    ok(held.paused && held.unsaved, 'nichts geht hinaus, nichts ist verloren', held);
    const N = await other.newPage();
    await login(N, ...BEN);
    await N.close();
    await B.bringToFront();
    await until(B, 'nach der Anmeldung in einem anderen Tab geht es weiter', () => !document.querySelector('.idle-lock') && !document.querySelector('[inert]'));
    await until(B, 'die Änderung ist gespeichert', `import('/js/core.js').then((c) => c.app.sync.connected && !c.app.sync.unsaved && c.getEl('n1').text === 'noch nicht gespeichert')`);
    ok((await db.query(`SELECT data->>'text' AS t FROM elements WHERE board_id = $1 AND id = 'n1'`, [id])).rows[0].t === 'noch nicht gespeichert', 'auch in der Datenbank');

    // Meldet sich stattdessen jemand anderes an, sieht diese Person nichts davon, und nichts geht unter ihrem Namen hinaus
    await B.evaluate(() => {
      const t = document.createElement('textarea');
      document.body.append(t);
      t.value = 'halber Satz';
      t.dispatchEvent(new Event('input', { bubbles: true }));
    });
    await expire(transport);
    await until(B, 'angefangene Eingabe: verdeckt statt verworfen', () => !!document.querySelector('.idle-lock'));
    const M = await other.newPage();
    await login(M, ...CLEO);
    await M.close();
    await B.bringToFront();
    await until(B, 'andere Person landet auf der eigenen Übersicht', () => location.pathname === '/' && !document.querySelector('.idle-lock'));

    // Ohne Ungespeichertes: zur Anmeldeseite mit Grund und Rückweg
    await login(B, ...BEN);
    await B.goto(BASE + '/board/' + id + transport, { waitUntil: 'load' });
    await ready(B);
    await expire(transport);
    await until(B, 'abgemeldet zur Anmeldeseite', (id) => location.pathname === '/login' && new URLSearchParams(location.search).get('next')?.startsWith('/board/' + id) && document.body.textContent.includes('weil länger nichts geschehen ist'), id);
  }

  await settings({ security: { idleMinutes: 0 }, collab: { teamLinks: false } });
  ok(!errs.length, 'keine Fehler im Browser', errs);
  await db.end();
  await b.close();
  console.log(f ? `FAIL ${f}` : 'alles bestanden');
  process.exit(f ? 1 : 0);
})().catch((e) => {
  console.log('ABBRUCH ' + (e.stack || e));
  process.exit(1);
});
