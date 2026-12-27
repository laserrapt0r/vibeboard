// Import in Formenpakete der Administration mit Vorschau: Visio-Schablonen (.vssx), SVG-Dateien und ZIP-Archive damit.
// Ablauf: Schablonen im Original vom Server auf Viren prüfen lassen, erst dann hier umwandeln (stencil-svg.js). Danach prüft und bereinigt der Server jede
// Zeichnung und schickt sie zurück: Die Vorschau zeigt, was gespeichert würde. Beim Import prüft er alles noch einmal.
import { T } from './i18n.js';
import { api, confirmDialog, debounce, existing, h, modal, patientFetch, personHeader, promptDialog, toast } from './util.js';
import { keepFocus } from './keep-focus.js';
import { readZip } from './zip.js';
import { nodesMarkup } from './svg-nodes.js';
import { planImport } from './shape-import.js';
import { ADMIN, portions, reason, resultDialog, upload } from './admin-shapes.js';

const MAX_STENCILS = 50; // Schablonendateien je Import
const MAX_STENCIL = 50 * 1024 * 1024; // Gleiche Grenze in lib/routes/shape-packs.js
const NEW = '';

const title = (file) => file.split('/').pop().replace(/\.\w+$/, '').replace(/[_-]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 60);
const hidden = (path) => /(^|\/)(__MACOSX\/|\.)/.test(path);

/* ---------------- Einlesen ---------------- */

async function scanFile(bytes) {
  const r = await patientFetch(`${ADMIN.url}/scan`, { method: 'POST', body: new Blob([bytes]), credentials: 'same-origin', headers: { 'X-Vibeboard': '1', 'Content-Type': 'application/octet-stream', ...personHeader() } }).catch(() => {
    throw new Error(T('Keine Verbindung zum Server. Bitte versuche es gleich noch einmal.'));
  });
  if (!r.ok) throw new Error((await r.json().catch(() => ({}))).error || T`Der Server hat nicht wie erwartet geantwortet (${r.status}).`);
}

// Liefert { items: [{ name, group, tags, path, lacks, fault }], read(path), name, source, vendor, skipped, problems }
async function collect(files, say, alive) {
  const stencils = [], sources = new Map(), items = [], problems = [];
  const all = { items, problems, name: '', source: '', vendor: '', skipped: 0, variants: 0, read: (path) => sources.get(path)() };
  const addPlan = (plan, key, read) => {
    for (const it of plan.items) {
      const path = `${key}/${it.path}`;
      sources.set(path, () => read(it.path));
      items.push({ ...it, path, tags: '', lacks: [] });
    }
    all.variants += plan.variants;
    all.name ||= plan.name;
    all.source ||= plan.source;
    if (plan.vendor !== 'generic') all.vendor ||= plan.vendor;
  };
  const old = (name) => problems.push({ name, reason: T('Das ältere Format .vss lässt sich nicht lesen. Speichere die Datei in Visio als .vssx.') });
  const macros = (name) => problems.push({ name, reason: T('Schablonen mit Makros (.vssm) lassen sich nicht lesen. Speichere die Datei in Visio als .vssx.') });
  const refuse = (name) => (/m$/i.test(name) ? macros : old)(name);
  const loose = new Map();
  for (const [i, f] of [...files].entries()) {
    if (/\.vssx$/i.test(f.name)) stencils.push({ name: f.name, read: () => f.arrayBuffer() });
    else if (/\.vssm?$/i.test(f.name)) refuse(f.name);
    else if (/\.svg$/i.test(f.name)) {
      if (loose.has(f.name)) problems.push({ name: f.name, reason: T('Eine Datei mit diesem Namen ist schon ausgewählt.') });
      else loose.set(f.name, f);
    }
    else if (/\.zip$/i.test(f.name)) {
      const zip = await readZip(await f.arrayBuffer(), { maxFiles: 50000 }).catch(() => problems.push({ name: f.name, reason: T('Das ZIP-Archiv konnte nicht gelesen werden.') }) && null);
      if (!zip) continue;
      const names = zip.names.filter((n) => !n.endsWith('/') && !hidden(n)), inside = names.filter((n) => /\.vssx$/i.test(n)), before = names.filter((n) => /\.vssm?$/i.test(n));
      for (const n of inside) {
        stencils.push({ name: n, read: async () => {
          const b = await zip.read(n);
          return b.slice().buffer;
        } });
      }
      for (const n of before) refuse(n.split('/').pop());
      const plan = planImport(names, f.name);
      all.skipped += plan.skipped - inside.length - before.length;
      if (plan.items.length) addPlan(plan, 'zip' + i, (p) => zip.text(p));
      all.name ||= title(f.name);
    } else all.skipped++;
  }
  if (loose.size) addPlan(planImport([...loose.keys()], ''), 'svg', (p) => loose.get(p).text());
  if (stencils.length > MAX_STENCILS) problems.push({ name: T`${stencils.length - MAX_STENCILS} weitere Schablonen`, reason: T`Höchstens ${MAX_STENCILS} Schablonen auf einmal.` });
  if (stencils.length) {
    const { readStencil } = await import('./stencil-svg.js').catch(() => {
      throw new Error(T('Keine Verbindung zum Server. Bitte versuche es gleich noch einmal.'));
    });
    for (const [i, s] of stencils.slice(0, MAX_STENCILS).entries()) {
      const name = title(s.name), of = stencils.length > 1 ? ` (${i + 1}/${Math.min(stencils.length, MAX_STENCILS)})` : '';
      try {
        say(T`„${name}“ wird geprüft …` + of);
        const bytes = await s.read();
        if (bytes.byteLength > MAX_STENCIL) throw new Error(reason('zu groß'));
        await scanFile(bytes);
        if (!alive()) return all;
        say(T`„${name}“ wird umgewandelt …` + of);
        const got = await readStencil(bytes, () => new Promise((next) => setTimeout(next))).catch((e) => {
          if (!e.tooLarge) console.warn('Schablone nicht lesbar', e);
          throw new Error(e.tooLarge ? reason('zu groß') : T('Die Schablone konnte nicht gelesen werden.'));
        });
        for (const [k, it] of got.items.entries()) {
          const path = `vssx${i}/${k}`;
          sources.set(path, async () => it.svg);
          items.push({ name: it.name, group: stencils.length > 1 ? name : '', tags: it.tags, path, lacks: it.lacks, ...(it.svg ? {} : { fault: it.lacks.includes('picture') ? T('Enthält nur ein eingebettetes Bild. Formenpakete können nur Vektorgrafik aufnehmen.') : it.lacks.includes('deep') ? reason('Zeichnung zu umfangreich') : it.lacks.includes('broken') ? T('Der Inhalt ist beschädigt.') : reason('keine Zeichnung enthalten') }) });
        }
        if (got.skipped) problems.push({ name, reason: T`${got.skipped} weitere Schablonen: Ein Paket fasst höchstens 3000 Symbole.` });
        all.name ||= name;
      } catch (e) {
        problems.push({ name: s.name.split('/').pop(), reason: e.message });
      }
      if (!alive()) return all;
    }
  }
  return all;
}

/* ---------------- Dialog ---------------- */

const FILTERS = [
  ['all', T('Alle'), () => true], ['on', T('Ausgewählte'), (i) => i.on], ['new', T('Neue'), (i) => !i.fault && !i.twin && !i.clash], ['twin', T('Doppelte und schon vorhandene'), (i) => !!i.twin],
  ['clash', T('Gleicher Name, anderes Bild'), (i) => !!i.clash && !i.twin], ['lacks', T('Unvollständige'), (i) => !i.fault && i.lacks.length > 0], ['fault', T('Nicht übernehmbare'), (i) => !!i.fault],
];

/** files: gewählte Dateien. pack: Paket, das ergänzt wird, oder null. done(): Die Liste der Pakete hat sich geändert. */
export async function importStencils(files, pack, done) {
  let open = true, frozen = false, ready = false, checked = 0;
  const state = { items: [], packs: [], there: new Map(), target: pack?.id || NEW, how: 'skip', filter: 'all', query: '' };
  const status = h('p', { class: 'muted small', role: 'status' }), box = h('div', {}, status);
  const giveUp = (text) => {
    confirmDialog(T('Import abbrechen'), text, T('Import abbrechen'), true).then((ok) => ok && open && m.close());
    return false;
  };
  const m = modal(pack ? T('Symbole hinzufügen') : T('Formenpaket importieren'), box, { wide: true, stay: true, onClose: () => (open = false), mayClose: () => {
    if (frozen) return giveUp(T('Was schon gespeichert ist, bleibt im Paket. Der Rest wird nicht übernommen.'));
    return !state.items.some((i) => i.touched || i.edited) || giveUp(T('Deine Auswahl und deine Anpassungen gehen verloren.'));
  } });
  const say = (t) => (status.textContent = t);
  say(T('Dateien werden gelesen …'));
  let data;
  try {
    [data, state.packs] = await Promise.all([collect(files, say, () => open), api('/api/shape-packs')]);
  } catch (e) {
    if (open) m.close();
    return toast(e.message);
  }
  if (!open) return undefined;
  const problems = data.problems.length ? h('div', { class: 'hint' }, data.problems.slice(0, 20).map((p) => h('div', {}, h('strong', {}, p.name), ': ', p.reason)), data.problems.length > 20 ? h('div', {}, T`… und ${data.problems.length - 20} weitere.`) : null) : null;
  if (!data.items.length) {
    box.replaceChildren(...existing(h('p', {}, T('Keine Symbole gefunden. Möglich sind Visio-Schablonen (.vssx), SVG-Dateien und ZIP-Archive damit.')), problems));
    return undefined;
  }
  state.items = data.items.map((it) => ({ ...it, on: false, touched: false, mode: '', same: [], twin: '', clash: false, over: null }));
  const packName = (id) => state.packs.find((p) => p.id === id)?.name || '';

  /* ---- Einordnen: schon vorhanden, gleicher Name, Vorauswahl ---- */

  // clash: Den Namen gibt es im Zielpaket schon. over: Nummer des Symbols, das dieses hier ersetzen kann. Jedes vorhandene ist nur für eines vorgesehen,
  // zuerst für das mit derselben Zeichnung, dann für das aus derselben Gruppe, auch wenn diese abgewählt sind: Sonst überschriebe ein gleichnamiges ihre Zeichnung.
  const match = () => {
    const there = state.there.get(state.target), taken = new Set();
    const claim = (it, found) => {
      if (found) taken.add(it.over = found.n);
    };
    const named = (it) => there?.get(it.name.toLowerCase()) || [];
    const here = (it) => it.same.filter((s) => s.pack === state.target).map((s) => s.n);
    for (const it of state.items) {
      Object.assign(it, { clash: named(it).length > 0, over: null });
      const own = here(it);
      claim(it, named(it).find((x) => own.includes(x.n) && !taken.has(x.n)));
      for (const n of own) taken.add(n);
    }
    for (const it of state.items) {
      if (!it.fault && !here(it).length) claim(it, named(it).find((x) => x.group === it.group && !taken.has(x.n)));
    }
    for (const it of state.items) if (!it.fault && it.over === null && !here(it).length) claim(it, named(it).find((x) => !taken.has(x.n)));
  };
  const sort = () => {
    const seen = new Map();
    match();
    for (const it of state.items) {
      const twin = it.same.find((s) => s.pack === state.target) || it.same[0], first = it.print && seen.get(it.print);
      it.twin = twin ? T`Schon in „${packName(twin.pack)}“` : first ? T`Gleiche Zeichnung wie „${first.name}“` : '';
      if (!it.touched) it.on = !it.fault && !!it.checked && !it.twin && !it.lacks.includes('picture') && !(it.clash && state.how === 'skip');
      // Ein wegen seines Namens übersprungenes Exemplar vertritt die anderen nicht
      if (it.print && !first && (it.on || it.touched)) seen.set(it.print, it);
    }
  };
  // Was mit einem Symbol passiert, dessen Namen es im Paket schon gibt
  const modeOf = (it) => it.mode || (state.how === 'replace' ? 'replace' : 'both');

  const replaces = (it) => it.over !== null && modeOf(it) === 'replace';

  /* ---- Kacheln ---- */

  const picture = (it) => {
    if (!it.drawing) return h('span', { class: 'stencil-pic none', 'aria-hidden': 'true' }, it.fault ? '–' : '…');
    it.url ||= 'data:image/svg+xml,' + encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="${it.drawing.vb.map(Number).join(' ')}">${nodesMarkup(it.drawing.nodes)}</svg>`);
    return h('img', { class: 'stencil-pic', src: it.url, alt: '', loading: 'lazy', decoding: 'async' });
  };
  const noteOf = (it) => it.fault || (it.on && replaces(it) ? T('Ersetzt das vorhandene Symbol') : '') || it.twin || (it.clash ? T('Name schon vergeben') : '') || (it.lacks.length ? it.lackText : '');
  const paint = (it) => {
    const note = noteOf(it);
    it.tile.classList.toggle('on', it.on);
    it.tile.classList.toggle('fault', !!it.fault);
    it.check.checked = it.on;
    it.check.disabled = !!it.fault || !it.checked;
    it.label.textContent = it.name;
    it.note.textContent = note;
    it.adjust.setAttribute('aria-label', `${T('Anpassen')}: ${it.name}`);
    it.tile.title = [it.name, note, ...(it.lacks.length && note !== it.lackText ? [it.lackText] : [])].filter(Boolean).join('\n');
  };
  const build = (it) => {
    it.check = h('input', { type: 'checkbox', 'data-focus': 'on:' + it.path, onchange: () => {
      it.on = it.check.checked;
      it.touched = true;
      paint(it);
      count();
    } });
    it.label = h('span', { class: 'stencil-name' });
    it.note = h('span', { class: 'stencil-note' });
    it.pic = picture(it);
    it.adjust = h('button', { type: 'button', class: 'btn small', 'data-focus': 'edit:' + it.path, onclick: () => edit(it) }, T('Anpassen'));
    it.tile = h('div', { class: 'stencil-tile' }, h('label', {}, it.check, it.pic, it.label, it.note), it.adjust);
    paint(it);
  };

  function edit(it) {
    const name = h('input', { type: 'text', maxlength: 80, required: true, value: it.name }), group = h('input', { type: 'text', maxlength: 60, value: it.group, list: 'stencil-groups' });
    const tags = h('input', { type: 'text', maxlength: 300, value: it.tags });
    const mode = it.clash ? h('select', {}, h('option', { value: 'skip' }, T('Überspringen')), h('option', { value: 'both' }, T('Beide behalten')), it.over !== null ? h('option', { value: 'replace' }, T('Vorhandenes ersetzen')) : null) : null;
    const was = !it.on ? 'skip' : replaces(it) ? 'replace' : 'both';
    if (mode) mode.value = was;
    const dlg = modal(T('Symbol anpassen'), h('form', { class: 'form', onsubmit: (e) => {
      e.preventDefault();
      Object.assign(it, { name: name.value.trim() || it.name, group: group.value.trim(), tags: tags.value.trim(), edited: true });
      // Wer entscheidet, was mit einem vergebenen Namen passiert, will das Symbol auch haben
      if (mode && mode.value !== was) Object.assign(it, { mode: mode.value === 'skip' ? '' : mode.value, on: mode.value !== 'skip' && !it.fault, touched: true });
      dlg.close();
      list();
    } },
    it.drawing ? h('div', { class: 'stencil-large' }, picture(it)) : null,
    noteOf(it) || it.lacks.length ? h('p', { class: 'muted small' }, [...new Set([noteOf(it), it.lacks.length ? it.lackText : ''])].filter(Boolean).join(' ')) : null,
    h('label', {}, T('Name'), name), h('label', {}, T('Gruppe'), group), h('datalist', { id: 'stencil-groups' }, [...new Set(state.items.map((i) => i.group))].filter(Boolean).map((g) => h('option', { value: g }))),
    h('label', {}, T('Stichwörter für die Suche'), tags), mode ? h('label', {}, T('Den Namen gibt es im Paket schon'), mode) : null,
    h('div', { class: 'form-actions' }, h('button', { type: 'submit', class: 'btn primary' }, T('Übernehmen')))));
    name.focus();
  }

  const grid = h('div', { class: 'stencil-list' }), totals = h('p', { class: 'muted small', 'aria-live': 'polite' });
  const shown = () => {
    const test = FILTERS.find(([k]) => k === state.filter)[2], words = state.query.toLowerCase().split(/\s+/).filter(Boolean);
    return state.items.filter((it) => test(it) && words.every((w) => `${it.name} ${it.group} ${it.tags}`.toLowerCase().includes(w)));
  };
  const set = (items, on) => {
    for (const it of items) if (!it.fault && it.checked) Object.assign(it, { on, touched: true });
    for (const it of items) paint(it);
    count();
  };
  function count() {
    const on = state.items.filter((i) => i.on).length, n = (f) => state.items.filter(FILTERS.find(([k]) => k === f)[2]).length;
    totals.textContent = [T`${on} von ${state.items.length} ausgewählt`, ...[['twin', T('doppelt oder schon vorhanden')], ['clash', T('mit vergebenem Namen')], ['fault', T('nicht übernehmbar')]].map(([k, t]) => n(k) && `${n(k)} ${t}`)].filter(Boolean).join(' · ');
    go.disabled = frozen || !ready || !on;
    howRow.hidden = !state.items.some((i) => i.clash && !i.twin);
  }
  const list = () => keepFocus(grid, draw);
  function draw() {
    sort();
    const groups = new Map(), all = shown();
    for (const it of all) {
      if (groups.has(it.group)) groups.get(it.group).push(it);
      else groups.set(it.group, [it]);
    }
    for (const it of all) paint(it);
    grid.replaceChildren(...(all.length ? [...groups].sort(([a], [b]) => a.localeCompare(b)).map(([g, items]) => h('section', {},
      h('div', { class: 'stencil-head' }, h('h3', {}, g || T('Ohne Gruppe'), h('span', { class: 'muted' }, ` ${items.length}`)),
        h('button', { type: 'button', class: 'btn small', 'data-focus': 'all:' + g, 'aria-label': `${T('Alle auswählen')}: ${g || T('Ohne Gruppe')}`, onclick: () => set(items, true) }, T('Alle auswählen')), h('button', { type: 'button', class: 'btn small', 'data-focus': 'none:' + g, 'aria-label': `${T('Keine auswählen')}: ${g || T('Ohne Gruppe')}`, onclick: () => set(items, false) }, T('Keine auswählen')),
        h('button', { type: 'button', class: 'btn small', 'data-focus': 'name:' + g, 'aria-label': `${T('Umbenennen')}: ${g || T('Ohne Gruppe')}`, onclick: async () => {
          const name = await promptDialog(T('Gruppe umbenennen'), T('Name der Gruppe'), g, { max: 60 });
          if (name === null || name === undefined) return;
          for (const it of state.items) if (it.group === g) Object.assign(it, { group: name.trim(), edited: true });
          list();
          [...grid.querySelectorAll('[data-focus]')].find((el) => el.dataset.focus === 'name:' + name.trim())?.focus({ preventScroll: true });
        } }, T('Umbenennen'))),
      h('div', { class: 'stencil-grid' }, items.map((i) => i.tile)))) : [h('p', { class: 'muted' }, T('Keine Treffer.'))]));
    count();
  }

  /* ---- Ziel und Bedienung ---- */

  const name = h('input', { type: 'text', maxlength: 80, value: data.name }), source = h('input', { type: 'text', maxlength: 300, value: data.source, placeholder: T('z. B. Hersteller, Name des Symbolsatzes, Lizenz') });
  const target = h('select', {}, h('option', { value: NEW }, T('Neues Paket')), state.packs.map((p) => h('option', { value: p.id }, p.name)));
  target.value = state.target;
  const fresh = h('div', { class: 'form-row' }, h('label', {}, T('Name des Pakets'), name), h('label', {}, T('Herkunft und Lizenz'), source));
  const how = h('select', { onchange: () => {
    state.how = how.value;
    // Die Wahl gilt für alle mit vergebenem Namen, auch für schon von Hand gesetzte
    for (const it of state.items) if (it.clash && !it.twin) Object.assign(it, { touched: false, mode: '' });
    list();
  } }, h('option', { value: 'skip' }, T('Überspringen')), h('option', { value: 'replace' }, T('Vorhandene ersetzen (gilt auch auf bestehenden Boards)')), h('option', { value: 'both' }, T('Beide behalten')));
  const howRow = h('label', { hidden: true }, T('Bei gleichem Namen und anderem Bild'), how);
  let fitted = state.target; // Ziel, für das die Auswahl gilt
  const aim = async () => {
    const id = state.target = target.value;
    fresh.hidden = state.target !== NEW;
    if (state.target !== NEW && !state.there.has(state.target)) {
      const p = await api('/api/shape-packs/' + id).catch((e) => toast(e.message));
      if (p) {
        const names = new Map(), groups = new Map(p.groups.map(([k, g]) => [Number(k), g]));
        for (const [n, grp, label] of p.icons) names.set(label.toLowerCase(), [...(names.get(label.toLowerCase()) || []), { n, group: groups.get(grp) || '' }]);
        state.there.set(id, names);
      }
      if (id !== state.target) return; // Inzwischen ein anderes Ziel
    }
    if (fitted !== id && (id === NEW || state.there.has(id))) {
      // Was von Hand gewählt wurde, galt dem vorigen Ziel. Im neuen kann dasselbe eine Dopplung sein oder etwas anderes ersetzen
      fitted = id;
      sort();
      for (const it of state.items) Object.assign(it, { mode: '' }, it.on && (it.twin || it.clash) ? { touched: false } : {});
    }
    list();
  };
  target.onchange = aim;
  const query = h('input', { type: 'search', placeholder: T('Symbole suchen'), 'aria-label': T('Symbole suchen'), oninput: debounce(() => {
    state.query = query.value;
    list();
  }, 150) });
  const filter = h('select', { 'aria-label': T('Anzeigen'), onchange: () => {
    state.filter = filter.value;
    list();
  } }, FILTERS.map(([k, t]) => h('option', { value: k }, t)));
  const go = h('button', { type: 'submit', class: 'btn primary', disabled: true }, T('Importieren')), again = h('button', { type: 'button', class: 'btn', hidden: true, onclick: () => void preview() }, T('Erneut versuchen'));

  /* ---- Vorschau vom Server ---- */

  const queue = state.items.filter((i) => !i.fault);
  async function preview() {
    again.hidden = true;
    try {
      say(T`${checked} von ${queue.length} Symbolen geprüft …`);
      for await (const { icons, sent, bad, next } of portions(queue, data.read, ADMIN.bytes, checked)) {
        const res = icons.length ? (await api(`${ADMIN.url}/preview`, { method: 'POST', body: { icons }, quiet: true })).items : [];
        if (!open) return;
        for (const b of bad) b.item.fault = reason(b.reason);
        for (const [i, it] of sent.entries()) {
          const r = res[i];
          if (r?.drawing) Object.assign(it, { drawing: r.drawing, print: r.print, same: r.same });
          else it.fault = reason(r?.reason || 'Zeichnung zu umfangreich');
        }
        for (const it of [...sent, ...bad.map((b) => b.item)]) {
          it.checked = true;
          // Vor der Prüfung gewählt: gilt nur, wenn das Symbol brauchbar und noch nicht vorhanden ist
          if (it.on && (it.fault || it.same.length)) Object.assign(it, { on: false, touched: false });
          const pic = picture(it);
          it.pic.replaceWith(pic);
          it.pic = pic;
        }
        checked = next;
        say(T`${checked} von ${queue.length} Symbolen geprüft …`);
        list();
      }
      ready = true;
      say('');
      list();
    } catch (e) {
      if (!open) return;
      say(e.message);
      again.hidden = false;
    }
  }

  /* ---- Import ---- */

  const so = { at: 0, added: 0, replaced: 0, rejected: [] };
  let unclear = false; // Vielleicht ist schon etwas gespeichert
  let known = null, chosen = null; // Paket auf dem Server und Auswahl: Nach einem gescheiterten Versuch macht der nächste dort weiter
  const freeze = (on) => {
    frozen = on;
    for (const el of [bar, grid, target, how]) el.inert = on;
  };
  const saved = () => T`Import abgebrochen. Gespeicherte Symbole: ${so.added + so.replaced}.`;
  const submit = async (e) => {
    e.preventDefault();
    if (state.target === NEW && !name.value.trim()) {
      name.focus();
      return say(T('Bitte gib dem Paket einen Namen.'));
    }
    if (state.target !== NEW && !state.there.has(state.target)) return void aim(); // Ohne den Inhalt des Pakets fehlt die Prüfung auf gleiche Namen
    freeze(true);
    go.disabled = true;
    chosen ||= pick();
    try {
      if (state.target !== NEW) known = { id: state.target };
      else {
        const now = { name: name.value, source: source.value };
        if (!known) known = { ...now, id: (await api(ADMIN.url, { method: 'POST', body: now })).id };
        else if (now.name !== known.name || now.source !== known.source) {
          await api(`${ADMIN.url}/${known.id}`, { method: 'PATCH', body: now });
          Object.assign(known, now);
        }
      }
      await upload(ADMIN, known.id, { plan: { items: chosen }, read: data.read }, so, (n, total) => {
        say(T`${n} von ${total} Dateien verarbeitet …`);
        return open;
      });
      if (so.at < chosen.length) {
        toast(saved(), 6000);
        return void done();
      }
      if (open) m.close();
      resultDialog(so.added, so.rejected, so.replaced);
      done();
    } catch (ex) {
      if (!open) toast(`${ex.message} ${saved()}`, 8000);
      say(ex.message);
      // Solange nichts gespeichert ist, lässt sich noch alles ändern. Ohne klare Antwort steht das nicht fest: Dann geht nur dieselbe Portion noch einmal hin.
      unclear ||= !!known && !(ex.status >= 400 && ex.status < 500);
      if (!so.at && (!known || (state.target !== NEW && !unclear))) {
        delete so.once;
        chosen = known = null;
        freeze(false);
      }
      go.disabled = false;
      if (known) done(); // Die Liste zeigt, was schon da ist
    }
    return undefined;
  };
  const pick = () => state.items.filter((i) => i.on).map((it) => ({ name: it.name, group: it.group, tags: it.tags, path: it.path, ...(replaces(it) ? { replace: it.over } : {}) }));

  const { lackText } = data.items.some((i) => i.lacks.length) ? await import('./stencil-svg.js') : {};
  for (const it of state.items) {
    if (it.lacks.length) it.lackText = it.lacks.map(lackText).join(' ');
    build(it);
  }
  const vendor = { aws: 'AWS', azure: 'Azure', gcp: 'Google Cloud' }[data.vendor], n = state.items.length;
  const bar = h('div', { class: 'stencil-bar' }, query, filter, h('button', { type: 'button', class: 'btn small', onclick: () => set(shown(), true) }, T('Alle angezeigten auswählen')), h('button', { type: 'button', class: 'btn small', onclick: () => set(shown(), false) }, T('Keine auswählen')));
  // Die Eingabetaste in der Suche oder auf einem Kästchen soll nicht importieren
  for (const el of [bar, grid]) el.addEventListener('keydown', (e) => e.key === 'Enter' && e.target.matches('input') && e.preventDefault());
  box.className = 'stencil-import';
  box.replaceChildren(h('form', { class: 'form', onsubmit: submit },
    h('p', {}, n === 1 ? T('1 Symbol erkannt.') : T`${n} Symbole erkannt.`, ' ', vendor ? T`Aufbau erkannt: ${vendor}.` : '', ' ', data.skipped > 0 ? T`${data.skipped} andere Dateien werden übersprungen.` : '', ' ', data.variants > 0 ? T`Weitere Größen oder Farben derselben Symbole, die entfallen: ${data.variants}.` : ''),
    problems, h('label', {}, T('Importieren in'), target), fresh, howRow, bar, totals, grid,
    h('div', { class: 'stencil-foot' }, h('p', { class: 'muted small' }, T('Bitte prüfe vor dem Import, ob die Bedingungen des Herstellers die Nutzung hier erlauben. Alle Angemeldeten sehen das Paket.')), status, h('div', { class: 'form-actions' }, again, go))));
  await aim();
  await preview();
  return undefined;
}
