'use strict';
// Adressen in Elementen: Verweise auf andere Boards beim Speichern einer Bereichsvorlage auf Platzhalter und beim Anlegen auf die neuen Boards
// umschreiben, und für Vorlagenpakete alles entfernen, was auf diese Installation oder ein internes Netz zeigt. Nur Rechnen, kein Zugriff nach außen.
const net = require('net');

// Platzhalter „Board Nummer n derselben Vorlage“. .invalid ist reserviert (RFC 2606) und führt nirgendwohin.
const HOLDER = 'https://board.invalid/';
const HOLDER_RE = /https:\/\/board\.invalid\/(\d{1,3})(?![\d.])/g;
const BOARD_RE = /(?:https?:\/\/)?[\w.:[\]-]{1,255}\/board\/([A-Za-z0-9_-]{6,64})/g;

// Ersetzt Fundstellen in einem Text. Liefert { text, move }: move(p) rechnet eine Stelle im alten Text in den neuen um.
function swap(text, re, to) {
  const edits = [];
  let out = '', last = 0;
  for (const m of text.matchAll(re)) {
    const next = to(m);
    if (next === null || next === m[0]) continue;
    out += text.slice(last, m.index) + next;
    last = m.index + m[0].length;
    edits.push({ at: m.index, end: last, by: next.length - m[0].length, size: next.length });
  }
  if (!edits.length) return { text, move: (p) => p };
  return {
    text: out + text.slice(last),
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
  for (const [k, v] of Object.entries(el)) out[k] = k === 'src' || k === 'id' || k === 'type' || k === 'runs' ? v : walk(v);
  if (Array.isArray(el.runs)) {
    const { move } = change(String(el.text ?? ''));
    out.runs = el.runs.map((r) => ({ ...walk(r), s: move(r.s), e: move(r.e) }));
  }
  return out;
}

/** Verweise auf Boards aus ids (Kennung → Nummer) durch Platzhalter ersetzen */
const toHolders = (el, ids) => mapTexts(el, (s) => (s.includes('/board/') ? swap(s, BOARD_RE, (m) => (ids.has(m[1]) ? HOLDER + ids.get(m[1]) : null)) : { text: s, move: (p) => p }));

/** Platzhalter durch die Adressen der neuen Boards ersetzen (ids: Liste nach Nummer) */
const fromHolders = (el, origin, ids) => mapTexts(el, (s) => (s.includes(HOLDER) ? swap(s, HOLDER_RE, (m) => (ids[m[1]] ? `${origin}/board/${ids[m[1]]}` : null)) : { text: s, move: (p) => p }));

/* ---------------- Für Pakete ---------------- */

const INNER = /(^|\.)(localhost|local|internal|intranet|lan|home|corp|private|test|invalid|onion|home\.arpa)$/;
function hostOf(url) {
  const full = /^[a-z][a-z0-9+.-]*:/i.test(url) && !/^[\w.-]+:\d/.test(url) ? url : `https://${url}`;
  try {
    return new URL(full).hostname.toLowerCase().replace(/^\[|\]$/g, '').replace(/\.$/, '');
  } catch {
    return null;
  }
}

/** Führt die Adresse in diese Installation, in ein internes Netz oder zu einem Postfach? own: Hostnamen der Installation */
function isInner(url, own) {
  if (url.startsWith(HOLDER)) return !/^\d{1,3}(?:[/?#]|$)/.test(url.slice(HOLDER.length));
  if (/^mailto:/i.test(url) || /\/board\/[A-Za-z0-9_-]{6,64}/.test(url)) return true;
  const host = hostOf(url);
  return !host || !host.includes('.') || !!net.isIP(host) || INNER.test(host) || own.some((o) => host === o || host.endsWith('.' + o));
}

const URL_RE = /(?:https?:\/\/|mailto:)[^\s"<>]{1,2000}/gi;
const MAIL_RE = /[\w.+-]{1,64}@[\w-]{1,63}(?:\.[\w-]{1,63}){1,8}/g;
const dots = (s) => '•'.repeat(s.length); // gleich lang: Die Formatierung einzelner Wörter bleibt an ihrer Stelle

/** Element ohne interne Adressen und ohne E-Mail-Adressen; null, wenn davon nichts bleibt (Linkkarte) */
function withoutInner(el, own) {
  if (el.type === 'link' && (!el.url || isInner(el.url, own))) return null;
  const { url, link, ...rest } = el;
  const out = mapTexts(rest, (s) => {
    const t = s.includes(':') ? s.replace(URL_RE, (u) => (isInner(u, own) ? dots(u) : u)) : s;
    return { text: t.includes('@') ? t.replace(MAIL_RE, dots) : t, move: (p) => p };
  });
  // Adressen an Wörtern: Eine verdeckte wäre keine mehr
  if (out.runs) out.runs = el.runs.map(({ l, ...r }) => (l && !isInner(l, own) ? { ...r, l } : r));
  if (link && !isInner(link, own)) out.link = link;
  if (url) out.url = url;
  return out;
}

module.exports = { HOLDER, toHolders, fromHolders, withoutInner, isInner, hostOf, swap };
