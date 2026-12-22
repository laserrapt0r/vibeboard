// CSV schreiben: Maskierung nach RFC 4180 und Schutz vor Formeln. Ohne Abhängigkeiten, wird auch in Node geprüft (scripts/test-robust.js).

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
