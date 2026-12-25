// Hell, dunkel, wie das System: Standard, Wechsel bei offener Seite, Profil auf mehreren Geräten, kein heller Anfang, Übernahme des alten Schalters
const { launch, BASE } = require('./lib');
let f = 0;
const ok = (c, m, x) => {
  console.log((c ? 'ok  ' : 'FAIL') + ' ' + m + (c || x === undefined ? '' : ' → ' + JSON.stringify(x).slice(0, 400)));
  if (!c) f++;
};
const api = (p, m, u, b) => p.evaluate(async (m, u, b) => {
  const r = await fetch(u, { method: m, headers: { 'Content-Type': 'application/json', 'X-Vibeboard': '1' }, body: b ? JSON.stringify(b) : undefined });
  return { status: r.status, body: await r.json().catch(() => null) };
}, m, u, b);
const login = async (p) => {
  await p.goto(BASE + '/login', { waitUntil: 'networkidle0' });
  const r = await api(p, 'POST', '/api/auth/login', { login: 'ben@example.org', password: 'Gewitter-Laterne-83' });
  if (r.status >= 300) throw new Error('login');
};
const until = async (p, m, fn, ...a) => {
  await p.waitForFunction(fn, { timeout: 20000 }, ...a).then(() => ok(true, m), async () => ok(false, m, await look(p)));
};
const look = (p) => p.evaluate(() => ({ dark: document.documentElement.classList.contains('dark'), kind: globalThis.ColorScheme?.kind, bg: getComputedStyle(document.body).backgroundColor }));
const isDark = (want) => document.documentElement.classList.contains('dark') === want;
const system = (p, value) => p.emulateMediaFeatures([{ name: 'prefers-color-scheme', value }]);
const mine = async (p) => (await api(p, 'GET', '/api/auth/me')).body.user.colorScheme;
const stored = async (p, want, m) => {
  for (let i = 0; i < 50 && (await mine(p)) !== want; i++) await new Promise((r) => setTimeout(r, 100));
  ok((await mine(p)) === want, m, await mine(p));
};
const pick = async (p, text) => {
  await p.evaluate((t) => [...document.querySelectorAll('.popover [role^=menuitem]')].find((x) => x.textContent.includes(t)).click(), text);
};

(async () => {
  const b = await launch(), errs = [];
  const page = async () => {
    const p = await (await b.createBrowserContext()).newPage();
    p.on('pageerror', (e) => errs.push(e.message));
    await p.setViewport({ width: 1280, height: 850 });
    return p;
  };
  const A = await page();
  await system(A, 'dark');
  await A.goto(BASE + '/login', { waitUntil: 'networkidle0' });
  ok((await look(A)).dark, 'Ohne Wahl gilt das System, schon auf der Anmeldeseite', await look(A));
  await login(A);
  ok((await mine(A)) === null, 'Im Profil steht noch nichts');
  await A.goto(BASE + '/', { waitUntil: 'networkidle0' });
  ok((await look(A)).dark && (await look(A)).kind === 'auto', 'Startseite folgt dem System', await look(A));
  await system(A, 'light');
  await until(A, 'Wechselt das System, wechselt die offene Seite mit', isDark, false);

  console.log('=== Wahl im Profil');
  await A.click('#dash-dark');
  await A.waitForSelector('.popover [role^=menuitem]');
  ok(await A.evaluate(() => document.querySelectorAll('.popover [role^=menuitem]').length === 3 && !!document.querySelector('.popover .checked')?.textContent.includes('Automatisch')), 'Drei Möglichkeiten, Automatisch ist gewählt');
  await pick(A, 'Dunkel');
  await until(A, 'Dunkel gilt sofort', isDark, true);
  await stored(A, 'dark', 'und steht im Profil');
  const C = await page();
  await system(C, 'light');
  await login(C);
  await C.goto(BASE + '/', { waitUntil: 'load' });
  await until(C, 'Auf einem anderen Gerät gilt sie nach der Anmeldung auch', isDark, true);

  console.log('=== Nie hell beim Laden');
  // Ohne die Skripte der Seite: Was dann zu sehen ist, sieht man auch vor ihrem Start
  // und ohne Service Worker, sonst laufen die Anfragen an der Unterbrechung vorbei
  await A.setBypassServiceWorker(true);
  await A.setRequestInterception(true);
  let cut = 0;
  const early = (r) => {
    if (!/\/js\/(?!scheme\.js)/.test(r.url())) return r.continue();
    cut++;
    return r.abort();
  };
  A.on('request', early);
  for (const path of ['/', '/login', '/board/gibt-es-nicht', '/speaker.html']) {
    cut = 0;
    await A.goto(BASE + path, { waitUntil: 'load' });
    const now = await look(A);
    // Das Vortragsfenster hat keine eigenen Skripte
    ok(now.dark && now.bg === 'rgb(30, 31, 36)' && (cut > 0 || path === '/speaker.html'), `${path}: dunkel, bevor die Skripte laufen`, { ...now, cut });
  }
  A.off('request', early);
  await A.setRequestInterception(false);
  await A.setBypassServiceWorker(false);

  console.log('=== Auf dem Board');
  await A.goto(BASE + '/', { waitUntil: 'networkidle0' });
  const id = (await api(A, 'POST', '/api/boards', { name: 'Erscheinungsbild' })).body.id;
  await A.goto(`${BASE}/board/${id}`, { waitUntil: 'load' });
  await A.waitForFunction(async () => (await import('/js/core.js')).app.loaded === true, { timeout: 20000 });
  await A.evaluate(async () => {
    const c = await import('/js/core.js');
    c.act(() => c.addElements([c.makeElement('text', 100, 100, { id: 'ink', x: 100, y: 100, w: 200, h: 40, text: 'Farbe', color: '#1a1a1a' })], { select: false }));
  });
  const ink = (want) => document.querySelector('g[data-id="ink"] text')?.getAttribute('fill') === want;
  await until(A, 'Schrift ist hell', ink, '#f1f1f1');
  await A.evaluate(async () => (await import('/js/account.js')).chooseScheme('auto', (await import('/js/core.js')).app.me));
  await until(A, 'Automatisch: Die Schrift folgt dem hellen System', ink, '#1a1a1a');
  await system(A, 'dark');
  await until(A, 'und dem Wechsel zu dunkel ohne Neuladen', ink, '#f1f1f1');
  await stored(A, 'auto', 'Auch das steht im Profil');

  console.log('=== Alter Schalter');
  // Als hätte es die Wahl im Profil nie gegeben: Der Schalter von früher steht nur im Browser
  const { Client } = require('pg');
  const db = new Client({ connectionString: process.env.DATABASE_URL });
  await db.connect();
  await db.query(`UPDATE users SET color_scheme = NULL WHERE email = 'ben@example.org'`);
  await db.end();
  const D = await page();
  await system(D, 'light');
  await login(D);
  await api(D, 'PATCH', '/api/auth/me', { bio: '' }); // Der Server merkt sich Personen kurz, das liest neu
  await D.evaluate(() => {
    localStorage.removeItem('vibeboard.scheme');
    localStorage.setItem('vibeboard.settings', JSON.stringify({ grid: true, dark: true }));
  });
  await D.goto(BASE + '/', { waitUntil: 'networkidle0' });
  await until(D, 'Wer dunkel eingeschaltet hatte, behält es', isDark, true);
  await stored(D, 'dark', 'jetzt im Profil');
  await api(D, 'PATCH', '/api/auth/me', { colorScheme: 'auto' });

  ok(!errs.length, 'Keine Seitenfehler', errs);
  await b.close();
  console.log(f ? `\n${f} FEHLER` : '\nAlles bestanden');
  process.exit(f ? 1 : 0);
})().catch((e) => {
  console.error('ABBRUCH', e);
  process.exit(1);
});
