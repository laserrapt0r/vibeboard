// Mitbesitzer ernennen, Vorgaben für Link-Freigaben, Sprechernotizen und Vortragsfenster
const { launch, login, ctxMore, BASE } = require('./lib');
const PASSWORD = 'Gewitter-Laterne-83';
let f = 0;
const ok = (c, m, x) => {
  console.log((c ? 'ok  ' : 'FAIL') + ' ' + m + (c || x === undefined ? '' : ' → ' + JSON.stringify(x)));
  if (!c) f++;
};
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const api = (p, m, u, b) =>
  p.evaluate(
    async (m, u, b) => {
      const r = await fetch(u, { method: m, headers: { 'Content-Type': 'application/json', 'X-Vibeboard': '1' }, body: b ? JSON.stringify(b) : undefined });
      let j = null;
      try {
        j = await r.json();
      } catch {}
      return { status: r.status, body: j };
    },
    m,
    u,
    b,
  );
// Klickt das erste passende Element mit diesem Text
const clickText = (p, sel, text) => p.evaluate((sel, text) => {
  const el = [...document.querySelectorAll(sel)].find((x) => x.textContent.trim() === text);
  if (!el) throw new Error(`Nicht gefunden: ${sel} „${text}“`);
  el.click();
}, sel, text);
// Board öffnen und warten, bis der Stand geladen ist
const openBoard = async (p, url) => {
  await p.goto(url, { waitUntil: 'load' });
  await p.waitForFunction(async () => (await import('/js/core.js')).app.loaded === true, { timeout: 15000 });
};
const waitText = (p, text, timeout = 8000) => p.waitForFunction((t) => document.body.innerText.includes(t), { timeout }, text);

(async () => {
  const b = await launch();
  const errs = [];
  const person = async (email) => {
    const ctx = await b.createBrowserContext();
    const page = await ctx.newPage();
    page.on('pageerror', (e) => errs.push(email + ': ' + e.message));
    await login(page, email, PASSWORD);
    return page;
  };
  const A = await person('anna@example.org');
  const B = await person('ben@example.org');
  const C = await person('cleo@example.org');
  const name = 'Mitbesitz ' + Date.now();
  const id = (await api(A, 'POST', '/api/boards', { name, elements: [
    { id: 'fr1', type: 'frame', x: 0, y: 0, w: 800, h: 450, title: 'Einstieg', z: 0 }, { id: 'fr2', type: 'frame', x: 1000, y: 0, w: 800, h: 450, title: 'Ausblick', z: 0 },
  ] })).body.id;
  for (const [email, role] of [['ben@example.org', 'editor'], ['cleo@example.org', 'viewer']]) await api(A, 'POST', `/api/boards/${id}/members`, { email, role, notify: false });
  const ids = Object.fromEntries((await api(A, 'GET', `/api/boards/${id}/members`)).body.members.map((m) => [m.displayName, m.id]));
  const url = `${BASE}/board/${id}`;
  const roleOf = (p, who) => p.evaluate((n) => [...document.querySelectorAll('.modal .member')].find((m) => m.querySelector('b')?.textContent.startsWith(n))?.querySelector('select')?.value ?? null, who);

  // 1. Mitbesitzer ernennen
  await openBoard(A, url + '#share');
  await A.waitForSelector('.modal .members select');
  ok((await roleOf(A, 'Ben')) === 'editor', 'Ben beginnt mit „Bearbeiten“');
  const appoint = () => A.evaluate(() => {
    const s = [...document.querySelectorAll('.modal .member')].find((m) => m.querySelector('b')?.textContent.startsWith('Ben')).querySelector('select');
    s.value = 'owner';
    s.dispatchEvent(new Event('change', { bubbles: true }));
  });
  const topButton = (p, text) => p.evaluate((t) => [...[...document.querySelectorAll('.modal-back')].pop().querySelectorAll('button')].find((b) => b.textContent.trim() === t).click(), text);
  await appoint();
  await waitText(A, 'Mitbesitzer ernennen');
  await topButton(A, 'Abbrechen');
  await wait(300);
  ok((await roleOf(A, 'Ben')) === 'editor' && (await api(B, 'GET', `/api/boards/${id}`)).body.role === 'editor', 'Abbrechen ändert nichts');
  await appoint();
  await waitText(A, 'Mitbesitzer ernennen');
  await topButton(A, 'Ernennen');
  await waitText(A, 'Rolle geändert');
  ok((await api(B, 'GET', `/api/boards/${id}`)).body.role === 'owner', 'Ben ist Mitbesitzer');

  // 2. Was Ben sieht: Freigabe ja, Besitz übertragen und Löschen nein
  await openBoard(B, url + '#share');
  await B.waitForSelector('.modal .guest-links, .modal .share-rights');
  const share = await B.evaluate(() => ({ text: document.querySelector('.modal').innerText, access: document.querySelector('.modal select').disabled, transfer: !!document.querySelector('.modal select[aria-label="Neuer Besitzer"]'), roles: [...document.querySelectorAll('.modal .members option')].map((o) => o.value) }));
  ok(!share.access && !share.transfer && !share.roles.includes('owner') && !share.text.includes('@example.org'), 'Teilen-Dialog des Mitbesitzers', share);
  await B.keyboard.press('Escape');
  await B.evaluate(() => document.getElementById('btn-board-menu').click());
  await B.waitForSelector('.popover [role^=menuitem]');
  const items = await B.$$eval('.popover .mi-label', (l) => l.map((x) => x.textContent));
  ok(items.includes('Archivieren …') && !items.includes('Board löschen …'), 'Boardmenü: Archivieren ja, Löschen nein', items);
  await B.goto(BASE + '/', { waitUntil: 'networkidle0' });
  await waitText(B, 'von Anna · Mitbesitzer');
  ok(true, 'Übersicht zeigt „Mitbesitzer“');

  // 3. Sprechernotizen schreiben
  await openBoard(B, url);
  await B.evaluate(async () => {
    const c = await import('/js/core.js');
    c.setSelection(['fr1']);
  });
  await B.waitForSelector('#ctxbar [data-more]');
  await ctxMore(B, 'Sprechernotizen');
  await B.waitForSelector('.speaker-notes-input');
  await B.type('.speaker-notes-input', 'Begrüßen, dann <b>Ziel</b> nennen');
  await topButton(B, 'Speichern');
  await waitText(B, 'Notizen gespeichert');
  // Anna hat einen älteren Stand offen: Bens Text wird gezeigt, erst das zweite Speichern ersetzt ihn
  await openBoard(A, url + '?n=1');
  await A.evaluate(async () => (await import('/js/speaker-notes.js')).editNotes('fr1'));
  await A.waitForSelector('.speaker-notes-input');
  await api(B, 'PUT', `/api/boards/${id}/slide-notes/fr1`, { text: 'Bens neuer Stand', rev: 1 });
  await A.type('.speaker-notes-input', ' ergänzt');
  await topButton(A, 'Speichern');
  await waitText(A, 'Bens neuer Stand');
  ok((await A.$eval('.speaker-notes-input', (t) => t.value)).endsWith('ergänzt'), 'Gleichzeitige Änderung: eigener Text bleibt, fremder wird gezeigt');
  await topButton(A, 'Speichern');
  await waitText(A, 'Notizen gespeichert');

  // 4. Vortragsfenster
  await A.evaluate(async () => (await import('/js/core.js')).app.emit('present', null));
  await A.waitForSelector('.modal .form-actions');
  const [popup] = await Promise.all([
    new Promise((r) => A.once('popup', r)),
    (async () => {
      await topButton(A, 'Für alle');
      await A.waitForSelector('#btn-presenter');
      await wait(500);
      await A.click('#btn-presenter');
    })(),
  ]);
  popup.on('pageerror', (e) => errs.push('Vortragsfenster: ' + e.message));
  await popup.waitForFunction(() => document.body.innerText.includes('ergänzt'), { timeout: 8000 });
  const first = await popup.evaluate(() => ({ text: document.body.innerText, bold: !!document.querySelector('.speaker-notes-text b'), padding: getComputedStyle(document.querySelector('.speaker-view')).paddingLeft }));
  ok(first.text.includes('1 / 2') && first.text.includes('Einstieg') && first.text.includes('Als Nächstes: Ausblick'), 'Vortragsfenster: Folie, Nummer und nächste Folie', first);
  ok(!first.bold && first.text.includes('<b>Ziel</b>') && first.padding === '28px', 'Vortragsfenster: Text bleibt Text, Gestaltung geladen', first);
  await popup.keyboard.press('ArrowRight');
  await popup.waitForFunction(() => document.body.innerText.includes('2 / 2'), { timeout: 5000 });
  ok(await A.evaluate(() => document.getElementById('present-bar').innerText.includes('2 / 2')), 'Pfeiltaste im Vortragsfenster blättert auf dem Board');
  // Cleo sieht zu: keine Notizen, kein Knopf, der Server lehnt ab
  await openBoard(C, url);
  ok((await api(C, 'GET', `/api/boards/${id}/slide-notes`)).status === 403, 'Ansehen: Notizen nicht abrufbar');
  ok(!(await C.evaluate(() => document.documentElement.innerHTML.includes('ergänzt'))), 'Ansehen: Notizen stehen nicht auf der Seite');
  const closed = new Promise((r) => popup.once('close', () => r(true)));
  // Neu geladen füllt sich das Fenster wieder, von Hand geschlossen läuft die Präsentation weiter
  await popup.reload();
  await popup.waitForFunction(() => document.body.innerText.includes('2 / 2'), { timeout: 5000 });
  ok(true, 'Vortragsfenster nach dem Neuladen wieder gefüllt');
  // Das Fenster schließt sich schon beim Drücken, das Loslassen der Taste kommt nicht mehr an
  await popup.keyboard.press('Escape').catch(() => {});
  ok(await Promise.race([closed, wait(5000)]), 'Ende der Präsentation schließt das Fenster');
  ok(!(await A.evaluate(() => document.body.classList.contains('presenting'))), 'Präsentation beendet');

  // 5. Entziehen
  // Bens offene Seite lädt mit der neuen Rolle von selbst neu
  await Promise.all([B.waitForNavigation({ waitUntil: 'networkidle2', timeout: 15000 }), api(A, 'PATCH', `/api/boards/${id}/members/${ids.Ben}`, { role: 'editor' })]);
  await B.waitForFunction(async () => (await import('/js/core.js')).app.realRole === 'editor', { timeout: 15000 });
  ok(true, 'Bens Seite lädt mit der neuen Rolle neu');
  ok((await api(B, 'PATCH', `/api/boards/${id}`, { linkAccess: 'view' })).status === 403, 'Ohne Mitbesitz keine Freigabe mehr');
  await api(A, 'DELETE', `/api/boards/${id}`);

  ok(!errs.length, 'Keine Seitenfehler', errs);
  await b.close();
  console.log(f ? `\n${f} FEHLER` : '\nAlles bestanden');
  process.exit(f ? 1 : 0);
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
