'use strict';
// Gemeinsamer Vorrat an Arbeitsspeicher für das, was Personen dem Server schicken oder von ihm abholen. Gezählt wird in Bytes, was wirklich im Speicher
// liegt, je Person und für alle zusammen. Die Größe richtet sich nach der Speichergrenze des Containers, ohne eine nach dem Arbeitsspeicher des Rechners.
const os = require('os');
const v8 = require('v8');

const MB = 1024 * 1024;
const total = () => {
  const limit = process.constrainedMemory?.() || 0;
  return limit > 0 && limit < os.totalmem() ? limit : os.totalmem();
};
/** Anteil am Arbeitsspeicher in Bytes, mit Unter- und Obergrenze */
const share = (part, least = 64 * MB, most = 2048 * MB) => Math.round(Math.min(most, Math.max(least, total() * part)));
/** Anteil am Speicher für Objekte, den V8 höchstens belegt */
const heapShare = (part) => Math.round(v8.getHeapStatistics().heap_size_limit * part);

/**
 * max: für alle zusammen, mine: je Person, small: So viel darf jeder Vorgang immer. Ein Vorgang, neben dem sonst nichts läuft, darf auch mehr als max:
 * Sonst ginge bei wenig Arbeitsspeicher eine erlaubte große Datei nie.
 */
class Budget {
  constructor({ max, mine = max, small = 0 }) {
    Object.assign(this, { max, mine, small, used: 0 });
    this.people = new Map(); // Person -> { used, leases }
    this.queue = [];
  }

  /**
   * Ein Vorgang dieser Person. add(n): n Bytes mehr; false, wenn sie nicht mehr passen, dann zählen sie auch nicht. charge(n): zählt in jedem Fall.
   * close(): gibt alles frei, beliebig oft. evict: Der Vorgang lässt sich noch abbrechen. Ist der Vorrat erschöpft, trifft es zuerst die Person, die am
   * meisten belegt; so sperren wenige mit langsamen Leitungen niemanden aus.
   */
  open(person, evict = null) {
    const key = String(person), lease = { key, size: 0, evict };
    if (!this.people.has(key)) this.people.set(key, { used: 0, leases: new Set() });
    this.people.get(key).leases.add(lease);
    lease.charge = (n) => this.count(lease, n);
    lease.add = (n) => this.fits(lease, n) && (this.count(lease, n), true);
    lease.close = () => {
      const p = this.people.get(key);
      if (!p?.leases.delete(lease)) return;
      this.used -= lease.size;
      p.used -= lease.size;
      if (!p.leases.size) this.people.delete(key);
      this.next();
    };
    return lease;
  }

  count(lease, n) {
    const p = this.people.get(lease.key);
    if (!p?.leases.has(lease)) return;
    lease.size += n;
    p.used += n;
    this.used += n;
  }

  fits(lease, n) {
    const p = this.people.get(lease.key);
    if (!p?.leases.has(lease)) return false;
    if (lease.size + n <= this.small) return true;
    if (p.used > lease.size && p.used + n > this.mine) return false;
    while (this.used > lease.size && this.used + n > this.max) {
      const [key, most] = [...this.people].reduce((a, b) => (b[1].used > a[1].used ? b : a));
      if (key === lease.key || most.used <= p.used + n) return false;
      const victim = [...most.leases].filter((l) => l.evict && l.size > this.small).sort((a, b) => b.size - a.size)[0];
      if (!victim) return false;
      victim.evict();
      victim.close();
    }
    return true;
  }

  /** Wartet bis zu waitMs auf Platz für n Bytes. Liefert den Vorgang oder null, auch wenn die Verbindung (res) inzwischen endet. */
  enter(person, n, res, waitMs) {
    if (res?.destroyed) return Promise.resolve(null); // close kam schon
    const lease = this.open(person);
    // Wer schon wartet, kommt zuerst; vorbei geht es nur, wo die eigenen Vorgänge der Wartenden im Weg sind (next)
    if (!this.queue.length && lease.add(n)) return Promise.resolve(lease);
    return new Promise((resolve) => {
      const done = (ok) => {
        clearTimeout(timer);
        res?.off('close', quit);
        this.queue = this.queue.filter((q) => q !== entry);
        if (!ok) lease.close();
        resolve(ok ? lease : null);
      };
      const quit = () => done(false);
      const entry = { go: () => lease.add(n) && (done(true), true) };
      const timer = setTimeout(quit, waitMs);
      this.queue.push(entry);
      res?.on('close', quit);
      this.next();
    });
  }

  next() {
    for (const q of [...this.queue]) q.go();
  }
}

module.exports = { Budget, share, heapShare, MB };
