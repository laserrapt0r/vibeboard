// Dateien aus anderen Programmen einlesen. Auf dem Board und auf der Startseite gleich.
import { T } from './i18n.js';
import { h, modal } from './util.js';

/** Zeigt, was beim Import vereinfacht wurde oder fehlt; endet mit dem Schließen */
export const showNotes = (count, notes) => new Promise((done) => {
  const m = modal(T('Import abgeschlossen'), h('div', { class: 'form import-notes' },
    h('p', {}, count === 1 ? T('1 Element importiert. Nicht alles ließ sich übernehmen. Das fehlt oder ist vereinfacht:') : T`${count} Elemente importiert. Nicht alles ließ sich übernehmen. Das fehlt oder ist vereinfacht:`),
    h('ul', {}, notes.map((x) => h('li', {}, `${x.text}: ${x.n}`))),
    h('div', { class: 'form-actions' }, h('button', { type: 'button', class: 'btn primary', onclick: () => m.close() }, T('Schließen')))), { onClose: done });
});

export async function readForeign(file) {
  try {
    if (/\.pptx$/i.test(file.name)) {
      const { parsePptx } = await import('./pptx-import.js');
      const r = await parsePptx(await file.arrayBuffer());
      const { slides, images, speakerNotes, backgrounds, shapes, outlines, turns, fills, other } = r.skipped;
      const notes = [[T('Folien, die in der Datei fehlen'), slides], [T('Bilder'), images], [T('Folien mit Sprechernotizen (ohne die Notizen übernommen)'), speakerNotes],
        [T('Folienhintergründe mit Bild, Verlauf oder Muster (einfarbig übernommen)'), backgrounds], [T('Unbekannte Formen (als Rechteck mit Text)'), shapes], [T('Bilder mit besonderem Umriss (als Rechteck übernommen)'), outlines], [T('Gespiegelte oder gedrehte Inhalte (Ausrichtung vereinfacht)'), turns], [T('Farbverläufe und Muster (einfarbig übernommen)'), fills],
        [T('Andere Inhalte, z. B. Diagramme oder SmartArt'), other]];
      return { elements: r.elements, skipped: 0, notes: notes.filter(([, n]) => n).map(([text, n]) => ({ text, n })) };
    }
    if (/\.vsdx$/i.test(file.name)) {
      const { parseVsdx } = await import('./vsdx-import.js');
      return { ...await parseVsdx(await file.arrayBuffer()), skipped: 0 };
    }
    const { parseDrawio } = await import('./import-drawio.js');
    const notes = new Map();
    const elements = await parseDrawio(await file.text(), (text, n = 1) => notes.set(text, (notes.get(text) || 0) + n));
    return { elements, skipped: 0, notes: [...notes].map(([text, n]) => ({ text, n })) };
  } catch (e) {
    if (e.tooLarge) throw new Error(T`„${file.name}“ ist zu umfangreich für den Import.`);
    throw new Error(T`„${file.name}“ konnte nicht gelesen werden. Ist die Datei beschädigt?`);
  }
}
