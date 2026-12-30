'use strict';
// Gemeinsames Tippen: Was sich zuletzt an einem Text geändert hat, damit der Server gleichzeitige Eingaben umrechnen kann.
// Liegt nur im Speicher. Ist ein Stand nicht mehr hier (Neustart, zu alt), sagt rebase() das: Der Browser gleicht sich
// dann am vollständigen Text ab. Ein Eintrag ist nur der Weg, der Text selbst steht wie immer im Element.
const TextOps = require('../public/js/text-ops.js');
const TextRuns = require('../public/js/text-runs.js');

const MAX_ENTRIES = 300; // je Text
const MAX_BYTES = 256 * 1024; // je Text, gegen sehr große Einfügungen
const MAX_DOCS = 500; // je Board
const MAX_GONE = 2000; // gemerkte Löschungen; die älteste gilt danach für alle Texte

const docKey = (id, field, cell) => (cell ? `${id}|c|${cell[0]},${cell[1]}` : `${id}|f|${field}`);

// Schritte ohne Inhalt: Es bleibt nur, welche Eingaben schon ausgeführt sind
const idsOnly = (doc) => (doc?.entries || []).filter((e) => e.opId).map((e) => ({ seq: e.seq, ops: [], opId: e.opId, by: e.by }));

class TextLog {
  constructor(from) {
    this.from = from; // Stände davor sind unbekannt
    this.docs = new Map();
    this.gone = new Map(); // gelöschte Elemente und umgezogene Zellen: Stände davor sind für ihre Texte unbekannt
  }

  known(key, base) {
    return base >= (this.docs.get(key)?.from ?? this.start(key));
  }

  /** Ab welchem Stand ein Text ohne eigenen Verlauf bekannt ist */
  start(key) {
    const id = key.slice(0, key.indexOf('|') + 1);
    return Math.max(this.from, this.gone.get(id) ?? 0, key.startsWith(`${id}c|`) ? this.gone.get(`${id}c|`) ?? 0 : 0);
  }

  // by: Person, von der die Eingabe stammt. Kennungen gelten nur für sie, die einer anderen lässt sich nicht erfragen.
  seen(key, opId, by = null) {
    return !!this.docs.get(key)?.entries.some((e) => e.opId === opId && e.by === by);
  }

  /** Eingehende Schritte gegen alles rechnen, was seit base dazukam; null, wenn der Stand unbekannt ist. */
  rebase(key, ops, base) {
    return this.rebaseAll(key, ops, [], base)?.ops ?? null;
  }

  /**
   * Dasselbe mit Formatschritten (siehe text-runs.js), die für den Text nach ops gelten. budget: { left }, siehe TextOps.transform. Reicht es nicht, ist
   * das Ergebnis null wie bei einem unbekannten Stand: Der Browser holt sich die fehlenden Schritte, rechnet selbst und schickt seine Eingabe noch einmal.
   */
  rebaseAll(key, ops, fmt, base, budget = null) {
    if (!this.known(key, base)) return null;
    let out = ops;
    let marks = fmt;
    for (const e of this.docs.get(key)?.entries || []) {
      if (e.seq <= base) continue;
      const both = TextOps.transform(out, e.ops, budget);
      if (!both) return null;
      const theirs = both[1];
      out = both[0];
      if (budget && marks.length && (budget.left -= marks.length * theirs.length) < 0) return null;
      if (marks.length) marks = TextRuns.mapFmt(marks, theirs);
    }
    return { ops: out, fmt: marks };
  }

  /** Schritte seit base für diese Person: Kennungen nur an ihren eigenen, sonst ließen sich die Eingaben anderer einander zuordnen. */
  since(key, base, by = null) {
    if (!this.known(key, base)) return null;
    return (this.docs.get(key)?.entries || []).filter((e) => e.seq > base).map((e) => ({ seq: e.seq, ops: e.ops, ...(e.opId && e.by === by ? { opId: e.opId } : {}) }));
  }

  add(key, ops, seq, opId = null, by = null) {
    if (!ops.length && !opId) return;
    let doc = this.docs.get(key);
    if (!doc) {
      if (this.docs.size >= MAX_DOCS) {
        // Ältesten Text vergessen: Wer dort noch tippt, gleicht sich am vollständigen Text ab
        const first = this.docs.keys().next().value;
        this.docs.delete(first);
        this.from = seq;
      }
      doc = { from: this.start(key), entries: [] };
    } else this.docs.delete(key); // nach hinten: zuletzt benutzt
    this.docs.set(key, doc);
    doc.entries.push({ seq, ops, ...(opId ? { opId, by } : {}) });
    doc.bytes = (doc.bytes || 0) + JSON.stringify(ops).length;
    while (doc.entries.length > 1 && (doc.entries.length > MAX_ENTRIES || doc.bytes > MAX_BYTES)) {
      const old = doc.entries.shift();
      doc.from = Math.max(doc.from, old.seq); // nach reset() liegen vorn ältere, geleerte Einträge
      doc.bytes -= JSON.stringify(old.ops).length;
    }
  }

  /**
   * Bisherige Schritte vergessen, etwa beim Aufdecken: Sie zeigen auch Zwischentext, der nie für andere bestimmt war.
   * Ältere Stände gelten danach als unbekannt. Die Kennungen bleiben, damit eine wiederholte Eingabe nicht doppelt zählt.
   */
  reset(id, seq) {
    this.resetAll(new Set([id]), seq);
  }

  resetAll(ids, seq) {
    for (const k of [...this.docs.keys()]) if (ids.has(k.slice(0, k.indexOf('|')))) this.renew(k, seq);
  }

  /** Dasselbe für einen Text, auch wenn er noch keinen Verlauf hat: etwa, weil das Element seine Art gewechselt hat. */
  renew(key, seq) {
    const doc = this.docs.get(key);
    if (!doc && this.docs.size >= MAX_DOCS) {
      this.from = Math.max(this.from, seq); // kein Platz für einen eigenen Vermerk: gilt für alle Texte ohne Verlauf
      return;
    }
    const entries = idsOnly(doc);
    this.docs.set(key, { from: seq, bytes: entries.length * 2, entries });
  }

  /** Text gibt es nicht mehr, das Element ist gelöscht. */
  drop(id, seq) {
    const prefix = `${id}|`;
    for (const k of this.docs.keys()) if (k.startsWith(prefix)) this.docs.delete(k);
    this.forget(prefix, seq);
  }

  /**
   * Zellen sind umgezogen (Zeilen oder Spalten eingefügt oder gelöscht). map(r, c): neue Stelle oder null. Ältere Stände gelten danach als unbekannt,
   * die Kennungen ziehen mit: Sonst führte eine wiederholte Eingabe zum zweiten Mal zu Text.
   */
  moveCells(id, seq, map) {
    const prefix = `${id}|c|`, moved = [];
    for (const [k, doc] of this.docs) {
      if (!k.startsWith(prefix)) continue;
      this.docs.delete(k);
      const cell = map(...k.slice(prefix.length).split(',').map(Number)), entries = idsOnly(doc);
      if (cell && entries.length) moved.push([docKey(id, null, cell), { from: seq, bytes: entries.length * 2, entries }]);
    }
    for (const [k, doc] of moved) this.docs.set(k, doc);
    this.forget(prefix, seq);
  }

  forget(prefix, seq) {
    // Kommt das Element zurück, gelten ältere Stände seiner Texte als unbekannt. Nur seiner: Sonst hielte fortlaufendes Löschen alle auf, die anderswo tippen.
    this.gone.delete(prefix); // nach hinten
    this.gone.set(prefix, seq);
    if (this.gone.size > MAX_GONE) {
      const [first, at] = this.gone.entries().next().value;
      this.gone.delete(first);
      this.from = Math.max(this.from, at);
    }
  }
}

module.exports = { TextLog, docKey };
