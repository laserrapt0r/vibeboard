'use strict';
// Inhalt eines Dokuments (Elementart „doc“). In der Datenbank steht er im Element unter „body“, im Arbeitsspeicher unter einem Symbol: Ein Symbol geht bei
// JSON.stringify und Object.keys leer aus. So erreicht der Inhalt weder den Live-Stream noch das Laden des Boards, die Schnittstelle, Einbettungen oder
// Displays, ohne dass jede dieser Stellen daran denken muss, und kein Browser kann ihn über eine Elementänderung setzen. Hinaus geht er nur, wo ihn
// jemand ausdrücklich holt (plain). Am Element sichtbar sind Titel, Anfang (excerpt), Länge (docLen), Stand (docRev) und Herkunft (docRef).
const DocFormat = require('../public/js/doc-format.js');

const BODY = Symbol('Dokumentinhalt');
const TextRuns = require('../public/js/text-runs.js');
const { MAX_TEXT, MAX_RUNS } = DocFormat;
const MAX_BOARD = 2000000; // Zeichen aller Dokumente eines Boards zusammen
// Schreibt der Server Adressen in Vorlagen um, darf ein Text dadurch wachsen: Eine Vorlage soll nicht unbrauchbar werden, nur weil diese Installation einen
// längeren Namen hat. Speichern lässt sich ein solches Dokument erst wieder, wenn es unter der gewöhnlichen Grenze liegt.
const GROWN = 4;
const MAX_RUNS_JSON = 300000; // Links können lang sein
const MAX_TITLE = 300;
const MAX_GONE = 30; // gelöschte Dokumente je Board im Speicher, ältere stehen in der Datenbank (deleted_elements)
const DERIVED = ['body', 'excerpt', 'docLen', 'docRev', 'docRef'];
const REF_RE = /^([\w-]{1,64})\/([\w-]{1,64})$/;

// Steuerzeichen und halbe Zeichenpaare lehnt jsonb ab oder sie stören beim Anzeigen
const cleanText = (t) => t.replace(/\r\n?/g, '\n').replace(/[\u0000-\u0008\u000b-\u001f\u007f]/g, '').toWellFormed();
const cut = (s, max) => s.slice(0, max).replace(/[\ud800-\udbff]$/, '');

/** Fremde Angaben zum Inhalt in Form bringen: { text, runs } oder null. Gekürzt wird nie; ob es passt, sagen problem und refusal. */
function clean(v) {
  if (!v || typeof v !== 'object' || typeof v.text !== 'string') return null;
  const text = cleanText(v.text);
  return { text, runs: DocFormat.cleanRuns(v.runs, text.length, Infinity) };
}

/** Passt dieser Inhalt? Liefert die Meldung oder null */
function problem({ text, runs }, max = MAX_TEXT) {
  if (typeof text !== 'string' || !Array.isArray(runs) || runs.some((r) => r?.l !== undefined && !TextRuns.validValue('l', r.l))) return 'Ungültige Angabe.';
  if (text.length > max) return 'Ein Dokument darf höchstens 80.000 Zeichen lang sein.';
  return runs.length > MAX_RUNS || JSON.stringify(runs).length > MAX_RUNS_JSON ? 'Dieses Dokument enthält zu viele einzeln formatierte Stellen.' : null;
}

const DOC_SPACE = 'Die Dokumente auf einem Board dürfen zusammen höchstens 2 Millionen Zeichen lang sein.';
/** Passen die Dokumente dieser bereinigten Elemente auf ein Board? Meldung oder null. grown: Texte, deren Adressen der Server umgeschrieben hat */
function refusal(els, grown = false) {
  for (const el of els) {
    const why = isDoc(el) && problem(plain(el), grown ? MAX_TEXT * GROWN : MAX_TEXT);
    if (why) return why;
  }
  return used(els) > MAX_BOARD * (grown ? GROWN : 1) ? DOC_SPACE : null;
}

// Der Stand wächst immer, auch über Kopien und wiederhergestellte Versionen hinweg: Ein Browser mit offenem Dokument erkennt daran, dass er neu laden muss
const nextRev = (rev = 0) => Math.max(rev + 1, Date.now());
const fresh = ({ text, runs }) => ({ text, runs, rev: nextRev(), saves: [] });

/** Inhalt an ein Element hängen; alles davon Abgeleitete entsteht hier und nirgends sonst */
function attach(el, body, boardId) {
  const out = { ...el };
  for (const k of DERIVED) delete out[k];
  return { ...out, title: typeof out.title === 'string' ? out.title : '', excerpt: DocFormat.excerpt(body.text), docLen: body.text.length, docRev: body.rev, docRef: `${boardId}/${el.id}`, [BODY]: body };
}

const isDoc = (el) => el?.type === 'doc';
const rawBody = (v) => {
  const c = clean(v) || { text: '', runs: [] };
  return { ...c, rev: Number.isSafeInteger(v?.rev) && v.rev > 0 ? v.rev : nextRev(), saves: Array.isArray(v?.saves) ? v.saves.filter((t) => typeof t === 'string').slice(-200) : [] };
};

/** Aus der Datenbank in den Speicher und zurück; andere Arten bleiben, wie sie sind */
const unpack = (el, boardId) => (isDoc(el) ? attach(el, rawBody(el.body), boardId) : el);
function pack(el) {
  if (!isDoc(el) || !el[BODY]) return el;
  const { [BODY]: body, ...rest } = el;
  return { ...rest, body };
}

/** Inhalt ohne Angaben zum Speichern, gleich ob das Element aus dem Speicher oder aus der Datenbank stammt: { text, runs } */
function plain(el) {
  const b = el[BODY] || el.body;
  return b ? { text: b.text, runs: b.runs } : { text: '', runs: [] };
}

/** Element samt Inhalt für Vergleiche und Fingerabdrücke, ohne was sich ohne inhaltliche Änderung ändert */
function comparable(el) {
  if (!isDoc(el)) return el;
  const { [BODY]: body, docRev, docRef, ...rest } = el;
  return { ...rest, body: plain(el) };
}

/** Bereinigung in lib/sanitize.js: body bleibt nur in gesäuberter Form, das Abgeleitete stammt immer daraus */
function sanitize(o) {
  if (o.type !== 'doc') {
    for (const k of DERIVED) delete o[k];
    return;
  }
  const body = clean(o.body), ref = typeof o.docRef === 'string' && REF_RE.test(o.docRef) ? o.docRef : null;
  for (const k of DERIVED) delete o[k];
  o.title = cut(String(o.title ?? '').replace(/[\u0000-\u001f\u007f]+/g, ' '), MAX_TITLE);
  if (ref) o.docRef = ref;
  if (body) Object.assign(o, { body, excerpt: DocFormat.excerpt(body.text), docLen: body.text.length });
}

const used = (els) => {
  let n = 0;
  for (const el of els) if (isDoc(el)) n += (el[BODY] || el.body)?.text.length || 0;
  return n;
};

/* ---------------- In Board-Operationen ---------------- */

/** Beim Löschen merken, damit Rückgängig und Ausschneiden den Inhalt zurückbringen: Der Browser hat ihn nicht */
function remember(b, el, concealed) {
  if (!isDoc(el)) return;
  if (!b.deletedDocs) b.deletedDocs = new Map();
  b.deletedDocs.delete(el.id);
  b.deletedDocs.set(el.id, { body: el[BODY], concealed, priv: el.priv ? String(el.priv) : null });
  if (b.deletedDocs.size > MAX_GONE) b.deletedDocs.delete(b.deletedDocs.keys().next().value);
}

// Darf diese Person den gemerkten Inhalt noch sehen? fac: moderiert
const seesGone = (x, uid, fac) => (!x.priv || x.priv === uid) && (!x.concealed || fac);

// Quelle auf demselben Board, aus der ein neues Dokument seinen Inhalt bekommt: Kennung oder null
const sourceOf = (b, el) => {
  const m = typeof el?.docRef === 'string' ? REF_RE.exec(el.docRef) : null;
  return m && m[1] === b.id ? m[2] : null;
};

/**
 * Inhalt für ein Dokument, das ein upsert anlegt oder ändert. el: bereinigt, given: Inhalt vom Server selbst (Speichern, Wiederherstellen).
 * sees(el) und seesGone(Eintrag) entscheiden, was diese Person sehen darf. found: aus deleted_elements Nachgeladenes (lib/board-docs.js).
 * empty: Laut Browser war das Dokument leer. Liefert { body } oder { refused: Grund }. Fehlt der Inhalt, entsteht nichts: Ein leeres Dokument an seiner
 * Stelle sähe aus, als hätte jemand den Text gelöscht.
 */
function resolve(b, el, prev, { given, sees, seesGone, found, empty }) {
  let body = given || prev?.[BODY];
  if (!body) {
    const gone = b.deletedDocs?.get(el.id);
    if (gone && !seesGone(gone)) return { refused: 'docSource' };
    body = gone?.body || found?.get(el.id);
    if (!body && el.body) {
      if (problem(el.body)) return { refused: 'docSize' };
      body = fresh(el.body);
    }
    if (!body && el.docRef) {
      const id = sourceOf(b, el), src = id && b.elements.get(id), old = id && b.deletedDocs?.get(id);
      const from = src ? isDoc(src) && sees(src) && src[BODY] : old ? seesGone(old) && old.body : found?.get(id);
      if (from) body = fresh(from);
      else if (!empty) return { refused: 'docSource' };
    }
    body = body || fresh({ text: '', runs: [] });
  }
  const before = prev?.[BODY].text.length || 0;
  if (body.text.length > before && used(b.elements.values()) - before + body.text.length > MAX_BOARD) return { refused: 'docSpace' };
  return { body };
}

module.exports = { BODY, MAX_TEXT, MAX_BOARD, DOC_SPACE, refusal, clean, cleanText, problem, nextRev, attach, unpack, pack, plain, comparable, sanitize, used, remember, seesGone, sourceOf, resolve, rawBody, isDoc };
