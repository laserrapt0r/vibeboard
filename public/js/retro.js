// Retrospektiven: geführter Ablauf, Themengruppen, Besprechungsmodus, Maßnahmen mit Nachverfolgung,
// Zusammenfassung und Zufallsauswahl. Den Zustand verwaltet der Server (Sitzung des Boards).
import { T, LOCALE, DEC } from './i18n.js';
import { copyText, h, append, api, ICONS, toast, modal, promptDialog, esc, throttle, listFits } from './util.js';
import { app, getEl, bounds, fitTo, act, updateEl, writeEl, addElements, makeElement, frameChildren, now, markDirty, viewCenter, setTouchPick, refuseEdit } from './core.js';
import { showSidePanel, currentSidePanel, renderSidePanel, boardPeople } from './ui.js';
import { assigneeNames } from './render.js';
import { isFacilitator, leads } from './moderation.js';
import { foldable } from './banners.js';
import { keepFocus } from './keep-focus.js';
import { incognito } from './incognito.js';
import { setTimer, setVoting } from './collab.js';
import { download, safeName } from './exporter.js';
import { headline, retroDate } from './poll-results.js';
import './card-status.js';

const myId = () => String(app.user.id);
const op = (o) => app.sync.op(o);

// Steuern darf, wer moderiert – ohne Moderation, wer bearbeiten darf; eine laufende Retro leitet, wer sie gestartet hat
// (prüft auch der Server)
export function canSteer() {
  const m = app.session.moderation;
  const r = app.session.retro;
  // Moderationsrechte setzen Bearbeiten voraus: Kommentierende bekommen keine Knöpfe, die dann nichts tun
  return app.role === 'owner' || (m && m.active ? isFacilitator() && app.role === 'editor' : !app.viewOnly && (!(r && r.active) || leads(r.byId)));
}

export const STEPS = {
  checkin: { label: T('Check-in'), icon: '👋', hint: T('Wie geht es allen? Beantwortet die Stimmungsabfrage.') },
  review: { label: T('Rückblick'), icon: '🔁', hint: T('Was ist aus den Maßnahmen der letzten Retro geworden? Hakt Erledigtes ab.') },
  collect: { label: T('Sammeln'), icon: '✍️', hint: T('Schreibt eure Beiträge auf Notizen – sie bleiben verdeckt, bis aufgedeckt wird.') },
  reveal: { label: T('Aufdecken'), icon: '👀', hint: T('Alle Beiträge sind sichtbar. Stellt sie reihum kurz vor.') },
  group: { label: T('Gruppieren'), icon: '🗂', hint: T('Schiebt Ähnliches zusammen: Beiträge auswählen und „Themengruppe bilden“.') },
  vote: { label: T('Abstimmen'), icon: '🗳', hint: T('Vergebt eure Stimmen auf die Themen, die ihr besprechen wollt.') },
  discuss: { label: T('Besprechen'), icon: '💬', hint: T('Die Themen werden in der Reihenfolge der Stimmen besprochen.') },
  actions: { label: T('Maßnahmen'), icon: '✅', hint: T('Haltet fest, wer was bis wann tut: Beitrag auswählen → „Als Maßnahme“.') },
  close: { label: T('Abschluss'), icon: '🏁', hint: T('Wie wertvoll war die Retro? Bewertet sie – danach gibt es die Zusammenfassung.') },
};

const topics = () => [...app.els.values()].filter((e) => e.type === 'frame' && e.kind === 'topic' && !e.hidden);
const textOf = (el) => String(el.title || el.text || el.label || '').replace(/\s+/g, ' ').trim();

/* ================================================================== */
/* Sitzungs-Hilfen (Timer, Abstimmung, privater Modus)                 */
/* ================================================================== */

function startTimer(minutes) {
  if (!minutes) return;
  const ms = minutes * 60000;
  setTimer({ duration: ms, running: true, endsAt: now() + ms, remaining: ms, ...(app.session.timer?.music ? { music: true } : {}) });
}

function voteTotals() {
  const v = app.session.voting;
  const out = new Map();
  for (const [id, m] of Object.entries((v && v.votes) || {})) out.set(id, Object.values(m).reduce((a, b) => a + b, 0));
  return out;
}

/* ================================================================== */
/* Ablauf                                                              */
/* ================================================================== */

const bar = h('div', { id: 'retro-bar', class: 'panel chrome hidden', role: 'region', 'aria-label': T('Retro-Ablauf') });
document.body.append(bar);
// Der Fokus bleibt nach jedem Wechsel auf „Weiter“: Eine gehaltene Eingabetaste liefe sonst durch alle Schritte
const pressOnce = (e) => e.repeat && e.key === 'Enter' && e.preventDefault();
bar.addEventListener('keydown', pressOnce);
let lastStep = null;

// Alles, was hier hinausgeht, folgt dem Schritt in derselben Reihenfolge. Auf Antworten wartet es nicht, darum zählt nur, was schon feststeht.
// since: Beginn dieser Retro. Was davor liegt, etwa aus der vorigen, zählt nicht.
function enterStep(id, o = app.session.retro?.opts || {}, since = app.session.retro?.startedAt) {
  // Umfrage dieses Schritts: Wer zurückkommt, findet sie wieder vor
  const from = since - 10000; // Die Uhren von Browser und Server gehen nie ganz gleich
  const sameStep = (p, kind) => p?.kind === kind && p.startedAt >= from;
  const pm = app.session.privateMode;
  const v = app.session.voting;
  // Umfrage des vorigen Schritts auflösen; bereits angezeigte Ergebnisse räumen den Bildschirm wieder frei
  const poll = app.session.poll;
  if (poll && id !== 'checkin' && id !== 'close') op(poll.closed || !poll.participants ? { op: 'poll', action: 'clear' } : { op: 'poll', action: 'close' });
  // Auch beim Überspringen oder Zurückspringen passt der Zustand zum Schritt
  if (pm && pm.active && ['reveal', 'group', 'vote', 'discuss', 'actions', 'close'].includes(id)) op({ op: 'privateMode', active: false });
  if (app.session.discussion && id !== 'discuss') op({ op: 'discussion', action: 'stop' });
  if (v && v.active && id !== 'vote' && id !== 'discuss') setVoting({ ...v, active: false, endedAt: Date.now() });
  switch (id) {
    case 'checkin':
      if (sameStep(poll, 'mood')) break;
      op({ op: 'poll', action: 'start', kind: 'mood', question: T('Wie geht es dir heute?') });
      break;
    case 'collect':
      // Läuft der private Modus schon ohne Anonymität, wird er umgestellt
      if (!(pm && pm.active) || (o.anonymous !== false && !pm.anonymous)) op({ op: 'privateMode', active: true, anonymous: o.anonymous !== false });
      startTimer(o.collectMin ?? 7);
      break;
    case 'reveal':
      setTimer(null);
      break;
    case 'group':
      startTimer(o.groupMin ?? 5);
      break;
    case 'vote': {
      const t = topics().length ? 'topics' : undefined;
      // Zurück zu einer schon begonnenen Abstimmung: Sie geht weiter, die Stimmen bleiben
      // Von Hand gestartete haben andere Regeln oder keinen Titel: Sie gehören nicht zu diesem Schritt
      const own = v && v.title && !v.scope && !v.types && (v.kind || 'dots') === 'dots' && v.votesPerUser === (o.votes || 3);
      if (own && v.startedAt >= from && (v.target || undefined) === t) {
        if (!v.active) setVoting({ ...v, active: true });
        setTimer(null);
        break;
      }
      setVoting({ active: true, votesPerUser: o.votes || 3, votes: {}, title: t ? T('Welche Themen wollen wir besprechen?') : T('Was wollen wir besprechen?'), target: t, by: app.user.name, startedAt: Math.round(now()) });
      setTimer(null);
      if (!t) toast(T('Tipp: Ohne Themengruppen wird über einzelne Beiträge abgestimmt.'), 4000);
      break;
    }
    case 'discuss': {
      if (v && v.active) setVoting({ ...v, active: false, endedAt: Date.now() });
      startTalk(o);
      break;
    }
    case 'actions':
      setTimer(null);
      break;
    case 'close':
      if (sameStep(poll, 'roti')) break;
      op({ op: 'poll', action: 'start', kind: 'roti', question: T('Wie wertvoll war diese Retro für dich? (Return on Time Invested)') });
      break;
  }
}

// Die Stimmen der anderen kennt hier noch niemand: Themen, Reihenfolge, Timer und wo es weitergeht, bestimmt der Server
const startTalk = (o) => op({ op: 'discussion', action: 'start', byVotes: true, minutes: o.discussMin ?? 5 });

function goStep(i) {
  const r = app.session.retro;
  if (!r || i < 0 || i >= r.steps.length || i === r.step) return; // Der laufende Schritt beginnt nicht von vorn
  op({ op: 'retro', action: 'step', step: i });
  enterStep(r.steps[i]);
}

// began: Die Retro hat eben begonnen, die Seite wurde nicht nur neu geladen
function renderBar(began = false) {
  const r = app.session.retro;
  bar.classList.toggle('hidden', !(r && r.active));
  document.body.classList.toggle('retro-active', !!(r && r.active));
  if (!r || !r.active) {
    lastStep = null;
    return;
  }
  const cur = r.steps[r.step];
  const steer = canSteer();
  keepFocus(bar, () => drawBar(r, cur, steer));
  if (lastStep !== null && lastStep !== cur) toast(T`Retro: ${STEPS[cur].icon} ${STEPS[cur].label}`, 3000);
  if (lastStep === null ? began : lastStep !== cur) {
    if ((cur === 'review' || cur === 'actions') && currentSidePanel() !== 'actions') showSidePanel('actions');
  }
  lastStep = cur;
}

function drawBar(r, cur, steer) {
  bar.innerHTML = '';
  const chips = h('ol', { class: 'retro-steps' }, r.steps.map((s, i) => h('li', { class: 'retro-step' + (i === r.step ? ' current' : i < r.step ? ' done' : '') },
    steer ? h('button', { type: 'button', 'data-focus': 'step:' + s, title: T`Zu „${STEPS[s].label}“ springen`, onclick: () => goStep(i) }, `${STEPS[s].icon} ${STEPS[s].label}`) : h('span', {}, `${STEPS[s].icon} ${STEPS[s].label}`))));
  append(bar,
    h('div', { class: 'retro-head' }, h('b', {}, T('Retro')), h('span', { class: 'muted small' }, T` · Schritt ${r.step + 1} von ${r.steps.length}`, steer || !r.by ? '' : h('span', { class: 'banner-detail' }, T` · geleitet von ${r.by}`)), chips),
    h('div', { class: 'retro-hint' }, h('span', { class: 'banner-detail' }, STEPS[cur].hint),
      cur === 'group' && !app.viewOnly && matchMedia('(pointer: coarse)').matches ? h('button', { class: 'btn small' + (app.touchPick ? ' active' : ''), 'data-focus': 'pick', 'aria-pressed': String(!!app.touchPick), onclick: () => setTouchPick(!app.touchPick) }, T('Mehrere auswählen')) : null,
      cur === 'review' || cur === 'actions' ? h('button', { class: 'btn small', 'data-focus': 'actions', onclick: () => showSidePanel('actions') }, T('Maßnahmen anzeigen')) : null,
      steer && cur === 'discuss' && !app.session.discussion ? h('button', { class: 'btn small', 'data-focus': 'talk', onclick: () => startTalk(r.opts || {}) }, r.talk ? T('Besprechung fortsetzen') : T('Besprechung starten')) : null,
      cur === 'close' ? h('button', { class: 'btn small', 'data-focus': 'summary', onclick: openSummary }, T('Zusammenfassung')) : null,
      h('span', { class: 'spacer' }),
      steer ? h('button', { class: 'btn small', 'data-focus': 'prev', disabled: r.step === 0, onclick: () => goStep(r.step - 1) }, T('◀ Zurück')) : null,
      steer && r.step < r.steps.length - 1 ? h('button', { class: 'btn small primary', 'data-focus': 'next', onclick: (e) => e.detail > 1 || goStep(r.step + 1) }, T`Weiter: ${STEPS[r.steps[r.step + 1]].label} ▶`) : null,
      steer && r.step === r.steps.length - 1 ? h('button', { class: 'btn small primary', 'data-focus': 'stop', onclick: (e) => e.detail > 1 || op({ op: 'retro', action: 'stop' }) }, T('Retro beenden')) : null));
  foldable(bar, 'retro', !steer, bar.querySelector('.retro-head'));
}

app.on('touchPick', () => app.session.retro?.active && renderBar());

// Im Inkognito-Modus lehnt der Server den Start ab
const refusedIncognito = () => incognito() && (toast(T('Im Inkognito-Modus geht das nicht: Es würde zeigen, von wem es stammt.'), 4000), true);

function openStart() {
  if (refusedIncognito()) return;
  const hasPrev = !!app.prevRetro;
  const checks = Object.entries(STEPS).map(([id, s]) => {
    const cb = h('input', { type: 'checkbox', value: id, checked: id !== 'review' || hasPrev });
    return { id, cb, el: h('label', { class: 'check' }, cb, h('span', {}, `${s.icon} ${s.label}`, id === 'review' && !hasPrev ? h('span', { class: 'muted small check-note' }, T(' (keine frühere Retro verknüpft)')) : null)) };
  });
  const anon = h('input', { type: 'checkbox', checked: true });
  const num = (v, max = 60) => h('input', { type: 'number', min: 0, max, value: v, style: { width: '70px' } });
  const collect = num(7), group = num(5), votes = num(3, 20), discuss = num(5);
  const form = h('form', { class: 'form', onsubmit: (e) => {
    e.preventDefault();
    const steps = checks.filter((c) => c.cb.checked).map((c) => c.id);
    if (!steps.length) return toast(T('Bitte mindestens einen Schritt wählen'));
    if (refusedIncognito()) return;
    // Inzwischen hat jemand anderes eine Retro begonnen
    if (!canSteer()) return toast(T('Die Retro steuert, wer sie gestartet hat.'), 4000);
    const opts = { anonymous: anon.checked, collectMin: +collect.value, groupMin: +group.value, votes: +votes.value, discussMin: +discuss.value };
    op({ op: 'retro', action: 'start', steps, opts });
    // Den ersten Schritt gleich mitschicken. Verdecktes Sammeln beginnt der Server schon mit dem Start.
    enterStep(steps[0], opts, Infinity);
    m.close();
  } },
  h('p', { class: 'muted' }, T('Die Leiste führt alle durch die Retro. Beim Wechsel stellt vibeboard die passenden Werkzeuge ein: verdecktes Sammeln, Timer, Abstimmung über Themen, Besprechung und Umfragen.')),
  h('div', { class: 'label' }, T('Schritte')),
  h('div', { class: 'check-grid' }, checks.map((c) => c.el)),
  h('label', { class: 'check' }, anon, T('Beiträge anonym sammeln (auch nach dem Aufdecken ohne Namen)')),
  h('div', { class: 'form-row' }, h('label', {}, T('Sammeln (Min.)'), collect), h('label', {}, T('Gruppieren (Min.)'), group)),
  h('div', { class: 'form-row' }, h('label', {}, T('Stimmen pro Person'), votes), h('label', {}, T('Minuten je Thema'), discuss)),
  h('div', { class: 'form-actions' }, h('button', { type: 'button', class: 'btn', onclick: () => m.close() }, T('Abbrechen')), h('button', { type: 'submit', class: 'btn primary' }, T('Retro starten'))));
  const m = modal(T('Retro-Ablauf starten'), form);
}

/* ================================================================== */
/* Besprechungsmodus                                                   */
/* ================================================================== */

const dpanel = h('div', { id: 'discussion-panel', class: 'panel hidden', role: 'region', 'aria-label': T('Besprechung') });
document.body.append(dpanel);
dpanel.addEventListener('keydown', pressOnce);
let lastTopic = null;

function gotoTopic(i, markDone) {
  const d = app.session.discussion;
  if (!d) return;
  op({ op: 'discussion', action: 'goto', index: i, markDone, ...(markDone ? { from: d.topics[d.index]?.id } : {}) });
  if (d.perTopicMs) startTimer(d.perTopicMs / 60000);
}

function renderDiscussion() {
  const d = app.session.discussion;
  dpanel.classList.toggle('hidden', !(d && d.active));
  const prevFocus = app.discussFocus;
  app.discussFocus = d && d.active ? d.topics[d.index]?.id : null;
  if (prevFocus !== app.discussFocus) {
    if (prevFocus) markDirty(prevFocus);
    if (app.discussFocus) markDirty(app.discussFocus);
  }
  if (!d || !d.active) {
    lastTopic = null;
    return;
  }
  const t = d.topics[d.index];
  const steer = canSteer();
  // Neues Thema: alle schauen hin (außer wer gerade einer Person folgt)
  if (t && t.id !== lastTopic) {
    lastTopic = t.id;
    const el = getEl(t.id);
    if (el && !app.following) fitTo(bounds(el), { pad: 80, maxZ: 1.4 });
  }
  keepFocus(dpanel, () => drawDiscussion(d, t, steer));
}

function drawDiscussion(d, t, steer) {
  dpanel.innerHTML = '';
  const roman = d.roman;
  const counts = { up: 0, side: 0, down: 0 };
  for (const v of Object.values((roman && roman.votes) || {})) counts[v] = (counts[v] || 0) + 1;
  const mine = roman && roman.votes ? roman.votes[myId()] : null;
  append(dpanel,
    h('div', { class: 'disc-head' }, h('span', { class: 'muted small' }, T`Besprechung · Thema ${d.index + 1} von ${d.topics.length}`),
      h('span', { class: 'spacer' }), steer ? h('button', { class: 'icon-btn small', 'data-focus': 'close', title: T('Besprechung beenden'), html: ICONS.close, onclick: () => op({ op: 'discussion', action: 'stop' }) }) : null),
    h('div', { class: 'disc-title' }, h('b', {}, t ? t.title || T('Thema') : ''), t && t.votes ? h('span', { class: 'disc-votes' }, T`Stimmen: ${t.votes}`) : null),
    h('ol', { class: 'disc-list' }, d.topics.map((x, i) => h('li', { class: (i === d.index ? 'current ' : '') + (d.done.includes(x.id) ? 'done' : '') },
      steer ? h('button', { type: 'button', 'data-focus': 'topic:' + x.id, onclick: () => gotoTopic(i, false) }, x.title || T('Thema')) : x.title || T('Thema')))),
    roman && (roman.open || Object.keys(roman.votes || {}).length) ? h('div', { class: 'disc-roman' },
      h('span', {}, roman.open ? T('Weiter über dieses Thema sprechen?') : T('Ergebnis:')),
      [['up', '👍', T('Weiter')], ['side', '✋', T('Egal')], ['down', '👎', T('Nächstes Thema')]].map(([k, e, l]) => h('button', {
        class: 'btn small' + (mine === k ? ' active' : ''), 'data-focus': 'roman:' + k, disabled: !roman.open, title: l,
        onclick: () => op({ op: 'romanVote', value: mine === k ? null : k }),
      }, `${e} ${counts[k] || 0}`))) : null,
    steer ? h('div', { class: 'disc-actions' },
      h('button', { class: 'btn small', 'data-focus': 'prev', disabled: d.index === 0, onclick: () => gotoTopic(d.index - 1, false) }, '◀'),
      h('button', { class: 'btn small', 'data-focus': 'roman', onclick: () => op({ op: 'discussion', action: 'roman', open: !(roman && roman.open) }) }, roman && roman.open ? T('Daumen-Abfrage beenden') : T('Weiter diskutieren? 👍👎')),
      h('span', { class: 'spacer' }),
      d.index < d.topics.length - 1 ? h('button', { class: 'btn small primary', 'data-focus': 'next', onclick: (e) => e.detail > 1 || gotoTopic(d.index + 1, true) }, T('Erledigt · nächstes ▶'))
        : h('button', { class: 'btn small primary', 'data-focus': 'finish', onclick: (e) => e.detail > 1 || op({ op: 'discussion', action: 'stop' }) }, T('Besprechung abschließen'))) : null);
}

/* ================================================================== */
/* Themengruppen und Maßnahmen                                         */
/* ================================================================== */

async function makeTopic(sel) {
  const items = sel.filter((e) => e.type !== 'frame' && e.type !== 'connector');
  if (!items.length) return;
  const title = await promptDialog(T('Themengruppe bilden'), T('Name des Themas'), items.length === 1 ? textOf(items[0]).slice(0, 60) : '');
  if (title === null) return;
  const b = items.map(bounds).reduce((a, r) => ({ x: Math.min(a.x, r.x), y: Math.min(a.y, r.y), x2: Math.max(a.x2, r.x + r.w), y2: Math.max(a.y2, r.y + r.h) }), { x: Infinity, y: Infinity, x2: -Infinity, y2: -Infinity });
  const f = makeElement('frame', 0, 0, { kind: 'topic', title: title.trim() || T('Thema'), fill: '#eef2ff', x: b.x - 30, y: b.y - 70, w: b.x2 - b.x + 60, h: b.y2 - b.y + 100 });
  delete f.order;
  addElements([f], { select: false });
  toast(T('Themengruppe angelegt – weitere Beiträge einfach hineinziehen'));
}

export async function openActionDialog({ title = '', near = null, el = null } = {}) {
  const people = (await boardPeople()).filter((p) => !p.guest);
  // Die bisher zuständige Person steht immer zur Wahl, auch wenn sie das Board verlassen hat oder die Liste gerade fehlt
  if (el?.assigneeId && !people.some((p) => p.id === el.assigneeId)) people.push({ id: el.assigneeId, displayName: el.assignee || T('Unbekannte Person') });
  const t = h('input', { type: 'text', value: title, required: true, maxlength: 200 });
  const who = h('select', {}, h('option', { value: '' }, T('– niemand / Name eingeben –')), people.map((p) => h('option', { value: p.id, selected: el && el.assigneeId === p.id }, p.displayName + (p.id === myId() ? T(' (du)') : ''))));
  const name = h('input', { type: 'text', value: el && !el.assigneeId ? el.assignee || '' : '', placeholder: T('Name (falls nicht in der Liste)') });
  const due = h('input', { type: 'date', value: (el && el.due) || '' });
  who.addEventListener('change', () => (name.disabled = !!who.value));
  name.disabled = !!who.value;
  const before = [who.value, name.value.trim()];
  const form = h('form', { class: 'form', onsubmit: (e) => {
    e.preventDefault();
    const p = people.find((x) => x.id === who.value);
    // Eine unveränderte Zuständigkeit geht nicht mit hinaus: Sonst überschriebe sie, was jemand anderes inzwischen eingetragen hat
    const same = el && who.value === before[0] && (p || name.value.trim() === before[1]);
    const now = el && getEl(el.id);
    if (el ? refuseEdit(now) : app.viewOnly) return el || toast(T('Das Bearbeiten ist gerade gesperrt. Deine Eingabe bleibt im Dialog stehen.'), 6000);
    // Nur Geändertes: Titel und Frist können andere inzwischen selbst geändert haben
    const wrote = t.value.trim() !== title.trim(), text = now && wrote && (now.title ?? '') !== title ? globalThis.TextOps.merge3(title, t.value.trim(), now.title ?? '') : t.value.trim();
    const patch = { ...(!el || wrote ? { title: text } : {}), ...(!el || due.value !== (el.due || '') ? { due: due.value } : {}), ...(same ? {} : { assignee: p ? p.displayName : name.value.trim(), assigneeId: p ? p.id : undefined }) };
    // Weitere Zuständige aus dem Kartendialog bleiben, außer es soll niemand mehr zuständig sein
    if (el) act(() => writeEl(el.id, same || patch.assignee ? patch : { ...patch, coAssignees: undefined }));
    else {
      // unter dem Beitrag, sonst in der Bildmitte
      const nb = near ? bounds(near) : null;
      const c = nb ? { x: nb.x + 150, y: nb.y + nb.h + 90 } : viewCenter();
      const card = makeElement('card', c.x, c.y, { ...patch, status: T('Offen'), action: true, color: '#12b886', tags: [T('Maßnahme')] });
      if (!patch.assigneeId) delete card.assigneeId;
      addElements([card]);
    }
    m.close();
    if (currentSidePanel() === 'actions') renderSidePanel();
    toast(el ? T('Maßnahme gespeichert') : T('Maßnahme angelegt – sie erscheint bei der zuständigen Person unter „Meine Aufgaben“'), 4000);
  } },
  h('label', {}, T('Was ist zu tun?'), t),
  h('div', { class: 'form-row' }, h('label', {}, T('Verantwortlich'), who), h('label', {}, T('Fällig am'), due)),
  h('label', {}, T('Andere Person'), name),
  h('div', { class: 'form-actions' }, h('button', { type: 'button', class: 'btn', onclick: () => m.close() }, T('Abbrechen')), h('button', { type: 'submit', class: 'btn primary' }, T('Speichern'))));
  const m = modal(el ? T('Maßnahme bearbeiten') : T('Maßnahme festhalten'), form);
  setTimeout(() => t.focus(), 0);
}

const { DONE, CARRIED } = globalThis.CardStatus;
const actionCards = () => [...app.els.values()].filter((e) => e.type === 'card' && e.action && !e.hidden);
const fmtDate = (d) => (d ? new Date(d + 'T00:00').toLocaleDateString(LOCALE, { day: '2-digit', month: '2-digit', year: 'numeric' }) : '');

let actionSig = '';
const actionsNow = () => JSON.stringify(actionCards().map((c) => [c.id, c.title, c.status, c.assignee, c.coAssignees, c.due]));

let prevCache = null;
async function previousActions(force) {
  if (!force && prevCache && Date.now() - prevCache.t < 30000) return prevCache.data;
  try {
    prevCache = { t: Date.now(), data: await api(`/api/boards/${app.boardId}/previous-actions`) };
  } catch {
    prevCache = { t: Date.now(), data: { previous: null, actions: [], failed: true } };
  }
  return prevCache.data;
}

app.on('renderPanel', (kind, side, close) => {
  if (kind !== 'actions') return;
  // Jedes Zeichnen merkt sich den gezeigten Stand: Sonst bliebe eine gleich wieder rückgängig gemachte Übernahme stehen
  actionSig = actionsNow();
  const list = actionCards();
  side.append(h('div', { class: 'side-head' }, h('h3', {}, T`Maßnahmen (${list.filter((c) => !DONE.test(String(c.status || '').trim())).length} offen)`), h('span', { class: 'spacer' }), close));
  if (!app.viewOnly) side.append(h('div', { class: 'side-actions' }, h('button', { class: 'btn small primary', onclick: () => openActionDialog() }, h('span', { html: ICONS.plus }), T('Maßnahme'))));
  if (!list.length) side.append(h('p', { class: 'muted pad' }, (app.viewOnly ? T('Noch keine Maßnahmen.') : T('Noch keine Maßnahmen. Wähle einen Beitrag oder ein Thema aus und klicke auf „Als Maßnahme“ – oder lege oben eine neue an.'))));
  for (const c of list) {
    const done = DONE.test(String(c.status || '').trim());
    side.append(h('div', { class: 'action-row' + (done ? ' done' : '') },
      h('input', { type: 'checkbox', checked: done, disabled: app.viewOnly, title: done ? T('Wieder öffnen') : T('Als erledigt markieren'), onchange: (e) => act(() => updateEl(c.id, { status: e.target.checked ? T('Erledigt') : T('Offen') })) }),
      h('button', { class: 'action-main linkish', onclick: () => fitTo(bounds(c), { pad: 160, maxZ: 1.2 }) },
        h('span', { class: 'action-title' }, c.title || T('Maßnahme')),
        h('span', { class: 'muted small' }, [assigneeNames(c) || T('niemand zugeordnet'), c.due ? T`fällig ${fmtDate(c.due)}` : ''].filter(Boolean).join(' · '))),
      app.viewOnly ? null : h('button', { class: 'icon-btn small', title: T('Bearbeiten'), html: ICONS.edit, onclick: () => openActionDialog({ el: c, title: c.title }) })));
  }
  // Maßnahmen der vorherigen Retro (Serie)
  const prevBox = h('div', { class: 'prev-actions' }, h('p', { class: 'muted pad small' }, T('Lade frühere Maßnahmen …')));
  side.append(prevBox);
  previousActions().then((d) => {
    prevBox.innerHTML = '';
    if (d.failed) {
      prevBox.append(h('p', { class: 'muted pad small', role: 'alert' }, T('Die früheren Maßnahmen ließen sich nicht laden.')), h('div', { class: 'side-actions' }, h('button', { class: 'btn small', onclick: () => {
        prevCache = null;
        renderSidePanel();
      } }, T('Erneut versuchen'))));
      return;
    }
    if (!d.previous) {
      prevBox.append(h('p', { class: 'muted pad small' }, T('Diese Retro ist mit keiner früheren verknüpft. Am Ende über „Retro“ → „Nächste Retro anlegen“ entsteht eine Serie – dann erscheinen hier die offenen Maßnahmen.')));
      return;
    }
    prevBox.append(h('div', { class: 'side-sub' }, h('b', {}, T('Aus der letzten Retro: ')), h('a', { href: '/board/' + encodeURIComponent(d.previous.id), target: '_blank', rel: 'noopener' }, d.previous.name)));
    if (!d.actions.length) prevBox.append(h('p', { class: 'muted pad small' }, T('Dort wurden keine Maßnahmen festgehalten.')));
    for (const a of d.actions) {
      const here = list.some((c) => c.fromAction === a.id);
      // Übernommen, aber die neue Karte fehlt (rückgängig gemacht oder gelöscht): Sonst stünde die Aufgabe nirgends mehr. Verdeckte Karten anderer sieht hier niemand. unseen: Es gibt sie in einem verborgenen Bereich.
      const lost = a.carried && !here && !a.unseen && !app.session.privateMode?.active;
      prevBox.append(h('div', { class: 'action-row' + (a.done || (a.carried && !lost) ? ' done' : '') },
        h('input', { type: 'checkbox', checked: a.done, disabled: !d.previous.canEdit, title: d.previous.canEdit ? T('Erledigt?') : T('Auf der vorherigen Retro fehlen dir die Rechte'), onchange: async (e) => {
          try {
            await api(`/api/boards/${app.boardId}/previous-actions/${encodeURIComponent(a.id)}`, { method: 'POST', body: { done: e.target.checked } });
            prevCache = null;
            renderSidePanel();
          } catch (ex) {
            toast(ex.message);
            e.target.checked = !e.target.checked;
          }
        } }),
        h('span', { class: 'action-main' }, h('span', { class: 'action-title' }, a.title), h('span', { class: 'muted small' }, [assigneeNames(a), a.due ? T`fällig ${fmtDate(a.due)}` : '', a.status].filter(Boolean).join(' · '))),
        app.viewOnly || a.done || here || a.unseen || (a.carried && !lost) ? null : h('button', { class: 'btn small', title: T('Als offene Maßnahme in diese Retro übernehmen'), onclick: async (e) => {
          e.target.disabled = true;
          const c = viewCenter();
          const card = makeElement('card', c.x, c.y, { title: a.title, assignee: a.assignee, assigneeId: a.assigneeId || undefined, ...(a.coAssignees?.length ? { coAssignees: a.coAssignees } : {}), due: a.due, status: T('Offen'), action: true, fromAction: a.id, color: '#12b886', tags: [T('Maßnahme'), T('Übernommen')] });
          if (!a.assigneeId) delete card.assigneeId;
          const all = actionCards().map(bounds);
          if (all.length) Object.assign(card, { x: Math.max(...all.map((r) => r.x + r.w)) + 40, y: Math.min(...all.map((r) => r.y)) });
          addElements([card]);
          // Das Original gilt als übernommen – sonst stünde die Aufgabe zweimal in „Meine Aufgaben“
          if (d.previous.canEdit) {
            await api(`/api/boards/${app.boardId}/previous-actions/${encodeURIComponent(a.id)}`, { method: 'POST', body: { carried: true } }).catch(() => {});
          }
          prevCache = null;
          toast(T('Übernommen'));
          renderSidePanel();
        } }, T('In diese Retro übernehmen'))));
    }
  });
});

/* ================================================================== */
/* Zusammenfassung                                                     */
/* ================================================================== */

const MOOD = ['', '😫', '🙁', '😐', '🙂', '😄'];

function pollLine(p) {
  if (p.kind === 'health') {
    const items = (p.results && p.results.items) || {};
    const rows = ((p.results && p.results.labels) || []).map((it) => {
      const c = items[it.id] || {};
      return `${it.label}: 🟢 ${c['3'] || 0} 🟡 ${c['2'] || 0} 🔴 ${c['1'] || 0}`;
    });
    return rows.length ? T`Team-Health-Check – ${rows.join(' · ')}` : null;
  }
  if (['words', 'scale', 'rank', 'quiz', 'matrix'].includes(p.kind)) {
    const line = headline(p);
    return line && `${p.question || T('Umfrage')}: ${line.text}`;
  }
  const counts = (p.results && p.results.counts) || {};
  const n = Object.values(counts).reduce((a, b) => a + b, 0);
  if (!n) return null;
  if (p.kind === 'custom') {
    const opts = (p.results && p.results.options) || [];
    return `${p.question || T('Umfrage')}: ${Object.entries(counts).sort((a, b) => b[1] - a[1]).map(([k, c]) => `${opts[Number(k)] || '?'} (${c})`).join(', ')}`;
  }
  const avg = Object.entries(counts).reduce((s, [k, c]) => s + Number(k) * c, 0) / n;
  const label = p.kind === 'roti' ? T('ROTI (1–5)') : p.kind === 'mood' ? T('Stimmung (1–5)') : p.kind === 'fist' ? T('Fist of Five (0–5)') : p.question || T('Umfrage');
  const mean = avg.toFixed(1).replace('.', DEC);
  return n === 1 ? T`${label}: Ø ${mean} (1 Stimme)` : T`${label}: Ø ${mean} (${n} Stimmen)`;
}

async function summaryData() {
  const totals = voteTotals();
  const tlist = topics().map((t) => ({ t, votes: totals.get(t.id) || 0 })).sort((a, b) => b.votes - a.votes);
  let polls = [];
  try {
    // Nur aus dieser Retro, nicht aus einer Probe oder der vorigen auf demselben Board. Die Uhren gehen nie ganz gleich.
    const since = (app.session.retro?.startedAt || 0) - 10000;
    polls = (await api(`/api/boards/${app.boardId}/polls`)).polls.filter((p) => p.boardId === app.boardId && p.createdAt >= since);
  } catch {}
  // Eben aufgelöst: Der Verlauf kennt sie vielleicht noch nicht
  const p = app.session.poll;
  if (p?.closed && p.participants && !polls.some((x) => x.kind === p.kind && x.question === p.question && Math.abs(x.createdAt - p.closedAt) < 10000)) polls.push({ ...p, results: { ...p, ...p.results, labels: p.items }, createdAt: p.closedAt });
  const prev = await previousActions(true);
  return { tlist, totals, polls, actions: actionCards(), prev };
}

function summaryMarkdown(d) {
  const out = [`# ${app.name}`, '', T`Retro vom ${new Date(retroDate(app.session.retro, d.polls)).toLocaleDateString(LOCALE, { day: '2-digit', month: 'long', year: 'numeric' })}`, ''];
  const pl = d.polls.map(pollLine).filter(Boolean);
  if (pl.length) out.push(T('## Stimmung'), ...pl.map((l) => `- ${l}`), '');
  if (d.tlist.length) {
    out.push(T('## Themen'));
    for (const { t, votes } of d.tlist) {
      out.push(`- **${textOf(t) || T('Thema')}**${votes ? T` (Stimmen: ${votes})` : ''}`);
      for (const c of frameChildren(t).filter((e) => e.type === 'sticky' && textOf(e))) out.push(`  - ${textOf(c)}`);
    }
    out.push('');
  } else if (d.totals.size) {
    out.push(T('## Meistgewählte Beiträge'));
    for (const [id, n] of [...d.totals].sort((a, b) => b[1] - a[1]).slice(0, 10)) {
      const el = getEl(id);
      if (el) out.push(`- ${textOf(el)} (${n})`);
    }
    out.push('');
  }
  out.push(T('## Maßnahmen'));
  if (!d.actions.length) out.push(T('- keine'));
  for (const c of d.actions) {
    const status = String(c.status || '').trim(), carried = CARRIED.test(status);
    out.push(`- [${DONE.test(status) && !carried ? 'x' : ' '}] ${c.title || T('Maßnahme')}${assigneeNames(c) ? ` – ${assigneeNames(c)}` : ''}${c.due ? T` (bis ${fmtDate(c.due)})` : ''}${carried ? T(' (übernommen)') : ''}`);
  }
  if (d.prev.previous && d.prev.actions.length) {
    out.push('', T`## Maßnahmen der letzten Retro („${d.prev.previous.name}“)`);
    for (const a of d.prev.actions) out.push(`- [${a.done ? 'x' : ' '}] ${a.title}${assigneeNames(a) ? ` – ${assigneeNames(a)}` : ''}${a.carried && d.actions.some((c) => c.fromAction === a.id) ? T(' (übernommen)') : ''}`);
  }
  return out.join('\n');
}

export async function openSummary() {
  const d = await summaryData();
  const md = summaryMarkdown(d);
  // Die Bewertung zum Abschluss zählt erst, wenn sie aufgelöst ist
  const { poll } = app.session;
  const waiting = poll && !poll.closed && poll.participants ? h('div', { class: 'notice warn row wrap', id: 'summary-poll' }, h('span', {}, T('Die laufende Umfrage fehlt hier noch, weil ihr Ergebnis nicht aufgelöst ist.')),
    canSteer() ? h('button', { class: 'btn small', onclick: async () => {
      op({ op: 'poll', action: 'close' });
      for (let i = 0; i < 50 && app.session.poll?.id === poll.id && !app.session.poll.closed; i++) await new Promise((done) => setTimeout(done, 100));
      m.close();
      openSummary();
    } }, T('Auflösen und aufnehmen')) : null) : null;
  const pre = h('textarea', { class: 'summary-text', rows: 16, readonly: true }, md);
  const send = async (body, ok) => {
    try {
      const r = await api(`/api/boards/${app.boardId}/summary`, { method: 'POST', body: { lines: md.split('\n').filter((l) => l.trim()), ...body } });
      toast(ok(r), 4000);
    } catch (e) {
      toast(e.message, 5000);
    }
  };
  const m = modal(T('Retro-Zusammenfassung'), h('div', { class: 'form' },
    h('p', { class: 'muted' }, !app.canCopy ? T('Themen, Stimmung und Maßnahmen dieser Retro. Kopieren und Exportieren hat der Besitzer eingeschränkt.') : T('Themen, Stimmung und Maßnahmen dieser Retro – zum Kopieren, Herunterladen, Drucken oder Verschicken.')),
    waiting, pre,
    !app.canCopy ? null : h('div', { class: 'row wrap' },
      h('button', { class: 'btn small', onclick: () => copyText(md) }, T('Kopieren')),
      h('button', { class: 'btn small', onclick: () => download(safeName(app.name) + '-' + T('zusammenfassung') + '.md', new Blob([md], { type: 'text/markdown' })) }, T('Als Markdown herunterladen')),
      h('button', { class: 'btn small', onclick: () => printSummary(md) }, T('Drucken / PDF')),
      isFacilitator() && app.boardMeta?.mailEnabled ? h('button', { class: 'btn small', onclick: () => send({ email: true }, (r) => (typeof r.mailed === 'number' ? T`Zusammenfassung verschickt, angeschrieben: höchstens ${r.mailed}. Wer E-Mail-Benachrichtigungen abgeschaltet hat, bekommt keine.` : T('Zusammenfassung verschickt'))) }, T('Per E-Mail an Mitglieder')) : null,
      isFacilitator() && app.boardMeta?.team ? h('button', { class: 'btn small', onclick: () => send({ webhook: true }, () => T('An den Team-Kanal geschickt (sofern ein Team-Webhook eingerichtet ist)')) }, T('An Team-Kanal')) : null),
    app.canCopy && isFacilitator() && app.boardMeta?.mailEnabled ? h('p', { class: 'muted small' }, T('Die E-Mail geht an alle mit eigenem Zugang zum Board, auch über Team oder Arbeitsbereich. Wer nur über den Link dabei ist, bekommt keine.')) : null,
    app.viewOnly || !app.canCopy ? null : h('div', { class: 'form-actions' }, h('button', { class: 'btn primary', onclick: () => {
      m.close();
      nextRetro();
    } }, T('Nächste Retro anlegen …')))), { wide: true });
}

function printSummary(md) {
  const win = window.open('', '_blank');
  if (!win) return toast(T('Pop-up wurde blockiert'));
  const html = md.split('\n').map((l) => {
    if (l.startsWith('# ')) return `<h1>${esc(l.slice(2))}</h1>`;
    if (l.startsWith('## ')) return `<h2>${esc(l.slice(3))}</h2>`;
    if (/^\s*- /.test(l)) return `<p style="margin:2px 0 2px ${l.startsWith('  ') ? 36 : 12}px">• ${esc(l.replace(/^\s*- /, '')).replace(/\*\*(.+?)\*\*/g, '<b>$1</b>')}</p>`;
    return l ? `<p>${esc(l)}</p>` : '';
  }).join('');
  win.document.write(`<!doctype html><meta charset="utf-8"><title>${esc(app.name)}</title><body style="font-family:sans-serif;max-width:800px;margin:24px auto">${html}</body>`);
  win.document.close();
  setTimeout(() => win.print(), 300);
}

async function nextRetro() {
  const name = await promptDialog(T('Nächste Retro anlegen'), T('Name der nächsten Retro'), T`${app.name.replace(/\s*\([^()]*\)$/, '')} (nächste)`);
  if (name === null) return;
  try {
    const r = await api(`/api/boards/${app.boardId}/next-retro`, { method: 'POST', body: { name } });
    toast(T('Nächste Retro angelegt – die Struktur wurde übernommen, offene Maßnahmen erscheinen dort im Rückblick.'), 5000, { label: T('Öffnen'), onClick: () => (location.href = '/board/' + r.id) });
  } catch (e) {
    toast(e.message);
  }
}

/* ================================================================== */
/* Zufallsauswahl und Redereihenfolge                                  */
/* ================================================================== */

const ppanel = h('div', { id: 'picker-panel', class: 'panel hidden', role: 'status', 'aria-live': 'polite' });
document.body.append(ppanel);
let lastPick = null;
let spinTimer = null;

function participantNames() {
  return [...new Set([app.user.name, ...[...app.peers.values()].map((p) => p.name)].filter(Boolean).map((n) => n.replace(T(' (Gast)'), '')))];
}

function openPicker(kind) {
  const names = h('textarea', { rows: 8 }, participantNames().join('\n'));
  const form = h('form', { class: 'form', onsubmit: (e) => {
    e.preventDefault();
    const list = names.value.split('\n').map((s) => s.trim()).filter(Boolean);
    if (!list.length) return toast(T('Bitte mindestens einen Namen eintragen'));
    if (!listFits(list, 500, 60)) return; // wie in lib/retro.js
    op({ op: 'picker', action: kind === 'order' ? 'order' : 'spin', names: list });
    m.close();
  } },
  h('p', { class: 'muted' }, kind === 'order' ? T('Alle sehen dieselbe zufällige Reihenfolge – z. B. fürs Vorstellen der Beiträge.') : T('Das Rad wählt zufällig eine Person aus; alle sehen dasselbe Ergebnis.')),
  h('label', {}, T('Namen (einer pro Zeile)'), names),
  h('div', { class: 'form-actions' }, h('button', { type: 'button', class: 'btn', onclick: () => m.close() }, T('Abbrechen')), h('button', { type: 'submit', class: 'btn primary' }, kind === 'order' ? T('Reihenfolge mischen') : T('Rad drehen'))));
  const m = modal(kind === 'order' ? T('Redereihenfolge') : T('Zufallsauswahl'), form);
}

function renderPicker() {
  const p = app.session.picker;
  clearInterval(spinTimer);
  ppanel.classList.toggle('hidden', !p);
  if (!p) return;
  const steer = canSteer();
  const head = h('div', { class: 'disc-head' }, h('span', { class: 'muted small' }, p.kind === 'order' ? T('Redereihenfolge') : T('Zufallsauswahl')), h('span', { class: 'spacer' }),
    h('button', { class: 'icon-btn small', title: steer ? T('Für alle schließen') : T('Ausblenden'), html: ICONS.close, onclick: () => (steer ? op({ op: 'picker', action: 'clear' }) : ppanel.classList.add('hidden')) }));
  ppanel.innerHTML = '';
  ppanel.append(head);
  if (p.kind === 'order') {
    ppanel.append(h('ol', { class: 'picker-order' }, p.order.map((i) => h('li', {}, p.names[i]))));
    return;
  }
  const big = h('div', { class: 'picker-name' });
  ppanel.append(big, steer ? h('button', { class: 'btn small', onclick: () => op({ op: 'picker', action: 'spin', names: p.names }) }, T('Nochmal drehen')) : '');
  const fresh = lastPick !== p.at && Date.now() - p.at < 4000 && !matchMedia('(prefers-reduced-motion: reduce)').matches;
  lastPick = p.at;
  if (!fresh) {
    big.textContent = '🎯 ' + p.names[p.result];
    return;
  }
  // kurz durch die Namen laufen, dann beim Ergebnis anhalten
  // Immer gleich lang, auch bei vielen Namen: Der Lauf beginnt so, dass er beim Ergebnis endet
  const count = p.names.length, steps = 24;
  let left = steps;
  big.classList.add('spinning');
  spinTimer = setInterval(() => {
    big.textContent = p.names[(p.result + count * steps - left) % count];
    if (--left < 0) {
      clearInterval(spinTimer);
      big.classList.remove('spinning');
      big.textContent = '🎯 ' + p.names[p.result];
    }
  }, 90);
}

/* ================================================================== */
/* Menü, Kontextleiste, Ereignisse                                     */
/* ================================================================== */

// Auch die Befehlssuche bietet diese Einträge an
export function retroItems() {
  const r = app.session.retro;
  const steer = canSteer();
  return [
    { header: T('Retro') },
    !steer ? null : r && r.active
      ? { label: T('Retro-Ablauf beenden'), icon: 'stop', onClick: () => op({ op: 'retro', action: 'stop' }) }
      : { label: T('Retro-Ablauf starten …'), icon: 'play', onClick: openStart },
    '-',
    { label: T('Maßnahmen'), icon: 'tasks', onClick: () => showSidePanel('actions') },
    { label: T('Zusammenfassung'), icon: 'download', onClick: openSummary },
    { label: T('Umfrage-Verlauf'), icon: 'activity', onClick: () => app.emit('openPollHistory') },
    app.viewOnly || !app.canCopy ? null : { label: T('Nächste Retro anlegen …'), icon: 'plus', onClick: nextRetro },
  ].filter(Boolean);
}

app.on('moderateItems', (list) => {
  const steer = canSteer();
  list.push({ key: 'retro', order: 30, label: T('Retro'), icon: 'retro', active: !!app.session.retro?.active, items: retroItems });
  if (!steer) return;
  list.push({ key: 'poll', order: 70, label: T('Umfrage …'), icon: 'vote', onClick: () => app.emit('openPollDialog') });
  list.push({ key: 'picker', order: 80, label: T('Zufallsauswahl …'), icon: 'users', onClick: () => openPicker('wheel') });
  list.push({ key: 'order', order: 81, label: T('Redereihenfolge …'), icon: 'users', onClick: () => openPicker('order') });
});

// Zur Vorlage passender Ablauf: nur ein Angebot für die, die steuern dürfen. Eine laufende Sitzung bleibt unberührt.
function offerFlow(offer) {
  const busy = () => !!app.session.timer || !!(app.session.retro && app.session.retro.active);
  if (!offer || app.viewOnly || !canSteer() || busy()) return;
  if (offer.retro) return toast(T('Geführten Retro-Ablauf starten?'), 12000, { label: T('Starten'), onClick: () => !busy() && openStart() });
  if (!offer.timer) return;
  const active = () => !!(app.session.privateMode && app.session.privateMode.active);
  const usePrivate = offer.private && !active();
  toast(usePrivate ? T`Timer (${offer.timer} Min.) und Privatmodus starten?` : T`Timer mit ${offer.timer} Minuten starten?`, 12000, {
    label: T('Starten'),
    onClick: () => {
      // Das Angebot steht einige Sekunden: Was inzwischen läuft, bleibt, wie es ist
      if (busy()) return;
      if (usePrivate && !active()) op({ op: 'privateMode', active: true });
      startTimer(offer.timer);
    },
  });
}
app.on('templateOffer', offerFlow);

// Neu aus einer Vorlage erstelltes Board (siehe dashboard.js)
app.on('loaded', () => {
  const key = 'vibeboard.offer.' + app.boardId;
  try {
    const saved = sessionStorage.getItem(key);
    if (!saved) return;
    sessionStorage.removeItem(key);
    offerFlow(JSON.parse(saved));
  } catch {
    /* Speicher gesperrt oder Inhalt unbrauchbar – dann eben ohne Angebot */
  }
});

// Im Hauptblick nur bei laufender Retro: Sonst stören die Knöpfe und bleiben im „Mehr“-Menü erreichbar
app.on('ctxItems', (items, sel, { locked, one }) => {
  if (locked || app.viewOnly) return;
  const primary = !!app.session.retro?.active;
  const contributions = sel.filter((e) => !['frame', 'connector', 'comment'].includes(e.type));
  if (contributions.length && contributions.length === sel.length) items.push({ label: T('Themengruppe bilden'), icon: 'topicGroup', primary, onClick: () => makeTopic(sel) });
  if (one && (one.type === 'sticky' || one.type === 'text' || (one.type === 'frame' && one.kind === 'topic'))) {
    items.push({ label: T('Als Maßnahme festhalten'), icon: 'action', primary, onClick: () => openActionDialog({ title: textOf(one).slice(0, 200), near: one }) });
  }
  if (one && one.type === 'card' && one.action) items.push({ label: T('Maßnahme bearbeiten'), icon: 'action', primary, onClick: () => openActionDialog({ el: one, title: one.title }) });
});

app.on('session', (kind) => {
  if (kind === 'all' || kind === 'retro' || kind === 'discussion') renderBar(kind === 'retro');
  if (kind === 'all' || kind === 'discussion') renderDiscussion();
  if (kind === 'all' || kind === 'picker') renderPicker();
  if (kind === 'moderation') {
    renderBar();
    renderDiscussion();
    renderPicker();
  }
});
// Ist die Leitung gegangen, dürfen andere übernehmen
app.on('peers', () => app.session.retro?.active && renderBar());
// Rückblick: Jemand hat eine Maßnahme der letzten Retro abgehakt oder übernommen
app.on('actionsChanged', () => {
  prevCache = null;
  if (currentSidePanel() === 'actions') renderSidePanel();
});

// Maßnahmen-Panel aktuell halten, wenn sich Karten ändern
app.on('render', throttle(() => {
  if (currentSidePanel() !== 'actions') return;
  if (actionsNow() !== actionSig) renderSidePanel();
}, 600));
app.on('loaded', () => {
  if (app.prevRetro && !sessionStorage.getItem('seriesHint:' + app.boardId)) {
    sessionStorage.setItem('seriesHint:' + app.boardId, '1');
    toast(T('Diese Retro gehört zu einer Serie – offene Maßnahmen der letzten Retro findest du unter „Maßnahmen“.'), 5000, { label: T('Anzeigen'), onClick: () => showSidePanel('actions') });
  }
});
