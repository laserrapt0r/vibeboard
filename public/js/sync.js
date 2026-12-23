// Echtzeit-Synchronisation: Server-Sent Events (Empfang) + gebündelte POSTs (Senden)
import { T } from './i18n.js';
import { noteIdle, personHeader, uid } from './util.js';
import { TextSessions } from './text-sync.js';
import { Reconciler, enqueue, enqueueDelete, requeue, supersede, supersedeParts, stamped, byStamp, wasRetried, tracked, idOf } from './merge.js';

// Hat sich gezeigt, dass Server-Sent Events hier nicht durchkommen (z. B. Pufferung durch einen Forward-Proxy),
// wird das für einige Tage gemerkt – so startet das nächste Board sofort mit Long-Polling statt erst zu warten.
const TRANSPORT_KEY = 'vibeboard.transport';
const TRANSPORT_DAYS = 7;
const SSE_TIMEOUT = 4000;
const RECONNECT_MAX = 30000;

function rememberedPoll() {
  try {
    const v = JSON.parse(localStorage.getItem(TRANSPORT_KEY) || 'null');
    return !!(v && v.mode === 'poll' && v.until > Date.now());
  } catch {
    return false;
  }
}

function rememberTransport(mode) {
  try {
    if (mode === 'poll') localStorage.setItem(TRANSPORT_KEY, JSON.stringify({ mode, until: Date.now() + TRANSPORT_DAYS * 86400000 }));
    else localStorage.removeItem(TRANSPORT_KEY);
  } catch {
    /* Speicher gesperrt – dann eben ohne Gedächtnis */
  }
}

// Der Server nimmt je Anfrage höchstens 40 MB an: Große Änderungen (viele Bilder) gehen in mehreren Paketen
const MAX_PACKET = 20 * 1024 * 1024;
function packets(ops) {
  const out = [];
  let part = [], size = 0;
  for (const op of ops) {
    const n = JSON.stringify(op).length;
    if (part.length && size + n > MAX_PACKET) {
      out.push(part);
      part = [];
      size = 0;
    }
    part.push(op);
    size += n;
  }
  if (part.length) out.push(part);
  return out;
}

// Tabellenänderungen laufen über table-ops.js (klassisches Skript, auch vom Server genutzt)
function applyTableOp(el, op) {
  const TableOps = globalThis.TableOps;
  return op.op === 'tstruct' ? TableOps.applyStruct(el, op) : TableOps.applyPatch(el, op);
}

export class Sync {
  constructor(boardId, user, { viewOnly = false, canComment = false, notes = false, archived = false } = {}) {
    this.boardId = boardId;
    this.user = user;
    this.viewOnly = viewOnly;
    this.canComment = canComment;
    this.archived = archived;
    this.notes = notes; // Gaststufe „Beiträge“: eigene Notizen trotz viewOnly, der Server prüft jede Operation
    this.clientId = uid();
    this.queue = new Map(); // je Element eine Operation: upsert (neu), patch (geänderte Felder) oder delete
    this.merge = new Reconciler({ applyOther: applyTableOp });
    this.extra = [];        // nicht deduplizierbare Operationen
    this.flushTimer = null;
    this.handlers = {};
    this.connected = false;
    this.inflight = Promise.resolve();
    this.sending = [];
    this.closedCount = 0;
    // Netz wieder da oder Tab wieder im Vordergrund: nicht auf die nächste Wartezeit warten
    window.addEventListener('online', () => this.reconnect());
    document.addEventListener('visibilitychange', () => !document.hidden && this.reconnect());
    this.started = new WeakSet(); // Pakete, die schon unterwegs sind und sich nicht mehr ändern dürfen
    this.transport = null;
    this.streamSeq = 0;
    this.structSeen = new Map();
    this.texts = new TextSessions((o) => this.op(o), () => this.streamSeq, () => this.connected);
    this.pollLoop = 0;
    // Speicherstand des Servers (siehe lib/boards.js): eigene Änderungen gelten als gespeichert,
    // wenn savedSeq den in der Antwort genannten Stand (ackSeq) erreicht hat
    this.save = { epoch: null, ackSeq: 0, savedSeq: 0, failed: false, at: 0 };
    this.retrying = false;
    // Inkognito-Modus: Was darin entstand, bleibt auch namenlos, wenn es erst nach seinem Ende hinausgeht (incognitoTail)
    this.incognito = false;
    this.incognitoTail = false;
    this.gesture = () => false; // läuft gerade eine Geste, deren Ergebnis noch aussteht?
    this.quiet = false; // Zeiger, Auswahl und Textcursor zurückhalten (siehe incognito.js)
    this.later = []; // Kommentare von vor dem Modus, die erst darin ankamen: Sie tragen einen Namen und gehen danach hinaus
    this.held = false; // Entscheidung der Person steht aus: nichts senden, nichts verwerfen
    this.asking = new Set(); // ebenso, aber nur zu diesen Elementen
  }

  /** Kennung dieser Verbindung, wie die anderen sie kennen. Der Server bildet sie, siehe connId in lib/boards.js. */
  get connectionId() {
    return this.publicId || this.clientId;
  }

  get waiting() {
    const goes = (o) => !this.stays(o);
    return this.sending.length > 0 || [...this.queue.values(), ...this.extra].some(goes) || [...this.texts.map.values()].some((s) => s.busy && !this.asking.has(s.target.id));
  }

  // Bleibt liegen, bis die Person entschieden hat, ob es mit Namen gespeichert wird
  stays(o) {
    return this.asking.size > 0 && tracked(o) && this.asking.has(idOf(o));
  }

  /** Steht eine Entscheidung an? Erst wenn alles hinaus ist, was noch ohne Namen geht. */
  get asks() {
    return this.held || (this.asking.size > 0 && !this.incognitoTail);
  }

  setIncognito(on) {
    if (!on && this.incognito && (this.waiting || this.gesture())) this.incognitoTail = true;
    if (on) {
      // Offenes geht jetzt wieder ohne Namen hinaus
      this.incognitoTail = this.held = false;
      this.asking.clear();
      this.schedule();
    }
    this.incognito = on;
    this.settleTail();
  }

  settleTail() {
    if (this.incognitoTail && !this.waiting && !this.gesture()) {
      this.incognitoTail = false;
      if (this.asking.size) this.emit('incognitoOver');
    }
    if (!this.incognito && !this.incognitoTail && this.later.length) {
      for (const o of this.later.splice(0)) this.extra.push(o);
      this.schedule();
    }
  }

  // Der Server nimmt Nachgereichtes nicht mehr ohne Namen an: Die Person hat entschieden, was damit geschieht
  release(keep) {
    if (!keep) {
      // Kommentare tragen ohnehin einen Namen und waren nicht gefragt: Sie bleiben und gehen gleich hinaus
      const drop = (o) => o.op !== 'comment' && (this.held || this.stays(o));
      for (const [id, o] of this.queue) if (drop(o)) this.queue.delete(id);
      this.extra = this.extra.filter((o) => !drop(o));
      for (const [key, s] of this.texts.map) if (this.held || this.asking.has(s.target.id)) this.texts.map.delete(key);
    }
    this.incognitoTail = this.held = false;
    this.asking.clear();
    this.settleTail();
    this.schedule();
    // Der ganze Stand vom Server ersetzt, was hier noch zu sehen war
    if (!keep) this.renew();
  }

  // Neu verbinden: Die Begrüßung bringt den vollständigen Stand
  renew() {
    if (this.transport === 'poll') this.connectPoll();
    else this.connect();
  }

  // Server meldet seinen Speicherstand (Begrüßung, Antwort auf Änderungen, Nachricht „saved“)
  noteSave(st, { own = false, at = 0 } = {}) {
    if (!st) return;
    const sv = this.save;
    if (st.epoch !== sv.epoch) {
      // Board wurde auf dem Server neu geladen – Zähler beginnen von vorn
      sv.epoch = st.epoch;
      sv.ackSeq = 0;
      sv.savedSeq = 0;
    }
    if (own) sv.ackSeq = Math.max(sv.ackSeq, st.seq);
    sv.savedSeq = Math.max(sv.savedSeq, st.savedSeq);
    sv.failed = !!st.saveFailed;
    if (at && sv.savedSeq >= sv.ackSeq) sv.at = at;
    this.emitState();
  }

  // Zustand für die Anzeige: offline | connecting | saving | error | saved
  saveState() {
    const local = this.queue.size + this.extra.length + this.sending.length;
    if (!this.connected) return { state: this.everConnected ? 'offline' : 'connecting', pending: local };
    // Server konnte nicht schreiben, oder das Senden ist gescheitert und wird wiederholt
    if (this.save.failed || this.retrying) return { state: 'error', pending: local };
    if (local || this.save.ackSeq > this.save.savedSeq) return { state: 'saving', pending: local };
    return { state: 'saved', at: this.save.at };
  }

  emitState() {
    this.emit('saveState', this.saveState());
  }

  on(type, fn) {
    this.handlers[type] = fn;
    return this;
  }

  emit(type, data) {
    this.handlers[type] && this.handlers[type](data);
  }

  // Eine Nachricht kann die letzte offene Eingabe bestätigen oder beenden (ops, tsync, hello), auch lange nach der Antwort auf das Paket
  dispatch(msg) {
    this.handle(msg);
    this.settleTail();
  }

  handle(msg) {
    // Der Server prüft das schon (as); hier steht es noch einmal, damit nie ein fremder Stand über die eigene Arbeit gelegt wird
    if (msg.type === 'hello' && msg.me && String(msg.me.userId) !== String(this.user.id)) return this.emit('otherUser');
    if (this.paused) return;
    if (['hello', 'ops', 'tsync'].includes(msg.type) && msg.seq > this.streamSeq) this.streamSeq = msg.seq;
    if (msg.type === 'tsync') {
      const target = this.texts.onSync(msg);
      if (target) this.emit('textchange', { target, text: msg.gone ? undefined : msg.text, runs: msg.runs });
      return;
    }
    if (msg.type === 'hello') {
      this.connected = true;
      this.everConnected = true;
      if (msg.me?.clientId) this.publicId = msg.me.clientId;
      this.emit('status', true);
      // Stand der Begrüßung: alles bis seq ist auf dem Server (eigene, noch unbestätigte Änderungen folgen)
      if (msg.save) {
        this.save.epoch = null;
        this.noteSave(msg.save, { own: true, at: msg.save.seq <= msg.save.savedSeq ? Date.now() : 0 });
      }
    }
    if (msg.type === 'incognito' && msg.me) this.publicId = msg.me;
    if (msg.type === 'saved') this.noteSave(msg, { at: msg.at });
    // Gebündelte Zeiger: jeweils wie ein einzelnes Signal behandeln, die eigenen sind schon angezeigt
    if (msg.type === 'signals') {
      for (const m of Array.isArray(msg.list) ? msg.list : []) if (m.from !== this.connectionId) this.emit('signal', m);
      return;
    }
    this.emit(msg.type, msg);
  }

  // Bevorzugt Server-Sent Events; werden diese blockiert oder von einem Proxy gepuffert,
  // geht es automatisch mit Long-Polling weiter (normales HTTP, funktioniert praktisch überall)
  connect() {
    this.stopped = false;
    clearTimeout(this.reconnectTimer);
    if (this.es) this.es.close();
    const forced = new URLSearchParams(location.search).get('transport');
    if (this.transport === 'poll' || forced === 'poll' || (forced !== 'sse' && rememberedPoll())) return this.connectPoll();
    this.transport = 'sse';
    const p = new URLSearchParams({ client: this.clientId, as: this.user.id, fields: 1, incognito: 1 });
    let greeted = false;
    let failures = 0;
    clearTimeout(this.sseTimer);
    this.es = new EventSource(`/api/boards/${this.boardId}/events?${p}`);
    // remember: nur wenn der Stream offensichtlich zurückgehalten wird (Zeitüberschreitung), nicht bei kurzen Störungen
    // wie einem Neustart des Servers – sonst bliebe der Browser grundlos eine Woche beim Long-Polling
    const fallback = (remember) => {
      if (this.transport !== 'sse' || this.stopped) return;
      console.warn('Echtzeit-Stream nicht verfügbar – wechsle auf Long-Polling');
      this.es.close();
      if (remember) rememberTransport('poll');
      this.connectPoll();
    };
    // Keine Begrüßung innerhalb weniger Sekunden → Stream kommt vermutlich nicht durch (z. B. Pufferung)
    // Hatte der Stream hier schon funktioniert, ist es eine Störung: Dann nichts für die nächsten Tage merken
    this.sseTimer = setTimeout(() => !greeted && fallback(!this.everConnected), SSE_TIMEOUT);
    this.es.onmessage = (e) => {
      let msg;
      try {
        msg = JSON.parse(e.data);
      } catch {
        return;
      }
      // Der Stream kommt durch – auf die (evtl. große) Begrüßung ohne Zeitlimit warten
      if (msg.type === 'stream') {
        clearTimeout(this.sseTimer);
        return;
      }
      if (msg.type === 'hello') {
        greeted = true;
        this.closedCount = 0;
        clearTimeout(this.sseTimer);
        rememberTransport('sse');
      }
      this.dispatch(msg);
    };
    this.es.onerror = () => {
      this.connected = false;
      this.emit('status', false);
      this.emitState();
      if (!greeted && ++failures >= 2) return fallback(false);
      // Nach einem Netzabbruch verbindet der Browser von selbst neu. Nach einer HTTP-Fehlerantwort (etwa 502 vom Proxy während
      // eines Neustarts, 401) gibt er aber endgültig auf: Ohne neuen Versuch bliebe der Tab offline, bis jemand neu lädt.
      if (this.es.readyState === EventSource.CLOSED) {
        clearTimeout(this.sseTimer);
        this.reconnectLater();
      }
    };
  }

  reconnectLater() {
    clearTimeout(this.reconnectTimer);
    const wait = Math.min(RECONNECT_MAX, 2000 * 2 ** this.closedCount++);
    this.reconnectTimer = setTimeout(() => this.reconnect(), wait);
  }

  reconnect() {
    if (!this.stopped && !this.connected && this.transport === 'sse') this.connect();
  }

  async connectPoll() {
    this.transport = 'poll';
    this.emit('transport', 'poll');
    const loop = ++this.pollLoop;
    const p = new URLSearchParams({ client: this.clientId, transport: 'poll', as: this.user.id, fields: 1, incognito: 1 });
    while (!this.stopped && this.pollLoop === loop) {
      try {
        // Anmelden am Board (liefert die Begrüßung mit dem aktuellen Stand)
        const r = await fetch(`/api/boards/${this.boardId}/events?${p}`, { cache: 'no-store', credentials: 'same-origin' });
        noteIdle(r);
        if (await this.isOther(r)) return;
        if (r.status === 403 || r.status === 404) {
          this.connected = false;
          this.emit('status', false);
          this.emitState();
          return;
        }
        // Abgemeldet: Nach einer erneuten Anmeldung, auch in einem anderen Tab, geht es von selbst weiter
        if (r.status === 401) {
          this.connected = false;
          this.emit('status', false);
          this.emitState();
          await new Promise((res) => setTimeout(res, RECONNECT_MAX));
          continue;
        }
        if (!r.ok) throw new Error(T('HTTP ') + r.status);
        for (const m of (await r.json()).messages || []) this.dispatch(m);
        // Nachrichten abholen, bis die Verbindung serverseitig beendet wird (410)
        while (!this.stopped && this.pollLoop === loop) {
          const q = await fetch(`/api/boards/${this.boardId}/poll?client=${encodeURIComponent(this.clientId)}`, { cache: 'no-store', credentials: 'same-origin', headers: personHeader() });
          noteIdle(q);
          if (await this.isOther(q)) return;
          if (q.status === 410) break;
          if (!q.ok) throw new Error(T('HTTP ') + q.status);
          for (const m of (await q.json()).messages || []) this.dispatch(m);
        }
      } catch {
        this.connected = false;
        this.emit('status', false);
        this.emitState();
        await new Promise((res) => setTimeout(res, 2000));
      }
    }
  }

  // Antwort des Servers, dass im selben Browser jetzt jemand anderes angemeldet ist
  async isOther(r) {
    if (r.status !== 409 || (await r.clone().json().catch(() => ({}))).code !== 'other_user') return false;
    this.emit('otherUser');
    return true;
  }

  close() {
    this.stopped = true;
    this.pollLoop++;
    clearTimeout(this.sseTimer);
    if (this.es) this.es.close();
  }

  // Sitzung abgelaufen, Ansicht verdeckt: nichts empfangen und nichts senden, bis dieselbe Person wieder da ist. Offenes bleibt in der Schlange.
  pause() {
    this.paused = true;
    this.close();
    clearTimeout(this.reconnectTimer);
    this.connected = false;
    this.emit('status', false);
    this.emitState();
  }

  resume() {
    this.paused = false;
    this.connect();
    this.schedule();
  }

  reconnectAs(user) {
    this.user = user;
    this.close();
    this.connect();
  }

  upsert(el, prev) {
    if (this.viewOnly && !this.notes) return;
    // Der Text in Bearbeitung läuft über die Eingabeschritte, in diesem Weg zählt nur der Rest
    el = this.texts.mask(el);
    prev = this.texts.mask(prev);
    this.merge.touch(el.id, prev);
    if (enqueue(this.queue, el, prev)) this.schedule();
  }

  remove(id, prev) {
    if (this.viewOnly && !this.notes) return;
    this.merge.touch(id, prev);
    enqueueDelete(this.queue, id);
    this.schedule();
  }

  // Offene eigene Operationen an einem Element, älteste zuerst
  openOps(id) {
    const out = [...this.sending.flat(), ...this.extra].filter((o) => tracked(o) && idOf(o) === id);
    if (this.queue.has(id)) out.push(this.queue.get(id));
    return out;
  }

  // Aktueller Stand eines geführten Elements als Operation, sonst null (siehe merge.js)
  resolved(id) {
    const v = this.merge.view(id, this.openOps(id));
    if (!v) return null;
    return v.el ? { op: 'upsert', el: v.el } : { op: 'delete', id };
  }

  // Vollständiger Stand vom Server: liefert, was anzuzeigen ist
  incoming(op, seq) {
    return this.merge.remote(op, seq) ? this.resolved(idOf(op)) : op;
  }

  // Tabellenänderung vom Server: false, wenn sie schon enthalten ist
  tableSeq(id) {
    return Math.max(this.streamSeq, this.structSeen.get(id) || 0);
  }

  incomingPartial(op, seq) {
    return this.merge.partial(op, seq);
  }

  // Geänderte Felder eines Elements, das hier fehlt: Das sollte nicht vorkommen. Neu verbinden holt den ganzen Stand, höchstens alle 30 Sekunden.
  refresh() {
    if (this.stopped || Date.now() - (this.refreshedAt || 0) < 30000) return;
    this.refreshedAt = Date.now();
    this.renew();
  }

  // Nach dem Wiederverbinden: offene Änderungen liegen jetzt auf dem vollständigen Stand des Servers auf
  rebase(seq, current) {
    this.merge.reset();
    for (const op of [...this.sending.flat(), ...this.extra, ...this.queue.values()]) {
      if (tracked(op)) this.merge.rebase(idOf(op), current(idOf(op)), seq);
    }
  }

  // Kommentare löscht der Server über eine eigene Operation, die nicht an den Absender zurückkommt
  forget(id) {
    this.merge.forget(id);
  }

  // Das Element gibt es auf dem Server nicht mehr, die eigene Arbeit daran soll nicht verloren gehen
  promote(id, el) {
    this.queue.set(id, stamped({ op: 'upsert', el: JSON.parse(JSON.stringify(el)) }));
    this.schedule();
  }

  op(o) {
    // Im Archiv nimmt der Server nichts an, auch keine Stimmen und Reaktionen
    if (this.archived) return void (['vote', 'voteDone', 'estimate', 'pollVote', 'romanVote', 'react', 'sticker', 'flip', 'scaleVote'].includes(o.op) && this.emit('blocked', 'archived'));
    // Abstimmen und Schätzen dürfen auch Betrachter, Kommentieren ab der Rolle „Kommentieren“
    // „Moderation beenden“ gibt es gerade für die, die eine verwaiste Sperre aussperrt; der Server prüft das Recht
    // Eine Bearbeitungssperre hält keine laufende Präsentation an; auch hier prüft der Server
    // Die Rolle hat sich beim Tippen geändert: Offenes kann nicht mehr ankommen
    if (this.viewOnly && !this.notes && (o.op === 'ttext' || o.op === 'tsync')) {
      this.texts.abandon();
      return this.settleTail();
    }
    if (this.viewOnly && !(this.notes && (o.op === 'ttext' || o.op === 'tsync')) && !['vote', 'voteDone', 'estimate', 'pollVote', 'romanVote', 'react', 'sticker', 'flip', 'scaleVote', 'moderation', 'presentation', 'breakout', 'incognito'].includes(o.op) && !(o.op === 'comment' && this.canComment)) return;
    if (o.op === 'vote') delete o.userId;
    if (o.op === 'tsync' && this.asking.has(o.id)) return; // fragt sonst alle paar Sekunden nach
    if (tracked(o) && o.prev !== undefined) {
      this.merge.touch(o.id, o.prev);
      delete o.prev;
    }
    this.extra.push(stamped(o));
    this.schedule();
  }

  schedule() {
    if (!this.flushTimer) this.flushTimer = setTimeout(() => this.flush(), 40);
    this.emitState();
  }

  flush() {
    this.flushTimer = null;
    if (this.paused || this.held) return this.inflight;
    const ops = this.take();
    if (!ops.length) return this.inflight;
    for (const part of packets(ops)) {
      this.sending.push(part);
      // Reihenfolge der Pakete sicherstellen
      this.inflight = this.inflight.then(() => this.post(part));
    }
    return this.inflight;
  }

  take() {
    const all = [...this.queue.values(), ...this.extra], kept = all.filter((o) => this.stays(o));
    this.queue.clear();
    this.extra = [];
    for (const o of kept) {
      if (['upsert', 'patch', 'delete'].includes(o.op)) this.queue.set(idOf(o), o);
      else this.extra.push(o);
    }
    return all.filter((o) => !this.stays(o));
  }

  post(ops) {
    // Während des Wartens in der Kette kann das Paket durch angenommene neuere Änderungen leer geworden sein
    if (!ops.length) {
      this.sending = this.sending.filter((x) => x !== ops);
      this.settleTail();
      this.emitState();
      return Promise.resolve();
    }
    if (this.paused || this.held) {
      this.holdBack(ops);
      return Promise.resolve();
    }
    this.started.add(ops);
    const body = JSON.stringify({ clientId: this.clientId, ops, ...(this.incognito || this.incognitoTail ? { incognito: true } : {}) });
    if (!this.sending.includes(ops)) this.sending.push(ops);
    let settled = false; // Antwort verarbeitet: Ab hier dürfen die Operationen nicht mehr erneut gesendet werden
    return fetch(`/api/boards/${this.boardId}/ops`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Vibeboard': '1', 'X-Vibeboard-User': String(this.user.id) },
      body,
      keepalive: body.length < 60000, // Browser erlauben keepalive nur bis 64 KB
    })
      .then(async (r) => {
        noteIdle(r);
        const res = await r.json().catch(() => ({}));
        if (r.status === 409 && res.code === 'other_user') this.emit('otherUser');
        // Nur ein Teil geht nicht mehr ohne Namen: zurückstellen, den Rest gleich noch einmal senden
        if (r.status === 409 && res.code === 'incognito_over' && Array.isArray(res.ids) && res.ids.length) {
          for (const id of res.ids) this.asking.add(id);
          throw Object.assign(new Error('retry'), { split: true });
        }
        if (r.status === 409 && res.code === 'incognito_over' && !this.held) {
          this.held = true;
          this.emit('incognitoOver');
        }
        // 409: Verbindung (noch) nicht registriert – nach dem Wiederverbinden erneut senden. 401 und 429 ebenso: Abgelaufene
        // Sitzung und Drosselung sagen nichts über die Änderung, die eigene Arbeit bleibt erhalten. Eine 200 ohne unsere
        // Antwort stammt von einem Proxy: Der Server hat nichts übernommen.
        if ([401, 409, 429].includes(r.status) || r.status >= 500 || (r.ok && res.ok !== true)) {
          throw Object.assign(new Error(res.error || 'retry'), { slow: r.status === 401 || r.status === 429 });
        }
        settled = true;
        if (res.voting !== undefined) this.emit('voting', res.voting);
        if (res.scaleVotes) this.emit('scaleVotes', res.scaleVotes);
        // Während einer Störung bearbeitet, die Löschung hat uns nicht erreicht: Die Arbeit geht nicht verloren, das Element
        // kommt zurück. Haben wir die Löschung gesehen, ist das Element auch hier schon verschwunden und bleibt es.
        for (const id of res.gone || []) {
          const op = ops.find((o) => o.op === 'patch' && o.id === id);
          const mine = op && wasRetried(op) && this.resolved(id);
          if (mine && mine.op === 'upsert') this.promote(id, mine.el);
        }
        // Ab hier gilt die Reihenfolge des Servers
        this.sending = this.sending.filter((x) => x !== ops);
        const refused = new Set((res.rejected || []).map((x) => x.id));
        if (r.ok) {
          const taken = ops.filter((o) => !tracked(o) || !refused.has(idOf(o)));
          this.merge.acked(taken, res.seq);
          const waiting = this.sending.filter((part) => !this.started.has(part));
          taken.forEach((o) => {
            supersede(this.queue, o);
            supersedeParts(waiting, o);
          });
        }
        const direct = [];
        const authoritative = (op) => {
          if (!this.merge.remote(op, res.seq)) direct.push(op);
        };
        // Abgelehnt: Neue Elemente verschwinden wieder, geänderte kehren von selbst zum Stand des Servers zurück
        for (const o of ops) {
          if (o.op === 'upsert' && refused.has(o.el.id) && !this.merge.known(o.el.id)) authoritative({ op: 'delete', id: o.el.id });
        }
        for (const op of res.revert || []) {
          authoritative(op);
          // Ganzer Stand einer Tabelle: Ihre Struktur ist bekannt, auch wenn der Live-Stream noch nachkommt
          if (op.op === 'upsert' && op.el.type === 'table') this.structSeen.set(op.el.id, res.seq);
        }
        if (res.marks && res.marks.length) this.emit('marks', res.marks);
        // Zurückgenommenes auch dann anzeigen, wenn es einen Abgleich-Eintrag hat (z. B. mitgewanderte Kommentare)
        const ids = new Set([...ops.filter(tracked).map(idOf), ...direct.map(idOf), ...(res.revert || []).map(idOf)]);
        const shown = [...ids].map((id) => this.resolved(id)).filter(Boolean);
        this.emit('apply', [...direct.filter((o) => !this.merge.has(idOf(o))), ...shown]);
        this.merge.sweep((id) => this.openOps(id).length > 0);
        if (res.rejected && res.rejected.length) this.emit('rejected', res.rejected);
        // Von der Moderation abgelehnte Sitzungsänderungen (Timer, Abstimmung …): gültigen Zustand übernehmen
        if (res.session && res.session.length) this.emit('ops', { ops: res.session });
        if (res.heldComments) this.later.push(...ops.filter((o) => o.op === 'comment' && res.heldComments.includes(o.id)));
        if (res.blocked || res.refused) this.emit('blocked', res.blocked || res.refused);
        if (res.error) this.emit('error', res.error);
        this.retrying = false;
        if (r.ok) this.noteSave(res.save, { own: true });
      })
      .catch((err) => {
        if (settled) return console.error(err);
        // Bei Verbindungsproblemen erneut einreihen – neuere Änderungen am selben Element haben Vorrang
        this.holdBack(ops);
        if (err.split) return this.schedule();
        this.retrying = true;
        // Abgelaufene Sitzung und Drosselung lösen sich nicht in Sekunden; große Pakete nicht unnötig oft neu senden
        setTimeout(() => this.schedule(), err.slow ? 15000 : 1500);
      })
      .finally(() => {
        this.sending = this.sending.filter((x) => x !== ops);
        this.settleTail();
        this.emitState();
      });
  }

  // Nicht angekommen: wieder einreihen, neuere Änderungen am selben Element haben Vorrang
  holdBack(ops) {
    const rest = [];
    for (const o of ops) {
      if (['upsert', 'patch', 'delete'].includes(o.op)) requeue(this.queue, o);
      else rest.push(o);
    }
    this.extra = [...rest, ...this.extra].sort(byStamp);
    this.sending = this.sending.filter((x) => x !== ops);
  }

  // Beim Verlassen der Seite: sofort senden, ohne auf laufende Pakete zu warten
  flushNow() {
    if (this.paused || this.held) return;
    clearTimeout(this.flushTimer);
    this.flushTimer = null;
    for (const part of packets(this.take())) this.post(part);
  }

  // Noch nicht bestätigte eigene Änderungen (für den Abgleich nach einem Wiederverbinden)
  pendingOps() {
    return [...this.sending.flat(), ...this.extra, ...this.queue.values()].filter(tracked);
  }

  signal(kind, data) {
    if (this.paused || this.incognito || this.quiet) return;
    fetch(`/api/boards/${this.boardId}/signal`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Vibeboard': '1', 'X-Vibeboard-User': String(this.user.id) },
      body: JSON.stringify({ clientId: this.clientId, kind, data }),
    }).then(noteIdle).catch(() => {});
  }

  // Pakete über der keepalive-Grenze der Browser überstehen das Verlassen der Seite nicht
  hasLargePacket() {
    const ops = [...this.sending.flat(), ...this.queue.values(), ...this.extra];
    return ops.some((o) => JSON.stringify(o).length >= 60000);
  }

  get pending() {
    return this.queue.size + this.extra.length > 0 || this.texts.busy;
  }

  // Noch nicht in der Datenbank angekommene eigene Änderungen (Warnung beim Verlassen der Seite)
  get unsaved() {
    return this.queue.size + this.extra.length + this.sending.length + this.later.length > 0 || this.texts.busy || this.save.ackSeq > this.save.savedSeq;
  }
}
