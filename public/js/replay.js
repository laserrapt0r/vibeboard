// Wiedergabe der gespeicherten Versionen: von der ältesten bis heute, 1- bis 4-fach, und Elemente aus einem alten Stand herauskopieren.
// Was die Person davon sehen darf, entscheidet der Server (versionView in lib/boards.js). Es entstehen keine zusätzlichen Aufzeichnungen.
import { T, LOCALE } from './i18n.js';
import { h, api, ICONS, modal, toast, unionRect, boardBackground } from './util.js';
import { app, getEl, bounds, isFolded, layerShown } from './core.js';
import { describeEl, placeElements } from './ui.js';
import { connectorGeom, elBounds, renderSvgDocument } from './render.js';
import { iconsFor } from './icons.js';

const STEP_MS = 1600; // je Version bei einfacher Geschwindigkeit
const KEEP = 6; // Versionen im Speicher
const MAX_LIST = 400;

// Vergleich zweier Stände, ohne das, was nichts über den Inhalt sagt
const face = (e) => JSON.stringify(Object.keys(e).filter((k) => !['z', 'author', 'reactions', 'votes', 'backdrop', 'ext', 'modLock', 'priv', 'privName', 'anon'].includes(k)).sort().map((k) => [k, e[k]]));
function difference(before, after) {
  const was = new Map(before.map((e) => [e.id, e]));
  let added = 0, changed = 0;
  for (const e of after) {
    const o = was.get(e.id);
    if (!o) added++;
    else if (o !== e && face(o) !== face(e)) changed++;
    was.delete(e.id);
  }
  return { added, changed, removed: was.size };
}

app.on('openReplay', (versions) => {
  const list = [...versions].sort((a, b) => a.createdAt - b.createdAt);
  if (!list.length) return;
  const last = list.length; // letzte Stelle: das Board, wie es jetzt ist
  const cache = new Map();
  let at = 0, frame = null, area = null, playing = false, timer = null, closed = false, ticket = 0;
  const picked = new Set();

  async function load(i) {
    if (i === last) return [...app.els.values()].filter((e) => !e.hidden && e.type !== 'comment' && !isFolded(e.id));
    const v = list[i];
    if (!cache.has(v.id)) {
      cache.set(v.id, api(`/api/boards/${app.boardId}/versions/${v.id}`).then((r) => r.elements
        .filter((e) => !e.layer || layerShown(e.layer))
        // Unveränderte Bilder schickt der Server nicht noch einmal
        .map(({ sameSrc, ...e }) => (sameSrc ? { ...e, src: getEl(e.id)?.src } : e))));
      cache.get(v.id).catch(() => cache.delete(v.id));
      while (cache.size > KEEP) cache.delete(cache.keys().next().value);
    }
    return cache.get(v.id);
  }

  const pic = h('div', { class: 'replay-stage', onclick: (e) => {
    const id = e.target.closest?.('g[data-id]')?.dataset.id;
    if (!id || app.viewOnly) return;
    pause();
    pick(id, !picked.has(id));
  } });
  const range = h('input', { type: 'range', min: 0, max: last, step: 1, value: 0, 'aria-label': T('Version'), 'data-key': 'at', oninput: () => { pause(); show(Number(range.value)); } });
  const when = h('div', { class: 'replay-when', role: 'status' });
  const what = h('div', { class: 'muted small replay-diff' });
  const play = h('button', { type: 'button', class: 'btn primary replay-play', onclick: () => (playing ? pause() : start()) });
  const speed = h('select', { 'aria-label': T('Geschwindigkeit'), 'data-key': 'speed' }, [1, 2, 3, 4].map((n) => h('option', { value: n }, `${n}×`)));
  const step = (icon, title, d) => h('button', { type: 'button', class: 'icon-btn', title, 'aria-label': title, html: ICONS[icon], onclick: () => { pause(); show(Math.max(0, Math.min(last, at + d))); } });
  const items = h('ul', { class: 'replay-items' });
  const box = h('details', { ontoggle: () => fillItems() }, h('summary', {}, T('Elemente dieses Stands als Liste')), items);
  const copy = h('button', { type: 'button', class: 'btn', disabled: true, onclick: takeOver });

  function label() {
    play.replaceChildren(h('span', { html: ICONS[playing ? 'pause' : 'play'] }), playing ? T('Anhalten') : T('Abspielen'));
    copy.disabled = !picked.size || at === last;
    copy.textContent = picked.size === 1 ? T('1 Element ins Board kopieren') : T`${picked.size} Elemente ins Board kopieren`;
  }

  function mark() {
    for (const g of pic.querySelectorAll('g[data-id]')) g.classList.toggle('picked', picked.has(g.dataset.id));
    for (const c of items.querySelectorAll('input')) c.checked = picked.has(c.value);
    label();
  }
  function pick(id, on) {
    if (on) picked.add(id);
    else picked.delete(id);
    mark();
  }
  function fillItems() {
    if (!box.open || !frame) return;
    items.replaceChildren(...frame.slice(0, MAX_LIST).map((e) => h('li', {}, h('label', { class: 'check' }, h('input', { type: 'checkbox', value: e.id, checked: picked.has(e.id), onchange: (ev) => { pause(); pick(e.id, ev.target.checked); } }), describeEl(e, 80)))));
  }

  async function show(i) {
    const mine = ++ticket;
    at = i;
    range.value = String(i);
    let els;
    try {
      els = await load(i);
      await iconsFor(els);
    } catch (e) {
      if (mine === ticket && !closed) {
        pause();
        toast(e.message);
      }
      return false;
    }
    // Inzwischen weitergeschoben oder geschlossen: Dieses Bild will niemand mehr
    if (mine !== ticket || closed) return false;
    const before = frame, byId = new Map(els.map((e) => [e.id, e]));
    frame = els;
    // Der Ausschnitt wächst nur: So springt das Bild zwischen den Ständen nicht
    area = unionRect([area, ...els.map((e) => elBounds(e, (id) => byId.get(id)))].filter((b) => b && [b.x, b.y, b.w, b.h].every(Number.isFinite))) || { x: 0, y: 0, w: 800, h: 450 };
    // Ergebnisse von Skalen gehören zu heute, nicht zu diesem Stand
    pic.innerHTML = renderSvgDocument(els, { bounds: area, padding: 40, board: boardBackground(app.session), ids: true, look: { noVotes: i !== last, lineJumps: !!app.settings.lineJumps } }).svg;
    const v = list[i];
    when.textContent = v ? `${new Date(v.createdAt).toLocaleString(LOCALE, { dateStyle: 'medium', timeStyle: 'short' })}${v.label ? ` · ${v.label}` : ''} (${i + 1}/${last + 1})` : T`Heutiger Stand (${last + 1}/${last + 1})`;
    range.setAttribute('aria-valuetext', when.textContent);
    const d = before && difference(before, els);
    what.textContent = d ? T`Gegenüber dem vorigen Bild: ${d.added} neu, ${d.changed} geändert, ${d.removed} entfernt` : T`Elemente: ${els.length}`;
    for (const id of [...picked]) if (!byId.has(id)) picked.delete(id);
    fillItems();
    mark();
    if (i + 1 < last) load(i + 1).catch(() => {}); // nur die nächste, nicht alle
    return true;
  }

  function pause() {
    playing = false;
    clearTimeout(timer);
    label();
  }
  async function start() {
    playing = true;
    label();
    if (at === last) await show(0);
    const next = () => {
      timer = setTimeout(async () => {
        if (!playing) return;
        if (!(await show(at + 1))) return;
        if (at >= last) pause();
        else if (playing) next();
      }, STEP_MS / Number(speed.value));
    };
    if (playing) next();
  }

  // Als neue Elemente in das heutige Board: Der Server prüft sie wie alles, was jemand einfügt
  function takeOver() {
    if (app.viewOnly || !app.canCopy || !frame || at === last) return;
    const byId = new Map(frame.map((e) => [e.id, e])), take = new Set(picked);
    for (const id of picked) {
      const f = byId.get(id);
      if (f?.type !== 'frame') continue;
      for (const e of frame) {
        if (e.type === 'connector' || e.id === id) continue;
        const b = bounds(e), cx = b.x + b.w / 2, cy = b.y + b.h / 2;
        if (cx >= f.x && cx <= f.x + f.w && cy >= f.y && cy <= f.y + f.h) take.add(e.id);
      }
    }
    for (const e of frame) if (e.type === 'connector' && e.from?.id && e.to?.id && take.has(e.from.id) && take.has(e.to.id)) take.add(e.id);
    const out = frame.filter((e) => take.has(e.id)).map((e) => {
      if (e.type !== 'connector') return structuredClone(e);
      const poly = connectorGeom(e, (id) => byId.get(id))?.poly;
      const end = (x, p) => (x?.id && !take.has(x.id) && p ? { x: p.x, y: p.y } : x);
      return structuredClone({ ...e, from: end(e.from, poly?.[0]), to: end(e.to, poly?.at(-1)) });
    });
    m.close();
    const n = placeElements(out, { select: true }).length;
    if (n) toast(n === 1 ? T('1 Element eingefügt') : T`${n} Elemente eingefügt`);
  }

  const m = modal(T('Wiedergabe der Versionen'), h('div', { class: 'form replay' }, pic, when, what, range,
    h('div', { class: 'row wrap' }, step('chevLeft', T('Vorige Version'), -1), play, step('chevRight', T('Nächste Version'), 1), h('label', { class: 'replay-speed' }, T('Tempo'), speed)),
    h('p', { class: 'muted small' }, T('Gezeigt werden die gespeicherten Versionen, ohne Kommentare und ohne das, was für dich verborgen oder privat ist.')),
    app.viewOnly ? null : [h('p', { class: 'muted small' }, T('Klicke Elemente an, um sie aus einem alten Stand als neue Elemente in das heutige Board zu kopieren.')), box, h('div', { class: 'form-actions' }, copy)]),
  { wide: true, onClose: () => { closed = true; pause(); } });
  label();
  show(0);
  play.focus();
});
