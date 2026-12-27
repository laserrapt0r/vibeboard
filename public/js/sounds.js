// Töne im Browser erzeugt (Web Audio, keine Dateien): leise Musik zum Timer und kurze Töne, wenn andere etwas anlegen oder löschen.
// Beides ist je Gerät wählbar. Browser spielen erst nach einer Eingabe auf der Seite, darum wird der Ton dann nachgeholt.
import { loadPref, savePref } from './util.js';
import { app } from './core.js';

let ctx = null;
export function audio() {
  try {
    if (!ctx) ctx = new (window.AudioContext || window.webkitAudioContext)();
    if (ctx.state !== 'running') ctx.resume().catch(() => {});
    return ctx;
  } catch {
    return null; // Kein Ton auf diesem Gerät: Alles andere läuft weiter
  }
}
// pointerup: Beim Antippen zählt erst das Loslassen als Eingabe. Safari kennt außer „suspended“ auch „interrupted“, etwa nach einem Anruf.
for (const ev of ['pointerdown', 'pointerup', 'keydown']) document.addEventListener(ev, () => ctx && ctx.state !== 'running' && ctx.resume().catch(() => {}), { passive: true, capture: true });

/* ---------------- Musik zum Timer ---------------- */

// Ruhige Akkorde im Wechsel, je 6 Sekunden, weich ein- und ausgeblendet
const CHORDS = [[220, 277.18, 329.63], [185, 220, 277.18], [146.83, 220, 293.66], [164.81, 207.65, 246.94]];
const BAR = 6;
const VOLUME = 0.035;
let music = null; // { gain, timer, step, at }

export const musicMuted = () => loadPref('music', { muted: false }).muted === true;
export const musicPlaying = () => !!music;

export function muteMusic(muted) {
  savePref('music', { muted });
  if (muted) stopMusic();
}

function stopMusic() {
  if (!music) return;
  const { gain, timer } = music;
  music = null;
  clearInterval(timer);
  try {
    gain.gain.cancelScheduledValues(ctx.currentTime);
    gain.gain.setTargetAtTime(0, ctx.currentTime, 0.2);
    setTimeout(() => gain.disconnect(), 1500);
  } catch {
    gain.disconnect();
  }
}

function chord(ac, out, notes, at) {
  for (const f of notes) {
    const o = ac.createOscillator(), g = ac.createGain();
    o.type = 'sine';
    o.frequency.value = f;
    g.gain.setValueAtTime(0, at);
    g.gain.linearRampToValueAtTime(1, at + 2);
    g.gain.setValueAtTime(1, at + BAR - 1);
    g.gain.linearRampToValueAtTime(0, at + BAR + 1.5);
    o.connect(g).connect(out);
    o.start(at);
    o.stop(at + BAR + 1.6);
  }
}

/** Wird bei jeder Anzeige des Timers aufgerufen: Der Aufruf mit unverändertem Stand tut nichts */
export function playMusic(on) {
  if (!on || musicMuted()) return stopMusic();
  if (music) return;
  const ac = audio();
  if (!ac) return;
  const gain = ac.createGain();
  gain.gain.value = VOLUME;
  gain.connect(ac.destination);
  const me = (music = { gain, step: 0, at: ac.currentTime + 0.1, timer: null });
  const plan = () => {
    // Nach einer Pause (Tab im Hintergrund) nicht alles Verpasste auf einmal
    if (me.at < ac.currentTime) me.at = ac.currentTime + 0.1;
    while (me.at < ac.currentTime + BAR) {
      chord(ac, gain, CHORDS[me.step++ % CHORDS.length], me.at);
      me.at += BAR;
    }
  };
  plan();
  me.timer = setInterval(plan, 2000);
}

/* ---------------- Töne zu Änderungen anderer ---------------- */

const GAP_MS = 400; // höchstens ein Ton in dieser Zeit: Einfügen und Aufräumen klängen sonst wie ein Automat
let lastSound = 0;

export function boardSound(kind) {
  if (!app.settings.collabSounds || document.hidden || Date.now() - lastSound < GAP_MS) return;
  lastSound = Date.now();
  const ac = audio();
  if (!ac || ac.state !== 'running') return;
  const [from, to] = kind === 'delete' ? [440, 294] : [523, 659];
  const o = ac.createOscillator(), g = ac.createGain(), t = ac.currentTime;
  o.type = 'triangle';
  o.frequency.setValueAtTime(from, t);
  o.frequency.exponentialRampToValueAtTime(to, t + 0.09);
  g.gain.setValueAtTime(0.0001, t);
  g.gain.exponentialRampToValueAtTime(0.06, t + 0.015);
  g.gain.exponentialRampToValueAtTime(0.0001, t + 0.16);
  o.connect(g).connect(ac.destination);
  o.start(t);
  o.stop(t + 0.18);
}
