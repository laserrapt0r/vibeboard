// Zusammenarbeit, wenn etwas schiefgeht oder langsam ist: Prüfung, Maßnahme, Umfrage, Timer, Notizen, Team-Freigabe, Retro, Neuladen.
// Zwei Personen. Fehler und langsame Leitungen entstehen im Browser (fetch), nicht über feste Wartezeiten.
const { launch, login, BASE } = require('./lib');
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
// fn läuft im Browser und bekommt core.js als erstes Argument
const core = (p, fn, ...a) => p.evaluate(`import('/js/core.js').then((c) => (${fn.toString()})(c, ...${JSON.stringify(a)}))`);
const until = async (p, m, fn, ...a) => {
  const end = Date.now() + 15000;
  let last = 'Bedingung nicht erfüllt';
  do {
    // Mitten im Neuladen scheitert der Aufruf: weiter versuchen und den letzten Fehler nennen
    if (await core(p, fn, ...a).catch((e) => ((last = e.message), false))) return ok(true, m);
    await wait(100);
  } while (Date.now() < end);
  ok(false, m, last);
};
const click = (p, sel, text = '') => core(p, (c, sel, text) => {
  const n = [...document.querySelectorAll(sel)].filter((x) => x.textContent.includes(text)).pop();
  if (!n) throw new Error('fehlt: ' + sel + ' ' + text);
  n.click();
}, sel, text);
const op = (p, ...ops) => core(p, (c, ops) => ops.forEach((o) => c.app.sync.op(o)), ops);
// Anfragen, deren Adresse part enthält: status beantwortet sie mit einem Fehler, delay hält sie so lange zurück. Ohne Angabe: alles wieder normal
const net = (p, rule = null) => p.evaluate((rule) => {
  window.realFetch ||= window.fetch;
  window.fetch = !rule ? window.realFetch : async (u, o = {}) => {
    if (!String(u).includes(rule.part) || (o.method || 'GET') !== rule.method) return window.realFetch(u, o);
    if (rule.status) return new Response('{"error":"Versuch gescheitert"}', { status: rule.status, headers: { 'Content-Type': 'application/json' } });
    await new Promise((r) => setTimeout(r, rule.delay));
    return window.realFetch(u, o);
  };
}, rule);

(async () => {
  const b = await launch();
  const errs = [];
  const person = async (email, pw, name) => {
    const p = await (await b.createBrowserContext()).newPage();
    p.on('pageerror', (e) => errs.push(name + ' ' + e.message));
    p.on('dialog', (d) => d.accept());
    await login(p, email, pw);
    return p;
  };
  const A = await person('admin@test.example', 'Rotkehlchen-Wolke-47', 'A');
  const B = await person('ben@example.org', 'Gewitter-Laterne-83', 'B');
  const note = (id, x) => ({ id, type: 'sticky', x, y: 100, w: 160, h: 160, text: id, fill: '#fff9b1', z: 2 });
  const id = (await api(A, 'POST', '/api/boards', { name: 'Fehlerfälle', elements: [
    { id: 'f1', type: 'frame', x: 1000, y: 0, w: 400, h: 300, title: 'Entwurf', z: 0 }, note('s1', 100), note('s2', 400),
    { id: 'm1', type: 'card', x: 100, y: 500, w: 240, h: 120, z: 3, title: 'Aufräumen', action: true, assignee: 'Längst Gegangen', assigneeId: '999999999', coAssignees: [{ name: 'Mira' }], due: '2030-01-02' },
  ] })).body.id;
  const url = `/api/boards/${id}`;
  await api(A, 'POST', `${url}/members`, { email: 'ben@example.org', role: 'editor', notify: false });
  const ben = (await api(A, 'GET', `${url}/members`)).body.members.find((m) => m.displayName === 'Ben').id;
  await api(A, 'POST', `${url}/reviews`, { elementId: 'f1', reviewers: [ben] });
  for (const p of [A, B]) {
    await p.goto(BASE + '/board/' + id, { waitUntil: 'load' });
    await until(p, 'Board geladen', (c) => c.app.loaded && c.app.sync?.connected && c.app.els.size === 4);
  }
  await until(A, 'Ben ist da', (c) => c.app.peers.size === 1);
  // Beim Anlegen aus einer Datei fiele die Nummer weg, hier ist die Person erst später gegangen
  await op(A, { op: 'patch', id: 'm1', set: { assigneeId: '999999999' } });
  await until(B, 'Zuständig ist ein Konto, das es nicht mehr gibt', (c) => c.getEl('m1').assigneeId === '999999999');

  console.log('=== Prüfung: Begründung überlebt einen Fehler');
  await B.bringToFront();
  await core(B, (c) => c.app.emit('openReview', 'f1'));
  await B.waitForSelector('.review-item button');
  await until(B, 'Knopf zum Ablehnen', () => [...document.querySelectorAll('.review-item button')].some((x) => x.textContent === 'Ablehnen'));
  await click(B, '.review-item button', 'Ablehnen');
  await B.waitForSelector('.modal textarea');
  await B.type('.modal textarea', 'Die Zahlen fehlen');
  await net(B, { part: '/decision', method: 'POST', status: 503 });
  await click(B, '.modal button[type=submit]');
  await until(B, 'Der Dialog nennt den Fehler', () => document.querySelector('.modal .form-error:not(.hidden)')?.textContent.includes('Versuch gescheitert'));
  ok(await B.$eval('.modal textarea', (t) => t.value) === 'Die Zahlen fehlen', 'Die Begründung steht noch da');
  await net(B);
  await click(B, '.modal button[type=submit]');
  await until(B, 'Der zweite Versuch schließt den Dialog', () => !document.querySelector('.modal'));
  const review = (await api(A, 'GET', `${url}/reviews`)).body.reviews[0];
  ok(review.status === 'rejected' && review.people[0].comment === 'Die Zahlen fehlen', 'Entscheidung samt Begründung gespeichert', review);

  console.log('=== Maßnahme: Zuständigkeit bleibt');
  await net(B, { part: '/people', method: 'GET', status: 500 });
  await core(B, async (c) => (await import('/js/retro.js')).openActionDialog({ el: c.getEl('m1'), title: 'Aufräumen' }));
  await B.waitForSelector('.modal input[type=date]');
  ok(await B.$eval('.modal select', (s) => s.value === '999999999' && s.selectedOptions[0].textContent === 'Längst Gegangen'), 'Die bisherige Person steht zur Wahl');
  await B.$eval('.modal input[type=date]', (i) => (i.value = '2030-03-04'));
  await click(B, '.modal button[type=submit]');
  await net(B);
  await until(A, 'Nur das Datum hat sich geändert', (c) => {
    const e = c.getEl('m1');
    return e.due === '2030-03-04' && e.assignee === 'Längst Gegangen' && e.assigneeId === '999999999' && e.coAssignees?.[0]?.name === 'Mira';
  });

  console.log('=== Umfrage: Fremde Stimmen nehmen den Fokus nicht');
  await op(A, { op: 'poll', action: 'start', kind: 'mood', question: 'Wie geht es?' });
  await B.waitForSelector('#poll-panel [data-focus=v3]');
  await B.focus('#poll-panel [data-focus=v3]');
  await op(A, { op: 'pollVote', value: '4' });
  await until(B, 'Die Zahl kommt an', () => document.querySelector('#poll-panel .poll-count')?.textContent.includes('1'));
  ok(await B.evaluate(() => document.activeElement?.dataset.focus === 'v3'), 'Der Fokus bleibt nach einer fremden Stimme');
  await B.keyboard.press('Enter');
  await until(B, 'Eigene Stimme', () => document.querySelector('#poll-panel [data-focus=v3]')?.getAttribute('aria-pressed') === 'true');
  ok(await B.evaluate(() => document.activeElement?.dataset.focus === 'v3'), 'und nach der eigenen');
  await op(A, { op: 'poll', action: 'clear' });

  console.log('=== Timer und Notizen während einer Bearbeitungssperre');
  await core(B, async () => (await import('/js/ui.js')).showSidePanel('boardNotes'));
  await B.waitForSelector('#board-notes');
  await net(B, { part: '/board-notes', method: 'PUT', status: 400 });
  await B.click('#board-notes');
  await B.keyboard.type('Nicht verlieren');
  await until(B, 'Speichern gescheitert', () => document.getElementById('board-notes-state')?.textContent.includes('Versuch gescheitert'));
  await op(A, { op: 'moderation', active: true, editLock: true });
  await until(B, 'Gesperrt', (c) => c.app.viewOnly);
  await net(B);
  await core(A, async (c) => (await import('/js/collab.js')).setTimer({ duration: 600000, running: true, endsAt: c.now() + 600000, remaining: 600000 }));
  const steer = (n) => [...document.querySelectorAll('#timer-widget .timer-steer')].filter((x) => x.getClientRects().length).length === n;
  await until(B, 'Timer ohne Knöpfe', `(c) => c.app.session.timer && document.querySelector('#timer-widget .timer-time')?.textContent && (${steer})(0)`);
  await op(A, { op: 'moderation', editLock: false, reserveTools: false });
  await until(B, 'Nach der Sperre sind die Knöpfe da', `(c) => !c.app.viewOnly && (${steer})(3)`);
  await until(B, 'Der Text geht ohne weitere Eingabe hinaus', async (c, u) => (await (await fetch(u)).json()).text === 'Nicht verlieren', `${url}/board-notes`);
  await op(A, { op: 'moderation', active: false }, { op: 'timer', timer: null });
  await until(B, 'Moderation beendet', (c) => !c.app.session.moderation && !c.app.session.timer);

  console.log('=== Team-Freigabe: Die Auswahl zeigt, was gilt');
  await A.bringToFront();
  const team = 'Runde ' + Date.now();
  await api(A, 'POST', '/api/teams', { name: team });
  await core(A, (c) => c.app.emit('openShare'));
  const pick = (c, team) => [...document.querySelectorAll('.modal select')].find((s) => [...s.options].some((o) => o.textContent === team));
  await until(A, 'Teamauswahl', `(c, team) => !!(${pick})(c, team)`, team);
  await net(A, { part: url, method: 'PATCH', status: 403 });
  await core(A, `(c, team) => {
    const s = (${pick})(c, team);
    s.value = [...s.options].find((o) => o.textContent === team).value;
    s.dispatchEvent(new Event('change'));
  }`, team);
  await until(A, 'Abgelehnt: zurück auf „keinem Team“', `(c, team) => document.getElementById('toast')?.textContent.includes('Versuch gescheitert') && (${pick})(c, team).value === ''`, team);
  await net(A);
  await A.keyboard.press('Escape');

  console.log('=== Retro über eine langsame Leitung');
  await net(A, { part: '/ops', method: 'POST', delay: 1000 });
  await core(A, async (c) => {
    c.app.voteMode = false; // „Für mich pausieren“ aus einer früheren Abstimmung
    (await import('/js/retro.js')).retroItems().find((x) => x.label?.startsWith('Retro-Ablauf starten')).onClick();
  });
  await A.waitForSelector('.modal input[value=collect]');
  await A.evaluate(() => document.querySelectorAll('.modal .check-grid input').forEach((i) => (i.checked = ['collect', 'vote', 'discuss'].includes(i.value))));
  await click(A, '.modal button[type=submit]');
  await until(B, 'Verdecktes, anonymes Sammeln und Timer laufen', (c) => c.app.session.retro?.active && c.app.session.privateMode?.active && c.app.session.privateMode.anonymous && c.app.session.timer?.running);
  await until(A, 'Leiste', () => document.querySelector('#retro-bar [data-focus=next]')?.textContent.includes('Abstimmen'));
  await A.focus('#retro-bar [data-focus=next]');
  await A.keyboard.press('Enter');
  await until(B, 'Abstimmung läuft', (c) => c.app.session.voting?.active && !c.app.session.privateMode?.active);
  ok(await core(A, (c) => c.app.voteMode === true), 'Die eigene neue Abstimmung beginnt nicht pausiert');
  await until(A, 'Nächster Schritt', () => document.querySelector('#retro-bar [data-focus=next]')?.textContent.includes('Besprechen'));
  ok(await A.evaluate(() => document.activeElement?.dataset.focus === 'next'), 'Der Fokus bleibt auf „Weiter“');
  await core(B, (c) => c.app.emit('vote', 's2', 1));
  await until(B, 'Ben hat abgestimmt', (c) => c.app.session.voting.votes?.s2?.[c.app.user.id] === 1);
  await A.keyboard.press('Enter');
  await until(B, 'Besprochen wird, was andere gewählt haben, mit Timer', (c) => c.app.session.discussion?.topics.map((t) => `${t.id}:${t.votes}`).join() === 's2:1' && c.app.session.timer?.running);
  await net(A);
  await op(A, { op: 'discussion', action: 'stop' }, { op: 'retro', action: 'stop' }, { op: 'timer', timer: null });
  await until(B, 'Retro beendet', (c) => !c.app.session.retro?.active && !c.app.session.discussion);

  console.log('=== Tabelle gelöscht, während die beendete Eingabe noch unterwegs ist');
  await core(A, (c) => c.addElements([c.makeElement('table', 0, 0, { id: 'fort', x: 2000, y: 900, w: 300, h: 100, rows: 2, cols: 1, cells: [['Kopf'], ['']] })], { select: false }));
  await until(B, 'Tabelle da', (c) => c.getEl('fort')?.cells?.[1]?.[0] === '');
  await B.bringToFront();
  await net(B, { part: '/ops', method: 'POST', delay: 4000 });
  const lost = 'Dieser Satz in der Zelle ist lang genug, dass ihn niemand gern noch einmal schreibt.';
  await core(B, (c) => c.startEdit('fort', { cell: [1, 0] }));
  await B.keyboard.sendCharacter(lost);
  await core(B, (c) => c.finishEdit());
  ok(await core(B, (c) => !c.app.editing && !document.querySelector('.lost-text')), 'Der Editor ist zu');
  await op(A, { op: 'delete', id: 'fort' });
  await until(B, 'Der Text steht zum Kopieren da', (c, lost) => !c.getEl('fort') && document.querySelector('.lost-text')?.value === lost, lost);
  await net(B);
  await B.evaluate(() => document.querySelector('.lost-text')?.closest('.modal').querySelector('.modal-head button').click());
  await until(B, 'Rückfrage', () => document.querySelectorAll('.modal-back').length === 2);
  await B.evaluate(() => [...[...document.querySelectorAll('.modal-back')].pop().querySelectorAll('button')].find((x) => x.textContent === 'Schließen').click());
  await until(B, 'geschlossen', () => !document.querySelector('.modal-back'));

  console.log('=== Erzwungenes Neuladen: Angefangenes bleibt kopierbar');
  await op(A, { op: 'comment', action: 'add', id: 'k1', x: 300, y: 400, text: 'Was meinst du?' });
  await until(B, 'Kommentar da', (c) => c.getEl('k1')?.thread?.length === 1);
  await B.bringToFront();
  await core(B, (c) => c.app.emit('openComment', 'k1'));
  // Das Fenster zeichnet sich nach dem Öffnen noch einmal neu: Ein vorher gesuchtes Feld gäbe es dann nicht mehr. Hat es den Fokus, behält es ihn
  await until(B, 'Eingabefeld bereit', () => {
    const t = document.querySelector('.comment-pop textarea');
    t?.focus();
    return !!t && document.activeElement === t;
  });
  await B.keyboard.type('Ein halber Satz');
  ok((await B.$eval('.comment-pop textarea', (x) => x.value)) === 'Ein halber Satz', 'Entwurf steht im Feld');
  // Auch ein abgelehnter Beitrag an einem anderen Kommentar gehört zu dem, was nach dem Neuladen kopierbar bleibt
  ok(await core(B, (c) => {
    c.app.emit('commentsRefused', { ops: [{ op: 'comment', action: 'add', id: 'k2', key: 'x', x: 500, y: 400, text: 'Abgelehnter Beitrag' }] });
    const list = [];
    c.app.emit('drafts', list);
    return list.includes('Abgelehnter Beitrag');
  }), 'Abgelehnte Beiträge aus geschlossenen Kommentaren zählen mit');
  // Auch was schon in einem Dialog zum Kopieren steht
  await core(B, (c) => void c.offerLost('Schon angeboten', 'gone'));
  await Promise.all([B.waitForNavigation({ waitUntil: 'load' }), api(A, 'PATCH', `${url}/members/${ben}`, { role: 'commenter' })]);
  await until(B, 'Nach dem Neuladen lässt sich der Entwurf kopieren', (c) => {
    const texts = [...document.querySelectorAll('.lost-text')].map((x) => x.value);
    if (c.app.realRole === 'commenter' && ['Ein halber Satz', 'Abgelehnter Beitrag', 'Schon angeboten'].every((t) => texts[0]?.includes(t))) return true;
    throw new Error(JSON.stringify([c.app.realRole, texts, sessionStorage.getItem('vibeboard.note')])); // steht im Protokoll, wenn es scheitert
  });
  await core(B, async () => (await import('/js/util.js')).toast('Etwas anderes'));
  ok(await B.evaluate(() => !!document.querySelector('.lost-text') && sessionStorage.getItem('vibeboard.note') !== null), 'Eine andere Meldung verdrängt ihn nicht');
  await B.evaluate(() => document.querySelector('.lost-text').closest('.modal').querySelector('.modal-head button').click());
  await until(B, 'Schließen fragt nach', () => document.querySelectorAll('.modal-back').length === 2);
  await B.evaluate(() => [...[...document.querySelectorAll('.modal-back')].pop().querySelectorAll('button')].find((x) => x.textContent === 'Schließen').click());
  await until(B, 'Danach bleibt im Browser nichts liegen', () => !document.querySelector('.lost-text') && sessionStorage.getItem('vibeboard.note') === null);

  ok(!errs.length, 'Keine Seitenfehler', errs);
  await b.close();
  console.log(f ? `\n${f} FEHLER` : '\nAlles bestanden');
  process.exit(f ? 1 : 0);
})().catch((e) => {
  console.error('ABBRUCH', e);
  process.exit(1);
});
