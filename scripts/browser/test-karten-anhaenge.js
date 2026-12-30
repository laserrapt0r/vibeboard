// Dateien an Karten: anhängen (Dialog, Ablegen auf der Karte), ansehen, herunterladen, entfernen und zurückholen. Zwei Bearbeitende, eine über den
// Rückfall-Transport, dazu jemand mit „ansehen“ und ein Gast.
const fs = require('fs');
const path = require('path');
const { fileChooser, launch, login, BASE, TMP, FIXTURES, pickMenu, boardMenu } = require('./lib');
let f = 0;
const ok = (c, m, x) => {
  console.log((c ? 'ok  ' : 'FAIL') + ' ' + m + (c || x === undefined ? '' : ' → ' + JSON.stringify(x)?.slice(0, 600)));
  if (!c) f++;
};
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const ev = (p, fn, ...a) => p.evaluate(fn, ...a);
const api = (p, m, u, b) => ev(p, async (m, u, b) => {
  const r = await fetch(u, { method: m, headers: { 'Content-Type': 'application/json', 'X-Vibeboard': '1' }, body: b ? JSON.stringify(b) : undefined });
  return { status: r.status, body: await r.json().catch(() => null) };
}, m, u, b);
const until = async (fn, ms = 10000) => {
  for (const end = Date.now() + ms; Date.now() < end; await wait(100)) {
    const v = await fn();
    if (v) return v;
  }
  return false;
};
const names = (p, id) => ev(p, async (id) => {
  const { getEl } = await import('/js/core.js');
  return (await import('/js/util.js')).attachmentsOf(getEl(id)).map((x) => x.name);
}, id);
const has = async (p, id, ...want) => until(async () => (await names(p, id)).slice().sort().join() === want.slice().sort().join());
const card = (id, x, more = {}) => ({ id, type: 'card', x, y: 0, w: 260, h: 150, title: `Karte ${id}`, z: 1, ...more });
const box = (p, sel) => ev(p, (sel) => {
  const r = document.querySelector(sel)?.getBoundingClientRect();
  return r && { x: r.x + r.width / 2, y: r.y + r.height / 2 };
}, sel);
const click = async (p, sel, opts) => {
  const at = await until(() => box(p, sel));
  if (!at) throw new Error('fehlt: ' + sel);
  await p.mouse.click(at.x, at.y, opts);
};
const world = (id, sel = '') => `#world g[data-id="${id}"]${sel}`;
const dialogs = (p) => ev(p, () => document.querySelectorAll('.modal-back').length);
const button = (p, label) => ev(p, (label) => {
  const b = [...document.querySelectorAll('.modal-back:last-of-type button, .modal-back:last-of-type a')].find((x) => (x.getAttribute('aria-label') || x.textContent).includes(label));
  b?.scrollIntoView({ block: 'center' });
  const r = b?.getBoundingClientRect();
  return r ? { x: r.x + r.width / 2, y: r.y + r.height / 2 } : null;
}, label);
// Der Dialog wächst noch, während Namen und Felder eintreffen: erst klicken, wenn der Knopf still steht
const still = async (p, label) => {
  let last = null;
  const at = await until(async () => {
    const now = await button(p, label), same = now && last && now.x === last.x && now.y === last.y;
    last = now;
    return same && now;
  });
  if (!at) throw new Error('Knopf fehlt: ' + label);
  return at;
};
const press = async (p, label) => {
  const at = await still(p, label);
  await p.mouse.click(at.x, at.y);
};
const attach = async (p, ...files) => {
  const at = await still(p, 'Datei anhängen');
  const chooser = await fileChooser(p, () => p.mouse.click(at.x, at.y));
  await chooser.accept(files);
};
const noteTexts = (p) => ev(p, () => {
  window.toasts = window.toasts || [];
  new MutationObserver((l) => l.forEach((m) => m.addedNodes.forEach((n) => n.textContent && window.toasts.push(n.textContent)))).observe(document.body, { childList: true, subtree: true });
});
const said = (p, re) => until(() => ev(p, (re) => window.toasts.some((t) => new RegExp(re).test(t)), re.source), 6000);

(async () => {
  const text = path.join(TMP, 'Notiz.txt'), second = path.join(TMP, 'Zweite.txt');
  fs.writeFileSync(text, 'Inhalt der Notiz: Grüße');
  fs.writeFileSync(second, 'zwei');
  const b = await launch(), errs = [];
  const person = async (mail, pw) => {
    const p = await (await b.createBrowserContext()).newPage();
    p.on('pageerror', (e) => errs.push(`${mail} ${e.message}`));
    if (pw) await login(p, mail, pw);
    return p;
  };
  const A = await person('admin@test.example', 'Rotkehlchen-Wolke-47'), B = await person('anna@example.org', 'Gewitter-Laterne-83'), V = await person('ben@example.org', 'Gewitter-Laterne-83'), G = await person('gast');
  const id = (await api(A, 'POST', '/api/boards', { name: 'Anhänge', elements: [card('k1', 0), card('k2', 400, { due: '2030-01-01', status: 'In Arbeit' }), card('fest', 800, { locked: true })] })).body.id;
  for (const [mail, role] of [['anna', 'editor'], ['ben', 'viewer']]) await api(A, 'POST', `/api/boards/${id}/members`, { email: `${mail}@example.org`, role, notify: false });
  const { token } = (await api(A, 'POST', `/api/boards/${id}/guest-links`, { role: 'viewer', days: 1 })).body;
  await G.goto(BASE + '/login', { waitUntil: 'load' });
  await api(G, 'POST', '/api/guest/join', { token, name: 'Besuch', consent: true });
  const open = async (p, query = '') => {
    await p.bringToFront();
    await p.goto(`${BASE}/board/${id}${query}`, { waitUntil: 'load' });
    await until(() => ev(p, async () => (await import('/js/core.js')).app.els.has('k1')));
    await ev(p, async () => {
      const c = await import('/js/core.js');
      c.fitTo({ x: -50, y: -150, w: 1200, h: 600 }, { maxZ: 1 });
    });
    await noteTexts(p);
    await wait(400);
  };
  await open(B, '?transport=poll');
  await open(V);
  await open(G);
  await open(A);

  console.log('=== Im Kartendialog anhängen');
  await click(A, world('k1'), { count: 2 });
  await until(() => dialogs(A));
  ok(/Noch keine Dateien/.test(await ev(A, () => document.querySelector('.card-attachments').textContent)), 'Abschnitt „Anhänge“ im Kartendialog');
  await attach(A, text, FIXTURES + 'foto.png');
  ok(await has(A, 'k1', 'Notiz.txt', 'foto.png'), 'zwei Dateien hängen an der Karte, ohne „Speichern“', await names(A, 'k1'));
  ok(await has(B, 'k1', 'Notiz.txt', 'foto.png'), 'auch über den Rückfall-Transport', await names(B, 'k1'));
  ok((await ev(A, () => document.querySelectorAll('.card-attachments li').length)) === 2 && (await dialogs(A)) === 1, 'die Liste im offenen Dialog folgt');
  await press(A, 'Notiz.txt öffnen');
  ok(await until(() => ev(A, () => document.querySelector('.file-text')?.textContent.includes('Grüße'))), 'Text im Betrachter');
  await A.keyboard.press('Escape');
  await press(A, 'foto.png öffnen');
  ok(await until(() => ev(A, () => document.querySelector('.file-viewer img')?.naturalWidth > 0)), 'Bild im Betrachter');
  await A.keyboard.press('Escape');
  ok((await dialogs(A)) === 1, 'Esc schließt nur den Betrachter');
  await A.keyboard.press('Escape');

  console.log('=== Gleichzeitig');
  for (const p of [A, B]) {
    await p.bringToFront();
    await click(p, world('k2'), { count: 2 });
    await until(() => dialogs(p));
  }
  const inputs = await Promise.all([A, B].map((p) => p.$('.card-attachments input[type=file]')));
  await Promise.all([inputs[0].uploadFile(text), inputs[1].uploadFile(second)]);
  ok(await has(A, 'k2', 'Notiz.txt', 'Zweite.txt') && await has(B, 'k2', 'Notiz.txt', 'Zweite.txt'), 'zwei Personen hängen gleichzeitig an, beides bleibt', [await names(A, 'k2'), await names(B, 'k2')]);
  // Der andere Dialog speichert eine Textänderung: Die Anhänge bleiben
  await B.bringToFront();
  await ev(B, () => document.querySelector('.modal input[type=text]').select());
  await B.keyboard.type('Neuer Titel');
  await press(B, 'Speichern');
  ok(await until(() => ev(A, async () => (await import('/js/core.js')).getEl('k2').title === 'Neuer Titel')) && await has(A, 'k2', 'Notiz.txt', 'Zweite.txt'), '„Speichern“ lässt die Anhänge stehen');

  console.log('=== Entfernen und Rückgängig');
  await A.bringToFront();
  await press(A, 'Notiz.txt von der Karte entfernen');
  ok(await has(B, 'k2', 'Zweite.txt'), 'entfernt, auch bei der anderen Person', await names(B, 'k2'));
  ok(/Zweite\.txt/.test(await ev(A, () => document.activeElement.getAttribute('aria-label') || '')), 'der Fokus geht zur nächsten Datei');
  await A.keyboard.press('Escape');
  await A.keyboard.down('Control');
  await A.keyboard.press('z');
  await A.keyboard.up('Control');
  ok(await has(A, 'k2', 'Notiz.txt', 'Zweite.txt') && await has(B, 'k2', 'Notiz.txt', 'Zweite.txt'), 'Strg+Z holt den Anhang zurück', await names(B, 'k2'));
  await wait(600);
  ok(await has(A, 'k2', 'Notiz.txt', 'Zweite.txt'), 'der Server hat ihn angenommen');

  console.log('=== Ablegen');
  // Ein Foto, das gedreht gespeichert ist (Ausrichtung 6): Es muss aufrecht ankommen
  const drop = async (p, at, kind) => ev(p, async (at, kind) => {
    let file = new File(['a;b'], 'Liste.csv', { type: 'text/csv' });
    if (kind === 'jpg') {
      const c = document.createElement('canvas');
      c.width = 60;
      c.height = 20;
      c.getContext('2d').fillRect(0, 0, 60, 20);
      const raw = new Uint8Array(await (await new Promise((r) => c.toBlob(r, 'image/jpeg'))).arrayBuffer());
      const exif = [0xff, 0xe1, 0, 34, 69, 120, 105, 102, 0, 0, 77, 77, 0, 42, 0, 0, 0, 8, 0, 1, 1, 18, 0, 3, 0, 0, 0, 1, 0, 6, 0, 0, 0, 0, 0, 0];
      file = new File([raw.slice(0, 2), new Uint8Array(exif), raw.slice(2)], 'hochkant.jpg', { type: 'image/jpeg' });
    }
    const data = new DataTransfer();
    data.items.add(file);
    document.elementFromPoint(at.x, at.y).dispatchEvent(new DragEvent('drop', { dataTransfer: data, bubbles: true, cancelable: true, clientX: at.x, clientY: at.y }));
  }, at, kind);
  const count = (p, type) => ev(p, async (type) => [...(await import('/js/core.js')).app.els.values()].filter((e) => e.type === type).length, type);
  const on = async (sel) => box(A, sel);
  await drop(A, await on(world('k1')), 'jpg');
  ok(await has(A, 'k1', 'Notiz.txt', 'foto.png', 'hochkant.jpg') && (await count(A, 'image')) === 0, 'Bild auf der Karte: angehängt, kein Bild auf dem Board', await names(A, 'k1'));
  const pic = await ev(A, async (id) => {
    const { getEl } = await import('/js/core.js'), x = (await import('/js/util.js')).attachmentsOf(getEl('k1')).find((a) => a.name === 'hochkant.jpg');
    const buf = await (await fetch(`/api/boards/${id}/files/${x.fileId}/view`)).arrayBuffer(), img = await createImageBitmap(new Blob([buf], { type: 'image/jpeg' }));
    return [img.width, img.height, new TextDecoder('latin1').decode(buf).includes('Exif')];
  }, id);
  ok(pic.join() === '20,60,false', 'gedrehtes Foto steht aufrecht und trägt keine Begleitdaten', pic);
  const free = await on(world('k1'));
  await drop(A, { x: free.x, y: free.y + 220 }, 'csv');
  ok(await until(async () => (await count(A, 'file')) === 1) && (await names(A, 'k1')).length === 3, 'daneben abgelegt: wie bisher eine Kachel');
  await drop(A, { x: free.x + 60, y: free.y + 220 }, 'jpg');
  ok(await until(async () => (await count(A, 'image')) === 1), 'daneben abgelegtes Bild: wie bisher ein Bild');
  await drop(A, await on(world('fest')), 'csv');
  ok(await until(async () => (await count(A, 'file')) === 2) && (await names(A, 'fest')).length === 0, 'gesperrte Karte: Die Datei liegt auf dem Board');

  console.log('=== Büroklammer, Tastatur und Menü');
  await until(async () => (await dialogs(A)) === 0);
  ok(/📎 3/.test(await ev(A, (s) => document.querySelector(s).textContent, world('k1'))), 'Büroklammer mit Anzahl');
  await click(A, world('k1', ' .card-files'));
  ok(await until(() => ev(A, () => document.querySelectorAll('.modal .card-attachments li').length === 3)), 'ein Klick darauf öffnet die Liste');
  await wait(300);
  ok((await dialogs(A)) === 1, 'und sie bleibt offen');
  await A.keyboard.press('Escape');
  await ev(A, async () => {
    const c = await import('/js/core.js');
    c.setSelection(['k2']);
    c.stage.focus();
  });
  await A.keyboard.down('Shift');
  await A.keyboard.press('F10');
  await A.keyboard.up('Shift');
  await pickMenu(A, 'Anhänge (2)');
  await until(() => dialogs(A));
  // Mit Tab bis zum ersten „Öffnen“, dann Enter
  for (let i = 0; i < 8 && !(await ev(A, () => /öffnen$/.test(document.activeElement.getAttribute('aria-label') || ''))); i++) await A.keyboard.press('Tab');
  await A.keyboard.press('Enter');
  ok(await until(() => ev(A, () => !!document.querySelector('.file-viewer .file-text'))), 'mit der Tastatur geöffnet');
  await A.keyboard.press('Escape');
  await A.keyboard.press('Escape');

  console.log('=== Betrachter und Gast');
  for (const [who, p] of [['Betrachter', V], ['Gast', G]]) {
    await p.bringToFront();
    ok(await has(p, 'k1', 'Notiz.txt', 'foto.png', 'hochkant.jpg'), `${who} sieht die Anhänge`, await names(p, 'k1'));
    await click(p, world('k1', ' .card-files'));
    await until(() => dialogs(p));
    const texts = await ev(p, () => [...document.querySelectorAll('.card-attachments button:not(.hidden)')].map((x) => x.textContent));
    ok(texts.length === 3 && texts.every((t) => t === 'Öffnen'), `${who}: ansehen ja, anhängen und entfernen nein`, texts);
    await press(p, 'foto.png öffnen');
    ok(await until(() => ev(p, () => document.querySelector('.file-viewer img')?.naturalWidth > 0)), `${who} öffnet das Bild`);
    await p.keyboard.press('Escape');
    await p.keyboard.press('Escape');
    const r = await ev(p, async (id) => (await fetch(`/api/boards/${id}/files`, { method: 'POST', body: 'x', headers: { 'X-Vibeboard': '1', 'Content-Type': 'application/octet-stream', 'X-File-Name': 'x.txt' } })).status, id);
    ok(r === 403, `${who}: Der Server nimmt keine Datei an`, r);
  }

  console.log('=== Menü ohne Bearbeitungsrecht');
  const popText = (p) => ev(p, () => [...document.querySelectorAll('.popover .menu-item')].map((x) => x.textContent).join('|'));
  for (const [who, p] of [['Betrachter', V], ['Gast', G]]) {
    await p.bringToFront();
    await click(p, world('k1'), { button: 'right' });
    ok(/Anhänge \(3\)/.test(await until(() => popText(p))), `${who}: Rechtsklick bietet die Anhänge an`, await popText(p));
    await click(p, '.popover .menu-item');
    ok(await until(() => ev(p, () => document.querySelectorAll('.modal .card-attachments li').length === 3)), `${who}: und öffnet sie`);
    await p.keyboard.press('Escape');
    await click(p, world('fest'), { button: 'right' });
    await until(() => ev(p, () => !!document.querySelector('.popover .react-row')));
    ok((await popText(p)) === '', `${who}: ohne Anhänge kein Eintrag`, await popText(p));
    await p.keyboard.press('Escape');
    // Nur mit Tasten: Karte ansteuern, Umschalt+F10, zum Eintrag, Enter
    await ev(p, async () => {
      const c = await import('/js/core.js');
      c.setSelection(['k1']);
      c.stage.focus();
    });
    await p.keyboard.down('Shift');
    await p.keyboard.press('F10');
    await p.keyboard.up('Shift');
    await until(() => popText(p));
    for (let i = 0; i < 20 && !(await ev(p, () => document.activeElement.classList.contains('menu-item'))); i++) await p.keyboard.press('Tab');
    await p.keyboard.press('Enter');
    ok(await until(() => ev(p, () => document.querySelectorAll('.modal .card-attachments li').length === 3)), `${who}: auch mit Umschalt+F10`);
    await p.keyboard.press('Escape');
    await until(async () => (await dialogs(p)) === 0);
    ok((await ev(p, () => document.activeElement?.id)) === 'stage', `${who}: Esc führt zurück auf die Fläche`, await ev(p, () => document.activeElement?.tagName));
  }

  console.log('=== Mit dem Finger');
  {
    const T = await A.browserContext().newPage();
    T.on('pageerror', (e) => errs.push(`Finger ${e.message}`));
    await T.setViewport({ width: 900, height: 700, hasTouch: true, isMobile: true });
    await open(T);
    await until(async () => (await names(T, 'k1')).length === 3);
    await ev(T, async () => (await import('/js/core.js')).app.emit('openCardFiles', 'k1'));
    const target = await still(T, 'Notiz.txt von der Karte entfernen');
    await T.keyboard.press('Escape');
    await until(async () => (await dialogs(T)) === 0);
    // Die Klammer genau dorthin schieben, wo im Dialog „Entfernen“ steht
    const clip = world('k1', ' .card-files'), from = await box(T, clip);
    await ev(T, async (dx, dy) => {
      const c = await import('/js/core.js');
      c.app.view.x += dx;
      c.app.view.y += dy;
      c.applyView();
    }, target.x - from.x, target.y - from.y);
    await wait(400);
    const at = await box(T, clip), hit = await ev(T, (p) => !!document.elementFromPoint(p.x, p.y).closest('.card-files'), at);
    ok(hit && Math.hypot(at.x - target.x, at.y - target.y) < 6, 'Gegenprobe: Klammer liegt unter dem Knopf', [at, target]);
    await T.touchscreen.tap(at.x, at.y);
    ok(await until(() => ev(T, () => document.querySelectorAll('.modal .card-attachments li').length === 3)), 'Tippen öffnet die Liste');
    await wait(500);
    ok((await dialogs(T)) === 1 && (await names(T, 'k1')).length === 3 && await ev(T, (p) => /entfernen/.test(document.elementFromPoint(p.x, p.y).closest('button')?.getAttribute('aria-label') || ''), at), 'und trifft den Knopf darunter nicht', await names(T, 'k1'));
    await T.keyboard.press('Escape');
    await until(async () => (await dialogs(T)) === 0);
    const place = () => ev(T, async () => (await import('/js/core.js')).getEl('k1').x);
    const x = await place(), start = await box(T, clip);
    await T.touchscreen.touchStart(start.x, start.y);
    for (let i = 1; i <= 6; i++) {
      await T.touchscreen.touchMove(start.x - i * 15, start.y);
      await wait(30);
    }
    await T.touchscreen.touchEnd();
    await wait(500);
    ok((await dialogs(T)) === 0 && (await place()) < x - 40, 'Ziehen an der Klammer verschiebt die Karte', [x, await place()]);
    await ev(T, async (x) => {
      const c = await import('/js/core.js');
      c.act(() => c.updateEl('k1', { x }));
      c.setSelection([]);
    }, x);
    await wait(700);
    const hold = await box(T, clip);
    await T.touchscreen.touchStart(hold.x, hold.y);
    await wait(900);
    const menu = await ev(T, () => document.querySelector('.context-menu, .popover')?.textContent || '');
    await T.touchscreen.touchEnd();
    await wait(500);
    ok((await dialogs(T)) === 0 && /Anhänge \(3\)/.test(menu), 'langes Drücken: nur das Menü', menu.slice(0, 200));
    await T.close();
    await A.bringToFront();
  }

  console.log('=== Schmale Karten, gelöschte Karte, Fokus');
  for (const w of [260, 120, 80]) {
    await ev(A, async (w) => {
      const c = await import('/js/core.js');
      c.act(() => c.updateEl('k2', { w, status: '', due: '2030-01-01', assignee: 'Anna Beispiel', coAssignees: [{ name: 'Ben Muster' }] }));
    }, w);
    await wait(300);
    const lies = await ev(A, () => {
      const g = document.querySelector('#world g[data-id="k2"]'), card = g.querySelector('rect').getBoundingClientRect(), clip = g.querySelector('.card-files').getBoundingClientRect();
      return { in: clip.left >= card.left && clip.right <= card.right, date: g.textContent.includes('📅'), people: g.querySelectorAll('circle').length };
    });
    ok(lies.in && lies.date === (w === 260) && lies.people >= (w === 80 ? 0 : 1), `Klammer bleibt auf der Karte (${w} breit)`, lies);
  }
  await ev(A, async () => {
    const c = await import('/js/core.js');
    c.act(() => c.updateEl('k2', { w: 260 }));
    c.app.emit('openCardFiles', 'k2');
  });
  await still(A, 'Notiz.txt von der Karte entfernen');
  await ev(A, () => document.querySelector('.modal [aria-label="Notiz.txt von der Karte entfernen"]').focus());
  const key = await ev(A, async () => `af_${(await import('/js/util.js')).attachmentsOf((await import('/js/core.js')).getEl('k2')).find((x) => x.name === 'Notiz.txt').fileId}`);
  await ev(B, async (key) => {
    const c = await import('/js/core.js');
    c.act(() => c.updateEl('k2', { [key]: undefined }));
  }, key);
  await has(A, 'k2', 'Zweite.txt');
  ok(await until(() => ev(A, () => document.activeElement.getAttribute('aria-label') === 'Zweite.txt von der Karte entfernen'), 3000), 'entfernt jemand anderes die Datei, geht der Fokus zur nächsten', await ev(A, () => document.activeElement.outerHTML.slice(0, 200)));
  const undo = async (p) => {
    await p.keyboard.down('Control');
    await p.keyboard.press('z');
    await p.keyboard.up('Control');
  };
  await B.bringToFront();
  await ev(B, async () => (await import('/js/core.js')).stage.focus());
  await undo(B);
  await has(A, 'k2', 'Notiz.txt', 'Zweite.txt');
  await ev(B, async () => (await import('/js/core.js')).setSelection(['k2']));
  await B.keyboard.press('Delete');
  ok(await until(() => ev(A, () => /Diese Karte wurde gelöscht\./.test(document.querySelector('.modal .card-attachments')?.textContent || ''))), 'Fenster zu einer gelöschten Karte sagt das', await ev(A, () => document.querySelector('.modal')?.textContent));
  ok(await ev(A, () => !document.querySelector('.modal .card-attachments li') && document.querySelector('.modal').contains(document.activeElement)), 'der Fokus bleibt im Fenster');
  await undo(B);
  ok(await has(A, 'k2', 'Notiz.txt', 'Zweite.txt'), 'Rückgängig: Karte und Dateien sind wieder da', await names(A, 'k2'));
  await A.bringToFront();
  await A.keyboard.press('Escape');
  await until(async () => (await dialogs(A)) === 0);

  console.log('=== Umwandeln, nächste Karte, Einfügen');
  await A.bringToFront();
  const texts = await ev(A, async () => {
    const c = await import('/js/core.js'), { convertEl } = await import('/js/convert.js'), k = c.getEl('k1');
    const r = convertEl(k, 'sticky');
    c.addNextTo(k);
    const next = c.getEl([...c.app.sel][0]);
    c.finishEdit();
    return { lost: r.lost, left: Object.keys(r.el).filter((x) => x.startsWith('af_')), next: Object.keys(next).filter((x) => x.startsWith('af_')), type: next.type };
  });
  ok(texts.lost.includes('Anhänge') && !texts.left.length && !texts.next.length && texts.type === 'card', 'Umwandeln nennt den Verlust, die nächste Karte beginnt leer', texts);
  // Strg+D auf demselben Board: Die Kopie zeigt dieselben Dateien
  const before = await count(A, 'card');
  await ev(A, async () => {
    const c = await import('/js/core.js');
    c.setSelection(['k2']);
    c.stage.focus();
  });
  await A.keyboard.down('Control');
  await A.keyboard.press('d');
  await A.keyboard.up('Control');
  const copy = await until(() => ev(A, async () => [...(await import('/js/core.js')).app.sel].find((x) => x !== 'k2')));
  ok((await count(A, 'card')) === before + 1 && await has(B, copy, 'Notiz.txt', 'Zweite.txt'), 'Duplikat auf demselben Board behält die Anhänge', await names(B, copy));

  console.log('=== Obergrenze und Dateiliste');
  await ev(A, async () => {
    const c = await import('/js/core.js');
    window.toasts = [];
    c.app.emit('attachFiles', [new File(['x'], 'boese.exe')], 'k2');
  });
  ok(await said(A, /boese\.exe.*lässt sich nicht anhängen/), 'unbekannter Dateityp: verständliche Meldung');
  await ev(A, async () => {
    const c = await import('/js/core.js');
    c.app.emit('attachFiles', Array.from({ length: 19 }, (_, i) => new File([`n${i}`], `n${i}.txt`)), 'k2');
  });
  ok(await until(async () => (await names(A, 'k2')).length === 20, 40000) && await said(A, /höchstens 20 Dateien/), 'nach 20 Dateien ist Schluss', (await names(A, 'k2')).length);
  await boardMenu(A, 'Dateien auf diesem Board');
  await until(() => ev(A, () => document.querySelectorAll('.file-list li').length > 5));
  await press(A, 'hochkant.jpg löschen');
  await until(() => ev(A, () => /Die Karte, an der sie hängt, bleibt/.test(document.querySelector('.modal-back:last-of-type')?.textContent || '')));
  ok(await ev(A, () => /Die Karte, an der sie hängt, bleibt/.test(document.querySelector('.modal-back:last-of-type').textContent)), 'Rückfrage: Die Karte bleibt');
  await press(A, 'Löschen');
  ok(await has(B, 'k1', 'Notiz.txt', 'foto.png'), 'gelöscht: Der Anhang verschwindet, die Karte bleibt', await names(B, 'k1'));

  ok(!errs.length, 'keine Fehler im Browser', errs);
  await b.close();
  console.log(f ? `\n${f} FEHLER` : '\nAlles bestanden');
  process.exit(f ? 1 : 0);
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
