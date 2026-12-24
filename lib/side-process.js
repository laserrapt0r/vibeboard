'use strict';
// Rechnet mit fremden Daten in einem eigenen Prozess. Ein Thread genügt dafür nicht: Reicht der Speicher mitten in JSON.parse nicht, beendet V8 den
// ganzen Prozess samt Server, die Speichergrenze eines Threads schützt davor nicht. Der Prozess erbt weder Umgebung (Kennwörter, Schlüssel) noch
// offene Verbindungen, hat eine eigene Speichergrenze und endet spätestens nach ms.
const { spawn } = require('child_process');
const fs = require('fs');
const v8 = require('v8');

const MAX_STDERR = 2000;

// Startet den Prozess. feed(p) gibt die Eingabe, sink { take(Stück), done() } sammelt die Ausgabe und liefert daraus das Ergebnis oder wirft
function start(file, { memoryMb, ms, maxOutput }, feed, sink) {
  return new Promise((resolve) => {
    const p = spawn(process.execPath, [`--max-old-space-size=${memoryMb}`, '--max-semi-space-size=8', file], { env: {}, cwd: __dirname, stdio: ['pipe', 'pipe', 'pipe'] });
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

/** Gegenstück zu runBytes: work(about, data) liefert { value, data } */
async function answerBytes(work) {
  expendable();
  const input = collector(Infinity);
  for await (const d of process.stdin) input.take(d);
  const { value: about, data: bytes } = input.done(), { value, data } = work(about, bytes);
  process.stdout.write(frame(value, data ? data.length : 0));
  process.stdout.write(data || Buffer.alloc(0), () => process.exit(0));
}

module.exports = { run, runBytes, answer, answerBytes };
