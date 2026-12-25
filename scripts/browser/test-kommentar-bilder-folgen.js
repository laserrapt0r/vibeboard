// Bilder in Kommentaren (Datei wählen, einfügen, ziehen) und Threads folgen
const { launch, login, BASE, FIXTURES } = require('./lib');
let f = 0;
const ok = (c, m, x) => {
  console.log((c ? 'ok  ' : 'FAIL') + ' ' + m + (c || x === undefined ? '' : ' → ' + JSON.stringify(x)?.slice(0, 600)));
  if (!c) f++;
};
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const ev = (p, fn, ...a) => p.evaluate(fn, ...a);
const api = (p, m, u, b) => ev(p, async (m, u, b) => {
  const r = await fetch(u, { method: m, headers: { 'Content-Type': 'application/json', 'X-Vibeboard': '1' }, body: b ? JSON.stringify(b) : undefined });
  return { status: r.status, body: await r.json().catch(() => null) };
}, m, u, b);
const until = async (fn, ms = 8000) => {
  for (const end = Date.now() + ms; Date.now() < end; await wait(100)) if (await fn()) return true;
  return false;
};
const comments = (p) => ev(p, async () => JSON.parse(JSON.stringify([...(await import('/js/core.js')).app.els.values()].filter((e) => e.type === 'comment'))));
const openPop = (p, id) => ev(p, async (id) => (await import('/js/core.js')).app.emit('openComment', id), id);
const has = (p, sel) => ev(p, (sel) => !!document.querySelector(sel), sel);
const label = (p, sel) => ev(p, (sel) => document.querySelector(sel)?.getAttribute('aria-label') || '', sel);
const ready = (p, n) => until(() => ev(p, (n) => document.querySelectorAll('.comment-attach-item:not(.busy)').length === n && !document.querySelector('.comment-attach-item.busy'), n));
// Bild aus der Zwischenablage bzw. gezogen: 3000 × 1500 Pixel, also größer als erlaubt
const give = (p, kind, at = '.comment-pop textarea') => ev(p, async (kind, at) => {
  const c = document.createElement('canvas');
  c.width = 3000;
  c.height = 1500;
  c.getContext('2d').fillRect(0, 0, 3000, 1500);
  const blob = await new Promise((r) => c.toBlob(r, 'image/jpeg'));
  const data = new DataTransfer();
  data.items.add(new File([blob], 'foto.jpg', { type: 'image/jpeg' }));
  const target = document.querySelector(at);
  target.dispatchEvent(kind === 'paste' ? new ClipboardEvent('paste', { clipboardData: data, bubbles: true, cancelable: true }) : new DragEvent('drop', { dataTransfer: data, bubbles: true, cancelable: true }));
}, kind, at);

(async () => {
  const b = await launch();
  const errs = [];
  const person = async (mail, pw) => {
    const p = await (await b.createBrowserContext()).newPage();
    await login(p, mail, pw);
    p.on('pageerror', (e) => errs.push(`${mail} ${e.message}`));
    return p;
  };
  const A = await person('admin@test.example', 'Rotkehlchen-Wolke-47');
  const B = await person('anna@example.org', 'Gewitter-Laterne-83');
  const id = (await api(A, 'POST', '/api/boards', { name: 'Bilder', elements: [{ id: 'n1', type: 'sticky', x: 0, y: 0, w: 200, h: 200, text: 'Ziel', z: 1 }] })).body.id;
  await api(A, 'POST', `/api/boards/${id}/members`, { email: 'anna@example.org', role: 'viewer', notify: false });
  for (const p of [A, B]) {
    await p.goto(`${BASE}/board/${id}`, { waitUntil: 'load' });
    await until(() => ev(p, async () => (await import('/js/core.js')).app.els.has('n1')));
  }
  await A.bringToFront();

  console.log('=== Bilder anhängen');
  await ev(A, async () => (await import('/js/core.js')).newComment({ x: 300, y: 100 }));
  ok(await until(() => has(A, '.comment-pop textarea')), 'Kommentarfenster offen');
  const picker = await A.$('.comment-pop input[type=file]');
  await picker.uploadFile(FIXTURES + 'foto.png');
  ok(await ready(A, 1), 'Bild aus einer Datei hochgeladen');
  await give(A, 'paste', '.comment-pop .comment-head');
  ok(await ready(A, 2), 'Bild eingefügt');
  await give(A, 'drop');
  ok(await ready(A, 3), 'Bild auf das Fenster gezogen');
  ok((await ev(A, async () => [...(await import('/js/core.js')).app.els.values()].filter((e) => e.type === 'image').length)) === 0, 'Einfügen und Ziehen legt kein Bild auf das Board');
  await ev(A, () => document.querySelectorAll('.comment-attach-item .icon-btn')[2].click());
  ok(await ready(A, 2), 'Bild wieder entfernt');
  await A.mouse.click(1100, 780);
  ok(await has(A, '.comment-attach-item'), 'Klick daneben verwirft angehängte Bilder nicht');
  await ev(A, () => document.querySelector('.comment-pop .btn.primary').click());
  ok(await until(async () => (await comments(B))[0]?.thread?.[0]?.images?.length === 2), 'Beitrag nur mit Bildern kommt bei anderen an', await comments(B));
  const c1 = (await comments(B))[0];
  ok(c1.thread[0].text === '' && c1.thread[0].images[1].w === 1800 && c1.thread[0].images[1].h === 900, 'Großes Bild verkleinert', c1.thread[0]);
  ok(!(await has(A, '.comment-attach-item')), 'Vorschau nach dem Senden leer');

  console.log('=== Bilder ansehen');
  await B.bringToFront();
  await openPop(B, c1.id);
  ok(await until(() => ev(B, () => {
    const l = [...document.querySelectorAll('.comment-pop .comment-image img')];
    return l.length === 2 && l.every((i) => i.complete && i.naturalWidth > 0);
  })), 'Bilder sind auch für Betrachter zu sehen');
  ok(!(await has(B, '.comment-pop input[type=file]')), 'Betrachter können nichts anhängen');
  await ev(B, () => document.querySelector('.comment-pop .comment-image').click());
  ok(await until(() => has(B, '.modal .comment-image-full')), 'Klick zeigt das Bild groß');
  await B.mouse.click(5, 5);
  await until(async () => !(await has(B, '.modal')));
  ok(!(await has(B, '.modal')) && (await has(B, '.comment-pop')), 'Schließen lässt den Kommentar offen');

  console.log('=== Folgen');
  ok(await until(async () => (await label(B, '.comment-follow')) === 'Diesem Thread folgen'), 'Unbeteiligte folgen nicht von selbst', await label(B, '.comment-follow'));
  await ev(B, () => document.querySelector('.comment-follow').click());
  ok(await until(async () => (await label(B, '.comment-follow')) === 'Diesem Thread nicht mehr folgen'), 'Thread gefolgt');
  await A.bringToFront();
  await openPop(A, c1.id);
  ok(await until(async () => (await label(A, '.comment-follow')) === 'Diesem Thread nicht mehr folgen'), 'Wer geschrieben hat, folgt von selbst');
  await A.click('.comment-pop textarea');
  await A.keyboard.type('Antwort für alle');
  await A.keyboard.press('Enter');
  ok(await until(() => ev(B, () => /hat geantwortet.*Antwort für alle/.test(document.getElementById('toast')?.textContent || ''))), 'Folgende erfahren sofort von der Antwort');
  await B.bringToFront();
  await ev(B, async () => (await import('/js/ui.js')).toggleSidePanel('comments'));
  ok(await until(() => has(B, '.comment-follow-all input')), 'Auswahl für alle Kommentare im Panel');
  await ev(B, () => document.querySelector('.comment-follow-all input').click());
  ok(await until(async () => (await api(B, 'GET', `/api/boards/${id}/comment-follows`)).body.all === true), 'Allen Threads gefolgt');
  await A.bringToFront();
  await ev(A, () => document.querySelector('.comment-pop .icon-btn[aria-label="Schließen"]')?.click());
  await ev(A, async () => (await import('/js/core.js')).newComment({ x: 300, y: 400 }));
  await until(() => has(A, '.comment-pop textarea'));
  await A.click('.comment-pop textarea');
  await A.keyboard.type('Ganz neu');
  await A.keyboard.press('Enter');
  ok(await until(() => ev(B, () => /hat einen Kommentar geschrieben.*Ganz neu/.test(document.getElementById('toast')?.textContent || ''))), 'Neuer Kommentar wird gemeldet');

  console.log('=== Abgelehnter Beitrag');
  // Unterwegs verlängert: Der Server lehnt den Beitrag ab, wie er es bei jedem zu langen tut
  await ev(A, () => {
    const real = window.fetch;
    window.fetch = (u, o) => {
      if (!String(u).endsWith('/ops') || !/"text":"Bleibt da"/.test(o?.body)) return real(u, o);
      window.fetch = real;
      return real(u, { ...o, body: o.body.replace('"text":"Bleibt da"', `"text":"${'x'.repeat(5001)}"`) });
    };
  });
  await openPop(A, c1.id);
  const thread = async () => (await comments(A)).find((x) => x.id === c1.id).thread.length, before = await thread();
  await A.click('.comment-pop textarea');
  await A.keyboard.type('Bleibt da');
  await A.keyboard.press('Enter');
  ok(await until(() => ev(A, () => document.querySelector('.comment-pop textarea')?.value === 'Bleibt da')), 'Der Text steht wieder im Feld');
  ok(await until(async () => (await thread()) === before), 'und nicht im Verlauf');
  await A.click('.comment-pop textarea');
  await A.keyboard.press('Enter');
  ok(await until(async () => (await comments(B)).find((x) => x.id === c1.id).thread.at(-1).text === 'Bleibt da'), 'Noch einmal gesendet kommt er an');

  console.log('=== Panel mit der Tastatur');
  await ev(A, () => document.querySelector('.comment-pop .icon-btn[aria-label="Schließen"]')?.click());
  await ev(A, async () => (await import('/js/ui.js')).toggleSidePanel('comments'));
  await until(() => has(A, '.comment-card button.comment-text'));
  await A.focus('.comment-card button.comment-text');
  await ev(A, async () => (await import('/js/ui.js')).renderSidePanel());
  ok(await ev(A, () => document.activeElement.matches('.comment-card button.comment-text')), 'Ein Neuaufbau nimmt den Fokus nicht weg');
  await A.keyboard.press('Enter');
  ok(await until(() => ev(A, () => !!document.activeElement?.closest('.comment-pop'))), 'Enter öffnet den Kommentar und führt hinein');

  ok(errs.length === 0, 'keine Skriptfehler', errs);
  await b.close();
  console.log(f ? `${f} fehlgeschlagen` : 'alles ok');
  process.exit(f ? 1 : 0);
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
