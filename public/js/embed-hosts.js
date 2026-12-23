/*
 * Eingebettete Inhalte: Welche Adressen dürfen in einem Rahmen auf dem Board erscheinen? Die Administration pflegt dafür eine Erlaubnisliste.
 * Gemeinsam für Browser und Server: Aus derselben Liste entstehen die Prüfung beim Anzeigen und frame-src der Content-Security-Policy.
 * Im Browser als klassisches Skript geladen (globalThis.EmbedHosts), auf dem Server per require().
 */
(function (root) {
  'use strict';

  const MAX_HOSTS = 100;
  const MAX_CHARS = 3000; // zusammen: Die Liste steht in einer Kopfzeile, zu lange lehnen vorgeschaltete Server ab
  // Nur Hostnamen mit Punkt, wahlweise mit „*.“ davor. Andere Zeichen kämen sonst in die Content-Security-Policy.
  const HOST = /^(?:\*\.)?(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z](?:[a-z0-9-]{0,61}[a-z0-9])$/;

  // „https://www.Beispiel.de/pfad“ → „www.beispiel.de“; null, wenn daraus kein Hostname wird
  function cleanHost(value) {
    const s = String(value ?? '').trim().replace(/^https:\/\//i, '');
    const any = s.startsWith('*.');
    let host;
    try {
      const u = new URL('https://' + (any ? s.slice(2) : s));
      if (u.port || u.username || u.password) return null;
      host = (any ? '*.' : '') + u.hostname;
    } catch {
      return null;
    }
    return host.length <= 253 && HOST.test(host) ? host : null;
  }

  // Liste aus den Einstellungen (Zeilen, Kommas oder Leerzeichen) → { hosts, bad, full }
  function parseList(text) {
    const hosts = new Set(), bad = [];
    let full = false, chars = 0;
    for (const part of String(text ?? '').split(/[\s,;]+/).filter(Boolean)) {
      const host = cleanHost(part);
      if (!host) bad.push(part);
      else if (hosts.has(host)) continue;
      else if (hosts.size >= MAX_HOSTS || chars + host.length > MAX_CHARS) full = true;
      else {
        hosts.add(host);
        chars += host.length;
      }
    }
    return { hosts: [...hosts], bad, full };
  }

  const covers = (entry, host) => (entry.startsWith('*.') ? host.endsWith(entry.slice(1)) : host === entry);

  // Darf diese Adresse eingebettet werden? own: Hostname dieser Installation. Sie bleibt immer außen vor: Ein Rahmen mit derselben Herkunft
  // käme an die Sitzung heran. Liefert die geprüfte Adresse oder ''.
  function allowed(url, hosts, own) {
    let u;
    try {
      u = new URL(String(url ?? ''));
    } catch {
      return '';
    }
    if (u.protocol !== 'https:' || u.port || u.username || u.password) return '';
    if (!own || u.hostname === own) return '';
    return Array.isArray(hosts) && hosts.some((h) => cleanHost(h) === h && covers(h, u.hostname)) ? u.href : '';
  }

  // Quellen für frame-src
  const sources = (hosts, own) => hosts.filter((h) => cleanHost(h) === h && h !== own).map((h) => `https://${h}`);

  const api = { cleanHost, parseList, allowed, sources };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.EmbedHosts = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
