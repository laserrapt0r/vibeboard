// Synchronisierte Kopien: einfügen, dem Original folgen, auf ein anderes Board bringen, Platzhalter ohne Zugriff, Entzug, abgelehnter und gestörter Abruf,
// Verbindung lösen
const { launch, BASE, ctxMore, boardMenu } = require('./lib');
let f = 0;
const ok = (c, m, x) => {
  console.log((c ? 'ok  ' : 'FAIL') + ' ' + m + (c || x === undefined ? '' : ' → ' + JSON.stringify(x).slice(0, 300)));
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
const load = async (p, board, n, search = '') => {
  await p.bringToFront();
  await p.goto('about:blank');
  await p.goto(`${BASE}/board/${board}${search}`, { waitUntil: 'load' });
  await until(p, 'Board geladen', async (n) => {
    const { app } = await import('/js/core.js');
    return app.loaded === true && app.els.size >= n && !!app.sync?.connected;
  }, n);
};
// Was gerade zu sehen ist: true, wenn jede Kopie das Bild mit diesem Wort zeigt
const shows = async (p, m, word) => {
  await p.bringToFront();
  await until(p, m, async (word) => {
    const { app } = await import('/js/core.js');
    const list = [...app.els.values()].filter((e) => e.type === 'synced');
    const seen = list.map((e) => {
      const g = document.querySelector(`g[data-id="${e.id}"]`);
      return { bild: !!g?.querySelector('image') && !!g.querySelector('.synced-edge'), text: (app.syncedExport(e.syncRef)?.inner || '').includes(word) };
    });
    return list.length > 0 && seen.every((s) => s.bild && s.text) ? true : seen;
  }, word);
};
const placeholder = async (p, m) => {
  await p.bringToFront();
  await until(p, m, async () => {
    const { app } = await import('/js/core.js');
    const list = [...app.els.values()].filter((e) => e.type === 'synced');
    const seen = list.map((e) => {
      const g = document.querySelector(`g[data-id="${e.id}"]`);
      return { bild: !!g?.querySelector('image'), text: g?.textContent || '', speicher: !!app.syncedView(e.syncRef) };
    });
    return list.length > 0 && seen.every((s) => !s.bild && !s.speicher && s.text.includes('Hier nicht verfügbar')) ? true : seen;
  });
};
const select = async (p, id) => {
  await p.bringToFront();
  await core(p, (c, id) => c.setSelection([id]), id);
  await until(p, 'Kontextleiste mit „Mehr“', () => !!document.querySelector('#ctxbar [data-more]'));
};
const copyIds = (p) => core(p, (c) => [...c.app.els.values()].filter((e) => e.type === 'synced').map((e) => e.id));
const ADMIN = ['admin@test.example', 'Rotkehlchen-Wolke-47'], BEN = ['ben@example.org', 'Gewitter-Laterne-83'], ANNA = ['anna@example.org', 'Gewitter-Laterne-83'];

(async () => {
  const b = await launch();
  const errs = [];
  const A = await b.newPage();
  await login(A, ...ADMIN);
  const O = await b.newPage(); // dieselbe Person, hat das Original offen
  const B = await (await b.createBrowserContext()).newPage();
  await login(B, ...BEN);
  const C = await (await b.createBrowserContext()).newPage();
  await login(C, ...ANNA);
  for (const [n, p] of [['A', A], ['O', O], ['B', B], ['C', C]]) p.on('pageerror', (e) => errs.push(`${n} ${e.message}`));

  const note = { id: 'n1', type: 'sticky', x: 0, y: 0, w: 160, h: 160, text: 'Ahornblatt', z: 1 };
  const source = (await api(A, 'POST', '/api/boards', { name: 'Quelle', elements: [note] })).body.id;
  const target = (await api(A, 'POST', '/api/boards', { name: 'Ziel', elements: [{ id: 'z1', type: 'sticky', x: 900, y: 0, w: 160, h: 160, text: 'Daneben', z: 1 }] })).body.id;
  for (const [board, who] of [[source, BEN], [target, BEN], [target, ANNA]]) {
    const r = await api(A, 'POST', `/api/boards/${board}/members`, { email: who[0], role: 'editor', notify: false });
    ok(r.status < 300, 'Mitglied aufgenommen', r);
  }

  /* ---- Auf demselben Board ---- */
  await load(O, source, 1);
  await select(O, 'n1');
  await ctxMore(O, 'Als synchronisierte Kopie einfügen');
  await until(O, 'Kopie steht auf dem Board', async () => [...(await import('/js/core.js')).app.els.values()].filter((e) => e.type === 'synced').length === 1);
  await shows(O, 'Kopie zeigt das Original', 'Ahornblatt');
  ok(await core(O, async (c) => {
    const img = new Image();
    img.src = document.querySelector('.synced-edge').parentNode.querySelector('image').getAttribute('href');
    return img.decode().then(() => img.naturalWidth > 0, () => false);
  }), 'Das Bild lässt sich laden');
  await core(O, (c) => c.act(() => c.setEl({ ...c.getEl('n1'), text: 'Birkenrinde' })));
  await shows(O, 'Kopie folgt der Änderung', 'Birkenrinde');

  /* ---- Auf ein anderes Board ---- */
  await O.evaluate(() => Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText: async (t) => void (window.kopiert = t) } }));
  await select(O, 'n1');
  await ctxMore(O, 'Synchronisierte Kopie für ein anderes Board');
  await until(O, 'Zwischenablage gefüllt', () => typeof window.kopiert === 'string');
  const clip = await O.evaluate(() => window.kopiert);
  ok(clip.startsWith('vibeboard-clipboard:') && !clip.includes('Birkenrinde') && !clip.includes('Quelle'), 'Zwischenablage enthält nur den Verweis', clip);
  // Die Drei-Minuten-Frist läuft im Test auf Zuruf ab. Gemerkt wird nur, was noch gestellt ist.
  await A.evaluateOnNewDocument(() => {
    const set = window.setTimeout, clear = window.clearTimeout, due = new Map();
    window.setTimeout = (fn, ms, ...more) => {
      const id = set(fn, ms, ...more);
      if (ms === 3 * 60000) due.set(id, fn);
      return id;
    };
    window.clearTimeout = (id) => {
      due.delete(id);
      clear(id);
    };
    window.fristAblaufen = () => {
      const list = [...due];
      due.clear();
      for (const [id, fn] of list) {
        clear(id);
        fn();
      }
      return list.length;
    };
  });
  await load(A, target, 1);
  await A.evaluate((text) => {
    document.activeElement?.blur?.();
    const d = new DataTransfer();
    d.setData('text/plain', text);
    document.dispatchEvent(new ClipboardEvent('paste', { clipboardData: d, bubbles: true, cancelable: true }));
  }, clip);
  await shows(A, 'Kopie auf dem anderen Board zeigt das Original', 'Birkenrinde');
  await until(A, 'gespeichert', async () => !(await import('/js/core.js')).app.sync.unsaved);
  const [copy] = await copyIds(A);

  await load(B, target, 2);
  await shows(B, 'Wer das Original öffnen darf, sieht den Inhalt', 'Birkenrinde');
  await load(C, target, 2, '?transport=poll');
  await placeholder(C, 'Ohne Zugriff auf das Original: Platzhalter');
  ok(!(await C.evaluate(() => document.documentElement.outerHTML.includes('Birkenrinde') || document.documentElement.outerHTML.includes('Quelle'))), 'Weder Inhalt noch Name des Originals auf der Seite');
  await select(C, copy);
  await C.evaluate(() => document.querySelector('#ctxbar [data-more]').click());
  await C.waitForSelector('.popover [role^=menuitem]');
  const labels = await C.$$eval('.popover .mi-label', (l) => l.map((x) => x.textContent));
  ok(!labels.some((l) => l.includes('Zum Original') || l.includes('Verbindung lösen')), 'Ohne Zugriff weder Sprung noch Lösen', labels);
  await C.keyboard.press('Escape');

  await O.bringToFront();
  await core(O, (c) => c.act(() => c.setEl({ ...c.getEl('n1'), text: 'Kastanie' })));
  await shows(A, 'Änderung am Original kommt auf dem anderen Board an', 'Kastanie');
  await shows(B, 'auch bei der zweiten Person', 'Kastanie');
  await placeholder(C, 'Ohne Zugriff bleibt es beim Platzhalter');

  /* ---- Export: nur mit dem Recht, das Original zu kopieren ---- */
  const exported = async (p) => {
    await p.bringToFront();
    await p.evaluate(() => {
      if (window.dateien) return void (window.dateien.length = 0);
      window.dateien = [];
      const blobs = new Map(), make = URL.createObjectURL.bind(URL), link = window.HTMLAnchorElement.prototype, press = link.click;
      URL.createObjectURL = (x) => {
        const url = make(x);
        blobs.set(url, x);
        return url;
      };
      link.click = function () {
        if (this.download.endsWith('.svg')) blobs.get(this.href)?.text().then((t) => window.dateien.push(t));
        else press.call(this);
      };
    });
    await boardMenu(p, 'Exportieren', 'Als SVG');
    await until(p, 'SVG-Datei fertig', () => window.dateien.length === 1);
    return p.evaluate(() => window.dateien[0]);
  };
  const allowed = await exported(B);
  ok(allowed.includes('Kastanie') && !allowed.includes('blob:'), 'Export enthält den Inhalt der Kopie', allowed.slice(0, 300));
  const policy = await api(A, 'PATCH', `/api/boards/${source}`, { copyPolicy: 'owner' });
  ok(policy.status === 200, 'Kopieren am Original eingeschränkt', policy);
  await until(B, 'Die Einschränkung kommt ohne Neuladen an', async () => {
    const { app } = await import('/js/core.js');
    const [e] = [...app.els.values()].filter((x) => x.type === 'synced');
    return !!app.syncedView(e.syncRef) && app.syncedExport(e.syncRef) === null;
  });
  const barred = await exported(B);
  ok(!barred.includes('Kastanie') && barred.includes('Hier nicht verfügbar') && barred.includes('Daneben'), 'Export ohne Kopierrecht: Platzhalter', barred.slice(0, 300));
  await api(A, 'PATCH', `/api/boards/${source}`, { copyPolicy: 'all' });

  /* ---- Entzug bei offenem Board ---- */
  const members = (await api(A, 'GET', `/api/boards/${source}/members`)).body.members;
  const ben = members.find((m) => m.displayName === 'Ben');
  const gone = await api(A, 'DELETE', `/api/boards/${source}/members/${ben?.id}`);
  ok(gone.status === 200, 'Ben verliert den Zugriff auf das Original', { gone, members });
  await placeholder(B, 'Nach dem Entzug verschwindet der Inhalt ohne Neuladen');
  await shows(A, 'Andere behalten ihn', 'Kastanie');

  /* ---- Gestörter und abgelehnter Abruf ---- */
  await A.evaluate(() => {
    const real = window.fetch;
    window.abrufe = 0;
    window.fetch = (u, o) => {
      if (!window.stoerung || !String(u).includes('/synced?')) return real(u, o);
      window.abrufe++;
      if (window.stoerung === 'offline') return Promise.reject(new TypeError('Failed to fetch'));
      return Promise.resolve(new Response('{"error":"nein"}', { status: window.stoerung, headers: { 'Content-Type': 'application/json' } }));
    };
  });
  const disturb = async (how) => {
    await A.evaluate(async (how) => {
      window.stoerung = how;
      window.abrufe = 0;
      (await import('/js/core.js')).app.emit('synced');
    }, how);
    await until(A, `Abruf mit ${how}`, () => window.abrufe > 0);
  };
  const recover = async () => {
    await A.evaluate(async () => {
      window.stoerung = null;
      (await import('/js/core.js')).app.emit('synced');
    });
    await shows(A, 'Danach ist der Inhalt wieder da', 'Kastanie');
  };
  for (const how of ['offline', 503, 429]) {
    await disturb(how);
    await shows(A, `Störung ${how}: Inhalt bleibt vorerst`, 'Kastanie');
  }
  ok((await A.evaluate(() => window.fristAblaufen())) === 1, 'Genau eine Frist ist gestellt');
  await placeholder(A, 'Ohne Bestätigung ist der Inhalt nach der Frist weg');
  await recover();
  for (const how of [403, 404]) {
    await disturb(how);
    await placeholder(A, `Ablehnung ${how}: Inhalt ist sofort weg`);
    await recover();
  }

  /* ---- Verbindung lösen ---- */
  await select(A, copy);
  await ctxMore(A, 'Verbindung lösen');
  await until(A, 'Rückfrage', () => {
    const ok = [...document.querySelectorAll('.form-actions .btn.primary')].find((x) => x.textContent === 'Verbindung lösen');
    ok?.click();
    return !!ok;
  });
  await until(A, 'Aus der Kopie wird eine eigene Notiz', async () => {
    const list = [...(await import('/js/core.js')).app.els.values()];
    return !list.some((e) => e.type === 'synced') && list.some((e) => e.type === 'sticky' && e.text === 'Kastanie') ? true : list.map((e) => [e.type, e.text]);
  });
  await C.bringToFront();
  await until(C, 'Jetzt sehen sie alle auf dem Board', async () => [...(await import('/js/core.js')).app.els.values()].some((e) => e.text === 'Kastanie'));
  await O.bringToFront();
  await core(O, (c) => c.act(() => c.setEl({ ...c.getEl('n1'), text: 'Linde' })));
  await shows(O, 'Die Kopie auf dem ersten Board folgt weiter', 'Linde');
  ok(await core(A, (c) => [...c.app.els.values()].some((e) => e.text === 'Kastanie') && ![...c.app.els.values()].some((e) => e.text === 'Linde')), 'Die gelöste Notiz bleibt, wie sie war');

  ok(!errs.length, 'keine Skriptfehler', errs);
  await b.close();
  console.log(f ? `FAIL ${f}` : 'alles bestanden');
  process.exit(f ? 1 : 0);
})().catch((e) => {
  console.error('FAIL Abbruch', e);
  process.exit(1);
});
