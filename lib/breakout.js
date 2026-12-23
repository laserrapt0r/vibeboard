'use strict';
// Gruppenarbeit: Anwesende verteilen sich auf Frames. Zustand in boards.session.breakout:
//   { active, by, byId, startedAt, hold, frames: [Kennungen], assign: { Person: Frame oder '' } }
// '' heißt: bewusst keinem Frame zugeteilt. Die ganze Zuteilung sehen nur, wer die Gruppenarbeit begonnen hat und wer moderiert; alle anderen
// erfahren ihren eigenen Frame. hold hält nur die Ansicht im Browser fest und ist kein Zugriffsschutz, dafür gibt es verborgene Bereiche.
const crypto = require('crypto');

const MAX_FRAMES = 50;
const MAX_PEOPLE = 1000;
const UID_RE = /^\d{1,18}$/;

// all: Diese Person leitet die Gruppenarbeit (boards.guidesBreakout)
function redact(bo, uid, all) {
  if (!bo || all) return bo;
  const { assign, frames, byId, ...rest } = bo;
  return { ...rest, mine: (Object.hasOwn(assign, String(uid)) && assign[String(uid)]) || null };
}

function shuffled(list) {
  const out = [...list];
  for (let i = out.length - 1; i > 0; i--) {
    const k = crypto.randomInt(i + 1);
    [out[i], out[k]] = [out[k], out[i]];
  }
  return out;
}

// Der Frame mit den wenigsten Personen. here: nur Anwesende zählen, sonst blieben Plätze Gegangener besetzt
function emptiest(bo, here) {
  const n = new Map(bo.frames.map((f) => [f, 0]));
  for (const [uid, f] of Object.entries(bo.assign)) if (n.has(f) && here.has(uid)) n.set(f, n.get(f) + 1);
  return bo.frames.reduce((best, f) => (n.get(f) < n.get(best) ? f : best));
}

function distribute(frames, people) {
  const order = shuffled(frames);
  return Object.fromEntries(shuffled(people).map((uid, i) => [uid, order[i % order.length]]));
}

/**
 * ctx: { uid, name, mayStart, leads, usable(id): Frame, den alle Beteiligten sehen, people(): anwesende Teilnehmende als Set }
 * Liefert { breakout } mit dem neuen Stand oder { refused } mit dem Grund ('' ohne Meldung).
 */
function apply(cur, op, ctx) {
  if (op.action === 'start') {
    if (!ctx.mayStart) return { refused: 'reserved' };
    if (cur) return { refused: 'breakout' };
    const frames = [...new Set(Array.isArray(op.frames) ? op.frames.slice(0, MAX_FRAMES) : [])].filter(ctx.usable);
    if (!frames.length) return { refused: '' };
    const people = [...ctx.people()].slice(0, MAX_PEOPLE);
    const byHand = op.assign && typeof op.assign === 'object' && !Array.isArray(op.assign) ? op.assign : null;
    const assign = byHand
      ? Object.fromEntries(people.map((uid) => [uid, Object.hasOwn(byHand, uid) && frames.includes(byHand[uid]) ? byHand[uid] : '']))
      : distribute(frames, people);
    return { breakout: { active: true, by: ctx.name, byId: ctx.uid, startedAt: Date.now(), hold: op.hold === true, frames, assign } };
  }
  if (!cur) return { refused: '' };
  if (!ctx.leads) return { refused: 'breakoutLead' };
  if (op.action === 'stop') return { breakout: null };
  if (op.action === 'hold') return { breakout: { ...cur, hold: op.hold === true } };
  if (op.action === 'shuffle') return { breakout: { ...cur, assign: { ...cur.assign, ...distribute(cur.frames, [...ctx.people()].slice(0, MAX_PEOPLE)) } } };
  if (op.action === 'assign') {
    const uid = String(op.uid ?? '');
    if (!UID_RE.test(uid) || (op.frame !== '' && !cur.frames.includes(op.frame)) || !(Object.hasOwn(cur.assign, uid) || ctx.people().has(uid))) return { refused: '' };
    return { breakout: { ...cur, assign: { ...cur.assign, [uid]: op.frame } } };
  }
  return { refused: '' };
}

// Nachzügler: Wer noch keinen Eintrag hat, kommt in den kleinsten Frame. null: nichts zu tun
function arrive(bo, uid, here) {
  if (Object.hasOwn(bo.assign, uid) || Object.keys(bo.assign).length >= MAX_PEOPLE) return null;
  return { ...bo, assign: { ...bo.assign, [uid]: emptiest(bo, here) } };
}

// Ein Frame ist gelöscht, verborgen oder privat: Seine Personen verteilen sich auf die übrigen. Ohne Frame endet die Gruppenarbeit (null).
function withoutLost(bo, usable, here) {
  const frames = bo.frames.filter(usable);
  if (frames.length === bo.frames.length) return bo;
  if (!frames.length) return null;
  const next = { ...bo, frames, assign: { ...bo.assign } };
  const moved = Object.keys(next.assign).filter((uid) => next.assign[uid] && !frames.includes(next.assign[uid]));
  for (const uid of moved) delete next.assign[uid];
  for (const uid of moved) next.assign[uid] = emptiest(next, here);
  return next;
}

module.exports = { apply, arrive, withoutLost, redact, distribute };
