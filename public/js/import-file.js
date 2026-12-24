// Dateien aus anderen Programmen einlesen. Auf dem Board und auf der Startseite gleich.
import { T } from './i18n.js';
import { h, modal } from './util.js';

/** Zeigt, was beim Import vereinfacht wurde oder fehlt; endet mit dem Schließen */
export const showNotes = (count, notes) => new Promise((done) => {
  const m = modal(T('Visio-Datei importiert'), h('div', { class: 'form import-notes' },
    h('p', {}, T`${count} Elemente importiert. Nicht alles ließ sich übernehmen. Das fehlt oder ist vereinfacht:`),
    h('ul', {}, notes.map((x) => h('li', {}, `${x.text}: ${x.n}`))),
    h('div', { class: 'form-actions' }, h('button', { type: 'button', class: 'btn primary', onclick: () => m.close() }, T('Schließen')))), { onClose: done });
});

export async function readForeign(file) {
  try {
    if (/\.pptx$/i.test(file.name)) {
      const { parsePptx } = await import('./pptx-import.js');
      const r = await parsePptx(await file.arrayBuffer());
      return { elements: r.elements, skipped: r.skipped.images + r.skipped.other };
    }
    if (/\.vsdx$/i.test(file.name)) {
      const { parseVsdx } = await import('./vsdx-import.js');
      return { ...await parseVsdx(await file.arrayBuffer()), skipped: 0 };
    }
    const { parseDrawio } = await import('./import-drawio.js');
    return { elements: await parseDrawio(await file.text()), skipped: 0 };
  } catch (e) {
    if (e.tooLarge) throw new Error(T`„${file.name}“ ist zu umfangreich für den Import.`);
    throw new Error(T`„${file.name}“ konnte nicht gelesen werden. Ist die Datei beschädigt?`);
  }
}
