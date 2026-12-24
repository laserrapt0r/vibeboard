// Stand des Notizfelds im Browser (board-notes.js), ohne Oberfläche und Netz: was der Server zuletzt hatte, was hier steht und alle eigenen Schritte
// dazwischen. Die Schritte werden mitgeführt und nicht nachträglich aus zwei Texten geraten: Wer an zwei Stellen schreibt, während jemand anderes
// dazwischen etwas ändert, überschriebe sonst dessen Text. Geprüft mit npm run test:text.
const { TextOps, TextRuns } = globalThis;
const MAX_TRIES = 20; // wie viele Kennungen der Server je Abruf annimmt

export class NoteState {
  constructor() {
    this.rev = -1; // noch nie geladen
    this.base = this.cur = { text: '', runs: [] };
    this.own = []; // Schritte von base nach cur
    this.tries = []; // Abgeschicktes ohne Antwort: { tag, state, mark: Zahl der Schritte darin, rev }
  }

  get dirty() {
    return this.base.text !== this.cur.text || !TextRuns.equal(this.base.runs, this.cur.runs);
  }

  /** Eigene Änderung: ops führen vom bisherigen Text zu next; Formatierung steht nur in next */
  edit(ops, next) {
    const mark = this.tries.at(-1)?.mark || 0;
    for (const o of ops) {
      const last = this.own.length > mark ? this.own.pop() : null;
      this.own.push(...TextOps.compact(last ? [last, o] : [o]));
    }
    this.cur = next;
  }

  /** Jetzt wird cur gespeichert. Bis zur Antwort ist offen, ob es ankommt. */
  send(tag) {
    this.tries = [...this.tries, { tag, state: this.cur, mark: this.own.length, rev: this.rev }].slice(-MAX_TRIES);
    return this.cur;
  }

  /** Der Server hat sicher abgelehnt */
  refused(tag) {
    this.tries = this.tries.filter((t) => t.tag !== tag);
  }

  /** Kennungen, nach denen der nächste Abruf fragt */
  get open() {
    return this.tries.map((t) => t.tag);
  }

  /**
   * Stand des Servers übernehmen, auch als Antwort auf das Speichern. server.saved: Kennung der eigenen Speicherung, die darin enthalten ist.
   * Liefert die fremden Schritte, bezogen auf das bisher Angezeigte; null, wenn der Stand schon überholt ist.
   */
  take(server) {
    if (server.rev < this.rev) return null;
    const next = { text: server.text, runs: server.runs };
    if (this.rev < 0) {
      Object.assign(this, { rev: server.rev, base: next, cur: next });
      return [];
    }
    if (server.rev === this.rev) return []; // Nichts Neues. Offenes kann noch unterwegs sein und bleibt offen.
    const hit = this.tries.find((t) => t.tag === server.saved);
    if (hit) {
      this.base = hit.state;
      this.own = this.own.slice(hit.mark);
    }
    // Der Server nimmt nur an, was auf seinem Stand beruht: Alles andere Offene kann nicht mehr ankommen
    this.tries = [];
    this.rev = server.rev;
    const { state, theirs, own } = TextRuns.merge(this.base, this.own, this.cur, next);
    Object.assign(this, { base: next, cur: state, own });
    return theirs;
  }
}
