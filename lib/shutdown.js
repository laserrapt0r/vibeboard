'use strict';
// Geordnetes Beenden. Was einer Person als übernommen bestätigt wurde, steht danach in der Datenbank:
// 1. Neue Anfragen lehnt der Server ab (503), Live-Verbindungen enden. Der Browser behält seine Änderungen und schickt sie nach dem Neustart.
// 2. Schreibende Anfragen und Kopiervorgänge, die schon laufen, werden zu Ende gebracht. Danach schließen alle Verbindungen, eine Bestätigung
//    kann nicht mehr hinaus. Dauert die Kopie eines Ordners länger, räumt der nächste Start sie auf (folder-copy.js).
// 3. Erst jetzt wird gespeichert, und bei einem Fehler der Datenbank erneut, bis nichts mehr offen ist.
// Jeder Schritt hat eine Frist. Nach LIMITS.totalMs endet der Prozess in jedem Fall: Docker Compose und Kubernetes beenden ihn nach 30 Sekunden hart
// (stop_grace_period in docker-compose.yml, terminationGracePeriodSeconds in deploy/), und davor soll noch im Protokoll stehen, was fehlt.
const LIMITS = { requestsMs: 8000, saveMs: 20000, totalMs: 25000 };

const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const before = (p, ms) => Promise.race([p, wait(Math.max(0, ms))]);

/**
 * server: HTTP-Server. closeRooms(): Live-Verbindungen beenden. save(): alles Offene einmal speichern. open(): Zahl der Boards mit Ungespeichertem.
 * pending(): Zahl laufender Vorgänge im Hintergrund, auf die es ebenso lange wartet wie auf Anfragen.
 * finish(): zum Schluss, etwa Protokollpuffer und Datenbank. exit(code). limits: für Tests.
 */
module.exports = function shutdown({ server, closeRooms, save, open, finish, exit, log, pending = () => 0, limits = LIMITS }) {
  let stopping = null, result = 0;
  const busy = new Set();

  // Um jede Anfrage: refuse antwortet, wenn der Server schon endet, sonst läuft run. Gezählt wird, was schreibt, bis die Antwort ganz hinaus ist.
  async function guard(req, res, run, refuse) {
    if (stopping) {
      res.setHeader('Connection', 'close');
      return refuse();
    }
    if (['GET', 'HEAD', 'OPTIONS'].includes(req.method)) return run();
    busy.add(res);
    try {
      return await run();
    } finally {
      if (res.writableFinished || res.destroyed) busy.delete(res);
      else for (const e of ['finish', 'close']) res.once(e, () => busy.delete(res));
    }
  }

  async function sequence(started) {
    const left = (ms) => started + ms - Date.now();
    server.close();
    closeRooms();
    while ((busy.size || pending()) && left(limits.requestsMs) > 0) await wait(20);
    if (busy.size) log.warn('Beenden: Laufende Anfragen werden abgebrochen', { count: busy.size });
    if (pending()) log.warn('Beenden: Laufende Kopien werden abgebrochen', { count: pending() });
    server.closeAllConnections();
    closeRooms(); // wer sich zuletzt noch verband
    for (let pause = 100; ; pause = Math.min(2000, pause * 2)) {
      await before(Promise.resolve(save()).catch((err) => log.error('Fehler beim Speichern vor dem Beenden', { err })), left(limits.saveMs));
      if (!open() || left(limits.saveMs) <= pause) break;
      await wait(pause);
    }
    const missing = open();
    if (missing) log.error('Beendet, ohne alles speichern zu können', { boards: missing });
    await before(Promise.resolve(finish()).catch((err) => log.error('Fehler beim Beenden', { err })), left(limits.totalMs) - 200);
    return missing ? 1 : 0;
  }

  /** code: Ergebnis des Prozesses, wenn alles gespeichert ist. */
  function stop(code = 0) {
    result = Math.max(result, code);
    if (stopping) return stopping;
    const started = Date.now();
    log.info('Beende – speichere offene Änderungen …');
    const last = setTimeout(() => {
      log.error('Beenden dauerte zu lange und wird abgebrochen', { boards: open() });
      exit(1);
    }, limits.totalMs);
    stopping = Promise.resolve();
    stopping = sequence(started).catch((err) => {
      log.error('Fehler beim Beenden', { err });
      return 1;
    }).then((missing) => {
      clearTimeout(last);
      log.info('Beendet');
      exit(result || missing);
    });
    return stopping;
  }

  return { guard, stop, get stopping() { return !!stopping; } };
};
module.exports.LIMITS = LIMITS;
