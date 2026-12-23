'use strict';
// Portion hochgeladener SVG-Dateien prüfen, gemeinsam für die Formenpakete der Administration und die eigenen von Personen und Teams.
// Gespeichert wird nur die bereinigte Baumstruktur aus lib/svg-clean.js, nie die Datei selbst.
const { cleanSvg, SvgError } = require('./svg-clean');
const { plainText } = require('./plain-text');

const MAX_BATCH = 100; // Dateien je Aufruf

/**
 * list: [{ name, svg }]; stat: { last, count, bytes } des Pakets. each(drawing, name, n, size, item) legt eine Zeichnung ab.
 * Liefert { added, rejected }: Was die Prüfung nicht besteht, kommt mit Grund zurück, der Rest gilt.
 */
async function addDrawings(list, stat, { prefix, maxIcons, maxBytes }, each) {
  const added = [], rejected = [];
  let next = stat.last + 1, { count, bytes } = stat;
  for (const item of list) {
    const name = plainText(String(item?.name ?? ''), 80) || 'Symbol';
    const full = () => rejected.push({ name, reason: 'Das Paket ist voll.' });
    if (count >= maxIcons) {
      full();
      continue;
    }
    let drawing;
    try {
      drawing = cleanSvg(typeof item?.svg === 'string' ? item.svg : '', `${prefix}-${next.toString(36)}`);
    } catch (e) {
      if (!(e instanceof SvgError)) throw e;
      rejected.push({ name, reason: e.message });
      continue;
    }
    const size = JSON.stringify(drawing).length;
    if (bytes + size > maxBytes) {
      full();
      continue;
    }
    await each(drawing, name, next, size, item);
    added.push({ n: next, name });
    next += 1;
    count += 1;
    bytes += size;
  }
  return { added, rejected };
}

module.exports = { MAX_BATCH, addDrawings };
