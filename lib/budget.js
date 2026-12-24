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
  }

  /**
   * Ein Vorgang dieser Person. add(n): n Bytes mehr; false, wenn sie nicht mehr passen, dann zählen sie auch nicht. charge(n): zählt in jedem Fall.
   * close(): gibt alles frei, beliebig oft. evict: Der Vorgang lässt sich noch abbrechen. Ist der Vorrat erschöpft, trifft es zuerst die Person, die am
   * meisten belegt; so sperren wenige mit langsamen Leitungen niemanden aus.
   * lease.late = { at, end }: Bis dahin müsste der Vorgang längst fertig sein. Danach endet er (end), sobald jemand anderes den Platz braucht, vorher nie.
   */
  open(person, evict = null) {
    const key = String(person), lease = { key, size: 0, evict, late: null };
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
    while (p.used > lease.size && p.used + n > this.mine) if (!this.endLate(p.leases, lease)) return false;
    while (this.used > lease.size && this.used + n > this.max) {
      if (this.endLate([...this.people.values()].flatMap((x) => [...x.leases]), lease)) continue;
      const [key, most] = [...this.people].reduce((a, b) => (b[1].used > a[1].used ? b : a));
      if (key === lease.key || most.used <= p.used + n) return false;
      const victim = [...most.leases].filter((l) => l.evict && l.size > this.small).sort((a, b) => b.size - a.size)[0];
      if (!victim) return false;
      victim.evict();
      victim.close();
    }
    return true;
  }

  // Den am längsten überfälligen Vorgang beenden. Liefert, ob es einen gab
  endLate(leases, except) {
    const [l] = [...leases].filter((x) => x !== except && x.late && x.size && x.late.at < Date.now()).sort((a, b) => a.late.at - b.late.at);
    if (!l) return false;
    l.late.end();
    l.close();
    return true;
  }
}

module.exports = { Budget, share, heapShare, MB };
