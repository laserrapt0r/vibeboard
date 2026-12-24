'use strict';
// Begonnene Anmeldungen bei einem Anmeldedienst, bis der Browser von dort zurückkommt: nur im Speicher, einmal einlösbar, mit fester Frist.
// Wird es zu viel, weicht das Älteste, zuerst das desselben Netzes. Andere Anmeldungen laufen weiter.
const MAX = 20000;
const MAX_PER_NET = 2000;

function pendingLogins(ms, { max = MAX, perNet = MAX_PER_NET } = {}) {
  const all = new Map(), nets = new Map(); // Schlüssel -> { value, net, expires }, Netz -> Set(Schlüssel); beide in der Reihenfolge des Anlegens
  const drop = (key) => {
    const e = all.get(key);
    if (!e) return null;
    all.delete(key);
    const own = nets.get(e.net);
    own.delete(key);
    if (!own.size) nets.delete(e.net);
    return e;
  };
  const oldest = (keys) => keys.keys().next().value;
  return {
    add(key, value, net = '') {
      const now = Date.now();
      // Alle haben dieselbe Frist: Abgelaufenes steht vorn
      for (const [k, e] of all) {
        if (e.expires >= now) break;
        drop(k);
      }
      if ((nets.get(net)?.size || 0) >= perNet) drop(oldest(nets.get(net)));
      if (all.size >= max) drop(oldest(all));
      all.set(key, { value, net, expires: now + ms });
      if (!nets.has(net)) nets.set(net, new Set());
      nets.get(net).add(key);
    },
    /** Ansehen, ohne einzulösen */
    peek(key) {
      const e = all.get(key);
      return e && e.expires >= Date.now() ? e.value : null;
    },
    /** Einlösen: danach gibt es die Anmeldung nicht mehr */
    take(key) {
      const e = drop(key);
      return e && e.expires >= Date.now() ? e.value : null;
    },
    get size() {
      return all.size;
    },
  };
}

module.exports = { pendingLogins };
