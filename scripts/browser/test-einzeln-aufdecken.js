// Privater Modus: einzelne eigene Beiträge schon zeigen, der Modus läuft weiter
const { launch, BASE } = require('./lib');
let f = 0;
const ok = (c, m, x) => {
  console.log((c ? 'ok  ' : 'FAIL') + ' ' + m + (c || x === undefined ? '' : ' → ' + JSON.stringify(x).slice(0, 250)));
  if (!c) f++;
};
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const api = (p, m, u, b) => p.evaluate(async (m, u, b) => {
  const r = await fetch(u, { method: m, headers: { 'Content-Type': 'application/json', 'X-Vibeboard': '1' }, body: b ? JSON.stringify(b) : undefined });
  return { status: r.status, body: await r.json().catch(() => null) };
}, m, u, b);
const core = (p, fn, ...a) => p.evaluate(`(async () => (${fn})(await import('/js/core.js'), ...${JSON.stringify(a)}))()`);
const get = (p, id) => core(p, (c, id) => c.getEl(id) || null, id);
const until = async (fn, ms = 4000) => {
  for (const end = Date.now() + ms; Date.now() < end; await wait(60)) if (await fn()) return true;
  return false;
};

(async () => {
  const b = await launch(), errs = [];
  const A = await b.newPage(), ctx = await (b.createBrowserContext || b.createIncognitoBrowserContext).call(b), B = await ctx.newPage();
  for (const p of [A, B]) p.on('pageerror', (e) => errs.push(e.message));
  for (const [p, login, password] of [[A, 'admin@test.example', 'Rotkehlchen-Wolke-47'], [B, 'ben@example.org', 'Gewitter-Laterne-83']]) {
    await p.goto(BASE + '/login', { waitUntil: 'networkidle0' });
    const r = await api(p, 'POST', '/api/auth/login', { login, password });
    if (r.status !== 200) throw new Error(`Anmeldung ${login}: ${r.status}`);
  }
  const id = (await api(A, 'POST', '/api/boards', { name: 'Einzeln aufdecken' })).body.id;
  await api(A, 'POST', `/api/boards/${id}/members`, { email: 'ben@example.org', role: 'editor', notify: false });
  for (const p of [A, B]) await p.goto(`${BASE}/board/${id}`, { waitUntil: 'load' });
  await wait(1200);
  await core(A, (c) => c.app.sync.op({ op: 'privateMode', active: true }));
  await wait(400);
  await B.bringToFront();
  await core(B, (c) => c.act(() => {
    c.setEl({ ...c.makeElement('sticky', 0, 0), id: 'eins', text: 'Idee eins' });
    c.setEl({ ...c.makeElement('sticky', 300, 0), id: 'zwei', text: 'Idee zwei' });
  }));
  ok(await until(async () => (await get(A, 'zwei'))?.hidden && (await get(B, 'eins')).priv), 'beide zuerst verdeckt');
  const menu = async (p, ids) => {
    await core(p, (c, ids) => c.setSelection(ids), ids);
    await wait(150);
    return p.evaluate(() => {
      const list = [];
      return import('/js/core.js').then(({ app, getEl }) => {
        const sel = [...app.sel].map(getEl);
        app.emit('ctxItems', list, sel, { locked: false, one: sel.length === 1 ? sel[0] : null, only: null });
        window.__items = list;
        return list.map((x) => x.label);
      });
    });
  };
  ok((await menu(B, ['eins', 'zwei'])).includes('2 eigene Beiträge für alle aufdecken'), 'mehrere auf einmal wählbar');
  ok((await menu(B, ['eins'])).includes('Für alle aufdecken'), 'im Menü der Auswahl');
  await B.evaluate(() => window.__items.find((x) => x.label === 'Für alle aufdecken').onClick());
  ok(await until(async () => (await get(A, 'eins')).text === 'Idee eins'), 'andere sehen den Beitrag', await get(A, 'eins'));
  ok((await get(A, 'zwei')).hidden && !(await get(B, 'eins')).priv && (await get(B, 'zwei')).priv, 'der andere bleibt verdeckt, der Modus läuft', [await get(A, 'zwei'), await get(B, 'eins')]);
  ok(!(await menu(B, ['eins'])).some((l) => /aufdecken/.test(l)), 'danach steht es nicht mehr im Menü');
  await core(B, (c) => c.act(() => c.updateEl('eins', { text: 'Idee eins, ergänzt' })));
  ok(await until(async () => (await get(A, 'eins')).text === 'Idee eins, ergänzt'), 'Weiterschreiben bleibt sichtbar');
  await core(B, (c) => c.act(() => c.setEl({ ...c.makeElement('sticky', 600, 0), id: 'drei', text: 'Idee drei' })));
  ok(await until(async () => (await get(A, 'drei'))?.hidden), 'Neues entsteht weiter verdeckt');
  // Modus und Tippen in eine leere Notiz gehen zusammen hinaus: Es gilt der Modus an dieser Stelle des Pakets
  const start = { op: 'privateMode', active: true, anonymous: true }, end = { op: 'privateMode', active: false };
  await core(A, (c, end) => c.app.sync.op(end), end);
  ok(await until(async () => (await get(A, 'drei'))?.text === 'Idee drei'), 'alles aufgedeckt');
  await core(A, (c) => c.act(() => ['vier', 'fuenf'].forEach((id, i) => c.setEl({ ...c.makeElement('sticky', i * 300, 300), id, text: '' }))));
  ok(await until(async () => (await get(B, 'fuenf'))?.text === ''), 'leere Notizen sind für alle da');
  await A.evaluate(() => {
    window.__packets = [];
    const { fetch } = window;
    window.fetch = (url, o) => {
      if (String(url).endsWith('/ops')) window.__packets.push(JSON.parse(o.body).ops.map((x) => x.op).join());
      return fetch(url, o);
    };
  });
  const typed = async (id, text, op) => {
    await core(A, (c, id) => {
      window.__text = c.app.sync.texts.open({ id, field: 'text' }, '', []);
    }, id);
    await wait(600);
    await core(A, (c, text, op) => {
      c.app.sync.op(op);
      window.__text.type(text, text.length);
    }, text, op);
    await wait(600);
    await core(A, (c) => c.app.sync.texts.close(window.__text));
    return A.evaluate(() => window.__packets.splice(0).some((p) => /privateMode.*ttext/.test(p)));
  };
  ok(await typed('vier', 'Idee vier', start), 'Start und Eingabe in einem Paket');
  ok(await until(async () => (await get(B, 'vier'))?.hidden && (await get(A, 'vier'))?.priv), 'für andere verdeckt', [await get(A, 'vier'), await get(B, 'vier')]);
  const mine = await get(A, 'vier'), theirs = await get(B, 'vier');
  ok(mine.text === 'Idee vier' && mine.anon && !mine.author && !theirs.privName && !/Idee|author/.test(JSON.stringify(theirs)), 'die Person sieht ihn weiter, andere weder Text noch Namen', [mine, theirs]);
  ok(await typed('fuenf', 'Idee fünf', end), 'Ende und Eingabe in einem Paket');
  ok(await until(async () => (await get(B, 'fuenf')).text === 'Idee fünf' && (await get(B, 'vier')).text === 'Idee vier'), 'alle sehen beides', [await get(B, 'vier'), await get(B, 'fuenf')]);
  // Beitrag und Ende in einem Paket: Die Antwort hält ihn nicht mehr für privat
  await core(A, (c, start) => c.app.sync.op(start), start);
  await wait(500);
  await core(A, (c, end) => {
    c.act(() => c.setEl({ ...c.makeElement('sticky', 600, 300), id: 'sechs', text: 'Idee sechs' }));
    c.app.sync.op(end);
  }, end);
  await wait(1000);
  ok((await A.evaluate(() => window.__packets)).some((p) => /upsert.*privateMode/.test(p)), 'Beitrag und Ende in einem Paket');
  const after = await Promise.all([A, B].flatMap((p) => ['vier', 'fuenf', 'sechs'].map((x) => get(p, x))));
  ok(after.every((e, i) => e?.text && !e.priv && !e.hidden && !!e.anon === (i % 3 !== 1)), 'niemand hält einen Beitrag noch für privat', after);
  ok(!errs.length, 'keine Fehler im Browser', errs);
  console.log(f ? `${f} FEHLER` : 'ALLE OK');
  await b.close();
  process.exit(f ? 1 : 0);
})();
