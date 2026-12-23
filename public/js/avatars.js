// Personen im Board: Profilbild, sonst Initialen auf der eigenen Farbe. Bild und Kurzbeschreibung liefert der Server nur an Konten, die auf
// dem Board mindestens kommentieren dürfen; für alle anderen bleibt es bei den Initialen.
import { h, api, initials } from './util.js';
import { app } from './core.js';

let profiles = new Map(); // Benutzer -> { rev, bio }
let run = 0, timer = 0;

export const bioOf = (uid) => profiles.get(String(uid ?? ''))?.bio || '';

// Bild über die Initialen legen: Lädt es nicht, bleiben sie zu sehen
function paint(node) {
  const uid = node.dataset.avatar;
  const rev = profiles.get(uid)?.rev;
  const old = node.querySelector(':scope > img');
  if (!rev) return old?.remove();
  const src = `/api/boards/${encodeURIComponent(app.boardId)}/profiles/${encodeURIComponent(uid)}/avatar?v=${encodeURIComponent(rev)}`;
  if (old?.getAttribute('src') === src) return;
  old?.remove();
  node.append(h('img', { src, alt: '', draggable: 'false', onerror: (e) => e.target.remove() }));
}

/** Kennzeichnet einen Knopf oder ein Feld als Bild dieser Person. Kommt das Profil erst später, erscheint es von selbst. */
export function withAvatar(node, uid) {
  if (uid === undefined || uid === null || uid === '') return node;
  node.dataset.avatar = String(uid);
  paint(node);
  return node;
}

/** Kleines rundes Zeichen einer Person */
export const avatar = (uid, name, color, cls = 'xs') => withAvatar(h('span', { class: 'avatar ' + cls, style: { background: color || '#888888' }, 'aria-hidden': 'true' }, initials(name)), uid);

const allowed = () => !app.guest && app.canComment && !app.sync?.incognito;

export async function loadProfiles() {
  const mine = ++run;
  if (!allowed()) return;
  try {
    const { people } = await api(`/api/boards/${app.boardId}/profiles`, { quiet: true });
    if (mine !== run) return;
    profiles = new Map(people.map((p) => [p.id, p]));
    document.querySelectorAll('[data-avatar]').forEach(paint);
    app.emit('profiles');
  } catch {
    /* Initialen genügen */
  }
}

app.on('loaded', loadProfiles);
app.on('profileChanged', loadProfiles);
// Neue Gesichter: gesammelt nachfragen, wenn viele auf einmal kommen
const seen = new Set();
app.on('peers', () => {
  const fresh = [...app.peers.values()].filter((p) => !p.guest && !seen.has(String(p.userId)));
  if (!fresh.length) return;
  fresh.forEach((p) => seen.add(String(p.userId)));
  clearTimeout(timer);
  timer = setTimeout(loadProfiles, 1500);
});
