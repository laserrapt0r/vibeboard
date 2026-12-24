// Synchronisierte Kopien: ein Ausschnitt eines Boards, der hier oder auf einem anderen Board erscheint und dem Original folgt. Am Element steht nur
// eine zufällige Kennung. Den Inhalt holt jeder Browser für sich, und der Server gibt ihn nur heraus, solange die Person das Original öffnen darf.
// Er liegt nur hier im Speicher, nie am Element: So gerät er weder in Vorschaubilder noch in Versionen oder Kopien.
import { T } from './i18n.js';
import { api, boardBackground, confirmDialog, toast, unionRect } from './util.js';
import { app, act, addElements, bounds, deleteEls, getEl, isLocked, makeElement, markDirty, setEl, setSelection, collectForCopy, translated, CLIP_PREFIX } from './core.js';
import { copyViaField, placeElements, withNewIds } from './ui.js';
import { elBounds, renderSvgDocument, safeEl } from './render.js';
import { iconsFor } from './icons.js';
import { openLink } from './open-link.js';

const EVERY_MS = 60000; // Nachfrage, falls eine Meldung verloren ging
const STALE_MS = 3 * 60000; // so lange bleibt Gezeigtes ohne Bestätigung des Servers stehen
const PATIENCE_MS = 60000; // Antwort auf einen Abruf
const AT_ONCE = 100; // so viele Kennungen nimmt der Server je Abruf
const PAD = 12;

const store = new Map(); // Kennung → { stand, url, vb, inner, big, board, copy, eid }
const url = (rest = '') => `/api/boards/${encodeURIComponent(app.boardId)}/synced${rest}`;
const copies = () => [...app.els.values()].filter((e) => e.type === 'synced' && e.syncRef && !e.hidden);

/* ---------------- Holen ---------------- */

let timer = 0, running = false, again = false, round = 0, expiry = 0;
function soon(ms = 80) {
  if (running) return void (again = true);
  clearTimeout(timer);
  timer = setTimeout(refresh, ms);
}

const redraw = (ref) => copies().forEach((e) => e.syncRef === ref && markDirty(e.id));

function drop(ref) {
  const old = store.get(ref);
  if (!old) return;
  store.delete(ref);
  // Das Bild steht noch bis zum nächsten Zeichnen auf dem Board
  if (old.url) setTimeout(() => URL.revokeObjectURL(old.url), 5000);
}

// Alles Gezeigte weg, es bleiben Platzhalter. Was noch unterwegs ist, zählt nicht mehr.
function forget() {
  round++;
  clearTimeout(expiry);
  expiry = 0;
  for (const [ref, s] of [...store]) {
    if (s.none) continue;
    drop(ref);
    store.set(ref, { none: true });
    redraw(ref);
  }
}
// Unabhängig von den Abrufen: Auch wenn einer hängt oder das Gerät schlief, verschwindet Unbestätigtes nach der Frist
function confirmed() {
  clearTimeout(expiry);
  expiry = setTimeout(forget, STALE_MS);
}
// Eindeutige Ablehnung (abgemeldet, kein Zugriff, Board gelöscht), keine bloße Störung und keine Bremse wegen zu vieler Anfragen
const refused = (e) => e.code === 'auth' || (e.status >= 400 && e.status < 500 && ![408, 425, 429].includes(e.status));

// Fläche des Ausschnitts: ein einzelner Frame genau, sonst alles mit etwas Rand
function areaOf(els, box) {
  if (box) return box;
  const b = unionRect(els.map((e) => elBounds(e, (id) => els.find((x) => x.id === id)))) || { x: 0, y: 0, w: 100, h: 100 };
  return { x: b.x - PAD, y: b.y - PAD, w: b.w + PAD * 2, h: b.h + PAD * 2 };
}

async function draw(a) {
  // Eigene Kennungen: Auf demselben Board gäbe es sie sonst doppelt
  const els = withNewIds(a.elements.map(safeEl).filter(Boolean));
  await iconsFor(els).catch(() => {});
  const board = boardBackground({ background: a.background });
  const { svg, viewBox } = renderSvgDocument(els, { bounds: areaOf(els, a.box), padding: 0, board, background: board || '#ffffff', look: { noVotes: true } });
  return { vb: viewBox, inner: svg.slice(svg.indexOf('</defs>') + 7, -6), url: URL.createObjectURL(new Blob([svg], { type: 'image/svg+xml' })) };
}

async function load(refs) {
  const asked = refs.map((ref) => ref + (store.get(ref)?.stand ? ':' + store.get(ref).stand : '')).join();
  const mine = round;
  const late = () => Object.assign(new Error('überholt'), { late: true });
  let limit;
  const { areas, later = [], again: anew } = await Promise.race([api(url(`?refs=${encodeURIComponent(asked)}`), { quiet: true }),
    new Promise((_, no) => (limit = setTimeout(() => no(late()), PATIENCE_MS)))]).finally(() => clearTimeout(limit));
  if (mine !== round) throw late();
  if (!expiry) confirmed();
  for (const ref of refs) {
    const a = Object.hasOwn(areas, ref) ? areas[ref] : null, old = store.get(ref);
    if (!a) {
      // Der Server nennt hier nur, was diese Person gerade noch sehen darf: Das Gezeigte bleibt, der neue Stand folgt
      if (later.includes(ref)) continue;
      // Nicht (mehr) zu sehen: Der Inhalt verschwindet sofort
      drop(ref);
      store.set(ref, { none: true });
      if (old && !old.none) redraw(ref);
      continue;
    }
    const about = { stand: a.stand, board: a.board, copy: a.copy };
    if (a.same) {
      Object.assign(old, about);
      continue;
    }
    // Lässt sich ein Ausschnitt nicht zeichnen, bleibt nur dieser ein Platzhalter
    const picture = a.big ? {} : await draw(a).catch((e) => (console.error('Synchronisierte Kopie nicht gezeichnet', e), { none: true }));
    const next = { ...about, eid: a.eid, big: !!a.big, ...picture };
    if (mine !== round) {
      if (next.url) URL.revokeObjectURL(next.url);
      throw late();
    }
    drop(ref);
    store.set(ref, next);
    redraw(ref);
  }
  // Während der Prüfung änderten sich Rechte: gleich noch einmal fragen
  if (anew) again = true;
  return later;
}

async function refresh() {
  clearTimeout(timer);
  running = true;
  again = false;
  let wait = EVERY_MS;
  try {
    const refs = [...new Set(copies().map((e) => e.syncRef))];
    for (const ref of [...store.keys()]) if (!refs.includes(ref)) drop(ref);
    for (let i = 0; i < refs.length; i += AT_ONCE) {
      let part = refs.slice(i, i + AT_ONCE);
      // Was nicht in eine Antwort passte, kommt mit der nächsten
      for (let n = 0; part.length && n < 60; n++) {
        const rest = await load(part);
        if (rest.length >= part.length) n += 10; // nichts Neues dabei: nicht endlos sofort weiterfragen
        part = rest;
      }
      if (part.length) wait = 5000;
    }
    if (refs.length) confirmed();
    else wait = 0;
  } catch (e) {
    if (refused(e)) forget();
    wait = 15000; // offline oder zu viele Anfragen: Bis zur Frist bleibt das Gezeigte stehen
  }
  running = false;
  if (again) soon(300);
  else if (wait) timer = setTimeout(() => (document.hidden ? (timer = 0) : refresh()), wait);
}

app.on('synced', () => soon());
app.on('loaded', () => copies().length && soon(0));
document.addEventListener('visibilitychange', () => !document.hidden && copies().length && !timer && soon());

/* ---------------- Zeichnen ---------------- */

// Für das Board: fertiges Bild. undefined: noch nie gefragt, dann gleich holen
app.syncedView = (ref) => {
  const s = store.get(ref);
  if (!s) soon();
  return s && !s.none ? s : null;
};
// Für Dateien und Druck: nur, was die Person aus dem Original auch kopieren darf
app.syncedExport = (ref) => {
  const s = store.get(ref);
  return s && s.copy && s.inner ? { inner: s.inner, vb: s.vb } : null;
};

/* ---------------- Anlegen ---------------- */

async function newCopy(ids) {
  const { ref } = await api(`/api/boards/${encodeURIComponent(app.boardId)}/synced`, { method: 'POST', body: { ids }, quiet: true });
  const one = ids.length === 1 ? getEl(ids[0]) : null, box = one?.type === 'frame' ? bounds(one) : null;
  const { w, h } = areaOf(collectForCopy(ids).filter((e) => e.type !== 'comment'), box);
  return makeElement('synced', 0, 0, { w: Math.max(40, Math.round(w)), h: Math.max(40, Math.round(h)), syncRef: ref });
}

const failed = (e) => toast(e.message, 6000);

async function insertHere(ids) {
  try {
    const el = await newCopy(ids);
    if (!app.viewOnly && placeElements([el], { select: true })) toast(T('Synchronisierte Kopie eingefügt. Sie folgt dem Original.'));
  } catch (e) {
    failed(e);
  }
}

async function copyForOther(ids) {
  try {
    const { layer, author, ...el } = await newCopy(ids);
    const text = CLIP_PREFIX + JSON.stringify({ from: app.boardId, els: [el] });
    let done = false;
    if (navigator.clipboard?.writeText) done = await navigator.clipboard.writeText(text).then(() => true, () => false);
    toast(done || copyViaField(text) ? T('Kopiert. Füge die synchronisierte Kopie auf dem anderen Board mit Strg+V ein.') : T('Der Browser hat das Kopieren nicht erlaubt.'), 6000);
  } catch (e) {
    failed(e);
  }
}

/* ---------------- Am Element ---------------- */

function openOriginal(id) {
  const s = store.get(getEl(id)?.syncRef);
  if (!s?.board) return void toast(T('Das Original ist für dich nicht verfügbar.'));
  openLink(`/board/${encodeURIComponent(s.board.id)}#el=${encodeURIComponent(s.eid)}`);
}

async function detach(id) {
  const ref = getEl(id)?.syncRef;
  if (!(await confirmDialog(T('Verbindung lösen?'), T('Aus der Kopie werden eigene Elemente in der Größe des Originals. Alle auf diesem Board sehen sie, auch wer das Original nicht öffnen darf. Spätere Änderungen am Original kommen hier nicht mehr an.'), T('Verbindung lösen')))) return;
  try {
    const { elements, box } = await api(url('/' + encodeURIComponent(ref)), { quiet: true });
    const el = getEl(id);
    if (!el || el.syncRef !== ref || app.viewOnly || isLocked(el)) return;
    const list = elements.map(safeEl).filter(Boolean), area = areaOf(list, box);
    const dx = Math.round(el.x + el.w / 2 - (area.x + area.w / 2)), dy = Math.round(el.y + el.h / 2 - (area.y + area.h / 2));
    // Reihenfolge des Originals, an der Stelle der Kopie. Der Bruchteil hält alles unter dem nächsthöheren Element.
    const made = withNewIds(list).map((e, i) => ({ ...translated(e, dx, dy), z: (el.z || 0) + (i + 1) / (list.length + 1), ...(el.layer ? { layer: el.layer } : {}), ...(e.type === 'sticky' ? { author: app.user.name || '' } : {}) }));
    // Fehlte danach etwas, wäre es verloren: Dann bleibt die Kopie lieber, wie sie ist
    if (globalThis.ElementLimits.fit(made).left) return void toast(T('Die Verbindung bleibt bestehen: Ein Text im Original ist zu lang, oder ein Element ist zu groß oder liegt zu weit außen.'), 8000);
    act(() => {
      // Linien an der Kopie bleiben, mit freiem Ende an derselben Stelle
      for (const c of [...app.els.values()].filter((e) => e.type === 'connector' && (e.from.id === id || e.to.id === id))) {
        const [free] = collectForCopy([c.id]);
        if (free) setEl({ ...c, from: c.from.id === id ? free.from : c.from, to: c.to.id === id ? free.to : c.to });
      }
      deleteEls([id]);
      addElements(made, { select: false });
    });
    setSelection(made.filter((e) => e.type !== 'connector').map((e) => e.id));
    toast(T('Verbindung gelöst'));
  } catch (e) {
    failed(e);
  }
}

app.on('openSynced', openOriginal);
app.on('ctxItems', (items, sel, { one }) => {
  if (one?.type === 'synced') {
    const s = store.get(one.syncRef);
    if (s?.board) items.push({ label: T('Zum Original'), icon: 'link', primary: true, onClick: () => openOriginal(one.id) });
    if (s?.copy && !s.big && !app.viewOnly && !isLocked(one)) items.push({ label: T('Verbindung lösen …'), icon: 'edit', onClick: () => detach(one.id) });
    return;
  }
  const ids = sel.filter((e) => !e.hidden && e.type !== 'comment').map((e) => e.id);
  if (app.guest || !app.canCopy || !ids.length || sel.every((e) => e.type === 'connector' || e.type === 'synced')) return;
  if (!app.viewOnly) items.push({ label: T('Als synchronisierte Kopie einfügen'), icon: 'copy', onClick: () => insertHere(ids) });
  items.push({ label: T('Synchronisierte Kopie für ein anderes Board'), icon: 'copy', onClick: () => copyForOther(ids) });
});
