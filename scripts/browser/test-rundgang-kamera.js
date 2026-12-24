// Rundgang mit Kamerabild: einschalten, Vorschau, aufnehmen, Kamera sicher aus, synchron abspielen, verschieben und ausblenden, wirklich kürzen
const { launch, login, BASE } = require('./lib');
let f = 0;
const ok = (c, m, x) => {
  console.log((c ? 'ok  ' : 'FAIL') + ' ' + m + (c || x === undefined ? '' : ' → ' + JSON.stringify(x)?.slice(0, 500)));
  if (!c) f++;
};
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const api = (p, m, u, b) => p.evaluate(async (m, u, b) => {
  const r = await fetch(u, { method: m, headers: { 'Content-Type': 'application/json', 'X-Vibeboard': '1' }, body: b ? JSON.stringify(b) : undefined });
  return { status: r.status, body: await r.json().catch(() => null) };
}, m, u, b);
// Wartet, bis fn im Browser etwas Wahres liefert
const until = async (p, m, fn, ...a) => {
  let v = null;
  for (const end = Date.now() + 30000; Date.now() < end; await wait(100)) {
    v = await p.evaluate(fn, ...a).catch(() => null);
    if (v) {
      ok(true, m);
      return v;
    }
  }
  ok(false, m, await p.evaluate(() => [document.getElementById('toast')?.textContent, document.querySelector('.modal')?.innerText, document.getElementById('play-bar')?.innerText]).catch(() => null));
  throw new Error('Nicht eingetreten: ' + m);
};
const click = async (p, sel, text = '') => {
  await p.waitForFunction((s, t) => [...document.querySelectorAll(s)].some((n) => n.textContent.includes(t) && !n.disabled), { timeout: 30000 }, sel, text);
  await p.evaluate((s, t) => [...document.querySelectorAll(s)].find((n) => n.textContent.includes(t) && !n.disabled).click(), sel, text);
};

(async () => {
  const errs = [];
  const b = await launch(['--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream', '--autoplay-policy=no-user-gesture-required']);
  const page = async (who, pw) => {
    const p = await (await b.createBrowserContext()).newPage();
    p.on('pageerror', (e) => errs.push(`${who} ${e.message}`));
    p.on('dialog', (d) => d.accept());
    await login(p, who, pw);
    return p;
  };
  const A = await page('admin@test.example', 'Rotkehlchen-Wolke-47'), B = await page('anna@example.org', 'Gewitter-Laterne-83'), C = await page('ben@example.org', 'Gewitter-Laterne-83');
  const collab = (o) => api(A, 'PUT', '/api/admin/settings', { collab: o });
  await api(A, 'PUT', '/api/admin/settings', { security: { requireVirusScan: false }, collab: { recordings: true, recordingCamera: false } });

  await B.bringToFront();
  const id = (await api(B, 'POST', '/api/boards', { name: 'Rundgang', elements: [{ id: 'n1', type: 'sticky', x: 0, y: 0, w: 160, h: 160, text: 'Hier', z: 1 }] })).body.id, url = `/api/boards/${id}`;
  await api(B, 'POST', `${url}/members`, { email: 'ben@example.org', role: 'viewer' });
  const open = async (p, query = '') => {
    await p.bringToFront();
    await p.goto(BASE + '/board/' + id + query, { waitUntil: 'load' });
    await until(p, 'Board offen', async () => {
      const { app } = await import('/js/core.js');
      return app.loaded && app.sync?.connected;
    });
  };
  const panel = (p) => p.evaluate(async () => (await import('/js/ui.js')).showSidePanel('recordings'));
  // Merkt sich jede angeforderte Kamera und jedes Mikrofon
  const spy = () => B.evaluate(() => {
    window.media = [];
    const real = navigator.mediaDevices.getUserMedia.bind(navigator.mediaDevices);
    navigator.mediaDevices.getUserMedia = async (c) => {
      const s = await real(c);
      window.media.push({ video: !!c.video, audio: !!c.audio, stream: s });
      return s;
    };
  });
  const allOff = (m) => until(B, m, () => window.media.length && window.media.every((x) => x.stream.getTracks().every((t) => t.readyState === 'ended')));
  const dialog = async () => {
    await panel(B);
    await click(B, '#sidepanel button', 'Rundgang aufzeichnen');
    await B.waitForSelector('#rec-start');
  };

  console.log('=== Abgeschaltet');
  await open(B);
  await dialog();
  ok(!(await B.$('#rec-camera')), 'von Haus aus keine Wahl der Kamera');
  ok(await B.evaluate(() => navigator.mediaDevices.getUserMedia({ video: true }).then(() => false, () => true)), 'Browser verweigert der Seite die Kamera');
  await collab({ recordingCamera: true });
  await open(B);
  await spy();

  console.log('=== Vorschau und Abbrechen');
  await dialog();
  ok(await B.evaluate(() => !document.getElementById('rec-camera').checked && !window.media.length), 'Kamera ist nicht vorgewählt und noch aus');
  await click(B, '#rec-camera');
  await until(B, 'Vorschau läuft', () => document.querySelector('.camera-preview video')?.videoWidth > 0 && !document.getElementById('rec-start').disabled);
  ok(await B.evaluate(() => window.media.length === 1 && window.media[0].video && !window.media[0].audio), 'nur die Kamera ist an');
  await click(B, '#rec-camera');
  await allOff('Abwählen schaltet die Kamera aus');
  await click(B, '#rec-camera');
  await until(B, 'Vorschau noch einmal', () => document.querySelector('.camera-preview video')?.videoWidth > 0);
  await click(B, '.modal button', 'Abbrechen');
  await allOff('Abbrechen schaltet die Kamera aus');

  const start = async () => {
    await dialog();
    await click(B, '#rec-camera');
    await until(B, 'Kamera bereit', () => document.querySelector('.camera-preview video')?.videoWidth > 0);
    await click(B, '#rec-start');
    await until(B, 'Aufnahme läuft und ist zu sehen', () => /Kamera an/.test(document.getElementById('rec-bar')?.textContent || '') && document.querySelector('#rec-view video')?.videoWidth > 0);
  };
  console.log('=== Kamera getrennt, verwerfen');
  await start();
  await wait(1800); // kürzere Aufnahmen fragen nicht
  await B.evaluate(() => window.media.filter((x) => x.video).at(-1).stream.getVideoTracks()[0].dispatchEvent(new Event('ended')));
  await until(B, 'Aufnahme hält an und fragt', () => /getrennt/.test(document.getElementById('rec-bar')?.textContent || '') && !document.getElementById('rec-view'));
  await allOff('danach sind Kamera und Mikrofon aus');
  await click(B, '#rec-bar button', 'Verwerfen');
  await click(B, '.modal button', 'Verwerfen');
  await until(B, 'Leiste weg', () => !document.getElementById('rec-bar'));
  ok(!(await api(B, 'GET', `${url}/recordings`)).body.recordings.length, 'nichts gespeichert');

  console.log('=== Aufnehmen');
  await start();
  // Alle halbe Sekunde eine andere Ansicht: x nennt die Zeit seit dem Beginn
  await B.evaluate(async () => {
    const c = await import('/js/core.js');
    const t0 = performance.now();
    await new Promise((done) => {
      const timer = setInterval(() => {
        const t = performance.now() - t0;
        c.app.view = { ...c.app.view, x: -t };
        c.applyView();
        if (t > 9000) done(clearInterval(timer));
      }, 250);
    });
  });
  await click(B, '#rec-bar button', 'Beenden');
  await allOff('Kamera und Mikrofon sind aus');
  await until(B, 'gespeichert und in der Liste', () => /mit Ton.*mit Kamerabild/.test(document.querySelector('.rec-item')?.textContent || '') && !document.getElementById('rec-bar'));
  const rec = (await api(B, 'GET', `${url}/recordings`)).body.recordings[0];
  ok(rec.hasCamera && rec.hasAudio && rec.canCut && rec.durationMs > 9000, 'Angaben zur Aufnahme', rec);

  console.log('=== Abspielen');
  await open(C, '?transport=poll');
  await panel(C);
  ok(!(await C.$('[data-cut]')), 'Ansehende können nicht kürzen');
  await click(C, '.rec-item button[title="Abspielen"]');
  const state = () => C.evaluate(async () => {
    const v = document.querySelector('#play-camera video');
    return { at: v.currentTime * 1000, bar: Number(document.querySelector('#play-bar input[type=range]').value), wide: v.videoWidth, paused: v.paused, rate: v.playbackRate, duration: v.duration * 1000 };
  });
  await until(C, 'Kamerabild läuft', () => {
    const v = document.querySelector('#play-camera video');
    return v?.videoWidth > 0 && v.currentTime > 1;
  });
  let s = await state();
  ok(Math.abs(s.at - s.bar) < 250 && Math.abs(s.duration - rec.durationMs) < 5, 'Ansicht und Bild laufen im selben Takt, die Dauer steht in der Datei', s);
  const seek = async (ms) => {
    await C.evaluate((ms) => {
      const r = document.querySelector('#play-bar input[type=range]');
      r.value = ms;
      r.dispatchEvent(new Event('input', { bubbles: true }));
    }, ms);
    await until(C, `Sprung zu ${ms}`, (ms) => {
      const v = document.querySelector('#play-camera video');
      return !v.seeking && v.readyState >= 2 && v.currentTime * 1000 >= ms - 50;
    }, ms);
  };
  await seek(5000);
  s = await state();
  ok(s.at < 7500 && Math.abs(s.at - s.bar) < 250, 'nach dem Springen im Takt', s);
  await C.select('.play-speed', '2');
  await seek(2000);
  const t0 = Date.now(), a = await state();
  await wait(1500);
  s = await state();
  const real = Date.now() - t0;
  ok(s.rate === 2 && s.at - a.at > real * 1.3 && Math.abs(s.at - s.bar) < 350, 'doppelte Geschwindigkeit, weiter im Takt', [a, s, real]);
  // Ansicht der Aufnahme an derselben Stelle: Links steht, wie viel Zeit vergangen war
  await C.select('.play-speed', '1');
  await click(C, '#play-bar button[title="Pause"]');
  await seek(6000);
  const track = (await api(C, 'GET', `${url}/recordings/${rec.id}`)).body.track, view = track.filter((e) => e.k === 'v' && e.t <= 6000).at(-1);
  await until(C, 'angehalten zeigt sie die richtige Ansicht', async (x) => Math.abs((await import('/js/core.js')).visibleRect().x + (await import('/js/core.js')).visibleRect().w / 2 - x) < 5, view.x + view.w / 2);
  // Verschieben und Ausblenden
  const box = () => C.evaluate(() => (({ left, top, width }) => ({ left, top, width }))(document.getElementById('play-camera').getBoundingClientRect()));
  const p0 = await box();
  await C.mouse.move(p0.left + 60, p0.top + 60);
  await C.mouse.down();
  await C.mouse.move(p0.left - 100, p0.top - 40, { steps: 5 });
  await C.mouse.up();
  const p1 = await box();
  ok(Math.abs(p0.left - 160 - p1.left) < 3 && Math.abs(p0.top - 100 - p1.top) < 3, 'mit der Maus verschoben', [p0, p1]);
  await C.keyboard.press('ArrowRight');
  ok(Math.abs((await box()).left - p1.left - 20) < 2, 'mit der Tastatur verschoben');
  await click(C, '.camera-hide');
  ok(await C.evaluate(() => document.getElementById('play-camera').offsetWidth === 0 && document.querySelector('[data-camera]').getAttribute('aria-pressed') === 'false'), 'ausgeblendet');
  await click(C, '#play-bar button[title="Abspielen"]');
  const hid = await state();
  await until(C, 'Ton und Ansicht laufen ausgeblendet weiter', (at) => document.querySelector('#play-camera video').currentTime * 1000 > at + 300, hid.at);
  await click(C, '[data-camera]');
  ok((await box()).width > 100, 'wieder eingeblendet');
  await seek(1000);
  await click(C, '#play-bar button[title="Pause"]');

  console.log('=== Kürzen');
  await B.bringToFront();
  await panel(B);
  await click(B, '[data-cut]');
  await B.waitForSelector('#cut-go');
  await until(B, 'Leiste mit Kamerabild', () => document.querySelector('#play-camera video')?.readyState >= 2);
  ok(await B.evaluate(() => document.getElementById('cut-go').disabled), 'ohne Auswahl nichts zu kürzen');
  await click(B, '#play-bar button[title="Pause"]');
  const mark = async (ms, sel) => {
    await B.evaluate((ms, sel) => {
      const r = document.querySelector('#play-bar input[type=range]');
      r.value = ms;
      r.dispatchEvent(new Event('input', { bubbles: true }));
      document.querySelector(sel).click();
    }, ms, sel);
  };
  await mark(3000, '#cut-from');
  await mark(7000, '#cut-to');
  ok(await B.evaluate(() => /0:03,0 bis 0:07,0/.test(document.querySelector('.cut-tools').textContent)), 'gewählter Teil steht da', await B.evaluate(() => document.querySelector('.cut-tools').textContent));
  await click(B, '#cut-go');
  await until(B, 'Rückfrage sagt, dass es endgültig ist', () => /niemand mehr abspielen.*Rückgängig machen lässt sich das nicht/.test(document.querySelector('.modal')?.textContent || ''));
  await click(B, '.modal .btn.danger');
  await until(B, 'gekürzt', () => /gekürzt/.test(document.querySelector('.rec-item')?.textContent || ''));
  const now = (await api(B, 'GET', `${url}/recordings`)).body.recordings[0], cut = (await api(B, 'GET', `${url}/recordings/${rec.id}`)).body.track;
  ok(now.durationMs === 4000 && now.shortened, 'neue Dauer', now);
  const inside = track.filter((e) => e.t > 3000 && e.t <= 7000);
  ok(cut.every((e) => e.t <= 4000) && cut.filter((e) => e.t > 0).length === inside.length && cut.filter((e) => e.k === 'v').length < track.filter((e) => e.k === 'v').length, 'Ansicht nur noch aus dem gewählten Teil', [cut.length, inside.length, track.length]);
  await C.bringToFront();
  await until(C, 'laufende Wiedergabe anderer endet mit Hinweis', () => !document.getElementById('play-bar') && !document.getElementById('play-camera') && /wurde gekürzt/.test(document.getElementById('toast')?.textContent || ''));

  await click(C, '.rec-item button[title="Abspielen"]');
  await until(C, 'gekürzte Aufnahme läuft', () => {
    const v = document.querySelector('#play-camera video');
    return v?.videoWidth > 0 && v.currentTime > 0.5 && v.currentTime < 4.1;
  });
  s = await state();
  ok(Math.abs(s.duration - 4000) < 5 && Math.abs(s.at - s.bar) < 250, 'mit der neuen Dauer und im Takt', s);
  await seek(3000);
  await until(C, 'läuft bis zum Ende', () => document.querySelector('#play-camera video').currentTime > 3.7 && !!document.querySelector('#play-bar button[title="Abspielen"]'));
  await C.keyboard.press('Escape');
  await until(C, 'geschlossen', () => !document.getElementById('play-bar') && !document.getElementById('play-camera'));

  console.log('=== Speichern scheitert');
  await B.bringToFront();
  await B.keyboard.press('Escape');
  const count = async () => (await api(B, 'GET', `${url}/recordings`)).body.recordings.length, bar = (re) => new RegExp(re).test(document.getElementById('rec-bar')?.textContent || '');
  // Der nächste Aufruf zum Speichern bekommt eine andere Antwort; mode 'verloren' sendet wirklich und verliert nur die Antwort
  const next = (mode) => B.evaluate((mode) => {
    const real = window.realFetch ||= window.fetch.bind(window);
    window.fetch = async (u, o) => {
      if (o?.method !== 'POST' || !/\/recordings(\/camera)?$/.test(String(u))) return real(u, o);
      window.fetch = real;
      if (mode === 'verloren') {
        await real(u, o);
        throw new TypeError('Failed to fetch');
      }
      return new Response(mode === 401 ? '{"error":"Nicht angemeldet"}' : '<html>', { status: mode });
    };
  }, mode);
  const record = async (withCamera) => {
    if (withCamera) await start();
    else {
      await dialog();
      await click(B, '#rec-start');
      await until(B, 'Aufnahme ohne Kamera läuft', () => !!document.querySelector('#rec-bar .rec-mic'));
    }
    await wait(1900);
    await click(B, '#rec-bar button', 'Beenden');
  };
  const n0 = await count();
  await next('verloren');
  await record(true);
  await until(B, 'verlorene Antwort: Leiste fragt', bar, 'Speichern fehlgeschlagen');
  ok(await count() === n0 + 1, 'der Server hat sie schon gespeichert');
  await click(B, '#rec-bar button', 'Erneut versuchen');
  await until(B, 'Leiste weg', () => !document.getElementById('rec-bar'));
  ok(await count() === n0 + 1, 'noch einmal gesendet, trotzdem nur eine Aufnahme', await count());

  await next(413);
  await record(true);
  await until(B, 'zu groß für den Webserver davor: verständliche Meldung', bar, 'größer, als der Webserver');
  await B.evaluate(() => {
    const real = URL.createObjectURL.bind(URL);
    URL.createObjectURL = (x) => real(window.saved = x);
    Object.getPrototypeOf(document.createElement('a')).click = function () {
      window.savedAs = this.download;
    };
  });
  await click(B, '#rec-bar button', 'Als Datei herunterladen');
  ok(await B.evaluate(() => window.saved?.size > 1000 && /\.webm$/.test(window.savedAs)), 'Aufnahme als Datei', await B.evaluate(() => [window.saved?.size, window.savedAs]));
  await next(408);
  await click(B, '#rec-bar button', 'Erneut versuchen');
  await until(B, 'zu langsam: Meldung nennt den Ausweg', bar, 'zu langsam.*Als Datei herunterladen.*Erneut versuchen');
  await click(B, '#rec-bar button', 'Erneut versuchen');
  await until(B, 'danach gespeichert', () => !document.getElementById('rec-bar'));

  await next(401);
  await record(false);
  await until(B, 'abgemeldet: Aufnahme ohne Kamera wartet auf der Seite', bar, 'nicht mehr angemeldet');
  await B.evaluate(async () => {
    const real = window.fetch;
    window.fetch = async () => new Response('{}', { status: 401 });
    await (await import('/js/util.js')).api('/api/boards').catch(() => {});
    window.fetch = real;
  });
  await wait(500);
  ok(B.url().includes('/board/') && await B.evaluate(() => !!document.getElementById('rec-bar')), 'auch andere Abrufe leiten jetzt nicht zur Anmeldung um', B.url());
  await click(B, '#rec-bar button', 'Erneut versuchen');
  await until(B, 'nach dem Anmelden gespeichert', () => !document.getElementById('rec-bar'));
  const newest = (await api(B, 'GET', `${url}/recordings`)).body.recordings[0];
  ok(newest.hasAudio && !newest.hasCamera && newest.canCut && await count() === n0 + 3, 'mit Ton und kürzbar', newest);

  await B.evaluate(() => {
    const real = window.MediaRecorder;
    window.MediaRecorder = class extends real {
      set ondataavailable(f) { /* liefert nichts */ }
    };
  });
  await record(false);
  await until(B, 'kein Ton geliefert: Rückfrage statt stillem Speichern', bar, 'keinen Ton geliefert');
  await click(B, '#rec-bar button', 'Verwerfen');
  await click(B, '.modal button', 'Verwerfen');
  await until(B, 'verworfen', () => !document.getElementById('rec-bar'));
  ok(await count() === n0 + 3, 'nichts gespeichert');

  ok((await collab({ recordingCamera: false })).status === 200, 'Kamera wieder abgeschaltet');
  ok(!errs.length, 'keine Seitenfehler', errs);
  await b.close();
  process.exit(f ? 1 : 0);
})().catch((e) => {
  console.error('ABBRUCH', e);
  process.exit(1);
});
