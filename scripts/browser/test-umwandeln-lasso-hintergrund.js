// Umwandeln, Frame aus Elementen, Form in Linie, Inhalte leeren, Notizformat, Eckenradius, Lasso, Zoom-Werkzeug, gerade Striche,
// Hintergrundfarbe. Zwei Personen, eine über den Rückfall-Transport, dazu eine nur zum Ansehen. Gewartet wird auf Zustände, nicht auf Zeiten.
const { launch, BASE, pickMenu, boardMenu, ctxMore } = require('./lib');
let f = 0;
const ok = (c, m, x) => {
  console.log((c ? 'ok  ' : 'FAIL') + ' ' + m + (c || x === undefined ? '' : ' → ' + JSON.stringify(x).slice(0, 300)));
  if (!c) f++;
};
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const ev = (p, fn, ...a) => p.evaluate(fn, ...a);
const until = async (fn, ms = 15000) => {
  for (const end = Date.now() + ms; Date.now() < end; await wait(100)) {
    const v = await fn();
    if (v) return v;
  }
  return null;
};
const api = (p, method, url, body) => ev(p, async (method, url, body) => {
  const r = await fetch(url, { method, headers: { 'Content-Type': 'application/json', 'X-Vibeboard': '1' }, body: body ? JSON.stringify(body) : undefined });
  return { status: r.status, body: await r.json().catch(() => null) };
}, method, url, body);
const login = async (p, login, password) => {
  await p.goto(BASE + '/login', { waitUntil: 'networkidle0' });
  const r = await api(p, 'POST', '/api/auth/login', { login, password });
  if (r.status >= 300) throw new Error('login ' + login);
};

(async () => {
  const b = await launch();
  const errs = [];
  const A = await b.newPage();
  const B = await (await b.createBrowserContext()).newPage();
  const V = await (await b.createBrowserContext()).newPage();
  for (const [n, p] of [['A', A], ['B', B], ['V', V]]) p.on('pageerror', (e) => errs.push(`${n} ${e.message}`));
  await login(A, 'admin@test.example', 'Rotkehlchen-Wolke-47');
  await login(B, 'anna@example.org', 'Gewitter-Laterne-83');
  await login(V, 'ben@example.org', 'Gewitter-Laterne-83');
  const id = (await api(A, 'POST', '/api/boards', { name: 'Umwandeln' })).body.id;
  await api(A, 'POST', `/api/boards/${id}/members`, { email: 'anna@example.org', role: 'editor', notify: false });
  await api(A, 'POST', `/api/boards/${id}/members`, { email: 'ben@example.org', role: 'viewer', notify: false });
  const open = async (p, query = '') => {
    await p.goto(`${BASE}/board/${id}${query}`, { waitUntil: 'load' });
    // Bereit ist das Board, wenn die Werkzeuge stehen und der Abgleich verbunden ist
    await until(() => ev(p, async () => !!document.querySelector('#tools [data-tool=select]') && !!(await import('/js/core.js')).app.sync?.connected));
    await ev(p, () => document.querySelector('#empty-start .btn:last-child')?.click());
  };
  await open(A);
  await open(B, '?transport=poll');
  await open(V);
  await A.bringToFront();

  const all = (p) => ev(p, async () => JSON.parse(JSON.stringify([...(await import('/js/core.js')).app.els.values()])));
  const get = async (p, k) => (await all(p)).find((e) => e.id === k);
  const state = (p) => ev(p, async () => {
    const { app } = await import('/js/core.js');
    return { sel: [...app.sel].sort(), tool: app.tool, z: app.view.z, background: app.session.background || null };
  });
  const put = (p, els) => ev(p, async (els) => {
    const c = await import('/js/core.js');
    c.act(() => els.forEach((e) => c.setEl(e)));
  }, els);
  const select = (p, ...ids) => ev(p, async (ids) => (await import('/js/core.js')).setSelection(ids), ids);
  const undo = (p) => ev(p, async () => (await import('/js/core.js')).undo());
  const tool = (p, t) => ev(p, async (t) => (await import('/js/core.js')).setTool(t), t);
  // Feste Ansicht: Board-Punkt (0, 0) liegt bei (300, 200)
  const home = (p) => ev(p, async () => {
    const { app, applyView } = await import('/js/core.js');
    app.view = { x: 300, y: 200, z: 1 };
    applyView();
  });
  const drag = async (p, points, z = 1) => {
    const at = ([x, y]) => [300 + x * z, 200 + y * z];
    await p.mouse.move(...at(points[0]));
    await p.mouse.down();
    for (const q of points.slice(1)) await p.mouse.move(...at(q), { steps: 6 });
    await p.mouse.up();
  };
  const dialog = (p) => p.waitForSelector('.modal .form');
  const press = (p, sel) => ev(p, (sel) => [...document.querySelectorAll('.modal')].at(-1).querySelector(sel).click(), sel);
  const noDialog = (p) => until(() => ev(p, () => !document.querySelector('.modal')));

  console.log('=== Umwandeln');
  await home(A);
  await put(A, [
    { id: 'notiz1', type: 'sticky', x: 0, y: 0, w: 160, h: 160, z: 1, fill: '#ffcee0', text: 'Fett und mehr', runs: [{ s: 0, e: 4, b: true }], fontSize: 'auto', author: 'Kim', tags: ['eins'] },
    { id: 'notiz2', type: 'sticky', x: 300, y: 0, w: 160, h: 160, z: 2, fill: '#fff9b1', text: 'Zweite', fontSize: 'auto' },
    { id: 'linie1', type: 'connector', from: { id: 'notiz1' }, to: { id: 'notiz2' }, routing: 'straight', stroke: '#e03131', strokeWidth: 4, dash: true, label: 'ja', z: 3 },
  ]);
  ok(await until(async () => (await all(B)).length === 3), 'Ausgangslage bei beiden');
  const { author } = await get(B, 'notiz1'); // Der Server ersetzt den genannten Namen durch den eigenen
  await select(A, 'notiz1', 'notiz2');
  await ctxMore(A, 'In Form umwandeln');
  const shaped = await until(async () => {
    const e = await get(B, 'notiz1');
    return e?.type === 'shape' && (await get(B, 'notiz2')).type === 'shape' && e;
  });
  ok(shaped && shaped.runs?.length === 1 && shaped.tags?.[0] === 'eins' && author && shaped.author === author && shaped.fill === '#ffcee0', 'Notizen werden Formen, Inhalt bleibt, ohne Rückfrage', shaped);
  ok(!(await ev(A, () => document.querySelector('.modal'))) && (await get(A, 'linie1')).from.id === 'notiz1', 'Verbinder hängt weiter daran');
  await undo(A);
  ok(await until(async () => (await get(B, 'notiz1')).type === 'sticky' && (await get(B, 'notiz2')).type === 'sticky'), 'ein Schritt für Rückgängig, bei beiden');
  await select(A, 'notiz1');
  await ctxMore(A, 'In Text umwandeln');
  await dialog(A);
  ok(await ev(A, () => /Schlagwörter/.test(document.querySelector('.modal').textContent)), 'Verlust steht in der Rückfrage');
  await press(A, '.btn:not(.primary)');
  await noDialog(A);
  ok((await get(A, 'notiz1')).type === 'sticky', 'Abbrechen ändert nichts');
  await ctxMore(A, 'In Text umwandeln');
  await dialog(A);
  await press(A, '.btn.primary');
  const text = await until(async () => {
    const e = await get(B, 'notiz1');
    return e?.type === 'text' && e;
  });
  ok(text && text.text === 'Fett und mehr' && !text.tags && typeof text.fontSize === 'number', 'nach Zustimmung ein Text', text);
  await undo(A);
  await until(async () => (await get(B, 'notiz1')).type === 'sticky');

  console.log('=== Gesperrt: ganz oder gar nicht');
  await select(A, 'notiz1', 'notiz2');
  await ev(A, () => document.querySelector('#ctxbar [data-more]').click());
  await A.waitForSelector('.popover [role^=menuitem]');
  await ev(B, async () => {
    const c = await import('/js/core.js');
    c.act(() => c.updateEl('notiz2', { locked: true }));
  });
  await until(async () => (await get(A, 'notiz2')).locked);
  if (!(await ev(A, () => document.querySelector('.popover [role^=menuitem]')))) await ev(A, () => document.querySelector('#ctxbar [data-more]').click());
  await pickMenu(A, 'In Form umwandeln');
  ok(await until(() => ev(A, () => /Nichts geändert/.test(document.getElementById('toast')?.textContent || document.body.textContent))), 'Meldung statt halber Umwandlung');
  ok((await get(A, 'notiz1')).type === 'sticky' && (await get(A, 'notiz2')).type === 'sticky', 'beide unverändert');
  await ev(B, async () => {
    const c = await import('/js/core.js');
    c.act(() => c.updateEl('notiz2', { locked: false }));
  });
  await until(async () => !(await get(A, 'notiz2')).locked);

  console.log('=== Zu Frame machen');
  await select(A, 'notiz2');
  await ctxMore(A, 'Zu Frame machen');
  ok(await until(async () => {
    const e = await get(B, 'notiz2');
    return e?.type === 'frame' && e.title === 'Zweite' && !('text' in e);
  }), 'Text wird Name', await get(B, 'notiz2'));
  await ctxMore(A, 'Format', 'Letter Hochformat');
  ok(await until(async () => (await get(B, 'notiz2')).w === 816 && (await get(B, 'notiz2')).h === 1056), 'Letter hoch', await get(B, 'notiz2'));
  await undo(A);
  await undo(A);
  ok(await until(async () => (await get(B, 'notiz2')).type === 'sticky' && (await get(B, 'notiz2')).w === 160), 'zurück zur Notiz');

  ok(!('title' in (await get(B, 'notiz2'))) && !('order' in (await get(B, 'notiz2'))), 'ohne leere Reste des Frames', await get(B, 'notiz2'));
  await ev(A, async () => (await import('/js/core.js')).redo());
  ok(await until(async () => {
    const e = await get(B, 'notiz2');
    return e.type === 'frame' && !('text' in e);
  }), 'auch Wiederholen lässt kein leeres Textfeld zurück', await get(B, 'notiz2'));
  await undo(A);
  await until(async () => (await get(B, 'notiz2')).type === 'sticky');

  console.log('=== Umwandeln, während jemand schreibt');
  // B bleibt vorn: Ein Wechsel des Fensters beendete die Eingabe. A handelt im Hintergrund.
  await B.bringToFront();
  await ev(B, async () => (await import('/js/core.js')).startEdit('notiz2', { selectAll: false }));
  await B.keyboard.type(' und mehr');
  ok(await until(async () => (await get(A, 'notiz2')).text === 'Zweite und mehr'), 'A sieht die Eingabe', await get(A, 'notiz2'));
  // Der Name stammt noch von einem Stand ohne die Eingabe, wie bei gleichzeitigem Umwandeln
  await ev(A, async () => {
    const c = await import('/js/core.js');
    const { frameFrom } = await import('/js/convert.js');
    c.app.els.set('notiz2', { ...c.getEl('notiz2'), text: 'Zweite' });
    c.act(() => c.setEl(frameFrom(c.getEl('notiz2'), { title: '', order: 1 }).el));
  });
  ok(await until(async () => {
    const [x, y] = [await get(A, 'notiz2'), await get(B, 'notiz2')];
    return [x, y].every((e) => e.type === 'frame' && e.title === 'Zweite und mehr' && !('text' in e));
  }), 'die Eingabe steht im Namen des Frames, bei beiden', [await get(A, 'notiz2'), await get(B, 'notiz2')]);
  ok(await ev(B, async () => !(await import('/js/core.js')).app.editing), 'der Editor ist zu');
  await undo(A);
  ok(await until(async () => {
    const [x, y] = [await get(A, 'notiz2'), await get(B, 'notiz2')];
    return [x, y].every((e) => e.type === 'sticky' && e.text === 'Zweite und mehr' && !('title' in e));
  }), 'und nach Rückgängig wieder im Text', [await get(A, 'notiz2'), await get(B, 'notiz2')]);

  // Eine verspätete Eingabe überschreibt nicht, wie jemand den Frame inzwischen nannte
  await put(A, [{ id: 'umbenannt', type: 'frame', x: 1500, y: 0, w: 300, h: 200, z: 1, title: 'Planung Zweite', fill: '#ffffff' }]);
  await until(() => get(B, 'umbenannt'));
  const lateTitle = (value, server) => ev(B, async (value, server) => (await import('/js/core.js')).moveTyped('umbenannt', { field: 'text', value, server }), value, server);
  await lateTitle('Zweite und mehr', 'Zweite und mehr');
  await wait(400);
  ok((await get(A, 'umbenannt')).title === 'Planung Zweite', 'Bekannte Eingabe: Der neue Name des Frames bleibt', await get(A, 'umbenannt'));
  await lateTitle('Zweite und mehr', 'Zweite');
  ok(await until(async () => (await get(A, 'umbenannt')).title === 'Planung Zweite und mehr'), 'Neue Eingabe kommt zum neuen Namen dazu', await get(A, 'umbenannt'));
  await lateTitle('Zweite ' + 'lang '.repeat(60), 'Zweite');
  ok(await until(async () => (await get(A, 'umbenannt')).title.length > 190) && (await ev(B, () => document.querySelector('.modal .lost-text')?.value.length || 0)) > 290, 'Zu lange Eingabe steht zum Kopieren da');
  await ev(B, () => [...document.querySelectorAll('.modal .btn')].find((x) => x.textContent === 'Kopieren').click());
  await until(() => ev(B, () => !document.querySelector('.modal .lost-text')));
  await ev(B, () => document.querySelectorAll('.modal').forEach((x) => x.querySelector('.icon-btn')?.click()));
  await ev(A, async () => {
    const c = await import('/js/core.js');
    c.act(() => c.deleteEl('umbenannt'));
  });
  await until(async () => !(await get(B, 'umbenannt')));

  console.log('=== Karten');
  await ev(B, async () => (await import('/js/core.js')).startEdit('notiz2', { selectAll: false }));
  await B.keyboard.type(' heute');
  await until(async () => (await get(A, 'notiz2')).text === 'Zweite und mehr heute');
  // Wieder ein Stand ohne die Eingabe, wie bei gleichzeitigem Umwandeln
  await ev(A, async () => {
    const c = await import('/js/core.js');
    const { convertEl } = await import('/js/convert.js');
    c.app.els.set('notiz2', { ...c.getEl('notiz2'), text: 'Zweite und mehr' });
    c.act(() => c.setEl(convertEl(c.getEl('notiz2'), 'card').el));
  });
  const both = async (id, fn) => [await get(A, id), await get(B, id)].every(fn);
  ok(await until(() => both('notiz2', (e) => e.type === 'card' && e.title === 'Zweite und mehr heute' && !('text' in e))), 'die Eingabe steht in der Karte, bei beiden', [await get(A, 'notiz2'), await get(B, 'notiz2')]);
  await undo(A);
  ok(await until(() => both('notiz2', (e) => e.type === 'sticky' && e.text === 'Zweite und mehr heute' && !('title' in e))), 'und nach Rückgängig wieder im Text', await get(A, 'notiz2'));
  await A.bringToFront();
  await select(A, 'notiz2');
  await ctxMore(A, 'In Karte umwandeln');
  await until(() => both('notiz2', (e) => e.type === 'card'));
  await ev(B, async () => {
    const c = await import('/js/core.js');
    c.act(() => c.updateEl('notiz2', { description: 'Von B' }));
  });
  await until(async () => (await get(A, 'notiz2')).description === 'Von B');
  await undo(A);
  ok(await until(() => both('notiz2', (e) => e.type === 'sticky' && e.text === 'Zweite und mehr heute\nVon B' && !('title' in e) && !('description' in e))), 'nach Rückgängig steht auch die Beschreibung von B im Text', await get(A, 'notiz2'));
  await ev(A, async () => (await import('/js/core.js')).redo());
  ok(await until(() => both('notiz2', (e) => e.type === 'card' && !('text' in e))), 'Wiederholen macht wieder eine Karte', await get(A, 'notiz2'));
  // B war getrennt: Die Karte kam mit einer Beschreibung von A, die Eingabe von B kannte der Server schon. A verliert nichts.
  const late = (typed) => ev(B, async (typed) => (await import('/js/core.js')).moveTyped('notiz2', typed), typed);
  await put(A, [{ ...(await get(A, 'notiz2')), title: 'Einkauf', description: 'Lange Beschreibung von A' }]);
  await until(() => both('notiz2', (e) => e.title === 'Einkauf'));
  await late({ field: 'text', value: 'Einkauf heute', server: 'Einkauf heute' });
  await wait(500);
  ok(await both('notiz2', (e) => e.title === 'Einkauf' && e.description === 'Lange Beschreibung von A'), 'späte Eingabe überschreibt die Beschreibung nicht', await get(A, 'notiz2'));
  // Was der Server noch nicht kannte, kommt dazu
  await late({ field: 'text', value: 'Einkauf heute', server: 'Einkauf' });
  ok(await until(() => both('notiz2', (e) => e.title.startsWith('Einkauf') && e.description.startsWith('Lange Beschreibung von A') && `${e.title} ${e.description}`.includes(' heute'))), 'Ungesendetes kommt dazu, nichts geht verloren', await get(A, 'notiz2'));
  await ev(B, () => document.querySelector('.modal .lost-text')?.closest('.modal').querySelector('.form-actions .btn:not(.primary)').click());
  // Zwei Eingaben ziehen gleichzeitig um: Beide bleiben
  const move = (p, extra) => ev(p, async (extra) => (await import('/js/core.js')).moveTyped('notiz2', { field: 'text', value: 'Einkauf wie immer' + extra, server: 'Einkauf wie immer' }), extra);
  for (const rest of ['', '\nZeile zwei']) for (let i = 0; i < 3; i++) {
    await put(A, [{ ...(await get(A, 'notiz2')), title: 'Einkauf wie immer', description: '' }]);
    await until(() => both('notiz2', (e) => e.title === 'Einkauf wie immer' && !e.description));
    await Promise.all([move(A, `${rest} AAAA`), move(B, `${rest} BBBB`)]);
    const all4 = (e) => ['wie immer', 'AAAA', 'BBBB'].every((t) => `${e.title} ${e.description}`.split(t).length === 2);
    const kept = await until(() => both('notiz2', all4), 5000);
    await wait(400);
    ok(kept && await both('notiz2', all4), `zwei gleichzeitige Eingaben bleiben beide (${rest ? 'Beschreibung' : 'Titel'} ${i + 1})`, [await get(A, 'notiz2'), await get(B, 'notiz2')]);
  }
  await put(A, [{ ...(await get(A, 'notiz2')), title: 'Zweite und mehr heute', description: 'Von B' }]);
  await until(() => both('notiz2', (e) => e.description === 'Von B'));
  // A bekommt nichts mit, wandelt um und ändert die Karte vor dem Senden nochmals: Was B inzwischen schrieb, bleibt
  for (const [n, change] of [['verschoben', { x: 940 }], ['mit Datum', { due: '2027-01-05' }]].entries()) {
    const stale = `veraltet${n}`;
    await put(A, [{ id: stale, type: 'sticky', x: 900, y: 900, w: 200, h: 200, z: 1, fill: '#fff9b1', text: 'Einkauf', fontSize: 'auto' }]);
    await until(() => get(B, stale));
    await ev(A, async () => {
      const { sync } = (await import('/js/core.js')).app;
      sync.handle = () => {};
      sync.paused = true;
    });
    await ev(B, async (id) => (await import('/js/core.js')).startEdit(id, { selectAll: false }), stale);
    await B.keyboard.type(' heute');
    await wait(700); // B hat gesendet, A darf davon nichts wissen
    const before = await ev(A, async (id, change) => {
      const c = await import('/js/core.js');
      const { convertEl } = await import('/js/convert.js');
      const { text } = c.getEl(id);
      c.act(() => c.setEl(convertEl(c.getEl(id), 'card').el));
      c.act(() => c.updateEl(id, change));
      const { sync } = c.app;
      delete sync.handle;
      sync.paused = false;
      sync.renew();
      sync.schedule();
      return text;
    }, stale, change[1]);
    ok(before === 'Einkauf' && await until(() => both(stale, (e) => e.type === 'card' && e.title === 'Einkauf heute' && Object.entries(change[1]).every(([k, v]) => e[k] === v))),
      `umgewandelt und gleich ${change[0]}: Die Eingabe von B bleibt`, [before, await get(A, stale), await get(B, stale)]);
    await ev(A, async (id) => {
      const c = await import('/js/core.js');
      c.act(() => c.deleteEl(id));
    }, stale);
    await until(async () => !(await get(B, stale)));
  }
  // A sendet langsam und nimmt das Umwandeln vor dem Senden zurück. Was B inzwischen schrieb und was A selbst noch schreibt, bleibt
  for (const [n, [name, before, after, want]] of [
    ['Rückgängig', null, null, (e) => e.type === 'sticky' && e.text === 'Einkauf heute'],
    ['Rückgängig, eigener Text', null, 'Einkauf neu', (e) => e.type === 'sticky' && [' heute', ' neu'].every((t) => e.text.split(t).length === 2)],
    ['eigener Text, noch nicht gesendet, dann umgewandelt', 'Einkauf neu', 'card', (e) => e.type === 'card' && e.title.includes(' neu')],
  ].entries()) {
    const slow = `langsam${n}`;
    await put(A, [{ id: slow, type: 'sticky', x: 900, y: 900, w: 200, h: 200, z: 1, fill: '#fff9b1', text: 'Einkauf', fontSize: 'auto' }]);
    await until(() => get(B, slow));
    const turn = (on) => ev(A, async (id, on) => {
      const c = await import('/js/core.js');
      const { convertEl } = await import('/js/convert.js');
      if (on) c.act(() => c.setEl(convertEl(c.getEl(id), 'card').el));
      else c.undo();
    }, slow, on);
    const say = (text) => ev(A, async (id, text) => {
      const c = await import('/js/core.js');
      c.act(() => c.updateEl(id, { text }));
    }, slow, text);
    await wait(500);
    await ev(A, async () => ((await import('/js/core.js')).app.sync.paused = true));
    if (before) await say(before);
    await turn(true);
    if (!before) {
      await ev(B, async (id) => (await import('/js/core.js')).startEdit(id, { selectAll: false }), slow);
      await B.keyboard.type(' heute');
      await wait(700);
      await turn(false);
      if (after) await say(after);
    }
    await ev(A, async () => {
      const { sync } = (await import('/js/core.js')).app;
      sync.paused = false;
      sync.connect();
      sync.schedule();
    });
    ok(await until(() => both(slow, want)), `langsame Leitung, ${name}: nichts geht verloren`, [await get(A, slow), await get(B, slow)]);
    await ev(B, async () => (await import('/js/core.js')).finishEdit());
    await ev(A, async (id) => {
      const c = await import('/js/core.js');
      c.act(() => c.deleteEl(id));
    }, slow);
    await until(async () => !(await get(B, slow)));
  }
  // Während der Dialog der Karte offen ist, wird sie umgewandelt: Er sagt es und speichert nichts
  await ev(B, async () => (await import('/js/core.js')).app.emit('editCard', 'notiz2'));
  await dialog(B);
  await A.bringToFront();
  await select(A, 'notiz2');
  await ctxMore(A, 'In Notiz umwandeln');
  ok(await until(() => both('notiz2', (e) => e.type === 'sticky' && e.text === 'Zweite und mehr heute\nVon B')), 'Karte wird Notiz, ohne Rückfrage', await get(A, 'notiz2'));
  await B.bringToFront();
  await ev(B, () => {
    document.querySelector('.modal textarea').value = 'zu spät';
    document.querySelector('.modal form').requestSubmit();
  });
  await wait(500);
  ok(await ev(B, () => /umgewandelt/.test(document.querySelector('.modal').textContent)) && !(await both('notiz2', (e) => 'description' in e)) && await both('notiz2', (e) => e.type === 'sticky'), 'offener Kartendialog weist darauf hin', await get(B, 'notiz2'));
  await ev(B, () => (document.querySelector('.modal textarea').value = document.querySelector('.modal textarea').defaultValue));
  await B.keyboard.press('Escape');
  await noDialog(B);
  await A.bringToFront();
  await put(A, [{ ...(await get(A, 'notiz2')), x: 300, y: 0, w: 160, h: 160 }]);
  // In einer Statusspalte bekommt die neue Karte deren Status
  await put(A, [
    { id: 'spalte', type: 'shape', shape: 'rect', x: 2000, y: 2000, w: 400, h: 600, z: 1, statusCol: true, fill: '#eeeeee', stroke: 'none', text: '' },
    { id: 'kopf', type: 'shape', shape: 'rect', x: 2010, y: 2010, w: 380, h: 40, z: 2, fill: '#ffffff', stroke: 'none', text: 'In Arbeit' },
    { id: 'inspalte', type: 'sticky', x: 2100, y: 2200, w: 200, h: 200, z: 3, fill: '#fff9b1', text: 'Aufgabe\nmit Einzelheiten' },
  ]);
  await select(A, 'inspalte');
  await ctxMore(A, 'In Karte umwandeln');
  const task = await until(async () => {
    const e = await get(B, 'inspalte');
    return e?.type === 'card' && e;
  });
  ok(task && task.title === 'Aufgabe' && task.description === 'mit Einzelheiten' && task.status === 'In Arbeit', 'Status der Spalte', task);

  console.log('=== Frame um die Auswahl, Auswahl eingrenzen');
  await put(A, [
    { id: 'innen', type: 'frame', x: 5000, y: 0, w: 300, h: 200, z: 1, title: 'Innen', fill: '#ffffff', order: 90 },
    { id: 'g1', type: 'sticky', x: 5400, y: 0, w: 100, h: 100, z: 2, fill: '#fff9b1', text: 'eins', groupId: 'gruppe1' },
    { id: 'g2', type: 'sticky', x: 5400, y: 200, w: 100, h: 100, z: 3, fill: '#fff9b1', text: 'zwei', groupId: 'gruppe1' },
    { id: 'g3', type: 'shape', shape: 'rect', x: 5600, y: 0, w: 100, h: 100, z: 4, fill: '#ffffff', stroke: '#1a1a1a', text: 'drei', groupId: 'gruppe1', locked: true },
  ]);
  await select(A, 'innen', 'g1');
  ok((await state(A)).sel.join() === 'g1,g2,g3,innen', 'Ausgangslage: Gruppe und Frame', (await state(A)).sel);
  const stood = await all(A);
  await ctxMore(A, 'Frame um die Auswahl legen');
  await until(() => ev(A, async () => (await import('/js/core.js')).app.editing));
  await A.keyboard.type('Mein Bereich');
  await A.keyboard.press('Enter');
  const area = await until(async () => (await all(B)).find((e) => e.type === 'frame' && e.title === 'Mein Bereich'));
  ok(area && [area.x, area.y, area.w, area.h].join() === '4960,-40,780,380' && area.z < 1, 'Frame mit Rand, unter dem inneren Frame, Name gleich eingetippt', area);
  ok(area && await ev(A, async (id) => {
    const c = await import('/js/core.js');
    return c.frameChildren(c.getEl(id)).map((e) => e.id).sort().join();
  }, area.id) === 'g1,g2,g3,innen', 'alles Gewählte liegt darin');
  ok(JSON.stringify((await all(A)).filter((e) => e.id !== area?.id)) === JSON.stringify(stood), 'sonst ändert sich nichts');
  await undo(A);
  ok(await until(async () => !(await get(B, area.id))), 'ein Schritt für Rückgängig');
  // Eine höhere Ebene ist aktiv: Der neue Frame darf den inneren trotzdem nicht verdecken
  await ev(A, async () => (await import('/js/core.js')).app.sync.op({ op: 'layers', action: 'add', item: { id: 'l_oben', name: 'Oben' } }));
  await until(() => ev(A, async () => (await import('/js/core.js')).app.session.layers?.length === 1));
  await ev(A, async () => (await import('/js/core.js')).setActiveLayer('l_oben'));
  await select(A, 'innen');
  await ctxMore(A, 'Frame um die Auswahl legen');
  await until(() => ev(A, async () => (await import('/js/core.js')).app.editing));
  await A.keyboard.press('Enter');
  const pile = await ev(A, async () => {
    const { app } = await import('/js/core.js');
    return (await import('/js/render.js')).sortForRender([...app.els.values()].filter((e) => e.type === 'frame')).map((e) => e.id);
  });
  ok(pile.length === 2 && pile[1] === 'innen', 'auch mit aktiver höherer Ebene darunter', pile);
  await undo(A);
  await ev(A, async () => (await import('/js/core.js')).setActiveLayer(null));
  await until(async () => (await all(B)).filter((e) => e.type === 'frame').length === 1);
  await select(A, 'innen', 'g1');
  await ctxMore(A, 'Auswahl eingrenzen', 'Notiz (2)');
  ok(await until(async () => (await state(A)).sel.join() === 'g1,g2'), 'nur noch die Notizen, auch aus einer Gruppe', (await state(A)).sel);
  ok(await ev(A, () => [document.getElementById('stage'), document.getElementById('editor')].every((e) => !e.translate)), 'Boardinhalt ist von der Übersetzung des Browsers ausgenommen');

  // Die Hilfselemente wieder zurücknehmen: beide Einfügungen und das Umwandeln dazwischen
  for (let i = 0; i < 3; i++) await undo(A);
  ok(await until(async () => (await all(B)).length === 3), 'wieder nur Notizen und Linie', (await all(B)).map((e) => e.id));

  console.log('=== Form in Linie');
  await select(A);
  await home(A);
  await ev(A, async () => {
    (await import('/js/core.js')).app.toolOpts.shape = 'diamond';
  });
  await tool(A, 'shape');
  await A.mouse.click(300 + 230, 200 + 80);
  const parts = await until(async () => {
    const list = await all(B);
    return list.filter((e) => e.type === 'connector').length === 2 && list;
  });
  const node = parts?.find((e) => e.type === 'shape');
  const [l1, l2] = [parts?.find((e) => e.id === 'linie1'), parts?.find((e) => e.type === 'connector' && e.id !== 'linie1')];
  ok(node?.shape === 'diamond' && l1?.from.id === 'notiz1' && l1.to.id === node.id && l2?.from.id === node.id && l2.to.id === 'notiz2', 'Klick auf die Linie teilt sie', [node, l1, l2]);
  ok(l2?.stroke === '#e03131' && l2.dash === true && [l1, l2].filter((l) => l.label === 'ja').length === 1, 'Stil an beiden, Beschriftung einmal');
  await A.keyboard.press('Escape');
  await until(() => ev(A, async () => !(await import('/js/core.js')).app.editing));
  await undo(A);
  ok(await until(async () => (await all(B)).length === 3 && (await get(B, 'linie1')).to.id === 'notiz2'), 'ein Schritt für Rückgängig', (await all(B)).map((e) => e.id));
  await select(A, 'linie1');
  await ctxMore(A, 'Form einfügen', 'Ellipse');
  ok(await until(async () => (await all(B)).some((e) => e.shape === 'ellipse')), 'auch über das Menü, ohne Maus auf der Fläche');
  await until(() => ev(A, async () => !!(await import('/js/core.js')).app.editing));
  await A.keyboard.press('Escape');
  await until(() => ev(A, async () => !(await import('/js/core.js')).app.editing));
  await undo(A);
  await until(async () => (await all(B)).length === 3);

  console.log('=== Inhalt leeren');
  await ev(B, async () => (await import('/js/core.js')).app.sync.op({ op: 'react', id: 'notiz1', emoji: '👍' }));
  ok(await until(async () => (await get(A, 'notiz1')).reactions), 'Reaktion von B kommt an');
  await select(A, 'notiz1', 'notiz2');
  await ctxMore(A, 'Inhalt leeren');
  await dialog(A);
  ok(await ev(A, () => [...document.querySelectorAll('.clear-content input')].map((i) => i.name).join() === 'text,tags,reactions' && document.querySelector('.clear-content .primary').disabled), 'nur Vorhandenes, nichts vorgewählt');
  await ev(A, () => ['tags', 'reactions'].forEach((n) => document.querySelector(`.clear-content input[name=${n}]`).click()));
  await press(A, '.btn.primary');
  ok(await until(async () => {
    const [x, y] = [await get(A, 'notiz1'), await get(B, 'notiz1')];
    return [x, y].every((e) => !e.tags?.length && !e.reactions && e.text === 'Fett und mehr');
  }), 'Schlagwörter und Reaktionen weg, Text bleibt, bei beiden', await get(B, 'notiz1'));

  console.log('=== Notizformat und Eckenradius');
  await select(A, 'notiz1', 'notiz2');
  await ctxMore(A, 'Form der Notiz', 'Rechteckig');
  ok(await until(async () => {
    const e = await get(B, 'notiz1');
    return Math.abs(e.w / e.h - 1.6) < 0.03;
  }), 'Notizen werden rechteckig', await get(B, 'notiz1'));
  await put(A, [{ id: 'eck', type: 'shape', shape: 'rect', x: 0, y: 300, w: 200, h: 100, z: 5, fill: '#ffffff', stroke: '#1a1a1a', strokeWidth: 2, text: '' }]);
  await select(A, 'eck');
  await ctxMore(A, 'Eckenradius');
  await A.waitForSelector('.popover .opacity-row input');
  await ev(A, () => {
    const r = document.querySelector('.popover .opacity-row input');
    for (const v of [10, 25]) {
      r.value = v;
      r.dispatchEvent(new Event('input', { bubbles: true }));
    }
    r.dispatchEvent(new Event('change', { bubbles: true }));
  });
  ok(await until(async () => (await get(B, 'eck'))?.radius === 25) && await until(() => ev(B, () => !!document.querySelector('#world g[data-id="eck"] rect[rx="25"]'))), 'Radius kommt an', await get(B, 'eck'));
  await undo(A);
  ok(await until(async () => (await get(B, 'eck')).radius === undefined), 'ein Zug, ein Schritt', await get(B, 'eck'));
  await A.keyboard.press('Escape');

  console.log('=== Lasso');
  await put(A, [0, 1, 2].map((i) => ({ id: 'q' + i, type: 'shape', shape: 'rect', x: i * 150, y: 450, w: 100, h: 60, z: 10 + i, fill: '#a6ccf5', stroke: 'none', text: '' })));
  await select(A);
  await home(A);
  await A.keyboard.press('q');
  ok((await state(A)).tool === 'lasso', 'Taste Q');
  // Umfährt q0 und q1 ganz, q2 nur zur Hälfte
  await drag(A, [[-15, 435], [350, 435], [350, 525], [-15, 525], [-15, 440]]);
  let s = await state(A);
  ok(s.sel.join() === 'q0,q1' && s.tool === 'select', 'ab 90 % im Bereich, danach Auswahlwerkzeug', s);

  console.log('=== Gerade Striche');
  await select(A);
  await tool(A, 'highlighter');
  await A.mouse.move(300 + 520, 200 + 100);
  await A.mouse.down();
  await A.keyboard.down('Shift');
  await A.mouse.move(300 + 600, 200 + 130, { steps: 5 });
  await A.mouse.move(300 + 720, 200 + 104, { steps: 5 });
  await A.mouse.up();
  await A.keyboard.up('Shift');
  const stroke = await until(async () => (await all(B)).find((e) => e.type === 'pen'));
  ok(stroke?.points.length === 2 && stroke.h <= 1.5 && Math.abs(stroke.w - 200) < 2, 'Umschalt zeichnet gerade und rastet ein', stroke);

  console.log('=== Bereich vergrößern, auch beim Ansehen');
  await V.bringToFront();
  await home(V);
  await V.keyboard.press('z');
  ok((await state(V)).tool === 'zoom', 'Taste Z für Ansehende');
  await V.keyboard.press('Enter');
  ok(await until(async () => Math.abs((await state(V)).z - 1.5) < 0.01), 'Enter vergrößert beim Ansehen', await state(V));
  await V.keyboard.down('Shift');
  await V.keyboard.press('Enter');
  await V.keyboard.up('Shift');
  ok(await until(async () => Math.abs((await state(V)).z - 1) < 0.01), 'Umschalt+Enter verkleinert', await state(V));
  await home(V);
  const said = (p) => ev(p, () => document.getElementById('toast')?.textContent || '');
  const before = await said(V);
  await V.mouse.click(300 + 80, 200 + 60, { count: 2 });
  ok(await until(async () => Math.abs((await state(V)).z - 2.25) < 0.01) && (await said(V)) === before, 'Doppelklick vergrößert zweimal, ohne Hinweis', [await state(V), await said(V)]);
  await home(V);
  await drag(V, [[0, 0], [160, 100]]);
  ok(await until(async () => (await state(V)).z > 3), 'aufgezogener Bereich füllt die Ansicht', await state(V));
  ok((await state(V)).tool === 'zoom' && !(await V.$('#tools [data-tool=lasso]')), 'Werkzeug bleibt, Lasso fehlt hier');
  await V.keyboard.press('Escape');
  ok(await until(async () => (await state(V)).tool === 'select'), 'Esc beendet das Werkzeug beim Ansehen', await state(V));
  await V.keyboard.press('x');
  ok((await state(V)).tool === 'laser', 'Taste X');
  await V.keyboard.press('Escape');
  ok(await until(async () => (await state(V)).tool === 'select'), 'Esc beendet auch den Laser', await state(V));
  await A.bringToFront();
  await select(A);
  await home(A);
  await tool(A, 'zoom');
  await A.mouse.click(300 + 80, 200 + 60, { count: 2 });
  ok(await until(async () => Math.abs((await state(A)).z - 2.25) < 0.01) && await ev(A, async () => !(await import('/js/core.js')).app.editing), 'Doppelklick auf eine Notiz öffnet dabei keinen Editor', await state(A));
  await tool(A, 'select');
  await home(A);

  console.log('=== Hintergrundfarbe');
  const plain = await ev(A, () => getComputedStyle(document.getElementById('stage')).backgroundColor);
  await put(A, [{ id: 'frei', type: 'text', x: 520, y: 200, w: 200, h: 40, z: 30, text: 'Automatisch', fontSize: 24, color: '#1a1a1a' }]);
  await boardMenu(A, 'Hintergrundfarbe');
  await A.waitForSelector('.popover .color-panel input[type=color]');
  await ev(A, () => {
    const i = document.querySelector('.popover .color-panel input[type=color]');
    i.value = '#10203a';
    i.dispatchEvent(new Event('input', { bubbles: true }));
  });
  for (const [n, p] of [['A', A], ['B', B], ['V', V]]) {
    ok(await until(async () => (await state(p)).background === '#10203a' && await ev(p, () => getComputedStyle(document.getElementById('stage')).backgroundColor === 'rgb(16, 32, 58)')), `${n} sieht die Farbe`, await state(p));
  }
  await A.keyboard.press('Escape');
  const shown = await until(() => ev(B, () => {
    const t = document.querySelector('#world g[data-id="frei"] text');
    return t && t.outerHTML;
  }));
  ok(shown && !shown.includes('#1a1a1a'), 'automatische Schrift wird hell', shown);
  const svg = await ev(A, async () => {
    const { svgString } = await import('/js/exporter.js');
    const { boardBackground } = await import('/js/util.js');
    const { app } = await import('/js/core.js');
    return svgString([...app.els.values()], { board: boardBackground(app.session) });
  });
  ok(svg.includes('#10203a'), 'SVG trägt sie');
  // Präsentation: Fläche und Rand um die Folie
  await put(A, [{ id: 'folie', type: 'frame', x: 1500, y: 0, w: 800, h: 450, z: 0, title: 'Folie', order: 1, fill: '#ffffff' }]);
  await until(() => get(V, 'folie'));
  await V.bringToFront();
  await ev(V, async () => (await import('/js/core.js')).app.emit('present', 'folie'));
  const slide = await until(() => ev(V, () => document.body.classList.contains('presenting') && [getComputedStyle(document.getElementById('present-mask')).boxShadow, getComputedStyle(document.getElementById('stage')).backgroundColor]));
  ok(slide && slide.every((x) => x.includes('rgb(16, 32, 58)')), 'Präsentation zeigt sie um die Folie', slide);
  await V.keyboard.press('Escape');
  await until(() => ev(V, () => !document.body.classList.contains('presenting')));
  await A.bringToFront();
  // Einbettung: eigene Seite ohne Anmeldung
  await api(A, 'PUT', '/api/admin/settings', { collab: { boardEmbeds: true, boardEmbedSites: 'intranet.example.org' } });
  const { token } = (await api(A, 'POST', `/api/boards/${id}/embeds`, {})).body;
  const ctx = await b.createBrowserContext(), E = await ctx.newPage();
  E.on('pageerror', (e) => errs.push('E ' + e.message));
  await E.goto(`${BASE}/embed#${token}`, { waitUntil: 'load' });
  ok(await until(() => ev(E, () => !!document.querySelector('#embed-stage svg') && getComputedStyle(document.getElementById('embed-stage')).backgroundColor === 'rgb(16, 32, 58)')), 'Einbettung zeigt sie', await ev(E, () => document.body.textContent.slice(0, 200)));
  ok(await ev(E, () => [...document.querySelectorAll('#embed-stage text')].some((t) => t.textContent.includes('Automatisch') && !t.outerHTML.includes('#1a1a1a'))), 'mit lesbarer automatischer Schrift');
  await ctx.close();
  await api(A, 'PUT', '/api/admin/settings', { collab: { boardEmbeds: false, boardEmbedSites: '' } });
  await A.bringToFront();
  const denied = await ev(V, async (id) => {
    const { app } = await import('/js/core.js');
    const r = await fetch(`/api/boards/${id}/ops`, { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Vibeboard': '1' }, body: JSON.stringify({ clientId: app.sync.clientId, ops: [{ op: 'background', background: '#ff0000' }] }) });
    return r.status;
  }, id);
  ok(denied === 403 && (await state(A)).background === '#10203a', 'Ansehende ändern sie nicht', denied);
  ok(!(await ev(V, () => {
    document.getElementById('btn-board-menu').click();
    return [...document.querySelectorAll('.popover .mi-label')].some((x) => x.textContent.includes('Hintergrundfarbe'));
  })), 'und sehen den Menüpunkt nicht');
  await open(B, '?transport=poll');
  ok(await until(async () => (await state(B)).background === '#10203a'), 'bleibt nach dem Neuladen');
  // Auf ähnlichem Blau trägt der Auswahlrahmen einen Saum, sonst nicht
  const hem = () => ev(A, () => !!document.querySelector('.sel-hem'));
  await select(A, 'frei');
  ok(!(await until(hem, 600)), 'ohne Bedarf kein Saum am Auswahlrahmen');
  await ev(A, async () => (await import('/js/core.js')).setBackground('#4060f0'));
  ok(await until(hem), 'auf ähnlichem Grund schon');
  await boardMenu(A, 'Hintergrundfarbe');
  await A.waitForSelector('#board-color-reset');
  await ev(A, () => document.getElementById('board-color-reset').click());
  ok(await until(async () => !(await state(B)).background) && await until(() => ev(A, (c) => getComputedStyle(document.getElementById('stage')).backgroundColor === c, plain)), 'zurück zum Standard');

  // Vorschaubild gleich nach dem Import, ohne dass jemand etwas ändert
  const copy = (await api(A, 'POST', '/api/boards', { name: 'Import', background: '#10203a', elements: [{ id: 'i1', type: 'sticky', x: 0, y: 0, w: 200, h: 200, z: 1, fill: '#fff9b1', text: 'Import' }] })).body.id;
  await A.goto(`${BASE}/board/${copy}`, { waitUntil: 'load' });
  const corner = await until(() => ev(A, async (copy) => {
    const r = await fetch(`/api/boards/${copy}/thumb`);
    if (!r.ok) return null;
    const img = await createImageBitmap(await r.blob()), c = document.createElement('canvas');
    c.width = img.width;
    c.height = img.height;
    const g = c.getContext('2d');
    g.drawImage(img, 0, 0);
    return [...g.getImageData(2, 2, 1, 1).data].join();
  }, copy));
  ok(corner === '16,32,58,255', 'Vorschaubild nach dem Import hat die Farbe', corner);

  ok(!errs.length, 'keine Seitenfehler', errs);
  await b.close();
  process.exit(f ? 1 : 0);
})().catch((e) => {
  console.log('ABBRUCH ' + (e.stack || e));
  process.exit(1);
});
