// Echtzeit-Synchronisation: Server-Sent Events (Empfang) + gebündelte POSTs (Senden)
import { T } from './i18n.js';
import { noteIdle, personHeader, uid } from './util.js';
import { TextSessions, textKey } from './text-sync.js';
import { Reconciler, enqueue, enqueueDelete, supersede, supersedeParts, stamped, wasRetried, markRetried, tracked, idOf } from './merge.js';

// Hat sich gezeigt, dass Server-Sent Events hier nicht durchkommen (z. B. Pufferung durch einen Forward-Proxy),
// wird das für einige Tage gemerkt – so startet das nächste Board sofort mit Long-Polling statt erst zu warten.
const TRANSPORT_KEY = 'vibeboard.transport';
const TRANSPORT_DAYS = 7;
const SSE_TIMEOUT = 4000;
const RECONNECT_MAX = 30000;
const SILENCE_MS = 50000; // der Server meldet sich alle 20 Sekunden: So lange nichts gehört, ist die Leitung tot
const OVERDUE_MS = 3000; // ab da fragt der Browser beim Verlassen nach, ob wirklich
const POST_MS = 30000; // so lange auf eine Antwort warten, dazu die Zeit für große Pakete
const SLOWEST = 16; // Zeichen je Millisekunde, mit denen dafür gerechnet wird
// Was beim Verlassen der Seite noch hinausgeht (keepalive), begrenzen Browser auf zusammen 64 KB
const KEEPALIVE = 60000;
const encoder = new TextEncoder();
const bytes = (text) => encoder.encode(text).length;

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

// Der Server nimmt je Anfrage höchstens 40 MB an: Große Änderungen (viele Bilder) gehen in mehreren Paketen.
// Und was darin nicht aus Bildern besteht, begrenzt er noch einmal eigens (WEIGHT.ops in lib/http.js): Es braucht nach dem Auspacken ein Vielfaches.
const MAX_PACKET = 20 * 1024 * 1024, MAX_LOOSE = 6 * 1024 * 1024, MAX_OPS = 5000, MAX_TABLE_WORK = 1.5e6;
const MAX_COMMENTS = 50; // Mehr Kommentare je Paket nimmt der Server nicht an
const LARGEST = 10000; // Zellen einer Tabelle, wenn ihre Größe nicht bekannt ist
const WORK = Symbol('work'); // Aufwand einer Tabellenänderung, siehe work in table-ops.js
const VOID = Symbol('void'); // eigene Änderung einer Tabelle, aus der nichts mehr wird

// Zwei Schlangen: queue fasst Änderungen je Element zusammen, extra (Zellen, Tippen, Felder, Ebenen …) behält jede einzeln. Aus beiden wird ein Paket, queue
// zuerst. Hängt eine Änderung am Element von etwas in extra ab, muss sie dahinter bleiben: Diese hier betreffen nur ihr Element, alles andere womöglich jedes.
const WHOLE = new Set(['upsert', 'patch', 'delete']);
const BOUND = new Set(['tpatch', 'tstruct', 'ttext', 'tsync', 'cardText', 'comment', 'react', 'sticker', 'flip', 'vote', 'scaleVote']);
const targetOf = (o) => (o.op === 'upsert' ? o.el.id : o.id ?? o.elId);

function packets(ops) {
  const out = [];
  let part = [], size = 0, loose = 0, tables = 0, comments = 0, general = false;
  const touched = new Set();
  for (const op of ops) {
    const n = JSON.stringify(op).length, src = (op.el || op.set)?.src, own = n - (typeof src === 'string' ? src.length : 0);
    // Jede Änderung in einer Tabelle rechnet auf dem Server mit der ganzen Tabelle (TABLE_WORK in lib/boards.js)
    const table = op.op === 'tpatch' || op.op === 'tstruct' || (op.op === 'ttext' && !!op.cell) ? op[WORK] || LARGEST : 0;
    // Je Paket wendet der Server nur eine Änderung am selben Element an. Was auf neuen Feldern, Ebenen oder Einstellungen aufbaut, folgt im nächsten.
    const next = WHOLE.has(op.op) && (general || touched.has(targetOf(op)));
    if (part.length && (next || size + n > MAX_PACKET || loose + own > MAX_LOOSE || part.length >= MAX_OPS || (op.op === 'comment' && comments >= MAX_COMMENTS) || (table && tables + table > MAX_TABLE_WORK))) {
      out.push(part);
      part = [];
      size = loose = tables = comments = 0;
      general = false;
      touched.clear();
    }
    if (WHOLE.has(op.op) || BOUND.has(op.op)) touched.add(targetOf(op));
    else general = true;
    part.push(op);
    size += n;
    loose += own;
    tables += table;
    if (op.op === 'comment') comments++;
  }
  if (part.length) out.push(part);
  return out;
}

// Beim Verlassen der Seite: Passt nicht alles in room Bytes, bilden die ersten Änderungen, die noch passen, ein eigenes Paket. Sie kommen sicher an.
function leaving(ops, room) {
  let sum = 300, n = 0; // Rahmen des Pakets
  while (n < ops.length && (sum += bytes(JSON.stringify(ops[n])) + 1) < room) n++;
  return n && n < ops.length ? [...packets(ops.slice(0, n)), ...packets(ops.slice(n))] : packets(ops);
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
    this.older = []; // abgeschlossene Abschnitte, die vor queue und extra hinausgehen, siehe before
    this.count = 0; // Nummer für Abschnitte und Pakete, damit Zurückgestelltes an seinen Platz kommt
    this.flushTimer = null;
    this.handlers = {};
    this.connected = false;
    this.inflight = Promise.resolve();
    this.sending = [];
    this.closedCount = 0;
    // Netz wieder da oder Tab wieder im Vordergrund: nicht auf die nächste Wartezeit warten
    window.addEventListener('online', () => this.reconnect());
    document.addEventListener('visibilitychange', () => !document.hidden && this.reconnect());
    this.started = new WeakSet(); // Pakete, die schon unterwegs waren und sich nicht mehr ändern dürfen
    // Je Paket { packet, incognito, since, tries, failed, kept }. packet: Kennung, an der der Server eine Wiederholung erkennt. failed: Der Ausgang ist
    // unklar, das Paket bleibt, wie es ist, und geht mit derselben Kennung noch einmal hinaus. Bis dahin geht nichts Neueres an ihm vorbei.
    this.sent = new WeakMap();
    this.indexes = new WeakMap(); // siehe indexOf
    this.due = false; // Es wartet etwas darauf, dass die laufenden Pakete beantwortet sind
    this.redo = []; // Kommentare, die der Server gleich noch einmal haben möchte
    this.redoPause = 0;
    this.greeting = false; // Verbindung im Aufbau: Eine Bestätigung könnte die Begrüßung überholen, darum so lange nichts senden
    this.stale = 0;
    this.heard = 0;
    this.pinged = false;
    this.transport = null;
    this.streamSeq = 0;
    this.structSeen = new Map();
    this.skipped = new Map(); // Tabelle -> Umbauten anderer, die für den eigenen ganzen Stand noch nicht zählen, siehe replay
    this.unsure = new Map(); // siehe setAside
    this.ownStructs = new Map(); // Tabelle -> eigene Umbauten { op, s, seq }, solange noch ältere Umbauten anderer eintreffen können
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
    return this.sending.length > 0 || this.unsent().some(goes) || [...this.texts.map.values()].some((s) => s.busy && !this.asking.has(s.target.id));
  }

  // Noch nicht in einem Paket, älteste zuerst
  unsent() {
    return [...this.older.flat(), ...this.queue.values(), ...this.extra];
  }

  // Gefragt bei jeder einzelnen Änderung, darum ohne die Liste zu bilden
  get unsentCount() {
    return this.older.reduce((n, part) => n + part.length, 0) + this.queue.size + this.extra.length;
  }

  // Vor einer Änderung am Element id: Wartet etwas in extra, worauf sie aufbaut, ist der Abschnitt zu Ende. Sonst überholte sie es.
  before(id) {
    if (!this.extra.some((o) => !BOUND.has(o.op) || targetOf(o) === id)) return;
    this.older.push(this.numbered([...this.queue.values(), ...this.extra]));
    this.queue.clear();
    this.extra = [];
  }

  keepOlder(fn) {
    this.older = this.older.map((part) => Object.assign(part.filter(fn), { nr: part.nr })).filter((part) => part.length);
  }

  numbered(part) {
    part.nr = ++this.count;
    return part;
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
    if (this.due && !this.sending.length) this.flush();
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
    for (const part of this.sending) {
      const m = this.sent.get(part);
      if (!m?.failed) continue;
      if (keep) m.incognito = false;
      else if (this.held) {
        // Verworfen: Nur die Kommentare gehen noch hinaus. Kam das Paket doch an, erkennt der Server sie an ihrer Kennung.
        this.sending = this.sending.filter((x) => x !== part);
        this.extra.push(...part.filter((o) => o.op === 'comment'));
      }
    }
    if (!keep) {
      // Kommentare tragen ohnehin einen Namen und waren nicht gefragt: Sie bleiben und gehen gleich hinaus
      const drop = (o) => o.op !== 'comment' && (this.held || this.stays(o));
      for (const [id, o] of this.queue) if (drop(o)) this.queue.delete(id);
      this.extra = this.extra.filter((o) => !drop(o));
      this.keepOlder((o) => !drop(o));
      for (const [key, s] of this.texts.map) if (this.held || this.asking.has(s.target.id)) this.texts.map.delete(key);
    }
    this.incognitoTail = this.held = false;
    this.asking.clear();
    this.settleTail();
    this.schedule();
    this.retry();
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
    const local = this.unsentCount + this.sending.length + this.redo.length;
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
    if (this.paused || msg.type === 'ping') return;
    // Begrüßung von vor der letzten eigenen Bestätigung: Ihr fehlt eine Änderung, die der Server schon hat, und niemand schickt sie nach
    if (msg.type === 'hello' && msg.save && msg.save.epoch === this.save.epoch && msg.save.seq < this.save.ackSeq && this.stale < 3) {
      this.stale++;
      return this.renew();
    }
    if (msg.type === 'hello') this.lastSeq = this.streamSeq; // so weit war dieser Browser, siehe catchUp
    if (['hello', 'ops', 'tsync', 'took'].includes(msg.type) && msg.seq > this.streamSeq) this.streamSeq = msg.seq;
    if (msg.type === 'took') return this.took(msg);
    // Umbauten aus dem eigenen Paket sind hier schon überall berücksichtigt
    if (msg.type === 'ops' && msg.seq === this.ownSeq) msg = { ...msg, ops: msg.ops.map(({ structs, ...op }) => op) };
    // Gelöschte Tabelle: Kommt sie zurück, dann vielleicht in einem anderen Stand, und offene Zelländerungen träfen die falsche Zeile
    if (msg.type === 'ops') {
      for (const { op, id } of msg.ops) if (op === 'delete' && this.openOps(id).some((o) => o.sb !== undefined)) this.structBeside({ id, whole: true }, msg.seq);
    }
    if (msg.type === 'tsync') {
      const target = this.texts.onSync(msg);
      if (target) this.emit('textchange', { target, text: msg.gone ? undefined : msg.text, runs: msg.runs });
      return;
    }
    if (msg.type === 'hello') {
      this.connected = true;
      this.everConnected = true;
      this.greeting = false;
      this.stale = 0;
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
    // Jetzt ist der Weg frei: zuerst, was ohne Antwort blieb, dann das Übrige
    if (msg.type === 'hello') {
      this.retry();
      this.schedule();
    }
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
    this.greeting = true;
    this.watchStream();
    const p = new URLSearchParams({ client: this.clientId, as: this.user.id, fields: 2, incognito: 1, order: 1 });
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
      this.heard = Date.now();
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
      if (msg.type === 'ping') this.pinged = true;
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
      this.greeting = true;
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

  // Eine tote Leitung meldet der Browser oft nicht, etwa nach dem Standby: Bleibt der Takt des Servers aus, neu verbinden
  watchStream() {
    this.heard = Date.now();
    clearInterval(this.watchTimer);
    this.watchTimer = setInterval(() => {
      if (this.transport !== 'sse' || this.stopped || !this.connected || !this.pinged || Date.now() - this.heard < SILENCE_MS) return;
      this.connected = false;
      this.emit('status', false);
      this.emitState();
      this.connect();
    }, 5000);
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
    const p = new URLSearchParams({ client: this.clientId, transport: 'poll', as: this.user.id, fields: 2, incognito: 1, order: 1 });
    while (!this.stopped && this.pollLoop === loop) {
      this.greeting = true;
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
        if (!r.ok) throw new Error('HTTP ' + r.status);
        const hello = await r.json(), channel = hello.channel ? `&channel=${encodeURIComponent(hello.channel)}` : '';
        for (const m of hello.messages || []) if (this.pollLoop === loop) this.dispatch(m);
        // Nachrichten abholen, bis die Verbindung serverseitig beendet wird (410)
        while (!this.stopped && this.pollLoop === loop) {
          const q = await fetch(`/api/boards/${this.boardId}/poll?client=${encodeURIComponent(this.clientId)}${channel}`, { cache: 'no-store', credentials: 'same-origin', headers: personHeader() });
          noteIdle(q);
          if (await this.isOther(q)) return;
          if (q.status === 410) break;
          if (!q.ok) throw new Error('HTTP ' + q.status);
          // Inzwischen neu verbunden: Diese Nachrichten gehören zum vorigen Stand
          for (const m of (await q.json()).messages || []) if (this.pollLoop === loop) this.dispatch(m);
        }
      } catch {
        if (this.pollLoop !== loop) return;
        this.connected = false;
        this.greeting = true;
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
    clearInterval(this.watchTimer);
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

  // was: Inhalt vor einem Wechsel zwischen Karte und Notiz, Form oder Text oder zu einem Frame, wie ihn der Server zuletzt kannte. Hat inzwischen jemand
  // weitergeschrieben, ergänzt er es.
  upsert(el, prev, was) {
    if (this.viewOnly && !this.notes) return;
    const turned = typeof was === 'string' && !!prev && prev.type !== 'frame' && (el.type === 'frame' ? prev.type !== 'card' : (el.type === 'card') !== (prev.type === 'card'));
    // Der Text in Bearbeitung läuft über die Eingabeschritte, in diesem Weg zählt nur der Rest
    el = this.texts.mask(el);
    prev = this.texts.mask(prev);
    this.merge.touch(el.id, prev);
    this.before(el.id);
    if (turned) was = this.sentBefore(el.id, was);
    if (enqueue(this.queue, el, prev)) this.schedule();
    const op = turned && this.queue.get(el.id);
    if (op && was !== undefined) op.turned ??= was;
    // Tabelle als ganzer Stand: Haben andere sie seitdem umgebaut, nimmt der Server ihn nicht an
    const whole = el.type === 'table' && prev && this.queue.get(el.id);
    if (whole && whole.op === 'patch' && ['cells', 'rows', 'cols'].some((k) => k in whole.set)) whole.sb ??= this.tableSeq(el.id);
  }

  // Wartet schon eine eigene Textänderung, kennt der Server sie noch nicht: Dann zählt der Stand ohne die Warteschlange, sonst hielte er sie für bekannt
  sentBefore(id, was) {
    const op = this.queue.get(id);
    if (!op || (op.op === 'patch' && !['text', 'title', 'description'].some((k) => k in op.set || op.unset.includes(k)))) return was;
    const known = this.merge.view(id, [...this.open, ...this.older].flatMap((part) => this.indexOf(part).get(id) || []))?.el;
    return known && !known.hidden ? globalThis.TextOps.wholeText(known) : undefined;
  }

  remove(id, prev) {
    if (this.viewOnly && !this.notes) return;
    this.merge.touch(id, prev);
    this.before(id);
    enqueueDelete(this.queue, id);
    this.schedule();
  }

  /**
   * Darf eine Textänderung als Eingabeschritt hinausgehen? Nur, wenn der Server den angezeigten Text bis auf die Schritte einer laufenden Sitzung schon
   * kennt. Ist noch eine eigene Änderung offen, die den Text als Ganzes setzt, bezögen sich die Schritte auf einen Stand, den es dort noch nicht gibt.
   */
  textSettled(target) {
    const whole = (o) => o.op !== 'patch' || [...Object.keys(o.set), ...o.unset].some((k) => k === 'type' || k === 'runs' || k === 'cells' || k === target.field);
    if (this.openOps(target.id).some(whole)) return false;
    if (this.texts.map.has(textKey(target))) return true;
    return ![...this.sending.flat(), ...this.unsent()].some((o) => (o.op === 'ttext' && textKey(o) === textKey(target)) || (o.op === 'cardText' && o.id === target.id));
  }

  // Pakete unterwegs, deren Inhalt in dem, was vom Server kam, noch nicht steckt (siehe took). Steckt nur ein Teil darin, zählt der Rest.
  get open() {
    return this.sending.flatMap((part) => {
      const m = this.sent.get(part);
      return !m?.took ? [part] : m.rest ? [m.rest] : [];
    });
  }

  /** Das Paket ist ausgeführt, mit tables nur das zu diesen Tabellen: Alles Übrige klärt erst die Antwort. Liefert, was ausgeführt ist. */
  arrived(part, tables) {
    const m = this.sent.get(part), known = tables && new Set(tables), done = (o) => !known || (tracked(o) && known.has(idOf(o)));
    m.took = done;
    if (known) m.rest = part.filter((o) => !done(o));
    return part.filter(done);
  }

  /**
   * Dieses eigene Paket steckt ab hier in allem, was der Live-Stream bringt, auch wenn die Antwort darauf noch aussteht. Bliebe es offen, käme ein eigener
   * Umbau in einem ganzen Stand der Tabelle doppelt vor. part statt packet: Es wurde nicht alles übernommen. Entschieden ist aber das zu den Tabellen in
   * tables, und abgelehnt sind davon nur die Umbauten in undone. Sie gehören an diese Stelle im Stream: Was er danach bringt, zählt schon ohne sie.
   */
  took({ packet, part: some, tables, undone = [], seq }) {
    this.ownSeq = seq;
    const key = packet || some, part = key && this.sending.find((p) => this.sent.get(p)?.packet === key);
    if (!part || this.sent.get(part).took) return;
    const refused = new Set(undone), failed = (o) => refused.size > 0 && o.op === 'tstruct' && refused.has(o.opId) && tables.includes(o.id), ids = [...new Set(part.filter(failed).map((o) => o.id))];
    for (const id of ids) this.moveBack(id, (this.ownStructs.get(id) || []).filter((e) => part.includes(e.op) && failed(e.op)), seq);
    const done = this.arrived(part, some && tables), clear = this.decided(done, seq, (o) => !failed(o));
    for (const o of done) if (failed(o)) o[VOID] = true;
    for (const id of clear) this.knows(id, seq);
    this.noteStructs(done, seq);
    this.noteTables(done, seq);
    this.merge.acked(done.filter((o) => !o[VOID]), seq);
    this.replay(done, seq);
    if (ids.length) this.emit('apply', ids.map((id) => this.resolved(id)).filter(Boolean));
  }

  noteStructs(part, seq) {
    for (const o of part) {
      const e = o.op === 'tstruct' && (this.ownStructs.get(o.id) || []).find((x) => x.op === o);
      if (e) e.seq = seq;
    }
  }

  // Gelöscht oder als Ganzes angelegt: Umbauten von davor bringt der Live-Stream vielleicht noch, sie gelten aber für den alten Stand
  noteTables(part, seq) {
    for (const o of part) if (o.op === 'upsert' ? o.el.type === 'table' : o.op === 'delete' && this.structSeen.has(o.id)) this.structSeen.set(idOf(o), seq);
  }

  // Offene eigene Operationen an einem Element, älteste zuerst
  openOps(id) {
    const out = [];
    for (const part of [...this.open, ...this.older]) out.push(...(this.indexOf(part).get(id) || []));
    if (this.queue.has(id)) out.push(this.queue.get(id));
    for (const o of this.extra) if (tracked(o) && idOf(o) === id) out.push(o);
    return out.filter((o) => !o[VOID]);
  }

  // Kennung -> Operationen eines Pakets: Gefragt wird je Element, und ein Paket kann tausende enthalten. Ändert sich ein wartendes Paket
  // (supersedeParts), gilt das Verzeichnis nicht mehr.
  indexOf(part) {
    let index = this.indexes.get(part);
    if (!index || index.length !== part.length) {
      index = { length: part.length, map: new Map() };
      for (const o of part) {
        if (!tracked(o)) continue;
        const id = idOf(o);
        if (index.map.has(id)) index.map.get(id).push(o);
        else index.map.set(id, [o]);
      }
      this.indexes.set(part, index);
    }
    return index.map;
  }

  // Aktueller Stand eines geführten Elements als Operation, sonst null (siehe merge.js)
  resolved(id) {
    let v = this.merge.view(id, this.openOps(id));
    if (!v) return null;
    if (v.stuck) {
      this.setAside(id, v.stuck);
      v = this.merge.view(id, this.openOps(id));
    }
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

  keepStruct(op) {
    const s = globalThis.TableOps.lines(op);
    if (s.gone) s.tags ||= s.gone.map((_, i) => i);
    this.ownStructs.set(op.id, [...(this.ownStructs.get(op.id) || []), { op, s }]);
  }

  /**
   * Umbau einer anderen Person, wie er hier lautet: Hinter ihm liegen eigene, die der Server noch nicht hat oder erst danach bekam. Sie zählen ab jetzt
   * auch selbst von dem neuen Stand aus.
   */
  structBeside(op, seq) {
    // Schon über eine Antwort bekannt, die den Live-Stream überholt hat
    if (seq <= (this.structSeen.get(op.id) || 0)) return [];
    // Hier gelöscht und zurückgeholt, was der Server noch nicht hat: Alles Weitere zählt von diesem eigenen Stand aus
    if (this.openOps(op.id).some((o) => o.op === 'upsert' || o.op === 'delete')) {
      this.knows(op.id, seq);
      this.skipped.set(op.id, [...(this.skipped.get(op.id) || []), { op, seq }]);
      return [];
    }
    if (op.whole) return this.voidTable(op.id);
    const own = this.ownStructs.get(op.id) || [], done = own.filter((e) => e.seq <= seq);
    this.setStructs(op.id, own.filter((e) => !done.includes(e)));
    return this.passOwn(op.id, globalThis.TableOps.lines(op), seq, done);
  }

  // Der eigene ganze Stand kam doch schon früher an, nur die Antwort ging verloren: Was danach umgebaut wurde, gilt auch hier
  replay(part, seq) {
    for (const id of new Set(part.filter((o) => o.op === 'upsert' || o.op === 'delete').map(idOf))) {
      const list = this.skipped.get(id);
      this.skipped.delete(id);
      for (const x of list || []) if (x.seq > seq) this.emit('struct', x);
    }
  }

  // Als Ganzes ersetzt, oder der eigene ganze Stand wurde abgelehnt: Wohin offene eigene Änderungen und Eingaben gehören, weiß niemand mehr. Unterwegs
  // Befindliches lehnt der Server ab, der Rest geht gar nicht erst hinaus.
  voidTable(id) {
    const open = this.openOps(id).filter((o) => o.sb !== undefined);
    // Auch Getipptes, das nur noch auf den Versand wartet: Seine Zelle ist nach dem alten Stand gezählt
    const typed = [...this.older.flat(), ...this.extra].filter((o) => o.op === 'ttext' && o.id === id && o.cell);
    for (const o of [...open, ...typed]) o[VOID] = true;
    const before = this.unsentCount;
    this.keepOlder((o) => !o[VOID]);
    this.extra = this.extra.filter((o) => !o[VOID]);
    if (this.queue.get(id)?.[VOID]) this.queue.delete(id);
    if (this.unsentCount < before) this.emit('blocked', 'tableChanged');
    this.ownStructs.delete(id);
    return [globalThis.TableOps.ALL_GONE];
  }

  // Eigene Umbauten, die hier nicht mehr passen: Was angezeigt wird, zählt ohne sie, also auch alles Weitere. Was schon unterwegs ist, entscheidet der
  // Server. Bis dahin ist offen, was eine Zeilennummer bedeutet (unsure): So lange nimmt op nichts an dieser Tabelle an.
  setAside(id, ops) {
    const own = this.ownStructs.get(id) || [], failed = own.filter((e) => ops.includes(e.op)), sent = this.sending.flat();
    this.moveBack(id, failed); // zuerst: Es zählt, was nach ihnen kam
    for (const o of ops) o[VOID] = true;
    const waiting = failed.filter((e) => sent.includes(e.op));
    if (waiting.length) this.unsure.set(id, [...(this.unsure.get(id) || []), ...waiting]);
    if (waiting.length === ops.length) return;
    this.keepOlder((o) => !o[VOID]);
    this.extra = this.extra.filter((o) => !o[VOID]);
    this.emit('blocked', 'tableChanged');
  }

  // Lässt sich die Tabelle gerade nicht ändern?
  refuses(id) {
    if (!this.unsure.has(id)) return false;
    this.emit('blocked', 'tableChanged');
    return true;
  }

  // Der Server hat über solche entschieden. Ausgeführt: Für alles hier ist es, als hätte jemand anderes umgebaut.
  decided(part, seq, done) {
    const settled = [];
    for (const [id, list] of this.unsure) {
      const mine = list.filter((e) => part.includes(e.op)), rest = list.filter((e) => !mine.includes(e));
      if (!mine.length) continue;
      if (rest.length) this.unsure.set(id, rest);
      else this.unsure.delete(id);
      settled.push(id);
      for (const e of mine.filter((x) => done(x.op))) {
        delete e.op[VOID];
        this.emit('struct', { op: { id, ...globalThis.TableOps.asOne({ ...e.s, tags: undefined }) }, seq });
      }
    }
    return settled;
  }

  // Alles Offene an dieser Tabelle rechnet schon mit dem, was bis seq geschah, auch damit, dass aus einem eigenen Umbau nichts wurde
  knows(id, seq) {
    for (const o of this.openOps(id)) if (o.sb !== undefined) o.sb = Math.max(o.sb, seq);
  }

  setStructs(id, list) {
    if (list.length) this.ownStructs.set(id, list);
    else this.ownStructs.delete(id);
  }

  /**
   * Einen Umbau an den eigenen, noch offenen Änderungen der Tabelle vorbeiführen: Danach zählen sie alle von dem Stand mit ihm aus. done: eigene, die er schon
   * voraussetzt. after: nur an dem vorbei, was nach diesem eigenen Umbau kam. Liefert den Umbau, wie er hier gilt.
   */
  passOwn(id, s, seq, done = [], after = null) {
    const Table = globalThis.TableOps, own = this.ownStructs.get(id) || [], open = this.openOps(id);
    // Nie zurück: Überholt der Live-Stream die Antwort auf ein abgelehntes Paket, ist schon Späteres bekannt
    const since = (op) => (seq === undefined ? {} : { sb: Math.max(op.sb ?? 0, seq) });
    const step = (e) => {
      // Was andere davon schon gelöscht haben, steht bald nicht mehr im eigenen Umbau. Der Server muss es wissen, falls die Zeilen zurückkommen.
      const met = Table.met(e.s, s);
      if (met.length) e.op.met = [...(e.op.met || []), ...met];
      [s, e.s] = Table.cross(s, e.s);
      Object.assign(e.op, Table.asOne(e.s), since(e.op));
    };
    // Bestätigte stehen in keinem Paket mehr, sie kommen vor allem Offenen
    let from = after ? own.indexOf(after) + 1 : 0;
    for (; from < own.length && !open.includes(own[from].op); from++) step(own[from]);
    const start = Math.max(after ? open.indexOf(after.op) : -1, ...done.map((e) => open.indexOf(e.op)));
    for (const o of open.slice(start + 1)) {
      const e = o.op === 'tstruct' && own.find((x) => x.op === o);
      if (e) step(e);
      else if (o.op === 'tpatch') Object.assign(o, Table.relocatePatch(o, Table.structs(s)), since(o));
    }
    return Table.structs(s);
  }

  /** Aus eigenen Umbauten wurde nichts: Alles, was danach kam, und die offenen Eingaben zählen wieder ohne sie. Liefert, was dafür umzuziehen ist.
   *  Den ältesten zuerst, wie unknownTo auf dem Server: Bei Umordnungen käme in anderer Folge etwas anderes heraus. */
  undoStructs(id, failed, seq) {
    const out = [];
    for (const e of failed) {
      if (!this.ownStructs.get(id)?.includes(e)) continue;
      for (const s of globalThis.TableOps.inverse(e.s)) out.push(...this.passOwn(id, s, seq, [], e));
      this.setStructs(id, this.ownStructs.get(id).filter((x) => x !== e));
    }
    return out;
  }

  /** Begrüßung nach einer Unterbrechung: was an den Tabellen inzwischen umgebaut wurde. Vor rebase und solange der alte Stand noch gilt. */
  catchUp({ structs = [], structFrom = 0, took = [], board }) {
    const late = new Map(); // Tabelle -> ab wann Umbauten hier noch fehlen, siehe replay
    for (const part of this.sending) {
      const key = this.sent.get(part)?.packet, hit = key && took.find((x) => x === key || x.part === key);
      if (!hit) continue;
      for (const o of this.arrived(part, hit.tables)) {
        const id = (o.op === 'upsert' || o.op === 'delete') && idOf(o);
        if (!this.skipped.has(id)) continue;
        late.set(id, this.skipped.get(id)[0].seq - 1);
        this.structSeen.delete(id);
        this.skipped.delete(id);
      }
    }
    if (!this.lastSeq) return;
    const known = new Map(structs.map((x) => [x.id, x])), pending = [...this.pendingOps(), ...[...this.texts.map.values()].filter((s) => s.target.cell).map((s) => s.target)];
    for (const id of new Set([...known.keys(), ...pending.filter((o) => o.cell || o.sb !== undefined).map((o) => o.id)])) {
      const { list, from: reach } = known.get(id) || { list: [], from: structFrom };
      const from = late.get(id) ?? Math.max(this.lastSeq, this.structSeen.get(id) || 0);
      let stands = false; // Verglichen mit dem Stand von jetzt: Umbauten seit dem Neustart stecken schon darin, auch wenn sie sich aufheben
      if (from < reach || !board?.elements[id]) {
        // Inzwischen gelöscht: Kommt sie wieder, dann vielleicht in einem anderen Stand.
        // Was seitdem geschah, weiß auch der Server nicht mehr, etwa nach einem Neustart. Steht noch alles, wo es war, gilt das Offene weiter.
        if (!this.unmoved(id, board?.elements[id])) {
          this.emit('struct', { op: { id, whole: true }, seq: this.streamSeq });
          continue;
        }
        this.knows(id, this.streamSeq);
        stands = true;
      }
      for (const { seq, own, done, ...st } of list) {
        if (own === undefined) {
          if (!stands && seq > Math.max(from, reach)) this.emit('struct', { op: { id, ...st }, seq });
          continue;
        }
        const e = own && (this.ownStructs.get(id) || []).find((x) => x.seq === undefined && x.op.opId === own);
        if (e && done) e.seq = seq;
        else if (e) this.moveBack(id, [e], seq); // gleich hier: Was in der Liste danach kommt, zählt schon ohne ihn
      }
      if (this.unsure.has(id)) this.knows(id, this.streamSeq);
    }
  }

  // Hat der Server die Tabelle noch so, wie sie hier zuletzt bekannt war? In selbst geänderten Zellen darf auch schon das Eigene stehen.
  unmoved(id, now) {
    const was = this.merge.view(id, [])?.el || this.shown?.(id), open = this.openOps(id).filter((o) => o.sb !== undefined);
    if (was?.type !== 'table' || now?.type !== 'table' || was.rows !== now.rows || was.cols !== now.cols) return false;
    const own = new Map(), allow = (r, c, v) => own.set(`${r},${c}`, [...(own.get(`${r},${c}`) || []), String(v ?? '')]);
    // Nach einem eigenen Umbau zählen die Nummern schon mit ihm
    if (open.every((o) => o.op === 'tpatch')) {
      for (const o of open) for (const [r, c, v] of o.cells || []) allow(r, c, v);
      for (const s of this.texts.of(id).filter((x) => x.target.cell)) for (const v of [s.server, s.flying ? globalThis.TextOps.apply(s.server, s.flying.ops) : s.server, s.value]) allow(...s.target.cell, v);
    }
    const text = (t, r, c) => String(t.cells?.[r]?.[c] ?? '');
    for (let r = 0; r < now.rows; r++) for (let c = 0; c < now.cols; c++) if (text(was, r, c) !== text(now, r, c) && !own.get(`${r},${c}`)?.includes(text(now, r, c))) return false;
    return true;
  }

  moveBack(id, failed, seq) {
    const structs = failed.length ? this.undoStructs(id, failed, seq) : [];
    if (failed.length) this.emit('structBack', { id, structs, opIds: failed.map((e) => e.op.opId) });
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
    this.ownStructs.clear();
    this.structSeen.clear();
    // Ob ein eigener ganzer Stand früher ankam, zeigt vielleicht erst die Wiederholung
    for (const id of [...this.skipped.keys()]) if (!this.openOps(id).some((o) => o.op === 'upsert' || o.op === 'delete')) this.skipped.delete(id);
    this.unsure.clear();
    for (const op of [...this.sending.flat(), ...this.unsent()]) if (tracked(op)) this.merge.rebase(idOf(op), current(idOf(op)), seq);
    for (const op of this.pendingOps()) if (op.op === 'tstruct') this.keepStruct(op);
  }

  // Kommentare löscht der Server über eine eigene Operation, die nicht an den Absender zurückkommt
  forget(id) {
    this.merge.forget(id);
  }

  // Das Element gibt es auf dem Server nicht mehr, die eigene Arbeit daran soll nicht verloren gehen
  promote(id, el) {
    this.before(id);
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
    if (this.viewOnly && !(this.notes && ['ttext', 'tsync', 'reveal'].includes(o.op)) && !['vote', 'voteDone', 'estimate', 'pollVote', 'romanVote', 'react', 'sticker', 'flip', 'scaleVote', 'moderation', 'presentation', 'breakout', 'incognito'].includes(o.op) && !(o.op === 'comment' && this.canComment)) return;
    if (o.op === 'vote') delete o.userId;
    if (o.op === 'tsync' && this.asking.has(o.id)) return; // fragt sonst alle paar Sekunden nach
    if (tracked(o) && o.prev !== undefined) {
      this.merge.touch(o.id, o.prev);
      if (o.prev?.type === 'table') o[WORK] = globalThis.TableOps.work(o.prev, o);
      delete o.prev;
    }
    if ((o.op === 'tpatch' || o.op === 'tstruct') && this.refuses(o.id)) {
      return void this.emit('apply', [this.resolved(o.id)].filter(Boolean));
    }
    // Kennung des Beitrags: Kommt er zweimal an, entsteht trotzdem nur einer
    if (o.op === 'comment' && o.action === 'add' && !o.key) o.key = uid();
    if (o.op === 'tstruct') this.keepStruct(o);
    this.extra.push(stamped(o));
    this.schedule();
  }

  schedule() {
    if (!this.flushTimer) this.flushTimer = setTimeout(() => this.flush(), 40);
    this.emitState();
  }

  // Ein Paket ohne klare Antwort geht vor, und während des Verbindens geht nichts hinaus
  get stalled() {
    return this.greeting || this.sending.some((p) => this.sent.get(p)?.failed);
  }

  flush() {
    this.flushTimer = null;
    if (this.paused || this.held || this.stalled) return this.inflight;
    // Ein Paket nach dem anderen, und das nächste entsteht erst, wenn alle beantwortet sind: Bis dahin fasst die Schlange die Änderungen je Element
    // zusammen. Beim Ziehen vieler Elemente stauten sich sonst über langsame Leitungen Zwischenstände, die niemand mehr braucht.
    if (this.sending.length) {
      this.due = true;
      // Wer auf flush wartet, wartet auch auf das Folgende: Es hängt an der Kette, sobald die laufenden Pakete beantwortet sind (settleTail). Bleibt etwas
      // ohne Antwort, endet das Warten.
      return this.inflight.then(() => this.inflight);
    }
    this.due = false;
    const ops = this.take();
    if (!ops.length) return this.inflight;
    for (const part of packets(ops)) {
      this.sending.push(this.numbered(part));
      // Reihenfolge der Pakete sicherstellen
      this.inflight = this.inflight.then(() => {
        if (!this.sending.includes(part) || this.started.has(part)) return undefined; // zurückgestellt oder beim Verlassen schon gesendet
        return this.stalled ? this.holdBack(part) : this.post(part);
      });
    }
    return this.inflight;
  }

  // Pakete ohne klare Antwort noch einmal, unverändert und der Reihe nach
  retry() {
    clearTimeout(this.retryTimer);
    if (!this.sending.some((p) => this.sent.get(p)?.failed)) return;
    this.inflight = this.inflight.then(async () => {
      for (const part of this.sending.filter((p) => this.sent.get(p)?.failed)) {
        if (this.paused || this.held || this.greeting) return;
        // Beim Verlassen Gesendetes ist noch unterwegs, die Person aber geblieben: erst dessen Antwort abwarten
        if (this.sending.some((p) => this.started.has(p) && !this.sent.get(p)?.failed)) return void (this.retryTimer = setTimeout(() => this.retry(), 1500));
        if (!this.sending.includes(part) || !this.sent.get(part)?.failed) continue;
        await this.post(part);
        if (this.sending.includes(part)) return;
      }
      this.schedule();
    });
  }

  take() {
    const all = this.unsent(), stays = (o) => this.stays(o);
    this.keepOlder(stays);
    for (const [id, o] of this.queue) if (!stays(o)) this.queue.delete(id);
    this.extra = this.extra.filter(stays);
    return all.filter((o) => !stays(o));
  }

  // room: Bytes, die beim Verlassen der Seite noch Platz haben
  post(ops, room = KEEPALIVE / 2) {
    // Während des Wartens in der Kette kann das Paket durch angenommene neuere Änderungen leer geworden sein
    if (!ops.length) {
      this.sending = this.sending.filter((x) => x !== ops);
      this.settleTail();
      this.emitState();
      return Promise.resolve();
    }
    let m = this.sent.get(ops);
    if ((this.paused || this.held) && !m) {
      this.holdBack(ops);
      return Promise.resolve();
    }
    if (!m) this.sent.set(ops, m = { packet: uid(), incognito: this.incognito || this.incognitoTail, since: Date.now(), tries: 0 });
    m.failed = false;
    this.started.add(ops);
    const body = JSON.stringify({ clientId: this.clientId, packet: m.packet, ops, ...(m.took ? { done: true } : {}), ...(m.incognito ? { incognito: true } : {}) });
    const size = bytes(body);
    m.kept = size < room ? size : 0;
    if (!this.sending.includes(ops)) this.sending.push(ops);
    const abort = new AbortController(), limit = setTimeout(() => abort.abort(), POST_MS + body.length / SLOWEST);
    let settled = false; // Antwort verarbeitet: Ab hier dürfen die Operationen nicht mehr erneut gesendet werden
    return fetch(`/api/boards/${this.boardId}/ops`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Vibeboard': '1', 'X-Vibeboard-User': String(this.user.id) },
      body,
      signal: abort.signal,
      keepalive: !!m.kept,
    })
      .then(async (r) => {
        noteIdle(r);
        const res = await r.json().catch(() => ({}));
        if (!this.sending.includes(ops)) return; // schon erledigt, etwa beim Verlassen der Seite doppelt gesendet
        if (r.status === 409 && res.code === 'other_user') this.emit('otherUser');
        // Nur ein Teil geht nicht mehr ohne Namen: zurückstellen, den Rest gleich noch einmal senden
        if (r.status === 409 && res.code === 'incognito_over' && Array.isArray(res.ids) && res.ids.length) {
          for (const id of res.ids) this.asking.add(id);
          throw Object.assign(new Error('retry'), { split: true });
        }
        if (r.status === 409 && res.code === 'incognito_over') {
          const ask = !this.held;
          this.held = true;
          if (ask) this.emit('incognitoOver');
          throw Object.assign(new Error('retry'), { split: true });
        }
        // Hier gilt die Verbindung noch, beim Server nicht mehr: neu verbinden, danach geht das Paket gleich noch einmal hinaus
        if (r.status === 409 && res.code === 'not_connected' && this.connected && !this.greeting) setTimeout(() => !this.stopped && !this.greeting && this.renew(), m.tries ? 1500 : 0);
        // 409: Verbindung (noch) nicht registriert – nach dem Wiederverbinden erneut senden. 401 und 429 ebenso: Abgelaufene
        // Sitzung und Drosselung sagen nichts über die Änderung, die eigene Arbeit bleibt erhalten. Eine 200 ohne unsere
        // Antwort stammt von einem Proxy: Der Server hat nichts übernommen.
        // 408: Der Körper kam zu langsam an.
        if ([401, 408, 409, 429].includes(r.status) || r.status >= 500 || (r.ok && res.ok !== true)) {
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
        const failed = new Map(); // Tabelle -> Umbauten, aus denen nichts wurde
        const fresh = (o) => !m.took?.(o); // gilt nicht schon seit took
        const clear = this.decided(ops, res.seq, (o) => r.ok && !refused.has(o.id) && !res.undone?.includes(o.opId));
        for (const o of ops) {
          if (o.op !== 'tstruct') continue;
          const e = (this.ownStructs.get(o.id) || []).find((x) => x.op === o);
          if (!e) continue;
          if (!r.ok || refused.has(o.id) || res.undone?.includes(o.opId)) failed.set(o.id, [...(failed.get(o.id) || []), e]);
          else e.seq = res.seq;
        }
        if (r.ok) {
          const taken = ops.filter((o) => !tracked(o) || !refused.has(idOf(o)));
          this.merge.acked(taken.filter((o) => fresh(o) && !o[VOID]), res.seq);
          this.noteTables(taken.filter(fresh), res.seq);
          // Auch aus Paketen mit unklarem Ausgang: Kamen sie nicht an, brächten sie sonst Älteres zurück
          const waiting = [...this.sending.filter((part) => !this.started.has(part) || this.sent.get(part)?.failed), ...this.older];
          taken.forEach((o) => supersede(this.queue, o));
          supersedeParts(waiting, taken);
          for (const part of waiting) {
            const w = this.sent.get(part);
            this.indexes.delete(part);
            if (w?.rest) w.rest = part.filter((o) => !w.took(o));
          }
          this.older = this.older.filter((part) => part.length);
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
          if (op.op !== 'upsert' || op.el.type !== 'table') continue;
          for (const { seq, ...st } of op.missed || []) if (seq > this.streamSeq || (st.whole && seq === res.seq)) this.emit('struct', { op: { id: op.el.id, ...st }, seq });
          this.moveBack(op.el.id, failed.get(op.el.id) || [], res.seq);
          failed.delete(op.el.id);
          this.structSeen.set(op.el.id, res.seq);
        }
        for (const [id, list] of failed) {
          // Abgelehnt, ohne dass der Server den gültigen Stand nennt: Dort gibt es die Tabelle gerade nicht. Kommt sie wieder, dann vielleicht anders.
          if (res.undone && !res.renew) this.emit('struct', { op: { id, whole: true }, seq: res.seq });
          else this.moveBack(id, list, res.undone ? res.seq : undefined);
        }
        for (const id of clear) this.knows(id, res.seq);
        if (r.ok) this.replay(ops.filter(fresh), res.seq);
        if (res.marks && res.marks.length) this.emit('marks', res.marks);
        // Zurückgenommenes auch dann anzeigen, wenn es einen Abgleich-Eintrag hat (z. B. mitgewanderte Kommentare)
        const ids = new Set([...ops.filter(tracked).map(idOf), ...direct.map(idOf), ...(res.revert || []).map(idOf)]);
        const shown = [...ids].map((id) => this.resolved(id)).filter(Boolean);
        this.emit('apply', [...direct.filter((o) => !this.merge.has(idOf(o))), ...shown]);
        this.merge.sweep((id) => this.openOps(id).length > 0);
        if (res.rejected && res.rejected.length) this.emit('rejected', res.rejected);
        // Von der Moderation abgelehnte Sitzungsänderungen (Timer, Abstimmung …): gültigen Zustand übernehmen
        if (res.session && res.session.length) this.emit('ops', { ops: res.session });
        if (res.again) this.redoLater(ops.filter((o) => o.op === 'comment' && res.again.includes(o.key)));
        else if (ops.some((o) => o.op === 'comment')) this.redoPause = 0;
        if (res.heldComments) this.later.push(...ops.filter((o) => o.op === 'comment' && res.heldComments.includes(o.id)));
        for (const why of new Set([...(res.reasons || []), res.blocked || res.refused])) if (why) this.emit('blocked', why);
        if (res.error) this.emit('error', res.error);
        // Endgültig abgelehnte Beiträge, bei einem ganz abgelehnten Paket alle darin: Was jemand geschrieben hat, geht zurück ins Eingabefeld
        const refusedComments = ops.filter((o) => o.op === 'comment' && o.action === 'add' && (!r.ok || res.refusedComments?.includes(o.key)));
        if (refusedComments.length) this.emit('commentsRefused', { ops: refusedComments, error: res.error });
        this.retrying = false;
        if (r.ok) this.noteSave(res.save, { own: true });
        // Schon beim ersten Mal ausgeführt, und die verlorene Antwort trug mehr als eine Bestätigung: den gültigen Stand holen
        if (res.renew) this.renew();
      })
      .catch((err) => {
        if (settled) return console.error(err);
        if (!this.sending.includes(ops)) return;
        // Nichts davon ausgeführt: wieder einreihen
        if (err.split) {
          this.holdBack(ops);
          // Was noch nicht unterwegs war, kommt ebenso zurück: Sonst ginge es vor den Teilen hinaus
          for (const part of this.sending.filter((x) => !this.started.has(x))) this.holdBack(part);
          return this.schedule();
        }
        // Ausgang unklar: Vielleicht kam es an und nur die Antwort nicht. Das Paket bleibt, wie es ist, damit der Server es wiedererkennt. Was noch
        // nicht unterwegs war, kommt zurück in die Schlange und geht erst danach hinaus.
        m.failed = true;
        ops.forEach(markRetried);
        for (const part of this.sending.filter((x) => !this.started.has(x))) this.holdBack(part);
        this.retrying = true;
        // Abgelaufene Sitzung und Drosselung lösen sich nicht in Sekunden. Sonst wachsende Pausen, damit ein Server, der gerade nicht kann, nicht
        // von allen zugleich bestürmt wird. Eine neue Begrüßung versucht es sofort.
        const pause = err.slow ? 15000 : Math.min(RECONNECT_MAX, 1500 * 2 ** m.tries++) * (0.8 + Math.random() * 0.4);
        clearTimeout(this.retryTimer);
        this.retryTimer = setTimeout(() => this.retry(), pause);
      })
      .finally(() => {
        clearTimeout(limit);
        if (settled) this.sending = this.sending.filter((x) => x !== ops);
        this.settleTail();
        this.emitState();
      });
  }

  // Der Rest des Pakets ist übernommen, nur diese Kommentare nicht: gleich noch einmal, mit wachsender Pause
  redoLater(ops) {
    if (!ops.length) return;
    this.redo.push(...ops);
    this.redoPause = Math.min(RECONNECT_MAX, (this.redoPause || 1000) * 2);
    setTimeout(() => {
      this.extra.push(...this.redo.splice(0));
      this.schedule();
    }, this.redoPause);
  }

  // Nicht angekommen: wieder einreihen, an der alten Stelle vor allem Neueren
  holdBack(ops) {
    ops.forEach(markRetried);
    this.older.push(ops);
    this.older.sort((a, b) => a.nr - b.nr);
    this.sending = this.sending.filter((x) => x !== ops);
  }

  // Beim Verlassen der Seite: alles sofort senden, ohne auf laufende Pakete zu warten, auch was in der Kette noch an der Reihe wäre
  flushNow() {
    if (this.paused || this.held) return;
    clearTimeout(this.flushTimer);
    this.flushTimer = null;
    this.extra.push(...this.redo.splice(0));
    let room = KEEPALIVE - this.sending.reduce((n, p) => n + (this.started.has(p) && !this.sent.get(p)?.failed ? this.sent.get(p)?.kept || 0 : 0), 0);
    const send = (part) => {
      this.post(part, room);
      room -= this.sent.get(part)?.kept || 0;
    };
    this.sending.filter((p) => !this.started.has(p) || this.sent.get(p)?.failed).forEach(send);
    // Erst jetzt steht fest, wie viel Platz das Übrige noch hat
    leaving(this.take(), room).map((part) => this.numbered(part)).forEach(send);
  }

  // Noch nicht bestätigte eigene Änderungen (für den Abgleich nach einem Wiederverbinden)
  pendingOps() {
    return [...this.open.flat(), ...this.unsent()].filter((o) => tracked(o) && !o[VOID]);
  }

  signal(kind, data) {
    if (this.paused || this.incognito || this.quiet) return;
    fetch(`/api/boards/${this.boardId}/signal`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Vibeboard': '1', 'X-Vibeboard-User': String(this.user.id) },
      body: JSON.stringify({ clientId: this.clientId, kind, data }),
    }).then(noteIdle).catch(() => {});
  }

  // Was zusammen über der keepalive-Grenze der Browser liegt, übersteht das Verlassen der Seite nicht
  hasLargePacket() {
    let sum = 0;
    for (const o of [...this.sending.flat(), ...this.unsent()]) if ((sum += bytes(JSON.stringify(o))) >= KEEPALIVE) return true;
    return false;
  }

  /** Wartet ein Paket schon auffällig lange auf seine Antwort? */
  get overdue() {
    return this.sending.some((p) => Date.now() - (this.sent.get(p)?.since ?? Date.now()) > OVERDUE_MS);
  }

  get pending() {
    return this.unsentCount + this.redo.length > 0 || this.texts.busy;
  }

  // Noch nicht in der Datenbank angekommene eigene Änderungen (Warnung beim Verlassen der Seite)
  get unsaved() {
    return this.unsentCount + this.sending.length + this.later.length + this.redo.length > 0 || this.texts.busy || this.save.ackSeq > this.save.savedSeq;
  }
}
