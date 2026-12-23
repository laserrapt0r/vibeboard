// Kommentare mit Reaktionen, Labels, Entscheidungen und Kennzeichen; Erwähnungen; Holen und Folgen; gesperrte Prüfung; Profilbild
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
const until = async (fn, ms = 10000) => {
  for (const end = Date.now() + ms; Date.now() < end; await wait(100)) if (await fn()) return true;
  return false;
};
const el = (p, id) => ev(p, async (id) => JSON.parse(JSON.stringify((await import('/js/core.js')).app.els.get(id) || null)), id);
const openPop = (p, id) => ev(p, async (id) => (await import('/js/core.js')).app.emit('openComment', id), id);
const has = (p, sel) => ev(p, (sel) => !!document.querySelector(sel), sel);
const count = (p, sel) => ev(p, (sel) => document.querySelectorAll(sel).length, sel);
const click = async (p, sel) => {
  if (!(await until(() => has(p, sel)))) throw new Error('Nicht gefunden: ' + sel);
  await ev(p, (sel) => document.querySelector(sel).click(), sel);
};
const clickText = async (p, sel, text) => {
  const find = () => ev(p, (sel, text) => [...document.querySelectorAll(sel)].some((x) => x.textContent.trim() === text && !x.disabled), sel, text);
  if (!(await until(find))) throw new Error(`Nicht gefunden: ${sel} „${text}“`);
  await ev(p, (sel, text) => [...document.querySelectorAll(sel)].find((x) => x.textContent.trim() === text && !x.disabled).click(), sel, text);
};
const open = async (p, id) => {
  await p.goto(`${BASE}/board/${id}`, { waitUntil: 'load' });
  return until(() => ev(p, async () => (await import('/js/core.js')).app.loaded === true).catch(() => false));
};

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
  const note = (id, x, text) => ({ id, type: 'sticky', x, y: 100, w: 200, h: 200, text, z: 2 });
  const make = async (name) => {
    const id = (await api(A, 'POST', '/api/boards', { name, elements: [{ id: 'fr1', type: 'frame', x: 0, y: 0, w: 800, h: 500, title: 'Entwurf', z: 1 }, note('n1', 100, 'Im Frame'), note('n2', 1000, 'Daneben')] })).body.id;
    await api(A, 'POST', `/api/boards/${id}/members`, { email: 'anna@example.org', role: 'editor', notify: false });
    return id;
  };
  const id = await make('Zusammenarbeit'), next = await make('Nächstes Board');
  for (const p of [A, B]) ok(await open(p, id), 'Board geladen');
  ok(await until(() => ev(A, async () => (await import('/js/core.js')).app.peers.size === 1)), 'Beide sind da');

  console.log('=== Emoji-Kürzel und @Alle');
  await A.bringToFront();
  await ev(A, async () => (await import('/js/core.js')).newComment({ x: 850, y: 100 }));
  await A.waitForSelector('.comment-pop textarea');
  await A.click('.comment-pop textarea');
  await A.keyboard.type('Bitte ansehen :daumen_h');
  ok(await until(() => has(A, '.comment-pop .mention-item')), 'Vorschläge nach dem Doppelpunkt');
  await A.keyboard.press('Enter');
  ok((await ev(A, () => document.querySelector('.comment-pop textarea').value)) === 'Bitte ansehen 👍 ', 'Kürzel wird zum Emoji');
  await A.keyboard.type('um 10:30 @al');
  ok(await until(() => ev(A, () => document.querySelector('.comment-pop .mention-item.active')?.textContent.startsWith('Alle'))), '„@Alle“ steht zur Wahl');
  await A.keyboard.press('Enter');
  await A.keyboard.press('Enter');
  let c = null;
  const comments = () => ev(B, async () => [...(await import('/js/core.js')).app.els.values()].filter((e) => e.type === 'comment').map((e) => e.id));
  ok(await until(async () => (c = (await comments())[0])), 'Kommentar kommt an');
  const first = (await el(B, c)).thread[0];
  ok(first.text === 'Bitte ansehen 👍 um 10:30 @Alle' && first.all === true, 'Text und Erwähnung', first);
  ok(await until(async () => (await api(B, 'GET', '/api/notifications')).body.items.some((n) => n.kind === 'mention_all' && n.boardId === id)), 'Die andere Person wird benachrichtigt');

  console.log('=== Labels');
  await ev(A, async () => (await import('/js/ui.js')).showSidePanel('comments'));
  await clickText(A, '.comment-label-filter button', 'Labels …');
  await clickText(A, '.modal button', 'Neues Label …');
  await until(() => ev(A, () => [...document.querySelectorAll('.modal h2, .modal h3')].some((x) => x.textContent === 'Neues Label')));
  await until(() => ev(A, () => document.activeElement?.matches('.modal input[type=text]')));
  await A.keyboard.type('Wichtig');
  await A.keyboard.press('Enter');
  ok(await until(() => ev(B, async () => (await import('/js/core.js')).app.session.commentLabels?.[0]?.name === 'Wichtig')), 'Label ist bei allen da');
  await until(() => has(A, '.label-list .comment-label'));
  while (await has(A, '.modal-back')) {
    await A.keyboard.press('Escape');
    await wait(100);
  }
  await B.bringToFront();
  await ev(B, async () => (await import('/js/ui.js')).showSidePanel('comments'));
  ok(await until(() => has(B, '.comment-label-filter select')) && !(await has(B, '.comment-label-filter button')), 'Andere filtern, richten aber keine ein');
  await openPop(B, c);
  await B.waitForSelector('.comment-label-pick');
  await B.select('.comment-label-pick', await ev(B, () => document.querySelector('.comment-label-pick').options[1].value));
  ok(await until(async () => !!(await el(A, c)).labelId), 'Label gesetzt');
  ok(await until(() => has(B, '.comment-card .comment-label')), 'Label steht im Panel');

  console.log('=== Reaktionen, Entscheidung, Einklappen');
  await click(B, '.comment-pop [data-act^=react]');
  await click(B, '.popover .emoji-btn');
  ok(await until(() => has(B, '.comment-pop .chat-chip.on')), 'Eigene Reaktion erscheint');
  await A.bringToFront();
  await openPop(A, c);
  await click(A, '.comment-pop .chat-chip');
  ok(await until(async () => Object.keys(Object.values((await el(B, c)).thread[0].reactions || {})[0] || {}).length === 2), 'Zweite Reaktion zählt mit');
  for (const [i, text] of ['Variante eins', 'Wir nehmen Variante zwei', 'Danke'].entries()) {
    await A.click('.comment-pop textarea');
    await A.keyboard.type(text);
    await A.keyboard.press('Enter');
    ok(await until(async () => (await el(A, c)).thread.filter((m) => m.id && !m.pending).length === i + 2), 'Antwort gespeichert: ' + text);
  }
  ok(await until(() => ev(A, () => document.querySelectorAll('.comment-pop [data-act^=decide]').length === 4)), 'Jeder Beitrag lässt sich kennzeichnen');
  await ev(A, () => document.querySelectorAll('.comment-pop [data-act^=decide]')[2].click());
  ok(await until(() => has(A, '.comment-pop .comment-decision')), 'Entscheidung gekennzeichnet');
  await click(A, '.comment-fold');
  ok(await until(async () => (await count(A, '.comment-pop .comment-msg')) === 2), 'Eingeklappt bleiben zwei Beiträge');
  const kept = await ev(A, () => [...document.querySelectorAll('.comment-pop .comment-text')].map((x) => x.textContent));
  ok(/^Bitte ansehen/.test(kept[0]) && kept[1] === 'Wir nehmen Variante zwei', 'Anfang und Entscheidung bleiben sichtbar', kept);
  await click(A, '.comment-fold');
  ok(await until(async () => (await count(A, '.comment-pop .comment-msg')) === 4), 'Ausgeklappt sind alle da');

  console.log('=== Anheften und ungelesen');
  await click(A, '.comment-pin');
  ok(await until(() => has(A, '.comment-pin.active')), 'Angeheftet');
  await click(A, '.comment-mark-unread');
  ok(await until(async () => !(await has(A, '.comment-pop')) && (await has(A, '.pinned-comment'))), 'Geschlossen bleibt der angeheftete Thread auf dem Board');
  ok(await until(() => has(A, '.comment-unread')), 'Ungelesen trägt einen Punkt');
  ok((await api(B, 'GET', `/api/boards/${id}/comment-marks`)).body.pinned.length === 0, 'Andere erfahren davon nichts');
  await click(A, '.pinned-open');
  ok(await until(async () => (await has(A, '.comment-pop')) && !(await has(A, '.comment-unread'))), 'Öffnen gilt als gelesen');
  ok(!(await has(A, '.pinned-comment')), 'Geöffnet steht er nicht doppelt da');
  await click(A, '.comment-pop .icon-btn[aria-label="Schließen"]');
  await click(A, '.pinned-comment .icon-btn');
  ok(await until(async () => !(await has(A, '.pinned-comment'))), 'Gelöst');

  // Mit dem Label verschwindet der Verweis auch in schon offenen Fenstern
  await ev(A, async () => {
    const { app } = await import('/js/core.js');
    app.sync.op({ op: 'commentLabels', action: 'remove', id: app.session.commentLabels[0].id });
  });
  for (const p of [A, B]) ok(await until(async () => !(await el(p, c)).labelId), 'Gelöschtes Label ist vom Kommentar verschwunden');

  console.log('=== Profilbild');
  await click(A, '#btn-account');
  await clickText(A, '.popover .mi-label', 'Profil bearbeiten');
  await A.waitForSelector('.modal .profile-head input[type=file]');
  await (await A.$('.modal .profile-head input[type=file]')).uploadFile(FIXTURES + 'foto.png');
  ok(await until(() => has(A, '.modal .profile-head .avatar img')), 'Vorschau im Profil');
  await clickText(A, '.modal button[type=submit]', 'Speichern');
  ok(await until(async () => !(await has(A, '.modal'))), 'Profil gespeichert');
  ok(!!(await api(A, 'GET', '/api/auth/me')).body.avatar, 'Bild liegt auf dem Server');
  await open(B, id);
  await B.bringToFront();
  ok(await until(() => ev(B, () => {
    const img = document.querySelector('#avatars .avatar img');
    return !!img && img.complete && img.naturalWidth === 192;
  })), 'Andere sehen das Bild, neu kodiert auf 192 Pixel');

  console.log('=== Gesperrte Prüfung');
  await A.bringToFront();
  await ev(A, async () => (await import('/js/reviews.js')).requestReview((await import('/js/core.js')).app.els.get('fr1')));
  await A.waitForSelector('.modal .check-grid input');
  await ev(A, () => {
    [...document.querySelectorAll('.modal .check-grid label')].find((x) => x.textContent.includes('Anna')).querySelector('input').click();
    [...document.querySelectorAll('.modal label.check')].find((x) => x.textContent.includes('bis zur Entscheidung sperren')).querySelector('input').click();
    document.querySelector('.modal input[type=date]').value = '2999-01-01';
  });
  await clickText(A, '.modal button[type=submit]', 'Anfordern');
  const locked = (p, id) => ev(p, async (id) => {
    const c = await import('/js/core.js');
    return c.isLocked(c.app.els.get(id));
  }, id);
  ok(await until(async () => (await locked(A, 'n1')) && (await locked(B, 'n1'))), 'Inhalt des Frames ist für beide gesperrt');
  ok(!(await locked(B, 'n2')), 'Daneben bleibt frei');
  await B.bringToFront();
  await ev(B, async () => {
    const c = await import('/js/core.js');
    c.act(() => c.updateEl('n1', { text: 'Trotzdem geändert' }));
  });
  ok(await until(async () => (await el(B, 'n1')).text === 'Im Frame'), 'Der Server weist eine Änderung ab');
  ok((await el(A, 'n1')).text === 'Im Frame', 'Bei anderen kommt sie nie an');
  await ev(B, async () => (await import('/js/ui.js')).showSidePanel('reviews'));
  await clickText(B, '.review-item button', 'Mit Änderungen annehmen');
  await until(() => ev(B, () => document.activeElement?.matches('.modal textarea')));
  await B.keyboard.type('Logo größer');
  await clickText(B, '.modal button[type=submit]', 'Mit Änderungen annehmen');
  ok(await until(() => ev(B, () => /Mit Änderungen angenommen/.test(document.querySelector('.review-item .pill')?.textContent || ''))), 'Stand im Panel');
  ok(await until(async () => !(await locked(A, 'n1'))), 'Nach der Entscheidung ist der Inhalt wieder frei');
  await A.bringToFront();
  await ev(A, async () => (await import('/js/ui.js')).showSidePanel('reviews'));
  await clickText(A, '.review-item button', 'Erneut vorlegen');
  ok(await until(() => has(A, '.modal input[type=date]')) && (await ev(A, () => document.querySelector('.modal input[type=date]').value)) === '2999-01-01', 'Erneut vorlegen behält die laufende Frist');
  await clickText(A, '.modal button', 'Abbrechen');
  ok(await until(async () => !(await has(A, '.modal'))), 'Dialog geschlossen');

  console.log('=== Erwähnung im Element');
  await A.bringToFront();
  await ev(A, async () => {
    const c = await import('/js/core.js');
    c.act(() => c.updateEl('n2', { text: 'Machst du das, @Anna?' }));
  });
  ok(await until(async () => (await api(B, 'GET', '/api/notifications')).body.items.some((n) => n.kind === 'mention_text' && n.elementId === 'n2'), 45000), 'Wer erwähnt wird, erfährt es, wenn der Text zur Ruhe kommt');

  console.log('=== Holen und folgen');
  ok(await until(() => ev(A, async () => (await import('/js/core.js')).app.peers.size === 1)), 'Die andere Person steht einmal da');
  await click(A, '#avatars .avatar');
  await clickText(A, '.popover .mi-label', 'Zu mir holen');
  ok(await until(() => ev(B, () => /hat dich zu sich geholt/.test(document.getElementById('toast')?.textContent || ''))), 'Einzelne Person geholt');
  await B.bringToFront();
  await click(B, '#avatars .avatar');
  await clickText(B, '.popover .mi-label', 'Folgen');
  ok(await until(() => ev(B, async () => !!(await import('/js/core.js')).app.following)), 'Folgt');
  await A.bringToFront();
  await open(A, next);
  await B.bringToFront();
  ok(await until(async () => B.url().includes(next), 45000), 'Folgen führt auf das nächste Board', B.url());
  ok(await until(() => ev(B, async () => {
    const { app } = await import('/js/core.js');
    return !!app.following && app.peers.has(app.following);
  }).catch(() => false), 30000), 'Dort geht das Folgen weiter');

  ok(errs.length === 0, 'keine Skriptfehler', errs);
  await b.close();
  console.log(f ? `${f} fehlgeschlagen` : 'alles ok');
  process.exit(f ? 1 : 0);
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
