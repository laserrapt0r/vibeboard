// Bilder in Kommentaren: vorbereiten, hochladen und anzeigen. Der Beitrag trägt nur Kennung und Maße, siehe lib/comment-images.js
import { T } from './i18n.js';
import { h, api, modal, personHeader, patientFetch } from './util.js';
import { app } from './core.js';

export const MAX_IMAGES = 4;
const MAX_SIDE = 1800;
const MAX_BYTES = 5 * 1024 * 1024;
const base = () => `/api/boards/${encodeURIComponent(app.boardId)}/comment-images`;

export const canAttach = () => app.canComment && (!app.guest || app.features?.guestCommentImages === true);
export const imageFiles = (list) => [...(list || [])].filter((f) => f.type.startsWith('image/'));

export const load = (file) => new Promise((resolve, reject) => {
  const url = URL.createObjectURL(file);
  const img = new Image();
  const done = (fn, v) => {
    URL.revokeObjectURL(url);
    fn(v);
  };
  img.onload = () => done(resolve, img);
  img.onerror = () => done(reject, new Error(T('Bild konnte nicht gelesen werden')));
  img.src = url;
});
export const encode = (canvas, type) => new Promise((resolve, reject) => canvas.toBlob((b) => (b ? resolve(b) : reject(new Error(T('Bild konnte nicht gelesen werden')))), type, 0.85));

// Neu kodieren verkleinert große Fotos und entfernt Angaben wie den Aufnahmeort. GIFs verlören dabei ihre Bewegung und bleiben, wie sie sind.
async function prepare(file) {
  const img = await load(file);
  // SVG ohne feste Größe meldet in manchen Browsern 0
  const width = img.naturalWidth || 600, height = img.naturalHeight || 600;
  if (file.type === 'image/gif') return { blob: file, w: width, h: height };
  const f = Math.min(1, MAX_SIDE / Math.max(width, height));
  const w = Math.max(1, Math.round(width * f)), hgt = Math.max(1, Math.round(height * f));
  const draw = (background) => {
    const c = document.createElement('canvas');
    c.width = w;
    c.height = hgt;
    const g = c.getContext('2d');
    if (background) {
      g.fillStyle = '#fff';
      g.fillRect(0, 0, w, hgt);
    }
    g.drawImage(img, 0, 0, w, hgt);
    return c;
  };
  let blob = file.type === 'image/jpeg' ? null : await encode(draw(false), 'image/png');
  if (!blob || blob.size > MAX_BYTES) blob = await encode(draw(true), 'image/jpeg');
  return { blob, w, h: hgt };
}

/** Fehler mit sent: Das Bild selbst ist in Ordnung, nur das Hochladen ist gescheitert */
export async function uploadImage(file) {
  const { blob, w, h: height } = await prepare(file);
  if (blob.size > MAX_BYTES) throw new Error(T('Bilder in Kommentaren dürfen höchstens 5 MB groß sein.'));
  let r;
  try {
    r = await patientFetch(`${base()}?w=${w}&h=${height}`, { method: 'POST', credentials: 'same-origin', body: blob, headers: { 'X-Vibeboard': '1', ...personHeader(), 'Content-Type': 'application/octet-stream' } });
  } catch {
    throw Object.assign(new Error(T('Keine Verbindung zum Server. Bitte versuche es gleich noch einmal.')), { sent: true });
  }
  const info = await r.json().catch(() => ({}));
  if (!r.ok) throw Object.assign(new Error(info.error || r.statusText), { sent: true });
  return info;
}

// Nicht gesendetes Bild auf dem Server verwerfen; misslingt das, räumt er es selbst auf
export const discardImage = (info) => api(`${base()}/${encodeURIComponent(info.id)}`, { method: 'DELETE', quiet: true }).catch(() => {});

const valid = (x) => x && /^[A-Za-z0-9_-]{8,32}$/.test(String(x.id));
export const imageUrl = (x) => `${base()}/${encodeURIComponent(x.id)}`;

// Vorschaubilder eines Beitrags; ein Klick zeigt das Bild groß
export function messageImages(m, author) {
  const list = (Array.isArray(m.images) ? m.images : []).filter(valid);
  if (!list.length) return null;
  const label = T`Bild von ${author}`;
  return h('div', { class: 'comment-images' }, list.map((x) => h('button', { type: 'button', class: 'comment-image', title: T('Bild vergrößern'), 'aria-label': `${label}: ${T('Bild vergrößern')}`, onclick: () => {
    modal(label, h('img', { class: 'comment-image-full', src: imageUrl(x), alt: label }), { wide: true });
  } }, h('img', { src: imageUrl(x), alt: '', width: Number(x.w) || 1, height: Number(x.h) || 1 }))));
}
