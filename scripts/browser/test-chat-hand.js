// Board-Chat (Zähler, Antworten, Reaktionen, Bearbeiten, Löschen, Neuverbinden) und Hand heben, über Stream und Long-Polling
const { launch, login, server, BASE } = require('./lib');
const PASSWORD = 'Gewitter-Laterne-83';
const ADMIN_PASSWORD = 'Rotkehlchen-Wolke-47';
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
      return { status: r.status, body: await r.json().catch(() => null) };
    },
    m,
    u,
    b,
  );
// Wartet, bis die Bedingung im Browser gilt, und meldet das Ergebnis als Prüfung
const until = async (p, what, fn, ...args) => {
  const good = await p.waitForFunction(fn, { timeout: 10000, polling: 100 }, ...args).then(() => true, () => false);
  ok(good, what, good ? undefined : await p.evaluate(() => document.querySelector('#sidepanel')?.innerText.slice(0, 300)));
  return good;
};
const open = async (p, url) => {
  await p.goto(url, { waitUntil: 'load' });
  await p.waitForFunction(async () => (await import('/js/core.js')).app.loaded === true, { timeout: 15000 });
};
const clickButton = (p, sel) => p.evaluate((s) => document.querySelector(s).click(), sel);
const write = async (p, text) => {
  await p.focus('.chat-form textarea');
  await p.keyboard.type(text);
  await p.keyboard.press('Enter');
};
// Aktion an der Nachricht mit diesem Text (act: react, reply, edit, delete)
const act = (p, text, name) => p.evaluate((t, n) => {
  const msg = [...document.querySelectorAll('.chat-msg')].find((x) => x.querySelector('.comment-text')?.textContent.includes(t));
  if (!msg) throw new Error('Keine Nachricht: ' + t);
  const b = msg.querySelector(`[data-act="${n}"]`);
  if (!b) throw new Error(`Keine Aktion ${n} an: ${t}`);
  b.click();
}, text, name);
const has = (p, what, text) => until(p, what, (t) => [...document.querySelectorAll('.chat-msg .comment-text')].some((x) => x.textContent.includes(t)), text);

(async () => {
  const b = await launch();
  const errs = [];
  const person = async (email, pw = PASSWORD) => {
    const page = await (await b.createBrowserContext()).newPage();
    page.on('pageerror', (e) => errs.push(email + ': ' + e.message));
    await login(page, email, pw);
    return page;
  };
  const A = await person('anna@example.org');
  const B = await person('ben@example.org');
  const C = await person('cleo@example.org');
  const id = (await api(A, 'POST', '/api/boards', { name: 'Chatprobe', elements: [{ id: 'rahmen1', type: 'frame', x: 0, y: 0, w: 800, h: 500, title: 'Folie', z: 1 }] })).body.id;
  await api(A, 'POST', `/api/boards/${id}/members`, { email: 'ben@example.org', role: 'commenter', notify: false });
  await api(A, 'POST', `/api/boards/${id}/members`, { email: 'cleo@example.org', role: 'viewer', notify: false });
  const url = `${BASE}/board/${id}`;
  await open(A, url);
  await open(B, url + '?transport=poll');
  await open(C, url);

  console.log('=== Schreiben, Zähler und Erwähnung');
  await clickButton(B, '#btn-chat');
  await B.waitForSelector('.chat-form textarea');
  await write(B, 'Hallo @Anna, siehe www.example.org. <b>fett</b>');
  await has(B, 'Eigene Nachricht erscheint', '<b>fett</b>');
  ok(!(await B.$('.chat-msg .comment-text b')), 'HTML bleibt Text');
  ok((await B.$eval('.chat-msg .comment-text a', (a) => [a.href, a.rel, a.textContent].join('|'))) === 'https://www.example.org/|noopener noreferrer|www.example.org', 'Link ohne Satzzeichen, in neuem Tab ohne Verweis', await B.$eval('.chat-msg .comment-text a', (a) => a.outerHTML));
  // Die Nachricht erreicht alle, bevor der Hinweis angelegt ist und die Antwort das Feld leert
  await until(B, 'Eingabefeld ist wieder leer', () => document.querySelector('.chat-form textarea').value === '');
  await until(A, 'Zähler am Knopf zeigt eine ungelesene Nachricht', () => document.querySelector('#btn-chat .bell-badge:not(.hidden)')?.textContent === '1');
  ok(/1 ungelesene/.test(await A.$eval('#btn-chat', (x) => x.getAttribute('aria-label'))), 'Zähler steht auch im Namen des Knopfes');
  await until(A, 'Anna ist über die Erwähnung benachrichtigt', async (id) => (await (await fetch('/api/notifications', { headers: { 'X-Vibeboard': '1' } })).json()).items.some((n) => n.kind === 'chat_mention' && n.boardId === id), id);
  await clickButton(A, '#btn-chat');
  await has(A, 'Anna liest die Nachricht', 'Hallo @Anna');
  ok(!!(await A.$('.chat-msg .mention.me')), 'Eigene Erwähnung ist hervorgehoben');
  await until(A, 'Öffnen setzt den Zähler zurück', () => document.querySelector('#btn-chat .bell-badge').classList.contains('hidden'));
  await wait(1500);
  ok((await api(A, 'GET', '/api/notifications')).body.items.filter((n) => n.boardId === id && !n.read).length === 0, 'Der Hinweis in der Glocke gilt damit als gelesen');

  console.log('=== Antworten, reagieren, bearbeiten, löschen');
  await act(A, 'Hallo @Anna', 'reply');
  await A.waitForSelector('.chat-mode:not(.hidden)');
  await write(A, 'Gern geschehen');
  await until(B, 'Ben sieht die Antwort mit Bezug', () => [...document.querySelectorAll('.chat-msg')].some((m) => m.textContent.includes('Gern geschehen') && m.querySelector('.chat-quote')?.textContent.includes('Hallo @Anna')));
  await act(B, 'Gern geschehen', 'react');
  await B.waitForSelector('.chat-react .emoji-btn');
  await clickButton(B, '.chat-react .emoji-btn');
  await until(A, 'Reaktion erscheint mit Zahl und Namen', () => [...document.querySelectorAll('.chat-chip')].some((c) => c.textContent === '👍 1' && c.title === 'Ben'));
  await act(B, 'Hallo @Anna', 'edit');
  await B.$eval('.chat-form textarea', (t) => (t.value = ''));
  await write(B, 'Geänderter Text');
  await until(A, 'Änderung erscheint, auch im Zitat', () => [...document.querySelectorAll('.chat-msg')].some((m) => m.textContent.includes('Geänderter Text') && m.textContent.includes('(bearbeitet)'))
    && document.querySelector('.chat-quote').textContent.includes('Geänderter Text'));
  ok(!(await B.evaluate(() => [...document.querySelectorAll('.chat-msg:not(.mine)')].some((m) => m.querySelector('[data-act="edit"], [data-act="delete"]')))), 'Fremde Nachrichten kann Ben weder bearbeiten noch löschen');
  await act(A, 'Geänderter Text', 'delete');
  await A.waitForSelector('.modal .btn.danger');
  await clickButton(A, '.modal .btn.danger');
  await until(B, 'Gelöschte Nachricht verschwindet samt Zitat', () => !document.querySelector('#sidepanel').textContent.includes('Geänderter Text') && !!document.querySelector('.chat-msg.deleted'));

  console.log('=== Mitlesen');
  await clickButton(C, '#btn-chat');
  await has(C, 'Betrachterin liest mit', 'Gern geschehen');
  ok(!(await C.$('.chat-form')) && !(await C.$('.chat-acts')) && !!(await C.$('.chat-note')), 'Betrachterin hat kein Eingabefeld, sondern einen Hinweis');

  console.log('=== Entwurf, Seiten und Direktlink');
  await B.focus('.chat-form textarea');
  await B.keyboard.type('Angefangen');
  await clickButton(B, '#btn-chat');
  await clickButton(B, '#btn-chat');
  ok((await B.$eval('.chat-form textarea', (t) => t.value)) === 'Angefangen', 'Entwurf bleibt beim Schließen des Panels erhalten');
  await B.$eval('.chat-form textarea', (t) => (t.value = ''));
  // Zwei Personen, damit die Mengenbegrenzung nicht greift
  const first = (await api(A, 'POST', `/api/boards/${id}/chat`, { text: 'Zeile A0' })).body.msg.id;
  for (let i = 1; i < 32; i++) {
    await api(A, 'POST', `/api/boards/${id}/chat`, { text: `Zeile A${i}` });
    await api(B, 'POST', `/api/boards/${id}/chat`, { text: `Zeile B${i}` });
  }
  await open(C, `${url}?neu=1#chat=${first}`);
  await until(C, 'Direktlink lädt ältere Nachrichten nach und springt hin', (n) => document.activeElement?.dataset?.msg === String(n), first);
  ok(!(await C.evaluate(() => location.hash)), 'Die Adresse ist danach wieder sauber');

  console.log('=== Neu verbinden');
  await wait(1500);
  await A.setOfflineMode(true);
  await api(B, 'POST', `/api/boards/${id}/chat`, { text: 'Während der Unterbrechung' });
  await A.focus('.chat-form textarea');
  await A.keyboard.type('Offline geschrieben');
  await A.keyboard.press('Enter');
  await wait(1000);
  ok((await A.$eval('.chat-form textarea', (t) => t.value)) === 'Offline geschrieben', 'Ohne Verbindung bleibt der Text im Feld stehen');
  await A.setOfflineMode(false);
  server('restart');
  for (let i = 0; i < 60 && !(await api(B, 'GET', '/api/auth/me').catch(() => ({}))).body?.user; i++) await wait(500);
  await A.waitForFunction(async () => (await import('/js/core.js')).app.sync.connected, { timeout: 60000, polling: 500 });
  await has(A, 'Verpasste Nachricht ist nach dem Verbinden da', 'Während der Unterbrechung');
  await A.focus('.chat-form textarea');
  await A.keyboard.press('Enter');
  await has(B, 'Erneut gesendet kommt sie an', 'Offline geschrieben');
  await wait(1000);
  ok((await api(A, 'GET', `/api/boards/${id}/chat`)).body.messages.filter((m) => m.text === 'Offline geschrieben').length === 1, 'und zwar genau einmal');

  console.log('=== Hand heben');
  for (const p of [B, C]) await p.waitForFunction(async () => (await import('/js/core.js')).app.sync.connected, { timeout: 60000, polling: 500 });
  await clickButton(C, '#btn-hand');
  await until(C, 'Betrachterin hat die Hand gehoben', () => document.querySelector('#btn-hand').getAttribute('aria-pressed') === 'true');
  await clickButton(B, '#btn-hand');
  await until(A, 'Besitzerin sieht beide Hände in der Reihenfolge', () => [...document.querySelectorAll('#hands-panel:not(.hidden) .hands-name')].map((x) => x.textContent).join() === 'Cleo,Ben');
  ok((await A.$$eval('#avatars .hand-badge', (l) => l.map((x) => x.textContent).join())) === '✋1,✋2', 'Teilnehmerliste zeigt Hand und Platz');
  ok(await B.$eval('#hands-panel', (x) => x.classList.contains('hidden')), 'Teilnehmende sehen die Liste nicht, nur das Zeichen am Avatar');
  const D = await person('admin@test.example', ADMIN_PASSWORD);
  await api(A, 'POST', `/api/boards/${id}/members`, { email: 'admin@test.example', role: 'editor', notify: false });
  await open(D, url);
  await until(D, 'Wer später kommt, sieht die Hände', () => document.querySelectorAll('#avatars .hand-badge').length === 2);
  await clickButton(A, '#hands-panel .hands-list button');
  await until(C, 'Besitzerin senkt die Hand der Betrachterin', () => document.querySelector('#btn-hand').getAttribute('aria-pressed') === 'false' && document.body.innerText.includes('Deine Hand wurde gesenkt.'));
  await until(A, 'Ben rückt auf', () => [...document.querySelectorAll('#hands-panel .hands-name')].map((x) => x.textContent).join() === 'Ben');
  // Wer nach dem Neustart über Long-Polling verbunden ist und zwischen zwei Abfragen geht, gilt dem Server erst nach einigen Sekunden ohne neue Abfrage als gegangen
  const via = await B.evaluate(async () => (await import('/js/core.js')).app.sync.transport);
  await B.goto('about:blank');
  if (via === 'poll') await A.waitForFunction(() => document.querySelector('#hands-panel').classList.contains('hidden'), { timeout: 30000, polling: 250 }).catch(() => {});
  await until(A, `Beim Verlassen entfällt die Hand (${via})`, () => document.querySelector('#hands-panel').classList.contains('hidden'));

  console.log('=== Gast');
  await C.close();
  const { body: link } = await api(A, 'POST', `/api/boards/${id}/guest-links`, { role: 'viewer', days: 1 });
  const G = await (await b.createBrowserContext()).newPage();
  G.on('pageerror', (e) => errs.push('Gast: ' + e.message));
  await G.goto(`${BASE}/g/${link.token}`, { waitUntil: 'networkidle0' });
  await G.type('input[type=text]', 'Gerda');
  await G.click('input[type=checkbox]');
  await Promise.all([G.waitForNavigation({ waitUntil: 'load' }), G.keyboard.press('Enter')]);
  await G.waitForSelector('#btn-hand', { timeout: 15000 });
  await G.waitForFunction(async () => (await import('/js/core.js')).app.loaded === true, { timeout: 15000 });
  await clickButton(G, '#btn-hand');
  await until(A, 'Hand eines Gastes erscheint mit seinem Namen', () => document.querySelector('#hands-panel:not(.hidden) .hands-name')?.textContent.startsWith('Gerda'));

  ok(!errs.length, 'keine Skriptfehler', errs);
  await b.close();
  console.log(f ? f + ' FEHLER' : 'ALLE OK');
})().catch((e) => {
  console.log('ABBRUCH', e);
  process.exit(1);
});
