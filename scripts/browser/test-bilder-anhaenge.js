// Bilder gestalten, ersetzen, skalieren, ausschneiden, umwandeln und von einer Webadresse einfügen; Liste der Dateien. Zwei Personen, eine über den Rückfall-Transport.
const { launch, BASE, pickMenu, boardMenu, ctxMore } = require('./lib');
let f = 0;
const ok = (c, m, x) => {
  console.log((c ? 'ok  ' : 'FAIL') + ' ' + m + (c || x === undefined ? '' : ' → ' + JSON.stringify(x).slice(0, 260)));
  if (!c) f++;
};
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const ev = (p, fn, ...a) => p.evaluate(fn, ...a);
const api = (p, method, url, body) => ev(p, async (method, url, body) => {
  const r = await fetch(url, { method, headers: { 'Content-Type': 'application/json', 'X-Vibeboard': '1' }, body: body ? JSON.stringify(body) : undefined });
  return { status: r.status, body: await r.json().catch(() => null) };
}, method, url, body);
const login = async (p, login, password) => {
  await p.goto(BASE + '/login', { waitUntil: 'networkidle0' });
  const r = await api(p, 'POST', '/api/auth/login', { login, password });
  if (r.status >= 300) throw new Error('login ' + login);
};
const until = async (fn, ms = 8000) => {
  for (const end = Date.now() + ms; Date.now() < end; await wait(150)) {
    const v = await fn();
    if (v) return v;
  }
  return null;
};
const near = (a, b, d = 1) => Math.abs(a - b) <= d;

(async () => {
  const b = await launch();
  const errs = [];
  const A = await b.newPage();
  const B = await (await b.createBrowserContext()).newPage();
  for (const [n, p] of [['A', A], ['B', B]]) p.on('pageerror', (e) => errs.push(`${n} ${e.message}`));
  await login(A, 'admin@test.example', 'Rotkehlchen-Wolke-47');
  await login(B, 'anna@example.org', 'Gewitter-Laterne-83');
  await api(A, 'PUT', '/api/admin/settings', { collab: { urlImports: false, files: true } });
  const id = (await api(A, 'POST', '/api/boards', { name: 'Bilder' })).body.id;
  await api(A, 'POST', `/api/boards/${id}/members`, { email: 'anna@example.org', role: 'editor', notify: false });
  const open = async (p, query = '') => {
    await p.goto(`${BASE}/board/${id}${query}`, { waitUntil: 'load' });
    await wait(1500);
    await ev(p, () => {
      document.querySelector('#empty-start .btn:last-child')?.click();
      // Bilddateien zum Einfügen: links rot, rechts blau, auf Wunsch rechts durchsichtig
      window.picture = async (w, h, name, type = 'image/png', clear = false) => {
        const c = document.createElement('canvas');
        c.width = w;
        c.height = h;
        const x = c.getContext('2d');
        x.fillStyle = '#ff0000';
        x.fillRect(0, 0, w / 2, h);
        x.fillStyle = '#0000ff';
        if (!clear) x.fillRect(w / 2, 0, w / 2, h);
        return new File([await new Promise((r) => c.toBlob(r, type))], name, { type });
      };
      window.insert = async (file, at = { x: 0, y: 0 }) => (await import('/js/core.js')).insertImageFile(file, at);
      window.toasts = [];
      new MutationObserver((l) => l.forEach((m) => m.addedNodes.forEach((n) => n.textContent && window.toasts.push(n.textContent)))).observe(document.body, { childList: true, subtree: true });
    });
  };
  await open(A);
  const all = (p) => ev(p, async () => JSON.parse(JSON.stringify([...(await import('/js/core.js')).app.els.values()])));
  const get = async (p, k) => (await all(p)).find((e) => e.id === k);
  const select = (p, ids) => ev(p, async (ids) => (await import('/js/core.js')).setSelection(ids), ids);
  const update = (p, k, patch) => ev(p, async (k, patch) => {
    const c = await import('/js/core.js');
    c.act(() => c.updateEl(k, patch));
  }, k, patch);
  const undo = async (p) => {
    await ev(p, async () => (await import('/js/core.js')).undo());
    await wait(200);
  };
  const toasts = (p) => ev(p, () => window.toasts.splice(0).join(' | '));
  const size = (p, src) => ev(p, async (src) => {
    const i = new Image();
    i.src = src;
    await i.decode();
    return [i.naturalWidth, i.naturalHeight];
  }, src);
  // Farbe eines Punktes (Anteile) des fertig gezeichneten Elements
  const pixel = (p, k, x, y) => ev(p, async (k, x, y) => {
    const { app } = await import('/js/core.js');
    const { url } = await (await import('/js/pptx-export.js')).elementPicture(app.els.get(k), (i) => app.els.get(i), [app.els.get(k)]);
    const i = new Image();
    i.src = url;
    await i.decode();
    const c = document.createElement('canvas');
    c.width = i.naturalWidth;
    c.height = i.naturalHeight;
    const g = c.getContext('2d');
    g.drawImage(i, 0, 0);
    return [...g.getImageData(Math.round(x * (c.width - 1)), Math.round(y * (c.height - 1)), 1, 1).data];
  }, k, x, y);
  const red = (c) => c[0] > 200 && c[1] < 60 && c[2] < 60 && c[3] > 200;

  console.log('=== Einfügen');
  await ev(A, async () => window.insert(await window.picture(400, 200, 'klein.png')));
  const p1 = (await all(A))[0];
  ok(p1?.w === 400 && p1.h === 200 && !('origW' in p1) && p1.src.startsWith('data:image/png'), 'kleines Bild wie bisher', { ...p1, src: 0 });
  await ev(A, async () => window.insert(await window.picture(400, 200, 'scharf@2x.png'), { x: 0, y: 400 }));
  const p2 = (await all(A))[1];
  ok(p2?.w === 200 && p2.h === 100 && p2.origW === 200, '„@2x“ erscheint halb so groß', { ...p2, src: 0 });
  await ev(A, async () => window.insert(await window.picture(3600, 1800, 'gross.jpg', 'image/jpeg'), { x: 1200, y: 0 }));
  const p3 = (await all(A))[2];
  ok(p3?.w === 600 && p3.origW === 3600 && (await size(A, p3.src))[0] === 1800, 'großes Bild wird verkleinert und merkt sich seine Größe', { ...p3, src: 0 });
  // BMP, 2 × 1 Bildpunkte, 24 Bit: rot, grün
  await ev(A, async () => {
    const d = new DataView(new ArrayBuffer(62));
    d.setUint16(0, 0x424d);
    for (const [o, v] of [[2, 62], [10, 54], [14, 40], [18, 2], [22, 1], [34, 8]]) d.setUint32(o, v, true);
    d.setUint16(26, 1, true);
    d.setUint16(28, 24, true);
    [0, 0, 255, 0, 255, 0].forEach((v, i) => d.setUint8(54 + i, v));
    await window.insert(new File([d.buffer], 'alt.bmp', { type: '' }), { x: 0, y: 700 });
  });
  const bmp = (await all(A))[3];
  ok(bmp?.src.startsWith('data:image/png') && (await size(A, bmp.src)).join() === '2,1', 'BMP wird zu PNG, auch ohne Dateityp', bmp);
  await undo(A);
  await toasts(A);
  await ev(A, () => window.insert(new File([new Uint8Array([0, 0, 0, 32, 102, 116, 121, 112, 104, 101, 105, 99, 0, 0])], 'IMG_1.heic', { type: 'image/heic' })));
  const told = await toasts(A);
  ok((await all(A)).length === 3 && /IMG_1\.heic.*PNG oder JPEG/.test(told), 'nicht lesbares Format: verständliche Meldung, kein leeres Bild', told);

  console.log('=== Gestalten');
  await select(A, [p1.id, p2.id]);
  await A.waitForSelector('#ctxbar [title="Rahmen und Form"]');
  await ev(A, () => document.querySelector('#ctxbar [title="Rahmen und Form"]').click());
  await A.waitForSelector('.image-style input[type=range]');
  const slide = (label, v) => ev(A, (label, v) => {
    const r = document.querySelector(`.image-style input[aria-label="${label}"]`);
    r.value = v;
    r.dispatchEvent(new Event('input', { bubbles: true }));
    r.dispatchEvent(new Event('change', { bubbles: true }));
  }, label, v);
  await slide('Rahmenstärke', 8);
  await slide('Deckkraft des Rahmens', 50);
  await slide('Runde Ecken', 20);
  let two = [await get(A, p1.id), await get(A, p2.id)];
  ok(two.every((e) => e.borderWidth === 8 && e.borderOpacity === 0.5 && e.radius === 20), 'Rahmen und Ecken für beide Bilder', two.map((e) => ({ ...e, src: 0 })));
  await ev(A, () => document.querySelector('.image-style input[type=checkbox]').click());
  two = [await get(A, p1.id), await get(A, p2.id)];
  ok(two[0].mask === 'circle' && two[0].w === 200 && two[0].h === 200 && two[0].x === p1.x + 100 && two[1].w === 100, 'Kreis nimmt die Mitte', two.map((e) => ({ ...e, src: 0 })));
  // Gezeichnet wird erst mit dem nächsten Bild des Browsers
  const drawn = (p, k) => ev(p, (k) => document.querySelector(`#stage g[data-id="${k}"]`)?.innerHTML.replace(/data:[^"]+/g, '').slice(0, 900) || '', k);
  ok(await until(async () => /<clipPath[^>]*><ellipse/.test(await drawn(A, p1.id)), 3000), 'Kreis wird gezeichnet', await drawn(A, p1.id));
  ok(red(await pixel(A, p1.id, 0.3, 0.5)) && !red(await pixel(A, p1.id, 0.02, 0.02)), 'auch im exportierten Bild', [await pixel(A, p1.id, 0.3, 0.5), await pixel(A, p1.id, 0.02, 0.02)]);
  await undo(A);
  await undo(A);
  const back = await get(A, p1.id);
  ok(back.w === 400 && !back.mask && !back.radius && back.borderWidth === 8, 'jede Änderung ist ein Schritt für Rückgängig', { ...back, src: 0 });
  await update(A, p2.id, { locked: true });
  await select(A, [p1.id, p2.id]);
  await ev(A, () => document.querySelector('#ctxbar [title="Rahmen und Form"]').click());
  await A.waitForSelector('.image-style input[type=range]');
  await slide('Rahmenstärke', 3);
  ok((await get(A, p1.id)).borderWidth === 3 && (await get(A, p2.id)).borderWidth === 8, 'gesperrtes Bild bleibt');
  await A.keyboard.press('Escape');

  console.log('=== Skalieren');
  const center = (e) => [e.x + e.w / 2, e.y + e.h / 2];
  await select(A, [p3.id]);
  await ctxMore(A, 'Auf Originalgröße skalieren');
  await pickMenu(A, '200 %');
  const s3 = await until(async () => {
    const e = await get(A, p3.id);
    return e.w > 7000 && e;
  });
  ok(s3 && near(s3.w, 7200) && near(s3.h, 3600) && near(center(s3)[0], center(p3)[0]) && near(center(s3)[1], center(p3)[1]), '200 % der ursprünglichen Größe, Mitte bleibt', s3 && { ...s3, src: 0 });
  await undo(A);
  await update(A, p1.id, { crop: { x: 0, y: 0, w: 0.5, h: 1 }, w: 100, h: 100 });
  await select(A, [p1.id]);
  await ctxMore(A, 'Auf Originalgröße skalieren', 'Anderer Wert');
  await A.waitForSelector('.modal input[type=text]');
  await ev(A, () => {
    document.querySelector('.modal input[type=text]').value = '150';
    document.querySelector('.modal form').requestSubmit();
  });
  const s1 = await until(async () => {
    const e = await get(A, p1.id);
    return e.w !== 100 && e;
  });
  ok(s1 && near(s1.w, 300) && near(s1.h, 300), 'freier Wert, Zuschnitt berücksichtigt', s1 && { ...s1, src: 0 });

  console.log('=== Ausschnitt als Kopie');
  await select(A, [p1.id]);
  const before = await get(A, p1.id);
  await ctxMore(A, 'Zuschneiden');
  await A.waitForSelector('.crop-stage');
  await ev(A, () => [...document.querySelectorAll('.modal button')].find((x) => /Als Kopie/.test(x.textContent)).click());
  const cut = await until(async () => (await all(A)).find((e) => e.type === 'image' && ![p1.id, p2.id, p3.id].includes(e.id)));
  ok(cut && !cut.crop && (await size(A, cut.src)).join() === '200,200' && near(cut.w, before.w) && near(cut.h, before.h) && cut.x > before.x + before.w, 'Kopie enthält nur den Ausschnitt', cut && { ...cut, src: 0 });
  ok(JSON.stringify(await get(A, p1.id)) === JSON.stringify(before), 'Original bleibt');
  ok(red(await pixel(A, cut.id, 0.95, 0.5)), 'Ausschnitt zeigt die linke Hälfte');

  console.log('=== Rest entfernen');
  // Im Browser gesetzt: Auf dem Weg dorthin ginge undefined verloren
  await ev(A, async (k) => {
    const c = await import('/js/core.js');
    c.act(() => c.updateEl(k, { crop: undefined, w: 400, h: 200 }));
  }, p1.id);
  const uncut = await get(A, p1.id);
  const cropDialog = async (good, right = '50') => {
    await select(A, [p1.id]);
    await ctxMore(A, 'Zuschneiden');
    await A.waitForSelector('.crop-stage img');
    await until(() => ev(A, () => document.querySelector('.crop-stage img').naturalWidth > 0));
    await ev(A, (good, right) => {
      const field = document.querySelectorAll('.modal .form-row input')[1];
      field.value = right;
      field.dispatchEvent(new Event('input'));
      document.querySelector('.modal .check input').checked = good;
      document.querySelector('.modal form').requestSubmit();
    }, good, right);
  };
  await cropDialog(true);
  const trimmed = await until(async () => {
    const e = await get(A, p1.id);
    return e.src !== uncut.src && e;
  });
  ok(trimmed && !trimmed.crop && near(trimmed.w, 200) && near(trimmed.h, 200) && near(trimmed.x, uncut.x) && (await size(A, trimmed.src)).join() === '200,200' && red(await pixel(A, p1.id, 0.95, 0.5)), 'die Bilddaten enthalten nur noch den Ausschnitt', trimmed && { ...trimmed, src: 0 });
  await undo(A);
  ok(JSON.stringify(await get(A, p1.id)) === JSON.stringify(uncut), 'Rückgängig holt das ganze Bild zurück');
  await cropDialog(false);
  const masked = await until(async () => {
    const e = await get(A, p1.id);
    return e.crop && e;
  });
  ok(masked && masked.src === uncut.src && near(masked.w, 200), 'ohne Haken bleibt das Bild vollständig', masked && { ...masked, src: 0 });
  await update(A, p1.id, { crop: before.crop, x: before.x, y: before.y, w: before.w, h: before.h });

  console.log('=== Ersetzen');
  await ev(A, async (k) => {
    const c = await import('/js/core.js');
    c.act(() => {
      c.updateEl(k, { alt: 'Altes Bild' });
      c.setEl({ ...c.makeElement('connector', 0, 0, { from: { id: k }, to: { x: 2000, y: 900 } }), id: 'linie1' });
    });
  }, p1.id);
  await select(A, [p1.id]);
  const [chooser] = await Promise.all([A.waitForFileChooser(), ctxMore(A, 'Bild ersetzen')]);
  await chooser.accept([require('path').join(__dirname, 'fixtures', 'foto.png')]);
  const swapped = await until(async () => {
    const e = await get(A, p1.id);
    return e.name === 'foto.png' && e;
  });
  const [fw, fh] = await size(A, swapped?.src || p1.src);
  ok(swapped && swapped.x === before.x && swapped.y === before.y && swapped.w === before.w && near(swapped.h, (before.w * fh) / fw) && !swapped.crop && swapped.borderWidth === 3 && swapped.alt === 'Altes Bild', 'neuer Inhalt an derselben Stelle', swapped && { ...swapped, src: 0 });
  ok((await get(A, 'linie1')).from.id === p1.id && /Bildbeschreibung/.test(await toasts(A)), 'Verbinder bleibt, Hinweis zur Bildbeschreibung');
  await ev(A, async (k) => (await import('/js/images.js')).replaceImage(k, await window.picture(10, 10, 'x.png')), p2.id);
  ok((await get(A, p2.id)).name === 'scharf@2x.png', 'gesperrtes Bild wird nicht ersetzt');

  console.log('=== Zwei Personen');
  await open(B, '?transport=poll');
  const seen = await until(async () => (await get(B, p1.id))?.name === 'foto.png');
  ok(seen, 'Ersetztes Bild kommt über den Rückfall-Transport an');
  // Gleichzeitig: eine Person ändert den Rahmen, die andere den Kreis
  await Promise.all([update(A, p1.id, { borderColor: '#00aa00', borderWidth: 6 }), update(B, p1.id, { mask: 'circle' })]);
  const both = await until(async () => {
    const l = [await get(A, p1.id), await get(B, p1.id)];
    return l.every((e) => e.mask === 'circle' && e.borderColor === '#00aa00' && e.borderWidth === 6) && l;
  });
  ok(both, 'gleichzeitige Änderungen verschiedener Felder bleiben beide');

  console.log('=== Kleine Änderung an einem großen Bild');
  // Rauschen lässt sich nicht verkleinern: rund 1 MB Bilddaten
  const big = await ev(A, async () => {
    const c = document.createElement('canvas');
    c.width = c.height = 600;
    const x = c.getContext('2d'), d = x.createImageData(600, 600);
    for (let i = 0; i < d.data.length; i += 65536) crypto.getRandomValues(new Uint8Array(d.data.buffer, i, Math.min(65536, d.data.length - i)));
    for (let i = 3; i < d.data.length; i += 4) d.data[i] = 255;
    x.putImageData(d, 0, 0);
    const k = await import('/js/core.js');
    const el = k.makeElement('image', 3000, 3000, { src: c.toDataURL('image/png'), name: 'rauschen.png', w: 300, h: 300 });
    k.addElements([el]);
    return { id: el.id, src: el.src };
  });
  ok(big.src.length > 500000 && (await until(async () => (await get(B, big.id))?.src === big.src, 15000)), 'großes Bild kommt an', big.src.length);
  for (const p of [A, B]) await ev(p, async (id) => {
    const { app } = await import('/js/core.js');
    window.wire = [];
    const real = app.sync.dispatch.bind(app.sync);
    app.sync.dispatch = (msg) => {
      for (const o of msg.type === 'ops' ? msg.ops : []) if ((o.el?.id || o.id) === id) window.wire.push([o.op, JSON.stringify(o).length]);
      return real(msg);
    };
  }, big.id);
  const agree = (fields) => until(async () => {
    const l = [await get(A, big.id), await get(B, big.id)];
    return l.every((e) => e?.src === big.src && Object.entries(fields).every(([k, v]) => e[k] === v));
  });
  for (const [p, name, fields] of [[A, 'Verschieben', { x: 3100, y: 3050 }], [A, 'Rahmen', { borderColor: '#00aa00', borderWidth: 7 }], [B, 'Deckkraft', { opacity: 0.5 }]]) {
    await update(p, big.id, fields);
    ok(await agree(fields), `${name} kommt an, das Bild bleibt`);
  }
  await Promise.all([update(A, big.id, { x: 3333 }), update(B, big.id, { y: 3444, borderWidth: 2 })]);
  ok(await agree({ x: 3333, y: 3444, borderWidth: 2, borderColor: '#00aa00', opacity: 0.5 }), 'auch gleichzeitig');
  const wires = [await ev(A, () => window.wire), await ev(B, () => window.wire)];
  ok(wires.every((l) => l.length && l.every(([op, n]) => op === 'patch' && n < 1000)), 'übertragen werden nur die geänderten Felder, über Stream und Rückfall', wires);
  await undo(A);
  ok(await agree({ x: 3100, y: 3444, borderWidth: 2 }), 'Rückgängig nimmt nur die eigene Änderung zurück', { ...(await get(B, big.id)), src: 0 });
  await open(B, '?transport=poll');
  ok(await agree({ x: 3100, y: 3444, borderWidth: 2, opacity: 0.5 }), 'nach dem Neuladen derselbe Stand');

  console.log('=== Webadresse');
  ok(!(await ev(A, async () => (await import('/js/ui.js')).importItems().some((i) => /Webadresse/.test(i?.label)))), 'ohne Einstellung kein Eintrag');
  await api(A, 'PUT', '/api/admin/settings', { collab: { urlImports: true } });
  await open(A);
  // Der Abruf ist nachgestellt: Interne Adressen sperrt der Server, den Schutz prüft npm run test:link
  await ev(A, () => {
    const real = window.fetch;
    window.fetch = async (u, o) => {
      if (!String(u).endsWith('/url-import')) return real(u, o);
      window.askedUrl = JSON.parse(o.body).url;
      const c = await window.picture(40, 20, 'x.png');
      const data = btoa(String.fromCharCode(...new Uint8Array(await c.arrayBuffer())));
      return new Response(JSON.stringify({ kind: 'image', type: 'png', name: 'logo', data }), { status: 200, headers: { 'Content-Type': 'application/json' } });
    };
  });
  await boardMenu(A, 'Importieren', 'Über Webadresse einfügen');
  await A.waitForSelector('.modal input[type=text]');
  await ev(A, () => {
    document.querySelector('.modal input[type=text]').value = 'https://bilder.example.org/logo';
    document.querySelector('.modal form').requestSubmit();
  });
  const web = await until(async () => (await all(A)).find((e) => e.name === 'logo.png'));
  ok(web?.w === 40 && web.src.startsWith('data:image/png') && (await ev(A, () => window.askedUrl)) === 'https://bilder.example.org/logo', 'Bild von einer Webadresse', web);
  ok((await api(B, 'POST', `/api/boards/${id}/url-import`, { url: BASE + '/icons/icon-192.png' })).status === 422, 'der echte Server ruft interne Adressen nicht ab');

  console.log('=== Dateien auf diesem Board');
  const upload = (p, name) => ev(p, async (id, name) => (await (await fetch(`/api/boards/${id}/files`, { method: 'POST', body: '%PDF-1.4 ' + name, headers: { 'X-Vibeboard': '1', 'Content-Type': 'application/octet-stream', 'X-File-Name': name } })).json()).id, id, name);
  const f1 = await upload(A, 'plan.pdf'), f2 = await upload(B, 'notiz.pdf');
  await ev(A, async (f1, f2) => {
    const c = await import('/js/core.js');
    c.addElements([{ ...c.makeElement('file', 5000, 5000, { fileId: f1, name: 'plan.pdf', size: 17 }), id: 'datei1' }, { ...c.makeElement('file', 5400, 5000, { fileId: f1, name: 'plan.pdf', size: 17 }), id: 'datei2' },
      { ...c.makeElement('file', 5800, 5000, { fileId: f2, name: 'notiz.pdf', size: 17 }), id: 'datei3' }]);
  }, f1, f2);
  await until(async () => (await get(B, 'datei3')) && (await get(B, 'datei1')));
  const dialog = async (p) => {
    await boardMenu(p, 'Dateien auf diesem Board');
    await p.waitForSelector('.file-list li');
    return rows(p);
  };
  const rows = (p) => ev(p, () => [...document.querySelectorAll('.file-list li')].map((li) => ({ name: li.querySelector('b').textContent, places: li.querySelectorAll('.file-places button').length, del: [...li.querySelectorAll('button')].some((x) => x.textContent === 'Löschen'), text: li.textContent })));
  let list = await dialog(B);
  ok(list.length === 2 && list.find((x) => x.name === 'plan.pdf')?.places === 2 && !list.find((x) => x.name === 'plan.pdf').del && list.find((x) => x.name === 'notiz.pdf')?.del && /Anna/.test(list.find((x) => x.name === 'notiz.pdf').text), 'Name, Fundstellen und Rechte', list);
  await ev(B, () => document.querySelector('.file-places button[aria-label^="notiz.pdf"]').click());
  ok(await until(() => ev(B, async () => [...(await import('/js/core.js')).app.sel].join() === 'datei3' && !document.querySelector('.file-list'))), 'springt zum Element');
  list = await dialog(A);
  await ev(A, () => document.querySelector('.file-list button[aria-label="plan.pdf löschen"]').click());
  const confirm = (p) => ev(p, () => [...document.querySelectorAll('.modal')].at(-1).querySelector('.btn.danger, .btn.primary').click());
  await wait(300);
  await confirm(A);
  ok(await until(async () => (await rows(A)).length === 1 && !(await get(A, 'datei1')) && !(await get(B, 'datei2'))), 'Löschen entfernt Datei und Elemente bei allen', [await rows(A), (await all(B)).filter((e) => e.type === 'file')]);
  ok((await ev(A, async (id, k) => (await fetch(`/api/boards/${id}/files/${k}/info`)).status, id, f1)) === 404, 'Datei ist auf dem Server weg');

  await api(A, 'PUT', '/api/admin/settings', { collab: { urlImports: false } });
  ok(!errs.length, 'keine Seitenfehler', errs);
  await b.close();
  process.exit(f ? 1 : 0);
})().catch((e) => {
  console.log('ABBRUCH ' + (e.stack || e));
  process.exit(1);
});
