'use strict';
/* Vorgänge, die viele Boards anlegen oder lesen (Ordner duplizieren, Vorlagen für ganze Bereiche). Sie können länger dauern, als ein Proxy auf eine
   Antwort wartet. Darum laufen sie im Hintergrund: start und wait antworten nach höchstens WAIT_MS, notfalls mit { running, job }, und der Browser
   fragt nach. Geht die Antwort unterwegs verloren, findet ein neuer Versuch denselben Vorgang vor, statt alles noch einmal zu tun. Je Person gibt
   es einen Vorgang, sein Ergebnis bleibt KEEP_MS abrufbar. */
const crypto = require('crypto');
const { HttpError } = require('./http');

const WAIT_MS = 20000, KEEP_MS = 10 * 60000;
const jobs = new Map(); // Kennung der Person → { id, wish, work, over, told, done }

async function outcome(job) {
  let timer;
  const late = new Promise((resolve) => (timer = setTimeout(resolve, WAIT_MS, null)));
  try {
    const r = await Promise.race([job.work, late]);
    if (!r) return { running: true, job: job.id };
    if (r.error) throw r.error;
    return { ...r.value, job: job.id };
  } finally {
    clearTimeout(timer);
  }
}

/** wish: Kennung des Wunsches, an der ein neuer Versuch denselben Vorgang erkennt. work() liefert { copied, … }; copied > 0: Es ist etwas entstanden. */
async function start(user, wish, work, onDone = () => {}) {
  const key = String(user.id), old = jobs.get(key);
  // Derselbe Wunsch noch einmal, während er läuft oder bevor sein Ergebnis ankam
  if (old && old.wish === wish && (!old.over || (!old.told && old.done))) return outcome(old);
  if (old && !old.over) throw new HttpError(409, 'Für dich läuft gerade schon eine Kopie. Bitte warte, bis sie fertig ist.', 'copy_running');
  const job = { id: crypto.randomBytes(9).toString('base64url'), wish, over: false, told: false, done: false };
  jobs.set(key, job);
  job.work = work().then((value) => {
    job.done = value.copied > 0;
    if (job.done) onDone(value);
    return { value };
  }).catch((error) => ({ error })).finally(() => {
    job.over = true;
    setTimeout(() => jobs.get(key) === job && jobs.delete(key), KEEP_MS).unref();
  });
  return outcome(job);
}

async function wait(user, id) {
  const job = jobs.get(String(user.id));
  if (!job || job.id !== id) throw new HttpError(404, 'Diesen Kopiervorgang gibt es nicht mehr. Sieh nach, ob der Ordner schon kopiert ist.', 'copy_gone');
  return outcome(job);
}

// Die Antwort mit dem Ergebnis ist hinausgegangen: Ein weiterer Aufruf ist ein neuer Wunsch
function told(user, id) {
  const job = jobs.get(String(user.id));
  if (job?.id === id && job.over) job.told = true;
}

/** Zahl der Vorgänge, die noch laufen. Das Beenden wartet kurz auf sie (shutdown.js) */
const running = () => [...jobs.values()].filter((job) => !job.over).length;

module.exports = { start, wait, told, running };
