// Hinweis bei Zuständigkeit: Einstellungen im Profil und in der Tabellenspalte, Meldung in der Glocke
const { launch, BASE } = require('./lib');
let f = 0;
const ok = (c, m, x) => {
  console.log((c ? 'ok  ' : 'FAIL') + ' ' + m + (c || x === undefined ? '' : ' → ' + JSON.stringify(x).slice(0, 250)));
  if (!c) f++;
};
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const api = (p, m, u, b) => p.evaluate(async (m, u, b) => {
  const r = await fetch(u, { method: m, headers: { 'Content-Type': 'application/json', 'X-Vibeboard': '1' }, body: b ? JSON.stringify(b) : undefined });
  return { status: r.status, body: await r.json().catch(() => null) };
}, m, u, b);
const core = (p, fn, ...a) => p.evaluate(`(async () => (${fn})(await import('/js/core.js'), ...${JSON.stringify(a)}))()`);
const until = async (fn, ms = 4000) => {
  for (const end = Date.now() + ms; Date.now() < end; await wait(60)) if (await fn()) return true;
  return false;
};
// Kontrollkästchen mit dieser Beschriftung: sichtbar und angehakt? click: umschalten
const box = (p, text, click) => p.evaluate((text, click) => {
  const l = [...document.querySelectorAll('label.check')].find((x) => x.textContent.includes(text) && x.offsetParent), i = l?.querySelector('input');
  if (i && click) i.click();
  return i ? i.checked : null;
}, text, click);
const press = (p, re) => p.evaluate((re) => {
  const b = [...document.querySelectorAll('.modal button, dialog button, [role=dialog] button')].filter((x) => x.offsetParent && new RegExp(re).test(x.textContent.trim())).at(-1);
  b?.click();
  return !!b;
}, re);

(async () => {
  const b = await launch(), errs = [];
  const A = await b.newPage(), ctx = await (b.createBrowserContext || b.createIncognitoBrowserContext).call(b), B = await ctx.newPage();
  for (const p of [A, B]) p.on('pageerror', (e) => errs.push(e.message));
  for (const [p, login, password] of [[A, 'admin@test.example', 'Rotkehlchen-Wolke-47'], [B, 'ben@example.org', 'Gewitter-Laterne-83']]) {
    await p.goto(BASE + '/login', { waitUntil: 'networkidle0' });
    await api(p, 'POST', '/api/auth/login', { login, password });
  }
  const ben = (await api(B, 'GET', '/api/auth/me')).body.user;
  const { body: { id } } = await api(A, 'POST', '/api/boards', { name: 'Zuständig', elements: [
    { id: 'karte', type: 'card', x: 0, y: 0, w: 300, h: 140, z: 1, title: 'Bericht schreiben' },
    { id: 'tab', type: 'table', x: 0, y: 300, w: 400, h: 160, z: 1, rows: 3, cols: 2, header: true, cells: [['Wer', 'Bis'], ['', ''], ['', '']], colDefs: [{ t: 'person' }, { t: 'date' }] }] });
  await api(A, 'POST', `/api/boards/${id}/members`, { email: 'ben@example.org', role: 'editor', notify: false });
  await A.goto(`${BASE}/board/${id}`, { waitUntil: 'domcontentloaded' });
  ok(await until(() => core(A, (c) => !!c.getEl('tab')), 15000), 'Board geladen');

  // Spalte: Person benachrichtigt von selbst, Datum erinnert nur auf Wunsch
  const def = (c) => core(A, (m, c) => m.getEl('tab').colDefs?.[c] || null, c);
  const open = (c) => A.evaluate(async (c) => (await import('/js/table-columns.js')).openColumn('tab', c), c);
  await open(0);
  ok(await box(A, 'Personen benachrichtigen') === true && await box(A, 'vor diesem Datum') === null, 'Personenspalte: Hinweis eingeschaltet');
  await box(A, 'Personen benachrichtigen', true);
  await press(A, '^(Übernehmen|Speichern|OK)$');
  ok(await until(async () => (await def(0))?.mute === true), 'Personenspalte: abgeschaltet', await def(0));
  await open(1);
  ok(await box(A, 'vor diesem Datum') === false && await box(A, 'Personen benachrichtigen') === null, 'Datumsspalte: Erinnerung ist aus');
  await box(A, 'vor diesem Datum', true);
  await press(A, '^(Übernehmen|Speichern|OK)$');
  ok(await until(async () => (await def(1))?.due === true), 'Datumsspalte: eingeschaltet', await def(1));

  // Eintragen: B bekommt die Meldung, die stumme Spalte löst keine aus
  await core(A, (c, who) => {
    c.act(() => c.updateEl('karte', { assignee: who.name, assigneeId: who.id }));
  }, { name: ben.displayName, id: String(ben.id) }).catch((e) => ok(false, 'Zuweisen', e.message));
  await B.goto(BASE + '/', { waitUntil: 'domcontentloaded' });
  const mine = async () => (await api(B, 'GET', '/api/notifications')).body.items.filter((n) => n.boardId === id && n.kind === 'assigned');
  ok(await until(async () => (await mine()).length === 1, 40000), 'Glocke: Meldung da', await mine());
  ok((await mine())[0]?.excerpt === 'Bericht schreiben' && (await mine())[0]?.elementId === 'karte', 'Glocke: nennt die Karte', await mine());

  // Profil: beides einstellbar
  await B.evaluate(async () => { const me = (await (await fetch('/api/auth/me')).json()).user; (await import('/js/account.js')).openProfileDialog(me, () => {}); });
  await wait(500);
  ok(await box(B, 'als zuständig einträgt') === true, 'Profil: Hinweis eingeschaltet');
  await box(B, 'als zuständig einträgt', true);
  const set = await B.evaluate(() => {
    const s = [...document.querySelectorAll('label')].find((l) => l.textContent.startsWith('An fällige Aufgaben erinnern'))?.querySelector('select');
    if (!s) return null;
    const was = s.value;
    s.value = '7';
    s.dispatchEvent(new Event('change', { bubbles: true }));
    return was;
  });
  ok(set === '1', 'Profil: Vorgabe ist ein Tag', set);
  await press(B, '^(Speichern|Übernehmen)$');
  const me = async () => (await api(B, 'GET', '/api/auth/me')).body.user;
  ok(await until(async () => (await me()).dueDays === 7 && (await me()).notifyTasks === false), 'Profil: gespeichert', await me());

  ok(!errs.length, 'keine Skriptfehler', errs);
  await b.close();
  console.log(f ? `${f} fehlgeschlagen` : 'alles ok');
  process.exit(f ? 1 : 0);
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
