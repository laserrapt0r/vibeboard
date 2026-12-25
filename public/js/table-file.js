// Tabellendateien lesen: Excel (.xlsx), OpenDocument (.ods), CSV und Text mit Tabulatoren. Übernommen werden Werte, keine Formeln:
// Bezüge auf andere Blätter und Zellen außerhalb des Ausschnitts gingen sonst ins Leere.
import { T, DEC, LOCALE } from './i18n.js';
import { parseCsv, decodeText } from './csv.js';
import { fixed } from './decimal.js';
import { readZip, TOO_BIG } from './zip.js';

// Zellformate speichert der Server für höchstens 200 Zeilen und 50 Spalten; darüber wäre eine Tabelle auf dem Board auch nicht lesbar
export const MAX_ROWS = 200;
export const MAX_COLS = 50;
const MAX_FILE = 20 * 1024 * 1024;
const MAX_XML = 60 * 1024 * 1024;
const MAX_UNZIPPED = 150 * 1024 * 1024;
const MAX_CELL = 10000; // wie cell in element-limits.js

// Meldung, die so gezeigt werden darf (alles andere heißt: Datei nicht lesbar)
const refuse = (text) => Object.assign(new Error(text), { shown: true });

const kids = (el, name) => [...(el?.children || [])].filter((c) => !name || c.localName === name);
const all = (el, name) => [...el.getElementsByTagNameNS('*', name)];
// Beziehungskennung (r:id): Der Namensraum heißt je nach Fassung des Formats anders, das Blatt hat außerdem ein eigenes „sheetId“
const relId = (el) => [...el.attributes].find((a) => a.localName === 'id' && a.namespaceURI)?.value;

function xml(text) {
  if (text.length > MAX_XML) throw refuse(T('Die Datei ist zu groß.'));
  const doc = new DOMParser().parseFromString(text, 'application/xml');
  if (all(doc, 'parsererror').length) throw new Error('XML');
  return doc;
}

/* ---------------- Zahlen und Datumswerte aus Excel ---------------- */

const BUILTIN = { 1: '0', 2: '0.00', 3: '#,##0', 4: '#,##0.00', 9: '0%', 10: '0.00%', 14: 'yyyy-mm-dd', 15: 'd-mmm-yy', 16: 'd-mmm', 17: 'mmm-yy', 18: 'h:mm', 19: 'h:mm:ss', 20: 'h:mm', 21: 'h:mm:ss',
  22: 'yyyy-mm-dd h:mm', 37: '#,##0', 38: '#,##0', 39: '#,##0.00', 40: '#,##0.00', 45: 'mm:ss', 46: '[h]:mm:ss', 47: 'mm:ss' };

/** Zahlenformat einordnen: { date, time, elapsed, seconds, percent, lead (Stellen vor dem Komma), min, max (Nachkommastellen) } */
const kinds = new Map();
export function formatKind(code) {
  // Länger sind Formate in Excel nie. Dieselben gelten für viele Zellen.
  const key = String(code || '').slice(0, 255);
  if (!kinds.has(key)) {
    if (kinds.size > 500) kinds.clear();
    kinds.set(key, readKind(key));
  }
  return kinds.get(key);
}

function readKind(code) {
  // Nur der erste Abschnitt (positive Zahlen), ohne wörtlichen Text, Farben und Währungsangaben
  const plain = code.replace(/"[^"]*"|\\.|_./g, '').split(';')[0];
  const elapsed = /\[(h+|m+|s+)\]/i.exec(plain)?.[1][0].toLowerCase();
  const s = plain.replace(/\[(?!(?:h+|m+|s+)\])[^\]]*\]/gi, '').toLowerCase();
  if (!s || s === 'general' || s === '@') return {};
  const time = /[hs]/.test(s);
  const date = /[dy]/.test(s) || (/m/.test(s) && !time);
  if (time || date) return { date, time, elapsed, seconds: /s/.test(s) };
  const percent = s.includes('%');
  // Brüche und Zehnerpotenzen zeigt das Board als gewöhnliche Zahl
  if (!/[0#?]/.test(s) || /[/e]/.test(s)) return { percent };
  const dec = /\.([0#?]+)/.exec(s)?.[1] || '';
  // Nullen vor dem Komma füllen auf: Postleitzahlen und Artikelnummern
  const lead = s.split('.')[0].replace(/[^0]/g, '').length;
  return { percent, lead, min: dec.replace(/[^0]/g, '').length, max: dec.length };
}

const two = (n) => String(n).padStart(2, '0');

/** Zahl aus einer Excel-Zelle als Text, wie ihn eine Tabelle auf dem Board versteht (ohne Tausenderpunkte) */
export function showNumber(raw, code, { base1904 = false, dec = DEC, locale = LOCALE } = {}) {
  const v = Number(raw);
  if (raw === '' || !Number.isFinite(v)) return String(raw);
  const k = formatKind(code);
  if ((k.date || k.time) && v >= 0 && v < 2958466) {
    const secs = Math.round(v * 86400);
    if (k.elapsed === 's') return String(secs);
    if (k.elapsed === 'm') return `${two(Math.floor(secs / 60))}${k.seconds ? ':' + two(secs % 60) : ''}`;
    if (k.elapsed || !k.date) {
      const day = k.elapsed ? secs : secs % 86400;
      return `${two(Math.floor(day / 3600))}:${two(Math.floor(day / 60) % 60)}${k.seconds ? ':' + two(day % 60) : ''}`;
    }
    // Excel kennt den 29.02.1900, den es nicht gab: Davor liegen alle Tage um einen verschoben
    const days = base1904 ? 24107 : v < 60 ? 25568 : 25569;
    const d = new Date(secs * 1000 - days * 86400000);
    // Mit Schrägstrichen wäre offen, was Tag und was Monat ist (table-fields.js)
    const local = d.toLocaleDateString(locale, { timeZone: 'UTC', day: '2-digit', month: '2-digit', year: 'numeric' }), day = local.includes('/') ? d.toISOString().slice(0, 10) : local;
    return k.time ? `${day} ${two(d.getUTCHours())}:${two(d.getUTCMinutes())}` : day;
  }
  // 15 Stellen wie Excel: Aus 0.30000000000000004 wird wieder 0.3
  const n = Number((k.percent ? v * 100 : v).toPrecision(15));
  let s = String(n);
  if (k.max !== undefined && Math.abs(n) < 1e21) {
    s = fixed(n, Math.min(k.max, 20));
    for (let i = k.max; i > k.min && s.endsWith('0'); i--) s = s.slice(0, -1);
    s = s.replace(/\.$/, '');
  }
  if (/^-0(\.0*)?$/.test(s)) s = s.slice(1);
  if (k.lead > 1) s = s.replace(/\d+/, (whole) => whole.padStart(Math.min(k.lead, 30), '0'));
  return globalThis.TableFormula.exact(s.replace('.', dec)) + (k.percent ? ' %' : '');
}

/* ---------------- Excel ---------------- */

// Texte mit einzeln formatierten Wörtern liegen in mehreren Abschnitten; rPh ist die Lesehilfe japanischer Schrift
const richText = (el) => kids(el).map((c) => (c.localName === 't' ? c.textContent : c.localName === 'r' ? kids(c, 't').map((t) => t.textContent).join('') : '')).join('')
  .replace(/_x([0-9a-f]{4})_/gi, (_, hex) => String.fromCharCode(parseInt(hex, 16)));

// „BC12“ → [11, 54]
function place(ref) {
  const m = /^([A-Z]{1,3})(\d{1,7})$/.exec(ref || '');
  return m ? [Number(m[2]) - 1, [...m[1]].reduce((n, ch) => n * 26 + ch.charCodeAt(0) - 64, 0) - 1] : null;
}

async function readXlsx(zip) {
  const book = xml(await zip.text('xl/workbook.xml'));
  const rels = new Map(kids(xml(await zip.text('xl/_rels/workbook.xml.rels')).documentElement).map((r) => [r.getAttribute('Id'), { target: r.getAttribute('Target') || '', type: r.getAttribute('Type') || '' }]));
  const part = (target) => (target.startsWith('/') ? target.slice(1) : 'xl/' + target.replace(/^\.\//, ''));
  const find = (end) => part([...rels.values()].find((r) => r.target.toLowerCase().endsWith(end))?.target || end);
  const strings = await zip.text(find('sharedstrings.xml'));
  const shared = strings ? kids(xml(strings).documentElement, 'si').map(richText) : [];
  const styleText = await zip.text(find('styles.xml'));
  const styles = styleText && xml(styleText);
  // Nur die Liste der Zellformate: Auch bedingte Formate bringen Einträge mit denselben Nummern mit
  const own = new Map(styles ? kids(all(styles, 'numFmts')[0], 'numFmt').map((f) => [f.getAttribute('numFmtId'), f.getAttribute('formatCode')]) : []);
  const formats = styles && all(styles, 'cellXfs')[0] ? kids(all(styles, 'cellXfs')[0], 'xf').map((x) => own.get(x.getAttribute('numFmtId')) ?? BUILTIN[x.getAttribute('numFmtId')] ?? '') : [];
  const base1904 = ['1', 'true'].includes(all(book, 'workbookPr')[0]?.getAttribute('date1904'));

  const value = (c) => {
    const type = c.getAttribute('t');
    if (type === 'inlineStr') return kids(c, 'is').map(richText).join('');
    const v = kids(c, 'v')[0]?.textContent ?? '';
    if (type === 's') return shared[Number(v)] ?? '';
    if (type === 'str' || type === 'e') return v;
    if (type === 'b') return v === '1' ? T('WAHR') : T('FALSCH');
    if (type === 'd') return v.replace('T', ' ').replace(/ 00:00:00.*$/, '');
    return v === '' ? '' : showNumber(v, formats[Number(c.getAttribute('s')) || 0], { base1904 });
  };

  const sheets = [];
  for (const s of all(book, 'sheet')) {
    if (s.getAttribute('state') && s.getAttribute('state') !== 'visible') continue;
    const rel = rels.get(relId(s));
    const text = rel && (/\/worksheet$/i.test(rel.type) || /worksheets\//i.test(rel.target)) ? await zip.text(part(rel.target)) : null;
    if (!text) continue; // Diagrammblätter haben keine Zellen
    const grid = new Grid();
    let r = -1;
    for (const row of kids(kids(xml(text).documentElement, 'sheetData')[0], 'row')) {
      r = Number(row.getAttribute('r')) - 1 >= 0 ? Number(row.getAttribute('r')) - 1 : r + 1;
      let c = -1;
      for (const cell of kids(row, 'c')) {
        c = place(cell.getAttribute('r'))?.[1] ?? c + 1;
        grid.set(r, c, value(cell));
      }
      if (grid.full) break;
    }
    sheets.push({ name: s.getAttribute('name') || '', ...grid.done() });
  }
  return sheets;
}

/* ---------------- OpenDocument ---------------- */

function odsText(node) {
  let out = '';
  for (const n of node.childNodes) {
    if (n.nodeType === 3) out += n.data.replace(/\s+/g, ' ');
    else if (n.nodeType !== 1 || n.localName === 'annotation') continue;
    else if (n.localName === 's') out += ' '.repeat(Math.min(100, Number(n.getAttribute('text:c')) || 1));
    else if (n.localName === 'tab') out += ' ';
    else if (n.localName === 'line-break') out += '\n';
    else out += odsText(n);
  }
  return out;
}

// Der angezeigte Text ist im Format freiwillig; ohne ihn bleibt der gespeicherte Wert
function odsValue(cell) {
  const at = (name) => cell.getAttribute('office:' + name);
  if (at('value')) return showNumber(at('value'), at('value-type') === 'percentage' ? '0.##########%' : '');
  if (at('boolean-value')) return at('boolean-value') === 'true' ? T('WAHR') : T('FALSCH');
  return at('string-value') || (at('date-value') || '').replace('T', ' ') || '';
}

// Der angezeigte Text, solange er sich eindeutig liest: „1,234“ gälte als Tausender, „05/04/2026“ ließe Tag und Monat offen
export function odsCell(cell) {
  const text = kids(cell, 'p').map(odsText).join('\n'), F = globalThis.TableFormula;
  if (!text) return odsValue(cell);
  const day = cell.getAttribute('office:date-value'), value = Number(cell.getAttribute('office:value') || NaN), exact = F.exact(text);
  if (day && /\d\/\d/.test(text)) return day.replace('T', ' ').replace(/ 00:00:00.*$/, '');
  const off = (s) => Math.abs((F.numberOf(s) ?? Infinity) - value);
  return exact !== text && off(exact) < off(text) ? exact : text;
}

async function readOds(zip) {
  const doc = xml(await zip.text('content.xml'));
  const times = (el, name) => Math.max(1, Number(el.getAttribute(name)) || 1);
  return all(doc, 'spreadsheet').flatMap((s) => kids(s, 'table')).map((table) => {
    const grid = new Grid();
    let r = 0;
    const rows = (parent) => {
      for (const el of kids(parent)) {
        if (grid.full) return;
        if (/^table-(header-)?rows$|^table-row-group$/.test(el.localName)) rows(el);
        if (el.localName !== 'table-row') continue;
        const line = [];
        let c = 0;
        for (const cell of kids(el)) {
          if (!['table-cell', 'covered-table-cell'].includes(cell.localName)) continue;
          const n = times(cell, 'table:number-columns-repeated');
          const v = odsCell(cell);
          // Leere Zellen bis zum Blattrand stehen als eine einzige mit Wiederholung in der Datei
          if (v) for (let i = 0; i < Math.min(n, MAX_COLS + 1); i++) line.push([c + i, v]);
          c += n;
        }
        const n = times(el, 'table:number-rows-repeated');
        if (line.length) for (let i = 0; i < Math.min(n, MAX_ROWS + 1); i++) for (const [at, v] of line) grid.set(r + i, at, v);
        r += n;
      }
    };
    rows(table);
    return { name: table.getAttribute('table:name') || '', ...grid.done() };
  });
}

/* ---------------- Gemeinsam ---------------- */

// Sammelt Zellen und schneidet leere Ränder weg. Behalten wird nur, was noch in den Ausschnitt passen kann: Mit Wiederholungen beschreibt
// eine kleine Datei sonst Millionen Zellen.
class Grid {
  constructor() {
    this.cells = [];
    this.short = false; // Wurde Text gekürzt?
    this.top = this.left = Infinity;
    this.bottom = this.right = -1;
  }

  set(r, c, v) {
    let text = String(v ?? '').replace(/\u0000/g, '');
    if (!text.trim()) return;
    const room = MAX_CELL - (text[0] === '=' ? 1 : 0); // Platz für das Hochkomma
    if (text.length > room) {
      this.short = true;
      text = text.slice(0, room);
    }
    // Text, der wie eine Formel beginnt, bleibt Text: Das Board rechnet, was mit = anfängt
    if (text[0] === '=') text = "'" + text;
    this.top = Math.min(this.top, r);
    this.left = Math.min(this.left, c);
    this.bottom = Math.max(this.bottom, r);
    this.right = Math.max(this.right, c);
    if (r < this.top + MAX_ROWS && c < this.left + MAX_COLS) this.cells.push([r, c, text]);
  }

  /** Zeilen stehen aufsteigend in der Datei: Ist etwas unterhalb des Ausschnitts angekommen, braucht niemand weiterzulesen */
  get full() {
    return this.bottom >= this.top + MAX_ROWS;
  }

  done() {
    if (!this.cells.length) return { rows: [], cut: false };
    const h = this.bottom - this.top + 1, w = this.right - this.left + 1;
    const rows = Array.from({ length: Math.min(h, MAX_ROWS) }, () => Array(Math.min(w, MAX_COLS)).fill(''));
    for (const [r, c, v] of this.cells) if (rows[r - this.top]?.[c - this.left] !== undefined) rows[r - this.top][c - this.left] = v;
    return { rows, cut: h > MAX_ROWS || w > MAX_COLS, ...(this.short ? { short: true } : {}) };
  }
}

/** Zeilen einer CSV-Datei. Ein Hochkomma vor +, - oder @ ist der Formelschutz aus Exporten, das vor = bleibt: Sonst rechnete die Zelle. */
export function csvRows(text) {
  const grid = new Grid();
  parseCsv(text, { raw: true }).forEach((row, r) => row.forEach((v, c) => grid.set(r, c, /^'[+\-@]/.test(v) ? v.slice(1) : v)));
  return grid.done();
}

/** Blätter der Datei: [{ name, rows, cut }], ohne leere */
export async function readTableFile(file) {
  if (file.size > MAX_FILE) throw refuse(T('Die Datei ist zu groß.'));
  const bytes = new Uint8Array(await file.arrayBuffer());
  if (/\.xls$/i.test(file.name) || (bytes[0] === 0xd0 && bytes[1] === 0xcf)) throw refuse(T('Alte oder mit Kennwort geschützte Excel-Dateien lassen sich nicht lesen. Speichere die Datei ohne Kennwort als .xlsx.'));
  let sheets;
  // Vier Zeichen: Eine CSV-Datei kann mit „PK“ anfangen (PKW;Preis)
  if (bytes[0] === 0x50 && bytes[1] === 0x4b && bytes[2] === 3 && bytes[3] === 4) {
    const zip = await readZip(bytes.buffer, { maxTotal: MAX_UNZIPPED }).catch((e) => {
      throw e.message === TOO_BIG ? refuse(T('Die Datei ist zu groß.')) : e;
    });
    sheets = zip.names.includes('content.xml') ? await readOds(zip) : await readXlsx(zip);
  } else sheets = [{ name: '', ...csvRows(decodeText(bytes)) }];
  return sheets.filter((s) => s.rows.length);
}
