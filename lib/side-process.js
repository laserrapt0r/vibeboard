'use strict';
// Rechnet mit fremden Daten in einem eigenen Prozess. Ein Thread genügt dafür nicht: Reicht der Speicher mitten in JSON.parse nicht, beendet V8 den
// ganzen Prozess samt Server, die Speichergrenze eines Threads schützt davor nicht. Der Prozess erbt weder Umgebung (Kennwörter, Schlüssel) noch
// offene Verbindungen, hat eine eigene Speichergrenze und endet spätestens nach ms.
const { spawn } = require('child_process');
const fs = require('fs');
const v8 = require('v8');

const MAX_STDERR = 2000;

/** Liefert { value } oder { stopped: 'time' | 'size' | 'died', code, signal, stderr }; wirft nie wegen der Daten */
function run(file, input, { memoryMb, ms, maxOutput }) {
  return new Promise((resolve) => {
    const p = spawn(process.execPath, [`--max-old-space-size=${memoryMb}`, '--max-semi-space-size=8', file], { env: {}, cwd: __dirname, stdio: ['pipe', 'pipe', 'pipe'] });
    let stopped = null, size = 0, stderr = '', parts = [], timer = null;
    // Zuerst: Fehlen freie Dateinummern, gibt es weder Prozess noch Leitungen, und ein Fehler ohne Zuhörer beendete den Server
    p.on('error', (err) => {
      clearTimeout(timer);
      resolve({ stopped: 'died', code: err.code, signal: null, stderr });
    });
    if (!p.stdin || !p.stdout || !p.stderr) return;
    const stop = (why) => {
      stopped = stopped || why;
      parts = [];
      p.kill('SIGKILL');
    };
    timer = setTimeout(stop, ms, 'time');
    p.stdout.on('data', (d) => {
      size += d.length;
      if (stopped) return;
      if (size > maxOutput) stop('size');
      else parts.push(d);
    });
    p.stderr.on('data', (d) => {
      if (stderr.length < MAX_STDERR) stderr += d.toString('utf8').slice(0, MAX_STDERR - stderr.length);
    });
    for (const s of [p.stdin, p.stdout, p.stderr]) s.on('error', () => {}); // endet er vorzeitig, meldet das close
    p.on('close', (code, signal) => {
      clearTimeout(timer);
      if (stopped || code !== 0) return resolve({ stopped: stopped || 'died', code, signal, stderr });
      try {
        return resolve({ value: v8.deserialize(Buffer.concat(parts)) });
      } catch {
        return resolve({ stopped: 'died', code, signal, stderr });
      }
    });
    p.stdin.end(v8.serialize(input));
  });
}

/** Gegenstück im eigenen Prozess: eine Eingabe, eine Antwort, dann Schluss */
async function answer(work) {
  // Wird der Speicher des Containers knapp, soll es diesen Prozess treffen und nicht den Server
  try {
    fs.writeFileSync('/proc/self/oom_score_adj', '1000');
  } catch { /* nur unter Linux */ }
  let parts = [];
  for await (const d of process.stdin) parts.push(d);
  let input = Buffer.concat(parts);
  parts = null;
  input = v8.deserialize(input);
  const out = v8.serialize(work(input));
  input = null;
  process.stdout.write(out, () => process.exit(0));
}

module.exports = { run, answer };
