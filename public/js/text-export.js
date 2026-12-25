// Board-Inhalte als Text: CSV-Dateien und Klartext für die Zwischenablage. Was hinein darf, entscheidet exportable() in ui.js.
import { T, DEC } from './i18n.js';
import { shownCells, tableSize, cardTags, safeLink, webUrl, PRIORITIES, assigneeNames } from './render.js';
import { bounds, frames, app } from './core.js';
import { toCsv } from './csv.js';

// Tabellenprogramme erwarten das Semikolon, wo das Komma die Nachkommastellen trennt
export const DELIM = DEC === ',' ? ';' : ',';

export const isTopic = (e) => e.type === 'frame' && e.kind === 'topic';

function tableText(el, sep) {
  return tableRows(el).map((r) => r.join(sep).trimEnd()).filter(Boolean).join('\n');
}

// Formeln als Ergebnis, jede Zeile gleich lang. Zellen jenseits der Tabellengröße (aus großen Importen) gehen mit, werden aber nicht aufgefüllt.
export function tableRows(el) {
  const cells = shownCells(el), values = shownCells(el, { numbers: true });
  const { cols } = tableSize(el), F = globalThis.TableFormula;
  // Berechnete Zahlen so, dass sie sich beim Einlesen als dieselbe Zahl lesen. Getipptes bleibt, auch wenn es eine Formel nur weitergibt (=A1).
  return cells.map((r, i) => Array.from({ length: Math.max(cols, Array.isArray(r) ? r.length : 0) }, (_, c) => {
    const text = String(r?.[c] ?? '');
    return F?.isFormula(el.cells?.[i]?.[c]) && typeof values[i]?.[c] === 'number' ? F.exact(text) : text;
  }));
}

// Was an einem Element zu lesen ist. Leer bei Zeichnungen, Linien ohne Beschriftung und Bildern ohne Beschreibung.
function contentOf(el, sep) {
  switch (el.type) {
    case 'frame': case 'card': return el.title || '';
    case 'connector': return el.label || '';
    case 'table': return tableText(el, sep);
    case 'emoji': return el.char || '⭐';
    case 'image': return el.alt || '';
    case 'file': return [el.name, el.alt].filter(Boolean).join(' – ');
    case 'chart': case 'scale': return el.title || '';
    case 'sticky': return [el.text, el.back].filter(Boolean).join(sep === ' | ' ? sep : '\n');
    case 'link': return [el.title || el.name, el.description, sep === ' | ' ? '' : el.url].filter(Boolean).join(' – ');
    // Der ganze Text liegt auf dem Server; hier steht der Anfang wie auf dem Board
    case 'doc': return [el.title, el.excerpt ? el.excerpt + (el.docLen > 600 ? ' …' : '') : ''].filter(Boolean).join(sep === ' | ' ? sep : '\n');
    default: return el.text || '';
  }
}

// Lesereihenfolge: Frames wie im Panel, darin von oben nach unten, zuletzt, was in keinem Frame liegt.
// named: welche Frames genannt werden dürfen. Auch der Name eines privaten oder verborgenen Frames gehört nicht in eine Datei.
export function inOrder(els, named = () => true) {
  const all = [...frames(), ...[...app.els.values()].filter(isTopic)].filter((f) => !f.hidden && named(f));
  const size = (f) => f.w * f.h;
  const frameOf = (el) => {
    const b = bounds(el), cx = b.x + b.w / 2, cy = b.y + b.h / 2;
    let best = null;
    for (const f of all) {
      if (f.id === el.id || !(cx >= f.x && cx <= f.x + f.w && cy >= f.y && cy <= f.y + f.h)) continue;
      // Ein Frame liegt nur in einem größeren
      if (el.type === 'frame' && size(f) <= size(el)) continue;
      if (!best || size(f) < size(best)) best = f;
    }
    return best;
  };
  // Nach der Kennung: Eine Auswahl kommt als Kopie, ihre Frames sind nicht dieselben Objekte wie die des Boards
  const place = new Map(all.map((f, i) => [f.id, i]));
  const rank = (f) => place.get(f?.id) ?? all.length;
  return els.map((el) => {
    const frame = frameOf(el);
    const b = bounds(el);
    return { el, frame, group: el.type === 'frame' ? rank(el) : rank(frame), head: el.type === 'frame' ? 0 : 1, y: b.y, x: b.x };
  }).sort((a, b) => a.group - b.group || a.head - b.head || a.y - b.y || a.x - b.x);
}

/** Zeilen für die CSV-Datei, eigene Kartenfelder (fields) hängen hinten an; label nennt die Elementart, named sagt, welche Frames in der Spalte „Frame“ stehen dürfen. Ohne Inhalt keine Zeile. */
export function boardCsv(els, label, named, fields = []) {
  const head = [T('Art'), T('Frame'), T('Text'), T('Beschreibung'), T('Status'), T('Zuständig'), T('Beginn'), T('Fällig am'), T('Priorität'), T('Story Points'), T('Schlüssel'), T('Schlagwörter'), T('Link'), ...fields.map((x) => x.name)];
  const rows = [];
  for (const { el, frame } of inOrder(els, named)) {
    const text = contentOf(el, ' | ');
    const card = el.type === 'card' ? el : {};
    const tags = cardTags(el).join(', ');
    const name = frame ? frame.title || T('Frame') : '';
    if (!String(text).trim() && !tags && el.type !== 'card') continue;
    rows.push([isTopic(el) ? T('Thema') : label(el), name, text, card.description, card.status, assigneeNames(card, '; '), card.start, card.due,
      Object.hasOwn(PRIORITIES, card.priority || '') ? PRIORITIES[card.priority].label : '', card.points, card.key, tags, el.type === 'link' ? webUrl(el.url) : safeLink(el.link),
      ...fields.map((x) => (typeof card[x.id] === 'string' ? card[x.id] : ''))]);
  }
  return { count: rows.length, csv: toCsv([head, ...rows], DELIM) };
}

/** Abstimmungsergebnis als Zeilen. ranked: [{ el, n, voters, rank }], label nennt die Elementart */
export function voteTable(ranked, label) {
  // Zustimmen oder ablehnen: beide Zahlen statt einer Summe
  const approval = ranked.some((r) => r.approval);
  return [[T('Platz'), ...(approval ? [T('Zustimmung'), T('Ablehnung')] : [T('Stimmen')]), T('Abstimmende'), T('Art'), T('Text')],
    ...ranked.map(({ el, n, yes, no, voters, rank }) => [rank, ...(approval ? [yes, no] : [n]), voters, isTopic(el) ? T('Thema') : label(el), String(contentOf(el, ' | ')).trim()])];
}

export const tableCsv = (el) => toCsv(tableRows(el), DELIM);

/** Klartext der Elemente in Lesereihenfolge. Tabellen kommen mit Tabulatoren und lassen sich so in Tabellenprogramme einfügen. */
export function plainText(els) {
  return inOrder(els).filter(({ el }) => el.type !== 'emoji' || els.length === 1)
    .map(({ el }) => [contentOf(el, '\t'), el.type === 'card' ? el.description : ''].map((s) => String(s || '').trim()).filter(Boolean).join('\n'))
    .filter(Boolean).join('\n\n');
}
