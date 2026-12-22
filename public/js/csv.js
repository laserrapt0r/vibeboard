// CSV lesen und schreiben. Schreiben: Maskierung nach RFC 4180 und Schutz vor Formeln. Ohne Abhängigkeiten, wird auch in Node geprüft (scripts/test-robust.js).

// Excel, LibreOffice und Google Tabellen werten Zellen mit diesen Anfängen als Formel aus, auch nach Leerraum und in Vollbreite
const FORMULA = /^[\s\u00a0\ufeff]*[=+\-@\uff1d\uff0b\uff0d\uff20]|^[\t\r]/;
const NUMBER = /^[+-]?\s?\d[\d.,\u00a0\u202f']*\s?[%€$£]?$/;

/** Eine Zelle: Was eine Formel wäre, bekommt ein Hochkomma davor und bleibt damit Text. Zahlen bleiben Zahlen. */
export function csvCell(value, delim = ',') {
  let s = String(value ?? '').replace(/\u0000/g, '');
  if (FORMULA.test(s) && !NUMBER.test(s)) s = "'" + s;
  return s.includes('"') || s.includes(delim) || /[\r\n\t;,]|^\s|\s$/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

/** Ganze Datei: mit BOM, sonst liest Excel Umlaute falsch */
export const toCsv = (rows, delim = ',') => '\ufeff' + rows.map((r) => r.map((c) => csvCell(c, delim)).join(delim) + '\r\n').join('');

// Trennzeichen der ersten Zeile, das am häufigsten außerhalb von Anführungszeichen steht
function delimiterOf(text) {
  const count = { '\t': 0, ';': 0, ',': 0 };
  // Wie beim Lesen beginnt ein Anführungszeichen nur am Anfang einer Zelle: „Regal 5" breit“ ist gewöhnlicher Text
  let q = false, start = true;
  for (const c of text) {
    if (q) q = c !== '"';
    else if (c === '\n' || c === '\r') break;
    else if (c === '"' && start) q = true;
    else if (c in count) count[c]++;
    start = !q && c in count;
  }
  return Object.entries(count).sort((a, b) => b[1] - a[1])[0][0];
}

/** Zeilen und Zellen einer CSV-Datei. raw: Leerzeilen und Leerraum bleiben, wie sie sind. */
export function parseCsv(input, { raw = false } = {}) {
  let text = String(input).replace(/^\ufeff/, '');
  // Excel schreibt das Trennzeichen auf Wunsch in eine eigene erste Zeile
  const sep = /^sep=(.)\r?\n/i.exec(text);
  if (sep) text = text.slice(sep[0].length);
  const delim = sep ? sep[1] : delimiterOf(text);
  const rows = [];
  const add = (row) => (raw || row.some((x) => x.trim())) && rows.push(row);
  let row = [], cell = '', q = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (q) {
      if (c === '"' && text[i + 1] === '"') { cell += '"'; i++; } else if (c === '"') q = false;
      else cell += c;
    } else if (c === '"' && !cell) q = true;
    else if (c === delim) { row.push(cell); cell = ''; } else if (c === '\n' || c === '\r') {
      if (c === '\r' && text[i + 1] === '\n') i++;
      row.push(cell);
      add(row);
      row = [];
      cell = '';
    } else cell += c;
  }
  row.push(cell);
  add(row);
  return raw ? rows : rows.map((r) => r.map((x) => x.trim()));
}

/** Text einer Datei: UTF-8 und UTF-16, sonst Windows-1252, wie es ältere Programme schreiben */
export function decodeText(bytes) {
  if (bytes[0] === 0xff && bytes[1] === 0xfe) return new TextDecoder('utf-16le').decode(bytes);
  if (bytes[0] === 0xfe && bytes[1] === 0xff) return new TextDecoder('utf-16be').decode(bytes);
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(bytes);
  } catch {
    return new TextDecoder('windows-1252').decode(bytes);
  }
}
