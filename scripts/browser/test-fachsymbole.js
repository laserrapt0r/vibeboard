// Fachsymbole und eigene Formenpakete: Kubernetes, IT und Technik, Elektro- und Verfahrenstechnik, Import in der Administration,
// Bereinigung, zwei Personen (eine davon im Rückfall-Transport), Format, Exporte, Löschen eines Pakets
const { launch, BASE } = require('./lib');
const fs = require('fs');
const os = require('os');
const path = require('path');
const zlib = require('zlib');
let f = 0;
const ok = (c, m, x) => {
  console.log((c ? 'ok  ' : 'FAIL') + ' ' + m + (c || x === undefined ? '' : ' → ' + JSON.stringify(x).slice(0, 300)));
  if (!c) f++;
};
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const api = (p, m, u, b) => p.evaluate(async (m, u, b) => {
  const r = await fetch(u, { method: m, headers: { 'Content-Type': 'application/json', 'X-Vibeboard': '1' }, body: b ? JSON.stringify(b) : undefined });
  let j = null;
  try {
    j = await r.json();
  } catch {}
  return { status: r.status, body: j };
}, m, u, b);
const login = async (p, e, pw) => {
  await p.goto(BASE + '/login', { waitUntil: 'networkidle0' });
  const r = await api(p, 'POST', '/api/auth/login', { login: e, password: pw });
  if (r.status >= 300) throw new Error('login ' + e);
};
const ev = (p, fn, ...a) => p.evaluate(fn, ...a);
const els = (p) => ev(p, async () => [...(await import('/js/core.js')).app.els.values()].filter((e) => e.type === 'shape').map((e) => JSON.parse(JSON.stringify(e))));
const groupNames = (p) => ev(p, () => [...document.querySelectorAll('#sidepanel .shape-group > .shape-group-head .shape-group-name')].map((x) => x.textContent));
const hits = async (p, q) => {
  await ev(p, () => {
    const i = document.querySelector('.shape-search input');
    i.value = '';
    i.focus();
  });
  await p.keyboard.type(q);
  // Die Fachsätze laden erst mit der ersten Suche
  await p.waitForFunction(() => !document.querySelector('#sidepanel .shape-status'), { timeout: 8000 }).catch(() => {});
  await wait(120);
  return ev(p, () => [...document.querySelectorAll('#sidepanel .shape-btn')].filter((b) => b.offsetParent).map((b) => b.dataset.shape));
};
const clearSearch = (p) => ev(p, () => {
  const i = document.querySelector('.shape-search input');
  i.value = '';
  i.dispatchEvent(new Event('input'));
});
// Klick auf den Knopf im Panel, dann aufs Board: legt die Form an dieser Stelle ab
const place = async (p, k, x, y) => {
  const r = await ev(p, (k) => {
    const b = [...document.querySelectorAll(`#sidepanel .shape-btn[data-shape="${k}"]`)].find((x) => x.offsetParent);
    if (!b) return null;
    b.scrollIntoView({ block: 'center' });
    const q = b.getBoundingClientRect();
    return { x: q.x + q.width / 2, y: q.y + q.height / 2 };
  }, k);
  if (!r) return false;
  await p.mouse.click(r.x, r.y);
  await wait(100);
  await p.mouse.click(x, y);
  await wait(250);
  return true;
};
const drawn = (p, id) => ev(p, (id) => {
  const g = document.querySelector(`[data-id="${id}"] g[transform]`);
  return g ? { kids: g.querySelectorAll('*').length, fill: g.getAttribute('fill'), stroke: g.getAttribute('stroke'), colors: [...new Set([...g.querySelectorAll('[fill]')].map((x) => x.getAttribute('fill')))].slice(0, 6), html: g.innerHTML.slice(0, 20000) } : null;
}, id);
const ctxTitles = (p) => ev(p, () => [...document.querySelectorAll('#ctxbar button')].map((x) => x.title || x.getAttribute('aria-label')).filter(Boolean));
const selectEl = (p, id) => ev(p, async (id) => {
  const c = await import('/js/core.js');
  c.setSelection([id]);
}, id);

// Kleines ZIP ohne Kompression: Aufbau wie das Archiv eines Herstellers, Inhalt selbst gezeichnet
function crc32(buf) {
  let c, crc = 0xffffffff;
  for (const b of buf) {
    c = (crc ^ b) & 0xff;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    crc = (crc >>> 8) ^ c;
  }
  return (crc ^ 0xffffffff) >>> 0;
}
function zip(files) {
  const parts = [], central = [];
  let offset = 0;
  for (const [name, text] of files) {
    const data = Buffer.from(text), n = Buffer.from(name), crc = crc32(data);
    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0); local.writeUInt16LE(20, 4); local.writeUInt32LE(crc, 14); local.writeUInt32LE(data.length, 18); local.writeUInt32LE(data.length, 22); local.writeUInt16LE(n.length, 26);
    const cen = Buffer.alloc(46);
    cen.writeUInt32LE(0x02014b50, 0); cen.writeUInt16LE(20, 4); cen.writeUInt16LE(20, 6); cen.writeUInt32LE(crc, 16); cen.writeUInt32LE(data.length, 20); cen.writeUInt32LE(data.length, 24); cen.writeUInt16LE(n.length, 28); cen.writeUInt32LE(offset, 42);
    parts.push(local, n, data);
    central.push(cen, n);
    offset += 30 + n.length + data.length;
  }
  const cd = Buffer.concat(central), end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0); end.writeUInt16LE(files.length, 8); end.writeUInt16LE(files.length, 10); end.writeUInt32LE(cd.length, 12); end.writeUInt32LE(offset, 16);
  return Buffer.concat([...parts, cd, end]);
}
void zlib;

const { sample, shape, cells, poly, RECT } = require('../vsdx-samples');
const SVG = (body, vb = '0 0 64 64') => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${vb}">${body}</svg>`;
const ARCHIVE = [
  ['Architecture-Service-Icons_01012026/Arch_Compute/64/Arch_Test-Rechner_64.svg', SVG('<defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#ff9900"/><stop offset="1" stop-color="#c45500"/></linearGradient></defs><rect width="64" height="64" fill="url(#g)"/><path d="M16 16h32v32H16z" fill="#ffffff"/>')],
  ['Architecture-Service-Icons_01012026/Arch_Compute/16/Arch_Test-Rechner_16.svg', SVG('<rect width="16" height="16" fill="#000"/>', '0 0 16 16')],
  ['Architecture-Service-Icons_01012026/Arch_Storage/64/Arch_Test-Speicher_64.svg', SVG('<rect width="64" height="64" fill="#3f8624"/><circle cx="32" cy="32" r="14" fill="#fff"/>')],
  // Böswillig: Skript, Ereignis, externes Bild. Die Zeichnung bleibt, der Rest fällt weg.
  ['Architecture-Service-Icons_01012026/Arch_Storage/64/Arch_Test-Falle_64.svg', '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64" onload="window.__pwned=1"><script>window.__pwned=2</script><image href="https://example.invalid/x.png" width="64" height="64"/><rect width="64" height="64" fill="#dd344c" onclick="window.__pwned=3"/></svg>'],
  // Kaputt: wird mit Grund abgelehnt
  ['Architecture-Service-Icons_01012026/Arch_Storage/64/Arch_Test-Kaputt_64.svg', '<svg xmlns="http://www.w3.org/2000/svg"><rect width="1" height="1"/></svg>'],
  ['Architecture-Service-Icons_01012026/Arch_Compute/64/Arch_Test-Rechner_64.png', 'kein svg'],
];

(async () => {
  const b = await launch();
  const errs = [];
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'vb-symbole-'));
  const A = await b.newPage();
  A.on('pageerror', (e) => errs.push('A ' + e.message));
  await A.setViewport({ width: 1400, height: 950 });
  await login(A, 'admin@test.example', 'Rotkehlchen-Wolke-47');
  await api(A, 'PUT', '/api/admin/settings', { design: { shapePacksOff: '' } });
  await api(A, 'PUT', '/api/auth/me/shape-packs', { off: [] });
  // Pakete aus früheren Läufen
  for (const p of (await api(A, 'GET', '/api/shape-packs')).body || []) if (/^Test/.test(p.name)) await api(A, 'DELETE', '/api/admin/shape-packs/' + p.id);

  /* ---------- Import in der Administration ---------- */
  await A.goto(BASE + '/admin#brand', { waitUntil: 'networkidle0' });
  await A.waitForFunction(() => [...document.querySelectorAll('h2')].some((h) => /Eigene Formenpakete/.test(h.textContent)), { timeout: 8000 });
  const file = path.join(tmp, 'Test-Paket_01012026.zip');
  fs.writeFileSync(file, zip(ARCHIVE));
  const choose = async (path) => {
    const [chooser] = await Promise.all([A.waitForFileChooser(), ev(A, () => [...document.querySelectorAll('.custom-packs button')].find((x) => /Formenpaket importieren/.test(x.textContent)).click())]);
    await chooser.accept([path]);
    // Bereit, sobald der Server alle Zeichnungen geprüft hat
    await A.waitForFunction(() => document.querySelector('.stencil-import [role=status]')?.textContent === '', { timeout: 20000 });
  };
  const tiles = () => ev(A, () => [...document.querySelectorAll('.stencil-tile')].map((t) => ({ name: t.querySelector('.stencil-name').textContent, on: t.querySelector('input').checked, off: t.querySelector('input').disabled, note: t.querySelector('.stencil-note').textContent, pic: !!t.querySelector('img')?.src })));
  const pickSelect = (label, value) => ev(A, (label, value) => {
    const s = [...document.querySelectorAll('.stencil-import label')].find((l) => l.textContent.startsWith(label)).querySelector('select');
    s.value = [...s.options].find((o) => o.value === value || o.textContent === value).value;
    s.dispatchEvent(new Event('change', { bubbles: true }));
  }, label, value);
  ok(await ev(A, () => [...document.querySelectorAll('.vendor-links a')].every((a) => a.target === '_blank' && /noopener/.test(a.rel) && /^https?:/.test(a.href)) && document.querySelectorAll('.vendor-links a').length > 5), 'Seiten der Hersteller sind verlinkt');
  await choose(file);
  const dlg = await ev(A, () => ({ text: document.querySelector('.modal').textContent, name: document.querySelector('.modal input[type=text]').value }));
  ok(/4 Symbole erkannt/.test(dlg.text) && /Aufbau erkannt: AWS/.test(dlg.text), 'Import erkennt den Aufbau und wählt je Symbol eine Größe', dlg.text.slice(0, 200));
  ok(/1 andere Dateien|andere Dateien werden übersprungen/.test(dlg.text), 'Andere Dateien werden übersprungen');
  await ev(A, () => {
    const i = document.querySelector('.modal input[type=text]');
    i.value = 'Test Cloud';
  });
  const first = await tiles();
  ok(first.length === 4 && first.filter((t) => t.on && t.pic).length === 3, 'Vorschau zeigt jedes Symbol, Brauchbares ist ausgewählt', first);
  ok(first.some((t) => t.name === 'Test Kaputt' && t.off && /keine Größenangabe/.test(t.note)), 'Vorschau nennt Abgelehntes mit Grund', first);
  ok((await api(A, 'GET', '/api/shape-packs')).body.every((p) => p.name !== 'Test Cloud'), 'Die Vorschau speichert nichts');
  // Der erste Versuch scheitert nach dem Anlegen, der zweite füllt dasselbe Paket
  await A.setRequestInterception(true);
  const broken = (r) => (/\/api\/admin\/shape-packs\/[^/]+\/icons$/.test(r.url()) ? r.respond({ status: 503, contentType: 'application/json', body: '{"error":"Gerade nicht erreichbar"}' }) : r.continue());
  A.on('request', broken);
  await ev(A, () => document.querySelector('.modal button[type=submit]').click());
  await A.waitForFunction(() => /Gerade nicht erreichbar/.test(document.querySelector('.modal [role=status]')?.textContent || '') && !document.querySelector('.modal button[type=submit]').disabled, { timeout: 15000 });
  A.off('request', broken);
  await A.setRequestInterception(false);
  await ev(A, () => document.querySelector('.modal button[type=submit]').click());
  await A.waitForFunction(() => /Import abgeschlossen/.test(document.querySelector('.modal')?.textContent || ''), { timeout: 15000 });
  const result = await ev(A, () => document.querySelector('.modal').textContent);
  ok(/3 Symbole wurden übernommen/.test(result) && !/abgelehnt/.test(result), 'Ergebnis nennt die Übernommenen', result.slice(0, 300));
  await A.keyboard.press('Escape');
  const packs = (await api(A, 'GET', '/api/shape-packs')).body;
  const pack = packs.find((p) => p.name === 'Test Cloud');
  ok(packs.filter((p) => p.name === 'Test Cloud').length === 1, 'Nach einem zweiten Versuch gibt es genau ein Paket', packs);
  ok(pack && pack.count === 3 && pack.source === 'Amazon Web Services, AWS Architecture Icons', 'Paket mit Herkunft angelegt', packs);
  const data = (await api(A, 'GET', '/api/shape-packs/' + pack.id)).body;
  ok(data.groups.map((g) => g[1]).join() === 'Compute,Storage' && data.icons.map((i) => i[2]).sort().join() === 'Test Falle,Test Rechner,Test Speicher', 'Gruppen und Namen aus dem Archiv', data.groups);
  const trap = JSON.stringify(data.icons.find((i) => i[2] === 'Test Falle'));
  ok(!/pwned|script|onload|onclick|image|example\.invalid/.test(trap) && /dd344c/.test(trap), 'Böswillige Teile entfernt, Zeichnung erhalten', trap);
  const rechner = data.icons.find((i) => i[2] === 'Test Rechner');
  ok(rechner[4].join() === '0,0,64,64', 'Größe 64 statt 16 übernommen', rechner[4]);
  // Dasselbe noch einmal, dazu ein geändertes Bild: Gleiches ist abgewählt, der vergebene Name fragt nach
  fs.writeFileSync(file, zip([ARCHIVE[0], [ARCHIVE[2][0], SVG('<rect width="64" height="64" fill="#123456"/>')]]));
  await choose(file);
  await pickSelect('Importieren in', 'Test Cloud');
  await A.waitForFunction(() => /Name schon vergeben/.test(document.querySelector('.stencil-import').textContent), { timeout: 8000 });
  const twice = await tiles();
  ok(twice.every((t) => !t.on) && /Schon in „Test Cloud“/.test(twice.find((t) => t.name === 'Test Rechner').note), 'Gleiche Zeichnung und vergebener Name sind abgewählt', twice);
  await pickSelect('Bei gleichem Namen', 'replace');
  ok((await tiles()).filter((t) => t.on).map((t) => t.name).join() === 'Test Speicher', 'Ersetzen wählt nur das geänderte Symbol', await tiles());
  await A.focus('.stencil-bar input[type=search]');
  await A.keyboard.press('Enter');
  ok(await ev(A, () => !document.querySelector('.stencil-bar').inert && !document.querySelector('.stencil-import button[type=submit]').disabled), 'Die Eingabetaste in der Suche importiert nicht');
  await ev(A, () => document.querySelector('.stencil-import button[type=submit]').click());
  await A.waitForFunction(() => /1 Symbol wurde ersetzt/.test(document.querySelector('.modal')?.textContent || ''), { timeout: 15000 });
  await A.keyboard.press('Escape');
  const after = (await api(A, 'GET', '/api/shape-packs/' + pack.id)).body, before = data.icons.find((i) => i[2] === 'Test Speicher');
  ok(after.icons.length === 3 && JSON.stringify(after.icons.find((i) => i[0] === before[0])).includes('#123456'), 'Ersetztes Symbol behält seine Nummer', after.icons);

  // Derselbe Name in zwei Gruppen: Ersetzt wird nur das Symbol aus derselben Gruppe, auch wenn das andere in der Datei zuerst kommt
  const box = (fill) => SVG(`<rect width="64" height="64" fill="${fill}"/>`), twin = path.join(tmp, 'Test-Gruppen.zip');
  const groupsPack = (await api(A, 'POST', '/api/admin/shape-packs', { name: 'Test Gruppen' })).body.id;
  await api(A, 'POST', `/api/admin/shape-packs/${groupsPack}/icons`, { icons: [{ name: 'Weiche', group: 'Zwei', svg: box('#aa0001') }, { name: 'Zaun', svg: box('#bb0001') }] });
  fs.writeFileSync(twin, zip([['Eins/Weiche.svg', box('#aa0002')], ['Zwei/Weiche.svg', box('#aa0003')],
    // Schon vorhanden, aber ohne Gruppe: Das gleichnamige andere darf diese Zeichnung nicht verdrängen
    ['Eins/Zaun.svg', box('#bb0001')], ['Zwei/Zaun.svg', box('#bb0002')]]));
  await choose(twin);
  await pickSelect('Importieren in', 'Test Gruppen');
  await A.waitForFunction(() => /Name schon vergeben/.test(document.querySelector('.stencil-import').textContent), { timeout: 8000 });
  await pickSelect('Bei gleichem Namen', 'replace');
  ok((await tiles()).filter((t) => /Ersetzt/.test(t.note)).length === 1, 'Nur ein Symbol ersetzt das vorhandene', await tiles());
  await ev(A, () => document.querySelector('.stencil-import button[type=submit]').click());
  await A.waitForFunction(() => /1 Symbol wurde ersetzt/.test(document.querySelector('.modal')?.textContent || ''), { timeout: 15000 });
  await A.keyboard.press('Escape');
  const grouped = (await api(A, 'GET', '/api/shape-packs/' + groupsPack)).body;
  ok(grouped.icons.length === 4 && ['#bb0001', '#bb0002'].every((c) => JSON.stringify(grouped.icons).includes(c)) && JSON.stringify(grouped.icons.find((i) => i[0] === '0')).includes('#aa0003'), 'Ersetzt wird das Symbol derselben Gruppe', grouped);
  await api(A, 'DELETE', '/api/admin/shape-packs/' + groupsPack);

  // Visio-Schablone: umwandeln, umbenennen, in ein neues Paket
  const at = (more) => cells({ PinX: 1, PinY: 1, Width: 2, Height: 2, LocPinX: 1, LocPinY: 1, LinePattern: 0, ...more });
  const stencil = sample({ pages: [], masters: {
    2: { name: 'Kasten', shapes: shape(5, {}, at({ FillForegnd: '#ff8800' }) + poly(RECT)) },
    4: { name: 'Nur Foto', shapes: `<Shape ID='5' Type='Foreign'>${at({})}<ForeignData ForeignType='Bitmap'><Rel r:id='rId1'/></ForeignData></Shape>` },
  } });
  const vssx = path.join(tmp, 'Test-Schablone.vssx');
  fs.writeFileSync(vssx, zip(stencil.map((f) => [f.name, f.data])));
  await choose(vssx);
  const visio = await tiles();
  ok(visio.length === 2 && visio.find((t) => t.name === 'Kasten')?.on && visio.find((t) => t.name === 'Nur Foto')?.off, 'Visio-Schablone: Vektorform übernehmbar, Bild nicht', visio);
  await ev(A, () => [...document.querySelectorAll('.stencil-tile')].find((t) => /Kasten/.test(t.textContent)).querySelector('button').focus());
  await A.keyboard.press('Enter');
  await ev(A, () => {
    const dlg = [...document.querySelectorAll('.modal')].pop(), [name, group] = dlg.querySelectorAll('input[type=text]');
    name.value = 'Test Kasten';
    group.value = 'Geräte';
    dlg.querySelector('button[type=submit]').click();
  });
  ok(await ev(A, () => /Test Kasten/.test(document.activeElement?.getAttribute('aria-label') || '')), 'Nach dem Anpassen bleibt der Fokus beim Symbol');
  // Der Server speichert, nur seine Antwort geht verloren: Der zweite Versuch legt nichts doppelt an
  await ev(A, () => {
    const real = window.fetch;
    window.fetch = async (url, opts) => {
      const r = await real(url, opts);
      if (!/shape-packs\/[^/]+\/icons$/.test(String(url))) return r;
      window.fetch = real;
      throw new TypeError('Antwort verloren');
    };
    document.querySelector('.stencil-import button[type=submit]').click();
  });
  await A.waitForFunction(() => /Keine Verbindung/.test(document.querySelector('.stencil-import [role=status]')?.textContent || ''), { timeout: 15000 });
  await ev(A, () => document.querySelector('.stencil-import button[type=submit]').click());
  await A.waitForFunction(() => /1 Symbol wurde übernommen/.test(document.querySelector('.modal')?.textContent || ''), { timeout: 15000 });
  await A.keyboard.press('Escape');
  const made = (await api(A, 'GET', '/api/shape-packs')).body.find((p) => p.name === 'Test Schablone'), content = made && (await api(A, 'GET', '/api/shape-packs/' + made.id)).body;
  ok(content?.icons.length === 1 && content.icons[0][2] === 'Test Kasten' && content.groups.some((g) => g[1] === 'Geräte') && JSON.stringify(content.icons).includes('#ff8800'), 'Visio-Symbol mit angepasstem Namen und Gruppe gespeichert', content?.icons);
  if (made) await api(A, 'DELETE', '/api/admin/shape-packs/' + made.id);

  // Dieselben Wege mit dem älteren Format, einzeln und im Archiv. Das eingebettete Bild ist hier eine Vektorgrafik.
  const O = require('../vss-samples');
  const metafile = O.emf([O.emr(39, O.u32(1, 0, 0x0000ff, 0)), O.emr(37, O.u32(1)), O.emr(43, O.i32(0, 0, 1000, 500))]);
  const old = O.vss({ version: 6, packed: true, masters: [
    { name: 'Altes Gerät', tags: 'Schrank', shapes: [O.shape(3, [O.place(1, 1, 2, 2), O.fill('#118833'), O.line('#000000', 0.01, 0), O.box(2, 2)])] },
    { name: 'Vektorbild', shapes: [O.shape(3, [O.place(1, 1, 2, 1), { type: 0x0c, raw: metafile, kids: [], id: 9 }], { type: 0x4e })] },
    { name: 'Pixelbild', shapes: [O.shape(3, [O.place(1, 1, 2, 1), { type: 0x0c, raw: Buffer.alloc(300, 7), kids: [], id: 9 }], { type: 0x4e })] },
  ] });
  const vssFile = path.join(tmp, 'Alt.vss'), vssZip = path.join(tmp, 'Alt.zip');
  fs.writeFileSync(vssFile, old);
  fs.writeFileSync(vssZip, zip([['Ordner/Alt.vss', old]]));
  for (const f of [vssFile, vssZip]) {
    await choose(f);
    const list = await tiles();
    ok(list.length === 3 && list.find((t) => t.name === 'Altes Gerät')?.on && list.find((t) => t.name === 'Vektorbild')?.on && list.find((t) => t.name === 'Pixelbild')?.off, `Ältere Schablone aus ${path.basename(f)}`, list);
    if (f === vssFile) await A.keyboard.press('Escape');
  }
  await ev(A, () => document.querySelector('.stencil-import button[type=submit]').click());
  await A.waitForFunction(() => /2 Symbole wurden übernommen/.test(document.querySelector('.modal')?.textContent || ''), { timeout: 15000 });
  await A.keyboard.press('Escape');
  const oldPack = (await api(A, 'GET', '/api/shape-packs')).body.find((p) => p.name === 'Alt'), oldText = oldPack && JSON.stringify((await api(A, 'GET', '/api/shape-packs/' + oldPack.id)).body);
  ok(/#118833/.test(oldText) && /#ff0000/.test(oldText) && /Schrank/.test(oldText), 'Symbole der älteren Schablone gespeichert', oldText?.slice(0, 400));
  if (oldPack) await api(A, 'DELETE', '/api/admin/shape-packs/' + oldPack.id);
  const tooOld = path.join(tmp, 'Zu alt.vss');
  fs.writeFileSync(tooOld, O.vss({ version: 5, masters: [{ name: 'X', shapes: [] }] }));
  await choose(tooOld).catch(() => {});
  ok(await A.waitForFunction(() => /zu alten Fassung von Visio/.test(document.querySelector('.stencil-import, .modal')?.textContent || ''), { timeout: 8000 }).then(() => true, () => false), 'Zu alte Fassung wird erklärt');
  await A.keyboard.press('Escape');
  // Der Server nimmt nur Schablonen an, gleich wie die Datei heißt
  const scanned = await ev(A, async (list) => Promise.all(list.map(async (b) => (await fetch('/api/admin/shape-packs/scan', { method: 'POST', headers: { 'X-Vibeboard': '1', 'Content-Type': 'application/octet-stream' }, body: Uint8Array.from(b) })).status)), [[...old.subarray(0, 4096)], [0x50, 0x4b, 3, 4, ...Array(40).fill(0)], [...Buffer.from('MZ'.padEnd(64, 'x'))], [0xd0, 0xcf, 0x11, 0xe0]]);
  ok(scanned.join() === '200,200,422,422', 'Virenscan nimmt nur Schablonen an', scanned);

  // Nicht-Admins dürfen nichts anlegen
  // Eigener Kontext: Sonst teilen sich beide Seiten die Anmeldung
  const Bp = await (await b.createBrowserContext()).newPage();
  Bp.on('pageerror', (e) => errs.push('B ' + e.message));
  await Bp.setViewport({ width: 1300, height: 900 });
  await login(Bp, 'anna@example.org', 'Gewitter-Laterne-83');
  ok((await api(Bp, 'POST', '/api/admin/shape-packs', { name: 'X' })).status === 403, 'Anlegen nur für die Administration');
  ok((await api(Bp, 'POST', '/api/admin/shape-packs/preview', { icons: [] })).status === 403, 'Vorschau nur für die Administration');
  ok((await api(Bp, 'GET', '/api/shape-packs/' + pack.id)).status === 200, 'Lesen für alle Angemeldeten');

  /* ---------- Panel ---------- */
  const id = (await api(A, 'POST', '/api/boards', { name: 'Fachsymbole' })).body.id;
  await api(A, 'POST', `/api/boards/${id}/members`, { email: 'anna@example.org', role: 'editor' });
  await A.goto(BASE + '/board/' + id, { waitUntil: 'load' });
  await wait(1200);
  await ev(A, () => document.querySelector('#empty-start .btn:last-child')?.click());
  await ev(A, async () => (await import('/js/shapes-panel.js')).openShapesPanel());
  await A.waitForFunction(() => [...document.querySelectorAll('#sidepanel .shape-group-name')].some((x) => x.textContent === 'Test Cloud'), { timeout: 8000 });
  const names = await groupNames(A);
  for (const n of ['Kubernetes', 'IT und Technik', 'Affinity', 'Red Hat', 'Cisco', 'Elektrotechnik', 'Verfahrenstechnik', 'Test Cloud']) ok(names.includes(n), `Paket im Panel: ${n}`, names);
  // Fachpakete sind anfangs zu und laden erst beim Aufklappen
  const closed = await ev(A, () => [...document.querySelectorAll('#sidepanel .shape-group > .shape-group-head')].filter((x) => x.getAttribute('aria-expanded') === 'false').map((x) => x.querySelector('.shape-group-name').textContent));
  ok(['Kubernetes', 'IT und Technik', 'Affinity', 'Red Hat', 'Cisco', 'Elektrotechnik', 'Verfahrenstechnik', 'Test Cloud'].every((n) => closed.includes(n)) && !closed.includes('Allgemeine Symbole'), 'Fachpakete starten zugeklappt', closed);
  ok(!(await ev(A, async () => (await import('/js/icons.js')).setLoaded('cb'))), 'IT-Symbole noch nicht geladen');
  await ev(A, () => [...document.querySelectorAll('#sidepanel .shape-group-head')].find((x) => x.textContent.includes('Kubernetes')).click());
  await A.waitForFunction(() => document.querySelectorAll('#sidepanel .shape-btn[data-shape^="kc-"]').length > 0, { timeout: 8000 }).catch(() => {});
  const kc = await ev(A, () => [...document.querySelectorAll('#sidepanel .shape-sub-head .shape-group-name')].map((x) => x.textContent));
  ok(kc.includes('Workloads') && kc.includes('Zugriff und Rechte'), 'Kubernetes aufgeklappt zeigt seine Gruppen', kc);
  const preview = await ev(A, () => document.querySelector('#sidepanel .shape-btn[data-shape^="kc-"] svg')?.innerHTML.length || 0);
  ok(preview > 100, 'Vorschau im Knopf gezeichnet', preview);

  // Cisco erlaubt nur unveränderte Nutzung: Der Hinweis mit Link steht am aufgeklappten Paket
  await ev(A, () => [...document.querySelectorAll('#sidepanel .shape-group-head')].find((x) => x.querySelector('.shape-group-name').textContent === 'Cisco').click());
  await A.waitForSelector('#sidepanel .shape-terms a', { timeout: 8000 }).catch(() => {});
  const terms = await ev(A, () => ({ text: document.querySelector('#sidepanel .shape-terms')?.textContent, href: document.querySelector('#sidepanel .shape-terms a')?.href }));
  ok(/unverändert/.test(terms.text) && /^https:\/\/www\.cisco\.com\//.test(terms.href), 'Cisco nennt die Bedingungen mit Link', terms);

  // Suche über alle Sätze, auch auf Deutsch
  const s1 = await hits(A, 'Widerstand');
  ok(s1[0] === 'el-resistor' && s1.includes('el-resistor-variable'), 'Suche „Widerstand“ findet Elektrosymbole', s1.slice(0, 10));
  const s2 = await hits(A, 'Kreiselpumpe');
  ok(s2[0] === 'pi-pump-centrifugal', 'Suche „Kreiselpumpe“', s2.slice(0, 5));
  const s3 = await hits(A, 'machine learning');
  ok(s3.some((k) => k.startsWith('cb-machine-learning')), 'Suche „machine learning“ findet IT-Symbole', s3.slice(0, 8));
  const s4 = await hits(A, 'Ingress');
  ok(s4.includes('kc-ingress'), 'Suche „Ingress“ findet Kubernetes', s4.slice(0, 8));
  const s6 = await hits(A, 'Router rund blau');
  ok(s6[0] === 'af-router-round-blue', 'Suche „Router rund blau“ findet den Stil von Affinity', s6.slice(0, 5));
  const s7 = await hits(A, 'Rechenzentrum');
  ok(s7.includes('rh-datacenter'), 'Suche „Rechenzentrum“ findet Red Hat auf Deutsch', s7.slice(0, 8));
  const s8 = await hits(A, 'PIX-Firewall');
  ok(s8[0] === 'cs-pix-firewall', 'Suche mit Bindestrich', s8.slice(0, 5));
  const s9 = await hits(A, 'Cisco Router');
  ok(s9[0] === 'cs-router' && s9.every((k) => k.startsWith('cs-')), 'Suche mit Paketname', s9.slice(0, 8));
  const s5 = await hits(A, 'Rechner');
  ok(s5.some((k) => k.startsWith(`cu-${pack.id}-`)), 'Suche findet Symbole aus eigenem Paket', s5.slice(0, 8));

  // Ablegen: je ein Symbol aus jedem Satz
  // Das Panel liegt links: Abgelegt wird rechts davon
  const want = [['el-resistor', 560, 300], ['pi-pump-centrifugal', 760, 300], ['kc-pod', 960, 300], ['cb-machine-learning-model', 1160, 300], ['af-router-round-blue', 560, 700], ['rh-datacenter', 960, 700], ['cs-pix-firewall', 1160, 700]];
  for (const [k, x, y] of want) {
    await hits(A, { 'el-resistor': 'Widerstand', 'pi-pump-centrifugal': 'Kreiselpumpe', 'kc-pod': 'Pod', 'cb-machine-learning-model': 'machine learning model', 'af-router-round-blue': 'Router rund blau', 'rh-datacenter': 'Rechenzentrum', 'cs-pix-firewall': 'PIX-Firewall' }[k]);
    ok(await place(A, k, x, y), `Knopf für ${k} gefunden`);
  }
  await hits(A, 'Test Falle');
  const trapKey = (await ev(A, () => [...document.querySelectorAll('#sidepanel .shape-btn')].map((b) => b.dataset.shape)))[0];
  ok(await place(A, trapKey, 760, 550), 'Eigenes Symbol abgelegt');
  await clearSearch(A);
  await wait(400);
  const list = await els(A);
  const byShape = Object.fromEntries(list.map((e) => [e.shape, e]));
  for (const [k] of want) ok(byShape[k], `${k} liegt auf dem Board`, list.map((e) => e.shape));
  ok(byShape['el-resistor']?.w === 96 && byShape['el-resistor']?.h === 32, 'Elektrosymbol in gezeichneter Größe', byShape['el-resistor']);
  ok(byShape['kc-pod']?.w <= 96 && byShape['kc-pod']?.h <= 96, 'Kubernetes passt in 96 × 96', byShape['kc-pod']);
  const r = await drawn(A, byShape['el-resistor']?.id);
  ok(r && r.stroke && r.fill === 'none' && r.kids >= 2, 'Elektrosymbol als Linien gezeichnet', r);
  const c = await drawn(A, byShape['cb-machine-learning-model']?.id);
  ok(c && c.fill && c.fill !== 'none' && c.stroke === 'none', 'IT-Symbol als Fläche in Linienfarbe', c);
  const k8 = await drawn(A, byShape['kc-pod']?.id);
  ok(k8 && k8.colors.some((x) => /326ce5/i.test(x)), 'Kubernetes behält seine Farben', k8?.colors);
  const af = await drawn(A, byShape['af-router-round-blue']?.id), rh = await drawn(A, byShape['rh-datacenter']?.id);
  ok(af && /45, ?103, ?185|2d67b9/i.test(af.html), 'Affinity behält seine Farben', af?.colors);
  ok(rh && rh.fill && rh.fill !== 'none' && rh.stroke === 'none', 'Red-Hat-Symbol als Fläche in der Symbolfarbe', rh);
  const t = await drawn(A, byShape[trapKey]?.id);
  ok(t && /dd344c/.test(t.html) && !/script|onload|onclick|image/i.test(t.html), 'Eigenes Symbol ohne Skript gezeichnet', t?.html.slice(0, 200));
  ok(!(await ev(A, () => window.__pwned)), 'Nichts aus der Datei ausgeführt');

  // Format: Linienstärke nur bei Liniensymbolen, Farben nicht bei farbigen
  await selectEl(A, byShape['el-resistor'].id);
  await wait(200);
  // Mehrere Regler stecken hinter „Farbe“
  await ev(A, () => [...document.querySelectorAll('#ctxbar button')].find((x) => x.title === 'Farbe')?.click());
  await wait(150);
  const tEl = await ctxTitles(A);
  ok(tEl.includes('Linienfarbe') && tEl.includes('Linienstärke'), 'Elektrosymbol: Linienfarbe und -stärke', tEl);
  await selectEl(A, byShape['cb-machine-learning-model'].id);
  await wait(200);
  const tCb = await ctxTitles(A);
  ok(tCb.includes('Symbolfarbe') && !tCb.includes('Linienstärke'), 'IT-Symbol: nur die Farbe', tCb);
  await selectEl(A, byShape['kc-pod'].id);
  await wait(200);
  const tKc = await ctxTitles(A);
  ok(!tKc.some((x) => /farbe|Linienstärke/i.test(x)), 'Kubernetes: keine Farbwahl', tKc);
  await A.keyboard.press('Escape');

  /* ---------- Zweite Person im Rückfall-Transport ---------- */
  await Bp.goto(BASE + '/board/' + id + '?transport=poll', { waitUntil: 'load' });
  for (const [k] of [...want, [trapKey]]) {
    // Jeder Satz lädt für sich nach. Die Zahl aller Gruppen sagt nichts darüber, ob gerade dieses Symbol schon da ist.
    await Bp.waitForFunction((id) => !!document.querySelector(`[data-id="${id}"] g[transform] *`), { timeout: 20000 }, byShape[k].id).catch(() => {});
    const d = await drawn(Bp, byShape[k].id);
    ok(d && d.kids > 0, `Zweite Person sieht ${k}`, d);
  }
  ok(!(await ev(Bp, () => window.__pwned)), 'Auch bei der zweiten Person nichts ausgeführt');

  /* ---------- Exporte ---------- */
  const exp = await ev(A, async () => {
    const c = await import('/js/core.js');
    const x = await import('/js/exporter.js');
    const all = [...c.app.els.values()];
    const svg = x.svgString(all, {});
    const png = await x.pngDataUrl(all, { scale: 1 });
    return { svg: svg.length, hasRes: /path/.test(svg), png: png.length };
  }).catch((e) => ({ error: String(e) }));
  ok(exp.png > 1000 && exp.hasRes, 'SVG- und PNG-Export mit Fachsymbolen', exp);

  /* ---------- Persönliche Auswahl ---------- */
  await api(A, 'PUT', '/api/auth/me/shape-packs', { off: ['electrical', 'cu-' + pack.id] });
  await A.reload({ waitUntil: 'load' });
  await wait(1200);
  await ev(A, async () => (await import('/js/shapes-panel.js')).openShapesPanel());
  await wait(800);
  const names2 = await groupNames(A);
  ok(!names2.includes('Elektrotechnik') && !names2.includes('Test Cloud') && names2.includes('Verfahrenstechnik'), 'Abgewählte Pakete fehlen im Panel', names2);
  ok(!(await hits(A, 'Widerstand')).some((k) => k.startsWith('el-')), 'Abgewählte Pakete fehlen in der Suche');
  ok(await drawn(A, byShape['el-resistor'].id), 'Vorhandene Elemente bleiben sichtbar');
  await api(A, 'PUT', '/api/auth/me/shape-packs', { off: [] });

  /* ---------- Verwaltung zeigt Herkunft ---------- */
  await clearSearch(A);
  await ev(A, () => [...document.querySelectorAll('#sidepanel button')].find((x) => /Formen verwalten/.test(x.textContent)).click());
  await wait(200);
  const manage = await ev(A, () => document.querySelector('.shape-manage').textContent);
  ok(/Kubernetes Icons Set/.test(manage) && /Apache-2\.0/.test(manage) && /IEC 60617/.test(manage) && /ISO 10628/.test(manage) && /Tabler Icons/.test(manage), 'Herkunft und Lizenz in der Verwaltung', manage.slice(0, 400));
  await ev(A, () => [...document.querySelectorAll('#sidepanel button')].find((x) => /Zurück zu den Formen/.test(x.textContent)).click());

  /* ---------- Paket löschen ---------- */
  ok((await api(A, 'DELETE', '/api/admin/shape-packs/' + pack.id)).status === 200, 'Paket gelöscht');
  await Bp.reload({ waitUntil: 'load' });
  await wait(2500);
  const ph = await ev(Bp, (id) => document.querySelector(`[data-id="${id}"]`)?.textContent || '', byShape[trapKey].id);
  ok(/Symbol fehlt/.test(ph), 'Gelöschtes Paket: Platzhalter mit Hinweis', ph);
  // Unbekannte Namen landen nicht als Inhalt auf dem Server
  const bad = await ev(A, async () => {
    const c = await import('/js/core.js');
    const send = (el) => fetch(`/api/boards/${c.app.boardId}/ops`, { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Vibeboard': '1' }, body: JSON.stringify({ clientId: c.app.sync.clientId, ops: [{ op: 'upsert', el }] }) }).then((r) => r.status);
    const a = c.makeElement('shape', 0, 0, { shape: 'cu-zz"><script>' });
    const b = c.makeElement('shape', 50, 0, { shape: 'cu-zzzzzz-1' });
    return { ids: [a.id, b.id], status: [await send(a), await send({ ...b, svg: '<script>', nodes: [['script', {}]], d: 'M0 0' })] };
  });
  // Die eigene Änderung kommt nicht zurück: Was der Server gespeichert hat, sieht die zweite Person
  await wait(1500);
  const now = await els(Bp);
  const e1 = now.find((e) => e.id === bad.ids[0]), e2 = now.find((e) => e.id === bad.ids[1]);
  ok(bad.status.every((x) => x < 300) && e1?.shape === 'rect', 'Ungültiger Symbolname wird zum Rechteck', [bad, e1?.shape]);
  ok(e2?.shape === 'cu-zzzzzz-1' && !e2.svg && !e2.nodes && !e2.d, 'Mitgeschickter Inhalt eines Symbols entfällt', e2);

  // Erst weg vom Board: Die Seite der Besitzerin wechselt sonst beim Löschen mitten im Aufruf
  await A.goto(BASE + '/', { waitUntil: 'load' });
  await api(A, 'DELETE', '/api/boards/' + id);
  ok(!errs.length, 'Keine Fehler in den Seiten', errs);
  fs.rmSync(tmp, { recursive: true, force: true });
  await b.close();
  console.log(f ? `${f} fehlgeschlagen` : 'alles ok');
  process.exit(f ? 1 : 0);
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
