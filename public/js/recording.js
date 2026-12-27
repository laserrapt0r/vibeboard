// Geführte Aufzeichnungen: Ansicht, Mauszeiger und Laserpointer als Zeitspur aufnehmen, optional mit Ton und Kamerabild,
// später abspielen – das Board bleibt dabei bedienbar – und kürzen
import { T, LOCALE } from './i18n.js';
import { h, api, ICONS, toast, modal, relTime, confirmDialog, throttle, idleHooks, loadPref, savePref } from './util.js';
import { app, $, stage, toWorld, toScreen, visibleRect, viewFor, applyView } from './core.js';
import { currentSidePanel, renderSidePanel, showSidePanel } from './ui.js';
import { addLaser } from './collab.js';
import { clock as fmt, pickMime, recordMic, openMic } from './voice.js';
import { download, safeName } from './exporter.js';
import { canFilm, cameraChoice, cameraIcon, cameraWindow, film, liveView, release, sendRecording } from './recording-camera.js';

const enabled = () => app.features && app.features.recordings !== false;
const canRecord = () => enabled() && app.canComment && !app.contributor;

/* ================================================================== */
/* Aufnehmen                                                           */
/* ================================================================== */

let rec = null;

function openRecordDialog() {
  if (rec) return;
  // Zwei Leisten lägen übereinander, und die erste fertige nähme der anderen den Schutz vor dem Schließen
  if (unsavedRecording) return toast(T('Die vorige Aufnahme ist noch nicht gespeichert. Speichere oder verwirf sie zuerst.'), 5000);
  if (app.sync.incognito) return toast(T('Im Inkognito-Modus geht das nicht: Es würde zeigen, von wem es stammt.'), 4000);
  const title = h('input', { type: 'text', maxlength: 120, placeholder: T('z. B. Rundgang durch die Architektur'), value: '' });
  const mic = h('input', { type: 'checkbox', checked: !!pickMime(), disabled: !pickMime() });
  const max = (app.features && app.features.recordingMaxMinutes) || 10;
  const go = h('button', { type: 'submit', class: 'btn primary', id: 'rec-start' }, h('span', { html: ICONS.record }), T('Aufnahme starten'));
  const camera = canFilm() ? cameraChoice((busy) => (go.disabled = busy)) : null;
  const form = h('form', { class: 'form', onsubmit: (e) => {
    e.preventDefault();
    if (go.disabled) return;
    const stream = camera?.take() || null;
    m.close();
    start(title.value.trim() || T('Rundgang'), mic.checked, stream);
  } },
  h('p', { class: 'muted' }, T`Aufgezeichnet werden deine Ansicht, dein Mauszeiger und der Laserpointer – höchstens ${max} Minuten. Andere können den Rundgang später abspielen und dabei selbst im Board navigieren.`),
  h('label', {}, T('Titel'), title),
  h('label', { class: 'check' }, mic, T('Mit Ton aufnehmen (Mikrofon)')),
  h('p', { class: 'muted small' }, T('Mit Ton wird deine Stimme zusammen mit der Aufzeichnung gespeichert, bis du oder die Besitzerin bzw. der Besitzer des Boards sie löschen. Alle mit Zugriff auf das Board können sie abspielen.')),
  camera?.el,
  h('div', { class: 'form-actions' }, h('button', { type: 'button', class: 'btn', onclick: () => m.close() }, T('Abbrechen')), go));
  const m = modal(T('Rundgang aufzeichnen'), form, { onClose: () => camera?.close() });
  setTimeout(() => title.focus(), 0);
}

// Eine laufende oder fertige, noch nicht gespeicherte Aufnahme
let unsavedRecording = false;
addEventListener('beforeunload', (e) => app.recordingWaits() && e.preventDefault());
// Kamera und Mikrofon gehen mit der Seite aus, auch wenn der Browser sie im Speicher behält, und beim Sperren wegen Untätigkeit
addEventListener('pagehide', () => rec?.devices && release(...rec.devices));
app.recordingWaits = () => unsavedRecording || !!rec;
idleHooks.unsaved.push(app.recordingWaits);
idleHooks.pause.push(() => rec && (rec.halt ? rec.halt('idle') : release(...rec.devices)));

// Leiste, solange eine fertige Aufnahme auf eine Entscheidung wartet. action: Knopf zum Speichern, null: keiner. media: Bild oder Ton zum Herunterladen.
// Liefert false, wenn sie verworfen wird
function pending(text, action, { ready = null, media = null } = {}) {
  return new Promise((resolve) => {
    let asking = false, late = false; // late: ready kam, während die Rückfrage offen war; dann entscheidet deren Antwort
    const done = (keep) => {
      off?.();
      wait.remove();
      resolve(keep);
    };
    const wait = h('div', { id: 'rec-bar', class: 'panel', role: 'status' }, h('span', {}, text),
      action ? h('button', { class: 'btn small primary', onclick: () => done(true) }, action) : null,
      h('button', { class: 'btn small', onclick: async () => {
        asking = true;
        const drop = await confirmDialog(T('Aufnahme verwerfen'), T('Die bisherige Aufnahme wird nicht gespeichert.'), T('Verwerfen'), true);
        asking = false;
        if (drop || late) done(!drop);
      } }, T('Verwerfen')));
    if (media) wait.lastChild.before(h('button', { class: 'btn small', onclick: () => download(media.name, media.blob) }, T('Als Datei herunterladen')));
    document.body.append(wait);
    const off = ready?.(() => (asking ? (late = true) : done(true)));
  });
}
const afterIncognito = () => pending(T('Die Aufnahme wird gespeichert, sobald der Inkognito-Modus endet.'), null, { ready: (go) => {
  const ended = () => !app.sync.incognito && go();
  app.on('incognito', ended);
  app.on('loaded', ended); // Ende während einer Unterbrechung
  return () => {
    app.off('incognito', ended);
    app.off('loaded', ended);
  };
} });
const WHY = {
  ended: T('Die Kamera wurde getrennt oder ihre Freigabe beendet. Die Aufnahme ist angehalten.'),
  error: T('Der Browser konnte nicht weiter aufnehmen. Die Aufnahme ist angehalten.'),
  big: T('Die Aufnahme hat die größte erlaubte Größe erreicht und ist angehalten.'),
  idle: T('Die Aufnahme wurde angehalten. Kamera und Mikrofon sind aus.'),
};

async function start(title, withMic, camera = null) {
  // Belegt schon während der Mikrofon-Abfrage: Ein zweiter Start ergäbe zwei Aufnahmen nebeneinander
  if (app.recordingWaits()) return release(camera);
  rec = { starting: true, devices: [camera] };
  let mic = null, sound = null, ended = null;
  if (withMic && pickMime()) {
    try {
      if (camera) sound = await openMic();
      else mic = await recordMic();
    } catch {
      toast(T('Kein Zugriff auf das Mikrofon – es wird ohne Ton aufgezeichnet'), 5000);
    }
  }
  if (camera) {
    rec.devices.push(sound);
    try {
      if (camera.getVideoTracks().some((x) => x.readyState === 'ended')) throw new Error();
      mic = film(camera, sound, (why) => (rec?.halt ? rec.halt(why) : (ended = why)));
    } catch {
      release(camera, sound);
      rec = null;
      return toast(T('Die Kamera lässt sich nicht aufnehmen. Bitte versuche es noch einmal oder nimm ohne Kamerabild auf.'), 6000);
    }
  }
  const t0 = performance.now();
  const max = ((app.features && app.features.recordingMaxMinutes) || 10) * 60000;
  const track = [];
  const t = () => Math.round(performance.now() - t0);
  const pushView = () => {
    const r = visibleRect();
    track.push({ t: t(), k: 'v', x: r.x, y: r.y, w: r.w, h: r.h });
  };
  pushView();
  const onView = throttle(pushView, 80);
  const onMove = throttle((e) => {
    const w = toWorld(e.clientX, e.clientY);
    track.push({ t: t(), k: 'c', x: Math.round(w.x), y: Math.round(w.y) });
  }, 40);
  const onLeave = () => track.push({ t: t(), k: 'h' });
  const onLaser = (p) => track.push({ t: t(), k: 'l', x: Math.round(p.x), y: Math.round(p.y) });
  app.on('view', onView);
  app.on('laser', onLaser);
  stage.addEventListener('pointermove', onMove);
  stage.addEventListener('pointerleave', onLeave);
  let asked = null; // offene Rückfrage zum Verwerfen: Endet die Aufnahme solange von selbst, entscheidet die Antwort
  const bar = h('div', { id: 'rec-bar', class: 'panel' },
    h('span', { class: 'rec-dot' }), h('b', {}, T('Aufnahme')), h('span', { class: 'rec-time' }, '0:00'), h('span', { class: 'muted small' }, `/ ${fmt(max)}`),
    mic && (!camera || sound) ? h('span', { class: 'rec-mic', html: ICONS.mic, title: T('Mit Ton') }) : null,
    camera ? h('span', { class: 'rec-camera-on' }, cameraIcon(), T('Kamera an')) : null,
    h('button', { class: 'btn small primary', onclick: () => stop(true) }, T('Beenden & speichern')),
    h('button', { class: 'btn small', onclick: async () => {
      asked = confirmDialog(T('Aufnahme verwerfen'), T('Die bisherige Aufnahme wird nicht gespeichert.'), T('Verwerfen'), true);
      if (await asked) stop(false);
      asked = null;
    } }, T('Verwerfen')));
  document.body.append(bar);
  const view = camera ? cameraWindow(liveView(camera, T('Dein Kamerabild wird aufgenommen')), 'rec-view') : null;
  const tick = setInterval(() => {
    bar.querySelector('.rec-time').textContent = fmt(t());
    if (t() >= max) stop(true);
  }, 250);
  rec = { title, track, t, devices: [camera, sound], halt: (why) => stop(true, why) };
  if (ended) stop(true, ended);

  // why: Die Aufnahme endete nicht auf Wunsch. Gespeichert, und damit für alle abspielbar, wird sie dann erst nach einem Klick
  async function stop(save, why = null) {
    if (!rec) return;
    const duration = Math.min(t(), max), question = asked;
    rec = null;
    clearInterval(tick);
    bar.remove();
    view?.close();
    stage.removeEventListener('pointermove', onMove);
    stage.removeEventListener('pointerleave', onLeave);
    app.off('view', onView);
    app.off('laser', onLaser);
    if (save) unsavedRecording = true;
    try {
      const blob = mic ? await mic.stop().catch(() => null) : null;
      if (!save || (await question)) return toast(T('Aufnahme verworfen'));
      if (duration < 1500) return toast(T('Die Aufnahme war zu kurz und wurde nicht gespeichert'));
      // Kennung: Kommt nur die Antwort nicht an, legt „Erneut versuchen“ keine zweite Aufnahme an
      const info = { title, durationMs: duration, track, key: Array.from(crypto.getRandomValues(new Uint8Array(16)), (x) => x.toString(16).padStart(2, '0')).join('') };
      if (mic && !blob && !(await pending(camera ? T('Der Browser hat weder Bild noch Ton geliefert. Du kannst den Rundgang ohne beides speichern.') : T('Der Browser hat keinen Ton geliefert. Du kannst den Rundgang ohne Ton speichern.'), T('Trotzdem speichern')))) return toast(T('Aufnahme verworfen'));
      if (await keep(info, blob, !!camera, why)) {
        toast(T('Rundgang gespeichert – alle mit Zugriff können ihn unter „Aufzeichnungen“ abspielen'), 5000);
        list = null;
        showSidePanel('recordings');
      } else toast(T('Aufnahme verworfen'));
    } finally {
      unsavedRecording = false;
    }
  }
}

// Speichern, bis es gelingt oder die Person die Aufnahme verwirft
async function keep(info, blob, filmed, why) {
  const media = blob && { blob, name: `${safeName(info.title)}.${/ogg|mp4/.exec(blob.type)?.[0] || 'webm'}` };
  if (blob && !filmed) info.audio = await new Promise((res, rej) => {
    const fr = new FileReader();
    fr.onload = () => res(fr.result);
    fr.onerror = () => rej(fr.error);
    fr.readAsDataURL(blob);
  });
  if (why && !(await pending(WHY[why], T('Speichern')))) return false;
  for (;;) {
    // Vor dem Inkognito-Modus begonnen: Die Aufnahme trägt einen Namen und wartet darum auf sein Ende
    while (app.sync.incognito) if (!(await afterIncognito())) return false;
    const busy = h('div', { id: 'rec-bar', class: 'panel', role: 'status' }, h('span', { class: 'spinner sm', 'aria-hidden': 'true' }), h('span', {}, T('Die Aufnahme wird gespeichert …')));
    document.body.append(busy);
    let failed = null;
    try {
      await sendRecording(info, filmed ? blob : null);
      return true;
    } catch (e) {
      failed = e;
    } finally {
      busy.remove();
    }
    if (app.sync.incognito) continue;
    if (!(await pending(T('Speichern fehlgeschlagen: ') + failed.message, T('Erneut versuchen'), { media }))) return false;
  }
}

/* ================================================================== */
/* Liste                                                               */
/* ================================================================== */

let list = null;
let listError = ''; // Grund, warum die Liste fehlt; steht einmal im Panel, danach lädt es wieder

async function loadList() {
  listError = '';
  try {
    list = (await api(`/api/boards/${app.boardId}/recordings`)).recordings;
    return true;
  } catch (e) {
    list = null;
    listError = e.message;
    return false;
  }
}

async function renderPanel(side, close) {
  side.append(h('div', { class: 'side-head' }, h('h3', {}, T('Aufzeichnungen')), h('span', { class: 'spacer' }), close));
  if (canRecord()) side.append(h('div', { class: 'side-actions' }, h('button', { class: 'btn small primary', onclick: openRecordDialog }, h('span', { html: ICONS.record }), T('Rundgang aufzeichnen'))));
  if (!list && listError) {
    side.append(h('p', { class: 'muted pad', role: 'alert' }, listError), h('div', { class: 'side-actions' }, h('button', { class: 'btn small', onclick: () => renderSidePanel() }, T('Erneut versuchen'))));
    listError = '';
    return;
  }
  if (!list) {
    await loadList();
    if (currentSidePanel() === 'recordings') renderSidePanel();
    return;
  }
  if (!list.length) {
    side.append(h('p', { class: 'muted pad' }, T('Noch keine Aufzeichnungen. Ein Rundgang erklärt das Board ohne Termin: Ansicht, Zeiger und Laserpointer werden aufgenommen – auf Wunsch mit deiner Stimme.')));
    return;
  }
  for (const r of list) {
    const mine = r.byId === String(app.user.id);
    side.append(h('div', { class: 'rec-item' },
      h('button', { class: 'icon-btn', title: T('Abspielen'), html: ICONS.play, onclick: () => play(r.id) }),
      h('div', { class: 'rec-main' }, h('b', {}, r.title), h('span', { class: 'muted small' }, `${r.by} · ${fmt(r.durationMs)}${r.hasAudio ? T(' · mit Ton') : ''}${r.hasCamera ? T(' · mit Kamerabild') : ''}${r.shortened ? T(' · gekürzt') : ''} · ${relTime(r.createdAt)}`)),
      r.canCut && r.durationMs > 1100 && !app.archived && (mine || app.role === 'owner') ? h('button', { class: 'icon-btn small', 'data-cut': r.id, title: T('Anfang und Ende kürzen'), html: ICONS.cut, onclick: () => play(r.id, true) }) : null,
      (mine && !app.archived) || app.role === 'owner' ? h('button', { class: 'icon-btn small', title: T('Löschen'), html: ICONS.trash, onclick: async () => {
        if (!(await confirmDialog(T('Aufzeichnung löschen'), T`„${r.title}“ ist danach für niemanden mehr abrufbar.`, T('Löschen'), true))) return;
        try {
          await api(`/api/boards/${app.boardId}/recordings/${r.id}`, { method: 'DELETE' });
          list = null;
          renderSidePanel();
        } catch (e) {
          toast(e.message);
        }
      } }) : null));
  }
}

app.on('renderPanel', (kind, side, close) => {
  if (kind === 'recordings') renderPanel(side, close);
});
app.on('recordingsChanged', async () => {
  list = null;
  if (player) {
    // Wird gelöscht oder gekürzt, was hier gerade läuft, endet die Wiedergabe: Das Weggeschnittene soll niemand weiter abspielen
    const mine = player;
    if (!(await loadList())) return;
    const now = list.find((r) => r.id === mine.data.id);
    if (player === mine && now?.durationMs !== mine.data.durationMs) {
      stopPlayer();
      toast(now ? T('Diese Aufzeichnung wurde gekürzt. Bitte starte sie noch einmal.') : T('Diese Aufzeichnung gibt es nicht mehr.'), 5000);
    }
  }
  if (currentSidePanel() === 'recordings') renderSidePanel();
});

/* ================================================================== */
/* Abspielen                                                           */
/* ================================================================== */

let player = null;

const RATES = [0.75, 1, 1.25, 1.5, 2];

let wanted = 0; // zuletzt gewählte Wiedergabe: Was davor noch lädt, beginnt nicht mehr
async function play(id, cutting = false) {
  const mine = ++wanted;
  stopPlayer();
  let data;
  try {
    data = await api(`/api/boards/${app.boardId}/recordings/${id}`);
  } catch (e) {
    return mine === wanted && toast(e.message);
  }
  if (mine !== wanted) return undefined;
  // Ton oder Kamerabild samt Ton geben den Takt vor, Ansicht und Zeiger folgen. Das Kamerabild lädt der Browser in Teilen nach
  let audio = null;
  if (data.hasCamera) {
    audio = h('video', { playsinline: true, preload: 'auto', disablepictureinpicture: true, 'aria-label': T`Kamerabild von ${data.by}` });
    audio.src = `/api/boards/${encodeURIComponent(app.boardId)}/recordings/${id}/audio?v=${data.durationMs}`;
  } else if (data.hasAudio) {
    try {
      const r = await fetch(`/api/boards/${app.boardId}/recordings/${id}/audio`, { credentials: 'same-origin' });
      if (!r.ok) throw new Error();
      audio = new Audio(URL.createObjectURL(await r.blob()));
    } catch {
      if (mine === wanted) toast(T('Die Tonspur konnte nicht geladen werden – Wiedergabe ohne Ton'), 4000);
    }
  }
  if (mine !== wanted) {
    if (audio?.src.startsWith('blob:')) URL.revokeObjectURL(audio.src);
    return undefined;
  }
  // Während des Ladens kann eine andere Wiedergabe begonnen haben: Es läuft immer nur eine
  stopPlayer();
  const cursor = h('div', { class: 'peer-cursor rec-cursor hidden' },
    h('span', { class: 'peer-arrow', html: '<svg width="18" height="18" viewBox="0 0 18 18"><path d="M1 1l6 15 2-6 6-2z" fill="#e8590c" stroke="#fff" stroke-width="1.2"/></svg>' }),
    h('span', { class: 'peer-name', style: { background: '#e8590c' } }, '▶ ' + data.by));
  $('#cursors').append(cursor);
  const range = h('input', { type: 'range', min: 0, max: data.durationMs, value: 0, step: 100, 'aria-label': T('Stelle in der Aufzeichnung') });
  const speed = h('select', { class: 'play-speed', title: T('Geschwindigkeit'), 'aria-label': T('Geschwindigkeit') }, RATES.map((x) => h('option', { value: x, selected: x === 1 }, `${x.toLocaleString(LOCALE)}×`)));
  const camera = data.hasCamera ? cameraWindow(audio, 'play-camera', h('button', { type: 'button', class: 'icon-btn small camera-hide', title: T('Kamerabild ausblenden'), html: ICONS.close, onclick: () => showCamera(false) })) : null;
  const cameraBtn = camera ? h('button', { class: 'btn small', 'data-camera': '' }, T('Kamerabild')) : null;
  const showCamera = (on) => {
    camera.el.classList.toggle('hidden', !on);
    cameraBtn.classList.toggle('active', on);
    cameraBtn.setAttribute('aria-pressed', String(on));
    camera.again();
    if (!on && document.activeElement === document.body) cameraBtn.focus();
  };
  const time = h('span', { class: 'rec-time' }, `0:00 / ${fmt(data.durationMs)}`);
  const pp = h('button', { class: 'icon-btn', title: T('Pause'), html: ICONS.pause });
  const followBtn = h('button', { class: 'btn small active', title: T('Der Ansicht der Aufzeichnung folgen') }, T('Ansicht folgen'));
  const bar = h('div', { id: 'play-bar', class: 'panel' }, pp, h('b', { class: 'play-title' }, data.title), range, time, speed, followBtn, cameraBtn,
    h('button', { class: 'icon-btn', title: T('Schließen'), html: ICONS.close, onclick: stopPlayer }));
  document.body.append(bar);
  player = { data, audio, camera, cursor, bar, playing: true, follow: true, base: performance.now(), offset: 0, idx: 0, lastT: 0, raf: 0, applying: false };
  const me = player;
  let rate = 1;
  const now = () => (audio && !audio.paused ? audio.currentTime * 1000 : player.playing ? player.offset + (performance.now() - player.base) * rate : player.offset);
  if (camera) {
    showCamera(loadPref('recCamera', true) !== false);
    cameraBtn.onclick = () => {
      const on = camera.el.classList.contains('hidden');
      savePref('recCamera', on);
      showCamera(on);
    };
    audio.addEventListener('error', () => {
      if (player !== me) return;
      const at = now();
      audio = me.audio = null;
      camera.close();
      cameraBtn.remove();
      Object.assign(me, { camera: null, offset: at, base: performance.now() });
      toast(data.hasAudio ? T('Kamerabild und Ton konnten nicht geladen werden – Wiedergabe ohne beides') : T('Das Kamerabild konnte nicht geladen werden – Wiedergabe ohne Bild'), 5000);
    });
  }
  speed.onchange = () => {
    player.offset = now();
    player.base = performance.now();
    rate = Number(speed.value);
    if (audio) audio.defaultPlaybackRate = audio.playbackRate = rate;
  };
  const setPlaying = (on) => {
    player.offset = now();
    player.base = performance.now();
    player.playing = on;
    // Ließ der Browser den Ton nicht zu, lief die Uhr allein weiter
    if (on && audio && Math.abs(audio.currentTime * 1000 - player.offset) > 300) audio.currentTime = player.offset / 1000;
    if (audio) on ? audio.play().catch(() => {}) : audio.pause();
    pp.innerHTML = on ? ICONS.pause : ICONS.play;
    pp.title = on ? T('Pause') : T('Abspielen');
  };
  const setFollow = (on) => {
    player.follow = on;
    followBtn.classList.toggle('active', on);
    followBtn.textContent = on ? T('Ansicht folgen') : T('Wieder folgen');
  };
  pp.onclick = () => {
    if (!player.playing && now() >= data.durationMs) seek(0);
    setPlaying(!player.playing);
  };
  followBtn.onclick = () => {
    setFollow(!player.follow);
    if (player.follow) applyState(now(), true);
  };
  const seek = (ms) => {
    player.offset = ms;
    player.base = performance.now();
    if (audio) audio.currentTime = ms / 1000;
    applyState(ms, true);
  };
  range.oninput = () => seek(Number(range.value));
  // Eigenes Verschieben oder Zoomen beendet das Folgen (wie beim Folgen einer Person)
  player.onView = () => {
    if (player && !player.applying && player.follow) setFollow(false);
  };
  app.on('view', player.onView);

  function applyState(ms, jump) {
    const tr = data.track;
    let view = null, cur = null;
    for (const e of tr) {
      if (e.t > ms) break;
      if (e.k === 'v') view = e;
      else if (e.k === 'c' || e.k === 'l') cur = e;
      else if (e.k === 'h') cur = null;
    }
    if (view && player.follow) {
      player.applying = true;
      app.view = viewFor({ x: view.x, y: view.y, w: view.w, h: view.h }, 0, 8);
      applyView(true);
      player.applying = false;
    }
    // Laserspur seit dem letzten Bild
    if (!jump) for (const e of tr) if (e.k === 'l' && e.t > player.lastT && e.t <= ms) addLaser('rec', '#e8590c', e);
    player.lastT = ms;
    cursor.classList.toggle('hidden', !cur);
    if (cur) {
      const s = toScreen(cur.x, cur.y);
      cursor.style.transform = `translate(${s.x}px, ${s.y}px)`;
    }
  }

  const loop = () => {
    if (!player) return;
    const ms = Math.min(now(), data.durationMs);
    // Endet Ton oder Bild etwas früher, läuft die Uhr von dort weiter
    if (player.playing) Object.assign(player, { offset: ms, base: performance.now() });
    applyState(ms, false);
    range.value = ms;
    time.textContent = `${fmt(ms)} / ${fmt(data.durationMs)}`;
    if (ms >= data.durationMs && player.playing && (!audio || audio.ended || audio.paused)) setPlaying(false);
    player.raf = requestAnimationFrame(loop);
  };
  setPlaying(true);
  applyState(0, true);
  player.raf = requestAnimationFrame(loop);
  if (cutting) bar.append(cutTools(data, () => Math.round(Math.min(now(), data.durationMs)), () => setPlaying(false), seek));
}

/* ================================================================== */
/* Kürzen                                                              */
/* ================================================================== */

// Zweite Zeile der Abspielleiste: Anfang und Ende an der gerade gezeigten Stelle setzen
function cutTools(data, now, pause, seek) {
  let from = 0, to = data.durationMs;
  const exact = (ms) => `${fmt(Math.floor(ms / 1000) * 1000)}${(0.1 * Math.floor((ms % 1000) / 100)).toLocaleString(LOCALE, { minimumFractionDigits: 1, maximumFractionDigits: 1 }).slice(1)}`;
  const text = h('span', { class: 'rec-time', role: 'status' });
  const go = h('button', { class: 'btn small primary', id: 'cut-go', onclick: () => run() }, h('span', { html: ICONS.cut }), T('Kürzen …'));
  const show = () => {
    text.textContent = T`Bleibt: ${exact(from)} bis ${exact(to)}`;
    go.disabled = to - from < 1000 || to - from > data.durationMs - 100;
  };
  const set = (fn) => () => {
    fn(now());
    show();
  };
  const run = async () => {
    pause();
    const mine = player;
    const sure = await confirmDialog(T('Aufzeichnung kürzen'), [T`Es bleibt nur der Teil von ${exact(from)} bis ${exact(to)}.`, T('Alles davor und danach entfernt der Server aus Ansicht, Zeiger, Ton und Kamerabild. Danach kann es niemand mehr abspielen, auch du nicht. Rückgängig machen lässt sich das nicht.'),
      data.hasCamera ? T('Am neuen Anfang kann das Kamerabild kurz stillstehen, bis das nächste vollständige Bild kommt.') : ''].filter(Boolean).join(' '), T('Kürzen'), true);
    if (!sure || player !== mine) return;
    go.disabled = true;
    try {
      stopPlayer(); // vor der Meldung des Servers, die sonst die eigene Wiedergabe beendet
      await api(`/api/boards/${app.boardId}/recordings/${data.id}/cut`, { method: 'POST', body: { from, to, durationMs: data.durationMs } });
      toast(T('Aufzeichnung gekürzt'));
    } catch (e) {
      toast(e.message, 6000);
    }
    list = null;
    if (currentSidePanel() === 'recordings') renderSidePanel();
  };
  show();
  return h('div', { class: 'cut-tools' },
    h('button', { class: 'btn small', id: 'cut-from', onclick: set((ms) => {
      from = ms;
      if (to <= from) to = data.durationMs;
    }) }, T('Anfang hier')),
    h('button', { class: 'btn small', id: 'cut-to', onclick: set((ms) => {
      to = ms;
      if (from >= to) from = 0;
    }) }, T('Ende hier')),
    text, h('button', { class: 'btn small', onclick: () => seek(from) }, T('Zum Anfang')), go);
}

function stopPlayer() {
  if (!player) return;
  cancelAnimationFrame(player.raf);
  if (player.audio) {
    player.audio.pause();
    if (player.camera) {
      const { audio } = player;
      player.audio = null;
      audio.removeAttribute('src'); // beendet das Nachladen
      audio.load();
    } else URL.revokeObjectURL(player.audio.src);
  }
  player.camera?.close();
  player.cursor.remove();
  player.bar.remove();
  app.off('view', player.onView);
  player = null;
}

app.on('key', (e) => {
  if (e.key !== 'Escape' || !player || app.editing) return;
  e.preventDefault();
  stopPlayer();
});

/* ================================================================== */
/* Schaltfläche in der Kopfzeile                                        */
/* ================================================================== */

app.on('moderateItems', (list) => {
  if (!enabled()) return;
  list.push({ key: 'recording', order: 90, label: T('Aufzeichnung'), icon: 'record', items: () => [
    { header: T('Rundgänge') },
    canRecord() ? { label: T('Neuen Rundgang aufzeichnen …'), icon: 'record', onClick: openRecordDialog } : null,
    { label: T('Aufzeichnungen ansehen'), icon: 'play', onClick: () => showSidePanel('recordings') },
  ] });
});
