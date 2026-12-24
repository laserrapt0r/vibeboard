'use strict';
// Adressen in Elementen: Verweise auf andere Boards beim Speichern einer Bereichsvorlage auf Platzhalter und beim Anlegen auf die neuen Boards
// umschreiben, und für Vorlagenpakete alles entfernen, was auf diese Installation oder ein internes Netz zeigt. Nur Rechnen, kein Zugriff nach außen.
const net = require('net');
const { domainToUnicode } = require('url');
const DocFormat = require('../public/js/doc-format.js');

// Platzhalter „Board Nummer n derselben Vorlage“. .invalid ist reserviert (RFC 2606) und führt nirgendwohin.
const HOLDER = 'https://board.invalid/';
const HOLDER_RE = /https:\/\/board\.invalid\/(\d{1,3})(?![\d.])/g;
const MAX_LINKS = 5000; // je Text; weitere bleiben, wie sie sind

/*
 * Alles hier läuft über Texte von bis zu 8 MB, zum Teil im Server selbst. Darum keine Muster, die an jeder Stelle neu ansetzen („Wortzeichen, dann
 * /board/“): Gesucht wird mit indexOf nach dem festen Teil, und davor und dahinter zählt nur ein kurzes, begrenztes Stück.
 */

// Verweise auf Boards: { from, to, id }
const ID_RE = /[\w-]{6,65}/y; // eines mehr als erlaubt: Eine längere Kennung ist keine
const HOST_CHAR = /[^\s/"'<>(),;]/;
function* boardLinks(text) {
  let last = 0;
  for (let at = text.indexOf('/board/'); at >= 0; at = text.indexOf('/board/', at + 7)) {
    ID_RE.lastIndex = at + 7;
    const id = ID_RE.exec(text)?.[0];
    if (!id || id.length > 64) continue;
    let from = at;
    while (from > last && at - from < 255 && HOST_CHAR.test(text[from - 1])) from--;
    if (from === at) continue;
    const scheme = /https?:\/\/$/i.exec(text.slice(Math.max(last, from - 8), from));
    if (scheme) from -= scheme[0].length;
    else if (from > last && text[from - 1] === '/') continue; // Teil eines längeren Pfades
    last = at + 7 + id.length;
    yield { from, to: last, id };
  }
}

function* holders(text) {
  for (const m of text.matchAll(HOLDER_RE)) yield { from: m.index, to: m.index + m[0].length, id: m[1] };
}

// Ersetzt Fundstellen in einem Text; to(id) liefert die neue Adresse oder null. Ergebnis { text, move }: move(p) rechnet eine Stelle im alten Text
// in den neuen um.
function swap(text, found, to) {
  const edits = [], out = [];
  let last = 0;
  for (const m of found) {
    const next = to(m.id);
    if (next === null) continue;
    out.push(text.slice(last, m.from), next);
    last = m.to;
    edits.push({ at: m.from, end: m.to, by: next.length - (m.to - m.from), size: next.length });
    if (edits.length === MAX_LINKS) break;
  }
  if (!edits.length) return { text, move: (p) => p };
  out.push(text.slice(last));
  return {
    text: out.join(''),
    move: (p) => {
      let shift = 0;
      for (const e of edits) {
        if (p <= e.at) break;
        if (p < e.end) return e.at + shift + Math.min(p - e.at, e.size);
        shift += e.by;
      }
      return p + shift;
    },
  };
}

// Jeden Text eines Elements ersetzen. Bilddaten bleiben unberührt; die Formatierung einzelner Wörter (runs) wandert mit ihrem Text.
function mapTexts(el, change) {
  const walk = (v) => {
    if (typeof v === 'string') return change(v).text;
    if (Array.isArray(v)) return v.map(walk);
    if (v && typeof v === 'object') return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, walk(x)]));
    return v;
  };
  const out = {};
  for (const [k, v] of Object.entries(el)) out[k] = k === 'src' || k === 'id' || k === 'type' || k === 'runs' ? v : k === 'body' && v && typeof v === 'object' ? mapTexts(v, change) : walk(v);
  if (Array.isArray(el.runs)) {
    const { move } = change(String(el.text ?? ''));
    out.runs = el.runs.map((r) => ({ ...walk(r), s: move(r.s), e: move(r.e) }));
  }
  return out;
}

const same = (text) => ({ text, move: (p) => p });

/** Verweise auf Boards aus ids (Kennung → Nummer) durch Platzhalter ersetzen */
const toHolders = (el, ids) => mapTexts(el, (s) => (s.includes('/board/') ? swap(s, boardLinks(s), (id) => (ids.has(id) ? HOLDER + ids.get(id) : null)) : same(s)));

/** Platzhalter durch die Adressen der neuen Boards ersetzen (ids: Liste nach Nummer) */
const fromHolders = (el, origin, ids) => mapTexts(el, (s) => (s.includes(HOLDER) ? swap(s, holders(s), (n) => (ids[n] ? `${origin}/board/${ids[n]}` : null)) : same(s)));

/* ---------------- Für Pakete ---------------- */

const INNER = /(^|\.)(localhost|local|internal|intranet|lan|home|corp|private|test|invalid|onion|home\.arpa)$/;
const AUTHORITY = /^(?:[a-z][a-z0-9+.-]{0,30}:\/*)?[^/?#\\]{0,300}(?=[/?#\\]|$)/i; // nur bis zum Pfad: Sehr lange Namen umzurechnen dauert
function hostOf(url) {
  const start = AUTHORITY.exec(url)?.[0];
  if (!start) return null;
  const full = /^[a-z][a-z0-9+.-]*:/i.test(start) && !/^[\w.-]+:\d/.test(start) ? start : `https://${start}`;
  try {
    return new URL(full).hostname.toLowerCase().replace(/^\[|\]$/g, '').replace(/\.$/, '');
  } catch {
    return null;
  }
}

const BOARD_PATH = /\/board\/[A-Za-z0-9_-]{6,64}/;
const innerHost = (host, own) => !host.includes('.') || !!net.isIP(host) || INNER.test(host) || own.some((o) => host === o || host.endsWith('.' + o));

/** Führt die Adresse in diese Installation, in ein internes Netz oder zu einer Person, oder enthält sie Zugangsdaten? own: Hostnamen der Installation */
function isInner(url, own) {
  if (url.startsWith(HOLDER)) return !/^\d{1,3}(?:[/?#]|$)/.test(url.slice(HOLDER.length));
  if (OPAQUE_START.test(url) || BOARD_PATH.test(url) || /^(?:[a-z][a-z0-9+.-]*:)?\/\/[^/?#]*@/i.test(url)) return true;
  const host = hostOf(url);
  return !host || innerHost(host, own);
}

/* Freie Texte: Was als Adresse erkennbar ist und nach innen oder zu einer Person führt, wird verdeckt. */

const STOP = /[\s"<>]/;
const OPAQUE = '(?:mailto|xmpp|sips?|tel|callto|skype|sms):';
const OPAQUE_START = new RegExp('^' + OPAQUE, 'i');
const OPAQUE_RE = new RegExp(`(?<![\\p{L}\\p{N}])${OPAQUE}[^\\s"<>]+`, 'giu');
const SHARE_RE = /\\\\[\p{L}\p{N}][^\s"<>]*/gu; // \\server\freigabe
const HOST_RE = /[\p{L}\p{N}_][\p{L}\p{M}\p{N}_.-]*/gu;
const PORT_PATH = /:\d{2,5}\//y;
const BOARD_AFTER = /(?::\d{1,5})?\/board\/[A-Za-z0-9_-]{6,64}/y;
const V6_RE = /(?<![\p{L}\p{N}:.])[0-9a-f:.]{4,45}(?![\p{L}\p{N}:])/giu;
const MAIL_LOCAL = /[^\s"<>()[\]{},;:|/\\=@]/;
const MAIL_DOMAIN = /[\p{L}\p{M}\p{N}.-]/u;
const TLD = /\.(?:xn--[a-z0-9-]+|\p{L}[\p{L}\p{M}]+)$/iu;
// Ohne http davor zählen nur Endungen, die kein gewöhnliches Wort sind („Mach.Private“ bleibt), mit Pfad oder Port dahinter alle
const INNER_BARE = /\.(?:local|localdomain|internal|intranet|lan|corp|onion|home\.arpa)$/;

// Stellen in text, die zu verdecken sind: Liste [von, bis]. Jede Regel geht einmal über den Text.
function findings(text, own) {
  const hits = [];
  const stopAt = (from) => {
    let i = from;
    while (i < text.length && !STOP.test(text[i])) i++;
    return i;
  };
  const at = (re, i) => {
    re.lastIndex = i;
    return re.test(text);
  };
  // Adressen mit Protokoll, gleich welchem
  let covered = 0; // bis hier ist schon verdeckt
  const fine = new Set(); // Anfänge erlaubter Platzhalter
  for (let i = text.indexOf('://'); i >= 0; i = text.indexOf('://', i + 3)) {
    if (i < covered) continue;
    let from = i;
    while (from > covered && i - from < 20 && /[a-z0-9+.-]/i.test(text[from - 1])) from--;
    let end = i + 3;
    while (end < text.length && end - i < 300 && !/[\s"<>/?#\\]/.test(text[end])) end++;
    if (text.startsWith(HOLDER, from) && !isInner(text.slice(from, from + HOLDER.length + 5), own)) fine.add(i + 3);
    else if (/^file$/i.test(text.slice(from, i)) || (end > i + 3 && isInner(text.slice(from, end), own))) hits.push([from, covered = stopAt(end)]);
  }
  if (text.includes(':')) for (const m of text.matchAll(OPAQUE_RE)) hits.push([m.index, m.index + m[0].length]);
  if (text.includes('\\\\')) for (const m of text.matchAll(SHARE_RE)) if (m[0].indexOf('\\', 2) > 0) hits.push([m.index, m.index + m[0].length]);
  if (text.includes('::')) for (const m of text.matchAll(V6_RE)) if (/\d/.test(m[0]) && net.isIPv6(m[0])) hits.push([m.index, m.index + m[0].length]);
  // E-Mail-Adressen, auch mit Umlauten
  for (let i = text.indexOf('@'); i >= 0; i = text.indexOf('@', i + 1)) {
    let from = i, end = i + 1;
    while (from > 0 && MAIL_LOCAL.test(text[from - 1])) from--;
    while (end < text.length && MAIL_DOMAIN.test(text[end])) end++;
    while (end > i && /[.-]/.test(text[end - 1])) end--;
    if (from < i && TLD.test(text.slice(Math.max(i + 1, end - 70), end))) hits.push([from, end]);
  }
  // Rechnernamen und IP-Adressen ohne Protokoll
  covered = 0;
  const named = own.filter((o) => o.includes('.')).flatMap((o) => [o, domainToUnicode(o)]); // im Text steht ein Name mit Umlauten, wie er geschrieben wird
  for (const m of text.matchAll(HOST_RE)) {
    const from = m.index, end = from + m[0].length;
    if (from < covered || fine.has(from) || m[0].length > 255) continue;
    const name = m[0].replace(/[.-]+$/, '').toLowerCase(), path = end === from + name.length && (text[end] === '/' || at(PORT_PATH, end));
    const inner = at(BOARD_AFTER, end) || (name.includes('.') ? net.isIPv4(name) || INNER_BARE.test(name) || (path && INNER.test(name)) || named.some((o) => name === o || name.endsWith('.' + o))
      : /\p{L}/u.test(name) && at(PORT_PATH, end));
    if (inner) hits.push([from, covered = path || text[end] === ':' ? stopAt(end) : end]);
  }
  return hits.sort((a, b) => a[0] - b[0]);
}

/** Freier Text ohne interne Adressen und ohne E-Mail-Adressen. Gleich lang: Die Formatierung einzelner Wörter bleibt an ihrer Stelle. */
function scrub(text, own) {
  const out = [];
  let last = 0;
  for (const [from, to] of findings(text, own)) {
    if (to <= last) continue;
    const start = Math.max(from, last);
    out.push(text.slice(last, start), '•'.repeat(to - start));
    last = to;
  }
  return last ? out.join('') + text.slice(last) : text;
}

/** scrub für alle Texte in einem Wert (Liste oder Objekt) */
const scrubAll = (v, own) => mapTexts({ v }, (s) => same(scrub(s, own))).v;

/** Element ohne interne Adressen und ohne E-Mail-Adressen; null, wenn davon nichts bleibt (Karte zu einer Webadresse) */
function withoutInner(el, own) {
  const open = (u) => typeof u === 'string' && !isInner(u, own) && scrub(u, own) === u;
  const { url, link, ...rest } = el;
  if ((url || el.type === 'link') && !open(url)) return null;
  const out = mapTexts(rest, (s) => same(scrub(s, own)));
  // Adressen an Wörtern: Eine verdeckte wäre keine mehr
  if (out.runs) out.runs = el.runs.map(({ l, ...r }) => (l && open(l) ? { ...r, l } : r));
  if (el.type === 'doc' && el.body) {
    out.body.runs = (el.body.runs || []).map(({ l, ...r }) => (l && open(l) ? { ...r, l } : r));
    out.excerpt = DocFormat.excerpt(out.body.text); // aus dem Verdeckten: Am Ende der Vorschau stünde sonst eine halbe Adresse, die niemand mehr erkennt
  }
  if (link && open(link)) out.link = link;
  if (url) out.url = url;
  return out;
}

module.exports = { HOLDER, toHolders, fromHolders, withoutInner, scrub, scrubAll, isInner, hostOf };
