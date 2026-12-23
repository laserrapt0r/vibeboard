// Bilder auf dem Board: Rahmen, runde Ecken und Kreis, ersetzen, auf Originalgröße bringen, Ausschnitt als Kopie, Einfügen über eine Webadresse
import { T } from './i18n.js';
import { h, api, toast, promptDialog, uid } from './util.js';
import { app, getEl, act, begin, commit, setEl, updateEl, addElements, bounds, selectedEls, isLocked, insertImageFile, nextZ } from './core.js';
import { popover, closePop, menu } from './menu.js';
import { colorPanel } from './ui.js';
import { imageFrame, BORDER_COLOR, IMAGE_LIMITS } from './render.js';
import { readImage, loadImage, redraw, isImageFile, IMAGE_ACCEPT } from './image-read.js';

const free = (el) => el?.type === 'image' && !app.viewOnly && !isLocked(el) && !el.hidden;
const targets = () => selectedEls().filter(free);
const refresh = () => app.emit('selection');

/* ---------------- Rahmen und Form ---------------- */

const LINE_COLORS = ['transparent', '#1a1a1a', '#868e96', '#ffffff', '#e03131', '#f08c00', '#2f9e44', '#1971c2', '#7048e8', '#e64980'];

// Regler für alle gewählten Bilder. Ein Zug ist ein Schritt für Rückgängig.
function slider(label, { min, max, step, unit, read, write }) {
  const value = read(targets()[0]);
  const text = (v) => `${v} ${unit}`;
  const out = h('output', {}, text(value));
  let open = false;
  const end = () => {
    if (!open) return;
    open = false;
    commit();
    refresh();
  };
  const range = h('input', { type: 'range', min, max, step, value, 'aria-label': label, 'aria-valuetext': text(value),
    oninput: () => {
      const v = Number(range.value);
      out.textContent = text(v);
      range.setAttribute('aria-valuetext', text(v));
      if (!open) {
        open = true;
        begin();
        document.addEventListener('pointerup', end, { once: true });
        document.addEventListener('pointercancel', end, { once: true });
      }
      for (const el of targets()) setEl({ ...el, ...write(v) });
    },
    onchange: end, onblur: end });
  return h('label', { class: 'opacity-row' }, label, range, out);
}

// Der Kreis nimmt die Mitte des Bildes. Mit eigenem Zuschnitt schrumpft der mit, sonst würde das Bild verzerrt.
export function round(el) {
  const s = Math.min(el.w, el.h);
  const c = el.crop;
  const patch = { mask: 'circle', x: el.x + (el.w - s) / 2, y: el.y + (el.h - s) / 2, w: s, h: s };
  if (c) patch.crop = { x: c.x + (c.w * (1 - s / el.w)) / 2, y: c.y + (c.h * (1 - s / el.h)) / 2, w: c.w * (s / el.w), h: c.h * (s / el.h) };
  return patch;
}

// Sichtbarer Teil eines Bildes. Ohne eigenen Zuschnitt füllt es seine Fläche, was übersteht, fehlt gleichmäßig an beiden Seiten.
export function visiblePart(el, nw, nh) {
  if (el.crop) return el.crop;
  const k = Math.max(el.w / nw, el.h / nh);
  const w = el.w / (k * nw), high = el.h / (k * nh);
  return !(w < 0.995 || high < 0.995) ? { x: 0, y: 0, w: 1, h: 1 } : { x: (1 - w) / 2, y: (1 - high) / 2, w, h: high };
}

// Neuer Zuschnitt next (Anteile des ganzen Bildes) als Feldänderung: Was zu sehen bleibt, bleibt an seiner Stelle. Ein Kreis bleibt ein Kreis.
export function cropped(el, next, nw, nh) {
  const had = visiblePart(el, nw, nh);
  const fullW = el.w / had.w, fullH = el.h / had.h;
  const patch = {
    crop: next.w > 0.995 && next.h > 0.995 ? undefined : next,
    x: el.x + (next.x - had.x) * fullW, y: el.y + (next.y - had.y) * fullH, w: fullW * next.w, h: fullH * next.h,
  };
  return el.mask === 'circle' ? { ...patch, ...round({ ...el, ...patch }) } : patch;
}

function setMask(on) {
  act(() => {
    for (const el of targets()) if ((el.mask === 'circle') !== on) updateEl(el.id, on ? round(el) : { mask: undefined });
  });
  refresh();
}

function openStyle(from) {
  // Jede Änderung baut die Leiste neu auf, dann fehlte der Knopf als Bezug für das nächste Fenster
  const place = from.getBoundingClientRect();
  const anchor = { getBoundingClientRect: () => place, contains: () => false };
  const first = targets()[0];
  if (!first) return toast(T('Gesperrte Elemente bleiben unverändert'));
  const shown = imageFrame(first)?.border ? first.borderColor || BORDER_COLOR : 'transparent';
  const none = (c) => c === 'transparent' || c === 'none';
  const color = h('button', { type: 'button', class: 'btn small', onclick: () => popover(anchor, colorPanel(shown, T('Rahmenfarbe'), LINE_COLORS, (c) => {
    act(() => targets().forEach((el) => updateEl(el.id, none(c) ? { borderColor: undefined, borderWidth: undefined, borderOpacity: undefined } : { borderColor: c, borderWidth: el.borderWidth || 4 })));
    refresh();
  }), { placement: 'top' }) }, h('span', { class: 'color-dot' + (none(shown) ? ' transparent' : ''), style: { background: none(shown) ? '' : shown } }), T('Rahmenfarbe'));
  const circle = h('input', { type: 'checkbox', checked: first.mask === 'circle', onchange: () => setMask(circle.checked) });
  popover(anchor, h('div', { class: 'image-style' }, h('div', { class: 'pop-title' }, T('Rahmen und Form')), color,
    slider(T('Rahmenstärke'), { min: 0, max: IMAGE_LIMITS.borderWidth[1], step: 1, unit: 'px', read: (el) => Math.round(el.borderWidth || 0), write: (v) => ({ borderWidth: v || undefined }) }),
    slider(T('Deckkraft des Rahmens'), { min: 10, max: 100, step: 5, unit: '%', read: (el) => Math.round((el.borderOpacity ?? 1) * 100), write: (v) => ({ borderOpacity: v < 100 ? v / 100 : undefined }) }),
    slider(T('Runde Ecken'), { min: 0, max: 200, step: 2, unit: 'px', read: (el) => Math.min(200, Math.round(el.radius || 0)), write: (v) => ({ radius: v || undefined }) }),
    h('label', { class: 'check' }, circle, T('Als Kreis zuschneiden'))), { placement: 'top' });
  setTimeout(() => color.focus(), 0);
  return undefined;
}

/* ---------------- Größe ---------------- */

const MAX_SIDE = 20000, MIN_SIDE = 8;

// Bildpunkte des gespeicherten Bildes je Board-Einheit und die Breite bei 100 %
async function scaleOf(el) {
  const img = await loadImage(el.src);
  const nw = img.naturalWidth || 300, nh = img.naturalHeight || 150;
  const now = el.crop ? el.w / (el.crop.w * nw) : Math.max(el.w / nw, el.h / nh);
  return { img, nw, nh, now, full: el.origW || nw };
}

async function scaleTo(percent) {
  const list = targets();
  const known = new Map();
  for (const el of list) await scaleOf(el).then((s) => known.set(el.id, { src: el.src, s }), () => {});
  let capped = false;
  act(() => {
    for (const { id } of list) {
      const el = getEl(id), k = known.get(id);
      // Während des Ladens kann das Bild gesperrt, gelöscht oder ersetzt worden sein
      if (!free(el) || !k || k.src !== el.src) continue;
      const now = el.crop ? el.w / (el.crop.w * k.s.nw) : Math.max(el.w / k.s.nw, el.h / k.s.nh);
      const want = ((percent / 100) * (el.origW || k.s.nw)) / k.s.nw / now;
      const f = Math.max(MIN_SIDE / Math.min(el.w, el.h), Math.min(MAX_SIDE / Math.max(el.w, el.h), want));
      if (!Number.isFinite(f) || f <= 0) continue;
      if (Math.abs(f - want) > 1e-6) capped = true;
      updateEl(id, { x: el.x + (el.w * (1 - f)) / 2, y: el.y + (el.h * (1 - f)) / 2, w: el.w * f, h: el.h * f });
    }
  });
  if (capped) toast(T('Die Größe ist begrenzt: Mehr geht auf dem Board nicht.'));
  if (!known.size) toast(T('Bild konnte nicht gelesen werden'));
  refresh();
}

async function openScale(anchor) {
  const [first] = targets();
  if (!first) return toast(T('Gesperrte Elemente bleiben unverändert'));
  const s = await scaleOf(first).catch(() => null);
  if (!s) return toast(T('Bild konnte nicht gelesen werden'));
  const now = Math.round((s.now * s.nw * 100) / s.full);
  menu(anchor, [
    { header: T`Zurzeit ${now} % der Originalgröße` },
    ...[100, 150, 200, 300].map((p) => ({ label: `${p} %`, checked: now === p, onClick: () => scaleTo(p) })),
    { label: T('Anderer Wert …'), icon: 'edit', onClick: async () => {
      const v = await promptDialog(T('Bild skalieren'), T('Größe in Prozent der Originalgröße (1 bis 1000)'), String(now));
      if (v === null) return;
      const p = Number(String(v).replace(',', '.').replace('%', '').trim());
      if (!(p >= 1 && p <= 1000)) return toast(T('Bitte gib eine Zahl von 1 bis 1000 ein.'));
      scaleTo(p);
    } },
  ]);
  return undefined;
}

/* ---------------- Ersetzen ---------------- */

const picker = h('input', { type: 'file', accept: IMAGE_ACCEPT, style: { display: 'none' } });
document.body.append(picker);
let replacing = null;
picker.addEventListener('change', () => {
  const [file] = picker.files, id = replacing;
  picker.value = '';
  replacing = null;
  if (file && id) replaceImage(id, file);
});

/** Tauscht nur den Inhalt: Stelle, Breite, Gestaltung, Verbinder und Kommentare hängen am Element und bleiben */
export async function replaceImage(id, file) {
  if (!isImageFile(file)) return toast(T('Bitte wähle ein Bild aus.'));
  let pic;
  try {
    pic = await readImage(file);
  } catch (e) {
    return toast(e.message, 6000);
  }
  const el = getEl(id);
  if (!el) return toast(T('Dieses Element gibt es nicht mehr.'));
  if (!free(el)) return toast(T('Gesperrte Elemente bleiben unverändert'));
  act(() => updateEl(id, { src: pic.src, name: file.name, h: el.mask === 'circle' ? el.h : Math.max(MIN_SIDE, Math.min(MAX_SIDE, (el.w * pic.h) / pic.w)), crop: undefined, fileRef: undefined, origW: pic.origW }));
  refresh();
  return toast(el.alt ? T('Bild ersetzt. Prüfe, ob die Bildbeschreibung noch passt.') : T('Bild ersetzt'), 5000);
}

/* ---------------- Ausschnitt als Kopie ---------------- */

const typeOf = (el) => /^data:(image\/[a-z+]+)/i.exec(el.src || '')?.[1].toLowerCase().replace('jpg', 'jpeg');
// Bewegte Bilder und SVG lassen sich nicht neu zeichnen, ohne sie zu verändern: Dort bleibt es beim Ausblenden
export const canRedraw = (el) => !['image/gif', 'image/svg+xml'].includes(typeOf(el));

/** Schneidet das Bild auf next zu und entfernt den Rest aus den Bilddaten. Ein Schritt für Rückgängig. */
export async function trimImage(id, next) {
  const first = getEl(id);
  if (!first) return toast(T('Dieses Element gibt es nicht mehr.'));
  let s, part, patch;
  try {
    s = await scaleOf(first);
    patch = cropped(first, next, s.nw, s.nh);
    part = redraw(s.img, typeOf(first), visiblePart({ ...first, ...patch }, s.nw, s.nh));
  } catch (e) {
    return toast(e.message, 6000);
  }
  // Während des Lesens kann das Bild ersetzt, verschoben oder gesperrt worden sein
  const el = getEl(id);
  if (!el) return toast(T('Dieses Element gibt es nicht mehr.'));
  if (!free(el)) return toast(T('Gesperrte Elemente bleiben unverändert'));
  if (el.src !== first.src) return toast(T('Das Bild hat sich inzwischen geändert. Versuche es noch einmal.'));
  patch = cropped(el, next, s.nw, s.nh);
  const box = visiblePart({ ...el, ...patch }, s.nw, s.nh);
  if (JSON.stringify(box) !== JSON.stringify(visiblePart({ ...first, ...cropped(first, next, s.nw, s.nh) }, s.nw, s.nh))) return toast(T('Das Bild hat sich inzwischen geändert. Versuche es noch einmal.'));
  if (box.w > 0.995 && box.h > 0.995) {
    act(() => updateEl(id, patch));
    return refresh(); // nichts zu entfernen, die Bilddaten bleiben unberührt
  }
  const full = s.full * box.w;
  act(() => updateEl(id, { ...patch, src: part.src, crop: undefined, fileRef: undefined, origW: Math.abs(full - part.width) > 0.5 ? full : undefined }));
  refresh();
  return toast(T('Der Rest des Bildes ist entfernt'));
}

/** Legt den Ausschnitt box (Anteile des ganzen Bildes) als eigenes Bild neben das Original */
export async function cutOut(id, box) {
  let el = getEl(id);
  if (!el) return toast(T('Dieses Element gibt es nicht mehr.'));
  let s;
  try {
    s = await scaleOf(el);
  } catch (e) {
    return toast(e.message);
  }
  const origin = el.src;
  // Wirklich ausschneiden: Der Rest des Bildes soll nicht in der Kopie stecken. Bewegte Bilder und SVG behalten dafür nur den Zuschnitt.
  let part = { src: origin, crop: box };
  if (canRedraw(el)) {
    try {
      part = redraw(s.img, typeOf(el), box);
    } catch (e) {
      return toast(e.message);
    }
  }
  el = getEl(id);
  if (!el || app.viewOnly) return undefined;
  const w = Math.max(1, s.now * s.nw * box.w), high = Math.max(1, s.now * s.nh * box.h);
  const full = s.full * (part.crop ? 1 : box.w);
  const b = bounds(el);
  addElements([{ id: uid(), type: 'image', z: nextZ(), x: b.x + b.w + 24, y: b.y, w, h: high, src: part.src, name: el.name, author: app.user.name || '',
    ...(part.crop ? { crop: box, ...(el.origW ? { origW: el.origW } : {}) } : Math.abs(full - part.width) > 0.5 ? { origW: full } : {}) }]);
  return toast(part.crop ? T('Der Ausschnitt liegt als eigenes Bild daneben. Es enthält weiter das ganze Bild und blendet den Rest nur aus.') : T('Der Ausschnitt liegt als eigenes Bild daneben'), part.crop ? 8000 : undefined);
}

/* ---------------- Webadresse ---------------- */

let loading = false;
app.on('insertFromUrl', async (at = null) => {
  if (loading) return toast(T('Es wird schon eine Adresse geladen.'));
  const url = await promptDialog(T('Über Webadresse einfügen'), T('Adresse eines Bildes oder Dokuments (http oder https). Der Server lädt die Datei und prüft sie.'), 'https://');
  if (!url || !/^https?:\/\/\S/i.test(url.trim())) return url === null ? undefined : toast(T('Bitte gib eine gültige Adresse an.'));
  loading = true;
  toast(T('Die Datei wird geladen und geprüft …'), 3000);
  try {
    const r = await api(`/api/boards/${encodeURIComponent(app.boardId)}/url-import`, { method: 'POST', body: { url: url.trim() } });
    if (r.kind === 'file') return app.emit('fileStored', r, at);
    const bytes = Uint8Array.from(atob(r.data), (c) => c.charCodeAt(0));
    const ext = r.type === 'jpeg' ? 'jpg' : r.type;
    const name = /\.[a-z0-9]{2,5}$/i.test(r.name) ? r.name : `${r.name}.${ext}`;
    return insertImageFile(new File([bytes], name, { type: 'image/' + r.type }), at);
  } catch (e) {
    return toast(e.message, 6000);
  } finally {
    loading = false;
  }
});

/* ---------------- Kontextleiste ---------------- */

app.on('ctxItems', (items, sel, { one }) => {
  if (app.viewOnly || !sel.length || !sel.every((e) => e.type === 'image' && e.src) || !sel.some(free)) return;
  items.push({ label: T('Rahmen und Form'), icon: 'imageFrame', group: 'format', primary: true, onClick: openStyle });
  items.push({ label: T('Auf Originalgröße skalieren'), icon: 'fit', group: 'arrange', onClick: openScale });
  if (one) items.push({ label: T('Bild ersetzen …'), icon: 'swap', onClick: () => {
    closePop();
    replacing = one.id;
    picker.click();
  } });
});
