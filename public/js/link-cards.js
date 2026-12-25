// Karten zu Webadressen: Vorschau beim Einfügen einer Adresse, Öffnen, eingebettete Inhalte. Die Angaben zur Seite holt der Server
// (lib/link-preview.js). Eingebettetes lädt der Browser erst nach einem Klick und nur von Hosts der Erlaubnisliste (embed-hosts.js).
import { T } from './i18n.js';
import { h, api, toast, promptDialog, ICONS } from './util.js';
import { app, act, bounds, getEl, updateEl, isLocked, isFolded, makeElement, placePasted, pasteUrlText, embedUrl, toScreen } from './core.js';
import { webUrl, hostName } from './render.js';
import { openLink } from './open-link.js';

const MAX_PICTURE = 640; // Breite des Vorschaubilds in Bildpunkten
const MAX_PIXELS = 40e6;  // größere Bilder brächten beim Verkleinern den Tab ins Stocken
const MAX_OPEN = 4;      // gleichzeitig geladene Rahmen

/* ---------------- Vorschau ---------------- */

const fetchPreview = (url) => api(`/api/boards/${encodeURIComponent(app.boardId)}/link-preview`, { method: 'POST', body: { url }, quiet: true });

// Vorschaubilder sind oft unnötig groß: verkleinert speichern. Was der Browser nicht lesen kann, entfällt.
const shrink = (src) => new Promise((resolve) => {
  if (!src) return resolve(undefined);
  const img = new Image();
  img.onload = () => {
    const w = Math.min(MAX_PICTURE, img.naturalWidth), ht = Math.round((w / img.naturalWidth) * img.naturalHeight);
    if (img.naturalWidth * img.naturalHeight > MAX_PIXELS || !(w > 0 && ht > 0 && ht <= 4 * MAX_PICTURE)) return resolve(undefined);
    const c = document.createElement('canvas');
    c.width = w;
    c.height = ht;
    const g = c.getContext('2d');
    g.fillStyle = '#ffffff';
    g.fillRect(0, 0, w, ht);
    g.drawImage(img, 0, 0, w, ht);
    return resolve(c.toDataURL('image/jpeg', 0.82));
  };
  img.onerror = () => resolve(undefined);
  img.src = src;
  return undefined;
});

async function details(url) {
  const { title, description, name, src } = await fetchPreview(url);
  const picture = await shrink(src);
  return { title, description, name, ...(picture ? { src: picture } : {}) };
}

app.on('pasteLink', async (url, at) => {
  const embed = !!embedUrl(url);
  let info = null;
  if (app.features.linkPreviews && webUrl(url)) {
    toast(T('Vorschau wird geladen …'));
    info = await details(url).catch(() => null);
  }
  // Ohne Angaben zur Seite bleibt die Adresse ein Text wie ohne Vorschau. Einbetten lässt sie sich auch so.
  if (!info && !embed) return pasteUrlText(url, at);
  const w = embed ? 560 : 320, ht = embed ? 380 : info?.src ? 300 : 130;
  return placePasted(makeElement('link', at.x - w / 2, at.y - ht / 2, { w, h: ht, url: webUrl(url), name: hostName(url), ...info, ...(embed ? { embed: true } : {}) }));
});

async function refresh(id) {
  const url = getEl(id)?.url;
  try {
    const info = await details(url);
    // Inzwischen kann jemand die Karte geändert, gesperrt oder gelöscht haben
    const el = getEl(id);
    if (el && el.url === url && !isLocked(el) && !app.viewOnly) act(() => updateEl(id, info));
  } catch (e) {
    toast(e.message, 4000);
  }
}

async function rename(id) {
  const v = await promptDialog(T('Titel der Karte'), T('Titel'), getEl(id)?.title || '', { max: 300 });
  const el = getEl(id);
  if (v !== null && el && !isLocked(el) && !app.viewOnly) act(() => updateEl(id, { title: v.trim() }));
}

const openPage = (el) => {
  const url = webUrl(el?.url);
  if (url) openLink(url);
};

/* ---------------- Eingebettete Inhalte ---------------- */

const layer = document.getElementById('embeds');
const open = new Map(); // Kennung → { box, frame, url }

const usable = (el) => (el && el.type === 'link' && el.embed && !el.hidden && !isFolded(el.id) ? embedUrl(el.url) : '');

function close(id) {
  const o = open.get(id);
  if (!o) return;
  open.delete(id);
  const focused = o.box.contains(document.activeElement);
  o.box.remove();
  if (focused) document.getElementById('stage').focus({ preventScroll: true });
}

// Rahmen folgen Ansicht und Element. Ändert sich die Adresse, wird das Element verborgen oder gelöscht, verschwinden sie.
const BAR = 32;
function place() {
  for (const [id, o] of open) {
    const el = getEl(id);
    if (usable(el) !== o.url) {
      close(id);
      continue;
    }
    const b = bounds(el), p = toScreen(b.x, b.y), z = app.view.z;
    const w = Math.max(b.w * z, 120), ht = Math.max(b.h * z, BAR + 40);
    Object.assign(o.box.style, { transform: `translate(${p.x}px,${p.y}px)`, width: `${w}px`, height: `${ht}px` });
    // Der Inhalt wird mitvergrößert, statt beim Zoomen umzubrechen
    Object.assign(o.frame.style, { width: `${w / z}px`, height: `${(ht - BAR) / z}px`, transform: `scale(${z})` });
  }
}

function openEmbed(id) {
  const el = getEl(id), url = usable(el);
  if (!url) return toast(T('Diese Adresse darf hier nicht eingebettet werden.'), 4000);
  if (open.has(id)) return undefined;
  if (open.size >= MAX_OPEN) close(open.keys().next().value);
  const name = el.title || hostName(url);
  // sandbox ohne allow-top-navigation: Der Inhalt kann das Board nicht durch eine andere Seite ersetzen. allow-same-origin gibt ihm nur
  // seine eigene Herkunft zurück, die eigene Adresse dieser Installation ist in embed-hosts.js ausgeschlossen.
  const frame = h('iframe', { title: T`Eingebetteter Inhalt: ${name}`, sandbox: 'allow-scripts allow-same-origin allow-forms allow-popups allow-popups-to-escape-sandbox', referrerpolicy: 'no-referrer', allow: 'fullscreen', src: url });
  const box = h('div', { class: 'embed-box' }, h('div', { class: 'embed-bar' }, h('span', { class: 'embed-name' }, name),
    h('button', { type: 'button', class: 'icon-btn', title: T('In neuem Tab öffnen'), html: ICONS.link, onclick: () => openPage(getEl(id)) }),
    h('button', { type: 'button', class: 'icon-btn', title: T('Eingebetteten Inhalt schließen'), html: ICONS.close, onclick: () => close(id) })), frame);
  // Gehört nicht zur Zeichenfläche: Klicks und Tasten dort sollen nichts auswählen, verschieben oder zoomen
  for (const type of ['pointerdown', 'dblclick', 'contextmenu', 'keydown']) box.addEventListener(type, (e) => e.stopPropagation());
  open.set(id, { box, frame, url });
  layer.append(box);
  place();
  return undefined;
}

app.on('openEmbed', openEmbed);
app.on('openLinkCard', (id) => (usable(getEl(id)) ? openEmbed(id) : openPage(getEl(id))));
app.on('view', place);
app.on('render', place);

app.on('ctxItems', (items, sel, { one, locked }) => {
  if (!one || one.type !== 'link' || one.hidden) return;
  if (usable(one)) items.push(open.has(one.id) ? { label: T('Eingebetteten Inhalt schließen'), icon: 'close', onClick: () => close(one.id) } : { label: T('Inhalt hier laden'), icon: 'play', onClick: () => openEmbed(one.id) });
  if (webUrl(one.url)) items.push({ label: T('In neuem Tab öffnen'), icon: 'link', onClick: () => openPage(one) });
  if (app.viewOnly || locked) return;
  items.push({ label: T('Titel ändern …'), icon: 'edit', onClick: () => rename(one.id) });
  if (app.features.linkPreviews) items.push({ label: T('Vorschau aktualisieren'), icon: 'rotate', onClick: () => refresh(one.id) });
  if (embedUrl(one.url)) items.push({ label: one.embed ? T('Nur als Karte zeigen') : T('Als eingebetteten Inhalt zeigen'), icon: 'frame', onClick: () => act(() => updateEl(one.id, { embed: one.embed ? undefined : true })) });
});
