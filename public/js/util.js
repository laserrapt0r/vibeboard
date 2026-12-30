import { T, LOCALE } from './i18n.js';
import { sha256 } from './sha256.js';
// Allgemeine Hilfsfunktionen

export const SVGNS = 'http://www.w3.org/2000/svg';
export const FONT = "'Helvetica Neue', Helvetica, Arial, sans-serif";

// Schriftarten zur Wahl, ohne Angabe gilt FONT. Es sind Schriften des Geräts mit einer allgemeinen Familie als letztem Glied: Exporte
// brauchen so keine eingebettete Schriftdatei, und Messung, Anzeige und Bild verwenden auf einem Gerät immer dieselbe.
// Gleiche Schlüssel in lib/sanitize.js. office: Name in PowerPoint und Visio.
export const FONTS = {
  serif: { css: "Georgia, 'Times New Roman', 'Liberation Serif', serif", office: 'Georgia' },
  mono: { css: "'Courier New', 'Liberation Mono', Courier, monospace", office: 'Courier New' },
};
export const FONT_TYPES = new Set(['sticky', 'shape', 'text', 'card']);
/** Gültige Schriftart eines Elements, sonst '' */
export const fontOf = (el) => (el && typeof el.font === 'string' && FONT_TYPES.has(el.type) && Object.hasOwn(FONTS, el.font) ? el.font : '');
export const fontStack = (font) => (font ? FONTS[font].css : FONT);
export const officeFont = (font) => (font ? FONTS[font].office : 'Arial');

// Schlüssel vom Server für alle ohne Bearbeitungsrecht: Sie dürfen nur Kennungen vergeben, die sonst niemand bilden kann (siehe ownId in lib/boards.js)
let idKey = null;
export const setIdKey = (key) => {
  idKey = key || null;
};

export function uid() {
  const a = new Uint8Array(9);
  crypto.getRandomValues(a);
  const id = btoa(String.fromCharCode(...a)).replace(/\+/g, '-').replace(/\//g, '_');
  // Alle Kennungen haben dieselbe Form: Sonst verriete sie im anonymen Modus, ob ein Beitrag von einem Gast stammt
  const tail = idKey ? sha256(`${idKey}:${id}`).slice(0, 16)
    : [...crypto.getRandomValues(new Uint8Array(8))].map((b) => b.toString(16).padStart(2, '0')).join('');
  return `g${id}${tail}`;
}

/**
 * Gehört der Tastendruck zu einer laufenden Silbenkomposition (etwa Japanisch)? Safari beendet sie schon vor dem Enter, das sie bestätigt;
 * dort verrät es nur noch der Tastencode 229.
 */
export const composing = (e) => e.isComposing || e.keyCode === 229;

export const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

// Schriftgröße in Pixeln. Ältere Boards können größere Werte enthalten, der Server lässt keine mehr durch (MAX_FONT_SIZE in lib/sanitize.js).
export const MAX_FONT_SIZE = 128;
// Längste Bildbeschreibung (Alternativtext); gleicher Wert in lib/sanitize.js
export const MAX_ALT = 1000;
export function fontPx(v, fallback = 16) {
  const n = Number(v);
  return Number.isFinite(n) && n ? clamp(n, 1, MAX_FONT_SIZE) : fallback;
}

export function esc(s) {
  return String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

export function debounce(fn, ms) {
  let t;
  return (...a) => {
    clearTimeout(t);
    t = setTimeout(() => fn(...a), ms);
  };
}

export function throttle(fn, ms) {
  let last = 0, t = null, lastArgs;
  return (...a) => {
    lastArgs = a;
    const now = performance.now();
    if (now - last >= ms) {
      last = now;
      fn(...a);
    } else if (!t) {
      t = setTimeout(() => {
        t = null;
        last = performance.now();
        fn(...lastArgs);
      }, ms - (now - last));
    }
  };
}

export const clone = (o) => (o == null ? o : JSON.parse(JSON.stringify(o)));

/* ---------------- Farben ---------------- */

/* ---------------- Designvorgaben der Installation ---------------- */

let designState = {};
export const design = () => designState;

function shades(hex) {
  const n = parseInt(hex.slice(1), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

// Akzent als Schrift so weit abdunkeln, dass er auf hellem Grund lesbar bleibt
function readableAccent(hex) {
  let c = shades(hex);
  const lum = (v) => {
    const [r, g, b] = v.map((x) => {
      const s = x / 255;
      return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
    });
    return 0.2126 * r + 0.7152 * g + 0.0722 * b;
  };
  for (let i = 0; i < 40 && 1.05 / (lum(c) + 0.05) < 5.6; i++) c = c.map((x) => Math.round(x * 0.92));
  return `rgb(${c.join(', ')})`;
}

function replaceList(list, values) {
  if (values && values.length) list.splice(0, list.length, ...values);
}

function applyDesign(d) {
  designState = d || {};
  const accent = designState.accent;
  if (accent) {
    const root = document.documentElement.style;
    root.setProperty('--accent', accent);
    root.setProperty('--accent-soft-light', `rgba(${shades(accent).join(', ')}, 0.12)`);
    root.setProperty('--accent-text-light', readableAccent(accent));
    root.setProperty('--on-accent', readableOn(accent));
  }
  replaceList(PALETTE, designState.palette && ['transparent', ...designState.palette]);
  replaceList(STICKY_COLORS, designState.stickyColors);
}

/* ---------------- Eigenes Erscheinungsbild ---------------- */

let brandLogo = null, brandName = '';

// Eine Fläche, die sich vom Hintergrund kaum abhebt, bekommt einen Rand mit mindestens 3:1 dazu; sonst bleibt es bei ihrer eigenen Farbe
function edgeFor(hex, ground) {
  const base = luminance(ground), to = base > 0.5 ? 0 : 255;
  let c = shades(hex);
  const hexOf = () => '#' + c.map((x) => Math.round(x).toString(16).padStart(2, '0')).join('');
  for (let i = 0; i < 40 && contrastRatio(luminance(hexOf()), base) < 3; i++) c = c.map((x) => x + (to - x) * 0.08);
  return hexOf();
}

function applyColors(accent, header) {
  const root = document.documentElement.style;
  if (accent) {
    root.setProperty('--accent-edge-light', edgeFor(accent, '#ffffff'));
    root.setProperty('--accent-edge-dark', edgeFor(accent, '#2a2b31'));
  }
  if (header) {
    root.setProperty('--header-bg', header);
    root.setProperty('--header-text', readableOn(header));
    document.body.classList.add('branded-header');
  }
}

/** Setzt das Logo der Installation an die Stelle des mitgelieferten Zeichens; ohne Logo ändert sich nichts */
export function applyBrand(root = document) {
  if (!brandLogo) return;
  for (const el of root.querySelectorAll('.dash-brand, .auth-brand, .icon-btn.brand')) {
    if (el.querySelector('.brand-logo')) continue;
    // Das Logo ersetzt Zeichen und Namen; eine eigene Überschrift wie „Administration“ bleibt stehen
    const text = el.querySelector('span');
    if (text && ['vibeboard', brandName].includes(text.textContent)) text.remove();
    el.querySelector('svg')?.replaceWith(h('img', { class: 'brand-logo', src: brandLogo, alt: brandName }));
  }
}

// off | ask | always; undefined, solange die Antwort aussteht. Kam keine, wird lieber einmal zu oft gefragt.
let foreignLinks;
export const linkWarning = () => foreignLinks;

function applyConfig(c) {
  foreignLinks = ['off', 'ask', 'always'].includes(c.linkWarning) ? c.linkWarning : 'ask';
  applyDesign(c.design);
  applyColors(designState.accent, c.branding?.headerColor);
  brandLogo = c.branding?.logo || null;
  brandName = c.siteName || 'vibeboard';
  applyBrand();
}

export const designReady = fetch('/api/config', { credentials: 'same-origin' }).then((r) => r.json()).then(applyConfig).catch(() => (foreignLinks ??= 'ask'));

/* ---------------- Untätigkeit ---------------- */

// Was idle.js von der Seite wissen muss: Liegt Ungespeichertes vor, wie hält man die Echtzeit an, welche Fenster gehören noch dazu?
// edited: Felder, in die etwas eingegeben wurde
export const idleHooks = { unsaved: [], pause: [], resume: [], watched: [], edited: new Set() };
let tracking = false;
export function trackEdits() {
  if (!tracking) document.addEventListener('input', (e) => e.target instanceof Element && idleHooks.edited.add(e.target), true);
  tracking = true;
}
let idle = null, idleLoading = false, idleOver = false;

/** Nennt der Server eine Leerlaufgrenze, übernimmt idle.js das Melden und Warnen; ohne Grenze wird es nie geladen */
export function noteIdle(r) {
  const note = r.headers?.get('X-Vibeboard-Idle') || '';
  if (r.status !== 401) idleOver = false; // etwa wieder angemeldet in einem anderen Tab
  // Der Server sagt selbst, dass diese Sitzung wegen Untätigkeit zu Ende ist
  if (r.status === 401 && note.startsWith('ended')) return endIdle(note === 'ended;guest');
  const m = /^(\d+);(\d+)$/.exec(note);
  if (!m) return;
  if (idle) return idle.update(Number(m[1]), Number(m[2]));
  if (idleLoading) return;
  idleLoading = true;
  import('./idle.js').then((mod) => {
    idle = mod;
    mod.start(Number(m[1]), Number(m[2]), person && { userId: person.id, guest: person.guest });
  }).catch(() => (idleLoading = false));
}

/** Der Server hat die Sitzung wegen Untätigkeit beendet */
export function endIdle(guest) {
  idleOver = true;
  // Die Anmelde- und Gastseiten erklären es selbst
  if (/^\/(login|g)(\/|$)/.test(location.pathname)) return;
  if (idle?.signedOut(true)) return;
  forgetBoards();
  // Einladungs- und Vorlagenlinks brauchen ohnehin ein Konto
  location.href = guest && !/^\/(join|use)$/.test(location.pathname) ? '/g/beendet?idle=1' : '/login?idle=1&next=' + afterLogin();
}

/* Ein offenes Board gehört der Person, für die es geladen wurde. Meldet sich im selben Browser jemand anderes an, lehnt der Server Anfragen
   ab, die noch die erste Person nennen (X-Vibeboard-User), und der Inhalt wird verdeckt. */
let person = null; // { id, guest }
export function setPerson(p) {
  person = p;
  trackEdits();
}
export const personHeader = () => (person ? { 'X-Vibeboard-User': person.id } : {});
export function otherUser() {
  if (!person) return;
  // Sofort, noch bevor idle.js geladen ist: Ab hier geht nichts mehr hinaus und kommt nichts mehr herein
  for (const fn of idleHooks.pause) fn();
  import('./idle.js').then((mod) => mod.otherPerson({ userId: person.id, guest: person.guest })).catch(() => location.replace('/'));
}

/** Die Sitzung endete aus einem anderen Grund als Untätigkeit: abgemeldet in einem anderen Tab, Kennwort geändert, Höchstdauer erreicht.
    Mit Ungespeichertem bleibt die Seite verdeckt stehen, bis dieselbe Person wieder da ist, sonst geht es zur Anmeldung. */
export function sessionOver() {
  if (idleOver || leaving) return;
  const who = person && { userId: person.id, guest: person.guest };
  import('./idle.js').then((mod) => mod.over(who)).catch(() => (location.href = '/login?next=' + afterLogin()));
}

/** Steht in diesem Feld etwas Eigenes, das noch nirgends gespeichert ist? data-passing: Suchfelder und Kennwörter, sie zählen nie */
export const filled = (el) => el.isConnected && !('passing' in el.dataset) && !['search', 'password', 'checkbox', 'radio'].includes(el.type)
  && (el.isContentEditable ? !!el.textContent.trim() : 'defaultValue' in el && el.value !== el.defaultValue && !!el.value.trim());

/** Angefangene Texte in offenen Dialogen */
export const dialogTexts = () => [...idleHooks.edited].filter((el) => (el.tagName === 'TEXTAREA' || (el.tagName === 'INPUT' && ['text', 'url', 'email'].includes(el.type))) && filled(el) && el.closest('.modal-back')).map((el) => el.value);

/** Eingaben in einem weiteren Fenster (Vortragsfenster) zählen ebenfalls als Tätigkeit */
export function watchActivity(doc) {
  if (idleHooks.watched.includes(doc)) return;
  idleHooks.watched = [doc];
  idle?.watch(doc);
}

export const STICKY_COLORS = [
  '#fff9b1', '#f5d128', '#d5f692', '#c9df56', '#93d275', '#67c6c0',
  '#a6ccf5', '#6cd8fa', '#c9b2e8', '#ffcee0', '#f99fb1', '#ff9d48',
  '#ffffff', '#e6e6e6', '#9e9e9e', '#2b2b2b',
];

export const PALETTE = [
  'transparent', '#ffffff', '#e6e6e6', '#9e9e9e', '#4d4d4d', '#1a1a1a',
  '#fff9b1', '#f5d128', '#ff9d48', '#f16c7f', '#ef4444', '#c9b2e8',
  '#8b5cf6', '#a6ccf5', '#4262ff', '#2d9bf0', '#67c6c0', '#12b886',
  '#93d275', '#2f9e44', '#ffcee0', '#e64980', '#d4a373', '#7c4a1e',
];

// Bezugsfarben für Namen: Auch Farben aus dem Design bekommen so den Namen der nächstliegenden Farbe
const COLOR_NAMES = () => [
  ['#ffffff', T('Weiß')], ['#e6e6e6', T('Hellgrau')], ['#9e9e9e', T('Grau')], ['#4d4d4d', T('Dunkelgrau')], ['#1a1a1a', T('Schwarz')],
  ['#fff9b1', T('Hellgelb')], ['#f5d128', T('Gelb')], ['#f59f00', T('Goldgelb')], ['#ff9d48', T('Orange')], ['#f08c00', T('Dunkelorange')],
  ['#ffcee0', T('Hellrosa')], ['#f99fb1', T('Rosa')], ['#f16c7f', T('Korallenrot')], ['#ef4444', T('Rot')], ['#c92a2a', T('Dunkelrot')], ['#e64980', T('Pink')],
  ['#c9b2e8', T('Flieder')], ['#8b5cf6', T('Violett')], ['#5f3dc4', T('Dunkelviolett')],
  ['#a6ccf5', T('Hellblau')], ['#6cd8fa', T('Himmelblau')], ['#2d9bf0', T('Azurblau')], ['#4262ff', T('Blau')], ['#364fc7', T('Dunkelblau')],
  ['#67c6c0', T('Türkis')], ['#1098ad', T('Petrol')], ['#12b886', T('Smaragdgrün')],
  ['#d5f692', T('Limettengrün')], ['#c9df56', T('Gelbgrün')], ['#93d275', T('Hellgrün')], ['#2f9e44', T('Grün')], ['#5c940d', T('Olivgrün')],
  ['#d4a373', T('Sandbraun')], ['#7c4a1e', T('Braun')],
];
// Zeichen für Notizfarben, damit sie auch ohne Farbsehen zu unterscheiden sind: acht Formen, gefüllt und als Umriss, in der Reihenfolge der Palette
const polar = (n, r, turn = 0) => Array.from({ length: n }, (_, i) => {
  const a = ((i + turn) / n) * 2 * Math.PI - Math.PI / 2, d = Array.isArray(r) ? r[i % r.length] : r;
  return `${(10 + d * Math.cos(a)).toFixed(1)},${(10 + d * Math.sin(a)).toFixed(1)}`;
}).join(' ');
const PLUS = '7,2 13,2 13,7 18,7 18,13 13,13 13,18 7,18 7,13 2,13 2,7 7,7';
const SIGN_SHAPES = [
  '<circle cx="10" cy="10" r="7.5"/>', '<rect x="3" y="3" width="14" height="14"/>', '<path d="M10 2.5 18 17H2z"/>', '<path d="M10 1.5 18.5 10 10 18.5 1.5 10z"/>',
  `<polygon points="${polar(10, [9, 4])}"/>`, `<polygon points="${PLUS}"/>`, `<polygon points="${PLUS}" transform="rotate(45 10 10)"/>`, `<polygon points="${polar(6, 8.5)}"/>`,
];

/** Zeichen einer Notizfarbe als SVG in einem Feld von 20 × 20. Andere als die angebotenen Farben tragen das der ähnlichsten mit einem Strich darunter. */
export function colorSign(fill, ink) {
  const key = String(fill).toLowerCase();
  let i = STICKY_COLORS.findIndex((c) => c.toLowerCase() === key);
  const exact = i >= 0;
  if (!exact) i = /^#[0-9a-f]{6}$/.test(key) ? nearestColor(key, STICKY_COLORS) : 0;
  const filled = Math.floor(i / SIGN_SHAPES.length) % 2 === 0;
  return `<g fill="${filled ? ink : 'none'}" stroke="${ink}" stroke-width="1.8" stroke-linejoin="round">${SIGN_SHAPES[i % SIGN_SHAPES.length]}</g>` +
    (exact && i < SIGN_SHAPES.length * 2 ? '' : `<rect x="2" y="21" width="16" height="2" fill="${ink}"/>`);
}

const rgbOf = (c) => [1, 3, 5].map((i) => parseInt(c.slice(i, i + 2), 16));

export function colorName(c) {
  if (!c || c === 'transparent') return T('Keine Füllung');
  if (!/^#[0-9a-f]{6}$/i.test(c)) return c;
  const names = COLOR_NAMES();
  return names[nearestColor(c, names.map(([hex]) => hex))][1];
}

// Stelle der ähnlichsten Farbe
function nearestColor(c, list) {
  const [r, g, b] = rgbOf(c);
  let best = 0, dist = Infinity;
  for (const [i, hex] of list.entries()) {
    if (!/^#[0-9a-f]{6}$/i.test(hex)) continue;
    const [x, y, z] = rgbOf(hex);
    // Das Auge trennt Grün am feinsten, Blau am gröbsten
    const d = 2 * (r - x) ** 2 + 4 * (g - y) ** 2 + 3 * (b - z) ** 2;
    if (d < dist) {
      dist = d;
      best = i;
    }
  }
  return best;
}

export const USER_COLORS = ['#e64980', '#4262ff', '#12b886', '#f59f00', '#7048e8', '#f03e3e', '#1098ad', '#5c940d', '#d6336c', '#364fc7'];

export function luminance(hex) {
  if (!hex || hex === 'transparent' || hex[0] !== '#') return 1;
  let h = hex.slice(1);
  if (h.length === 3) h = h.split('').map((c) => c + c).join('');
  const n = parseInt(h, 16);
  const ch = [(n >> 16) & 255, (n >> 8) & 255, n & 255].map((v) => {
    v /= 255;
    return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * ch[0] + 0.7152 * ch[1] + 0.0722 * ch[2];
}

// Kontrast zweier Leuchtdichten (siehe luminance)
export const contrastRatio = (a, b) => (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);

// Die Farbe mit dem höheren Kontrast
export const contrastText = (bg) => {
  const l = luminance(bg);
  return contrastRatio(l, 1) > contrastRatio(l, luminance('#1a1a1a')) ? '#ffffff' : '#1a1a1a';
};

// Schrift und Linien direkt auf der Fläche des Boards: Reicht die automatische Farbe auf mittleren Tönen nicht (4,5 : 1), gilt reines Schwarz oder Weiß
export const inkOn = (bg) => {
  const c = contrastText(bg), l = luminance(bg);
  return contrastRatio(l, luminance(c)) >= 4.5 ? c : contrastRatio(l, 0) > contrastRatio(l, 1) ? '#000000' : '#ffffff';
};
// Titel über Frames: gedämpft, solange das lesbar bleibt
export const titleInkOn = (bg) => ['#6b6b6b', '#a9adb5'].find((c) => contrastRatio(luminance(bg), luminance(c)) >= 4.5) || inkOn(bg);
// Hintergrundfarbe eines Boards, wie der Server sie speichert (cleanBackground in lib/board-config.js); null ohne eigene
export const boardBackground = (session) => (/^#[0-9a-f]{6}$/i.test(session?.background) ? session.background : null);
// Rasterpunkte: deutlich genug, ohne sich vorzudrängen
export const gridOn = (bg) => blend(inkOn(bg), bg, 0.28);

const rgb = (c) => {
  const m = /^#([0-9a-f]{3,4}|[0-9a-f]{6}|[0-9a-f]{8})$/i.exec(c || '');
  if (m) return (m[1].length < 6 ? [...m[1]].map((d) => d + d).join('') : m[1]).slice(0, 6).match(/../g).map((d) => parseInt(d, 16));
  const f = /^rgba?\(\s*([\d.]+)\s*,\s*([\d.]+)\s*,\s*([\d.]+)/i.exec(c || '');
  return f && [1, 2, 3].map((i) => Math.min(255, Number(f[i])));
};

/** Farbe, die zu sehen ist, wenn fill mit der Deckkraft a (0 … 1) über under liegt */
export function blend(fill, under, a) {
  const f = rgb(fill), u = rgb(under);
  if (!f || !u) return fill;
  return '#' + f.map((v, i) => Math.round(v * a + u[i] * (1 - a)).toString(16).padStart(2, '0')).join('');
}

/* ---------------- Textmessung & Umbruch ---------------- */

const mctx = document.createElement('canvas').getContext('2d');
const mcache = new Map();
// Ab dieser Länge wird nicht mehr gemerkt und nicht mehr Wort für Wort gemessen: Beides wüchse mit dem Quadrat der Länge
const LONG = 300;
// So viele Zeichen eines Texts zeichnet der Browser höchstens. Mehr nimmt auch der Server nicht mehr an (element-limits.js), ältere Boards enthalten es noch.
const MAX_DRAWN = 100000;

export function measure(text, size, bold, italic, font = '') {
  const short = text.length <= LONG;
  const key = short ? `${size}|${bold ? 1 : 0}${italic ? 1 : 0}${font}|${text}` : '';
  let w = short ? mcache.get(key) : undefined;
  if (w === undefined) {
    mctx.font = `${italic ? T('italic ') : ''}${bold ? T('bold ') : ''}${size}px ${fontStack(font)}`;
    w = mctx.measureText(text).width;
    if (!short) return w;
    if (mcache.size > 20000) mcache.clear();
    mcache.set(key, w);
  }
  return w;
}

const wholeChars = (s) => s.replace(/[\ud800-\udbff]$/, '');

/** Text zum Zeichnen: Überlanges endet mit „…“. Gespeichert bleibt der ganze Text. */
export const drawn = (text, max = MAX_DRAWN) => (text.length > max + 1 ? wholeChars(text.slice(0, max)) + '…' : text);

// Größte Zahl von lo bis hi, für die ok gilt. lo gilt immer, und wo ok einmal scheitert, scheitert es auch dahinter.
function reach(lo, hi, ok) {
  let bad = hi + 1;
  for (let step = 1; lo + step < bad; step *= 2) {
    if (ok(lo + step)) lo += step;
    else bad = lo + step;
  }
  while (bad - lo > 1) {
    const mid = Math.floor((lo + bad) / 2);
    if (ok(mid)) lo = mid;
    else bad = mid;
  }
  return lo;
}

/** Text so weit kürzen, bis fits(Text) gilt, mit „…“ am Ende. Weniger als min Zeichen werden es nie, auch wenn sie nicht passen. */
export function shorten(text, fits, min = 1) {
  const n = text.length;
  if (n <= min || (n <= LONG && fits(text))) return text;
  const cut = (k) => wholeChars(text.slice(0, k)) + '…';
  const k = reach(min - 1, n - 2, (i) => fits(cut(i)));
  return n > LONG && k === n - 2 && fits(text) ? text : cut(k);
}

/** Wie shorten, nur bleibt das Ende stehen: So viele Zeichen vom Schluss, wie passen, mindestens min */
export const shortenStart = (text, fits, min = 1) => (text.length <= min || fits(text) ? text : text.slice(-reach(min, text.length - 1, (n) => fits(text.slice(-n)))));

// Wörter dürfen nach einem Bindestrich umbrechen („KI-|Zusammenfassung“)
const chunksOf = (para) => para.split(' ').flatMap((word, i) => word.split(/(?<=-)(?=.)/).map((t, k) => ({ t, sp: i > 0 && k === 0 })));

// Einen Absatz (Stellen from bis to im Text) umbrechen. width(a, b) misst eine Stelle, push erhält jede Zeile als [a, b] und sagt, ob es weitergeht.
// Kurze Zeilen wachsen Wort für Wort. Sehr lange suchen ihr Ende in Sprüngen, sonst würde bei jedem Wort die ganze Zeile neu gemessen.
function breakLines(text, from, to, max, width, push) {
  let p = from;
  const chunks = chunksOf(text.slice(from, to)).map(({ t, sp }) => {
    if (sp) p++;
    return [p, p += t.length];
  });
  let a = from, b = from; // laufende Zeile, leer bei a === b
  for (let i = 0; i < chunks.length; i++) {
    const [s, e] = chunks[i], start = a === b ? s : a;
    if (e - start > LONG) {
      const last = reach(i - 1, chunks.length - 1, (k) => width(start, chunks[k][1]) <= max);
      if (last >= i) {
        a = start;
        b = chunks[last][1];
        i = last;
        continue;
      }
    } else if (width(start, e) <= max) {
      a = start;
      b = e;
      continue;
    }
    if (a !== b && !push([a, b])) return;
    a = s;
    b = e;
    if (width(s, e) <= max) continue;
    // Ein Wort, das allein zu breit ist, bricht zwischen den Zeichen
    b = s;
    const whole = (at) => (at < e && /^[\ud800-\udbff][\udc00-\udfff]$/.test(text.slice(at - 1, at + 1)) ? at + 1 : at);
    while (b < e) {
      const next = whole(b + 1);
      if (b > a && next - a > LONG) {
        const far = reach(b, e, (at) => width(a, whole(at)) <= max);
        if (far > b) {
          b = whole(far);
          continue;
        }
      }
      if (b > a && width(a, next) > max) {
        if (!push([a, b])) return;
        a = b;
      }
      b = next;
    }
  }
  push(a === b ? null : [a, b]);
}

/* ---------------- Listen im Text ---------------- */

// Listen bleiben Klartext: je Ebene zwei Leerzeichen Einzug, dann Aufzählungszeichen oder Nummer und ein Leerzeichen
// („  ◦ Punkt“, „1. Punkt“). So bleiben gemeinsames Tippen, Abgleich, Suche und Exporte unverändert gültig.
export const BULLETS = ['•', '◦', '▪'];
export const LIST_INDENT = '  ';
export const MAX_LIST_LEVEL = 3;
const LIST_RE = /^((?: {2}){0,2})([•◦▪*-]|\d{1,3}[.)]) (.*)$/s;

/** Listenpunkt einer Zeile oder null. level zählt ab 0, prefix ist alles vor dem eigentlichen Text. */
export function listItem(line) {
  const m = LIST_RE.exec(String(line ?? ''));
  if (!m) return null;
  const num = /\d/.test(m[2]) ? Number.parseInt(m[2], 10) : null;
  return { level: m[1].length / 2, marker: m[2], num, sep: num === null ? '' : m[2].slice(-1), prefix: `${m[1]}${m[2]} `, text: m[3] };
}

// lists: Listenpunkte mit hängendem Einzug umbrechen. Folgezeilen beginnen unter dem Text, nicht unter dem Zeichen; ihr Abstand
// steht in lines.indents (Punkte, nur bei linksbündigem Text sinnvoll). Die erste Zeile behält Einzug und Zeichen als Text.
// runs: Formatierung einzelner Wörter (siehe text-runs.js); lines.parts sagt dann je Zeile, aus welchen Stellen des Textes sie besteht.
// Ohne abweichende Formatierung müssen dieselben Zeilen entstehen (scripts/test-runs.js).
// font: Schriftart des Elements (siehe FONTS). most: Mehr Zeilen braucht der Aufrufer nicht
export function wrap(text, maxW, size, bold, italic, lists = false, runs = null, font = '', most = Infinity) {
  text = drawn(String(text ?? ''));
  const rich = runs?.length ? runs : null;
  const width = rich ? (a, b) => measureRuns(text, a, b, size, bold, italic, rich, font) : (a, b) => measure(text.slice(a, b), size, bold, italic, font);
  const parts = [];
  const indents = [];
  const push = (part) => parts.push(part ? [part] : []) < most;
  let at = 0;
  for (const line of text.split('\n')) {
    if (parts.length >= most) break;
    const from = at, to = at + line.length;
    at = to + 1;
    if (!line) {
      parts.push([]);
      continue;
    }
    const item = lists ? listItem(line) : null;
    const body = item ? from + item.prefix.length : from;
    const hang = item ? width(from, body) : 0;
    const start = parts.length;
    // Zu schmal für einen Einzug: wie gewöhnlicher Text
    if (item && item.text && hang < maxW * 0.6) {
      breakLines(text, body, to, maxW - hang, width, push);
      parts[start].unshift([from, body]);
      for (let i = start + 1; i < parts.length; i++) indents[i] = hang;
    } else breakLines(text, from, to, maxW, width, push);
  }
  const lines = parts.map((l) => l.map(([a, b]) => text.slice(a, b)).join(''));
  if (indents.length) lines.indents = Array.from({ length: lines.length }, (_, i) => indents[i] || 0);
  if (rich) lines.parts = parts;
  return lines;
}

/** Breite der Stelle from bis to, wenn einzelne Wörter anders formatiert sind als der Rest */
export function measureRuns(text, from, to, size, bold, italic, runs, font = '') {
  let w = 0;
  for (const r of globalThis.TextRuns.slices(runs, from, to)) w += measure(text.slice(r.s, r.e), size, r.b ?? bold, r.i ?? italic, font);
  return w;
}

/**
 * Lange Texte: (w, h, Größe, Zeilenabstand) → passt sicher nicht. Spart den Umbruch in Größen, die ohnehin ausscheiden.
 * Gerechnet wird mit der Breite aller Zeichen ohne Leerraum und reichlich Abstand, denn sie wächst nicht ganz genau mit der Schriftgröße.
 */
export function neverFits(text, bold, italic, font = '') {
  if (text.length <= LONG) return () => false;
  text = drawn(text);
  const ink = measure(text.replace(/\s+/g, ''), 100, bold, italic, font) / 100, paras = text.split('\n').length;
  return (w, h, s, lh) => Math.max(paras, w > 0 ? (ink * s * 0.7) / w : 0) * s * lh > h;
}

const FIT_SIZES = [96, 80, 64, 56, 48, 42, 36, 32, 28, 24, 22, 20, 18, 16, 14, 13, 12, 11, 10, 9, 8, 7, 6];
const FIT_CHARS = 4e6; // Zeichen aller gemerkten Texte zusammen
const fitCache = new Map();
let fitChars = 0;

export function fitText(text, w, h, bold, lh = 1.25, lists = false, runs = null, font = '') {
  text = drawn(String(text || ''));
  const rich = runs?.length ? runs : null;
  const key = `${w}|${h}|${bold ? 1 : 0}|${lists ? 1 : 0}${font}|${rich ? JSON.stringify(rich) : ''}|${text}`;
  const hit = fitCache.get(key);
  if (hit) return hit;
  let res = null;
  const maxSize = Math.max(6, Math.min(h * 0.45, w * 0.3));
  // Unterhalb dieser Größe wird ein langes Wort lieber umbrochen als weiter verkleinert
  const readable = Math.min(14, maxSize);
  const words = [...new Set(text.split(/\s+/).filter(Boolean).flatMap((wd) => wd.split(/(?<=-)(?=.)/)))];
  // Bei gemischter Formatierung kommt es auf die Stelle an: dieselben Wörter als Bereiche im Text
  const spots = rich ? [...text.matchAll(/\S+/g)].flatMap((m) => {
    let p = m.index;
    return m[0].split(/(?<=-)(?=.)/).map((t) => [p, p += t.length]);
  }) : null;
  const never = neverFits(text, bold, false, font);
  const wide = (s) => (rich ? spots.some(([a, b]) => measureRuns(text, a, b, s, bold, false, rich, font) > w) : words.some((wd) => measure(wd, s, bold, false, font) > w));
  const lineW = (lines, l, i, s) => (rich ? lines.parts[i].reduce((sum, [a, b]) => sum + measureRuns(text, a, b, s, bold, false, rich, font), 0) : measure(l, s, bold, false, font));
  const passes = [[true, readable], [false, 0], [true, 0]];
  for (const [noBreak, minSize] of passes) {
    for (const s of FIT_SIZES) {
      if (s > maxSize || s < minSize || never(w, h, s, lh)) continue;
      if (noBreak && wide(s)) continue;
      const lines = wrap(text, w, s, bold, false, lists, rich, font);
      if (lines.length * s * lh <= h && lines.every((l, i) => lineW(lines, l, i, s) + (lines.indents?.[i] || 0) <= w + 0.5)) {
        res = { size: s, lines };
        break;
      }
    }
    if (res) break;
  }
  if (!res) res = { size: 6, lines: wrap(text, w, 6, bold, false, lists, rich, font) };
  if (fitCache.size > 5000 || fitChars > FIT_CHARS) {
    fitCache.clear();
    fitChars = 0;
  }
  fitCache.set(key, res);
  fitChars += key.length;
  return res;
}

/* ---------------- Geometrie ---------------- */

export function rectsIntersect(a, b) {
  return a.x < b.x + b.w && a.x + a.w > b.x && a.y < b.y + b.h && a.y + a.h > b.y;
}

export function rectContains(outer, inner) {
  return inner.x >= outer.x && inner.y >= outer.y && inner.x + inner.w <= outer.x + outer.w && inner.y + inner.h <= outer.y + outer.h;
}

export function unionRect(rects) {
  let x1 = Infinity, y1 = Infinity, x2 = -Infinity, y2 = -Infinity;
  for (const r of rects) {
    if (!r) continue;
    x1 = Math.min(x1, r.x);
    y1 = Math.min(y1, r.y);
    x2 = Math.max(x2, r.x + r.w);
    y2 = Math.max(y2, r.y + r.h);
  }
  if (x1 === Infinity) return null;
  return { x: x1, y: y1, w: x2 - x1, h: y2 - y1 };
}

export function initials(name) {
  const s = String(name || '?'), at = s.lastIndexOf('(');
  // Zusatz wie „(Gast)“ zählt nicht
  return (at >= 0 && s.indexOf(')', at) === s.length - 1 ? s.slice(0, at) : s)
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((p) => p[0].toUpperCase())
    .join('');
}

export function fmtDate(ts) {
  const d = new Date(ts);
  return d.toLocaleDateString(LOCALE) + ' ' + d.toLocaleTimeString(LOCALE, { hour: '2-digit', minute: '2-digit' });
}

// Datum in lokaler Zeit (nicht UTC), damit „überfällig“ um Mitternacht stimmt
export const localDate = (d = new Date()) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

export function relTime(ts) {
  const s = (Date.now() - ts) / 1000;
  if (s < 60) return T('gerade eben');
  if (s < 3600) return T`vor ${Math.floor(s / 60)} Min.`;
  if (s < 86400) return T`vor ${Math.floor(s / 3600)} Std.`;
  if (s < 172800) return T('vor 1 Tag');
  if (s < 86400 * 7) return T`vor ${Math.floor(s / 86400)} Tagen`;
  return new Date(ts).toLocaleDateString(LOCALE);
}

/* ---------------- Server-API ---------------- */

// Alle Anfragen tragen den CSRF-Header; Fehler werden als Exception mit Meldung geworfen
// Fortschrittsbalken oben: nur bei Anfragen, die länger als 400 ms dauern (kein Flackern bei schnellen Antworten)
let busy = 0, busyTimer = null;
function progress(delta) {
  busy += delta;
  if (busy > 0 && !busyTimer && !document.querySelector('.top-progress')) {
    busyTimer = setTimeout(() => {
      busyTimer = null;
      if (busy > 0) document.body.append(h('div', { class: 'top-progress', role: 'progressbar', 'aria-label': T('Wird geladen') }));
    }, 400);
  }
  if (busy <= 0) {
    busy = 0;
    clearTimeout(busyTimer);
    busyTimer = null;
    document.querySelector('.top-progress')?.remove();
  }
}

// quiet: Hintergrundabfragen (regelmäßige Aktualisierung) ohne Fortschrittsbalken
export async function api(url, opts = {}) {
  if (opts.quiet) return request(url, opts);
  progress(1);
  try {
    return await request(url, opts);
  } finally {
    progress(-1);
  }
}

// Diese beiden fragen gerade, wer angemeldet ist, und abmelden soll sich jede Person können
const ANYONE = new Set(['/api/auth/me', '/api/auth/idle', '/api/auth/logout']);

/** fetch, das es von selbst noch einmal versucht, solange der Server gerade voll ist und nichts ausgeführt hat (busy in lib/http.js), höchstens gut eine Minute lang */
export async function patientFetch(url, opts = {}) {
  let r = await fetch(url, opts);
  for (let tries = 0; r.status === 429 && tries < 8 && (await r.clone().json().catch(() => null))?.code === 'busy'; tries++) {
    await new Promise((next) => setTimeout(next, (Number(r.headers.get('Retry-After')) || 5) * 1000 * (1 + Math.random())));
    if (opts.signal?.aborted) break;
    r = await fetch(url, opts);
  }
  return r;
}

// as: Kennung der Person, für die die Anfrage gilt (sonst die des offenen Boards)
async function request(url, { method = 'GET', body, raw, as, signal } = {}) {
  const opts = { method, signal, headers: { 'X-Vibeboard': '1', ...(as ? { 'X-Vibeboard-User': as } : ANYONE.has(url) && method !== 'PATCH' ? {} : personHeader()) }, credentials: 'same-origin' };
  if (body !== undefined) {
    if (typeof body === 'string') opts.body = body;
    else {
      opts.headers['Content-Type'] = 'application/json';
      opts.body = JSON.stringify(body);
    }
  }
  // Ohne Antwort meldet der Browser nur einen Rohtext in seiner eigenen Sprache. Ein Abbruch durch den Aufrufer bleibt, was er ist.
  const r = await patientFetch(url, opts).catch((e) => {
    throw signal?.aborted ? e : Object.assign(new Error(T('Keine Verbindung zum Server. Bitte versuche es gleich noch einmal.')), { cause: e });
  });
  noteIdle(r);
  if (r.status === 401 && !url.startsWith('/api/auth/')) {
    if (idleOver || idle?.signedOut()) throw Object.assign(new Error(T('Nicht angemeldet')), { code: 'auth' });
    // Ungespeicherte Arbeit im Tab: nicht wegnavigieren, sondern zur Anmeldung in einem neuen Tab bitten
    if (authLost && authLost()) throw Object.assign(new Error(T('Nicht angemeldet')), { code: 'auth' });
    forgetBoards();
    location.href = '/login?next=' + afterLogin();
    throw Object.assign(new Error(T('Nicht angemeldet')), { code: 'auth' });
  }
  if (raw) return r;
  const data = await r.json().catch(() => ({}));
  if (!r.ok) {
    const err = new Error(data.error || T`Der Server hat nicht wie erwartet geantwortet (${r.status}).`);
    err.status = r.status;
    err.code = data.code;
    err.data = data;
    if (err.code === 'other_user') otherUser();
    // Der vorgeschriebene zweite Faktor fehlt: Vorher geht nichts anderes
    if (err.code === 'mfa_setup' && location.pathname !== '/login') location.href = '/login?setup=1&next=' + afterLogin();
    throw err;
  }
  return data;
}

// Beitrag eines Kommentars in einer Zeile; ein Bild ohne Text bekommt ein Zeichen (wie messageLabel in lib/activity.js)
export const messageLabel = (m) => String(m?.text || (m?.images?.length ? '🖼️' : m?.voice ? '🎤' : ''));

// Nach dem Abmelden (auch durch Untätigkeit, Sperre oder abgelaufene Sitzung) verrät dieser Browser der nächsten Person nicht, auf welchen Boards die vorige war. Allgemeine Vorlieben (Design, Farben)
// bleiben. Vermerkt wird danach nichts mehr, denn beim Verlassen der Seite speichern manche Ansichten noch ihren Stand.
const BOARD_PREF = /^vibeboard\.(view|views|layersOff|pins|kanbanBy|kanbanRows|timelineBy|matrixCols|matrixRows|cardsHideEmpty|tableView)\.|^vibeboard\.dashView$/;
let forgotten = false;
export function forgetBoards() {
  forgotten = true;
  try {
    for (const key of Object.keys(localStorage)) if (BOARD_PREF.test(key)) localStorage.removeItem(key);
    // Wer vor dem Anmelden einen Einladungs- oder Vorlagenlink öffnete, kommt danach dorthin zurück (join.js, use.js)
    const key = { '/join': 'vibeboard.join', '/use': 'vibeboard.use' }[location.pathname], link = key && sessionStorage.getItem(key);
    sessionStorage.clear();
    if (link) sessionStorage.setItem(key, link);
  } catch {}
}

let leaving = false; // selbst abgemeldet: Der Server beendet auch diesen Tab, das darf den Weg zur Abmeldeseite nicht kreuzen
export async function logout() {
  leaving = true;
  const r = await api('/api/auth/logout', { method: 'POST' }).catch(() => null);
  forgetBoards();
  location.href = (r && r.redirect) || '/login?loggedout=1';
  // Wer bei der Rückfrage des Browsers bleibt, sieht nur noch die verdeckte Seite
  setTimeout(() => {
    leaving = false;
    import('./idle.js').then((mod) => mod.stayed(person && { userId: person.id, guest: person.guest })).catch(() => {});
  }, 3000);
}

export function loadPref(key, def) {
  try {
    const v = localStorage.getItem('vibeboard.' + key);
    return v == null ? def : JSON.parse(v);
  } catch {
    return def;
  }
}

export function savePref(key, val) {
  if (forgotten && BOARD_PREF.test('vibeboard.' + key)) return;
  try {
    localStorage.setItem('vibeboard.' + key, JSON.stringify(val));
  } catch {}
}

/* ---------------- UI-Helfer ---------------- */

const focusLost = () => !document.activeElement || document.activeElement === document.body;
// Darf dieses Element den Fokus haben, oder liegt ein Dialog darüber?
const reachable = (el) => {
  const top = [...document.querySelectorAll('.modal-back')].pop();
  return el?.isConnected && (!top || top.contains(el));
};

// Läuft ein asynchroner Handler noch, werden weitere Klicks bzw. Absendungen ignoriert
// und die Schaltflächen gesperrt – verhindert doppelte Anfragen
function guardAsync(el, fn) {
  return (e) => {
    if (el._busy) {
      e.preventDefault();
      return;
    }
    // Zustand vor dem Aufruf merken: Sperrt der Handler seinen Knopf selbst, bliebe er sonst nach einem Fehler für immer gesperrt
    const btns = el.tagName === 'FORM' ? [...el.querySelectorAll('button')] : [el];
    const prev = btns.map((b) => b.disabled);
    // Formulare der Administration bauen sich nach dem Speichern oft neu auf: Was so lange getippt würde, ginge verloren
    const hold = el.matches('.admin-form, .legal-form');
    const from = btns.includes(document.activeElement) || (hold && el.contains(document.activeElement)) ? document.activeElement : null;
    const r = fn(e);
    if (!r || typeof r.then !== 'function') return;
    el._busy = true;
    btns.forEach((b) => (b.disabled = true));
    if (hold) el.inert = true;
    r.finally(() => {
      el._busy = false;
      if (hold) el.inert = false;
      btns.forEach((b, i) => (b.disabled = prev[i]));
      // Beim Sperren verliert der Knopf den Fokus, und ein Dialog kann ihn an einen gesperrten nicht zurückgeben
      if (from && focusLost() && reachable(from)) from.focus({ preventScroll: true });
    }).catch((err) => {
      console.error(err);
      toast(err.message || T('Aktion fehlgeschlagen'));
    });
  };
}

// Schrift mit dem besseren Kontrast auf einer frei gewählten Personenfarbe
export function readableOn(hex) {
  const m = /^#([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i.exec(hex || '');
  if (!m) return '#ffffff';
  const [r, g, b] = m.slice(1).map((v) => {
    const c = parseInt(v, 16) / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  const l = 0.2126 * r + 0.7152 * g + 0.0722 * b;
  return 1.05 / (l + 0.05) >= (l + 0.05) / 0.05 ? '#ffffff' : '#000000';
}

export function h(tag, attrs = {}, ...children) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs || {})) {
    if (v == null || v === false) continue;
    if (k === 'class') el.className = v;
    else if (k === 'style' && typeof v === 'object') {
      Object.assign(el.style, v);
      if (v.background && /\b(avatar|peer-name)\b/.test(attrs.class || '')) el.style.color = readableOn(v.background);
    }
    else if ((k === 'onsubmit' && tag === 'form') || (k === 'onclick' && tag === 'button')) el.addEventListener(k.slice(2), guardAsync(el, v));
    else if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
    else if (k === 'html') el.innerHTML = v;
    else el.setAttribute(k, v === true ? '' : v);
  }
  for (const c of children.flat()) {
    if (c == null || c === false) continue;
    el.append(c instanceof Node ? c : document.createTextNode(String(c)));
  }
  // Schaltflächen nur mit Symbol: Der Tooltip ist zugleich der Name für Bildschirmleser
  if (tag === 'button' && attrs && attrs.title && !attrs['aria-label'] && !el.textContent.trim()) el.setAttribute('aria-label', attrs.title);
  return el;
}

// Element.append ohne null/false-Einträge (die sonst als Text "null" erscheinen)
// Für die eingebauten DOM-Befehle: Sie schreiben null und undefined sonst wörtlich als Text hinein
export const existing = (...kids) => kids.flat().filter((k) => k != null && k !== false);

export function append(parent, ...kids) {
  parent.append(...existing(...kids));
}

// Live-Region muss schon vor der ersten Meldung im Dokument stehen, sonst sagen Bildschirmleser sie nicht an
function toastRegion() {
  return document.body.appendChild(h('div', { id: 'toast', role: 'status', 'aria-live': 'polite' }));
}
if (document.body) toastRegion();

let toastTimer;
// action: optionaler Knopf { label, onClick }
// Name einer Kanban-Spalte aus ihrer Überschrift, ohne führendes Emoji: Der Text ist zugleich der Status der Karten darin
// und ohne Zusatz nach einem Punkt („In Arbeit · WIP 3“): Sonst änderte ein neues Limit den Status
export function columnName(text) {
  const s = String(text ?? '').replace(/^[^\p{L}\p{N}]+/u, '');
  for (let i = s.indexOf('·'); i > 0; i = s.indexOf('·', i + 1)) if (/^\s·\s$/.test(s.slice(i - 1, i + 2))) return s.slice(0, i).trim();
  return s.trim();
}

let authLost = null;
export const onAuthLost = (fn) => (authLost = fn);

/** Passt so viel Text noch in das Feld? Sonst erscheint ein Hinweis. Ist schon mehr darin (ältere Boards), geht nur Kürzen. */
export function hasRoom(field, added, max) {
  const marked = Math.abs((field.selectionEnd ?? 0) - (field.selectionStart ?? 0));
  if (added <= marked || field.value.length - marked + added <= max) return true;
  tellMax(max);
  return false;
}
export const tellMax = (max) => toast(T`Zu lang: Hier sind höchstens ${max.toLocaleString(LOCALE)} Zeichen möglich.`, 5000);

/** Passt eine Liste aus einem Eingabefeld? Sonst nennt eine Meldung den Grund, und der Dialog bleibt offen: Gekürzt wird nie still. */
export function listFits(list, count, chars) {
  const long = list.find((t) => t.length > chars);
  if (list.length <= count && !long) return true;
  toast(long ? T`„${long.slice(0, 40)}…“ ist zu lang: Je Eintrag sind höchstens ${chars} Zeichen möglich.` : T`Zu viele Einträge: ${list.length} statt höchstens ${count}.`, 6000);
  return false;
}

/** Länge eines Eingabefelds begrenzen. Anders als mit maxlength wird Eingefügtes nicht still abgeschnitten, sondern mit Hinweis abgelehnt. */
export function limitField(field, max) {
  // Ein längerer Text aus einem älteren Board darf so lang bleiben, wie er war: Sonst ginge beim Verschieben eines Absatzes der Absatz verloren
  const first = field.value?.length || 0; // der formatierte Editor hat value erst nach setupRichField
  const most = () => (typeof max === 'function' ? max() : Math.max(max, first));
  field.addEventListener('beforeinput', (e) => {
    if (!e.inputType?.startsWith('insert') || e.inputType === 'insertCompositionText') return;
    const added = ['insertLineBreak', 'insertParagraph'].includes(e.inputType) ? 1 : (e.data ?? e.dataTransfer?.getData('text/plain') ?? '').length;
    if (!added || hasRoom(field, added, most())) return;
    e.preventDefault();
    e.stopImmediatePropagation();
  }, true);
  if (typeof max === 'function') return field; // Die Editoren auf dem Board prüfen Kompositionen selbst (core.js)
  // Eine Silbenkomposition lässt sich nicht aufhalten: Passt ihr Ergebnis nicht, gilt wieder der Text davor
  let before = '';
  field.addEventListener('compositionstart', () => (before = field.value));
  field.addEventListener('compositionend', () => {
    if (field.value.length <= most() || field.value.length <= before.length) return;
    field.value = before;
    tellMax(most());
  });
  return field;
}

export function toast(msg, ms = 2200, action) {
  let t = document.getElementById('toast');
  if (!t) {
    t = toastRegion();
  }
  t.textContent = msg;
  t.classList.toggle('with-action', !!action);
  if (action) {
    t.append(h('button', { class: 'btn small', onclick: () => {
      t.classList.remove('show', 'with-action');
      action.onClick();
    } }, action.label));
  }
  // Das Abstimmungsbanner bleibt lesbar. Seine Höhe hängt am Umbruch, deshalb messen
  const banner = document.getElementById('voting-banner');
  const top = banner && !banner.classList.contains('hidden') && banner.getClientRects()[0]?.top;
  // Auf dem Handy stehen Meldungen oben (siehe banners.js)
  t.style.bottom = top && innerWidth > 760 ? `${innerHeight - top + 10}px` : '';
  t.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => t.classList.remove('show', 'with-action'), ms);
}

const FOCUSABLE = 'a[href], button:not([disabled]), input:not([disabled]):not([type=hidden]), select:not([disabled]), textarea:not([disabled]), summary, [contenteditable="true"], [tabindex]:not([tabindex="-1"])';
const visibleIn = (root) => [...root.querySelectorAll(FOCUSABLE)].filter((el) => el.getClientRects().length);
let dialogCount = 0;

// mayClose: gefragt, bevor Esc, Kreuz oder ein Klick daneben schließen; false hält den Dialog offen
// stay: Ein Klick daneben schließt nie, auch wenn nichts eingegeben wurde
export function modal(title, content, { wide = false, stay = false, onClose, mayClose = () => true } = {}) {
  const opener = document.activeElement;
  const titleId = 'dialog-title-' + ++dialogCount;
  const close = () => {
    back.remove();
    document.removeEventListener('keydown', onKey, true);
    onClose && onClose();
    // Tastatur und Bildschirmleser dorthin zurückführen, wo der Dialog geöffnet wurde
    if (opener !== document.body && reachable(opener)) opener.focus();
    // Den Auslöser gibt es nicht mehr (Menü, neu gezeichnete Ansicht): zum obersten noch offenen Fenster, sonst auf einem Board zur Fläche
    else if (focusLost()) ([...document.querySelectorAll('.modal-back')].pop()?.querySelector('.modal') || document.getElementById('stage'))?.focus({ preventScroll: true });
  };
  const ask = () => mayClose() && close();
  const onKey = (e) => {
    // Bei gestapelten Dialogen reagiert nur der oberste
    if ([...document.querySelectorAll('.modal-back')].pop() !== back) return;
    if (e.key === 'Escape') {
      // Felder mit eigener Bedeutung für Esc schließen nur sich selbst
      if (e.target.closest?.('[data-own-esc]')) return;
      e.stopPropagation();
      ask();
    } else if (e.key === 'Tab') {
      const items = visibleIn(box);
      if (!items.length) return e.preventDefault();
      const first = items[0], last = items[items.length - 1];
      const inside = box.contains(document.activeElement) && document.activeElement !== box;
      if (e.shiftKey && (!inside || document.activeElement === first)) {
        e.preventDefault();
        last.focus();
      } else if (!e.shiftKey && (!inside || document.activeElement === last)) {
        e.preventDefault();
        first.focus();
      }
    }
  };
  const box = h('div', { class: 'modal' + (wide ? ' wide' : ''), role: 'dialog', 'aria-modal': 'true', 'aria-labelledby': titleId, tabindex: '-1' },
    h('div', { class: 'modal-head' }, h('h2', { id: titleId }, title), h('button', { class: 'icon-btn', title: T('Schließen'), onclick: () => void ask(), html: ICONS.close })),
    h('div', { class: 'modal-body' }, content));
  const back = h('div', { class: 'modal-back', onpointerdown: (e) => e.target === back && !stay && !edited && ask() }, box);
  // Ein Klick neben den Dialog verwirft keine Eingaben: Dafür gibt es Abbrechen, Esc und das Kreuz
  let edited = false;
  box.addEventListener('input', () => (edited = true));
  document.body.append(back);
  document.addEventListener('keydown', onKey, true);
  // Erstes Feld des Inhalts, sonst der Dialog selbst; Aufrufer dürfen danach ein bestimmtes Feld fokussieren
  (visibleIn(box.querySelector('.modal-body'))[0] || box).focus({ preventScroll: true });
  return { close, box };
}

/** Dialog mit etwas, das es nur dieses eine Mal zu sehen gibt. Schließt erst nach dem Kopieren oder einer Rückfrage; warning: was dann verloren ist */
export function onceDialog(title, content, warning, onClose) {
  let kept = false, asking = false;
  const mayClose = () => {
    if (kept) return true;
    if (!asking) {
      asking = true;
      confirmDialog(T('Schon kopiert?'), warning, T('Schließen'), true).then((ok) => {
        asking = false;
        if (ok) m.close();
      });
    }
    return false;
  };
  const m = modal(title, content, { stay: true, onClose, mayClose });
  const keep = () => (kept = true);
  m.box.addEventListener('copy', keep);
  // leave: schließen wie über das Kreuz, also mit der Rückfrage
  return { ...m, keep, kept: () => kept, leave: () => mayClose() && m.close() };
}

// Ohne sichere Verbindung fehlt navigator.clipboard, der alte Weg über ein Textfeld geht dort noch
export function copyViaField(text) {
  const back = document.activeElement;
  const field = h('textarea', { 'aria-hidden': 'true', style: { position: 'fixed', top: '0', left: '-9999px' } });
  field.value = text;
  document.body.append(field);
  field.select();
  let done = false;
  try {
    done = document.execCommand('copy');
  } catch {}
  field.remove();
  back?.focus?.();
  return done;
}

/** Text kopieren, notfalls auf dem alten Weg, und das Ergebnis melden. Ergebnis: ob es geklappt hat */
export async function copyText(text, done = T('Kopiert')) {
  let ok = false;
  if (navigator.clipboard?.writeText) ok = await navigator.clipboard.writeText(text).then(() => true, () => false);
  ok = ok || copyViaField(text);
  toast(ok ? done : T('Kopieren nicht möglich'));
  return ok;
}

/** Tabellenprogramme legen neben den Zellen auch ein Bild davon ab. true: Gemeint ist der Text. cell: Eine Tabellenzelle ist gewählt */
export function textBeforeImage(data, cell = false) {
  const text = data?.getData('text/plain') || '';
  return !!text.trim() && (cell || text.includes('\t') || /<table[\s>]/i.test(data.getData('text/html')));
}

/** Diese Seite als Ziel nach der Anmeldung. Der Teil hinter # nennt auf diesen Seiten nur eine Ansicht; bei Einladungen und Vorlagenlinks wäre er geheim. */
export const afterLogin = () => encodeURIComponent(location.pathname + location.search + (/^\/($|admin$|board\/)/.test(location.pathname) ? location.hash : ''));

// Eine Datei, die neben ihrem Ziel fallen gelassen wird, öffnete der Browser sonst anstelle dieser Seite
for (const type of ['dragover', 'drop']) {
  window.addEventListener(type, (e) => {
    if (e.defaultPrevented || !e.dataTransfer?.types.includes('Files') || e.target.closest?.('input[type=file]')) return;
    e.preventDefault();
    e.dataTransfer.dropEffect = 'none';
  });
}

/** max: höchste Länge in Zeichen */
export function promptDialog(title, label, value = '', { max } = {}) {
  return new Promise((resolve) => {
    let done = false;
    const input = h('input', { type: 'text', value });
    if (max) limitField(input, max);
    const finish = (v) => {
      if (done) return;
      done = true;
      m.close();
      resolve(v);
    };
    const form = h('form', { class: 'form', onsubmit: (e) => { e.preventDefault(); finish(input.value); } },
      h('label', {}, label, input),
      h('div', { class: 'form-actions' },
        h('button', { type: 'button', class: 'btn', onclick: () => finish(null) }, T('Abbrechen')),
        h('button', { type: 'submit', class: 'btn primary' }, T('OK'))));
    const m = modal(title, form, { onClose: () => finish(null) });
    setTimeout(() => { input.focus(); input.select(); }, 0);
  });
}

export function confirmDialog(title, text, okLabel = T('OK'), danger = false) {
  return new Promise((resolve) => {
    let done = false;
    const finish = (v) => {
      if (done) return;
      done = true;
      m.close();
      resolve(v);
    };
    const okBtn = h('button', { class: 'btn ' + (danger ? 'danger' : 'primary'), onclick: () => finish(true) }, okLabel);
    const m = modal(title, h('div', { class: 'form' }, h('p', {}, text),
      h('div', { class: 'form-actions' }, h('button', { class: 'btn', onclick: () => finish(false) }, T('Abbrechen')), okBtn)),
      { onClose: () => finish(false) });
    setTimeout(() => okBtn.focus(), 0);
  });
}

/* ---------------- Icons ----------------
 * Ein Teil der Pfade stammt aus bzw. basiert auf Lucide (https://lucide.dev, ISC-Lizenz)
 * und Feather (https://feathericons.com, MIT-Lizenz). Lizenztexte: THIRD_PARTY_NOTICES.md
 */

const I = (d, extra = '') =>
  `<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" ${extra}>${d}</svg>`;

export const ICONS = {
  select: I('<path d="M4 3l7 17 2.5-7.5L21 10z"/>'),
  lasso: I('<path d="M7 17.5C4.5 16.3 3 14.3 3 12c0-4 4-7 9-7s9 3 9 7-4 7-9 7c-1 0-1.9-.1-2.8-.3"/><circle cx="7.5" cy="18.5" r="2"/><path d="M7.5 20.5c0 1-.5 1.8-1.5 2.3"/>'),
  zoom: I('<circle cx="10.5" cy="10.5" r="6.5"/><path d="M20.5 20.5l-5.3-5.3M10.5 7.8v5.4M7.8 10.5h5.4"/>'),
  radius: I('<path d="M4 20V12a8 8 0 0 1 8-8h8"/><path d="M20 12v8h-8" stroke-dasharray="2 3"/>'),
  touchPick: I('<rect x="3" y="3" width="8" height="8" rx="1.5"/><rect x="13" y="13" width="8" height="8" rx="1.5"/><path d="M15 7h6M18 4v6M3 15h8M3 19h8"/>'),
  brush: I('<path d="M14 4l6 6-8 8H6v-6z"/><path d="M12 6l6 6"/><path d="M6 18c-1 2-2 3-3 3"/>'),
  command: I('<path d="M4 5h16v14H4z"/><path d="M8 10l3 2-3 2M13 15h4"/>'),
  sigma: I('<path d="M18 5H6l6 7-6 7h12"/>'),
  hand: I('<path d="M18 11V6a2 2 0 0 0-4 0v5M14 10V4a2 2 0 0 0-4 0v6M10 10.5V6a2 2 0 0 0-4 0v8"/><path d="M18 8a2 2 0 1 1 4 0v6a8 8 0 0 1-8 8h-2c-2.8 0-4.5-.9-5.9-2.3l-3.6-3.6a2 2 0 0 1 2.8-2.8L7 15"/>'),
  sticky: I('<path d="M15.5 3H5a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2V8.5z"/><path d="M15 3v6h6"/>'),
  text: I('<path d="M4 7V4h16v3M9 20h6M12 4v16"/>'),
  shape: I('<rect x="3" y="3" width="10" height="10" rx="1"/><circle cx="16" cy="16" r="5"/>'),
  connector: I('<path d="M5 19L19 5"/><path d="M11 5h8v8"/>'),
  pen: I('<path d="M12 20h9"/><path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4z"/>'),
  highlighter: I('<path d="M9 11l-6 6v3h9l3-3"/><path d="M22 12l-4.6 4.6a2 2 0 0 1-2.8 0l-5.2-5.2a2 2 0 0 1 0-2.8L14 4"/>'),
  eraser: I('<path d="M7 21l-4.3-4.3a1 1 0 0 1 0-1.4l10-10a1 1 0 0 1 1.4 0l5.6 5.6a1 1 0 0 1 0 1.4L11 21z"/><path d="M22 21H7M5 11l9 9"/>'),
  frame: I('<path d="M22 6H2M22 18H2M6 2v20M18 2v20"/>'),
  chat: I('<path d="M17 11a2 2 0 0 1-2 2H7l-4 3.5V5a2 2 0 0 1 2-2h10a2 2 0 0 1 2 2z"/><path d="M21 9.5v11L17.5 17H11"/>'),
  reply: I('<path d="M9 14L4 9l5-5"/><path d="M4 9h10a6 6 0 0 1 6 6v4"/>'),
  handUp: I('<circle cx="10" cy="9" r="3"/><path d="M4 21v-2a4 4 0 0 1 4-4h4c4 0 7-3 7-7V3"/><path d="M14 21v-3"/>'),
  comment: I('<path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"/>'),
  image: I('<rect x="3" y="3" width="18" height="18" rx="2"/><circle cx="9" cy="9" r="2"/><path d="M21 15l-3.1-3.1a2 2 0 0 0-2.8 0L6 21"/>'),
  card: I('<rect x="3" y="4" width="18" height="16" rx="2"/><path d="M7 9h10M7 13h6"/>'),
  emoji: I('<circle cx="12" cy="12" r="10"/><path d="M8 14s1.5 2 4 2 4-2 4-2"/><path d="M9 9h.01M15 9h.01"/>'),
  laser: I('<circle cx="12" cy="12" r="3"/><path d="M12 2v3M12 19v3M2 12h3M19 12h3M4.9 4.9l2.1 2.1M17 17l2.1 2.1M4.9 19.1L7 17M17 7l2.1-2.1"/>'),
  mindmap: I('<circle cx="12" cy="12" r="3"/><circle cx="4" cy="5" r="2"/><circle cx="20" cy="5" r="2"/><circle cx="4" cy="19" r="2"/><circle cx="20" cy="19" r="2"/><path d="M9.7 10.2L5.5 6.4M14.3 10.2l4.2-3.8M9.7 13.8l-4.2 3.8M14.3 13.8l4.2 3.8"/>'),
  table: I('<rect x="3" y="3" width="18" height="18" rx="2"/><path d="M3 9h18M3 15h18M9 3v18M15 3v18"/>'),
  undo: I('<path d="M3 7v6h6"/><path d="M21 17a9 9 0 0 0-9-9 9 9 0 0 0-6 2.3L3 13"/>'),
  redo: I('<path d="M21 7v6h-6"/><path d="M3 17a9 9 0 0 1 9-9 9 9 0 0 1 6 2.3L21 13"/>'),
  plus: I('<path d="M12 5v14M5 12h14"/>'),
  minus: I('<path d="M5 12h14"/>'),
  rotate: I('<path d="M4.05 11a8 8 0 1 1 .5 4"/><path d="M4 20v-5h5"/>'),
  fit: I('<path d="M15 3h6v6M9 21H3v-6M21 3l-7 7M3 21l7-7"/>'),
  close: I('<path d="M18 6L6 18M6 6l12 12"/>'),
  trash: I('<path d="M3 6h18M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6M10 11v6M14 11v6M9 6V4a1 1 0 0 1 1-1h4a1 1 0 0 1 1 1v2"/>'),
  copy: I('<rect x="9" y="9" width="13" height="13" rx="2"/><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"/>'),
  lock: I('<rect x="3" y="11" width="18" height="11" rx="2"/><path d="M7 11V7a5 5 0 0 1 10 0v4"/>'),
  mergeCells: I('<rect x="3" y="4" width="18" height="16" rx="2"/><path d="M6 12h4M8 10l2 2-2 2M18 12h-4M16 10l-2 2 2 2"/>'),
  splitCells: I('<rect x="3" y="4" width="18" height="16" rx="2"/><path d="M12 4v16M3 12h18"/>'),
  unlock: I('<rect x="3" y="11" width="18" height="11" rx="2"/><path d="M7 11V7a5 5 0 0 1 9.9-1"/>'),
  front: I('<rect x="8" y="8" width="13" height="13" rx="2" fill="currentColor" fill-opacity=".25"/><path d="M4 16V4h12"/>'),
  borders: I('<rect x="4" y="4" width="16" height="16" stroke-dasharray="3 2.4"/><path d="M12 4v16M4 12h16"/>'),
  pipette: I('<path d="M14 6l4 4M12.5 7.5l4 4M15 9l-8.5 8.5L3 21l1-4.5L12.8 7.7"/><path d="M14.5 6.5l2.6-2.6a2.1 2.1 0 0 1 3 3l-2.6 2.6"/>'),
  opacity: I('<circle cx="12" cy="12" r="9"/><path d="M12 3a9 9 0 0 1 0 18z" fill="currentColor" fill-opacity=".45"/>'),
  back: I('<rect x="3" y="3" width="13" height="13" rx="2"/><path d="M8 21h13V8" stroke-dasharray="2 2"/>'),
  template: I('<rect x="3" y="3" width="7" height="9" rx="1"/><rect x="14" y="3" width="7" height="5" rx="1"/><rect x="14" y="12" width="7" height="9" rx="1"/><rect x="3" y="16" width="7" height="5" rx="1"/>'),
  music: I('<path d="M9 18V6l11-2.5v12"/><circle cx="6.5" cy="18" r="2.5"/><circle cx="17.5" cy="15.5" r="2.5"/>'),
  musicOff: I('<path d="M9 18V9.5M9 6l11-2.5v12"/><circle cx="6.5" cy="18" r="2.5"/><path d="M3 3l18 18"/>'),
  spotlight: I('<circle cx="12" cy="12" r="5"/><path d="M4 8V4h4M16 4h4v4M20 16v4h-4M8 20H4v-4"/>'),
  timer: I('<circle cx="12" cy="13" r="8"/><path d="M12 9v4l2 2M10 2h4"/>'),
  vote: I('<path d="M9 12l2 2 4-4"/><path d="M5 7c0-1.1.9-2 2-2h10a2 2 0 0 1 2 2v12H5z"/><path d="M22 19H2"/>'),
  share: I('<circle cx="18" cy="5" r="3"/><circle cx="6" cy="12" r="3"/><circle cx="18" cy="19" r="3"/><path d="M8.6 13.5l6.8 4M15.4 6.5l-6.8 4"/>'),
  download: I('<path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4M7 10l5 5 5-5M12 15V3"/>'),
  upload: I('<path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4M17 8l-5-5-5 5M12 3v12"/>'),
  search: I('<circle cx="11" cy="11" r="8"/><path d="M21 21l-4.3-4.3"/>'),
  settings: I('<circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 0 1-4 0v-.1A1.7 1.7 0 0 0 9 19.4a1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 0 1 0-4h.1A1.7 1.7 0 0 0 4.6 9a1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 0 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 0 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z"/>'),
  present: I('<path d="M2 3h20M21 3v11a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V3M7 21l5-5 5 5"/>'),
  chart: I('<path d="M3 3v18h18"/><path d="M8 17v-6M13 17V7M18 17v-3"/>'),
  kanban: I('<rect x="3" y="4" width="5" height="16" rx="1"/><rect x="10" y="4" width="5" height="10" rx="1"/><rect x="17" y="4" width="4" height="13" rx="1"/>'),
  imageFrame: I('<rect x="3" y="3" width="18" height="18" rx="5"/><rect x="7" y="7" width="10" height="10" rx="2"/>'),
  swap: I('<path d="M4 8h14l-4-4M20 16H6l4 4"/>'),
  crop: I('<path d="M6 2v14a2 2 0 0 0 2 2h14"/><path d="M18 22V8a2 2 0 0 0-2-2H2"/>'),
  magic: I('<path d="M15 4V2M15 16v-2M8 9h2M20 9h2M17.8 11.8 19 13M17.8 6.2 19 5M3 21l9-9M12.2 6.2 11 5"/>'),
  sitemap: I('<rect x="9" y="3" width="6" height="5" rx="1"/><rect x="3" y="16" width="6" height="5" rx="1"/><rect x="15" y="16" width="6" height="5" rx="1"/><path d="M12 8v4M6 16v-4h12v4"/>'),
  lanes: I('<rect x="3" y="4" width="18" height="16" rx="1"/><path d="M3 9.3h18M3 14.7h18M8 4v16"/>'),
  list: I('<path d="M8 6h13M8 12h13M8 18h13"/><path d="M3 6h.01M3 12h.01M3 18h.01"/>'),
  layers: I('<path d="M12 2L2 7l10 5 10-5z"/><path d="M2 17l10 5 10-5M2 12l10 5 10-5"/>'),
  home: I('<path d="M3 9l9-7 9 7v11a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/><path d="M9 22V12h6v10"/>'),
  more: I('<circle cx="12" cy="12" r="1"/><circle cx="19" cy="12" r="1"/><circle cx="5" cy="12" r="1"/>'),
  alignLeft: I('<path d="M4 2v20M8 6h12v4H8zM8 14h7v4H8z"/>'),
  alignCenterH: I('<path d="M12 2v20M6 6h12v4H6zM8.5 14h7v4h-7z"/>'),
  alignRight: I('<path d="M20 2v20M4 6h12v4H4zM9 14h7v4H9z"/>'),
  alignTop: I('<path d="M2 4h20M6 8v12h4V8zM14 8v7h4V8z"/>'),
  alignMiddle: I('<path d="M2 12h20M6 6v12h4V6zM14 8.5v7h4v-7z"/>'),
  alignBottom: I('<path d="M2 20h20M6 4v12h4V4zM14 9v7h4V9z"/>'),
  distH: I('<path d="M4 2v20M20 2v20M9 7h6v10H9z"/>'),
  distV: I('<path d="M2 4h20M2 20h20M7 9h10v6H7z"/>'),
  grid: I('<path d="M3 3h7v7H3zM14 3h7v7h-7zM14 14h7v7h-7zM3 14h7v7H3z"/>'),
  cluster: I('<circle cx="7" cy="7" r="3"/><circle cx="17" cy="7" r="3"/><circle cx="7" cy="17" r="3"/><circle cx="17" cy="17" r="3"/>'),
  bold: I('<path d="M6 4h8a4 4 0 0 1 0 8H6zM6 12h9a4 4 0 0 1 0 8H6z"/>'),
  italic: I('<path d="M19 4h-9M14 20H5M15 4L9 20"/>'),
  tAlignLeft: I('<path d="M17 10H3M21 6H3M21 14H3M17 18H3"/>'),
  tAlignCenter: I('<path d="M18 10H6M21 6H3M21 14H3M18 18H6"/>'),
  tAlignRight: I('<path d="M21 10H7M21 6H3M21 14H3M21 18H7"/>'),
  group: I('<rect x="3" y="3" width="18" height="18" rx="2" stroke-dasharray="3 3"/><rect x="7" y="7" width="6" height="6"/><rect x="11" y="11" width="6" height="6"/>'),
  link: I('<path d="M10 13a5 5 0 0 0 7.5.5l3-3a5 5 0 0 0-7-7l-1.7 1.7"/><path d="M14 11a5 5 0 0 0-7.5-.5l-3 3a5 5 0 0 0 7 7l1.7-1.7"/>'),
  edit: I('<path d="M11 4H4a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7"/><path d="M18.5 2.5a2.1 2.1 0 0 1 3 3L12 15l-4 1 1-4z"/>'),
  users: I('<path d="M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M23 21v-2a4 4 0 0 0-3-3.9M16 3.1a4 4 0 0 1 0 7.8"/>'),
  play: I('<path d="M5 3l14 9-14 9z"/>'),
  pause: I('<path d="M6 4h4v16H6zM14 4h4v16h-4z"/>'),
  stop: I('<rect x="5" y="5" width="14" height="14" rx="1"/>'),
  chevLeft: I('<path d="M15 18l-6-6 6-6"/>'),
  chevRight: I('<path d="M9 18l6-6-6-6"/>'),
  chevUp: I('<path d="M18 15l-6-6-6 6"/>'),
  chevDown: I('<path d="M6 9l6 6 6-6"/>'),
  pin: I('<path d="M9 3h6l-1 7 4 4H6l4-4z"/><path d="M12 14v7"/>'),
  flag: I('<path d="M5 21V4h13l-3 4.5L18 13H5"/>'),
  unread: I('<circle cx="12" cy="12" r="9"/><circle cx="12" cy="12" r="3.5" fill="currentColor"/>'),
  check: I('<path d="M20 6L9 17l-5-5"/>'),
  moon: I('<path d="M21 12.8A9 9 0 1 1 11.2 3a7 7 0 0 0 9.8 9.8z"/>'),
  keyboard: I('<rect x="2" y="6" width="20" height="12" rx="2"/><path d="M6 10h.01M10 10h.01M14 10h.01M18 10h.01M8 14h8"/>'),
  smile: I('<circle cx="12" cy="12" r="10"/><path d="M8 14s1.5 2 4 2 4-2 4-2M9 9h.01M15 9h.01"/>'),
  help: I('<circle cx="12" cy="12" r="10"/><path d="M9.1 9a3 3 0 0 1 5.8 1c0 2-3 3-3 3M12 17h.01"/>'),
  dash: I('<path d="M3 12h4M10 12h4M17 12h4"/>'),
  arrowEnd: I('<path d="M3 12h16M14 7l5 5-5 5"/>'),
  arrowStart: I('<path d="M21 12H5M10 7l-5 5 5 5"/>'),
  code: I('<path d="M8 7l-5 5 5 5M16 7l5 5-5 5M14 4l-4 16"/>'),
  underline: I('<path d="M6 4v7a6 6 0 0 0 12 0V4M5 21h14"/>'),
  strike: I('<path d="M16 6c-.8-1.4-2.4-2-4-2-2.5 0-4.5 1.3-4.5 3.5 0 1.4.8 2.5 2.4 3.2M4 12h16M8 18c.9 1.3 2.4 2 4.3 2 2.6 0 4.7-1.4 4.7-3.6 0-.9-.3-1.7-.9-2.3"/>'),
  tasks: I('<path d="M9 6h12M9 12h12M9 18h12"/><path d="M3 6l1.5 1.5L7 5M3 12l1.5 1.5L7 11M3 18l1.5 1.5L7 17"/>'),
  history: I('<path d="M3 12a9 9 0 1 0 3-6.7L3 8"/><path d="M3 3v5h5M12 7v5l3 2"/>'),
  poker: I('<rect x="3" y="5" width="11" height="15" rx="2"/><path d="M10 4.2L11 3.6a2 2 0 0 1 2.7.7l6.5 11.3a2 2 0 0 1-.7 2.7l-3.4 2"/><path d="M8.5 10.5v4M6.5 12.5h4"/>'),
  eye: I('<path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z"/><circle cx="12" cy="12" r="3"/>'),
  eyeOff: I('<path d="M3 3l18 18"/><path d="M10.6 5.1A10 10 0 0 1 12 5c5 0 9 4.5 10 7-0.4 1-1.2 2.3-2.4 3.5M6.2 6.3C3.9 7.7 2.5 9.9 2 12c1 2.5 5 7 10 7 1.6 0 3.1-.4 4.4-1.1"/><path d="M9.9 9.9a3 3 0 0 0 4.2 4.2"/>'),
  diagram: I('<rect x="3" y="3" width="7" height="5" rx="1"/><rect x="14" y="16" width="7" height="5" rx="1"/><rect x="14" y="3" width="7" height="5" rx="1"/><path d="M10 5.5h4M6.5 8v10.5H14"/>'),
  bellOff: I('<path d="M8.7 3A6 6 0 0 1 18 8c0 2.4.3 4.2.8 5.6M17 17H3s3-2 3-9c0-.6.1-1.2.3-1.7"/><path d="M10.3 21a1.9 1.9 0 0 0 3.4 0M2 2l20 20"/>'),
  bell: I('<path d="M6 8a6 6 0 0 1 12 0c0 7 3 9 3 9H3s3-2 3-9"/><path d="M10.3 21a1.9 1.9 0 0 0 3.4 0"/>'),
  activity: I('<path d="M22 12h-4l-3 9L9 3l-3 9H2"/>'),
  shield: I('<path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z"/>'),
  mic: I('<rect x="9" y="2" width="6" height="12" rx="3"/><path d="M19 10v1a7 7 0 0 1-14 0v-1M12 18v4M8 22h8"/>'),
  record: I('<circle cx="12" cy="12" r="9"/><circle cx="12" cy="12" r="4" fill="currentColor"/>'),
  folder: I('<path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/>'),
  team: I('<circle cx="9" cy="8" r="3.2"/><path d="M3 20c0-3.3 2.7-6 6-6s6 2.7 6 6"/><circle cx="17" cy="9" r="2.6"/><path d="M15.5 14.2A5 5 0 0 1 21 19"/>'),
  video: I('<rect x="2" y="6" width="13" height="12" rx="2"/><path d="M15 11l7-4v10l-7-4z"/>'),
  guest: I('<circle cx="12" cy="8" r="4"/><path d="M4 21c0-4.4 3.6-8 8-8s8 3.6 8 8"/><path d="M12 2v2"/>'),
  doc: I('<path d="M6 3h9l4 4v14H6z"/><path d="M15 3v4h4M9 11h7M9 14.5h7M9 18h4"/>'),
  file: I('<path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8z"/><path d="M14 3v5h5"/><path d="M9 13h6M9 17h4"/>'),
  sort: I('<path d="M4 6h9M4 12h6M4 18h3M17 5v14M13 15l4 4 4-4"/>'),
  filter: I('<path d="M3 5h18l-7 8v6l-4 2v-8z"/>'),
  tag: I('<path d="M3 12V4a1 1 0 0 1 1-1h8l9 9-9 9z"/><circle cx="8" cy="8" r="1.5"/>'),
  install: I('<path d="M12 3v12"/><path d="M7 10l5 5 5-5"/><path d="M5 21h14"/>'),
  palette: I('<path d="M12 3a9 9 0 1 0 0 18c1.1 0 2-.9 2-2 0-.5-.2-1-.5-1.3-.3-.4-.5-.8-.5-1.2 0-1.1.9-2 2-2h2.5A3.5 3.5 0 0 0 21 11c0-4.4-4-8-9-8z"/><circle cx="7.5" cy="11.5" r="1"/><circle cx="10.5" cy="7.5" r="1"/><circle cx="15.5" cy="7.5" r="1"/>'),
  retro: I('<path d="M17 2l4 4-4 4"/><path d="M3 11V9a3 3 0 0 1 3-3h15"/><path d="M7 22l-4-4 4-4"/><path d="M21 13v2a3 3 0 0 1-3 3H3"/>'),
  topicGroup: I('<path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/><path d="M8 13h8M8 16h5"/>'),
  action: I('<circle cx="12" cy="12" r="9"/><path d="M8 12l3 3 5-6"/>'),
  cut: I('<circle cx="6" cy="6" r="3"/><circle cx="6" cy="18" r="3"/><path d="M20 4L8.1 15.9M14.5 14.5L20 20M8.1 8.1L12 12"/>'),
  paste: I('<rect x="8" y="2" width="8" height="4" rx="1"/><path d="M16 4h2a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2h2"/>'),
  restore: I('<path d="M3 12a9 9 0 1 0 3-6.7L3 8"/><path d="M3 3v5h5"/>'),
  star: I('<path d="M12 3l2.8 5.7 6.2.9-4.5 4.4 1.1 6.2-5.6-3-5.6 3 1.1-6.2L3 9.6l6.2-.9z"/>'),
  archive: I('<rect x="3" y="4" width="18" height="5" rx="1"/><path d="M5 9v10a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1V9"/><path d="M10 13h4"/>'),
};

// Ton- und Videodateien, die ein Board annimmt. Gleiche Liste in lib/files.js (MEDIA).
export const MEDIA_ACCEPT = ',.mp4,.webm,.mov,.mp3,.m4a,.ogg,.wav';

// Dokumente und, nur an Karten, Bilder. Gleiche Listen in lib/files.js (TYPES, IMAGES)
export const FILE_ACCEPT = '.pdf,.docx,.xlsx,.pptx,.odt,.ods,.odp,.doc,.xls,.ppt,.txt,.md,.csv,.json';
export const PICTURE_ACCEPT = ',.png,.jpg,.jpeg,.gif,.webp';
export const attachable = (name, media) => (FILE_ACCEPT + PICTURE_ACCEPT + (media ? MEDIA_ACCEPT : '')).split(',').some((x) => name.toLowerCase().endsWith(x));

// Dateien an einer Karte: je Datei ein Feld af_<Kennung> mit den Angaben des Servers. Gleicher Wert in lib/sanitize.js.
export const MAX_CARD_FILES = 20;
export function attachmentsOf(el) {
  if (el?.type !== 'card') return [];
  return Object.entries(el).filter(([k, v]) => /^af_[A-Za-z0-9_-]{8,32}$/.test(k) && v && typeof v === 'object')
    .map(([k, v]) => ({ fileId: k.slice(3), name: String(v.name || ''), mime: String(v.mime || ''), size: Number(v.size) || 0, at: Number(v.at) || 0 })).sort((a, b) => a.at - b.at || (a.fileId < b.fileId ? -1 : 1));
}
export const withoutAttachments = (el) => (el?.type === 'card' ? Object.fromEntries(Object.entries(el).filter(([k]) => !k.startsWith('af_'))) : el);
