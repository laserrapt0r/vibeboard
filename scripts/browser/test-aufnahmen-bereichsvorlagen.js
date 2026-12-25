// Ton und Video auf dem Board, Sprachnachrichten in Kommentaren, Vorlagen für ganze Bereiche und Vorlagenpakete
const fs = require('fs');
const path = require('path');
const { launch, login, pickMenu, BASE, TMP } = require('./lib');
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
const until = async (fn, ms = 15000) => {
  for (const end = Date.now() + ms; Date.now() < end; await wait(100)) if (await fn()) return true;
  return false;
};
const has = (p, sel) => ev(p, (sel) => !!document.querySelector(sel), sel);
const text = (p) => ev(p, () => document.body.innerText);
const click = (p, sel) => ev(p, (sel) => document.querySelector(sel).click(), sel);
// Knopf im obersten Dialog
const topButton = async (p, label) => {
  const find = (t) => [...([...document.querySelectorAll('.modal-back')].pop()?.querySelectorAll('button') || [])].find((b) => b.textContent.trim() === t && !b.disabled);
  await p.waitForFunction(`(${find})(${JSON.stringify(label)})`, { timeout: 10000 });
  await ev(p, `(${find})(${JSON.stringify(label)}).click()`);
};
const els = (p, type) => ev(p, async (type) => JSON.parse(JSON.stringify([...(await import('/js/core.js')).app.els.values()].filter((e) => e.type === type))), type);

// Eine Sekunde Stille als WAV
function wav() {
  const rate = 8000, b = Buffer.alloc(44 + rate, 128);
  b.write('RIFF', 0, 'latin1');
  b.writeUInt32LE(36 + rate, 4);
  b.write('WAVEfmt ', 8, 'latin1');
  b.writeUInt32LE(16, 16);
  b.writeUInt16LE(1, 20);
  b.writeUInt16LE(1, 22);
  b.writeUInt32LE(rate, 24);
  b.writeUInt32LE(rate, 28);
  b.writeUInt16LE(1, 32);
  b.writeUInt16LE(8, 34);
  b.write('data', 36, 'latin1');
  b.writeUInt32LE(rate, 40);
  return b;
}
// Kurzes Video, vom Browser selbst aufgenommen
const webm = (p) => ev(p, async () => {
  const c = document.createElement('canvas');
  c.width = c.height = 64;
  const g = c.getContext('2d'), rec = new MediaRecorder(c.captureStream(20), { mimeType: 'video/webm' }), parts = [];
  rec.ondataavailable = (e) => parts.push(e.data);
  rec.start();
  for (let i = 0; i < 12; i++) {
    g.fillStyle = i % 2 ? '#c00' : '#0c0';
    g.fillRect(0, 0, 64, 64);
    await new Promise((r) => setTimeout(r, 60));
  }
  await new Promise((r) => {
    rec.onstop = r;
    rec.stop();
  });
  return [...new Uint8Array(await new Blob(parts).arrayBuffer())];
});

(async () => {
  const b = await launch(['--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream']);
  const errs = [];
  const person = async (mail, pw) => {
    const p = await (await b.createBrowserContext()).newPage();
    await login(p, mail, pw);
    p.on('pageerror', (e) => errs.push(`${mail} ${e.message}`));
    return p;
  };
  const A = await person('admin@test.example', 'Rotkehlchen-Wolke-47');
  const B = await person('anna@example.org', 'Gewitter-Laterne-83');
  const make = async (name, elements) => (await api(A, 'POST', '/api/boards', { name, elements })).body.id;
  const note = (id, t, o = {}) => ({ id, type: 'sticky', x: 0, y: 0, w: 200, h: 200, text: t, z: 1, ...o });
  const two = await make('Zweites', [note('z1', 'zwei')]);
  const id = await make('Erstes', [note('n1', `Weiter: ${BASE}/board/${two}`)]);
  await api(A, 'POST', `/api/boards/${id}/members`, { email: 'anna@example.org', role: 'viewer', notify: false });
  const open = async (p) => {
    await p.goto(`${BASE}/board/${id}`, { waitUntil: 'load' });
    await until(() => ev(p, async () => (await import('/js/core.js')).app.els.has('n1')));
  };

  console.log('=== Ton und Video');
  await A.bringToFront();
  await open(A);
  const film = path.join(TMP, 'Film.webm'), ton = path.join(TMP, 'Ton.wav'), falsch = path.join(TMP, 'Falsch.mp4');
  fs.writeFileSync(film, Buffer.from(await webm(A)));
  fs.writeFileSync(ton, wav());
  fs.writeFileSync(falsch, '<!doctype html><script>alert(1)</script>');
  const add = async (...files) => {
    const [chooser] = await Promise.all([A.waitForFileChooser(), ev(A, async () => (await import('/js/core.js')).app.emit('pickFile'))]);
    await chooser.accept(files);
  };
  await add(film);
  ok(await until(async () => (await els(A, 'file')).length === 1), 'Video liegt auf dem Board');
  await add(ton);
  ok(await until(async () => (await els(A, 'file')).length === 2), 'Tonaufnahme liegt auf dem Board');
  await add(falsch);
  ok(await until(async () => (await text(A)).includes('passt nicht zu ihrer Endung')), 'HTML mit der Endung mp4 wird abgelehnt');
  ok((await els(A, 'file')).length === 2, 'und liegt nicht auf dem Board');
  ok(!(await has(A, 'video, audio')), 'Auf dem Board wird nichts von selbst geladen oder abgespielt');
  // Mehrere auf einmal: nacheinander, und bei „gerade kein Platz“ von selbst noch einmal
  const mehr = [1, 2, 3].map((n) => path.join(TMP, `Mehr${n}.wav`));
  for (const x of mehr) fs.writeFileSync(x, wav());
  await ev(A, () => {
    window.uploads = { now: 0, most: 0, all: 0 };
    window.toasts = [];
    const real = XMLHttpRequest.prototype.send, url = XMLHttpRequest.prototype.open;
    XMLHttpRequest.prototype.open = function (m, u, ...r) {
      // Die zweite Anfrage bekommt einmal die Antwort „kein Platz“
      return url.call(this, m, ++window.uploads.all === 2 ? '/busy' : u, ...r);
    };
    XMLHttpRequest.prototype.send = function (b) {
      window.uploads.most = Math.max(window.uploads.most, ++window.uploads.now);
      // Beendet ist eine Anfrage mit der vollständigen Antwort; loadend käme erst nach dem Beginn der nächsten
      this.addEventListener('readystatechange', () => this.readyState === 4 && window.uploads.now--);
      return real.call(this, b);
    };
    new MutationObserver(() => window.toasts.push(document.getElementById('toast')?.textContent)).observe(document.body, { childList: true, subtree: true, characterData: true });
  });
  await A.setRequestInterception(true);
  const busy = (r) => (r.url().endsWith('/busy') ? r.respond({ status: 429, headers: { 'Retry-After': '1' }, contentType: 'application/json', body: '{"error":"voll"}' }) : r.continue());
  A.on('request', busy);
  await add(...mehr);
  ok(await until(async () => (await els(A, 'file')).length === 5, 30000), 'Drei Aufnahmen auf einmal liegen auf dem Board', await ev(A, () => window.toasts));
  const sent = await ev(A, () => ({ ...window.uploads, toasts: window.toasts.join(' | ') }));
  ok(sent.most === 1 && sent.all === 4, 'nacheinander und mit einem zweiten Versuch', sent);
  ok(/Datei 1 von 3/.test(sent.toasts) && /Datei 3 von 3/.test(sent.toasts) && /wartet, bis der Server/.test(sent.toasts), 'mit Fortschritt', sent.toasts);
  A.off('request', busy);
  await A.setRequestInterception(false);
  await open(B);
  await B.bringToFront();
  ok(await until(async () => (await els(B, 'file')).length === 5), 'Andere sehen die Aufnahmen');
  const files = await els(B, 'file');
  for (const [name, tag] of [['Film.webm', 'video'], ['Ton.wav', 'audio']]) {
    await ev(B, async (id) => (await import('/js/core.js')).app.emit('openFile', id), files.find((e) => e.name === name).id);
    ok(await until(() => ev(B, (t) => document.querySelector(`.modal ${t}`)?.readyState >= 1, tag)), `${name}: Der Browser liest die Aufnahme`);
    ok(await ev(B, (t) => document.querySelector(`.modal ${t}`).paused && !document.querySelector(`.modal ${t}`).autoplay, tag), `${name}: spielt nicht von selbst`);
    ok(await ev(B, async (t) => {
      const m = document.querySelector(`.modal ${t}`);
      m.muted = true;
      await m.play();
      const end = Date.now() + 8000;
      while (Date.now() < end && !m.currentTime && !m.ended) await new Promise((r) => setTimeout(r, 50));
      return m.currentTime > 0;
    }, tag), `${name}: lässt sich abspielen`);
    await B.keyboard.press('Escape');
    ok(await until(async () => !(await has(B, '.modal'))), `${name}: Fenster geschlossen`);
  }

  console.log('=== Sprachnachricht');
  await A.bringToFront();
  const newComment = () => ev(A, async () => (await import('/js/core.js')).newComment({ x: 300, y: 100 }));
  await newComment();
  await until(() => has(A, '.comment-pop textarea'));
  ok(!(await has(A, '.comment-pop [data-act=voice]')), 'Von Haus aus gibt es keine Sprachnachrichten');
  await api(A, 'PUT', '/api/admin/settings', { collab: { voiceComments: true, voiceMaxSeconds: 30 } });
  await open(A);
  await ev(A, () => {
    window.micAsked = 0;
    const real = navigator.mediaDevices.getUserMedia.bind(navigator.mediaDevices);
    navigator.mediaDevices.getUserMedia = async (c) => {
      window.micAsked++;
      return (window.mic = await real(c));
    };
  });
  await newComment();
  ok(await until(() => has(A, '.comment-pop [data-act=voice]')), 'Nach dem Einschalten gibt es den Knopf');
  await click(A, '.comment-pop [data-act=voice]');
  ok(await until(() => has(A, '#voice-start')) && (await text(A)).includes('personenbezogenes Datum'), 'Dialog mit Hinweis auf personenbezogene Daten');
  ok((await ev(A, () => window.micAsked)) === 0, 'Das Mikrofon ist noch aus');
  await click(A, '#voice-start');
  ok(await until(() => ev(A, () => window.micAsked === 1 && !document.querySelector('#voice-stop').classList.contains('hidden'))), 'Aufnahme läuft erst nach dem Klick');
  ok(await until(() => ev(A, () => /^0:0[1-9]/.test(document.querySelector('.rec-time').textContent))), 'Die Dauer zählt');
  // Der erste Versuch scheitert: Die Aufnahme bleibt am Entwurf und lässt sich noch einmal senden
  await ev(A, () => {
    const real = window.fetch;
    window.fetch = (u, o) => {
      if (o?.method !== 'POST' || !/\?ms=/.test(String(u))) return real(u, o);
      window.fetch = real;
      return Promise.resolve(new Response('{"error":"gestört"}', { status: 500 }));
    };
  });
  await click(A, '#voice-stop');
  ok(await until(() => has(A, '.comment-attach-voice.failed audio')), 'Gescheitert hochgeladen: Die Aufnahme bleibt');
  await ev(A, () => document.querySelector('.comment-pop .btn.primary').click());
  ok(await has(A, '.comment-attach-voice.failed') && !(await els(B, 'comment')).length, 'und geht so nicht verloren');
  await ev(A, () => [...document.querySelectorAll('.comment-attach-voice button')].find((x) => x.textContent === 'Erneut versuchen').click());
  ok(await until(() => has(A, '.comment-attach-voice:not(.busy):not(.failed)')), 'Aufnahme hängt am Entwurf', await ev(A, () => document.getElementById('toast')?.textContent));
  ok(await ev(A, () => window.mic.getTracks().every((t) => t.readyState === 'ended')), 'Das Mikrofon ist wieder aus');
  await ev(A, () => document.querySelector('.comment-pop .btn.primary').click());
  ok(await until(async () => !!(await els(B, 'comment'))[0]?.thread?.[0]?.voice), 'Beitrag nur mit Stimme kommt bei anderen an', await els(B, 'comment'));
  const c = (await els(B, 'comment'))[0];
  ok(Object.keys(c.thread[0].voice).sort().join() === 'id,ms' && c.thread[0].voice.ms > 500, 'Am Beitrag stehen nur Kennung und Dauer', c.thread[0].voice);
  await B.bringToFront();
  await ev(B, async (id) => (await import('/js/core.js')).app.emit('openComment', id), c.id);
  ok(await until(() => has(B, '.comment-voice audio')) && !(await has(B, '.comment-pop [data-act=voice]')), 'Betrachter hören, nehmen aber nicht auf');
  ok(await ev(B, async () => {
    const m = document.querySelector('.comment-voice audio');
    m.muted = true;
    await m.play();
    const end = Date.now() + 8000;
    while (Date.now() < end && !m.currentTime && !m.ended) await new Promise((r) => setTimeout(r, 50));
    return m.currentTime > 0;
  }), 'Sprachnachricht lässt sich abspielen');
  // Abbrechen während der Aufnahme schaltet das Mikrofon aus
  await A.bringToFront();
  await newComment();
  await until(() => has(A, '.comment-pop [data-act=voice]'));
  await click(A, '.comment-pop [data-act=voice]');
  await until(() => has(A, '#voice-start'));
  await click(A, '#voice-start');
  await until(() => ev(A, () => window.micAsked === 2 && !document.querySelector('#voice-stop').classList.contains('hidden')));
  await A.keyboard.press('Escape');
  ok(await until(() => ev(A, () => document.querySelectorAll('.modal-back').length === 2)) && await ev(A, () => window.mic.getTracks().some((t) => t.readyState === 'live')), 'Esc verwirft eine laufende Aufnahme nicht ohne Rückfrage');
  await A.keyboard.press('Escape');
  ok(await until(() => ev(A, () => document.querySelectorAll('.modal-back').length === 1 && document.activeElement.id === 'voice-stop')), 'Nach der Rückfrage ist der Fokus wieder im Dialog darunter');
  await A.keyboard.press('Escape');
  await topButton(A, 'Verwerfen');
  ok(await until(() => ev(A, () => window.mic.getTracks().every((t) => t.readyState === 'ended'))) && !(await has(A, '.comment-attach-voice')), 'Verwerfen schaltet das Mikrofon aus');

  console.log('=== Bereich als Vorlage');
  const folder = (await api(A, 'POST', '/api/folders', { name: 'Projektbereich' })).body.id;
  for (const x of [id, two]) await api(A, 'PUT', `/api/folders/${folder}/boards/${x}`);
  const home = async (p) => {
    await p.goto(BASE + '/', { waitUntil: 'networkidle0' });
    await p.waitForSelector('.dash-nav-item');
  };
  const view = async (p, label) => {
    await p.waitForFunction((l) => [...document.querySelectorAll('.dash-nav-item .nav-label')].some((x) => x.textContent === l), { timeout: 10000 }, label);
    await ev(p, (l) => [...document.querySelectorAll('.dash-nav-item')].find((x) => x.querySelector('.nav-label')?.textContent === l).click(), label);
    await p.waitForFunction((l) => document.getElementById('dash-title').textContent.includes(l), { timeout: 10000 }, label);
  };
  const newMenu = async (p, label) => {
    await ev(p, () => document.querySelector('.dash-new').click());
    await pickMenu(p, label);
  };
  await home(A);
  await view(A, 'Projektbereich');
  await ev(A, () => [...document.querySelectorAll('#dash-view-actions button')].find((x) => x.textContent.trim() === 'Ordner').click());
  await pickMenu(A, 'Ordner als Vorlage speichern');
  await A.waitForSelector('#area-name');
  await ev(A, () => (document.querySelector('#area-name').value = 'Projektstart'));
  await topButton(A, 'Vorlage speichern');
  ok(await until(async () => (await text(A)).includes('Vorlage mit 2 Boards gespeichert')), 'Ordner mit zwei Boards gespeichert');
  await newMenu(A, 'Bereich aus Vorlage');
  ok(await until(() => has(A, '[data-area]')) && (await ev(A, () => document.querySelector('[data-area]').innerText)).includes('Erstes, Zweites'), 'Die Vorlage zeigt, welche Boards sie anlegt');
  await click(A, '[data-area] .btn.primary');
  ok(await until(() => ev(A, () => document.getElementById('dash-title').textContent.includes('Projektstart') && document.querySelectorAll('#dash-boards .board-card').length === 2)), 'Neuer Ordner mit zwei Boards ist offen');
  const all = (await api(A, 'GET', '/api/boards')).body.owned.filter((x) => ![id, two].includes(x.id));
  const eins = all.find((x) => x.name === 'Erstes'), zwei = all.find((x) => x.name === 'Zweites');
  await A.goto(`${BASE}/board/${eins.id}`, { waitUntil: 'load' });
  await until(() => ev(A, async () => (await import('/js/core.js')).app.els.has('n1')));
  const copy = await ev(A, async () => [...(await import('/js/core.js')).app.els.values()].map((e) => [e.type, e.text]));
  ok(copy.length === 1 && /^Weiter: https?:/.test(copy[0][1]) && copy[0][1].endsWith(`/board/${zwei.id}`), 'Der Link führt zum neuen Board, Dateien und Kommentare fehlen', copy);

  console.log('=== Vorlagenpaket');
  await home(A);
  await ev(A, () => {
    const real = URL.createObjectURL;
    URL.createObjectURL = (blob) => {
      window.given = blob;
      return real.call(URL, blob);
    };
  });
  await newMenu(A, 'Vorlagen als Paket ausgeben');
  await A.waitForSelector('#package-areas input');
  await click(A, '#package-areas input');
  await topButton(A, 'Paket herunterladen');
  ok(await until(() => ev(A, () => !!window.given)), 'Paket heruntergeladen');
  const pack = await ev(A, () => window.given.text());
  ok(JSON.parse(pack).areas[0].boards.length === 2 && !pack.includes(id) && !pack.includes(two), 'Das Paket enthält beide Boards ohne ihre Kennungen');
  const file = path.join(TMP, 'paket.json');
  await home(B);
  const importFile = async (body) => {
    fs.writeFileSync(file, body);
    const [chooser] = await Promise.all([B.waitForFileChooser(), newMenu(B, 'Vorlagenpaket einlesen')]);
    await chooser.accept([file]);
    await topButton(B, 'Einlesen');
  };
  await B.bringToFront();
  await importFile('{"format":"etwas anderes"}');
  ok(await until(async () => (await text(B)).includes('kein gültiges Vorlagenpaket')), 'Eine fremde Datei wird abgelehnt');
  await importFile(pack);
  ok(await until(async () => (await text(B)).includes('Bereichsvorlagen: 1')), 'Paket von einer anderen Person eingelesen');
  await newMenu(B, 'Bereich aus Vorlage');
  ok(await until(() => has(B, '[data-area]')), 'Die eingelesene Vorlage steht bereit');

  ok(!errs.length, 'keine Fehler im Browser', errs);
  await b.close();
  console.log(f ? `FAIL ${f}` : 'fertig');
  process.exit(f ? 1 : 0);
})().catch((e) => {
  console.error('Abbruch', e);
  process.exit(1);
});
