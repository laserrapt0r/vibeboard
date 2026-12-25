// Mikrofon und Sprachnachrichten in Kommentaren: aufnehmen, hochladen, abspielen. Der Beitrag trägt nur Kennung und Dauer, siehe lib/comment-images.js.
// Das Mikrofon geht erst mit „Aufnahme starten“ an und mit dem Ende der Aufnahme oder dem Schließen des Dialogs wieder aus.
import { T } from './i18n.js';
import { h, api, ICONS, confirmDialog, modal, toast, personHeader, patientFetch } from './util.js';
import { app } from './core.js';

export const clock = (ms) => {
  const s = Math.max(0, Math.round(ms / 1000));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
};

/** Tonformat, das dieser Browser aufnehmen kann, sonst null */
export function pickMime() {
  if (!window.MediaRecorder || !navigator.mediaDevices) return null;
  return ['audio/webm;codecs=opus', 'audio/ogg;codecs=opus', 'audio/webm', 'audio/mp4'].find((m) => MediaRecorder.isTypeSupported(m)) || null;
}

/** Fragt nach dem Mikrofon. Wer den Stream hat, muss ihn beenden */
export const openMic = () => navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true } });

/** Fragt nach dem Mikrofon und nimmt auf. stop() liefert die Aufnahme als Blob oder null und schaltet das Mikrofon aus. */
export async function recordMic() {
  const stream = await openMic();
  const off = () => stream.getTracks().forEach((x) => x.stop());
  try {
    const chunks = [], recorder = new MediaRecorder(stream, { mimeType: pickMime(), audioBitsPerSecond: 32000 });
    recorder.ondataavailable = (e) => e.data.size && chunks.push(e.data);
    recorder.start(1000);
    return {
      stop: async () => {
        if (recorder.state !== 'inactive') await new Promise((done) => {
          recorder.onstop = done;
          recorder.stop();
        });
        off();
        return chunks.length ? new Blob(chunks, { type: recorder.mimeType.split(';')[0] }) : null;
      },
    };
  } catch (e) {
    off();
    throw e;
  }
}

const base = () => `/api/boards/${encodeURIComponent(app.boardId)}/comment-voice`;
export const canSpeak = () => app.canComment && !app.guest && !app.contributor && app.features?.voiceMaxSeconds > 0 && !!pickMime();

/** Dialog zum Aufnehmen. Liefert { blob, ms } oder null */
export function recordVoice() {
  return new Promise((resolve) => {
    const max = app.features.voiceMaxSeconds * 1000;
    let mic = null, since = 0, tick = 0, closed = false, busy = false, ending = false, asking = null, result = null;
    const time = h('span', { class: 'rec-time' }, `0:00 / ${clock(max)}`);
    // Angesagt wird nur der Beginn, nicht jede Sekunde
    const said = h('b', { role: 'status' });
    const status = h('div', { class: 'voice-status hidden' }, h('span', { class: 'rec-dot' }), said, time);
    const start = h('button', { type: 'button', class: 'btn primary', id: 'voice-start', onclick: async () => {
      if (busy) return;
      busy = true;
      try {
        const got = await recordMic();
        // Während der Nachfrage des Browsers geschlossen: Das Mikrofon geht sofort wieder aus
        if (closed) return void got.stop();
        mic = got;
      } catch {
        busy = false;
        if (!closed) toast(T('Kein Zugriff auf das Mikrofon. Bitte erlaube ihn im Browser.'), 5000);
        return;
      }
      since = performance.now();
      status.classList.remove('hidden');
      said.textContent = T('Aufnahme');
      start.classList.add('hidden');
      stop.classList.remove('hidden');
      stop.focus();
      tick = setInterval(() => {
        const ms = performance.now() - since;
        // Nur volle Sekunden: Gerundet stünde schon 0:01 da, wenn die Aufnahme noch zu kurz ist
        time.textContent = `${clock(Math.floor(Math.min(ms, max) / 1000) * 1000)} / ${clock(max)}`;
        if (ms >= max) finish();
      }, 200);
    } }, h('span', { html: ICONS.record }), T('Aufnahme starten'));
    const stop = h('button', { type: 'button', class: 'btn primary hidden', id: 'voice-stop', onclick: () => finish() }, h('span', { html: ICONS.stop }), T('Aufnahme beenden'));
    async function finish() {
      if (!mic) return;
      const m = mic, ms = Math.min(max, performance.now() - since);
      mic = null;
      ending = true; // bis die Aufnahme fertig ist, schließt nichts anderes
      clearInterval(tick);
      const blob = await m.stop();
      if (ms < 700 || !blob) toast(T('Die Aufnahme war zu kurz und wurde nicht gespeichert'));
      // Höchstdauer erreicht, während die Rückfrage offen ist: Ihre Antwort gilt
      else if (!await asking) result = { blob, ms: Math.round(ms) };
      dialog.close();
    }
    // Eine laufende Aufnahme gibt es nur hier: nicht ohne Rückfrage verwerfen
    const leave = async () => {
      if (!closed && !ending && (!mic || await (asking = confirmDialog(T('Aufnahme verwerfen'), T('Die bisherige Aufnahme wird nicht gespeichert.'), T('Verwerfen'), true))) && !closed && !ending) dialog.close();
    };
    const mayClose = () => {
      if (!mic) return !ending;
      leave();
      return false;
    };
    const dialog = modal(T('Sprachnachricht aufnehmen'), h('div', { class: 'form' },
      h('p', {}, T`Höchstens ${clock(max)} Minuten. Vor dem Senden kannst du die Aufnahme anhören und verwerfen.`),
      h('p', { class: 'muted small' }, T('Deine Stimme ist ein personenbezogenes Datum. Sie wird mit dem Kommentar gespeichert, und alle mit Zugriff auf das Board können sie abspielen. Nimm andere nur mit ihrem Einverständnis auf. Löschst du den Kommentar, kann sie niemand mehr abrufen, und nach Ablauf der Fristen zum Wiederherstellen wird sie entfernt.')),
      status, h('div', { class: 'form-actions' }, h('button', { type: 'button', class: 'btn', onclick: leave }, T('Abbrechen')), start, stop)), { mayClose, onClose: () => {
      closed = true;
      clearInterval(tick);
      mic?.stop();
      mic = null;
      resolve(result);
    } });
  });
}

export async function uploadVoice({ blob, ms }) {
  let r;
  try {
    r = await patientFetch(`${base()}?ms=${ms}`, { method: 'POST', credentials: 'same-origin', body: blob, headers: { 'X-Vibeboard': '1', ...personHeader(), 'Content-Type': 'application/octet-stream' } });
  } catch {
    throw new Error(T('Keine Verbindung zum Server. Bitte versuche es gleich noch einmal.'));
  }
  const info = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(info.error || r.statusText);
  return info;
}

// Nicht gesendete Aufnahme auf dem Server verwerfen; misslingt das, räumt er sie selbst auf
export const discardVoice = (info) => api(`${base()}/${encodeURIComponent(info.id)}`, { method: 'DELETE', quiet: true }).catch(() => {});

/** Sprachnachricht eines Beitrags. players: Spieler des offenen Kommentars, damit eine laufende Wiedergabe den Neuaufbau der Liste übersteht */
export function messageVoice(m, author, players) {
  const v = m.voice;
  if (!v || !/^[A-Za-z0-9_-]{8,32}$/.test(String(v.id))) return null;
  if (!players.has(v.id)) players.set(v.id, h('audio', { controls: true, preload: 'none', src: `${base()}/${encodeURIComponent(v.id)}`, 'aria-label': T`Sprachnachricht von ${author}` }));
  return h('div', { class: 'comment-voice' }, players.get(v.id), h('span', { class: 'muted small' }, clock(Number(v.ms) || 0)));
}
