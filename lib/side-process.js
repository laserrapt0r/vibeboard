'use strict';
// Rechnet mit fremden Daten in einem eigenen Prozess. Ein Thread genügt dafür nicht: Reicht der Speicher mitten in JSON.parse nicht, beendet V8 den
// ganzen Prozess samt Server, die Speichergrenze eines Threads schützt davor nicht. Der Prozess erbt weder Umgebung (Kennwörter, Schlüssel) noch
// offene Verbindungen, hat eine eigene Speichergrenze und endet spätestens nach ms.
const { spawn } = require('child_process');
const fs = require('fs');
const v8 = require('v8');

const MAX_STDERR = 2000;

const launch = (file, memoryMb) => spawn(process.execPath, [`--max-old-space-size=${memoryMb}`, '--max-semi-space-size=8', file], { env: {}, cwd: __dirname, stdio: ['pipe', 'pipe', 'pipe'] });

// Startet den Prozess. feed(p) gibt die Eingabe, sink { take(Stück), done() } sammelt die Ausgabe und liefert daraus das Ergebnis oder wirft
function start(file, { memoryMb, ms, maxOutput }, feed, sink) {
  return new Promise((resolve) => {
    const p = launch(file, memoryMb);
    let stopped = null, size = 0, stderr = '', timer = null;
    // Zuerst: Fehlen freie Dateinummern, gibt es weder Prozess noch Leitungen, und ein Fehler ohne Zuhörer beendete den Server
    p.on('error', (err) => {
      clearTimeout(timer);
      resolve({ stopped: 'died', code: err.code, signal: null, stderr });
    });
    if (!p.stdin || !p.stdout || !p.stderr) return;
    const stop = (why) => {
      stopped = stopped || why;
      sink.drop();
      p.kill('SIGKILL');
    };
    timer = setTimeout(stop, ms, 'time');
    p.stdout.on('data', (d) => {
      size += d.length;
      if (stopped) return;
      if (size > maxOutput) return stop('size');
      try {
        sink.take(d);
      } catch {
        stop('died');
      }
    });
    p.stderr.on('data', (d) => {
      if (stderr.length < MAX_STDERR) stderr += d.toString('utf8').slice(0, MAX_STDERR - stderr.length);
    });
    for (const s of [p.stdin, p.stdout, p.stderr]) s.on('error', () => {}); // endet er vorzeitig, meldet das close
    p.on('close', (code, signal) => {
      clearTimeout(timer);
      if (stopped || code !== 0) return resolve({ stopped: stopped || 'died', code, signal, stderr });
      try {
        return resolve(sink.done());
      } catch {
        return resolve({ stopped: 'died', code, signal, stderr });
      }
    });
    feed(p, stop);
  });
}

/** Liefert { value } oder { stopped: 'time' | 'size' | 'died', code, signal, stderr }; wirft nie wegen der Daten */
function run(file, input, limits) {
  let parts = [];
  return start(file, limits, (p) => p.stdin.end(v8.serialize(input)), {
    take: (d) => parts.push(d),
    drop: () => (parts = []),
    done: () => ({ value: v8.deserialize(Buffer.concat(parts)) }),
  });
}

/**
 * Prozesse, die bleiben: für viele kleine Aufträge kurz nacheinander, bei denen der Start länger dauerte als die Arbeit. run(input) liefert dasselbe wie run
 * oben, jeder Prozess hat dabei immer nur einen Auftrag. Bei Zeitüberschreitung, zu großer Ausgabe und Absturz endet er, und nur dieser Auftrag scheitert.
 * Ersetzt wird er außerdem nach uses Aufträgen und wenn ein Auftrag etwas hinterließ (answerMany); ohne Arbeit endet er nach idleMs. Wie viele zugleich
 * laufen, begrenzt der Aufrufer. Aufbau in beide Richtungen: vier Bytes Länge, ein Byte (Antwort: 1 = bleibt), Inhalt.
 */
const HEAD = 5;
function pack(value, flag = 0) {
  const body = v8.serialize(value), head = Buffer.alloc(HEAD);
  head.writeUInt32BE(body.length);
  head[4] = flag;
  return Buffer.concat([head, body]);
}
function lasting(file, { memoryMb, ms, maxOutput, uses = 500, idleMs = 60000 }) {
  const idle = [], all = new Set();
  let closed = false;
  // Beendet den Prozess und meldet es dem Auftrag, falls einer läuft
  function drop(w, why, code = null, signal = null) {
    if (!all.delete(w)) return;
    if (idle.includes(w)) idle.splice(idle.indexOf(w), 1);
    clearTimeout(w.timer);
    w.p.kill('SIGKILL');
    const { done } = w;
    w.done = null;
    done?.({ stopped: why, code, signal, stderr: w.stderr });
  }
  // Ein wartender Prozess hält den Server nicht am Leben
  const hold = (w, on) => [w.p, w.p.stdin, w.p.stdout, w.p.stderr].forEach((x) => (on ? x?.ref?.() : x?.unref?.()));
  function finish(w) {
    const out = Buffer.concat(w.parts), need = HEAD + out.readUInt32BE(0);
    let value;
    try {
      if (out.length !== need) throw new Error('Länge');
      value = v8.deserialize(out.subarray(HEAD));
    } catch {
      return drop(w, 'died');
    }
    clearTimeout(w.timer);
    const { done } = w;
    w.done = null;
    w.parts = [];
    if (closed || !out[4] || ++w.used >= uses) drop(w);
    else {
      idle.push(w);
      hold(w, false);
      w.timer = setTimeout(drop, idleMs, w);
      w.timer.unref();
    }
    return done({ value });
  }
  function open() {
    const w = { p: launch(file, memoryMb), used: 0, parts: [], size: 0, stderr: '', timer: null, done: null };
    all.add(w);
    w.p.on('error', (err) => drop(w, 'died', err.code));
    w.p.on('close', (code, signal) => drop(w, 'died', code, signal));
    if (!w.p.stdin || !w.p.stdout || !w.p.stderr) return w; // error folgt
    for (const s of [w.p.stdin, w.p.stdout, w.p.stderr]) s.on('error', () => {});
    w.p.stderr.on('data', (d) => (w.stderr = (w.stderr + d.toString('utf8')).slice(0, MAX_STDERR)));
    w.p.stdout.on('data', (d) => {
      if (!w.done) return drop(w, 'died'); // ungefragt
      w.parts.push(d);
      w.size += d.length;
      if (w.size > maxOutput + HEAD) return drop(w, 'size');
      if (w.size < HEAD) return undefined;
      if (w.parts[0].length < HEAD) w.parts = [Buffer.concat(w.parts)];
      return w.size >= HEAD + w.parts[0].readUInt32BE(0) ? finish(w) : undefined;
    });
    return w;
  }
  const once = (w, input) => new Promise((resolve) => {
    Object.assign(w, { done: resolve, parts: [], size: 0 });
    clearTimeout(w.timer);
    hold(w, true);
    w.timer = setTimeout(drop, ms, w, 'time');
    w.p.stdin?.write(pack(input));
  });
  return {
    async run(input) {
      if (closed) return { stopped: 'died', code: null, signal: null, stderr: '' };
      const w = idle.pop() || open(), used = w.used > 0, r = await once(w, input);
      // Einen wartenden Prozess kann der Server aus Speichernot schon beendet haben. Dann entscheidet ein frischer, einmal
      return r.stopped === 'died' && used && !closed ? once(open(), input) : r;
    },
    /** Beendet alle sofort, auch arbeitende */
    stop() {
      closed = true;
      for (const w of [...all]) drop(w, 'died');
    },
    /** Zahl der Prozesse */
    get size() {
      return all.size;
    },
  };
}

/* Große Inhalte: Angaben und Bytes getrennt, beide Seiten schreiben sie sofort an die endgültige Stelle. So liegt jede Datei je Prozess nur einmal im
   Speicher. Aufbau: vier Bytes Länge der Angaben, sechs Bytes Länge der Daten, Angaben, Daten. */
const MAX_ABOUT = 1024 * 1024;
const frame = (about, bytes) => {
  const v = v8.serialize(about), head = Buffer.alloc(10);
  head.writeUInt32BE(v.length);
  head.writeUIntBE(bytes, 4, 6);
  return Buffer.concat([head, v]);
};
function collector(maxBytes) {
  let front = Buffer.alloc(0), about = null, data = null, at = 0;
  return {
    take(d) {
      if (!data) {
        front = Buffer.concat([front, d]);
        if (front.length < 10) return;
        const n = front.readUInt32BE(0), bytes = front.readUIntBE(4, 6);
        if (n > MAX_ABOUT || bytes > maxBytes) throw new Error('Länge');
        if (front.length < 10 + n) return;
        about = v8.deserialize(front.subarray(10, 10 + n));
        data = Buffer.alloc(bytes);
        d = front.subarray(10 + n);
        front = null;
      }
      if (at + d.length > data.length) throw new Error('Länge');
      at += d.copy(data, at);
    },
    drop: () => (front = data = null),
    done() {
      if (!data || at !== data.length) throw new Error('unvollständig');
      return { value: about, data };
    },
  };
}

/**
 * Wie run, dazu Bytes hin und zurück: input.about und input.size Bytes aus input.chunks (Puffer, auch nachgeladen). Liefert { value, data } oder { stopped … }.
 * Wirft nur, was chunks wirft; der Prozess ist dann beendet.
 */
async function runBytes(file, { about, size, chunks }, limits) {
  let failed = null;
  const result = await start(file, { ...limits, maxOutput: limits.maxOutput + MAX_ABOUT }, async (p, stop) => {
    const gone = new Promise((done) => p.stdin.on('close', done));
    const write = async (d) => p.stdin.write(d) || (await Promise.race([new Promise((done) => p.stdin.once('drain', done)), gone]));
    try {
      await write(frame(about, size));
      for await (const d of chunks) {
        // In Stücken: Sonst liegt alles auf einmal in der Leitung
        for (let i = 0; i < d.length && !p.stdin.destroyed; i += 1 << 20) await write(d.subarray(i, i + (1 << 20)));
        if (p.stdin.destroyed) return;
      }
      p.stdin.end();
    } catch (e) {
      failed = e;
      stop('died');
    }
  }, collector(limits.maxOutput));
  if (failed) throw failed;
  return result;
}

// Wird der Speicher des Containers knapp, soll es den eigenen Prozess treffen und nicht den Server
function expendable() {
  try {
    fs.writeFileSync('/proc/self/oom_score_adj', '1000');
  } catch { /* nur unter Linux */ }
}

/** Gegenstück im eigenen Prozess: eine Eingabe, eine Antwort, dann Schluss */
async function answer(work) {
  expendable();
  let parts = [];
  for await (const d of process.stdin) parts.push(d);
  let input = Buffer.concat(parts);
  parts = null;
  input = v8.deserialize(input);
  const out = v8.serialize(await work(input));
  input = null;
  process.stdout.write(out, () => process.exit(0));
}

// Was alle Aufträge eines Prozesses gemeinsam haben: die eingebauten Typen. Ändert ein Auftrag daran etwas, soll es den nächsten nie erreichen.
const COMMON = [...[Object, Function, Array, String, Number, Boolean, RegExp, Date, Map, Set, WeakMap, Promise, Error, Symbol, Uint8Array, Buffer].flatMap((c) => [c, c.prototype]), JSON, Math, Reflect];
// Von den globalen Namen nur die Liste: Ihre Werte anzusehen, lüde manche erst
const picture = () => [new Map(Reflect.ownKeys(globalThis).map((k) => [k, {}])), ...COMMON.map((o) => new Map(Reflect.ownKeys(o).map((k) => [k, Object.getOwnPropertyDescriptor(o, k)])))];
const alike = (a, b) => a.every((was, i) => was.size === b[i].size && [...was].every(([k, d]) => {
  const now = b[i].get(k);
  return now && Object.is(d.value, now.value) && d.get === now.get && d.set === now.set;
}));

/** Gegenstück zu lasting: beantwortet Aufträge nacheinander, bis die Leitung endet, also auch, wenn der Server verschwindet */
async function answerMany(work) {
  expendable();
  let before = null, parts = [], size = 0;
  for await (const d of process.stdin) {
    parts.push(d);
    size += d.length;
    if (size < HEAD) continue;
    if (parts[0].length < HEAD) parts = [Buffer.concat(parts)];
    if (size < HEAD + parts[0].readUInt32BE(0)) continue;
    const input = v8.deserialize(Buffer.concat(parts).subarray(HEAD));
    parts = [];
    size = 0;
    before ||= picture();
    const value = await work(input), clean = alike(before, picture());
    await new Promise((sent) => process.stdout.write(pack(value, clean ? 1 : 0), sent));
    if (!clean) break;
  }
  process.exit(0);
}

/** Gegenstück zu runBytes: work(about, data) liefert { value, data } */
async function answerBytes(work) {
  expendable();
  const input = collector(Infinity);
  for await (const d of process.stdin) input.take(d);
  const { value: about, data: bytes } = input.done(), { value, data } = work(about, bytes);
  process.stdout.write(frame(value, data ? data.length : 0));
  process.stdout.write(data || Buffer.alloc(0), () => process.exit(0));
}

module.exports = { run, runBytes, lasting, answer, answerBytes, answerMany };
