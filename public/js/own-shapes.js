// Eigene Formen von Personen und Teams: Pakete holen, hochladen, verwalten und als Bild auf das Board legen. Rechte und Prüfung der Dateien liegen auf
// dem Server (lib/routes/own-shapes.js). Auf dem Board steht eine Kopie: Wer das Board sieht, braucht das Paket nicht.
import { T } from './i18n.js';
import { api, confirmDialog, h, ICONS, modal, toast, uid } from './util.js';
import { app, addElements, nextZ, viewCenter } from './core.js';
import { nodesMarkup } from './svg-nodes.js';
import { editPack, importFiles, pickFiles } from './admin-shapes.js';

const API = '/api/own-shapes';
const PLACED = 120; // größte Seite beim Einfügen
// Unter der Grenze des Servers für einen Aufruf (4 MB)
const TARGET = { url: API, bytes: 3.5e6 };

let state = { enabled: false, packs: [], teams: [] };
const shapes = new Map(); // Paket → { version, list }
const failed = new Set();

export const ownPacks = () => (state.enabled ? state.packs : []);
export const ownEnabled = () => !!app.features?.ownShapes && state.enabled;
export const ownStamp = () => ownPacks().map((p) => [p.id, p.version, p.name, p.team]);

/** Liste neu holen. true, wenn sich etwas geändert hat. */
export async function fetchOwn() {
  if (!app.features?.ownShapes) return false;
  const before = JSON.stringify([state.enabled, ownStamp()]);
  try {
    state = await api(API, { quiet: true });
  } catch {
    return false;
  }
  for (const p of state.packs) if (shapes.has(p.id) && shapes.get(p.id).version !== p.version) shapes.delete(p.id);
  for (const id of shapes.keys()) if (!state.packs.some((p) => p.id === id)) shapes.delete(id);
  failed.clear();
  return before !== JSON.stringify([state.enabled, ownStamp()]);
}

const loading = new Map();
function loadPack(p) {
  if (shapes.has(p.id)) return Promise.resolve();
  if (!loading.has(p.id)) {
    loading.set(p.id, api(`${API}/${encodeURIComponent(p.id)}`, { quiet: true })
      .then((r) => shapes.set(p.id, { version: r.version, list: r.shapes }), () => failed.add(p.id)).finally(() => loading.delete(p.id)));
  }
  return loading.get(p.id);
}

const boxOf = (s) => {
  const b = Array.isArray(s.vb) ? s.vb.map(Number) : [];
  return b.length === 4 && b.every(Number.isFinite) && b[2] > 0 && b[3] > 0 ? b : [0, 0, 24, 24];
};
// Bild einer Form in der Größe w × h, auf dem Board und in der Vorschau. Als eigenes Bild kommen sich gleiche Kennungen zweier Formen nicht in die Quere.
function source(s, w, h) {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${boxOf(s).join(' ')}" width="${Math.round(w)}" height="${Math.round(h)}">${nodesMarkup(s.nodes)}</svg>`;
  let bin = '';
  for (const b of new TextEncoder().encode(svg)) bin += String.fromCharCode(b);
  return 'data:image/svg+xml;base64,' + btoa(bin);
}
const preview = (s) => `<img src="${source(s, 30, 30)}" width="30" height="30" alt="" draggable="false">`;

/** Bild-Element aus einer eigenen Form, mit der Mitte bei at */
export function ownShapeElement(s, at) {
  const [, , w, hh] = boxOf(s), f = PLACED / Math.max(w, hh);
  const dw = Math.max(8, w * f), dh = Math.max(8, hh * f);
  return { id: uid(), type: 'image', z: nextZ(), x: at.x - dw / 2, y: at.y - dh / 2, w: dw, h: dh, src: source(s, dw, dh), name: s.name, alt: s.name, author: app.user.name || '' };
}

function insert(s, at = viewCenter()) {
  if (!app.viewOnly) addElements([ownShapeElement(s, at)]);
}

// drag(ereignis, vorschau, ablegen) kommt aus dem Panel: Ziehen soll sich überall gleich anfühlen
export function ownShapeButton(s, drag, dragged) {
  const b = h('button', { type: 'button', class: 'shape-btn own-shape', html: preview(s), tabindex: '-1', 'aria-label': s.name,
    onclick: () => !dragged() && insert(s), onpointerdown: (e) => drag(e, preview(s), (at) => insert(s, at)) });
  b.dataset.tip = s.name;
  return b;
}

const nameOf = (p) => (p.team ? `${p.name} (${p.team})` : p.name);
const opened = new Set();

/** Pakete als Kategorien für die Suche */
export const ownCategories = () => (ownEnabled() ? ownPacks().filter((p) => p.count).map((p) => ({ pack: 'own-' + p.id, name: nameOf(p), count: String(p.count) })) : []);

/** Abschnitte für das Formen-Panel, je Paket einer. Geladen wird erst beim Aufklappen. */
export function ownSections(drag, dragged) {
  if (!ownEnabled()) return [];
  return ownPacks().filter((p) => p.count).map((p) => {
    const grid = h('div', { class: 'shape-grid', role: 'group', 'aria-label': nameOf(p) });
    const fill = async () => {
      if (grid.dataset.done) return;
      if (!shapes.has(p.id)) grid.replaceChildren(h('p', { class: 'muted small shape-status' }, T('Symbole werden geladen …')));
      await loadPack(p);
      const got = shapes.get(p.id);
      if (!got) return grid.replaceChildren(h('p', { class: 'muted small shape-status' }, T('Die Symbole konnten nicht geladen werden.')));
      grid.dataset.done = '1';
      grid.replaceChildren(...got.list.map((s) => ownShapeButton(s, drag, dragged)));
      if (grid.firstChild) grid.firstChild.tabIndex = 0;
      return undefined;
    };
    const head = h('button', { class: 'shape-group-head', type: 'button', 'aria-expanded': String(opened.has(p.id)), onclick: () => {
      if (opened.has(p.id)) opened.delete(p.id);
      else opened.add(p.id);
      head.setAttribute('aria-expanded', String(opened.has(p.id)));
      grid.hidden = !opened.has(p.id);
      if (!grid.hidden) fill();
    } }, h('span', { class: 'shape-chev', html: ICONS.chevDown || '' }), h('span', { class: 'shape-group-name' }, nameOf(p)), h('span', { class: 'muted small' }, String(p.count)));
    grid.hidden = !opened.has(p.id);
    if (!grid.hidden) fill();
    return h('section', { class: 'shape-group own-pack', 'data-pack': p.id, 'data-cat': 'own-' + p.id }, head, grid);
  });
}

const plain = (s) => String(s).normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();
/** Treffer der Suche. later() meldet sich, wenn noch Pakete nachgeladen wurden. */
export function searchOwn(query, later) {
  if (!ownEnabled()) return [];
  const words = plain(query).split(/\s+/).filter(Boolean), missing = ownPacks().filter((p) => p.count && !shapes.has(p.id) && !failed.has(p.id));
  if (missing.length) Promise.all(missing.map(loadPack)).then(later);
  return ownPacks().flatMap((p) => (shapes.get(p.id)?.list || []).filter((s) => words.every((w) => plain(`${s.name} ${p.name}`).includes(w))));
}

/* ---------------- Hochladen und verwalten ---------------- */

function ownerChoice() {
  if (!state.teams.length) return null;
  const pick = h('select', {}, h('option', { value: '' }, T('Nur mir')), state.teams.map((t) => h('option', { value: t.id }, T`Team „${t.name}“`)));
  return { el: h('label', {}, T('Das Paket gehört'), pick, h('span', { class: 'field-hint' }, T('Formen eines Teams sehen alle Mitglieder.'))), value: () => (pick.value ? { teamId: pick.value } : {}) };
}

export const uploadOwn = (done, pack = null) => pickFiles((files) => importFiles(files, pack, done, { ...TARGET, owner: ownerChoice() }));

async function removeDialog(p, done) {
  await loadPack(p);
  const got = shapes.get(p.id);
  if (!got) return toast(T('Die Symbole konnten nicht geladen werden.'));
  let changed = false;
  const list = h('ul', { class: 'own-shape-list' }, got.list.map((s) => {
    const li = h('li', {}, h('span', { html: preview(s) }), h('span', { class: 'shape-group-name' }, s.name),
      h('button', { type: 'button', class: 'btn small danger', 'aria-label': T`„${s.name}“ entfernen`, onclick: async () => {
        try {
          await api(`${API}/${encodeURIComponent(p.id)}/icons/${s.n}`, { method: 'DELETE' });
        } catch (e) {
          return toast(e.message);
        }
        changed = true;
        const next = li.nextElementSibling || li.previousElementSibling;
        li.remove();
        return next?.querySelector('button')?.focus();
      } }, T('Entfernen')));
    return li;
  }));
  return modal(T('Formen entfernen'), list, { onClose: () => changed && done() });
}

/** Abschnitt „Meine Formen“ in der Formenverwaltung */
export function manageOwn(done) {
  if (!ownEnabled()) return null;
  const act = (label, onclick, cls = '') => h('button', { type: 'button', class: 'btn small' + cls, onclick }, label);
  return h('section', { class: 'own-manage' }, h('div', { class: 'pop-title' }, T('Eigene Formen')),
    h('p', { class: 'muted small' }, T('Lade SVG-Dateien oder ein ZIP-Archiv hoch, für dich oder ein Team, das du verwaltest. Auf dem Board liegt danach eine Kopie als Bild. Achte auf die Nutzungsrechte der Zeichnungen.')),
    ownPacks().map((p) => h('div', { class: 'own-pack-row', 'data-pack': p.id }, h('div', {}, h('strong', {}, nameOf(p)), ' ', h('span', { class: 'muted small' }, p.count === 1 ? T('1 Symbol') : T`${p.count} Symbole`),
      p.source ? h('div', { class: 'muted small shape-source' }, p.source) : null),
    p.mayEdit ? h('div', { class: 'row wrap' }, act(T('Symbole hinzufügen'), () => uploadOwn(done, p)), act(T('Bearbeiten'), () => editPack(p, done, TARGET)),
      p.count ? act(T('Formen entfernen …'), () => removeDialog(p, done)) : null,
      act(T('Löschen'), async () => {
        if (!(await confirmDialog(T('Formenpaket löschen'), T`Das Paket „${p.name}“ wird gelöscht. Formen daraus, die schon auf Boards liegen, bleiben dort.`, T('Löschen'), true))) return;
        await api(`${API}/${encodeURIComponent(p.id)}`, { method: 'DELETE' }).catch((e) => toast(e.message));
        done();
      }, ' danger')) : null)),
    act(T('Eigene Formen hochladen …'), () => uploadOwn(done)));
}
