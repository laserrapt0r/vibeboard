'use strict';
// Schutz bei ausgehenden Verbindungen zu Adressen, die Personen eingeben (SSRF): interne Netze erkennen und genau die geprüfte
// IP-Adresse verwenden. Genutzt von Webhooks (webhooks.js) und Linkvorschau (link-preview.js).
const dns = require('dns').promises;
const net = require('net');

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

// Öffentlich erreichbar: strenger als „nicht intern“. Bei IPv6 nur zugeteilte weltweite Adressen, ohne Tunnel und Beispielnetze.
const reserved6 = new net.BlockList();
for (const [a, b] of [['2001::', 23], ['2001:db8::', 32], ['3fff::', 20]]) reserved6.addSubnet(a, b, 'ipv6');
const isPublic = (ip) => !isInternal(ip) && (net.isIPv4(ip) || (net.isIPv6(ip) && hextets(ip)[0] >> 13 === 1 && !reserved6.check(ip, 'ipv6')));

// Alle Adressen eines Hosts: [{ address, family }]
async function lookupAll(hostname) {
  const host = hostname.replace(/^\[|\]$/g, '');
  return net.isIP(host) ? [{ address: host, family: net.isIPv6(host) ? 6 : 4 }] : dns.lookup(host, { all: true, verbatim: true });
}

// Nur wenn jede Adresse des Hosts öffentlich ist; sonst Fehler
async function resolvePublic(hostname) {
  const addrs = await lookupAll(hostname);
  if (!addrs.length || !addrs.every((a) => isPublic(a.address))) throw new Error('Adresse nicht erlaubt');
  return addrs[0];
}

// lookup-Option für http(s).request: genau die geprüfte Adresse, kein erneutes Auflösen (TLS prüft weiterhin den Hostnamen)
const pinned = (target) => (_host, o, cb) => (o && o.all ? cb(null, [{ address: target.address, family: target.family }]) : cb(null, target.address, target.family));

module.exports = { isInternal, isPublic, lookupAll, resolvePublic, pinned };
