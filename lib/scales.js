'use strict';
// Zustimmungsskalen auf dem Board: Das Element trägt Frage und Stufen, die Stimmen liegen hier in der Sitzung des Boards, nie am Element.
// So gelangen sie in keine Kopie, keine Version und keinen Export. Solange eine Skala offen ist, verlässt den Server nur die Zahl der
// Teilnehmenden und die eigene Stimme. Beim Schließen bleibt nur die Verteilung, wer wie gestimmt hat, wird verworfen.
const MAX_SCALES = 50; // je Board mit Stimmen
const MAX_VOTES = 2000; // je Skala

const own = (o, k) => (o && Object.hasOwn(o, k) ? o[k] : undefined);

// Gehört der Zustand noch zu diesem Element? Andere Stufen machen die Stimmen wertlos.
const fits = (s, el) => !!el && el.type === 'scale' && el.min === s.min && el.max === s.max;

/** Stimme abgeben oder mit null zurücknehmen. true: geändert, Text: Grund der Ablehnung */
function vote(session, el, value, uid) {
  const all = session.scales || {};
  let s = own(all, el.id);
  if (s && !fits(s, el)) s = undefined;
  if (s?.closed) return false;
  if (value === null) {
    if (!s || !Object.hasOwn(s.votes, uid)) return false;
    delete s.votes[uid];
    return true;
  }
  if (!Number.isInteger(value) || value < el.min || value > el.max || own(s?.votes, uid) === value) return false;
  if (!s) {
    if (!own(all, el.id) && Object.keys(all).length >= MAX_SCALES) return 'Auf diesem Board sind schon 50 Skalen mit Stimmen. Beginne eine davon neu oder lösche sie.';
    s = { min: el.min, max: el.max, votes: {} };
    session.scales = { ...all, [el.id]: s };
  }
  if (!Object.hasOwn(s.votes, uid) && Object.keys(s.votes).length >= MAX_VOTES) return false;
  s.votes[uid] = value;
  return true;
}

/** Ergebnis zeigen: Ab hier gibt es keine einzelnen Stimmen mehr */
function close(session, el) {
  const s = own(session.scales, el.id);
  if (!s || s.closed || !fits(s, el)) return false;
  const values = Object.values(s.votes);
  if (!values.length) return false;
  const counts = Array(s.max - s.min + 1).fill(0);
  for (const v of values) counts[v - s.min]++;
  session.scales = { ...session.scales, [el.id]: { min: s.min, max: s.max, closed: true, counts, n: values.length } };
  return true;
}

function drop(session, id) {
  if (!own(session.scales, id)) return null;
  const { [id]: gone, ...rest } = session.scales;
  session.scales = Object.keys(rest).length ? rest : null;
  return gone;
}

// Nach einem Paket: Stimmen zu gelöschten oder umgebauten Skalen entfallen. Kommt die Skala durch Rückgängig wieder, kommen sie mit.
// kept: Zwischenspeicher im Arbeitsspeicher; hidden: verborgene Elemente, zu ihnen wird nichts aufgehoben
function settle(session, elements, kept, hidden) {
  let changed = false;
  for (const [id, s] of Object.entries(session.scales || {})) {
    const el = elements.get(id);
    if (fits(s, el)) continue;
    drop(session, id);
    if (!el && !hidden.has(id)) kept.set(id, s);
    if (kept.size > 200) kept.delete(kept.keys().next().value);
    changed = true;
  }
  for (const [id, s] of kept) {
    if (!elements.has(id)) continue;
    kept.delete(id);
    if (!fits(s, elements.get(id)) || own(session.scales, id) || Object.keys(session.scales || {}).length >= MAX_SCALES) continue;
    session.scales = { ...session.scales, [id]: s };
    changed = true;
  }
  return changed;
}

/** Ansicht für eine Person. sees(id): Darf sie das Element sehen? */
function view(all, uid, sees) {
  if (!all) return null;
  const out = {};
  for (const [id, s] of Object.entries(all)) {
    if (!sees(id)) continue;
    out[id] = s.closed ? { closed: true, counts: s.counts, n: s.n, min: s.min } : { n: Object.keys(s.votes).length, mine: own(s.votes, uid) ?? null };
  }
  return Object.keys(out).length ? out : null;
}

module.exports = { MAX_SCALES, vote, close, drop, settle, view };
