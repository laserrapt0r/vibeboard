// Abmeldung nach Untätigkeit: meldet echte Eingaben an den Server, warnt vorher und verdeckt nach dem Ende den Inhalt.
// Geladen wird es, wenn der Server eine Leerlaufgrenze nennt (noteIdle in util.js), wenn die Sitzung anders endet (sessionOver) oder jemand anderes
// angemeldet ist (otherUser). Maßgeblich ist immer die Frist des Servers.
import { T } from './i18n.js';
import { h, api, modal, afterLogin, idleHooks, trackEdits, forgetBoards, filled } from './util.js';

const TICK = 5000;
const SLACK = 20000; // so weit dürfen die Uhren von Browser und Server auseinanderliegen
const RECHECK = 120000; // so oft fragt auch eine ruhige Seite nach: Die Frist kann kürzer geworden sein
// click: Bildschirmleser und Sprachsteuerung lösen Schaltflächen aus, ohne dass es Zeiger- oder Tastenereignisse gibt
const EVENTS = ['pointerdown', 'pointermove', 'keydown', 'keyup', 'wheel', 'touchstart', 'click'];

let limit = 0;
let deadline = 0; // Ende der Frist nach der Uhr dieses Geräts
let lastInput = 0, reported = 0, lastSent = 0, lastCheck = 0;
let me = null; // { userId, guest }
let warning = null, locked = null, leaving = false, busy = false, timer = null;
let byIdle = true; // Grund des Endes, für den Text der Anmeldeseite
let pointer = '';
const channel = 'BroadcastChannel' in window ? new BroadcastChannel('vibeboard-idle') : null;

const warnAt = () => Math.min(5 * 60000, limit / 2);
const every = () => Math.min(60000, limit / 5);
const left = () => deadline - Date.now();

// who: für wen diese Seite geladen wurde, sofern sie es weiß (offenes Board)
export function start(ms, rest, who = null) {
  me ??= who;
  // Eine liegen gebliebene Taste darf die Vorwarnung nicht immer wieder bestätigen
  window.addEventListener('keydown', (e) => {
    if (!warning || !e.repeat) return;
    e.preventDefault();
    e.stopImmediatePropagation();
  }, true);
  watchFocus();
  trackEdits();
  window.addEventListener('pagehide', () => lastInput > reported && !locked && !leaving && send(true));
  document.addEventListener('visibilitychange', () => !document.hidden && tick());
  if (channel) channel.onmessage = ({ data }) => {
    if (!me || !data || data.userId !== me.userId || !Number.isFinite(data.deadline)) return;
    deadline = Math.max(deadline, data.deadline);
    if (left() > warnAt()) closeWarning();
  };
  watch(document);
  idleHooks.watched.forEach(watch);
  update(ms, rest);
  check();
}

// Vom Server genannter Stand, bei jeder Antwort
export function update(ms, rest) {
  if (locked) return;
  limit = ms;
  if (!limit) {
    closeWarning();
    clearInterval(timer);
    timer = null;
    return;
  }
  deadline = Date.now() + rest;
  if (left() > warnAt()) closeWarning();
  timer ??= setInterval(tick, TICK);
}

const seen = new WeakSet();
export function watch(doc) {
  if (seen.has(doc)) return;
  seen.add(doc);
  for (const type of EVENTS) doc.addEventListener(type, onInput, { capture: true, passive: true });
}

// Bewegt ein Hilfsmittel nur den Fokus, ist auch das eine Eingabe. Setzt ihn die Seite selbst, zählt es nicht: focus() löst sein Ereignis aus,
// während es läuft. Kehrt der Fokus mit dem Fenster zum selben Element zurück, zählt es ebenfalls nicht.
let scripted = 0, focused = document.activeElement;
function watchFocus() {
  for (const proto of [HTMLElement.prototype, SVGElement.prototype]) {
    const focus = proto.focus;
    proto.focus = function (...args) {
      scripted++;
      try {
        return focus.apply(this, args);
      } finally {
        scripted--;
      }
    };
  }
  document.addEventListener('focusin', (e) => {
    const same = e.target === focused;
    focused = e.target;
    if (!scripted && !same) onInput(e);
  }, true);
}

let repeating = false; // eine Taste wird gehalten; auch was sie auslöst (Klick, Fokus), ist keine neue Eingabe
function onInput(e) {
  if (e.type === 'keydown') repeating = e.repeat;
  if (e.type === 'keyup') return void (repeating = false);
  if (repeating && (e.type === 'focusin' || (e.type === 'click' && !e.detail))) return;
  // Während der Warnung zählt nur die Schaltfläche; eine gehaltene Taste und ein Zeiger, der sich nicht bewegt, zählen nie
  if (!limit || !e.isTrusted || e.repeat || warning || locked || leaving) return;
  if (e.type === 'pointermove') {
    const at = `${e.screenX},${e.screenY}`;
    if (at === pointer) return;
    const first = !pointer;
    pointer = at;
    if (first) return;
  }
  lastInput = Date.now();
  if (lastInput - lastSent >= every()) send();
}

// true: Der Server hat geantwortet. Fehlt nur die Verbindung, bleibt die Eingabe vorgemerkt.
async function send(final = false) {
  const at = lastInput;
  lastSent = Date.now();
  if (final) {
    fetch('/api/auth/activity', { method: 'POST', keepalive: true, headers: { 'X-Vibeboard': '1', 'Content-Type': 'application/json', ...(me ? { 'X-Vibeboard-User': me.userId } : {}) }, body: JSON.stringify({ ago: Date.now() - at }) }).catch(() => {});
    return false;
  }
  return ask(() => api('/api/auth/activity', { method: 'POST', body: { ago: Date.now() - at }, quiet: true, as: me?.userId }), () => (reported = Math.max(reported, at)));
}

const check = () => {
  lastCheck = Date.now();
  return ask(() => api('/api/auth/idle', { quiet: true }));
};

async function ask(call, done) {
  try {
    const r = await call();
    if (locked) return unlock(r);
    if (me && me.userId !== r.userId) return otherPerson();
    me = { userId: r.userId, guest: r.guest };
    done?.();
    if (r.limit && !r.left) return ended();
    update(r.limit, r.left);
    if (limit) channel?.postMessage({ userId: me.userId, deadline });
    return true;
  } catch (e) {
    if (e.code === 'other_user') otherPerson();
    else if (e.status === 401 && locked) lock(false);
    else if (e.status === 401) ended(left() <= SLACK);
    return false;
  }
}

async function tick() {
  if (busy || leaving) return;
  busy = true;
  try {
    if (locked) await check();
    else if (limit) {
      if (!me || Date.now() - lastCheck >= RECHECK) await check();
      if (lastInput > reported && Date.now() - lastSent >= every()) await send();
      if (left() <= warnAt() && lastInput > reported) await send();
      if (left() <= warnAt() && !locked && !leaving) {
        // Vielleicht war die Person in einem anderen Tab tätig: erst nachfragen, während der Warnung immer wieder
        const known = !warning || left() <= 0 || Date.now() - lastCheck >= 15000 ? await check() : true;
        if (limit && left() <= warnAt() && !locked && !leaving) {
          if (left() > 0) warn();
          // Ohne Verbindung entscheidet, was hier zuletzt geschah: Wer offline weiterarbeitet, behält seine Ansicht
          else if (!known && Date.now() - lastInput >= limit) ended();
        }
      }
    }
  } finally {
    busy = false;
  }
}

/* ---------------- Vorwarnung ---------------- */

function closeWarning() {
  const w = warning;
  warning = null;
  if (!w) return;
  clearInterval(w.timer);
  w.dialog.close();
}

function stay() {
  closeWarning();
  lastInput = Date.now();
  return send();
}

function warn() {
  if (warning) return;
  const clock = h('b', { class: 'idle-clock', role: 'timer' });
  const show = () => {
    const s = Math.max(0, Math.ceil(left() / 1000));
    clock.textContent = `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
    if (!s) tick();
  };
  const w = { timer: setInterval(show, 1000) };
  warning = w;
  show();
  w.dialog = modal(T('Bist du noch da?'), h('div', { class: 'form idle-warning' },
    h('p', {}, T('Du wirst gleich abgemeldet, weil hier länger nichts geschehen ist. Verbleibende Zeit: '), clock),
    h('div', { class: 'form-actions' }, h('button', { type: 'button', class: 'btn primary', id: 'idle-stay', onclick: stay }, T('Angemeldet bleiben')))),
  // Auch Esc und das Kreuz sind eine Eingabe der Person
  { onClose: () => warning === w && stay() });
  w.dialog.box.querySelector('#idle-stay').focus();
}

/* ---------------- Ende der Sitzung ---------------- */

// Ein 401 auf irgendeine Anfrage: true, wenn es von der Leerlaufgrenze kommt und hier behandelt wird. certain: Der Server nennt den Grund selbst.
export function signedOut(certain = false) {
  if (locked || leaving) return true;
  if (!certain && (!limit || left() > SLACK)) return false;
  ended();
  return true;
}

const unsaved = () => idleHooks.unsaved.some((fn) => fn()) || [...idleHooks.edited].some(filled);

// idle = false: Die Sitzung endete aus einem anderen Grund, etwa durch Abmelden in einem anderen Tab
function ended(idle = true) {
  if (locked || leaving) return;
  const keep = unsaved();
  byIdle = idle;
  closeWarning();
  forgetBoards(); // auch vor dem Verdecken: Ungespeichertes liegt im Tab, nicht dort
  if (me?.guest) return leave('/g/beendet' + (idle ? '?idle=1' : ''));
  if (!keep) return leave(`/login?${idle ? 'idle=1&' : ''}next=${afterLogin()}`);
  lock();
}

/** Siehe sessionOver in util.js */
export function over(who) {
  me ??= who;
  ended(false);
}

/** Selbst abgemeldet, aber wegen Ungespeichertem auf der Seite geblieben. Ist die Sitzung doch noch da, geht es gleich weiter. */
export function stayed(who) {
  me ??= who;
  if (locked || leaving || !unsaved()) return;
  byIdle = false;
  lock();
  tick();
}

function leave(url) {
  leaving = true;
  location.href = url;
  // Bleibt die Person auf der Seite (Rückfrage des Browsers), ist der Inhalt trotzdem verdeckt
  setTimeout(() => {
    leaving = false;
    if (!locked) lock();
  }, 3000);
}

// Im selben Browser ist jetzt jemand anderes angemeldet: Von der Arbeit der vorigen Person geht nichts unter fremdem Namen hinaus und nichts
// verloren. who: für wen diese Seite geladen wurde, falls es ohne Leerlaufregel noch nicht bekannt ist.
export function otherPerson(who = null) {
  me ??= who;
  if (leaving) return;
  for (const fn of idleHooks.pause) fn(); // zuerst, auch vor dem Verlassen der Seite
  closeWarning();
  if (locked || unsaved()) return lock(true);
  leaving = true;
  cover(h('h1', { id: 'idle-title' }, T('Inzwischen ist eine andere Person angemeldet.')));
  location.replace('/');
}

// Undurchsichtig über allem: Ungespeichertes bleibt im Tab, ist aber weder zu sehen noch zu bedienen
let covered = false;
function cover(...content) {
  if (!covered) for (const type of ['keydown', 'keyup', 'keypress', 'copy', 'cut', 'paste']) window.addEventListener(type, (e) => (locked || leaving) && e.stopImmediatePropagation(), true); // Tastenkürzel wirkten sonst auf das verdeckte Board
  covered = true;
  const card = h('div', { class: 'auth-card' }, content);
  const box = h('div', { class: 'idle-lock', role: 'alertdialog', 'aria-modal': 'true', 'aria-labelledby': 'idle-title', tabindex: '-1' }, card);
  const rest = [...document.body.children].filter((el) => !el.inert);
  rest.forEach((el) => (el.inert = true));
  document.body.append(box);
  box.focus();
  return { box, card, rest, title: document.title };
}

// other: Inzwischen ist jemand anderes angemeldet. Danach kann sich wieder jemand abmelden, der Text folgt dem Stand.
function lockText(other) {
  const discard = (url) => h('button', { type: 'button', class: 'btn block', onclick: () => (location.href = url) }, T('Änderungen verwerfen'));
  if (!other) {
    const login = '/login' + (byIdle ? '?idle=1' : '');
    return [h('h1', { id: 'idle-title' }, T('Du wurdest abgemeldet')),
      h('p', {}, T('Deine letzten Änderungen in diesem Tab sind noch nicht gespeichert. Melde dich in einem neuen Tab wieder an, dann geht es hier weiter.')),
      h('button', { type: 'button', class: 'btn primary block', onclick: () => window.open(login, '_blank', 'noopener') }, T('In neuem Tab anmelden')),
      discard(login)];
  }
  return [h('h1', { id: 'idle-title' }, T('Inzwischen ist eine andere Person angemeldet.')),
    h('p', {}, me?.guest
      ? T('In diesem Tab warten Änderungen aus einem Gastzugang. Sie werden nicht unter dem neuen Konto gespeichert, und der Gastzugang ist in diesem Browser beendet.')
      : T('In diesem Tab warten Änderungen der vorigen Person. Sie werden nicht unter deinem Namen gespeichert. Meldet sich die vorige Person in diesem Browser wieder an, geht es für sie hier weiter.')),
    h('button', { type: 'button', class: 'btn primary block', onclick: () => window.open('/', '_blank', 'noopener') }, T('Übersicht in neuem Tab öffnen')),
    discard('/')];
}

function lock(other = false) {
  if (locked) {
    if (locked.other !== other) locked.card.replaceChildren(...lockText(other));
    locked.other = other;
    return;
  }
  for (const fn of idleHooks.pause) fn();
  locked = { ...cover(...lockText(other)), other };
  document.title = T('Abgemeldet');
  timer ??= setInterval(tick, TICK);
}

function unlock(r) {
  // Weiter geht es nur für dieselbe Person: Sonst sähe die nächste die Arbeit der vorigen, und sie ginge unter fremdem Namen hinaus
  if (!me || r.userId !== me.userId) return lock(true);
  if (r.limit && !r.left) return false;
  const l = locked;
  locked = null;
  l.box.remove();
  l.rest.forEach((el) => (el.inert = false));
  document.title = l.title;
  lastInput = reported = 0;
  update(r.limit, r.left);
  for (const fn of idleHooks.resume) fn();
  return true;
}
