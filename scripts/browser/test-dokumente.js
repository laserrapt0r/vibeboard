// Dokumente auf dem Board: anlegen, schreiben, formatieren, gleichzeitig ändern, abhaken, Markdown, Kopieren und Rückgängig, Lesen ohne Schreibrecht
const { launch, BASE, roleArrived, boardMenu } = require('./lib');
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
const value = (p) => p.evaluate(() => document.querySelector('#doc-field').value);
const has = (p, m, want) => until(p, m, (want) => document.querySelector('#doc-field')?.value === want || document.querySelector('#doc-field')?.value, want);
const saved = (p) => until(p, 'gespeichert', () => document.querySelector('#doc-state')?.textContent === 'Gespeichert' || document.querySelector('#doc-state')?.textContent);
const mark = (p, word) => p.evaluate((word) => {
  const n = document.querySelector('#doc-field'), at = n.value.indexOf(word);
  n.focus();
  n.setSelectionRange(at, at + word.length);
}, word);
const caret = (p, at) => p.evaluate((at) => {
  const n = document.querySelector('#doc-field');
  n.focus();
  n.setSelectionRange(at < 0 ? n.value.length : at, at < 0 ? n.value.length : at);
}, at);
const closeDoc = async (p) => {
  await core(p, () => document.querySelector('.doc-modal').dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })));
  await until(p, 'Ansicht geschlossen', () => !document.querySelector('.doc-modal'));
};
const openDoc = async (p, id) => {
  await p.bringToFront();
  await core(p, (c, id) => c.startEdit(id), id);
  await until(p, 'Ansicht offen', () => !!document.querySelector('.doc-modal #doc-title'));
};
const ADMIN = ['admin@test.example', 'Rotkehlchen-Wolke-47'], BEN = ['ben@example.org', 'Gewitter-Laterne-83'];

(async () => {
  const b = await launch();
  const errs = [];
  const A = await b.newPage();
  await login(A, ...ADMIN);
  const B = await (await b.createBrowserContext()).newPage();
  await login(B, ...BEN);
  for (const [n, p] of [['A', A], ['B', B]]) p.on('pageerror', (e) => errs.push(`${n} ${e.message}`));
  const id = (await api(A, 'POST', '/api/boards', { name: 'Handbuch', elements: [{ id: 'n1', type: 'sticky', x: 900, y: 0, w: 160, h: 160, text: 'Daneben', z: 1 }] })).body.id;
  await api(A, 'POST', `/api/boards/${id}/members`, { email: BEN[0], role: 'editor', notify: false });
  const load = async (p, search = '') => {
    await p.bringToFront();
    await p.goto('about:blank');
    await p.goto(`${BASE}/board/${id}${search}`, { waitUntil: 'load' });
    await until(p, 'Board geladen', async () => {
      const { app } = await import('/js/core.js');
      return app.loaded === true && app.els.size >= 1 && !!app.sync?.connected;
    });
  };
  await load(B, '?transport=poll');
  await load(A);

  /* ---- Anlegen und Schreiben ---- */
  const doc = await core(A, (c) => {
    const el = c.makeElement('doc', 200, 200, {});
    c.act(() => c.addElements([el]));
    c.startEdit(el.id);
    return el.id;
  });
  await until(A, 'neues Dokument öffnet sich zum Schreiben', () => document.activeElement?.id === 'doc-title' && !!document.querySelector('#doc-field'));
  await A.keyboard.type('Leitfaden');
  await A.keyboard.press('Tab');
  await caret(A, 0);
  await A.keyboard.type('# Start');
  await A.keyboard.press('Enter');
  await A.keyboard.type('Ein wichtiger Satz');
  await A.keyboard.press('Enter');
  await A.keyboard.type('- eins');
  await A.keyboard.press('Enter');
  await A.keyboard.type('zwei');
  await A.keyboard.press('Enter');
  await A.keyboard.press('Enter');
  await A.keyboard.type('- [ ] offen');
  await A.keyboard.press('Enter');
  await A.keyboard.type('auch offen');
  const first = '# Start\nEin wichtiger Satz\n- eins\n- zwei\n- [ ] offen\n- [ ] auch offen';
  await has(A, 'Listen laufen mit der Eingabetaste weiter und enden auf einem leeren Punkt', first);
  await mark(A, 'wichtiger');
  await click(A, '.doc-tools [data-format=b]');
  await mark(A, 'Satz');
  await click(A, '.doc-tools [data-format=code]');
  await has(A, 'Code im Text', first.replace('Satz', '`Satz`'));
  await saved(A);
  await until(A, 'Gliederung nennt die Überschrift', () => document.querySelector('.doc-outline .doc-jump')?.textContent === 'Start');
  await click(A, '#doc-mode');
  await until(A, 'Lesen zeigt die Formatierung', () => {
    const r = document.querySelector('#doc-read');
    return !!r && r.querySelector('h3')?.textContent === 'Start' && r.querySelector('code')?.textContent === 'Satz' && r.querySelectorAll('ul:not(.tasks) > li').length === 2 && r.querySelectorAll('[data-box]').length === 2
      && [...r.querySelectorAll('span')].some((x) => x.textContent === 'wichtiger' && x.style.fontWeight === 'bold');
  });

  /* ---- Zweite Person: Karte mit Vorschau, lesen, abhaken, gleichzeitig schreiben ---- */
  await B.bringToFront();
  await until(B, 'auf dem Board stehen Titel und Anfang, nicht der Inhalt', async (doc) => {
    const el = (await import('/js/core.js')).app.els.get(doc);
    return !!el && el.title === 'Leitfaden' && el.excerpt.includes('Start') && el.docLen > 20 && !('body' in el);
  }, doc);
  await openDoc(B, doc);
  await until(B, 'öffnet sich zum Lesen', () => (document.querySelector('#doc-read')?.textContent || '').includes('auch offen') && document.querySelector('#doc-title').value === 'Leitfaden');
  await click(B, '#doc-read [data-box]');
  await A.bringToFront();
  await until(A, 'Abgehaktes kommt an', () => [...document.querySelectorAll('#doc-read [data-box]')].map((x) => x.checked).join() === 'false,true');
  for (const p of [A, B]) {
    await p.bringToFront();
    await click(p, '#doc-mode');
    await until(p, 'zum Schreiben offen', () => !!document.querySelector('#doc-field'));
  }
  // Beide schreiben, bevor sie voneinander wissen
  await A.evaluate(() => {
    const n = document.querySelector('#doc-field'), at = n.value.indexOf('Ein ');
    n.focus();
    n.setSelectionRange(at, at);
  });
  await caret(B, -1);
  await B.keyboard.type(' und mehr');
  await A.bringToFront();
  await A.keyboard.type('Dies: ');
  const both = '# Start\nDies: Ein wichtiger `Satz`\n- eins\n- zwei\n- [ ] offen\n- [x] auch offen und mehr';
  for (const p of [A, B]) {
    await p.bringToFront();
    await has(p, 'beide Eingaben bleiben erhalten', both);
    await saved(p);
  }
  await A.bringToFront();
  await A.focus('#doc-field');
  // Kam beim Tippen etwas dazwischen, sind es mehrere eigene Schritte
  for (let i = 0; i < 6 && (await value(A)).includes('Dies'); i++) {
    await A.keyboard.down('Control');
    await A.keyboard.press('z');
    await A.keyboard.up('Control');
  }
  await has(A, 'Rückgängig nimmt nur Eigenes zurück', both.replace('Dies: ', ''));

  /* ---- Markdown einfügen ---- */
  await caret(A, -1);
  await click(A, '#doc-import');
  await until(A, 'Dialog für Markdown', () => !!document.querySelector('#doc-markdown'));
  await A.evaluate(() => {
    const n = document.querySelector('#doc-markdown');
    n.value = '## Links\n\nEin [Ziel](https://example.org/) und <b>kein HTML</b> [böse](javascript:alert(1))';
    n.form.requestSubmit();
  });
  await until(A, 'Eingefügtes steht im Text', () => /\n## Links\n/.test(document.querySelector('#doc-field').value) && !document.querySelector('#doc-markdown'));
  await saved(A);
  await B.bringToFront();
  await until(B, 'kommt bei anderen an', () => document.querySelector('#doc-field').value.includes('## Links'));
  await click(B, '#doc-mode');
  await until(B, 'nur geprüfte Links, HTML bleibt Text', () => {
    const r = document.querySelector('#doc-read'), links = [...(r?.querySelectorAll('a') || [])];
    return !!r && links.length === 1 && links[0].href === 'https://example.org/' && links[0].textContent === 'Ziel' && r.textContent.includes('<b>') && !r.querySelector('b');
  });
  await click(B, '.doc-outline .doc-jump', 'Links');
  ok(await B.evaluate(() => document.activeElement?.textContent === 'Links'), 'Gliederung springt zur Überschrift');
  await closeDoc(B);

  /* ---- Kopie, Löschen und Rückgängig behalten den Inhalt ---- */
  await A.bringToFront();
  const all = await value(A);
  await closeDoc(A);
  await until(A, 'alles gespeichert', async () => !(await import('/js/core.js')).app.sync.pending);
  await core(A, (c, doc) => c.act(() => c.duplicateEls([c.getEl(doc)], 500, 0)), doc);
  const twin = await core(A, (c, doc) => [...c.app.els.values()].find((e) => e.type === 'doc' && e.id !== doc)?.id, doc);
  ok(!!twin, 'Kopie liegt auf dem Board');
  const body = async (m, eid, want) => until(A, m, async (u, want) => {
    const r = await fetch(u), t = r.ok ? (await r.json()).text : r.status;
    return t === want || t;
  }, `/api/boards/${id}/docs/${eid}`, want);
  await body('Kopie hat den ganzen Inhalt', twin, all);
  await core(A, (c, doc) => c.act(() => c.deleteEls([doc])), doc);
  await body('gelöscht ist es nicht mehr abrufbar', doc, 404);
  await core(A, (c) => c.undo());
  await body('Rückgängig bringt den Inhalt zurück', doc, all);

  /* ---- Schreibrecht entfällt, während etwas ungespeichert ist ---- */
  await openDoc(B, doc);
  await until(B, 'geladen', () => !!document.querySelector('#doc-read'));
  await click(B, '#doc-mode');
  await until(B, 'zum Schreiben offen', () => !!document.querySelector('#doc-field'));
  await B.evaluate(() => {
    const real = window.fetch;
    window.fetch = (u, o) => (o?.method === 'PUT' && String(u).includes('/docs/') ? Promise.reject(new TypeError('getrennt')) : real(u, o));
    window.reconnect = () => { window.fetch = real; };
  });
  await caret(B, 0);
  await B.keyboard.type('Neu ');
  await has(B, 'getippt', `Neu ${all}`);
  await core(A, (c) => c.app.sync.op({ op: 'moderation', active: true, editLock: true }));
  await until(B, 'Anzeige: nicht gespeichert', () => (document.querySelector('#doc-state')?.textContent || '').startsWith('Nicht gespeichert') || document.querySelector('#doc-state')?.textContent);
  ok(await B.evaluate(() => (document.querySelector('#doc-field')?.value || document.querySelector('#doc-read')?.textContent || '').includes('Neu ')), 'Getipptes bleibt zu sehen');
  ok(await B.evaluate(() => {
    const e = new Event('beforeunload', { cancelable: true });
    dispatchEvent(e);
    return e.defaultPrevented;
  }), 'Verlassen der Seite warnt');
  await closeDoc(B);
  await until(B, 'Hinweis beim Schließen', () => document.body.textContent.includes('Dein Text in diesem Dokument ist noch nicht gespeichert'));
  await B.evaluate(() => window.reconnect());
  await core(A, (c) => c.app.sync.op({ op: 'moderation', active: false }));
  await body('nach dem Ende der Sperre geht es von selbst hinaus', doc, `Neu ${all}`);

  /* ---- Nur Ansehen: lesen per Eingabetaste, nichts zum Ändern ---- */
  await api(A, 'POST', `/api/boards/${id}/members`, { email: BEN[0], role: 'viewer', notify: false });
  await B.bringToFront();
  await roleArrived(B, 'viewer');
  await until(B, 'Dokument ist da', async (doc) => (await import('/js/core.js')).app.els.has(doc), doc);
  await core(B, (c, doc) => {
    document.activeElement?.blur?.();
    c.setSelection([doc]);
  }, doc);
  await B.keyboard.press('Enter');
  await until(B, 'Eingabetaste öffnet zum Lesen', () => (document.querySelector('#doc-read')?.textContent || '').includes('Start') && !document.querySelector('#doc-mode') && !document.querySelector('#doc-import')
    && document.querySelector('#doc-title').readOnly && [...document.querySelectorAll('#doc-read [data-box]')].every((x) => x.disabled));
  await closeDoc(B);

  /* ---- Neuladen ---- */
  await load(A);
  await openDoc(A, doc);
  await until(A, 'nach dem Neuladen alles da', () => (document.querySelector('#doc-read')?.textContent || '').includes('und mehr'));

  /* ---- Export ohne den Inhalt eines Dokuments nennt es ---- */
  await closeDoc(A);
  await A.evaluate(() => {
    const real = window.fetch;
    window.fetch = (u, o) => (/\/docs\//.test(String(u)) ? Promise.resolve(new Response('{"error":"gestört"}', { status: 500 })) : real(u, o));
  });
  await boardMenu(A, 'Exportieren', 'Als JSON-Datei');
  await until(A, 'Export nennt Dokumente ohne Inhalt', () => /Dokumente?: (Sein|Ihr) Inhalt ließ sich nicht laden/.test(document.querySelector('.import-notes')?.textContent || ''));

  ok(!errs.length, 'keine Skriptfehler', errs);
  await b.close();
  console.log(f ? `FAIL ${f}` : 'alles bestanden');
  process.exit(f ? 1 : 0);
})().catch((e) => {
  console.error('FAIL Abbruch', e);
  process.exit(1);
});
