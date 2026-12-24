// Board auf einem Display ohne Anmeldung, Standardansicht mit Fokus und Notizfeld zum Board: Bedienung mit zwei Personen und einem Gerät
const { launch, BASE, boardMenu, roleArrived } = require('./lib');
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
const core = (p, fn, ...a) => p.evaluate(`import('/js/core.js').then((c) => (${fn.toString()})(c, ...${JSON.stringify(a)}))`);
const click = (p, sel, text = '') => p.evaluate((sel, text) => {
  const n = [...document.querySelectorAll(sel)].filter((x) => x.textContent.includes(text)).pop();
  if (!n) throw new Error('fehlt: ' + sel + ' ' + text);
  n.click();
}, sel, text);
const choose = (p, sel, value) => p.evaluate((sel, value) => {
  const s = document.querySelector(sel);
  s.value = value;
  s.dispatchEvent(new Event('change', { bubbles: true }));
}, sel, value);
const ADMIN = ['admin@test.example', 'Rotkehlchen-Wolke-47'], BEN = ['ben@example.org', 'Gewitter-Laterne-83'];

(async () => {
  const b = await launch();
  const errs = [];
  const A = await b.newPage();
  await login(A, ...ADMIN);
  const B = await (await b.createBrowserContext()).newPage();
  await login(B, ...BEN);
  const D = await (await b.createBrowserContext()).newPage();
  for (const [n, p] of [['A', A], ['B', B], ['D', D]]) p.on('pageerror', (e) => errs.push(`${n} ${e.message}`));
  const ben = (await api(B, 'GET', '/api/auth/me')).body.user.id;
  await api(A, 'PUT', '/api/admin/settings', { collab: { boardDisplays: true } });
  const id = (await api(A, 'POST', '/api/boards', { name: 'Quartal', elements: [
    { id: 'f1', type: 'frame', x: 0, y: 0, w: 600, h: 400, title: 'Ziele', z: 0 },
    { id: 'n1', type: 'sticky', x: 60, y: 60, w: 160, h: 160, text: 'Schneller liefern', z: 1 },
    { id: 'n2', type: 'sticky', x: 2000, y: 60, w: 160, h: 160, text: 'Ganz woanders', z: 2 },
    { id: 'k1', type: 'card', x: 1000, y: 0, w: 250, h: 150, title: 'Aufgabe eins', status: 'Offen', z: 3 },
  ] })).body.id;
  await api(A, 'POST', `/api/boards/${id}/members`, { email: BEN[0], role: 'editor', notify: false });
  const url = `${BASE}/board/${id}`;
  // Zuerst eine leere Seite: Derselbe Pfad mit anderem # lädt sonst nicht neu
  const openBoard = async (p, hash = '') => {
    await p.bringToFront();
    await p.goto('about:blank');
    await p.goto(url + hash, { waitUntil: 'load' });
    await until(p, 'Board geladen', async () => {
      const { app } = await import('/js/core.js');
      return app.loaded === true && app.els.size >= 3 && !!app.sync?.connected;
    });
  };

  /* ---- Display ---- */
  await D.goto(BASE + '/display', { waitUntil: 'load' });
  await until(D, 'Display zeigt einen Code', () => /^[2-9A-Z]{4}-[2-9A-Z]{4}$/.test(document.querySelector('#display-code').textContent));
  const code = await D.evaluate(() => document.querySelector('#display-code').textContent);
  await openBoard(A, '#share');
  await until(A, 'Teilen-Dialog bietet das Display an', () => !!document.querySelector('#display-share .display-form'));
  ok(await A.evaluate(() => !document.querySelector('#display-share form').checkValidity() && document.querySelector('#display-share').textContent.includes('Codes aus einer Nachricht')), 'ohne Bestätigung geht nichts, und der Hinweis steht da');
  await A.evaluate((code) => {
    const form = document.querySelector('#display-share form');
    form.querySelector('[aria-label="Code vom Display"]').value = code.toLowerCase();
    form.querySelector('#display-sure').checked = true;
    form.requestSubmit();
  }, code);
  await D.bringToFront();
  await until(D, 'Display zeigt das Board', () => (document.querySelector('#embed-stage svg')?.textContent || '').includes('Schneller') && document.querySelector('#embed-name').textContent === 'Quartal');
  ok(await D.evaluate(() => document.querySelector('#display-pair').classList.contains('hidden') && !document.cookie), 'Code ist weg, kein Cookie');
  await D.reload({ waitUntil: 'load' });
  await until(D, 'nach dem Neuladen weiter verbunden', () => (document.querySelector('#embed-stage svg')?.textContent || '').includes('Schneller'));
  // Störungen: fremdes 404, unbrauchbare Antwort, hängende Verbindung
  const visible = () => (document.querySelector('#embed-stage svg')?.textContent || '').includes('Schneller');
  await D.evaluate(() => {
    window.realFetch = window.fetch;
    window.asked = 0;
    window.fetch = async () => {
      window.asked++;
      return new Response('<h1>404</h1>', { status: 404 });
    };
  });
  await until(D, 'mehrmals fremdes 404', () => window.asked >= 2);
  ok(await D.evaluate(visible), 'ein fremdes 404 beendet die Anzeige nicht');
  await D.evaluate(() => {
    window.fetch = async () => new Response('{"name":"Kaputt"}', { status: 200 });
  });
  await until(D, 'nicht darstellbar: Anzeige leer, mit Hinweis', () => !document.querySelector('#embed-stage svg') && document.querySelector('#embed-name').textContent === '' && document.querySelector('#display-text').textContent.includes('lässt sich gerade nicht anzeigen'));
  await D.evaluate(() => {
    window.fetch = window.realFetch;
  });
  await until(D, 'versucht es von selbst weiter', visible);
  await D.evaluate(() => {
    window.realNow = Date.now;
    window.fetch = () => new Promise(() => {});
    Date.now = () => window.realNow() + 61000;
  });
  await until(D, 'Abfrage hängt: Anzeige leert sich trotzdem', () => !document.querySelector('#embed-stage svg') && !document.querySelector('#display-pair').classList.contains('hidden'));
  await D.evaluate(() => {
    Date.now = window.realNow;
    window.fetch = window.realFetch;
  });
  await until(D, 'danach wieder verbunden', visible);
  await A.bringToFront();
  await until(A, 'Dialog nennt das verbundene Display', () => document.querySelectorAll('#display-share .member').length === 1);
  await click(A, '#display-share .btn.danger', 'Trennen');
  await until(A, 'getrennt', () => document.querySelectorAll('#display-share .member').length === 0);
  await D.bringToFront();
  await until(D, 'Display zeigt nichts mehr', () => !document.querySelector('#embed-stage svg') && document.querySelector('#embed-name').textContent === '' && document.querySelector('#display-text').textContent.includes('beendet'));
  await click(D, '#display-new');
  await until(D, 'neuer Code auf Knopfdruck', (old) => /^[2-9A-Z]{4}-/.test(document.querySelector('#display-code').textContent) && document.querySelector('#display-code').textContent !== old, code);
  await D.close();

  /* ---- Standardansicht ---- */
  await openBoard(A);
  await boardMenu(A, 'Startansicht', 'Standardansicht');
  await until(A, 'Dialog zur Standardansicht', () => !!document.querySelector('#start-what'));
  await choose(A, '#start-what', 'frame');
  ok(await A.evaluate(() => document.querySelector('.modal').textContent.includes('kein Zugriffsschutz')), 'Dialog nennt den Fokus eine Anzeige');
  await A.evaluate(() => {
    document.querySelector('#start-focus').checked = true;
    document.querySelector('#start-what').form.requestSubmit();
  });
  await until(A, 'festgelegt', async () => JSON.stringify((await import('/js/core.js')).app.session.startView) === '{"frame":"f1","focus":true}');
  const focused = () => document.body.classList.contains('presenting') && !!document.querySelector('#present-bar #btn-whole-board');
  await openBoard(B);
  await until(B, 'Board öffnet sich im Fokus', focused);
  await click(B, '#present-bar #btn-whole-board');
  await until(B, 'ein Klick zeigt das ganze Board', () => !document.body.classList.contains('presenting'));
  await B.evaluate(() => document.getElementById('btn-board-menu').click());
  await until(B, 'Boardmenü offen', () => [...document.querySelectorAll('.popover .mi-label')].some((x) => x.textContent === 'Startansicht'));
  await click(B, '.popover [role^=menuitem]', 'Startansicht');
  await until(B, 'Bearbeitende können sie nur aufrufen', () => {
    const items = [...document.querySelectorAll('.popover .mi-label')].map((x) => x.textContent);
    return items.includes('Zur Standardansicht') && !items.some((x) => /als Startansicht|entfernen|Standardansicht …/.test(x));
  });
  await openBoard(B, '#el=n2');
  await until(B, 'ein Link auf ein Element geht vor', async () => (await import('/js/core.js')).app.sel.has('n2') || !!location.hash);
  ok(!(await B.evaluate(focused)), 'dabei kein Fokus');
  const setStart = (v) => core(A, (c, v) => c.app.sync.op({ op: 'startView', startView: v }), v);
  const known = (v) => until(A, 'gespeichert', async (v) => {
    const { app } = await import('/js/core.js');
    return JSON.stringify(app.session.startView) === v && !app.sync.pending;
  }, JSON.stringify(v));
  await A.bringToFront();
  await setStart({ view: 'kanban', focus: true });
  await known({ view: 'kanban', focus: true });
  await openBoard(B);
  await until(B, 'Kanban im Fokus', () => !!document.querySelector('.modal-back.focus .card-views') && document.querySelectorAll('.modal-back.focus [role=tab]').length === 1);
  await click(B, '.modal-back.focus #btn-whole-board');
  await until(B, 'danach das ganze Board', () => !document.querySelector('.modal-back'));
  // Der Frame verschwindet: Das Board öffnet sich wie sonst und sagt nichts dazu
  await A.bringToFront();
  await setStart({ frame: 'f1', focus: true });
  await known({ frame: 'f1', focus: true });
  await openBoard(B);
  await until(B, 'wieder im Fokus', focused);
  await A.bringToFront();
  await core(A, (c) => c.act(() => c.deleteEls(['f1'])));
  await B.bringToFront();
  await until(B, 'gelöschter Frame beendet den Fokus', () => !document.body.classList.contains('presenting'));
  await openBoard(B);
  await B.evaluate(() => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done))));
  ok(await B.evaluate(() => !document.body.classList.contains('presenting') && !document.querySelector('.modal-back')), 'öffnet danach normal');
  await A.bringToFront();
  await setStart(null);

  /* ---- Notizfeld ---- */
  const text = (p) => p.evaluate(() => document.querySelector('#board-notes').value);
  for (const p of [A, B]) {
    await p.bringToFront();
    await boardMenu(p, 'Notizen zum Board');
    await until(p, 'Notizfeld offen', () => !!document.querySelector('#sidepanel #board-notes'));
  }
  await A.bringToFront();
  await A.focus('#board-notes');
  await A.keyboard.type('Ziele des Quartals');
  await until(A, 'gespeichert', () => document.querySelector('#board-notes-state').textContent === 'Gespeichert');
  await B.bringToFront();
  await until(B, 'zweite Person liest mit', () => document.querySelector('#board-notes').value === 'Ziele des Quartals');
  // Beide schreiben, bevor sie voneinander wissen
  await B.focus('#board-notes');
  await B.evaluate(() => document.querySelector('#board-notes').setSelectionRange(18, 18));
  await A.evaluate(() => document.querySelector('#board-notes').setSelectionRange(0, 0));
  await B.keyboard.type(' sind klar');
  await A.bringToFront();
  await A.focus('#board-notes');
  await A.keyboard.type('Die ');
  for (const p of [A, B]) {
    await p.bringToFront();
    await until(p, 'beide Eingaben bleiben erhalten', () => document.querySelector('#board-notes').value === 'Die Ziele des Quartals sind klar');
  }
  // Rückgängig nimmt nur Eigenes zurück
  await A.bringToFront();
  await A.focus('#board-notes');
  await A.keyboard.down('Control');
  await A.keyboard.press('z');
  await A.keyboard.up('Control');
  await until(A, 'Rückgängig lässt die andere Eingabe stehen', () => /sind klar$/.test(document.querySelector('#board-notes').value) && !document.querySelector('#board-notes').value.startsWith('Die '));
  ok((await text(A)).includes('sind klar'), 'Text nach Rückgängig', await text(A));
  // Formatieren und auf ein Element verweisen
  await A.evaluate(() => document.querySelector('#board-notes').setSelectionRange(0, 5));
  await click(A, '.board-notes-tools [data-format=b]');
  await core(A, (c) => c.setSelection(['n1']));
  await A.evaluate(() => {
    const n = document.querySelector('#board-notes');
    n.setSelectionRange(n.value.length, n.value.length);
  });
  await click(A, '#board-notes-element');
  await B.bringToFront();
  await until(B, 'Fett und Verweis kommen an', () => [...document.querySelectorAll('#board-notes span')].some((s) => s.style.fontWeight === 'bold') && [...document.querySelectorAll('.board-notes-refs .btn')].some((x) => x.textContent === 'Notiz: Schneller liefern'));
  // Der Titel steht nur in der Anzeige, nie im Text
  ok(await B.evaluate(() => [...document.querySelectorAll('#board-notes span')].some((s) => s.dataset.target === '(Schneller liefern)') && !document.querySelector('#board-notes').value.includes('Schneller') && !document.querySelector('#board-notes').textContent.includes('Schneller')), 'Titel des Ziels nur gezeichnet');
  await core(A, (c) => c.act(() => c.updateEl('n1', { text: 'Noch schneller' })));
  await until(B, 'neuer Titel erscheint von selbst', () => [...document.querySelectorAll('#board-notes span')].some((s) => s.dataset.target === '(Noch schneller)'));
  await click(B, '.board-notes-refs .btn', 'Noch schneller');
  await until(B, 'Verweis springt zum Element', async () => (await import('/js/core.js')).app.sel.has('n1'));
  // Nur ansehen: lesen mit Links, ohne Feld
  await api(A, 'PATCH', `/api/boards/${id}/members/${ben}`, { role: 'viewer' });
  await B.bringToFront();
  await roleArrived(B, 'viewer');
  await boardMenu(B, 'Notizen zum Board');
  await until(B, 'wer nur ansieht, liest den Text mit Verweis', () => !!document.querySelector('#board-notes-read a') && !document.querySelector('#sidepanel #board-notes') && document.querySelector('#board-notes-read').textContent.includes('sind klar'));
  await until(A, 'alles gespeichert', () => document.querySelector('#board-notes-state').textContent === 'Gespeichert');
  await openBoard(A);
  await boardMenu(A, 'Notizen zum Board');
  await until(A, 'nach dem Neuladen steht alles da', () => (document.querySelector('#sidepanel #board-notes')?.value || '').includes('sind klar Notiz'));
  // An zwei Stellen schreiben, während jemand anderes dazwischen etwas ändert
  await api(A, 'PATCH', `/api/boards/${id}/members/${ben}`, { role: 'editor' });
  await B.bringToFront();
  await roleArrived(B, 'editor');
  await boardMenu(B, 'Notizen zum Board');
  await until(B, 'Notizfeld wieder zum Schreiben', () => (document.querySelector('#sidepanel #board-notes')?.value || '').includes('sind klar'));
  const typeAt = (p, word) => p.evaluate((word) => {
    const n = document.querySelector('#board-notes'), at = n.value.indexOf(word);
    n.focus();
    n.setRangeText('#', at, at);
    n.dispatchEvent(new Event('input', { bubbles: true }));
  }, word);
  await typeAt(A, 'Ziele');
  await typeAt(B, 'Quartals');
  await typeAt(A, 'klar');
  for (const p of [A, B]) {
    await p.bringToFront();
    await until(p, 'zwei Stellen und die fremde dazwischen', () => document.querySelector('#board-notes').value.includes('#Ziele des #Quartals sind #klar') && document.querySelector('#board-notes-state').textContent === 'Gespeichert');
  }

  /* ---- Administration: Ein Kennwort für Links beendet Displays, das sagt eine Rückfrage ---- */
  await A.bringToFront();
  await A.goto(BASE + '/admin#collab', { waitUntil: 'load' });
  await until(A, 'Einstellungen geladen', () => document.querySelector('#board-displays')?.checked === true);
  await A.evaluate(() => {
    const box = document.querySelector('#link-password-required');
    box.checked = true;
    box.form.requestSubmit();
  });
  await until(A, 'Rückfrage nennt die Displays', () => (document.querySelector('.modal')?.textContent || '').includes('Alle verbundenen Displays werden getrennt'));
  await click(A, '.modal .btn', 'Abbrechen');
  await until(A, 'Rückfrage geschlossen', () => !document.querySelector('.modal'));
  ok((await api(A, 'GET', '/api/admin/settings')).body.collab?.linkPasswordRequired === false, 'Abbrechen ändert nichts');

  await api(A, 'PUT', '/api/admin/settings', { collab: { boardDisplays: false } });
  ok(!errs.length, 'keine Skriptfehler', errs);
  await b.close();
  console.log(f ? `FAIL ${f}` : 'alles bestanden');
  process.exit(f ? 1 : 0);
})().catch((e) => {
  console.error('FAIL Abbruch', e);
  process.exit(1);
});
