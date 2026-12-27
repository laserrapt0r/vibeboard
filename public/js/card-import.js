// Karten aus Zeilen einer CSV-Datei oder eingefügten Tabelle: Spalten erkennen, Datumsangaben und Zahlen deuten. Ohne Oberfläche, die steht in
// planning.js. Was sich nicht eindeutig deuten lässt, bleibt leer und wird genannt, statt geraten zu werden.
import { T, LOCALE, DEC } from './i18n.js';
import { assigneesOf, assigneeFields } from './render.js';

const FIELDS = {
  title: ['titel', 'title', 'titre', 'título', 'titulo', 'tâche', 'tarea', 'résumé', 'resumen', 'summary', 'zusammenfassung', 'name', 'aufgabe', 'task', 'thema'],
  description: ['beschreibung', 'description', 'descripción', 'descripcion', 'details'],
  assignee: ['zuständig', 'zustaendig', 'assignee', 'responsable', 'assigné', 'assigné à', 'asignado', 'asignado a', 'assigned to', 'bearbeiter', 'verantwortlich', 'owner', 'zugewiesen an', 'zugewiesen'],
  status: ['status', 'state', 'statut', 'état', 'estado', 'spalte', 'column'],
  start: ['beginn', 'start', 'startdatum', 'start date', 'inicio', 'fecha de inicio', 'début', 'date de début'],
  due: ['fällig', 'due on', 'vence el', 'faellig', 'échéance', "date d'échéance", 'vencimiento', 'fecha de vencimiento', 'fecha límite', 'fällig am', 'due', 'due date', 'fälligkeitsdatum', 'termin', 'deadline', 'enddatum'],
  points: ['story points', 'punkte', 'points', 'puntos', 'puntos de historia', 'story point estimate', 'sp', 'estimate', 'schätzung', 'aufwand', 'effort', 'custom field (story points)', 'custom field (story point estimate)', 'storypoints'],
  priority: ['priorität', 'prioritaet', 'priorité', 'prioridad', 'priority', 'prio'],
  key: ['schlüssel', 'key', 'clé', 'clave', 'issue key', 'id', 'ticket', 'vorgangsschlüssel', 'work item id'],
  tags: ['labels', 'label', 'étiquettes', 'etiquetas', 'tags', 'schlagwörter', 'stichwörter'],
};
// Kopfzeile aus „Inhalte als CSV“ (boardCsv in text-export.js): Art, Frame, Text. Dort ist „Text“ der Titel, und Zahlen haben einen Dezimalpunkt.
const EXPORT_COLUMNS = 13; // feste Spalten des eigenen Exports (cardRows in text-export.js), dahinter stehen die Kartenfelder
const OWN = [['art', 'type', 'tipo'], ['frame', 'marco', 'cadre'], ['text', 'texto', 'texte']];

export function normPriority(v) {
  const s = String(v || '').toLowerCase().trim();
  // Wörter zuerst, Ziffern nur als eigenständige Stufe (P1, Prio 2 …)
  if (/highest|blocker|kritisch|critical|sehr hoch|höchste|dringend|urgent|critique|crítica|crítico|urgente/.test(s)) return 'critical';
  if (/lowest|niedrigste/.test(s)) return 'low';
  if (/high|hoch|major|wichtig|haute?|élevée?|alta|alto/.test(s)) return 'high';
  if (/medium|mittel|normal|moyenne?|media|medio/.test(s)) return 'medium';
  if (/low|niedrig|minor|trivial|gering|basse?|baja|bajo|faible/.test(s)) return 'low';
  const n = /^(?:p|prio(?:rität)?\s*)?([1-5])$/.exec(s.replace(/\s+/g, ' '));
  if (n) return ['critical', 'high', 'medium', 'low', 'low'][Number(n[1]) - 1];
  return undefined;
}

const MONTHS = {
  jan: 1, ene: 1, fév: 2, feb: 2, mar: 3, mär: 3, mrz: 3, avr: 4, abr: 4, apr: 4, may: 5, mai: 5, jun: 6, juin: 6, jul: 7, juil: 7, aug: 8, aoû: 8, ago: 8, sep: 9, oct: 10, okt: 10, nov: 11, dec: 12, déc: 12, dic: 12, dez: 12,
};
// Juni und Juli unterscheiden sich auf Französisch erst im vierten Buchstaben
const monthOf = (word) => {
  const w = word.toLowerCase();
  return MONTHS[w.slice(0, 4)] || MONTHS[w.slice(0, 3)];
};

const SLASHED = /^(\d{1,2})\/(\d{1,2})\/(\d{4})(?:\s|$)/;

/** Steht in „03/04/2026“ der Tag vorn (dmy) oder der Monat (mdy)? Ein Wert über 12 entscheidet für die ganze Spalte, sonst die Sprache, soweit
 *  sie nur eine Reihenfolge kennt. null: offen */
export function dateOrder(values, locale = LOCALE) {
  const pairs = values.map((v) => SLASHED.exec(String(v || '').trim())).filter(Boolean);
  const day = pairs.some((m) => m[1] > 12), month = pairs.some((m) => m[2] > 12);
  if (day !== month) return day ? 'dmy' : 'mdy';
  return !day && /^(es|fr)\b/.test(locale) ? 'dmy' : null;
}

/** Datum als JJJJ-MM-TT, undefined, wenn es keines oder nicht eindeutig ist. Ungültige Tage (31.02.) werden verworfen. */
export function normDate(v, order = null) {
  const s = String(v || '').trim();
  let y, mo, d, m;
  if ((m = /^(\d{4})-(\d{1,2})-(\d{1,2})(?:[T ]|$)/.exec(s))) [y, mo, d] = [m[1], m[2], m[3]];
  else if ((m = /^(\d{1,2})\.(\d{1,2})\.(\d{2}|\d{4})(?:\s|$)/.exec(s))) [d, mo, y] = [m[1], m[2], m[3]];
  else if ((m = SLASHED.exec(s))) {
    if (order ? order === 'mdy' : m[2] > 12) [mo, d, y] = [m[1], m[2], m[3]];
    else if (order || m[1] > 12 || Number(m[1]) === Number(m[2])) [d, mo, y] = [m[1], m[2], m[3]];
    else return undefined;
  } else if ((m = /^(\d{1,2})(?:[/ -]|\. ?)(\p{L}{3,12})(?:[/ -]|\. ?)(\d{2}|\d{4})(?:\s|$)/u.exec(s)) && monthOf(m[2])) [d, mo, y] = [m[1], monthOf(m[2]), m[3]];
  else return undefined;
  y = String(y).length === 2 ? 2000 + Number(y) : Number(y);
  mo = Number(mo);
  d = Number(d);
  const date = new Date(y, mo - 1, d);
  if (date.getFullYear() !== y || date.getMonth() !== mo - 1 || date.getDate() !== d) return undefined;
  return `${y}-${String(mo).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
}

/** Zahl in der gespeicherten Form (Dezimalpunkt), '' wenn es keine ist. Gedeutet wie in Tabellen: 1.234,50 und 1,234.50 sind gleich, 1.000 ist tausend. */
function plainNumber(s) {
  if (!/^-?[\d.,\s\u00a0\u202f]+$/.test(s)) return '';
  const n = globalThis.TableFormula.numberOf(s.replace(/\s/g, ''));
  if (n === null) return '';
  const out = /e/.test(String(n)) ? n.toFixed(10).replace(/\.?0+$/, '') : String(n);
  return /^-?\d{1,15}(\.\d{1,10})?$/.test(out) ? out : '';
}
/** Gegenstück fürs Eingabefeld: in der Schreibweise der Sprache und so, dass plainNumber wieder dieselbe Zahl liest */
export const typedNumber = (stored) => globalThis.TableFormula.exact(String(stored).replace('.', DEC));

/** Eingabe oder CSV-Zelle in die gespeicherte Form eines Kartenfelds bringen, '' wenn sie nicht passt. toDate wandelt Datumsangaben anderer
 *  Schreibweisen um, stored: Zahlen stehen schon in der gespeicherten Form da */
export function fieldInput(field, raw, { toDate = (s) => s, stored = false } = {}) {
  const s = String(raw ?? '').trim();
  if (!s) return '';
  if (field.type === 'number') return stored && /^-?\d{1,15}(\.\d{1,10})?$/.test(s) ? s : plainNumber(s);
  if (field.type === 'date') return /^\d{4}-\d{2}-\d{2}$/.test(toDate(s) || '') ? toDate(s) : '';
  if (field.type === 'select') return field.options.find((o) => o.toLowerCase() === s.toLowerCase()) || '';
  return s.slice(0, MAX_VALUE).trim();
}
export const MAX_VALUE = 500;

// Story Points fassen fünf Zeichen: Zahlen oder Größen wie „XL“. Längeres wird nicht abgeschnitten, sondern fehlt und wird genannt.
function pointsOf(raw, stored) {
  const s = raw.trim(), n = fieldInput({ type: 'number' }, s, { stored });
  const out = n ? String(Math.round(Number(n) * 100) / 100) : s;
  return out.length <= 5 ? out : undefined;
}

/** fields: eigene Kartenfelder des Boards. Ergebnis: { cards, missed: [[Spalte, Anzahl]] } mit dem, was sich nicht oder nur gekürzt übernehmen ließ */
export function cardsFromRows(rows, fields = []) {
  if (!rows.length) return { cards: [], missed: [] };
  const head = rows[0].map((x) => x.toLowerCase().replace(/^\ufeff/, '').trim());
  const exported = OWN.every((names, i) => names.includes(head[i]));
  // Eigene Kartenfelder des Boards gehen den üblichen Spaltennamen vor: Wer ein Feld „Aufwand“ anlegt, meint nicht die Story Points. Nur Titel bleibt
  // Titel. Beim eigenen Export stehen die festen Spalten vorn und behalten ihre Bedeutung.
  const own = [], taken = new Set();
  const claim = (free) => {
    for (const field of fields || []) {
      const i = own.some(([f]) => f === field) ? -1 : head.findIndex((x, n) => !taken.has(n) && x === field.name.toLowerCase() && free(x));
      if (i < 0) continue;
      own.push([field, i]);
      taken.add(i);
    }
  };
  if (!exported) claim((x) => !FIELDS.title.includes(x));
  const idx = {};
  for (const [f, names] of Object.entries(FIELDS)) {
    const i = head.findIndex((x, n) => !taken.has(n) && names.includes(x));
    if (i >= 0) idx[f] = i;
  }
  if (exported) {
    idx.title = 2;
    // Nur solange sie vollständig sind: Hat jemand in der Tabellenkalkulation welche gelöscht, stehen dort schon eigene Felder
    if (FIELDS.tags.includes(head[EXPORT_COLUMNS - 2]) && ['link', 'enlace', 'lien'].includes(head[EXPORT_COLUMNS - 1])) for (let i = 0; i < EXPORT_COLUMNS; i++) taken.add(i);
  }
  else if (idx.description === undefined && head.includes('text') && !taken.has(head.indexOf('text'))) idx.description = head.indexOf('text');
  for (const i of Object.values(idx)) taken.add(i);
  claim(() => true);
  // Kopfzeile, sobald mindestens eine Spalte erkannt wird
  // „Start“ allein ist eher die erste Karte einer Liste als eine Überschrift
  const hasHeader = Object.keys(idx).some((f) => f !== 'start') || own.length > 0;
  if (!hasHeader) delete idx.start;
  // Das Hochkomma vor +, -, = oder @ ist der Formelschutz des Exports
  const body = (hasHeader ? rows.slice(1) : rows).slice(0, 500).map((r) => (exported ? r.map((x) => x.replace(/^'(?=\s*[=+\-@])/, '')) : r));
  const get = (r, f) => (idx[f] !== undefined ? r[idx[f]] || '' : '');
  const titleOf = (r) => (idx.title !== undefined ? get(r, 'title') : get(r, 'key') || r.find((x, i) => x && !Object.values(idx).includes(i) && !own.some(([, n]) => n === i)) || r.find(Boolean) || '');
  // Jira exportiert Labels oft in mehreren Spalten mit gleichem Namen
  const tagCols = head.map((x, i) => (FIELDS.tags.includes(x) && !own.some(([, n]) => n === i) ? i : -1)).filter((i) => i >= 0);
  // Diese Angaben stehen auf der Karte und im Dialog in einer Zeile
  const line = (s) => String(s || '').replace(/\s*[\r\n]+\s*/g, ' ').trim();
  const missed = new Map();
  const taking = (i, raw, value) => {
    if (String(raw || '').trim() && !value) missed.set(i, (missed.get(i) || 0) + 1);
    return value;
  };
  const orders = new Map();
  const dateAt = (i, raw) => {
    if (!orders.has(i)) orders.set(i, dateOrder(body.map((r) => r[i])));
    return normDate(raw, orders.get(i));
  };
  const date = (r, f) => (idx[f] === undefined ? undefined : taking(idx[f], get(r, f), dateAt(idx[f], get(r, f))));
  const read = (r, f, fn) => (get(r, f).trim() ? taking(idx[f], get(r, f), fn(get(r, f))) : undefined);
  // Gekürztes zählt wie Unpassendes
  const whole = (i, fits) => {
    if (!fits && i !== undefined) missed.set(i, (missed.get(i) || 0) + 1);
  };
  const cards = body.map((r) => {
    const tags = tagCols.flatMap((i) => String(r[i] || '').split(/[,;\r\n]/)).map((t) => t.trim()).filter(Boolean);
    const labels = [...new Set(tags)], title = line(hasHeader ? titleOf(r) : r.filter(Boolean).join(' – '));
    whole(tagCols[0], labels.length <= 8);
    whole(idx.title ?? 0, title.length <= 300);
    whole(idx.description, get(r, 'description').length <= 2000);
    const start = date(r, 'start');
    return {
      title: title.slice(0, 300) || T('Ohne Titel'),
      description: get(r, 'description').slice(0, 2000),
      // Mehrere Zuständige stehen beim Export mit Semikolon getrennt
      ...assigneeFields(assigneesOf({ coAssignees: line(get(r, 'assignee')).split(';').map((n) => ({ name: n.trim() })) })),
      status: line(get(r, 'status')),
      ...(start ? { start } : {}),
      due: date(r, 'due'),
      points: read(r, 'points', (s) => pointsOf(s, exported)),
      priority: read(r, 'priority', normPriority),
      key: line(get(r, 'key')) || undefined,
      tags: labels.slice(0, 8),
      ...Object.fromEntries(own.map(([field, i]) => [field.id, taking(i, r[i], fieldInput(field, line(r[i]), { toDate: (s) => dateAt(i, s), stored: exported }))]).filter(([, v]) => v)),
    };
  });
  return { cards, missed: [...missed].sort((a, b) => a[0] - b[0]).map(([i, n]) => [rows[0][i].replace(/^\ufeff/, '').trim(), n]) };
}
