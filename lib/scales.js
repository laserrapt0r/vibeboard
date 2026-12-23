'use strict';
// Zustimmungsskalen auf dem Board: Das Element trägt Frage und Stufen, die Stimmen liegen hier in der Sitzung des Boards, nie am Element.
// So gelangen sie in keine Kopie, keine Version und keinen Export. Solange eine Skala offen ist, verlässt den Server nur die Zahl der
// Teilnehmenden und die eigene Stimme. Beim Schließen bleibt nur die Verteilung, wer wie gestimmt hat, wird verworfen.
// Bis dahin stehen die Stimmen mit der Kennung der Person in der Datenbank: Der Server hat kein Geheimnis außerhalb davon, mit dem sich die
// Kennung sinnvoll verschleiern ließe. Anforderung und Datenschutz-Vorlage sagen das.
const MAX_SCALES = 50; // je Board mit Stimmen
const MAX_VOTES = 2000; // je Skala
const MIN_RESULT = 3; // Stimmen für ein Ergebnis: Bei einer oder zweien wäre klar, von wem sie sind

const own = (o, k) => (o && Object.hasOwn(o, k) ? o[k] : undefined);

const plain = (v) => !!v && typeof v === 'object' && !Array.isArray(v);

// Gehört der Zustand noch zu diesem Element? Eine andere Frage, andere Beschriftungen oder Stufen machen die Stimmen wertlos: Sonst stünde
// unter einer neuen Aussage, was Menschen zu einer anderen gesagt haben.
const question = (el) => [el.title, el.low, el.high].map((t) => String(t || ''));
const fits = (s, el) => plain(s) && !!el && el.type === 'scale' && el.min === s.min && el.max === s.max && Array.isArray(s.q) && question(el).every((t, i) => t === s.q[i])
  && (s.closed ? Array.isArray(s.counts) : plain(s.votes));

// Zuletzt gezeigte Zahl der Stimmen je offener Skala. Was seither dazukam, erfahren alle erst mit der nächsten Runde (publish): Eine sofortige
// Zahl verriete zusammen mit anderen Zeichen von Anwesenheit, wer gerade abgestimmt hat. Nur im Arbeitsspeicher, am Zustand selbst festgemacht.
const told = new WeakMap();
const countOf = (s) => Object.keys(s.votes).length;
const shownCount = (s) => told.get(s) ?? countOf(s);

/** Stimme abgeben oder mit null zurücknehmen. true: gilt, Text: Grund der Ablehnung, false: keine gültige Stimme */
function vote(session, el, value, uid) {
  const all = plain(session.scales) ? session.scales : {};
  let s = own(all, el.id);
  if (s && !fits(s, el)) s = undefined;
  if (s?.closed) return 'Das Ergebnis dieser Skala steht schon fest. Deine Stimme wurde nicht gezählt.';
  if (value === null) {
    if (!s || !Object.hasOwn(s.votes, uid)) return true;
    told.set(s, shownCount(s));
    delete s.votes[uid];
    return true;
  }
  if (!Number.isInteger(value) || value < el.min || value > el.max) return false;
  if (!s) {
    if (!own(all, el.id) && Object.keys(all).length >= MAX_SCALES) return 'Auf diesem Board sind schon 50 Skalen mit Stimmen. Beginne eine davon neu oder lösche sie.';
    s = { min: el.min, max: el.max, q: question(el), votes: {} };
    session.scales = { ...all, [el.id]: s };
  }
  if (!Object.hasOwn(s.votes, uid) && countOf(s) >= MAX_VOTES) return 'Diese Skala hat schon 2000 Stimmen. Deine wurde nicht gezählt.';
  told.set(s, shownCount(s));
  s.votes[uid] = value;
  return true;
}

/** Neue Zahlen freigeben. Liefert die Kennungen der Skalen, deren Zahl sich dadurch ändert. */
function publish(session) {
  const out = [];
  for (const [id, s] of Object.entries(plain(session.scales) ? session.scales : {})) {
    if (!plain(s) || s.closed || !plain(s.votes) || shownCount(s) === countOf(s)) continue;
    told.set(s, countOf(s));
    out.push(id);
  }
  return out;
}

/** Ergebnis zeigen: Ab hier gibt es keine einzelnen Stimmen mehr. 'few': zu wenige Stimmen */
function close(session, el) {
  const s = own(session.scales, el.id);
  if (!s || s.closed || !fits(s, el)) return false;
  const values = Object.values(s.votes);
  if (values.length < MIN_RESULT) return 'few';
  const counts = Array(s.max - s.min + 1).fill(0);
  for (const v of values) counts[v - s.min]++;
  session.scales = { ...session.scales, [el.id]: { min: s.min, max: s.max, q: s.q, closed: true, counts, n: values.length } };
  return true;
}

function drop(session, id) {
  if (!own(session.scales, id)) return null;
  const { [id]: gone, ...rest } = session.scales;
  session.scales = Object.keys(rest).length ? rest : null;
  return gone;
}

// Nach einem Paket: Stimmen zu gelöschten oder umgebauten Skalen entfallen. Kommen die Skala oder ihre alte Frage durch Rückgängig wieder, kommen
// sie mit. kept: Zwischenspeicher im Arbeitsspeicher, je Skala und Frage; hidden: verborgene Elemente, zu ihnen wird nichts aufgehoben
function settle(session, elements, kept, hidden) {
  let changed = false;
  for (const [id, s] of Object.entries(plain(session.scales) ? session.scales : {})) {
    const el = elements.get(id);
    if (fits(s, el)) continue;
    drop(session, id);
    if (plain(s) && Array.isArray(s.q) && !hidden.has(id)) kept.set(JSON.stringify([id, s.min, s.max, s.q]), { id, s });
    if (kept.size > 200) kept.delete(kept.keys().next().value);
    changed = true;
  }
  for (const [key, { id, s }] of kept) {
    if (!fits(s, elements.get(id))) continue;
    kept.delete(key);
    if ( own(session.scales, id) || Object.keys(session.scales || {}).length >= MAX_SCALES) continue;
    session.scales = { ...session.scales, [id]: s };
    changed = true;
  }
  return changed;
}

/** Ansicht für eine Person. sees(id): Darf sie das Element sehen? */
function view(all, uid, sees) {
  if (!plain(all)) return null;
  const out = {};
  for (const [id, s] of Object.entries(all)) {
    if (!plain(s) || !(s.closed ? Array.isArray(s.counts) : plain(s.votes)) || !sees(id)) continue;
    const mine = s.closed ? null : own(s.votes, uid) ?? null;
    // Die eigene Stimme ist für einen selbst schon dabei
    out[id] = s.closed ? { closed: true, counts: s.counts, n: s.n, min: s.min } : { n: Math.max(shownCount(s), mine === null ? 0 : 1), mine };
  }
  return Object.keys(out).length ? out : null;
}

module.exports = { MAX_SCALES, MIN_RESULT, vote, publish, close, drop, settle, view };
