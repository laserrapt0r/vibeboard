'use strict';
// Inhalt einer Prüfung: Fingerabdruck des geprüften Stands und die Sperre, solange die Prüfung läuft.
const crypto = require('crypto');
const { isDeepStrictEqual } = require('util');
const db = require('./db');
const ReviewArea = require('../public/js/review-area.js');
const { comparable } = require('./doc-body');

// Felder ohne Bedeutung für den Inhalt
const VOLATILE = new Set(['z', 'reactions', 'author', 'locked', 'modLock', 'groupId', 'votes', 'ext']);
// Schlüssel sortiert: Nach dem Laden aus der Datenbank kann die Reihenfolge eine andere sein
const canon = (v) => (Array.isArray(v) ? v.map(canon) : v && typeof v === 'object'
  // Alte Schriftgrößen über der Grenze werden beim nächsten Speichern begrenzt: Das ist keine inhaltliche Änderung
  ? Object.fromEntries(Object.keys(v).sort().filter((k) => !VOLATILE.has(k)).map((k) => [k, k === 'fontSize' && typeof v[k] === 'number' ? Math.min(v[k], 128) : canon(v[k])])) : v);

// Was zur geprüften Fassung gehört, in fester Reihenfolge: erst die Elemente, dann die Linien
function partsOf(b, el, view) {
  if (el.type !== 'frame') return [];
  const get = (id) => b.elements.get(id), rest = [], lines = [];
  const x1 = num(el.x) - 1, y1 = num(el.y) - 1, x2 = x1 + num(el.w) + 2, y2 = y1 + num(el.h) + 2;
  // Vorauswahl über Zahlen allein, denn viele Prüfungen gehen über dieselben vielen Elemente. Es entscheidet part.
  view.els.forEach((e, i) => {
    const x = view.x[i], y = view.y[i];
    if (x < x1 || x > x2 || y < y1 || y > y2) return;
    if (ReviewArea.part(el, e, get)) (e.type === 'connector' ? lines : rest).push(e);
  });
  return [...rest, ...lines];
}

// Bilder machen den Fingerabdruck teuer, und gefragt wird er bei jedem Öffnen der Prüfungen. Elemente im Speicher werden nie geändert, sondern ersetzt:
// Solange dieselben Objekte dazugehören, gilt auch das Ergebnis. Statt der Objekte steht hier ihre Nummer, damit nichts Altes im Speicher bleibt.
const numbers = new WeakMap();
let lastNumber = 0;
const numberOf = (el) => {
  if (!numbers.has(el)) numbers.set(el, ++lastNumber);
  return numbers.get(el);
};
const results = new WeakMap(); // geprüftes Element → { key, hash }
const keyOf = (parts) => crypto.createHash('sha256').update(parts.map(numberOf).join(',')).digest('base64');
const num = (v) => (Number.isFinite(Number(v)) ? Number(v) : 0);

// Stand aller Elemente: ihre Nummern in Reihenfolge. Ist er derselbe wie beim letzten Mal, gelten auch die Schlüssel der geprüften Elemente weiter, und
// für jede weitere Prüfung ist nichts mehr zu tun. x und y: Mitte des Elements, bei Linien der Anfang; NaN schließt nichts aus.
const views = new WeakMap(); // Board → { ids, x, y, keys }
function viewOf(b) {
  const n = b.elements.size, was = views.get(b), ids = new Float64Array(n);
  let i = 0, same = was?.ids.length === n;
  for (const e of b.elements.values()) {
    ids[i] = numberOf(e);
    if (same && was.ids[i] !== ids[i]) same = false;
    i++;
  }
  if (same) return was;
  const view = { ids, x: null, y: null, keys: new Map() };
  views.set(b, view);
  return view;
}
// Nur für die Dauer einer Rechnung: Der Stand merkt sich sonst keine Elemente, damit nichts Altes im Speicher bleibt
function openView(b, view) {
  const els = [...b.elements.values()];
  if (!view.x) {
    view.x = new Float64Array(els.length);
    view.y = new Float64Array(els.length);
    els.forEach((e, i) => {
      const line = e.type === 'connector', at = line ? (e.from?.id ? b.elements.get(e.from.id) : e.from) : e, mid = !line || e.from?.id;
      view.x[i] = at ? num(at.x) + (mid ? num(at.w) / 2 : 0) : NaN;
      view.y[i] = at ? num(at.y) + (mid ? num(at.h) / 2 : 0) : NaN;
    });
  }
  return { els, x: view.x, y: view.y };
}

// view: gemeinsam für mehrere Aufrufe ohne Pause dazwischen
function contentHash(b, el, view = viewOf(b)) {
  const known = view.keys.get(numberOf(el));
  if (known && results.get(el)?.key === known) return results.get(el).hash;
  const found = partsOf(b, el, openView(b, view)), key = keyOf(found);
  if (results.get(el)?.key !== key) results.set(el, { key, hash: compute(el, found) });
  view.keys.set(numberOf(el), key);
  return results.get(el).hash;
}

/**
 * Fingerabdrücke für viele geprüfte Elemente: Map Kennung → Hash. Nach je PAUSE_MS kommen andere an die Reihe. board() liefert das Board im Speicher; was
 * danach geändert wird, meldet das Board von selbst als neuen Stand der Prüfungen.
 */
const PAUSE_MS = 10;
async function contentHashes(board, ids) {
  const out = new Map();
  let b = board(), view = viewOf(b), since = performance.now();
  for (const id of ids) {
    const el = b.elements.get(id);
    if (!el || out.has(id)) continue;
    out.set(id, contentHash(b, el, view));
    if (performance.now() - since < PAUSE_MS) continue;
    await new Promise((go) => setImmediate(go));
    b = board();
    view = viewOf(b);
    since = performance.now();
  }
  return out;
}

// Fingerabdruck des Inhalts: Position relativ zum Frame, damit Verschieben des Frames nichts ändert.
// Kommentare gehören nicht dazu – sie sind gerade der Weg, Rückmeldung zu geben.
// Gespeicherte Entscheidungen tragen dieses Ergebnis: Ändert sich die Rechnung, gälten alle Genehmigungen als überholt.
function compute(el, found) {
  const parts = [];
  // Rechenungenauigkeiten beim Ziehen dürfen eine Position nicht über die Rundungsgrenze heben
  const rel = (v, o) => Math.round((v || 0) - o + 1e-6);
  const point = (p) => ({ x: rel(p.x, el.x), y: rel(p.y, el.y) });
  if (el.type === 'frame') {
    for (const e of found) {
      if (e.type !== 'connector') {
        parts.push({ ...comparable(e), ...point(e) });
        continue;
      }
      const end = (p) => (p.id ? { id: p.id, ax: p.ax, ay: p.ay, side: p.side } : point(p));
      parts.push({ ...e, from: end(e.from), to: end(e.to), waypoints: (e.waypoints || []).map(point) });
    }
    parts.sort((a, c) => String(a.id).localeCompare(String(c.id)));
    parts.unshift({ title: el.title, w: Math.round(el.w), h: Math.round(el.h), lanes: el.lanes });
  } else parts.push({ fileId: el.fileId, name: el.name });
  return crypto.createHash('sha256').update(JSON.stringify(canon(parts))).digest('hex');
}

/* ---------------- Sperre während der Prüfung ---------------- */

// Sie wirkt, solange eine Entscheidung aussteht und niemand abgelehnt hat. Danach darf wieder gearbeitet werden, ohne dass jemand aufsperrt.
const ACTIVE = `r.locked AND EXISTS (SELECT 1 FROM review_people p WHERE p.review_id = r.id AND p.decision IS NULL)
  AND NOT EXISTS (SELECT 1 FROM review_people p WHERE p.review_id = r.id AND p.decision = 'rejected')`;

const lockedIds = async (boardId, c = db) => new Set((await c.query(`SELECT r.element_id FROM reviews r WHERE r.board_id = $1 AND ${ACTIVE}`, [boardId])).rows.map((r) => r.element_id));

// Nach jeder Änderung an Prüfungen. Überholen sich zwei Abfragen, gilt die später begonnene: Sie kennt mindestens denselben Stand.
async function refreshLocks(b) {
  if (!b) return;
  const run = (b.lockRun = (b.lockRun || 0) + 1);
  const ids = await lockedIds(b.id);
  if (run === b.lockRun) b.reviewLocks = ids;
}

// Hält eine laufende Prüfung dieses Element fest? Es gilt für alle, auch für den Besitzer: Aufheben ist ein eigener, sichtbarer Schritt.
const held = (b, el) => !!b.reviewLocks?.size && ReviewArea.held(b.reviewLocks, el, (id) => b.elements.get(id));

// Änderte eine Version etwas an gesperrt Geprüftem? Reaktionen zählen nicht, sie sind dort auch sonst erlaubt.
function heldDiffers(b, list) {
  if (!b.reviewLocks?.size) return false;
  const next = new Map(list.map((e) => [e.id, e]));
  const on = (els) => new Map([...els.values()].filter((e) => ReviewArea.held(b.reviewLocks, e, (id) => els.get(id))).map((e) => [e.id, JSON.parse(JSON.stringify({ ...comparable(e), reactions: undefined }))]));
  return !isDeepStrictEqual(on(b.elements), on(next));
}

module.exports = { contentHash, contentHashes, lockedIds, refreshLocks, held, heldDiffers };
