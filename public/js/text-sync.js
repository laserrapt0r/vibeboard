// Gemeinsames Tippen im Browser. Keine Abhängigkeiten außer TextOps und TextRuns, damit scripts/test-text.js beliebige Abläufe prüfen kann.
//
// Ein Text, an dem man gerade schreibt, hat eine Sitzung:
//   server  zuletzt bekannter Text des Servers, seq dessen Nummer
//   flying  gesendete, noch nicht bestätigte Schritte (immer höchstens ein Paket)
//   buffer  Schritte, die danach getippt wurden
//   fmt     Formatschritte für einzelne Wörter; sie gelten für den Text nach buffer (im Paket: nach dessen ops)
// Angezeigt wird server + flying + buffer, dazu die Formatierung (runs). Jede Änderung vom Server bringt den ganzen Text mit: Er ersetzt server. Darum
// kann ein Rechenfehler höchstens etwas an die falsche Stelle setzen, aber nie Browser dauerhaft auseinanderlaufen lassen.
// Reihenfolge: Bestätigungen kommen über den Live-Stream, also garantiert hinter allem, was der Server davor verteilt hat.

const Ops = () => globalThis.TextOps;
const Runs = () => globalThis.TextRuns;
const RETRY_MS = 4000;
// Nur Zufall: Zeit oder Zähler machten die Eingaben eines Fensters untereinander erkennbar
const newId = () => Array.from(crypto.getRandomValues(new Uint8Array(12)), (b) => b.toString(16).padStart(2, '0')).join('');

export const textKey = (t) => (t.cell ? `${t.id}|c|${t.cell[0]},${t.cell[1]}` : `${t.id}|f|${t.field}`);

// In welchen Elementarten es ein Textfeld gibt (wie TEXT_TYPES in lib/boards.js)
const TEXT_TYPES = { text: ['sticky', 'shape', 'text', 'code'], title: ['frame', 'card'], description: ['card'], label: ['connector'] };
export const fitsText = (el, t) => (t.cell ? el.type === 'table' : !!TEXT_TYPES[t.field]?.includes(el.type));

// Formatierung an einer eigenen Kopie des Elements setzen; ohne Bereiche fehlt das Feld
export function withRuns(el, field, runs) {
  if (field !== 'text') return el;
  if (runs.length) el.runs = runs;
  else delete el.runs;
  return el;
}

// Vom Server abgelehnte Eingabe (onLost): Was davon zum Kopieren angeboten wird und warum sie scheiterte (odd: unbrauchbare Zeichen, long: zu lang,
// refused: etwa gesperrt). Sonst null: Ein paar Zeichen sind schnell noch einmal getippt.
export const KEEP_MIN = 40;
const ODD = /\0|\p{Cs}/gu;
export function worthKeeping(lost, value, server, max) {
  const text = lost.replace(ODD, '');
  const why = value.search(ODD) >= 0 ? 'odd' : value.length > Math.max(max, server.length) ? 'long' : 'refused';
  return text && (why !== 'refused' || text.length > KEEP_MIN) ? { text, why } : null;
}

export class TextSession {
  constructor(target, text, seq, send, runs = []) {
    Object.assign(this, { target, server: String(text ?? ''), serverRuns: runs || [], seq, send, flying: null, buffer: [], fmt: [], attached: false, listener: null, asked: 0, fresh: false, typed: false, req: newId() });
  }

  get value() {
    const T = Ops();
    return T.apply(T.apply(this.server, this.flying ? this.flying.ops : []), this.buffer);
  }

  /** Formatierung des angezeigten Textes */
  get runs() {
    const T = Ops(), R = Runs();
    let text = this.server, runs = this.serverRuns;
    for (const [ops, fmt] of [[this.flying?.ops || [], this.flying?.fmt || []], [this.buffer, this.fmt]]) {
      runs = R.map(runs, ops, text);
      text = T.apply(text, ops);
      runs = R.format(runs, fmt, text.length);
    }
    return runs;
  }

  get open() {
    return this.buffer.length > 0 || this.fmt.length > 0;
  }

  get busy() {
    return !!this.flying || this.open || !!this.asked;
  }

  /** Eigene Eingabe: Der Editor zeigt jetzt next. */
  type(next, caret = null) {
    const ops = Ops().diff(this.value, next, caret);
    if (ops.length) this.push(ops);
    return ops;
  }

  push(ops) {
    this.typed = true;
    this.fmt = Runs().mapFmt(this.fmt, ops, true);
    this.buffer.push(...ops);
    this.flush();
  }

  /** Formatschritte für den angezeigten Text */
  format(fmt) {
    this.fmt.push(...fmt);
    this.flush();
  }

  flush(now = Date.now()) {
    if (this.flying || this.asked || !this.open) return;
    const T = Ops();
    let ops = T.compact(this.buffer);
    // Lange offline quer durch den Text getippt: als ein Unterschied senden
    if (ops.length > T.MAX_STEPS / 2) ops = T.diff(this.server, this.value);
    this.buffer = [];
    const fmt = this.fmt.splice(0, Runs().MAX_FMT);
    if (!ops.length && !fmt.length) return;
    this.flying = { ops, fmt, opId: newId(), at: now };
    this.post();
  }

  post() {
    const { id, field, cell } = this.target;
    this.send({ op: 'ttext', id, ...(cell ? { cell } : { field }), ops: this.flying.ops, ...(this.flying.fmt.length ? { fmt: this.flying.fmt } : {}), base: this.seq, opId: this.flying.opId });
  }

  // Bis die Antwort da ist, zählt nichts aus dem Live-Stream: Es könnte schon die eigene, unbestätigte Eingabe enthalten.
  // Die Antwort steht im selben Stream, und alles davor ist in ihr enthalten.
  // fresh: Der eigene Stand zählt nicht als Grundlage, etwa beim Öffnen, wenn eigene Änderungen noch unterwegs sein können.
  requestSync(now = Date.now(), fresh = false) {
    const { id, field, cell } = this.target;
    this.asked = now;
    this.fresh = this.fresh || fresh;
    if (this.flying) this.flying.at = now;
    this.send({ op: 'tsync', id, ...(cell ? { cell } : { field }), base: this.seq, req: this.req, ...(this.flying ? { opId: this.flying.opId } : {}) });
  }

  /** Antwort bleibt aus (verlorene Bestätigung, abgelehnt): nachfragen. */
  tick(now) {
    if (this.asked ? now - this.asked > RETRY_MS : this.flying && now - this.flying.at > RETRY_MS) this.requestSync(now);
  }

  /** Neuer Stand vom Server. edit: seine Schritte; ohne sie (z. B. Rückgängig eines anderen) wird verglichen. */
  remote(text, edit, seq, runs) {
    if (this.asked || seq <= this.seq) return;
    this.watchRuns(() => this.step(String(text ?? ''), edit, seq, runs));
  }

  // Weicht die Formatierung am Ende von der zuletzt gemeldeten ab, erfährt es der Editor mit leeren Schritten
  watchRuns(fn) {
    this.toldRuns = this.runs;
    fn();
    if (this.listener && !Runs().equal(this.toldRuns, this.runs)) this.tell([], this.value);
    this.toldRuns = null;
  }

  tell(ops, before) {
    const runsBefore = this.toldRuns || [];
    this.toldRuns = this.runs;
    if (this.listener) this.listener(ops, before, runsBefore);
  }

  // runs: Formatierung zu text; fehlt sie, wandert die bekannte mit
  step(text, edit, seq, runs) {
    const T = Ops(), R = Runs();
    this.seq = seq;
    if (edit && this.flying && edit.opId === this.flying.opId) {
      this.serverRuns = runs || R.map(this.serverRuns, edit.ops, this.server);
      this.server = text;
      this.flying = null;
      this.flush();
      return;
    }
    // Stimmt die Rechnung nicht mit dem Text überein (Server hat gekürzt), zählt der Vergleich
    const ops = edit && T.apply(this.server, edit.ops) === text ? edit.ops : T.diff(this.server, text);
    if (!ops.length) {
      this.serverRuns = runs || this.serverRuns;
      return;
    }
    const before = this.value;
    let r = ops;
    if (this.flying) {
      [this.flying.ops, r] = T.transform(this.flying.ops, r);
      this.flying.fmt = R.mapFmt(this.flying.fmt, r);
    }
    [this.buffer, r] = T.transform(this.buffer, r);
    this.fmt = R.mapFmt(this.fmt, r);
    this.serverRuns = runs || R.map(this.serverRuns, ops, this.server);
    this.server = text;
    if (r.length) this.tell(r, before);
  }

  // Kein Verlauf mehr vorhanden oder Abweichung: am vollständigen Text ausrichten
  align(msg) {
    const T = Ops();
    // Die Bestätigung ging verloren, der Server hat die Eingabe aber: nicht noch einmal senden
    if (this.flying && msg.text !== this.server && T.apply(this.server, this.flying.ops) === msg.text) {
      this.server = msg.text;
      // Ob auch die Formatierung ankam, ist offen: Sie noch einmal zu setzen ändert dann nichts
      if (this.flying.fmt.length) this.flying.ops = [];
      else this.flying = null;
    }
    if (msg.text !== this.server) this.step(msg.text, null, Math.max(msg.seq, this.seq + 1), msg.runs);
    if (msg.runs) this.serverRuns = msg.runs;
    this.seq = Math.max(this.seq, msg.seq);
  }

  /** Offene Schritte verwerfen. Was dabei verloren geht, erfährt der Aufrufer: Vielleicht will die Person es behalten. */
  discard() {
    const before = this.value, known = this.server;
    this.flying = null;
    this.buffer = [];
    this.fmt = [];
    if (before !== known) this.onLost?.(Ops().diff(known, before).map((o) => o.i || '').join(''), before, known);
  }

  /** Antwort auf eine Nachfrage. refused: Der Server nimmt nichts an, die offenen Schritte sind verworfen. */
  sync(msg) {
    this.watchRuns(() => this.syncNow(msg));
  }

  syncNow(msg) {
    const T = Ops();
    this.asked = 0;
    // Die offene Eingabe steckt schon im Text des Servers, ihre Schritte kennt er nicht mehr: Sie gehört ab jetzt zum bekannten Stand
    // Ohne eigene Grundlage (fresh) helfen auch ihre Schritte nicht: Es zählt nur, dass sie angekommen ist
    const mine = this.flying && (msg.acked === this.flying.opId || (this.fresh && msg.entries?.some((e) => e.opId === this.flying.opId)));
    if (mine) {
      const R = Runs(), { ops, fmt } = this.flying;
      const known = T.apply(this.server, ops);
      this.serverRuns = R.format(R.map(this.serverRuns, ops, this.server), fmt, known.length);
      this.server = known;
      this.flying = null;
    }
    if (this.fresh && !msg.refused && typeof msg.text === 'string') {
      this.fresh = false;
      this.align(msg);
      // Noch unbestätigte Eingabe: auf dem neuen Stand erneut senden, ihre Kennung verhindert doppeltes Ausführen
      if (this.flying) {
        this.flying.at = Date.now();
        this.post();
      }
      this.flush();
      return;
    }
    if (msg.refused) {
      const before = this.value;
      this.discard();
      this.seq = Math.max(this.seq, msg.seq);
      if (typeof msg.text === 'string') this.server = msg.text;
      this.serverRuns = msg.runs || Runs().clean(this.serverRuns, this.server.length);
      const after = this.value;
      if (after !== before) this.tell(T.diff(before, after), before);
      return;
    }
    for (const e of (!mine && msg.entries) || []) {
      if (e.seq <= this.seq) continue;
      this.step(T.apply(this.server, e.ops), e, e.seq);
    }
    if (typeof msg.text === 'string') this.align(msg);
    // Was der Server bis hierher nicht hatte, ist nicht angekommen; dieselbe Kennung verhindert doppeltes Ausführen
    if (this.flying) {
      this.flying.at = Date.now();
      this.post();
    }
    this.flush();
  }
}

export class TextSessions {
  // online: Ohne Verbindung wird nicht nachgefragt; das übernimmt reconnected()
  constructor(send, seq, online = () => true) {
    Object.assign(this, { map: new Map(), send, seq, online, timer: null });
  }

  /** Noch nicht gesendete Eingaben: gehen beim Verlassen der Seite verloren. */
  get unsent() {
    return [...this.map.values()].some((s) => s.open);
  }

  get busy() {
    return [...this.map.values()].some((s) => s.busy);
  }

  of(id) {
    return [...this.map.values()].filter((s) => s.target.id === id);
  }

  open(target, text, runs) {
    const key = textKey(target);
    let s = this.map.get(key);
    if (!s) {
      s = new TextSession(target, text, this.seq(), this.send, runs);
      this.map.set(key, s);
      s.onLost = (lost, value, server) => this.onLost?.(s.target, lost, value, server);
      s.requestSync(Date.now(), true);
    }
    s.attached = true;
    this.watch();
    return s;
  }

  close(s) {
    s.attached = false;
    s.listener = null;
    this.sweep();
  }

  sweep() {
    for (const [k, s] of this.map) if (!s.attached && !s.busy) this.map.delete(k);
  }

  // Das Element ist fort. Einen offenen Editor schließt closeLostEdit und bietet den Text selbst an, sonst hier: Unbestätigtes ginge still verloren.
  drop(id) {
    for (const [k, s] of this.map) {
      if (s.target.id !== id) continue;
      if (!s.attached) s.discard();
      this.map.delete(k);
    }
  }

  /**
   * Das Element hat eine andere Art und dieses Textfeld nicht mehr: Sitzungen beenden. Liefert, was hier darin geschrieben wurde
   * (field, value und den letzten Stand des Servers), sonst null.
   */
  leave(el) {
    let typed = null;
    for (const s of this.of(el.id)) {
      if (fitsText(el, s.target)) continue;
      if (s.typed && !s.target.cell) {
        const one = { field: s.target.field, value: s.value, server: s.server };
        // Titel und Beschreibung einer Karte: zusammen, wie sie auch im neuen Text stehen
        const [a, b] = one.field === 'title' ? [one, typed] : [typed, one];
        typed = typed ? { field: 'title', value: `${a.value}\n${b.value}`, server: `${a.server}\n${b.server}` } : one;
      }
      this.map.delete(textKey(s.target));
    }
    return typed;
  }

  /** Zellen sind umgezogen; null: Die Zelle gibt es nicht mehr. offer: War das nicht die Person selbst, will sie ihre Eingabe vielleicht behalten. */
  moveCell(id, map, offer = false) {
    const cells = this.of(id).filter((s) => s.target.cell);
    for (const s of cells) this.map.delete(textKey(s.target));
    for (const s of cells) {
      const m = map(s.target.cell[0], s.target.cell[1]);
      if (!m) {
        if (offer && !s.attached) s.discard(); // Einen offenen Editor schließt closeLostEdit, und das bietet den Text selbst an
        continue;
      }
      s.target = { ...s.target, cell: m };
      s.req = newId(); // Eine Antwort von vor dem Umzug meint vielleicht eine andere Zelle
      this.map.set(textKey(s.target), s);
      // Der Server passt Formeln an die neue Struktur an: von ihm den gültigen Text holen
      s.requestSync(Date.now(), true);
    }
  }

  /**
   * Ein Text wird gerade als Ganzes gesetzt oder gelöscht: Beendete Eingaben darin sind damit überholt. Die Sitzung endet ganz, denn auch ihr Stand
   * des Servers gilt nicht mehr, und die nächste Änderung beginnt eine neue. which(target): nur diese Texte
   */
  forgetClosed(id, which = () => true) {
    for (const s of this.of(id)) if (!s.attached && which(s.target)) this.map.delete(textKey(s.target));
  }

  /** Text des Elements (bei Karten Titel und Beschreibung), wie ihn der Server nach allem schon Gesendeten kennt */
  sent(el) {
    const known = { ...el };
    for (const s of this.of(el.id)) if (!s.target.cell && fitsText(el, s.target)) known[s.target.field] = Ops().apply(s.server, s.flying ? s.flying.ops : []);
    return el.type === 'card' ? Ops().wholeText(known) : known.text ?? '';
  }

  /** Sicht auf das Element, wie sie der Server kennt: Der getippte Text geht nur als Schritte zu ihm. */
  mask(el) {
    if (!el) return el;
    let out = el;
    // Nur offene Editoren: Rückgängig nach dem Beenden schreibt den Text bewusst als Ganzes
    for (const s of this.of(el.id).filter((x) => x.attached && fitsText(el, x.target))) {
      const { field, cell } = s.target;
      if (cell) {
        if (out.cells?.[cell[0]]) out = { ...out, cells: out.cells.map((row, r) => (r === cell[0] ? row.map((x, c) => (c === cell[1] ? s.server : x)) : row)) };
      } else out = withRuns({ ...out, [field]: s.server }, field, s.serverRuns);
    }
    return out;
  }

  // Änderung vom Server, bevor sie angezeigt wird
  incoming(op, seq) {
    if (op.op === 'delete') return this.drop(op.id);
    const id = op.op === 'upsert' ? op.el?.id : op.id;
    const list = this.of(id);
    if (!list.length) return;
    for (const s of list) {
      const { field, cell } = s.target;
      const edits = op.edits || [];
      const edit = edits.find((e) => (cell ? e.c && e.c[0] === cell[0] && e.c[1] === cell[1] : e.f === field)) || null;
      // Eigene Eingabe, aber die Zelle ist inzwischen umgezogen: angekommen ist sie, den Text holen wir neu
      if (!edit && s.flying && edits.some((e) => e.opId === s.flying.opId)) {
        s.server = Ops().apply(s.server, s.flying.ops);
        s.flying = null;
        s.requestSync(Date.now(), true);
        continue;
      }
      if (op.op === 'upsert') {
        // Umgewandelt: Die Sitzung endet beim Anzeigen, siehe leave()
        if (op.el.hidden || !fitsText(op.el, s.target)) continue;
        s.remote(cell ? op.el.cells?.[cell[0]]?.[cell[1]] : op.el[field], edit, seq, !cell && field === 'text' ? op.el.runs || [] : undefined);
      } else if (op.op === 'tpatch' && cell) {
        const hit = (op.cells || []).find((c) => c[0] === cell[0] && c[1] === cell[1]);
        if (hit) s.remote(hit[2], edit, seq);
      }
    }
    this.sweep();
  }

  // Liefert das Ziel, damit das Element den neuen Stand zeigen kann
  onSync(msg) {
    const s = this.map.get(msg.key);
    // Antwort an eine frühere Sitzung desselben Textes, etwa vor dem Löschen und Zurückholen des Elements
    if (!s || (msg.req !== undefined && msg.req !== s.req && msg.req !== s.flying?.opId)) return null;
    if (msg.gone) this.map.delete(msg.key);
    else s.sync(msg);
    this.sweep();
    return s.target;
  }

  abandon() {
    for (const s of this.map.values()) {
      s.asked = 0;
      s.discard();
    }
    this.sweep();
  }

  /** Nach dem Wiederverbinden: Was verpasst wurde, holt die Sitzung nach. */
  reconnected() {
    for (const s of this.map.values()) s.requestSync();
  }

  /** Eigene Texte im Element anzeigen, solange der Server sie noch nicht hat. */
  overlay(el) {
    if (!el) return el;
    let out = el;
    for (const s of this.of(el.id)) {
      if (!fitsText(el, s.target)) continue;
      const v = s.value;
      const { field, cell } = s.target;
      if (cell) {
        if (out.cells?.[cell[0]] && out.cells[cell[0]][cell[1]] !== v) {
          out = { ...out, cells: out.cells.map((row, r) => (r === cell[0] ? row.map((x, c) => (c === cell[1] ? v : x)) : row)) };
        }
      } else {
        if ((out[field] ?? '') !== v) out = { ...out, [field]: v };
        if (field === 'text' && !Runs().equal(out.runs, s.runs)) out = withRuns({ ...out }, field, s.runs);
      }
    }
    return out;
  }

  watch() {
    if (this.timer) return;
    this.timer = setInterval(() => {
      const now = Date.now();
      if (this.online()) for (const s of this.map.values()) s.tick(now);
      if (!this.map.size) {
        clearInterval(this.timer);
        this.timer = null;
      }
    }, 1000);
    this.timer.unref?.();
  }
}
