// Einzelne Wörter formatieren: Markieren, Tippen, Rückgängig, Listen, Einfügen, zwei Personen im selben Text
const { launch, BASE, server } = require('./lib');
let f = 0;
const ok = (c, m, x) => {
  console.log((c ? 'ok  ' : 'FAIL') + ' ' + m + (c || x === undefined ? '' : ' → ' + JSON.stringify(x).slice(0, 260)));
  if (!c) f++;
};
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const api = (p, m, u, b) =>
  p.evaluate(
    async (m, u, b) => {
      const r = await fetch(u, {
        method: m,
        headers: { 'Content-Type': 'application/json', 'X-Vibeboard': '1' },
        body: b ? JSON.stringify(b) : undefined,
      });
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
const login = async (p, e, pw) => {
  await p.goto(BASE + '/login', { waitUntil: 'networkidle0' });
  const r = await api(p, 'POST', '/api/auth/login', { login: e, password: pw });
  if (r.status >= 300) throw new Error('login ' + e);
};
const get = (p, id) =>
  p.evaluate(async (id) => {
    const c = await import('/js/core.js');
    return JSON.parse(JSON.stringify(c.getEl(id) || null));
  }, id);
const ev = (p, fn, ...a) => p.evaluate(fn, ...a);
(async () => {
  const b = await launch();
  const errs = [];
  const A = await b.newPage();
  await login(A, 'admin@test.example', 'Rotkehlchen-Wolke-47');
  A.on('pageerror', (e) => errs.push('A ' + e.message));
  const c2 = await b.createBrowserContext();
  const B = await c2.newPage();
  await login(B, 'anna@example.org', 'Gewitter-Laterne-83');
  B.on('pageerror', (e) => errs.push('B ' + e.message));
  const c3 = await b.createBrowserContext();
  const V = await c3.newPage();
  await login(V, 'ben@example.org', 'Gewitter-Laterne-83');
  const open = async (extra = '') => {
    const id = (await api(A, 'POST', '/api/boards', { name: 'P' })).body.id;
    await api(A, 'POST', `/api/boards/${id}/members`, { email: 'anna@example.org', role: 'editor' });
    await api(A, 'POST', `/api/boards/${id}/members`, { email: 'ben@example.org', role: 'viewer' });
    await A.goto(BASE + '/board/' + id + extra, { waitUntil: 'load' });
    await B.goto(BASE + '/board/' + id + extra, { waitUntil: 'load' });
    await wait(1300);
    await A.bringToFront();
    await ev(A, () => document.querySelector('#empty-start .btn:last-child')?.click());
    return id;
  };
  for (const p of [A, B, V]) {
    const c = await p.createCDPSession();
    await c.send('Emulation.setFocusEmulationEnabled', { enabled: true });
  }
  let id = await open();
  await V.goto(BASE + '/board/' + id, { waitUntil: 'load' });
  await wait(1000);
  const mk = (p, type, eid, opts = {}) =>
    ev(
      p,
      async (type, eid, opts) => {
        const c = await import('/js/core.js');
        const e = c.makeElement(type, opts.x || 0, opts.y || 0);
        e.id = eid;
        Object.assign(e, opts);
        c.setEl(e);
      },
      type,
      eid,
      opts,
    );
  const edit = (p, eid) =>
    ev(
      p,
      async (eid) => {
        const c = await import('/js/core.js');
        c.setSelection([]);
        c.startEdit(eid, { selectAll: false });
      },
      eid,
    );
  const stop = (p) => ev(p, async () => (await import('/js/core.js')).finishEdit());
  const mark = (p, a, b) => ev(p, async (a, b) => (await import('/js/core.js')).currentEditor().setSelectionRange(a, b), a, b);
  const field = (p) =>
    ev(p, async () => {
      const e = (await import('/js/core.js')).currentEditor();
      return { id: e.id, value: e.value, from: e.selectionStart, to: e.selectionEnd, focus: document.activeElement === e };
    });
  const key = async (p, k, ...mods) => {
    for (const m of mods) await p.keyboard.down(m);
    await p.keyboard.press(k);
    for (const m of mods.reverse()) await p.keyboard.up(m);
  };
  const until = async (fn, ms = 5000) => {
    for (const end = Date.now() + ms; ; await wait(80)) {
      const v = await fn();
      if (v || Date.now() > end) return v;
    }
  };
  const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
  const runs = async (p, eid) => (await get(p, eid))?.runs || [];
  const button = (p, title) => ev(p, (title) => {
    const find = (t) => [...document.querySelectorAll('#ctxbar .ctx-btn')].find((x) => x.title === t);
    if (!find(title)) find('Text')?.click(); // Zusatzzeile öffnen
    const btn = find(title);
    if (!btn) return null;
    btn.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, cancelable: true }));
    btn.click();
    return true;
  }, title);

  // ---------- Markiertes Wort ----------
  await mk(A, 'sticky', 'n1', { text: 'Bitte bis Freitag prüfen', fontSize: 20 });
  await edit(A, 'n1');
  let e = await field(A);
  ok(e.id === 'editor' && e.focus, 'Ohne Formatierung schreibt man im gewöhnlichen Feld', e);
  await mark(A, 6, 17);
  await key(A, 'b', 'Control');
  e = await field(A);
  ok(e.id === 'rich-editor' && e.focus && e.from === 6 && e.to === 17, 'Strg+B wechselt ins formatierbare Feld, Markierung und Fokus bleiben', e);
  let n = await get(A, 'n1');
  ok(same(n.runs, [{ s: 6, e: 17, b: true }]) && !n.bold, 'Strg+B macht nur das Markierte fett', n);
  ok(await until(async () => same(await runs(B, 'n1'), [{ s: 6, e: 17, b: true }])), 'Die zweite Person sieht es', await runs(B, 'n1'));
  ok(await ev(B, () => [...document.querySelectorAll('[data-id="n1"] tspan')].some((t) => t.getAttribute('font-weight') === 'bold' && t.textContent.includes('Freitag'))), 'Fett steht am richtigen Wort in der Zeichnung');

  // ---------- Tippen ----------
  await mark(A, 17, 17);
  await A.keyboard.type('s');
  await mark(A, 0, 0);
  await A.keyboard.type('Ja, ');
  n = await get(A, 'n1');
  ok(n.text === 'Ja, Bitte bis Freitags prüfen' && same(n.runs, [{ s: 10, e: 22, b: true }]), 'Formatierung läuft beim Weiterschreiben mit und verschiebt sich davor', n);
  e = await field(A);
  ok(e.from === 4 && e.to === 4 && e.value === n.text, 'Die Einfügestelle bleibt hinter dem Getippten', e);
  await key(A, 'Backspace');
  await key(A, 'Delete');
  ok((await get(A, 'n1')).text === 'Ja,itte bis Freitags prüfen', 'Rücktaste und Entf löschen je ein Zeichen', (await get(A, 'n1')).text);
  await mark(A, 0, 0);
  await A.keyboard.type('😀');
  await key(A, 'Backspace');
  ok((await get(A, 'n1')).text === 'Ja,itte bis Freitags prüfen', 'Rücktaste löscht ein Emoji ganz', (await get(A, 'n1')).text);
  await key(A, 'End', 'Control');
  await key(A, 'Enter');
  await key(A, 'Enter');
  await A.keyboard.type('Ende');
  ok((await get(A, 'n1')).text.endsWith('prüfen\n\nEnde'), 'Enter macht Zeilen, auch leere', (await get(A, 'n1')).text);

  // ---------- Rückgängig im Feld ----------
  const now = await get(A, 'n1');
  await mark(A, 0, 12);
  await key(A, 'i', 'Control');
  const slanted = await runs(A, 'n1');
  ok(slanted[0].s === 0 && slanted[0].i && slanted.some((r) => r.b && r.i) && slanted.some((r) => r.b && !r.i), 'Überlappende Formatierung: kursiv nur im markierten Teil', slanted);
  await key(A, 'z', 'Control');
  ok(same(await runs(A, 'n1'), now.runs) && (await get(A, 'n1')).text === now.text, 'Strg+Z nimmt nur die letzte Formatierung zurück', await get(A, 'n1'));
  await key(A, 'y', 'Control');
  ok(same(await runs(A, 'n1'), slanted), 'Strg+Y stellt sie wieder her', await runs(A, 'n1'));
  await key(A, 'z', 'Control');
  await stop(A);
  await wait(400);
  await key(A, 'z', 'Control');
  n = await get(A, 'n1');
  ok(n.text === 'Bitte bis Freitag prüfen' && !n.runs, 'Rückgängig nach dem Schreiben nimmt die ganze Eingabe samt Formatierung zurück', n);
  ok(await until(async () => { const x = await get(B, 'n1'); return x.text === n.text && !x.runs; }), 'auch bei der zweiten Person', await get(B, 'n1'));
  await key(A, 'y', 'Control');
  ok(await until(async () => same((await get(B, 'n1')).runs, (await get(A, 'n1')).runs) && (await runs(B, 'n1')).length > 0), 'Wiederholen bringt sie zurück, beide sehen dasselbe', [await runs(A, 'n1'), await runs(B, 'n1')]);

  // ---------- Leiste und ganzes Element ----------
  await mk(A, 'sticky', 'n2', { text: 'rot und gelb', fontSize: 20, x: 300 });
  await edit(A, 'n2');
  await mark(A, 0, 3);
  await wait(100);
  ok(await button(A, 'Durchgestrichen'), 'Knopf in der Leiste vorhanden');
  ok(same(await runs(A, 'n2'), [{ s: 0, e: 3, x: true }]), 'Knopf wirkt auf das markierte Wort', await runs(A, 'n2'));
  await mark(A, 8, 12);
  await wait(100);
  await button(A, 'Textmarker');
  await wait(150);
  await ev(A, () => {
    const s = [...document.querySelectorAll('.popover .swatch')][1];
    s.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, cancelable: true }));
    s.click();
  });
  const h = (await runs(A, 'n2')).find((r) => r.s === 8);
  ok(h?.e === 12 && /^#/.test(h.h || ''), 'Textmarker färbt das markierte Wort', await runs(A, 'n2'));
  ok((await field(A)).focus, 'Danach schreibt man weiter', await field(A));
  await mark(A, 5, 5);
  await key(A, 'b', 'Control');
  n = await get(A, 'n2');
  ok(n.bold === true && n.runs.length === 2, 'Strg+B ohne Markierung macht den ganzen Text fett', n);
  await mark(A, 0, 3);
  await key(A, 'b', 'Control');
  ok((await runs(A, 'n2'))[0].b === false, 'Ein Wort in fettem Text lässt sich normal setzen', await runs(A, 'n2'));
  await stop(A);
  ok(await until(async () => ev(B, () => !!document.querySelector('[data-id="n2"] rect[fill="#ffec99"]'))), 'Die Fläche des Textmarkers wird gezeichnet');
  await ev(A, async () => (await import('/js/core.js')).setSelection(['n2']));
  await wait(100);
  await button(A, 'Fett');
  n = await get(A, 'n2');
  ok(!n.bold && n.runs.every((r) => r.b === undefined), 'Fett für das ganze Element gilt auch für einzeln formatierte Wörter', n);
  ok(await until(async () => same(await runs(B, 'n2'), n.runs)), 'und beide sehen dasselbe', [await runs(B, 'n2'), n.runs]);

  // ---------- Ganzer Text markiert ----------
  await mk(A, 'sticky', 'n6', { text: 'ganz normal', fontSize: 20, x: 600 });
  await ev(A, async () => (await import('/js/core.js')).startEdit('n6'));
  await key(A, 'b', 'Control');
  n = await get(A, 'n6');
  ok(n.bold === true && !n.runs && (await field(A)).id === 'editor', 'Gleich nach dem Öffnen gilt Strg+B dem ganzen Element, das Feld bleibt das gewöhnliche', n);
  await stop(A);

  // ---------- Ohne Editor formatieren, während jemand tippt ----------
  await mk(A, 'sticky', 'n7', { text: 'Hallo Welt', fontSize: 20, x: 600, y: 300, runs: [{ s: 6, e: 10, c: '#e03131' }] });
  await until(() => get(B, 'n7'));
  await edit(B, 'n7');
  await mark(B, 0, 0);
  await wait(300);
  await Promise.all([
    B.keyboard.type('Oh, '),
    ev(A, async () => { const c = await import('/js/core.js'); c.setSelection(['n7']); c.markWhole('#ffec99'); }),
  ]);
  const red = (e) => (e.runs || []).filter((r) => r.c).map((r) => e.text.slice(r.s, r.e)).join('|');
  ok(await until(async () => { const [x, y] = [await get(A, 'n7'), await get(B, 'n7')]; return x.text === 'Oh, Hallo Welt' && same(x.runs, y.runs) && red(x) === 'Welt'; }), 'Textmarker von außen und Tippen gleichzeitig: Rot bleibt auf „Welt“, beide sehen dasselbe', [await get(A, 'n7'), await get(B, 'n7')]);
  await stop(B);
  await ev(A, async () => (await import('/js/core.js')).undo());
  ok(await until(async () => { const y = await get(B, 'n7'); return red(y) === 'Welt' && !y.runs.some((r) => r.h); }), 'Rückgängig entfernt nur den Textmarker', await get(B, 'n7'));

  // ---------- Zwei Personen im selben Text ----------
  await mk(A, 'sticky', 'n3', { text: 'eins zwei drei', fontSize: 20, y: 300 });
  await until(() => get(B, 'n3'));
  await edit(A, 'n3');
  await edit(B, 'n3');
  await wait(300);
  await mark(A, 5, 9);
  await mark(B, 0, 0);
  await Promise.all([key(A, 'b', 'Control'), B.keyboard.type('Los: ')]);
  const both = async () => {
    const [x, y] = [await get(A, 'n3'), await get(B, 'n3')];
    return x.text === 'Los: eins zwei drei' && x.text === y.text && same(x.runs, y.runs) && same(x.runs, [{ s: 10, e: 14, b: true }]);
  };
  ok(await until(both), 'Formatieren und Tippen gleichzeitig: Fett bleibt am richtigen Wort', [await get(A, 'n3'), await get(B, 'n3')]);
  ok((await field(B)).id === 'rich-editor' && (await field(B)).focus, 'Die zweite Person schreibt im formatierten Text weiter', await field(B));
  await B.keyboard.type('jetzt ');
  ok(await until(async () => (await get(A, 'n3')).text === 'Los: jetzt eins zwei drei' && same(await runs(A, 'n3'), [{ s: 16, e: 20, b: true }])), 'Ihre Eingabe geht an der alten Stelle weiter', await get(A, 'n3'));
  await key(A, 'z', 'Control');
  ok(await until(async () => (await get(B, 'n3')).text === 'Los: jetzt eins zwei drei' && !(await runs(B, 'n3')).length), 'Rückgängig nimmt nur das eigene Fett zurück, der Text der anderen bleibt', await get(B, 'n3'));
  await stop(A);
  await stop(B);

  // ---------- Silbenkomposition, Einfügen, Listen ----------
  await mk(A, 'sticky', 'n4', { text: 'ab', fontSize: 20, x: 300, y: 300, runs: [{ s: 0, e: 1, b: true }] });
  await edit(A, 'n4');
  e = await field(A);
  ok(e.id === 'rich-editor' && e.focus, 'Formatierter Text öffnet gleich das formatierbare Feld', e);
  await mark(A, 2, 2);
  const cdp = await A.createCDPSession();
  await cdp.send('Input.imeSetComposition', { text: 'に', selectionStart: 1, selectionEnd: 1 });
  await cdp.send('Input.imeSetComposition', { text: 'にほ', selectionStart: 2, selectionEnd: 2 });
  await cdp.send('Input.insertText', { text: '日本' });
  ok(await until(async () => (await get(A, 'n4')).text === 'ab日本'), 'Silbenkomposition landet einmal im Text', [await get(A, 'n4'), await field(A)]);
  ok(same(await runs(A, 'n4'), [{ s: 0, e: 1, b: true }]), 'und lässt die Formatierung in Ruhe', await runs(A, 'n4'));
  await ev(A, async () => {
    const f = (await import('/js/core.js')).currentEditor();
    const d = new DataTransfer();
    d.setData('text/plain', 'x\r\n<b>y</b>');
    d.setData('text/html', '<img src=x onerror="window.pwned=1"><b>y</b>');
    f.dispatchEvent(new InputEvent('beforeinput', { inputType: 'insertFromPaste', dataTransfer: d, bubbles: true, cancelable: true }));
  });
  ok((await get(A, 'n4')).text === 'ab日本x\n<b>y</b>' && !(await ev(A, () => window.pwned || document.querySelector('#rich-editor img'))), 'Eingefügtes bleibt Text, fremdes HTML kommt nicht in die Seite', await get(A, 'n4'));
  await key(A, 'a', 'Control');
  await A.keyboard.type('- eins');
  await key(A, 'Enter');
  await A.keyboard.type('zwei');
  ok((await get(A, 'n4')).text === '• eins\n• zwei', 'Listen entstehen auch im formatierbaren Feld', (await get(A, 'n4')).text);
  await stop(A);

  // ---------- Server ----------
  const post = (p, ops) => ev(p, async (ops) => {
    const c = await import('/js/core.js');
    const r = await fetch(`/api/boards/${location.pathname.split('/').pop()}/ops`, { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Vibeboard': '1' }, body: JSON.stringify({ clientId: c.app.sync.clientId, ops }) });
    return r.status;
  }, ops);
  await mk(A, 'sticky', 'n5', { text: 'eins zwei', fontSize: 20, y: 600, runs: [{ s: 5, e: 9, b: true }] });
  await until(() => get(B, 'n5'));
  await post(A, [{ op: 'patch', id: 'n5', set: { text: 'Und eins zwei' } }]);
  ok(await until(async () => same(await runs(B, 'n5'), [{ s: 9, e: 13, b: true }])), 'Neuer Text ohne Angabe zur Formatierung: Sie wandert mit', await get(B, 'n5'));
  await post(A, [{ op: 'patch', id: 'n5', set: { runs: [{ s: 0, e: 3, c: '"><script>', b: true, l: 'javascript:alert(1)', evil: 1 }] } }]);
  ok(await until(async () => same(await runs(B, 'n5'), [{ s: 0, e: 3, b: true }])), 'Unerlaubte Angaben entfallen auf dem Server', await get(B, 'n5'));
  // ---------- Links ----------
  await mk(A, 'sticky', 'n8', { text: 'Siehe Anleitung hier', fontSize: 20, y: 900 });
  await edit(A, 'n8');
  await mark(A, 6, 15);
  await wait(150);
  ok(await button(A, 'Link für markierte Wörter'), 'Link-Knopf gilt für die markierten Wörter');
  await until(() => ev(A, () => !!document.querySelector('.modal-back input')));
  const address = async (v) => {
    await ev(A, (v) => {
      const i = document.querySelector('.modal-back input');
      i.value = v;
      i.form.requestSubmit();
    }, v);
    await wait(100);
  };
  await wait(50);
  await address('javascript:alert(1)');
  ok(await ev(A, () => !!document.querySelector('.modal-back')) && !(await runs(A, 'n8')).length, 'Unerlaubte Adresse wird abgelehnt, der Dialog bleibt');
  await address('example.org/hilfe');
  ok(same(await runs(A, 'n8'), [{ s: 6, e: 15, l: 'https://example.org/hilfe' }]), 'Adresse steht am Wort', await runs(A, 'n8'));
  e = await field(A);
  ok(e.focus && e.from === 6 && e.to === 15, 'Danach ist das Wort weiter markiert und das Feld aktiv', e);
  await mark(A, 15, 15);
  await A.keyboard.type('en');
  ok(same(await runs(A, 'n8'), [{ s: 6, e: 15, l: 'https://example.org/hilfe' }]), 'Weitergeschriebenes gehört nicht zum Link', await runs(A, 'n8'));
  await stop(A);
  await until(async () => (await runs(V, 'n8')).length);
  const click = async (p, ...mods) => {
    await ev(p, async () => {
      const c = await import('/js/core.js');
      window.opened = [];
      window.open = (u) => { window.opened.push(u); return null; };
      c.fitTo({ x: 0, y: 900, w: 200, h: 200 }, { pad: 200, maxZ: 1 });
    });
    await wait(700);
    const at = await ev(p, () => {
      const r = document.querySelector('[data-id="n8"] [data-href]').getBoundingClientRect();
      return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
    });
    for (const m of mods) await p.keyboard.down(m);
    await p.mouse.click(at.x, at.y);
    for (const m of mods) await p.keyboard.up(m);
    await wait(150);
    return ev(p, () => window.opened);
  };
  ok(!(await click(A)).length, 'Beim Bearbeiten wählt ein Klick nur aus');
  ok(same(await click(A, 'Control'), ['https://example.org/hilfe']), 'Strg+Klick öffnet den Link', await ev(A, () => window.opened));
  await V.bringToFront();
  ok(same(await click(V), ['https://example.org/hilfe']), 'Beim Betrachten genügt ein Klick', await ev(V, () => window.opened));
  const pulled = await ev(V, async () => {
    const c = await import('/js/core.js');
    window.opened = [];
    const r = document.querySelector('[data-id="n8"] [data-href]').getBoundingClientRect();
    return { x: r.left + r.width / 2, y: r.top + r.height / 2, vx: c.app.view.x };
  });
  await V.mouse.move(pulled.x, pulled.y);
  await V.mouse.down();
  await V.mouse.move(pulled.x + 80, pulled.y, { steps: 4 });
  await V.mouse.up();
  await wait(150);
  const after = await ev(V, async () => ({ vx: (await import('/js/core.js')).app.view.x, opened: window.opened }));
  ok(!after.opened.length && after.vx !== pulled.vx, 'Ziehen ab einem verlinkten Wort verschiebt die Ansicht, statt den Link zu öffnen', { pulled, after });
  await A.bringToFront();

  // ---------- Formatiert einfügen ----------
  const paste = (p, data) => ev(p, async (data) => {
    const f = (await import('/js/core.js')).currentEditor();
    const d = new DataTransfer();
    for (const [k, v] of Object.entries(data)) d.setData(k, v);
    f.dispatchEvent(new ClipboardEvent('paste', { clipboardData: d, bubbles: true, cancelable: true }));
  }, data);
  await mk(A, 'sticky', 'n9', { text: 'Start: ', fontSize: 20, x: 300, y: 900 });
  await edit(A, 'n9');
  await paste(A, { 'text/plain': 'fett und Link\nneu', 'text/html': '<b style="font-weight:normal"><p><b>fett</b> und <a href="https://example.org/x" onclick="window.pwned=1">Link</a><img src=x onerror="window.pwned=1"></p><p style="color:red"><em>neu</em></p></b>' });
  n = await get(A, 'n9');
  ok(n.text === 'Start: fett und Link\nneu' && same(n.runs, [{ s: 7, e: 11, b: true }, { s: 16, e: 20, l: 'https://example.org/x' }, { s: 21, e: 24, i: true }]), 'Fett, kursiv und Links kommen beim Einfügen mit, Farben nicht', n);
  ok(!(await ev(A, () => window.pwned)), 'Fremdes HTML wird nicht ausgeführt');
  await key(A, 'z', 'Control');
  ok((await get(A, 'n9')).text === 'Start: ' && !(await runs(A, 'n9')).length, 'Strg+Z nimmt das Eingefügte zurück', await get(A, 'n9'));
  await paste(A, { 'text/plain': 'a b', 'text/html': '<b>etwas anderes</b>' });
  ok(!(await runs(A, 'n9')).length, 'HTML, das nicht zum Text passt, zählt nicht', await get(A, 'n9'));
  await stop(A);

  // ---------- PowerPoint hin und zurück ----------
  const px = await ev(A, async () => {
    const { buildPptx } = await import('/js/pptx-export.js');
    const { parsePptx } = await import('/js/pptx-import.js');
    const { readZip } = await import('/js/zip.js');
    const c = await import('/js/core.js');
    const el = { id: 'p1', type: 'sticky', x: 0, y: 0, w: 300, h: 200, fontSize: 20, fill: '#fff9b1', textColor: '#1a1a1a', text: 'Ein <Wort> & mehr\nzweite Zeile', runs: [{ s: 4, e: 10, b: true, h: '#ffec99' }, { s: 13, e: 17, l: 'https://example.org/?a=1&b=2' }, { s: 18, e: 24, i: true, c: '#e03131' }] };
    const buf = await (await buildPptx([{ bounds: { x: 0, y: 0, w: 400, h: 300 }, elements: [el] }], c.getEl)).arrayBuffer();
    const z = await readZip(buf);
    const slide = await z.text('ppt/slides/slide1.xml'), rel = await z.text('ppt/slides/_rels/slide1.xml.rels');
    const bad = [slide, rel].some((x) => new DOMParser().parseFromString(x, 'application/xml').querySelector('parsererror'));
    const back = (await parsePptx(buf)).elements.find((x) => String(x.text).includes('Wort'));
    return { bad, rel: rel.includes('TargetMode="External"'), text: back?.text, bold: back?.bold, looks: (back?.runs || []).map(({ s, e, ...a }) => [back.text.slice(s, e), a]) };
  });
  const lookOf = (w) => (px.looks.find((x) => x[0] === w) || [])[1] || {};
  ok(!px.bad && px.rel && px.text === 'Ein <Wort> & mehr\nzweite Zeile' && !px.bold, 'PowerPoint: gültiges XML, Text und Adresse vorhanden', px);
  ok(lookOf('<Wort>').b && lookOf('<Wort>').h?.toLowerCase() === '#ffec99' && lookOf('mehr').l === 'https://example.org/?a=1&b=2' && lookOf('zweite').i && lookOf('zweite').c?.toLowerCase() === '#e03131' && px.looks.length === 3, 'PowerPoint: Formatierung und Link kommen beim Import zurück', px.looks);

  // Nur ein späteres Wort ist fett
  const foreign = await ev(A, async () => {
    const { buildPptx } = await import('/js/pptx-export.js');
    const { parsePptx } = await import('/js/pptx-import.js');
    const c = await import('/js/core.js');
    const el = { id: 'p2', type: 'sticky', x: 0, y: 0, w: 300, h: 200, fontSize: 20, fill: '#fff9b1', text: 'normal wichtig', runs: [{ s: 7, e: 14, b: true, c: '#e03131' }] };
    const buf = await (await buildPptx([{ bounds: { x: 0, y: 0, w: 400, h: 300 }, elements: [el] }], c.getEl)).arrayBuffer();
    const back = (await parsePptx(buf)).elements.find((x) => x.text === 'normal wichtig');
    return { bold: !!back?.bold, runs: back?.runs };
  });
  ok(!foreign.bold && foreign.runs?.length === 1 && foreign.runs[0].s === 7 && foreign.runs[0].b, 'PowerPoint: Ein fettes Wort macht nicht den ganzen Text fett', foreign);

  ok(errs.length === 0, 'keine Skriptfehler', errs);
  await b.close();
  await server.stop?.();
  console.log(f ? `${f} fehlgeschlagen` : 'alles ok');
  process.exit(f ? 1 : 0);
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
