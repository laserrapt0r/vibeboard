// Karten zu Webadressen und eingebettete Inhalte. Vorschau und fremde Seite sind nachgestellt, nichts geht ins Internet.
const { launch, BASE } = require('./lib');
let f = 0;
const ok = (c, m, x) => {
  console.log((c ? 'ok  ' : 'FAIL') + ' ' + m + (c || x === undefined ? '' : ' → ' + JSON.stringify(x).slice(0, 260)));
  if (!c) f++;
};
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const ev = (p, fn, ...a) => p.evaluate(fn, ...a);
const api = (p, m, u, b) =>
  p.evaluate(
    async (m, u, b) => {
      const r = await fetch(u, { method: m, headers: { 'Content-Type': 'application/json', 'X-Vibeboard': '1' }, body: b ? JSON.stringify(b) : undefined });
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
const PNG = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';
(async () => {
  const b = await launch();
  const errs = [];
  const A = await b.newPage();
  await login(A, 'admin@test.example', 'Rotkehlchen-Wolke-47');
  A.on('pageerror', (e) => errs.push('A ' + e.message));
  const asked = [];
  await A.setRequestInterception(true);
  A.on('request', (r) => {
    if (!/^https:\/\/([\w-]+\.)*example\./.test(r.url())) return r.continue();
    asked.push({ url: r.url(), referer: r.headers().referer });
    return r.respond({ status: 200, contentType: 'text/html', body: '<!doctype html><title>Fremd</title><p>Hallo</p>' });
  });
  const set = (collab) => api(A, 'PUT', '/api/admin/settings', { collab });
  await set({ linkPreviews: false, embedHosts: '' });
  const id = (await api(A, 'POST', '/api/boards', { name: 'Linkkarten' })).body.id;
  await A.setViewport({ width: 1400, height: 900 });
  // Die Vorschau des Servers wird ersetzt: Adressen mit „fehler“ scheitern
  const open = async () => {
    await A.goto(BASE + '/board/' + id, { waitUntil: 'load' });
    await wait(1300);
    await ev(A, (png) => {
      document.querySelector('#empty-start .btn:last-child')?.click();
      const real = window.fetch;
      window.previews = 0;
      window.fetch = (u, o) => {
        if (!String(u).endsWith('/link-preview')) return real(u, o);
        window.previews++;
        const { url } = JSON.parse(o.body), bad = url.includes('fehler');
        const body = bad ? { error: 'Für diese Adresse ist keine Vorschau möglich.' } : { url, title: 'Titel der Seite', description: 'Kurz beschrieben', name: 'Beispielseite', src: png };
        return Promise.resolve(new Response(JSON.stringify(body), { status: bad ? 422 : 200, headers: { 'Content-Type': 'application/json' } }));
      };
    }, PNG);
  };
  const paste = async (text) => {
    await ev(A, (text) => {
      document.activeElement?.blur?.();
      const d = new DataTransfer();
      d.setData('text/plain', text);
      document.dispatchEvent(new ClipboardEvent('paste', { clipboardData: d, bubbles: true, cancelable: true }));
    }, text);
    await wait(700);
  };
  const all = () => ev(A, async () => JSON.parse(JSON.stringify([...(await import('/js/core.js')).app.els.values()])));
  const undo = async () => {
    await ev(A, async () => (await import('/js/core.js')).undo());
    await wait(250);
  };
  const frames = () => ev(A, () => [...document.querySelectorAll('#embeds iframe')].map((x) => ({ src: x.src, sandbox: x.getAttribute('sandbox'), ref: x.getAttribute('referrerpolicy') })));

  console.log('=== Ohne Einstellungen wie bisher');
  await open();
  await paste('https://seite.example.org/a');
  let els = await all();
  ok(els.length === 1 && els[0].type === 'text' && els[0].text === 'https://seite.example.org/a' && (await ev(A, () => window.previews)) === 0, 'Adresse bleibt ein Text, keine Vorschau angefordert', els);
  await undo();

  console.log('=== Vorschaukarte');
  await set({ linkPreviews: true, embedHosts: 'video.example.org' });
  await open();
  await paste('https://seite.example.org/a');
  els = await all();
  const card = els[0];
  ok(els.length === 1 && card.type === 'link' && card.title === 'Titel der Seite' && card.name === 'Beispielseite' && card.src.startsWith('data:image/jpeg') && !card.embed, 'Karte mit Angaben und verkleinertem Bild', els);
  ok(await ev(A, (id) => /Titel der Seite/.test(document.querySelector(`[data-id="${id}"]`).textContent) && !document.querySelector('.embed-btn'), card.id), 'Karte wird gezeichnet, ohne Abspielknopf');
  await undo();
  ok((await all()).length === 0, 'ein Rückgängig-Schritt');
  await paste('https://seite.example.org/fehler');
  els = await all();
  ok(els.length === 1 && els[0].type === 'text', 'ohne Vorschau bleibt der Text', els);
  await undo();

  console.log('=== Eingebettete Inhalte');
  await paste('https://video.example.org/fehler?v=1');
  els = await all();
  const video = els[0];
  ok(els.length === 1 && video.type === 'link' && video.embed === true && video.url === 'https://video.example.org/fehler?v=1', 'erlaubter Host wird auch ohne Vorschau zur Karte', els);
  ok(!(await frames()).length && !asked.length, 'vor dem Klick wird nichts geladen', asked);
  const at = await ev(A, () => {
    const r = document.querySelector('.embed-btn circle').getBoundingClientRect();
    return { x: r.x + r.width / 2, y: r.y + r.height / 2 };
  });
  await A.mouse.click(at.x, at.y);
  await wait(900);
  const fr = await frames();
  ok(fr.length === 1 && fr[0].src === video.url && fr[0].ref === 'no-referrer' && fr[0].sandbox.includes('allow-scripts') && !fr[0].sandbox.includes('top-navigation'), 'Klick lädt den Inhalt abgeschottet', fr);
  ok(asked.some((x) => x.url === video.url) && asked.every((x) => !x.referer), 'der Browser ruft ihn ohne Herkunft ab', asked);
  const drift = () => ev(A, (id) => {
    const a = document.querySelector('.embed-box').getBoundingClientRect(), r = document.querySelector(`[data-id="${id}"] rect`).getBoundingClientRect();
    return Math.abs(a.x - r.x) + Math.abs(a.y - r.y);
  }, video.id);
  await ev(A, async () => {
    const c = await import('/js/core.js');
    c.app.view.x += 60;
    c.applyView();
  });
  await wait(200);
  ok((await drift()) < 12, 'Rahmen folgt der Ansicht', await drift());

  const other = await ev(A, async () => {
    const c = await import('/js/core.js');
    const mk = (id, y, url) => c.makeElement('link', 0, y, { id, w: 300, h: 200, url, embed: true });
    c.addElements([mk('fremd1', 2000, 'https://boese.example.net/'), mk('fremd2', 2400, location.origin + '/')]);
    c.app.emit('openEmbed', 'fremd1');
    c.app.emit('openEmbed', 'fremd2');
    return !!document.querySelector('[data-embed="fremd1"], [data-embed="fremd2"]');
  });
  await wait(300);
  ok(!other && (await frames()).length === 1, 'nicht erlaubter und eigener Host werden nicht eingebettet', await frames());
  // Selbst wenn die Prüfung im Browser umgangen wird, hält die Content-Security-Policy
  const blocked = await ev(A, () => new Promise((r) => {
    document.addEventListener('securitypolicyviolation', (e) => r(e.effectiveDirective), { once: true });
    const x = document.createElement('iframe');
    x.src = 'https://boese.example.net/';
    document.body.append(x);
    setTimeout(() => { x.remove(); r('geladen'); }, 1500);
  }));
  ok(blocked === 'frame-src', 'Content-Security-Policy sperrt andere Hosts', blocked);

  await ev(A, async (id) => {
    const c = await import('/js/core.js');
    c.act(() => c.updateEl(id, { url: 'https://boese.example.net/' }));
  }, video.id);
  await wait(300);
  ok(!(await frames()).length, 'geänderte Adresse schließt den Rahmen');
  await undo();
  await ev(A, (async (id) => (await import('/js/core.js')).app.emit('openEmbed', id)), video.id);
  await wait(300);
  ok((await frames()).length === 1, 'lässt sich wieder öffnen');
  await undo();
  await undo();
  ok(!(await frames()).length && !(await all()).some((e) => e.id === video.id), 'entferntes Element schließt den Rahmen', await all());

  await set({ linkPreviews: false, embedHosts: '' });
  ok(!errs.length, 'keine Seitenfehler', errs);
  await b.close();
  process.exit(f ? 1 : 0);
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
