'use strict';
// Schutz bei ausgehenden Verbindungen zu Adressen, die Personen eingeben (SSRF): interne Netze erkennen und genau die geprüfte
// IP-Adresse verwenden. Genutzt von Webhooks (webhooks.js), Linkvorschau (link-preview.js) und Dateien aus Nextcloud (cloud-files.js).
const dns = require('dns').promises;
const net = require('net');
const os = require('os');

// Getrennte Listen: Eine BlockList mit IPv4-gemappten Netzen träfe sonst auf jede IPv4-Adresse zu
const blocked4 = new net.BlockList();
for (const [a, b] of [['0.0.0.0', 8], ['10.0.0.0', 8], ['100.64.0.0', 10], ['127.0.0.0', 8], ['169.254.0.0', 16], ['172.16.0.0', 12],
  ['192.0.0.0', 24], ['192.168.0.0', 16], ['198.18.0.0', 15], ['224.0.0.0', 4], ['240.0.0.0', 4]]) blocked4.addSubnet(a, b, 'ipv4');
const blocked6 = new net.BlockList();
for (const [a, b] of [['::', 128], ['::1', 128], ['fc00::', 7], ['fe80::', 10], ['fec0::', 10], ['ff00::', 8], ['64:ff9b:1::', 48]]) blocked6.addSubnet(a, b, 'ipv6');

// IPv6-Adresse in acht 16-Bit-Blöcke zerlegen
function hextets(ip) {
  let s = ip.split('%')[0].toLowerCase();
  const v4 = /(\d+)\.(\d+)\.(\d+)\.(\d+)$/.exec(s);
  if (v4) s = s.slice(0, v4.index) + ((+v4[1] << 8) | +v4[2]).toString(16) + ':' + ((+v4[3] << 8) | +v4[4]).toString(16);
  const [head, tail] = s.split('::');
  const a = head ? head.split(':') : [], b = tail ? tail.split(':') : [];
  const mid = s.includes('::') ? Array(8 - a.length - b.length).fill('0') : [];
  return [...a, ...mid, ...b].map((x) => parseInt(x, 16));
}

const v4of = (hi, lo) => `${hi >> 8}.${hi & 255}.${lo >> 8}.${lo & 255}`;

// In IPv6 eingebettete IPv4-Adresse: gemappt, kompatibel, NAT64 und 6to4
function embeddedV4(h) {
  if (h.slice(0, 5).every((x) => x === 0) && (h[5] === 0xffff || h[5] === 0)) return v4of(h[6], h[7]);
  if (h[0] === 0x64 && h[1] === 0xff9b && h.slice(2, 6).every((x) => x === 0)) return v4of(h[6], h[7]);
  if (h[0] === 0x2002) return v4of(h[1], h[2]);
  return null;
}

function isInternal(ip) {
  if (!net.isIPv6(ip)) return blocked4.check(ip, 'ipv4');
  if (blocked6.check(ip, 'ipv6')) return true;
  const v4 = embeddedV4(hextets(ip));
  return !!v4 && blocked4.check(v4, 'ipv4');
}

// Öffentlich erreichbar: strenger als „nicht intern“. Bei IPv6 nur zugeteilte weltweite Adressen, ohne Beispielnetze.
const reserved6 = new net.BlockList();
for (const [a, b] of [['2001::', 23], ['2001:db8::', 32], ['3fff::', 20]]) reserved6.addSubnet(a, b, 'ipv6');
// Dazu Beispielnetze, der nur aus virtuellen Maschinen erreichbare Dienst von Azure und BLOCKED_NETWORKS: eigene Netze mit öffentlichen
// Adressen, durch Komma getrennt, z. B. „203.0.113.0/24, 2001:db8:1::/48“. Ein Tippfehler soll auffallen, statt den Schutz still zu öffnen.
const extra4 = new net.BlockList(), extra6 = new net.BlockList();
function block(cidr) {
  const [ip, bits] = cidr.split('/'), v = net.isIP(ip);
  if (!v || !/^\d{1,3}$/.test(bits ?? '0') || cidr.split('/').length > 2 || Number(bits ?? 0) > (v === 4 ? 32 : 128)) throw new Error(`BLOCKED_NETWORKS: ungültiges Netz „${cidr}“`);
  (v === 4 ? extra4 : extra6).addSubnet(ip, bits === undefined ? (v === 4 ? 32 : 128) : Number(bits), `ipv${v}`);
}
for (const n of ['192.0.2.0/24', '192.88.99.0/24', '198.51.100.0/24', '203.0.113.0/24', '168.63.129.16', ...String(process.env.BLOCKED_NETWORKS || '').split(/[\s,;]+/).filter(Boolean)]) block(n);

// Adressen dieses Servers selbst, auch öffentliche
const isOwn = (ip) => Object.values(os.networkInterfaces()).flat().some((a) => a && a.address.split('%')[0] === ip);

function isPublic(ip) {
  if (!net.isIP(ip) || isInternal(ip) || isOwn(ip)) return false;
  if (net.isIPv4(ip)) return !extra4.check(ip, 'ipv4');
  const h = hextets(ip), v4 = embeddedV4(h);
  // NAT64 mit dem öffentlichen Präfix (64:ff9b::/96), in reinen IPv6-Netzen der Weg zu jeder IPv4-Adresse: Es zählt, wohin er führt
  if (h[0] === 0x64 && v4) return !extra6.check(ip, 'ipv6') && isPublic(v4);
  return h[0] >> 13 === 1 && !reserved6.check(ip, 'ipv6') && !extra6.check(ip, 'ipv6') && !(v4 && extra4.check(v4, 'ipv4'));
}

// Alle Adressen eines Hosts: [{ address, family }]
async function lookupAll(hostname) {
  const host = hostname.replace(/^\[|\]$/g, '');
  return net.isIP(host) ? [{ address: host, family: net.isIPv6(host) ? 6 : 4 }] : dns.lookup(host, { all: true, verbatim: true });
}

// Nur wenn jede Adresse des Hosts öffentlich ist; sonst Fehler. Fragt den Nameserver direkt: dns.lookup belegt je Anfrage einen der wenigen
// Hintergrund-Threads von Node, und träge Nameserver bremsten damit den ganzen Server.
const RESOLVER = () => new dns.Resolver({ timeout: 2000, tries: 2 });
async function resolvePublic(hostname, resolver = RESOLVER()) {
  const host = hostname.replace(/^\[|\]$/g, '');
  let addrs;
  if (net.isIP(host)) addrs = [{ address: host, family: net.isIP(host) }];
  else {
    const found = await Promise.allSettled([resolver.resolve4(host), resolver.resolve6(host)]);
    // IPv4 zuerst: Vielen Containern fehlt eine Verbindung über IPv6
    addrs = found.flatMap((r, i) => (r.status === 'fulfilled' ? r.value.map((address) => ({ address, family: i ? 6 : 4 })) : []));
  }
  if (!addrs.length || !addrs.every((a) => isPublic(a.address))) throw new Error('Adresse nicht erlaubt');
  return addrs[0];
}

// Ein Server, den die Administration selbst als „im internen Netz“ eingetragen hat: private Netze sind erlaubt. Gesperrt bleiben dieser Rechner
// (Loopback und seine eigenen Adressen), Link-Local samt den Metadaten von Cloud-Anbietern, Multicast und Reserviertes. Schreibweisen von IPv4 in
// IPv6, die kein Server braucht (64:ff9b:1::/48, ::ffff:0:0:0/96), sind ganz gesperrt.
// isIntranet erlaubt die eigenen Adressen außer Loopback: für Webhooks, denn ohne Container läuft der Chat-Dienst oft auf demselben Rechner.
const never4 = new net.BlockList(), never6 = new net.BlockList();
for (const [a, b] of [['0.0.0.0', 8], ['127.0.0.0', 8], ['169.254.0.0', 16], ['192.0.0.0', 24], ['100.100.100.200', 32], ['168.63.129.16', 32], ['224.0.0.0', 4], ['240.0.0.0', 4]]) never4.addSubnet(a, b, 'ipv4');
for (const [a, b] of [['::', 128], ['::1', 128], ['fe80::', 10], ['ff00::', 8], ['fd00:ec2::', 32], ['fd20:ce::', 32], ['64:ff9b:1::', 48], ['::ffff:0:0:0', 96]]) never6.addSubnet(a, b, 'ipv6');
function isIntranet(ip) {
  if (net.isIPv4(ip)) return !never4.check(ip, 'ipv4');
  if (!net.isIPv6(ip) || never6.check(ip, 'ipv6')) return false;
  const v4 = embeddedV4(hextets(ip));
  return !v4 || !never4.check(v4, 'ipv4');
}
function isListable(ip) {
  const v4 = net.isIPv6(ip) && embeddedV4(hextets(ip));
  return isIntranet(ip) && !isOwn(ip) && !(v4 && isOwn(v4));
}

// Namen interner Server kennt oft nur das System (/etc/hosts, das Netz der Container). dns.lookup belegt dafür einen von vier Hintergrund-Threads,
// die auch Dateien und Kennwörter brauchen: höchstens zwei zugleich, je Name eine Anfrage, und das Ergebnis gilt kurz. Geprüft wird jede Adresse
// vor jeder Verwendung.
const LOOKUPS = { running: 2, goodMs: 30000, badMs: 5000, names: 200 };
function listedResolver(lookup = lookupAll) {
  const known = new Map(), queue = [];
  let running = 0;
  const slot = async () => {
    if (running < LOOKUPS.running) running++;
    else await new Promise((go) => queue.push(go));
  };
  const find = async (host) => {
    await slot();
    try {
      return await lookup(host);
    } finally {
      const next = queue.shift();
      if (next) next();
      else running--;
    }
  };
  return async (hostname) => {
    const host = hostname.toLowerCase();
    let k = known.get(host);
    if (!k || k.until < Date.now()) {
      if (known.size >= LOOKUPS.names) for (const [name, x] of known) if (x.until < Date.now()) known.delete(name);
      k = { until: Infinity, found: find(host) };
      known.set(host, k);
      k.found.then(() => (k.until = Date.now() + LOOKUPS.goodMs), () => (k.until = Date.now() + LOOKUPS.badMs));
    }
    const addrs = await k.found;
    if (!addrs.length || !addrs.every((a) => isListable(a.address))) throw new Error('Adresse nicht erlaubt');
    return addrs[0];
  };
}
const resolveListed = listedResolver();

// lookup-Option für http(s).request: genau die geprüfte Adresse, kein erneutes Auflösen (TLS prüft weiterhin den Hostnamen)
const pinned = (target) => (_host, o, cb) => (o && o.all ? cb(null, [{ address: target.address, family: target.family }]) : cb(null, target.address, target.family));

module.exports = { isInternal, isPublic, lookupAll, resolvePublic, isIntranet, isListable, listedResolver, resolveListed, pinned };
