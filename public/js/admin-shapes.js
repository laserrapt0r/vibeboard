// Eigene Formenpakete: aus SVG-Dateien oder ZIP-Archiven füllen, umbenennen und löschen. Für die Administration (Pakete für alle) und über
// own-shapes.js für Personen und Teams. Pakete der Administration importiert ein eigener Dialog mit Vorschau (stencil-import.js).
import { T } from './i18n.js';
import { h, api, toast, modal, confirmDialog } from './util.js';
import { readZip } from './zip.js';
import { planImport } from './shape-import.js';
import { vendorLinks } from './stencil-sources.js';

const BATCH = 50;
// Pakete der Administration. bytes: Umfang der Zeichnungen je Aufruf
export const ADMIN = { url: '/api/admin/shape-packs', bytes: 20e6 };
const MAX_FILE = 512 * 1024; // Gleiche Grenze in lib/svg-clean.js

// Gründe des Servers (lib/svg-clean.js, lib/routes/shape-packs.js) in der Sprache der Oberfläche
const REASONS = {
  leer: T('Die Datei ist leer.'),
  'zu groß': T('Die Datei ist zu groß.'),
  'Entitäten sind nicht erlaubt': T('Die Datei enthält XML-Entitäten.'),
  'keine gültige SVG-Datei': T('Keine gültige SVG-Datei.'),
  'Größe fehlt (viewBox oder width/height)': T('Die Datei hat keine Größenangabe.'),
  'zu tief verschachtelt': T('Die Zeichnung ist zu tief verschachtelt.'),
  'zu viele Elemente': T('Die Zeichnung hat zu viele Elemente.'),
  'zu viele Stilregeln': T('Die Zeichnung hat zu viele Stilregeln.'),
  'Deine Grenze für eigene Formen ist erreicht.': T('Deine Grenze für eigene Formen ist erreicht. Lösche zuerst andere.'),
  'keine Zeichnung enthalten': T('Die Datei enthält nichts Darstellbares.'),
  'Zeichnung zu umfangreich': T('Die Zeichnung ist zu umfangreich.'),
  'Das Paket ist voll.': T('Das Paket ist voll.'),
  'Symbol nicht gefunden.': T('Das Symbol, das ersetzt werden sollte, gibt es nicht mehr.'),
};
export const reason = (r) => REASONS[r] || r;

const kb = (n) => `${Math.max(1, Math.round(n / 1024)).toLocaleString()} KB`;

// Dateien einlesen: ein ZIP-Archiv oder beliebig viele SVG-Dateien. Gelesen wird erst beim Hochladen.
async function collect(files) {
  const list = [...files];
  if (list.length === 1 && /\.zip$/i.test(list[0].name)) {
    const zip = await readZip(await list[0].arrayBuffer(), { maxFiles: 50000 }).catch(() => {
      throw new Error(T('Das ZIP-Archiv konnte nicht gelesen werden.'));
    });
    return { plan: planImport(zip.names, list[0].name), read: (p) => zip.text(p) };
  }
  const byName = new Map(list.filter((f) => /\.svg$/i.test(f.name)).map((f) => [f.name, f]));
  return { plan: planImport([...byName.keys()], ''), read: (p) => byName.get(p).text(), sizes: new Map([...byName].map(([k, f]) => [k, f.size])) };
}

// Dateien in Portionen, die in einen Aufruf passen: { icons, sent: Einträge dazu, bad: nicht lesbare mit Grund, next: Stelle danach }
export async function* portions(items, read, bytes, from = 0) {
  let icons = [], sent = [], bad = [], size = 0;
  const pack = (next) => {
    const out = { icons, sent, bad, next };
    [icons, sent, bad, size] = [[], [], [], 0];
    return out;
  };
  for (let i = from; i < items.length; i++) {
    const it = items[i], svg = await read(it.path).catch(() => null);
    if (svg == null) bad.push({ item: it, name: it.name, reason: T('Die Datei konnte nicht gelesen werden.') });
    else if (svg.length > MAX_FILE) bad.push({ item: it, name: it.name, reason: 'zu groß' });
    else {
      // In der Übertragung zählen Bytes, nicht Zeichen, und Anführungszeichen doppelt
      const more = new Blob([JSON.stringify(svg)]).size + 600;
      if (size + more > bytes && icons.length) yield pack(i);
      icons.push({ name: it.name, group: it.group, svg, ...(it.tags ? { tags: it.tags } : {}), ...(it.replace !== undefined ? { replace: it.replace } : {}) });
      sent.push(it);
      size += more;
    }
    if ((i + 1) % BATCH === 0 || i + 1 === items.length) yield pack(i + 1);
  }
}

// so: { at, added, replaced, rejected, once }, der bestätigte Stand. Scheitert eine Portion, macht der nächste Versuch bei ihr weiter, mit derselben Kennung
// (once): Hat der Server sie schon gespeichert und nur die Antwort ging verloren, antwortet er wie beim ersten Mal. progress() === false hält danach an.
export async function upload(target, packId, data, so, progress) {
  const { items } = data.plan;
  for await (const { icons, bad, next } of portions(items, data.read, target.bytes, so.at)) {
    so.once ||= Array.from(crypto.getRandomValues(new Uint8Array(12)), (b) => b.toString(16).padStart(2, '0')).join('');
    const res = icons.length ? await api(`${target.url}/${packId}/icons`, { method: 'POST', body: { icons, once: so.once } }) : { added: [], rejected: [] };
    so.added += res.added.length;
    so.replaced = (so.replaced || 0) + (res.replaced?.length || 0);
    so.rejected.push(...bad, ...res.rejected);
    so.at = next;
    delete so.once;
    if (progress(next, items.length) === false) return;
  }
}

export function resultDialog(added, rejected, replaced = 0) {
  const lines = rejected.slice(0, 30).map((r) => h('li', {}, h('strong', {}, r.name), ': ', reason(r.reason)));
  modal(T('Import abgeschlossen'), h('div', { class: 'form' },
    h('p', {}, added === 1 ? T('1 Symbol wurde übernommen.') : T`${added} Symbole wurden übernommen.`),
    replaced ? h('p', {}, replaced === 1 ? T('1 Symbol wurde ersetzt.') : T`${replaced} Symbole wurden ersetzt.`) : null,
    rejected.length ? h('p', {}, rejected.length === 1 ? T('1 Datei wurde abgelehnt:') : T`${rejected.length} Dateien wurden abgelehnt:`) : null,
    lines.length ? h('ul', { class: 'small' }, lines) : null,
    rejected.length > 30 ? h('p', { class: 'muted small' }, T`… und ${rejected.length - 30} weitere.`) : null));
}

// Import: erkennen, Namen und Herkunft bestätigen, hochladen. pack: vorhandenes Paket oder null für ein neues.
// target: { url, bytes, owner?: { el: Auswahl, wem das Paket gehört, value(): Angabe dazu } }
export async function importFiles(files, pack, done, target) {
  let data;
  try {
    data = await collect(files);
  } catch (e) {
    return toast(e.message);
  }
  const { plan } = data;
  if (!plan.items.length) return toast(T('Keine SVG-Dateien gefunden.'));
  const groups = new Map();
  for (const it of plan.items) groups.set(it.group, (groups.get(it.group) || 0) + 1);
  const name = h('input', { type: 'text', maxlength: 80, required: true, value: pack ? pack.name : plan.name });
  const source = h('input', { type: 'text', maxlength: 300, value: pack ? pack.source : plan.source, placeholder: T('z. B. Hersteller, Name des Symbolsatzes, Lizenz') });
  const status = h('p', { class: 'muted small', role: 'status' });
  const go = h('button', { type: 'submit', class: 'btn primary' }, T('Importieren'));
  const vendor = { aws: 'AWS', azure: 'Azure', gcp: 'Google Cloud' }[plan.vendor];
  const summary = plan.items.length === 1 ? T('1 Symbol erkannt.') : T`${plan.items.length} Symbole erkannt.`;
  let known = pack; // Paket auf dem Server, auch nach einem gescheiterten Versuch: Der nächste füllt es weiter, statt ein zweites anzulegen
  const so = { at: 0, added: 0, rejected: [] };
  const form = h('form', { class: 'form', onsubmit: async (e) => {
    e.preventDefault();
    go.disabled = true;
    const now = { name: name.value, source: source.value };
    try {
      if (!known) {
        known = { ...now, id: (await api(target.url, { method: 'POST', body: { ...now, ...target.owner?.value() } })).id };
        target.owner?.el.querySelector('select')?.setAttribute('disabled', ''); // Wem es gehört, steht jetzt fest
      } else if (now.name !== known.name || now.source !== known.source) {
        await api(`${target.url}/${known.id}`, { method: 'PATCH', body: now });
        known = { ...known, ...now };
      }
      await upload(target, known.id, data, so, (n, total) => (status.textContent = T`${n} von ${total} Dateien verarbeitet …`));
      m.close();
      resultDialog(so.added, so.rejected);
      done();
    } catch (ex) {
      status.textContent = ex.message;
      go.disabled = false;
      if (known) done(); // Die Liste zeigt, was schon da ist
    }
  } },
  h('p', {}, summary, ' ', vendor ? T`Aufbau erkannt: ${vendor}.` : '', ' ', plan.skipped ? T`${plan.skipped} andere Dateien werden übersprungen.` : ''),
  groups.size > 1 ? h('p', { class: 'muted small' }, [...groups].slice(0, 16).map(([g, n]) => `${g || T('Ohne Gruppe')} (${n})`).join(' · ') + (groups.size > 16 ? ' …' : '')) : null,
  h('label', {}, T('Name des Pakets'), name),
  pack ? null : target.owner?.el,
  h('label', {}, T('Herkunft und Lizenz'), source, h('span', { class: 'field-hint' }, T('Erscheint in der Formenverwaltung bei allen, die das Paket nutzen.'))),
  status,
  h('div', { class: 'form-actions' }, go));
  const m = modal(pack ? T('Symbole hinzufügen') : T('Formenpaket importieren'), form);
  name.focus();
  return undefined;
}

export function pickFiles(onPick, accept = '.zip,.svg,image/svg+xml,application/zip') {
  const input = h('input', { type: 'file', accept, multiple: true, hidden: true, onchange: () => {
    if (input.files.length) onPick(input.files);
    input.remove();
  } });
  document.body.append(input);
  input.click();
}

export function editPack(p, done, target = ADMIN) {
  const name = h('input', { type: 'text', maxlength: 80, required: true, value: p.name });
  const source = h('input', { type: 'text', maxlength: 300, value: p.source });
  const err = h('p', { class: 'form-error', hidden: true });
  const m = modal(T('Formenpaket bearbeiten'), h('form', { class: 'form', onsubmit: async (e) => {
    e.preventDefault();
    try {
      await api(`${target.url}/${p.id}`, { method: 'PATCH', body: { name: name.value, source: source.value } });
      m.close();
      done();
    } catch (ex) {
      err.textContent = ex.message;
      err.hidden = false;
    }
  } }, h('label', {}, T('Name des Pakets'), name), h('label', {}, T('Herkunft und Lizenz'), source), err, h('div', { class: 'form-actions' }, h('button', { type: 'submit', class: 'btn primary' }, T('Speichern')))));
}

// Abschnitt für „Design & Vorlagen“
export async function customPacksSection() {
  const box = h('div', { class: 'custom-packs' });
  const start = (pack = null) => pickFiles(async (files) => {
    const mod = await import('./stencil-import.js').catch(() => null);
    if (!mod) return toast(T('Keine Verbindung zum Server. Bitte versuche es gleich noch einmal.'));
    return mod.importStencils(files, pack, render);
  }, '.vssx,.vss,.zip,.svg,image/svg+xml,application/zip,application/vnd.ms-visio.stencil');
  const render = async () => {
    const packs = await api('/api/shape-packs').catch((e) => {
      toast(e.message);
      return [];
    });
    const rows = packs.map((p) => h('tr', {},
      h('td', {}, h('strong', {}, p.name), p.source ? h('div', { class: 'muted small' }, p.source) : null),
      h('td', { class: 'muted' }, p.count === 1 ? T('1 Symbol') : T`${p.count} Symbole`, ' · ', kb(p.bytes)),
      h('td', { class: 'actions' },
        h('button', { class: 'btn small', type: 'button', onclick: () => start(p) }, T('Symbole hinzufügen')),
        h('button', { class: 'btn small', type: 'button', onclick: () => editPack(p, render) }, T('Bearbeiten')),
        h('button', { class: 'btn small danger', type: 'button', onclick: async () => {
          if (!(await confirmDialog(T('Formenpaket löschen'), T`Das Paket „${p.name}“ wird gelöscht. Symbole daraus erscheinen auf Boards danach als Platzhalter.`, T('Löschen'), true))) return;
          await api('/api/admin/shape-packs/' + p.id, { method: 'DELETE' }).catch((ex) => toast(ex.message));
          render();
        } }, T('Löschen')))));
    box.replaceChildren(
      h('p', { class: 'muted' }, T('Importiere Visio-Schablonen (.vssx, .vss), SVG-Dateien oder ein ZIP-Archiv damit, zum Beispiel die offiziellen Symbolpakete von AWS, Azure oder Google Cloud. Vor dem Speichern siehst du jedes Symbol und wählst aus, was in das Paket kommt. Für die Symbole gelten die Nutzungsbedingungen ihres Herstellers.')),
      vendorLinks(),
      packs.length ? h('table', { class: 'admin-table' }, h('tbody', {}, rows)) : h('p', { class: 'muted' }, T('Noch keine eigenen Formenpakete.')),
      h('div', { class: 'form-actions start' }, h('button', { class: 'btn primary', type: 'button', onclick: () => start() }, T('Formenpaket importieren'))));
  };
  await render();
  return box;
}
