// Board-Chat: dauerhafte Nachrichten im Seitenpanel. Neues kommt über den Echtzeit-Kanal (Stream oder Long-Polling). Nach jedem
// Verbinden wird die neueste Seite vollständig geladen, so fehlt nach einer Unterbrechung nichts, auch keine Änderung oder Löschung.
// rev zählt die Stände einer Nachricht: Ein älterer Stand überschreibt nie einen neueren, egal in welcher Reihenfolge er eintrifft.
import { T, LOCALE, guestName } from './i18n.js';
import { h, composing, api, ICONS, toast, confirmDialog, throttle, uid, limitField } from './util.js';
import { app } from './core.js';
import { avatar } from './avatars.js';
import { safeLink, REACTIONS } from './render.js';
import { boardPeople, closePop, currentSidePanel, mentionInput, popover, showSidePanel, toggleSidePanel } from './ui.js';
import * as bell from './notifications.js';

const MAX_TEXT = 4000; // gleicher Wert in lib/chat.js
const PAGE = 50;
const MAX_PAGE = 200;
const JUMP_PAGES = 20;
const RETRY_MS = 5000;
const NEAR_END = 40;
const GROUP_MS = 5 * 60000;

const enabled = () => app.features?.chat !== false;
const url = (rest = '') => `/api/boards/${app.boardId}/chat${rest}`;
const myId = () => String(app.user.id);
const isMine = (m) => m.uid === myId();

// base: ungelesene Nachrichten, die älter sind als alles Geladene (nur der Server kennt ihre Zahl)
const state = { list: [], more: false, loaded: false, lastRead: 0, base: 0 };

/* ================================================================== */
/* Stand                                                               */
/* ================================================================== */

let loadRun = 0, inFlight = 0, retryTimer = 0;
const recent = new Map(); // während einer Abfrage eingetroffene Stände: Die Antwort kann älter sein als sie

const newer = (a, b) => (!a || b.rev > a.rev ? b : a);

// Zitate zeigen den aktuellen Stand der Nachricht, auf die sie sich beziehen: Gelöschtes verschwindet auch dort
function withQuote(m, source) {
  if (!m.reply || !source || m.reply.id !== source.id || source.rev <= m.reply.rev) return m;
  return { ...m, reply: { id: source.id, rev: source.rev, author: source.author, text: source.text.slice(0, 160), deleted: source.deleted } };
}

function put(msg) {
  state.list = state.list.map((m) => withQuote(m, msg));
  const i = state.list.findIndex((m) => m.id === msg.id);
  if (i >= 0) {
    const cur = state.list[i];
    if (msg.rev > cur.rev) state.list[i] = cur.reply && msg.reply && cur.reply.rev > msg.reply.rev ? { ...msg, reply: cur.reply } : msg;
    return;
  }
  // Älter als alles Geladene: kommt mit „Ältere laden“, sonst entstünde eine Lücke
  if (state.more && state.list.length && msg.id < state.list[0].id) return;
  const at = state.list.findIndex((m) => m.id > msg.id);
  const quoted = withQuote(msg, msg.reply && state.list.find((m) => m.id === msg.reply.id));
  if (at < 0) state.list.push(quoted);
  else state.list.splice(at, 0, quoted);
}

const unreadIn = (list) => list.filter((m) => m.id > state.lastRead && !m.deleted && !isMine(m)).length;
const unread = () => state.base + unreadIn(state.list);

function received(msg) {
  if (inFlight) recent.set(msg.id, newer(recent.get(msg.id), msg));
  if (!state.loaded) return;
  put(msg);
  leaveMode(msg);
  render();
}

// Abfrage einer Seite. null: inzwischen überholt oder gescheitert
async function fetchPage(query) {
  const run = loadRun;
  inFlight++;
  try {
    const page = await api(url(query), { quiet: true });
    return run === loadRun ? page : null;
  } finally {
    inFlight--;
  }
}

const settle = () => {
  for (const m of recent.values()) put(m);
  if (!inFlight) recent.clear();
};

async function load() {
  if (!enabled()) return;
  loadRun++;
  clearTimeout(retryTimer);
  try {
    // Wer schon weiter zurückgeblättert hat, behält möglichst viel davon
    const page = await fetchPage(`?limit=${Math.min(MAX_PAGE, Math.max(PAGE, state.list.length))}`);
    if (!page) return;
    state.list = page.messages;
    state.more = page.more;
    state.lastRead = Math.max(state.lastRead, page.lastRead);
    state.base = Math.max(0, page.unread - unreadIn(page.messages));
    state.loaded = true;
    settle();
    render();
  } catch (e) {
    // Abgeschaltet oder kein Zugriff mehr: Darum kümmert sich die Verbindung. Sonst gleich noch einmal, sonst fehlte Verpasstes
    if (![401, 403, 404].includes(e.status) && e.code !== 'auth') retryTimer = setTimeout(load, RETRY_MS);
  }
}

let olderRunning = null;
function loadOlder() {
  if (!state.more || !state.list.length) return Promise.resolve(false);
  olderRunning = olderRunning || (async () => {
    try {
      const page = await fetchPage(`?before=${state.list[0].id}&limit=${PAGE}`);
      if (!page) return false;
      const known = new Set(state.list.map((m) => m.id));
      const added = page.messages.filter((m) => !known.has(m.id));
      state.base = Math.max(0, state.base - unreadIn(added));
      state.more = page.more;
      state.list = [...added, ...state.list];
      settle();
      const top = log.scrollTop, height = log.scrollHeight;
      render();
      // Die Stelle, an der gerade gelesen wird, bleibt stehen
      log.scrollTop = top + (log.scrollHeight - height);
      return true;
    } catch (e) {
      toast(e instanceof TypeError ? T('Keine Verbindung zum Server') : e.message, 4000);
      return false;
    } finally {
      olderRunning = null;
    }
  })();
  return olderRunning;
}

/* ---------------- Gelesen ---------------- */

const postRead = throttle(async () => {
  try {
    const r = await api(url('/read'), { method: 'POST', quiet: true, body: { lastId: state.lastRead } });
    if (r.notifications && !app.guest) bell.refresh();
  } catch {
    /* Der Zähler stimmt nach dem nächsten Laden wieder */
  }
}, 1000);

const atEnd = () => log.scrollHeight - log.scrollTop - log.clientHeight < NEAR_END;
// Wirklich zu sehen: Panel offen, nicht von einer Präsentation verdeckt, Tab im Vordergrund
const onScreen = () => currentSidePanel() === 'chat' && !document.hidden && log.getClientRects().length > 0;

function markRead(force = false) {
  if (!state.loaded || !state.list.length || !onScreen() || !atEnd()) return;
  const last = state.list.at(-1).id;
  if (!force && !unread()) return;
  state.lastRead = Math.max(state.lastRead, last);
  state.base = 0;
  paintBadge();
  postRead();
}

function paintBadge() {
  const b = document.getElementById('btn-chat');
  if (!b) return;
  const n = unread();
  const badge = b.querySelector('.bell-badge');
  badge.textContent = n > 99 ? '99+' : String(n);
  badge.classList.toggle('hidden', !n);
  const label = n === 1 ? T('Board-Chat – 1 ungelesene Nachricht') : n ? T`Board-Chat – ${n > 99 ? '99+' : n} ungelesene Nachrichten` : T('Board-Chat');
  b.dataset.tip = label;
  b.setAttribute('aria-label', label);
}

/* ================================================================== */
/* Anzeige                                                             */
/* ================================================================== */

// Der Aufbau bleibt über Schließen und Öffnen erhalten: Ein angefangener Text geht nicht verloren
const older = h('button', { class: 'btn small chat-older hidden', onclick: loadOlder }, T('Ältere laden'));
const empty = h('p', { class: 'muted pad chat-empty' });
const items = h('div', { class: 'chat-items', role: 'log', 'aria-label': T('Nachrichten') });
const log = h('div', { class: 'chat-log', tabindex: '0', role: 'region', 'aria-label': T('Chatverlauf') }, older, empty, items);
const toEnd = h('button', { class: 'btn small primary chat-to-end hidden', onclick: () => {
  scrollToEnd();
  markRead();
} }, T('Zu den neuesten Nachrichten'));
const root = h('div', { class: 'chat-panel' }, log, h('div', { class: 'chat-end' }, toEnd));
const nodes = new Map(); // id → { el, sig }

const scrollToEnd = () => (log.scrollTop = log.scrollHeight);

const escapeRe = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

// Erwähnungen hervorheben, alles als reiner Text
function mentionNodes(text, mentions) {
  if (!mentions?.length) return [text];
  const names = [...mentions].sort((a, b) => b.name.length - a.name.length);
  const out = [];
  let last = 0;
  for (const hit of text.matchAll(new RegExp('@(' + names.map((x) => escapeRe(x.name)).join('|') + ')', 'giu'))) {
    const who = names.find((x) => x.name.toLowerCase() === hit[1].toLowerCase());
    out.push(text.slice(last, hit.index), h('span', { class: 'mention' + (who?.id === myId() ? ' me' : '') }, hit[0]));
    last = hit.index + hit[0].length;
  }
  return [...out, text.slice(last)];
}

function textNodes(m) {
  const out = [];
  let last = 0;
  for (const hit of m.text.matchAll(/(?:https?:\/\/|www\.)[^\s<>"„“”]+/giu)) {
    // Satzzeichen am Ende gehören zum Satz, eine Klammer nur, wenn sie nicht in der Adresse beginnt
    let link = hit[0].replace(/[.,;:!?'*_]+$/, '');
    if (link.endsWith(')') && !link.includes('(')) link = link.replace(/[).,;:!?]+$/, '');
    const href = safeLink(link);
    if (!href) continue;
    out.push(...mentionNodes(m.text.slice(last, hit.index), m.mentions), h('a', { href, target: '_blank', rel: 'noopener noreferrer' }, link));
    last = hit.index + link.length;
  }
  return [...out, ...mentionNodes(m.text.slice(last), m.mentions)].filter((x) => x !== '');
}

function timeOf(ts) {
  const d = new Date(ts);
  const today = d.toDateString() === new Date().toDateString();
  return d.toLocaleString(LOCALE, today ? { timeStyle: 'short' } : { dateStyle: 'short', timeStyle: 'short' });
}

const quoteText = (r) => (r.deleted ? T('Nachricht gelöscht') : r.text.replace(/\s+/g, ' '));

async function change(rest, opts) {
  try {
    received((await api(url(rest), opts)).msg);
    return true;
  } catch (e) {
    toast(e instanceof TypeError ? T('Keine Verbindung zum Server') : e.message, 4000);
    return false;
  }
}

const react = (m, emoji) => change(`/${m.id}/reactions`, { method: 'POST', quiet: true, body: { emoji, on: !m.reactions[emoji]?.[myId()] } });

function pickReaction(anchor, m) {
  popover(anchor, h('div', { class: 'react-row chat-react' }, REACTIONS.map((r) => h('button', {
    class: 'emoji-btn' + (m.reactions[r]?.[myId()] ? ' active' : ''), title: T('Reagieren mit ') + r, 'aria-label': T('Reagieren mit ') + r, onclick: () => {
      closePop();
      return react(m, r);
    } }, r))));
}

async function removeMessage(m) {
  if (!(await confirmDialog(T('Nachricht löschen?'), T('Die Nachricht wird für alle entfernt. Das lässt sich nicht rückgängig machen.'), T('Löschen'), true))) return;
  await change(`/${m.id}`, { method: 'DELETE' });
}

function messageNode(m, follows) {
  if (m.deleted) return h('div', { class: 'chat-msg deleted', tabindex: '-1' }, h('span', { class: 'muted small' }, T('Nachricht gelöscht')));
  const mine = isMine(m);
  // data-act: Nach dem Neuaufbau der Nachricht findet der Fokus denselben Knopf wieder
  const act = (icon, key, title, onclick) => h('button', { class: 'icon-btn small', 'data-act': key, title, html: ICONS[icon], onclick });
  const actions = app.canComment ? h('div', { class: 'chat-acts' },
    act('smile', 'react', T('Reagieren'), (e) => pickReaction(e.currentTarget, m)),
    act('reply', 'reply', T('Antworten'), () => startReply(m)),
    mine ? act('edit', 'edit', T('Bearbeiten'), () => startEdit(m)) : null,
    mine || app.isFacilitator ? act('trash', 'delete', T('Löschen'), () => removeMessage(m)) : null) : null;
  const chips = Object.entries(m.reactions).map(([emoji, who]) => {
    const n = Object.keys(who).length;
    const names = Object.values(who).map(guestName).join(', ');
    const on = !!who[myId()];
    return h('button', { class: 'chat-chip' + (on ? ' on' : ''), 'data-act': 'chip' + emoji, disabled: !app.canComment, 'aria-pressed': String(on), title: names, 'aria-label': `${emoji} ${n} – ${names}`, onclick: () => react(m, emoji) }, `${emoji} ${n}`);
  });
  return h('div', { class: 'chat-msg' + (follows ? ' follows' : '') + (mine ? ' mine' : ''), tabindex: '-1' },
    follows ? null : h('div', { class: 'comment-meta' }, avatar(m.uid, m.author, m.color),
      h('b', {}, guestName(m.author)), h('span', { class: 'muted' }, timeOf(m.ts))),
    m.reply ? h('button', { class: 'chat-quote', 'data-act': 'quote', title: T('Zur ursprünglichen Nachricht'), onclick: () => jumpTo(m.reply.id) },
      m.reply.deleted ? null : h('b', {}, guestName(m.reply.author)), h('span', {}, quoteText(m.reply))) : null,
    h('div', { class: 'comment-text' }, textNodes(m), m.editedAt ? h('span', { class: 'muted small', title: new Date(m.editedAt).toLocaleString(LOCALE) }, ' ' + T('(bearbeitet)')) : null),
    chips.length ? h('div', { class: 'chat-chips' }, chips) : null,
    actions);
}

// Dicht aufeinanderfolgende Nachrichten einer Person stehen unter einem Namen
const followsOn = (prev, m) => !!prev && !prev.deleted && !m.deleted && !!m.uid && prev.uid === m.uid && prev.author === m.author && m.ts - prev.ts < GROUP_MS;

// Nur Geändertes neu aufbauen: Bildschirmleser sagen sonst den ganzen Verlauf erneut an
function render() {
  paintBadge();
  const stick = atEnd();
  older.classList.toggle('hidden', !state.more);
  empty.classList.toggle('hidden', state.list.length > 0);
  empty.textContent = !state.loaded ? T('Wird geladen …') : app.canComment ? T('Noch keine Nachrichten. Schreibe die erste – sie bleibt für alle auf diesem Board gespeichert.') : T('Noch keine Nachrichten.');
  const day = new Date().toDateString();
  const keep = new Set();
  let prev = null, place = items.firstChild;
  for (const m of state.list) {
    const follows = followsOn(prev, m);
    prev = m;
    keep.add(m.id);
    const sig = JSON.stringify([m, follows, !!app.isFacilitator, day]);
    const cur = nodes.get(m.id);
    if (cur && cur.sig === sig) {
      if (cur.el === place) place = place.nextSibling;
      else items.insertBefore(cur.el, place);
      continue;
    }
    const el = messageNode(m, follows);
    el.dataset.msg = m.id;
    if (cur) {
      const focused = cur.el.contains(document.activeElement) && document.activeElement;
      if (cur.el === place) place = place.nextSibling;
      cur.el.replaceWith(el);
      if (focused) ([...el.querySelectorAll('[data-act]')].find((b) => b.dataset.act === focused.dataset.act) || el).focus({ preventScroll: true });
    }
    items.insertBefore(el, place);
    nodes.set(m.id, { el, sig });
  }
  for (const [id, n] of nodes) {
    if (keep.has(id)) continue;
    n.el.remove();
    nodes.delete(id);
  }
  if (stick) scrollToEnd();
  paintEnd();
  markRead();
}

const paintEnd = () => toEnd.classList.toggle('hidden', !log.isConnected || atEnd());
log.addEventListener('scroll', () => {
  paintEnd();
  markRead();
}, { passive: true });

// Zu einer Nachricht springen; ältere Seiten werden bei Bedarf nachgeladen
async function jumpTo(id) {
  for (let i = 0; i < JUMP_PAGES && !nodes.has(id) && state.more && state.list[0]?.id > id; i++) if (!(await loadOlder())) break;
  const el = nodes.get(id)?.el;
  if (!el) return toast(T('Diese Nachricht ist nicht mehr verfügbar.'), 4000);
  el.scrollIntoView({ block: 'center' });
  el.focus({ preventScroll: true });
  el.classList.add('flash');
  setTimeout(() => el.classList.remove('flash'), 1600);
}

/* ================================================================== */
/* Schreiben                                                           */
/* ================================================================== */

let mode = null;    // { kind: 'reply' | 'edit', msg }
let attempt = null; // letzter gescheiterter Versuch: Derselbe Inhalt geht mit derselben Kennung hinaus, damit er nicht doppelt ankommt
let shelved = '';   // Entwurf, der beim Bearbeiten einer Nachricht wartet
let composer = null;

function buildComposer() {
  const input = limitField(h('textarea', { rows: 2, placeholder: T('Nachricht schreiben … (@ erwähnt jemanden)'), 'aria-label': T('Nachricht an alle auf diesem Board') }), MAX_TEXT);
  const mention = mentionInput(input);
  const bar = h('div', { class: 'chat-mode hidden' });
  const button = h('button', { type: 'submit', class: 'btn primary small' }, T('Senden'));
  const form = h('form', { class: 'chat-form', onsubmit: submit }, bar,
    h('div', { class: 'comment-input' }, h('div', { class: 'mention-wrap' }, input, mention.list), button));
  input.addEventListener('keydown', (e) => {
    // Enter bestätigt hier nur die Silbenkomposition (z. B. Japanisch), nicht die Nachricht
    if (composing(e)) return;
    // Esc schließt erst die Vorschläge, dann Antwort oder Bearbeitung, erst danach das Panel
    if (mention.onKey(e)) return e.stopPropagation();
    if (e.key === 'Escape' && mode) {
      e.stopPropagation();
      if (!input.readOnly) endMode();
    } else if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      form.requestSubmit();
    }
  });
  composer = { input, mention, bar, button, form };
  return form;
}

// Angefangenes, falls die Seite neu laden muss (collab.js)
app.on('drafts', (list) => composer && list.push(shelved, mode?.kind === 'edit' && composer.input.value === mode.msg.text ? '' : composer.input.value));
app.chatDraft = () => !!composer && (!!shelved.trim() || (!!composer.input.value.trim() && !(mode?.kind === 'edit' && composer.input.value === mode.msg.text)));

function paintMode() {
  const { bar, button } = composer;
  bar.classList.toggle('hidden', !mode);
  button.textContent = mode?.kind === 'edit' ? T('Speichern') : T('Senden');
  bar.replaceChildren();
  if (!mode) return;
  bar.append(
    h('span', { class: 'chat-mode-text' }, h('b', {}, mode.kind === 'edit' ? T('Nachricht bearbeiten') : T`Antwort an ${guestName(mode.msg.author)}`), ' ', h('span', { class: 'muted' }, mode.msg.text.replace(/\s+/g, ' ').slice(0, 120))),
    h('button', { type: 'button', class: 'icon-btn small', title: T('Abbrechen'), html: ICONS.close, onclick: () => composer.input.readOnly || endMode() }));
}

// keep: Der Text im Feld bleibt stehen, auch wenn er aus einer Bearbeitung stammt
function endMode(keep = false) {
  if (mode?.kind === 'edit' && !keep) {
    composer.input.value = shelved;
    composer.mention.reset();
  }
  if (!keep) shelved = '';
  mode = null;
  paintMode();
  composer.input.focus();
}

// Solange eine Nachricht unterwegs ist, bleibt der Modus: Sonst stünde sie danach noch einmal als Entwurf da
function startReply(m) {
  if (composer.input.readOnly) return;
  if (mode?.kind === 'edit') endMode();
  mode = { kind: 'reply', msg: m };
  paintMode();
  composer.input.focus();
}

function startEdit(m) {
  if (composer.input.readOnly) return;
  if (mode?.kind !== 'edit') shelved = composer.input.value;
  mode = { kind: 'edit', msg: m };
  composer.mention.reset();
  composer.input.value = m.text;
  paintMode();
  composer.input.focus();
}

// Die Nachricht, auf die sich Antwort oder Bearbeitung bezieht, wurde gelöscht: Der eigene Text bleibt als Entwurf
function leaveMode(msg) {
  if (!mode || mode.msg.id !== msg.id || !msg.deleted) return;
  const focus = document.activeElement;
  if (mode.kind === 'edit' && shelved) composer.input.value = `${shelved}\n${composer.input.value}`;
  shelved = '';
  endMode(true);
  if (focus !== composer.input) focus?.focus?.();
}

async function submit(e) {
  e.preventDefault();
  const { input, mention } = composer;
  const text = input.value.trim();
  if (!text || input.readOnly) return;
  const now = mode;
  input.readOnly = true;
  try {
    let msg;
    // Beim Bearbeiten ausgewählte Personen ergänzen die schon erwähnten (Namen sind nicht eindeutig)
    if (now?.kind === 'edit') {
      const mentions = [...new Set([...now.msg.mentions.map((x) => x.id), ...mention.mentions()])];
      msg = (await api(url('/' + now.msg.id), { method: 'PATCH', quiet: true, body: { text, mentions } })).msg;
    } else {
      const replyTo = now ? now.msg.id : null;
      if (!attempt || attempt.text !== text || attempt.replyTo !== replyTo) attempt = { key: uid(), text, replyTo };
      msg = (await api(url(), { method: 'POST', quiet: true, body: { ...attempt, mentions: mention.mentions() } })).msg;
      attempt = null;
    }
    mention.reset();
    input.value = '';
    if (mode) endMode();
    received(msg);
    if (now?.kind !== 'edit') scrollToEnd();
  } catch (err) {
    toast(err instanceof TypeError ? T('Nicht gesendet. Prüfe die Verbindung und versuche es erneut.') : err.message, 5000);
  } finally {
    input.readOnly = false;
    input.focus();
  }
}

/* ================================================================== */
/* Panel und Ereignisse                                                */
/* ================================================================== */

app.on('renderPanel', (kind, side, close) => {
  if (kind !== 'chat') return;
  if (!composer && app.canComment) root.append(buildComposer());
  else if (!root.querySelector('.chat-form, .chat-note')) root.append(h('p', { class: 'muted small chat-note' }, T('Du kannst mitlesen. Schreiben kann, wer auf diesem Board kommentieren darf.')));
  side.append(h('div', { class: 'side-head' }, h('h3', {}, T('Board-Chat')), h('span', { class: 'spacer' }), close), root);
  render();
  scrollToEnd();
  paintEnd();
  markRead();
});

// Direktlink und Benachrichtigung: /board/<id>#chat=<Nummer>
async function openChat(id) {
  if (!enabled()) return;
  showSidePanel('chat');
  if (!state.loaded) await load();
  if (id) await jumpTo(Number(id));
}

function fromHash() {
  const m = /^#chat(?:=(\d{1,15}))?$/.exec(location.hash);
  if (!m) return;
  history.replaceState(null, '', location.pathname + location.search);
  openChat(m[1]);
}

let firstLoad = true;
app.on('loaded', async () => {
  await load();
  if (firstLoad) fromHash();
  firstLoad = false;
});
window.addEventListener('hashchange', fromHash);
app.on('openChat', openChat);
app.on('chatMsg', received);
app.on('chatRead', (lastRead) => {
  if (lastRead <= state.lastRead) return;
  state.lastRead = lastRead;
  state.base = 0;
  paintBadge();
});
// Der Hinweis trifft nach der Nachricht ein: Wer sie schon vor sich hat, braucht ihn nicht als ungelesen
app.on('notified', (item) => item.kind.startsWith('chat_') && item.boardId === app.boardId && markRead(true));
document.addEventListener('visibilitychange', () => markRead());
app.on('presenting', () => markRead());
app.on('moderation', () => currentSidePanel() === 'chat' && render());

app.on('buildCollabTools', (box) => {
  if (!enabled()) return;
  const b = h('button', { class: 'icon-btn with-badge', id: 'btn-chat', 'aria-label': T('Board-Chat'), 'data-tip': T('Board-Chat'), 'data-panel': 'chat', onclick: () => toggleSidePanel('chat') },
    h('span', { html: ICONS.chat }), h('span', { class: 'bell-badge hidden', 'aria-hidden': 'true' }, '0'));
  const comments = box.querySelector('[data-panel="comments"]');
  if (comments) comments.after(b);
  else box.append(b);
  if (app.canComment) boardPeople({ hint: false }); // Vorschläge für @Erwähnungen stehen dann schon beim ersten Tippen bereit
});
