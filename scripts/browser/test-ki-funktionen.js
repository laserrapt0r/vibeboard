// KI-Funktionen mit nachgebautem Dienst: einrichten, zusammenfassen, gruppieren, übersetzen, Diagramm und Mindmap, Abbrechen, Schalter je Board
const { launch, BASE } = require('./lib');
const { fakeAi } = require('../fake-ai');
let f = 0;
const ok = (c, m, x) => {
  console.log((c ? 'ok  ' : 'FAIL') + ' ' + m + (c || x === undefined ? '' : ' → ' + JSON.stringify(x).slice(0, 400)));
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
// core.js gibt es nur auf Boards, sonst ist c null
const core = (p, fn, ...a) => p.evaluate(`(location.pathname.startsWith('/board/') ? import('/js/core.js') : Promise.resolve(null)).then((c) => (${fn.toString()})(c, ...${JSON.stringify(a)}))`);
// Wartet auf ein Ergebnis und liefert es; fn läuft im Browser und bekommt core.js
const until = async (p, m, fn, ...a) => {
  const end = Date.now() + 30000;
  let v = null;
  do {
    v = await core(p, fn, ...a).catch(() => null);
    if (v) {
      ok(true, m);
      return v;
    }
    await new Promise((r) => setTimeout(r, 100));
  } while (Date.now() < end);
  ok(false, m, await p.evaluate(() => document.querySelector('.modal')?.innerText || document.getElementById('ai-form')?.innerText || document.body.innerText.slice(0, 300)).catch(() => ''));
  throw new Error('Nicht eingetreten: ' + m);
};
const click = async (p, sel, text = '') => {
  await p.waitForFunction((s, t) => [...document.querySelectorAll(s)].some((n) => n.textContent.includes(t) && !n.disabled), { timeout: 30000 }, sel, text);
  await p.evaluate((s, t) => [...document.querySelectorAll(s)].find((n) => n.textContent.includes(t) && !n.disabled).click(), sel, text);
};
const fill = (p, sel, value) => p.evaluate((sel, value) => {
  const n = document.querySelector(sel);
  n.value = value;
  n.dispatchEvent(new Event('input', { bubbles: true }));
  n.dispatchEvent(new Event('change', { bubbles: true }));
}, sel, value);

(async () => {
  const errs = [], KEY = 'schluessel-fuer-den-browsertest';
  const fake = await fakeAi({ name: 'ki.test', key: KEY });
  const b = await launch();
  const A = await b.newPage();
  await login(A, 'admin@test.example', 'Rotkehlchen-Wolke-47');
  const B = await (await b.createBrowserContext()).newPage();
  await login(B, 'ben@example.org', 'Gewitter-Laterne-83');
  A.on('pageerror', (e) => errs.push('A ' + e.message));
  B.on('dialog', (d) => d.accept());
  B.on('pageerror', (e) => errs.push('B ' + e.message));

  /* ---- Administration ---- */
  await A.bringToFront();
  await A.goto(BASE + '/admin#integrations', { waitUntil: 'load' });
  await A.waitForSelector('#ai-form');
  ok(await A.evaluate(() => !document.getElementById('ai-on').checked && document.getElementById('ai-test').disabled && ['kind', 'baseUrl', 'model'].every((k) => !document.querySelector(`#ai-form [data-ai=${k}]`).value)), 'von Haus aus aus und ohne Anbieter');
  await click(A, '#ai-on');
  await A.evaluate(() => document.getElementById('ai-form').requestSubmit());
  await until(A, 'Einschalten ohne Angaben wird abgelehnt', () => document.querySelector('#ai-form .form-error').textContent.includes('nötig'));
  await fill(A, '#ai-form [data-ai=kind]', 'openai');
  await fill(A, '#ai-form [data-ai=baseUrl]', `${fake.url}/v1`);
  await fill(A, '#ai-form [data-ai=model]', 'probe-1');
  await fill(A, '#ai-form [data-ai=aiKey]', KEY);
  await click(A, '#ai-form [data-ai=internal]');
  await A.evaluate(() => document.getElementById('ai-form').requestSubmit());
  await click(A, '#ai-test'); // erst nach dem Speichern bedienbar
  await until(A, 'Verbindungstest gelingt', () => document.getElementById('ai-test-result').textContent.includes('✓'));
  ok(await A.evaluate((k) => document.getElementById('ai-on').checked && !document.documentElement.outerHTML.includes(k) && ![...document.querySelectorAll('input')].some((i) => i.value.includes(k)), KEY), 'gespeicherter Schlüssel kommt nicht zurück');

  /* ---- Board ---- */
  await B.bringToFront();
  const note = (id, x, text) => ({ id, type: 'sticky', x, y: 0, w: 160, h: 160, text, z: 1 });
  const id = (await api(B, 'POST', '/api/boards', { name: 'KI', elements: [note('n1', 0, 'Alpha'), note('n2', 200, 'Beta'), note('n3', 400, 'Gamma')] })).body.id;
  const open = async (query = '') => {
    await B.goto(BASE + '/board/' + id + query, { waitUntil: 'load' });
    await until(B, 'Board offen', (c) => c.app.loaded && c.app.els.size >= 3 && c.app.sync?.connected);
  };
  await open();
  const choose = async (label) => {
    await core(B, (c) => c.setSelection(['n1', 'n2', 'n3']));
    await click(B, '#ctxbar [data-more]');
    await click(B, '.menu-item', 'KI-Funktionen');
    await click(B, '.menu-item', label);
    await B.waitForSelector('.ai-dialog .ai-send');
  };
  const sent = () => fake.seen.length;

  // Zusammenfassen: erst zeigen, dann senden, dann einfügen
  let n = sent();
  await choose('Zusammenfassen');
  ok(await B.evaluate((host) => {
    const t = document.querySelector('.ai-consent').textContent;
    return t.includes(host) && t.includes('probe-1') && [...document.querySelectorAll('.ai-texts li')].map((li) => li.textContent).join() === 'Alpha,Beta,Gamma';
  }, fake.host), 'zeigt Ziel, Modell und genau die Texte');
  ok(sent() === n, 'vor dem Klick geht nichts hinaus');
  await click(B, '.ai-send');
  await until(B, 'Zusammenfassung als Vorschau', () => document.querySelector('.ai-result')?.value.includes('• 3 Texte'));
  ok(await core(B, (c) => c.app.els.size === 3), 'vor dem Übernehmen ändert sich das Board nicht');
  await click(B, '.ai-apply');
  await until(B, 'Zusammenfassung liegt als Text auf dem Board', (c) => [...c.app.els.values()].some((e) => e.type === 'text' && e.text.includes('Termin machen')) && !document.querySelector('.ai-dialog'));

  // Abbrechen beendet die Anfrage auch beim Dienst
  let closed = false, arrived = false;
  const comes = async (is) => {
    for (let i = 0; i < 150 && !is(); i++) await new Promise((r) => setTimeout(r, 100));
    return is();
  };
  fake.answer = (_a, res) => {
    arrived = true;
    res.on('close', () => (closed = true));
    return true;
  };
  await choose('Zusammenfassen');
  await click(B, '.ai-send');
  ok(await comes(() => arrived), 'Anfrage ist beim Dienst');
  await click(B, '.ai-cancel');
  await until(B, 'nach dem Abbrechen wieder am Anfang', () => !!document.querySelector('.ai-send') && !document.querySelector('.ai-cancel'));
  ok(await comes(() => closed), 'Abbruch erreicht den Dienst');
  // Unbrauchbare Antwort: Fehler im Dialog, nichts auf dem Board
  fake.answer = () => 'Klar, mache ich!';
  await click(B, '.ai-send');
  await until(B, 'unbrauchbare Antwort wird gemeldet', () => document.querySelector('.ai-dialog .form-error')?.textContent.includes('unerwartet'));
  fake.answer = null;
  await B.keyboard.press('Escape');
  await until(B, 'Dialog zu', () => !document.querySelector('.ai-dialog'));

  // Gruppieren: Die vergessene Notiz kommt nach „Ohne Gruppe“, Rückgängig stellt alles her
  await choose('Notizen gruppieren');
  await click(B, '.ai-send');
  await until(B, 'Gruppen als Vorschau', () => [...document.querySelectorAll('.ai-group input')].map((i) => i.value).join() === 'Erste Gruppe,Ohne Gruppe');
  await fill(B, '.ai-group input', 'Umbenannt');
  await click(B, '.ai-apply');
  await until(B, 'Notizen liegen in betitelten Frames', (c) => {
    const at = (title) => {
      const fr = [...c.app.els.values()].find((e) => e.type === 'frame' && e.title === title);
      return fr ? c.frameChildren(fr).map((e) => e.id).sort().join() : '';
    };
    return at('Umbenannt') === 'n1,n2' && at('Ohne Gruppe') === 'n3';
  });
  ok(await core(B, (c) => ['Alpha', 'Beta', 'Gamma'].every((t, i) => c.getEl('n' + (i + 1)).text === t)), 'Notizen unverändert');
  await core(B, (c) => c.undo());
  await until(B, 'ein Schritt zurück', (c) => c.getEl('n3').x === 400 && c.getEl('n1').x === 0 && ![...c.app.els.values()].some((e) => e.type === 'frame'));

  // Übersetzen: als Kopie und an Ort und Stelle
  await choose('Übersetzen');
  await fill(B, '.ai-dialog select', 'en');
  await click(B, '.ai-send');
  await until(B, 'Übersetzung als Vorschau', () => document.querySelectorAll('.ai-table tbody tr').length === 3);
  await click(B, '.ai-apply');
  await until(B, 'übersetzte Kopie neben dem Original', (c) => [...c.app.els.values()].filter((e) => e.type === 'sticky' && e.text.startsWith('EN ')).length === 3 && c.getEl('n1').text === 'Alpha');
  await choose('Übersetzen');
  await click(B, '.ai-send');
  await click(B, '.ai-replace');
  await until(B, 'Texte an Ort und Stelle ersetzt', (c) => ['EN Alpha', 'EN Beta', 'EN Gamma'].every((t, i) => c.getEl('n' + (i + 1)).text === t));
  await core(B, (c) => c.undo());
  await until(B, 'Ersetzen rückgängig', (c) => c.getEl('n1').text === 'Alpha' && c.getEl('n3').text === 'Gamma');

  // Während die Vorschau offen ist, sperrt eine zweite Person eine Notiz und ändert eine andere: Beide bleiben, wie sie sind
  ok((await api(B, 'POST', `/api/boards/${id}/members`, { email: 'anna@example.org', role: 'editor' })).status < 300, 'Anna darf bearbeiten');
  const C = await (await b.createBrowserContext()).newPage();
  await login(C, 'anna@example.org', 'Gewitter-Laterne-83');
  C.on('pageerror', (e) => errs.push('C ' + e.message));
  await C.goto(BASE + '/board/' + id, { waitUntil: 'load' });
  await until(C, 'Board bei Anna offen', (c) => c.app.loaded && c.app.els.size >= 3 && c.app.sync?.connected);
  const change = async (what, patch) => {
    await C.bringToFront();
    await core(C, (c, patch) => c.act(() => patch.forEach((p) => c.setEl({ ...c.getEl(p.id), ...p }))), patch);
    await B.bringToFront();
    await until(B, what, (c, patch) => patch.every((p) => Object.entries(p).every(([k, v]) => (c.getEl(p.id)[k] || false) === v)), patch);
  };
  const said = (text) => until(B, `Meldung: ${text}`, (_c, text) => document.getElementById('toast')?.textContent.includes(text), text);
  for (const query of ['', '?transport=poll']) {
    if (query) await open(query);
    const by = query ? 'Long-Polling' : 'Stream';
    await choose('Übersetzen');
    await fill(B, '.ai-dialog select', 'en');
    await click(B, '.ai-send');
    await until(B, `Vorschau (${by})`, () => document.querySelectorAll('.ai-table tbody tr').length === 3);
    await change('gesperrt und geändert von Anna', [{ id: 'n2', locked: true }, { id: 'n3', text: 'Gamma von Anna' }]);
    await click(B, '.ai-replace');
    await until(B, `nur die freie Notiz übersetzt (${by})`, (c) => c.getEl('n1').text === 'EN Alpha' && !document.querySelector('.ai-dialog'));
    await said('2 Texte blieben unverändert');
    await until(C, 'kommt so bei Anna an', (c) => c.getEl('n1').text === 'EN Alpha' && c.getEl('n2').text === 'Beta' && c.getEl('n3').text === 'Gamma von Anna');
    await core(B, (c) => c.undo());
    await until(B, 'Rückgängig nimmt nur das Eigene zurück', (c) => c.getEl('n1').text === 'Alpha' && c.getEl('n2').text === 'Beta' && c.getEl('n2').locked && c.getEl('n3').text === 'Gamma von Anna');
    await change('wieder frei', [{ id: 'n2', locked: false }, { id: 'n3', text: 'Gamma' }]);

    await choose('Notizen gruppieren');
    await click(B, '.ai-send');
    await until(B, `Gruppen (${by})`, () => document.querySelectorAll('.ai-group').length === 2);
    await change('gesperrt und verschoben von Anna', [{ id: 'n2', locked: true }, { id: 'n3', x: 460, text: 'Gamma verschoben' }]);
    await click(B, '.ai-apply');
    await until(B, `gesperrte Notiz bleibt liegen (${by})`, (c) => {
      const inside = (title) => {
        const fr = [...c.app.els.values()].find((e) => e.type === 'frame' && e.title === title);
        return fr ? c.frameChildren(fr).map((e) => e.id).sort().join() : '';
      };
      return inside('Erste Gruppe') === 'n1' && inside('Ohne Gruppe') === 'n3' && c.getEl('n2').x === 200 && c.getEl('n3').text === 'Gamma verschoben';
    });
    await said('1 Notiz blieb');
    await core(B, (c) => c.undo());
    await until(B, 'Rückgängig bringt jede Notiz an Annas Platz zurück', (c) => c.getEl('n1').x === 0 && c.getEl('n3').x === 460 && c.getEl('n3').text === 'Gamma verschoben' && ![...c.app.els.values()].some((e) => e.type === 'frame'));
    await until(C, 'auch bei Anna', (c) => c.getEl('n1').x === 0 && c.getEl('n3').x === 460 && ![...c.app.els.values()].some((e) => e.type === 'frame'));
    await change('aufgeräumt', [{ id: 'n2', locked: false }, { id: 'n3', x: 400, text: 'Gamma' }]);
  }
  await C.close();
  await open();

  // Diagramm: erzeugen, anpassen, einfügen; dann eine Mindmap
  await core(B, (c) => void c.app.emit('openAiDiagram'));
  await until(B, 'Dialog nennt das Ziel', (_c, host) => document.querySelector('.ai-consent')?.textContent.includes(host), fake.host);
  await fill(B, '.ai-wish', 'Start, dann Ende');
  await click(B, '.ai-send');
  await until(B, 'Diagramm als Vorschau', () => document.querySelector('.diagram-preview svg')?.textContent.includes('Ende') && document.querySelector('.ai-send').textContent === 'Anpassen');
  await fill(B, '.ai-wish', 'Noch ein Schritt');
  await click(B, '.ai-send');
  await until(B, 'angepasst auf Grundlage des vorhandenen', () => document.querySelector('.diagram-preview svg')?.textContent.includes('Neu') && document.querySelector('.diagram-preview svg').textContent.includes('Start'));
  await click(B, '.ai-apply');
  await until(B, 'Diagramm liegt auf dem Board', (c) => ['Start', 'Ende', 'Neu'].every((t) => [...c.app.els.values()].some((e) => e.type === 'shape' && e.text === t)));
  await core(B, (c) => void c.app.emit('openAiDiagram'));
  await B.waitForSelector('.ai-wish');
  await fill(B, '.ai-dialog select', 'mindmap');
  await fill(B, '.ai-wish', 'Eine Mitte mit zwei Ästen');
  await click(B, '.ai-send');
  await until(B, 'Mindmap als Vorschau', () => document.querySelector('.diagram-preview svg')?.textContent.includes('Mitte'));
  await click(B, '.ai-apply');
  await until(B, 'Mindmap liegt auf dem Board', (c) => [...c.app.els.values()].some((e) => e.mind && e.text === 'Links') && [...c.app.els.values()].some((e) => e.mind && e.text === 'Rechts'));

  /* ---- Schalter des Besitzers wirkt im offenen Fenster ---- */
  const offered = () => B.evaluate(async () => (await import('/js/ui.js')).importItems().some((i) => i?.label?.includes('KI')));
  ok(await offered(), 'Eintrag im Import-Menü');
  await core(B, (c) => void c.app.emit('openShare'));
  await click(B, '#board-ai-off');
  await until(B, 'Schalter wirkt sofort', (c) => c.app.features.ai === false);
  ok(!(await offered()), 'danach nicht mehr angeboten');
  n = sent();
  ok((await api(B, 'POST', `/api/boards/${id}/ai/preview`, { action: 'summary', ids: ['n1'] })).status === 403 && sent() === n, 'Server lehnt ab');

  // Andere Tests derselben Reihe finden die Installation wieder ohne KI vor
  ok((await api(A, 'PUT', '/api/admin/settings', { ai: { enabled: false, clearKey: true } })).status === 200, 'KI wieder ausgeschaltet');
  ok(!errs.length, 'keine Seitenfehler', errs);
  await b.close();
  await fake.close();
  process.exit(f ? 1 : 0);
})().catch((e) => {
  console.error('ABBRUCH', e);
  process.exit(1);
});
