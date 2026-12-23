// Worüber lässt sich abstimmen? Reine Rechnung ohne Browser. Gleiche Regel auf dem Server: votable in lib/voting.js
const NEVER = new Set(['frame', 'connector', 'comment', 'pen']);

export const inFrame = (el, f) => {
  const cx = el.x + (el.w || 0) / 2, cy = el.y + (el.h || 0) / 2;
  return cx >= f.x && cx <= f.x + f.w && cy >= f.y && cy <= f.y + f.h;
};

export function votable(v, el, get) {
  if (!el || el.hidden) return false;
  if (v.target === 'topics') return el.type === 'frame' && el.kind === 'topic';
  if (NEVER.has(el.type) || el.stack) return false;
  if (v.types && !v.types.includes(el.type)) return false;
  if (!v.scope) return true;
  const f = get(v.scope);
  return !!f && f.type === 'frame' && inFrame(el, f);
}

/** Klick bei Zustimmen/Ablehnen: ohne Stimme → Zustimmung → Ablehnung → keine. Mit Alt oder Umschalt direkt Ablehnung bzw. zurück. */
export const nextApproval = (cur, delta) => (delta < 0 ? (cur === -1 ? 0 : -1) : cur === 1 ? -1 : cur === -1 ? 0 : 1);

/** Summen je Element: n Punkte bzw. Zustimmung minus Ablehnung, dazu beide einzeln und die Zahl der Personen */
export function tally(votes) {
  const list = Object.values(votes || {});
  return { n: list.reduce((a, b) => a + b, 0), yes: list.filter((x) => x > 0).length, no: list.filter((x) => x < 0).length, voters: list.length };
}
