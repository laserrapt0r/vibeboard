// Zusammenarbeit: Teilnehmer, Cursor, Folgen, Timer, Abstimmung, Reaktionen, Laser, Präsentation
import { T } from './i18n.js';
import { applyPatch, equal, idOf } from './merge.js';
import { textKey } from './text-sync.js';
import { existing, h, composing, append, api, ICONS, esc, toast, modal, confirmDialog, initials, FONT, onAuthLost, readableOn, setIdKey, idleHooks, endIdle, sessionOver, otherUser, forgetBoards } from './util.js';
import { currentEditor, followStruct, followBack, textCaretRects, gestureActive,
  app, $, stage, getEl, isAnonymous, shareableSel, bounds, toScreen, visibleRect, viewFor, applyView, fitTo, fitAll, now, frames, setTool,
  loadElements, applyRemoteOp, refitText, moveTyped, applyRemoteTableOp, applyRemoteStructs, checkSteps, scheduleRender, rerenderAll, setSelection, finishEdit, closeLostEdit, initCore, lastPointer,
  BUSY_TTL, resendBusy, stageRect, isFolded, offerLost,
} from './core.js';
import { showAnnouncements } from './announcements.js';
import { openLink } from './open-link.js';
import { throttle, unionRect } from './util.js';
import { exportable, goToStart, elementLabel, menu, popover, closePop, toggleSidePanel, showSidePanel, currentSidePanel, renderSidePanel } from './ui.js';
import { facilitatorItems, toolsReserved, leads } from './moderation.js';
import * as bell from './notifications.js';
import { foldable } from './banners.js';
import { placeTable } from './board-tables.js';
import { voteTable, DELIM } from './text-export.js';
import { toCsv } from './csv.js';
import { download, safeName } from './exporter.js';
import { mayReadNotes, openPresenter, presenterOpen, showNotes, closePresenter } from './speaker-notes.js';
import { audio, playMusic, muteMusic, musicMuted, boardSound } from './sounds.js';
import { incognito, setIncognito } from './incognito.js';
import { pickArea, setSpotlight, localSpotlight } from './spotlight.js';
import { nextApproval, tally, votable } from './vote-rules.js';
import { withAvatar, bioOf } from './avatars.js';
import { initFollowBoards } from './follow-boards.js';
import { handLabel, handQueue, lowerHand, toggleHand } from './hands.js';

// Gesperrte Werkzeuge (Moderation): Hinweis statt Aktion
const reservedHint = () => toolsReserved() && (toast(T('Das ist während der Moderation den Moderierenden vorbehalten')), true);

/* ================================================================== */
/* Teilnehmer & Cursor                                                 */
/* ================================================================== */

const cursorsLayer = $('#cursors');
const cursorEls = new Map();

// Der Server hängt an Gastnamen „ (Gast)“ an – in der eigenen Sprache anzeigen
const peerView = (p) => ({ ...p, name: p.guest ? String(p.name).replace(/ \(Gast\)$/, '') + T(' (Gast)') : p.name });

function renderAvatars() {
  const box = $('#avatars');
  if (!box) return;
  box.innerHTML = '';
  // Wer sich meldet, steht vorn: Sonst verschwände die Hand hinter „+3“
  const place = new Map(handQueue().map((x, i) => [x.userId, i + 1]));
  const handNo = (p) => (p.hand && place.get(String(p.userId))) || 0;
  const peers = [...app.peers.values()].sort((a, b) => (handNo(a) || Infinity) - (handNo(b) || Infinity) || 0);
  for (const p of peers.slice(0, 6)) {
    const no = handNo(p);
    const b = h('button', { class: 'avatar' + (app.following === p.clientId ? ' following' : '') + (p.away ? ' away' : '') + (no ? ' hand' : ''), style: { background: p.color }, title: p.name + (p.role === 'contributor' ? T(' (Beiträge)') : p.role === 'commenter' ? T(' (kommentieren)') : p.viewOnly ? T(' (ansehen)') : '') + (p.away ? T(' – abwesend') : '') + (no ? ' – ' + T`Hand gehoben (Platz ${no})` : '') }, initials(p.name),
      no ? h('span', { class: 'hand-badge', 'aria-hidden': 'true' }, '✋' + no) : null);
    if (no) b.setAttribute('aria-label', b.title);
    if (!p.guest) withAvatar(b, p.userId);
    b.onclick = () => menu(b, [
      { header: p.name + (bioOf(p.userId) ? ' – ' + bioOf(p.userId) : '') },
      { label: app.following === p.clientId ? T('Nicht mehr folgen') : T('Folgen'), icon: 'users', onClick: () => follow(app.following === p.clientId ? null : p.clientId) },
      { label: T('Zur Position springen'), icon: 'fit', disabled: !p.view, onClick: () => p.view && fitTo(p.view, { pad: 0, maxZ: 8 }) },
      ...(app.viewOnly || toolsReserved() ? [] : [{ label: T('Zu mir holen'), icon: 'chevRight', onClick: () => {
        app.sync.signal('summon', { rect: visibleRect(), name: app.user.name, to: p.clientId });
        toast(T`${p.name} wurde zu deiner Ansicht geholt`);
      } }]),
      ...(no && app.isFacilitator ? [{ label: T('Hand senken'), icon: 'handUp', onClick: () => lowerHand(p.userId) }] : []),
      ...facilitatorItems(p),
    ]);
    box.append(b);
  }
  if (peers.length > 6) box.append(h('span', { class: 'avatar more' }, '+' + (peers.length - 6)));
  if (peers.length && !app.viewOnly) {
    const all = h('button', { class: 'icon-btn', 'aria-label': T('Alle zu mir holen / Alle folgen mir'), 'data-tip': T('Alle zu mir holen / Alle folgen mir'), html: ICONS.users });
    all.onclick = () => !reservedHint() && menu(all, [
      { header: T('Aufmerksamkeit lenken') },
      { label: T('Alle zu mir holen (einmalig)'), icon: 'fit', onClick: () => {
        app.sync.signal('summon', { rect: visibleRect(), name: app.user.name });
        toast(T('Alle Teilnehmenden wurden zu deiner Ansicht geholt'));
      } },
      { label: T('Alle folgen mir (Moderation)'), icon: 'users', onClick: () => {
        if (app.following) follow(null);
        app.sync.signal('lead', { rect: visibleRect(), name: app.user.name });
        toast(T('Alle folgen jetzt deiner Ansicht – bis sie selbst navigieren'));
      } },
    ]);
    box.append(all);
  }
  const fb = $('#follow-banner');
  const fp = app.following && app.peers.get(app.following);
  fb.classList.toggle('hidden', !fp);
  if (fp) {
    fb.style.setProperty('--c', fp.color);
    fb.innerHTML = '';
    fb.append(h('span', {}, T`Du folgst ${fp.name}`), h('button', { class: 'btn small', onclick: () => follow(null) }, T('Beenden')));
  }
  stage.style.boxShadow = fp ? `inset 0 0 0 4px ${fp.color}` : '';
}

app.on('peers', renderAvatars);

function follow(clientId) {
  app.following = clientId;
  const p = clientId && app.peers.get(clientId);
  if (p && p.view) applyFollowView(p.view);
  renderAvatars();
}

function applyFollowView(rect, pad = 0) {
  app._applyingFollow = true;
  app.view = viewFor(rect, pad, 8);
  applyView(true);
  app._applyingFollow = false;
}

const CHAT_MS = 6000;

const anonymousRound = () => !!(app.session.privateMode?.active && app.session.privateMode.anonymous);

function updateCursor(p) {
  let c = cursorEls.get(p.clientId);
  if (!p.cursor) return;
  if (!c) {
    c = h('div', { class: 'peer-cursor' },
      h('span', { class: 'peer-arrow', html: `<svg width="18" height="18" viewBox="0 0 18 18"><path d="M1 1l6 15 2-6 6-2z" fill="${p.color}" stroke="#fff" stroke-width="1.2"/></svg>` }),
      h('span', { class: 'peer-name', style: { background: p.color } }, p.name),
      h('span', { class: 'peer-chat hidden', style: { background: p.color } }));
    // Liegt der Zeiger außerhalb der Ansicht, springt ein Klick auf den Randpfeil dorthin
    c.addEventListener('click', () => p.cursor && fitTo({ x: p.cursor.x - 300, y: p.cursor.y - 200, w: 600, h: 400 }, { maxZ: app.view.z }));
    cursorsLayer.append(c);
    cursorEls.set(p.clientId, c);
  }
  // Anonym gesammelt: Name und Farbe am Zeiger verrieten, wer gerade an einem verdeckten Beitrag sitzt
  const anon = anonymousRound();
  c.classList.toggle('anon', anon);
  const chat = c.querySelector('.peer-chat');
  const showChat = p.chat && p.chat.text && Date.now() - p.chat.t < CHAT_MS;
  chat.classList.toggle('hidden', !showChat);
  if (showChat) chat.textContent = p.chat.text;
  const s = toScreen(p.cursor.x, p.cursor.y);
  const W = stage.clientWidth, H = stage.clientHeight, m = 14;
  const off = s.x < 0 || s.y < 0 || s.x > W || s.y > H;
  c.classList.toggle('offscreen', off);
  if (off) {
    // nicht unter Werkzeugleiste (links), Kopfzeilen (oben) sowie Minimap/Zoom (rechts unten) legen
    const cx = Math.max(m + 64, Math.min(W - m - 110, s.x));
    let cy = Math.max(m + 64, Math.min(H - m - 70, s.y));
    if (cx > W - 260 && cy > H - 230) cy = H - 230;
    // Die Pfeilspitze zeigt im Ausgangszustand nach links oben (−135°) – auf die Richtung zum Zeiger drehen
    const ang = (Math.atan2(s.y - H / 2, s.x - W / 2) * 180) / Math.PI;
    c.style.transform = `translate(${cx}px, ${cy}px)`;
    c.querySelector('.peer-arrow').style.transform = `rotate(${ang + 135}deg)`;
    c.title = anon ? T('Klicken, um hinzuspringen') : T`${p.name} – klicken, um hinzuspringen`;
  } else {
    c.style.transform = `translate(${s.x}px, ${s.y}px)`;
    c.querySelector('.peer-arrow').style.transform = '';
    c.title = '';
  }
  c.classList.toggle('idle', !showChat && Date.now() - (p.lastMove || 0) > 8000);
  c.classList.toggle('away', !!p.away);
}

/* ---------------- Cursor-Chat: kurze Nachricht am eigenen Mauszeiger (Taste /) ---------------- */

let chatBox = null;
const sendChat = throttle((text) => app.sync.signal('chat', { text }), 120);

// Der Server gibt in dieser Zeit nichts davon weiter: Lieber gleich sagen, als so zu tun
const refusedIncognito = () => app.sync.incognito && (toast(T('Im Inkognito-Modus geht das nicht: Es würde zeigen, von wem es stammt.'), 4000), true);

function openCursorChat() {
  if (chatBox || refusedIncognito()) return;
  const p = toScreen(lastPointer().x, lastPointer().y);
  const sr = stageRect();
  const input = h('input', { type: 'text', maxlength: 120, placeholder: T('Nachricht an alle …'), 'aria-label': T('Cursor-Chat') });
  chatBox = h('div', { class: 'cursor-chat-input', style: { left: Math.min(innerWidth - 260, sr.left + p.x + 18) + 'px', top: Math.min(innerHeight - 60, sr.top + p.y + 22) + 'px', background: app.user.color } }, input);
  document.body.append(chatBox);
  input.focus();
  const close = (clear) => {
    if (!chatBox) return;
    chatBox.remove();
    chatBox = null;
    if (clear) app.sync.signal('chat', { text: '' });
  };
  input.addEventListener('input', () => sendChat(input.value.slice(0, 120)));
  input.addEventListener('keydown', (e) => {
    e.stopPropagation();
    if (composing(e)) return;
    if (e.key === 'Escape') close(true);
    else if (e.key === 'Enter') {
      app.sync.signal('chat', { text: input.value.slice(0, 120) });
      close(false);
    }
  });
  input.addEventListener('blur', () => setTimeout(() => close(false), 100));
}

app.on('key', (e) => {
  if (e.key === '/' && !e.ctrlKey && !e.metaKey && !app.editing) {
    e.preventDefault();
    openCursorChat();
  }
});

// Abwesenheit (Tab im Hintergrund) für die anderen sichtbar machen
document.addEventListener('visibilitychange', () => app.sync && app.sync.signal('presence', { away: document.hidden }));

// Anzeige „… schreibt“ an Elementen, die gerade bearbeitet werden
// Anonyme Beiträge: keine Anzeige „… schreibt“, sonst wäre die Autorschaft erkennbar
app.on('editing', (on) => app.sync && app.sync.signal('editing', on && app.editing && !isAnonymous(getEl(app.editing.id)) ? app.editing.id : null));

/* ---------------- Cursor anderer in einem Text ---------------- */

const caretLayer = $('#text-carets');
const CARET_QUIET_MS = 3000;
let caretFrame = 0;

// Eigene Position melden. Anonyme Beiträge bleiben außen vor: Der Cursor verriete, wer schreibt.
const secretText = (el) => !el || isAnonymous(el) || !!el.priv || !!globalThis.ConcealOps?.concealedIds(app.els).has(el.id);
const sendCaret = throttle(() => {
  const ed = app.editing;
  if (!ed || !app.sync || secretText(getEl(ed.id))) return;
  app.sync.signal('caret', { id: ed.id, ...(ed.cell ? { cell: ed.cell } : { field: ed.field }), pos: currentEditor().selectionStart, end: currentEditor().selectionEnd });
}, 150);
document.addEventListener('selectionchange', () => document.activeElement === currentEditor() && sendCaret());
['input', 'keyup', 'mouseup', 'focus'].forEach((k) => ['#editor', '#rich-editor'].forEach((f) => $(f).addEventListener(k, sendCaret)));
// Signale haben keine feste Reihenfolge: Ein später Cursor darf das Ende nicht überholen
app.on('editing', (on) => {
  if (!on) setTimeout(() => !app.editing && app.sync?.signal('caret', null), 400);
});

const sameText = (c, t) => c.id === t.id && (c.cell ? t.cell && c.cell[0] === t.cell[0] && c.cell[1] === t.cell[1] : c.field === t.field);

// Text davor hat sich geändert: Die nächste Meldung der Person käme erst danach
function shiftCarets(target, ops) {
  const now = Date.now();
  for (const p of app.peers.values()) {
    // Gerade gemeldet: Die Position enthält diese Änderung vermutlich schon
    if (!p.caret || !sameText(p.caret, target) || now - p.caret.t < 250) continue;
    p.caret.pos = globalThis.TextOps.mapPos(p.caret.pos, ops);
    p.caret.end = globalThis.TextOps.mapPos(p.caret.end, ops);
  }
  scheduleCarets();
}
app.on('textmoved', (t) => shiftCarets(t, t.ops));

function renderCarets() {
  caretFrame = 0;
  const parts = [];
  const now = Date.now();
  const W = stage.clientWidth, H = stage.clientHeight;
  for (const p of app.peers.values()) {
    if (!p.caret || cursorsLayer.classList.contains('off')) continue;
    const el = getEl(p.caret.id);
    if (!el || el.hidden || isAnonymous(el)) continue;
    let r = null;
    try {
      r = textCaretRects(el, p.caret, p.caret.pos, p.caret.end);
    } catch {
      continue; // Einzelne Anzeige, die nichts anderes aufhalten darf
    }
    if (!r || r.caret.x < 0 || r.caret.y < 0 || r.caret.x > W || r.caret.y > H) continue;
    for (const l of r.lines) parts.push(h('div', { class: 'text-caret-mark', style: { left: l.x + 'px', top: l.y + 'px', width: l.w + 'px', height: l.h + 'px', background: p.color } }));
    const size = r.rotated ? { width: r.caret.w + 'px', height: '2px' } : { height: r.caret.h + 'px' };
    parts.push(h('div', { class: 'text-caret' + (now - p.caret.t > CARET_QUIET_MS ? ' quiet' : ''), style: { left: r.caret.x + 'px', top: r.caret.y + 'px', ...size, background: p.color } },
      h('span', { class: 'text-caret-name', style: { background: p.color, color: readableOn(p.color) } }, p.name)));
  }
  caretLayer.replaceChildren(...parts);
}

function scheduleCarets() {
  if (!caretFrame) caretFrame = requestAnimationFrame(renderCarets);
}
// Auch wenn kein Cursor mehr da ist: Ein gerade verschwundener muss noch weggeräumt werden
['render', 'view', 'peers'].forEach((k) => app.on(k, () => (caretLayer.childElementCount || [...app.peers.values()].some((p) => p.caret)) && scheduleCarets()));
app.on('tablemoved', (op) => {
  for (const p of app.peers.values()) {
    if (!p.caret?.cell || p.caret.id !== op.id) continue;
    const m = globalThis.TableOps.mapCell(op, p.caret.cell[0], p.caret.cell[1]);
    if (m) p.caret.cell = m;
    else p.caret = null;
  }
  scheduleCarets();
});

function removeCursor(id) {
  cursorEls.get(id)?.remove();
  cursorEls.delete(id);
}

app.on('view', () => app.peers.forEach(updateCursor));
app.on('session', (kind) => (kind === 'all' || kind === 'privateMode') && app.peers.forEach(updateCursor));
setInterval(() => app.peers.forEach(updateCursor), 1000);

/* ================================================================== */
/* Laserpointer                                                        */
/* ================================================================== */

const laserCanvas = $('#laser');
const lctx = laserCanvas.getContext('2d');
const trails = new Map(); // clientId -> { color, pts: [{x,y,t}] }
let laserRaf = 0;

export function addLaser(id, color, p) {
  if (!trails.has(id)) trails.set(id, { color, pts: [] });
  trails.get(id).pts.push({ x: p.x, y: p.y, t: performance.now() });
  if (!laserRaf) laserRaf = requestAnimationFrame(drawLaser);
}

function drawLaser() {
  laserRaf = 0;
  const W = (laserCanvas.width = stage.clientWidth * devicePixelRatio);
  const H = (laserCanvas.height = stage.clientHeight * devicePixelRatio);
  lctx.clearRect(0, 0, W, H);
  lctx.scale(devicePixelRatio, devicePixelRatio);
  const t = performance.now();
  let alive = false;
  for (const [id, tr] of trails) {
    tr.pts = tr.pts.filter((p) => t - p.t < 900);
    if (!tr.pts.length) {
      trails.delete(id);
      continue;
    }
    alive = true;
    lctx.lineCap = 'round';
    lctx.lineJoin = 'round';
    for (let i = 1; i < tr.pts.length; i++) {
      const a = toScreen(tr.pts[i - 1].x, tr.pts[i - 1].y), b = toScreen(tr.pts[i].x, tr.pts[i].y);
      const age = (t - tr.pts[i].t) / 900;
      lctx.strokeStyle = tr.color;
      lctx.globalAlpha = Math.max(0, 1 - age);
      lctx.lineWidth = 6 * (1 - age) + 1;
      lctx.beginPath();
      lctx.moveTo(a.x, a.y);
      lctx.lineTo(b.x, b.y);
      lctx.stroke();
    }
    const last = tr.pts[tr.pts.length - 1];
    const s = toScreen(last.x, last.y);
    lctx.globalAlpha = 1;
    lctx.fillStyle = tr.color;
    lctx.shadowColor = tr.color;
    lctx.shadowBlur = 12;
    lctx.beginPath();
    lctx.arc(s.x, s.y, 5, 0, Math.PI * 2);
    lctx.fill();
    lctx.shadowBlur = 0;
  }
  lctx.setTransform(1, 0, 0, 1, 0, 0);
  if (alive) laserRaf = requestAnimationFrame(drawLaser);
}

let laserBuf = [];
let laserTimer = null;
app.on('laser', (p) => {
  addLaser('me', '#f03e3e', p);
  laserBuf.push({ x: Math.round(p.x), y: Math.round(p.y) });
  if (!laserTimer) {
    laserTimer = setTimeout(() => {
      app.sync.signal('laser', laserBuf);
      laserBuf = [];
      laserTimer = null;
    }, 50);
  }
});

/* ================================================================== */
/* Reaktionen                                                          */
/* ================================================================== */

const REACTIONS = ['👍', '❤️', '😂', '🎉', '👏', '🤔', '🔥', '😮'];

function showReaction(emoji, name) {
  const el = h('div', { class: 'reaction', style: { left: 20 + Math.random() * 60 + '%' } }, h('span', { class: 'r-emoji' }, emoji), name ? h('span', { class: 'r-name' }, name) : null);
  document.body.append(el);
  setTimeout(() => el.remove(), 3000);
}

/* ================================================================== */
/* Timer                                                               */
/* ================================================================== */

const timerWidget = $('#timer-widget');
let beepedFor = null, ticking = null; // Endzeiten: schon gemeldet, selbst laufen gesehen

function timerRemaining(t) {
  if (!t) return 0;
  if (!t.running) return t.remaining;
  return Math.max(0, t.endsAt - now());
}

// Nur anwenden, wenn die Änderung auch gesendet wird (sonst liefe z. B. ein Timer nur lokal)
const mayChangeSession = () => !app.viewOnly || (toast(T('Das Bearbeiten ist gerade gesperrt')), false);

// Hinweis, der einen Neuaufbau überlebt. Bei offener Eingabe bleibt der Text kopierbar, statt verloren zu gehen.
const NOTE_KEY = 'vibeboard.note';

const archiveNote = (archived) => (archived ? T('Das Board wurde archiviert. Du kannst es weiter ansehen, aber nicht mehr ändern.') : T('Das Board wurde aus dem Archiv zurückgeholt.'));

// Was gerade angefangen ist: Text am Element, Kommentar, Chat, Board-Notizen, offene Dialoge. Im Inkognito-Modus nichts, davon bleibt im Browser keine Spur.
function typedParts() {
  if (app.sync.incognito) return [];
  const list = [app.editing?.dirty ? currentEditor().value : '', document.querySelector('.comment-pop textarea')?.value];
  app.emit('drafts', list);
  return list.map((t) => (t || '').trim()).filter(Boolean);
}
const typedNow = () => typedParts().join('\n\n');

let carried = null; // vom vorigen Laden übernommener Text, noch nicht kopiert oder verworfen; null: noch nicht nachgesehen
function noteForNextLoad(text) {
  try {
    // Noch nicht abgeholt, und schon lädt die Seite wieder: beides behalten
    const by = String(app.user.id), last = JSON.parse(sessionStorage.getItem(NOTE_KEY) || 'null');
    const kept = carried ?? (last?.by === by && last.board === app.boardId ? last.typed : '');
    sessionStorage.setItem(NOTE_KEY, JSON.stringify({ text, typed: [...new Set([kept, ...typedParts()])].filter(Boolean).join('\n\n'), by, board: app.boardId }));
  } catch {
    /* Speicher gesperrt – dann eben ohne Hinweis */
  }
}

function showNoteFromLastLoad() {
  carried = '';
  try {
    const raw = sessionStorage.getItem(NOTE_KEY);
    if (!raw) return;
    const { text, typed, by, board } = JSON.parse(raw);
    if (board && board !== app.boardId && by === String(app.user.id)) return; // gehört zu einem anderen Board
    const forget = () => {
      carried = '';
      sessionStorage.removeItem(NOTE_KEY);
    };
    if (by !== String(app.user.id)) return forget(); // Im selben Tab hat sich jemand anderes angemeldet
    if (!typed) {
      forget();
      return void toast(text, 8000);
    }
    // Eigener Text bleibt, bis er kopiert oder bewusst verworfen ist
    carried = typed;
    return void offerLost(typed, text, forget);
  } catch {
    /* unbrauchbarer Eintrag */
  }
}

export function setTimer(t) {
  if (!mayChangeSession()) return;
  app.session.timer = t;
  app.sync.op({ op: 'timer', timer: t });
  renderTimer();
}

function startTimer(ms, music = !!app.session.timer?.music) {
  setTimer({ duration: ms, running: true, endsAt: now() + ms, remaining: ms, ...(music ? { music: true } : {}) });
}

function fmt(ms) {
  const s = Math.ceil(ms / 1000);
  return `${String(Math.floor(s / 60)).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`;
}

function beep() {
  try {
    const ac = audio();
    if (!ac) return;
    // Vor der ersten Eingabe auf der Seite schweigt der Browser: Dann entfällt der Ton, statt erst beim nächsten Klick zu kommen
    if (ac.state !== 'running') {
      const late = Date.now() + 2000;
      return void ac.resume().then(() => Date.now() < late && ac.state === 'running' && beep(), () => {});
    }
    [0, 0.25, 0.5].forEach((d) => {
      const o = ac.createOscillator(), g = ac.createGain();
      o.frequency.value = 880;
      g.gain.setValueAtTime(0.0001, ac.currentTime + d);
      g.gain.exponentialRampToValueAtTime(0.3, ac.currentTime + d + 0.02);
      g.gain.exponentialRampToValueAtTime(0.0001, ac.currentTime + d + 0.2);
      o.connect(g).connect(ac.destination);
      o.start(ac.currentTime + d);
      o.stop(ac.currentTime + d + 0.22);
    });
  } catch {}
}

function renderTimer() {
  const t = app.session.timer;
  timerWidget.classList.toggle('hidden', !t);
  playMusic(!!(t?.music && t.running && timerRemaining(t) > 0));
  if (!t) return;
  const rem = timerRemaining(t);
  if (!timerWidget.firstChild) {
    timerWidget.append(
      ...existing(h('span', { class: 'timer-icon', html: ICONS.timer }),
      h('span', { class: 'timer-time' }),
      h('button', { class: 'icon-btn small timer-steer', title: T('+1 Minute'), onclick: () => {
        const c = app.session.timer;
        if (!c) return;
        if (c.running) setTimer({ ...c, endsAt: Math.max(c.endsAt, now()) + 60000, duration: c.duration + 60000 });
        else setTimer({ ...c, remaining: c.remaining + 60000, duration: c.duration + 60000 });
      } }, '+1'),
      h('button', { class: 'icon-btn small timer-steer timer-pp' }),
      h('button', { class: 'icon-btn small timer-steer', title: T('Timer beenden'), html: ICONS.stop, onclick: () => setTimer(null) })),
    );
  }
  timerWidget.querySelector('.timer-time').textContent = fmt(rem);
  // Eine Moderation sperrt und gibt frei, ohne dass die Seite neu lädt
  const steer = !app.viewOnly && !toolsReserved();
  for (const b of timerWidget.querySelectorAll('.timer-steer')) b.classList.toggle('hidden', !steer);
  let mute = timerWidget.querySelector('.timer-mute');
  if (!t.music) mute?.remove();
  else {
    if (!mute) {
      mute = h('button', { class: 'icon-btn small timer-mute', onclick: () => { muteMusic(!musicMuted()); renderTimer(); } });
      timerWidget.querySelector('.timer-time').after(mute);
    }
    const label = musicMuted() ? T('Musik für mich einschalten') : T('Musik für mich ausschalten');
    if (mute.title !== label) {
      mute.title = label;
      mute.setAttribute('aria-label', label);
      mute.innerHTML = musicMuted() ? ICONS.musicOff : ICONS.music;
    }
  }
  const pp = timerWidget.querySelector('.timer-pp');
  const live = t.running && rem > 0; // Abgelaufen gibt es nichts mehr anzuhalten
  const label = live ? T('Pausieren') : rem > 0 ? T('Fortsetzen') : T('Neu starten');
  // Nur bei einer Änderung: Tauscht das Symbol zwischen Drücken und Loslassen, ist es kein Klick mehr
  if (pp.title !== label) {
    pp.title = label;
    pp.innerHTML = live ? ICONS.pause : ICONS.play;
  }
  pp.onclick = () => {
    const c = app.session.timer;
    if (c.running && timerRemaining(c) > 0) setTimer({ ...c, running: false, remaining: timerRemaining(c) });
    else if (!c.running && c.remaining > 0) setTimer({ ...c, running: true, endsAt: now() + c.remaining });
    else startTimer(c.duration);
  };
  const done = t.running && rem <= 0;
  timerWidget.classList.toggle('done', done || (!t.running && rem <= 0));
  timerWidget.classList.toggle('warn', t.running && rem > 0 && rem < 10000);
  if (live) ticking = t.endsAt;
  // Nur wer ihn hat laufen sehen, hört das Ende: Beim späteren Öffnen des Boards ist es keine Nachricht mehr
  if (done && ticking === t.endsAt && beepedFor !== t.endsAt) {
    beepedFor = t.endsAt;
    beep();
    toast(T('⏰ Die Zeit ist abgelaufen!'), 4000);
  }
}

setInterval(() => app.session.timer && renderTimer(), 250);

function openTimerMenu(anchor) {
  const custom = h('input', { 'aria-label': T('Minuten'), type: 'number', min: 1, max: 180, value: 5, style: { width: '64px' } });
  const music = h('input', { type: 'checkbox', checked: !!app.session.timer?.music, 'data-key': 'music' });
  popover(anchor, h('div', { class: 'timer-pop' },
    h('div', { class: 'pop-title' }, T('Timer für alle starten')),
    h('div', { class: 'row wrap' }, [1, 2, 3, 5, 10, 15, 30].map((m) => h('button', { class: 'btn small', onclick: () => { startTimer(m * 60000, music.checked); closePop(); } }, m + T(' Min')))),
    h('div', { class: 'row', style: { marginTop: '10px' } }, custom, h('span', {}, T('Minuten')), h('button', { class: 'btn primary small', onclick: () => {
      const m = Math.max(1, Math.min(180, Number(custom.value) || 5));
      startTimer(m * 60000, music.checked);
      closePop();
    } }, T('Start'))),
    h('label', { class: 'check', style: { marginTop: '10px' } }, music, T('Leise Hintergrundmusik (jede Person kann sie für sich ausschalten)')),
    app.session.timer ? h('button', { class: 'btn small danger', style: { marginTop: '10px' }, onclick: () => { setTimer(null); closePop(); } }, T('Timer beenden')) : null));
}

/* ================================================================== */
/* Abstimmung                                                          */
/* ================================================================== */

const banner = $('#voting-banner');
const layerVotes = $('#layer-votes');
let hideResults = false;

function myVotesUsed(v) {
  return Object.values(v.votes || {}).reduce((s, m) => s + (m[app.user.id] || 0), 0);
}

export function setVoting(v) {
  if (!mayChangeSession()) return;
  // „Für mich pausieren“ gilt nur für die Abstimmung, in der es gewählt wurde
  const was = app.session.voting;
  if (v?.active && !(was?.active && was.startedAt === v.startedAt)) app.voteMode = true;
  app.session.voting = v;
  app.sync.op({ op: 'voting', voting: v });
  renderVoting();
}

// Eine laufende Abstimmung beenden nur, wer sie gestartet hat oder das Board leitet (prüft auch der Server)
const mayEndVoting = (v) => !app.viewOnly && (leads(v.byId) || String(app.session.retro?.active && app.session.retro.byId) === String(app.user.id));

function openVotingMenu(anchor) {
  const v = app.session.voting;
  if (v && v.active) {
    if (!mayEndVoting(v)) return toast(T('Die Abstimmung beendet, wer sie gestartet hat.'), 4000);
    menu(anchor, [
      { header: T('Abstimmung läuft') },
      { label: T('Abstimmung beenden & Ergebnisse zeigen'), icon: 'check', onClick: endVoting },
      { label: T('Abstimmung abbrechen'), icon: 'close', danger: true, onClick: async () => {
        if (await confirmDialog(T('Abstimmung abbrechen'), T('Alle abgegebenen Stimmen gehen verloren.'), T('Stimmen verwerfen'), true) && app.session.voting?.startedAt === v.startedAt) setVoting(null);
      } },
    ]);
    return;
  }
  const num = h('input', { type: 'number', min: 1, max: 50, value: 3 });
  const title = h('input', { type: 'text', maxlength: 300, placeholder: T('z. B. Welche Idee setzen wir um?') });
  const kind = h('select', { 'data-key': 'kind', onchange: () => perPerson.classList.toggle('hidden', kind.value === 'approval') },
    h('option', { value: 'dots' }, T('Punkte verteilen')), h('option', { value: 'approval' }, T('Zustimmen oder ablehnen')));
  const perPerson = h('label', {}, T('Stimmen pro Person'), num);
  // Ist genau ein Frame ausgewählt, ist wohl er gemeint
  const areas = frames().filter((f) => !f.concealed);
  const scope = h('select', { 'data-key': 'scope' }, h('option', { value: '' }, T('Ganzes Board')),
    areas.map((f) => h('option', { value: f.id, selected: app.sel.size === 1 && app.sel.has(f.id) }, f.title || T('Frame'))));
  const types = VOTE_KINDS().map(([k, l]) => h('label', { class: 'check' }, h('input', { type: 'checkbox', value: k, checked: true, 'data-type': k }), l));
  const minutes = h('input', { type: 'number', min: 1, max: 180, placeholder: '–', 'data-key': 'minutes' });
  const autoEnd = h('input', { type: 'checkbox', 'data-key': 'autoEnd' });
  const quiet = h('input', { type: 'checkbox', 'data-key': 'quiet' });
  const form = h('form', { class: 'form vote-form', onsubmit: (e) => {
    e.preventDefault();
    const boxes = types.map((l) => l.querySelector('input'));
    const chosen = boxes.filter((b) => b.checked).map((b) => b.value);
    if (!chosen.length) return toast(T('Wähle mindestens eine Elementart aus'));
    const min = Math.round(Number(minutes.value));
    setVoting({
      active: true, votesPerUser: Math.max(1, Math.min(50, Number(num.value) || 3)), kind: kind.value, votes: {}, title: title.value.trim(), by: app.user.name, byId: String(app.user.id), startedAt: Date.now(),
      ...(scope.value ? { scope: scope.value } : {}), ...(chosen.length < boxes.length ? { types: chosen } : {}),
      ...(min > 0 ? { minutes: Math.min(180, min) } : {}), ...(autoEnd.checked ? { autoEnd: true } : {}), ...(quiet.checked ? { quiet: true } : {}),
    });
    hideResults = false;
    m.close();
    toast(T('Abstimmung gestartet – klicke auf Elemente, um abzustimmen'));
  } },
  h('p', { class: 'muted' }, T('Alle Teilnehmenden können Notizen, Formen, Karten und Bilder anklicken, um Stimmen zu vergeben. Die Stimmen der anderen bleiben bis zum Ende verborgen.')),
  h('label', {}, T('Frage (optional)'), title),
  h('label', {}, T('Art der Abstimmung'), kind),
  perPerson,
  h('label', {}, T('Bereich'), scope),
  h('fieldset', { class: 'vote-types' }, h('legend', {}, T('Worüber abgestimmt wird')), types),
  h('label', {}, T('Endet nach Minuten (optional)'), minutes),
  h('label', { class: 'check' }, autoEnd, T('Endet, sobald alle Anwesenden fertig sind')),
  h('label', { class: 'check' }, quiet, T('Inkognito-Modus, solange die Abstimmung läuft')),
  h('p', { class: 'muted small' }, T('Im Inkognito-Modus sieht niemand, wer gerade da ist oder etwas ändert. Kommentare, Chat und Reaktionen sind so lange gesperrt. Ohne eigene Angabe endet die Abstimmung dann nach 60 Minuten.')),
  v && !v.active ? h('p', { class: 'muted small' }, T('Die Ergebnisse der letzten Abstimmung werden dabei verworfen.')) : null,
  h('div', { class: 'form-actions' }, h('button', { type: 'button', class: 'btn', onclick: () => m.close() }, T('Abbrechen')), h('button', { type: 'submit', class: 'btn primary' }, T('Abstimmung starten'))));
  const m = modal(T('Abstimmung starten'), form);
}

const VOTE_KINDS = () => [['sticky', T('Notizen')], ['card', T('Karten')], ['shape', T('Formen')], ['text', T('Texte')], ['image', T('Bilder')], ['file', T('Dateien')], ['link', T('Linkkarten')], ['table', T('Tabellen')], ['code', T('Code-Blöcke')], ['doc', T('Dokumente')], ['emoji', T('Sticker')]];

function endVoting() {
  const v = app.session.voting;
  if (!v) return;
  setVoting({ ...v, active: false, endedAt: Date.now() });
  hideResults = false;
  openResults();
}

// Die abgegebenen Stimmen bleiben, „fertig“ beginnt von vorn
function reopenVoting() {
  const v = app.session.voting;
  if (!v || v.active) return;
  setVoting({ ...v, active: true });
  hideResults = false;
}

// Was gerade gilt, in Worten: Bereich und Elementarten
function voteRules(v) {
  const out = [];
  if (v.scope) out.push(getEl(v.scope) ? T`nur im Frame „${getEl(v.scope).title || T('Frame')}“` : T('der Bereich der Abstimmung wurde gelöscht'));
  if (v.types) out.push(VOTE_KINDS().filter(([k]) => v.types.includes(k)).map(([, l]) => l).join(', '));
  return out.join(' · ');
}

function openResults() {
  if (!app.session.voting) return;
  showSidePanel('votes');
}

// Ergebnis als Tabelle, nach Stimmen sortiert. Privates und Verborgenes bleibt wie in jedem Export außen vor.
function voteResult() {
  const { usable } = exportable();
  // Plätze erst danach: Eine Lücke verriete, dass etwas fehlt
  const ranked = withRanks(votedElements(app.session.voting).filter((r) => usable(r.el) && !r.el.concealed));
  if (!ranked.length) toast(T('Nichts zu exportieren'));
  return ranked.length ? voteTable(ranked, elementLabel) : null;
}

function exportVotes() {
  const rows = voteResult();
  if (!rows) return;
  download(safeName(`${app.name}_${T('Abstimmung')}`) + '.csv', new Blob([toCsv(rows, DELIM)], { type: 'text/csv;charset=utf-8' }));
  toast(T('Abstimmungsergebnis als CSV exportiert'));
}

function votesToBoard() {
  const rows = voteResult();
  if (!rows) return;
  const title = app.session.voting.title;
  // Eine Notiz, die mit = beginnt, ist hier Text und keine Formel
  const cells = rows.map((r) => r.map((v) => (String(v).startsWith('=') ? `'${v}` : String(v))));
  placeTable(cells.slice(0, 200), { outcome: true });
  if (cells.length > 200) return toast(T`Als Tabelle eingefügt: die ersten 199 von ${cells.length - 1} Einträgen. Der CSV-Export enthält alle.`, 7000);
  toast(title ? T`Ergebnis von „${title}“ als Tabelle eingefügt` : T('Ergebnis als Tabelle eingefügt'));
}

// Gleich viele Stimmen, gleicher Platz: 1, 1, 3
function withRanks(rows) {
  rows.forEach((r, i) => (r.rank = i && rows[i - 1].n === r.n && rows[i - 1].yes === r.yes ? rows[i - 1].rank : i + 1));
  return rows;
}

function votedElements(v) {
  const rows = Object.entries(v?.votes || {}).map(([id, m]) => ({ id, el: getEl(id), ...tally(m), approval: v.kind === 'approval' })).filter((r) => r.el);
  // Bei Punkten ist yes die Zahl der Personen: Dort zählt nur die Summe
  if (v?.kind !== 'approval') rows.forEach((r) => (r.yes = r.no = 0));
  return withRanks(rows.sort((a, b) => b.n - a.n || b.yes - a.yes));
}

const nameOf = (el) => String(el.text || el.title || el.char || el.name || elementLabel(el)).replace(/\s+/g, ' ').trim();

// Ergebnis als Bild (PNG), im Browser gezeichnet. Es enthält dasselbe wie der CSV-Export: keine privaten und verborgenen Elemente.
const IMAGE_ROWS = 100;
async function voteImage() {
  const { usable } = exportable();
  const rows = withRanks(votedElements(app.session.voting).filter((r) => usable(r.el) && !r.el.concealed));
  if (!rows.length) return toast(T('Nichts zu exportieren'));
  const list = rows.slice(0, IMAGE_ROWS), v = app.session.voting;
  const W = 1000, H = 44, top = 96, foot = rows.length > list.length ? 40 : 16, scale = 2;
  const c = document.createElement('canvas');
  c.width = W * scale;
  c.height = (top + list.length * H + foot) * scale;
  const g = c.getContext('2d');
  const write = (text, x, y, font, color, max, align = 'left') => {
    g.font = `${font} ${FONT}`;
    g.fillStyle = color;
    g.textAlign = align;
    let t = [...text];
    if (g.measureText(text).width > max) {
      while (t.length > 1 && g.measureText(t.join('') + '…').width > max) t = t.slice(0, Math.min(t.length - 1, Math.ceil(t.length * 0.95)));
      t.push('…');
    }
    g.fillText(t.join(''), x, y);
  };
  g.scale(scale, scale);
  g.fillStyle = '#ffffff';
  g.fillRect(0, 0, W, c.height);
  write(v.title || T('Abstimmungsergebnis'), 24, 44, 'bold 26px', '#1a1a1a', W - 48);
  write(app.name || '', 24, 72, '15px', '#495057', W - 48);
  const max = Math.max(1, ...list.map((r) => (r.approval ? r.yes + r.no : r.n)));
  list.forEach((r, i) => {
    const y = top + i * H, bar = 340;
    write(String(r.rank), 48, y + 27, 'bold 16px', '#495057', 40, 'right');
    write(nameOf(r.el), 64, y + 27, '16px', '#1a1a1a', 430);
    const part = (n, x, color) => {
      g.fillStyle = color;
      g.fillRect(x, y + 10, (n / max) * bar, 24);
      return x + (n / max) * bar;
    };
    if (r.approval) part(r.no, part(r.yes, 510, '#2f9e44'), '#e03131');
    else part(r.n, 510, '#4262ff');
    write(r.approval ? `👍 ${r.yes}  👎 ${r.no}` : String(r.n), W - 24, y + 27, 'bold 16px', '#1a1a1a', 120, 'right');
  });
  if (rows.length > list.length) write(T`… und ${rows.length - list.length} weitere`, 64, top + list.length * H + 24, '15px', '#495057', W - 100);
  const blob = await new Promise((res) => c.toBlob(res, 'image/png'));
  if (!blob) return toast(T('Das Bild ließ sich nicht erzeugen'));
  download(safeName(`${app.name}_${T('Abstimmung')}`) + '.png', blob);
  toast(T('Abstimmungsergebnis als Bild gespeichert'));
}

app.on('renderVotesPanel', (side, close) => {
  const v = app.session.voting;
  side.append(h('div', { class: 'side-head' }, h('h3', {}, T('Abstimmungsergebnis')), h('span', { class: 'spacer' }), close));
  if (!v) {
    side.append(h('p', { class: 'muted pad' }, T('Keine Abstimmung vorhanden.')));
    return;
  }
  if (v.title) side.append(h('p', { class: 'pad' }, h('b', {}, v.title)));
  if (v.active) {
    side.append(h('p', { class: 'muted pad' }, T('Die Abstimmung läuft noch. Ergebnisse erscheinen nach dem Beenden.')));
    return;
  }
  const rows = votedElements(v);
  const total = rows.reduce((s, r) => s + r.n, 0);
  side.append(h('p', { class: 'muted pad small' }, v.kind === 'approval' ? T`${rows.length} Elemente bewertet` : T`${total} Stimmen auf ${rows.length} Elemente verteilt`));
  const max = Math.max(1, ...rows.map((r) => (r.approval ? r.yes + r.no : r.n)));
  rows.forEach((r) => {
    const label = r.el.text || r.el.title || r.el.char || r.el.name || elementLabel(r.el);
    side.append(h('button', { type: 'button', class: 'vote-row', onclick: () => {
      setSelection([r.id]);
      fitTo(bounds(r.el), { maxZ: 1.2, pad: 160 });
    } },
    h('span', { class: 'vote-rank' }, r.rank),
    h('span', { class: 'vote-swatch', style: { background: r.el.fill || r.el.color || '#ddd' } }),
    h('span', { class: 'vote-label' }, String(label).slice(0, 80)),
    h('span', { class: 'vote-bar' }, h('span', { style: { width: ((r.approval ? r.yes : r.n) / max) * 100 + '%' } }), r.approval ? h('span', { class: 'no', style: { width: (r.no / max) * 100 + '%' } }) : null),
    h('b', { class: 'vote-n' }, r.approval ? `👍 ${r.yes} 👎 ${r.no}` : r.n)));
  });
  if (rows.length && app.canCopy) {
    side.append(h('div', { class: 'side-actions' },
      h('button', { class: 'btn small', onclick: exportVotes }, T('Als CSV exportieren')),
      h('button', { class: 'btn small', onclick: voteImage }, T('Als Bild speichern')),
      app.viewOnly ? null : h('button', { class: 'btn small', onclick: votesToBoard }, T('Als Tabelle aufs Board'))));
  }
  side.append(h('div', { class: 'side-actions' },
    h('button', { class: 'btn small', onclick: () => { hideResults = true; toggleSidePanel('votes'); renderVotes(); } }, T('Ausblenden')),
    mayEndVoting(v) && !toolsReserved() ? h('button', { class: 'btn small', onclick: () => { toggleSidePanel('votes'); reopenVoting(); } }, T('Wieder öffnen')) : null,
    app.viewOnly || toolsReserved() ? null : h('button', { class: 'btn small danger', onclick: async () => {
      if (!(await confirmDialog(T('Ergebnisse löschen'), T('Die Ergebnisse dieser Abstimmung verschwinden für alle.'), T('Löschen'), true)) || app.session.voting?.startedAt !== v.startedAt) return;
      setVoting(null);
      if (currentSidePanel() === 'votes') toggleSidePanel('votes');
    } }, T('Ergebnisse löschen'))));
});

// Restzeit, solange die Abstimmung von selbst endet
const voteTime = (v) => (v.endsAt ? fmt(Math.max(0, v.endsAt - now())) : '');
setInterval(() => {
  const box = banner.querySelector('.vote-time');
  if (box && app.session.voting?.active) box.textContent = voteTime(app.session.voting);
}, 500);

const sendDone = (done) => app.sync.op({ op: 'voteDone', done });

function renderVoting() {
  const v = app.session.voting;
  const active = v && v.active;
  banner.classList.toggle('hidden', !active);
  stage.classList.toggle('voting', !!(active && app.voteMode));
  if (active) {
    const left = v.votesPerUser - myVotesUsed(v);
    const approval = v.kind === 'approval';
    const mine = Object.values(v.votes || {}).filter((m) => m[app.user.id]).length;
    const rules = voteRules(v);
    const focused = banner.contains(document.activeElement) ? document.activeElement.dataset.key : null;
    banner.innerHTML = '';
    append(banner,
      h('span', { html: ICONS.vote }),
      h('span', {}, h('b', {}, v.title || T('Abstimmung läuft')), ' · ',
        approval ? (mine === 1 ? T('1 Element bewertet') : T`${mine} Elemente bewertet`) : left > 0 ? T`Noch ${left} von ${v.votesPerUser} Stimmen` : T('Alle Stimmen vergeben'),
        v.endsAt ? h('span', { class: 'vote-clock' }, ' · ', h('span', { class: 'vote-time' }, voteTime(v))) : null,
        rules ? h('span', { class: 'small banner-detail' }, ` · ${rules}`) : null,
        h('span', { class: 'muted small banner-detail' }, approval ? T('  (Klick wechselt: zustimmen, ablehnen, keine Stimme)') : T('  (Klick = Stimme, Minus an der Stimme = zurücknehmen)'))),
      // Wirkt nur im eigenen Browser: Klicks wählen wieder aus, statt abzustimmen
      h('button', { class: 'btn small banner-detail', 'data-key': 'pause', title: T('Gilt nur für dich: Klicks wählen wieder aus, statt abzustimmen'), onclick: () => { app.voteMode = !app.voteMode; renderVoting(); } }, app.voteMode ? T('Für mich pausieren') : T('Abstimmen')),
      v.present ? h('span', { class: 'small vote-done-count banner-detail' }, T`${v.doneCount || 0} von ${v.present} fertig`) : null,
      app.archived ? null : h('button', { class: 'btn small' + (v.mineDone ? ' active' : ''), 'data-key': 'done', 'aria-pressed': String(!!v.mineDone), onclick: () => sendDone(!v.mineDone) }, v.mineDone ? T('✓ Fertig') : T('Ich bin fertig')),
      mayEndVoting(v) ? h('button', { class: 'btn small primary', 'data-key': 'end', onclick: endVoting }, T('Beenden')) : null,
    );
    foldable(banner, 'voting', !mayEndVoting(v));
    if (focused) banner.querySelector(`[data-key="${focused}"]`)?.focus();
  }
  renderVotes();
  app.emit('voting');
  if (currentSidePanel() === 'votes') renderSidePanel();
}

function renderVotes() {
  const v = app.session.voting;
  if (!v || (!v.active && hideResults)) {
    layerVotes.innerHTML = '';
    return;
  }
  const z = app.view.z;
  const approval = v.kind === 'approval';
  let out = '';
  // Bereich der laufenden Abstimmung
  const area = v.active && v.scope && getEl(v.scope);
  if (area && !area.hidden && !isFolded(area.id)) out += `<rect class="vote-scope" x="${area.x}" y="${area.y}" width="${area.w}" height="${area.h}" fill="none" stroke="#4262ff" stroke-width="${3 / z}" stroke-dasharray="${10 / z} ${6 / z}" pointer-events="none"/>`;
  for (const [id, m] of Object.entries(v.votes || {})) {
    const el = getEl(id);
    // In einem eingeklappten Mindmap-Ast schwebte die Zahl über einer leeren Stelle
    if (!el || isFolded(id)) continue;
    const sum = tally(m);
    const mine = m[app.user.id] || 0;
    if (!(v.active ? mine : sum.voters)) continue;
    const b = bounds(el);
    const r = 14 / z;
    const cx = b.x + b.w - r * 0.3, cy = b.y + r * 0.3;
    if (approval && !v.active) {
      const text = `👍 ${sum.yes}  👎 ${sum.no}`, w = r * (3 + text.length * 0.42);
      out += `<g class="vote-result"><rect x="${cx + r - w}" y="${cy - r}" width="${w}" height="${r * 2}" rx="${r}" fill="#fff" stroke="#495057" stroke-width="${2 / z}"/><text x="${cx + r - w / 2}" y="${cy + 5 / z}" text-anchor="middle" font-family="${esc(FONT)}" font-weight="bold" font-size="${13 / z}" fill="#1a1a1a">${text}</text></g>`;
      continue;
    }
    const color = v.active ? (approval ? (mine > 0 ? '#2f9e44' : '#e03131') : '#4262ff') : '#e8590c';
    out += `<g><circle cx="${cx}" cy="${cy}" r="${r}" fill="${color}" stroke="#fff" stroke-width="${2 / z}"/><text x="${cx}" y="${cy + 5 / z}" text-anchor="middle" font-family="${esc(FONT)}" font-weight="bold" font-size="${14 / z}" fill="#fff">${approval ? (mine > 0 ? '👍' : '👎') : v.active ? mine : sum.n}</text></g>`;
    // Zurücknehmen ohne Alt-Taste, also auch mit dem Finger
    if (v.active && app.voteMode) {
      const mx = cx - r * 2.4, bar = r * 0.9;
      out += `<g class="vote-minus" data-unvote="${esc(id)}" role="button" aria-label="${esc(T('Stimme zurücknehmen'))}"><title>${esc(T('Stimme zurücknehmen'))}</title><circle cx="${mx}" cy="${cy}" r="${r}" fill="#fff" stroke="#4262ff" stroke-width="${2 / z}"/><rect x="${mx - bar / 2}" y="${cy - 1.5 / z}" width="${bar}" height="${3 / z}" fill="#4262ff"/></g>`;
    }
  }
  layerVotes.innerHTML = out;
}

app.on('render', renderVotes);
app.on('view', renderVotes);

// take: die eigene Stimme ganz zurücknehmen (Minus am Element)
function castVote(elId, delta, take = false) {
  const v = app.session.voting;
  if (!v || !v.active) return;
  if (v.kind === 'approval') {
    const cur = v.votes?.[elId]?.[app.user.id] || 0;
    return app.sync.op({ op: 'vote', elId, value: take ? 0 : nextApproval(cur, delta) });
  }
  if (delta > 0 && myVotesUsed(v) >= v.votesPerUser) return toast(T('Du hast alle Stimmen vergeben (das Minus an einer Stimme nimmt sie zurück)'));
  app.sync.op({ op: 'vote', elId, delta });
}
app.on('vote', castVote);

// Mit der Tastatur: + und − am ausgewählten Element. Die Ansage nennt das Ergebnis, die Marke allein wäre nicht zu hören.
app.on('key', (e) => {
  const v = app.session.voting;
  if (!v?.active || !app.voteMode || e.ctrlKey || e.metaKey || e.altKey || !['+', '-'].includes(e.key) || app.sel.size !== 1) return;
  const el = getEl([...app.sel][0]);
  const mine = v.votes?.[el?.id]?.[app.user.id] || 0;
  if (!votable(v, el, getEl) && !(mine && e.key === '-')) return;
  e.preventDefault();
  if (v.kind === 'approval') {
    const value = e.key === '+' ? (mine === 1 ? 0 : 1) : mine === -1 ? 0 : -1;
    app.sync.op({ op: 'vote', elId: el.id, value });
    return toast(value > 0 ? T('Zugestimmt') : value < 0 ? T('Abgelehnt') : T('Stimme zurückgenommen'), 1500);
  }
  if (e.key === '-' && !mine) return;
  if (e.key === '+' && myVotesUsed(v) >= v.votesPerUser) return castVote(el.id, 1);
  castVote(el.id, e.key === '+' ? 1 : -1);
  toast(e.key === '+' ? T('Stimme vergeben') : T('Stimme zurückgenommen'), 1500);
});

/* ================================================================== */
/* Präsentationsmodus                                                  */
/* ================================================================== */

let present = null;
const pbar = $('#present-bar');
// Wer einer Präsentation für alle zusieht: { key, own: „Selbst umsehen“ gewählt, following: reduzierte Ansicht aktiv }
let audience = null;
let ownWay = null; // startedAt der Präsentation, bei der jemand „Selbst umsehen“ gewählt hat

app.on('present', (startId) => startPresentation(startId));

// Ohne Frames gibt es keine Folien: Die Wahl bleibt stehen, bis jemand sie getroffen hat
function askWithoutFrames() {
  const content = [...app.els.values()].filter((e) => !e.hidden);
  const m = modal(T('Keine Folien vorhanden'), h('div', { class: 'form' },
    h('p', {}, app.viewOnly ? T('Auf diesem Board gibt es noch keine Frames. Du kannst das ganze Board als eine Ansicht zeigen.') : T('Frames werden zu Folien. Lege einen an oder zeige das ganze Board als eine Ansicht.')),
    h('div', { class: 'form-actions' },
      h('button', { type: 'button', class: 'btn', onclick: () => m.close() }, T('Abbrechen')),
      app.viewOnly ? null : h('button', { type: 'button', class: 'btn', onclick: () => {
        m.close();
        setTool('frame');
        toast(T('Ziehe den Frame auf dem Board auf'), 4000);
      } }, T('Frame anlegen')),
      h('button', { type: 'button', class: 'btn primary', disabled: !content.length, onclick: () => {
        m.close();
        const r = unionRect(content.map(bounds));
        startPresentation(null, [{ id: null, title: T('Ganzes Board'), ...r }]);
      } }, T('Ganzes Board zeigen')))));
}

function startPresentation(startId, slides) {
  const all = slides || frames();
  const list = all.filter((f) => !f.slideOff);
  if (audience?.following) return;
  if (!all.length) return askWithoutFrames();
  if (!list.length) return toast(T('Alle Folien sind ausgeblendet. Einblenden lassen sie sich im Panel „Frames“ und im Kontextmenü.'), 5000);
  // Von einer ausgeblendeten Folie aus geht es mit der nächsten sichtbaren weiter, hinter der letzten bleibt es bei dieser
  const from = all.findIndex((f) => f.id === startId);
  if (from >= 0 && all[from].slideOff) startId = (all.slice(from).find((f) => !f.slideOff) || list.at(-1)).id;
  // Dieselbe Regel wie „Alle folgen mir“. Läuft schon eine Präsentation für alle, bleibt nur die eigene.
  const had = here(list);
  if (app.viewOnly || toolsReserved() || audience) return beginPresentation(startId, list, false, had);
  const pick = (shared) => {
    m.close();
    beginPresentation(startId, list, shared, had);
  };
  const m = modal(T('Für alle präsentieren?'), h('div', { class: 'form' },
    h('p', {}, T('Bei „Für alle“ folgen alle Teilnehmenden automatisch deinen Folien. Sie können sich jederzeit selbst umsehen.')),
    h('div', { class: 'form-actions' },
      h('button', { type: 'button', class: 'btn', onclick: () => pick(false) }, T('Nur für mich')),
      h('button', { type: 'button', class: 'btn primary', onclick: () => pick(true) }, T('Für alle')))));
}

// Folien, deren Frame es auf dem Board gibt
const here = (list) => new Set(list.filter((f) => f.id && getEl(f.id)).map((f) => f.id));

function beginPresentation(startId, all, shared, had) {
  // Während der Frage „Für alle präsentieren?“ kann ein Frame gelöscht worden sein
  const list = all.filter((f) => !had.has(f.id) || getEl(f.id));
  if (!list.length) return toast(T('Der gezeigte Frame wurde gelöscht.'), 5000);
  finishEdit();
  setSelection([]);
  setTool('select');
  openPresentation({ list, i: Math.max(0, list.findIndex((f) => f.id === startId)), shared, live: false, sent: -1, all, had });
}

// Standardansicht im Fokus (start-view.js): eine einzige Folie, nur für mich und ohne Vollbild. Sie endet, sobald es den Frame für mich nicht mehr gibt
// oder jemand für alle präsentiert.
export function focusFrame(f) {
  if (present || audience) return;
  setTool('select');
  openPresentation({ list: [f], i: 0, shared: false, live: false, sent: -1, focus: true });
}
app.on('render', () => {
  const f = present?.focus && getEl(present.list[0].id);
  if (present?.focus && (!f || f.hidden)) stopPresentation();
});

function openPresentation(state) {
  present = { all: state.list, had: here(state.list), ...state };
  document.body.classList.add('presenting');
  if (!state.focus) document.documentElement.requestFullscreen?.().catch(() => {});
  showSlide();
  app.emit('presenting');
}

const mask = $('#present-mask');

const slideRect = () => {
  if (present) return getEl(present.list[present.i].id) || present.list[present.i];
  if (!audience?.following) return null;
  const s = app.session.presentation?.slide;
  return s ? (s.id && getEl(s.id)) || s : null;
};

// Verschiebt, vergrößert oder löscht jemand den gezeigten Frame, zieht der Ausschnitt mit bzw. geht es mit der nächsten Folie weiter
let slideAt = '', slideLate = false;
for (const ev of ['pointerup', 'pointercancel']) window.addEventListener(ev, () => {
  if (slideLate) scheduleRender();
  slideLate = false;
});
app.on('render', () => {
  if (!present && !audience?.following) return void (slideAt = '');
  if (present && !present.focus) {
    // Gelöschte Frames fallen weg und kommen mit dem Rückgängigmachen wieder
    const list = present.all.filter((s) => !present.had.has(s.id) || getEl(s.id));
    if (!list.length) {
      stopPresentation();
      return toast(T('Der gezeigte Frame wurde gelöscht.'), 5000);
    }
    if (list.length !== present.list.length || list.some((s, i) => s !== present.list[i])) {
      if (gestureActive()) return void (slideLate = true);
      const s = present.list[present.i], at = list.indexOf(s);
      if (at < 0) clearSlideSpot();
      present.i = at < 0 ? Math.min(present.list.slice(0, present.i).filter((x) => list.includes(x)).length, list.length - 1) : at;
      present.list = list;
      present.sent = Infinity; // Die Nummer kann dieselbe sein, die Folie oder ihre Zahl ist eine andere
      return showSlide(at < 0);
    }
  }
  const f = slideRect();
  if (!f) return;
  const now = [f.id, f.x, f.y, f.w, f.h].join(), moved = slideAt && slideAt !== now && slideAt.split(',')[0] === String(f.id);
  // Zieht man selbst daran, liefe die Ansicht unter dem Zeiger weg: erst nach dem Loslassen
  if (moved && gestureActive()) return void (slideLate = true);
  slideAt = now;
  // Nur nachführen: Ein ersetzter Knopf der Leiste verlöre den Klick, während jemand am Frame zieht
  if (moved) present ? fitSlide(f) : showAudienceSlide();
});

function positionMask() {
  const f = slideRect();
  if (!f) return;
  const p1 = toScreen(f.x, f.y), p2 = toScreen(f.x + f.w, f.y + f.h);
  Object.assign(mask.style, { left: p1.x + 'px', top: p1.y + 'px', width: p2.x - p1.x + 'px', height: p2.y - p1.y + 'px' });
}

app.on('view', positionMask);

const fitSlide = ({ x, y, w, h }) => fitTo({ x, y, w, h }, { pad: 24, maxZ: 8 });

// fit: Ausschnitt einpassen. Fällt nur eine andere Folie weg, bleibt er, wie er ist
function showSlide(fit = true) {
  if (!present) return;
  const f = present.list[present.i];
  const el = getEl(f.id) || f;
  mask.classList.remove('hidden');
  if (fit) fitSlide(el);
  pbar.innerHTML = '';
  append(pbar, present.focus ? [
    h('span', {}, el.title || T('Frame')),
    h('button', { class: 'btn small', id: 'btn-whole-board', onclick: stopPresentation }, T('Ganzes Board öffnen')),
  ] : [
    h('button', { class: 'icon-btn', title: T('Zurück (←)'), html: ICONS.chevLeft, disabled: present.i === 0, onclick: () => go(-1) }),
    h('span', {}, `${present.i + 1} / ${present.list.length} · ${el.title || T('Frame')}`),
    h('button', { class: 'icon-btn', title: T('Weiter (→)'), html: ICONS.chevRight, disabled: present.i === present.list.length - 1, onclick: () => go(1) }),
    mayReadNotes() && f.id ? h('button', { class: 'icon-btn', id: 'btn-presenter', 'aria-label': T('Vortragsfenster mit Notizen öffnen'), title: T('Vortragsfenster mit Notizen öffnen'), html: ICONS.file, onclick: () => openPresenter(notesState()) }) : null,
    present.shared ? h('button', { class: 'icon-btn', id: 'btn-handover', 'aria-label': T('Präsentation übergeben'), title: T('Präsentation übergeben'), html: ICONS.users, onclick: (e) => openHandover(e.currentTarget) }) : null,
    h('button', { class: 'icon-btn', id: 'btn-spot', 'aria-label': T('Bereich hervorheben'), title: T('Bereich hervorheben'), 'aria-pressed': String(!!present.spot), html: ICONS.spotlight, onclick: toggleSlideSpot }),
    // Das Vortragsfenster beendet in manchen Browsern den Vollbildmodus
    !document.fullscreenElement && document.documentElement.requestFullscreen ? h('button', { class: 'icon-btn', 'aria-label': T('Vollbild'), title: T('Vollbild'), html: ICONS.fit, onclick: () => document.documentElement.requestFullscreen().catch(() => {}) }) : null,
    h('button', { class: 'icon-btn', title: T('Beenden (Esc)'), html: ICONS.close, onclick: stopPresentation }),
  ]);
  pbar.classList.remove('hidden');
  if (!present.focus) showNotes(notesState());
  wakeBar();
  // Beim Einpassen nach einer Größenänderung bleibt die Folie dieselbe: Das Publikum braucht dann nichts
  if (present.shared && present.sent !== present.i) {
    app.sync.op({ op: 'presentation', action: present.sent < 0 ? 'start' : 'slide', slide: { id: f.id || null, i: present.i, n: present.list.length, x: el.x, y: el.y, w: el.w, h: el.h } });
    present.sent = present.i;
  }
}

// Hervorgehobener Bereich auf der Folie: für alle, wenn alle folgen, sonst nur hier. Mit der nächsten Folie entfällt er.
function clearSlideSpot() {
  if (!present?.spot) return;
  if (present.spot === 'all') setSpotlight(null);
  else localSpotlight(null);
  present.spot = null;
}

async function toggleSlideSpot() {
  if (present.spot) {
    clearSlideSpot();
    return showSlide();
  }
  const area = await pickArea();
  if (!area || !present) return;
  present.spot = present.shared ? 'all' : 'me';
  if (present.shared) setSpotlight(area);
  else localSpotlight(area);
  showSlide();
}

// An wen? Anwesende, die selbst präsentieren dürften. Der Server prüft es noch einmal.
function openHandover(anchor) {
  const people = [...app.peers.values()].filter((p) => ['editor', 'owner'].includes(p.role) && !p.away);
  menu(anchor, [
    { header: T('Präsentation übergeben an') },
    ...(people.length ? people.map((p) => ({ label: p.name, icon: 'users', onClick: () => {
      // Eine Hervorhebung auf dieser Folie gehört zu mir: Die nächste Person wüsste nichts von ihr
      clearSlideSpot();
      app.sync.op({ op: 'presentation', action: 'handover', to: p.clientId });
    } }))
      : [{ label: T('Gerade ist niemand da, der das Board bearbeiten darf'), disabled: true }]),
  ], { placement: 'top' });
}

// Mir wurde übergeben: gleiche Folie, meine eigene Folienliste (Titel und verborgene Frames sieht jede Person anders)
let takenAt = 0;
function takeOver(p) {
  if (!p.from || !p.at || p.at === takenAt) return;
  takenAt = p.at;
  endAudience();
  finishEdit();
  closePop();
  setSelection([]);
  setTool('select');
  const s = p.slide;
  const list = s.id ? frames().filter((f) => !f.slideOff || f.id === s.id) : [{ id: null, title: T('Ganzes Board'), x: s.x, y: s.y, w: s.w, h: s.h }];
  let i = list.findIndex((f) => f.id === s.id);
  if (i < 0) {
    list.push({ id: s.id, title: '', x: s.x, y: s.y, w: s.w, h: s.h });
    i = list.length - 1;
  }
  openPresentation({ list, i, shared: true, live: true, sent: i });
  toast(T`${p.from} hat dir die Präsentation übergeben. Mit den Pfeiltasten blätterst du weiter.`, 6000);
}

const notesState = () => ({ list: present.list, i: present.i, go, stop: stopPresentation, closed: () => present && showSlide() });

export const presenting = () => !!present;

// Interner Link in der Präsentation: Er wechselt zur Folie, auf der das Ziel liegt
export function presentElement(el) {
  const b = bounds(el), cx = b.x + b.w / 2, cy = b.y + b.h / 2;
  const slides = present.list.map((s) => getEl(s.id) || s);
  let at = slides.findIndex((s) => s.id === el.id);
  if (at < 0) {
    slides.forEach((s, i) => {
      if (cx >= s.x && cx <= s.x + s.w && cy >= s.y && cy <= s.y + s.h && (at < 0 || s.w * s.h < slides[at].w * slides[at].h)) at = i;
    });
  }
  if (at < 0 && present.focus) {
    stopPresentation();
    return app.emit('followLink', el.id);
  }
  if (at < 0) return toast(T('Das Ziel liegt auf keiner Folie dieser Präsentation'));
  const from = present.list[present.i];
  if (at === present.i) return toast(T('Das Ziel liegt auf dieser Folie'));
  present.i = at;
  showSlide();
  toast(T`Folie ${at + 1}`, 6000, { label: T('Zurück'), onClick: () => {
    const back = present ? present.list.indexOf(from) : -1;
    if (back < 0) return; // zu Ende oder inzwischen gelöscht
    present.i = back;
    showSlide();
  } });
}

// Sichtbar beim Start und nach jeder Aktivität, erst danach tritt die Leiste zurück
let barTimer = 0;
function wakeBar() {
  pbar.classList.remove('idle');
  clearTimeout(barTimer);
  barTimer = setTimeout(() => pbar.classList.add('idle'), 3000);
}
for (const ev of ['pointermove', 'pointerdown', 'keydown']) document.addEventListener(ev, () => present && wakeBar(), { passive: true });

function go(d) {
  if (!present) return;
  const to = Math.max(0, Math.min(present.list.length - 1, present.i + d));
  if (to !== present.i) clearSlideSpot();
  present.i = to;
  showSlide();
}

function stopPresentation() {
  if (!present) return;
  clearSlideSpot();
  if (present.shared) app.sync.op({ op: 'presentation', action: 'stop' });
  present = null;
  closePresenter();
  document.body.classList.remove('presenting');
  pbar.classList.add('hidden');
  mask.classList.add('hidden');
  if (document.fullscreenElement) document.exitFullscreen?.().catch(() => {});
  syncAudience();
  app.emit('presenting');
}

/* ---------------- Publikum einer Präsentation für alle ---------------- */

const AUDIENCE_OFFLINE_MS = 8000;
const PRESENTER_BEAT_MS = 20000;
const abar = h('div', { id: 'audience-bar', class: 'panel hidden', role: 'status' });
document.body.append(abar);
let waitTimer = 0, offlineTimer = 0;

const foreignPresentation = () => {
  const p = app.session.presentation;
  return p?.active && p.slide && p.clientId !== app.sync.connectionId ? p : null;
};
const presenterName = (p) => app.peers.get(p.clientId)?.name || p.by || T('Jemand');

// Niemandem etwas unter den Händen wegziehen: offene Eingaben, Dialoge und laufendes Ziehen gehen vor
function occupied() {
  const f = document.activeElement;
  return !!present || !!app.editing || gestureActive() || !!chatBox || !!f?.matches?.('input, textarea, select, [contenteditable="true"]')
    || !!document.querySelector('.modal-back, .popover, .comment-pop');
}

function leaveReduced() {
  document.body.classList.remove('audience');
  if (present) return;
  document.body.classList.remove('presenting');
  mask.classList.add('hidden');
}

function endAudience() {
  clearTimeout(waitTimer);
  waitTimer = 0;
  if (!audience) return;
  audience = null;
  leaveReduced();
  abar.classList.add('hidden');
}

function showAudienceSlide() {
  mask.classList.remove('hidden');
  const r = slideRect();
  applyFollowView({ x: r.x, y: r.y, w: r.w, h: r.h }, 24);
  positionMask();
}

function renderAudienceBar() {
  const p = foreignPresentation();
  if (!audience || !p) return;
  const name = presenterName(p);
  const s = p.slide;
  const title = s.id ? getEl(s.id)?.title || T('Frame') : T('Ganzes Board');
  const text = audience.following ? T`${name} präsentiert · ${s.i + 1} / ${s.n} · ${title}`
    : audience.own ? T`${name} präsentiert` : T`${name} präsentiert. Du folgst, sobald du hier fertig bist.`;
  const end = leads(p.byId) && !app.baseViewOnly ? h('button', { class: 'btn small', onclick: () => app.sync.op({ op: 'presentation', action: 'stop' }) }, T('Für alle beenden')) : null;
  const toggle = audience.own
    ? h('button', { class: 'btn small primary', onclick: followAgain }, T('Wieder folgen'))
    : h('button', { class: 'btn small', onclick: lookAround }, T('Selbst umsehen'));
  // Beim Warten kommt das alle 300 ms hier an: Ein ersetzter Knopf verlöre den Klick, der gerade läuft
  const sig = JSON.stringify([text, audience.own, !!end, !!app.hand]);
  if (sig === abar.dataset.sig && !abar.classList.contains('hidden')) return;
  abar.dataset.sig = sig;
  // Die Kopfzeile ist beim Zuschauen ausgeblendet, melden will man sich gerade dann
  const hand = h('button', { class: 'btn small' + (app.hand ? ' hand-on' : ''), onclick: toggleHand }, handLabel());
  const focused = abar.contains(document.activeElement) ? [...abar.querySelectorAll('button')].indexOf(document.activeElement) : -1;
  abar.replaceChildren(h('span', {}, text), toggle, hand, ...(end ? [end] : []));
  if (focused >= 0) abar.querySelectorAll('button')[focused]?.focus();
  abar.classList.remove('hidden');
}

function lookAround() {
  if (!audience) return;
  audience.own = true;
  audience.following = false;
  ownWay = audience.key;
  clearTimeout(waitTimer);
  waitTimer = 0;
  leaveReduced();
  renderAudienceBar();
}

function followAgain() {
  if (!audience) return;
  audience.own = false;
  ownWay = null;
  tryFollow();
}

function tryFollow() {
  clearTimeout(waitTimer);
  waitTimer = 0;
  if (!audience || audience.own) return renderAudienceBar();
  if (!audience.following && occupied()) {
    waitTimer = setTimeout(tryFollow, 300);
    return renderAudienceBar();
  }
  if (!audience.following) {
    audience.following = true;
    if (app.following) follow(null);
    document.body.classList.add('presenting', 'audience');
  }
  showAudienceSlide();
  renderAudienceBar();
}

function syncAudience() {
  const p = foreignPresentation();
  if (p && present?.focus) return stopPresentation(); // ruft syncAudience erneut auf
  if (!p) {
    if (audience) toast(T('Die Präsentation ist beendet'));
    return endAudience();
  }
  if (audience && audience.by !== p.clientId && audience.by !== undefined && audience.key === p.startedAt) toast(T`${presenterName(p)} präsentiert jetzt`, 4000);
  if (audience?.key !== p.startedAt) {
    endAudience();
    audience = { key: p.startedAt, own: ownWay === p.startedAt, following: false };
  }
  audience.by = p.clientId;
  tryFollow();
}

app.on('session', (kind) => {
  if (present?.focus && app.session.breakout?.mine) stopPresentation();
  if (kind !== 'all' && kind !== 'presentation') return;
  const p = app.session.presentation;
  if (present?.shared) {
    if (p?.clientId === app.sync.connectionId) present.live = true;
    else if (present.live && p?.active && p.from) {
      // Übergeben: ab jetzt im Publikum. Das eigene Ende darf die Präsentation der anderen Person nicht beenden.
      present.shared = false;
      present.spot = null;
      stopPresentation();
      toast(T`${p.by} präsentiert jetzt`, 4000);
      return;
    } else if (present.live || p?.active) {
      // Beendet, weil die Verbindung zu lange weg war oder die Leitung eingegriffen hat: Die Folien bleiben offen
      present.shared = present.live = false;
      if (present.spot === 'all') present.spot = null; // hebt der Server mit der Präsentation auf
      toast(T('Die Präsentation läuft jetzt nur noch für dich.'), 5000);
    }
  }
  else if (!present && p?.active && p.clientId === app.sync.connectionId) takeOver(p);
  syncAudience();
});
app.on('peers', renderAudienceBar);
// Abgelehnt, bevor die Präsentation lief
app.on('blocked', (why) => {
  if (['reserved', 'presenting'].includes(why) && present?.shared && !present.live) {
    clearSlideSpot();
    present.shared = false;
  }
});
// Ohne Verbindung kommt kein Ende an: Die Ansicht darf dann niemanden festhalten. Die Begrüßung nimmt wieder mit, falls es weitergeht.
function watchConnection() {
  if (!audience || (app.sync.connected && navigator.onLine)) {
    clearTimeout(offlineTimer);
    offlineTimer = 0;
    return;
  }
  // Long-Polling meldet den Ausfall bei jedem Versuch: Die Frist läuft ab dem ersten
  if (offlineTimer) return;
  offlineTimer = setTimeout(() => {
    offlineTimer = 0;
    if ((app.sync.connected && navigator.onLine) || !audience) return;
    endAudience();
    toast(T('Die Verbindung ist unterbrochen. Du bist nicht mehr in der Präsentation.'), 6000);
  }, AUDIENCE_OFFLINE_MS);
}
app.on('status', watchConnection);
// Ein Stream kann noch offen wirken, wenn das Netz längst weg ist: Darum zählt auch, was der Browser meldet
window.addEventListener('offline', watchConnection);
window.addEventListener('online', () => {
  watchConnection();
  if (app.loaded) syncAudience();
});
setInterval(() => {
  if (present?.live && app.sync.connected) app.sync.op({ op: 'presentation', action: 'beat' });
}, PRESENTER_BEAT_MS);
// Die Fläche nimmt in der reduzierten Ansicht nichts an; auch der Browser soll dabei nicht die Seite zoomen
window.addEventListener('wheel', (e) => audience?.following && e.ctrlKey && e.preventDefault(), { passive: false });

document.addEventListener('fullscreenchange', () => {
  if (!present) return;
  // Mit Vortragsfenster läuft die Präsentation auch ohne Vollbild weiter, die Leiste bietet es wieder an
  if (document.fullscreenElement || presenterOpen()) showSlide();
  else stopPresentation();
});
window.addEventListener('resize', () => {
  if (present) setTimeout(showSlide, 50);
  else if (audience?.following) setTimeout(() => audience?.following && showAudienceSlide(), 50);
});

app.on('key', (e) => {
  if (audience?.following && e.key === 'Escape') {
    e.preventDefault();
    lookAround();
  }
  if (!present) return;
  if (['ArrowRight', 'ArrowDown', 'PageDown', ' ', 'Enter'].includes(e.key)) {
    e.preventDefault();
    go(1);
  } else if (['ArrowLeft', 'ArrowUp', 'PageUp', 'Backspace'].includes(e.key)) {
    e.preventDefault();
    go(-1);
  } else if (e.key === 'Escape') {
    e.preventDefault();
    stopPresentation();
  }
});

/* ================================================================== */
/* Kollaborations-Schaltflächen in der Kopfzeile                       */
/* ================================================================== */

app.on('buildCollabTools', (box) => {
  const reactBtn = h('button', { class: 'icon-btn', 'aria-label': T('Reaktion senden'), 'data-tip': T('Reaktion senden'), html: ICONS.smile });
  reactBtn.onclick = () => popover(reactBtn, h('div', { class: 'react-row' }, REACTIONS.map((r) => h('button', { class: 'emoji-btn', onclick: () => {
    if (refusedIncognito()) return;
    showReaction(r, app.user.name);
    app.sync.signal('reaction', { emoji: r, name: app.user.name });
  } }, r))));
  box.append(reactBtn);
});

function openVote(anchor) {
  const v = app.session.voting;
  if (toolsReserved()) return v ? openResults() : reservedHint();
  if (v && !v.active && !app.viewOnly) {
    menu(anchor, [
      { label: T('Ergebnisse anzeigen'), icon: 'vote', onClick: () => { hideResults = false; renderVotes(); openResults(); } },
      mayEndVoting(v) ? { label: T('Abstimmung wieder öffnen'), icon: 'rotate', onClick: reopenVoting } : null,
      { label: T('Neue Abstimmung'), icon: 'plus', onClick: () => openVotingMenu(anchor) },
    ].filter(Boolean));
  } else if (!app.viewOnly) openVotingMenu(anchor);
  else openResults();
}

app.on('moderateItems', (list) => {
  const free = !app.viewOnly && !toolsReserved();
  const v = app.session.voting;
  if (free) list.push({ key: 'timer', order: 10, label: T('Timer'), icon: 'timer', active: !!app.session.timer, onClick: openTimerMenu });
  // Wer nicht selbst abstimmen lassen darf, sieht nur vorhandene Ergebnisse
  if (free || v) list.push({ key: 'vote', order: 20, label: T('Abstimmung'), icon: 'vote', active: !!v?.active, onClick: openVote });
});

/* ================================================================== */
/* Server-Ereignisse                                                   */
/* ================================================================== */

function showUpdateBanner(version) {
  if (document.getElementById('update-banner')) return;
  document.body.append(h('div', { id: 'update-banner', class: 'panel' },
    h('span', {}, T`vibeboard wurde auf Version ${version} aktualisiert.`),
    h('button', { class: 'btn small primary', onclick: () => location.reload() }, T('Neu laden'))));
}

// Benachrichtigung öffnen: im selben Board ohne Neuladen zum Kommentar springen
export function openNotification(n) {
  bell.markRead({ ids: [n.id] });
  if (bell.openCleanup(n)) return;
  if (n.teamId) return bell.openTeamInvite();
  if (n.workspace) return n.workspace.boardId === app.boardId && !n.workspace.member ? app.emit('openShare') : bell.openWorkspaceNotice(n);
  if (n.kind === 'access_request' && n.boardId) {
    if (n.boardId === app.boardId) app.emit('openShare');
    else location.href = `/board/${encodeURIComponent(n.boardId)}#share`;
    return;
  }
  if (n.kind.startsWith('review') && n.elementId) {
    if (n.boardId === app.boardId) app.emit('openReview', n.elementId);
    else location.href = `/board/${encodeURIComponent(n.boardId)}#review=${encodeURIComponent(n.elementId)}`;
    return;
  }
  if (n.kind.startsWith('chat_') && n.elementId) {
    if (n.boardId === app.boardId) app.emit('openChat', n.elementId);
    else location.href = `/board/${encodeURIComponent(n.boardId)}#chat=${encodeURIComponent(n.elementId)}`;
    return;
  }
  if (n.kind === 'board_news' && n.boardId) {
    if (n.boardId === app.boardId) app.emit('openNews');
    else location.href = `/board/${encodeURIComponent(n.boardId)}#news`;
    return;
  }
  if (n.boardId === app.boardId && n.kind === 'board_changes') return showSidePanel('activity');
  if (n.boardId === app.boardId && n.elementId) {
    if (location.hash === '#el=' + n.elementId) window.dispatchEvent(new HashChangeEvent('hashchange'));
    else location.hash = 'el=' + n.elementId;
  } else if (n.boardId) location.href = `/board/${encodeURIComponent(n.boardId)}${n.elementId ? '#el=' + encodeURIComponent(n.elementId) : ''}`;
}

app.on('readNotifications', (body) => bell.markRead(body));
app.on('openNotification', openNotification);

// Der Besitzer hat geändert, wer Teilnehmende verwaltet oder kopieren darf: Menüs folgen ohne Neuladen. Geprüft wird auf dem Server.
async function refreshRights() {
  try {
    app.boardMeta = await api(`/api/boards/${app.boardId}`, { quiet: true });
  } catch {
    return; // Verbindung weg: Die nächste Begrüßung holt es nach
  }
  app.canCopy = app.boardMeta.canCopy;
  app.canManage = app.boardMeta.canManage;
  app.features.ai = app.boardMeta.features?.ai;
  app.emit('rights');
}

// Wer außer mir da ist. Leer im Inkognito-Modus: Dann bleibt auch von vorher nichts stehen.
function setPeers(list) {
  app.peers.clear();
  cursorEls.forEach((c) => c.remove());
  cursorEls.clear();
  for (const p of list) app.peers.set(p.clientId, peerView(p));
  if (app.following && !app.peers.has(app.following)) app.following = null;
}

export function initCollab() {
  initFollowBoards({ follow, busy: occupied });
  const hadView = initCore();
  const s = app.sync;
  let first = true;
  s.on('hello', (msg) => {
    // Rechte haben sich geändert (z. B. Rolle angepasst) – Oberfläche neu aufbauen
    if (msg.role && !!msg.archived !== app.archived) {
      noteForNextLoad(archiveNote(msg.archived));
      return location.reload();
    }
    if (msg.role && msg.role !== app.realRole) {
      noteForNextLoad(T('Deine Rolle auf diesem Board wurde geändert.'));
      return location.reload();
    }
    if (!first) refreshRights();
    app.serverOffset = msg.serverTime - Date.now();
    for (const id of msg.mine || []) app.mine.add(id);
    setIdKey(msg.idKey);
    if (first) app.lastVisit = msg.lastVisit || null;
    // Nach einem Update des Servers: Hinweis zum Neuladen (neue Oberfläche, evtl. geänderte Schnittstellen)
    if (msg.version) {
      if (app.serverVersion && app.serverVersion !== msg.version) showUpdateBanner(msg.version);
      app.serverVersion = app.serverVersion || msg.version;
    }
    const drafts = [...app.els.values()].filter((e) => e.draft);
    const before = new Map(app.els);
    app.sync.shown = getEl;
    app.sync.catchUp(msg); // Editor und Offenes ziehen um, solange der alte Stand noch gilt
    loadElements(msg.board.elements);
    // Der vollständige Stand ist die neue Grundlage; offene eigene Änderungen liegen darauf auf
    app.sync.rebase(msg.seq, getEl);
    for (const d of drafts) if (!getEl(d.id)) applyRemoteOp({ op: 'upsert', el: d });
    // Eigene, noch nicht bestätigte Änderungen wieder anwenden – sie werden gleich (erneut) gesendet.
    // followed: Es sind keine fremden Umbauten. Ob sich eine Tabelle verschoben hat, vergleicht danach checkSteps.
    for (const op of app.sync.pendingOps()) {
      if (op.op === 'patch') {
        const base = getEl(op.id);
        if (base?.hidden) continue;
        // Inzwischen gelöscht: Wer offline daran gearbeitet hat, verliert die Arbeit nicht
        const lost = !base && before.get(op.id);
        if (lost) app.sync.promote(op.id, lost);
        if (base || lost) applyRemoteOp({ op: 'upsert', el: base ? applyPatch(base, op) : lost, followed: true });
        continue;
      }
      if (op.op === 'tpatch' || op.op === 'tstruct') {
        applyRemoteTableOp(op, true);
        continue;
      }
      const srv = op.op === 'upsert' && getEl(op.el.id);
      if (srv && srv.hidden) continue;
      applyRemoteOp({ ...(srv && srv.priv ? { ...op, el: { ...op.el, priv: srv.priv, privName: srv.privName } } : op), followed: true });
    }
    // Offline getippt, inzwischen gelöscht: Wer daran gearbeitet hat, verliert die Arbeit nicht (wie bei anderen Änderungen)
    for (const t of app.sync.texts.map.values()) {
      const lost = before.get(t.target.id);
      if (getEl(t.target.id) || !lost || t.target.cell || !(t.flying || t.buffer.length)) continue;
      const el = { ...lost, [t.target.field]: t.value };
      t.server = t.value;
      t.flying = null;
      t.buffer = [];
      app.sync.promote(el.id, el);
      applyRemoteOp({ op: 'upsert', el });
      toast(T('Dieses Element wurde gelöscht. Deine Eingabe hat es wiederhergestellt.'), 6000);
    }
    if (app.editing && !getEl(app.editing.id)) closeLostEdit();
    // Eigene Eingaben, die der Server noch nicht hat, sichtbar halten und Verpasstes nachholen
    for (const id of new Set([...app.sync.texts.map.values()].map((t) => t.target.id))) {
      const el = getEl(id), typed = el && app.sync.texts.leave(el);
      if (el) applyRemoteOp({ op: 'upsert', el });
      if (typed && before.get(id)?.type !== el.type) setTimeout(() => moveTyped(id, typed));
    }
    app.sync.texts.reconnected();
    checkSteps(before);
    app.name = msg.board.name;
    app.prevRetro = !!msg.board.prevRetro; // gehört zu einer Serie, und die vorherige Retro darf diese Person öffnen
    app.session = msg.board.session || { timer: null, voting: null };
    setIncognito(incognito());
    setPeers(msg.peers);
    app.hand = msg.me?.hand || null;
    app.loaded = true;
    app.emit('session', 'all');
    app.emit('name');
    app.emit('peers');
    renderTimer();
    renderVoting();
    if (first) {
      first = false;
      if (!hadView && !audience?.following && !app.session.breakout?.mine) requestAnimationFrame(() => goToStart(false) || fitAll(false));
      if (app.session.voting && !app.session.voting.active && Object.keys(app.session.voting.votes || {}).length) hideResults = true;
    }
    rerenderAll();
    app.emit('loaded');
  });
  s.on('incognito', (msg) => {
    setIncognito(msg.on, !!msg.auto);
    if (msg.on) app.hand = null;
    setPeers(msg.on ? [] : msg.peers);
    app.emit('peers');
    app.emit('incognito', msg.on, !!msg.auto);
    scheduleRender(true);
  });
  // Ergebnis des Abgleichs anzeigen. Unveränderte Stände lassen wir aus: Ein Neuzeichnen stört sonst laufende Eingaben.
  const show = (op) => {
    const cur = getEl(idOf(op));
    if (op.op === 'upsert' ? !cur || !equal(cur, op.el) : cur) applyRemoteOp(op);
  };
  s.on('apply', (ops) => ops.forEach(show));
  // Antwort auf eine Nachfrage zum gemeinsamen Tippen: Das Element zeigt den Stand des Servers plus Offenes
  s.on('struct', ({ op, seq }) => followStruct(op, seq));
  s.on('structBack', ({ id, structs }) => followBack(id, structs));
  s.on('textchange', ({ target, text, runs }) => {
    const el = getEl(target.id);
    if (!el) return;
    if (text === undefined) return applyRemoteOp({ op: 'upsert', el });
    const { cell, field } = target;
    applyRemoteOp({ op: 'upsert', el: cell ? { ...el, cells: el.cells.map((row, r) => (r === cell[0] ? row.map((x, c) => (c === cell[1] ? text : x)) : row)) } : { ...el, [field]: text, ...(runs ? { runs: runs.length ? runs : undefined } : {}) } });
    if (!cell) refitText(target.id);
  });
  s.on('ops', (msg) => {
    for (const op of msg.ops) {
      // Zuerst ziehen Editor, Auswahl und offene Eingaben um, auch wenn der Stand selbst schon da ist (Antwort kam zuerst): Alles Weitere meint die neuen Stellen
      if (op.op === 'tstruct') followStruct(op, msg.seq);
      else if (op.op === 'upsert') for (const st of op.structs || []) followStruct({ id: op.el.id, ...st }, msg.seq);
      if (op.op === 'upsert' || op.op === 'delete' || op.op === 'tpatch') app.sync.texts.incoming(op, msg.seq);
      // Wer selbst im Text schreibt, rechnet das über die eigene Sitzung; sonst die Schritte des Servers
      for (const e of op.edits || []) {
        const target = { id: op.op === 'upsert' ? op.el.id : op.id, field: e.f, cell: e.c };
        if (!app.sync.texts.map.get(textKey(target))?.attached) shiftCarets(target, e.ops);
      }
      if (op.op === 'upsert' ? !getEl(op.el.id) && !op.el.hidden : op.op === 'delete' && getEl(op.id)) boardSound(op.op === 'delete' ? 'delete' : 'create');
      if (op.op === 'upsert' || op.op === 'delete') {
        const overtaken = op.structs && app.sync.merge.structAfter(op.el.id, msg.seq);
        const next = app.sync.incoming(op, msg.seq);
        if (next && op.structs && getEl(op.el.id)) applyRemoteStructs(op, next, overtaken);
        else if (next) show(next);
      } else if (op.op === 'patch') {
        // Nur die geänderten Felder eines großen Elements (partial in lib/boards.js). Der Abgleich ordnet sie wie Tabellenänderungen ein.
        if (!app.sync.incomingPartial(op, msg.seq)) continue;
        const cur = getEl(op.id);
        const next = app.sync.merge.has(op.id) ? app.sync.resolved(op.id) : cur && !cur.hidden ? { op: 'upsert', el: applyPatch(cur, op) } : null;
        if (next) show(next);
        if (!next || (op.msgs && next.el?.thread?.length < op.n)) app.sync.refresh(); // Es fehlt etwas
      } else if (op.op === 'tpatch' || op.op === 'tstruct') {
        if (!app.sync.incomingPartial(op, msg.seq)) continue;
        applyRemoteTableOp(op, false, app.sync.merge.structAfter(op.id, msg.seq));
        const next = app.sync.merge.has(op.id) && app.sync.resolved(op.id);
        if (next) show(next);
      }
      else if (op.op === 'rename') {
        app.name = op.name;
        app.emit('name');
      } else if (op.op === 'timer') {
        app.session.timer = op.timer;
        renderTimer();
      } else if (op.op === 'voting') {
        const was = app.session.voting;
        app.session.voting = op.voting;
        if (was && was.active && op.voting && !op.voting.active) {
          hideResults = false;
          openResults();
          toast(T('Abstimmung beendet – Ergebnisse sind da'));
        } else if (op.voting && op.voting.active && (!was || !was.active)) {
          app.voteMode = true;
          hideResults = false;
          toast(T`${op.voting.by || T('Jemand')} hat eine Abstimmung gestartet`);
        }
        renderVoting();
      } else if (['privateMode', 'estimation', 'moderation', 'retro', 'discussion', 'poll', 'picker', 'presentation', 'startView', 'background', 'cardFields', 'commentLabels', 'layers', 'breakout', 'spotlight', 'incognito', 'scales'].includes(op.op)) {
        app.session[op.op] = op[op.op];
        app.emit('session', op.op);
      }
    }
  });
  s.on('voting', (v) => {
    app.session.voting = v;
    renderVoting();
  });
  s.on('scaleVotes', (list) => app.emit('scaleVotes', list));
  s.on('join', (msg) => {
    app.peers.set(msg.user.clientId, peerView(msg.user));
    app.emit('peers');
    // Neu Hinzukommende kennen den eigenen Zustand noch nicht
    if (document.hidden) s.signal('presence', { away: true });
    if (app.editing && !isAnonymous(getEl(app.editing.id))) {
      s.signal('editing', app.editing.id);
      sendCaret();
    }
    resendBusy();
    if (app.sel.size) s.signal('sel', shareableSel());
    toast(T`${msg.user.name} ist dem Board beigetreten`);
  });
  s.on('leave', (msg) => {
    const p = app.peers.get(msg.clientId);
    app.peers.delete(msg.clientId);
    removeCursor(msg.clientId);
    const followed = app.following === msg.clientId;
    if (followed) app.following = null;
    app.emit('peers');
    scheduleRender(true);
    if (p) toast(T`${p.name} hat das Board verlassen`);
    if (p && followed) app.emit('followedLeft', p);
  });
  s.on('signal', (msg) => {
    const p = app.peers.get(msg.from);
    if (!p) return;
    // Signale kommen ungeprüft von anderen Teilnehmenden – nur gültige Werte übernehmen
    const d = msg.data;
    const num = (v) => typeof v === 'number' && Number.isFinite(v);
    const isPoint = (v) => v && num(v.x) && num(v.y);
    const isRect = (v) => isPoint(v) && num(v.w) && num(v.h) && v.w > 0 && v.h > 0;
    if ((msg.kind === 'cursor' && d !== null && !isPoint(d)) || ((msg.kind === 'view' || msg.kind === 'summon' || msg.kind === 'lead') && !isRect(msg.kind === 'view' ? d : d && d.rect))) return;
    switch (msg.kind) {
      case 'cursor':
        // Über einer offenen Skala zeigt niemand seinen Zeiger
        if (d === null) {
          p.cursor = null;
          cursorEls.get(msg.from)?.remove();
          cursorEls.delete(msg.from);
          break;
        }
        p.cursor = { x: d.x, y: d.y };
        p.lastMove = Date.now();
        updateCursor(p);
        break;
      case 'view':
        p.view = msg.data;
        if (app.following === msg.from) applyFollowView(msg.data);
        break;
      case 'sel':
        p.sel = Array.isArray(d) ? d.filter((x) => typeof x === 'string').slice(0, 200) : [];
        scheduleRender(true);
        break;
      case 'laser':
        if (Array.isArray(d)) for (const pt of d.slice(0, 200)) if (isPoint(pt)) addLaser(msg.from, p.color, pt);
        break;
      case 'reaction':
        if (d && typeof d.emoji === 'string') showReaction(d.emoji.slice(0, 8), p.name);
        break;
      case 'summon':
        if (audience?.following || app.heldFrame || present) break; // Wer vorträgt, bleibt bei der eigenen Folie
        fitTo(d.rect, { pad: 0, maxZ: 8 });
        toast(d.to ? T`${p.name} hat dich zu sich geholt` : T`${p.name} hat alle zu sich geholt`);
        break;
      case 'lead':
        p.view = d.rect;
        if (audience?.following || app.heldFrame || present) break;
        follow(msg.from);
        toast(T`${p.name} moderiert – du folgst der Ansicht. Eigenes Verschieben beendet das Folgen.`, 4000);
        break;
      case 'chat':
        p.chat = { text: d && typeof d.text === 'string' ? d.text.slice(0, 120) : '', t: Date.now() };
        p.lastMove = Date.now();
        updateCursor(p);
        break;
      case 'presence':
        p.away = !!(d && d.away === true);
        updateCursor(p);
        app.emit('peers');
        scheduleRender(true);
        break;
      case 'editing':
        p.editing = typeof d === 'string' ? d.slice(0, 64) : null;
        if (!p.editing) p.caret = null;
        scheduleCarets();
        scheduleRender(true);
        break;
      case 'caret': {
        const whole = (n) => Number.isInteger(n) && n >= 0 && n <= 1000000;
        const cell = Array.isArray(d?.cell) && d.cell.length === 2 && d.cell.every(whole) ? [d.cell[0], d.cell[1]] : null;
        const field = ['text', 'title', 'label'].includes(d?.field) ? d.field : null;
        p.caret = d && typeof d.id === 'string' && d.id.length <= 64 && (cell || field) && whole(d.pos) && whole(d.end)
          ? { id: d.id, cell, field, pos: d.pos, end: d.end, t: Date.now() } : null;
        scheduleCarets();
        // Der Name verschwindet, wenn eine Weile nichts passiert
        clearTimeout(p.caretTimer);
        p.caretTimer = setTimeout(scheduleCarets, CARET_QUIET_MS + 50);
        break;
      }
      case 'busy': {
        const ids = d && Array.isArray(d.ids) ? d.ids.filter((x) => typeof x === 'string').slice(0, 200).map((x) => x.slice(0, 64)) : [];
        p.busy = ids.length && d && ['move', 'resize', 'rotate', 'card'].includes(d.what) ? { what: d.what, ids } : null;
        scheduleRender(true);
        app.emit('busy');
        // Bleibt die Wiederholung aus (Absturz, Verbindung weg), verschwindet der Hinweis von selbst
        clearTimeout(p.busyTimer);
        if (p.busy) {
          p.busyTimer = setTimeout(() => {
            p.busy = null;
            scheduleRender(true);
            app.emit('busy');
          }, BUSY_TTL);
        }
        break;
      }
    }
  });
  s.on('rights', refreshRights);
  s.on('news', () => app.emit('newsChanged'));
  const notices = showAnnouncements(document.getElementById('board-announcements'), openLink);
  // Alle offenen Boards erfahren es zugleich: Die Abfragen verteilen sich
  s.on('announcements', () => setTimeout(notices.refresh, Math.random() * 5000));
  s.on('boardNotes', (msg) => app.emit('boardNotes', msg.rev));
  s.on('synced', () => app.emit('synced'));
  s.on('otherUser', otherUser);
  s.on('incognitoOver', () => app.emit('incognitoOver'));
  // Neue Leerlaufregel: Die Antwort nennt sie in der Kopfzeile (noteIdle). Verteilt, damit nicht alle gleichzeitig fragen
  s.on('idleRule', () => setTimeout(() => api('/api/auth/idle', { quiet: true }).catch(() => {}), Math.random() * 10000));
  s.on('reload', (msg) => {
    s.close();
    if (msg.reason === 'idle') return endIdle(app.guest);
    if (msg.reason === 'disabled') {
      if (!app.guest) return sessionOver();
      forgetBoards();
      s.pause(); // Wer die Rückfrage des Browsers mit „Bleiben“ beantwortet, sieht, dass nichts mehr gespeichert wird
      location.href = '/g/beendet';
    } else {
      if (msg.reason === 'restored') noteForNextLoad(T('Das Board wurde auf einen früheren Stand zurückgesetzt. Der vorige Stand liegt im Versionsverlauf.'));
      else if (['archived', 'unarchived'].includes(msg.reason)) noteForNextLoad(archiveNote(msg.reason === 'archived'));
      // Rechte geändert oder zu viel verpasst: ohne angefangenen Text gibt es nichts zu sagen
      else if (typedNow()) noteForNextLoad(T('Das Board wurde neu geladen. Was du angefangen hattest, kannst du noch kopieren.'));
      location.reload();
      // Wer die Rückfrage des Browsers mit „Bleiben“ beantwortet, soll nicht in einem toten Tab sitzen
      setTimeout(() => s.connect(), 1500);
    }
  });
  s.on('deleted', () => {
    // Wer selbst löscht, braucht die Nachricht nicht: Das Boardmenü führt gleich zur Startseite
    if (app.deleting) return;
    alert(T('Dieses Board wurde gelöscht.'));
    location.href = '/';
  });
  s.on('error', (err) => toast(err, 5000));
  s.on('blocked', (why) => app.emit('blocked', why));
  s.on('commentsRefused', (msg) => app.emit('commentsRefused', msg));
  s.texts.onLost = (...given) => app.emit('textLost', ...given);
  s.on('boardInfo', ({ description, icon, status }) => Object.assign(app.boardMeta, { description, icon, status }));
  s.on('boardTags', (msg) => {
    app.boardMeta.tags = msg.tags;
  });
  s.on('recordings', () => app.emit('recordingsChanged'));
  s.on('reviews', () => app.emit('reviewsChanged'));
  // Benachrichtigung in Echtzeit (z. B. @Erwähnung): Glocke aktualisieren, Hinweis mit Sprung zum Kommentar
  s.on('notify', (msg) => {
    bell.push(msg.item, { onOpen: openNotification });
    app.emit('notified', msg.item);
  });
  s.on('conference', () => app.emit('conference'));
  s.on('chatMsg', (msg) => app.emit('chatMsg', msg.msg));
  s.on('chatRead', (msg) => app.emit('chatRead', msg.lastRead));
  s.on('hand', (msg) => {
    if (msg.userId === String(app.user.id)) app.hand = msg.hand;
    for (const p of app.peers.values()) if (String(p.userId) === msg.userId) p.hand = msg.hand;
    app.emit('peers');
    app.emit('hand', msg);
  });
  let checking = false;
  // Vom Server abgelehnte Uploads (Virenscan/Dateityp): Sync nimmt sie zurück, hier nur der Hinweis
  s.on('rejected', (list) => {
    const why = [...new Set(list.map((x) => x.reason))].join(' ');
    toast(list.length === 1 ? why : T`${list.length} Bilder wurden nicht übernommen: ${why}`, 7000);
  });
  // Privater Modus: Server hat neue eigene Elemente als privat markiert – nur das Kennzeichen übernehmen
  s.on('marks', (list) => {
    for (const m of list) {
      const el = getEl(m.id);
      if (!el) continue;
      const mark = (e) => {
        const next = m.priv ? { ...e, priv: m.priv, privName: m.privName } : { ...e };
        if (m.anon) {
          next.anon = true;
          delete next.author;
        }
        return next;
      };
      app.sync.merge.fix(m.id, mark);
      applyRemoteOp({ op: 'upsert', el: mark(el) });
    }
  });
  s.on('saveState', (st) => app.emit('saveState', st));
  s.on('actionsChanged', () => app.emit('actionsChanged'));
  onAuthLost(() => {
    // Gäste haben kein Konto: Die Anmeldeseite hilft ihnen nicht, die Gastseite erklärt, dass der Link nicht mehr gilt
    if (app.guest) {
      if (!app.recordingWaits?.()) location.href = '/g/beendet'; // Eine fertige Aufnahme lässt sich noch herunterladen
      return true;
    }
    sessionOver();
    return true;
  });
  idleHooks.unsaved.push(() => s.unsaved);
  idleHooks.pause.push(() => {
    closePresenter();
    s.pause();
  });
  idleHooks.resume.push(() => s.resume());
  showNoteFromLastLoad();
  s.on('status', async (ok) => {
    app.emit('status', ok);
    // Verbindung verloren: prüfen, ob Session oder Zugriff weggefallen sind
    if (ok || checking || s.paused) return;
    checking = true;
    try {
      await api(`/api/boards/${app.boardId}`);
    } catch (e) {
      // Wer selbst löscht, ist schon auf dem Weg zur Startseite: Neuladen bräche das ab
      if ((e.status === 403 || e.status === 404) && !app.deleting) {
        if (typedNow()) noteForNextLoad(T('Das Board wurde neu geladen. Was du angefangen hattest, kannst du noch kopieren.'));
        location.reload();
      }
    } finally {
      setTimeout(() => (checking = false), 5000);
    }
  });
  s.connect();
}
