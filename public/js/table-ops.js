/*
 * Zellgenaue Änderungen an Tabellen – gemeinsam für Browser und Server, damit beide identisch rechnen.
 * Im Browser als klassisches Skript geladen (globalThis.TableOps), auf dem Server per require().
 *
 * Patch:     { cells: [[r, c, text]], styles: [[r, c, style | null]], props: { … } }
 *            defs = Feldtypen einzelner Spalten [[c, Angabe | null]] (siehe table-fields.js)
 *            was = beim Verbinden von Zellen die bisherigen Texte [[r, c, text]] des Bereichs (siehe mergeFits)
 * Struktur:  { action: 'insertRows' | 'insertCols' | 'deleteRows' | 'deleteCols', at, count, size }
 *            size = Höhe bzw. Breite jeder eingefügten Zeile/Spalte in Pixeln
 *            { action: 'orderRows', at, order }: Zeilen umordnen, order[i] = neue Lage der Zeile at + i im Block, gezählt ab at
 */
(function (root) {
  'use strict';

  const Formula = typeof module !== 'undefined' && module.exports ? require('./table-formula.js') : root.TableFormula;

  const Fields = typeof module !== 'undefined' && module.exports ? require('./table-fields.js') : root.TableFields;

  // Diese Eigenschaften dürfen per Patch geändert werden (Zellinhalte und -formate laufen separat)
  const PROPS = ['x', 'y', 'w', 'h', 'z', 'colW', 'rowH', 'header', 'headerFill', 'stroke', 'fill', 'fontSize', 'textColor', 'locked', 'groupId', 'link'];

  const MAX_ROWS = 200, MAX_COLS = 50, MAX_COUNT = MAX_ROWS; // MAX_COUNT: Zeilen oder Spalten je Umbau, überall dieselbe Grenze
  const countOf = (s) => Math.max(1, Math.min(MAX_COUNT, s.count | 0 || 1));

  // Vollständige Umordnung: jede Zahl von 0 an genau einmal
  const isOrder = (list) => Array.isArray(list) && list.length <= MAX_ROWS && new Set(list).size === list.length && list.every((n) => Number.isInteger(n) && n >= 0 && n < list.length);
  const orderOf = (list) => (isOrder(list) && list.some((n, i) => n !== i) ? list : []); // leer: Es bleibt alles, wo es ist

  /** Größe einer Tabelle in den erlaubten Grenzen. Überall statt t.rows und t.cols benutzen, wo die Zahl eine Länge bestimmt:
   *  Gespeicherte Tabellen können aus älteren Versionen oder Importen andere Werte tragen. */
  function size(t) {
    const whole = (v, max) => Math.max(1, Math.min(max, Math.round(Number(v)) || 1));
    return { rows: whole(t && t.rows, MAX_ROWS), cols: whole(t && t.cols, MAX_COLS) };
  }

  function fractions(list, n) {
    const ok = Array.isArray(list) && list.length === n && list.every((v) => Number.isFinite(v) && v > 0);
    if (!ok) return Array(n).fill(1 / n);
    const sum = list.reduce((a, b) => a + b, 0);
    return list.map((v) => v / sum);
  }

  // Was über die Grenzen hinaus in cells steht (etwa aus einer importierten Tabelle mit 60 Spalten), zeigt das Board nicht. Es bleibt aber
  // erhalten und rückt beim Löschen nach (siehe pullIn). Diese Zeilen und Zellen werden nie aufgefüllt: Es können sehr viele sein.
  function grid(t) {
    const { rows, cols } = size(t);
    const cells = Array.isArray(t.cells) ? t.cells : [];
    const filled = (v) => v != null && v !== '';
    const rowOf = (r) => {
      const row = Array.isArray(cells[r]) ? cells[r] : [];
      let end = cols === MAX_COLS ? row.length : 0;
      while (end > cols && !filled(row[end - 1])) end--;
      return Array.from({ length: Math.max(cols, end) }, (_, c) => (row[c] != null ? String(row[c]) : ''));
    };
    const all = Array.from({ length: rows }, (_, r) => rowOf(r));
    let last = rows === MAX_ROWS ? cells.length : 0;
    while (last > rows && !(Array.isArray(cells[last - 1]) && cells[last - 1].some(filled))) last--;
    for (let r = rows; r < last; r++) all.push(Array.isArray(cells[r]) ? cells[r].map((v) => (v != null ? String(v) : '')) : []);
    return {
      rows, cols, cells: all,
      styles: Array.from({ length: rows }, (_, r) => Array.from({ length: cols }, (_, c) => (t.styles && t.styles[r] && t.styles[r][c]) || null)),
      colDefs: Array.isArray(t.colDefs) ? Array.from({ length: cols }, (_, c) => t.colDefs[c] || null) : null,
      colPx: fractions(t.colW, cols).map((f) => f * t.w),
      rowPx: fractions(t.rowH, rows).map((f) => f * t.h),
    };
  }

  const mean = (list) => list.reduce((a, b) => a + b, 0) / list.length;

  // Nach dem Löschen: Zeilen und Spalten jenseits der Grenze rücken in den frei gewordenen Platz
  function pullIn(g) {
    while (g.rowPx.length < g.rows && g.cells.length > g.rowPx.length) {
      g.rowPx.push(mean(g.rowPx));
      g.styles.push(Array(g.colPx.length).fill(null));
    }
    let widest = 0;
    for (const row of g.cells) widest = Math.max(widest, row.length);
    while (g.colPx.length < g.cols && widest > g.colPx.length) {
      g.colPx.push(mean(g.colPx));
      g.styles.forEach((row) => row.push(null));
      if (g.colDefs) g.colDefs.push(null);
    }
    for (let r = 0; r < g.rowPx.length; r++) while (g.cells[r].length < g.colPx.length) g.cells[r].push('');
  }

  function rebuild(t, g) {
    const w = g.colPx.reduce((a, b) => a + b, 0), h = g.rowPx.reduce((a, b) => a + b, 0);
    const out = { ...t, rows: g.rowPx.length, cols: g.colPx.length, cells: g.cells, styles: g.styles, w, h, colW: g.colPx.map((v) => v / w), rowH: g.rowPx.map((v) => v / h) };
    if (g.colDefs && g.colDefs.some(Boolean)) out.colDefs = g.colDefs;
    else delete out.colDefs;
    return out;
  }

  // Text einer Zelle. Etwas anderes als Text, Zahl oder Wahrheitswert hat hier nichts verloren.
  const cellText = (v) => (typeof v === 'string' ? v : v == null || typeof v === 'object' ? '' : String(v));

  // Zellinhalte, Zellformate und Eigenschaften setzen; Zellen außerhalb der Tabelle werden ignoriert
  function applyPatch(t, p) {
    if (!t || t.type !== 'table' || !p) return t;
    const out = { ...t }, { rows, cols } = size(t);
    const inside = (r, c) => Number.isInteger(r) && Number.isInteger(c) && r >= 0 && r < rows && c >= 0 && c < cols;
    if (Array.isArray(p.cells) && p.cells.length) {
      out.cells = (t.cells || []).map((row) => (Array.isArray(row) ? [...row] : []));
      for (const e of p.cells) {
        if (!Array.isArray(e)) continue;
        const [r, c, text] = e;
        if (!inside(r, c)) continue;
        while (out.cells.length <= r) out.cells.push([]);
        // Hier wird nie gekürzt: Über zu lange Zellen entscheidet der Server (element-limits.js), im Browser schon das Eingabefeld
        out.cells[r][c] = cellText(text);
      }
    }
    if (Array.isArray(p.styles) && p.styles.length) {
      out.styles = Array.from({ length: rows }, (_, r) => Array.from({ length: cols }, (_, c) => (t.styles && t.styles[r] && t.styles[r][c]) || null));
      for (const e of p.styles) {
        if (!Array.isArray(e)) continue;
        const [r, c, st] = e;
        if (!inside(r, c)) continue;
        out.styles[r][c] = st && typeof st === 'object' && Object.keys(st).length ? st : null;
      }
    }
    if (Array.isArray(p.defs) && p.defs.length) {
      const defs = Fields.patchDefs(t.colDefs, cols, p.defs);
      if (defs) out.colDefs = defs;
      else delete out.colDefs;
    }
    if (p.props && typeof p.props === 'object') {
      for (const k of PROPS) {
        if (!(k in p.props)) continue;
        if (p.props[k] === null) delete out[k];
        else out[k] = p.props[k];
      }
    }
    return out;
  }

  /* Verbundene Zellen: Die erste Zelle trägt in ihrem Format, wie viele Zeilen (rs) und Spalten (cs) sie einnimmt. Die übrigen Zellen des
     Bereichs sind verdeckt, ihr Inhalt bleibt gespeichert. So wandert die Angabe bei allen Änderungen mit der Zelle mit. */

  const span = (v) => (Number.isInteger(v) && v > 1 ? v : 1);

  // Alle verbundenen Bereiche [r0, c0, r1, c1]. Ragt einer über den Rand, endet er dort; überschneiden sich zwei, gilt der obere bzw. linke.
  // Das Ergebnis wird je Formatliste gemerkt: Formate werden nie an Ort und Stelle geändert, und gefragt wird für jede einzelne Zelle.
  const known = new WeakMap();
  function merges(t) {
    if (!t || !Array.isArray(t.styles)) return [];
    const { rows, cols } = size(t);
    const hit = known.get(t.styles);
    if (hit && hit.rows === rows && hit.cols === cols) return hit.list;
    const list = findMerges(t, rows, cols);
    known.set(t.styles, { rows, cols, list });
    return list;
  }

  function findMerges(t, rows, cols) {
    const out = [], taken = Array(rows).fill(0n); // je Zeile ein Bit für jede belegte Spalte
    for (let r = 0; r < Math.min(rows, t.styles.length); r++) {
      const line = t.styles[r];
      if (!Array.isArray(line)) continue;
      for (let c = 0; c < Math.min(cols, line.length); c++) {
        const st = line[c];
        if (!st || (span(st.rs) === 1 && span(st.cs) === 1)) continue;
        const m = [r, c, Math.min(rows, r + span(st.rs)) - 1, Math.min(cols, c + span(st.cs)) - 1];
        if (m[2] === r && m[3] === c) continue;
        const bits = ((1n << BigInt(m[3] - c + 1)) - 1n) << BigInt(c);
        let free = true;
        for (let y = r; free && y <= m[2]; y++) free = !(taken[y] & bits);
        if (!free) continue;
        for (let y = r; y <= m[2]; y++) taken[y] |= bits;
        out.push(m);
      }
    }
    return out;
  }
  const overlaps = (a, b) => a[0] <= b[2] && b[0] <= a[2] && a[1] <= b[3] && b[1] <= a[3];

  // Der Bereich, zu dem eine Zelle gehört; eine einzelne Zelle ist ihr eigener. list: Ergebnis von merges()
  // Bei vielen Bereichen hilft ein Verzeichnis Zelle → Bereich, einmal je Liste angelegt: Beim Zeichnen fragt jede Zelle, und Bereiche überschneiden sich nie.
  const areas = new WeakMap();
  const WIDE = 65536;
  function areaMap(list) {
    let map = areas.get(list);
    if (!map) {
      map = new Map();
      for (const m of list) for (let r = m[0]; r <= m[2]; r++) for (let c = m[1]; c <= m[3]; c++) map.set(r * WIDE + c, m);
      areas.set(list, map);
    }
    return map;
  }
  const rectOf = (list, r, c) => (list.length > 8 ? areaMap(list).get(r * WIDE + c) : list.find((m) => r >= m[0] && r <= m[2] && c >= m[1] && c <= m[3])) || [r, c, r, c];

  /* Rahmen je Zelle: bc = Farbe, bd = Strichart. Eine Kante gehört zwei Zellen. Haben beide einen eigenen Rahmen, gilt der rechten bzw. unteren. */
  const BORDERS = ['solid', 'dashed', 'dotted', 'none'];
  const ownBorder = (t, r, c) => {
    const st = t.styles && t.styles[r] && t.styles[r][c];
    return st && (st.bc || st.bd) ? st : null;
  };
  const hasBorders = (t) => !!t && Array.isArray(t.styles) && t.styles.some((row) => Array.isArray(row) && row.some((st) => st && (st.bc || st.bd)));

  /** Kante einer Tabelle: across = true für die waagerechte Linie über Zeile i in Spalte j, sonst die senkrechte links von Spalte i in Zeile j.
   *  list: Ergebnis von merges(), wer viele Kanten abfragt, rechnet es nur einmal aus. null: Die Linie liefe durch eine verbundene Zelle. Sonst { color (null: Farbe der Tabelle), style, outer, own }. */
  function edge(t, across, i, j, list = merges(t)) {
    const { rows, cols } = size(t), n = across ? rows : cols;
    const cell = (k) => {
      if (k < 0 || k >= n) return null;
      const [r, c] = rectOf(list, across ? k : j, across ? j : k);
      return { key: `${r},${c}`, st: ownBorder(t, r, c) };
    };
    const a = cell(i - 1), b = cell(i);
    if (a && b && a.key === b.key) return null;
    const st = (b && b.st) || (a && a.st);
    return { color: (st && st.bc) || null, style: st && BORDERS.includes(st.bd) ? st.bd : 'solid', outer: i === 0 || i === n, own: !!st };
  }

  // Auswahl so erweitern, dass sie keinen verbundenen Bereich durchschneidet
  function cover(list, rect) {
    let cur = [...rect];
    for (let grown = true; grown;) {
      grown = false;
      for (const m of list) {
        if (!overlaps(m, cur)) continue;
        const next = [Math.min(cur[0], m[0]), Math.min(cur[1], m[1]), Math.max(cur[2], m[2]), Math.max(cur[3], m[3])];
        if (next.some((v, i) => v !== cur[i])) {
          cur = next;
          grown = true;
        }
      }
    }
    return cur;
  }

  /** Darf eine Verbindung so gelten? was: die Texte [r, c, text] aller Zellen des Bereichs, wie sie beim Verbinden zu sehen waren.
   *  Hat inzwischen jemand darin geschrieben, einen überlappenden Bereich verbunden oder die Struktur geändert, ginge sonst Text verloren. */
  function mergeFits(prev, next, was) {
    if (!Array.isArray(was) || !was.length || !was.every((w) => Array.isArray(w))) return false;
    const rect = [Infinity, Infinity, -1, -1];
    for (const [r, c, text] of was) {
      const now = prev.cells && prev.cells[r] && prev.cells[r][c];
      if (String(now == null ? '' : now) !== String(text == null ? '' : text)) return false;
      rect[0] = Math.min(rect[0], r);
      rect[1] = Math.min(rect[1], c);
      rect[2] = Math.max(rect[2], r);
      rect[3] = Math.max(rect[3], c);
    }
    const same = (m) => m.every((v, i) => v === rect[i]);
    return (rect[2] - rect[0] + 1) * (rect[3] - rect[1] + 1) === was.length && same(cover(merges(prev), rect)) && merges(next).some(same);
  }

  // Format mit anderer Spannweite; ohne sonstige Angaben null
  function withSpan(st, rs, cs) {
    const next = { ...(st || {}) };
    delete next.rs;
    delete next.cs;
    if (rs > 1) next.rs = rs;
    if (cs > 1) next.cs = cs;
    return Object.keys(next).length ? next : null;
  }

  // Bereiche nach einer Strukturänderung: Einfügen mitten hinein vergrößert, Löschen verkleinert
  function moveMerges(list, s, count) {
    if (s.action === 'orderRows') return list.map(([r0, c0, r1, c1]) => [mapCell(s, r0, c0)[0], c0, mapCell(s, r1, c1)[0], c1]);
    const at = s.at | 0, i = s.action.endsWith('Rows') ? 0 : 1;
    return list.map((m) => {
      const n = [...m];
      if (s.action.startsWith('insert')) {
        if (at <= m[i]) n[i] += count;
        if (at <= m[i + 2]) n[i + 2] += count;
      } else {
        const gone = (v) => Math.max(0, Math.min(count, v - at)); // gelöschte Zeilen bzw. Spalten vor v
        n[i] = m[i] - gone(m[i]);
        n[i + 2] = m[i + 2] - gone(m[i + 2] + 1);
      }
      return n;
    }).filter((m) => m[2] >= m[0] && m[3] >= m[1]);
  }

  // Risse die Umordnung eine senkrechte Verbindung auseinander?
  const tears = (joined, s) => joined.some(([r0, , r1]) => Array.from({ length: r1 - r0 }, (_, i) => r0 + i).some((r) => mapCell(s, r + 1, 0)[0] !== mapCell(s, r, 0)[0] + 1));

  /** Warum sich Zeilen nicht so ordnen lassen: 'merge' (senkrecht verbundene Zellen), 'formula' (ein Bereich umfasst nur einen Teil der Zeilen) oder null.
   *  Der Browser fragt das vorher. Kommt eine solche Formel erst gleichzeitig dazu, bleibt ihr Bereich, wie er ist. */
  function orderBlocked(t, s) {
    if (tears(merges(t), s)) return 'merge';
    const { rows, cols } = size(t);
    for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) if (Formula.torn(t.cells?.[r]?.[c], s.at, s.order)) return 'formula';
    return null;
  }

  // Zeilen/Spalten einfügen, löschen oder umordnen; liefert null, wenn die Änderung nicht passt
  function applyStruct(t, s) {
    if (!t || t.type !== 'table' || !s) return null;
    if (Array.isArray(s.gone)) return structs(lines(s)).reduce((cur, one) => cur && applyStruct(cur, one), t);
    const g = grid(t);
    const count = countOf(s);
    const joined = merges(t);
    // Verschwindet nur der Anfang eines verbundenen Bereichs, behält der Rest Inhalt und Format
    if (s.action === 'deleteRows' || s.action === 'deleteCols') {
      const at = s.at | 0, end = at + count, rows = s.action === 'deleteRows';
      for (const [r0, c0, r1, c1] of joined) {
        const [first, last] = rows ? [r0, r1] : [c0, c1];
        if (!(first >= at && first < end && last >= end)) continue;
        const [r, c] = rows ? [end, c0] : [r0, end];
        g.cells[r][c] = g.cells[r0][c0];
        g.styles[r][c] = g.styles[r0][c0];
      }
    }
    switch (s.action) {
      case 'insertRows': {
        const at = Math.max(0, Math.min(g.rows, s.at | 0));
        if (g.rows + count > MAX_ROWS) return null;
        const size = Number(s.size) > 0 ? Number(s.size) : mean(g.rowPx);
        for (let i = 0; i < count; i++) {
          g.cells.splice(at, 0, Array(g.cols).fill(''));
          g.styles.splice(at, 0, Array(g.cols).fill(null));
          g.rowPx.splice(at, 0, size);
        }
        break;
      }
      case 'insertCols': {
        const at = Math.max(0, Math.min(g.cols, s.at | 0));
        if (g.cols + count > MAX_COLS) return null;
        const size = Number(s.size) > 0 ? Number(s.size) : mean(g.colPx);
        for (let i = 0; i < count; i++) {
          g.cells.forEach((row) => row.splice(at, 0, ''));
          g.styles.forEach((row) => row.splice(at, 0, null));
          g.colPx.splice(at, 0, size);
          if (g.colDefs) g.colDefs.splice(at, 0, null);
        }
        break;
      }
      case 'deleteRows': {
        const at = s.at | 0;
        if (at < 0 || at + count > g.rows || count >= g.rows) return null;
        g.cells.splice(at, count);
        g.styles.splice(at, count);
        g.rowPx.splice(at, count);
        pullIn(g);
        break;
      }
      case 'deleteCols': {
        const at = s.at | 0;
        if (at < 0 || at + count > g.cols || count >= g.cols) return null;
        g.cells.forEach((row) => row.splice(at, count));
        g.styles.forEach((row) => row.splice(at, count));
        g.colPx.splice(at, count);
        if (g.colDefs) g.colDefs.splice(at, count);
        pullIn(g);
        break;
      }
      case 'orderRows': {
        const at = s.at | 0;
        if (!isOrder(s.order) || at < 0 || at + s.order.length > g.rows || tears(joined, s)) return null;
        if (!s.order.length) return t;
        for (const list of [g.cells, g.styles, g.rowPx]) {
          const rows = list.slice(at, at + s.order.length);
          rows.forEach((row, i) => (list[at + s.order[i]] = row));
        }
        break;
      }
      default:
        return null;
    }
    if (joined.length) {
      g.styles = g.styles.map((row) => row.map((st) => (st && (st.rs || st.cs) ? withSpan(st, 1, 1) : st)));
      for (const [r0, c0, r1, c1] of moveMerges(joined, s, count)) g.styles[r0][c0] = withSpan(g.styles[r0][c0], r1 - r0 + 1, c1 - c0 + 1);
    }
    // Formeln zeigen weiter auf dieselben Zellen
    g.cells = g.cells.map((row) => row.map((v) => Formula.adjust(v, s.action, s.at | 0, count, s.order)));
    return rebuild(t, g);
  }

  const formulaChars = (list) => list.reduce((n, v) => n + (typeof v === 'string' && v[0] === '=' ? v.length : 0), 0);

  /** Was eine Änderung (tpatch, tstruct) auf dem Server ungefähr kostet, gezählt in Zellen. Danach teilt der Browser seine Pakete (packets in sync.js), damit
   *  sie unter der Grenze des Servers bleiben (TABLE_WORK in lib/boards.js). Ein Umbau liest alle Texte und Formate, Formeln passt er an. */
  const CHARS_PER_CELL = 32;
  const OP_COST = 100; // jede Änderung für sich, auch an einer winzigen Tabelle
  function work(t, op) {
    const { rows, cols } = size(t);
    let n = OP_COST + rows * cols + (op.order?.length || 0);
    if (op.op === 'tstruct') {
      for (const row of Array.isArray(t.cells) ? t.cells : []) if (Array.isArray(row)) n += formulaChars(row) + row.reduce((sum, v) => sum + (typeof v === 'string' ? v.length : 0), 0) / CHARS_PER_CELL;
    }
    if (op.op === 'tstruct' || op.styles) n += JSON.stringify(t.styles || []).length / CHARS_PER_CELL;
    return Math.ceil(n);
  }

  // Wohin wandert Zelle (r, c), wenn eine Strukturänderung angewendet wird? null = Zelle wurde gelöscht
  function mapCell(s, r, c) {
    if (Array.isArray(s.gone)) return structs(lines(s)).reduce((pos, one) => pos && mapCell(one, pos[0], pos[1]), [r, c]);
    const count = countOf(s), at = s.at | 0;
    switch (s.action) {
      case 'insertRows': return [r >= at ? r + count : r, c];
      case 'insertCols': return [r, c >= at ? c + count : c];
      case 'deleteRows': return r >= at && r < at + count ? null : [r >= at + count ? r - count : r, c];
      case 'deleteCols': return c >= at && c < at + count ? null : [r, c >= at + count ? c - count : c];
      case 'orderRows': return [r >= at && r < at + s.order.length ? at + s.order[r - at] : r, c];
    }
    return [r, c];
  }

  /** Zell-Einträge [r, c, wert] in die Lage nach Strukturänderungen bringen. text: Formeln passen sich mit an. */
  function relocate(list, structs, text) {
    if (!Array.isArray(list)) return list;
    const out = [];
    for (const item of list) {
      if (!Array.isArray(item)) continue;
      let [r, c, v] = item;
      let pos = [r, c];
      for (const s of structs) {
        pos = pos && mapCell(s, pos[0], pos[1]);
        if (pos && text && Formula && typeof v === 'string') v = Formula.adjust(v, s.action, s.at | 0, countOf(s), s.order);
      }
      if (pos) out.push([pos[0], pos[1], v]);
    }
    return out;
  }

  /** Dasselbe für Angaben zu Spalten [c, wert]: Zeilen spielen keine Rolle. */
  function relocateCols(list, structs) {
    if (!Array.isArray(list)) return list;
    const out = [];
    for (const item of list) {
      if (!Array.isArray(item)) continue;
      let c = item[0];
      for (const s of structs) if (c !== null && s.action.endsWith('Cols')) c = (mapCell(s, 0, c) || [0, null])[1];
      if (c !== null) out.push([c, item[1]]);
    }
    return out;
  }

  /*
   * Gleichzeitige Umbauten. Ein Umbau als Linien: eingefügt { axis, at, count }, gelöscht { axis, gone: [Nummern] } oder umgeordnet { axis, at, order }. So bleibt auch eine
   * Löschung richtig, in deren Mitte jemand etwas eingefügt hat. Auch ein Umbau selbst kann so lauten: gone statt at und count.
   */
  function lines(s) {
    const axis = String(s.action).endsWith('Rows') ? 0 : 1, at = Math.max(0, s.at | 0), count = countOf(s);
    if (s.action === 'orderRows') return ordered(at, orderOf(s.order));
    const all = Array.isArray(s.gone) ? [...new Set(s.gone.slice(0, MAX_COUNT).filter((n) => Number.isInteger(n) && n >= 0))].sort((a, b) => a - b) : String(s.action).startsWith('delete') ? Array.from({ length: count }, (_, i) => at + i) : null;
    // tags: je Zeile eine Nummer, siehe moveGone
    return all ? { axis, gone: all, ...(s.tags?.length === all.length ? { tags: s.tags } : {}) } : { axis, at, count };
  }

  const ordered = (at, order) => ({ axis: 0, at: order.length ? at : 0, order });

  // Umordnung x für den Stand nach y. Bei zwei Umordnungen gilt die spätere: Kam x zuerst an, bleibt davon nichts, sonst nimmt x zurück, was y tat.
  function pastOrder(x, y, first) {
    const n = x.order.length, end = x.at + n;
    if (!n) return x;
    if (y.order) {
      const m = y.order.length;
      if (!m || y.at >= end || y.at + m <= x.at) return x;
      if (first) return ordered(0, []);
      const at = Math.min(x.at, y.at), order = [];
      for (let r = at; r < Math.max(end, y.at + m); r++) order[mapLine(y, r) - at] = mapLine(x, r) - at;
      return ordered(at, orderOf(order));
    }
    // to: Zeilen des Blocks in neuer Folge
    const to = [];
    x.order.forEach((k, i) => (to[k] = i));
    if (y.gone) {
      const gone = new Set(y.gone.map((r) => r - x.at)), left = [...x.order.keys()].filter((i) => !gone.has(i)), nr = new Map(left.map((i, k) => [i, k]));
      const order = Array(left.length);
      to.filter((i) => !gone.has(i)).forEach((i, k) => (order[nr.get(i)] = k));
      return ordered(x.at - before(y.gone, x.at), orderOf(order));
    }
    if (y.at >= end) return x;
    if (y.at <= x.at) return ordered(x.at + y.count, x.order);
    // Mitten hinein: Neues folgt der Zeile über ihm
    const cut = y.at - x.at, k = x.order[cut - 1], move = (v) => (v > k ? v + y.count : v);
    return ordered(x.at, orderOf([...x.order.slice(0, cut).map(move), ...Array.from({ length: y.count }, (_, i) => k + 1 + i), ...x.order.slice(cut).map(move)]));
  }
  const mapLine = (s, r) => (r >= s.at && r < s.at + s.order.length ? s.at + s.order[r - s.at] : r);

  const before = (gone, n) => gone.reduce((k, x) => k + (x < n ? 1 : 0), 0);

  // Gelöschte Zeilen an neuer Stelle, null: fällt weg. tags bleiben bei ihrer Zeile: In Umbauten, die der Server nennt, sind es seine Nummern
  // (lib/table-lines.js), in eigenen die wievielte Zeile es beim Löschen war.
  function moveGone(x, at) {
    const list = x.gone.map((n, i) => [at(n), x.tags?.[i]]).filter(([n]) => n !== null).sort((a, b) => a[0] - b[0]);
    return { ...x, gone: list.map(([n]) => n), ...(x.tags ? { tags: list.map(([, tag]) => tag) } : {}) };
  }

  // x für den Stand nach y, y gilt zuerst. ahead: Fügen beide an derselben Stelle ein, steht x vor y
  function past(x, y, ahead) {
    if (x.axis !== y.axis) return x;
    if (x.order) return pastOrder(x, y, ahead);
    if (y.order) {
      if (x.gone) return moveGone(x, (r) => mapLine(y, r));
      return x.at <= y.at || x.at >= y.at + y.order.length ? x : { ...x, at: mapLine(y, x.at - 1) + 1 };
    }
    if (!x.gone) {
      if (y.gone) return { ...x, at: x.at - before(y.gone, x.at) };
      return x.at < y.at || (ahead && x.at === y.at) ? x : { ...x, at: x.at + y.count };
    }
    if (!y.gone) return moveGone(x, (n) => (n >= y.at ? n + y.count : n));
    return moveGone(x, (n) => (y.gone.includes(n) ? null : n - before(y.gone, n)));
  }

  /** Zwei Umbauten desselben Standes: jeder so, wie er nach dem anderen lautet. first kam auf dem Server zuerst an. */
  const cross = (first, own) => [past(first, own, true), past(own, first, false)];

  /** Zurück in Umbauten für applyStruct, nacheinander auszuführen; leer, wenn nichts zu tun bleibt */
  function structs({ axis, gone, at, count, order, tags }) {
    if (order) return order.length ? [{ action: 'orderRows', at, order }] : [];
    const what = axis ? 'Cols' : 'Rows';
    if (!gone) return [{ action: `insert${what}`, at, count }];
    const out = [];
    gone.forEach((n, i) => {
      if (out[0] && n === out[0].at + out[0].count) out[0].count++;
      else out.unshift({ action: `delete${what}`, at: n, count: 1, ...(tags ? { tags: [] } : {}) }); // von hinten, damit die vorderen Nummern stimmen
      out[0].tags?.push(tags[i]);
    });
    return out;
  }

  /** Dasselbe als ein einziger Umbau, { action, at, count }, { action, gone } mit verstreuten (oder keinen) Zeilen oder { action, at, order } */
  function asOne(line) {
    if (line.order) return { action: 'orderRows', at: line.at, order: line.order };
    const runs = structs(line);
    return runs.length === 1 ? { ...runs[0], gone: undefined } : { action: line.axis ? 'deleteCols' : 'deleteRows', at: 0, count: 1, gone: line.gone, ...(line.tags ? { tags: line.tags } : {}) };
  }

  /** Was einen Umbau zurücknimmt, nacheinander auszuführen */
  function inverse({ axis, gone, at, count, order }) {
    if (order) {
      const back = [];
      order.forEach((k, i) => (back[k] = i));
      return order.length ? [{ axis, at, order: back }] : [];
    }
    if (!gone) return [{ axis, gone: Array.from({ length: count }, (_, i) => at + i) }];
    const out = [];
    for (const n of gone) {
      const last = out.at(-1);
      if (last && n === last.at + last.count) last.count++;
      else out.push({ axis, at: n, count: 1 });
    }
    return out;
  }

  /** Eine Zelländerung (tpatch) nach Umbauten, die vor ihr gelten. Zeilenhöhen und Spaltenbreiten zählen für die alte Einteilung und entfallen. */
  function relocatePatch(op, moved) {
    if (!moved.length) return op;
    const out = { ...op };
    for (const k of ['cells', 'was']) if (out[k]) out[k] = relocate(out[k], moved, true);
    if (out.styles) out.styles = relocate(out.styles, moved, false);
    if (out.defs) out.defs = relocateCols(out.defs, moved);
    if (out.props && typeof out.props === 'object') {
      const { rowH, colW, ...props } = out.props;
      out.props = props;
    }
    return out;
  }

  /**
   * Umbauten anderer, die der Absender noch nicht kennt, so wie sie aus seiner Sicht lauten: Seine eigenen hat er berücksichtigt, auch die, aus denen auf
   * dem Server nichts wurde. null: Das lässt sich nicht mehr sagen, etwa weil zu viel geschehen ist.
   * log: [{ seq, by, s, own, sb }]. s: was geschah, als Linien, null: abgelehnt. own: wie der Absender den Umbau schickte, sb: bis wohin er da Bescheid wusste.
   * full: als Ganzes geschickt. whole statt s: Das lässt sich nicht als Umbau sagen, mit lost: Es wurde abgelehnt. from: bis zu dieser Nummer reicht das Verzeichnis nicht zurück.
   * spent.n zählt den Aufwand mit.
   */
  const MAX_OPEN = 400;
  // Zwei Löschungen vergleichen jede Zeile mit jeder, eine Umordnung liest jede einmal
  const effort = (a, b) => (a.order || b.order ? [a, b].reduce((n, x) => n + (x.order || x.gone || [0]).length, 0) : (a.gone?.length || 1) * (b.gone?.length || 1));
  function unknownTo(log, by, sb, from = 0, spent = { n: 0 }) {
    if (sb < from) return null;
    let open = [];
    // Nach einem eigenen ganzen Stand rechnet alles mit ihm: Was davor war, zählt nicht mehr
    for (const e of log.slice(log.findLastIndex((x) => x.full && x.by === by) + 1)) {
      if (e.whole) {
        // Eigener, der abgelehnt wurde (lost): Auch damit rechnet, was danach kam
        if (e.by === by ? e.seq > sb : !e.lost && e.seq > sb) return null;
      } else if (e.by !== by) {
        if (e.s) open.push({ seq: e.seq, s: e.s });
      } else {
        let { own } = e;
        open = open.filter((f) => f.seq > (e.sb ?? e.seq));
        for (const f of open) spent.n += effort(own, f.s);
        for (const f of open) [f.s, own] = cross(f.s, own);
        if (!e.s) for (const s of inverse(own)) open.push({ seq: e.seq, s });
        if (open.length > MAX_OPEN) return null; // nur Abgelehntes in Mengen kommt dahin
      }
    }
    return open.filter((f) => f.seq > sb).map((f) => f.s);
  }

  /** Als Ganzes geänderte Tabelle (Rückgängig): Lässt sich das als ein Umbau verstehen? Liefert die Linien oder null. Bei gleichen Zeilen nebeneinander
   *  passen mehrere Stellen: hint nennt die wirkliche. */
  function between(prev, next, hint = null) {
    const a = size(prev), b = size(next), axis = a.rows === b.rows ? 1 : 0;
    if ((a.rows !== b.rows && a.cols !== b.cols) || (a.rows === b.rows && a.cols === b.cols)) return null;
    // Formeln passen sich beim Umbau an: Es zählt nur, dass dort eine steht
    const show = (v) => (typeof v === 'string' && v[0] === '=' ? '=' : cellText(v));
    const text = (t, n) => {
      const { rows, cols } = size(t);
      return JSON.stringify(axis ? Array.from({ length: rows }, (_, r) => show(t.cells?.[r]?.[n])) : Array.from({ length: cols }, (_, c) => show(t.cells?.[n]?.[c])));
    };
    const n = axis ? a.cols : a.rows, m = axis ? b.cols : b.rows, all = (t, k) => Array.from({ length: k }, (_, i) => text(t, i));
    const x = all(prev, n), y = all(next, m), short = Math.min(n, m);
    let head = 0, tail = 0;
    while (head < short && x[head] === y[head]) head++;
    while (tail < short - head && x[n - 1 - tail] === y[m - 1 - tail]) tail++;
    if (head + tail < short) return null;
    const count = Math.abs(n - m);
    if (hint !== null) {
      let first = head;
      while (first > hint && x[n - 1 - (short - first)] === y[m - 1 - (short - first)]) first--;
      head = first;
    }
    return n > m ? { axis, gone: Array.from({ length: count }, (_, i) => head + i) } : { axis, at: head, count };
  }

  // Zwei Listen von Anteilen: gleich bis auf Rundung
  const near = (a, b) => (typeof a === 'number' && typeof b === 'number' ? Math.abs(a - b) < 1e-6 * Math.max(1, Math.abs(a)) : Array.isArray(a) && Array.isArray(b) && a.length === b.length && a.every((v, i) => near(v, b[i])));

  /** Ganzer neuer Stand als Umbau und Zelländerung { struct, patch }, damit gleichzeitige Änderungen anderer bestehen bleiben. null: nicht möglich. */
  function asSteps(prev, next, hint = null) {
    const s = between(prev, next, hint), runs = s ? structs(s) : [], { action, at, count } = runs[0] || {};
    if (runs.length !== 1) return null;
    const px = action.endsWith('Rows') ? ['h', 'rowH', size(next).rows] : ['w', 'colW', size(next).cols];
    const share = action.startsWith('insert') ? (fractions(next[px[1]], px[2]) || []).slice(at, at + count).reduce((a, b) => a + b, 0) / count : 0;
    const struct = { action, at, count, ...(share > 0 && next[px[0]] > 0 ? { size: share * next[px[0]] } : {}) };
    const mid = applyStruct(prev, struct);
    if (!mid) return null;
    const { rows, cols } = size(next), json = (v) => JSON.stringify(v || null), patch = { cells: [], styles: [], defs: [], props: {} };
    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < cols; c++) {
        if (cellText(mid.cells[r][c]) !== cellText(next.cells?.[r]?.[c])) patch.cells.push([r, c, cellText(next.cells?.[r]?.[c])]);
        if (json(mid.styles?.[r]?.[c]) !== json(next.styles?.[r]?.[c])) patch.styles.push([r, c, next.styles?.[r]?.[c] || null]);
      }
    }
    for (let c = 0; c < cols; c++) if (json(mid.colDefs?.[c]) !== json(next.colDefs?.[c])) patch.defs.push([c, next.colDefs?.[c] || null]);
    for (const k of PROPS) if (json(mid[k]) !== json(next[k]) && !near(mid[k], next[k])) patch.props[k] = next[k] === undefined ? null : next[k];
    // Felder außerhalb dessen, was ein tpatch ändern darf
    const known = new Set([...PROPS, 'cells', 'styles', 'colDefs', 'rows', 'cols']);
    if ([...new Set([...Object.keys(mid), ...Object.keys(next)])].some((k) => !known.has(k) && json(mid[k]) !== json(next[k]))) return null;
    return { struct, patch: patch.cells.length || patch.styles.length || patch.defs.length || Object.keys(patch.props).length ? patch : null };
  }

  /** Zeilen, die beim Ordnen zählen: { at, count } ohne Kopfzeile und ohne leere Zeilen und Ergebniszeilen am Ende. null: nichts zu ordnen */
  function sortBlock(t) {
    const { rows, cols } = size(t), at = t.header !== false ? 1 : 0;
    const text = (r, c) => cellText(t.cells?.[r]?.[c]), all = Array.from({ length: cols }, (_, c) => c);
    let end = rows;
    while (end > at && (all.every((c) => !text(end - 1, c).trim()) || all.some((c) => Formula.aggregates(text(end - 1, c))))) end--;
    return end - at > 1 ? { at, count: end - at } : null;
  }

  /** Umbau, der die Zeilen nach diesen Spalten ordnet ([{ c, desc }], die erste zuerst). Bei Gleichstand bleibt die Reihenfolge. null: Es ist schon geordnet */
  function sortRows(t, by, locale) {
    const block = sortBlock(t);
    if (!block) return null;
    const calc = Formula.compute(t), collator = new Intl.Collator(locale, { numeric: true }), joined = merges(t);
    // Verdeckte Zellen verbundener Bereiche zählen als leer
    const keyOf = (r, c) => (rectOf(joined, r, c).slice(0, 2).join() === `${r},${c}` ? Fields.sortKey(t, calc, r, c) : { rank: 2, v: '' });
    const rows = Array.from({ length: block.count }, (_, i) => ({ i, keys: by.map(({ c }) => keyOf(block.at + i, c)) }));
    rows.sort((a, b) => by.reduce((n, { desc }, k) => n || Fields.compareKeys(a.keys[k], b.keys[k], collator, desc), 0) || a.i - b.i);
    const order = Array(rows.length);
    rows.forEach((row, k) => (order[row.i] = k));
    return orderOf(order).length ? { action: 'orderRows', at: block.at, order } : null;
  }

  /** Niemand weiß, wohin eine Zelle gewandert ist: Alles gilt als fort */
  const ALL_GONE = { action: 'deleteRows', at: 0, count: MAX_ROWS };

  /** Zeilen aus dem Löschen own, die s schon gelöscht hat: [[tag in own, tag in s]] */
  function met(own, s) {
    if (!own.tags || !s.tags || own.axis !== s.axis) return [];
    return own.gone.flatMap((n, i) => (s.gone.includes(n) ? [[own.tags[i], s.tags[s.gone.indexOf(n)]]] : []));
  }

  const api = { met, MAX_ROWS, isOrder, orderBlocked, sortBlock, sortRows, asSteps, ALL_GONE, asOne, inverse, relocatePatch, between, lines, cross, structs, unknownTo, size, cellText, formulaChars, work, CHARS_PER_CELL, OP_COST, relocateCols, applyPatch, applyStruct, mapCell, relocate, fractions, merges, rectOf, cover, mergeFits, findMerges, withSpan, BORDERS, hasBorders, edge, PROPS };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.TableOps = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
