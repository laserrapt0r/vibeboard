'use strict';
// Warteschlange für E-Mails, Webhooks und Meldungen im Hintergrund. Ein Beitrag kann viele Personen erreichen: Ohne Grenze hielte er Hunderte
// Verbindungen zugleich offen, und ein langsamer Mailserver oder Webhook füllte den Speicher. Es laufen höchstens running Aufträge zugleich, je Empfänger
// (key) höchstens each. Dringendes, etwa das Zurücksetzen eines Kennworts, geht vor. Ist die Schlange voll, fällt der neue Auftrag weg und das Protokoll
// nennt es; in der Glocke steht die Meldung trotzdem, sie wird vorher gespeichert. Die Schlange liegt nur im Speicher: Beim Beenden geht noch hinaus, was in
// wenigen Sekunden zu schaffen ist (settle), nach einem Absturz fehlt das Wartende.
const { AsyncResource } = require('async_hooks');
const log = require('./log').child('outbox');

const all = [];

function outbox(name, { running, each = running, waiting = 5000, perKey = waiting, tellMs = 60000 }) {
  const queue = [], active = new Map(), queued = new Map();
  let busy = 0, dropped = 0, telling = null;
  // Die erste Meldung kommt sofort, was danach entfällt, je Minute zusammengezählt
  function tell() {
    telling = null;
    if (!dropped) return;
    log.warn('Warteschlange voll, Aufträge entfallen', { queue: name, count: dropped });
    dropped = 0;
    telling = setTimeout(tell, tellMs);
    telling.unref();
  }
  const add = (map, key, by) => {
    const n = (map.get(key) || 0) + by;
    if (n) map.set(key, n);
    else map.delete(key);
  };
  function next() {
    while (busy < running) {
      const free = (q) => (active.get(q.key) || 0) < each;
      let i = queue.findIndex((q) => q.urgent && free(q));
      if (i < 0) i = queue.findIndex(free);
      if (i < 0) return;
      const [q] = queue.splice(i, 1);
      busy++;
      add(queued, q.key, -1);
      add(active, q.key, 1);
      Promise.resolve().then(q.job).catch((err) => log.error('Auftrag im Hintergrund fehlgeschlagen', { queue: name, err })).then(() => {
        busy--;
        add(active, q.key, -1);
        next();
      });
    }
  }
  /** job: wartet auf nichts anderes in derselben Schlange. Sprache und Protokollangaben gelten wie an der aufrufenden Stelle. Liefert, ob er angenommen ist */
  function put(key, job, { urgent = false } = {}) {
    const k = String(key);
    const reserve = urgent ? 2 : 1; // auch je Schlüssel: E-Mails teilen sich einen
    if (queue.length >= waiting * reserve || (queued.get(k) || 0) >= perKey * reserve) {
      dropped++;
      if (!telling) tell();
      return false;
    }
    queue.push({ key: k, urgent, job: AsyncResource.bind(job) });
    add(queued, k, 1);
    next();
    return true;
  }
  const box = { put, open: () => queue.length + busy, tell: () => { clearTimeout(telling); tell(); } };
  all.push(box);
  return box;
}

const open = () => all.reduce((n, b) => n + b.open(), 0);

/** Beim Beenden: Wartendes noch hinausschicken, höchstens ms lang */
async function settle(ms) {
  const until = Date.now() + ms;
  while (open() && Date.now() < until) await new Promise((r) => setTimeout(r, 20));
  for (const box of all) box.tell(); // was noch nicht gemeldet ist
  if (open()) log.warn('Beenden: E-Mails und Webhooks im Hintergrund werden abgebrochen', { count: open() });
}

module.exports = { outbox, open, settle };
