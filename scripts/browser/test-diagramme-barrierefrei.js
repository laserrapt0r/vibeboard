// Zustands-, Klassen- und ER-Diagramme aus Text, Prüfung auf Barrierefreiheit, belegter Speicher im Profil
const { launch, BASE } = require('./lib');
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
const ev = (p, fn, ...a) => p.evaluate(fn, ...a);
const get = (p, id) =>
  ev(p, async (id) => {
    const c = await import('/js/core.js');
    return JSON.parse(JSON.stringify(c.getEl(id) || null));
  }, id);
(async () => {
  const b = await launch();
  const errs = [];
  const A = await b.newPage();
  await login(A, 'admin@test.example', 'Rotkehlchen-Wolke-47');
  A.on('pageerror', (e) => errs.push('A ' + e.message));
  const id = (await api(A, 'POST', '/api/boards', { name: 'Diagramme' })).body.id;
  await A.setViewport({ width: 1400, height: 900 });
  await A.goto(BASE + '/board/' + id, { waitUntil: 'load' });
  await wait(1300);
  await ev(A, () => document.querySelector('#empty-start .btn:last-child')?.click());
  const count = () => ev(A, async () => (await import('/js/core.js')).app.els.size);

  console.log('=== Diagramme aus Text');
  await ev(A, async () => (await import('/js/core.js')).app.emit('openDiagramText'));
  await wait(300);
  for (const [n, name, shapes] of [[2, 'Zustände', ['initial', 'final', 'diamond', 'roundrect']], [3, 'Klassen', ['umlclass']], [4, 'Datenmodell', ['ertable']]]) {
    const r = await ev(A, async (n) => {
      document.querySelectorAll('.modal .row.wrap .btn')[n].click();
      const { textToElements } = await import('/js/diagram-parse.js');
      const els = textToElements(document.querySelector('.modal textarea').value);
      const nodes = els.filter((e) => e.type === 'shape' && !e.dash);
      const hit = nodes.some((a, i) => nodes.some((c, j) => j > i && a.x < c.x + c.w && c.x < a.x + a.w && a.y < c.y + c.h && c.y < a.y + a.h));
      return { svg: !!document.querySelector('.diagram-preview svg'), err: document.querySelector('.modal .form-error').className, shapes: [...new Set(nodes.map((e) => e.shape))], hit };
    }, n);
    ok(r.svg && r.err.includes('hidden') && shapes.every((s) => r.shapes.includes(s)) && !r.hit, name + ': Vorschau ohne Überlappung', r);
  }
  const parsed = await ev(A, async () => {
    const { textToElements } = await import('/js/diagram-parse.js');
    const run = (t) => {
      try {
        const els = textToElements(t);
        return `${els.filter((e) => e.type === 'shape' && !e.dash).length}/${els.filter((e) => e.type === 'connector').length}`;
      } catch (e) {
        return 'Fehler';
      }
    };
    return ['classDiagram\nclass Prüfung\nclass Prüfung wichtig', 'erDiagram\nA:::x ||--o{ C : y', 'classDiagram\nclass Leer {}', 'classDiagram\nlink "1" --> "*" title : hat', 'classDiagram\nclass A {\nB --> C',
      'stateDiagram\nA --> B\nnote right of A\nC --> D', 'flowchart TD\n' + 'A --> B\n'.repeat(1001)].map(run);
  });
  ok(parsed.join() === '1/0,2/1,1/0,2/1,Fehler,Fehler,Fehler', 'Sonderfälle der Schreibweise', parsed);
  await ev(A, () => document.querySelector('.modal form').requestSubmit());
  await wait(500);
  ok((await count()) >= 7, 'Datenmodell eingefügt');
  // Überlebt die Prüfung auf dem Server: Linienenden, Formen
  await wait(1200);
  await A.reload({ waitUntil: 'load' });
  await wait(1200);
  const kept = await ev(A, async () => {
    const els = [...(await import('/js/core.js')).app.els.values()];
    return { heads: els.filter((e) => e.type === 'connector').map((e) => `${e.arrowStart}/${e.arrowEnd}`), tables: els.filter((e) => e.shape === 'ertable').length };
  });
  ok(kept.heads.length === 3 && kept.heads.every((x) => x === 'bar/crow') && kept.tables === 4, 'nach dem Neuladen unverändert', kept);

  console.log('=== Barrierefreiheit');
  await ev(A, async () => {
    const c = await import('/js/core.js');
    const add = (type, o) => c.setEl({ ...c.makeElement(type, 0, 0, {}), ...o });
    c.act(() => {
      [...c.app.els.keys()].forEach((k) => c.deleteEl(k));
      add('sticky', { id: 'gut', x: 0, y: 0, w: 200, h: 200, fill: '#fff9b1', text: 'gut' });
      add('sticky', { id: 'blass', x: 300, y: 0, w: 200, h: 200, fill: '#fff9b1', text: 'blass', textColor: '#f5d128' });
      add('text', { id: 'wort', x: 600, y: 0, w: 300, h: 40, text: 'ein Wort', fontSize: 16, color: '#1a1a1a', runs: [{ s: 0, e: 3, c: '#e6e6e6' }, { s: 4, e: 8, b: true }] });
      add('text', { id: 'fest', x: 600, y: 80, w: 300, h: 40, text: 'gesperrt', fontSize: 16, color: '#eeeeee', locked: true });
      add('connector', { id: 'linie', from: { x: 0, y: 300 }, to: { x: 300, y: 300 }, stroke: '#ffe066' });
      add('image', { id: 'bild', x: 0, y: 400, w: 50, h: 50, src: 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==' });
      add('frame', { id: 'f1', x: 2000, y: 0, w: 400, h: 300, title: 'Doppelt' });
      add('frame', { id: 'f2', x: 2500, y: 0, w: 400, h: 300, title: 'Doppelt' });
      add('frame', { id: 'f3', x: 3000, y: 0, w: 400, h: 300, title: '' });
    });
  });
  await wait(300);
  const problems = () => ev(A, async () => (await import('/js/a11y-check.js')).findProblems().map((p) => `${p.id}:${p.kind}`).sort().join());
  ok((await problems()) === 'bild:alt,blass:contrast,f1:title,f2:title,f3:title,fest:contrast,linie:contrast,wort:contrast', 'findet genau die richtigen Stellen', await problems());
  await ev(A, async () => (await import('/js/core.js')).app.emit('openA11yCheck'));
  await wait(300);
  const rows = await ev(A, () => [...document.querySelectorAll('.a11y-list li')].map((li) => li.dataset.id + ':' + li.querySelectorAll('button').length));
  ok(rows.length === 8 && rows.includes('fest:1') && rows.includes('blass:2'), 'Liste, Gesperrtes ohne Korrektur', rows);
  await ev(A, () => document.querySelector('.a11y-list h3 .btn').click());
  await wait(300);
  ok((await problems()) === 'bild:alt,f1:title,f2:title,f3:title,fest:contrast', 'alle Kontraste behoben', await problems());
  const [w, l] = [await get(A, 'wort'), await get(A, 'linie')];
  ok(w.runs.length === 1 && w.runs[0].b === true && !(await get(A, 'blass')).textColor && l.stroke !== '#ffe066' && l.stroke !== '#000000', 'Fettdruck und Farbton bleiben', { w, l });
  await ev(A, async () => (await import('/js/core.js')).undo());
  ok((await get(A, 'linie')).stroke === '#ffe066' && (await get(A, 'blass')).textColor === '#f5d128', 'ein Schritt Rückgängig');
  await wait(700);
  await ev(A, () => document.querySelector('.a11y-list li[data-id=f3] .btn.small').click());
  await wait(300);
  await A.keyboard.type('Ausblick');
  await A.keyboard.press('Enter');
  await wait(800);
  ok((await get(A, 'f3')).title === 'Ausblick' && !(await ev(A, () => !!document.querySelector('.a11y-list li[data-id=f3]'))), 'Frame umbenannt, Liste folgt');
  await ev(A, () => document.querySelector('.a11y-list li[data-id=blass] .btn.block').click());
  await wait(500);
  ok(await ev(A, async () => (await import('/js/core.js')).app.sel.has('blass') && !document.querySelector('.modal-back')), 'springt zum Element');

  // Automatische Farben gelten so, wie sie zu sehen sind; auf mittleren Tönen hilft reines Schwarz oder Weiß
  await ev(A, async () => {
    const c = await import('/js/core.js');
    const add = (type, o) => c.setEl({ ...c.makeElement(type, 0, 0, {}), ...o });
    c.act(() => {
      [...c.app.els.keys()].forEach((k) => c.deleteEl(k));
      add('connector', { id: 'hell', from: { x: 0, y: 300 }, to: { x: 300, y: 300 }, stroke: '#e6e6e6' });
      add('sticky', { id: 'lila', x: 0, y: 400, w: 200, h: 200, fill: '#8b5cf6', text: 'lila', fontSize: 16 });
      add('frame', { id: 'dunkel', x: 1000, y: 0, w: 600, h: 400, title: 'Dunkel', fill: '#333333' });
      add('shape', { id: 'offen', x: 1200, y: 100, w: 200, h: 100, shape: 'rect', fill: 'transparent', text: 'offen', fontSize: 16, textColor: '#888888' });
    });
  });
  await wait(300);
  ok((await problems()) === 'lila:contrast,offen:contrast', 'automatische Farben richtig beurteilt', await problems());
  await ev(A, async () => (await import('/js/core.js')).app.emit('openA11yCheck'));
  await wait(300);
  await ev(A, () => document.querySelector('.a11y-list h3 .btn').click());
  await wait(300);
  ok((await problems()) === '' && (await get(A, 'lila')).textColor === '#000000' && (await get(A, 'offen')).textColor === '#ffffff', 'mittlerer und dunkler Untergrund behoben', await problems());

  console.log('=== Speicher im Profil');
  await A.goto(BASE + '/', { waitUntil: 'networkidle0' });
  await ev(A, async () => {
    const { user } = await (await fetch('/api/auth/me')).json();
    (await import('/js/account.js')).openProfileDialog(user);
  });
  await wait(600);
  ok(/Speicher für Dateien.*MB belegt/.test(await ev(A, () => document.querySelector('.modal').textContent)), 'Profil nennt den belegten Speicher');
  ok(!errs.length, 'keine Seitenfehler', errs);
  await b.close();
  process.exit(f ? 1 : 0);
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
