'use strict';
// Abstimmungen auf dem Board: Zustand prüfen, Stimmen zählen und je Person geschwärzt ausliefern. Der Zustand liegt in b.session.voting.
//
// Stimmen und Fertigmeldungen verwaltet nur der Server. Solange die Abstimmung läuft, erfährt jede Person nur ihre eigenen Stimmen und
// die Zahl der Fertigen. Danach stehen fremde Stimmen unter neutralen Schlüsseln (x1, x2 …), je Element nach Zahl sortiert: Summen und
// Anzahl der Abstimmenden stimmen, aber niemand kann Stimmen einer Person oder über Elemente hinweg zuordnen.
const { validId, cleanJson, toNumber } = require('./sanitize');

const KINDS = new Set(['dots', 'approval']); // Punkte verteilen oder zustimmen/ablehnen
const NEVER = new Set(['frame', 'connector', 'comment', 'pen']);
const VOTE_TYPES = new Set(['sticky', 'card', 'shape', 'text', 'image', 'file', 'link', 'table', 'code', 'emoji', 'doc']);
const MAX_TITLE = 300;
const MAX_MINUTES = 180;
const QUIET_MINUTES = 60;

const int = (v, min, max, fallback) => (Number.isFinite(toNumber(v)) && v !== null && v !== '' ? Math.max(min, Math.min(max, Math.round(toNumber(v)))) : fallback);

// Einstellungen einer neuen Abstimmung: nur bekannte Felder. Fehlt der Frame des Bereichs, kann niemand abstimmen (siehe votable).
function fresh(v, { uid, name, now }) {
  const types = Array.isArray(v.types) ? [...new Set(v.types.slice(0, 50))].filter((t) => VOTE_TYPES.has(t)) : [];
  const minutes = v.minutes === undefined || v.minutes === null ? null : int(v.minutes, 1, MAX_MINUTES, null);
  const topics = v.target === 'topics';
  // Im Inkognito-Modus dürfte sonst niemand eine liegen gebliebene Abstimmung beenden: Sie endet spätestens nach einer Stunde
  const limit = minutes ?? (v.quiet === true ? QUIET_MINUTES : null);
  return {
    active: v.active !== false,
    startedAt: Number.isSafeInteger(v.startedAt) && v.startedAt > 0 ? v.startedAt : now,
    title: String(typeof v.title === 'string' ? cleanJson(v.title) : '').slice(0, MAX_TITLE),
    votesPerUser: int(v.votesPerUser, 1, 50, 3) || 3,
    kind: KINDS.has(v.kind) && !topics ? v.kind : 'dots',
    ...(topics ? { target: 'topics' } : {}),
    ...(!topics && v.scope !== undefined && v.scope !== null && validId(v.scope) ? { scope: v.scope } : {}),
    ...(!topics && types.length ? { types } : {}),
    ...(v.autoEnd === true ? { autoEnd: true } : {}),
    ...(v.quiet === true ? { quiet: true } : {}),
    ...(limit ? { minutes: limit, endsAt: now + limit * 60000 } : {}),
    votes: Object.create(null),
    done: [],
    // Die Kennung kommt vom Server: Sie entscheidet, wer die Abstimmung beenden darf
    byId: uid,
    by: name,
  };
}

// Nächster Zustand aus dem, was der Browser schickt. Dieselbe Abstimmung (gleiches startedAt) lässt sich nur beenden und wieder öffnen:
// Ihre Regeln stehen fest, sonst änderten sie sich unter schon abgegebenen Stimmen.
function change(prev, v, ctx) {
  if (!v || typeof v !== 'object' || Array.isArray(v)) return null;
  if (!prev || prev.startedAt !== v.startedAt) return fresh(v, ctx);
  const active = v.active !== false;
  if (active === !!prev.active) return prev;
  if (!active) return close(prev, ctx.now);
  const { endedAt, endsAt, ...rest } = prev;
  return { ...rest, active: true, done: [], ...(prev.minutes ? { endsAt: ctx.now + prev.minutes * 60000 } : {}) };
}

function close(v, now) {
  const { endsAt, ...rest } = v;
  return { ...rest, active: false, endedAt: now };
}

// Liegt die Mitte des Elements im Frame? Gleiche Regel im Browser: votable in public/js/vote-rules.js
const inFrame = (el, f) => {
  const cx = el.x + (el.w || 0) / 2, cy = el.y + (el.h || 0) / 2;
  return cx >= f.x && cx <= f.x + f.w && cy >= f.y && cy <= f.y + f.h;
};

function votable(v, el, get) {
  if (!el) return false;
  if (v.target === 'topics') return el.type === 'frame' && el.kind === 'topic';
  if (NEVER.has(el.type) || el.stack) return false;
  if (v.types && !v.types.includes(el.type)) return false;
  if (!v.scope) return true;
  const f = get(v.scope);
  return !!f && f.type === 'frame' && inFrame(el, f);
}

// Eine Stimme. Zurücknehmen geht immer, auch wenn das Element inzwischen eine andere Art hat oder nicht mehr im Bereich liegt.
// sees: darf diese Person das Element sehen? Liefert, ob sich etwas geändert hat.
function vote(b, op, uid, sees) {
  const v = b.session.voting;
  if (!v || !v.active || !validId(op.elId)) return false;
  const el = b.elements.get(op.elId);
  if (!el) return false;
  if (!v.votes || typeof v.votes !== 'object') v.votes = Object.create(null);
  const mine = (Object.hasOwn(v.votes, op.elId) && v.votes[op.elId][uid]) || 0;
  let next;
  if (v.kind === 'approval') {
    if (![1, -1, 0].includes(op.value)) return false;
    next = op.value;
  } else next = mine + (op.delta > 0 ? 1 : -1);
  if (next === mine || (v.kind !== 'approval' && next < 0)) return false;
  const adds = v.kind === 'approval' ? next !== 0 : next > mine;
  if (adds) {
    if (!votable(v, el, (id) => b.elements.get(id)) || !sees(el)) return false;
    if (v.kind !== 'approval' && Object.values(v.votes).reduce((s, m) => s + (m[uid] || 0), 0) >= v.votesPerUser) return false;
  }
  const m = Object.hasOwn(v.votes, op.elId) ? v.votes[op.elId] : (v.votes[op.elId] = {});
  if (next) m[uid] = next;
  else delete m[uid];
  if (!Object.keys(m).length) delete v.votes[op.elId];
  return true;
}

/* Mit einem Element gehen seine Stimmen. Kommt es zurück (Rückgängig, Verlauf), gehören sie wieder dazu, solange dieselbe Abstimmung gilt. */
const MAX_GONE = 5000;

function forget(b, elId) {
  const v = b.session.voting;
  if (!v?.votes || !Object.hasOwn(v.votes, elId)) return;
  const gone = b.goneVotes = b.goneVotes || new Map();
  gone.delete(elId);
  gone.set(elId, { startedAt: v.startedAt, votes: v.votes[elId] });
  if (gone.size > MAX_GONE) gone.delete(gone.keys().next().value);
  delete v.votes[elId];
}

// Wer seine Punkte inzwischen anders verteilt hat, bekommt nur so viele zurück, wie noch frei sind. Liefert, ob es Stimmen gab
function giveBack(b, elId) {
  const kept = b.goneVotes?.get(elId), v = b.session.voting;
  if (!kept) return false;
  b.goneVotes.delete(elId);
  if (!v || v.startedAt !== kept.startedAt) return false;
  if (!v.votes || typeof v.votes !== 'object') v.votes = Object.create(null);
  const used = {};
  for (const m of Object.values(v.votes)) for (const [uid, n] of Object.entries(m)) used[uid] = (used[uid] || 0) + n;
  const back = {};
  for (const [uid, n] of Object.entries(kept.votes)) {
    const fits = v.kind === 'approval' ? n : Math.min(n, v.votesPerUser - (used[uid] || 0));
    if (v.kind === 'approval' ? fits : fits > 0) back[uid] = fits;
  }
  if (!Object.keys(back).length) return false;
  v.votes[elId] = back;
  b.metaDirty = true;
  return true;
}

// „Ich bin fertig“ bzw. doch nicht. Wer weiter abstimmt, bleibt fertig: Es ist nur eine Meldung.
function setDone(v, uid, done) {
  if (!v || !v.active) return false;
  const list = v.done || [];
  if (list.includes(uid) === done) return false;
  v.done = done ? [...list, uid] : list.filter((x) => x !== uid);
  return true;
}

// Ist die laufende Abstimmung vorbei? present: Kennungen der Anwesenden
function over(v, present, now) {
  if (!v || !v.active) return false;
  if (v.endsAt && v.endsAt <= now) return true;
  const done = new Set(v.done || []);
  return !!v.autoEnd && done.size > 0 && present.size > 0 && [...present].every((uid) => done.has(uid));
}

// Ansicht für alle Empfänger einer Verteilung: Der Aufwand für die Stimmen entsteht einmal, nicht je Person. present: Zahl der Anwesenden
function viewer(v, present) {
  if (!v) return () => null;
  const { votes: all = {}, done = [], ...rest } = v;
  const entries = Object.entries(all || {});
  const doneSet = new Set(done);
  if (v.active) {
    const own = new Map();
    for (const [id, m] of entries) {
      for (const [uid, n] of Object.entries(m)) {
        if (!own.has(uid)) own.set(uid, {});
        own.get(uid)[id] = { [uid]: n };
      }
    }
    const base = { ...rest, doneCount: [...present].filter((uid) => doneSet.has(uid)).length, present: present.size };
    return (uid) => ({ ...base, votes: own.get(uid) || {}, mineDone: doneSet.has(uid) });
  }
  const neutral = (m, uid) => {
    const out = {};
    if (uid !== null) out[uid] = m[uid];
    Object.entries(m).filter(([k]) => k !== uid).map(([, n]) => n).sort((a, b) => b - a).forEach((n, i) => (out['x' + (i + 1)] = n));
    return out;
  };
  const shared = new Map(entries.map(([id, m]) => [id, neutral(m, null)]));
  return (uid, hidden = null) => {
    const votes = {};
    for (const [id, m] of entries) if (!hidden || !hidden.has(id)) votes[id] = Object.hasOwn(m, uid) ? neutral(m, uid) : shared.get(id);
    return { ...rest, votes };
  };
}

module.exports = { change, close, vote, forget, giveBack, votable, setDone, over, viewer, VOTE_TYPES };
