// Kamerabild in Rundgängen: Kamera öffnen und sicher wieder ausschalten, mit dem Ton zusammen aufnehmen, verschiebbares Bild beim Abspielen.
// Ton und Bild stecken in einer Datei, damit sie auch nach Springen und bei anderer Geschwindigkeit zusammenpassen. Der Server verpackt und schneidet
// sie (lib/webm.js) und nimmt nur VP8 und Opus an.
import { T } from './i18n.js';
import { h, ICONS, personHeader } from './util.js';
import { app } from './core.js';

const mime = (sound) => `video/webm;codecs=${sound ? 'vp8,opus' : 'vp8'}`;
/** Erlaubt die Administration Kamerabilder, und kann dieser Browser sie aufnehmen? */
export const canFilm = () => app.features?.recordingCameraMb > 0 && !!window.MediaRecorder && !!navigator.mediaDevices?.getUserMedia && MediaRecorder.isTypeSupported(mime(true)) && MediaRecorder.isTypeSupported(mime(false));

/** Fragt nach der Kamera. Liefert den Stream; wer ihn hat, muss ihn mit release beenden */
export const openCamera = () => navigator.mediaDevices.getUserMedia({ audio: false, video: { width: { ideal: 480, max: 1280 }, height: { ideal: 360, max: 1280 }, frameRate: { ideal: 20, max: 30 }, facingMode: 'user' } });
export const release = (...streams) => streams.forEach((s) => s?.getTracks().forEach((t) => t.stop()));

/**
 * Nimmt Kamera und Mikrofon (oder null) in eine Datei auf. onEnd: Kamera getrennt, Freigabe entzogen, Fehler oder zu groß. stop() liefert den Blob oder null
 * und schaltet beides aus, auch im Fehlerfall.
 */
export function film(camera, mic, onEnd) {
  const chunks = [], most = app.features.recordingCameraMb * 1024 * 1024 * 0.95;
  const stream = new MediaStream([...camera.getVideoTracks(), ...(mic?.getAudioTracks() || [])]);
  let size = 0, recorder;
  try {
    // Häufige vollständige Bilder: Nur dort kann ein gekürzter Rundgang mit dem Kamerabild beginnen
    recorder = new MediaRecorder(stream, { mimeType: mime(!!mic), videoBitsPerSecond: 300000, audioBitsPerSecond: 32000, videoKeyFrameIntervalDuration: 2000 });
    recorder.ondataavailable = (e) => {
      if (!e.data.size) return;
      chunks.push(e.data);
      size += e.data.size;
      if (size > most) onEnd('big');
    };
    recorder.onerror = () => onEnd('error');
    for (const t of camera.getVideoTracks()) t.addEventListener('ended', () => onEnd('ended'));
    recorder.start(1000);
  } catch (e) {
    release(camera, mic);
    throw e;
  }
  return { stop: async () => {
    try {
      if (recorder.state !== 'inactive') await new Promise((done) => {
        recorder.onstop = done;
        recorder.stop();
        release(camera, mic); // sofort, nicht erst nach dem letzten Paket
      });
    } finally {
      release(camera, mic);
    }
    return chunks.length ? new Blob(chunks, { type: 'video/webm' }) : null;
  } };
}

/**
 * Speichert eine Aufnahme; film: Kamerabild oder null. Angaben und Kamerabild gehen in einer Anfrage, Aufbau siehe unpack in lib/recordings.js.
 * Eigener Abruf statt api(): Ist die Sitzung abgelaufen, darf die Seite nicht zur Anmeldung wechseln, die Aufnahme wäre verloren.
 */
export async function sendRecording(info, film) {
  let body = JSON.stringify(info), type = 'application/json';
  if (film) {
    const head = new TextEncoder().encode(body), size = new Uint8Array(4);
    new DataView(size.buffer).setUint32(0, head.length);
    body = new Blob([size, head, film]);
    type = 'application/octet-stream';
  }
  let since = Date.now();
  const slow = () => new Error(T('Die Verbindung ist zu langsam oder wurde unterbrochen. Versuche es mit einer besseren noch einmal oder sichere die Aufnahme mit „Als Datei herunterladen“.'));
  let r;
  try {
    // Gerade kein Platz frei (kurze Wartezeit in der Antwort): von selbst noch einmal. Doppelt entsteht nichts, die Aufnahme trägt eine Kennung (key).
    for (let tries = 0; ; tries++) {
      since = Date.now();
      r = await fetch(`/api/boards/${encodeURIComponent(app.boardId)}/recordings${film ? '/camera' : ''}`, { method: 'POST', credentials: 'same-origin', body, headers: { 'X-Vibeboard': '1', ...personHeader(), 'Content-Type': type } });
      const pause = Number(r.headers.get('Retry-After'));
      if (r.status !== 429 || !(pause > 0 && pause <= 10) || tries >= 5) break;
      await new Promise((next) => setTimeout(next, pause * 1000 * (1 + Math.random())));
    }
  } catch {
    // Das Mindesttempo prüft der Server nach 20 Sekunden; bricht er dann ab, kommt seine Antwort nicht immer an
    if (film && Date.now() - since > 20000) throw slow();
    throw new Error(T('Keine Verbindung zum Server. Bitte versuche es gleich noch einmal.'));
  }
  const out = await r.json().catch(() => null);
  if (r.ok) return;
  if (r.status === 401) throw new Error(T('Du bist nicht mehr angemeldet. Melde dich in einem neuen Tab an und versuche es dann hier noch einmal.'));
  if (film && r.status === 408) throw slow();
  if (out?.error) throw new Error(out.error);
  // Antwort eines Proxys vor dem Server
  if (r.status === 413) throw new Error(T`Die Aufnahme ist mit ${Math.ceil((film?.size || body.length) / 1048576)} MB größer, als der Webserver vor vibeboard erlaubt. Bitte gib deiner Administration Bescheid.`);
  throw new Error(T`Der Server hat nicht richtig geantwortet (${r.status}). Bitte versuche es gleich noch einmal.`);
}

/** Bild einer laufenden Kamera, stumm */
export const liveView = (stream, label) => {
  const v = h('video', { muted: true, autoplay: true, playsinline: true, 'aria-label': label });
  v.muted = true;
  v.srcObject = stream;
  v.play().catch(() => {});
  return v;
};

let place = null; // zuletzt gewählte Stelle, gilt bis zum Neuladen

/** Kleines Fenster mit einem Video, verschiebbar mit Zeiger und Pfeiltasten. Liefert { el, close } */
export function cameraWindow(video, id, extra = null) {
  const grip = h('button', { type: 'button', class: 'camera-grip', title: T('Kamerabild verschieben, auch mit den Pfeiltasten'), 'aria-label': T('Kamerabild verschieben, auch mit den Pfeiltasten') });
  const el = h('div', { id, class: 'camera-window panel' }, video, grip, extra);
  const put = (x, y) => {
    const w = el.offsetWidth, hh = el.offsetHeight;
    place = { x: Math.max(8, Math.min(innerWidth - w - 8, x)), y: Math.max(8, Math.min(innerHeight - hh - 8, y)) };
    Object.assign(el.style, { left: `${place.x}px`, top: `${place.y}px`, right: 'auto', bottom: 'auto' });
  };
  const at = () => el.getBoundingClientRect();
  grip.addEventListener('pointerdown', (e) => {
    if (e.button) return;
    e.preventDefault();
    grip.focus();
    grip.setPointerCapture(e.pointerId);
    const r = at(), dx = e.clientX - r.left, dy = e.clientY - r.top;
    const move = (m) => put(m.clientX - dx, m.clientY - dy);
    const end = () => {
      grip.removeEventListener('pointermove', move);
      grip.removeEventListener('lostpointercapture', end);
    };
    grip.addEventListener('pointermove', move);
    grip.addEventListener('lostpointercapture', end);
  });
  grip.addEventListener('keydown', (e) => {
    const [x, y] = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[e.key] || [];
    if (x === undefined) return;
    e.preventDefault();
    e.stopPropagation();
    const r = at(), step = e.shiftKey ? 60 : 20;
    put(r.left + x * step, r.top + y * step);
  });
  const again = () => place && !el.classList.contains('hidden') && put(place.x, place.y);
  addEventListener('resize', again);
  document.body.append(el);
  again();
  return { el, again, close: () => {
    removeEventListener('resize', again);
    video.srcObject = null;
    el.remove();
  } };
}

/** Wahl der Kamera vor dem Start, mit Vorschau. take() übergibt den Stream, close() schaltet eine nicht übernommene Kamera aus */
export function cameraChoice(onChange) {
  const box = h('input', { type: 'checkbox', id: 'rec-camera' }), preview = h('div', { class: 'camera-preview hidden' }), status = h('p', { class: 'form-error hidden', role: 'alert' });
  let stream = null, open = true, turn = 0;
  const off = () => {
    turn++;
    release(stream);
    stream = null;
    preview.replaceChildren();
    preview.classList.add('hidden');
  };
  box.onchange = async () => {
    off();
    status.classList.add('hidden');
    if (!box.checked) return onChange(false);
    const mine = turn;
    onChange(true); // Bis die Kamera läuft, kann die Aufnahme nicht beginnen
    try {
      const got = await openCamera();
      // Während der Nachfrage des Browsers geschlossen oder abgewählt: sofort wieder aus
      if (!open || mine !== turn) return release(got);
      stream = got;
      for (const t of got.getVideoTracks()) t.addEventListener('ended', () => {
        if (stream !== got) return;
        off();
        box.checked = false;
        onChange(false);
      });
      preview.append(liveView(got, T('Vorschau deiner Kamera')), h('span', { class: 'muted small' }, T('Vorschau. Aufgenommen wird erst nach „Aufnahme starten“.')));
      preview.classList.remove('hidden');
    } catch {
      if (!open || mine !== turn) return;
      box.checked = false;
      status.textContent = T('Kein Zugriff auf die Kamera. Bitte erlaube ihn im Browser oder nimm ohne Kamerabild auf.');
      status.classList.remove('hidden');
    }
    onChange(false);
  };
  return {
    el: h('div', { class: 'camera-choice' }, h('label', { class: 'check' }, box, T('Mein Kamerabild mit aufnehmen')), preview, status,
      h('p', { class: 'muted small' }, T('Dein Bild und was hinter dir zu sehen ist, sind personenbezogene Daten. Sie werden mit der Aufzeichnung gespeichert, und alle mit Zugriff auf das Board können sie abspielen, auch Gäste. Nimm andere nur mit ihrem Einverständnis auf.'))),
    take: () => {
      const s = stream;
      stream = null;
      return s;
    },
    close: () => {
      open = false;
      off();
    },
  };
}

export const cameraIcon = () => h('span', { class: 'rec-mic', html: ICONS.video, title: T('Mit Kamerabild') });
