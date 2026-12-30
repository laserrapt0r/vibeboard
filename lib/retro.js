'use strict';
// Retro-Werkzeuge im Board: geführter Ablauf, Besprechungsmodus (mit Daumen-Abstimmung), Schnellumfragen,
// Zufallsauswahl und Reaktionen auf Elemente. Der Zustand liegt in der Sitzung des Boards (b.session);
// Rechte und Werte prüft ausschließlich der Server.
const crypto = require('crypto');
const db = require('./db');
const log = require('./log').child('retro');
const { validId, cleanJson, toNumber } = require('./sanitize');
const { plainText } = require('./plain-text');

const STEPS = ['checkin', 'review', 'collect', 'reveal', 'group', 'vote', 'discuss', 'actions', 'close'];
const REACTIONS = ['👍', '❤️', '😂', '🎉', '👏', '🤔', '🔥', '😮', '➕', '✅'];
const REACT_TYPES = new Set(['sticky', 'card', 'shape', 'text', 'image', 'file', 'code', 'table', 'link', 'doc']);
const POLL_KINDS = {
  mood: { values: ['1', '2', '3', '4', '5'] },
  fist: { values: ['0', '1', '2', '3', '4', '5'] },
  roti: { values: ['1', '2', '3', '4', '5'] },
  custom: {},
  health: {},
  // Aktivitäten: Wortwolke, Skala, Rangfolge, Quiz und Matrix. Was eine Stimme sein darf, prüft cleanVote.
  words: {},
  scale: {},
  rank: {},
  quiz: {},
  matrix: {},
};
const MAX_WORD = 30;
const MAX_CLOUD = 60; // verschiedene Begriffe im Ergebnis, die häufigsten zuerst
const MATRIX_STEPS = 10;
const HEALTH_VALUES = ['1', '2', '3']; // rot, gelb, grün
const ACTIVITIES = new Set(['words', 'scale', 'rank', 'quiz', 'matrix']);
// Was der Verlauf neben dem Ergebnis braucht, um es zu zeigen
const detailsOf = (p) => Object.fromEntries(['correct', 'min', 'max', 'low', 'high', 'x', 'y'].filter((k) => ACTIVITIES.has(p.kind) && p[k] !== undefined).map((k) => [k, p[k]]));
const ROMAN = ['up', 'side', 'down'];

// Freitext, den alle zu sehen bekommen. Zahlen gelten als Text, etwa bei Antworten und Begriffen.
const phrase = (v, n) => plainText(typeof v === 'number' ? String(v) : v, n);
const phrases = (list, n, max) => (Array.isArray(list) ? list : []).slice(0, 100).map((v) => phrase(v, n)).filter(Boolean).slice(0, max);
const wordKey = (w) => w.normalize('NFKC').replace(/\p{Cf}/gu, '').toLowerCase().replace(/\s+/g, ' ');
const intIn = (v, min, max, fallback) => (Number.isInteger(v) && v >= min && v <= max ? v : fallback);
const randInt = (n) => crypto.randomInt(0, n);

/* ---------------- Umfragen: Stimmen bleiben anonym ---------------- */

// Ergebnis ohne Personenbezug: Anzahl je Wert (bei Health-Check je Thema)
function pollResults(p) {
  const votes = Object.values(p.votes || {});
  if (p.kind === 'health') {
    const out = {};
    for (const it of p.items || []) {
      out[it.id] = Object.fromEntries(HEALTH_VALUES.map((v) => [v, 0]));
      for (const v of votes) if (v && HEALTH_VALUES.includes(v[it.id])) out[it.id][v[it.id]]++;
    }
    return { items: out };
  }
  if (p.kind === 'words') return cloudOf(votes);
  if (p.kind === 'rank') return { places: p.options.map((_, i) => (votes.length ? round2(votes.reduce((sum, v) => sum + v.indexOf(i) + 1, 0) / votes.length) : 0)) };
  if (p.kind === 'matrix') {
    return { points: p.options.map((_, i) => {
      const at = votes.map((v) => v[i]).filter(Boolean);
      return at.length ? [round2(at.reduce((s, a) => s + a[0], 0) / at.length), round2(at.reduce((s, a) => s + a[1], 0) / at.length), at.length] : null;
    }) };
  }
  const counts = {};
  for (const v of votes) counts[v] = (counts[v] || 0) + 1;
  return { counts };
}

const round2 = (v) => Math.round(v * 100) / 100;

// Begriffe zusammenzählen, Groß- und Kleinschreibung egal. Die Reihenfolge hängt nur von Häufigkeit und Wort ab, nie davon, wer
// abgestimmt hat: votes ist nach Benutzernummer sortiert.
function cloudOf(votes) {
  const byText = (a, b) => (a < b ? -1 : a > b ? 1 : 0);
  const all = new Map();
  for (const w of votes.flat()) {
    const forms = all.get(wordKey(w)) || new Map();
    all.set(wordKey(w), forms.set(w, (forms.get(w) || 0) + 1));
  }
  const list = [...all.values()].map((forms) => ({
    w: [...forms].sort((a, b) => b[1] - a[1] || byText(a[0], b[0]))[0][0],
    n: [...forms.values()].reduce((a, b) => a + b, 0),
  })).sort((a, b) => b.n - a.n || byText(a.w, b.w));
  return { words: list.slice(0, MAX_CLOUD), different: list.length };
}

// Angaben je Art aus der Startoperation, null bei unbrauchbaren
function activityOf(kind, op) {
  if (kind === 'words') return { perPerson: intIn(op.perPerson, 1, 5, 3) };
  if (kind === 'scale') return { min: intIn(op.min, 0, 1, 1), max: intIn(op.max, 3, 10, 5), low: phrase(op.low, 40), high: phrase(op.high, 40) };
  if (kind === 'matrix') {
    const options = phrases(op.options, 80, 8);
    const axis = (v) => [phrase(v?.[0], 40), phrase(v?.[1], 40)];
    return options.length ? { options, x: axis(op.x), y: axis(op.y) } : null;
  }
  // Leere Zeilen fallen weg: Die Nummer der richtigen Antwort zählt darum in der Liste, wie sie ankam
  const list = (Array.isArray(op.options) ? op.options : []).slice(0, 100).map((v, i) => ({ i, t: phrase(v, 80) })).filter((o) => o.t).slice(0, 8);
  if (list.length < 2) return null;
  const options = list.map((o) => o.t);
  if (kind === 'rank') return { options };
  const correct = list.findIndex((o) => o.i === op.correct);
  return correct < 0 ? null : { options, correct };
}

const scaleValues = (p) => Array.from({ length: p.max - p.min + 1 }, (_, i) => String(p.min + i));

// Eine Stimme in geprüfter Form: undefined ist ungültig, null nimmt sie zurück
function cleanVote(p, value) {
  if (value === null) return null;
  if (p.kind === 'words') {
    if (!Array.isArray(value)) return undefined;
    const seen = new Map();
    for (const w of phrases(value, MAX_WORD, p.perPerson)) if (!seen.has(wordKey(w))) seen.set(wordKey(w), w);
    return seen.size ? [...seen.values()] : null;
  }
  if (p.kind === 'rank') {
    const n = p.options.length;
    return Array.isArray(value) && value.length === n && new Set(value).size === n && value.every((i) => Number.isInteger(i) && i >= 0 && i < n) ? [...value] : undefined;
  }
  if (p.kind === 'matrix') {
    if (!Array.isArray(value) || value.length > p.options.length) return undefined;
    const ok = (v) => Number.isInteger(v) && v >= 0 && v <= MATRIX_STEPS;
    const out = p.options.map((_, i) => (Array.isArray(value[i]) && value[i].length === 2 && value[i].every(ok) ? [...value[i]] : null));
    return out.some(Boolean) ? out : null;
  }
  const allowed = p.kind === 'custom' || p.kind === 'quiz' ? (p.options || []).map((_, i) => String(i)) : p.kind === 'scale' ? scaleValues(p) : POLL_KINDS[p.kind].values;
  return (typeof value === 'string' || typeof value === 'number') && allowed.includes(String(value)) ? String(value) : undefined;
}

// Die Lösung eines Quiz erfährt vor dem Auflösen niemand, auch nicht, wer es gestartet hat oder moderiert.
// Ansicht für eine Person: vor dem Schließen nur die Zahl der Teilnehmenden und die eigene Stimme
function redactPoll(p, uid) {
  if (!p) return p;
  const { votes, correct, ...rest } = p;
  const n = Object.keys(votes || {}).length;
  const mine = votes && Object.hasOwn(votes, String(uid)) ? votes[String(uid)] : null;
  return { ...rest, participants: p.closed ? p.participants : n, mine, ...(p.closed ? (correct === undefined ? {} : { correct }) : { results: null }) };
}

function redactSession(session, uid) {
  if (!session || !session.poll) return session;
  return { ...session, poll: redactPoll(session.poll, uid) };
}

/* ---------------- Operationen ---------------- */

// Thema einer Besprechung: Titel und Stimmen, wie sie auf dem Board stehen. Welche Themen es sind und ihre Reihenfolge bestimmt, wer die Besprechung
// startet. Private Beiträge behalten ihren Text für sich, eine laufende Abstimmung ihren Stand.
function topicOf(b, id) {
  const el = b.elements.get(id), v = b.session.voting;
  const votes = v && !v.active && v.votes && Object.hasOwn(v.votes, id) ? Math.max(0, Object.values(v.votes[id]).reduce((a, n) => a + n, 0)) : 0; // Ablehnungen zählen −1
  return { id, title: el.priv ? '' : phrase(el.title || el.text || el.label, 120), votes };
}

// Alle Themen in der Reihenfolge der Stimmen: Themengruppen, ohne solche die bewerteten Beiträge. Nur hier stehen die Stimmen aller fest.
function rankedTopics(b, ctx) {
  const v = b.session.voting, hidden = ctx.hiddenIds(), seen = (el) => el && !(el.priv && String(el.priv) !== ctx.uid) && !hidden.has(el.id);
  let list = [...b.elements.values()].filter((el) => el.type === 'frame' && el.kind === 'topic' && seen(el));
  if (!list.length && v && !v.active) list = Object.keys(v.votes || {}).map((id) => b.elements.get(id)).filter(seen);
  return list.map((el) => topicOf(b, el.id)).sort((x, y) => y.votes - x.votes || x.title.localeCompare(y.title)).slice(0, 100);
}

// Umfrage auflösen. Einzelstimmen werden dabei verworfen, übrig bleibt nur das Ergebnis.
function closePoll(b) {
  const p = b.session.poll;
  p.results = pollResults(p);
  p.participants = Object.keys(p.votes || {}).length;
  p.closed = true;
  p.closedAt = Date.now();
  p.votes = {};
  if (!p.participants) return;
  db.query('INSERT INTO board_polls (board_id, kind, question, results, participants) VALUES ($1, $2, $3, $4, $5)',
    [b.id, p.kind, p.question, JSON.stringify(cleanJson({ ...p.results, options: p.options, labels: p.items, ...detailsOf(p) })), p.participants])
    .catch((e) => log.error('Umfrage-Ergebnis konnte nicht gespeichert werden', { boardId: b.id, err: e }));
}

const openVotes = (s) => !!s.poll && !s.poll.closed && Object.keys(s.poll.votes || {}).length > 0;
const ended = (r) => (r?.startedAt ? { active: false, startedAt: r.startedAt } : null); // Der Beginn bleibt für die Zusammenfassung

// Beim Archivieren: Danach könnte niemand mehr etwas davon beenden. Eine Umfrage mit Stimmen kommt vorher in den Verlauf. Liefert, ob etwas lief.
function finish(b) {
  const s = b.session;
  if (!s.retro?.active && !s.discussion && !s.picker && !s.poll && !s.estimation) return false;
  if (openVotes(s)) closePoll(b);
  Object.assign(s, { retro: ended(s.retro), discussion: null, picker: null, poll: null, estimation: null });
  return true;
}

// Wo die Besprechung dieser Retro stand, falls sie später weitergeht
const talkOf = (d) => ({ at: d.topics[d.index]?.id, done: d.done, order: d.topics.map((t) => t.id) });

// ctx: { sender, uid, fac, canSteer, reserved, all, revertSession, blocked, schedule, hiddenIds, privateHeld, refuseStep, next }. hiddenIds: Kennungen von allem, was jetzt, mitten im Paket, verborgen ist. privateHeld: Diese Person darf den laufenden privaten Modus
// nicht umstellen. refuseStep: Was im Paket noch zu diesem Schritt gehört, gilt auch nicht. next: führt eine weitere Operation derselben Person
// gleich danach aus, mit allen Prüfungen und bevor etwas anderes an die Reihe kommt
// Liefert true, wenn die Operation hierher gehört
function apply(b, op, ctx) {
  const s = b.session;
  const steerOnly = (key, valueFn) => {
    if (!ctx.canSteer) {
      ctx.revertSession({ op: key, [key]: valueFn() });
      ctx.blocked(ctx.steerBlock);
      return false;
    }
    return true;
  };
  switch (op.op) {
    case 'retro': {
      if (!steerOnly('retro', () => s.retro || null)) {
        if (op.action !== 'stop') ctx.refuseStep();
        return true;
      }
      // „Anonym“ ist eine Zusage: Läuft schon ein privater Modus mit Namen, den diese Person nicht umstellen darf, beginnt das Sammeln nicht
      const named = (step, opts) => {
        if (step !== 'collect' || !opts.anonymous || !s.privateMode?.active || s.privateMode.anonymous || !ctx.privateHeld()) return false;
        ctx.revertSession({ op: 'retro', retro: s.retro || null });
        ctx.blocked('notAnonymous');
        ctx.refuseStep();
        return true;
      };
      if (op.action === 'start') {
        const steps = (Array.isArray(op.steps) ? op.steps : STEPS).filter((x) => STEPS.includes(x));
        const o = op.opts && typeof op.opts === 'object' ? op.opts : {};
        const minutes = (v, d) => Math.max(0, Math.min(60, Math.round(toNumber(v ?? d)) || 0));
        const opts = {
          anonymous: o.anonymous !== false, collectMin: minutes(o.collectMin, 7), groupMin: minutes(o.groupMin, 5),
          votes: Math.max(1, Math.min(20, Math.round(toNumber(o.votes) || 3))), discussMin: minutes(o.discussMin, 5),
        };
        const order = steps.length ? [...new Set(steps)] : STEPS;
        if (named(order[0], opts)) return true;
        s.retro = { active: true, steps: order, step: 0, opts, by: ctx.sender.user.name, byId: ctx.uid, startedAt: Date.now() };
        // Verdeckt vom ersten Beitrag an: Käme der private Modus erst mit einer späteren Nachricht, stünde bis dahin alles offen und mit Namen da
        const pm = s.privateMode;
        if (order[0] === 'collect' && !(pm?.active && (pm.anonymous || !opts.anonymous))) ctx.next({ op: 'privateMode', active: true, anonymous: opts.anonymous });
      } else if (op.action === 'step' && s.retro && s.retro.active) {
        const i = Math.round(toNumber(op.step));
        if (!(i >= 0 && i < s.retro.steps.length) || named(s.retro.steps[i], s.retro.opts || {})) return true;
        s.retro = { ...s.retro, step: i, stepAt: Date.now() };
      } else if (op.action === 'stop') {
        // Nach dem letzten Schritt löst kein Wechsel mehr die Umfrage auf: Ohne das fehlte die Bewertung in Zusammenfassung und Verlauf
        if (s.retro?.active && openVotes(s)) ctx.next({ op: 'poll', action: 'close' });
        s.retro = ended(s.retro);
      }
      else return true;
      ctx.all.push({ op: 'retro', retro: s.retro || null });
      b.metaDirty = true;
      return true;
    }
    case 'discussion': {
      if (!steerOnly('discussion', () => s.discussion || null)) return true;
      const d = s.discussion;
      if (op.action === 'start') {
        // byVotes: Browser seit 4.55.5. Ältere schicken ihre eigene Liste, auch dieser Weg bleibt.
        const topics = op.byVotes === true ? rankedTopics(b, ctx) : (Array.isArray(op.topics) ? op.topics : []).slice(0, 100)
          .filter((t) => t && validId(t.id) && b.elements.has(t.id) && !ctx.hiddenIds().has(t.id))
          .map((t) => topicOf(b, t.id));
        if (!topics.length) {
          if (op.byVotes === true) ctx.blocked('noTopics');
          return true;
        }
        const perTopicMs = Math.max(0, Math.min(60, Math.round(toNumber(op.minutes) || 0))) * 60000;
        s.discussion = { active: true, topics, index: 0, perTopicMs, done: [], by: ctx.sender.user.name, startedAt: Date.now(), roman: null };
        // Geschlossen oder verlassen und wieder geöffnet: weiter an derselben Stelle
        const talk = op.byVotes === true && s.retro?.active ? s.retro.talk : null;
        if (talk) {
          const done = topics.map((t) => t.id).filter((id) => talk.done.includes(id));
          // Haben neue Stimmen die Reihenfolge geändert, gilt die alte Stelle nicht mehr: Vorn steht dann ein noch offenes Thema mit mehr Stimmen
          const left = (talk.order || []).filter((id) => topics.some((t) => t.id === id));
          const at = topics.every((t, i) => t.id === left[i]) ? topics.findIndex((t) => t.id === talk.at) : -1;
          Object.assign(s.discussion, { done, index: at >= 0 && !done.includes(talk.at) ? at : Math.max(0, topics.findIndex((t) => !done.includes(t.id))) });
        }
        if (op.byVotes === true && perTopicMs) ctx.next({ op: 'timer', timer: { duration: perTopicMs, running: true, endsAt: Date.now() + perTopicMs, remaining: perTopicMs, ...(s.timer?.music ? { music: true } : {}) } });
      } else if (d && op.action === 'goto') {
        const i = Math.round(toNumber(op.index));
        // from: das Thema, das die Person vor sich hatte. Ein zweiter Klick darauf hakt nicht auch das nächste ab.
        if (!(i >= 0 && i < d.topics.length) || (op.from !== undefined && op.from !== d.topics[d.index].id)) return true;
        const done = op.markDone && !d.done.includes(d.topics[d.index].id) ? [...d.done, d.topics[d.index].id] : d.done;
        s.discussion = { ...d, index: i, done, roman: null, topicAt: Date.now() };
      } else if (d && op.action === 'roman') {
        // Lean Coffee: „Weiter diskutieren?“ – Daumen hoch / seitlich / runter
        s.discussion = { ...d, roman: op.open ? { open: true, votes: {}, at: Date.now() } : d.roman ? { ...d.roman, open: false } : null };
      } else if (op.action === 'stop') {
        // Eine Besprechung aus der Zeit vor dieser Retro sagt über deren Stand nichts
        if (d && s.retro?.active && d.startedAt >= s.retro.startedAt) {
          s.retro = { ...s.retro, talk: talkOf(d) };
          ctx.all.push({ op: 'retro', retro: s.retro });
        }
        s.discussion = null;
      }
      else return true;
      ctx.all.push({ op: 'discussion', discussion: s.discussion || null });
      b.metaDirty = true;
      return true;
    }
    case 'poll': {
      if (!steerOnly('poll', () => redactPoll(s.poll || null, ctx.uid))) return true;
      if (op.action === 'start') {
        const kind = typeof op.kind === 'string' && Object.hasOwn(POLL_KINDS, op.kind) ? op.kind : 'mood';
        const p = { id: Date.now(), kind, question: phrase(op.question, 200), by: ctx.sender.user.name, startedAt: Date.now(), closed: false, votes: {} };
        if (kind === 'custom') {
          p.options = (Array.isArray(op.options) ? op.options : []).map((o) => phrase(o, 80)).filter(Boolean).slice(0, 8);
          if (p.options.length < 2) return true;
        }
        if (kind === 'health') {
          p.items = (Array.isArray(op.items) ? op.items : []).map((o, i) => ({ id: 'i' + i, label: phrase(o, 80) })).filter((o) => o.label).slice(0, 12);
          if (!p.items.length) return true;
        }
        if (ACTIVITIES.has(kind)) {
          const more = activityOf(kind, op);
          if (!more) return true;
          Object.assign(p, more);
        }
        s.poll = p;
      } else if (s.poll && op.action === 'close' && !s.poll.closed) {
        closePoll(b);
      } else if (op.action === 'clear') s.poll = null;
      else return true;
      b.metaDirty = true;
      ctx.personal.push({ op: 'poll', poll: s.poll || null });
      return true;
    }
    case 'picker': {
      if (!steerOnly('picker', () => s.picker || null)) return true;
      if (op.action === 'clear') s.picker = null;
      else {
        const names = [...new Set((Array.isArray(op.names) ? op.names : []).map((n) => phrase(n, 60)).filter(Boolean))].slice(0, 500);
        if (!names.length) return true;
        if (op.action === 'spin') s.picker = { kind: 'wheel', names, result: randInt(names.length), at: Date.now(), by: ctx.sender.user.name };
        else if (op.action === 'order') {
          const order = names.map((_, i) => i);
          for (let i = order.length - 1; i > 0; i--) {
            const j = randInt(i + 1);
            [order[i], order[j]] = [order[j], order[i]];
          }
          s.picker = { kind: 'order', names, order, at: Date.now(), by: ctx.sender.user.name };
        } else return true;
      }
      ctx.all.push({ op: 'picker', picker: s.picker || null });
      b.metaDirty = true;
      return true;
    }
    default:
      return false;
  }
}

// Stimme in einer Umfrage – auch Betrachter; die Person kommt aus der Sitzung, die Stimme bleibt anonym
function vote(b, op, user, send) {
  const p = b.session.poll;
  if (!p || p.closed || b.removed) return;
  const uid = String(user.id), before = JSON.stringify(p.votes[uid]);
  if (op.value === null) delete p.votes[uid];
  else if (p.kind === 'health') {
    const v = op.value && typeof op.value === 'object' ? op.value : {};
    const clean = {};
    for (const it of p.items || []) if (HEALTH_VALUES.includes(phrase(v[it.id], 9))) clean[it.id] = phrase(v[it.id], 9);
    if (!Object.keys(clean).length) return;
    p.votes[uid] = clean;
  } else {
    const value = cleanVote(p, op.value);
    if (value === undefined) return;
    if (value === null) delete p.votes[uid];
    else p.votes[uid] = value;
  }
  if (JSON.stringify(p.votes[uid]) === before) return; // nichts geändert: weder speichern noch verteilen
  b.metaDirty = true;
  send();
}

// Lean-Coffee-Daumen: öffentlich (wie Handzeichen), auch für Betrachter
function romanVote(b, op, user) {
  const d = b.session.discussion;
  if (!d || !d.roman || !d.roman.open || b.removed) return false;
  const uid = String(user.id);
  if (op.value === null) delete d.roman.votes[uid];
  else if (ROMAN.includes(op.value)) d.roman.votes[uid] = op.value;
  else return false;
  b.metaDirty = true;
  return true;
}

// Reaktion (Emoji) auf ein Element an- oder abschalten
function react(b, op, user) {
  if (!validId(op.id) || !REACTIONS.includes(op.emoji) || b.removed) return null;
  const el = b.elements.get(op.id);
  if (!el || !REACT_TYPES.has(el.type) || (el.priv && String(el.priv) !== String(user.id))) return null;
  const uid = String(user.id);
  const r = { ...(el.reactions || {}) };
  const set = { ...(r[op.emoji] || {}) };
  if (set[uid]) delete set[uid];
  else {
    if (Object.keys(set).length >= 200) return null;
    set[uid] = phrase(user.display_name || user.username, 60);
  }
  if (Object.keys(set).length) r[op.emoji] = set;
  else delete r[op.emoji];
  const next = { ...el, reactions: r };
  if (!Object.keys(r).length) delete next.reactions;
  b.elements.set(el.id, next);
  b.dirty.add(el.id);
  return next;
}

module.exports = { topicOf, apply, finish, vote, romanVote, react, redactPoll, redactSession, pollResults, STEPS, REACTIONS, REACT_TYPES, POLL_KINDS };
