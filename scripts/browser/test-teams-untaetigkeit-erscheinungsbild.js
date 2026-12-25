// Team per Einladungslink und Domain, eigenes Erscheinungsbild und Abmeldung nach Untätigkeit: zwei Personen, Live-Stream und Rückfall-Transport
const { Client } = require('pg');
const crypto = require('crypto');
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
  const settings = async (s) => api(A, 'PUT', '/api/admin/settings', { ...s, stands: (await api(A, 'GET', '/api/admin/settings')).body.stands });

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
  // Eine Störung macht den Link nicht ungültig: Er bleibt in diesem Tab bekannt
  await C.setRequestInterception(true);
  const broken = (r) => (r.url().endsWith('/api/team-links/info') ? r.respond({ status: 503, contentType: 'application/json', body: '{"error":"Gerade nicht erreichbar"}' }) : r.continue());
  C.on('request', broken);
  await C.reload({ waitUntil: 'load' });
  await until(C, 'eine Störung bietet einen neuen Versuch an', () => /Gerade nicht erreichbar/.test(document.body.textContent) && [...document.querySelectorAll('button')].some((x) => x.textContent === 'Erneut versuchen'));
  C.off('request', broken);
  await C.setRequestInterception(false);
  await C.reload({ waitUntil: 'load' });
  await until(C, 'danach geht der Beitritt weiter', () => !!document.getElementById('join-ok'));
  await click(C, '#join-ok');
  await until(C, 'nach dem Beitritt öffnet sich das Team', () => location.pathname === '/' && document.querySelector('#dash-title')?.textContent.includes('Werkstatt'));
  ok((await api(A, 'GET', `/api/teams/${team}`)).body.members.some((m) => m.displayName === 'Cleo' && m.role === 'member'), 'als einfaches Mitglied');

  /* ---- Offene Adressänderung im Profil ---- */
  const pendingMail = async () => (await db.query('SELECT pending_email FROM users WHERE id = $1', [ben])).rows[0].pending_email;
  await db.query('UPDATE users SET pending_email = $2 WHERE id = $1', [ben, 'ben.neu@example.org']);
  await db.query(`INSERT INTO tokens (token_hash, user_id, purpose, expires_at, data) VALUES ($1, $2, 'email-change', now() + interval '1 hour', $3)`, ['profil-' + ben, ben, 'ben.neu@example.org']);
  await api(B, 'PATCH', '/api/auth/me', { feedPresence: true }); // Der Server merkt sich Personen kurz, das liest neu
  const profile = () => B.evaluate(async () => (await import('/js/account.js')).openProfileDialog((await (await fetch('/api/auth/me')).json()).user));
  await profile();
  await until(B, 'Profil nennt die offene Änderung', () => /ben\.neu@example\.org/.test(document.getElementById('pending-email')?.textContent || ''));
  await click(B, '.modal .form-actions .btn.primary');
  await until(B, 'Profil gespeichert', () => !document.querySelector('.modal'));
  ok((await pendingMail()) === 'ben.neu@example.org', 'Speichern ohne neue Adresse lässt sie stehen', await pendingMail());
  await profile();
  await until(B, 'Zurückziehen ist ein eigener Schritt', () => !!document.getElementById('withdraw-email'));
  await click(B, '#withdraw-email');
  await until(B, 'Der Dialog bestätigt es', () => /zurückgezogen/.test(document.getElementById('pending-email').textContent) && !document.getElementById('withdraw-email'));
  ok((await pendingMail()) === null, 'Danach ist nichts mehr offen', await pendingMail());

  /* ---- Anmeldeseite: neuer Versuch behält Eingaben ---- */
  const L = await (await b.createBrowserContext()).newPage();
  L.on('pageerror', (e) => errs.push('L ' + e.message));
  await L.setRequestInterception(true);
  const noConfig = (r) => (r.url().endsWith('/api/config') ? r.respond({ status: 503, contentType: 'application/json', body: '{"error":"Gerade nicht erreichbar"}' }) : r.continue());
  L.on('request', noConfig);
  await L.goto(BASE + '/login', { waitUntil: 'load' });
  await until(L, 'Hinweis: nicht vollständig geladen', () => !!document.querySelector('#config-failed button'));
  await L.type('input[autocomplete=username]', 'getippt@example.org');
  L.off('request', noConfig);
  await L.setRequestInterception(false);
  await click(L, '#config-failed button');
  await until(L, 'Ein neuer Versuch behält die Eingabe', () => !document.getElementById('config-failed') && document.querySelector('input[autocomplete=username]')?.value === 'getippt@example.org');
  await L.close();

  /* ---- Mehrere Wartende mit der Tastatur freischalten ---- */
  for (const n of [1, 2]) await api(A, 'POST', '/api/admin/users', { name: 'Wartend ' + n, email: `wartend${n}@example.org`, password: BEN[1], role: 'user' });
  await db.query(`UPDATE users SET status = 'pending' WHERE email LIKE 'wartend_@example.org'`);
  await A.goto(BASE + '/admin#users', { waitUntil: 'load' });
  await until(A, 'Benutzerliste geladen', () => !!document.querySelector('.admin-table tbody tr'));
  await A.evaluate(() => {
    document.querySelector('.admin-search').value = 'Wartend';
    document.querySelector('.admin-filter').value = 'pending';
    document.querySelector('.admin-filter').dispatchEvent(new Event('change'));
  });
  await until(A, 'Zwei warten', () => document.querySelectorAll('.admin-table tbody tr').length === 2);
  await A.bringToFront();
  await A.focus('.admin-table tbody .btn.primary');
  await A.keyboard.press('Enter');
  await until(A, 'Der Fokus rückt zur nächsten Zeile', () => document.querySelectorAll('.admin-table tbody tr').length === 1 && !!document.activeElement.closest('.admin-table tbody tr'));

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
    await api(B, 'PATCH', '/api/auth/me', { colorScheme: dark ? 'dark' : 'auto' });
    await B.goto(BASE + '/', { waitUntil: 'networkidle0' });
    const now = await B.evaluate(look);
    ok(now.bg === 'rgb(255, 224, 102)' && now.brand === 'rgb(0, 0, 0)' && !!now.logo, `Kopfzeile ${dark ? 'dunkel' : 'hell'}: Farbe, lesbare Schrift, Logo`, now);
    ok(dark ? now.edge === 'rgb(255, 243, 191)' : now.edge !== 'rgb(255, 243, 191)', `heller Akzent ${dark ? 'dunkel' : 'hell'}: Rand nur, wo er nötig ist`, now);
  }
  await api(B, 'PATCH', '/api/auth/me', { colorScheme: 'auto' });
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
  const loaded = (p) => p.evaluate(() => performance.getEntriesByType('resource').some((r) => r.name.endsWith('/js/idle.js')));
  await B.goto(BASE + '/', { waitUntil: 'networkidle0' });
  ok(!(await loaded(B)), 'ohne die Regel wird nichts dafür geladen');
  await settings({ security: { idleMinutes: 5 } });

  const until1 = (args) => until(B, ...args);
  const stored = async (id) => (await db.query(`SELECT data->>'text' AS t FROM elements WHERE board_id = $1 AND id = 'n1'`, [id])).rows[0].t;
  const signInElsewhere = async (who) => {
    const p = await other.newPage();
    await login(p, ...who);
    await p.close();
    await B.bringToFront();
  };
  // Ben ändert ohne Verbindung etwas, dann meldet sich im selben Browser Cleo an
  const pendingUnderOther = async (id, text, meanwhile = async () => {}) => {
    const before = await stored(id);
    await B.setOfflineMode(true);
    await core(B, (c, text) => c.act(() => c.updateEl('n1', { text })), text);
    await until1(['Änderung wartet', `import('/js/core.js').then((c) => c.app.sync.unsaved)`]);
    await meanwhile();
    await signInElsewhere(CLEO);
    await B.setOfflineMode(false);
    await until1(['Wechsel der Person: verdeckt, mit Erklärung', () => !!document.querySelector('.idle-lock')?.textContent.includes('Änderungen der vorigen Person') && !!document.querySelector('#stage').closest('[inert]')]);
    await wait(3000);
    ok((await stored(id)) === before && (await core(B, (c) => c.app.sync.paused && c.app.sync.unsaved)), 'nichts ging unter dem anderen Namen hinaus', await stored(id));
    await signInElsewhere(BEN);
    await until1(['die vorige Person macht weiter', () => !document.querySelector('.idle-lock') && !document.querySelector('[inert]')]);
    await until1(['ihre Änderung ist gespeichert', `import('/js/core.js').then((c) => c.app.sync.connected && !c.app.sync.unsaved)`]);
    ok((await stored(id)) === text, 'auch in der Datenbank steht sie erst jetzt', await stored(id));
  };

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
    // Etwas liegt ab jetzt auf der Eingabetaste. Das erste Drücken ist noch eine echte Eingabe, deshalb altert die Sitzung erst danach.
    await B.bringToFront();
    await B.keyboard.down('Enter');
    await wait(1500);
    await ageSeen(ben, 3.5);
    await B2.goto(BASE + '/', { waitUntil: 'load' });
    await until(B2, 'Warnung im zweiten Tab', () => !!document.querySelector('#idle-stay') && /^[01]:\d\d$/.test(document.querySelector('.idle-clock').textContent));
    await B.bringToFront();
    await B.reload({ waitUntil: 'load' });
    await until(B, 'Warnung auf dem Board', () => !!document.querySelector('#idle-stay'));
    for (let i = 0; i < 3; i++) await B.keyboard.down('Enter');
    ok(await B.evaluate(() => !!document.querySelector('#idle-stay')), 'eine gehaltene Eingabetaste bestätigt die Warnung nicht');
    await B.keyboard.up('Enter');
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
    const youngest = async () => (await db.query('SELECT min(EXTRACT(EPOCH FROM now() - active_at))::float8 AS s FROM sessions WHERE user_id = $1', [ben])).rows[0].s;
    const inputs = {
      Mausbewegung: async () => {
        for (const x of [310, 340, 380]) await B.mouse.move(x, 320);
      },
      Tastendruck: () => B.keyboard.press('Shift'),
    };
    for (const [name, act] of Object.entries(inputs)) {
      await B.reload({ waitUntil: 'load' });
      await ready(B);
      await B.waitForFunction(() => performance.getEntriesByType('resource').some((r) => r.name.endsWith('/js/idle.js')));
      await wait(500);
      await age(ben, 2);
      // Fokus durch die Seite selbst ist keine Eingabe
      await B.evaluate(() => {
        const i = document.createElement('input');
        document.body.append(i);
        i.focus();
        i.remove();
      });
      await wait(1000);
      ok((await youngest()) >= 120, `${name}: vorher keine Meldung`, await youngest());
      await act();
      let age1 = 999;
      for (let i = 0; i < 40 && age1 > 60; i++) {
        await wait(150);
        age1 = await youngest();
      }
      ok(age1 < 60, `${name} zählt als Tätigkeit`, age1);
    }

    // Ablauf mit Ungespeichertem: verdeckt, nichts verloren, nach der Anmeldung derselben Person geht es weiter
    await B.reload({ waitUntil: 'load' });
    await ready(B);
    await B.setOfflineMode(true);
    await core(B, (c) => c.act(() => c.updateEl('n1', { text: 'noch nicht gespeichert' })));
    await age(ben, 6);
    await until(B, 'Änderung wartet', `import('/js/core.js').then((c) => c.app.sync.unsaved)`);
    ok(await swept(), 'der Server beendet die Sitzung von selbst');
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

    // Meldet sich stattdessen jemand anderes an, der hier bearbeiten darf, geht nichts unter diesem Namen hinaus und nichts verloren
    await api(B, 'POST', `/api/boards/${id}/members`, { email: CLEO[0], role: 'editor' });
    await pendingUnderOther(id, 'nur von Ben', async () => {
      await age(ben, 6);
      ok(await swept(), 'die Sitzung ist zu Ende');
    });

    // Ohne Ungespeichertes: zur Anmeldeseite mit Grund und Rückweg
    await login(B, ...BEN);
    await B.goto(BASE + '/board/' + id + transport, { waitUntil: 'load' });
    await ready(B);
    const traces = () => B.evaluate((id) => Object.keys(localStorage).filter((k) => k.includes(id)).length, id);
    await B.evaluate((id) => localStorage.setItem('vibeboard.view.' + id, '{"x":0,"y":0,"z":1}'), id);
    ok((await traces()) > 0, 'der Browser merkt sich den Ausschnitt des Boards');
    await age(ben, 6);
    await until(B, 'abgemeldet zur Anmeldeseite', (id) => location.pathname === '/login' && new URLSearchParams(location.search).get('next')?.startsWith('/board/' + id) && document.body.textContent.includes('weil länger nichts geschehen ist'), id);
    ok((await traces()) === 0, 'danach verrät der Browser nicht mehr, auf welchen Boards die Person war');
  }

  // Einladungslink nach beendeter Sitzung: Die Kennung übersteht die Anmeldung
  const token = 'einladung-nach-untaetigkeit-0001';
  await db.query(`INSERT INTO team_links (team_id, token_hash, created_by, expires_at, max_uses) SELECT $1, $2, user_id, now() + interval '1 day', 5 FROM team_members WHERE team_id = $1 AND role IN ('owner', 'admin') LIMIT 1`, [team, crypto.createHash('sha256').update(token).digest('hex')]);
  await login(B, ...BEN);
  await B.goto('about:blank');
  await age(ben, 6);
  ok(await swept(), 'Sitzung wegen Untätigkeit beendet');
  await B.goto(BASE + '/join#' + token, { waitUntil: 'load' });
  await until(B, 'zur Anmeldung mit Rückweg', () => location.pathname === '/login' && new URLSearchParams(location.search).get('next') === '/join' && !!document.querySelector('input[type=password]'));
  await B.type('input[autocomplete=username]', BEN[0]);
  await B.type('input[type=password]', BEN[1]);
  await B.keyboard.press('Enter');
  await until(B, 'danach erscheint die Einladung', () => document.body.textContent.includes('Team „Werkstatt“ beitreten?'));

  // Dasselbe ohne Leerlaufregel: Ben ist einfach nicht mehr angemeldet
  await settings({ security: { idleMinutes: 0 }, collab: { teamLinks: false } });
  for (const transport of ['', '?transport=poll']) {
    console.log('=== Personenwechsel ohne Leerlaufregel ' + transport);
    await login(B, ...BEN);
    const id = (await api(B, 'POST', '/api/boards', { name: 'Schichtwechsel', elements: [{ id: 'n1', type: 'sticky', x: 0, y: 0, w: 150, h: 150, text: 'alt', z: 1 }] })).body.id;
    await api(B, 'POST', `/api/boards/${id}/members`, { email: CLEO[0], role: 'editor' });
    await B.goto(BASE + '/board/' + id + transport, { waitUntil: 'load' });
    await until(B, 'Board geladen', `import('/js/core.js').then((c) => c.app.els.size >= 1 && !!c.app.sync?.connected)`);
    await pendingUnderOther(id, 'Spätschicht');
  }
  ok(!errs.length, 'keine Fehler im Browser', errs);
  await db.end();
  await b.close();
  console.log(f ? `FAIL ${f}` : 'alles bestanden');
  process.exit(f ? 1 : 0);
})().catch((e) => {
  console.log('ABBRUCH ' + (e.stack || e));
  process.exit(1);
});
