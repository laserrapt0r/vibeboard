// Eigene Kartenfelder und Ebenen: zwei Personen, einmal mit Live-Stream, einmal im Rückfall-Transport
const { launch, BASE, pickMenu, boardMenu } = require('./lib');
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
const login = async (p, e, pw) => {
  await p.goto(BASE + '/login', { waitUntil: 'networkidle0' });
  const r = await api(p, 'POST', '/api/auth/login', { login: e, password: pw });
  if (r.status >= 300) throw new Error('login ' + e);
};
// Auf ein Ergebnis warten statt eine feste Zeit. fn läuft im Browser und bekommt core.js als erstes Argument.
const until = async (p, m, fn, ...a) => {
  const end = Date.now() + 15000;
  let v;
  do {
    v = await core(p, fn, ...a);
    if (v) return ok(true, m);
    await wait(100);
  } while (Date.now() < end);
  ok(false, m, v);
};
const core = (p, fn, ...a) => p.evaluate(`import('/js/core.js').then((c) => (${fn.toString()})(c, ...${JSON.stringify(a)}))`);
const seen = (c, id) => {
  const n = document.querySelector(`g[data-id="${id}"]`);
  return !!n && n.getBoundingClientRect().width > 0;
};
const gone = (c, id) => {
  const n = document.querySelector(`g[data-id="${id}"]`);
  return !n || !(n.getBoundingClientRect().width > 0);
};
const click = (p, sel, text = '') => core(p, (c, sel, text) => {
  const n = [...document.querySelectorAll(sel)].filter((x) => x.textContent.includes(text)).pop();
  if (!n) throw new Error('fehlt: ' + sel + ' ' + text);
  n.click();
}, sel, text);
const fill = (p, sel, value) => core(p, (c, sel, value) => {
  const n = [...document.querySelectorAll(sel)].pop();
  n.value = value;
  n.dispatchEvent(new Event('input', { bubbles: true }));
  n.dispatchEvent(new Event('change', { bubbles: true }));
}, sel, value);

(async () => {
  const b = await launch();
  const errs = [];
  const A = await b.newPage();
  await login(A, 'admin@test.example', 'Rotkehlchen-Wolke-47');
  const B = await (await b.createBrowserContext()).newPage();
  await login(B, 'ben@example.org', 'Gewitter-Laterne-83');
  A.on('pageerror', (e) => errs.push('A ' + e.message));
  B.on('pageerror', (e) => errs.push('B ' + e.message));
  for (const transport of ['', '?transport=poll']) {
    console.log('=== ' + (transport ? 'Rückfall-Transport' : 'Live-Stream'));
    const card = (id, x, title) => ({ id, type: 'card', x, y: 0, w: 260, h: 200, title, z: 1 });
    const id = (await api(A, 'POST', '/api/boards', { name: 'Felder', elements: [card('k1', 0, 'Erste'), card('k2', 300, 'Zweite'), { id: 's1', type: 'sticky', x: 0, y: 300, w: 160, h: 160, text: 'Notiz', z: 2 }, { id: 's2', type: 'sticky', x: 300, y: 300, w: 160, h: 160, text: 'Andere', z: 3 }, { id: 'v1', type: 'connector', from: { id: 's1' }, to: { id: 's2' }, z: 4 }] })).body.id;
    await api(A, 'POST', `/api/boards/${id}/members`, { email: 'ben@example.org', role: 'editor' });
    for (const p of [A, B]) {
      await p.bringToFront();
      await p.goto(BASE + '/board/' + id + transport, { waitUntil: 'load' });
      await until(p, 'Board geladen', (c) => c.app.els.size === 5 && c.app.sync?.connected);
      await core(p, (c) => c.fitAll(false));
    }

    // Felder anlegen, über den Dialog
    await A.bringToFront();
    await boardMenu(A, 'Kartenfelder');
    const add = async (name, type, options) => {
      await click(A, '.modal .btn.primary', 'Neues Feld');
      await fill(A, '.modal input[required]', name);
      await fill(A, '.modal form select', type);
      if (options) await fill(A, '.modal form textarea', options);
      await click(A, '.modal form .btn.primary');
      await until(A, `Feld „${name}“ steht in der Liste`, (c, name) => (c.app.session.cardFields || []).some((x) => x.name === name) && [...document.querySelectorAll('.modal .config-name')].some((n) => n.textContent.includes(name)), name);
    };
    await add('Aufwand', 'number');
    await add('Bereich', 'select', 'Technik\nVertrieb\n\nTechnik');
    await until(B, 'zweite Person kennt die Felder', (c) => (c.app.session.cardFields || []).length === 2 && c.app.session.cardFields[1].options.join() === 'Technik,Vertrieb');
    await A.keyboard.press('Escape');

    // Werte im Kartendialog; gleichzeitige Änderungen verschiedener Felder bleiben beide
    const [zahl, bereich] = await core(A, (c) => c.app.session.cardFields.map((x) => x.id));
    await core(A, (c) => c.app.emit('editCard', 'k1'));
    await fill(A, `.modal [data-field="${zahl}"]`, 'viel');
    await click(A, '.modal .btn.primary', 'Speichern');
    ok(await core(A, (c) => !!document.querySelector('.modal .card-fields')), 'falsche Zahl wird nicht gespeichert');
    await fill(A, `.modal [data-field="${zahl}"]`, '2,5');
    await click(A, '.modal .btn.primary', 'Speichern');
    await core(B, (c, k) => c.act(() => c.updateEl('k1', { [k]: 'Vertrieb' })), bereich);
    for (const [p, n] of [[A, 'erste'], [B, 'zweite']]) await until(p, `${n} Person sieht beide Werte auf der Karte`, (c, z, w) => {
      const e = c.getEl('k1'), t = document.querySelector('g[data-id="k1"]')?.textContent || '';
      return e[z] === '2.5' && e[w] === 'Vertrieb' && t.includes('Aufwand') && t.includes('Vertrieb');
    }, zahl, bereich);

    // Kanban nach dem Auswahlfeld
    await core(A, (c) => c.app.emit('openCardViews'));
    await until(A, 'Kanban bietet das Auswahlfeld an', () => !!document.querySelector('.kanban-by select'));
    await fill(A, '.kanban-by select', bereich);
    await until(A, 'Spalten sind die Auswahlwerte', () => [...document.querySelectorAll('.kanban-col')].map((n) => n.getAttribute('aria-label')).join('|') === 'Ohne „Bereich“|Technik|Vertrieb');
    await fill(A, '.kanban-card select[data-focus="k2:status"]', 'Technik');
    await until(B, 'Verschieben setzt den Wert, nicht den Status', (c, k) => c.getEl('k2')[k] === 'Technik' && !c.getEl('k2').status, bereich);
    await fill(A, '.kanban-by select', '');
    await A.keyboard.press('Escape');
    await until(A, 'Ansicht geschlossen', () => !document.querySelector('.modal-back'));

    // Ebenen
    await boardMenu(A, 'Ebenen');
    await click(A, '#sidepanel .side-actions .btn');
    await until(A, 'fragt nach dem Namen', () => !!document.querySelector('.modal form input'));
    await fill(A, '.modal form input', 'Entwurf');
    await click(A, '.modal form .btn.primary');
    await until(B, 'zweite Person kennt die Ebene', (c) => c.app.session.layers?.[0]?.name === 'Entwurf');
    const layer = await core(A, (c) => c.app.session.layers[0].id);
    await core(A, (c, l) => {
      c.setSelection(['s1']);
      c.moveToLayer(l);
    }, layer);
    await until(B, 'Verschieben kommt an', (c, l) => c.getEl('s1').layer === l, layer);
    await click(A, `#sidepanel [data-key="${layer}:eye"]`);
    await until(A, 'ausgeblendet: Notiz und ihr Verbinder verschwinden', gone, 's1');
    ok(await core(A, gone, 'v1') && await core(A, seen, 's2'), 'Verbinder weg, anderes bleibt');
    ok(await core(B, seen, 's1'), 'andere sehen die Ebene weiter');
    await click(A, `#sidepanel [data-key="${layer}:eye"]`);
    await until(A, 'wieder eingeblendet', seen, 's1');
    // Frame samt Inhalt löschen: Ausgeblendetes nicht ungefragt mitnehmen
    await core(A, (c, l) => {
      c.act(() => c.setEl({ ...c.makeElement('frame', -50, 250, {}), id: 'rahmen', x: -50, y: 250, w: 260, h: 260, title: 'Rahmen' }));
      c.showLayer(l, false);
      c.setSelection(['rahmen']);
      c.deleteFramesWithContent();
    }, layer);
    await until(A, 'Rückfrage nennt ausgeblendeten Inhalt', () => /ausgeblendet/.test(document.querySelector('.modal')?.textContent || ''));
    await click(A, '.modal .btn', 'Abbrechen');
    ok(await core(A, (c) => !!c.getEl('s1') && !!c.getEl('rahmen')), 'abgebrochen: nichts gelöscht');
    await core(A, (c, l) => {
      c.showLayer(l);
      c.deleteEls(['rahmen']);
    }, layer);
    await click(A, `#sidepanel [data-key="${layer}:lock"]`);
    await until(B, 'Sperre gilt für alle', (c) => c.isLocked(c.getEl('s1')) && !c.isLocked(c.getEl('s2')));
    // Am Browser vorbei: Der Server lehnt ab und stellt den Stand wieder her
    await core(B, (c) => c.app.sync.op({ op: 'upsert', el: { ...c.getEl('s1'), text: 'überschrieben' } }));
    await wait(800);
    ok(await core(A, (c) => c.getEl('s1').text === 'Notiz'), 'Server setzt die Sperre durch');
    await click(A, `#sidepanel [data-key="${layer}:more"]`);
    await pickMenu(A, 'Ebene löschen');
    await click(A, '.modal .btn.danger');
    await until(B, 'gelöschte Ebene: Inhalt bleibt und ist frei', (c) => !c.app.session.layers.length && c.getEl('s1')?.text === 'Notiz' && !c.isLocked(c.getEl('s1')));
    // Gelöschtes Feld: Der Wert verschwindet auch im Browser der anderen
    await core(A, (c, k) => c.app.sync.op({ op: 'cardFields', action: 'remove', id: k }), zahl);
    await until(B, 'Feld und Wert sind weg, andere Werte bleiben', (c, z, w) => c.app.session.cardFields.length === 1 && c.getEl('k1')[z] === undefined && c.getEl('k1')[w] === 'Vertrieb', zahl, bereich);
  }
  ok(!errs.length, 'keine Seitenfehler', errs);
  await b.close();
  process.exit(f ? 1 : 0);
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
